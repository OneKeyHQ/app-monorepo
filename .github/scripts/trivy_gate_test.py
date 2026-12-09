"""Run with python3 -I .github/scripts/trivy_gate_test.py (stdlib only)."""

import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import sys
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location('gate', Path(__file__).with_name('trivy_gate.py'))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def vulnerability(id='CVE-A', version='1', severity='HIGH'):
    return {'PkgName': 'example', 'VulnerabilityID': id, 'InstalledVersion': version,
            'Severity': severity}


class GateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        for name in ('yarn.lock', 'apps/desktop/app/yarn.lock', 'source.txt', 'Dockerfile'):
            file = self.root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(self.npm_lockfile() if name.endswith('yarn.lock')
                            else 'first fake credential\nsecond fake credential\n')
        self.key = b'ephemeral-test-key'
        self.report = {'SchemaVersion': 2, 'ArtifactType': 'filesystem',
                       'Trivy': {'Version': gate.VERSION}, 'Results': [
            {'Target': name, 'Class': 'lang-pkgs', 'Type': 'yarn',
             'Packages': [{'ID': 'example@1', 'Name': 'example', 'Version': '1'}], 'Vulnerabilities': []}
            for name in ('yarn.lock', 'apps/desktop/app/yarn.lock')]}

    def collect(self, report):
        return gate.collect(report, self.root, self.key)

    def pair(self, base, merge):
        a, b = copy.deepcopy(self.report), copy.deepcopy(self.report)
        a['Results'][0]['Vulnerabilities'] = base
        b['Results'][0]['Vulnerabilities'] = merge
        return gate.compare(self.collect(a), self.collect(b))

    def test_identical_and_reordered(self):
        self.assertEqual(self.pair([vulnerability(), vulnerability('CVE-B')],
                                   [vulnerability('CVE-B'), vulnerability()]), [])

    def test_equal_total_different_vulnerability(self):
        self.assertEqual(self.pair([vulnerability()], [vulnerability('CVE-B')])[0]['count'], 1)

    def test_duplicate_instances(self):
        self.assertEqual(self.pair([vulnerability()], [vulnerability()] * 2)[0]['count'], 1)

    def test_fewer_instances(self):
        self.assertEqual(self.pair([vulnerability()] * 2, [vulnerability()]), [])

    def test_version_replacement_is_new(self):
        self.assertEqual(len(self.pair([vulnerability()], [vulnerability(version='2')])), 1)

    def test_severity_escalation_is_new(self):
        self.assertEqual(len(self.pair([vulnerability()], [vulnerability(severity='CRITICAL')])), 1)

    def secret_report(self, start=1, end=1):
        result = copy.deepcopy(self.report)
        result['Results'].append({'Target': 'source.txt', 'Class': 'secret',
            'Secrets': [{'RuleID': 'test-rule', 'Severity': 'HIGH', 'Match': '***',
                         'StartLine': start, 'EndLine': end}]})
        return result

    def test_redacted_secret_collision(self):
        first = self.collect(self.secret_report())
        second = self.collect(self.secret_report(2, 2))
        self.assertEqual(len(gate.compare(first, second)), 1)

    def test_secret_line_move(self):
        first = self.collect(self.secret_report())
        (self.root / 'source.txt').write_text('\nfirst fake credential\n')
        self.assertEqual(gate.compare(first, self.collect(self.secret_report(2, 2))), [])

    def test_secret_duplicate(self):
        one = self.secret_report()
        two = copy.deepcopy(one)
        two['Results'][-1]['Secrets'] *= 2
        self.assertEqual(gate.compare(self.collect(one), self.collect(two))[0]['count'], 1)

    def test_secret_missing_or_out_of_range_location(self):
        for start, end in ((0, 1), (None, 1), (1, 500)):
            with self.subTest(start=start, end=end), self.assertRaises(gate.GateError):
                self.collect(self.secret_report(start, end))

    def test_secret_identity_uses_lf_lines_only(self):
        finding = {'StartLine': 1, 'EndLine': 1}
        identities = []
        for credential in (b'first', b'second'):
            (self.root / 'source.txt').write_bytes(b'prefix\r' + credential + b'\n')
            identities.append(gate.source_identity(self.root, 'source.txt', finding, self.key))
        self.assertNotEqual(identities[0], identities[1])
        (self.root / 'source.txt').write_bytes(b'one\r\nfake credential\r\n')
        second = gate.source_identity(self.root, 'source.txt', {'StartLine': 2, 'EndLine': 2}, self.key)
        (self.root / 'source.txt').write_bytes(b'one\r\nother credential\r\n')
        self.assertNotEqual(second, gate.source_identity(self.root, 'source.txt',
                                                         {'StartLine': 2, 'EndLine': 2}, self.key))

    def test_terraform_module_result_may_disappear_with_its_last_file(self):
        module = self.root / 'infra'
        module.mkdir()
        (module / 'README.md').write_text('module notes\n')
        base = [('infra', 'config', 'terraform'), ('yarn.lock', 'lang-pkgs', 'yarn')]
        merge = [('yarn.lock', 'lang-pkgs', 'yarn')]
        gate.verify_target_coverage(base, merge, self.root)
        for name in ('main.tf', 'main.tf.json'):
            (module / name).write_text('{}\n')
            with self.subTest(name=name), self.assertRaisesRegex(gate.GateError, '^lost_target_coverage$'):
                gate.verify_target_coverage(base, merge, self.root)
            (module / name).unlink()
        # File Targets still count as lost coverage while the file exists.
        with self.assertRaisesRegex(gate.GateError, '^lost_target_coverage$'):
            gate.verify_target_coverage([('Dockerfile', 'config', 'dockerfile')], [], self.root)

    def test_misconfiguration_resource_identity(self):
        a = copy.deepcopy(self.report)
        a['Results'].append({'Target': 'Dockerfile', 'Class': 'config', 'Type': 'dockerfile',
            'Misconfigurations': [{'ID': 'AVD-1', 'Severity': 'HIGH',
                                  'CauseMetadata': {'Resource': 'USER', 'StartLine': 1}}]})
        b = copy.deepcopy(a)
        b['Results'][-1]['Misconfigurations'][0]['CauseMetadata']['StartLine'] = 2
        self.assertEqual(gate.compare(self.collect(a), self.collect(b)), [])
        b['Results'][-1]['Misconfigurations'][0]['CauseMetadata']['Resource'] = 'RUN'
        self.assertEqual(len(gate.compare(self.collect(a), self.collect(b))), 1)

    def test_invalid_report_structures(self):
        cases = [None, {}, dict(self.report, SchemaVersion=1), dict(self.report, Results=None),
                 dict(self.report, Results=[]), dict(self.report, Trivy={'Version': '0.69.0'}),
                 dict(self.report, ArtifactType='container_image')]
        for report in cases:
            with self.subTest(report=report), self.assertRaises(gate.GateError):
                self.collect(report)

    def test_missing_inventory(self):
        del self.report['Results'][0]['Packages']
        with self.assertRaisesRegex(gate.GateError, 'missing_lockfile_inventory'):
            self.collect(self.report)

    def test_malformed_finding(self):
        for value in (None, {}, [None], [{'Severity': 'HIGH'}]):
            report = copy.deepcopy(self.report)
            report['Results'][0]['Vulnerabilities'] = value
            with self.subTest(value=value), self.assertRaises(gate.GateError):
                self.collect(report)

    def test_missing_bad_json(self):
        with self.assertRaises(gate.GateError):
            gate.read_json(self.root / 'missing.json')
        (self.root / 'bad.json').write_text('{fake sensitive source')
        with self.assertRaisesRegex(gate.GateError, '^missing_or_invalid_report$'):
            gate.read_json(self.root / 'bad.json')

    def test_directory_targets_are_in_tree_module_results(self):
        (self.root / 'infra').mkdir()
        (self.root / 'outside').symlink_to(self.root.parent)
        for target in ('.', 'infra'):
            report = copy.deepcopy(self.report)
            report['Results'].append({'Target': target, 'Class': 'config', 'Type': 'terraform',
                                      'Misconfigurations': []})
            with self.subTest(target=target):
                self.assertIn((target, 'config', 'terraform'), self.collect(report)['targets'])
                report['Results'][-1]['Misconfigurations'] = [
                    {'ID': 'AVD-1', 'Severity': 'HIGH', 'CauseMetadata': {'StartLine': 1, 'EndLine': 1}}]
                # Findings that need source lines still require a regular file.
                with self.assertRaisesRegex(gate.GateError, '^missing_target$'):
                    self.collect(report)
        for target, error in (('missing-module', 'missing_target'), ('outside', 'target_outside_tree')):
            report = copy.deepcopy(self.report)
            report['Results'].append({'Target': target, 'Class': 'config', 'Type': 'terraform'})
            with self.subTest(target=target), self.assertRaisesRegex(gate.GateError, '^' + error + '$'):
                self.collect(report)

    def test_helm_archive_targets_use_rendered_lines(self):
        (self.root / 'charts').mkdir()
        (self.root / 'charts/app.tgz').write_bytes(b'archive')
        (self.root / 'link.tgz').symlink_to(self.root / 'charts/app.tgz')
        def finding(start, lines, rule='KSV-0017'):
            return {'ID': rule, 'Severity': 'HIGH', 'CauseMetadata': {
                'StartLine': start, 'EndLine': start + len(lines) - 1,
                'Code': {'Lines': [{'Number': start + i, 'Content': line} for i, line in enumerate(lines)]}}}
        def helm(target, *misconfigurations):
            report = copy.deepcopy(self.report)
            report['Results'].append({'Target': target, 'Class': 'config', 'Type': 'helm',
                                      'Misconfigurations': list(misconfigurations)})
            return report
        privileged = ['    - name: app', '      securityContext:', '        privileged: true']
        base = self.collect(helm('charts/app.tgz:templates/pod.yaml', finding(8, privileged)))
        self.assertIn(('charts/app.tgz:templates/pod.yaml', 'config', 'helm'), base['targets'])
        # Rendered lines that move keep their identity; changed lines do not.
        moved = self.collect(helm('charts/app.tgz:templates/pod.yaml', finding(12, privileged)))
        self.assertEqual(gate.compare(base, moved), [])
        changed = self.collect(helm('charts/app.tgz:templates/pod.yaml',
                                    finding(8, privileged[:2] + ['        privileged: yes'])))
        self.assertEqual(len(gate.compare(base, changed)), 1)
        # Reported lines must cover exactly the finding range.
        partial = finding(8, privileged)
        partial['CauseMetadata']['EndLine'] = 11
        missing = finding(8, privileged)
        del missing['CauseMetadata']['Code']
        for broken in (partial, missing):
            with self.subTest(broken=broken), self.assertRaisesRegex(gate.GateError, '^missing_source_range$'):
                self.collect(helm('charts/app.tgz:templates/pod.yaml', broken))
        for target, error in (('charts/app.tgz:../pod.yaml', 'invalid_target'),
                              ('charts/missing.tgz:templates/pod.yaml', 'missing_target'),
                              ('link.tgz:templates/pod.yaml', 'missing_target'),
                              ('charts/app.zip:templates/pod.yaml', 'missing_target')):
            with self.subTest(target=target), self.assertRaisesRegex(gate.GateError, '^' + error + '$'):
                self.collect(helm(target))
        # A rendered template counts as removed only with its archive.
        lost = [('charts/app.tgz:templates/pod.yaml', 'config', 'helm')]
        with self.assertRaisesRegex(gate.GateError, '^lost_target_coverage$'):
            gate.verify_target_coverage(lost, [], self.root)
        (self.root / 'link.tgz').unlink()
        (self.root / 'charts/app.tgz').unlink()
        gate.verify_target_coverage(lost, [], self.root)
        gate.verify_target_coverage([('charts/app/templates/pod.yaml', 'config', 'helm')], [], self.root)

    def test_path_escape(self):
        for target in ('../secret', '/etc/passwd'):
            with self.assertRaises(gate.GateError):
                gate.source_file(self.root, target)

    def test_revision_db_and_policy_validation(self):
        expected = dict(base='a' * 40, head='b' * 40, merge='c' * 40)
        meta = dict(expected, revision=expected['base'], complete=True,
                    database='db', binary='binary', policy=gate.digest(gate.canonical(gate.POLICY)))
        a = {'metadata': meta}
        b = {'metadata': dict(meta, revision=expected['merge'])}
        gate.verify_pair(a, b, expected)
        for name in ('database', 'binary', 'policy', 'base', 'head', 'merge', 'revision', 'complete'):
            changed = copy.deepcopy(b)
            changed['metadata'][name] = 'wrong'
            with self.subTest(field=name), self.assertRaises(gate.GateError):
                gate.verify_pair(a, changed, expected)

    def test_wrong_merge_parents(self):
        with patch.object(gate, 'git', side_effect=[b'c' * 40, b'd' * 40 + b' ' + b'b' * 40]):
            with self.assertRaisesRegex(gate.GateError, 'merge_parents_mismatch'):
                gate.verify_revisions(self.root, 'a' * 40, 'b' * 40, 'c' * 40)

    def test_scanner_warning_fails_without_text_leak(self):
        for level in ('WARN', 'ERROR', 'FATAL'):
            with patch.object(gate, 'execute', return_value=(b'', (level + ' private source').encode())):
                with self.assertRaisesRegex(gate.GateError, '^scanner_warning$'):
                    gate.scan('trivy', self.root, self.root / 'out', self.root, self.root, {})

    def npm_lockfile(self, name='example', version='1'):
        identity = name + '@npm:' + version
        return (json.dumps(identity) + ':\n  version: ' + version
                + '\n  resolution: ' + json.dumps(identity) + '\n')

    def git_lockfile(self, revision='a' * 40):
        selector = 'example@https://github.com/example/project#' + 'a' * 40
        return (json.dumps(selector) + ':\n  version: 1.0.0\n  resolution: '
                + json.dumps('example@https://github.com/example/project#commit=' + revision)
                + '\n  dependencies:\n    registry-package: "npm:^1"\n')

    def yarn_warning(self, lockfile):
        error = "unknown protocol: 'https', line: " + lockfile.splitlines()[0].removeprefix('"')
        return ('2026-10-12T00:00:00Z\tWARN\t[yarn] Protocol error\terr='
                + json.dumps(error) + '\n').encode()

    def test_unchanged_pinned_git_dependency_allows_only_its_warning(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        lockfile = self.git_lockfile()
        (base / 'yarn.lock').write_text(lockfile)
        (merge / 'yarn.lock').write_text(lockfile + '\n"registry-package@npm:^1":\n  version: 1.1.0\n')
        allowed = gate.yarn_git_warnings(base, merge, base)
        output = self.root / 'out'
        output.write_text(json.dumps(self.report))
        with patch.object(gate, 'execute', return_value=(b'', self.yarn_warning(lockfile))):
            self.assertEqual(gate.scan('trivy', merge, output, self.root, self.root, {},
                                      allowed_warnings=allowed['merge']), self.report)
        for log in (self.yarn_warning(lockfile) + b'WARN another private error',
                    self.yarn_warning(lockfile) * 2,
                    self.yarn_warning(lockfile).replace(b'[yarn]', b'[npm]'), b''):
            with self.subTest(log_shape=len(log)), \
                 patch.object(gate, 'execute', return_value=(b'', log)), \
                 self.assertRaisesRegex(gate.GateError, '^scanner_warning$'):
                gate.scan('trivy', merge, output, self.root, self.root, {},
                          allowed_warnings=allowed['merge'])

    def test_git_warning_cannot_hide_adjacent_npm_entries(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        git_entry = self.git_lockfile()
        npm_entry = ('"lodash@npm:4.17.20":\n  version: 4.17.20\n'
                     '  resolution: "lodash@npm:4.17.20"\n')
        (base / 'yarn.lock').write_text(git_entry)
        for before in (False, True):
            for separator in ('', '  \n', '# comment\n'):
                candidate = (npm_entry + separator + git_entry if before
                             else git_entry + separator + npm_entry)
                (merge / 'yarn.lock').write_text(candidate)
                with self.subTest(before=before, separator=repr(separator)), \
                     self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_block$'):
                    gate.yarn_git_warnings(base, merge, base)
            for newline in ('\n', '\r\n'):
                candidate = (npm_entry + '\n' + git_entry if before
                             else git_entry + '\n' + npm_entry)
                (merge / 'yarn.lock').write_bytes(candidate.replace('\n', newline).encode())
                allowed = gate.yarn_git_warnings(base, merge, base)
                self.assertEqual(sum(allowed['merge'].values()), 1)
        for indent in ('  ', '\t', '\u00a0'):
            candidate = ''.join(indent + line + '\n' for line in npm_entry.splitlines()) + git_entry
            (merge / 'yarn.lock').write_text(candidate)
            with self.subTest(indent=repr(indent)), \
                 self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_block$'):
                gate.yarn_git_warnings(base, merge, base)
        for candidate in (git_entry.replace('\n', '\r\n') + '\r\n' + npm_entry + '\n',
                          (git_entry + '\n' + npm_entry).replace('\n', '\r')):
            (merge / 'yarn.lock').write_bytes(candidate.encode())
            with self.subTest(newlines=repr(candidate[-5:])), \
                 self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_block$'):
                gate.yarn_git_warnings(base, merge, base)

    def test_every_yarn_block_requires_entry_separators(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        npm = '"lodash@npm:4.17.20":\n  version: 4.17.20\n  resolution: "lodash@npm:4.17.20"\n'
        metadata = '__metadata:\n  version: 8\n  cacheKey: 10c0\n'
        for prefix in (metadata, self.npm_lockfile('is-number', '7.0.0'),
                       '"local@workspace:.":\n  version: 0.0.0-use.local\n',
                       '"local@file:.":\n  version: 1\n'):
            (base / 'yarn.lock').write_text(metadata + '\n' + npm)
            for separator in ('', '  \n', '# comment\n'):
                (merge / 'yarn.lock').write_text(prefix + separator + npm)
                with self.subTest(prefix=prefix.splitlines()[0], separator=repr(separator)), \
                     self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_block$'):
                    gate.yarn_git_warnings(base, merge, base)

    def test_changed_or_new_git_dependency_fails_coverage(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        lockfile = self.git_lockfile()
        (base / 'yarn.lock').write_text(lockfile)
        for candidate in (self.git_lockfile('b' * 40),
                          lockfile.replace('version: 1.0.0', 'version: 2.0.0'),
                          lockfile.replace('"npm:^1"', '"npm:^2"'),
                          lockfile + '\n' + lockfile.replace('example@', 'new-package@')):
            (merge / 'yarn.lock').write_text(candidate)
            with self.subTest(candidate_length=len(candidate)), \
                 self.assertRaisesRegex(gate.GateError, '^changed_unsupported_dependency$'):
                gate.yarn_git_warnings(base, merge, base)
        (merge / 'yarn.lock').write_text('')
        allowed = gate.yarn_git_warnings(base, merge, base)
        self.assertEqual(sum(allowed['base'].values()), 1)
        self.assertEqual(sum(allowed['merge'].values()), 0)

    def test_unpinned_or_other_git_protocol_remains_unsupported(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        for invalid in (self.git_lockfile('main'),
                        self.git_lockfile().replace('https:', 'git+https:'),
                        self.git_lockfile().replace('github.com', 'other.invalid')):
            for root in (base, merge):
                (root / 'yarn.lock').write_text(invalid)
            with self.subTest(candidate_length=len(invalid)), \
                 self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_source$'):
                gate.yarn_git_warnings(base, merge, base)

    def test_local_yarn_sources_fail_closed_even_when_unchanged(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        for protocol, location in (('file', './vendor/lodash.tgz'), ('link', './vendor/lodash'),
                                   ('portal', './vendor/lodash')):
            entry = (json.dumps('lodash@' + protocol + ':' + location + '::locator=fixture%40workspace%3A.')
                     + ':\n  version: 4.17.20\n  resolution: '
                     + json.dumps('lodash@' + protocol + ':' + location + '::locator=fixture%40workspace%3A.')
                     + '\n')
            for base_lockfile in (self.npm_lockfile(), self.npm_lockfile() + '\n' + entry):
                (base / 'yarn.lock').write_text(base_lockfile)
                (merge / 'yarn.lock').write_text(self.npm_lockfile() + '\n' + entry)
                with self.subTest(protocol=protocol, unchanged=entry in base_lockfile), \
                     self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_source$'):
                    gate.yarn_git_warnings(base, merge, base)

    def file_tarball(self, root, manifest_version='1.2.3'):
        archive = root / 'tools/vendor/local.tgz'
        archive.parent.mkdir(parents=True)
        manifest = json.dumps({'name': '@fixture/local', 'version': manifest_version}).encode()
        with tarfile.open(archive, 'w:gz') as tar:
            entry = tarfile.TarInfo('package/package.json')
            entry.size = len(manifest)
            tar.addfile(entry, io.BytesIO(manifest))
        locator = 'locator=%40fixture%2Fclient%40workspace%3Apackages%2Fclient'
        short_hash = hashlib.sha512(archive.read_bytes()).hexdigest()[:6]
        source = '../../vendor/local.tgz'
        descriptor = f'@fixture/local@file:{source}::{locator}'
        resolution = f'@fixture/local@file:{source}#{source}::hash={short_hash}&{locator}'
        block = json.dumps(descriptor) + ':\n  version: 1.2.3\n  resolution: ' + json.dumps(resolution)
        (root / 'tools/yarn.lock').write_text(block + '\n')
        return archive, block

    def test_file_tarball_is_admitted_from_a_nested_workspace_and_scanned(self):
        archive, block = self.file_tarball(self.root)
        archive.rename(archive.with_name('local#archive.tgz'))
        block = block.replace('local.tgz', 'local%23archive.tgz')
        (self.root / 'tools/yarn.lock').write_text(block + '\n')
        self.assertEqual(gate.yarn_git_warnings(self.root, self.root, self.root), {'base': {}, 'merge': {}})
        self.assertEqual(gate.yarn_file_scan_identity(self.root, 'tools/yarn.lock',
                         block.splitlines()[0], block), '@fixture/local@npm:1.2.3')
        self.assertEqual(gate.yarn_packages(self.root)['tools/yarn.lock'],
                         {('@fixture/local@1.2.3', '1.2.3'): '@fixture/local'})

    def test_file_tarball_rejects_changes_without_a_trusted_base_record(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        archive, block = self.file_tarball(merge)
        with self.assertRaisesRegex(gate.GateError, '^unverified_yarn_tarball$'):
            gate.yarn_git_warnings(base, merge, base)

        base_archive = base / 'tools/vendor/local.tgz'
        base_archive.parent.mkdir(parents=True)
        base_archive.write_bytes(archive.read_bytes())
        (base / 'tools/yarn.lock').write_text(block + '\n')
        self.assertEqual(gate.yarn_git_warnings(base, merge, base), {'base': {}, 'merge': {}})

        merge_lock = merge / 'tools/yarn.lock'
        merge_lock.write_text(block + '\n  linkType: hard\n')
        with self.assertRaisesRegex(gate.GateError, '^unverified_yarn_tarball$'):
            gate.yarn_git_warnings(base, merge, base)

        original = archive.read_bytes()
        archive.write_bytes(original + b'altered')
        merge_lock.write_text(block + '\n')
        with self.assertRaisesRegex(gate.GateError, '^yarn_tarball_hash_mismatch$'):
            gate.yarn_git_warnings(base, merge, base)
        old = hashlib.sha512(original).hexdigest()[:6]
        new = hashlib.sha512(archive.read_bytes()).hexdigest()[:6]
        merge_lock.write_text(block.replace('hash=' + old, 'hash=' + new) + '\n')
        with self.assertRaisesRegex(gate.GateError, '^unverified_yarn_tarball$'):
            gate.yarn_git_warnings(base, merge, base)

    def test_file_tarball_requires_policy_approval_even_when_target_and_merge_match(self):
        base, policy = self.root / 'target', self.root / 'policy'
        policy.mkdir()
        archive, block = self.file_tarball(base)
        with self.assertRaisesRegex(gate.GateError, '^unapproved_yarn_tarball$'):
            gate.yarn_git_warnings(base, base, policy)

        approved_archive = policy / 'tools/vendor/local.tgz'
        approved_archive.parent.mkdir(parents=True)
        approved_archive.write_bytes(archive.read_bytes())
        approved_lock = policy / 'tools/yarn.lock'
        approved_lock.write_text(block + '\n  linkType: hard\n')
        with self.assertRaisesRegex(gate.GateError, '^unapproved_yarn_tarball$'):
            gate.yarn_git_warnings(base, base, policy)

        approved_lock.write_bytes((base / 'tools/yarn.lock').read_bytes())
        self.assertEqual(gate.yarn_git_warnings(base, base, policy), {'base': {}, 'merge': {}})

    def test_file_tarball_rejects_wrong_identity_and_paths(self):
        archive, block = self.file_tarball(self.root, manifest_version='1.2.4')
        with self.assertRaisesRegex(gate.GateError, '^yarn_tarball_identity_mismatch$'):
            gate.yarn_file_scan_identity(self.root, 'tools/yarn.lock', block.splitlines()[0], block)
        lock = self.root / 'tools/yarn.lock'
        for path in ('/vendor/local.tgz', '../../../../vendor/local.tgz',
                     '%2e%2e/%2e%2e/%2e%2e/%2e%2e/vendor/local.tgz', '../../vendor'):
            lock.write_text(block.replace('../../vendor/local.tgz', path) + '\n')
            with self.subTest(path=path), self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_source$'):
                gate.yarn_source_entries(self.root)
        lock.write_text(block + '\n')
        target = archive.with_name('other.tgz')
        archive.rename(target)
        archive.symlink_to(target.name)
        with self.assertRaisesRegex(gate.GateError, '^missing_target$'):
            gate.yarn_source_entries(self.root)

    def test_git_entries_production_reachability(self):
        def git(name):
            return (json.dumps(name + '@https://github.com/example/' + name + '#' + 'a' * 40)
                    + ':\n  version: 1.0.0\n  resolution: '
                    + json.dumps(name + '@https://github.com/example/' + name + '#commit=' + 'a' * 40) + '\n')
        def edge(name):
            return '    ' + name + ': ' + json.dumps('https://github.com/example/' + name + '#' + 'a' * 40) + '\n'
        lockfile = ('"fixture@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "fixture@workspace:."\n'
                    '  dependencies:\n' + edge('direct') + '    parent: "npm:1"\n\n'
                    + self.npm_lockfile('parent', '1') + '  dependencies:\n' + edge('child') + '\n'
                    + git('direct') + '  dependencies:\n' + edge('nested') + '\n'
                    + git('child') + '\n' + git('nested'))
        root = self.root / 'git-reachability'
        root.mkdir()
        (root / 'yarn.lock').write_text(lockfile)
        def production(manifest, parent_dev):
            (root / 'package.json').write_text(json.dumps(manifest))
            packages = [] if parent_dev is None else [{'ID': 'parent@1', 'Name': 'parent', 'Dev': parent_dev}]
            inventory = {'Results': [{'Target': 'yarn.lock', 'Class': 'lang-pkgs', 'Type': 'yarn',
                                      'Packages': packages}]}
            return {json.loads(header[:-1]).split('@https')[0]
                    for _, header in gate.yarn_production(root, inventory)[1]}
        dev = {'devDependencies': {'direct': 'x', 'parent': '1'}}
        self.assertEqual(production(dev, True), set())
        # A direct production edge also promotes the Git entries it depends on.
        self.assertEqual(production({'dependencies': {'direct': 'x'}, 'devDependencies': {'parent': '1'}}, True),
                         {'direct', 'nested'})
        self.assertEqual(production({'optionalDependencies': {'direct': 'x'}}, True), {'direct', 'nested'})
        # Transitive promotion follows Trivy's classification of the parent.
        self.assertEqual(production(dev, False), {'child'})
        # A parent missing from the inventory is treated as production.
        self.assertEqual(production(dev, None), {'child'})

    def test_production_reachable_packages_are_promoted(self):
        root = self.root / 'promotion'
        (root / 'packages/ws').mkdir(parents=True)
        def workspace(name, path, edges):
            return (json.dumps(name + '@workspace:' + path) + ':\n  version: 0.0.0-use.local\n  resolution: '
                    + json.dumps(name + '@workspace:' + path) + '\n  dependencies:\n' + edges)
        (root / 'package.json').write_text(json.dumps({
            'name': 'fixture', 'dependencies': {'parent': '1'},
            'devDependencies': {'alias': 'npm:example@1', 'example': '1'},
            'resolutions': {'parent/pinned': '2'}}))
        (root / 'packages/ws/package.json').write_text(json.dumps({'name': 'ws', 'dependencies': {'alias': 'npm:example@1'}}))
        (root / 'yarn.lock').write_text(
            workspace('fixture', '.', '    alias: "npm:example@1"\n    example: "npm:1"\n'
                      '    parent: "npm:1"\n') + '\n'
            + workspace('ws', 'packages/ws', '    alias: "npm:example@1"\n') + '\n'
            + self.npm_lockfile('parent', '1') + '  dependencies:\n    child: "npm:^\\u0031"\n'
            + '    pinned: "npm:1"\n\n'
            + '"alias@npm:example@1":\n  version: 1\n  resolution: "example@npm:1"\n\n'
            + '"child@npm:^1":\n  version: 1\n  resolution: "child@npm:1"\n\n'
            + '"pinned@npm:2":\n  version: 2\n  resolution: "pinned@npm:2"\n\n'
            + self.npm_lockfile('example', '1'))
        packages = {'alias@1': True, 'child@1': True, 'example@1': True, 'parent@1': False, 'pinned@2': True}
        inventory = {'Results': [{'Target': 'yarn.lock', 'Class': 'lang-pkgs', 'Type': 'yarn',
            'Packages': [{'ID': i, 'Name': i.split('@')[0], 'Version': i.split('@')[1], 'Dev': d}
                         for i, d in packages.items()],
            'Vulnerabilities': [dict(vulnerability('CVE-' + i), PkgID=i) for i in packages]}]}
        production = {'Results': [{'Target': 'yarn.lock', 'Class': 'lang-pkgs', 'Type': 'yarn',
            'Packages': [{'ID': 'parent@1', 'Name': 'parent', 'Version': '1'}],
            'Vulnerabilities': [dict(vulnerability('CVE-parent@1'), PkgID='parent@1')]}]}
        promoted, _, _ = gate.reconcile_yarn_reachability(root, inventory, production)
        # Trivy loses a workspace's production alias, an escaped edge and a
        # resolutions override; example@1 stays development-only.
        self.assertEqual(sorted(v['PkgID'] for v in promoted['Results'][0]['Vulnerabilities']),
                         ['alias@1', 'child@1', 'parent@1', 'pinned@2'])
        self.assertEqual(sorted(p['ID'] for p in promoted['Results'][0]['Packages']),
                         ['alias@1', 'child@1', 'parent@1', 'pinned@2'])
        # An edge with no lockfile entry and no resolutions override fails closed.
        (root / 'yarn.lock').write_text((root / 'yarn.lock').read_text().replace(
            '    child: "npm:^\\u0031"\n', '    child: "npm:^\\u0031"\n    unknown: "npm:1"\n'))
        with self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_reachability$'):
            gate.reconcile_yarn_reachability(root, inventory, production)

    def test_resolutions_apply_to_matching_parent_and_range_only(self):
        # Layouts and outcomes match Yarn 4.12 lockfiles and `yarn why`.
        def tree(name, dependencies, resolutions, edges, entries):
            root = self.root / name
            root.mkdir()
            (root / 'package.json').write_text(json.dumps({
                'name': 'fx', 'dependencies': dependencies,
                'devDependencies': {} if 'lodash' in dependencies else {'lodash': '4.17.21'},
                'resolutions': resolutions}))
            (root / 'yarn.lock').write_text(
                '"fx@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "fx@workspace:."\n'
                '  dependencies:\n' + edges + '\n'
                + self.npm_lockfile('async', '2.6.4') + '  dependencies:\n    lodash: "npm:^4.17.14"\n\n'
                + '\n'.join(entries))
            return root
        exact = [self.npm_lockfile('lodash', version) for version in ('4.17.20', '4.17.21')]
        ranged = '"lodash@npm:^4.17.14":\n  version: 4.18.1\n  resolution: "lodash@npm:4.18.1"\n'
        async_edges = '    async: "npm:2.6.4"\n    lodash: "npm:4.17.21"\n'
        cases = {
            # An override for a parent that is not installed changes nothing.
            'other-parent': ({'async': '2.6.4'}, {'async/lodash': '4.17.21', 'lodash-cli/lodash': '4.17.20'},
                             async_edges, exact, '4.17.21'),
            # A scoped override takes precedence over an existing descriptor.
            'scoped': ({'async': '2.6.4'}, {'async/lodash': '4.17.20'}, async_edges, exact + [ranged], '4.17.20'),
            'parent-version': ({'async': '2.6.4'}, {'async@2.6.4/lodash': '4.17.20'}, async_edges,
                               exact + [ranged], '4.17.20'),
            # A parent range never matches the parent's locator.
            'parent-range': ({'async': '2.6.4'}, {'async@^2.0.0/lodash': '4.17.20'}, async_edges,
                             exact[1:] + [ranged], '4.18.1'),
            'dependency-range': ({'async': '2.6.4'}, {'lodash@^4.17.14': '4.17.20'}, async_edges, exact, '4.17.20'),
            'other-range': ({'async': '2.6.4'}, {'lodash@^4.0.0': '4.17.20'}, async_edges,
                            exact[1:] + [ranged], '4.18.1'),
            # The first matching pattern wins.
            'first-match': ({'async': '2.6.4'}, {'lodash': '4.17.20', 'async/lodash': '4.17.21'},
                            '    async: "npm:2.6.4"\n', exact[:1], '4.17.20'),
            # Keys Yarn skips (globs, incomplete parses, non-string values) or
            # that match nothing leave the lockfile resolution unchanged.
            # Yarn 4.12 writes '\ufeff4.17.21' as npm:, like any semver range
            # bounded by JavaScript whitespace.
            'js-space': ({'async': '2.6.4'}, {'async/lodash': '\ufeff4.17.21'}, async_edges,
                         exact[:1] + ['"lodash@npm:\ufeff4.17.21":\n  version: 4.17.21\n'
                                      '  resolution: "lodash@npm:4.17.21"\n'], '4.17.21'),
            'skipped-keys': ({'async': '2.6.4'}, {'async/lodash': '4.17.21', 'lodash@>=4.17.0 <5.0.0': '4.17.20',
                                                  '**/lodash': '4.17.20', 'async/lodash/extra': '4.17.20',
                                                  'async/lodash@': '4.17.20', 'a b/lodash': '4.17.20',
                                                  'lodash': 4}, async_edges, exact, '4.17.21'),
        }
        dev = {'async@2.6.4': False, 'lodash@4.17.20': True, 'lodash@4.17.21': True, 'lodash@4.18.1': True}
        inventory = {'Results': [{'Target': 'yarn.lock', 'Class': 'lang-pkgs', 'Type': 'yarn',
            'Packages': [{'ID': i, 'Dev': d} for i, d in dev.items()]}]}
        for case, (dependencies, resolutions, edges, entries, expected) in cases.items():
            with self.subTest(case=case):
                root = tree(case, dependencies, resolutions, edges, entries)
                instances, _, _ = gate.yarn_production(root, inventory)
                self.assertEqual(instances, {('yarn.lock', 'async@2.6.4'), ('yarn.lock', 'lodash@' + expected)})
        # A workspace is the parent of its own dependency edges.
        root = tree('workspace-parent', {'async': '2.6.4', 'lodash': '^4.17.14'}, {'fx/lodash': '4.17.20'},
                    '    async: "npm:2.6.4"\n    lodash: "npm:^4.17.14"\n', exact[:1] + [ranged])
        self.assertEqual(gate.yarn_production(root, inventory)[0],
                         {('yarn.lock', 'async@2.6.4'), ('yarn.lock', 'lodash@4.17.20'),
                          ('yarn.lock', 'lodash@4.18.1')})
        # Ranges may contain spaces and are compared exactly, as Yarn does.
        compound = '    async: "npm:2.6.4"\n    lodash: "npm:>=4.17.0 <5.0.0"\n'
        for spacing, expected in ((' ', '4.17.20'), ('  ', '4.18.1')):
            with self.subTest(spacing=spacing):
                root = tree('compound' + str(len(spacing)), {'async': '2.6.4', 'lodash': '>=4.17.0 <5.0.0'},
                            {'lodash@>=4.17.0' + spacing + '<5.0.0': '4.17.20'}, compound,
                            exact[:1] + [ranged, '"lodash@npm:>=4.17.0 <5.0.0":\n  version: 4.18.1\n'
                                         '  resolution: "lodash@npm:4.18.1"\n'])
                self.assertEqual(gate.yarn_production(root, inventory)[0],
                                 {('yarn.lock', 'async@2.6.4'), ('yarn.lock', 'lodash@' + expected),
                                  ('yarn.lock', 'lodash@4.18.1')})
        self.assertEqual(gate.yarn_resolutions({'resolutions': {
            'async@>=2 <3/lodash': '4.17.20 ', '@s/a@1/@s/b@^2': 'npm:2.0.0', 'lodash': ''}}),
            [('async', 'npm:>=2 <3', 'lodash', None, 'npm:4.17.20 '),
             ('@s/a', 'npm:1', '@s/b', 'npm:^2', 'npm:2.0.0'), (None, None, 'lodash', None, 'npm:')])
        # JavaScript whitespace differs from Python's \s in both directions.
        for value, expected in (('\ufeff4.17.21', 'npm:\ufeff4.17.21'), ('\u00a04.17.21', 'npm:\u00a04.17.21'),
                                ('\x854.17.21', '\x854.17.21'), ('\x1c4.17.21', '\x1c4.17.21')):
            with self.subTest(value=value):
                self.assertEqual(gate.yarn_range(value), expected)
        # Patterns follow Object.entries order: array-index keys ascending, then
        # other keys in insertion order, so the global '123' override wins.
        patterns = gate.yarn_resolutions({'resolutions': {
            'fx/123': 'npm:lodash@4.17.21', '123': 'npm:lodash@4.17.20', 'b': '1', '01': '1',
            '4294967295': '1', '4294967294': '1', '0': '1'}})
        self.assertEqual([(parent, name) for parent, _, name, _, _ in patterns],
                         [(None, '0'), (None, '123'), (None, '4294967294'), ('fx', '123'), (None, 'b'),
                          (None, '01'), (None, '4294967295')])
        self.assertEqual(gate.yarn_edge(patterns, ('fx', 'workspace:.'), '123', 'npm:lodash@4.17.20'),
                         '123@npm:lodash@4.17.20')

    def test_yarn_git_url_canonicalization_retains_pinned_resolution(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        lockfile = self.git_lockfile().replace('project#commit=', 'project.git#commit=')
        for root in (base, merge):
            (root / 'yarn.lock').write_text(lockfile)
        allowed = gate.yarn_git_warnings(base, merge, base)
        self.assertEqual(sum(allowed['merge'].values()), 1)

    def test_new_silently_skipped_git_headers_cannot_hide_from_coverage(self):
        base, merge = self.root / 'base', self.root / 'merge'
        base.mkdir()
        merge.mkdir()
        lockfile = self.git_lockfile()
        (base / 'yarn.lock').write_text(lockfile)
        new = self.git_lockfile().replace('https:', 'git+https:')
        for candidate in (new.replace(':\n', ': \n', 1),
                          new.replace(':\n', ': # comment\n', 1), new.rstrip('\n'),
                          new.replace('git+https:', 'git+http\\u0073:'),
                          new.replace('@git+', '\\u0040git+'),
                          '"registry-package@npm:^1":\n  version: 1\n  resolution: "example@ht\\\n    tps://github.com/example/project#commit=' + 'a' * 40 + '"\n',
                          '"registry-package@npm:^1":\n  version: 1\n  resolution: "example@ht\\\n    tps://github.com/example/project#commit=' + 'a' * 40,
                          '\n'.join('  ' + line for line in new.splitlines()),
                          self.git_lockfile().replace('"example@https://github.com/example/project#' + 'a' * 40 + '"', '"example@npm:1.0.0"', 1),
                          '"registry-package@npm:^1":\n  version: 1\n  dependency: "example@git+https://github.com/example/project"\n'):
            (merge / 'yarn.lock').write_text(lockfile + '\n' + candidate)
            with self.subTest(candidate_length=len(candidate)), \
                 self.assertRaisesRegex(gate.GateError, '^(unsupported_yarn_block|unsupported_yarn_source|changed_unsupported_dependency)$'):
                gate.yarn_git_warnings(base, merge, base)

    def test_scan_failure_and_timeout(self):
        with self.assertRaises(gate.GateError):
            gate.execute(['/nonexistent/trivy'])
        with self.assertRaises(gate.GateError):
            gate.execute(['python3', '-c', 'raise SystemExit(7)'])

    def test_frozen_command_uses_explicit_configuration(self):
        command = gate.scan_command('trivy', self.root, self.root / 'out', self.root, self.root, True)
        for flag in ('--skip-db-update', '--skip-java-db-update', '--skip-check-update',
                     '--secret-config', '--ignorefile', '--config', '--list-all-pkgs'):
            self.assertIn(flag, command)

    def test_complete_inventory_requires_expected_packages_and_versions(self):
        (self.root / 'yarn.lock').write_text(self.npm_lockfile() + '\n' + self.npm_lockfile('added', '2'))
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(self.root, self.report, self.report)
        inventory = copy.deepcopy(self.report)
        inventory['Results'][0]['Packages'].append({'ID': 'added@3', 'Name': 'added', 'Version': '3', 'Dev': True})
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(self.root, inventory, self.report)
        inventory['Results'][0]['Packages'][-1]['Version'] = '2'
        inventory['Results'][0]['Packages'][-1]['ID'] = 'added@2'
        gate.verify_yarn_coverage(self.root, inventory, self.report)
        inventory['Results'][0]['Packages'][-1]['Dev'] = False
        with self.assertRaisesRegex(gate.GateError, '^missing_production_package$'):
            gate.verify_yarn_coverage(self.root, inventory, self.report)

    def test_npm_resolution_must_match_version_and_explicit_alias(self):
        for candidate in (self.npm_lockfile().replace('  version: 1', '  version: 2'),
                          self.npm_lockfile().replace('resolution: "example@', 'resolution: "other@')):
            (self.root / 'yarn.lock').write_text(candidate)
            with self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_source$'):
                gate.yarn_packages(self.root)
        alias = self.npm_lockfile().replace('"example@npm:1":', '"alias@npm:example@1":')
        (self.root / 'yarn.lock').write_text(alias)
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(self.root, self.report, self.report)
        aliased = copy.deepcopy(self.report)
        aliased['Results'][0]['Packages'][0]['ID'] = 'alias@1'
        gate.verify_yarn_coverage(self.root, aliased, aliased)

    def test_grouped_selectors_require_and_project_one_instance_per_name(self):
        grouped = ('"example@npm:1, example@npm:^1, zalias@npm:example@1":\n  version: 1\n'
                   '  resolution: "example@npm:1"\n  dependencies:\n    child: "npm:2"\n')
        (self.root / 'yarn.lock').write_text(grouped)
        self.assertEqual(gate.yarn_packages(self.root)['yarn.lock'],
                         {('example@1', '1'): 'example', ('zalias@1', '1'): 'example'})
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(self.root, self.report, self.report)
        destination = tempfile.TemporaryDirectory()
        self.addCleanup(destination.cleanup)
        projected = Path(destination.name) / 'projection'
        gate.project_yarn(self.root, projected)
        body = '  version: 1\n  resolution: "example@npm:1"\n  dependencies:\n    child: "npm:2"\n'
        self.assertEqual((projected / 'yarn.lock').read_text(),
                         '"example@npm:1, example@npm:^1":\n' + body + '\n"zalias@npm:example@1":\n' + body)
        # Ungrouped lockfiles keep their exact bytes.
        self.assertEqual((projected / 'apps/desktop/app/yarn.lock').read_text(), self.npm_lockfile())

    def test_distinct_packages_sharing_one_trivy_id_fail_closed(self):
        def entry(selector, resolution):
            return (json.dumps(selector) + ':\n  version: 1\n  resolution: '
                    + json.dumps(resolution) + '\n')
        for second in (entry('alias@npm:other@1', 'other@npm:1'),
                       entry('example@npm:other@1', 'other@npm:1')):
            first = (entry('alias@npm:example@1', 'example@npm:1') if second.startswith('"alias')
                     else self.npm_lockfile())
            (self.root / 'yarn.lock').write_text(first + '\n' + second)
            with self.subTest(second=second.splitlines()[0]), \
                 self.assertRaisesRegex(gate.GateError, '^ambiguous_yarn_package$'):
                gate.yarn_packages(self.root)
        # The same package reached through separate blocks remains one instance.
        patch_entry = ('"example@patch:example@npm%3A1#./fixture.patch":\n  version: 1\n'
                       '  resolution: "example@patch:example@npm%3A1#./fixture.patch::version=1&hash=abcdef"\n')
        (self.root / 'yarn.lock').write_text(self.npm_lockfile() + '\n' + patch_entry)
        self.assertEqual(gate.yarn_packages(self.root)['yarn.lock'], {('example@1', '1'): 'example'})

    def test_alias_instances_without_resolved_name_use_resolved_advisories(self):
        alias = ('"alias@npm:example@1":\n  version: 1\n  resolution: "example@npm:1"\n')
        (self.root / 'yarn.lock').write_text(self.npm_lockfile() + '\n' + alias)
        production = copy.deepcopy(self.report)
        production['Results'][0]['Packages'].append({'ID': 'alias@1', 'Name': 'alias', 'Version': '1'})
        production['Results'][0]['Vulnerabilities'] = [
            dict(vulnerability('CVE-WRONG-NAME'), PkgID='alias@1', PkgName='alias'),
            dict(vulnerability('CVE-CANONICAL'), PkgID='example@1')]
        aliases = gate.verify_yarn_coverage(self.root, production, production)
        self.assertEqual(aliases, {'yarn.lock': {'alias@1': ('example', '1')},
                                   'apps/desktop/app/yarn.lock': {}})
        renamed = copy.deepcopy(production)
        renamed['Results'][0]['Packages'][-1]['Name'] = 'example'
        self.assertEqual(gate.verify_yarn_coverage(self.root, renamed, renamed)['yarn.lock'], {})
        resolved = copy.deepcopy(self.report)
        resolved['Results'][0]['Vulnerabilities'] = [dict(vulnerability('CVE-RESOLVED'), PkgID='example@1')]
        destination = tempfile.TemporaryDirectory()
        self.addCleanup(destination.cleanup)
        with patch.object(gate, 'scan', return_value=resolved) as scan:
            assessed = gate.assess_yarn_aliases('trivy', production, aliases,
                                                Path(destination.name) / 'aliases', None, None, {})
        lockfile = scan.call_args.args[1] / 'yarn.lock'
        self.assertEqual(lockfile.read_text(), self.npm_lockfile())
        self.assertFalse((scan.call_args.args[1] / 'apps').exists())
        self.assertEqual(sorted((v['VulnerabilityID'], v['PkgID'])
                                for v in assessed['Results'][0]['Vulnerabilities']),
                         [('CVE-CANONICAL', 'example@1'), ('CVE-RESOLVED', 'alias@1')])
        self.assertEqual(len(gate.compare(self.collect(production), self.collect(assessed))), 1)
        missing = copy.deepcopy(resolved)
        missing['Results'][0]['Packages'] = []
        with patch.object(gate, 'scan', return_value=missing), \
             self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.assess_yarn_aliases('trivy', production, aliases,
                                     Path(destination.name) / 'missing', None, None, {})
        for index, field in enumerate(('Error', 'Errors')):
            partial = copy.deepcopy(resolved)
            partial['Results'][0]['Vulnerabilities'] = []
            partial['Results'][0][field] = 'partial'
            with patch.object(gate, 'scan', return_value=partial), \
                 self.assertRaisesRegex(gate.GateError, '^result_error$'):
                gate.assess_yarn_aliases('trivy', production, aliases,
                                         Path(destination.name) / f'partial{index}', None, None, {})

    def test_patch_wrapped_npm_still_requires_underlying_inventory(self):
        patch_entry = ('"added@patch:added@npm%3A2#./fixture.patch":\n'
                       '  version: 2\n'
                       '  resolution: "added@patch:added@npm%3A2#./fixture.patch::version=2&hash=abcdef"\n')
        (self.root / 'yarn.lock').write_text(self.npm_lockfile() + '\n' + patch_entry)
        with self.assertRaisesRegex(gate.GateError, '^missing_yarn_package$'):
            gate.verify_yarn_coverage(self.root, self.report, self.report)
        inventory = copy.deepcopy(self.report)
        inventory['Results'][0]['Packages'].append({'ID': 'added@2', 'Name': 'added', 'Version': '2'})
        gate.verify_yarn_coverage(self.root, inventory, inventory)
        for invalid in (patch_entry.replace('  version: 2', '  version: 3'),
                        patch_entry.replace('@patch:added@', '@patch:other@'),
                        patch_entry.replace('npm%3A2', 'file%3A.')):
            (self.root / 'yarn.lock').write_text(invalid)
            with self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_source$'):
                gate.yarn_packages(self.root)

    def test_yarn_projection_preserves_dependency_fields_and_manifest_bytes(self):
        manifest = b'{"dependencies":{"example":"1"},"optionalDependencies":{"optional":"2"}}\n'
        (self.root / 'package.json').write_bytes(manifest)
        original = self.npm_lockfile() + ('  dependencies:\n    child: "npm:2"\n'
            '  dependenciesMeta:\n    "shadow@1":\n      unplugged: true\n'
            '  peerDependenciesMeta:\n    child:\n      optional: true\n')
        (self.root / 'yarn.lock').write_text(original + '\n' + self.npm_lockfile('child', '2'))
        with self.assertRaisesRegex(gate.GateError, '^invalid_projection_destination$'):
            gate.project_yarn(self.root, self.root / 'projection')
        destination = tempfile.TemporaryDirectory()
        self.addCleanup(destination.cleanup)
        projected = Path(destination.name) / 'projection'
        gate.project_yarn(self.root, projected)
        self.assertEqual((projected / 'package.json').read_bytes(), manifest)
        self.assertEqual((self.root / 'yarn.lock').read_text(), original + '\n' + self.npm_lockfile('child', '2'))
        self.assertEqual((projected / 'yarn.lock').read_text(),
            self.npm_lockfile() + '  dependencies:\n    child: "npm:2"\n\n' + self.npm_lockfile('child', '2'))

    def test_patch_dependency_edges_cannot_change_production_reachability(self):
        destination = tempfile.TemporaryDirectory()
        self.addCleanup(destination.cleanup)
        constraint = 'patch:example@npm%3A1#./fixture.patch'
        for field in ('dependencies', 'optionalDependencies', 'devDependencies'):
            manifest = json.dumps({field: {'example': constraint}}).replace('patch:', 'p\\u0061tch:')
            (self.root / 'package.json').write_text(manifest)
            with self.subTest(field=field), self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_patch_dependency$'):
                gate.project_yarn(self.root, Path(destination.name) / field)
        (self.root / 'package.json').write_text('{}')
        (self.root / 'yarn.lock').write_text(self.npm_lockfile() + '\n' +
            self.npm_lockfile('parent', '1') + '  dependencies:\n    example: ' + json.dumps(constraint) + '\n')
        with self.assertRaisesRegex(gate.GateError, '^unsupported_yarn_patch_dependency$'):
            gate.project_yarn(self.root, Path(destination.name) / 'transitive')

    def test_workflow_versions_and_target_revision_match_gate(self):
        directory = Path(__file__).parent.parent / 'workflows'
        candidate = (directory / 'trivy.yml').read_text()
        trusted = (directory / 'trivy-pr-gate.yml').read_text()
        self.assertEqual(re.findall(r'(?m)^ +version: v([0-9.]+)$', candidate + trusted), [gate.VERSION])
        checkout = candidate.split('- name: Check installed PR-target policy\n', 1)[1].split('- name:', 1)[0]
        self.assertIn('ref: ${{ github.event.pull_request.base.sha }}', checkout)
        self.assertNotIn('default_branch', checkout)

        spec = importlib.util.spec_from_file_location('installer', Path(__file__).with_name('install_trivy.py'))
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)
        self.assertEqual(installer.VERSION, gate.VERSION)
        self.assertIn('skip-setup-trivy: true', candidate)
        self.assertNotIn('aquasecurity/setup-trivy@', candidate + trusted)
        installation = trusted.split('- name: Set up pinned Trivy\n', 1)[1].split('\n      #', 1)[0]
        self.assertIn('python3 -I trusted/.github/scripts/install_trivy.py', installation)
        self.assertNotIn('source/.github/scripts/install_trivy.py', trusted)
        self.assertIn('ref: ${{ github.workflow_sha }}', trusted)
        self.assertIn('--policy-repo trusted --policy "$POLICY_SHA"', trusted)
        self.assertIn('--policy-repo . --policy "$BASE_SHA"', candidate)

    def test_pull_requests_retain_sarif_publication(self):
        workflow = (Path(__file__).parent.parent / 'workflows/trivy.yml').read_text()
        job = workflow.split('  trivy-security-scan:\n', 1)[1].split('\n  trivy-', 1)[0]
        self.assertIn('upload-sarif', job)
        self.assertIsNone(re.search(r'(?m)^    (?:if|needs):', job))
        self.assertIn('  pull_request:\n', workflow.split('jobs:', 1)[0])

    def test_installation_routing_requires_target_workflow_and_policy(self):
        workflow = (Path(__file__).parent.parent / 'workflows/trivy.yml').read_text()
        selection = workflow.split('- name: Select trusted gate or installation scan\n', 1)[1]
        script = selection.split('run: |\n', 1)[1].split('      - name:', 1)[0]
        script = '\n'.join(line[10:] for line in script.splitlines())
        for installed_workflow, installed_policy in ((False, False), (False, True), (True, True), (True, False)):
            with self.subTest(workflow=installed_workflow, policy=installed_policy), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                for branch, present_workflow, present_policy in (
                    ('trusted', installed_workflow, installed_policy), ('default', True, True)):
                    for path, present in (('.github/workflows/trivy-pr-gate.yml', present_workflow),
                                          ('.github/scripts/trivy_gate.py', present_policy)):
                        if present:
                            file = root / branch / path
                            file.parent.mkdir(parents=True, exist_ok=True)
                            file.write_text('fixture')
                (root / 'trivy-evidence').mkdir()
                output, summary = root / 'output', root / 'summary'
                output.write_text('')
                result = subprocess.run(['/bin/bash', '-e', '-c', script], cwd=root, capture_output=True,
                    env={'PATH': '/usr/bin:/bin', 'RUNNER_TEMP': str(root),
                         'GITHUB_OUTPUT': str(output), 'GITHUB_STEP_SUMMARY': str(summary)}, check=False)
                if installed_workflow and not installed_policy:
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(output.read_text(), '')
                else:
                    self.assertEqual(result.returncode, 0)
                    self.assertEqual(output.read_text(), f'available={str(installed_workflow).lower()}\n')

    def test_trusted_gate_compares_live_base_with_its_test_merge(self):
        workflow = (Path(__file__).parent.parent / 'workflows/trivy-pr-gate.yml').read_text()
        # The event's base.sha goes stale when the base branch advances.
        self.assertNotIn('pull_request.base.sha', workflow)
        self.assertIn('BASE_SHA: ${{ steps.revisions.outputs.base }}', workflow)
        step = workflow.split('- name: Resolve the test merge on the live base\n', 1)[1].split('\n      - name:', 1)[0]
        script = '\n'.join(line[10:] for line in step.split('run: |\n', 1)[1].splitlines())
        env = {'PATH': os.environ['PATH'], 'HOME': str(self.root), 'GIT_CONFIG_NOSYSTEM': '1',
               'GIT_AUTHOR_NAME': 'fixture', 'GIT_AUTHOR_EMAIL': 'fixture@example.invalid',
               'GIT_COMMITTER_NAME': 'fixture', 'GIT_COMMITTER_EMAIL': 'fixture@example.invalid'}
        def git(repo, *args):
            return subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
                                   '-C', str(repo), *args], env=env, check=True, capture_output=True,
                                  text=True).stdout.strip()
        remote = self.root / 'remote'
        remote.mkdir()
        git(remote, 'init', '--quiet')
        commits = {}
        for name in ('base1', 'head', 'other', 'base2'):
            git(remote, 'commit', '--quiet', '--allow-empty', '-m', name)
            commits[name] = git(remote, 'rev-parse', 'HEAD')
        tree = git(remote, 'rev-parse', 'HEAD^{tree}')
        merges = {}
        def merge(base, head):
            # commit-tree stamps the current time; build each fixture merge once.
            if (base, head) not in merges:
                merges[base, head] = git(remote, 'commit-tree', tree, '-p', commits[base],
                                         '-p', commits[head], '-m', 'merge')
            return merges[base, head]
        # A gh stub stands in for GitHub rebuilding the test merge on request.
        bin_dir = self.root / 'bin'
        bin_dir.mkdir()
        (bin_dir / 'gh').write_text('#!/bin/sh\n[ -s "$REBUILD" ] && git -C "$REMOTE_DIR" update-ref '
                                    'refs/pull/7/merge "$(cat "$REBUILD")"\nexit 0\n')
        (bin_dir / 'gh').chmod(0o755)
        cases = {
            # GitHub built the test merge on the advanced base; base.sha is stale.
            'stale-event-base': (merge('base2', 'head'), '', True),
            # The test merge predates the base push until GitHub rebuilds it.
            'stale-test-merge': (merge('base1', 'head'), merge('base2', 'head'), True),
            'never-rebuilt': (merge('base1', 'head'), '', False),
            'other-head': (merge('base2', 'other'), '', False),
        }
        for case, (initial, rebuilt, resolved) in cases.items():
            with self.subTest(case=case):
                git(remote, 'update-ref', 'refs/heads/x', commits['base2'])
                git(remote, 'update-ref', 'refs/pull/7/merge', initial)
                root = self.root / case
                (root / 'source').mkdir(parents=True)
                url = 'file://' + str(remote)
                # actions/checkout of refs/pull/7/merge at fetch-depth 2.
                git(root / 'source', 'init', '--quiet')
                git(root / 'source', 'fetch', '--quiet', '--depth=2', url, 'refs/pull/7/merge')
                git(root / 'source', 'checkout', '--quiet', '--detach', 'FETCH_HEAD')
                (root / 'rebuild').write_text(rebuilt)
                output = root / 'output'
                output.write_text('')
                result = subprocess.run(['/bin/bash', '-e', '-c', script], cwd=root, capture_output=True, check=False,
                    env=dict(env, PATH=f'{bin_dir}:{env["PATH"]}', GH_TOKEN='unused', REPOSITORY='owner/repo',
                             REMOTE=url, REMOTE_DIR=str(remote), BASE_REF='x', PR_NUMBER='7',
                             HEAD_SHA=commits['head'], MERGE_ATTEMPTS='3', MERGE_DELAY='0',
                             REBUILD=str(root / 'rebuild'), GITHUB_OUTPUT=str(output)))
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(output.read_text(), f'base={commits["base2"]}\n')
                checked_out = git(root / 'source', 'rev-parse', 'HEAD')
                if resolved:
                    self.assertEqual(checked_out, merge('base2', 'head'))
                    gate.verify_revisions(root / 'source', commits['base2'], commits['head'], checked_out)
                    # The event's stale base.sha cannot describe this test merge.
                    with self.assertRaisesRegex(gate.GateError, '^merge_parents_mismatch$'):
                        gate.verify_revisions(root / 'source', commits['base1'], commits['head'], checked_out)
                else:
                    with self.assertRaisesRegex(gate.GateError, '^merge_parents_mismatch$'):
                        gate.verify_revisions(root / 'source', commits['base2'], commits['head'], checked_out)

    def test_failure_retains_only_safe_evidence(self):
        args = SimpleNamespace(output=str(self.root / 'evidence'), repo=str(self.root),
                               base='a', head='b', merge='c', trivy='trivy')
        with redirect_stdout(io.StringIO()), patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}):
            self.assertEqual(gate.run(args), 2)
        evidence = json.loads((self.root / 'evidence/result.json').read_text())
        self.assertEqual(evidence['status'], 'incomplete')
        self.assertEqual(evidence['error'], 'invalid_revision')
        self.assertTrue((self.root / 'evidence/summary.txt').exists())

    def test_export_ignore_cannot_hide_file(self):
        entries = (b'100644 blob ' + b'a' * 40 + b'\t.gitattributes\0'
                   b'100644 blob ' + b'b' * 40 + b'\tpackage.json\0')
        with patch.object(gate, 'git', side_effect=[entries, b'package.json export-ignore', b'{}']):
            target = self.root / 'export'
            gate.export_tree(self.root, 'a' * 40, target)
        self.assertEqual((target / 'package.json').read_text(), '{}')

    def test_export_rejects_escaping_symlink_and_submodule(self):
        for entry, blob in [(b'120000 blob ' + b'a' * 40 + b'\tlink\0', b'/etc/passwd'),
                            (b'160000 commit ' + b'a' * 40 + b'\tsubmodule\0', b'')]:
            with self.subTest(entry=entry), tempfile.TemporaryDirectory() as tmp:
                with patch.object(gate, 'git', side_effect=[entry, blob]), self.assertRaises(gate.GateError):
                    gate.export_tree(self.root, 'a' * 40, Path(tmp) / 'export')

    def test_inline_suppression_is_coverage_failure(self):
        entry = b'100644 blob ' + b'a' * 40 + b'\tDockerfile\0'
        # Directives are assembled at runtime so this file itself never holds one.
        def directive(tool, sections='ignore:DS002'):
            return (tool + ':' + sections).encode()
        with patch.object(gate, 'git', side_effect=[entry, b'# ' + directive('trivy')]), \
             self.assertRaisesRegex(gate.GateError, 'inline_suppression'):
            gate.export_tree(self.root, 'a' * 40, self.root / 'export')
        # Mirror the pinned parser: any line, tfsec or trivy prefix, leading #, / or *,
        # end-of-line placement, and an ignore key after other sections.
        for data in (b'Resources:\n  #' + directive('tfsec', 'ignore:*') + b'\n',
                     b'Resources: # ' + directive('trivy', 'ignore:*') + b'\n',
                     b'bucket = "x" /* ' + directive('trivy', 'ignore:AVD-1') + b' */\n',
                     b'//' + directive('trivy', 'exp:2030-01-01:ignore:AVD-1') + b'\n',
                     b'*' + directive('tfsec') + b'\r\n', directive('trivy') + b'\n',
                     # Go trims Unicode whitespace: NBSP, ideographic space, NEL.
                     b'Resources: # \xc2\xa0' + directive('trivy', 'ignore:*') + b'\n',
                     b'\xc2\xa0' + directive('trivy', 'ignore:*') + b'\n',
                     b'# \xe3\x80\x80' + directive('tfsec') + b'\n',
                     b'# \xc2\x85' + directive('trivy') + b'\n',
                     b'\xff\xfe ' + directive('trivy') + b'\n',
                     # Only ASCII spaces split tokens: an NBSP inside a value does not.
                     b'# ' + directive('trivy', 'scan:a b:ignore:*') + b'\n'):
            with self.subTest(data=data):
                self.assertTrue(gate.inline_suppression(data))
        for data in (b'trivy: enabled\n', b'name: ' + directive('trivy', 'scan') + b'\n',
                     b'value: "' + directive('trivy', 'ignore:*') + b'"\n',
                     b'x' + directive('tfsec') + b'\n',
                     # The parser does not trim zero-width spaces or C0 separators,
                     # nor split on Unicode whitespace inside a token.
                     b'# \xe2\x80\x8b' + directive('trivy') + b'\n',
                     b'# foo\x1c' + directive('trivy') + b'\n',
                     b'#\xc2\xa0' + directive('trivy') + b'\n'):
            with self.subTest(data=data):
                self.assertFalse(gate.inline_suppression(data))
        sources = Path(__file__).parent
        for file in (sources / 'trivy_gate.py', Path(__file__),
                     sources / 'trivy_gate_integration_test.py'):
            self.assertFalse(gate.inline_suppression(file.read_bytes()), file.name)

    def test_missing_report_after_successful_process(self):
        with patch.object(gate, 'execute', return_value=(b'', b'')), \
             self.assertRaisesRegex(gate.GateError, 'missing_or_invalid_report'):
            gate.scan('trivy', self.root, self.root / 'missing.json', self.root, self.root, {})

    def test_real_docker_file_level_check(self):
        report = copy.deepcopy(self.report)
        report['Results'].append({'Target': 'Dockerfile', 'Class': 'config', 'Type': 'dockerfile',
            'Misconfigurations': [{'ID': 'DS-0002', 'Severity': 'HIGH',
                                  'CauseMetadata': {'Provider': 'Dockerfile'}}]})
        self.assertEqual(gate.compare(self.collect(report), self.collect(report)), [])

    def test_failure_on_second_scan_retains_sanitized_base(self):
        args = SimpleNamespace(output=str(self.root / 'evidence'), repo=str(self.root),
                               base='a' * 40, head='b' * 40, merge='c' * 40,
                               policy_repo=str(self.root), policy='a' * 40,
                               trivy=str(self.root / 'scanner'))
        (self.root / 'scanner').write_text('fake executable')
        def export(repo, revision, target, yarn_only=False):
            target.mkdir()
            for name in ('yarn.lock', 'apps/desktop/app/yarn.lock'):
                file = target / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(self.npm_lockfile())
        with patch.object(gate, 'verify_revisions'), \
             patch.object(gate, 'execute', return_value=(('Version: ' + gate.VERSION).encode(), b'')), \
             patch.object(gate, 'snapshot', return_value='database'), \
             patch.object(gate, 'export_tree', side_effect=export), \
             patch.object(gate, 'scan', side_effect=[{}, self.report, self.report, self.report,
                                                    gate.GateError('scanner_warning')]), \
             redirect_stdout(io.StringIO()), \
             patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}):
            self.assertEqual(gate.run(args), 2)
        saved = json.loads((self.root / 'evidence/result.json').read_text())
        self.assertEqual(saved['error'], 'scanner_warning')
        self.assertIn('base', saved)
        self.assertNotIn('merge', saved)
        self.assertEqual(saved['base']['metadata']['revision'], args.base)

    def test_db_content_change_and_missing_db(self):
        cache = self.root / 'cache'
        with self.assertRaisesRegex(gate.GateError, 'missing_database'):
            gate.snapshot(cache)
        for name in ('db', 'java-db', 'policy'):
            (cache / name).mkdir(parents=True)
            (cache / name / 'data').write_text('initial')
        before = gate.snapshot(cache)
        (cache / 'db/data').write_text('changed')
        self.assertNotEqual(before, gate.snapshot(cache))

    def test_sanitized_secret_report(self):
        report = self.collect(self.secret_report())
        serialized = json.dumps(report['findings'])
        for sensitive in ('credential', '***', 'Match', 'synthetic-credential'):
            self.assertNotIn(sensitive, serialized)

    def test_sensitive_target_names_use_run_local_path_ids(self):
        target = 'synthetic-private-client-name.txt'
        (self.root / target).write_text('fake credential\n')
        for category, finding in (
            ('Vulnerabilities', vulnerability()),
            ('Misconfigurations', {'ID': 'AVD-1', 'Severity': 'HIGH',
                                   'CauseMetadata': {'Resource': 'USER'}}),
            ('Secrets', {'RuleID': 'test-rule', 'Severity': 'HIGH',
                         'StartLine': 1, 'EndLine': 1}),
        ):
            with self.subTest(category=category):
                report = copy.deepcopy(self.report)
                report['Results'].append({'Target': target, 'Class': 'lang-pkgs',
                                          'Type': 'yarn', category: [finding]})
                first = self.collect(report)['findings'][0]
                second = self.collect(report)['findings'][0]
                other_run = gate.collect(report, self.root, b'other-run-key')['findings'][0]
                self.assertNotIn(target, json.dumps(first))
                self.assertNotIn('path', first)
                self.assertRegex(first['pathId'], '^[0-9a-f]{64}$')
                self.assertEqual(first['pathId'], second['pathId'])
                self.assertNotEqual(first['pathId'], other_run['pathId'])

    def test_sensitive_target_names_never_reach_published_evidence(self):
        target = 'synthetic-private-client-name.txt'
        report = self.secret_report()
        report['Results'][-1]['Target'] = target
        args = SimpleNamespace(output=str(self.root / 'evidence'), repo=str(self.root),
                               base='a' * 40, head='b' * 40, merge='c' * 40,
                               policy_repo=str(self.root), policy='a' * 40,
                               trivy=str(self.root / 'scanner'))
        (self.root / 'scanner').write_text('fake executable')
        def export(repo, revision, destination, yarn_only=False):
            destination.mkdir()
            for result in report['Results']:
                file = destination / result['Target']
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(self.npm_lockfile() if result['Target'].endswith('yarn.lock')
                                else 'fake credential\n')
        for outcome in ('passed', 'new_findings', 'incomplete'):
            with self.subTest(outcome=outcome):
                baseline = copy.deepcopy(report)
                if outcome == 'new_findings':
                    baseline['Results'][-1]['Secrets'] = []
                candidate = gate.GateError('scanner_warning') if outcome == 'incomplete' else report
                stdout = io.StringIO()
                summary = self.root / 'step-summary.txt'
                summary.write_text('')
                with patch.object(gate, 'verify_revisions'), \
                     patch.object(gate, 'execute', return_value=(('Version: ' + gate.VERSION).encode(), b'')), \
                     patch.object(gate, 'snapshot', return_value='database'), \
                     patch.object(gate, 'export_tree', side_effect=export), \
                     patch.object(gate, 'scan', side_effect=[{}, baseline, self.report, self.report,
                                                            candidate, self.report, self.report]), \
                     redirect_stdout(stdout), \
                     patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': str(summary)}):
                    self.assertEqual(gate.run(args), {'passed': 0, 'new_findings': 1,
                                                     'incomplete': 2}[outcome])
                saved = json.loads((self.root / 'evidence/result.json').read_text())
                self.assertEqual(saved['status'], outcome)
                for artifact in (self.root / 'evidence').iterdir():
                    self.assertNotIn(target, artifact.read_text())
                self.assertNotIn(target, stdout.getvalue())
                self.assertNotIn(target, summary.read_text())

    def test_removed_secret_result_is_not_lost_coverage(self):
        self.check_disappearing_result('secret', None, 'passed')

    def test_disappearing_package_or_config_result_is_lost_coverage(self):
        for kind, ecosystem in (('lang-pkgs', 'yarn'), ('config', 'dockerfile')):
            with self.subTest(kind=kind):
                self.check_disappearing_result(kind, ecosystem, 'incomplete')

    def check_disappearing_result(self, kind, ecosystem, expected_status):
        target = 'retained-file.txt'
        baseline = copy.deepcopy(self.report)
        result = {'Target': target, 'Class': kind}
        if ecosystem:
            result['Type'] = ecosystem
        if kind == 'secret':
            result['Secrets'] = [{'RuleID': 'test-rule', 'Severity': 'HIGH',
                                  'StartLine': 1, 'EndLine': 1}]
        baseline['Results'].append(result)
        args = SimpleNamespace(output=str(self.root / 'evidence'), repo=str(self.root),
                               base='a' * 40, head='b' * 40, merge='c' * 40,
                               policy_repo=str(self.root), policy='a' * 40,
                               trivy=str(self.root / 'scanner'))
        (self.root / 'scanner').write_text('fake executable')
        def export(repo, revision, destination, yarn_only=False):
            destination.mkdir()
            for entry in baseline['Results']:
                file = destination / entry['Target']
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(self.npm_lockfile() if entry['Target'].endswith('yarn.lock')
                                else 'fake credential\n' if revision == args.base else 'hello\n')
        with patch.object(gate, 'verify_revisions'), \
             patch.object(gate, 'execute', return_value=(('Version: ' + gate.VERSION).encode(), b'')), \
             patch.object(gate, 'snapshot', return_value='database'), \
             patch.object(gate, 'export_tree', side_effect=export), \
             patch.object(gate, 'scan', side_effect=[{}, baseline, self.report, self.report,
                                                    self.report, self.report, self.report]), \
             redirect_stdout(io.StringIO()), \
             patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}):
            self.assertEqual(gate.run(args), 0 if expected_status == 'passed' else 2)
        saved = json.loads((self.root / 'evidence/result.json').read_text())
        self.assertEqual(saved['status'], expected_status)
        if expected_status == 'passed':
            self.assertEqual(saved['newFindings'], [])
        else:
            self.assertEqual(saved['error'], 'lost_target_coverage')


if __name__ == '__main__':
    unittest.main()
