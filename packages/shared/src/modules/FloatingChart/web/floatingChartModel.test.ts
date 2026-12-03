import {
  FloatingChartFormat,
  getFloatingChartTicks,
} from './floatingChartFormat';
import {
  FloatingChartSeries,
  boundFloatingChartCandle,
  getFloatingChartBucketStart,
  parseFloatingChartCandle,
} from './floatingChartModel';

import type { IFloatingChartCandle } from './floatingChartModel';
import type { IFloatingChartInterval } from '../types';

const DAY = 86_400_000;
/** 2026-11-30, a Monday. */
const MONDAY = 1_795_996_800_000;
const HOUR: IFloatingChartInterval = {
  label: '1H',
  source: '1h',
  sourceSeconds: 3600,
};

function candle(
  time: number,
  {
    closeTime = time,
    open = 10,
    high = 12,
    low = 8,
    close = 11,
    trades = 1,
  }: Partial<Omit<IFloatingChartCandle, 'time'>> = {},
): IFloatingChartCandle {
  return {
    time,
    closeTime,
    open,
    high,
    low,
    close,
    closeText: close.toFixed(1),
    trades,
  };
}

describe('floating chart candles', () => {
  const json = {
    t: 1_796_137_200_000,
    T: 1_796_140_799_999,
    s: 'BTC',
    i: '1h',
    o: '61070.0',
    c: '60823.0',
    h: '61073.0',
    l: '60419.0',
    v: '5651.63796',
    n: 27_692,
  };

  it('keeps the close as the exchange sent it', () => {
    expect(parseFloatingChartCandle(json)).toEqual({
      time: 1_796_137_200_000,
      closeTime: 1_796_140_799_999,
      open: 61_070,
      high: 61_073,
      low: 60_419,
      close: 60_823,
      closeText: '60823.0',
      trades: 27_692,
    });
  });

  it.each([
    { ...json, h: '1.0' },
    { ...json, o: 'x' },
    { ...json, t: '1' },
    undefined,
  ])('refuses a malformed candle', (value) => {
    expect(parseFloatingChartCandle(value)).toBeUndefined();
  });
});

describe('floating chart series', () => {
  it('keeps the latest candles, oldest first', () => {
    const series = new FloatingChartSeries(HOUR);
    series.merge([candle(2, { close: 9, trades: 5 }), candle(1), candle(3)]);
    expect(series.candles.map(({ time }) => time)).toEqual([1, 2, 3]);
    series.apply(candle(3, { close: 12, trades: 2 }));
    expect(series.candles.at(-1)?.close).toBe(12);
    // An older copy of a candle is ignored.
    series.apply(candle(2, { close: 1, trades: 4 }));
    expect(series.candles[1].close).toBe(9);
    for (let time = 4; time <= 200; time += 1) series.apply(candle(time));
    expect(series.candles).toHaveLength(FloatingChartSeries.visibleLimit);
    expect(series.candles.at(-1)?.time).toBe(200);
  });

  it('starts weeks on Monday and months on the 1st', () => {
    expect(getFloatingChartBucketStart(MONDAY + 6 * DAY, 'week')).toBe(MONDAY);
    expect(getFloatingChartBucketStart(MONDAY - 1, 'week')).toBe(
      MONDAY - 7 * DAY,
    );
    expect(getFloatingChartBucketStart(MONDAY + 6 * DAY, 'month')).toBe(
      MONDAY + DAY,
    );
    expect(getFloatingChartBucketStart(MONDAY, 'month')).toBe(
      MONDAY - 29 * DAY,
    );
  });

  it('builds a week from its days', () => {
    const series = new FloatingChartSeries({
      label: '1W',
      source: '1d',
      sourceSeconds: 86_400,
      calendar: 'week',
    });
    series.merge([
      candle(MONDAY, { open: 10, high: 15, low: 9, close: 12 }),
      candle(MONDAY + DAY, { open: 12, high: 20, low: 11, close: 18 }),
      candle(MONDAY + 2 * DAY, { open: 18, high: 19, low: 5, close: 6 }),
      candle(MONDAY + 7 * DAY),
    ]);
    const [week] = series.candles;
    expect(series.candles).toHaveLength(2);
    expect(week).toMatchObject({
      time: MONDAY,
      open: 10,
      high: 20,
      low: 5,
      close: 6,
      closeText: '6.0',
    });
  });
});

// The @142 boundary of the app's chart (hyperliquidCandleUtils.test.ts).
describe('floating chart history boundary', () => {
  const start = 1_739_556_000_000;
  const boundary = { startTime: start, openingPriceCap: 98_998 };
  // 2025-02-14, the day the boundary falls on.
  const boundaryDay = 1_739_491_200_000;
  const crossing: IFloatingChartCandle = {
    ...candle(boundaryDay, {
      closeTime: boundaryDay + DAY - 1,
      open: 240_000,
      high: 240_000,
      low: 96_000,
    }),
    close: 97_578,
    closeText: '97578',
  };

  it('caps the candle open at the boundary', () => {
    expect(boundFloatingChartCandle(crossing, boundary)).toMatchObject({
      open: 98_998,
      high: 98_998,
      low: 96_000,
      close: 97_578,
      closeText: '97578',
    });
    // A capped close keeps the decimals it was sent with.
    expect(
      boundFloatingChartCandle(
        { ...crossing, low: 120_000, close: 200_000, closeText: '200000.5' },
        boundary,
      ),
    ).toMatchObject({ low: 98_998, close: 98_998, closeText: '98998.0' });
  });

  it('leaves out candles that closed before it', () => {
    expect(
      boundFloatingChartCandle({ ...crossing, closeTime: start - 1 }, boundary),
    ).toBeUndefined();
    expect(
      boundFloatingChartCandle({ ...crossing, closeTime: start }, boundary),
    ).toBeDefined();
    const later = { ...crossing, time: start };
    expect(boundFloatingChartCandle(later, boundary)).toBe(later);
    expect(boundFloatingChartCandle(crossing, undefined)).toBe(crossing);
  });

  it('opens the month with the capped day, as the app chart does', () => {
    const series = new FloatingChartSeries(
      { label: '1M', source: '1d', sourceSeconds: 86_400, calendar: 'month' },
      boundary,
    );
    series.merge([
      candle(boundaryDay - DAY, {
        closeTime: boundaryDay - 1,
        open: 6_969_696,
        high: 6_969_696,
        low: 6_969_696,
        close: 6_969_696,
      }),
      crossing,
      candle(boundaryDay + DAY, {
        closeTime: boundaryDay + 2 * DAY - 1,
        open: 97_578,
        high: 99_000,
        low: 97_000,
        close: 98_500,
      }),
    ]);
    expect(series.candles).toEqual([
      expect.objectContaining({
        open: 98_998,
        high: 99_000,
        low: 96_000,
        close: 98_500,
      }),
    ]);
  });
});

describe('floating chart format', () => {
  it('writes prices with the decimals the exchange sent', () => {
    const english = new FloatingChartFormat('en-US');
    expect(english.price('61267.0')).toBe('61,267.0');
    expect(english.price('0.003535')).toBe('0.003535');
    expect(english.price('abc')).toBe('abc');
    expect(new FloatingChartFormat('de-DE').price('61267.5')).toBe('61.267,5');
    expect(english.level(61_267, 1)).toBe('61267');
    expect(english.level(158.7, 2)).toBe('158.7');
    expect(english.percent(2.784)).toBe('+2.78%');
    expect(english.percent(-0.5)).toBe('-0.50%');
    expect(english.percent(-0.001)).toBe('+0.00%');
  });
});

describe('floating chart time labels', () => {
  const midnight = MONDAY + DAY;
  const hours = Array.from(
    { length: 37 },
    (_, index) => midnight + (index - 13) * 3_600_000,
  );

  it('names the first candle of each bucket, and days by their date', () => {
    const ticks = getFloatingChartTicks(hours, 3600, 12, () => 0);
    expect(ticks).toEqual([
      { index: 1, label: '12:00' },
      { index: 13, label: '12/01' },
      { index: 25, label: '12:00' },
    ]);
  });

  it('follows the time zone, also at half-hour offsets', () => {
    expect(
      getFloatingChartTicks(hours, 3600, 12, () => 330).map(
        ({ label }) => label,
      ),
    ).toEqual(['12/01', '12:30', '12/02']);
    expect(getFloatingChartTicks([], 60, 12, () => 0)).toEqual([]);
  });
});
