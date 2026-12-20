import { buildStockPriceLineChartGradientRanges } from './StockPriceLineChart';

import type { IStockPriceLineChartAreaSegment } from './StockPriceLineChart';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

const MINUTE = 60;
// 09:00 ET on the source (UTC) scale; the chart's scale is shifted by an hour.
const START = Date.UTC(2026, 11, 17, 14) / 1000;
const SHIFT = 3600;
const REGULAR: IStockPriceLineChartAreaSegment = {
  start: START + 30 * MINUTE,
  end: START + 7 * 60 * MINUTE,
  gradient: true,
};

// Points every `step` minutes, as drawn after downsampling.
const pointsEvery = (step: number, count: number) => {
  const data = Array.from(
    { length: count },
    (_, index) => [START + index * step * MINUTE, 100] as [number, number],
  );
  const chartData = data.map(
    ([time, value]) => [time + SHIFT, value] as [number, number],
  );
  return { data, chartData };
};

describe('buildStockPriceLineChartGradientRanges', () => {
  it('starts the gradient at the session open even between drawn points', () => {
    // Drawn every 20 minutes: 09:20, 09:40, ... skip the 09:30 open.
    const { data, chartData } = pointsEvery(20, 30);
    const ranges = buildStockPriceLineChartGradientRanges({
      data,
      chartData,
      segments: [
        {
          start: Number.NEGATIVE_INFINITY,
          end: REGULAR.start,
          gradient: false,
        },
        REGULAR,
        { start: REGULAR.end, end: Number.POSITIVE_INFINITY, gradient: false },
      ],
    });
    expect(ranges).toEqual([
      { from: REGULAR.start + SHIFT, to: REGULAR.end + SHIFT },
    ]);
  });

  it('clips a segment to the drawn points', () => {
    const { data, chartData } = pointsEvery(20, 3);
    const ranges = buildStockPriceLineChartGradientRanges({
      data,
      chartData,
      segments: [REGULAR],
    });
    expect(ranges).toEqual([
      { from: REGULAR.start + SHIFT, to: START + 40 * MINUTE + SHIFT },
    ]);
  });

  it('gives an empty list when no segment is a gradient', () => {
    const { data, chartData } = pointsEvery(20, 3);
    expect(
      buildStockPriceLineChartGradientRanges({
        data,
        chartData,
        segments: [{ ...REGULAR, gradient: false }],
      }),
    ).toEqual([]);
  });
});
