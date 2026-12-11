import { isMockHardwareEnabled } from '../../config/demoMockConfig';

import { getMockHardwareSDKFactory } from './mockRegistry';

import type { EHardwareTransportType } from '../../../types';
import type { CoreApi, UsbDeviceIdentity } from '@onekeyfe/hd-core';

export const probeUsbDeviceIdentities = (_params: {
  commType: UsbDeviceIdentity['commType'];
}): Promise<UsbDeviceIdentity[]> => Promise.resolve([]);

export const importHardwareSDK = async (): Promise<CoreApi> => {
  if (isMockHardwareEnabled()) {
    const factory = getMockHardwareSDKFactory();
    if (factory) {
      return factory();
    }
  }
  return (await import('@onekeyfe/hd-ble-sdk'))
    .default as unknown as Promise<CoreApi>;
};

export const importHardwareSDKLowLevel = async (
  _hardwareTransportType?: EHardwareTransportType,
) => Promise.resolve(undefined);
