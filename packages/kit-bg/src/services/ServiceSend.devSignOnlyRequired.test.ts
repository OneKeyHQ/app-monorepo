/*
yarn jest packages/kit-bg/src/services/ServiceSend.devSignOnlyRequired.test.ts

Covers the background side of the developer setting that lets the tx confirm
page skip its insufficient balance check (OK-68314): a request sent under
that override is signed only while nothing would reach the network,
nothing of it is broadcast afterwards whatever the setting reads by then,
and what was only signed is not recorded as sent.
Params are JSON round-tripped like the split runtimes.
*/
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IDecodedTx, ISendTxBaseParams } from '@onekeyhq/shared/types/tx';

import { vaultFactory } from '../vaults/factory';
import { ESignedTxBroadcastStatus } from '../vaults/types';

import ServiceSend from './ServiceSend';

import type { IBroadcastRecord } from '../dbs/simple/entity/SimpleDbEntityBroadcastRecords';
import type { IBatchSignTransactionParamsBase } from '../vaults/types';

jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn(),
}));

jest.mock('p-retry', () => ({
  __esModule: true,
  default: (fn: () => Promise<unknown>) => fn(),
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));

type IBatchParams = ISendTxBaseParams & IBatchSignTransactionParamsBase;

const networkId = 'evm--1';
const signOnlyDevSetting = {
  enabled: true,
  settings: { alwaysSignOnlySendTx: true },
};

function makeUnsignedTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    encodedTx: { to: `0x${uuid}` },
    transfersInfo: [{ from: '0xfrom', to: `0x${uuid}`, amount: '1' }],
  } as unknown as IUnsignedTxPro;
}

function makeSignedTx(unsignedTx: IUnsignedTxPro): ISignedTxPro {
  return {
    encodedTx: unsignedTx.encodedTx,
    rawTx: `raw-${unsignedTx.uuid ?? ''}`,
    txid: `txid-${unsignedTx.uuid ?? ''}`,
  };
}

function makeService(devSetting: {
  enabled: boolean;
  settings: { alwaysSignOnlySendTx?: boolean };
}) {
  (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue({
    refreshUnsignedTxBeforeBatchSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
  });
  const backgroundApi = {
    simpleDb: {
      broadcastRecords: {
        getRecord: jest.fn().mockResolvedValue(undefined),
        updateRecord: jest.fn().mockResolvedValue(undefined),
      },
    },
    serviceSignature: {
      addItemFromSendProcess: jest.fn().mockResolvedValue(undefined),
    },
    serviceHistory: {
      saveSendConfirmHistoryTxs: jest.fn().mockResolvedValue(undefined),
    },
    serviceDevSetting: {
      getDevSetting: jest.fn().mockResolvedValue(devSetting),
    },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  const service = new Ctor({ backgroundApi });
  const signAndSend = jest
    .spyOn(service, 'signAndSendTransaction')
    .mockImplementation(async ({ unsignedTx }) => makeSignedTx(unsignedTx));
  jest
    .spyOn(service, 'buildDecodedTx')
    .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);
  return { service, signAndSend };
}

function sendFromUi(
  service: ServiceSend,
  params: Pick<
    IBatchParams,
    'accountId' | 'devSignOnlyRequired' | 'sourceInfo'
  >,
) {
  const batchParams: IBatchParams = {
    networkId,
    unsignedTxs: [makeUnsignedTx('tx-1')],
    signOnly: false,
    transferPayload: undefined,
    ...params,
  };
  return service.batchSignAndSendTransaction(
    JSON.parse(JSON.stringify(batchParams)) as IBatchParams,
  );
}

describe('ServiceSend.batchSignAndSendTransaction devSignOnlyRequired', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('signs while developer sign-only holds in the background', async () => {
    const { service, signAndSend } = makeService(signOnlyDevSetting);

    await sendFromUi(service, {
      accountId: 'hd-1--0',
      devSignOnlyRequired: true,
    });

    expect(signAndSend).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['the sign-only setting is off', { enabled: true, settings: {} }],
    [
      'developer mode is off',
      { enabled: false, settings: { alwaysSignOnlySendTx: true } },
    ],
  ])('refuses before signing when %s', async (_name, devSetting) => {
    const { service, signAndSend } = makeService(devSetting);

    await expect(
      sendFromUi(service, { accountId: 'hd-1--0', devSignOnlyRequired: true }),
    ).rejects.toThrow('this transaction would be sent');

    expect(signAndSend).not.toHaveBeenCalled();
  });

  test('refuses an external account, whose wallet sends on signing', async () => {
    const { service, signAndSend } = makeService(signOnlyDevSetting);

    await expect(
      sendFromUi(service, {
        accountId: 'external--60--wallet-1',
        devSignOnlyRequired: true,
      }),
    ).rejects.toThrow('this transaction would be sent');

    expect(signAndSend).not.toHaveBeenCalled();
  });

  test('refuses a request from a site, which gets the signed tx back', async () => {
    const { service, signAndSend } = makeService(signOnlyDevSetting);

    await expect(
      sendFromUi(service, {
        accountId: 'hd-1--0',
        devSignOnlyRequired: true,
        sourceInfo: {
          id: 'request-1',
          origin: 'https://site.example',
          hostname: 'site.example',
          scope: 'ethereum',
          data: { method: 'eth_sendTransaction' },
        } as IBatchParams['sourceInfo'],
      }),
    ).rejects.toThrow('this transaction would be sent');

    expect(signAndSend).not.toHaveBeenCalled();
  });

  test('leaves a request without the override alone', async () => {
    const { service, signAndSend } = makeService({
      enabled: false,
      settings: {},
    });

    await sendFromUi(service, { accountId: 'external--60--wallet-1' });

    expect(signAndSend).toHaveBeenCalledTimes(1);
  });
});

// The send itself runs here, down to the vault: what is signed and what is
// broadcast are the vault's calls.
const solNetworkId = 'sol--101';
const hdAccountId = 'hd-1--0';
const signOnlyOff = { enabled: true, settings: {} };

function makeSendingService() {
  const records = new Map<string, IBroadcastRecord>();
  const broadcastRecords = {
    records,
    getRecord: jest.fn(async (uuid: string) => records.get(uuid)),
    upsertRecord: jest.fn(async (record: IBroadcastRecord) => {
      records.set(record.uuid, record);
    }),
    updateRecord: jest.fn(
      async (uuid: string, patch: Partial<IBroadcastRecord>) => {
        const record = records.get(uuid);
        if (record) {
          records.set(uuid, { ...record, ...patch });
        }
      },
    ),
    deleteRecord: jest.fn(async (uuid: string) => {
      records.delete(uuid);
    }),
  };
  const vault = {
    getTxDiagnosticContext: jest.fn(
      (tx: IUnsignedTxPro) => tx.solanaTxDiagnostic,
    ),
    signTransaction: jest.fn(
      async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) =>
        makeSignedTx(unsignedTx),
    ),
    broadcastTransaction: jest.fn(
      async ({ signedTx }: { signedTx: ISignedTxPro }) => ({
        txid: signedTx.txid,
      }),
    ),
    checkShouldRetryBroadcastTx: jest.fn().mockResolvedValue(false),
    checkSignedTxBroadcastStatus: jest
      .fn()
      .mockResolvedValue(ESignedTxBroadcastStatus.Unknown),
    isSignedTxRejectedByBroadcast: jest.fn().mockResolvedValue(false),
    isUnsignedTxConflictingWithSignedTx: jest.fn().mockResolvedValue(true),
    refreshUnsignedTxBeforeBatchSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
    refreshUnsignedTxBeforeSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
    buildDecodedTx: jest
      .fn()
      .mockResolvedValue({ actions: [] } as unknown as IDecodedTx),
  };
  (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue(vault);

  const getDevSetting = jest.fn().mockResolvedValue(signOnlyDevSetting);
  const saveSendConfirmHistoryTxs = jest.fn().mockResolvedValue(undefined);
  const backgroundApi = {
    serviceBinanceDeposit: {
      assertSigningPayload: jest.fn().mockResolvedValue(undefined),
    },
    serviceAccount: {
      getAccountAddressForApi: jest.fn().mockResolvedValue('sender'),
      getAccount: jest.fn().mockResolvedValue({
        address: 'sender',
        indexedAccountId: undefined,
      }),
    },
    servicePassword: {
      promptPasswordVerifyByAccount: jest.fn().mockResolvedValue({
        password: 'password',
        deviceParams: undefined,
      }),
    },
    serviceHardwareUI: {
      withHardwareProcessing: jest.fn((callback: () => Promise<ISignedTxPro>) =>
        callback(),
      ),
    },
    serviceDevSetting: { getDevSetting },
    serviceNetwork: {
      getVaultSettings: jest.fn().mockResolvedValue({
        maxRetryBroadcastTxCount: 0,
        minRetryBroadcastTxInterval: 0,
        nonceRequired: false,
      }),
    },
    serviceSignature: {
      addItemFromSendProcess: jest.fn().mockResolvedValue(undefined),
    },
    serviceHistory: { saveSendConfirmHistoryTxs },
    servicePrivacyChain: {
      onLocalWalletTransactionBroadcast: jest.fn().mockResolvedValue(undefined),
    },
    simpleDb: { broadcastRecords },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  return {
    service: new Ctor({ backgroundApi }),
    vault,
    getDevSetting,
    records,
    saveSendConfirmHistoryTxs,
  };
}

function sendForReal(
  service: ServiceSend,
  params: Pick<
    IBatchParams,
    'unsignedTxs' | 'devSignOnlyRequired' | 'sentTxsTrackingId'
  >,
) {
  const batchParams: IBatchParams = {
    networkId: solNetworkId,
    accountId: hdAccountId,
    signOnly: false,
    transferPayload: undefined,
    ...params,
  };
  return service.batchSignAndSendTransaction(
    JSON.parse(JSON.stringify(batchParams)) as IBatchParams,
  );
}

describe('ServiceSend devSignOnlyRequired broadcast decision', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('broadcasts no tx of a batch that stays sign-only', async () => {
    const { service, vault } = makeSendingService();

    await sendForReal(service, {
      unsignedTxs: [makeUnsignedTx('tx-1'), makeUnsignedTx('tx-2')],
      devSignOnlyRequired: true,
    });

    expect(vault.signTransaction).toHaveBeenCalledTimes(2);
    expect(vault.refreshUnsignedTxBeforeBatchSign).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  // A caller that marks what it sent (TRON bulk send, chunk by chunk) must
  // not hear of a success: the tx is neither a finished test nor on chain.
  test('fails without broadcasting once the setting is turned off while signing', async () => {
    const { service, vault, getDevSetting } = makeSendingService();
    vault.signTransaction.mockImplementation(async ({ unsignedTx }) => {
      // Turned off on another screen while the device waits for the user.
      getDevSetting.mockResolvedValue(signOnlyOff);
      return makeSignedTx(unsignedTx);
    });

    await expect(
      sendForReal(service, {
        unsignedTxs: [makeUnsignedTx('tx-1'), makeUnsignedTx('tx-2')],
        devSignOnlyRequired: true,
      }),
    ).rejects.toThrow('It was not sent');

    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not send the stored payload of an earlier attempt again', async () => {
    const { service, vault, getDevSetting, records } = makeSendingService();
    const unsignedTx = makeUnsignedTx('tx-1');
    records.set('tx-1', {
      uuid: 'tx-1',
      accountId: hdAccountId,
      networkId: solNetworkId,
      signedTx: makeSignedTx(unsignedTx),
      attemptedAt: 1,
      isBroadcast: false,
      isSettled: false,
    });
    // The stored payload is the one a retry sends again.
    vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
    getDevSetting
      .mockResolvedValueOnce(signOnlyDevSetting)
      .mockResolvedValue(signOnlyOff);

    await expect(
      sendForReal(service, {
        unsignedTxs: [unsignedTx],
        devSignOnlyRequired: true,
      }),
    ).rejects.toThrow('It was not sent');

    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('broadcasts a request without the override when the setting is off', async () => {
    const { service, vault, getDevSetting } = makeSendingService();
    getDevSetting.mockResolvedValue(signOnlyOff);

    await sendForReal(service, { unsignedTxs: [makeUnsignedTx('tx-1')] });

    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  // A pending history entry holds its nonce: the next real send would be
  // given the one after it and wait for a tx that nobody ever sent.
  test('records no tx that was only signed as sent', async () => {
    const { service, vault, saveSendConfirmHistoryTxs } = makeSendingService();
    const emit = jest.spyOn(appEventBus, 'emit');
    const params = {
      unsignedTxs: [makeUnsignedTx('tx-1'), makeUnsignedTx('tx-2')],
      devSignOnlyRequired: true,
      sentTxsTrackingId: 'tracking-1',
    };

    const result = await sendForReal(service, params);

    // The test flow still gets what was signed
    expect(result.map(({ signedTx }) => signedTx.txid)).toEqual([
      'txid-tx-1',
      'txid-tx-2',
    ]);
    expect(saveSendConfirmHistoryTxs).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith(
      EAppEventBusNames.BatchSendTxBroadcasted,
      expect.anything(),
    );
    await expect(
      service.getBatchBroadcastedTxUuids({
        sentTxsTrackingId: 'tracking-1',
        uuids: ['tx-1', 'tx-2'],
      }),
    ).resolves.toEqual([]);

    // Nothing went out, so a retry signs both again
    await sendForReal(service, params);
    expect(vault.signTransaction).toHaveBeenCalledTimes(4);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('still records a tx that an earlier attempt broadcast', async () => {
    const { service, vault, records, saveSendConfirmHistoryTxs } =
      makeSendingService();
    const emit = jest.spyOn(appEventBus, 'emit');
    const unsignedTx = makeUnsignedTx('tx-1');
    const signedTx = makeSignedTx(unsignedTx);
    // Sent for real before the override was on; its history write is owed
    records.set('tx-1', {
      uuid: 'tx-1',
      accountId: hdAccountId,
      networkId: solNetworkId,
      signedTx,
      attemptedAt: 1,
      isBroadcast: true,
      isSettled: false,
    });
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Broadcast,
    );

    await sendForReal(service, {
      unsignedTxs: [unsignedTx],
      devSignOnlyRequired: true,
      sentTxsTrackingId: 'tracking-1',
    });

    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    expect(saveSendConfirmHistoryTxs).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.BatchSendTxBroadcasted,
      expect.objectContaining({ uuid: 'tx-1', txid: signedTx.txid }),
    );
    expect(records.get('tx-1')?.isSettled).toBe(true);
  });
});
