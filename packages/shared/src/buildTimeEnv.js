// used in babel config so must be commonjs format
// can only access "process.env" here as it would be shared between buildtime and runtime
// Jest sets NODE_ENV=test. Do not check JEST_WORKER_ID: Metro runs Babel in
// jest-worker threads that set it, which inlined `platformEnv.isJest` as true.
const isJest = process.env.NODE_ENV === 'test';

const isDev = process.env.NODE_ENV !== 'production';
const isProduction = process.env.NODE_ENV === 'production';

const isWeb = process.env.ONEKEY_PLATFORM === 'web';
const isWebEmbed = process.env.ONEKEY_PLATFORM === 'web-embed';
const isDesktop = process.env.ONEKEY_PLATFORM === 'desktop';
const isExtension = process.env.ONEKEY_PLATFORM === 'ext';
const isNative = process.env.ONEKEY_PLATFORM === 'app';

const isExtChrome = process.env.EXT_CHANNEL === 'chrome';
const isExtFirefox = process.env.EXT_CHANNEL === 'firefox';
const isExtEdge = process.env.EXT_CHANNEL === 'edge';

const isE2E = process.env.E2E_MODE === 'true';
const isLocalDevelopmentBuild =
  (process.env.NODE_ENV === undefined ||
    process.env.NODE_ENV === '' ||
    process.env.NODE_ENV === 'development') &&
  !process.env.CI &&
  !process.env.EAS_BUILD &&
  !isE2E;

const enablePerfMonitor = process.env.PERF_MONITOR_ENABLED === '1';
const enableNativeBackgroundThread =
  process.env.ENABLE_NATIVE_BACKGROUND_THREAD === 'true';

module.exports = {
  isJest,
  isDev,
  isProduction,
  isLocalDevelopmentBuild,
  isWeb,
  isWebEmbed,
  isDesktop,
  isExtension,
  isNative,
  isExtChrome,
  isExtFirefox,
  isExtEdge,
  isE2E,
  enablePerfMonitor,
  enableNativeBackgroundThread,
};
