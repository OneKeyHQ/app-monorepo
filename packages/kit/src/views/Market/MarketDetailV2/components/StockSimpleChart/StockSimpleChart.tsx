import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  SizableText,
  Skeleton,
  Stack,
  YStack,
} from '@onekeyhq/components';
import { StockPriceLineChart } from '@onekeyhq/kit/src/components/StockPriceLineChart';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IMarketPriceSource } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type {
  IMarketStockPublicDetail,
  IMarketStockTradingHours,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/marketV2';

import { useReportMarketSimpleChartRangeChange } from '../../hooks/MarketSimpleChartRangeChangeContext';
import { useStockDetail } from '../../hooks/StockDetailContext';
import { useStockShareTitleQuote } from '../../hooks/StockShareTitleQuoteContext';
import { useMarketKlineLivePrice } from '../../hooks/useMarketKlineLivePrice';
import { useTokenDetail } from '../../hooks/useTokenDetail';
import { resolveMarketKlineLivePriceEnabled } from '../../utils/marketKlineLivePrice';

import {
  type IStockSimpleChartRange,
  type IStockSimpleChartRangeChange,
  type IStockSimpleChartSession,
  STOCK_SIMPLE_CHART_POLLING_MS,
  applyStockSimpleChartClosingPrice,
  buildStockSimpleChartAssetKey,
  buildStockSimpleChartScopeKey,
  canAutoFallbackStockSimpleChartRange,
  fetchStockSimpleChartPoints,
  getStockSimpleChartActiveSessionWindow,
  getStockSimpleChartFallbackBucketSeconds,
  getTokenSimpleChartExcludedAllFallbackIntervals,
  getTokenSimpleChartFallbackRanges,
  hasStockSimpleChartSessions,
  isStockSimpleChartListingPaused,
  isStockSimpleChartRangeLive,
  isStockSimpleChartSessionFromPreviousDay,
  isStockSimpleChartSessionRunning,
  isStockSimpleChartSessionSeriesCurrent,
  resolveStockSimpleChartBucketSeconds,
  resolveStockSimpleChartCloseReference,
  resolveStockSimpleChartDisplayPoints,
  resolveStockSimpleChartHeadlinePreviousClose,
  resolveStockSimpleChartLivePrice,
  resolveStockSimpleChartMarketSession,
  resolveStockSimpleChartMinRefreshMs,
  resolveStockSimpleChartPreviousClose,
  resolveStockSimpleChartPulseLastPoint,
  resolveStockSimpleChartRangeChange,
  resolveStockSimpleChartRequestScope,
  resolveStockSimpleChartSessionEnd,
  resolveStockSimpleChartTrend,
  shouldEndStockSimpleChartOnLatestTrade,
  shouldMergeStockSimpleChartLivePrice,
  shouldStoreStockSimpleChartSeries,
} from './stockSimpleChartData';
import { StockSimpleChartRangeChangeLabel } from './StockSimpleChartRangeChangeLabel';
import {
  buildStockSimpleChartSeriesCacheKey,
  getFreshStockSimpleChartSeries,
  stockSimpleChartSeriesCache,
} from './stockSimpleChartSeriesCache';
import {
  buildStockSimpleChartAreaSegments,
  fetchStockSimpleChartSessionPoints,
  getStockSimpleChartSessionPoints,
  isStockSimpleChartDailyRange,
  resolveStockSimpleChartUntaggedSession,
} from './stockSimpleChartSessions';

import type { IStockSimpleChartSeries } from './stockSimpleChartSeriesCache';
import type { IStockSimpleChartSessionLabels } from './stockSimpleChartSessions';
import type { IStockShareTitleQuote } from '../../utils/stockShareTitleQuote';

export type { IStockSimpleChartRange } from './stockSimpleChartData';

// Pre-measure fallback: the 456px default chart block minus its 40px toolbar
// row and 16px gap; onLayout below tracks the real (resizable) height.
const STOCK_SIMPLE_CHART_INITIAL_HEIGHT = 400;
// Least price range (0.4% of the price) that fills the chart, on every page
// that draws it. Without it a quiet session, or a stablecoin, is zoomed in until
// tiny moves read as steep swings.
const MIN_PRICE_RANGE_RATIO = 0.004;

type IStockSimpleChartState = {
  data: IMarketTokenChart;
  loadedAt?: number;
  status: 'pending' | 'success' | 'error';
  scopeKey: string;
  assetKey: string;
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // Whether the series was requested for a listing with sessions; a retained
  // series keeps the rules it was loaded under until its replacement lands.
  sessionsSupported: boolean;
};

let stockSimpleChartRequestSeq = 0;
const EMPTY_CHART_POINTS: IMarketTokenChart = [];
// The share's sessions behind a tokenized price only move when a session
// changes over; buckets newer than them are named by today's trading windows.
const STOCK_SIMPLE_CHART_SESSION_POLLING_MS = 5 * 60 * 1000;

type IStockSimpleChartProps = {
  active?: boolean;
  initialHeight?: number;
  maxLineHeight?: number;
  coinGeckoId?: string;
  marketAssetId?: string;
  range: IStockSimpleChartRange;
  // Share price only: a slice of the latest trading day, drawn instead of
  // `range`.
  session?: IStockSimpleChartSession;
  tradingHours?: IMarketStockTradingHours;
  priceMode: IMarketPriceSource;
  priceScaleFormat?: 'stock' | 'full';
  onPriceUpdate?: (price: number | undefined) => void;
  onRangeChange?: (change: IStockSimpleChartRangeChange | undefined) => void;
  // Invoked when a DEX token's initial range returns empty and auto-fallbacks
  // to another range with data, so the toolbar selection stays in sync.
  onRangeFallback?: (range: IStockSimpleChartRange) => void;
  // False when the parent already holds an explicit user range selection for
  // this visit (e.g. after switching Simple -> Pro -> Simple), so remounting
  // keeps an empty manual range instead of auto-falling back.
  allowAutoFallback?: boolean;
  // Native only: once the first frame with a line is drawn, at `shownAt`.
  // `isKeptData`: it was loaded by an earlier open and shows until this open's
  // response arrives.
  onChartShown?: (chart: { isKeptData: boolean; shownAt: number }) => void;
  onRequestRetry?: () => void;
  requestError?: boolean;
};

export function StockSimpleChart(props: IStockSimpleChartProps) {
  const { isNative, networkId, tokenAddress, tokenDetail } = useTokenDetail();
  const { stockDetail, stockId } = useStockDetail();
  const shareTitleQuote = useStockShareTitleQuote();
  return (
    <StockSimpleChartContent
      {...props}
      shareTitleQuote={shareTitleQuote}
      updateMarketDetail
      isNative={isNative}
      networkId={networkId}
      tokenAddress={tokenAddress}
      tokenDetail={tokenDetail}
      stockDetail={stockDetail}
      stockId={stockId}
      retainPreviousRange
      retainOnRemount={!platformEnv.isExtension}
    />
  );
}

// Entry adapters own the asset identity; the chart never reads another page's atoms.
export function StockSimpleChartContent({
  active = true,
  allowAutoFallback = true,
  initialHeight = STOCK_SIMPLE_CHART_INITIAL_HEIGHT,
  maxLineHeight,
  coinGeckoId,
  marketAssetId,
  range,
  session,
  tradingHours,
  priceMode,
  priceScaleFormat,
  onPriceUpdate,
  onRangeChange,
  onRangeFallback,
  onChartShown,
  requestError = false,
  onRequestRetry,
  retainPreviousRange = false,
  retainOnRemount = false,
  isNative,
  networkId,
  tokenAddress,
  tokenDetail,
  stockDetail,
  stockId,
  shareTitleQuote,
  isRangeChangeFlush,
  updateMarketDetail = false,
}: IStockSimpleChartProps & {
  // The title's own share prices. With them the title stays on the quote, so
  // the chart reports the range move itself.
  shareTitleQuote?: IStockShareTitleQuote;
  // Drops the range move's page inset where the chart has none to match.
  isRangeChangeFlush?: boolean;
  updateMarketDetail?: boolean;
  retainPreviousRange?: boolean;
  retainOnRemount?: boolean;
  isNative: boolean;
  networkId: string;
  tokenAddress: string;
  tokenDetail?: Pick<IMarketTokenDetail, 'price' | 'stock'>;
  stockDetail?: IMarketStockPublicDetail | null;
  stockId?: string;
}) {
  const intl = useIntl();
  const isMountedRef = useIsMounted();
  const [chartHeight, setChartHeight] = useState(initialHeight);
  const {
    coinGeckoId: requestCoinGeckoId,
    isNative: requestIsNative,
    marketAssetId: requestMarketAssetId,
    networkId: requestNetworkId,
    priceMode: requestPriceMode,
    range: requestRange,
    session: requestSession,
    sessionsSupported: requestSessionsSupported = true,
    stockId: requestStockId,
    tokenAddress: requestTokenAddress,
  } = resolveStockSimpleChartRequestScope({
    coinGeckoId,
    isNative,
    marketAssetId,
    networkId,
    priceMode,
    range,
    session,
    sessionsSupported: hasStockSimpleChartSessions(stockDetail),
    stockId,
    tokenAddress,
  });

  const requestReady =
    requestPriceMode === 'share'
      ? Boolean(requestStockId)
      : Boolean(
          requestMarketAssetId ||
          requestCoinGeckoId ||
          (requestNetworkId && (requestTokenAddress || requestIsNative)),
        );
  const snapshotPrice = resolveStockSimpleChartLivePrice({
    priceMode: requestPriceMode,
    stockDetail,
    tokenDetail,
  });
  // Simple mode mounts no TradingView, so poll the token quote separately
  // to keep its live tail and title on the latest traded price.
  const polledPrice = useMarketKlineLivePrice({
    enabled:
      active &&
      requestReady &&
      resolveMarketKlineLivePriceEnabled({
        isNative: requestIsNative,
        networkId: requestNetworkId,
        priceMode: requestPriceMode,
        tokenAddress: requestTokenAddress,
      }),
    marketAssetId: requestMarketAssetId,
    networkId: requestNetworkId,
    tokenAddress: requestTokenAddress,
    updateMarketDetail,
  });
  const livePrice = polledPrice ?? snapshotPrice;
  const scopeKey = buildStockSimpleChartScopeKey({
    coinGeckoId: requestCoinGeckoId,
    marketAssetId: requestMarketAssetId,
    networkId: requestNetworkId,
    priceMode: requestPriceMode,
    range: requestRange,
    session: requestSession,
    sessionsSupported: requestSessionsSupported,
    stockId: requestStockId,
    tokenAddress: requestTokenAddress,
  });
  const assetKey = buildStockSimpleChartAssetKey({
    coinGeckoId: requestCoinGeckoId,
    marketAssetId: requestMarketAssetId,
    networkId: requestNetworkId,
    priceMode: requestPriceMode,
    stockId: requestStockId,
    tokenAddress: requestTokenAddress,
  });
  const remountCacheKey = buildStockSimpleChartSeriesCacheKey({
    isNative: requestIsNative,
    scopeKey,
  });
  const [initialSeries] = useState(() =>
    retainOnRemount
      ? getFreshStockSimpleChartSeries(
          stockSimpleChartSeriesCache.get(remountCacheKey)?.series,
        )
      : undefined,
  );
  // Keyed by scope so a failed refresh can fall back to the line already on
  // screen, while a range or token switch never redraws the previous asset.
  const lastLoadedRef = useRef<IStockSimpleChartSeries | undefined>(
    initialSeries,
  );
  // A late response from a scope the user already left, or a route that became
  // inactive, must not overwrite the fallback or trigger a stale range jump.
  const requestScopeRef = useRef({
    active,
    allowAutoFallback,
    onRangeFallback,
    scopeKey,
    seq: 0,
  });
  if (
    requestScopeRef.current.scopeKey !== scopeKey ||
    (requestScopeRef.current.active && !active)
  ) {
    stockSimpleChartRequestSeq += 1;
    requestScopeRef.current.seq = stockSimpleChartRequestSeq;
  }
  requestScopeRef.current.active = active;
  requestScopeRef.current.allowAutoFallback = allowAutoFallback;
  requestScopeRef.current.onRangeFallback = onRangeFallback;
  requestScopeRef.current.scopeKey = scopeKey;
  // Auto-fallback only runs once per asset's initial load so manual range
  // clicks on empty ranges keep their empty state instead of jumping away.
  const autoFallbackAttemptedAssetKeyRef = useRef<string | undefined>(
    undefined,
  );
  const initialRangeForAssetRef = useRef<
    { assetKey: string; range: IStockSimpleChartRange } | undefined
  >(undefined);
  if (initialRangeForAssetRef.current?.assetKey !== assetKey) {
    initialRangeForAssetRef.current = { assetKey, range: requestRange };
  } else if (initialRangeForAssetRef.current.range !== requestRange) {
    autoFallbackAttemptedAssetKeyRef.current = assetKey;
  }
  // Two refreshes of the same scope can overlap, and the later one can answer
  // first. Ordering the writes keeps an older series from being restored by the
  // paced polls that read this fallback.
  const minRefreshMs = resolveStockSimpleChartMinRefreshMs({
    range: requestRange,
  });

  const {
    result: chartState,
    isLoading,
    run: retry,
  } = usePromiseResult<IStockSimpleChartState>(
    async () => {
      const stateScope = {
        scopeKey,
        assetKey,
        range: requestRange,
        session: requestSession,
        sessionsSupported: requestSessionsSupported,
      };
      let retained = lastLoadedRef.current;
      if (retained?.key !== scopeKey) {
        retained = retainOnRemount
          ? getFreshStockSimpleChartSeries(
              stockSimpleChartSeriesCache.get(remountCacheKey)?.series,
            )
          : undefined;
      }
      if (retained) lastLoadedRef.current = retained;
      const cached =
        retained?.key === scopeKey &&
        (retained.data.length > 0 || requestRange === 'All')
          ? retained
          : undefined;
      // A retained Desktop/Web route keeps this chart mounted after another
      // route takes over the shared detail state, and focus checks are off here,
      // so ownership is what stops the requests. The interval identity stays
      // untouched, which lets the route refetch as soon as it is active again.
      if (!active) {
        return cached
          ? {
              data: cached.data,
              loadedAt: cached.loadedAt,
              ...stateScope,
              status: 'success',
            }
          : { data: [], ...stateScope, status: 'pending' };
      }

      if (!requestReady) {
        return { data: [], ...stateScope, status: 'pending' };
      }

      stockSimpleChartRequestSeq += 1;
      const seq = stockSimpleChartRequestSeq;
      requestScopeRef.current.seq = seq;
      // One polling interval serves every range, so the per-range pace is
      // enforced here (including empty All probes to prevent 30s probe storms).
      // A scope change skips this and reloads immediately.
      if (cached && Date.now() - cached.loadedAt < minRefreshMs) {
        return {
          data: cached.data,
          loadedAt: cached.loadedAt,
          ...stateScope,
          status: 'success',
        };
      }

      if (retainOnRemount) {
        const previous = stockSimpleChartSeriesCache.get(remountCacheKey);
        stockSimpleChartSeriesCache.set(remountCacheKey, {
          requestedSeq: seq,
          series: getFreshStockSimpleChartSeries(previous?.series),
        });
      }

      const isCurrentRequest = () =>
        requestScopeRef.current.seq === seq &&
        requestScopeRef.current.active &&
        requestScopeRef.current.scopeKey === scopeKey &&
        isMountedRef.current;

      try {
        const data = await fetchStockSimpleChartPoints({
          coinGeckoId: requestCoinGeckoId,
          isNative: requestIsNative,
          marketAssetId: requestMarketAssetId,
          networkId: requestNetworkId,
          priceMode: requestPriceMode,
          range: requestRange,
          session: requestSession,
          sessionsSupported: requestSessionsSupported,
          stockId: requestStockId,
          tokenAddress: requestTokenAddress,
        });

        if (!isCurrentRequest()) {
          return {
            data,
            loadedAt: Date.now(),
            ...stateScope,
            status: 'success',
          };
        }

        if (data.length > 0) {
          autoFallbackAttemptedAssetKeyRef.current = assetKey;
        }

        const canAutoFallback =
          requestScopeRef.current.allowAutoFallback &&
          Boolean(requestScopeRef.current.onRangeFallback) &&
          canAutoFallbackStockSimpleChartRange({
            coinGeckoId: requestCoinGeckoId,
            marketAssetId: requestMarketAssetId,
            networkId: requestNetworkId,
            priceMode: requestPriceMode,
            tokenAddress: requestTokenAddress,
          }) &&
          autoFallbackAttemptedAssetKeyRef.current !== assetKey;

        if (data.length === 0 && canAutoFallback) {
          const fallbackRanges =
            getTokenSimpleChartFallbackRanges(requestRange);
          const probedRanges: IStockSimpleChartRange[] = [requestRange];
          let fallbackError: unknown;
          for (const fallbackRange of fallbackRanges) {
            if (
              !isCurrentRequest() ||
              !requestScopeRef.current.allowAutoFallback
            ) {
              break;
            }
            const excludeAllFallbackIntervals =
              fallbackRange === 'All' && !requestCoinGeckoId
                ? getTokenSimpleChartExcludedAllFallbackIntervals(probedRanges)
                : undefined;
            let fallbackData: IMarketTokenChart = [];
            try {
              fallbackData = await fetchStockSimpleChartPoints({
                coinGeckoId: requestCoinGeckoId,
                excludeAllFallbackIntervals,
                isNative: requestIsNative,
                marketAssetId: requestMarketAssetId,
                networkId: requestNetworkId,
                priceMode: requestPriceMode,
                range: fallbackRange,
                session: requestSession,
                sessionsSupported: requestSessionsSupported,
                stockId: requestStockId,
                tokenAddress: requestTokenAddress,
              });
              probedRanges.push(fallbackRange);
            } catch (error) {
              fallbackError ??= error;
              fallbackData = [];
            }
            if (
              !isCurrentRequest() ||
              !requestScopeRef.current.allowAutoFallback
            ) {
              break;
            }
            if (fallbackData.length > 0) {
              autoFallbackAttemptedAssetKeyRef.current = assetKey;
              const fallbackScopeKey = buildStockSimpleChartScopeKey({
                coinGeckoId: requestCoinGeckoId,
                marketAssetId: requestMarketAssetId,
                networkId: requestNetworkId,
                priceMode: requestPriceMode,
                range: fallbackRange,
                session: requestSession,
                sessionsSupported: requestSessionsSupported,
                stockId: requestStockId,
                tokenAddress: requestTokenAddress,
              });
              const fallbackRemountCacheKey =
                buildStockSimpleChartSeriesCacheKey({
                  isNative: requestIsNative,
                  scopeKey: fallbackScopeKey,
                });
              const fallbackLoadedAt = Date.now();
              const fallbackSeries: IStockSimpleChartSeries = {
                key: fallbackScopeKey,
                data: fallbackData,
                loadedAt: fallbackLoadedAt,
                seq,
              };
              lastLoadedRef.current = fallbackSeries;
              if (
                retainOnRemount &&
                isMountedRef.current &&
                (stockSimpleChartSeriesCache.get(fallbackRemountCacheKey)
                  ?.requestedSeq ?? 0) <= seq
              ) {
                stockSimpleChartSeriesCache.set(fallbackRemountCacheKey, {
                  requestedSeq: seq,
                  series: fallbackSeries,
                });
              }
              requestScopeRef.current.onRangeFallback?.(fallbackRange);
              return {
                data: fallbackData,
                loadedAt: fallbackLoadedAt,
                ...stateScope,
                range: fallbackRange,
                scopeKey: fallbackScopeKey,
                status: 'success',
              };
            }
          }
          if (isCurrentRequest() && requestScopeRef.current.allowAutoFallback) {
            if (fallbackError !== undefined) {
              throw fallbackError;
            }
            autoFallbackAttemptedAssetKeyRef.current = assetKey;
          }
        }

        const loadedAt = Date.now();
        if (
          isCurrentRequest() &&
          shouldStoreStockSimpleChartSeries({
            currentScopeKey: requestScopeRef.current.scopeKey,
            requestScopeKey: scopeKey,
            requestSeq: seq,
            storedSeq: lastLoadedRef.current?.seq,
          })
        ) {
          lastLoadedRef.current = {
            key: scopeKey,
            data,
            loadedAt,
            seq,
          };
          if (
            retainOnRemount &&
            isMountedRef.current &&
            stockSimpleChartSeriesCache.get(remountCacheKey)?.requestedSeq ===
              seq
          ) {
            stockSimpleChartSeriesCache.set(remountCacheKey, {
              requestedSeq: seq,
              series: data.length > 0 ? lastLoadedRef.current : undefined,
            });
          }
        }
        return {
          data,
          loadedAt,
          ...stateScope,
          status: 'success',
        };
      } catch (_error) {
        // Refreshes run unattended, so a single failed one must not replace a
        // drawn line with the error state.
        const lastLoaded = lastLoadedRef.current;
        if (lastLoaded?.key === scopeKey && lastLoaded.data.length) {
          return {
            data: lastLoaded.data,
            loadedAt: lastLoaded.loadedAt,
            ...stateScope,
            status: 'success',
          };
        }
        return { data: [], ...stateScope, status: 'error' };
      }
    },
    [
      active,
      requestReady,
      requestCoinGeckoId,
      requestIsNative,
      requestMarketAssetId,
      requestNetworkId,
      requestPriceMode,
      requestRange,
      requestSession,
      requestSessionsSupported,
      requestStockId,
      requestTokenAddress,
      minRefreshMs,
      retainOnRemount,
      isMountedRef,
      remountCacheKey,
      scopeKey,
      assetKey,
    ],
    {
      initResult: {
        data: initialSeries?.data ?? [],
        loadedAt: initialSeries?.loadedAt,
        scopeKey: initialSeries ? scopeKey : '',
        assetKey: initialSeries ? assetKey : '',
        range: requestRange,
        session: requestSession,
        sessionsSupported: requestSessionsSupported,
        status: initialSeries ? 'success' : 'pending',
      },
      watchLoading: true,
      checkIsFocused: false,
      // Without this the series stops at mount time and only its pinned tail
      // moves, drawing the time since as one straight segment.
      pollingInterval: STOCK_SIMPLE_CHART_POLLING_MS,
      runImmediatelyOnMount: platformEnv.isNative,
      revalidateOnReconnect: true,
    },
  );

  const retainedSeries = retainOnRemount
    ? getFreshStockSimpleChartSeries(
        stockSimpleChartSeriesCache.get(remountCacheKey)?.series,
      )
    : undefined;
  const displayedChartState =
    retainedSeries &&
    (chartState.scopeKey !== scopeKey || chartState.status === 'pending')
      ? {
          data: retainedSeries.data,
          loadedAt: retainedSeries.loadedAt,
          scopeKey,
          assetKey,
          range: requestRange,
          session: requestSession,
          sessionsSupported: requestSessionsSupported,
          status: 'success' as const,
        }
      : chartState;
  const isCurrentScopeLoaded = displayedChartState.scopeKey === scopeKey;
  const isRetainingRange =
    retainPreviousRange &&
    !isCurrentScopeLoaded &&
    displayedChartState.assetKey === assetKey &&
    displayedChartState.status === 'success' &&
    displayedChartState.data.length > 0;
  // Keep the old series' clipping and reference line until the new range lands.
  const displayedRange = isRetainingRange
    ? displayedChartState.range
    : requestRange;
  const displayedSession = isRetainingRange
    ? displayedChartState.session
    : requestSession;
  const displayedSessionsSupported = isRetainingRange
    ? (displayedChartState.sessionsSupported ?? requestSessionsSupported)
    : requestSessionsSupported;
  const intervalSeconds =
    resolveStockSimpleChartBucketSeconds({
      coinGeckoId: requestCoinGeckoId,
      marketAssetId: requestMarketAssetId,
      priceMode: requestPriceMode,
      range: displayedRange,
    }) ?? getStockSimpleChartFallbackBucketSeconds(displayedChartState.data);
  const titleQuote = requestPriceMode === 'share' ? shareTitleQuote : undefined;
  const marketSession = resolveStockSimpleChartMarketSession({
    quoteSession: stockDetail?.marketStatus?.session,
    titleQuote,
  });
  const latestTrade = titleQuote?.latest;
  const closeReference = resolveStockSimpleChartCloseReference({
    marketSession,
    stockDetail,
    titleQuote,
  });
  const nowSeconds = Math.floor(Date.now() / 1000);
  const rawActiveSessionWindow = getStockSimpleChartActiveSessionWindow({
    nowSeconds,
    session: displayedSession,
    tradingHours,
  });
  const activeSessionWindowStart = rawActiveSessionWindow?.start;
  const activeSessionWindowEnd = rawActiveSessionWindow?.end;
  const activeSessionWindow = useMemo(
    () =>
      activeSessionWindowEnd === undefined
        ? undefined
        : {
            start: activeSessionWindowStart,
            end: activeSessionWindowEnd,
          },
    [activeSessionWindowEnd, activeSessionWindowStart],
  );
  const isSessionRunning =
    requestPriceMode === 'share' &&
    isStockSimpleChartSessionRunning({
      marketSession,
      session: displayedSession,
    });
  const isSessionSeriesCurrent = isStockSimpleChartSessionSeriesCurrent({
    nowSeconds,
    points: displayedChartState.data,
    session: displayedSession,
    sessionWindow: activeSessionWindow,
  });
  // The market is in the session and the series is today's run of it.
  const isSessionLive = isSessionRunning && isSessionSeriesCurrent;
  const isRangeLive = isStockSimpleChartRangeLive({
    loadedAt: displayedChartState.loadedAt,
    marketSession,
    nowSeconds,
    points: displayedChartState.data,
    priceMode: requestPriceMode,
    range: displayedRange,
    session: displayedSession,
    sessionsSupported: displayedSessionsSupported,
  });
  const isListingPaused = isStockSimpleChartListingPaused({
    nowSeconds,
    priceMode: requestPriceMode,
    priceUpdatedAt: stockDetail?.priceUpdatedAt,
    sessionsSupported: displayedSessionsSupported,
  });
  // Yesterday's run: a later session before it has begun today, or the run
  // still on screen right after the open until the chart refreshes.
  const isPreviousDaySession =
    requestPriceMode === 'share' &&
    (isStockSimpleChartSessionFromPreviousDay({
      marketSession,
      session: displayedSession,
    }) ||
      (isSessionRunning && !isSessionSeriesCurrent));
  // 1D of a listing without sessions keeps reporting the trading day.
  const isTradingDay =
    requestPriceMode === 'share' &&
    !displayedSessionsSupported &&
    displayedRange === '1D';
  const previousClose = resolveStockSimpleChartPreviousClose({
    isPreviousDaySession,
    marketSession,
    priceMode: requestPriceMode,
    range: displayedRange,
    session: displayedSession,
    sessionsSupported: displayedSessionsSupported,
    stockDetail: closeReference,
  });
  const headlinePreviousClose = resolveStockSimpleChartHeadlinePreviousClose({
    isTradingDay,
    priceMode: requestPriceMode,
    session: displayedSession,
    stockDetail: closeReference,
  });
  const endsOnLatestTrade = shouldEndStockSimpleChartOnLatestTrade({
    isSessionSeriesCurrent,
    marketSession,
    nowSeconds,
    points: displayedChartState.data,
    range: displayedRange,
    session: displayedSession,
    tradedAt: latestTrade?.time,
    tradeSession: latestTrade?.session,
  });
  const shouldMergeLivePrice = shouldMergeStockSimpleChartLivePrice({
    isSessionSeriesCurrent,
    marketSession,
    points: displayedChartState.data,
    priceMode: requestPriceMode,
    priceUpdatedAt: stockDetail?.priceUpdatedAt,
    range: displayedRange,
    session: displayedSession,
  });
  // The quote can trail the newest bucket by a minute or two, which holds the
  // live tail back. A series still gaining buckets is live on its own, so its
  // last point keeps pulsing through those gaps.
  const pulseLastPoint =
    active &&
    !isListingPaused &&
    !titleQuote?.isHalted &&
    latestTrade?.isCurrent !== false &&
    (endsOnLatestTrade ||
      shouldMergeLivePrice ||
      isSessionLive ||
      isRangeLive) &&
    resolveStockSimpleChartPulseLastPoint({
      stockDetail,
      stockId,
      tokenStock: tokenDetail?.stock,
    });
  const tailTrade = endsOnLatestTrade ? latestTrade : undefined;
  const tailTradePrice = tailTrade?.price;
  const tailTradeTime = tailTrade?.time;
  const chartData = useMemo(
    () =>
      resolveStockSimpleChartDisplayPoints({
        intervalSeconds,
        livePrice:
          tailTradePrice ?? (shouldMergeLivePrice ? livePrice : undefined),
        // The newest trade keeps its own time: it can be hours or days old.
        nowSeconds: tailTradeTime ?? Math.floor(Date.now() / 1000),
        points: applyStockSimpleChartClosingPrice({
          livePrice,
          points: displayedChartState.data,
          priceMode: requestPriceMode,
          priceUpdatedAt: stockDetail?.priceUpdatedAt,
          range: displayedRange,
        }),
      }),
    [
      displayedChartState.data,
      displayedRange,
      intervalSeconds,
      livePrice,
      requestPriceMode,
      shouldMergeLivePrice,
      stockDetail?.priceUpdatedAt,
      tailTradePrice,
      tailTradeTime,
    ],
  );

  // A session still running leaves the hours ahead of it empty.
  const timeSpanEnd = useMemo(
    () =>
      resolveStockSimpleChartSessionEnd({
        isSessionLive,
        points: chartData,
        session: displayedSession,
        sessionWindow: activeSessionWindow,
      }),
    [activeSessionWindow, chartData, displayedSession, isSessionLive],
  );

  // US listings only: the area under regular trading is a gradient and the
  // hover card names each point's session, for the share and its tokens alike.
  const showSessionAreas =
    Boolean(stockId) && hasStockSimpleChartSessions(stockDetail);
  const tokenSessionRange =
    requestPriceMode === 'token' &&
    showSessionAreas &&
    !isStockSimpleChartDailyRange(displayedRange)
      ? displayedRange
      : undefined;
  // The result keeps its stock and range: while another range loads the
  // previous result stays around and must not be drawn on the new series.
  const { result: tokenSessionResult } = usePromiseResult(
    async () => {
      if (!active || !stockId || !tokenSessionRange) return undefined;
      return {
        stockId,
        range: tokenSessionRange,
        points: await fetchStockSimpleChartSessionPoints({
          stockId,
          range: tokenSessionRange,
        }),
      };
    },
    [active, stockId, tokenSessionRange],
    {
      checkIsFocused: false,
      pollingInterval: STOCK_SIMPLE_CHART_SESSION_POLLING_MS,
      // A failed refresh keeps the last sessions; a failed first load has
      // none, so the tokenized price keeps the dotted area.
      keepResultIfError: true,
    },
  );
  const tokenSessionPoints =
    tokenSessionResult &&
    tokenSessionResult.stockId === stockId &&
    tokenSessionResult.range === tokenSessionRange
      ? tokenSessionResult.points
      : undefined;
  const sessionPoints =
    requestPriceMode === 'share'
      ? getStockSimpleChartSessionPoints(displayedChartState.data)
      : tokenSessionPoints;
  const currentTradingHours =
    tradingHours && tradingHours.validUntil > nowSeconds
      ? tradingHours
      : undefined;
  const sessionLabels = useMemo<IStockSimpleChartSessionLabels>(
    () => ({
      preMarket: intl.formatMessage({
        id: ETranslations.trading_hours_pre_market,
      }),
      regular: intl.formatMessage({
        id: ETranslations.trading_hours_regular_market,
      }),
      postMarket: intl.formatMessage({
        id: ETranslations.trading_hours_post_market,
      }),
      overnight: intl.formatMessage({
        id: ETranslations.trading_hours_overnight,
      }),
      closed: intl.formatMessage({ id: ETranslations.market_status_closed }),
      halted: intl.formatMessage({
        id: ETranslations.trading_hours_trading_halts,
      }),
    }),
    [intl],
  );
  const untaggedSession = resolveStockSimpleChartUntaggedSession(
    requestPriceMode === 'share' ? displayedSession : undefined,
  );
  const areaSegments = useMemo(
    () =>
      showSessionAreas
        ? buildStockSimpleChartAreaSegments({
            range: displayedRange,
            sessionPoints,
            untaggedSession,
            tradingHours: currentTradingHours,
            labels: sessionLabels,
          })
        : undefined,
    [
      currentTradingHours,
      displayedRange,
      sessionLabels,
      sessionPoints,
      showSessionAreas,
      untaggedSession,
    ],
  );

  const renderChartError = () => (
    <YStack
      testID="stock-simple-chart-error"
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      gap="$2"
    >
      <Icon name="InfoCircleOutline" size="$6" color="$iconSubdued" />
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({
          id: ETranslations.global_unknown_error_retry_message,
        })}
      </SizableText>
      <Button
        testID="stock-simple-chart-retry"
        size="small"
        variant="tertiary"
        onPress={() => {
          if (requestError) {
            onRequestRetry?.();
          } else {
            void retry();
          }
        }}
      >
        {intl.formatMessage({ id: ETranslations.global_retry })}
      </Button>
    </YStack>
  );

  let chartPlaceholder: ReactNode;
  // Retain only another range of this asset; never expose a previous asset.
  if (requestError) {
    chartPlaceholder = renderChartError();
  } else if (
    !requestReady ||
    displayedChartState.status === 'pending' ||
    (!isCurrentScopeLoaded && !isRetainingRange) ||
    (isLoading && !displayedChartState.data.length)
  ) {
    chartPlaceholder = (
      <Stack testID="stock-simple-chart-loading" width="100%" height="100%">
        <Skeleton width="100%" height="100%" />
      </Stack>
    );
  } else if (displayedChartState.status === 'error') {
    chartPlaceholder = renderChartError();
  } else if (!displayedChartState.data.length) {
    chartPlaceholder = (
      <YStack
        testID="stock-simple-chart-empty"
        width="100%"
        height="100%"
        alignItems="center"
        justifyContent="center"
        gap="$2"
      >
        <Icon name="ChartLine2Outline" size="$6" color="$iconSubdued" />
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.dexmarket_k_line_no_recent_transactions,
          })}
        </SizableText>
      </YStack>
    );
  }

  const hasChartPlaceholder = Boolean(chartPlaceholder);
  // The range's move is read beside its line, so it ends where the line does.
  const sharePrice =
    titleQuote && !displayedSession
      ? chartData.at(-1)?.[1]?.toString()
      : (latestTrade?.price ?? stockDetail?.price);
  const rangeChange = useMemo(
    () =>
      hasChartPlaceholder
        ? undefined
        : resolveStockSimpleChartRangeChange({
            isTradingDay,
            points: chartData,
            // Today's move, even while the chart draws an earlier run.
            previousClose: headlinePreviousClose,
            priceMode: requestPriceMode,
            range: displayedRange,
            session: displayedSession,
            sharePrice,
          }),
    [
      chartData,
      displayedRange,
      displayedSession,
      hasChartPlaceholder,
      headlinePreviousClose,
      isTradingDay,
      requestPriceMode,
      sharePrice,
    ],
  );
  const reportRangeChange = useReportMarketSimpleChartRangeChange();
  const seriesLoadedAt = displayedChartState.loadedAt;
  useEffect(() => {
    reportRangeChange(
      active && updateMarketDetail && rangeChange
        ? {
            ...rangeChange,
            widgetScope:
              seriesLoadedAt === undefined
                ? undefined
                : {
                    assetId: requestMarketAssetId,
                    networkId: requestNetworkId,
                    tokenAddress: requestTokenAddress,
                    observedAt: seriesLoadedAt,
                  },
          }
        : undefined,
    );
  }, [
    active,
    rangeChange,
    reportRangeChange,
    requestMarketAssetId,
    requestNetworkId,
    requestTokenAddress,
    seriesLoadedAt,
    updateMarketDetail,
  ]);
  useEffect(() => {
    onRangeChange?.(active ? rangeChange : undefined);
  }, [active, onRangeChange, rangeChange]);
  const [mountedAt] = useState(() => Date.now());
  const isKeptData = seriesLoadedAt !== undefined && seriesLoadedAt < mountedAt;
  // The frame's report can wait for a busy JS thread, so it carries the flag of
  // the render that drew it.
  const handleChartDrawn = useCallback(
    (drawnAt: number) => onChartShown?.({ isKeptData, shownAt: drawnAt }),
    [isKeptData, onChartShown],
  );
  // Unmounting (Pro mode, leaving the page) hands the header back to 24h.
  useEffect(() => () => reportRangeChange(undefined), [reportRangeChange]);

  useEffect(() => {
    const price = chartData.at(-1)?.[1];
    onPriceUpdate?.(
      active &&
        !chartPlaceholder &&
        typeof price === 'number' &&
        Number.isFinite(price) &&
        price > 0
        ? price
        : undefined,
    );
  }, [active, chartData, chartPlaceholder, onPriceUpdate]);

  let placeholder = chartPlaceholder;
  if (platformEnv.isNative && placeholder) {
    placeholder = (
      <Stack
        position="absolute"
        top={0}
        right={0}
        bottom={0}
        left={0}
        bg="$bgApp"
      >
        {placeholder}
      </Stack>
    );
  }

  return (
    <Stack
      width="100%"
      flex={1}
      minHeight={0}
      onLayout={(event) => {
        const nextHeight = Math.round(event.nativeEvent.layout.height);
        if (nextHeight > 0 && nextHeight !== chartHeight) {
          setChartHeight(nextHeight);
        }
      }}
    >
      {platformEnv.isNative || !chartPlaceholder ? (
        <StockPriceLineChart
          testID="stock-simple-chart-content"
          data={chartPlaceholder ? EMPTY_CHART_POINTS : chartData}
          height={chartHeight}
          maxLineHeight={maxLineHeight}
          minPriceRangeRatio={MIN_PRICE_RANGE_RATIO}
          pulseLastPoint={pulseLastPoint}
          previousClose={chartPlaceholder ? undefined : previousClose}
          timeSpanEnd={chartPlaceholder ? undefined : timeSpanEnd}
          trend={resolveStockSimpleChartTrend({
            isPreviousDaySession,
            points: chartData,
            previousClose,
            rangeChange,
          })}
          showCurrentPriceLabel
          priceScaleFormat={priceScaleFormat}
          hoverLabelLargePrice
          areaSegments={chartPlaceholder ? undefined : areaSegments}
          onChartDrawn={
            onChartShown && !chartPlaceholder ? handleChartDrawn : undefined
          }
        />
      ) : null}
      {titleQuote && rangeChange && !displayedSession ? (
        <StockSimpleChartRangeChangeLabel
          change={rangeChange}
          isFlush={isRangeChangeFlush}
        />
      ) : null}
      {placeholder}
    </Stack>
  );
}
