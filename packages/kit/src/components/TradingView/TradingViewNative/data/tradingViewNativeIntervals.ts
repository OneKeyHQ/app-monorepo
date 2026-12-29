import {
  TRADING_VIEW_NATIVE_CANDLE_STEP,
  TRADING_VIEW_NATIVE_MIN_ZOOM_SCALE,
} from '../chartConstants';

import type { IHyperliquidCandleInterval } from './providers/hyperliquid/hyperliquidCandleUtils';
import type { ITradingViewIntervalOption } from '../../TradingViewChartControls/types';

export type ITradingViewNativeChartInterval =
  | '1'
  | '5'
  | '15'
  | '30'
  | '60'
  | '240'
  | '1D'
  | '1W'
  | '1M';

export interface ITradingViewNativeKLineInterval extends ITradingViewIntervalOption {
  value: ITradingViewNativeChartInterval;
  seconds: number;
  marketWsValue: string;
  hyperliquidValue: IHyperliquidCandleInterval;
}

export const DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL: ITradingViewNativeChartInterval =
  '60';

export const TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT = 198;

export const TRADING_VIEW_NATIVE_KLINE_INTERVALS: ITradingViewNativeKLineInterval[] =
  [
    {
      label: '1m',
      value: '1',
      seconds: 60,
      marketWsValue: '1m',
      hyperliquidValue: '1m',
    },
    {
      label: '5m',
      value: '5',
      seconds: 5 * 60,
      marketWsValue: '5m',
      hyperliquidValue: '5m',
    },
    {
      label: '15m',
      value: '15',
      seconds: 15 * 60,
      marketWsValue: '15m',
      hyperliquidValue: '15m',
    },
    {
      label: '30m',
      value: '30',
      seconds: 30 * 60,
      marketWsValue: '30m',
      hyperliquidValue: '30m',
    },
    {
      label: '1H',
      value: '60',
      seconds: 60 * 60,
      marketWsValue: '1H',
      hyperliquidValue: '1h',
    },
    {
      label: '4H',
      value: '240',
      seconds: 4 * 60 * 60,
      marketWsValue: '4H',
      hyperliquidValue: '4h',
    },
    {
      label: '1D',
      value: '1D',
      seconds: 24 * 60 * 60,
      marketWsValue: '1D',
      hyperliquidValue: '1d',
    },
    {
      label: '1W',
      value: '1W',
      seconds: 7 * 24 * 60 * 60,
      marketWsValue: '1W',
      hyperliquidValue: '1w',
    },
    {
      label: '1M',
      value: '1M',
      seconds: 30 * 24 * 60 * 60,
      marketWsValue: '1M',
      hyperliquidValue: '1M',
    },
  ];

export const TRADING_VIEW_NATIVE_STOCK_KLINE_INTERVALS =
  TRADING_VIEW_NATIVE_KLINE_INTERVALS.filter(
    (interval) => interval.value !== '1W' && interval.value !== '1M',
  );

export function getTradingViewNativeKLineInterval(
  interval: string,
): ITradingViewNativeKLineInterval | undefined {
  return TRADING_VIEW_NATIVE_KLINE_INTERVALS.find(
    (option) => option.value === interval,
  );
}

/**
 * Candidate intervals to probe when a Market token's initial Pro interval has
 * no candles. Expands rightward up to `1D` (matching OK-54443); if the initial
 * preference is already coarser than `1D` (e.g. `1W` / `1M` on a new token),
 * steps leftward so a valid interval can still be found.
 */
export function getTradingViewNativeEmptyIntervalFallbacks({
  interval,
  intervals = TRADING_VIEW_NATIVE_KLINE_INTERVALS,
  maxRightwardInterval = '1D',
}: {
  interval: ITradingViewNativeChartInterval;
  intervals?: readonly ITradingViewNativeKLineInterval[];
  maxRightwardInterval?: ITradingViewNativeChartInterval;
}): ITradingViewNativeKLineInterval[] {
  const startIndex = intervals.findIndex((option) => option.value === interval);
  if (startIndex < 0) {
    return [];
  }
  const maxRightIndex = intervals.findIndex(
    (option) => option.value === maxRightwardInterval,
  );
  const effectiveMaxRightIndex =
    maxRightIndex >= 0 ? maxRightIndex : intervals.length - 1;
  if (startIndex < effectiveMaxRightIndex) {
    return intervals.slice(startIndex + 1, effectiveMaxRightIndex + 1);
  }
  if (startIndex > effectiveMaxRightIndex) {
    return intervals.slice(0, startIndex).toReversed();
  }
  return [];
}

const TIME_RANGE_DURATION_SECONDS = {
  day: 24 * 60 * 60,
  month: 30 * 24 * 60 * 60,
  year: 365 * 24 * 60 * 60,
};

const DEFAULT_GO_TO_DATE_VISIBLE_RANGE_SECONDS =
  7 * TIME_RANGE_DURATION_SECONDS.day;

export function buildTradingViewNativeGoToDateTimeRange({
  timestamp,
  visibleRange,
}: {
  timestamp: number;
  visibleRange?: {
    from: number;
    to: number;
  };
}) {
  const visibleRangeSpan =
    visibleRange &&
    Number.isFinite(visibleRange.from) &&
    Number.isFinite(visibleRange.to)
      ? Math.max(
          visibleRange.to - visibleRange.from,
          DEFAULT_GO_TO_DATE_VISIBLE_RANGE_SECONDS,
        )
      : DEFAULT_GO_TO_DATE_VISIBLE_RANGE_SECONDS;
  const halfRangeSpan = Math.floor(visibleRangeSpan / 2);

  return {
    from: timestamp - halfRangeSpan,
    to: timestamp + halfRangeSpan,
  };
}

/**
 * The range the calendar's time range opens on: the open times of the first
 * and last candle in view. `visibleRange.to` is the last candle's close, which
 * on a daily chart already reads as the next day.
 */
export function buildTradingViewNativeCalendarInitialTimeRange({
  interval,
  visibleRange,
}: {
  interval: string;
  visibleRange?: {
    from: number;
    to: number;
  };
}) {
  const intervalSeconds = getTradingViewNativeKLineInterval(interval)?.seconds;
  if (
    !visibleRange ||
    intervalSeconds === undefined ||
    !Number.isFinite(visibleRange.from) ||
    !Number.isFinite(visibleRange.to)
  ) {
    return undefined;
  }
  const to = visibleRange.to - intervalSeconds;
  return to >= visibleRange.from ? { from: visibleRange.from, to } : undefined;
}

export function getTradingViewNativeKLineIntervalForTimeRange({
  chartWidth,
  currentInterval,
  intervals = TRADING_VIEW_NATIVE_KLINE_INTERVALS,
  from,
  to,
}: {
  chartWidth?: number;
  currentInterval: string;
  intervals?: ITradingViewNativeKLineInterval[];
  from: number;
  to: number;
}) {
  const currentIntervalConfig =
    intervals.find((interval) => interval.value === currentInterval) ??
    TRADING_VIEW_NATIVE_KLINE_INTERVALS[4];
  const rangeSeconds = to - from;
  if (!Number.isFinite(rangeSeconds) || rangeSeconds <= 0) {
    return currentIntervalConfig;
  }

  let adaptiveInterval: ITradingViewNativeChartInterval;
  if (rangeSeconds <= TIME_RANGE_DURATION_SECONDS.day) {
    adaptiveInterval = '1';
  } else if (rangeSeconds <= 5 * TIME_RANGE_DURATION_SECONDS.day) {
    adaptiveInterval = '15';
  } else if (rangeSeconds <= TIME_RANGE_DURATION_SECONDS.month) {
    adaptiveInterval = '60';
  } else if (rangeSeconds <= 3 * TIME_RANGE_DURATION_SECONDS.month) {
    adaptiveInterval = '240';
  } else if (rangeSeconds <= TIME_RANGE_DURATION_SECONDS.year) {
    adaptiveInterval = '1D';
  } else if (rangeSeconds <= 3 * TIME_RANGE_DURATION_SECONDS.year) {
    adaptiveInterval = '1W';
  } else {
    adaptiveInterval = '1M';
  }
  const adaptiveIntervalConfig =
    getTradingViewNativeKLineInterval(adaptiveInterval) ??
    currentIntervalConfig;
  const minimumSeconds = Math.max(
    currentIntervalConfig.seconds,
    adaptiveIntervalConfig.seconds,
  );
  const coarsestInterval = intervals.at(-1) ?? currentIntervalConfig;
  const minimumIntervalConfig =
    intervals.find((interval) => interval.seconds >= minimumSeconds) ??
    coarsestInterval;
  if (
    chartWidth === undefined ||
    !Number.isFinite(chartWidth) ||
    chartWidth <= 0
  ) {
    return minimumIntervalConfig;
  }

  const visibleCandleCount = Math.max(
    Math.floor(
      chartWidth /
        (TRADING_VIEW_NATIVE_CANDLE_STEP * TRADING_VIEW_NATIVE_MIN_ZOOM_SCALE),
    ) - 2,
    1,
  );
  const candleBudget = Math.min(
    visibleCandleCount,
    TRADING_VIEW_NATIVE_TIME_RANGE_MAX_CANDLE_COUNT,
  );
  const minimumIntervalIndex = intervals.findIndex(
    (interval) => interval.value === minimumIntervalConfig.value,
  );
  return (
    intervals
      .slice(Math.max(minimumIntervalIndex, 0))
      .find(
        (interval) =>
          Math.ceil(rangeSeconds / interval.seconds) + 1 <= candleBudget,
      ) ?? coarsestInterval
  );
}
