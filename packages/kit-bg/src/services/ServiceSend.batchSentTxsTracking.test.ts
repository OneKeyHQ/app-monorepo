/*
yarn test packages/kit-bg/src/services/ServiceSend.batchSentTxsTracking.test.ts

Covers how batchSignAndSendTransaction avoids broadcasting a tx twice when a
confirm screen retries. Params are JSON round-tripped before every call, the
way the extension bridge and the native background thread deliver them.
*/
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { ISendSelectedFeeInfo } from '@onekeyhq/shared/types/fee';
import type { IDecodedTx, ISendTxBaseParams } from '@onekeyhq/shared/types/tx';

import { vaultFactory } from '../vaults/factory';

import ServiceSend from './ServiceSend';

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

const accountId = 'hd-1--0';
const networkId = 'evm--1';

function makeUnsignedTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    encodedTx: { to: `0x${uuid}` },
    transfersInfo: [{ from: '0xfrom', to: `0x${uuid}`, amount: '1' }],
  } as unknown as IUnsignedTxPro;
}

function makeApproveTx(uuid: string): IUnsignedTxPro {
  return { uuid, encodedTx: { to: '0xtoken' } } as unknown as IUnsignedTxPro;
}

function makeSignedTx(unsignedTx: IUnsignedTxPro): ISignedTxPro {
  return {
    encodedTx: unsignedTx.encodedTx,
    rawTx: `raw-${unsignedTx.uuid ?? ''}`,
    txid: `txid-${unsignedTx.uuid ?? ''}`,
  };
}

function makeFeeInfo(totalNative: string): ISendSelectedFeeInfo {
  return { totalNative } as unknown as ISendSelectedFeeInfo;
}

function makeService() {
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
      getDevSetting: jest.fn().mockResolvedValue({ enabled: false }),
    },
    serviceDeFi: {
      trackSubmittedDeFiTransaction: jest.fn(),
    },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  const service = new Ctor({ backgroundApi });
  const signAndSend = jest
    .spyOn(service, 'signAndSendTransaction')
    .mockImplementation(async ({ unsignedTx }) => makeSignedTx(unsignedTx));
  const signOnly = jest
    .spyOn(service, 'signTransaction')
    .mockImplementation(async ({ unsignedTx }) => makeSignedTx(unsignedTx));
  const buildDecodedTx = jest
    .spyOn(service, 'buildDecodedTx')
    .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);
  return { service, backgroundApi, signAndSend, signOnly, buildDecodedTx };
}

function sendFromUi(service: ServiceSend, params: IBatchParams) {
  return service.batchSignAndSendTransaction(
    JSON.parse(JSON.stringify(params)) as IBatchParams,
  );
}

function sentUuids(spy: jest.SpyInstance) {
  return spy.mock.calls.map(
    ([params]) => (params as { unsignedTx: IUnsignedTxPro }).unsignedTx.uuid,
  );
}

describe('ServiceSend.batchSignAndSendTransaction sentTxsTrackingId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('tracks each broadcast DeFi action even when a later batch item fails', async () => {
    const { service, backgroundApi, signAndSend } = makeService();
    signAndSend
      .mockImplementationOnce(async ({ unsignedTx }) =>
        makeSignedTx(unsignedTx),
      )
      .mockRejectedValueOnce(new Error('device disconnected'));
    const first = {
      ...makeUnsignedTx('tx-1'),
      payload: { defiActionInfo: {} },
    } as unknown as IUnsignedTxPro;
    const second = {
      ...makeUnsignedTx('tx-2'),
      payload: { defiActionInfo: {} },
    } as unknown as IUnsignedTxPro;
    await expect(
      sendFromUi(service, {
        accountId,
        networkId,
        unsignedTxs: [first, second],
        signOnly: false,
        transferPayload: undefined,
      }),
    ).rejects.toThrow('device disconnected');
    expect(
      backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(
      backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction,
    ).toHaveBeenCalledWith({
      accountId,
      networkId,
      txid: 'txid-tx-1',
    });
  });

  test('does not track a sign-only DeFi action', async () => {
    const { service, backgroundApi } = makeService();
    const unsignedTx = {
      ...makeUnsignedTx('tx-1'),
      payload: { defiActionInfo: {} },
    } as unknown as IUnsignedTxPro;
    await sendFromUi(service, {
      accountId,
      networkId,
      unsignedTxs: [unsignedTx],
      signOnly: true,
      transferPayload: undefined,
    });
    expect(
      backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction,
    ).not.toHaveBeenCalled();
  });

  test('starts settlement tracking after local pending history has been saved', async () => {
    const { service, backgroundApi } = makeService();
    let finishSave: (() => void) | undefined;
    let notifySaveStarted: (() => void) | undefined;
    const saveStarted = new Promise<void>((resolve) => {
      notifySaveStarted = resolve;
    });
    backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
          notifySaveStarted?.();
        }),
    );
    const unsignedTx = {
      ...makeUnsignedTx('tx-1'),
      payload: { defiActionInfo: {} },
    } as unknown as IUnsignedTxPro;
    const send = sendFromUi(service, {
      accountId,
      networkId,
      unsignedTxs: [unsignedTx],
      signOnly: false,
      transferPayload: undefined,
    });
    await saveStarted;
    expect(
      backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction,
    ).not.toHaveBeenCalled();
    finishSave?.();
    await send;
    expect(
      backgroundApi.serviceDeFi.trackSubmittedDeFiTransaction,
    ).toHaveBeenCalledTimes(1);
  });

  test('retry skips txs broadcast by an earlier attempt', async () => {
    const { service, signAndSend } = makeService();
    signAndSend
      .mockImplementationOnce(async ({ unsignedTx }) =>
        makeSignedTx(unsignedTx),
      )
      .mockRejectedValueOnce(new Error('device disconnected'));
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeUnsignedTx('tx-1'), makeUnsignedTx('tx-2')],
      signOnly: false,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    await expect(sendFromUi(service, params)).rejects.toThrow(
      'device disconnected',
    );
    const result = await sendFromUi(service, params);

    expect(sentUuids(signAndSend)).toEqual(['tx-1', 'tx-2', 'tx-2']);
    expect(result.map((item) => item.signedTx.txid)).toEqual([
      'txid-tx-1',
      'txid-tx-2',
    ]);
  });

  test('retry with sent txs pruned still refreshes the first remaining tx', async () => {
    const { service, signAndSend } = makeService();
    const vault = (await (vaultFactory.getVault as unknown as jest.Mock)()) as {
      refreshUnsignedTxBeforeBatchSign: jest.Mock;
    };
    signAndSend
      .mockImplementationOnce(async ({ unsignedTx }) =>
        makeSignedTx(unsignedTx),
      )
      .mockRejectedValueOnce(new Error('device disconnected'));
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeUnsignedTx('tx-1'), makeUnsignedTx('tx-2')],
      signOnly: false,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    await expect(sendFromUi(service, params)).rejects.toThrow(
      'device disconnected',
    );
    vault.refreshUnsignedTxBeforeBatchSign.mockClear();
    // The page drops the recorded tx-1, so tx-2 is now the only tx
    await sendFromUi(service, {
      ...params,
      unsignedTxs: [makeUnsignedTx('tx-2')],
    });

    expect(vault.refreshUnsignedTxBeforeBatchSign).toHaveBeenCalledTimes(1);
    expect(sentUuids(signAndSend)).toEqual(['tx-1', 'tx-2', 'tx-2']);
  });

  test('retry after a lost response replays results without sending', async () => {
    const { service, backgroundApi, signAndSend } = makeService();
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeApproveTx('approve-1'), makeUnsignedTx('tx-1')],
      signOnly: false,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    const firstResult = await sendFromUi(service, params);
    const retryResult = await sendFromUi(service, params);

    expect(sentUuids(signAndSend)).toEqual(['approve-1', 'tx-1']);
    expect(
      backgroundApi.serviceHistory.saveSendConfirmHistoryTxs,
    ).toHaveBeenCalledTimes(2);
    // The approve tx stays out of multi-tx results on replay as well.
    expect(retryResult.map((item) => item.signedTx.txid)).toEqual([
      'txid-tx-1',
    ]);
    expect(retryResult).toEqual(firstResult);
  });

  test('retry finishes post-broadcast steps without broadcasting again', async () => {
    const { service, backgroundApi, signAndSend, buildDecodedTx } =
      makeService();
    const { saveSendConfirmHistoryTxs } = backgroundApi.serviceHistory;
    saveSendConfirmHistoryTxs.mockRejectedValueOnce(
      new Error('history write failed'),
    );
    const broadcastFeeInfo = makeFeeInfo('0.1');
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeUnsignedTx('tx-1')],
      feeInfos: [broadcastFeeInfo],
      signOnly: false,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    await expect(sendFromUi(service, params)).rejects.toThrow(
      'history write failed',
    );
    const result = await sendFromUi(service, {
      ...params,
      feeInfos: [makeFeeInfo('0.2')],
    });

    expect(signAndSend).toHaveBeenCalledTimes(1);
    // Decoding uses the fee that was broadcast, not the retry's new estimate.
    expect(buildDecodedTx).toHaveBeenLastCalledWith(
      expect.objectContaining({ feeInfo: broadcastFeeInfo }),
    );
    expect(saveSendConfirmHistoryTxs).toHaveBeenCalledTimes(2);
    expect(saveSendConfirmHistoryTxs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          signedTx: expect.objectContaining({ txid: 'txid-tx-1' }),
        }),
      }),
    );
    expect(result.map((item) => item.signedTx.txid)).toEqual(['txid-tx-1']);

    await expect(sendFromUi(service, params)).resolves.toEqual(result);
    expect(signAndSend).toHaveBeenCalledTimes(1);
    expect(saveSendConfirmHistoryTxs).toHaveBeenCalledTimes(2);
  });

  test('bulk send rebuild starts above the nonce of a broadcast-but-unrecorded tx', async () => {
    const { service, backgroundApi } = makeService();
    backgroundApi.serviceHistory.saveSendConfirmHistoryTxs.mockRejectedValueOnce(
      new Error('history write failed'),
    );
    await expect(
      sendFromUi(service, {
        accountId,
        networkId,
        unsignedTxs: [{ ...makeUnsignedTx('tx-1'), nonce: 6 }],
        signOnly: false,
        transferPayload: undefined,
        sentTxsTrackingId: 'screen-1',
      }),
    ).rejects.toThrow('history write failed');

    Object.assign(backgroundApi, {
      serviceAccount: {
        getAccount: jest.fn().mockResolvedValue({ address: '0xfrom' }),
      },
    });
    jest.spyOn(service, 'getBulkSendMaxTransfersPerTx').mockResolvedValue(200);
    // The pending tx is neither on chain nor in history yet
    jest.spyOn(service, 'getNextNonce').mockResolvedValue(6);
    const prepare = jest
      .spyOn(service, 'prepareSendConfirmUnsignedTx')
      .mockImplementation(
        async ({ prevNonce }) =>
          ({ nonce: (prevNonce ?? -1) + 1 }) as IUnsignedTxPro,
      );

    const txs = await service.prepareBulkSendTransferTxs({
      accountId,
      networkId,
      transfersInfo: makeUnsignedTx('tx-2').transfersInfo ?? [],
      sentTxsTrackingId: 'screen-1',
    });

    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({ prevNonce: 6 }),
    );
    expect(txs.map((tx) => tx.nonce)).toEqual([7]);
  });

  test('bulk send rebuild starts above the nonce of a kept tx whose outcome is unknown', async () => {
    const { service, backgroundApi } = makeService();
    Object.assign(backgroundApi, {
      serviceAccount: {
        getAccount: jest.fn().mockResolvedValue({ address: '0xfrom' }),
      },
    });
    jest.spyOn(service, 'getBulkSendMaxTransfersPerTx').mockResolvedValue(200);
    // The kept tx (nonce 7) may sit in a mempool no lookup of ours sees: the
    // chain still reports 7 as the next nonce and local history has nothing
    jest.spyOn(service, 'getNextNonce').mockResolvedValue(7);
    const prepare = jest
      .spyOn(service, 'prepareSendConfirmUnsignedTx')
      .mockImplementation(
        async ({ prevNonce }) =>
          ({ nonce: (prevNonce ?? -1) + 1 }) as IUnsignedTxPro,
      );

    const txs = await service.prepareBulkSendTransferTxs({
      accountId,
      networkId,
      transfersInfo: makeUnsignedTx('tx-2').transfersInfo ?? [],
      sentTxsTrackingId: 'screen-1',
      keptTxNonce: 7,
    });

    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({ prevNonce: 7 }),
    );
    expect(txs.map((tx) => tx.nonce)).toEqual([8]);
  });

  test('bulk send transfer is built again as the same tx of the list', async () => {
    const { service } = makeService();
    const unsignedTx = makeUnsignedTx('tx-2');
    const buildEncodedTx = jest.fn().mockResolvedValue({ txID: 'fresh' });
    (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue({
      buildEncodedTx,
    });

    const rebuilt = await service.rebuildBulkSendTransferTx({
      accountId,
      networkId,
      unsignedTx,
    });

    expect(buildEncodedTx).toHaveBeenCalledWith({
      transfersInfo: unsignedTx.transfersInfo,
    });
    // The uuid is what finds an earlier broadcast of this tx
    expect(rebuilt).toEqual({ ...unsignedTx, encodedTx: { txID: 'fresh' } });
    expect(rebuilt.uuid).toBe(unsignedTx.uuid);
  });

  test('bulk send approval is not built again', async () => {
    const { service } = makeService();
    const approveTx = {
      ...makeUnsignedTx('approve-1'),
      transfersInfo: undefined,
    };
    const getVault = vaultFactory.getVault as unknown as jest.Mock;
    getVault.mockClear();

    await expect(
      service.rebuildBulkSendTransferTx({
        accountId,
        networkId,
        unsignedTx: approveTx,
      }),
    ).resolves.toBe(approveTx);
    expect(getVault).not.toHaveBeenCalled();
  });

  test('an expiring tx is refreshed by the vault of its own account and network', async () => {
    const { service } = makeService();
    const unsignedTx = makeApproveTx('revoke-1');
    const refreshed = { ...unsignedTx, encodedTx: { txID: 'fresh' } };
    const refreshExpiringUnsignedTx = jest.fn().mockResolvedValue(refreshed);
    const getVault = vaultFactory.getVault as unknown as jest.Mock;
    getVault.mockClear();
    getVault.mockResolvedValue({ refreshExpiringUnsignedTx });

    await expect(
      service.refreshExpiringUnsignedTx({
        accountId: 'hd-1--tron',
        networkId: 'tron--0x2b6653dc',
        unsignedTx,
      }),
    ).resolves.toBe(refreshed);
    expect(getVault).toHaveBeenCalledWith({
      accountId: 'hd-1--tron',
      networkId: 'tron--0x2b6653dc',
    });
    expect(refreshExpiringUnsignedTx).toHaveBeenCalledWith({ unsignedTx });
  });

  test('tracking is scoped to its id and opt-in', async () => {
    const { service, signAndSend } = makeService();
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeUnsignedTx('tx-1')],
      signOnly: false,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    await sendFromUi(service, params);
    await sendFromUi(service, { ...params, sentTxsTrackingId: 'screen-2' });
    await sendFromUi(service, { ...params, sentTxsTrackingId: undefined });

    expect(sentUuids(signAndSend)).toEqual(['tx-1', 'tx-1', 'tx-1']);
  });

  test('sign-only txs are not tracked', async () => {
    const { service, signAndSend, signOnly } = makeService();
    const params: IBatchParams = {
      accountId,
      networkId,
      unsignedTxs: [makeUnsignedTx('tx-1')],
      signOnly: true,
      transferPayload: undefined,
      sentTxsTrackingId: 'screen-1',
    };

    await sendFromUi(service, params);
    await sendFromUi(service, params);

    expect(sentUuids(signOnly)).toEqual(['tx-1', 'tx-1']);
    expect(signAndSend).not.toHaveBeenCalled();
  });
});
