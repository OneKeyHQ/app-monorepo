/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { createLocalTimeScale } from '../LightweightChart/utils/localTimeScale';

import {
  StockPriceLineChart,
  buildStockPriceLineChartTimeExtension,
} from './StockPriceLineChart';

import type { IChartZoneLabel } from '../LightweightChart/types';

let mockOnLayout:
  | ((event: { nativeEvent: { layout: { width: number } } }) => void)
  | undefined;
type IMockChartProps = {
  data: IMarketTokenChart;
  priceFormatter: (value: number) => string;
  priceFormatBase: number;
  priceScaleMinimumWidth?: number;
  priceScaleMargins: { top: number; bottom: number };
  onPlotWidthChange?: (width: number) => void;
  referenceLine?: { price: number };
  priceZone?: { price: number };
  lastValueLabelColor?: string;
  nativeScrubOptions?: {
    labels?: Record<string, { time: string; price?: string }>;
  };
  onHover: (point: {
    time: number;
    price: number;
    x: number;
    y: number;
    zoneLabels?: IChartZoneLabel[];
  }) => void;
};
let mockChartProps: IMockChartProps;

jest.mock('@onekeyhq/components', () => ({
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({
    children,
    onLayout,
    testID,
    top,
    width,
  }: {
    children?: ReactNode;
    onLayout?: typeof mockOnLayout;
    testID?: string;
    top?: number;
    width?: number;
  }) => {
    if (testID === 'simple-chart') mockOnLayout = onLayout;
    return (
      <div data-testid={testID} style={{ top, width }}>
        {children}
      </div>
    );
  },
}));

jest.mock('@tamagui/core', () => ({
  useTheme: () => ({
    textCritical: { val: '#ff0000' },
    textSuccess: { val: '#00aa00' },
    textSubdued: { val: '#666666' },
    bgApp: { val: '#ffffff' },
    borderStrong: { val: '#aaaaaa' },
    primary10: { val: '#000000' },
    textInverse: { val: '#ffffff' },
    bgCriticalStrong: { val: '#ff0000' },
    bgSuccessStrong: { val: '#00aa00' },
    bg: { val: '#ffffff' },
    borderSubdued: { val: '#dddddd' },
    text: { val: '#000000' },
    textDisabled: { val: '#999999' },
  }),
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: () => '' }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../LightweightChart', () => ({
  LightweightChart: (props: IMockChartProps) => {
    mockChartProps = props;
    return null;
  },
}));

const data: IMarketTokenChart = Array.from({ length: 288 }, (_, index) => [
  index * 300,
  100 + index,
]);

function measure(width: number) {
  act(() => mockOnLayout?.({ nativeEvent: { layout: { width } } }));
}

it('preserves the sampled series while a tab is hidden and shown at the same width', () => {
  render(
    <StockPriceLineChart data={data} height={240} testID="simple-chart" />,
  );
  measure(480);
  const sampled = mockChartProps.data;
  expect(sampled.length).toBeLessThan(data.length);

  measure(0);
  expect(mockChartProps.data).toBe(sampled);
  measure(480);
  expect(mockChartProps.data).toBe(sampled);
});

it('keeps live updates and real width changes working after a hidden measurement', () => {
  const { rerender } = render(
    <StockPriceLineChart data={data} height={240} testID="simple-chart" />,
  );
  measure(480);
  const sampledCount = mockChartProps.data.length;
  measure(0);

  const updated: IMarketTokenChart = [...data, [288 * 300, 500]];
  rerender(
    <StockPriceLineChart data={updated} height={240} testID="simple-chart" />,
  );
  // Web hands the chart local wall-clock times, so compare on that scale.
  const lastChartPoint = createLocalTimeScale(updated).data.at(-1);
  expect(mockChartProps.data.length).toBeLessThan(updated.length);
  expect(mockChartProps.data.at(-1)).toEqual(lastChartPoint);

  measure(960);
  expect(mockChartProps.data.length).toBeGreaterThan(sampledCount);
  expect(mockChartProps.data.at(-1)).toEqual(lastChartPoint);
});

it.each([
  ['above', 101, '#666666'],
  ['below', 99, '#666666'],
  ['above', 99, '#00aa00'],
  ['below', 101, '#00aa00'],
  ['below', 100, '#00aa00'],
] as const)(
  'colors the %s zone at a latest price of %s',
  (side, price, color) => {
    const priceZone = {
      price: 100,
      side,
      color: '#999999',
      axisLabelColor: '#666666',
    };
    render(
      <StockPriceLineChart
        data={[
          [1, 90],
          [2, price],
        ]}
        height={240}
        priceZone={priceZone}
        showCurrentPriceLabel
      />,
    );
    expect(mockChartProps.priceZone).toEqual(priceZone);
    expect(mockChartProps.lastValueLabelColor).toBe(color);
  },
);

it('reserves the off-scale label width and reports the fitted plot width', () => {
  const onPlotWidthChange = jest.fn();
  render(
    <StockPriceLineChart
      data={data}
      height={240}
      priceScaleMinimumWidth={108}
      onPlotWidthChange={onPlotWidthChange}
    />,
  );
  expect(mockChartProps.priceScaleMinimumWidth).toBe(108);
  expect(mockChartProps.onPlotWidthChange).toBe(onPlotWidthChange);
});

it('uses the pair formatter on the axis and hover card and preserves its protection line', () => {
  const referenceLine = { price: 0.95, color: '#ee6600' };
  const view = render(
    <StockPriceLineChart
      data={data}
      height={240}
      testID="simple-chart"
      valueFormatter={(value) => value.toFixed(5)}
      priceFormatBase={100_000}
      referenceLine={referenceLine}
    />,
  );
  measure(480);
  expect(mockChartProps.referenceLine).toEqual(referenceLine);
  expect(mockChartProps.priceFormatBase).toBe(100_000);
  expect(mockChartProps.priceFormatter(0.987_65)).toBe('0.98765');
  act(() =>
    mockChartProps.onHover({ time: 300, price: 0.987_65, x: 100, y: 110 }),
  );
  expect(view.getByText('0.98765')).toBeTruthy();
});

it('keeps the price tooltip clear of a visible protection label and restores it on exit', () => {
  const view = render(
    <StockPriceLineChart
      data={data}
      height={240}
      testID="simple-chart"
      valueFormatter={String}
      hoverLabelLargePrice
    />,
  );
  measure(480);
  const hover = (y: number, zoneLabels?: IChartZoneLabel[]) => {
    act(() =>
      mockChartProps.onHover({ time: 300, price: 101, x: 340, y, zoneLabels }),
    );
    return Number.parseFloat(
      view.getByTestId('stock-price-line-chart-hover-label').style.top,
    );
  };
  const original = hover(155);
  const above = hover(155, [{ left: 230, right: 310, top: 120, bottom: 131 }]);
  expect(above + 50).toBeLessThan(120);
  expect(
    hover(40, [{ left: 230, right: 310, top: 22, bottom: 33 }]),
  ).toBeGreaterThan(33);
  expect(hover(155)).toBe(original);
});

it('keeps a clamped long quote above the cursor when the caption is to its left', () => {
  const view = render(
    <StockPriceLineChart
      data={data}
      height={280}
      testID="simple-chart"
      valueFormatter={() => '0.0000010205714'}
      hoverLabelLargePrice
    />,
  );
  measure(320);
  act(() =>
    mockChartProps.onHover({
      time: 300,
      price: 101,
      x: 155,
      y: 85,
      zoneLabels: [{ top: 29, bottom: 47, left: 6, right: 65 }],
    }),
  );
  const card = view.getByTestId('stock-price-line-chart-hover-label');
  expect(Number.parseFloat(card.style.top) + 50).toBeLessThan(85);
  // If the caption really does intersect, the price must clear both it and the pointer.
  act(() =>
    mockChartProps.onHover({
      time: 300,
      price: 101,
      x: 155,
      y: 85,
      zoneLabels: [{ top: 29, bottom: 47, left: 120, right: 200 }],
    }),
  );
  expect(Number.parseFloat(card.style.top)).toBeGreaterThan(85);
});

it('widens the web hover card for long reciprocal rates and passes valueFormatter to native scrub labels', () => {
  const view = render(
    <StockPriceLineChart
      data={[
        [100, 0.000_712_427_92],
        [200, 0.000_642_097_96],
      ]}
      height={240}
      testID="simple-chart"
      axisValueFormatter={() => '0.00071…'}
      valueFormatter={(value) => value.toFixed(11)}
      hoverLabelLargePrice
    />,
  );
  measure(480);
  expect(mockChartProps.priceFormatter(0.000_712_427_92)).toBe('0.00071…');
  act(() =>
    mockChartProps.onHover({
      time: 100,
      price: 0.000_712_427_92,
      x: 100,
      y: 110,
    }),
  );
  const card = view.getByTestId('stock-price-line-chart-hover-label');
  expect(Number.parseFloat(card.style.width)).toBeGreaterThan(120);
  expect(view.getByText('0.00071242792')).toBeTruthy();

  const platformEnv = jest.requireMock<{ default: { isNative: boolean } }>(
    '@onekeyhq/shared/src/platformEnv',
  ).default;
  platformEnv.isNative = true;
  try {
    render(
      <StockPriceLineChart
        data={[
          [100, 0.000_712_427_92],
          [200, 0.000_642_097_96],
        ]}
        height={240}
        axisValueFormatter={() => '0.00071…'}
        valueFormatter={(value) => value.toFixed(11)}
        hoverLabelLargePrice
      />,
    );
    expect(mockChartProps.priceFormatter(0.000_712_427_92)).toBe('0.00071…');
    expect(mockChartProps.nativeScrubOptions?.labels?.[100]?.price).toBe(
      '0.00071242792',
    );
  } finally {
    platformEnv.isNative = false;
  }
});

describe('buildStockPriceLineChartTimeExtension', () => {
  const minute = 60;
  const open = 1_800_000_000;
  const series = (count: number, step = minute): IMarketTokenChart =>
    Array.from({ length: count }, (_, index) => [open + index * step, 100]);

  it('adds nothing to a series that spans its window', () => {
    const points = series(10);
    const last = points[points.length - 1][0];
    for (const timeSpanEnd of [undefined, last, last - minute, Number.NaN]) {
      expect(
        buildStockPriceLineChartTimeExtension({ data: points, timeSpanEnd }),
      ).toEqual([]);
    }
    expect(
      buildStockPriceLineChartTimeExtension({ data: [], timeSpanEnd: open }),
    ).toEqual([]);
  });

  it('repeats the series step out to the end of the window', () => {
    const points = series(10);
    const last = points[points.length - 1][0];
    expect(
      buildStockPriceLineChartTimeExtension({
        data: points,
        timeSpanEnd: last + 3 * minute,
      }),
    ).toEqual([last + minute, last + 2 * minute, last + 3 * minute]);
  });

  it('follows the step of a thinned series so the widths stay in proportion', () => {
    // Ten points five minutes apart cover 45 minutes of a 90 minute window.
    const points = series(10, 5 * minute);
    const extension = buildStockPriceLineChartTimeExtension({
      data: points,
      timeSpanEnd: open + 90 * minute,
    });
    expect(extension).toHaveLength(9);
    expect(extension.at(-1)).toBe(open + 90 * minute);
  });

  it('puts a slot on every half hour even when the step is uneven', () => {
    // A 97 second step drifts off the whole minutes after the first slot.
    const points = series(20, 97);
    const last = points[points.length - 1][0];
    const timeSpanEnd = open + 4 * 60 * minute;
    const extension = buildStockPriceLineChartTimeExtension({
      data: points,
      timeSpanEnd,
    });
    const halfHours: number[] = [];
    for (
      let mark = Math.ceil((last + 1) / 1800) * 1800;
      mark <= timeSpanEnd;
      mark += 1800
    ) {
      halfHours.push(mark);
    }
    expect(halfHours.length).toBeGreaterThan(5);
    for (const mark of halfHours) {
      expect(extension).toContain(mark);
    }
    // Still strictly increasing, and no slot moved by more than half a step.
    extension.forEach((time, index) => {
      expect(time).toBeGreaterThan(index === 0 ? last : extension[index - 1]);
      expect(Math.abs(time - Math.round(last + 97 * (index + 1)))).toBeLessThan(
        49,
      );
    });
  });

  it('steps by a minute from a single point', () => {
    expect(
      buildStockPriceLineChartTimeExtension({
        data: series(1),
        timeSpanEnd: open + 2 * minute,
      }),
    ).toEqual([open + minute, open + 2 * minute]);
  });

  it('never steps finer than a minute', () => {
    // The open and a live quote seven seconds later.
    const extension = buildStockPriceLineChartTimeExtension({
      data: series(2, 7),
      timeSpanEnd: open + 10 * minute,
    });
    // Nine whole minutes, then the window's own end seven seconds later.
    expect(extension).toHaveLength(10);
    expect(extension[1] - extension[0]).toBe(minute);
    expect(extension.at(-1)).toBe(open + 10 * minute);
  });

  it('leaves a remainder under half a step to the last point', () => {
    // Five-minute buckets, the last at 15:59 and the close at 16:00.
    const points = series(10, 5 * minute);
    const last = points[points.length - 1][0];
    expect(
      buildStockPriceLineChartTimeExtension({
        data: points,
        timeSpanEnd: last + minute,
      }),
    ).toEqual([]);
  });

  it('keeps a sparse series in proportion to the time left', () => {
    // 09:30, 12:45 and 15:59: one more minute must not take a third of the axis.
    const sparse: IMarketTokenChart = [
      [open, 100],
      [open + 195 * minute, 101],
      [open + 389 * minute, 102],
    ];
    expect(
      buildStockPriceLineChartTimeExtension({
        data: sparse,
        timeSpanEnd: open + 390 * minute,
      }),
    ).toEqual([]);
    // Two hours left on the same spacing is about one more slot, on the close.
    expect(
      buildStockPriceLineChartTimeExtension({
        data: sparse.slice(0, 2),
        timeSpanEnd: open + 390 * minute,
      }),
    ).toEqual([open + 390 * minute]);
  });

  it('ends on the window end, half a step off the grid at most', () => {
    const points = series(10);
    const last = points[points.length - 1][0];
    expect(
      buildStockPriceLineChartTimeExtension({
        data: points,
        timeSpanEnd: last + 90,
      }),
    ).toEqual([last + minute, last + 90]);
  });

  it('bounds the slots added for a long window', () => {
    expect(
      buildStockPriceLineChartTimeExtension({
        data: series(2),
        timeSpanEnd: open + 10_000_000,
      }),
    ).toHaveLength(1500);
  });
});

it('caps the height of the line only where the chart is taller', () => {
  const lineHeight = (height: number, maxLineHeight?: number) => {
    render(
      <StockPriceLineChart
        data={data}
        height={height}
        maxLineHeight={maxLineHeight}
      />,
    );
    const { top, bottom } = mockChartProps.priceScaleMargins;
    return height * (1 - top - bottom);
  };
  expect(lineHeight(500)).toBeCloseTo(390);
  expect(lineHeight(500, 250)).toBeCloseTo(250);
  expect(lineHeight(300, 250)).toBeCloseTo(234);
});

it('draws a series below the least price range proportionally lower', () => {
  const lineRatio = (prices: number[], previousClose?: number) => {
    render(
      <StockPriceLineChart
        data={prices.map((price, index) => [1000 + index * 300, price])}
        height={456}
        minPriceRangeRatio={0.006}
        previousClose={previousClose}
      />,
    );
    const { top, bottom } = mockChartProps.priceScaleMargins;
    return 1 - top - bottom;
  };
  // Half of the 0.6% range takes half of the usual height.
  expect(lineRatio([998.5, 1001.5])).toBeCloseTo(0.39);
  // The previous close is on the axis too, so it counts towards the range.
  expect(lineRatio([1000, 1001], 995)).toBeCloseTo(0.78);
  expect(lineRatio([990, 1010])).toBeCloseTo(0.78);
  expect(lineRatio([1000, 1000.01])).toBeCloseTo(0.2);
  expect(lineRatio([1000, 1000])).toBeCloseTo(0.78);
});
