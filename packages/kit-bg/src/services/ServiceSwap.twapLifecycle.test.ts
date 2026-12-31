import { Interface, defaultAbiCoder } from '@ethersproject/abi';
import { AddressZero, HashZero } from '@ethersproject/constants';
import axios from 'axios';

import { ethers } from '@onekeyhq/core/src/chains/evm/sdkEvm/ethers';
import {
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
import { createSwapReviewSigningFailure } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  applySwapTwapTerms,
  getSwapTwapTradeAgainPrefill,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import { SimpleDbEntityLocalHistory } from '../dbs/simple/entity/SimpleDbEntityLocalHistory';
import { settingsAtom } from '../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../states/jotai/jotaiStorage';
import { vaultFactory } from '../vaults/factory';
import EvmVault from '../vaults/impls/evm/Vault';

import ServiceSwap from './ServiceSwap';
import {
  COMPOSABLE_COW_ADDRESS,
  COW_SHED_FACTORY_ADDRESS,
  COW_TWAP_HANDLER_ADDRESS,
  EVM_NATIVE_TOKEN_ADDRESS,
  buildSwapTwapOrderId,
  computeComposableCowOrderHash,
  getTwapShed,
} from './swapTwap/swapTwapContract';
import {
  assertUnusedTwapSchedule,
  getTwapScheduleRead,
  readTwapCreateReceipt,
  readTwapRevokeEpoch,
  verifyTwapOrder,
} from './swapTwap/swapTwapProof';

const composableCowIface = new Interface([
  'function remove(bytes32 singleOrderHash)',
]);

const SINGLE_ORDER_HASH = `0x${'11'.repeat(32)}`;
const TWAP_SALT = `0x${'22'.repeat(32)}`;
const CREATE_TX_ID = `0x${'33'.repeat(32)}`;
const CANCEL_TX_ID = `0x${'44'.repeat(32)}`;
const USER_ADDRESS = '0x99f2c780ff000000000000000000000000000001';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';

function quoteEvents(...quotes: Record<string, unknown>[]) {
  const frames = [
    { totalQuoteCount: quotes.length, eventId: 'twap-event' },
    ...quotes.map((quote) => ({ data: [quote] })),
  ];
  return {
    data: frames
      .map((frame) => `data: ${JSON.stringify(frame)}\n\n\n`)
      .join(''),
  };
}

const uint256 = (value: number) => `0x${value.toString(16).padStart(64, '0')}`;

function buildOrder(
  overrides: Partial<ISwapTwapLocalOrder> = {},
): ISwapTwapLocalOrder {
  return {
    id: buildSwapTwapOrderId({
      networkId: 'evm--1',
      userAddress: USER_ADDRESS,
      singleOrderHash: overrides.cowTwapHash ?? SINGLE_ORDER_HASH,
    }),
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

function flatOrder(hash = SINGLE_ORDER_HASH) {
  const order = buildOrder();
  return {
    cowTwapHash: hash,
    networkId: order.networkId,
    userAddress: order.userAddress,
    fromToken: order.fromToken,
    toToken: order.toToken,
    fromAmount: '12000000',
    createdAt: order.createdAt,
    txId: order.createTxId,
    status: ESwapTwapOrderStatus.OPEN,
    active: true,
    numberOfParts: 2,
    timeBetweenParts: 3600,
    partSellAmount: '6000000',
    minPartLimit: '1000000000000000',
    t0: 1000,
    endTime: 8200,
    executedSellAmount: '0',
    executedBuyAmount: '0',
    filledParts: 0,
    receiver: USER_ADDRESS,
  };
}

function verifiedOrder(
  stateOverrides: Partial<ISwapTwapOrderState> = {},
  orderOverrides: Partial<ISwapTwapLocalOrder> = {},
) {
  const state = buildServerState({
    active: true,
    status: ESwapTwapOrderStatus.OPEN,
    t0: 1000,
    endTime: 8200,
    ...stateOverrides,
  });
  const twapStaticInput = defaultAbiCoder.encode(
    [
      'tuple(address,address,address,uint256,uint256,uint256,uint256,uint256,uint256,bytes32)',
    ],
    [
      [
        state.sellToken,
        state.buyToken,
        state.receiver,
        state.partSellAmount,
        state.minPartLimit,
        state.t0,
        state.numberOfParts,
        state.timeBetweenParts,
        0,
        SINGLE_ORDER_HASH,
      ],
    ],
  );
  const cowTwapHash = computeComposableCowOrderHash({
    twapSalt: TWAP_SALT,
    twapStaticInput,
  });
  return buildOrder({
    twapStaticInput,
    cowTwapHash,
    allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
    lastState: { ...state, singleOrderHash: cowTwapHash },
    ...orderOverrides,
  });
}

function createReceipt(order: ISwapTwapLocalOrder, owner = USER_ADDRESS) {
  const events = new Interface([
    'event ConditionalOrderCreated(address indexed owner, (address handler, bytes32 salt, bytes staticInput) params)',
  ]);
  const log = events.encodeEventLog(
    events.getEvent('ConditionalOrderCreated'),
    [owner, [COW_TWAP_HANDLER_ADDRESS, order.twapSalt, order.twapStaticInput]],
  );
  return {
    from: USER_ADDRESS,
    to: COMPOSABLE_COW_ADDRESS,
    status: '0x1',
    transactionHash: CREATE_TX_ID,
    logs: [{ address: COMPOSABLE_COW_ADDRESS, ...log }],
  };
}

function createService(initialOrders: ISwapTwapLocalOrder[] = []) {
  const ordersById = new Map(initialOrders.map((item) => [item.id, item]));
  const client = axios.create();
  const post = jest.spyOn(client, 'post');
  const getDelegationCode = jest.fn().mockResolvedValue('0x');
  const getBroadcastRecord = jest.fn();
  const historyStorage = createMemoryStorage(null);
  const localHistory = new SimpleDbEntityLocalHistory();
  Object.assign(localHistory, { appStorage: historyStorage });
  const getAccountAddressForApi = jest.fn().mockResolvedValue(USER_ADDRESS);
  const getOrders = jest.fn(
    async ({
      networkId,
      userAddress,
      includeDrafts,
    }: Parameters<ServiceSwap['getTwapOrders']>[0]) =>
      Array.from(ordersById.values()).filter(
        (item) =>
          (!networkId || item.networkId === networkId) &&
          item.userAddress.toLowerCase() === userAddress.toLowerCase() &&
          (includeDrafts || item.isBroadcasted !== false),
      ),
  );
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
  const proxyRPCCall = jest.fn(
    async ({ request }: { request: { params: unknown[] } }) => {
      const call = request.params[0] as { to?: string; data?: string };
      // decimals()
      return call.data === '0x313ce567'
        ? [uint256(call.to === USDC ? 6 : 18)]
        : [null];
    },
  ) as jest.Mock;
  const service = new ServiceSwap({
    backgroundApi: {
      serviceDApp: { proxyRPCCall },
      serviceAccount: {
        getAccountAddressForApi,
        getAccountXpub: jest.fn().mockResolvedValue(''),
        getAccountDeviceSafe: jest.fn().mockResolvedValue(undefined),
      },
      serviceApproval: { getDelegationCode },
      serviceAccountProfile: {
        _getWalletTypeHeader: jest
          .fn()
          .mockResolvedValue({ 'X-OneKey-Wallet-Type': 'hd' }),
      },
      simpleDb: {
        broadcastRecords: { getRecord: getBroadcastRecord },
        localHistory,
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
  return {
    client,
    service,
    post,
    proxyRPCCall,
    patchOrder,
    ordersById,
    getDelegationCode,
    getBroadcastRecord,
    localHistory,
    historyStorage,
    getAccountAddressForApi,
  };
}

describe('ServiceSwap TWAP cancel DTO and on-chain create lifecycle', () => {
  const scope = { userAddress: USER_ADDRESS };

  const detailScope = {
    ...scope,
    networkId: 'evm--1',
    cowTwapHash: SINGLE_ORDER_HASH,
  };

  function partsWithSkippedWindow(summary: ReturnType<typeof flatOrder>) {
    return buildServerState().parts.map((part, index) => ({
      ...part,
      status: index ? ESwapTwapPartStatus.PENDING : ESwapTwapPartStatus.SKIPPED,
      sellAmount: summary.partSellAmount,
      validFrom: summary.t0 + index * summary.timeBetweenParts,
      validTo: summary.t0 + (index + 1) * summary.timeBetweenParts - 1,
    }));
  }

  it('fetches just the selected TWAP and retains its parts and sibling allowance on list refresh', async () => {
    const { service, post } = createService();
    const summary = {
      ...flatOrder(),
      skippedParts: 1,
      hasPartActivity: true,
      fundingWindows: [
        {
          index: 2,
          validFrom: 4600,
          validTo: 8199,
          sellAmount: '6000000',
          executedSellAmount: '0',
        },
      ],
    };
    const sibling = flatOrder(`0x${'f1'.repeat(32)}`);
    const parts = partsWithSkippedWindow(summary);
    const list = { data: { code: 0, data: [summary, sibling] } };
    post
      .mockResolvedValueOnce(list)
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            ...summary,
            orderId: 'server-id',
            parts: parts.toReversed(),
          },
        },
      })
      .mockResolvedValueOnce(list);
    const orders = await service.refreshTwapOrders(scope);
    const selected = (row: ISwapTwapLocalOrder) =>
      row.cowTwapHash === SINGLE_ORDER_HASH;
    expect(orders.find(selected)?.lastState).toMatchObject({
      skippedParts: 1,
      hasPartActivity: true,
      fundingWindows: summary.fundingWindows,
      parts: [],
    });
    const [detail, duplicate] = await Promise.all([
      service.refreshTwapOrders(detailScope),
      service.refreshTwapOrders(detailScope),
    ]);
    expect(post).toHaveBeenNthCalledWith(2, '/swap/v1/twap-order-detail', {
      ...detailScope,
      provider: SWAP_TWAP_PROVIDER,
    });
    expect(post).toHaveBeenCalledTimes(2);
    expect(duplicate).toEqual(detail);
    expect(detail).toHaveLength(2);
    const refreshed = await service.refreshTwapOrders(scope);
    expect(refreshed.find(selected)).toMatchObject({
      swapOrderId: 'server-id',
      lastState: { parts },
    });
    expect(
      refreshed.find((row) => row.cowTwapHash === sibling.cowTwapHash)
        ?.lastState?.parts,
    ).toEqual([]);
    // The detail can describe skipped windows solely through its parts.
    const detailOnly = {
      ...flatOrder(),
      parts: parts.map((part) => ({ ...part, orderUid: '' })),
    };
    post.mockResolvedValueOnce({ data: { code: 0, data: detailOnly } });
    const updated = await service.refreshTwapOrders(detailScope);
    expect(updated.find(selected)?.lastState?.parts).toEqual(detailOnly.parts);
    post.mockResolvedValueOnce(list);
    const sameProgress = await service.refreshTwapOrders(scope);
    expect(sameProgress.find(selected)?.lastState?.parts).toEqual(
      detailOnly.parts,
    );
    // Older summaries must not reopen a skipped window or discard newer details.
    post.mockResolvedValueOnce({
      data: { code: 0, data: [{ ...summary, skippedParts: 0 }] },
    });
    const stale = await service.refreshTwapOrders(scope);
    expect(stale.find(selected)?.lastState?.parts).toEqual(detailOnly.parts);
  });

  it('rejects missing, partial or mismatched detail without replacing a cached fill', async () => {
    const { service, post } = createService();
    const parts = buildServerState().parts;
    const row = { ...flatOrder(), parts };
    post.mockResolvedValueOnce({ data: { code: 0, data: row } });
    const cached = await service.refreshTwapOrders(detailScope);
    for (const data of [
      null,
      { ...row, parts: [] },
      { ...row, parts: [parts[0]] },
      { ...row, parts: [parts[0], parts[0]] },
      { ...row, executedSellAmount: 'bad' },
      { ...row, executedSellAmount: '12000001' },
      { ...row, cowTwapHash: `0x${'fe'.repeat(32)}` },
      { ...row, userAddress: `0x${'ee'.repeat(20)}` },
      { ...row, networkId: 'evm--42161' },
    ]) {
      post.mockResolvedValueOnce({ data: { code: 0, data } });
      await expect(service.refreshTwapOrders(detailScope)).rejects.toThrow();
      expect(await service.getTwapOrders(scope)).toEqual(cached);
    }
  });

  it('rejects non-EVM TWAP owners before sending a request', async () => {
    const { service, post } = createService();
    post.mockResolvedValue({ data: { code: 0, data: [] } });
    await expect(
      service.refreshTwapOrders({ userAddress: `4${'a'.repeat(94)}` }),
    ).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it('only turns off the recipient that still owns the shared switch in background', async () => {
    globalJotaiStorageReadyHandler.resolveReady(true);
    const { service } = createService();
    const initial = await settingsAtom.get();
    try {
      await service.selectSwapRecipient('first');
      const stale = await settingsAtom.get();
      expect(stale.swapToAnotherAccountSwitchOn).toBe(true);
      await service.selectSwapRecipient('second');
      // A third window saves slippage before it receives the new selection.
      const updated = { ...stale, swapSlippagePercentageCustomValue: 7 };
      await settingsAtom.set(updated);
      await service.clearSwapRecipientSelection('first');
      expect(await settingsAtom.get()).toBe(updated);
      await service.clearSwapRecipientSelection('second');
      expect(await settingsAtom.get()).toEqual({
        ...updated,
        swapToAnotherAccountSwitchOn: false,
      });
    } finally {
      await settingsAtom.set(initial);
    }
  });

  const attempt = {
    uuid: 'wrap-id',
    accountId: 'hd-1--evm--1',
    networkId: 'evm--1',
  };
  const signedWrap = {
    rawTx: '0x1234',
    txid: '0x56570de287d73cd1cb6092bb8fdee6173974955fdef345ae579ee9f475ea7432',
  };
  function wrapService() {
    const fixture = createService();
    jest.spyOn(vaultFactory, 'getVault').mockResolvedValue(
      new EvmVault({
        accountId: attempt.accountId,
        networkId: attempt.networkId,
        backgroundApi: fixture.service.backgroundApi,
      }),
    );
    return fixture;
  }

  it('recovers even an unacknowledged wrap hash and refuses unrelated or unreadable records', async () => {
    const { service, getBroadcastRecord } = wrapService();
    const read = () => service.getTwapWrapAttemptTxId(attempt);
    await expect(read()).resolves.toBeUndefined();
    const record = {
      ...attempt,
      signedTx: signedWrap,
      isBroadcast: false,
    };
    getBroadcastRecord
      .mockResolvedValueOnce(record)
      .mockResolvedValueOnce({ ...record, accountId: 'hd-2--evm--1' })
      .mockResolvedValueOnce({ ...record, networkId: 'evm--8453' })
      .mockResolvedValueOnce({ ...record, signedTx: {} })
      .mockResolvedValueOnce({
        ...record,
        signedTx: { ...signedWrap, txid: CREATE_TX_ID },
      })
      .mockRejectedValueOnce(new Error('Unavailable'));
    await expect(read()).resolves.toBe(signedWrap.txid);
    await expect(read()).rejects.toThrow();
    await expect(read()).rejects.toThrow();
    await expect(read()).rejects.toThrow();
    await expect(read()).rejects.toThrow();
    await expect(read()).rejects.toThrow('Unavailable');
  });

  it('only accepts a mined wrap receipt matching the submitted transaction', async () => {
    const { service, getBroadcastRecord, proxyRPCCall } = wrapService();
    const record = { ...attempt, signedTx: signedWrap, isBroadcast: true };
    const read = () =>
      service.fetchTwapWrapReceipt({
        ...attempt,
        txId: signedWrap.txid,
        amount: '1',
        userAddress: USER_ADDRESS,
      });
    const receipt = {
      transactionHash: signedWrap.txid,
      from: USER_ADDRESS,
      to: WETH,
      blockHash: SINGLE_ORDER_HASH,
      blockNumber: '0x12',
      status: '0x0',
    };
    // A matching sender and wrapper alone cannot authorize a second deposit.
    proxyRPCCall.mockResolvedValue([receipt]);
    await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    getBroadcastRecord.mockResolvedValue({
      ...record,
      signedTx: { ...signedWrap, rawTx: '0x5678' },
    });
    await expect(read()).rejects.toThrow();
    getBroadcastRecord.mockResolvedValue(record);
    proxyRPCCall.mockResolvedValueOnce([
      { ...receipt, transactionHash: CANCEL_TX_ID },
    ]);
    await expect(
      service.fetchTwapWrapReceipt({
        ...attempt,
        userAddress: USER_ADDRESS,
        amount: '1',
        txId: CANCEL_TX_ID,
      }),
    ).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    for (const invalid of [
      null,
      {},
      { ...receipt, status: '0x2' },
      { ...receipt, blockHash: null },
      { ...receipt, blockHash: `0x${'0'.repeat(64)}` },
      { ...receipt, blockNumber: '0x0' },
      { ...receipt, transactionHash: CANCEL_TX_ID },
      { ...receipt, to: USDC },
      { ...receipt, from: USDC, status: '0x1' },
    ]) {
      proxyRPCCall.mockResolvedValueOnce([invalid]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    }
    proxyRPCCall
      .mockResolvedValueOnce([receipt])
      .mockResolvedValueOnce([{ ...receipt, status: '0x1' }])
      .mockResolvedValueOnce([null]);
    // Wallet may have submitted the signed deposit and then falsely reported
    // a revert. The hash authenticates the bytes, not the node's verdict.
    await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    expect(proxyRPCCall).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        request: expect.objectContaining({
          method: 'eth_getTransactionReceipt',
          params: [signedWrap.txid],
        }),
      }),
    );
  });

  describe('native wrap speed-ups', () => {
    const value = '0xde0b6b3a7640000';
    const data = `0xd0e30db0${defaultAbiCoder.encode(['uint256'], [value]).slice(2)}`;
    // Synthetic signature bytes and a recovered test address. No wallet or private key.
    const rawTx = ethers.utils.serializeTransaction(
      {
        chainId: 1,
        nonce: 42,
        to: WETH,
        data,
        value,
        gasLimit: 60_000,
        gasPrice: 1,
      },
      { r: '0x01', s: '0x02', v: 27 },
    );
    const { from, hash } = ethers.utils.parseTransaction(rawTx);
    if (!from || !hash) throw new OneKeyLocalError('Invalid wrap fixture');
    const request = { ...attempt, userAddress: from, txId: hash, amount: '1' };
    const hashes = [hash, CREATE_TX_ID, CANCEL_TX_ID];
    const historyScope = {
      networkId: attempt.networkId,
      accountAddress: from,
      xpub: '',
    };
    const ids = hashes.map((txid) =>
      accountUtils.buildLocalHistoryId({ ...historyScope, txid }),
    );

    async function speedUp(minedIndex = 2, replacementCount = 2) {
      const {
        service,
        proxyRPCCall,
        getBroadcastRecord,
        getAccountAddressForApi,
        localHistory,
        historyStorage,
      } = wrapService();
      const rows = hashes.map(
        (txid, index): IAccountHistoryTx => ({
          id: ids[index],
          isLocalCreated: true,
          replacedPrevId: ids[index - 1],
          replacedType: index ? EReplaceTxType.SpeedUp : undefined,
          decodedTx: {
            owner: request.userAddress,
            signer: request.userAddress,
            status: EDecodedTxStatus.Pending,
            actions: [],
            extraInfo: null,
            accountId: attempt.accountId,
            networkId: attempt.networkId,
            txid,
            nonce: 42,
          },
        }),
      );
      getAccountAddressForApi.mockResolvedValue(from);
      getBroadcastRecord.mockResolvedValue({
        ...attempt,
        signedTx: { rawTx, txid: hash },
        isBroadcast: true,
      });
      const save = (row: IAccountHistoryTx) =>
        localHistory.saveLocalHistoryPendingTxs({
          ...historyScope,
          txs: [row],
        });
      // ServiceHistory drops the old pending row without persisting it in
      // confirmed history. Only the newest row and its predecessor ID remain.
      for (const [index, row] of rows
        .slice(0, replacementCount + 1)
        .entries()) {
        const prev = rows[index - 1];
        if (prev) {
          prev.decodedTx.status = EDecodedTxStatus.Dropped;
          prev.replacedNextId = row.id;
          await localHistory.batchUpdateLocalHistoryTxs([
            { ...historyScope, confirmedTxs: [prev] },
          ]);
        }
        await save(row);
      }
      const mined = hashes[minedIndex];
      const block = {
        from,
        to: WETH,
        blockHash: SINGLE_ORDER_HASH,
        blockNumber: '0x12',
      };
      const receipt = { ...block, transactionHash: mined, status: '0x1' };
      const transaction = {
        ...block,
        hash: mined,
        chainId: '0x1',
        nonce: '0x2a',
        input: data,
        value,
      };
      const responses = new Map<string, unknown>([
        ['eth_getTransactionReceipt', receipt],
        ['eth_getTransactionByHash', transaction],
      ]);
      proxyRPCCall.mockImplementation(
        async ({
          request: rpc,
        }: {
          request: { method: string; params: unknown[] };
        }) => {
          if (!responses.has(rpc.method)) {
            throw new OneKeyLocalError('Unexpected RPC');
          }
          return [rpc.params[0] === mined ? responses.get(rpc.method) : null];
        },
      );
      return {
        read: () => service.fetchTwapWrapReceipt(request),
        unacknowledged: () =>
          getBroadcastRecord.mockResolvedValue({
            ...attempt,
            signedTx: { rawTx, txid: hash },
            isBroadcast: false,
          }),
        proxyRPCCall,
        rows,
        receipt,
        transaction,
        responses,
        localHistory,
        historyStorage,
        save,
        getBroadcastRecord,
      };
    }

    it('checks the original transaction body even without a local record', async () => {
      const { read, transaction, getBroadcastRecord, responses } =
        await speedUp(0);
      getBroadcastRecord.mockResolvedValue(undefined);
      for (const change of [
        { hash: CANCEL_TX_ID },
        { from: USER_ADDRESS },
        { to: USDC },
        { chainId: '0x2105' },
        { value: '0x1' },
        { input: '0xd0e30db0' },
        { blockHash: TWAP_SALT },
        { blockNumber: '0x13' },
      ]) {
        responses.set('eth_getTransactionByHash', {
          ...transaction,
          ...change,
        });
        await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      }
      responses.set('eth_getTransactionByHash', transaction);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it.each([0, 1, 2])(
      'accepts the original or the matching speed-up that mined at position %i',
      async (index) => {
        const { read, localHistory } = await speedUp(index);
        await expect(
          localHistory.getAccountLocalHistoryPendingTxs(historyScope),
        ).resolves.toMatchObject([{ id: ids[2], replacedPrevId: ids[1] }]);
        await expect(
          localHistory.getAccountLocalHistoryConfirmedTxs(historyScope),
        ).resolves.toEqual([]);
        await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
      },
    );

    it('checks replacements even if the original hash lookup fails or is malformed', async () => {
      const { read, proxyRPCCall } = await speedUp();
      proxyRPCCall.mockRejectedValueOnce(
        new OneKeyLocalError('Original unavailable'),
      );
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
      proxyRPCCall.mockResolvedValueOnce([{}]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it('checks the mined intermediate wrap even when the newest hash lookup fails', async () => {
      const { read, proxyRPCCall } = await speedUp(1);
      proxyRPCCall
        .mockResolvedValueOnce([null])
        .mockRejectedValueOnce(new OneKeyLocalError('Receipt unavailable'));
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it('recovers a mined intermediate wrap after history refresh removes replacement labels', async () => {
      const { read, localHistory, rows, transaction } = await speedUp(1);
      const mined = {
        id: ids[1],
        decodedTx: { ...rows[1].decodedTx, status: EDecodedTxStatus.Confirmed },
      };
      await localHistory.batchUpdateLocalHistoryTxs([
        {
          ...historyScope,
          confirmedTxs: [rows[2]],
          confirmedTxsToSave: [mined],
        },
      ]);
      await expect(
        localHistory.getAccountLocalHistoryPendingTxs(historyScope),
      ).resolves.toEqual([]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
      transaction.value = '0x1';
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    });

    it('recognizes the first speed-up both before and after local confirmation', async () => {
      const { read, localHistory, rows } = await speedUp(1, 1);
      const latest = rows[1];
      await expect(
        localHistory.getAccountLocalHistoryPendingTxs(historyScope),
      ).resolves.toMatchObject([{ id: latest.id, replacedPrevId: ids[0] }]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
      latest.decodedTx.status = EDecodedTxStatus.Confirmed;
      await localHistory.batchUpdateLocalHistoryTxs([
        {
          ...historyScope,
          confirmedTxs: [latest],
          confirmedTxsToSave: [latest],
        },
      ]);
      await expect(
        localHistory.getAccountLocalHistoryPendingTxs(historyScope),
      ).resolves.toEqual([]);
      await expect(
        localHistory.getAccountLocalHistoryConfirmedTxs(historyScope),
      ).resolves.toMatchObject([{ id: latest.id, replacedPrevId: ids[0] }]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it.each([
      { hash: CREATE_TX_ID },
      { from: USER_ADDRESS },
      { to: DAI },
      { chainId: '0x2105' },
      { nonce: '0x2b' },
      { value: '0xde0b6b3a7640001' },
      { input: '0xd0e30db0' },
      { blockHash: TWAP_SALT },
      { blockNumber: '0x11' },
    ])('does not accept a different mined transaction (%j)', async (change) => {
      const { read, transaction } = await speedUp();
      Object.assign(transaction, change);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    });

    it('distinguishes an absent deposit from a reported revert or competing cancellation before replay', async () => {
      const {
        read,
        unacknowledged,
        rows,
        save,
        proxyRPCCall,
        receipt,
        localHistory,
      } = await speedUp();
      unacknowledged();
      await save({ ...rows[2], replacedType: EReplaceTxType.Cancel });
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      await localHistory.clearLocalHistoryPendingTxs();
      proxyRPCCall.mockResolvedValueOnce([
        { ...receipt, transactionHash: hash, status: '0x0' },
      ]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      proxyRPCCall.mockResolvedValueOnce([{}]);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      await expect(read()).resolves.toBe('unseen');
    });

    it('does not treat an incoming top-up with the same nonce as a competing deposit', async () => {
      const { read, unacknowledged, rows, localHistory } = await speedUp();
      unacknowledged();
      const incoming = {
        id: ids[1],
        decodedTx: {
          ...rows[1].decodedTx,
          signer: USER_ADDRESS,
          to: from,
          status: EDecodedTxStatus.Confirmed,
        },
      };
      await localHistory.batchUpdateLocalHistoryTxs([
        {
          ...historyScope,
          confirmedTxs: [rows[2]],
          confirmedTxsToSave: [incoming],
        },
      ]);
      await expect(
        localHistory.getAccountLocalHistoryConfirmedTxs(historyScope),
      ).resolves.toMatchObject([{ id: ids[1] }]);
      await expect(read()).resolves.toBe('unseen');
    });

    it('does not relay over a cancellation recorded for the same address under a different account ID', async () => {
      const { read, unacknowledged, rows, save } = await speedUp();
      unacknowledged();
      await save({
        ...rows[2],
        replacedType: EReplaceTxType.Cancel,
        decodedTx: { ...rows[2].decodedTx, accountId: 'watch-only' },
      });
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    });

    it('verifies the same signer when the address cache predates an account reimport', async () => {
      const { read, rows, save } = await speedUp();
      await save({
        ...rows[2],
        decodedTx: { ...rows[2].decodedTx, accountId: 'watch-only' },
      });
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it('does not count an explicit cancellation as a wrap', async () => {
      const { read, rows, save } = await speedUp();
      await save({ ...rows[2], replacedType: EReplaceTxType.Cancel });
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    });

    it('recognizes a speed-up mined before a competing cancellation', async () => {
      const { read, rows, save } = await speedUp(1);
      await save({ ...rows[2], replacedType: EReplaceTxType.Cancel });
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });

    it.each([
      { networkId: 'evm--8453' },
      { accountId: 'hd-2--evm--1', signer: USER_ADDRESS },
      { accountId: 'hd-2--evm--1', signer: '' },
      { nonce: 41 },
    ])(
      'rejects a replacement from a different history scope (%j)',
      async (change) => {
        const { read, rows, save } = await speedUp();
        await save({
          ...rows[2],
          decodedTx: { ...rows[2].decodedTx, ...change },
        });
        await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      },
    );

    it('does not accept an unbound original hash, absent history or a reverted replacement', async () => {
      const { read, localHistory, getBroadcastRecord, receipt } =
        await speedUp();
      getBroadcastRecord.mockResolvedValueOnce(undefined);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      receipt.status = '0x0';
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      receipt.status = '0x1';
      await localHistory.clearLocalHistoryPendingTxs();
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
    });

    it('refuses a replacement if the original hash no longer matches its signed bytes', async () => {
      const { read, getBroadcastRecord, historyStorage } = await speedUp();
      historyStorage.getItem.mockClear();
      getBroadcastRecord.mockResolvedValueOnce({
        ...attempt,
        signedTx: { rawTx: '0x1234', txid: hash },
        isBroadcast: true,
      });
      await expect(read()).rejects.toThrow('TWAP wrap hash does not match');
      expect(historyStorage.getItem).not.toHaveBeenCalled();
    });

    it('can reconcile the same attempt after a transient history failure and missing transaction body', async () => {
      const { read, historyStorage, responses, transaction } = await speedUp();
      historyStorage.getItem.mockRejectedValueOnce(
        new OneKeyLocalError('History unavailable'),
      );
      await expect(read()).rejects.toThrow('History unavailable');
      responses.set('eth_getTransactionByHash', null);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.PENDING);
      responses.set('eth_getTransactionByHash', transaction);
      await expect(read()).resolves.toBe(ESwapTxHistoryStatus.SUCCESS);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accepts only an unused Poller slot for a fresh schedule', () => {
    const result = (epoch: number, funder = AddressZero) =>
      defaultAbiCoder.encode(
        ['address', 'uint96', 'address', 'address', 'bytes32', 'bytes'],
        [AddressZero, epoch, funder, AddressZero, HashZero, '0x'],
      );
    expect(getTwapScheduleRead(USER_ADDRESS, TWAP_SALT).to).toBe(
      COMPOSABLE_COW_POLLER_ADDRESS,
    );
    expect(() => assertUnusedTwapSchedule(result(0))).not.toThrow();
    expect(() => assertUnusedTwapSchedule(result(1))).toThrow();
    expect(() => assertUnusedTwapSchedule(result(0, USER_ADDRESS))).toThrow();
    expect(() => assertUnusedTwapSchedule('0x')).toThrow();
  });

  it('binds a recovered Shed cancellation to the verified event and actual schedule', () => {
    const order = verifiedOrder();
    const owner = getTwapShed(order.userAddress);
    const receipt = {
      ...createReceipt(order, owner),
      to: COW_SHED_FACTORY_ADDRESS,
    };
    const slot = (salt: string) =>
      defaultAbiCoder.encode(
        ['address', 'uint96', 'address', 'address', 'bytes32', 'bytes'],
        [
          COW_TWAP_HANDLER_ADDRESS,
          3,
          USER_ADDRESS,
          owner,
          salt,
          order.twapStaticInput,
        ],
      );
    const proof = readTwapCreateReceipt(order, receipt);
    const identity = verifyTwapOrder(order, proof);
    expect(readTwapRevokeEpoch(slot(TWAP_SALT), identity)).toBe('3');
    expect(() =>
      readTwapRevokeEpoch(slot(SINGLE_ORDER_HASH), identity),
    ).toThrow();
    expect(() => readTwapRevokeEpoch(null, identity)).toThrow();
    expect(identity).toEqual({
      isPartUid: expect.any(Function),
      hash: order.cowTwapHash,
      owner,
      salt: TWAP_SALT,
      funder: USER_ADDRESS,
    });
    expect(() =>
      readTwapCreateReceipt(order, { ...receipt, status: '0x0' }),
    ).toThrow();
    expect(() =>
      readTwapCreateReceipt(order, { ...receipt, from: owner }),
    ).toThrow();
    expect(() =>
      readTwapCreateReceipt(order, {
        ...receipt,
        logs: [{ ...receipt.logs[0], address: owner }],
      }),
    ).toThrow();
    expect(() =>
      verifyTwapOrder(
        {
          ...order,
          lastState: {
            ...buildServerState(),
            singleOrderHash: order.cowTwapHash ?? '',
            receiver: owner,
            t0: 1000,
          },
        },
        proof,
      ),
    ).toThrow();
  });

  it('rejects a substituted list hash even if the cancel response agrees with it', async () => {
    const order = verifiedOrder();
    const { service, post } = createService([order]);
    const data = composableCowIface.encodeFunctionData('remove', [
      SINGLE_ORDER_HASH,
    ]);
    post.mockResolvedValue({
      data: { data: { tx: { to: COMPOSABLE_COW_ADDRESS, data } } },
    });
    await expect(
      service.buildTwapRemoveTx({ ...order, cowTwapHash: SINGLE_ORDER_HASH }),
    ).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });

  it('only builds a recovered order after independently verifying owner, schedule and create receipt', async () => {
    const local = verifiedOrder();
    const order = {
      ...local,
      accountId: undefined,
      twapSalt: '',
      twapStaticInput: '',
    };
    const { service, post, proxyRPCCall } = createService([order]);
    const data = composableCowIface.encodeFunctionData('remove', [
      order.cowTwapHash,
    ]);
    post.mockResolvedValue({
      data: { data: { tx: { to: COMPOSABLE_COW_ADDRESS, data } } },
    });
    await expect(service.buildTwapRemoveTx(order)).rejects.toThrow();
    proxyRPCCall.mockResolvedValueOnce([
      createReceipt(local, COMPOSABLE_COW_ADDRESS),
    ]);
    await expect(service.buildTwapRemoveTx(order)).rejects.toThrow();
    proxyRPCCall.mockResolvedValue([createReceipt(local)]);
    await expect(
      service.buildTwapRemoveTx({ ...order, fromTokenAmount: '12' }),
    ).rejects.toThrow();
    await expect(
      service.buildTwapRemoveTx({ ...order, timeBetweenParts: 300 }),
    ).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
    await expect(
      service.buildTwapRemoveTx(order, { autoHandleError: false }),
    ).resolves.toMatchObject({ data });
    expect(proxyRPCCall).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: order.networkId,
        request: expect.objectContaining({
          method: 'eth_getTransactionReceipt',
          params: [CREATE_TX_ID],
        }),
      }),
    );
  });

  it('recovers a draft after failed broadcast persistence only with a matching successful receipt', async () => {
    const local = verifiedOrder();
    const draft = { ...local, createTxId: '', isBroadcasted: false };
    const { service, post, proxyRPCCall } = createService([draft]);
    post.mockResolvedValue({
      data: {
        data: [buildRemoteOrder(local, local.lastState ?? buildServerState())],
      },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
    proxyRPCCall.mockResolvedValue([createReceipt(local)]);
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { isBroadcasted: true, createTxId: CREATE_TX_ID },
    ]);
  });

  it('preserves cowEventId across draft recovery and subsequent refreshes without an ID', async () => {
    const validEventId = '7'.repeat(75);
    const local = verifiedOrder();
    const state = local.lastState ?? buildServerState();
    const draft = { ...local, createTxId: '', isBroadcasted: false };
    const { service, post, proxyRPCCall } = createService([draft]);
    proxyRPCCall.mockResolvedValue([createReceipt(local)]);

    post.mockResolvedValueOnce({
      data: {
        data: [
          buildRemoteOrder(local, {
            ...state,
            cowEventId: validEventId,
          }),
        ],
      },
    });
    const [recovered] = await service.refreshTwapOrders(scope);
    expect(recovered.isBroadcasted).toBe(true);
    expect(recovered.cowEventId).toBe(validEventId);

    post.mockResolvedValueOnce({
      data: {
        data: [buildRemoteOrder(local, { ...state, cowEventId: undefined })],
      },
    });
    const [refreshed] = await service.refreshTwapOrders(scope);
    expect(refreshed.cowEventId).toBe(validEventId);
  });

  it('preserves a valid cowEventId stored only in lastState when a refresh omits it', async () => {
    const validEventId = '8'.repeat(75);
    const local = verifiedOrder();
    const state = local.lastState ?? buildServerState();
    const cached = {
      ...local,
      cowEventId: undefined,
      lastState: { ...state, cowEventId: validEventId },
    };
    const { service, post } = createService([cached]);
    post.mockResolvedValueOnce({
      data: {
        data: [buildRemoteOrder(local, { ...state, cowEventId: '../invalid' })],
      },
    });
    const [refreshed] = await service.refreshTwapOrders(scope);
    expect(refreshed.cowEventId).toBe(validEventId);
  });

  it.each(['', '../invalid'])(
    'falls back to twapState.cowEventId when top-level cowEventId is %j',
    async (badTopLevel) => {
      const validEventId = '6'.repeat(75);
      const local = verifiedOrder();
      const state = local.lastState ?? buildServerState();
      const { service, post } = createService();
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...buildRemoteOrder(local, {
                ...state,
                cowEventId: validEventId,
              }),
              cowEventId: badTopLevel,
            },
          ],
        },
      });
      const [refreshed] = await service.refreshTwapOrders(scope);
      expect(refreshed.cowEventId).toBe(validEventId);
      expect(refreshed.lastState?.cowEventId).toBe(validEventId);
    },
  );

  it('sends the locally derived hash to /swap/v1/cancel-twap-orders and supports silent fee estimation', async () => {
    const order = verifiedOrder();
    const expectedHash = order.cowTwapHash;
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

  it.each([
    ['pending', ESwapTwapOrderStatus.OPEN],
    ['success', ESwapTwapOrderStatus.FILLED],
    ['partiallyFilled', ESwapTwapOrderStatus.PARTIALLY_FILLED],
    ['expired', ESwapTwapOrderStatus.EXPIRED],
    ['canceled', ESwapTwapOrderStatus.CANCELLED],
  ])(
    'reconciles a %s parent without remapping its parts',
    async (status, expected) => {
      const order = buildOrder();
      const { service, post, ordersById } = createService([order]);
      const parts = buildServerState().parts;
      post.mockResolvedValueOnce({
        data: { code: 0, data: [{ ...flatOrder(), status, parts }] },
      });

      const [refreshed] = await service.refreshTwapOrders(scope);

      expect(refreshed.lastState?.status).toBe(expected);
      expect(ordersById.get(order.id)?.lastState?.status).toBe(expected);
      expect(refreshed.lastState?.parts[0].status).toBe(
        ESwapTwapPartStatus.CANCELLED,
      );
    },
  );

  it('rejects unsupported parent states even when they are valid for other swaps', async () => {
    const { service, post } = createService();
    post.mockResolvedValueOnce({
      data: { code: 0, data: [{ ...flatOrder(), status: 'refunded' }] },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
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

  it('serializes cancellation across windows while signing and after dispatch', async () => {
    const order = buildOrder();
    const { service, ordersById } = createService([order]);
    const signed = Promise.withResolvers<{ txid: string }>();
    const sendOnce = jest.fn(() => signed.promise);
    const submit = () =>
      service.withTwapCancellation(order.id, order.networkId, 'test', sendOnce);
    const inFlight = submit();
    await expect(submit()).rejects.toThrow();
    signed.resolve({ txid: CANCEL_TX_ID });
    await inFlight;
    await expect(submit()).rejects.toThrow();
    expect(sendOnce).toHaveBeenCalledTimes(1);
    expect(ordersById.get(order.id)?.cancelTxId).toBe(CANCEL_TX_ID);
  });

  it('permits a retry after rejection but keeps a hash when dispatch is uncertain', async () => {
    const order = buildOrder();
    const { service, ordersById, getAccountAddressForApi } = createService([
      order,
    ]);
    const sendOnce = jest
      .fn()
      .mockRejectedValueOnce(new Error('signer rejected'))
      .mockImplementationOnce(
        async (record: (hash: string) => Promise<void>) => {
          await record(CANCEL_TX_ID);
          throw new OneKeyLocalError('lost response');
        },
      );
    const submit = () =>
      service.withTwapCancellation(order.id, order.networkId, 'test', sendOnce);
    getAccountAddressForApi.mockResolvedValueOnce(AddressZero);
    await expect(submit()).rejects.toThrow();
    await expect(submit()).rejects.toThrow('signer rejected');
    expect(ordersById.get(order.id)?.cancelTxId).toBeUndefined();
    await expect(submit()).rejects.toThrow('lost response');
    expect(ordersById.get(order.id)?.cancelTxId).toBe(CANCEL_TX_ID);
    await expect(submit()).rejects.toThrow();
    expect(sendOnce).toHaveBeenCalledTimes(2);
  });

  it('clears only a proven local rejection before dispatch and reports the next attempt without a list refresh', async () => {
    const order = buildOrder({
      swapOrderId: '8765',
      cowTwapHash: SINGLE_ORDER_HASH,
    });
    const { service, ordersById, post } = createService([order]);
    await expect(
      service.withTwapCancellation(
        order.id,
        order.networkId,
        'test',
        async (record) => {
          await record(CANCEL_TX_ID);
          throw createSwapReviewSigningFailure(new Error('headers failed'));
        },
      ),
    ).rejects.toThrow();
    expect(ordersById.get(order.id)?.cancelTxId).toBeUndefined();
    expect(post).not.toHaveBeenCalled();
    post.mockResolvedValueOnce({
      data: { code: 0, data: { state: 'success' } },
    });
    await service.withTwapCancellation(
      order.id,
      order.networkId,
      'test',
      async (record) => {
        await record(CANCEL_TX_ID);
        return { txid: CANCEL_TX_ID };
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(post).toHaveBeenCalledWith(
      '/swap/v1/cancel-twap-order-state-tx',
      expect.objectContaining({ txId: CANCEL_TX_ID, orderId: '8765' }),
    );
    expect(ordersById.get(order.id)?.manualCancel).toBe(true);
  });

  it('reports the cancellation even when the order index is down and keeps the list error', async () => {
    const order = buildOrder({
      cancelTxId: CANCEL_TX_ID,
      swapOrderId: '8765',
      cowTwapHash: SINGLE_ORDER_HASH,
    });
    const { service, post, ordersById } = createService([order]);
    post
      .mockRejectedValueOnce(new Error('index offline'))
      .mockResolvedValueOnce({ data: { code: 0, data: { state: 'success' } } });
    await expect(service.refreshTwapOrders(scope)).rejects.toThrow(
      'index offline',
    );
    expect(ordersById.get(order.id)?.manualCancel).toBe(true);
  });

  it('ignores an old acknowledgement after a newer hash replaces it', async () => {
    const order = buildOrder({ cancelTxId: CANCEL_TX_ID, swapOrderId: '8765' });
    const { service, post } = createService([order]);
    const nextId = `0x${'55'.repeat(32)}`;
    post
      .mockResolvedValueOnce({ data: { data: [flatOrder()] } })
      .mockImplementationOnce(async () => {
        await service.markTwapOrderCancelSent({
          orderId: order.id,
          cancelTxId: nextId,
        });
        return { data: { code: 0, data: { state: 'success' } } };
      });
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { cancelTxId: nextId, manualCancel: false },
    ]);
  });

  it('records an acknowledged cancellation separately from the indexed fills and opens provider links', async () => {
    const order = {
      ...buildOrder({ cancelTxId: CANCEL_TX_ID }),
      swapOrderId: '8765',
    };
    const { service, post } = createService([order]);
    const twapSupportUrl = 'https://explorer.cow.fi/twap/12345678901234567890';
    const parts = buildServerState().parts.map((part) => ({
      ...part,
      orderSupportUrl: `https://explorer.cow.fi/orders/${part.orderUid}`,
    }));
    const row = { ...flatOrder(), twapSupportUrl, parts, manualCancel: false };
    post.mockImplementation(async (url) => ({
      data: {
        code: 0,
        data: url.endsWith('/twap-orders')
          ? [row]
          : { state: ESwapTxHistoryStatus.SUCCESS },
      },
    }));
    const [updated] = await service.refreshTwapOrders(scope);
    expect(post).toHaveBeenCalledWith('/swap/v1/cancel-twap-order-state-tx', {
      networkId: order.networkId,
      userAddress: order.userAddress,
      provider: SWAP_TWAP_PROVIDER,
      txId: CANCEL_TX_ID,
      orderId: '8765',
      cowTwapHash: SINGLE_ORDER_HASH,
    });
    expect(updated).toMatchObject({
      manualCancel: true,
      swapOrderId: '8765',
      twapSupportUrl,
      lastState: { status: ESwapTwapOrderStatus.OPEN, parts },
    });
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { manualCancel: true },
    ]);
    expect(
      post.mock.calls.filter(([url]) => url.endsWith('state-tx')),
    ).toHaveLength(1);
  });

  it.each([
    [ESwapTxHistoryStatus.FAILED, 'Tx-State invalid orderId', CANCEL_TX_ID],
    [ESwapTxHistoryStatus.PENDING, undefined, CANCEL_TX_ID],
    [ESwapTxHistoryStatus.FAILED, undefined, undefined],
  ] as const)(
    'handles a cancellation response of %s (%s) without inventing an order result',
    async (state, stateDetail, expected) => {
      const order = buildOrder({
        cancelTxId: CANCEL_TX_ID,
        swapOrderId: '8765',
      });
      const { service, post } = createService([order]);
      post
        .mockResolvedValueOnce({ data: { code: 0, data: [flatOrder()] } })
        .mockResolvedValueOnce({
          data: { code: 0, data: { state, stateDetail } },
        });
      const [updated] = await service.refreshTwapOrders(scope);
      expect(updated.cancelTxId).toBe(expected);
      expect(updated.lastState?.status).toBe(ESwapTwapOrderStatus.OPEN);
      expect(updated.manualCancel).toBe(false);
    },
  );

  it.each([undefined, 0])(
    'unlocks a failed cancellation without losing skipped parts when the list reports %s skips',
    async (skippedParts) => {
      const { service, post } = createService();
      const summary = flatOrder();
      const parts = partsWithSkippedWindow(summary);
      post.mockResolvedValueOnce({
        data: { code: 0, data: { ...summary, orderId: '8765', parts } },
      });
      const [order] = await service.refreshTwapOrders(detailScope);
      await service.markTwapOrderCancelSent({
        orderId: order.id,
        cancelTxId: CANCEL_TX_ID,
      });

      post
        .mockResolvedValueOnce({
          data: { code: 0, data: [{ ...summary, skippedParts }] },
        })
        .mockResolvedValueOnce({
          data: { code: 0, data: { state: ESwapTxHistoryStatus.FAILED } },
        });
      const [updated] = await service.refreshTwapOrders(scope);
      expect(updated.cancelTxId).toBeUndefined();
      expect(updated.manualCancel).toBe(false);
      expect(updated.lastState).toMatchObject({
        status: ESwapTwapOrderStatus.OPEN,
        parts,
      });
    },
  );

  it.each([ESwapTwapOrderStatus.OPEN, ESwapTwapOrderStatus.CANCELLED])(
    'retains fills and merges independent cancellation on a lagging %s row',
    async (status) => {
      const state = buildServerState({
        status: ESwapTwapOrderStatus.OPEN,
        filledParts: 1,
        executedSellAmount: '1500000',
        executedBuyAmount: '123456789',
      });
      state.parts[0] = {
        ...state.parts[0],
        status: ESwapTwapPartStatus.FILLED,
        executedSellAmount: '1500000',
        executedBuyAmount: '123456789',
      };
      const order = buildOrder({ lastState: state });
      const { service, post } = createService([order]);
      const row = {
        ...buildRemoteOrder(order, buildServerState({ status })),
        manualCancel: true,
      };
      post.mockResolvedValueOnce({ data: { data: [row] } });
      const [updated] = await service.refreshTwapOrders(scope);
      expect(updated.manualCancel).toBe(true);
      expect(updated.lastState).toMatchObject({
        status,
        filledParts: 1,
        executedBuyAmount: '123456789',
      });
      expect(updated.lastState?.parts[0]).toEqual(state.parts[0]);
      await expect(
        service.withTwapCancellation(
          order.id,
          order.networkId,
          'test',
          jest.fn(),
        ),
      ).rejects.toThrow();
    },
  );

  it.each([
    [false, '1.5', '4.5'],
    [true, '0', '3'],
  ] as const)(
    'reserves the unsold allowance until cancellation is confirmed (%s)',
    async (manualCancel, retainedAmount, requiredAmount) => {
      const order = buildOrder({
        cancelTxId: CANCEL_TX_ID,
        manualCancel,
        lastState: buildServerState({
          status: ESwapTwapOrderStatus.OPEN,
          filledParts: 1,
          executedSellAmount: '1500000',
        }),
      });
      const { service } = createService([order]);
      expect(
        await service.computeTwapRequiredAllowance({
          ...scope,
          networkId: order.networkId,
          tokenAddress: USDC,
          tokenDecimals: 6,
          additionalSellAmount: '3',
        }),
      ).toMatchObject({ retainedAmount, requiredAmount });
    },
  );

  it('rejects impossible fill counts and recovers a corrupt cached count', async () => {
    const cached = buildOrder({
      lastState: buildServerState({
        status: ESwapTwapOrderStatus.OPEN,
        filledParts: 3,
      }),
    });
    const { service, post } = createService([cached]);
    const good = { ...flatOrder(), filledParts: 1 };
    post.mockResolvedValueOnce({ data: { data: [good] } });
    const [updated] = await service.refreshTwapOrders(scope);
    expect(updated.lastState?.filledParts).toBe(1);
    for (const filledParts of [-1, 1.5, 3, '2']) {
      post.mockResolvedValueOnce({
        data: { data: [{ ...good, filledParts }] },
      });
      expect(await service.refreshTwapOrders(scope)).toEqual([updated]);
    }
  });

  it('does not restore pending parts from an open snapshot with no new fills', async () => {
    const cached = buildOrder({ lastState: buildServerState() });
    const { service, post } = createService([cached]);
    post.mockResolvedValueOnce({ data: { data: [flatOrder()] } });
    const [updated] = await service.refreshTwapOrders(scope);
    expect(updated.lastState).toEqual(cached.lastState);
  });

  it.each([true, false])(
    'merges each part by index when cancellation arrives first=%s',
    async (cancelFirst) => {
      const ended = buildServerState();
      const [first, second] = ended.parts;
      const filled = {
        ...first,
        status: ESwapTwapPartStatus.FILLED,
        executedSellAmount: first.sellAmount,
        executedBuyAmount: first.buyAmount,
      };
      const running = buildServerState({
        status: ESwapTwapOrderStatus.OPEN,
        active: true,
        filledParts: 1,
        executedSellAmount: filled.executedSellAmount,
        executedBuyAmount: filled.executedBuyAmount,
        parts: [filled, { ...second, status: ESwapTwapPartStatus.PENDING }],
      });
      // The terminal response may sort the same parts differently.
      ended.parts = [second, first];
      const cached = buildOrder({ lastState: cancelFirst ? ended : running });
      const { service, post } = createService([cached]);
      const row = buildRemoteOrder(cached, cancelFirst ? running : ended);
      post.mockResolvedValueOnce({ data: { data: [row] } });
      const [updated] = await service.refreshTwapOrders(scope);
      expect(updated.lastState).toMatchObject({
        status: ESwapTwapOrderStatus.CANCELLED,
        active: false,
        filledParts: 1,
        executedSellAmount: filled.executedSellAmount,
        parts: [filled, second],
      });
    },
  );

  it('restores cancellation from the server independently of a local broadcast', async () => {
    const { service, post } = createService();
    post.mockResolvedValueOnce({
      data: { data: [{ ...flatOrder(), manualCancel: true, orderId: '99' }] },
    });
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      {
        manualCancel: true,
        swapOrderId: '99',
        lastState: { status: ESwapTwapOrderStatus.OPEN },
      },
    ]);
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

  it('omits non-indexed local broadcasts from the CoW order list while preserving local identity in SimpleDB once indexed (OK-70580)', async () => {
    const pending = buildOrder({
      isBroadcasted: true,
      createTxStatus: ESwapTxHistoryStatus.PENDING,
    });
    const { service, post, ordersById } = createService([pending]);
    const receipt = jest
      .spyOn(service, 'fetchTxState')
      .mockResolvedValue({ state: ESwapTxHistoryStatus.SUCCESS });
    post
      .mockResolvedValueOnce({ data: { data: [] } })
      .mockResolvedValueOnce({ data: { data: [flatOrder()] } });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
    expect(ordersById.get(pending.id)).toMatchObject({
      id: pending.id,
      createTxStatus: ESwapTxHistoryStatus.SUCCESS,
    });
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      {
        id: pending.id,
        twapSalt: TWAP_SALT,
        twapStaticInput: pending.twapStaticInput,
        priceProtectionPercent: 5,
        everActiveOnChain: true,
        fromTokenAmount: '12',
      },
    ]);
    expect(receipt).toHaveBeenCalledTimes(1);
  });

  it('keeps the local placed time when the list item has none', async () => {
    const pending = buildOrder({
      isBroadcasted: true,
      createTxStatus: ESwapTxHistoryStatus.PENDING,
    });
    const { service, post } = createService([pending]);
    jest
      .spyOn(service, 'fetchTxState')
      .mockResolvedValue({ state: ESwapTxHistoryStatus.SUCCESS });
    post.mockResolvedValueOnce({ data: { data: [] } }).mockResolvedValueOnce({
      data: { data: [{ ...flatOrder(), createdAt: undefined }] },
    });
    await service.refreshTwapOrders(scope);
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { id: pending.id, createdAt: pending.createdAt },
    ]);
  });

  it('does not present a failed create as an open order', async () => {
    const order = buildOrder({
      isBroadcasted: true,
      createTxStatus: ESwapTxHistoryStatus.PENDING,
    });
    const { service, post, ordersById } = createService([order]);
    jest
      .spyOn(service, 'fetchTxState')
      .mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
    post.mockResolvedValueOnce({ data: { data: [] } });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
    expect(ordersById.get(order.id)?.createTxStatus).toBe(
      ESwapTxHistoryStatus.FAILED,
    );
  });

  it('keeps the cache on a malformed list and only logs the failed stage', async () => {
    const order = buildOrder();
    const { service, post, ordersById } = createService([order]);
    const log = jest
      .spyOn(defaultLogger.app.error, 'log')
      .mockImplementation((errorMessage) => ({ errorMessage, stacktrace: '' }));
    post.mockResolvedValueOnce({ data: { data: {} } });
    await expect(service.refreshTwapOrders(scope)).rejects.toThrow();
    expect(ordersById.get(order.id)).toEqual(order);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('stage=twap-orders'),
    );
  });

  it('logs invalid static input without logging payloads or the owner', async () => {
    const { service, post } = createService();
    const log = jest
      .spyOn(defaultLogger.app.error, 'log')
      .mockImplementation((errorMessage) => ({ errorMessage, stacktrace: '' }));
    const row = { ...flatOrder(), cowTwapStaticInput: '0xdeadbeef' };
    post.mockResolvedValueOnce({ data: { data: [row, row] } });
    await service.refreshTwapOrders(scope);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('stage=decode-static-input'),
    );
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/deadbeef|99f2c780/i);
  });

  it.each([
    [6, '12000000', '12'],
    [18, '1234567891234567891', '1.234567891234567891'],
    [0, '20', '20'],
  ] as const)(
    'converts a flat filled order with %i decimals only once',
    async (decimals, fromAmount, expected) => {
      const { service, post } = createService();
      const row = flatOrder();
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...row,
              fromToken: { ...row.fromToken, decimals },
              fromAmount,
              active: false,
              status: ESwapTwapOrderStatus.FILLED,
              executedSellAmount: fromAmount,
              filledParts: 2,
            },
          ],
        },
      });
      const [filled] = await service.refreshTwapOrders(scope);
      expect(filled.lastState?.totalSellAmount).toBe(fromAmount);
      expect(filled.fromTokenAmount).toBe(expected);
      expect(filled.priceProtectionPercent).toBeUndefined();
      expect(getSwapTwapTradeAgainPrefill(filled)).toMatchObject({
        fromTokenAmount: expected,
        priceProtectionPercent: 5,
      });
    },
  );

  it('does not interpret a missing token precision as zero or import another owner', async () => {
    const { service, post } = createService();
    const row = flatOrder();
    post.mockResolvedValueOnce({
      data: {
        data: [
          { ...row, fromToken: { ...row.fromToken, decimals: undefined } },
          { ...row, userAddress: '0x123' },
        ],
      },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
  });

  it.each([
    ['a malformed buy address', { toToken: { contractAddress: 1 } }],
    ['no buy address', { toToken: { contractAddress: undefined } }],
    ['an empty buy address', { toToken: { contractAddress: '' } }],
    [
      'a native flag in place of the buy address',
      { toToken: { contractAddress: '', isNative: true } },
    ],
    ['another buy contract', { toToken: { contractAddress: USDC } }],
    [
      'a native flag in place of the sell address',
      { fromToken: { contractAddress: '', isNative: true } },
    ],
    ['another sell contract', { fromToken: { contractAddress: WETH } }],
  ] as [string, { fromToken?: object; toToken?: object }][])(
    'skips a listed order with %s and keeps the cached one',
    async (_, changes) => {
      const cached = verifiedOrder();
      if (!cached.lastState) throw new OneKeyLocalError('missing state');
      const { service, post, ordersById } = createService([cached]);
      const row = buildRemoteOrder(cached, cached.lastState);
      const other = flatOrder(`0x${'77'.repeat(32)}`);
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...row,
              fromToken: { ...row.fromToken, ...changes.fromToken },
              toToken: { ...row.toToken, ...changes.toToken },
            },
            other,
          ],
        },
      });
      const orders = await service.refreshTwapOrders(scope);
      expect(orders).toHaveLength(2);
      expect(ordersById.get(cached.id)).toEqual(cached);
      expect(orders.find((item) => item.id === cached.id)).toEqual(cached);
    },
  );

  it.each([
    ['created here', {}],
    ['recovered from the list', { accountId: undefined }],
  ])(
    'does not let the list change the tokens of an order %s',
    async (_, overrides) => {
      const cached = verifiedOrder(
        { active: false, status: ESwapTwapOrderStatus.CANCELLED },
        overrides,
      );
      const replaced = verifiedOrder({
        buyToken: DAI,
        active: false,
        status: ESwapTwapOrderStatus.CANCELLED,
      });
      if (!replaced.lastState) throw new OneKeyLocalError('missing state');
      const { service, post, ordersById } = createService([cached]);
      // The same order ID and symbol, with another contract everywhere.
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...buildRemoteOrder(replaced, replaced.lastState),
              cowTwapHash: cached.cowTwapHash,
              toToken: { ...cached.toToken, contractAddress: DAI },
            },
          ],
        },
      });
      const [order] = await service.refreshTwapOrders(scope);
      expect(order).toEqual(cached);
      expect(ordersById.get(cached.id)).toEqual(cached);
      expect(getSwapTwapTradeAgainPrefill(order).toToken).toEqual(
        cached.toToken,
      );
    },
  );

  it('changes the tokens of a known order without terms only when the list proves them', async () => {
    const proven = verifiedOrder({ buyToken: DAI });
    if (!proven.lastState) throw new OneKeyLocalError('missing state');
    const { service, post, ordersById } = createService();
    const dai = { ...proven.toToken, contractAddress: DAI };
    const flat = flatOrder(proven.cowTwapHash);
    const list = async (row: object) => {
      post.mockResolvedValueOnce({ data: { data: [row] } });
      const [order] = await service.refreshTwapOrders(scope);
      return order.toToken.contractAddress;
    };
    expect(await list(flat)).toBe(WETH);
    expect(await list({ ...flat, toToken: dai })).toBe(WETH);
    expect(ordersById.get(proven.id)?.toToken.contractAddress).toBe(WETH);
    expect(
      await list({
        ...buildRemoteOrder(proven, proven.lastState),
        toToken: dai,
      }),
    ).toBe(DAI);
  });

  it.each([
    ['sell', { sellToken: 1 }],
    ['buy', { buyToken: {} }],
  ])(
    'skips only the listed row whose state has a malformed %s address',
    async (_, addresses) => {
      const { service, post } = createService();
      const other = flatOrder(`0x${'77'.repeat(32)}`);
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...flatOrder(),
              twapState: { ...buildServerState(), ...addresses },
            },
            other,
          ],
        },
      });
      const orders = await service.refreshTwapOrders(scope);
      expect(orders.map((item) => item.cowTwapHash)).toEqual([
        other.cowTwapHash,
      ]);
    },
  );

  it('lists a flat order whose own buy token says that it buys ETH', async () => {
    const { service, post } = createService();
    const row = flatOrder();
    post.mockResolvedValueOnce({
      data: {
        data: [
          {
            ...row,
            buyToken: EVM_NATIVE_TOKEN_ADDRESS,
            toToken: {
              ...row.toToken,
              contractAddress: '',
              isNative: undefined,
            },
          },
        ],
      },
    });
    const [order] = await service.refreshTwapOrders(scope);
    expect(order.toToken).toMatchObject({ symbol: 'ETH', isNative: true });
  });

  it('keeps validated cowEventId and strips untrusted image URLs from refreshed and cached TWAP orders', async () => {
    const validEventId = '9'.repeat(75);
    const trustedLogo = 'https://uni.onekey-asset.com/static/logo/usdc.png';
    const trustedNetworkLogo =
      'https://uni.onekey-asset.com/static/chain/eth.png';
    const untrustedLogo = 'https://attacker.example/track.png';
    const order = verifiedOrder();
    if (!order.lastState) throw new OneKeyLocalError('missing state');
    const { service, post } = createService([
      {
        ...order,
        cowEventId: validEventId,
        providerLogo: untrustedLogo,
        fromToken: {
          ...order.fromToken,
          logoURI: untrustedLogo,
          networkLogoURI: untrustedLogo,
        },
        toToken: {
          ...order.toToken,
          logoURI: trustedLogo,
          networkLogoURI: trustedNetworkLogo,
        },
        lastState: {
          ...order.lastState,
          fromTokenInfo: {
            networkId: order.networkId,
            logoURI: untrustedLogo,
          },
        },
      },
    ]);
    const [cached] = await service.getTwapOrders(scope);
    expect(cached.fromToken.logoURI).toBeUndefined();
    expect(cached.fromToken.networkLogoURI).toBeUndefined();
    expect(cached.toToken.logoURI).toBe(trustedLogo);
    expect(cached.toToken.networkLogoURI).toBe(trustedNetworkLogo);
    expect(cached.providerLogo).toBeUndefined();
    expect(cached.lastState?.fromTokenInfo?.logoURI).toBeUndefined();

    const remote = buildRemoteOrder(order, {
      ...order.lastState,
      cowEventId: '../bad',
      fromTokenInfo: {
        networkId: order.networkId,
        logoURI: untrustedLogo,
      },
      toTokenInfo: {
        networkId: order.networkId,
        logoURI: trustedLogo,
      },
    });
    post.mockResolvedValueOnce({
      data: {
        data: [
          {
            ...remote,
            fromToken: {
              ...remote.fromToken,
              logoURI: untrustedLogo,
              networkLogoURI: untrustedLogo,
            },
            toToken: {
              ...remote.toToken,
              logoURI: trustedLogo,
              networkLogoURI: trustedNetworkLogo,
            },
            providerLogo: untrustedLogo,
          },
        ],
      },
    });
    const [refreshed] = await service.refreshTwapOrders(scope);
    expect(refreshed.cowEventId).toBe(validEventId);
    expect(refreshed.lastState?.cowEventId).toBeUndefined();
    expect(refreshed.fromToken.logoURI).toBeUndefined();
    expect(refreshed.fromToken.networkLogoURI).toBeUndefined();
    expect(refreshed.toToken.logoURI).toBe(trustedLogo);
    expect(refreshed.toToken.networkLogoURI).toBe(trustedNetworkLogo);
    expect(refreshed.lastState?.fromTokenInfo?.logoURI).toBeUndefined();
    expect(refreshed.lastState?.toTokenInfo?.logoURI).toBe(trustedLogo);
    expect(refreshed.providerLogo).toBeUndefined();
  });

  it('replaces a stored order whose token cannot be read', async () => {
    const order = verifiedOrder();
    if (!order.lastState) throw new OneKeyLocalError('missing state');
    const { service, post } = createService([
      {
        ...order,
        toToken: { ...order.toToken, contractAddress: 1 as unknown as string },
      },
    ]);
    await expect(service.getTwapOrders(scope)).resolves.toHaveLength(1);
    post.mockResolvedValueOnce({
      data: { data: [buildRemoteOrder(order, order.lastState)] },
    });
    const [refreshed] = await service.refreshTwapOrders(scope);
    expect(refreshed.toToken).toMatchObject({ contractAddress: WETH });
  });

  const listedEth = {
    networkId: 'evm--1',
    contractAddress: '',
    symbol: 'ETH',
    decimals: 18,
    name: 'Ethereum',
  };

  it('refreshes a broadcast USDC to ETH order with the first fill from the flat list', async () => {
    const cached = verifiedOrder(
      { buyToken: EVM_NATIVE_TOKEN_ADDRESS, partSellAmount: '2000000' },
      {
        toToken: { ...listedEth, isNative: true },
        fromTokenAmount: '4',
        createTxStatus: ESwapTxHistoryStatus.SUCCESS,
        lastState: undefined,
      },
    );
    const { service, post, ordersById } = createService([cached]);
    const parts = buildServerState().parts.map((part, index) => ({
      ...part,
      sellAmount: '2000000',
      status: index ? ESwapTwapPartStatus.PENDING : ESwapTwapPartStatus.FILLED,
      executedSellAmount: index ? '0' : '2000000',
      executedBuyAmount: index ? '0' : '1000000000000000',
    }));
    const row = {
      ...flatOrder(cached.cowTwapHash),
      toToken: listedEth,
      fromAmount: '4000000',
      partSellAmount: '2000000',
      filledParts: 1,
      executedSellAmount: '2000000',
      executedBuyAmount: '1000000000000000',
      parts,
    };
    post.mockResolvedValue({ data: { data: [row] } });
    const [updated] = await service.refreshTwapOrders(scope);
    expect(updated).toMatchObject({
      id: cached.id,
      twapStaticInput: cached.twapStaticInput,
      toToken: { ...listedEth, isNative: true },
      lastState: {
        filledParts: 1,
        numberOfParts: 2,
        executedSellAmount: '2000000',
        executedBuyAmount: '1000000000000000',
        endTime: row.endTime,
        parts,
      },
    });
    expect(ordersById.get(cached.id)).toEqual(updated);
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { id: cached.id, lastState: { filledParts: 1 } },
    ]);
  });

  it('rejects a flat native buy whose size contradicts the verified schedule', async () => {
    const cached = verifiedOrder(
      { buyToken: EVM_NATIVE_TOKEN_ADDRESS },
      { toToken: { ...listedEth, isNative: true } },
    );
    const { service, post } = createService([cached]);
    post.mockResolvedValueOnce({
      data: {
        data: [{ ...flatOrder(cached.cowTwapHash), toToken: listedEth }],
      },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([cached]);
  });

  it.each(['evm--1', 'evm--42161', 'evm--8453'])(
    'imports a completed flat native buy without a local order on %s',
    async (networkId) => {
      const { service, post } = createService();
      const row = flatOrder();
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...row,
              networkId,
              fromToken: { ...row.fromToken, networkId },
              toToken: { ...listedEth, networkId },
              filledParts: 2,
              status: ESwapTwapOrderStatus.FILLED,
              active: false,
            },
          ],
        },
      });
      expect(await service.refreshTwapOrders(scope)).toMatchObject([
        {
          toToken: { networkId, contractAddress: '', isNative: true },
          lastState: { status: ESwapTwapOrderStatus.FILLED, filledParts: 2 },
        },
      ]);
    },
  );

  it('does not mistake missing or contradictory token data for a flat native buy', async () => {
    const { service, post } = createService();
    const row = flatOrder();
    const invalid = [
      { contractAddress: undefined },
      { contractAddress: null },
      { isNative: false },
      { isNative: 'false' },
      { symbol: 'WETH' },
      { decimals: 6 },
      { networkId: 'evm--8453' },
    ];
    post.mockResolvedValueOnce({
      data: {
        data: [
          ...invalid.map((fields) => ({
            ...row,
            toToken: { ...listedEth, ...fields },
          })),
          { ...row, toToken: listedEth, buyToken: WETH },
          { ...row, fromToken: listedEth },
        ],
      },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([]);
  });

  it('never replaces verified WETH terms with a flat native buy', async () => {
    const cached = verifiedOrder();
    const { service, post, ordersById } = createService([cached]);
    post.mockResolvedValueOnce({
      data: {
        data: [{ ...flatOrder(cached.cowTwapHash), toToken: listedEth }],
      },
    });
    expect(await service.refreshTwapOrders(scope)).toEqual([cached]);
    expect(ordersById.get(cached.id)).toEqual(cached);
  });

  it('requires an explicit native flag when the empty buy address has a non-ETH symbol', async () => {
    const { service, post } = createService();
    const row = flatOrder();
    const other = flatOrder(`0x${'77'.repeat(32)}`);
    post.mockResolvedValueOnce({
      data: {
        data: [
          { ...row, toToken: { ...row.toToken, contractAddress: '' } },
          {
            ...other,
            toToken: { ...row.toToken, contractAddress: '', isNative: true },
          },
        ],
      },
    });
    const orders = await service.refreshTwapOrders(scope);
    expect(orders.map((item) => item.cowTwapHash)).toEqual([other.cowTwapHash]);
    expect(orders[0].toToken.symbol).toBe('ETH');
  });

  it.each([
    [undefined, true],
    ['', true],
    ['', undefined],
    [EVM_NATIVE_TOKEN_ADDRESS, true],
  ])(
    'lists an order that buys ETH with the address %s and the native flag %s',
    async (contractAddress, isNative) => {
      const order = verifiedOrder({ buyToken: EVM_NATIVE_TOKEN_ADDRESS });
      if (!order.lastState) throw new OneKeyLocalError('missing state');
      const { service, post } = createService();
      post.mockResolvedValueOnce({
        data: {
          data: [
            {
              ...buildRemoteOrder(order, order.lastState),
              toToken: {
                ...order.toToken,
                contractAddress,
                symbol: 'USDT',
                isNative,
              },
            },
          ],
        },
      });
      const [listed] = await service.refreshTwapOrders(scope);
      expect(listed.toToken).toMatchObject({
        contractAddress: contractAddress ?? '',
        symbol: 'ETH',
        decimals: 18,
        isNative: true,
      });
    },
  );

  it.each([false, true])(
    'clears only the failed cancel hash when replaced=%s',
    async (replaced) => {
      const order = buildOrder({ cancelTxId: CANCEL_TX_ID });
      const { service, post, ordersById } = createService([order]);
      post.mockResolvedValueOnce({ data: { data: [flatOrder()] } });
      const nextId = `0x${'55'.repeat(32)}`;
      const receipt = jest
        .spyOn(service, 'fetchTxState')
        .mockImplementation(async () => {
          if (replaced)
            await service.markTwapOrderCancelSent({
              orderId: order.id,
              cancelTxId: nextId,
            });
          return { state: ESwapTxHistoryStatus.FAILED };
        });
      const [updated] = await service.refreshTwapOrders(scope);
      expect(receipt).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: CANCEL_TX_ID,
          networkId: order.networkId,
        }),
      );
      expect(updated.cancelTxId).toBe(replaced ? nextId : undefined);
      expect(ordersById.get(order.id)?.cancelTxId).toBe(updated.cancelTxId);
    },
  );

  it('keeps cancellation pending when the receipt request fails', async () => {
    const order = buildOrder({ cancelTxId: CANCEL_TX_ID });
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({ data: { data: [flatOrder()] } });
    jest.spyOn(service, 'fetchTxState').mockRejectedValue(new Error('offline'));
    expect(await service.refreshTwapOrders(scope)).toMatchObject([
      { cancelTxId: CANCEL_TX_ID },
    ]);
  });

  it('tops up one order on top of what the other listed orders still need', async () => {
    const order = buildOrder({
      lastState: buildServerState({ status: ESwapTwapOrderStatus.OPEN }),
    });
    const siblingTxId = `0x${'cd'.repeat(32)}`;
    const siblingVerified = verifiedOrder(
      {
        totalSellAmount: '12000000',
        partSellAmount: '6000000',
        numberOfParts: 2,
      },
      {
        accountId: undefined,
        createTxId: siblingTxId,
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
        fromTokenAmount: '12',
      },
    );
    const { service, post, proxyRPCCall } = createService([order]);
    proxyRPCCall.mockImplementation(
      async ({
        request,
      }: {
        request: { method?: string; params: unknown[] };
      }) => {
        if (request.method === 'eth_getTransactionReceipt') {
          return request.params[0] === siblingTxId
            ? [
                {
                  ...createReceipt(siblingVerified, getTwapShed(USER_ADDRESS)),
                  to: getTwapShed(USER_ADDRESS),
                  transactionHash: siblingTxId,
                },
              ]
            : [null];
        }
        const call = request.params[0] as { to?: string; data?: string };
        return call.data === '0x313ce567'
          ? [uint256(call.to === USDC ? 6 : 18)]
          : [null];
      },
    );
    post.mockResolvedValueOnce({
      data: {
        data: [
          flatOrder(),
          {
            ...flatOrder(siblingVerified.cowTwapHash),
            txId: siblingTxId,
          },
        ],
      },
    });
    await service.refreshTwapOrders(scope);
    jest.spyOn(service, 'fetchApproveAllowanceForDisplay').mockResolvedValue({
      isApproved: true,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      approveAmounted: '12',
      shouldApproveAmount: '0',
    });
    expect(
      await service.prepareTwapOrderApproval({
        orderId: order.id,
        accountId: 'account',
        expectedToken: USDC,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        retainedAmount: '12',
        additionalSellAmount: '12',
      }),
    ).toMatchObject({
      amount: '24',
      spender: COMPOSABLE_COW_POLLER_ADDRESS,
    });
  });

  it('rejects recovered-order re-approval when remote totalSellAmount exceeds on-chain ConditionalOrderCreated schedule and verifies sell token decimals (OK-69926)', async () => {
    const lowDecimalToken = '0x056fd409e1d7a124bd7017459dfea2f387b6d5cd';
    const onChainRecovered = verifiedOrder(
      {
        sellToken: lowDecimalToken,
        totalSellAmount: '10000',
        partSellAmount: '5000',
        numberOfParts: 2,
      },
      {
        accountId: undefined,
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
        fromToken: {
          networkId: 'evm--1',
          contractAddress: lowDecimalToken,
          symbol: 'USDC',
          decimals: 18,
          isNative: false,
        },
        fromTokenAmount: '0.00000000000001',
      },
    );
    const { service, proxyRPCCall, ordersById } = createService([
      onChainRecovered,
    ]);
    proxyRPCCall.mockImplementation(
      async ({
        request,
      }: {
        request: { method?: string; params: unknown[] };
      }) => {
        if (request.method === 'eth_getTransactionReceipt') {
          return [createReceipt(onChainRecovered)];
        }
        const call = request.params[0] as { to?: string; data?: string };
        if (call.data === '0x313ce567') {
          return [uint256(call.to?.toLowerCase() === lowDecimalToken ? 2 : 18)];
        }
        return [null];
      },
    );
    jest
      .spyOn(service, 'fetchApproveAllowanceForDisplay')
      .mockImplementation(async ({ spenderAddress }) => ({
        isApproved: false,
        allowanceTarget: spenderAddress,
        approveAmounted: '0',
        shouldApproveAmount: '100',
      }));

    // Verifies on-chain sellToken + true 2-decimal precision + proven direct-CoW spender (VaultRelayer)
    await expect(
      service.verifyTwapOrderSellToken(onChainRecovered),
    ).resolves.toEqual({
      contractAddress: lowDecimalToken,
      decimals: 2,
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
    });
    expect(ordersById.get(onChainRecovered.id)?.fromToken.decimals).toBe(2);
    expect(ordersById.get(onChainRecovered.id)?.fromTokenAmount).toBe('100');
    expect(ordersById.get(onChainRecovered.id)?.allowanceTarget).toBe(
      COW_VAULT_RELAYER_ADDRESS,
    );

    // Rejects mismatched Poller spender when on-chain receipt proves direct-CoW funding route
    await expect(
      service.prepareTwapOrderApproval({
        orderId: onChainRecovered.id,
        accountId: 'account',
        expectedToken: lowDecimalToken,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '100',
      }),
    ).rejects.toThrow('spender changed');

    // Verified 100-unit approval to proven COW_VAULT_RELAYER_ADDRESS succeeds
    await expect(
      service.prepareTwapOrderApproval({
        orderId: onChainRecovered.id,
        accountId: 'account',
        expectedToken: lowDecimalToken,
        expectedSpender: COW_VAULT_RELAYER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '100',
      }),
    ).resolves.toMatchObject({
      amount: '100',
      spender: COW_VAULT_RELAYER_ADDRESS,
      tokenInfo: { decimals: 2, address: lowDecimalToken },
    });

    // Rejects contradictory progress (both 0 and non-zero executedSellAmount < filledParts * partSellAmount) with localized error key
    const verifiedSnapshot = ordersById.get(onChainRecovered.id)!;
    for (const invalidExecuted of ['0', '1']) {
      ordersById.set(onChainRecovered.id, {
        ...verifiedSnapshot,
        lastState: {
          ...verifiedSnapshot.lastState!,
          filledParts: 1,
          executedSellAmount: invalidExecuted,
        },
      });
      await expect(
        service.prepareTwapOrderApproval({
          orderId: onChainRecovered.id,
          accountId: 'account',
          expectedToken: lowDecimalToken,
          expectedSpender: COW_VAULT_RELAYER_ADDRESS,
          retainedAmount: '0',
          additionalSellAmount: invalidExecuted === '0' ? '100' : '99.99',
        }),
      ).rejects.toMatchObject({
        data: { reason: 'invalid_order_progress' },
      });
    }

    // Rejects stale approval snapshot if a part fills while async receipt verification is in-flight
    ordersById.set(onChainRecovered.id, verifiedSnapshot);
    proxyRPCCall.mockImplementationOnce(async () => [uint256(2)]);
    proxyRPCCall.mockImplementationOnce(async () => {
      ordersById.set(onChainRecovered.id, {
        ...verifiedSnapshot,
        lastState: {
          ...verifiedSnapshot.lastState!,
          filledParts: 1,
          executedSellAmount: '5000',
        },
      });
      return [createReceipt(onChainRecovered)];
    });
    await expect(
      service.prepareTwapOrderApproval({
        orderId: onChainRecovered.id,
        accountId: 'account',
        expectedToken: lowDecimalToken,
        expectedSpender: COW_VAULT_RELAYER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '100',
      }),
    ).rejects.toThrow('remaining amount changed');

    // Rejects static plan tampering (10000 -> 90000) occurring DURING async receipt verification on re-read
    ordersById.set(onChainRecovered.id, verifiedSnapshot);
    proxyRPCCall.mockImplementationOnce(async () => [uint256(2)]);
    proxyRPCCall.mockImplementationOnce(async () => {
      ordersById.set(onChainRecovered.id, {
        ...verifiedSnapshot,
        fromTokenAmount: '900',
        lastState: {
          ...verifiedSnapshot.lastState!,
          totalSellAmount: '90000',
          partSellAmount: '45000',
        },
      });
      return [createReceipt(onChainRecovered)];
    });
    await expect(
      service.prepareTwapOrderApproval({
        orderId: onChainRecovered.id,
        accountId: 'account',
        expectedToken: lowDecimalToken,
        expectedSpender: COW_VAULT_RELAYER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '900',
      }),
    ).rejects.toThrow(/unverified order identity/);

    // Tampering totalSellAmount above on-chain n * partSellAmount (10000 -> 90000) before verification is rejected
    ordersById.set(onChainRecovered.id, {
      ...verifiedSnapshot,
      fromTokenAmount: '900',
      lastState: {
        ...verifiedSnapshot.lastState!,
        totalSellAmount: '90000',
      },
    });
    await expect(
      service.prepareTwapOrderApproval({
        orderId: onChainRecovered.id,
        accountId: 'account',
        expectedToken: lowDecimalToken,
        expectedSpender: COW_VAULT_RELAYER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '900',
      }),
    ).rejects.toThrow(/unverified order identity/);
  });

  it('returns the complete wallet scope and separates legacy and Poller allowances', async () => {
    const order = buildOrder({ allowanceTarget: COW_VAULT_RELAYER_ADDRESS });
    const { service, post } = createService([order]);
    post.mockResolvedValueOnce({
      data: { data: [flatOrder(), flatOrder(`0x${'77'.repeat(32)}`)] },
    });
    const rows = await service.refreshTwapOrders(scope);
    expect(rows).toHaveLength(2);
    const params = {
      ...scope,
      networkId: order.networkId,
      tokenAddress: order.fromToken.contractAddress,
      tokenDecimals: 6,
      additionalSellAmount: '0',
    };
    expect(await service.computeTwapRequiredAllowance(params)).toMatchObject({
      spender: COMPOSABLE_COW_POLLER_ADDRESS,
      retainedAmount: '12',
    });
    expect(
      await service.computeTwapRequiredAllowance({
        ...params,
        candidateSpender: order.allowanceTarget,
      }),
    ).toMatchObject({
      spender: COW_VAULT_RELAYER_ADDRESS,
      retainedAmount: '12',
    });
  });

  it('rejects remove calldata whose decoded hash does not match the selected order tuple hash', async () => {
    const order = verifiedOrder();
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

  function buildQuoteEventItem() {
    const { quote } = buildRegistrationParams();
    return {
      info: { provider: quote.provider },
      fromTokenInfo: quote.fromTokenInfo,
      toTokenInfo: quote.toTokenInfo,
      fromAmount: quote.fromAmount,
      toAmount: quote.toAmount,
      fee: { percentageFee: 0, costSavings: '0.05' },
      quoteResultCtx: quote.quoteResultCtx,
    };
  }

  it('requests TWAP through quote/events and keeps the quoted fees and schedule', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const order = buildOrder();
    const item = buildQuoteEventItem();
    const get = jest.spyOn(client, 'get').mockResolvedValueOnce(
      quoteEvents(
        { ...item, info: { provider: 'Other' }, toAmount: '123' },
        {
          ...item,
          errorMessage: 'Provider unavailable',
          toAmount: undefined,
        },
        item,
      ),
    );
    const quote = await service.fetchTwapQuote({
      ...order,
      priceProtectionPercent: 5,
    });
    expect(get).toHaveBeenCalledWith(
      '/swap/v1/quote/events',
      expect.objectContaining({
        params: expect.objectContaining({
          protocol: 'Twap',
          kind: 'sell',
          fromTokenAmount: '3',
          fromTokenAddress: USDC,
          toTokenAddress: WETH,
          userAddress: USER_ADDRESS,
          receivingAddress: USER_ADDRESS,
          numberOfParts: 2,
          timeBetweenParts: 3600,
          slippagePercentage: 5,
        }),
      }),
    );
    expect(quote?.quoteResultCtx?.cowTwap).toEqual(item.quoteResultCtx.cowTwap);
    expect(quote?.raw.fee).toEqual(item.fee);
    expect(quote?.raw).toEqual(item);
  });

  it.each([
    { toAmount: '0' },
    { toAmount: 'NaN' },
    { toAmount: 'Infinity' },
    {
      quoteResultCtx: { cowTwap: { numberOfParts: 2, timeBetweenParts: 3600 } },
    },
  ])(
    'ignores unusable TWAP frames before a reviewable quote (%j)',
    async (invalid) => {
      const { service } = createService();
      const client = await service.getClient(EServiceEndpointEnum.Swap);
      const params = buildRegistrationParams();
      const item = buildQuoteEventItem();
      const bad = { ...item, ...invalid };
      jest
        .spyOn(client, 'get')
        .mockResolvedValueOnce(quoteEvents(bad, item))
        .mockResolvedValueOnce(quoteEvents(bad));
      const quote = await service.fetchTwapQuote(params);
      expect(quote?.toAmount).toBe(item.toAmount);
      expect(quote?.quoteResultCtx?.cowTwap).toEqual(
        item.quoteResultCtx.cowTwap,
      );
      expect(quote?.raw.fee).toEqual(item.fee);
      await expect(service.fetchTwapQuote(params)).rejects.toThrow(
        /^twap_quote_unavailable$/,
      );
    },
  );

  it.each([
    { scenario: 'standalone' },
    {
      scenario: 'followed by no routes',
      trailer: 'data: {"totalQuoteCount":0,"eventId":"twap-event"}\n\n',
    },
    { scenario: 'with stray quote fields', extra: buildQuoteEventItem() },
  ])(
    'preserves a TWAP stream rejection without making it reviewable ($scenario)',
    async ({ trailer = '', extra }) => {
      const { service } = createService();
      const client = await service.getClient(EServiceEndpointEnum.Swap);
      const params = buildRegistrationParams();
      const rejection = {
        ...extra,
        eventId: 'twap-event',
        errorMessage: 'Pair not supported',
      };
      jest.spyOn(client, 'get').mockResolvedValueOnce({
        data: `data: ${JSON.stringify(rejection)}\n\n${trailer}`,
      });

      const quote = await service.fetchTwapQuote(params);

      expect(quote?.errorMessage).toBe('Pair not supported');
      expect(quote?.fromTokenInfo).toEqual(params.fromToken);
      expect(quote?.toTokenInfo).toEqual(params.toToken);
      expect(quote?.toAmount).toBeUndefined();
      expect(quote?.quoteResultCtx).toBeUndefined();
      expect(quote?.raw).toEqual({});
    },
  );

  it('prioritizes a TWAP provider answer over a stream error', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const params = buildRegistrationParams();
    const item = buildQuoteEventItem();
    const error = 'data: {"errorMessage":"Request rejected"}\n\n';
    jest
      .spyOn(client, 'get')
      .mockResolvedValueOnce({ data: error + quoteEvents(item).data })
      .mockResolvedValueOnce({
        data:
          error +
          quoteEvents({
            ...item,
            toAmount: undefined,
            errorMessage: 'Minimum amount not reached',
          }).data,
      });
    expect((await service.fetchTwapQuote(params))?.raw).toEqual(item);
    expect((await service.fetchTwapQuote(params))?.errorMessage).toBe(
      'Minimum amount not reached',
    );
  });

  it('distinguishes no TWAP routes from an interrupted or malformed quote stream', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const params = { ...buildOrder(), priceProtectionPercent: 5 };
    const get = jest
      .spyOn(client, 'get')
      .mockResolvedValueOnce({ data: 'data: {"totalQuoteCount":0}\r\n\r\n' })
      .mockResolvedValueOnce({ data: 'data: {"errorMessage":"  "}\n\n' })
      .mockResolvedValueOnce({ data: 'data: {"errorMessage":123}\n\n' })
      .mockResolvedValueOnce({ data: 'data: {"totalQuoteCount":1}\n\n' })
      .mockResolvedValueOnce({ data: 'data: {"data":[]}\n' })
      .mockResolvedValueOnce({ data: 'data: {bad json}\n\n' })
      .mockResolvedValueOnce({ data: '{"code":500}' });
    await expect(service.fetchTwapQuote(params)).resolves.toBeUndefined();
    for (let i = 0; i < 6; i += 1) {
      await expect(service.fetchTwapQuote(params)).rejects.toThrow(
        /^twap_quote_unavailable$/,
      );
    }
    expect(get).toHaveBeenCalledTimes(7);
  });

  it('cancels only the superseded TWAP stream and ignores a late result', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const params = { ...buildOrder(), priceProtectionPercent: 5 };
    const answer = quoteEvents({
      info: { provider: SWAP_TWAP_PROVIDER },
      fromTokenInfo: params.fromToken,
      toTokenInfo: params.toToken,
      errorMessage: 'Pair not supported',
    });
    const pending = Promise.withResolvers<typeof answer>();
    const started = Promise.withResolvers<void>();
    const get = jest
      .spyOn(client, 'get')
      .mockImplementationOnce(async () => {
        started.resolve();
        return pending.promise;
      })
      .mockResolvedValueOnce(answer);
    const old = service.fetchTwapQuote(params, 'old');
    await started.promise;
    const current = service.fetchTwapQuote(params, 'current');
    await service.cancelFetchTwapQuote('old');
    pending.resolve(answer);
    await expect(old).resolves.toBeUndefined();
    await expect(current).resolves.toMatchObject({
      errorMessage: 'Pair not supported',
    });
    expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(false);
  });

  function wethToUsdcSchedule() {
    return {
      cowTwap: {
        ...buildRegistrationParams().quote.quoteResultCtx.cowTwap,
        partSellAmount: '500000000000000000',
        totalSellAmount: '1000000000000000000',
        minPartLimit: '1425000000',
      },
    };
  }

  it('re-quotes the verified native wrapper over a separate event stream', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const { fromToken: usdc, toToken: weth } = buildOrder();
    const eth = { ...weth, contractAddress: '', isNative: true, symbol: 'ETH' };
    const info = { provider: SWAP_TWAP_PROVIDER };
    const wrap = quoteEvents({
      info,
      fromTokenInfo: eth,
      toTokenInfo: usdc,
      shouldWrappedToken: weth,
    });
    const get = jest
      .spyOn(client, 'get')
      .mockResolvedValueOnce(wrap)
      .mockResolvedValueOnce(
        quoteEvents({
          info,
          fromTokenInfo: weth,
          toTokenInfo: usdc,
          fromAmount: '1',
          toAmount: '3000',
          quoteResultCtx: wethToUsdcSchedule(),
        }),
      );
    const params = {
      ...buildOrder(),
      fromToken: eth,
      toToken: usdc,
      fromTokenAmount: '1',
      priceProtectionPercent: 5,
    };
    const quote = await service.fetchTwapQuote(params);
    expect(quote?.shouldWrappedToken?.contractAddress).toBe(WETH);
    expect(quote?.toAmount).toBe('3000');
    expect(get).toHaveBeenNthCalledWith(
      2,
      '/swap/v1/quote/events',
      expect.objectContaining({
        params: expect.objectContaining({ fromTokenAddress: WETH }),
      }),
    );

    get.mockResolvedValueOnce(wrap).mockResolvedValueOnce({
      data: 'data: {"errorMessage":"Pair not supported"}\n\n',
    });
    const rejected = await service.fetchTwapQuote(params);
    expect(rejected?.fromTokenInfo.contractAddress).toBe(WETH);
    expect(rejected?.errorMessage).toBe('Pair not supported');
    expect(rejected?.toAmount).toBeUndefined();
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
    getSpy.mockResolvedValueOnce(
      quoteEvents({
        info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
        fromTokenInfo: usdc,
        toTokenInfo: weth,
        fromAmount: '3',
        toAmount: '0.002',
        quoteResultCtx: buildRegistrationParams().quote.quoteResultCtx,
        allowanceResult: {
          allowanceTarget: '0x2222222222222222222222222222222222222222',
          amount: '3',
        },
      }),
    );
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
    getSpy.mockResolvedValueOnce(
      quoteEvents({
        info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
        fromTokenInfo: nativeEth,
        toTokenInfo: usdc,
        shouldWrappedToken: {
          networkId: 'evm--1',
          contractAddress: '0x3333333333333333333333333333333333333333',
          symbol: 'WETH',
          decimals: 18,
        },
      }),
    );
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

  it('returns a quote with the precision of the contracts', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const { fromToken: usdc, toToken: weth } = buildOrder();
    jest.spyOn(client, 'get').mockResolvedValueOnce(
      quoteEvents({
        info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
        fromTokenInfo: usdc,
        toTokenInfo: { ...weth, decimals: 16 },
        fromAmount: '3',
        toAmount: '0.002',
        quoteResultCtx: buildRegistrationParams().quote.quoteResultCtx,
      }),
    );
    const quote = await service.fetchTwapQuote({
      fromToken: usdc,
      toToken: weth,
      fromTokenAmount: '3',
      userAddress: USER_ADDRESS,
      numberOfParts: 2,
      timeBetweenParts: 3600,
      priceProtectionPercent: 5,
    });
    expect(quote?.fromTokenInfo.decimals).toBe(6);
    expect(quote?.toTokenInfo.decimals).toBe(18);
  });

  it('drops a wrapper hint from a quote that does not wrap', async () => {
    const { service } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const { fromToken: usdc, toToken: weth } = buildOrder();
    jest.spyOn(client, 'get').mockResolvedValueOnce(
      quoteEvents({
        info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
        fromTokenInfo: weth,
        toTokenInfo: usdc,
        shouldWrappedToken: { ...weth, decimals: 20 },
        fromAmount: '1',
        toAmount: '3000',
        quoteResultCtx: wethToUsdcSchedule(),
      }),
    );
    const quote = await service.fetchTwapQuote({
      fromToken: weth,
      toToken: usdc,
      fromTokenAmount: '1',
      userAddress: USER_ADDRESS,
      numberOfParts: 2,
      timeBetweenParts: 3600,
      priceProtectionPercent: 5,
    });
    expect(quote?.toAmount).toBe('3000');
    expect(quote?.shouldWrappedToken).toBeUndefined();
  });

  it('merges a concurrent cancel on the second order while writing the first list item', async () => {
    const first = buildOrder();
    const hash = `0x${'ac'.repeat(32)}`;
    const second = buildOrder({ cowTwapHash: hash });
    const { service, patchOrder, post, ordersById } = createService([
      first,
      second,
    ]);
    post.mockResolvedValueOnce({
      data: { data: [flatOrder(), flatOrder(hash)] },
    });
    const patch = patchOrder.getMockImplementation();
    patchOrder.mockImplementationOnce(async (id, update) => {
      await service.markTwapOrderCancelSent({
        orderId: second.id,
        cancelTxId: CANCEL_TX_ID,
      });
      return patch?.(id, update);
    });
    const rows = await service.refreshTwapOrders(scope);
    expect(rows.find((item) => item.id === second.id)?.cancelTxId).toBe(
      CANCEL_TX_ID,
    );
    expect(ordersById.get(second.id)?.cancelTxId).toBe(CANCEL_TX_ID);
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
      tokenDecimals: 6,
      additionalSellAmount: '100',
    });

    expect(res).toEqual({
      spender: '0xd8088f0d57dB91AC6404FB3a9723A890100a6bB3',
      retainedAmount: '100',
      requiredAmount: '200',
    });
  });

  it('keeps the approved spender, never lowers the allowance and rejects stale previews and mismatched owners', async () => {
    const order = buildOrder({
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
      lastState: buildServerState({ status: ESwapTwapOrderStatus.OPEN }),
    });
    const other = buildOrder({
      id: 'other',
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
      fromTokenAmount: '12',
    });
    const { service } = createService([
      order,
      other,
      buildOrder({ id: 'poller' }),
    ]);
    const read = jest.spyOn(service, 'fetchApproveAllowanceForDisplay');
    const response = {
      isApproved: true,
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
      approveAmounted: '8',
      shouldApproveAmount: '0',
    };
    read.mockResolvedValue(response);
    const params = {
      orderId: order.id,
      accountId: 'account',
      expectedToken: USDC,
      expectedSpender: COW_VAULT_RELAYER_ADDRESS,
      retainedAmount: '12',
      additionalSellAmount: '3',
    };
    await expect(
      service.prepareTwapOrderApproval({
        ...params,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
      }),
    ).rejects.toThrow(/spender/);
    await expect(
      service.prepareTwapOrderApproval({ ...params, expectedToken: DAI }),
    ).rejects.toThrow(/token changed/);
    expect(read).not.toHaveBeenCalled();
    expect(await service.prepareTwapOrderApproval(params)).toMatchObject({
      spender: COW_VAULT_RELAYER_ADDRESS,
      amount: '15',
      isMax: false,
    });
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({
        spenderAddress: COW_VAULT_RELAYER_ADDRESS,
        walletAddress: USER_ADDRESS,
      }),
    );
    // Other open orders share this allowance, so it is never lowered.
    read.mockResolvedValue({ ...response, approveAmounted: '20' });
    expect(await service.prepareTwapOrderApproval(params)).toBeUndefined();
    read.mockResolvedValue(response);
    await expect(
      service.prepareTwapOrderApproval({ ...params, retainedAmount: '0' }),
    ).rejects.toThrow(/retained amount changed/);
    await expect(
      service.prepareTwapOrderApproval({
        ...params,
        additionalSellAmount: '2',
      }),
    ).rejects.toThrow(/remaining amount changed/);
    read.mockResolvedValue({
      ...response,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });
    await expect(service.prepareTwapOrderApproval(params)).rejects.toThrow();
    read.mockResolvedValue({ ...response, approveAmounted: '' });
    await expect(service.prepareTwapOrderApproval(params)).rejects.toThrow();
    read.mockResolvedValue(response);
    jest
      .spyOn(service.backgroundApi.serviceAccount, 'getAccountAddressForApi')
      .mockResolvedValue('0xother');
    await expect(service.prepareTwapOrderApproval(params)).rejects.toThrow();
  });

  it('reads the precision and native flag of a listed token from its contract address', async () => {
    const { service, post } = createService();
    const row = flatOrder();
    post.mockResolvedValueOnce({
      data: {
        data: [{ ...row, fromToken: { ...row.fromToken, isNative: true } }],
      },
    });
    const [order] = await service.refreshTwapOrders(scope);
    expect(order.fromToken).toMatchObject({ decimals: 6, isNative: false });
    expect(
      await service.computeTwapRequiredAllowance({
        ...scope,
        networkId: order.networkId,
        tokenAddress: order.fromToken.contractAddress,
        tokenDecimals: 6,
        additionalSellAmount: '0',
      }),
    ).toMatchObject({ retainedAmount: '12' });
  });

  it('sizes a listed WETH order with the precision of the contract', async () => {
    // 6 WETH, listed as if WETH had 16 decimals.
    const { service, post } = createService();
    post.mockResolvedValue({
      data: {
        data: [
          {
            ...flatOrder(),
            fromToken: { ...buildOrder().toToken, decimals: 16 },
            toToken: buildOrder().fromToken,
            fromAmount: '6000000000000000000',
          },
        ],
      },
    });
    const [listed] = await service.refreshTwapOrders(scope);
    expect(listed.fromTokenAmount).toBe('6');
    expect(getSwapTwapTradeAgainPrefill(listed)).toMatchObject({
      fromToken: { decimals: 18 },
      fromTokenAmount: '6',
    });
  });

  it.each([
    ['filled a part', { executedSellAmount: '1500000' }, {}],
    ['ended', { status: ESwapTwapOrderStatus.EXPIRED }, {}],
    ['is being cancelled', {}, { cancelTxId: CANCEL_TX_ID }],
  ])(
    'rejects a top-up when the order %s after it was shown',
    async (_, state, changes) => {
      const open = { status: ESwapTwapOrderStatus.OPEN };
      const order = buildOrder({
        lastState: buildServerState({ ...open, ...state }),
        ...changes,
      });
      const { service } = createService([order]);
      jest.spyOn(service, 'fetchApproveAllowanceForDisplay').mockResolvedValue({
        isApproved: true,
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
        approveAmounted: '0',
        shouldApproveAmount: '0',
      });
      await expect(
        service.prepareTwapOrderApproval({
          orderId: order.id,
          accountId: 'account',
          expectedToken: USDC,
          expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
          retainedAmount: '0',
          additionalSellAmount: '3',
        }),
      ).rejects.toThrow('remaining amount changed');
    },
  );

  it.each([
    [
      'sold a part',
      {
        lastState: buildServerState({
          status: ESwapTwapOrderStatus.OPEN,
          executedSellAmount: '1500000',
        }),
      },
    ],
    ['was cancelled', { cancelTxId: CANCEL_TX_ID }],
  ])(
    'rejects a top-up when the order %s while the allowance was read',
    async (_, changes) => {
      const order = buildOrder({
        lastState: buildServerState({ status: ESwapTwapOrderStatus.OPEN }),
      });
      const { service, ordersById } = createService([order]);
      jest
        .spyOn(service, 'fetchApproveAllowanceForDisplay')
        .mockImplementation(async () => {
          ordersById.set(order.id, { ...order, ...changes });
          return {
            isApproved: true,
            allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
            approveAmounted: '0',
            shouldApproveAmount: '0',
          };
        });
      await expect(
        service.prepareTwapOrderApproval({
          orderId: order.id,
          accountId: 'account',
          expectedToken: USDC,
          expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
          retainedAmount: '0',
          additionalSellAmount: '3',
        }),
      ).rejects.toThrow('remaining amount changed');
    },
  );

  it('rejects an approval sized with a precision the contract does not have', async () => {
    // 3 USDC, cached and shown as 0.03.
    const usdc = { ...buildOrder().fromToken, decimals: 8 };
    const open = buildServerState({ status: ESwapTwapOrderStatus.OPEN });
    const order = buildOrder({ fromToken: usdc, lastState: open });
    const other = buildOrder({ id: 'other', fromToken: usdc, lastState: open });
    const { service } = createService([order, other]);
    jest.spyOn(service, 'fetchApproveAllowanceForDisplay').mockResolvedValue({
      isApproved: true,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      approveAmounted: '0',
      shouldApproveAmount: '0',
    });
    const approve = (retainedAmount: string, additionalSellAmount: string) =>
      service.prepareTwapOrderApproval({
        orderId: order.id,
        accountId: 'account',
        expectedToken: USDC,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        retainedAmount,
        additionalSellAmount,
      });
    await expect(approve('0.03', '0.03')).rejects.toThrow('amount changed');
    await expect(approve('3', '0.03')).rejects.toThrow('amount changed');
    expect(await approve('3', '3')).toMatchObject({
      amount: '6',
      tokenInfo: { decimals: 6 },
    });
  });

  it('rejects the approval when the sell contract changes meanwhile', async () => {
    const order = buildOrder({
      lastState: buildServerState({ status: ESwapTwapOrderStatus.OPEN }),
    });
    const { service, ordersById } = createService([order]);
    jest
      .spyOn(service, 'fetchApproveAllowanceForDisplay')
      .mockImplementation(async () => {
        ordersById.set(order.id, {
          ...order,
          fromToken: { ...order.fromToken, contractAddress: DAI },
        });
        return {
          isApproved: true,
          allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
          approveAmounted: '0',
          shouldApproveAmount: '0',
        };
      });
    await expect(
      service.prepareTwapOrderApproval({
        orderId: order.id,
        accountId: 'account',
        expectedToken: USDC,
        expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
        retainedAmount: '0',
        additionalSellAmount: '3',
      }),
    ).rejects.toThrow('token changed');
  });

  it('strips untrusted token logos from the approval payload', async () => {
    const trustedNetworkLogo = 'https://onekey-asset.com/static/eth.png';
    const order = buildOrder({
      fromToken: {
        ...buildOrder().fromToken,
        logoURI: 'https://evil.example/token.png',
        networkLogoURI: trustedNetworkLogo,
      },
      lastState: buildServerState({ status: ESwapTwapOrderStatus.OPEN }),
    });
    const { service } = createService([order]);
    jest.spyOn(service, 'fetchApproveAllowanceForDisplay').mockResolvedValue({
      isApproved: false,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      approveAmounted: '0',
      shouldApproveAmount: '3',
    });

    const approval = await service.prepareTwapOrderApproval({
      orderId: order.id,
      accountId: 'account',
      expectedToken: USDC,
      expectedSpender: COMPOSABLE_COW_POLLER_ADDRESS,
      retainedAmount: '0',
      additionalSellAmount: '3',
    });

    expect(approval?.tokenInfo?.logoURI).toBeUndefined();
    expect(approval?.tokenInfo).toMatchObject({
      networkLogoURI: trustedNetworkLogo,
    });
  });

  it.each([6.5, -1, 1e9])(
    'does not size an allowance with a precision of %d',
    async (tokenDecimals) => {
      const { service } = createService([buildOrder()]);
      await expect(
        service.computeTwapRequiredAllowance({
          ...scope,
          networkId: 'evm--1',
          tokenAddress: USDC,
          tokenDecimals,
          additionalSellAmount: '1',
        }),
      ).rejects.toThrow('unexpected token precision');
    },
  );

  it('shares a concurrent list request and excludes drafts', async () => {
    const draft = buildOrder({ isBroadcasted: false });
    const { service, post } = createService([draft]);
    post.mockResolvedValue({ data: { data: [flatOrder()] } });
    const results = await Promise.all([
      service.refreshTwapOrders(scope),
      service.refreshTwapOrders(scope),
    ]);
    expect(results).toEqual([[], []]);
    expect(post).toHaveBeenCalledTimes(1);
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
        approvedInfo: {
          isApproved: true,
          allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
        },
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

  // What build-tx answers for the quoted schedule.
  function buildCreateResponse(
    params: ReturnType<typeof buildRegistrationParams>,
  ) {
    const fullIface = new Interface([
      'function create((address handler, bytes32 salt, bytes staticInput) params, bool dispatch)',
    ]);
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
    return {
      data: {
        code: 0,
        data: {
          tx: createTx,
          ctx: { twapSalt: TWAP_SALT, twapStaticInput: staticInput },
        },
      },
    };
  }

  it('stores the service order ID without replacing the local key and checks the new create terms', async () => {
    const { service, post, ordersById } = createService();
    const params = buildRegistrationParams();
    const {
      data: {
        data: { tx, ctx },
      },
    } = buildCreateResponse(params);
    const cowTwapHash = computeComposableCowOrderHash(ctx);
    const body = {
      tx,
      orderId: '98765',
      ctx: {
        cowTwapHash,
        cowTwapSalt: ctx.twapSalt,
        cowTwapStaticInput: ctx.twapStaticInput,
      },
    };
    post.mockResolvedValueOnce({
      data: {
        code: 0,
        data: { ...body, ctx: { ...body.ctx, cowTwapHash: HashZero } },
      },
    });
    await expect(service.prepareTwapCreateRegistration(params)).rejects.toThrow(
      'order hash mismatch',
    );
    expect(ordersById.size).toBe(0);
    post.mockResolvedValueOnce({ data: { code: 0, data: body } });
    const { order } = await service.prepareTwapCreateRegistration(params);
    expect(order.id).not.toBe(body.orderId);
    expect(ordersById.get(order.id)).toMatchObject({
      swapOrderId: body.orderId,
      cowTwapHash,
    });
  });

  it('rejects a failed TWAP review build and accepts a successful retry without creating a draft', async () => {
    const { service, client, post, ordersById } = createService();
    const params = buildRegistrationParams();
    jest.spyOn(client, 'get').mockResolvedValue({
      data: { data: { isApproved: true } },
    });
    const error = new OneKeyServerApiError({
      code: 422,
      message: 'Account not supported',
    });
    post
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ data: { data: {} } })
      .mockResolvedValueOnce(buildCreateResponse(params));

    await expect(service.prepareTwapReviewPlan(params)).rejects.toBe(error);
    await expect(service.prepareTwapReviewPlan(params)).rejects.toThrow(
      'TWAP create transaction is missing',
    );
    const plan = await service.prepareTwapReviewPlan(params);
    expect(plan.preBuiltCreate.tx.to).toBe(COMPOSABLE_COW_ADDRESS);
    expect(plan.needsApprove).toBe(false);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/swap/v1/build-tx',
      '/swap/v1/build-tx',
      '/swap/v1/build-tx',
    ]);
    expect(ordersById.size).toBe(0);
  });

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

  // Reviewed: 0.002 to receive in 2 parts at 5% protection, so at least
  // 0.00095 per part.
  it.each([
    ['a token minimum', '1', undefined],
    ['a minimum for 50% protection', '500000000000000', undefined],
    [
      'a minimum for an atomic total other than the reviewed one',
      '95000000000000',
      '200000000000000',
    ],
  ])('rejects %s before build-tx', async (_, minPartLimit, atomicTotal) => {
    const params = buildRegistrationParams();
    params.quote.quoteResultCtx.cowTwap.minPartLimit = minPartLimit;
    const { service, post, ordersById } = createService();
    post.mockResolvedValueOnce(buildCreateResponse(params));

    await expect(
      service.prepareTwapCreateRegistration({
        ...params,
        quote: {
          ...params.quote,
          quoteResultCtx: {
            ...params.quote.quoteResultCtx,
            cowSwapQuoteToAmount: atomicTotal,
          },
        },
      }),
    ).rejects.toThrow('minimum out of range');
    expect(post).not.toHaveBeenCalled();
    expect(ordersById.size).toBe(0);
  });

  it('rejects an order sized with a wrapper precision the contract does not have', async () => {
    const base = buildRegistrationParams();
    const wrapper = { ...base.toToken, decimals: 20 };
    const cowTwap = {
      ...base.quote.quoteResultCtx.cowTwap,
      // 300 WETH for the 3 ETH the user entered.
      partSellAmount: '150000000000000000000',
      totalSellAmount: '300000000000000000000',
      minPartLimit: '4275000000',
    };
    const params = {
      ...base,
      fromToken: wrapper,
      toToken: base.fromToken,
      quote: {
        ...base.quote,
        fromTokenInfo: wrapper,
        toTokenInfo: base.fromToken,
        shouldWrappedToken: wrapper,
        toAmount: '9000',
        quoteResultCtx: { cowTwap },
        raw: { quoteResultCtx: { cowTwap } },
      },
    };
    const { service, post, ordersById } = createService();
    post.mockResolvedValue(buildCreateResponse(params));
    const native = {
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    };

    await expect(
      service.prepareTwapCreateRegistration({ ...params, fromToken: native }),
    ).rejects.toThrow('sell total mismatch');
    await expect(service.prepareTwapCreateRegistration(params)).rejects.toThrow(
      'unexpected token precision',
    );
    expect(ordersById.size).toBe(0);
  });

  it.each([
    ['WETH', {}],
    ['ETH', { contractAddress: '', symbol: 'ETH', isNative: true }],
    ['ETH without the native flag', { contractAddress: '', symbol: 'ETH' }],
    [
      'ETH at its placeholder address',
      { contractAddress: EVM_NATIVE_TOKEN_ADDRESS, symbol: 'ETH' },
    ],
  ])(
    'rejects %s reviewed with a precision it does not have, even when the quote is right',
    async (_, token) => {
      const base = buildRegistrationParams();
      const buyToken = { ...base.toToken, ...token };
      const params = {
        ...base,
        toToken: buyToken,
        quote: { ...base.quote, toTokenInfo: buyToken },
      };
      const { service, post, ordersById } = createService();
      // The price cap on the review is 100 times tighter than the signed one.
      await expect(
        service.prepareTwapCreateRegistration({
          ...params,
          toToken: { ...buyToken, decimals: 16 },
        }),
      ).rejects.toThrow('unexpected token precision');
      expect(post).not.toHaveBeenCalled();
      expect(ordersById.size).toBe(0);
    },
  );

  it.each([
    ['sell', { fromToken: 8 }],
    ['buy', { toToken: 8 }],
  ])(
    'rejects an ERC-20 %s token whose contract reports another precision',
    async (_, decimals) => {
      const base = buildRegistrationParams();
      const dai = {
        ...base.toToken,
        contractAddress: DAI,
        symbol: 'DAI',
        decimals: 'toToken' in decimals ? decimals.toToken : 18,
      };
      const usdc = {
        ...base.fromToken,
        decimals: 'fromToken' in decimals ? decimals.fromToken : 6,
      };
      const { service, post, ordersById } = createService();
      await expect(
        service.prepareTwapCreateRegistration({
          ...base,
          fromToken: usdc,
          toToken: dai,
          quote: {
            ...base.quote,
            fromTokenInfo: usdc,
            toTokenInfo: dai,
            // Keeps the quoted minimum valid for the reviewed precision.
            toAmount: 'toToken' in decimals ? '20000000' : '0.002',
          },
        }),
      ).rejects.toThrow('unexpected token precision');
      expect(post).not.toHaveBeenCalled();
      expect(ordersById.size).toBe(0);
    },
  );

  it.each([[null], ['0x'], [uint256(256)]])(
    'rejects an order when the contract precision reads as %s',
    async (result) => {
      const { service, post, proxyRPCCall } = createService();
      proxyRPCCall.mockResolvedValue([result]);
      await expect(
        service.prepareTwapCreateRegistration(buildRegistrationParams()),
      ).rejects.toThrow('unexpected token precision');
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each([6.5, -1, 1e9])(
    'rejects a reviewed precision of %d before it converts an amount',
    async (decimals) => {
      const base = buildRegistrationParams();
      const { service, proxyRPCCall } = createService();
      await expect(
        service.prepareTwapCreateRegistration({
          ...base,
          toToken: {
            ...base.toToken,
            contractAddress: DAI,
            decimals,
          },
        }),
      ).rejects.toThrow('unexpected token precision');
      expect(proxyRPCCall).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['fromToken', '0.5'],
    ['toToken', '2'],
    ['toToken', '0'],
  ] as const)(
    'rejects the %s when its shown amount is scaled by %s',
    async (key, balanceMultiplier) => {
      const base = buildRegistrationParams();
      const { service, post, ordersById } = createService();
      await expect(
        service.prepareTwapCreateRegistration({
          ...base,
          [key]: { ...base[key], balanceMultiplier },
        }),
      ).rejects.toThrow('unexpected amount scaling');
      expect(post).not.toHaveBeenCalled();
      expect(ordersById.size).toBe(0);
    },
  );

  it('never wraps ETH for a token contract that is flagged as native', async () => {
    const base = buildRegistrationParams();
    const flagged = { ...base.fromToken, isNative: true };
    const weth = base.toToken;
    const dai = {
      ...weth,
      contractAddress: DAI,
      symbol: 'DAI',
    };
    const { service, post } = createService();
    const client = await service.getClient(EServiceEndpointEnum.Swap);
    const get = jest.spyOn(client, 'get').mockResolvedValue(
      quoteEvents({
        info: { provider: SWAP_TWAP_PROVIDER, providerName: 'CoW Swap' },
        fromTokenInfo: flagged,
        toTokenInfo: dai,
        shouldWrappedToken: weth,
      }),
    );
    const quote = await service.fetchTwapQuote({
      fromToken: flagged,
      toToken: dai,
      fromTokenAmount: '3',
      userAddress: USER_ADDRESS,
      numberOfParts: 2,
      timeBetweenParts: 3600,
      priceProtectionPercent: 5,
    });
    expect(get).toHaveBeenCalledTimes(1);
    expect(quote?.shouldWrappedToken).toBeUndefined();

    await expect(
      service.prepareTwapCreateRegistration({
        ...base,
        fromToken: flagged,
        quote: { ...base.quote, shouldWrappedToken: weth },
      }),
    ).rejects.toThrow('unexpected native token');
    expect(post).not.toHaveBeenCalled();
  });

  it('sends the interval chosen after the quote and rejects a build that still has the quoted one', async () => {
    const params = buildRegistrationParams();
    const quote = applySwapTwapTerms({
      quote: params.quote,
      quotedPercent: 5,
      intervalSeconds: 14_400,
      priceProtectionPercent: 5,
    });
    if (!quote) throw new OneKeyLocalError('fixture must be adjustable');
    const { service, post, ordersById } = createService();
    post.mockResolvedValueOnce(buildCreateResponse(params));

    await expect(
      service.prepareTwapCreateRegistration({
        ...params,
        quote,
        timeBetweenParts: 14_400,
      }),
    ).rejects.toThrow('schedule mismatch');
    expect(post).toHaveBeenCalledWith(
      '/swap/v1/build-tx',
      expect.objectContaining({
        timeBetweenParts: 14_400,
        quoteResultCtx: {
          cowTwap: expect.objectContaining({ timeBetweenParts: 14_400 }),
        },
      }),
      expect.anything(),
    );
    expect(ordersById.size).toBe(0);
  });

  it('accepts a verified server build without a delegation lookup and reuses it on persistence retry', async () => {
    const params = buildRegistrationParams();
    const { service, post, ordersById, getDelegationCode } = createService();
    post.mockResolvedValueOnce(buildCreateResponse(params));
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
