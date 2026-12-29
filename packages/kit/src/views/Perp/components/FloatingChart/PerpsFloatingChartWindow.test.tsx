/** @jest-environment jsdom */

import { useContext } from 'react';
import type { ComponentProps, Context, ReactNode } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import type {
  ITradingViewNativeMultiChartProps,
  ITradingViewNativeProps,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { IActiveTradeInstrument } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import { FLOATING_CHART_TITLE_HEIGHT } from '@onekeyhq/shared/src/modules/FloatingChart/web/floatingChartWindowModule';

import { PerpsFloatingChartWindow } from './PerpsFloatingChartWindow';

import type { PerpsFloatingSplitChart } from './PerpsFloatingSplitChart';

const mockStopMirror = jest.fn();
const mockMirrorDocument = jest.fn(
  (_source: Document, _target: Window) => mockStopMirror,
);
const mockCompareSymbolProvider = { getDefaultSymbols: jest.fn() };
let mockChartProps: ComponentProps<typeof PerpsFloatingSplitChart> | undefined;
type IMockChartModeSelect = { value: string } | null;
let mockChartModeSelect: IMockChartModeSelect = null;
const mockChartSwitch = jest.fn();
const createMockMode = (value: 'native' | 'tradingView' | 'depth') => ({
  engine: value === 'depth' ? 'native' : value,
  showsDepthChart: value === 'depth',
  select: { value },
  onChartSwitch: mockChartSwitch,
});
let mockMode = createMockMode('native');
const mockStorage = new Map<string, unknown>();
const mockStorageSet = jest.fn((key: string, value: unknown) =>
  mockStorage.set(key, value),
);
const mockTokenSync = jest.fn<void, []>();
// Off: a stand-in for the window's split view. On: its real split view and
// panels, down to the props of each chart.
let mockRendersCharts = false;
// The last props of each chart on screen, by its test ID.
const mockCharts = new Map<string, ITradingViewNativeProps>();
// The window's saved split view; none opens a single chart.
let mockSavedLayout: string | null = null;
let mockGridProps: ITradingViewNativeMultiChartProps | undefined;
// The page's trade instrument, which the window's first chart follows.
let mockTradeInstrument: IActiveTradeInstrument = {
  mode: 'perp',
  coin: 'BTC',
  assetId: undefined,
  universe: undefined,
};
const mockTradeInstrumentListeners = new Set<() => void>();
// A token's metadata stays on its way unless a test hands it over.
const mockGetSymbolMeta = jest.fn(
  (_: { coin: string }) => new Promise<unknown>(() => {}),
);

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    h,
    testID,
  }: {
    children?: ReactNode;
    h?: number;
    testID?: string;
  }) => (
    <div data-testid={testID} data-height={h}>
      {children}
    </div>
  );
  return { SizableText: Box, XStack: Box, YStack: Box };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
  () => ({
    TradingViewChartModeSelectContext: jest
      .requireActual<typeof import('react')>('react')
      .createContext(null),
  }),
);
jest.mock('./PerpsFloatingChartModes', () => ({
  usePerpsFloatingChartMode: () => mockMode,
  PerpsFloatingTradingViewChart: ({
    coin,
    onChartSwitch,
  }: {
    coin: string;
    onChartSwitch?: () => void;
  }) => (
    <div data-testid="floating-trading-view" data-switch={!!onChartSwitch}>
      {coin}
    </div>
  ),
  PerpsFloatingDepthChart: ({
    coin,
    engine,
  }: {
    coin: string;
    engine: string;
  }) => (
    <div data-testid="floating-depth">
      {coin} over {engine}
    </div>
  ),
}));
jest.mock('./PerpsFloatingSplitChart', () => {
  const actual = jest.requireActual<typeof import('./PerpsFloatingSplitChart')>(
    './PerpsFloatingSplitChart',
  );
  return {
    PerpsFloatingSplitChart: (
      props: ComponentProps<typeof PerpsFloatingSplitChart>,
    ) => {
      mockChartProps = props;
      const { TradingViewChartModeSelectContext } = jest.requireMock<{
        TradingViewChartModeSelectContext: Context<IMockChartModeSelect>;
      }>('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls');
      mockChartModeSelect = useContext(TradingViewChartModeSelectContext);
      return mockRendersCharts ? (
        <actual.PerpsFloatingSplitChart {...props} />
      ) : (
        <div data-testid={props.chartProps.testID}>
          chart of {props.firstPanel.coin}
        </div>
      );
    },
  };
});
// The grid itself is covered beside it; here it hands each panel of the saved
// preset to the window, its first panel on the page's token.
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNative: (props: ITradingViewNativeProps) => {
    mockCharts.set(props.testID ?? '', props);
    return null;
  },
  TradingViewNativeMultiChart: (props: ITradingViewNativeMultiChartProps) => {
    mockGridProps = props;
    const { activeSource, layout, renderPanel } = props;
    const { Fragment } = jest.requireActual<typeof import('react')>('react');
    const { getTradingViewNativeMultiChartPanelIds } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout')
    >(
      '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout',
    );
    const ids = getTradingViewNativeMultiChartPanelIds(layout.preset);
    return ids.map((id, index) => {
      const source = index === 0 ? activeSource : layout.panels[id]?.source;
      return source ? (
        <Fragment key={id}>
          {renderPanel({
            id,
            index,
            isMain: index === 0,
            isActive: index === 0,
            isSplit: ids.length > 1,
            isSymbolSynced: false,
            source,
            layoutControl: null,
            intervalControl: null,
            selectSource: () => undefined,
          })}
        </Fragment>
      ) : null;
    });
  },
  getTradingViewNativeSourceKey: (source: { coin: string }) => source.coin,
  replaceTradingViewNativeMultiChartLayout: () => undefined,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartLocalStorage',
  () => ({
    readChartLocalStorage: async () => mockSavedLayout,
    writeChartLocalStorage: async (_key: string, value: string) => {
      mockSavedLayout = value;
    },
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/chartVisibility',
  () => ({
    getChartVisibilityState: () => true,
    onChartVisibilityStateChange: () => () => undefined,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider',
  () => ({ TradingViewNativeLayoutsProvider: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader',
  () => ({ TradingViewNativeTokenHeader: () => null }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => {
  // The page's trade instrument, followed as the atom is.
  const useTradeInstrument = () => {
    const { useSyncExternalStore } =
      jest.requireActual<typeof import('react')>('react');
    return useSyncExternalStore(
      (listener: () => void) => {
        mockTradeInstrumentListeners.add(listener);
        return () => {
          mockTradeInstrumentListeners.delete(listener);
        };
      },
      () => mockTradeInstrument,
    );
  };
  return {
    useActiveTradeInstrumentAtom: () => [useTradeInstrument()],
    useChartSelectedPanelIdAtom: () => [undefined, () => undefined],
    useHyperliquidActions: () => ({
      current: {
        markAllAssetCtxsNotRequired: () => undefined,
        markAllAssetCtxsRequired: () => undefined,
        setTradeRouteViewState: () => undefined,
        switchTradeInstrument: async () => true,
      },
    }),
    useTradeInstrument,
  };
});
// Named from the trade instrument, as the hook names it.
jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => {
    const { useTradeInstrument } = jest.requireMock<{
      useTradeInstrument: () => IActiveTradeInstrument;
    }>('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid');
    const tradeInstrument = useTradeInstrument();
    return jest
      .requireActual<typeof import('../../hooks/useActiveTradeDisplayUtils')>(
        '../../hooks/useActiveTradeDisplayUtils',
      )
      .buildActiveTradeDisplay({
        tradeInstrument,
        perpsAsset: {
          coin: tradeInstrument.coin,
          assetId: undefined,
          universe: undefined,
          margin: undefined,
        },
      });
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsTradingViewIndicatorSettingsPersistAtom: () => [{}],
}));
jest.mock('../../hooks/usePerpLatestTrade', () => ({
  usePerpLatestTrade: () => ({ trade: undefined }),
}));
jest.mock('../../hooks/usePerpMarketForeground', () => ({
  usePerpMarketForeground: () => true,
}));
jest.mock('../../hooks/usePerpsChartOrderMenu', () => ({
  usePerpsChartOrderMenu: () => ({}),
}));
jest.mock('../../hooks/usePerpsNativeChartLines', () => ({
  usePerpsNativeChartLines: () => ({ chartComponents: [] }),
}));
jest.mock('../../hooks/usePerpsNativeChartMarks', () => ({
  usePerpsNativeChartMarks: () => [],
}));
jest.mock('../../hooks/usePerpsNativeChartMetadata', () => ({
  usePerpsNativeChartMetadata: () => ({ priceDecimalPlaces: 2 }),
}));
// The panels' liquidation map, which reads settings this test does not store.
jest.mock('../../hooks/usePerpsNativeChartLiquidationMap', () => ({
  usePerpsNativeChartLiquidationMap: () => ({
    card: {},
    chartComponents: [],
    onLiquidationMapHover: undefined,
    onPriceUpdate: undefined,
    onWhatIfLineAction: () => undefined,
    whatIfLineId: undefined,
  }),
}));
jest.mock('../PerpLiquidationMapSettings', () => ({
  usePerpLiquidationMapSettingsSections: () => undefined,
}));
jest.mock('../PerpLiquidationMapCard', () => ({
  PerpLiquidationMapCard: () => null,
}));
jest.mock('../FavoritesBar/FavoriteTokenItem', () => ({
  CtxPriceDisplay: () => null,
  TABULAR_NUMS_STYLE: {},
  getStablePriceMinWidth: () => undefined,
}));
jest.mock('../TokenSelector/PerpChartTokenSelector', () => ({
  PerpChartTokenSelector: () => null,
}));
jest.mock('./PerpFloatingChartButton', () => ({
  PerpFloatingChartButton: () => null,
}));
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getBoolean: (key: string) => mockStorage.get(key),
      set: (key: string, value: unknown) => mockStorageSet(key, value),
    },
  },
}));
jest.mock('../../hooks/usePerpsChartCompareSymbolProvider', () => ({
  usePerpsChartCompareSymbolProvider: () => mockCompareSymbolProvider,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings',
  () => ({
    useTradingViewNativeIndicatorSettings: () => [{}, () => undefined],
  }),
);
jest.mock(
  '@onekeyhq/shared/src/modules/FloatingChart/web/mirrorDocument',
  () => ({
    mirrorDocument: (source: Document, target: Window) =>
      mockMirrorDocument(source, target),
  }),
);
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../PerpChartTradeSettingsPopover', () => ({
  PerpChartTradeSettingsPopover: () => null,
}));
jest.mock('./perpsFloatingChartInstrument', () => ({
  PERPS_FLOATING_CHART_PANEL_ID: 'floating',
}));
jest.mock('./usePerpsFloatingChartTokenSync', () => ({
  usePerpsFloatingChartTokenSync: () => mockTokenSync(),
}));

/** An empty window of the page, as the floating chart module hands it over. */
function createHost(titleBarShowsTitle: boolean): IFloatingChartHost {
  const windowDocument = document.implementation.createHTMLDocument('');
  return {
    window: { document: windowDocument } as unknown as Window,
    title: 'BTC-USDC',
    titleBarShowsTitle,
  };
}

const find = (host: IFloatingChartHost, testID: string) =>
  host.window.document.body.querySelector(`[data-testid="${testID}"]`);

describe('floating chart window of the web and the desktop app', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockChartProps = undefined;
    mockRendersCharts = false;
    mockChartModeSelect = null;
    mockMode = createMockMode('native');
    mockSavedLayout = null;
    mockGridProps = undefined;
    mockCharts.clear();
  });
  afterEach(cleanup);

  it('names the token above the chart when the title bar shows the site', () => {
    const host = createHost(false);
    const { container } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    const title = find(host, 'perp-floating-chart-window-title');
    expect(title?.textContent).toBe('BTC-USDC');
    // The row the window module adds to the chart's size on the page.
    expect(Number(title?.parentElement?.getAttribute('data-height'))).toBe(
      FLOATING_CHART_TITLE_HEIGHT,
    );
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
    // In the window, in the page's styles; nothing of it on the page.
    expect(container.textContent).toBe('');
    expect(mockMirrorDocument).toHaveBeenCalledWith(document, host.window);
  });

  it('leaves the token to a title bar that shows it', () => {
    const host = createHost(true);
    render(<PerpsFloatingChartWindow coin="BTC" host={host} />);
    expect(find(host, 'perp-floating-chart-window-title')).toBeNull();
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
  });

  it.each([false, true])(
    'names a token picked in the first panel, until the page moves on (title bar shows it: %s)',
    async (titleBarShowsTitle) => {
      const host = createHost(titleBarShowsTitle);
      const getTitles = ({ window: hostWindow }: IFloatingChartHost) => [
        hostWindow.document.title,
        hostWindow.document.querySelector(
          '[data-testid="perp-floating-chart-window-title"]',
        )?.textContent,
      ];
      const both = (title: string) => [
        title,
        titleBarShowsTitle ? undefined : title,
      ];
      const { rerender } = render(
        <PerpsFloatingChartWindow coin="BTC" host={host} />,
      );
      expect(getTitles(host)).toEqual(both('BTC-USDC'));
      // The page's token needs no name looked up.
      expect(mockGetSymbolMeta).not.toHaveBeenCalled();

      await act(async () => {
        await mockChartProps?.firstPanel.selectSource({
          kind: 'hyperliquid',
          coin: 'SOL',
          environment: 'mainnet',
        });
      });
      expect(getTitles(host)).toEqual(both('SOLUSDC'));

      // The window module names the page's next token, in the same window.
      const moved = { ...host, title: 'ETH-USDC' };
      rerender(<PerpsFloatingChartWindow coin="ETH" host={moved} />);
      expect(getTitles(moved)).toEqual(both('ETH-USDC'));
    },
  );

  it('leaves the window as it found it', () => {
    const host = createHost(true);
    const { unmount } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(host.window.document.body.childElementCount).toBe(1);
    unmount();
    expect(host.window.document.body.childElementCount).toBe(0);
    expect(mockStopMirror).toHaveBeenCalledTimes(1);
  });

  it('runs the trade token sync and shows the chart of the coin it is given', () => {
    const host = createHost(true);
    const { rerender } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(mockTokenSync).toHaveBeenCalled();

    // Moved to the page's next token, it shows that token's chart.
    rerender(<PerpsFloatingChartWindow coin="ETH" host={host} />);
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of ETH',
    );
  });

  it('offers the compare symbols of the Perps page', () => {
    render(<PerpsFloatingChartWindow coin="BTC" host={createHost(true)} />);
    expect(mockChartProps?.chartProps.compareSymbolProvider).toBe(
      mockCompareSymbolProvider,
    );
  });

  it('shows the charts as the Perps page does, in its own scope', () => {
    render(<PerpsFloatingChartWindow coin="BTC" host={createHost(true)} />);
    expect(mockChartProps?.chartProps).toMatchObject({
      storageNamespace: 'perps',
      enableDrawings: true,
      enableNativeChartSettings: true,
      nativeControlsLayoutMode: 'desktop',
    });
  });

  it('keeps its drawing tools collapsed until opened there, apart from the page', () => {
    const { unmount } = render(
      <PerpsFloatingChartWindow coin="BTC" host={createHost(true)} />,
    );
    expect(mockChartProps?.chartProps.enableDrawings).toBe(true);
    expect(mockChartProps?.drawingToolsCollapse.isCollapsed).toBe(true);

    act(() => mockChartProps?.drawingToolsCollapse.onCollapsedChange(false));
    expect(mockChartProps?.drawingToolsCollapse.isCollapsed).toBe(false);
    expect(mockStorageSet).toHaveBeenCalledWith(
      'onekey_floating_chart_drawing_toolbar_collapsed',
      false,
    );

    // The next window opens them as they were left.
    unmount();
    render(<PerpsFloatingChartWindow coin="ETH" host={createHost(true)} />);
    expect(mockChartProps?.drawingToolsCollapse.isCollapsed).toBe(false);
  });

  describe("with the window's own chart view", () => {
    const solana = {
      kind: 'hyperliquid',
      coin: 'SOL',
      environment: 'mainnet',
    } as const;
    const renderWindow = (host: IFloatingChartHost) => {
      const view = render(<PerpsFloatingChartWindow coin="BTC" host={host} />);
      let shownCoin = 'BTC';
      let shownHost = host;
      const update = () =>
        view.rerender(
          <PerpsFloatingChartWindow coin={shownCoin} host={shownHost} />,
        );
      return {
        showMode: async (value: 'native' | 'tradingView' | 'depth') => {
          mockMode = createMockMode(value);
          // The split view reads what it saved before it shows.
          await act(async () => update());
        },
        // As the window module does when the page trades another token.
        movePage: (coin: string) => {
          shownCoin = coin;
          shownHost = { ...host, title: `${coin}-USDC` };
          update();
        },
      };
    };
    const getShown = (host: IFloatingChartHost) => ({
      title: find(host, 'perp-floating-chart-window-title')?.textContent,
      pageTitle: host.window.document.title,
      chart: [
        'perp-floating-chart-window-chart',
        'floating-trading-view',
        'floating-depth',
      ].flatMap((testID) => find(host, testID)?.textContent ?? []),
    });

    it('offers the switch in each of them', async () => {
      const host = createHost(true);
      const { showMode } = renderWindow(host);
      expect(mockChartProps?.chartProps.onChartSwitch).toBe(mockChartSwitch);
      expect(mockChartModeSelect).toBe(mockMode.select);

      await showMode('tradingView');
      expect(
        find(host, 'floating-trading-view')?.getAttribute('data-switch'),
      ).toBe('true');
      // The depth chart keeps the engine it leaves for the switch.
      await showMode('depth');
      expect(find(host, 'floating-depth')?.textContent).toBe('BTC over native');
    });

    it('names the token on screen and follows the page in each of them', async () => {
      const host = createHost(false);
      const { showMode, movePage } = renderWindow(host);
      const named = (title: string, chart: string) => ({
        title,
        pageTitle: title,
        chart: [chart],
      });
      await act(async () => {
        await mockChartProps?.firstPanel.selectSource(solana);
      });
      expect(getShown(host)).toEqual(named('SOLUSDC', 'chart of SOL'));

      // Both show the token the page trades, and the window says so.
      await showMode('tradingView');
      expect(getShown(host)).toEqual(named('BTC-USDC', 'BTC'));
      await showMode('depth');
      expect(getShown(host)).toEqual(named('BTC-USDC', 'BTC over native'));
      // The token picked in the split view is still there.
      await showMode('native');
      expect(getShown(host)).toEqual(named('SOLUSDC', 'chart of SOL'));

      // The page moves on while another chart shows.
      await showMode('tradingView');
      mockTokenSync.mockClear();
      movePage('ETH');
      expect(mockTokenSync).toHaveBeenCalled();
      expect(getShown(host)).toEqual(named('ETH-USDC', 'ETH'));
      await showMode('depth');
      mockTokenSync.mockClear();
      movePage('HYPE');
      expect(mockTokenSync).toHaveBeenCalled();
      expect(getShown(host)).toEqual(named('HYPE-USDC', 'HYPE over native'));
      await showMode('native');
      expect(getShown(host)).toEqual(named('HYPE-USDC', 'chart of HYPE'));
    });

    it.each(['tradingView', 'depth'] as const)(
      'keeps the split view while %s shows',
      async (mode) => {
        mockRendersCharts = true;
        const { showMode } = renderWindow(createHost(true));
        await act(async () => {});
        await act(async () => {
          await mockGridProps?.onSelectPanel(solana);
          await mockGridProps?.onLayoutChange((current) => ({
            ...current,
            preset: '2h',
            panels: { 'panel-2': { source: { ...solana, coin: 'ETH' } } },
          }));
        });
        const getCharts = () =>
          [...mockCharts].map(([testID, props]) => [
            testID,
            props.source,
            props.onChartSwitch,
          ]);
        const split = [
          ['perp-floating-chart-window-chart', solana, mockChartSwitch],
          [
            'perp-native-chart-panel-panel-2',
            { ...solana, coin: 'ETH' },
            mockChartSwitch,
          ],
        ];
        expect(getCharts()).toEqual(split);

        mockCharts.clear();
        await showMode(mode);
        expect(getCharts()).toEqual([]);
        await showMode('native');
        expect(getCharts()).toEqual(split);
      },
    );
  });

  // The window renders its real split view here: each chart's name comes from
  // its panel, as on the page.
  describe('the name on the price label among compared symbols', () => {
    const spotUniverse = (coin: string, baseName: string) => ({
      name: coin,
      index: Number(coin.slice(1)),
      tokens: [1, 0] as [number, number],
      isCanonical: false,
      assetId: 10_000 + Number(coin.slice(1)),
      baseName,
      quoteName: 'USDC',
      displayName: baseName,
      baseSzDecimals: 2,
    });
    const hyperliquid = (coin: string) => ({
      source: { kind: 'hyperliquid', coin, environment: 'mainnet' },
    });
    const setTradeInstrument = (next: IActiveTradeInstrument) =>
      act(() => {
        mockTradeInstrument = next;
        for (const listener of mockTradeInstrumentListeners) listener();
      });
    const getName = (testID: string) =>
      mockCharts.get(testID)?.compareMainSymbolLabel;
    const renderWindow = async (coin: string) => {
      render(<PerpsFloatingChartWindow coin={coin} host={createHost(true)} />);
      // The window's own split view is read first.
      await act(async () => {});
    };

    beforeEach(() => {
      mockRendersCharts = true;
      mockCharts.clear();
      mockSavedLayout = null;
      mockTradeInstrumentListeners.clear();
      mockGetSymbolMeta.mockImplementation(
        () => new Promise<unknown>(() => {}),
      );
    });

    it('is the one in the chart header of the page', async () => {
      mockTradeInstrument = {
        mode: 'perp',
        coin: 'xyz:NVDA',
        assetId: undefined,
        universe: undefined,
      };
      await renderWindow('xyz:NVDA');
      // The default single chart.
      expect([...mockCharts.keys()]).toEqual([
        'perp-floating-chart-window-chart',
      ]);
      expect(getName('perp-floating-chart-window-chart')).toBe('NVDAUSDC');
    });

    it('names every chart of the split view by its own token', async () => {
      mockTradeInstrument = {
        mode: 'perp',
        coin: 'BTC',
        assetId: undefined,
        universe: undefined,
      };
      mockSavedLayout = JSON.stringify({
        preset: '4',
        panels: {
          'panel-2': hyperliquid('ETH'),
          'panel-3': hyperliquid('xyz:NVDA'),
          'panel-4': hyperliquid('@143'),
        },
      });
      mockGetSymbolMeta.mockImplementation(async ({ coin }) => ({
        coin,
        assetId: 7,
        universe: { szDecimals: 3 },
        spotUniverse: spotUniverse(coin, 'ZEC'),
      }));
      await renderWindow('BTC');
      await act(async () => {});

      expect(getName('perp-floating-chart-window-chart')).toBe('BTCUSDC');
      expect(getName('perp-native-chart-panel-panel-2')).toBe('ETHUSDC');
      expect(getName('perp-native-chart-panel-panel-3')).toBe('NVDAUSDC');
      expect(getName('perp-native-chart-panel-panel-4')).toBe('ZEC/USDC');
    });

    // OK-68471: a reopened spot chart was named by its index, `@107`.
    it('waits for the spot pair rather than show it by its index', async () => {
      // The page trades a spot pair whose markets are still loading.
      mockTradeInstrument = {
        mode: 'spot',
        coin: '@107',
        assetId: undefined,
        universe: undefined,
      };
      mockSavedLayout = JSON.stringify({
        preset: '2h',
        panels: { 'panel-2': hyperliquid('@143') },
      });
      let loadMeta: (meta: unknown) => void = () => {};
      const panelMeta = new Promise((resolve) => {
        loadMeta = resolve;
      });
      mockGetSymbolMeta.mockImplementation(({ coin }) =>
        coin === '@143' ? panelMeta : new Promise<unknown>(() => {}),
      );
      await renderWindow('@107');
      // An empty name leaves the label without one.
      expect(getName('perp-floating-chart-window-chart')).toBe('');
      expect(getName('perp-native-chart-panel-panel-2')).toBe('');

      setTradeInstrument({
        mode: 'spot',
        coin: '@107',
        assetId: 10_107,
        universe: spotUniverse('@107', 'HYPE'),
      });
      expect(getName('perp-floating-chart-window-chart')).toBe('HYPE/USDC');

      await act(async () =>
        loadMeta({
          coin: '@143',
          assetId: 10_143,
          spotUniverse: spotUniverse('@143', 'ZEC'),
        }),
      );
      expect(getName('perp-native-chart-panel-panel-2')).toBe('ZEC/USDC');
    });
  });
});
