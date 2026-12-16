/* cspell:words POSTBUILD */
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  assertNoDeadKaspaWasmBinaries,
  collectDeadKaspaWasmBinaries,
} = require('../finalize-production-assets');

jest.mock('../../../../development/env', () => ({}));
jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
  spawnSync: jest.fn(),
}));

describe('web-embed dead Kaspa wasm binary guard', () => {
  let directory;

  beforeEach(() => {
    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-web-embed-finalize-')),
    );
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('rejects a build that emitted kaspa_bg.wasm.bin', () => {
    const mediaDirectory = path.join(directory, 'static/media');
    fs.mkdirSync(mediaDirectory, { recursive: true });
    const deadBinary = path.join(
      mediaDirectory,
      'web-embed.kaspa_bg.wasm.d8e34999ff3dfd02.bin',
    );
    fs.writeFileSync(deadBinary, 'wasm');

    expect(collectDeadKaspaWasmBinaries(directory)).toEqual([deadBinary]);
    expect(() => assertNoDeadKaspaWasmBinaries(directory)).toThrow(
      /dead Kaspa wasm binary/,
    );
  });

  it('accepts a build that only carries the base64 kaspa_bg.wasm.js', () => {
    const mediaDirectory = path.join(directory, 'static/media');
    fs.mkdirSync(mediaDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(mediaDirectory, 'web-embed.kaspa_bg.wasm.d8e34999ff3dfd02.js'),
      'base64',
    );

    expect(collectDeadKaspaWasmBinaries(directory)).toEqual([]);
    expect(() => assertNoDeadKaspaWasmBinaries(directory)).not.toThrow();
  });

  it('is a no-op when the build directory does not exist', () => {
    expect(
      collectDeadKaspaWasmBinaries(path.join(directory, 'missing')),
    ).toEqual([]);
    expect(() =>
      assertNoDeadKaspaWasmBinaries(path.join(directory, 'missing')),
    ).not.toThrow();
  });
});

describe('web-embed production finalization', () => {
  const artifacts = ['main.js.map', 'main.css.map', 'main.LICENSE.txt'];
  let directory;
  let deadBinary;
  let finalizeProductionAssets;

  beforeEach(() => {
    directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-web-embed-finalize-'),
    );
    const media = path.join(directory, 'static/media');
    fs.mkdirSync(media, { recursive: true });
    for (const artifact of [...artifacts, 'main.js']) {
      fs.writeFileSync(path.join(media, artifact), artifact);
    }
    deadBinary = path.join(media, 'web-embed.kaspa_bg.wasm.abc123.bin');
    fs.writeFileSync(deadBinary, 'wasm');

    jest.replaceProperty(process, 'env', {});
    const resolve = path.resolve;
    const scriptDirectory = path.dirname(
      require.resolve('../finalize-production-assets'),
    );
    const resolveSpy = jest
      .spyOn(path, 'resolve')
      .mockImplementation((...args) =>
        args.at(-1) === '../web-build' && args[0] === scriptDirectory
          ? directory
          : resolve(...args),
      );
    try {
      jest.isolateModules(() => {
        ({
          finalizeProductionAssets,
        } = require('../finalize-production-assets'));
      });
    } finally {
      resolveSpy.mockRestore();
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('strips nested artifacts before reporting the binary, including on repeat runs', () => {
    process.env.SENTRY_UPLOAD_BY_CLI = 'true';
    const strip = () => finalizeProductionAssets({ stripOnly: true });
    for (let run = 0; run < 2; run += 1) {
      expect(strip).toThrow(/dead Kaspa wasm binary/);
      expect(fs.readdirSync(path.dirname(deadBinary)).toSorted()).toEqual([
        'main.js',
        path.basename(deadBinary),
      ]);
    }
  });

  it.each([false, true])(
    'rejects the binary before normal finalization (delegated: %s)',
    (delegated) => {
      if (delegated) {
        process.env.SENTRY_UPLOAD_BY_CLI = 'true';
        process.env.WEB_EMBED_SKIP_POSTBUILD = 'true';
      }
      expect(() => finalizeProductionAssets()).toThrow(
        /dead Kaspa wasm binary/,
      );
      for (const artifact of artifacts) {
        expect(
          fs.existsSync(path.join(path.dirname(deadBinary), artifact)),
        ).toBe(true);
      }
    },
  );

  it('leaves valid delegated assets for the external uploader and strips them idempotently afterward', () => {
    fs.rmSync(deadBinary);
    process.env.SENTRY_UPLOAD_BY_CLI = 'true';
    process.env.WEB_EMBED_SKIP_POSTBUILD = 'true';
    expect(finalizeProductionAssets()).toEqual([]);
    expect(
      finalizeProductionAssets({ stripOnly: true })
        .map((file) => path.basename(file))
        .toSorted(),
    ).toEqual(artifacts.toSorted());
    expect(finalizeProductionAssets({ stripOnly: true })).toEqual([]);
    expect(fs.readdirSync(path.dirname(deadBinary))).toEqual(['main.js']);
  });
});
