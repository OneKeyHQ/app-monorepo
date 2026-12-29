/* cspell:words POSTBUILD prebundle linkpath onwarn */

const { execFile, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const tar = require('tar');

jest.mock('child_process', () => ({
  execFile: jest.fn(),
  spawnSync: jest.fn(),
}));

execFile[promisify.custom] = (...args) =>
  new Promise((resolve, reject) => {
    execFile(...args, (error, stdout, stderr) => {
      if (error) reject(error);
      else resolve({ stderr, stdout });
    });
  });

const {
  ARCHIVE_NAME,
  ATTESTATION_BUNDLE_NAME,
  INPUT_PATHS,
  MAX_EXTRACTED_BYTES,
  OCI_ARTIFACT_TYPE,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  RELEASE_MANIFEST_NAME,
  assertCanonicalBuildReceipt,
  buildCanonicalWebEmbed,
  createArchiveEntryFilter,
  getCanonicalBuildEnvironment,
  getInputKey,
  getPreparedWebEmbedCache,
  getReleaseTag,
  getWebEmbedInputDescriptor,
  hashFiles,
  restoreRelease,
} = require('../web-embed-prebundle');

describe('web-embed-prebundle', () => {
  const repoRoot = path.resolve(__dirname, '../../../..');
  let temporaryDirectory;

  beforeEach(() => {
    temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-web-embed-test-'),
    );
  });

  afterEach(() => {
    jest.resetAllMocks();
    fs.rmSync(temporaryDirectory, { force: true, recursive: true });
  });

  it('derives a stable immutable tag from the checkout inputs', () => {
    const inputKey = getInputKey();

    expect(inputKey).toMatch(/^[0-9a-f]{64}$/u);
    expect(getInputKey()).toBe(inputKey);
    expect(getReleaseTag()).toBe(`web-embed-prebundle-v1-${inputKey}`);
  });

  it('filters x pushes to possible dependency graph inputs', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/web-embed-prebundle.yml'),
      'utf8',
    );
    const dispatcher = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/dev-artifacts-dispatch.yml'),
      'utf8',
    );
    const {
      TARGET_PATHS,
    } = require('../../../../.github/scripts/detect-dev-artifacts');

    expect(dispatcher).toContain('push:\n    branches:\n      - x');
    expect(workflow).toContain('workflow_call:');
    for (const triggerPath of [
      'apps/ext/src/assets/preload-html-head.js',
      'apps/web-embed/**',
      'development/**',
      'packages/components/**',
      'packages/core/**',
      'packages/kit/**',
      'packages/kit-bg/**',
      'packages/shared/**',
      'patches/**',
      'yarn.lock',
    ]) {
      expect(TARGET_PATHS.webEmbed).toContain(triggerPath);
    }
    const resolveSection = workflow.slice(0, workflow.indexOf('\n  build:\n'));
    expect(resolveSection).toContain(
      'uses: ./.github/actions/install-dependencies',
    );
    expect(dispatcher).toContain("cron: '0 18 * * 0'");
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain(
      "(github.ref == 'refs/heads/x' || github.event_name == 'workflow_dispatch')",
    );
    expect(workflow).toContain(
      "github.ref == 'refs/heads/x' &&\n      needs.build.result == 'success'",
    );
  });

  it('fails closed when the publish tag lookup has a registry error', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/web-embed-prebundle.yml'),
      'utf8',
    );
    const lookupIndex = workflow.indexOf(
      'if oras manifest fetch --descriptor "$reference" >/dev/null 2>"$descriptor_error"; then',
    );
    const missingIndex = workflow.indexOf(
      `elif grep -Eiq 'manifest unknown|not found' "$descriptor_error"; then`,
      lookupIndex,
    );
    const pushIndex = workflow.indexOf('oras push', missingIndex);
    const errorIndex = workflow.indexOf(
      'cat "$descriptor_error" >&2',
      pushIndex,
    );

    expect(workflow).toContain(
      'descriptor_error="$RUNNER_TEMP/web-embed-prebundle-descriptor-error.txt"',
    );
    expect(lookupIndex).toBeGreaterThan(-1);
    expect(missingIndex).toBeGreaterThan(lookupIndex);
    expect(pushIndex).toBeGreaterThan(missingIndex);
    expect(errorIndex).toBeGreaterThan(pushIndex);
    expect(workflow.indexOf('exit 1', errorIndex)).toBeGreaterThan(errorIndex);
    expect(workflow).not.toContain(
      'if ! oras manifest fetch --descriptor "$reference"',
    );
  });

  it('publishes for anonymous access and lets native shells build when absent', () => {
    const workflow = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/web-embed-prebundle.yml'),
      'utf8',
    );
    const action = fs.readFileSync(
      path.join(repoRoot, '.github/actions/restore-web-embed/action.yml'),
      'utf8',
    );
    const nativeShellWorkflows = [
      'mobile-dev-shell-android.yml',
      'mobile-dev-shell-ios-simulator.yml',
    ].map((fileName) =>
      fs.readFileSync(
        path.join(repoRoot, '.github/workflows', fileName),
        'utf8',
      ),
    );
    const bootstrapLoginIndex = workflow.indexOf(
      '- name: Log in to GHCR for bootstrap lookup',
    );
    const resolveIndex = workflow.indexOf(
      '- name: Resolve immutable OCI tag',
      bootstrapLoginIndex,
    );
    const anonymousVerifyIndex = workflow.indexOf(
      '- name: Verify public anonymous access',
    );
    const restoreIndex = action.indexOf('prebundle:restore');
    const unavailableIndex = action.indexOf(
      `manifest unknown|not found|denied: requested access to the resource is denied`,
    );
    const localBuildIndex = action.indexOf('prebundle:build', unavailableIndex);

    expect(bootstrapLoginIndex).toBeGreaterThan(-1);
    expect(resolveIndex).toBeGreaterThan(bootstrapLoginIndex);
    expect(workflow.slice(resolveIndex)).toContain(
      'oras logout "$OCI_REGISTRY"',
    );
    expect(anonymousVerifyIndex).toBeGreaterThan(resolveIndex);
    expect(workflow.slice(anonymousVerifyIndex)).toContain(
      'not publicly readable',
    );
    expect(action).not.toContain('oras login');
    expect(restoreIndex).toBeGreaterThan(-1);
    expect(unavailableIndex).toBeGreaterThan(restoreIndex);
    expect(localBuildIndex).toBeGreaterThan(unavailableIndex);
    expect(action).toContain('web-embed-prebundle-build.json');
    for (const nativeShellWorkflow of nativeShellWorkflows) {
      expect(nativeShellWorkflow).toContain(
        'uses: ./.github/actions/restore-web-embed',
      );
    }
  });

  it('ignores dynamic .env.expo values but hashes real build inputs', () => {
    const buildInputPath = path.join(temporaryDirectory, 'build-input.txt');
    const dynamicEnvPath = path.join(temporaryDirectory, '.env.expo');
    const options = {
      inputPaths: ['build-input.txt'],
      root: temporaryDirectory,
    };
    fs.writeFileSync(buildInputPath, 'stable build input');
    fs.writeFileSync(dynamicEnvPath, 'GITHUB_SHA=first\nSENTRY_TOKEN=first\n');

    expect(INPUT_PATHS).not.toContain('.env.expo');
    expect(INPUT_PATHS).not.toContain('apps/web-embed/package.json');
    expect(INPUT_PATHS).not.toContain('packages/components/svg');
    expect(INPUT_PATHS).not.toContain('development/onekey-icons');
    const inputKey = getInputKey(options);

    fs.writeFileSync(
      dynamicEnvPath,
      'GITHUB_SHA=second\nSENTRY_TOKEN=second\n',
    );
    expect(getInputKey(options)).toBe(inputKey);

    fs.writeFileSync(buildInputPath, 'changed build input');
    expect(getInputKey(options)).not.toBe(inputKey);
  });

  it('normalizes CRLF line endings for text inputs while hashing binaries byte-for-byte', () => {
    const textPath = path.join(temporaryDirectory, 'entry.ts');
    const binaryPath = path.join(temporaryDirectory, 'asset.png');
    fs.writeFileSync(textPath, 'export const a = 1;\nexport const b = 2;\n');
    const binaryWithCrLf = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x00, 0x01,
    ]);
    fs.writeFileSync(binaryPath, binaryWithCrLf);
    const options = {
      inputPaths: ['entry.ts', 'asset.png'],
      root: temporaryDirectory,
      traceDependencies: false,
    };
    const lfKey = getInputKey(options);

    fs.writeFileSync(
      textPath,
      'export const a = 1;\r\nexport const b = 2;\r\n',
    );
    expect(getInputKey(options)).toBe(lfKey);

    fs.writeFileSync(
      binaryPath,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0a, 0x00, 0x01]),
    );
    expect(getInputKey(options)).not.toBe(lfKey);
  });

  it('includes icon inputs only when #onekey-icon-assets is imported', () => {
    const entryPath = path.join(temporaryDirectory, 'entry.ts');
    const iconSvg = path.join(
      temporaryDirectory,
      'packages/components/svg/outline/test.svg',
    );
    const iconScript = path.join(
      temporaryDirectory,
      'development/onekey-icons/build.js',
    );
    fs.mkdirSync(path.dirname(iconSvg), { recursive: true });
    fs.mkdirSync(path.dirname(iconScript), { recursive: true });
    fs.writeFileSync(iconSvg, '<svg />');
    fs.writeFileSync(iconScript, 'module.exports = {};\n');
    fs.writeFileSync(path.join(temporaryDirectory, 'yarn.lock'), '');
    fs.writeFileSync(entryPath, 'export const ok = true;\n');

    const withoutIcons = getInputKey({
      inputPaths: ['entry.ts'],
      root: temporaryDirectory,
      traceDependencies: true,
      inputCache: false,
    });
    fs.writeFileSync(iconSvg, '<svg><path /></svg>');
    expect(
      getInputKey({
        inputPaths: ['entry.ts'],
        root: temporaryDirectory,
        traceDependencies: true,
        inputCache: false,
      }),
    ).toBe(withoutIcons);

    fs.writeFileSync(
      entryPath,
      "import '#onekey-icon-assets';\nexport const ok = true;\n",
    );
    const withIcons = getInputKey({
      inputPaths: ['entry.ts'],
      root: temporaryDirectory,
      traceDependencies: true,
      inputCache: false,
    });
    fs.writeFileSync(iconSvg, '<svg><circle /></svg>');
    expect(
      getInputKey({
        inputPaths: ['entry.ts'],
        root: temporaryDirectory,
        traceDependencies: true,
        inputCache: false,
      }),
    ).not.toBe(withIcons);
  });

  it('ignores generated postinstall inputs', () => {
    const sourcePath = path.join(
      temporaryDirectory,
      'packages/kit/src/source.ts',
    );
    const generatedPath = path.join(
      temporaryDirectory,
      'packages/kit/src/components/WebViewWebEmbed/injectedWebEmbed.text-js',
    );
    const options = {
      inputPaths: ['packages/kit'],
      root: temporaryDirectory,
    };
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.mkdirSync(path.dirname(generatedPath), { recursive: true });
    fs.writeFileSync(sourcePath, 'stable source');
    const inputKey = getInputKey(options);

    fs.writeFileSync(generatedPath, 'first generated output');
    expect(getInputKey(options)).toBe(inputKey);
    fs.writeFileSync(generatedPath, 'second generated output');
    expect(getInputKey(options)).toBe(inputKey);

    fs.writeFileSync(sourcePath, 'changed source');
    expect(getInputKey(options)).not.toBe(inputKey);
  });

  it('hashes canonical icons and the compiler without requiring generated output or host bindings', () => {
    const canonical = path.join(
      temporaryDirectory,
      'packages/components/svg/outline/probe.svg',
    );
    const compiler = path.join(
      temporaryDirectory,
      'development/onekey-icons/generate-icons.mjs',
    );
    fs.mkdirSync(path.dirname(canonical), { recursive: true });
    fs.mkdirSync(path.dirname(compiler), { recursive: true });
    fs.writeFileSync(canonical, '<svg/>');
    fs.writeFileSync(compiler, "import './missing-host-binding.node';\n");
    fs.writeFileSync(
      path.join(temporaryDirectory, 'entry.js'),
      "import '#onekey-icon-assets';\n",
    );
    fs.writeFileSync(path.join(temporaryDirectory, 'yarn.lock'), '');
    const options = {
      inputPaths: [
        'entry.js',
        'packages/components/svg',
        'development/onekey-icons',
      ],
      resolveOptions: {
        alias: {},
        extensions: ['.js', '.mjs'],
        mainFields: ['main'],
      },
      root: temporaryDirectory,
      traceDependencies: true,
      inputCache: false,
    };
    const first = getInputKey(options);
    fs.appendFileSync(canonical, '\n');
    const second = getInputKey(options);
    expect(second).not.toBe(first);
    fs.appendFileSync(compiler, '// compiler change\n');
    expect(getInputKey(options)).not.toBe(second);
  });

  it('hashes browser fallbacks that replace imported Node built-ins', () => {
    const inputPath = path.join(temporaryDirectory, 'input.js');
    const fallbackPath = path.join(temporaryDirectory, 'crypto-fallback.js');
    fs.writeFileSync(inputPath, "require('crypto');\n");
    fs.writeFileSync(fallbackPath, 'module.exports = "first";\n');
    fs.writeFileSync(path.join(temporaryDirectory, 'yarn.lock'), '');
    const options = {
      inputPaths: ['input.js'],
      resolveOptions: {
        alias: {},
        aliasFields: ['browser', 'module', 'main'],
        extensions: ['.js'],
        fallback: { crypto: fallbackPath },
        fullySpecified: false,
        mainFields: ['browser', 'module', 'main'],
        symlinks: true,
      },
      root: temporaryDirectory,
      traceDependencies: true,
    };
    const inputKey = getInputKey(options);

    fs.writeFileSync(fallbackPath, 'module.exports = "second";\n');
    expect(getInputKey(options)).not.toBe(inputKey);
  });

  it.each(['build-tool', '@scope/build-tool'])(
    'attributes bundled dependencies to %s while tracking nested installations',
    (packageName) => {
      const packageRoot = path.join(
        temporaryDirectory,
        'node_modules',
        packageName,
      );
      const bundledRoot = path.join(packageRoot, 'compiled/worker');
      const nestedRoot = path.join(packageRoot, 'node_modules/helper');
      for (const directory of [bundledRoot, nestedRoot]) {
        fs.mkdirSync(directory, { recursive: true });
      }
      fs.writeFileSync(
        path.join(temporaryDirectory, 'input.js'),
        `require('${packageName}/compiled/worker');\n`,
      );
      for (const [directory, name, version, source] of [
        [packageRoot, packageName, '1.0.0', 'module.exports = {};'],
        [bundledRoot, 'worker', '2.1.0', "require('helper');"],
        [nestedRoot, 'helper', '3.0.0', 'module.exports = {};'],
      ]) {
        fs.writeFileSync(
          path.join(directory, 'package.json'),
          JSON.stringify({ name, version, main: 'index.js' }),
        );
        fs.writeFileSync(path.join(directory, 'index.js'), source);
      }
      const ownerRecord = `"${packageName}@npm:1.0.0":\n  version: 1.0.0\n  resolution: "${packageName}@npm:1.0.0"\n  checksum: original\n`;
      const helperRecord =
        '"helper@npm:3.0.0":\n  version: 3.0.0\n  resolution: "helper@npm:3.0.0"\n';
      const lockPath = path.join(temporaryDirectory, 'yarn.lock');
      fs.writeFileSync(lockPath, ownerRecord + helperRecord);
      const options = {
        inputPaths: ['input.js'],
        resolveOptions: {
          alias: {},
          extensions: ['.js'],
          fallback: {},
          fullySpecified: false,
          mainFields: ['main'],
          symlinks: true,
        },
        root: fs.realpathSync(temporaryDirectory),
        traceDependencies: true,
        inputCache: false,
      };

      expect(
        getWebEmbedInputDescriptor(options).packages.map(({ name }) => name),
      ).toEqual([packageName, 'helper']);
      const inputKey = getInputKey(options);
      fs.writeFileSync(
        lockPath,
        ownerRecord.replace('checksum: original', 'checksum: changed') +
          helperRecord,
      );
      expect(getInputKey(options)).not.toBe(inputKey);

      fs.writeFileSync(lockPath, ownerRecord);
      expect(() => getInputKey(options)).toThrow(
        'Installed dependency is missing from yarn.lock: helper@3.0.0',
      );
    },
  );

  it.each([false, true])(
    'prefers the importing package nested dependency when the root exports the same subpath: %s',
    (rootExportsSubpath) => {
      const ownerRoot = path.join(temporaryDirectory, 'node_modules/owner');
      const rootHash = path.join(temporaryDirectory, 'node_modules/hash');
      const nestedHash = path.join(ownerRoot, 'node_modules/hash');
      for (const directory of [ownerRoot, rootHash, nestedHash])
        fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(temporaryDirectory, 'input.js'),
        "require('owner');\n",
      );
      fs.writeFileSync(
        path.join(ownerRoot, 'package.json'),
        JSON.stringify({ name: 'owner', version: '1.0.0', main: 'index.js' }),
      );
      fs.writeFileSync(
        path.join(ownerRoot, 'index.js'),
        "require('hash/sha2.js');\n",
      );
      for (const [directory, version, exports] of [
        [
          rootHash,
          '1.0.0',
          rootExportsSubpath
            ? { './sha2.js': './sha2.js' }
            : { '.': './index.js' },
        ],
        [nestedHash, '2.0.0', { './sha2.js': './sha2.js' }],
      ]) {
        fs.writeFileSync(
          path.join(directory, 'package.json'),
          JSON.stringify({ name: 'hash', version, exports }),
        );
        fs.writeFileSync(
          path.join(directory, 'sha2.js'),
          'module.exports = {};',
        );
        fs.writeFileSync(
          path.join(directory, 'index.js'),
          'module.exports = {};',
        );
      }
      const records = ['owner@1.0.0', 'hash@1.0.0', 'hash@2.0.0'].map(
        (identity) => {
          const [name, version] = identity.split('@');
          return `"${name}@npm:${version}":\n  version: ${version}\n  resolution: "${name}@npm:${version}"\n`;
        },
      );
      const lockPath = path.join(temporaryDirectory, 'yarn.lock');
      fs.writeFileSync(lockPath, records.join(''));
      const options = {
        inputPaths: ['input.js'],
        resolveOptions: {
          alias: {},
          extensions: ['.js'],
          mainFields: ['main'],
        },
        root: fs.realpathSync(temporaryDirectory),
        traceDependencies: true,
        inputCache: false,
      };
      expect(
        getWebEmbedInputDescriptor(options).packages.map(
          ({ name, version }) => `${name}@${version}`,
        ),
      ).toEqual(['hash@2.0.0', 'owner@1.0.0']);
      if (rootExportsSubpath) {
        expect(
          getWebEmbedInputDescriptor({
            ...options,
            resolveOptions: {
              ...options.resolveOptions,
              modules: [path.join(temporaryDirectory, 'node_modules')],
            },
          }).packages.map(({ name, version }) => `${name}@${version}`),
        ).toEqual(['hash@1.0.0', 'owner@1.0.0']);
      }
      const firstKey = getInputKey(options);
      fs.writeFileSync(
        lockPath,
        records
          .join('')
          .replace(
            'hash@npm:2.0.0"\n',
            'hash@npm:2.0.0"\n  checksum: changed\n',
          ),
      );
      expect(getInputKey(options)).not.toBe(firstKey);
    },
  );

  it('uses one canonical environment for every prebundle build', async () => {
    const inputKey = 'c'.repeat(64);
    const webBuildDirectory = path.join(
      temporaryDirectory,
      'canonical-web-build',
    );
    const receiptPath = path.join(
      temporaryDirectory,
      'receipts/canonical-build.json',
    );
    const outputPath = path.join(webBuildDirectory, 'index.html');
    fs.mkdirSync(webBuildDirectory, { recursive: true });
    fs.writeFileSync(outputPath, '<html>canonical</html>');
    const canonicalEnv = getCanonicalBuildEnvironment({
      env: {
        BUILD_NUMBER: '123',
        BUILD_TIME: 'dynamic',
        BUNDLE_VERSION: '456',
        GITHUB_SHA: 'dynamic-sha',
        NODE_OPTIONS: '--max-old-space-size=8192',
        PATH: '/test/bin',
        PUBLIC_URL: 'https://dynamic.example',
        SENTRY_TOKEN: 'secret',
        VERSION: 'host-version',
        WALLETCONNECT_PROJECT_ID: 'dynamic-project',
        WORKFLOW_GITHUB_SHA: 'dynamic-workflow-sha',
      },
      inputKey,
    });

    expect(canonicalEnv).toMatchObject({
      BUILD_NUMBER: '0',
      BUILD_TIME: '0',
      BUNDLE_VERSION: '0',
      GITHUB_SHA: inputKey,
      NODE_ENV: 'production',
      NODE_OPTIONS: '--max-old-space-size=8192',
      ONEKEY_WEB_EMBED_BUILD_INPUT_KEY: inputKey,
      ONEKEY_WEB_EMBED_CANONICAL_BUILD: 'true',
      PATH: '/test/bin',
      PUBLIC_URL: '',
      SENTRY_TOKEN: '',
      WALLETCONNECT_PROJECT_ID: '',
      WEB_EMBED_SKIP_POSTBUILD: 'true',
      WORKFLOW_GITHUB_SHA: inputKey,
    });
    expect(canonicalEnv.VERSION).toBeUndefined();

    spawnSync.mockReturnValue({ status: 0 });
    await expect(
      buildCanonicalWebEmbed({
        env: { PATH: '/test/bin' },
        inputKey,
        receiptPath,
        webBuildDirectory,
      }),
    ).resolves.toBe(inputKey);
    expect(spawnSync).toHaveBeenCalledWith(
      'yarn',
      ['workspace', '@onekeyhq/web-embed', 'build'],
      expect.objectContaining({
        env: expect.objectContaining({
          GITHUB_SHA: inputKey,
          WORKFLOW_GITHUB_SHA: inputKey,
        }),
        stdio: 'inherit',
      }),
    );
    const outputTreeDigest = hashFiles([outputPath], webBuildDirectory);
    expect(JSON.parse(fs.readFileSync(receiptPath, 'utf8'))).toEqual({
      inputKey,
      outputTreeDigest,
      schemaVersion: 1,
    });
    expect(() =>
      assertCanonicalBuildReceipt({
        inputKey,
        outputTreeDigest,
        receiptPath,
      }),
    ).not.toThrow();

    fs.writeFileSync(outputPath, '<html>changed after build</html>');
    expect(() =>
      assertCanonicalBuildReceipt({
        inputKey,
        outputTreeDigest: hashFiles([outputPath], webBuildDirectory),
        receiptPath,
      }),
    ).toThrow('was not produced by the canonical prebundle build');

    // Output tree verification must remain byte-exact even for line-ending rewrites.
    fs.writeFileSync(outputPath, '<html>canonical\n</html>');
    await buildCanonicalWebEmbed({
      env: { PATH: '/test/bin' },
      inputKey,
      receiptPath,
      webBuildDirectory,
    });
    fs.writeFileSync(outputPath, '<html>canonical\r\n</html>');
    expect(() =>
      assertCanonicalBuildReceipt({
        inputKey,
        outputTreeDigest: hashFiles([outputPath], webBuildDirectory),
        receiptPath,
      }),
    ).toThrow('was not produced by the canonical prebundle build');
    expect(
      getPreparedWebEmbedCache({
        buildReceiptPath: receiptPath,
        inputKey,
        restoredReceiptPath: path.join(temporaryDirectory, 'missing.json'),
        webBuildDirectory,
      }),
    ).toBeUndefined();
  });

  it('binds a tree digest to relative paths and file contents', () => {
    const firstPath = path.join(temporaryDirectory, 'first.txt');
    const secondPath = path.join(temporaryDirectory, 'nested/second.txt');
    fs.mkdirSync(path.dirname(secondPath), { recursive: true });
    fs.writeFileSync(firstPath, 'first');
    fs.writeFileSync(secondPath, 'second');

    const digest = hashFiles([firstPath, secondPath], temporaryDirectory);
    expect(hashFiles([firstPath, secondPath], temporaryDirectory)).toBe(digest);

    fs.writeFileSync(secondPath, 'changed');
    expect(hashFiles([firstPath, secondPath], temporaryDirectory)).not.toBe(
      digest,
    );

    // Length-prefixed framing prevents NUL-delimited file content from spoofing
    // a second file entry boundary.
    const singleTreeRoot = path.join(temporaryDirectory, 'single-tree');
    const twoFileTreeRoot = path.join(temporaryDirectory, 'two-file-tree');
    fs.mkdirSync(singleTreeRoot, { recursive: true });
    fs.mkdirSync(twoFileTreeRoot, { recursive: true });
    const spoofedFirst = path.join(singleTreeRoot, 'a.txt');
    fs.writeFileSync(spoofedFirst, 'foo\0b.txt\0file\0bar');
    const splitFirst = path.join(twoFileTreeRoot, 'a.txt');
    const splitSecond = path.join(twoFileTreeRoot, 'b.txt');
    fs.writeFileSync(splitFirst, 'foo');
    fs.writeFileSync(splitSecond, 'bar');
    expect(hashFiles([spoofedFirst], singleTreeRoot)).not.toBe(
      hashFiles([splitFirst, splitSecond], twoFileTreeRoot),
    );
  });

  it('rejects unsafe archive entries and extraction limit overflows', () => {
    const regularEntry = {
      size: 1,
      type: 'File',
    };

    expect(
      createArchiveEntryFilter()('web-embed/index.html', regularEntry),
    ).toBe(true);
    expect(() => createArchiveEntryFilter()('../escape', regularEntry)).toThrow(
      'Unsafe archive entry',
    );
    expect(() =>
      createArchiveEntryFilter()('web-embed/link', {
        ...regularEntry,
        type: 'SymbolicLink',
      }),
    ).toThrow('Unsafe archive entry');
    expect(() =>
      createArchiveEntryFilter()('web-embed/large.bin', {
        ...regularEntry,
        size: MAX_EXTRACTED_BYTES + 1,
      }),
    ).toThrow('Archive exceeds extraction limits');
    expect(() =>
      createArchiveEntryFilter()('web-embed/negative.bin', {
        ...regularEntry,
        size: -1,
      }),
    ).toThrow('Archive exceeds extraction limits');
  });

  async function prepareRestore({ unsafe = false } = {}) {
    const sourceDirectory = path.join(temporaryDirectory, 'source/web-embed');
    const releaseDirectory = path.join(temporaryDirectory, 'release');
    const outputDirectory = path.join(temporaryDirectory, 'cold/web-build');
    const receiptPath = path.join(
      temporaryDirectory,
      'cold/receipt/web-embed-restored.json',
    );
    fs.mkdirSync(sourceDirectory, { recursive: true });
    fs.mkdirSync(releaseDirectory, { recursive: true });
    const sourceFile = path.join(sourceDirectory, 'index.html');
    fs.writeFileSync(sourceFile, '<html>restored</html>');
    const archivePath = path.join(releaseDirectory, ARCHIVE_NAME);
    const entries = ['web-embed/index.html'];
    if (unsafe) {
      fs.writeFileSync(
        path.join(sourceDirectory, '../unexpected.txt'),
        'outside web-embed',
      );
      entries.push('unexpected.txt');
    }
    await tar.create(
      { cwd: path.dirname(sourceDirectory), file: archivePath, gzip: true },
      entries,
    );

    const archive = fs.readFileSync(archivePath);
    const inputKey = getInputKey();
    const sourceCommit = 'a'.repeat(40);
    const manifest = {
      archive: {
        bytes: archive.length,
        file: ARCHIVE_NAME,
        sha256: crypto.createHash('sha256').update(archive).digest('hex'),
      },
      artifactRepository: `${OCI_REGISTRY}/${OCI_REPOSITORY}`,
      inputKey,
      outputTreeDigest: hashFiles([sourceFile], sourceDirectory),
      repository: 'OneKeyHQ/app-monorepo',
      schemaVersion: 1,
      sourceCommit,
      tagName: getReleaseTag(),
    };
    fs.writeFileSync(
      path.join(releaseDirectory, RELEASE_MANIFEST_NAME),
      JSON.stringify(manifest),
    );
    fs.writeFileSync(
      path.join(releaseDirectory, ATTESTATION_BUNDLE_NAME),
      '{}\n',
    );

    const layerBytes = new Map(
      [ARCHIVE_NAME, ATTESTATION_BUNDLE_NAME, RELEASE_MANIFEST_NAME].map(
        (fileName) => [
          fileName,
          fs.readFileSync(path.join(releaseDirectory, fileName)),
        ],
      ),
    );
    const blobs = new Map();
    const layers = [...layerBytes].map(([fileName, bytes]) => {
      const digest = `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
      blobs.set(digest, bytes);
      return {
        annotations: { 'org.opencontainers.image.title': fileName },
        digest,
        mediaType: 'application/octet-stream',
        size: bytes.length,
      };
    });
    const ociManifest = Buffer.from(
      JSON.stringify({
        annotations: {
          'org.opencontainers.image.source':
            'https://github.com/OneKeyHQ/app-monorepo',
        },
        artifactType: OCI_ARTIFACT_TYPE,
        config: {
          digest: `sha256:${'c'.repeat(64)}`,
          mediaType: 'application/vnd.oci.empty.v1+json',
          size: 2,
        },
        layers,
        mediaType: 'application/vnd.oci.image.manifest.v1+json',
        schemaVersion: 2,
      }),
    );
    const ociDigest = `sha256:${crypto
      .createHash('sha256')
      .update(ociManifest)
      .digest('hex')}`;
    const immutableReference = `${OCI_REGISTRY}/${OCI_REPOSITORY}@${ociDigest}`;
    const archiveDigest = layers.find(
      (layer) =>
        layer.annotations['org.opencontainers.image.title'] === ARCHIVE_NAME,
    ).digest;
    const attestationDigest = layers.find(
      (layer) =>
        layer.annotations['org.opencontainers.image.title'] ===
        ATTESTATION_BUNDLE_NAME,
    ).digest;
    const blobAttempts = new Map();
    const fetchImpl = jest.fn(async (input, options) => {
      const url = new URL(input);
      if (url.pathname === '/token') {
        return new Response(JSON.stringify({ token: 'test-token' }), {
          status: 200,
        });
      }
      if (url.pathname.includes('/manifests/')) {
        if (options?.headers?.Authorization !== 'Bearer test-token') {
          return new Response('authentication required', {
            headers: {
              'www-authenticate':
                'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:onekeyhq/web-embed-prebundle:pull"',
            },
            status: 401,
          });
        }
        return new Response(ociManifest, {
          headers: {
            'content-type': 'application/vnd.oci.image.manifest.v1+json',
            'docker-content-digest': ociDigest,
          },
          status: 200,
        });
      }
      const digest = url.pathname.split('/').at(-1);
      const attempt = (blobAttempts.get(digest) || 0) + 1;
      blobAttempts.set(digest, attempt);
      if (!unsafe && digest === archiveDigest && attempt === 1) {
        throw Object.assign(new TypeError('terminated'), {
          cause: Object.assign(new Error('connection reset'), {
            code: 'ECONNRESET',
          }),
        });
      }
      if (!unsafe && digest === attestationDigest && attempt === 1) {
        return new Response('service unavailable', { status: 503 });
      }
      const bytes = blobs.get(digest);
      return bytes
        ? new Response(bytes, { status: 200 })
        : new Response('missing', { status: 404 });
    });
    execFile.mockImplementation((command, args, _options, callback) => {
      if (command === 'gh') {
        callback(null, '', '');
        return;
      }
      callback(new Error(`Unexpected command: ${command}`));
    });

    return {
      fetchImpl,
      outputDirectory,
      receiptPath,
      manifest,
      ociDigest,
      immutableReference,
    };
  }

  it('rejects an unexpected archive entry and cleans up the partial restore', async () => {
    const { fetchImpl, outputDirectory, receiptPath } = await prepareRestore({
      unsafe: true,
    });
    const parent = path.dirname(outputDirectory);
    fs.mkdirSync(outputDirectory, { recursive: true });
    const existing = path.join(outputDirectory, 'index.html');
    fs.writeFileSync(existing, 'previous build');
    await expect(
      restoreRelease({ fetchImpl, outputDirectory, receiptPath }),
    ).rejects.toThrow('Unsafe archive entry: unexpected.txt');
    expect(fs.readFileSync(existing, 'utf8')).toBe('previous build');
    expect(fs.existsSync(receiptPath)).toBe(false);
    expect(fs.readdirSync(parent)).toEqual([path.basename(outputDirectory)]);
  }, 15_000);

  it('writes a verified receipt on a cold restore', async () => {
    const {
      fetchImpl,
      outputDirectory,
      receiptPath,
      manifest,
      ociDigest,
      immutableReference,
    } = await prepareRestore();

    expect(fs.existsSync(outputDirectory)).toBe(false);
    expect(fs.existsSync(receiptPath)).toBe(false);

    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    try {
      await restoreRelease({ fetchImpl, outputDirectory, receiptPath });
      expect(consoleError).toHaveBeenCalledTimes(2);
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('after a transient download failure'),
      );
    } finally {
      consoleError.mockRestore();
    }

    expect(fetchImpl).toHaveBeenCalledTimes(8);
    expect(execFile).not.toHaveBeenCalledWith(
      'oras',
      expect.any(Array),
      expect.any(Object),
      expect.any(Function),
    );

    expect(
      fs.readFileSync(path.join(outputDirectory, 'index.html'), 'utf8'),
    ).toBe('<html>restored</html>');
    expect(JSON.parse(fs.readFileSync(receiptPath, 'utf8'))).toEqual({
      ...manifest,
      ociDigest,
      reference: immutableReference,
    });
  }, 15_000);

  function writeRawTar(file, entries) {
    const blocks = [];
    for (const entry of entries) {
      const body = Buffer.from(entry.body || '');
      const header = new tar.Header({
        path: entry.path,
        type: entry.type,
        linkpath: entry.linkpath,
        mode: entry.type === 'Directory' ? 0o755 : 0o644,
        size: body.length,
      });
      header.encode();
      blocks.push(Buffer.from(header.block), body);
      blocks.push(Buffer.alloc((512 - (body.length % 512)) % 512));
    }
    blocks.push(Buffer.alloc(1024));
    fs.writeFileSync(file, Buffer.concat(blocks));
  }

  it('completes async extraction for a link to its ancestor (CVE-2026-140251)', async () => {
    const archive = path.join(temporaryDirectory, 'deadlock.tar');
    const extractDir = path.join(temporaryDirectory, 'extract');
    fs.mkdirSync(extractDir);
    writeRawTar(archive, [
      { path: 'a', type: 'Directory' },
      { path: 'a/b', type: 'Link', linkpath: 'a' },
      { path: 'after.txt', type: 'File', body: 'after' },
    ]);

    let timeoutId;
    try {
      await Promise.race([
        tar.extract({ cwd: extractDir, file: archive, onwarn: () => {} }),
        new Promise((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Async tar extraction deadlocked')),
            2000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeoutId);
    }
    expect(fs.readFileSync(path.join(extractDir, 'after.txt'), 'utf8')).toBe(
      'after',
    );
  });

  it('keeps a chained symlink target inside the extraction root (CVE-2026-140249)', async () => {
    const archive = path.join(temporaryDirectory, 'escape.tar');
    const extractDir = path.join(temporaryDirectory, 'extract');
    fs.mkdirSync(extractDir);
    fs.writeFileSync(path.join(temporaryDirectory, 'marker.txt'), 'outside');
    writeRawTar(archive, [
      { path: 'x', type: 'Directory' },
      { path: 'x/marker.txt', type: 'File', body: 'inside' },
      { path: 'x/y', type: 'SymbolicLink', linkpath: '..' },
      { path: 'l', type: 'SymbolicLink', linkpath: 'x/y/../marker.txt' },
    ]);
    await tar.extract({ cwd: extractDir, file: archive, onwarn: () => {} });

    const link = path.join(extractDir, 'l');
    if (fs.existsSync(link)) {
      const root = fs.realpathSync(extractDir);
      expect(fs.realpathSync(link).startsWith(`${root}${path.sep}`)).toBe(true);
      expect(fs.readFileSync(link, 'utf8')).toBe('inside');
    }
    expect(
      fs.readFileSync(path.join(temporaryDirectory, 'marker.txt'), 'utf8'),
    ).toBe('outside');
    expect(fs.readFileSync(path.join(extractDir, 'x/marker.txt'), 'utf8')).toBe(
      'inside',
    );
  });
});
