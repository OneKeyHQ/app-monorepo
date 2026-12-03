import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHardwareTransportType } from '@onekeyhq/shared/types';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';

import { HardwareConnectionManager } from './HardwareConnectionManager';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: true,
    isSupportDesktopBle: true,
    isNative: false,
    isExtension: false,
    isWeb: false,
  },
}));

jest.mock('../../states/jotai/atoms/desktopBluetooth', () => ({
  desktopBluetoothAtom: {
    get: jest.fn().mockResolvedValue({}),
    set: jest.fn().mockResolvedValue(undefined),
  },
  hardwareForceTransportAtom: {
    get: jest.fn().mockResolvedValue({ forceTransportType: null }),
    set: jest.fn().mockResolvedValue(undefined),
  },
}));

const TREZOR_MODEL_T_USB = {
  vendorId: 0x12_09,
  productId: 0x53_c1,
  manufacturerName: 'SatoshiLabs',
  productName: 'TREZOR',
  serialNumber: 'TREZOR_T_001',
};

const ONEKEY_SHARED_VID_PID_USB = {
  vendorId: 0x12_09,
  productId: 0x53_c1,
  manufacturerName: 'OneKey',
  productName: 'OneKey Classic',
  serialNumber: 'ONEKEY_001',
};

function createConnectionManager() {
  HardwareConnectionManager.resetInstance();
  return HardwareConnectionManager.getInstance({
    backgroundApi: {
      serviceDevSetting: {
        getDevSetting: jest.fn().mockResolvedValue({
          settings: { usbCommunicationMode: 'webusb' },
        }),
      },
      serviceSetting: {
        getHardwareTransportType: jest
          .fn()
          .mockResolvedValue(EHardwareTransportType.WEBUSB),
      },
    } as unknown as IBackgroundApi,
  });
}

describe('HardwareConnectionManager WebUSB Trezor isolation (OK-56529)', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator',
  );

  afterEach(() => {
    HardwareConnectionManager.resetInstance();
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      delete (globalThis as { navigator?: Navigator }).navigator;
    }
    jest.restoreAllMocks();
  });

  function mockWebUsbDevices(devices: unknown[]) {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        usb: {
          getDevices: jest.fn().mockResolvedValue(devices),
        },
      },
    });
  }

  it('ignores Trezor Model T sharing 0x1209:0x53c1 in detectWebUSBAvailability', async () => {
    expect(platformEnv.isSupportDesktopBle).toBe(true);
    mockWebUsbDevices([TREZOR_MODEL_T_USB]);
    const manager = createConnectionManager();

    await expect(manager.detectWebUSBAvailability()).resolves.toBe(false);
    await expect(
      manager.detectWebUSBAvailability(TREZOR_MODEL_T_USB.serialNumber),
    ).resolves.toBe(false);
  });

  it('allows BLE fallback instead of locking WEBUSB when only Trezor Model T is connected', async () => {
    mockWebUsbDevices([TREZOR_MODEL_T_USB]);
    const manager = createConnectionManager();
    const detectBluetoothAvailability = jest
      .spyOn(manager, 'detectBluetoothAvailability')
      .mockResolvedValue(true);

    await expect(
      manager.shouldSwitchTransportType({
        connectId: 'ONEKEY_BLE_ID',
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      }),
    ).resolves.toMatchObject({
      shouldSwitch: true,
      targetType: EHardwareTransportType.DesktopWebBle,
    });
    expect(detectBluetoothAvailability).toHaveBeenCalled();
  });

  it('still detects a real OneKey device sharing 0x1209:0x53c1 alongside Trezor Model T', async () => {
    mockWebUsbDevices([TREZOR_MODEL_T_USB, ONEKEY_SHARED_VID_PID_USB]);
    const manager = createConnectionManager();

    await expect(manager.detectWebUSBAvailability()).resolves.toBe(true);
    await expect(
      manager.detectWebUSBAvailability(ONEKEY_SHARED_VID_PID_USB.serialNumber),
    ).resolves.toBe(true);
    await expect(
      manager.detectWebUSBAvailability(TREZOR_MODEL_T_USB.serialNumber),
    ).resolves.toBe(false);
  });
});
