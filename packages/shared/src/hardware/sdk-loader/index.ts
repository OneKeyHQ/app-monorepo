import { EHardwareTransportType } from '../../../types';
import { isMockHardwareEnabled } from '../../config/demoMockConfig';

import { getMockHardwareSDKFactory } from './mockRegistry';

import type {
  CoreApi,
  LowLevelCoreApi,
  UsbDeviceIdentity,
} from '@onekeyfe/hd-core';

export const probeUsbDeviceIdentities = async (params: {
  commType: UsbDeviceIdentity['commType'];
}): Promise<UsbDeviceIdentity[]> =>
  (await import('@onekeyfe/hd-common-connect-sdk')).probeUsbDeviceIdentities(
    params,
  );

export const importHardwareSDK = async ({
  hardwareTransportType,
}: {
  hardwareTransportType?: EHardwareTransportType;
}): Promise<CoreApi> => {
  if (isMockHardwareEnabled()) {
    const factory = getMockHardwareSDKFactory();
    if (factory) {
      return factory();
    }
  }
  // Use hd-common-connect-sdk for both DesktopWebBle and WEBUSB
  // This allows direct WebUSB connection without needing bridge
  if (
    hardwareTransportType === EHardwareTransportType.DesktopWebBle ||
    hardwareTransportType === EHardwareTransportType.WEBUSB
  ) {
    return (await import('@onekeyfe/hd-common-connect-sdk')).default;
  }
  return (await import('@onekeyfe/hd-web-sdk')).default
    .HardwareSDKTopLevel as unknown as Promise<CoreApi>;
};

export const importHardwareSDKLowLevel = async (
  _hardwareTransportType?: EHardwareTransportType,
) =>
  (await import('@onekeyfe/hd-web-sdk')).default
    .HardwareSDKLowLevel as unknown as Promise<LowLevelCoreApi>;
