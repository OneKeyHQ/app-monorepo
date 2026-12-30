import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { uniq } from 'lodash';
import pLimit from 'p-limit';

import { useCarouselIndex } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getMarketWatchlistKey,
  getMarketWatchlistListKey,
  isLegacyNativeFavorite,
} from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import { getTokenSubtitle } from '@onekeyhq/shared/src/utils/perpsUtils';
import { isMarketXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IMarketListingWatchlistQuote,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';

import {
  SORT_MAP,
  buildMarketNetworkLogoUriMap,
  getNetworkLogoUri,
  marketTokenKey,
  normalizeStockMetadataValue,
  toMarketRowKey,
  transformApiItemToToken,
} from '../utils/tokenListHelpers';

import { fetchMarketTokenListBatchForPlatform } from './marketTokenBatchPlatformApi';

import type { IMarketToken } from '../MarketTokenData';

// Cached token list shared with the edit dialog so it opens instantly. Several
// favorites lists can be mounted at once (the Market Favorites tab and the detail
// page's favorites sidebar), so each mounted list owns an entry: the cache shows
// the latest write, and a list that unmounts hands it to one still mounted
// rather than clearing data another list relies on.
let watchlistTokenCache: IMarketToken[] = [];
const watchlistTokenCacheEntries = new Map<symbol, IMarketToken[]>();
let watchlistTokenCacheOwner: symbol | undefined;
const cacheListeners = new Set<() => void>();

function notifyWatchlistTokenCache() {
  cacheListeners.forEach((cb) => cb());
}

export function publishWatchlistTokenCache(
  owner: symbol,
  tokens: IMarketToken[],
) {
  watchlistTokenCacheEntries.delete(owner);
  watchlistTokenCacheEntries.set(owner, tokens);
  watchlistTokenCacheOwner = owner;
  watchlistTokenCache = tokens;
  notifyWatchlistTokenCache();
}

export function releaseWatchlistTokenCache(owner: symbol) {
  watchlistTokenCacheEntries.delete(owner);
  if (watchlistTokenCacheOwner !== owner) {
    return;
  }
  // The most recently published entry left takes over; with none left the
  // cache clears so a later mount reads fresh data.
  const remaining = [...watchlistTokenCacheEntries.entries()].at(-1);
  watchlistTokenCacheOwner = remaining?.[0];
  watchlistTokenCache = remaining?.[1] ?? [];
  notifyWatchlistTokenCache();
}

export function getWatchlistTokenCache(): IMarketToken[] {
  return watchlistTokenCache;
}

export function subscribeWatchlistTokenCache(cb: () => void) {
  cacheListeners.add(cb);
  return () => {
    cacheListeners.delete(cb);
  };
}

const getIsReady = () => watchlistTokenCache.length > 0;

export function useIsWatchlistTokenCacheReady(): boolean {
  return useSyncExternalStore(subscribeWatchlistTokenCache, getIsReady);
}

export interface IUseMarketWatchlistTokenListParams {
  watchlist: IMarketWatchListItemV2[];
  isWatchlistReady?: boolean;
  initialSortBy?: string;
  initialSortType?: 'asc' | 'desc';
  pageSize?: number;
  pollingInterval?: number;
  dataCacheRef?: RefObject<IMarketWatchlistDataCache | undefined>;
  isTabActive?: boolean;
}

export interface IMarketWatchlistListingQuoteEntry {
  key: string;
  quote: IMarketListingWatchlistQuote | undefined;
  failed?: boolean;
}

export interface IMarketWatchlistDataCache {
  // The selector also reuses a successful empty result for these favorites.
  emptyWatchlistKey?: string;
  spot?: Awaited<
    ReturnType<
      typeof backgroundApiProxy.serviceMarketV2.fetchMarketTokenListBatch
    >
  > & { requestKey?: string };
  listing?: IMarketWatchlistListingQuoteEntry[];
  perps?: {
    tokenListData: Awaited<
      ReturnType<
        typeof backgroundApiProxy.serviceMarketV2.fetchMarketPerpsTokenList
      >
    >;
    tokenSearchAliases: Awaited<
      ReturnType<
        typeof backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases
      >
    >;
  };
}

// Shared by the native home and detail selector within the UI runtime.
export const marketWatchlistDataCacheRef: RefObject<
  IMarketWatchlistDataCache | undefined
> = { current: undefined };

const inFlightLegacyNativeMigrationKeys = new Set<string>();

function buildSpotQuoteLookups<
  TQuote extends {
    networkId?: string;
    chainId?: string;
    address?: string;
    isNative?: boolean;
  },
>(list: readonly TQuote[] | undefined) {
  const quotesByKey = new Map<string, TQuote>();
  const nativeQuotesByChain = new Map<string, TQuote>();
  list?.forEach((quote) => {
    if (typeof quote?.address !== 'string') return;
    const identity = {
      chainId: quote.networkId || quote.chainId || '',
      contractAddress: quote.address,
      isNative: quote.isNative,
    };
    const isNative = isLegacyNativeFavorite(identity);
    const key = `${isNative}:${getMarketWatchlistKey(identity)}`;
    if (!quotesByKey.has(key)) quotesByKey.set(key, quote);
    if (isNative && !nativeQuotesByChain.has(identity.chainId)) {
      nativeQuotesByChain.set(identity.chainId, quote);
    }
  });
  return { quotesByKey, nativeQuotesByChain };
}

function isWatchlistSpotItem(item: IMarketWatchListItemV2) {
  return (
    !item.perpsCoin && !item.assetId && !item.stockId && Boolean(item.chainId)
  );
}

function isWatchlistListingItem(item: IMarketWatchListItemV2) {
  return Boolean(item.assetId || item.stockId);
}

function isWatchlistPerpsItem(item: IMarketWatchListItemV2) {
  return Boolean(item.perpsCoin);
}

function isConfirmedMissingListingError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as {
      httpStatusCode?: unknown;
      status?: unknown;
      response?: { status?: unknown };
    };
    return (
      candidate.httpStatusCode === 404 ||
      candidate.status === 404 ||
      candidate.response?.status === 404
    );
  }
  return false;
}

// A remount may paint immediately only when the cache already covers every
// source this watchlist needs. One populated source is not enough: the missing
// source would insert later and reorder the first paint (OK-63895).
function watchlistMountCacheCoversSources(
  cache: IMarketWatchlistDataCache | undefined,
  items: IMarketWatchListItemV2[],
) {
  if (!cache || items.length === 0) {
    return false;
  }
  const needsSpot = items.some(isWatchlistSpotItem);
  const needsListing = items.some(isWatchlistListingItem);
  const needsPerps = items.some(isWatchlistPerpsItem);
  // An empty successful response still covers the same unresolved favorites.
  const spotRequestKey = getMarketWatchlistListKey(
    items.filter(isWatchlistSpotItem),
  );
  if (
    needsSpot &&
    !cache.spot?.list?.length &&
    cache.spot?.requestKey !== spotRequestKey
  ) {
    return false;
  }
  if (
    needsListing &&
    !items
      .filter(isWatchlistListingItem)
      .every((item) =>
        cache.listing?.some(
          (entry) => entry.key === getMarketWatchlistKey(item) && !entry.failed,
        ),
      )
  ) {
    return false;
  }
  if (needsPerps && !cache.perps?.tokenListData) {
    return false;
  }
  return needsSpot || needsListing || needsPerps;
}

export function useMarketWatchlistTokenList({
  watchlist: savedWatchlist,
  isWatchlistReady = true,
  initialSortBy,
  initialSortType,
  pageSize = 100,
  pollingInterval = timerUtils.getTimeDurationMs({ seconds: 30 }),
  dataCacheRef,
  isTabActive = true,
}: IUseMarketWatchlistTokenListParams) {
  const watchlist = useMemo(
    () =>
      platformEnv.isWeb
        ? savedWatchlist.filter(
            ({ assetId, chainId }) =>
              !isMarketXmrUnavailableOnWeb({ networkId: chainId, assetId }),
          )
        : savedWatchlist,
    [savedWatchlist],
  );
  const { networkList } = useMarketBasicConfig();
  const networkLogoUriMap = useMemo(
    () => buildMarketNetworkLogoUriMap(networkList),
    [networkList],
  );
  const [currentPage, setCurrentPage] = useState(1);
  const [sortBy, setSortBy] = useState<string | undefined>(initialSortBy);
  const [sortType, setSortType] = useState<'asc' | 'desc' | undefined>(
    initialSortType,
  );
  const isLoadingMore = false;
  const hasMore = false;
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  // Cold start paints spot, listings, and perps as each request returns, so
  // rows pop in and the order jumps (OK-63895). Hold the first commit until
  // every source for this watchlist has settled. The mount's own loading
  // flags are current: a sync result with isLoading false can paint
  // immediately. A later watchlist change still carries the previous
  // request's idle flags until its effect starts, so that render does not
  // count. Cache written by in-flight effects is also ignored; only a mount-time
  // cache that already covers every source this watchlist needs can paint early.
  const hasCommittedWatchlistRowsRef = useRef(false);
  const watchlistGenerationRef = useRef<string | null>(null);
  const settledWatchlistGenerationRef = useRef<string | null>(null);
  // Set when the watchlist changes, cleared after that generation's fetch
  // effects start. Loading on the transition render still belongs to the
  // previous request.
  const pendingGenerationRef = useRef<string | null>(null);
  const [, setWatchlistFetchEpoch] = useState(0);
  const hadCachedRowsOnMountRef = useRef<boolean | undefined>(undefined);
  // Check coverage once the actual watchlist is known, before any request can
  // replace the shared cache with a result for the initial empty placeholder.
  if (isWatchlistReady && hadCachedRowsOnMountRef.current === undefined) {
    hadCachedRowsOnMountRef.current = watchlistMountCacheCoversSources(
      dataCacheRef?.current,
      watchlist,
    );
  }

  const pageIndex = useCarouselIndex();

  // Split watchlist into spot and perps items
  const spotItems = useMemo(
    () => watchlist.filter(isWatchlistSpotItem),
    [watchlist],
  );
  const perpsItems = useMemo(
    () => watchlist.filter(isWatchlistPerpsItem),
    [watchlist],
  );

  const listingItems = useMemo(
    () => watchlist.filter(isWatchlistListingItem),
    [watchlist],
  );
  const listingItemsRef = useRef(listingItems);
  listingItemsRef.current = listingItems;
  const listingRequestKey = getMarketWatchlistListKey(listingItems);
  const {
    result: listingQuotes,
    isLoading: listingLoading,
    run: refetchListings,
  } = usePromiseResult(
    async () => {
      if (!isWatchlistReady) return undefined;
      if (!listingRequestKey) return [];
      const currentListingItems = listingItemsRef.current;
      const assetItems = currentListingItems.filter((item) => item.assetId);
      const stockItems = currentListingItems.filter(
        (item) => !item.assetId && item.stockId,
      );
      const limit = pLimit(4);
      // Delisted or unavailable listings resolve to no quote and are omitted
      // from rendered rows, matching spot and perps watchlist behavior.
      const [assetQuotes, stockResult] = await Promise.all([
        typeof backgroundApiProxy.serviceMarketV2
          .fetchMarketListingWatchlistQuoteResults === 'function'
          ? (async (): Promise<IMarketWatchlistListingQuoteEntry[]> => {
              if (assetItems.length === 0) return [];
              try {
                const results =
                  await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuoteResults(
                    assetItems,
                  );
                return assetItems.map((item, idx) => ({
                  key: getMarketWatchlistKey(item),
                  quote: results[idx]?.quote,
                  ...(results[idx]?.failed ? { failed: true } : undefined),
                }));
              } catch {
                return assetItems.map((item) => ({
                  key: getMarketWatchlistKey(item),
                  quote: undefined,
                  failed: true,
                }));
              }
            })()
          : Promise.all(
              assetItems.map((item) =>
                limit(async (): Promise<IMarketWatchlistListingQuoteEntry> => {
                  try {
                    const quote =
                      await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuote(
                        item,
                      );
                    return { key: getMarketWatchlistKey(item), quote };
                  } catch (error) {
                    return {
                      key: getMarketWatchlistKey(item),
                      quote: undefined,
                      ...(isConfirmedMissingListingError(error)
                        ? undefined
                        : { failed: true }),
                    };
                  }
                }),
              ),
            ),
        // The batch API returns the Stocks list item, which carries the
        // variants the stock row reveals on hover; the detail API does not.
        (async () => {
          const quoteById = new Map<string, IMarketListingWatchlistQuote>();
          if (stockItems.length === 0) {
            return { quoteById, failed: false };
          }
          try {
            const stocks =
              await backgroundApiProxy.serviceMarketV2.fetchMarketStockBatch({
                stockIds: uniq(stockItems.map((item) => item.stockId ?? '')),
              });
            stocks.forEach((stock) => {
              quoteById.set(stock.stockId.toUpperCase(), stock);
            });
            return { quoteById, failed: false };
          } catch {
            return { quoteById, failed: true };
          }
        })(),
      ]);
      const stockQuotes: IMarketWatchlistListingQuoteEntry[] = stockItems.map(
        (item) => ({
          key: getMarketWatchlistKey(item),
          quote: stockResult.quoteById.get((item.stockId ?? '').toUpperCase()),
          ...(stockResult.failed ? { failed: true } : undefined),
        }),
      );
      return [...assetQuotes, ...stockQuotes];
    },
    [isWatchlistReady, listingRequestKey],
    {
      pollingInterval,
      watchLoading: true,
      revalidateOnFocus: listingItems.length > 0,
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 5,
      }),
      revalidateOnReconnect: listingItems.length > 0,
      overrideIsFocused: (isFocused) =>
        isFocused && pageIndex === 0 && isTabActive,
      checkIsFocused: true,
    },
  );

  // Keep the last successful listing quotes so a selector reopen or failed
  // refresh does not blank rows that already resolved. Confirmed omissions
  // (`!entry.failed && !entry.quote`) replace stale cache entries so delisted
  // favorites disappear promptly.
  const lastListingQuotesRef = useRef<
    IMarketWatchlistListingQuoteEntry[] | undefined
  >(dataCacheRef?.current?.listing);
  const listingResult = useMemo(() => {
    if (!listingQuotes) return lastListingQuotesRef.current;
    const cachedByKey = new Map(
      (lastListingQuotesRef.current ?? [])
        .filter((entry) => !entry.failed)
        .map((entry) => [entry.key, entry]),
    );
    return listingQuotes.map((entry) => {
      if (!entry.failed) return entry;
      const cached = cachedByKey.get(entry.key);
      return cached ? { ...cached, failed: true } : entry;
    });
  }, [listingQuotes]);
  useEffect(() => {
    if (!listingQuotes) return;
    const cachedByKey = new Map(
      (lastListingQuotesRef.current ?? [])
        .filter((entry) => !entry.failed)
        .map((entry) => [entry.key, entry]),
    );
    const nextCached =
      listingQuotes.length === 0
        ? []
        : listingQuotes.flatMap((entry) => {
            if (!entry.failed) {
              return [{ key: entry.key, quote: entry.quote }];
            }
            const cached = cachedByKey.get(entry.key);
            return cached ? [cached] : [];
          });
    lastListingQuotesRef.current = nextCached;
    if (dataCacheRef) {
      dataCacheRef.current = {
        ...dataCacheRef.current,
        listing: nextCached,
      };
    }
  }, [dataCacheRef, listingQuotes]);

  // Identifies the spot items a result was fetched for. A failed request
  // keeps the previous result in `usePromiseResult`, so a result counts as
  // loaded only when it answers the current items.
  const spotRequestKey = getMarketWatchlistListKey(spotItems);
  const isEmptyWatchlist = watchlist.length === 0;
  const activeSpotItems = spotItems.length === 0 ? undefined : spotItems;
  // Keep an empty watchlist on stable deps so fresh `[]` references do not
  // re-trigger loading; preserve the post-initial-load pass for spot lists.
  const spotInitialLoadCycle = activeSpotItems ? isInitialLoad : false;
  const initialEmptyDelayRef = useRef(true);
  const lastSpotFetchRef = useRef<
    { requestKey: string | undefined; fetchedAt: number } | undefined
  >(undefined);

  // ── Spot data fetching (existing logic) ──
  const {
    result: spotResult,
    isLoading: apiLoading,
    run: refetchData,
  } = usePromiseResult(
    async () => {
      if (!isWatchlistReady) return undefined;
      // Cached results carry no key, so the result type allows none.
      const requestKey = spotRequestKey as string | undefined;
      if (isEmptyWatchlist) {
        if (initialEmptyDelayRef.current) {
          initialEmptyDelayRef.current = false;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        return { list: [], failed: false, requestKey } as const;
      }
      if (!activeSpotItems || activeSpotItems.length === 0) {
        return { list: [], failed: false, requestKey } as const;
      }
      const tokenAddressList = activeSpotItems.map((item) => ({
        chainId: item.chainId,
        contractAddress: item.contractAddress,
        isNative: isLegacyNativeFavorite(item),
      }));
      const shouldSkipCache =
        lastSpotFetchRef.current !== undefined &&
        lastSpotFetchRef.current.requestKey === requestKey &&
        Date.now() - lastSpotFetchRef.current.fetchedAt >=
          timerUtils.getTimeDurationMs({ seconds: 5 });
      try {
        const response = await fetchMarketTokenListBatchForPlatform({
          tokenAddressList,
          ...(shouldSkipCache ? { skipCache: true } : undefined),
        });
        lastSpotFetchRef.current = { requestKey, fetchedAt: Date.now() };
        return { ...response, failed: false, requestKey };
      } catch (error) {
        if (!platformEnv.isNative) throw error;
        return { list: undefined, failed: true, requestKey };
      }
    },
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- spotInitialLoadCycle triggers the post-mount retry pass for non-empty spot lists
    [
      activeSpotItems,
      isEmptyWatchlist,
      isWatchlistReady,
      spotInitialLoadCycle,
      spotRequestKey,
    ],
    {
      pollingInterval,
      watchLoading: true,
      revalidateOnFocus: Boolean(activeSpotItems),
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 5,
      }),
      revalidateOnReconnect: Boolean(activeSpotItems),
      overrideIsFocused: (isFocused) =>
        isFocused && pageIndex === 0 && isTabActive,
      checkIsFocused: true,
    },
  );

  // ── Perps data: backend API (category=all — watchlist needs all tokens) ──
  const {
    result: perpsResult,
    isLoading: perpsLoading,
    run: refetchPerpsData,
  } = usePromiseResult(
    async () => {
      if (!isWatchlistReady) return undefined;
      if (perpsItems.length === 0) return null;
      try {
        const [tokenListData, tokenSearchAliases] = await Promise.all([
          backgroundApiProxy.serviceMarketV2.fetchMarketPerpsTokenList({
            category: 'all',
          }),
          backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases(),
        ]);
        return { tokenListData, tokenSearchAliases, failed: false };
      } catch (error) {
        if (!platformEnv.isNative) throw error;
        return {
          tokenListData: undefined,
          tokenSearchAliases: undefined,
          failed: true,
        };
      }
    },
    [isWatchlistReady, perpsItems.length],
    {
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 30 }),
      watchLoading: true,
      revalidateOnFocus: perpsItems.length > 0,
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 5,
      }),
      revalidateOnReconnect: platformEnv.isNative && perpsItems.length > 0,
      overrideIsFocused: (isFocused) =>
        isFocused && pageIndex === 0 && isTabActive,
      checkIsFocused: true,
    },
  );

  const lastSpotResultRef = useRef<typeof spotResult>(
    dataCacheRef?.current?.spot
      ? { ...dataCacheRef.current.spot, failed: false, requestKey: undefined }
      : undefined,
  );
  const lastPerpsResultRef = useRef<typeof perpsResult>(
    dataCacheRef?.current?.perps
      ? { ...dataCacheRef.current.perps, failed: false }
      : undefined,
  );
  useEffect(() => {
    if (spotResult && !spotResult.failed) {
      lastSpotResultRef.current = spotResult;
      if (dataCacheRef && spotResult.list)
        dataCacheRef.current = {
          ...dataCacheRef.current,
          spot: {
            list: [...spotResult.list],
            requestKey: spotResult.requestKey,
          },
        };
    }
  }, [dataCacheRef, spotResult]);
  useEffect(() => {
    if (perpsResult && !perpsResult.failed) {
      lastPerpsResultRef.current = perpsResult;
      if (
        dataCacheRef &&
        perpsResult.tokenListData &&
        perpsResult.tokenSearchAliases
      )
        dataCacheRef.current = {
          ...dataCacheRef.current,
          perps: {
            tokenListData: perpsResult.tokenListData,
            tokenSearchAliases: perpsResult.tokenSearchAliases,
          },
        };
    }
  }, [dataCacheRef, perpsResult]);
  // The native page owner survives distant-page unmounts. Merge cached data
  // against the current watchlist below so removed favorites cannot reappear.
  const apiResult =
    spotResult?.failed || (!spotResult && dataCacheRef)
      ? lastSpotResultRef.current
      : spotResult;
  const perpsApiResult =
    perpsResult?.failed || (!perpsResult && dataCacheRef)
      ? lastPerpsResultRef.current
      : perpsResult;
  // Every source this watchlist needs holds a successful result for its
  // current items. Desktop and web report a failed request only as a missing
  // or stale result (`isError` is native-only), so an empty list with this
  // false is a failed load rather than favorites that resolve to no rows.
  // Cached spot rows carry no request key and never count: when they hold
  // rows the list shows them anyway.
  const hasLoadedAllSources =
    (spotItems.length === 0 ||
      Boolean(
        spotResult?.list &&
        !spotResult.failed &&
        spotResult.requestKey === spotRequestKey,
      )) &&
    // The previous batch stays in place while a newer one is in flight, so
    // each current listing needs its own successful entry, not just any batch.
    (listingItems.length === 0 ||
      listingItems.every((item) => {
        const key = getMarketWatchlistKey(item);
        return Boolean(
          listingQuotes?.some((entry) => entry.key === key && !entry.failed),
        );
      })) &&
    (perpsItems.length === 0 ||
      Boolean(perpsApiResult?.tokenListData && !perpsApiResult.failed));

  // Combined loading state
  const isLoading =
    isInitialLoad ||
    (spotItems.length > 0 && Boolean(apiLoading)) ||
    (listingItems.length > 0 && Boolean(listingLoading)) ||
    (perpsItems.length > 0 && Boolean(perpsLoading)) ||
    (platformEnv.isNative &&
      ((spotItems.length > 0 && apiLoading !== false && !spotResult) ||
        (perpsItems.length > 0 && perpsLoading !== false && !perpsResult)));
  const isSpotError = spotItems.length > 0 && Boolean(spotResult?.failed);
  const isPerpsError = perpsItems.length > 0 && Boolean(perpsResult?.failed);
  const isAssetListingError =
    Boolean(platformEnv.isNative) &&
    listingItems.some(
      (item) =>
        Boolean(item.assetId) &&
        Boolean(
          listingQuotes?.some(
            (entry) =>
              entry.key === getMarketWatchlistKey(item) && entry.failed,
          ),
        ),
    );
  const isStockListingError =
    Boolean(platformEnv.isNative) &&
    listingItems.some(
      (item) =>
        !item.assetId &&
        Boolean(item.stockId) &&
        Boolean(
          listingQuotes?.some(
            (entry) =>
              entry.key === getMarketWatchlistKey(item) && entry.failed,
          ),
        ),
    );
  const isListingError = isAssetListingError || isStockListingError;
  const isError = isSpotError || isPerpsError || isListingError;
  // `alwaysSetState` lets a caller refresh while its page sits under a modal,
  // where the focus gate would otherwise skip the fetch.
  const refetch = useCallback(
    async (options?: { alwaysSetState?: boolean }) => {
      const config = options?.alwaysSetState
        ? { alwaysSetState: true }
        : undefined;
      await Promise.all([
        refetchData(config),
        refetchPerpsData(config),
        refetchListings(config),
      ]);
    },
    [refetchData, refetchPerpsData, refetchListings],
  );

  // ── Build perps IMarketToken items from backend ──
  const perpsTokenMap = useMemo(() => {
    const tokens = perpsApiResult?.tokenListData?.tokens;
    if (!tokens) return new Map<string, IMarketToken>();
    const aliases = perpsApiResult?.tokenSearchAliases;
    const map = new Map<string, IMarketToken>();
    for (const t of tokens) {
      map.set(t.name, {
        id: toMarketRowKey(`perps:${t.name}`),
        name: t.displayName,
        symbol: t.displayName,
        address: '',
        decimals: 0,
        price: Number(t.markPrice),
        change24h: t.change24hPercent,
        marketCap: 0,
        liquidity: 0,
        transactions: 0,
        uniqueTraders: 0,
        holders: 0,
        turnover: Number(t.volume24h || 0),
        tokenImageUri: t.tokenImageUrl,
        networkLogoUri: '',
        networkId: '',
        chainId: '',
        perpsCoin: t.name,
        maxLeverage: t.maxLeverage,
        perpsSubtitle: getTokenSubtitle(t.name, aliases),
      });
    }
    return map;
  }, [perpsApiResult]);

  // ── Merge spot + perps into transformedData ──
  const transformedData = useMemo(() => {
    const { quotesByKey, nativeQuotesByChain } = buildSpotQuoteLookups(
      apiResult?.list,
    );

    // Build result array in watchlist order to maintain correct sorting
    const merged = watchlist
      .map((watchlistItem): IMarketToken | undefined => {
        if (watchlistItem.assetId || watchlistItem.stockId) {
          const key = getMarketWatchlistKey(watchlistItem);
          const entry = listingResult?.find((item) => item.key === key);
          // Skip pending or delisted listings that resolved to no quote so
          // the watchlist never renders fallback "--" rows, matching spot and
          // perps items.
          if (!entry?.quote) return undefined;
          const { quote } = entry;
          const priceChangeValue = normalizeStockMetadataValue(
            quote.priceChange24hPercent,
          );
          return {
            id: key,
            assetId: watchlistItem.assetId,
            stockId: watchlistItem.stockId,
            name:
              quote.name ??
              watchlistItem.assetId ??
              watchlistItem.stockId ??
              '',
            symbol:
              quote.symbol ??
              watchlistItem.assetId ??
              watchlistItem.stockId ??
              '',
            address: '',
            networkId: '',
            chainId: '',
            decimals: 0,
            price: Number(quote.price ?? NaN),
            change24h: Number(priceChangeValue ?? NaN),
            priceChangeRaw: priceChangeValue ?? '-',
            marketCap: Number(quote.marketCap ?? NaN),
            turnover: Number(quote.volume24h ?? NaN),
            liquidity: 0,
            transactions: 0,
            uniqueTraders: 0,
            holders: 0,
            tokenImageUri: quote.logoUrl ?? '',
            stockTags: quote.tags,
            stockVariants: quote.variants,
            networkLogoUri: '',
            sortIndex: watchlistItem.sortIndex ?? 0,
          };
        }

        // Perps item — look up from perpsTokenMap
        if (watchlistItem.perpsCoin) {
          const perpsToken = perpsTokenMap.get(watchlistItem.perpsCoin);
          if (perpsToken) {
            return { ...perpsToken, sortIndex: watchlistItem.sortIndex ?? 0 };
          }
          // Perps token not found in universe (may be delisted) — skip
          return undefined;
        }

        const { chainId, contractAddress, sortIndex } = watchlistItem;
        const isNative = isLegacyNativeFavorite(watchlistItem);
        const quote =
          quotesByKey.get(
            `${isNative}:${getMarketWatchlistKey(watchlistItem)}`,
          ) ?? (isNative ? nativeQuotesByChain.get(chainId) : undefined);
        if (!quote) return undefined;
        // Quote aliases may differ from the identity used to remove or sort.
        const token = transformApiItemToToken(
          {
            ...quote,
            networkId: chainId,
            address: contractAddress || '',
            isNative,
          },
          {
            chainId,
            networkLogoUriMap,
            networkLogoUri:
              networkLogoUriMap.get(chainId) || getNetworkLogoUri(chainId),
            sortIndex: sortIndex ?? 0,
          },
        );
        const spotToken = {
          ...token,
          quoteAddress: quote.address,
          stockId: undefined,
        };
        return { ...spotToken, id: marketTokenKey(spotToken) };
      })
      .filter((item) => item !== undefined);

    return merged;
  }, [apiResult, listingResult, watchlist, perpsTokenMap, networkLogoUriMap]);
  const hasUnresolvedSpotFavorites =
    transformedData.filter(
      (item) => !item.perpsCoin && !item.assetId && !item.stockId,
    ).length < spotItems.length;

  // Migrate legacy native chain favorites omitted by `/token/list/batch`
  // (e.g. xrp--0, doge--0, xmr--0, ton--0) to their canonical `assetId`.
  const handledLegacyNativeKeysRef = useRef(new Set<string>());
  const lastCheckedSpotResultRef = useRef<typeof spotResult>(undefined);
  useEffect(() => {
    const activeSpotKeys = new Set(spotItems.map(getMarketWatchlistKey));
    handledLegacyNativeKeysRef.current.forEach((key) => {
      if (!activeSpotKeys.has(key)) {
        handledLegacyNativeKeysRef.current.delete(key);
      }
    });
    if (
      !isWatchlistReady ||
      !spotResult ||
      spotResult === lastCheckedSpotResultRef.current ||
      spotResult.failed ||
      spotResult.requestKey !== spotRequestKey ||
      !Array.isArray(spotResult.list) ||
      spotItems.length === 0 ||
      typeof backgroundApiProxy.serviceMarketV2
        .migrateLegacyNativeWatchListItemsV2 !== 'function'
    ) {
      return;
    }
    lastCheckedSpotResultRef.current = spotResult;
    const { quotesByKey, nativeQuotesByChain } = buildSpotQuoteLookups(
      spotResult.list,
    );
    const unresolvedNativeItems = spotItems.filter((item) => {
      if (!isLegacyNativeFavorite(item)) return false;
      const itemKey = getMarketWatchlistKey(item);
      if (
        handledLegacyNativeKeysRef.current.has(itemKey) ||
        inFlightLegacyNativeMigrationKeys.has(itemKey)
      ) {
        return false;
      }
      return !(
        quotesByKey.get(`true:${itemKey}`) ??
        nativeQuotesByChain.get(item.chainId)
      );
    });
    if (unresolvedNativeItems.length === 0) return;

    const keys = unresolvedNativeItems.map(getMarketWatchlistKey);
    keys.forEach((key) => inFlightLegacyNativeMigrationKeys.add(key));
    void backgroundApiProxy.serviceMarketV2
      .migrateLegacyNativeWatchListItemsV2({ items: unresolvedNativeItems })
      .then(({ migratedKeys, unresolvedKeys }) => {
        [...migratedKeys, ...unresolvedKeys].forEach((key) =>
          handledLegacyNativeKeysRef.current.add(key),
        );
      })
      .catch((error: unknown) => {
        defaultLogger.app?.error?.log(
          `[useMarketWatchlistTokenList] migrateLegacyNativeWatchListItemsV2 failed (${keys.join(',')}): ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      })
      .finally(() => {
        keys.forEach((key) => inFlightLegacyNativeMigrationKeys.delete(key));
      });
  }, [isWatchlistReady, spotItems, spotRequestKey, spotResult]);

  useEffect(() => {
    if (
      isWatchlistReady &&
      isInitialLoad &&
      apiLoading === false &&
      listingLoading === false &&
      (perpsItems.length === 0 || perpsLoading === false)
    ) {
      setIsInitialLoad(false);
    }
  }, [
    apiLoading,
    isInitialLoad,
    isWatchlistReady,
    listingLoading,
    perpsItems.length,
    perpsLoading,
  ]);

  // Sorting
  const sortedData = useMemo(() => {
    if (!sortBy || !sortType) {
      return transformedData.toSorted((a, b) => {
        const av = a.sortIndex ?? 0;
        const bv = b.sortIndex ?? 0;
        return av - bv;
      });
    }

    const key = SORT_MAP[sortBy] || sortBy;
    return transformedData.toSorted((a, b) => {
      const av = a[key] as number;
      const bv = b[key] as number;
      if (av === bv) return 0;
      return sortType === 'asc' ? av - bv : bv - av;
    });
  }, [transformedData, sortBy, sortType]);

  const watchlistGeneration = getMarketWatchlistListKey(watchlist);
  if (watchlistGenerationRef.current !== watchlistGeneration) {
    const isInitialGeneration = watchlistGenerationRef.current === null;
    watchlistGenerationRef.current = watchlistGeneration;
    settledWatchlistGenerationRef.current = null;
    if (!isInitialGeneration) {
      pendingGenerationRef.current = watchlistGeneration;
    }
    if (watchlist.length === 0) {
      hasCommittedWatchlistRowsRef.current = false;
    }
  }
  const watchlistFetchStarted =
    pendingGenerationRef.current !== watchlistGeneration;
  useEffect(() => {
    pendingGenerationRef.current = null;
    setWatchlistFetchEpoch((epoch) => epoch + 1);
  }, [watchlistGeneration]);
  const sourceHasSettled = (itemCount: number, loading: boolean | undefined) =>
    itemCount === 0 || (watchlistFetchStarted && loading === false);
  const watchlistSourcesSettled =
    isWatchlistReady &&
    watchlist.length > 0 &&
    sourceHasSettled(spotItems.length, apiLoading) &&
    sourceHasSettled(listingItems.length, listingLoading) &&
    sourceHasSettled(perpsItems.length, perpsLoading);
  if (watchlistSourcesSettled) {
    hasCommittedWatchlistRowsRef.current = true;
    settledWatchlistGenerationRef.current = watchlistGeneration;
  }
  // Polling must not turn a settled error or empty view back into first-load UI.
  const hasSettledAllSources =
    isWatchlistReady &&
    (watchlist.length === 0 ||
      settledWatchlistGenerationRef.current === watchlistGeneration);
  const showWatchlistRows =
    isWatchlistReady &&
    (hasCommittedWatchlistRowsRef.current || hadCachedRowsOnMountRef.current);
  const displayData = useMemo(
    () => (showWatchlistRows ? sortedData : []),
    [showWatchlistRows, sortedData],
  );
  // While rows are held, the previous request can still report idle. Keep
  // loading true so the list shows a skeleton instead of an empty body.
  const isHoldingWatchlistFirstPaint =
    watchlist.length > 0 && !showWatchlistRows;

  const totalCount = displayData.length;
  const totalPages = totalCount > 0 ? Math.ceil(totalCount / pageSize) : 1;

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(Math.max(1, totalPages));
    }
  }, [totalPages, currentPage]);

  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return displayData.slice(start, start + pageSize);
  }, [displayData, currentPage, pageSize]);

  const loadMore = useCallback(() => {
    // Watchlist doesn't support load more - all data is loaded at once
  }, []);

  const refresh = useCallback(() => {
    setCurrentPage(1);
    void refetchData();
    void refetchListings();
  }, [refetchData, refetchListings]);

  const resultIsLoading =
    !isWatchlistReady || isLoading || isHoldingWatchlistFirstPaint;
  // No favorites, or every source settled without error and without rows
  // (e.g. delisted favorites): the list renders its empty/recommendation state.
  // Keep cold request failures out of the empty state so native surfaces can
  // display their error and retry UI instead of recommendations.
  const showsEmptyState =
    watchlist.length === 0 ||
    (!resultIsLoading && !isError && paginatedData.length === 0);

  const [cacheOwner] = useState(() => Symbol('watchlist-token-cache'));
  useEffect(() => {
    publishWatchlistTokenCache(cacheOwner, paginatedData);
  }, [cacheOwner, paginatedData]);

  useEffect(
    () => () => {
      releaseWatchlistTokenCache(cacheOwner);
    },
    [cacheOwner],
  );

  return {
    data: paginatedData,
    isLoading: resultIsLoading,
    showsEmptyState,
    isError,
    isSpotError,
    isPerpsError,
    isListingError,
    isAssetListingError,
    isStockListingError,
    hasUnresolvedSpotFavorites,
    hasSettledAllSources,
    // Rows held back for the first paint have not loaded yet, whatever the
    // sources hold from an earlier watchlist.
    hasLoadedAllSources:
      isWatchlistReady && hasLoadedAllSources && !isHoldingWatchlistFirstPaint,
    isLoadingMore,
    isNetworkSwitching: false,
    canLoadMore: hasMore,
    currentPage,
    totalPages,
    totalCount,
    setCurrentPage,
    loadMore,
    refresh,
    refetch: platformEnv.isNative ? refetch : refetchData,
    // Retries spot, perps and listings on every platform.
    refetchAll: refetch,
    sortBy,
    sortType,
    setSortBy,
    setSortType,
  } as const;
}
