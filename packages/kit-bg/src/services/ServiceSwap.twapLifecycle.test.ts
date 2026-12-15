import { Interface } from '@ethersproject/abi';
import axios from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';

import ServiceSwap from './ServiceSwap';
import {
  COMPOSABLE_COW_ADDRESS,
  COW_TWAP_HANDLER_ADDRESS,
  buildSwapTwapOrderId,
  computeComposableCowOrderHash,
} from './swapTwap/swapTwapContract';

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

function buildRemoteOrder(
  order: ISwapTwapLocalOrder,
  twapState: ISwapTwapOrderState,
) {
  return {
    cowTwapHash: twapState.singleOrderHash,
    cowTwapSalt: order.twapSalt,
    cowTwapStaticInput: order.twapStaticInput,
    userAddress: order.userAddress,
    networkId: order.networkId,
    fromToken: order.fromToken,
    toToken: order.toToken,
    fromAmount: order.fromTokenAmount,
    createdAt: order.createdAt,
    txId: order.createTxId,
    twapState,
  };
}

function createService(initialOrders: ISwapTwapLocalOrder[] = []) {
  const ordersById = new Map(initialOrders.map((item) => [item.id, item]));
  const client = axios.create();
  const post = jest.spyOn(client, 'post');
  const getDelegationCode = jest.fn().mockResolvedValue('0x');
  const getOrders = jest.fn(async () => Array.from(ordersById.values()));
  const patchOrder = jest.fn(
    async (
      id: string,
      patch:
        | Partial<ISwapTwapLocalOrder>
        | ((
            existing: ISwapTwapLocalOrder,
          ) => Partial<ISwapTwapLocalOrder> | undefined),
    ) => {
      const existing = ordersById.get(id);
      if (!existing) return undefined;
      const resolved = typeof patch === 'function' ? patch(existing) : patch;
      if (!resolved) return existing;
      const updated = { ...existing, ...resolved, id };
      ordersById.set(id, updated);
      return updated;
    },
  );
  const service = new ServiceSwap({
    backgroundApi: {
      serviceAccount: {
        getAccountDeviceSafe: jest.fn().mockResolvedValue(undefined),
      },
      serviceApproval: { getDelegationCode },
      serviceAccountProfile: {
        _getWalletTypeHeader: jest
          .fn()
          .mockResolvedValue({ 'X-OneKey-Wallet-Type': 'hd' }),
      },
      simpleDb: {
        swapTwapOrders: {
          getOrders,
          getOrder: jest.fn(async (id: string) => ordersById.get(id)),
          upsertOrder: jest.fn(async (order: ISwapTwapLocalOrder) => {
            ordersById.set(order.id, order);
          }),
          deleteOrder: jest.fn(async (id: string) => {
            ordersById.delete(id);
          }),
          patchOrder,
        },
      },
    },
  });
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, post, patchOrder, ordersById, getDelegationCode };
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

  it('sends the list hash to /swap/v1/cancel-twap-orders and supports silent fee estimation', async () => {
    const expectedHash = computeComposableCowOrderHash({
      twapSalt: TWAP_SALT,
      twapStaticInput: '0xdeadbeef',
    });
    const order = buildOrder({
      lastState: buildServerState({
        singleOrderHash: expectedHash,
        active: true,
        status: ESwapTwapOrderStatus.OPEN,
      }),
    });
    const { service, post } = createService([order]);
    const validRemoveTx = {
      to: COMPOSABLE_COW_ADDRESS,
      value: '0',
      data: composableCowIface.encodeFunctionData('remove', [expectedHash]),
    };
    post.mockResolvedValueOnce({
      data: { code: 0, data: { tx: validRemoveTx } },
    });

    const tx = await service.buildTwapRemoveTx(order, {
      autoHandleError: false,
    });
    expect(tx).toEqual(validRemoveTx);
    expect(post).toHaveBeenCalledWith('/swap/v1/cancel-twap-orders', {
      networkId: 'evm--1',
      userAddress: USER_ADDRESS,
      provider: SWAP_TWAP_PROVIDER,
      cowTwapHash: expectedHash,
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

  it('loads TWAP orders from the list and uses each item state', async () => {
    const state = buildServerState({
      status: ESwapTwapOrderStatus.OPEN,
      active: true,
      parts: buildServerState().parts.map((part) => ({
        ...part,
        status: ESwapTwapPartStatus.PENDING,
      })),
    });
    const order = buildOrder({ cowTwapHash: state.singleOrderHash });
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({
      data: { code: 0, data: [buildRemoteOrder(order, state)] },
    });

    const [refreshed] = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    expect(post).toHaveBeenCalledWith('/swap/v1/twap-orders', {
      userAddress: USER_ADDRESS,
      networkId: undefined,
      provider: SWAP_TWAP_PROVIDER,
    });
    expect(refreshed?.cowTwapHash).toBe(state.singleOrderHash);
    expect(refreshed?.lastState?.status).toBe(ESwapTwapOrderStatus.OPEN);
    expect(refreshed?.lastState?.parts.map((part) => part.status)).toEqual([
      ESwapTwapPartStatus.PENDING,
      ESwapTwapPartStatus.PENDING,
    ]);
  });

  it('uses the active status returned on the list item', async () => {
    const activeState = buildServerState({
      active: true,
      status: ESwapTwapOrderStatus.OPEN,
      parts: buildServerState().parts.map((part, idx) => ({
        ...part,
        status:
          idx === 0 ? ESwapTwapPartStatus.OPEN : ESwapTwapPartStatus.PENDING,
      })),
    });
    const order = buildOrder({ cowTwapHash: activeState.singleOrderHash });
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({
      data: { code: 0, data: [buildRemoteOrder(order, activeState)] },
    });

    const [recovered] = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(recovered?.everActiveOnChain).toBe(true);
    expect(recovered?.lastState?.status).toBe(ESwapTwapOrderStatus.OPEN);
  });

  it('returns cancelled status from the list for every order', async () => {
    const firstState = buildServerState();
    const secondState = buildServerState({
      singleOrderHash: `0x${'99'.repeat(32)}`,
    });
    const firstOrder = buildOrder({
      id: buildSwapTwapOrderId({
        networkId: 'evm--1',
        userAddress: USER_ADDRESS,
        singleOrderHash: firstState.singleOrderHash,
      }),
      cancelTxId: CANCEL_TX_ID,
      cowTwapHash: firstState.singleOrderHash,
    });
    const secondOrder = buildOrder({
      id: `0x${'99'.repeat(32)}`,
      twapSalt: `0x${'99'.repeat(32)}`,
      cowTwapHash: secondState.singleOrderHash,
    });
    const { service, post } = createService([firstOrder, secondOrder]);
    post.mockResolvedValue({
      data: {
        code: 0,
        data: [
          buildRemoteOrder(firstOrder, firstState),
          buildRemoteOrder(secondOrder, secondState),
        ],
      },
    });

    const refreshed = await service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });

    expect(
      refreshed.find((item) => item.cowTwapHash === firstState.singleOrderHash)
        ?.lastState?.status,
    ).toBe(ESwapTwapOrderStatus.CANCELLED);
    expect(
      refreshed.find((item) => item.cowTwapHash === secondState.singleOrderHash)
        ?.lastState?.status,
    ).toBe(ESwapTwapOrderStatus.CANCELLED);
    expect(
      refreshed.find((item) => item.cowTwapHash === firstState.singleOrderHash)
        ?.cancelTxId,
    ).toBe(CANCEL_TX_ID);
  });

  it('rejects remove calldata whose decoded hash does not match the selected order tuple hash', async () => {
    const order = buildOrder();
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({
      data: {
        code: 0,
        data: {
          tx: {
            to: COMPOSABLE_COW_ADDRESS,
            value: '0',
            data: composableCowIface.encodeFunctionData('remove', [
              `0x${'ff'.repeat(32)}`,
            ]),
          },
        },
      },
    });

    await expect(
      service.buildTwapRemoveTx(order, { autoHandleError: false }),
    ).rejects.toThrow(/hash|remove/i);
  });

  it('rejects quotes with untrusted allowanceTarget, mismatched buy token, or spoofed native wrapper', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const getSpy = jest.spyOn(client, 'get');

    const usdc = buildOrder().fromToken;
    const weth = buildOrder().toToken;
    const nativeEth = {
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    };

    // 1. Spoofed spender
    getSpy.mockResolvedValueOnce({
      data: {
        code: 0,
        data: [
          {
            info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
            fromTokenInfo: usdc,
            toTokenInfo: weth,
            fromAmount: '3',
            toAmount: '0.002',
            allowanceResult: {
              allowanceTarget: '0x2222222222222222222222222222222222222222',
              amount: '3',
            },
          },
        ],
      },
    });
    await expect(
      service.fetchTwapQuote({
        fromToken: usdc,
        toToken: weth,
        fromTokenAmount: '3',
        userAddress: USER_ADDRESS,
        numberOfParts: 2,
        timeBetweenParts: 3600,
        priceProtectionPercent: 5,
      }),
    ).rejects.toThrow();

    // 2. Spoofed native wrap contract
    getSpy.mockResolvedValueOnce({
      data: {
        code: 0,
        data: [
          {
            info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
            fromTokenInfo: nativeEth,
            toTokenInfo: usdc,
            shouldWrappedToken: {
              networkId: 'evm--1',
              contractAddress: '0x3333333333333333333333333333333333333333',
              symbol: 'WETH',
              decimals: 18,
            },
          },
        ],
      },
    });
    await expect(
      service.fetchTwapQuote({
        fromToken: nativeEth,
        toToken: usdc,
        fromTokenAmount: '1',
        userAddress: USER_ADDRESS,
        numberOfParts: 2,
        timeBetweenParts: 3600,
        priceProtectionPercent: 5,
      }),
    ).rejects.toThrow();
  });

  it('does not overwrite a newly written cancelTxId when an earlier refresh finishes', async () => {
    const state = buildServerState({
      active: true,
      status: ESwapTwapOrderStatus.OPEN,
    });
    const orderId = buildSwapTwapOrderId({
      networkId: 'evm--1',
      userAddress: USER_ADDRESS,
      singleOrderHash: state.singleOrderHash,
    });
    const order = buildOrder({
      id: orderId,
      cowTwapHash: state.singleOrderHash,
    });
    const { service, post, ordersById } = createService([order]);
    let resolveState!: (value: unknown) => void;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveState = resolve;
        }),
    );

    const refreshPromise = service.refreshTwapOrders({
      userAddress: USER_ADDRESS,
    });
    await Promise.resolve();

    await service.markTwapOrderCancelSent({
      orderId,
      cancelTxId: CANCEL_TX_ID,
    });

    resolveState({
      data: {
        code: 0,
        data: [buildRemoteOrder(order, state)],
      },
    });
    const refreshed = await refreshPromise;

    expect(ordersById.get(orderId)?.cancelTxId).toBe(CANCEL_TX_ID);
    expect(refreshed[0]?.cancelTxId).toBe(CANCEL_TX_ID);
  });

  it('includes committed allowance of other open TWAP orders and uses the Poller spender', async () => {
    const existingOpenOrder = buildOrder({
      id: 'evm--1:user:order1',
      fromTokenAmount: '100',
      lastState: undefined,
    });
    const { service } = createService([existingOpenOrder]);

    const res = await service.computeTwapRequiredAllowance({
      networkId: 'evm--1',
      userAddress: USER_ADDRESS,
      tokenAddress: existingOpenOrder.fromToken.contractAddress,
      additionalSellAmount: '100',
    });

    expect(res).toEqual({
      spender: '0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3',
      retainedAmount: '100',
      requiredAmount: '200',
    });
  });

  function buildRegistrationParams() {
    const orderTemplate = buildOrder();
    const cowTwap = {
      numberOfParts: 2,
      timeBetweenParts: 3600,
      partSellAmount: '1500000',
      minPartLimit: '1000000000000000',
      totalSellAmount: '3000000',
      appDataHash: `0x${'cd'.repeat(32)}`,
      fullAppData: '{}',
    };
    return {
      sessionId: 'session-1',
      quote: {
        provider: SWAP_TWAP_PROVIDER,
        fromTokenInfo: orderTemplate.fromToken,
        toTokenInfo: orderTemplate.toToken,
        fromAmount: '3',
        toAmount: '0.002',
        quoteResultCtx: { cowTwap },
        raw: { quoteResultCtx: { cowTwap } },
      },
      fromToken: orderTemplate.fromToken,
      toToken: orderTemplate.toToken,
      fromTokenAmount: '3',
      numberOfParts: cowTwap.numberOfParts,
      timeBetweenParts: cowTwap.timeBetweenParts,
      priceProtectionPercent: 5,
      userAddress: USER_ADDRESS,
    };
  }

  it('passes account eligibility to build-tx and propagates a rejection without creating a draft', async () => {
    const { service, post, ordersById, getDelegationCode } = createService();
    const apiError = new OneKeyServerApiError({
      code: 422,
      message: 'Account not supported',
    });
    post.mockRejectedValueOnce(apiError);

    await expect(
      service.prepareTwapCreateRegistration(buildRegistrationParams()),
    ).rejects.toBe(apiError);
    expect(post).toHaveBeenCalledWith(
      '/swap/v1/build-tx',
      expect.objectContaining({
        userAddress: USER_ADDRESS,
        fromNetworkId: 'evm--1',
        provider: SWAP_TWAP_PROVIDER,
      }),
      { headers: { 'X-OneKey-Wallet-Type': 'hd' } },
    );
    expect(getDelegationCode).not.toHaveBeenCalled();
    expect(ordersById.size).toBe(0);
  });

  it('accepts a verified server build without a delegation lookup and reuses it on persistence retry', async () => {
    const { defaultAbiCoder } = await import('@ethersproject/abi');
    const fullIface = new Interface([
      'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
    ]);
    const params = buildRegistrationParams();
    const { cowTwap } = params.quote.quoteResultCtx;
    const staticInput = defaultAbiCoder.encode(
      [
        'tuple(address sellToken, address buyToken, address receiver, uint256 partSellAmount, uint256 minPartLimit, uint256 t0, uint256 n, uint256 t, uint256 span, bytes32 appData)',
      ],
      [
        {
          sellToken: params.fromToken.contractAddress,
          buyToken: params.toToken.contractAddress,
          receiver: USER_ADDRESS,
          partSellAmount: cowTwap.partSellAmount,
          minPartLimit: cowTwap.minPartLimit,
          t0: 1_796_800_000,
          n: 2,
          t: 3600,
          span: 0,
          appData: cowTwap.appDataHash,
        },
      ],
    );
    const createTx = {
      to: COMPOSABLE_COW_ADDRESS,
      value: '0',
      data: fullIface.encodeFunctionData('create', [
        {
          handler: COW_TWAP_HANDLER_ADDRESS,
          salt: TWAP_SALT,
          staticInput,
        },
        true,
      ]),
    };
    const { service, post, ordersById, getDelegationCode } = createService();
    post.mockResolvedValueOnce({
      data: {
        code: 0,
        data: {
          tx: createTx,
          ctx: { twapSalt: TWAP_SALT, twapStaticInput: staticInput },
        },
      },
    });
    const prep1 = await service.prepareTwapCreateRegistration(params);
    expect(getDelegationCode).not.toHaveBeenCalled();
    expect(prep1.order.id).toContain(`evm--1:${USER_ADDRESS.toLowerCase()}:`);
    expect(prep1.order.isBroadcasted).toBe(false);

    // Simulate transient DB write failure AFTER tx broadcast.
    (
      service.backgroundApi.simpleDb.swapTwapOrders.upsertOrder as jest.Mock
    ).mockRejectedValueOnce(new Error('sqlite busy'));
    await expect(
      service.recordTwapCreateBroadcast({
        sessionId: 'session-1',
        createTxId: CREATE_TX_ID,
      }),
    ).rejects.toThrow('sqlite busy');

    // Retry reuses the same session & alreadyBroadcastTxId without calling /build-tx again.
    const prepRetry = await service.prepareTwapCreateRegistration(params);
    expect(post).toHaveBeenCalledTimes(1);
    expect(prepRetry.alreadyBroadcastTxId).toBe(CREATE_TX_ID);

    const finalized = await service.recordTwapCreateBroadcast({
      sessionId: 'session-1',
      createTxId: CREATE_TX_ID,
    });
    expect(finalized.isBroadcasted).toBe(true);
    expect(finalized.createTxId).toBe(CREATE_TX_ID);
    expect(ordersById.get(finalized.id)?.isBroadcasted).toBe(true);
  });
});
