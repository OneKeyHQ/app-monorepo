import {
  alignTradingViewNativeCompareCloses,
  formatTradingViewNativePercent,
  getTradingViewNativeCompareBaseValue,
  getTradingViewNativeCompareLastValue,
  getTradingViewNativeCompareUnloadedBars,
  getTradingViewNativePercentChange,
  getTradingViewNativePercentDecimals,
  getTradingViewNativePercentTicks,
  getTradingViewNativeScaledValueRange,
  isTradingViewNativeUnloadedBar,
} from './chartCompare';

const HOUR = 3600;

describe('TradingViewNative compare', () => {
  describe('alignTradingViewNativeCompareCloses', () => {
    it('takes the close of the candle with the same start time', () => {
      expect(
        alignTradingViewNativeCompareCloses({
          candleIntervalSeconds: HOUR,
          comparePoints: [
            { c: 10, t: 0 },
            { c: 11, t: HOUR },
            { c: 12, t: 2 * HOUR },
          ],
          mainPoints: [{ t: 0 }, { t: HOUR }, { t: 2 * HOUR }],
        }),
      ).toEqual([10, 11, 12]);
    });

    it('leaves bars the compared symbol has no candle for empty', () => {
      expect(
        alignTradingViewNativeCompareCloses({
          candleIntervalSeconds: HOUR,
          comparePoints: [
            { c: 10, t: 0 },
            { c: 12, t: 3 * HOUR },
          ],
          mainPoints: [{ t: 0 }, { t: HOUR }, { t: 2 * HOUR }, { t: 3 * HOUR }],
        }),
      ).toEqual([10, null, null, 12]);
    });

    it('lines up candles that start at other times within the interval', () => {
      // A stock's 1H candles start at :30, the crypto chart's at :00.
      expect(
        alignTradingViewNativeCompareCloses({
          candleIntervalSeconds: HOUR,
          comparePoints: [
            { c: 20, t: HOUR / 2 },
            { c: 21, t: HOUR + HOUR / 2 },
          ],
          mainPoints: [{ t: 0 }, { t: HOUR }, { t: 2 * HOUR }],
        }),
      ).toEqual([null, 20, 21]);
    });

    it('skips candles without a positive close', () => {
      expect(
        alignTradingViewNativeCompareCloses({
          candleIntervalSeconds: HOUR,
          comparePoints: [
            { c: 0, t: 0 },
            { c: Number.NaN, t: HOUR },
          ],
          mainPoints: [{ t: 0 }, { t: HOUR }],
        }),
      ).toEqual([null, null]);
    });
  });

  it('marks the empty bars of stretches no read has covered', () => {
    const mainPoints = Array.from({ length: 8 }, (_, index) => ({
      t: index * HOUR,
    }));
    expect(
      getTradingViewNativeCompareUnloadedBars({
        mainPoints,
        // Read up to 1H; live candles at 4H and 6H, none at 5H.
        unloadedRanges: [{ from: HOUR + 600, to: 6 * HOUR }],
        values: [10, 11, null, null, 14, null, 16, null],
      }),
    ).toEqual([
      { endIndex: 4, startIndex: 2 },
      { endIndex: 6, startIndex: 5 },
    ]);
    // A bar a read covered without a candle is one the symbol did not trade in.
    expect(
      getTradingViewNativeCompareUnloadedBars({
        mainPoints,
        unloadedRanges: [],
        values: [10, 11, null, null, 14, null, 16, null],
      }),
    ).toEqual([]);
    expect(
      isTradingViewNativeUnloadedBar([{ endIndex: 4, startIndex: 2 }], 3),
    ).toBe(true);
    expect(
      isTradingViewNativeUnloadedBar([{ endIndex: 4, startIndex: 2 }], 4),
    ).toBe(false);
    expect(isTradingViewNativeUnloadedBar(undefined, 3)).toBe(false);
  });

  it('finds the base value from the first visible bar on', () => {
    expect(
      getTradingViewNativeCompareBaseValue({
        endIndex: 4,
        startIndex: 1,
        values: [5, null, 0, 7, 8],
      }),
    ).toBe(7);
    expect(
      getTradingViewNativeCompareBaseValue({
        endIndex: 2,
        startIndex: 0,
        values: [null, null, 3],
      }),
    ).toBeNull();
  });

  it('scales a range onto the main series', () => {
    expect(
      getTradingViewNativeScaledValueRange({
        endIndex: 3,
        factor: 2,
        startIndex: 0,
        values: [10, null, 15],
      }),
    ).toEqual({ maxPrice: 30, minPrice: 20 });
    expect(
      getTradingViewNativeScaledValueRange({
        endIndex: 1,
        factor: 2,
        startIndex: 0,
        values: [null],
      }),
    ).toBeNull();
  });

  it('finds the last value', () => {
    expect(getTradingViewNativeCompareLastValue([1, 2, null])).toEqual({
      index: 1,
      value: 2,
    });
    expect(getTradingViewNativeCompareLastValue([null])).toBeNull();
  });

  it('builds round percent ticks', () => {
    expect(
      getTradingViewNativePercentTicks({
        maxPercent: 8.4,
        maxTickCount: 8,
        minPercent: -6.2,
      }),
    ).toEqual({ step: 2.5, ticks: [-5, -2.5, 0, 2.5, 5, 7.5] });
    expect(
      getTradingViewNativePercentTicks({
        maxPercent: 0.03,
        maxTickCount: 7,
        minPercent: -0.03,
      }).ticks,
    ).toEqual([-0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03]);
    expect(
      getTradingViewNativePercentTicks({
        maxPercent: 1,
        maxTickCount: 7,
        minPercent: 1,
      }).ticks,
    ).toEqual([]);
  });

  it('formats percent values', () => {
    expect(getTradingViewNativePercentChange(110, 100)).toBeCloseTo(10);
    expect(formatTradingViewNativePercent(2.4167, { signed: true })).toBe(
      '+2.42%',
    );
    expect(formatTradingViewNativePercent(-1.956)).toBe('-1.96%');
    expect(formatTradingViewNativePercent(-0.001, { signed: true })).toBe(
      '0.00%',
    );
    expect(formatTradingViewNativePercent(Number.NaN)).toBe('--');
    expect(getTradingViewNativePercentDecimals(2)).toBe(2);
    expect(getTradingViewNativePercentDecimals(0.005)).toBe(3);
  });
});
