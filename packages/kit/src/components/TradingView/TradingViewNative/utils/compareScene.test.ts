import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { buildTradingViewNativeChartScene } from './chartScene';
import {
  getTradingViewNativeCompareAxisColumnLabel,
  getTradingViewNativeCompareLabelTextColor,
  getTradingViewNativeComparePriceRange,
  getTradingViewNativeCompareValueAt,
  prepareTradingViewNativeCompareScene,
} from './compareScene';

import type { ITradingViewNativeCompareRenderSeries } from './chartCompare';
import type { ITradingViewNativeChartSceneCommand } from './chartScene';

const CANDLE_LABELS = { close: 'C', high: 'H', low: 'L', open: 'O' };

function buildPoints(closes: number[]): IMarketTokenKLineDataPoint[] {
  return closes.map((c, index) => ({
    c,
    h: c + 1,
    l: c - 1,
    o: c,
    t: 1_700_000_000 + index * 3600,
    v: 10,
  }));
}

function compareSeries(
  overrides: Partial<ITradingViewNativeCompareRenderSeries> = {},
): ITradingViewNativeCompareRenderSeries {
  return {
    color: '#3179F5',
    key: 'eth',
    label: 'ETH',
    mode: 'percent',
    title: 'ETH',
    values: [10, 11, 12, 13],
    ...overrides,
  };
}

function texts(commands: readonly ITradingViewNativeChartSceneCommand[]) {
  return commands.flatMap((command) =>
    command.kind === 'text' ? [command.text] : [],
  );
}

function buildScene(
  options: Partial<Parameters<typeof buildTradingViewNativeChartScene>[0]>,
) {
  return buildTradingViewNativeChartScene({
    candleIntervalSeconds: 3600,
    candleLabels: CANDLE_LABELS,
    chartType: 'candlestick',
    crosshair: { visible: false, x: 0, y: 0 },
    hasVolume: false,
    height: 400,
    measureTextWidth: (text: string) => text.length * 6,
    points: buildPoints([100, 110, 120, 130]),
    priceAxisWidth: 60,
    viewport: { offset: 0, zoomScale: 1 },
    watermarkOpacity: 0,
    width: 800,
    ...options,
  });
}

describe('TradingViewNative compare scene', () => {
  it('starts percent symbols at the main close of the first visible bar', () => {
    const prepared = prepareTradingViewNativeCompareScene({
      compareSeries: [
        compareSeries({ values: [null, 20, 22, 24] }),
        compareSeries({ key: 'btc', mode: 'priceScale', values: [5, 6, 7, 8] }),
      ],
      points: buildPoints([100, 110, 120, 130]),
      scalePointRange: { endIndex: 4, startIndex: 0 },
      visiblePointRange: { endIndex: 4, startIndex: 0 },
    });
    expect(prepared.isPercentScale).toBe(true);
    expect(prepared.mainBase).toBe(100);
    // ETH has no first bar; it starts at its own first value.
    expect(prepared.series[0]).toMatchObject({ base: 20, factor: 5 });
    expect(prepared.series[1]).toMatchObject({
      columnIndex: 0,
      factor: null,
      ownRange: { maxPrice: 8, minPrice: 5 },
    });
    expect(
      getTradingViewNativeComparePriceRange({
        prepared,
        scalePointRange: { endIndex: 4, startIndex: 0 },
      }),
    ).toEqual({ maxPrice: 120, minPrice: 100 });
  });

  it('keeps the price scale while every percent symbol is hidden', () => {
    expect(
      prepareTradingViewNativeCompareScene({
        compareSeries: [compareSeries({ hidden: true })],
        points: buildPoints([100, 110]),
        scalePointRange: { endIndex: 2, startIndex: 0 },
        visiblePointRange: { endIndex: 2, startIndex: 0 },
      }).isPercentScale,
    ).toBe(false);
  });

  it('reads a value from the bar or the last one before it', () => {
    expect(getTradingViewNativeCompareValueAt([1, null, null], 2)).toBe(1);
    expect(getTradingViewNativeCompareValueAt([null, 2], 0)).toBeNull();
  });

  it('picks the label text color by the color behind it', () => {
    expect(getTradingViewNativeCompareLabelTextColor('#3179F5')).toBe(
      '#FFFFFF',
    );
    expect(getTradingViewNativeCompareLabelTextColor('#00C853')).toBe(
      '#FFFFFF',
    );
    expect(getTradingViewNativeCompareLabelTextColor('#FF9800')).toBe(
      '#000000',
    );
    expect(getTradingViewNativeCompareLabelTextColor('#FBC02D')).toBe(
      '#000000',
    );
    expect(getTradingViewNativeCompareLabelTextColor('rgb(0,0,0)')).toBe(
      '#FFFFFF',
    );
  });

  it('sizes a column for the widest value of the series', () => {
    expect(
      getTradingViewNativeCompareAxisColumnLabel({
        priceDecimalPlaces: 2,
        values: [9.5, null, 1234.5],
      }),
    ).toBe('1234.5');
    expect(getTradingViewNativeCompareAxisColumnLabel({ values: [] })).toBe('');
  });

  it('reads the main axis in percent with a 0% line and labels', () => {
    const scene = buildScene({
      compareSeries: [compareSeries()],
      mainSeriesLabel: 'BTC',
    });
    const labels = texts(scene.commands);
    expect(labels.some((text) => /^-?\d+\.\d{2}%$/.test(text))).toBe(true);
    // The main close moved 100 → 130 from the first visible bar.
    expect(labels).toContain('+30.00%');
    expect(labels).toContain('BTC');
    expect(labels).toContain('ETH');
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'line' && command.paint === 'percentBaseLine',
      ),
    ).toBe(true);
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'polyline' &&
          command.customPaintId === 'chart.compare.eth',
      ),
    ).toBe(true);
    expect(scene.compareLegendHitRegions?.[0]?.key).toBe('eth');
  });

  it('leaves the name off the main price label while the chart has none', () => {
    const named = buildScene({
      compareSeries: [compareSeries()],
      mainSeriesLabel: 'BTC',
    });
    const unnamed = buildScene({
      compareSeries: [compareSeries()],
      mainSeriesLabel: '',
    });
    expect(texts(unnamed.commands)).toEqual(
      texts(named.commands).filter((text) => text !== 'BTC'),
    );
    // Nor an empty tag in its place.
    const countRects = (scene: typeof named) =>
      scene.commands.filter((command) => command.kind === 'rect').length;
    expect(countRects(unnamed)).toBe(countRects(named) - 1);
  });

  it('draws a symbol on a scale of its own on the left axis', () => {
    const scene = buildScene({
      comparePriceAxisWidths: [56],
      compareSeries: [
        compareSeries({ key: 'btc', label: 'BTC', mode: 'priceScale' }),
      ],
    });
    const leftTexts = texts(scene.leftAxisCommands ?? []);
    expect(leftTexts.length).toBeGreaterThan(1);
    // Its last value, on its own column.
    expect(leftTexts).toContain('13.00');
    // The main axis stays in price.
    expect(texts(scene.commands).some((text) => text.endsWith('%'))).toBe(
      false,
    );
  });

  it('leaves a hidden symbol in the legend only', () => {
    const scene = buildScene({
      compareSeries: [compareSeries({ hidden: true })],
    });
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'polyline' &&
          command.customPaintId === 'chart.compare.eth',
      ),
    ).toBe(false);
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'text' && command.paint === 'legendTextMuted',
      ),
    ).toBe(true);
  });
});
