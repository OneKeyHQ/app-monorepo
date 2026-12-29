import BigNumber from 'bignumber.js';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS,
  PERPS_ACCOUNT_DISPLAY_CACHE_UNCHANGED_REFRESH_MS,
  PERPS_ACCOUNT_DISPLAY_CACHE_WRITE_INTERVAL_MS,
  PERPS_ACCOUNT_DISPLAY_SNAPSHOT_MAX_ENTRIES,
  PERPS_ALL_DEXS_ASSET_CTXS_CACHE_WRITE_INTERVAL_MS,
  PERPS_COLD_START_MARKET_CACHE_MAX_AGE_MS,
  PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS,
  PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
} from '@onekeyhq/shared/src/consts/perpCache';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  markPerpsColdStartPerf,
  markPerpsColdStartPerfOnce,
} from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import { hasSpotOutcomeBalances } from '@onekeyhq/shared/src/utils/hyperliquidPortfolioUtils';
import perpsUtils from '@onekeyhq/shared/src/utils/perpsUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getPerpsL2BookSnapshotCacheKeys,
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import type {
  IBook,
  IHex,
  IPerpsActiveAssetData,
  IWsActiveAssetCtx,
  IWsAllDexsAssetCtxs,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type { IL2BookOptions } from '@onekeyhq/shared/types/hyperliquid/types';

import {
  perpsAbstractionModeAtom,
  perpsAccountDisplaySnapshotAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountSummaryAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetCtxAtom,
  perpsActiveAssetDataAtom,
  perpsComputedAccountValueAtom,
  perpsSpotBalancesAtom,
} from '../../states/jotai/atoms';
import ServiceBase from '../ServiceBase';

import type {
  IPerpsAccountDisplayCacheSpotBalances,
  IPerpsAccountDisplayCacheSummary,
  IPerpsL2BookSnapshotCacheEntry,
} from '../../dbs/simple/entity/SimpleDbEntityPerp';
import type {
  IPerpsAccountDisplaySnapshotEntry,
  IPerpsActiveAccountSummaryAtom,
  IPerpsActiveAssetCtxAtom,
  ISpotBalanceItem,
} from '../../states/jotai/atoms';

export type IPerpsL2BookSnapshotCachePayload = {
  coin: string;
  nSigFigs?: number | null;
  mantissa?: number | null;
  data: IBook;
};

export type IPerpsActiveAssetCtxSnapshotCacheHydration = {
  data: NonNullable<IPerpsActiveAssetCtxAtom>;
  updatedAt: number;
};

type IPerpsAccountDisplayCacheWriteType =
  | 'snapshot'
  | 'summary'
  | 'spotBalances';

export function getL2BookSnapshotLevelCount(data: IBook | undefined) {
  return Math.min(
    data?.levels?.[0]?.length ?? 0,
    data?.levels?.[1]?.length ?? 0,
  );
}

export function getL2BookSnapshotCacheEntryLevelCount(
  entry: IPerpsL2BookSnapshotCacheEntry | undefined,
) {
  return getL2BookSnapshotLevelCount(entry?.data);
}

export function isL2BookSnapshotCacheEntryComplete(
  entry: IPerpsL2BookSnapshotCacheEntry | undefined,
): entry is IPerpsL2BookSnapshotCacheEntry {
  return getL2BookSnapshotCacheEntryLevelCount(entry) > 0;
}

export function selectL2BookSnapshotCacheEntry({
  simpleDbEntry,
  swrEntry,
}: {
  simpleDbEntry: IPerpsL2BookSnapshotCacheEntry | undefined;
  swrEntry: IPerpsL2BookSnapshotCacheEntry | undefined;
}) {
  const candidates = [simpleDbEntry, swrEntry].filter(
    isL2BookSnapshotCacheEntryComplete,
  );
  return candidates.toSorted((a, b) => b.updatedAt - a.updatedAt)[0];
}

export function shouldWritePerpsAccountDisplayCache({
  lastWriteAt,
  now,
  minIntervalMs = PERPS_ACCOUNT_DISPLAY_CACHE_WRITE_INTERVAL_MS,
}: {
  lastWriteAt: number | undefined;
  now: number;
  minIntervalMs?: number;
}) {
  return lastWriteAt === undefined || now - lastWriteAt >= minIntervalMs;
}

export function buildL2BookSnapshotCachePayload({
  data,
  activeBookCoin,
  activeOptions,
}: {
  data: IBook;
  activeBookCoin?: string;
  activeOptions?: IL2BookOptions | null;
}): IPerpsL2BookSnapshotCachePayload | undefined {
  const coin = data?.coin;
  const hasLevels = Boolean(
    data?.levels?.[0]?.length && data?.levels?.[1]?.length,
  );
  if (!coin || !hasLevels) {
    return undefined;
  }

  const isActiveBook = activeBookCoin === coin;
  const hasSourceOptions =
    Object.prototype.hasOwnProperty.call(data, 'nSigFigs') ||
    Object.prototype.hasOwnProperty.call(data, 'mantissa');
  let nSigFigs = null;
  let mantissa = null;
  if (hasSourceOptions) {
    nSigFigs = data.nSigFigs ?? null;
    mantissa = data.mantissa ?? null;
  } else if (isActiveBook) {
    nSigFigs = activeOptions?.nSigFigs ?? null;
    mantissa = activeOptions?.mantissa ?? null;
  }
  return {
    coin,
    nSigFigs,
    mantissa,
    data,
  };
}

export function getL2BookSnapshotSwrCache({
  coin,
  nSigFigs,
  mantissa,
  maxAgeMs,
}: {
  coin: string;
  nSigFigs?: number | null;
  mantissa?: number | null;
  maxAgeMs: number;
}): IPerpsL2BookSnapshotCacheEntry | undefined {
  const keys = getPerpsL2BookSnapshotCacheKeys({
    coin,
    nSigFigs,
    mantissa,
  });
  const hasRequestedPrecision =
    nSigFigs !== undefined || mantissa !== undefined;
  for (const key of keys) {
    const entry = swrCacheUtils.getWithTimestamp<IBook>(key);
    const sourceNSigFigs = entry?.data?.nSigFigs ?? null;
    const sourceMantissa = entry?.data?.mantissa ?? null;
    const matchesRequestedPrecision =
      sourceNSigFigs === (nSigFigs ?? null) &&
      sourceMantissa === (mantissa ?? null);
    if (
      entry?.data?.coin === coin &&
      Date.now() - entry.updatedAt <= maxAgeMs &&
      (!hasRequestedPrecision || matchesRequestedPrecision)
    ) {
      return {
        data: entry.data,
        updatedAt: entry.updatedAt,
        nSigFigs: sourceNSigFigs,
        mantissa: sourceMantissa,
      };
    }
  }
  return undefined;
}

function setL2BookSnapshotSwrCache({
  coin,
  nSigFigs,
  mantissa,
  data,
}: IPerpsL2BookSnapshotCachePayload): boolean {
  try {
    const keys = getPerpsL2BookSnapshotCacheKeys({
      coin,
      nSigFigs,
      mantissa,
    });
    keys.forEach((key) => swrCacheUtils.set(key, data));
    return true;
  } catch (error) {
    defaultLogger.perp.hyperliquid.cacheSnapshotError({
      type: 'l2_book_swr',
      error,
    });
    return false;
  }
}

function getL2BookSnapshotTargetKey({
  coin,
  nSigFigs,
  mantissa,
}: {
  coin: string;
  nSigFigs?: number | null;
  mantissa?: number | null;
}) {
  return swrKeys.perpsL2BookSnapshot({ coin, nSigFigs, mantissa });
}

function buildCachedL2Book(
  entry: IPerpsL2BookSnapshotCacheEntry,
): IBook & { localReceivedAt?: number; isCachedSnapshot?: boolean } {
  return {
    ...entry.data,
    nSigFigs: entry.nSigFigs ?? null,
    mantissa: entry.mantissa ?? null,
    localReceivedAt: entry.updatedAt,
    isCachedSnapshot: true,
  };
}

function getPerpsActiveAssetAvailableToTradeDisplay(
  activeAssetData: IPerpsActiveAssetData | undefined,
) {
  const available = activeAssetData?.availableToTrade;
  if (!activeAssetData?.coin || !available) {
    return undefined;
  }
  const longValue = Number(available[0] ?? 0);
  const shortValue = Number(available[1] ?? 0);
  const safeValue =
    Number.isFinite(longValue) && Number.isFinite(shortValue)
      ? Math.min(longValue, shortValue)
      : 0;
  return {
    coin: activeAssetData.coin,
    value: new BigNumber(safeValue).toFixed(2, BigNumber.ROUND_DOWN),
    updatedAt: Date.now(),
  };
}

// Equal when only the updatedAt timestamps differ. Serialized comparison, as
// a hydrated entry has been through JSON and lost its undefined fields.
export function isSamePerpsAccountDisplaySnapshotEntry(
  a: IPerpsAccountDisplaySnapshotEntry,
  b: IPerpsAccountDisplaySnapshotEntry,
) {
  const strip = (entry: IPerpsAccountDisplaySnapshotEntry) => ({
    ...entry,
    updatedAt: 0,
    activeAsset: entry.activeAsset && { ...entry.activeAsset, updatedAt: 0 },
    availableToTrade: entry.availableToTrade && {
      ...entry.availableToTrade,
      updatedAt: 0,
    },
  });
  return (
    stringUtils.stableStringify(strip(a)) ===
    stringUtils.stableStringify(strip(b))
  );
}

function buildAccountDisplaySummaryCache(
  summary: IPerpsActiveAccountSummaryAtom,
): IPerpsAccountDisplayCacheSummary | undefined {
  if (!summary) {
    return undefined;
  }
  return {
    accountAddress: summary.accountAddress,
    accountValue: summary.accountValue,
    totalMarginUsed: summary.totalMarginUsed,
    crossAccountValue: summary.crossAccountValue,
    crossMaintenanceMarginUsed: summary.crossMaintenanceMarginUsed,
    isolatedMarginUsed: summary.isolatedMarginUsed,
    totalNtlPos: summary.totalNtlPos,
    totalRawUsd: summary.totalRawUsd,
    withdrawable: summary.withdrawable,
    usdcWithdrawable: summary.usdcWithdrawable,
    totalUnrealizedPnl: summary.totalUnrealizedPnl,
  };
}

@backgroundClass()
export default class ServiceHyperliquidCache extends ServiceBase {
  private _lastAllDexsAssetCtxsCacheWriteAt = 0;

  private _lastL2BookSnapshotCacheWriteAt = 0;

  private _l2BookSnapshotMemoryCache = new cacheUtils.LRUCache<
    string,
    IPerpsL2BookSnapshotCacheEntry
  >({
    max: PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
    ttl: PERPS_COLD_START_MARKET_CACHE_MAX_AGE_MS,
  });

  private _lastAccountDisplayCacheWrites: Record<
    string,
    Partial<
      Record<
        IPerpsAccountDisplayCacheWriteType,
        { updatedAt: number; isPartial?: boolean; hasOutcomeBalances?: boolean }
      >
    >
  > = {};

  private _l2BookSnapshotCacheTimer: ReturnType<typeof setTimeout> | null =
    null;

  private _pendingL2BookSnapshotCache = new Map<
    string,
    IPerpsL2BookSnapshotCachePayload
  >();

  @backgroundMethod()
  async getL2BookSnapshotCache({
    coin,
    nSigFigs,
    mantissa,
  }: {
    coin: string;
    nSigFigs?: number | null;
    mantissa?: number | null;
  }): Promise<IBook | undefined> {
    markPerpsColdStartPerf('service_l2_book_cache_start', {
      coin,
      nSigFigs,
      mantissa,
    });
    const memoryEntry = this._l2BookSnapshotMemoryCache.get(
      getL2BookSnapshotTargetKey({ coin, nSigFigs, mantissa }),
    );
    if (isL2BookSnapshotCacheEntryComplete(memoryEntry)) {
      markPerpsColdStartPerf('service_l2_book_cache_hit', {
        coin,
        source: 'memory',
        ageMs: Date.now() - memoryEntry.updatedAt,
        bidLevels: memoryEntry.data.levels?.[0]?.length ?? 0,
        askLevels: memoryEntry.data.levels?.[1]?.length ?? 0,
      });
      return buildCachedL2Book(memoryEntry);
    }
    const entry = await this.backgroundApi.simpleDb.perp.getL2BookSnapshotCache(
      {
        coin,
        nSigFigs,
        mantissa,
        maxAgeMs: PERPS_COLD_START_MARKET_CACHE_MAX_AGE_MS,
      },
    );
    const swrEntry = getL2BookSnapshotSwrCache({
      coin,
      nSigFigs,
      mantissa,
      maxAgeMs: PERPS_COLD_START_MARKET_CACHE_MAX_AGE_MS,
    });
    const cacheEntry = selectL2BookSnapshotCacheEntry({
      simpleDbEntry: entry,
      swrEntry,
    });
    if (!cacheEntry?.data) {
      markPerpsColdStartPerf('service_l2_book_cache_miss', {
        coin,
        simpleDbLevels: getL2BookSnapshotCacheEntryLevelCount(entry),
        swrLevels: getL2BookSnapshotCacheEntryLevelCount(swrEntry),
      });
      return undefined;
    }
    markPerpsColdStartPerf('service_l2_book_cache_hit', {
      coin,
      source: cacheEntry === entry ? 'simpleDb' : 'swr',
      ageMs: Date.now() - cacheEntry.updatedAt,
      bidLevels: cacheEntry.data.levels?.[0]?.length ?? 0,
      askLevels: cacheEntry.data.levels?.[1]?.length ?? 0,
      simpleDbLevels: getL2BookSnapshotCacheEntryLevelCount(entry),
      swrLevels: getL2BookSnapshotCacheEntryLevelCount(swrEntry),
    });
    return buildCachedL2Book(cacheEntry);
  }

  writeActiveAssetCtxSnapshotCache(data: IWsActiveAssetCtx) {
    void this.backgroundApi.simpleDb.perp
      .setActiveAssetCtxSnapshotCache(data)
      .catch((error) => {
        defaultLogger.perp.hyperliquid.cacheSnapshotError({
          type: 'active_asset_ctx_simple_db',
          error,
        });
      });
  }

  @backgroundMethod()
  async hydrateActiveAssetCtxSnapshotCache({
    coin,
  }: {
    coin: string;
  }): Promise<IPerpsActiveAssetCtxSnapshotCacheHydration | undefined> {
    markPerpsColdStartPerf('service_active_asset_ctx_cache_start', {
      coin,
    });
    const currentCtx = await perpsActiveAssetCtxAtom.get();
    const hasCurrentMarketPrice =
      currentCtx?.coin === coin &&
      [currentCtx?.ctx?.markPrice, currentCtx?.ctx?.midPrice].some(
        (price) => Number.parseFloat(price ?? '') > 0,
      );
    if (hasCurrentMarketPrice) {
      markPerpsColdStartPerf('service_active_asset_ctx_cache_skip_fresh', {
        coin,
      });
      return undefined;
    }
    const entry =
      await this.backgroundApi.simpleDb.perp.getActiveAssetCtxSnapshotCache({
        coin,
        maxAgeMs: PERPS_COLD_START_MARKET_CACHE_MAX_AGE_MS,
      });
    if (!entry?.data) {
      markPerpsColdStartPerf('service_active_asset_ctx_cache_miss', {
        coin,
      });
      return undefined;
    }
    const activeAsset = await perpsActiveAssetAtom.get();
    const displayData: NonNullable<IPerpsActiveAssetCtxAtom> = {
      coin: entry.data.coin,
      assetId:
        activeAsset?.coin === entry.data.coin ? activeAsset.assetId : undefined,
      ctx: perpsUtils.formatAssetCtx(entry.data.ctx),
    };
    markPerpsColdStartPerf('service_active_asset_ctx_cache_hit', {
      coin,
      ageMs: Date.now() - entry.updatedAt,
      markPx: entry.data.ctx?.markPx,
    });
    return {
      data: displayData,
      updatedAt: entry.updatedAt,
    };
  }

  cacheAllDexsAssetCtxsSnapshot(data: IWsAllDexsAssetCtxs) {
    const now = Date.now();
    if (
      now - this._lastAllDexsAssetCtxsCacheWriteAt <
      PERPS_ALL_DEXS_ASSET_CTXS_CACHE_WRITE_INTERVAL_MS
    ) {
      return;
    }

    const ctxCount =
      data?.ctxs?.reduce((sum, [, ctxs]) => sum + (ctxs?.length ?? 0), 0) ?? 0;
    if (ctxCount <= 0) {
      return;
    }

    this._lastAllDexsAssetCtxsCacheWriteAt = now;
    markPerpsColdStartPerfOnce(
      'service_all_dexs_asset_ctxs_cache_write_first',
      {
        dexCount: data.ctxs.length,
        ctxCount,
      },
    );
    void this.backgroundApi.simpleDb.perp
      .setAllDexsAssetCtxsSnapshotCache(data)
      .catch((error) => {
        defaultLogger.perp.hyperliquid.cacheSnapshotError({
          type: 'all_dexs_asset_ctxs_simple_db',
          error,
        });
      });
  }

  private _writeL2BookSnapshotCaches(
    payloads: IPerpsL2BookSnapshotCachePayload[],
  ) {
    if (payloads.length === 0) {
      return;
    }
    this._lastL2BookSnapshotCacheWriteAt = Date.now();
    let didWriteSwrCache = false;
    payloads.forEach((payload) => {
      didWriteSwrCache = setL2BookSnapshotSwrCache(payload) || didWriteSwrCache;
      markPerpsColdStartPerfOnce('service_l2_book_ws_cache_write_first', {
        coin: payload.coin,
        bidLevels: payload.data.levels?.[0]?.length ?? 0,
        askLevels: payload.data.levels?.[1]?.length ?? 0,
        nSigFigs: payload.nSigFigs,
        mantissa: payload.mantissa,
        swr: didWriteSwrCache,
      });
    });
    if (didWriteSwrCache) {
      try {
        swrCacheUtils.flushNow();
      } catch (error) {
        defaultLogger.perp.hyperliquid.cacheSnapshotError({
          type: 'l2_book_swr',
          error,
        });
      }
    }
    void this.backgroundApi.simpleDb.perp
      .setL2BookSnapshotCaches(payloads)
      .catch((error) => {
        defaultLogger.perp.hyperliquid.cacheSnapshotError({
          type: 'l2_book_simple_db',
          error,
        });
      });
  }

  flushPendingL2BookSnapshotCache() {
    if (this._l2BookSnapshotCacheTimer) {
      clearTimeout(this._l2BookSnapshotCacheTimer);
      this._l2BookSnapshotCacheTimer = null;
    }
    const pending = Array.from(this._pendingL2BookSnapshotCache.values());
    this._pendingL2BookSnapshotCache.clear();
    if (pending.length > 0) {
      this._writeL2BookSnapshotCaches(pending);
    }
  }

  cacheL2BookSnapshot({
    data,
    activeBookCoin,
    activeOptions,
  }: {
    data: IBook;
    activeBookCoin?: string;
    activeOptions?: IL2BookOptions | null;
  }) {
    const payload = buildL2BookSnapshotCachePayload({
      data,
      activeBookCoin,
      activeOptions,
    });
    if (!payload) {
      return;
    }

    const targetKey = getL2BookSnapshotTargetKey(payload);
    const updatedAt = Date.now();
    this._l2BookSnapshotMemoryCache.set(targetKey, {
      data: payload.data,
      updatedAt,
      nSigFigs: payload.nSigFigs,
      mantissa: payload.mantissa,
    });
    this._pendingL2BookSnapshotCache.set(targetKey, payload);

    const elapsed = updatedAt - this._lastL2BookSnapshotCacheWriteAt;
    if (elapsed >= PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS) {
      this.flushPendingL2BookSnapshotCache();
      return;
    }

    if (this._l2BookSnapshotCacheTimer) {
      return;
    }

    this._l2BookSnapshotCacheTimer = setTimeout(() => {
      this._l2BookSnapshotCacheTimer = null;
      this.flushPendingL2BookSnapshotCache();
    }, PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS - elapsed);
  }

  private _limitPerpsAccountDisplaySnapshotEntries<
    T extends { updatedAt: number },
  >(entries: Record<string, T>): Record<string, T> {
    return Object.fromEntries(
      Object.entries(entries)
        .toSorted((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, PERPS_ACCOUNT_DISPLAY_SNAPSHOT_MAX_ENTRIES),
    );
  }

  private _shouldWriteAccountDisplayCache({
    accountAddress,
    type,
    isPartial,
    hasOutcomeBalances,
  }: {
    accountAddress: string;
    type: IPerpsAccountDisplayCacheWriteType;
    isPartial?: boolean;
    hasOutcomeBalances?: boolean;
  }) {
    const normalized = accountAddress.toLowerCase();
    const now = Date.now();
    const writeState = this._lastAccountDisplayCacheWrites[normalized] ?? {};
    const lastWrite = writeState[type];
    // Persist changes that affect the account entry even inside the write interval.
    const completenessChanged =
      isPartial !== undefined && lastWrite?.isPartial !== isPartial;
    if (
      !completenessChanged &&
      lastWrite?.hasOutcomeBalances === hasOutcomeBalances &&
      !shouldWritePerpsAccountDisplayCache({
        lastWriteAt: lastWrite?.updatedAt,
        now,
      })
    ) {
      return false;
    }
    writeState[type] = { updatedAt: now, isPartial, hasOutcomeBalances };
    this._lastAccountDisplayCacheWrites[normalized] = writeState;
    return true;
  }

  async writePerpsAccountDisplaySnapshot({
    accountAddress,
  }: {
    accountAddress: string;
  }) {
    const targetAddress = accountAddress.toLowerCase();
    const now = Date.now();
    const activeAccount = await perpsActiveAccountAtom.get();
    if (
      !activeAccount.accountAddress ||
      activeAccount.accountAddress.toLowerCase() !== targetAddress
    ) {
      return;
    }

    const computedValue = await perpsComputedAccountValueAtom.get();
    // The equity read can resolve after a different account has been selected.
    if ((await perpsActiveAccountAtom.get()) !== activeAccount) return;
    const activeAssetData = await perpsActiveAssetDataAtom.get();
    const availableToTrade =
      activeAssetData?.accountAddress?.toLowerCase() === targetAddress
        ? getPerpsActiveAssetAvailableToTradeDisplay(activeAssetData)
        : undefined;
    const activeAsset =
      activeAssetData?.accountAddress?.toLowerCase() === targetAddress &&
      activeAssetData.coin
        ? {
            coin: activeAssetData.coin,
            leverage: activeAssetData.leverage,
            updatedAt: now,
          }
        : undefined;
    const shouldUseComputedValue =
      computedValue?.isLoading === false &&
      computedValue.accountValue !== undefined;
    const displaySnapshot = await perpsAccountDisplaySnapshotAtom.get();
    const prevEntries = displaySnapshot?.entries ?? {};
    const prevEntry = prevEntries[targetAddress];
    const cachedAccountValue =
      typeof prevEntry?.hasOutcomeBalances === 'boolean'
        ? prevEntry.accountValue
        : undefined;
    const nextEntry = {
      account: activeAccount,
      accountValue: shouldUseComputedValue
        ? computedValue.accountValue
        : cachedAccountValue,
      hasOutcomeBalances: shouldUseComputedValue
        ? (computedValue.hasOutcomeBalances ?? false)
        : prevEntry?.hasOutcomeBalances,
      withdrawable: shouldUseComputedValue
        ? computedValue.withdrawable
        : prevEntry?.withdrawable,
      activeAsset: activeAsset ?? prevEntry?.activeAsset,
      availableToTrade: availableToTrade ?? prevEntry?.availableToTrade,
      updatedAt: now,
    };
    if (
      !nextEntry.accountValue &&
      !nextEntry.availableToTrade &&
      !nextEntry.activeAsset
    ) {
      return;
    }
    if (
      !this._shouldWriteAccountDisplayCache({
        accountAddress: targetAddress,
        type: 'snapshot',
        isPartial: nextEntry.accountValue === undefined,
        hasOutcomeBalances: nextEntry.hasOutcomeBalances,
      })
    ) {
      return;
    }
    if (
      prevEntry &&
      now - prevEntry.updatedAt <
        PERPS_ACCOUNT_DISPLAY_CACHE_UNCHANGED_REFRESH_MS &&
      // Cold start falls back to the newest entry of an account before its
      // address is known, and an external wallet swaps addresses under one
      // account id: an entry that lost that spot must be rewritten.
      Object.values(prevEntries).every(
        (entry) => entry.updatedAt <= prevEntry.updatedAt,
      ) &&
      isSamePerpsAccountDisplaySnapshotEntry(prevEntry, nextEntry)
    ) {
      // Every bg write is broadcast to main, which re-renders every snapshot
      // subscriber; only refresh an unchanged entry's timestamps now and then.
      return;
    }

    await perpsAccountDisplaySnapshotAtom.set((prev) => {
      const latestEntries = prev?.entries ?? {};
      return {
        entries: this._limitPerpsAccountDisplaySnapshotEntries({
          ...latestEntries,
          [targetAddress]: nextEntry,
        }),
      };
    });
  }

  async hydratePerpsAccountDisplayCache(
    accountAddress: string,
    shouldApply: () => boolean = () => true,
  ) {
    const normalized = accountAddress.toLowerCase();
    const targetAddress = normalized as IHex;
    const now = Date.now();
    let summaryHit = false;
    let summaryAgeMs: number | undefined;
    let spotHit = false;
    let spotAgeMs: number | undefined;
    let abstractionHit = false;

    const cachedAbstraction =
      await this.backgroundApi.simpleDb.perp.getUserAbstractionMode(
        accountAddress,
      );
    if (!shouldApply()) {
      return;
    }
    if (cachedAbstraction) {
      await perpsAbstractionModeAtom.set((prev) => {
        if (!shouldApply()) {
          return prev;
        }
        abstractionHit = true;
        return {
          accountAddress: targetAddress,
          mode: cachedAbstraction as EHyperLiquidAbstractionMode,
          source: 'cache',
        };
      });
    }
    if (!shouldApply()) {
      return;
    }

    const cache =
      await this.backgroundApi.simpleDb.perp.getPerpsAccountDisplayCache(
        accountAddress,
      );
    if (!shouldApply()) {
      return;
    }

    if (cache) {
      const summary = cache.summary;
      if (
        summary?.data &&
        summary.data.accountAddress?.toLowerCase() === normalized &&
        now - summary.updatedAt <= PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS
      ) {
        await perpsActiveAccountSummaryAtom.set((prev) => {
          if (!shouldApply()) {
            return prev;
          }
          summaryHit = true;
          summaryAgeMs = now - summary.updatedAt;
          return {
            ...summary.data,
            accountAddress: targetAddress,
            isDisplayCache: true,
          };
        });
      }
      if (!shouldApply()) {
        return;
      }

      const spot = cache.spotBalances;
      if (
        spot?.data?.usesSpotMarks &&
        spot.data.accountAddress.toLowerCase() === normalized &&
        spot.data.spotTotalUsd !== undefined &&
        now - spot.updatedAt <= PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS
      ) {
        await perpsSpotBalancesAtom.set((prev) => {
          if (!shouldApply()) {
            return prev;
          }
          spotHit = true;
          spotAgeMs = now - spot.updatedAt;
          return {
            accountAddress: targetAddress,
            balances: spot.data.balances,
            isDisplayCache: true,
            spotTotalUsd: spot.data.spotTotalUsd,
            spotTokenTotalUsd:
              spot.data.spotTokenTotalUsd ??
              (hasSpotOutcomeBalances(spot.data.balances)
                ? undefined
                : spot.data.spotTotalUsd),
          };
        });
      }
    }

    markPerpsColdStartPerf('service_account_display_cache_hydrate', {
      addressTail: normalized.slice(-6),
      cacheEntryExists: Boolean(cache),
      summaryHit,
      summaryAgeMs,
      spotHit,
      spotAgeMs,
      abstractionHit,
    });
  }

  async writePerpsAccountDisplaySummary(
    summary: IPerpsActiveAccountSummaryAtom,
  ) {
    const summaryAddress = summary?.accountAddress?.toLowerCase();
    const data = buildAccountDisplaySummaryCache(summary);
    if (!data || !summaryAddress) {
      return;
    }
    const activeAccount = await perpsActiveAccountAtom.get();
    if (activeAccount?.accountAddress?.toLowerCase() !== summaryAddress) {
      return;
    }
    if (
      !this._shouldWriteAccountDisplayCache({
        accountAddress: summaryAddress,
        type: 'summary',
        isPartial: data.usdcWithdrawable === undefined,
      })
    ) {
      return;
    }
    await this.backgroundApi.simpleDb.perp.setPerpsAccountDisplaySummary({
      accountAddress: summaryAddress,
      data,
    });
  }

  async writePerpsAccountDisplaySpotBalances({
    accountAddress,
    balances,
    spotTotalUsd,
    spotTokenTotalUsd,
  }: {
    accountAddress: string;
    balances: ISpotBalanceItem[];
    spotTotalUsd: string;
    spotTokenTotalUsd: string;
  }) {
    const data: IPerpsAccountDisplayCacheSpotBalances = {
      accountAddress,
      balances,
      spotTotalUsd,
      spotTokenTotalUsd,
      usesSpotMarks: true,
    };
    if (
      !this._shouldWriteAccountDisplayCache({
        accountAddress,
        type: 'spotBalances',
        hasOutcomeBalances: hasSpotOutcomeBalances(balances),
      })
    ) {
      return;
    }
    await this.backgroundApi.simpleDb.perp.setPerpsAccountDisplaySpotBalances({
      accountAddress,
      data,
    });
  }
}
