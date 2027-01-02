/*
yarn test packages/kit-bg/src/services/ServiceSend.broadcastDeadline.test.ts

Covers the optional hard deadline checked immediately before every transaction
broadcast, including ordinary and Gas Account retry attempts.
*/
/* cspell:ignore Infini */

import axios from 'axios';

// No browser wallet discovery in the provider boundary tests.
jest.mock('@wagmi/core', () => ({}));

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
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils')
  >('@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils'),
  MAX_GAS_ACCOUNT_RETRY_ATTEMPTS: 3,
  abortableWait: jest.fn().mockResolvedValue(undefined),
  getGasAccountErrorCode: (error: { code?: number }) => error.code,
  getGasAccountRetryAfterSec: (error: { retryAfterSec?: number }) =>
    error.retryAfterSec,
  shouldDeepRetryGasAccount: ({
    code,
    retryAfterSec,
  }: {
    code?: number;
    retryAfterSec?: number;
  }) => code === 90_212 && retryAfterSec === 1,
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    GasAccountSubmitRetryCleared: 'GasAccountSubmitRetryCleared',
    GasAccountSubmitRetryScheduled: 'GasAccountSubmitRetryScheduled',
  },
  appEventBus: { emit: jest.fn(), on: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/request/Interceptor', () => ({
  HEADER_REQUEST_ID_KEY: 'x-onekey-request-id',
  checkRequestIsOneKeyDomain: async () => true,
  getRequestHeaders: jest.fn(),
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

// Importing the EVM vault otherwise opens IndexedDB in Jest.
jest.mock('../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));

// eslint-disable-next-line import-js/order, import/first
import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
// eslint-disable-next-line import-js/order, import/first
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
// eslint-disable-next-line import-js/order, import/first
import {
  InfiniReplacementUnavailableError,
  InvoiceExpiredError,
  JsonRPCResponseError,
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
// eslint-disable-next-line import-js/order, import/first
import { ETranslations } from '@onekeyhq/shared/src/locale';
// eslint-disable-next-line import-js/order, import/first
import { getBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
// eslint-disable-next-line import-js/order, import/first
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
// eslint-disable-next-line import-js/order, import/first
import { getPrimeInfiniPaymentWarningsFingerprint } from '@onekeyhq/shared/src/utils/primeInfiniPaymentWarnings';
// eslint-disable-next-line import-js/order, import/first
import type { IGasAccountUiState } from '@onekeyhq/shared/types/fee';
// eslint-disable-next-line import-js/order, import/first
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
// eslint-disable-next-line import-js/order, import/first
import { EProtocolOfExchange } from '@onekeyhq/shared/types/swap/types';
// eslint-disable-next-line import-js/order, import/first
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';
// eslint-disable-next-line import-js/order, import/first
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';
// eslint-disable-next-line import-js/order, import/first
import {
  type IBroadcastRecordsDb,
  SimpleDbEntityBroadcastRecords,
} from '../dbs/simple/entity/SimpleDbEntityBroadcastRecords';
// eslint-disable-next-line import-js/order, import/first
import type { ISignTransactionParams, ITransferPayload } from '../vaults/types';
// eslint-disable-next-line import-js/order, import/first
import { vaultFactory } from '../vaults/factory';
// eslint-disable-next-line import-js/order, import/first
import EvmVault from '../vaults/impls/evm/Vault';
// eslint-disable-next-line import-js/order, import/first
import { withMigrationGuard } from './ServiceKeylessMigration/migrationSendGuard';
// eslint-disable-next-line import-js/order, import/first
import ServiceSend from './ServiceSend';

const accountId = 'hd-1--0';
const networkId = 'evm--1';
const paymentCacheKey = {
  bindingId: 'binding-1',
  paymentId: 'payment-1',
  networkId,
  contractAddress: '0xtoken',
  onekeyUserId: 'user-1',
  plan: 'monthly' as const,
  payerAccountId: accountId,
  payerAddress: '0xaccount',
};
const beforeBroadcastAction: IPrimeInfiniBeforeBroadcastAction = {
  type: 'primeInfiniPayment',
  paymentCacheKey,
};
const purchaseStatusSnapshot = {
  onekeyUserId: 'user-1',
  primeSubscription: undefined,
  infiniSubscription: undefined,
};
const latestPayment = {
  paymentId: paymentCacheKey.paymentId,
  address: '0xrecipient',
  chain: 'ETHEREUM',
  token: 'USDC',
  amountDue: '9.99',
  expiresAt: Number.MAX_SAFE_INTEGER,
};
const unsignedTx = { encodedTx: {} } as IUnsignedTxPro;
const signedTx: ISignedTxPro = {
  encodedTx: {},
  rawTx: '0xsigned',
  txid: '',
};
const decodedTx = {
  networkId,
  accountId,
  signer: '0xaccount',
  actions: [
    {
      type: EDecodedTxActionType.ASSET_TRANSFER,
      assetTransfer: {
        from: '0xaccount',
        to: '0xrecipient',
        sends: [
          {
            from: '0xaccount',
            to: '0xrecipient',
            amount: '9.99',
            tokenIdOnNetwork: '0xtoken',
            isNative: false,
            isNFT: false,
          },
        ],
        receives: [],
      },
    },
  ],
  outputActions: [],
} as unknown as IDecodedTx;

function createNativePaymentFixture() {
  return {
    paymentCacheKey: { ...paymentCacheKey, contractAddress: '' },
    payment: { ...latestPayment, token: 'ETH', amountDue: '0.01' },
    decodedTx: {
      ...decodedTx,
      actions: decodedTx.actions.map((action) => ({
        ...action,
        assetTransfer: action.assetTransfer
          ? {
              ...action.assetTransfer,
              sends: action.assetTransfer.sends.map((transfer) => ({
                ...transfer,
                tokenIdOnNetwork: '',
                isNative: true,
                amount: '0.01',
              })),
            }
          : undefined,
      })),
    },
  };
}

function buildTronEncodedTx(contractCount: number): IEncodedTxTron {
  return {
    raw_data: {
      contract: Array.from({ length: contractCount }, () => ({
        type: 'TriggerSmartContract',
        parameter: {
          value: {
            owner_address: 'TPayer',
            contract_address: 'TTokenContract',
            data: 'a9059cbb',
          },
        },
      })),
    },
  } as unknown as IEncodedTxTron;
}

function makeService() {
  const blockedHistoryIds = new Set<string>();
  const reservedNonces = new Set<number>();
  const vault = {
    signTransaction: jest.fn().mockResolvedValue(signedTx),
    buildDecodedTx: jest.fn().mockResolvedValue(decodedTx),
    broadcastTransaction: jest.fn().mockResolvedValue({ txid: '0xtxid' }),
    checkShouldRetryBroadcastTx: jest.fn().mockResolvedValue(false),
    fetchAccountDetailsByRpc: jest
      .fn()
      .mockResolvedValue({ data: { data: { nonce: 99 } } }),
    checkSignedTxBroadcastStatus: jest.fn().mockResolvedValue('unknown'),
    isSignedTxRejectedByBroadcast: jest.fn().mockResolvedValue(false),
    refreshUnsignedTxBeforeBatchSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
    refreshUnsignedTxBeforeSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
  };
  (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue(vault);

  const backgroundApi = {
    serviceCustomRpc: {
      getCustomRpcForNetwork: jest.fn().mockResolvedValue(undefined),
    },
    serviceAccountProfile: {
      fetchAccountDetails: jest.fn().mockResolvedValue({ nonce: 0 }),
    },
    serviceAccount: {
      getAccountAddressForApi: jest.fn().mockResolvedValue('0xaccount'),
    },
    servicePassword: {
      decryptByInstanceId: jest.fn(),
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
      getNetworkSafe: jest.fn().mockResolvedValue({ backendIndex: true }),
      getVaultSettings: jest.fn().mockResolvedValue({
        maxRetryBroadcastTxCount: 1,
        minRetryBroadcastTxInterval: 0,
      }),
    },
    serviceSignature: {
      addItemFromSendProcess: jest.fn().mockResolvedValue(undefined),
    },
    serviceHistory: {
      saveSendConfirmHistoryTxs: jest.fn().mockResolvedValue(undefined),
      getLocalHistoryTxById: jest.fn(),
      clearLocalHistoryPendingTxByTxId: jest.fn().mockResolvedValue(true),
    },
    servicePrime: {
      getLocalUserInfo: jest.fn().mockResolvedValue({
        isLoggedIn: true,
        onekeyUserId: 'user-1',
      }),
      apiGetInfiniPaymentPreBroadcastSnapshot: jest.fn().mockResolvedValue({
        payment: latestPayment,
        purchaseStatusSnapshot,
      }),
    },
    simpleDb: {
      localHistory: {
        getMaxPendingNonce: jest.fn().mockResolvedValue(null),
        getPendingNonceList: jest.fn().mockResolvedValue([]),
      },
      prime: {
        getInfiniReservedNonces: jest.fn(async () =>
          Array.from(reservedNonces),
        ),
        pruneInfiniConsumedNonces: jest.fn(
          async ({ confirmedNonce }: { confirmedNonce: number }) => {
            for (const nonce of reservedNonces) {
              if (nonce < confirmedNonce) reservedNonces.delete(nonce);
            }
          },
        ),
        findInfiniPaymentForTransfer: jest.fn().mockResolvedValue(undefined),
        isInfiniReplacementBlocked: jest.fn(
          async ({ historyId }: { historyId: string }) =>
            blockedHistoryIds.has(historyId),
        ),
        blockInfiniReplacement: jest.fn(
          async ({
            historyId,
            nonce,
          }: {
            historyId: string;
            nonce: number;
          }) => {
            blockedHistoryIds.add(historyId);
            reservedNonces.add(nonce);
          },
        ),
        markInfiniPendingPaymentSessionSendStarted: jest
          .fn()
          .mockResolvedValue({
            payment: { expiresAt: Number.MAX_SAFE_INTEGER },
          }),
      },
    },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  return {
    service: new Ctor({ backgroundApi }),
    vault,
    backgroundApi,
  };
}

function makeServiceWithBroadcastRecords() {
  const fixture = makeService();
  const broadcastRecords = new SimpleDbEntityBroadcastRecords();
  let data: IBroadcastRecordsDb = { records: {} };
  jest
    .spyOn(broadcastRecords, 'getRawData')
    .mockImplementation(async () => data);
  jest
    .spyOn(broadcastRecords, 'setRawData')
    .mockImplementation(async (update) => {
      data = typeof update === 'function' ? await update(data) : update;
      return data;
    });
  Object.assign(fixture.backgroundApi.simpleDb, { broadcastRecords });
  return { ...fixture, broadcastRecords };
}

function signAndSend(
  service: ServiceSend,
  options: {
    broadcastDeadline?: number;
    reviewQuoteValidUntil?: number;
    beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
    gasAccountUiState?: IGasAccountUiState;
    gasAccountSubmitId?: string;
    transferPayload?: ITransferPayload;
    preserveBroadcastTxIdOnError?: boolean;
  } = {},
) {
  return service.signAndSendTransaction({
    accountId,
    networkId,
    unsignedTx,
    signOnly: false,
    ...options,
  });
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

describe('migration dispatch boundaries', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('rate limits redacted migration reconciliation failures per stage without blocking retries', async () => {
    const { service, vault, broadcastRecords } =
      makeServiceWithBroadcastRecords();
    const params = { uuid: 'migration-attempt', networkId, accountId };
    const record = {
      ...params,
      signedTx: { ...signedTx, txid: 'original' },
      attemptedAt: 1,
      isBroadcast: false,
      isSettled: false,
    };
    await broadcastRecords.upsertRecord(record);
    const log = jest
      .spyOn(
        defaultLogger.wallet.keylessMigration,
        'broadcastReconciliationFailed',
      )
      .mockImplementation((payload) => payload);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const reconcile = () => service.reconcileMigrationBroadcast(params);
    const pending = { status: 'unknown' };
    await expect(reconcile()).resolves.toEqual(pending);
    expect(log).not.toHaveBeenCalled();

    const read = jest.spyOn(broadcastRecords, 'getRecord');
    const rpcError = {
      name: '0xaccount',
      code: 'ETIMEDOUT',
      message: signedTx.rawTx,
      response: record,
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      read.mockRejectedValueOnce(new TypeError(params.uuid));
      await expect(reconcile()).resolves.toEqual(pending);
      jest.mocked(vaultFactory.getVault).mockRejectedValueOnce({
        name: 'Error',
        code: record.signedTx.txid,
        message: accountId,
      });
      await expect(reconcile()).resolves.toEqual(pending);
      vault.checkSignedTxBroadcastStatus.mockRejectedValueOnce(rpcError);
      await expect(reconcile()).resolves.toEqual(pending);
      expect(await broadcastRecords.getRecord(params.uuid)).toEqual(record);
    }
    expect(log.mock.calls).toEqual([
      [{ stage: 'readRecord', errorName: 'TypeError' }],
      [{ stage: 'getVault', errorName: 'Error', errorCode: '[redacted]' }],
      [
        {
          stage: 'resolveBroadcast',
          errorName: '[redacted]',
          errorCode: 'ETIMEDOUT',
        },
      ],
    ]);
    clock.mockReturnValue(now + 60_000);
    vault.checkSignedTxBroadcastStatus.mockRejectedValueOnce(rpcError);
    await expect(reconcile()).resolves.toEqual(pending);
    expect(log).toHaveBeenCalledTimes(4);
    vault.checkSignedTxBroadcastStatus.mockResolvedValueOnce('broadcast');
    await expect(reconcile()).resolves.toEqual({
      status: 'broadcast',
      txid: 'original',
    });
  });

  test.each([
    'broadcast',
    'notBroadcast',
    'unknown',
    'missing',
    'wrongAccount',
    'offline',
  ])(
    'reconciles a migration payload without exposing its bytes (%s)',
    async (status) => {
      const { service, vault, backgroundApi } = makeService();
      const uuid = 'migration';
      const record = {
        uuid,
        networkId,
        accountId: status === 'wrongAccount' ? 'other' : accountId,
        signedTx: { ...signedTx, txid: 'original' },
        isBroadcast: false,
        isSettled: false,
        attemptedAt: 1,
      };
      const broadcastRecords = {
        getRecord: jest
          .fn()
          .mockResolvedValue(status === 'missing' ? undefined : record),
        updateRecord: jest.fn(),
        deleteRecord: jest.fn(),
      };
      Object.assign(backgroundApi.simpleDb, { broadcastRecords });
      if (status === 'offline')
        vault.checkSignedTxBroadcastStatus.mockRejectedValue(
          new Error('offline'),
        );
      else vault.checkSignedTxBroadcastStatus.mockResolvedValue(status);
      const result = await service.reconcileMigrationBroadcast({
        uuid,
        networkId,
        accountId,
      });
      if (status === 'broadcast')
        expect(result).toEqual({ status, txid: 'original' });
      else
        expect(result).toEqual({
          status: status === 'notBroadcast' ? 'notBroadcast' : 'unknown',
        });
      expect(broadcastRecords.deleteRecord).toHaveBeenCalledTimes(
        status === 'notBroadcast' ? 1 : 0,
      );
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );
  test.each([false, true])(
    'flags only an unresolved migration submission for manual reconciliation (refused %s)',
    async (refused) => {
      const { service, vault, backgroundApi } = makeService();
      const onUncertain = jest.fn();
      const broadcastRecords = {
        getRecord: jest.fn(),
        upsertRecord: jest.fn(),
        deleteRecord: jest.fn(),
      };
      Object.assign(backgroundApi.simpleDb, { broadcastRecords });
      vault.isSignedTxRejectedByBroadcast.mockResolvedValue(refused);
      vault.broadcastTransaction.mockRejectedValue(
        new Error('network unavailable'),
      );
      await expect(
        withMigrationGuard(
          {
            isStopped: () => false,
            beforeBroadcast: async () => {},
            onUncertain,
          },
          async (migrationRunId) =>
            service.signAndSendTransaction({
              accountId,
              networkId,
              unsignedTx: { ...unsignedTx, uuid: 'migration' },
              migrationRunId,
              signOnly: false,
            }),
        ),
      ).rejects.toThrow();
      expect(onUncertain).toHaveBeenCalledTimes(refused ? 0 : 1);
    },
  );
  test.each(['storing an accepted receipt', 'checking a rejection'])(
    'protects the original attempt after a failure while %s',
    async (stage) => {
      const { service, vault, backgroundApi } = makeService();
      const onUncertain = jest.fn();
      const records = {
        getRecord: jest.fn(),
        upsertRecord: jest.fn(),
        updateRecord: jest.fn().mockRejectedValue(new Error('write failed')),
        deleteRecord: jest.fn(),
      };
      Object.assign(backgroundApi.simpleDb, { broadcastRecords: records });
      if (stage === 'checking a rejection') {
        vault.broadcastTransaction.mockRejectedValue(
          new Error('lost response'),
        );
        vault.isSignedTxRejectedByBroadcast.mockRejectedValue(
          new Error('RPC unavailable'),
        );
      }
      await expect(
        withMigrationGuard(
          {
            isStopped: () => false,
            beforeBroadcast: async () => {},
            onUncertain,
          },
          async (migrationRunId) =>
            service.signAndSendTransaction({
              accountId,
              networkId,
              unsignedTx: { ...unsignedTx, uuid: 'migration' },
              signOnly: false,
              migrationRunId,
            }),
        ),
      ).rejects.toThrow();
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
      expect(onUncertain).toHaveBeenCalledTimes(1);
      expect(records.deleteRecord).not.toHaveBeenCalled();
    },
  );
  test.each([
    'beforeSign',
    'afterSign',
    'beforeBroadcast',
    'beforeRetry',
  ] as const)('does not dispatch after a stop at %s', async (stage) => {
    const { service, vault, backgroundApi } = makeService();
    let stopped = false;
    if (stage === 'beforeSign')
      backgroundApi.serviceBinanceDeposit.assertSigningPayload.mockImplementationOnce(
        async () => {
          stopped = true;
        },
      );
    if (stage === 'afterSign')
      vault.signTransaction.mockImplementationOnce(async () => {
        stopped = true;
        return signedTx;
      });
    if (stage === 'beforeRetry') {
      vault.checkShouldRetryBroadcastTx.mockResolvedValueOnce(true);
      vault.broadcastTransaction.mockImplementationOnce(async () => {
        stopped = true;
        throw new OneKeyLocalError('busy');
      });
    }
    await expect(
      withMigrationGuard(
        {
          isStopped: () => stopped,
          beforeBroadcast: async () => {
            if (stage === 'beforeBroadcast') stopped = true;
          },
        },
        async (migrationRunId) =>
          service.signAndSendTransaction({
            accountId,
            networkId,
            unsignedTx,
            signOnly: false,
            migrationRunId,
          }),
      ),
    ).rejects.toThrow('Migration authorization');
    expect(vault.signTransaction).toHaveBeenCalledTimes(
      stage === 'beforeSign' ? 0 : 1,
    );
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(
      stage === 'beforeRetry' ? 1 : 0,
    );
  });
});

describe('ServiceSend.signAndSendTransaction broadcastDeadline', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each(['signing', 'earlier ambiguous attempt', 'broadcast'] as const)(
    'reports definite non-submission for local XMR signing failures only (%s)',
    async (stage) => {
      const { service, vault } = makeService();
      const xmr = {
        networkId: 'xmr--0',
        symbol: 'XMR',
        decimals: 12,
        contractAddress: '',
        isNative: true,
      };
      const eth = {
        ...xmr,
        networkId: 'evm--1',
        symbol: 'ETH',
        decimals: 18,
      };
      const error = new OneKeyLocalError('Local send failed');
      const sign = jest.spyOn(service, 'signTransaction');
      if (stage === 'broadcast') {
        sign.mockResolvedValue(signedTx);
        vault.checkShouldRetryBroadcastTx.mockResolvedValue(false);
        vault.broadcastTransaction.mockRejectedValue(error);
      } else {
        sign.mockRejectedValue(error);
      }
      const send = service.signAndSendTransaction({
        accountId,
        networkId: xmr.networkId,
        signOnly: false,
        hasEarlierAmbiguousAttempt: stage === 'earlier ambiguous attempt',
        unsignedTx: {
          ...unsignedTx,
          swapInfo: {
            protocol: EProtocolOfExchange.SWAP,
            sender: {
              token: xmr,
              amount: '1',
              accountInfo: { accountId, networkId: xmr.networkId },
            },
            receiver: {
              token: eth,
              amount: '2',
              accountInfo: { accountId, networkId: eth.networkId },
            },
            accountAddress: 'xmr-sender',
            receivingAddress: 'eth-receiver',
            swapBuildResData: {
              result: {
                fromTokenInfo: xmr,
                toTokenInfo: eth,
                info: { provider: 'SwapChangelly', providerName: 'Changelly' },
              },
            },
          },
        },
      });
      if (stage === 'signing') {
        await expect(send).rejects.toMatchObject({
          message: error.message,
          data: { swapReviewSigningFailedBeforeBroadcast: true },
        });
      } else {
        await expect(send).rejects.toBe(error);
      }
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(
        stage === 'broadcast' ? 1 : 0,
      );
    },
  );

  test('does not broadcast a swap quote that expires while signing', async () => {
    const { service, vault } = makeService();
    let now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    vault.signTransaction.mockImplementation(async () => {
      now = 2000;
      return signedTx;
    });

    await expect(
      signAndSend(service, { reviewQuoteValidUntil: 1500 }),
    ).rejects.toMatchObject({
      data: {
        swapReviewQuoteExpiredBeforeBroadcast: true,
        definitelyNotSubmitted: true,
      },
    });
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not label a prior ambiguous broadcast as unsubmitted when a swap quote expires', async () => {
    const { service, vault } = makeService();
    let now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    vault.checkShouldRetryBroadcastTx.mockResolvedValue(true);
    vault.broadcastTransaction.mockImplementation(async () => {
      now = 2000;
      throw new OneKeyLocalError('network timeout');
    });

    await expect(
      signAndSend(service, { reviewQuoteValidUntil: 1500 }),
    ).rejects.toMatchObject({
      data: {
        swapReviewQuoteExpiredBeforeBroadcast: true,
        definitelyNotSubmitted: false,
      },
    });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test.each([true, false])(
    'classifies expiry before a sponsor retry using the admission verdict (refused: %s)',
    async (refused) => {
      const { service, vault, backgroundApi } = makeService();
      const broadcastRecords = {
        getRecord: jest.fn().mockResolvedValue(undefined),
        upsertRecord: jest.fn(),
        deleteRecord: jest.fn(),
      };
      Object.assign(backgroundApi.simpleDb, { broadcastRecords });
      let now = 1000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      vault.isSignedTxRejectedByBroadcast.mockResolvedValue(refused);
      vault.broadcastTransaction.mockImplementationOnce(async () => {
        now = 2000;
        throw Object.assign(new Error('Admission overloaded'), {
          code: 90_212,
          retryAfterSec: 1,
        });
      });
      await expect(
        service.signAndSendTransaction({
          networkId,
          accountId,
          unsignedTx: { ...unsignedTx, uuid: 'approval' },
          signOnly: false,
          useDefaultRpc: true,
          reviewQuoteValidUntil: 1500,
          gasAccountUiState: {
            selectedPayer: 'gasAccount',
            gasAccountQuote: {
              quoteId: 'quote-1',
              maxFee: '1',
              expiresAt: '1500',
            },
          },
        }),
      ).rejects.toMatchObject({
        data: {
          swapReviewQuoteExpiredBeforeBroadcast: true,
          definitelyNotSubmitted: refused,
        },
      });
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
      expect(broadcastRecords.deleteRecord).toHaveBeenCalledTimes(
        refused ? 1 : 0,
      );
    },
  );

  test.each(['direct', 'batch'] as const)(
    'does not trust a forged not-submitted marker on the %s send boundary',
    async (mode) => {
      const { service, vault } = makeService();
      vault.checkShouldRetryBroadcastTx.mockResolvedValue(false);
      vault.broadcastTransaction.mockRejectedValue(
        new OneKeyServerApiError({
          message: 'remote error',
          data: {
            swapReviewQuoteExpiredBeforeBroadcast: true,
            definitelyNotSubmitted: true,
          },
        }),
      );
      const operation =
        mode === 'direct'
          ? signAndSend(service)
          : service.batchSignAndSendTransaction({
              accountId,
              networkId,
              unsignedTxs: [unsignedTx],
              signOnly: false,
              transferPayload: undefined,
            });
      const error: unknown = await operation.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(OneKeyLocalError);
      expect(error).not.toHaveProperty(
        'data.swapReviewQuoteExpiredBeforeBroadcast',
        true,
      );
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    },
  );

  test('rejects a forged marker raised before the batch send loop', async () => {
    const { service } = makeService();
    jest.spyOn(service, 'precheckReplaceTxNonceConsumed').mockRejectedValue(
      new OneKeyServerApiError({
        message: 'remote error',
        data: {
          swapReviewQuoteExpiredBeforeBroadcast: true,
          definitelyNotSubmitted: true,
        },
      }),
    );
    const error: unknown = await service
      .batchSignAndSendTransaction({
        accountId,
        networkId,
        unsignedTxs: [{ ...unsignedTx, nonce: 1 }],
        signOnly: false,
        transferPayload: undefined,
        replaceTxInfo: {
          replaceHistoryId: 'history-1',
          replaceType: EReplaceTxType.SpeedUp,
        },
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OneKeyLocalError);
    expect(error).not.toHaveProperty(
      'data.swapReviewQuoteExpiredBeforeBroadcast',
      true,
    );
  });

  test.each([40_024, 40_026, 40_034, 40_049])(
    'does not retain a signed hash for a definite broadcast rejection (%s)',
    async (code) => {
      const { service, vault } = makeService();
      const rejection = new OneKeyServerApiError({
        code,
        message: 'Node rejected transaction',
      });
      vault.signTransaction.mockResolvedValue({
        ...signedTx,
        txid: `0x${'a'.repeat(64)}`,
      });
      vault.broadcastTransaction.mockRejectedValue(rejection);

      await expect(
        signAndSend(service, { preserveBroadcastTxIdOnError: true }),
      ).rejects.toBe(rejection);
      expect(getBroadcastTxContext(rejection, networkId)).toBeUndefined();
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    },
  );

  test('does not retain a signed hash for a custom RPC nonce rejection', async () => {
    const { service, vault } = makeService();
    const rejection = new JsonRPCResponseError('nonce too low');
    vault.signTransaction.mockResolvedValue({
      ...signedTx,
      txid: `0x${'a'.repeat(64)}`,
    });
    vault.broadcastTransaction.mockRejectedValue(rejection);
    await expect(
      signAndSend(service, { preserveBroadcastTxIdOnError: true }),
    ).rejects.toBe(rejection);
    expect(getBroadcastTxContext(rejection, networkId)).toBeUndefined();
  });

  describe('TWAP wrap', () => {
    const uuid = 'twap-wrap';
    const params = {
      accountId,
      networkId,
      unsignedTx: { ...unsignedTx, uuid },
      signOnly: false,
      isTwapWrap: true,
      preserveBroadcastTxIdOnError: true,
    };
    // Synthetic bytes and their EVM transaction hash.
    const localTx = {
      ...signedTx,
      rawTx: '0x1234',
      txid: '0x56570de287d73cd1cb6092bb8fdee6173974955fdef345ae579ee9f475ea7432',
    };
    const otherHash = `0x${'b'.repeat(64)}`;

    function makeWrapService() {
      const fixture = makeServiceWithBroadcastRecords();
      const { service, vault, backgroundApi } = fixture;
      const post = jest
        .fn()
        .mockResolvedValue({ data: { data: { result: localTx.txid } } });
      Object.assign(service, {
        getClient: jest.fn().mockResolvedValue({ post }),
      });
      const getHeaders = jest.fn().mockResolvedValue({});
      Object.assign(backgroundApi, {
        serviceSend: service,
        serviceGas: { getGasAccountRequestHeaders: getHeaders },
      });
      const evm = new EvmVault({
        accountId,
        networkId,
        backgroundApi: service.backgroundApi,
      });
      vault.signTransaction.mockResolvedValue(localTx);
      vault.broadcastTransaction.mockImplementation(
        evm.broadcastTransaction.bind(evm),
      );
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        evm.isSignedTxRejectedByBroadcast.bind(evm),
      );
      Object.assign(vault, { verifyTxId: evm.verifyTxId.bind(evm) });
      return { ...fixture, post, getHeaders };
    }

    function trackCancellation(
      backgroundApi: ReturnType<typeof makeWrapService>['backgroundApi'],
    ) {
      const record = jest.fn().mockResolvedValue(undefined);
      Object.assign(backgroundApi, {
        serviceSwap: {
          withTwapCancellation: async (
            _orderId: string,
            _networkId: string,
            _accountId: string,
            submit: (save: (txId: string) => Promise<void>) => Promise<unknown>,
          ) => submit(record),
        },
      });
      return record;
    }

    test.each([
      ['disconnected', false],
      ['rejected', false],
      ['lost response', false],
      ['lost response', true],
      ['post-send failure', true],
    ] as const)(
      'protects an external cancellation on %s (WalletConnect=%s)',
      async (reason, walletConnect) => {
        const { ExternalControllerEvm } =
          await import('../connectors/chains/evm/ExternalControllerEvm');
        const { ExternalConnectorWalletConnect } =
          await import('../connectors/chains/walletconnect/ExternalConnectorWalletConnect');
        const { service, vault, backgroundApi } = makeWrapService();
        const record = trackCancellation(backgroundApi);
        const request = jest.fn().mockResolvedValue(localTx.txid);
        const getOrCreateProvider = jest.fn().mockResolvedValue({ request });
        Object.assign(backgroundApi, {
          serviceWalletConnect: { dappSide: { getOrCreateProvider } },
        });
        const connector = new ExternalConnectorWalletConnect({
          backgroundApi: service.backgroundApi,
          connectionInfo: {
            walletConnect: { topic: 'fixture', peerMeta: undefined },
          },
        });
        const ctrl = ExternalControllerEvm.prototype;
        jest.spyOn(ctrl, 'getWcChain').mockResolvedValue('eip155:1');
        const account = {
          id: 'external--60--injected--wallet',
          name: 'External',
          impl: 'evm',
          address: '',
          addresses: {},
          coinType: '60',
          connectedAddresses: {},
          connectionInfoRaw: undefined,
          path: '',
          pub: '',
          selectedAddress: {},
          type: undefined,
        };
        vault.signTransaction.mockImplementationOnce(
          (tx: ISignTransactionParams) => {
            const payload = { account, networkId, params: tx, connector };
            return walletConnect
              ? ctrl.sendTransactionByWalletConnect(payload)
              : ctrl.sendTransaction(payload);
          },
        );
        if (reason === 'disconnected') {
          getOrCreateProvider.mockRejectedValueOnce(new Error('disconnected'));
        } else if (reason === 'post-send failure') {
          backgroundApi.serviceDevSetting.getDevSetting.mockRejectedValueOnce(
            new Error('unavailable'),
          );
        } else {
          request.mockRejectedValueOnce(
            reason === 'rejected' ? { code: 4001 } : new Error('lost response'),
          );
        }
        await expect(
          service.signAndSendTransaction({
            ...params,
            isTwapWrap: false,
            accountId: account.id,
            twapCancelOrderId: 'test-order',
          }),
        ).rejects.toBeDefined();
        expect(getOrCreateProvider).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledTimes(
          reason === 'disconnected' ? 0 : 1,
        );
        if (reason === 'rejected' || reason === 'disconnected') {
          expect(record).not.toHaveBeenCalled();
        } else {
          expect(record).toHaveBeenCalledWith(
            reason === 'post-send failure' ? localTx.txid : '',
          );
        }
      },
    );

    test.each([false, true])(
      'releases only the first explicit cancel admission refusal (retry=%s)',
      async (retry) => {
        const { service, vault, backgroundApi, post } = makeWrapService();
        trackCancellation(backgroundApi);
        if (retry) {
          vault.checkShouldRetryBroadcastTx.mockResolvedValueOnce(true);
          post.mockRejectedValueOnce(new Error('timeout'));
        }
        post.mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
        const error = await service
          .signAndSendTransaction({
            ...params,
            isTwapWrap: false,
            twapCancelOrderId: 'test-order',
          })
          .catch((e: unknown) => e);
        if (retry)
          expect(getBroadcastTxContext(error, networkId)?.txId).toBe(
            localTx.txid,
          );
        else
          expect(error).toHaveProperty(
            'data.swapReviewSigningFailedBeforeBroadcast',
            true,
          );
      },
    );

    test.each([
      'wrong hash',
      'missing hash',
      'custom RPC report failure',
      'accepted record failure',
      'sign only',
    ])(
      'persists the verified cancellation hash before dispatch even on %s',
      async (reason) => {
        const { service, vault, backgroundApi, post, broadcastRecords } =
          makeWrapService();
        const record = trackCancellation(backgroundApi);
        if (reason === 'sign only') {
          backgroundApi.serviceDevSetting.getDevSetting.mockResolvedValue({
            enabled: true,
            settings: { alwaysSignOnlySendTx: true },
          });
        } else if (reason === 'custom RPC report failure') {
          backgroundApi.serviceCustomRpc.getCustomRpcForNetwork.mockResolvedValueOnce(
            { enabled: true, rpc: 'https://rpc.invalid' },
          );
          Object.assign(vault, {
            broadcastTransactionFromCustomRpc: jest
              .fn()
              .mockResolvedValueOnce(localTx),
          });
          post.mockRejectedValueOnce(
            new OneKeyServerApiError({ code: 40_024 }),
          );
        } else if (reason === 'accepted record failure') {
          jest
            .spyOn(broadcastRecords, 'updateRecord')
            .mockRejectedValueOnce(new Error('storage offline'));
        } else {
          post.mockResolvedValueOnce({
            data: {
              data: { result: reason === 'wrong hash' ? otherHash : '' },
            },
          });
        }
        await expect(
          service.signAndSendTransaction({
            ...params,
            isTwapWrap: false,
            twapCancelOrderId: 'test-order',
          }),
        ).rejects.toThrow();
        if (reason === 'sign only') {
          expect(record).not.toHaveBeenCalled();
          expect(post).not.toHaveBeenCalled();
          return;
        }
        expect(record).toHaveBeenCalledWith(localTx.txid);
        expect(record.mock.invocationCallOrder[0]).toBeLessThan(
          post.mock.invocationCallOrder[0],
        );
        expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      },
    );

    async function expectUncertainWrap(
      fixture: ReturnType<typeof makeWrapService>,
      replayTwapWrap = false,
    ) {
      const { service, broadcastRecords } = fixture;
      const send = service.signAndSendTransaction(params);
      await expect(send).rejects.not.toMatchObject({
        data: { swapReviewSigningFailedBeforeBroadcast: true },
      });
      const error = await send.catch((caught: unknown) => caught);
      expect(error).not.toHaveProperty('data.definitelyNotSubmitted', true);
      expect(getBroadcastTxContext(error, networkId)).toEqual({
        networkId,
        txId: localTx.txid,
        ...(replayTwapWrap && { replayTwapWrap }),
      });
      expect(await broadcastRecords.getRecord(uuid)).toMatchObject({
        signedTx: localTx,
        isBroadcast: false,
        isSettled: false,
      });
      return error;
    }

    test.each([
      40_016, 40_024, 40_025, 40_026, 40_030, 40_031, 40_034, 40_048, 40_049,
      40_057, 40_059,
    ])(
      'keeps the signed hash after a Wallet rejection on the first POST (%s)',
      async (code) => {
        const fixture = makeWrapService();
        fixture.post.mockRejectedValueOnce(new OneKeyServerApiError({ code }));
        const error = await expectUncertainWrap(
          fixture,
          [40_016, 40_026, 40_030, 40_031, 40_049].includes(code),
        );
        expect(error).toMatchObject({ code });
        expect(fixture.post).toHaveBeenCalledTimes(1);
        expect(fixture.vault.signTransaction).toHaveBeenCalledTimes(1);
      },
    );

    test('keeps the signed hash for an untrusted error shaped like a Wallet refusal', async () => {
      const fixture = makeWrapService();
      fixture.post.mockRejectedValueOnce({
        className: 'OneKeyServerApiError',
        code: 40_049,
      });
      await expectUncertainWrap(fixture);
    });

    test('a second explicit refusal can only authorize another exact replay', async () => {
      const { service, post, vault } = makeWrapService();
      post
        .mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }))
        .mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
      await expect(
        service.signAndSendTransaction(params),
      ).rejects.toMatchObject({ code: 40_049 });
      const error = await service
        .signAndSendTransaction({ ...params, twapWrapReplayTxId: localTx.txid })
        .catch((e: unknown) => e);
      expect(getBroadcastTxContext(error, networkId)).toEqual({
        networkId,
        txId: localTx.txid,
        replayTwapWrap: true,
      });
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    });

    test.each(['record read', 'request headers', 'settings', 'response lost'])(
      'preserves only an undispatched relay on failure (%s)',
      async (stage) => {
        const {
          service,
          post,
          vault,
          getHeaders,
          backgroundApi,
          broadcastRecords,
        } = makeWrapService();
        post.mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
        await expect(
          service.signAndSendTransaction(params),
        ).rejects.toMatchObject({ code: 40_049 });
        const failure = new OneKeyLocalError('Unavailable');
        if (stage === 'record read')
          jest
            .spyOn(broadcastRecords, 'getRecord')
            .mockRejectedValueOnce(failure);
        else if (stage === 'request headers')
          getHeaders.mockRejectedValueOnce(failure);
        else if (stage === 'settings')
          backgroundApi.serviceDevSetting.getDevSetting.mockRejectedValueOnce(
            failure,
          );
        else post.mockRejectedValueOnce(failure);
        const error = await service
          .signAndSendTransaction({
            ...params,
            twapWrapReplayTxId: localTx.txid,
          })
          .catch((e: unknown) => e);
        expect(getBroadcastTxContext(error, networkId)).toEqual({
          networkId,
          txId: localTx.txid,
          ...(stage !== 'response lost' && { replayTwapWrap: true }),
        });
        expect(error).not.toHaveProperty(
          'data.swapReviewSigningFailedBeforeBroadcast',
          true,
        );
        expect(vault.signTransaction).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(stage === 'response lost' ? 2 : 1);
      },
    );

    test('a refused wrap can only replay the original bytes even if the nonce changes', async () => {
      const { service, vault, post } = makeWrapService();
      post.mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
      await expect(
        service.signAndSendTransaction(params),
      ).rejects.toMatchObject({ code: 40_049 });
      await expect(
        service.signAndSendTransaction({
          ...params,
          unsignedTx: { ...params.unsignedTx, nonce: 99 },
          twapWrapReplayTxId: localTx.txid,
        }),
      ).resolves.toMatchObject({ ...localTx, isReplayedPayload: true });
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledTimes(2);
      for (const call of [1, 2]) {
        expect(post).toHaveBeenNthCalledWith(
          call,
          '/wallet/v1/account/send-transaction',
          expect.objectContaining({ tx: localTx.rawTx }),
          expect.any(Object),
        );
      }
    });

    test.each([
      'evicted',
      'different hash',
      'different account',
      'different network',
      'changed bytes',
    ])(
      'never falls back to signing when the retry record is %s',
      async (reason) => {
        const { service, vault, post, broadcastRecords } = makeWrapService();
        post.mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
        await expect(
          service.signAndSendTransaction(params),
        ).rejects.toMatchObject({ code: 40_049 });
        if (reason === 'evicted') await broadcastRecords.deleteRecord(uuid);
        if (reason === 'different account')
          await broadcastRecords.updateRecord(uuid, { accountId: 'other' });
        if (reason === 'different network')
          await broadcastRecords.updateRecord(uuid, { networkId: 'evm--10' });
        if (reason === 'changed bytes')
          await broadcastRecords.updateRecord(uuid, {
            signedTx: { ...localTx, rawTx: '0x5678' },
          });
        const replay = service.signAndSendTransaction({
          ...params,
          twapWrapReplayTxId:
            reason === 'different hash' ? otherHash : localTx.txid,
        });
        await expect(replay).rejects.toThrow();
        await expect(replay).rejects.not.toMatchObject({
          data: { swapReviewSigningFailedBeforeBroadcast: true },
        });
        expect(vault.signTransaction).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(1);
      },
    );

    test('ordinary sends keep their original Wallet refusal', async () => {
      const { service, post, broadcastRecords } = makeWrapService();
      const rejection = new OneKeyServerApiError({ code: 40_049 });
      post.mockRejectedValueOnce(rejection);
      await expect(
        service.signAndSendTransaction({ ...params, isTwapWrap: false }),
      ).rejects.toBe(rejection);
      expect(getBroadcastTxContext(rejection, networkId)).toBeUndefined();
      expect(await broadcastRecords.getRecord(uuid)).toBeUndefined();
    });

    test('a Wallet refusal on retry cannot override an earlier timeout', async () => {
      const fixture = makeWrapService();
      fixture.vault.checkShouldRetryBroadcastTx.mockResolvedValueOnce(true);
      fixture.post
        .mockRejectedValueOnce(new Error('timeout'))
        .mockRejectedValueOnce(new OneKeyServerApiError({ code: 40_049 }));
      await expectUncertainWrap(fixture);
      expect(fixture.post).toHaveBeenCalledTimes(2);
      expect(fixture.vault.signTransaction).toHaveBeenCalledTimes(1);
    });

    test.each([
      'nonce too low',
      'replacement transaction underpriced',
      'Wallet reporting failure',
    ])(
      'retains the original wrap after custom RPC dispatch (%s)',
      async (reason) => {
        const fixture = makeWrapService();
        // The user can disable their RPC while the request is in flight.
        fixture.backgroundApi.serviceCustomRpc.getCustomRpcForNetwork.mockResolvedValueOnce(
          {
            enabled: true,
            rpc: 'https://rpc.invalid',
          },
        );
        const rpc = jest.fn();
        const reporting = reason === 'Wallet reporting failure';
        if (reporting) {
          rpc.mockResolvedValueOnce(localTx);
          fixture.post.mockRejectedValueOnce(
            new OneKeyServerApiError({ code: 40_049 }),
          );
        } else {
          rpc.mockRejectedValueOnce(new JsonRPCResponseError(reason));
        }
        Object.assign(fixture.vault, {
          broadcastTransactionFromCustomRpc: rpc,
        });
        await expectUncertainWrap(fixture);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(fixture.post).toHaveBeenCalledTimes(reporting ? 1 : 0);
      },
    );

    test.each(['RPC settings', 'request headers'])(
      'rolls back only an undispatched wrap on failure reading %s',
      async (stage) => {
        const { service, backgroundApi, getHeaders, post, broadcastRecords } =
          makeWrapService();
        const lookup =
          stage === 'RPC settings'
            ? backgroundApi.serviceCustomRpc.getCustomRpcForNetwork
            : getHeaders;
        lookup.mockRejectedValueOnce(
          new OneKeyLocalError('Storage unavailable'),
        );
        await expect(
          service.signAndSendTransaction(params),
        ).rejects.toMatchObject({
          data: { swapReviewSigningFailedBeforeBroadcast: true },
        });
        expect(post).not.toHaveBeenCalled();
        expect(await broadcastRecords.getRecord(uuid)).toBeUndefined();
        await expect(
          service.signAndSendTransaction(params),
        ).resolves.toMatchObject(localTx);
        expect(post).toHaveBeenCalledTimes(1);
      },
    );

    test('keeps the hash when Wallet headers fail after custom RPC dispatch', async () => {
      const fixture = makeWrapService();
      const { vault, backgroundApi, getHeaders, post } = fixture;
      backgroundApi.serviceCustomRpc.getCustomRpcForNetwork.mockResolvedValue({
        enabled: true,
        rpc: 'https://rpc.invalid',
      });
      const rpc = jest.fn().mockResolvedValue(localTx);
      Object.assign(vault, { broadcastTransactionFromCustomRpc: rpc });
      getHeaders.mockRejectedValueOnce(
        new OneKeyLocalError('Storage unavailable'),
      );
      await expectUncertainWrap(fixture);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(post).not.toHaveBeenCalled();
    });

    test('accepts the matching hash and replays it without a second POST', async () => {
      const { service, post, vault } = makeWrapService();
      await expect(
        service.signAndSendTransaction(params),
      ).resolves.toMatchObject(localTx);
      await expect(
        service.signAndSendTransaction(params),
      ).resolves.toMatchObject({
        txid: localTx.txid,
        isReplayedPayload: true,
      });
      expect(post).toHaveBeenCalledTimes(1);
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    });

    test.each([
      'different hash',
      'lost response',
      'lost response followed by a preflight failure',
    ])(
      'recovers only the signed hash after a default Wallet %s',
      async (failure) => {
        const fixture = makeWrapService();
        const { post, vault, getHeaders } = fixture;
        const retry =
          failure === 'lost response followed by a preflight failure';
        if (retry) {
          vault.checkShouldRetryBroadcastTx.mockResolvedValueOnce(true);
          getHeaders
            .mockResolvedValueOnce({})
            .mockRejectedValueOnce(new OneKeyLocalError('Storage unavailable'));
        }
        if (failure === 'different hash') {
          post.mockResolvedValueOnce({ data: { data: { result: otherHash } } });
        } else {
          post.mockRejectedValueOnce(new OneKeyServerApiError('Response lost'));
        }
        await expectUncertainWrap(fixture);
        expect(post).toHaveBeenCalledTimes(1);
        expect(getHeaders).toHaveBeenCalledTimes(retry ? 2 : 1);
      },
    );

    test.each([{ txid: otherHash }, { rawTx: 'invalid' }])(
      'stops before broadcast when the signed payload cannot be verified (%j)',
      async (invalid) => {
        const { service, vault, post, broadcastRecords } = makeWrapService();
        vault.signTransaction.mockResolvedValue({ ...localTx, ...invalid });
        const send = service.signAndSendTransaction(params);
        await expect(send).rejects.toMatchObject({
          data: { swapReviewSigningFailedBeforeBroadcast: true },
        });
        await expect(send).rejects.not.toThrow('invalid');
        const error = await send.catch((caught: unknown) => caught);
        expect(getBroadcastTxContext(error, networkId)).toBeUndefined();
        expect(post).not.toHaveBeenCalled();
        expect(await broadcastRecords.getRecord(uuid)).toBeUndefined();
      },
    );

    test('a nonce reserved before signing can be retried without bypassing the reservation', async () => {
      const { service, backgroundApi, post, vault } = makeWrapService();
      backgroundApi.simpleDb.prime.getInfiniReservedNonces.mockResolvedValueOnce(
        [42],
      );
      const request = {
        ...params,
        unsignedTx: { ...params.unsignedTx, nonce: 42 },
      };
      await expect(
        service.signAndSendTransaction(request),
      ).rejects.toMatchObject({
        data: { swapReviewSigningFailedBeforeBroadcast: true },
      });
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
      await expect(
        service.signAndSendTransaction(request),
      ).resolves.toMatchObject(localTx);
      expect(post).toHaveBeenCalledTimes(1);
    });

    test('allows retry when a post-sign check fails before the first dispatch', async () => {
      const { service, backgroundApi, post, broadcastRecords } =
        makeWrapService();
      backgroundApi.serviceDevSetting.getDevSetting.mockRejectedValueOnce(
        new OneKeyLocalError('Settings unavailable'),
      );
      await expect(
        service.signAndSendTransaction(params),
      ).rejects.toMatchObject({
        data: { swapReviewSigningFailedBeforeBroadcast: true },
      });
      expect(post).not.toHaveBeenCalled();
      expect(await broadcastRecords.getRecord(uuid)).toBeUndefined();
      await expect(
        service.signAndSendTransaction(params),
      ).resolves.toMatchObject(localTx);
      expect(post).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['internal account', {}, true],
      [
        'external account',
        { accountId: 'external--60--injected--wallet' },
        false,
      ],
      [
        'earlier ambiguous attempt',
        { hasEarlierAmbiguousAttempt: true },
        false,
      ],
      ['ordinary transfer', { isTwapWrap: false }, false],
    ] as const)(
      'marks only definite local signing failures as retryable (%s)',
      async (_case, overrides, retryable) => {
        const { service, vault, broadcastRecords } =
          makeServiceWithBroadcastRecords();
        const failure = new OneKeyLocalError('Device disconnected');
        vault.signTransaction.mockRejectedValue(failure);
        const send = service.signAndSendTransaction({
          ...params,
          ...overrides,
        });
        if (retryable) {
          await expect(send).rejects.toMatchObject({
            message: failure.message,
            data: { swapReviewSigningFailedBeforeBroadcast: true },
          });
        } else {
          await expect(send).rejects.toBe(failure);
        }
        expect(vault.signTransaction).toHaveBeenCalledTimes(1);
        expect(vault.broadcastTransaction).not.toHaveBeenCalled();
        expect(await broadcastRecords.getRecord(uuid)).toBeUndefined();
      },
    );
  });

  test('preserves a locally signed hash when the broadcast result is uncertain', async () => {
    const { service, vault } = makeService();
    const txId = `0x${'a'.repeat(64)}`;
    const rejection = new OneKeyServerApiError({
      code: 40_000,
      message: 'Broadcast response unavailable',
      requestId: 'request-1',
    });
    vault.signTransaction.mockResolvedValue({ ...signedTx, txid: txId });
    vault.broadcastTransaction.mockRejectedValue(rejection);

    const error = await signAndSend(service, {
      preserveBroadcastTxIdOnError: true,
    }).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: rejection.code,
      className: rejection.className,
      message: rejection.message,
      requestId: rejection.requestId,
    });
    expect(getBroadcastTxContext(error, networkId)).toEqual({
      networkId,
      txId,
    });
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('retains an uncertain attempt when a later retry rejects the nonce', async () => {
    const { service, vault } = makeService();
    const txId = `0x${'a'.repeat(64)}`;
    const uncertain = new OneKeyServerApiError({
      code: 40_001,
      message: 'Service unavailable',
    });
    const rejected = new OneKeyServerApiError({
      code: 40_024,
      message: 'Nonce already used',
    });
    vault.signTransaction.mockResolvedValue({ ...signedTx, txid: txId });
    vault.broadcastTransaction
      .mockRejectedValueOnce(uncertain)
      .mockRejectedValueOnce(rejected);
    vault.checkShouldRetryBroadcastTx
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const error = await signAndSend(service, {
      preserveBroadcastTxIdOnError: true,
    }).catch((caught: unknown) => caught);
    expect(error).toBe(rejected);
    expect(getBroadcastTxContext(error, networkId)).toEqual({
      networkId,
      txId,
    });
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(2);
  });

  test('leaves a default caller broadcast rejection unchanged', async () => {
    const { service, vault } = makeService();
    const rejection = new OneKeyServerApiError('Nonce already used');
    vault.signTransaction.mockResolvedValue({
      ...signedTx,
      txid: `0x${'a'.repeat(64)}`,
    });
    vault.broadcastTransaction.mockRejectedValue(rejection);

    await expect(signAndSend(service)).rejects.toBe(rejection);
    expect(getBroadcastTxContext(rejection, networkId)).toBeUndefined();
  });

  test.each([
    { sendNetworkId: networkId, txid: '' },
    { sendNetworkId: 'tron--0x2b6653dc', txid: `0x${'a'.repeat(64)}` },
  ])(
    'does not recover an ineligible signed identity: $sendNetworkId / $txid',
    async ({ sendNetworkId, txid }) => {
      const { service, vault } = makeService();
      const rejection = new OneKeyServerApiError('Broadcast rejected');
      vault.signTransaction.mockResolvedValue({ ...signedTx, txid });
      vault.broadcastTransaction.mockRejectedValue(rejection);

      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId: sendNetworkId,
          unsignedTx,
          signOnly: false,
          preserveBroadcastTxIdOnError: true,
        }),
      ).rejects.toBe(rejection);
    },
  );

  test('does not attach a hash when the deadline prevents the first broadcast', async () => {
    const { service, vault } = makeService();
    vault.signTransaction.mockResolvedValue({
      ...signedTx,
      txid: `0x${'a'.repeat(64)}`,
    });

    const error = await signAndSend(service, {
      preserveBroadcastTxIdOnError: true,
      broadcastDeadline: Date.now() - 1,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(InvoiceExpiredError);
    expect(getBroadcastTxContext(error, networkId)).toBeUndefined();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not recover a local hash for a Gas Account relay rejection', async () => {
    const { service, vault } = makeService();
    const rejection = new OneKeyServerApiError('Relay rejected');
    vault.signTransaction.mockResolvedValue({
      ...signedTx,
      txid: `0x${'a'.repeat(64)}`,
    });
    vault.broadcastTransaction.mockRejectedValue(rejection);

    await expect(
      signAndSend(service, {
        preserveBroadcastTxIdOnError: true,
        gasAccountUiState: {
          selectedPayer: 'gasAccount',
          gasAccountQuote: { quoteId: 'quote-1' },
        } as IGasAccountUiState,
      }),
    ).rejects.toBe(rejection);
    expect(getBroadcastTxContext(rejection, networkId)).toBeUndefined();
  });

  test('never broadcasts a Gas Account submit cancelled while it was being signed', async () => {
    const { service, vault } = makeService();
    const signing = createDeferred<ISignedTxPro>();
    vault.signTransaction.mockReturnValue(signing.promise);

    const send = signAndSend(service, {
      gasAccountSubmitId: 'left-while-signing',
      gasAccountUiState: {
        selectedPayer: 'gasAccount',
        gasAccountQuote: { quoteId: 'quote-1' },
      } as IGasAccountUiState,
    });
    // The page is left, and its request refused, before the signature is back.
    await service.abortGasAccountSubmit('left-while-signing');
    // However many other requests are refused while the device is waited for.
    for (let i = 0; i < 25; i += 1) {
      await service.abortGasAccountSubmit(`another-submit-${i}`);
    }
    signing.resolve(signedTx);

    await expect(send).rejects.toMatchObject({
      name: 'GasAccountSubmitCancelledError',
    });
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('keeps no record of a signed payload for a Gas Account submit cancelled while it was being signed', async () => {
    const gasAccountUiState = {
      selectedPayer: 'gasAccount',
      gasAccountQuote: { quoteId: 'quote-1' },
    } as IGasAccountUiState;
    const spyOnRecord = (service: ServiceSend) =>
      jest.spyOn(
        service as unknown as {
          rememberBroadcastAttempt: () => Promise<void>;
        },
        'rememberBroadcastAttempt',
      );

    // A submit that goes out is recorded before its request leaves.
    const sent = makeService();
    const sentRecord = spyOnRecord(sent.service);
    await signAndSend(sent.service, {
      gasAccountSubmitId: 'sent',
      gasAccountUiState,
    });
    expect(sentRecord).toHaveBeenCalledTimes(1);

    // One left while the device was waited for sends nothing, so there is nothing to ask the chain about later.
    const { service, vault } = makeService();
    const record = spyOnRecord(service);
    const signing = createDeferred<ISignedTxPro>();
    vault.signTransaction.mockReturnValue(signing.promise);
    const send = signAndSend(service, {
      gasAccountSubmitId: 'left-while-signing',
      gasAccountUiState,
    });
    await service.abortGasAccountSubmit('left-while-signing');
    signing.resolve(signedTx);
    await expect(send).rejects.toMatchObject({
      name: 'GasAccountSubmitCancelledError',
    });
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  test('broadcasts a Gas Account submit when only another one was cancelled', async () => {
    const { service, vault } = makeService();
    await service.abortGasAccountSubmit('an-earlier-submit');

    await expect(
      signAndSend(service, {
        gasAccountSubmitId: 'this-submit',
        gasAccountUiState: {
          selectedPayer: 'gasAccount',
          gasAccountQuote: { quoteId: 'quote-1' },
        } as IGasAccountUiState,
      }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['its first request', 1, 0, false],
    ['a replacement for an ambiguous payload', 1, 0, true],
    ['a retry', 2, 1, false],
  ] as const)(
    'sends nothing for a Gas Account submit cancelled while %s was being prepared',
    async (_name, cancelledOnAttempt, expectedPosts, hasPrevious) => {
      const { service, vault, backgroundApi, broadcastRecords } =
        makeServiceWithBroadcastRecords();
      const uuid = 'left-before-dispatch';
      const previous = {
        uuid,
        networkId,
        accountId,
        signedTx: { ...signedTx, rawTx: 'earlier' },
        supersededSignedTxs: [{ ...signedTx, rawTx: 'oldest' }],
        attemptedAt: 123,
        isBroadcast: false,
        isSettled: false,
      };
      if (hasPrevious) {
        await broadcastRecords.upsertRecord(previous);
      }
      const post = jest
        .fn()
        .mockRejectedValue({ code: 90_212, retryAfterSec: 1 });
      let attempt = 0;
      Object.assign(service, {
        getClient: jest.fn().mockResolvedValue({ post }),
      });
      Object.assign(backgroundApi, {
        serviceGas: {
          // The page is left while the request headers are read: after the
          // retry loop last looked, before the signed payload is posted.
          getGasAccountRequestHeaders: jest.fn(async () => {
            attempt += 1;
            if (attempt === cancelledOnAttempt) {
              await service.abortGasAccountSubmit('left-before-dispatch');
            }
            return {};
          }),
        },
      });
      // The vault hands the request to the service's transport, as VaultBase does.
      vault.broadcastTransaction.mockImplementation(
        async (params: Parameters<ServiceSend['broadcastTransaction']>[0]) => ({
          txid: await service.broadcastTransaction(params),
        }),
      );

      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId,
          unsignedTx: { ...unsignedTx, uuid },
          signOnly: false,
          skipBroadcastRecordCheck: true,
          hasEarlierAmbiguousAttempt: hasPrevious,
          gasAccountSubmitId: 'left-before-dispatch',
          gasAccountUiState: {
            selectedPayer: 'gasAccount',
            gasAccountQuote: { quoteId: 'quote-1' },
          } as IGasAccountUiState,
        }),
      ).rejects.toMatchObject({ name: 'GasAccountSubmitCancelledError' });
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(
        cancelledOnAttempt,
      );
      expect(post).toHaveBeenCalledTimes(expectedPosts);
      const record = await broadcastRecords.getRecord(uuid);
      if (expectedPosts) {
        // The vault could not rule out the first POST.
        expect(record?.signedTx).toEqual(signedTx);
      } else {
        expect(record).toEqual(hasPrevious ? previous : undefined);
      }
    },
  );

  test.each([
    ['pause during Axios headers', 'first attempt'],
    ['pause during Axios headers', 'after timeout'],
    ['RPC settings failure', 'first attempt'],
    ['RPC settings failure', 'after 90212'],
    ['Axios header failure', 'first attempt'],
  ] as const)(
    'keeps only unresolved EVM migration payloads on %s (%s)',
    async (reason, stage) => {
      const { service, vault, backgroundApi, broadcastRecords } =
        makeServiceWithBroadcastRecords();
      const uuid = 'migration-transport-stop';
      const onUncertain = jest.fn();
      const adapter = jest
        .fn()
        .mockRejectedValue(new OneKeyLocalError('timeout'));
      const paused = reason === 'pause during Axios headers';
      const sponsored = stage === 'after 90212';
      const dispatches = stage === 'first attempt' ? 0 : 1;
      const { getCustomRpcForNetwork } = backgroundApi.serviceCustomRpc;
      if (sponsored) {
        getCustomRpcForNetwork.mockResolvedValueOnce(undefined);
        adapter.mockRejectedValueOnce(
          Object.assign(new OneKeyServerApiError({ code: 90_212 }), {
            retryAfterSec: 1,
          }),
        );
      }
      if (reason === 'RPC settings failure') {
        getCustomRpcForNetwork.mockRejectedValueOnce(
          new OneKeyLocalError(reason),
        );
      }
      // Use the app's async request interceptor and count only adapter calls.
      await import('@onekeyhq/shared/src/request/axiosInterceptor');
      const { getRequestHeaders } =
        await import('@onekeyhq/shared/src/request/Interceptor');
      let headerReads = 0;
      jest.mocked(getRequestHeaders).mockImplementation(async () => {
        if (reason === 'Axios header failure')
          throw new OneKeyLocalError(reason);
        headerReads += 1;
        return {};
      });
      const client = axios.create({ adapter });
      Object.assign(service, { getClient: async () => client });
      Object.assign(backgroundApi, {
        serviceSend: service,
        serviceGas: { getGasAccountRequestHeaders: async () => ({}) },
      });
      const evm = new EvmVault({
        accountId,
        networkId,
        backgroundApi: service.backgroundApi,
      });
      vault.broadcastTransaction.mockImplementation(
        evm.broadcastTransaction.bind(evm),
      );
      vault.isSignedTxRejectedByBroadcast.mockImplementation(
        evm.isSignedTxRejectedByBroadcast.bind(evm),
      );
      vault.checkShouldRetryBroadcastTx.mockResolvedValue(paused);

      await expect(
        withMigrationGuard(
          {
            isStopped: () => paused && headerReads > dispatches,
            beforeBroadcast: async () => {},
            onUncertain,
          },
          async (migrationRunId) =>
            service.signAndSendTransaction({
              accountId,
              networkId,
              unsignedTx: { ...unsignedTx, uuid },
              signOnly: false,
              migrationRunId,
              preserveBroadcastTxIdOnError: true,
              useDefaultRpc: sponsored,
              gasAccountUiState: sponsored
                ? ({
                    selectedPayer: 'gasAccount',
                    gasAccountQuote: { quoteId: 'quote-1' },
                  } as IGasAccountUiState)
                : undefined,
            }),
        ),
      ).rejects.toThrow(paused ? 'Migration authorization' : reason);

      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(dispatches + 1);
      expect(adapter).toHaveBeenCalledTimes(dispatches);
      const lostResponse = stage === 'after timeout';
      expect(onUncertain).toHaveBeenCalledTimes(lostResponse ? 1 : 0);
      const record = await broadcastRecords.getRecord(uuid);
      if (lostResponse) {
        expect(record).toMatchObject({ signedTx, isBroadcast: false });
      } else {
        expect(record).toBeUndefined();
      }
    },
  );

  test('verifies and durably claims a native ETH payment before broadcasting', async () => {
    const { service, vault, backgroundApi } = makeService();
    const native = createNativePaymentFixture();
    vault.buildDecodedTx.mockResolvedValue(native.decodedTx);
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: native.payment,
        purchaseStatusSnapshot,
      },
    );

    await expect(
      signAndSend(service, {
        beforeBroadcastAction: {
          ...beforeBroadcastAction,
          paymentCacheKey: native.paymentCacheKey,
        },
      }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentCacheKey: native.paymentCacheKey,
        transferClaim: expect.objectContaining({
          contractAddress: '',
          amount: '0.01',
          toAddress: native.payment.address,
        }),
      }),
    );
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted
        .mock.invocationCallOrder[0],
    ).toBeLessThan(vault.broadcastTransaction.mock.invocationCallOrder[0]);
  });

  test.each([
    { label: 'a token transfer', changes: { isNative: false } },
    { label: 'a missing native flag', changes: { isNative: undefined } },
    { label: 'a nonempty contract', changes: { tokenIdOnNetwork: '0xtoken' } },
    { label: 'a whitespace contract', changes: { tokenIdOnNetwork: ' ' } },
    { label: 'an NFT transfer', changes: { isNFT: true } },
  ])(
    'rejects $label for a native invoice before claiming or broadcasting',
    async ({ changes }) => {
      const { service, vault, backgroundApi } = makeService();
      const native = createNativePaymentFixture();
      const transfer = native.decodedTx.actions[0].assetTransfer?.sends[0];
      if (!transfer) {
        throw new OneKeyLocalError('Missing native transfer fixture');
      }
      Object.assign(transfer, changes);
      vault.buildDecodedTx.mockResolvedValue(native.decodedTx);
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: native.payment,
          purchaseStatusSnapshot,
        },
      );

      await expect(
        signAndSend(service, {
          beforeBroadcastAction: {
            ...beforeBroadcastAction,
            paymentCacheKey: native.paymentCacheKey,
          },
        }),
      ).rejects.toThrow('Infini payment transaction cannot be verified');
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test.each([
    { label: 'token symbol', changes: { token: 'USDC' } },
    { label: 'chain', changes: { chain: 'BSC' } },
    { label: 'recipient', changes: { address: '0xotherrecipient' } },
    { label: 'amount', changes: { amountDue: '0.02' } },
  ])(
    'rejects a native payment with a changed $label before claiming or broadcasting',
    async ({ changes }) => {
      const { service, vault, backgroundApi } = makeService();
      const native = createNativePaymentFixture();
      vault.buildDecodedTx.mockResolvedValue(native.decodedTx);
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: { ...native.payment, ...changes },
          purchaseStatusSnapshot,
        },
      );

      await expect(
        signAndSend(service, {
          beforeBroadcastAction: {
            ...beforeBroadcastAction,
            paymentCacheKey: native.paymentCacheKey,
          },
        }),
      ).rejects.toThrow();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('does not substitute a native transfer for a token invoice', async () => {
    const { service, vault, backgroundApi } = makeService();
    const native = createNativePaymentFixture();
    vault.buildDecodedTx.mockResolvedValue(native.decodedTx);
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: { ...latestPayment, amountDue: native.payment.amountDue },
        purchaseStatusSnapshot,
      },
    );

    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).rejects.toThrow('Infini payment transaction cannot be verified');
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('keeps existing callers unchanged when deadline is omitted', async () => {
    const { service, vault } = makeService();

    await expect(signAndSend(service)).resolves.toMatchObject({
      txid: '0xtxid',
    });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('signs the vault-refreshed tx when the wallet broadcasts', async () => {
    const { service, vault } = makeService();
    const refreshedUnsignedTx = {
      ...unsignedTx,
      encodedTx: { refreshed: true },
    } as IUnsignedTxPro;
    vault.refreshUnsignedTxBeforeSign.mockResolvedValue(refreshedUnsignedTx);

    await signAndSend(service);

    expect(vault.refreshUnsignedTxBeforeSign).toHaveBeenCalledWith(unsignedTx);
    expect(vault.signTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTx: refreshedUnsignedTx }),
    );
  });

  test('signs a migration request without reaching the broadcast boundary', async () => {
    const { service, vault, backgroundApi } = makeService();
    await service.signAndSendTransaction({
      accountId,
      networkId,
      unsignedTx,
      signOnly: true,
    });
    expect(
      backgroundApi.serviceBinanceDeposit.assertSigningPayload,
    ).toHaveBeenCalledTimes(1);
    expect(vault.signTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTx, signOnly: true }),
    );
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not treat developer sign-only as a successful transfer when a broadcast is required', async () => {
    const { service, vault, backgroundApi } = makeService();
    backgroundApi.serviceDevSetting.getDevSetting.mockResolvedValueOnce({
      enabled: true,
      settings: { alwaysSignOnlySendTx: true },
    });
    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx,
        signOnly: false,
        requireBroadcast: true,
      }),
    ).rejects.toThrow('not broadcast');
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('leaves a sign-only tx untouched before signing', async () => {
    const { service, vault } = makeService();

    await service.signTransaction({
      accountId,
      networkId,
      unsignedTx,
      signOnly: true,
    });

    expect(vault.refreshUnsignedTxBeforeSign).not.toHaveBeenCalled();
    expect(vault.signTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTx, signOnly: true }),
    );
  });

  test.each([
    [{ code: 'ETIMEDOUT' }, 'failed'],
    [{ className: 'PasswordPromptDialogCancel' }, 'cancelled'],
  ])(
    'finishes with the refreshed Solana context when signing fails: %j',
    async (error, status) => {
      const { service, vault } = makeService();
      Object.assign(vault, {
        getTxDiagnosticContext: (tx: IUnsignedTxPro) => tx.solanaTxDiagnostic,
      });
      const logSpy = jest
        .spyOn(defaultLogger.transaction.send, 'solanaTxDiagnostic')
        .mockImplementation((event) => event);
      vault.refreshUnsignedTxBeforeSign.mockImplementation(
        async (tx: IUnsignedTxPro) => {
          if (!tx.solanaTxDiagnostic)
            throw new OneKeyLocalError('Missing diagnostic context');
          return {
            ...tx,
            solanaTxDiagnostic: {
              ...tx.solanaTxDiagnostic,
              recentBlockhash: '11111111111111111111111111111111',
              lastValidBlockHeight: 999,
              blockhashFetchedAt: 2000,
            },
          };
        },
      );
      vault.signTransaction.mockRejectedValue(error);
      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId: 'sol--101',
          unsignedTx,
          signOnly: false,
        }),
      ).rejects.toBe(error);
      const summaries = logSpy.mock.calls
        .map(([event]) => event)
        .filter((event) => event.stage === 'finished');
      expect(summaries).toEqual([
        expect.objectContaining({
          status,
          recentBlockhash: '11111111111111111111111111111111',
          lastValidBlockHeight: 999,
          blockhashFetchedAt: 2000,
          attempts: 0,
        }),
      ]);
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('rejects and logs when dev sign-only would skip a Prime broadcast', async () => {
    const logSpy = jest
      .spyOn(defaultLogger.prime.subscription, 'primeCryptoPaymentFlow')
      .mockImplementation((params) => params);
    const { service, vault, backgroundApi } = makeService();
    backgroundApi.serviceDevSetting.getDevSetting.mockResolvedValueOnce({
      enabled: true,
      settings: { alwaysSignOnlySendTx: true },
    });

    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).rejects.toThrow('Prime Infini payment requires a real broadcast');

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'broadcast',
        status: 'blocked',
        reason: 'primeBroadcastDiagV1:pathDecision',
        failureReason: 'alwaysSignOnlySendTx',
        hasBeforeBroadcastAction: true,
        isDevModeEnabled: true,
        isAlwaysSignOnlySendTxConfigured: true,
        isSignOnlyRequested: false,
        isExternalAccount: false,
        hasCompletedBeforeBroadcastAction: false,
        hasAttemptedBroadcast: false,
      }),
    );
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.signTransaction.mock.invocationCallOrder[0]).toBeLessThan(
      backgroundApi.serviceDevSetting.getDevSetting.mock.invocationCallOrder[0],
    );
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('rejects when dev sign-only would skip a WalletConnect Pay broadcast', async () => {
    // a skipped broadcast would hand WalletConnect Pay a txid that was
    // neither recorded at the pre-broadcast boundary nor sent
    const { service, vault, backgroundApi } = makeService();
    const recordPreBroadcastTxid = jest.fn().mockResolvedValue(undefined);
    (
      backgroundApi as unknown as {
        serviceWalletConnectPay: { recordPreBroadcastTxid: jest.Mock };
      }
    ).serviceWalletConnectPay = { recordPreBroadcastTxid };
    backgroundApi.serviceDevSetting.getDevSetting.mockResolvedValueOnce({
      enabled: true,
      settings: { alwaysSignOnlySendTx: true },
    });

    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx,
        signOnly: false,
        wcPayPreBroadcastRecord: {
          paymentId: 'pay-1',
          optionId: 'opt-1',
          accountKey: accountId,
          action: {
            walletRpc: {
              chainId: 'eip155:1',
              method: 'eth_sendTransaction',
              params: '[{}]',
            },
          } as never,
          index: 0,
        },
      }),
    ).rejects.toThrow('WalletConnect Pay requires a real broadcast');

    expect(recordPreBroadcastTxid).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('ignores a stale sign-only flag when Dev mode is disabled', async () => {
    const logSpy = jest
      .spyOn(defaultLogger.prime.subscription, 'primeCryptoPaymentFlow')
      .mockImplementation((params) => params);
    const { service, vault, backgroundApi } = makeService();
    backgroundApi.serviceDevSetting.getDevSetting.mockResolvedValueOnce({
      enabled: false,
      settings: { alwaysSignOnlySendTx: true },
    });

    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).resolves.toMatchObject({ txid: '0xtxid' });

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'broadcast',
        status: 'started',
        reason: 'primeBroadcastDiagV1:pathDecision',
        isDevModeEnabled: false,
        isAlwaysSignOnlySendTxConfigured: true,
        hasAttemptedBroadcast: false,
      }),
    );
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('rejects a Prime external account before it can send while signing', async () => {
    const logSpy = jest
      .spyOn(defaultLogger.prime.subscription, 'primeCryptoPaymentFlow')
      .mockImplementation((params) => params);
    const { service, vault, backgroundApi } = makeService();

    await expect(
      service.signAndSendTransaction({
        accountId: 'external--60--injected--wallet',
        networkId,
        unsignedTx,
        signOnly: false,
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('Prime Infini payment requires a real broadcast');

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'broadcast',
        status: 'blocked',
        reason: 'primeBroadcastDiagV1:pathDecision',
        failureReason: 'externalAccount',
        isExternalAccount: true,
        hasAttemptedBroadcast: false,
      }),
    );
    expect(
      backgroundApi.serviceDevSetting.getDevSetting,
    ).not.toHaveBeenCalled();
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('logs when a broadcast succeeds on a network without txid results', async () => {
    const logSpy = jest
      .spyOn(defaultLogger.prime.subscription, 'primeCryptoPaymentFlow')
      .mockImplementation((params) => params);
    const { service, vault, backgroundApi } = makeService();
    backgroundApi.serviceNetwork.getVaultSettings.mockResolvedValueOnce({
      maxRetryBroadcastTxCount: 1,
      minRetryBroadcastTxInterval: 0,
      withoutBroadcastTxId: true,
    });
    vault.broadcastTransaction.mockResolvedValueOnce({ txid: '' });

    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).resolves.toMatchObject({ txid: '' });

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'broadcast',
        status: 'succeeded',
        reason: 'primeBroadcastDiagV1:vaultBroadcastResult',
        hasAttemptedBroadcast: true,
        hasBroadcastTxId: false,
        isWithoutBroadcastTxIdAllowed: true,
      }),
    );
  });

  test('rejects at the exact deadline after signing but before broadcast', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const { service, vault } = makeService();

    await expect(
      signAndSend(service, { broadcastDeadline: 1000 }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('allows broadcast while the defined deadline is still in the future', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(999);
    const { service, vault } = makeService();

    await expect(
      signAndSend(service, { broadcastDeadline: 1000 }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('logs a deadline block before the vault broadcast as not attempted', async () => {
    let now = 999;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const logSpy = jest
      .spyOn(defaultLogger.prime.subscription, 'primeCryptoPaymentFlow')
      .mockImplementation((params) => {
        if (
          params.reason ===
          'primeBroadcastDiagV1:beforeBroadcastActionCompleted'
        ) {
          now = 1000;
        }
        return params;
      });
    const { service, vault } = makeService();

    await expect(
      signAndSend(service, {
        broadcastDeadline: 1000,
        beforeBroadcastAction,
      }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);

    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'broadcast',
        status: 'failed',
        reason: 'primeBroadcastDiagV1:vaultBroadcastResult',
        failureReason: 'broadcastNotAttempted',
        hasAttemptedBroadcast: false,
      }),
    );
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('durably marks the Infini session after signing and before broadcast', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };

    await signAndSend(service, {
      beforeBroadcastAction,
    });

    const mark =
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted;
    expect(mark).toHaveBeenCalledWith({
      mode: 'initial',
      onekeyUserId: 'user-1',
      paymentCacheKey,
      transferClaim: {
        networkId,
        accountId,
        accountAddress: '0xaccount',
        fromAddress: '0xaccount',
        toAddress: '0xrecipient',
        contractAddress: '0xtoken',
        amount: '9.99',
      },
      latestPayment,
      purchaseStatusSnapshot,
    });
    expect(
      (
        backgroundApi as unknown as {
          servicePrime: {
            apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
          };
        }
      ).servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
    ).toHaveBeenCalledWith({
      paymentId: paymentCacheKey.paymentId,
      expectedOneKeyUserId: 'user-1',
    });
    expect(vault.signTransaction.mock.invocationCallOrder[0]).toBeLessThan(
      vault.buildDecodedTx.mock.invocationCallOrder[0],
    );
    expect(vault.buildDecodedTx.mock.invocationCallOrder[0]).toBeLessThan(
      mark.mock.invocationCallOrder[0],
    );
    expect(
      (
        backgroundApi as unknown as {
          servicePrime: {
            apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
          };
        }
      ).servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mock
        .invocationCallOrder[0],
    ).toBeLessThan(mark.mock.invocationCallOrder[0]);
    expect(mark.mock.invocationCallOrder[0]).toBeLessThan(
      vault.broadcastTransaction.mock.invocationCallOrder[0],
    );
  });

  test('loads the Infini snapshot while decoding the signed transaction', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      servicePrime: {
        apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
      };
    };
    const decodedTxDeferred = createDeferred<IDecodedTx>();
    const snapshotStarted = createDeferred<void>();
    vault.buildDecodedTx.mockReturnValueOnce(decodedTxDeferred.promise);
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockImplementationOnce(
      async () => {
        snapshotStarted.resolve();
        return {
          payment: latestPayment,
          purchaseStatusSnapshot,
        };
      },
    );

    const sendPromise = signAndSend(service, {
      beforeBroadcastAction,
    });
    await snapshotStarted.promise;

    expect(vault.buildDecodedTx).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();

    decodedTxDeferred.resolve(decodedTx);
    await expect(sendPromise).resolves.toMatchObject({ txid: '0xtxid' });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('rejects a signed TRON Infini transaction with multiple native contracts', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    vault.signTransaction.mockResolvedValueOnce({
      ...signedTx,
      encodedTx: buildTronEncodedTx(2),
    });

    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId: 'tron--0x2b6653dc',
        unsignedTx,
        signOnly: false,
        beforeBroadcastAction: {
          ...beforeBroadcastAction,
          paymentCacheKey: {
            ...paymentCacheKey,
            networkId: 'tron--0x2b6653dc',
          },
        },
      }),
    ).rejects.toThrow('transaction cannot be verified');
    expect(vault.buildDecodedTx).not.toHaveBeenCalled();
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('accepts a single-contract TRON Infini transaction with explicit transfer intent', async () => {
    const tronNetworkId = 'tron--0x2b6653dc';
    const tronAccountAddress = 'TPayer';
    const tronRecipientAddress = 'TPaymentRecipient';
    const tronContractAddress = 'TTokenContract';
    const tronPaymentCacheKey = {
      ...paymentCacheKey,
      networkId: tronNetworkId,
      contractAddress: tronContractAddress,
      payerAddress: tronAccountAddress,
    };
    const tronBeforeBroadcastAction: IPrimeInfiniBeforeBroadcastAction = {
      type: 'primeInfiniPayment',
      paymentCacheKey: tronPaymentCacheKey,
    };
    const tronPayment = {
      ...latestPayment,
      address: tronRecipientAddress,
      chain: 'TRON',
      token: 'USDT',
    };
    const transferPayload: ITransferPayload = {
      amountToSend: tronPayment.amountDue,
      isMaxSend: false,
      isNFT: false,
      originalRecipient: tronRecipientAddress,
      tokenInfo: {
        decimals: 6,
        name: 'Tether USD',
        symbol: 'USDT',
        address: tronContractAddress,
        isNative: false,
        accountId,
        networkId: tronNetworkId,
      },
    };
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      serviceAccount: {
        getAccountAddressForApi: jest.Mock;
      };
      servicePrime: {
        apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
      };
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    const tronEncodedTx = buildTronEncodedTx(1);
    backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValueOnce(
      tronAccountAddress,
    );
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValueOnce(
      {
        payment: tronPayment,
        purchaseStatusSnapshot,
      },
    );
    vault.signTransaction.mockResolvedValueOnce({
      ...signedTx,
      encodedTx: tronEncodedTx,
    });
    vault.buildDecodedTx.mockResolvedValueOnce({
      ...decodedTx,
      networkId: tronNetworkId,
      signer: tronAccountAddress,
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: tronAccountAddress,
            to: tronRecipientAddress,
            sends: [
              {
                from: tronAccountAddress,
                to: tronRecipientAddress,
                amount: tronPayment.amountDue,
                tokenIdOnNetwork: tronContractAddress,
                isNative: false,
                isNFT: false,
              },
            ],
            receives: [],
          },
        },
      ],
    } as unknown as IDecodedTx);

    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId: tronNetworkId,
        unsignedTx: {
          ...unsignedTx,
          encodedTx: tronEncodedTx,
        },
        signOnly: false,
        beforeBroadcastAction: tronBeforeBroadcastAction,
        transferPayload,
      }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(vault.buildDecodedTx).toHaveBeenCalledWith({
      unsignedTx: expect.objectContaining({ encodedTx: tronEncodedTx }),
      transferPayload,
    });
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test.each([
    [
      'wrong signer',
      () => ({ ...decodedTx, signer: '0xattacker' }) as IDecodedTx,
    ],
    [
      'wrong network',
      () => ({ ...decodedTx, networkId: 'evm--10' }) as IDecodedTx,
    ],
    [
      'an extra action',
      () =>
        ({
          ...decodedTx,
          actions: [
            ...decodedTx.actions,
            {
              type: EDecodedTxActionType.UNKNOWN,
              unknownAction: { from: '0xaccount', to: '0xrecipient' },
            },
          ],
        }) as IDecodedTx,
    ],
    [
      'a native transfer',
      () =>
        ({
          ...decodedTx,
          actions: [
            {
              ...decodedTx.actions[0],
              assetTransfer: {
                ...decodedTx.actions[0].assetTransfer,
                sends: [
                  {
                    ...decodedTx.actions[0].assetTransfer?.sends[0],
                    isNative: true,
                  },
                ],
              },
            },
          ],
        }) as IDecodedTx,
    ],
    [
      'an NFT transfer',
      () =>
        ({
          ...decodedTx,
          actions: [
            {
              ...decodedTx.actions[0],
              assetTransfer: {
                ...decodedTx.actions[0].assetTransfer,
                sends: [
                  {
                    ...decodedTx.actions[0].assetTransfer?.sends[0],
                    isNFT: true,
                  },
                ],
              },
            },
          ],
        }) as IDecodedTx,
    ],
    [
      'an additional receive',
      () =>
        ({
          ...decodedTx,
          actions: [
            {
              ...decodedTx.actions[0],
              assetTransfer: {
                ...decodedTx.actions[0].assetTransfer,
                receives: [
                  {
                    ...decodedTx.actions[0].assetTransfer?.sends[0],
                  },
                ],
              },
            },
          ],
        }) as IDecodedTx,
    ],
  ])(
    'rejects a decoded Infini transaction containing %s',
    async (_label, buildInvalidDecodedTx) => {
      const { service, vault } = makeService();
      const backgroundApi = service.backgroundApi as unknown as {
        simpleDb: {
          prime: {
            markInfiniPendingPaymentSessionSendStarted: jest.Mock;
          };
        };
      };
      vault.buildDecodedTx.mockResolvedValueOnce(buildInvalidDecodedTx());

      await expect(
        signAndSend(service, { beforeBroadcastAction }),
      ).rejects.toThrow('transaction cannot be verified');
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('rejects an Infini transaction whose signed encoding is unavailable', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    vault.signTransaction.mockResolvedValueOnce({
      ...signedTx,
      encodedTx: null,
    });

    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).rejects.toThrow('transaction cannot be verified');
    expect(vault.buildDecodedTx).not.toHaveBeenCalled();
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not mark the Infini session when the deadline already elapsed', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const { service } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };

    await expect(
      signAndSend(service, {
        broadcastDeadline: 1000,
        beforeBroadcastAction,
      }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
  });

  test('does not claim or broadcast after the Prime user changes', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      servicePrime: { getLocalUserInfo: jest.Mock };
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    backgroundApi.servicePrime.getLocalUserInfo.mockResolvedValue({
      isLoggedIn: true,
      onekeyUserId: 'user-2',
    });

    await expect(
      signAndSend(service, {
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('Prime payment user changed');
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('does not claim or broadcast when fresh purchase status cannot be verified', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      servicePrime: {
        apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
      };
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockRejectedValueOnce(
      new Error('pre-broadcast snapshot unavailable'),
    );

    await expect(
      signAndSend(service, {
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('pre-broadcast snapshot unavailable');
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test.each([
    ['confirming', { amountConfirming: '0.01' }],
    ['confirmed', { amountConfirmed: latestPayment.amountDue }],
    ['changed', { address: '0xattacker' }],
    ['failed', { status: 'failed' }],
    ['successful terminal', { status: 'confirmed' }],
  ])(
    'does not mark or broadcast when the post-signing payment becomes %s',
    async (_label, paymentOverride) => {
      const { service, vault } = makeService();
      const backgroundApi = service.backgroundApi as unknown as {
        servicePrime: {
          apiGetInfiniPaymentPreBroadcastSnapshot: jest.Mock;
        };
        simpleDb: {
          prime: {
            markInfiniPendingPaymentSessionSendStarted: jest.Mock;
          };
        };
      };
      const snapshotRequestStarted = createDeferred<void>();
      const snapshotResponse = createDeferred<{
        payment: typeof latestPayment & typeof paymentOverride;
        purchaseStatusSnapshot: typeof purchaseStatusSnapshot;
      }>();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockImplementationOnce(
        () => {
          snapshotRequestStarted.resolve();
          return snapshotResponse.promise;
        },
      );

      const sendPromise = signAndSend(service, {
        beforeBroadcastAction,
      });
      const sendOutcomePromise = Promise.allSettled([sendPromise]);
      await snapshotRequestStarted.promise;
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();

      snapshotResponse.resolve({
        payment: {
          ...latestPayment,
          ...paymentOverride,
        },
        purchaseStatusSnapshot,
      });
      const [sendOutcome] = await sendOutcomePromise;
      expect(sendOutcome.status).toBe('rejected');
      if (sendOutcome.status === 'rejected') {
        expect(sendOutcome.reason).toHaveProperty(
          'message',
          expect.stringContaining('session is unavailable'),
        );
        if (_label === 'changed') {
          expect(sendOutcome.reason).toMatchObject({
            data: { paymentValidationFailure: 'transferSnapshotChanged' },
          });
        }
      }
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test.each([0, 1, 29_999, 30_000])(
    'does not claim or broadcast a latest quote with %i ms remaining',
    async (remainingMs) => {
      const now = 1_800_000_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);
      const { service, vault, backgroundApi } = makeService();
      const snapshot =
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
      snapshot.mockResolvedValue({
        payment: { ...latestPayment, expiresAt: now + remainingMs },
        purchaseStatusSnapshot,
      });
      await expect(
        signAndSend(service, { beforeBroadcastAction }),
      ).rejects.toMatchObject({
        data: {
          paymentValidationFailure:
            remainingMs === 0 ? 'quoteExpired' : 'quoteValidityTooShort',
        },
      });
      expect(
        service.backgroundApi.simpleDb.prime
          .markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('blocks a newly added server warning before the durable send claim', async () => {
    const { service, vault, backgroundApi } = makeService();
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: {
          ...latestPayment,
          warningMessages: ['Additional warning from the latest response'],
        },
        purchaseStatusSnapshot,
      },
    );
    await expect(
      signAndSend(service, { beforeBroadcastAction }),
    ).rejects.toMatchObject({
      data: { paymentValidationFailure: 'transferSnapshotChanged' },
    });
    expect(
      service.backgroundApi.simpleDb.prime
        .markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('broadcasts when the latest warnings match the user-confirmed fingerprint', async () => {
    const { service, vault, backgroundApi } = makeService();
    const paymentWithWarnings = {
      ...latestPayment,
      warningMessages: ['First warning', 'Second warning'],
    };
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: paymentWithWarnings,
        purchaseStatusSnapshot,
      },
    );
    await expect(
      signAndSend(service, {
        beforeBroadcastAction: {
          ...beforeBroadcastAction,
          confirmedWarningsFingerprint:
            getPrimeInfiniPaymentWarningsFingerprint(paymentWithWarnings),
        },
      }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('does not broadcast when the Prime user changes during the claim', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      servicePrime: { getLocalUserInfo: jest.Mock };
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    backgroundApi.servicePrime.getLocalUserInfo
      .mockResolvedValueOnce({
        isLoggedIn: true,
        onekeyUserId: 'user-1',
      })
      .mockResolvedValueOnce({
        isLoggedIn: true,
        onekeyUserId: 'user-2',
      });

    await expect(
      signAndSend(service, {
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('Prime payment user changed');
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test.each([31_001, 60_000, undefined])(
    'broadcasts after the claim crosses the safety window with deadline %s',
    async (broadcastDeadline) => {
      const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
      const { service, vault, backgroundApi } = makeService();
      const payment = { ...latestPayment, expiresAt: 31_001 };
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment,
          purchaseStatusSnapshot,
        },
      );
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockImplementation(
        async () => {
          clock.mockReturnValue(1002);
          return { payment };
        },
      );

      await expect(
        signAndSend(service, {
          broadcastDeadline,
          beforeBroadcastAction,
        }),
      ).resolves.toMatchObject({ txid: '0xtxid' });
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).toHaveBeenCalledTimes(1);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    },
  );

  test('re-checks the deadline after the durable marker write', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(999);
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };

    backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockImplementation(
      async () => {
        clock.mockReturnValue(1000);
        return { payment: latestPayment };
      },
    );

    await expect(
      signAndSend(service, {
        broadcastDeadline: 1000,
        beforeBroadcastAction,
      }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('uses a shorter persisted invoice deadline before broadcast', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockResolvedValueOnce(
      { payment: { expiresAt: 1000 } },
    );

    await expect(
      signAndSend(service, {
        broadcastDeadline: 2000,
        beforeBroadcastAction,
      }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('claims the Infini session once while retrying the same signed transaction', async () => {
    const { service, vault } = makeService();
    const backgroundApi = service.backgroundApi as unknown as {
      simpleDb: {
        prime: {
          markInfiniPendingPaymentSessionSendStarted: jest.Mock;
        };
      };
    };
    vault.broadcastTransaction
      .mockRejectedValueOnce(new Error('retry'))
      .mockResolvedValueOnce({ txid: '0xtxid' });
    vault.checkShouldRetryBroadcastTx.mockResolvedValue(true);

    await signAndSend(service, {
      beforeBroadcastAction,
    });

    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(2);
  });

  test('re-checks the deadline before an ordinary retry', async () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(999).mockReturnValue(1000);
    const { service, vault } = makeService();
    vault.broadcastTransaction.mockRejectedValueOnce(new Error('retry'));
    vault.checkShouldRetryBroadcastTx.mockResolvedValue(true);

    await expect(
      signAndSend(service, { broadcastDeadline: 1000 }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    expect(vault.checkShouldRetryBroadcastTx).toHaveBeenCalledTimes(1);
  });

  test('retries a claimed Infini transaction inside the safety window without claiming again', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1000);
    const { service, vault, backgroundApi } = makeService();
    const payment = { ...latestPayment, expiresAt: 31_001 };
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment,
        purchaseStatusSnapshot,
      },
    );
    backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockResolvedValue(
      {
        payment,
      },
    );
    vault.broadcastTransaction
      .mockImplementationOnce(async () => {
        clock.mockReturnValue(1002);
        throw new OneKeyLocalError('retry');
      })
      .mockResolvedValueOnce({ txid: '0xtxid' });
    vault.checkShouldRetryBroadcastTx.mockResolvedValue(true);

    await expect(
      signAndSend(service, {
        broadcastDeadline: payment.expiresAt,
        beforeBroadcastAction,
      }),
    ).resolves.toMatchObject({ txid: '0xtxid' });
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(2);
  });

  test('re-checks the deadline before a Gas Account retry', async () => {
    jest
      .spyOn(Date, 'now')
      .mockReturnValueOnce(999)
      .mockReturnValueOnce(999)
      .mockReturnValue(1000);
    const { service, vault } = makeService();
    vault.broadcastTransaction.mockRejectedValueOnce({
      code: 90_212,
      retryAfterSec: 1,
    });

    await expect(
      signAndSend(service, {
        broadcastDeadline: 1000,
        gasAccountUiState: {
          selectedPayer: 'gasAccount',
          gasAccountQuote: {
            quoteId: 'quote-id',
            maxFee: '1',
            expiresAt: '1970-01-01T00:00:01.000Z',
          },
        },
      }),
    ).rejects.toBeInstanceOf(InvoiceExpiredError);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test('threads the deadline from batch send into sign and send', async () => {
    const { service } = makeService();
    const signAndSendSpy = jest
      .spyOn(service, 'signAndSendTransaction')
      .mockResolvedValue(signedTx);
    jest
      .spyOn(service, 'buildDecodedTx')
      .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);

    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [unsignedTx],
      signOnly: false,
      transferPayload: undefined,
      broadcastDeadline: 1000,
      beforeBroadcastAction,
    });

    expect(signAndSendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        broadcastDeadline: 1000,
        beforeBroadcastAction,
      }),
    );
  });

  test('threads Gas Account state through a single-tx Private Send', async () => {
    const { service } = makeService();
    const signAndSendSpy = jest
      .spyOn(service, 'signAndSendTransaction')
      .mockResolvedValue(signedTx);
    jest
      .spyOn(service, 'buildDecodedTx')
      .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);
    const gasAccountUiState: IGasAccountUiState = {
      selectedPayer: 'gasAccount',
      gasAccountQuote: {
        quoteId: 'quote-id',
        maxFee: '1',
        expiresAt: '1970-01-01T00:00:01.000Z',
      },
      idempotencyKey: 'gas-account:quote-id',
    };

    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [unsignedTx],
      signOnly: false,
      transferPayload: { isPrivateSend: true } as ITransferPayload,
      gasAccountUiState,
      gasAccountSubmitId: 'submit-id',
    });

    expect(signAndSendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        gasAccountUiState,
        gasAccountSubmitId: 'submit-id',
        isPrivateSend: true,
      }),
    );
  });

  test('still strips Gas Account state for multi-tx batches', async () => {
    const { service } = makeService();
    const signAndSendSpy = jest
      .spyOn(service, 'signAndSendTransaction')
      .mockResolvedValue(signedTx);
    jest
      .spyOn(service, 'buildDecodedTx')
      .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);

    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [unsignedTx, unsignedTx],
      signOnly: false,
      transferPayload: undefined,
      gasAccountUiState: {
        selectedPayer: 'gasAccount',
        gasAccountQuote: {
          quoteId: 'quote-id',
          maxFee: '1',
          expiresAt: '1970-01-01T00:00:01.000Z',
        },
      },
      gasAccountSubmitId: 'submit-id',
    });

    expect(signAndSendSpy).toHaveBeenCalledTimes(2);
    expect(signAndSendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        gasAccountUiState: undefined,
        gasAccountSubmitId: undefined,
      }),
    );
  });

  test('rejects an Infini before-broadcast action for a transaction batch', async () => {
    const { service, vault } = makeService();

    await expect(
      service.batchSignAndSendTransaction({
        accountId,
        networkId,
        unsignedTxs: [unsignedTx, unsignedTx],
        signOnly: false,
        transferPayload: undefined,
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('exactly one transaction');
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('rejects an Infini sign-only batch through the shared broadcast guard', async () => {
    const { service, vault, backgroundApi } = makeService();

    await expect(
      service.batchSignAndSendTransaction({
        accountId,
        networkId,
        unsignedTxs: [unsignedTx],
        signOnly: true,
        transferPayload: undefined,
        beforeBroadcastAction,
      }),
    ).rejects.toThrow('Prime Infini payment requires a real broadcast');
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });
});

describe('Infini Speed Up broadcast validation', () => {
  const encodedTx = {
    from: '0xaccount',
    to: '0xtoken',
    value: '0x0',
    data: '0xtransfer',
    nonce: 0,
  };

  function makeReplacement() {
    const fixture = makeService();
    fixture.backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue(
      {
        id: 'history-1',
        isLocalCreated: true,
        primeInfiniPayment: beforeBroadcastAction,
        decodedTx: {
          ...decodedTx,
          txid: '0xoriginal',
          nonce: 0,
          status: EDecodedTxStatus.Pending,
          encodedTx,
        },
      },
    );
    fixture.vault.signTransaction.mockResolvedValue({ ...signedTx, encodedTx });
    return fixture;
  }

  function speedUp(service: ServiceSend) {
    return service.signAndSendTransaction({
      accountId,
      networkId,
      unsignedTx: { ...unsignedTx, encodedTx, nonce: 0 },
      signOnly: false,
      replaceTxInfo: {
        replaceHistoryId: 'history-1',
        replaceType: EReplaceTxType.SpeedUp,
      },
    });
  }

  test.each([false, true])(
    'verifies a reserved-nonce Cancel is zero-to-self, afterSigning=%s',
    async (afterSigning) => {
      const { service, vault, backgroundApi } = makeReplacement();
      await backgroundApi.simpleDb.prime.blockInfiniReplacement({
        historyId: 'history-1',
        nonce: 0,
      });
      const cancelTx = {
        ...encodedTx,
        to: encodedTx.from,
        value: '0x0',
        data: '0x',
      };
      const invalidTx = { ...cancelTx, to: '0xinvoice', value: '0x1' };
      vault.signTransaction.mockResolvedValue({
        ...signedTx,
        encodedTx: afterSigning ? invalidTx : cancelTx,
      });
      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId,
          signOnly: false,
          unsignedTx: {
            ...unsignedTx,
            encodedTx: afterSigning ? cancelTx : invalidTx,
            nonce: 0,
          },
          replaceTxInfo: {
            replaceHistoryId: 'history-1',
            replaceType: EReplaceTxType.Cancel,
          },
        }),
      ).rejects.toThrow();
      expect(vault.signTransaction).toHaveBeenCalledTimes(afterSigning ? 1 : 0);
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test.each(['expired', 'failed', 'cancelled'])(
    'never broadcasts a replacement for a %s invoice',
    async (status) => {
      const { service, vault, backgroundApi } = makeReplacement();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: { ...latestPayment, status },
          purchaseStatusSnapshot,
        },
      );
      await expect(speedUp(service)).rejects.toThrow();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).toHaveBeenCalledWith({
        accountId,
        networkId,
        accountAddress: '0xaccount',
        txid: '0xoriginal',
      });
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
    },
  );

  test.each(['timeout', 'invalid', 'differentInvoice', 'differentAddress'])(
    'preserves local history for %s validation results',
    async (scenario) => {
      const { service, vault, backgroundApi } = makeReplacement();
      const api =
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
      if (scenario === 'timeout') {
        api.mockRejectedValue(new Error('Request timeout'));
      } else {
        api.mockResolvedValue({
          payment: {
            ...latestPayment,
            status: 'expired',
            ...(scenario === 'invalid' ? { amountDue: 'invalid' } : {}),
            ...(scenario === 'differentInvoice' ? { paymentId: 'other' } : {}),
            ...(scenario === 'differentAddress' ? { address: '0xother' } : {}),
          },
          purchaseStatusSnapshot,
        });
      }
      await expect(speedUp(service)).rejects.toThrow();
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).not.toHaveBeenCalled();
    },
  );

  test('still reports expiry if removing local history fails', async () => {
    const { service, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId.mockRejectedValue(
      new Error('Storage unavailable'),
    );
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: { ...latestPayment, status: 'expired' },
        purchaseStatusSnapshot,
      },
    );
    await expect(speedUp(service)).rejects.toMatchObject({
      autoToast: true,
      className: 'InfiniReplacementExpired',
      data: { paymentValidationFailure: 'quoteExpired' },
    });
  });

  test.each(['expired', 'failed'])(
    'blocks a second speed-up after deleting a %s invoice history',
    async (status) => {
      const { service, vault, backgroundApi } = makeReplacement();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: { ...latestPayment, status, amountConfirming: '1' },
          purchaseStatusSnapshot,
        },
      );
      backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId.mockImplementation(
        async () => {
          backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue(
            undefined,
          );
          return true;
        },
      );
      await expect(speedUp(service)).rejects.toThrow();
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).toHaveBeenCalledTimes(1);
      const retry = speedUp(service);
      await expect(retry).rejects.toBeInstanceOf(
        InfiniReplacementUnavailableError,
      );
      await expect(retry).rejects.toMatchObject({ autoToast: true });
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('allows an ordinary transfer speed-up with missing local history', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue(
      undefined,
    );
    await expect(speedUp(service)).resolves.toMatchObject({ txid: '0xtxid' });
    expect(
      backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer,
    ).toHaveBeenCalledWith({
      transferClaim: expect.objectContaining({
        accountId,
        networkId,
        accountAddress: '0xaccount',
      }),
    });
    expect(vault.buildDecodedTx).toHaveBeenCalledWith({
      unsignedTx: expect.objectContaining({ encodedTx }),
    });
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
  });

  test.each([
    'matched',
    'ambiguous',
    'decodeFailure',
    'lookupFailure',
    'fenceFailure',
    'unknownShape',
  ])('rejects missing history safely for %s', async (reason) => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue(
      undefined,
    );
    if (reason === 'matched')
      backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer.mockResolvedValue(
        { paymentCacheKey },
      );
    if (reason === 'ambiguous' || reason === 'lookupFailure')
      backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer.mockRejectedValue(
        new Error(reason),
      );
    if (reason === 'decodeFailure')
      vault.buildDecodedTx.mockRejectedValue(new Error(reason));
    if (reason === 'fenceFailure')
      backgroundApi.simpleDb.prime.isInfiniReplacementBlocked.mockRejectedValue(
        new Error(reason),
      );
    if (reason === 'unknownShape')
      vault.buildDecodedTx.mockResolvedValue({ ...decodedTx, actions: [] });
    await expect(speedUp(service)).rejects.toThrow();
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('retains original history if the durable block cannot be persisted', async () => {
    const { service, backgroundApi } = makeReplacement();
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: { ...latestPayment, status: 'expired' },
        purchaseStatusSnapshot,
      },
    );
    backgroundApi.simpleDb.prime.blockInfiniReplacement.mockRejectedValue(
      new Error('Storage failed'),
    );
    await expect(speedUp(service)).rejects.toMatchObject({
      className: 'InfiniReplacementExpired',
      data: { paymentValidationFailure: 'quoteExpired' },
    });
    expect(
      backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
    ).not.toHaveBeenCalled();
  });

  test.each(
    ['failed', 'cancelled', 'expired'].flatMap((status) =>
      [false, true].flatMap((withWarning) =>
        ['none', 'fence', 'history'].map((cleanupFailure) => ({
          status,
          withWarning,
          cleanupFailure,
        })),
      ),
    ),
  )(
    'shows terminal $status feedback with warning=$withWarning and cleanup=$cleanupFailure',
    async ({ status, withWarning, cleanupFailure }) => {
      const { service, vault, backgroundApi } = makeReplacement();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: {
            ...latestPayment,
            status,
            warningMessages: withWarning ? ['New warning'] : [],
          },
          purchaseStatusSnapshot,
        },
      );
      if (cleanupFailure === 'fence') {
        backgroundApi.simpleDb.prime.blockInfiniReplacement.mockRejectedValue(
          new Error('Fence write failed'),
        );
      }
      if (cleanupFailure === 'history') {
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId.mockRejectedValue(
          new Error('History write failed'),
        );
      }
      await expect(speedUp(service)).rejects.toMatchObject(
        status === 'expired'
          ? {
              autoToast: true,
              className: 'InfiniReplacementExpired',
              data: { paymentValidationFailure: 'quoteExpired' },
            }
          : {
              autoToast: true,
              key: ETranslations.prime_close_and_try_again__desc,
              name: 'InfiniReplacementUnavailable',
            },
      );
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      if (cleanupFailure === 'fence') {
        expect(
          backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
        ).not.toHaveBeenCalled();
      } else {
        expect(
          backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
        ).toHaveBeenCalledTimes(1);
      }
    },
  );

  test('hides terminal history without freeing its pending nonce', async () => {
    const { service, backgroundApi, vault } = makeReplacement();
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
      {
        payment: { ...latestPayment, status: 'expired' },
        purchaseStatusSnapshot,
      },
    );
    await expect(speedUp(service)).rejects.toThrow();
    expect(
      backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
    ).toHaveBeenCalledTimes(1);
    await expect(
      service.getNextNonce({
        accountId,
        networkId,
        accountAddress: '0xaccount',
      }),
    ).resolves.toBe(1);
    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx: { ...unsignedTx, encodedTx, nonce: 0 },
        signOnly: false,
      }),
    ).rejects.toMatchObject({ autoToast: true });
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    backgroundApi.serviceAccountProfile.fetchAccountDetails.mockResolvedValue({
      nonce: 1,
    });
    await expect(
      service.getNextNonce({
        accountId,
        networkId,
        accountAddress: '0xaccount',
      }),
    ).resolves.toBe(1);
  });

  test.each([
    { useDefaultRpc: true, afterSigning: false },
    { useDefaultRpc: true, afterSigning: true },
    { useDefaultRpc: false, afterSigning: false },
    { useDefaultRpc: false, afterSigning: true },
  ])(
    'preserves hidden nonce signing guards with useDefaultRpc=$useDefaultRpc, afterSigning=$afterSigning',
    async ({ useDefaultRpc, afterSigning }) => {
      const { service, vault, backgroundApi } = makeReplacement();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: { ...latestPayment, status: 'expired' },
          purchaseStatusSnapshot,
        },
      );
      await expect(speedUp(service)).rejects.toThrow();
      backgroundApi.serviceCustomRpc.getCustomRpcForNetwork.mockResolvedValue({
        rpc: 'https://custom.example',
        enabled: true,
      });
      await expect(
        service.getNextNonce({
          accountId,
          networkId,
          accountAddress: '0xaccount',
        }),
      ).resolves.toBe(1);
      expect(
        backgroundApi.simpleDb.prime.pruneInfiniConsumedNonces,
      ).not.toHaveBeenCalled();
      expect(vault.fetchAccountDetailsByRpc).not.toHaveBeenCalled();
      vault.signTransaction.mockClear();
      vault.signTransaction.mockResolvedValue({ ...signedTx, encodedTx });
      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId,
          useDefaultRpc,
          unsignedTx: {
            ...unsignedTx,
            encodedTx: { ...encodedTx, nonce: afterSigning ? 1 : 0 },
            nonce: afterSigning ? 1 : 0,
          },
          signOnly: false,
        }),
      ).rejects.toMatchObject({ autoToast: true });
      expect(vault.signTransaction).toHaveBeenCalledTimes(afterSigning ? 1 : 0);
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      await expect(
        backgroundApi.simpleDb.prime.getInfiniReservedNonces(),
      ).resolves.toEqual([0]);
      await expect(
        backgroundApi.simpleDb.prime.isInfiniReplacementBlocked({
          historyId: 'history-1',
        }),
      ).resolves.toBe(true);
    },
  );

  test('blocks an ordinary transfer explicitly reusing a hidden payment nonce', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.simpleDb.prime.getInfiniReservedNonces.mockResolvedValue([0]);
    await expect(
      service.signAndSendTransaction({
        accountId,
        networkId,
        unsignedTx: { ...unsignedTx, encodedTx, nonce: 0 },
        signOnly: false,
      }),
    ).rejects.toMatchObject({ autoToast: true });
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test.each(['status', 'deadline'])(
    'rejects pre-sign expiry from %s through the shared error toast',
    async (source) => {
      const { service, vault, backgroundApi } = makeReplacement();
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockResolvedValue(
        {
          payment: {
            ...latestPayment,
            ...(source === 'status'
              ? { status: 'expired' }
              : { expiresAt: Date.now() - 1 }),
          },
          purchaseStatusSnapshot,
        },
      );
      const attempt = speedUp(service);
      await expect(attempt).rejects.toBeInstanceOf(InvoiceExpiredError);
      await expect(attempt).rejects.toMatchObject({
        key: ETranslations.send_the_invoice_has_expired,
        autoToast: true,
        className: 'InfiniReplacementExpired',
        data: { paymentValidationFailure: 'quoteExpired' },
      });
      expect(
        backgroundApi.servicePassword.promptPasswordVerifyByAccount,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceHardwareUI.withHardwareProcessing,
      ).not.toHaveBeenCalled();
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.blockInfiniReplacement,
      ).toHaveBeenCalledTimes(1);
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).toHaveBeenCalledTimes(1);
    },
  );

  test.each(['status', 'deadline'])(
    'rechecks expiry from %s after signing and cleans up only once',
    async (source) => {
      const { service, vault, backgroundApi } = makeReplacement();
      const api =
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
      vault.signTransaction.mockImplementation(async () => {
        api.mockResolvedValue({
          payment: {
            ...latestPayment,
            ...(source === 'status'
              ? { status: 'expired' }
              : { expiresAt: Date.now() - 1 }),
          },
          purchaseStatusSnapshot,
        });
        return { ...signedTx, encodedTx };
      });
      const attempt = speedUp(service);
      await expect(attempt).rejects.toBeInstanceOf(InvoiceExpiredError);
      await expect(attempt).rejects.toMatchObject({
        autoToast: true,
        className: 'InfiniReplacementExpired',
        data: { paymentValidationFailure: 'quoteExpired' },
      });
      expect(api).toHaveBeenCalledTimes(2);
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.blockInfiniReplacement,
      ).toHaveBeenCalledTimes(1);
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).toHaveBeenCalledTimes(1);
    },
  );

  test('rejects an existing replacement fence before requesting a snapshot or signing', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    await backgroundApi.simpleDb.prime.blockInfiniReplacement({
      historyId: 'history-1',
      nonce: 0,
    });
    await expect(speedUp(service)).rejects.toMatchObject({ autoToast: true });
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    expect(
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
    ).not.toHaveBeenCalled();
    expect(
      backgroundApi.servicePassword.promptPasswordVerifyByAccount,
    ).not.toHaveBeenCalled();
    expect(
      backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
    ).not.toHaveBeenCalled();
  });

  test.each(['request', 'decode', 'amount', 'address', 'paymentId'])(
    'fails safely on preflight %s failure without signing or state writes',
    async (failure) => {
      const { service, vault, backgroundApi } = makeReplacement();
      const api =
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
      if (failure === 'request') {
        api.mockRejectedValue(new Error('Request timeout'));
      } else if (failure === 'decode') {
        vault.buildDecodedTx.mockRejectedValue(new Error('Decode failed'));
      } else {
        api.mockResolvedValue({
          payment: {
            ...latestPayment,
            ...(failure === 'amount' ? { amountDue: '10' } : {}),
            ...(failure === 'address' ? { address: '0xother' } : {}),
            ...(failure === 'paymentId' ? { paymentId: 'other' } : {}),
          },
          purchaseStatusSnapshot,
        });
      }
      await expect(speedUp(service)).rejects.toThrow();
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.servicePassword.promptPasswordVerifyByAccount,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.blockInfiniReplacement,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).not.toHaveBeenCalled();
    },
  );

  test('does not admit a payment when the user cancels signing after preflight', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    const error = new OneKeyLocalError('Signing cancelled');
    vault.signTransaction.mockRejectedValue(error);
    await expect(speedUp(service)).rejects.toBe(error);
    expect(
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
    ).toHaveBeenCalledTimes(1);
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
    expect(
      backgroundApi.simpleDb.prime.blockInfiniReplacement,
    ).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test.each(['request', 'amount', 'admission'])(
    'retains the post-sign %s failure boundary after a valid preflight',
    async (failure) => {
      const { service, vault, backgroundApi } = makeReplacement();
      vault.signTransaction.mockImplementation(async () => {
        const api =
          backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
        if (failure === 'request') {
          api.mockRejectedValue(new Error('Request timeout'));
        } else if (failure === 'amount') {
          api.mockResolvedValue({
            payment: { ...latestPayment, amountDue: '10' },
            purchaseStatusSnapshot,
          });
        } else {
          backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockRejectedValue(
            new OneKeyLocalError('Payment session changed during signing'),
          );
        }
        return { ...signedTx, encodedTx };
      });
      await expect(speedUp(service)).rejects.toThrow();
      expect(vault.signTransaction).toHaveBeenCalledTimes(1);
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.blockInfiniReplacement,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).toHaveBeenCalledTimes(failure === 'admission' ? 1 : 0);
    },
  );

  test('rechecks the payment user after the asynchronous preflight', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot.mockImplementation(
      async () => {
        backgroundApi.servicePrime.getLocalUserInfo.mockResolvedValue({
          isLoggedIn: true,
          onekeyUserId: 'other',
        });
        return { payment: latestPayment, purchaseStatusSnapshot };
      },
    );
    await expect(speedUp(service)).rejects.toThrow('user changed');
    expect(vault.signTransaction).not.toHaveBeenCalled();
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).not.toHaveBeenCalled();
  });

  test('validates an active invoice using replacement admission and preserves its history binding', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    const api =
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot;
    const markSession =
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted;
    vault.signTransaction.mockImplementation(async () => {
      expect(api).toHaveBeenCalledTimes(1);
      expect(markSession).not.toHaveBeenCalled();
      return { ...signedTx, encodedTx };
    });
    await expect(speedUp(service)).resolves.toMatchObject({
      txid: '0xtxid',
      primeInfiniPayment: beforeBroadcastAction,
    });
    expect(
      backgroundApi.serviceHistory.clearLocalHistoryPendingTxByTxId,
    ).not.toHaveBeenCalled();
    expect(
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: paymentCacheKey.paymentId }),
    );
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledWith(expect.objectContaining({ mode: 'speedUp' }));
    expect(api).toHaveBeenCalledTimes(2);
    expect(markSession).toHaveBeenCalledTimes(1);
    expect(vault.signTransaction).toHaveBeenCalledTimes(1);
    expect(vault.broadcastTransaction).toHaveBeenCalledTimes(1);
    expect(
      backgroundApi.simpleDb.prime.blockInfiniReplacement,
    ).not.toHaveBeenCalled();
  });

  test('threads the replacement through batch send and persists the invoice on the new history', async () => {
    const { service, backgroundApi } = makeReplacement();
    jest
      .spyOn(service, 'precheckReplaceTxNonceConsumed')
      .mockResolvedValue({ consumed: false });
    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [{ ...unsignedTx, encodedTx, nonce: 0 }],
      transferPayload: undefined,
      replaceTxInfo: {
        replaceHistoryId: 'history-1',
        replaceType: EReplaceTxType.SpeedUp,
      },
    });
    expect(
      backgroundApi.serviceHistory.saveSendConfirmHistoryTxs,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        primeInfiniPayment: beforeBroadcastAction,
        replaceTxInfo: {
          replaceHistoryId: 'history-1',
          replaceType: EReplaceTxType.SpeedUp,
        },
      }),
    );
    expect(
      backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
    ).toHaveBeenCalledWith(expect.objectContaining({ mode: 'speedUp' }));
  });

  test('persists the invoice binding after the first payment', async () => {
    const { service, backgroundApi } = makeService();
    await service.batchSignAndSendTransaction({
      accountId,
      networkId,
      unsignedTxs: [unsignedTx],
      beforeBroadcastAction,
      transferPayload: undefined,
    });
    expect(
      backgroundApi.serviceHistory.saveSendConfirmHistoryTxs,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ primeInfiniPayment: beforeBroadcastAction }),
    );
  });

  test.each([
    { field: 'nonce', change: { nonce: 1 } },
    { field: 'recipient', change: { to: '0xother' } },
    { field: 'value', change: { value: '0x1' } },
    { field: 'calldata', change: { data: '0xother' } },
    { field: 'sender', change: { from: '0xother' } },
  ])(
    'rejects a signed replacement with different $field',
    async ({ change }) => {
      const { service, vault } = makeReplacement();
      vault.signTransaction.mockResolvedValue({
        ...signedTx,
        encodedTx: { ...encodedTx, ...change },
      });
      await expect(speedUp(service)).rejects.toThrow(
        'must preserve the original transfer and nonce',
      );
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );

  test('allows fee changes without changing the transfer', async () => {
    const { service, vault } = makeReplacement();
    vault.signTransaction.mockResolvedValue({
      ...signedTx,
      encodedTx: { ...encodedTx, gasPrice: '0x100' },
    });
    await expect(speedUp(service)).resolves.toMatchObject({ txid: '0xtxid' });
  });

  test('does not broadcast after the payment user changes', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.servicePrime.getLocalUserInfo.mockResolvedValue({
      isLoggedIn: true,
      onekeyUserId: 'user-2',
    });
    await expect(speedUp(service)).rejects.toThrow('user changed');
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('checks expiry again after replacement admission', async () => {
    const { service, vault, backgroundApi } = makeReplacement();
    backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted.mockResolvedValue(
      { payment: { expiresAt: Date.now() - 1 } },
    );
    const attempt = speedUp(service);
    await expect(attempt).rejects.toBeInstanceOf(InvoiceExpiredError);
    await expect(attempt).rejects.toMatchObject({
      className: 'InfiniReplacementExpired',
      autoToast: true,
      data: { paymentValidationFailure: 'quoteExpired' },
    });
    expect(vault.broadcastTransaction).not.toHaveBeenCalled();
  });

  test('recovers an old history binding from the original transfer', async () => {
    const { service, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
      id: 'history-1',
      decodedTx: {
        ...decodedTx,
        nonce: 0,
        encodedTx,
        status: EDecodedTxStatus.Pending,
      },
    });
    backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer.mockResolvedValue(
      { paymentCacheKey },
    );
    await expect(speedUp(service)).resolves.toMatchObject({
      primeInfiniPayment: beforeBroadcastAction,
    });
    expect(
      backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        transferClaim: expect.objectContaining({
          accountId,
          networkId,
          toAddress: latestPayment.address,
          amount: latestPayment.amountDue,
        }),
      }),
    );
  });

  test('uses the encrypted original transfer when the displayed payload differs', async () => {
    const { service, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
      id: 'history-1',
      primeInfiniPayment: beforeBroadcastAction,
      decodedTx: {
        ...decodedTx,
        nonce: 0,
        encodedTx: { ...encodedTx, data: '0xtruncated' },
        encodedTxEncrypted: 'encrypted-fixture',
        status: EDecodedTxStatus.Pending,
      },
    });
    backgroundApi.servicePassword.decryptByInstanceId.mockResolvedValue(
      JSON.stringify(encodedTx),
    );
    await expect(speedUp(service)).resolves.toMatchObject({ txid: '0xtxid' });
  });

  test.each([EReplaceTxType.Cancel, EReplaceTxType.SpeedUp])(
    'keeps cancellation replacement outside invoice validation: %s',
    async (replaceType) => {
      const { service, backgroundApi } = makeReplacement();
      backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
        replacedType: EReplaceTxType.Cancel,
        primeInfiniPayment: beforeBroadcastAction,
      });
      await expect(
        service.signAndSendTransaction({
          accountId,
          networkId,
          unsignedTx,
          signOnly: false,
          replaceTxInfo: { replaceHistoryId: 'history-1', replaceType },
        }),
      ).resolves.toMatchObject({ txid: '0xtxid' });
      expect(
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
      ).not.toHaveBeenCalled();
    },
  );

  test('leaves ordinary speed-ups without a matching invoice unchanged', async () => {
    const { service, backgroundApi } = makeReplacement();
    backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
      id: 'history-1',
      decodedTx,
    });
    await expect(speedUp(service)).resolves.toMatchObject({ txid: '0xtxid' });
    expect(
      backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
    ).not.toHaveBeenCalled();
  });

  test.each([
    { replaceType: EReplaceTxType.SpeedUp, signOnly: false },
    { replaceType: EReplaceTxType.Cancel, signOnly: false },
    { replaceType: EReplaceTxType.SpeedUp, signOnly: true },
    { replaceType: EReplaceTxType.Cancel, signOnly: true },
  ])(
    'allows an ordinary $replaceType batch with signOnly=$signOnly',
    async ({ replaceType, signOnly }) => {
      const { service, vault, backgroundApi } = makeService();
      backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
        id: 'history-1',
        decodedTx,
      });

      await service.batchSignAndSendTransaction({
        accountId,
        networkId,
        unsignedTxs: [unsignedTx, unsignedTx],
        signOnly,
        transferPayload: undefined,
        replaceTxInfo: { replaceHistoryId: 'history-1', replaceType },
      });

      expect(vault.signTransaction).toHaveBeenCalledTimes(2);
      expect(vault.broadcastTransaction).toHaveBeenCalledTimes(
        signOnly ? 0 : 2,
      );
      expect(
        backgroundApi.serviceHistory.saveSendConfirmHistoryTxs,
      ).toHaveBeenCalledTimes(signOnly ? 0 : 2);
      expect(
        backgroundApi.servicePrime.apiGetInfiniPaymentPreBroadcastSnapshot,
      ).not.toHaveBeenCalled();
      expect(
        backgroundApi.simpleDb.prime.markInfiniPendingPaymentSessionSendStarted,
      ).not.toHaveBeenCalled();
    },
  );

  test.each(['history', 'session'])(
    'rejects an Infini replacement batch bound through %s before signing',
    async (bindingSource) => {
      const { service, vault, backgroundApi } = makeReplacement();
      if (bindingSource === 'session') {
        backgroundApi.serviceHistory.getLocalHistoryTxById.mockResolvedValue({
          id: 'history-1',
          decodedTx: {
            ...decodedTx,
            nonce: 0,
            encodedTx,
            status: EDecodedTxStatus.Pending,
          },
        });
        backgroundApi.simpleDb.prime.findInfiniPaymentForTransfer.mockResolvedValue(
          { paymentCacheKey },
        );
      }

      await expect(
        service.batchSignAndSendTransaction({
          accountId,
          networkId,
          unsignedTxs: [
            { ...unsignedTx, encodedTx, nonce: 0 },
            { ...unsignedTx, encodedTx, nonce: 0 },
          ],
          transferPayload: undefined,
          replaceTxInfo: {
            replaceHistoryId: 'history-1',
            replaceType: EReplaceTxType.SpeedUp,
          },
        }),
      ).rejects.toThrow('exactly one transaction');
      expect(vault.signTransaction).not.toHaveBeenCalled();
      expect(vault.broadcastTransaction).not.toHaveBeenCalled();
    },
  );
});
