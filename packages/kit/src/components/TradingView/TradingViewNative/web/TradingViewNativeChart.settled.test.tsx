/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { createTradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { TradingViewNativeLayoutsContext } from '../layouts/TradingViewNativeLayoutsContext';
import { createTradingViewNativeSubIndicatorRenderSnapshots } from '../utils/subIndicatorRender';

import { TradingViewNativeChart } from './TradingViewNativeChart';

import type { ITradingViewNativeLayoutsController } from '../layouts/TradingViewNativeLayoutsContext';
import type { ITradingViewNativeChartProps } from '../TradingViewNativeChart.types';

type IPanes = NonNullable<ITradingViewNativeChartProps['subIndicatorPanes']>;

// What the chart asked storage for, answered when a test says so.
const mockReads = new Map<string, (saved: string) => void>();
// What the last draw put on the chart's canvas.
let mockCanvas:
  | { candles: number; drawings?: string[]; panes: string[] }
  | undefined;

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
    points,
    subIndicatorPanes,
  }: {
    chartDrawings?: { id: string }[];
    points: unknown[];
    subIndicatorPanes: IPanes;
  }) => {
    mockCanvas = {
      candles: points.length,
      drawings: chartDrawings?.map(({ id }) => id),
      panes: subIndicatorPanes.map(({ instanceId }) => instanceId),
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
jest.mock('./TradingViewNativeSubIndicatorPriceAxis', () => ({
  TradingViewNativeSubIndicatorPriceAxis: () => null,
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
