import type { EHardwareTransportType } from '../../../types';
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

export const importHardwareSDK = async (_params: {
  hardwareTransportType?: EHardwareTransportType;
}): Promise<CoreApi> =>
  (await import('@onekeyfe/hd-common-connect-sdk')).default;

export const importHardwareSDKLowLevel = async (
  _hardwareTransportType?: EHardwareTransportType,
): Promise<LowLevelCoreApi> =>
  (await import('@onekeyfe/hd-common-connect-sdk')).HardwareSDKLowLevel;
