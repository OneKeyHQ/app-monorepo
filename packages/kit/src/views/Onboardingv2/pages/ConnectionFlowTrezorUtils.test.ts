import { EHardwareTransportType } from '@onekeyhq/shared/types';

import {
  TREZOR_SCAN_MAX_TRY_COUNT,
  TREZOR_SCAN_POLL_INTERVAL_MS,
  getTrezorSearchTransportType,
  getTrezorTabSearchTransportType,
  shouldRequestTrezorWebUsbPermissionBeforeListing,
  shouldShowTrezorScanTimeout,
} from './ConnectionFlowTrezorUtils';

describe('ConnectionFlowTrezorUtils', () => {
  it('maps forced transport to third-party search transport', () => {
    expect(getTrezorSearchTransportType(EHardwareTransportType.BLE)).toBe(
      'ble',
    );
    expect(
      getTrezorSearchTransportType(EHardwareTransportType.DesktopWebBle),
    ).toBe('ble');
    expect(
      getTrezorSearchTransportType(EHardwareTransportType.WEBUSB),
    ).toBeUndefined();
    expect(
      getTrezorSearchTransportType(EHardwareTransportType.Bridge),
    ).toBeUndefined();
    expect(getTrezorSearchTransportType(undefined)).toBeUndefined();
  });

  it('isolates desktop BLE discovery from the USB tab', () => {
    expect(
      getTrezorTabSearchTransportType({
        isSupportDesktopBle: true,
        isBle: false,
        forceTransportType: undefined,
      }),
    ).toBe('usb');
    expect(
      getTrezorTabSearchTransportType({
        isSupportDesktopBle: true,
        isBle: true,
        forceTransportType: undefined,
      }),
    ).toBe('ble');
    expect(
      getTrezorTabSearchTransportType({
        isSupportDesktopBle: false,
        isBle: false,
        forceTransportType: EHardwareTransportType.BLE,
      }),
    ).toBe('ble');
  });

  it('requests WebUSB permission before listing only when the platform needs a picker', () => {
    expect(
      shouldRequestTrezorWebUsbPermissionBeforeListing({
        isDesktop: false,
        isExtension: true,
        isWeb: true,
      }),
    ).toBe(true);

    expect(
      shouldRequestTrezorWebUsbPermissionBeforeListing({
        isDesktop: true,
        isExtension: false,
        isWeb: false,
      }),
    ).toBe(false);

    expect(
      shouldRequestTrezorWebUsbPermissionBeforeListing({
        isDesktop: false,
        isExtension: false,
        isWeb: true,
      }),
    ).toBe(true);

    expect(
      shouldRequestTrezorWebUsbPermissionBeforeListing({
        isDesktop: false,
        isExtension: false,
        isWeb: false,
      }),
    ).toBe(false);
  });

  it('keeps Trezor scan bounded and only times out when no device is found', () => {
    expect(TREZOR_SCAN_MAX_TRY_COUNT).toBe(14);
    expect(TREZOR_SCAN_POLL_INTERVAL_MS).toBe(1500);

    expect(
      shouldShowTrezorScanTimeout({
        pollsCompleted: TREZOR_SCAN_MAX_TRY_COUNT - 1,
        deviceCount: 0,
      }),
    ).toBe(false);

    expect(
      shouldShowTrezorScanTimeout({
        pollsCompleted: TREZOR_SCAN_MAX_TRY_COUNT,
        deviceCount: 0,
      }),
    ).toBe(true);

    expect(
      shouldShowTrezorScanTimeout({
        pollsCompleted: TREZOR_SCAN_MAX_TRY_COUNT,
        deviceCount: 1,
      }),
    ).toBe(false);
  });
});
