import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import {
  createRealtimePricePoint,
  isAbortError,
  mergeKLinePoints,
  mergeRealtimePoint,
  normalizeKLinePoints,
  retryHistoryRequest,
} from '../data/kLinePoints';
import { createTradingViewNativeDataProvider } from '../data/providers/createTradingViewNativeDataProvider';
import {
  getHyperliquidCalendarBucketStart,
  isHyperliquidCalendarInterval,
} from '../data/providers/hyperliquid/hyperliquidCandleUtils';
import { logTradingViewNativeDataError } from '../data/tradingViewNativeDataLogger';
import { getTradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

import type {
  ITradingViewNativeDataProvider,
  ITradingViewNativeRateLimitRetries,
  ITradingViewNativeRealtimeSubscription,
  ITradingViewNativeRealtimeUpdate,
} from '../data/providers/types';
import type {
  ITradingViewNativeChartInterval,
  ITradingViewNativeKLineInterval,
} from '../data/tradingViewNativeIntervals';
import type { ITradingViewNativeSource } from '../types';

export type ITradingViewNativeCompareSeriesStatus =
  | 'idle'
  | 'loading'
  // A read failed and is sent again; an error once none is left to send.
  | 'retrying'
  | 'ready'
  | 'error';

export interface ITradingViewNativeCompareSeriesSnapshot {
  points: IMarketTokenKLineDataPoint[];
  status: ITradingViewNativeCompareSeriesStatus;
  /**
   * Stretches between the first and the last candle that no history read
   * has covered, e.g. the time before live candles that went on while a
   * reload failed: what the symbol did there is not known yet.
   */
  unloadedRanges: readonly ITimeRange[];
}

/** A stretch of the main series the compared symbol has to cover. */
export interface ITradingViewNativeCompareTimeBlock {
  from: number;
  to: number;
}

interface ITimeRange {
  from: number;
  to: number;
}

interface IBufferedRealtimePoint {
  point: IMarketTokenKLineDataPoint;
  // The loader's sequence when the candle came in.
  sequence: number;
}

interface IIntervalState {
  abortController: AbortController;
  covered: ITimeRange[];
  interval: ITradingViewNativeKLineInterval;
  // Blocks asked for last; filled one request at a time.
  blocks: ITradingViewNativeCompareTimeBlock[];
  // A page failed; a heal goes on from it.
  fillFailed: boolean;
  isFilling: boolean;
  // The read of the latest candles failed and is sent again.
  isRetrying: boolean;
  latest: 'idle' | 'loading' | 'loaded' | 'failed';
  // Start of the live candles shown before a read first got through; no read
  // has covered the time from there.
  liveFrom: number | null;
  points: IMarketTokenKLineDataPoint[];
  // Live candles by start time, laid over history read before they came.
  realtimeBuffer: Map<number, IBufferedRealtimePoint>;
}

interface IRealtimeState {
  abortController: AbortController;
  // The subscription could not start; a heal starts it again.
  failed: boolean;
  interval: ITradingViewNativeKLineInterval;
  lastPointAt: number;
  // The interval streamed; candles of another one only give their close.
  liveInterval: ITradingViewNativeKLineInterval;
  // Start of the newest such candle taken for its close.
  closeFrom: number;
  subscription: ITradingViewNativeRealtimeSubscription | null;
}

// Main series often jump in time after a go-to-date; only cover the blocks
// they have, not the gap between them.
const BLOCK_GAP_INTERVAL_COUNT = 100;
const MAX_PAGES_PER_FILL = 20;
const MAX_REALTIME_BUFFER_CANDLES = 160;
const REALTIME_STALE_THRESHOLD = 60_000;
const COMPARE_PAGE_CANDLE_COUNT_FALLBACK = 300;

let compareSubscriberSequence = 0;

/** Stretches of the main series, split where it jumps in time. */
export function getTradingViewNativeCompareTimeBlocks({
  candleIntervalSeconds,
  points,
}: {
  candleIntervalSeconds: number;
  points: readonly Pick<IMarketTokenKLineDataPoint, 't'>[];
}): ITradingViewNativeCompareTimeBlock[] {
  if (!points.length || candleIntervalSeconds <= 0) {
    return [];
  }
  const blocks: ITradingViewNativeCompareTimeBlock[] = [];
  let blockStart = points[0].t;
  let previous = points[0].t;
  for (let index = 1; index < points.length; index += 1) {
    const time = points[index].t;
    if (time - previous > candleIntervalSeconds * BLOCK_GAP_INTERVAL_COUNT) {
      blocks.push({ from: blockStart, to: previous + candleIntervalSeconds });
      blockStart = time;
    }
    previous = time;
  }
  blocks.push({ from: blockStart, to: previous + candleIntervalSeconds });
  return blocks;
}

function addCoveredRange(ranges: ITimeRange[], range: ITimeRange) {
  const merged = [...ranges, range].toSorted((a, b) => a.from - b.from);
  const result: ITimeRange[] = [];
  for (const current of merged) {
    const last = result[result.length - 1];
    if (last && current.from <= last.to) {
      last.to = Math.max(last.to, current.to);
    } else {
      result.push({ ...current });
    }
  }
  return result;
}

/** The parts of `range` no covered range holds, newest first. */
export function getTradingViewNativeCompareMissingRanges(
  covered: readonly ITimeRange[],
  range: ITimeRange,
): ITimeRange[] {
  const missing: ITimeRange[] = [];
  let cursor = range.from;
  for (const part of covered.toSorted((a, b) => a.from - b.from)) {
    if (part.to <= cursor) {
      // eslint-disable-next-line no-continue
      continue;
    }
    if (part.from >= range.to) {
      break;
    }
    if (part.from > cursor) {
      missing.push({ from: cursor, to: Math.min(part.from, range.to) });
    }
    cursor = Math.max(cursor, part.to);
    if (cursor >= range.to) {
      break;
    }
  }
  if (cursor < range.to) {
    missing.push({ from: cursor, to: range.to });
  }
  return missing.toReversed();
}

function isCandleUpdate(
  point: ITradingViewNativeRealtimeUpdate,
): point is IMarketTokenKLineDataPoint {
  return 'o' in point && 'c' in point;
}

/**
 * Loads and keeps up to date one compared symbol's candles, per interval:
 * the latest ones first, then whatever the main series has loaded besides,
 * and live candles while subscribed. Lives outside React so a chart can keep
 * any number of them and drop them as symbols go.
 */
export class TradingViewNativeCompareSeriesLoader {
  readonly key: string;

  private readonly provider: ITradingViewNativeDataProvider;

  // Hyperliquid streams through its history provider; a market token
  // through a websocket instance of its own, as the main series does.
  private readonly realtimeProvider: ITradingViewNativeDataProvider | null;

  // Hyperliquid builds a live week or month from its days after reading the
  // period's earlier days, so it stops while history reads fail. A compared
  // symbol only needs the close, which the latest day's close is.
  private readonly streamsDaysForCalendar: boolean;

  private readonly rateLimitRetries: ITradingViewNativeRateLimitRetries = {
    used: 0,
  };

  private readonly subscriberId: string;

  private readonly intervals = new Map<
    ITradingViewNativeChartInterval,
    IIntervalState
  >();

  private readonly listeners = new Set<() => void>();

  private realtime: IRealtimeState | null = null;

  // Orders history reads and live candles: a candle that came in after a
  // read started is newer than what the read returns.
  private sequence = 0;

  private disposed = false;

  constructor(source: ITradingViewNativeSource, key: string) {
    this.key = key;
    this.provider = createTradingViewNativeDataProvider(
      source.kind === 'market'
        ? {
            ...source,
            realtime: 'disabled',
            symbol: source.tokenAddress.trim() ? '' : source.symbol,
          }
        : source,
    );
    if (source.kind === 'hyperliquid') {
      this.realtimeProvider = this.provider;
    } else if (source.kind === 'market' && source.realtime === 'websocket') {
      this.realtimeProvider = createTradingViewNativeDataProvider(source);
    } else {
      this.realtimeProvider = null;
    }
    this.streamsDaysForCalendar = source.kind === 'hyperliquid';
    compareSubscriberSequence += 1;
    this.subscriberId = `trading-view-native-compare-${compareSubscriberSequence}`;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(
    interval: ITradingViewNativeChartInterval,
  ): ITradingViewNativeCompareSeriesSnapshot {
    const state = this.intervals.get(interval);
    if (!state) {
      return { points: [], status: 'idle', unloadedRanges: [] };
    }
    let status: ITradingViewNativeCompareSeriesStatus = 'ready';
    if (state.latest === 'failed') {
      status = 'error';
    } else if (state.latest !== 'loaded') {
      status = state.isRetrying ? 'retrying' : 'loading';
    }
    const { covered, liveFrom, points } = state;
    return {
      points,
      status,
      unloadedRanges:
        points.length > 1
          ? getTradingViewNativeCompareMissingRanges(covered, {
              // A feed can send a candle from before the time asked for, e.g.
              // a sparse token's last one, and nothing between the two. Live
              // candles shown while the first read failed are no such candle.
              from: Math.max(
                points[0].t,
                Math.min(
                  covered[0]?.from ?? points[0].t,
                  liveFrom ?? Number.POSITIVE_INFINITY,
                ),
              ),
              to: points[points.length - 1].t,
            })
          : [],
    };
  }

  /** Loads the interval's latest candles and the blocks the main series has. */
  sync({
    blocks,
    interval,
  }: {
    blocks: ITradingViewNativeCompareTimeBlock[];
    interval: ITradingViewNativeKLineInterval;
  }) {
    if (this.disposed || !this.provider.isReady) {
      return;
    }
    const state = this.getIntervalState(interval);
    state.blocks = blocks;
    if (state.latest === 'idle' || state.latest === 'failed') {
      void this.loadLatest(state);
      return;
    }
    if (state.latest === 'loaded') {
      void this.fill(state);
    }
  }

  /** Reloads the latest candles of every interval, e.g. on coming back. */
  refreshLatest() {
    this.intervals.forEach((state) => {
      if (state.latest === 'loaded' || state.latest === 'failed') {
        void this.loadLatest(state);
      }
    });
  }

  /** Live candles of `interval`, or none. */
  setRealtimeInterval(interval: ITradingViewNativeKLineInterval | null) {
    if (this.disposed) {
      return;
    }
    if (this.realtime && this.realtime.interval.value === interval?.value) {
      return;
    }
    this.startRealtime(interval);
  }

  /**
   * Picks up what failed for `interval`, the one on the chart: its latest
   * candles, the page a fill stopped at, and a live subscription that could
   * not start or has gone quiet.
   */
  heal(interval: ITradingViewNativeKLineInterval) {
    if (this.disposed) {
      return;
    }
    const state = this.intervals.get(interval.value);
    if (state?.latest === 'failed') {
      void this.loadLatest(state);
    } else if (state?.latest === 'loaded' && state.fillFailed) {
      void this.fill(state);
    }
    const realtime = this.realtime;
    if (!realtime) {
      return;
    }
    const isQuiet =
      Date.now() - realtime.lastPointAt >= REALTIME_STALE_THRESHOLD;
    if (realtime.failed || (isQuiet && !realtime.subscription)) {
      this.startRealtime(realtime.interval);
      return;
    }
    if (!isQuiet || !realtime.subscription) {
      return;
    }
    realtime.lastPointAt = Date.now();
    void realtime.subscription.ensure().catch((error: unknown) => {
      logTradingViewNativeDataError('compare realtime ensure', error);
    });
  }

  dispose() {
    this.disposed = true;
    this.stopRealtime();
    this.intervals.forEach((state) => state.abortController.abort());
    this.intervals.clear();
    this.listeners.clear();
  }

  private startRealtime(interval: ITradingViewNativeKLineInterval | null) {
    this.stopRealtime();
    const realtimeProvider = this.realtimeProvider;
    if (
      !interval ||
      !realtimeProvider?.isReady ||
      !realtimeProvider.supportsRealtime
    ) {
      return;
    }
    const abortController = new AbortController();
    let liveInterval =
      (realtimeProvider.realtimeInterval &&
        getTradingViewNativeKLineInterval(realtimeProvider.realtimeInterval)) ||
      interval;
    if (
      this.streamsDaysForCalendar &&
      isHyperliquidCalendarInterval(interval.hyperliquidValue)
    ) {
      liveInterval = getTradingViewNativeKLineInterval('1D') ?? liveInterval;
    }
    const realtime: IRealtimeState = {
      abortController,
      closeFrom: 0,
      failed: false,
      interval,
      lastPointAt: Date.now(),
      liveInterval,
      subscription: null,
    };
    this.realtime = realtime;
    void realtimeProvider
      .subscribeRealtime({
        getActiveInterval: () => interval,
        interval: liveInterval,
        onPoint: (point) => this.handleRealtimePoint(realtime, point),
        rateLimitRetries: this.rateLimitRetries,
        signal: abortController.signal,
        subscriberId: this.subscriberId,
      })
      .then((subscription) => {
        if (abortController.signal.aborted || this.realtime !== realtime) {
          void subscription?.unsubscribe();
          return;
        }
        realtime.subscription = subscription;
      })
      .catch((error: unknown) => {
        if (abortController.signal.aborted || isAbortError(error)) {
          return;
        }
        logTradingViewNativeDataError('compare realtime subscription', error);
        realtime.failed = true;
      });
  }

  private stopRealtime() {
    const realtime = this.realtime;
    if (!realtime) {
      return;
    }
    this.realtime = null;
    realtime.abortController.abort();
    void realtime.subscription?.unsubscribe().catch(() => undefined);
  }

  private emit() {
    this.listeners.forEach((listener) => listener());
  }

  private getIntervalState(interval: ITradingViewNativeKLineInterval) {
    let state = this.intervals.get(interval.value);
    if (!state) {
      state = {
        abortController: new AbortController(),
        blocks: [],
        covered: [],
        fillFailed: false,
        interval,
        isFilling: false,
        isRetrying: false,
        latest: 'idle',
        liveFrom: null,
        points: [],
        realtimeBuffer: new Map(),
      };
      this.intervals.set(interval.value, state);
    }
    return state;
  }

  private nextSequence() {
    this.sequence += 1;
    return this.sequence;
  }

  /** A page of history and the sequence its last send started at. */
  private async fetchPage({
    followsLatest,
    interval,
    onRetryWait,
    signal,
    timeFrom,
    timeTo,
  }: {
    followsLatest?: boolean;
    interval: ITradingViewNativeKLineInterval;
    /** A send failed, e.g. on a rate limit, and the next one waits. */
    onRetryWait?: () => void;
    signal: AbortSignal;
    timeFrom: number;
    timeTo: number;
  }) {
    let readSequence = 0;
    const startRead = () => {
      readSequence = this.nextSequence();
    };
    const response = await retryHistoryRequest({
      beforeAttempt: startRead,
      beforeRetry: onRetryWait,
      request: () =>
        this.provider.fetchHistory({
          allowEarlierHistory: false,
          followsLatest,
          interval,
          onRateLimitRetry: startRead,
          onRateLimitWait: onRetryWait,
          rateLimitRetries: this.rateLimitRetries,
          signal,
          timeFrom,
          timeTo,
        }),
      signal,
    });
    return { readSequence, response };
  }

  private mergePoints(
    state: IIntervalState,
    incoming: IMarketTokenKLineDataPoint[],
    readSequence: number,
  ) {
    if (!incoming.length) {
      return;
    }
    // Only the live candles that came in after the read are newer than it;
    // older ones, e.g. from before the page was hidden, lost to it.
    const newerLivePoints: IMarketTokenKLineDataPoint[] = [];
    state.realtimeBuffer.forEach(({ point, sequence }) => {
      if (sequence > readSequence) {
        newerLivePoints.push(point);
      }
    });
    state.points = mergeKLinePoints(
      mergeKLinePoints(state.points, incoming),
      newerLivePoints,
    );
  }

  private async loadLatest(state: IIntervalState) {
    if (state.latest === 'loading') {
      return;
    }
    state.latest = 'loading';
    state.isRetrying = false;
    this.emit();
    const { interval } = state;
    const { signal } = state.abortController;
    const candleCount =
      this.provider.getInitialHistoryRequestCandleCount?.(interval) ??
      this.provider.getHistoryRequestCandleCount(interval);
    const timeTo = Math.floor(Date.now() / 1000);
    const timeFrom = Math.max(timeTo - candleCount * interval.seconds, 0);
    try {
      const { readSequence, response } = await this.fetchPage({
        followsLatest: true,
        interval,
        onRetryWait: () => {
          state.isRetrying = true;
          this.emit();
        },
        signal,
        timeFrom,
        timeTo,
      });
      if (signal.aborted || this.disposed) {
        return;
      }
      if (!state.covered.length && state.points.length) {
        // The first read to get through; all shown so far is live candles.
        state.liveFrom = state.points[0].t;
      }
      this.mergePoints(
        state,
        normalizeKLinePoints(response?.points ?? []),
        readSequence,
      );
      state.covered = addCoveredRange(
        state.covered,
        // A fallback feed has everything it will ever give in one page.
        response?.historySource === 'fallback'
          ? { from: 0, to: timeTo }
          : { from: timeFrom, to: timeTo },
      );
      state.latest = 'loaded';
      this.emit();
      void this.fill(state);
    } catch (error) {
      if (signal.aborted || this.disposed || isAbortError(error)) {
        return;
      }
      state.latest = 'failed';
      if (!state.points.length) {
        // The live candles held back for this read are all there is.
        state.points = normalizeKLinePoints(
          Array.from(state.realtimeBuffer.values(), ({ point }) => point),
        );
      }
      // Logged after that, so the log tells what the chart was left with:
      // a reload keeps its history; a first read shows live candles or none.
      const stage = state.covered.length ? 'reload' : 'first read';
      logTradingViewNativeDataError(
        `compare latest history (${stage}, points: ${state.points.length})`,
        error,
      );
      this.emit();
    }
  }

  // Covers the blocks the main series has, newest first, one page at a time.
  private async fill(state: IIntervalState) {
    if (state.isFilling || state.latest !== 'loaded') {
      return;
    }
    state.isFilling = true;
    state.fillFailed = false;
    const { interval } = state;
    const { signal } = state.abortController;
    const pageCandleCount =
      this.provider.getHistoryRequestCandleCount(interval) ||
      COMPARE_PAGE_CANDLE_COUNT_FALLBACK;
    let pageCount = 0;
    try {
      while (pageCount < MAX_PAGES_PER_FILL && !signal.aborted) {
        const nowSeconds = Math.floor(Date.now() / 1000);
        const missing = state.blocks
          .toReversed()
          .flatMap((block) =>
            getTradingViewNativeCompareMissingRanges(state.covered, {
              // Feeds can leave out the candle at `timeFrom`.
              from: Math.max(block.from - interval.seconds, 0),
              to: Math.min(block.to + interval.seconds, nowSeconds),
            }),
          )
          .filter((range) => range.to > range.from);
        const range = missing[0];
        if (!range) {
          break;
        }
        const timeFrom = Math.max(
          range.from,
          range.to - pageCandleCount * interval.seconds,
        );
        const { readSequence, response } = await this.fetchPage({
          interval,
          signal,
          timeFrom,
          timeTo: range.to,
        });
        pageCount += 1;
        if (signal.aborted || this.disposed) {
          return;
        }
        const points = normalizeKLinePoints(response?.points ?? []);
        this.mergePoints(state, points, readSequence);
        let coveredFrom = timeFrom;
        if (response?.historySource === 'fallback') {
          coveredFrom = 0;
        } else if (
          points.length &&
          this.provider.hasMoreHistory({
            historySource: response?.historySource,
            interval,
            receivedPointCount: points.length,
          }) &&
          points[0].t > timeFrom
        ) {
          // The page stopped short of `timeFrom`; go on from its first candle.
          coveredFrom = points[0].t;
        }
        state.covered = addCoveredRange(state.covered, {
          from: coveredFrom,
          to: range.to,
        });
        this.emit();
      }
    } catch (error) {
      if (!signal.aborted && !this.disposed && !isAbortError(error)) {
        logTradingViewNativeDataError('compare history page', error);
        state.fillFailed = true;
      }
    } finally {
      state.isFilling = false;
    }
  }

  private handleRealtimePoint(
    realtime: IRealtimeState,
    update: ITradingViewNativeRealtimeUpdate,
  ) {
    if (this.realtime !== realtime || this.disposed) {
      return;
    }
    realtime.lastPointAt = Date.now();
    const state = this.intervals.get(realtime.interval.value);
    if (!state) {
      return;
    }
    let point: IMarketTokenKLineDataPoint | undefined;
    if (isCandleUpdate(update)) {
      // Candles of another interval (a provider's own live interval, or the
      // days of a Hyperliquid week or month) are only good for their close.
      point =
        realtime.liveInterval.value === realtime.interval.value
          ? update
          : undefined;
      if (!point) {
        // Only the newest of them holds the close: an older one, e.g. a late
        // update of the day before, would set it back.
        if (update.t < realtime.closeFrom) {
          return;
        }
        realtime.closeFrom = update.t;
        const latestPoint = state.points[state.points.length - 1];
        const calendarInterval = realtime.interval.hyperliquidValue;
        if (latestPoint) {
          point = createRealtimePricePoint({
            candleTimeMode: this.provider.getCandleTimeMode?.() ?? 'calendar',
            interval: realtime.interval,
            latestPoint,
            price: update.c,
            timestamp: update.t,
          });
        } else if (
          this.streamsDaysForCalendar &&
          isHyperliquidCalendarInterval(calendarInterval)
        ) {
          // With no history yet, e.g. before a new pair's first trade, the
          // day's own week or month holds its close.
          point = {
            c: update.c,
            h: update.c,
            l: update.c,
            o: update.c,
            t: getHyperliquidCalendarBucketStart(update.t, calendarInterval),
            v: 0,
          };
        }
      }
    } else {
      const latestPoint = state.points[state.points.length - 1];
      point = latestPoint
        ? createRealtimePricePoint({
            candleTimeMode: this.provider.getCandleTimeMode?.() ?? 'calendar',
            interval: realtime.interval,
            latestPoint,
            price: update.price,
            timestamp: update.t,
          })
        : undefined;
    }
    if (!point) {
      return;
    }
    state.realtimeBuffer.set(point.t, {
      point,
      sequence: this.nextSequence(),
    });
    if (state.realtimeBuffer.size > MAX_REALTIME_BUFFER_CANDLES) {
      const oldest = Math.min(...state.realtimeBuffer.keys());
      state.realtimeBuffer.delete(oldest);
    }
    // Only the first read, with no history yet, holds live candles back: it
    // lays them over what it returns. Once there is history they go on at
    // once, also while a reload is on its way or keeps failing, so the line
    // follows the live feed; the stretch no read has covered stays unloaded.
    if (!state.points.length && state.latest === 'loading') {
      return;
    }
    const { points } = mergeRealtimePoint(state.points, point);
    if (points !== state.points) {
      state.points = points;
      this.emit();
    }
  }
}
