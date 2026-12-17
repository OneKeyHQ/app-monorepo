import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createBaseResolveOptions } from '../rspack/rspack.resolve.config.js';
import createWebpackConfig from '../webpack/webpack.base.config.js';

const viteConfig = await loadViteConfig();

async function loadViteConfig() {
  // Skip icon generation while exercising Storybook's real Vite config hook.
  const exec = test.mock.method(childProcess, 'execFileSync', () => {});
  syncBuiltinESMExports();
  try {
    const { default: storybookConfig } =
      await import('../../apps/playground/.storybook/main.ts');
    return await storybookConfig.viteFinal({}, { configType: 'DEVELOPMENT' });
  } finally {
    exec.mock.restore();
    syncBuiltinESMExports();
  }
}

const targets = [
  'expo-modules-core/build/ts-declarations/global.js',
  'react-native-svg/lib/module/fabric/NativeSvgSoundModule.js',
];

for (const target of targets) {
  test(`dependency scan stubs ${target} across path separators`, () => {
    const plugin = viteConfig.optimizeDeps.esbuildOptions.plugins.find(
      ({ name }) => name === 'playground-web-imports',
    );
    const onLoad = test.mock.fn();
    plugin.setup({ onLoad });
    const [{ filter }, load] = onLoad.mock.calls[0].arguments;

    assert.match(`/repo/node_modules/${target}`, filter);
    assert.match(
      `C:/repo/node_modules/${target}`.replaceAll('/', '\\'),
      filter,
    );
    assert.match(
      `C:\\repo\\node_modules/${target.replaceAll('/', '\\')}`,
      filter,
    );
    assert.doesNotMatch(`/repo/node_modules/other-${target}`, filter);
    assert.doesNotMatch(`/repo/node_modules/${target}.map`, filter);
    assert.doesNotMatch(
      `/repo/node_modules/${target.replace(/[^/]+$/, 'index.js')}`,
      filter,
    );
    assert.deepEqual(load(), { contents: 'export default {};' });
  });
}

test('the three web configurations use the same exact AssetRegistry alias', () => {
  const source = '@react-native/assets-registry/registry';
  const replacement = 'react-native-web/dist/modules/AssetRegistry';
  const viteAliases = viteConfig.resolve.alias;
  assert.equal(
    viteAliases.find(({ find }) => find.test(source))?.replacement,
    replacement,
  );
  for (const id of [`${source}/child`, `${source}-other`, `other/${source}`]) {
    assert.equal(
      viteAliases.some(({ find }) => find.test(id)),
      false,
    );
  }

  const basePath = fileURLToPath(new URL('../../apps/web', import.meta.url));
  const rspack = createBaseResolveOptions({ basePath, extensions: ['.js'] });
  const webpack = createWebpackConfig({
    platform: 'web',
    basePath,
    configName: 'web',
  });
  for (const { alias } of [rspack, webpack.resolve]) {
    assert.deepEqual(
      Object.entries(alias).filter(([name]) =>
        name.startsWith('@react-native/assets-registry'),
      ),
      [[`${source}$`, replacement]],
    );
    assert.equal(
      alias['react-native/Libraries/Image/AssetRegistry$'],
      replacement,
    );
  }
});
