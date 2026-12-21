/* cspell:words autolinking codegen UNLOCALIZED */

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const babel = require('@babel/core');
const xcode = require('xcode');

jest.mock('@rozenite/metro', () => ({
  withRozenite: (config) => config,
}));
jest.mock('@storybook/react-native/metro/withStorybook', () => ({
  withStorybook: (config) => config,
}));

const repoRoot = path.resolve(__dirname, '../../../..');
const metroRoot = path.join(repoRoot, 'node_modules/metro/src');
const parseBundleOptions = require(
  path.join(metroRoot, 'lib/parseBundleOptionsFromBundleRequestUrl'),
).default;
const splitBundleOptions = require(
  path.join(metroRoot, 'lib/splitBundleOptions'),
).default;
const hmrJSBundle = require(
  path.join(metroRoot, 'DeltaBundler/Serializers/hmrJSBundle'),
).default;
const { shouldRetainModulesOnlyGraphForHmr } = require(
  path.join(metroRoot, 'Server'),
);

const devVendorConfig = require('../../dev-vendor.config');
const {
  assertNativeDevVendorResolverContract,
  assertNativeDevVendorServerEnabled,
  assertSortedUniqueModules,
  computeConfigInputsDigest,
  computeFingerprint,
  computeModulesDigest,
  computeNativeContractKey,
  computeShellInputKey,
  computeShellCompatibilityKey,
  computeRegistryInputsDigest,
  computeReleaseCompatibilityKey,
  composeDevVendorBundle,
  getDevVendorStubModuleId,
  getInstalledPackageRoot,
  getNativeContractInputPaths,
  getNativeContractDescriptor,
  getNativePackageAbiInputPaths,
  getPlatformOutputDirectory,
  getShellInputPaths,
  hashRepoFiles,
  hashShellInputFiles,
  isDevVendorEnabled,
  isDevVendorRequest,
  inspectDevVendorGraph,
  loadRuntime,
  refreshRuntimeCacheForChanges,
  resetRuntimeCacheForTests,
  sha256,
  shouldPrependCommon,
  verifyManifest,
} = require('../devVendor');
const { loadRegistry } = require('../moduleIdRegistry');

function loadGetDevServer(scriptURL, runtimeGlobal = {}) {
  const filename = path.join(
    repoRoot,
    'node_modules/react-native/Libraries/Core/Devtools/getDevServer.js',
  );
  const source = fs.readFileSync(filename, 'utf8');
  const { code } = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [
      '@babel/plugin-transform-flow-strip-types',
      '@babel/plugin-transform-modules-commonjs',
    ],
  });
  const module = { exports: {} };
  vm.runInNewContext(code, {
    exports: module.exports,
    global: runtimeGlobal,
    module,
    require: (request) => {
      if (request === '../../NativeModules/specs/NativeSourceCode') {
        return {
          __esModule: true,
          default: { getConstants: () => ({ scriptURL }) },
        };
      }
      throw new Error(`Unexpected getDevServer dependency: ${request}`);
    },
  });
  return { getDevServer: module.exports.default, runtimeGlobal };
}

function loadResolveAssetSource(scriptURL) {
  const filename = path.join(
    repoRoot,
    'node_modules/react-native/Libraries/Image/resolveAssetSource.js',
  );
  const source = fs.readFileSync(filename, 'utf8');
  const { code } = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [
      '@babel/plugin-transform-flow-strip-types',
      '@babel/plugin-transform-modules-commonjs',
    ],
  });
  const runtimeGlobal = {};
  const { getDevServer } = loadGetDevServer(scriptURL, runtimeGlobal);
  const module = { exports: {} };
  class TestAssetSourceResolver {
    constructor(serverURL, scriptBundleURL) {
      this.serverURL = serverURL;
      this.scriptBundleURL = scriptBundleURL;
    }

    defaultAsset() {
      return {
        scriptBundleURL: this.scriptBundleURL,
        serverURL: this.serverURL,
      };
    }
  }
  vm.runInNewContext(code, {
    exports: module.exports,
    global: runtimeGlobal,
    module,
    require: (request) => {
      if (request === './AssetSourceResolver') {
        return { default: TestAssetSourceResolver };
      }
      if (request === './AssetUtils') {
        return { pickScale: () => 1 };
      }
      if (request === '../../src/private/assets/AssetRegistry') {
        return {
          AssetRegistry: {
            getAssetByID: () => ({ name: 'test', type: 'png' }),
          },
        };
      }
      if (request === '../Core/Devtools/getDevServer') {
        return { __esModule: true, default: getDevServer };
      }
      if (request === '../NativeModules/specs/NativeSourceCode') {
        return {
          __esModule: true,
          default: { getConstants: () => ({ scriptURL }) },
        };
      }
      throw new Error(`Unexpected resolveAssetSource dependency: ${request}`);
    },
  });
  return { resolveAssetSource: module.exports.default, runtimeGlobal };
}

function loadIOSMainBundlePhase() {
  const project = xcode.project(
    path.join(
      repoRoot,
      'apps/mobile/ios/OneKeyWallet.xcodeproj/project.pbxproj',
    ),
  );
  project.parseSync();
  const phase = Object.values(
    project.hash.project.objects.PBXShellScriptBuildPhase,
  ).find(
    (candidate) =>
      candidate &&
      typeof candidate === 'object' &&
      typeof candidate.name === 'string' &&
      JSON.parse(candidate.name) === 'Bundle React Native code and images',
  );
  if (!phase) {
    throw new Error('Unable to find the iOS main bundle build phase');
  }
  return {
    script: JSON.parse(phase.shellScript),
    shellPath: phase.shellPath,
  };
}

function createMetroModule(modulePath) {
  return {
    dependencies: new Map(),
    inverseDependencies: new Set(),
    output: [
      {
        data: { code: '__d(function() {});', lineCount: 1 },
        type: 'js/module',
      },
    ],
    path: modulePath,
  };
}

function createTemporaryRuntimeFixture() {
  const temporaryRepoRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'onekey-dev-vendor-runtime-'),
  );
  const fixtureFiles = new Set([
    ...devVendorConfig.fingerprintFiles,
    ...devVendorConfig.metroLockfileWorkspaceManifests,
    'package.json',
    'yarn.lock',
    ...['android', 'ios'].flatMap((platform) =>
      getNativeContractInputPaths(platform, repoRoot),
    ),
    ...['android', 'ios'].flatMap((platform) =>
      getShellInputPaths(platform, repoRoot),
    ),
    ...devVendorConfig.releaseFingerprintFiles,
  ]);
  for (const relativePath of fixtureFiles) {
    const destination = path.join(temporaryRepoRoot, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, relativePath), destination);
  }
  for (const relativeDirectory of [
    ...devVendorConfig.fingerprintDirectories,
    'patches',
  ]) {
    fs.mkdirSync(path.join(temporaryRepoRoot, relativeDirectory), {
      recursive: true,
    });
  }
  for (const relativePath of [
    '.gitignore',
    'apps/mobile/.gitignore',
    'apps/mobile/android/.gitignore',
    'apps/mobile/ios/.gitignore',
  ]) {
    const destination = path.join(temporaryRepoRoot, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, relativePath), destination);
  }
  const nativeDependencies = new Set([
    ...devVendorConfig.nativeContractDependencies.shared,
    ...devVendorConfig.nativeContractDependencies.android,
    ...devVendorConfig.nativeContractDependencies.ios,
  ]);
  const nativeAbiInputs = new Set();
  for (const platform of ['android', 'ios']) {
    for (const name of nativeDependencies) {
      for (const relativePath of getNativePackageAbiInputPaths(
        name,
        platform,
        repoRoot,
      )) {
        nativeAbiInputs.add(relativePath);
      }
    }
  }
  for (const relativePath of nativeAbiInputs) {
    const destination = path.join(temporaryRepoRoot, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, relativePath), destination);
  }
  // ABI inputs from workspace packages need the same installed links as Yarn.
  for (const name of nativeDependencies) {
    const packageRoot = getInstalledPackageRoot(name, repoRoot);
    const relativePackageRoot = path.relative(repoRoot, packageRoot);
    if (relativePackageRoot.startsWith(`packages${path.sep}`)) {
      const installedPath = path.join(temporaryRepoRoot, 'node_modules', name);
      fs.mkdirSync(path.dirname(installedPath), { recursive: true });
      fs.symlinkSync(
        path.join(temporaryRepoRoot, relativePackageRoot),
        installedPath,
        'junction',
      );
    }
  }
  const modulePath = 'apps/mobile/index.ts';
  const moduleSourcePath = path.join(temporaryRepoRoot, modulePath);
  fs.mkdirSync(path.dirname(moduleSourcePath), { recursive: true });
  fs.writeFileSync(moduleSourcePath, 'module.exports = "common input";\n');
  for (const args of [
    ['init', '--quiet'],
    ['add', '--all'],
  ]) {
    const result = spawnSync('git', args, {
      cwd: temporaryRepoRoot,
      encoding: 'utf8',
    });
    if (result.status !== 0 || result.error) {
      throw new Error(
        `Unable to initialize fixture repository: ${result.stderr || result.error?.message || 'unknown error'}`,
      );
    }
  }
  const projectRoot = path.join(temporaryRepoRoot, 'apps/mobile');
  const moduleId = loadRegistry().modules[modulePath];
  const modules = [{ id: moduleId, path: modulePath }];

  const writeArtifacts = (sourceCode) => {
    const artifactDirectory = getPlatformOutputDirectory(projectRoot, 'ios');
    fs.mkdirSync(path.join(artifactDirectory, 'stubs'), { recursive: true });
    const source = Buffer.from(sourceCode);
    const bytecode = Buffer.from(`hbc:${sourceCode}`);
    fs.writeFileSync(path.join(artifactDirectory, 'common.js'), source);
    fs.writeFileSync(path.join(artifactDirectory, 'common.hbc'), bytecode);
    fs.writeFileSync(
      path.join(artifactDirectory, 'stubs', `${moduleId}.js`),
      '',
    );
    const fingerprintFields = {
      schemaVersion: devVendorConfig.SCHEMA_VERSION,
      strategyVersion: devVendorConfig.STRATEGY_VERSION,
      platform: 'ios',
      registryEpoch: loadRegistry().registryEpoch,
      configInputsDigest: computeConfigInputsDigest(temporaryRepoRoot),
      modulesDigest: computeModulesDigest(modules, temporaryRepoRoot),
      nativeContractKey: computeNativeContractKey('ios', temporaryRepoRoot),
      modules,
      prependModules: [],
    };
    const manifest = {
      ...fingerprintFields,
      fingerprint: computeFingerprint(fingerprintFields),
      common: {
        source: {
          file: 'common.js',
          bytes: source.length,
          sha256: sha256(source),
        },
        bytecode: {
          file: 'common.hbc',
          bytes: bytecode.length,
          sha256: sha256(bytecode),
        },
      },
    };
    fs.writeFileSync(
      path.join(artifactDirectory, 'manifest.json'),
      `${JSON.stringify(manifest)}\n`,
    );
  };

  writeArtifacts('first common source');
  return {
    moduleSourcePath,
    projectRoot,
    repoRoot: temporaryRepoRoot,
    writeArtifacts,
  };
}

function getAutolinkedNativeDependencies(platform) {
  const cwd = path.join(repoRoot, 'apps/mobile');
  const run = (args) => {
    const result = spawnSync(
      'yarn',
      ['exec', 'expo-modules-autolinking', ...args, '--json'],
      { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    if (result.status !== 0 || result.error) {
      throw new Error(
        `Autolinking failed: ${result.stderr || result.error?.message || 'unknown error'}`,
      );
    }
    return JSON.parse(result.stdout);
  };
  const expoModules = run(['resolve', '--platform', platform]).modules.map(
    ({ packageName }) => packageName,
  );
  const reactNativeConfig = run([
    'react-native-config',
    '--platform',
    platform,
  ]);
  // The Podfile's autolinking (React Native CLI) links only what the app's
  // package.json declares. A native package that another one pulls in, like
  // the bindings runtime under the Breez SDK, is linked through that
  // package's pod spec instead.
  const appPackageJson = JSON.parse(
    fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'),
  );
  const declared = new Set(
    Object.keys({
      ...appPackageJson.dependencies,
      ...appPackageJson.devDependencies,
    }),
  );
  const reactNativeModules = Object.entries(reactNativeConfig.dependencies)
    .filter(
      ([name, dependency]) =>
        dependency.platforms[platform] && declared.has(name),
    )
    .map(([name]) => name);
  return [
    ...new Set([
      ...expoModules,
      ...reactNativeModules,
      'hermes-compiler',
      'react-native',
    ]),
  ].toSorted();
}

describe('devVendor', () => {
  it.each([
    [
      'android',
      'ios',
      'android/src/main/java/Foo.java',
      '@ReactMethod public void foo() {}',
    ],
    ['ios', 'android', 'ios/Foo.m', 'RCT_EXPORT_METHOD(foo) {}'],
  ])(
    'keeps %s bridge sources under a checkout in an %s directory',
    (platform, parent, file, source) => {
      const temporaryRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), 'onekey-abi-path-'),
      );
      try {
        const projectRoot = path.join(
          fs.realpathSync(temporaryRoot),
          parent,
          'project',
        );
        const packageName = 'onekey-abi-test';
        const packagePath = path.join('node_modules', packageName);
        const sourcePath = path.join(projectRoot, packagePath, file);
        fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
        fs.writeFileSync(
          path.join(projectRoot, packagePath, 'package.json'),
          '{}',
        );
        fs.writeFileSync(sourcePath, source);
        expect(
          getNativePackageAbiInputPaths(packageName, platform, projectRoot),
        ).toContain(path.posix.join('node_modules', packageName, file));
      } finally {
        fs.rmSync(temporaryRoot, { force: true, recursive: true });
      }
    },
  );

  afterEach(() => {
    resetRuntimeCacheForTests();
  });

  it('only enables the experiment for an explicit true value', () => {
    expect(isDevVendorEnabled({ ONEKEY_DEV_VENDOR: 'true' })).toBe(true);
    expect(isDevVendorEnabled({ ONEKEY_DEV_VENDOR: 'false' })).toBe(false);
    expect(isDevVendorEnabled({})).toBe(false);
  });

  it('maps generated stubs back to their stable module ID', () => {
    const projectRoot = path.resolve('/tmp/onekey/apps/mobile');
    const stubPath = path.join(
      projectRoot,
      'out-dir-bundle/dev-vendor/ios/stubs/4319.js',
    );

    expect(getDevVendorStubModuleId(stubPath, projectRoot)).toBe(4319);
    expect(
      getDevVendorStubModuleId(
        path.join(projectRoot, 'out-dir-bundle/dev-vendor/ios/common.js'),
        projectRoot,
      ),
    ).toBeUndefined();
    expect(
      getDevVendorStubModuleId('/tmp/outside/4319.js', projectRoot),
    ).toBeUndefined();
  });

  it('filters common stubs from HMR added and modified modules', () => {
    const projectRoot = path.resolve('/tmp/onekey/apps/mobile');
    const stubPath = path.join(
      projectRoot,
      'out-dir-bundle/dev-vendor/ios/stubs/4319.js',
    );
    const appPath = path.join(projectRoot, 'App.tsx');
    const stubModule = createMetroModule(stubPath);
    const appModule = createMetroModule(appPath);
    const graph = {
      dependencies: new Map([
        [stubPath, stubModule],
        [appPath, appModule],
      ]),
    };
    const update = hmrJSBundle(
      {
        added: new Map([
          [stubPath, stubModule],
          [appPath, appModule],
        ]),
        deleted: new Set(),
        modified: new Map([[stubPath, stubModule]]),
      },
      graph,
      {
        clientUrl: new URL('http://localhost:8081/index.bundle?dev=true'),
        createModuleId: (modulePath) =>
          getDevVendorStubModuleId(modulePath, projectRoot) ?? 90_001,
        includeAsyncPaths: false,
        processModuleFilter: (moduleData) =>
          getDevVendorStubModuleId(moduleData.path, projectRoot) === undefined,
        projectRoot,
        serverRoot: projectRoot,
      },
    );

    expect(update.added.map(({ module }) => module[0])).toEqual([90_001]);
    expect(update.modified).toEqual([]);
  });

  it('reloads runtime artifacts when a cached manifest directory changes', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const first = loadRuntime(fixture.projectRoot, 'ios', {
        repoRoot: fixture.repoRoot,
      });
      fixture.writeArtifacts('second common source with different bytes');
      const second = loadRuntime(fixture.projectRoot, 'ios', {
        repoRoot: fixture.repoRoot,
        validateArtifacts: true,
      });

      expect(first.sourceCode).toBe('first common source');
      expect(second.sourceCode).toBe(
        'second common source with different bytes',
      );
      expect(second).not.toBe(first);
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('rejects cached runtime state after a common source file changes', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      loadRuntime(fixture.projectRoot, 'ios', {
        repoRoot: fixture.repoRoot,
      });
      fs.writeFileSync(
        fixture.moduleSourcePath,
        'module.exports = "changed common input";\n',
      );

      expect(() =>
        refreshRuntimeCacheForChanges({
          changedFiles: new Set([fixture.moduleSourcePath]),
          platform: 'ios',
          projectRoot: fixture.projectRoot,
          repoRoot: fixture.repoRoot,
        }),
      ).toThrow('Common module sources changed for ios');
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('creates a deterministic fingerprint from ordered manifest fields', () => {
    const fields = {
      schemaVersion: 1,
      strategyVersion: 1,
      platform: 'ios',
      registryEpoch: loadRegistry().registryEpoch,
      configInputsDigest: 'config',
      modulesDigest: 'modules',
      modules: [
        { id: 1, path: 'node_modules/a.js', ignored: 'value' },
        { id: 2, path: 'node_modules/b.js' },
      ],
      prependModules: [{ id: 3, path: 'node_modules/prelude.js' }],
    };

    expect(computeFingerprint(fields)).toBe(computeFingerprint(fields));
    expect(
      computeFingerprint({ ...fields, modulesDigest: 'changed' }),
    ).not.toBe(computeFingerprint(fields));
    expect(computeFingerprint({ ...fields, prependModules: [] })).not.toBe(
      computeFingerprint(fields),
    );
  });

  it('invalidates config digests for transitive transformer and environment changes', () => {
    const fixture = createTemporaryRuntimeFixture();
    const developmentEnv = { ...process.env, NODE_ENV: 'development' };
    try {
      const baseline = computeConfigInputsDigest(
        fixture.repoRoot,
        developmentEnv,
      );
      expect(
        computeConfigInputsDigest(fixture.repoRoot, {
          ...developmentEnv,
          NODE_ENV: 'production',
        }),
      ).not.toBe(baseline);

      fs.appendFileSync(
        path.join(fixture.repoRoot, 'development/platformEnvDefine.js'),
        '\n// changed transformer input\n',
      );
      expect(
        computeConfigInputsDigest(fixture.repoRoot, developmentEnv),
      ).not.toBe(baseline);
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('keeps the vendor fingerprint stable across generated font manifests', () => {
    const fixture = createTemporaryRuntimeFixture();
    const manifest = path.join(
      fixture.repoRoot,
      'packages/components/src/hocs/Provider/fonts/brand/manifest.ts',
    );
    try {
      fs.mkdirSync(path.dirname(manifest), { recursive: true });
      fs.writeFileSync(manifest, "export const source = 'private';\n");
      const original = computeConfigInputsDigest(fixture.repoRoot);
      fs.writeFileSync(manifest, "export const source = 'fallback';\n");
      expect(computeConfigInputsDigest(fixture.repoRoot)).toBe(original);
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('canonicalizes line endings in repository fingerprints', () => {
    const fingerprintRepoRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-dev-vendor-line-endings-'),
    );
    const relativePath = 'fingerprint.txt';
    const filePath = path.join(fingerprintRepoRoot, relativePath);
    try {
      fs.writeFileSync(filePath, 'first\nsecond\n');
      const lfDigest = hashRepoFiles([relativePath], fingerprintRepoRoot);
      fs.writeFileSync(filePath, 'first\r\nsecond\r\n');
      expect(hashRepoFiles([relativePath], fingerprintRepoRoot)).toBe(lfDigest);
    } finally {
      fs.rmSync(fingerprintRepoRoot, { force: true, recursive: true });
    }
  });

  it('canonicalizes text shell inputs and hashes binary shell inputs byte-for-byte', () => {
    const shellInputRepoRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-dev-shell-input-bytes-'),
    );
    const textRelativePath = 'input.txt';
    const textPath = path.join(shellInputRepoRoot, textRelativePath);
    const binaryRelativePath = 'debug.keystore';
    const binaryPath = path.join(shellInputRepoRoot, binaryRelativePath);
    try {
      fs.writeFileSync(textPath, 'first\nsecond\n');
      const lfDigest = hashShellInputFiles(
        [textRelativePath],
        shellInputRepoRoot,
      );
      fs.writeFileSync(textPath, 'first\r\nsecond\r\n');
      expect(hashShellInputFiles([textRelativePath], shellInputRepoRoot)).toBe(
        lfDigest,
      );

      fs.writeFileSync(binaryPath, Buffer.from([0x01, 0x0d, 0x0a, 0x02]));
      const crlfDigest = hashShellInputFiles(
        [binaryRelativePath],
        shellInputRepoRoot,
      );
      fs.writeFileSync(binaryPath, Buffer.from([0x01, 0x0a, 0x02]));
      expect(
        hashShellInputFiles([binaryRelativePath], shellInputRepoRoot),
      ).not.toBe(crlfDigest);
    } finally {
      fs.rmSync(shellInputRepoRoot, { force: true, recursive: true });
    }
  });

  it('invalidates both exact shells when the checked MMKV source inputs change', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      for (const relativePath of [
        'apps/mobile/native/mmkv/checked-sync.patch',
        'apps/mobile/native/mmkv/source.lock.json',
        'development/scripts/prepare-mmkv-source.js',
      ]) {
        const file = path.join(fixture.repoRoot, relativePath);
        const original = fs.readFileSync(file);
        const baselines = Object.fromEntries(
          ['android', 'ios'].map((platform) => [
            platform,
            hashShellInputFiles(
              getShellInputPaths(platform, fixture.repoRoot),
              fixture.repoRoot,
            ),
          ]),
        );
        fs.appendFileSync(file, '\nchanged MMKV source input\n');
        for (const platform of ['android', 'ios']) {
          expect(
            hashShellInputFiles(
              getShellInputPaths(platform, fixture.repoRoot),
              fixture.repoRoot,
            ),
          ).not.toBe(baselines[platform]);
        }
        fs.writeFileSync(file, original);
      }
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('invalidates compatible and exact native shells for canonical icons and their compiler', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      for (const relativePath of [
        'packages/components/svg/outline/chart-position.svg',
        'development/onekey-icons/generate-icons.mjs',
      ]) {
        const file = path.join(fixture.repoRoot, relativePath);
        const original = fs.readFileSync(file);
        const baselines = Object.fromEntries(
          ['ios', 'android'].map((platform) => {
            const nativeContractKey = computeNativeContractKey(
              platform,
              fixture.repoRoot,
            );
            return [
              platform,
              {
                contract: nativeContractKey,
                compatible: computeShellCompatibilityKey({
                  platform,
                  nativeContractKey,
                }),
                exact: computeShellInputKey(
                  {
                    platform,
                    nativeContractKey,
                    webEmbedInputKey: '1'.repeat(64),
                  },
                  fixture.repoRoot,
                ),
              },
            ];
          }),
        );
        fs.appendFileSync(file, '\nchanged icon input\n');
        for (const platform of ['ios', 'android']) {
          const nativeContractKey = computeNativeContractKey(
            platform,
            fixture.repoRoot,
          );
          expect(nativeContractKey).not.toBe(baselines[platform].contract);
          expect(
            computeShellCompatibilityKey({ platform, nativeContractKey }),
          ).not.toBe(baselines[platform].compatible);
          expect(
            computeShellInputKey(
              { platform, nativeContractKey, webEmbedInputKey: '1'.repeat(64) },
              fixture.repoRoot,
            ),
          ).not.toBe(baselines[platform].exact);
        }
        fs.writeFileSync(file, original);
      }
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('keeps shell input keys stable for non-ABI shell and web changes', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const nativeContractKey = computeNativeContractKey(
        'android',
        fixture.repoRoot,
      );
      const keyOptions = {
        nativeContractKey,
        platform: 'android',
        webEmbedInputKey: '1'.repeat(64),
      };
      const keystorePath = path.join(
        fixture.repoRoot,
        'apps/mobile/android/app/debug.keystore',
      );
      const original = fs.readFileSync(keystorePath);
      fs.writeFileSync(
        keystorePath,
        Buffer.concat([original, Buffer.from([0x0d, 0x0a])]),
      );
      const crlfKey = computeShellInputKey(keyOptions, fixture.repoRoot);
      fs.writeFileSync(
        keystorePath,
        Buffer.concat([original, Buffer.from([0x0a])]),
      );
      expect(computeShellInputKey(keyOptions, fixture.repoRoot)).toBe(crlfKey);
      expect(
        computeShellInputKey(
          { ...keyOptions, webEmbedInputKey: '2'.repeat(64) },
          fixture.repoRoot,
        ),
      ).toBe(crlfKey);
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('refreshes the exact simulator artifact for embedded signing without invalidating Android shells', () => {
    for (const platform of ['ios', 'android']) {
      const inputs = { platform, nativeContractKey: 'a'.repeat(64) };
      const compatibility = computeShellCompatibilityKey(inputs);
      const previousInputKey = crypto
        .createHash('sha256')
        .update(
          [
            'onekey-mobile-dev-shell-input-v3',
            `compatibility=${compatibility}`,
            '',
          ].join('\0'),
        )
        .digest('hex');
      if (platform === 'ios')
        expect(computeShellInputKey(inputs)).not.toBe(previousInputKey);
      else expect(computeShellInputKey(inputs)).toBe(previousInputKey);
    }
  });

  it('excludes a removed tracked native module before it is staged', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const relativePath =
        'apps/mobile/ios/OneKeyWallet/RemovedSupportModule.mm';
      const filePath = path.join(fixture.repoRoot, relativePath);
      fs.writeFileSync(filePath, 'RCT_EXPORT_MODULE(RemovedSupportModule)\n');
      const staged = spawnSync('git', ['add', relativePath], {
        cwd: fixture.repoRoot,
      });
      expect(staged.status).toBe(0);
      expect(getNativeContractInputPaths('ios', fixture.repoRoot)).toContain(
        relativePath,
      );
      fs.unlinkSync(filePath);
      expect(
        getNativeContractInputPaths('ios', fixture.repoRoot),
      ).not.toContain(relativePath);
      expect(() =>
        computeNativeContractKey('ios', fixture.repoRoot),
      ).not.toThrow();
    } finally {
      fs.rmSync(fixture.repoRoot, { recursive: true, force: true });
    }
  });

  it('derives native shell keys from installed ABI contracts only', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const iosInputs = getNativeContractInputPaths('ios', fixture.repoRoot);
      const androidInputs = getNativeContractInputPaths(
        'android',
        fixture.repoRoot,
      );
      expect(iosInputs).toEqual(
        expect.arrayContaining([
          'apps/mobile/ios/AppDelegate.swift',
          'apps/mobile/ios/OneKeyWallet/OneKeyNativeStorageMigration.m',
          'apps/mobile/ios/Podfile.lock',
          'apps/mobile/ios/Podfile.properties.json',
        ]),
      );
      expect(androidInputs).toEqual(
        expect.arrayContaining([
          'apps/mobile/android/app-update-noop/src/main/java/com/margelo/nitro/reactnativeappupdate/ReactNativeAppUpdatePackage.kt',
          'apps/mobile/android/app/src/main/java/so/onekey/app/wallet/storage/OneKeyNativeStorageMigrationModule.java',
          'apps/mobile/android/gradle.properties',
        ]),
      );
      expect(androidInputs).not.toContain('apps/mobile/ios/AppDelegate.swift');
      for (const inputs of [iosInputs, androidInputs]) {
        expect(inputs).not.toContain('apps/mobile/package.json');
        expect(inputs).not.toContain('yarn.lock');
        expect(inputs).not.toContain('apps/mobile/scripts/native-dev-shell.js');
        expect(inputs).not.toContain('apps/mobile/metro.config.js');
      }

      const iosBaseline = computeNativeContractKey('ios', fixture.repoRoot);
      const originalPodLockPath = path.join(
        fixture.repoRoot,
        'apps/mobile/ios/Podfile.lock',
      );
      const originalPodLock = fs.readFileSync(originalPodLockPath, 'utf8');
      fs.writeFileSync(
        originalPodLockPath,
        originalPodLock.replaceAll('\n', '\r\n'),
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );
      fs.writeFileSync(originalPodLockPath, originalPodLock);
      const androidBaseline = computeNativeContractKey(
        'android',
        fixture.repoRoot,
      );
      for (const relativePath of [
        'apps/mobile/android/app/src/main/res/values/strings.xml',
        'apps/mobile/ios/en.lproj/InfoPlist.strings',
      ]) {
        const resourcePath = path.join(fixture.repoRoot, relativePath);
        const resource = fs.readFileSync(resourcePath);
        fs.appendFileSync(resourcePath, '\nresource-only change\n');
        expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
          iosBaseline,
        );
        expect(computeNativeContractKey('android', fixture.repoRoot)).toBe(
          androidBaseline,
        );
        fs.writeFileSync(resourcePath, resource);
      }

      const patchDirectory = path.join(fixture.repoRoot, 'patches');
      const androidNativePatch = path.join(patchDirectory, 'native.patch');
      fs.writeFileSync(
        androidNativePatch,
        'diff --git a/node_modules/example/android/Test.java b/node_modules/example/android/Test.java\n',
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).toBe(
        androidBaseline,
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );

      const podLockPath = path.join(
        fixture.repoRoot,
        'apps/mobile/ios/Podfile.lock',
      );
      const podLock = fs.readFileSync(podLockPath, 'utf8');
      const changedPodfileChecksum = podLock.replace(
        /^PODFILE CHECKSUM: [0-9a-f]{40}$/mu,
        `PODFILE CHECKSUM: ${'f'.repeat(40)}`,
      );
      expect(changedPodfileChecksum).not.toBe(podLock);
      fs.writeFileSync(podLockPath, changedPodfileChecksum);
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );

      const changedPodResolution = podLock.replace(
        /^(  AppAuth: )[0-9a-f]{40}$/mu,
        `$1${'f'.repeat(40)}`,
      );
      expect(changedPodResolution).not.toBe(podLock);
      fs.writeFileSync(podLockPath, changedPodResolution);
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );
      fs.writeFileSync(podLockPath, podLock);

      const appDelegatePath = path.join(
        fixture.repoRoot,
        'apps/mobile/ios/AppDelegate.swift',
      );
      const appDelegate = fs.readFileSync(appDelegatePath);
      fs.appendFileSync(appDelegatePath, '\n// changed native runtime\n');
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );
      fs.writeFileSync(appDelegatePath, appDelegate);

      const mobilePackagePath = path.join(
        fixture.repoRoot,
        'apps/mobile/package.json',
      );
      const mobilePackage = JSON.parse(
        fs.readFileSync(mobilePackagePath, 'utf8'),
      );
      mobilePackage.description = 'unrelated metadata';
      fs.writeFileSync(mobilePackagePath, JSON.stringify(mobilePackage));
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );

      mobilePackage.dependencies['expo-constants'] = '57.0.12';
      fs.writeFileSync(mobilePackagePath, JSON.stringify(mobilePackage));
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );

      const yarnLockPath = path.join(fixture.repoRoot, 'yarn.lock');
      const yarnLock = fs.readFileSync(yarnLockPath, 'utf8');
      const changedYarnLock = yarnLock.replace(
        /("react-native@npm:0\.88\.0":[\s\S]*?\n  checksum: )[^\n]+/u,
        `$1${`10/${'a'.repeat(128)}`}`,
      );
      expect(changedYarnLock).not.toBe(yarnLock);
      fs.writeFileSync(yarnLockPath, changedYarnLock);
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );

      const installedPackagePath = path.join(
        fixture.repoRoot,
        'node_modules/@react-native-community/netinfo/package.json',
      );
      const installedPackage = JSON.parse(
        fs.readFileSync(installedPackagePath, 'utf8'),
      );
      installedPackage.version = '999.0.0';
      fs.writeFileSync(installedPackagePath, JSON.stringify(installedPackage));
      expect(computeNativeContractKey('android', fixture.repoRoot)).toBe(
        androidBaseline,
      );

      const codegenSpecPath = path.join(
        fixture.repoRoot,
        'node_modules/@react-native-community/netinfo/src/internal/NativeRNCNetInfo.ts',
      );
      const codegenSpec = fs.readFileSync(codegenSpecPath, 'utf8');
      fs.writeFileSync(
        codegenSpecPath,
        codegenSpec.replace('getCurrentState', 'getCurrentStateChanged'),
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).not.toBe(
        androidBaseline,
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).not.toBe(
        iosBaseline,
      );
      fs.writeFileSync(codegenSpecPath, codegenSpec);

      const appBridgePath = path.join(
        fixture.repoRoot,
        'apps/mobile/android/app/src/main/java/so/onekey/app/wallet/storage/OneKeyNativeStorageMigrationModule.java',
      );
      const appBridge = fs.readFileSync(appBridgePath, 'utf8');
      fs.writeFileSync(
        appBridgePath,
        appBridge.replace(
          'readLegacyAsyncStorageValue(String key, Promise promise)',
          'readLegacyAsyncStorageValue(ReadableMap key, Promise promise)',
        ),
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).not.toBe(
        androidBaseline,
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );
      fs.writeFileSync(appBridgePath, appBridge);
      fs.writeFileSync(
        appBridgePath,
        appBridge.replace(
          'readLegacyAsyncStorageValue(String key, Promise promise)',
          'readLegacyAsyncStorageValue(String key, Callback promise)',
        ),
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).not.toBe(
        androidBaseline,
      );
      fs.writeFileSync(appBridgePath, appBridge);

      const iosAppBridgePath = path.join(
        fixture.repoRoot,
        'apps/mobile/ios/OneKeyWallet/OneKeyNativeStorageMigration.m',
      );
      const iosAppBridge = fs.readFileSync(iosAppBridgePath, 'utf8');
      fs.writeFileSync(
        iosAppBridgePath,
        iosAppBridge.replace(
          'readLegacyAsyncStorageValue:(NSString *)key',
          'readLegacyAsyncStorageValue:(NSNumber *)key',
        ),
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).not.toBe(
        iosBaseline,
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).toBe(
        androidBaseline,
      );
      fs.writeFileSync(iosAppBridgePath, iosAppBridge);
      fs.writeFileSync(
        iosAppBridgePath,
        iosAppBridge.replace(
          'resolver:(RCTPromiseResolveBlock)resolve',
          'resolver:(RCTResponseSenderBlock)resolve',
        ),
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).not.toBe(
        iosBaseline,
      );
      fs.writeFileSync(iosAppBridgePath, iosAppBridge);

      fs.writeFileSync(
        appBridgePath,
        appBridge.replace(
          'readLegacyAsyncStorageValue',
          'readLegacyAsyncStorageValueChanged',
        ),
      );
      expect(computeNativeContractKey('android', fixture.repoRoot)).not.toBe(
        androidBaseline,
      );
      expect(computeNativeContractKey('ios', fixture.repoRoot)).toBe(
        iosBaseline,
      );
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('excludes Catalyst-disabled modules while retaining required ABI checks', () => {
    const fixture = createTemporaryRuntimeFixture();
    const previousMode = process.env.ONEKEY_MAC_CATALYST;
    const lockPath = path.join(
      fixture.repoRoot,
      'apps/mobile/ios/Podfile.lock',
    );
    const excluded = [
      '@onekeyfe/react-native-lite-card',
      '@onekeyfe/react-native-sni-connect',
      '@onramper/onramper-react-native',
      '@phantom/react-native-juicebox-sdk',
      '@shopify/react-native-skia',
      '@walletconnect/react-native-compat',
      'jpush-react-native',
    ];
    const androidBaseline = computeNativeContractKey(
      'android',
      fixture.repoRoot,
    );
    const catalystLock = fs
      .readFileSync(lockPath, 'utf8')
      .split('\n')
      .filter(
        (line) =>
          !excluded.some((name) => line.includes(`node_modules/${name}`)),
      )
      .join('\n');
    fs.writeFileSync(lockPath, catalystLock);
    try {
      process.env.ONEKEY_MAC_CATALYST = '1';
      jest.isolateModules(() => {
        const catalystVendor = require('../devVendor');
        const catalystConfig = require('../../react-native.config');
        const { findDisabledLibrariesByPlatform } = require(
          path.join(
            repoRoot,
            'node_modules/react-native/scripts/codegen/generate-artifacts-executor/utils',
          ),
        );
        const disabled = findDisabledLibrariesByPlatform(catalystConfig, 'ios');
        for (const supported of [
          '@onekeyfe/react-native-cloud-kit-module',
          '@onekeyfe/react-native-network-info',
          '@onekeyfe/react-native-qr-scanner',
        ]) {
          expect(disabled).not.toContain(supported);
        }
        const descriptor = catalystVendor.getNativeContractDescriptor(
          'ios',
          fixture.repoRoot,
        );
        const names = descriptor.dependencies.map(({ name }) => name);
        expect(names).toContain('@onekeyfe/react-native-bundle-crypto');
        expect(names).toContain('@onekeyfe/react-native-cloud-kit-module');
        expect(names).toContain('react-native-network-info');
        for (const name of excluded) {
          expect(names).not.toContain(name);
        }
        expect(
          catalystVendor.computeNativeContractKey('android', fixture.repoRoot),
        ).toBe(androidBaseline);
        fs.writeFileSync(
          lockPath,
          catalystLock
            .split('\n')
            .filter(
              (line) =>
                !line.includes(
                  'node_modules/@onekeyfe/react-native-bundle-crypto',
                ),
            )
            .join('\n'),
        );
        expect(() =>
          catalystVendor.getNativeContractDescriptor('ios', fixture.repoRoot),
        ).toThrow(
          'Native ABI dependency is missing from Podfile.lock: @onekeyfe/react-native-bundle-crypto',
        );
      });
    } finally {
      if (previousMode === undefined) {
        delete process.env.ONEKEY_MAC_CATALYST;
      } else {
        process.env.ONEKEY_MAC_CATALYST = previousMode;
      }
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('requires every autolinked native dependency in each ABI descriptor', () => {
    for (const platform of ['android', 'ios']) {
      const configured = [
        ...devVendorConfig.nativeContractDependencies.shared,
        ...devVendorConfig.nativeContractDependencies[platform],
      ].toSorted();
      expect(configured).toEqual(getAutolinkedNativeDependencies(platform));
      expect(
        getNativeContractDescriptor(platform)
          .dependencies.map(({ name }) => name)
          .toSorted(),
      ).toEqual(configured);
    }

    const androidDescriptor = getNativeContractDescriptor('android');
    expect(
      androidDescriptor.dependencies.find(
        ({ name }) => name === '@react-native-async-storage/async-storage',
      ),
    ).toMatchObject({
      codegen: [
        expect.objectContaining({
          name: 'AsyncStorageSpec',
          schemaDigest: expect.stringMatching(/^[0-9a-f]{64}$/u),
        }),
      ],
      name: '@react-native-async-storage/async-storage',
    });
    expect(
      androidDescriptor.dependencies.find(
        ({ name }) => name === 'expo-constants',
      ),
    ).toMatchObject({
      expo: {
        android: {
          modules: ['expo.modules.constants.ConstantsModule'],
          services: ['expo.modules.constants.ConstantsService'],
        },
      },
      name: 'expo-constants',
    });
    for (const dependency of androidDescriptor.dependencies) {
      expect(dependency).not.toHaveProperty('resolution');
      expect(dependency).not.toHaveProperty('version');
    }
    expect(androidDescriptor.hermesBytecodeVersion).toBeGreaterThan(0);
  });

  it('installs ABI inputs before resolving native shell OCI tags', () => {
    const dispatcher = fs.readFileSync(
      path.join(repoRoot, '.github/workflows/dev-artifacts-dispatch.yml'),
      'utf8',
    );
    expect(dispatcher).toContain('schedule:');
    const dispatchInstallIndex = dispatcher.indexOf(
      'uses: ./.github/actions/install-dependencies',
    );
    expect(dispatchInstallIndex).toBeGreaterThan(-1);
    expect(
      dispatcher.indexOf('Resolve exact Android dev shell OCI tag'),
    ).toBeGreaterThan(dispatchInstallIndex);
    expect(
      dispatcher.indexOf('Resolve exact iOS Simulator dev shell OCI tag'),
    ).toBeGreaterThan(dispatchInstallIndex);

    for (const [workflowName, platform] of [
      ['mobile-dev-shell-android.yml', 'android'],
      ['mobile-dev-shell-ios-simulator.yml', 'ios'],
    ]) {
      const workflow = fs.readFileSync(
        path.join(repoRoot, '.github/workflows', workflowName),
        'utf8',
      );
      const installIndex = workflow.indexOf(
        'uses: ./.github/actions/install-dependencies',
      );
      const resolveIndex = workflow.indexOf(
        `run: node .github/scripts/resolve-mobile-dev-shell.js ${platform}`,
      );
      expect(installIndex).toBeGreaterThan(-1);
      expect(resolveIndex).toBeGreaterThan(installIndex);
      expect(workflow).toContain('workflow_call:');
      expect(workflow).toContain("if: inputs.resolved_compatibility == ''");
      expect(workflow).toContain("if: needs.resolve.outputs.exists == 'false'");
    }

    const iosWorkflow = fs.readFileSync(
      path.join(
        repoRoot,
        '.github/workflows/mobile-dev-shell-ios-simulator.yml',
      ),
      'utf8',
    );
    expect(iosWorkflow).toContain('yarn install --immutable --mode=skip-build');
    expect(iosWorkflow).toContain('~/.cocoapods/repos');
    expect(iosWorkflow).toContain('~/Library/Caches/CocoaPods');
    expect(iosWorkflow).not.toContain('repo update');
  });

  it('scopes yarn.lock and patch fingerprints to relevant mobile dependencies', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const { computeNativeShellYarnLockDigest } = require('../devVendor');
      const androidLockBaseline = computeNativeShellYarnLockDigest(
        'android',
        fixture.repoRoot,
      );
      const iosLockBaseline = computeNativeShellYarnLockDigest(
        'ios',
        fixture.repoRoot,
      );
      const metroConfigBaseline = computeConfigInputsDigest(fixture.repoRoot);

      // Updating a non-mobile tool or a historical registry-only package (such
      // as markdown-it) in yarn.lock or root package.json scripts must not
      // invalidate Android, iOS, or Metro caches.
      const yarnLockPath = path.join(fixture.repoRoot, 'yarn.lock');
      const originalYarnLock = fs.readFileSync(yarnLockPath, 'utf8');
      const historicalMarkdownUpdate = originalYarnLock.replace(
        /("markdown-it@npm:[^"]+":[\s\S]*?\n  checksum: )[^\n]+/u,
        `$1${`10/${'e'.repeat(128)}`}`,
      );
      expect(historicalMarkdownUpdate).not.toBe(originalYarnLock);
      const nonMobileUpdate = `${historicalMarkdownUpdate}\n"oxlint@npm:9.9.9":\n  version: 9.9.9\n  resolution: "oxlint@npm:9.9.9"\n  checksum: 10/${'f'.repeat(128)}\n`;
      fs.writeFileSync(yarnLockPath, nonMobileUpdate);

      const rootPackagePath = path.join(fixture.repoRoot, 'package.json');
      const originalRootPackage = fs.readFileSync(rootPackagePath, 'utf8');
      const editedRootPackage = JSON.parse(originalRootPackage);
      editedRootPackage.scripts = {
        ...editedRootPackage.scripts,
        'unrelated:script': 'echo ok',
      };
      editedRootPackage.devDependencies = {
        ...editedRootPackage.devDependencies,
        oxlint: '9.9.9',
      };
      fs.writeFileSync(rootPackagePath, JSON.stringify(editedRootPackage));

      expect(
        computeNativeShellYarnLockDigest('android', fixture.repoRoot),
      ).toBe(androidLockBaseline);
      expect(computeNativeShellYarnLockDigest('ios', fixture.repoRoot)).toBe(
        iosLockBaseline,
      );
      expect(computeConfigInputsDigest(fixture.repoRoot)).toBe(
        metroConfigBaseline,
      );

      // Mobile dev-runtime dependencies and hoisted polyfills stay inside the
      // Metro closure even without seeding from historical registry entries.
      const { getMetroLockfileClosure } = require('../devVendor');
      const metroClosure = getMetroLockfileClosure(fixture.repoRoot);
      expect(metroClosure.names.has('markdown-it')).toBe(false);
      expect(metroClosure.names.has('@lavamoat/react-native-lockdown')).toBe(
        true,
      );
      expect(metroClosure.names.has('@rozenite/network-activity-plugin')).toBe(
        true,
      );
      expect(metroClosure.names.has('array.prototype.flatmap')).toBe(true);
      expect(metroClosure.names.has('array.prototype.tosorted')).toBe(true);

      // Adding a desktop-only patch must not invalidate the Metro dev vendor cache.
      const desktopPatchPath = path.join(
        fixture.repoRoot,
        'patches/app-builder-lib+99.0.0.patch',
      );
      fs.writeFileSync(
        desktopPatchPath,
        'diff --git a/node_modules/app-builder-lib/out/snap.js b/node_modules/app-builder-lib/out/snap.js\n',
      );
      expect(computeConfigInputsDigest(fixture.repoRoot)).toBe(
        metroConfigBaseline,
      );

      // Adding a mobile package patch must invalidate the Metro dev vendor cache.
      const mobilePatchPath = path.join(
        fixture.repoRoot,
        'patches/react-native+0.88.0+999.patch',
      );
      fs.writeFileSync(
        mobilePatchPath,
        'diff --git a/node_modules/react-native/index.js b/node_modules/react-native/index.js\n',
      );
      expect(computeConfigInputsDigest(fixture.repoRoot)).not.toBe(
        metroConfigBaseline,
      );
      fs.unlinkSync(mobilePatchPath);
      expect(computeConfigInputsDigest(fixture.repoRoot)).toBe(
        metroConfigBaseline,
      );

      // Changing a native dependency in yarn.lock must invalidate both native
      // shells and Metro.
      const nativeUpdate = originalYarnLock.replace(
        /("react-native@npm:0\.88\.0":[\s\S]*?\n  checksum: )[^\n]+/u,
        `$1${`10/${'b'.repeat(128)}`}`,
      );
      expect(nativeUpdate).not.toBe(originalYarnLock);
      fs.writeFileSync(yarnLockPath, nativeUpdate);
      expect(
        computeNativeShellYarnLockDigest('android', fixture.repoRoot),
      ).not.toBe(androidLockBaseline);
      expect(
        computeNativeShellYarnLockDigest('ios', fixture.repoRoot),
      ).not.toBe(iosLockBaseline);
      expect(computeConfigInputsDigest(fixture.repoRoot)).not.toBe(
        metroConfigBaseline,
      );
    } finally {
      fs.rmSync(fixture.repoRoot, { recursive: true, force: true });
    }
  });

  it('isolates release compatibility from workspace-only registry growth', () => {
    const registry = loadRegistry();
    const workspaceOnlyChange = {
      ...registry,
      modules: {
        ...registry.modules,
        'packages/example/new.ts': 8000,
      },
    };
    const vendorChange = {
      ...registry,
      modules: {
        ...registry.modules,
        'node_modules/example/index.js': 50_000,
      },
    };

    expect(computeRegistryInputsDigest(workspaceOnlyChange)).toBe(
      computeRegistryInputsDigest(registry),
    );
    expect(computeRegistryInputsDigest(vendorChange)).not.toBe(
      computeRegistryInputsDigest(registry),
    );
  });

  it('invalidates release compatibility when the transport changes', () => {
    const fixture = createTemporaryRuntimeFixture();
    try {
      const baseline = computeReleaseCompatibilityKey(fixture.repoRoot);
      fs.appendFileSync(
        path.join(fixture.repoRoot, devVendorConfig.releaseFingerprintFiles[0]),
        '\n// changed release transport\n',
      );
      expect(computeReleaseCompatibilityKey(fixture.repoRoot)).not.toBe(
        baseline,
      );
    } finally {
      fs.rmSync(fixture.repoRoot, { force: true, recursive: true });
    }
  });

  it('uses code-point ordering for manifest module paths', () => {
    expect(() =>
      assertSortedUniqueModules([
        { id: 1, path: 'node_modules/Z.js' },
        { id: 2, path: 'node_modules/a.js' },
      ]),
    ).not.toThrow();
    expect(() =>
      assertSortedUniqueModules([
        { id: 2, path: 'node_modules/a.js' },
        { id: 1, path: 'node_modules/Z.js' },
      ]),
    ).toThrow('Manifest modules must be sorted by path');
  });

  it('verifies source and bytecode from an explicit artifact directory', () => {
    const artifactDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-dev-vendor-manifest-'),
    );
    const source = Buffer.from('common source');
    const bytecode = Buffer.from('common bytecode');
    const modulePath = 'apps/mobile/index.ts';
    const moduleId = loadRegistry().modules[modulePath];
    const modules = [{ id: moduleId, path: modulePath }];
    const prependModules = [
      { id: loadRegistry().modules.__prelude__, path: '__prelude__' },
    ];
    fs.writeFileSync(path.join(artifactDirectory, 'common.js'), source);
    fs.writeFileSync(path.join(artifactDirectory, 'common.hbc'), bytecode);
    fs.mkdirSync(path.join(artifactDirectory, 'stubs'));
    const stubPath = path.join(artifactDirectory, 'stubs', `${moduleId}.js`);
    fs.writeFileSync(stubPath, '');
    const fingerprintFields = {
      schemaVersion: devVendorConfig.SCHEMA_VERSION,
      strategyVersion: devVendorConfig.STRATEGY_VERSION,
      platform: 'ios',
      registryEpoch: loadRegistry().registryEpoch,
      configInputsDigest: computeConfigInputsDigest(),
      modulesDigest: computeModulesDigest(modules),
      nativeContractKey: computeNativeContractKey('ios'),
      modules,
      prependModules,
    };
    const manifest = {
      ...fingerprintFields,
      fingerprint: computeFingerprint(fingerprintFields),
      common: {
        source: {
          file: 'common.js',
          bytes: source.length,
          sha256: sha256(source),
        },
        bytecode: {
          file: 'common.hbc',
          bytes: bytecode.length,
          sha256: sha256(bytecode),
        },
      },
    };

    try {
      expect(
        verifyManifest({
          artifactDirectory,
          manifest,
          platform: 'ios',
          projectRoot: '/unused',
        }),
      ).toBe(manifest);
      expect(() =>
        verifyManifest({
          artifactDirectory,
          manifest: {
            ...manifest,
            prependModules: [{ id: 1, path: '__prelude__' }],
          },
          platform: 'ios',
          projectRoot: '/unused',
        }),
      ).toThrow('Stable module ID mismatch for __prelude__');
      fs.rmSync(stubPath);
      expect(() =>
        verifyManifest({
          artifactDirectory,
          manifest,
          platform: 'ios',
          projectRoot: '/unused',
        }),
      ).toThrow(`External stub is missing for module ${moduleId}`);
    } finally {
      fs.rmSync(artifactDirectory, { force: true, recursive: true });
    }
  });

  it('uses external stubs when serializer sourceUrl lacks resolver options', () => {
    const projectRoot = path.resolve('/tmp/onekey/apps/mobile');
    const entryPoint = path.join(projectRoot, 'background.ts');
    const graph = {
      dependencies: new Map([
        [
          path.join(projectRoot, 'out-dir-bundle/dev-vendor/ios/stubs/4319.js'),
          {},
        ],
        [entryPoint, {}],
      ]),
      transformOptions: { platform: 'ios' },
    };
    const fullBundleOptions = {
      dev: true,
      modulesOnly: false,
      sourceUrl: 'http://localhost:8081/background.bundle?platform=ios',
    };
    const devVendorGraph = inspectDevVendorGraph({
      entryPoint,
      graph,
      projectRoot,
    });

    expect(isDevVendorRequest(fullBundleOptions)).toBe(false);
    expect(devVendorGraph).toEqual({
      platform: 'ios',
      runtimeTarget: 'background',
      stubCount: 1,
    });
    expect(shouldPrependCommon(fullBundleOptions, devVendorGraph)).toBe(true);
    expect(
      composeDevVendorBundle({
        bundleOptions: fullBundleOptions,
        commonSourceCode: 'common',
        devVendorGraph,
        serializedDelta: 'delta',
      }),
    ).toBe('common\ndelta');
    expect(
      composeDevVendorBundle({
        bundleOptions: { ...fullBundleOptions, modulesOnly: true },
        commonSourceCode: 'common',
        devVendorGraph,
        serializedDelta: { code: 'delta', map: 'delta-map' },
      }),
    ).toEqual({ code: 'delta', map: 'delta-map' });
    expect(
      shouldPrependCommon(
        { ...fullBundleOptions, modulesOnly: true },
        devVendorGraph,
      ),
    ).toBe(false);
  });

  it('keeps rewritten URL detection as diagnostics only', () => {
    const fullBundleOptions = {
      dev: true,
      modulesOnly: false,
      sourceUrl:
        'http://localhost:8081/index.bundle?platform=ios&resolver.devVendor=true',
    };

    expect(isDevVendorRequest(fullBundleOptions)).toBe(true);
    expect(
      isDevVendorRequest({
        ...fullBundleOptions,
        sourceUrl: 'http://localhost:8081/index.bundle?platform=ios',
      }),
    ).toBe(false);
  });

  it('strictly validates native fingerprint and runtime requests', () => {
    const manifest = { fingerprint: 'fingerprint-ios' };
    const sessionId = 'wk-111111111111-dev-222222222222-3333333333333333';
    const env = { ONEKEY_DEV_SESSION_ID: sessionId };

    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-ios',
          devSessionId: sessionId,
          runtimeTarget: 'main',
        },
        env,
        manifest,
        platform: 'ios',
      }),
    ).not.toThrow();
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'stale',
          devSessionId: sessionId,
          runtimeTarget: 'main',
        },
        env,
        manifest,
        platform: 'ios',
      }),
    ).toThrow('cache fingerprint mismatch');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-ios',
          devSessionId: sessionId,
          runtimeTarget: 'worker',
        },
        env,
        manifest,
        platform: 'ios',
      }),
    ).toThrow('invalid runtime target');

    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-ios',
          devSessionId: sessionId.replace('3333', '4444'),
          runtimeTarget: 'main',
        },
        env,
        manifest,
        platform: 'ios',
      }),
    ).toThrow('does not match this Metro server');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-ios',
          devSessionId: 'invalid',
          runtimeTarget: 'main',
        },
        env,
        manifest,
        platform: 'ios',
      }),
    ).toThrow('invalid dev session ID');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-ios',
          devSessionId: sessionId,
          runtimeTarget: 'main',
        },
        env: {},
        manifest,
        platform: 'ios',
      }),
    ).toThrow('no valid ONEKEY_DEV_SESSION_ID');
  });

  it('serves embedded native requests only from a session-less Metro server', () => {
    const manifest = { fingerprint: 'fingerprint-ios' };
    const sessionId = 'wk-111111111111-dev-222222222222-3333333333333333';
    const embeddedRequest = {
      devVendor: 'true',
      devVendorNative: 'true',
      devVendorEmbedded: 'true',
      devVendorFingerprint: 'fingerprint-ios',
      runtimeTarget: 'background',
    };

    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: embeddedRequest,
        env: {},
        manifest,
        platform: 'ios',
      }),
    ).not.toThrow();
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          ...embeddedRequest,
          devVendorFingerprint: 'stale',
        },
        env: {},
        manifest,
        platform: 'ios',
      }),
    ).toThrow('cache fingerprint mismatch');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: { ...embeddedRequest, runtimeTarget: 'worker' },
        env: {},
        manifest,
        platform: 'ios',
      }),
    ).toThrow('invalid runtime target');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: { ...embeddedRequest, devSessionId: sessionId },
        env: {},
        manifest,
        platform: 'ios',
      }),
    ).toThrow('must not carry a dev session ID');
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: embeddedRequest,
        env: { ONEKEY_DEV_SESSION_ID: sessionId },
        manifest,
        platform: 'ios',
      }),
    ).toThrow('reached a DevSession Metro server');
  });

  it('keeps non-native dev-vendor requests backward compatible', () => {
    expect(() =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: { devVendor: 'true' },
        manifest: { fingerprint: 'fingerprint-ios' },
        platform: 'ios',
      }),
    ).not.toThrow();
  });

  it('registers independent native HMR clients against live Metro graphs', async () => {
    const fingerprint = 'a'.repeat(64);
    const sessionId = 'wk-111111111111-dev-222222222222-3333333333333333';
    const query = new URLSearchParams({
      app: 'so.onekey.app.wallet',
      dev: 'true',
      excludeSource: 'true',
      lazy: 'false',
      minify: 'false',
      modulesOnly: 'true',
      platform: 'ios',
      'resolver.devVendor': 'true',
      'resolver.devVendorFingerprint': fingerprint,
      'resolver.devVendorNative': 'true',
      'resolver.devSessionId': sessionId,
      'resolver.runtimeTarget': 'main',
      runModule: 'true',
      sourcePaths: 'url-server',
      unstable_transformProfile: 'hermes-stable',
    }).toString();
    const liveUrl = `http://localhost:8081/.expo/.virtual-metro-entry.bundle?${query}`;
    const fallbackHmrUrl =
      `http://localhost:8081/hot?bundleEntry=.expo/.virtual-metro-entry.bundle` +
      `&${query}&platform=ios`;
    const metroConfigExport = require('../../metro.config');
    const metroConfig =
      typeof metroConfigExport === 'function'
        ? await metroConfigExport()
        : metroConfigExport;
    const rewrittenLiveUrl = metroConfig.server.rewriteRequestUrl(liveUrl);
    const rewrittenFallbackUrl =
      metroConfig.server.rewriteRequestUrl(fallbackHmrUrl);
    const liveOptions = splitBundleOptions(
      parseBundleOptions(rewrittenLiveUrl, new Set(['android', 'ios'])),
    );
    const canonicalHmrUrl = new URL(liveUrl);
    canonicalHmrUrl.pathname = '/apps/mobile/index.bundle';
    canonicalHmrUrl.searchParams.set('transform.routerRoot', 'app');
    canonicalHmrUrl.searchParams.set('transform.engine', 'hermes');
    canonicalHmrUrl.searchParams.set('transform.bytecode', '1');
    const canonicalHmrOptions = splitBundleOptions(
      parseBundleOptions(
        canonicalHmrUrl.toString(),
        new Set(['android', 'ios']),
      ),
    );
    const backgroundHmrUrl = new URL(liveUrl);
    backgroundHmrUrl.pathname = '/background.bundle';
    backgroundHmrUrl.searchParams.set('resolver.runtimeTarget', 'background');
    backgroundHmrUrl.searchParams.set(
      'resolver.devVendorBackgroundHMR',
      'true',
    );
    const backgroundHmrOptions = splitBundleOptions(
      parseBundleOptions(
        backgroundHmrUrl.toString(),
        new Set(['android', 'ios']),
      ),
    );
    const backgroundHmrRegistrationUrl = new URL(backgroundHmrUrl);
    backgroundHmrRegistrationUrl.pathname = '/apps/mobile/background.bundle';
    const backgroundHmrRegistrationOptions = splitBundleOptions(
      parseBundleOptions(
        backgroundHmrRegistrationUrl.toString(),
        new Set(['android', 'ios']),
      ),
    );
    const backgroundHmrDeltaUrl = new URL(backgroundHmrRegistrationUrl);
    backgroundHmrDeltaUrl.searchParams.set('shallow', 'true');
    const backgroundHmrDeltaOptions = splitBundleOptions(
      parseBundleOptions(
        backgroundHmrDeltaUrl.toString(),
        new Set(['android', 'ios']),
      ),
    );
    const backgroundWithoutHmrUrl = new URL(backgroundHmrUrl);
    backgroundWithoutHmrUrl.searchParams.delete(
      'resolver.devVendorBackgroundHMR',
    );
    const backgroundWithoutHmrOptions = splitBundleOptions(
      parseBundleOptions(
        backgroundWithoutHmrUrl.toString(),
        new Set(['android', 'ios']),
      ),
    );

    expect(fs.existsSync(path.join(repoRoot, 'apps/mobile/index.ts'))).toBe(
      true,
    );
    expect(rewrittenLiveUrl).toContain('/apps/mobile/index.bundle?');
    expect(rewrittenLiveUrl).toContain('transform.routerRoot=app');
    expect(rewrittenLiveUrl).toContain('transform.engine=hermes');
    expect(rewrittenFallbackUrl).toContain(
      'bundleEntry=.expo/.virtual-metro-entry.bundle',
    );
    expect(rewrittenFallbackUrl).not.toContain('transform.routerRoot=app');
    expect(liveOptions.entryFile).toBe('./apps/mobile/index');
    expect(liveOptions.transformOptions.customTransformOptions).toEqual({
      bytecode: '1',
      engine: 'hermes',
      routerRoot: 'app',
    });
    expect(canonicalHmrOptions).toEqual(liveOptions);
    expect(backgroundHmrOptions.entryFile).toBe('./background');
    expect(backgroundHmrRegistrationOptions.entryFile).toBe(
      './apps/mobile/background',
    );
    expect(backgroundHmrRegistrationOptions.resolverOptions).toEqual(
      backgroundHmrOptions.resolverOptions,
    );
    expect(backgroundHmrDeltaOptions.entryFile).toBe(
      './apps/mobile/background',
    );
    expect(backgroundHmrDeltaOptions.graphOptions.shallow).toBe(true);
    expect(
      shouldRetainModulesOnlyGraphForHmr(liveOptions.resolverOptions),
    ).toBe(true);
    expect(
      shouldRetainModulesOnlyGraphForHmr(
        backgroundWithoutHmrOptions.resolverOptions,
      ),
    ).toBe(false);
    expect(
      shouldRetainModulesOnlyGraphForHmr(backgroundHmrOptions.resolverOptions),
    ).toBe(true);
    expect(
      shouldRetainModulesOnlyGraphForHmr({
        customResolverOptions: {
          devVendorBackgroundHMR: 'true',
          runtimeTarget: 'background',
        },
      }),
    ).toBe(false);
  });

  it('reports a rejected HMR registration to its client instead of stopping Metro', async () => {
    const HmrServer = require(path.join(metroRoot, 'HmrServer')).default;
    const sessionId = 'wk-111111111111-dev-222222222222-3333333333333333';
    // A device that another DevSession left pointed at this port registers its
    // entry point here, and the session contract rejects it.
    const rejectForeignSession = () =>
      assertNativeDevVendorResolverContract({
        customResolverOptions: {
          devVendor: 'true',
          devVendorNative: 'true',
          devVendorFingerprint: 'fingerprint-android',
          devSessionId: sessionId.replace('3333', '4444'),
          runtimeTarget: 'main',
        },
        env: { ONEKEY_DEV_SESSION_ID: sessionId },
        manifest: { fingerprint: 'fingerprint-android' },
        platform: 'android',
      });
    const hmrServer = new HmrServer({}, jest.fn(), {
      resolver: { platforms: ['android', 'ios'] },
      server: { rewriteRequestUrl: rejectForeignSession },
    });
    const sendFn = jest.fn();
    const client = await hmrServer.onClientConnect('/hot', sendFn);

    await expect(
      hmrServer.onClientMessage(
        client,
        JSON.stringify({
          type: 'register-entrypoints',
          entryPoints: ['http://10.0.2.2:8083/index.bundle?platform=android'],
        }),
        sendFn,
      ),
    ).resolves.toBeDefined();
    expect(sendFn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sendFn.mock.calls[0][0])).toMatchObject({
      type: 'error',
      body: {
        message: expect.stringContaining('does not match this Metro server'),
      },
    });
  });

  it('refreshes the cached dev server from native runtime delta URLs', () => {
    const { getDevServer, runtimeGlobal } = loadGetDevServer(
      'file:///tmp/onekey-dev-vendor-common.hbc',
    );
    expect(getDevServer()).toEqual({
      bundleLoadedFromServer: false,
      fullBundleUrl: null,
      url: 'http://localhost:8081/',
    });

    const firstMainURL =
      'http://localhost:8081/.expo/.virtual-metro-entry.bundle' +
      '?resolver.devVendorNative=true&resolver.runtimeTarget=main';
    runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ = firstMainURL;
    expect(getDevServer()).toEqual({
      bundleLoadedFromServer: true,
      fullBundleUrl: firstMainURL,
      url: 'http://localhost:8081/',
    });

    const reloadedMainURL = firstMainURL.replace('localhost', '127.0.0.1');
    runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ = reloadedMainURL;
    expect(getDevServer()).toEqual({
      bundleLoadedFromServer: true,
      fullBundleUrl: reloadedMainURL,
      url: 'http://127.0.0.1:8081/',
    });

    const backgroundRuntime = loadGetDevServer(
      'file:///tmp/onekey-dev-vendor-common.hbc',
    );
    const backgroundURL = firstMainURL.replace(
      'runtimeTarget=main',
      'runtimeTarget=background',
    );
    backgroundRuntime.runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ =
      backgroundURL;
    expect(backgroundRuntime.getDevServer()).toEqual({
      bundleLoadedFromServer: true,
      fullBundleUrl: backgroundURL,
      url: 'http://localhost:8081/',
    });

    const invalidRuntime = loadGetDevServer(
      'file:///tmp/onekey-dev-vendor-common.hbc',
    );
    invalidRuntime.runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ =
      firstMainURL.replace('runtimeTarget=main', 'runtimeTarget=worker');
    expect(invalidRuntime.getDevServer().bundleLoadedFromServer).toBe(false);
  });

  it('replaces both iOS segment trees on repeated union builds', () => {
    const { script, shellPath } = loadIOSMainBundlePhase();
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey union copy '),
    );
    const projectRoot = path.join(directory, 'mobile');
    const unionOutput = path.join(projectRoot, 'out-dir-bundle/ios/dist');
    const buildDirectory = path.join(directory, 'build');
    const app = path.join(buildDirectory, 'OneKey.app');
    const nodeBinary = path.join(directory, 'Node Fixture');
    try {
      fs.mkdirSync(path.join(projectRoot, 'ios'), { recursive: true });
      fs.mkdirSync(unionOutput, { recursive: true });
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(nodeBinary, '#!/bin/sh\nexit 0\n', { mode: 0o700 });
      for (const name of [
        'common.bundle',
        'main.jsbundle.hbc',
        'background.bundle',
      ])
        fs.writeFileSync(path.join(unionOutput, name), `fixture:${name}`);
      fs.writeFileSync(path.join(app, 'unrelated-resource'), 'preserved');
      const run = () =>
        spawnSync(shellPath, ['-c', script], {
          encoding: 'utf8',
          env: {
            ...process.env,
            BUNDLE_COMMAND: 'export:embed',
            CLI_PATH: '/unused-fixture-cli',
            CONFIGURATION: 'Release',
            CONFIGURATION_BUILD_DIR: buildDirectory,
            ENTRY_FILE: 'index.js',
            NODE_BINARY: nodeBinary,
            PODS_ROOT: path.join(projectRoot, 'ios/Pods'),
            PROJECT_DIR: path.join(projectRoot, 'ios'),
            SKIP_BUNDLING: '0',
            UNION_BUILD: 'true',
            UNLOCALIZED_RESOURCES_FOLDER_PATH: 'OneKey.app',
          },
        });
      for (const revision of ['first', 'second']) {
        for (const name of ['segments', 'segments-background']) {
          const source = path.join(unionOutput, name);
          fs.rmSync(source, { recursive: true, force: true });
          fs.mkdirSync(source);
          fs.writeFileSync(path.join(source, `${revision}.seg.hbc`), revision);
        }
        const result = run();
        expect({ status: result.status, stderr: result.stderr }).toEqual({
          status: 0,
          stderr: '',
        });
        for (const name of ['segments', 'segments-background']) {
          expect(fs.readdirSync(path.join(app, name))).toEqual([
            `${revision}.seg.hbc`,
          ]);
          expect(
            fs.readFileSync(
              path.join(app, name, `${revision}.seg.hbc`),
              'utf8',
            ),
          ).toBe(revision);
        }
      }
      for (const name of ['segments', 'segments-background'])
        fs.rmSync(path.join(unionOutput, name), { recursive: true });
      const result = run();
      expect({ status: result.status, stderr: result.stderr }).toEqual({
        status: 0,
        stderr: '',
      });
      for (const name of ['segments', 'segments-background'])
        expect(fs.existsSync(path.join(app, name))).toBe(false);
      expect(
        fs.readFileSync(path.join(app, 'unrelated-resource'), 'utf8'),
      ).toBe('preserved');
      expect(fs.readFileSync(path.join(app, 'main.jsbundle'), 'utf8')).toBe(
        'fixture:main.jsbundle.hbc',
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('quotes iOS bundle phase tool paths containing spaces', () => {
    const { script, shellPath } = loadIOSMainBundlePhase();
    const temporaryDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey dev vendor xcode '),
    );
    const nodeBinary = path.join(temporaryDirectory, 'Node Binary');
    const sentryScript = path.join(temporaryDirectory, 'Sentry Script.sh');
    const reactNativeScript = path.join(
      temporaryDirectory,
      'React Native Script.sh',
    );
    const captureFile = path.join(temporaryDirectory, 'Captured Argument.txt');

    try {
      fs.writeFileSync(
        nodeBinary,
        '#!/bin/sh\n' +
          'case "$*" in\n' +
          '  *sentry*) printf "%s\\n" "$MOCK_SENTRY_SCRIPT" ;;\n' +
          '  *) printf "%s\\n" "$MOCK_REACT_NATIVE_SCRIPT" ;;\n' +
          'esac\n',
      );
      fs.chmodSync(nodeBinary, 0o755);
      fs.writeFileSync(
        sentryScript,
        '#!/bin/sh\nprintf "sentry:%s\\n" "$1" > "$MOCK_CAPTURE_FILE"\n',
      );
      fs.writeFileSync(
        reactNativeScript,
        '#!/bin/sh\nprintf "react-native\\n" > "$MOCK_CAPTURE_FILE"\n',
      );

      const runInvocation = (sentryDisabled) =>
        spawnSync(shellPath, ['-c', script], {
          encoding: 'utf8',
          env: {
            ...process.env,
            BUNDLE_COMMAND: 'export:embed',
            CLI_PATH: '/tmp/mock-expo-cli',
            CONFIGURATION: 'Release',
            ENTRY_FILE: 'index.js',
            MOCK_CAPTURE_FILE: captureFile,
            MOCK_REACT_NATIVE_SCRIPT: reactNativeScript,
            MOCK_SENTRY_SCRIPT: sentryScript,
            NODE_BINARY: nodeBinary,
            PODS_ROOT: path.join(temporaryDirectory, 'Pods'),
            PROJECT_DIR: path.join(repoRoot, 'apps/mobile/ios'),
            SENTRY_DISABLE_AUTO_UPLOAD: sentryDisabled ? 'true' : 'false',
          },
        });

      const disabledResult = runInvocation(true);
      expect(disabledResult.status).toBe(0);
      expect(disabledResult.stderr).toBe('');
      expect(fs.readFileSync(captureFile, 'utf8').trim()).toBe('react-native');

      const enabledResult = runInvocation(false);
      expect(enabledResult.status).toBe(0);
      expect(enabledResult.stderr).toBe('');
      expect(fs.readFileSync(captureFile, 'utf8').trim()).toBe(
        `sentry:${reactNativeScript}`,
      );
    } finally {
      fs.rmSync(temporaryDirectory, { force: true, recursive: true });
    }
  });

  it('resolves background assets from Metro after local common startup', () => {
    const { resolveAssetSource, runtimeGlobal } = loadResolveAssetSource(
      'onekey-dev-vendor-assert-background.js',
    );
    expect(resolveAssetSource(1)).toEqual({
      scriptBundleURL: 'file://',
      serverURL: null,
    });

    const backgroundURL =
      'http://localhost:8081/background.bundle' +
      '?resolver.devVendorNative=true&resolver.runtimeTarget=background';
    runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ = backgroundURL;
    expect(resolveAssetSource(1)).toEqual({
      scriptBundleURL: 'file://',
      serverURL: 'http://localhost:8081/',
    });

    const reloadedURL = backgroundURL.replace('localhost', '127.0.0.1');
    runtimeGlobal.__ONEKEY_DEV_VENDOR_FULL_BUNDLE_URL__ = reloadedURL;
    expect(resolveAssetSource(1)).toEqual({
      scriptBundleURL: 'file://',
      serverURL: 'http://127.0.0.1:8081/',
    });
  });

  it('rejects native requests when the Metro experiment is disabled', () => {
    expect(() =>
      assertNativeDevVendorServerEnabled({ devVendorNative: 'true' }, false),
    ).toThrow('without ONEKEY_DEV_VENDOR=true');
    expect(() =>
      assertNativeDevVendorServerEnabled({ devVendor: 'true' }, false),
    ).not.toThrow();
  });
});
