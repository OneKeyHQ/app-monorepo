const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, describe, it } = require('node:test');
const { promisify } = require('node:util');
const vm = require('node:vm');

const webpack = require('webpack');

function loadBaseConfig() {
  const filename = path.join(__dirname, 'webpack.base.config.js');
  // Load the production rules without dotenv or bootstrap data.
  const dependencies = {
    './constant': { isDev: false, NODE_ENV: 'production' },
    './utils': { createResolveExtensions: () => ['.js'] },
    '../htmlBootstrapData': { readOneKeyBootstrapDataCode: () => '' },
    '../utils/resolveCommitSha': { resolveCommitSha: () => '' },
  };
  const configRequire = Object.assign((id) => dependencies[id] ?? require(id), {
    resolve: require.resolve,
  });
  const configModule = { exports: {} };
  vm.compileFunction(
    fs.readFileSync(filename, 'utf8'),
    ['module', 'require', '__dirname', 'process'],
    { filename },
  )(configModule, configRequire, __dirname, { env: {} });
  return configModule.exports({
    platform: 'web',
    basePath: path.resolve(__dirname, '../../apps/web'),
  });
}

describe('Webpack fallback Kaspa WASM binary emission', () => {
  const packageName = '@onekeyfe/kaspa-wasm';
  const binary = 'kaspa_bg.wasm.bin';
  const sdkUrl = 'new URL("kaspa_bg.wasm.bin", import.meta.url);';
  const importSdk = `import '${packageName}/kaspa.js';`;
  let root;
  let sdk;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-kaspa-webpack-'));
    sdk = path.join(root, 'node_modules', packageName);
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(path.join(sdk, binary), 'kaspa binary');
    fs.writeFileSync(path.join(sdk, 'other.wasm.bin'), 'other binary');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function emittedBinaries({
    issuerSource = sdkUrl,
    entrySource = importSdk,
    version = '1.0.2',
  } = {}) {
    fs.writeFileSync(
      path.join(sdk, 'package.json'),
      JSON.stringify({ name: packageName, version }),
    );
    fs.writeFileSync(path.join(sdk, 'kaspa.js'), issuerSource);
    // Keep both fixture modules in node_modules so Webpack parses their URLs
    // directly, as it does for the SDK, without applying the app loaders.
    fs.writeFileSync(path.join(root, 'node_modules/index.js'), entrySource);
    const config = loadBaseConfig();
    const compiler = webpack({
      mode: 'production',
      context: root,
      entry: './node_modules/index.js',
      output: {
        path: path.join(root, 'dist'),
        assetModuleFilename: '[name][ext]',
      },
      module: { rules: config.module.rules },
      experiments: config.experiments,
      // Keep URL dependencies visible even if minimization drops them.
      optimization: { minimize: false },
    });
    try {
      const stats = await promisify(compiler.run).call(compiler);
      const result = stats.toJson({ all: false, assets: true, errors: true });
      assert.deepEqual(result.errors, []);
      return result.assets
        .map(({ name }) => name)
        .filter((name) => name.endsWith('.bin'))
        .toSorted();
    } finally {
      await promisify(compiler.close).call(compiler);
    }
  }

  it('omits the unused SDK URL asset while emitting other WASM binaries', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource: `${sdkUrl} globalThis.otherWasm = new URL('./other.wasm.bin', import.meta.url);`,
      }),
      ['other.wasm.bin'],
    );
  });

  it('emits the binary for a URL requested by another issuer', async () => {
    assert.deepEqual(
      await emittedBinaries({
        entrySource: `${importSdk}
        globalThis.wasm = new URL('./${packageName}/${binary}', import.meta.url);`,
      }),
      [binary],
    );
  });

  it('emits the binary for a regular import in the SDK glue file', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource: `import wasm from './${binary}'; globalThis.wasm = wasm;`,
      }),
      [binary],
    );
  });

  it('emits the binary when the SDK version changes', async () => {
    assert.deepEqual(await emittedBinaries({ version: '1.0.20' }), [binary]);
  });
});
