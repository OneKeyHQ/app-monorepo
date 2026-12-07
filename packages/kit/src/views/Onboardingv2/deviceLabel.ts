import { EDeviceType } from '@onekeyfe/hd-shared';

export const getDeviceLabel = (
  deviceTypeItems: EDeviceType[],
  separator = '/',
) => {
  const labels = deviceTypeItems.map((deviceType) => {
    switch (deviceType) {
      // Both Pro generations share the OneKey Pro copy.
      case EDeviceType.Pro:
      case EDeviceType.Pro2:
        return 'OneKey Pro';
      case EDeviceType.Neo:
        return 'OneKey Neo';
      case EDeviceType.Classic:
        return 'OneKey Classic';
      case EDeviceType.Classic1s:
        return 'OneKey Classic 1S';
      case EDeviceType.Classic2:
        return 'OneKey Classic 2';
      case EDeviceType.ClassicPure:
        return '1S Pure';
      case EDeviceType.Mini:
        return 'OneKey Mini';
      case EDeviceType.Touch:
        return 'OneKey Touch';
      default:
        return deviceType;
    }
  });
  return Array.from(new Set(labels)).join(separator);
};
