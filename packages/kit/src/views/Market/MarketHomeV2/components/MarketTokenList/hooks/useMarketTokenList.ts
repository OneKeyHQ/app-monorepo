import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks';
import { useNetworkLoadingAnalytics } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/hooks/useNetworkLoadingAnalytics';
import {
  discardMarketHomeTokenListSeedForInit,
  getMarketHomeTokenListSeedForInit,
} from '@onekeyhq/kit/src/views/Market/utils/marketHomeTokenListSeed';
import { markMarketReactPerf } from '@onekeyhq/kit/src/views/Market/utils/marketReactPerf';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { TIME_RANGE_TO_API_MAP } from '../../../types';
import {
  buildMarketNetworkLogoUriMap,
  getMarketTokenNetworkLogoUri,
  getNetworkLogoUri,
  marketTokenKey,
  transformApiItemToToken,
} from '../utils/tokenListHelpers';

import { fetchMarketTokenListForPlatform } from './marketTokenListPlatformApi';
import { getMarketTokenListApiNetworkId } from './marketTokenListQueryUtils';

import type { IMarketTokenListResponseWithSource } from './marketTokenListPlatformApiTypes';
import type { IMarketTimeRangeValue } from '../../../types';
import type { IMarketToken } from '../MarketTokenData';

interface IUseMarketTokenListParams {
  networkId: string;
  initialSortBy?: string;
  initialSortType?: 'asc' | 'desc';
  useApiDefaultSort?: boolean;
  pageSize?: number;
  type?: string;
  category?: string;
  timeRange?: IMarketTimeRangeValue;
  pollingInterval?: number;
  isTabActive?: boolean;
}

const MARKET_TOKEN_LIST_COLD_CACHE_FALLBACK_MAX_AGE_MS =
  timerUtils.getTimeDurationMs({ minute: 5 });
const MARKET_TOKEN_LIST_REVALIDATE_FORCE_REMOTE_MIN_INTERVAL_MS =
  timerUtils.getTimeDurationMs({ seconds: 3 });

type IMarketTokenListCacheEntry = {
  data: IMarketTokenListResponseWithSource;
  updatedAt: number;
};

function isUsableMarketTokenListCacheData(
  data: IMarketTokenListResponseWithSource | undefined,
) {
  return Boolean(
    data &&
    Array.isArray(data.list) &&
    !data.__fromSeed &&
    !data.__fromColdCacheFallback,
  );
}

function isFreshMarketTokenListCacheEntry(
  entry: IMarketTokenListCacheEntry | undefined,
): entry is IMarketTokenListCacheEntry {
  return (
    entry !== undefined &&
    Date.now() - entry.updatedAt <=
      MARKET_TOKEN_LIST_COLD_CACHE_FALLBACK_MAX_AGE_MS
  );
}

function getTrustedMarketTokenListCacheEntry(swrKey: string | undefined) {
  if (!swrKey) {
    return undefined;
  }

  const entry =
    swrCacheUtils.getWithTimestamp<IMarketTokenListResponseWithSource>(swrKey);
  const shouldRemoveEntry =
    entry !== undefined &&
    (!isUsableMarketTokenListCacheData(entry.data) ||
      !isFreshMarketTokenListCacheEntry(entry));

  if (shouldRemoveEntry) {
    swrCacheUtils.remove(swrKey);
    return undefined;
  }

  return entry;
}

const MARKET_TOKEN_PRIMITIVE_REUSE_FIELDS = [
  'id',
  'name',
  'symbol',
  'address',
  'decimals',
  'price',
  'change24h',
  'priceChangeRaw',
  'marketCap',
  'liquidity',
  'transactions',
  'uniqueTraders',
  'holders',
  'turnover',
  'tokenImageUri',
  'networkLogoUri',
  'networkId',
  'firstTradeTime',
  'chainId',
  'sortIndex',
  'isNative',
  'communityRecognized',
  'perpsCoin',
  'maxLeverage',
  'perpsSubtitle',
  // The 24h quote Market detail opens with; the list columns do not show it.
  'metricsTimeRange',
  'priceChange24hPercent',
  'price24hAgo',
  'volume24h',
] satisfies readonly (keyof Omit<
  IMarketToken,
  'tokenImageUris' | 'walletInfo' | 'stock'
>)[];

function isSameStringArray(a?: string[], b?: string[]) {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  return a.every((value, index) => value === b[index]);
}

function canReuseMarketToken(prev: IMarketToken, next: IMarketToken) {
  for (const field of MARKET_TOKEN_PRIMITIVE_REUSE_FIELDS) {
    if (prev[field] !== next[field]) {
      return false;
    }
  }

  if (!isSameStringArray(prev.tokenImageUris, next.tokenImageUris)) {
    return false;
  }

  if (
    prev.walletInfo?.buy !== next.walletInfo?.buy ||
    prev.walletInfo?.sell !== next.walletInfo?.sell
  ) {
    return false;
  }

  return prev.stock === next.stock;
}

function reuseStableMarketTokenRows({
  prev,
  next,
}: {
  prev: IMarketToken[];
  next: IMarketToken[];
}) {
  if (prev.length === 0 || next.length === 0) {
    return next;
  }

  const prevById = new Map(prev.map((item) => [item.id, item]));
  let changed = prev.length !== next.length;
  const reused = next.map((item, index) => {
    const prevItem = prevById.get(item.id);
    const nextItem =
      prevItem && canReuseMarketToken(prevItem, item) ? prevItem : item;
    if (prev[index] !== nextItem) {
      changed = true;
    }
    return nextItem;
  });

  return changed ? reused : prev;
}

function transformMarketTokenListResponse({
  response,
  networkId,
  networkLogoUriMap,
  networkLogoUri,
  timeRange,
}: {
  response: IMarketTokenListResponseWithSource | undefined;
  networkId: string;
  networkLogoUriMap: ReadonlyMap<string, string>;
  networkLogoUri: string;
  timeRange: IMarketTimeRangeValue | undefined;
}) {
  return dedupeMarketTokens(
    (response?.list ?? []).map((item) =>
      transformApiItemToToken(item, {
        chainId: networkId,
        networkLogoUriMap,
        networkLogoUri,
        timeRange,
      }),
    ),
  );
}

function dedupeMarketTokens(items: IMarketToken[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = marketTokenKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function mergeRefreshedFirstPageTokens({
  prevData,
  transformed,
  firstPageRowCount,
  preserveInitialRanking,
  preservePaginatedTail,
}: {
  prevData: IMarketToken[];
  transformed: IMarketToken[];
  firstPageRowCount: number;
  preserveInitialRanking: boolean;
  preservePaginatedTail: boolean;
}) {
  if (preserveInitialRanking && transformed.length > 0) {
    const nextByKey = new Map(
      transformed.map((item) => [marketTokenKey(item), item]),
    );
    return {
      rows: prevData.map((item) => nextByKey.get(marketTokenKey(item)) ?? item),
      preservedTail: false,
    };
  }

  if (preservePaginatedTail && prevData.length > firstPageRowCount) {
    const transformedKeys = new Set(
      transformed.map((item) => marketTokenKey(item)),
    );
    const tailRows = prevData
      .slice(firstPageRowCount)
      .filter((item) => !transformedKeys.has(marketTokenKey(item)));
    if (tailRows.length > 0) {
      return {
        rows: [...transformed, ...tailRows],
        preservedTail: true,
      };
    }
  }

  return {
    rows: transformed,
    preservedTail: false,
  };
}

function refreshMarketTokenNetworkLogos({
  data,
  networkId,
  networkLogoUriMap,
  networkLogoUri,
}: {
  data: IMarketToken[];
  networkId: string;
  networkLogoUriMap: ReadonlyMap<string, string>;
  networkLogoUri: string;
}) {
  let changed = false;
  const nextData = data.map((token) => {
    const nextNetworkLogoUri = getMarketTokenNetworkLogoUri({
      tokenNetworkId: token.networkId,
      chainId: networkId,
      networkLogoUriMap,
      networkLogoUri,
    });
    if (token.networkLogoUri === nextNetworkLogoUri) {
      return token;
    }

    changed = true;
    return {
      ...token,
      networkLogoUri: nextNetworkLogoUri,
    };
  });

  return changed ? nextData : data;
}

export function useMarketTokenList({
  networkId,
  initialSortBy: initialSortByProp,
  initialSortType: initialSortTypeProp,
  useApiDefaultSort = false,
  pageSize = 20,
  type,
  category,
  timeRange,
  pollingInterval = timerUtils.getTimeDurationMs({ seconds: 60 }),
  isTabActive,
}: IUseMarketTokenListParams) {
  const initialSortBy = useApiDefaultSort
    ? undefined
    : (initialSortByProp ?? 'v24hUSD');
  const initialSortType = useApiDefaultSort
    ? undefined
    : (initialSortTypeProp ?? 'desc');
  const timeFrame = timeRange ? TIME_RANGE_TO_API_MAP[timeRange] : undefined;
  const locale = useLocaleVariant();
  const timeRangeRef = useRef(timeRange);
  timeRangeRef.current = timeRange;
  const {
    minLiquidity,
    networkList,
    isLoading: isBasicConfigLoading,
  } = useMarketBasicConfig();
  const { trackNetworkLoading } = useNetworkLoadingAnalytics();
  const [sortBy, setSortBy] = useState<string | undefined>(initialSortBy);
  const [sortType, setSortType] = useState<'asc' | 'desc' | undefined>(
    initialSortType,
  );

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isLoadMoreError, setIsLoadMoreError] = useState(false);
  const [isNetworkSwitching, setIsNetworkSwitching] = useState(false);
  const [errorQueryKey, setErrorQueryKey] = useState<string>();
  const forceRemoteFirstPageRef = useRef(false);
  const lastRemoteFirstPageFetchAtRef = useRef(0);
  const firstPageRequestSequenceRef = useRef(0);
  const loadMoreRequestRef = useRef<object | undefined>(undefined);
  const [hasReachedEnd, setHasReachedEnd] = useState(false);
  const maxPages = 5;

  const networkLogoUriMap = useMemo(
    () => buildMarketNetworkLogoUriMap(networkList),
    [networkList],
  );
  const networkLogoUri = useMemo(
    () => networkLogoUriMap.get(networkId) || getNetworkLogoUri(networkId),
    [networkId, networkLogoUriMap],
  );
  const networkLogoUriMapRef = useRef(networkLogoUriMap);
  networkLogoUriMapRef.current = networkLogoUriMap;
  const networkLogoUriRef = useRef(networkLogoUri);
  networkLogoUriRef.current = networkLogoUri;
  const hasNetworkId = Boolean(networkId);

  // Check if "All Networks" is selected
  const isAllNetworks = useMemo(
    () => networkUtils.isAllNetwork({ networkId }),
    [networkId],
  );

  // Stocks and All Networks both request the unfiltered asset universe.
  const apiNetworkId = getMarketTokenListApiNetworkId({
    networkId,
    isAllNetworks,
    type,
  });
  const currentQueryKey = useMemo(
    () =>
      JSON.stringify({
        apiNetworkId,
        sortBy,
        sortType,
        pageSize,
        minLiquidity,
        type,
        category,
        timeFrame,
        networkId,
        locale,
      }),
    [
      apiNetworkId,
      sortBy,
      sortType,
      pageSize,
      minLiquidity,
      type,
      category,
      timeFrame,
      networkId,
      locale,
    ],
  );
  const currentQueryKeyRef = useRef(currentQueryKey);
  currentQueryKeyRef.current = currentQueryKey;
  const bypassWebSeedOnceRef = useRef(false);
  const forcedRemoteProvisionalQueryKeysRef = useRef<Set<string>>(new Set());
  const marketTokenListSwrKey = useMemo(() => {
    if (!hasNetworkId) {
      return undefined;
    }
    return swrKeys.marketHomeTokenList({
      networkId: apiNetworkId,
      locale,
      sortBy,
      sortType,
      pageSize,
      minLiquidity,
      type,
      category,
      timeFrame,
    });
  }, [
    apiNetworkId,
    hasNetworkId,
    locale,
    minLiquidity,
    pageSize,
    sortBy,
    sortType,
    category,
    timeFrame,
    type,
  ]);
  const cachedMarketTokenListEntry = useMemo(() => {
    // `usePromiseResult` synchronously replays any value under swrKey during
    // render. Market owns the token-list freshness policy, so stale or
    // provisional entries must be removed before that hook sees the key.
    return getTrustedMarketTokenListCacheEntry(marketTokenListSwrKey);
  }, [marketTokenListSwrKey]);
  const shouldUseMarketHomeTokenListSeedForCurrentQuery =
    platformEnv.isWeb &&
    hasNetworkId &&
    apiNetworkId === '' &&
    sortBy === undefined &&
    sortType === undefined &&
    pageSize === 20 &&
    minLiquidity === 5000 &&
    type === 'trending' &&
    category === undefined &&
    timeFrame === '2';
  const marketTokenListSeedInitResult = useMemo(() => {
    // The HTML bootstrap seed is only a first-page fallback for a brand-new
    // web load. A valid local SWR cache is usually fresher, so seed is used
    // only when there is no trusted cache for the current default query.
    if (!shouldUseMarketHomeTokenListSeedForCurrentQuery) {
      return undefined;
    }
    if (cachedMarketTokenListEntry) {
      // If cache wins the first frame, drop the one-shot HTML seed so it
      // cannot be reused later after that cache ages out.
      discardMarketHomeTokenListSeedForInit();
      return undefined;
    }

    return getMarketHomeTokenListSeedForInit();
  }, [
    cachedMarketTokenListEntry,
    shouldUseMarketHomeTokenListSeedForCurrentQuery,
  ]);
  const initialCachedRankingQueryRef = useRef(
    platformEnv.isDesktop && cachedMarketTokenListEntry?.data.list.length
      ? currentQueryKey
      : undefined,
  );
  const preservedInitialRankingResultRef = useRef<
    IMarketTokenListResponseWithSource | undefined
  >(undefined);
  const trustedMarketTokenListFallbackRef = useRef(cachedMarketTokenListEntry);
  const trustedMarketTokenListSwrKeyRef = useRef(marketTokenListSwrKey);
  const hasTrustedMarketTokenListCacheRef = useRef(
    Boolean(cachedMarketTokenListEntry),
  );
  hasTrustedMarketTokenListCacheRef.current = Boolean(
    cachedMarketTokenListEntry,
  );
  if (trustedMarketTokenListSwrKeyRef.current !== marketTokenListSwrKey) {
    trustedMarketTokenListSwrKeyRef.current = marketTokenListSwrKey;
    trustedMarketTokenListFallbackRef.current = cachedMarketTokenListEntry;
  }
  const [remoteFirstPageLoadedQueryKey, setRemoteFirstPageLoadedQueryKey] =
    useState<string>();
  const remoteFirstPageLoadedQueryKeyRef = useRef(
    remoteFirstPageLoadedQueryKey,
  );
  remoteFirstPageLoadedQueryKeyRef.current = remoteFirstPageLoadedQueryKey;
  const pendingRemoteFirstPageLoadedQueryKeyRef = useRef<string | undefined>(
    undefined,
  );
  const latestAuthoritativeFirstPageResultRef = useRef<
    | {
        queryKey: string;
        result: IMarketTokenListResponseWithSource;
      }
    | undefined
  >(undefined);

  const {
    result: apiResult,
    isLoading,
    run: fetchMarketTokenList,
  } = usePromiseResult<IMarketTokenListResponseWithSource | undefined>(
    async () => {
      if (!hasNetworkId) {
        return undefined;
      }
      const requestQueryKey = currentQueryKey;
      firstPageRequestSequenceRef.current += 1;
      const requestSequence = firstPageRequestSequenceRef.current;
      if (platformEnv.isNative) {
        loadMoreRequestRef.current = undefined;
        setIsLoadingMore(false);
      }
      const shouldAllowColdCacheFallback =
        remoteFirstPageLoadedQueryKeyRef.current !== requestQueryKey;
      pendingRemoteFirstPageLoadedQueryKeyRef.current = undefined;
      const shouldBypassWebSeed =
        platformEnv.isWeb &&
        (bypassWebSeedOnceRef.current ||
          hasTrustedMarketTokenListCacheRef.current);
      bypassWebSeedOnceRef.current = false;
      const isSameQueryRevalidation =
        remoteFirstPageLoadedQueryKeyRef.current === requestQueryKey &&
        lastRemoteFirstPageFetchAtRef.current > 0 &&
        Date.now() - lastRemoteFirstPageFetchAtRef.current >=
          MARKET_TOKEN_LIST_REVALIDATE_FORCE_REMOTE_MIN_INTERVAL_MS;
      const forceRemote =
        shouldBypassWebSeed ||
        forceRemoteFirstPageRef.current ||
        isSameQueryRevalidation;
      forceRemoteFirstPageRef.current = false;
      let response: IMarketTokenListResponseWithSource;
      try {
        response = await fetchMarketTokenListForPlatform(
          {
            networkId: apiNetworkId,
            sortBy,
            sortType,
            page: 1,
            limit: pageSize,
            minLiquidity,
            type,
            category,
            timeFrame,
          },
          forceRemote ? { forceRemote: true } : undefined,
        );
      } catch (error) {
        if (
          currentQueryKeyRef.current === requestQueryKey &&
          firstPageRequestSequenceRef.current === requestSequence
        ) {
          setErrorQueryKey(requestQueryKey);
          setIsNetworkSwitching(false);
        }
        const latestAuthoritativeResult =
          latestAuthoritativeFirstPageResultRef.current;
        if (
          latestAuthoritativeResult?.queryKey === requestQueryKey &&
          remoteFirstPageLoadedQueryKeyRef.current === requestQueryKey &&
          currentQueryKeyRef.current === requestQueryKey
        ) {
          return latestAuthoritativeResult.result;
        }

        const cachedEntry = trustedMarketTokenListFallbackRef.current;
        if (
          shouldAllowColdCacheFallback &&
          isFreshMarketTokenListCacheEntry(cachedEntry) &&
          currentQueryKeyRef.current === requestQueryKey
        ) {
          return {
            ...cachedEntry.data,
            __fromColdCacheFallback: true,
          };
        }
        if (!platformEnv.isNative) throw error;
        return undefined;
      }
      const responseWithSource = response;
      if (
        currentQueryKeyRef.current !== requestQueryKey ||
        (platformEnv.isNative &&
          firstPageRequestSequenceRef.current !== requestSequence)
      ) {
        return undefined;
      }
      if (
        currentQueryKeyRef.current === requestQueryKey &&
        firstPageRequestSequenceRef.current === requestSequence
      ) {
        setErrorQueryKey(undefined);
      }
      const nextResult = {
        list: response.list,
        total: response.total,
        __fromSeed: responseWithSource.__fromSeed,
        __fromColdCacheFallback: responseWithSource.__fromColdCacheFallback,
      };
      if (
        !responseWithSource.__fromSeed &&
        !responseWithSource.__fromColdCacheFallback &&
        Array.isArray(responseWithSource.list)
      ) {
        const fetchedAt = Date.now();
        lastRemoteFirstPageFetchAtRef.current = fetchedAt;
        pendingRemoteFirstPageLoadedQueryKeyRef.current = requestQueryKey;
        trustedMarketTokenListFallbackRef.current = {
          data: nextResult,
          updatedAt: fetchedAt,
        };
        latestAuthoritativeFirstPageResultRef.current = {
          queryKey: requestQueryKey,
          result: nextResult,
        };
      }
      // Cache the authoritative ranking, but keep the already-painted desktop
      // membership and order through the first automatic quote refresh.
      preservedInitialRankingResultRef.current =
        requestSequence === 1 &&
        !forceRemote &&
        initialCachedRankingQueryRef.current === requestQueryKey
          ? nextResult
          : undefined;
      return nextResult;
    },
    [
      hasNetworkId,
      apiNetworkId,
      sortBy,
      sortType,
      pageSize,
      minLiquidity,
      type,
      category,
      currentQueryKey,
      timeFrame,
    ],
    {
      checkIsFocused: !platformEnv.isWeb || isTabActive !== undefined,
      overrideIsFocused:
        isTabActive === undefined
          ? undefined
          : (focused) =>
              platformEnv.isWeb ? isTabActive : focused && isTabActive,
      // Native pages can mount before the default network is initialized.
      // usePromiseResult captures watchLoading when its runner is created.
      watchLoading: platformEnv.isNative || hasNetworkId,
      undefinedResultIfError: true,
      pollingInterval,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      initResult: marketTokenListSeedInitResult,
      swrKey: marketTokenListSwrKey,
      swrShouldPersist: (result) =>
        Boolean(
          result &&
          Array.isArray(result.list) &&
          !result.__fromSeed &&
          !result.__fromColdCacheFallback,
        ),
    },
  );

  // Seed and SWR values are available synchronously during render. Initialize
  // the table rows from that value so remounting Market never starts from an
  // empty list while the same cached response waits for an effect.
  const [transformedDataState, setTransformedDataState] = useState<{
    data: IMarketToken[];
    queryKey: string;
  }>(() => ({
    data: transformMarketTokenListResponse({
      response: apiResult,
      networkId,
      networkLogoUriMap,
      networkLogoUri,
      timeRange: timeRangeRef.current,
    }),
    queryKey: currentQueryKey,
  }));
  const paginationStateRef = useRef({
    currentPage,
    firstPageRowCount: transformedDataState.data.length,
    shouldResetOnNextApiResult: false,
    queryKey: transformedDataState.queryKey,
    data: transformedDataState.data,
  });
  paginationStateRef.current.currentPage = currentPage;
  paginationStateRef.current.queryKey = transformedDataState.queryKey;
  paginationStateRef.current.data = transformedDataState.data;
  const hasCurrentQueryState =
    transformedDataState.queryKey === currentQueryKey;
  const hasCurrentQueryData =
    hasCurrentQueryState || Boolean(cachedMarketTokenListEntry?.data);
  const transformedData = hasCurrentQueryState
    ? transformedDataState.data
    : transformMarketTokenListResponse({
        response: cachedMarketTokenListEntry?.data,
        networkId,
        networkLogoUriMap,
        networkLogoUri,
        timeRange: timeRangeRef.current,
      });

  const previousLoadingStateRef = useRef({
    isLoading,
    queryKey: currentQueryKey,
  });

  useEffect(() => {
    const previous = previousLoadingStateRef.current;
    previousLoadingStateRef.current = { isLoading, queryKey: currentQueryKey };

    if (isLoading === true && transformedData.length === 0) {
      setIsNetworkSwitching(true);
      return;
    }

    // A fast failure may settle before the loading render commits. Clear it
    // only within the same query so an old request cannot discard new rows.
    if (
      hasNetworkId &&
      previous.queryKey === currentQueryKey &&
      previous.isLoading !== false &&
      isLoading === false &&
      apiResult === undefined
    ) {
      setTransformedDataState({ data: [], queryKey: currentQueryKey });
      setIsNetworkSwitching(false);
    }
  }, [
    apiResult,
    currentQueryKey,
    hasNetworkId,
    isLoading,
    transformedData.length,
  ]);

  const isCurrentQueryError = errorQueryKey === currentQueryKey;
  // When query parameters (e.g. sort, time range, category, network) change
  // without a cache hit, `transformedData` clears synchronously while
  // `usePromiseResult`'s `isLoading` only flips in an effect. Treat that
  // unsettled transition frame as loading so the list does not flash "No Data"
  // (OK-61779).
  const isPendingQueryTransition =
    hasNetworkId && !hasCurrentQueryData && !isCurrentQueryError;
  const effectiveIsLoading = hasNetworkId
    ? isLoading !== false || isPendingQueryTransition
    : isBasicConfigLoading !== false;
  const isSeedResult = Boolean(apiResult?.__fromSeed);
  const isColdCacheFallbackResult = Boolean(apiResult?.__fromColdCacheFallback);
  const isAwaitingRemoteFirstPageResult =
    hasNetworkId && remoteFirstPageLoadedQueryKey !== currentQueryKey;
  // A normal SWR hit is still a cached page 1. Keep pagination locked until a
  // remote page 1 lands, otherwise page 2 can be appended before page 1 gets
  // revalidated and then replaced.
  const isProvisionalFirstPageResult =
    isSeedResult ||
    isColdCacheFallbackResult ||
    isAwaitingRemoteFirstPageResult;
  const isProvisionalFirstPageResultRef = useRef(isProvisionalFirstPageResult);
  isProvisionalFirstPageResultRef.current = isProvisionalFirstPageResult;
  const shouldForceRemoteForProvisionalFirstPageResult =
    isSeedResult || isColdCacheFallbackResult;
  let provisionalFirstPageSource: 'seed' | 'cold-cache' | undefined;
  if (isSeedResult) {
    provisionalFirstPageSource = 'seed';
  } else if (isColdCacheFallbackResult) {
    provisionalFirstPageSource = 'cold-cache';
  }

  useEffect(() => {
    if (
      !platformEnv.isWeb ||
      !shouldForceRemoteForProvisionalFirstPageResult ||
      !hasNetworkId ||
      !provisionalFirstPageSource
    ) {
      return undefined;
    }

    const requestQueryKey = currentQueryKeyRef.current;
    const forcedRemoteKey = `${provisionalFirstPageSource}:${requestQueryKey}`;
    if (forcedRemoteProvisionalQueryKeysRef.current.has(forcedRemoteKey)) {
      return undefined;
    }
    forcedRemoteProvisionalQueryKeysRef.current.add(forcedRemoteKey);

    const timer = setTimeout(() => {
      if (currentQueryKeyRef.current !== requestQueryKey) {
        return;
      }
      bypassWebSeedOnceRef.current = true;
      void fetchMarketTokenList().catch(() => undefined);
    }, 0);
    return () => clearTimeout(timer);
  }, [
    fetchMarketTokenList,
    hasNetworkId,
    provisionalFirstPageSource,
    shouldForceRemoteForProvisionalFirstPageResult,
  ]);

  useEffect(() => {
    if (
      !apiResult ||
      apiResult.__fromSeed ||
      apiResult.__fromColdCacheFallback
    ) {
      return;
    }

    const pendingQueryKey = pendingRemoteFirstPageLoadedQueryKeyRef.current;
    if (!pendingQueryKey) {
      return;
    }
    if (pendingQueryKey !== currentQueryKey) {
      pendingRemoteFirstPageLoadedQueryKeyRef.current = undefined;
      return;
    }

    // Unlock pagination only after the remote page 1 result is the rendered
    // apiResult, not merely after the request promise resolves.
    pendingRemoteFirstPageLoadedQueryKeyRef.current = undefined;
    remoteFirstPageLoadedQueryKeyRef.current = pendingQueryKey;
    setRemoteFirstPageLoadedQueryKey(pendingQueryKey);
  }, [apiResult, currentQueryKey]);

  useEffect(() => {
    if (!hasNetworkId || !apiResult || !apiResult.list) {
      return;
    }

    const transformStart =
      platformEnv.isWeb && typeof performance !== 'undefined'
        ? performance.now()
        : 0;
    const transformed = transformMarketTokenListResponse({
      response: apiResult,
      networkId,
      networkLogoUriMap: networkLogoUriMapRef.current,
      networkLogoUri: networkLogoUriRef.current,
      timeRange: timeRangeRef.current,
    });
    const transformDuration =
      transformStart > 0 ? performance.now() - transformStart : undefined;
    markMarketReactPerf({
      name: 'useMarketTokenList.transform',
      phase: 'measure',
      duration: transformDuration,
      detail: {
        count: apiResult.list.length,
        source: apiResult.__fromSeed ? 'seed' : 'remote',
        networkId,
        type,
        category,
        timeFrame,
      },
    });

    // Update only rows whose visible fields changed so Table row memoization can
    // survive seed -> remote refresh and polling updates. When a paginated list
    // receives an automatic first-page refresh (e.g. tab switch or focus
    // revalidation), keep already-loaded pages 2..N (never displaced page-1
    // rows) so `loadedPageCount` does not inflate and skip unloaded pages.
    const paginationSnapshot = paginationStateRef.current;
    const shouldResetPagination = paginationSnapshot.shouldResetOnNextApiResult;
    paginationSnapshot.shouldResetOnNextApiResult = false;
    const prevFirstPageRowCount = paginationSnapshot.firstPageRowCount;
    const preserveInitialRanking =
      apiResult === preservedInitialRankingResultRef.current;
    const preservePaginatedTail =
      !shouldResetPagination && paginationSnapshot.currentPage > 1;
    const previewMerged =
      paginationSnapshot.queryKey === currentQueryKey
        ? mergeRefreshedFirstPageTokens({
            prevData: paginationSnapshot.data,
            transformed,
            firstPageRowCount: prevFirstPageRowCount,
            preserveInitialRanking,
            preservePaginatedTail,
          })
        : { rows: transformed, preservedTail: false };

    paginationSnapshot.firstPageRowCount = transformed.length;

    setTransformedDataState((prev) => {
      const isSameQuery = prev.queryKey === currentQueryKey;
      const merged = isSameQuery
        ? mergeRefreshedFirstPageTokens({
            prevData: prev.data,
            transformed,
            firstPageRowCount: prevFirstPageRowCount,
            preserveInitialRanking,
            preservePaginatedTail,
          })
        : { rows: transformed, preservedTail: false };
      return {
        data: reuseStableMarketTokenRows({
          prev: isSameQuery ? prev.data : [],
          next: merged.rows,
        }),
        queryKey: currentQueryKey,
      };
    });
    const nextTotal = apiResult.total || 0;
    const isAuthoritativeRefresh =
      !apiResult.__fromSeed && !apiResult.__fromColdCacheFallback;
    if (!previewMerged.preservedTail) {
      setCurrentPage(1);
      setHasReachedEnd(false);
    } else if (
      isAuthoritativeRefresh &&
      nextTotal > previewMerged.rows.length
    ) {
      setHasReachedEnd(false);
    }
    setIsLoadMoreError(false);

    // Track network loading analytics
    trackNetworkLoading(networkId, apiResult.list.length);

    // Reset network switching state when new data arrives
    setIsNetworkSwitching(false);
  }, [
    apiResult,
    currentQueryKey,
    hasNetworkId,
    networkId,
    timeFrame,
    trackNetworkLoading,
    type,
    category,
  ]);

  useEffect(() => {
    if (!hasNetworkId) {
      return;
    }

    setTransformedDataState((prev) => {
      if (prev.queryKey !== currentQueryKey) {
        return prev;
      }
      const nextData = refreshMarketTokenNetworkLogos({
        data: prev.data,
        networkId,
        networkLogoUriMap,
        networkLogoUri,
      });
      return nextData === prev.data ? prev : { ...prev, data: nextData };
    });
  }, [
    currentQueryKey,
    hasNetworkId,
    networkId,
    networkLogoUriMap,
    networkLogoUri,
  ]);

  // Reset pagination when networkId, sortBy, or sortType changes
  useEffect(() => {
    if (platformEnv.isNative) loadMoreRequestRef.current = undefined;
    setCurrentPage(1);
    setIsLoadingMore(false);
    setHasReachedEnd(false);
    setIsLoadMoreError(false);
    // Don't clear data immediately to avoid UI flicker
    // The data will be replaced when new API result arrives
  }, [networkId, sortBy, sortType, type, category, timeFrame]);

  // Handle network switching - separate effect to track networkId changes specifically
  useEffect(() => {
    if (!hasNetworkId) {
      setIsNetworkSwitching(false);
      return;
    }
    setIsNetworkSwitching(true);
  }, [hasNetworkId, networkId]);

  const isPreservingInitialRanking =
    apiResult !== undefined &&
    apiResult === preservedInitialRankingResultRef.current;
  const paginationTokenCount = isPreservingInitialRanking
    ? apiResult.list.length
    : transformedData.length;
  const totalCount = apiResult?.total || 0;

  const totalPages = useMemo(() => {
    return totalCount > 0 ? Math.ceil(totalCount / pageSize) : 1;
  }, [totalCount, pageSize]);
  const loadedPageCount = useMemo(
    () =>
      Math.max(currentPage, Math.ceil(paginationTokenCount / pageSize) || 1),
    [currentPage, pageSize, paginationTokenCount],
  );

  const refresh = useCallback(() => {
    // Don't clear data immediately - let new data load first
    if (platformEnv.isWeb && isProvisionalFirstPageResult) {
      bypassWebSeedOnceRef.current = true;
    }
    void fetchMarketTokenList().catch(() => undefined);
  }, [fetchMarketTokenList, isProvisionalFirstPageResult]);

  const loadMore = useCallback(async () => {
    // Check if we can load more pages
    if (
      isProvisionalFirstPageResult ||
      isLoadingMore ||
      (platformEnv.isNative && loadMoreRequestRef.current !== undefined) ||
      loadedPageCount >= maxPages ||
      loadedPageCount >= totalPages ||
      (totalCount > 0 && paginationTokenCount >= totalCount) ||
      !hasNetworkId ||
      effectiveIsLoading ||
      hasReachedEnd
    ) {
      return;
    }

    if (isPreservingInitialRanking) {
      // Pagination is an explicit list update. Reconcile the cached first page
      // with the authoritative response before appending its next page.
      preservedInitialRankingResultRef.current = undefined;
      setTransformedDataState({
        data: transformMarketTokenListResponse({
          response: apiResult,
          networkId,
          networkLogoUriMap: networkLogoUriMapRef.current,
          networkLogoUri: networkLogoUriRef.current,
          timeRange: timeRangeRef.current,
        }),
        queryKey: currentQueryKeyRef.current,
      });
    }
    const nextPage = loadedPageCount + 1;
    const requestQueryKey = currentQueryKeyRef.current;
    const request = {};
    const firstPageRequestSequence = firstPageRequestSequenceRef.current;
    if (platformEnv.isNative) loadMoreRequestRef.current = request;

    setIsLoadingMore(true);
    setIsLoadMoreError(false);

    try {
      // Load the next page
      const response = await fetchMarketTokenListForPlatform({
        networkId: apiNetworkId,
        sortBy,
        sortType,
        page: nextPage,
        limit: pageSize,
        minLiquidity,
        type,
        category,
        timeFrame,
      });

      if (
        currentQueryKeyRef.current !== requestQueryKey ||
        isProvisionalFirstPageResultRef.current ||
        (platformEnv.isNative &&
          (loadMoreRequestRef.current !== request ||
            firstPageRequestSequenceRef.current !== firstPageRequestSequence))
      ) {
        return;
      }

      if (response?.list?.length > 0) {
        // Transform new data
        const newTransformed = response.list.map((item) =>
          transformApiItemToToken(item, {
            chainId: networkId,
            networkLogoUriMap: networkLogoUriMapRef.current,
            networkLogoUri: networkLogoUriRef.current,
            timeRange: timeRangeRef.current,
          }),
        );

        if (currentQueryKeyRef.current !== requestQueryKey) {
          return;
        }

        // Track network loading analytics for load more
        trackNetworkLoading(networkId, response.list.length);

        // Append new data to existing data
        setTransformedDataState((prev) => ({
          data:
            prev.queryKey === requestQueryKey
              ? dedupeMarketTokens([...prev.data, ...newTransformed])
              : dedupeMarketTokens(newTransformed),
          queryKey: requestQueryKey,
        }));
        setCurrentPage(nextPage);
      } else {
        // Empty response - stop loading immediately
        setHasReachedEnd(true);
      }
    } catch (_error) {
      if (
        currentQueryKeyRef.current === requestQueryKey &&
        (!platformEnv.isNative || loadMoreRequestRef.current === request)
      ) {
        setIsLoadMoreError(true);
      }
    } finally {
      if (!platformEnv.isNative || loadMoreRequestRef.current === request) {
        loadMoreRequestRef.current = undefined;
        setIsLoadingMore(false);
      }
    }
  }, [
    isProvisionalFirstPageResult,
    isLoadingMore,
    loadedPageCount,
    totalCount,
    totalPages,
    paginationTokenCount,
    isPreservingInitialRanking,
    apiResult,
    effectiveIsLoading,
    hasReachedEnd,
    hasNetworkId,
    apiNetworkId,
    networkId,
    sortBy,
    sortType,
    pageSize,
    minLiquidity,
    type,
    category,
    timeFrame,
    trackNetworkLoading,
  ]);

  const canLoadMore =
    hasNetworkId &&
    loadedPageCount < maxPages &&
    loadedPageCount < totalPages &&
    (totalCount === 0 || paginationTokenCount < totalCount) &&
    !effectiveIsLoading &&
    !isLoadingMore &&
    !hasReachedEnd;

  const refetch = useCallback(() => {
    // A user refresh or Retry must reach the server even if a cached request failed.
    forceRemoteFirstPageRef.current = true;
    paginationStateRef.current.shouldResetOnNextApiResult = true;
    return fetchMarketTokenList();
  }, [fetchMarketTokenList]);

  const visibleData = useMemo(
    () =>
      platformEnv.isWeb
        ? transformedData.filter(
            (item) => !isXmrUnavailableOnWeb(item.networkId),
          )
        : transformedData,
    [transformedData],
  );
  return {
    data: visibleData,
    isLoading: effectiveIsLoading,
    isError: errorQueryKey === currentQueryKey,
    isLoadingMore,
    isLoadMoreError,
    isNetworkSwitching: isNetworkSwitching && transformedData.length === 0,
    isProvisionalFirstPageResult,
    initialSortBy,
    initialSortType,
    totalPages,
    totalCount,
    currentPage,
    maxPages,
    canLoadMore,
    loadMore,
    refresh,
    refetch,
    sortBy,
    sortType,
    setSortBy,
    setSortType,
  } as const;
}
