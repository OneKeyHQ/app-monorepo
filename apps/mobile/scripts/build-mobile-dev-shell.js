#!/usr/bin/env node
/* cspell:words actool COCOAPODS podspec podspecs */
/* eslint-disable onekey/no-raw-error */

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isDeepStrictEqual } = require('util');

const yaml = require('yaml');

const devVendorConfig = require('../dev-vendor.config');

const { signAndVerifyIosSimulatorApp } = require('./ios-simulator-signing');
const {
  getPlatformArtifact,
  getShellCompatibility,
} = require('./native-dev-shell');

const MOBILE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(MOBILE_ROOT, '../..');
const IOS_BUILD_ROOT = path.join(
  os.homedir(),
  'Library/Caches/OneKey/ios-dev-shell',
);
const WEB_EMBED_BUILD = path.join(REPO_ROOT, 'apps/web-embed/web-build');
const IOS_PRODUCTION_INFO_PLIST = path.join(
  MOBILE_ROOT,
  'ios/OneKeyWallet/Info.plist',
);
const IOS_DEV_ONLY_INFO_PLIST_KEYS = [
  'ONEKEY_DEV_BG_HMR',
  'ONEKEY_DEV_VENDOR_SCHEMA_VERSION',
  'ONEKEY_DEV_VENDOR_STRATEGY_VERSION',
  'ONEKEY_NATIVE_CONTRACT_KEY',
];

function runChecked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: 'inherit',
    ...options,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(
      `[buildMobileDevShell] Command failed: ${command} ${args[0] || ''}`,
      { cause: result.error },
    );
  }
}

function runForOutput(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    ...options,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(
      `[buildMobileDevShell] Command failed: ${command} ${args[0] || ''}`,
      { cause: result.error },
    );
  }
  return result.stdout.trim();
}

function assertDirectory(directoryPath, label) {
  const stat = fs.lstatSync(directoryPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(
      `[buildMobileDevShell] ${label} is not a regular directory.`,
    );
  }
}

function syncWebEmbedAssets() {
  assertDirectory(WEB_EMBED_BUILD, 'web-embed build');
  const destinations = [
    path.join(MOBILE_ROOT, 'android/app/src/main/assets/web-embed'),
    path.join(MOBILE_ROOT, 'ios/OneKeyWallet/web-embed'),
  ];
  for (const destination of destinations) {
    fs.rmSync(destination, { force: true, recursive: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(WEB_EMBED_BUILD, destination, { recursive: true });
  }
}

function listFiles(directoryPath) {
  const files = [];
  const visit = (currentDirectory) => {
    for (const entry of fs
      .readdirSync(currentDirectory, { withFileTypes: true })
      .toSorted((left, right) => {
        if (left.name < right.name) return -1;
        if (left.name > right.name) return 1;
        return 0;
      })) {
      const entryPath = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) visit(entryPath);
      else if (entry.isFile()) files.push(entryPath);
    }
  };
  visit(directoryPath);
  return files;
}

function getNativeBuildEnvironment(env = process.env) {
  return {
    ...env,
    ANDROID_CHANNEL: 'direct',
    ENABLE_NATIVE_BACKGROUND_THREAD: 'true',
    NODE_ENV: 'production',
    ONEKEY_DEV_BG_HMR: 'false',
    ONEKEY_DEV_SHELL: 'true',
    ONEKEY_DEV_VENDOR: 'false',
    ONEKEY_STARTUP_PROFILE: 'false',
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
  };
}

function getIosDevShellInfoPlistEntries(nativeContractKey) {
  if (!/^[0-9a-f]{64}$/u.test(nativeContractKey)) {
    throw new Error('[buildMobileDevShell] Invalid iOS native contract key.');
  }
  return [
    ['ONEKEY_DEV_BG_HMR', 'bool', 'false'],
    [
      'ONEKEY_DEV_VENDOR_SCHEMA_VERSION',
      'integer',
      String(devVendorConfig.SCHEMA_VERSION),
    ],
    [
      'ONEKEY_DEV_VENDOR_STRATEGY_VERSION',
      'integer',
      String(devVendorConfig.STRATEGY_VERSION),
    ],
    ['ONEKEY_NATIVE_CONTRACT_KEY', 'string', nativeContractKey],
  ];
}

function assertIosProductionInfoPlistIsolated() {
  const productionInfoPlist = fs.readFileSync(
    IOS_PRODUCTION_INFO_PLIST,
    'utf8',
  );
  for (const key of IOS_DEV_ONLY_INFO_PLIST_KEYS) {
    if (productionInfoPlist.includes(`<key>${key}</key>`)) {
      throw new Error(
        `[buildMobileDevShell] Production Info.plist contains dev-only key: ${key}`,
      );
    }
  }
}

function injectIosDevShellInfoPlist({ appDirectory, nativeContractKey }) {
  const infoPlistPath = path.join(appDirectory, 'Info.plist');
  const stat = fs.lstatSync(infoPlistPath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(
      '[buildMobileDevShell] iOS Simulator app Info.plist is not a regular file.',
    );
  }
  for (const [key, type, value] of getIosDevShellInfoPlistEntries(
    nativeContractKey,
  )) {
    runChecked('/usr/bin/plutil', [
      '-replace',
      key,
      `-${type}`,
      value,
      infoPlistPath,
    ]);
  }
  runChecked('/usr/bin/plutil', ['-lint', infoPlistPath]);
  return infoPlistPath;
}

function getIosCompilationCacheSettings(env = process.env) {
  if (env.CI || env.ONEKEY_IOS_CAS === '0') return [];
  const version = runForOutput('xcodebuild', ['-version']);
  const major = version.match(/^Xcode (\d+)/mu)?.[1];
  if (!major || Number(major) < 27) return [];

  // Also map the repo root beyond the project directory
  // so React Native sources outside ios/ share cache keys across checkouts.
  const cachePath = env.ONEKEY_IOS_CAS_DIR
    ? path.resolve(env.ONEKEY_IOS_CAS_DIR)
    : path.join(IOS_BUILD_ROOT, 'CompilationCache.noindex');
  return [
    'COMPILATION_CACHE_ENABLE_CACHING=YES',
    `COMPILATION_CACHE_CAS_PATH=${cachePath}`,
    'COMPILER_INDEX_STORE_ENABLE=NO',
    'INDEX_ENABLE_DATA_STORE=NO',
    ...['CLANG', 'SWIFT'].flatMap((compiler) => [
      `${compiler}_ENABLE_PREFIX_MAPPING=YES`,
      `${compiler}_ENABLE_PROJECT_PREFIX_MAPPING=YES`,
      `${compiler}_OTHER_PREFIX_MAPPINGS="${REPO_ROOT}=/^onekey"`,
    ]),
    ...(env.ONEKEY_IOS_CAS_DIAGNOSTICS === '1'
      ? ['COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS=YES']
      : []),
  ];
}

function getIosBuildSettings() {
  return [
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) DEBUG ONEKEY_DEV_SHELL',
    // Xcode must embed simulated entitlements before ad-hoc signing.
    'CODE_SIGNING_ALLOWED=YES',
    'CODE_SIGN_IDENTITY=-',
  ];
}

function buildAndroid({ artifactPath, refreshGradleDependencies }) {
  runChecked(
    './gradlew',
    [
      'assembleProdDebug',
      '-PreactNativeArchitectures=arm64-v8a',
      '--console=plain',
      ...(refreshGradleDependencies ? ['--refresh-dependencies'] : []),
    ],
    {
      cwd: path.join(MOBILE_ROOT, 'android'),
      env: getNativeBuildEnvironment(),
    },
  );
  const outputDirectory = path.join(
    MOBILE_ROOT,
    'android/app/build/outputs/apk/prod/debug',
  );
  const apks = listFiles(outputDirectory).filter((filePath) =>
    filePath.endsWith('.apk'),
  );
  if (apks.length !== 1) {
    throw new Error(
      `[buildMobileDevShell] Expected one Android APK, found ${apks.length}.`,
    );
  }
  const entries = runForOutput('unzip', ['-Z1', apks[0]])
    .split('\n')
    .filter(Boolean);
  const architectures = [
    ...new Set(
      entries
        .map((entry) => entry.match(/^lib\/([^/]+)\//u)?.[1])
        .filter(Boolean),
    ),
  ].toSorted();
  if (architectures.length !== 1 || architectures[0] !== 'arm64-v8a') {
    throw new Error(
      `[buildMobileDevShell] Android APK architectures are invalid: ${architectures.join(',')}.`,
    );
  }
  fs.copyFileSync(apks[0], artifactPath);
}

function refreshStaleIosPodspecs(iosDirectory) {
  const lockPath = path.join(iosDirectory, 'Podfile.lock');
  const manifestPath = path.join(iosDirectory, 'Pods/Manifest.lock');
  if (!fs.existsSync(lockPath) || !fs.existsSync(manifestPath)) return;
  const lock = yaml.parse(fs.readFileSync(lockPath, 'utf8'));
  const installed = yaml.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const [name, source] of Object.entries(lock['EXTERNAL SOURCES'] || {})) {
    if (
      source[':podspec'] &&
      /^[A-Za-z0-9_.+-]+$/u.test(name) &&
      lock['SPEC CHECKSUMS']?.[name] !== installed['SPEC CHECKSUMS']?.[name]
    ) {
      // CocoaPods otherwise reuses an obsolete external spec after a branch switch.
      fs.rmSync(
        path.join(iosDirectory, 'Pods/Local Podspecs', `${name}.podspec.json`),
        {
          force: true,
        },
      );
    }
  }
}

const LOCKFILE_CHANGE_IN_DEPLOYMENT =
  'There were changes to the lockfile in deployment mode:';

function readSpecRepoPods(iosDirectory) {
  const lockPath = path.join(iosDirectory, 'Podfile.lock');
  if (!fs.existsSync(lockPath)) return new Set();
  const lock = yaml.parse(fs.readFileSync(lockPath, 'utf8'));
  return new Set(Object.values(lock?.['SPEC REPOS'] || {}).flat());
}

function hasSpecRepoChecksumChange(iosDirectory, output) {
  const diff = output.split(LOCKFILE_CHANGE_IN_DEPLOYMENT)[1];
  if (!diff) return false;
  const lines = diff.split('\n');
  const start = lines.indexOf('SPEC CHECKSUMS:');
  if (start === -1) return false;
  const changedPods = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(' ')) break;
    const name = line.match(/^ {2}([^\s:]+):$/u)?.[1];
    if (name) changedPods.push(name);
  }
  const specRepoPods = readSpecRepoPods(iosDirectory);
  return changedPods.some((name) => specRepoPods.has(name));
}

function hasMissingSpecRepoPod(iosDirectory, output) {
  const patterns = [
    /CocoaPods could not find compatible versions for pod ["'`]([^\s"'`(/]+)/gu,
    /Unable to find a specification for [`'"]([^\s`'"(/]+)/gu,
  ];
  const missingPods = [];
  for (const pattern of patterns) {
    for (const match of output.matchAll(pattern)) {
      if (match[1]) missingPods.push(match[1]);
    }
  }
  if (missingPods.length === 0) return false;
  const specRepoPods = readSpecRepoPods(iosDirectory);
  return missingPods.some((name) => specRepoPods.has(name));
}

function normalizePrivacyAccessedApis(plist) {
  const apis = plist?.NSPrivacyAccessedAPITypes;
  if (
    !Array.isArray(apis) ||
    !apis.every((api) => typeof api?.NSPrivacyAccessedAPIType === 'string')
  ) {
    return plist;
  }

  // React Native aggregates these categories and reason codes in pod traversal order.
  const sortedApis = apis
    .map((api) => {
      const reasons = api.NSPrivacyAccessedAPITypeReasons;
      if (
        !Array.isArray(reasons) ||
        !reasons.every((reason) => typeof reason === 'string')
      ) {
        return api;
      }
      return { ...api, NSPrivacyAccessedAPITypeReasons: reasons.toSorted() };
    })
    .toSorted((first, second) => {
      const left = first.NSPrivacyAccessedAPIType;
      const right = second.NSPrivacyAccessedAPIType;
      if (left < right) return -1;
      if (left > right) return 1;
      return 0;
    });
  return { ...plist, NSPrivacyAccessedAPITypes: sortedApis };
}

function restoreUnchangedPlistFiles(snapshots) {
  const parsePlist = (filePath, input) => {
    const plist = JSON.parse(
      runForOutput('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], {
        input,
      }),
    );
    return path.basename(filePath) === 'PrivacyInfo.xcprivacy'
      ? normalizePrivacyAccessedApis(plist)
      : plist;
  };
  for (const [filePath, originalBytes] of snapshots) {
    if (fs.existsSync(filePath)) {
      const installedBytes = fs.readFileSync(filePath);
      if (
        !installedBytes.equals(originalBytes) &&
        isDeepStrictEqual(
          parsePlist(filePath, originalBytes),
          parsePlist(filePath, installedBytes),
        )
      ) {
        // Preserve the checkout bytes when CocoaPods makes an equivalent rewrite.
        fs.writeFileSync(filePath, originalBytes);
      }
    }
  }
}

function installIosPods(
  iosDirectory = path.join(MOBILE_ROOT, 'ios'),
  podVersion,
  { deployment = true } = {},
) {
  const protectedPlistFiles = [
    path.join(iosDirectory, 'OneKeyWallet.xcodeproj/project.pbxproj'),
    path.join(iosDirectory, 'PrivacyInfo.xcprivacy'),
  ];
  const snapshots = protectedPlistFiles
    .filter((filePath) => fs.existsSync(filePath))
    .map((filePath) => [filePath, fs.readFileSync(filePath)]);
  refreshStaleIosPodspecs(iosDirectory);
  const podArgs = podVersion ? [`_${podVersion}_`] : [];
  const baseInstallArgs = deployment
    ? ['install', '--deployment']
    : ['install'];
  const install = (extraArgs) => {
    const result = spawnSync(
      'pod',
      [...podArgs, ...baseInstallArgs, ...extraArgs],
      {
        cwd: iosDirectory,
        // A cold CDN index fetches every published version of each pod.
        // CocoaPods' default 200 concurrent requests can time out in bursts.
        env: {
          ...process.env,
          COCOAPODS_CDN_MAX_CONCURRENCY:
            process.env.COCOAPODS_CDN_MAX_CONCURRENCY || '12',
        },
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    return result;
  };
  let result = install([]);
  const combinedOutput = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (
    deployment &&
    result.status !== 0 &&
    !result.error &&
    (hasSpecRepoChecksumChange(iosDirectory, combinedOutput) ||
      hasMissingSpecRepoPod(iosDirectory, combinedOutput))
  ) {
    // A cached Specs checkout older or newer than the lockfile can lack a newly locked pod
    // version or hash changed podspecs differently. Refresh the spec repos once only after
    // deployment install fails so matching cached specs are never overwritten unnecessarily.
    console.log(
      '[buildMobileDevShell] Local spec repos are out of date for locked pods; updating them and retrying once.',
    );
    result = install(['--repo-update']);
  }
  if (result.status !== 0 || result.error) {
    throw new Error('[buildMobileDevShell] Command failed: pod install', {
      cause: result.error,
    });
  }

  restoreUnchangedPlistFiles(snapshots);
}

function withIosDerivedData(
  build,
  { env = process.env, buildRoot = IOS_BUILD_ROOT, repoRoot = REPO_ROOT } = {},
) {
  const iosDirectory = path.join(repoRoot, 'apps/mobile/ios');
  // On removable volumes actool can read the project but fail to write asset symbols.
  if (
    env.CI ||
    fs.statSync(iosDirectory).dev === fs.statSync(os.homedir()).dev
  ) {
    return build(path.join(iosDirectory, 'outputs'));
  }

  const root = path.join(buildRoot, 'DerivedData');
  fs.mkdirSync(root, { recursive: true });
  const directory = fs.mkdtempSync(path.join(root, 'simulator-'));
  try {
    return build(directory);
  } finally {
    // Only this build owns the scratch directory. Keep the shared CAS and packaged shell.
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function buildIosSimulator({ artifactPath, nativeContractKey }) {
  if (process.platform !== 'darwin') {
    throw new Error(
      '[buildMobileDevShell] iOS Simulator shell requires macOS.',
    );
  }
  const iosDirectory = path.join(MOBILE_ROOT, 'ios');
  assertIosProductionInfoPlistIsolated();
  withIosDerivedData((derivedDataPath) => {
    runChecked(
      'xcodebuild',
      [
        '-workspace',
        'OneKeyWallet.xcworkspace',
        '-configuration',
        'Debug',
        '-scheme',
        'OneKeyWallet',
        '-destination',
        'generic/platform=iOS Simulator',
        '-derivedDataPath',
        derivedDataPath,
        'ARCHS=arm64',
        'ONLY_ACTIVE_ARCH=YES',
        ...getIosBuildSettings(),
        ...getIosCompilationCacheSettings(),
      ],
      {
        cwd: iosDirectory,
        env: getNativeBuildEnvironment(),
      },
    );
    const appDirectory = path.join(
      derivedDataPath,
      'Build/Products/Debug-iphonesimulator/OneKeyWallet.app',
    );
    packageIosSimulatorApp({ appDirectory, artifactPath, nativeContractKey });
  });
}

function packageIosSimulatorApp({
  appDirectory,
  artifactPath,
  nativeContractKey,
}) {
  assertDirectory(appDirectory, 'iOS Simulator app');
  injectIosDevShellInfoPlist({ appDirectory, nativeContractKey });
  const architectures = runForOutput('lipo', [
    '-archs',
    path.join(appDirectory, 'OneKeyWallet'),
  ]);
  if (architectures !== 'arm64') {
    throw new Error(
      `[buildMobileDevShell] iOS Simulator app architecture is invalid: ${architectures}.`,
    );
  }
  // Injecting Info.plist invalidates Xcode's signature; sign the final archive contents.
  signAndVerifyIosSimulatorApp(appDirectory);
  runChecked('ditto', [
    '-c',
    '-k',
    '--sequesterRsrc',
    '--keepParent',
    appDirectory,
    artifactPath,
  ]);
}

async function buildMobileDevShell({
  outputDirectory = path.join(MOBILE_ROOT, 'out-dir-bundle/dev-shell'),
  platform,
  refreshGradleDependencies = false,
  skipPods = false,
}) {
  if (platform === 'ios' && !skipPods) installIosPods();
  const compatibility = getShellCompatibility({ platform });
  const platformArtifact = getPlatformArtifact(platform);
  fs.mkdirSync(outputDirectory, { recursive: true });
  const artifactPath = path.join(
    path.resolve(outputDirectory),
    platformArtifact.artifactFile,
  );
  fs.rmSync(artifactPath, { force: true });
  syncWebEmbedAssets();
  if (platform === 'android') {
    buildAndroid({ artifactPath, refreshGradleDependencies });
  } else {
    buildIosSimulator({
      artifactPath,
      nativeContractKey: compatibility.nativeContractKey,
    });
  }
  return { artifactPath, compatibility };
}

function parseArgs(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === 'install-pods') {
    const values = { command, deployment: true, podVersion: undefined };
    for (let index = 1; index < argv.length; index += 1) {
      const argument = argv[index];
      if (argument === '--no-deployment') {
        values.deployment = false;
      } else if (argument === '--pod-version') {
        values.podVersion = argv[index + 1];
        if (!values.podVersion) {
          throw new Error(
            '[buildMobileDevShell] --pod-version requires a value.',
          );
        }
        index += 1;
      } else {
        throw new Error(`[buildMobileDevShell] Unknown option: ${argument}`);
      }
    }
    return values;
  }
  if (command !== 'build') {
    throw new Error(
      'Usage: build-mobile-dev-shell.js <build --platform <android|ios> [--output <directory>] [--result <file>] [--skip-pods] [--refresh-gradle-dependencies] | install-pods [--no-deployment] [--pod-version <version>]>',
    );
  }
  const values = { command, skipPods: false };
  for (let index = 1; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--skip-pods') {
      values.skipPods = true;
    } else if (argument === '--refresh-gradle-dependencies') {
      values.refreshGradleDependencies = true;
    } else if (!['--output', '--platform', '--result'].includes(argument)) {
      throw new Error(`[buildMobileDevShell] Unknown option: ${argument}`);
    } else {
      values[argument.slice(2)] = argv[index + 1];
      if (!values[argument.slice(2)]) {
        throw new Error(`[buildMobileDevShell] ${argument} requires a value.`);
      }
      index += 1;
    }
  }
  if (!['android', 'ios'].includes(values.platform)) {
    throw new Error('[buildMobileDevShell] --platform must be android or ios.');
  }
  if (values.refreshGradleDependencies && values.platform !== 'android') {
    throw new Error(
      '[buildMobileDevShell] --refresh-gradle-dependencies requires --platform android.',
    );
  }
  return {
    outputDirectory: values.output,
    platform: values.platform,
    refreshGradleDependencies: values.refreshGradleDependencies ?? false,
    resultPath: values.result,
    skipPods: values.skipPods,
  };
}

async function main() {
  const args = parseArgs();
  if (args.command === 'install-pods') {
    installIosPods(path.join(MOBILE_ROOT, 'ios'), args.podVersion, {
      deployment: args.deployment,
    });
    return;
  }
  const result = await buildMobileDevShell(args);
  if (args.resultPath) {
    await fs.promises.mkdir(path.dirname(path.resolve(args.resultPath)), {
      recursive: true,
    });
    await fs.promises.writeFile(
      path.resolve(args.resultPath),
      `${JSON.stringify(result, null, 2)}\n`,
    );
  }
  console.log(result.artifactPath);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    // Let queued stdout/stderr writes (such as captured pod output) flush to pipes before exiting.
    process.exitCode = 1;
  });
}

module.exports = {
  assertIosProductionInfoPlistIsolated,
  buildMobileDevShell,
  getIosBuildSettings,
  getIosCompilationCacheSettings,
  getIosDevShellInfoPlistEntries,
  getNativeBuildEnvironment,
  injectIosDevShellInfoPlist,
  installIosPods,
  packageIosSimulatorApp,
  parseArgs,
  refreshStaleIosPodspecs,
  syncWebEmbedAssets,
  withIosDerivedData,
};
