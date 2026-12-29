import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EHardwareCallContext,
  EHardwareVendor,
} from '@onekeyhq/shared/types/device';

import localDb from '../../dbs/local/localDb';
import { vaultFactory } from '../../vaults/factory';

import ServiceBatchCreateAccount from './ServiceBatchCreateAccount';

import type { IDBDevice } from '../../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    AccountUpdate: 'AccountUpdate',
    BatchCreateAccount: 'BatchCreateAccount',
    SDKGetAllNetworkAddressesStart: 'SDKGetAllNetworkAddressesStart',
  },
  appEventBus: {
    on: jest.fn(),
    off: jest.fn(),
    emit: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    hardware: {
      sdkLog: {
        consoleLog: jest.fn(),
        log: jest.fn(),
      },
    },
    account: {
      batchCreatePerf: new Proxy(
        {},
        {
          get: () => jest.fn(),
        },
      ),
    },
  },
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getAllDevices: jest.fn().mockResolvedValue({ devices: [] }),
    getDeviceByQuery: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../vaults/factory', () => ({
  vaultFactory: {
    getWalletOnlyVault: jest.fn(),
  },
}));

describe('ServiceBatchCreateAccount OneKey connectId fallback', () => {
  const originalIsNative = platformEnv.isNative;

  beforeEach(() => {
    jest.clearAllMocks();
    (platformEnv as { isNative: boolean | undefined }).isNative = false;
    jest.mocked(localDb).getAllDevices.mockResolvedValue({ devices: [] });
    jest.mocked(localDb).getDeviceByQuery.mockResolvedValue(undefined);
    jest.mocked(vaultFactory.getWalletOnlyVault).mockResolvedValue({
      keyring: {
        buildHwAllNetworkPrepareAccountsParams: jest.fn().mockResolvedValue({
          network: 'evm',
          path: "m/44'/60'/0'/0/0",
        }),
      },
    } as never);
  });

  afterEach(() => {
    (platformEnv as { isNative: boolean | undefined }).isNative =
      originalIsNative;
  });

  function buildService(dbDevice: Partial<IDBDevice>) {
    const allNetworkGetAddress = jest.fn().mockResolvedValue({
      success: true,
      payload: [
        {
          path: "m/44'/60'/0'/0/0",
          network: 'evm',
          success: true,
          payload: { address: '0x1234' },
        },
      ],
    });
    const getSDKInstance = jest.fn().mockResolvedValue({
      allNetworkGetAddress,
    });
    const getCompatibleConnectId = jest.fn(
      async ({ connectId }: { connectId?: string }) => {
        if (!connectId) {
          throw new OneKeyLocalError('connectId is required');
        }
        return connectId;
      },
    );
    const service = new ServiceBatchCreateAccount({
      backgroundApi: {
        serviceAccount: {
          getWalletDeviceParams: jest.fn().mockResolvedValue({
            dbDevice: {
              id: 'db-device-1',
              vendor: EHardwareVendor.onekey,
              deviceId: 'C1S_DEVICE_ID',
              ...dbDevice,
            },
            deviceCommonParams: {
              passphraseState: 'hidden-state',
              useEmptyPassphrase: false,
            },
          }),
        },
        serviceNetwork: {
          getDeriveInfoOfNetwork: jest.fn().mockResolvedValue({
            template: "m/44'/60'/0'/0/$index$",
            addressEncoding: undefined,
          }),
        },
        serviceHardware: {
          getSDKInstance,
          getCompatibleConnectId,
        },
        serviceHardwareUI: {
          withHardwareProcessing: async (fn: () => Promise<unknown>) => fn(),
        },
      },
    });
    return {
      service,
      getSDKInstance,
      getCompatibleConnectId,
      allNetworkGetAddress,
    };
  }

  it('recovers a corrupted hidden-wallet record with empty connectId using usbConnectId/uuid on desktop', async () => {
    const {
      service,
      getSDKInstance,
      getCompatibleConnectId,
      allNetworkGetAddress,
    } = buildService({
      connectId: '',
      usbConnectId: 'C1S_SERIAL_1',
      uuid: 'C1S_SERIAL_1',
    });

    await service.getHwAllNetworkPrepareAccountsResponse({
      walletId: 'hw-db-device-1--hidden-state',
      hideCheckingDeviceLoading: false,
      excludedIndexes: undefined,
      indexes: [0],
      networksParams: [
        {
          walletId: 'hw-db-device-1--hidden-state',
          networkId: 'evm--1',
          deriveType: 'default',
        },
      ],
    });

    expect(getSDKInstance).toHaveBeenCalledWith({
      connectId: 'C1S_SERIAL_1',
    });
    expect(getCompatibleConnectId).toHaveBeenCalledWith({
      connectId: 'C1S_SERIAL_1',
      featuresDeviceId: 'C1S_DEVICE_ID',
      hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
    });
    expect(allNetworkGetAddress).toHaveBeenCalledWith(
      'C1S_SERIAL_1',
      'C1S_DEVICE_ID',
      expect.any(Object),
    );
  });

  it('still propagates connectId is required when every transport and serial field is missing', async () => {
    const { service, getCompatibleConnectId } = buildService({
      connectId: '',
      usbConnectId: undefined,
      bleConnectId: undefined,
      uuid: '',
    });

    await expect(
      service.getHwAllNetworkPrepareAccountsResponse({
        walletId: 'hw-db-device-1--hidden-state',
        hideCheckingDeviceLoading: false,
        excludedIndexes: undefined,
        indexes: [0],
        networksParams: [
          {
            walletId: 'hw-db-device-1--hidden-state',
            networkId: 'evm--1',
            deriveType: 'default',
          },
        ],
      }),
    ).rejects.toThrow('connectId is required');

    expect(getCompatibleConnectId).toHaveBeenCalledWith({
      connectId: '',
      featuresDeviceId: 'C1S_DEVICE_ID',
      hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
    });
  });

  it('rejects a synthesized serial owned by a different post-wipe deviceId instead of routing to the other identity', async () => {
    const preWipeRow = {
      id: 'db-stale-pre-wipe',
      vendor: EHardwareVendor.onekey,
      deviceId: 'old-id',
      connectId: '',
      usbConnectId: undefined,
      bleConnectId: undefined,
      uuid: 'SN-1',
      deviceStateInfo: {
        protocol: 'V1',
        identity: { deviceId: 'old-id', serialNo: 'SN-1' },
        status: { mode: 'normal' },
      },
    } as unknown as IDBDevice;
    const postWipeRow = {
      id: 'db-live-post-wipe',
      vendor: EHardwareVendor.onekey,
      deviceId: 'new-id',
      connectId: 'SN-1',
      usbConnectId: 'SN-1',
      bleConnectId: 'BLE-NEW',
      uuid: 'SN-1',
    } as unknown as IDBDevice;
    jest.mocked(localDb).getAllDevices.mockResolvedValue({
      devices: [preWipeRow, postWipeRow],
    });

    const {
      service,
      getSDKInstance,
      getCompatibleConnectId,
      allNetworkGetAddress,
    } = buildService(preWipeRow);

    await expect(
      service.getHwAllNetworkPrepareAccountsResponse({
        walletId: 'hw-db-stale-pre-wipe',
        hideCheckingDeviceLoading: false,
        excludedIndexes: undefined,
        indexes: [0],
        networksParams: [
          {
            walletId: 'hw-db-stale-pre-wipe',
            networkId: 'evm--1',
            deriveType: 'default',
          },
        ],
      }),
    ).rejects.toThrow('connectId is required');

    expect(getSDKInstance).toHaveBeenCalledWith({ connectId: '' });
    expect(getCompatibleConnectId).toHaveBeenCalledWith({
      connectId: '',
      featuresDeviceId: 'old-id',
      hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
    });
    expect(allNetworkGetAddress).not.toHaveBeenCalled();
  });

  it('recovers an unclaimed synthesized serial for a single corrupted row without transport aliases', async () => {
    const corruptedRow = {
      id: 'db-corrupted-orphan',
      vendor: EHardwareVendor.onekey,
      deviceId: 'live-id',
      connectId: '',
      usbConnectId: undefined,
      bleConnectId: undefined,
      uuid: 'SN-1',
      deviceStateInfo: {
        protocol: 'V1',
        identity: { deviceId: 'live-id', serialNo: 'SN-1' },
        status: { mode: 'normal' },
      },
    } as unknown as IDBDevice;
    jest.mocked(localDb).getAllDevices.mockResolvedValue({
      devices: [corruptedRow],
    });

    const {
      service,
      getSDKInstance,
      getCompatibleConnectId,
      allNetworkGetAddress,
    } = buildService(corruptedRow);

    await service.getHwAllNetworkPrepareAccountsResponse({
      walletId: 'hw-db-corrupted-orphan--hidden-state',
      hideCheckingDeviceLoading: false,
      excludedIndexes: undefined,
      indexes: [0],
      networksParams: [
        {
          walletId: 'hw-db-corrupted-orphan--hidden-state',
          networkId: 'evm--1',
          deriveType: 'default',
        },
      ],
    });

    expect(getSDKInstance).toHaveBeenCalledWith({ connectId: 'SN-1' });
    expect(getCompatibleConnectId).toHaveBeenCalledWith({
      connectId: 'SN-1',
      featuresDeviceId: 'live-id',
      hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      isSynthesizedConnectId: true,
    });
    expect(allNetworkGetAddress).toHaveBeenCalledWith(
      'SN-1',
      'live-id',
      expect.any(Object),
    );
  });
});
