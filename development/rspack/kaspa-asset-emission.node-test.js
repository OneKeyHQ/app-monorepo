const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, beforeEach, describe, it } = require('node:test');
const { promisify } = require('node:util');
const vm = require('node:vm');

const { rspack } = require('@rspack/core');
const { transformSync } = require('@swc/core');

const filename = path.join(__dirname, 'rspack.base.config.ts');
const source = transformSync(fs.readFileSync(filename, 'utf8'), {
  filename,
  jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
  module: { type: 'commonjs' },
}).code;
const { createBaseConfig } = (() => {
  // Load the production config factory without reading local dotenv files.
  const dependencies = {
    './constant': { nodeEnv: 'production', isDev: false },
    './releaseEnv': { RELEASE_ENV_KEYS: [] },
    './utils': { createResolveExtensions: () => ['.js'] },
    '../env': {},
    '../envExposedToClient': { buildEnvExposedToClientDangerously: () => [] },
    '../utils/resolveCommitSha': { resolveCommitSha: () => '' },
  };
  const configRequire = Object.assign((id) => dependencies[id] ?? require(id), {
    resolve: require.resolve,
    cache: require.cache,
  });
  const exports = {};
  vm.compileFunction(source, ['exports', 'require', '__dirname', 'process'], {
    filename,
  })(exports, configRequire, __dirname, { env: {} });
  return exports;
})();

describe('shared Rspack WASM binary rule', () => {
  const packageName = '@onekeyfe/kaspa-wasm';
  const kaspaBinary = 'kaspa_bg.wasm.bin';
  const appsDir = path.resolve(__dirname, '../../apps');
  let root;
  let sdk;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-kaspa-rspack-'));
    sdk = path.join(root, 'node_modules', packageName);
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(path.join(sdk, kaspaBinary), 'kaspa binary');
    fs.writeFileSync(path.join(sdk, 'other.wasm.bin'), 'other binary');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function emittedBinaries({
    issuerSource,
    entrySource,
    version = '1.0.2',
  }) {
    fs.writeFileSync(
      path.join(sdk, 'package.json'),
      JSON.stringify({ name: packageName, version }),
    );
    fs.writeFileSync(path.join(sdk, 'kaspa.js'), issuerSource);
    fs.writeFileSync(path.join(root, 'index.js'), entrySource);
    const config = createBaseConfig({
      platform: 'web-embed',
      basePath: path.join(appsDir, 'web-embed'),
    });
    // Compile only fixture assets with the real shared rule set. Keep URL
    // dependencies visible even if production minimization drops them.
    const rules = config.module.rules.filter((rule) =>
      rule.test?.test?.(kaspaBinary),
    );
    const compiler = rspack({
      mode: 'production',
      context: root,
      entry: './index.js',
      output: {
        path: path.join(root, 'dist'),
        assetModuleFilename: '[name][ext]',
      },
      module: { rules },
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

  const sdkUrl = 'new URL("./kaspa_bg.wasm.bin", import.meta.url);';
  const importSdk = `import '${packageName}/kaspa.js';`;

  it('omits the unused Kaspa URL asset and emits another WASM binary', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource: `${sdkUrl} globalThis.otherWasm = new URL('./other.wasm.bin', import.meta.url);`,
        entrySource: importSdk,
      }),
      ['other.wasm.bin'],
    );
  });

  it('emits the same Kaspa binary when another issuer requests the URL', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource: sdkUrl,
        entrySource: `${importSdk}
        globalThis.wasm = new URL('./node_modules/${packageName}/${kaspaBinary}', import.meta.url);`,
      }),
      [kaspaBinary],
    );
  });

  it('emits the binary for a non-URL dependency in the Kaspa glue file', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource:
          'import wasm from "./kaspa_bg.wasm.bin"; globalThis.wasm = wasm;',
        entrySource: importSdk,
      }),
      [kaspaBinary],
    );
  });

  it('emits the binary when the package version changes', async () => {
    assert.deepEqual(
      await emittedBinaries({
        issuerSource: sdkUrl,
        entrySource: importSdk,
        version: '1.0.20',
      }),
      [kaspaBinary],
    );
  });
});
