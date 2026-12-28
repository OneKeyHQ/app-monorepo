import { EHardwareTransportType } from '@onekeyhq/shared/types';

export {
  TREZOR_SCAN_MAX_TRY_COUNT,
  TREZOR_SCAN_POLL_INTERVAL_MS,
  shouldShowTrezorScanTimeout,
} from '../../../components/Hardware/trezorScanUtils';

export function getTrezorSearchTransportType(
  forceTransportType: EHardwareTransportType | undefined,
): 'usb' | 'ble' | undefined {
  if (
    forceTransportType === EHardwareTransportType.BLE ||
    forceTransportType === EHardwareTransportType.DesktopWebBle
  ) {
    return 'ble';
  }

  if (
    forceTransportType === EHardwareTransportType.WEBUSB ||
    forceTransportType === EHardwareTransportType.Bridge
  ) {
    return undefined;
  }

  return undefined;
}

export function getTrezorTabSearchTransportType({
  isSupportDesktopBle,
  isBle,
  forceTransportType,
}: {
  isSupportDesktopBle: boolean;
  isBle: boolean;
  forceTransportType: EHardwareTransportType | undefined;
}): 'usb' | 'ble' | undefined {
  if (isSupportDesktopBle) {
    return isBle ? 'ble' : 'usb';
  }
  return getTrezorSearchTransportType(forceTransportType);
}

export function shouldRequestTrezorWebUsbPermissionBeforeListing({
  isDesktop,
  isExtension,
  isWeb,
}: {
  isDesktop: boolean;
  isExtension: boolean;
  isWeb: boolean;
}) {
  return isExtension || (isWeb && !isDesktop);
}
