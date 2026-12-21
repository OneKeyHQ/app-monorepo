import {
  androidEmulator,
  androidPlatform,
} from '@react-native-harness/platform-android';
import {
  applePlatform,
  appleSimulator,
} from '@react-native-harness/platform-apple';

import {
  resolveHarnessTargetConfig,
  resolveTargetPlatform,
} from './harness/harnessTarget.mjs';

// Override defaults via environment variables:
//   HARNESS_PLATFORM     - default runner ('ios' | 'android', default: 'ios');
//                          overridden by CLI --harnessRunner
//   HARNESS_IOS_DEVICE   - iOS simulator name (default: 'iPhone 17 Pro')
//   HARNESS_IOS_VERSION  - iOS version (default: '26.2')
//   HARNESS_ANDROID_AVD  - Android AVD name (default: 'Pixel_7_API_35')
//   HARNESS_ANDROID_API  - Android API level (default: 35)
const { iosDevice, iosVersion, androidAvd, androidApi } =
  resolveHarnessTargetConfig(process.env);
const defaultRunner = resolveTargetPlatform(process.env, process.argv);

/** @type {import('react-native-harness').Config} */
const config = {
  entryPoint: './index.ts',
  appRegistryComponentName: 'main',
  runners: [
    applePlatform({
      name: 'ios',
      device: appleSimulator(iosDevice, iosVersion),
      bundleId: 'so.onekey.wallet',
    }),
    androidPlatform({
      name: 'android',
      device: androidEmulator(androidAvd, {
        apiLevel: androidApi,
        profile: 'pixel_7',
      }),
      bundleId: 'so.onekey.app.wallet',
      activityName: '.StandardLauncher',
    }),
  ],
  defaultRunner,
  forwardClientLogs: true,
  bridgeTimeout: 1_200_000,
  bundleStartTimeout: 120_000,
  maxAppRestarts: 3,
  resetEnvironmentBetweenTestFiles: true,
};

export default config;
