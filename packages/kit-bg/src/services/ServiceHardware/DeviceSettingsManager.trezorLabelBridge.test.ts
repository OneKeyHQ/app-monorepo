import { EDeviceType } from '@onekeyfe/hd-shared';
import {
  HardwareErrorCode,
  createBridgedConnector,
  createHwkError,
} from '@onekeyfe/hwk-adapter-core';
import { TrezorAdapter as SdkTrezorAdapter } from '@onekeyfe/hwk-trezor-adapter';
import { TrezorConnectorBase } from '@onekeyfe/hwk-trezor-connector';
import { createTrezorWebUsbConnector } from '@onekeyfe/hwk-trezor-connector-webusb';
import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { LocalDbIndexed } from '../../dbs/local/indexed/LocalDbIndexed';
import localDb from '../../dbs/local/localDb';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import OffscreenApiThirdPartyHardware from '../../offscreens/OffscreenApiThirdPartyHardware';
import { emitOffscreenEventToBackground } from '../../offscreens/offscreenEventBus';
import {
  deviceStageAtom,
  firmwareUpdateWorkflowRunningAtom,
  hardwareUiStateAtom,
  thirdPartyAppInstallAtom,
  thirdPartyBatchInstallAtom,
  thirdPartyHardwareUiStateAtom,
} from '../../states/jotai/atoms';
import ServiceHardwareUI from '../ServiceHardwareUI/ServiceHardwareUI';

import { TrezorAdapter } from './adapters/TrezorAdapter';
import { DeviceSettingsManager } from './DeviceSettingsManager';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { IDBDevice, IDBWallet } from '../../dbs/local/types';
import type { IDeviceStageState } from '../../states/jotai/atoms';
import type {
  ConnectorConnectOptions,
  IHardwareBridge,
} from '@onekeyfe/hwk-adapter-core';
import type { TrezorConnectorBaseOptions } from '@onekeyfe/hwk-trezor-connector';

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

jest.mock('@onekeyhq/shared/src/utils/deviceHomeScreenUtils', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getWallet: jest.fn(),
    getWalletDevice: jest.fn(),
    getDevice: jest.fn(),
    updateThirdPartyDeviceFeatures: jest.fn(),
  },
}));

jest.mock('@onekeyfe/hwk-trezor-connector-webusb', () => ({
  createTrezorWebUsbConnector: jest.fn(),
}));
jest.mock('../../offscreens/offscreenEventBus', () => ({
  emitOffscreenEventToBackground: jest.fn(),
}));

let round = 0;
const backgroundBeforeTests = globalThis.$onekeyIsInBackground;
beforeEach(() => {
  globalThis.$onekeyIsInBackground = true;
  jest.clearAllMocks();
});
afterEach(() => {
  globalThis.$onekeyIsInBackground = backgroundBeforeTests;
  jest.restoreAllMocks();
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function fixture({
  transport = 'usb',
  warm = true,
  extension = false,
  withDeviceStage = false,
}: {
  transport?: 'usb' | 'ble';
  warm?: boolean;
  extension?: boolean;
  withDeviceStage?: boolean;
} = {}) {
  round += 1;
  const idA = `label-fixture-A-${round}`;
  const idB = `label-fixture-B-${round}`;
  const link = `label-fixture-link-${round}`;
  const walletId = `hw--label-fixture-${round}`;
  const customName = 'Synthetic local name';
  const hiddenWalletId = `hw--hidden-label-fixture-${round}`;
  const features = (deviceId: string, label: string) => ({
    device_id: deviceId,
    label,
    internal_model: 'T3W1',
    model: 'Safe 7',
    vendor: 'trezor.io',
  });
  let nextFeatures = features(idA, 'Initial A');
  let sessionFeatures = nextFeatures;
  let reads = 0;
  let entered: ReturnType<typeof deferred> | undefined;
  let release: ReturnType<typeof deferred> | undefined;
  let sessionId = '';
  let holdAccept: ReturnType<typeof deferred> | undefined;
  let releaseAccept: ReturnType<typeof deferred> | undefined;
  let loseAcceptReply = false;
  let accepts = 0;

  class SyntheticConnector extends TrezorConnectorBase {
    constructor() {
      super({
        connectionType: transport,
        deviceSessionFactory: (() => ({
          get features() {
            return sessionFeatures;
          },
          async initialize() {
            reads += 1;
            sessionFeatures = nextFeatures;
            return sessionFeatures;
          },
          async call(method: string) {
            expect(method).toBe('GetFeatures');
            reads += 1;
            entered?.resolve();
            await release?.promise;
            sessionFeatures = nextFeatures;
            return { type: 'Features', message: sessionFeatures };
          },
        })) as unknown as TrezorConnectorBaseOptions['deviceSessionFactory'],
      });
    }

    protected async enumerateDevices() {
      return [
        {
          connectId: link,
          deviceId: idA,
          name: 'Synthetic Safe 7',
          connectionType: transport,
          model: 'T3W1',
        },
      ];
    }

    protected async createByteTransport() {
      return {
        read: async () => {
          throw new OneKeyLocalError(
            'Physical I/O is not available in this fixture',
          );
        },
        write: async () => {
          throw new OneKeyLocalError(
            'Physical I/O is not available in this fixture',
          );
        },
      };
    }

    override async connect(
      deviceId?: string,
      options?: ConnectorConnectOptions,
    ) {
      const session = await super.connect(deviceId, options);
      sessionId = session.sessionId;
      return session;
    }
  }

  const connector = new SyntheticConnector();
  const hardwareBridge = extension
    ? new OffscreenApiThirdPartyHardware()
    : undefined;
  const featureHandlers = new Set<Parameters<IHardwareBridge['onEvent']>[1]>();
  if (hardwareBridge) {
    jest.replaceProperty(platformEnv, 'isExtension', true);
    jest
      .mocked(createTrezorWebUsbConnector)
      .mockReturnValue(
        connector as unknown as ReturnType<typeof createTrezorWebUsbConnector>,
      );
    jest
      .mocked(emitOffscreenEventToBackground)
      .mockImplementation((type, payload) => {
        if (
          type === 'thirdPartyHardwareConnectorEvent' &&
          'vendor' in payload
        ) {
          for (const handler of featureHandlers) handler(payload);
        }
      });
  }
  const sdk = new SdkTrezorAdapter(
    hardwareBridge
      ? createBridgedConnector('trezor', 'usb', {
          searchDevices: hardwareBridge.searchDevices.bind(hardwareBridge),
          connect: hardwareBridge.connect.bind(hardwareBridge),
          disconnect: hardwareBridge.disconnect.bind(hardwareBridge),
          async call(params) {
            const result = await hardwareBridge.call(params);
            if (params.method === '__acceptFeatures') {
              accepts += 1;
              holdAccept?.resolve();
              await releaseAccept?.promise;
              if (loseAcceptReply) {
                throw createHwkError({
                  code: HardwareErrorCode.DeviceDisconnected,
                  message: 'Synthetic loss of the offscreen reply',
                });
              }
            }
            return result;
          },
          cancel: hardwareBridge.cancel.bind(hardwareBridge),
          uiResponse: hardwareBridge.uiResponse.bind(hardwareBridge),
          reset: hardwareBridge.reset.bind(hardwareBridge),
          onEvent: (_params, callback) => {
            featureHandlers.add(callback);
          },
          offEvent: (_params, callback) => {
            featureHandlers.delete(callback);
          },
        })
      : connector,
  );
  if (warm) {
    const ready = await sdk.getFeatures(link, {
      expectedDeviceIdentity: {
        vendor: 'trezor',
        type: 'deviceId',
        value: idA,
      },
      knownConnections: [{ transport, connectId: link }],
      supportedTransports: [transport],
      allowDeviceSelection: false,
    });
    expect(ready.success).toBe(true);
  }

  const db = new LocalDbIndexed();
  const deviceRecord = (id: string, label: string) =>
    ({
      id: `db-${id}`,
      name: label,
      uuid: id,
      connectId: '',
      deviceId: id,
      features: JSON.stringify(features(id, label)),
      settingsRaw: JSON.stringify({
        vendor: EHardwareVendor.trezor,
        vendorModel: 'T3W1',
      }),
      deviceType: EDeviceType.Unknown,
      vendor: EHardwareVendor.trezor,
      createdAt: 0,
      updatedAt: 0,
      ...(id === idA && transport === 'usb' ? { usbConnectId: link } : {}),
      ...(id === idA && transport === 'ble' ? { bleConnectId: link } : {}),
    }) as IDBDevice;
  const deviceA = deviceRecord(idA, 'Initial A');
  const deviceB = deviceRecord(idB, 'Initial B');
  const wallet = {
    id: walletId,
    name: customName,
    type: 'hw',
    associatedDevice: deviceA.id,
  } as IDBWallet;
  const hiddenWallet = {
    ...wallet,
    id: hiddenWalletId,
    name: 'Synthetic hidden name',
    passphraseState: 'synthetic-hidden-state',
  } as IDBWallet;
  await db.withTransaction(EIndexedDBBucketNames.account, async (tx) => {
    await db.txAddRecords({
      tx,
      name: ELocalDBStoreNames.Device,
      records: [deviceA, deviceB],
    });
    await db.txAddRecords({
      tx,
      name: ELocalDBStoreNames.Wallet,
      records: [wallet, hiddenWallet],
    });
  });
  jest.spyOn(localDb, 'getWallet').mockImplementation(db.getWallet.bind(db));
  jest
    .spyOn(localDb, 'getWalletDevice')
    .mockImplementation(db.getWalletDevice.bind(db));
  const writes: Promise<void>[] = [];
  const update = jest
    .spyOn(localDb, 'updateThirdPartyDeviceFeatures')
    .mockImplementation((params) => {
      const write = db.updateThirdPartyDeviceFeatures(params);
      writes.push(write);
      return write;
    });

  const adapter = new TrezorAdapter(sdk);
  const backgroundApi = {
    serviceThirdPartyHardware: { getAdapterForVendor: async () => adapter },
    serviceHardware: { invalidatePendingCancel: jest.fn() },
    serviceQrWallet: { cancelStageAirGapScan: jest.fn() },
    serviceHardwareUI: {
      withHardwareProcessing: async (action: () => Promise<unknown>) =>
        action(),
    },
  } as unknown as IBackgroundApi;
  let serviceHardwareUI: ServiceHardwareUI | undefined;
  if (withDeviceStage) {
    let state: IDeviceStageState | undefined;
    jest.spyOn(deviceStageAtom, 'get').mockImplementation(async () => state);
    jest.spyOn(deviceStageAtom, 'set').mockImplementation(async (value) => {
      state = typeof value === 'function' ? value(state) : value;
    });
    jest
      .spyOn(firmwareUpdateWorkflowRunningAtom, 'get')
      .mockResolvedValue(false);
    jest.spyOn(hardwareUiStateAtom, 'get').mockResolvedValue(undefined);
    jest.spyOn(hardwareUiStateAtom, 'set').mockResolvedValue(undefined);
    jest
      .spyOn(thirdPartyHardwareUiStateAtom, 'get')
      .mockResolvedValue(undefined);
    jest
      .spyOn(thirdPartyHardwareUiStateAtom, 'set')
      .mockResolvedValue(undefined);
    jest.spyOn(thirdPartyAppInstallAtom, 'set').mockResolvedValue(undefined);
    jest.spyOn(thirdPartyHardwareUiStateAtom, 'sub').mockReturnValue(() => {});
    jest.spyOn(thirdPartyAppInstallAtom, 'sub').mockReturnValue(() => {});
    jest.spyOn(thirdPartyBatchInstallAtom, 'sub').mockReturnValue(() => {});
    serviceHardwareUI = new ServiceHardwareUI({ backgroundApi });
    backgroundApi.serviceHardwareUI = serviceHardwareUI;
  }
  const manager = new DeviceSettingsManager({ backgroundApi });

  return {
    readLabel: (refresh = true) =>
      manager.getDeviceLabel({ walletId, refresh }),
    readCount: () => reads,
    acceptCount: () => accepts,
    readFeatures: jest.spyOn(sdk, 'getFeatures'),
    change: (label: string, identity = idA) => {
      nextFeatures = features(identity, label);
    },
    hold: () => {
      entered = deferred();
      release = deferred();
      return { entered: entered.promise, release: release.resolve };
    },
    holdAcceptedReply(lost = false) {
      loseAcceptReply = lost;
      holdAccept = deferred();
      releaseAccept = deferred();
      return { entered: holdAccept.promise, release: releaseAccept.resolve };
    },
    cancel: () => adapter.cancel(),
    async closeWait() {
      if (!serviceHardwareUI)
        throw new OneKeyLocalError('The device stage was not enabled');
      const paint = async () => {
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const stage = await deviceStageAtom.get();
          if (
            (stage?.step === 'connecting' || stage?.step === 'processing') &&
            stage.vendor === EHardwareVendor.trezor
          ) {
            return stage;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new OneKeyLocalError('The Trezor waiting step did not appear');
      };
      const stage = await paint();
      adapter.cancel();
      await serviceHardwareUI.deviceStageUserClose({
        connectId: stage.connectId,
      });
      expect((await deviceStageAtom.get())?.step).toBe('off');
    },
    async getStage() {
      const current = (await deviceStageAtom.get())?.step;
      return current === 'connecting' || current === 'processing'
        ? current
        : 'off';
    },
    disconnect: () => connector.disconnect(sessionId),
    deviceBIdentity: idB,
    update,
    async assertRecords(expectedA: string) {
      await Promise.all(writes);
      expect((await db.getDevice(deviceA.id)).featuresInfo?.label).toBe(
        expectedA,
      );
      expect((await db.getDevice(deviceB.id)).featuresInfo?.label).toBe(
        'Initial B',
      );
      expect((await db.getWallet({ walletId, withoutRefill: true })).name).toBe(
        customName,
      );
      expect(
        (await db.getWallet({ walletId: hiddenWalletId, withoutRefill: true }))
          .name,
      ).toBe('Synthetic hidden name');
    },
    async dispose() {
      await sdk.dispose();
      await serviceHardwareUI?.deviceStageBurst.userClose();
    },
  };
}

it.each(['usb', 'ble'] as const)(
  'updates only A once on a successful warm %s label read',
  async (transport) => {
    const proof = await fixture({ transport });
    try {
      const before = proof.readCount();
      proof.change('Latest A');
      await expect(proof.readLabel()).resolves.toBe('Latest A');
      expect(proof.readCount() - before).toBe(1);
      expect(proof.update).toHaveBeenCalledTimes(1);
      await proof.assertRecords('Latest A');
    } finally {
      await proof.dispose();
    }
  },
);

it('uses one cold read, keeps an empty editor and only updates A once', async () => {
  const proof = await fixture({ warm: false });
  try {
    proof.change('');
    await expect(proof.readLabel()).resolves.toBe('');
    expect(proof.readCount()).toBe(1);
    expect(proof.update).toHaveBeenCalledTimes(1);
    await proof.assertRecords('Trezor Safe 7');
  } finally {
    await proof.dispose();
  }
});

it('leaves both device records alone when A receives another device identity', async () => {
  const proof = await fixture();
  try {
    proof.change('Unexpected B label', proof.deviceBIdentity);
    await expect(proof.readLabel()).rejects.toThrow();
    await expect(
      proof.readFeatures.mock.results[0].value,
    ).resolves.toMatchObject({
      success: false,
      payload: { code: HardwareErrorCode.DeviceMismatch },
    });
    expect(proof.update).not.toHaveBeenCalled();
    expect(proof.readFeatures).toHaveBeenCalledTimes(1);
    await proof.assertRecords('Initial A');
  } finally {
    await proof.dispose();
  }
});

it.each([
  ['cancel', HardwareErrorCode.UserAborted],
  ['disconnect', HardwareErrorCode.DeviceDisconnected],
] as const)(
  'ignores a late label after %s without updating either device',
  async (action, code) => {
    const proof = await fixture({ withDeviceStage: action === 'cancel' });
    const hold = proof.hold();
    try {
      proof.change('Late A');
      const result = proof.readLabel().then(
        (label) => ({ label }),
        (error: unknown) => ({ error }),
      );
      await Promise.race([
        hold.entered,
        result.then(() => {
          throw new OneKeyLocalError(
            'The read completed before its hardware response',
          );
        }),
      ]);
      if (action === 'cancel') {
        await proof.closeWait();
      } else {
        await proof.disconnect();
      }
      hold.release();
      expect(await result).toMatchObject({ error: { code } });
      await expect(
        proof.readFeatures.mock.results[0].value,
      ).resolves.toMatchObject({
        success: false,
        payload: { code },
      });
      expect(proof.update).not.toHaveBeenCalled();
      expect(proof.readFeatures).toHaveBeenCalledTimes(1);
      await proof.assertRecords('Initial A');
    } finally {
      hold.release();
      await proof.dispose();
    }
  },
  15_000,
);

it('syncs the verified edit once through the existing extension offscreen RPC', async () => {
  const proof = await fixture({ extension: true, warm: false });
  try {
    proof.change('Latest extension A');
    await expect(proof.readLabel()).resolves.toBe('Latest extension A');
    expect(proof.readCount()).toBe(1);
    expect(proof.update).toHaveBeenCalledTimes(1);
    expect(emitOffscreenEventToBackground).not.toHaveBeenCalledWith(
      'thirdPartyHardwareConnectorEvent',
      expect.objectContaining({ type: 'features' }),
    );
    await proof.assertRecords('Latest extension A');
  } finally {
    await proof.dispose();
  }
});

it('does not reopen the editor after cancel while the accepted offscreen reply is pending', async () => {
  const proof = await fixture({ extension: true, withDeviceStage: true });
  const reply = proof.holdAcceptedReply();
  try {
    const before = proof.readCount();
    proof.change('Accepted offscreen label');
    const result = proof.readLabel().then(
      (label) => ({ opensEditor: true, label }),
      (error: unknown) => ({ opensEditor: false, error }),
    );
    await Promise.race([
      reply.entered,
      result.then((outcome) => {
        if ('error' in outcome) throw outcome.error;
        throw new OneKeyLocalError(
          'The read completed before the held offscreen reply',
        );
      }),
    ]);
    await proof.closeWait();
    reply.release();
    const dialog = await result;
    expect(proof.readCount() - before).toBe(1);
    expect(proof.acceptCount()).toBe(1);
    expect(proof.update).toHaveBeenCalledTimes(1);
    await proof.assertRecords('Accepted offscreen label');
    expect(dialog).toMatchObject({
      opensEditor: false,
      error: { code: HardwareErrorCode.UserAborted },
    });

    proof.change('Next offscreen label');
    await expect(proof.readLabel()).resolves.toBe('Next offscreen label');
    expect(proof.readCount() - before).toBe(2);
    expect(proof.acceptCount()).toBe(2);
    expect(proof.update).toHaveBeenCalledTimes(2);
    await proof.assertRecords('Next offscreen label');
  } finally {
    reply.release();
    await proof.dispose();
  }
}, 15_000);

it('does not reopen, replay, or write either device after an accepted offscreen reply is lost', async () => {
  const proof = await fixture({ extension: true });
  const reply = proof.holdAcceptedReply(true);
  try {
    const before = proof.readCount();
    proof.change('Accepted offscreen label');
    const result = proof.readLabel().then(
      (label) => ({ label }),
      (error: unknown) => ({ error }),
    );
    await reply.entered;
    reply.release();
    expect(await result).toMatchObject({
      error: { code: HardwareErrorCode.DeviceDisconnected },
    });
    await expect(
      proof.readFeatures.mock.results[0].value,
    ).resolves.toMatchObject({
      success: false,
      payload: { code: HardwareErrorCode.DeviceDisconnected },
    });
    expect(proof.readCount() - before).toBe(1);
    expect(proof.acceptCount()).toBe(1);
    expect(proof.update).not.toHaveBeenCalled();
    await proof.assertRecords('Initial A');
  } finally {
    reply.release();
    await proof.dispose();
  }
});
