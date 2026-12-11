import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { buildTradingViewNativeComparePane } from '../compare/useTradingViewNativeCompareRenderData';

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

/** Where a symbol's name is drawn beside its label on the axis. */
function getTagRect(
  commands: readonly ITradingViewNativeChartSceneCommand[],
  name: string,
) {
  const background =
    commands[
      commands.findIndex(
        (command) =>
          command.kind === 'text' &&
          command.font === 'priceAxis' &&
          command.text === name,
      ) - 1
    ];
  if (background?.kind !== 'rect') return undefined;
  const { height, width, x, y } = background;
  return { height, width, x, y };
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
  it('draws each market label on a separate rounded badge in both legends', () => {
    const pane = buildTradingViewNativeComparePane({
      color: '#3179F5',
      legendLabels: ['Spot'],
      symbol: {
        color: '#3179F5',
        key: 'spot',
        mode: 'pane',
        source: { kind: 'hyperliquid', environment: 'mainnet', coin: '@142' },
        symbol: 'BTC/USDC',
      },
      title: 'BTC/USDC',
      values: [10, 11, 12, 13],
    });
    const scene = buildScene({
      compareSeries: [compareSeries({ legendLabels: ['Perp', 'xyz'] })],
      subIndicatorPanes: [pane],
    });
    const badges = scene.commands.flatMap((command, index) =>
      command.kind === 'roundRect' &&
      (command.paint === 'legendBadgeBackground' ||
        command.paint === 'legendDexBackground')
        ? texts(scene.commands.slice(index + 1, index + 2))
        : [],
    );
    expect(badges.toSorted()).toEqual(['Perp', 'Spot', 'xyz']);
    const region = scene.subIndicatorLegendHitRegions.find(
      (hit) => hit.compareKey === 'spot',
    )?.rect;
    expect(region).toBeDefined();
    if (!region) return;
    const paneLabels = scene.commands.filter(
      (command) =>
        command.kind === 'text' && command.centerInk && command.y >= region.y,
    );
    // The pane title, market badge and price share the action buttons' center.
    expect(paneLabels).toHaveLength(3);
    for (const label of paneLabels) {
      expect(label).toMatchObject({ y: region.y + region.height / 2 });
    }
  });

  it('centers the dot, title, badges and value on the hover action row', () => {
    const scene = buildScene({
      compareSeries: [compareSeries({ legendLabels: ['Perp', 'xyz'] })],
    });
    const region = scene.compareLegendHitRegions?.[0]?.rect;
    expect(region).toBeDefined();
    if (!region) return;
    const centerY = region.y + region.height / 2;
    const rowText = scene.commands.filter(
      (command) => command.kind === 'text' && command.centerInk === 'vertical',
    );
    expect(rowText).toHaveLength(3);
    for (const command of rowText)
      expect(command).toMatchObject({ y: centerY });
    const badges = scene.commands.filter(
      (command) =>
        command.kind === 'roundRect' &&
        (command.paint === 'legendBadgeBackground' ||
          command.paint === 'legendDexBackground'),
    );
    expect(badges).toHaveLength(2);
    for (const badge of badges) {
      if (badge.kind === 'roundRect')
        expect(badge.y + badge.height / 2).toBe(centerY);
    }
  });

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
    // Its legend row and both names in the plot are drawn over the order
    // lines.
    expect(scene.referenceLineCoverRects).toEqual(
      expect.arrayContaining([
        scene.compareLegendHitRegions?.[0]?.rect,
        getTagRect(scene.commands, 'BTC'),
        getTagRect(scene.commands, 'ETH'),
      ]),
    );
  });

  it.each([
    { height: 160, overlays: 6, panes: 0 },
    { height: 170, overlays: 4, panes: 2 },
  ])(
    'keeps all $overlays overlay controls reachable with $panes panes at height $height',
    ({ height, overlays, panes }) => {
      const series = Array.from({ length: overlays }, (_, index) =>
        compareSeries({ key: String(index), legendLabels: ['Perp'] }),
      );
      const scene = buildScene({
        height,
        compareSeries: series,
        subIndicatorPanes: Array.from({ length: panes }, (_, index) =>
          buildTradingViewNativeComparePane({
            color: '#3179F5',
            symbol: {
              color: '#3179F5',
              key: `pane-${index}`,
              mode: 'pane',
              source: {
                kind: 'hyperliquid',
                environment: 'mainnet',
                coin: 'BTC',
              },
              symbol: 'BTCUSDC',
            },
            title: 'BTCUSDC',
            values: [10, 11, 12, 13],
          }),
        ),
      });
      const regions = scene.compareLegendHitRegions ?? [];
      expect(regions.map(({ key }) => key)).toEqual(
        series.map(({ key }) => key),
      );
      regions.slice(1).forEach(({ rect }, index) => {
        const previous = regions[index].rect;
        expect(rect.y).toBeGreaterThanOrEqual(previous.y + previous.height);
      });
    },
  );

  it.each([800, 180])(
    'keeps adjacent legend action cards in their own rows at width %i',
    (width) => {
      const series = [
        compareSeries({
          key: 'perp',
          title: 'BTCUSDC',
          legendLabels: ['Perp'],
        }),
        compareSeries({
          key: 'spot',
          title: 'BTC/USDC',
          legendLabels: ['Spot'],
        }),
      ];
      const scene = buildScene({ compareSeries: series, width });
      const regions = scene.compareLegendHitRegions ?? [];
      expect(regions.map(({ key }) => key)).toEqual(['perp', 'spot']);
      const [first, second] = regions.map(({ rect }) => rect);
      expect(first.y + first.height).toBeLessThanOrEqual(second.y);
      for (const { rect } of regions) {
        // The 20px controls and both borders must fit inside a single row.
        expect(rect.height).toBeGreaterThanOrEqual(22);
      }
    },
  );

  it('draws a symbol on a scale of its own on the left axis', () => {
    const scene = buildScene({
      comparePriceAxisWidths: [56],
      compareSeries: [
        compareSeries({ key: 'btc', label: 'BTC', mode: 'priceScale' }),
      ],
    });
    const leftTexts = texts(scene.leftAxisCommands ?? []);
    expect(leftTexts.length).toBeGreaterThan(1);
    // Its name at the plot's left edge is drawn over the order lines.
    expect(scene.referenceLineCoverRects).toContainEqual(
      getTagRect(scene.commands, 'BTC'),
    );
    // Its last value, on its own column.
    expect(leftTexts).toContain('13.00');
    // The main axis stays in price.
    expect(texts(scene.commands).some((text) => text.endsWith('%'))).toBe(
      false,
    );
  });

  it('leaves a hidden symbol in the legend only, still reading its value', () => {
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
    const rowTexts = scene.commands.flatMap((command) =>
      command.kind === 'text' && command.paint === 'legendTextMuted'
        ? [command.text]
        : [],
    );
    // The value of the last bar, faded with the rest of the row.
    expect(rowTexts).toEqual(['●', 'ETH', '30.00%']);
    // No label of it on the price axis, which stays in price.
    expect(texts(scene.commands).filter((text) => text.endsWith('%'))).toEqual([
      '30.00%',
    ]);
  });

  it('gives a hidden symbol no price scale of its own', () => {
    const hidden = compareSeries({
      hidden: true,
      key: 'btc',
      label: 'BTC',
      mode: 'priceScale',
      values: [70, 71, 72, 73],
    });
    const shown = compareSeries({
      key: 'sol',
      label: 'SOL',
      mode: 'priceScale',
      values: [1, 2, 3, 4],
    });
    const prepared = prepareTradingViewNativeCompareScene({
      compareSeries: [hidden, shown],
      points: buildPoints([100, 110, 120, 130]),
      scalePointRange: { endIndex: 4, startIndex: 0 },
      visiblePointRange: { endIndex: 4, startIndex: 0 },
    });
    // The shown symbol takes the first column.
    expect(prepared.series.map((series) => series.columnIndex)).toEqual([
      null,
      0,
    ]);

    const scene = buildScene({
      comparePriceAxisWidths: [56],
      compareSeries: [hidden, shown],
    });
    const leftTexts = texts(scene.leftAxisCommands ?? []);
    expect(leftTexts).toContain('4.00');
    expect(leftTexts.some((text) => text.startsWith('7'))).toBe(false);
    // Its legend row keeps its price and change.
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'text' &&
          command.paint === 'legendTextMuted' &&
          command.text.startsWith('73.00 '),
      ),
    ).toBe(true);
  });

  it('keeps the value of a hidden symbol in the legend of its pane', () => {
    const pane = buildTradingViewNativeComparePane({
      color: '#3179F5',
      symbol: {
        color: '#3179F5',
        hidden: true,
        key: 'btc',
        mode: 'pane',
        source: { kind: 'hyperliquid', environment: 'mainnet', coin: 'BTC' },
        symbol: 'BTCUSDC',
      },
      title: 'BTCUSDC',
      values: [10, 11, 12, 13],
    });
    const scene = buildScene({ subIndicatorPanes: [pane] });
    const valueText = scene.commands.find(
      (command) => command.kind === 'text' && command.text === '13.00',
    );
    // Faded, and not in the color of the line, which is not drawn.
    expect(valueText).toMatchObject({ paint: 'legendTextMuted' });
    expect(valueText).not.toHaveProperty('customPaintId');
    expect(scene.commands.some((command) => command.kind === 'polyline')).toBe(
      false,
    );
  });
});
