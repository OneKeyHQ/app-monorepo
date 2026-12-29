import { DeviceNotSame } from '@onekeyhq/shared/src/errors/errors/hardwareErrors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHardwareTransportType } from '@onekeyhq/shared/types';
import {
  EHardwareCallContext,
  EHardwareVendor,
} from '@onekeyhq/shared/types/device';
import type { IOneKeyDeviceState } from '@onekeyhq/shared/types/device';

import localDb from '../../dbs/local/localDb';

import ServiceAccount from './ServiceAccount';

import type { IDBDevice } from '../../dbs/local/types';

jest.mock('../../states/jotai/atoms/desktopBluetooth', () => ({
  hardwareForceTransportAtom: {
    get: jest.fn().mockResolvedValue({ forceTransportType: undefined }),
  },
}));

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
    WalletUpdate: 'WalletUpdate',
  },
  appEventBus: {
    on: jest.fn(),
    off: jest.fn(),
    emit: jest.fn(),
  },
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    createHwWallet: jest.fn(),
    getAllDevices: jest.fn().mockResolvedValue({ devices: [] }),
    getDeviceByQuery: jest.fn().mockResolvedValue(undefined),
  },
}));

const SEEDED_STATE = {
  protocol: 'V1',
  identity: { deviceId: 'DEVICE_ID_1', serialNo: 'SERIAL_1' },
  status: { mode: 'normal' },
} as unknown as IOneKeyDeviceState;

function buildDbDevice(overrides: Partial<IDBDevice> = {}): IDBDevice {
  return {
    id: 'device-db-id',
    connectId: 'CONNECT_ID_1',
    deviceId: 'DEVICE_ID_1',
    vendor: EHardwareVendor.onekey,
    ...overrides,
  } as unknown as IDBDevice;
}

function buildService({
  dbDevice,
  callOrder,
  seededState = SEEDED_STATE,
  latestDbDevice,
  currentTransportType,
  settingTransportType,
}: {
  dbDevice: IDBDevice;
  callOrder: string[];
  seededState?: IOneKeyDeviceState;
  latestDbDevice?: Partial<IDBDevice>;
  currentTransportType?: EHardwareTransportType;
  settingTransportType?: EHardwareTransportType;
}) {
  const getDeviceStateMock = jest.fn().mockImplementation(() => {
    callOrder.push('getDeviceState');
    return Promise.resolve(seededState);
  });
  const getPassphraseStateMock = jest.fn().mockImplementation(() => {
    callOrder.push('getPassphraseState');
    return Promise.resolve('passphrase-state-1');
  });
  const waitForDeviceStateSyncMock = jest.fn().mockImplementation(() => {
    callOrder.push('waitForDeviceStateSync');
    return Promise.resolve();
  });
  const getDeviceByConnectIdMock = jest.fn().mockResolvedValue(latestDbDevice);
  const getCompatibleConnectIdMock = jest
    .fn()
    .mockResolvedValue('CONNECT_ID_1');
  const service = new ServiceAccount({
    backgroundApi: {
      serviceHardware: {
        getCompatibleConnectId: getCompatibleConnectIdMock,
        getDeviceState: getDeviceStateMock,
        getPassphraseState: getPassphraseStateMock,
        getDeviceByConnectId: getDeviceByConnectIdMock,
        waitForDeviceStateSync: waitForDeviceStateSyncMock,
        ...(currentTransportType
          ? {
              getCurrentTransportType: jest
                .fn()
                .mockResolvedValue(currentTransportType),
            }
          : {}),
      },
      serviceThirdPartyHardware: {},
      serviceHardwareUI: {
        withHardwareProcessing: (fn: () => Promise<unknown>) => fn(),
      },
      serviceSetting: {
        getHiddenWalletImmediately: jest.fn().mockResolvedValue(true),
        ...(settingTransportType
          ? {
              getHardwareTransportType: jest
                .fn()
                .mockResolvedValue(settingTransportType),
            }
          : {}),
      },
      serviceAccountProfile: {
        isSoftwareWalletOnlyUser: jest.fn().mockResolvedValue(false),
      },
    },
  } as never) as unknown as {
    createHWHiddenWallet(params: { walletId: string }): Promise<unknown>;
    getWalletDeviceParams(params: {
      walletId: string;
      hardwareCallContext: EHardwareCallContext;
    }): Promise<{ dbDevice: IDBDevice } | undefined>;
    getWallet: jest.Mock;
    getWalletDevice: jest.Mock;
    getFeaturesForHwWalletCreate: jest.Mock;
    createHWWalletBase: jest.Mock;
    setWalletTempStatus: jest.Mock;
  };
  service.getWallet = jest
    .fn()
    .mockResolvedValue({ id: 'hw-wallet-1', deprecated: false });
  service.getWalletDevice = jest.fn().mockResolvedValue(dbDevice);
  service.getFeaturesForHwWalletCreate = jest.fn().mockImplementation(() => {
    callOrder.push('getFeaturesForHwWalletCreate');
    return Promise.resolve({ deviceId: 'DEVICE_ID_1' });
  });
  service.createHWWalletBase = jest
    .fn()
    .mockResolvedValue({ wallet: { id: 'hw-wallet-hidden-1' } });
  service.setWalletTempStatus = jest.fn().mockResolvedValue(undefined);
  return {
    service,
    getCompatibleConnectIdMock,
    getDeviceStateMock,
    getPassphraseStateMock,
    getDeviceByConnectIdMock,
  };
}

describe('createHWHiddenWallet canonical device state seeding', () => {
  it('seeds device state before the passphrase session when no snapshot is persisted', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({ connectProtocol: 'V1' });
    const { service, getDeviceStateMock } = buildService({
      dbDevice,
      callOrder,
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(getDeviceStateMock).toHaveBeenCalledTimes(1);
    expect(getDeviceStateMock).toHaveBeenCalledWith({
      connectId: 'CONNECT_ID_1',
      params: { scope: 'runtime', connectProtocol: 'V1' },
    });
    // The live read must happen before the hidden-wallet session is opened,
    // otherwise it restores the standard Protocol V1 session. Persistence
    // drain happens after the passphrase call before wallet creation.
    expect(callOrder).toEqual([
      'getDeviceState',
      'getPassphraseState',
      'waitForDeviceStateSync',
      'getFeaturesForHwWalletCreate',
      'waitForDeviceStateSync',
    ]);
    expect(service.getFeaturesForHwWalletCreate).toHaveBeenCalledWith({
      dbDevice: expect.objectContaining({ deviceStateInfo: SEEDED_STATE }),
      compatibleConnectId: 'CONNECT_ID_1',
    });
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({
        connectProtocol: 'V1',
        deviceState: SEEDED_STATE,
        passphraseState: 'passphrase-state-1',
      }),
    );
  });

  it('skips the live read when a snapshot is already persisted', async () => {
    const callOrder: string[] = [];
    const persistedState = {
      ...SEEDED_STATE,
      identity: { deviceId: 'DEVICE_ID_1', serialNo: 'SERIAL_PERSISTED' },
    } as unknown as IOneKeyDeviceState;
    const dbDevice = buildDbDevice({
      connectProtocol: 'V1',
      deviceStateInfo: persistedState,
    });
    const { service, getDeviceStateMock } = buildService({
      dbDevice,
      callOrder,
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(getDeviceStateMock).not.toHaveBeenCalled();
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({ deviceState: persistedState }),
    );
  });

  it('skips seeding for known Protocol V2 devices', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({ connectProtocol: 'V2' });
    const { service, getDeviceStateMock } = buildService({
      dbDevice,
      callOrder,
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(getDeviceStateMock).not.toHaveBeenCalled();
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({
        connectProtocol: 'V2',
        deviceState: undefined,
      }),
    );
  });

  it('backfills the connect protocol from the seeded state when unknown', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice();
    const { service, getDeviceStateMock } = buildService({
      dbDevice,
      callOrder,
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(getDeviceStateMock).toHaveBeenCalledWith({
      connectId: 'CONNECT_ID_1',
      params: { scope: 'runtime' },
    });
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({
        connectProtocol: 'V1',
        deviceState: SEEDED_STATE,
      }),
    );
  });

  it('rejects a seeded normal-mode state without a live device identity', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({ connectProtocol: 'V1' });
    const anonymousState = {
      protocol: 'V1',
      identity: { deviceId: null, serialNo: 'SERIAL_1' },
      status: { mode: 'normal' },
    } as unknown as IOneKeyDeviceState;
    const { service, getPassphraseStateMock } = buildService({
      dbDevice,
      callOrder,
      seededState: anonymousState,
    });

    await expect(
      service.createHWHiddenWallet({ walletId: 'hw-wallet-1' }),
    ).rejects.toThrow('Unable to resolve live hardware device identity');

    // Fail fast: the guard fires before the passphrase prompt or any creation.
    expect(getPassphraseStateMock).not.toHaveBeenCalled();
    expect(service.createHWWalletBase).not.toHaveBeenCalled();
  });

  it('prefers the persisted post-unlock snapshot over the pre-unlock seed', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({ connectProtocol: 'V1' });
    const postUnlockState = {
      ...SEEDED_STATE,
      status: { mode: 'normal', unlocked: true, unlockedAttachPin: false },
    } as unknown as IOneKeyDeviceState;
    const { service, getDeviceByConnectIdMock } = buildService({
      dbDevice,
      callOrder,
      latestDbDevice: { deviceStateInfo: postUnlockState },
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    // Downstream steps must consume the persisted post-unlock snapshot, not
    // the pre-unlock seed captured before the passphrase prompt.
    expect(service.getFeaturesForHwWalletCreate).toHaveBeenCalledWith({
      dbDevice: expect.objectContaining({ deviceStateInfo: postUnlockState }),
      compatibleConnectId: 'CONNECT_ID_1',
    });
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({ deviceState: postUnlockState }),
    );
    expect(getDeviceByConnectIdMock).toHaveBeenNthCalledWith(1, {
      connectId: 'CONNECT_ID_1',
      featuresDeviceId: 'DEVICE_ID_1',
    });
  });

  it('never queries by an empty connectId for the post-unlock refresh', async () => {
    const callOrder: string[] = [];
    // Third-party USB records may legitimately have no connectId; an empty
    // connectId lookup would degenerate to "first OneKey device" in the DB.
    const dbDevice = buildDbDevice({ connectProtocol: 'V1', connectId: '' });
    const { service, getDeviceByConnectIdMock } = buildService({
      dbDevice,
      callOrder,
      latestDbDevice: {
        deviceStateInfo: {
          ...SEEDED_STATE,
          identity: { deviceId: 'UNRELATED_DEVICE', serialNo: 'UNRELATED' },
        } as unknown as IOneKeyDeviceState,
      },
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(getDeviceByConnectIdMock).not.toHaveBeenCalled();
    // The seeded state stays in place instead of an unrelated device's record.
    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({ deviceState: SEEDED_STATE }),
    );
  });

  it('reports isAttachPinMode from the persisted post-unlock state', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({ connectProtocol: 'V1' });
    const postUnlockState = {
      ...SEEDED_STATE,
      status: { mode: 'normal', unlockedAttachPin: false },
    } as unknown as IOneKeyDeviceState;
    const postDerivationState = {
      ...SEEDED_STATE,
      status: { mode: 'normal', unlockedAttachPin: true },
    } as unknown as IOneKeyDeviceState;
    const { service, getDeviceByConnectIdMock } = buildService({
      dbDevice,
      callOrder,
      latestDbDevice: {
        deviceStateInfo: postUnlockState,
      },
    });
    getDeviceByConnectIdMock
      .mockResolvedValueOnce({ deviceStateInfo: postUnlockState })
      .mockResolvedValueOnce({ deviceStateInfo: postDerivationState });
    service.getFeaturesForHwWalletCreate.mockResolvedValue({
      deviceId: 'DEVICE_ID_1',
      unlockedAttachPin: false,
    });

    const result = (await service.createHWHiddenWallet({
      walletId: 'hw-wallet-1',
    })) as { isAttachPinMode?: boolean };

    expect(result.isAttachPinMode).toBe(true);
  });

  it.each([
    {
      label: 'desktop Linux WebUSB',
      currentTransportType: EHardwareTransportType.WEBUSB,
      settingTransportType: EHardwareTransportType.Bridge,
      expectedTransportType: EHardwareTransportType.WEBUSB,
      isNative: false,
    },
    {
      label: 'desktop BLE active transport',
      currentTransportType: EHardwareTransportType.DesktopWebBle,
      settingTransportType: EHardwareTransportType.WEBUSB,
      expectedTransportType: EHardwareTransportType.DesktopWebBle,
      isNative: false,
    },
    {
      label: 'setting fallback when active transport is unavailable',
      currentTransportType: undefined,
      settingTransportType: EHardwareTransportType.WEBUSB,
      expectedTransportType: EHardwareTransportType.WEBUSB,
      isNative: false,
    },
    {
      label: 'mobile native BLE',
      currentTransportType: EHardwareTransportType.BLE,
      settingTransportType: EHardwareTransportType.BLE,
      expectedTransportType: EHardwareTransportType.BLE,
      isNative: true,
    },
  ])(
    'passes resolved transportType to createHWWalletBase ($label)',
    async ({
      currentTransportType,
      settingTransportType,
      expectedTransportType,
      isNative,
    }) => {
      const originalIsNative = platformEnv.isNative;
      (platformEnv as { isNative: boolean | undefined }).isNative = isNative;
      try {
        const callOrder: string[] = [];
        const dbDevice = buildDbDevice({ connectProtocol: 'V1' });
        const { service } = buildService({
          dbDevice,
          callOrder,
          currentTransportType,
          settingTransportType,
        });

        await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

        expect(service.createHWWalletBase).toHaveBeenCalledWith(
          expect.objectContaining({
            transportType: expectedTransportType,
          }),
        );
      } finally {
        (platformEnv as { isNative: boolean | undefined }).isNative =
          originalIsNative;
      }
    },
  );

  it('rejects with DeviceNotSame before requesting passphrase when seeded live deviceId mismatches parent dbDevice', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({
      connectProtocol: 'V1',
      deviceId: 'OLD_DEVICE_ID',
    });
    const resetSeededState = {
      ...SEEDED_STATE,
      identity: { deviceId: 'NEW_DEVICE_ID', serialNo: 'SERIAL_1' },
    } as unknown as IOneKeyDeviceState;
    const { service, getPassphraseStateMock } = buildService({
      dbDevice,
      callOrder,
      seededState: resetSeededState,
    });

    await expect(
      service.createHWHiddenWallet({ walletId: 'hw-wallet-1' }),
    ).rejects.toBeInstanceOf(DeviceNotSame);

    expect(getPassphraseStateMock).not.toHaveBeenCalled();
    expect(service.createHWWalletBase).not.toHaveBeenCalled();
  });

  it('rejects with DeviceNotSame before createHWWalletBase when V2 resolved features report a mismatched deviceId', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({
      connectProtocol: 'V2',
      deviceId: 'OLD_PRO2_ID',
    });
    const { service } = buildService({
      dbDevice,
      callOrder,
    });
    service.getFeaturesForHwWalletCreate.mockResolvedValue({
      deviceId: 'NEW_PRO2_ID',
    });

    await expect(
      service.createHWHiddenWallet({ walletId: 'hw-wallet-1' }),
    ).rejects.toBeInstanceOf(DeviceNotSame);

    expect(service.createHWWalletBase).not.toHaveBeenCalled();
  });

  it('allows legacy parent dbDevice records that lack a persisted deviceId', async () => {
    const callOrder: string[] = [];
    const dbDevice = buildDbDevice({
      connectProtocol: 'V1',
      deviceId: '',
    });
    const { service } = buildService({
      dbDevice,
      callOrder,
      currentTransportType: EHardwareTransportType.WEBUSB,
    });

    await service.createHWHiddenWallet({ walletId: 'hw-wallet-1' });

    expect(service.createHWWalletBase).toHaveBeenCalledWith(
      expect.objectContaining({
        transportType: EHardwareTransportType.WEBUSB,
        deviceState: SEEDED_STATE,
      }),
    );
  });

  it('recovers empty OneKey connectId via usbConnectId/serial fallback in getWalletDeviceParams without mutating the source record', async () => {
    const originalIsNative = platformEnv.isNative;
    (platformEnv as { isNative: boolean | undefined }).isNative = false;
    try {
      const callOrder: string[] = [];
      const dbDevice = buildDbDevice({
        connectId: '',
        usbConnectId: 'C1S_USB_SERIAL',
        uuid: 'C1S_USB_SERIAL',
        connectProtocol: 'V1',
      });
      const { service, getCompatibleConnectIdMock } = buildService({
        dbDevice,
        callOrder,
      });
      getCompatibleConnectIdMock.mockResolvedValue('C1S_USB_SERIAL');

      const result = await service.getWalletDeviceParams({
        walletId: 'hw-wallet-1',
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });

      expect(getCompatibleConnectIdMock).toHaveBeenCalledWith(
        expect.objectContaining({
          connectId: 'C1S_USB_SERIAL',
          featuresDeviceId: 'DEVICE_ID_1',
          vendor: EHardwareVendor.onekey,
        }),
      );
      expect(result?.dbDevice.connectId).toBe('C1S_USB_SERIAL');
      // Read-only fallback must not mutate the source record in place.
      expect(dbDevice.connectId).toBe('');
    } finally {
      (platformEnv as { isNative: boolean | undefined }).isNative =
        originalIsNative;
    }
  });

  it('rejects a synthesized serial in getWalletDeviceParams when a post-wipe sibling with a different deviceId claims it', async () => {
    const originalIsNative = platformEnv.isNative;
    (platformEnv as { isNative: boolean | undefined }).isNative = false;
    const mockedLocalDb = jest.mocked(localDb);
    try {
      const preWipeDevice = buildDbDevice({
        id: 'db-stale-pre-wipe',
        deviceId: 'old-id',
        connectId: '',
        usbConnectId: undefined,
        bleConnectId: undefined,
        uuid: 'SN-1',
        connectProtocol: 'V1',
        deviceStateInfo: {
          protocol: 'V1',
          identity: { deviceId: 'old-id', serialNo: 'SN-1' },
          status: { mode: 'normal' },
        } as unknown as IOneKeyDeviceState,
      });
      const postWipeDevice = buildDbDevice({
        id: 'db-live-post-wipe',
        deviceId: 'new-id',
        connectId: 'SN-1',
        usbConnectId: 'SN-1',
        bleConnectId: 'BLE-NEW',
        uuid: 'SN-1',
        connectProtocol: 'V1',
      });
      mockedLocalDb.getAllDevices.mockResolvedValueOnce({
        devices: [preWipeDevice, postWipeDevice],
      });

      const callOrder: string[] = [];
      const { service, getCompatibleConnectIdMock } = buildService({
        dbDevice: preWipeDevice,
        callOrder,
      });
      getCompatibleConnectIdMock.mockResolvedValue('BLE-NEW');

      const result = await service.getWalletDeviceParams({
        walletId: 'hw-wallet-1',
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });

      expect(getCompatibleConnectIdMock).not.toHaveBeenCalled();
      expect(result?.dbDevice.connectId).toBe('');
    } finally {
      mockedLocalDb.getAllDevices.mockResolvedValue({ devices: [] });
      (platformEnv as { isNative: boolean | undefined }).isNative =
        originalIsNative;
    }
  });

  it('recovers an unclaimed synthesized serial in getWalletDeviceParams for a single corrupted OneKey row', async () => {
    const originalIsNative = platformEnv.isNative;
    (platformEnv as { isNative: boolean | undefined }).isNative = false;
    const mockedLocalDb = jest.mocked(localDb);
    try {
      const corruptedDevice = buildDbDevice({
        id: 'db-corrupted-orphan',
        deviceId: 'live-id',
        connectId: '',
        usbConnectId: undefined,
        bleConnectId: undefined,
        uuid: 'SN-1',
        connectProtocol: 'V1',
        deviceStateInfo: {
          protocol: 'V1',
          identity: { deviceId: 'live-id', serialNo: 'SN-1' },
          status: { mode: 'normal' },
        } as unknown as IOneKeyDeviceState,
      });
      mockedLocalDb.getAllDevices.mockResolvedValueOnce({
        devices: [corruptedDevice],
      });

      const callOrder: string[] = [];
      const { service, getCompatibleConnectIdMock } = buildService({
        dbDevice: corruptedDevice,
        callOrder,
      });
      getCompatibleConnectIdMock.mockResolvedValue('SN-1');

      const result = await service.getWalletDeviceParams({
        walletId: 'hw-wallet-1',
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });

      expect(getCompatibleConnectIdMock).toHaveBeenCalledWith(
        expect.objectContaining({
          connectId: 'SN-1',
          featuresDeviceId: 'live-id',
          isSynthesizedConnectId: true,
        }),
      );
      expect(result?.dbDevice.connectId).toBe('SN-1');
    } finally {
      mockedLocalDb.getAllDevices.mockResolvedValue({ devices: [] });
      (platformEnv as { isNative: boolean | undefined }).isNative =
        originalIsNative;
    }
  });
});
