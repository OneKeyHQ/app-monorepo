/** @jest-environment jsdom */

import type { ComponentProps, ReactElement } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import type {
  ITradingViewNativeMultiChartPanel,
  ITradingViewNativeMultiChartProps,
  ITradingViewNativeProps,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createTradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';

import { PerpsFloatingSplitChart } from './PerpsFloatingSplitChart';

import type { PerpNativeSplitPanel } from '../PerpNativeCandles';

const mockStorage = new Map<string, string>();
const mockWrite = jest.fn((key: string, value: string) => {
  mockStorage.set(key, value);
  return Promise.resolve();
});
let mockGridProps: ITradingViewNativeMultiChartProps | undefined;
let mockVisible = true;
const mockVisibilityListeners = new Set<(visible: boolean) => void>();
const mockSetTradeRouteViewState = jest.fn();
const mockSwitchTradeInstrument = jest.fn();
const mockPageIndicatorSettings = createTradingViewNativeIndicatorSettings();
const mockActiveDisplay = { label: 'BTCUSDC' };

jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNativeMultiChart: (props: ITradingViewNativeMultiChartProps) => {
    mockGridProps = props;
    return <div data-testid="grid" />;
  },
  getTradingViewNativeSourceKey: (source: { coin: string }) => source.coin,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartLocalStorage',
  () => ({
    readChartLocalStorage: async (key: string) => mockStorage.get(key) ?? null,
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
jest.mock('@onekeyhq/shared/src/utils/perpsUtils', () => ({
  isSpotInstrument: (coin?: string) =>
    Boolean(coin && (coin.startsWith('@') || coin.includes('/'))),
}));
jest.mock('../PerpNativeCandles', () => ({
  PerpNativeSplitPanel: () => null,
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

async function renderChart(pageCoin = 'BTC') {
  const view = render(
    <PerpsFloatingSplitChart
      coin={pageCoin}
      chartProps={chartProps}
      drawingToolsCollapse={drawingToolsCollapse}
    />,
  );
  // The saved split view is read first.
  await act(async () => {});
  const rerender = (nextCoin: string) =>
    view.rerender(
      <PerpsFloatingSplitChart
        coin={nextCoin}
        chartProps={chartProps}
        drawingToolsCollapse={drawingToolsCollapse}
      />,
    );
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
    mockVisible = true;
    mockVisibilityListeners.clear();
  });
  afterEach(cleanup);

  it('opens on a single chart of the page token, apart from the page split view', async () => {
    const view = render(
      <PerpsFloatingSplitChart
        coin="BTC"
        chartProps={chartProps}
        drawingToolsCollapse={drawingToolsCollapse}
      />,
    );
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

  it('opens on a single chart when the saved split view cannot be read', async () => {
    mockStorage.set(LAYOUT_STORAGE_KEY, '{not json');
    await renderChart();
    expect(getGrid().layout).toEqual({ preset: '1', panels: {} });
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
