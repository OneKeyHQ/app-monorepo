/**
 * Web, desktop and extension back the Perps split with the shared UI
 * snapshot database. What has to hold is that a later session (a reload, or a
 * restarted extension service worker) reads back what this one wrote, even
 * though the in-memory map starts empty.
 */
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

import { PERPS_SNAPSHOT_CACHE_MAX_ENTRIES } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IndexedDBPromised as IIndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { __resetWebUiSnapshotStoreForTests } from '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import type { IHyperliquidPortfolioSnapshot } from '@onekeyhq/shared/types/hyperliquid/portfolio';

import type {
  SimpleDbEntityPerp as ISimpleDbEntityPerp,
  ISimpleDbPerpData,
} from '../SimpleDbEntityPerp';

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;
type IWebStore =
  typeof import('@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore');

const webStorePath =
  '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore';
const marketPrefix = 'perps-market-snapshot:';
const accountPrefix = 'perps-account-snapshot:';
const serverConfigKey = 'perps-meta:d:server-config';
const displayKey = `${accountPrefix}d:display/0xabc`;
const solUniverse = {
  name: 'SOL',
  assetId: 0,
  szDecimals: 2,
  maxLeverage: 10,
  marginTableId: 1,
};

function activeAssetCtx(coin: string, markPx = '1') {
  return {
    coin,
    ctx: {
      dayBaseVlm: '0',
      dayNtlVlm: '0',
      funding: '0',
      impactPxs: null,
      markPx,
      midPx: null,
      openInterest: '0',
      oraclePx: '1',
      premium: null,
      prevDayPx: '1',
    },
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Each "session" gets fresh module state (stores, prepare promise, the store
// module's write queue), as a page reload or a new service worker would. The
// in-memory map lives on globalThis, so the test clears it between sessions.
function createSession(
  storage: IMemoryStorage,
  wrapStore?: (store: IWebStore) => IWebStore,
) {
  let entity!: ISimpleDbEntityPerp;
  let store!: IWebStore;
  if (wrapStore) {
    jest.doMock(webStorePath, () =>
      wrapStore(jest.requireActual<IWebStore>(webStorePath)),
    );
  }
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SimpleDbEntityPerp } = require('../SimpleDbEntityPerp') as {
      SimpleDbEntityPerp: new () => ISimpleDbEntityPerp;
    };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    store = require(webStorePath) as IWebStore;
    entity = new SimpleDbEntityPerp();
  });
  jest.dontMock(webStorePath);
  Reflect.set(entity, 'appStorage', storage);
  return {
    entity,
    flush: store.flushUiSnapshotStoreNow,
    readDisk: () =>
      jest
        .requireActual<IWebStore>(webStorePath)
        .readWebUiSnapshotEntriesFromIdb(),
    resetDisk: store.resetWebUiSnapshotStore,
    resetRuntime: store.__resetWebUiSnapshotStoreForTests,
  };
}

function storedCore(storage: IMemoryStorage) {
  const raw = storage.value as string | null;
  return raw ? (JSON.parse(raw) as { data: Record<string, unknown> }).data : {};
}

describe('Perps split storage on web/desktop/extension', () => {
  beforeEach(() => {
    __resetWebUiSnapshotStoreForTests();
    globalThis.indexedDB = new IDBFactory();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reads back what an earlier session wrote', async () => {
    const storage = createMemoryStorage(null);
    const { entity: first, flush } = createSession(storage);
    await first.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    await first.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });
    await first.setActiveAssetCtxSnapshotCache({
      coin: '@107',
      ctx: {},
    } as never);
    expect(await flush()).toBe(true);

    // The universe never entered the SimpleDB record.
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });

    // A new session: the in-memory map is gone, IndexedDB is not.
    __resetWebUiSnapshotStoreForTests();
    const { entity: second } = createSession(storage);
    const data = await second.getPerpData();

    expect(data.hyperliquidTermsAccepted).toBe(true);
    expect(data.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(
      (
        await second.getActiveAssetCtxSnapshotCache({
          coin: '@107',
          maxAgeMs: 60_000,
        })
      )?.data.coin,
    ).toBe('@107');
  });

  async function seed(storage: IMemoryStorage) {
    const session = createSession(storage);
    await session.entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    await session.entity.setPerpData((prev) => ({
      ...prev,
      activeAssetCtxSnapshotCache: {
        BTC: { updatedAt: 1, data: { coin: 'BTC' } as never },
        ETH: { updatedAt: 1, data: { coin: 'ETH' } as never },
      },
      perpsAccountDisplayCacheByAddress: {
        '0xabc': { accountAddress: '0xabc', updatedAt: 1 },
        '0xdef': { accountAddress: '0xdef', updatedAt: 1 },
      },
    }));
    expect(await session.flush()).toBe(true);
    session.resetRuntime();
  }

  async function startLateHydration(storage: IMemoryStorage) {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const release = deferred();
    const captured = deferred();
    const session = createSession(storage, (store) => ({
      ...store,
      async readWebUiSnapshotEntriesFromIdb(options) {
        const entries = await store.readWebUiSnapshotEntriesFromIdb(options);
        captured.resolve();
        await release.promise;
        return entries;
      },
    }));
    const early = session.entity.getPerpData();
    await captured.promise;
    await jest.advanceTimersByTimeAsync(3000);
    expect((await early).activeAssetCtxSnapshotCache).toBeUndefined();
    return {
      ...session,
      async finishHydration() {
        release.resolve();
        await jest.advanceTimersByTimeAsync(0);
      },
    };
  }

  const accountAddress = '0xabc';
  const summary = {
    accountAddress,
    accountValue: '1',
    totalMarginUsed: undefined,
    crossAccountValue: undefined,
    crossMaintenanceMarginUsed: undefined,
    isolatedMarginUsed: undefined,
    totalNtlPos: undefined,
    totalRawUsd: undefined,
    withdrawable: undefined,
    totalUnrealizedPnl: undefined,
  };
  const spot = { accountAddress, balances: [], spotTotalUsd: '2' };

  function portfolio(fetchedAt: number): IHyperliquidPortfolioSnapshot {
    return {
      address: accountAddress,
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
    };
  }

  async function seedAccount(storage: IMemoryStorage) {
    const { entity, flush, resetRuntime } = createSession(storage);
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: summary,
    });
    await entity.setPerpsAccountDisplaySpotBalances({
      accountAddress,
      data: spot,
    });
    expect(await flush()).toBe(true);
    const original = await entity.getPerpsAccountDisplayCache(accountAddress);
    expect(original).toBeDefined();
    resetRuntime();
    return original;
  }

  it.each([
    { section: 'spotBalances', restartEarly: false },
    { section: 'summary', restartEarly: false },
    { section: 'spotBalances', restartEarly: true },
    { section: 'summary', restartEarly: true },
  ] as const)(
    'merges a $section update with the other account section (early restart: $restartEarly)',
    async ({ section, restartEarly }) => {
      const storage = createMemoryStorage(null);
      const original = await seedAccount(storage);
      const session = await startLateHydration(storage);
      const updatedAt = Date.now();
      const newSummary = { ...summary, accountValue: '3' };
      const newSpot = { ...spot, spotTotalUsd: '4' };
      const expected = {
        ...original,
        accountAddress,
        updatedAt,
        [section]: {
          updatedAt,
          data: section === 'summary' ? newSummary : newSpot,
        },
      };
      if (section === 'summary') {
        await session.entity.setPerpsAccountDisplaySummary({
          accountAddress,
          data: newSummary,
        });
      } else {
        await session.entity.setPerpsAccountDisplaySpotBalances({
          accountAddress,
          data: newSpot,
        });
      }
      expect(await session.flush()).toBe(true);
      if (restartEarly) session.resetRuntime();
      await session.finishHydration();
      const hydrated = restartEarly ? createSession(storage) : session;
      expect(
        await hydrated.entity.getPerpsAccountDisplayCache(accountAddress),
      ).toEqual(expected);
      await hydrated.entity.setPerpData((prev) => ({
        ...prev,
        hyperliquidTermsAccepted: true,
      }));
      expect(await hydrated.flush()).toBe(true);
      const record = (await hydrated.readDisk()).get(displayKey);
      expect(record && JSON.parse(record)).toEqual({
        d: { k: accountAddress, v: expected },
        t: expect.any(Number),
      });
      expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
      hydrated.resetRuntime();
      const restarted = createSession(storage);
      expect(
        await restarted.entity.getPerpsAccountDisplayCache(accountAddress),
      ).toEqual(expected);
      restarted.resetRuntime();
    },
  );

  it.each(['summary', 'spotBalances'] as const)(
    'retries the same %s update after its SimpleDB fallback write fails',
    async (section) => {
      const storage = createMemoryStorage(null);
      const original = await seedAccount(storage);
      const session = await startLateHydration(storage);
      const nextSummary = { ...summary, accountValue: '3' };
      const nextSpot = { ...spot, spotTotalUsd: '4' };
      const update = () =>
        section === 'summary'
          ? session.entity.setPerpsAccountDisplaySummary({
              accountAddress,
              data: nextSummary,
            })
          : session.entity.setPerpsAccountDisplaySpotBalances({
              accountAddress,
              data: nextSpot,
            });
      const failure = new Error('SimpleDB fallback write failed');
      storage.setItem.mockClear().mockRejectedValueOnce(failure);

      await expect(update()).rejects.toBe(failure);
      await expect(update()).resolves.toBeUndefined();
      expect(storage.setItem).toHaveBeenCalledTimes(2);

      await session.finishHydration();
      await session.entity.setPerpData((prev) => prev ?? {});
      const expected = {
        ...original,
        updatedAt: Date.now(),
        [section]: {
          updatedAt: Date.now(),
          data: section === 'summary' ? nextSummary : nextSpot,
        },
      };
      expect(
        await session.entity.getPerpsAccountDisplayCache(accountAddress),
      ).toEqual(expected);
      expect(await session.flush()).toBe(true);
      session.resetRuntime();

      const restarted = createSession(storage);
      expect(
        await restarted.entity.getPerpsAccountDisplayCache(accountAddress),
      ).toEqual(expected);
      restarted.resetRuntime();
    },
  );

  it.each(['section', 'account', 'prefix'] as const)(
    'honors deletion by %s when an account section is written during hydration',
    async (kind) => {
      const storage = createMemoryStorage(null);
      await seedAccount(storage);
      const session = await startLateHydration(storage);
      if (kind === 'section') {
        await session.entity.setPerpsAccountDisplaySummary({
          accountAddress,
          data: { ...summary, accountValue: '3' },
        });
        await session.entity.setPerpData((prev) => {
          const accounts = prev?.perpsAccountDisplayCacheByAddress;
          const entry = accounts?.[accountAddress];
          if (!entry)
            throw new OneKeyLocalError('Expected a local account entry');
          return {
            ...prev,
            perpsAccountDisplayCacheByAddress: {
              ...accounts,
              [accountAddress]: { ...entry, summary: undefined },
            },
          };
        });
      } else {
        await session.entity.clearPerpsAccountDisplayCache(
          kind === 'account' ? accountAddress : undefined,
        );
      }
      const newSpot = { ...spot, spotTotalUsd: '4' };
      await session.entity.setPerpsAccountDisplaySpotBalances({
        accountAddress,
        data: newSpot,
      });
      session.resetRuntime();
      await session.finishHydration();
      const hydrated = createSession(storage);
      const entry =
        await hydrated.entity.getPerpsAccountDisplayCache(accountAddress);
      expect(entry?.summary).toBeUndefined();
      expect(entry?.spotBalances?.data).toEqual(newSpot);
      await hydrated.entity.setPerpData((prev) => ({
        ...prev,
        hyperliquidTermsAccepted: true,
      }));
      expect(await hydrated.flush()).toBe(true);
      const record = (await hydrated.readDisk()).get(displayKey);
      expect(record && JSON.parse(record)).toEqual({
        d: { k: accountAddress, v: entry },
        t: expect.any(Number),
      });
      hydrated.resetRuntime();
      const restarted = createSession(storage);
      expect(
        await restarted.entity.getPerpsAccountDisplayCache(accountAddress),
      ).toEqual(entry);
      restarted.resetRuntime();
    },
  );

  it('keeps omitted server config fields and applies explicit field deletions', async () => {
    const storage = createMemoryStorage(null);
    const earlier = createSession(storage);
    await earlier.entity.setPerpData(() => ({
      tokenSelectorTabs: [],
      hyperliquidErrorLocales: [],
      perpsAssetMetaMap: { BTC: { assetId: 'bitcoin' } },
    }));
    expect(await earlier.flush()).toBe(true);
    earlier.resetRuntime();

    const session = await startLateHydration(storage);
    await session.entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidErrorLocales: [],
      tokenSelectorTabs: prev?.tokenSelectorTabs,
    }));
    await session.entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidErrorLocales: undefined,
      perpsAssetMetaMap: { ETH: { assetId: 'ethereum' } },
    }));
    await session.finishHydration();
    const expected = {
      tokenSelectorTabs: [],
      perpsAssetMetaMap: { ETH: { assetId: 'ethereum' } },
    };
    const data = await session.entity.getPerpData();
    expect(data).toMatchObject(expected);
    expect(data.hyperliquidErrorLocales).toBeUndefined();
    await session.entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(await session.flush()).toBe(true);
    const record = (await session.readDisk()).get(serverConfigKey);
    expect(record && JSON.parse(record)).toEqual({
      d: expected,
      t: expect.any(Number),
    });
    session.resetRuntime();

    const restarted = createSession(storage);
    const reloaded = await restarted.entity.getPerpData();
    expect(reloaded).toMatchObject(expected);
    expect(reloaded.hyperliquidErrorLocales).toBeUndefined();
    restarted.resetRuntime();
  });

  it.each([false, true])(
    'hydrates the entity after the deadline with a local write = %s',
    async (update) => {
      const storage = createMemoryStorage(null);
      await seed(storage);
      const session = await startLateHydration(storage);
      if (update) {
        await session.entity.setActiveAssetCtxSnapshotCache({
          coin: 'BTC',
        } as never);
        await session.entity.setActiveAssetCtxSnapshotCache({
          coin: 'SOL',
        } as never);
        await session.entity.setTradingUniverse({
          universes: [[solUniverse]],
          marginTablesMapList: [],
        });
        expect(await session.flush()).toBe(false);
        // Neither an in-session flush nor worker exit may publish a partial manifest.
        expect(
          JSON.parse(
            (await session.readDisk()).get(`${marketPrefix}manifest`) ?? '{}',
          ).e,
        ).toEqual(
          expect.objectContaining({
            'ctx/BTC': expect.any(Number),
            'ctx/ETH': expect.any(Number),
          }),
        );
      }
      await session.finishHydration();
      const cache = (await session.entity.getPerpData())
        .activeAssetCtxSnapshotCache;
      expect(cache?.ETH.data.coin).toBe('ETH');
      expect(cache?.BTC.updatedAt).toBe(update ? Date.now() : 1);
      expect(cache?.SOL?.data.coin).toBe(update ? 'SOL' : undefined);
      expect(await session.flush()).toBe(true);
      const disk = await session.readDisk();
      expect(disk.has(`${marketPrefix}d:ctx/ETH`)).toBe(true);
      expect(JSON.parse(disk.get(`${marketPrefix}manifest`) ?? '{}').e).toEqual(
        expect.objectContaining({ 'ctx/ETH': expect.any(Number) }),
      );
      session.resetRuntime();
      const restarted = createSession(storage);
      expect(
        (await restarted.entity.getPerpData()).activeAssetCtxSnapshotCache,
      ).toEqual(cache);
      if (update) {
        expect(
          (await restarted.entity.getTradingUniverse()).universesByDex,
        ).toEqual([[solUniverse]]);
      }
      restarted.resetRuntime();
    },
  );

  it('reports deferred market and universe writes as unflushed before a restart', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = await startLateHydration(storage);
    await session.entity.setActiveAssetCtxSnapshotCache(
      activeAssetCtx('BTC', '2'),
    );
    await session.entity.setTradingUniverse({
      universes: [[solUniverse]],
      marginTablesMapList: [],
    });
    expect((await session.entity.getTradingUniverse()).universesByDex).toEqual([
      [solUniverse],
    ]);
    expect(await session.flush()).toBe(false);

    session.resetRuntime();
    await session.finishHydration();
    const restarted = createSession(storage);
    const data = await restarted.entity.getPerpData();
    expect(data.activeAssetCtxSnapshotCache?.BTC.updatedAt).toBe(1);
    expect(data.activeAssetCtxSnapshotCache?.ETH.data.coin).toBe('ETH');
    expect(data.tradingUniverses).toBeUndefined();
    expect(await restarted.flush()).toBe(true);
    restarted.resetRuntime();
  });

  describe.each(['snapshot queue', 'SimpleDB fallback'] as const)(
    'portfolio reconciliation through the %s',
    (path) => {
      it.each([
        { scenario: 'older', offset: -100, keepDisk: true },
        { scenario: 'equal', offset: 0, keepDisk: true },
        { scenario: 'newer', offset: 100 },
        { scenario: 'invalid disk', offset: -100 },
        { scenario: 'delete then write', offset: -100 },
        { scenario: 'delete prefix then write', offset: -100 },
      ])(
        'reconciles a same-key update through restart after $scenario',
        async ({ scenario, offset, keepDisk }) => {
          const storage = createMemoryStorage(null);
          const earlier = createSession(storage);
          const fetchedAt = Date.now();
          const disk = portfolio(fetchedAt);
          if (scenario === 'invalid disk') disk.hasOutcomeBalances = undefined;
          await earlier.entity.setHyperliquidPortfolioSnapshot(disk);
          expect(await earlier.flush()).toBe(true);
          earlier.resetRuntime();

          const session = await startLateHydration(storage);
          if (scenario === 'delete then write') {
            await session.entity.clearHyperliquidPortfolioSnapshot(
              accountAddress,
            );
          } else if (scenario === 'delete prefix then write') {
            await session.entity.clearHyperliquidPortfolioSnapshot();
          }
          const local = {
            ...portfolio(fetchedAt + offset),
            source: 'ws' as const,
          };
          if (path === 'SimpleDB fallback') {
            // Reject the account batch so its changes must merge from SimpleDB.
            await session.entity.setPerpData((prev) => ({
              ...prev,
              hyperliquidPortfolioSnapshotByAddress: {
                [accountAddress]: local,
                '0xdef': {
                  ...local,
                  address: '0xdef',
                  netWorthUsd: '1'.repeat(2 * 1024 * 1024),
                },
              },
            }));
            expect(storedCore(storage)).toHaveProperty('perpSplitFallback');
          } else {
            await session.entity.setHyperliquidPortfolioSnapshot(local);
          }
          expect(
            await session.entity.getHyperliquidPortfolioSnapshot(
              accountAddress,
            ),
          ).toEqual(local);
          await session.finishHydration();

          const expected = keepDisk ? disk : local;
          expect(
            await session.entity.getHyperliquidPortfolioSnapshot(
              accountAddress,
            ),
          ).toEqual(expected);
          if (path === 'SimpleDB fallback') {
            await session.entity.clearHyperliquidPortfolioSnapshot('0xdef');
          }
          expect(await session.flush()).toBe(true);
          session.resetRuntime();

          const restarted = createSession(storage);
          expect(
            await restarted.entity.getHyperliquidPortfolioSnapshot(
              accountAddress,
            ),
          ).toEqual(expected);
          restarted.resetRuntime();
        },
      );
    },
  );

  it.each(['0xabc', undefined])(
    'removes late account records selected by %s',
    async (address) => {
      const storage = createMemoryStorage(null);
      await seed(storage);
      const session = await startLateHydration(storage);
      await session.entity.clearPerpsAccountDisplayCache(address);
      await session.finishHydration();
      expect(
        await session.entity.getPerpsAccountDisplayCache('0xabc'),
      ).toBeUndefined();
      expect(await session.entity.getPerpsAccountDisplayCache('0xdef')).toEqual(
        address ? { accountAddress: '0xdef', updatedAt: 1 } : undefined,
      );
      expect(await session.flush()).toBe(true);
      const disk = await session.readDisk();
      expect(disk.has(`${accountPrefix}d:display/0xabc`)).toBe(false);
      expect(disk.has(`${accountPrefix}d:display/0xdef`)).toBe(
        Boolean(address),
      );
      session.resetRuntime();
      expect(
        await createSession(storage).entity.getPerpsAccountDisplayCache(
          '0xabc',
        ),
      ).toBeUndefined();
    },
  );

  it.each(['0xabc', undefined])(
    'keeps an account deletion for %s across a restart before hydration completes',
    async (address) => {
      const storage = createMemoryStorage(null);
      await seed(storage);
      const session = await startLateHydration(storage);
      await session.entity.clearPerpsAccountDisplayCache(address);
      expect(
        (await session.readDisk()).has(`${accountPrefix}d:display/0xabc`),
      ).toBe(true);
      session.resetRuntime();
      await session.finishHydration();

      const restarted = createSession(storage);
      expect(
        await restarted.entity.getPerpsAccountDisplayCache('0xabc'),
      ).toBeUndefined();
      expect(
        await restarted.entity.getPerpsAccountDisplayCache('0xdef'),
      ).toEqual(
        address ? { accountAddress: '0xdef', updatedAt: 1 } : undefined,
      );
      await restarted.entity.setPerpData((prev) => ({
        ...prev,
        hyperliquidTermsAccepted: true,
      }));
      expect(await restarted.flush()).toBe(true);
      expect(
        (await restarted.readDisk()).has(`${accountPrefix}d:display/0xabc`),
      ).toBe(false);
      expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
      restarted.resetRuntime();
    },
  );

  it('keeps a newer local entry when its batch is rejected during late hydration', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = await startLateHydration(storage);
    const updatedAt = Date.now();
    await session.entity.setPerpData((prev) => ({
      ...prev,
      activeAssetCtxSnapshotCache: {
        BTC: { updatedAt, data: activeAssetCtx('BTC', '2') },
        SOL: {
          updatedAt,
          data: activeAssetCtx('SOL', '1'.repeat(4 * 1024 * 1024)),
        },
      },
    }));
    expect(
      (await session.entity.getPerpData()).activeAssetCtxSnapshotCache?.BTC
        .updatedAt,
    ).toBe(updatedAt);
    const diskBtc = (await session.readDisk()).get(`${marketPrefix}d:ctx/BTC`);
    expect(diskBtc && JSON.parse(diskBtc)).toMatchObject({
      d: { v: { updatedAt: 1 } },
    });

    await session.finishHydration();
    const cache = (await session.entity.getPerpData())
      .activeAssetCtxSnapshotCache;
    expect(cache?.BTC.updatedAt).toBe(updatedAt);
    expect(cache?.BTC.data.ctx.markPx).toBe('2');
    expect(cache?.ETH.data.coin).toBe('ETH');
    expect(cache?.SOL.data.coin).toBe('SOL');

    // Once the oversized entry is dropped, both valid entries can migrate.
    await session.entity.setPerpData((prev): ISimpleDbPerpData => {
      const remaining = { ...prev?.activeAssetCtxSnapshotCache };
      delete remaining.SOL;
      return { ...prev, activeAssetCtxSnapshotCache: remaining };
    });
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(await session.flush()).toBe(true);
    session.resetRuntime();
    const restarted = createSession(storage);
    const reloaded = (await restarted.entity.getPerpData())
      .activeAssetCtxSnapshotCache;
    expect(reloaded).toEqual({ BTC: cache?.BTC, ETH: cache?.ETH });
    restarted.resetRuntime();
  });

  it.each([false, true])(
    'applies the market-map limit when local and late records combine with a rejected batch = %s',
    async (rejectBatch) => {
      const storage = createMemoryStorage(null);
      const earlier = createSession(storage);
      const records = Object.fromEntries(
        Array.from({ length: PERPS_SNAPSHOT_CACHE_MAX_ENTRIES }, (_, index) => {
          const coin = `coin-${index}`;
          return [coin, { updatedAt: index + 1, data: { coin } as never }];
        }),
      );
      await earlier.entity.setPerpData(() => ({
        activeAssetCtxSnapshotCache: records,
      }));
      expect(await earlier.flush()).toBe(true);
      earlier.resetRuntime();

      const session = await startLateHydration(storage);
      if (rejectBatch) {
        const updatedAt = Date.now();
        await session.entity.setPerpData(() => ({
          activeAssetCtxSnapshotCache: {
            SOL: { updatedAt, data: activeAssetCtx('SOL') },
          },
          l2BookSnapshotCache: {
            'BTC::': {
              updatedAt,
              data: {
                coin: 'BTC',
                time: updatedAt,
                levels: [
                  [{ px: '1'.repeat(4 * 1024 * 1024), sz: '1', n: 1 }],
                  [],
                ],
              },
            },
          },
        }));
      } else {
        await session.entity.setActiveAssetCtxSnapshotCache({
          coin: 'SOL',
        } as never);
      }
      await session.finishHydration();
      const cache =
        (await session.entity.getPerpData()).activeAssetCtxSnapshotCache ?? {};
      expect(Object.keys(cache)).toHaveLength(PERPS_SNAPSHOT_CACHE_MAX_ENTRIES);
      expect(cache['coin-0']).toBeUndefined();
      expect(cache.SOL.data.coin).toBe('SOL');
      if (rejectBatch) {
        await session.entity.setPerpData((prev) => ({
          ...prev,
          l2BookSnapshotCache: undefined,
        }));
      }
      expect(await session.flush()).toBe(true);
      expect(
        (await session.readDisk()).has(`${marketPrefix}d:ctx/coin-0`),
      ).toBe(false);
      session.resetRuntime();
    },
  );

  it('discards an IndexedDB read captured before a namespace clear', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = await startLateHydration(storage);
    await session.entity.setPerpsAccountDisplaySpotBalances({
      accountAddress,
      data: spot,
    });
    expect(
      await session.entity.getPerpsAccountDisplayCache(accountAddress),
    ).toMatchObject({ spotBalances: { data: spot } });
    await session.entity.clearRawData();
    await session.finishHydration();
    expect(
      (await session.entity.getPerpData()).activeAssetCtxSnapshotCache,
    ).toBeUndefined();
    expect(
      await session.entity.getPerpsAccountDisplayCache(accountAddress),
    ).toBeUndefined();
    expect(await session.readDisk()).toHaveProperty('size', 0);
    session.resetRuntime();
    expect(
      await createSession(storage).entity.getPerpsAccountDisplayCache('0xabc'),
    ).toBeUndefined();
  });

  it('invalidates pending Perps hydration across a full snapshot reset', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = await startLateHydration(storage);
    await session.entity.setActiveAssetCtxSnapshotCache({
      coin: 'SOL',
    } as never);
    await session.resetDisk();
    await session.finishHydration();
    expect(
      (await session.entity.getPerpData()).activeAssetCtxSnapshotCache,
    ).toBeUndefined();
    expect(await session.readDisk()).toHaveProperty('size', 0);
    session.resetRuntime();
  });

  it('preserves the disk manifest on a read failure and retries hydration on demand', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const session = createSession(storage, (store) => ({
      ...store,
      readWebUiSnapshotEntriesFromIdb: jest
        .fn(store.readWebUiSnapshotEntriesFromIdb)
        .mockRejectedValueOnce(new Error('Database unavailable')),
    }));
    expect(
      (await session.entity.getPerpData()).activeAssetCtxSnapshotCache,
    ).toBeUndefined();
    await session.entity.setActiveAssetCtxSnapshotCache({
      coin: 'BTC',
    } as never);
    await session.flush();
    expect((await session.readDisk()).has(`${marketPrefix}d:ctx/ETH`)).toBe(
      true,
    );
    await jest.advanceTimersByTimeAsync(3000);
    expect(
      (await session.entity.getPerpData()).activeAssetCtxSnapshotCache?.ETH.data
        .coin,
    ).toBe('ETH');
    expect(await session.flush()).toBe(true);
    session.resetRuntime();
  });

  it.each([
    'hangs',
    'resolves before the retry',
    'resolves after the retry',
    'rejects after the retry',
  ] as const)(
    'shares one replacement read when the timed-out read %s',
    async (firstOutcome) => {
      const storage = createMemoryStorage(null);
      await seed(storage);
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
      const releaseFirst = deferred();
      const releaseRetry = deferred();
      const startedRetry = deferred();
      const read = jest.fn<
        ReturnType<IWebStore['readWebUiSnapshotEntriesFromIdb']>,
        Parameters<IWebStore['readWebUiSnapshotEntriesFromIdb']>
      >();
      const session = createSession(storage, (store) => {
        read
          .mockImplementation(store.readWebUiSnapshotEntriesFromIdb)
          .mockImplementationOnce(async () => {
            await releaseFirst.promise;
            if (firstOutcome === 'rejects after the retry')
              throw new OneKeyLocalError('obsolete request');
            return new Map();
          })
          .mockImplementationOnce(async (options) => {
            startedRetry.resolve();
            await releaseRetry.promise;
            return store.readWebUiSnapshotEntriesFromIdb(options);
          });
        return { ...store, readWebUiSnapshotEntriesFromIdb: read };
      });
      const first = session.entity.getPerpData();
      await jest.advanceTimersByTimeAsync(3000);
      expect((await first).activeAssetCtxSnapshotCache).toBeUndefined();
      await session.entity.setActiveAssetCtxSnapshotCache(
        activeAssetCtx('BTC', '2'),
      );
      await session.entity.clearPerpsAccountDisplayCache('0xabc');
      expect(await session.flush()).toBe(false);

      await jest.advanceTimersByTimeAsync(2999);
      expect(
        (await session.entity.getPerpData()).activeAssetCtxSnapshotCache?.ETH,
      ).toBeUndefined();
      expect(read).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      const waiting = Array.from({ length: 4 }, () =>
        session.entity.getPerpData(),
      );
      await startedRetry.promise;
      if (firstOutcome === 'resolves before the retry') releaseFirst.resolve();
      await jest.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(2);
      expect(await session.flush()).toBe(false);

      releaseRetry.resolve();
      for (const data of await Promise.all(waiting)) {
        expect(data.activeAssetCtxSnapshotCache?.BTC.data.ctx.markPx).toBe('2');
        expect(data.activeAssetCtxSnapshotCache?.ETH.data.coin).toBe('ETH');
        expect(
          data.perpsAccountDisplayCacheByAddress?.['0xabc'],
        ).toBeUndefined();
        expect(data.perpsAccountDisplayCacheByAddress?.['0xdef']).toBeDefined();
      }
      if (firstOutcome.endsWith('after the retry')) {
        releaseFirst.resolve();
        await jest.advanceTimersByTimeAsync(3000);
        const data = await session.entity.getPerpData();
        expect(read).toHaveBeenCalledTimes(2);
        expect(data.activeAssetCtxSnapshotCache?.BTC.data.ctx.markPx).toBe('2');
      }
      await session.entity.setPerpData((prev) => prev ?? {});
      expect(await session.flush()).toBe(true);
      session.resetRuntime();
      const restarted = createSession(storage);
      const data = await restarted.entity.getPerpData();
      expect(data.activeAssetCtxSnapshotCache?.BTC.data.ctx.markPx).toBe('2');
      expect(data.activeAssetCtxSnapshotCache?.ETH.data.coin).toBe('ETH');
      expect(data.perpsAccountDisplayCacheByAddress?.['0xabc']).toBeUndefined();
      expect(data.perpsAccountDisplayCacheByAddress?.['0xdef']).toBeDefined();
      restarted.resetRuntime();
    },
  );

  it('opens a fresh connection after a stalled IndexedDB open', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const open = jest
      .spyOn(IDBFactory.prototype, 'open')
      .mockReturnValueOnce({} as IDBOpenDBRequest);
    const session = createSession(storage);
    const first = session.entity.getPerpData();
    await jest.advanceTimersByTimeAsync(3000);
    expect((await first).activeAssetCtxSnapshotCache).toBeUndefined();
    await session.entity.setActiveAssetCtxSnapshotCache(
      activeAssetCtx('BTC', '3'),
    );
    expect(open).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3000);
    const data = await session.entity.getPerpData();
    expect(open).toHaveBeenCalledTimes(2);
    expect(data.activeAssetCtxSnapshotCache?.BTC.data.ctx.markPx).toBe('3');
    expect(data.activeAssetCtxSnapshotCache?.ETH.data.coin).toBe('ETH');
    expect(await session.flush()).toBe(true);
    session.resetRuntime();
    const restarted = createSession(storage);
    expect(
      (await restarted.entity.getPerpData()).activeAssetCtxSnapshotCache?.BTC
        .data.ctx.markPx,
    ).toBe('3');
    restarted.resetRuntime();
  });

  it('discards the replacement read when the entity is cleared while it is loading', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const captured = deferred();
    const release = deferred();
    const session = createSession(storage, (store) => ({
      ...store,
      readWebUiSnapshotEntriesFromIdb: jest
        .fn(store.readWebUiSnapshotEntriesFromIdb)
        .mockImplementationOnce(() => new Promise(() => undefined))
        .mockImplementationOnce(async (options) => {
          const entries = await store.readWebUiSnapshotEntriesFromIdb(options);
          captured.resolve();
          await release.promise;
          return entries;
        }),
    }));
    const first = session.entity.getPerpData();
    await jest.advanceTimersByTimeAsync(6000);
    await first;
    const retry = session.entity.getPerpData();
    await captured.promise;
    await session.entity.clearRawData();
    release.resolve();
    expect((await retry).activeAssetCtxSnapshotCache).toBeUndefined();
    expect(await session.readDisk()).toHaveProperty('size', 0);
    session.resetRuntime();
  });

  it('rejects a per-account delete that IndexedDB could not flush and retries it on restart', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = createSession(storage);
    const transaction = Reflect.get(
      IDBDatabase.prototype,
      'transaction',
    ) as IDBDatabase['transaction'];
    const abort = jest
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementation(function (
        this: IDBDatabase,
        ...args: Parameters<typeof transaction>
      ) {
        const result = transaction.call(this, ...args);
        if (result.mode === 'readwrite') result.abort();
        return result;
      });
    await expect(
      session.entity.clearPerpsAccountDisplayCache('0xabc'),
    ).rejects.toThrow('Unable to confirm Perps cache removal');
    expect((await session.readDisk()).has(displayKey)).toBe(true);
    expect(storedCore(storage)).toMatchObject({
      perpSplitFallback: {
        complete: false,
        removals: [{ store: 'account', key: 'display/0xabc' }],
      },
    });
    session.resetRuntime();
    abort.mockRestore();

    const restarted = createSession(storage);
    const data = await restarted.entity.getPerpData();
    expect(data.perpsAccountDisplayCacheByAddress?.['0xabc']).toBeUndefined();
    expect(data.perpsAccountDisplayCacheByAddress?.['0xdef']).toBeDefined();
    await restarted.entity.setPerpData((prev) => prev ?? {});
    expect((await restarted.readDisk()).has(displayKey)).toBe(false);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    restarted.resetRuntime();
  });

  it('rejects an aborted clear before dropping the core and allows a durable retry', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const session = createSession(storage);
    const transaction = Reflect.get(
      IDBDatabase.prototype,
      'transaction',
    ) as IDBDatabase['transaction'];
    const abort = jest
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementation(function (
        this: IDBDatabase,
        ...args: Parameters<typeof transaction>
      ) {
        const result = transaction.call(this, ...args);
        if (result.mode === 'readwrite') {
          result.abort();
        }
        return result;
      });
    await expect(session.entity.clearRawData()).rejects.toThrow(
      'Unable to confirm Perps cache removal',
    );
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(
      (await session.readDisk()).has(`${accountPrefix}d:display/0xabc`),
    ).toBe(true);
    abort.mockRestore();
    session.resetRuntime(); // The failed session stops before its retry timer.
    const restarted = createSession(storage);
    expect(
      await restarted.entity.getPerpsAccountDisplayCache('0xabc'),
    ).toBeDefined();
    await restarted.entity.clearRawData();
    expect(await restarted.readDisk()).toHaveProperty('size', 0);
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
    restarted.resetRuntime();
  });

  it('removes Perps snapshots and core data while an unrelated write hits the disk guard', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    const unrelatedKey = 'unrelated:record';
    const session = createSession(storage, (store) => {
      const { default: storageChecker } = jest.requireActual<
        typeof import('@onekeyhq/shared/src/storageChecker/storageChecker')
      >('@onekeyhq/shared/src/storageChecker/storageChecker');
      jest
        .spyOn(storageChecker, 'checkIfDiskIsFullSync')
        .mockImplementation(() => {
          throw new OneKeyLocalError('disk is full');
        });
      store.createWebUiSnapshotSyncBackend('unrelated').commit({
        entries: [{ key: 'record', value: 'queued' }],
        commitMarker: { key: 'manifest', value: 'marker' },
      });
      return store;
    });
    expect(await session.flush()).toBe(false);
    await session.entity.clearRawData();
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
    expect(await session.readDisk()).toHaveProperty('size', 0);
    expect(await session.flush()).toBe(false);
    jest.restoreAllMocks();
    expect(await session.flush()).toBe(true);
    expect((await session.readDisk()).get(unrelatedKey)).toBe('queued');
    session.resetRuntime();
  });

  it('rejects a stalled clear at the deadline and can clear once the database resumes', async () => {
    const storage = createMemoryStorage(null);
    await seed(storage);
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const started = deferred();
    const release = deferred();
    const session = createSession(storage, (store) => {
      const { IndexedDBPromised } = jest.requireActual<
        typeof import('@onekeyhq/shared/src/IndexedDBPromised')
      >('@onekeyhq/shared/src/IndexedDBPromised');
      const prototype: IIndexedDBPromised = IndexedDBPromised.prototype;
      const createTransaction = Reflect.get(
        prototype,
        'createBucketTransaction',
      ) as IIndexedDBPromised['createBucketTransaction'];
      const stall = jest.spyOn(prototype, 'createBucketTransaction');
      stall.mockImplementationOnce(async function (
        this: IIndexedDBPromised,
        ...args: Parameters<typeof createTransaction>
      ) {
        started.resolve();
        await release.promise;
        return createTransaction.call(this, ...args);
      });
      return store;
    });
    const clear = session.entity.clearRawData();
    await started.promise;
    await Promise.all([
      expect(clear).rejects.toThrow('Unable to confirm Perps cache removal'),
      jest.advanceTimersByTimeAsync(3000),
    ]);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(
      (await session.readDisk()).has(`${accountPrefix}d:display/0xabc`),
    ).toBe(true);
    release.resolve();
    await session.entity.clearRawData();
    expect(await session.readDisk()).toHaveProperty('size', 0);
    session.resetRuntime();
  });

  it('preserves a sibling in a legacy batch rejected by record size validation', async () => {
    const format = 'x'.repeat(4 * 1024 * 1024);
    const initial = {
      activeAssetCtxSnapshotCache: {
        BTC: { updatedAt: 1, data: { coin: 'BTC', format } },
        ETH: { updatedAt: 1, data: { coin: 'ETH' } },
      },
    };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const session = createSession(storage);
    await session.entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    expect(await session.flush()).toBe(true);
    expect(await session.readDisk()).toHaveProperty('size', 0);
    expect(storedCore(storage)).toMatchObject(initial);
    session.resetRuntime();
    const restarted = createSession(storage);
    expect(
      (await restarted.entity.getPerpData()).activeAssetCtxSnapshotCache?.ETH
        .data.coin,
    ).toBe('ETH');
    await restarted.entity.setPerpData((prev): ISimpleDbPerpData => {
      const eth = prev?.activeAssetCtxSnapshotCache?.ETH;
      return { ...prev, activeAssetCtxSnapshotCache: eth ? { ETH: eth } : {} };
    });
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect((await restarted.readDisk()).has(`${marketPrefix}d:ctx/ETH`)).toBe(
      true,
    );
    restarted.resetRuntime();
  });
});
