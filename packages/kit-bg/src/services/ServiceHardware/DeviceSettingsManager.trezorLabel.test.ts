import { EDeviceType } from '@onekeyfe/hd-shared';
import { HardwareErrorCode, type Response } from '@onekeyfe/hwk-adapter-core';

import { convertThirdPartyDeviceError } from '@onekeyhq/shared/src/errors/utils/thirdPartyDeviceErrorUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import localDb from '../../dbs/local/localDb';

import { DeviceSettingsManager } from './DeviceSettingsManager';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { IDBDevice, IDBWallet } from '../../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/utils/deviceHomeScreenUtils', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/utils/deviceUtils', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getWalletDevice: jest.fn(),
    getWallet: jest.fn(),
    updateDevice: jest.fn(),
    updateThirdPartyDeviceFeatures: jest.fn(),
    getWalletSafe: jest.fn(),
  },
}));

const mockGetWallet = jest.spyOn(localDb, 'getWallet');
const mockGetWalletDevice = jest.spyOn(localDb, 'getWalletDevice');
const mockGetWalletSafe = jest.spyOn(localDb, 'getWalletSafe');
const mockUpdateDevice = jest.spyOn(localDb, 'updateDevice');
const mockUpdateFeatures = jest.spyOn(
  localDb,
  'updateThirdPartyDeviceFeatures',
);

const walletId = 'hw--trezor-label';
const deviceId = 'TEST-TREZOR-ID';
const editParams = { walletId, refresh: true };

function buildDevice(transport: 'usb' | 'ble'): IDBDevice {
  return {
    id: 'db-trezor-label',
    connectId: '',
    deviceId,
    name: 'Old device name',
    vendor: EHardwareVendor.trezor,
    deviceType: EDeviceType.Unknown,
    featuresInfo: { device_id: deviceId, label: 'A' },
    settings: { vendor: EHardwareVendor.trezor, vendorModel: 'T3W1' },
    ...(transport === 'usb'
      ? { usbConnectId: 'test-usb' }
      : { bleConnectId: 'test-ble' }),
  } as IDBDevice;
}

function buildManager(
  device: IDBDevice,
  response: Response<Record<string, unknown>>,
) {
  mockGetWalletDevice.mockResolvedValue(device);
  mockGetWallet.mockResolvedValue({ id: walletId } as IDBWallet);
  const getFeatures = jest.fn(async () => response);
  const getAdapterForVendor = jest.fn(async () => ({
    hw: { getFeatures },
  }));
  const withHardwareProcessing = jest.fn(
    async (action: () => Promise<unknown>) => action(),
  );
  const manager = new DeviceSettingsManager({
    backgroundApi: {
      serviceThirdPartyHardware: { getAdapterForVendor },
      serviceHardwareUI: { withHardwareProcessing },
    } as unknown as IBackgroundApi,
  });
  return { manager, getFeatures, withHardwareProcessing };
}

describe('reading a Trezor label to edit it', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(['usb', 'ble'] as const)(
    'reads the current %s label once for the saved device',
    async (transport) => {
      const { manager, getFeatures, withHardwareProcessing } = buildManager(
        buildDevice(transport),
        { success: true, payload: { device_id: deviceId, label: 'B' } },
      );

      await expect(manager.getDeviceLabel(editParams)).resolves.toBe('B');

      expect(mockGetWallet).toHaveBeenCalledWith({
        walletId,
        withoutRefill: true,
      });
      expect(withHardwareProcessing).toHaveBeenCalledTimes(1);
      expect(getFeatures).toHaveBeenCalledTimes(1);
      expect(getFeatures).toHaveBeenCalledWith(
        `test-${transport}`,
        expect.objectContaining({
          refresh: true,
          expectedDeviceIdentity: {
            vendor: 'trezor',
            type: 'deviceId',
            value: deviceId,
          },
          knownConnections: [{ transport, connectId: `test-${transport}` }],
          allowDeviceSelection: false,
        }),
      );
      expect(mockUpdateDevice).not.toHaveBeenCalled();
      expect(mockUpdateFeatures).not.toHaveBeenCalled();
      expect(mockGetWalletSafe).not.toHaveBeenCalled();
    },
  );

  it('preserves the cached read for existing callers', async () => {
    const { manager, getFeatures } = buildManager(buildDevice('usb'), {
      success: true,
      payload: { device_id: deviceId, label: 'B' },
    });

    await expect(manager.getDeviceLabel({ walletId })).resolves.toBe('A');
    expect(getFeatures).not.toHaveBeenCalled();
    expect(mockGetWallet).not.toHaveBeenCalled();
  });

  it('prefills an empty fresh label instead of the cached label', async () => {
    const { manager } = buildManager(buildDevice('ble'), {
      success: true,
      payload: { device_id: deviceId, label: '' },
    });

    await expect(manager.getDeviceLabel(editParams)).resolves.toBe('');
  });

  it.each([
    HardwareErrorCode.DeviceDisconnected,
    HardwareErrorCode.DeviceMismatch,
    HardwareErrorCode.UserAborted,
  ])(
    'preserves the SDK failure %s without retry or cached fallback',
    async (code) => {
      const payload = { code, error: 'Device label read failed' };
      const { manager, getFeatures } = buildManager(buildDevice('usb'), {
        success: false,
        payload,
      });

      await expect(manager.getDeviceLabel(editParams)).rejects.toThrow(
        convertThirdPartyDeviceError(payload, {
          vendor: EHardwareVendor.trezor,
        }),
      );
      expect(getFeatures).toHaveBeenCalledTimes(1);
      expect(mockUpdateDevice).not.toHaveBeenCalled();
      expect(mockUpdateFeatures).not.toHaveBeenCalled();
    },
  );
});
