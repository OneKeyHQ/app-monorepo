// cspell:ignore Donchian
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import { createTradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import {
  TRADING_VIEW_NATIVE_CANDLE_BODY_WIDTH,
  TRADING_VIEW_NATIVE_CHART_DOWN_COLOR,
  TRADING_VIEW_NATIVE_CHART_TOP_PADDING,
  TRADING_VIEW_NATIVE_CHART_UP_COLOR,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_GAP,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_LENGTH,
  TRADING_VIEW_NATIVE_DATA_PANEL_TOP_GAP,
  TRADING_VIEW_NATIVE_MAX_ZOOM_SCALE,
  TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING,
} from '../chartConstants';

import { buildTradingViewNativeIndicatorSeries } from './chartIndicators';
import {
  formatTradingViewNativeCrosshairTime,
  formatTradingViewNativeDataPanelTime,
  getTradingViewNativeChartWidth,
  getTradingViewNativePriceAtY,
  getTradingViewNativePriceY,
} from './chartLayout';
import {
  type IBuildTradingViewNativeChartSceneOptions,
  buildTradingViewNativeChartScene,
  getTradingViewNativeChartScenePaintStyles,
} from './chartScene';
import {
  getTradingViewNativeCandleX,
  getTradingViewNativeVisiblePointRange,
} from './chartViewport';
import {
  createTradingViewNativeSubIndicatorRenderSnapshot,
  createTradingViewNativeSubIndicatorRenderSnapshots,
} from './subIndicatorRender';

import type { ITradingViewNativeLiquidationMapComponent } from '../types';

const POINTS: IMarketTokenKLineDataPoint[] = [
  { c: 101, h: 103, l: 98, o: 100, t: 1_700_000_000, v: 10 },
  { c: 99, h: 102, l: 97, o: 101, t: 1_700_003_600, v: 20 },
  { c: 104, h: 105, l: 98, o: 99, t: 1_700_007_200, v: 15 },
];

const CANDLE_LABELS = {
  close: 'C',
  high: 'H',
  low: 'L',
  open: 'O',
};

function buildLinearPoints(count: number): IMarketTokenKLineDataPoint[] {
  return Array.from({ length: count }, (_, index) => ({
    c: 100 + index,
    h: 102 + index,
    l: 98 + index,
    o: 99 + index,
    t: 1_700_000_000 + index * 3600,
    v: 10,
  }));
}

describe('TradingViewNative shared chart scene', () => {
  it.each([
    [80_311, 1],
    [3012.5, 2],
  ])(
    'keeps the fallback axis width stable when %s loses trailing zeros',
    (price, priceDecimalPlaces) => {
      const widthFor = (close: number) =>
        buildTradingViewNativeChartScene({
          candleIntervalSeconds: 3600,
          candleLabels: CANDLE_LABELS,
          chartType: 'candlestick',
          crosshair: { visible: false, x: 0, y: 0 },
          hasVolume: false,
          height: 400,
          measureTextWidth: (text: string) => text.length * 6,
          points: [
            { c: close, h: price + 1, l: price - 1, o: price, t: 1, v: 10 },
          ],
          priceDecimalPlaces,
          viewport: { offset: 0, zoomScale: 1 },
          watermarkOpacity: 0,
          width: 840,
        }).priceAxisWidth;
      expect(widthFor(price)).toBe(widthFor(price + 10 ** -priceDecimalPlaces));
    },
  );

  it.each([
    [1271.25, 1285.0569, '1285.0 1282.7 1280.4 1278.1 1275.8 1273.5 1271.2'],
    [1270.1, 1270.7, '1270.7 1270.6 1270.5 1270.4 1270.3 1270.2 1270.1'],
    [1270.1, 1271.3, '1271.3 1271.1 1270.9 1270.7 1270.5 1270.3 1270.1'],
    [
      1270.099_999_99,
      1270.699_999_99,
      '1270.6 1270.5 1270.4 1270.3 1270.2 1270.1 1270.0',
    ],
  ] as const)(
    'truncates interpolated ZEC ticks from %s to %s without changing OHLC',
    (minPrice, maxPrice, expected) => {
      const options = {
        candleIntervalSeconds: 3600,
        candleLabels: CANDLE_LABELS,
        chartType: 'candlestick' as const,
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: false,
        height: 400,
        measureTextWidth: (text: string) => text.length * 6,
        points: [
          { c: 999.1234, h: 1280.5, l: 998.1234, o: 999.1, t: 1, v: 10 },
        ],
        pinnedPriceRange: { minPrice, maxPrice },
        priceAxisTickCount: 7,
        priceAxisDecimalPlaces: 1,
        priceDecimalPlaces: 4,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0,
        width: 840,
      };
      const scene = buildTradingViewNativeChartScene(options);
      const ticks = scene.commands.flatMap((command) =>
        command.kind === 'text' &&
        command.font === 'priceAxis' &&
        command.paint === 'axisText'
          ? [command.text]
          : [],
      );

      expect(ticks).toEqual(expected.split(' '));
      expect(ticks.every((text) => /^\d+\.\d$/.test(text))).toBe(true);
      expect(scene.commands).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'text',
            font: 'legend',
            text: '999.1234',
          }),
        ]),
      );
    },
  );

  it.each([
    { offset: 0, zoomScale: 1, width: 840 },
    { offset: 57, zoomScale: 1.25, width: 840 },
    { offset: 0, zoomScale: 1, width: 840.5 },
    { offset: 57, zoomScale: 1.25, width: 840.5 },
  ])(
    'extends the left edge without moving existing candles (%p)',
    ({ width, ...viewport }) => {
      const toolbarWidth = 48;
      const priceAxisWidth = 60;
      const referenceWidth = getTradingViewNativeChartWidth(
        width,
        priceAxisWidth,
      );
      const points = buildLinearPoints(200);
      const state = {
        ...viewport,
        initialRightOffset: {
          type: 'chartWidthPercentage' as const,
          value: 5,
          referenceWidth,
        },
      };
      const autoScalePointRange = getTradingViewNativeVisiblePointRange({
        ...state,
        chartWidth: referenceWidth,
        pointCount: points.length,
      });
      // An extreme in the newly revealed area must not move existing candles.
      points[autoScalePointRange.startIndex] = {
        ...points[autoScalePointRange.startIndex],
        h: 1000,
        v: 10_000,
      };
      const buildScene = (canvasWidth: number) =>
        buildTradingViewNativeChartScene({
          autoScalePointRange,
          candleIntervalSeconds: 3600,
          candleLabels: CANDLE_LABELS,
          chartSettings: createTradingViewNativeChartSettings(),
          chartType: 'candlestick',
          crosshair: { visible: false, x: 0, y: 0 },
          hasVolume: true,
          height: 400,
          measureTextWidth: (text) => text.length * 6,
          points,
          priceAxisWidth,
          viewport: state,
          watermarkOpacity: 0.16,
          width: canvasWidth,
        });
      const narrow = buildScene(width - toolbarWidth);
      const wide = buildScene(width);
      expect(wide.visiblePointRange.startIndex).toBeLessThan(
        narrow.visiblePointRange.startIndex,
      );
      expect(wide.visiblePointRange.endIndex).toBe(
        narrow.visiblePointRange.endIndex,
      );
      expect(narrow.autoPriceRange).toEqual(wide.autoPriceRange);
      expect(narrow.autoPriceRange?.maxPrice).toBe(1000);
      expect(narrow.layout?.maxVolume).toBe(wide.layout?.maxVolume);
      expect(narrow.viewport).toEqual(wide.viewport);
      const candleBodies = (scene: ReturnType<typeof buildScene>) =>
        scene.commands.flatMap((command) =>
          command.kind === 'rect' &&
          command.customPaintId?.startsWith('chart.candle.body.')
            ? [command]
            : [],
        );
      const existingWideBodies = candleBodies(wide).slice(
        narrow.visiblePointRange.startIndex - wide.visiblePointRange.startIndex,
      );
      const narrowBodies = candleBodies(narrow);
      expect(narrowBodies.length).toBeGreaterThan(0);
      expect(existingWideBodies).toHaveLength(narrowBodies.length);
      narrowBodies.forEach((body, index) => {
        expect(body.x + toolbarWidth).toBeCloseTo(existingWideBodies[index].x);
        expect(body.y).toBe(existingWideBodies[index].y);
        expect(body.width).toBe(existingWideBodies[index].width);
        expect(body.height).toBe(existingWideBodies[index].height);
      });
    },
  );

  it.each(['linear', 'logarithmic'] as const)(
    'keeps a pinned crosshair at its price when the %s range changes',
    (priceScaleMode) => {
      const lines = [
        { minPrice: 90, maxPrice: 110 },
        { minPrice: 90, maxPrice: 130 },
        { minPrice: 110, maxPrice: 140 },
      ].map((pinnedPriceRange) => {
        const scene = buildTradingViewNativeChartScene({
          candleIntervalSeconds: 3600,
          chartType: 'candlestick',
          crosshair: { visible: true, x: 120, y: 17, price: 101 },
          hasVolume: false,
          height: 240,
          measureTextWidth: (text) => text.length * 6,
          candleLabels: CANDLE_LABELS,
          points: POINTS,
          pinnedPriceRange,
          priceScaleMode,
          viewport: { offset: 0, zoomScale: 1 },
          watermarkOpacity: 0.16,
          width: 320,
        });
        const horizontalLine = scene.commands.find(
          (command) =>
            command.kind === 'line' &&
            command.paint === 'crosshairLine' &&
            command.y1 === command.y2,
        );
        if (pinnedPriceRange.minPrice > 101) {
          expect(horizontalLine).toBeUndefined();
        } else {
          expect(horizontalLine).toMatchObject({
            y1: getTradingViewNativePriceY(101, scene.layout!),
          });
        }
        return horizontalLine;
      });
      expect(lines[0]).not.toEqual(lines[1]);
    },
  );

  it('formats the crosshair price with the axis display precision', () => {
    const getCrosshairText = (priceAxisDecimalPlaces?: number) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: true, x: 120, y: 83 },
        hasVolume: false,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        priceAxisDecimalPlaces,
        priceDecimalPlaces: 3,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0,
        width: 320,
      }).commands.flatMap((command) =>
        command.kind === 'text' && command.paint === 'crosshairLabelText'
          ? [command.text]
          : [],
      );

    const [axisPrecisionText] = getCrosshairText(2);
    const [fullPrecisionText] = getCrosshairText();
    expect(axisPrecisionText?.split('.')[1]?.length ?? 0).toBeLessThanOrEqual(
      2,
    );
    expect(fullPrecisionText?.split('.')[1]?.length).toBe(3);
  });

  it('slides mobile candles, trade marks and indicators beneath fixed compact axis ticks', () => {
    const points = buildLinearPoints(180).map((point, index) => ({
      ...POINTS[index % POINTS.length],
      t: point.t,
    }));
    const width = 320;
    const priceAxisWidth = 60;
    const axisX = width - priceAxisWidth;
    const viewport = { offset: 140, zoomScale: 1 };
    const { endIndex } = getTradingViewNativeVisiblePointRange({
      chartWidth: getTradingViewNativeChartWidth(width, priceAxisWidth),
      pointCount: points.length,
      ...viewport,
    });
    points[endIndex + 2] = { ...points[endIndex + 2], h: 210, l: 50 };
    const { pane } = createTradingViewNativeSubIndicatorRenderSnapshot({
      config: { id: 'obv', indicator: 'OBV' },
      points,
    });
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      candleLabels: CANDLE_LABELS,
      chartType: 'candlestick',
      compactPriceLabels: true,
      priceDecimalPlaces: 0,
      isMobileLayout: true,
      chartComponents: [
        {
          id: 'trades',
          type: 'tradeMarks',
          props: {
            marks: points.map(({ t }, index) => ({
              id: String(t),
              time: t,
              label: index % 2 === 0 ? 'B' : 'S',
              text: 'Fill',
            })),
          },
        },
      ],
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: true,
      height: 360,
      measureTextWidth: (text) => text.length * 6,
      points,
      priceAxisWidth,
      subIndicatorPanes: [pane],
      viewport,
      watermarkOpacity: 0,
      width,
    });
    const watermark = scene.commands.find(
      (command) => command.kind === 'watermark',
    );
    expect(watermark).toBeDefined();
    const priceTicks = scene.layout?.priceTicks ?? [];
    expect(priceTicks.length).toBeGreaterThan(1);
    if (watermark?.kind === 'watermark') {
      expect(watermark.rect.x + watermark.rect.width / 2).toBeCloseTo(
        width / 2,
      );
      expect(watermark.rect.y + watermark.rect.height / 2).toBeCloseTo(
        (priceTicks[0].y + priceTicks[priceTicks.length - 1].y) / 2,
      );
    }
    expect(scene.autoPriceRange).toEqual({ maxPrice: 210, minPrice: 50 });
    for (const text of ['210', '50']) {
      expect(scene.commands).toContainEqual(
        expect.objectContaining({ kind: 'text', font: 'legend', text }),
      );
    }
    let lastSeries = -1;
    const clips: number[] = [];
    const underAxis = new Set<string>();
    scene.commands.forEach((command, index) => {
      if (command.kind === 'clip')
        clips.push(command.rect.x + command.rect.width);
      if (command.kind === 'restore') clips.pop();
      if (
        command.kind === 'tradeMarkLabel' &&
        command.cx > axisX &&
        command.cx < width - 7
      ) {
        expect(clips.at(-1)).toBe(width);
        underAxis.add(command.label);
        lastSeries = index;
      }
      if (
        command.kind === 'rect' &&
        (command.paint === 'up' || command.paint === 'upVolume') &&
        command.x > axisX + priceAxisWidth / 2 &&
        command.x < width
      ) {
        expect(clips.at(-1)).toBe(width);
        underAxis.add(command.paint);
        lastSeries = index;
      }
      if (
        command.kind === 'polyline' &&
        command.points.some((point) => point.x > axisX + priceAxisWidth / 2)
      ) {
        expect(clips.at(-1)).toBe(width);
        underAxis.add('indicator');
        lastSeries = index;
      }
    });
    expect(underAxis).toEqual(
      new Set(['up', 'upVolume', 'indicator', 'B', 'S']),
    );
    const ticks = scene.commands.flatMap((command, index) =>
      command.kind === 'text' &&
      command.font === 'priceAxis' &&
      command.paint === 'axisText'
        ? [index]
        : [],
    );
    expect(ticks.length).toBeGreaterThan(0);
    expect(Math.min(...ticks)).toBeGreaterThan(lastSeries);
  });

  it('describes the complete chart without a Canvas or Skia dependency', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: true, x: 259.5, y: 80 },
      hasVolume: true,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const paints = new Set(
      scene.commands.flatMap((command) =>
        'paint' in command ? [command.paint] : [],
      ),
    );
    const text = scene.commands.flatMap((command) =>
      command.kind === 'text' ? [command.text] : [],
    );

    expect(scene.visiblePointRange).toEqual({
      endIndex: POINTS.length,
      startIndex: 0,
    });
    expect(scene.autoPriceRange).toEqual({ maxPrice: 105, minPrice: 97 });
    expect(scene.crosshairPointIndex).toBe(POINTS.length - 1);
    expect(scene.commands[0]).toMatchObject({
      height: 240,
      kind: 'rect',
      paint: 'background',
      width: 320,
    });
    expect(scene.commands.some((command) => command.kind === 'watermark')).toBe(
      true,
    );
    expect([...paints]).toEqual(
      expect.arrayContaining([
        'axisText',
        'crosshairLabelBackground',
        'crosshairLine',
        'down',
        'downVolume',
        'gridLine',
        'legendBackground',
        'up',
        'upCurrentPriceLine',
        'upVolume',
      ]),
    );
    expect(text).toEqual(
      expect.arrayContaining(['O', 'H', 'L', 'C', '+5 (+5.05%)', 'Volume']),
    );
    expect(
      scene.commands.filter((command) => command.kind === 'clip'),
    ).toHaveLength(
      scene.commands.filter((command) => command.kind === 'restore').length,
    );

    const priceAxisX = 320 - scene.priceAxisWidth;
    const timeAxisBorder = scene.commands.find(
      (command) => command.kind === 'line' && command.paint === 'gridSolidLine',
    );
    expect(timeAxisBorder).toMatchObject({ x1: 0, x2: priceAxisX });
    const priceAxisTextX = scene.commands.flatMap((command) =>
      command.kind === 'text' &&
      command.font === 'priceAxis' &&
      command.paint === 'axisText' &&
      command.x >= priceAxisX
        ? [command.x]
        : [],
    );
    expect(priceAxisTextX.length).toBeGreaterThan(0);
    expect(new Set(priceAxisTextX)).toEqual(
      new Set([priceAxisX + TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING]),
    );
  });

  it('normalizes invalid viewport bounds before producing commands', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: () => 0,
      candleLabels: CANDLE_LABELS,
      points: [],
      viewport: { offset: 999, zoomScale: 999 },
      watermarkOpacity: 0.08,
      width: 320,
    });

    expect(scene.viewport).toEqual({
      offset: 0,
      zoomScale: TRADING_VIEW_NATIVE_MAX_ZOOM_SCALE,
    });
    expect(scene.crosshairPointIndex).toBeNull();
    expect(scene.visiblePointRange).toEqual({ endIndex: 0, startIndex: 0 });
    expect(scene.commands.map((command) => command.kind)).toEqual([
      'rect',
      'watermark',
    ]);
  });

  it('centers the watermark on the price grid with a reserved axis and sub-pane', () => {
    const height = 360;
    const timeAxisHeight = 20;
    const width = 320;
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height,
      isMobileLayout: true,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      priceAxisWidth: 64,
      subIndicatorPanes: createTradingViewNativeSubIndicatorRenderSnapshots({
        configs: [{ id: 'RSI', indicator: 'RSI' }],
        points: POINTS,
      }).map(({ pane }) => pane),
      timeAxisHeight,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width,
    });
    const watermark = scene.commands.find(
      (command) => command.kind === 'watermark',
    );
    const paneTopBorder = scene.commands.find(
      (command) =>
        command.kind === 'line' &&
        command.paint === 'gridSolidLine' &&
        command.y1 === 284 &&
        command.y2 === 284,
    );
    expect(paneTopBorder).toBeDefined();
    expect(watermark).toMatchObject({
      kind: 'watermark',
      rect: { width: 61.952, x: 97.024 },
    });
    const priceTicks = scene.layout?.priceTicks ?? [];
    expect(priceTicks.length).toBeGreaterThan(1);
    if (watermark?.kind === 'watermark') {
      expect(watermark.rect.x + watermark.rect.width / 2).toBeCloseTo(128);
      expect(watermark.rect.y + watermark.rect.height / 2).toBeCloseTo(
        (priceTicks[0].y + priceTicks[priceTicks.length - 1].y) / 2,
      );
    }
  });

  it('applies persisted display settings to the shared render scene', () => {
    const chartSettings = createTradingViewNativeChartSettings();
    chartSettings.background = {
      style: 'gradient',
      colors: ['#010203', '#040506'],
    };
    chartSettings.grid.style = 'none';
    chartSettings.options.yAxis = false;
    chartSettings.options.crossLine = false;
    chartSettings.options.latestPrice = false;
    chartSettings.options.priceChange = false;
    chartSettings.candles.body.enabled = false;
    chartSettings.candles.wick.enabled = false;
    chartSettings.candles.border = {
      enabled: true,
      upColor: '#112233',
      downColor: '#445566',
    };

    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartSettings,
      chartType: 'candlestick',
      crosshair: { visible: true, x: 264.5, y: 80 },
      currentPriceLabel: '104.00',
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });

    expect(scene.commands[0]).toEqual({
      colors: ['#010203', '#040506'],
      kind: 'linearGradientRect',
      rect: { height: 240, width: 320, x: 0, y: 0 },
    });
    expect(scene.priceAxisWidth).toBe(0);
    expect(scene.crosshairPointIndex).toBeNull();
    expect(
      scene.commands.some(
        (command) => 'paint' in command && command.paint === 'gridLine',
      ),
    ).toBe(false);
    expect(
      scene.commands.some(
        (command) =>
          'paint' in command &&
          (command.paint === 'upCurrentPriceLine' ||
            command.paint === 'downCurrentPriceLine'),
      ),
    ).toBe(false);
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'text' && command.text.includes('(+5.05%)'),
      ),
    ).toBe(false);
    expect(
      scene.commands.flatMap((command) =>
        command.kind === 'rect' &&
        command.customPaintId?.startsWith('chart.candle.')
          ? [command.customPaintId]
          : [],
      ),
    ).toEqual([
      'chart.candle.border.up',
      'chart.candle.border.down',
      'chart.candle.border.up',
    ]);
    expect(scene.customPaintStyles['chart.candle.border.up']).toMatchObject({
      color: '#112233',
      drawStyle: 'stroke',
    });
  });

  it('does not layer a matching translucent border over the candle body', () => {
    const chartSettings = createTradingViewNativeChartSettings();
    chartSettings.candles.body = {
      enabled: true,
      downColor: 'rgba(200, 0, 0, 0.5)',
      upColor: 'rgba(0, 160, 80, 0.5)',
    };
    chartSettings.candles.border = {
      ...chartSettings.candles.body,
      enabled: true,
    };

    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartSettings,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const candlePaintIds = scene.commands.flatMap((command) =>
      command.kind === 'rect' &&
      command.customPaintId?.startsWith('chart.candle.')
        ? [command.customPaintId]
        : [],
    );

    expect(candlePaintIds).toEqual(
      expect.arrayContaining([
        'chart.candle.body.up',
        'chart.candle.body.down',
      ]),
    );
    expect(candlePaintIds.some((paintId) => paintId.includes('.border.'))).toBe(
      false,
    );
  });

  it('styles the latest price, grid, and crosshair from settings', () => {
    const chartSettings = createTradingViewNativeChartSettings();
    chartSettings.grid = {
      style: 'horizontal',
      horizontalColor: '#111111',
      verticalColor: '#222222',
    };
    chartSettings.crossLine = { color: '#ABCDEF', style: 'solid' };
    chartSettings.latestPriceLine = {
      upColor: '#123456',
      downColor: '#654321',
      style: 'solid',
    };

    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartSettings,
      chartType: 'candlestick',
      crosshair: { visible: true, x: 264.5, y: 80 },
      currentPriceLabel: '104.00',
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });

    expect(scene.customPaintStyles['chart.crosshair']).toMatchObject({
      color: '#ABCDEF',
      dash: undefined,
    });
    // The latest price line stays dashed even when a solid style was stored.
    expect(scene.customPaintStyles['chart.latestPrice.line.up']).toMatchObject({
      color: '#123456',
      dash: [
        TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_LENGTH,
        TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_GAP,
      ],
    });
    expect(
      scene.commands.find(
        (command) => command.kind === 'text' && command.text === '104.00',
      ),
    ).toBeDefined();
    expect(
      scene.commands.some(
        (command) =>
          'customPaintId' in command &&
          command.customPaintId === 'chart.grid.vertical',
      ),
    ).toBe(false);
  });

  describe('with a liquidation map', () => {
    const buildWithMap = (
      props: Partial<ITradingViewNativeLiquidationMapComponent['props']> = {},
      liquidationMapPointer?: { x: number; y: number } | null,
      crosshair = { visible: false, x: 0, y: 0 },
      lastTradedPrice?: number,
      viewport = { offset: 0, zoomScale: 1 },
      others: IBuildTradingViewNativeChartSceneOptions['chartComponents'] = [],
      options: Partial<IBuildTradingViewNativeChartSceneOptions> = {},
    ) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartComponents: [
          ...others,
          {
            id: 'map',
            type: 'liquidationMap',
            props: {
              groups: [
                {
                  buckets: [
                    {
                      priceLow: 102,
                      priceHigh: 103,
                      side: 'short',
                      notionalUsd: 1000,
                    },
                  ],
                },
              ],
              longColor: '#ff0000',
              shortColor: '#00ff00',
              ...props,
            },
          },
        ],
        chartSettings: createTradingViewNativeChartSettings(),
        chartType: 'candlestick',
        crosshair,
        hasVolume: false,
        height: 240,
        lastTradedPrice,
        liquidationMapPointer,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        viewport,
        watermarkOpacity: 0.16,
        width: 320,
        ...options,
      });
    const countHorizontalGridLines = (
      scene: ReturnType<typeof buildTradingViewNativeChartScene>,
    ) =>
      scene.commands.filter(
        (command) =>
          'customPaintId' in command &&
          command.customPaintId === 'chart.grid.horizontal',
      ).length;

    it('hides the horizontal grid while it draws', () => {
      expect(countHorizontalGridLines(buildWithMap())).toBe(0);
      expect(
        countHorizontalGridLines(buildWithMap({ groups: [] })),
      ).toBeGreaterThan(0);
    });

    it('grows a price axis it measures by the room of a rail on the right', () => {
      const dock = buildWithMap();
      expect(buildWithMap({ layout: 'rail' }).priceAxisWidth).toBe(
        dock.priceAxisWidth + 64,
      );
      expect(
        buildWithMap({ layout: 'rail', side: 'left' }).priceAxisWidth,
      ).toBe(dock.priceAxisWidth);
    });

    it('leaves the plot beside a rail on the left as it is without a map', () => {
      const rail = buildWithMap({ layout: 'rail', side: 'left' });
      expect(rail.stripCommands).not.toHaveLength(0);
      const { commands } = buildWithMap({ groups: [] });
      expect(commands).toEqual(expect.arrayContaining(rail.commands));
    });

    it('draws the narrower candles beside a rail at the smallest zoom', () => {
      const viewport = { offset: 0, zoomScale: 0.18 };
      const scene = buildWithMap({}, null, undefined, undefined, viewport);
      expect(scene.viewport).toEqual(viewport);
    });

    it('keeps presses off what a rail covers', () => {
      // On the right it stands in the room the price axis grew by.
      const right = buildWithMap({ layout: 'rail' });
      expect(right.overlayRects).toEqual([
        {
          height: right.layout?.priceChartHeight,
          width: 64,
          x: 320 - 64,
          y: TRADING_VIEW_NATIVE_CHART_TOP_PADDING,
        },
      ]);
      // Bars under the candles cover nothing.
      expect(buildWithMap().overlayRects).toEqual([]);
    });

    it('starts the highest and the lowest price at their candles beside a rail', () => {
      // Panned until the candles with them are 19.5 and 13.5 from the left.
      const labelOf = (text: string, side?: 'left') => {
        const { commands } = buildWithMap(
          side ? { layout: 'rail', side } : {},
          undefined,
          undefined,
          undefined,
          { offset: -240, zoomScale: 1 },
        );
        const index = commands.findIndex(
          (command) =>
            command.kind === 'text' &&
            command.font === 'legend' &&
            command.text === text,
        );
        return commands.slice(index - 1, index + 1);
      };
      expect(labelOf('105.00')).toMatchObject([{ x2: 27.5 }, { x: 30.5 }]);
      expect(labelOf('105.00', 'left')).toEqual(labelOf('105.00'));
      expect(labelOf('97.00', 'left')).toEqual(labelOf('97.00'));
    });

    // OK-70080, OK-70083: a total docked on the left was drawn under both.
    it.each(['area', 'line'] as const)(
      'moves a total with the %s off the highest price and trade marks',
      (style) => {
        const mark = { id: 'B', label: 'B' as const, text: '' };
        const line = { color: '#111', interactive: false, title: 'Long' };
        const others: IBuildTradingViewNativeChartSceneOptions['chartComponents'] =
          [
            {
              id: 'trades',
              type: 'tradeMarks',
              props: { marks: [{ ...mark, time: POINTS[0].t }] },
            },
            {
              id: 'position',
              type: 'referenceLine',
              props: {
                ...line,
                style: 'dashed',
                anchor: { type: 'price', price: 103 },
                label: { backgroundColor: '#fff', color: '#111', offset: 0 },
              },
            },
          ];
        const expectTop = (y: number, side: 'left' | 'right', count = 0) => {
          const { commands } = buildWithMap(
            {
              backgroundColor: '#ffffff',
              cumulative: { longLabel: 'L', shortLabel: 'S', style },
              guideColor: '#111111',
              side,
            },
            undefined,
            undefined,
            101,
            { offset: -240, zoomScale: 1 },
            others?.slice(0, count),
          );
          const customPaintId = 'liquidationMap:map:totalBackground';
          // The background and the text move as one.
          for (const part of [
            { customPaintId, y: expect.closeTo(y) as number },
            { text: 'S $1K', y: expect.closeTo(y + 11) as number },
          ]) {
            expect(commands).toContainEqual(expect.objectContaining(part));
          }
        };
        const top = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
        // The label of the highest price is 11 high, its middle at the top.
        expectTop(top + 5.5 + 3, 'left');
        // The mark over the first candle ends at 60.34.
        expectTop(60.34 + 3, 'left', 1);
        expectTop(top + 3, 'right', 1);
        // The label of the position is 24 high, its middle at 70.
        expectTop(82 + 3, 'left', 2);
      },
    );

    // OK-70094: the label of the what-if line covered the total at its height.
    it.each([
      ['what-if line or an order', 'order'],
      ['position', undefined],
    ] as const)('moves a total off the label of a %s', (_, variant) => {
      const total = { notionalUsd: 1000 };
      const buckets = [
        { ...total, side: 'long' as const, priceLow: 98, priceHigh: 99 },
        { ...total, side: 'short' as const, priceLow: 102, priceHigh: 103 },
      ];
      const build = (lineY?: number) => {
        const { layout } = buildWithMap();
        const price =
          lineY && getTradingViewNativePriceAtY({ ...layout!, y: lineY });
        const label = { backgroundColor: '#fff', color: '#111', offset: 10 };
        const { commands, referenceLineHitRegions } = buildWithMap(
          {
            cumulative: { longLabel: 'L', shortLabel: 'S', style: 'area' },
            groups: [{ buckets }],
            guideColor: '#111',
            side: 'left',
          },
          undefined,
          undefined,
          101,
          undefined,
          price
            ? [
                {
                  id: 'line',
                  type: 'referenceLine',
                  props: {
                    anchor: { type: 'price', price },
                    color: '#111',
                    interactive: false,
                    label: { ...label, variant },
                    style: 'dashed',
                    title: 'Line',
                  },
                },
              ]
            : [],
        );
        const [short, long] = ['S $1K', 'L $1K'].map((text) =>
          commands.flatMap((command) =>
            command.kind === 'text' && command.text === text
              ? [command.y - 11]
              : [],
          ),
        );
        return {
          label: referenceLineHitRegions?.find(({ isLine }) => !isLine)?.rect,
          long: long[0],
          short: short[0],
        };
      };
      const rest = build();
      // The line stands in the middle of the total, 15 high.
      const onShort = build(rest.short + 7.5);
      const onLong = build(rest.long + 7.5);
      const { height } = onShort.label!;
      expect(onShort.short).toBeCloseTo(onShort.label!.y + height + 3);
      expect(onLong.long).toBeCloseTo(onLong.label!.y - 15 - 3);
      // The other total, and both of them beside a line elsewhere, stay.
      expect([onShort.long, onLong.short]).toEqual([rest.long, rest.short]);
      expect(build(120)).toMatchObject({ long: rest.long, short: rest.short });
    });

    // The label of the highest price covers the corner of the shorts total, or
    // that of the lowest price the corner of the longs total.
    describe.each([
      ['a single chart', 637, 523],
      ['a panel of a 2x2 split', 318, 230],
      ['a small floating window', 420, 280],
    ] as const)('in %s', (_, width, height) => {
      const place = (
        side: 'short' | 'long',
        docked: 'left' | 'right',
        // For shorts, between 100 and 200. Longs have it upside down.
        { low, price }: { low: number; price: number },
      ) => {
        const at = (value: number) => (side === 'short' ? value : 300 - value);
        const build = (count: number) => {
          const corner = docked === 'left' ? 0 : count - 1;
          const points = Array.from({ length: count }, (__, index) => {
            const near = at(index === corner ? 200 : 199);
            const far = at(index === count - 1 - corner ? 100 : low);
            return {
              c: at(price),
              h: Math.max(near, far),
              l: Math.min(near, far),
              o: at(price),
              t: 1_700_000_000 + index * 3600,
              v: 10,
            };
          });
          const labels = { longLabel: 'Longs', shortLabel: 'Shorts' };
          const total = { notionalUsd: 1000 };
          const buckets = [
            { ...total, side: 'long' as const, priceLow: 101, priceHigh: 102 },
            { ...total, side: 'short' as const, priceLow: 198, priceHigh: 199 },
          ];
          return buildWithMap(
            {
              cumulative: { ...labels, style: 'area' },
              groups: [{ buckets }],
              guideColor: '#111',
              side: docked,
            },
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { height, points, width },
          );
        };
        // As many candles as fill the plot, 6px each.
        const { commands, layout } = build(
          Math.floor(build(3).layout!.priceAxisX / 6),
        );
        const topOf = (text: string) =>
          commands.flatMap((command) =>
            command.kind === 'text' && command.text === text
              ? [command.y - 11]
              : [],
          )[0];
        const top = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
        const corners = {
          long: top + layout!.priceChartHeight - 18,
          short: top + 3,
        };
        const totals = { long: topOf('Longs $1K'), short: topOf('Shorts $1K') };
        const other = side === 'short' ? 'long' : 'short';
        expect(totals[other]).toBeCloseTo(corners[other]);
        return {
          corner: corners[side],
          total: totals[side],
          // The first place past this price, or past the label of the highest.
          past: (value: number, labelHeight = 0) => {
            const y = getTradingViewNativePriceY(at(value), layout!);
            return side === 'short'
              ? y + labelHeight / 2 + 3
              : y - labelHeight / 2 - 18;
          },
        };
      };

      it.each([
        ['short', 'right'],
        ['short', 'left'],
        ['long', 'right'],
        ['long', 'left'],
      ] as const)(
        'keeps the %s total on its side, on the %s',
        (side, docked) => {
          // Past the candles where they leave room before the price.
          const free = place(side, docked, { low: 190, price: 130 });
          expect(free.total).toBeCloseTo(free.past(190));
          // Under the candles that reach past the price, clear of the label.
          const covered = place(side, docked, { low: 140, price: 150 });
          expect(covered.total).toBeCloseTo(covered.past(200, 11));
          // In its corner with the price right beside it.
          const none = place(side, docked, { low: 190, price: 196 });
          expect(none.total).toBeCloseTo(none.corner);
        },
      );
    });

    it('follows the pointer given for it, over the crosshair', () => {
      const { layout } = buildWithMap();
      const priceAxisX = layout?.priceAxisX ?? 0;
      const point = {
        x: priceAxisX - 10,
        y: getTradingViewNativePriceY(102.5, layout!),
      };

      expect(buildWithMap({}, point).liquidationMapHover).toMatchObject({
        priceLow: 102,
        priceHigh: 103,
      });
      // Without a pointer of its own the map follows the crosshair...
      expect(
        buildWithMap({}, undefined, { visible: true, ...point })
          .liquidationMapHover,
      ).toBeDefined();
      // ...but a pointer that left wins over a crosshair still drawn.
      expect(
        buildWithMap({}, null, { visible: true, ...point }).liquidationMapHover,
      ).toBeUndefined();
    });

    it('measures from the last traded price where the last point closes away from it', () => {
      const { layout } = buildWithMap();
      const point = {
        x: (layout?.priceAxisX ?? 0) - 10,
        y: getTradingViewNativePriceY(102.5, layout!),
      };
      const isShortFaded = (
        scene: ReturnType<typeof buildTradingViewNativeChartScene>,
      ) =>
        scene.commands.some(
          (command) =>
            'customPaintId' in command &&
            command.customPaintId?.endsWith(':short:faded'),
        );

      // The last point closes at 104, past the shorts at 102 to 103.
      const byClose = buildWithMap({}, point);
      expect(byClose.liquidationMapHover?.referencePrice).toBe(104);
      expect(isShortFaded(byClose)).toBe(true);
      // An averaged candle closes there while the trade is at 101: the shorts
      // are still ahead of the price.
      const byTrade = buildWithMap({}, point, undefined, 101);
      expect(byTrade.liquidationMapHover?.referencePrice).toBe(101);
      expect(isShortFaded(byTrade)).toBe(false);
    });

    describe.each([
      ['no level in view', [{ notionalUsd: 1, priceHigh: 210, priceLow: 200 }]],
      ['no data', []],
    ])('that has %s', (_, levels) => {
      const layout = buildWithMap().layout!;
      const bottom =
        TRADING_VIEW_NATIVE_CHART_TOP_PADDING + layout.priceChartHeight;
      const build = (
        side: 'left' | 'right',
        lines: { offset: number; variant?: 'order'; y: number }[] = [],
        viewport?: { offset: number; zoomScale: number },
      ) => {
        const { commands, referenceLineRects } = buildWithMap(
          {
            emptyNote: { backgroundColor: '#fff', color: '#999', text: 'None' },
            groups: levels.map((level) => ({
              buckets: [{ ...level, side: 'short' }],
            })),
            side,
          },
          undefined,
          undefined,
          101,
          viewport,
          lines.map(({ offset, variant, y }, index) => ({
            id: `line-${index}`,
            type: 'referenceLine',
            props: {
              anchor: {
                type: 'price',
                price: getTradingViewNativePriceAtY({ ...layout, y })!,
              },
              color: '#111',
              interactive: false,
              label: {
                backgroundColor: '#fff',
                color: '#111',
                offset,
                variant,
              },
              style: 'dashed',
              title: 'Line',
            },
          })),
        );
        const [note] = commands.flatMap((command) =>
          command.kind === 'rect' &&
          command.customPaintId === 'liquidationMap:map:emptyBackground'
            ? [command]
            : [],
        );
        return { commands, note, rects: referenceLineRects! };
      };

      it.each(['left', 'right'] as const)(
        'keeps its text off lines and their labels (%s)',
        (side) => {
          const rest = build(side).note;
          expect(rest.y).toBe(bottom - 18);
          const order = { variant: 'order' as const, up: 0 };
          for (const lines of [
            [{ ...order, offset: 10 }],
            [{ ...order, offset: rest.x - 5 }],
            // A position.
            [{ offset: 16, up: 0 }],
            // Labels that push each other away from their lines.
            [
              { ...order, offset: 10 },
              { ...order, offset: 10, up: 6 },
            ],
          ]) {
            const tops: number[] = [];
            for (let y = bottom - 60; y <= bottom; y += 1) {
              const { note, rects } = build(
                side,
                lines.map(({ up, ...line }) => ({ ...line, y: y - up })),
              );
              expect(rects).toHaveLength(lines.length * 2);
              for (const rect of rects) {
                expect(
                  rect.x >= note.x + note.width ||
                    rect.x + rect.width <= note.x ||
                    rect.y >= note.y + note.height ||
                    rect.y + rect.height <= note.y,
                ).toBe(true);
              }
              tops.push(note.y);
            }
            // One step up, and then down along with what is on its place.
            expect(tops[0]).toBe(rest.y);
            expect(
              tops.filter((top, index) => top < tops[index - 1]),
            ).toHaveLength(1);
          }
        },
      );

      it('keeps its text in place under candles and the label of the lowest price', () => {
        const { commands, note } = build('left', [], {
          offset: -240,
          zoomScale: 1,
        });
        // The label is 11 high, its middle at the end of the pane.
        expect(commands).toContainEqual(
          expect.objectContaining({ font: 'legend', text: '97.00', x: 24.5 }),
        );
        expect(note).toMatchObject({ width: 32, x: 0, y: bottom - 18 });
      });
    });
  });

  it('renders active overlays and includes Bollinger bands in auto scale', () => {
    const indicatorPoints = Array.from({ length: 25 }, (_, index) => {
      const close = index < 10 ? 0 : 100;
      return {
        c: close,
        h: close + 1,
        l: close - 1,
        o: close,
        t: 1_700_000_000 + index * 3600,
        v: 10,
      };
    });
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['MA', 'EMA', 'BOLL', 'SAR']),
      points: indicatorPoints,
    });
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      indicatorSeries,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: indicatorPoints,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const indicatorPaints = scene.commands.flatMap((command) =>
      'paint' in command && command.paint.startsWith('indicator')
        ? [command.paint]
        : [],
    );
    const priceAxisText = scene.commands.flatMap((command) =>
      command.kind === 'text' && command.font === 'priceAxis'
        ? [command.text]
        : [],
    );

    expect(indicatorPaints).toEqual(
      expect.arrayContaining([
        'indicatorOrangeStroke',
        'indicatorPinkStroke',
        'indicatorCyanStroke',
        'indicatorSarPoint',
      ]),
    );
    const mainIndicatorLegendLabels = scene.commands.flatMap((command) =>
      command.kind === 'text' &&
      command.font === 'legend' &&
      /^(?:MA|EMA)\d+$/.test(command.text)
        ? [command]
        : [],
    );
    expect(mainIndicatorLegendLabels.map(({ text }) => text)).toEqual([
      'MA5',
      'MA10',
      'MA20',
      'EMA5',
      'EMA10',
      'EMA20',
    ]);
    expect(
      mainIndicatorLegendLabels.every((command) =>
        command.customPaintId?.endsWith(':legend'),
      ),
    ).toBe(true);
    const maLegendYValues = [
      ...new Set(
        mainIndicatorLegendLabels
          .filter(({ text }) => text.startsWith('MA'))
          .map(({ y }) => y),
      ),
    ];
    const emaLegendYValues = [
      ...new Set(
        mainIndicatorLegendLabels
          .filter(({ text }) => text.startsWith('EMA'))
          .map(({ y }) => y),
      ),
    ];
    expect(maLegendYValues).toHaveLength(1);
    expect(emaLegendYValues).toHaveLength(1);
    const [maLegendY] = maLegendYValues;
    const [emaLegendY] = emaLegendYValues;
    if (maLegendY !== undefined && emaLegendY !== undefined) {
      const priceLegendYValues = scene.commands.flatMap((command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        ['O', 'H', 'L', 'C'].includes(command.text)
          ? [command.y]
          : [],
      );
      expect(priceLegendYValues.length).toBeGreaterThan(0);
      expect(maLegendY).toBeGreaterThan(Math.max(...priceLegendYValues));
      expect(emaLegendY).toBeGreaterThan(maLegendY);
    }
    const bollFillIndex = scene.commands.findIndex(
      (command) =>
        command.kind === 'polygon' &&
        command.customPaintId === 'chart.mainIndicator.BOLL.boll-upper:fill',
    );
    const firstCandleIndex = scene.commands.findIndex(
      (command) => command.kind === 'rect' && command.paint === 'up',
    );
    expect(bollFillIndex).toBeGreaterThan(-1);
    expect(bollFillIndex).toBeLessThan(firstCandleIndex);
    expect(priceAxisText).toContain('-50.00');
    expect(Math.max(...priceAxisText.map(Number))).toBeGreaterThan(101);
  });

  it('uses configured main-indicator paint styles', () => {
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['MA']),
      indicatorSettings: {
        MA: {
          active: true,
          id: 'MA',
          lines: {
            'line:0': {
              color: '#123456',
              enabled: true,
              period: 2,
              style: 'dashed',
            },
          },
          parameters: {},
          transparency: 25,
        },
      },
      points: POINTS,
    });
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      indicatorSeries,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const customPaintId = 'chart.mainIndicator.MA.ma-1';

    expect(scene.customPaintStyles[customPaintId]).toMatchObject({
      color: '#123456',
      dash: [6, 4],
      opacity: 0.75,
      strokeWidth: 1,
    });
    expect(
      scene.commands.some(
        (command) =>
          'customPaintId' in command && command.customPaintId === customPaintId,
      ),
    ).toBe(true);
  });

  it('renders the BOLL fill without hidden boundary strokes', () => {
    const points = buildLinearPoints(25);
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['BOLL']),
      indicatorSettings: {
        BOLL: {
          active: true,
          id: 'BOLL',
          lines: {
            background: {
              color: '#FFAA00',
              enabled: true,
              period: 0,
              style: 'solid',
            },
            lower: {
              color: '#FFAA00',
              enabled: false,
              period: 0,
              style: 'solid',
            },
            middle: {
              color: '#FFAA00',
              enabled: false,
              period: 0,
              style: 'solid',
            },
            upper: {
              color: '#FFAA00',
              enabled: false,
              period: 0,
              style: 'solid',
            },
          },
          parameters: { deviation: 2, period: 20 },
          transparency: 0,
        },
      },
      points,
    });
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      indicatorSeries,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });

    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'polygon' &&
          command.customPaintId === 'chart.mainIndicator.BOLL.boll-upper:fill',
      ),
    ).toBe(true);
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'polyline' &&
          (command.customPaintId === 'chart.mainIndicator.BOLL.boll-upper' ||
            command.customPaintId === 'chart.mainIndicator.BOLL.boll-lower'),
      ),
    ).toBe(false);
  });

  it('uses the previous close for the selected bar change', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: true,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: [
        { c: 100_000, h: 100_500, l: 99_500, o: 99_800, t: 1, v: 10 },
        { c: 101_000, h: 102_500, l: 101_000, o: 102_000, t: 2, v: 10 },
      ],
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });

    const changeText = scene.commands.find(
      (command) => command.kind === 'text' && command.text.includes('(+1%)'),
    );
    expect(changeText).toMatchObject({
      text: '+1000 (+1%)',
    });
    expect(changeText?.kind).toBe('text');
    if (changeText?.kind === 'text') {
      expect(changeText.y).toBeGreaterThan(20);
    }
  });

  it('omits empty volume and keeps small positive volume visible', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: true,
      height: 240,
      measureTextWidth: () => 0,
      candleLabels: CANDLE_LABELS,
      points: [
        { ...POINTS[0], v: 0 },
        { ...POINTS[1], v: 100 },
        { ...POINTS[2], v: 0.000_001 },
      ],
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const volumeBarHeights = scene.commands.flatMap((command) =>
      command.kind === 'rect' &&
      (command.paint === 'upVolume' || command.paint === 'downVolume')
        ? [command.height]
        : [],
    );

    expect(volumeBarHeights).toHaveLength(2);
    expect(volumeBarHeights).toContain(1);
  });

  it('renders volume-axis ticks and a volume crosshair label', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: true, x: 352, y: 250.8 },
      hasVolume: true,
      height: 300,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      priceAxisWidth: 44,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 402,
    });
    const volumeAxisText = scene.commands.flatMap((command) =>
      command.kind === 'text' &&
      command.font === 'priceAxis' &&
      command.paint === 'axisText' &&
      command.y > 225.6
        ? [command.text]
        : [],
    );
    const crosshairValueText = scene.commands.find(
      (command) =>
        command.kind === 'text' &&
        command.font === 'priceAxis' &&
        command.paint === 'crosshairLabelText',
    );

    expect(volumeAxisText).toEqual(['13.3333', '6.66667']);
    expect(crosshairValueText).toMatchObject({ text: '10' });
  });

  it('hides the volume legend when the token has no volume', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS.map((point) => ({ ...point, v: 0 })),
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const text = scene.commands.flatMap((command) =>
      command.kind === 'text' ? [command.text] : [],
    );

    expect(text).not.toContain('Volume');
    expect(
      scene.commands.some(
        (command) =>
          'paint' in command &&
          (command.paint === 'upVolume' || command.paint === 'downVolume'),
      ),
    ).toBe(false);
  });

  it('maps semantic paints to the same platform-neutral colors', () => {
    const styles = getTradingViewNativeChartScenePaintStyles({
      axisText: '#111111',
      background: '#222222',
      grid: '#333333',
      line: '#444444',
    });

    expect(styles.up.color).toBe(TRADING_VIEW_NATIVE_CHART_UP_COLOR);
    expect(styles.down.color).toBe(TRADING_VIEW_NATIVE_CHART_DOWN_COLOR);
    expect(styles.gridLine.dash).toEqual([2, 4]);
    expect(styles.crosshairLine.opacity).toBe(0.6);
    expect(styles.line.color).toBe('#444444');
    expect(styles.areaFill).toMatchObject({
      color: TRADING_VIEW_NATIVE_CHART_UP_COLOR,
      opacity: 0.12,
    });
    expect(styles.areaStroke).toMatchObject({
      color: TRADING_VIEW_NATIVE_CHART_UP_COLOR,
      drawStyle: 'stroke',
      strokeCap: 'round',
      strokeJoin: 'round',
      strokeWidth: 2,
    });
    expect(styles.lineStroke).toMatchObject({
      color: '#444444',
      drawStyle: 'stroke',
      strokeCap: 'round',
      strokeJoin: 'round',
      strokeWidth: 2,
    });
  });

  it('describes a themed line while retaining directional current price', () => {
    const linePoints: IMarketTokenKLineDataPoint[] = [
      { c: 200, h: 200, l: 200, o: 200, t: 1_700_000_000, v: 10 },
      { c: 100, h: 200, l: 100, o: 200, t: 1_700_003_600, v: 20 },
      { c: 110, h: 110, l: 90, o: 90, t: 1_700_007_200, v: 15 },
    ];
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'line',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: true,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: linePoints,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const line = scene.commands.find((command) => command.kind === 'polyline');
    const endpoint = scene.commands.find(
      (command) => command.kind === 'circle',
    );
    const text = scene.commands.flatMap((command) =>
      command.kind === 'text' ? [command.text] : [],
    );
    const linePrice = scene.commands.find(
      (command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        command.text === '110',
    );
    const linePriceChange = scene.commands.find(
      (command) => command.kind === 'text' && command.text === '+10 (+10%)',
    );

    expect(line).toMatchObject({
      kind: 'polyline',
      paint: 'lineStroke',
    });
    expect(line && 'points' in line ? line.points : []).toHaveLength(
      linePoints.length,
    );
    expect(endpoint).toMatchObject({
      kind: 'circle',
      paint: 'line',
      radius: 2.5,
    });
    expect(linePrice).toMatchObject({ paint: 'line' });
    expect(linePriceChange).toMatchObject({ paint: 'up' });
    expect(text).toEqual(expect.arrayContaining(['Price', '+10 (+10%)']));
    expect(text).not.toEqual(expect.arrayContaining(['O', 'H', 'L', 'C']));
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'line' && command.paint === 'upCurrentPriceLine',
      ),
    ).toBe(true);
    expect(
      scene.commands.some(
        (command) => command.kind === 'line' && command.paint === 'axisText',
      ),
    ).toBe(false);
  });

  it('colors a negative line price change with the down paint', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'line',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: [
        { c: 100, h: 100, l: 100, o: 100, t: 1_700_000_000, v: 0 },
        { c: 90, h: 100, l: 90, o: 100, t: 1_700_003_600, v: 0 },
      ],
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });

    expect(
      scene.commands.find(
        (command) =>
          command.kind === 'text' &&
          command.font === 'legend' &&
          command.text === '90',
      ),
    ).toMatchObject({ paint: 'line' });
    expect(
      scene.commands.find(
        (command) => command.kind === 'text' && command.text === '-10 (-10%)',
      ),
    ).toMatchObject({ paint: 'down' });
  });

  it('fills an area below the close-price line', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'area',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const area = scene.commands.find(
      (command) => command.kind === 'polygon' && command.paint === 'areaFill',
    );
    const line = scene.commands.find(
      (command) =>
        command.kind === 'polyline' && command.paint === 'areaStroke',
    );
    const latestPoint = scene.commands.find(
      (command) => command.kind === 'circle' && command.paint === 'up',
    );
    const priceLegend = scene.commands.find(
      (command) =>
        command.kind === 'text' &&
        command.text === 'Price' &&
        command.paint === 'axisText',
    );
    const priceLegendValue = scene.commands.find(
      (command) =>
        command.kind === 'text' &&
        command.text === '104' &&
        command.paint === 'up',
    );
    const text = scene.commands.flatMap((command) =>
      command.kind === 'text' ? [command.text] : [],
    );

    expect(area).toMatchObject({ kind: 'polygon', paint: 'areaFill' });
    expect(area?.kind === 'polygon' ? area.points : []).toHaveLength(
      POINTS.length + 2,
    );
    expect(line).toMatchObject({ kind: 'polyline', paint: 'areaStroke' });
    expect(latestPoint).toMatchObject({ kind: 'circle', paint: 'up' });
    expect(priceLegend).toBeDefined();
    expect(priceLegendValue).toBeDefined();
    expect(text).toContain('Price');
    expect(text).not.toEqual(expect.arrayContaining(['O', 'H', 'L', 'C']));
  });

  it('draws OHLC bars with open and close ticks', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'bars',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const barLines = scene.commands.filter(
      (command) =>
        command.kind === 'line' &&
        (command.paint === 'up' || command.paint === 'down'),
    );
    const candleRects = scene.commands.filter(
      (command) =>
        command.kind === 'rect' &&
        command.customPaintId?.startsWith('chart.candle.'),
    );
    const text = scene.commands.flatMap((command) =>
      command.kind === 'text' ? [command.text] : [],
    );

    expect(barLines).toHaveLength(POINTS.length * 3);
    expect(candleRects).toHaveLength(0);
    expect(text).toEqual(expect.arrayContaining(['O', 'H', 'L', 'C']));
  });

  it('keeps a long price change visible on narrow charts', () => {
    const points: IMarketTokenKLineDataPoint[] = [
      {
        c: 100_000,
        h: 101_000,
        l: 99_000,
        o: 100_000,
        t: 1_700_000_000,
        v: 10,
      },
      {
        c: 105_000,
        h: 106_000,
        l: 99_000,
        o: 100_000,
        t: 1_700_003_600,
        v: 20,
      },
      {
        c: 123_456,
        h: 124_000,
        l: 104_000,
        o: 122_000,
        t: 1_700_007_200,
        v: 15,
      },
    ];

    for (const width of [320, 360]) {
      const scene = buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: true,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width,
      });
      const changeText = '+18456 (+17.58%)';
      const changeCommandIndex = scene.commands.findIndex(
        (command) => command.kind === 'text' && command.text === changeText,
      );
      const changeCommand = scene.commands[changeCommandIndex];
      const clipCommand = scene.commands
        .slice(0, changeCommandIndex)
        .findLast((command) => command.kind === 'clip');

      expect(changeCommand).toMatchObject({ kind: 'text', text: changeText });
      expect(clipCommand).toMatchObject({ kind: 'clip' });
      if (changeCommand?.kind === 'text' && clipCommand?.kind === 'clip') {
        expect(
          changeCommand.x + changeCommand.text.length * 6,
        ).toBeLessThanOrEqual(clipCommand.rect.x + clipCommand.rect.width);
      }
    }
  });

  it('keeps scene command count bounded for long histories', () => {
    const buildScene = (points: IMarketTokenKLineDataPoint[]) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: true,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
    const shortScene = buildScene(buildLinearPoints(200));
    const longScene = buildScene(buildLinearPoints(10_000));

    expect(longScene.visiblePointRange.endIndex).toBe(10_000);
    expect(
      longScene.visiblePointRange.endIndex -
        longScene.visiblePointRange.startIndex,
    ).toBeLessThan(100);
    expect(longScene.commands.length).toBeLessThanOrEqual(
      shortScene.commands.length + 10,
    );
  });

  it.each([80, 120])(
    'fits floating price labels to text within a %s-wide axis',
    (priceAxisWidth) => {
      const width = 320;
      const scene = buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        candleLabels: CANDLE_LABELS,
        chartType: 'candlestick',
        crosshair: { visible: true, x: width - priceAxisWidth - 10, y: 80 },
        hasVolume: false,
        height: 360,
        measureTextWidth: (text) => text.length * 6,
        points: POINTS,
        priceAxisWidth,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0,
        width,
      });
      expect(scene.priceAxisWidth).toBe(priceAxisWidth);

      for (const paint of ['currentPriceLabelText', 'crosshairLabelText']) {
        const labelIndex = scene.commands.findIndex(
          (command) =>
            command.kind === 'text' &&
            command.font === 'priceAxis' &&
            command.paint === paint,
        );
        const label = scene.commands[labelIndex];
        const background = scene.commands[labelIndex - 1];
        expect(label?.kind).toBe('text');
        expect(background?.kind).toBe('rect');
        if (label?.kind !== 'text' || background?.kind !== 'rect') {
          return;
        }
        const leftPadding = label.x - background.x;
        const rightPadding =
          background.x + background.width - (label.x + label.text.length * 6);
        expect(background.x).toBe(width - priceAxisWidth);
        expect(background.width).toBeLessThan(priceAxisWidth);
        expect(leftPadding).toBe(8);
        expect(rightPadding).toBe(8);
      }
    },
  );

  it.each(['volume', 'inherit'] as const)(
    'fits long %s crosshair values without widening the indicator axis',
    (type) => {
      const { pane } = createTradingViewNativeSubIndicatorRenderSnapshot({
        config: { id: 'obv', indicator: 'OBV' },
        points: POINTS,
      });
      pane.format = { type };
      pane.scale = { kind: 'fixed', maxValue: 1e-9, minValue: -1e-9 };
      const options = {
        candleIntervalSeconds: 3600,
        candleLabels: CANDLE_LABELS,
        chartType: 'candlestick' as const,
        hasVolume: false,
        height: 360,
        measureTextWidth: (text: string) => text.length * 6,
        points: POINTS,
        subIndicatorPanes: [pane],
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0,
        width: 320,
      };
      const baseline = buildTradingViewNativeChartScene({
        ...options,
        crosshair: { visible: false, x: 260, y: 310 },
      });

      for (const y of [308, 310]) {
        const scene = buildTradingViewNativeChartScene({
          ...options,
          crosshair: {
            visible: true,
            x: options.width - baseline.priceAxisWidth - 10,
            y,
          },
        });
        const label = scene.commands.find(
          (command) =>
            command.kind === 'text' &&
            command.font === 'priceAxis' &&
            command.paint === 'crosshairLabelText',
        );
        const background = scene.commands.find(
          (command) =>
            command.kind === 'rect' &&
            command.paint === 'crosshairLabelBackground',
        );
        expect(label).toBeDefined();
        expect(background).toBeDefined();
        if (label?.kind !== 'text' || background?.kind !== 'rect') {
          return;
        }
        expect(scene.priceAxisWidth).toBe(baseline.priceAxisWidth);
        expect(label.x).toBeGreaterThan(background.x);
        expect(label.x + options.measureTextWidth(label.text)).toBeLessThan(
          background.x + background.width,
        );
        expect(background.x + background.width).toBeLessThanOrEqual(
          options.width,
        );
        const axisLeft = options.width - scene.priceAxisWidth;
        if (y === 310) {
          expect(background.x).toBeLessThan(axisLeft);
          expect(background.x + background.width).toBe(options.width);
        } else {
          expect(background.x).toBe(axisLeft);
          expect(background.width).toBeLessThan(scene.priceAxisWidth);
        }
      }
    },
  );

  it('renders selected volume in its own pane without main-chart volume', () => {
    const points = buildLinearPoints(80).map((point, index) => ({
      ...point,
      v: 1000 + index * 10,
    }));
    const subIndicatorPanes =
      createTradingViewNativeSubIndicatorRenderSnapshots({
        configs: [
          { id: 'VOL', indicator: 'VOL' },
          { id: 'MACD', indicator: 'MACD' },
          { id: 'RSI', indicator: 'RSI' },
          { id: 'MFI', indicator: 'MFI' },
        ],
        points,
      }).map(({ pane }) => pane);
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: true, x: 260, y: 300 },
      hasVolume: false,
      height: 360,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points,
      subIndicatorPanes,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.08,
      width: 320,
    });

    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'rect' &&
          command.customPaintId?.includes(':series:volume'),
      ),
    ).toBe(true);
    expect(
      scene.commands.some(
        (command) =>
          'paint' in command &&
          (command.paint === 'upVolume' || command.paint === 'downVolume'),
      ),
    ).toBe(false);
    expect(
      scene.commands.some(
        (command) => command.kind === 'text' && command.text === 'VOL',
      ),
    ).toBe(true);
    expect(
      Object.keys(scene.customPaintStyles).some((key) =>
        key.includes(':series:volume:palette:'),
      ),
    ).toBe(true);
    const watermark = scene.commands.find(
      (command) => command.kind === 'watermark',
    );
    if (watermark?.kind === 'watermark') {
      expect(watermark.rect.y + watermark.rect.height).toBeLessThanOrEqual(
        360 - 24 - 4 * 56,
      );
    }
  });

  it('uses the supplied price-axis font size for vertical label baselines', () => {
    const buildScene = (priceAxisFontSize?: number) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: false,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        priceAxisFontSize,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
    const getFirstPriceTickY = (
      scene: ReturnType<typeof buildTradingViewNativeChartScene>,
    ) => {
      const command = scene.commands.find(
        (candidate) =>
          candidate.kind === 'text' &&
          candidate.font === 'priceAxis' &&
          candidate.paint === 'axisText',
      );
      return command?.kind === 'text' ? command.y : undefined;
    };

    const defaultY = getFirstPriceTickY(buildScene());
    const compactY = getFirstPriceTickY(buildScene(11));

    expect(defaultY).toBeDefined();
    expect(compactY).toBeDefined();
    expect((defaultY ?? 0) - (compactY ?? 0)).toBeCloseTo(0.5);
  });

  it('uses the supplied time-axis font size for horizontal label baselines', () => {
    const buildScene = (timeAxisFontSize?: number) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: false,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        timeAxisFontSize,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
    const getFirstTimeTickY = (
      scene: ReturnType<typeof buildTradingViewNativeChartScene>,
    ) => {
      const command = scene.commands.find(
        (candidate) =>
          candidate.kind === 'text' &&
          candidate.font === 'axis' &&
          candidate.paint === 'axisText',
      );
      return command?.kind === 'text' ? command.y : undefined;
    };

    const defaultY = getFirstTimeTickY(buildScene());
    const compactY = getFirstTimeTickY(buildScene(11));

    expect(defaultY).toBeDefined();
    expect(compactY).toBeDefined();
    expect((defaultY ?? 0) - (compactY ?? 0)).toBeCloseTo(0.5);
  });

  it('uses the supplied compact time-axis height', () => {
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      extendTimeAxisBorderToCanvasEdge: true,
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      timeAxisHeight: 20,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const timeAxisBorder = scene.commands.find(
      (command) => command.kind === 'line' && command.paint === 'gridSolidLine',
    );

    expect(timeAxisBorder).toMatchObject({
      x1: 0,
      x2: 320,
      y1: 220,
      y2: 220,
    });
  });

  it.each(['RSI', 'VOL'] as const)(
    'extends the %s pane and time-axis dividers to the canvas edge',
    (indicator) => {
      const subIndicatorPanes =
        createTradingViewNativeSubIndicatorRenderSnapshots({
          configs: [{ id: indicator, indicator }],
          points: POINTS,
        }).map(({ pane }) => pane);
      const scene = buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        extendTimeAxisBorderToCanvasEdge: true,
        hasVolume: false,
        height: 360,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        subIndicatorPanes,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 480,
      });
      const solidLines = scene.commands.filter(
        (command) =>
          command.kind === 'line' && command.paint === 'gridSolidLine',
      );

      expect(scene.layout?.timeAxisY).toBe(336);
      expect(solidLines.length).toBeGreaterThanOrEqual(2);
      for (const divider of solidLines) {
        expect(divider).toMatchObject({
          x1: 0,
          x2: 480,
        });
      }
    },
  );

  it.each([
    [0, 1, true],
    [0, 3, true],
    [0, 3, false],
    [1, 2, true],
    [2, 3, true],
  ] as const)(
    'positions the time axis with %i visible panes at %ix (canvas borders: %s)',
    (count, pixelRatio, drawTimeAxisBorders) => {
      const points = buildLinearPoints(96);
      const subIndicatorPanes =
        createTradingViewNativeSubIndicatorRenderSnapshots({
          configs: [
            { id: 'kst', indicator: 'KST' },
            { id: 'vol', indicator: 'VOL' },
          ],
          points,
        }).map(({ pane }, index) => ({
          ...pane,
          isVisible: index < count,
          preferredHeight: 60,
        }));
      const scene = buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        candleLabels: CANDLE_LABELS,
        chartType: 'candlestick',
        crosshair: { visible: true, x: 220, y: 345 },
        extendTimeAxisBorderToCanvasEdge: true,
        hasVolume: false,
        height: 360,
        measureTextWidth: (text) => text.length * 6,
        points,
        subIndicatorPanes,
        timeAxisAboveIndicators: true,
        drawTimeAxisBorders,
        pixelRatio,
        timeAxisHeight: 24,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 480,
      });
      const bottom = 360 - count * 60;
      const top = bottom - 24;
      expect(scene.layout?.timeAxisY).toBe(top);
      const borders = scene.commands.filter(
        (command) =>
          command.kind === 'rect' && command.paint === 'gridSolidLine',
      );
      expect(borders).toEqual(
        (drawTimeAxisBorders ? [top, bottom - 1 / pixelRatio] : []).map(
          (y) => ({
            kind: 'rect',
            paint: 'gridSolidLine',
            x: 0,
            y,
            width: 480,
            height: 1 / pixelRatio,
          }),
        ),
      );
      expect(scene.commands).not.toContainEqual(
        expect.objectContaining({
          kind: 'line',
          paint: 'gridSolidLine',
          y1: bottom,
        }),
      );
      for (const paint of ['axisText', 'crosshairLabelText']) {
        const labels = scene.commands.filter(
          (command) =>
            command.kind === 'text' &&
            command.font === 'axis' &&
            command.paint === paint,
        );
        expect(labels.length).toBeGreaterThan(0);
        for (const label of labels) {
          if (label.kind === 'text') {
            expect(label.centerInk).toBe('vertical');
            expect(label.y).toBeCloseTo((top + bottom) / 2);
          }
        }
      }
      expect(scene.subIndicatorLegendHitRegions).toHaveLength(count);
      scene.subIndicatorLegendHitRegions.forEach(({ rect }, index) => {
        expect(rect.y).toBeGreaterThanOrEqual(bottom + index * 60);
      });
      if (count) {
        expect(scene.commands).toContainEqual(
          expect.objectContaining({
            kind: 'line',
            paint: 'crosshairLine',
            y1: bottom,
            y2: 360,
          }),
        );
      }
    },
  );

  it('clips price extrema markers at the sub-indicator boundary', () => {
    const subIndicatorPanes =
      createTradingViewNativeSubIndicatorRenderSnapshots({
        configs: [{ id: 'RSI', indicator: 'RSI' }],
        points: POINTS,
      }).map(({ pane }) => pane);
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      priceRangeScale: 0.9,
      subIndicatorPanes,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.08,
      width: 320,
    });
    const lowMarkerIndex = scene.commands.findIndex(
      (command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        command.text === '97.00',
    );
    const lowMarker = scene.commands[lowMarkerIndex];
    const extremaClip = scene.commands
      .slice(0, lowMarkerIndex)
      .findLast((command) => command.kind === 'clip');

    expect(lowMarker).toMatchObject({ kind: 'text', text: '97.00' });
    expect(extremaClip).toEqual({
      kind: 'clip',
      rect: { height: 160, width: 320, x: 0, y: 0 },
    });
    if (lowMarker?.kind === 'text' && extremaClip?.kind === 'clip') {
      expect(lowMarker.y).toBeGreaterThan(extremaClip.rect.height);
    }
    expect(scene.commands[lowMarkerIndex + 1]).toEqual({ kind: 'restore' });
  });
});

describe('crosshair in empty chart space', () => {
  it.each([
    ['fixed', Date.UTC(2027, 2, 3)],
    ['calendar', Date.UTC(2027, 2, 1)],
  ] as const)(
    'uses the %s feed boundary for empty monthly slots and trade marks',
    (candleTimeMode, expectedTimestamp) => {
      const options: Parameters<typeof buildTradingViewNativeChartScene>[0] = {
        candleIntervalSeconds: 30 * 24 * 60 * 60,
        candleTimeMode,
        chartType: 'candlestick',
        chartComponents: [
          {
            id: 'trades',
            type: 'tradeMarks',
            props: {
              marks: [
                {
                  id: 'buy',
                  label: 'B',
                  text: 'Buy',
                  time: Date.UTC(2027, 2, 2) / 1000,
                },
              ],
            },
          },
        ],
        crosshair: { visible: false, x: 0, y: 80 },
        hasVolume: false,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: [{ ...POINTS[0], t: Date.UTC(2027, 1, 1) / 1000 }],
        viewport: { offset: -60, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      };
      const initialScene = buildTradingViewNativeChartScene(options);
      const anchorX = getTradingViewNativeCandleX({
        ...options.viewport,
        index: 0,
        pointCount: 1,
        priceAxisX: initialScene.layout!.priceAxisX,
      });
      const scene = buildTradingViewNativeChartScene({
        ...options,
        crosshair: { visible: true, x: anchorX + 6, y: 80 },
      });
      expect(scene.crosshairPointIndex).toBeNull();
      expect(scene.commands).toContainEqual(
        expect.objectContaining({
          kind: 'text',
          paint: 'crosshairLabelText',
          text: formatTradingViewNativeCrosshairTime(
            expectedTimestamp / 1000,
            options.candleIntervalSeconds,
          ),
        }),
      );
      expect(
        scene.commands.filter((command) => command.kind === 'tradeMarkLabel'),
      ).toHaveLength(candleTimeMode === 'fixed' ? 1 : 0);
    },
  );

  it.each([
    [-600, 0],
    [-600, 80],
    [600, 80],
    [600, 212],
  ])(
    'renders time and price in empty space after clamping offset %s and y %s',
    (offset, y) => {
      const scene = buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: true, x: 120, y },
        hasVolume: false,
        height: 240,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: POINTS,
        viewport: { offset, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
      expect(scene.layout).not.toBeNull();
      expect(scene.viewport.offset).not.toBe(offset);
      expect(
        scene.visiblePointRange.endIndex - scene.visiblePointRange.startIndex,
      ).toBe(1);
      const candleBodies = scene.commands.filter(
        (command) =>
          command.kind === 'rect' &&
          (command.paint === 'up' || command.paint === 'down') &&
          command.width ===
            TRADING_VIEW_NATIVE_CANDLE_BODY_WIDTH * scene.viewport.zoomScale,
      );
      expect(candleBodies).toHaveLength(1);
      for (const command of candleBodies) {
        if (command.kind === 'rect') {
          expect(command.x).toBeGreaterThanOrEqual(0);
          expect(command.x + command.width).toBeLessThanOrEqual(
            scene.layout!.priceAxisX,
          );
        }
      }
      expect(scene.crosshairPointIndex).toBeNull();
      const anchorIndex = offset > 0 ? 0 : POINTS.length - 1;
      const anchorX = getTradingViewNativeCandleX({
        index: anchorIndex,
        offset: scene.viewport.offset,
        pointCount: POINTS.length,
        priceAxisX: scene.layout!.priceAxisX,
        zoomScale: 1,
      });
      expect(anchorX).toBeGreaterThan(0);
      expect(anchorX).toBeLessThan(scene.layout!.priceAxisX);
      const timestamp =
        POINTS[anchorIndex].t + Math.round((120 - anchorX) / 6) * 3600;
      const labels = scene.commands.filter(
        (command) =>
          command.kind === 'text' && command.paint === 'crosshairLabelText',
      );
      expect(labels).toHaveLength(2);
      expect(labels).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            text: formatTradingViewNativeCrosshairTime(timestamp, 3600),
          }),
        ]),
      );
    },
  );

  it('adds a legend row for each added overlay and skips hidden boundary lines', () => {
    const indicatorPoints = buildLinearPoints(30);
    const hiddenLine = {
      color: '#123456',
      enabled: false,
      period: 0,
      style: 'solid' as const,
    };
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['WMA', 'SUPERTREND', 'VWAP', 'DC']),
      indicatorSettings: {
        DC: {
          active: true,
          id: 'DC',
          lines: { upper: hiddenLine },
          parameters: {},
          transparency: 0,
        },
      },
      points: indicatorPoints,
    });
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      indicatorSeries,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: indicatorPoints,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const legendLabels = scene.commands.flatMap((command) =>
      command.kind === 'text' &&
      command.font === 'legend' &&
      command.customPaintId?.startsWith('chart.mainIndicator.')
        ? [command]
        : [],
    );
    const labelTexts = legendLabels
      .map(({ text }) => text)
      .filter((text) => /^[A-Z]/.test(text));

    // The hidden upper Donchian line still bounds the fill but has no readout.
    expect(labelTexts).toEqual([
      'WMA5',
      'WMA10',
      'WMA20',
      'SUPERTREND',
      'VWAP',
      'DC',
      'LB',
    ]);
    const rowYByLabel = new Map(legendLabels.map(({ text, y }) => [text, y]));
    expect(rowYByLabel.get('WMA20')).toBe(rowYByLabel.get('WMA5'));
    expect(rowYByLabel.get('SUPERTREND')).toBeGreaterThan(
      rowYByLabel.get('WMA5') ?? Number.POSITIVE_INFINITY,
    );
    expect(rowYByLabel.get('VWAP')).toBeGreaterThan(
      rowYByLabel.get('SUPERTREND') ?? Number.POSITIVE_INFINITY,
    );
    expect(rowYByLabel.get('LB')).toBe(rowYByLabel.get('DC'));
  });

  it('moves the indicator legend rows to the top without the OHLC row', () => {
    const indicatorPoints = buildLinearPoints(30);
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['WMA']),
      indicatorSettings: {},
      points: indicatorPoints,
    });
    const buildScene = (showPriceLegend: boolean) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: false,
        height: 240,
        indicatorSeries,
        measureTextWidth: (text) => text.length * 6,
        candleLabels: CANDLE_LABELS,
        points: indicatorPoints,
        showPriceLegend,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
    const getLegendText = (
      scene: ReturnType<typeof buildTradingViewNativeChartScene>,
    ) =>
      scene.commands.flatMap((command) =>
        command.kind === 'text' && command.font === 'legend' ? [command] : [],
      );
    const fullLegend = getLegendText(buildScene(true));
    const indicatorLegend = getLegendText(buildScene(false));
    const getY = (
      legend: ReturnType<typeof getLegendText>,
      text: string,
    ): number | undefined => legend.find((command) => command.text === text)?.y;

    expect(fullLegend.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['O', 'H', 'L', 'C', 'WMA5']),
    );
    expect(
      indicatorLegend.filter(({ text }) => ['O', 'H', 'L', 'C'].includes(text)),
    ).toEqual([]);
    expect(getY(indicatorLegend, 'WMA5')).toBe(getY(fullLegend, 'O'));
    expect(getY(fullLegend, 'WMA5')).toBeGreaterThan(
      getY(fullLegend, 'O') ?? Number.POSITIVE_INFINITY,
    );
  });

  it('leaves out legend rows that would run onto the time axis', () => {
    const indicatorPoints = buildLinearPoints(30);
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set([
        'MA',
        'EMA',
        'WMA',
        'VWMA',
        'SUPERTREND',
        'ENV',
        'VWAP',
        'DC',
      ]),
      indicatorSettings: {},
      points: indicatorPoints,
    });
    // Compact chart settings: no price row, a short canvas, and text as wide
    // as on a device so the indicator rows wrap.
    const buildScene = (height: number) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        chartType: 'candlestick',
        crosshair: { visible: false, x: 0, y: 0 },
        hasVolume: false,
        height,
        indicatorSeries,
        measureTextWidth: (text) => text.length * 9,
        candleLabels: CANDLE_LABELS,
        points: indicatorPoints,
        showPriceLegend: false,
        timeAxisHeight: 20,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0.16,
        width: 320,
      });
    const getLegendLabels = (
      scene: ReturnType<typeof buildTradingViewNativeChartScene>,
    ) =>
      scene.commands.flatMap((command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        command.customPaintId?.startsWith('chart.mainIndicator.') &&
        /^[A-Z]/.test(command.text)
          ? [command]
          : [],
      );
    const shortScene = buildScene(158);
    const shortLabels = getLegendLabels(shortScene);
    const tallLabels = getLegendLabels(buildScene(480));
    const mainChartBottom = shortScene.layout?.mainChartBottom ?? 0;

    expect(mainChartBottom).toBeGreaterThan(0);
    expect(shortLabels.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['MA5', 'EMA5']),
    );
    expect(shortLabels.length).toBeLessThan(tallLabels.length);
    expect(tallLabels.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['VWAP', 'DC']),
    );
    expect(shortLabels.map(({ text }) => text)).not.toContain('DC');
    for (const label of shortLabels) {
      expect(label.y).toBeLessThanOrEqual(mainChartBottom);
    }
  });

  it('draws the legend rows over the latest price line', () => {
    // Prices between 90 and 100 closing at 98.6 put the latest price line
    // across the third legend row of a compact chart.
    const closes = Array.from({ length: 30 }, (_, index) =>
      index === 29 ? 98.6 : 91 + (index % 9),
    );
    const indicatorPoints = closes.map((close, index) => ({
      c: close,
      h: index === 0 ? 100 : Math.min(close + 0.5, 100),
      l: index === 0 ? 90 : Math.max(close - 0.5, 90),
      o: close,
      t: 1_700_000_000 + index * 3600,
      v: 10,
    }));
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 158,
      indicatorSeries: buildTradingViewNativeIndicatorSeries({
        activeIndicatorValues: new Set(['MA', 'EMA', 'WMA']),
        indicatorSettings: {},
        points: indicatorPoints,
      }),
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: indicatorPoints,
      showPriceLegend: false,
      timeAxisHeight: 20,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const lineIndex = scene.commands.findIndex(
      (command) =>
        command.kind === 'line' &&
        (command.paint === 'upCurrentPriceLine' ||
          command.paint === 'downCurrentPriceLine'),
    );
    const line = scene.commands[lineIndex];
    const backgrounds = scene.commands.flatMap((command, index) =>
      command.kind === 'rect' && command.paint === 'legendBackground'
        ? [{ command, index }]
        : [],
    );
    const crossedRow = backgrounds.find(
      ({ command }) =>
        line?.kind === 'line' &&
        line.y1 >= command.y &&
        line.y1 <= command.y + command.height,
    );

    expect(backgrounds).toHaveLength(3);
    expect(crossedRow).toBeDefined();
    for (const { index } of backgrounds) {
      expect(index).toBeGreaterThan(lineIndex);
    }
  });

  it('draws a SuperTrend that flips on the latest candle as a dot', () => {
    // A steady fall, then one candle that closes far above the upper band.
    const closes = [
      ...Array.from({ length: 29 }, (_, index) => 200 - index * 2),
      260,
    ];
    const indicatorPoints = closes.map((close, index) => ({
      c: close,
      h: close + 1,
      l: close - 1,
      o: close,
      t: 1_700_000_000 + index * 3600,
      v: 10,
    }));
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['MA', 'SUPERTREND']),
      points: indicatorPoints,
    });
    const upTrend = indicatorSeries.find(({ key }) => key === 'supertrend-up');
    const scene = buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      indicatorSeries,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: indicatorPoints,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0.16,
      width: 320,
    });
    const indicatorCircles = scene.commands.flatMap((command) =>
      command.kind === 'circle' &&
      command.customPaintId?.startsWith('chart.mainIndicator.')
        ? [command]
        : [],
    );

    // The new up-trend has a single value, which a line cannot show.
    expect(upTrend?.values.filter((value) => value !== null)).toHaveLength(1);
    expect(upTrend?.values[29]).not.toBeNull();
    expect(indicatorCircles).toHaveLength(1);
    expect(indicatorCircles[0]).toMatchObject({
      customPaintId: 'chart.mainIndicator.SUPERTREND.supertrend-up:legend',
      radius: 1.75,
    });
    expect(
      scene.customPaintStyles?.[
        'chart.mainIndicator.SUPERTREND.supertrend-up:legend'
      ],
    ).toMatchObject({ drawStyle: 'fill' });
    // The down-trend before it is still an ordinary line.
    expect(
      scene.commands.some(
        (command) =>
          command.kind === 'polyline' &&
          command.customPaintId ===
            'chart.mainIndicator.SUPERTREND.supertrend-down',
      ),
    ).toBe(true);
  });
});

describe('crosshair followed from another chart', () => {
  type ISceneOptions = Parameters<typeof buildTradingViewNativeChartScene>[0];
  const buildScene = (overrides: Partial<ISceneOptions>) =>
    buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 240,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: CANDLE_LABELS,
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0,
      width: 320,
      ...overrides,
    });
  type IScene = ReturnType<typeof buildScene>;
  const getLines = (scene: IScene) =>
    scene.commands.flatMap((command) =>
      command.kind === 'line' && command.paint === 'crosshairLine'
        ? [command]
        : [],
    );
  const getLabels = (scene: IScene) =>
    scene.commands.flatMap((command) =>
      command.kind === 'text' && command.paint === 'crosshairLabelText'
        ? [command.text]
        : [],
    );
  const getCandleX = (scene: IScene, index: number) =>
    getTradingViewNativeCandleX({
      index,
      offset: scene.viewport.offset,
      pointCount: POINTS.length,
      priceAxisX: scene.layout!.priceAxisX,
      zoomScale: scene.viewport.zoomScale,
    });

  it('marks the candle that holds the time, without a price line', () => {
    // Half an hour into the second candle, as a finer chart would send it.
    const scene = buildScene({
      syncedCrosshair: { time: POINTS[1].t + 1800, price: null },
    });
    const x = getCandleX(scene, 1);
    expect(scene.crosshairPointIndex).toBe(1);
    expect(getLines(scene)).toEqual([
      expect.objectContaining({ x1: x, x2: x, y1: 0 }),
    ]);
    expect(getLabels(scene)).toEqual([
      formatTradingViewNativeCrosshairTime(POINTS[1].t, 3600),
    ]);
    // Following is not a crosshair of its own to pass on.
    expect(scene.crosshairPosition).toBeNull();
  });

  it('adds the price line only for a price on its scale', () => {
    const time = POINTS[1].t;
    const onScale = buildScene({
      priceDecimalPlaces: 2,
      syncedCrosshair: { time, price: 101.25 },
    });
    const y = getTradingViewNativePriceY(101.25, onScale.layout!);
    expect(getLines(onScale)).toEqual([
      expect.objectContaining({ x1: getCandleX(onScale, 1), y1: 0 }),
      expect.objectContaining({ y1: y, y2: y }),
    ]);
    expect(getLabels(onScale)).toEqual([
      '101.25',
      formatTradingViewNativeCrosshairTime(time, 3600),
    ]);

    const offScale = buildScene({ syncedCrosshair: { time, price: 500 } });
    expect(getLines(offScale)).toHaveLength(1);
    expect(getLabels(offScale)).toEqual([
      formatTradingViewNativeCrosshairTime(time, 3600),
    ]);
  });

  it('continues past the latest candle into empty space', () => {
    const scene = buildScene({
      syncedCrosshair: { time: POINTS[2].t + 2 * 3600, price: null },
      viewport: { offset: -30, zoomScale: 1 },
    });
    const x =
      getCandleX(scene, 2) + 2 * (getCandleX(scene, 2) - getCandleX(scene, 1));
    expect(x).toBeLessThan(scene.layout!.priceAxisX);
    expect(getLines(scene)).toEqual([expect.objectContaining({ x1: x })]);
    expect(getLabels(scene)).toEqual([
      formatTradingViewNativeCrosshairTime(POINTS[2].t + 2 * 3600, 3600),
    ]);
    // The legend keeps the latest candle: no candle is under the crosshair.
    expect(scene.crosshairPointIndex).toBeNull();
  });

  it.each([
    ['a time scrolled out of view', {}, POINTS[2].t + 1000 * 3600],
    [
      'the crosshair turned off',
      (() => {
        const chartSettings = createTradingViewNativeChartSettings();
        chartSettings.options.crossLine = false;
        return { chartSettings };
      })(),
      POINTS[1].t,
    ],
  ])('shows nothing for %s', (_, overrides, time) => {
    const scene = buildScene({
      ...overrides,
      syncedCrosshair: { time, price: 101 },
    });
    expect(getLines(scene)).toEqual([]);
    expect(getLabels(scene)).toEqual([]);
    expect(scene.crosshairPointIndex).toBeNull();
  });

  it('keeps its own crosshair while the pointer is on it', () => {
    const idle = buildScene({});
    const scene = buildScene({
      crosshair: { visible: true, x: getCandleX(idle, 2), y: 80 },
      syncedCrosshair: { time: POINTS[0].t, price: 101 },
    });
    expect(scene.crosshairPointIndex).toBe(2);
    expect(getLines(scene)).toEqual([
      expect.objectContaining({ x1: getCandleX(scene, 2) }),
      expect.objectContaining({ y1: 80, y2: 80 }),
    ]);
    const [priceLabel] = getLabels(scene);
    expect(scene.crosshairPosition).toEqual({
      time: POINTS[2].t,
      price: expect.any(Number),
    });
    expect(scene.crosshairPosition?.price?.toFixed(2)).toBe(
      Number(priceLabel).toFixed(2),
    );
  });

  it('passes on no price from below the price pane', () => {
    const idle = buildScene({ hasVolume: true });
    const { volumeBottom, volumeTop } = idle.layout!;
    const scene = buildScene({
      crosshair: {
        visible: true,
        x: getCandleX(idle, 1),
        y: (volumeTop + volumeBottom) / 2,
      },
      hasVolume: true,
    });
    expect(scene.crosshairPosition).toEqual({ time: POINTS[1].t, price: null });
  });
});

describe('crosshair data panel', () => {
  type ISceneOptions = Parameters<typeof buildTradingViewNativeChartScene>[0];
  const DATA_PANEL_LABELS = {
    amplitude: 'Amplitude',
    change: 'Change',
    changePercent: 'Change %',
    close: 'Close',
    high: 'High',
    low: 'Low',
    open: 'Open',
    price: 'Price',
    time: 'Time',
    volume: 'Volume',
  };
  const buildScene = (overrides: Partial<ISceneOptions> = {}) =>
    buildTradingViewNativeChartScene({
      candleIntervalSeconds: 3600,
      chartType: 'candlestick',
      crosshair: { visible: false, x: 0, y: 0 },
      hasVolume: false,
      height: 320,
      measureTextWidth: (text) => text.length * 6,
      candleLabels: { ...CANDLE_LABELS, dataPanel: DATA_PANEL_LABELS },
      points: POINTS,
      viewport: { offset: 0, zoomScale: 1 },
      watermarkOpacity: 0,
      width: 360,
      ...overrides,
    });
  type IScene = ReturnType<typeof buildScene>;
  const getCandleX = (scene: IScene, index: number, pointCount: number) =>
    getTradingViewNativeCandleX({
      index,
      offset: scene.viewport.offset,
      pointCount,
      priceAxisX: scene.layout!.priceAxisX,
      zoomScale: scene.viewport.zoomScale,
    });
  const getPanel = (scene: IScene) => {
    const start = scene.commands.findIndex(
      (command) =>
        command.kind === 'roundRect' && command.paint === 'dataPanelBackground',
    );
    if (start < 0) return null;
    const background = scene.commands[start];
    const texts = scene.commands
      .slice(start)
      .flatMap((command) =>
        command.kind === 'text' && command.font === 'dataPanel'
          ? [command]
          : [],
      );
    return background.kind === 'roundRect' ? { background, texts } : null;
  };
  const holdCandle = (
    index: number,
    overrides: Partial<ISceneOptions> = {},
  ) => {
    const points = overrides.points ?? POINTS;
    const idle = buildScene(overrides);
    return buildScene({
      ...overrides,
      crosshair: {
        visible: true,
        x: getCandleX(idle, index, points.length),
        y: 80,
      },
    });
  };

  const getPriceRowTexts = (scene: IScene) =>
    scene.commands.flatMap((command) =>
      command.kind === 'text' &&
      command.font === 'legend' &&
      (Object.values(CANDLE_LABELS).includes(command.text) ||
        command.text.endsWith('%)'))
        ? [command.text]
        : [],
    );

  it('describes the candle under the crosshair in place of the price row', () => {
    const scene = holdCandle(1);
    const panel = getPanel(scene);

    expect(scene.crosshairPointIndex).toBe(1);
    expect(getPriceRowTexts(buildScene())).toEqual([
      'O',
      'H',
      'L',
      'C',
      '+5 (+5.05%)',
    ]);
    // The window says all the price row says, so the row leaves and, with no
    // other legend rows, the window starts at the top; the latest candles sit
    // at the right, so it takes the left corner. Nine rows of 15.
    expect(getPriceRowTexts(scene)).toEqual([]);
    expect(panel?.background).toEqual(
      expect.objectContaining({ x: 8, y: 6, height: 141 }),
    );
    const texts = panel?.texts.map(({ text }) => text) ?? [];
    expect(texts).toEqual([
      'Time',
      formatTradingViewNativeDataPanelTime(POINTS[1].t, 3600),
      'Open',
      '101',
      'High',
      '102',
      'Low',
      '97',
      'Close',
      '99',
      'Change',
      '-2',
      'Change %',
      '-1.98%',
      'Amplitude',
      '4.95%',
      'Volume',
      '20',
    ]);
    expect(
      panel?.texts
        .filter(({ text }) => ['-2', '-1.98%'].includes(text))
        .map(({ paint }) => paint),
    ).toEqual(['down', 'down']);
    expect(panel?.texts.find(({ text }) => text === '99')?.paint).toBe(
      'dataPanelText',
    );
  });

  it('moves the legend rows under the price row up, and not the plot', () => {
    const points = buildLinearPoints(30);
    const indicatorSeries = buildTradingViewNativeIndicatorSeries({
      activeIndicatorValues: new Set(['WMA']),
      indicatorSettings: {},
      points,
    });
    const idle = buildScene({ indicatorSeries, points });
    const held = holdCandle(points.length - 2, { indicatorSeries, points });
    const getTextY = (scene: IScene, text: string) => {
      const command = scene.commands.find(
        (candidate) => candidate.kind === 'text' && candidate.text === text,
      );
      return command?.kind === 'text' ? command.y : undefined;
    };
    const getRowRects = (scene: IScene) =>
      scene.commands.flatMap((command) =>
        command.kind === 'rect' && command.paint === 'legendBackground'
          ? [command]
          : [],
      );

    expect(getTextY(idle, 'WMA5')).toBeGreaterThan(getTextY(idle, 'O') ?? 0);
    expect(getPriceRowTexts(held)).toEqual([]);
    // The indicator row takes the price row's place, and the window starts
    // under it.
    expect(getTextY(held, 'WMA5')).toBe(getTextY(idle, 'O'));
    const [indicatorRow] = getRowRects(held);
    expect(getRowRects(held)).toHaveLength(1);
    expect(getPanel(held)?.background.y).toBe(
      indicatorRow.y +
        indicatorRow.height +
        TRADING_VIEW_NATIVE_DATA_PANEL_TOP_GAP,
    );
    // The legend lies over the plot, which keeps its place and size.
    expect(held.layout).toEqual(idle.layout);
  });

  it('takes the right corner for a candle in the left half of the plot', () => {
    const points = buildLinearPoints(120);
    const idle = buildScene({ points });
    const index = Math.ceil(idle.visiblePointRange.startIndex) + 3;
    const scene = holdCandle(index, { points });
    const panel = getPanel(scene);
    const priceAxisX = scene.layout!.priceAxisX;

    expect(scene.crosshairPointIndex).toBe(index);
    expect(getCandleX(idle, index, points.length)).toBeLessThan(priceAxisX / 2);
    expect((panel?.background.x ?? 0) + (panel?.background.width ?? 0)).toBe(
      priceAxisX - 8,
    );
  });

  it('starts at the top without legend rows', () => {
    expect(getPanel(holdCandle(1, { showLegend: false }))?.background.y).toBe(
      6,
    );
  });

  it('leaves the volume out when no candle in view has any', () => {
    const points = POINTS.map((point) => ({ ...point, v: 0 }));
    const texts =
      getPanel(holdCandle(1, { points }))?.texts.map(({ text }) => text) ?? [];

    expect(texts).toContain('Amplitude');
    expect(texts).not.toContain('Volume');
  });

  it('reads a zero volume as not reported for a feed that sends none', () => {
    const points = POINTS.map((point, index) =>
      index === 1 ? { ...point, v: 0 } : point,
    );
    const volumeOf = (overrides: Partial<ISceneOptions>) => {
      const texts =
        getPanel(holdCandle(1, { points, ...overrides }))?.texts.map(
          ({ text }) => text,
        ) ?? [];
      return texts[texts.indexOf('Volume') + 1];
    };

    expect(volumeOf({ zeroVolumeIsMissing: true })).toBe('--');
    expect(volumeOf({})).toBe('0');
  });

  it('leaves the change out where the settings hide the price change', () => {
    const chartSettings = createTradingViewNativeChartSettings();
    chartSettings.options.priceChange = false;
    const texts =
      getPanel(holdCandle(1, { chartSettings }))?.texts.map(
        ({ text }) => text,
      ) ?? [];

    expect(texts).toContain('Amplitude');
    expect(texts).not.toContain('Change');
    expect(texts).not.toContain('Change %');
  });

  it('reports where the window is drawn, for what it covers to take no press', () => {
    const scene = holdCandle(1);
    const background = getPanel(scene)?.background;

    expect(scene.overlayRects).toEqual([
      {
        height: background?.height,
        width: background?.width,
        x: background?.x,
        y: background?.y,
      },
    ]);
    expect(buildScene().overlayRects).toEqual([]);
    expect(
      holdCandle(1, {
        chartSettings: {
          ...createTradingViewNativeChartSettings(),
          dataPanel: 'top',
        },
      }).overlayRects,
    ).toEqual([]);
  });

  it('reports the tooltip of a fill beside the window', () => {
    const chartComponents: ISceneOptions['chartComponents'] = [
      {
        id: 'trades',
        type: 'tradeMarks',
        props: {
          marks: [{ id: 'buy', label: 'B', text: 'Buy 1', time: POINTS[1].t }],
        },
      },
    ];
    const mark = buildScene({ chartComponents }).commands.find(
      (command) => command.kind === 'tradeMarkLabel',
    );
    const scene = buildScene({
      chartComponents,
      crosshair: {
        visible: true,
        x: mark?.kind === 'tradeMarkLabel' ? mark.cx : 0,
        y: mark?.kind === 'tradeMarkLabel' ? mark.cy : 0,
      },
    });
    const tooltipTextIndex = scene.commands.findIndex(
      (command) => command.kind === 'text' && command.text === 'Buy 1',
    );
    const tooltip = scene.commands[tooltipTextIndex - 1];
    const window = getPanel(scene)?.background;

    expect(tooltip?.kind).toBe('rect');
    expect(scene.overlayRects).toHaveLength(2);
    expect(scene.overlayRects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ x: window?.x, y: window?.y }),
      ]),
    );
    expect(tooltip).toEqual(
      expect.objectContaining(
        scene.overlayRects?.find((rect) => rect.y !== window?.y) ?? {},
      ),
    );
  });

  it('reports the legend rows and the fill markers, drawn over the order lines', () => {
    const scene = buildScene({
      chartComponents: [
        {
          id: 'trades',
          type: 'tradeMarks',
          props: {
            marks: [
              { id: 'buy', label: 'B', text: 'Buy 1', time: POINTS[1].t },
            ],
          },
        },
      ],
      hasVolume: true,
    });
    const legendRows = scene.commands.flatMap((command) =>
      command.kind === 'rect' && command.paint === 'legendBackground'
        ? [command]
        : [],
    );
    const mark = scene.commands.find((command) => command.kind === 'circle');

    // The price row and the volume row.
    expect(legendRows).toHaveLength(2);
    expect(mark?.kind).toBe('circle');
    expect(scene.referenceLineCoverRects).toEqual([
      ...legendRows.map(({ height, width, x, y }) => ({ height, width, x, y })),
      ...(mark?.kind === 'circle'
        ? [
            {
              height: mark.radius * 2,
              width: mark.radius * 2,
              x: mark.cx - mark.radius,
              y: mark.cy - mark.radius,
            },
          ]
        : []),
    ]);
    // Neither is over the labels of a line, as the window is.
    expect(scene.overlayRects).toEqual([]);
  });

  it('shows in mobile and desktop layouts alike', () => {
    const mobile = getPanel(holdCandle(1, { isMobileLayout: true }));
    const desktop = getPanel(holdCandle(1, { isMobileLayout: false }));

    expect(desktop).not.toBeNull();
    expect(desktop).toEqual(mobile);
  });

  it('starts under the legend rows of compared symbols', () => {
    const compareSeries = [
      {
        color: '#3179F5',
        key: 'eth',
        label: 'ETH',
        mode: 'percent' as const,
        title: 'ETH',
        values: [10, 11, 12],
      },
    ];

    const scene = holdCandle(1, { compareSeries });
    const rowRect = scene.compareLegendHitRegions?.at(-1)?.rect;
    const panelTop = getPanel(scene)?.background.y ?? 0;

    // The gap is measured from the last compared symbol's row.
    expect(rowRect).toBeDefined();
    expect(panelTop).toBe(
      (rowRect?.y ?? 0) +
        (rowRect?.height ?? 0) +
        TRADING_VIEW_NATIVE_DATA_PANEL_TOP_GAP,
    );
    expect(panelTop).toBeGreaterThan(
      getPanel(holdCandle(1))?.background.y ?? 0,
    );
  });

  it('is left to the chart whose crosshair it is in a split view', () => {
    const followed = buildScene({
      syncedCrosshair: { time: POINTS[1].t, price: 100 },
    });

    expect(followed.crosshairPointIndex).toBe(1);
    expect(getPanel(followed)).toBeNull();
    // The following chart's price row still describes its own candle there.
    expect(getPriceRowTexts(followed)).toEqual([
      'O',
      'H',
      'L',
      'C',
      '-2 (-1.98%)',
    ]);
    // Its own crosshair brings the panel back.
    expect(
      getPanel(
        holdCandle(1, { syncedCrosshair: { time: POINTS[0].t, price: 100 } }),
      ),
    ).not.toBeNull();
  });

  it('shows only while the crosshair is on a candle', () => {
    expect(getPanel(buildScene())).toBeNull();
    expect(getPanel(holdCandle(1, { candleLabels: CANDLE_LABELS }))).toBeNull();
    // Past the latest candle the crosshair is on no candle.
    const idle = buildScene();
    const emptySpace = buildScene({
      crosshair: {
        visible: true,
        x: getCandleX(idle, POINTS.length - 1, POINTS.length) + 12,
        y: 80,
      },
      viewport: { offset: -60, zoomScale: 1 },
    });
    expect(emptySpace.crosshairPointIndex).toBeNull();
    expect(getPanel(emptySpace)).toBeNull();
    // The price row stays on the latest candle there.
    expect(getPriceRowTexts(emptySpace)).toEqual(
      getPriceRowTexts(buildScene()),
    );
  });

  it('is left out of a chart too short for it', () => {
    const scene = holdCandle(1, { height: 120 });

    expect(scene.crosshairPointIndex).toBe(1);
    expect(getPanel(scene)).toBeNull();
    // The price row describes the candle instead.
    expect(getPriceRowTexts(scene)).toEqual([
      'O',
      'H',
      'L',
      'C',
      '-2 (-1.98%)',
    ]);
  });

  describe('with the style from the chart settings', () => {
    const settingsWith = (dataPanel: 'window' | 'top' | 'none') => ({
      ...createTradingViewNativeChartSettings(),
      dataPanel,
    });
    const getLegendTexts = (scene: IScene) =>
      scene.commands.flatMap((command) =>
        command.kind === 'text' && command.font === 'legend'
          ? [command.text]
          : [],
      );

    it('draws the window by default and when the settings ask for it', () => {
      expect(getPanel(holdCandle(1))).not.toBeNull();
      expect(
        getPanel(holdCandle(1, { chartSettings: settingsWith('window') })),
      ).not.toBeNull();
    });

    it('lists what the price row lacks in the legend for the top style', () => {
      const chartSettings = settingsWith('top');
      const held = holdCandle(1, { chartSettings });
      const texts = getLegendTexts(held);

      expect(getPanel(held)).toBeNull();
      // After the price row's own items, in this order.
      expect(texts.slice(texts.indexOf('Amplitude'))).toEqual([
        'Amplitude',
        '4.95%',
        'Volume',
        '20',
        'Time',
        formatTradingViewNativeDataPanelTime(POINTS[1].t, 3600),
      ]);
      expect(texts.indexOf('C')).toBeLessThan(texts.indexOf('Amplitude'));
      // Without a crosshair the legend stays as it was.
      expect(getLegendTexts(buildScene({ chartSettings }))).not.toContain(
        'Amplitude',
      );
    });

    it.each([
      ['a compact chart, which has no price row', { showPriceLegend: false }],
      ['a chart without legend rows', { showLegend: false }],
    ])('draws the window for the top style on %s', (_name, overrides) => {
      const top = holdCandle(1, {
        chartSettings: settingsWith('top'),
        ...overrides,
      });

      // The top style has no row to go in there, so the candle is described
      // as the window style describes it.
      expect(getPanel(top)).toEqual(
        getPanel(
          holdCandle(1, {
            chartSettings: settingsWith('window'),
            ...overrides,
          }),
        ),
      );
      expect(getPanel(top)).not.toBeNull();
      expect(
        getPanel(
          holdCandle(1, { chartSettings: settingsWith('none'), ...overrides }),
        ),
      ).toBeNull();
    });

    it('describes nothing for the none style, in the price row neither', () => {
      const chartSettings = settingsWith('none');
      const held = holdCandle(1, { chartSettings });

      expect(getPanel(held)).toBeNull();
      expect(getPriceRowTexts(held)).toEqual([]);
      // Without a crosshair the row describes the latest candle, as before.
      expect(getPriceRowTexts(buildScene({ chartSettings }))).toEqual(
        getPriceRowTexts(buildScene()),
      );
      // A chart without the names of the summary keeps the row.
      expect(
        getPriceRowTexts(
          holdCandle(1, { candleLabels: CANDLE_LABELS, chartSettings }),
        ),
      ).toEqual(['O', 'H', 'L', 'C', '-2 (-1.98%)']);
    });

    it('keeps the price row of a held candle in a market detail chart for the top style', () => {
      const held = holdCandle(1, {
        chartSettings: settingsWith('top'),
        marketDetailLayout: true,
      });

      expect(getPanel(held)).toBeNull();
      expect(getLegendTexts(held)).toEqual(
        expect.arrayContaining(['O', 'H', 'L', 'C', 'Amplitude']),
      );
    });

    it('leaves the price row out of a market detail chart for the none style', () => {
      const held = holdCandle(1, {
        chartSettings: settingsWith('none'),
        marketDetailLayout: true,
      });

      expect(held.crosshairPointIndex).toBe(1);
      expect(getPanel(held)).toBeNull();
      expect(getPriceRowTexts(held)).toEqual([]);
    });
  });

  describe('in a market detail chart', () => {
    const getPriceLegendLabels = (scene: IScene) =>
      scene.commands.flatMap((command) =>
        command.kind === 'text' &&
        command.font === 'legend' &&
        Object.values(CANDLE_LABELS).includes(command.text)
          ? [command.text]
          : [],
      );

    it('replaces the price row of the candle under the crosshair', () => {
      const scene = holdCandle(1, { marketDetailLayout: true });

      expect(getPriceLegendLabels(scene)).toEqual([]);
      // No price row above it: the panel starts at the top.
      expect(getPanel(scene)?.background.y).toBe(6);
      expect(
        getPriceLegendLabels(buildScene({ marketDetailLayout: true })),
      ).toEqual([]);
    });

    it('keeps that price row where the panel is not shown', () => {
      const short = holdCandle(1, { height: 120, marketDetailLayout: true });
      const followed = buildScene({
        marketDetailLayout: true,
        syncedCrosshair: { time: POINTS[1].t, price: 100 },
      });

      for (const scene of [short, followed]) {
        expect(scene.crosshairPointIndex).toBe(1);
        expect(getPanel(scene)).toBeNull();
        expect(getPriceLegendLabels(scene)).toEqual(['O', 'H', 'L', 'C']);
      }
    });
  });
});
