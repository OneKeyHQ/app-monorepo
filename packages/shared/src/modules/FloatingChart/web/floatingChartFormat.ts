// How the web window writes numbers and times, as the iOS and Android
// windows do.

import { countDecimals } from './floatingChartModel';

/** Numbers as the window writes them. */
export class FloatingChartFormat {
  private readonly formats = new Map<string, Intl.NumberFormat>();

  constructor(private readonly locale: string) {}

  private format(
    minimumFractionDigits: number,
    maximumFractionDigits: number,
    useGrouping: boolean,
  ) {
    const key = `${minimumFractionDigits}:${maximumFractionDigits}:${String(
      useGrouping,
    )}`;
    let format = this.formats.get(key);
    if (!format) {
      try {
        format = new Intl.NumberFormat(this.locale, {
          minimumFractionDigits,
          maximumFractionDigits,
          useGrouping,
        });
      } catch {
        // An unknown locale tag.
        format = new Intl.NumberFormat('en-US', {
          minimumFractionDigits,
          maximumFractionDigits,
          useGrouping,
        });
      }
      this.formats.set(key, format);
    }
    return format;
  }

  /** Groups a price and keeps the decimals the exchange sent. */
  price(text: string): string {
    const value = Number(text);
    if (!Number.isFinite(value)) return text;
    const decimals = countDecimals(text);
    return this.format(decimals, decimals, true).format(value);
  }

  /** A price on the chart, without the zeros that say nothing. */
  level(value: number, decimals: number): string {
    return this.format(0, decimals, false).format(value);
  }

  percent(value: number): string {
    // Rounds first, so a tiny loss does not read as minus zero.
    const rounded = Math.round(value * 100) / 100;
    return `${rounded < 0 ? '-' : '+'}${this.format(2, 2, true).format(
      Math.abs(rounded),
    )}%`;
  }
}

export interface IFloatingChartTick {
  index: number;
  label: string;
}

const DURATIONS = [
  300,
  600,
  900,
  1800,
  3600,
  7200,
  10_800,
  21_600,
  43_200,
  86_400,
  2 * 86_400,
  3 * 86_400,
  7 * 86_400,
  14 * 86_400,
];
const MONTHS = [1, 2, 3, 6, 12, 24, 60];
const MONTH_SECONDS = 30 * 86_400;

function pad(value: number, length = 2) {
  return String(value).padStart(length, '0');
}

/** Minutes east of UTC at a time, in the browser's time zone. */
export function getLocalUtcOffsetMinutes(time: number): number {
  return -new Date(time).getTimezoneOffset();
}

/**
 * Picks the candles whose time is written under the chart.
 *
 * @param minimumGap the candles a label needs to itself
 */
export function getFloatingChartTicks(
  times: number[],
  intervalSeconds: number,
  minimumGap: number,
  utcOffsetMinutes: (time: number) => number = getLocalUtcOffsetMinutes,
): IFloatingChartTick[] {
  if (!times.length || intervalSeconds <= 0 || minimumGap <= 0) return [];
  const minimum = intervalSeconds * minimumGap;
  const duration =
    intervalSeconds < MONTH_SECONDS / 4
      ? DURATIONS.find((item) => item >= minimum)
      : undefined;
  const monthStep =
    MONTHS.find((item) => item * MONTH_SECONDS >= minimum) ??
    MONTHS.at(-1) ??
    1;
  const ticks: IFloatingChartTick[] = [];
  let previousBucket: number | undefined;
  let previousDay: number | undefined;
  times.forEach((time, index) => {
    const offsetMs = utcOffsetMinutes(time) * 60_000;
    // UTC fields of the shifted time are the local ones.
    const local = new Date(time + offsetMs);
    const day = local.getUTCDate();
    const opensDay = previousDay !== undefined && previousDay !== day;
    previousDay = day;
    const bucket =
      duration !== undefined
        ? Math.floor((time + offsetMs) / 1000 / duration)
        : Math.floor(
            (local.getUTCFullYear() * 12 + local.getUTCMonth()) / monthStep,
          );
    // Only the first candle of a bucket names it, also where the candles do
    // not open on the hour the bucket starts at.
    const opensBucket =
      previousBucket !== undefined && previousBucket !== bucket;
    previousBucket = bucket;
    if (!opensBucket) return;
    let label: string;
    if (duration === undefined) {
      label = `${pad(local.getUTCFullYear(), 4)}/${pad(local.getUTCMonth() + 1)}`;
    } else if (duration < 86_400 && !opensDay) {
      label = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
    } else {
      label = `${pad(local.getUTCMonth() + 1)}/${pad(day)}`;
    }
    ticks.push({ index, label });
  });
  return ticks;
}
