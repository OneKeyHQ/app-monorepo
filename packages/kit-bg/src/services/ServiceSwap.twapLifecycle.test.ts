import { Interface } from '@ethersproject/abi';
import axios from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import ServiceSwap from './ServiceSwap';
import { COMPOSABLE_COW_ADDRESS } from './swapTwap/swapTwapContract';

const composableCowIface = new Interface([
  'function remove(bytes32 singleOrderHash)',
]);

const SINGLE_ORDER_HASH = `0x${'11'.repeat(32)}`;
const TWAP_SALT = `0x${'22'.repeat(32)}`;
const CREATE_TX_ID = `0x${'33'.repeat(32)}`;
const CANCEL_TX_ID = `0x${'44'.repeat(32)}`;
const USER_ADDRESS = '0x99f2c780ff000000000000000000000000000001';

function buildOrder(
  overrides: Partial<ISwapTwapLocalOrder> = {},
): ISwapTwapLocalOrder {
  return {
    id: TWAP_SALT,
    networkId: 'evm--1',
    userAddress: USER_ADDRESS,
    accountId: 'hd-1--m/44/60/0/0/0',
    twapSalt: TWAP_SALT,
    twapStaticInput: '0xdeadbeef',
    createTxId: CREATE_TX_ID,
    createdAt: Date.now(),
    fromToken: {
      networkId: 'evm--1',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
    },
    toToken: {
      networkId: 'evm--1',
      contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
      symbol: 'WETH',
      decimals: 18,
      isNative: false,
    },
    fromTokenAmount: '3',
    numberOfParts: 2,
    timeBetweenParts: 3600,
    priceProtectionPercent: 5,
    ...overrides,
  };
}

function buildServerState(
  overrides: Partial<ISwapTwapOrderState> = {},
): ISwapTwapOrderState {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    singleOrderHash: SINGLE_ORDER_HASH,
    active: false,
    status: ESwapTwapOrderStatus.CANCELLED,
    numberOfParts: 2,
    timeBetweenParts: 3600,
    filledParts: 0,
    totalSellAmount: '3000000',
    executedSellAmount: '0',
    executedBuyAmount: '0',
    partSellAmount: '1500000',
    minPartLimit: '1000000000000000',
    t0: nowSec,
    endTime: nowSec + 7200,
    sellToken: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    buyToken: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    receiver: USER_ADDRESS,
    parts: [
      {
        index: 1,
        validFrom: nowSec,
        validTo: nowSec + 3599,
        orderUid: `0x${'aa'.repeat(56)}`,
        status: ESwapTwapPartStatus.CANCELLED,
        sellAmount: '1500000',
        buyAmount: '1000000000000000',
        executedSellAmount: '0',
        executedBuyAmount: '0',
      },
      {
        index: 2,
        validFrom: nowSec + 3600,
        validTo: nowSec + 7199,
        orderUid: `0x${'bb'.repeat(56)}`,
        status: ESwapTwapPartStatus.CANCELLED,
        sellAmount: '1500000',
        buyAmount: '1000000000000000',
        executedSellAmount: '0',
        executedBuyAmount: '0',
      },
    ],
    ...overrides,
  };
}

function createService(initialOrders: ISwapTwapLocalOrder[] = []) {
  const ordersById = new Map(initialOrders.map((item) => [item.id, item]));
  const client = axios.create();
  const post = jest.spyOn(client, 'post');
  const getOrders = jest.fn(async () => Array.from(ordersById.values()));
  const patchOrder = jest.fn(
    async (id: string, patch: Partial<ISwapTwapLocalOrder>) => {
      const existing = ordersById.get(id);
      if (!existing) return undefined;
      const updated = { ...existing, ...patch, id };
      ordersById.set(id, updated);
      return updated;
    },
  );
  const service = new ServiceSwap({
    backgroundApi: {
      simpleDb: {
        swapTwapOrders: {
          getOrders,
          patchOrder,
        },
      },
    },
  });
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, post, patchOrder, ordersById };
}

describe('ServiceSwap TWAP cancel DTO and on-chain create lifecycle', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends a non-empty orderIds to /swap/v1/cancel-limit-orders and supports silent fee estimation', async () => {
    const order = buildOrder({
      lastState: buildServerState({
        active: true,
        status: ESwapTwapOrderStatus.OPEN,
      }),
    });
    const { service, post } = createService([order]);
    const validRemoveTx = {
      to: COMPOSABLE_COW_ADDRESS,
      value: '0',
      data: composableCowIface.encodeFunctionData('remove', [
        SINGLE_ORDER_HASH,
      ]),
    };
    post.mockResolvedValueOnce({
      data: { code: 0, data: { tx: validRemoveTx } },
    });

    const tx = await service.buildTwapRemoveTx(order, {
      autoHandleError: false,
    });
    expect(tx).toEqual(validRemoveTx);
    expect(post).toHaveBeenCalledWith('/swap/v1/cancel-limit-orders', {
      networkId: 'evm--1',
      userAddress: USER_ADDRESS,
      provider: SWAP_TWAP_PROVIDER,
      orderIds: SINGLE_ORDER_HASH,
      twapSalt: TWAP_SALT,
      twapStaticInput: '0xdeadbeef',
    });

    const apiError = new OneKeyServerApiError({
      code: 422,
      message: '422: 无效参数',
      autoToast: true,
    });
    post.mockRejectedValueOnce(apiError);
    await expect(
      service.buildTwapRemoveTx(order, { autoHandleError: false }),
    ).rejects.toBe(apiError);
    expect(apiError).toMatchObject({ autoToast: false });
  });

  it('keeps a newly created TWAP order OPEN while its create tx is still pending in mempool', async () => {
    const order = buildOrder({ createTxStatus: ESwapTxHistoryStatus.PENDING });
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({
      data: { code: 0, data: buildServerState() },
    });
    jest
      .spyOn(service, 'fetchTxState')
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.PENDING });

    const [refreshed] = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    expect(refreshed?.createTxStatus).toBe(ESwapTxHistoryStatus.PENDING);
    expect(refreshed?.lastState?.status).toBe(ESwapTwapOrderStatus.OPEN);
    expect(refreshed?.lastState?.parts.map((part) => part.status)).toEqual([
      ESwapTwapPartStatus.PENDING,
      ESwapTwapPartStatus.PENDING,
    ]);
  });

  it('self-heals an order that was falsely saved as cancelled before its create tx mined on-chain', async () => {
    const poisonedOrder = buildOrder({
      lastState: buildServerState({
        active: false,
        status: ESwapTwapOrderStatus.CANCELLED,
      }),
    });
    const { service, post } = createService([poisonedOrder]);
    const activeState = buildServerState({
      active: true,
      status: ESwapTwapOrderStatus.OPEN,
      parts: buildServerState().parts.map((part, idx) => ({
        ...part,
        status:
          idx === 0 ? ESwapTwapPartStatus.OPEN : ESwapTwapPartStatus.PENDING,
      })),
    });
    post.mockResolvedValueOnce({
      data: { code: 0, data: activeState },
    });

    const [recovered] = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(recovered?.everActiveOnChain).toBe(true);
    expect(recovered?.createTxStatus).toBe(ESwapTxHistoryStatus.SUCCESS);
    expect(recovered?.lastState?.status).toBe(ESwapTwapOrderStatus.OPEN);
  });

  it('preserves cancelled status when the user explicitly sent cancelTxId or createTx failed on-chain', async () => {
    const userCancelledOrder = buildOrder({
      cancelTxId: CANCEL_TX_ID,
      everActiveOnChain: true,
    });
    const revertedCreateOrder = buildOrder({
      id: `0x${'99'.repeat(32)}`,
      twapSalt: `0x${'99'.repeat(32)}`,
    });
    const { service, post } = createService([
      userCancelledOrder,
      revertedCreateOrder,
    ]);
    post.mockResolvedValue({
      data: { code: 0, data: buildServerState() },
    });
    jest
      .spyOn(service, 'fetchTxState')
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.FAILED });

    const refreshed = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    const first = refreshed.find((item) => item.id === userCancelledOrder.id);
    const second = refreshed.find((item) => item.id === revertedCreateOrder.id);
    expect(first?.lastState?.status).toBe(ESwapTwapOrderStatus.CANCELLED);
    expect(second?.createTxStatus).toBe(ESwapTxHistoryStatus.FAILED);
    expect(second?.lastState?.status).toBe(ESwapTwapOrderStatus.CANCELLED);
  });
});
