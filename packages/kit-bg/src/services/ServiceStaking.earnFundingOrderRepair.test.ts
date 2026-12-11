import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IEarnServerOrderDetail } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import ServiceStaking from './ServiceStaking';

const mockGetOrderByTxId = jest.fn<Promise<unknown>, [string]>();
const mockAddOrder = jest.fn<
  Promise<boolean | undefined>,
  [unknown, unknown]
>();
jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {
    earnOrders: {
      getOrderByTxId: (txId: string) => mockGetOrderByTxId(txId),
      addOrder: (order: unknown, options: unknown) =>
        mockAddOrder(order, options),
    },
  },
}));

const recovery = {
  uuid: 'uuid-1',
  accountId: 'account-1',
  networkId: 'evm--1',
  accountAddress: '0xOwner',
  order: {
    orderId: 'order-1',
    label: EEarnLabels.Borrow,
    protocol: 'aave',
    tags: ['loan'],
  },
};
const submitted = {
  status: 'submitted' as const,
  txId: '0xTX',
  destinationRecovery: recovery,
};
const reported = {
  orderId: 'order-1',
  networkId: 'evm--1',
  txId: '0xTX',
  status: EDecodedTxStatus.Pending,
  stakingLabel: EEarnLabels.Borrow,
  stakingProtocol: 'aave',
  stakingTags: ['loan'],
};

function detailOf(partial: Partial<IEarnServerOrderDetail>) {
  return {
    orderId: 'order-1',
    provider: 'aave',
    networkId: 'evm--1',
    action: 'borrow',
    status: 'created',
    ...partial,
  } as IEarnServerOrderDetail;
}

function makeService(funding: unknown = submitted, address = '0xowner') {
  const service = new ServiceStaking({
    backgroundApi: {
      serviceAccount: { getAccountAddressForApi: jest.fn(async () => address) },
    },
  });
  Reflect.set(service, 'earnFunding', {
    getFunding: jest.fn(async () => funding),
  });
  const detail = jest.spyOn(service, 'getEarnOrderDetail');
  const addEarnOrder = jest
    .spyOn(service, 'addEarnOrder')
    .mockResolvedValue({ localStatus: 'existing', remoteStatus: 'skipped' });
  return { service, detail, addEarnOrder };
}

// #99: a deposit recovered after a restart reports its order, checking the
// server first so the order is reported once and only with its transaction
describe('repairing the order of a recovered Earn deposit', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  beforeEach(() => {
    mockGetOrderByTxId.mockReset().mockResolvedValue(undefined);
    mockAddOrder.mockReset().mockResolvedValue(true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(['created', 'pending'] as const)(
    'reports the order once when the server has no transaction for it (%s)',
    async (status) => {
      const { service, detail, addEarnOrder } = makeService();
      detail.mockResolvedValue(detailOf({ status }));
      await expect(service.repairEarnFundingOrder('scope')).resolves.toBe(
        'reported',
      );
      expect(detail).toHaveBeenCalledWith({
        networkId: 'evm--1',
        accountId: 'account-1',
        orderId: 'order-1',
        expectedAccountAddress: '0xOwner',
      });
      expect(addEarnOrder).toHaveBeenCalledTimes(1);
      expect(addEarnOrder).toHaveBeenCalledWith(reported, {
        remoteSync: 'once',
        preserveExistingTx: true,
      });
    },
  );

  it('makes no request when this device already has the order', async () => {
    mockGetOrderByTxId.mockResolvedValue({ orderId: 'order-1' });
    const { service, detail, addEarnOrder } = makeService({
      ...submitted,
      status: 'funded',
      receivedAmount: '1',
    });
    await expect(service.repairEarnFundingOrder('scope')).resolves.toBe(
      'existing',
    );
    expect(detail).not.toHaveBeenCalled();
    expect(addEarnOrder).not.toHaveBeenCalled();
  });

  it('only records locally an order the server has with the same transaction', async () => {
    const { service, detail, addEarnOrder } = makeService();
    detail.mockResolvedValue(detailOf({ status: 'pending', txId: '0xtx' }));
    await expect(service.repairEarnFundingOrder('scope')).resolves.toBe(
      'local',
    );
    expect(mockAddOrder).toHaveBeenCalledWith(reported, {
      preserveExistingTx: true,
    });
    expect(addEarnOrder).not.toHaveBeenCalled();
  });

  it('never reports an order the server holds with another transaction', async () => {
    const { service, detail, addEarnOrder } = makeService();
    detail.mockResolvedValue(detailOf({ status: 'pending', txId: '0xother' }));
    await expect(service.repairEarnFundingOrder('scope')).resolves.toBe(
      'conflict',
    );
    expect(addEarnOrder).not.toHaveBeenCalled();
    expect(mockAddOrder).not.toHaveBeenCalled();
  });

  it.each([
    ['the lookup fails', submitted, '0xowner', 'fail'],
    ['the server names another order', submitted, '0xowner', 'mismatch'],
    ['the order is closed', submitted, '0xowner', 'closed'],
    ['the account changed', submitted, '0xother', 'created'],
    [
      'the record has no order',
      {
        ...submitted,
        destinationRecovery: { ...recovery, order: undefined },
      },
      '0xowner',
      'created',
    ],
    ['the send is unknown', { status: 'unknown' }, '0xowner', 'created'],
    // The chain may run the speed-up instead of the hash the record holds
    [
      'History replaced the transaction',
      { ...submitted, replacements: [{ txId: '0xSPED' }] },
      '0xowner',
      'created',
    ],
  ] as const)(
    'reports nothing when %s',
    async (_case, funding, address, server) => {
      const { service, detail, addEarnOrder } = makeService(funding, address);
      if (server === 'fail') detail.mockRejectedValue(new Error('offline'));
      else
        detail.mockResolvedValue(
          detailOf(
            server === 'mismatch'
              ? { orderId: 'order-2' }
              : { status: server === 'closed' ? 'failed' : 'created' },
          ),
        );
      await expect(service.repairEarnFundingOrder('scope')).resolves.toBe(
        'skipped',
      );
      expect(addEarnOrder).not.toHaveBeenCalled();
      expect(mockAddOrder).not.toHaveBeenCalled();
    },
  );

  it('repairs the order after a restart recovers the deposit transaction', async () => {
    const funding = { ...submitted };
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: {
          getAccountAddressForApi: jest.fn(async () => '0xowner'),
        },
        serviceSend: {
          resolveBroadcastAcceptanceFactByUuid: jest.fn(async () => ({
            status: 'accepted',
            uuid: 'uuid-1',
            accountId: 'account-1',
            networkId: 'evm--1',
            txid: '0xTX',
          })),
        },
      },
    });
    Reflect.set(service, 'earnFunding', {
      getDestinationRecoveryCandidate: jest.fn(async () => ({
        attemptId: 'attempt-1',
        recovery,
      })),
      recoverDestinationFunding: jest.fn(async () => ({
        applied: true,
        funding,
      })),
      getFunding: jest.fn(async () => funding),
    });
    const repair = jest
      .spyOn(service, 'repairEarnFundingOrder')
      .mockResolvedValue('reported');
    await expect(service.recoverEarnFundingDestination('scope')).resolves.toBe(
      funding,
    );
    expect(repair).toHaveBeenCalledWith('scope');
  });
});
