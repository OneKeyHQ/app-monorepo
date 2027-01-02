import axios from 'axios';
import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { SimpleDbEntityEarnOrders } from '../dbs/simple/entity/SimpleDbEntityEarnOrders';
import { createTableStore } from '../dbs/simple/tableStore/createTableStore';

import ServiceStaking from './ServiceStaking';

import type { IKnownTableStoreName } from '../dbs/simple/tableStore/types';

let testOrderTableSeq = 0;

function createIsolatedOrdersEntity() {
  testOrderTableSeq += 1;
  const store = createTableStore<{
    orderId: string;
    networkId: string;
    txId: string;
    isTxMapped: number;
    status: string;
    updatedAt: number;
    createdAt: number;
    recordAttemptId?: string;
    payloadJson: string;
  }>({
    tableName:
      `service_staking_earn_orders_${testOrderTableSeq}` as IKnownTableStoreName,
    primaryKey: 'orderId',
    columns: {
      orderId: 'TEXT',
      networkId: 'TEXT',
      txId: 'TEXT',
      isTxMapped: 'INTEGER',
      status: 'TEXT',
      updatedAt: 'INTEGER',
      createdAt: 'INTEGER',
      recordAttemptId: 'TEXT',
      payloadJson: 'TEXT',
    },
    indexes: ['txId', 'status', 'updatedAt', 'recordAttemptId'],
    defaultOrderBy: { column: 'updatedAt', direction: 'desc' },
  });
  const entity = new SimpleDbEntityEarnOrders({
    store,
    legacyStorage: createMemoryStorage(null),
  });
  return { entity, store };
}

const mockAddOrder = jest.fn<
  Promise<boolean | undefined>,
  [
    unknown,
    {
      preserveExistingTx: boolean;
      recordAttemptId?: string;
      retryLocalFailure?: boolean;
    }?,
  ]
>();
jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {
    earnOrders: {
      addOrder: (
        order: unknown,
        options?: {
          preserveExistingTx: boolean;
          recordAttemptId?: string;
          retryLocalFailure?: boolean;
        },
      ) => (options ? mockAddOrder(order, options) : mockAddOrder(order)),
    },
  },
}));

describe('Earn order registration', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  const order = {
    orderId: 'order-1',
    networkId: 'evm--1',
    txId: 'tx-1',
    status: EDecodedTxStatus.Pending,
  };

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  beforeEach(() => {
    mockAddOrder.mockReset();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([true, undefined])(
    'synchronizes when registration is current or storage is unavailable: %s',
    async (result) => {
      mockAddOrder.mockResolvedValue(result);
      const service = new ServiceStaking({ backgroundApi: {} });
      const sync = jest
        .spyOn(service, 'updateEarnOrderStatusToServer')
        .mockResolvedValue(undefined);
      await expect(service.addEarnOrder(order)).resolves.toEqual({
        localStatus: result === undefined ? 'unavailable' : 'saved',
        remoteStatus: 'synced',
      });
      expect(sync).toHaveBeenCalledWith({ order });
    },
  );

  it('does not synchronize an order transaction already replaced locally', async () => {
    mockAddOrder.mockResolvedValue(false);
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    await expect(service.addEarnOrder(order)).resolves.toEqual({
      localStatus: 'superseded',
      remoteStatus: 'skipped',
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it('does not send a late fact that conflicts with an existing order transaction', async () => {
    mockAddOrder.mockResolvedValue(false);
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    await expect(
      service.addEarnOrder(order, {
        remoteSync: 'once',
        preserveExistingTx: true,
      }),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    expect(mockAddOrder).toHaveBeenCalledWith(order, {
      preserveExistingTx: true,
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it('does not synchronize after a persistence write fails', async () => {
    mockAddOrder.mockRejectedValue(new Error('storage failed'));
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    await expect(service.addEarnOrder(order)).rejects.toThrow('storage failed');
    expect(sync).not.toHaveBeenCalled();
  });

  it('reports server synchronization failure without changing legacy throwing behavior', async () => {
    mockAddOrder.mockResolvedValue(true);
    const service = new ServiceStaking({ backgroundApi: {} });
    jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockRejectedValue(new Error('server unavailable'));
    await expect(service.addEarnOrder(order)).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
  });

  it.each(['failed', 'unavailable'] as const)(
    'reports local %s before making a task order request',
    async (status) => {
      if (status === 'failed')
        mockAddOrder.mockRejectedValue(new Error('storage failed'));
      else mockAddOrder.mockResolvedValue(undefined);
      const service = new ServiceStaking({ backgroundApi: {} });
      const sync = jest
        .spyOn(service, 'updateEarnOrderStatusToServer')
        .mockResolvedValue(undefined);
      await expect(
        service.addEarnOrder(order, { remoteSync: 'once' }),
      ).resolves.toEqual({
        localStatus: status,
        remoteStatus: 'notAttempted',
      });
      expect(sync).not.toHaveBeenCalled();
    },
  );

  it('makes only one server request when a task order request fails', async () => {
    mockAddOrder.mockResolvedValue(true);
    const client = axios.create();
    const post = jest
      .spyOn(client, 'post')
      .mockRejectedValue(new Error('response lost'));
    const service = new ServiceStaking({ backgroundApi: {} });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    await expect(
      service.addEarnOrder(order, { remoteSync: 'once' }),
    ).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('retries only the same attempt after a definite local failure', async () => {
    mockAddOrder
      .mockRejectedValueOnce(new Error('local storage failed'))
      .mockResolvedValueOnce(true);
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    await expect(service.addEarnOrder(order, initial)).resolves.toEqual({
      localStatus: 'failed',
      remoteStatus: 'notAttempted',
    });
    expect(sync).not.toHaveBeenCalled();
    await expect(
      service.addEarnOrder(
        { ...order, txId: 'other-tx' },
        { ...initial, retryLocalFailure: true },
      ),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    await expect(
      service.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'saved', remoteStatus: 'synced' });
    await expect(
      service.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('recovers a local write that succeeded before reporting an error', async () => {
    const { entity, store } = createIsolatedOrdersEntity();
    const write = store.mutateBatch.bind(store);
    jest.spyOn(store, 'mutateBatch').mockImplementationOnce(async (params) => {
      await write(params);
      throw new OneKeyLocalError('local write response lost');
    });
    mockAddOrder.mockImplementation((_order, options) =>
      entity.addOrder(order, options),
    );
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    await expect(service.addEarnOrder(order, initial)).resolves.toEqual({
      localStatus: 'failed',
      remoteStatus: 'notAttempted',
    });
    expect(sync).not.toHaveBeenCalled();
    await expect(
      service.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'saved', remoteStatus: 'synced' });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('lets history recover a persisted order once after a lost local write response', async () => {
    const { entity, store } = createIsolatedOrdersEntity();
    const write = store.mutateBatch.bind(store);
    jest.spyOn(store, 'mutateBatch').mockImplementationOnce(async (params) => {
      await write(params);
      throw new OneKeyLocalError('local write response lost');
    });
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
      orderId: order.orderId,
      networkId: order.networkId,
      txId: order.txId,
      status: 'success',
      action: 'unstake',
      provider: 'pendle',
    });
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake' as const,
    };
    expect(await service.addEarnOrder(order, initial)).toEqual({
      localStatus: 'failed',
      remoteStatus: 'notAttempted',
    });
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(
      await service.addEarnOrder(
        { ...order, status: EDecodedTxStatus.Confirmed },
        { ...initial, retryLocalFailure: true },
      ),
    ).toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    expect(sync).toHaveBeenCalledTimes(1);
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(
      await service.updateOrderStatusByTxId({
        currentTxId: order.txId,
        expectedOrderId: order.orderId,
        expectedNetworkId: order.networkId,
        expectedRecordAttemptId: initial.recordAttemptId,
        status: EDecodedTxStatus.Confirmed,
      }),
    ).toBe(true);
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('does not send twice when history recovery and the original UI retry overlap', async () => {
    const { entity, store } = createIsolatedOrdersEntity();
    const write = store.mutateBatch.bind(store);
    jest.spyOn(store, 'mutateBatch').mockImplementationOnce(async (params) => {
      await write(params);
      throw new OneKeyLocalError('local write response lost');
    });
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    let release: (() => void) | undefined;
    let notifySync: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => {
      notifySync = resolve;
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockImplementation(
        async () =>
          new Promise<undefined>((resolve) => {
            release = () => resolve(undefined);
            notifySync?.();
          }),
      );
    jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
      orderId: order.orderId,
      networkId: order.networkId,
      txId: order.txId,
      status: 'success',
      action: 'unstake',
      provider: 'pendle',
    });
    const options = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake' as const,
    };
    await service.addEarnOrder(order, options);
    const polling = service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    await entered;
    expect(sync).toHaveBeenCalledTimes(1);
    expect(
      await service.addEarnOrder(
        { ...order, status: EDecodedTxStatus.Confirmed },
        { ...options, retryLocalFailure: true },
      ),
    ).toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    release?.();
    await polling;
    expect(sync).toHaveBeenCalledTimes(1);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('recovers an Ethena order that was not saved when history confirms its original transaction', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder
      .mockRejectedValueOnce(new OneKeyLocalError('storage write failed'))
      .mockImplementation((value, options) =>
        entity.addOrder(value as typeof order, options),
      );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const detail = jest
      .spyOn(service, 'getEarnOrderDetail')
      .mockResolvedValueOnce({
        orderId: order.orderId,
        networkId: order.networkId,
        status: 'created',
        action: 'unstake',
        provider: 'pendle',
      })
      .mockResolvedValueOnce({
        orderId: order.orderId,
        networkId: order.networkId,
        txId: order.txId,
        status: 'success',
        action: 'unstake',
        provider: 'pendle',
      });
    const options = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake' as const,
    };
    expect(await service.addEarnOrder(order, options)).toEqual({
      localStatus: 'failed',
      remoteStatus: 'notAttempted',
    });
    expect(await entity.getOrderByTxId(order.txId)).toBeUndefined();
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(detail).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenCalledTimes(1);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('does not reconstruct a missing Ethena order for a different server transaction', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockRejectedValueOnce(
      new OneKeyLocalError('storage write failed'),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
      orderId: order.orderId,
      networkId: order.networkId,
      txId: 'different',
      status: 'pending',
      action: 'unstake',
      provider: 'pendle',
    });
    await service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake',
    });
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).not.toHaveBeenCalled();
    expect(await entity.getOrderByTxId(order.txId)).toBeUndefined();
  });

  it('does not choose between multiple missing Ethena attempts for the same transaction', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockRejectedValue(
      new OneKeyLocalError('storage write failed'),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const detail = jest.spyOn(service, 'getEarnOrderDetail');
    const options = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      guardHistory: 'ethena-unstake' as const,
    };
    await service.addEarnOrder(order, {
      ...options,
      recordAttemptId: 'attempt-1',
    });
    await service.addEarnOrder(
      { ...order, orderId: 'another-order' },
      { ...options, recordAttemptId: 'attempt-2' },
    );
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(detail).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(await entity.getOrderByTxId(order.txId)).toBeUndefined();
  });

  it('restores a missing local order without reposting an already bound server transaction', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder
      .mockRejectedValueOnce(new OneKeyLocalError('storage write failed'))
      .mockImplementation((value, options) =>
        entity.addOrder(value as typeof order, options),
      );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
      orderId: order.orderId,
      networkId: order.networkId,
      txId: order.txId,
      status: 'success',
      action: 'unstake',
      provider: 'pendle',
    });
    await service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake',
    });
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).not.toHaveBeenCalled();
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('retries a local-only repair after another storage failure without reposting a bound order', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder
      .mockRejectedValueOnce(new OneKeyLocalError('initial write failed'))
      .mockRejectedValueOnce(new OneKeyLocalError('repair write failed'))
      .mockImplementation((value, options) =>
        entity.addOrder(value as typeof order, options),
      );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
      orderId: order.orderId,
      networkId: order.networkId,
      txId: order.txId,
      status: 'success',
      action: 'unstake',
      provider: 'pendle',
    });
    await service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake',
    });
    const tx = {
      accountId: 'account',
      networkId: order.networkId,
      txId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    };
    await service.updateEarnOrder({ txs: [tx] });
    expect(await entity.getOrderByTxId(order.txId)).toBeUndefined();
    await service.updateEarnOrder({ txs: [tx] });
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
    expect(sync).not.toHaveBeenCalled();
  });

  it('does not let history repost an attempt with an uncertain remote result', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue({ retryable: true });
    jest
      .spyOn(service, 'getEarnOrderDetail')
      .mockRejectedValue(new Error('unavailable'));
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake' as const,
    };
    expect(await service.addEarnOrder(order, initial)).toEqual({
      localStatus: 'saved',
      remoteStatus: 'pending',
    });
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Pending,
    );
  });

  it('repairs a missed Ethena report once when confirmed history and the owner retry overlap', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    let enterFirst: (() => void) | undefined;
    const firstEntered = new Promise<void>((resolve) => {
      enterFirst = resolve;
    });
    let failFirst: (() => void) | undefined;
    const initialReport = new Promise<undefined>((_, reject) => {
      failFirst = () => reject(new Error('disconnected before delivery'));
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockImplementationOnce(() => {
        enterFirst?.();
        return initialReport;
      })
      .mockResolvedValue(undefined);
    const detail = jest
      .spyOn(service, 'getEarnOrderDetail')
      .mockImplementation(() =>
        Promise.resolve({
          orderId: order.orderId,
          networkId: order.networkId,
          action: 'unstake',
          provider: 'pendle',
          ...(sync.mock.calls.length > 1
            ? { status: 'success' as const, txId: order.txId }
            : { status: 'created' as const }),
        }),
      );
    const recordAttemptId = 'attempt-1';
    const initial = service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId,
      guardHistory: 'ethena-unstake',
    });
    const tx = {
      accountId: 'account',
      networkId: order.networkId,
      txId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    };
    await firstEntered;
    await service.updateEarnOrder({ txs: [tx] });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(detail).not.toHaveBeenCalled();
    failFirst?.();
    await expect(initial).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    await Promise.all([
      service.updateEarnOrder({ txs: [tx] }),
      service.reconcileEthenaUnstakeOrder({
        ...tx,
        orderId: order.orderId,
        recordAttemptId,
      }),
    ]);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenLastCalledWith({
      order: expect.objectContaining({
        ...order,
        status: EDecodedTxStatus.Confirmed,
      }),
      maxAttempts: 1,
    });
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it.each(['matching', 'different'])(
    'reconciles an uncertain Ethena order only with %s server identity',
    async (variant) => {
      const { entity } = createIsolatedOrdersEntity();
      mockAddOrder.mockImplementation((value, options) =>
        entity.addOrder(value as typeof order, options),
      );
      const service = new ServiceStaking({
        backgroundApi: { simpleDb: { earnOrders: entity } },
      });
      const sync = jest
        .spyOn(service, 'updateEarnOrderStatusToServer')
        .mockResolvedValue({ retryable: true });
      jest.spyOn(service, 'getEarnOrderDetail').mockResolvedValue({
        orderId: order.orderId,
        networkId: order.networkId,
        txId: variant === 'matching' ? order.txId : 'different-tx',
        status: 'success',
        action: 'unstake',
        provider: 'pendle',
      });
      await service.addEarnOrder(order, {
        remoteSync: 'once',
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
        guardHistory: 'ethena-unstake',
      });
      await service.updateEarnOrder({
        txs: [
          {
            accountId: 'account',
            networkId: order.networkId,
            txId: order.txId,
            status: EDecodedTxStatus.Confirmed,
          },
        ],
      });
      expect(sync).toHaveBeenCalledTimes(1);
      expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
        variant === 'matching'
          ? EDecodedTxStatus.Confirmed
          : EDecodedTxStatus.Pending,
      );
    },
  );

  it.each([false, true])(
    'keeps history updates for unguarded or synchronized pending orders (guard=%s)',
    async (guard) => {
      const { entity } = createIsolatedOrdersEntity();
      mockAddOrder.mockImplementation((value, options) =>
        entity.addOrder(value as typeof order, options),
      );
      const service = new ServiceStaking({
        backgroundApi: { simpleDb: { earnOrders: entity } },
      });
      const sync = jest
        .spyOn(service, 'updateEarnOrderStatusToServer')
        .mockResolvedValue(guard ? undefined : { retryable: true });
      await service.addEarnOrder(order, {
        remoteSync: 'once',
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
        ...(guard ? { guardHistory: 'ethena-unstake' as const } : {}),
      });
      await service.updateEarnOrder({
        txs: [
          {
            accountId: 'account',
            networkId: order.networkId,
            txId: order.txId,
            status: EDecodedTxStatus.Confirmed,
          },
        ],
      });
      expect(sync).toHaveBeenCalledTimes(2);
    },
  );

  it('does not send twice when the same recording attempt is concurrent', async () => {
    let release: (value: boolean) => void = () => undefined;
    const local = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    mockAddOrder.mockReturnValueOnce(local);
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    const first = service.addEarnOrder(order, initial);
    await expect(service.addEarnOrder(order, initial)).resolves.toEqual({
      localStatus: 'existing',
      remoteStatus: 'skipped',
    });
    release(true);
    await expect(first).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('retires a synchronized attempt and dedupes repeated registration from storage', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValue(undefined);
    const details = jest.spyOn(service, 'getEarnOrderDetail');
    const options = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
      guardHistory: 'ethena-unstake' as const,
    };
    await service.addEarnOrder(order, options);
    await expect(service.addEarnOrder(order, options)).resolves.toMatchObject({
      localStatus: 'existing',
      remoteStatus: 'skipped',
    });
    expect(mockAddOrder).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenCalledTimes(1);
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(details).not.toHaveBeenCalled();
  });

  it('does not retry after an uncertain remote result or a service restart', async () => {
    mockAddOrder.mockResolvedValue(true);
    const service = new ServiceStaking({ backgroundApi: {} });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockRejectedValue(new Error('response lost'));
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    await expect(service.addEarnOrder(order, initial)).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    await expect(
      service.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    const restarted = new ServiceStaking({ backgroundApi: {} });
    await expect(
      restarted.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('keeps a server retryable response pending without posting twice', async () => {
    mockAddOrder.mockResolvedValue(true);
    const client = axios.create({
      adapter: async (config) => ({
        config,
        data: { data: { retryable: true } },
        status: 200,
        statusText: 'OK',
        headers: {},
      }),
    });
    const post = jest.spyOn(client, 'post');
    const service = new ServiceStaking({ backgroundApi: {} });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const initial = {
      remoteSync: 'once' as const,
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    await expect(service.addEarnOrder(order, initial)).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'pending',
    });
    await expect(
      service.addEarnOrder(order, { ...initial, retryLocalFailure: true }),
    ).resolves.toEqual({ localStatus: 'existing', remoteStatus: 'skipped' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('reports a retryable server response for a late order without an attempt id', async () => {
    mockAddOrder.mockResolvedValue(true);
    const client = axios.create({
      adapter: async (config) => ({
        config,
        data: { data: { retryable: true } },
        status: 200,
        statusText: 'OK',
        headers: {},
      }),
    });
    const service = new ServiceStaking({ backgroundApi: {} });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    await expect(
      service.addEarnOrder(order, {
        remoteSync: 'once',
        preserveExistingTx: true,
      }),
    ).resolves.toEqual({ localStatus: 'saved', remoteStatus: 'pending' });
  });

  it('rejects an invalid remote retry bound before making a request', async () => {
    const service = new ServiceStaking({ backgroundApi: {} });
    const client = jest.spyOn(service, 'getClient');
    await expect(
      service.updateEarnOrderStatusToServer({
        order: { ...order, previousTxIds: [], createdAt: 0, updatedAt: 0 },
        maxAttempts: 100,
      }),
    ).rejects.toThrow('Invalid Earn order retry policy');
    expect(client).not.toHaveBeenCalled();
  });

  it('replays a Confirmed history event that arrived while initial Ethena server sync was in-flight and returned retryable (OK-69678)', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const service = new ServiceStaking({
      backgroundApi: { simpleDb: { earnOrders: entity } },
    });
    let enterInitialSync: (() => void) | undefined;
    const enteredInitialSync = new Promise<void>((resolve) => {
      enterInitialSync = resolve;
    });
    let finishInitialSync: ((res: { retryable: true }) => void) | undefined;
    const initialSyncPromise = new Promise<{ retryable: true }>((resolve) => {
      finishInitialSync = resolve;
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockImplementationOnce(() => {
        enterInitialSync?.();
        return initialSyncPromise;
      })
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'getEarnOrderDetail').mockImplementation(() =>
      Promise.resolve({
        orderId: order.orderId,
        networkId: order.networkId,
        action: 'unstake',
        provider: 'pendle',
        ...(sync.mock.calls.length > 1
          ? { status: 'success' as const, txId: order.txId }
          : { status: 'created' as const }),
      }),
    );

    const initial = service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-deferred-1',
      guardHistory: 'ethena-unstake',
    });
    await enteredInitialSync;
    // Chain confirms BEFORE initial /order/create settles, and no second updateEarnOrder arrives after UI unmounts
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    finishInitialSync?.({ retryable: true });
    await expect(initial).resolves.toEqual({
      localStatus: 'saved',
      remoteStatus: 'pending',
    });
    expect(sync).toHaveBeenCalledTimes(2);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('keeps reconciliation lease intact across overlapping Confirmed events and migrates guarded attempt across Speed-Up (OK-69678)', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const spedUpTxId = `0x${'f'.repeat(64)}`;
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: {
          getAccountXpub: jest.fn().mockResolvedValue(''),
          getAccountAddressForApi: jest
            .fn()
            .mockResolvedValue('0x1111111111111111111111111111111111111111'),
        },
        simpleDb: {
          earnOrders: entity,
          localHistory: {
            getAccountLocalHistoryPendingTxs: jest.fn().mockResolvedValue([]),
            getAccountLocalHistoryConfirmedTxs: jest.fn().mockResolvedValue([
              {
                decodedTx: {
                  networkId: order.networkId,
                  txid: spedUpTxId,
                  status: EDecodedTxStatus.Confirmed,
                },
              },
            ]),
          },
        },
      },
    });
    let releaseReconcileSync: (() => void) | undefined;
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockResolvedValueOnce({ retryable: true })
      .mockImplementationOnce(
        () =>
          new Promise<undefined>((resolve) => {
            releaseReconcileSync = () => resolve(undefined);
          }),
      );
    jest.spyOn(service, 'getEarnOrderDetail').mockImplementation(() =>
      Promise.resolve({
        orderId: order.orderId,
        networkId: order.networkId,
        action: 'unstake',
        provider: 'pendle',
        ...(sync.mock.calls.length > 1
          ? { status: 'success' as const, txId: spedUpTxId }
          : { status: 'created' as const }),
      }),
    );

    await service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-speedup-1',
      guardHistory: 'ethena-unstake',
    });

    // User speeds up pending tx A -> tx B before confirmation
    await service.updateOrderStatusByTxId({
      currentTxId: order.txId,
      newTxId: spedUpTxId,
      status: EDecodedTxStatus.Pending,
    });

    // Start reconciliation via sped-up tx B, and send a duplicate Confirmed event mid-flight
    const reconcilePromise = service.reconcileEthenaUnstakeOrder({
      accountId: 'account',
      networkId: order.networkId,
      orderId: order.orderId,
      txId: spedUpTxId,
      status: EDecodedTxStatus.Confirmed,
      recordAttemptId: 'attempt-speedup-1',
    });
    await Promise.resolve();
    await Promise.resolve();
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: spedUpTxId,
          status: EDecodedTxStatus.Confirmed,
        },
      ],
    });
    releaseReconcileSync?.();
    await expect(reconcilePromise).resolves.toBe(true);

    // Lease was cleanly deleted from earnOrderRecordAttempts (subsequent re-entry is NOT stuck)
    await expect(
      service.hasUnreconciledEthenaUnstake({
        accountId: 'account',
        networkId: order.networkId,
      }),
    ).resolves.toBe(false);
    expect((await entity.getOrderByTxId(spedUpTxId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('conservatively blocks re-entry if Speed-Up migrates the attempt during history read and never transplants deferred status to a replacement tx (OK-69678)', async () => {
    const { entity } = createIsolatedOrdersEntity();
    mockAddOrder.mockImplementation((value, options) =>
      entity.addOrder(value as typeof order, options),
    );
    const spedUpTxId = `0x${'d'.repeat(64)}`;
    let finishInitialSync: ((res: { retryable: true }) => void) | undefined;
    let enterInitialSync: (() => void) | undefined;
    const enteredInitialSync = new Promise<void>((resolve) => {
      enterInitialSync = resolve;
    });
    const midReadHook: { current?: () => Promise<void> } = {};
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: {
          getAccountXpub: jest.fn().mockResolvedValue(''),
          getAccountAddressForApi: jest
            .fn()
            .mockResolvedValue('0x1111111111111111111111111111111111111111'),
        },
        simpleDb: {
          earnOrders: entity,
          localHistory: {
            getAccountLocalHistoryPendingTxs: jest.fn(async () => {
              await midReadHook.current?.();
              return [];
            }),
            getAccountLocalHistoryConfirmedTxs: jest.fn().mockResolvedValue([]),
          },
        },
      },
    });
    const sync = jest
      .spyOn(service, 'updateEarnOrderStatusToServer')
      .mockImplementationOnce(() => {
        enterInitialSync?.();
        return new Promise<{ retryable: true }>((resolve) => {
          finishInitialSync = resolve;
        });
      })
      .mockResolvedValue(undefined);

    const initial = service.addEarnOrder(order, {
      remoteSync: 'once',
      preserveExistingTx: true,
      recordAttemptId: 'attempt-overlap-1',
      guardHistory: 'ethena-unstake',
    });
    await enteredInitialSync;

    // Scenario B: old tx A caches a terminal event while initial sync is in-flight, then Speed-Up replaces A -> B
    await service.updateEarnOrder({
      txs: [
        {
          accountId: 'account',
          networkId: order.networkId,
          txId: order.txId,
          status: EDecodedTxStatus.Failed,
        },
      ],
    });
    await service.updateOrderStatusByTxId({
      currentTxId: order.txId,
      newTxId: spedUpTxId,
      status: EDecodedTxStatus.Pending,
    });
    finishInitialSync?.({ retryable: true });
    await initial;
    // Deferred Failed from A was NOT transplanted onto pending replacement B
    expect(sync).toHaveBeenCalledTimes(1);
    expect((await entity.getOrderByTxId(spedUpTxId))?.status).toBe(
      EDecodedTxStatus.Pending,
    );

    // Scenario A: Speed-Up B -> C occurring mid-history read conservatively blocks re-entry
    const spedUpTxId2 = `0x${'c'.repeat(64)}`;
    midReadHook.current = async () => {
      await service.updateOrderStatusByTxId({
        currentTxId: spedUpTxId,
        newTxId: spedUpTxId2,
        status: EDecodedTxStatus.Pending,
      });
    };
    await expect(
      service.hasUnreconciledEthenaUnstake({
        accountId: 'account',
        networkId: order.networkId,
      }),
    ).resolves.toBe(true);
  });
});
