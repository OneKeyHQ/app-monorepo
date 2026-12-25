import 'fake-indexeddb/auto';

import { getSwapTwapOrderProgress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { ESwapTwapOrderStatus } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { createTableStore } from '../tableStore/createTableStore';

import { SimpleDbEntitySwapTwapOrders } from './SimpleDbEntitySwapTwapOrders';

import type { ISwapTwapOrderRow } from './SimpleDbEntitySwapTwapOrders';
import type { IKnownTableStoreName } from '../tableStore/types';

let seq = 0;

function createIsolatedStore() {
  seq += 1;
  return createTableStore<ISwapTwapOrderRow>({
    tableName: `swap_twap_orders_test_${seq}` as IKnownTableStoreName,
    primaryKey: 'id',
    columns: {
      id: 'TEXT',
      networkId: 'TEXT',
      userAddressLower: 'TEXT',
      createdAt: 'INTEGER',
      updatedAt: 'INTEGER',
      payloadJson: 'TEXT',
    },
    indexes: ['userAddressLower', 'networkId', 'createdAt'],
    defaultOrderBy: { column: 'createdAt', direction: 'desc' },
  });
}

function createIsolatedEntity() {
  return new SimpleDbEntitySwapTwapOrders(createIsolatedStore());
}

function buildOrder(
  id: string,
  overrides: Partial<ISwapTwapLocalOrder> = {},
): ISwapTwapLocalOrder {
  return {
    id,
    networkId: 'evm--1',
    userAddress: '0xAbCdEf0000000000000000000000000000000001',
    twapSalt: `0x00_${id}`,
    twapStaticInput: '0x1234',
    createTxId: `0x11_${id}`,
    createdAt: 1_700_000_000_000,
    fromToken: {
      networkId: 'evm--1',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      symbol: 'USDC',
      decimals: 6,
    },
    toToken: {
      networkId: 'evm--1',
      contractAddress: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
      symbol: 'WBTC',
      decimals: 8,
    },
    fromTokenAmount: '120000',
    numberOfParts: 6,
    timeBetweenParts: 3600,
    priceProtectionPercent: 5,
    ...overrides,
  };
}

async function loadSnapshot(lastState: unknown) {
  const store = createIsolatedStore();
  const order = buildOrder('legacy');
  const payloadJson = JSON.stringify({ ...order, lastState });
  await store.upsertMany([
    {
      id: order.id,
      networkId: order.networkId,
      userAddressLower: order.userAddress.toLowerCase(),
      createdAt: order.createdAt,
      updatedAt: order.createdAt,
      payloadJson,
    },
  ]);
  return {
    entity: new SimpleDbEntitySwapTwapOrders(store),
    store,
    order,
    payloadJson,
  };
}

describe('SimpleDbEntitySwapTwapOrders (tableStore)', () => {
  it.each([
    ['open', 'pending'],
    ['filled', 'success'],
    ['partially_filled', 'partiallyFilled'],
    ['cancelled', 'canceled'],
    ['expired', 'expired'],
  ])(
    'reads a legacy %s parent without changing part statuses',
    async (status, expected) => {
      const { entity, order } = await loadSnapshot({
        status,
        parts: [{ status: 'open' }],
      });

      expect((await entity.getOrder(order.id))?.lastState).toEqual({
        status: expected,
        parts: [{ status: 'open' }],
      });
    },
  );

  it('reads legacy and current part statuses offline without rewriting the cache', async () => {
    const parts = [
      'filled',
      'skipped',
      'cancelled',
      'success',
      'expired',
      'canceled',
      'pending',
      'open',
    ].map((status, i) => ({ index: i + 1, status }));
    const { entity, store, order, payloadJson } = await loadSnapshot({
      status: 'open',
      totalSellAmount: '80',
      executedSellAmount: '20',
      numberOfParts: parts.length,
      parts,
    });
    const [cached] = await entity.getOrders({ userAddress: order.userAddress });
    const state = cached.lastState;
    expect(state?.parts).toEqual([
      { index: 1, status: 'success' },
      { index: 2, status: 'expired' },
      { index: 3, status: 'canceled' },
      ...parts.slice(3),
    ]);
    expect(state && getSwapTwapOrderProgress(state)).toMatchObject({
      skippedParts: 2,
      remainingParts: 2,
      unsoldSellAmount: '60',
    });
    expect(await entity.getOrder(order.id)).toEqual(cached);
    expect((await store.getById(order.id))?.payloadJson).toBe(payloadJson);
  });

  it.each([
    [undefined, []],
    ['corrupt', []],
    [[null, {}, 42, { status: 'skipped' }], [{ status: 'expired' }]],
  ])('keeps the order when cached parts are %j', async (parts, expected) => {
    const { entity, order } = await loadSnapshot({ status: 'open', parts });
    expect(await entity.getOrder(order.id)).toMatchObject({
      id: order.id,
      lastState: { status: 'pending', parts: expected },
    });
  });

  it('does not overwrite a concurrent cancellation while importing an unseen order', async () => {
    const store = createIsolatedStore();
    const first = new SimpleDbEntitySwapTwapOrders(store);
    const second = new SimpleDbEntitySwapTwapOrders(store);
    const order = buildOrder('concurrent');
    await first.upsertOrder(order);
    const cancelTxId = `0x${'12'.repeat(32)}`;
    await first.patchOrder(order.id, { cancelTxId });
    await second.upsertOrder(order, { onlyIfMissing: true });
    expect((await second.getOrder(order.id))?.cancelTxId).toBe(cancelTxId);
  });

  it('stores, filters by case-insensitive owner and network, and patches orders', async () => {
    const entity = createIsolatedEntity();
    const orderEth = buildOrder('order-eth', { createdAt: 100 });
    const orderBase = buildOrder('order-base', {
      networkId: 'evm--8453',
      createdAt: 200,
    });
    const otherUserOrder = buildOrder('order-other', {
      userAddress: '0x9999999999999999999999999999999999999999',
      createdAt: 300,
    });

    await entity.upsertOrder(orderEth);
    await entity.upsertOrder(orderBase);
    await entity.upsertOrder(otherUserOrder);

    const allForOwner = await entity.getOrders({
      userAddress: '0xabcdef0000000000000000000000000000000001',
    });
    expect(allForOwner.map((item) => item.id)).toEqual([
      'order-base',
      'order-eth',
    ]);

    const onlyEth = await entity.getOrders({
      userAddress: orderEth.userAddress,
      networkId: 'evm--1',
    });
    expect(onlyEth.map((item) => item.id)).toEqual(['order-eth']);

    const patched = await entity.patchOrder('order-eth', {
      cancelTxId: '0x22_cancel',
      lastState: {
        singleOrderHash: '0x33_hash',
        active: false,
        status: ESwapTwapOrderStatus.CANCELLED,
        numberOfParts: 6,
        timeBetweenParts: 3600,
        filledParts: 1,
        totalSellAmount: '120000000000',
        executedSellAmount: '20000000000',
        executedBuyAmount: '18000000',
        partSellAmount: '20000000000',
        minPartLimit: '17000000',
        t0: 1_700_000_000,
        endTime: 1_700_021_600,
        sellToken: orderEth.fromToken.contractAddress,
        buyToken: orderEth.toToken.contractAddress,
        receiver: orderEth.userAddress,
        parts: [],
      },
    });
    expect(patched?.cancelTxId).toBe('0x22_cancel');
    expect((await entity.getOrder('order-eth'))?.lastState?.status).toBe(
      ESwapTwapOrderStatus.CANCELLED,
    );

    const draft = buildOrder('order-draft', {
      createdAt: 400,
      isBroadcasted: false,
    });
    await entity.upsertOrder(draft);
    expect(
      (await entity.getOrders({ userAddress: draft.userAddress })).map(
        (item) => item.id,
      ),
    ).not.toContain('order-draft');
    expect(
      (
        await entity.getOrders({
          userAddress: draft.userAddress,
          includeDrafts: true,
        })
      ).map((item) => item.id),
    ).toContain('order-draft');
    await entity.deleteOrder('order-draft');
    expect(await entity.getOrder('order-draft')).toBeUndefined();
  });

  it('sanitizes untrusted image URLs on legacy reads and new writes', async () => {
    const trustedLogo = 'https://uni.onekey-asset.com/static/usdc.png';
    const trustedChainLogo = 'https://onekey-asset.com/static/eth.png';
    const untrustedLogo = 'https://evil.example/tracker.png';

    const store = createIsolatedStore();
    const legacyOrder = buildOrder('legacy-images', {
      fromToken: {
        ...buildOrder('legacy-images').fromToken,
        logoURI: untrustedLogo,
        networkLogoURI: trustedChainLogo,
      },
      toToken: {
        ...buildOrder('legacy-images').toToken,
        logoURI: trustedLogo,
        networkLogoURI: untrustedLogo,
      },
      providerLogo: untrustedLogo,
      lastState: {
        singleOrderHash: '0x11',
        active: true,
        status: ESwapTwapOrderStatus.OPEN,
        numberOfParts: 6,
        timeBetweenParts: 3600,
        filledParts: 0,
        totalSellAmount: '120000000000',
        executedSellAmount: '0',
        executedBuyAmount: '0',
        partSellAmount: '20000000000',
        minPartLimit: '17000000',
        t0: 1_700_000_000,
        endTime: 1_700_021_600,
        sellToken: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        buyToken: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
        receiver: '0xAbCdEf0000000000000000000000000000000001',
        fromTokenInfo: {
          networkId: 'evm--1',
          symbol: 'USDC',
          logoURI: untrustedLogo,
        },
        toTokenInfo: {
          networkId: 'evm--1',
          symbol: 'WBTC',
          logoURI: trustedLogo,
        },
        parts: [],
      },
    });
    await store.upsertMany([
      {
        id: legacyOrder.id,
        networkId: legacyOrder.networkId,
        userAddressLower: legacyOrder.userAddress.toLowerCase(),
        createdAt: legacyOrder.createdAt,
        updatedAt: legacyOrder.createdAt,
        payloadJson: JSON.stringify(legacyOrder),
      },
    ]);

    const entity = new SimpleDbEntitySwapTwapOrders(store);
    const single = await entity.getOrder(legacyOrder.id);
    const [listed] = await entity.getOrders({
      userAddress: legacyOrder.userAddress,
    });
    for (const order of [single, listed]) {
      expect(order?.fromToken.logoURI).toBeUndefined();
      expect(order?.fromToken.networkLogoURI).toBe(trustedChainLogo);
      expect(order?.toToken.logoURI).toBe(trustedLogo);
      expect(order?.toToken.networkLogoURI).toBeUndefined();
      expect(order?.providerLogo).toBeUndefined();
      expect(order?.lastState?.fromTokenInfo?.logoURI).toBeUndefined();
      expect(order?.lastState?.toTokenInfo?.logoURI).toBe(trustedLogo);
    }

    const written = buildOrder('written-images', {
      providerLogo: untrustedLogo,
      fromToken: {
        ...buildOrder('written-images').fromToken,
        logoURI: untrustedLogo,
      },
    });
    await entity.upsertOrder(written);
    const persisted = await store.getById(written.id);
    expect(persisted?.payloadJson).not.toContain('evil.example');

    const patched = await entity.patchOrder(written.id, {
      providerLogo: untrustedLogo,
    });
    expect(patched?.providerLogo).toBeUndefined();
    expect((await store.getById(written.id))?.payloadJson).not.toContain(
      'evil.example',
    );
  });
});
