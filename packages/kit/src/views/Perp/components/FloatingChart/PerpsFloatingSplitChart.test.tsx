/** @jest-environment jsdom */

import { useContext } from 'react';
import type { ComponentProps, ReactElement, ReactNode, Ref } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { createPortal } from 'react-dom';

import type {
  ITradingViewNativeMultiChartPanel,
  ITradingViewNativeMultiChartProps,
  ITradingViewNativeProps,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TradingViewNativeMultiChartControlsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createTradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';

import { PerpsFloatingSplitChart } from './PerpsFloatingSplitChart';
import { usePerpsFloatingChartFirstPanel } from './usePerpsFloatingChartFirstPanel';

import type { PerpNativeSplitPanel } from '../PerpNativeCandles';

const mockStorage = new Map<string, string>();
const mockRead = jest.fn(
  async (key: string): Promise<string | null> => mockStorage.get(key) ?? null,
);
const mockWrite = jest.fn((key: string, value: string): Promise<void> => {
  mockStorage.set(key, value);
  return Promise.resolve();
});
const mockLogError = jest.fn<void, [string]>();
let mockGridProps: ITradingViewNativeMultiChartProps | undefined;
let mockVisible = true;
const mockVisibilityListeners = new Set<(visible: boolean) => void>();
const mockSetTradeRouteViewState = jest.fn();
const mockSwitchTradeInstrument = jest.fn();
const mockPageIndicatorSettings = createTradingViewNativeIndicatorSettings();
const mockActiveDisplay = { label: 'BTCUSDC' };

// The grid is a stand-in that keeps its props, or the grid itself where a
// test is about what it shows.
let mockShowsGridItself = false;
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => {
  const { TradingViewNativeMultiChart: Grid } = jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChart')
  >(
    '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChart',
  );
  return {
    TradingViewNativeMultiChart: (props: ITradingViewNativeMultiChartProps) => {
      mockGridProps = props;
      return mockShowsGridItself ? (
        <Grid {...props} />
      ) : (
        <div data-testid="grid" />
      );
    },
    getTradingViewNativeSourceKey: (source: { coin: string }) => source.coin,
  };
});
// What the grid itself is built from.
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({
    children,
    ref,
    testID,
    'data-selected': selected,
  }: {
    children?: ReactNode;
    ref?: Ref<HTMLDivElement>;
    testID?: string;
    'data-selected'?: string;
  }) => (
    <div ref={ref} data-testid={testID} data-selected={selected}>
      {children}
    </div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartDivider',
  () => ({ TradingViewNativeMultiChartDivider: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartLayoutSelect',
  () => ({ TradingViewNativeMultiChartLayoutSelect: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartLocalStorage',
  () => ({
    readChartLocalStorage: (key: string) => mockRead(key),
    writeChartLocalStorage: (key: string, value: string) =>
      mockWrite(key, value),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/chartVisibility',
  () => ({
    getChartVisibilityState: () => mockVisible,
    onChartVisibilityStateChange: (
      _hostDocument: Document | undefined,
      listener: (visible: boolean) => void,
    ) => {
      mockVisibilityListeners.add(listener);
      return () => mockVisibilityListeners.delete(listener);
    },
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: {
      setTradeRouteViewState: mockSetTradeRouteViewState,
      switchTradeInstrument: mockSwitchTradeInstrument,
    },
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsTradingViewIndicatorSettingsPersistAtom: () => [
    mockPageIndicatorSettings,
  ],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/perpsUtils', () => ({
  isSpotInstrument: (coin?: string) =>
    Boolean(coin && (coin.startsWith('@') || coin.includes('/'))),
}));
// Stands in for a panel's chart. In the grid itself it places its controls
// row and its drawing tools as the chart does: where the grid has room for
// them, which is for the selected panel only.
function MockPanelChart({
  panel,
}: {
  panel: ITradingViewNativeMultiChartPanel;
}) {
  const slot = useContext(TradingViewNativeMultiChartControlsContext);
  const tools = slot?.drawingTools.container;
  return (
    <>
      {slot?.renderControls(<span data-testid={`controls-${panel.id}`} />)}
      {tools
        ? createPortal(<span data-testid={`tools-${panel.id}`} />, tools)
        : null}
      <span data-testid={`chart-${panel.id}`} />
    </>
  );
}
jest.mock('../PerpNativeCandles', () => ({
  PerpNativeSplitPanel: MockPanelChart,
  getPerpsChartDefaultPanelSource: () => ({
    kind: 'hyperliquid',
    coin: 'SOL',
    environment: 'mainnet',
  }),
  usePerpsActiveChartDisplay: () => mockActiveDisplay,
}));
jest.mock('./perpsFloatingChartInstrument', () => ({
  PERPS_FLOATING_CHART_PANEL_ID: 'floating',
}));

const LAYOUT_STORAGE_KEY = 'perps-floating-chart-multi-chart:v1';
const indicatorSettings = createTradingViewNativeIndicatorSettings();
const coin = (name: string): ITradingViewNativeSource => ({
  kind: 'hyperliquid',
  coin: name,
  environment: 'mainnet',
});
const chartProps: Omit<ITradingViewNativeProps, 'source'> = {
  testID: 'perp-floating-chart-window-chart',
  storageNamespace: 'perps',
};
const drawingToolsCollapse = {
  isCollapsed: true,
  onCollapsedChange: jest.fn(),
};

/** The window's charts while the page trades the coin. */
function WindowCharts({ pageCoin }: { pageCoin: string }) {
  return (
    <PerpsFloatingSplitChart
      chartProps={chartProps}
      drawingToolsCollapse={drawingToolsCollapse}
      firstPanel={usePerpsFloatingChartFirstPanel(pageCoin)}
    />
  );
}

async function renderChart(pageCoin = 'BTC') {
  const view = render(<WindowCharts pageCoin={pageCoin} />);
  // The saved split view is read first.
  await act(async () => {});
  const rerender = (nextCoin: string) =>
    view.rerender(<WindowCharts pageCoin={nextCoin} />);
  return { ...view, rerender };
}

const getGrid = () => {
  if (!mockGridProps) {
    throw new OneKeyLocalError('The grid is not on screen');
  }
  return mockGridProps;
};

function saveLayout(layout: ITradingViewNativeMultiChartLayout) {
  mockStorage.set(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
}

describe('split view of the Perps floating window', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockGridProps = undefined;
    mockShowsGridItself = false;
    mockVisible = true;
    mockVisibilityListeners.clear();
  });
  afterEach(cleanup);

  it('opens on a single chart of the page token, apart from the page split view', async () => {
    const view = render(<WindowCharts pageCoin="BTC" />);
    // Nothing until the window's own split view is read.
    expect(mockGridProps).toBeUndefined();
    await act(async () => {});

    expect(getGrid()).toMatchObject({
      layout: { preset: '1', panels: {} },
      activeSource: coin('BTC'),
      hostSourcePanel: 'main',
      panelScopePrefix: 'floating-',
      layoutKey: 'perps-floating-chart',
      drawingToolsCollapse,
      defaultIndicatorSettings: mockPageIndicatorSettings,
    });
    // Nothing saved yet is no error.
    expect(mockLogError).not.toHaveBeenCalled();
    view.unmount();
  });

  it('restores its own split view and saves every change under its own key', async () => {
    const saved: ITradingViewNativeMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: coin('ETH'), indicatorSettings } },
    };
    saveLayout(saved);
    await renderChart();
    expect(getGrid().layout).toEqual(saved);

    act(() => {
      void getGrid().onLayoutChange((current) => ({ ...current, preset: '4' }));
    });

    expect(getGrid().layout.preset).toBe('4');
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(mockWrite.mock.calls[0][0]).toBe(LAYOUT_STORAGE_KEY);
    expect(JSON.parse(mockWrite.mock.calls[0][1])).toMatchObject({
      preset: '4',
    });

    // Nothing changed, nothing saved.
    act(() => {
      void getGrid().onLayoutChange((current) => current);
    });
    expect(mockWrite).toHaveBeenCalledTimes(1);
  });

  describe('when its storage fails', () => {
    const SINGLE_CHART = { preset: '1', panels: {} };
    const saved: ITradingViewNativeMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: coin('ETH'), indicatorSettings } },
    };
    const split = (preset: '2v' | '4') => () =>
      void getGrid().onLayoutChange((current) => ({ ...current, preset }));
    const ERROR_KIND =
      '{"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}';

    it('opens on a single chart when the split view is damaged, and logs that alone', async () => {
      mockStorage.set(LAYOUT_STORAGE_KEY, '{not json');
      await renderChart();

      expect(getGrid().layout).toEqual(SINGLE_CHART);
      expect(mockLogError.mock.calls).toEqual([
        [
          'Perps floating chart split view failed to parse: {"name":"SyntaxError"}',
        ],
      ]);
    });

    it('opens on a single chart when the read fails, and logs that apart', async () => {
      mockRead.mockRejectedValueOnce(new OneKeyLocalError('what it failed on'));
      await renderChart();

      expect(getGrid().layout).toEqual(SINGLE_CHART);
      expect(mockLogError.mock.calls).toEqual([
        [`Perps floating chart split view failed to read: ${ERROR_KIND}`],
      ]);
    });

    it('keeps a change on screen when it cannot be saved, and logs that', async () => {
      await renderChart();
      mockWrite.mockRejectedValueOnce(new OneKeyLocalError('disk full'));
      await act(async () => split('4')());

      expect(getGrid().layout.preset).toBe('4');
      expect(mockLogError.mock.calls).toEqual([
        [`Perps floating chart split view failed to save: ${ERROR_KIND}`],
      ]);
    });

    describe('to answer', () => {
      let answer: (value: string | null) => void;
      beforeEach(() => {
        jest.useFakeTimers();
        mockRead.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        );
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      it('shows a single chart meanwhile, and the saved split view once read', async () => {
        await renderChart();
        expect(mockGridProps).toBeUndefined();
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(getGrid().layout).toEqual(SINGLE_CHART);
        // Waiting saves nothing over what is there.
        expect(mockWrite).not.toHaveBeenCalled();

        await act(async () => answer(JSON.stringify(saved)));
        expect(getGrid().layout).toEqual(saved);
        act(split('4'));
        expect(JSON.parse(mockWrite.mock.calls[0][1])).toEqual({
          ...saved,
          preset: '4',
        });
      });

      it('keeps a split view made meanwhile over the one read late', async () => {
        await renderChart();
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        act(split('2v'));
        await act(async () => answer(JSON.stringify(saved)));

        expect(getGrid().layout.preset).toBe('2v');
        expect(mockWrite).toHaveBeenCalledTimes(1);
      });

      it('shows nothing late in a window closed meanwhile', async () => {
        const { unmount } = await renderChart();
        unmount();
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(mockLogError).not.toHaveBeenCalled();
      });
    });
  });

  describe('the selected panel, in the grid itself', () => {
    const GRID = 'perp-floating-chart-window-split-view';
    const saved: ITradingViewNativeMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: { 'panel-2': { source: coin('ETH'), indicatorSettings } },
    };
    // The one controls row and the one drawing tools column are its chart's.
    const expectSelected = (id: 'main' | 'panel-2') => {
      const other = id === 'main' ? 'panel-2' : 'main';
      const getPanel = (panelId: string) =>
        screen.getByTestId(`${GRID}-panel-${panelId}`);
      expect(getPanel(id).dataset.selected).toBe('true');
      expect(getPanel(other).dataset.selected).toBeUndefined();
      expect(
        screen
          .getByTestId(`${GRID}-controls`)
          .contains(screen.getByTestId(`controls-${id}`)),
      ).toBe(true);
      expect(
        screen
          .getByTestId(`${GRID}-drawing-tools`)
          .contains(screen.getByTestId(`tools-${id}`)),
      ).toBe(true);
      expect(screen.queryByTestId(`controls-${other}`)).toBeNull();
      expect(screen.queryByTestId(`tools-${other}`)).toBeNull();
    };
    // Storage answers after the single chart is on screen.
    const renderChartReadLate = async () => {
      let answer: (value: string | null) => void = () => undefined;
      mockRead.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await renderChart();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId('controls-main')).toBeTruthy();
      expect(screen.queryByTestId(`${GRID}-panel-panel-2`)).toBeNull();
      await act(async () => answer(JSON.stringify(saved)));
    };
    const originalPointerEvent = globalThis.PointerEvent;

    beforeAll(() => {
      // jsdom has no PointerEvent, and the grid reads the pressed button.
      globalThis.PointerEvent =
        MouseEvent as unknown as typeof globalThis.PointerEvent;
    });
    afterAll(() => {
      globalThis.PointerEvent = originalPointerEvent;
    });
    beforeEach(() => {
      jest.useFakeTimers();
      mockShowsGridItself = true;
      saveLayout(saved);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('is the saved one when the split view is read at once', async () => {
      await renderChart();

      expectSelected('panel-2');
      expect(mockWrite).not.toHaveBeenCalled();
    });

    it('is the saved one when the split view is read late, after the single chart', async () => {
      await renderChartReadLate();

      expectSelected('panel-2');
      expect(mockWrite).not.toHaveBeenCalled();
    });

    it('moves to a panel pressed after a late read, and is saved with the split view', async () => {
      await renderChartReadLate();

      await act(async () => {
        fireEvent.pointerDown(screen.getByTestId('chart-main'), { button: 0 });
      });

      expectSelected('main');
      expect(mockWrite).toHaveBeenCalledTimes(1);
      expect(JSON.parse(mockWrite.mock.calls[0][1])).toMatchObject({
        ...saved,
        activePanelId: 'main',
      });
    });
  });

  it('follows the page token in the first panel, and holds one picked there until the page moves', async () => {
    const { rerender } = await renderChart('BTC');

    let switched: boolean | undefined;
    await act(async () => {
      switched = await getGrid().onSelectPanel(coin('ETH'));
    });
    expect(switched).toBe(true);
    expect(getGrid().activeSource).toEqual(coin('ETH'));
    // The page goes on trading its own token.
    expect(mockSwitchTradeInstrument).not.toHaveBeenCalled();

    act(() => rerender('SOL'));
    expect(getGrid().activeSource).toEqual(coin('SOL'));

    // Back on the first token, the page's token shows, not the one picked.
    act(() => rerender('BTC'));
    expect(getGrid().activeSource).toEqual(coin('BTC'));
  });

  it('streams spot quotes while a split panel on screen shows a spot token', async () => {
    saveLayout({
      preset: '2h',
      panels: { 'panel-2': { source: coin('@107'), indicatorSettings } },
    });
    const { unmount } = await renderChart();
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      floatingChartPanelsSpotActive: true,
    });

    // The window is out of sight.
    act(() => {
      mockVisible = false;
      mockVisibilityListeners.forEach((listener) => listener(false));
    });
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      floatingChartPanelsSpotActive: false,
    });

    act(() => {
      mockVisible = true;
      mockVisibilityListeners.forEach((listener) => listener(true));
    });
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      floatingChartPanelsSpotActive: true,
    });

    unmount();
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      floatingChartPanelsSpotActive: false,
    });
  });

  it('asks for no spot quotes for a single chart or perp panels', async () => {
    saveLayout({
      preset: '1',
      panels: { 'panel-2': { source: coin('@107'), indicatorSettings } },
    });
    const { rerender } = await renderChart('@107');
    expect(mockSetTradeRouteViewState).not.toHaveBeenCalled();

    act(() => rerender('BTC'));
    act(() => {
      void getGrid().onLayoutChange(() => ({
        preset: '2h',
        panels: { 'panel-2': { source: coin('ETH'), indicatorSettings } },
      }));
    });
    expect(mockSetTradeRouteViewState).not.toHaveBeenCalled();

    // A spot token in the first panel asks for them too.
    act(() => rerender('@107'));
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      floatingChartPanelsSpotActive: true,
    });
  });

  it('shows each panel read-only, streaming while the window is on screen', async () => {
    saveLayout({
      preset: '2h',
      panels: { 'panel-2': { source: coin('ETH'), indicatorSettings } },
    });
    await renderChart();
    const panel = {
      id: 'panel-2',
      source: coin('ETH'),
    } as ITradingViewNativeMultiChartPanel;

    const element = getGrid().renderPanel(panel) as ReactElement<
      ComponentProps<typeof PerpNativeSplitPanel>
    >;

    expect(element.props).toMatchObject({
      panel,
      activeDisplay: mockActiveDisplay,
      enableTradingUi: false,
      hostProps: chartProps,
      isInFloatingWindow: true,
      isVisible: true,
    });
  });
});
