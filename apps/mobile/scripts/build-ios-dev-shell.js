/* cspell:words actool */
/* eslint-disable onekey/no-raw-error */

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const devVendorConfig = require('../dev-vendor.config');

const { signAndVerifyIosSimulatorApp } = require('./ios-simulator-signing');
const {
  MOBILE_ROOT,
  REPO_ROOT,
  assertDirectory,
  getNativeBuildEnvironment,
  runChecked,
  runForOutput,
} = require('./mobile-dev-shell-build-utils');

const IOS_BUILD_ROOT = path.join(
  os.homedir(),
  'Library/Caches/OneKey/ios-dev-shell',
);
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
  const result = spawnSync('xcodebuild', ['-version'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024,
  });
  if (result.status !== 0 || result.error) {
    // Use known diagnostic phrases so paths, environment values and arbitrary
    // output from an xcodebuild wrapper never reach the build log.
    const stderr = result.stderr?.slice(0, 4096).toLowerCase() || '';
    const diagnostic = [
      'invalid active developer path',
      'requires xcode',
      'unable to find utility',
      'unable to get active developer directory',
      'xcode license',
      'permission denied',
      'operation not permitted',
    ].find((message) => stderr.includes(message));
    const details = [
      Number.isInteger(result.status) && `exit code ${result.status}`,
      Object.hasOwn(os.constants.signals, result.signal) &&
        `signal ${result.signal}`,
      result.error &&
        `launch error ${/^[A-Z][A-Z0-9]{0,19}$/u.test(result.error.code) ? result.error.code : 'unknown'}`,
      diagnostic || (stderr.trim() && 'unrecognized stderr'),
    ].filter(Boolean);
    throw new Error(
      `[buildMobileDevShell] Command failed: xcodebuild -version${details.length ? ` (${details.join(', ')})` : ''}`,
    );
  }
  const version = result.stdout.trim();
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

class IosBuildCancelledError extends Error {
  constructor(signal) {
    super(`[buildMobileDevShell] iOS build cancelled by ${signal}.`);
    this.signal = signal;
  }
}

async function withIosDerivedData(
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
  let cancelled;
  let child;
  let killTimer;
  const signalChild = (signal) => {
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  };
  const cancel = (signal) => {
    if (cancelled) return;
    cancelled = new IosBuildCancelledError(signal);
    signalChild(signal);
    killTimer = setTimeout(() => signalChild('SIGKILL'), 5000);
    killTimer.unref();
  };
  const runCancellable = async (command, args, options) => {
    if (cancelled) throw cancelled;
    let cause;
    const status = await new Promise((resolve) => {
      // Xcode and signing may launch helpers. Forward cancellation to the
      // build's process group, including when only this CLI received it.
      child = spawn(command, args, {
        cwd: REPO_ROOT,
        ...options,
        detached: true,
        // Keep close pending while a helper still owns either output pipe.
        stdio: ['inherit', 'pipe', 'pipe'],
      });
      child.stdout.pipe(process.stdout, { end: false });
      child.stderr.pipe(process.stderr, { end: false });
      child.once('error', (error) => {
        cause = error;
      });
      child.once('close', resolve);
    });
    child = undefined;
    if (cancelled) throw cancelled;
    if (status !== 0 || cause) {
      throw new Error(
        `[buildMobileDevShell] Command failed: ${command} ${args[0] || ''}`,
        { cause },
      );
    }
  };
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    const result = await build(directory, runCancellable);
    if (cancelled) throw cancelled;
    return result;
  } finally {
    clearTimeout(killTimer);
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    // Only this build owns the scratch directory. Keep the shared CAS and packaged shell.
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function buildIosSimulator({ artifactPath, nativeContractKey }) {
  if (process.platform !== 'darwin') {
    throw new Error(
      '[buildMobileDevShell] iOS Simulator shell requires macOS.',
    );
  }
  const iosDirectory = path.join(MOBILE_ROOT, 'ios');
  assertIosProductionInfoPlistIsolated();
  const compilationCacheSettings = getIosCompilationCacheSettings();
  await withIosDerivedData(async (derivedDataPath, runCancellable) => {
    await (runCancellable || runChecked)(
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
        ...compilationCacheSettings,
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
    if (!runCancellable) {
      packageIosSimulatorApp({ appDirectory, artifactPath, nativeContractKey });
      return;
    }

    // Keep cancellation active during signing and archiving. Publish only
    // the complete archive, on the same volume as its final destination.
    const staging = fs.mkdtempSync(
      path.join(path.dirname(artifactPath), '.ios-shell-'),
    );
    const stagedArtifact = path.join(staging, path.basename(artifactPath));
    try {
      await runCancellable(process.execPath, [
        '-e',
        'const [modulePath, appDirectory, artifactPath, nativeContractKey] = process.argv.slice(1);' +
          'require(modulePath).packageIosSimulatorApp({ appDirectory, artifactPath, nativeContractKey });',
        __filename,
        appDirectory,
        stagedArtifact,
        nativeContractKey,
      ]);
      fs.renameSync(stagedArtifact, artifactPath);
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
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

module.exports = {
  IosBuildCancelledError,
  assertIosProductionInfoPlistIsolated,
  buildIosSimulator,
  getIosBuildSettings,
  getIosCompilationCacheSettings,
  getIosDevShellInfoPlistEntries,
  injectIosDevShellInfoPlist,
  packageIosSimulatorApp,
  withIosDerivedData,
};
