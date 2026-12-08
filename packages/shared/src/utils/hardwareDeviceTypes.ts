import { EDeviceType } from '@onekeyfe/hd-shared';

import type { IDeviceType } from '@onekeyfe/hd-core';

export const NEO_DEVICE_TYPE = EDeviceType.Neo;
export const CLASSIC2_DEVICE_TYPE = EDeviceType.Classic2;

export function isProtocolV2ProductType(
  deviceType: IDeviceType | string | null | undefined,
): boolean {
  return (
    deviceType === EDeviceType.Pro2 ||
    deviceType === NEO_DEVICE_TYPE ||
    deviceType === CLASSIC2_DEVICE_TYPE
  );
}

export function supportsHardwareQrWallet(
  deviceType: IDeviceType | string | null | undefined,
): boolean {
  return deviceType === EDeviceType.Pro || deviceType === EDeviceType.Pro2;
}

export function resolveQrWalletDeviceType({
  deviceName,
  deviceType,
}: {
  deviceName?: string;
  deviceType?: IDeviceType;
}): IDeviceType {
  if (deviceType === EDeviceType.Pro || deviceType === EDeviceType.Pro2) {
    return deviceType;
  }

  if (
    deviceName?.startsWith('OneKey Pro2') ||
    deviceName?.startsWith('OneKey Pro 2')
  ) {
    return EDeviceType.Pro2;
  }

  return EDeviceType.Pro;
}
