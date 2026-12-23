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

/** The filled label rects of a compared symbol: its value or its name. */
function labelRects(
  commands: readonly ITradingViewNativeChartSceneCommand[],
  key: string,
) {
  return commands.flatMap((command) =>
    command.kind === 'rect' &&
    command.customPaintId === `chart.compare.${key}:fill`
      ? [command]
      : [],
  );
}

/** Text baseline of a name tag at the plot's right edge. */
function tagY(
  commands: readonly ITradingViewNativeChartSceneCommand[],
  name: string,
) {
  return commands.flatMap((command) =>
    command.kind === 'text' &&
    command.font === 'priceAxis' &&
    command.text === name
      ? [command.y]
      : [],
  )[0];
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

/** The pane of a compared symbol with the price decimals the host gives. */
function comparePane(priceDecimalPlaces: number, values: number[]) {
  return buildTradingViewNativeComparePane({
    color: '#3179F5',
    symbol: {
      color: '#3179F5',
      key: 'compared',
      mode: 'pane',
      priceDecimalPlaces,
      source: { kind: 'hyperliquid', environment: 'mainnet', coin: '@107' },
      symbol: 'COMPARED',
    },
    title: 'COMPARED',
    values,
  });
}

/** The value in the legend of that pane. */
function paneLegendValues(
  commands: readonly ITradingViewNativeChartSceneCommand[],
) {
  return commands.flatMap((command) =>
    command.kind === 'text' &&
    command.customPaintId ===
      'subIndicator:compare:compared:series:close:legend'
      ? [command.text]
      : [],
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
    // None on a bar the symbol has not loaded, nor carried across one.
    const unloadedBars = [{ endIndex: 3, startIndex: 1 }];
    expect(
      getTradingViewNativeCompareValueAt(
        [1, null, null, null],
        2,
        unloadedBars,
      ),
    ).toBeNull();
    expect(
      getTradingViewNativeCompareValueAt(
        [1, null, null, null],
        3,
        unloadedBars,
      ),
    ).toBeNull();
    expect(
      getTradingViewNativeCompareValueAt([1, null, null, 4], 3, unloadedBars),
    ).toBe(4);
  });

  it('breaks the lines over bars a symbol has not loaded', () => {
    const unloadedBars = [{ endIndex: 4, startIndex: 2 }];
    const symbol = {
      color: '#3179F5',
      key: 'btc',
      mode: 'pane' as const,
      source: {
        coin: 'BTC',
        environment: 'mainnet' as const,
        kind: 'hyperliquid' as const,
      },
      symbol: 'BTCUSDC',
    };
    // Points of each line and dots, on the main chart and in the pane.
    const draw = (values: (number | null)[], bars?: typeof unloadedBars) => {
      const scene = buildScene({
        compareSeries: [
          compareSeries({ values, ...(bars ? { unloadedBars: bars } : {}) }),
        ],
        points: buildPoints(values.map((_, index) => 100 + index * 10)),
        subIndicatorPanes: [
          buildTradingViewNativeComparePane({
            color: '#3179F5',
            symbol,
            title: 'BTCUSDC',
            ...(bars ? { unloadedBars: bars } : {}),
            values,
          }),
        ],
      });
      return (['chart.compare.eth', 'btc'] as const).map((id) =>
        scene.commands.flatMap((command): (number | 'dot')[] => {
          if (
            command.kind === 'polyline' &&
            command.customPaintId?.includes(id)
          ) {
            return [command.points.length];
          }
          return command.kind === 'circle' &&
            command.customPaintId?.includes(id)
            ? ['dot']
            : [];
        }),
      );
    };
    // Across bars the symbol did not trade in, each line joins.
    expect(draw([10, 11, null, null, 14, 15])).toEqual([[4], [4]]);
    expect(draw([10, 11, null, null, 14, 15], unloadedBars)).toEqual([
      [2, 2],
      [2, 2],
    ]);
    // The first live candle after the stretch shows as a dot.
    expect(draw([10, 11, null, null, 14], unloadedBars)).toEqual([
      [2, 'dot'],
      [2, 'dot'],
    ]);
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

  it('draws a symbol on a scale of its own right of the main axis', () => {
    const scene = buildScene({
      comparePriceAxisWidths: [56],
      compareSeries: [
        compareSeries({ key: 'btc', label: 'BTC', mode: 'priceScale' }),
      ],
    });
    const axisCommands = scene.compareAxisCommands ?? [];
    const axisTexts = texts(axisCommands);
    expect(axisTexts.length).toBeGreaterThan(1);
    // Its name at the plot's right edge is drawn over the order lines.
    expect(scene.referenceLineCoverRects).toContainEqual(
      getTagRect(scene.commands, 'BTC'),
    );
    // Its last value, on its own column.
    expect(axisTexts).toContain('13.00');
    // The main axis stays in price.
    expect(texts(scene.commands).some((text) => text.endsWith('%'))).toBe(
      false,
    );
    // Its name ends at the plot's right edge, a pixel off the main axis.
    const [tag] = labelRects(scene.commands, 'btc');
    expect(tag.x + tag.width).toBe((scene.layout?.priceAxisX ?? 0) - 1);
  });

  it('lines up the own scales from the main axis outwards', () => {
    const scene = buildScene({
      comparePriceAxisWidths: [56, 40],
      compareSeries: [
        compareSeries({ key: 'btc', label: 'BTC', mode: 'priceScale' }),
        compareSeries({ key: 'sol', label: 'SOL', mode: 'priceScale' }),
      ],
      crosshair: { visible: true, x: 200, y: 120 },
    });
    const axisCommands = scene.compareAxisCommands ?? [];
    expect(labelRects(axisCommands, 'btc')).toMatchObject([
      { width: 56, x: 0 },
    ]);
    expect(labelRects(axisCommands, 'sol')).toMatchObject([
      { width: 40, x: 56 },
    ]);
    // The crosshair reads on both scales.
    expect(
      axisCommands.flatMap((command) =>
        command.kind === 'rect' && command.paint === 'crosshairLabelBackground'
          ? [{ width: command.width, x: command.x }]
          : [],
      ),
    ).toEqual([
      { width: 56, x: 0 },
      { width: 40, x: 56 },
    ]);
  });

  it('carries the lines at the canvas edge on across the own scales', () => {
    const options = {
      comparePriceAxisWidths: [56],
      compareSeries: [compareSeries({ key: 'btc', mode: 'priceScale' })],
      subIndicatorPanes: [
        buildTradingViewNativeComparePane({
          color: '#3179F5',
          symbol: {
            color: '#3179F5',
            key: 'pane',
            mode: 'pane',
            source: {
              kind: 'hyperliquid',
              environment: 'mainnet',
              coin: 'SOL',
            },
            symbol: 'SOLUSDC',
          },
          title: 'SOLUSDC',
          values: [10, 11, 12, 13],
        }),
      ],
    } as const;
    const lines = (scene: ReturnType<typeof buildScene>, x2: number) =>
      (scene.compareAxisCommands ?? scene.commands).flatMap((command) =>
        command.kind === 'line' &&
        command.paint === 'gridSolidLine' &&
        command.x2 === x2
          ? [command.y1]
          : [],
      );
    const scene = buildScene({
      ...options,
      extendTimeAxisBorderToCanvasEdge: true,
    });
    // The time axis border and the pane's divider.
    expect(lines(scene, 56)).toHaveLength(2);
    expect(lines(scene, 56).toSorted()).toEqual(
      lines({ ...scene, compareAxisCommands: undefined }, 800).toSorted(),
    );
    expect(lines(buildScene(options), 56)).toEqual([]);
  });

  it('keeps the name of a symbol on its own scale off the main one', () => {
    // Both series end in the middle of their scales, at the same height.
    const scene = buildScene({
      comparePriceAxisWidths: [56],
      compareSeries: [
        compareSeries({
          key: 'btc',
          label: 'BTC',
          mode: 'priceScale',
          values: [10, 13, 10, 11.5],
        }),
      ],
      mainSeriesLabel: 'MAIN',
      points: buildPoints([100, 130, 100, 115]),
    });
    expect(
      Math.abs(tagY(scene.commands, 'BTC') - tagY(scene.commands, 'MAIN')),
    ).toBeGreaterThanOrEqual(20);
    // The value on its own scale stays beside the name.
    const [tag] = labelRects(scene.commands, 'btc');
    const [value] = labelRects(scene.compareAxisCommands ?? [], 'btc');
    expect(value.y).toBe(tag.y);
  });

  it.each([
    // At the height of the symbol's label, and a little above it.
    { price: 120, last: 12, plain: 0, gap: -20 },
    { price: 121, last: 12, plain: 10.75, gap: 20 },
    // Right over the main series' label, with no room between the two.
    { price: 117, last: 11.6, plain: 1.5, gap: 41.5 },
  ])(
    'keeps a label off a line that reserves its price at $price',
    ({ price, last, plain, gap }) => {
      // How far below the line's price on the axis the symbol's label is.
      const gapOf = (reservesPriceLabel: boolean) => {
        const { commands } = buildScene({
          chartComponents: [
            {
              id: 'line',
              type: 'referenceLine',
              props: {
                anchor: { type: 'price', price },
                color: '#ff0000',
                interactive: true,
                reservesPriceLabel,
                style: 'dashed',
                title: '',
              },
            },
          ],
          compareSeries: [compareSeries({ values: [10, 13, 10, last] })],
          mainSeriesLabel: 'MAIN',
          // The main series ends 15% up.
          points: buildPoints([100, 130, 100, 115]),
        });
        const line = commands.find(
          (command) =>
            command.kind === 'rect' &&
            command.customPaintId ===
              'chart.component.referenceLine.line.label',
        );
        // The symbol's name stays beside its value.
        const [value, name] = labelRects(commands, 'eth');
        expect(name.y).toBe(value.y);
        return line?.kind === 'rect' ? value.y - line.y : undefined;
      };
      expect(gapOf(true)).toBe(gap);
      // Any other line's price stays as it was.
      expect(gapOf(false)).toBe(plain);
    },
  );

  it('stacks a name above the main one where the chart ends below it', () => {
    // Both series end at the low of their scales, at the chart's bottom.
    const options = {
      mainSeriesLabel: 'MAIN',
      points: buildPoints([130, 120, 110, 100]),
    };
    const ownScale = buildScene({
      ...options,
      comparePriceAxisWidths: [56],
      compareSeries: [
        compareSeries({
          key: 'btc',
          label: 'BTC',
          mode: 'priceScale',
          values: [13, 12, 11, 10],
        }),
      ],
    });
    expect(
      tagY(ownScale.commands, 'MAIN') - tagY(ownScale.commands, 'BTC'),
    ).toBeGreaterThanOrEqual(20);
    const [tag] = labelRects(ownScale.commands, 'btc');
    const [value] = labelRects(ownScale.compareAxisCommands ?? [], 'btc');
    expect(value.y).toBe(tag.y);
    // The same on the main axis, for a symbol on the same % scale.
    const percent = buildScene({
      ...options,
      compareSeries: [compareSeries({ values: [13, 12, 11, 9.9] })],
    });
    expect(
      tagY(percent.commands, 'MAIN') - tagY(percent.commands, 'ETH'),
    ).toBeGreaterThanOrEqual(20);
  });

  it('moves a name below the main one where the chart ends above it', () => {
    // All three series end at the high of their scales, at the chart's top,
    // which has room for one label above the main series' own.
    const scene = buildScene({
      comparePriceAxisWidths: [56, 56],
      compareSeries: [
        compareSeries({ key: 'btc', label: 'BTC', mode: 'priceScale' }),
        compareSeries({ key: 'sol', label: 'SOL', mode: 'priceScale' }),
      ],
      mainSeriesLabel: 'MAIN',
    });
    const tops = ['BTC', 'MAIN', 'SOL'].map((name) =>
      tagY(scene.commands, name),
    );
    expect(tops[1] - tops[0]).toBeGreaterThanOrEqual(20);
    expect(tops[2] - tops[1]).toBeGreaterThanOrEqual(20);
    expect(labelRects(scene.commands, 'btc')[0].y).toBeGreaterThanOrEqual(0);
  });

  it.each([4, 5, 6])(
    'keeps %i labels inside the main pane with no room below the main one',
    (count) => {
      const keys = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, count);
      const scene = buildScene({
        // Every series ends at its low, where the main one's label sits on
        // the bottom edge of the main pane.
        compareSeries: keys.map((key) =>
          compareSeries({
            key,
            label: key.toUpperCase(),
            values: [13, 12, 11, 10],
          }),
        ),
        mainSeriesLabel: 'MAIN',
        points: buildPoints([130, 120, 110, 100]),
        // A pane as tall as it may get leaves the main pane its least height.
        subIndicatorPanes: [
          buildTradingViewNativeComparePane({
            color: '#3179F5',
            preferredHeight: 2000,
            symbol: {
              color: '#3179F5',
              key: 'pane',
              mode: 'pane',
              source: {
                kind: 'hyperliquid',
                environment: 'mainnet',
                coin: 'SOL',
              },
              symbol: 'SOLUSDC',
            },
            title: 'SOLUSDC',
            values: [10, 11, 12, 13],
          }),
        ],
      });
      const chartBottom =
        (scene.layout?.priceChartTop ?? 0) +
        (scene.layout?.priceChartHeight ?? 0);
      const mainY = tagY(scene.commands, 'MAIN');
      // The main label sits on the bottom edge: no label fits below it.
      expect(mainY).toBeGreaterThan(chartBottom - 20);
      const tops = keys.map((key) => {
        const rects = labelRects(scene.commands, key);
        // The value and the name.
        expect(rects).toHaveLength(2);
        for (const rect of rects) {
          expect(rect.y).toBeGreaterThanOrEqual(0);
          expect(rect.y + rect.height).toBeLessThanOrEqual(chartBottom);
        }
        expect(
          Math.abs(tagY(scene.commands, key.toUpperCase()) - mainY),
        ).toBeGreaterThanOrEqual(20);
        return rects[0].y;
      });
      // Squeezed together, but no two of them on the same spot.
      expect(new Set(tops).size).toBe(count);
    },
  );

  it('keeps part of every squeezed label in view', () => {
    // Six series end at the main one's low, in an order other than their
    // series order, and squeeze into the room above the main label.
    const ends = { a: 10.5, b: 10.6, c: 10.4, d: 10.3, e: 10.2, f: 10.1 };
    const scene = buildScene({
      compareSeries: Object.entries(ends).map(([key, end]) =>
        compareSeries({
          key,
          label: key.toUpperCase(),
          values: [13, 12, 11, end],
        }),
      ),
      mainSeriesLabel: 'MAIN',
      points: buildPoints([130, 120, 110, 100]),
      subIndicatorPanes: [
        buildTradingViewNativeComparePane({
          color: '#3179F5',
          preferredHeight: 2000,
          symbol: {
            color: '#3179F5',
            key: 'pane',
            mode: 'pane',
            source: {
              kind: 'hyperliquid',
              environment: 'mainnet',
              coin: 'SOL',
            },
            symbol: 'SOLUSDC',
          },
          title: 'SOLUSDC',
          values: [10, 11, 12, 13],
        }),
      ],
    });
    // The value labels at the axis, in the order they are drawn.
    const drawn = scene.commands.flatMap((command) =>
      command.kind === 'rect' &&
      /^chart\.compare\.[a-f]:fill$/.test(command.customPaintId ?? '') &&
      command.x >= (scene.layout?.priceAxisX ?? 0)
        ? [command]
        : [],
    );
    expect(drawn).toHaveLength(6);
    drawn.forEach((rect, index) => {
      // What the labels drawn after it leave of it.
      let visible = 0;
      let y = rect.y;
      const covers = drawn
        .slice(index + 1)
        .map((later) => [later.y, later.y + later.height])
        .filter(([top, bottom]) => bottom > rect.y && top < rect.y + 20)
        .toSorted((left, right) => left[0] - right[0]);
      for (const [top, bottom] of covers) {
        visible += Math.max(top - y, 0);
        y = Math.max(y, bottom);
      }
      visible += Math.max(rect.y + rect.height - y, 0);
      expect(visible).toBeGreaterThan(0);
    });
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
    const axisCommands = scene.compareAxisCommands ?? [];
    const axisTexts = texts(axisCommands);
    expect(axisTexts).toContain('4.00');
    expect(axisTexts.some((text) => text.startsWith('7'))).toBe(false);
    // The scale's top tick reads 4.00 too, so check the labels themselves: the
    // value on the scale and the name at the plot's right edge.
    for (const commands of [axisCommands, scene.commands]) {
      expect(labelRects(commands, 'sol')).toHaveLength(1);
      expect(labelRects(commands, 'btc')).toEqual([]);
    }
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
        priceDecimalPlaces: 3,
        source: { kind: 'hyperliquid', environment: 'mainnet', coin: 'BTC' },
        symbol: 'BTCUSDC',
      },
      title: 'BTCUSDC',
      values: [10, 11, 12, 13],
    });
    const scene = buildScene({ subIndicatorPanes: [pane] });
    // Its price as the price row reads it: no zeros after it.
    const valueText = scene.commands.find(
      (command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        command.text === '13',
    );
    // Faded, and not in the color of the line, which is not drawn.
    expect(valueText).toMatchObject({ paint: 'legendTextMuted' });
    expect(valueText).not.toHaveProperty('customPaintId');
    expect(scene.commands.some((command) => command.kind === 'polyline')).toBe(
      false,
    );
  });

  it('reads the price in a pane as the price row of the symbol own chart', () => {
    // Six price decimals, as a spot pair has: no zeros after the price.
    const pane = comparePane(6, [60.5, 61.2, 61.25, 60.972]);
    expect(
      paneLegendValues(buildScene({ subIndicatorPanes: [pane] }).commands),
    ).toEqual(['60.972']);

    // Under the crosshair, the close of its bar.
    const crosshairScene = buildScene({
      crosshair: { visible: true, x: 730, y: 50 },
      subIndicatorPanes: [pane],
    });
    expect(crosshairScene.crosshairPointIndex).toBe(2);
    expect(paneLegendValues(crosshairScene.commands)).toEqual(['61.25']);
  });

  it.each([
    ['a whole price', 3, [47_000, 47_300, 47_391, 47_395], '47395'],
    [
      'a very cheap token',
      8,
      [0.000_569, 0.000_572, 0.000_57, 0.000_568],
      '0.000568',
    ],
  ])('drops the zeros of %s in a pane', (_name, decimals, values, text) => {
    const pane = comparePane(decimals, values);
    expect(
      paneLegendValues(buildScene({ subIndicatorPanes: [pane] }).commands),
    ).toEqual([text]);
  });
});
