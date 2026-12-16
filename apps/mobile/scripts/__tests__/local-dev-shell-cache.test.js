const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const devVendorConfig = require('../../dev-vendor.config');
const { getShellInputPaths } = require('../../plugins/devVendor');
const {
  cacheLocalShellBuild,
  getBuildDigest,
  getIosSigningCacheOptions,
  readLocalShellCache,
} = require('../local-dev-shell-cache');
const { getShellCompatibility } = require('../native-dev-shell');

describe('local shell artifact cache', () => {
  let directory;
  let options;
  beforeEach(() => {
    directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-local-shell-cache-'),
    );
    options = {
      artifactPath: path.join(directory, 'built.zip'),
      cacheRoot: path.join(directory, 'cache'),
      compatibility: {
        artifactFile: 'OneKeyWallet-DevShell-ios-simulator-arm64.zip',
        platform: 'ios',
        shellInputKey: 'a'.repeat(64),
      },
    };
    fs.writeFileSync(options.artifactPath, 'complete shell archive');
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function writeShellInputFixture(...platforms) {
    expect(spawnSync('git', ['init', '-q', directory]).status).toBe(0);
    const files = new Set([
      'apps/mobile/scripts/mobile-dev-shell-resource.js',
      ...devVendorConfig.shellInputFiles.shared,
      ...platforms.flatMap(
        (platform) => devVendorConfig.shellInputFiles[platform],
      ),
    ]);
    for (const relativePath of files) {
      const file = path.join(directory, relativePath);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (relativePath === 'apps/mobile/package.json') {
        fs.writeFileSync(
          file,
          JSON.stringify({
            name: '@onekeyhq/mobile',
            dependencies: { 'react-native': '0.88.0' },
          }),
        );
      } else {
        fs.writeFileSync(file, 'native build input');
      }
    }
    jest.replaceProperty(devVendorConfig, 'nativeContractDependencies', {
      shared: ['react-native'],
      android: [],
      ios: [],
    });
    jest.replaceProperty(devVendorConfig, 'nativeShellLockfileBuildSeeds', []);
    fs.writeFileSync(
      path.join(directory, 'package.json'),
      JSON.stringify({ name: 'repo' }),
    );
    fs.writeFileSync(
      path.join(directory, 'yarn.lock'),
      [
        '"repo@workspace:.":',
        '  resolution: "repo@workspace:."',
        '"@onekeyhq/mobile@workspace:apps/mobile":',
        '  resolution: "@onekeyhq/mobile@workspace:apps/mobile"',
        '  dependencies:',
        '    react-native: "npm:0.88.0"',
        '"react-native@npm:0.88.0":',
        '  version: 0.88.0',
        '  resolution: "react-native@npm:0.88.0"',
        '  checksum: 10/deadbeef',
        '',
      ].join('\n'),
    );
  }

  it('keeps a complete validated package independent of the build output', async () => {
    await cacheLocalShellBuild(options);
    fs.rmSync(options.artifactPath);
    const cached = await readLocalShellCache(options);
    expect(cached.source).toBe('local-cache');
    expect(fs.readFileSync(cached.artifactPath, 'utf8')).toBe(
      'complete shell archive',
    );
    expect(await readLocalShellCache(options)).toEqual(cached);
  });

  it('changes the exact remote key for native implementation edits even when the ABI is unchanged', () => {
    writeShellInputFixture('ios');
    const inputs = {
      nativeContractKey: 'a'.repeat(64),
      platform: 'ios',
      repoRoot: directory,
    };
    const before = getShellCompatibility(inputs);
    fs.writeFileSync(
      path.join(directory, 'apps/mobile/ios/AppDelegate.swift'),
      'changed native implementation',
    );
    const after = getShellCompatibility(inputs);
    expect(after.nativeContractKey).toBe(before.nativeContractKey);
    expect(after.shellInputKey).not.toBe(before.shellInputKey);
    expect(after.requireExactInput).toBe(true);
    const jsPath = path.join(directory, 'apps/mobile/index.js');
    fs.writeFileSync(jsPath, 'changed application JavaScript');
    expect(getShellCompatibility(inputs).shellInputKey).toBe(
      after.shellInputKey,
    );
  });

  it.each([
    ['apps/mobile/scripts/build-ios-dev-shell.js', false],
    ['apps/mobile/scripts/install-ios-dev-shell-pods.js', false],
    ['apps/mobile/scripts/repair-ios-trunk-spec.py', false],
    ['apps/mobile/scripts/build-mobile-dev-shell.js', true],
    ['apps/mobile/scripts/mobile-dev-shell-build-utils.js', true],
  ])(
    'scopes exact input keys after editing %s',
    (relativePath, affectsAndroid) => {
      writeShellInputFixture('ios', 'android');
      const inputs = { nativeContractKey: 'a'.repeat(64), repoRoot: directory };
      const snapshot = (platform) => ({
        digest: getBuildDigest(platform, { repoRoot: directory }),
        ...getShellCompatibility({ ...inputs, platform }),
      });
      const ios = snapshot('ios');
      const android = snapshot('android');
      fs.appendFileSync(
        path.join(directory, relativePath),
        '\nchanged build input',
      );
      const iosAfter = snapshot('ios');
      const androidAfter = snapshot('android');
      expect(iosAfter.nativeContractKey).toBe(ios.nativeContractKey);
      expect(iosAfter.digest).not.toBe(ios.digest);
      expect(iosAfter.exactTag).not.toBe(ios.exactTag);
      if (affectsAndroid) {
        expect(androidAfter.nativeContractKey).toBe(android.nativeContractKey);
        expect(androidAfter.digest).not.toBe(android.digest);
        expect(androidAfter.exactTag).not.toBe(android.exactTag);
      } else {
        expect(androidAfter).toEqual(android);
      }
    },
  );

  it('keeps the Android receipt valid after iOS builder changes and invalidates both after shared changes', async () => {
    const android = {
      ...options,
      compatibility: {
        ...options.compatibility,
        platform: 'android',
        artifactFile: 'OneKeyWallet-DevShell-android-arm64-v8a.apk',
      },
    };
    await cacheLocalShellBuild(options);
    await cacheLocalShellBuild(android);
    const cachedAndroid = await readLocalShellCache(android);
    expect(cachedAndroid?.source).toBe('local-cache');
    expect((await readLocalShellCache(options))?.source).toBe('local-cache');

    const scripts = path.resolve(__dirname, '..');
    const changed = new Set([path.join(scripts, 'build-ios-dev-shell.js')]);
    const readFileSync = fs.readFileSync;
    jest
      .spyOn(fs, 'readFileSync')
      .mockImplementation((file, ...args) =>
        changed.has(file)
          ? Buffer.from('changed build input')
          : readFileSync(file, ...args),
      );
    expect(await readLocalShellCache(options)).toBeUndefined();
    expect(await readLocalShellCache(android)).toEqual(cachedAndroid);
    changed.clear();
    changed.add(path.join(scripts, 'mobile-dev-shell-build-utils.js'));
    expect(await readLocalShellCache(options)).toBeUndefined();
    expect(await readLocalShellCache(android)).toBeUndefined();
  });

  it.each([
    'LiveActivity.swift',
    'LiveActivityAttributes.swift',
    'Info.plist',
    'LiveActivity.entitlements',
  ])('changes the iOS shell key after editing LiveActivity/%s', (name) => {
    writeShellInputFixture('ios');
    const file = path.join(directory, 'apps/mobile/ios/LiveActivity', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'original widget input');
    const inputs = {
      nativeContractKey: 'a'.repeat(64),
      platform: 'ios',
      repoRoot: directory,
    };
    const before = getShellCompatibility(inputs);
    fs.appendFileSync(file, '\nchanged widget input');
    const after = getShellCompatibility(inputs);
    expect(after.nativeContractKey).toBe(before.nativeContractKey);
    expect(after.shellInputKey).not.toBe(before.shellInputKey);
  });

  it.each([
    'apps/mobile/ios/OneKeyMarketWidget/OneKeyMarketWidget.swift',
    'apps/mobile/ios/OneKeyMarketWidget/MarketWidgetProvider.swift',
    'apps/mobile/ios/SharedMarketWidget/MarketWidgetData.swift',
    'apps/mobile/ios/SharedMarketWidget/MarketWidgetService.swift',
    'apps/mobile/ios/OneKeyAppClip/AppClipRootView.swift',
    'apps/mobile/ios/SharedAppClipAttribution/AppClipAttributionStore.swift',
  ])('invalidates the iOS shell after editing untracked %s', (relativePath) => {
    writeShellInputFixture('ios');
    const file = path.join(directory, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'original widget implementation');
    const inputs = {
      nativeContractKey: 'a'.repeat(64),
      platform: 'ios',
      repoRoot: directory,
    };
    expect(getShellInputPaths('ios', directory)).toContain(relativePath);
    const before = getShellCompatibility(inputs);
    const beforeDigest = getBuildDigest('ios', { repoRoot: directory });
    fs.appendFileSync(file, '\nchanged widget implementation');
    expect(getBuildDigest('ios', { repoRoot: directory })).not.toBe(
      beforeDigest,
    );
    const after = getShellCompatibility(inputs);
    expect(after.nativeContractKey).toBe(before.nativeContractKey);
    expect(after.shellInputKey).not.toBe(before.shellInputKey);
  });

  it.each([
    'apps/mobile/android/app/build.gradle',
    'apps/mobile/android/app/src/main/AndroidManifest.xml',
    'apps/mobile/android/app/src/main/res/values/strings.xml',
  ])('changes the Android shell key after editing %s', (relativePath) => {
    writeShellInputFixture('android');
    const inputs = {
      nativeContractKey: 'a'.repeat(64),
      platform: 'android',
      repoRoot: directory,
    };
    const before = getShellCompatibility(inputs);
    const file = path.join(directory, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, '\nchanged native build input');
    const after = getShellCompatibility(inputs);
    expect(after.nativeContractKey).toBe(before.nativeContractKey);
    expect(after.shellInputKey).not.toBe(before.shellInputKey);
  });

  it.each([
    ['ios', 'apps/mobile/ios/Podfile'],
    ['android', 'apps/mobile/android/app/build.gradle'],
  ])(
    'keeps the %s shell key stable across checkout line endings',
    (platform, relativePath) => {
      writeShellInputFixture(platform);
      const file = path.join(directory, relativePath);
      fs.writeFileSync(file, 'first line\nsecond line\n');
      const inputs = {
        nativeContractKey: 'a'.repeat(64),
        platform,
        repoRoot: directory,
      };
      const before = getShellCompatibility(inputs);
      fs.writeFileSync(file, 'first line\r\nsecond line\r\n');
      expect(getShellCompatibility(inputs).exactTag).toBe(before.exactTag);
    },
  );

  it.each([
    'apps/mobile/android/app/src/androidTest/FooTest.java',
    'apps/mobile/android/app/src/detox/AndroidManifest.xml',
    'apps/mobile/android/app/src/google/AndroidManifest.xml',
    'apps/mobile/android/app/src/huawei/AndroidManifest.xml',
    'apps/mobile/android/app/src/release/java/MainApplication.java',
    'development/onekey-icons/README.md',
    'development/onekey-icons/generate-icons.test.mjs',
  ])('excludes %s from the Android APK input key', (relativePath) => {
    writeShellInputFixture('android');
    const file = path.join(directory, relativePath);
    const before = getBuildDigest('android', { repoRoot: directory });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'ignored non-prodDebug input');
    expect(getBuildDigest('android', { repoRoot: directory })).toBe(before);
  });

  it('excludes iOS-only Objective-C header patches from the Android APK input key', () => {
    writeShellInputFixture('android');
    const before = getBuildDigest('android', { repoRoot: directory });
    const patchFile = path.join(
      directory,
      'patches/react-native+0.88.0+ios-only.patch',
    );
    fs.mkdirSync(path.dirname(patchFile), { recursive: true });
    fs.writeFileSync(
      patchFile,
      [
        'diff --git a/node_modules/react-native/Libraries/Text/TextInput/RCTBackedTextInputDelegateAdapter.h b/node_modules/react-native/Libraries/Text/TextInput/RCTBackedTextInputDelegateAdapter.h',
        '--- a/node_modules/react-native/Libraries/Text/TextInput/RCTBackedTextInputDelegateAdapter.h',
        '+++ b/node_modules/react-native/Libraries/Text/TextInput/RCTBackedTextInputDelegateAdapter.h',
      ].join('\n'),
    );
    expect(getBuildDigest('android', { repoRoot: directory })).toBe(before);
  });

  it.each([
    'native-input',
    'build-rules',
    'bytes',
    'missing',
    'symlink',
    'receipt',
  ])('invalidates a package after %s changes', async (change) => {
    await cacheLocalShellBuild(options);
    const cached = await readLocalShellCache(options);
    const receiptPath = path.join(
      path.dirname(cached.artifactPath),
      'receipt.json',
    );
    if (change === 'native-input')
      options.compatibility.shellInputKey = 'b'.repeat(64);
    if (change === 'build-rules') {
      const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
      receipt.buildDigest = '0'.repeat(64);
      fs.writeFileSync(receiptPath, JSON.stringify(receipt));
    }
    if (change === 'bytes')
      fs.writeFileSync(cached.artifactPath, 'mutated shell archive');
    if (change === 'missing' || change === 'symlink')
      fs.rmSync(cached.artifactPath);
    if (change === 'symlink')
      fs.symlinkSync(options.artifactPath, cached.artifactPath);
    if (change === 'receipt') fs.writeFileSync(receiptPath, '{');
    expect(await readLocalShellCache(options)).toBeUndefined();
  });

  it('does not replace a good cache when the next build output is missing', async () => {
    await cacheLocalShellBuild(options);
    const cached = await readLocalShellCache(options);
    fs.rmSync(options.artifactPath);
    await expect(cacheLocalShellBuild(options)).rejects.toThrow();
    expect(await readLocalShellCache(options)).toEqual(cached);
  });

  it('does not cache a build whose signing inputs changed during compilation', async () => {
    await cacheLocalShellBuild({ ...options, buildDigest: '0'.repeat(64) });
    expect(await readLocalShellCache(options)).toBeUndefined();
  });

  it('keys a repaired shell to the original archive bytes', async () => {
    const original = await getIosSigningCacheOptions(options);
    fs.writeFileSync(options.artifactPath, 'different remote shell');
    const changed = await getIosSigningCacheOptions(options);
    expect(changed.compatibility.shellInputKey).not.toBe(
      original.compatibility.shellInputKey,
    );
  });
});
