import 'fake-indexeddb/auto';

import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type {
  IEarnServerOrderDetail,
  IStakingInfo,
} from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { SimpleDbEntityEarnOrders } from '../dbs/simple/entity/SimpleDbEntityEarnOrders';
import { createTableStore } from '../dbs/simple/tableStore/createTableStore';

import ServiceStaking from './ServiceStaking';

import type { IKnownTableStoreName } from '../dbs/simple/tableStore/types';

let ethenaOrderTestSeq = 0;

const mockAddOrder = jest.fn<
  Promise<boolean | undefined>,
  [unknown, unknown]
>();
jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {
    earnOrders: {
      addOrder: (order: unknown, options: unknown) =>
        mockAddOrder(order, options),
    },
  },
}));

const networkId = 'evm--1';
const txId = '0xUnstake';
const ethenaInfo: IStakingInfo = {
  protocol: 'Ethena',
  label: EEarnLabels.Withdraw,
  tags: ['ethena'],
  orderId: 'order-1',
};
const confirmed = {
  accountId: 'account-1',
  networkId,
  txId,
  status: EDecodedTxStatus.Confirmed,
};

function detailOf(partial: Partial<IEarnServerOrderDetail> = {}) {
  return {
    orderId: 'order-1',
    provider: 'ethena',
    networkId,
    action: 'unstake',
    status: 'created',
    ...partial,
  } as IEarnServerOrderDetail;
}

function makeService({
  stakingInfo = ethenaInfo,
  historyTxId = txId.toLowerCase(),
  replacedType,
}: {
  stakingInfo?: IStakingInfo;
  historyTxId?: string;
  replacedType?: EReplaceTxType;
} = {}) {
  ethenaOrderTestSeq += 1;
  const entity = new SimpleDbEntityEarnOrders({
    store: createTableStore<{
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
        `ethena_earn_orders_${ethenaOrderTestSeq}` as IKnownTableStoreName,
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
    }),
    legacyStorage: createMemoryStorage(null),
  });
  mockAddOrder.mockImplementation((order, options) =>
    entity.addOrder(
      order as Parameters<typeof entity.addOrder>[0],
      options as Parameters<typeof entity.addOrder>[1],
    ),
  );
  const history = [
    {
      id: 'history-1',
      decodedTx: { networkId, txid: historyTxId },
      stakingInfo,
      replacedType,
    },
  ];
  const confirmedTxs = jest.fn(async () => history);
  const service = new ServiceStaking({
    backgroundApi: {
      serviceAccount: {
        getAccountXpub: jest.fn(async () => ''),
        getAccountAddressForApi: jest.fn(async () => '0xowner'),
      },
      simpleDb: {
        earnOrders: entity,
        localHistory: {
          getAccountLocalHistoryPendingTxs: jest.fn(async () => []),
          getAccountLocalHistoryConfirmedTxs: confirmedTxs,
        },
      },
    },
  });
  const detail = jest.spyOn(service, 'getEarnOrderDetail');
  const sync = jest
    .spyOn(service, 'updateEarnOrderStatusToServer')
    .mockResolvedValue(undefined);
  return { service, entity, detail, sync, confirmedTxs };
}

// G3.9: the Ethena withdrawal's order lives in memory until it is recorded; a
// restart (or a page closed after the send) loses it, so its order is read
// from the transaction's own history record instead
describe('reporting an Ethena withdrawal order after a restart', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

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

  it.each([
    ['without a transaction', detailOf(), undefined],
    [
      'pending with it',
      detailOf({ status: 'pending', txId: '0xunstake' }),
      undefined,
    ],
    ['after speeding up the withdrawal', detailOf(), EReplaceTxType.SpeedUp],
  ])(
    'reports the order the server holds %s once',
    async (_case, serverOrder, replacedType) => {
      const { service, entity, detail, sync } = makeService({ replacedType });
      detail.mockResolvedValue(serverOrder);
      const updated = await service.updateEarnOrder({ txs: [confirmed] });
      expect(detail).toHaveBeenCalledWith({
        accountId: 'account-1',
        networkId,
        orderId: 'order-1',
        expectedAccountAddress: '0xowner',
      });
      expect(sync).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledWith({
        order: expect.objectContaining({
          orderId: 'order-1',
          txId,
          status: EDecodedTxStatus.Confirmed,
          stakingProtocol: 'Ethena',
          stakingLabel: EEarnLabels.Withdraw,
        }),
      });
      expect(updated).toHaveLength(1);
      await expect(entity.getOrderByTxId(txId)).resolves.toMatchObject({
        orderId: 'order-1',
        status: EDecodedTxStatus.Confirmed,
      });
      await service.updateEarnOrder({ txs: [confirmed] });
      expect(detail).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledTimes(1);
    },
  );

  it('does not restore an order from a cancellation that inherited its staking info', async () => {
    const { service, entity, detail, sync } = makeService({
      replacedType: EReplaceTxType.Cancel,
    });
    detail.mockResolvedValue(detailOf());

    await expect(
      service.updateEarnOrder({ txs: [confirmed] }),
    ).resolves.toEqual([]);
    expect(detail).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(mockAddOrder).not.toHaveBeenCalled();
    await expect(entity.getOrderByTxId(txId)).resolves.toBeUndefined();
  });

  it.each([
    ['holds another transaction', detailOf({ txId: '0xother' })],
    ['names another order', detailOf({ orderId: 'order-2' })],
    ['is not a withdrawal', detailOf({ action: 'stake' })],
    ['already failed it', detailOf({ status: 'failed', txId })],
  ])('reports nothing when the server %s', async (_case, serverOrder) => {
    const { service, entity, detail, sync } = makeService();
    detail.mockResolvedValue(serverOrder);
    await expect(
      service.updateEarnOrder({ txs: [confirmed] }),
    ).resolves.toEqual([]);
    expect(sync).not.toHaveBeenCalled();
    await expect(entity.getOrderByTxId(txId)).resolves.toBeUndefined();
  });

  it.each([
    ['another protocol', { ...ethenaInfo, protocol: 'Lido' }, txId],
    ['no order', { ...ethenaInfo, orderId: undefined }, txId],
    ['another transaction', ethenaInfo, '0xother'],
  ])(
    'asks the server nothing for a history record with %s',
    async (_case, stakingInfo, historyTxId) => {
      const { service, detail, sync } = makeService({
        stakingInfo,
        historyTxId,
      });
      await service.updateEarnOrder({ txs: [confirmed] });
      expect(detail).not.toHaveBeenCalled();
      expect(sync).not.toHaveBeenCalled();
    },
  );

  it('leaves an order this runtime is still recording to that recording', async () => {
    const { service, detail, confirmedTxs } = makeService();
    const attempts: Map<string, unknown> = Reflect.get(
      service,
      'earnOrderRecordAttempts',
    );
    attempts.set('attempt-1', {
      identity: JSON.stringify([networkId, 'order-1', txId]),
      state: 'pending',
      guardHistory: true,
      order: { ...confirmed, orderId: 'order-1', status: 'Pending' },
    });
    await service.updateEarnOrder({ txs: [confirmed] });
    expect(confirmedTxs).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
  });
});
