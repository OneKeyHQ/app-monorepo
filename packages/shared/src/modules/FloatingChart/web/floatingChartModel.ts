// The web window's data model, the same as the iOS and Android windows'.

import type {
  IFloatingChartHistoryBoundary,
  IFloatingChartInterval,
} from '../types';

export interface IFloatingChartCandle {
  /** Open time in milliseconds. */
  time: number;
  /** Close time in milliseconds. */
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** The close as the exchange sent it, whose decimals the price keeps. */
  closeText: string;
  /** Only ever grows for one candle, so it tells which copy is newer. */
  trades: number;
}

const DAY_MS = 86_400_000;

function readPrice(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const price = Number(value);
  return Number.isFinite(price) ? price : undefined;
}

/** A Hyperliquid candle, or undefined when it is malformed. */
export function parseFloatingChartCandle(
  value: unknown,
): IFloatingChartCandle | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const json = value as Record<string, unknown>;
  const open = readPrice(json.o);
  const high = readPrice(json.h);
  const low = readPrice(json.l);
  const close = readPrice(json.c);
  if (
    typeof json.t !== 'number' ||
    open === undefined ||
    high === undefined ||
    low === undefined ||
    close === undefined ||
    high < low
  ) {
    return undefined;
  }
  return {
    time: json.t,
    closeTime: typeof json.T === 'number' ? json.T : json.t,
    open,
    high,
    low,
    close,
    closeText: json.c as string,
    trades: typeof json.n === 'number' ? json.n : 0,
  };
}

export function countDecimals(text: string): number {
  const point = text.indexOf('.');
  return point < 0 ? 0 : text.length - point - 1;
}

/**
 * The candle as the exchange's chart shows it: undefined when it closed
 * before the boundary, its prices capped when it opened before it.
 */
export function boundFloatingChartCandle(
  candle: IFloatingChartCandle,
  boundary: IFloatingChartHistoryBoundary | undefined,
): IFloatingChartCandle | undefined {
  if (!boundary) return candle;
  if (candle.closeTime < boundary.startTime) return undefined;
  if (candle.time >= boundary.startTime) return candle;
  const cap = boundary.openingPriceCap;
  return {
    ...candle,
    open: Math.min(candle.open, cap),
    high: Math.min(candle.high, cap),
    low: Math.min(candle.low, cap),
    close: Math.min(candle.close, cap),
    // With the decimals the exchange sent, which the price keeps.
    closeText:
      candle.close > cap
        ? cap.toFixed(countDecimals(candle.closeText))
        : candle.closeText,
  };
}

/** Weeks start on Monday and months on the 1st, in UTC, as on the app's chart. */
export function getFloatingChartBucketStart(
  time: number,
  calendar: 'week' | 'month',
): number {
  const days = Math.floor(time / DAY_MS);
  if (calendar === 'week') {
    // 1970-01-01 was a Thursday.
    return (days - ((((days + 3) % 7) + 7) % 7)) * DAY_MS;
  }
  const date = new Date(days * DAY_MS);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/** The requested candles, oldest first, and the ones to draw from them. */
export class FloatingChartSeries {
  /** More than the window can show, so it stays full. */
  static readonly visibleLimit = 64;

  private source: IFloatingChartCandle[] = [];

  constructor(
    private readonly interval: IFloatingChartInterval,
    private readonly boundary?: IFloatingChartHistoryBoundary,
  ) {}

  get sourceLimit(): number {
    if (this.interval.calendar === 'week') {
      return FloatingChartSeries.visibleLimit * 7;
    }
    if (this.interval.calendar === 'month') {
      return FloatingChartSeries.visibleLimit * 31;
    }
    return FloatingChartSeries.visibleLimit;
  }

  merge(candles: IFloatingChartCandle[]) {
    candles
      .toSorted((first, second) => first.time - second.time)
      .forEach((candle) => this.apply(candle));
  }

  apply(received: IFloatingChartCandle) {
    const candle = boundFloatingChartCandle(received, this.boundary);
    if (!candle) return;
    // Nearly always the last candle or the one after it.
    let index = this.source.length;
    while (index > 0 && this.source[index - 1].time >= candle.time) index -= 1;
    const existing = this.source[index];
    if (existing?.time === candle.time) {
      // A history response can be older than the update it arrives after.
      if (candle.trades >= existing.trades) this.source[index] = candle;
    } else {
      this.source.splice(index, 0, candle);
    }
    if (this.source.length > this.sourceLimit) {
      this.source.splice(0, this.source.length - this.sourceLimit);
    }
  }

  get candles(): IFloatingChartCandle[] {
    const { calendar } = this.interval;
    if (!calendar) return [...this.source];
    const result: IFloatingChartCandle[] = [];
    this.source.forEach((day) => {
      const start = getFloatingChartBucketStart(day.time, calendar);
      const last = result.at(-1);
      if (last?.time === start) {
        result[result.length - 1] = {
          ...last,
          closeTime: day.closeTime,
          high: Math.max(last.high, day.high),
          low: Math.min(last.low, day.low),
          close: day.close,
          closeText: day.closeText,
          trades: day.trades,
        };
      } else {
        result.push({ ...day, time: start });
      }
    });
    // The oldest bucket usually misses its first days.
    return result.slice(-FloatingChartSeries.visibleLimit);
  }
}
