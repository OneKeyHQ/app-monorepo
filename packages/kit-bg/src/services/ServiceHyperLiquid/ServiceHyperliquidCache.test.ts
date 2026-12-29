import { PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import type { IBook } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { SimpleDbEntityPerp } from '../../dbs/simple/entity/SimpleDbEntityPerp';
import {
  getPerpsAccountDisplaySnapshotEntry,
  perpsAbstractionModeAtom,
  perpsAccountDisplaySnapshotAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAccountSummaryAtom,
  perpsComputedAccountValueAtom,
  perpsSpotBalancesAtom,
} from '../../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import ServiceHyperliquidCache, {
  buildL2BookSnapshotCachePayload,
  getL2BookSnapshotCacheEntryLevelCount,
  getL2BookSnapshotSwrCache,
  isSamePerpsAccountDisplaySnapshotEntry,
  selectL2BookSnapshotCacheEntry,
  shouldWritePerpsAccountDisplayCache,
} from './ServiceHyperliquidCache';

import type {
  IPerpsAccountDisplayCacheSpotBalances,
  IPerpsL2BookSnapshotCacheEntry,
  ISimpleDbPerpData,
} from '../../dbs/simple/entity/SimpleDbEntityPerp';

function buildBook({
  coin = 'BTC',
  bidLevels,
  askLevels,
}: {
  coin?: string;
  bidLevels: number;
  askLevels: number;
}): IBook {
  return {
    coin,
    levels: [
      Array.from({ length: bidLevels }, (_, index) => ({
        px: `${100 - index}`,
        sz: '1',
        n: 1,
      })),
      Array.from({ length: askLevels }, (_, index) => ({
        px: `${101 + index}`,
        sz: '1',
        n: 1,
      })),
    ],
  } as IBook;
}

function buildEntry({
  updatedAt,
  bidLevels,
  askLevels,
}: {
  updatedAt: number;
  bidLevels: number;
  askLevels: number;
}): IPerpsL2BookSnapshotCacheEntry {
  return {
    data: buildBook({ bidLevels, askLevels }),
    updatedAt,
  };
}

describe('ServiceHyperliquidCache L2 book helpers', () => {
  afterEach(() => {
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
  });

  it('counts the shallower side of the cached L2 book', () => {
    expect(
      getL2BookSnapshotCacheEntryLevelCount(
        buildEntry({ updatedAt: 1, bidLevels: 20, askLevels: 12 }),
      ),
    ).toBe(12);
  });

  it('selects the newest two-sided L2 book even when the market is shallow', () => {
    const simpleDbEntry = buildEntry({
      updatedAt: 100,
      bidLevels: 18,
      askLevels: 18,
    });
    const newerShallowSwrEntry = buildEntry({
      updatedAt: 200,
      bidLevels: 25,
      askLevels: 4,
    });

    expect(
      selectL2BookSnapshotCacheEntry({
        simpleDbEntry,
        swrEntry: newerShallowSwrEntry,
      }),
    ).toBe(newerShallowSwrEntry);
  });

  it('rejects snapshots with an empty side', () => {
    const validEntry = buildEntry({
      updatedAt: 100,
      bidLevels: 1,
      askLevels: 1,
    });
    const newerOneSidedEntry = buildEntry({
      updatedAt: 200,
      bidLevels: 25,
      askLevels: 0,
    });

    expect(
      selectL2BookSnapshotCacheEntry({
        simpleDbEntry: validEntry,
        swrEntry: newerOneSidedEntry,
      }),
    ).toBe(validEntry);
  });

  it('builds option-specific payload only for the active book', () => {
    const data = buildBook({ coin: 'ETH', bidLevels: 20, askLevels: 20 });

    expect(
      buildL2BookSnapshotCachePayload({
        data,
        activeBookCoin: 'ETH',
        activeOptions: {
          nSigFigs: 5,
          mantissa: 2,
        },
      }),
    ).toEqual({
      coin: 'ETH',
      data,
      nSigFigs: 5,
      mantissa: 2,
    });

    expect(
      buildL2BookSnapshotCachePayload({
        data,
        activeBookCoin: 'BTC',
        activeOptions: {
          nSigFigs: 5,
          mantissa: 2,
        },
      }),
    ).toEqual({
      coin: 'ETH',
      data,
      nSigFigs: null,
      mantissa: null,
    });
  });

  it('uses the source precision instead of current UI options', () => {
    const data = Object.assign(
      buildBook({ coin: 'ETH', bidLevels: 20, askLevels: 20 }),
      { nSigFigs: 5, mantissa: 5 },
    );

    expect(
      buildL2BookSnapshotCachePayload({
        data,
        activeBookCoin: 'ETH',
        activeOptions: { nSigFigs: 5, mantissa: 2 },
      }),
    ).toMatchObject({ nSigFigs: 5, mantissa: 5 });
  });

  it('rejects a latest snapshot cached for another precision', () => {
    const data = Object.assign(
      buildBook({ coin: 'ETH', bidLevels: 20, askLevels: 20 }),
      { nSigFigs: 5, mantissa: 5 },
    );
    swrCacheUtils.set(swrKeys.perpsL2BookSnapshotLatest({ coin: 'ETH' }), data);

    expect(
      getL2BookSnapshotSwrCache({
        coin: 'ETH',
        nSigFigs: 5,
        mantissa: 2,
        maxAgeMs: 60_000,
      }),
    ).toBeUndefined();
  });

  it('preserves source precision when using an untargeted latest snapshot', () => {
    const data = Object.assign(
      buildBook({ coin: 'ETH', bidLevels: 20, askLevels: 20 }),
      { nSigFigs: 5, mantissa: 5 },
    );
    swrCacheUtils.set(swrKeys.perpsL2BookSnapshotLatest({ coin: 'ETH' }), data);

    expect(
      getL2BookSnapshotSwrCache({
        coin: 'ETH',
        maxAgeMs: 60_000,
      }),
    ).toMatchObject({
      data,
      nSigFigs: 5,
      mantissa: 5,
    });
  });
});

describe('ServiceHyperliquidCache L2 book runtime cache', () => {
  afterEach(() => {
    delete (
      globalThis as typeof globalThis & {
        $onekeyIsInBackground?: boolean;
      }
    ).$onekeyIsInBackground;
    jest.useRealTimers();
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
  });

  function createService() {
    (
      globalThis as typeof globalThis & {
        $onekeyIsInBackground?: boolean;
      }
    ).$onekeyIsInBackground = true;
    const getL2BookSnapshotCache = jest.fn().mockResolvedValue(undefined);
    const setL2BookSnapshotCaches = jest.fn().mockResolvedValue(undefined);
    const service = new ServiceHyperliquidCache({
      backgroundApi: {
        simpleDb: {
          perp: {
            getL2BookSnapshotCache,
            setL2BookSnapshotCaches,
          },
        },
      },
    });
    return {
      service,
      getL2BookSnapshotCache,
      setL2BookSnapshotCaches,
    };
  }

  it('serves the exact hot target without waiting for persisted storage', async () => {
    const { service, getL2BookSnapshotCache } = createService();
    const data = Object.assign(
      buildBook({ coin: 'ETH', bidLevels: 4, askLevels: 4 }),
      { nSigFigs: 5, mantissa: 2 },
    );

    service.cacheL2BookSnapshot({
      data,
      activeBookCoin: 'ETH',
      activeOptions: { nSigFigs: 5, mantissa: 2 },
    });

    await expect(
      service.getL2BookSnapshotCache({
        coin: 'ETH',
        nSigFigs: 5,
        mantissa: 2,
      }),
    ).resolves.toMatchObject({
      coin: 'ETH',
      nSigFigs: 5,
      mantissa: 2,
      isCachedSnapshot: true,
    });
    expect(getL2BookSnapshotCache).not.toHaveBeenCalled();
  });

  it('keeps one pending snapshot per target during rapid switches', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-07-16T00:00:00.000Z'));
    const { service, setL2BookSnapshotCaches } = createService();
    const cache = (coin: string, bidPrice: string) => {
      const data = buildBook({ coin, bidLevels: 4, askLevels: 4 });
      data.levels[0][0] = { px: bidPrice, sz: '1', n: 1 };
      service.cacheL2BookSnapshot({
        data,
        activeBookCoin: coin,
        activeOptions: { nSigFigs: 5, mantissa: null },
      });
    };

    cache('BTC', '100');
    cache('ETH', '200');
    cache('SOL', '300');
    cache('ETH', '201');
    service.flushPendingL2BookSnapshotCache();

    expect(setL2BookSnapshotCaches).toHaveBeenCalledTimes(2);
    expect(setL2BookSnapshotCaches.mock.calls[1]?.[0]).toEqual([
      expect.objectContaining({
        coin: 'ETH',
        data: expect.objectContaining({
          levels: expect.arrayContaining([
            expect.arrayContaining([expect.objectContaining({ px: '201' })]),
          ]),
        }),
      }),
      expect.objectContaining({ coin: 'SOL' }),
    ]);
  });
});

describe('ServiceHyperliquidCache account display write throttle', () => {
  it('allows the first write and later writes outside the interval', () => {
    expect(
      shouldWritePerpsAccountDisplayCache({
        lastWriteAt: undefined,
        now: 1000,
        minIntervalMs: 5000,
      }),
    ).toBe(true);
    expect(
      shouldWritePerpsAccountDisplayCache({
        lastWriteAt: 1000,
        now: 6000,
        minIntervalMs: 5000,
      }),
    ).toBe(true);
  });

  it('skips repeated writes inside the interval', () => {
    expect(
      shouldWritePerpsAccountDisplayCache({
        lastWriteAt: 1000,
        now: 5999,
        minIntervalMs: 5000,
      }),
    ).toBe(false);
    expect(
      shouldWritePerpsAccountDisplayCache({
        lastWriteAt: 0,
        now: 4999,
        minIntervalMs: 5000,
      }),
    ).toBe(false);
  });
});

describe('isSamePerpsAccountDisplaySnapshotEntry', () => {
  const entry = {
    account: {
      accountAddress: '0xabc',
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    },
    accountValue: '15.18',
    withdrawable: '0',
    hasOutcomeBalances: undefined,
    activeAsset: {
      coin: 'BTC',
      leverage: { type: 'cross', value: 10 },
      updatedAt: 1,
    },
    availableToTrade: { coin: 'BTC', value: '0.00', updatedAt: 1 },
    updatedAt: 1,
  } as Parameters<typeof isSamePerpsAccountDisplaySnapshotEntry>[0];

  it('treats entries that differ only in timestamps as the same', () => {
    expect(
      isSamePerpsAccountDisplaySnapshotEntry(entry, {
        ...entry,
        activeAsset: entry.activeAsset && {
          ...entry.activeAsset,
          updatedAt: 2,
        },
        availableToTrade: entry.availableToTrade && {
          ...entry.availableToTrade,
          updatedAt: 2,
        },
        updatedAt: 2,
      }),
    ).toBe(true);
  });

  it('matches an entry restored from storage without its undefined fields', () => {
    const restored = JSON.parse(JSON.stringify(entry)) as typeof entry;
    expect(isSamePerpsAccountDisplaySnapshotEntry(restored, entry)).toBe(true);
  });

  it('tells apart entries whose values differ', () => {
    expect(
      isSamePerpsAccountDisplaySnapshotEntry(entry, {
        ...entry,
        accountValue: '15.19',
      }),
    ).toBe(false);
  });
});

describe('ServiceHyperliquidCache account display hydration', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeAll(() => {
    globalJotaiStorageReadyHandler.resolveReady(true);
    (
      globalThis as typeof globalThis & {
        $onekeyIsInBackground?: boolean;
      }
    ).$onekeyIsInBackground = true;
  });

  afterAll(() => {
    delete (
      globalThis as typeof globalThis & {
        $onekeyIsInBackground?: boolean;
      }
    ).$onekeyIsInBackground;
  });

  it('does not apply cached account data after the request is superseded', async () => {
    const previousSummary: NonNullable<
      Awaited<ReturnType<typeof perpsActiveAccountSummaryAtom.get>>
    > = {
      accountAddress: '0xprevious',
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
    const previousSpot: NonNullable<
      Awaited<ReturnType<typeof perpsSpotBalancesAtom.get>>
    > = {
      accountAddress: '0xprevious',
      balances: [],
      spotTotalUsd: '1',
    };
    await perpsActiveAccountSummaryAtom.set(previousSummary);
    await perpsSpotBalancesAtom.set(previousSpot);

    const service = new ServiceHyperliquidCache({
      backgroundApi: {
        simpleDb: {
          perp: {
            getUserAbstractionMode: jest.fn().mockResolvedValue(undefined),
            getPerpsAccountDisplayCache: jest.fn().mockResolvedValue({
              summary: {
                data: {
                  ...previousSummary,
                  accountAddress: '0xtarget',
                  accountValue: '2',
                },
                updatedAt: Date.now(),
              },
              spotBalances: {
                data: {
                  accountAddress: '0xtarget',
                  balances: [],
                  spotTotalUsd: '2',
                },
                updatedAt: Date.now(),
              },
            }),
          },
        },
      },
    });

    const hydrateWithGuard = service.hydratePerpsAccountDisplayCache.bind(
      service,
    ) as unknown as (
      accountAddress: string,
      shouldApply: () => boolean,
    ) => Promise<void>;
    await hydrateWithGuard('0xtarget', () => false);

    await expect(perpsActiveAccountSummaryAtom.get()).resolves.toEqual(
      previousSummary,
    );
    await expect(perpsSpotBalancesAtom.get()).resolves.toEqual(previousSpot);
  });

  it.each([
    EHyperLiquidAbstractionMode.DISABLED,
    EHyperLiquidAbstractionMode.DEX_ABSTRACTION,
  ])(
    'hydrates current totals and clears unknown USDC for the selected %s account',
    async (mode) => {
      const time = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      let data: ISimpleDbPerpData = {};
      const perp = new SimpleDbEntityPerp();
      jest.spyOn(perp, 'getPerpData').mockImplementation(async () => data);
      jest.spyOn(perp, 'setPerpData').mockImplementation(async (update) => {
        data = update(data) ?? data;
      });
      jest.spyOn(perp, 'getUserAbstractionMode').mockResolvedValue(mode);
      const service = new ServiceHyperliquidCache({
        backgroundApi: { simpleDb: { perp } },
      });
      const account = {
        accountAddress: '0xabc',
        accountId: null,
        indexedAccountId: null,
        deriveType: 'default',
      } as const;
      const legacySummary = {
        accountAddress: account.accountAddress,
        accountValue: '100',
        totalMarginUsed: undefined,
        crossAccountValue: undefined,
        crossMaintenanceMarginUsed: undefined,
        isolatedMarginUsed: undefined,
        totalNtlPos: undefined,
        totalRawUsd: undefined,
        withdrawable: '95',
        totalUnrealizedPnl: undefined,
      };
      await perpsActiveAccountAtom.set(account);
      await perpsActiveAccountStatusInfoAtom.set(undefined);
      await perpsSpotBalancesAtom.set(undefined);
      await perpsActiveAccountSummaryAtom.set(undefined);

      await perp.setPerpsAccountDisplaySummary({
        accountAddress: account.accountAddress,
        data: legacySummary,
      });
      await service.hydratePerpsAccountDisplayCache(account.accountAddress);
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
        availableUsdc: undefined,
      });

      await service.writePerpsAccountDisplaySummary({
        ...legacySummary,
        usdcWithdrawable: '75',
      });
      await perpsActiveAccountSummaryAtom.set(undefined);
      await service.hydratePerpsAccountDisplayCache(account.accountAddress);
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
        availableUsdc: '75',
      });
      await perpsActiveAccountAtom.set({ ...account, accountAddress: '0xdef' });
      await service.hydratePerpsAccountDisplayCache('0xdef');
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
        availableUsdc: undefined,
      });
      await perpsActiveAccountAtom.set(account);
      time.mockReturnValue(1_000_001);
      await service.writePerpsAccountDisplaySummary({
        ...legacySummary,
        accountValue: '20',
        withdrawable: '11',
      });
      await perpsActiveAccountSummaryAtom.set(undefined);
      await service.hydratePerpsAccountDisplayCache(account.accountAddress);
      await expect(perpsActiveAccountSummaryAtom.get()).resolves.toMatchObject({
        isDisplayCache: true,
        accountValue: '20',
        withdrawable: '11',
      });
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
        availableUsdc: undefined,
      });

      time.mockReturnValue(1_000_002 + PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS);
      await perpsActiveAccountSummaryAtom.set(undefined);
      await service.hydratePerpsAccountDisplayCache(account.accountAddress);
      await expect(
        perpsActiveAccountSummaryAtom.get(),
      ).resolves.toBeUndefined();
    },
  );

  it('rewrites an unchanged entry that is no longer the newest for its account', async () => {
    const service = new ServiceHyperliquidCache({ backgroundApi: {} });
    const account = {
      accountId: 'external-account',
      indexedAccountId: null,
      deriveType: 'default',
    } as const;
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    let accountValue = '111';
    jest
      .spyOn(perpsComputedAccountValueAtom, 'get')
      .mockImplementation(async () => ({
        isLoading: false,
        accountValue,
        withdrawable: '1',
        availableUsdc: '1',
        hasOutcomeBalances: false,
      }));
    await perpsAccountDisplaySnapshotAtom.set({ entries: {} });
    const writeFor = async (accountAddress: `0x${string}`) => {
      await perpsActiveAccountAtom.set({ ...account, accountAddress });
      await service.writePerpsAccountDisplaySnapshot({ accountAddress });
    };

    // An external wallet swaps addresses in place under one account id.
    await writeFor('0xaaa');
    now += 60_000;
    accountValue = '222';
    await writeFor('0xbbb');
    now += 60_000;
    accountValue = '111';
    await writeFor('0xaaa');

    const snapshot = await perpsAccountDisplaySnapshotAtom.get();
    expect(snapshot?.entries['0xaaa']?.updatedAt).toBe(now);
    // Before the address is known, cold start shows the newest entry.
    expect(
      getPerpsAccountDisplaySnapshotEntry({
        snapshot,
        accountAddress: null,
        accountId: account.accountId,
      })?.accountValue,
    ).toBe('111');

    // Still the newest and unchanged: no rewrite inside the refresh window.
    now += 60_000;
    await writeFor('0xaaa');
    expect(
      (await perpsAccountDisplaySnapshotAtom.get())?.entries['0xaaa']
        ?.updatedAt,
    ).toBe(now - 60_000);
  });

  it('discards a display snapshot when the account switches during the equity read', async () => {
    const service = new ServiceHyperliquidCache({ backgroundApi: {} });
    const firstAccount = {
      accountAddress: '0xabc',
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    } as const;
    await perpsActiveAccountAtom.set(firstAccount);
    await perpsAccountDisplaySnapshotAtom.set({ entries: {} });
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const getValue = perpsComputedAccountValueAtom.get;
    jest
      .spyOn(perpsComputedAccountValueAtom, 'get')
      .mockImplementationOnce(async () => {
        started.resolve();
        await resume.promise;
        return getValue();
      });
    const writing = service.writePerpsAccountDisplaySnapshot({
      accountAddress: firstAccount.accountAddress,
    });
    await started.promise;
    const nextAddress = '0xdef';
    await perpsActiveAccountAtom.set({
      ...firstAccount,
      accountAddress: nextAddress,
    });
    await perpsAbstractionModeAtom.set({
      accountAddress: nextAddress,
      mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
      source: 'live',
    });
    await perpsSpotBalancesAtom.set({
      accountAddress: nextAddress,
      balances: [],
      spotTotalUsd: '87',
    });
    resume.resolve();
    await writing;
    await expect(perpsAccountDisplaySnapshotAtom.get()).resolves.toEqual({
      entries: {},
    });
  });

  it('rejects legacy totals and restores marked holdings from the new cache', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    let stored: IPerpsAccountDisplayCacheSpotBalances | undefined;
    const service = new ServiceHyperliquidCache({
      backgroundApi: {
        simpleDb: {
          perp: {
            setPerpsAccountDisplaySpotBalances: jest.fn(
              async ({
                data,
              }: {
                data: IPerpsAccountDisplayCacheSpotBalances;
              }) => {
                stored = data;
              },
            ),
            getUserAbstractionMode: jest
              .fn()
              .mockResolvedValue(EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT),
            getPerpsAccountDisplayCache: jest.fn(async () => ({
              spotBalances: { data: stored, updatedAt: Date.now() },
            })),
          },
        },
      },
    });
    await perpsActiveAccountAtom.set({
      accountAddress: '0xabc',
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    });
    await perpsActiveAccountStatusInfoAtom.set(undefined);
    await perpsAccountDisplaySnapshotAtom.set({ entries: {} });
    stored = { accountAddress: '0xabc', balances: [], spotTotalUsd: '100' };
    await perpsSpotBalancesAtom.set(undefined);
    await service.hydratePerpsAccountDisplayCache('0xabc');
    await expect(perpsSpotBalancesAtom.get()).resolves.toBeUndefined();
    stored = { ...stored, usesSpotMarks: true };
    await service.hydratePerpsAccountDisplayCache('0xabc');
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '100',
      accountHealthEquityUsd: '100',
    });
    const holding = { coin: '+1', total: '10', hold: '0', entryNtl: '1' };
    // A legacy mixed total can still be displayed, but cannot stand in for health equity.
    stored = {
      accountAddress: '0xabc',
      balances: [holding],
      spotTotalUsd: '2.5',
      usesSpotMarks: true,
    };
    await service.hydratePerpsAccountDisplayCache('0xabc');
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '2.5',
      accountHealthEquityUsd: undefined,
    });
    await service.writePerpsAccountDisplaySpotBalances({
      accountAddress: '0xabc',
      balances: [holding],
      spotTotalUsd: '2.5',
      spotTokenTotalUsd: '0',
    });
    await service.hydratePerpsAccountDisplayCache('0xabc');
    await expect(perpsSpotBalancesAtom.get()).resolves.toMatchObject({
      isDisplayCache: true,
      balances: [holding],
      spotTotalUsd: '2.5',
      spotTokenTotalUsd: '0',
    });
    await service.writePerpsAccountDisplaySnapshot({ accountAddress: '0xabc' });
    await expect(perpsAccountDisplaySnapshotAtom.get()).resolves.toMatchObject({
      entries: { '0xabc': { accountValue: '2.5', hasOutcomeBalances: true } },
    });
    const ordinary = { ...holding, coin: 'HYPE', token: 1 };
    await perpsSpotBalancesAtom.set({
      accountAddress: '0xabc',
      balances: [ordinary],
      spotTotalUsd: '0',
    });
    await service.writePerpsAccountDisplaySpotBalances({
      accountAddress: '0xabc',
      balances: [ordinary],
      spotTotalUsd: '0',
      spotTokenTotalUsd: '0',
    });
    await service.writePerpsAccountDisplaySnapshot({ accountAddress: '0xabc' });
    expect(stored?.balances).toEqual([ordinary]);
    await expect(perpsAccountDisplaySnapshotAtom.get()).resolves.toMatchObject({
      entries: { '0xabc': { accountValue: '0', hasOutcomeBalances: false } },
    });
  });
});
