import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { getEarnLegacyEntityKey } from '../base/earnLegacyStorage';
import { createTableStore } from '../tableStore/createTableStore';

import { SimpleDbEntityEarnOrders } from './SimpleDbEntityEarnOrders';

import type { IKnownTableStoreName } from '../tableStore/types';

let testOrderTableSeq = 0;

function createIsolatedOrdersTableStore() {
  testOrderTableSeq += 1;
  return createTableStore<{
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
    tableName: `earn_orders_test_${testOrderTableSeq}` as IKnownTableStoreName,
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
}

function createEntity(legacyStorage = createMemoryStorage(null)) {
  const store = createIsolatedOrdersTableStore();
  return new SimpleDbEntityEarnOrders({ store, legacyStorage });
}

describe('Earn order registration', () => {
  it('keeps durable deduplication after the in-memory recording attempt is gone', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    const options = {
      preserveExistingTx: true as const,
      recordAttemptId: 'attempt-1',
    };
    await expect(entity.addOrder(order, options)).resolves.toBe(true);
    await expect(entity.addOrder(order, options)).resolves.toBe(false);
    await expect(
      entity.addOrder({ ...order, orderId: 'order-2', txId: 'tx-2' }, options),
    ).resolves.toBe(false);
    await expect(entity.getOrderByTxId(order.txId)).resolves.toMatchObject({
      ...order,
      recordAttemptId: 'attempt-1',
    });
    await expect(entity.getOrderByTxId('tx-2')).resolves.toBeUndefined();
  });

  it('removes expired ordinary terminal orders and their transaction index only', async () => {
    const entity = createEntity();
    const terminal = {
      orderId: 'terminal',
      networkId: 'evm--1',
      txId: 'terminal-tx',
      status: EDecodedTxStatus.Confirmed,
      createdAt: 1,
      updatedAt: 1,
      previousTxIds: [],
    };
    await entity.setRawData({
      data: {
        terminal,
        guarded: {
          ...terminal,
          orderId: 'guarded',
          txId: 'guarded-tx',
          recordAttemptId: 'protected',
        },
        pending: {
          ...terminal,
          orderId: 'pending',
          txId: 'pending-tx',
          status: EDecodedTxStatus.Pending,
        },
      },
      txIdToOrderIdMap: {
        'terminal-tx': 'terminal',
        'guarded-tx': 'guarded',
        'pending-tx': 'pending',
      },
    });
    await entity.addOrder({
      orderId: 'new-order',
      networkId: 'evm--1',
      txId: 'new-tx',
      status: EDecodedTxStatus.Pending,
    });
    const orders = await entity.getRawData();
    expect(orders?.data.terminal).toBeUndefined();
    expect(orders?.txIdToOrderIdMap['terminal-tx']).toBeUndefined();
    await expect(entity.getOrderByTxId('guarded-tx')).resolves.toMatchObject({
      recordAttemptId: 'protected',
    });
    await expect(entity.getOrderByTxId('pending-tx')).resolves.toMatchObject({
      status: EDecodedTxStatus.Pending,
    });
  });

  it('only reuses a persisted recording attempt for the same order, network and transaction', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await expect(
      entity.addOrder(order, {
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
      }),
    ).resolves.toBe(true);
    await expect(
      entity.addOrder(order, {
        preserveExistingTx: true,
        recordAttemptId: 'attempt-2',
        retryLocalFailure: true,
      }),
    ).resolves.toBe(false);
    await expect(
      entity.addOrder(
        { ...order, networkId: 'evm--10' },
        {
          preserveExistingTx: true,
          recordAttemptId: 'attempt-1',
          retryLocalFailure: true,
        },
      ),
    ).resolves.toBe(false);
    await expect(
      entity.addOrder(order, {
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
        retryLocalFailure: true,
      }),
    ).resolves.toBe(true);
  });

  it('recognizes the same attempt when persistence writes before reporting failure', async () => {
    const store = createIsolatedOrdersTableStore();
    const entity = new SimpleDbEntityEarnOrders({
      store,
      legacyStorage: createMemoryStorage(null),
    });
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    const write = store.mutateBatch.bind(store);
    jest.spyOn(store, 'mutateBatch').mockImplementationOnce(async (params) => {
      await write(params);
      throw new OneKeyLocalError('response lost after local write');
    });
    await expect(
      entity.addOrder(order, {
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
      }),
    ).rejects.toThrow('response lost after local write');
    await expect(
      entity.addOrder(order, {
        preserveExistingTx: true,
        recordAttemptId: 'attempt-1',
        retryLocalFailure: true,
      }),
    ).resolves.toBe(true);
  });

  it('does not finalize a different order or network, or replace a conflicting terminal status', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    for (const identity of [
      { expectedOrderId: 'other', expectedNetworkId: order.networkId },
      { expectedOrderId: order.orderId, expectedNetworkId: 'evm--10' },
    ]) {
      await expect(
        entity.updateOrderStatusByTxId({
          currentTxId: order.txId,
          status: EDecodedTxStatus.Confirmed,
          ...identity,
        }),
      ).resolves.toEqual({ success: false });
    }
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      expectedOrderId: order.orderId,
      expectedNetworkId: order.networkId,
      status: EDecodedTxStatus.Confirmed,
    });
    await expect(
      entity.updateOrderStatusByTxId({
        currentTxId: order.txId,
        expectedOrderId: order.orderId,
        expectedNetworkId: order.networkId,
        status: EDecodedTxStatus.Failed,
      }),
    ).resolves.toEqual({ success: false });
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('finalizes only the matching recording attempt', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'sol--101',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order, { recordAttemptId: 'attempt-1' });
    const update = {
      currentTxId: order.txId,
      expectedOrderId: order.orderId,
      expectedNetworkId: order.networkId,
      status: EDecodedTxStatus.Confirmed,
    };
    expect(
      (
        await entity.updateOrderStatusByTxId({
          ...update,
          expectedRecordAttemptId: 'attempt-2',
        })
      ).success,
    ).toBe(false);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Pending,
    );
    expect(
      (
        await entity.updateOrderStatusByTxId({
          ...update,
          expectedRecordAttemptId: 'attempt-1',
        })
      ).success,
    ).toBe(true);
  });

  it('does not reset a confirmed order when the same transaction is registered again', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    const registered = await entity.addOrder(order);
    expect(registered).toBe(true);
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    });
    const confirmed = await entity.getOrderByTxId(order.txId);
    expect(confirmed?.status).toBe(EDecodedTxStatus.Confirmed);

    await entity.addOrder(order);

    expect(await entity.getOrderByTxId(order.txId)).toEqual(confirmed);
  });

  it('preserves replacement history when the current transaction is registered again', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      newTxId: 'tx-2',
      status: EDecodedTxStatus.Pending,
    });
    const replacement = await entity.getOrderByTxId('tx-2');
    expect(replacement?.previousTxIds).toEqual(['tx-1']);

    await entity.addOrder({ ...order, txId: 'tx-2' });

    expect(await entity.getOrderByTxId('tx-2')).toEqual(replacement);
  });

  it('ignores a late registration for a transaction already replaced by a confirmed one', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.updateOrderStatusByTxId({
      currentTxId: 'tx-1',
      newTxId: 'tx-2',
      status: EDecodedTxStatus.Pending,
    });
    await entity.updateOrderStatusByTxId({
      currentTxId: 'tx-2',
      status: EDecodedTxStatus.Confirmed,
    });
    const confirmed = await entity.getOrderByTxId('tx-2');
    const staleRegistration = await entity.addOrder(order);
    expect(staleRegistration).toBe(false);
    expect(await entity.getOrderByTxId('tx-2')).toEqual(confirmed);
    expect(await entity.getOrderByTxId('tx-1')).toBeUndefined();
  });

  it('does not replace a different current transaction with an unobserved late fact', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-late',
      networkId: 'evm--1',
      txId: 'tx-new',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await expect(
      entity.addOrder(
        { ...order, txId: 'tx-old' },
        { preserveExistingTx: true },
      ),
    ).resolves.toBe(false);
    expect((await entity.getOrderByTxId('tx-new'))?.txId).toBe('tx-new');
    expect(await entity.getOrderByTxId('tx-old')).toBeUndefined();
  });

  it('keeps a confirmed same-transaction order when receiving a late fact', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-late',
      networkId: 'evm--1',
      txId: 'tx-same',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    });
    await expect(
      entity.addOrder(order, { preserveExistingTx: true }),
    ).resolves.toBe(false);
    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('keeps a normal registration when it races a late conflicting fact', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-race',
      networkId: 'evm--1',
      txId: 'tx-normal',
      status: EDecodedTxStatus.Pending,
    };
    await Promise.all([
      entity.addOrder(order),
      entity.addOrder(
        { ...order, txId: 'tx-late' },
        { preserveExistingTx: true },
      ),
    ]);
    expect((await entity.getOrderByTxId('tx-normal'))?.txId).toBe('tx-normal');
  });

  it('lets a normal registration supersede a late fact recorded first', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-race',
      networkId: 'evm--1',
      txId: 'tx-late',
      status: EDecodedTxStatus.Pending,
    };
    await expect(
      entity.addOrder(order, { preserveExistingTx: true }),
    ).resolves.toBe(true);
    await entity.addOrder({ ...order, txId: 'tx-normal' });
    expect((await entity.getOrderByTxId('tx-normal'))?.txId).toBe('tx-normal');
    expect(await entity.getOrderByTxId('tx-late')).toBeUndefined();
  });

  it('does not classify an unavailable persistence result as a stale order', async () => {
    const entity = createEntity();
    jest
      .spyOn(
        entity as unknown as { commitRows: (p: unknown) => Promise<boolean> },
        'commitRows',
      )
      .mockResolvedValue(false);
    await expect(
      entity.addOrder({
        orderId: 'order-1',
        networkId: 'evm--1',
        txId: 'tx-1',
        status: EDecodedTxStatus.Pending,
      }),
    ).resolves.toBeUndefined();
  });

  it('keeps the confirmed status when registration and history update overlap', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);

    await Promise.all([
      entity.updateOrderStatusByTxId({
        currentTxId: order.txId,
        status: EDecodedTxStatus.Confirmed,
      }),
      entity.addOrder(order),
    ]);

    expect((await entity.getOrderByTxId(order.txId))?.status).toBe(
      EDecodedTxStatus.Confirmed,
    );
  });

  it('restores a missing transaction index without resetting an existing order', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    });
    const confirmed = await entity.getOrderByTxId(order.txId);
    await entity.setRawData((raw) => ({
      data: { ...raw?.data },
      txIdToOrderIdMap: {},
    }));

    await entity.addOrder(order);

    expect(await entity.getOrderByTxId(order.txId)).toEqual(confirmed);
  });

  it('keeps existing tracking metadata while adding missing tags on a duplicate', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
      stakingTags: ['existing-tag'],
    };
    await entity.addOrder(order);
    await entity.updateOrderStatusByTxId({
      currentTxId: order.txId,
      status: EDecodedTxStatus.Confirmed,
    });
    const confirmed = await entity.getOrderByTxId(order.txId);

    await entity.addOrder({
      ...order,
      stakingLabel: EEarnLabels.Withdraw,
      stakingProtocol: 'etherfi',
      stakingTags: ['existing-tag', 'new-tag'],
    });

    expect(await entity.getOrderByTxId(order.txId)).toEqual({
      ...confirmed,
      stakingLabel: EEarnLabels.Withdraw,
      stakingProtocol: 'etherfi',
      stakingTags: ['existing-tag', 'new-tag'],
    });
  });

  it('keeps the existing behavior for a different transaction', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);

    await entity.addOrder({ ...order, txId: 'tx-2' });

    expect(await entity.getOrderByTxId('tx-2')).toMatchObject({
      orderId: order.orderId,
      txId: 'tx-2',
      status: EDecodedTxStatus.Pending,
    });
  });

  it('does not apply an old indexed transaction status to a newer transaction', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.addOrder({ ...order, txId: 'tx-2' });
    // Existing installations may already contain the obsolete index entry.
    await entity.setRawData((raw) => ({
      data: { ...raw?.data },
      txIdToOrderIdMap: { ...raw?.txIdToOrderIdMap, 'tx-1': order.orderId },
    }));
    expect(await entity.getOrderByTxId('tx-1')).toBeUndefined();
    const outcome = await entity.updateOrderStatusByTxId({
      currentTxId: 'tx-1',
      status: EDecodedTxStatus.Confirmed,
    });
    expect(outcome.success).toBe(false);
    expect(await entity.getOrderByTxId('tx-2')).toMatchObject({
      txId: 'tx-2',
      status: EDecodedTxStatus.Pending,
    });
  });

  it('does not replace a newer registration with a late older transaction', async () => {
    const entity = createEntity();
    const order = {
      orderId: 'order-1',
      networkId: 'evm--1',
      txId: 'tx-1',
      status: EDecodedTxStatus.Pending,
    };
    await entity.addOrder(order);
    await entity.addOrder({ ...order, txId: 'tx-2' });
    await expect(entity.addOrder(order)).resolves.toBe(false);
    expect(await entity.getOrderByTxId('tx-2')).toMatchObject({
      txId: 'tx-2',
      previousTxIds: ['tx-1'],
    });
    expect(await entity.getOrderByTxId('tx-1')).toBeUndefined();
  });

  it('migrates pending, cooldown, and attempt-guarded orders from legacy shared MMKV once and removes the legacy key', async () => {
    const legacyPayload = {
      data: {
        data: {
          'ethena-cooldown': {
            orderId: 'ethena-cooldown',
            networkId: 'evm--1',
            txId: '0xcooldown',
            previousTxIds: ['0xold'],
            status: EDecodedTxStatus.Pending,
            createdAt: 100,
            updatedAt: 200,
            stakingLabel: EEarnLabels.Withdraw,
            stakingProtocol: 'ethena',
            stakingTags: ['cooldown'],
          },
          'attempt-order': {
            orderId: 'attempt-order',
            networkId: 'sol--101',
            txId: 'sig-1',
            previousTxIds: [],
            status: EDecodedTxStatus.Pending,
            createdAt: 150,
            updatedAt: 250,
            recordAttemptId: 'attempt-keep',
          },
        },
        txIdToOrderIdMap: {
          '0xcooldown': 'ethena-cooldown',
          'sig-1': 'attempt-order',
        },
      },
      updatedAt: 250,
    };
    const legacyStorage = createMemoryStorage(legacyPayload);
    const store = createIsolatedOrdersTableStore();
    const entity = new SimpleDbEntityEarnOrders({ store, legacyStorage });

    await expect(entity.getOrderByTxId('0xcooldown')).resolves.toEqual({
      orderId: 'ethena-cooldown',
      networkId: 'evm--1',
      txId: '0xcooldown',
      previousTxIds: ['0xold'],
      status: EDecodedTxStatus.Pending,
      createdAt: 100,
      updatedAt: 200,
      stakingLabel: EEarnLabels.Withdraw,
      stakingProtocol: 'ethena',
      stakingTags: ['cooldown'],
    });
    await expect(entity.getOrderByTxId('sig-1')).resolves.toMatchObject({
      orderId: 'attempt-order',
      recordAttemptId: 'attempt-keep',
    });
    expect(legacyStorage.removeItem).toHaveBeenCalledWith(
      getEarnLegacyEntityKey('earnOrders'),
    );

    const reopened = new SimpleDbEntityEarnOrders({ store, legacyStorage });
    await expect(reopened.getOrderByTxId('0xcooldown')).resolves.toMatchObject({
      orderId: 'ethena-cooldown',
      stakingProtocol: 'ethena',
    });
  });
});
