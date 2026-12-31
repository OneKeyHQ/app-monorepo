import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  type ISharedAsyncRead,
  LRUCache,
  shareAsyncRead,
} from '@onekeyhq/shared/src/utils/cacheUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { splitPairPositions } from '../../../Borrow/borrowPairMarkets';
import { hasPositiveBorrowBalance } from '../../../Borrow/components/borrowBalance.utils';
import { isBorrowReservesPayloadUsable } from '../../../Borrow/hooks/useBorrowReserves';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { isEarnDesktopDesignPlatform } from '../../hooks/useEarnLayout';
import { useVerifiedExternalWalletOwner } from '../../hooks/useVerifiedExternalWalletOwner';
import {
  keepFirstFrame,
  readFirstFrame,
} from '../../pages/EarnRouter/earnFirstFrameCache';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import { sumWalletHoldings } from './earnDesktopHome.utils';
import { getEarnGuideNetworkId } from './earnGuide.utils';
import { useContentStable } from './useContentStable';
import { useEarnBorrowMarketList } from './useEarnBorrowMarketList';

import type {
  IEarnDesktopMarketReserves,
  IEarnDesktopWalletHolding,
  IEarnDesktopWalletNetworkGroup,
  IEarnDesktopWalletTokenGroup,
} from './earnDesktopHome.utils';

export const MARKET_POLLING_INTERVAL = timerUtils.getTimeDurationMs({
  minute: 3,
});
const ACCOUNT_POLLING_INTERVAL = timerUtils.getTimeDurationMs({ minute: 1 });
// No endpoint spans markets yet, so each market is asked on its own; a few at
// a time keeps a page load from queueing every request at once
const REQUEST_CONCURRENCY = 4;
const EMPTY_MARKET_LIST: IBorrowMarketItem[] = [];
const EMPTY_MARKETS: IEarnDesktopMarketReserves[] = [];
const INITIAL_MARKETS_RESULT: {
  marketsKey?: string;
  listGeneration?: number;
  entries: typeof EMPTY_MARKETS;
} = { entries: EMPTY_MARKETS };

const getMarketsKey = (markets: IBorrowMarketItem[], ignoreOrder = false) => {
  const keys = markets.map((item) => buildBorrowMarketKey(item));
  return stableStringify(ignoreOrder ? keys.toSorted() : keys);
};

/** Every lending market with its public reserves (no account). */
export function useEarnDesktopMarkets({
  enabled = true,
  isActive,
  useStrictDesktop = false,
}: {
  enabled?: boolean;
  isActive: boolean;
  useStrictDesktop?: boolean;
}) {
  // Strict reads follow the list they check: the apps read the lenient list
  // (useEarnBorrowMarketList), which has no generations to check them
  // against, and a market that failed there comes back on the next poll
  const strictEnabled = Boolean(!platformEnv.isNative && useStrictDesktop);
  const marketSource = useEarnBorrowMarketList({ isActive, useStrictDesktop });
  const marketList = marketSource.markets ?? EMPTY_MARKET_LIST;
  const { isReady: isListReady, generation: listGeneration } = marketSource;
  const isListGenerationCurrent = marketSource.isGenerationCurrent;
  const marketsKey = getMarketsKey(marketList, strictEnabled);
  // A failed request keeps the market's last good reserves
  const lastGoodRef = useRef(new Map<string, IBorrowReserveItem>());
  const lastResultRef = useRef(INITIAL_MARKETS_RESULT);

  const retrySnapshotRef = useRef<typeof INITIAL_MARKETS_RESULT | undefined>(
    undefined,
  );
  const inFlightRetryRef = useRef<
    | { snapshot: typeof INITIAL_MARKETS_RESULT; promise: Promise<void> }
    | undefined
  >(undefined);
  const { result = INITIAL_MARKETS_RESULT, run: runMarkets } = usePromiseResult(
    async () => {
      if (!enabled) return INITIAL_MARKETS_RESULT;
      if (strictEnabled && !isListReady) return lastResultRef.current;
      const retrySnapshot = retrySnapshotRef.current;
      const accepted =
        retrySnapshot?.marketsKey === marketsKey &&
        retrySnapshot.listGeneration === listGeneration
          ? new Map(
              retrySnapshot.entries.map((entry) => [
                buildBorrowMarketKey(entry.market),
                entry,
              ]),
            )
          : undefined;
      const limit = pLimit(REQUEST_CONCURRENCY);
      const entries = await Promise.all(
        marketList.map((market) =>
          limit(async (): Promise<IEarnDesktopMarketReserves> => {
            const previous = accepted?.get(buildBorrowMarketKey(market));
            if (previous?.reserves) return previous;

            try {
              const reserves =
                await backgroundApiProxy.serviceStaking.getBorrowReserves({
                  provider: market.provider,
                  networkId: market.networkId,
                  marketAddress: market.marketAddress,
                  ...(platformEnv.isDesktop && !retrySnapshot
                    ? { shareDisplayRead: true }
                    : {}),
                });
              if (isBorrowReservesPayloadUsable(reserves)) {
                return { market, reserves };
              }
            } catch {
              // Falls back to the last good reserves
            }
            return { market };
          }),
        ),
      );
      return { marketsKey, listGeneration, entries };
    },
    // marketsKey stands in for the list, which is rebuilt on every poll
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, marketsKey, isListReady, listGeneration],
    {
      initResult: INITIAL_MARKETS_RESULT,
      pollingInterval:
        enabled && (strictEnabled || isActive)
          ? MARKET_POLLING_INTERVAL
          : undefined,
      overrideIsFocused: strictEnabled
        ? (isFocused) => isFocused && isActive
        : undefined,
      // Narrow rows need current public reserves before they can open.
      runImmediatelyOnPollingIntervalChange: strictEnabled,
      resumeOnEffectReconnect: strictEnabled,
    },
  );

  // Only results accepted by usePromiseResult may update the fallback cache.
  // A superseded request can still finish, but cannot reach this effect.
  useLayoutEffect(() => {
    if (
      result.marketsKey !== marketsKey ||
      (strictEnabled &&
        (!isListReady ||
          result.listGeneration !== listGeneration ||
          !isListGenerationCurrent?.(listGeneration)))
    )
      return;
    lastResultRef.current = result;
    for (const entry of result.entries) {
      if (entry.reserves) {
        lastGoodRef.current.set(
          buildBorrowMarketKey(entry.market),
          entry.reserves,
        );
      }
    }
  }, [
    isListReady,
    listGeneration,
    isListGenerationCurrent,
    marketsKey,
    result,
    strictEnabled,
  ]);

  // Use the same runner's nonce as regular polls so a superseded recovery
  // cannot overwrite a newer list, or vice versa.
  const retryFailedReserves = useCallback(async () => {
    if (
      !isListReady ||
      !isListGenerationCurrent?.(listGeneration) ||
      result !== lastResultRef.current ||
      result.marketsKey !== marketsKey ||
      result.listGeneration !== listGeneration ||
      !result.entries.some((entry) => !entry.reserves)
    )
      return;
    if (inFlightRetryRef.current?.snapshot === result) {
      await inFlightRetryRef.current.promise;
      return;
    }
    retrySnapshotRef.current = result;
    // This runner is not debounced: its method captures the snapshot on
    // invocation. A later background poll must always refresh all markets.
    const promise = runMarkets();
    retrySnapshotRef.current = undefined;
    inFlightRetryRef.current = { snapshot: result, promise };
    try {
      await promise;
    } finally {
      if (inFlightRetryRef.current?.promise === promise)
        inFlightRetryRef.current = undefined;
    }
  }, [
    isListReady,
    isListGenerationCurrent,
    listGeneration,
    marketsKey,
    result,
    runMarkets,
  ]);

  const isPublicMarketCurrent = useCallback(
    (market: IBorrowMarketItem) => {
      if (!strictEnabled) return true;
      const accepted = lastResultRef.current;
      return Boolean(
        isListGenerationCurrent?.(accepted.listGeneration) &&
        accepted.entries.some(
          (entry) =>
            entry.reserves &&
            buildBorrowMarketKey(entry.market) === buildBorrowMarketKey(market),
        ),
      );
    },
    [strictEnabled, isListGenerationCurrent],
  );
  const isCurrentReservesResult =
    isListReady &&
    result.marketsKey === marketsKey &&
    (!strictEnabled ||
      (result.listGeneration === listGeneration &&
        Boolean(isListGenerationCurrent?.(listGeneration))));
  // Every poll answers with new objects; equal reserves keep the old ones
  const reserves = useContentStable(
    result.entries.map((entry) => ({
      ...entry,
      ...(strictEnabled && isCurrentReservesResult && !entry.reserves
        ? { reservesUnavailable: true as const }
        : {}),
      reserves:
        entry.reserves ??
        lastGoodRef.current.get(buildBorrowMarketKey(entry.market)),
    })),
  );
  const currentEntries = isCurrentReservesResult
    ? result.entries
    : EMPTY_MARKETS;
  // The same market membership keeps its last display while the next
  // generation loads. Only currentEntries may open a supply flow.
  const hasDisplaySnapshot = Boolean(
    strictEnabled && result.marketsKey === marketsKey,
  );
  const retainedOfferMarkets = useMemo(
    () =>
      hasDisplaySnapshot
        ? reserves.filter(
            (entry) =>
              entry.reserves &&
              (!isCurrentReservesResult || entry.reservesUnavailable),
          )
        : EMPTY_MARKETS,
    [hasDisplaySnapshot, isCurrentReservesResult, reserves],
  );
  return {
    marketList,
    marketsKey,
    hasDisplaySnapshot,
    retainedOfferMarkets,
    hasFailedReserves:
      isEarnDesktopDesignPlatform() &&
      currentEntries.some((entry) => !entry.reserves),
    isListReady,
    listGeneration,
    isListGenerationCurrent,
    hasListError: marketSource.hasError,
    retryList: marketSource.retry,
    retryFailedReserves,
    isPublicMarketCurrent,
    markets: reserves,
    // Offers can enter a supply flow. Only the current read can offer a
    // reserve; a failed market may still show cached data in Loans.
    offerMarkets: currentEntries,
    isLoaded:
      isListReady &&
      (strictEnabled
        ? result.marketsKey === marketsKey &&
          result.listGeneration === listGeneration &&
          Boolean(isListGenerationCurrent?.(listGeneration))
        : result.marketsKey === marketsKey || result.entries.length > 0),
  };
}

export type IEarnDesktopAccountMarket = {
  market: IBorrowMarketItem;
  accountId?: string;
  accountAddress?: string;
  reserves?: IBorrowReserveItem;
  healthFactor?: IBorrowHealthFactor;
  accountIdentityUnverified?: true;
  accountDataUnavailable?: true;
};

const EMPTY_ACCOUNT_MARKETS: IEarnDesktopAccountMarket[] = [];
type IAccountMarketsResult = {
  scope?: string;
  marketsKey?: string;
  entries: IEarnDesktopAccountMarket[];
};
type IAccountMarketsRunResult = IAccountMarketsResult & {
  requestGeneration?: object;
};
const INITIAL_ACCOUNT_RESULT: IAccountMarketsRunResult = {
  entries: EMPTY_ACCOUNT_MARKETS,
};
// Each account's last answers, in memory: a page opened from the DeFi home
// (My portfolio) starts with them while it asks again, so its totals agree
// with the home's from the first frame
const accountMarketsMemory = new Map<string, IAccountMarketsResult>();
type IDesktopAccountMarketMemory = {
  lastVerified?: IEarnDesktopAccountMarket;
  lastVerifiedSequence: number;
  latestAttempt?: IEarnDesktopAccountMarket;
  latestAttemptSequence: number;
  refreshStartedAt?: number;
};
const desktopAccountMarketsMemory = new Map<
  string,
  Map<string, IDesktopAccountMarketMemory>
>();
const desktopAccountMarketsClearSequence = new Map<string, number>();
const desktopAccountIdentityEpochs = new Map<string, number>();
const sharedReserves = new Map<string, ISharedAsyncRead<IBorrowReserveItem>>();
const sharedHealth = new Map<string, ISharedAsyncRead<IBorrowHealthFactor>>();
const MARKET_REUSE_MS = 20_000;
let observingAccountReads = false;

function observeAccountReads() {
  if (observingAccountReads) return;
  observingAccountReads = true;
  const invalidate = () => {
    sharedReserves.clear();
    sharedHealth.clear();
  };
  appEventBus.on(EAppEventBusNames.LocalPendingTxConfirmed, invalidate);
  appEventBus.on(EAppEventBusNames.AccountUpdate, invalidate);
  appEventBus.on(EAppEventBusNames.AccountDataUpdate, invalidate);
}

const desktopAccountRefreshStarts = new LRUCache<string, number>({ max: 128 });
const desktopAccountMarketVersions = new Map<string, number>();
const desktopAccountMarketListeners = new Map<string, Set<() => void>>();
let desktopAccountRequestSequence = 0;

function notifyDesktopAccountMarkets(scope: string) {
  desktopAccountMarketVersions.set(
    scope,
    (desktopAccountMarketVersions.get(scope) ?? 0) + 1,
  );
  desktopAccountMarketListeners.get(scope)?.forEach((listener) => listener());
}

function useDesktopAccountMemorySubscription(scope: string) {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!isEarnDesktopDesignPlatform()) return () => undefined;
      let listeners = desktopAccountMarketListeners.get(scope);
      if (!listeners) {
        listeners = new Set();
        desktopAccountMarketListeners.set(scope, listeners);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) desktopAccountMarketListeners.delete(scope);
      };
    },
    [scope],
  );
  const getVersion = useCallback(
    () =>
      isEarnDesktopDesignPlatform()
        ? (desktopAccountMarketVersions.get(scope) ?? 0)
        : 0,
    [scope],
  );
  useSyncExternalStore(subscribe, getVersion, getVersion);
}

function readDesktopAccountMarket(
  scope: string,
  marketKey: string,
): IEarnDesktopAccountMarket | undefined {
  const record = desktopAccountMarketsMemory.get(scope)?.get(marketKey);
  const attempt = record?.latestAttempt;
  if (!record || !attempt) return undefined;
  if (attempt.accountIdentityUnverified) return attempt;
  if (attempt.accountDataUnavailable) {
    return {
      ...(record.lastVerified ?? attempt),
      accountDataUnavailable: true,
    };
  }
  return record.lastVerified;
}

function rememberDesktopAccountMarkets(
  scope: string,
  entries: IEarnDesktopAccountMarket[],
  sequence: number,
  refreshStartedAt?: number,
) {
  let records = desktopAccountMarketsMemory.get(scope);
  if (!records) {
    records = new Map();
    desktopAccountMarketsMemory.set(scope, records);
  }
  if (!entries.length) {
    const previousClear = desktopAccountMarketsClearSequence.get(scope) ?? 0;
    if (sequence > previousClear) {
      desktopAccountMarketsClearSequence.set(scope, sequence);
      for (const [key, record] of records) {
        if (record.latestAttemptSequence <= sequence) records.delete(key);
      }
      notifyDesktopAccountMarkets(scope);
    }
    return;
  }
  if (sequence <= (desktopAccountMarketsClearSequence.get(scope) ?? 0)) {
    return;
  }
  for (const entry of entries) {
    const key = buildBorrowMarketKey(entry.market);
    const record = records.get(key) ?? {
      lastVerifiedSequence: 0,
      latestAttemptSequence: 0,
    };
    if (sequence > record.latestAttemptSequence) {
      record.latestAttempt = entry;
      record.latestAttemptSequence = sequence;
      record.refreshStartedAt = refreshStartedAt;
    }
    if (
      !entry.accountDataUnavailable &&
      !entry.accountIdentityUnverified &&
      sequence > record.lastVerifiedSequence
    ) {
      record.lastVerified = entry;
      record.lastVerifiedSequence = sequence;
    }
    records.set(key, record);
  }
  notifyDesktopAccountMarkets(scope);
}

function revokeDesktopAccountIdentity(
  scope: string,
  markets: IBorrowMarketItem[],
) {
  desktopAccountIdentityEpochs.set(
    scope,
    (desktopAccountIdentityEpochs.get(scope) ?? 0) + 1,
  );
  const affected = new Map(
    [...(desktopAccountMarketsMemory.get(scope)?.entries() ?? [])].flatMap(
      ([key, record]) =>
        record.latestAttempt
          ? [[key, record.latestAttempt.market] as const]
          : [],
    ),
  );
  markets.forEach((market) =>
    affected.set(buildBorrowMarketKey(market), market),
  );
  desktopAccountRequestSequence += 1;
  rememberDesktopAccountMarkets(
    scope,
    [...affected.values()].map((market) => ({
      market,
      accountIdentityUnverified: true,
    })),
    desktopAccountRequestSequence,
  );
}

function externalSelectionKey(account: unknown): string | undefined {
  if (
    !account ||
    typeof account !== 'object' ||
    !('connectedAddresses' in account)
  )
    return undefined;
  return stableStringify([
    account.connectedAddresses,
    'selectedAddress' in account ? (account.selectedAddress ?? {}) : {},
  ]);
}

function useAccountMarketScope(sharedCurrency?: string) {
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = selectedAccount.othersWalletAccountId || '';
  const indexedAccountId =
    selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id;
  const dbAccount = activeAccount.dbAccount;
  const networkAccount = activeAccount.account;
  const externalDbAccount =
    dbAccount?.id === accountId && 'connectedAddresses' in dbAccount
      ? dbAccount
      : undefined;
  const externalNetworkAccount =
    networkAccount?.id === accountId && 'connectedAddresses' in networkAccount
      ? networkAccount
      : undefined;
  const externalAccount = externalDbAccount ?? externalNetworkAccount;
  const isExternal = accountUtils.isExternalAccount({ accountId });
  const externalSelection = isExternal
    ? externalSelectionKey(externalAccount)
    : undefined;
  const isScopeReady = !isExternal || externalSelection !== undefined;
  const isScopeUnavailable = isExternal && !isScopeReady && activeAccount.ready;
  const scope = stableStringify([
    accountId,
    earnPortfolioAccountScope({
      account: networkAccount,
      indexedAccountId,
    }),
    externalSelection,
    [dbAccount?.id, dbAccount?.impl, dbAccount?.networks],
  ]);
  return {
    accountId,
    indexedAccountId,
    scope:
      sharedCurrency === undefined
        ? scope
        : stableStringify([scope, sharedCurrency]),
    isScopeReady,
    isScopeUnavailable,
    externalSelection,
    dbAccount,
  };
}

/**
 * What the DeFi home last read for the selected account in one market, for a
 * page it opens (a reserve's supply page) to start from while it asks again
 */
export function useRememberedAccountMarket(
  marketKey: string,
  sharedCurrency?: string,
): IEarnDesktopAccountMarket | undefined {
  const { scope, isScopeReady } = useAccountMarketScope(sharedCurrency);
  useDesktopAccountMemorySubscription(scope);
  if (!isScopeReady) return undefined;
  if (isEarnDesktopDesignPlatform()) {
    return readDesktopAccountMarket(scope, marketKey);
  }
  return accountMarketsMemory
    .get(scope)
    ?.entries.find((entry) => buildBorrowMarketKey(entry.market) === marketKey);
}

/**
 * The account's position in each market, each of Morpho's pairs a market of its
 * own. No endpoint spans markets yet, so this asks each entry of the list for
 * the account on its network. Results are tagged with the account they belong
 * to, so a switch never shows the previous account's loans.
 */
export function useEarnDesktopAccountMarkets({
  sharedCurrency,
  markets,
  isListReady,
  isActive,
  listGeneration,
  isListGenerationCurrent,
}: {
  sharedCurrency?: string;
  markets: IBorrowMarketItem[];
  isListReady: boolean;
  isActive: boolean;
  listGeneration?: number;
  isListGenerationCurrent?: (generation: number | undefined) => boolean;
}) {
  const {
    accountId,
    indexedAccountId,
    scope,
    isScopeReady,
    isScopeUnavailable,
    externalSelection,
    dbAccount,
  } = useAccountMarketScope(sharedCurrency);
  useDesktopAccountMemorySubscription(scope);
  const hasStrictList =
    isEarnDesktopDesignPlatform() && Boolean(isListGenerationCurrent);
  const marketsKey = getMarketsKey(markets);
  const requestScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      scope,
      marketsKey,
      isEarnDesktopDesignPlatform() && isListReady,
      isEarnDesktopDesignPlatform() ? listGeneration : undefined,
    ]),
  );
  const requestSequence = useRef(0);
  const remembered = isEarnDesktopDesignPlatform()
    ? {
        scope,
        marketsKey,
        entries: markets.flatMap((market) => {
          const entry = readDesktopAccountMarket(
            scope,
            buildBorrowMarketKey(market),
          );
          return entry ? [entry] : [];
        }),
      }
    : accountMarketsMemory.get(scope);
  // Each market's last good answer for this account, kept when a request fails
  const lastGoodRef = useRef({
    scope,
    byMarket: new Map<string, IEarnDesktopAccountMarket>(
      (remembered?.entries ?? [])
        .filter((entry) => entry.reserves)
        .map((entry) => [buildBorrowMarketKey(entry.market), entry]),
    ),
  });

  const {
    result = INITIAL_ACCOUNT_RESULT,
    run,
    isLoading,
  } = usePromiseResult<IAccountMarketsRunResult>(
    async () => {
      const isCurrent = requestScope.capture();
      if (sharedCurrency !== undefined) observeAccountReads();
      const refreshStartedAt = desktopAccountRefreshStarts.get(scope);
      requestSequence.current += 1;
      const sequence = requestSequence.current;
      if (isEarnDesktopDesignPlatform()) desktopAccountRequestSequence += 1;
      const desktopSequence = isEarnDesktopDesignPlatform()
        ? desktopAccountRequestSequence
        : 0;
      const identityEpoch = desktopAccountIdentityEpochs.get(scope) ?? 0;
      if (!isScopeReady) return INITIAL_ACCOUNT_RESULT;
      if (lastGoodRef.current.scope !== scope) {
        lastGoodRef.current = {
          scope,
          byMarket: new Map(
            (remembered?.entries ?? [])
              .filter((entry) => entry.reserves)
              .map((entry) => [buildBorrowMarketKey(entry.market), entry]),
          ),
        };
      }
      const { byMarket } = lastGoodRef.current;
      if (!accountId && !indexedAccountId) {
        return {
          scope,
          marketsKey,
          entries: EMPTY_ACCOUNT_MARKETS,
          requestGeneration: requestScope,
        };
      }
      let observedIdentityMismatch = false;
      const checkExternalSelection = async () => {
        if (externalSelection === undefined) return 'match' as const;
        try {
          const current = await backgroundApiProxy.serviceAccount.getDBAccount({
            accountId,
          });
          const matches =
            current.id === accountId &&
            externalSelectionKey(current) === externalSelection;
          if (!matches) observedIdentityMismatch = true;
          return matches ? ('match' as const) : ('mismatch' as const);
        } catch {
          return 'unavailable' as const;
        }
      };
      const isExternalSelectionCurrent = async () =>
        (await checkExternalSelection()) === 'match';
      const limit = pLimit(REQUEST_CONCURRENCY);
      let entries = await Promise.all(
        markets.map((market) =>
          limit(async (): Promise<IEarnDesktopAccountMarket> => {
            const marketKey = buildBorrowMarketKey(market);
            const readLastVerified = () =>
              isEarnDesktopDesignPlatform()
                ? desktopAccountMarketsMemory.get(scope)?.get(marketKey)
                    ?.lastVerified
                : byMarket.get(marketKey);
            const lastGood = () => {
              const cached = readLastVerified();
              if (cached && !isEarnDesktopDesignPlatform()) return cached;
              return {
                ...(cached ?? { market }),
                accountDataUnavailable: true as const,
              };
            };
            const unverified = () => ({
              market,
              accountIdentityUnverified: true as const,
            });
            try {
              const earnAccount =
                await backgroundApiProxy.serviceStaking.getEarnAccount({
                  accountId,
                  networkId: market.networkId,
                  indexedAccountId,
                });
              if (!earnAccount?.accountId) {
                if (!(await isExternalSelectionCurrent())) return unverified();
                if (
                  accountId &&
                  dbAccount?.id === accountId &&
                  !accountUtils.isAccountCompatibleWithNetwork({
                    account: dbAccount,
                    networkId: market.networkId,
                  })
                )
                  return { market };
                if (!accountId && indexedAccountId) {
                  const deriveType =
                    await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                      { networkId: market.networkId },
                    );
                  const derivedAccountId =
                    await backgroundApiProxy.serviceAccount.getDbAccountIdFromIndexedAccountId(
                      {
                        indexedAccountId,
                        networkId: market.networkId,
                        deriveType,
                      },
                    );
                  const { accounts } =
                    await backgroundApiProxy.serviceAccount.getAllAccounts({
                      ids: [derivedAccountId],
                    });
                  if (
                    !accounts.some((account) => account.id === derivedAccountId)
                  )
                    return { market };
                }
                return lastGood();
              }
              const expectedAccountAddress =
                networkUtils.isLightningNetworkByNetworkId(market.networkId)
                  ? earnAccount.account.addressDetail.normalizedAddress
                  : earnAccount.account.address;
              if (!expectedAccountAddress) return unverified();
              if (externalSelection !== undefined) {
                if (
                  earnAccount.account.id !== accountId ||
                  externalSelectionKey(earnAccount.account) !==
                    externalSelection
                ) {
                  observedIdentityMismatch = true;
                  return unverified();
                }
              }
              const marketParams = {
                provider: market.provider,
                networkId: market.networkId,
                marketAddress: market.marketAddress,
                accountId: earnAccount.accountId,
                expectedAccountAddress,
              };
              const sharedKey =
                sharedCurrency === undefined
                  ? undefined
                  : stableStringify([
                      scope,
                      marketParams,
                      identityEpoch,
                      refreshStartedAt,
                    ]);
              const loadReserves = () =>
                backgroundApiProxy.serviceStaking.getBorrowReserves(
                  platformEnv.isDesktop
                    ? {
                        ...marketParams,
                        shareDisplayRead: true,
                        minDisplayReadAt:
                          desktopAccountRefreshStarts.get(scope),
                      }
                    : marketParams,
                );
              const reserves = await (sharedKey
                ? shareAsyncRead(
                    sharedReserves,
                    sharedKey,
                    loadReserves,
                    (data) =>
                      isBorrowReservesPayloadUsable(data) ? MARKET_REUSE_MS : 0,
                  )
                : loadReserves());
              if (!isBorrowReservesPayloadUsable(reserves)) {
                return (await isExternalSelectionCurrent())
                  ? lastGood()
                  : unverified();
              }
              // An entry of pairs carries each pair's own Health Factor
              const hasLoan =
                !reserves.pairs &&
                reserves.borrowed.assets.some((asset) =>
                  hasPositiveBorrowBalance(asset.borrowedAmount),
                );
              const lastGoodHealthFactor = () =>
                readLastVerified()?.healthFactor;
              // The server sometimes answers with an empty object; the market
              // keeps the last health factor it had
              const loadHealth = () =>
                backgroundApiProxy.serviceStaking.getBorrowHealthFactor(
                  marketParams,
                );
              // Two Electron account scopes can await the same reserves while
              // the selector settles. Only the live one needs a follow-up.
              // Still verify external addresses below, even for retired reads.
              const needsHealth =
                hasLoan && (!platformEnv.isDesktop || isCurrent());
              const healthFactor = needsHealth
                ? await (
                    sharedKey
                      ? shareAsyncRead(
                          sharedHealth,
                          sharedKey,
                          loadHealth,
                          (data) =>
                            data?.healthFactor?.text ? MARKET_REUSE_MS : 0,
                        )
                      : loadHealth()
                  )
                    .then((data) =>
                      data?.healthFactor?.text ? data : lastGoodHealthFactor(),
                    )
                    .catch(lastGoodHealthFactor)
                : undefined;
              const entry = {
                market,
                accountId: earnAccount.accountId,
                accountAddress: expectedAccountAddress,
                reserves,
                healthFactor,
              };
              return (await isExternalSelectionCurrent())
                ? entry
                : unverified();
            } catch {
              return (await isExternalSelectionCurrent())
                ? lastGood()
                : unverified();
            }
          }),
        ),
      );
      if (isEarnDesktopDesignPlatform() && externalSelection !== undefined) {
        await checkExternalSelection();
      }
      const identityMismatch =
        isEarnDesktopDesignPlatform() && observedIdentityMismatch;
      if (identityMismatch) {
        entries = markets.map((market) => ({
          market,
          accountIdentityUnverified: true as const,
        }));
      }
      const answer = { scope, marketsKey, entries };
      const isCurrentRefresh =
        refreshStartedAt === desktopAccountRefreshStarts.get(scope);
      const accepted =
        isCurrent() &&
        isCurrentRefresh &&
        requestSequence.current === sequence &&
        (!isEarnDesktopDesignPlatform() ||
          (isListReady &&
            (!isListGenerationCurrent ||
              isListGenerationCurrent(listGeneration))));
      if (identityMismatch) {
        revokeDesktopAccountIdentity(scope, markets);
      }
      if (accepted) {
        for (const entry of entries) {
          if (entry.reserves) {
            byMarket.set(buildBorrowMarketKey(entry.market), entry);
          } else if (
            isEarnDesktopDesignPlatform() &&
            !entry.accountDataUnavailable &&
            !entry.accountIdentityUnverified
          ) {
            byMarket.delete(buildBorrowMarketKey(entry.market));
          }
        }
        if (isEarnDesktopDesignPlatform()) {
          if (
            !identityMismatch &&
            identityEpoch === (desktopAccountIdentityEpochs.get(scope) ?? 0)
          ) {
            rememberDesktopAccountMarkets(
              scope,
              entries,
              desktopSequence,
              refreshStartedAt,
            );
          }
        } else {
          accountMarketsMemory.set(scope, answer);
        }
      }
      return {
        ...answer,
        entries:
          isEarnDesktopDesignPlatform() && accepted
            ? entries.map(
                (entry) =>
                  readDesktopAccountMarket(
                    scope,
                    buildBorrowMarketKey(entry.market),
                  ) ?? {
                    market: entry.market,
                    accountDataUnavailable: true as const,
                  },
              )
            : entries,
        requestGeneration: isCurrentRefresh ? requestScope : undefined,
      };
    },
    // marketsKey stands in for the markets array, which is rebuilt on every poll
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, marketsKey, requestScope, isScopeReady, sharedCurrency],
    {
      initResult: remembered ?? INITIAL_ACCOUNT_RESULT,
      // Keep one polling chain across focus and activation changes. Changing
      // the interval can start another read next to a parked focus read.
      pollingInterval:
        hasStrictList || isActive ? ACCOUNT_POLLING_INTERVAL : undefined,
      overrideIsFocused: hasStrictList
        ? (isFocused) => isFocused && isActive
        : undefined,
      watchLoading: true,
      resumeOnEffectReconnect: isEarnDesktopDesignPlatform(),
    },
  );

  const isCurrentAccount = isScopeReady && result.scope === scope;
  let projectedEntries = EMPTY_ACCOUNT_MARKETS;
  if (isCurrentAccount) {
    if (!isEarnDesktopDesignPlatform()) {
      projectedEntries = result.entries;
    } else if (accountId || indexedAccountId) {
      projectedEntries = markets.flatMap((market) => {
        const entry = readDesktopAccountMarket(
          scope,
          buildBorrowMarketKey(market),
        );
        if (entry) return [entry];
        return result.entries.some(
          (previous) =>
            buildBorrowMarketKey(previous.market) ===
            buildBorrowMarketKey(market),
        )
          ? [{ market, accountDataUnavailable: true as const }]
          : [];
      });
    }
  }
  // Every poll answers with new objects; equal positions keep the old ones
  const entries = useContentStable(splitPairPositions(projectedEntries));
  const loans = useMemo(
    () =>
      entries.filter((entry) =>
        (entry.reserves?.borrowed?.assets ?? []).some((asset) =>
          hasPositiveBorrowBalance(asset.borrowedAmount),
        ),
      ),
    [entries],
  );
  // Asked after a transaction settles too, when this page may be underneath
  const refresh = useCallback(() => {
    if (isScopeUnavailable) {
      appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    }
    // Share post-refresh reads across the Home, Loans and Portfolio runners.
    // They must agree on when an earlier read became stale after settlement.
    if (platformEnv.isDesktop || sharedCurrency !== undefined)
      desktopAccountRefreshStarts.set(scope, performance.now());
    // An explicit refresh can start while an ordinary poll is already loading.
    if (platformEnv.isDesktop) notifyDesktopAccountMarkets(scope);
    return run({ alwaysSetState: true });
  }, [isScopeUnavailable, run, scope, sharedCurrency]);

  const matchesAccountMarkets =
    isListReady && isCurrentAccount && result.marketsKey === marketsKey;
  const hasSettled =
    matchesAccountMarkets &&
    (!isEarnDesktopDesignPlatform() ||
      result.requestGeneration === requestScope);
  // A retry still displays the previous rows. Don't count a missing debt
  // as zero while waiting for a complete replacement.
  const hasDroppedDebt = entries.some(
    (entry) => entry.reserves?.borrowed.hasDroppedAssets,
  );
  const hasUnavailableEntries =
    hasDroppedDebt ||
    entries.some(
      (entry) =>
        entry.accountIdentityUnverified || entry.accountDataUnavailable,
    );
  const isLoaded = hasSettled && !hasUnavailableEntries;
  const currentRefresh = platformEnv.isDesktop
    ? desktopAccountRefreshStarts.get(scope)
    : undefined;
  const marketRecords = desktopAccountMarketsMemory.get(scope);
  return {
    entries,
    loans,
    // Whose markets these are, for what is remembered per account
    accountScope: scope,
    // Existing entries remain available while a changed market list loads.
    isLoaded,
    hasSettled,
    // Home can refresh the shared markets while Portfolio stays mounted.
    // Only the accepted snapshot for each market can restore Supply.
    isRefreshPending:
      currentRefresh !== undefined &&
      markets.some(
        (market) =>
          marketRecords?.get(buildBorrowMarketKey(market))?.refreshStartedAt !==
          currentRefresh,
      ),
    // The guide can stay visible across polls for the same verified account
    // and market set. Transaction entry still requires the current generation.
    hasPositionSnapshot:
      matchesAccountMarkets &&
      result.requestGeneration !== undefined &&
      projectedEntries.length === markets.length &&
      !hasUnavailableEntries,
    hasError: Boolean(
      isScopeUnavailable ||
      hasDroppedDebt ||
      (hasSettled && !isLoaded && !isLoading),
    ),
    refresh,
  };
}

type IWalletAccount = {
  accountId: string;
  networkId: string;
  apiAddress?: string;
  payerLabel?: string;
};
type IWalletCache = {
  scope?: string;
  sharedScope?: string;
  accounts: IWalletAccount[];
  groups: Map<string, IEarnDesktopWalletTokenGroup>;
  hasTokens: boolean;
  accountsVerified?: boolean;
  hasError?: boolean;
  localFailures?: Map<string, number>;
  unverifiedNetworkKeys?: string[];
  unverifiedNetworkIds?: string[];
  sequence?: number;
};
type IWalletFreshGroup = {
  group: IEarnDesktopWalletTokenGroup;
  fetchedAt: number;
  sequence: number;
  hasError?: boolean;
};
type IWalletFreshRead = {
  sequence: number;
  result: Promise<IWalletFreshGroup>;
};
type IWalletFresh = {
  scope?: string;
  sharedScope?: string;
  groups: Map<string, IWalletFreshGroup>;
  failedAttempts?: Map<string, number>;
  failedFreshKeys?: Map<string, number>;
};
const INITIAL_WALLET_CACHE: IWalletCache = {
  accounts: [],
  groups: new Map(),
  hasTokens: false,
};
const INITIAL_WALLET_FRESH: IWalletFresh = { groups: new Map() };
const EMPTY_HOLDINGS = new Map<string, IEarnDesktopWalletHolding>();
const EMPTY_NETWORK_GROUPS: IEarnDesktopWalletNetworkGroup[] = [];
const EMPTY_NETWORK_IDS: string[] = [];
// Names these fetches for aborts and logs
const WALLET_HOLDINGS_FLAG = 'earn-desktop-home-holdings';
// A list this recent is kept when the page regains focus or another network
// joins the Earn lists; a settled transaction fetches every list again
const WALLET_LIST_MAX_AGE = timerUtils.getTimeDurationMs({ seconds: 30 });
// Matches earnFirstFrameCache FRESH_MS (2 minutes) so republishing a merged
// firstFrame for another network never treats an expired group as fresh.
const WALLET_FRESH_AUTHORITATIVE_MAX_AGE = timerUtils.getTimeDurationMs({
  minute: 2,
});
let walletFreshSequence = 0;
const walletFreshReads = new Map<string, IWalletFreshRead>();
// A network can finish while another view is still building its balance list.
const recentWalletFreshGroups = new LRUCache<string, IWalletFreshGroup>({
  max: 128,
  ttl: WALLET_LIST_MAX_AGE,
});
appEventBus.on(EAppEventBusNames.WalletClear, () => {
  walletFreshReads.clear();
  recentWalletFreshGroups.clear();
});
let walletCacheSequence = 0;
let walletSharedVersion = 0;
const walletSharedListeners = new Set<() => void>();
const subscribeWalletShared = (listener: () => void) => {
  walletSharedListeners.add(listener);
  return () => walletSharedListeners.delete(listener);
};
const getWalletSharedVersion = () => walletSharedVersion;
const notifyWalletShared = () => {
  walletSharedVersion += 1;
  walletSharedListeners.forEach((listener) => listener());
};

const walletGroupKey = ({ accountId, networkId }: IWalletAccount) =>
  `${accountId}|${networkId}`;

function readWalletFreshGroup({
  requestKey,
  afterSequence,
  load,
}: {
  requestKey?: string;
  afterSequence: number;
  load: () => Promise<IEarnDesktopWalletTokenGroup>;
}): IWalletFreshRead {
  const pending = requestKey ? walletFreshReads.get(requestKey) : undefined;
  if (pending && pending.sequence > afterSequence) return pending;
  const recent = requestKey
    ? recentWalletFreshGroups.get(requestKey)
    : undefined;
  if (recent && recent.sequence > afterSequence) {
    return { sequence: recent.sequence, result: Promise.resolve(recent) };
  }

  const sequence = (walletFreshSequence += 1);
  const read: IWalletFreshRead = {
    sequence,
    result: load()
      .then((group) => {
        const result = { group, fetchedAt: Date.now(), sequence };
        if (requestKey && walletFreshReads.get(requestKey) === read) {
          recentWalletFreshGroups.set(requestKey, result);
        }
        return result;
      })
      .finally(() => {
        if (requestKey && walletFreshReads.get(requestKey) === read) {
          walletFreshReads.delete(requestKey);
        }
      }),
  };
  if (requestKey) {
    recentWalletFreshGroups.delete(requestKey);
    walletFreshReads.set(requestKey, read);
  }
  return read;
}

// Two sets of one account's fetched lists, each network's newer one: what
// one view fetched counts for the others (the home's lists of every network
// Earn offers on, for the Earn window that spans them)
function mergeWalletFreshGroups(
  a: Map<string, IWalletFreshGroup> | undefined,
  b: Map<string, IWalletFreshGroup> | undefined,
  useSequence: boolean,
) {
  const merged = new Map(a ?? []);
  b?.forEach((item, key) => {
    const kept = merged.get(key);
    if (
      !kept ||
      (useSequence
        ? kept.sequence < item.sequence
        : kept.fetchedAt < item.fetchedAt)
    ) {
      merged.set(key, item);
    }
  });
  return merged;
}

function mergeWalletFreshFailures(
  a: Map<string, number> | undefined,
  b: Map<string, number> | undefined,
) {
  const merged = new Map(a ?? []);
  b?.forEach((sequence, key) => {
    merged.set(key, Math.max(merged.get(key) ?? 0, sequence));
  });
  return merged;
}

function mergeWalletFreshSnapshots({
  base,
  incoming,
  scope,
  sharedScope,
  useSequence,
}: {
  base: IWalletFresh | undefined;
  incoming: IWalletFresh | undefined;
  scope: string;
  sharedScope: string;
  useSequence: boolean;
}): IWalletFresh | undefined {
  if (!base && !incoming) return undefined;
  if (base && !incoming) return { ...base, scope, sharedScope };
  if (!base && incoming) return { ...incoming, scope, sharedScope };
  const mergedGroups = mergeWalletFreshGroups(
    base?.groups,
    incoming?.groups,
    useSequence,
  );
  const mergedFailedAttempts = mergeWalletFreshFailures(
    base?.failedAttempts,
    incoming?.failedAttempts,
  );
  const mergedFailedFreshKeys = mergeWalletFreshFailures(
    base?.failedFreshKeys,
    incoming?.failedFreshKeys,
  );
  mergedGroups.forEach((item, key) => {
    const failure = mergedFailedAttempts.get(key);
    if (!item.hasError && failure !== undefined && item.sequence > failure) {
      mergedFailedAttempts.delete(key);
    }
    const freshFailure = mergedFailedFreshKeys.get(key);
    if (
      !item.hasError &&
      freshFailure !== undefined &&
      item.sequence > freshFailure
    ) {
      mergedFailedFreshKeys.delete(key);
    }
  });
  return {
    scope,
    sharedScope,
    groups: mergedGroups,
    failedAttempts: mergedFailedAttempts,
    failedFreshKeys: mergedFailedFreshKeys,
  };
}

/**
 * What the wallet holds of each token across networks, with its value. The
 * wallet home's cached lists answer at once; the networks Earn offers on are
 * then fetched again, so the balances this page acts on are current.
 */
export function useEarnDesktopWalletHoldings({
  isActive,
  refreshNetworkIds,
  isPaySource,
}: {
  isActive: boolean;
  isPaySource?: (group: IEarnDesktopWalletNetworkGroup) => boolean;
  /** Networks fetched again after the cache, sorted so the key holds still */
  refreshNetworkIds: string[];
}) {
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const currencyId = currencyInfo.id;
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const accountId = activeAccount?.account?.id;
  const indexedAccountId = activeAccount?.indexedAccount?.id;
  const selectedAccountId = selectedAccount.othersWalletAccountId;
  const activeIsExternal = Boolean(
    accountId && accountUtils.isExternalAccount({ accountId }),
  );
  const selectedIsExternal = Boolean(
    selectedAccountId &&
    accountUtils.isExternalAccount({ accountId: selectedAccountId }),
  );
  const ownerAccountId = selectedIsExternal ? selectedAccountId : accountId;
  const {
    ownerToken,
    validationRevision,
    sharedRevision,
    isReady: isOwnerReady,
    hasError: hasOwnerError,
    isCurrent: isOwnerCurrent,
    verifyCurrent: verifyOwnerCurrent,
    subscribe: subscribeOwner,
    retry: retryOwner,
  } = useVerifiedExternalWalletOwner(ownerAccountId);
  const isExternal = Boolean(
    isEarnDesktopDesignPlatform() && (activeIsExternal || selectedIsExternal),
  );
  const ownerReady = Boolean(
    !isExternal ||
    (accountId === ownerAccountId &&
      accountId === selectedAccountId &&
      !selectedAccount.indexedAccountId &&
      ownerToken &&
      isOwnerReady),
  );
  const enabledOnly = !accountUtils.isOthersAccount({
    accountId: accountId ?? '',
  });
  const shareEnabled =
    isEarnDesktopDesignPlatform() &&
    Boolean(accountId || indexedAccountId) &&
    enabledOnly;
  const accountScope = `${accountId ?? ''}|${indexedAccountId ?? ''}`;
  const cacheScope = isExternal
    ? `${accountScope}|external|${ownerToken ?? 'pending'}`
    : accountScope;
  const scope = isExternal
    ? `${cacheScope}|${validationRevision}`
    : accountScope;
  const sharedScope = isExternal
    ? `${cacheScope}|${sharedRevision}`
    : accountScope;
  const walletScope = useCommittedEarnScopeGuard(scope);
  const cacheSequence = useRef(0);
  // Another view's lists for this account (the home's, for the deposit
  // modal) start this one loaded; its own fetches then replace them
  const cacheKey = `wallet-cache:${cacheScope}`;
  const freshKey = `wallet-fresh:${cacheScope}`;
  const [keptCache] = useState(
    () => readFirstFrame<IWalletCache>(cacheKey) ?? INITIAL_WALLET_CACHE,
  );
  const [keptFresh] = useState(
    () => readFirstFrame<IWalletFresh>(freshKey) ?? INITIAL_WALLET_FRESH,
  );
  const publishRetainedRef = useRef<
    ((cache: IWalletCache, fresh?: IWalletFresh) => void) | undefined
  >(undefined);

  const cacheRef = useRef(keptCache);
  const {
    result: cache = INITIAL_WALLET_CACHE,
    run: runCache,
    setResult: setCache,
  } = usePromiseResult(
    async () => {
      // The numbers stay as they were while the page is in the background
      if (!ownerReady || (isExternal && !isOwnerCurrent())) {
        return INITIAL_WALLET_CACHE;
      }
      if (!isActive) {
        return cacheRef.current;
      }
      const isCurrent = walletScope.capture();
      cacheSequence.current += 1;
      const sequence = cacheSequence.current;
      walletCacheSequence += 1;
      const requestSequence = walletCacheSequence;
      let next: IWalletCache = {
        scope,
        sharedScope,
        accounts: [],
        groups: new Map(),
        hasTokens: false,
        accountsVerified:
          !accountId && !indexedAccountId && !selectedAccount.walletId,
        sequence: requestSequence,
      };
      if (accountId || indexedAccountId) {
        try {
          if (isExternal && !(await verifyOwnerCurrent())) {
            return INITIAL_WALLET_CACHE;
          }
          if (
            isExternal &&
            cacheRef.current.scope !== scope &&
            isCurrent() &&
            isOwnerCurrent() &&
            cacheSequence.current === sequence
          ) {
            const retained = readFirstFrame<IWalletCache>(cacheKey);
            if (retained) {
              const restored = { ...retained, scope, sharedScope };
              const retainedFresh = readFirstFrame<IWalletFresh>(freshKey);
              publishRetainedRef.current?.(
                restored,
                retainedFresh
                  ? { ...retainedFresh, scope, sharedScope }
                  : undefined,
              );
            }
          }
          const { accountsInfo } =
            await backgroundApiProxy.serviceAllNetwork.getAllNetworkAccounts({
              accountId: accountId ?? '',
              indexedAccountId,
              networkId: getNetworkIdsMap().onekeyall,
              deriveType: undefined,
              // The wallet home's rule: imported and watched accounts
              // keep networks the user turned off
              networksEnabledOnly: enabledOnly,
              excludeTestNetwork: true,
              ...(isExternal ? { skipCache: true } : undefined),
            });
          const localFailures = new Map<string, number>();
          const unverifiedNetworkKeys: string[] = [];
          const unverifiedNetworkIds: string[] = [];
          const verifiedAccounts = isExternal
            ? (
                await Promise.all(
                  accountsInfo.map(async (item) => {
                    try {
                      const actual =
                        await backgroundApiProxy.serviceAccount.getAccountAddressForApi(
                          {
                            accountId: item.accountId,
                            networkId: item.networkId,
                          },
                        );
                      const matches =
                        item.apiAddress &&
                        actual &&
                        (networkUtils.isEvmNetwork({
                          networkId: item.networkId,
                        })
                          ? item.apiAddress.toLowerCase() ===
                            actual.toLowerCase()
                          : item.apiAddress === actual);
                      if (matches) return item;
                    } catch {
                      // Keep the other networks when this address is unavailable.
                    }
                    unverifiedNetworkKeys.push(walletGroupKey(item));
                    unverifiedNetworkIds.push(item.networkId);
                    return undefined;
                  }),
                )
              ).filter((item) => item !== undefined)
            : accountsInfo;
          if (isExternal && !(await verifyOwnerCurrent())) {
            return INITIAL_WALLET_CACHE;
          }
          const locals =
            await backgroundApiProxy.serviceToken.getAccountsLocalTokens({
              accounts: verifiedAccounts.map((item) => ({
                accountId: item.accountId,
                networkId: item.networkId,
                accountAddress: item.apiAddress,
                xpub: item.accountXpub,
              })),
            });
          const groups = new Map<string, IEarnDesktopWalletTokenGroup>();
          locals.forEach((local) => {
            if (local) {
              groups.set(walletGroupKey(local), {
                tokens: [...local.tokenList, ...local.smallBalanceTokenList],
                map: local.tokenListMap,
              });
            }
          });
          if (isExternal) {
            locals.forEach((local, index) => {
              const item = verifiedAccounts[index];
              if (!local && item)
                localFailures.set(walletGroupKey(item), walletFreshSequence);
            });
          }
          if (isExternal && !(await verifyOwnerCurrent())) {
            return INITIAL_WALLET_CACHE;
          }
          next = {
            scope,
            sharedScope,
            accounts: verifiedAccounts.map((item) => ({
              accountId: item.accountId,
              networkId: item.networkId,
              payerLabel: networkUtils.isBTCNetwork(item.networkId)
                ? item.deriveInfo?.label
                : undefined,
              ...(isExternal ? { apiAddress: item.apiAddress } : undefined),
            })),
            groups,
            hasTokens: Array.from(groups.values()).some(
              (group) => group.tokens.length > 0,
            ),
            accountsVerified: true,
            localFailures,
            unverifiedNetworkKeys,
            unverifiedNetworkIds,
            sequence: requestSequence,
          };
        } catch {
          // Settles on what it had, so the tiles never shimmer forever
          if (cacheRef.current.scope === scope) {
            if (isExternal) {
              next = {
                ...cacheRef.current,
                hasError: true,
                sequence: requestSequence,
              };
            } else {
              // A new desktop result also resumes a pending forced fresh pass.
              next = isEarnDesktopDesignPlatform()
                ? { ...cacheRef.current }
                : cacheRef.current;
            }
          } else if (isExternal) {
            next.hasError = true;
          }
        }
      }
      if (
        isCurrent() &&
        (!isExternal || isOwnerCurrent()) &&
        cacheSequence.current === sequence
      ) {
        const latest = readFirstFrame<IWalletCache>(cacheKey, {
          orOlder: true,
        });
        if (
          (isExternal || (shareEnabled && latest?.accountsVerified)) &&
          latest?.sharedScope === sharedScope &&
          (latest.sequence ?? 0) > (next.sequence ?? 0)
        ) {
          next = { ...latest, scope };
        } else if (
          isExternal &&
          latest?.sharedScope === sharedScope &&
          latest.localFailures?.size
        ) {
          // Another view's successful local read cannot authorize an older RPC.
          const localFailures = new Map(latest.localFailures);
          next.localFailures?.forEach((seq, key) =>
            localFailures.set(key, Math.max(seq, localFailures.get(key) ?? 0)),
          );
          next = { ...next, localFailures };
        }
        cacheRef.current = next;
        keepFirstFrame(cacheKey, next);
        if (isExternal || (shareEnabled && next.accountsVerified))
          notifyWalletShared();
        return next;
      }
      return INITIAL_WALLET_CACHE;
    },
    [
      accountId,
      cacheKey,
      enabledOnly,
      shareEnabled,
      freshKey,
      indexedAccountId,
      isActive,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
      ownerReady,
      scope,
      selectedAccount.walletId,
      sharedScope,
      walletScope,
    ],
    {
      initResult: keptCache,
      revalidateOnFocus: true,
      resumeOnEffectReconnect: isEarnDesktopDesignPlatform(),
    },
  );

  // A bridge source can outlive its catalog entry. Once discovered, keep
  // checking it even if a failed read temporarily removes its token list.
  const [paySources, setPaySources] = useState<{
    scope: string;
    ids: string[];
  }>();
  const extraIds =
    isPaySource && paySources?.scope === scope
      ? paySources.ids
      : EMPTY_NETWORK_IDS;
  const refreshKey = extraIds.length
    ? [...new Set([...refreshNetworkIds, ...extraIds])].toSorted().join(',')
    : refreshNetworkIds.join(',');
  const freshRef = useRef(keptFresh);
  const freshRunRef = useRef(0);
  // A forced refresh remains pending until its current pass is accepted.
  const forcedRefreshRevision = useRef(0);
  const forcedRefreshAfterSequence = useRef(0);
  const settledForcedRefreshRevision = useRef(0);
  const legacyForcedRefresh = useRef(false);
  const { result: fresh = INITIAL_WALLET_FRESH, setResult: setFresh } =
    usePromiseResult(
      async () => {
        if (!ownerReady || (isExternal && !isOwnerCurrent())) {
          return INITIAL_WALLET_FRESH;
        }
        if (!isActive || cache.scope !== scope) {
          return freshRef.current;
        }
        freshRunRef.current += 1;
        const run = freshRunRef.current;
        const isCurrent = walletScope.capture();
        const isDesktopDesign = isEarnDesktopDesignPlatform();
        const forceRevision = forcedRefreshRevision.current;
        const isForced = isDesktopDesign
          ? forceRevision !== settledForcedRefreshRevision.current
          : legacyForcedRefresh.current;
        const forceAfterSequence =
          isDesktopDesign && isForced ? forcedRefreshAfterSequence.current : 0;
        if (!isDesktopDesign) legacyForcedRefresh.current = false;
        const wanted = new Set(refreshKey ? refreshKey.split(',') : []);
        // This view's lists, and any other view's of the account: one fetched
        // moments ago elsewhere isn't fetched again here
        const shared = readFirstFrame<IWalletFresh>(freshKey, {
          orOlder: true,
        });
        const previous = mergeWalletFreshGroups(
          freshRef.current.scope === scope
            ? freshRef.current.groups
            : undefined,
          shared?.sharedScope === sharedScope ? shared.groups : undefined,
          isDesktopDesign,
        );
        const previousFailures = mergeWalletFreshFailures(
          freshRef.current.scope === scope
            ? freshRef.current.failedAttempts
            : undefined,
          shared?.sharedScope === sharedScope
            ? shared.failedAttempts
            : undefined,
        );
        const previousFreshFailures = mergeWalletFreshFailures(
          freshRef.current.scope === scope
            ? freshRef.current.failedFreshKeys
            : undefined,
          shared?.sharedScope === sharedScope
            ? shared.failedFreshKeys
            : undefined,
        );
        const groups = new Map<string, IWalletFreshGroup>();
        const stale: IWalletAccount[] = [];
        const failedAttempts = new Map<string, number>();
        const failedFreshKeys = new Map<string, number>();
        const afterSequence = (key: string) =>
          Math.max(
            forceAfterSequence,
            previousFailures.get(key) ?? 0,
            previousFreshFailures.get(key) ?? 0,
            cache.localFailures?.get(key) ?? 0,
          );
        const isReusable = (kept: IWalletFreshGroup | undefined, key: string) =>
          kept &&
          !kept.hasError &&
          kept.sequence > afterSequence(key) &&
          (isDesktopDesign || !isForced) &&
          Date.now() - kept.fetchedAt < WALLET_LIST_MAX_AGE;
        const wantedAccounts = cache.accounts.filter((item) =>
          wanted.has(item.networkId),
        );
        wantedAccounts.forEach((item) => {
          const key = walletGroupKey(item);
          const kept = previous.get(key);
          if (kept && isReusable(kept, key)) {
            groups.set(key, kept);
          } else {
            stale.push(item);
          }
        });
        const limit = pLimit(REQUEST_CONCURRENCY);
        await Promise.all(
          stale.map((item) =>
            limit(async () => {
              const key = walletGroupKey(item);
              if (isExternal && !(await verifyOwnerCurrent())) return;
              if (isDesktopDesign) {
                const latest = readFirstFrame<IWalletFresh>(freshKey, {
                  orOlder: true,
                });
                const kept = latest?.groups.get(key);
                if (
                  latest?.sharedScope === sharedScope &&
                  kept &&
                  isReusable(kept, key) &&
                  kept.sequence > (latest.failedAttempts?.get(key) ?? 0) &&
                  kept.sequence > (latest.failedFreshKeys?.get(key) ?? 0)
                ) {
                  groups.set(key, kept);
                  return;
                }
              }
              const read = readWalletFreshGroup({
                requestKey: isDesktopDesign
                  ? stableStringify([
                      sharedScope,
                      key,
                      item.apiAddress,
                      currencyId,
                    ])
                  : undefined,
                afterSequence: afterSequence(key),
                load: async () => {
                  const response =
                    await backgroundApiProxy.serviceToken.fetchAccountTokens({
                      accountId: item.accountId,
                      networkId: item.networkId,
                      indexedAccountId,
                      flag: WALLET_HOLDINGS_FLAG,
                      hideSmallBalanceTokens: false,
                      hideRiskTokens: true,
                      excludeDeFiMarkedTokens: true,
                      saveToLocal: false,
                      isManualRefresh: false,
                      ...(isExternal
                        ? { expectedAccountAddress: item.apiAddress }
                        : undefined),
                    });
                  return {
                    tokens: [
                      ...response.tokens.data,
                      ...response.smallBalanceTokens.data,
                    ],
                    map: {
                      ...response.tokens.map,
                      ...response.smallBalanceTokens.map,
                    },
                  };
                },
              });
              try {
                const result = await read.result;
                if (isExternal && !(await verifyOwnerCurrent())) return;
                groups.set(key, result);
              } catch {
                failedFreshKeys.set(key, read.sequence);
                if (isExternal) failedAttempts.set(key, read.sequence);
                // A network that fails keeps its last list, else the cache's
                const kept = previous.get(key);
                if (kept) {
                  groups.set(
                    key,
                    isExternal
                      ? { ...kept, sequence: read.sequence, hasError: true }
                      : kept,
                  );
                }
              }
            }),
          ),
        );
        if (
          isEarnDesktopDesignPlatform() &&
          forcedRefreshRevision.current !== forceRevision &&
          isCurrent() &&
          (!isExternal || isOwnerCurrent())
        ) {
          return freshRef.current;
        }
        // A slower, older pass must not replace a newer one's lists
        if (
          isCurrent() &&
          (!isExternal || isOwnerCurrent()) &&
          run === freshRunRef.current
        ) {
          if (
            isEarnDesktopDesignPlatform() &&
            isForced &&
            forcedRefreshRevision.current === forceRevision
          ) {
            settledForcedRefreshRevision.current = forceRevision;
          }
          const latest = readFirstFrame<IWalletFresh>(freshKey, {
            orOlder: true,
          });
          const merged = mergeWalletFreshGroups(
            latest?.sharedScope === sharedScope ? latest.groups : undefined,
            groups,
            isDesktopDesign,
          );
          if (isDesktopDesign && !isExternal) {
            for (const key of groups.keys()) {
              const latestGroup = merged.get(key);
              if (latestGroup) groups.set(key, latestGroup);
            }
          }
          const failures = mergeWalletFreshFailures(
            latest?.sharedScope === sharedScope
              ? latest.failedAttempts
              : undefined,
            failedAttempts,
          );
          const mergedFailedFreshKeys = mergeWalletFreshFailures(
            latest?.sharedScope === sharedScope
              ? latest.failedFreshKeys
              : undefined,
            failedFreshKeys,
          );
          merged.forEach((item, key) => {
            const failure = failures.get(key);
            if (
              !item.hasError &&
              failure !== undefined &&
              item.sequence > failure
            )
              failures.delete(key);
            const freshFailure = mergedFailedFreshKeys.get(key);
            if (
              !item.hasError &&
              freshFailure !== undefined &&
              item.sequence > freshFailure
            ) {
              mergedFailedFreshKeys.delete(key);
            }
          });
          const next: IWalletFresh = {
            scope,
            sharedScope,
            groups: isExternal ? merged : groups,
            failedAttempts: failures,
            failedFreshKeys: mergedFailedFreshKeys,
          };
          freshRef.current = next;
          keepFirstFrame<IWalletFresh>(freshKey, {
            ...next,
            groups: merged,
            failedFreshKeys: mergedFailedFreshKeys,
          });
          notifyWalletShared();
          return next;
        }
        return INITIAL_WALLET_FRESH;
      },
      [
        cache,
        currencyId,
        freshKey,
        indexedAccountId,
        isActive,
        isExternal,
        isOwnerCurrent,
        verifyOwnerCurrent,
        ownerReady,
        refreshKey,
        scope,
        sharedScope,
        walletScope,
      ],
      {
        initResult: keptFresh,
        resumeOnEffectReconnect: isEarnDesktopDesignPlatform(),
      },
    );

  publishRetainedRef.current = (retainedCache, retainedFresh) => {
    cacheRef.current = retainedCache;
    setCache(retainedCache);
    if (retainedFresh) {
      freshRef.current = retainedFresh;
      setFresh(retainedFresh);
    }
  };

  useSyncExternalStore(
    subscribeWalletShared,
    getWalletSharedVersion,
    getWalletSharedVersion,
  );
  // A mounted view must keep newer account and failure information even
  // after the first frame expires. A new owner still needs a current read.
  const sharedCache = readFirstFrame<IWalletCache>(cacheKey, {
    orOlder: (isExternal || shareEnabled) && cache.scope === scope,
  });
  const visibleCache = useMemo(
    () =>
      (isExternal || (shareEnabled && sharedCache?.accountsVerified)) &&
      sharedCache?.sharedScope === sharedScope &&
      (sharedCache.sequence ?? 0) > (cache.sequence ?? 0)
        ? { ...sharedCache, scope }
        : cache,
    [cache, isExternal, scope, shareEnabled, sharedCache, sharedScope],
  );
  const sharedFresh = readFirstFrame<IWalletFresh>(freshKey);
  const retainedVisibleFreshRef = useRef<IWalletFresh | undefined>(undefined);
  if (
    retainedVisibleFreshRef.current &&
    (retainedVisibleFreshRef.current.sharedScope !== sharedScope ||
      (isExternal && (!ownerReady || !isOwnerCurrent())))
  ) {
    retainedVisibleFreshRef.current = undefined;
  }
  const retainedInScope = retainedVisibleFreshRef.current;
  const visibleFresh = useMemo<IWalletFresh>(() => {
    const useSequence = isEarnDesktopDesignPlatform();
    const inScopeShared =
      sharedFresh?.sharedScope === sharedScope ? sharedFresh : undefined;
    const localFresh = fresh.scope === scope ? fresh : undefined;
    const baseAndLocal = mergeWalletFreshSnapshots({
      base: retainedInScope,
      incoming: isExternal && inScopeShared ? undefined : localFresh,
      scope,
      sharedScope,
      useSequence,
    });
    const combined = mergeWalletFreshSnapshots({
      base: baseAndLocal,
      incoming: inScopeShared,
      scope,
      sharedScope,
      useSequence,
    });
    return combined ?? fresh;
  }, [fresh, isExternal, retainedInScope, scope, sharedFresh, sharedScope]);
  if (
    visibleFresh.scope === scope &&
    (!isExternal || (ownerReady && isOwnerCurrent()))
  ) {
    retainedVisibleFreshRef.current = visibleFresh;
  }

  const derived = useMemo(() => {
    if (
      !ownerReady ||
      (isExternal && !isOwnerCurrent()) ||
      visibleCache.scope !== scope
    ) {
      return {
        holdings: EMPTY_HOLDINGS,
        networkGroups: EMPTY_NETWORK_GROUPS,
        accountNetworkIds: EMPTY_NETWORK_IDS,
      };
    }
    const groups = new Map(visibleCache.groups);
    if (visibleFresh.scope === scope) {
      const allowed = new Set(visibleCache.accounts.map(walletGroupKey));
      visibleFresh.groups.forEach((item, key) => {
        if (allowed.has(key)) groups.set(key, item.group);
      });
    }
    if (isExternal) {
      if (visibleCache.hasError) groups.clear();
      visibleCache.localFailures?.forEach((failureSequence, key) => {
        const item =
          visibleFresh.scope === scope
            ? visibleFresh.groups.get(key)
            : undefined;
        if (!item || item.hasError || item.sequence <= failureSequence)
          groups.delete(key);
      });
      if (visibleFresh.scope === scope) {
        visibleFresh.failedAttempts?.forEach((_sequence, key) =>
          groups.delete(key),
        );
        visibleFresh.groups.forEach((item, key) => {
          if (item.hasError) groups.delete(key);
        });
      }
    }
    const accountsByGroup = new Map(
      visibleCache.accounts.map((item) => [walletGroupKey(item), item]),
    );
    return {
      holdings: sumWalletHoldings(Array.from(groups.values())),
      // The same lists a network at a time, for where each token sits
      networkGroups: Array.from(
        groups,
        ([key, group]): IEarnDesktopWalletNetworkGroup => {
          const split = key.lastIndexOf('|');
          return {
            ...group,
            accountId: key.slice(0, split),
            networkId: key.slice(split + 1),
            payerLabel: accountsByGroup.get(key)?.payerLabel,
          };
        },
      ),
      // Where the wallet can receive a token, holding any there or not
      accountNetworkIds: Array.from(
        new Set(visibleCache.accounts.map((item) => item.networkId)),
      ).toSorted(),
    };
  }, [
    visibleCache,
    visibleFresh,
    isExternal,
    isOwnerCurrent,
    ownerReady,
    scope,
  ]);
  // A refetch on focus answers with the same balances as new objects
  const holdings = useContentStable(derived.holdings);
  const networkGroups = useContentStable(derived.networkGroups);
  const accountNetworkIds = useContentStable(derived.accountNetworkIds);

  // A settled transaction moves wallet balances too
  const refresh = useCallback(() => {
    if (isEarnDesktopDesignPlatform()) {
      forcedRefreshAfterSequence.current = walletFreshSequence;
      forcedRefreshRevision.current += 1;
    } else {
      legacyForcedRefresh.current = true;
    }
    if (isExternal && !ownerReady) {
      return retryOwner().then(() => undefined);
    }
    return runCache({ alwaysSetState: true });
  }, [isExternal, ownerReady, retryOwner, runCache]);

  // Cached numbers show at once and the fetch corrects them quietly. With no
  // cache the page waits for the first fetch; networks the Earn lists add
  // later update the numbers in place
  // An external wallet fails as a whole only when its owner check or the
  // read of its accounts failed. A network whose balances could not be read
  // is left out, and the forms stay
  const hasError = Boolean(
    isExternal &&
    (hasOwnerError || (visibleCache.scope === scope && visibleCache.hasError)),
  );
  const isLoaded =
    ownerReady &&
    (!isExternal || (isOwnerCurrent() && !hasError)) &&
    visibleCache.scope === scope &&
    (visibleCache.hasTokens || !refreshKey || visibleFresh.scope === scope);
  const [, setFreshExpiryTick] = useState(0);
  const wantedNetworkSet = useMemo(
    () => new Set(refreshKey ? refreshKey.split(',').filter(Boolean) : []),
    [refreshKey],
  );
  const missingSources =
    isActive && isPaySource
      ? networkGroups
          .filter(
            (group) =>
              group.networkId &&
              !wantedNetworkSet.has(group.networkId) &&
              isPaySource(group),
          )
          .map((group) => group.networkId)
      : EMPTY_NETWORK_IDS;
  useEffect(() => {
    if (missingSources.length) {
      setPaySources({ scope, ids: [...extraIds, ...missingSources] });
    }
  }, [scope, extraIds, missingSources]);
  let hasAllWantedFreshGroups = false;
  let earliestFreshExpiryAt: number | undefined;
  if (
    visibleCache.scope === scope &&
    visibleCache.accountsVerified &&
    !visibleCache.unverifiedNetworkIds?.some((netId) =>
      wantedNetworkSet.has(netId),
    )
  ) {
    if (!wantedNetworkSet.size) {
      hasAllWantedFreshGroups = true;
    } else {
      const wantedAccounts = visibleCache.accounts.filter((item) =>
        wantedNetworkSet.has(item.networkId),
      );
      if (!wantedAccounts.length) {
        hasAllWantedFreshGroups = true;
      } else if (visibleFresh.scope === scope) {
        const now = Date.now();
        let minExpiryAt = Number.POSITIVE_INFINITY;
        const allFresh = wantedAccounts.every((item) => {
          const key = walletGroupKey(item);
          const groupEntry = visibleFresh.groups.get(key);
          if (!groupEntry || groupEntry.hasError) return false;
          const failedSeq = Math.max(
            visibleFresh.failedFreshKeys?.get(key) ?? 0,
            visibleFresh.failedAttempts?.get(key) ?? 0,
            visibleCache.localFailures?.get(key) ?? 0,
          );
          if (failedSeq > 0 && groupEntry.sequence <= failedSeq) {
            return false;
          }
          const expiryAt =
            groupEntry.fetchedAt + WALLET_FRESH_AUTHORITATIVE_MAX_AGE;
          if (now >= expiryAt) return false;
          if (expiryAt < minExpiryAt) {
            minExpiryAt = expiryAt;
          }
          return true;
        });
        hasAllWantedFreshGroups = allFresh;
        if (allFresh && Number.isFinite(minExpiryAt)) {
          earliestFreshExpiryAt = minExpiryAt;
        }
      }
    }
  }
  useEffect(() => {
    if (!isActive || earliestFreshExpiryAt === undefined) return undefined;
    const delay = Math.max(0, earliestFreshExpiryAt - Date.now());
    const timer = setTimeout(() => {
      setFreshExpiryTick((tick) => tick + 1);
    }, delay + 1);
    return () => clearTimeout(timer);
  }, [earliestFreshExpiryAt, isActive]);
  const isFreshLoaded =
    ownerReady &&
    (!isExternal || (isOwnerCurrent() && !hasError)) &&
    visibleCache.scope === scope &&
    !missingSources.length &&
    hasAllWantedFreshGroups;
  // The guide needs only Base. A local token list alone cannot establish
  // its balance; networkGroups already excludes revoked owners and failures.
  const isGuideBalanceReady = isExternal
    ? visibleFresh.scope === scope &&
      networkGroups.some(
        (group) =>
          group.accountId === ownerAccountId &&
          group.networkId === getEarnGuideNetworkId() &&
          visibleFresh.groups.has(walletGroupKey(group)),
      )
    : isLoaded;

  const accounts =
    ownerReady &&
    (!isExternal || isOwnerCurrent()) &&
    visibleCache.scope === scope
      ? visibleCache.accounts
      : INITIAL_WALLET_CACHE.accounts;
  return {
    holdings,
    networkGroups,
    accounts,
    accountNetworkIds,
    isLoaded,
    isFreshLoaded,
    isGuideBalanceReady,
    hasError,
    refresh,
    isExternalOwner: isExternal,
    ownerAccountId: isExternal ? ownerAccountId : undefined,
    ownerToken:
      isExternal && ownerReady && isOwnerCurrent() ? ownerToken : undefined,
    ownerRevision: validationRevision,
    isOwnerCurrent,
    verifyOwnerCurrent,
    subscribeOwner,
  };
}
