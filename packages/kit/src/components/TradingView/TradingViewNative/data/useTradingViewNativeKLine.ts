// cspell:ignore MACD
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/components/src/hooks/useVisibilityChange';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { createDrawingHistoryLoader } from '../drawings/drawingHistory';
import {
  getTradingViewNativeChartType,
  isTradingViewNativeSingleValueHistory,
} from '../utils/chartType';
import { getTradingViewNativeViewportPointRange } from '../utils/chartViewport';

import {
  getChartVisibilityState,
  onChartVisibilityStateChange,
} from './chartVisibility';
import {
  HISTORY_RETRY_DELAYS,
  areKLinePointsEqual,
  createRealtimePricePoint,
  getHistoryTimeFrom,
  isAbortError,
  isFixedCandleInterval,
  mergeKLinePoints,
  mergeRealtimePoint,
  normalizeKLinePoints,
  normalizeKLinePointsInRange,
  recordCandleRead,
  retryHistoryRequest,
  waitForHistoryRetry,
} from './kLinePoints';
import { createTradingViewNativeDataProvider } from './providers/createTradingViewNativeDataProvider';
import { logTradingViewNativeDataError } from './tradingViewNativeDataLogger';
import {
  emitTradingViewNativeDebugEvent,
  getTradingViewNativeDebugErrorMessage,
} from './tradingViewNativeDebugLogger';
import {
  DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL,
  TRADING_VIEW_NATIVE_KLINE_INTERVALS,
  TRADING_VIEW_NATIVE_STOCK_KLINE_INTERVALS,
  TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT,
  getTradingViewNativeEmptyIntervalFallbacks,
  getTradingViewNativeKLineInterval,
} from './tradingViewNativeIntervals';
import {
  getTradingViewNativeIntervalStorageNamespace,
  readStoredTradingViewActiveInterval,
  readTradingViewNativeActiveInterval,
  saveTradingViewNativeActiveInterval,
} from './tradingViewNativeIntervalStorage';

import type { ICandleRevisions } from './kLinePoints';
import type {
  ITradingViewNativeDataProvider,
  ITradingViewNativeHistoryRequest,
  ITradingViewNativeHistoryResponse,
  ITradingViewNativeRateLimitRetries,
  ITradingViewNativeRealtimeSubscription,
  ITradingViewNativeRealtimeUpdate,
} from './providers/types';
import type {
  ITradingViewNativeChartInterval,
  ITradingViewNativeKLineInterval,
} from './tradingViewNativeIntervals';
import type { ITradingViewNativeIntervalStorageNamespace } from './tradingViewNativeIntervalStorage';
import type {
  ITradingViewNativeCandleTimeMode,
  ITradingViewNativeDataState,
  ITradingViewNativeSource,
  ITradingViewNativeStorageNamespace,
} from '../types';
import type {
  ITradingViewNativeFollowedTimeRange,
  ITradingViewNativeViewportRequest,
  ITradingViewNativeViewportTarget,
} from '../utils/chartViewport';

const HISTORY_GAP_SEARCH_PADDING_POINT_COUNT = 20;
const HISTORY_NEWER_LOAD_MORE_THRESHOLD = 20;
const HISTORY_OLDER_LOAD_MORE_FALLBACK_THRESHOLD = 20;
const HISTORY_OLDER_LOAD_MORE_FALLBACK_TARGET_POINT_COUNT = Math.ceil(
  TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT / 2,
);
// MACD with its default settings (12, 26, 9) has its first DIF value at the
// 26th candle and its first DEA and histogram value 8 candles later, the 34th.
// To start with the first visible candle they need 33 candles before it.
const HISTORY_STOCK_WARMUP_POINT_COUNT = 33;
const HISTORY_GAP_REQUEST_CANDLE_COUNT = 100;
const HISTORY_GAP_EMPTY_SCAN_PAGE_COUNT = 4;
const HISTORY_BOUNDARY_PREFETCH_CACHE_MAX_SIZE = 100;
const HISTORY_BOUNDARY_PREFETCH_CACHE_TTL = 24 * 60 * 60 * 1000;
const HISTORY_BOUNDARY_SEARCH_INTERVAL_VALUE: ITradingViewNativeChartInterval =
  '1W';
const MAX_SPARSE_HISTORY_CONSECUTIVE_EMPTY_WINDOW_COUNT = 25;
const MAX_SPARSE_HISTORY_REQUEST_ATTEMPT_COUNT = 100;
const MAX_VIEWPORT_HISTORY_PAGE_COUNT = 20;
const MAX_VIEWPORT_HISTORY_BOUNDARY_SEARCH_COUNT = 32;
const MAX_REALTIME_BUFFER_CANDLES = 160;
const REALTIME_SELF_HEAL_INTERVAL = 30_000;
const REALTIME_STALE_THRESHOLD = 60_000;
// Focus of the desktop window; elsewhere the same as visibility. Fullscreen
// toggles report an unknown state while the window keeps focus.
const CHART_FOCUS_OPTIONS = { ignoreUnknownDesktopState: true };
// Native Market history is capped at 200 points. Keep two slots before the
// target so a newest-page response still retains the requested candle.
const VIEWPORT_TARGET_FORWARD_CANDLE_COUNT =
  TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT;

let realtimeSubscriberSequence = 0;
let historyDebugRequestSequence = 0;

function getHistoryPointTypeScopeKey(
  seriesKey: string,
  interval: ITradingViewNativeChartInterval,
) {
  return `${seriesKey}:${interval}`;
}

type IHistoryDataSource = 'fallback' | 'primary';
type IHistoryPointTypeClassification = 'fallbackSingle' | 'ohlc' | 'single';

function resolveHistoryPointTypeClassification({
  currentClassification,
  historySource,
  pointType,
}: {
  currentClassification?: IHistoryPointTypeClassification;
  historySource?: 'fallback';
  pointType?: ITradingViewNativeHistoryResponse['pointType'];
}): IHistoryPointTypeClassification {
  if (isTradingViewNativeSingleValueHistory(pointType)) {
    if (historySource === 'fallback') {
      // A fallback page may fill an isolated gap, so it cannot replace a
      // chart type already established by the primary history source.
      return currentClassification ?? 'fallbackSingle';
    }
    return 'single';
  }
  return currentClassification === 'single' ? 'single' : 'ohlc';
}

function isSingleValueHistoryClassification(
  classification?: IHistoryPointTypeClassification,
) {
  return classification === 'fallbackSingle' || classification === 'single';
}

interface IChartData {
  chartPictureVersion: number;
  interval: ITradingViewNativeChartInterval;
  autoFallbackRestoreInterval?: ITradingViewNativeChartInterval;
  seriesKey: string;
  points: IMarketTokenKLineDataPoint[];
}

const RECENT_CHART_LIMIT = 8;
const RECENT_CHART_POINT_LIMIT = 1000;
const RECENT_CHART_TTL = 60_000;
// Candles kept in this cache get a picture version of their own: below 0, where
// loaded history counts from 0, and never given twice. So the history that
// replaces them on screen always has another version and the chart draws every
// candle again, also when the candle count is the same.
let recentChartPictureVersion = 0;
// Public candles only, owned by the UI runtime; account lines and marks never enter this cache.
const recentCharts = new Map<
  string,
  {
    // The time mode of the provider that loaded these points. A provider made
    // for the next open answers with its default until its history arrives.
    candleTimeMode: ITradingViewNativeCandleTimeMode;
    data: IChartData;
    // What the loaded history said these points are, so that single-value
    // history is drawn as a line again before the next history arrives.
    historyPointType?: IHistoryPointTypeClassification;
    updatedAt: number;
  }
>();

export function clearTradingViewNativeRecentCharts() {
  recentCharts.clear();
}

// A chart that opens again within the TTL shows its last candles at once and
// refreshes them, instead of the loading mask. Kept for a Perps coin and for a
// Market token's own history. A coin's candles under the Market chart, stocks
// and assets load every time.
function keepsRecentChart({
  sourceKind,
  storageNamespace,
}: {
  sourceKind: ITradingViewNativeSource['kind'];
  storageNamespace?: ITradingViewNativeStorageNamespace;
}) {
  return (
    sourceKind === 'market' ||
    (storageNamespace === 'perps' && sourceKind === 'hyperliquid')
  );
}

interface IHistoryState {
  error?: unknown;
  interval: ITradingViewNativeChartInterval;
  lastUpdatedAt?: number;
  seriesKey: string;
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
}

interface IRealtimeState {
  error?: unknown;
  interval: ITradingViewNativeChartInterval;
  lastUpdatedAt?: number;
  seriesKey: string;
  status: 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error';
}

interface IHistoryPaginationState {
  recheckVisibleGap?: () => void;
  abortController?: AbortController;
  earliestTimestamp?: number;
  hasMore: boolean;
  hasMoreAfter: boolean;
  interval: ITradingViewNativeChartInterval;
  isLoading: boolean;
  newerCursorTimestamp?: number;
  seriesKey: string;
}

interface IActiveIntervalState {
  interval: ITradingViewNativeChartInterval;
  namespace: ITradingViewNativeIntervalStorageNamespace;
}

interface IHistoryCoverageRange {
  from: number;
  to: number;
}

interface IHistoryCoverageState {
  gapToleranceIntervals: number;
  interval: ITradingViewNativeChartInterval;
  ranges: IHistoryCoverageRange[];
  seriesKey: string;
}

interface IHistoryBoundaryPrefetchPage {
  earliestTimestamp?: number;
  hasMoreBefore: boolean;
  historySource?: 'fallback';
  points: IMarketTokenKLineDataPoint[];
  timeFrom: number;
  timeTo: number;
}

interface IHistoryBoundaryAvailableTimeRange {
  from: number;
  seriesKey: string;
}

interface IHistoryBoundaryPrefetchCacheEntry {
  expiresAt: number;
  page: IHistoryBoundaryPrefetchPage;
}

interface IHistoryBoundaryTimestampCacheEntry {
  earliestTimestamp: number;
  expiresAt: number;
}

interface IHistoryBoundaryPrefetchRequest {
  abortController: AbortController;
  promise: Promise<IHistoryBoundaryPrefetchPage | null>;
}

interface IHistoryGapRecoveryResult {
  boundaryTimestamp: number;
  cursorTimestamp: number;
  hasMoreBefore: boolean;
  historySource?: 'fallback';
  points: IMarketTokenKLineDataPoint[];
}

interface IHistoryGapRecoveryProgressOptions {
  coverageState: IHistoryCoverageState;
  interval: ITradingViewNativeChartInterval;
  intervalSeconds: number;
  isActive: () => boolean;
  onPoints: (points: IMarketTokenKLineDataPoint[]) => void;
  pagination: IHistoryPaginationState;
  seriesKey: string;
  timeTo: number;
}

interface IScopedVisiblePointRange {
  /** The point at the middle of the plot, when the chart reports it. */
  centerIndex?: number;
  followsLive: boolean;
  endIndex: number;
  interval: ITradingViewNativeChartInterval;
  seriesKey: string;
  startIndex: number;
}

interface IScopedViewportRequest extends ITradingViewNativeViewportRequest {
  interval: ITradingViewNativeChartInterval;
  seriesKey: string;
}

const historyBoundaryPrefetchCache = new Map<
  string,
  IHistoryBoundaryPrefetchCacheEntry
>();
const historyBoundaryPrefetchRequests = new Map<
  string,
  IHistoryBoundaryPrefetchRequest
>();
const historyBoundaryTimestampCache = new Map<
  string,
  IHistoryBoundaryTimestampCacheEntry
>();

export function clearTradingViewNativeHistoryBoundaryPrefetchCache() {
  historyBoundaryPrefetchRequests.forEach(({ abortController }) => {
    abortController.abort();
  });
  historyBoundaryPrefetchRequests.clear();
  historyBoundaryPrefetchCache.clear();
  historyBoundaryTimestampCache.clear();
}

function mergeScopedChartDataPoints({
  currentData,
  interval,
  points,
  revisions,
  seriesKey,
}: {
  currentData: IChartData | null;
  interval: ITradingViewNativeChartInterval;
  points: IMarketTokenKLineDataPoint[];
  revisions?: ICandleRevisions;
  seriesKey: string;
}) {
  if (
    !points.length ||
    currentData?.seriesKey !== seriesKey ||
    currentData.interval !== interval
  ) {
    return currentData;
  }
  const merged = mergeKLinePoints(currentData.points, points, revisions);
  if (merged === currentData.points) return currentData;
  return {
    ...currentData,
    chartPictureVersion: currentData.chartPictureVersion + 1,
    points: merged,
  };
}
function bufferRealtimePoint(
  buffer: Map<number, IMarketTokenKLineDataPoint>,
  point: IMarketTokenKLineDataPoint,
) {
  buffer.set(point.t, point);
  if (buffer.size <= MAX_REALTIME_BUFFER_CANDLES) {
    return;
  }

  let oldestTimestamp = Number.POSITIVE_INFINITY;
  buffer.forEach((_bufferedPoint, timestamp) => {
    oldestTimestamp = Math.min(oldestTimestamp, timestamp);
  });
  buffer.delete(oldestTimestamp);
}

function mergeRealtimePointBuffer(
  points: IMarketTokenKLineDataPoint[],
  realtimePoints: Iterable<IMarketTokenKLineDataPoint>,
) {
  return mergeKLinePoints(points, realtimePoints);
}

function getHasPotentialEarlierHistory({
  earliestTimestamp,
  historyBoundaryTimestamp,
  historySource,
  pageHasMoreHistory,
  sourceKind,
}: {
  earliestTimestamp?: number;
  historyBoundaryTimestamp?: number;
  historySource?: 'fallback';
  pageHasMoreHistory: boolean;
  sourceKind: ITradingViewNativeSource['kind'];
}) {
  if (sourceKind === 'market' && historySource !== 'fallback') {
    // A short Market page only exhausts its requested time window. Sparse
    // tokens may still have candles before that window.
    return (
      earliestTimestamp !== undefined &&
      earliestTimestamp > (historyBoundaryTimestamp ?? 0)
    );
  }
  return pageHasMoreHistory;
}

/**
 * The time span of the next newer page, or of a page filling a gap. A page
 * holds a few screens of candles, enough to keep up with a pan. A chart
 * following another one of a split view can need a time much further on, e.g.
 * after a picked date range, and then gets it in one page, up to a full
 * history request: a page at a time, it would line up again with every page.
 */
function getHistoryPageTimeSpan({
  followedDistance,
  historyRequestCandleCount,
  intervalSeconds,
}: {
  /**
   * How far past the start of the page, in its direction, the followed time
   * lies; undefined while the chart follows none.
   */
  followedDistance?: number;
  historyRequestCandleCount: number;
  intervalSeconds: number;
}) {
  const pageTimeSpan = HISTORY_GAP_REQUEST_CANDLE_COUNT * intervalSeconds;
  if (followedDistance === undefined || !(followedDistance > 0)) {
    return pageTimeSpan;
  }
  return Math.min(
    followedDistance + pageTimeSpan,
    Math.max(historyRequestCandleCount * intervalSeconds, pageTimeSpan),
  );
}

function getOlderHistoryPreloadPointCount({
  endIndex,
  startIndex,
  warmupPointCount,
}: {
  endIndex?: number;
  startIndex: number;
  /** Candles to have before the view, however few candles are in view. */
  warmupPointCount: number;
}) {
  if (!Number.isFinite(startIndex)) {
    return 0;
  }

  const loadedPointCountBeforeViewport = Math.max(Math.floor(startIndex), 0);
  if (endIndex === undefined) {
    return loadedPointCountBeforeViewport <=
      HISTORY_OLDER_LOAD_MORE_FALLBACK_THRESHOLD
      ? HISTORY_OLDER_LOAD_MORE_FALLBACK_TARGET_POINT_COUNT
      : 0;
  }
  if (!Number.isFinite(endIndex)) {
    return 0;
  }
  const visiblePointCount = Math.max(
    Math.ceil(endIndex) - Math.floor(startIndex),
    1,
  );
  const preloadTriggerPointCount = Math.ceil(visiblePointCount / 2);
  if (
    loadedPointCountBeforeViewport > preloadTriggerPointCount &&
    loadedPointCountBeforeViewport >= warmupPointCount
  ) {
    return 0;
  }

  return Math.max(
    Math.max(visiblePointCount, warmupPointCount) -
      loadedPointCountBeforeViewport,
    0,
  );
}

function getHistoryBoundaryPrefetchCacheKey(seriesKey: string) {
  return `${seriesKey}:${HISTORY_BOUNDARY_SEARCH_INTERVAL_VALUE}`;
}

function getHistoryBoundarySearchInterval() {
  return (
    getTradingViewNativeKLineInterval(HISTORY_BOUNDARY_SEARCH_INTERVAL_VALUE) ??
    TRADING_VIEW_NATIVE_KLINE_INTERVALS[7]
  );
}

function getCachedHistoryBoundaryTimestamp(cacheKey: string) {
  const entry = historyBoundaryTimestampCache.get(cacheKey);
  if (!entry) {
    return undefined;
  }
  if (entry.expiresAt <= Date.now()) {
    historyBoundaryTimestampCache.delete(cacheKey);
    return undefined;
  }

  historyBoundaryTimestampCache.delete(cacheKey);
  historyBoundaryTimestampCache.set(cacheKey, entry);
  return entry.earliestTimestamp;
}

function cacheHistoryBoundaryTimestamp({
  cacheKey,
  earliestTimestamp,
}: {
  cacheKey: string;
  earliestTimestamp: number;
}) {
  if (!Number.isFinite(earliestTimestamp)) {
    return;
  }
  historyBoundaryTimestampCache.delete(cacheKey);
  historyBoundaryTimestampCache.set(cacheKey, {
    earliestTimestamp,
    expiresAt: Date.now() + HISTORY_BOUNDARY_PREFETCH_CACHE_TTL,
  });
  while (
    historyBoundaryTimestampCache.size >
    HISTORY_BOUNDARY_PREFETCH_CACHE_MAX_SIZE
  ) {
    const oldestCacheKey = historyBoundaryTimestampCache.keys().next().value;
    if (!oldestCacheKey) {
      break;
    }
    historyBoundaryTimestampCache.delete(oldestCacheKey);
  }
}

function getCachedHistoryBoundaryPrefetchPage(cacheKey: string) {
  const entry = historyBoundaryPrefetchCache.get(cacheKey);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    historyBoundaryPrefetchCache.delete(cacheKey);
    return null;
  }

  historyBoundaryPrefetchCache.delete(cacheKey);
  historyBoundaryPrefetchCache.set(cacheKey, entry);
  return entry.page;
}

function cacheHistoryBoundaryPrefetchPage({
  cacheKey,
  page,
}: {
  cacheKey: string;
  page: IHistoryBoundaryPrefetchPage;
}) {
  historyBoundaryPrefetchCache.delete(cacheKey);
  historyBoundaryPrefetchCache.set(cacheKey, {
    expiresAt: Date.now() + HISTORY_BOUNDARY_PREFETCH_CACHE_TTL,
    page,
  });
  while (
    historyBoundaryPrefetchCache.size > HISTORY_BOUNDARY_PREFETCH_CACHE_MAX_SIZE
  ) {
    const oldestCacheKey = historyBoundaryPrefetchCache.keys().next().value;
    if (!oldestCacheKey) {
      break;
    }
    historyBoundaryPrefetchCache.delete(oldestCacheKey);
  }
}

function getHistoryBoundaryPrefetchPage(
  seriesKey: string,
): Promise<IHistoryBoundaryPrefetchPage | null> | null {
  const cacheKey = getHistoryBoundaryPrefetchCacheKey(seriesKey);
  const cachedPage = getCachedHistoryBoundaryPrefetchPage(cacheKey);
  if (cachedPage) {
    return Promise.resolve(cachedPage);
  }
  return historyBoundaryPrefetchRequests.get(cacheKey)?.promise ?? null;
}

interface IHistoryRequestAttemptBudget {
  remainingAttemptCount: number;
}

class HistoryRequestAttemptBudgetExhaustedError extends OneKeyLocalError {}

function createSparseHistoryRequestAttemptBudget(): IHistoryRequestAttemptBudget {
  return {
    remainingAttemptCount: MAX_SPARSE_HISTORY_REQUEST_ATTEMPT_COUNT,
  };
}

function consumeHistoryRequestAttempt(
  requestAttemptBudget?: IHistoryRequestAttemptBudget,
) {
  if (!requestAttemptBudget) {
    return;
  }
  if (requestAttemptBudget.remainingAttemptCount <= 0) {
    throw new HistoryRequestAttemptBudgetExhaustedError(
      'Sparse history request attempt budget exhausted',
    );
  }
  requestAttemptBudget.remainingAttemptCount -= 1;
}

async function fetchRequiredHistoryPage({
  historyProvider,
  request,
  requestAttemptBudget,
  unavailableMessage,
}: {
  historyProvider: ITradingViewNativeDataProvider;
  request: ITradingViewNativeHistoryRequest;
  requestAttemptBudget?: IHistoryRequestAttemptBudget;
  unavailableMessage: string;
}): Promise<ITradingViewNativeHistoryResponse> {
  return retryHistoryRequest({
    beforeAttempt: () => consumeHistoryRequestAttempt(requestAttemptBudget),
    beforeRetry: () => {
      if (requestAttemptBudget?.remainingAttemptCount === 0) {
        throw new HistoryRequestAttemptBudgetExhaustedError(
          'Sparse history request attempt budget exhausted',
        );
      }
    },
    request: async () => {
      const data = await historyProvider.fetchHistory(request);
      if (!data) {
        throw new OneKeyLocalError(unavailableMessage);
      }
      return data;
    },
    signal: request.signal,
  });
}

function prefetchHistoryBoundaryPage({
  autoHandleError,
  historyProvider,
  requestAttemptBudget,
  seriesKey,
}: {
  autoHandleError?: boolean;
  historyProvider: ITradingViewNativeDataProvider;
  requestAttemptBudget?: IHistoryRequestAttemptBudget;
  seriesKey: string;
}) {
  const cacheKey = getHistoryBoundaryPrefetchCacheKey(seriesKey);
  const existingPage = getCachedHistoryBoundaryPrefetchPage(cacheKey);
  if (existingPage) {
    return Promise.resolve(existingPage);
  }
  // A caller that joined a silent prefetch would lose its error toast.
  const requestKey =
    autoHandleError === false ? `${cacheKey}:silent` : cacheKey;
  const existingRequest = historyBoundaryPrefetchRequests.get(requestKey);
  if (existingRequest) {
    return existingRequest.promise;
  }

  const coarsestInterval = getHistoryBoundarySearchInterval();
  // Shared by charts of the series and not aborted when one goes away, so a
  // rate-limited page fails at once instead of waiting.
  const abortController = new AbortController();
  const timeFrom = 0;
  const timeTo = Math.floor(Date.now() / 1000);
  const promise = Promise.resolve()
    .then(async () => {
      let hasMoreBefore = true;
      let historySource: 'fallback' | undefined;
      let oldestPagePoints: IMarketTokenKLineDataPoint[] = [];
      let oldestPageTimeTo = timeTo;
      for (
        let pageIndex = 0;
        pageIndex < MAX_VIEWPORT_HISTORY_PAGE_COUNT;
        pageIndex += 1
      ) {
        const data = await fetchRequiredHistoryPage({
          historyProvider,
          request: {
            autoHandleError,
            interval: coarsestInterval,
            signal: abortController.signal,
            timeFrom,
            timeTo: oldestPageTimeTo,
            waitOutRateLimit: false,
          },
          requestAttemptBudget,
          unavailableMessage:
            'No weekly candle history response is available for boundary prefetch',
        });
        if (abortController.signal.aborted) {
          return null;
        }
        const pagePoints = normalizeKLinePointsInRange({
          from: timeFrom,
          points: data.points,
          to: oldestPageTimeTo,
        });
        if (!pagePoints.length) {
          hasMoreBefore = false;
          break;
        }

        historySource = data.historySource;
        oldestPagePoints = pagePoints;
        hasMoreBefore = historyProvider.hasMoreHistory({
          historySource: data.historySource,
          interval: coarsestInterval,
          receivedPointCount: pagePoints.length,
        });
        if (!hasMoreBefore) {
          break;
        }

        const nextPageTimeTo = pagePoints[0].t - 1;
        if (nextPageTimeTo <= timeFrom || nextPageTimeTo >= oldestPageTimeTo) {
          break;
        }
        oldestPageTimeTo = nextPageTimeTo;
      }
      if (!oldestPagePoints.length) {
        return null;
      }

      if (hasMoreBefore) {
        return {
          hasMoreBefore: true,
          historySource,
          points: oldestPagePoints,
          timeFrom,
          timeTo: oldestPageTimeTo,
        };
      }

      const dailyInterval = TRADING_VIEW_NATIVE_KLINE_INTERVALS.find(
        (interval) => interval.value === '1D',
      );
      const firstWeeklyTimestamp = oldestPagePoints[0]?.t;
      if (!dailyInterval || firstWeeklyTimestamp === undefined) {
        return null;
      }
      const dailyTimeFrom = Math.max(
        firstWeeklyTimestamp - dailyInterval.seconds,
        0,
      );
      const dailyTimeTo = Math.min(
        firstWeeklyTimestamp + coarsestInterval.seconds + dailyInterval.seconds,
        timeTo,
      );
      const dailyData = await fetchRequiredHistoryPage({
        historyProvider,
        request: {
          autoHandleError,
          interval: dailyInterval,
          signal: abortController.signal,
          timeFrom: dailyTimeFrom,
          timeTo: dailyTimeTo,
          waitOutRateLimit: false,
        },
        requestAttemptBudget,
        unavailableMessage:
          'No daily candle history response is available for boundary refinement',
      });
      if (abortController.signal.aborted) {
        return null;
      }
      const earliestTimestamp = normalizeKLinePointsInRange({
        from: dailyTimeFrom,
        points: dailyData.points,
        to: dailyTimeTo,
      })[0]?.t;
      if (earliestTimestamp === undefined) {
        throw new OneKeyLocalError(
          'No daily candle is available for boundary refinement',
        );
      }

      const page: IHistoryBoundaryPrefetchPage = {
        earliestTimestamp,
        hasMoreBefore: false,
        historySource,
        points: oldestPagePoints,
        timeFrom,
        timeTo: oldestPageTimeTo,
      };
      cacheHistoryBoundaryPrefetchPage({ cacheKey, page });
      cacheHistoryBoundaryTimestamp({
        cacheKey,
        earliestTimestamp,
      });
      return page;
    })
    .catch((error: unknown) => {
      if (
        !abortController.signal.aborted &&
        !isAbortError(error) &&
        !(error instanceof HistoryRequestAttemptBudgetExhaustedError)
      ) {
        logTradingViewNativeDataError(
          'Failed to prefetch native TradingView history boundary',
          error,
        );
      }
      return null;
    })
    .finally(() => {
      const request = historyBoundaryPrefetchRequests.get(requestKey);
      if (request?.abortController === abortController) {
        historyBoundaryPrefetchRequests.delete(requestKey);
      }
    });
  historyBoundaryPrefetchRequests.set(requestKey, {
    abortController,
    promise,
  });
  return promise;
}

async function recoverOlderHistoryFromBoundary({
  autoHandleError,
  historyProvider,
  initialConsecutiveEmptyWindowCount = 0,
  interval,
  onProgress,
  requestAttemptBudget,
  seriesKey,
  signal,
  targetPointCount,
  timeTo,
}: {
  autoHandleError?: boolean;
  historyProvider: ITradingViewNativeDataProvider;
  initialConsecutiveEmptyWindowCount?: number;
  interval: ITradingViewNativeKLineInterval;
  onProgress?: (result: IHistoryGapRecoveryResult) => void;
  requestAttemptBudget: IHistoryRequestAttemptBudget;
  seriesKey: string;
  signal: AbortSignal;
  targetPointCount: number;
  timeTo: number;
}): Promise<IHistoryGapRecoveryResult | null> {
  const boundaryPage = await prefetchHistoryBoundaryPage({
    autoHandleError,
    historyProvider,
    requestAttemptBudget,
    seriesKey,
  });
  if (
    signal.aborted ||
    !boundaryPage ||
    boundaryPage.hasMoreBefore ||
    boundaryPage.earliestTimestamp === undefined
  ) {
    return null;
  }

  const boundaryTimestamp = boundaryPage.earliestTimestamp;
  if (boundaryTimestamp > timeTo) {
    return {
      boundaryTimestamp,
      cursorTimestamp: boundaryTimestamp,
      hasMoreBefore: false,
      points: [],
    };
  }

  let cursorTimeTo = Math.floor(timeTo);
  let cursorTimestamp = cursorTimeTo + 1;
  let consecutiveEmptyWindowCount = Math.max(
    Math.floor(initialConsecutiveEmptyWindowCount),
    0,
  );
  let historySource: 'fallback' | undefined;
  let points: IMarketTokenKLineDataPoint[] = [];
  const normalizedTargetPointCount = Math.max(Math.floor(targetPointCount), 1);
  const requestCandleCount = Math.max(
    Math.floor(historyProvider.getHistoryRequestCandleCount(interval)),
    1,
  );
  const buildResult = (): IHistoryGapRecoveryResult => ({
    boundaryTimestamp,
    cursorTimestamp,
    hasMoreBefore: cursorTimestamp > boundaryTimestamp,
    historySource,
    points,
  });

  while (
    cursorTimeTo >= boundaryTimestamp &&
    points.length < normalizedTargetPointCount &&
    consecutiveEmptyWindowCount <
      MAX_SPARSE_HISTORY_CONSECUTIVE_EMPTY_WINDOW_COUNT &&
    requestAttemptBudget.remainingAttemptCount > 0
  ) {
    const rangeTimeTo = cursorTimeTo;
    const rangeTimeFrom = Math.max(
      getHistoryTimeFrom({
        candleCount: requestCandleCount,
        intervalSeconds: interval.seconds,
        timeTo: rangeTimeTo,
      }),
      boundaryTimestamp,
    );
    let data: ITradingViewNativeHistoryResponse;
    try {
      data = await fetchRequiredHistoryPage({
        historyProvider,
        request: {
          autoHandleError,
          interval,
          signal,
          timeFrom: rangeTimeFrom,
          timeTo: rangeTimeTo,
        },
        requestAttemptBudget,
        unavailableMessage:
          'No candle history response is available for sparse history recovery',
      });
    } catch (error) {
      if (error instanceof HistoryRequestAttemptBudgetExhaustedError) {
        break;
      }
      throw error;
    }
    if (signal.aborted) {
      return null;
    }

    historySource = data.historySource;
    if (historySource === 'fallback') {
      return {
        boundaryTimestamp,
        cursorTimestamp: boundaryTimestamp,
        hasMoreBefore: false,
        historySource,
        points: [],
      };
    }

    const rangePoints = normalizeKLinePointsInRange({
      from: rangeTimeFrom,
      points: data.points,
      to: rangeTimeTo,
    });
    consecutiveEmptyWindowCount = rangePoints.length
      ? 0
      : consecutiveEmptyWindowCount + 1;
    points = mergeKLinePoints(points, rangePoints);
    const rangeMayBeTruncated = historyProvider.hasMoreHistory({
      historySource,
      interval,
      receivedPointCount: rangePoints.length,
    });

    // A short page only exhausts its requested time window. Keep walking older
    // windows until the next-screen target, the real history boundary, or the
    // consecutive-empty safety limit is met.
    // A capped page resumes from its earliest returned candle without splitting
    // and refetching the same range.
    cursorTimestamp = rangeMayBeTruncated
      ? (rangePoints[0]?.t ?? rangeTimeFrom)
      : rangeTimeFrom;
    cursorTimeTo = cursorTimestamp - 1;
    onProgress?.(buildResult());
  }

  return buildResult();
}

function getLatestTimestamp(...timestamps: (number | undefined)[]) {
  const validTimestamps = timestamps.filter(
    (timestamp): timestamp is number => timestamp !== undefined,
  );
  return validTimestamps.length ? Math.max(...validTimestamps) : undefined;
}

async function findFirstHistoryPageAtOrAfterByBinarySearch({
  historyProvider,
  interval,
  knownPoint,
  signal,
  timeFrom,
}: {
  historyProvider: ITradingViewNativeDataProvider;
  interval: ITradingViewNativeKLineInterval;
  knownPoint: IMarketTokenKLineDataPoint;
  signal: AbortSignal;
  timeFrom: number;
}) {
  let lowerBound = Math.max(Math.floor(timeFrom), 0);
  let upperBound = knownPoint.t;
  let candidateHistorySource: 'fallback' | undefined;
  let candidatePoints = [knownPoint];
  const minimumSearchSpan = Math.max(Math.floor(interval.seconds), 1);

  // Market history returns the newest capped page inside a range. Binary
  // probing finds the first non-empty candle without downloading every page.
  for (
    let searchIndex = 0;
    searchIndex < MAX_VIEWPORT_HISTORY_BOUNDARY_SEARCH_COUNT &&
    upperBound - lowerBound > minimumSearchSpan;
    searchIndex += 1
  ) {
    const timeTo = lowerBound + Math.floor((upperBound - lowerBound) / 2);
    if (timeTo <= lowerBound || timeTo >= upperBound) {
      break;
    }

    const data = await fetchRequiredHistoryPage({
      historyProvider,
      request: {
        interval,
        signal,
        timeFrom: lowerBound,
        timeTo,
      },
      unavailableMessage:
        'No candle history response is available for boundary search',
    });
    if (signal.aborted) {
      return null;
    }

    const points = normalizeKLinePointsInRange({
      from: lowerBound,
      points: data.points,
      to: timeTo,
    });
    if (points.length) {
      candidateHistorySource = data.historySource;
      candidatePoints = points;
      upperBound = points[0].t;
    } else {
      lowerBound = timeTo + 1;
    }
  }

  return {
    historySource: candidateHistorySource,
    points: candidatePoints,
    timestamp: upperBound,
  };
}

async function findFirstHistoryPageAtOrAfter({
  historyProvider,
  interval,
  knownPoint,
  prefetchedCoarsestPage,
  signal,
  timeFrom,
}: {
  historyProvider: ITradingViewNativeDataProvider;
  interval: ITradingViewNativeKLineInterval;
  knownPoint: IMarketTokenKLineDataPoint;
  prefetchedCoarsestPage?: IHistoryBoundaryPrefetchPage | null;
  signal: AbortSignal;
  timeFrom: number;
}) {
  const coarsestInterval = getHistoryBoundarySearchInterval();
  const activeIntervalIndex = TRADING_VIEW_NATIVE_KLINE_INTERVALS.findIndex(
    (candidate) => candidate.value === interval.value,
  );
  const coarsestIntervalIndex = TRADING_VIEW_NATIVE_KLINE_INTERVALS.findIndex(
    (candidate) => candidate.value === coarsestInterval.value,
  );
  if (
    activeIntervalIndex < 0 ||
    coarsestIntervalIndex < 0 ||
    activeIntervalIndex >= coarsestIntervalIndex
  ) {
    return findFirstHistoryPageAtOrAfterByBinarySearch({
      historyProvider,
      interval,
      knownPoint,
      signal,
      timeFrom,
    });
  }

  let boundaryHistorySource: 'fallback' | undefined;
  let boundaryPoints: IMarketTokenKLineDataPoint[] = [];
  const reusablePrefetchedPage =
    prefetchedCoarsestPage &&
    prefetchedCoarsestPage.points.length > 0 &&
    prefetchedCoarsestPage.timeFrom <= timeFrom &&
    prefetchedCoarsestPage.timeTo >= timeFrom
      ? prefetchedCoarsestPage
      : null;
  let pageTimeTo = reusablePrefetchedPage?.timeTo ?? knownPoint.t;
  let reachedBoundary = false;
  for (
    let pageIndex = 0;
    pageIndex < MAX_VIEWPORT_HISTORY_PAGE_COUNT;
    pageIndex += 1
  ) {
    const data =
      pageIndex === 0 && reusablePrefetchedPage
        ? reusablePrefetchedPage
        : await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              interval: coarsestInterval,
              signal,
              timeFrom,
              timeTo: pageTimeTo,
            },
            unavailableMessage:
              'No weekly candle history response is available for boundary search',
          });
    if (signal.aborted) {
      return null;
    }

    const pagePoints = normalizeKLinePointsInRange({
      from: Math.max(timeFrom - coarsestInterval.seconds, 0),
      points: data.points,
      to: pageTimeTo,
    });
    if (!pagePoints.length) {
      reachedBoundary = boundaryPoints.length > 0;
      break;
    }

    boundaryHistorySource = data.historySource;
    boundaryPoints = pagePoints;
    const hasMoreHistory = historyProvider.hasMoreHistory({
      historySource: data.historySource,
      interval: coarsestInterval,
      receivedPointCount: pagePoints.length,
    });
    if (!hasMoreHistory) {
      reachedBoundary = true;
      break;
    }

    const nextPageTimeTo = pagePoints[0].t - 1;
    if (nextPageTimeTo <= timeFrom || nextPageTimeTo >= pageTimeTo) {
      reachedBoundary = true;
      break;
    }
    pageTimeTo = nextPageTimeTo;
  }

  if (!reachedBoundary || !boundaryPoints.length) {
    return findFirstHistoryPageAtOrAfterByBinarySearch({
      historyProvider,
      interval,
      knownPoint,
      signal,
      timeFrom,
    });
  }

  let boundaryTimestamp = boundaryPoints[0].t;
  let parentInterval = coarsestInterval;
  const refinementIntervals = TRADING_VIEW_NATIVE_KLINE_INTERVALS.slice(
    activeIntervalIndex,
    coarsestIntervalIndex,
  ).toReversed();
  for (const refinementInterval of refinementIntervals) {
    const requestTimeFrom = Math.max(
      boundaryTimestamp - parentInterval.seconds,
      0,
    );
    const requestTimeTo = boundaryTimestamp + parentInterval.seconds;
    const data = await fetchRequiredHistoryPage({
      historyProvider,
      request: {
        interval: refinementInterval,
        signal,
        timeFrom: requestTimeFrom,
        timeTo: requestTimeTo,
      },
      unavailableMessage:
        'No candle history response is available for boundary refinement',
    });
    if (signal.aborted) {
      return null;
    }

    const refinedPoints = normalizeKLinePointsInRange({
      from: Math.max(timeFrom - refinementInterval.seconds, requestTimeFrom, 0),
      points: data.points,
      to: requestTimeTo,
    });
    if (!refinedPoints.length) {
      return findFirstHistoryPageAtOrAfterByBinarySearch({
        historyProvider,
        interval,
        knownPoint,
        signal,
        timeFrom,
      });
    }

    boundaryHistorySource = data.historySource;
    boundaryPoints = refinedPoints;
    boundaryTimestamp = refinedPoints[0].t;
    parentInterval = refinementInterval;
  }

  return {
    historySource: boundaryHistorySource,
    points: boundaryPoints,
    timestamp: boundaryTimestamp,
  };
}

function mergeHistoryCoverageRanges({
  incomingRange,
  mergeTolerance,
  ranges,
}: {
  incomingRange: IHistoryCoverageRange;
  mergeTolerance: number;
  ranges: IHistoryCoverageRange[];
}) {
  const normalizedIncomingRange = {
    from: Math.min(incomingRange.from, incomingRange.to),
    to: Math.max(incomingRange.from, incomingRange.to),
  };
  if (
    !Number.isFinite(normalizedIncomingRange.from) ||
    !Number.isFinite(normalizedIncomingRange.to)
  ) {
    return ranges;
  }

  const sortedRanges = [...ranges, normalizedIncomingRange].toSorted(
    (first, second) => first.from - second.from,
  );
  const mergedRanges: IHistoryCoverageRange[] = [];
  for (const range of sortedRanges) {
    const previousRange = mergedRanges[mergedRanges.length - 1];
    if (!previousRange || range.from > previousRange.to + mergeTolerance) {
      mergedRanges.push({ ...range });
    } else {
      previousRange.to = Math.max(previousRange.to, range.to);
    }
  }
  return mergedRanges;
}

function addHistoryCoverageRange({
  coverageState,
  from,
  interval,
  intervalSeconds,
  seriesKey,
  to,
}: {
  coverageState: IHistoryCoverageState;
  from: number | undefined;
  interval: ITradingViewNativeChartInterval;
  intervalSeconds: number;
  seriesKey: string;
  to: number | undefined;
}) {
  if (
    coverageState.seriesKey !== seriesKey ||
    coverageState.interval !== interval ||
    from === undefined ||
    to === undefined
  ) {
    return;
  }
  coverageState.ranges = mergeHistoryCoverageRanges({
    incomingRange: { from, to },
    mergeTolerance: coverageState.gapToleranceIntervals * intervalSeconds,
    ranges: coverageState.ranges,
  });
}

function applyHistoryGapRecoveryToPagination({
  coverageState,
  interval,
  intervalSeconds,
  pagination,
  recovery,
  seriesKey,
  timeTo,
}: {
  coverageState: IHistoryCoverageState;
  interval: ITradingViewNativeChartInterval;
  intervalSeconds: number;
  pagination: IHistoryPaginationState;
  recovery: IHistoryGapRecoveryResult;
  seriesKey: string;
  timeTo: number;
}) {
  pagination.earliestTimestamp = recovery.cursorTimestamp;
  pagination.hasMore = recovery.hasMoreBefore;
  addHistoryCoverageRange({
    coverageState,
    from: recovery.cursorTimestamp,
    interval,
    intervalSeconds,
    seriesKey,
    to: timeTo,
  });
}

function createHistoryGapRecoveryProgressHandler({
  coverageState,
  interval,
  intervalSeconds,
  isActive,
  onPoints,
  pagination,
  seriesKey,
  timeTo,
}: IHistoryGapRecoveryProgressOptions) {
  let appliedCursorTimestamp: number | undefined;
  return (recovery: IHistoryGapRecoveryResult) => {
    if (
      !isActive() ||
      recovery.historySource === 'fallback' ||
      appliedCursorTimestamp === recovery.cursorTimestamp
    ) {
      return;
    }
    appliedCursorTimestamp = recovery.cursorTimestamp;
    applyHistoryGapRecoveryToPagination({
      coverageState,
      interval,
      intervalSeconds,
      pagination,
      recovery,
      seriesKey,
      timeTo,
    });
    onPoints(recovery.points);
  };
}

function getVisibleHistoryGap({
  centerIndex,
  coverageRanges,
  endIndex,
  gapTolerance,
  points,
  searchPaddingPointCount = HISTORY_GAP_SEARCH_PADDING_POINT_COUNT,
  startIndex,
}: {
  centerIndex?: number;
  coverageRanges: IHistoryCoverageRange[];
  endIndex: number;
  gapTolerance: number;
  points: IMarketTokenKLineDataPoint[];
  searchPaddingPointCount?: number;
  startIndex: number;
}) {
  const normalizedSearchPaddingPointCount = Math.max(
    Math.floor(searchPaddingPointCount),
    0,
  );
  const searchStartIndex = Math.max(
    Math.floor(startIndex) - normalizedSearchPaddingPointCount,
    0,
  );
  const searchEndIndex = Math.min(
    Math.ceil(endIndex) + normalizedSearchPaddingPointCount,
    points.length,
  );
  // The middle of the points in view is off the middle of the plot while part
  // of the plot is empty, and the gap fills from the side the plot's middle is
  // on: that side stays where it is.
  const visibleCenterIndex =
    centerIndex ??
    Math.floor(
      (Math.max(Math.floor(startIndex), 0) +
        Math.max(Math.ceil(endIndex) - 1, 0)) /
        2,
    );

  for (
    let pointIndex = searchStartIndex;
    pointIndex < searchEndIndex - 1;
    pointIndex += 1
  ) {
    const leftPoint = points[pointIndex];
    const rightPoint = points[pointIndex + 1];
    if (leftPoint && rightPoint && rightPoint.t - leftPoint.t > gapTolerance) {
      const coveringRange = coverageRanges.find(
        (range) => range.from <= leftPoint.t && range.to >= rightPoint.t,
      );
      if (!coveringRange) {
        const leftCoverageRange = coverageRanges.find(
          (range) => range.from <= leftPoint.t && range.to >= leftPoint.t,
        );
        const rightCoverageRange = coverageRanges.find(
          (range) => range.from <= rightPoint.t && range.to >= rightPoint.t,
        );
        const from = leftCoverageRange?.to ?? leftPoint.t;
        const to = rightCoverageRange?.from ?? rightPoint.t;
        if (to - from > gapTolerance) {
          return {
            from,
            loadFrom: visibleCenterIndex <= pointIndex ? 'left' : 'right',
            to,
          } as const;
        }
      }
    }
  }

  return null;
}

function getVisiblePointAnchorTimestamp({
  points,
  range,
}: {
  points: IMarketTokenKLineDataPoint[];
  range: IScopedVisiblePointRange;
}) {
  if (!points.length || range.startIndex >= range.endIndex) {
    return undefined;
  }
  const startIndex = Math.min(
    Math.max(Math.floor(range.startIndex), 0),
    points.length - 1,
  );
  const endIndex = Math.min(
    Math.max(Math.ceil(range.endIndex) - 1, startIndex),
    points.length - 1,
  );
  // Showing the anchor again puts it at the middle of the plot, so only the
  // point that is there keeps the view in place.
  const anchorIndex =
    range.centerIndex === undefined
      ? Math.floor((startIndex + endIndex) / 2)
      : Math.min(Math.max(Math.floor(range.centerIndex), startIndex), endIndex);
  return points[anchorIndex]?.t;
}

function countInsertedGapCandles(
  points: IMarketTokenKLineDataPoint[],
  gapPoints: IMarketTokenKLineDataPoint[],
  realtimeBuffer: Map<number, IMarketTokenKLineDataPoint>,
  afterTimestamp: number,
) {
  const inserted = new Set<number>();
  for (const { t } of gapPoints) {
    // A tick may already be queued in the same React batch as the gap response.
    if (t > afterTimestamp && !realtimeBuffer.has(t)) {
      const match = getTradingViewNativeViewportPointRange({
        points,
        target: { kind: 'timestamp', timestamp: t },
      });
      if (!match || points[match.firstIndex].t !== t) inserted.add(t);
    }
  }
  return inserted.size;
}

function getViewportTargetTimeRange(target: ITradingViewNativeViewportTarget) {
  if (target.kind === 'timestamp') {
    return Number.isFinite(target.timestamp)
      ? { from: target.timestamp, to: target.timestamp }
      : null;
  }
  if (!Number.isFinite(target.from) || !Number.isFinite(target.to)) {
    return null;
  }
  return {
    from: Math.min(target.from, target.to),
    to: Math.max(target.from, target.to),
  };
}

function getReachableViewportTarget({
  points,
  target,
}: {
  points: IMarketTokenKLineDataPoint[];
  target: ITradingViewNativeViewportTarget;
}): ITradingViewNativeViewportTarget {
  const targetTimeRange = getViewportTargetTimeRange(target);
  const earliestTimestamp = points[0]?.t;
  const latestTimestamp = points[points.length - 1]?.t;
  if (
    !targetTimeRange ||
    earliestTimestamp === undefined ||
    latestTimestamp === undefined
  ) {
    return target;
  }

  if (targetTimeRange.to < earliestTimestamp) {
    return {
      kind: 'timestamp',
      timestamp: earliestTimestamp,
    };
  }
  if (targetTimeRange.from > latestTimestamp) {
    return {
      kind: 'timestamp',
      timestamp: latestTimestamp,
    };
  }
  if (target.kind === 'timeRange') {
    return {
      kind: 'timeRange',
      from: Math.max(targetTimeRange.from, earliestTimestamp),
      to: Math.min(targetTimeRange.to, latestTimestamp),
    };
  }

  return {
    kind: 'timestamp',
    timestamp: Math.min(
      Math.max(target.timestamp, earliestTimestamp),
      latestTimestamp,
    ),
  };
}

function hasViewportTargetHistory({
  intervalSeconds,
  points,
  target,
}: {
  intervalSeconds: number;
  points: IMarketTokenKLineDataPoint[];
  target: ITradingViewNativeViewportTarget;
}) {
  const targetTimeRange = getViewportTargetTimeRange(target);
  if (!targetTimeRange || !points.length) {
    return false;
  }

  const getClosestTimestampDistance = (timestamp: number) => {
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const point of points) {
      const distance = Math.abs(point.t - timestamp);
      closestDistance = Math.min(closestDistance, distance);
      if (point.t > timestamp) {
        break;
      }
    }
    return closestDistance;
  };
  const tolerance = Math.max(intervalSeconds * 2, 1);
  return (
    getClosestTimestampDistance(targetTimeRange.from) <= tolerance &&
    getClosestTimestampDistance(targetTimeRange.to) <= tolerance
  );
}

function getViewportTargetForwardCandleCount(candleCount: number) {
  return Math.min(
    VIEWPORT_TARGET_FORWARD_CANDLE_COUNT,
    Math.ceil(Math.max(Math.floor(candleCount), 2) / 2),
  );
}

function getViewportHistoryRequestTimeRange({
  candleCount,
  intervalSeconds,
  target,
}: {
  candleCount: number;
  intervalSeconds: number;
  target: ITradingViewNativeViewportTarget;
}) {
  const targetTimeRange = getViewportTargetTimeRange(target);
  if (!targetTimeRange) {
    return null;
  }

  if (target.kind === 'timestamp') {
    const requestCandleCount = Math.max(Math.floor(candleCount), 2);
    const candlesAfter =
      getViewportTargetForwardCandleCount(requestCandleCount);
    const timeTo = Math.ceil(target.timestamp) + candlesAfter * intervalSeconds;
    const timeFrom = getHistoryTimeFrom({
      candleCount: requestCandleCount,
      intervalSeconds,
      timeTo,
    });
    return {
      timeFrom,
      timeTo: Math.max(timeTo, timeFrom + intervalSeconds),
    };
  }

  const timeFrom = Math.max(
    Math.floor(targetTimeRange.from) - intervalSeconds,
    0,
  );
  return {
    timeFrom,
    timeTo: Math.max(
      Math.ceil(targetTimeRange.to) + intervalSeconds,
      timeFrom + intervalSeconds,
    ),
  };
}

function getDataState({
  hasPoints,
  historyState,
  isVisible,
  providerIsReady,
  realtimeState,
  supportsRealtime,
}: {
  hasPoints: boolean;
  historyState: IHistoryState;
  isVisible: boolean;
  providerIsReady: boolean;
  realtimeState: IRealtimeState;
  supportsRealtime: boolean;
}): ITradingViewNativeDataState {
  const lastUpdatedAt = getLatestTimestamp(
    historyState.lastUpdatedAt,
    realtimeState.lastUpdatedAt,
  );
  const error = realtimeState.error ?? historyState.error;

  if (!providerIsReady) {
    return { status: 'idle' };
  }
  if (!hasPoints && historyState.status === 'loading') {
    return { status: 'loading', lastUpdatedAt };
  }
  if (!hasPoints && historyState.status === 'empty') {
    return { status: 'empty', lastUpdatedAt };
  }
  if (historyState.status === 'error' || realtimeState.status === 'error') {
    return {
      status: hasPoints ? 'stale' : 'error',
      error,
      lastUpdatedAt,
    };
  }
  if (
    realtimeState.status === 'connecting' ||
    realtimeState.status === 'reconnecting'
  ) {
    return { status: 'reconnecting', lastUpdatedAt };
  }
  if (!hasPoints) {
    return { status: 'idle', lastUpdatedAt };
  }
  if (!supportsRealtime || !isVisible) {
    return { status: 'stale', lastUpdatedAt };
  }
  return {
    status: realtimeState.status === 'live' ? 'live' : 'reconnecting',
    lastUpdatedAt,
  };
}

export function useTradingViewNativeKLine({
  active = true,
  hostDocument,
  isCovered = false,
  onRealtimePoint,
  panelId,
  source,
  storageNamespace,
}: {
  active?: boolean;
  /** The document that shows the chart, when it is not the app's own. */
  hostDocument?: Document;
  /** The chart is out of sight inside the app, which holds its timed refresh. */
  isCovered?: boolean;
  onRealtimePoint?: (point: IMarketTokenKLineDataPoint) => void;
  /** Split-view panel whose interval is remembered separately. */
  panelId?: string;
  source: ITradingViewNativeSource;
  storageNamespace?: ITradingViewNativeStorageNamespace;
}) {
  const sourceKind = source.kind;
  const supportedIntervals =
    sourceKind === 'stock'
      ? TRADING_VIEW_NATIVE_STOCK_KLINE_INTERVALS
      : TRADING_VIEW_NATIVE_KLINE_INTERVALS;
  const assetId = source.kind === 'asset' ? source.assetId : '';
  const stockId = source.kind === 'stock' ? source.stockId : '';
  const hyperliquidCoin = source.kind === 'hyperliquid' ? source.coin : '';
  const hyperliquidEnvironment =
    source.kind === 'hyperliquid' ? source.environment : 'mainnet';
  const marketFallbackCoinGeckoId =
    source.kind === 'market' ? source.fallbackCoinGeckoId : undefined;
  const marketIsNative =
    source.kind === 'market' ? Boolean(source.isNative) : false;
  const marketNetworkId = source.kind === 'market' ? source.networkId : '';
  const marketTokenAddress =
    source.kind === 'market' ? source.tokenAddress : '';
  const marketSymbol = source.kind === 'market' ? source.symbol : '';
  const marketHistorySymbol = marketTokenAddress.trim() ? '' : marketSymbol;
  const marketRealtime =
    source.kind === 'market' ? source.realtime : 'disabled';
  const rawHistoryProvider = useMemo(() => {
    if (sourceKind === 'asset') {
      return createTradingViewNativeDataProvider({
        kind: 'asset',
        assetId,
      });
    }
    if (sourceKind === 'hyperliquid') {
      return createTradingViewNativeDataProvider({
        kind: 'hyperliquid',
        coin: hyperliquidCoin,
        environment: hyperliquidEnvironment,
      });
    }
    if (sourceKind === 'stock') {
      return createTradingViewNativeDataProvider({
        kind: 'stock',
        stockId,
      });
    }
    return createTradingViewNativeDataProvider({
      kind: 'market',
      fallbackCoinGeckoId: marketFallbackCoinGeckoId,
      isNative: marketIsNative,
      networkId: marketNetworkId,
      tokenAddress: marketTokenAddress,
      symbol: marketHistorySymbol,
      realtime: 'disabled',
    });
  }, [
    assetId,
    hyperliquidCoin,
    hyperliquidEnvironment,
    marketFallbackCoinGeckoId,
    marketIsNative,
    marketHistorySymbol,
    marketNetworkId,
    marketTokenAddress,
    sourceKind,
    stockId,
  ]);
  const seriesKey = rawHistoryProvider.key;
  // Order each actual history dispatch, including retries, against received ticks.
  const candleSequence = useRef(0);
  const hyperliquidRevisions = useMemo<ICandleRevisions | undefined>(
    () => (sourceKind === 'hyperliquid' ? new WeakMap() : undefined),
    [sourceKind],
  );
  const [historyPointTypeScopeState, setHistoryPointTypeScopeState] = useState<{
    historyProvider: ITradingViewNativeDataProvider;
    scopes: ReadonlyMap<string, IHistoryPointTypeClassification>;
  }>(() => ({ historyProvider: rawHistoryProvider, scopes: new Map() }));
  const visibleHistoryPointTypeScopes =
    historyPointTypeScopeState.historyProvider === rawHistoryProvider
      ? historyPointTypeScopeState.scopes
      : undefined;
  const historyProvider = useMemo<
    ITradingViewNativeDataProvider & { resetRateLimitRetries: () => void }
  >(() => {
    let selectedHistoryDataSource: IHistoryDataSource | undefined;
    const historyPointTypeScopes = new Map<
      string,
      IHistoryPointTypeClassification
    >();
    // One count for this chart and token, e.g. one split-view panel: its
    // requests and its realtime history share the rate-limit retries.
    const rateLimitRetries: ITradingViewNativeRateLimitRetries = { used: 0 };
    return {
      ...rawHistoryProvider,
      resetRateLimitRetries: () => {
        rateLimitRetries.used = 0;
      },
      subscribeRealtime: (request) =>
        rawHistoryProvider.subscribeRealtime({ ...request, rateLimitRetries }),
      fetchHistory: async (request) => {
        historyDebugRequestSequence += 1;
        const debugRequestId = historyDebugRequestSequence;
        const startedAt = Date.now();
        emitTradingViewNativeDebugEvent({
          details: {
            interval: request.interval.value,
            providerKey: seriesKey,
            requestId: debugRequestId,
            timeFrom: request.timeFrom,
            timeTo: request.timeTo,
          },
          name: 'history.request',
        });
        try {
          let readRevision = 0;
          const startRead = () => {
            candleSequence.current += 1;
            readRevision = candleSequence.current;
          };
          startRead();
          // One event per retry pace, not per retry: a rate limit can last.
          let reportedRetryDelayMs: number | undefined;
          const data = await rawHistoryProvider.fetchHistory({
            ...request,
            onRateLimitRetry: startRead,
            onRateLimitWait: (retryDelayMs) => {
              if (retryDelayMs === reportedRetryDelayMs) {
                return;
              }
              reportedRetryDelayMs = retryDelayMs;
              emitTradingViewNativeDebugEvent({
                details: {
                  durationMs: Date.now() - startedAt,
                  interval: request.interval.value,
                  providerKey: seriesKey,
                  requestId: debugRequestId,
                  retryDelayMs,
                },
                level: 'warning',
                name: 'history.request.rate-limited',
              });
            },
            rateLimitRetries,
          });
          const responseDataSource: IHistoryDataSource =
            data?.historySource === 'fallback' ? 'fallback' : 'primary';
          const responseDetails = {
            durationMs: Date.now() - startedAt,
            historySource: responseDataSource,
            interval: request.interval.value,
            pointType: data?.pointType,
            points: data?.points.length ?? 0,
            providerKey: seriesKey,
            requestId: debugRequestId,
          };

          if (request.signal.aborted) {
            emitTradingViewNativeDebugEvent({
              details: responseDetails,
              level: 'warning',
              name: 'history.response.aborted',
            });
            return data;
          }

          if (
            data &&
            selectedHistoryDataSource &&
            selectedHistoryDataSource !== responseDataSource
          ) {
            emitTradingViewNativeDebugEvent({
              details: {
                ...responseDetails,
                reason: 'source-mismatch',
                selectedHistorySource: selectedHistoryDataSource,
              },
              level: 'warning',
              name: 'history.response.dropped',
            });
            return {
              ...data,
              historySource:
                selectedHistoryDataSource === 'fallback'
                  ? 'fallback'
                  : undefined,
              points: [],
              total: 0,
            };
          }

          if (data && data.points.length > 0) {
            if (
              hyperliquidRevisions &&
              isFixedCandleInterval(request.interval.value)
            ) {
              recordCandleRead(hyperliquidRevisions, data.points, readRevision);
            }
            selectedHistoryDataSource ??= responseDataSource;
            const scopeKey = getHistoryPointTypeScopeKey(
              seriesKey,
              request.interval.value,
            );
            const currentClassification = historyPointTypeScopes.get(scopeKey);
            const nextClassification = resolveHistoryPointTypeClassification({
              currentClassification,
              historySource: data.historySource,
              pointType: data.pointType,
            });
            if (nextClassification !== currentClassification) {
              historyPointTypeScopes.set(scopeKey, nextClassification);
              setHistoryPointTypeScopeState({
                historyProvider: rawHistoryProvider,
                scopes: new Map(historyPointTypeScopes),
              });
            }
          }

          emitTradingViewNativeDebugEvent({
            details: responseDetails,
            level: responseDataSource === 'fallback' ? 'warning' : 'info',
            name: 'history.response',
          });
          if (responseDataSource === 'fallback') {
            emitTradingViewNativeDebugEvent({
              details: {
                interval: request.interval.value,
                points: data?.points.length ?? 0,
                providerKey: seriesKey,
                requestId: debugRequestId,
              },
              level: 'warning',
              name: 'history.fallback.used',
            });
          }
          return data;
        } catch (error) {
          const wasAborted = request.signal.aborted || isAbortError(error);
          emitTradingViewNativeDebugEvent({
            details: {
              aborted: wasAborted,
              durationMs: Date.now() - startedAt,
              error: getTradingViewNativeDebugErrorMessage(error),
              interval: request.interval.value,
              providerKey: seriesKey,
              requestId: debugRequestId,
            },
            level: wasAborted ? 'warning' : 'error',
            name: wasAborted
              ? 'history.request.aborted'
              : 'history.request.error',
          });
          throw error;
        }
      },
    };
  }, [hyperliquidRevisions, rawHistoryProvider, seriesKey]);
  const realtimeProvider = useMemo(() => {
    if (sourceKind === 'hyperliquid') {
      return historyProvider;
    }
    if (marketRealtime !== 'websocket') {
      return null;
    }

    return createTradingViewNativeDataProvider({
      kind: 'market',
      fallbackCoinGeckoId: marketFallbackCoinGeckoId,
      isNative: marketIsNative,
      networkId: marketNetworkId,
      tokenAddress: marketTokenAddress,
      symbol: marketSymbol,
      realtime: 'websocket',
    });
  }, [
    historyProvider,
    marketFallbackCoinGeckoId,
    marketIsNative,
    marketNetworkId,
    marketRealtime,
    marketSymbol,
    marketTokenAddress,
    sourceKind,
  ]);
  const providerIsReady = historyProvider.isReady;
  const historyRefreshInterval = historyProvider.historyRefreshInterval;
  const supportsRealtime = Boolean(
    realtimeProvider?.isReady && realtimeProvider.supportsRealtime,
  );
  const intervalStorageNamespace = getTradingViewNativeIntervalStorageNamespace(
    source,
    storageNamespace,
    panelId,
  );
  const currentSeriesKeyRef = useRef(seriesKey);
  const latestRequestIdRef = useRef(0);
  const viewportRequestIdRef = useRef(0);
  const initialHistoryAbortControllerRef = useRef<AbortController | null>(null);
  const viewportHistoryAbortControllerRef = useRef<AbortController | null>(
    null,
  );
  const viewportNavigationAnchorRef = useRef<IScopedViewportRequest | null>(
    null,
  );
  const onRealtimePointRef = useRef(onRealtimePoint);
  const skipNextRequestRef = useRef<{
    interval: ITradingViewNativeChartInterval;
    seriesKey: string;
    sparseRecovery?: {
      autoHandleError?: boolean;
      initialEarliestTimestamp: number;
      receivedHistoryPointCount: number;
      resolvedInterval: ITradingViewNativeKLineInterval;
    };
  } | null>(null);
  // Tracks an automatic initial-load interval fallback so we neither overwrite
  // the user's persisted interval preference nor carry the fallback to another token.
  const autoFallbackIntervalRef = useRef<{
    interval: ITradingViewNativeChartInterval;
    seriesKey: string;
  } | null>(null);
  // Tracks explicit user interval picks so empty manual intervals stay empty
  // instead of auto-falling back or rolling back to the previous interval.
  const manualIntervalSelectionRef = useRef<{
    interval: ITradingViewNativeChartInterval;
    seriesKey: string;
  } | null>(null);
  // Set when the next load only refreshes this chart: the user came back to
  // it, or the timer of a chart without a realtime feed ticked.
  const historyRefreshRef = useRef<{
    interval: ITradingViewNativeChartInterval;
    reason: 'return' | 'timer';
    seriesKey: string;
  } | null>(null);
  const chartDataRef = useRef<IChartData | null>(null);
  const realtimeSubscriptionRef =
    useRef<ITradingViewNativeRealtimeSubscription | null>(null);
  const lastRealtimeActivityAtRef = useRef(Date.now());
  const [chartData, setChartData] = useState<IChartData | null>(null);
  const restoredActiveInterval = useMemo(
    () => readTradingViewNativeActiveInterval(intervalStorageNamespace),
    [intervalStorageNamespace],
  );
  const [activeIntervalState, setActiveIntervalState] =
    useState<IActiveIntervalState>(() => ({
      interval: restoredActiveInterval,
      namespace: intervalStorageNamespace,
    }));
  const selectedInterval =
    activeIntervalState.namespace === intervalStorageNamespace
      ? activeIntervalState.interval
      : restoredActiveInterval;
  const activeInterval =
    supportedIntervals.find((interval) => interval.value === selectedInterval)
      ?.value ?? DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL;
  const candleRevisions = isFixedCandleInterval(activeInterval)
    ? hyperliquidRevisions
    : undefined;
  const fixedHyperliquidCandles = Boolean(candleRevisions);
  const historyPaginationRef = useRef<IHistoryPaginationState>({
    hasMore: true,
    hasMoreAfter: false,
    interval: activeInterval,
    isLoading: false,
    seriesKey,
  });
  const recentChartKey = `${seriesKey}:${activeInterval}`;
  // Recheck eviction and TTL on every render, including retries of the same series.
  const keptRecentChart = keepsRecentChart({ sourceKind, storageNamespace })
    ? recentCharts.get(recentChartKey)
    : undefined;
  const recentChart =
    keptRecentChart && Date.now() - keptRecentChart.updatedAt < RECENT_CHART_TTL
      ? keptRecentChart
      : null;
  const recentChartData = recentChart?.data ?? null;
  const loadedHistoryPointType = visibleHistoryPointTypeScopes?.get(
    getHistoryPointTypeScopeKey(seriesKey, activeInterval),
  );
  const providerCandleTimeMode =
    historyProvider.getCandleTimeMode?.() ?? 'calendar';
  useEffect(() => {
    if (
      !keepsRecentChart({ sourceKind, storageNamespace }) ||
      chartData?.seriesKey !== seriesKey ||
      chartData.interval !== activeInterval ||
      !chartData.points.length
    ) {
      return;
    }
    const pagination = historyPaginationRef.current;
    // Historical navigation windows must not become latest-candle placeholders.
    if (
      pagination.seriesKey !== seriesKey ||
      pagination.interval !== activeInterval ||
      pagination.hasMoreAfter
    ) {
      return;
    }
    recentChartPictureVersion -= 1;
    recentCharts.delete(recentChartKey);
    recentCharts.set(recentChartKey, {
      candleTimeMode: providerCandleTimeMode,
      data: {
        ...chartData,
        chartPictureVersion: recentChartPictureVersion,
        points:
          chartData.points.length > RECENT_CHART_POINT_LIMIT
            ? chartData.points.slice(-RECENT_CHART_POINT_LIMIT)
            : chartData.points,
      },
      historyPointType: loadedHistoryPointType,
      updatedAt: Date.now(),
    });
    while (recentCharts.size > RECENT_CHART_LIMIT) {
      const oldestKey = recentCharts.keys().next().value;
      if (oldestKey === undefined) break;
      recentCharts.delete(oldestKey);
    }
  }, [
    activeInterval,
    chartData,
    loadedHistoryPointType,
    providerCandleTimeMode,
    recentChartKey,
    seriesKey,
    sourceKind,
    storageNamespace,
  ]);
  const setActiveInterval = useCallback(
    (
      nextInterval:
        | ITradingViewNativeChartInterval
        | ((
            currentInterval: ITradingViewNativeChartInterval,
          ) => ITradingViewNativeChartInterval),
    ) => {
      setActiveIntervalState((currentState) => {
        const currentInterval =
          currentState.namespace === intervalStorageNamespace
            ? currentState.interval
            : restoredActiveInterval;
        return {
          interval:
            typeof nextInterval === 'function'
              ? nextInterval(currentInterval)
              : nextInterval,
          namespace: intervalStorageNamespace,
        };
      });
    },
    [intervalStorageNamespace, restoredActiveInterval],
  );
  const [historyState, setHistoryState] = useState<IHistoryState>({
    interval: activeInterval,
    seriesKey,
    status: 'idle',
  });
  const [realtimeState, setRealtimeState] = useState<IRealtimeState>({
    interval: activeInterval,
    seriesKey,
    status: 'idle',
  });
  const [scopedViewportRequest, setScopedViewportRequest] =
    useState<IScopedViewportRequest | null>(null);
  const [
    historyBoundaryAvailableTimeRange,
    setHistoryBoundaryAvailableTimeRange,
  ] = useState<IHistoryBoundaryAvailableTimeRange | null>(null);
  const [isAppVisible, setIsAppVisible] = useState(() =>
    getChartVisibilityState(hostDocument),
  );
  const isVisible = active && isAppVisible;
  const isVisibleRef = useRef(isVisible);
  const isAppVisibleRef = useRef(isAppVisible);
  const isFocusedRef = useRef(true);
  // A chart without a realtime feed refreshes once per return to the window,
  // whether the window is shown first or focused first.
  const refreshedOnShowRef = useRef(false);
  // A timed refresh came due while the chart was covered.
  const heldPollRef = useRef(false);
  const supportsRealtimeRef = useRef(supportsRealtime);
  const [historyRefreshRevision, setHistoryRefreshRevision] = useState(0);
  const [realtimeRetryRevision, setRealtimeRetryRevision] = useState(0);
  const [subscriberId] = useState(() => {
    realtimeSubscriberSequence += 1;
    return `trading-view-native-${realtimeSubscriberSequence}`;
  });
  const realtimePointBufferRef = useRef(
    new Map<number, IMarketTokenKLineDataPoint>(),
  );
  const realtimeScopeRef = useRef({ interval: activeInterval, seriesKey });
  const refreshHistory = useCallback((reason: 'return' | 'timer') => {
    heldPollRef.current = false;
    historyRefreshRef.current = { ...realtimeScopeRef.current, reason };
    setHistoryRefreshRevision((current) => current + 1);
  }, []);
  const historyCoverageRef = useRef<IHistoryCoverageState>({
    gapToleranceIntervals: fixedHyperliquidCandles ? 1 : 2,
    interval: activeInterval,
    ranges: [],
    seriesKey,
  });
  const visiblePointRangeRef = useRef<IScopedVisiblePointRange | null>(null);
  chartDataRef.current = chartData;

  useLayoutEffect(() => {
    // Suspended renders must not change the active subscription's identity or callback.
    currentSeriesKeyRef.current = seriesKey;
    onRealtimePointRef.current = onRealtimePoint;
  }, [onRealtimePoint, seriesKey]);

  useLayoutEffect(() => {
    supportsRealtimeRef.current = supportsRealtime;
  }, [supportsRealtime]);

  useEffect(() => {
    emitTradingViewNativeDebugEvent({
      details: {
        historyReady: providerIsReady,
        providerKey: seriesKey,
        sourceKind,
        supportsRealtime,
      },
      level: providerIsReady ? 'info' : 'warning',
      name: 'provider.configured',
    });
  }, [providerIsReady, seriesKey, sourceKind, supportsRealtime]);

  useEffect(() => {
    emitTradingViewNativeDebugEvent({
      details: {
        interval: activeInterval,
        namespace: intervalStorageNamespace,
        providerKey: seriesKey,
      },
      name: 'interval.active',
    });
  }, [activeInterval, intervalStorageNamespace, seriesKey]);

  useEffect(() => {
    const previousAutoFallback = autoFallbackIntervalRef.current;
    if (previousAutoFallback && previousAutoFallback.seriesKey !== seriesKey) {
      autoFallbackIntervalRef.current = null;
      setActiveIntervalState({
        interval: readTradingViewNativeActiveInterval(intervalStorageNamespace),
        namespace: intervalStorageNamespace,
      });
      return;
    }
    setActiveIntervalState((currentState) =>
      currentState.namespace === intervalStorageNamespace
        ? currentState
        : {
            interval: restoredActiveInterval,
            namespace: intervalStorageNamespace,
          },
    );
  }, [intervalStorageNamespace, restoredActiveInterval, seriesKey]);

  useEffect(() => {
    const currentVisibility = getChartVisibilityState(hostDocument);
    emitTradingViewNativeDebugEvent({
      details: { visible: currentVisibility },
      name: 'visibility.initial',
    });
    isAppVisibleRef.current = currentVisibility;
    setIsAppVisible(currentVisibility);
    isFocusedRef.current = getCurrentVisibilityState();
    // Showing the window again refreshes through the isVisible effect below,
    // which also covers a chart without a realtime feed.
    const removeVisibilityListener = onChartVisibilityStateChange(
      hostDocument,
      (nextVisibility) => {
        const wasVisible = isAppVisibleRef.current;
        emitTradingViewNativeDebugEvent({
          details: { from: wasVisible, to: nextVisibility },
          name: 'visibility.changed',
        });
        isAppVisibleRef.current = nextVisibility;
        setIsAppVisible(nextVisibility);
      },
    );
    // The app window's focus says nothing of another window that shows the
    // chart, e.g. a floating one: only its visibility counts there.
    if (hostDocument) return removeVisibilityListener;
    // Nothing updates a chart without a realtime feed, so it also refreshes
    // when the user comes back to a desktop window that stayed on screen.
    const removeFocusListener = onVisibilityStateChange((nextFocus) => {
      const wasFocused = isFocusedRef.current;
      isFocusedRef.current = nextFocus;
      if (!nextFocus) {
        refreshedOnShowRef.current = false;
      } else if (
        !wasFocused &&
        isVisibleRef.current &&
        !supportsRealtimeRef.current
      ) {
        // Showing the window already refreshed this chart; do not fetch twice.
        if (refreshedOnShowRef.current) {
          refreshedOnShowRef.current = false;
        } else {
          refreshHistory('return');
        }
      }
    }, CHART_FOCUS_OPTIONS);
    return () => {
      removeVisibilityListener();
      removeFocusListener();
    };
  }, [hostDocument, refreshHistory]);

  useEffect(() => {
    if (!isVisibleRef.current && isVisible) {
      // Pre-blur ticks must not override the completed candles in fresh history.
      realtimePointBufferRef.current.clear();
      refreshedOnShowRef.current = true;
      refreshHistory('return');
    }
    isVisibleRef.current = isVisible;
  }, [isVisible, refreshHistory]);

  useEffect(() => {
    realtimeScopeRef.current = { interval: activeInterval, seriesKey };
    realtimePointBufferRef.current.clear();
    lastRealtimeActivityAtRef.current = Date.now();
  }, [activeInterval, seriesKey]);

  useEffect(() => {
    viewportHistoryAbortControllerRef.current?.abort();
    viewportHistoryAbortControllerRef.current = null;
    viewportNavigationAnchorRef.current = null;
    setScopedViewportRequest(null);
    const existingPagination = historyPaginationRef.current;
    const isPreservedAutoFallbackScope =
      autoFallbackIntervalRef.current?.seriesKey === seriesKey &&
      autoFallbackIntervalRef.current.interval === activeInterval &&
      existingPagination.seriesKey === seriesKey &&
      existingPagination.interval === activeInterval &&
      existingPagination.earliestTimestamp !== undefined;
    if (!isPreservedAutoFallbackScope) {
      existingPagination.abortController?.abort();
      historyCoverageRef.current = {
        gapToleranceIntervals: fixedHyperliquidCandles ? 1 : 2,
        interval: activeInterval,
        ranges: [],
        seriesKey,
      };
      visiblePointRangeRef.current = null;
      const currentChartData = chartDataRef.current;
      historyPaginationRef.current = {
        earliestTimestamp:
          currentChartData?.seriesKey === seriesKey &&
          currentChartData.interval === activeInterval
            ? currentChartData.points[0]?.t
            : undefined,
        hasMore: true,
        hasMoreAfter: false,
        interval: activeInterval,
        isLoading: false,
        newerCursorTimestamp:
          currentChartData?.seriesKey === seriesKey &&
          currentChartData.interval === activeInterval
            ? currentChartData.points[currentChartData.points.length - 1]?.t
            : undefined,
        seriesKey,
      };
    }

    return () => {
      const pagination = historyPaginationRef.current;
      if (
        pagination.seriesKey === seriesKey &&
        pagination.interval === activeInterval
      ) {
        pagination.abortController?.abort();
      }
      viewportHistoryAbortControllerRef.current?.abort();
    };
  }, [activeInterval, fixedHyperliquidCandles, seriesKey]);

  const currentSeriesChartData =
    chartData?.seriesKey === seriesKey ? chartData : null;
  const hasCurrentHistoryError =
    historyState.seriesKey === seriesKey &&
    historyState.interval === activeInterval &&
    historyState.status === 'error';
  const hasCurrentHistoryEmpty =
    historyState.seriesKey === seriesKey &&
    historyState.interval === activeInterval &&
    historyState.status === 'empty';
  let visibleChartData: IChartData | null;
  if (hasCurrentHistoryEmpty) {
    visibleChartData = null;
  } else if (currentSeriesChartData?.interval === activeInterval) {
    visibleChartData = currentSeriesChartData;
  } else {
    visibleChartData =
      (hasCurrentHistoryError ? null : recentChartData) ??
      currentSeriesChartData;
  }
  const isShowingRecentChartData = Boolean(
    recentChartData && visibleChartData === recentChartData,
  );
  const isSwitchingInterval = Boolean(
    visibleChartData && visibleChartData.interval !== activeInterval,
  );
  const displayedInterval =
    getTradingViewNativeKLineInterval(
      visibleChartData?.interval ?? activeInterval,
    ) ?? TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
  const loadDrawingHistory = useMemo(
    () =>
      createDrawingHistoryLoader(
        rawHistoryProvider,
        supportedIntervals,
        displayedInterval.seconds,
      ),
    [rawHistoryProvider, supportedIntervals, displayedInterval.seconds],
  );
  const intervalConfig = useMemo(
    () => ({
      intervals: supportedIntervals,
      activeInterval,
    }),
    [activeInterval, supportedIntervals],
  );

  useEffect(() => {
    if (
      activeIntervalState.namespace !== intervalStorageNamespace ||
      visibleChartData?.seriesKey !== seriesKey ||
      visibleChartData.interval !== activeInterval
    ) {
      return;
    }
    if (
      isShowingRecentChartData ||
      visibleChartData.autoFallbackRestoreInterval ||
      (autoFallbackIntervalRef.current?.seriesKey === seriesKey &&
        autoFallbackIntervalRef.current.interval === activeInterval)
    ) {
      return;
    }
    const storedInterval = readStoredTradingViewActiveInterval(
      intervalStorageNamespace,
    );
    if (storedInterval && !getTradingViewNativeKLineInterval(storedInterval)) {
      // A display fallback must not replace a TradingView-only preference.
      // Explicit interval selections still persist in handleIntervalChange.
      return;
    }
    void saveTradingViewNativeActiveInterval({
      interval: activeInterval,
      namespace: intervalStorageNamespace,
    });
  }, [
    activeInterval,
    activeIntervalState.namespace,
    intervalStorageNamespace,
    isShowingRecentChartData,
    seriesKey,
    visibleChartData?.autoFallbackRestoreInterval,
    visibleChartData?.interval,
    visibleChartData?.seriesKey,
  ]);

  const handleIntervalChange = useCallback(
    (
      interval: string,
      options?: {
        skipNextHistoryRequest?: boolean;
      },
    ) => {
      const nextInterval = supportedIntervals.find(
        (option) => option.value === interval,
      );
      if (nextInterval) {
        viewportHistoryAbortControllerRef.current?.abort();
        viewportHistoryAbortControllerRef.current = null;
        setScopedViewportRequest(null);
        autoFallbackIntervalRef.current = null;
        setChartData((currentData) =>
          currentData?.seriesKey === seriesKey &&
          currentData.interval === nextInterval.value &&
          currentData.autoFallbackRestoreInterval
            ? { ...currentData, autoFallbackRestoreInterval: undefined }
            : currentData,
        );
        manualIntervalSelectionRef.current = {
          interval: nextInterval.value,
          seriesKey,
        };
        if (options?.skipNextHistoryRequest) {
          skipNextRequestRef.current = {
            interval: nextInterval.value,
            seriesKey,
          };
        }
        setActiveInterval(nextInterval.value);
        void saveTradingViewNativeActiveInterval({
          interval: nextInterval.value,
          namespace: intervalStorageNamespace,
        });
      }
    },
    [
      intervalStorageNamespace,
      seriesKey,
      setActiveInterval,
      supportedIntervals,
    ],
  );

  const handleRetry = useCallback(() => {
    emitTradingViewNativeDebugEvent({ name: 'data.retry.requested' });
    setHistoryRefreshRevision((current) => current + 1);
    setRealtimeRetryRevision((current) => current + 1);
  }, []);

  const handleViewportRequestApplied = useCallback((requestId: number) => {
    // Released now, not when the state settles: the chart reports the view the
    // request left it on in the same commit, and that report is the only one
    // when nothing moves afterwards. Dropped as one from before the request,
    // it would leave the gaps in that view unfilled.
    if (viewportNavigationAnchorRef.current?.requestId === requestId) {
      viewportNavigationAnchorRef.current = null;
    }
    setScopedViewportRequest((currentRequest) =>
      currentRequest?.requestId === requestId ? null : currentRequest,
    );
  }, []);

  const getVisibleTimeRange = useCallback(
    ({
      requireCandleInView = false,
    }: {
      /**
       * A plot cropped on the left can be panned until its newest candle is
       * outside it. The range is then empty and clamps to that candle, which
       * serves a span or an anchor. Set this to get no range instead.
       */
      requireCandleInView?: boolean;
    } = {}) => {
      const currentChartData = chartDataRef.current;
      const visibleRange = visiblePointRangeRef.current;
      if (
        !visibleRange ||
        currentChartData?.seriesKey !== seriesKey ||
        currentChartData.interval !== activeInterval ||
        !currentChartData.points.length ||
        (requireCandleInView &&
          visibleRange.endIndex <= visibleRange.startIndex)
      ) {
        return undefined;
      }

      const firstIndex = Math.min(
        Math.max(Math.floor(visibleRange.startIndex), 0),
        currentChartData.points.length - 1,
      );
      const lastIndex = Math.min(
        Math.max(Math.ceil(visibleRange.endIndex) - 1, firstIndex),
        currentChartData.points.length - 1,
      );
      const from = currentChartData.points[firstIndex]?.t;
      const lastTimestamp = currentChartData.points[lastIndex]?.t;
      const interval = getTradingViewNativeKLineInterval(activeInterval);
      if (
        from === undefined ||
        lastTimestamp === undefined ||
        !interval ||
        lastTimestamp < from
      ) {
        return undefined;
      }

      return {
        from,
        to: lastTimestamp + interval.seconds,
      };
    },
    [activeInterval, seriesKey],
  );

  const handleHistoryBoundaryPrefetch = useCallback(() => {
    if (!providerIsReady) {
      return;
    }
    const publishBoundaryTimestamp = (earliestTimestamp: number) => {
      setHistoryBoundaryAvailableTimeRange({
        from: earliestTimestamp,
        seriesKey,
      });
      const pagination = historyPaginationRef.current;
      if (
        pagination.seriesKey === seriesKey &&
        pagination.earliestTimestamp !== undefined
      ) {
        pagination.hasMore = pagination.earliestTimestamp > earliestTimestamp;
      }
    };
    const cacheKey = getHistoryBoundaryPrefetchCacheKey(seriesKey);
    const cachedEarliestTimestamp = getCachedHistoryBoundaryTimestamp(cacheKey);
    if (cachedEarliestTimestamp !== undefined) {
      publishBoundaryTimestamp(cachedEarliestTimestamp);
      return;
    }
    void prefetchHistoryBoundaryPage({
      historyProvider,
      seriesKey,
    }).then((page) => {
      if (!page || currentSeriesKeyRef.current !== seriesKey) {
        return;
      }
      if (page.hasMoreBefore || page.earliestTimestamp === undefined) {
        setHistoryBoundaryAvailableTimeRange((currentRange) =>
          currentRange?.seriesKey === seriesKey ? null : currentRange,
        );
        return;
      }
      publishBoundaryTimestamp(page.earliestTimestamp);
    });
  }, [historyProvider, providerIsReady, seriesKey]);

  const handleViewportTargetChange = useCallback(
    async (target: ITradingViewNativeViewportTarget) => {
      const interval =
        getTradingViewNativeKLineInterval(activeInterval) ??
        TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
      const requestTimeRange = getViewportHistoryRequestTimeRange({
        candleCount: historyProvider.getHistoryRequestCandleCount(interval),
        intervalSeconds: interval.seconds,
        target,
      });
      const targetTimeRange = getViewportTargetTimeRange(target);
      if (!requestTimeRange || !targetTimeRange) {
        return;
      }

      viewportRequestIdRef.current += 1;
      const requestId = viewportRequestIdRef.current;
      const nextViewportRequest: IScopedViewportRequest = {
        interval: activeInterval,
        requestId,
        seriesKey,
        target,
      };
      const exposeViewportRequest = (
        nextTarget: ITradingViewNativeViewportTarget,
      ) => {
        const request = {
          ...nextViewportRequest,
          target: nextTarget,
        };
        viewportNavigationAnchorRef.current = request;
        setScopedViewportRequest(request);
      };
      viewportHistoryAbortControllerRef.current?.abort();
      viewportHistoryAbortControllerRef.current = null;
      viewportNavigationAnchorRef.current = nextViewportRequest;
      setScopedViewportRequest(null);

      const currentChartData = chartDataRef.current;
      if (
        currentChartData?.seriesKey === seriesKey &&
        currentChartData.interval === activeInterval &&
        hasViewportTargetHistory({
          intervalSeconds: interval.seconds,
          points: currentChartData.points,
          target,
        })
      ) {
        exposeViewportRequest(target);
        return;
      }
      if (!providerIsReady) {
        exposeViewportRequest(
          getReachableViewportTarget({
            points:
              currentChartData?.seriesKey === seriesKey &&
              currentChartData.interval === activeInterval
                ? currentChartData.points
                : [],
            target,
          }),
        );
        return;
      }

      const initialHistoryAbortController =
        initialHistoryAbortControllerRef.current;
      if (initialHistoryAbortController) {
        initialHistoryAbortController.abort();
        initialHistoryAbortControllerRef.current = null;
        latestRequestIdRef.current += 1;
      }
      const pagination = historyPaginationRef.current;
      if (
        pagination.seriesKey === seriesKey &&
        pagination.interval === activeInterval
      ) {
        pagination.abortController?.abort();
        pagination.recheckVisibleGap = undefined;
        pagination.abortController = undefined;
        pagination.isLoading = false;
      }

      const abortController = new AbortController();
      viewportHistoryAbortControllerRef.current = abortController;
      const mergeNavigationPoints = (
        points: IMarketTokenKLineDataPoint[],
        incoming: IMarketTokenKLineDataPoint[],
      ) => mergeKLinePoints(points, incoming, candleRevisions);
      try {
        const existingPoints =
          currentChartData?.seriesKey === seriesKey &&
          currentChartData.interval === activeInterval
            ? currentChartData.points
            : [];
        const existingEarliestPoint = existingPoints[0];
        const existingSeriesLatestPoint =
          currentChartData?.seriesKey === seriesKey
            ? currentChartData.points[currentChartData.points.length - 1]
            : undefined;
        const currentTimestamp = Math.floor(Date.now() / 1000);
        const latestReachableTimestamp = Math.max(
          currentTimestamp,
          existingSeriesLatestPoint?.t ?? 0,
        );
        const shouldLoadLatestIntervalHistory =
          targetTimeRange.from > latestReachableTimestamp;
        const shouldMergeLatestIntervalState =
          targetTimeRange.to >= currentTimestamp;
        const canReuseExistingLatestState = !pagination.hasMoreAfter;
        let targetPoints: IMarketTokenKLineDataPoint[] = [];
        let nextRequestTimeRange = requestTimeRange;
        let hasMoreTargetHistory = false;
        let reachedHistoryBoundary = false;
        const latestIntervalHistoryTimeFrom = shouldMergeLatestIntervalState
          ? getHistoryTimeFrom({
              candleCount:
                historyProvider.getHistoryRequestCandleCount(interval),
              intervalSeconds: interval.seconds,
              timeTo: currentTimestamp,
            })
          : undefined;
        let realtimePointsIncludedInLatestHistory: IMarketTokenKLineDataPoint[] =
          [];

        if (shouldLoadLatestIntervalHistory) {
          const latestTimeTo = currentTimestamp;
          const latestTimeFrom =
            latestIntervalHistoryTimeFrom ??
            getHistoryTimeFrom({
              candleCount:
                historyProvider.getHistoryRequestCandleCount(interval),
              intervalSeconds: interval.seconds,
              timeTo: latestTimeTo,
            });
          const latestData = await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              interval,
              signal: abortController.signal,
              timeFrom: latestTimeFrom,
              timeTo: latestTimeTo,
            },
            unavailableMessage:
              'No latest candle history response is available for time navigation',
          });
          if (
            abortController.signal.aborted ||
            viewportHistoryAbortControllerRef.current !== abortController
          ) {
            return;
          }
          const latestHistoryPoints = normalizeKLinePointsInRange({
            from: latestTimeFrom,
            points: latestData.points,
            to: latestTimeTo,
          });
          const latestChartData = chartDataRef.current;
          const latestChartPoints =
            canReuseExistingLatestState &&
            latestChartData?.seriesKey === seriesKey &&
            latestChartData.interval === activeInterval
              ? normalizeKLinePointsInRange({
                  from: latestTimeFrom,
                  points: latestChartData.points,
                  to: latestTimeTo,
                })
              : [];
          const realtimeScope = realtimeScopeRef.current;
          realtimePointsIncludedInLatestHistory =
            realtimeScope.seriesKey === seriesKey &&
            realtimeScope.interval === activeInterval
              ? normalizeKLinePointsInRange({
                  from: latestTimeFrom,
                  points: [...realtimePointBufferRef.current.values()],
                  to: latestTimeTo,
                })
              : [];
          const latestPoints = mergeNavigationPoints(
            mergeNavigationPoints(latestHistoryPoints, latestChartPoints),
            realtimePointsIncludedInLatestHistory,
          );
          targetPoints = mergeNavigationPoints(targetPoints, latestPoints);
          hasMoreTargetHistory = historyProvider.hasMoreHistory({
            historySource: latestData.historySource,
            interval,
            receivedPointCount: latestHistoryPoints.length,
          });
          addHistoryCoverageRange({
            coverageState: historyCoverageRef.current,
            from: latestPoints[0]?.t,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            to: latestPoints[latestPoints.length - 1]?.t,
          });
        }

        let targetPageCount = 0;
        if (!shouldLoadLatestIntervalHistory) {
          targetPageCount =
            target.kind === 'timeRange' ? 1 : MAX_VIEWPORT_HISTORY_PAGE_COUNT;
        }
        for (let pageIndex = 0; pageIndex < targetPageCount; pageIndex += 1) {
          const data = await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              interval,
              signal: abortController.signal,
              ...nextRequestTimeRange,
            },
            unavailableMessage:
              'No candle history response is available for time navigation',
          });
          if (
            abortController.signal.aborted ||
            viewportHistoryAbortControllerRef.current !== abortController
          ) {
            return;
          }

          const normalizedPagePoints = normalizeKLinePoints(data.points);
          addHistoryCoverageRange({
            coverageState: historyCoverageRef.current,
            from: normalizedPagePoints[0]?.t,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            to: normalizedPagePoints[normalizedPagePoints.length - 1]?.t,
          });
          const previousEarliestTimestamp = targetPoints[0]?.t;
          const pagePoints =
            previousEarliestTimestamp === undefined
              ? normalizedPagePoints
              : normalizedPagePoints.filter(
                  (point) => point.t < previousEarliestTimestamp,
                );
          if (!pagePoints.length) {
            hasMoreTargetHistory = false;
            break;
          }

          targetPoints = mergeNavigationPoints(targetPoints, pagePoints);
          hasMoreTargetHistory = historyProvider.hasMoreHistory({
            historySource: data.historySource,
            interval,
            receivedPointCount: normalizedPagePoints.length,
          });
          const loadedPoints = mergeNavigationPoints(
            existingPoints,
            targetPoints,
          );
          if (
            hasViewportTargetHistory({
              intervalSeconds: interval.seconds,
              points: loadedPoints,
              target,
            })
          ) {
            break;
          }

          const earliestTimestamp = targetPoints[0]?.t;
          const targetTolerance = Math.max(interval.seconds * 2, 1);
          if (
            !hasMoreTargetHistory ||
            earliestTimestamp === undefined ||
            earliestTimestamp <= targetTimeRange.from - targetTolerance
          ) {
            break;
          }

          const timeTo = earliestTimestamp - 1;
          const timeFrom = getHistoryTimeFrom({
            candleCount: historyProvider.getHistoryRequestCandleCount(interval),
            intervalSeconds: interval.seconds,
            timeTo,
          });
          if (timeFrom >= timeTo) {
            hasMoreTargetHistory = false;
            break;
          }
          nextRequestTimeRange = { timeFrom, timeTo };
        }

        if (
          !shouldLoadLatestIntervalHistory &&
          target.kind === 'timeRange' &&
          !hasViewportTargetHistory({
            intervalSeconds: interval.seconds,
            points: mergeNavigationPoints(existingPoints, targetPoints),
            target,
          })
        ) {
          const rangeStartRequestTimeRange = getViewportHistoryRequestTimeRange(
            {
              candleCount:
                historyProvider.getHistoryRequestCandleCount(interval),
              intervalSeconds: interval.seconds,
              target: {
                kind: 'timestamp',
                timestamp: targetTimeRange.from,
              },
            },
          );
          if (rangeStartRequestTimeRange) {
            const rangeStartData = await fetchRequiredHistoryPage({
              historyProvider,
              request: {
                interval,
                signal: abortController.signal,
                ...rangeStartRequestTimeRange,
              },
              unavailableMessage:
                'No candle history response is available for the time range start',
            });
            if (
              abortController.signal.aborted ||
              viewportHistoryAbortControllerRef.current !== abortController
            ) {
              return;
            }
            const rangeStartPoints = normalizeKLinePoints(
              rangeStartData.points,
            );
            targetPoints = mergeNavigationPoints(
              targetPoints,
              rangeStartPoints,
            );
            addHistoryCoverageRange({
              coverageState: historyCoverageRef.current,
              from: rangeStartPoints[0]?.t,
              interval: activeInterval,
              intervalSeconds: interval.seconds,
              seriesKey,
              to: rangeStartPoints[rangeStartPoints.length - 1]?.t,
            });
          }
        }

        const shouldResolveHistoryBoundary =
          !shouldLoadLatestIntervalHistory &&
          (!existingPoints.length ||
            (existingEarliestPoint !== undefined &&
              targetTimeRange.to < existingEarliestPoint.t));
        if (!targetPoints.length && shouldResolveHistoryBoundary) {
          const prefetchedCoarsestPage = await (getHistoryBoundaryPrefetchPage(
            seriesKey,
          ) ??
            prefetchHistoryBoundaryPage({
              historyProvider,
              seriesKey,
            }));
          if (
            abortController.signal.aborted ||
            viewportHistoryAbortControllerRef.current !== abortController
          ) {
            return;
          }
          const prefetchedEarliestTimestamp =
            prefetchedCoarsestPage?.hasMoreBefore === false
              ? prefetchedCoarsestPage.earliestTimestamp
              : undefined;
          const knownPoint =
            existingEarliestPoint ??
            existingSeriesLatestPoint ??
            prefetchedCoarsestPage?.points[
              prefetchedCoarsestPage.points.length - 1
            ];
          const isBeforePrefetchedBoundary =
            prefetchedEarliestTimestamp !== undefined &&
            targetTimeRange.to < prefetchedEarliestTimestamp;
          let boundaryHistory: Awaited<
            ReturnType<typeof findFirstHistoryPageAtOrAfter>
          > = null;
          if (knownPoint && targetTimeRange.to < knownPoint.t) {
            if (isBeforePrefetchedBoundary) {
              boundaryHistory = {
                historySource: undefined,
                points: [],
                timestamp: prefetchedEarliestTimestamp,
              };
            } else {
              boundaryHistory = await findFirstHistoryPageAtOrAfter({
                historyProvider,
                interval,
                knownPoint,
                prefetchedCoarsestPage,
                signal: abortController.signal,
                timeFrom: targetTimeRange.to,
              });
            }
          }
          if (
            abortController.signal.aborted ||
            viewportHistoryAbortControllerRef.current !== abortController
          ) {
            return;
          }
          if (!boundaryHistory) {
            throw new OneKeyLocalError(
              'No candle history boundary is available for time navigation',
            );
          }

          const timeFrom = Math.max(
            boundaryHistory.timestamp - interval.seconds,
            0,
          );
          const targetForwardCandleCount = getViewportTargetForwardCandleCount(
            historyProvider.getHistoryRequestCandleCount(interval),
          );
          const timeTo =
            boundaryHistory.timestamp +
            targetForwardCandleCount * interval.seconds;
          const data = await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              interval,
              signal: abortController.signal,
              timeFrom,
              timeTo,
            },
            unavailableMessage:
              'No candle history response is available for boundary display',
          });
          if (
            abortController.signal.aborted ||
            viewportHistoryAbortControllerRef.current !== abortController
          ) {
            return;
          }

          const displayPoints = normalizeKLinePoints(data.points).filter(
            (point) =>
              point.t >= boundaryHistory.timestamp && point.t <= timeTo,
          );
          if (!displayPoints.length) {
            throw new OneKeyLocalError(
              'No candle history is available at the resolved boundary',
            );
          }
          targetPoints = displayPoints;
          hasMoreTargetHistory = false;
          reachedHistoryBoundary = isBeforePrefetchedBoundary;
          addHistoryCoverageRange({
            coverageState: historyCoverageRef.current,
            from: targetPoints[0]?.t,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            to: targetPoints[targetPoints.length - 1]?.t,
          });
        }

        if (target.kind === 'timestamp' && targetPoints.length) {
          const firstTargetTimestamp = targetPoints[0]?.t;
          const lastTargetTimestamp = targetPoints[targetPoints.length - 1]?.t;
          const latestKnownTimestamp =
            existingPoints[existingPoints.length - 1]?.t ??
            Math.floor(Date.now() / 1000);
          const targetForwardCandleCount = getViewportTargetForwardCandleCount(
            historyProvider.getHistoryRequestCandleCount(interval),
          );
          const forwardTimeTo =
            firstTargetTimestamp === undefined
              ? undefined
              : Math.min(
                  firstTargetTimestamp +
                    targetForwardCandleCount * interval.seconds,
                  latestKnownTimestamp,
                );
          if (
            lastTargetTimestamp !== undefined &&
            forwardTimeTo !== undefined &&
            lastTargetTimestamp < forwardTimeTo
          ) {
            const forwardTimeFrom = lastTargetTimestamp + 1;
            try {
              const forwardData = await historyProvider.fetchHistory({
                interval,
                signal: abortController.signal,
                timeFrom: forwardTimeFrom,
                timeTo: forwardTimeTo,
              });
              if (
                abortController.signal.aborted ||
                viewportHistoryAbortControllerRef.current !== abortController
              ) {
                return;
              }
              if (forwardData) {
                const forwardPoints = normalizeKLinePointsInRange({
                  from: forwardTimeFrom,
                  points: forwardData.points,
                  to: forwardTimeTo,
                });
                targetPoints = mergeNavigationPoints(
                  targetPoints,
                  forwardPoints,
                );
                addHistoryCoverageRange({
                  coverageState: historyCoverageRef.current,
                  from: forwardTimeFrom,
                  interval: activeInterval,
                  intervalSeconds: interval.seconds,
                  seriesKey,
                  to: forwardTimeTo,
                });
              }
            } catch (error) {
              if (
                abortController.signal.aborted ||
                isAbortError(error) ||
                viewportHistoryAbortControllerRef.current !== abortController
              ) {
                return;
              }
              logTradingViewNativeDataError(
                'Failed to extend native TradingView time navigation history',
                error,
              );
            }
          }
        }

        if (
          shouldMergeLatestIntervalState &&
          latestIntervalHistoryTimeFrom !== undefined
        ) {
          const latestMergeTimeTo = Math.floor(Date.now() / 1000);
          const latestChartData = chartDataRef.current;
          const latestChartPoints =
            canReuseExistingLatestState &&
            latestChartData?.seriesKey === seriesKey &&
            latestChartData.interval === activeInterval
              ? normalizeKLinePointsInRange({
                  from: latestIntervalHistoryTimeFrom,
                  points: latestChartData.points,
                  to: latestMergeTimeTo,
                })
              : [];
          const realtimeScope = realtimeScopeRef.current;
          const latestRealtimePoints =
            realtimeScope.seriesKey === seriesKey &&
            realtimeScope.interval === activeInterval
              ? normalizeKLinePointsInRange({
                  from: latestIntervalHistoryTimeFrom,
                  points: [...realtimePointBufferRef.current.values()],
                  to: latestMergeTimeTo,
                })
              : [];
          realtimePointsIncludedInLatestHistory = mergeNavigationPoints(
            realtimePointsIncludedInLatestHistory,
            latestRealtimePoints,
          );
          targetPoints = mergeNavigationPoints(
            mergeNavigationPoints(targetPoints, latestChartPoints),
            latestRealtimePoints,
          );
          addHistoryCoverageRange({
            coverageState: historyCoverageRef.current,
            from: targetPoints[0]?.t,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            to: targetPoints[targetPoints.length - 1]?.t,
          });
        }

        const existingLatestTimestamp =
          existingPoints[existingPoints.length - 1]?.t;
        const hasRecentExistingPoint =
          canReuseExistingLatestState &&
          existingLatestTimestamp !== undefined &&
          latestIntervalHistoryTimeFrom !== undefined &&
          existingLatestTimestamp >= latestIntervalHistoryTimeFrom;
        if (
          shouldMergeLatestIntervalState &&
          !targetPoints.length &&
          !hasRecentExistingPoint
        ) {
          throw new OneKeyLocalError(
            'No recent candle history is available for current time navigation',
          );
        }

        if (targetPoints.length) {
          const previousEarliestTimestamp =
            currentChartData?.seriesKey === seriesKey &&
            currentChartData.interval === activeInterval
              ? currentChartData.points[0]?.t
              : undefined;
          if (
            pagination.seriesKey === seriesKey &&
            pagination.interval === activeInterval &&
            (previousEarliestTimestamp === undefined ||
              targetPoints[0].t < previousEarliestTimestamp)
          ) {
            pagination.earliestTimestamp = targetPoints[0].t;
            if (reachedHistoryBoundary) {
              pagination.hasMore = false;
            } else if (
              target.kind === 'timestamp' ||
              shouldLoadLatestIntervalHistory
            ) {
              pagination.hasMore = hasMoreTargetHistory;
            }
          }
          if (
            pagination.seriesKey === seriesKey &&
            pagination.interval === activeInterval
          ) {
            const latestTargetTimestamp =
              targetPoints[targetPoints.length - 1]?.t;
            if (
              latestTargetTimestamp !== undefined &&
              (pagination.newerCursorTimestamp === undefined ||
                latestTargetTimestamp >= pagination.newerCursorTimestamp)
            ) {
              pagination.newerCursorTimestamp = latestTargetTimestamp;
              pagination.hasMoreAfter =
                !shouldMergeLatestIntervalState &&
                latestTargetTimestamp + interval.seconds <
                  Math.floor(Date.now() / 1000);
            }
          }
          setChartData((currentData) => {
            if (currentData && currentData.seriesKey !== seriesKey) {
              return currentData;
            }
            const isCurrentInterval = currentData?.interval === activeInterval;
            return {
              chartPictureVersion: isCurrentInterval
                ? currentData.chartPictureVersion + 1
                : 0,
              interval: activeInterval,
              autoFallbackRestoreInterval: isCurrentInterval
                ? currentData.autoFallbackRestoreInterval
                : undefined,
              seriesKey,
              points: isCurrentInterval
                ? mergeNavigationPoints(currentData.points, targetPoints)
                : targetPoints,
            };
          });
        }
        const navigationPoints = mergeNavigationPoints(
          existingPoints,
          targetPoints,
        );
        if (!navigationPoints.length) {
          throw new OneKeyLocalError(
            'No candle history is available for time navigation',
          );
        }
        setHistoryState({
          interval: activeInterval,
          lastUpdatedAt: Date.now(),
          seriesKey,
          status: 'ready',
        });
        exposeViewportRequest(
          getReachableViewportTarget({
            points: navigationPoints,
            target,
          }),
        );
        if (
          shouldMergeLatestIntervalState &&
          realtimeScopeRef.current.seriesKey === seriesKey &&
          realtimeScopeRef.current.interval === activeInterval
        ) {
          for (const point of realtimePointsIncludedInLatestHistory) {
            const bufferedPoint = realtimePointBufferRef.current.get(point.t);
            if (bufferedPoint && areKLinePointsEqual(bufferedPoint, point)) {
              realtimePointBufferRef.current.delete(point.t);
            }
          }
        }
      } catch (error) {
        if (abortController.signal.aborted || isAbortError(error)) {
          return;
        }
        logTradingViewNativeDataError(
          'Failed to fetch native TradingView history for time navigation',
          error,
        );
        viewportNavigationAnchorRef.current = null;
        setScopedViewportRequest(null);
        const latestChartData = chartDataRef.current;
        if (
          latestChartData?.seriesKey === seriesKey &&
          latestChartData.interval !== activeInterval
        ) {
          skipNextRequestRef.current = {
            interval: latestChartData.interval,
            seriesKey,
          };
          setHistoryState({
            interval: latestChartData.interval,
            lastUpdatedAt: Date.now(),
            seriesKey,
            status: 'ready',
          });
          setActiveInterval(latestChartData.interval);
        } else {
          setHistoryState({
            error,
            interval: activeInterval,
            seriesKey,
            status: 'error',
          });
        }
      } finally {
        if (viewportHistoryAbortControllerRef.current === abortController) {
          viewportHistoryAbortControllerRef.current = null;
        }
      }
    },
    [
      activeInterval,
      candleRevisions,
      historyProvider,
      providerIsReady,
      seriesKey,
      setActiveInterval,
    ],
  );

  const finishHistoryPage = useCallback(
    (pagination: IHistoryPaginationState, controller: AbortController) => {
      if (
        historyPaginationRef.current !== pagination ||
        pagination.abortController !== controller
      )
        return;
      pagination.abortController = undefined;
      pagination.isLoading = false;
      const recheck = pagination.recheckVisibleGap;
      pagination.recheckVisibleGap = undefined;
      if (!controller.signal.aborted && isVisibleRef.current) recheck?.();
    },
    [],
  );

  const handleVisiblePointRangeChange = useCallback(
    function checkVisibleRange(
      {
        centerIndex,
        endIndex,
        followedTimeRange,
        followsLive,
        startIndex,
      }: {
        centerIndex?: number;
        endIndex?: number;
        followedTimeRange?: ITradingViewNativeFollowedTimeRange;
        followsLive?: boolean;
        startIndex: number;
      },
      gapOnly = false,
    ) {
      const pagination = historyPaginationRef.current;
      const currentChartData = chartDataRef.current;
      if (
        pagination.seriesKey !== seriesKey ||
        pagination.interval !== activeInterval ||
        currentChartData?.seriesKey !== seriesKey ||
        currentChartData.interval !== activeInterval
      ) {
        return;
      }

      if (endIndex !== undefined && Number.isFinite(endIndex)) {
        visiblePointRangeRef.current = {
          centerIndex,
          followsLive:
            gapOnly && visiblePointRangeRef.current
              ? visiblePointRangeRef.current.followsLive
              : (followsLive ?? endIndex >= currentChartData.points.length),
          endIndex,
          interval: activeInterval,
          seriesKey,
          startIndex,
        };
      }
      if (
        pagination.isLoading &&
        (!fixedHyperliquidCandles || endIndex === undefined)
      ) {
        return;
      }

      const interval =
        getTradingViewNativeKLineInterval(activeInterval) ??
        TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
      const coverageState = historyCoverageRef.current;
      const navigationAnchor = viewportNavigationAnchorRef.current;
      const activeNavigationAnchor =
        endIndex !== undefined &&
        navigationAnchor?.seriesKey === seriesKey &&
        navigationAnchor.interval === activeInterval
          ? navigationAnchor
          : null;
      if (activeNavigationAnchor) {
        pagination.recheckVisibleGap = undefined;
        return;
      }
      const visibleGap =
        endIndex !== undefined &&
        coverageState.seriesKey === seriesKey &&
        coverageState.interval === activeInterval
          ? getVisibleHistoryGap({
              centerIndex,
              coverageRanges: coverageState.ranges,
              endIndex,
              gapTolerance:
                coverageState.gapToleranceIntervals * interval.seconds,
              points: currentChartData.points,
              startIndex,
            })
          : null;
      if (pagination.isLoading) {
        // Prepending history can shift both visible indices before the page settles.
        const times = visibleGap && getVisibleTimeRange();
        const centerTimestamp =
          centerIndex === undefined
            ? undefined
            : currentChartData.points[centerIndex]?.t;
        pagination.recheckVisibleGap = times
          ? () => {
              const points = chartDataRef.current?.points;
              if (!points) return;
              const to = times.to - interval.seconds;
              const range = getTradingViewNativeViewportPointRange({
                points,
                target: { kind: 'timeRange', from: times.from, to },
              });
              if (
                range &&
                points[range.firstIndex].t === times.from &&
                points[range.lastIndex].t === to
              ) {
                checkVisibleRange(
                  {
                    centerIndex:
                      centerTimestamp === undefined
                        ? undefined
                        : getTradingViewNativeViewportPointRange({
                            points,
                            target: {
                              kind: 'timestamp',
                              timestamp: centerTimestamp,
                            },
                          })?.firstIndex,
                    startIndex: range.firstIndex,
                    endIndex: range.lastIndex + 1,
                    followedTimeRange,
                  },
                  true,
                );
              }
            }
          : undefined;
        return;
      }
      if (gapOnly && !visibleGap) return;
      if (visibleGap) {
        const loadGapFrom = visibleGap.loadFrom;
        // The last closed candle may still contain its pre-disconnect partial update.
        const gapTimeFrom = Math.max(
          Math.floor(visibleGap.from) + (fixedHyperliquidCandles ? 0 : 1),
          0,
        );
        const gapTimeTo = Math.ceil(visibleGap.to) - 1;
        const requestTimeSpan =
          HISTORY_GAP_REQUEST_CANDLE_COUNT * interval.seconds;
        // Filled from the side in view, as far as the followed times reach.
        const firstPageTimeSpan = getHistoryPageTimeSpan({
          followedDistance:
            followedTimeRange &&
            (loadGapFrom === 'left'
              ? followedTimeRange.to - Math.floor(visibleGap.from)
              : Math.ceil(visibleGap.to) - followedTimeRange.from),
          historyRequestCandleCount:
            historyProvider.getHistoryRequestCandleCount(interval),
          intervalSeconds: interval.seconds,
        });
        const timeFrom =
          loadGapFrom === 'left'
            ? gapTimeFrom
            : Math.max(
                gapTimeFrom,
                Math.ceil(visibleGap.to) - firstPageTimeSpan,
              );
        const timeTo =
          loadGapFrom === 'left'
            ? Math.min(
                gapTimeTo,
                Math.floor(visibleGap.from) + firstPageTimeSpan,
              )
            : gapTimeTo;
        if (timeFrom >= timeTo) {
          addHistoryCoverageRange({
            coverageState,
            from: visibleGap.from,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            to: visibleGap.to,
          });
          return;
        }

        const abortController = new AbortController();
        pagination.abortController = abortController;
        pagination.isLoading = true;

        const loadHistoryGap = async () => {
          let nextTimeFrom = timeFrom;
          let nextTimeTo = timeTo;
          try {
            for (
              let pageIndex = 0;
              pageIndex < HISTORY_GAP_EMPTY_SCAN_PAGE_COUNT;
              pageIndex += 1
            ) {
              const data = await fetchRequiredHistoryPage({
                historyProvider,
                request: {
                  interval,
                  signal: abortController.signal,
                  timeFrom: nextTimeFrom,
                  timeTo: nextTimeTo,
                },
                unavailableMessage:
                  'No candle history response is available for the visible gap',
              });
              if (
                abortController.signal.aborted ||
                historyPaginationRef.current !== pagination
              ) {
                return;
              }

              const gapPoints = normalizeKLinePointsInRange({
                from: nextTimeFrom,
                points: data.points,
                to: nextTimeTo,
              });
              addHistoryCoverageRange({
                coverageState: historyCoverageRef.current,
                from: nextTimeFrom,
                interval: activeInterval,
                intervalSeconds: interval.seconds,
                seriesKey,
                to: nextTimeTo,
              });
              if (gapPoints.length) {
                const latestChartData = chartDataRef.current;
                setChartData((currentData) =>
                  mergeScopedChartDataPoints({
                    currentData,
                    interval: activeInterval,
                    points: gapPoints,
                    revisions: candleRevisions,
                    seriesKey,
                  }),
                );
                const hasInteriorPoints = gapPoints.some(
                  (point) => point.t > visibleGap.from,
                );
                const latestVisibleRange = visiblePointRangeRef.current;
                const anchorTimestamp =
                  hasInteriorPoints &&
                  latestChartData?.seriesKey === seriesKey &&
                  latestChartData.interval === activeInterval &&
                  latestVisibleRange?.seriesKey === seriesKey &&
                  latestVisibleRange.interval === activeInterval &&
                  (!fixedHyperliquidCandles ||
                    pagination.hasMoreAfter ||
                    !latestVisibleRange.followsLive)
                    ? getVisiblePointAnchorTimestamp({
                        points: latestChartData.points,
                        range: latestVisibleRange,
                      })
                    : undefined;
                const preservePan =
                  fixedHyperliquidCandles && !latestVisibleRange?.followsLive;
                const inserted =
                  fixedHyperliquidCandles &&
                  latestChartData &&
                  anchorTimestamp !== undefined
                    ? countInsertedGapCandles(
                        latestChartData.points,
                        gapPoints,
                        realtimePointBufferRef.current,
                        preservePan ? anchorTimestamp : -Infinity,
                      )
                    : undefined;
                if (anchorTimestamp !== undefined && inserted !== 0) {
                  viewportRequestIdRef.current += 1;
                  const nextViewportRequest = {
                    interval: activeInterval,
                    insertedAfterAnchor: preservePan ? inserted : undefined,
                    preserveVisibleAnchor: true,
                    requestId: viewportRequestIdRef.current,
                    seriesKey,
                    target: {
                      kind: 'timestamp' as const,
                      timestamp: anchorTimestamp,
                    },
                  };
                  viewportNavigationAnchorRef.current = nextViewportRequest;
                  setScopedViewportRequest(nextViewportRequest);
                }
                if (hasInteriorPoints) return;
              }

              if (loadGapFrom === 'left') {
                if (nextTimeTo >= gapTimeTo) {
                  return;
                }
                nextTimeFrom = nextTimeTo + 1;
                nextTimeTo = Math.min(gapTimeTo, nextTimeTo + requestTimeSpan);
              } else {
                if (nextTimeFrom <= gapTimeFrom) {
                  return;
                }
                nextTimeTo = nextTimeFrom - 1;
                nextTimeFrom = Math.max(
                  gapTimeFrom,
                  nextTimeFrom - requestTimeSpan,
                );
              }
              if (nextTimeFrom >= nextTimeTo) {
                return;
              }
            }
          } catch (error) {
            if (abortController.signal.aborted || isAbortError(error)) {
              return;
            }
            logTradingViewNativeDataError(
              'Failed to fill a native TradingView candle history gap',
              error,
            );
          } finally {
            finishHistoryPage(pagination, abortController);
          }
        };
        void loadHistoryGap();
        return;
      }

      const isNearNewerBoundary =
        endIndex !== undefined &&
        Number.isFinite(endIndex) &&
        endIndex >=
          currentChartData.points.length - HISTORY_NEWER_LOAD_MORE_THRESHOLD;
      if (isNearNewerBoundary && pagination.hasMoreAfter) {
        const currentTimestamp = Math.floor(Date.now() / 1000);
        const newerCursorTimestamp =
          pagination.newerCursorTimestamp ??
          currentChartData.points[currentChartData.points.length - 1]?.t;
        if (
          newerCursorTimestamp === undefined ||
          !Number.isFinite(newerCursorTimestamp) ||
          newerCursorTimestamp >= currentTimestamp
        ) {
          pagination.hasMoreAfter = false;
          return;
        }

        const timeFrom = newerCursorTimestamp + 1;
        const timeTo = Math.min(
          newerCursorTimestamp +
            getHistoryPageTimeSpan({
              followedDistance:
                followedTimeRange &&
                followedTimeRange.to - newerCursorTimestamp,
              historyRequestCandleCount:
                historyProvider.getHistoryRequestCandleCount(interval),
              intervalSeconds: interval.seconds,
            }),
          currentTimestamp,
        );
        if (timeFrom > timeTo) {
          pagination.hasMoreAfter = false;
          return;
        }

        const abortController = new AbortController();
        pagination.abortController = abortController;
        pagination.isLoading = true;

        const loadNewerHistory = async () => {
          try {
            const data = await fetchRequiredHistoryPage({
              historyProvider,
              request: {
                interval,
                signal: abortController.signal,
                timeFrom,
                timeTo,
              },
              unavailableMessage:
                'No newer candle history response is available',
            });
            if (
              abortController.signal.aborted ||
              historyPaginationRef.current !== pagination
            ) {
              return;
            }

            let newerPoints = normalizeKLinePointsInRange({
              from: timeFrom,
              points: data.points,
              to: timeTo,
            }).filter((point) => point.t > newerCursorTimestamp);
            addHistoryCoverageRange({
              coverageState: historyCoverageRef.current,
              from: timeFrom,
              interval: activeInterval,
              intervalSeconds: interval.seconds,
              seriesKey,
              to: timeTo,
            });
            let resolvedCursorTimestamp = timeTo;
            if (!newerPoints.length && timeTo < currentTimestamp) {
              // A chart clamped at the right edge may not emit another visible
              // range update. Probe broadly, then binary-search the first
              // available candle instead of walking every empty window.
              const scanTimeFrom = timeTo + 1;
              const scanData = await fetchRequiredHistoryPage({
                historyProvider,
                request: {
                  interval,
                  signal: abortController.signal,
                  timeFrom: scanTimeFrom,
                  timeTo: currentTimestamp,
                },
                unavailableMessage:
                  'No forward candle history response is available',
              });
              if (
                abortController.signal.aborted ||
                historyPaginationRef.current !== pagination
              ) {
                return;
              }

              const scanPoints = normalizeKLinePointsInRange({
                from: scanTimeFrom,
                points: scanData.points,
                to: currentTimestamp,
              });
              const knownPoint = scanPoints[0];
              if (knownPoint) {
                const firstAvailableHistory =
                  await findFirstHistoryPageAtOrAfterByBinarySearch({
                    historyProvider,
                    interval,
                    knownPoint,
                    signal: abortController.signal,
                    timeFrom: scanTimeFrom,
                  });
                if (
                  abortController.signal.aborted ||
                  historyPaginationRef.current !== pagination
                ) {
                  return;
                }
                newerPoints = normalizeKLinePoints(
                  firstAvailableHistory?.points ?? [knownPoint],
                ).filter((point) => point.t >= scanTimeFrom);
                resolvedCursorTimestamp =
                  newerPoints[newerPoints.length - 1]?.t ?? knownPoint.t;
                addHistoryCoverageRange({
                  coverageState: historyCoverageRef.current,
                  from: timeFrom,
                  interval: activeInterval,
                  intervalSeconds: interval.seconds,
                  seriesKey,
                  to: resolvedCursorTimestamp,
                });
              } else {
                resolvedCursorTimestamp = currentTimestamp;
                addHistoryCoverageRange({
                  coverageState: historyCoverageRef.current,
                  from: timeFrom,
                  interval: activeInterval,
                  intervalSeconds: interval.seconds,
                  seriesKey,
                  to: currentTimestamp,
                });
              }
            }
            pagination.newerCursorTimestamp = resolvedCursorTimestamp;
            pagination.hasMoreAfter =
              resolvedCursorTimestamp < currentTimestamp;

            let pointsToMerge = newerPoints;
            if (
              !pagination.hasMoreAfter &&
              realtimePointBufferRef.current.size > 0
            ) {
              pointsToMerge = mergeKLinePoints(
                pointsToMerge,
                realtimePointBufferRef.current.values(),
              );
              realtimePointBufferRef.current.clear();
            }
            if (!pointsToMerge.length) {
              return;
            }
            const latestChartData = chartDataRef.current;
            const latestVisibleRange = visiblePointRangeRef.current;
            const anchorTimestamp =
              latestChartData?.seriesKey === seriesKey &&
              latestChartData.interval === activeInterval &&
              latestVisibleRange?.seriesKey === seriesKey &&
              latestVisibleRange.interval === activeInterval
                ? getVisiblePointAnchorTimestamp({
                    points: latestChartData.points,
                    range: latestVisibleRange,
                  })
                : undefined;
            setChartData((currentData) => {
              if (
                currentData?.seriesKey !== seriesKey ||
                currentData.interval !== activeInterval
              ) {
                return currentData;
              }
              return {
                ...currentData,
                chartPictureVersion: currentData.chartPictureVersion + 1,
                points: mergeKLinePoints(currentData.points, pointsToMerge),
              };
            });
            if (anchorTimestamp !== undefined) {
              viewportRequestIdRef.current += 1;
              const nextViewportRequest = {
                interval: activeInterval,
                preserveVisibleAnchor: true,
                requestId: viewportRequestIdRef.current,
                seriesKey,
                target: {
                  kind: 'timestamp' as const,
                  timestamp: anchorTimestamp,
                },
              };
              viewportNavigationAnchorRef.current = nextViewportRequest;
              setScopedViewportRequest(nextViewportRequest);
            }
          } catch (error) {
            if (abortController.signal.aborted || isAbortError(error)) {
              return;
            }
            logTradingViewNativeDataError(
              'Failed to fetch newer native TradingView candle history',
              error,
            );
          } finally {
            finishHistoryPage(pagination, abortController);
          }
        };
        void loadNewerHistory();
        return;
      }

      if (!pagination.hasMore) {
        return;
      }
      const olderHistoryPreloadPointCount = getOlderHistoryPreloadPointCount({
        endIndex,
        startIndex,
        warmupPointCount:
          sourceKind === 'stock' ? HISTORY_STOCK_WARMUP_POINT_COUNT : 0,
      });
      if (!olderHistoryPreloadPointCount) {
        return;
      }

      const earliestTimestamp =
        pagination.earliestTimestamp ?? currentChartData.points[0]?.t;
      if (
        earliestTimestamp === undefined ||
        !Number.isFinite(earliestTimestamp) ||
        earliestTimestamp <= 0
      ) {
        pagination.hasMore = false;
        return;
      }

      const timeTo = earliestTimestamp - 1;
      const isMarketMinuteHistory =
        sourceKind === 'market' &&
        (interval.value === '1' || interval.value === '5');
      const timeFrom = getHistoryTimeFrom({
        candleCount: isMarketMinuteHistory
          ? olderHistoryPreloadPointCount
          : historyProvider.getHistoryRequestCandleCount(interval),
        intervalSeconds: interval.seconds,
        timeTo,
      });
      if (timeFrom >= timeTo) {
        pagination.hasMore = false;
        return;
      }

      const abortController = new AbortController();
      pagination.abortController = abortController;
      pagination.isLoading = true;

      const loadOlderHistory = async () => {
        const requestAttemptBudget = createSparseHistoryRequestAttemptBudget();
        try {
          const data = await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              ...(sourceKind === 'stock' ? { allowEarlierHistory: true } : {}),
              interval,
              signal: abortController.signal,
              timeFrom,
              timeTo,
            },
            requestAttemptBudget,
            unavailableMessage: 'No older candle history response is available',
          });
          if (
            abortController.signal.aborted ||
            historyPaginationRef.current !== pagination
          ) {
            return;
          }

          const historySource = data.historySource;
          const receivedOlderPoints = normalizeKLinePoints(data.points).filter(
            (point) => point.t < earliestTimestamp,
          );
          let olderPoints = receivedOlderPoints;
          let paginationCursorTimestamp = olderPoints[0]?.t;
          const pageHasMoreHistory = historyProvider.hasMoreHistory({
            historySource,
            interval,
            receivedPointCount: receivedOlderPoints.length,
          });
          let hasMoreHistory = getHasPotentialEarlierHistory({
            earliestTimestamp: olderPoints[0]?.t,
            historyBoundaryTimestamp: getCachedHistoryBoundaryTimestamp(
              getHistoryBoundaryPrefetchCacheKey(seriesKey),
            ),
            historySource,
            pageHasMoreHistory,
            sourceKind,
          });
          const shouldRecoverSparseHistory =
            sourceKind === 'market' &&
            historySource !== 'fallback' &&
            (interval.value === '1' || interval.value === '5') &&
            !pageHasMoreHistory &&
            olderPoints.length < olderHistoryPreloadPointCount;
          const publishOlderPoints = (
            pointsToPublish: IMarketTokenKLineDataPoint[],
          ) => {
            setChartData((currentData) =>
              mergeScopedChartDataPoints({
                currentData,
                interval: activeInterval,
                points: pointsToPublish,
                seriesKey,
              }),
            );
          };

          if (!olderPoints.length || shouldRecoverSparseHistory) {
            addHistoryCoverageRange({
              coverageState: historyCoverageRef.current,
              from: timeFrom,
              interval: activeInterval,
              intervalSeconds: interval.seconds,
              seriesKey,
              to: timeTo,
            });
            if (!shouldRecoverSparseHistory) {
              pagination.hasMore = false;
              return;
            }
          }

          if (shouldRecoverSparseHistory) {
            publishOlderPoints(olderPoints);
            const recoveryTimeTo = Math.max(timeFrom - 1, 0);
            const recoveryTargetPointCount = Math.max(
              olderHistoryPreloadPointCount - olderPoints.length,
              1,
            );
            const applyRecoveryProgress =
              createHistoryGapRecoveryProgressHandler({
                coverageState: historyCoverageRef.current,
                interval: activeInterval,
                intervalSeconds: interval.seconds,
                isActive: () =>
                  !abortController.signal.aborted &&
                  historyPaginationRef.current === pagination,
                onPoints: publishOlderPoints,
                pagination,
                seriesKey,
                timeTo,
              });
            const recovery = await recoverOlderHistoryFromBoundary({
              historyProvider,
              initialConsecutiveEmptyWindowCount: olderPoints.length ? 0 : 1,
              interval,
              onProgress: applyRecoveryProgress,
              requestAttemptBudget,
              seriesKey,
              signal: abortController.signal,
              targetPointCount: recoveryTargetPointCount,
              timeTo: recoveryTimeTo,
            });
            if (
              abortController.signal.aborted ||
              historyPaginationRef.current !== pagination
            ) {
              return;
            }
            if (!recovery) {
              if (!olderPoints.length) {
                return;
              }
            } else {
              setHistoryBoundaryAvailableTimeRange({
                from: recovery.boundaryTimestamp,
                seriesKey,
              });
              if (recovery.historySource === 'fallback') {
                pagination.hasMore = false;
                if (!olderPoints.length) {
                  return;
                }
                hasMoreHistory = false;
              } else {
                olderPoints = mergeKLinePoints(recovery.points, olderPoints);
                paginationCursorTimestamp = recovery.cursorTimestamp;
                hasMoreHistory = recovery.hasMoreBefore;
                applyRecoveryProgress(recovery);
              }
              if (!olderPoints.length) {
                pagination.earliestTimestamp = recovery.cursorTimestamp;
                pagination.hasMore = recovery.hasMoreBefore;
                return;
              }
            }
          }

          addHistoryCoverageRange({
            coverageState: historyCoverageRef.current,
            from: olderPoints[0]?.t,
            interval: activeInterval,
            intervalSeconds: interval.seconds,
            seriesKey,
            // The stock provider only moves to an earlier window after an
            // empty one, so every window from this page up to the end of the
            // request was asked. The closed market after the page's last
            // candle is no gap to request again.
            to:
              sourceKind === 'stock'
                ? timeTo
                : olderPoints[olderPoints.length - 1]?.t,
          });
          pagination.earliestTimestamp =
            paginationCursorTimestamp ?? olderPoints[0].t;
          pagination.hasMore = hasMoreHistory;
          publishOlderPoints(olderPoints);
        } catch (error) {
          if (abortController.signal.aborted || isAbortError(error)) {
            return;
          }
          logTradingViewNativeDataError(
            'Failed to fetch older native TradingView candle history',
            error,
          );
        } finally {
          finishHistoryPage(pagination, abortController);
        }
      };
      void loadOlderHistory();
    },
    [
      activeInterval,
      finishHistoryPage,
      fixedHyperliquidCandles,
      getVisibleTimeRange,
      historyProvider,
      candleRevisions,
      seriesKey,
      sourceKind,
    ],
  );

  const handleRealtimePoint = useCallback(
    (update: ITradingViewNativeRealtimeUpdate) => {
      const realtimeScope = realtimeScopeRef.current;
      if (
        currentSeriesKeyRef.current !== seriesKey ||
        realtimeScope.seriesKey !== seriesKey ||
        realtimeScope.interval !== activeInterval
      ) {
        emitTradingViewNativeDebugEvent({
          details: {
            activeInterval,
            activeProviderKey: seriesKey,
            pointTimestamp: update.t,
            scopeInterval: realtimeScope.interval,
            scopeProviderKey: realtimeScope.seriesKey,
          },
          level: 'warning',
          name: 'realtime.point.ignored',
        });
        return;
      }

      const currentChartData = chartDataRef.current;
      if (
        !currentChartData ||
        currentChartData.seriesKey !== seriesKey ||
        currentChartData.interval !== activeInterval ||
        !currentChartData.points.length
      ) {
        lastRealtimeActivityAtRef.current = Date.now();
        emitTradingViewNativeDebugEvent({
          details: {
            activeInterval,
            activeProviderKey: seriesKey,
            pointTimestamp: update.t,
            reason: 'history-not-ready',
          },
          level: 'warning',
          name: 'realtime.point.ignored',
        });
        return;
      }

      const interval =
        getTradingViewNativeKLineInterval(activeInterval) ??
        TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
      let point: IMarketTokenKLineDataPoint;
      if ('price' in update) {
        let latestPoint =
          currentChartData.points[currentChartData.points.length - 1];
        realtimePointBufferRef.current.forEach((bufferedPoint) => {
          if (bufferedPoint.t >= latestPoint.t) {
            latestPoint = bufferedPoint;
          }
        });
        const pricePoint = createRealtimePricePoint({
          interval,
          candleTimeMode: historyProvider.getCandleTimeMode?.() ?? 'calendar',
          latestPoint,
          price: update.price,
          timestamp: update.t,
        });
        if (!pricePoint) {
          return;
        }
        point = pricePoint;
      } else {
        point = update;
      }

      emitTradingViewNativeDebugEvent({
        details: {
          close: point.c,
          interval: activeInterval,
          providerKey: seriesKey,
          timestamp: point.t,
          volume: point.v,
        },
        name: 'realtime.point',
      });
      addHistoryCoverageRange({
        coverageState: historyCoverageRef.current,
        from: point.t,
        interval: activeInterval,
        intervalSeconds: interval.seconds,
        seriesKey,
        to: point.t,
      });
      // Historical corrections must not replace the latest price, including
      // when multiple ticks arrive before React commits the chart update.
      const latestTimestamp = Math.max(
        currentChartData.points.at(-1)?.t ?? point.t,
        ...realtimePointBufferRef.current.keys(),
      );
      if (point.t >= latestTimestamp) {
        onRealtimePointRef.current?.(point);
      }
      const updatedAt = Date.now();
      lastRealtimeActivityAtRef.current = updatedAt;
      setRealtimeState({
        interval: activeInterval,
        lastUpdatedAt: updatedAt,
        seriesKey,
        status: 'live',
      });
      if (candleRevisions) {
        candleSequence.current += 1;
        candleRevisions.set(point, candleSequence.current);
      }
      bufferRealtimePoint(realtimePointBufferRef.current, point);
      const pagination = historyPaginationRef.current;
      if (
        pagination.seriesKey === seriesKey &&
        pagination.interval === activeInterval &&
        pagination.hasMoreAfter
      ) {
        return;
      }
      setChartData((currentData) => {
        if (
          !currentData ||
          currentData.seriesKey !== seriesKey ||
          currentData.interval !== activeInterval ||
          !currentData.points.length
        ) {
          return currentData;
        }

        const mergeResult = mergeRealtimePoint(
          currentData.points,
          point,
          candleRevisions,
        );
        return mergeResult.points === currentData.points
          ? currentData
          : {
              ...currentData,
              chartPictureVersion:
                currentData.chartPictureVersion +
                (mergeResult.didChangeHistoricalPoints ? 1 : 0),
              points: mergeResult.points,
            };
      });
    },
    [activeInterval, candleRevisions, historyProvider, seriesKey],
  );

  const handleRealtimePointRef = useRef(handleRealtimePoint);
  useLayoutEffect(() => {
    handleRealtimePointRef.current = handleRealtimePoint;
  }, [handleRealtimePoint]);
  const realtimeInterval = realtimeProvider?.realtimeInterval ?? activeInterval;

  useEffect(() => {
    if (!realtimeProvider || !supportsRealtime || !isVisible) {
      emitTradingViewNativeDebugEvent({
        details: {
          providerAvailable: Boolean(realtimeProvider),
          providerKey: seriesKey,
          supportsRealtime,
          visible: isVisible,
        },
        level: supportsRealtime && !isVisible ? 'warning' : 'info',
        name: 'realtime.subscription.skipped',
      });
      realtimeSubscriptionRef.current = null;
      setRealtimeState((current) => ({
        interval: realtimeScopeRef.current.interval,
        lastUpdatedAt:
          current.seriesKey === seriesKey ? current.lastUpdatedAt : undefined,
        seriesKey,
        status: 'idle',
      }));
      return;
    }

    let isCancelled = false;
    const abortController = new AbortController();
    let ownedSubscription: ITradingViewNativeRealtimeSubscription | null = null;
    const hasCurrentPoints = Boolean(
      chartDataRef.current?.seriesKey === seriesKey &&
      chartDataRef.current.points.length,
    );
    emitTradingViewNativeDebugEvent({
      details: {
        hasCurrentPoints,
        interval: realtimeInterval,
        providerKey: seriesKey,
        subscriberId,
      },
      name: 'realtime.subscription.start',
    });
    setRealtimeState((current) => ({
      interval: realtimeScopeRef.current.interval,
      lastUpdatedAt:
        current.seriesKey === seriesKey ? current.lastUpdatedAt : undefined,
      seriesKey,
      status: hasCurrentPoints ? 'reconnecting' : 'connecting',
    }));

    const subscribe = async () => {
      try {
        const nextSubscription = await realtimeProvider.subscribeRealtime({
          interval:
            getTradingViewNativeKLineInterval(realtimeInterval) ??
            TRADING_VIEW_NATIVE_KLINE_INTERVALS[4],
          getActiveInterval: () =>
            getTradingViewNativeKLineInterval(
              realtimeScopeRef.current.interval,
            ) ?? TRADING_VIEW_NATIVE_KLINE_INTERVALS[4],
          onPoint: (point) => {
            if (
              abortController.signal.aborted ||
              currentSeriesKeyRef.current !== seriesKey
            ) {
              return;
            }
            handleRealtimePointRef.current(point);
          },
          signal: abortController.signal,
          subscriberId,
        });
        if (isCancelled) {
          await nextSubscription?.unsubscribe();
          return;
        }

        ownedSubscription = nextSubscription;
        realtimeSubscriptionRef.current = nextSubscription;
        emitTradingViewNativeDebugEvent({
          details: {
            interval: realtimeInterval,
            providerKey: seriesKey,
            subscribed: Boolean(nextSubscription),
            subscriberId,
          },
          level: nextSubscription ? 'info' : 'warning',
          name: 'realtime.subscription.ready',
        });
        setRealtimeState((current) => {
          return {
            interval: realtimeScopeRef.current.interval,
            lastUpdatedAt:
              current.seriesKey === seriesKey
                ? current.lastUpdatedAt
                : undefined,
            seriesKey,
            status: nextSubscription ? 'live' : 'idle',
          };
        });
        lastRealtimeActivityAtRef.current = Date.now();
      } catch (error) {
        if (isCancelled) {
          return;
        }
        logTradingViewNativeDataError(
          'Failed to subscribe to native TradingView realtime data',
          error,
        );
        emitTradingViewNativeDebugEvent({
          details: {
            error: getTradingViewNativeDebugErrorMessage(error),
            interval: realtimeInterval,
            providerKey: seriesKey,
            subscriberId,
          },
          level: 'error',
          name: 'realtime.subscription.error',
        });
        setRealtimeState((current) => ({
          error,
          interval: realtimeScopeRef.current.interval,
          lastUpdatedAt:
            current.seriesKey === seriesKey ? current.lastUpdatedAt : undefined,
          seriesKey,
          status: 'error',
        }));
      }
    };
    void subscribe();

    return () => {
      isCancelled = true;
      abortController.abort();
      emitTradingViewNativeDebugEvent({
        details: {
          hadSubscription: Boolean(ownedSubscription),
          interval: realtimeInterval,
          providerKey: seriesKey,
          subscriberId,
        },
        name: 'realtime.subscription.dispose',
      });
      if (realtimeSubscriptionRef.current === ownedSubscription) {
        realtimeSubscriptionRef.current = null;
      }
      if (ownedSubscription) {
        void ownedSubscription.unsubscribe().catch((error: unknown) => {
          logTradingViewNativeDataError(
            'Failed to unsubscribe from native TradingView realtime data',
            error,
          );
        });
      }
    };
  }, [
    isVisible,
    realtimeInterval,
    realtimeProvider,
    realtimeRetryRevision,
    seriesKey,
    subscriberId,
    supportsRealtime,
  ]);

  const pollHistory = useCallback(() => {
    heldPollRef.current = isCovered;
    if (isCovered) return;
    // Next to a time navigation, a failed refresh would undo its interval.
    if (
      initialHistoryAbortControllerRef.current ||
      viewportHistoryAbortControllerRef.current
    ) {
      emitTradingViewNativeDebugEvent({
        details: { providerKey: seriesKey },
        name: 'history.poll.skipped.in-flight',
      });
      return;
    }
    emitTradingViewNativeDebugEvent({
      details: { providerKey: seriesKey },
      name: 'history.poll.requested',
    });
    refreshHistory('timer');
  }, [isCovered, refreshHistory, seriesKey]);

  const shouldPollEmptyMarketHistory =
    sourceKind === 'market' &&
    historyState.seriesKey === seriesKey &&
    historyState.interval === activeInterval &&
    historyState.status === 'empty';

  useInterval(
    pollHistory,
    providerIsReady &&
      isVisible &&
      (!supportsRealtime || shouldPollEmptyMarketHistory)
      ? historyRefreshInterval
      : null,
  );

  useEffect(() => {
    // Back in view: catch up, unless the return to the app already did.
    if (isVisible && !isCovered && heldPollRef.current) pollHistory();
  }, [isCovered, isVisible, pollHistory]);

  useInterval(
    () => {
      if (
        Date.now() - lastRealtimeActivityAtRef.current <
        REALTIME_STALE_THRESHOLD
      ) {
        return;
      }

      lastRealtimeActivityAtRef.current = Date.now();
      const subscription = realtimeSubscriptionRef.current;
      if (!subscription) {
        emitTradingViewNativeDebugEvent({
          details: { providerKey: seriesKey },
          level: 'warning',
          name: 'realtime.self-heal.resubscribe',
        });
        setRealtimeRetryRevision((current) => current + 1);
        return;
      }

      emitTradingViewNativeDebugEvent({
        details: { providerKey: seriesKey },
        level: 'warning',
        name: 'realtime.self-heal.start',
      });
      setRealtimeState((current) => ({
        ...current,
        error: undefined,
        status: 'reconnecting',
      }));
      void subscription
        .ensure()
        .then(() => {
          if (realtimeSubscriptionRef.current !== subscription) {
            return;
          }
          lastRealtimeActivityAtRef.current = Date.now();
          emitTradingViewNativeDebugEvent({
            details: { providerKey: seriesKey },
            name: 'realtime.self-heal.ready',
          });
          setRealtimeState((current) => ({
            ...current,
            error: undefined,
            status: 'live',
          }));
        })
        .catch((error: unknown) => {
          if (realtimeSubscriptionRef.current !== subscription) {
            return;
          }
          logTradingViewNativeDataError(
            'Failed to recover native TradingView realtime data',
            error,
          );
          emitTradingViewNativeDebugEvent({
            details: {
              error: getTradingViewNativeDebugErrorMessage(error),
              providerKey: seriesKey,
            },
            level: 'error',
            name: 'realtime.self-heal.error',
          });
          setRealtimeState((current) => ({
            ...current,
            error,
            status: 'error',
          }));
        });
    },
    supportsRealtime && isVisible ? REALTIME_SELF_HEAL_INTERVAL : null,
  );

  useEffect(() => {
    const skippedRequest = skipNextRequestRef.current;
    skipNextRequestRef.current = null;
    const refresh = historyRefreshRef.current;
    historyRefreshRef.current = null;

    const runSparseHistoryRecovery = async ({
      abortController,
      autoHandleError,
      initialEarliestTimestamp,
      isCancelled: checkCancelled,
      pagination,
      receivedHistoryPointCount,
      requestAttemptBudget,
      requestId,
      resolvedInterval,
    }: {
      abortController: AbortController;
      autoHandleError?: boolean;
      initialEarliestTimestamp: number;
      isCancelled: () => boolean;
      pagination: IHistoryPaginationState;
      receivedHistoryPointCount: number;
      requestAttemptBudget: IHistoryRequestAttemptBudget;
      requestId: number;
      resolvedInterval: ITradingViewNativeKLineInterval;
    }) => {
      pagination.abortController = abortController;
      pagination.isLoading = true;
      const applyRecoveryProgress = createHistoryGapRecoveryProgressHandler({
        coverageState: historyCoverageRef.current,
        interval: resolvedInterval.value,
        intervalSeconds: resolvedInterval.seconds,
        isActive: () =>
          !checkCancelled() &&
          latestRequestIdRef.current === requestId &&
          historyPaginationRef.current === pagination,
        onPoints: (recoveryPoints) =>
          setChartData((currentData) =>
            mergeScopedChartDataPoints({
              currentData,
              interval: resolvedInterval.value,
              points: recoveryPoints,
              seriesKey,
            }),
          ),
        pagination,
        seriesKey,
        timeTo: initialEarliestTimestamp - 1,
      });
      try {
        const recovery = await recoverOlderHistoryFromBoundary({
          autoHandleError,
          historyProvider,
          interval: resolvedInterval,
          onProgress: applyRecoveryProgress,
          requestAttemptBudget,
          seriesKey,
          signal: abortController.signal,
          targetPointCount: Math.max(
            TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT -
              receivedHistoryPointCount,
            1,
          ),
          timeTo: Math.max(initialEarliestTimestamp - 1, 0),
        });
        if (
          checkCancelled() ||
          latestRequestIdRef.current !== requestId ||
          historyPaginationRef.current !== pagination ||
          !recovery
        ) {
          return;
        }

        setHistoryBoundaryAvailableTimeRange({
          from: recovery.boundaryTimestamp,
          seriesKey,
        });
        if (recovery.historySource === 'fallback') {
          pagination.hasMore = false;
          return;
        }
        applyRecoveryProgress(recovery);
      } catch (error) {
        if (!checkCancelled() && !isAbortError(error)) {
          logTradingViewNativeDataError(
            'Failed to recover sparse native TradingView candle history',
            error,
          );
        }
      } finally {
        finishHistoryPage(pagination, abortController);
      }
    };

    if (
      skippedRequest?.seriesKey === seriesKey &&
      skippedRequest.interval === activeInterval
    ) {
      emitTradingViewNativeDebugEvent({
        details: { interval: activeInterval, providerKey: seriesKey },
        name: 'history.initial.skipped',
      });
      const pendingSparseRecovery = skippedRequest.sparseRecovery;
      if (!pendingSparseRecovery) {
        return;
      }
      const recoveryRequestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = recoveryRequestId;
      let recoveryCancelled = false;
      const recoveryAbortController = new AbortController();
      initialHistoryAbortControllerRef.current = recoveryAbortController;
      const recoveryPagination = historyPaginationRef.current;
      void runSparseHistoryRecovery({
        abortController: recoveryAbortController,
        autoHandleError: pendingSparseRecovery.autoHandleError,
        initialEarliestTimestamp:
          pendingSparseRecovery.initialEarliestTimestamp,
        isCancelled: () => recoveryCancelled,
        pagination: recoveryPagination,
        receivedHistoryPointCount:
          pendingSparseRecovery.receivedHistoryPointCount,
        requestAttemptBudget: createSparseHistoryRequestAttemptBudget(),
        requestId: recoveryRequestId,
        resolvedInterval: pendingSparseRecovery.resolvedInterval,
      }).finally(() => {
        if (
          initialHistoryAbortControllerRef.current === recoveryAbortController
        ) {
          initialHistoryAbortControllerRef.current = null;
        }
      });
      return () => {
        recoveryCancelled = true;
        recoveryAbortController.abort();
        if (
          initialHistoryAbortControllerRef.current === recoveryAbortController
        ) {
          initialHistoryAbortControllerRef.current = null;
        }
      };
    }

    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;
    if (!providerIsReady) {
      emitTradingViewNativeDebugEvent({
        details: { interval: activeInterval, providerKey: seriesKey },
        level: 'warning',
        name: 'history.provider.not-ready',
      });
      setHistoryState({
        interval: activeInterval,
        seriesKey,
        status: 'idle',
      });
      return;
    }

    let isCancelled = false;
    const abortController = new AbortController();
    initialHistoryAbortControllerRef.current = abortController;
    // Each load, e.g. an interval switch or a retry, has all of the chart's
    // rate-limit retries, whatever the loads before it used.
    historyProvider.resetRateLimitRetries();
    const requestedInterval =
      getTradingViewNativeKLineInterval(activeInterval) ??
      TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
    const timeTo = Math.floor(Date.now() / 1000);
    let fullHistoryCandleCount =
      historyProvider.getHistoryRequestCandleCount(requestedInterval);
    let initialHistoryCandleCount =
      historyProvider.getInitialHistoryRequestCandleCount?.(
        requestedInterval,
      ) ?? fullHistoryCandleCount;
    let fullHistoryTimeFrom = getHistoryTimeFrom({
      candleCount: fullHistoryCandleCount,
      intervalSeconds: requestedInterval.seconds,
      timeTo,
    });
    let timeFrom = getHistoryTimeFrom({
      candleCount: initialHistoryCandleCount,
      intervalSeconds: requestedInterval.seconds,
      timeTo,
    });
    const refreshReason =
      refresh?.seriesKey === seriesKey && refresh.interval === activeInterval
        ? refresh.reason
        : undefined;
    // Nobody waits for a timer refresh: it tries once, the next tick is its
    // retry, and all of its requests ask for no error toast.
    const isTimerRefresh = refreshReason === 'timer';
    const autoHandleError = isTimerRefresh ? false : undefined;
    // A refresh leaves what is on screen, also the view without data.
    if (!refreshReason) {
      setHistoryState((current) => ({
        interval: activeInterval,
        lastUpdatedAt:
          current.seriesKey === seriesKey ? current.lastUpdatedAt : undefined,
        seriesKey,
        status: 'loading',
      }));
    }

    const rollbackInterval = (error: unknown) => {
      if (isCancelled || latestRequestIdRef.current !== requestId) {
        return;
      }
      // Failed refreshes must not leave a cached placeholder hiding the retry path.
      recentCharts.delete(`${seriesKey}:${requestedInterval.value}`);
      const currentChartData = chartDataRef.current;
      if (
        currentChartData?.seriesKey === seriesKey &&
        currentChartData.interval !== requestedInterval.value
      ) {
        emitTradingViewNativeDebugEvent({
          details: {
            error: getTradingViewNativeDebugErrorMessage(error),
            fromInterval: requestedInterval.value,
            providerKey: seriesKey,
            toInterval: currentChartData.interval,
          },
          level: 'warning',
          name: 'interval.change.rolled-back',
        });
        if (currentChartData.autoFallbackRestoreInterval) {
          autoFallbackIntervalRef.current = {
            interval: currentChartData.interval,
            seriesKey,
          };
          void saveTradingViewNativeActiveInterval({
            interval: currentChartData.autoFallbackRestoreInterval,
            namespace: intervalStorageNamespace,
          });
        }
        skipNextRequestRef.current = {
          interval: currentChartData.interval,
          seriesKey,
        };
        setHistoryState((current) => ({
          interval: currentChartData.interval,
          lastUpdatedAt:
            current.seriesKey === seriesKey ? current.lastUpdatedAt : undefined,
          seriesKey,
          status: 'ready',
        }));
        setActiveInterval((currentInterval) =>
          currentInterval === requestedInterval.value
            ? currentChartData.interval
            : currentInterval,
        );
      } else {
        emitTradingViewNativeDebugEvent({
          details: {
            error: getTradingViewNativeDebugErrorMessage(error),
            interval: requestedInterval.value,
            providerKey: seriesKey,
          },
          level: 'error',
          name: 'history.initial.failed',
        });
        setHistoryState((current) =>
          isTimerRefresh &&
          current.seriesKey === seriesKey &&
          current.interval === requestedInterval.value &&
          current.status === 'empty'
            ? current
            : {
                error,
                interval: requestedInterval.value,
                seriesKey,
                status: 'error',
              },
        );
      }
    };

    const fetchHistory = async () => {
      const requestAttemptBudget = createSparseHistoryRequestAttemptBudget();
      const isManualIntervalSelection =
        manualIntervalSelectionRef.current?.seriesKey === seriesKey &&
        manualIntervalSelectionRef.current.interval === requestedInterval.value;
      const canAutoFallbackInterval =
        sourceKind === 'market' &&
        refreshReason !== 'timer' &&
        !isManualIntervalSelection &&
        chartDataRef.current?.seriesKey !== seriesKey;
      const storedPreFallbackInterval = readStoredTradingViewActiveInterval(
        intervalStorageNamespace,
      );
      const preFallbackStoredInterval: ITradingViewNativeChartInterval =
        (storedPreFallbackInterval &&
          getTradingViewNativeKLineInterval(storedPreFallbackInterval)
            ?.value) ||
        requestedInterval.value;
      let resolvedInterval = requestedInterval;
      let attemptOutcome: 'empty' | 'error' = 'error';
      let lastError: unknown;
      let initialData: ITradingViewNativeHistoryResponse | undefined;
      let initialPoints: IMarketTokenKLineDataPoint[] | undefined;
      for (
        let attempt = 0;
        attempt <= HISTORY_RETRY_DELAYS.length;
        attempt += 1
      ) {
        attemptOutcome = 'error';
        try {
          consumeHistoryRequestAttempt(requestAttemptBudget);
          // The chart shows nothing new without these candles, so a rate
          // limit is waited out for as long as this load is wanted.
          let data = await historyProvider.fetchHistory({
            ...(sourceKind === 'stock' ? { allowEarlierHistory: true } : {}),
            autoHandleError,
            followsLatest: true,
            interval: requestedInterval,
            signal: abortController.signal,
            timeFrom,
            timeTo,
            waitOutRateLimit: 'untilAborted',
          });
          if (
            data &&
            !data.points.length &&
            initialHistoryCandleCount < fullHistoryCandleCount &&
            !isCancelled &&
            !abortController.signal.aborted
          ) {
            initialHistoryCandleCount = fullHistoryCandleCount;
            timeFrom = fullHistoryTimeFrom;
            consumeHistoryRequestAttempt(requestAttemptBudget);
            data = await historyProvider.fetchHistory({
              autoHandleError,
              followsLatest: true,
              interval: requestedInterval,
              signal: abortController.signal,
              timeFrom,
              timeTo,
              waitOutRateLimit: 'untilAborted',
            });
          }
          if (isCancelled || latestRequestIdRef.current !== requestId) {
            return;
          }
          if (!data) {
            throw new OneKeyLocalError('No candle data is available');
          }
          const points = normalizeKLinePoints(data.points);
          if (!points.length) {
            if (sourceKind === 'market') {
              attemptOutcome = 'empty';
              if (refreshReason !== 'return') {
                break;
              }
            }
            if (sourceKind === 'stock' && !data.points.length) {
              // The stock provider already scanned the empty history windows.
              lastError = new OneKeyLocalError('No candle data is available');
              break;
            }
            throw new OneKeyLocalError('No candle data is available');
          }
          initialData = data;
          initialPoints = points;
          break;
        } catch (error) {
          if (isCancelled || isAbortError(error)) {
            return;
          }
          lastError = error;
          const retryDelay = isTimerRefresh
            ? undefined
            : HISTORY_RETRY_DELAYS[attempt];
          if (retryDelay === undefined) {
            break;
          }
          await waitForHistoryRetry(retryDelay, abortController.signal);
          if (isCancelled || abortController.signal.aborted) {
            return;
          }
        }
      }

      const hasLoadedPointsForRequestedInterval =
        chartDataRef.current?.seriesKey === seriesKey &&
        chartDataRef.current.interval === requestedInterval.value &&
        chartDataRef.current.points.length > 0;
      if (
        !initialData &&
        attemptOutcome === 'empty' &&
        isTimerRefresh &&
        hasLoadedPointsForRequestedInterval
      ) {
        return;
      }
      let isExplicitEmptyResponse =
        !initialData &&
        attemptOutcome === 'empty' &&
        !hasLoadedPointsForRequestedInterval;

      if (isExplicitEmptyResponse && canAutoFallbackInterval) {
        const fallbackIntervals = getTradingViewNativeEmptyIntervalFallbacks({
          interval: requestedInterval.value,
          intervals: supportedIntervals,
        });
        let fallbackError: unknown;
        for (const fallbackInterval of fallbackIntervals) {
          if (
            isCancelled ||
            abortController.signal.aborted ||
            latestRequestIdRef.current !== requestId
          ) {
            return;
          }
          const fallbackCandleCount =
            historyProvider.getHistoryRequestCandleCount(fallbackInterval);
          const fallbackTimeFrom = getHistoryTimeFrom({
            candleCount: fallbackCandleCount,
            intervalSeconds: fallbackInterval.seconds,
            timeTo,
          });
          try {
            consumeHistoryRequestAttempt(requestAttemptBudget);
            const fallbackData = await historyProvider.fetchHistory({
              autoHandleError: false,
              followsLatest: true,
              interval: fallbackInterval,
              signal: abortController.signal,
              timeFrom: fallbackTimeFrom,
              timeTo,
              waitOutRateLimit: 'untilAborted',
            });
            if (
              isCancelled ||
              abortController.signal.aborted ||
              latestRequestIdRef.current !== requestId
            ) {
              return;
            }
            if (!fallbackData) {
              fallbackError ??= new OneKeyLocalError(
                'No candle data is available',
              );
            }
            const fallbackPoints = fallbackData
              ? normalizeKLinePoints(fallbackData.points)
              : [];
            if (fallbackData && fallbackPoints.length > 0) {
              initialData = fallbackData;
              initialPoints = fallbackPoints;
              resolvedInterval = fallbackInterval;
              initialHistoryCandleCount = fallbackCandleCount;
              fullHistoryCandleCount = fallbackCandleCount;
              timeFrom = fallbackTimeFrom;
              fullHistoryTimeFrom = fallbackTimeFrom;
              autoFallbackIntervalRef.current = {
                interval: fallbackInterval.value,
                seriesKey,
              };
              historyCoverageRef.current = {
                gapToleranceIntervals: fixedHyperliquidCandles ? 1 : 2,
                interval: fallbackInterval.value,
                ranges: [],
                seriesKey,
              };
              historyPaginationRef.current = {
                earliestTimestamp: undefined,
                hasMore: true,
                hasMoreAfter: false,
                interval: fallbackInterval.value,
                isLoading: false,
                newerCursorTimestamp: undefined,
                seriesKey,
              };
              break;
            }
          } catch (error) {
            if (isCancelled || isAbortError(error)) {
              return;
            }
            fallbackError ??= error;
          }
        }
        if (!initialData && fallbackError !== undefined) {
          lastError = fallbackError;
          isExplicitEmptyResponse = false;
        }
      }

      if (!initialData || !initialPoints) {
        if (isExplicitEmptyResponse) {
          if (isCancelled || latestRequestIdRef.current !== requestId) {
            return;
          }
          recentCharts.delete(`${seriesKey}:${requestedInterval.value}`);
          setChartData((currentData) =>
            currentData?.seriesKey === seriesKey ? null : currentData,
          );
          setHistoryState((current) =>
            isTimerRefresh &&
            current.seriesKey === seriesKey &&
            current.interval === requestedInterval.value &&
            current.status === 'error'
              ? current
              : {
                  interval: requestedInterval.value,
                  lastUpdatedAt: Date.now(),
                  seriesKey,
                  status: 'empty',
                },
          );
          return;
        }
        const error =
          lastError ?? new OneKeyLocalError('No candle data is available');
        logTradingViewNativeDataError(
          'Failed to fetch native TradingView candle history',
          error,
        );
        rollbackInterval(error);
        return;
      }

      let points = initialPoints;
      const receivedHistoryPointCount = points.length;
      const initialEarliestTimestamp = points[0]?.t;
      const shouldPreloadOlderHistory =
        initialHistoryCandleCount < fullHistoryCandleCount &&
        timeFrom > fullHistoryTimeFrom;
      const pageHasMoreHistory =
        shouldPreloadOlderHistory ||
        historyProvider.hasMoreHistory({
          historySource: initialData.historySource,
          interval: resolvedInterval,
          receivedPointCount: receivedHistoryPointCount,
        });
      const hasMoreHistory = getHasPotentialEarlierHistory({
        earliestTimestamp: initialEarliestTimestamp,
        historyBoundaryTimestamp: getCachedHistoryBoundaryTimestamp(
          getHistoryBoundaryPrefetchCacheKey(seriesKey),
        ),
        historySource: initialData.historySource,
        pageHasMoreHistory,
        sourceKind,
      });
      const pagination = historyPaginationRef.current;
      const shouldRecoverSparseHistory =
        sourceKind === 'market' &&
        (resolvedInterval.value === '1' || resolvedInterval.value === '5') &&
        initialData.historySource !== 'fallback' &&
        !pageHasMoreHistory &&
        pagination.seriesKey === seriesKey &&
        pagination.interval === resolvedInterval.value &&
        pagination.earliestTimestamp === undefined &&
        initialEarliestTimestamp !== undefined;

      addHistoryCoverageRange({
        coverageState: historyCoverageRef.current,
        from: initialEarliestTimestamp,
        interval: resolvedInterval.value,
        intervalSeconds: resolvedInterval.seconds,
        seriesKey,
        to: points[points.length - 1]?.t,
      });
      const currentChartData = chartDataRef.current;
      const currentPoints =
        currentChartData?.seriesKey === seriesKey &&
        currentChartData.interval === resolvedInterval.value
          ? currentChartData.points
          : undefined;
      const latestVisibleRange = visiblePointRangeRef.current;
      const anchorTimestamp =
        currentPoints &&
        latestVisibleRange?.seriesKey === seriesKey &&
        latestVisibleRange.interval === resolvedInterval.value &&
        !latestVisibleRange.followsLive
          ? getVisiblePointAnchorTimestamp({
              points: currentPoints,
              range: latestVisibleRange,
            })
          : undefined;
      const previousLatest = currentPoints?.at(-1)?.t;
      // The chart already compensates for candles appended beyond the old tail.
      const insertedAfterAnchor =
        anchorTimestamp !== undefined &&
        currentPoints &&
        previousLatest !== undefined
          ? countInsertedGapCandles(
              currentPoints,
              points.filter(({ t }) => t < previousLatest),
              realtimePointBufferRef.current,
              anchorTimestamp,
            )
          : 0;
      const realtimeScope = realtimeScopeRef.current;
      if (
        realtimeScope.seriesKey === seriesKey &&
        realtimeScope.interval === resolvedInterval.value &&
        realtimePointBufferRef.current.size > 0
      ) {
        points = candleRevisions
          ? mergeKLinePoints(
              normalizeKLinePoints([
                ...realtimePointBufferRef.current.values(),
              ]),
              points,
              candleRevisions,
            )
          : mergeRealtimePointBuffer(
              points,
              realtimePointBufferRef.current.values(),
            );
        realtimePointBufferRef.current.clear();
      }
      const nextPoints = currentPoints
        ? mergeKLinePoints(currentPoints, points, candleRevisions)
        : points;
      if (
        pagination.seriesKey === seriesKey &&
        pagination.interval === resolvedInterval.value
      ) {
        if (pagination.earliestTimestamp === undefined) {
          pagination.hasMore = hasMoreHistory;
        }
        // A cursor before the first candle has passed windows without candles,
        // which a refresh must not send the next pan back to.
        pagination.earliestTimestamp = Math.min(
          pagination.earliestTimestamp ?? Infinity,
          nextPoints[0].t,
        );
        pagination.hasMoreAfter = false;
        pagination.newerCursorTimestamp = timeTo;
      }
      const nextAutoFallbackRestoreInterval =
        resolvedInterval.value !== requestedInterval.value
          ? preFallbackStoredInterval
          : undefined;
      setChartData((currentData) => {
        const sameChart =
          currentData?.seriesKey === seriesKey &&
          currentData.interval === resolvedInterval.value;
        let mergedPoints = nextPoints;
        if (currentData !== currentChartData) {
          mergedPoints = sameChart
            ? mergeKLinePoints(currentData.points, points, candleRevisions)
            : points;
        }
        if (candleRevisions && sameChart && mergedPoints === currentData.points)
          return currentData;
        return {
          chartPictureVersion: sameChart
            ? currentData.chartPictureVersion + 1
            : 0,
          interval: resolvedInterval.value,
          autoFallbackRestoreInterval: sameChart
            ? currentData.autoFallbackRestoreInterval
            : nextAutoFallbackRestoreInterval,
          seriesKey,
          points: mergedPoints,
        };
      });
      if (anchorTimestamp !== undefined && insertedAfterAnchor > 0) {
        viewportRequestIdRef.current += 1;
        const nextViewportRequest = {
          interval: resolvedInterval.value,
          insertedAfterAnchor,
          preserveVisibleAnchor: true,
          requestId: viewportRequestIdRef.current,
          seriesKey,
          target: {
            kind: 'timestamp' as const,
            timestamp: anchorTimestamp,
          },
        };
        viewportNavigationAnchorRef.current = nextViewportRequest;
        setScopedViewportRequest(nextViewportRequest);
      }
      setHistoryState({
        interval: resolvedInterval.value,
        lastUpdatedAt: Date.now(),
        seriesKey,
        status: 'ready',
      });

      if (resolvedInterval.value !== requestedInterval.value) {
        skipNextRequestRef.current = {
          interval: resolvedInterval.value,
          seriesKey,
          ...(shouldRecoverSparseHistory &&
          initialEarliestTimestamp !== undefined
            ? {
                sparseRecovery: {
                  autoHandleError,
                  initialEarliestTimestamp,
                  receivedHistoryPointCount,
                  resolvedInterval,
                },
              }
            : {}),
        };
        setActiveInterval(resolvedInterval.value);
        return;
      }

      if (
        shouldPreloadOlderHistory &&
        initialEarliestTimestamp !== undefined &&
        initialEarliestTimestamp > fullHistoryTimeFrom
      ) {
        // Paint the latest candles first, then restore the full indicator warmup and history window.
        pagination.abortController = abortController;
        pagination.isLoading = true;
        try {
          const olderData = await fetchRequiredHistoryPage({
            historyProvider,
            request: {
              autoHandleError,
              interval: resolvedInterval,
              signal: abortController.signal,
              timeFrom: fullHistoryTimeFrom,
              timeTo: initialEarliestTimestamp - 1,
            },
            requestAttemptBudget,
            unavailableMessage:
              'No indicator warmup history response is available',
          });
          if (
            isCancelled ||
            latestRequestIdRef.current !== requestId ||
            historyPaginationRef.current !== pagination
          ) {
            return;
          }
          const olderPoints = normalizeKLinePoints(olderData.points);
          if (olderPoints.length) {
            addHistoryCoverageRange({
              coverageState: historyCoverageRef.current,
              from: olderPoints[0]?.t,
              interval: resolvedInterval.value,
              intervalSeconds: resolvedInterval.seconds,
              seriesKey,
              to: olderPoints[olderPoints.length - 1]?.t,
            });
            pagination.earliestTimestamp = olderPoints[0]?.t;
            setChartData((currentData) =>
              mergeScopedChartDataPoints({
                currentData,
                interval: resolvedInterval.value,
                points: olderPoints,
                revisions: candleRevisions,
                seriesKey,
              }),
            );
          }
          pagination.hasMore = historyProvider.hasMoreHistory({
            interval: resolvedInterval,
            receivedPointCount: receivedHistoryPointCount + olderPoints.length,
          });
        } catch (error) {
          if (
            !isCancelled &&
            !abortController.signal.aborted &&
            latestRequestIdRef.current === requestId &&
            !isAbortError(error)
          ) {
            logTradingViewNativeDataError(
              'Failed to load native TradingView indicator warmup history',
              error,
            );
            // Optional older history must not change current-candle health.
            // Pagination stays retryable after the loading lock is released.
          }
        } finally {
          finishHistoryPage(pagination, abortController);
        }
        return;
      }

      if (
        !shouldRecoverSparseHistory ||
        initialEarliestTimestamp === undefined
      ) {
        return;
      }

      await runSparseHistoryRecovery({
        abortController,
        autoHandleError,
        initialEarliestTimestamp,
        isCancelled: () => isCancelled,
        pagination,
        receivedHistoryPointCount,
        requestAttemptBudget,
        requestId,
        resolvedInterval,
      });
    };
    void fetchHistory().finally(() => {
      if (initialHistoryAbortControllerRef.current === abortController) {
        initialHistoryAbortControllerRef.current = null;
      }
    });

    return () => {
      isCancelled = true;
      abortController.abort();
      if (initialHistoryAbortControllerRef.current === abortController) {
        initialHistoryAbortControllerRef.current = null;
      }
    };
  }, [
    activeInterval,
    finishHistoryPage,
    fixedHyperliquidCandles,
    historyProvider,
    historyRefreshRevision,
    intervalStorageNamespace,
    candleRevisions,
    providerIsReady,
    seriesKey,
    setActiveInterval,
    sourceKind,
    supportedIntervals,
  ]);

  const dataState = useMemo(
    () =>
      getDataState({
        hasPoints: Boolean(visibleChartData?.points.length),
        historyState:
          historyState.seriesKey === seriesKey
            ? historyState
            : { interval: activeInterval, seriesKey, status: 'idle' },
        isVisible,
        providerIsReady,
        realtimeState:
          realtimeState.seriesKey === seriesKey
            ? realtimeState
            : { interval: activeInterval, seriesKey, status: 'idle' },
        supportsRealtime: supportsRealtime && !isShowingRecentChartData,
      }),
    [
      activeInterval,
      historyState,
      isVisible,
      isShowingRecentChartData,
      providerIsReady,
      realtimeState,
      seriesKey,
      supportsRealtime,
      visibleChartData?.points.length,
    ],
  );
  const viewportRequest =
    scopedViewportRequest?.seriesKey === seriesKey &&
    scopedViewportRequest.interval === visibleChartData?.interval
      ? scopedViewportRequest
      : null;
  const calendarAvailableTimeRange = useMemo(
    () =>
      historyBoundaryAvailableTimeRange?.seriesKey === seriesKey
        ? {
            from: historyBoundaryAvailableTimeRange.from,
          }
        : undefined,
    [
      historyBoundaryAvailableTimeRange?.from,
      historyBoundaryAvailableTimeRange?.seriesKey,
      seriesKey,
    ],
  );
  return {
    calendarAvailableTimeRange,
    candleIntervalSeconds: displayedInterval.seconds,
    // Kept candles sit in the time buckets of the history they came from.
    candleTimeMode:
      isShowingRecentChartData && recentChart
        ? recentChart.candleTimeMode
        : providerCandleTimeMode,
    chartType: getTradingViewNativeChartType({
      hasSingleValueHistory: isSingleValueHistoryClassification(
        // Kept candles are drawn as the history they came from was.
        isShowingRecentChartData
          ? recentChart?.historyPointType
          : visibleHistoryPointTypeScopes?.get(
              getHistoryPointTypeScopeKey(
                visibleChartData?.seriesKey ?? seriesKey,
                visibleChartData?.interval ?? activeInterval,
              ),
            ),
      ),
      pointCount: visibleChartData?.points.length ?? 0,
    }),
    chartPictureVersion: visibleChartData?.chartPictureVersion ?? 0,
    dataProviderKey: seriesKey,
    // The interval of `points`, which lags `intervalConfig.activeInterval`
    // while a switch loads.
    displayedInterval,
    loadDrawingHistory,
    dataState,
    getVisibleTimeRange,
    handleHistoryBoundaryPrefetch,
    handleIntervalChange,
    handleRetry,
    handleViewportTargetChange,
    handleViewportRequestApplied,
    handleVisiblePointRangeChange,
    intervalConfig,
    // `points` are the candles kept from the last time this chart was open,
    // and the history that replaces them has not arrived.
    isShowingRecentChartData,
    isSwitchingInterval,
    points: visibleChartData?.points ?? [],
    viewportRequest,
  };
}
