import { EDeviceType } from '@onekeyfe/hd-shared';
import semver from 'semver';

import platformEnv from '../platformEnv';

import type { DeviceState } from '@onekeyfe/hd-core';

export function isClassic2PortfolioTestDevice(state?: DeviceState): boolean {
  const firmware = state?.versions?.firmware;
  // This prototype has a label in DeviceState but no registered product ID.
  // Use it only for the Android portfolio test. The SDK checks live support
  // for both portfolio commands before writing to the device.
  return Boolean(
    platformEnv.isNativeAndroid &&
    state?.protocol === 'V2' &&
    state.identity?.deviceType === EDeviceType.Unknown &&
    state.identity.vendor === 'onekey.so' &&
    state.identity.label === 'OneKey Classic2' &&
    firmware &&
    semver.valid(firmware) &&
    !semver.prerelease(firmware) &&
    semver.gte(firmware, '1.0.3'),
  );
}
