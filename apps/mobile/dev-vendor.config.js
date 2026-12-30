const assert = require('assert/strict');
const path = require('path');

const {
  getMobileLockdownE2ERunId,
  getMobileLockdownWebEmbedCandidateEnabled,
  isMobileLockdownEnabled,
} = require('./plugins/mobileLockdown');

const SCHEMA_VERSION = 4;
const STRATEGY_VERSION = 5;
const NATIVE_CONTRACT_VERSION = 3;
const NATIVE_LOADER_PROTOCOL_VERSION = 2;
const SHELL_BUILD_RULES_VERSION = 1;
const RELEASE_SCHEMA_VERSION = 2;
const RELEASE_ASSET_PREFIX = 'metro-dev-prebundle';
const RELEASE_ATTESTATION_BUNDLE_NAME = `${RELEASE_ASSET_PREFIX}-attestations.jsonl`;
const OCI_ARTIFACT_TYPE = 'application/vnd.onekey.metro-dev-prebundle.v2';
const OCI_REGISTRY = 'ghcr.io';
const OCI_REPOSITORY = 'onekeyhq/metro-dev-prebundle';
const SOURCE_REPOSITORY = 'OneKeyHQ/app-monorepo';

const transformationEnvironment = {
  BABEL_ENV: 'development',
  E2E_MODE: undefined,
  ENABLE_NATIVE_BACKGROUND_THREAD: 'true',
  EXT_CHANNEL: undefined,
  EXT_MANIFEST_V3: undefined,
  JEST_WORKER_ID: undefined,
  METRO_RUNTIME_TARGET: undefined,
  NODE_ENV: 'development',
  ONEKEY_STARTUP_PROFILE: undefined,
  ONEKEY_PLATFORM: 'app',
  ONEKEY_MOBILE_LOCKDOWN: 'true',
  ONEKEY_MOBILE_LOCKDOWN_E2E: undefined,
  ONEKEY_MOBILE_WEB_EMBED_ASSET_LOADER: 'false',
  PERF_MONITOR_ENABLED: undefined,
  RN_HARNESS: undefined,
  SPLIT_BUNDLE_SEGMENTS: undefined,
  STORYBOOK_ENABLED: undefined,
  TAMAGUI_TARGET: 'native',
  UNION_BUILD: undefined,
  WITH_ROZENITE: 'true',
};

const fingerprintFiles = [
  '.env.expo',
  '.env.version',
  'apps/mobile/babel-plugin-jest-compat.js',
  'apps/mobile/babel.config.js',
  'apps/mobile/dev-vendor.config.js',
  'apps/mobile/metro.config.js',
  'apps/mobile/package.json',
  'apps/mobile/plugins/devVendor.js',
  'apps/mobile/scripts/native-dev-shell.js',
  'apps/mobile/plugins/index.js',
  'apps/mobile/plugins/asyncRequireEager.js',
  'apps/mobile/plugins/map.js',
  'apps/mobile/plugins/mobileLockdown.js',
  'apps/mobile/plugins/sesRuntimeCheckMiddleware.js',
  'apps/mobile/plugins/moduleIdRegistry.js',
  'apps/mobile/plugins/startupProfilePrologue.js',
  'apps/mobile/scripts/build-dev-vendor.js',
  'apps/mobile/svgx-transformer.js',
  'apps/mobile/src/security/finishMobileLockdown.ts',
  'apps/mobile/src/security/repair.js',
  'apps/mobile/src/security/mobileLockdownReleaseCheck.ts',
  'apps/mobile/src/security/mobileLockdownReleaseMarker.ts',
  'apps/mobile/src/security/mobileLockdownReleaseProbe.ts',
  'apps/mobile/src/security/mobileLockdownWebEmbedReleaseCheck.ts',
  'development/babelTools.js',
  'development/developmentConsts.js',
  'development/env.js',
  'development/envExposedToClient.js',
  'development/platformEnvDefine.js',
  // The generated font manifest is a workspace module served by Metro.
  'packages/components/src/hocs/Provider/fonts/brandFont.ts',
  'packages/components/src/utils/scale.ts',
  'packages/components/src/utils/webFontFamily.ts',
  'packages/components/tamagui.animations.ts',
  'packages/components/tamagui.config.ts',
  'packages/shared/src/buildTimeEnv.js',
];

const metroLockfileWorkspaceManifests = [
  'apps/mobile/package.json',
  'packages/components/package.json',
  'packages/core/package.json',
  'packages/kit/package.json',
  'packages/kit-bg/package.json',
  'packages/shared/package.json',
];

// Hoisted polyfills imported directly by packages/shared/src/polyfills/polyfillsPlatform.js
// without an explicit workspace manifest dependency entry.
const metroLockfileExtraSeeds = [
  'array.prototype.flatmap',
  'array.prototype.tosorted',
];

const nativeShellLockfileBuildSeeds = [
  '@expo/config-plugins',
  '@react-native/codegen',
  '@react-native/gradle-plugin',
  'expo',
  'expo-modules-autolinking',
  'hermes-compiler',
  'patch-package',
  'react-native',
];

const nativeContractDependencies = {
  android: [
    '@onekeyfe/react-native-text',
    'expo-image-loader',
    'expo-navigation-bar',
  ],
  ios: [
    '@onramper/onramper-react-native',
    '@tiktok-for-business/react-native-sdk',
    'expo-apple-authentication',
    'expo-glass-effect',
    'expo-modules-jsi',
  ],
  shared: [
    '@expo/dom-webview',
    '@expo/log-box',
    '@notifee/react-native',
    '@onekeyfe/react-native-app-update',
    '@onekeyfe/react-native-auto-size-input',
    '@onekeyfe/react-native-background-thread',
    '@onekeyfe/react-native-ble-utils',
    '@onekeyfe/react-native-bottom-tabs',
    '@onekeyfe/react-native-bundle-crypto',
    '@onekeyfe/react-native-bundle-update',
    '@onekeyfe/react-native-chart-webview',
    '@onekeyfe/react-native-check-biometric-auth-changed',
    '@onekeyfe/react-native-cloud-kit-module',
    '@onekeyfe/react-native-device-utils',
    '@onekeyfe/react-native-image',
    '@onekeyfe/react-native-capture-protection',
    '@onekeyfe/react-native-image-crop-picker',
    '@onekeyfe/react-native-photo-library',
    '@onekeyfe/react-native-keychain-module',
    '@onekeyfe/react-native-lite-card',
    '@onekeyfe/react-native-native-list',
    '@onekeyfe/react-native-native-logger',
    '@onekeyfe/react-native-native-overlay',
    '@onekeyfe/react-native-network-throttle',
    '@onekeyfe/react-native-perf-memory',
    '@onekeyfe/react-native-perf-stats',
    '@onekeyfe/react-native-perp-depth-bar',
    '@onekeyfe/react-native-qr-scanner',
    '@onekeyfe/react-native-range-downloader',
    '@onekeyfe/react-native-scroll-guard',
    '@onekeyfe/react-native-segment-slider',
    '@onekeyfe/react-native-sharing',
    '@onekeyfe/react-native-skeleton',
    '@onekeyfe/react-native-sni-connect',
    '@onekeyfe/react-native-splash-screen',
    '@onekeyfe/react-native-split-bundle-loader',
    '@onekeyfe/react-native-text-input',
    '@op-engineering/op-sqlite',
    '@phantom/react-native-juicebox-sdk',
    '@react-native-async-storage/async-storage',
    '@react-native-community/datetimepicker',
    '@react-native-community/netinfo',
    '@react-native-documents/picker',
    '@react-native-google-signin/google-signin',
    '@react-native-masked-view/masked-view',
    '@sentry/react-native',
    '@shopify/react-native-skia',
    '@walletconnect/react-native-compat',
    'expo',
    'expo-application',
    'expo-asset',
    'expo-blur',
    'expo-clipboard',
    'expo-constants',
    'expo-crypto',
    'expo-device',
    'expo-file-system',
    'expo-haptics',
    'expo-image-manipulator',
    'expo-keep-awake',
    'expo-linear-gradient',
    'expo-linking',
    'expo-local-authentication',
    'expo-localization',
    'expo-modules-core',
    'expo-notifications',
    'expo-screen-orientation',
    'expo-secure-store',
    'expo-splash-screen',
    'expo-web-browser',
    'hermes-compiler',
    'jpush-react-native',
    'lottie-react-native',
    'react-native',
    'react-native-aes-crypto',
    'react-native-ble-plx',
    'react-native-cloud-fs',
    'react-native-dns-lookup',
    'react-native-fast-pbkdf2',
    'react-native-fs',
    'react-native-gesture-handler',
    'react-native-get-random-values',
    'react-native-image-colors',
    'react-native-keyboard-controller',
    'react-native-mmkv',
    'react-native-network-info',
    'react-native-nitro-modules',
    'react-native-pager-view',
    'react-native-passkeys',
    'react-native-permissions',
    'react-native-ping',
    'react-native-purchases',
    'react-native-quick-base64',
    'react-native-quick-crypto',
    'react-native-reanimated',
    'react-native-safe-area-context',
    'react-native-screens',
    'react-native-svg',
    'react-native-tcp-socket',
    'react-native-video',
    'react-native-view-shot',
    'react-native-webview',
    'react-native-webview-cleaner',
    'react-native-worklets',
    'react-native-zip-archive',
    'realm',
  ],
};

const nativeContractFiles = {
  android: ['apps/mobile/android/gradle.properties'],
  ios: [
    'apps/mobile/ios/AppDelegate.swift',
    'apps/mobile/ios/Podfile.lock',
    'apps/mobile/ios/Podfile.properties.json',
  ],
  shared: [],
};

const nativeContractDirectories = {
  android: [
    'apps/mobile/android/app/src/main',
    // Native contract covers all Android flavors (including non-prod Google builds).
    'apps/mobile/android/app-update-noop/src/main',
  ],
  ios: ['apps/mobile/ios/OneKeyWallet'],
  shared: [],
};

const nativeIconResourceDirectories = [
  'packages/components/svg',
  'development/onekey-icons',
];

const shellInputDirectories = {
  android: [
    'apps/mobile/android/app/src',
    'apps/mobile/android/build-logic',
    'apps/mobile/android/mmkv',
  ],
  ios: [
    'apps/mobile/ios/LiveActivity',
    'apps/mobile/ios/OneKeyAppClip',
    'apps/mobile/ios/OneKeyLogo.icon',
    'apps/mobile/ios/OneKeyMarketWidget',
    'apps/mobile/ios/OneKeyWallet',
    'apps/mobile/ios/ServiceExtension',
    'apps/mobile/ios/SharedMarketWidget',
    'apps/mobile/ios/SharedAppClipAttribution',
    'apps/mobile/ios/bn.lproj',
    'apps/mobile/ios/de.lproj',
    'apps/mobile/ios/en.lproj',
    'apps/mobile/ios/es.lproj',
    'apps/mobile/ios/fr-FR.lproj',
    'apps/mobile/ios/fr.lproj',
    'apps/mobile/ios/hi.lproj',
    'apps/mobile/ios/id.lproj',
    'apps/mobile/ios/it-IT.lproj',
    'apps/mobile/ios/it.lproj',
    'apps/mobile/ios/ja-JP.lproj',
    'apps/mobile/ios/ja.lproj',
    'apps/mobile/ios/ko.lproj',
    'apps/mobile/ios/pt-BR.lproj',
    'apps/mobile/ios/pt-PT.lproj',
    'apps/mobile/ios/pt.lproj',
    'apps/mobile/ios/ru.lproj',
    'apps/mobile/ios/th.lproj',
    'apps/mobile/ios/uk-UA.lproj',
    'apps/mobile/ios/vi.lproj',
    'apps/mobile/ios/zh-HK.lproj',
    'apps/mobile/ios/zh-Hans.lproj',
    'apps/mobile/ios/zh-Hant.lproj',
  ],
  shared: nativeIconResourceDirectories,
};

const shellInputFiles = {
  android: [
    'apps/mobile/android/app/build.gradle',
    'apps/mobile/android/app/debug.keystore',
    'apps/mobile/android/app/google-services.json',
    'apps/mobile/android/build.gradle',
    'apps/mobile/android/gradle.properties',
    'apps/mobile/android/gradle/verification-metadata.xml',
    'apps/mobile/android/gradle/wrapper/gradle-wrapper.jar',
    'apps/mobile/android/gradle/wrapper/gradle-wrapper.properties',
    'apps/mobile/android/gradlew',
    'apps/mobile/android/sentry.properties',
    'apps/mobile/android/settings.gradle',
  ],
  ios: [
    'apps/mobile/ios/.xcode.env',
    'apps/mobile/ios/AppDelegate.swift',
    'apps/mobile/ios/OneKeyWallet.xcodeproj/project.pbxproj',
    'apps/mobile/ios/OneKeyWallet.xcodeproj/xcshareddata/xcschemes/OneKeyWallet.xcscheme',
    'apps/mobile/ios/OneKeyWallet.xcworkspace/contents.xcworkspacedata',
    'apps/mobile/ios/Podfile',
    'apps/mobile/ios/Podfile.lock',
    'apps/mobile/ios/Podfile.properties.json',
    'apps/mobile/ios/PrivacyInfo.xcprivacy',
    'apps/mobile/ios/patches/tiktok-business-sdk-1.7.2.patch',
    'apps/mobile/ios/sentry.properties',
    'apps/mobile/scripts/build-ios-dev-shell.js',
    'apps/mobile/scripts/inject-sentry-native-config.sh',
    'apps/mobile/scripts/inject-tiktok-config.rb',
    'apps/mobile/scripts/install-ios-dev-shell-pods.js',
    'apps/mobile/scripts/ios-simulator-signing.js',
    'apps/mobile/scripts/repair-ios-trunk-spec.py',
    'packages/components/src/hocs/Provider/fonts/GeistMono-Medium.ttf',
    'packages/components/src/hocs/Provider/fonts/GeistMono-Regular.ttf',
  ],
  shared: [
    'apps/mobile/native/mmkv/checked-sync.patch',
    'apps/mobile/native/mmkv/source.lock.json',
    'apps/mobile/package.json',
    'apps/mobile/react-native.config.js',
    'apps/mobile/scripts/build-mobile-dev-shell.js',
    'apps/mobile/scripts/mobile-dev-shell-build-utils.js',
    'development/scripts/prepare-mmkv-source.js',
    'packages/components/src/hocs/Provider/fonts/fallback/Inter-Bold.ttf',
    'packages/components/src/hocs/Provider/fonts/fallback/Inter-Medium.ttf',
    'packages/components/src/hocs/Provider/fonts/fallback/Inter-Regular.ttf',
    'packages/components/src/hocs/Provider/fonts/fallback/Inter-SemiBold.ttf',
  ],
};

function applyTransformationEnvironment(env) {
  assert.equal(
    getMobileLockdownWebEmbedCandidateEnabled(env),
    false,
    'Protected WebEmbed candidates require Release bundles, not development vendor caches.',
  );
  const mobileLockdownEnabled = isMobileLockdownEnabled(env);
  const e2eRunId = getMobileLockdownE2ERunId(env);
  for (const [key, value] of Object.entries(transformationEnvironment)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  env.ONEKEY_MOBILE_LOCKDOWN = String(mobileLockdownEnabled);
  if (e2eRunId) env.ONEKEY_MOBILE_LOCKDOWN_E2E = e2eRunId;
}

const HARDWARE_SDK_MODULE_PREFIXES = [
  'node_modules/@onekeyfe/hd-',
  'node_modules/@onekeyfe/hwk-',
];

function isVendorModule(moduleKey, env = process.env) {
  if (!moduleKey.startsWith('node_modules/')) {
    return false;
  }
  if (
    env.ONEKEY_DEV_VENDOR_EXCLUDE_HARDWARE === 'true' &&
    HARDWARE_SDK_MODULE_PREFIXES.some((prefix) => moduleKey.startsWith(prefix))
  ) {
    return false;
  }
  return true;
}

function getTransformationEnvironment(env) {
  const result = Object.fromEntries(
    Object.keys(transformationEnvironment).map((key) => [
      key,
      env[key] ?? null,
    ]),
  );
  if (env.ONEKEY_DEV_VENDOR_EXCLUDE_HARDWARE === 'true') {
    result.ONEKEY_DEV_VENDOR_EXCLUDE_HARDWARE = 'true';
  }
  return result;
}

module.exports = {
  OCI_ARTIFACT_TYPE,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  NATIVE_CONTRACT_VERSION,
  NATIVE_LOADER_PROTOCOL_VERSION,
  RELEASE_ASSET_PREFIX,
  RELEASE_ATTESTATION_BUNDLE_NAME,
  RELEASE_SCHEMA_VERSION,
  SCHEMA_VERSION,
  SHELL_BUILD_RULES_VERSION,
  SOURCE_REPOSITORY,
  STRATEGY_VERSION,
  applyTransformationEnvironment,
  commonBytecodeName: 'common.hbc',
  commonSourceName: 'common.js',
  fingerprintDirectories: ['packages/components/colors'],
  fingerprintFiles,
  fingerprintOptionalFiles: [],
  metroLockfileExtraSeeds,
  metroLockfileWorkspaceManifests,
  nativeContractDependencies,
  nativeContractDirectories,
  nativeContractFiles,
  nativeIconResourceDirectories,
  nativeShellLockfileBuildSeeds,
  getTransformationEnvironment,
  isVendorModule,
  outputRoot(projectRoot, env = process.env) {
    const directoryName =
      env.ONEKEY_DEV_VENDOR_EXCLUDE_HARDWARE === 'true'
        ? 'out-dir-bundle/dev-vendor-no-hw'
        : 'out-dir-bundle/dev-vendor';
    return path.resolve(projectRoot, directoryName);
  },
  releaseFingerprintFiles: [
    '.github/workflows/metro-dev-prebundle.yml',
    'apps/mobile/bundle-registry/metro-dev-prebundle-trusted-root.jsonl',
    'apps/mobile/scripts/metro-dev-prebundle.js',
  ],
  releaseTagPrefix: `${RELEASE_ASSET_PREFIX}-v${RELEASE_SCHEMA_VERSION}`,
  shellInputDirectories,
  shellInputFiles,
  shellInputIgnoredDirectories: [
    'apps/mobile/android/app/src/androidTest',
    'apps/mobile/android/app/src/detox',
    'apps/mobile/android/app/src/google',
    'apps/mobile/android/app/src/huawei',
    'apps/mobile/android/app/src/release',
    'apps/mobile/android/app/src/main/assets/web-embed',
    'apps/mobile/ios/OneKeyWallet/web-embed',
  ],
};
