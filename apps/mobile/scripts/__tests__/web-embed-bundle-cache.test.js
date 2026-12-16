/* cspell:words POSTBUILD */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '../../../..');
const finalizer = 'apps/web-embed/scripts/finalize-production-assets.js';
const staleAsset = 'web-embed.kaspa_bg.wasm.abc123.bin';
const stopBeforeNative = new Error('Stop before native bundling');

function loadBuildScript(
  root,
  relativePath,
  fakeProcess,
  mocks,
  isMain = false,
) {
  const file = path.join(repoRoot, relativePath);
  const nodeRequire = createRequire(file);
  const scriptModule = { exports: {} };
  const scriptRequire = Object.assign((id) => mocks[id] ?? nodeRequire(id), {
    resolve: nodeRequire.resolve,
    main: isMain ? scriptModule : undefined,
  });
  const run = vm.compileFunction(fs.readFileSync(file, 'utf8'), [
    'require',
    'module',
    '__dirname',
    'process',
    'console',
  ]);
  run(
    scriptRequire,
    scriptModule,
    path.dirname(path.join(root, relativePath)),
    fakeProcess,
    { log: jest.fn(), error: fakeProcess.onError },
  );
  return scriptModule.exports;
}

describe('single-platform WebEmbed bundle cache', () => {
  let root;
  let output;
  let build;
  let strip;
  let nativeBuild;
  let onError;
  let emittedAsset;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-web-embed-bundle-'));
    output = path.join(root, 'apps/web-embed/web-build');
    fs.mkdirSync(output, { recursive: true });
    emittedAsset = 'main.js';
    nativeBuild = jest.fn();
    onError = jest.fn();
    build = jest.fn(() => {
      // The workspace build starts by cleaning its output directory.
      fs.rmSync(output, { recursive: true });
      fs.mkdirSync(output);
      fs.writeFileSync(path.join(output, emittedAsset), 'fresh build');
    });
    strip = jest.fn((executable, args) => {
      assert.equal(executable, process.execPath);
      assert.deepEqual(Array.from(args), [
        path.join(root, finalizer),
        '--strip-only',
      ]);
      loadBuildScript(
        root,
        finalizer,
        { env: {}, argv: [executable, ...args] },
        { '../../../development/env': {}, child_process: {} },
        true,
      );
    });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function runPlatform(platform) {
    return new Promise((resolve) => {
      const fakeProcess = {
        env: {},
        execPath: process.execPath,
        onError,
        exit: (status) =>
          resolve(onError.mock.calls[0][0] === stopBeforeNative ? 0 : status),
      };
      const load = (file, mocks = {}, isMain = false) =>
        loadBuildScript(root, file, fakeProcess, mocks, isMain);
      const base = load('apps/mobile/build-bundle-base.js', {
        '../../development/env': {},
        './plugins/segmentPaths': load('apps/mobile/plugins/segmentPaths.js'),
        '../web-embed/scripts/finalize-production-assets': load(finalizer, {
          '../../../development/env': {},
          child_process: {},
        }),
        child_process: { execSync: build, execFileSync: strip },
      });
      load(
        `apps/mobile/build-${platform}-bundle.js`,
        {
          './build-bundle-base': {
            ...base,
            ensureSplitBundleBuildEnv: () => {
              nativeBuild();
              // Stop before the platform starts Metro or writes native assets.
              throw stopBeforeNative;
            },
          },
          child_process: {},
        },
        true,
      );
    });
  }

  it.each(['ios', 'android'])(
    'rebuilds a stale %s cache once before native bundling',
    async (platform) => {
      fs.writeFileSync(path.join(output, staleAsset), 'old binary');
      await expect(runPlatform(platform)).resolves.toBe(0);
      expect(build).toHaveBeenCalledTimes(1);
      expect(build).toHaveBeenCalledWith(
        'yarn workspace @onekeyhq/web-embed build',
        expect.objectContaining({
          cwd: root,
          env: expect.objectContaining({
            SENTRY_UPLOAD_BY_CLI: 'true',
            WEB_EMBED_SKIP_POSTBUILD: 'true',
          }),
        }),
      );
      expect(strip).toHaveBeenCalledTimes(1);
      expect(nativeBuild).toHaveBeenCalledTimes(1);
      expect(fs.readdirSync(output)).toEqual(['main.js']);
    },
  );

  it('reuses a valid cache and still strips its maps', async () => {
    fs.writeFileSync(path.join(output, 'main.js'), 'cached build');
    fs.writeFileSync(path.join(output, 'main.js.map'), '{}');
    await expect(runPlatform('ios')).resolves.toBe(0);
    expect(build).not.toHaveBeenCalled();
    expect(strip).toHaveBeenCalledTimes(1);
    expect(nativeBuild).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(output)).toEqual(['main.js']);
    expect(fs.readFileSync(path.join(output, 'main.js'), 'utf8')).toBe(
      'cached build',
    );
  });

  it('builds an empty cache', async () => {
    await expect(runPlatform('android')).resolves.toBe(0);
    expect(build).toHaveBeenCalledTimes(1);
    expect(nativeBuild).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(output)).toEqual(['main.js']);
  });

  it('fails before native bundling when a fresh build still emits the binary', async () => {
    fs.writeFileSync(path.join(output, staleAsset), 'old binary');
    emittedAsset = staleAsset;
    await expect(runPlatform('android')).resolves.toBe(1);
    expect(build).toHaveBeenCalledTimes(1);
    expect(strip).toHaveBeenCalledTimes(1);
    expect(nativeBuild).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toMatch(/dead Kaspa wasm binary/);
  });
});
