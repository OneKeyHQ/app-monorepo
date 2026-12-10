"""Exercise patch routing with real Git patch parsing and revision comparisons."""

import contextlib
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('platforms', Path(__file__).with_name('ci-patch-platforms.py'))
platforms = importlib.util.module_from_spec(spec)
spec.loader.exec_module(platforms)
SCRIPT = Path(__file__).with_name('ci-patch-platforms.py').resolve()
WORKFLOW = SCRIPT.parent.parent / 'workflows/validate-lavamoat-supply-chain.yml'


def patch(target, before='old', after='new'):
    return (f'diff --git a/node_modules/{target} b/node_modules/{target}\n'
            f'index 1234567..7654321 100644\n'
            f'--- a/node_modules/{target}\n+++ b/node_modules/{target}\n'
            f'@@ -1 +1 @@\n-{before}\n+{after}\n').encode()


WEB = patch('@onekeyfe/react-native-native-list/src/web/NativeListWebEngine.ts')
NATIVE = patch('@onekeyfe/react-native-native-list/ios/NativeList.mm')


class PatchTests(unittest.TestCase):
    def test_application_sources_and_declarations_use_linux(self):
        for target in [
            '@onekeyfe/react-native-native-list/src/web/NativeListWebEngine.ts',
            '@onekeyfe/react-native-native-list/src/validation.ts',
            '@onekeyfe/react-native-native-list/lib/module/web/NativeListWebEngine.js',
            '@onekeyfe/react-native-native-list/lib/typescript/src/models.d.ts',
            '@tamagui/web/dist/cjs/createComponent.cjs',
            '@sentry/browser/build/npm/esm/prod/integrations/breadcrumbs.js',
            '@revenuecat/purchases-js/dist/Purchases.es.js',
        ]:
            with self.subTest(target=target):
                self.assertTrue(platforms.application_patch(patch(target)))

    def test_native_install_build_metadata_and_unknown_packages_keep_matrix(self):
        for target in [
            '@onekeyfe/react-native-native-list/ios/NativeList.mm',
            '@onekeyfe/react-native-native-list/src/native/bindings.js',
            '@onekeyfe/react-native-native-list/src/android/NativeList.kt',
            '@onekeyfe/react-native-native-list/src/install.js',
            '@onekeyfe/react-native-native-list/src/scripts/setup.js',
            '@onekeyfe/react-native-native-list/package.json',
            '@onekeyfe/react-native-native-list/binding.gyp',
            '@onekeyfe/react-native-native-list/src/addon.node',
            '@electron/rebuild/lib/clang-fetcher.js',
            '@lavamoat/git-safe-dependencies/src/validate-git.js',
            'app-builder-lib/out/targets/nsis/NsisTarget.js',
            'unknown-web-package/src/web/index.js',
            '@onekeyfe/react-native-native-list/src/../../install.js',
        ]:
            with self.subTest(target=target):
                self.assertFalse(platforms.application_patch(patch(target)))

    def test_every_target_in_patch_must_be_application_code(self):
        self.assertTrue(platforms.application_patch(WEB + patch('@onekeyfe/react-native-native-list/src/models.ts')))
        self.assertFalse(platforms.application_patch(WEB + NATIVE))

    def test_unparseable_binary_and_mode_changes_keep_matrix(self):
        for data in [b'', b'not a patch', WEB.replace(b'@@ -1 +1 @@', b'@@ -1,5 +1,5 @@'),
                     WEB + b'GIT binary patch\n', WEB.replace(b'index ', b'old mode 100644\nnew mode 100755\nindex '),
                     WEB.replace(b'index ', b'rename from old.js\nrename to new.js\nindex ')]:
            with self.subTest(data=data):
                self.assertFalse(platforms.application_patch(data))


class RevisionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.previous = os.getcwd()
        os.chdir(self.temp.name)
        self.addCleanup(os.chdir, self.previous)
        subprocess.run(['git', 'init', '-q'], check=True)
        subprocess.run(['git', 'config', 'user.name', 'Fixture'], check=True)
        subprocess.run(['git', 'config', 'user.email', 'fixture@example.invalid'], check=True)
        Path('patches').mkdir()
        helper = Path('.github/scripts/ci-patch-platforms.py')
        helper.parent.mkdir(parents=True)
        helper.write_bytes(SCRIPT.read_bytes())
        self.path = Path('patches/application+1.0.0.patch')

    def commit(self):
        subprocess.run(['git', 'add', '-A'], check=True)
        subprocess.run(['git', 'commit', '--allow-empty', '-qm', 'fixture'], check=True)
        return platforms.git('rev-parse', 'HEAD').decode().strip()

    def selection(self, base, head):
        with contextlib.redirect_stderr(io.StringIO()):
            return platforms.select_matrix(base, head)

    def test_added_deleted_and_modified_application_patch_use_linux(self):
        base = self.commit()
        self.path.write_bytes(WEB)
        added = self.commit()
        self.assertFalse(self.selection(base, added))
        self.path.write_bytes(WEB.replace(b'+new', b'+updated'))
        changed = self.commit()
        self.assertFalse(self.selection(added, changed))
        self.path.unlink()
        deleted = self.commit()
        self.assertFalse(self.selection(changed, deleted))

    def test_removing_or_replacing_native_targets_keeps_matrix(self):
        self.path.write_bytes(WEB + NATIVE)
        base = self.commit()
        self.path.write_bytes(WEB)
        replaced = self.commit()
        self.assertTrue(self.selection(base, replaced))
        self.path.write_bytes(NATIVE)
        native = self.commit()
        self.path.unlink()
        deleted = self.commit()
        self.assertTrue(self.selection(native, deleted))

    def test_renaming_native_patch_cannot_hide_removed_targets(self):
        self.path.write_bytes(NATIVE)
        base = self.commit()
        self.path.rename('patches/renamed+1.0.0.patch')
        self.path.write_bytes(WEB)
        self.assertTrue(self.selection(base, self.commit()))

    def test_mixed_patch_and_unknown_patch_directory_inputs_keep_matrix(self):
        base = self.commit()
        self.path.write_bytes(WEB)
        Path('patches/tool+1.0.0.patch').write_bytes(patch('@electron/rebuild/lib/clang-fetcher.js'))
        self.assertTrue(self.selection(base, self.commit()))
        Path('patches/README.md').write_text('changed installation instructions')
        self.assertTrue(self.selection(base, self.commit()))

    def test_missing_revision_is_not_treated_as_application_only(self):
        base = self.commit()
        with self.assertRaises(subprocess.CalledProcessError):
            self.selection(base, 'missing-revision')

    def test_workflow_routes_application_metadata_source_and_scheduled_changes(self):
        block = WORKFLOW.read_text().split('      - name: Detect supply-chain relevant changes\n', 1)[1]
        block = block.split('  install-policy:', 1)[0].split('        run: |\n', 1)[1]
        shell = textwrap.dedent(block)

        def run(event, supply_chain, matrix):
            with tempfile.TemporaryDirectory() as output:
                env = dict(os.environ, EVENT_NAME=event, GITHUB_OUTPUT=output + '/output',
                           GITHUB_STEP_SUMMARY=output + '/summary')
                result = subprocess.run(['bash', '-c', shell], env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(Path(output, 'output').read_text().splitlines(), [
                    f'run_supply_chain={str(supply_chain).lower()}',
                    f'run_electron_matrix={str(matrix).lower()}',
                ])

        self.commit()
        self.path.write_bytes(WEB)
        self.commit()
        run('pull_request', True, False)
        Path('package.json').write_text('{}')
        self.commit()
        run('pull_request', True, True)
        Path('application.ts').write_text('changed application code')
        self.commit()
        run('pull_request', False, False)
        run('schedule', True, True)
        run('workflow_dispatch', True, True)


if __name__ == '__main__':
    unittest.main()
