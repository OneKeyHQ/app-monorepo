"""Real pinned-scanner regressions. Raw reports stay in private temporary files."""

import argparse
import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('gate', Path(__file__).with_name('trivy_gate.py'))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--trivy', default='trivy')
parser.add_argument('--cache-dir')
options = parser.parse_args()


def npm(name, version, metadata=False):
    identity = json.dumps(name + '@npm:' + version)
    result = identity + ':\n  version: ' + version + '\n  resolution: ' + identity + '\n'
    if metadata:
        result += '  dependenciesMeta:\n    "shadow@1.0.0":\n      unplugged: true\n'
    return result


class RealScannerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix='trivy-real-test-')
        cls.root = Path(cls.tmp.name)
        cls.binary = Path(shutil.which(options.trivy) or options.trivy).resolve()
        cls.config = cls.root / 'config'
        cls.config.mkdir()
        (cls.config / 'trivy.yaml').write_text('{}\n')
        shutil.copyfile(gate.SECRET_CONFIG, cls.config / 'secret.yaml')
        (cls.config / 'ignore').write_text('')
        cls.cache = Path(options.cache_dir).resolve() if options.cache_dir else cls.root / 'cache'
        cls.env = {'PATH': os.environ['PATH'], 'HOME': str(cls.root), 'LANG': 'C.UTF-8',
                   'GIT_AUTHOR_NAME': 'fixture', 'GIT_AUTHOR_EMAIL': 'fixture@example.invalid',
                   'GIT_COMMITTER_NAME': 'fixture', 'GIT_COMMITTER_EMAIL': 'fixture@example.invalid'}
        for name in ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR'):
            if name in os.environ:
                cls.env[name] = os.environ[name]
        version = gate.execute([str(cls.binary), '--version'], env=cls.env)[0].decode()
        assert version.splitlines()[0] == 'Version: ' + gate.VERSION
        empty = cls.root / 'empty'
        empty.mkdir()
        gate.scan(cls.binary, empty, cls.root / 'warmup.json', cls.cache, cls.config, cls.env, frozen=False)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def tree(self, name, lodash=False, dev=False, metadata=False, separator='\n'):
        root = self.root / name
        root.mkdir()
        header = '__metadata:\n  version: 8\n  cacheKey: 10c0\n'
        package = {'name': 'fixture', 'version': '1.0.0', 'dependencies': {'is-number': '7.0.0'}}
        if lodash:
            package.setdefault('devDependencies' if dev else 'dependencies', {})['lodash'] = '4.17.20'
        (root / 'package.json').write_text(json.dumps(package))
        lock = header + (separator + npm('lodash', '4.17.20', metadata) + '\n' if lodash else '\n')
        (root / 'yarn.lock').write_text(lock + npm('is-number', '7.0.0'))
        desktop = root / 'apps/desktop/app'
        desktop.mkdir(parents=True)
        (desktop / 'package.json').write_text(json.dumps({'name': 'desktop-fixture', 'version': '1.0.0',
                                                        'dependencies': {'is-number': '7.0.0'}}))
        (desktop / 'yarn.lock').write_text(header + '\n' + npm('is-number', '7.0.0'))
        return root

    def scan(self, root, name, scanners=None, dev=False):
        return gate.scan(self.binary, root, self.root / (name + '.json'), self.cache,
                         self.config, self.env, scanners=scanners, include_dev_deps=dev)

    def assessed(self, root, name):
        original = self.scan(root, name + '-original')
        projected = self.root / (name + '-projected')
        gate.project_yarn(root, projected)
        inventory = self.scan(projected, name + '-inventory', 'vuln', True)
        production = self.scan(projected, name + '-production', 'vuln')
        production, _, dev_only = gate.reconcile_yarn_reachability(root, inventory, production)
        aliases = gate.verify_yarn_coverage(root, inventory, production, dev_only)
        if any(aliases.values()):
            production = gate.assess_yarn_aliases(self.binary, production, aliases,
                                                  self.root / (name + '-aliases'),
                                                  self.cache, self.config, self.env)
        report = dict(original, Results=[r for r in original['Results'] if r.get('Class') != 'lang-pkgs']
                      + [r for r in production['Results'] if r.get('Type') == 'yarn'])
        return gate.collect(report, root, b'private-regression-key'), inventory, production

    def fixture_git(self, root, *args):
        return gate.execute(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
                             '-C', str(root), *args], env=self.env)[0].decode().strip()

    def revisions(self, root, change):
        self.fixture_git(root, 'init', '--quiet')
        self.fixture_git(root, 'add', '.')
        self.fixture_git(root, 'commit', '--quiet', '-m', 'fixture base')
        base = self.fixture_git(root, 'rev-parse', 'HEAD')
        change(root)
        self.fixture_git(root, 'add', '.')
        self.fixture_git(root, 'commit', '--quiet', '-m', 'fixture candidate')
        head = self.fixture_git(root, 'rev-parse', 'HEAD')
        tree = self.fixture_git(root, 'rev-parse', 'HEAD^{tree}')
        merge = self.fixture_git(root, 'commit-tree', tree, '-p', base, '-p', head, '-m', 'fixture merge')
        self.fixture_git(root, 'checkout', '--quiet', '--detach', merge)
        gate.verify_revisions(root, base, head, merge)
        return base, head, merge

    def cli(self, root, revisions, name, policy=None):
        output = self.root / (name + '-evidence')
        policy_repo, policy_revision = policy if policy is not None else (root, revisions[0])
        command = [sys.executable, '-I', str(Path(__file__).with_name('trivy_gate.py')),
                   '--repo', str(root), '--policy-repo', str(policy_repo), '--policy', policy_revision,
                   '--output', str(output), '--trivy', str(self.binary)]
        for flag, revision in zip(('base', 'head', 'merge'), revisions):
            command += ['--' + flag, revision]
        result = subprocess.run(command, env=self.env, capture_output=True, timeout=1500, check=False)
        return result.returncode, gate.read_json(output / 'result.json')

    def test_metadata_adjacency_rejected_by_complete_cli(self):
        root = self.tree('metadata-cli')
        def change(candidate):
            package = json.loads((candidate / 'package.json').read_text())
            package['dependencies']['lodash'] = '4.17.20'
            (candidate / 'package.json').write_text(json.dumps(package))
            data = (candidate / 'yarn.lock').read_text()
            (candidate / 'yarn.lock').write_text(data.replace('\n\n', '\n' + npm('lodash', '4.17.20') + '\n', 1))
        revisions = self.revisions(root, change)
        raw = self.scan(root, 'metadata-raw', 'vuln', True)
        self.assertFalse(any(p['Name'] == 'lodash' for r in raw['Results'] for p in r.get('Packages', [])))
        code, evidence = self.cli(root, revisions, 'metadata-cli')
        self.assertEqual(code, 2)
        self.assertEqual(evidence['error'], 'unsupported_yarn_block')

    def file_tarball_entry(self, root):
        source = './vendor/lodash.tgz'
        archive = root / source
        archive.parent.mkdir()
        contents = b'{"name":"lodash","version":"4.17.20"}'
        with tarfile.open(archive, 'w:gz') as tar:
            entry = tarfile.TarInfo('package/package.json')
            entry.size = len(contents)
            tar.addfile(entry, io.BytesIO(contents))
        short_hash = hashlib.sha512(archive.read_bytes()).hexdigest()[:6]
        binding = 'locator=fixture%40workspace%3A.'
        descriptor = f'lodash@file:{source}::{binding}'
        resolution = f'lodash@file:{source}#{source}::hash={short_hash}&{binding}'
        entry = json.dumps(descriptor) + ':\n  version: 4.17.20\n  resolution: ' + json.dumps(resolution)
        return 'file:' + source, entry

    def file_tarball_fixture(self, root, override=False):
        source, entry = self.file_tarball_entry(root)
        manifest = root / 'package.json'
        package = json.loads(manifest.read_text())
        constraint = '4.17.20' if override else source
        package['dependencies']['lodash'] = constraint
        if override:
            package['resolutions'] = {'lodash': source}
        manifest.write_text(json.dumps(package))
        dependency = 'npm:4.17.20' if override else constraint
        workspace = ('"fixture@workspace:.":\n  version: 0.0.0-use.local\n'
                     '  resolution: "fixture@workspace:."\n  dependencies:\n'
                     f'    lodash: "{dependency}"\n    is-number: "npm:7.0.0"')
        with (root / 'yarn.lock').open('a') as lock:
            lock.write('\n' + workspace + '\n\n' + entry + '\n')

    def test_new_local_tarball_rejected_by_complete_cli(self):
        root = self.tree('local-source-cli')
        revisions = self.revisions(root, self.file_tarball_fixture)
        raw = self.scan(root, 'local-source-raw', 'vuln', True)
        self.assertFalse(any(p['Name'] == 'lodash' for r in raw['Results'] for p in r.get('Packages', [])))
        code, evidence = self.cli(root, revisions, 'local-source-cli')
        self.assertEqual(code, 2)
        self.assertEqual(evidence['error'], 'unverified_yarn_tarball')

    def test_unchanged_tarball_reaches_the_real_production_inventory(self):
        for override in (False, True):
            with self.subTest(override=override):
                fixture = f'baseline-tarball-{override}'
                root = self.tree(fixture)
                self.file_tarball_fixture(root, override=override)
                self.assertEqual(gate.yarn_git_warnings(root, root, root), {'base': {}, 'merge': {}})
                self.assertIn(('yarn.lock', 'lodash@4.17.20'), gate.yarn_production(root, {'Results': []})[0])
                _, inventory, production = self.assessed(root, fixture)
                for report in (inventory, production):
                    packages = [p for r in report['Results'] if r.get('Target') == 'yarn.lock'
                                for p in r.get('Packages', [])]
                    self.assertTrue(any(p['ID'] == 'lodash@4.17.20' for p in packages))
                self.assertTrue(any(v['PkgName'] == 'lodash' and v['InstalledVersion'] == '4.17.20'
                                    for r in production['Results'] if r.get('Target') == 'yarn.lock'
                                    for v in r.get('Vulnerabilities', [])))

    def test_target_cannot_approve_an_archive_missing_from_the_policy_revision(self):
        root = self.tree('archive-on-target-cli')
        self.file_tarball_fixture(root)
        revisions = self.revisions(root, lambda candidate: (candidate / 'note.txt').write_text('fixture\n'))

        policy = self.tree('trusted-policy-cli')
        self.fixture_git(policy, 'init', '--quiet')
        self.fixture_git(policy, 'add', '.')
        self.fixture_git(policy, 'commit', '--quiet', '-m', 'policy before archive')
        policy_sha = self.fixture_git(policy, 'rev-parse', 'HEAD')
        # An archive in the working tree after policy checkout is not approval.
        (policy / 'vendor').mkdir()
        shutil.copyfile(root / 'vendor/lodash.tgz', policy / 'vendor/lodash.tgz')
        shutil.copyfile(root / 'yarn.lock', policy / 'yarn.lock')
        code, evidence = self.cli(root, revisions, 'archive-on-target-cli', (policy, policy_sha))
        self.assertEqual(code, 2)
        self.assertEqual(evidence['error'], 'unapproved_yarn_tarball')
        self.assertEqual(evidence['policyRevision'], policy_sha)

    def test_indirect_file_tarball_promotion_is_detected_with_the_same_lockfile(self):
        base = self.tree('indirect-file-base')
        source, entry = self.file_tarball_entry(base)
        manifest = base / 'package.json'
        package = json.loads(manifest.read_text())
        package['devDependencies'] = {'parent': '1.0.0'}
        package['resolutions'] = {'parent/lodash': source}
        manifest.write_text(json.dumps(package))
        workspace = ('"fixture@workspace:.":\n  version: 0.0.0-use.local\n'
                     '  resolution: "fixture@workspace:."\n  dependencies:\n'
                     '    parent: "npm:1.0.0"\n    is-number: "npm:7.0.0"\n')
        parent = npm('parent', '1.0.0') + '  dependencies:\n    lodash: "npm:^4.17.14"\n'
        with (base / 'yarn.lock').open('a') as lock:
            lock.write('\n' + '\n\n'.join(part.rstrip('\n') for part in (workspace, parent, entry)) + '\n')

        merge = self.root / 'indirect-file-merge'
        shutil.copytree(base, merge)
        package['dependencies']['parent'] = package.pop('devDependencies')['parent']
        (merge / 'package.json').write_text(json.dumps(package))
        self.assertEqual((base / 'yarn.lock').read_bytes(), (merge / 'yarn.lock').read_bytes())
        gate.yarn_git_warnings(base, merge, base)

        baseline, inventory, base_production = self.assessed(base, 'indirect-file-base')
        candidate, _, merge_production = self.assessed(merge, 'indirect-file-merge')
        def lodash(report):
            return [p for r in report['Results'] if r.get('Target') == 'yarn.lock'
                    for p in r.get('Packages', []) if p['ID'] == 'lodash@4.17.20']
        self.assertTrue(lodash(inventory))
        self.assertFalse(lodash(inventory)[0].get('Dev'))
        self.assertFalse(lodash(base_production))
        self.assertTrue(lodash(merge_production))
        self.assertGreater(sum(f['count'] for f in gate.compare(baseline, candidate)
                               if f['severity'] in ('HIGH', 'CRITICAL')), 0)

    def test_grouped_alias_cannot_hide_production_promotion(self):
        base = self.tree('grouped-alias-base', lodash=True, dev=True)
        candidate = self.tree('grouped-alias-candidate', lodash=True, dev=True)
        manifest = candidate / 'package.json'
        package = json.loads(manifest.read_text())
        package['dependencies']['zalias'] = 'npm:lodash@4.17.20'
        manifest.write_text(json.dumps(package))
        lock = candidate / 'yarn.lock'
        # Yarn groups descriptors resolving to one locator into a single block.
        lock.write_text(lock.read_text().replace(
            '"lodash@npm:4.17.20":', '"lodash@npm:4.17.20, zalias@npm:lodash@4.17.20":'))
        raw = self.scan(candidate, 'grouped-alias-raw', 'vuln')
        self.assertFalse(any(p['Version'] == '4.17.20' for r in raw['Results'] for p in r.get('Packages', [])))
        a, _, _ = self.assessed(base, 'grouped-alias-base')
        b, _, production = self.assessed(candidate, 'grouped-alias-candidate')
        self.assertIn(('zalias@4.17.20', 'lodash'), {(p['ID'], p['Name']) for r in production['Results']
                                                     for p in r.get('Packages', [])})
        self.assertEqual(sum(f['count'] for f in gate.compare(a, b)), 2)

    def test_transitive_alias_assessed_by_resolved_name(self):
        base = self.tree('transitive-alias-base')
        candidate = self.tree('transitive-alias-candidate')
        for root in (base, candidate):
            manifest = root / 'package.json'
            package = json.loads(manifest.read_text())
            package['dependencies']['parent'] = '1.0.0'
            manifest.write_text(json.dumps(package))
            lock = root / 'yarn.lock'
            lock.write_text(lock.read_text() + '\n' + npm('parent', '1.0.0'))
        lock = candidate / 'yarn.lock'
        lock.write_text(lock.read_text() + '  dependencies:\n    alias: "npm:lodash@4.17.20"\n\n'
                        '"alias@npm:lodash@4.17.20":\n  version: 4.17.20\n'
                        '  resolution: "lodash@npm:4.17.20"\n')
        raw = self.scan(candidate, 'transitive-alias-raw', 'vuln')
        self.assertTrue(any(p['ID'] == 'alias@4.17.20' and p['Name'] == 'alias'
                            for r in raw['Results'] for p in r.get('Packages', [])))
        self.assertFalse(any(r.get('Vulnerabilities') for r in raw['Results']))
        a, _, _ = self.assessed(base, 'transitive-alias-base')
        b, _, _ = self.assessed(candidate, 'transitive-alias-candidate')
        findings = gate.compare(a, b)
        self.assertEqual(sum(f['count'] for f in findings), 2)
        self.assertTrue(all(f['severity'] == 'HIGH' for f in findings))

    def test_same_name_aliases_to_distinct_packages_fail_closed(self):
        root = self.tree('alias-collision')
        manifest = root / 'package.json'
        package = json.loads(manifest.read_text())
        package['workspaces'] = ['packages/*']
        package['dependencies']['alias'] = 'npm:lodash@3.10.1'
        manifest.write_text(json.dumps(package))
        workspace = root / 'packages/ws'
        workspace.mkdir(parents=True)
        (workspace / 'package.json').write_text(json.dumps(
            {'name': 'ws', 'version': '1.0.0', 'devDependencies': {'alias': 'npm:zod@3.10.1'}}))
        lock = root / 'yarn.lock'
        lock.write_text(lock.read_text() + '\n'
            '"alias@npm:lodash@3.10.1":\n  version: 3.10.1\n  resolution: "lodash@npm:3.10.1"\n\n'
            '"alias@npm:zod@3.10.1":\n  version: 3.10.1\n  resolution: "zod@npm:3.10.1"\n\n'
            '"ws@workspace:packages/ws":\n  version: 0.0.0-use.local\n  resolution: "ws@workspace:packages/ws"\n'
            '  dependencies:\n    alias: "npm:zod@3.10.1"\n')
        projected = self.root / 'alias-collision-projected'
        gate.project_yarn(root, projected)
        production = self.scan(projected, 'alias-collision-production', 'vuln')
        # Trivy merges both locators into one ID; only one package is assessed.
        self.assertEqual([p['Name'] for r in production['Results'] for p in r.get('Packages', [])
                          if p['ID'] == 'alias@3.10.1'], ['lodash'])
        with self.assertRaisesRegex(gate.GateError, '^ambiguous_yarn_package$'):
            gate.yarn_packages(root)

    def test_cloudformation_inline_suppressions_rejected(self):
        template = ('AWSTemplateFormatVersion: "2010-09-09"\nResources:{}\n  Bucket:\n'
                    '    Type: AWS::S3::Bucket\n    Properties:\n      AccessControl: AuthenticatedRead\n')
        def misconfigurations(name, suffix):
            root = self.root / name
            root.mkdir()
            (root / 'main.yaml').write_text(template.format(suffix), encoding='utf-8')
            report = self.scan(root, name, 'misconfig')
            return root, sum(1 for r in report['Results'] for m in r.get('Misconfigurations', [])
                             if m.get('Status') == 'FAIL')
        _, plain = misconfigurations('cfn-plain', '')
        self.assertGreater(plain, 0)
        # Directives are assembled at runtime so this file itself never holds one.
        for name, suffix in (('cfn-tfsec', '\n  #' + 'tfsec' + ':ignore:*'),
                             ('cfn-end-of-line', ' # ' + 'trivy' + ':ignore:*'),
                             ('cfn-nbsp', ' #  ' + 'trivy' + ':ignore:*'),
                             ('cfn-ideographic-space', ' # 　' + 'trivy' + ':ignore:*'),
                             ('cfn-internal-nbsp', ' # ' + 'trivy' + ':scan:a b:ignore:*')):
            root, suppressed = misconfigurations(name, suffix)
            self.assertEqual(suppressed, 0)
            self.fixture_git(root, 'init', '--quiet')
            self.fixture_git(root, 'add', '.')
            self.fixture_git(root, 'commit', '--quiet', '-m', 'fixture')
            with self.subTest(name=name), \
                 self.assertRaisesRegex(gate.GateError, '^inline_suppression$'):
                gate.export_tree(root, self.fixture_git(root, 'rev-parse', 'HEAD'),
                                 self.root / (name + '-export'))

    def test_clean_terraform_module_directory_target_is_collected(self):
        root = self.tree('terraform-module')
        for directory in (root, root / 'infra'):
            directory.mkdir(exist_ok=True)
            (directory / 'main.tf').write_text('resource "null_resource" "example" {}\n')
        report, _, _ = self.assessed(root, 'terraform-module')
        self.assertTrue({('.', 'config', 'terraform'), ('infra', 'config', 'terraform')}
                        <= set(report['targets']))
        self.assertEqual(report['findings'], [])

    def test_git_dependency_promotion_through_parent_is_detected(self):
        sha = 'a' * 40
        source = 'https://github.com/example/child#' + sha
        production = {}
        for name, field in (('git-promotion-base', 'devDependencies'),
                            ('git-promotion-merge', 'dependencies')):
            root = self.tree(name)
            manifest = root / 'package.json'
            package = json.loads(manifest.read_text())
            package.setdefault(field, {})['parent'] = '1.0.0'
            manifest.write_text(json.dumps(package))
            lock = root / 'yarn.lock'
            # The Git block and the edge to it are byte-identical in both trees.
            lock.write_text(lock.read_text() + '\n' + npm('parent', '1.0.0')
                + '  dependencies:\n    child: ' + json.dumps(source) + '\n\n'
                + json.dumps('child@' + source) + ':\n  version: 1.0.0\n  resolution: '
                + json.dumps('child@https://github.com/example/child#commit=' + sha) + '\n')
            projected = self.root / (name + '-projected')
            gate.project_yarn(root, projected)
            warnings = gate.yarn_git_warnings(root, root, root)['merge']
            inventory = gate.scan(self.binary, projected, self.root / (name + '-inventory.json'),
                                  self.cache, self.config, self.env, allowed_warnings=warnings,
                                  scanners='vuln', include_dev_deps=True)
            self.assertFalse(any(p['Name'] == 'child' for r in inventory['Results']
                                 for p in r.get('Packages', [])))
            production[name] = gate.yarn_production(root, inventory)[1]
        self.assertEqual(production['git-promotion-base'], set())
        self.assertEqual(len(production['git-promotion-merge']), 1)

    def workspace_tree(self, name, root_manifest, workspace_manifest, entries):
        root = self.tree(name)
        package = json.loads((root / 'package.json').read_text())
        package.update(root_manifest, workspaces=['packages/*'])
        (root / 'package.json').write_text(json.dumps(package))
        (root / 'packages/ws').mkdir(parents=True)
        (root / 'packages/ws/package.json').write_text(json.dumps(dict({'name': 'ws', 'version': '1.0.0'},
                                                                       **workspace_manifest)))
        lock = root / 'yarn.lock'
        lock.write_text(lock.read_text() + ''.join('\n' + entry for entry in entries))
        return root

    def test_production_reachability_corrects_trivy_dev_classification(self):
        def workspace(name, path, edges):
            return (json.dumps(name + '@workspace:' + path) + ':\n  version: 0.0.0-use.local\n  resolution: '
                    + json.dumps(name + '@workspace:' + path) + '\n' + ('  dependencies:\n' + edges if edges else ''))
        alias_entry = '"alias@npm:lodash@4.17.20":\n  version: 4.17.20\n  resolution: "lodash@npm:4.17.20"\n'
        cases = {
            # Trivy renames the root's development alias, then cannot match it
            # by name in the workspace that uses it in production.
            'alias': ({'devDependencies': {'alias': 'npm:lodash@4.17.20'}},
                      {'dependencies': {'alias': 'npm:lodash@4.17.20'}},
                      [workspace('fixture', '.', '    alias: "npm:lodash@4.17.20"\n    is-number: "npm:7.0.0"\n'),
                       workspace('ws', 'packages/ws', '    alias: "npm:lodash@4.17.20"\n'), alias_entry]),
            # Trivy does not decode a JSON-escaped range from a production parent.
            'escaped': ({'devDependencies': {'lodash': '4.17.20'}, 'dependencies': {'parent': '1.0.0'}}, {},
                        [workspace('fixture', '.', '    is-number: "npm:7.0.0"\n    lodash: "npm:4.17.20"\n'
                                   '    parent: "npm:1.0.0"\n'),
                         workspace('ws', 'packages/ws', ''),
                         npm('parent', '1.0.0') + '  dependencies:\n    lodash: "npm:4.17.\\u00320"\n',
                         npm('lodash', '4.17.20')]),
        }
        for case, (root_manifest, workspace_manifest, entries) in cases.items():
            with self.subTest(case=case):
                root = self.workspace_tree('reachability-' + case, root_manifest, workspace_manifest, entries)
                projected = self.root / ('reachability-' + case + '-projected')
                gate.project_yarn(root, projected)
                inventory = self.scan(projected, 'reachability-' + case + '-inventory', 'vuln', True)
                production = self.scan(projected, 'reachability-' + case + '-production', 'vuln')
                lost = [v for r in production['Results'] for v in r.get('Vulnerabilities', [])
                        if v['InstalledVersion'] == '4.17.20']
                self.assertEqual(lost, [])
                promoted, _, _ = gate.reconcile_yarn_reachability(root, inventory, production)
                found = [v for r in promoted['Results'] for v in r.get('Vulnerabilities', [])
                         if v['InstalledVersion'] == '4.17.20' and v['Severity'] == 'HIGH']
                self.assertEqual(len(found), 2)

    def test_scoped_resolutions_follow_yarn_parent_matching(self):
        # Lockfile layouts produced by Yarn 4.12 for these manifests.
        def tree(name, development, resolutions, lodash):
            root = self.tree(name)
            (root / 'package.json').write_text(json.dumps({
                'name': 'fx', 'version': '1.0.0', 'dependencies': {'async': '2.6.4'},
                'devDependencies': {'lodash': development}, 'resolutions': resolutions}))
            (root / 'yarn.lock').write_text(
                '__metadata:\n  version: 8\n  cacheKey: 10c0\n\n'
                + npm('async', '2.6.4') + '  dependencies:\n    lodash: "npm:^4.17.14"\n\n'
                + '"fx@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "fx@workspace:."\n'
                + '  dependencies:\n    async: "npm:2.6.4"\n    lodash: ' + json.dumps('npm:' + development)
                + '\n' + ''.join('\n' + entry for entry in lodash))
            return self.assessed(root, name)[0]
        ranged = '"lodash@npm:^4.17.14":\n  version: 4.18.1\n  resolution: "lodash@npm:4.18.1"\n'
        exact = [npm('lodash', '4.17.20'), npm('lodash', '4.17.21')]
        # An override for a parent that is not installed leaves the
        # development-only lodash 4.17.20 out of production.
        base = tree('scoped-base', '4.17.20', {'async/lodash': '4.17.21'}, exact)
        merge = tree('scoped-other-parent', '4.17.20',
                     {'async/lodash': '4.17.21', 'lodash-cli/lodash': '4.17.20'}, exact)
        self.assertEqual(gate.compare(base, merge), [])
        # A scoped override gives production async lodash 4.17.20 although
        # its edge range also has a lockfile entry; Trivy classifies 4.17.20
        # as development.
        base = tree('scoped-unpinned', '^4.17.14', {}, [ranged])
        merge = tree('scoped-pinned', '^4.17.14', {'async/lodash': '4.17.20'}, exact[:1] + [ranged])
        new = gate.compare(base, merge)
        self.assertEqual(len(new), 2)
        self.assertTrue(all(finding['severity'] == 'HIGH' for finding in new))

    def test_secret_replaced_after_bare_cr_is_new(self):
        reports = []
        for seed in (1, 2):
            root = self.tree('cr-secret-%d' % seed)
            secret = 'AKIA' + ''.join(random.Random(seed).sample('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 16))
            (root / 'settings.txt').write_bytes(b'prefix\raws_access_key_id = "' + secret.encode() + b'"\n')
            report, _, _ = self.assessed(root, 'cr-secret-%d' % seed)
            self.assertEqual([(f['kind'], f['severity']) for f in report['findings']], [('secret', 'CRITICAL')])
            reports.append(report)
        self.assertEqual(sum(f['count'] for f in gate.compare(*reports)), 1)

    def test_stateless_github_installation_tokens_in_sarif_and_gate(self):
        root = self.tree('github-app-tokens')
        prefix = 'ghs_' + '123456_'
        header = 'eyJ' + 'a' * 29

        def token(marker, size):
            return prefix + '.'.join((header, 'eyJ' + (marker + '-_0') * size, 'z' * 43))

        kept, previous, removed = token('B', 97), token('C', 108), token('D', 125)
        replacement, added = token('E', 108), token('F', 125)
        legacy = 'ghs_' + 'abc123' * 6
        (root / 'kept.txt').write_text(kept + '\n')
        (root / 'replaced.txt').write_text(previous + '\n')
        (root / 'removed.txt').write_text(removed + '\n')
        (root / 'legacy.txt').write_text(legacy + '\n')
        (root / 'controls.txt').write_text(added.removeprefix(prefix) + '\n' + prefix + 'placeholder\n')

        def change(candidate):
            (candidate / 'replaced.txt').write_text(replacement + '\n')
            (candidate / 'added.txt').write_text(added + '\n')
            (candidate / 'removed.txt').unlink()
            # Candidate policy files must not be used to scan either tree.
            override = candidate / '.github/scripts/trivy-secret.yaml'
            override.parent.mkdir(parents=True)
            override.write_text('{}\n')

        revisions = self.revisions(root, change)
        code, evidence = self.cli(root, revisions, 'github-app-tokens')
        self.assertEqual((code, evidence['status'], evidence.get('error')), (1, 'new_findings', None))
        self.assertEqual([(f['kind'], f['severity'], f['count']) for f in evidence['newFindings']],
                         [('secret', 'CRITICAL', 1)] * 2)

        # Use the full-scan workflow's config mechanism and SARIF filtering.
        output = self.root / 'github-app-tokens.sarif'
        gate.execute([str(self.binary), 'fs', '--scanners', 'secret', '--severity', 'HIGH,CRITICAL',
                      '--format', 'sarif', '--exit-code', '0', '--output', str(output), '.'],
                     cwd=root, env=dict(self.env, TRIVY_SECRET_CONFIG=str(gate.SECRET_CONFIG)))
        rule = 'github-app-installation-token-stateless'
        locations = [(f['ruleId'], loc['physicalLocation']['artifactLocation']['uri'])
                     for run in gate.read_json(output)['runs'] for f in run['results'] for loc in f['locations']]
        self.assertCountEqual(locations, [(rule, name + '.txt') for name in ('added', 'kept', 'replaced')]
                              + [('github-app-token', 'legacy.txt')])
        published = output.read_text() + json.dumps(evidence)
        self.assertFalse(any(part in published for value in (kept, replacement, added, legacy)
                             for part in value.split('.')), 'published findings must mask credentials')

    def test_terraform_module_deleted_with_its_last_file(self):
        reports, roots = [], []
        for name, files in (('terraform-delete-base', ('main.tf', 'README.md')),
                            ('terraform-delete-merge', ('README.md',))):
            root = self.tree(name)
            (root / 'infra').mkdir()
            for file in files:
                (root / 'infra' / file).write_text('resource "null_resource" "example" {}\n'
                                                   if file.endswith('.tf') else 'module notes\n')
            report, _, _ = self.assessed(root, name)
            reports.append(report)
            roots.append(root)
        self.assertIn(('infra', 'config', 'terraform'), reports[0]['targets'])
        self.assertNotIn(('infra', 'config', 'terraform'), reports[1]['targets'])
        gate.verify_target_coverage(reports[0]['targets'], reports[1]['targets'], roots[1])
        (roots[1] / 'infra/other.tf').write_text('resource "null_resource" "other" {}\n')
        with self.assertRaisesRegex(gate.GateError, '^lost_target_coverage$'):
            gate.verify_target_coverage(reports[0]['targets'], reports[1]['targets'], roots[1])

    def test_separated_dependency_exposes_new_high_findings(self):
        base = self.tree('control-base')
        candidate = self.tree('control-candidate', lodash=True)
        a, _, _ = self.assessed(base, 'control-base')
        b, inventory, production = self.assessed(candidate, 'control-candidate')
        findings = gate.compare(a, b)
        self.assertEqual(sum(f['count'] for f in findings if f['kind'] == 'vulnerability'), 2)
        self.assertTrue(all(f['severity'] == 'HIGH' for f in findings))
        omitted = copy.deepcopy(inventory)
        for result in omitted['Results']:
            result['Packages'] = [p for p in result.get('Packages', []) if p['Name'] != 'lodash']
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(candidate, omitted, production)

    def test_manifest_only_dev_promotion_with_nested_metadata(self):
        base = self.tree('promotion-base', lodash=True, dev=True, metadata=True)
        candidate = self.tree('promotion-candidate', lodash=True, metadata=True)
        self.assertEqual((base / 'yarn.lock').read_bytes(), (candidate / 'yarn.lock').read_bytes())
        a, _, _ = self.assessed(base, 'promotion-base')
        b, _, _ = self.assessed(candidate, 'promotion-candidate')
        self.assertEqual(sum(f['count'] for f in gate.compare(a, b)), 2)
        self.assertFalse(any(f['kind'] == 'vulnerability' for f in a['findings']))

    def test_missing_alias_cannot_be_masked_by_canonical_package(self):
        root = self.tree('alias-coverage', lodash=True)
        manifest = root / 'package.json'
        package = json.loads(manifest.read_text())
        package['dependencies']['alias'] = 'npm:lodash@4.17.20'
        manifest.write_text(json.dumps(package))
        lock = root / 'yarn.lock'
        lock.write_text(lock.read_text() + '\n' +
            '"alias@npm:lodash@4.17.20":\n  version: 4.17.20\n'
            '  resolution: "lodash@npm:4.17.20"\n'
            '  ignoredMetadata:\n    "lodash@4.17.20":\n      optional: true\n')
        projected = self.root / 'alias-projected'
        gate.project_yarn(root, projected)
        inventory = self.scan(projected, 'alias-inventory', 'vuln', True)
        production = self.scan(projected, 'alias-production', 'vuln')
        packages = [p for r in inventory['Results'] for p in r.get('Packages', [])]
        self.assertTrue(any(p['Name'] == 'lodash' and p['Version'] == '4.17.20' for p in packages))
        self.assertFalse(any(p['ID'] == 'alias@4.17.20' for p in packages))
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(root, inventory, production)

    def test_patch_wrapped_npm_cannot_disappear_silently(self):
        root = self.tree('patch-coverage')
        manifest = root / 'package.json'
        package = json.loads(manifest.read_text())
        package['dependencies']['lodash'] = 'patch:lodash@npm%3A4.17.20#./fixture.patch'
        manifest.write_text(json.dumps(package))
        (root / 'fixture.patch').write_text('')
        lock = root / 'yarn.lock'
        lock.write_text(lock.read_text() + '\n' +
            '"lodash@patch:lodash@npm%3A4.17.20#./fixture.patch":\n  version: 4.17.20\n'
            '  resolution: "lodash@patch:lodash@npm%3A4.17.20#./fixture.patch::version=4.17.20&hash=abcdef"\n')
        inventory = self.scan(root, 'patch-inventory', 'vuln', True)
        production = self.scan(root, 'patch-production', 'vuln')
        self.assertTrue(all(r.get('Packages') for r in inventory['Results']))
        self.assertFalse(any(p['Name'] == 'lodash' for r in inventory['Results'] for p in r.get('Packages', [])))
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(root, inventory, production)

    def test_original_tree_secret_is_preserved(self):
        root = self.tree('metadata-secret', lodash=True, metadata=True)
        lock = root / 'yarn.lock'
        secret = 'AKIA' + ''.join(random.Random(42).sample('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 16))
        lock.write_text(lock.read_text().replace('      unplugged: true', '      access_key: ' + secret))
        # Default secret rules exclude dependency lockfiles. Retain coverage of
        # original source files that are deliberately absent from the projection.
        (root / 'settings.txt').write_text('aws_access_key_id = ' + json.dumps(secret) + '\n')
        report, _, _ = self.assessed(root, 'metadata-secret')
        self.assertTrue(any(f['kind'] == 'secret' for f in report['findings']))
        self.assertNotIn(secret, json.dumps(report))

    def test_patch_edge_cannot_hide_production_promotion_of_dev_package(self):
        root = self.tree('patch-edge-promotion', lodash=True, dev=True)
        manifest = root / 'package.json'
        package = json.loads(manifest.read_text())
        package['dependencies']['parent'] = '1.0.0'
        manifest.write_text(json.dumps(package))
        lock = root / 'yarn.lock'
        lock.write_text(lock.read_text() + '\n' + npm('parent', '1.0.0') +
            '  dependencies:\n    lodash: "patch:lodash@npm%3A4.17.20#./fixture.patch"\n\n'
            '"lodash@patch:lodash@npm%3A4.17.20#./fixture.patch":\n  version: 4.17.20\n'
            '  resolution: "lodash@patch:lodash@npm%3A4.17.20#./fixture.patch::version=4.17.20&hash=abcdef"\n')
        (root / 'fixture.patch').write_text('')
        inventory = self.scan(root, 'patch-edge-inventory', 'vuln', True)
        production = self.scan(root, 'patch-edge-production', 'vuln')
        packages = [p for r in inventory['Results'] for p in r.get('Packages', [])]
        self.assertTrue(any(p['Name'] == 'lodash' and p.get('Dev') for p in packages))
        self.assertFalse(any(p['Name'] == 'lodash' for r in production['Results'] for p in r.get('Packages', [])))
        with self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_patch_dependency$'):
            self.assessed(root, 'patch-edge-assessed')

    def test_helm_entry_limit_rejected_by_warning_policy(self):
        for size in (1, 6):
            root = self.root / ('helm-' + str(size))
            root.mkdir()
            with tarfile.open(root / 'fixture.tgz', 'w:gz') as archive:
                for name, data in {
                    'fixture/Chart.yaml': b'apiVersion: v2\nname: fixture\nversion: 1.0.0\n',
                    'fixture/templates/pod.yaml': b'apiVersion: v1\nkind: Pod\nmetadata:\n  name: fixture\nspec:\n  containers:\n    - name: fixture\n      image: nginx:1.25\n',
                    'fixture/payload.txt': b'x' * (size * 1024 * 1024),
                }.items():
                    entry = tarfile.TarInfo(name)
                    entry.size = len(data)
                    archive.addfile(entry, io.BytesIO(data))
            if size == 6:
                with self.assertRaisesRegex(gate.GateError, '^scanner_warning$'):
                    self.scan(root, 'helm-large')
            else:
                self.assertTrue(self.scan(root, 'helm-small').get('Results'))

    def test_helm_archive_templates_are_collected(self):
        pod = ('apiVersion: v1\nkind: Pod\nmetadata:\n  name: {}\nspec:\n  containers:\n'
               '    - name: app\n      image: nginx:1.25\n      securityContext:\n        privileged: true\n')
        def chart(name, version, templates):
            root = self.tree(name)
            with tarfile.open(root / 'fixture.tgz', 'w:gz') as archive:
                files = dict({'Chart.yaml': 'apiVersion: v2\nname: fixture\nversion: ' + version + '\n'},
                             **{'templates/' + t: body for t, body in templates.items()})
                for path, body in files.items():
                    entry = tarfile.TarInfo('fixture/' + path)
                    entry.size = len(body.encode())
                    archive.addfile(entry, io.BytesIO(body.encode()))
            return self.assessed(root, name)[0]
        namespace = 'apiVersion: v1\nkind: Namespace\nmetadata:\n  name: fixture\n'
        # Trivy reports archive templates as '<archive>:<template>' Targets.
        clean = chart('helm-namespace', '1.0.0', {'namespace.yaml': namespace})
        self.assertIn(('fixture.tgz:templates/namespace.yaml', 'config', 'helm'), clean['targets'])
        base = chart('helm-base', '1.0.0', {'namespace.yaml': namespace, 'pod.yaml': pod.format('a')})
        self.assertEqual(len([f for f in base['findings'] if f['kind'] == 'misconfiguration']), 3)
        # A version bump and shifted rendered lines keep existing findings.
        moved = chart('helm-moved', '1.1.0', {'namespace.yaml': namespace,
                                              'pod.yaml': '# fixture\n' + pod.format('a')})
        self.assertEqual(gate.compare(base, moved), [])
        added = chart('helm-added', '1.0.0', {'namespace.yaml': namespace, 'pod.yaml': pod.format('a'),
                                              'second.yaml': pod.format('b')})
        self.assertEqual(len(gate.compare(base, added)), 3)


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]])
