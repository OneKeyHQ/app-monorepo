import { isEqual } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  HYPERLIQUID_AGENT_TTL_DEFAULT,
  HYPERLIQUID_REFERRAL_CODE,
} from '@onekeyhq/shared/src/consts/perp';
import {
  PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
  PERPS_ACCOUNT_DISPLAY_CACHE_UNCHANGED_REFRESH_MS,
  PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_ENTRIES,
  PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
} from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IPerpSplitStorageFailure } from '@onekeyhq/shared/src/logger/scopes/perp/scenes/common';
import {
  isPerpsPerfCensusEnabled,
  recordPerpsCensus,
  startPerpsCensusTimer,
} from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import type { IHyperliquidPortfolioSnapshot } from '@onekeyhq/shared/types/hyperliquid/portfolio';
import type {
  IBook,
  IMarginTableMap as IMarginTablesMap,
  IPerpsUniverse,
  ISpotToken,
  ISpotUniverse,
  IWsActiveAssetCtx,
  IWsAllDexsAssetCtxs,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  IHyperLiquidErrorLocaleItem,
  IPerpOrderBookTickOptionPersist,
  IPerpsAssetMetaMap,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { SimpleDbEntityBase } from '../base/SimpleDbEntityBase';

import {
  clearPerpSplitStores,
  hasPerpSplitFields,
  isCurrentPerpsPortfolioSnapshot,
  isSameShallow,
  limitPerpMarketSnapshots,
  loadPerpSplitData,
  partitionPerpData,
  perpAccountCacheRemoval,
  persistPerpSplitDiff,
  restorePerpSplitData,
  selectUnconfirmedPerpLegacyData,
} from './perpSplitStorage/perpSplitStorage';
import {
  discardPendingPerpSplitPrefix,
  flushPerpSplitStores,
  getPerpSplitRevision,
  getPerpSplitStores,
  isPerpSplitHydrationPending,
  preparePerpSplitStores,
} from './perpSplitStorage/perpSplitStores';

import type {
  IPerpSplitFallback,
  IPerpSplitRemoval,
} from './perpSplitStorage/perpSplitStorage';
import type { IPerpDynamicTab } from '../../../services/ServiceWebviewPerp';

export type IHyperliquidCustomSettings = {
  hideNavBar?: boolean;
  hideNavBarConnectButton?: boolean;
  hideNotOneKeyWalletConnectButton?: boolean;
  skipOrderConfirm?: boolean;
};
export type IPerpsActiveAssetCtxSnapshotCacheEntry = {
  data: IWsActiveAssetCtx;
  updatedAt: number;
};

export type IPerpsL2BookSnapshotCacheEntry = {
  data: IBook;
  updatedAt: number;
  nSigFigs?: number | null;
  mantissa?: number | null;
};

export type IPerpsAllDexsAssetCtxsSnapshotCacheEntry = {
  data: IWsAllDexsAssetCtxs;
  updatedAt: number;
};

// Per-account display cache (used only to stabilize the first frame on
// Perps cold start; never authoritative for trade permissions or risk). The
// types intentionally mirror the atom shapes structurally so the service
// layer can hydrate atoms without conversion. We keep them defined locally
// in this entity to avoid creating an import edge from simpledb to jotai
// atoms.
export interface IPerpsAccountDisplayCacheSummary {
  accountAddress: string | undefined;
  accountValue: string | undefined;
  totalMarginUsed: string | undefined;
  crossAccountValue: string | undefined;
  crossMaintenanceMarginUsed: string | undefined;
  isolatedMarginUsed: string | undefined;
  totalNtlPos: string | undefined;
  totalRawUsd: string | undefined;
  withdrawable: string | undefined;
  usdcWithdrawable?: string;
  totalUnrealizedPnl: string | undefined;
}

export interface IPerpsAccountDisplayCacheSpotBalanceItem {
  coin: string;
  token?: number;
  total: string;
  hold: string;
  entryNtl: string;
}

export interface IPerpsAccountDisplayCacheSpotBalances {
  accountAddress: string;
  balances: IPerpsAccountDisplayCacheSpotBalanceItem[];
  spotTotalUsd: string | undefined;
  usesSpotMarks?: true;
  spotTokenTotalUsd?: string;
}

export interface IPerpsAccountDisplayCacheEntry {
  accountAddress: string;
  updatedAt: number;
  summary?: {
    updatedAt: number;
    data: IPerpsAccountDisplayCacheSummary;
  };
  spotBalances?: {
    updatedAt: number;
    data: IPerpsAccountDisplayCacheSpotBalances;
  };
}

export interface IPerpsDepositTokenListCacheToken {
  networkId: string;
  contractAddress: string;
  name: string;
  symbol: string;
  decimals: number;
  networkLogoURI: string;
  price?: string;
  balanceParsed?: string;
  fiatValue?: string;
  isNative?: boolean;
  logoURI?: string;
}

export interface IPerpsDepositTokenListCacheEntry {
  cacheKey: string;
  ownerKey?: string;
  updatedAt: number;
  tokens: IPerpsDepositTokenListCacheToken[];
  tokensByNetwork: Record<string, IPerpsDepositTokenListCacheToken[]>;
}

export interface ISimpleDbPerpData {
  hyperliquidBuilderAddress?: string;
  hyperliquidMaxBuilderFee?: number;
  hyperliquidCustomSettings?: IHyperliquidCustomSettings;
  hyperliquidCustomLocalStorage?: Record<string, any>;
  hyperliquidCustomLocalStorageV2?: Record<
    string,
    {
      value: any;
      skipIfExists?: boolean;
    }
  >;
  hyperliquidCurrentToken?: string;
  hyperliquidOrderBookTickOptions?: Record<
    string,
    IPerpOrderBookTickOptionPersist
  >;
  tradingUniverse?: IPerpsUniverse[] | undefined; // legacy single-dex
  marginTablesMap?: IMarginTablesMap; // legacy single-dex
  tradingUniverses?: IPerpsUniverse[][]; // multi-dex
  tradingUniversesUpdatedAt?: number;
  marginTablesMapList?: Array<IMarginTablesMap | undefined>;
  agentTTL?: number; // in milliseconds
  referralCode?: string;
  configVersion?: string;
  tradingviewDisplayPriceScale?: Record<string, number>; // decimal places for price display in tradingview chart
  hyperliquidTermsAccepted?: boolean; // Legacy, migrated to perpsUserConfigPersistAtom.
  perpOrderOpenFlags?: Record<string, boolean>; // user address -> whether orderOpen has succeeded
  hyperliquidErrorLocales?: IHyperLiquidErrorLocaleItem[];
  dexAbstractionEnabledUsers?: Record<string, boolean>; // user address -> HIP-3 DEX abstraction enabled status
  abstractionModeUsers?: Record<string, string>; // user address -> EHyperLiquidAbstractionMode
  referralBannerSnoozedUntil?: Record<string, number>; // user address -> timestamp until which the banner is snoozed
  referralBannerCache?: Record<
    string,
    {
      shouldShow: boolean;
      reason: string;
      cachedAt: number;
    }
  >; // user address -> cached eligibility result
  tokenSearchAliases?: ITokenSearchAliases; // token search aliases from server
  tokenSelectorTabs?: IPerpDynamicTab[]; // dynamic token selector tabs from server
  perpsAssetMetaMap?: IPerpsAssetMetaMap; // perps asset metadata map from server
  spotTokens?: ISpotToken[]; // all spot tokens metadata
  spotUniverses?: ISpotUniverse[]; // spot trading pairs with resolved names
  activeAssetCtxSnapshotCache?: Record<
    string,
    IPerpsActiveAssetCtxSnapshotCacheEntry
  >;
  l2BookSnapshotCache?: Record<string, IPerpsL2BookSnapshotCacheEntry>;
  allDexsAssetCtxsSnapshotCache?: IPerpsAllDexsAssetCtxsSnapshotCacheEntry;
  // Per-account display cache keyed by normalized (lowercase) EVM address.
  // Stores last-known account value inputs so the Perps tab can render a
  // stable first frame on cold start. Trading status is intentionally not
  // cached here because status atoms are used by the order guard path.
  perpsAccountDisplayCacheByAddress?: Record<
    string,
    IPerpsAccountDisplayCacheEntry
  >;
  // Home Perps tab source; keyed by normalized (lowercase) EVM address.
  hyperliquidPortfolioSnapshotByAddress?: Record<
    string,
    IHyperliquidPortfolioSnapshot
  >;
  perpsDepositTokenListCache?: Record<string, IPerpsDepositTokenListCacheEntry>;
}

export { isCurrentPerpsPortfolioSnapshot } from './perpSplitStorage/perpSplitStorage';

type IStoredPerpData = ISimpleDbPerpData & {
  perpSplitFallback?: IPerpSplitFallback;
};

function mergePerpSplitRemovals(removals: (IPerpSplitRemoval | undefined)[]) {
  const entries = new Map<string, IPerpSplitRemoval>();
  for (const entry of removals) {
    if (entry) {
      entries.set(
        `${entry.store}:${entry.key}:${entry.component ?? ''}`,
        entry,
      );
    }
  }
  return [...entries.values()];
}

export class SimpleDbEntityPerp extends SimpleDbEntityBase<IStoredPerpData> {
  entityName = 'perp';

  override enableCache = true;

  protected override readonly enableReferenceEqualityWriteSkip = true;

  private readonly splitStores = getPerpSplitStores();

  private splitState:
    | {
        revision: number;
        data: Partial<ISimpleDbPerpData>;
        retry?: boolean;
        marketEvictions?: ReadonlySet<string>;
      }
    | undefined;

  private splitRetryTask: Promise<void> | undefined;

  private readonly reportedStorageFailures = new Set<
    IPerpSplitStorageFailure['stage']
  >();

  private splitRetryAfter = 0;

  private restoreSplit(
    persisted: Partial<ISimpleDbPerpData>,
    legacy: Partial<ISimpleDbPerpData>,
    fallback: IPerpSplitFallback | undefined,
    marketEvictions: Set<string>,
  ): Partial<ISimpleDbPerpData> {
    if (fallback || (platformEnv.isNative && hasPerpSplitFields(legacy))) {
      return restorePerpSplitData(
        persisted,
        legacy,
        fallback,
        platformEnv.isNative ? marketEvictions : undefined,
      );
    }
    const data = { ...persisted, ...legacy };
    if (platformEnv.isNative) {
      limitPerpMarketSnapshots(data, marketEvictions);
    }
    return data;
  }

  private composeWithSplit(
    raw: IStoredPerpData | null | undefined,
  ): ISimpleDbPerpData | null | undefined {
    const { core, split: legacy } = partitionPerpData(raw);
    const revision = getPerpSplitRevision();
    if (this.splitState?.revision !== revision) {
      const marketEvictions = new Set<string>();
      const data = this.restoreSplit(
        loadPerpSplitData<ISimpleDbPerpData>(this.splitStores),
        legacy,
        raw?.perpSplitFallback,
        marketEvictions,
      );
      this.splitState = {
        revision,
        data,
        retry: marketEvictions.size > 0,
        marketEvictions,
      };
    }
    const split = this.splitState.data;
    if (!raw && !hasPerpSplitFields(split)) {
      return raw;
    }
    const { perpSplitFallback, ...settings } = core ?? {};
    return { ...settings, ...split };
  }

  private reportStorageFailure(failure: IPerpSplitStorageFailure) {
    this.splitRetryAfter = Date.now() + 3000;
    if (!this.reportedStorageFailures.has(failure.stage)) {
      this.reportedStorageFailures.add(failure.stage);
      try {
        defaultLogger.perp.common.perpSplitStorageFailed(failure);
      } catch {
        // Diagnostics must not change the storage result.
      }
    }
  }

  private _isCacheEntryFresh(updatedAt: number | undefined, maxAgeMs: number) {
    if (!updatedAt || maxAgeMs <= 0) {
      return false;
    }
    return Date.now() - updatedAt <= maxAgeMs;
  }

  private _getL2BookSnapshotCacheKey({
    coin,
    nSigFigs,
    mantissa,
  }: {
    coin: string;
    nSigFigs?: number | null;
    mantissa?: number | null;
  }) {
    return [coin, nSigFigs ?? '', mantissa ?? ''].join(':');
  }

  private _limitSnapshotCacheEntries<T extends { updatedAt: number }>(
    entries: Record<string, T>,
    limit = PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
  ): Record<string, T> {
    return Object.fromEntries(
      Object.entries(entries)
        .toSorted((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, limit),
    );
  }

  @backgroundMethod()
  async isFirstPerpOrderOpen(userAddress: string): Promise<boolean> {
    const key = userAddress.toLowerCase();
    if (!key) {
      return true;
    }
    const config = await this.getPerpData();
    return !config.perpOrderOpenFlags?.[key];
  }

  @backgroundMethod()
  async markPerpOrderOpen(userAddress: string) {
    const key = userAddress.toLowerCase();
    if (!key) {
      return;
    }
    await this.setPerpData(
      (prevConfig): ISimpleDbPerpData => ({
        ...prevConfig,
        perpOrderOpenFlags: {
          ...prevConfig?.perpOrderOpenFlags,
          [key]: true,
        },
      }),
    );
  }

  @backgroundMethod()
  async getPerpData(): Promise<ISimpleDbPerpData> {
    await preparePerpSplitStores();
    let generation: number;
    let raw: IStoredPerpData | null | undefined;
    let config: ISimpleDbPerpData | null | undefined;
    do {
      generation = this.clearGeneration;
      // The base can return a read that started before a clear. Perps must
      // reread it before composing or migrating the split namespaces.
      // eslint-disable-next-line no-await-in-loop
      raw = await this.getRawData();
      if (generation === this.clearGeneration) {
        if (
          this.splitState &&
          this.splitState.revision !== getPerpSplitRevision()
        ) {
          // A setter may still be publishing a fallback for the partial view.
          // Refresh from the current core after that setter leaves the mutex.
          // eslint-disable-next-line no-await-in-loop
          const refreshed = await this.mutex.runExclusive(async () => {
            const latest = await this.getRawData();
            return { raw: latest, config: this.composeWithSplit(latest) };
          });
          ({ raw, config } = refreshed);
        } else {
          config = this.composeWithSplit(raw);
        }
      }
    } while (generation !== this.clearGeneration);
    if (
      (hasPerpSplitFields(raw) ||
        raw?.perpSplitFallback ||
        this.splitState?.retry) &&
      !this.splitRetryTask &&
      !isPerpSplitHydrationPending() &&
      Date.now() >= this.splitRetryAfter
    ) {
      this.splitRetryTask = this.persistPerpData((prev) => prev ?? {}, {
        generation,
      })
        .catch(() => undefined)
        .finally(() => {
          this.splitRetryTask = undefined;
        });
    }
    const result = config || {
      tradingUniverse: [],
    };
    result.agentTTL = result.agentTTL ?? HYPERLIQUID_AGENT_TTL_DEFAULT;
    result.referralCode = result.referralCode ?? HYPERLIQUID_REFERRAL_CODE;
    result.hyperliquidCustomSettings = result.hyperliquidCustomSettings ?? {
      skipOrderConfirm: false,
    };
    return result;
  }

  @backgroundMethod()
  async setPerpData(
    // Return undefined for "no change": the comparison then runs under the
    // entity lock and the call ends without a split commit, so a failing
    // migration keeps retrying only on the throttled read path.
    setFn: (
      prevConfig: ISimpleDbPerpData | null | undefined,
    ) => ISimpleDbPerpData | undefined,
  ) {
    if (isPerpsPerfCensusEnabled()) {
      // Attribute each whole-entity rewrite to the public setter that asked.
      const caller =
        new Error().stack
          ?.split('\n')
          .map((line) => /at (?:\S+\.)?(set\w+|update\w+)/.exec(line)?.[1])
          .find(
            (name) => name && name !== 'setPerpData' && name !== 'setRawData',
          ) ?? 'unknown';
      recordPerpsCensus(`bg.simpledb.perp.caller.${caller}`);
    }
    await this.persistPerpData(setFn);
  }

  private async persistPerpData(
    setFn: (
      prevConfig: ISimpleDbPerpData | null | undefined,
    ) => ISimpleDbPerpData | undefined,
    {
      generation,
      removal,
    }: { generation?: number; removal?: IPerpSplitRemoval } = {},
  ) {
    const stores = this.splitStores;
    await preparePerpSplitStores();
    let nextState: typeof this.splitState;
    let commitError: OneKeyLocalError | undefined;
    // The read, builder and split commit share the clear mutex.
    const build = async (raw: IStoredPerpData | null | undefined) => {
      if (generation !== undefined && generation !== this.clearGeneration) {
        return undefined;
      }
      const { core: prevCore, split: legacy } = partitionPerpData(raw);
      const { perpSplitFallback: fallback, ...settings } = prevCore ?? {};
      const migrating = hasPerpSplitFields(legacy) || !!fallback;
      const revision = getPerpSplitRevision();
      const current =
        this.splitState?.revision === revision ? this.splitState : undefined;
      // The desired view may contain a legacy fallback or a rejected update.
      // Read the storage baseline once, then reuse it to compose a cold view.
      const persisted =
        migrating || current?.retry || !current
          ? loadPerpSplitData<ISimpleDbPerpData>(stores)
          : current.data;
      const marketEvictions = new Set(current?.marketEvictions);
      const prevSplit =
        current?.data ??
        this.restoreSplit(persisted, legacy, fallback, marketEvictions);
      const prevFull =
        raw || hasPerpSplitFields(prevSplit)
          ? { ...settings, ...prevSplit }
          : raw;
      const nextFull = setFn(prevFull);
      if (nextFull === undefined) {
        return undefined;
      }
      const { core, split: nextSplit } = partitionPerpData(nextFull);
      if (platformEnv.isNative) {
        limitPerpMarketSnapshots(nextSplit, marketEvictions);
      }
      const nextCore = core ?? {};
      const pendingHydration = isPerpSplitHydrationPending();
      if (removal?.prefix) {
        discardPendingPerpSplitPrefix(removal.store, removal.key);
      }
      const stopTimer = startPerpsCensusTimer('bg.perpSplit.writeMs');
      const result = persistPerpSplitDiff(stores, persisted, nextSplit, {
        requireConfirmation: migrating || pendingHydration,
        retryUnconfirmed: current?.retry,
        previousDesired: migrating && pendingHydration ? prevSplit : undefined,
        explicitRemoval: removal,
        pendingRemovals: fallback?.removals,
        deferCompositeWrites: pendingHydration,
        allowPartialWrites: platformEnv.isNative && migrating,
        marketEvictions,
      });
      stopTimer();
      const {
        writes,
        removals,
        accepted,
        deferred,
        failures,
        failedRemovals,
        committedComponentRemovals,
        unconfirmedMarketEvictions,
      } = result;
      for (const stage of failures) {
        this.reportStorageFailure(
          stage === 'splitManifestUnconfirmed'
            ? { stage, errorName: 'MissingRecord' }
            : { stage, errorName: 'CommitRejected' },
        );
      }
      if (isPerpsPerfCensusEnabled()) {
        writes.forEach(({ store, key, value }) => {
          recordPerpsCensus(
            `bg.perpSplit.${store}.${key.split('/')[0]}.writeChars`,
            JSON.stringify(value)?.length ?? 0,
          );
        });
      }
      const needsFlush =
        !pendingHydration &&
        (migrating ||
          !!removal ||
          removals.length > 0 ||
          committedComponentRemovals.length > 0);
      const flushed =
        !needsFlush ||
        (accepted &&
          (await flushPerpSplitStores(migrating ? undefined : removal?.store)));
      if (needsFlush && accepted && !flushed) {
        this.reportStorageFailure({
          stage: 'splitFlushFailed',
          errorName: 'FlushFailed',
        });
      }
      const confirmed =
        accepted && flushed && revision === getPerpSplitRevision();
      if (
        removal &&
        (failures.has('splitRemovalRejected') ||
          (!pendingHydration && !confirmed))
      ) {
        commitError = new OneKeyLocalError(
          'Unable to confirm Perps cache removal',
        );
      } else if (
        platformEnv.isNative &&
        !confirmed &&
        !isEqual(prevSplit, nextSplit)
      ) {
        // A core-only change may succeed independently of an incidental
        // migration failure. Reject a new snapshot that did not reach MMKV.
        commitError = new OneKeyLocalError(
          'Unable to persist Perps cache update',
        );
      }
      nextState = {
        revision,
        data: nextSplit,
        retry: !confirmed,
        marketEvictions: unconfirmedMarketEvictions,
      };

      if (
        confirmed &&
        (!pendingHydration || (!migrating && !deferred && !removal))
      ) {
        // Only split fields changed, so keep the core reference and skip its write.
        return raw && isSameShallow(raw, nextCore) ? raw : nextCore;
      }

      if (platformEnv.isNative || (!pendingHydration && !migrating)) {
        // Native confirmations cover synchronous commits. Keep only the
        // original payloads that still lack confirmation, plus tombstones.
        const retainedLegacy = selectUnconfirmedPerpLegacyData(
          legacy,
          nextSplit,
          result.unconfirmedWrites,
          unconfirmedMarketEvictions,
        );
        const deleted =
          platformEnv.isNative || flushed
            ? failedRemovals
            : [...failedRemovals, ...removals, ...committedComponentRemovals];
        const retained = { ...nextCore, ...retainedLegacy };
        if (deleted.length) {
          const next = {
            ...retained,
            perpSplitFallback: {
              complete: false,
              removals: mergePerpSplitRemovals(deleted),
            },
          };
          return raw && isEqual(raw, next) ? raw : next;
        }
        return raw && isEqual(raw, retained) ? raw : retained;
      }

      // Web must keep deferred composites until the IndexedDB view is merged.
      const full = { ...nextCore, ...nextSplit };
      if (
        raw &&
        !fallback &&
        !removals.length &&
        !removal &&
        isSameShallow(raw, full)
      ) {
        return raw;
      }
      return {
        ...full,
        perpSplitFallback: {
          complete: !pendingHydration || fallback?.complete === true,
          removals: mergePerpSplitRemovals(
            pendingHydration
              ? [...(fallback?.removals ?? []), ...removals, removal]
              : removals,
          ),
        },
      };
    };
    try {
      await this.setRawDataWithCommitGuard(build, undefined, () => {
        // A rejected fallback must not make an identical account update skip its retry.
        if (nextState) this.splitState = nextState;
      });
    } catch (error) {
      if (nextState) {
        this.reportStorageFailure({
          stage: 'coreWriteFailed',
          errorName: 'WriteFailed',
        });
      }
      throw error;
    }
    if (commitError) throw commitError;
  }

  protected override async onClearRawDataLocked(): Promise<void> {
    this.splitState = undefined;
    const cleared = clearPerpSplitStores(this.splitStores);
    const durable = await flushPerpSplitStores();
    if (!cleared) {
      this.reportStorageFailure({
        stage: 'splitRemovalRejected',
        errorName: 'CommitRejected',
      });
    }
    if (!durable) {
      this.reportStorageFailure({
        stage: 'splitFlushFailed',
        errorName: 'FlushFailed',
      });
    }
    if (!cleared || !durable) {
      throw new OneKeyLocalError('Unable to confirm Perps cache removal');
    }
  }

  @backgroundMethod()
  async getTradingUniverse(): Promise<{
    universesByDex: IPerpsUniverse[][];
    marginTablesMapByDex: Array<IMarginTablesMap | undefined>;
    updatedAt?: number;
  }> {
    const config = await this.getPerpData();
    const tradingUniverses = config.tradingUniverses;
    let universesByDex: IPerpsUniverse[][] = [];
    if (Array.isArray(tradingUniverses) && tradingUniverses.length > 0) {
      universesByDex = !Array.isArray(tradingUniverses[0] as unknown)
        ? [tradingUniverses as unknown as IPerpsUniverse[]]
        : tradingUniverses;
    } else if (
      Array.isArray(config.tradingUniverse) &&
      config.tradingUniverse.length > 0
    ) {
      universesByDex = [config.tradingUniverse];
    }

    let marginTablesMapByDex: Array<IMarginTablesMap | undefined> = [];
    if (
      Array.isArray(config.marginTablesMapList) &&
      config.marginTablesMapList.length > 0
    ) {
      marginTablesMapByDex = config.marginTablesMapList;
    } else if (config.marginTablesMap) {
      marginTablesMapByDex = [config.marginTablesMap];
    }

    return {
      universesByDex,
      marginTablesMapByDex,
      updatedAt: config.tradingUniversesUpdatedAt,
    };
  }

  @backgroundMethod()
  async setTradingUniverse({
    universes,
    marginTablesMapList,
  }: {
    universes: IPerpsUniverse[][];
    marginTablesMapList: Array<IMarginTablesMap | undefined>;
  }) {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        marginTablesMapList,
        marginTablesMap: marginTablesMapList?.[0],
        tradingUniverses: universes,
        tradingUniverse: universes?.[0],
        tradingUniversesUpdatedAt: Date.now(),
      }),
    );
  }

  @backgroundMethod()
  async getActiveAssetCtxSnapshotCache({
    coin,
    maxAgeMs,
  }: {
    coin: string;
    maxAgeMs: number;
  }): Promise<IPerpsActiveAssetCtxSnapshotCacheEntry | undefined> {
    const config = await this.getPerpData();
    const entry = config.activeAssetCtxSnapshotCache?.[coin];
    if (!this._isCacheEntryFresh(entry?.updatedAt, maxAgeMs)) {
      return undefined;
    }
    return entry;
  }

  @backgroundMethod()
  async setActiveAssetCtxSnapshotCache(data: IWsActiveAssetCtx) {
    if (!data?.coin) {
      return;
    }
    await this.setPerpData((prev): ISimpleDbPerpData => {
      const nextCache = {
        ...prev?.activeAssetCtxSnapshotCache,
        [data.coin]: {
          data,
          updatedAt: Date.now(),
        },
      };
      return {
        ...prev,
        activeAssetCtxSnapshotCache: platformEnv.isNative
          ? nextCache
          : this._limitSnapshotCacheEntries(nextCache),
      };
    });
  }

  @backgroundMethod()
  async getL2BookSnapshotCache({
    coin,
    nSigFigs,
    mantissa,
    maxAgeMs,
  }: {
    coin: string;
    nSigFigs?: number | null;
    mantissa?: number | null;
    maxAgeMs: number;
  }): Promise<IPerpsL2BookSnapshotCacheEntry | undefined> {
    const config = await this.getPerpData();
    const key = this._getL2BookSnapshotCacheKey({
      coin,
      nSigFigs,
      mantissa,
    });
    const entry = config.l2BookSnapshotCache?.[key];
    if (!this._isCacheEntryFresh(entry?.updatedAt, maxAgeMs)) {
      return undefined;
    }
    return entry;
  }

  @backgroundMethod()
  async setL2BookSnapshotCache({
    coin,
    nSigFigs,
    mantissa,
    data,
  }: {
    coin: string;
    nSigFigs?: number | null;
    mantissa?: number | null;
    data: IBook;
  }) {
    await this.setL2BookSnapshotCaches([{ coin, nSigFigs, mantissa, data }]);
  }

  @backgroundMethod()
  async setL2BookSnapshotCaches(
    snapshots: Array<{
      coin: string;
      nSigFigs?: number | null;
      mantissa?: number | null;
      data: IBook;
    }>,
  ) {
    const validSnapshots = snapshots.filter(
      (snapshot) => snapshot.coin && snapshot.data,
    );
    if (validSnapshots.length === 0) {
      return;
    }
    await this.setPerpData((prev): ISimpleDbPerpData => {
      const updatedAt = Date.now();
      const nextCache = { ...prev?.l2BookSnapshotCache };
      validSnapshots.forEach(({ coin, nSigFigs, mantissa, data }) => {
        const key = this._getL2BookSnapshotCacheKey({
          coin,
          nSigFigs,
          mantissa,
        });
        nextCache[key] = {
          data,
          updatedAt,
          nSigFigs,
          mantissa,
        };
      });
      return {
        ...prev,
        l2BookSnapshotCache: platformEnv.isNative
          ? nextCache
          : this._limitSnapshotCacheEntries(nextCache),
      };
    });
  }

  @backgroundMethod()
  async getAllDexsAssetCtxsSnapshotCache({
    maxAgeMs,
  }: {
    maxAgeMs: number;
  }): Promise<IPerpsAllDexsAssetCtxsSnapshotCacheEntry | undefined> {
    const config = await this.getPerpData();
    const entry = config.allDexsAssetCtxsSnapshotCache;
    if (!this._isCacheEntryFresh(entry?.updatedAt, maxAgeMs)) {
      return undefined;
    }
    return entry;
  }

  @backgroundMethod()
  async setAllDexsAssetCtxsSnapshotCache(data: IWsAllDexsAssetCtxs) {
    const ctxCount =
      data?.ctxs?.reduce((sum, [, ctxs]) => sum + (ctxs?.length ?? 0), 0) ?? 0;
    if (ctxCount <= 0) {
      return;
    }
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        allDexsAssetCtxsSnapshotCache: {
          data,
          updatedAt: Date.now(),
        },
      }),
    );
  }

  @backgroundMethod()
  async getExpectBuilderAddress(): Promise<string | undefined> {
    const config = await this.getPerpData();
    return config.hyperliquidBuilderAddress;
  }

  @backgroundMethod()
  async getExpectMaxBuilderFee(): Promise<number | undefined> {
    const config = await this.getPerpData();
    return config.hyperliquidMaxBuilderFee;
  }

  @backgroundMethod()
  async getCurrentToken(): Promise<string> {
    const config = await this.getPerpData();
    return config.hyperliquidCurrentToken || 'ETH';
  }

  @backgroundMethod()
  async setCurrentToken(token: string) {
    await this.setPerpData(
      (prevConfig): ISimpleDbPerpData => ({
        ...prevConfig,
        hyperliquidCurrentToken: token,
      }),
    );
  }

  @backgroundMethod()
  async getPerpCustomSettings(): Promise<IHyperliquidCustomSettings> {
    const config = await this.getPerpData();
    return config.hyperliquidCustomSettings ?? {};
  }

  @backgroundMethod()
  async setPerpCustomSettings(settings: IHyperliquidCustomSettings) {
    await this.setPerpData(
      (prevConfig): ISimpleDbPerpData => ({
        ...prevConfig,
        hyperliquidCustomSettings: {
          ...prevConfig?.hyperliquidCustomSettings,
          ...settings,
        },
      }),
    );
  }

  @backgroundMethod()
  async getOrderBookTickOptions(): Promise<
    Record<string, IPerpOrderBookTickOptionPersist>
  > {
    const config = await this.getPerpData();
    return config.hyperliquidOrderBookTickOptions ?? {};
  }

  @backgroundMethod()
  async setOrderBookTickOption({
    symbol,
    option,
  }: {
    symbol: string;
    option: IPerpOrderBookTickOptionPersist | null;
  }) {
    await this.setPerpData((prevConfig): ISimpleDbPerpData => {
      const nextOptions = {
        ...prevConfig?.hyperliquidOrderBookTickOptions,
      };
      if (!option) {
        delete nextOptions[symbol];
      } else {
        nextOptions[symbol] = option;
      }

      return {
        ...prevConfig,
        hyperliquidOrderBookTickOptions: nextOptions,
      };
    });
  }

  async updateTradingviewDisplayPriceScale({
    symbol,
    priceScale,
  }: {
    symbol: string;
    priceScale: number;
  }) {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        tradingUniverse: prev?.tradingUniverse,
        marginTablesMap: prev?.marginTablesMap,
        tradingviewDisplayPriceScale: {
          ...prev?.tradingviewDisplayPriceScale,
          [symbol]: priceScale,
        },
      }),
    );
  }

  @backgroundMethod()
  async getTradingviewDisplayPriceScale(
    symbol: string,
  ): Promise<number | undefined> {
    const config = await this.getPerpData();
    return config.tradingviewDisplayPriceScale?.[symbol];
  }

  @backgroundMethod()
  async getHyperliquidErrorLocales(): Promise<
    IHyperLiquidErrorLocaleItem[] | undefined
  > {
    const config = await this.getPerpData();
    return config.hyperliquidErrorLocales;
  }

  @backgroundMethod()
  async isDexAbstractionEnabled(userAddress: string): Promise<boolean> {
    const config = await this.getPerpData();
    return (
      config.dexAbstractionEnabledUsers?.[userAddress.toLowerCase()] ?? false
    );
  }

  @backgroundMethod()
  async setDexAbstractionEnabled(userAddress: string, enabled: boolean) {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        dexAbstractionEnabledUsers: {
          ...prev?.dexAbstractionEnabledUsers,
          [userAddress.toLowerCase()]: enabled,
        },
      }),
    );
  }

  @backgroundMethod()
  async getUserAbstractionMode(
    userAddress: string,
  ): Promise<string | undefined> {
    const config = await this.getPerpData();
    const addr = userAddress.toLowerCase();
    // New field takes priority
    const mode = config.abstractionModeUsers?.[addr];
    if (mode) return mode;
    // Runtime migration: legacy boolean → dexAbstraction mode
    if (config.dexAbstractionEnabledUsers?.[addr] === true) {
      return 'dexAbstraction';
    }
    return undefined;
  }

  @backgroundMethod()
  async setUserAbstractionMode(userAddress: string, mode: string) {
    const address = userAddress.toLowerCase();
    await this.setPerpData((prev): ISimpleDbPerpData | undefined => {
      // Every account push re-reports the mode; rewriting the whole perp
      // entity for an unchanged value is pure write amplification. Compare
      // inside the builder so the entity lock orders it after earlier writes.
      if (
        prev &&
        prev.abstractionModeUsers?.[address] === mode &&
        (mode !== 'dexAbstraction' ||
          prev.dexAbstractionEnabledUsers?.[address] === true)
      ) {
        return undefined;
      }
      return {
        ...prev,
        abstractionModeUsers: {
          ...prev?.abstractionModeUsers,
          [address]: mode,
        },
        // Dual-write legacy field only for dexAbstraction; leave untouched for other modes
        ...(mode === 'dexAbstraction'
          ? {
              dexAbstractionEnabledUsers: {
                ...prev?.dexAbstractionEnabledUsers,
                [address]: true,
              },
            }
          : {}),
      };
    });
  }

  @backgroundMethod()
  async clearUserAbstractionMode(userAddress: string) {
    const addr = userAddress.toLowerCase();
    await this.setPerpData((prev): ISimpleDbPerpData => {
      const abstractionModeUsers = { ...prev?.abstractionModeUsers };
      delete abstractionModeUsers[addr];

      const dexAbstractionEnabledUsers = {
        ...prev?.dexAbstractionEnabledUsers,
      };
      delete dexAbstractionEnabledUsers[addr];

      return {
        ...prev,
        abstractionModeUsers,
        dexAbstractionEnabledUsers,
      };
    });
  }

  @backgroundMethod()
  async getReferralBannerSnoozedUntil(userAddress: string): Promise<number> {
    const config = await this.getPerpData();
    return config.referralBannerSnoozedUntil?.[userAddress.toLowerCase()] ?? 0;
  }

  @backgroundMethod()
  async setReferralBannerSnoozedUntil(
    userAddress: string,
    snoozedUntil: number,
  ): Promise<void> {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        referralBannerSnoozedUntil: {
          ...prev?.referralBannerSnoozedUntil,
          [userAddress.toLowerCase()]: snoozedUntil,
        },
      }),
    );
  }

  @backgroundMethod()
  async getReferralBannerCache(
    userAddress: string,
  ): Promise<{ shouldShow: boolean; reason: string; cachedAt: number } | null> {
    const config = await this.getPerpData();
    return config.referralBannerCache?.[userAddress.toLowerCase()] ?? null;
  }

  @backgroundMethod()
  async setReferralBannerCache(
    userAddress: string,
    cache: { shouldShow: boolean; reason: string; cachedAt: number },
  ): Promise<void> {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        referralBannerCache: {
          ...prev?.referralBannerCache,
          [userAddress.toLowerCase()]: cache,
        },
      }),
    );
  }

  @backgroundMethod()
  async getSpotMeta(): Promise<{
    tokens: ISpotToken[];
    universes: ISpotUniverse[];
  }> {
    const config = await this.getPerpData();
    return {
      tokens: config.spotTokens || [],
      universes: config.spotUniverses || [],
    };
  }

  @backgroundMethod()
  async setSpotMeta({
    tokens,
    universes,
  }: {
    tokens: ISpotToken[];
    universes: ISpotUniverse[];
  }) {
    await this.setPerpData(
      (prev): ISimpleDbPerpData => ({
        ...prev,
        spotTokens: tokens,
        spotUniverses: universes,
      }),
    );
  }

  // Per-account display cache CRUD.

  private _normalizePerpsAccountKey(
    accountAddress: string | null | undefined,
  ): string | null {
    if (!accountAddress) {
      return null;
    }
    const trimmed = accountAddress.trim();
    if (!trimmed) {
      return null;
    }
    return trimmed.toLowerCase();
  }

  @backgroundMethod()
  async getPerpsAccountDisplayCache(
    accountAddress: string,
  ): Promise<IPerpsAccountDisplayCacheEntry | undefined> {
    const key = this._normalizePerpsAccountKey(accountAddress);
    if (!key) {
      return undefined;
    }
    const config = await this.getPerpData();
    const entry = config.perpsAccountDisplayCacheByAddress?.[key];
    if (!entry) {
      return undefined;
    }
    // Defensive: ignore cache entries that don't match the requested address
    // (should be impossible since the key is the address, but guards against
    // corrupted data).
    if (this._normalizePerpsAccountKey(entry.accountAddress) !== key) {
      return undefined;
    }
    return entry;
  }

  // The account display cache is written on an interval while Perps is open,
  // but every write re-serializes the whole perp entity. Skip writes whose
  // data equals what is stored, refreshing the timestamp only occasionally.
  private _isAccountDisplaySectionUnchanged({
    entry,
    section,
    data,
  }: {
    entry: IPerpsAccountDisplayCacheEntry;
    section: 'summary' | 'spotBalances';
    data: unknown;
  }): boolean {
    const stored = entry[section];
    if (
      !stored ||
      Date.now() - stored.updatedAt >
        PERPS_ACCOUNT_DISPLAY_CACHE_UNCHANGED_REFRESH_MS
    ) {
      return false;
    }
    // Stored data has been through JSON (undefined fields dropped) while the
    // in-memory cache and new data keep them, so compare serialized forms.
    return (
      stringUtils.stableStringify(stored.data) ===
      stringUtils.stableStringify(data)
    );
  }

  private async _upsertPerpsAccountDisplayCache(
    accountAddress: string,
    // Returning undefined keeps the stored data and skips the write.
    updater: (
      prev: IPerpsAccountDisplayCacheEntry,
    ) => IPerpsAccountDisplayCacheEntry | undefined,
  ) {
    const key = this._normalizePerpsAccountKey(accountAddress);
    if (!key) {
      return;
    }
    await this.setPerpData((prev): ISimpleDbPerpData | undefined => {
      const map = { ...prev?.perpsAccountDisplayCacheByAddress };
      const existing: IPerpsAccountDisplayCacheEntry = map[key] ?? {
        accountAddress: key,
        updatedAt: 0,
      };
      // Guard against a corrupted entry whose stored address drifted away
      // from its key; rebuild from scratch in that case.
      const safeExisting: IPerpsAccountDisplayCacheEntry =
        this._normalizePerpsAccountKey(existing.accountAddress) === key
          ? existing
          : { accountAddress: key, updatedAt: 0 };
      const next = updater(safeExisting);
      if (!next) {
        return undefined;
      }
      // Force the stored address to match the key so consumers can rely on it.
      next.accountAddress = key;
      next.updatedAt = Date.now();
      map[key] = next;
      return {
        ...prev,
        perpsAccountDisplayCacheByAddress: this._limitSnapshotCacheEntries(
          map,
          PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
        ),
      };
    });
  }

  @backgroundMethod()
  async setPerpsAccountDisplaySummary({
    accountAddress,
    data,
  }: {
    accountAddress: string;
    data: IPerpsAccountDisplayCacheSummary;
  }) {
    const key = this._normalizePerpsAccountKey(accountAddress);
    if (!key) {
      return;
    }
    // Refuse to persist a summary whose own address disagrees with the cache
    // key; otherwise stale WS frames could poison the wrong account.
    const summaryAddr = this._normalizePerpsAccountKey(data.accountAddress);
    if (summaryAddr && summaryAddr !== key) {
      return;
    }
    // Compared inside the builder so the entity lock orders the check after
    // earlier writes to the same section.
    await this._upsertPerpsAccountDisplayCache(key, (prev) =>
      this._isAccountDisplaySectionUnchanged({
        entry: prev,
        section: 'summary',
        data,
      })
        ? undefined
        : {
            ...prev,
            summary: { updatedAt: Date.now(), data },
          },
    );
  }

  @backgroundMethod()
  async setPerpsAccountDisplaySpotBalances({
    accountAddress,
    data,
  }: {
    accountAddress: string;
    data: IPerpsAccountDisplayCacheSpotBalances;
  }) {
    const key = this._normalizePerpsAccountKey(accountAddress);
    if (!key) {
      return;
    }
    const spotAddr = this._normalizePerpsAccountKey(data.accountAddress);
    if (!spotAddr || spotAddr !== key) {
      return;
    }
    // Don't persist a half-loaded snapshot. spotTotalUsd undefined means the
    // marks aren't ready yet and using it would re-introduce the unknown-as-
    // empty flicker.
    if (data.spotTotalUsd === undefined) {
      return;
    }
    // Compared inside the builder so the entity lock orders the check after
    // earlier writes to the same section.
    await this._upsertPerpsAccountDisplayCache(key, (prev) =>
      this._isAccountDisplaySectionUnchanged({
        entry: prev,
        section: 'spotBalances',
        data,
      })
        ? undefined
        : {
            ...prev,
            spotBalances: { updatedAt: Date.now(), data },
          },
    );
  }

  @backgroundMethod()
  async clearPerpsAccountDisplayCache(accountAddress?: string) {
    await this.clearPerpAccountCache('display', accountAddress);
  }

  private async clearPerpAccountCache(
    kind: 'display' | 'portfolio',
    address?: string,
  ) {
    const key = this._normalizePerpsAccountKey(address);
    if (address && !key) {
      return;
    }
    const field =
      kind === 'display'
        ? 'perpsAccountDisplayCacheByAddress'
        : 'hyperliquidPortfolioSnapshotByAddress';
    await this.persistPerpData(
      (prev) => {
        const map = key ? { ...prev?.[field] } : {};
        if (key) {
          delete map[key];
        }
        return { ...prev, [field]: map };
      },
      { removal: perpAccountCacheRemoval(kind, key ?? undefined) },
    );
  }

  @backgroundMethod()
  async getHyperliquidPortfolioSnapshot(
    address: string,
  ): Promise<IHyperliquidPortfolioSnapshot | undefined> {
    const key = this._normalizePerpsAccountKey(address);
    if (!key) {
      return undefined;
    }
    const config = await this.getPerpData();
    const entry = config.hyperliquidPortfolioSnapshotByAddress?.[key];
    return isCurrentPerpsPortfolioSnapshot(entry, key) ? entry : undefined;
  }

  @backgroundMethod()
  async setHyperliquidPortfolioSnapshot(
    snapshot: IHyperliquidPortfolioSnapshot,
  ): Promise<void> {
    const key = this._normalizePerpsAccountKey(snapshot.address);
    if (!key) {
      return;
    }
    await this.setPerpData((prev): ISimpleDbPerpData => {
      const map = { ...prev?.hyperliquidPortfolioSnapshotByAddress };
      const existing = map[key];
      // Monotonic: never replace a newer snapshot with an older one.
      if (existing && snapshot.fetchedAt <= existing.fetchedAt) {
        return prev as ISimpleDbPerpData;
      }
      map[key] = { ...snapshot, address: key };
      return {
        ...prev,
        hyperliquidPortfolioSnapshotByAddress: Object.fromEntries(
          Object.entries(map)
            .toSorted((a, b) => b[1].fetchedAt - a[1].fetchedAt)
            .slice(0, PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_ENTRIES),
        ),
      };
    });
  }

  @backgroundMethod()
  async clearHyperliquidPortfolioSnapshot(address?: string): Promise<void> {
    await this.clearPerpAccountCache('portfolio', address);
  }

  @backgroundMethod()
  async getPerpsDepositTokenListCache({
    cacheKey,
    maxAgeMs,
  }: {
    cacheKey: string;
    maxAgeMs: number;
  }): Promise<IPerpsDepositTokenListCacheEntry | undefined> {
    if (!cacheKey) {
      return undefined;
    }
    const config = await this.getPerpData();
    const entry = config.perpsDepositTokenListCache?.[cacheKey];
    if (!entry || entry.cacheKey !== cacheKey) {
      return undefined;
    }
    if (!this._isCacheEntryFresh(entry.updatedAt, maxAgeMs)) {
      return undefined;
    }
    return entry;
  }

  @backgroundMethod()
  async setPerpsDepositTokenListCache({
    cacheKey,
    ownerKey,
    tokens,
    tokensByNetwork,
  }: {
    cacheKey: string;
    ownerKey: string;
    tokens: IPerpsDepositTokenListCacheToken[];
    tokensByNetwork: Record<string, IPerpsDepositTokenListCacheToken[]>;
  }) {
    if (!cacheKey) {
      return;
    }
    await this.setPerpData((prev): ISimpleDbPerpData => {
      const map = { ...prev?.perpsDepositTokenListCache };
      map[cacheKey] = {
        cacheKey,
        ownerKey,
        updatedAt: Date.now(),
        tokens,
        tokensByNetwork,
      };
      return {
        ...prev,
        perpsDepositTokenListCache: this._limitSnapshotCacheEntries(
          map,
          PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
        ),
      };
    });
  }
}
