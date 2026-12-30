/** @jest-environment jsdom */

import { act, fireEvent, render } from '@testing-library/react';

import { createTradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { TradingViewNativeLayoutsContext } from '../layouts/TradingViewNativeLayoutsContext';
import { TradingViewNativeMultiChartControlsContext } from '../multiChart/TradingViewNativeMultiChartPanelContext';
import { getTradingViewNativeChartLayout } from '../utils/chartLayout';
import { createTradingViewNativeSubIndicatorRenderSnapshots } from '../utils/subIndicatorRender';

import { TradingViewNativeChart } from './TradingViewNativeChart';

import type { ITradingViewNativeLayoutsController } from '../layouts/TradingViewNativeLayoutsContext';
import type { ITradingViewNativeDividerPointerListener } from '../multiChart/TradingViewNativeMultiChartPanelContext';
import type { ITradingViewNativeChartProps } from '../TradingViewNativeChart.types';

const SPLIT_VIEW_SLOT = {
  dividerPointerListeners: new Set<ITradingViewNativeDividerPointerListener>(),
  drawingTools: {
    container: null,
    getCollapseGain: () => 0,
    isCollapsed: true,
    isToggleOver: false,
    onCollapsedChange: () => undefined,
  },
  renderControls: () => null,
  renderIntervalControl: () => null,
};

type IPanes = NonNullable<ITradingViewNativeChartProps['subIndicatorPanes']>;

// What the chart asked storage for, answered when a test says so.
const mockReads = new Map<string, (saved: string) => void>();
// What the last draw put on the chart's canvas.
let mockCanvas:
  | { candles: number; drawings?: string[]; panes: string[] }
  | undefined;
let mockViewport = { offset: 0, zoomScale: 1 };
let mockCornerControl: { right: number } | undefined;
// What else a draw returns, for the test that needs it.
let mockScene: object | undefined;

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) =>
      new Promise((resolve) => {
        mockReads.set(key, resolve);
      }),
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Spinner: () => null,
  Stack: ({ children, ref }: { children?: never; ref?: never }) => (
    <div ref={ref}>{children}</div>
  ),
  useMedia: () => ({ gtMd: true }),
  useTheme: () => new Proxy({}, { get: () => ({ val: '#000000' }) }),
  useThemeName: () => 'light',
}));
jest.mock('./drawTradingViewNativeCanvasChart', () => ({
  drawTradingViewNativeCanvasChart: ({
    chartDrawings,
    cornerControl,
    liquidationMapPointer,
    points,
    runtimeState,
    subIndicatorPanes,
  }: {
    chartDrawings?: { id: string }[];
    cornerControl: typeof mockCornerControl;
    liquidationMapPointer: { x: number; y: number } | null;
    points: unknown[];
    runtimeState: { viewport: typeof mockViewport };
    subIndicatorPanes: IPanes;
  }) => {
    mockViewport = runtimeState.viewport;
    mockCornerControl = cornerControl;
    mockCanvas = {
      candles: points.length,
      drawings: chartDrawings?.map(({ id }) => id),
      panes: subIndicatorPanes.map(({ instanceId }) => instanceId),
    };
    return {
      ...mockScene,
      liquidationMapHover: liquidationMapPointer
        ? { anchor: liquidationMapPointer, componentId: 'map' }
        : undefined,
      referenceLineHitRegions: [
        {
          id: 'order',
          action: 'cancel',
          price: 100,
          rect: { x: 10, y: 10, width: 20, height: 20 },
        },
      ],
    };
  },
}));
jest.mock('../drawings/useDrawingCanvasText', () => {
  const texts = {};
  return { useDrawingCanvasText: () => texts };
});
jest.mock('../indicatorPanes/IndicatorPaneHandles', () => ({
  IndicatorPaneHandles: () => null,
}));
jest.mock('./drawings/ChartInspector', () => ({ ChartInspector: () => null }));
jest.mock('./drawings/DrawingToolbar', () => ({ DrawingToolbar: () => null }));
jest.mock('./TradingViewNativeNavigationControls', () => ({
  TradingViewNativeNavigationControls: () => null,
}));
jest.mock('./TradingViewNativePriceScaleControls', () => ({
  TradingViewNativePriceScaleControls: () => null,
}));
jest.mock('./useOneKeyWatermarkImage', () => ({
  useOneKeyWatermarkImage: () => null,
}));

const points = Array.from({ length: 50 }, (_, index) => ({
  c: 100,
  h: 101,
  l: 99,
  o: 100,
  t: 3600 * (index + 1),
  v: 1,
}));
const subIndicatorPanes = createTradingViewNativeSubIndicatorRenderSnapshots({
  configs: [
    { id: 'macd', indicator: 'MACD' },
    { id: 'rsi', indicator: 'RSI' },
  ],
  points,
}).map(({ pane }) => pane);

const SAVED_PANES = [
  'trading-view-indicator-panes:v1',
  { order: ['rsi', 'macd'], heights: {} },
] as const;
const SAVED_DRAWINGS = [
  'trading-view-web-drawings:v1',
  [
    {
      id: 'line',
      tool: 'trend',
      color: '#ff0000',
      width: 1,
      dash: 'solid',
      locked: false,
      points: [
        { time: 3600, price: 100 },
        { time: 7200, price: 101 },
      ],
    },
  ],
] as const;

// Charts on one key share their drawings, so each test has its own.
let storageKey = 0;
const report = jest.fn<void, [object, boolean]>();
const isSettled = () => report.mock.calls.at(-1)?.[1];
const controller = {
  chartSettle: { leave: () => undefined, report },
} as unknown as ITradingViewNativeLayoutsController;

function Chart(props: Partial<ITradingViewNativeChartProps>) {
  return (
    <TradingViewNativeLayoutsContext.Provider value={controller}>
      <TradingViewNativeChart
        candleIntervalSeconds={3600}
        candleLabels={{ close: 'C', high: 'H', low: 'L', open: 'O' }}
        chartComponents={[]}
        chartPictureVersion={0}
        chartSettings={createTradingViewNativeChartSettings()}
        chartType="candlestick"
        currentPriceLabel="100"
        drawingStorageKey={String(storageKey)}
        enableDrawings
        hasVolume
        indicatorSeries={[]}
        indicatorSeriesSettingsKey=""
        isSwitchingInterval={false}
        locale="en-US"
        onSubIndicatorSettingsPress={() => undefined}
        points={points}
        subIndicatorPanes={subIndicatorPanes}
        {...props}
      />
    </TradingViewNativeLayoutsContext.Provider>
  );
}

async function renderChart(props: Partial<ITradingViewNativeChartProps> = {}) {
  const view = render(<Chart {...props} />);
  // The reads go out right after the chart mounts.
  await act(async () => undefined);
  return view;
}

async function answerRead([prefix, saved]:
  | typeof SAVED_PANES
  | typeof SAVED_DRAWINGS) {
  const key = `${prefix}:${storageKey}`;
  expect([...mockReads.keys()]).toContain(key);
  await act(async () => mockReads.get(key)?.(JSON.stringify(saved)));
}

describe('when the web chart is settled', () => {
  const { ResizeObserver } = globalThis;

  beforeEach(() => {
    jest.useFakeTimers();
    storageKey += 1;
    mockReads.clear();
    mockCanvas = undefined;
    mockScene = undefined;
    report.mockClear();
    globalThis.ResizeObserver = jest.fn(() => ({
      disconnect: jest.fn(),
      observe: jest.fn(),
      unobserve: jest.fn(),
    }));
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      // The spy takes the method's last overload, which is not the 2D one.
      .mockReturnValue({
        measureText: () => ({ width: 10 }),
      } as unknown as ReturnType<HTMLCanvasElement['getContext']>);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    globalThis.ResizeObserver = ResizeObserver;
  });

  it.each(['time axis', 'indicator axis', 'reference line'])(
    'clears the liquidation hover when the pointer moves to the %s',
    async (control) => {
      jest.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
      jest
        .spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          width: 800,
          right: 800,
          height: 600,
          bottom: 600,
          toJSON: () => ({}),
        });
      const onHover = jest.fn();
      const { getByTestId } = await renderChart({
        testID: 'chart',
        chartComponents: [
          {
            id: 'map',
            type: 'liquidationMap',
            props: { groups: [], longColor: 'red', shortColor: 'green' },
          },
        ],
        onLiquidationMapHover: onHover,
        onReferenceLineAction: jest.fn(),
      });
      const canvas = getByTestId('chart');
      const move = (x: number, y: number) =>
        fireEvent(
          canvas,
          new MouseEvent('pointermove', {
            bubbles: true,
            clientX: x,
            clientY: y,
          }),
        );
      move(600, 100);
      act(() => jest.advanceTimersByTime(32));
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({ componentId: 'map' }),
      );
      if (control === 'reference line') {
        move(20, 20);
      } else {
        fireEvent.pointerOver(
          getByTestId(
            control === 'time axis'
              ? 'chart-time-axis-interaction'
              : 'chart-indicator-price-axis-macd',
          ),
        );
      }
      act(() => jest.advanceTimersByTime(32));
      expect(onHover).toHaveBeenLastCalledWith(null);
      move(600, 100);
      act(() => jest.advanceTimersByTime(32));
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({ componentId: 'map' }),
      );
    },
  );

  // OK-70081: a bar shorter than the divider reaches had no spot to hover.
  it('follows the pointer over a divider of a split view on its edge', async () => {
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({
        x: 564,
        y: 100,
        left: 564,
        top: 100,
        width: 400,
        right: 964,
        height: 300,
        bottom: 400,
        toJSON: () => ({}),
      });
    const onHover = jest.fn();
    const map = { groups: [], longColor: 'red', shortColor: 'green' };
    const renderPanel = (hasMap: boolean) => (
      <TradingViewNativeMultiChartControlsContext.Provider
        value={SPLIT_VIEW_SLOT}
      >
        <Chart
          chartComponents={
            hasMap ? [{ id: 'map', type: 'liquidationMap', props: map }] : []
          }
          onLiquidationMapHover={onHover}
        />
      </TradingViewNativeMultiChartControlsContext.Provider>
    );
    const view = render(renderPanel(true));
    await act(async () => undefined);
    const hoverAt = (pointer: { clientX: number; clientY: number } | null) => {
      act(() => {
        SPLIT_VIEW_SLOT.dividerPointerListeners.forEach((listener) =>
          listener(pointer),
        );
        jest.advanceTimersByTime(32);
      });
      return (
        onHover.mock.calls.at(-1)?.[0] as { anchor: { x: number } } | null
      )?.anchor.x;
    };
    // The chart starts in the middle of the divider, at 564.
    expect(hoverAt({ clientX: 566, clientY: 200 })).toBe(564 + 2);
    expect(hoverAt({ clientX: 563, clientY: 200 })).toBeUndefined();
    expect(hoverAt({ clientX: 564, clientY: 200 })).toBe(564);
    expect(hoverAt(null)).toBeUndefined();
    // The pointer leaves while the map has no data: no card comes back with it.
    hoverAt({ clientX: 566, clientY: 200 });
    view.rerender(renderPanel(false));
    hoverAt(null);
    view.rerender(renderPanel(true));
    act(() => jest.advanceTimersByTime(32));
    expect(onHover).toHaveBeenLastCalledWith(null);
    view.unmount();
    expect(SPLIT_VIEW_SLOT.dividerPointerListeners.size).toBe(0);
  });

  it('takes the pointer on the strip of a rail on the left', async () => {
    const setPointerCapture = jest.fn();
    HTMLCanvasElement.prototype.setPointerCapture = setPointerCapture;
    const map = { groups: [], longColor: '', shortColor: '' };
    const props = { ...map, layout: 'rail', side: 'left' } as const;
    const onHover = jest.fn();
    const onPress = jest.fn();
    const { container, getByTestId } = await renderChart({
      testID: 'chart',
      chartComponents: [{ id: 'map', type: 'liquidationMap', props }],
      onLiquidationMapHover: onHover,
    });
    container.addEventListener('pointerdown', onPress);
    // It can also come to rest there without a move, as a card over it closes.
    for (const [type, x] of [
      ['pointerover', -20],
      ['pointermove', -30],
      ['pointerdown', -30],
    ] as const) {
      const point = { bubbles: true, clientX: x, clientY: 100 };
      fireEvent(getByTestId('chart-strip'), new MouseEvent(type, point));
      act(() => jest.advanceTimersByTime(32));
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({ anchor: { x, y: 100 } }),
      );
    }
    // The plot pans, and a split view gets the press once.
    expect(setPointerCapture.mock.contexts).toEqual([getByTestId('chart')]);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the candles in view beside a rail on the left', async () => {
    const rect = { x: 0, y: 0, top: 0, right: 800, height: 300, bottom: 300 };
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => {
        const strip = document.querySelector('[data-testid="chart-strip"]');
        const left = strip ? 64 : 0;
        return { ...rect, left, width: 800 - left, toJSON: () => ({}) };
      });
    const map = { groups: [], longColor: '', shortColor: '' };
    const props = { ...map, layout: 'rail', side: 'left' } as const;
    const rail = [{ id: 'map', type: 'liquidationMap', props }] as const;
    const { getByTestId, rerender } = await renderChart({ testID: 'chart' });
    const drawWith = (chartComponents: typeof rail | []) => {
      rerender(<Chart testID="chart" chartComponents={[...chartComponents]} />);
      act(() => jest.advanceTimersByTime(32));
      return mockViewport;
    };
    const plain = drawWith([]);
    const beside = drawWith(rail);
    // Narrower candles, as many as before, and none of it is kept.
    expect(beside.zoomScale).toBeLessThan(1);
    expect(beside.zoomScale).toBeGreaterThan(0.9);
    expect([drawWith([]), drawWith(rail)]).toEqual([plain, beside]);
    // What is drawn follows the pointer.
    HTMLCanvasElement.prototype.setPointerCapture = jest.fn();
    for (const [type, clientX] of [
      ['pointerdown', 300],
      ['pointermove', 340],
    ] as const) {
      const init = { bubbles: true, clientX, clientY: 100 };
      fireEvent(getByTestId('chart'), new MouseEvent(type, init));
    }
    act(() => jest.advanceTimersByTime(32));
    expect(mockViewport.offset - beside.offset).toBeCloseTo(40);
  });

  it('tells a map on the left how far the button of the tools reaches', async () => {
    const { rerender } = await renderChart();
    const drawWith = (layout: 'dock' | 'rail', isCollapsed: boolean) => {
      const map = { groups: [], longColor: '', shortColor: '' };
      const props = { ...map, layout, side: 'left' } as const;
      rerender(
        <Chart
          chartComponents={[{ id: 'map', type: 'liquidationMap', props }]}
          drawingToolsCollapse={{
            isCollapsed,
            onCollapsedChange: () => undefined,
          }}
        />,
      );
      act(() => jest.advanceTimersByTime(32));
      return mockCornerControl?.right;
    };
    expect([drawWith('dock', false), drawWith('dock', true)]).toEqual([7, 26]);
    // From the plot, which starts 64 px past the strip of a rail.
    expect([drawWith('rail', true), drawWith('rail', false)]).toEqual([
      26 - 64,
      7 - 64,
    ]);
  });

  it('draws nothing for a shortcut on the strip of a rail', async () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const prices = { minPrice: 99, maxPrice: 101, priceChartHeight: 300 };
    const layout = { ...prices, mainChartBottom: 300, priceAxisX: 400 };
    mockScene = { layout, viewport: { offset: 0, zoomScale: 1 } };
    const map = { groups: [], longColor: '', shortColor: '' };
    const props = { ...map, layout: 'rail', side: 'left' } as const;
    const { getByTestId } = await renderChart({
      testID: 'chart',
      chartComponents: [{ id: 'map', type: 'liquidationMap', props }],
    });
    await answerRead(SAVED_DRAWINGS);
    act(() => jest.advanceTimersByTime(32));
    const drawAt = async (testID: string, clientX: number) => {
      const point = { bubbles: true, clientX, clientY: 100 };
      fireEvent(getByTestId(testID), new MouseEvent('pointermove', point));
      fireEvent.keyDown(getByTestId('chart'), { altKey: true, code: 'KeyH' });
      await act(async () => jest.advanceTimersByTime(32));
      return mockCanvas?.drawings?.length;
    };
    expect(await drawAt('chart', 200)).toBe(2);
    // The pointer has left the plot, where the line before was drawn.
    expect(await drawAt('chart-strip', -30)).toBe(2);
  });

  it('tells the prices in view and their interval once it draws candles', async () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const layout = { maxPrice: 101, minPrice: 99, priceChartHeight: 300 };
    mockScene = { layout, viewport: { offset: 0, zoomScale: 1 } };
    const onPriceRangeDrawn = jest.fn();
    const { rerender } = await renderChart({ onPriceRangeDrawn, points: [] });
    act(() => jest.advanceTimersByTime(32));
    // Without candles the range is a made-up one.
    expect(mockCanvas?.candles).toBe(0);
    expect(onPriceRangeDrawn).not.toHaveBeenCalled();

    rerender(
      <Chart
        candleIntervalSeconds={900}
        onPriceRangeDrawn={onPriceRangeDrawn}
      />,
    );
    act(() => jest.advanceTimersByTime(32));
    expect(onPriceRangeDrawn).toHaveBeenLastCalledWith(
      expect.objectContaining(layout),
      900,
    );
  });

  it('does not follow the pointer for the text of a map without data', async () => {
    const emptyNote = { text: '-', color: 'gray', backgroundColor: 'white' };
    const props = { emptyNote, groups: [], longColor: '', shortColor: '' };
    const onLiquidationMapHover = jest.fn();
    const { getByTestId } = await renderChart({
      testID: 'chart',
      chartComponents: [{ id: 'map', type: 'liquidationMap', props }],
      onLiquidationMapHover,
    });
    fireEvent.pointerMove(getByTestId('chart-price-axis-interaction'));
    act(() => jest.advanceTimersByTime(32));
    expect(onLiquidationMapHover).not.toHaveBeenCalled();
  });

  it('follows the pointer for a map that can say none of its levels is in view', async () => {
    const emptyNote = { text: '-', color: 'gray', backgroundColor: 'white' };
    const props = { emptyNote, longColor: '', shortColor: '' };
    const groups = [{ buckets: [] }];
    const onLiquidationMapHover = jest.fn();
    const { getByTestId } = await renderChart({
      testID: 'chart',
      chartComponents: [
        { id: 'map', type: 'liquidationMap', props: { ...props, groups } },
      ],
      onLiquidationMapHover,
    });
    fireEvent.pointerMove(getByTestId('chart-price-axis-interaction'));
    act(() => jest.advanceTimersByTime(32));
    expect(onLiquidationMapHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ componentId: 'map' }),
    );
  });

  // OK-70096: over the map, the button covers its bars and its total.
  it.each([
    { layout: 'dock', yAxis: false, right: 400 },
    { layout: 'ribbons', yAxis: true, right: 400 - 11 },
    { layout: 'rail', yAxis: true, right: 400 },
    { layout: 'rail', yAxis: false, right: 400 - 64 },
  ] as const)(
    'puts the price button beside a map over the end of the plot ($layout, price axis $yAxis)',
    async ({ layout, yAxis, right }) => {
      jest
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(null);
      mockScene = {
        layout: getTradingViewNativeChartLayout({
          candleIntervalSeconds: 3600,
          hasVolume: false,
          height: 300,
          minimumTimeTickIndexSpacing: 1,
          points,
          priceAxisWidth: 60,
          priceRangeScale: 1,
          priceScaleMode: 'linear',
          visiblePointRange: { startIndex: 0, endIndex: 50 },
          width: 460,
        }),
        viewport: { offset: 0, zoomScale: 1 },
      };
      const bucket = { priceLow: 99, priceHigh: 100, notionalUsd: 1 };
      const buckets = [{ ...bucket, side: 'long' as const }];
      const props = { groups: [{ buckets }], longColor: '', shortColor: '' };
      const chartSettings = createTradingViewNativeChartSettings();
      const { getByTestId } = await renderChart({
        testID: 'chart',
        chartComponents: [
          { id: 'map', type: 'liquidationMap', props: { ...props, layout } },
        ],
        chartSettings: {
          ...chartSettings,
          options: { ...chartSettings.options, yAxis },
        },
        onPriceSelect: jest.fn(),
      });
      act(() => jest.advanceTimersByTime(32));
      const move = new MouseEvent('pointermove', {
        bubbles: true,
        clientY: 99,
      });
      fireEvent(
        getByTestId('chart'),
        Object.assign(move, { pointerType: 'mouse' }),
      );
      const { style } = getByTestId('trading-view-native-price-action');
      expect(style.left).toBe(`${right - 24}px`);
    },
  );

  it.each([
    ['drawings', [SAVED_PANES, SAVED_DRAWINGS]],
    ['panes', [SAVED_DRAWINGS, SAVED_PANES]],
  ] as const)(
    'waits for its saved %s, and shows all it saved two frames later',
    async (_, [first, last]) => {
      await renderChart();
      await answerRead(first);
      expect(isSettled()).toBe(false);
      await answerRead(last);
      expect(isSettled()).toBe(true);
      // The page keeps the picture of the old charts for two more frames.
      act(() => jest.advanceTimersByTime(32));
      expect(mockCanvas).toEqual({
        candles: 50,
        drawings: ['line'],
        panes: ['rsi', 'macd'],
      });
    },
  );

  it('waits while what it shows is still loading', async () => {
    const { rerender } = await renderChart({ isLoading: true });
    await answerRead(SAVED_PANES);
    await answerRead(SAVED_DRAWINGS);
    expect(isSettled()).toBe(false);
    rerender(<Chart />);
    expect(isSettled()).toBe(true);
  });

  it('takes a chart for empty only once nothing loads anymore', async () => {
    const { rerender } = await renderChart({ isLoading: true, points: [] });
    expect(isSettled()).toBe(false);
    rerender(<Chart points={[]} />);
    expect(isSettled()).toBe(true);
  });
});
