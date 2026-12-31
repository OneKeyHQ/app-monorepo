/*
yarn jest packages/kit-bg/src/services/ServiceSend.batchRetry.test.ts

Covers the persisted record of transactions the background has already
broadcast (OK-65147). The UI's `successfullySentTxs` array is serialized
across the bridge on extension and native dual-runtime builds, so a retry
after a mid-batch failure used to restart from index 0 and, since the
pre-sign blockhash refresh, re-broadcast chunks that had already landed.
*/

jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn(),
}));

jest.mock('p-retry', () => ({
  __esModule: true,
  default: async (
    fn: () => Promise<unknown>,
    options: {
      retries?: number;
      shouldRetry?: (error: unknown) => boolean | Promise<boolean>;
    },
  ) => {
    let retryCount = 0;
    for (;;) {
      try {
        return await fn();
      } catch (error) {
        const shouldRetry = await options.shouldRetry?.(error);
        if (!shouldRetry || retryCount >= (options.retries ?? 0)) {
          throw error;
        }
        retryCount += 1;
      }
    }
  },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils', () => ({
  GasAccountSubmitCancelledError: function GasAccountSubmitCancelledError() {
    return new Error('Gas Account submit cancelled');
  },
  MAX_GAS_ACCOUNT_RETRY_ATTEMPTS: 3,
  abortableWait: jest.fn().mockResolvedValue(undefined),
  getGasAccountErrorCode: () => undefined,
  getGasAccountRetryAfterSec: () => undefined,
  isGasAccountSubmitCancelledError: () => false,
  shouldDeepRetryGasAccount: () => false,
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { BatchSendTxBroadcasted: 'BatchSendTxBroadcasted' },
  appEventBus: { emit: jest.fn() },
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

// Importing a vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    getLocale: () => 'en-US',
    onLocaleChange: () => undefined,
  },
}));

// eslint-disable-next-line import-js/order, import/first
import { cloneDeep } from 'lodash';

// eslint-disable-next-line import-js/order, import/first
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
// eslint-disable-next-line import-js/order, import/first
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
// eslint-disable-next-line import-js/order, import/first
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
// eslint-disable-next-line import-js/order, import/first
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
// eslint-disable-next-line import-js/order, import/first
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';
// eslint-disable-next-line import-js/order, import/first
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
// eslint-disable-next-line import-js/order, import/first
import type { IBroadcastRecord } from '../dbs/simple/entity/SimpleDbEntityBroadcastRecords';
// eslint-disable-next-line import-js/order, import/first
import 'fake-indexeddb/auto';
// eslint-disable-next-line import-js/order, import/first
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
// eslint-disable-next-line import-js/order, import/first
import { SimpleDbEntityEarnFunding } from '../dbs/simple/entity/SimpleDbEntityEarnFunding';
// eslint-disable-next-line import-js/order, import/first
import { createTableStore } from '../dbs/simple/tableStore/createTableStore';
// eslint-disable-next-line import-js/order, import/first
import type { IKnownTableStoreName } from '../dbs/simple/tableStore/types';
// eslint-disable-next-line import-js/order, import/first
import { vaultFactory } from '../vaults/factory';
// eslint-disable-next-line import-js/order, import/first
import VaultTron from '../vaults/impls/tron/Vault';
// eslint-disable-next-line import-js/order, import/first
import {
  EEarlierBroadcastAttempt,
  ESignedTxBroadcastStatus,
} from '../vaults/types';
// eslint-disable-next-line import-js/order, import/first
import ServiceSend from './ServiceSend';

const accountId = 'hd-1--0';
const networkId = 'sol--101';

describe('ServiceSend confirmed broadcast fact', () => {
  const request = { uuid: 'u1', accountId, networkId, txid: 'sig-u1' };

  function storedRecord(): IBroadcastRecord {
    return {
      uuid: 'u1',
      accountId,
      networkId,
      signedTx: {
        txid: 'sig-u1',
        rawTx: 'sensitive-signed-payload',
        encodedTx: null,
      },
      attemptedAt: 1,
      isBroadcast: true,
      isSettled: true,
    };
  }

  it('returns only the matching broadcast fact without a signed payload', async () => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.records.set('u1', storedRecord());
    await expect(service.getBroadcastAcceptanceFact(request)).resolves.toEqual({
      status: 'accepted',
      ...request,
    });
    expect(broadcastRecords.getRecord).toHaveBeenCalledWith('u1');
    expect(broadcastRecords.updateRecord).not.toHaveBeenCalled();
    expect(broadcastRecords.deleteRecord).not.toHaveBeenCalled();
  });

  it('recovers a chain-confirmed broadcast when the local acceptance flag was not saved', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', {
      ...storedRecord(),
      isBroadcast: false,
    });
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockResolvedValueOnce({
      data: { tx: 'sig-u1', status: EOnChainHistoryTxStatus.Failed },
    });
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({
      status: 'accepted',
      ...request,
      sourceTxFailed: true,
    });
    expect(broadcastRecords.updateRecord).not.toHaveBeenCalled();
  });

  it('retains a later chain failure even when the node had already accepted the transaction', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', storedRecord());
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockResolvedValueOnce({
      data: { tx: 'sig-u1', status: EOnChainHistoryTxStatus.Failed },
    });
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({
      status: 'accepted',
      ...request,
      sourceTxFailed: true,
    });
  });

  it('does not infer acceptance from a signed transaction or mismatched account', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', {
      ...storedRecord(),
      isBroadcast: false,
    });
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockResolvedValueOnce({
      data: null,
    });
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'unknown' });
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId: 'other',
        networkId,
      }),
    ).resolves.toEqual({ status: 'unknown' });
    expect(
      backgroundApi.serviceHistory.fetchHistoryTxDetails,
    ).toHaveBeenCalledTimes(1);
  });

  // PR-30: payloads re-signed under one uuid conflict, so the chain executes
  // at most one; exactly one that settled is the send that went out. This
  // used to stay unknown whenever a re-signed payload existed.
  function resignedRecord(): IBroadcastRecord {
    return {
      ...storedRecord(),
      supersededSignedTxs: [
        { txid: 'older', rawTx: 'older-payload', encodedTx: null },
      ],
    };
  }

  function chainResults(
    results: Record<string, EOnChainHistoryTxStatus | Error | undefined>,
  ) {
    return async ({ txid }: { txid: string }) => {
      const result = results[txid];
      if (result instanceof Error) throw result;
      return { data: result ? { tx: txid, status: result } : null };
    };
  }

  it.each([
    [EOnChainHistoryTxStatus.Success, {}],
    [EOnChainHistoryTxStatus.Failed, { sourceTxFailed: true }],
  ])(
    'accepts the one re-signed payload the chain executed (%s)',
    async (status, extra) => {
      const { service, broadcastRecords, backgroundApi } = makeService();
      broadcastRecords.records.set('u1', resignedRecord());
      backgroundApi.serviceHistory.fetchHistoryTxDetails.mockImplementation(
        chainResults({ older: status }),
      );
      await expect(
        service.resolveBroadcastAcceptanceFactByUuid({
          uuid: 'u1',
          accountId,
          networkId,
        }),
      ).resolves.toEqual({
        status: 'accepted',
        ...request,
        txid: 'older',
        ...extra,
      });
      expect(
        backgroundApi.serviceHistory.fetchHistoryTxDetails,
      ).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ['none of them settled and no node accepted the latest', {}, false],
    [
      'more than one reports a result',
      {
        older: EOnChainHistoryTxStatus.Success,
        'sig-u1': EOnChainHistoryTxStatus.Success,
      },
      true,
    ],
    [
      'a lookup fails',
      {
        older: EOnChainHistoryTxStatus.Success,
        'sig-u1': new Error('history unavailable'),
      },
      true,
    ],
  ])(
    'keeps a re-signed send unknown when %s',
    async (_case, results, isBroadcast) => {
      const { service, broadcastRecords, backgroundApi } = makeService();
      broadcastRecords.records.set('u1', { ...resignedRecord(), isBroadcast });
      backgroundApi.serviceHistory.fetchHistoryTxDetails.mockImplementation(
        chainResults(results),
      );
      await expect(
        service.resolveBroadcastAcceptanceFactByUuid({
          uuid: 'u1',
          accountId,
          networkId,
        }),
      ).resolves.toEqual({ status: 'unknown' });
    },
  );

  it('accepts the latest re-signed payload a node took while none has settled', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', resignedRecord());
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockImplementation(
      chainResults({}),
    );
    // The replacement is still on its way: its hash is the send's
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'accepted', ...request });
  });

  it('ignores a re-signed result if another payload was signed during the check', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', resignedRecord());
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockImplementation(
      async ({ txid }: { txid: string }) => {
        if (txid === 'sig-u1')
          broadcastRecords.records.set('u1', {
            ...resignedRecord(),
            supersededSignedTxs: [
              { txid: 'older', rawTx: 'older-payload', encodedTx: null },
              storedRecord().signedTx,
            ],
            signedTx: { txid: 'newest', rawTx: 'newest', encodedTx: null },
          });
        return {
          data:
            txid === 'older'
              ? { tx: txid, status: EOnChainHistoryTxStatus.Success }
              : null,
        };
      },
    );
    await expect(
      service.resolveBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it('ignores a chain result if the stored signed payload changed during the check', async () => {
    const { service, broadcastRecords, backgroundApi } = makeService();
    broadcastRecords.records.set('u1', {
      ...storedRecord(),
      isBroadcast: false,
    });
    let finishCheck:
      | ((value: {
          data: { tx: string; status: EOnChainHistoryTxStatus };
        }) => void)
      | undefined;
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    backgroundApi.serviceHistory.fetchHistoryTxDetails.mockImplementationOnce(
      () => {
        markStarted?.();
        return new Promise<{
          data: { tx: string; status: EOnChainHistoryTxStatus };
        }>((resolve) => {
          finishCheck = resolve;
        });
      },
    );
    const result = service.resolveBroadcastAcceptanceFactByUuid({
      uuid: 'u1',
      accountId,
      networkId,
    });
    await started;
    const replacement = storedRecord();
    replacement.signedTx = {
      txid: 'another-tx',
      rawTx: 'different',
      encodedTx: null,
    };
    broadcastRecords.records.set('u1', replacement);
    finishCheck?.({
      data: { tx: 'sig-u1', status: EOnChainHistoryTxStatus.Success },
    });
    await expect(result).resolves.toEqual({ status: 'unknown' });
    expect(broadcastRecords.updateRecord).not.toHaveBeenCalled();
  });

  it('recovers an accepted transaction id by its scoped uuid without exposing its signed payload', async () => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.records.set('u1', storedRecord());
    await expect(
      service.getBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'accepted', ...request });
    expect(broadcastRecords.updateRecord).not.toHaveBeenCalled();
    expect(broadcastRecords.deleteRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['account', { accountId: 'other' }],
    ['network', { networkId: 'evm--1' }],
    ['uuid', { uuid: 'missing' }],
    ['empty uuid', { uuid: '' }],
  ])(
    'does not recover a broadcast for a mismatched %s',
    async (_name, overrides) => {
      const { service, broadcastRecords } = makeService();
      broadcastRecords.records.set('u1', storedRecord());
      await expect(
        service.getBroadcastAcceptanceFactByUuid({
          uuid: 'u1',
          accountId,
          networkId,
          ...overrides,
        }),
      ).resolves.toEqual({ status: 'unknown' });
    },
  );

  it.each([
    ['not accepted', { isBroadcast: false }],
    [
      'missing txid',
      { signedTx: { txid: '', rawTx: 'signed', encodedTx: null } },
    ],
    ['wrong record uuid', { uuid: 'other' }],
  ])('does not recover an invalid record: %s', async (_name, overrides) => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.records.set('u1', { ...storedRecord(), ...overrides });
    await expect(
      service.getBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it('returns an unknown scoped broadcast when storage cannot be read', async () => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.getRecord.mockRejectedValueOnce(new Error('unavailable'));
    await expect(
      service.getBroadcastAcceptanceFactByUuid({
        uuid: 'u1',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it.each([
    ['different account', { accountId: 'other' }],
    ['different network', { networkId: 'evm--1' }],
    ['different uuid', { uuid: 'missing' }],
    ['different transaction', { txid: 'different' }],
    ['empty transaction', { txid: '' }],
  ])('returns unknown for %s', async (_name, overrides) => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.records.set('u1', storedRecord());
    await expect(
      service.getBroadcastAcceptanceFact({ ...request, ...overrides }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it.each([
    ['unconfirmed attempt', { isBroadcast: false }],
    [
      'record has no transaction id',
      { signedTx: { txid: '', rawTx: 'signed', encodedTx: null } },
    ],
    ['record uuid mismatch', { uuid: 'other' }],
  ])('returns unknown for %s', async (_name, overrides) => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.records.set('u1', { ...storedRecord(), ...overrides });
    await expect(service.getBroadcastAcceptanceFact(request)).resolves.toEqual({
      status: 'unknown',
    });
  });

  it('returns unknown when reading the record fails', async () => {
    const { service, broadcastRecords } = makeService();
    broadcastRecords.getRecord.mockRejectedValueOnce(
      new Error('storage unavailable'),
    );
    await expect(service.getBroadcastAcceptanceFact(request)).resolves.toEqual({
      status: 'unknown',
    });
  });

  it('reads an actual broadcast acceptance but not an actual sign-only result', async () => {
    const { service } = makeService();
    await batchSend(service, [buildUnsignedTx('broadcast')]);
    await batchSend(service, [buildUnsignedTx('signed')], { signOnly: true });
    await expect(
      service.getBroadcastAcceptanceFact({
        accountId,
        networkId,
        uuid: 'broadcast',
        txid: signatureOf('broadcast'),
      }),
    ).resolves.toEqual({
      status: 'accepted',
      accountId,
      networkId,
      uuid: 'broadcast',
      txid: signatureOf('broadcast'),
    });
    await expect(
      service.getBroadcastAcceptanceFact({
        accountId,
        networkId,
        uuid: 'signed',
        txid: signatureOf('signed'),
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it('returns unknown when a local-wallet broadcast intentionally has no record', async () => {
    const { service, backgroundApi } = makeService();
    backgroundApi.serviceNetwork.getVaultSettings.mockResolvedValue({
      maxRetryBroadcastTxCount: 0,
      minRetryBroadcastTxInterval: 0,
      nonceRequired: false,
      localWallet: {},
    });
    await batchSend(service, [buildUnsignedTx('local')]);
    await expect(
      service.getBroadcastAcceptanceFact({
        accountId,
        networkId,
        uuid: 'local',
        txid: signatureOf('local'),
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });

  it('reports only independently confirmed transactions from a partially broadcast batch', async () => {
    const { service, vault } = makeService();
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    await expect(
      batchSend(service, [buildUnsignedTx('first'), buildUnsignedTx('second')]),
    ).rejects.toThrow('network down');
    await expect(
      service.getBroadcastAcceptanceFact({
        accountId,
        networkId,
        uuid: 'first',
        txid: signatureOf('first'),
      }),
    ).resolves.toEqual({
      status: 'accepted',
      accountId,
      networkId,
      uuid: 'first',
      txid: signatureOf('first'),
    });
    await expect(
      service.getBroadcastAcceptanceFact({
        accountId,
        networkId,
        uuid: 'second',
        txid: signatureOf('second'),
      }),
    ).resolves.toEqual({ status: 'unknown' });
  });
});

function buildUnsignedTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    encodedTx: `encoded-${uuid}`,
    transfersInfo: [{ from: 'sender', to: `to-${uuid}`, amount: '1' }],
  } as unknown as IUnsignedTxPro;
}

function signatureOf(uuid: string) {
  return `sig-${uuid}`;
}

// Stands in for the simpleDb entity: a plain map that outlives a ServiceSend
// instance, the way persisted storage outlives a background runtime restart.
function createBroadcastRecordsStore() {
  const records = new Map<string, IBroadcastRecord>();
  return {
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
}

function makeService(
  broadcastRecords = createBroadcastRecordsStore(),
  vaultOverrides: Record<string, unknown> = {},
) {
  const earnFunding = { getExternalSwapAcceptance: jest.fn() };
  const recordExternalEarnSwapAcceptance = jest.fn().mockResolvedValue(true);
  const vault = {
    getTxDiagnosticContext: jest.fn(
      (tx: IUnsignedTxPro) => tx.solanaTxDiagnostic,
    ),
    signTransaction: jest.fn(
      async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) =>
        ({
          txid: signatureOf(unsignedTx.uuid ?? ''),
          rawTx: `raw-${unsignedTx.uuid ?? ''}`,
          encodedTx: unsignedTx.encodedTx,
        }) as ISignedTxPro,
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
    // A chain without the proof: signing again is its retry behavior.
    isUnsignedTxConflictingWithSignedTx: jest.fn().mockResolvedValue(true),
    refreshUnsignedTxBeforeBatchSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
    refreshUnsignedTxBeforeSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
    buildDecodedTx: jest.fn(
      async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) =>
        ({
          networkId,
          accountId,
          actions: [],
          encodedTx: unsignedTx.encodedTx,
        }) as unknown as IDecodedTx,
    ),
    ...vaultOverrides,
  };
  (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue(vault);

  const backgroundApi = {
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
    // Not a Binance deposit: the signing step asks and is let through.
    serviceBinanceDeposit: {
      assertSigningPayload: jest.fn(async () => undefined),
    },
    serviceHardwareUI: {
      withHardwareProcessing: jest.fn((callback: () => Promise<ISignedTxPro>) =>
        callback(),
      ),
    },
    serviceDevSetting: {
      getDevSetting: jest.fn().mockResolvedValue({}),
    },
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
    serviceHistory: {
      saveSendConfirmHistoryTxs: jest.fn().mockResolvedValue(undefined),
      fetchHistoryTxDetails: jest.fn(),
    },
    serviceStaking: {
      recordExternalEarnSwapAcceptance,
      getExternalEarnSwapAcceptance: earnFunding.getExternalSwapAcceptance,
    },
    servicePrivacyChain: {
      onLocalWalletTransactionBroadcast: jest.fn().mockResolvedValue(undefined),
    },
    simpleDb: {
      broadcastRecords,
      earnFunding,
    },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  return {
    service: new Ctor({ backgroundApi }),
    vault,
    backgroundApi,
    broadcastRecords,
    earnFunding,
    recordExternalEarnSwapAcceptance,
  };
}

it('records an Earn external swap hash before post-sign bookkeeping without rebroadcasting', async () => {
  const { service, vault, backgroundApi, recordExternalEarnSwapAcceptance } =
    makeService();
  const account = 'external--wc--topic123--evm';
  const network = 'evm--1';
  backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
    '0xaaa',
  );
  const unsignedTx = {
    ...buildUnsignedTx('swap-uuid'),
    encodedTx: { from: '0xaaa' },
    swapInfo: { accountAddress: '0xaaa' } as IUnsignedTxPro['swapInfo'],
  } as IUnsignedTxPro;
  backgroundApi.serviceDevSetting.getDevSetting.mockRejectedValueOnce(
    new Error('bookkeeping failed'),
  );
  await expect(
    service.signAndSendTransaction({
      accountId: account,
      networkId: network,
      unsignedTx,
      signOnly: false,
      preserveBatchTxIds: true,
    }),
  ).rejects.toThrow('bookkeeping failed');
  expect(recordExternalEarnSwapAcceptance).toHaveBeenCalledWith(
    expect.objectContaining({
      uuid: 'swap-uuid',
      senderAddress: '0xaaa',
      accountId: account,
      networkId: network,
    }),
  );
  expect(vault.broadcastTransaction).not.toHaveBeenCalled();
});

it('keeps an Earn external swap sent when recording its broadcast hash fails', async () => {
  const { service, vault, backgroundApi, recordExternalEarnSwapAcceptance } =
    makeService();
  const account = 'external--wc--topic123--evm';
  const network = 'evm--1';
  const diagnostic = jest.spyOn(
    defaultLogger.staking.page,
    'workflowDiagnostic',
  );
  try {
    backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xaaa',
    );
    const storageError = new Error('storage write failed');
    recordExternalEarnSwapAcceptance.mockRejectedValueOnce(storageError);
    const unsignedTx = {
      ...buildUnsignedTx('swap-uuid'),
      encodedTx: { from: '0xaaa' },
      swapInfo: { accountAddress: '0xaaa' } as IUnsignedTxPro['swapInfo'],
    } as IUnsignedTxPro;
    await expect(
      service.signAndSendTransaction({
        accountId: account,
        networkId: network,
        unsignedTx,
        signOnly: false,
        preserveBatchTxIds: true,
      }),
    ).resolves.toMatchObject({ txid: signatureOf('swap-uuid') });
    expect(recordExternalEarnSwapAcceptance).toHaveBeenCalledTimes(1);
    expect(diagnostic).toHaveBeenCalledWith(
      {
        flow: 'funding',
        step: 'recordExternalAcceptance',
        attemptId: 'swap-uuid',
        networkId: network,
        reason: 'recordFailed',
      },
      storageError,
    );
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  } finally {
    diagnostic.mockRestore();
  }
});

it('recovers an externally broadcast Earn swap from real funding storage after bookkeeping fails', async () => {
  const {
    service,
    vault,
    backgroundApi,
    earnFunding,
    recordExternalEarnSwapAcceptance,
  } = makeService();
  const account = 'external--wc--topic123--evm';
  const network = 'evm--1';
  const entity = new SimpleDbEntityEarnFunding({
    store: createTableStore<{
      scope: string;
      groupId?: string;
      status: string;
      updatedAt: number;
      swapTxUuid?: string;
      destinationUuid?: string;
      sourceScope?: string;
      byteLength: number;
      recordJson: string;
    }>({
      tableName: 'service_send_earn_funding_test' as IKnownTableStoreName,
      primaryKey: 'scope',
      columns: {
        scope: 'TEXT',
        groupId: 'TEXT',
        status: 'TEXT',
        updatedAt: 'INTEGER',
        swapTxUuid: 'TEXT',
        destinationUuid: 'TEXT',
        sourceScope: 'TEXT',
        byteLength: 'INTEGER',
        recordJson: 'TEXT',
      },
      indexes: [
        'groupId',
        'status',
        'updatedAt',
        'swapTxUuid',
        'destinationUuid',
        'sourceScope',
      ],
      defaultOrderBy: { column: 'updatedAt', direction: 'desc' },
    }),
    legacyStorage: createMemoryStorage(null),
  });
  await entity.clearRawData();
  const token = {
    networkId: network,
    contractAddress: '0xtoken',
    symbol: 'T',
    decimals: 18,
  };
  const sender = {
    accountId: account,
    networkId: network,
    address: '0xaaa',
    token,
    amount: '1',
  };
  await entity.changeFunding('scope', {
    type: 'claim',
    attemptId: 'attempt',
    swapTxUuid: 'swap-uuid',
    swapRecovery: {
      sender,
      receiver: sender,
      provider: { provider: 'p', providerName: 'P' },
      useOrderId: false,
      currency: { id: 'usd', symbol: '$' },
      createdAt: 1,
    },
  });
  recordExternalEarnSwapAcceptance.mockImplementation(
    (params: Parameters<typeof entity.recordExternalSwapAcceptance>[0]) =>
      entity.recordExternalSwapAcceptance(params),
  );
  earnFunding.getExternalSwapAcceptance.mockImplementation(
    (params: Parameters<typeof entity.getExternalSwapAcceptance>[0]) =>
      entity.getExternalSwapAcceptance(params),
  );
  backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
    '0xaaa',
  );
  backgroundApi.serviceDevSetting.getDevSetting.mockRejectedValueOnce(
    new Error('bookkeeping failed'),
  );
  const unsignedTx = {
    ...buildUnsignedTx('swap-uuid'),
    encodedTx: { from: '0xaaa' },
    swapInfo: { accountAddress: '0xaaa' } as IUnsignedTxPro['swapInfo'],
  } as IUnsignedTxPro;
  await expect(
    service.signAndSendTransaction({
      accountId: account,
      networkId: network,
      unsignedTx,
      signOnly: false,
      preserveBatchTxIds: true,
    }),
  ).rejects.toThrow('bookkeeping failed');
  const txid = signatureOf('swap-uuid');
  await expect(
    service.getBroadcastAcceptanceFactByUuid({
      uuid: 'swap-uuid',
      accountId: account,
      networkId: network,
    }),
  ).resolves.toMatchObject({ status: 'accepted', txid });
  backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
    '0xbbb',
  );
  await expect(
    service.getBroadcastAcceptanceFactByUuid({
      uuid: 'swap-uuid',
      accountId: account,
      networkId: network,
    }),
  ).resolves.toEqual({ status: 'unknown' });
  expect(vault.broadcastTransaction).not.toHaveBeenCalled();
});

it('returns a recovered external acceptance only for the matching current account', async () => {
  const { service, backgroundApi, earnFunding } = makeService();
  const account = 'external--wc--topic123--evm';
  const network = 'evm--1';
  backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
    '0xaaa',
  );
  earnFunding.getExternalSwapAcceptance.mockResolvedValue({
    txid: '0xabc',
    scope: 'scope-a',
    attemptId: 'attempt-a',
  });
  await expect(
    service.getBroadcastAcceptanceFact({
      uuid: 'u',
      accountId: account,
      networkId: network,
      txid: '0xabc',
    }),
  ).resolves.toMatchObject({ status: 'accepted' });
  backgroundApi.serviceHistory.fetchHistoryTxDetails.mockResolvedValue({
    data: { tx: '0xAbC', status: EOnChainHistoryTxStatus.Failed },
  });
  await expect(
    service.resolveBroadcastAcceptanceFactByUuid({
      uuid: 'u',
      accountId: account,
      networkId: network,
      expectedAccountAddress: '0xAaA',
    }),
  ).resolves.toMatchObject({
    status: 'accepted',
    txid: '0xabc',
    sourceTxFailed: true,
  });
  backgroundApi.serviceAccount.getAccountAddressForApi
    .mockResolvedValueOnce('0xaaa')
    .mockResolvedValueOnce('0xbbb');
  await expect(
    service.getBroadcastAcceptanceFactByUuid({
      uuid: 'u',
      accountId: account,
      networkId: network,
    }),
  ).resolves.toEqual({ status: 'unknown' });
});

// Every call clones its inputs the way the UI → background bridge does on
// extension and native dual-runtime builds: the background never sees the
// caller's mutable objects, only fresh copies and a stable tracking id.
function batchSend(
  service: ServiceSend,
  unsignedTxs: IUnsignedTxPro[],
  options: {
    signOnly?: boolean;
    sentTxsTrackingId?: string;
    preserveBatchTxIds?: boolean;
    replayOnlyTxUuids?: string[];
  } = {},
) {
  return service.batchSignAndSendTransaction({
    accountId,
    networkId,
    unsignedTxs: cloneDeep(unsignedTxs),
    signOnly: options.signOnly ?? false,
    transferPayload: undefined,
    sentTxsTrackingId: options.sentTxsTrackingId,
    preserveBatchTxIds: options.preserveBatchTxIds,
    replayOnlyTxUuids: options.replayOnlyTxUuids,
  });
}

function signedUuids(vault: ReturnType<typeof makeService>['vault']) {
  return vault.signTransaction.mock.calls.map(
    ([{ unsignedTx }]) => unsignedTx.uuid,
  );
}

function broadcastTxids(vault: ReturnType<typeof makeService>['vault']) {
  return vault.broadcastTransaction.mock.calls.map(
    ([{ signedTx }]) => signedTx.txid,
  );
}

function savedHistoryTxids(
  backgroundApi: ReturnType<typeof makeService>['backgroundApi'],
) {
  return backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mock.calls.map(
    ([{ data }]: [{ data: { signedTx: ISignedTxPro } }]) => data.signedTx.txid,
  );
}

function answerStatusByTxid(
  vault: ReturnType<typeof makeService>['vault'],
  landedTxids: string[],
) {
  vault.checkSignedTxBroadcastStatus.mockImplementation(
    async ({ signedTx }: { signedTx: ISignedTxPro }) =>
      landedTxids.includes(signedTx.txid)
        ? ESignedTxBroadcastStatus.Broadcast
        : ESignedTxBroadcastStatus.NotBroadcast,
  );
}

// What the confirm page hears about chunks that left the device, in order.
function announcedBroadcasts() {
  return (appEventBus.emit as jest.Mock).mock.calls
    .filter(([type]) => type === EAppEventBusNames.BatchSendTxBroadcasted)
    .map(([, payload]) => payload as unknown);
}

function failBroadcastOnce(
  vault: ReturnType<typeof makeService>['vault'],
  message: string,
) {
  vault.broadcastTransaction.mockImplementationOnce(async () => {
    throw new OneKeyLocalError(message);
  });
}

describe('ServiceSend.batchSignAndSendTransaction retry after partial failure', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('does not sign a refreshed batch transaction under another transaction ID', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.refreshUnsignedTxBeforeBatchSign.mockImplementationOnce(
      async (tx: IUnsignedTxPro) => ({ ...tx, uuid: 'u0' }),
    );
    await expect(
      batchSend(service, unsignedTxs, { preserveBatchTxIds: true }),
    ).rejects.toThrow('Transaction identity changed during batch preparation');
    expect(signedUuids(vault)).toEqual(['u0']);
  });

  it('does not sign if final signing preparation changes the transaction ID', async () => {
    const { service, vault } = makeService();
    vault.refreshUnsignedTxBeforeSign.mockImplementationOnce(
      async (tx: IUnsignedTxPro) => ({ ...tx, uuid: 'other' }),
    );
    await expect(
      batchSend(service, [buildUnsignedTx('u0')], { preserveBatchTxIds: true }),
    ).rejects.toThrow(
      'Transaction identity changed during signing preparation',
    );
    expect(vault.signTransaction).not.toHaveBeenCalled();
  });

  it('retains ordinary batch behavior when ID preservation is not requested', async () => {
    const { service, vault } = makeService();
    vault.refreshUnsignedTxBeforeBatchSign.mockImplementationOnce(
      async (tx: IUnsignedTxPro) => ({ ...tx, uuid: 'refreshed' }),
    );
    await expect(
      batchSend(service, [buildUnsignedTx('u0'), buildUnsignedTx('u1')]),
    ).resolves.toBeDefined();
    expect(signedUuids(vault)).toEqual(['u0', 'refreshed']);
  });

  it('retains ordinary signing behavior when ID preservation is not requested', async () => {
    const { service, vault } = makeService();
    vault.refreshUnsignedTxBeforeSign.mockImplementationOnce(
      async (tx: IUnsignedTxPro) => ({ ...tx, uuid: 'refreshed' }),
    );
    await expect(
      batchSend(service, [buildUnsignedTx('u0')]),
    ).resolves.toBeDefined();
    expect(signedUuids(vault)).toEqual(['refreshed']);
  });

  it('replays a landed chunk instead of signing it again when the batch is retried', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    answerStatusByTxid(vault, [signatureOf('u0')]);

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
      'network down',
    );
    const result = await batchSend(service, unsignedTxs);

    expect(signedUuids(vault)).toEqual(['u0', 'u1', 'u1']);
    expect(broadcastTxids(vault)).toEqual([
      signatureOf('u0'),
      signatureOf('u1'),
      signatureOf('u1'),
    ]);
    expect(result.map((item) => item.signedTx.txid)).toEqual([
      signatureOf('u0'),
      signatureOf('u1'),
    ]);
  });

  it('does not repeat the bookkeeping of a chunk whose first attempt completed it', async () => {
    const { service, vault, backgroundApi } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    answerStatusByTxid(vault, [signatureOf('u0')]);

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow();
    await batchSend(service, unsignedTxs);

    expect(savedHistoryTxids(backgroundApi)).toEqual([
      signatureOf('u0'),
      signatureOf('u1'),
    ]);
    expect(
      backgroundApi.serviceSignature.addItemFromSendProcess,
    ).toHaveBeenCalledTimes(2);
  });

  it('runs the bookkeeping once for a tx whose first attempt died inside the broadcast', async () => {
    const { service, vault, backgroundApi } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Broadcast,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    await batchSend(service, unsignedTxs);

    expect(savedHistoryTxids(backgroundApi)).toEqual([signatureOf('u0')]);
    expect(
      backgroundApi.serviceSignature.addItemFromSendProcess,
    ).toHaveBeenCalledTimes(1);
  });

  it('reuses the signed tx when an ambiguous broadcast failure turns out to have landed', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Broadcast,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    const result = await batchSend(service, unsignedTxs);

    expect(vault.checkSignedTxBroadcastStatus).toHaveBeenCalledWith({
      signedTx: expect.objectContaining({ txid: signatureOf('u0') }),
      attemptedAt: expect.any(Number),
      // no node ever returned a txid for it
      isAcceptedByNode: false,
    });
    expect(signedUuids(vault)).toEqual(['u0']);
    expect(broadcastTxids(vault)).toEqual([signatureOf('u0')]);
    expect(result).toHaveLength(1);
    expect(result[0].signedTx.txid).toBe(signatureOf('u0'));
  });

  it('signs a fresh tx when the chain reports the failed broadcast can never land', async () => {
    const { service, vault, broadcastRecords } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.NotBroadcast,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    const result = await batchSend(service, unsignedTxs);

    expect(signedUuids(vault)).toEqual(['u0', 'u0']);
    expect(broadcastTxids(vault)).toEqual([
      signatureOf('u0'),
      signatureOf('u0'),
    ]);
    expect(result).toHaveLength(1);
    expect(broadcastRecords.deleteRecord).toHaveBeenCalledWith('u0');
  });

  it('signs a fresh tx after an ambiguous failure on a chain that cannot tell', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Unknown,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    await batchSend(service, unsignedTxs);

    expect(signedUuids(vault)).toEqual(['u0', 'u0']);
  });

  it('re-signs a tx that got a txid but was later dropped by the chain', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.NotBroadcast,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow();
    await batchSend(service, unsignedTxs);

    expect(signedUuids(vault)).toEqual(['u0', 'u1', 'u0', 'u1']);
  });

  it('replays a tx that got a txid when the chain cannot tell', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Unknown,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow();
    const result = await batchSend(service, unsignedTxs);

    expect(signedUuids(vault)).toEqual(['u0', 'u1', 'u1']);
    expect(result).toHaveLength(2);
  });

  it('surfaces the status lookup error instead of signing again', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockRejectedValue(
      new OneKeyLocalError('rpc unreachable'),
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
      'rpc unreachable',
    );

    expect(signedUuids(vault)).toEqual(['u0']);
    expect(broadcastTxids(vault)).toEqual([signatureOf('u0')]);
  });

  it('forgets a signed tx the node rejected outright so the retry signs immediately', async () => {
    const { service, vault, broadcastRecords } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    failBroadcastOnce(vault, 'Transaction expired');
    vault.isSignedTxRejectedByBroadcast.mockResolvedValue(true);

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('expired');
    await batchSend(service, unsignedTxs);

    expect(broadcastRecords.deleteRecord).toHaveBeenCalledWith('u0');
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
    expect(signedUuids(vault)).toEqual(['u0', 'u0']);
  });

  it('keeps the record when a later attempt of the same payload is rejected after an ambiguous one', async () => {
    const { service, vault, backgroundApi, broadcastRecords } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    backgroundApi.serviceNetwork.getVaultSettings.mockResolvedValue({
      maxRetryBroadcastTxCount: 1,
      minRetryBroadcastTxInterval: 0,
      nonceRequired: false,
    });
    vault.checkShouldRetryBroadcastTx.mockResolvedValue(true);
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    failBroadcastOnce(vault, 'Transaction expired');
    vault.isSignedTxRejectedByBroadcast.mockImplementation(
      async (error: Error) => error.message === 'Transaction expired',
    );
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Broadcast,
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('expired');
    expect(broadcastRecords.deleteRecord).not.toHaveBeenCalled();

    const result = await batchSend(service, unsignedTxs);

    expect(vault.checkSignedTxBroadcastStatus).toHaveBeenCalledTimes(1);
    expect(signedUuids(vault)).toEqual(['u0']);
    expect(result[0].signedTx.txid).toBe(signatureOf('u0'));
  });

  it('never treats a sign-only request as broadcast', async () => {
    const { service, vault, broadcastRecords } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];

    await batchSend(service, unsignedTxs, { signOnly: true });
    await batchSend(service, unsignedTxs, { signOnly: true });

    expect(signedUuids(vault)).toEqual(['u0', 'u0']);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    expect(broadcastRecords.upsertRecord).not.toHaveBeenCalled();
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
  });

  it('keeps no signed payload for a local-scan chain, so a retry signs again', async () => {
    const { service, vault, backgroundApi, broadcastRecords } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0')];
    backgroundApi.serviceNetwork.getVaultSettings.mockResolvedValue({
      maxRetryBroadcastTxCount: 0,
      minRetryBroadcastTxInterval: 0,
      nonceRequired: false,
      localWallet: {},
    });
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    await batchSend(service, unsignedTxs);

    expect(broadcastRecords.upsertRecord).not.toHaveBeenCalled();
    expect(broadcastRecords.records.size).toBe(0);
    expect(signedUuids(vault)).toEqual(['u0', 'u0']);
    expect(broadcastTxids(vault)).toEqual([
      signatureOf('u0'),
      signatureOf('u0'),
    ]);
  });

  it('honors the background tracking cache before consulting persisted records', async () => {
    const { service, vault, backgroundApi } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    await expect(
      batchSend(service, unsignedTxs, { sentTxsTrackingId: 'tracking-1' }),
    ).rejects.toThrow();
    jest.clearAllMocks();

    const result = await batchSend(service, unsignedTxs, {
      sentTxsTrackingId: 'tracking-1',
    });

    expect(
      vault.checkSignedTxBroadcastStatus.mock.calls.map(
        ([{ signedTx }]: [{ signedTx: ISignedTxPro }]) => signedTx.txid,
      ),
    ).not.toContain(signatureOf('u0'));
    expect(signedUuids(vault)).toEqual(['u1']);
    expect(result.map((item) => item.signedTx.txid)).toEqual([
      signatureOf('u0'),
      signatureOf('u1'),
    ]);
    expect(savedHistoryTxids(backgroundApi)).toEqual([signatureOf('u1')]);
  });

  // OK-67090. A chunk after the first is rebuilt on fresh inputs before it is
  // signed (BTC re-selects its UTXOs). If its broadcast then fails without a
  // verdict and the node did take it, a retry that rebuilds once more picks
  // other inputs and pays the same recipients a second time.
  describe('an attempt that left the device with no verdict', () => {
    // Stands in for coin selection: every refresh yields a tx on new inputs.
    function reselectOnRefresh(vault: ReturnType<typeof makeService>['vault']) {
      let round = 0;
      vault.refreshUnsignedTxBeforeBatchSign.mockImplementation(
        async (tx: IUnsignedTxPro) => {
          round += 1;
          return { ...tx, encodedTx: `reselected-${round}-${tx.uuid ?? ''}` };
        },
      );
    }

    function broadcastPayloads(vault: ReturnType<typeof makeService>['vault']) {
      return vault.broadcastTransaction.mock.calls.map(
        ([{ signedTx }]) => signedTx.encodedTx,
      );
    }

    it('sends the stored payload again instead of signing a tx rebuilt on other inputs', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault, backgroundApi } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      reselectOnRefresh(vault);
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      const result = await batchSend(service, unsignedTxs);

      // u1 was signed once, on the inputs of its first refresh; the retry's
      // second refresh produced another tx, and that one was never signed
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
      expect(broadcastPayloads(vault)).toEqual([
        'encoded-u0',
        'reselected-1-u1',
        'reselected-1-u1',
      ]);
      expect(vault.isUnsignedTxConflictingWithSignedTx).toHaveBeenCalledWith({
        unsignedTx: expect.objectContaining({
          uuid: 'u1',
          encodedTx: 'reselected-2-u1',
        }),
        signedTx: expect.objectContaining({ encodedTx: 'reselected-1-u1' }),
      });
      expect(result).toHaveLength(2);
      expect(store.records.get('u1')).toMatchObject({
        isBroadcast: true,
        isSettled: true,
      });
      // the history describes the tx that is on the wire
      expect(vault.buildDecodedTx).toHaveBeenLastCalledWith(
        expect.objectContaining({
          unsignedTx: expect.objectContaining({
            uuid: 'u1',
            encodedTx: 'reselected-1-u1',
          }),
        }),
      );
      expect(savedHistoryTxids(backgroundApi)).toEqual([
        signatureOf('u0'),
        signatureOf('u1'),
      ]);
    });

    it('keeps the stored payload when sending it again fails too', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      reselectOnRefresh(vault);
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'txn-already-in-mempool');

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
        'txn-already-in-mempool',
      );

      expect(store.records.get('u1')).toMatchObject({
        isBroadcast: false,
        signedTx: expect.objectContaining({ encodedTx: 'reselected-1-u1' }),
      });

      // a third attempt still has the first payload and nothing else to send
      await batchSend(service, unsignedTxs);
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
      expect(broadcastPayloads(vault).slice(1)).toEqual([
        'reselected-1-u1',
        'reselected-1-u1',
        'reselected-1-u1',
      ]);
    });

    // "Nonce already used" for a payload that left the device earlier is
    // what that payload having landed looks like. Dropping the record on it
    // would let the next retry sign a tx on a fresh nonce: a second payment.
    it('keeps the stored payload when the node refuses it outright on the second send', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      reselectOnRefresh(vault);
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'nonce already used');
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        async (error: unknown) =>
          (error as Error).message === 'nonce already used',
      );

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
        'nonce already used',
      );

      expect(store.records.get('u1')).toMatchObject({
        isBroadcast: false,
        signedTx: expect.objectContaining({ encodedTx: 'reselected-1-u1' }),
      });
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
    });

    it('keeps the record of a tx signed again when the node refuses that one outright', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0')];
      // same nonce on both attempts: signing again is allowed
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(true);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'nonce already used');
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        async (error: unknown) =>
          (error as Error).message === 'nonce already used',
      );

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
        'nonce already used',
      );

      // the uuid still remembers that a payload of its own may be out there
      expect(store.records.get('u0')).toMatchObject({ isBroadcast: false });
      expect(signedUuids(vault)).toEqual(['u0', 'u0']);
    });

    it('replays the stored tx once the chain shows it landed, without sending it again', async () => {
      const { service, vault } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      reselectOnRefresh(vault);
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      vault.checkSignedTxBroadcastStatus.mockResolvedValue(
        ESignedTxBroadcastStatus.Broadcast,
      );

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      const result = await batchSend(service, unsignedTxs);

      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(2);
      expect(vault.isUnsignedTxConflictingWithSignedTx).not.toHaveBeenCalled();
      expect(result).toHaveLength(2);
    });

    it('signs again when the chain can execute only one of the two txs', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0')];
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(true);

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      await batchSend(service, unsignedTxs);

      expect(signedUuids(vault)).toEqual(['u0', 'u0']);
      // the earlier payload is never dropped ahead of the new signature
      expect(store.deleteRecord).not.toHaveBeenCalled();
      expect(store.records.get('u0')).toMatchObject({ isBroadcast: true });
    });

    // Stands in for a real signature: the bytes and the tx id follow the
    // payload, so a tx signed again after an edit is a different tx.
    function signByPayload(vault: ReturnType<typeof makeService>['vault']) {
      vault.signTransaction.mockImplementation(
        async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) =>
          ({
            txid: `sig-${String(unsignedTx.encodedTx)}`,
            rawTx: `raw-${String(unsignedTx.encodedTx)}`,
            encodedTx: unsignedTx.encodedTx,
          }) as ISignedTxPro,
      );
    }

    // Stands in for the EVM proof: payloads named `nonce-N/...` exclude each
    // other when N is the same.
    function conflictBySameNonce(
      vault: ReturnType<typeof makeService>['vault'],
    ) {
      const nonceOf = (encodedTx: unknown) => String(encodedTx).split('/')[0];
      vault.isUnsignedTxConflictingWithSignedTx.mockImplementation(
        async ({
          unsignedTx,
          signedTx,
        }: {
          unsignedTx: IUnsignedTxPro;
          signedTx: ISignedTxPro;
        }) => nonceOf(unsignedTx.encodedTx) === nonceOf(signedTx.encodedTx),
      );
    }

    // Stands in for the BTC proof: payloads named `in:X,Y` exclude each
    // other when they spend a common input.
    function conflictBySharedInput(
      vault: ReturnType<typeof makeService>['vault'],
    ) {
      const inputsOf = (encodedTx: unknown) =>
        String(encodedTx).replace('in:', '').split(',');
      vault.isUnsignedTxConflictingWithSignedTx.mockImplementation(
        async ({
          unsignedTx,
          signedTx,
        }: {
          unsignedTx: IUnsignedTxPro;
          signedTx: ISignedTxPro;
        }) =>
          inputsOf(unsignedTx.encodedTx).some((item) =>
            inputsOf(signedTx.encodedTx).includes(item),
          ),
      );
    }

    function signedPayloads(vault: ReturnType<typeof makeService>['vault']) {
      return vault.signTransaction.mock.calls.map(
        ([{ unsignedTx }]) => unsignedTx.encodedTx,
      );
    }

    const sendPayload = (service: ServiceSend, encodedTx: string) =>
      batchSend(service, [
        { ...buildUnsignedTx('u0'), encodedTx } as IUnsignedTxPro,
      ]);

    // The proof only allows a new signature; it does not make the earlier
    // payload go away. A signature that is then cancelled left the record
    // deleted, and the next retry, on a fresh nonce, signed a second payment.
    it('keeps the earlier payload on record when the new signature is cancelled', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySameNonce(vault);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(sendPayload(service, 'nonce-5/fee-1')).rejects.toThrow(
        'timeout',
      );
      // same nonce, so signing again is allowed; the user cancels on the device
      vault.signTransaction.mockImplementationOnce(async () => {
        throw new OneKeyLocalError('cancelled on device');
      });
      await expect(sendPayload(service, 'nonce-5/fee-2')).rejects.toThrow(
        'cancelled',
      );

      expect(store.records.get('u0')).toMatchObject({
        isBroadcast: false,
        signedTx: expect.objectContaining({ encodedTx: 'nonce-5/fee-1' }),
      });

      // the first payload landed meanwhile and the page took the next nonce
      await sendPayload(service, 'nonce-6/fee-2');

      expect(signedPayloads(vault)).toEqual(['nonce-5/fee-1', 'nonce-5/fee-2']);
      expect(broadcastPayloads(vault)).toEqual([
        'nonce-5/fee-1',
        'nonce-5/fee-1',
      ]);
    });

    // Same nonce proves the chain takes one of the two, not which one. With
    // only the replacement on record, the payload that did land could never
    // be found and the retry kept sending a tx that cannot land.
    it('replays a replaced payload once the chain shows it is the one that landed', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySameNonce(vault);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'nonce already used');
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        async (error: unknown) =>
          (error as Error).message === 'nonce already used',
      );

      await expect(sendPayload(service, 'nonce-5/fee-1')).rejects.toThrow(
        'timeout',
      );
      await expect(sendPayload(service, 'nonce-5/fee-2')).rejects.toThrow(
        'nonce already used',
      );

      expect(store.records.get('u0')).toMatchObject({
        signedTx: expect.objectContaining({ encodedTx: 'nonce-5/fee-2' }),
        supersededSignedTxs: [
          expect.objectContaining({ encodedTx: 'nonce-5/fee-1' }),
        ],
      });

      vault.checkSignedTxBroadcastStatus.mockImplementation(
        async ({ signedTx }: { signedTx: ISignedTxPro }) =>
          signedTx.encodedTx === 'nonce-5/fee-1'
            ? ESignedTxBroadcastStatus.Broadcast
            : ESignedTxBroadcastStatus.Unknown,
      );
      const result = await sendPayload(service, 'nonce-6/fee-2');

      expect(result[0].signedTx.encodedTx).toBe('nonce-5/fee-1');
      expect(signedPayloads(vault)).toEqual(['nonce-5/fee-1', 'nonce-5/fee-2']);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(2);
      const record = store.records.get('u0');
      expect(record).toMatchObject({
        isBroadcast: true,
        isSettled: true,
        signedTx: expect.objectContaining({ encodedTx: 'nonce-5/fee-1' }),
      });
      expect(record?.supersededSignedTxs).toBeUndefined();
    });

    // A spends X, B spends X and Y, C spends Y. A/B and B/C exclude each
    // other, A/C do not: judged against B alone, C would be signed and could
    // confirm next to A.
    it('signs a new tx only when it excludes every payload still on record', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySharedInput(vault);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(sendPayload(service, 'in:X')).rejects.toThrow('timeout');
      await expect(sendPayload(service, 'in:X,Y')).rejects.toThrow('timeout');
      await sendPayload(service, 'in:Y');

      expect(signedPayloads(vault)).toEqual(['in:X', 'in:X,Y']);
      // the latest stored payload excludes the first one, so it is the one
      // that is safe to send again
      expect(broadcastPayloads(vault)).toEqual(['in:X', 'in:X,Y', 'in:X,Y']);
    });

    it('drops only the payloads the chain ruled out', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySameNonce(vault);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(sendPayload(service, 'nonce-5/fee-1')).rejects.toThrow(
        'timeout',
      );
      await expect(sendPayload(service, 'nonce-5/fee-2')).rejects.toThrow(
        'timeout',
      );
      vault.checkSignedTxBroadcastStatus.mockImplementation(
        async ({ signedTx }: { signedTx: ISignedTxPro }) =>
          signedTx.encodedTx === 'nonce-5/fee-2'
            ? ESignedTxBroadcastStatus.NotBroadcast
            : ESignedTxBroadcastStatus.Unknown,
      );
      await sendPayload(service, 'nonce-5/fee-3');

      expect(signedPayloads(vault)).toEqual([
        'nonce-5/fee-1',
        'nonce-5/fee-2',
        'nonce-5/fee-3',
      ]);
      expect(store.records.get('u0')).toMatchObject({
        isBroadcast: true,
        signedTx: expect.objectContaining({ encodedTx: 'nonce-5/fee-3' }),
        supersededSignedTxs: [
          expect.objectContaining({ encodedTx: 'nonce-5/fee-1' }),
        ],
      });
    });

    // The confirm page takes a fresh nonce on every submit. Decoded from that
    // tx, the history would pair the landed tx id with a nonce it never used,
    // and the next send would skip a nonce.
    it('records a replayed tx as the stored payload, not the tx the caller rebuilt', async () => {
      const { service, vault, backgroundApi } = makeService();
      signByPayload(vault);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(sendPayload(service, 'nonce-5/fee-1')).rejects.toThrow(
        'timeout',
      );
      vault.checkSignedTxBroadcastStatus.mockResolvedValue(
        ESignedTxBroadcastStatus.Broadcast,
      );
      const result = await sendPayload(service, 'nonce-6/fee-1');

      expect(result[0].signedTx.encodedTx).toBe('nonce-5/fee-1');
      expect(vault.buildDecodedTx).toHaveBeenLastCalledWith(
        expect.objectContaining({
          unsignedTx: expect.objectContaining({ encodedTx: 'nonce-5/fee-1' }),
        }),
      );
      expect(savedHistoryTxids(backgroundApi)).toEqual(['sig-nonce-5/fee-1']);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    });

    // Both sends carry a sponsor quote, as the confirm page does after it
    // re-estimated for the nonce the user corrected.
    const sendSponsoredPayload = (service: ServiceSend, encodedTx: string) =>
      service.batchSignAndSendTransaction({
        accountId,
        networkId,
        unsignedTxs: [
          { ...buildUnsignedTx('u0'), encodedTx } as IUnsignedTxPro,
        ],
        signOnly: false,
        transferPayload: undefined,
        gasAccountUiState: {
          selectedPayer: 'gasAccount',
          gasAccountQuote: { quoteId: `quote-${encodedTx}` },
        },
      } as unknown as Parameters<
        ServiceSend['batchSignAndSendTransaction']
      >[0]);

    // Stands in for the EVM verdict: only an admission refusal (40209, the
    // quote was bound to another nonce) proves the tx was never executed.
    function refuseSponsoredSendOnce(
      vault: ReturnType<typeof makeService>['vault'],
      code: number,
    ) {
      vault.broadcastTransaction.mockImplementationOnce(async () => {
        throw Object.assign(new Error(`sponsor error ${code}`), { code });
      });
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        async (error: unknown) => (error as { code?: number }).code === 40_209,
      );
    }

    // The refused payload stayed on record as an attempt with no verdict.
    // The corrected tx does not exclude it (another nonce), so it was sent
    // again in place of the corrected one, and refused for the same reason
    // on every retry.
    it('signs the corrected tx after the sponsor refused the first one at admission', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySameNonce(vault);
      refuseSponsoredSendOnce(vault, 40_209);

      await expect(
        sendSponsoredPayload(service, 'nonce-5/fee-1'),
      ).rejects.toMatchObject({ code: 40_209 });
      expect(store.records.has('u0')).toBe(false);

      const result = await sendSponsoredPayload(service, 'nonce-6/fee-1');

      expect(signedPayloads(vault)).toEqual(['nonce-5/fee-1', 'nonce-6/fee-1']);
      expect(broadcastPayloads(vault)).toEqual([
        'nonce-5/fee-1',
        'nonce-6/fee-1',
      ]);
      expect(result[0].signedTx.encodedTx).toBe('nonce-6/fee-1');
    });

    // An execute failure may have reached the chain: the corrected nonce
    // must not become a second payment next to the first one.
    it('sends the stored payload again after a sponsored send whose result is unknown', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      signByPayload(vault);
      conflictBySameNonce(vault);
      refuseSponsoredSendOnce(vault, 90_205);

      await expect(
        sendSponsoredPayload(service, 'nonce-5/fee-1'),
      ).rejects.toMatchObject({ code: 90_205 });
      expect(store.records.get('u0')).toMatchObject({ isBroadcast: false });

      await sendSponsoredPayload(service, 'nonce-6/fee-1');

      expect(signedPayloads(vault)).toEqual(['nonce-5/fee-1']);
      expect(broadcastPayloads(vault)).toEqual([
        'nonce-5/fee-1',
        'nonce-5/fee-1',
      ]);
    });

    // The stored payload may be what spent the coins a refresh needs. The
    // refresh then fails before anything is compared, and the chunk could
    // never be sent again although its signed tx is on record.
    it('sends the stored payload again when the refresh of its chunk fails', async () => {
      const { service, vault } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
      vault.refreshUnsignedTxBeforeBatchSign.mockRejectedValueOnce(
        new OneKeyLocalError('Insufficient balance'),
      );
      const result = await batchSend(service, unsignedTxs);

      expect(result).toHaveLength(2);
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
      expect(broadcastTxids(vault)).toEqual([
        signatureOf('u0'),
        signatureOf('u1'),
        signatureOf('u1'),
      ]);
      expect(vault.isUnsignedTxConflictingWithSignedTx).not.toHaveBeenCalled();
    });

    it('still fails on a refresh error when no earlier payload is on record', async () => {
      const { service, vault } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      vault.refreshUnsignedTxBeforeBatchSign.mockRejectedValueOnce(
        new OneKeyLocalError('Insufficient balance'),
      );

      await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
        'Insufficient balance',
      );
      expect(signedUuids(vault)).toEqual(['u0']);
    });

    it('sends the stored payload again for a caller that signs and sends directly', async () => {
      const { service, vault } = makeService();
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      const send = (encodedTx: string) =>
        service.signAndSendTransaction({
          accountId,
          networkId,
          unsignedTx: { ...buildUnsignedTx('u0'), encodedTx },
          signOnly: false,
        });

      await expect(send('built-on-nonce-5')).rejects.toThrow('timeout');
      // the caller rebuilt its tx on a fresh nonce and kept the uuid
      const signedTx = await send('built-on-nonce-6');

      expect(signedUuids(vault)).toEqual(['u0']);
      expect(broadcastPayloads(vault)).toEqual([
        'built-on-nonce-5',
        'built-on-nonce-5',
      ]);
      expect(signedTx.encodedTx).toBe('built-on-nonce-5');
    });

    // Swap, Perps deposit and Market send decode and save history on their
    // own after this call, from the tx they hold.
    it('lets a caller that signs and sends directly record the payload on the wire', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      vault.isUnsignedTxConflictingWithSignedTx.mockResolvedValue(false);
      const rebuiltTx = { ...buildUnsignedTx('u0'), encodedTx: 'nonce-6' };
      const send = (encodedTx: string) =>
        service.signAndSendTransaction({
          accountId,
          networkId,
          unsignedTx: { ...buildUnsignedTx('u0'), encodedTx },
          signOnly: false,
        });
      const decode = (signedTx: ISignedTxPro) =>
        service.buildDecodedTx({
          accountId,
          networkId,
          unsignedTx: cloneDeep(rebuiltTx),
          signedTx,
          saveToLocalHistory: true,
        });

      await expect(send('nonce-5')).rejects.toThrow('timeout');
      const signedTx = await send('nonce-6');

      expect(signedTx.isReplayedPayload).toBe(true);
      // the mark describes this result only, never the stored record
      expect(
        store.records.get('u0')?.signedTx.isReplayedPayload,
      ).toBeUndefined();
      await decode(signedTx);
      expect(vault.buildDecodedTx).toHaveBeenLastCalledWith(
        expect.objectContaining({
          unsignedTx: expect.objectContaining({
            uuid: 'u0',
            encodedTx: 'nonce-5',
          }),
        }),
      );

      // a signature of the caller's own tx is decoded from that tx
      await decode({ ...signedTx, isReplayedPayload: undefined });
      expect(vault.buildDecodedTx).toHaveBeenLastCalledWith(
        expect.objectContaining({
          unsignedTx: expect.objectContaining({ encodedTx: 'nonce-6' }),
        }),
      );
    });

    it('tells the confirm page which txs have no verdict, so it keeps them as they are', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [
        buildUnsignedTx('u0'),
        buildUnsignedTx('u1'),
        buildUnsignedTx('u2'),
      ];
      vault.broadcastTransaction.mockImplementationOnce(
        async ({ signedTx }) => ({ txid: signedTx.txid }),
      );
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

      await expect(
        batchSend(service, unsignedTxs, { sentTxsTrackingId: 'screen-1' }),
      ).rejects.toThrow('timeout');

      // u0 went out, u1 left the device with no verdict, u2 was never signed
      expect(
        await service.getBatchBroadcastedTxUuids({
          sentTxsTrackingId: 'screen-1',
          uuids: ['u0', 'u1', 'u2'],
        }),
      ).toEqual([
        { uuid: 'u0', recorded: true },
        { uuid: 'u1', recorded: false, isAmbiguous: true },
      ]);
    });

    it('reports a tx the persisted record knows went out after the tracking cache is gone', async () => {
      const store = createBroadcastRecordsStore();
      const first = makeService(store);
      await batchSend(first.service, [buildUnsignedTx('u0')], {
        sentTxsTrackingId: 'screen-1',
      });

      // a new background runtime: the in-memory tracking is empty
      const second = makeService(store);
      expect(
        await second.service.getBatchBroadcastedTxUuids({
          sentTxsTrackingId: 'screen-1',
          uuids: ['u0'],
        }),
      ).toEqual([{ uuid: 'u0', recorded: true }]);
    });

    // With the account named, the lookup settles a record the way a retry
    // settles it before signing, so the confirm page shows what a retry does.
    describe('a lookup that names the account', () => {
      const lookup = (service: ServiceSend) =>
        service.getBatchBroadcastedTxUuids({
          sentTxsTrackingId: 'screen-1',
          uuids: ['u0'],
          networkId,
          accountId,
        });

      it('reports a tx with no verdict as sent once the chain shows it landed', async () => {
        const store = createBroadcastRecordsStore();
        const { service, vault } = makeService(store);
        failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
        await expect(
          batchSend(service, [buildUnsignedTx('u0')], {
            sentTxsTrackingId: 'screen-1',
          }),
        ).rejects.toThrow('timeout');
        vault.checkSignedTxBroadcastStatus.mockResolvedValue(
          ESignedTxBroadcastStatus.Broadcast,
        );

        expect(await lookup(service)).toEqual([
          { uuid: 'u0', recorded: false },
        ]);
      });

      it('reports a tx the chain ruled out, which a retry signs again', async () => {
        const store = createBroadcastRecordsStore();
        const { service, vault } = makeService(store);
        failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
        await expect(
          batchSend(service, [buildUnsignedTx('u0')], {
            sentTxsTrackingId: 'screen-1',
          }),
        ).rejects.toThrow('timeout');
        vault.checkSignedTxBroadcastStatus.mockResolvedValue(
          ESignedTxBroadcastStatus.NotBroadcast,
        );

        expect(await lookup(service)).toEqual([
          { uuid: 'u0', recorded: false, isRuledOut: true },
        ]);
        expect(store.records.has('u0')).toBe(false);
        // nothing is on record any more, so the next lookup is silent
        expect(await lookup(service)).toEqual([]);
      });

      it('keeps the record as the device has it when the chain cannot be asked', async () => {
        const store = createBroadcastRecordsStore();
        const { service, vault } = makeService(store);
        failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
        await expect(
          batchSend(service, [buildUnsignedTx('u0')], {
            sentTxsTrackingId: 'screen-1',
          }),
        ).rejects.toThrow('timeout');
        vault.checkSignedTxBroadcastStatus.mockRejectedValue(
          new Error('rpc unreachable'),
        );

        expect(await lookup(service)).toEqual([
          { uuid: 'u0', recorded: false, isAmbiguous: true },
        ]);
        expect(store.records.has('u0')).toBe(true);
      });
    });
  });

  // The confirm page leaves a tx that was broadcast but not recorded out of
  // the amount and recipients of a retry, and names it in
  // `replayOnlyTxUuids`.
  describe('a retry whose confirmation left a broadcast tx out', () => {
    const failHistoryOnce = (
      backgroundApi: ReturnType<typeof makeService>['backgroundApi'],
    ) =>
      backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockRejectedValueOnce(
        new OneKeyLocalError('history db locked'),
      );

    it('finishes the record of that tx without signing it again', async () => {
      const { service, vault, backgroundApi } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      failHistoryOnce(backgroundApi);
      await expect(
        batchSend(service, unsignedTxs, { sentTxsTrackingId: 'screen-1' }),
      ).rejects.toThrow('history db locked');

      await batchSend(service, unsignedTxs, {
        sentTxsTrackingId: 'screen-1',
        replayOnlyTxUuids: ['u0'],
      });

      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
      expect(broadcastTxids(vault)).toEqual([
        signatureOf('u0'),
        signatureOf('u1'),
      ]);
    });

    it('replays that tx from the persisted record after a background restart', async () => {
      const store = createBroadcastRecordsStore();
      const first = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      failHistoryOnce(first.backgroundApi);
      await expect(
        batchSend(first.service, unsignedTxs, {
          sentTxsTrackingId: 'screen-1',
        }),
      ).rejects.toThrow('history db locked');

      const second = makeService(store);
      await batchSend(second.service, unsignedTxs, {
        sentTxsTrackingId: 'screen-1',
        replayOnlyTxUuids: ['u0'],
      });

      expect(signedUuids(second.vault)).toEqual(['u1']);
      expect(savedHistoryTxids(second.backgroundApi)).toEqual([
        signatureOf('u0'),
        signatureOf('u1'),
      ]);
    });

    it('rejects before signing when the chain ruled that tx out since', async () => {
      const store = createBroadcastRecordsStore();
      const first = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      failHistoryOnce(first.backgroundApi);
      await expect(
        batchSend(first.service, unsignedTxs, {
          sentTxsTrackingId: 'screen-1',
        }),
      ).rejects.toThrow('history db locked');

      // a new background runtime, and the tx was dropped without landing
      const second = makeService(store);
      second.vault.checkSignedTxBroadcastStatus.mockResolvedValue(
        ESignedTxBroadcastStatus.NotBroadcast,
      );
      await expect(
        batchSend(second.service, unsignedTxs, {
          sentTxsTrackingId: 'screen-1',
          replayOnlyTxUuids: ['u0'],
        }),
      ).rejects.toThrow('have changed since it was shown');
      expect(signedUuids(second.vault)).toEqual([]);
      expect(broadcastTxids(second.vault)).toEqual([]);

      // a confirmation that includes it again signs it
      await batchSend(second.service, unsignedTxs, {
        sentTxsTrackingId: 'screen-1',
      });
      expect(signedUuids(second.vault)).toEqual(['u0', 'u1']);
    });

    // The other direction: a tx the confirmation showed as a payment.
    it('rejects before signing when a tx shown as a payment landed since', async () => {
      const store = createBroadcastRecordsStore();
      const { service, vault } = makeService(store);
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      // u0 left the device with no verdict, so the review still counts it
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      await expect(
        batchSend(service, unsignedTxs, { sentTxsTrackingId: 'screen-1' }),
      ).rejects.toThrow('timeout');
      answerStatusByTxid(vault, [signatureOf('u0')]);

      await expect(
        batchSend(service, unsignedTxs, {
          sentTxsTrackingId: 'screen-1',
          replayOnlyTxUuids: [],
        }),
      ).rejects.toThrow('have changed since it was shown');
      expect(signedUuids(vault)).toEqual(['u0']);
      expect(broadcastTxids(vault)).toEqual([signatureOf('u0')]);

      // a confirmation that leaves it out records it and pays the rest
      await batchSend(service, unsignedTxs, {
        sentTxsTrackingId: 'screen-1',
        replayOnlyTxUuids: ['u0'],
      });
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
    });

    it('rejects a tx shown as a payment that an earlier attempt already recorded', async () => {
      const { service, vault } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      await batchSend(service, [unsignedTxs[0]], {
        sentTxsTrackingId: 'screen-1',
      });

      await expect(
        batchSend(service, unsignedTxs, {
          sentTxsTrackingId: 'screen-1',
          replayOnlyTxUuids: [],
        }),
      ).rejects.toThrow('have changed since it was shown');
      expect(signedUuids(vault)).toEqual(['u0']);
    });

    it('checks nothing for a caller that names no decision', async () => {
      const { service, vault } = makeService();
      const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
      await batchSend(service, [unsignedTxs[0]], {
        sentTxsTrackingId: 'screen-1',
      });

      await batchSend(service, unsignedTxs, { sentTxsTrackingId: 'screen-1' });
      expect(signedUuids(vault)).toEqual(['u0', 'u1']);
    });

    it('rejects before signing when no record of that tx is left', async () => {
      const { service, vault } = makeService();

      await expect(
        batchSend(service, [buildUnsignedTx('u0'), buildUnsignedTx('u1')], {
          sentTxsTrackingId: 'screen-1',
          replayOnlyTxUuids: ['u0'],
        }),
      ).rejects.toThrow('have changed since it was shown');
      expect(signedUuids(vault)).toEqual([]);
    });
  });

  it('replays an already broadcast tx for callers that sign and send directly', async () => {
    const { service, vault } = makeService();
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    vault.checkSignedTxBroadcastStatus.mockResolvedValue(
      ESignedTxBroadcastStatus.Broadcast,
    );
    const send = () =>
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx: cloneDeep(unsignedTx),
        signOnly: false,
      });

    await expect(send()).rejects.toThrow('timeout');
    const signedTx = await send();

    expect(signedTx.txid).toBe(signatureOf('u0'));
    expect(signedTx.isReplayedPayload).toBe(true);
    expect(signedUuids(vault)).toEqual(['u0']);
    expect(broadcastTxids(vault)).toEqual([signatureOf('u0')]);
  });

  it('settles a direct send as soon as the node accepts it, so the store stays bounded', async () => {
    const store = createBroadcastRecordsStore();
    const { service } = makeService(store);

    await service.signAndSendTransaction({
      accountId,
      networkId,
      unsignedTx: buildUnsignedTx('u0'),
      signOnly: false,
    });

    expect(store.records.get('u0')).toMatchObject({
      isBroadcast: true,
      isSettled: true,
    });
  });

  it('keeps a batch record unsettled until the loop finished its bookkeeping', async () => {
    const store = createBroadcastRecordsStore();
    const { service, backgroundApi } = makeService(store);
    backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockRejectedValueOnce(
      new Error('history write failed'),
    );

    await expect(batchSend(service, [buildUnsignedTx('u0')])).rejects.toThrow(
      'history write failed',
    );
    expect(store.records.get('u0')).toMatchObject({
      isBroadcast: true,
      isSettled: false,
    });

    await batchSend(service, [buildUnsignedTx('u0')]);
    expect(store.records.get('u0')).toMatchObject({ isSettled: true });
  });

  it('keeps the record across a background runtime restart', async () => {
    const store = createBroadcastRecordsStore();
    const first = makeService(store);
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    first.vault.broadcastTransaction.mockImplementationOnce(
      async ({ signedTx }) => ({ txid: signedTx.txid }),
    );
    failBroadcastOnce(first.vault, 'network down');
    await expect(batchSend(first.service, unsignedTxs)).rejects.toThrow();

    const second = makeService(store);
    answerStatusByTxid(second.vault, [signatureOf('u0')]);
    const result = await batchSend(second.service, unsignedTxs);

    expect(signedUuids(second.vault)).toEqual(['u1']);
    expect(result.map((item) => item.signedTx.txid)).toEqual([
      signatureOf('u0'),
      signatureOf('u1'),
    ]);
  });

  it('announces each chunk that left the device, on the first run and again when the retry replays it', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'network down');
    answerStatusByTxid(vault, [signatureOf('u0')]);

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
      'network down',
    );
    // The batch promise rejects with no partial result, so this event is the
    // only way the review page learns that the first chunk is already on chain.
    expect(announcedBroadcasts()).toEqual([
      { uuid: 'u0', txid: signatureOf('u0'), networkId, accountId },
    ]);

    (appEventBus.emit as jest.Mock).mockClear();
    await batchSend(service, unsignedTxs);

    expect(announcedBroadcasts()).toEqual([
      { uuid: 'u0', txid: signatureOf('u0'), networkId, accountId },
      { uuid: 'u1', txid: signatureOf('u1'), networkId, accountId },
    ]);
  });

  it('announces a broadcast chunk even when its local bookkeeping fails afterwards', async () => {
    const { service, backgroundApi } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockRejectedValueOnce(
      new OneKeyLocalError('history db locked'),
    );

    await expect(batchSend(service, unsignedTxs)).rejects.toThrow(
      'history db locked',
    );

    // The chunk is on chain and a retry will replay it, so the review page
    // must hear about it regardless of what the bookkeeping did.
    expect(announcedBroadcasts()).toEqual([
      { uuid: 'u0', txid: signatureOf('u0'), networkId, accountId },
    ]);
    await expect(
      service.getBroadcastAcceptanceFactByUuid({
        uuid: 'u0',
        accountId,
        networkId,
      }),
    ).resolves.toEqual({
      status: 'accepted',
      uuid: 'u0',
      txid: signatureOf('u0'),
      networkId,
      accountId,
    });
  });

  it('announces nothing for a sign-only batch', async () => {
    const { service } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];

    await batchSend(service, unsignedTxs, { signOnly: true });

    expect(announcedBroadcasts()).toEqual([]);
  });

  it('attaches a uuid to every prepared tx so a retry can be matched', async () => {
    const { service } = makeService(createBroadcastRecordsStore(), {
      buildUnsignedTx: jest.fn(async () => ({ encodedTx: 'encoded' })),
    });

    const first = await service.prepareSendConfirmUnsignedTx({
      accountId,
      networkId,
      encodedTx: 'encoded',
    });
    const second = await service.prepareSendConfirmUnsignedTx({
      accountId,
      networkId,
      encodedTx: 'encoded',
    });

    expect(first.uuid).toEqual(expect.any(String));
    expect(first.uuid).not.toBe(second.uuid);
  });
});

// OK-67168: a TRON transfer that rents energy is built again on every submit
// and so gets a new txID each time. With no nonce, the chain executes both.
describe('ServiceSend retry of a TRON transfer rebuilt under a new txID', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  // A rebuild moves the ref block and the expiration, hence the txID, and
  // never the contract; an edit on the confirm page changes the contract.
  const tronTx = (txID: string, amount = '1') =>
    ({
      uuid: 'u0',
      encodedTx: {
        txID,
        raw_data: {
          contract: [
            {
              type: 'TransferContract',
              parameter: {
                value: {
                  owner_address: 'TSender',
                  to_address: 'TRecipient',
                  amount,
                },
              },
            },
          ],
        },
      },
      transfersInfo: [{ from: 'TSender', to: 'TRecipient', amount }],
    }) as unknown as IUnsignedTxPro;

  // The vault's own rule, in the loop a confirm page retry runs through.
  function makeTronService() {
    const tronVault = Object.create(VaultTron.prototype) as VaultTron;
    const made = makeService(createBroadcastRecordsStore(), {
      isUnsignedTxConflictingWithSignedTx: (
        params: Parameters<VaultTron['isUnsignedTxConflictingWithSignedTx']>[0],
      ) => tronVault.isUnsignedTxConflictingWithSignedTx(params),
    });
    // as the TRON signer does: the txid is the txID of the tx it was given,
    // and the payload is that tx as JSON with its signature
    made.vault.signTransaction.mockImplementation(
      async ({ unsignedTx }: { unsignedTx: IUnsignedTxPro }) => {
        const encodedTx = unsignedTx.encodedTx as unknown as { txID: string };
        return {
          txid: encodedTx.txID,
          rawTx: JSON.stringify({ ...encodedTx, signature: ['sig'] }),
          encodedTx: unsignedTx.encodedTx,
        } as ISignedTxPro;
      },
    );
    return made;
  }

  it('sends the first transfer again instead of signing the rebuilt one', async () => {
    const { service, vault } = makeTronService();
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

    await expect(batchSend(service, [tronTx('first')])).rejects.toThrow(
      'timeout',
    );
    const result = await batchSend(service, [tronTx('rebuilt')]);

    // one signature, and the chain is offered a single txID
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(broadcastTxids(vault)).toEqual(['first', 'first']);
    expect(result.map(({ signedTx }) => signedTx.txid)).toEqual(['first']);
  });

  it('keeps sending the first transfer however often the page rebuilds it', async () => {
    const { service, vault } = makeTronService();
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    failBroadcastOnce(vault, 'DUP_TRANSACTION_ERROR');

    await expect(batchSend(service, [tronTx('first')])).rejects.toThrow(
      'timeout',
    );
    await expect(batchSend(service, [tronTx('rebuilt-1')])).rejects.toThrow(
      'DUP_TRANSACTION_ERROR',
    );
    await batchSend(service, [tronTx('rebuilt-2')]);

    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(broadcastTxids(vault)).toEqual(['first', 'first', 'first']);
  });

  it('signs again when the page still holds the very tx that was signed', async () => {
    const { service, vault } = makeTronService();
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

    await expect(batchSend(service, [tronTx('first')])).rejects.toThrow(
      'timeout',
    );
    await batchSend(service, [tronTx('first')]);

    // the same txID either way, so the chain still takes it once
    expect(vault.signTransaction).toHaveBeenCalledTimes(2);
    expect(broadcastTxids(vault)).toEqual(['first', 'first']);
  });

  it('stops when the tx was edited since, instead of sending either one', async () => {
    const { service, vault, broadcastRecords } = makeTronService();
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');

    await expect(batchSend(service, [tronTx('first', '100')])).rejects.toThrow(
      'timeout',
    );
    // e.g. an approve whose allowance was lowered on the confirm page
    await expect(batchSend(service, [tronTx('edited', '1')])).rejects.toThrow(
      'differs from what is shown now',
    );

    // nothing new is signed or sent, and the first payload stays on record
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(broadcastTxids(vault)).toEqual(['first']);
    expect(broadcastRecords.records.get('u0')?.signedTx.txid).toBe('first');

    // back to what was signed: the first payload is the one sent again
    await batchSend(service, [tronTx('rebuilt', '100')]);
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(broadcastTxids(vault)).toEqual(['first', 'first']);
  });
});

// OK-67168: TRON rents energy for the tx before the send. Whether that step
// runs depends on what the send does with the tx, so it asks here, with the
// same inputs the send will get.
describe('ServiceSend.getEarlierBroadcastAttempt', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  type IAskOptions = Partial<
    Omit<
      Parameters<ServiceSend['getEarlierBroadcastAttempt']>[0],
      'accountId' | 'networkId' | 'unsignedTx'
    >
  >;

  const ask = (
    service: ServiceSend,
    unsignedTx: IUnsignedTxPro,
    options: IAskOptions = {},
  ) =>
    service.getEarlierBroadcastAttempt({
      accountId,
      networkId,
      unsignedTx: cloneDeep(unsignedTx),
      askChain: true,
      ...options,
    });

  // Flows that bind their own pre-broadcast step to the payload sign again
  // on a retry instead of sending a stored payload.
  const flowsThatSignAgain: Array<[string, IAskOptions]> = [
    [
      'Prime Infini payment',
      { beforeBroadcastAction: { type: 'primeInfiniPayment' } },
    ],
    ['WalletConnect Pay', { wcPayPreBroadcastRecord: { paymentId: 'pay-1' } }],
    ['replace by nonce', { replaceTxInfo: { replaceType: 'speedUp' } }],
  ] as unknown as Array<[string, IAskOptions]>;

  it('finds nothing before the first attempt', async () => {
    const { service, vault } = makeService();

    await expect(ask(service, buildUnsignedTx('u0'))).resolves.toBe(
      EEarlierBroadcastAttempt.None,
    );
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
  });

  it('finds an attempt that left the device with no verdict', async () => {
    const { service, vault } = makeService();
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');

    await expect(ask(service, unsignedTx)).resolves.toBe(
      EEarlierBroadcastAttempt.NoVerdict,
    );
  });

  it('tells the txs of a batch apart', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');

    // u0 went out, u1 left the device with no verdict, u2 was never signed
    await expect(ask(service, buildUnsignedTx('u0'))).resolves.toBe(
      EEarlierBroadcastAttempt.OnNetwork,
    );
    await expect(ask(service, buildUnsignedTx('u1'))).resolves.toBe(
      EEarlierBroadcastAttempt.NoVerdict,
    );
    await expect(ask(service, buildUnsignedTx('u2'))).resolves.toBe(
      EEarlierBroadcastAttempt.None,
    );
  });

  it('lists the txs of a batch that already went out, at no request', async () => {
    const { service, vault } = makeService();
    const unsignedTxs = [buildUnsignedTx('u0'), buildUnsignedTx('u1')];
    vault.broadcastTransaction.mockImplementationOnce(async ({ signedTx }) => ({
      txid: signedTx.txid,
    }));
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, unsignedTxs)).rejects.toThrow('timeout');
    vault.checkSignedTxBroadcastStatus.mockClear();

    // u0 went out, u1 left the device with no verdict, u2 was never signed
    await expect(
      service.getUnsignedTxUuidsOnNetwork({
        accountId,
        networkId,
        unsignedTxs: [...unsignedTxs, buildUnsignedTx('u2')],
      }),
    ).resolves.toEqual(['u0']);
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
  });

  it('finds nothing once the chain ruled the earlier payload out', async () => {
    const store = createBroadcastRecordsStore();
    const { service, vault } = makeService(store);
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');
    answerStatusByTxid(vault, []);

    // the retry signs a new tx, which the step has to pay for again
    await expect(ask(service, unsignedTx)).resolves.toBe(
      EEarlierBroadcastAttempt.None,
    );
    expect(store.records.has('u0')).toBe(false);
  });

  it('reads the record as the device has it when the chain is not asked', async () => {
    const store = createBroadcastRecordsStore();
    const { service, vault } = makeService(store);
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');
    answerStatusByTxid(vault, []);
    vault.checkSignedTxBroadcastStatus.mockClear();

    await expect(ask(service, unsignedTx, { askChain: false })).resolves.toBe(
      EEarlierBroadcastAttempt.NoVerdict,
    );
    // no request, and the record is left for the send to settle
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
    expect(store.records.has('u0')).toBe(true);
  });

  it('finds nothing for a sign-only request, which never reads the records', async () => {
    const { service, vault } = makeService();
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');
    vault.checkSignedTxBroadcastStatus.mockClear();

    await expect(ask(service, unsignedTx, { signOnly: true })).resolves.toBe(
      EEarlierBroadcastAttempt.None,
    );
    expect(vault.checkSignedTxBroadcastStatus).not.toHaveBeenCalled();
  });

  it.each(flowsThatSignAgain)(
    'finds nothing to send again for a flow that keeps signing: %s',
    async (_name, options) => {
      const { service, vault } = makeService();
      const unsignedTx = buildUnsignedTx('u0');
      failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
      await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');

      await expect(ask(service, unsignedTx, options)).resolves.toBe(
        EEarlierBroadcastAttempt.None,
      );
    },
  );

  it.each(flowsThatSignAgain)(
    'finds a tx a node accepted, which is replayed in every flow: %s',
    async (_name, options) => {
      const { service, backgroundApi } = makeService();
      const unsignedTx = buildUnsignedTx('u0');
      backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockRejectedValueOnce(
        new OneKeyLocalError('history db locked'),
      );
      await expect(batchSend(service, [unsignedTx])).rejects.toThrow(
        'history db locked',
      );

      await expect(ask(service, unsignedTx, options)).resolves.toBe(
        EEarlierBroadcastAttempt.OnNetwork,
      );
    },
  );

  it('surfaces the status lookup error, as the send itself does', async () => {
    const { service, vault } = makeService();
    const unsignedTx = buildUnsignedTx('u0');
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [unsignedTx])).rejects.toThrow('timeout');
    vault.checkSignedTxBroadcastStatus.mockRejectedValueOnce(
      new OneKeyLocalError('rpc unreachable'),
    );

    await expect(ask(service, unsignedTx)).rejects.toThrow('rpc unreachable');
  });
});

// The form of a deposit can be closed before the deposit is sent, so the
// background keeps the account locked, the order and the message.
describe('ServiceSend sending of a Perps deposit', () => {
  type ISendDeposit = Parameters<
    ServiceSend['backgroundApi']['serviceSwap']['withPerpDeposit']
  >[0];
  const perpsDepositInfo = {
    receiverAddress: '0xperps',
    fromAmount: '100',
  } as IUnsignedTxPro['perpsDepositInfo'];
  const buildDepositTx = () => ({ ...buildUnsignedTx('u0'), perpsDepositInfo });

  function makeDepositService() {
    const fixture = makeService();
    const serviceSwap = {
      withPerpDeposit: jest.fn(async ({ submit }: ISendDeposit) => submit()),
      followPerpDeposit: jest.fn().mockResolvedValue(undefined),
    };
    Object.assign(fixture.backgroundApi, { serviceSwap });
    return { ...fixture, serviceSwap };
  }

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('hands a deposit without a confirm page to serviceSwap', async () => {
    const { service, serviceSwap } = makeDepositService();
    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx: buildDepositTx(),
        signOnly: false,
      }),
    ).resolves.toMatchObject({ txid: signatureOf('u0') });
    expect(serviceSwap.withPerpDeposit).toHaveBeenCalledTimes(1);
    expect(serviceSwap.withPerpDeposit).toHaveBeenCalledWith({
      deposit: perpsDepositInfo,
      pageSignal: undefined,
      submit: expect.any(Function),
    });
  });

  // Holds without the notes too: what is signed and sent is not theirs to change.
  it('signs and sends a deposit once, as it was built', async () => {
    const { service, vault } = makeDepositService();
    const unsignedTx = { ...buildDepositTx(), nonce: 7 };
    await service.signAndSendTransaction({
      accountId,
      networkId,
      unsignedTx: cloneDeep(unsignedTx),
      signOnly: false,
    });
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.signTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        unsignedTx: expect.objectContaining(unsignedTx),
      }),
    );
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        signedTx: expect.objectContaining({ rawTx: 'raw-u0' }),
      }),
    );
  });

  it('tells serviceSwap when the confirm page of a deposit is left', async () => {
    const { service, serviceSwap } = makeDepositService();
    const pageLeft: (boolean | undefined)[] = [];
    serviceSwap.withPerpDeposit.mockImplementationOnce(
      async ({ pageSignal, submit }: ISendDeposit) => {
        pageLeft.push(pageSignal?.aborted);
        await service.abortGasAccountSubmit('submit-1');
        pageLeft.push(pageSignal?.aborted);
        return submit();
      },
    );
    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [buildDepositTx()],
      signOnly: false,
      transferPayload: undefined,
      gasAccountSubmitId: 'submit-1',
    });
    expect(pageLeft).toEqual([false, true]);
  });

  it('follows a deposit that an earlier call has sent', async () => {
    const { service, serviceSwap, vault } = makeDepositService();
    failBroadcastOnce(vault, 'timeout of 10000ms exceeded');
    await expect(batchSend(service, [buildDepositTx()])).rejects.toThrow(
      'timeout',
    );
    expect(serviceSwap.followPerpDeposit).not.toHaveBeenCalled();

    answerStatusByTxid(vault, [signatureOf('u0')]);
    await batchSend(service, [buildDepositTx()]);
    expect(serviceSwap.withPerpDeposit).toHaveBeenCalledTimes(1);
    expect(serviceSwap.followPerpDeposit.mock.calls).toEqual([
      [
        {
          deposit: perpsDepositInfo,
          txId: signatureOf('u0'),
          pageSignal: undefined,
        },
      ],
    ]);
  });

  it('leaves every other transaction, and one that is only signed, alone', async () => {
    const { service, serviceSwap } = makeDepositService();
    await batchSend(service, [buildUnsignedTx('u1')]);
    await batchSend(service, [buildDepositTx()], { signOnly: true });
    expect(serviceSwap.withPerpDeposit).not.toHaveBeenCalled();
    expect(serviceSwap.followPerpDeposit).not.toHaveBeenCalled();
  });

  it('keeps what belongs to the deposit on the prepared transaction', async () => {
    const { service } = makeService(createBroadcastRecordsStore(), {
      buildUnsignedTx: jest.fn(async () => ({ encodedTx: 'encoded' })),
    });
    await expect(
      service.prepareSendConfirmUnsignedTx({
        accountId,
        networkId,
        encodedTx: 'encoded',
        perpsDepositInfo,
      }),
    ).resolves.toMatchObject({ perpsDepositInfo });
  });
});
