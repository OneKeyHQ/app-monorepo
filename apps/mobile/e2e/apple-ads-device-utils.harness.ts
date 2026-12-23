import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import { Platform } from 'react-native';
import { expect, test } from 'react-native-harness';

const testOnAndroid = Platform.OS === 'android' ? test : test.skip;
const testOnIOS = Platform.OS === 'ios' ? test : test.skip;

testOnAndroid(
  'DeviceUtils resolves Apple Ads attribution to undefined on Android',
  async () => {
    const token = await ReactNativeDeviceUtils.getAppleAdsAttributionToken();
    expect(token).toBeUndefined();
  },
);

testOnIOS(
  'DeviceUtils resolves installer and installation time on iOS simulator',
  async () => {
    const installer =
      await ReactNativeDeviceUtils.getInstallerPackageNameAsync();
    expect(installer).toBe('unknown');

    const installedAt = await ReactNativeDeviceUtils.getInstallationTime();
    expect(Number.isFinite(installedAt)).toBe(true);
    expect(installedAt).toBeGreaterThan(0);
  },
);
