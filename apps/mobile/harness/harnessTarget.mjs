export const DEFAULT_HARNESS_RUNNER = 'ios';
export const DEFAULT_IOS_DEVICE = 'iPhone 17 Pro';
export const DEFAULT_IOS_VERSION = '26.2';
export const DEFAULT_ANDROID_AVD = 'Pixel_7_API_35';
export const DEFAULT_ANDROID_API = 35;

export function resolveHarnessTargetConfig(env = process.env) {
  return {
    iosDevice: (env.HARNESS_IOS_DEVICE || '').trim() || DEFAULT_IOS_DEVICE,
    iosVersion: (env.HARNESS_IOS_VERSION || '').trim() || DEFAULT_IOS_VERSION,
    androidAvd: (env.HARNESS_ANDROID_AVD || '').trim() || DEFAULT_ANDROID_AVD,
    androidApi: Number(env.HARNESS_ANDROID_API) || DEFAULT_ANDROID_API,
  };
}

export function resolveTargetPlatform(env = process.env, argv = process.argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      break;
    }
    if (
      arg === '--harnessRunner' &&
      typeof argv[i + 1] === 'string' &&
      !argv[i + 1].startsWith('-')
    ) {
      const value = argv[i + 1].trim().toLowerCase();
      if (value) {
        return value;
      }
      i += 1;
    } else if (arg.startsWith('--harnessRunner=')) {
      const value = arg.slice('--harnessRunner='.length).trim().toLowerCase();
      if (value) {
        return value;
      }
    }
  }
  const fromEnv = (env.HARNESS_PLATFORM || '').trim().toLowerCase();
  if (fromEnv) {
    return fromEnv;
  }
  return DEFAULT_HARNESS_RUNNER;
}
