import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { PERP_SPLIT_STORE_CONFIGS } from './perpSplitStorage/perpSplitStoreConfig';
import { getPerpSplitStores as getNativePerpSplitStores } from './perpSplitStorage/perpSplitStores.native';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';
import type {
  IPerpsAllDexsAssetCtxsSnapshotCacheEntry,
  ISimpleDbPerpData,
} from './SimpleDbEntityPerp';

let mockStores: IPerpSplitStores;
const mockFlushPerpSplitStores = jest.fn<Promise<boolean>, []>();

const mockNativeRecords = new Map<string, Map<string, string>>();

jest.mock('react-native-mmkv', () => ({
  createMMKV: ({ id }: { id: string }) => {
    if (!id.startsWith('onekey-display-snapshot-perps-')) {
      const { createMMKV } = jest.requireActual<
        typeof import('react-native-mmkv')
      >('../../../../../../apps/desktop/app/libs/react-native-mmkv-mock');
      return createMMKV({ id });
    }
    const records = new Map<string, string>();
    mockNativeRecords.set(id, records);
    return {
      getString: (key: string) => records.get(key),
      set: (key: string, value: string) => records.set(key, value),
      remove: (key: string) => records.delete(key),
      contains: (key: string) => records.has(key),
      clearAll: () => records.clear(),
      trim: jest.fn(),
    };
  },
}));

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStores: () => mockFlushPerpSplitStores(),
  getPerpSplitRevision: () => 0,
  isPerpSplitHydrationPending: () => false,
  discardPendingPerpSplitPrefix: jest.fn(),
}));

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

const assetCtx = {
  dayBaseVlm: '0',
  dayNtlVlm: '0',
  funding: '0',
  impactPxs: null,
  markPx: '1',
  midPx: null,
  openInterest: '0',
  oraclePx: '1',
  premium: null,
  prevDayPx: '1',
};

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityPerp();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

function storedCore(storage: IMemoryStorage) {
  const raw = storage.value as string | null;
  return raw ? (JSON.parse(raw) as { data: Record<string, unknown> }).data : {};
}

async function flushMicrotasks() {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

describe('SimpleDbEntityPerp split storage', () => {
  beforeEach(() => {
    mockStores = createFakePerpSplitStores().stores;
    mockFlushPerpSplitStores.mockReset();
    mockFlushPerpSplitStores.mockResolvedValue(true);
  });

  afterEach(() => {
    mockNativeRecords.forEach((records) => records.clear());
    jest.restoreAllMocks();
  });

  it.each(['oversized', 'manifest rejected'] as const)(
    'keeps the old native market record when its migration is %s',
    async (failure) => {
      jest.replaceProperty(platformEnv, 'isNative', true);
      const stores = getNativePerpSplitStores();
      mockStores = stores;
      const btc = { data: { coin: 'BTC', ctx: assetCtx }, updatedAt: 2 };
      expect(
        stores.market.trySetMany([['ctx/BTC', { k: 'BTC', v: btc }]]),
      ).toBe(true);
      const legacy = {
        tradingUniverses: [[{ name: 'OLD' }]],
        activeAssetCtxSnapshotCache: {
          ETH: {
            data: {
              coin: 'ETH',
              format:
                failure === 'oversized' ? '1'.repeat(4 * 1024 * 1024) : '',
            },
            updatedAt: 1,
          },
        },
      };
      const storage = createMemoryStorage(
        JSON.stringify({ updatedAt: 1, data: legacy }),
      );
      const market = mockNativeRecords.get(
        `onekey-display-snapshot-${PERP_SPLIT_STORE_CONFIGS.market.namespace}`,
      );
      if (!market)
        throw new OneKeyLocalError('Missing native market namespace');
      const set = market.set.bind(market);
      const marketSet = jest.spyOn(market, 'set');
      if (failure === 'manifest rejected') {
        marketSet.mockImplementation((key, value) => {
          if (key === 'manifest')
            throw new OneKeyLocalError('private backend detail');
          return set(key, value);
        });
      }
      const diagnostics = jest.spyOn(
        defaultLogger.perp.common,
        'perpSplitStorageFailed',
      );
      const entity = createEntity(storage);
      const newQuote: IPerpsAllDexsAssetCtxsSnapshotCacheEntry = {
        data: {
          ctxs: [
            [
              '',
              [
                {
                  ...assetCtx,
                  markPx: '2',
                },
              ],
            ],
          ],
        },
        updatedAt: 2,
      };
      const update = (
        prev: ISimpleDbPerpData | null | undefined,
      ): ISimpleDbPerpData => ({
        ...prev,
        hyperliquidTermsAccepted: true,
        tradingUniverses: [
          [
            {
              name: 'NEW',
              assetId: 0,
              szDecimals: 2,
              maxLeverage: 10,
              marginTableId: 1,
            },
          ],
        ],
        allDexsAssetCtxsSnapshotCache: newQuote,
      });
      await expect(entity.setPerpData(update)).rejects.toThrow(
        'Unable to persist Perps cache update',
      );
      expect(await entity.getPerpData()).toMatchObject({
        allDexsAssetCtxsSnapshotCache: newQuote,
      });
      expect(storedCore(storage)).toEqual({
        hyperliquidTermsAccepted: true,
        activeAssetCtxSnapshotCache: legacy.activeAssetCtxSnapshotCache,
      });
      expect(mockFlushPerpSplitStores).not.toHaveBeenCalled();
      const latestQuote = { ...newQuote, updatedAt: 3 };
      await expect(
        entity.setPerpData((prev) => ({
          ...prev,
          allDexsAssetCtxsSnapshotCache: latestQuote,
        })),
      ).rejects.toThrow('Unable to persist Perps cache update');
      await entity.setPerpData((prev) => ({ ...prev, referralCode: 'test' }));
      expect(storedCore(storage)).toEqual({
        hyperliquidTermsAccepted: true,
        referralCode: 'test',
        activeAssetCtxSnapshotCache: legacy.activeAssetCtxSnapshotCache,
      });
      expect(diagnostics.mock.calls).toEqual([
        [{ stage: 'splitWriteRejected', errorName: 'CommitRejected' }],
      ]);

      const restarted = createEntity(storage);
      // The single market record is read by key and can survive a rejected
      // manifest. The retained legacy entry must still be retried.
      expect(await restarted.getPerpData()).toMatchObject({
        tradingUniverses: [[{ name: 'NEW' }]],
        activeAssetCtxSnapshotCache: {
          ...legacy.activeAssetCtxSnapshotCache,
          BTC: btc,
        },
        hyperliquidTermsAccepted: true,
        allDexsAssetCtxsSnapshotCache: latestQuote,
      });
      expect(stores.market.keys()).not.toContain('ctx/ETH');
      await flushMicrotasks();
      marketSet.mockRestore();
      await entity.setPerpData((prev) => ({
        ...prev,
        activeAssetCtxSnapshotCache: { BTC: btc },
        allDexsAssetCtxsSnapshotCache: {
          data: { ctxs: [] },
          updatedAt: 4,
        },
      }));
      expect(storedCore(storage)).toEqual({
        hyperliquidTermsAccepted: true,
        referralCode: 'test',
      });
      expect(
        (await createEntity(storage).getPerpData())
          .allDexsAssetCtxsSnapshotCache?.updatedAt,
      ).toBe(4);
    },
  );

  it.each([
    ['ctx', 'retained'],
    ['book', 'retained'],
    ['ctx', 'evicted'],
  ] as const)(
    'keeps native %s capacity evictions out of the shared record with a %s legacy entry',
    async (kind, legacyStatus) => {
      jest.replaceProperty(platformEnv, 'isNative', true);
      const stores = getNativePerpSplitStores();
      mockStores = stores;
      const now = Date.now();
      const legacyCoin = 'LEGACY';
      const field =
        kind === 'ctx' ? 'activeAssetCtxSnapshotCache' : 'l2BookSnapshotCache';
      const cacheKey = (coin: string) => (kind === 'ctx' ? coin : `${coin}::`);
      const snapshot = (coin: string, updatedAt: number) => ({
        data:
          kind === 'ctx'
            ? { coin, ctx: assetCtx }
            : { coin, time: updatedAt, levels: [[], []] },
        updatedAt,
      });
      const existing = Array.from({ length: 23 }, (_, index) => {
        const coin = `OLD${index}`;
        const key = cacheKey(coin);
        return [
          `${kind}/${key}`,
          { k: key, v: snapshot(coin, now - 100 + index) },
        ] as const;
      });
      expect(stores.market.trySetMany(existing)).toBe(true);
      const raw = JSON.stringify({
        updatedAt: 1,
        data: {
          referralCode: 'test',
          [field]: {
            [cacheKey(legacyCoin)]: {
              ...snapshot(
                legacyCoin,
                now - (legacyStatus === 'evicted' ? 101 : 1),
              ),
              oversized: '1'.repeat(4 * 1024 * 1024),
            },
          },
        },
      });
      const storage = createMemoryStorage(raw);
      const market = mockNativeRecords.get(
        `onekey-display-snapshot-${PERP_SPLIT_STORE_CONFIGS.market.namespace}`,
      );
      if (!market)
        throw new OneKeyLocalError('Missing native market namespace');
      const set = market.set.bind(market);
      const marketSet = jest
        .spyOn(market, 'set')
        .mockImplementation((key, value) => {
          if (key === 'manifest') throw new OneKeyLocalError('Rejected marker');
          return set(key, value);
        });
      const entity = createEntity(storage);
      const update = (coin: string) =>
        kind === 'ctx'
          ? entity.setActiveAssetCtxSnapshotCache({ coin, ctx: assetCtx })
          : entity.setL2BookSnapshotCache({
              coin,
              data: { coin, time: now, levels: [[], []] },
            });
      const newCoins = ['NEW0', 'NEW1', 'NEW2', 'NEW3'];
      for (const coin of newCoins) {
        // eslint-disable-next-line no-await-in-loop
        await expect(update(coin)).rejects.toThrow(
          'Unable to persist Perps cache update',
        );
      }
      expect(storage.setItem.mock.calls).toHaveLength(0);
      expect((storage.value as string).length).toBe(raw.length);
      expect(storage.value === raw).toBe(true);
      expect(stores.market.keys().toSorted()).toEqual(
        existing.map(([key]) => key).toSorted(),
      );
      expect(stores.market.get(`${kind}/${cacheKey('OLD0')}`)).toBeDefined();

      marketSet.mockRestore();
      await update(legacyCoin);
      expect(storedCore(storage)).toEqual({ referralCode: 'test' });
      expect(storage.setItem).toHaveBeenCalledTimes(1);
      const restarted = await createEntity(storage).getPerpData();
      expect(Object.keys(restarted[field] ?? {}).toSorted()).toEqual(
        [
          ...[legacyCoin, ...newCoins].map(cacheKey),
          ...existing.slice(4).map(([, { k }]) => k),
        ].toSorted(),
      );
      expect(stores.market.keys()).toHaveLength(24);
    },
  );

  it('recomputes native market evictions after a restart when deletion failed', async () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    const stores = getNativePerpSplitStores();
    mockStores = stores;
    const now = Date.now();
    expect(
      stores.market.trySetMany(
        Array.from({ length: 24 }, (_, index) => {
          const coin = `OLD${index}`;
          return [
            `ctx/${coin}`,
            {
              k: coin,
              v: { data: { coin, ctx: assetCtx }, updatedAt: now - 24 + index },
            },
          ];
        }),
      ),
    ).toBe(true);
    const market = mockNativeRecords.get(
      `onekey-display-snapshot-${PERP_SPLIT_STORE_CONFIGS.market.namespace}`,
    );
    if (!market) throw new OneKeyLocalError('Missing native market namespace');
    const remove = market.delete.bind(market);
    const rejectRemoval = jest
      .spyOn(market, 'delete')
      .mockImplementation((key) => {
        return key === 'd:ctx/OLD0' ? false : remove(key);
      });
    const raw = JSON.stringify({
      updatedAt: 1,
      data: { referralCode: 'test' },
    });
    const storage = createMemoryStorage(raw);
    await expect(
      createEntity(storage).setActiveAssetCtxSnapshotCache({
        coin: 'NEW',
        ctx: assetCtx,
      }),
    ).rejects.toThrow('Unable to persist Perps cache update');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(stores.market.keys()).toHaveLength(25);
    expect(stores.market.get('ctx/OLD0')).toBeDefined();
    expect(stores.market.get('ctx/NEW')).toBeDefined();

    rejectRemoval.mockRestore();
    const cache = (await createEntity(storage).getPerpData())
      .activeAssetCtxSnapshotCache;
    expect(cache?.OLD0).toBeUndefined();
    expect(cache?.NEW).toBeDefined();
    expect(Object.keys(cache ?? {})).toHaveLength(24);
    await flushMicrotasks();
    expect(stores.market.keys()).toHaveLength(24);
    expect(stores.market.get('ctx/OLD0')).toBeUndefined();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.value).toBe(raw);
  });

  it('logs ordinary write failures once and retries the desired value', async () => {
    const { stores, records, commits } = createFakePerpSplitStores();
    mockStores = stores;
    const failure = jest.spyOn(records.market, 'set').mockImplementation(() => {
      throw new OneKeyLocalError('private snapshot');
    });
    const diagnostics = jest
      .spyOn(defaultLogger.perp.common, 'perpSplitStorageFailed')
      .mockImplementation(() => {
        throw new OneKeyLocalError('diagnostics unavailable');
      });
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    const quote = { coin: 'BTC', ctx: assetCtx };
    await entity.setActiveAssetCtxSnapshotCache(quote);
    expect(commits.market).toBe(4);
    await entity.setActiveAssetCtxSnapshotCache(quote);
    expect(commits.market).toBe(8);
    expect(diagnostics.mock.calls).toEqual([
      [{ stage: 'splitWriteRejected', errorName: 'CommitRejected' }],
    ]);
    expect(
      (await entity.getPerpData()).activeAssetCtxSnapshotCache?.BTC.data.coin,
    ).toBe('BTC');
    expect(storedCore(storage)).toEqual({});
    failure.mockRestore();
    await entity.setPerpData((prev) => prev ?? {});
    expect(
      (await createEntity(storage).getPerpData()).activeAssetCtxSnapshotCache
        ?.BTC.data.coin,
    ).toBe('BTC');
  });

  it('rejects an unconfirmed account deletion and keeps the tombstone through restart', async () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    const diagnostics = jest.spyOn(
      defaultLogger.perp.common,
      'perpSplitStorageFailed',
    );
    const storage = createMemoryStorage(null);
    const records = mockStores!.account;
    records.setMany([['display/0xabc', { k: '0xabc', v: { updatedAt: 1 } }]]);
    const remove = jest.spyOn(records, 'tryRemove').mockReturnValue(false);
    await expect(
      createEntity(storage).clearPerpsAccountDisplayCache('0xabc'),
    ).rejects.toThrow('Unable to confirm Perps cache removal');
    expect(storedCore(storage)).toEqual({
      perpSplitFallback: {
        complete: false,
        removals: [{ store: 'account', key: 'display/0xabc' }],
      },
    });
    expect(diagnostics).toHaveBeenCalledWith({
      stage: 'splitRemovalRejected',
      errorName: 'CommitRejected',
    });
    const restarted = createEntity(storage);
    expect(
      (await restarted.getPerpData()).perpsAccountDisplayCacheByAddress?.[
        '0xabc'
      ],
    ).toBeUndefined();
    await flushMicrotasks();
    remove.mockRestore();
    await restarted.clearPerpsAccountDisplayCache('0xabc');
    expect(records.get('display/0xabc')).toBeUndefined();
    expect(storedCore(storage)).toEqual({});
  });

  it('keeps a removed display section absent when its replacement payload is rejected', async () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    const storage = createMemoryStorage(null);
    const address = '0xabc';
    const key = `display/${address}`;
    const account = mockStores.account;
    account.setMany([
      [
        key,
        {
          k: address,
          v: {
            accountAddress: address,
            updatedAt: 1,
            summary: { updatedAt: 1 },
            spotBalances: { updatedAt: 2 },
          },
        },
      ],
    ]);
    const reject = jest.spyOn(account, 'trySetMany').mockReturnValue(false);
    await expect(
      createEntity(storage).setPerpData((prev) => {
        const entry = prev?.perpsAccountDisplayCacheByAddress?.[address];
        if (!entry) throw new OneKeyLocalError('Missing account fixture');
        return {
          ...prev,
          perpsAccountDisplayCacheByAddress: {
            [address]: { ...entry, summary: undefined },
          },
        };
      }),
    ).rejects.toThrow('Unable to persist Perps cache update');
    const restarted = createEntity(storage);
    const read = () => restarted.getPerpsAccountDisplayCache(address);
    expect(await read()).toMatchObject({ spotBalances: { updatedAt: 2 } });
    expect((await read())?.summary).toBeUndefined();
    await flushMicrotasks();
    reject.mockRestore();
    await restarted.setPerpData((prev) => prev ?? {});
    expect(account.get(key)?.data).toMatchObject({
      v: { spotBalances: { updatedAt: 2 } },
    });
    expect(account.get(key)?.data).not.toHaveProperty('v.summary');
    expect(storedCore(storage)).toEqual({});
  });

  it.each(['display', 'portfolio'] as const)(
    'rejects a partially failed native %s prefix deletion and retries after restart',
    async (kind) => {
      jest.replaceProperty(platformEnv, 'isNative', true);
      const stores = getNativePerpSplitStores();
      mockStores = stores;
      const target = `${kind}/0xabc`;
      const sibling = `${kind}/0xdef`;
      const other = `${kind === 'display' ? 'portfolio' : 'display'}/0xabc`;
      expect(
        stores.account.trySetMany(
          [target, sibling, other].map((key) => {
            const address = key.split('/')[1];
            return [
              key,
              {
                k: address,
                v: { address, accountAddress: address, updatedAt: 1 },
              },
            ];
          }),
        ),
      ).toBe(true);
      const records = mockNativeRecords.get(
        `onekey-display-snapshot-${PERP_SPLIT_STORE_CONFIGS.account.namespace}`,
      );
      if (!records)
        throw new OneKeyLocalError('Missing native account namespace');
      const remove = records.delete.bind(records);
      const failure = jest
        .spyOn(records, 'delete')
        .mockImplementation((key) => key !== `d:${target}` && remove(key));
      const storage = createMemoryStorage(null);
      const clear = (entity: SimpleDbEntityPerp) =>
        kind === 'display'
          ? entity.clearPerpsAccountDisplayCache()
          : entity.clearHyperliquidPortfolioSnapshot();
      await expect(clear(createEntity(storage))).rejects.toThrow(
        'Unable to confirm Perps cache removal',
      );
      expect(stores.account.get(target)).toBeDefined();
      expect(stores.account.get(sibling)).toBeUndefined();
      const restarted = createEntity(storage);
      const map =
        kind === 'display'
          ? (await restarted.getPerpData()).perpsAccountDisplayCacheByAddress
          : (await restarted.getPerpData())
              .hyperliquidPortfolioSnapshotByAddress;
      expect(map?.['0xabc']).toBeUndefined();
      await flushMicrotasks();
      failure.mockRestore();
      await clear(restarted);
      expect(stores.account.get(target)).toBeUndefined();
      expect(stores.account.get(other)).toBeDefined();
      expect(storedCore(storage)).toEqual({});
    },
  );

  it.each([
    ['display', 2],
    ['portfolio', 2],
    ['portfolio', 1],
  ] as const)(
    'keeps a failed native %s deletion hidden until replacement version %i commits',
    async (kind, version) => {
      jest.replaceProperty(platformEnv, 'isNative', true);
      const { stores, records } = createFakePerpSplitStores();
      mockStores = stores;
      const storage = createMemoryStorage(null);
      const entity = createEntity(storage);
      const address = '0xabc';
      const key = `${kind}/${address}`;
      const read = (target: SimpleDbEntityPerp) =>
        kind === 'display'
          ? target.getPerpsAccountDisplayCache(address)
          : target.getHyperliquidPortfolioSnapshot(address);
      const write = (fetchedAt: number) =>
        kind === 'display'
          ? entity.setPerpsAccountDisplaySpotBalances({
              accountAddress: address,
              data: {
                accountAddress: address,
                balances: [],
                spotTotalUsd: String(fetchedAt),
              },
            })
          : entity.setHyperliquidPortfolioSnapshot({
              address,
              fetchedAt,
              isEmpty: true,
              accountValue: '0',
              withdrawable: '0',
              totalMarginUsed: '0',
              totalUnrealizedPnl: '0',
              perpPositions: [],
              spotBalances: [],
              hasOutcomeBalances: false,
              spotTotalUsd: '0',
              netWorthUsd: '0',
              source: 'rest',
              isDegraded: false,
              summaryUpdatedAt: fetchedAt,
              spotUpdatedAt: fetchedAt,
              priceCachedAt: fetchedAt,
            });
      await write(1);
      const stale = await read(entity);
      expect(stale).toBeDefined();

      const diagnostics = jest.spyOn(
        defaultLogger.perp.common,
        'perpSplitStorageFailed',
      );
      const remove = jest
        .spyOn(stores.account, 'tryRemove')
        .mockReturnValue(false);
      const clear =
        kind === 'display'
          ? entity.clearPerpsAccountDisplayCache(address)
          : entity.clearHyperliquidPortfolioSnapshot(address);
      await expect(clear).rejects.toThrow(
        'Unable to confirm Perps cache removal',
      );

      const backendWrite = jest
        .spyOn(records.account, 'set')
        .mockImplementation(() => {
          throw new OneKeyLocalError('private account snapshot');
        });
      await expect(write(version)).rejects.toThrow(
        'Unable to persist Perps cache update',
      );
      const replacement = await read(entity);
      expect(replacement).toMatchObject(
        kind === 'display'
          ? { spotBalances: { data: { spotTotalUsd: String(version) } } }
          : { fetchedAt: version },
      );
      expect(stores.account.get(key)?.data).toEqual({ k: address, v: stale });
      expect(diagnostics.mock.calls).toEqual([
        [{ stage: 'splitRemovalRejected', errorName: 'CommitRejected' }],
        [{ stage: 'splitWriteRejected', errorName: 'CommitRejected' }],
      ]);
      await expect(read(createEntity(storage))).resolves.toBeUndefined();
      await flushMicrotasks();
      expect(storedCore(storage)).toEqual({
        perpSplitFallback: {
          complete: false,
          removals: [{ store: 'account', key }],
        },
      });

      backendWrite.mockRestore();
      remove.mockRestore();
      await entity.setPerpData((prev) => prev ?? {});
      expect(storedCore(storage)).toEqual({});
      await expect(read(createEntity(storage))).resolves.toEqual(replacement);
    },
  );

  it('moves a pre-split record out of SimpleDB without losing a field', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          hyperliquidTermsAccepted: true,
          tradingUniverses: [[{ name: 'BTC' }]],
          l2BookSnapshotCache: { 'BTC::': { updatedAt: 1 } },
        },
      }),
    );
    const entity = createEntity(storage);

    const data = await entity.getPerpData();
    await flushMicrotasks();

    expect(data.hyperliquidTermsAccepted).toBe(true);
    expect(data.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });

    // A fresh runtime reads the same composed data back.
    const restarted = createEntity(storage);
    const reread = await restarted.getPerpData();
    expect(reread.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(reread.l2BookSnapshotCache).toEqual({ 'BTC::': { updatedAt: 1 } });
  });

  it('keeps the legacy copy in SimpleDB while the split copy is not durable', async () => {
    mockFlushPerpSplitStores.mockResolvedValue(false);
    const diagnostics = jest.spyOn(
      defaultLogger.perp.common,
      'perpSplitStorageFailed',
    );
    const legacy = {
      hyperliquidTermsAccepted: true,
      tradingUniverses: [[{ name: 'BTC' }]],
    };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: legacy }),
    );
    const entity = createEntity(storage);

    await entity.getPerpData();
    await flushMicrotasks();

    expect(storedCore(storage)).toEqual(legacy);
    expect(mockFlushPerpSplitStores).toHaveBeenCalled();
    expect(diagnostics.mock.calls).toEqual([
      [{ stage: 'splitFlushFailed', errorName: 'FlushFailed' }],
    ]);
  });

  it('writes the refreshed universe, margin tables and timestamp into the fallback when the flush times out', async () => {
    const initial = {
      tradingUniverses: [[{ name: 'OLD' }]],
      marginTablesMapList: [{ old: { id: 1 } }],
      tradingUniversesUpdatedAt: 1,
    };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const entity = createEntity(storage);
    mockFlushPerpSplitStores.mockResolvedValue(false);
    const marginTables = { new: { id: 2 } } as never;
    await entity.setTradingUniverse({
      universes: [[{ name: 'NEW' } as never]],
      marginTablesMapList: [marginTables],
    });
    const latest = await entity.getTradingUniverse();
    expect(latest).toEqual({
      universesByDex: [[{ name: 'NEW' }]],
      marginTablesMapByDex: [marginTables],
      updatedAt: expect.any(Number),
    });
    expect(storedCore(storage)).toMatchObject({
      tradingUniverses: latest.universesByDex,
      marginTablesMapList: latest.marginTablesMapByDex,
      tradingUniversesUpdatedAt: latest.updatedAt,
    });
    // A restart after write-behind succeeds still sees the latest fallback.
    mockFlushPerpSplitStores.mockResolvedValue(true);
    const restarted = createEntity(storage);
    await expect(restarted.getTradingUniverse()).resolves.toEqual(latest);
    await flushMicrotasks();
    expect(storedCore(storage)).toEqual({});
    await expect(createEntity(storage).getTradingUniverse()).resolves.toEqual(
      latest,
    );
  });

  it('retries shrinking the legacy record after its write fails and preserves a later refresh on restart', async () => {
    const initial = { tradingUniverses: [[{ name: 'OLD' }]] };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const entity = createEntity(storage);
    const writeFailure = new Error('SimpleDB write failed');
    storage.setItem.mockRejectedValueOnce(writeFailure);
    const diagnostics = jest.spyOn(
      defaultLogger.perp.common,
      'perpSplitStorageFailed',
    );

    await expect(entity.setPerpData((prev) => prev ?? {})).rejects.toBe(
      writeFailure,
    );
    expect(storedCore(storage)).toEqual(initial);
    expect(mockStores!.meta.get('universe')?.data).toEqual(initial);
    expect(diagnostics.mock.calls).toEqual([
      [{ stage: 'coreWriteFailed', errorName: 'WriteFailed' }],
    ]);

    const universe = {
      name: 'NEW',
      assetId: 0,
      szDecimals: 2,
      maxLeverage: 10,
      marginTableId: 1,
    };
    await entity.setTradingUniverse({
      universes: [[universe]],
      marginTablesMapList: [],
    });
    expect(storedCore(storage)).toEqual({});
    const restarted = createEntity(storage);
    expect((await restarted.getTradingUniverse()).universesByDex).toEqual([
      [universe],
    ]);
  });

  it('repairs a native manifest that failed after its payload was written', async () => {
    const initial = { tradingUniverses: [[{ name: 'BTC' }]] };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const { stores, records } = createFakePerpSplitStores();
    mockStores = stores;
    const set = records.meta.set.bind(records.meta);
    const markerWrite = jest
      .spyOn(records.meta, 'set')
      .mockImplementation((key, value) => {
        if (key === 'manifest') {
          throw new OneKeyLocalError('MMKV manifest write failed');
        }
        return set(key, value);
      });
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(stores.meta.get('universe')?.data).toEqual(initial);
    expect(stores.meta.keys()).toEqual([]);
    expect(storedCore(storage)).toMatchObject(initial);
    markerWrite.mockRestore();

    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(stores.meta.keys()).toEqual(['universe']);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(
      (await createEntity(storage).getPerpData()).tradingUniverses,
    ).toEqual(initial.tradingUniverses);
  });

  it('treats missing manifest entries after a reported success as unconfirmed', async () => {
    const legacy = { tradingUniverses: [[{ name: 'BTC' }]] };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: legacy }),
    );
    const diagnostics = jest.spyOn(
      defaultLogger.perp.common,
      'perpSplitStorageFailed',
    );
    jest.spyOn(mockStores!.meta, 'trySetMany').mockReturnValue(true);
    await createEntity(storage).setPerpData((prev) => prev ?? {});
    expect(storedCore(storage)).toEqual(legacy);
    expect(mockFlushPerpSplitStores).not.toHaveBeenCalled();
    expect(diagnostics.mock.calls).toEqual([
      [{ stage: 'splitManifestUnconfirmed', errorName: 'MissingRecord' }],
    ]);
  });

  it('retains a complete fallback across a partial commit and retries the rejected namespace', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          tradingUniverses: [[{ name: 'BTC' }]],
          activeAssetCtxSnapshotCache: {
            ETH: { updatedAt: 1, data: { coin: 'ETH' } },
          },
        },
      }),
    );
    const stores = mockStores!;
    const marketCommit = jest
      .spyOn(stores.market, 'trySetMany')
      .mockReturnValue(false);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(mockFlushPerpSplitStores).not.toHaveBeenCalled();
    expect(stores.meta.keys()).toContain('universe');
    expect(stores.market.keys()).toEqual([]);
    expect(storedCore(storage)).toMatchObject({
      hyperliquidTermsAccepted: true,
      tradingUniverses: [[{ name: 'BTC' }]],
      activeAssetCtxSnapshotCache: { ETH: { data: { coin: 'ETH' } } },
    });
    marketCommit.mockRestore();
    const restarted = createEntity(storage);
    expect(
      (await restarted.getPerpData()).activeAssetCtxSnapshotCache?.ETH.data
        .coin,
    ).toBe('ETH');
    await flushMicrotasks();
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(stores.market.keys()).toContain('ctx/ETH');
  });

  it('keeps a deleted split field absent even when the stale record survives a rejected removal', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          tradingUniverses: [[{ name: 'OLD' }]],
          tradingUniversesUpdatedAt: 1,
        },
      }),
    );
    const stores = mockStores!;
    stores.meta.trySetMany([
      [
        'universe',
        {
          tradingUniverses: [[{ name: 'STALE' }]],
        },
      ],
    ]);
    const remove = jest.spyOn(stores.meta, 'tryRemove').mockReturnValue(false);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      tradingUniverses: undefined,
      tradingUniversesUpdatedAt: undefined,
    }));
    expect(stores.meta.keys()).toContain('universe');
    expect(storedCore(storage)).not.toHaveProperty('tradingUniverses');
    const restarted = createEntity(storage);
    expect((await restarted.getPerpData()).tradingUniverses).toBeUndefined();
    await flushMicrotasks();
    remove.mockRestore();
    await restarted.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(stores.meta.keys()).toEqual([]);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('retries a failed removal even when the stale payload is missing from the manifest', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: { tradingUniverses: [[{ name: 'BTC' }]] },
      }),
    );
    const { stores, records } = createFakePerpSplitStores();
    mockStores = stores;
    const key = 'display/0xabc';
    stores.account.setMany([[key, { k: '0xabc', v: { updatedAt: 1 } }]]);
    records.account.delete('manifest');
    const remove = jest
      .spyOn(stores.account, 'tryRemove')
      .mockReturnValue(false);
    await expect(
      createEntity(storage).clearPerpsAccountDisplayCache('0xabc'),
    ).rejects.toThrow('Unable to confirm Perps cache removal');
    expect(remove).toHaveBeenCalledWith(key);
    expect(stores.account.get(key)).toBeDefined();
    expect(storedCore(storage)).toHaveProperty('tradingUniverses');
    remove.mockRestore();

    const restarted = createEntity(storage);
    await restarted.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(stores.account.get(key)).toBeUndefined();
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('keeps core data when a namespace refuses to clear even if the flush acknowledges the queue', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    const store = mockStores!.account;
    const clear = jest.spyOn(store, 'tryClear').mockReturnValueOnce(false);
    await expect(entity.clearRawData()).rejects.toThrow(
      'Unable to confirm Perps cache removal',
    );
    expect(mockFlushPerpSplitStores).toHaveBeenCalledTimes(1);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect((await entity.getPerpData()).hyperliquidTermsAccepted).toBe(true);
    await expect(entity.clearRawData()).resolves.toBeUndefined();
    expect(clear).toHaveBeenCalledTimes(2);
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
  });

  it('rereads across a clear before combining or migrating old snapshots', async () => {
    const legacy = JSON.stringify({
      updatedAt: 1,
      data: {
        tradingUniverses: [[{ name: 'OLD' }]],
        hyperliquidTermsAccepted: true,
      },
    });
    const storage = createMemoryStorage(legacy);
    const entity = createEntity(storage);
    let releaseRead!: () => void;
    let releaseFlush!: () => void;
    let readStarted!: () => void;
    let flushStarted!: () => void;
    const reading = new Promise<void>((resolve) => {
      readStarted = resolve;
    });
    const flushing = new Promise<void>((resolve) => {
      flushStarted = resolve;
    });
    storage.getItem.mockImplementationOnce(async () => {
      readStarted();
      await new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      return legacy;
    });
    mockFlushPerpSplitStores.mockImplementationOnce(async () => {
      flushStarted();
      await new Promise<void>((resolve) => {
        releaseFlush = resolve;
      });
      return true;
    });
    const preClearRead = entity.getPerpData();
    await reading;
    const clearing = entity.clearRawData();
    await flushing;
    releaseRead();
    const duringClear = entity.getPerpData();
    const accountUpdate = entity.setUserAbstractionMode(
      '0xabc',
      'portfolioMargin',
    );
    const setting = entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: false,
    }));
    await flushMicrotasks();
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).not.toHaveBeenCalled();
    releaseFlush();
    await clearing;
    const results = await Promise.all([
      preClearRead,
      duringClear,
      accountUpdate,
      setting,
    ]);
    expect(results[0]?.tradingUniverses).toBeUndefined();
    expect(results[1]?.tradingUniverses).toBeUndefined();
    expect(storedCore(storage)).toMatchObject({
      hyperliquidTermsAccepted: false,
      abstractionModeUsers: { '0xabc': 'portfolioMargin' },
    });
    expect(mockStores!.meta.keys()).toEqual([]);
  });

  it('orders the unchanged-mode check after a pending write to the same user', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');

    // An update and a confirmation of the stored mode race: both used to see
    // the stored mode before either write, so the confirmation was dropped.
    await Promise.all([
      entity.setUserAbstractionMode('0xabc', 'portfolioMargin'),
      entity.setUserAbstractionMode('0xabc', 'unifiedAccount'),
    ]);

    await expect(entity.getUserAbstractionMode('0xabc')).resolves.toBe(
      'unifiedAccount',
    );
  });

  it('orders the unchanged display-section check after a pending write', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    const accountAddress = '0xabc';
    const buildSummary = (accountValue: string) =>
      ({
        accountAddress,
        accountValue,
      }) as unknown as Parameters<
        typeof entity.setPerpsAccountDisplaySummary
      >[0]['data'];
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: buildSummary('1'),
    });

    await Promise.all([
      entity.setPerpsAccountDisplaySummary({
        accountAddress,
        data: buildSummary('2'),
      }),
      entity.setPerpsAccountDisplaySummary({
        accountAddress,
        data: buildSummary('1'),
      }),
    ]);

    const entry = await entity.getPerpsAccountDisplayCache(accountAddress);
    expect(entry?.summary?.data).toMatchObject({ accountValue: '1' });
  });

  it('ends an unchanged account push without a split commit while a migration is pending', async () => {
    const accountAddress = '0xabc';
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          // A legacy split field keeps the record in migration.
          tradingUniverses: [[{ name: 'OLD' }]],
          abstractionModeUsers: { [accountAddress]: 'unifiedAccount' },
          perpsAccountDisplayCacheByAddress: {
            [accountAddress]: {
              accountAddress,
              updatedAt: Date.now(),
              summary: {
                updatedAt: Date.now(),
                data: { accountAddress, accountValue: '1' },
              },
            },
          },
        },
      }),
    );
    const entity = createEntity(storage);
    // IndexedDB never confirms, so any split commit would try to flush.
    mockFlushPerpSplitStores.mockResolvedValue(false);

    await entity.setUserAbstractionMode(accountAddress, 'unifiedAccount');
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: { accountAddress, accountValue: '1' } as unknown as Parameters<
        typeof entity.setPerpsAccountDisplaySummary
      >[0]['data'],
    });

    expect(mockFlushPerpSplitStores).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('skips the write for an unchanged abstraction mode', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');
    const writes = storage.setItem.mock.calls.length;

    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');

    expect(storage.setItem).toHaveBeenCalledTimes(writes);
  });

  it('keeps the account display cache across a cold restart on day 31', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    const accountAddress = '0xabc';
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: { accountAddress, accountValue: '12' } as unknown as Parameters<
        typeof entity.setPerpsAccountDisplaySummary
      >[0]['data'],
    });
    const writtenAt = Date.now();
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(
        writtenAt + 30 * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000,
      );

    const restarted = createEntity(storage);
    const entry = await restarted.getPerpsAccountDisplayCache(accountAddress);

    expect(entry?.summary?.data).toMatchObject({ accountValue: '12' });
  });

  it('writes a market snapshot without touching the SimpleDB record', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    const coreWrites = storage.setItem.mock.calls.length;

    await entity.setActiveAssetCtxSnapshotCache({
      coin: 'BTC',
      ctx: {},
    } as never);

    expect(storage.setItem.mock.calls.length).toBe(coreWrites);
    const entry = await entity.getActiveAssetCtxSnapshotCache({
      coin: 'BTC',
      maxAgeMs: 60_000,
    });
    expect(entry?.data.coin).toBe('BTC');
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('clears both halves together', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });

    mockFlushPerpSplitStores.mockClear();

    await entity.clearRawData();

    expect(mockFlushPerpSplitStores).toHaveBeenCalledTimes(1);
    const data = await createEntity(storage).getPerpData();
    expect(data.tradingUniverses).toBeUndefined();
  });

  it('does not let a setter already inside the mutex write snapshots back after a clear', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    // Hold the setter inside the entity mutex, on its record read.
    let releaseRead: () => void = () => undefined;
    let readStarted: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      readStarted = resolve;
    });
    storage.getItem.mockImplementationOnce(async () => {
      readStarted();
      await new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      return null;
    });

    const setting = entity.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });
    await reading;
    const clearing = entity.clearRawData();
    releaseRead();
    await Promise.all([setting, clearing]);

    const data = await createEntity(storage).getPerpData();
    expect(data.tradingUniverses).toBeUndefined();
  });

  it('loads a cold legacy record and split baseline once per commit, including a retry', async () => {
    const stores = mockStores;
    stores.market.setMany([['ctx/BTC', { k: 'BTC', v: { updatedAt: 1 } }]]);
    const read = jest.spyOn(stores.market, 'get');
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: { tradingUniverses: [[{ name: 'BTC' }]] },
      }),
    );
    const write = jest
      .spyOn(stores.meta, 'trySetMany')
      .mockReturnValueOnce(false);
    const entity = createEntity(storage);

    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(read.mock.calls).toEqual([['ctx/BTC'], ['alldexs']]);
    expect(storedCore(storage).tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    await entity.setPerpData((prev) => prev ?? {});
    expect(read.mock.calls).toEqual([
      ['ctx/BTC'],
      ['alldexs'],
      ['ctx/BTC'],
      ['alldexs'],
    ]);
    expect(write).toHaveBeenCalledTimes(2);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(
      (await createEntity(storage).getPerpData()).tradingUniverses,
    ).toEqual([[{ name: 'BTC' }]]);
  });
});
