import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import type {
  ITradingViewNativePriceRange,
  ITradingViewNativeVisiblePointRange,
} from './chartViewport';

/**
 * How a compared symbol shows on the chart, as TradingView's Compare offers:
 * on the main price scale in percent, on a price scale of its own, or in a
 * pane of its own below the main chart.
 */
export type ITradingViewNativeCompareMode = 'percent' | 'priceScale' | 'pane';

/** A compared symbol drawn on the main chart, its closes on the main bars. */
export interface ITradingViewNativeCompareRenderSeries {
  key: string;
  color: string;
  /** Kept in the legend, faded, with no line or label. */
  hidden?: boolean;
  /** Short name for the price axis tag, e.g. `ETH`. */
  label: string;
  legendLabels?: readonly string[];
  mode: Exclude<ITradingViewNativeCompareMode, 'pane'>;
  /**
   * Decimals of the axis of the symbol's own chart: the most a tick, the
   * latest value or the crosshair's shows on its own price scale.
   * `priceDecimalPlaces` when absent.
   */
  priceAxisDecimalPlaces?: number;
  priceDecimalPlaces?: number;
  /** Legend name, e.g. `ETH · Hyperliquid`. */
  title: string;
  /**
   * Bars the symbol has not loaded yet; its line breaks there and shows no
   * value, where it joins across bars the symbol did not trade in.
   */
  unloadedBars?: readonly ITradingViewNativeVisiblePointRange[];
  /** Closes on the main series' bars; null where the symbol has none. */
  values: readonly (number | null)[];
}

const PERCENT_TICK_STEPS = [1, 2, 2.5, 5, 10];

function isFiniteValue(value: number | null | undefined): value is number {
  'worklet';

  return value !== null && value !== undefined && Number.isFinite(value);
}

/**
 * Bars without a value inside the stretches of a compared symbol that no
 * history read has covered, as [startIndex, endIndex) runs. Nothing is known
 * there, unlike on a bar a read covered and found no candle for.
 */
export function getTradingViewNativeCompareUnloadedBars({
  mainPoints,
  unloadedRanges,
  values,
}: {
  mainPoints: readonly Pick<IMarketTokenKLineDataPoint, 't'>[];
  unloadedRanges: readonly { from: number; to: number }[];
  values: readonly (number | null)[];
}): ITradingViewNativeVisiblePointRange[] {
  const bars: ITradingViewNativeVisiblePointRange[] = [];
  if (!unloadedRanges.length) {
    return bars;
  }
  const ranges = unloadedRanges.toSorted((a, b) => a.from - b.from);
  let rangeIndex = 0;
  let startIndex = -1;
  for (let index = 0; index < mainPoints.length; index += 1) {
    const time = mainPoints[index].t;
    while (rangeIndex < ranges.length && ranges[rangeIndex].to <= time) {
      rangeIndex += 1;
    }
    const range = ranges[rangeIndex];
    const isUnloaded =
      !isFiniteValue(values[index]) && range !== undefined && range.from < time;
    if (isUnloaded && startIndex < 0) {
      startIndex = index;
    } else if (!isUnloaded && startIndex >= 0) {
      bars.push({ endIndex: index, startIndex });
      startIndex = -1;
    }
  }
  if (startIndex >= 0) {
    bars.push({ endIndex: mainPoints.length, startIndex });
  }
  return bars;
}

/** Whether bar `index` is one a compared symbol has not loaded. */
export function isTradingViewNativeUnloadedBar(
  unloadedBars: readonly ITradingViewNativeVisiblePointRange[] | undefined,
  index: number,
) {
  'worklet';

  if (!unloadedBars) {
    return false;
  }
  for (const bars of unloadedBars) {
    if (index >= bars.startIndex && index < bars.endIndex) {
      return true;
    }
  }
  return false;
}

/**
 * The compared symbol's closes on the main series' bars. A bar takes the close
 * of the compared candle that holds its start, so symbols whose candles start
 * at other times (a stock's session open beside crypto) still line up, and a
 * bar the symbol did not trade in, e.g. a weekend for a stock, stays empty.
 */
export function alignTradingViewNativeCompareCloses({
  candleIntervalSeconds,
  comparePoints,
  mainPoints,
}: {
  candleIntervalSeconds: number;
  comparePoints: readonly Pick<IMarketTokenKLineDataPoint, 'c' | 't'>[];
  mainPoints: readonly Pick<IMarketTokenKLineDataPoint, 't'>[];
}): (number | null)[] {
  const values: (number | null)[] = new Array<number | null>(
    mainPoints.length,
  ).fill(null);
  if (
    !comparePoints.length ||
    !Number.isFinite(candleIntervalSeconds) ||
    candleIntervalSeconds <= 0
  ) {
    return values;
  }
  let compareIndex = -1;
  for (let index = 0; index < mainPoints.length; index += 1) {
    const time = mainPoints[index].t;
    while (
      compareIndex + 1 < comparePoints.length &&
      comparePoints[compareIndex + 1].t <= time
    ) {
      compareIndex += 1;
    }
    const candle = compareIndex >= 0 ? comparePoints[compareIndex] : undefined;
    if (
      candle &&
      time < candle.t + candleIntervalSeconds &&
      isFiniteValue(candle.c) &&
      candle.c > 0
    ) {
      values[index] = candle.c;
    }
  }
  return values;
}

/** The first value at or after `startIndex` and before `endIndex`. */
export function getTradingViewNativeCompareBaseValue({
  endIndex,
  startIndex,
  values,
}: {
  endIndex: number;
  startIndex: number;
  values: readonly (number | null)[];
}) {
  'worklet';

  const start = Math.max(Math.floor(startIndex), 0);
  const end = Math.min(Math.floor(endIndex), values.length);
  for (let index = start; index < end; index += 1) {
    const value = values[index];
    if (isFiniteValue(value) && value !== 0) {
      return value;
    }
  }
  return null;
}

/** Percent change of `value` from `base`. */
export function getTradingViewNativePercentChange(value: number, base: number) {
  'worklet';

  return (value / base - 1) * 100;
}

/**
 * Range of a series scaled by `factor`, e.g. a compared symbol moved onto the
 * main series' price so both start at the same point.
 */
export function getTradingViewNativeScaledValueRange({
  endIndex,
  factor,
  startIndex,
  values,
}: {
  endIndex: number;
  factor: number;
  startIndex: number;
  values: readonly (number | null)[];
}): ITradingViewNativePriceRange | null {
  'worklet';

  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = Number.NEGATIVE_INFINITY;
  const start = Math.max(Math.floor(startIndex), 0);
  const end = Math.min(Math.floor(endIndex), values.length);
  for (let index = start; index < end; index += 1) {
    const value = values[index];
    if (isFiniteValue(value)) {
      const scaledValue = value * factor;
      minPrice = Math.min(minPrice, scaledValue);
      maxPrice = Math.max(maxPrice, scaledValue);
    }
  }
  return Number.isFinite(minPrice) && Number.isFinite(maxPrice)
    ? { maxPrice, minPrice }
    : null;
}

/** The last value of a series and its index. */
export function getTradingViewNativeCompareLastValue(
  values: readonly (number | null)[],
) {
  'worklet';

  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (isFiniteValue(value)) {
      return { index, value };
    }
  }
  return null;
}

/** Step of round percent ticks, at most `maxTickCount` across the range. */
export function getTradingViewNativePercentTickStep({
  maxPercent,
  maxTickCount,
  minPercent,
}: {
  maxPercent: number;
  maxTickCount: number;
  minPercent: number;
}) {
  'worklet';

  const span = maxPercent - minPercent;
  if (!Number.isFinite(span) || span <= 0 || maxTickCount < 2) {
    return null;
  }
  const rawStep = span / (Math.floor(maxTickCount) - 1);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  for (const step of PERCENT_TICK_STEPS) {
    if (step * magnitude >= rawStep) {
      return step * magnitude;
    }
  }
  return 10 * magnitude;
}

/** Round percent values between `minPercent` and `maxPercent`. */
export function getTradingViewNativePercentTicks({
  maxPercent,
  maxTickCount,
  minPercent,
}: {
  maxPercent: number;
  maxTickCount: number;
  minPercent: number;
}) {
  'worklet';

  const step = getTradingViewNativePercentTickStep({
    maxPercent,
    maxTickCount,
    minPercent,
  });
  if (step === null) {
    return { step: null, ticks: [] as number[] };
  }
  const ticks: number[] = [];
  // Allow for float error at the ends, e.g. -0.03 / 0.01 = -2.9999999999999996.
  const first = Math.ceil(minPercent / step - 1e-9);
  const last = Math.floor(maxPercent / step + 1e-9);
  for (let index = first; index <= last; index += 1) {
    // Rebuild each tick from the step so float error cannot pile up.
    const tick = Number((index * step).toFixed(10));
    ticks.push(Object.is(tick, -0) ? 0 : tick);
  }
  return { step, ticks };
}

/** Decimals that tell ticks of `step` apart; two at the least. */
export function getTradingViewNativePercentDecimals(step: number | null) {
  'worklet';

  if (step === null || !Number.isFinite(step) || step <= 0) {
    return 2;
  }
  return Math.min(Math.max(2, -Math.floor(Math.log10(step) + 1e-9)), 6);
}

export function formatTradingViewNativePercent(
  value: number,
  {
    decimals = 2,
    signed = false,
  }: {
    decimals?: number;
    signed?: boolean;
  } = {},
) {
  'worklet';

  if (!Number.isFinite(value)) {
    return '--';
  }
  const rounded = Number(value.toFixed(decimals));
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const sign = signed && normalized > 0 ? '+' : '';
  return `${sign}${normalized.toFixed(decimals)}%`;
}
