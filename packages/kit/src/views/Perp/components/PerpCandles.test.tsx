import { Children, createRef, isValidElement } from 'react';
import type { ContextType, ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { SizableText } from '@onekeyhq/components';
import type {
  ITradingViewChartMode,
  TradingViewChartModeSelectContext,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import { TradingViewDesktopHeaderActionsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext';
import {
  type ITradingViewNativeMultiChartProps,
  type ITradingViewNativeProps,
  type ITradingViewNativeSource,
  TradingViewNative,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { ITradingViewNativeLayoutsProviderProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider';
import type { ITradingViewPerpsV2Props } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/TradingViewPerpsV2';
import type { IActiveTradeInstrument } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { MobileSimpleChartFrame } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart';
import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import type { ITradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';

import { PerpTabInFrontContext } from '../PerpTabLayout/perpTabLayoutState';
import { PerpTestIDs } from '../testIDs';

import { CtxPriceDisplay } from './FavoritesBar/FavoriteTokenItem';
import { PerpFloatingChartButton } from './FloatingChart/PerpFloatingChartButton';
import {
  PerpDesktopOrderBookPanel,
  PerpMarketWorkspacePanel,
} from './MarketDetail/PerpMarketWorkspacePanel';
import { PerpCandles } from './PerpCandles';
import { PerpChartTradeSettingsPopover } from './PerpChartTradeSettingsPopover';
import { PerpNativeSplitPanel } from './PerpNativeCandles';

import type { IPerpLiquidationMapCardHandle } from './PerpLiquidationMapCard';

let mockWorkspaceSelect: ContextType<typeof TradingViewChartModeSelectContext>;
// What the page adds to the chart tools of the desktop controls row.
let mockChartTools: ReactNode;
// How the chart puts its view actions in the workspace header.
let mockChartHeaderActions: ((actions: ReactNode) => ReactNode) | null = null;
let mockAccountAddress: string | undefined;
let mockCoin = 'ETH';
let mockInstrumentMode: 'perp' | 'spot' = 'perp';
let mockSzDecimals: number | undefined = 2;
let mockHeaderInstrument: IActiveTradeInstrument | undefined;
let mockRecentTradesForeground = true;
// False in a window too small for the desktop layout.
let mockGtMd = true;
const mockChartMount = jest.fn();
const mockChartUnmount = jest.fn();
const mockRecentTrades = jest.fn<null, [{ active: boolean; visible: boolean }]>(
  () => null,
);
const mockChartUserAddress = jest.fn();
const mockSetLayoutState = jest.fn();
let mockCustomSettings: Pick<
  IPerpsCustomSettings,
  'chartMode' | 'showChartLines' | 'simpleMarketChartMode'
>;
const mockSetCustomSettings = jest.fn(
  (
    update: (current: typeof mockCustomSettings) => typeof mockCustomSettings,
  ) => {
    mockCustomSettings = update(mockCustomSettings);
  },
);
const mockNativeChart = jest.fn<null, [ITradingViewNativeProps]>(() => null);
let mockMultiChartLayout: ITradingViewNativeMultiChartLayout;
let mockMultiChartProps: ITradingViewNativeMultiChartProps | undefined;
let mockLayoutsProviderProps:
  | ITradingViewNativeLayoutsProviderProps
  | undefined;
const mockReplaceMultiChartLayout = jest.fn();
// The panel selected on this page, which the host keeps for the grid.
let mockSelectedPanelId: string | undefined;
const mockSetSelectedPanelId = jest.fn<void, [string]>();
// What the grid shows in the selected panel while the host is still switching.
let mockPendingActiveSource: ITradingViewNativeSource | undefined;
const mockReferenceLineAction = jest.fn();
const mockPriceSelect = jest.fn();
const mockLiquidationMapHook = jest.fn<void, [{ coin: string }, boolean?]>();
const mockLiquidationMapPriceUpdate = jest.fn();
const mockLiquidationMapHover = jest.fn();
const mockLiquidationMapCard = jest.fn();
const mockLiquidationMapCardProps = { groups: [], ref: { current: null } };
const mockLiquidationMapSettingsSections = [{ id: 'liquidationMap' }];
// The map's what-if line, while it shows.
let mockWhatIfLineId: string | undefined;
const mockWhatIfLineAction = jest.fn(async () => {});
const mockLiquidationMap = {
  id: 'perp-liquidation-map',
  type: 'liquidationMap' as const,
  props: { groups: [], longColor: '#ff0000', shortColor: '#00ff00' },
};
const mockMarkAllAssetCtxsRequired = jest.fn();
const mockMarkAllAssetCtxsNotRequired = jest.fn();
const mockSetTradeRouteViewState = jest.fn();
type IMockTokenSelectorProps = {
  coin: string;
  display: { label: string };
  onSelectToken: (selection: { mode: 'perp' | 'spot'; coin: string }) => void;
  testID?: string;
};
const mockTokenSelector = jest.fn<null, [IMockTokenSelectorProps]>(() => null);
const mockSelectSource = jest.fn<void, [string, ITradingViewNativeSource]>();
const mockQuote = jest.fn<
  null,
  [{ coinName: string; mode: string; assetId: number; displayMode: string }]
>(() => null);
// Panel quotes currently mounted.
let mockMountedQuotes = 0;
// The latest trade of each token on the shared trade feed.
let mockLatestTrades: Record<string, { px: string; side: 'A' | 'B' }> = {};
const mockUseLatestTrade = jest.fn<void, [string, boolean]>();
// Tokens whose trade feed a panel keeps subscribed.
let mockStreamedTrades: string[] = [];
// Stands in for where the grid has a panel's chart show its interval picker.
function MockPanelInterval(_: { panelId: string }) {
  return null;
}
const mockSwitchTradeInstrument = jest.fn<
  Promise<boolean>,
  [{ mode: 'perp' | 'spot'; coin: string }]
>(async () => true);
const mockGetSymbolMeta = jest.fn(async ({ coin }: { coin: string }) => ({
  coin,
  assetId: 7,
  universe: { szDecimals: 3 },
}));
const mockTradingViewChart = jest.fn<null, [ITradingViewPerpsV2Props]>(
  () => null,
);
const mockChartModeSelect = jest.fn<
  null,
  [{ chartMode: ITradingViewChartMode; onChartSwitch: () => void }]
>(() => null);

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart',
  () => ({
    ChartModeButton: () => null,
    MobileSimpleChartFrame: () => null,
  }),
);

jest.mock('../hooks/usePerpsChartCompareSymbolProvider', () => ({
  usePerpsChartCompareSymbolProvider: () => undefined,
}));

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('@onekeyhq/components', () => ({
  useTheme: () => ({ bgSubdued: { val: '#eee' } }),
  Stack: ({ children }: { children?: ReactNode }) => children,
  XStack: ({ children }: { children?: ReactNode }) => children,
  YStack: ({ children }: { children?: ReactNode }) => children,
  SizableText: () => null,
  Tooltip: Object.assign(
    ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    { Text: ({ children }: { children?: ReactNode }) => children },
  ),
  IconButton: () => null,
  LottieView: () => null,
  DebugRenderTracker: ({ children }: { children?: ReactNode }) => children,
  useMedia: () => ({ gtMd: mockGtMd }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: {
      switchTradeInstrument: mockSwitchTradeInstrument,
      markAllAssetCtxsRequired: mockMarkAllAssetCtxsRequired,
      markAllAssetCtxsNotRequired: mockMarkAllAssetCtxsNotRequired,
      setTradeRouteViewState: mockSetTradeRouteViewState,
    },
  }),
  useChartSelectedPanelIdAtom: () => [
    mockSelectedPanelId,
    mockSetSelectedPanelId,
  ],
  useActiveTradeInstrumentAtom: () => [
    mockHeaderInstrument ?? {
      mode: mockInstrumentMode,
      coin: mockCoin,
      assetId: mockSzDecimals === undefined ? undefined : 1,
      universe:
        mockSzDecimals === undefined
          ? undefined
          : {
              assetId: 1,
              name: mockCoin,
              szDecimals: mockSzDecimals,
              baseSzDecimals: mockSzDecimals,
              maxLeverage: 10,
            },
    },
  ],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useAppIsLockedAtom: () => [false],
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockAccountAddress }],
  usePerpsCandlesWebviewReloadHookAtom: () => [{ reloadHook: 1 }],
  usePerpsLayoutStateAtom: () => [{ chartExpanded: false }, mockSetLayoutState],
  usePerpsCustomSettingsAtom: () => [mockCustomSettings, mockSetCustomSettings],
  usePerpsTradingViewIndicatorSettingsPersistAtom: () => [
    { schemaVersion: 2, mainIndicators: [], subIndicators: [] },
  ],
  usePerpsTradingViewMultiChartPersistAtom: () => [
    mockMultiChartLayout,
    jest.fn(),
  ],
  // The chart layouts, not read from storage yet.
  usePerpsTradingViewLayoutsAtom: () => [null, jest.fn()],
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
    },
  },
}));

jest.mock('./TokenSelector/PerpChartTokenSelector', () => ({
  PerpChartTokenSelector: (props: IMockTokenSelectorProps) =>
    mockTokenSelector(props),
}));

jest.mock('./FavoritesBar/FavoriteTokenItem', () => ({
  TABULAR_NUMS_STYLE: {},
  getStablePriceMinWidth: () => undefined,
  CtxPriceDisplay: (props: Parameters<typeof mockQuote>[0]) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => {
      mockMountedQuotes += 1;
      return () => {
        mockMountedQuotes -= 1;
      };
    }, []);
    return mockQuote(props);
  },
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
  () => ({
    TradingViewChartModeSelectContext: jest
      .requireActual<typeof import('react')>('react')
      .createContext(null),
    TRADING_VIEW_CHART_CONTROLS_HEIGHT: 40,
    TradingViewChartModeSelect: (props: {
      chartMode: ITradingViewChartMode;
      onChartSwitch: () => void;
    }) => mockChartModeSelect(props),
  }),
);

// Chart layouts are covered beside the component; here the page only has to
// hand them its split view and its token.
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider',
  () => ({
    TradingViewNativeLayoutsProvider: (
      props: ITradingViewNativeLayoutsProviderProps,
    ) => {
      mockLayoutsProviderProps = props;
      return props.children;
    },
  }),
);

jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  getTradingViewNativeSourceKey: jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource')
  >(
    '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource',
  ).getTradingViewNativeSourceKey,
  TradingViewNative: (props: ITradingViewNativeProps) => {
    const { useContext } = jest.requireActual<typeof import('react')>('react');
    const { TradingViewChartModeSelectContext: SelectContext } =
      jest.requireMock<{
        TradingViewChartModeSelectContext: typeof TradingViewChartModeSelectContext;
      }>('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls');
    mockWorkspaceSelect = useContext(SelectContext);
    const { TradingViewDesktopChartToolsContext: ToolsContext } =
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext')
      >(
        '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext',
      );
    mockChartTools = useContext(ToolsContext);
    const { TradingViewDesktopHeaderActionsContext: HeaderActionsContext } =
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext')
      >(
        '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext',
      );
    mockChartHeaderActions = useContext(HeaderActionsContext);
    return mockNativeChart(props);
  },
  replaceTradingViewNativeMultiChartLayout: (...args: unknown[]) => {
    mockReplaceMultiChartLayout(...args);
  },
  // The grid itself is covered beside the component; here it only has to hand
  // every visible panel to the host.
  TradingViewNativeMultiChart: (props: ITradingViewNativeMultiChartProps) => {
    mockMultiChartProps = props;
    const { activeSource, layout, renderPanel, selectedPanelId } = props;
    const { Fragment } = jest.requireActual<typeof import('react')>('react');
    const {
      getTradingViewNativeMultiChartActivePanelId,
      getTradingViewNativeMultiChartPanelIds,
    } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout')
    >(
      '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout',
    );
    const ids = getTradingViewNativeMultiChartPanelIds(layout.preset);
    const isSymbolSynced = ids.length > 1 && layout.sync?.symbol === true;
    const activeId = getTradingViewNativeMultiChartActivePanelId(
      selectedPanelId ? { ...layout, activePanelId: selectedPanelId } : layout,
    );
    return ids.map((id, index) => {
      const isActive = id === activeId;
      const source =
        isActive || isSymbolSynced
          ? (mockPendingActiveSource ?? activeSource)
          : layout.panels[id]?.source;
      return source ? (
        <Fragment key={id}>
          {renderPanel({
            id,
            index,
            isMain: index === 0,
            isActive,
            isSplit: ids.length > 1,
            isSymbolSynced,
            source,
            layoutControl: null,
            intervalControl: <MockPanelInterval panelId={id} />,
            selectSource: (picked: ITradingViewNativeSource) =>
              mockSelectSource(id, picked),
          })}
        </Fragment>
      ) : null;
    });
  },
}));

jest.mock('../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () =>
    // Named from the trade instrument a test sets, as the hook names it.
    mockHeaderInstrument
      ? jest
          .requireActual<typeof import('../hooks/useActiveTradeDisplayUtils')>(
            '../hooks/useActiveTradeDisplayUtils',
          )
          .buildActiveTradeDisplay({
            tradeInstrument: mockHeaderInstrument,
            perpsAsset: {
              coin: 'BTC',
              assetId: 0,
              universe: undefined,
              margin: undefined,
            },
          })
      : {
          baseName: mockCoin,
          coin: mockCoin,
          displayName: mockCoin,
          mode: 'perp',
        },
}));

jest.mock('./MarketDetail/PerpFundingChart', () => ({
  PerpFundingChart: () => null,
}));

jest.mock('./PerpOrderBook', () => ({
  PerpOrderBook: () => null,
}));

jest.mock('../hooks/usePerpMarketForeground', () => ({
  usePerpMarketForeground: () => mockRecentTradesForeground,
}));

jest.mock('../hooks/usePerpLatestTrade', () => ({
  usePerpLatestTrade: (coin: string, active: boolean) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    mockUseLatestTrade(coin, active);
    useEffect(() => {
      if (!active) return;
      mockStreamedTrades.push(coin);
      return () => {
        mockStreamedTrades.splice(mockStreamedTrades.indexOf(coin), 1);
      };
    }, [active, coin]);
    return { trade: mockLatestTrades[coin] };
  },
}));

jest.mock('./PerpRecentTrades', () => ({
  useRecentTradesForeground: () => mockRecentTradesForeground,
  PerpRecentTrades: (props: { active: boolean; visible: boolean }) =>
    mockRecentTrades(props),
}));

jest.mock('./MarketDetail/PerpMarketDetailContent', () => ({
  PerpMarketDetailContent: () => null,
}));

jest.mock('../hooks/usePerpsNativeChartLines', () => ({
  usePerpsNativeChartLines: (enableTradingUi: boolean) => ({
    chartComponents: [],
    onReferenceLineAction: enableTradingUi
      ? mockReferenceLineAction
      : undefined,
  }),
}));

jest.mock('../hooks/usePerpsNativeChartMarks', () => ({
  usePerpsNativeChartMarks: () => [],
}));

jest.mock('./PerpLiquidationMapSettings', () => ({
  usePerpLiquidationMapSettingsSections: (isPerpMarket: boolean) =>
    isPerpMarket ? mockLiquidationMapSettingsSections : undefined,
}));

jest.mock('./PerpLiquidationMapCard', () => ({
  PerpLiquidationMapCard: (props: unknown) => {
    mockLiquidationMapCard(props);
    return null;
  },
}));

jest.mock('../hooks/usePerpsNativeChartLiquidationMap', () => ({
  usePerpsNativeChartLiquidationMap: (
    ...args: Parameters<typeof mockLiquidationMapHook>
  ) => {
    mockLiquidationMapHook(...args);
    return {
      card: mockLiquidationMapCardProps,
      chartComponents: [mockLiquidationMap],
      onLiquidationMapHover: mockLiquidationMapHover,
      onPriceUpdate: mockLiquidationMapPriceUpdate,
      onWhatIfLineAction: mockWhatIfLineAction,
      whatIfLineId: mockWhatIfLineId,
    };
  },
}));

jest.mock('../hooks/usePerpsChartOrderMenu', () => ({
  usePerpsChartOrderMenu: (enabled: boolean) => ({
    onPriceSelect: enabled ? mockPriceSelect : undefined,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/TradingViewPerpsV2',
  () => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    return {
      TradingViewPerpsV2: (props: ITradingViewPerpsV2Props) => {
        const { useContext } =
          jest.requireActual<typeof import('react')>('react');
        const { TradingViewChartModeSelectContext: SelectContext } =
          jest.requireMock<{
            TradingViewChartModeSelectContext: typeof TradingViewChartModeSelectContext;
          }>(
            '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
          );
        mockWorkspaceSelect = useContext(SelectContext);
        const { TradingViewDesktopChartToolsContext: ToolsContext } =
          jest.requireActual<
            typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext')
          >(
            '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext',
          );
        mockChartTools = useContext(ToolsContext);

        mockTradingViewChart(props);
        mockChartUserAddress(props.userAddress);
        useEffect(() => {
          mockChartMount();
          return () => {
            mockChartUnmount();
          };
        }, []);
        return null;
      },
    };
  },
);

function renderTradingViewCandles() {
  return render(<PerpCandles />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAccountAddress = '0xABC';
  mockCoin = 'ETH';
  mockInstrumentMode = 'perp';
  mockSzDecimals = 2;
  mockHeaderInstrument = undefined;
  mockRecentTradesForeground = true;
  mockGtMd = true;
  mockCustomSettings = {
    showChartLines: false,
    simpleMarketChartMode: 'candles',
  };
  mockMultiChartLayout = { preset: '1', panels: {} };
  mockMultiChartProps = undefined;
  mockSelectedPanelId = undefined;
  mockPendingActiveSource = undefined;
  mockLatestTrades = {};
  mockStreamedTrades = [];
  mockChartTools = undefined;
});

function getChartProps(coin: string) {
  return mockNativeChart.mock.calls
    .map(([props]) => props)
    .findLast(
      (props) =>
        props.source.kind === 'hyperliquid' && props.source.coin === coin,
    );
}

// The price text and color of each panel header, in panel order.
function getPanelPrices(view: ReturnType<typeof render>) {
  return view.UNSAFE_queryAllByType(SizableText).map((node) => {
    const { children, color } = node.props as {
      children: string;
      color: string;
    };
    return [children, color];
  });
}

it('stops live prices behind another tab', () => {
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  try {
    const chart = (isInFront: boolean) => (
      <PerpTabInFrontContext.Provider value={isInFront}>
        <PerpCandles />
      </PerpTabInFrontContext.Provider>
    );
    const view = render(chart(true));
    expect(getChartProps('ETH')?.active).toBe(true);
    view.rerender(chart(false));
    expect(getChartProps('ETH')?.active).toBe(false);
    view.rerender(chart(true));
    expect(getChartProps('ETH')?.active).toBe(true);
  } finally {
    native.restore();
  }
});

describe('chart trade settings', () => {
  it.each([
    { chartMode: 'native', showQuickOrder: true },
    // The TradingView chart keeps its own order entries.
    { chartMode: 'tradingView', showQuickOrder: false },
  ] as const)(
    'adds them to the desktop controls row of the $chartMode chart',
    ({ chartMode, showQuickOrder }) => {
      const native = jest.replaceProperty(platformEnv, 'isNative', false);
      try {
        mockCustomSettings = { chartMode, showChartLines: false };
        render(<PerpCandles />);

        const tools = mockChartTools as ReactElement<{
          showQuickOrder: boolean;
        }>;
        expect(tools.type).toBe(PerpChartTradeSettingsPopover);
        expect(tools.props.showQuickOrder).toBe(showQuickOrder);
      } finally {
        native.restore();
      }
    },
  );

  it('leaves them out of native layouts, whose charts take no orders', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      render(<PerpCandles />);

      expect(mockNativeChart).toHaveBeenCalled();
      expect(mockChartTools).toBeNull();
    } finally {
      native.restore();
    }
  });
});

describe('split view', () => {
  const ethSource: ITradingViewNativeSource = {
    kind: 'hyperliquid',
    coin: 'ETH',
    environment: 'mainnet',
  };
  const btcSource: ITradingViewNativeSource = { ...ethSource, coin: 'BTC' };

  beforeEach(() => {
    mockCustomSettings.chartMode = 'native';
    mockCoin = 'BTC';
    mockMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: ethSource } },
    };
  });

  it('shows another token beside the trading chart, read-only', async () => {
    renderTradingViewCandles();

    const trading = getChartProps('BTC');
    expect(trading?.enableDrawings).toBe(true);
    expect(trading?.onChartSwitch).toBeDefined();
    expect(trading?.onNativeChartFullscreenChange).toBeDefined();

    const panel = getChartProps('ETH');
    expect(panel?.storageNamespace).toBe('perps');
    expect(panel?.nativeControlsLayoutMode).toBe('desktop');
    // Every panel can be drawn on.
    expect(panel?.enableDrawings).toBe(true);
    // Trading stays with the trading chart.
    expect(panel?.onReferenceLineAction).toBeUndefined();
    expect(panel?.onPriceSelect).toBeUndefined();
    // Only the selected panel's controls are on screen, so every panel gets
    // the page-level ones.
    expect(panel?.onChartSwitch).toBeDefined();
    expect(panel?.onNativeChartFullscreenChange).toBeDefined();
    expect(trading?.onInteractionChange).toBeDefined();
    expect(panel?.onInteractionChange).toBeUndefined();
    expect(panel?.nativeControlsLeading).toBeUndefined();
    // Its precision comes from its own token, not the traded one.
    expect(panel?.isPricePrecisionLoading).toBe(true);
    await waitFor(() =>
      expect(getChartProps('ETH')?.priceDecimalPlaces).toBe(3),
    );
    expect(mockGetSymbolMeta).toHaveBeenCalledWith({ coin: 'ETH' });
    expect(getChartProps('BTC')?.priceDecimalPlaces).toBe(4);
  });

  it('keeps a single chart when the layout has one panel', () => {
    mockMultiChartLayout = {
      preset: '1',
      panels: { 'panel-2': { source: ethSource } },
    };
    renderTradingViewCandles();

    expect(getChartProps('BTC')).toBeDefined();
    expect(getChartProps('ETH')).toBeUndefined();
  });

  it('moves trading to a selected panel and keeps the others read-only', () => {
    mockCoin = 'ETH';
    mockMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: {
        main: { source: btcSource },
        'panel-2': { source: ethSource },
      },
    };
    renderTradingViewCandles();

    const trading = getChartProps('ETH');
    expect(trading?.onReferenceLineAction).toBe(mockReferenceLineAction);
    expect(trading?.onPriceSelect).toBe(mockPriceSelect);

    // The first panel keeps its token, read-only.
    const first = getChartProps('BTC');
    expect(first?.onReferenceLineAction).toBeUndefined();
    expect(first?.onPriceSelect).toBeUndefined();
  });

  it('keeps the precision and quote of a selected panel while the trade instrument loads its token', async () => {
    mockMultiChartLayout = {
      preset: '2h',
      panels: {
        main: { source: btcSource },
        'panel-2': { source: ethSource },
      },
    };
    const view = renderTradingViewCandles();
    await waitFor(() =>
      expect(getChartProps('ETH')?.priceDecimalPlaces).toBe(3),
    );

    // Selecting the panel switches the trade instrument at once, before the
    // instrument's own metadata has loaded.
    mockCoin = 'ETH';
    mockSzDecimals = undefined;
    mockMultiChartLayout = {
      ...mockMultiChartLayout,
      activePanelId: 'panel-2',
    };
    mockQuote.mockClear();
    view.rerender(<PerpCandles />);

    let trading = getChartProps('ETH');
    // No loading mask over the candles the panel already shows.
    expect(trading?.isPricePrecisionLoading).toBe(false);
    expect(trading?.priceDecimalPlaces).toBe(3);
    // Nor does its quote go away.
    expect(mockQuote).toHaveBeenCalledWith(
      expect.objectContaining({ coinName: 'ETH', assetId: 7 }),
    );
    // That metadata is for display only: orders wait for the trade
    // instrument's own, which comes with the switch.
    expect(trading?.onReferenceLineAction).toBeUndefined();
    expect(trading?.onPriceSelect).toBeUndefined();

    mockSzDecimals = 3;
    view.rerender(<PerpCandles />);
    trading = getChartProps('ETH');
    expect(trading?.onReferenceLineAction).toBe(mockReferenceLineAction);
    expect(trading?.onPriceSelect).toBe(mockPriceSelect);
  });

  it('keeps a selected panel read-only until the switch to its token lands', async () => {
    mockMultiChartLayout = {
      preset: '2h',
      panels: {
        main: { source: btcSource },
        'panel-2': { source: ethSource },
      },
    };
    let finish: (switched: boolean) => void = () => {};
    mockSwitchTradeInstrument.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = renderTradingViewCandles();
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = mockMultiChartProps?.onSelectPanel(ethSource);
    });

    // The trade instrument shows the token, with its precision as a spot
    // switch publishes it, while the switch is still settling.
    mockCoin = 'ETH';
    mockMultiChartLayout = {
      ...mockMultiChartLayout,
      activePanelId: 'panel-2',
    };
    view.rerender(<PerpCandles />);
    expect(getChartProps('ETH')?.onReferenceLineAction).toBeUndefined();
    expect(getChartProps('ETH')?.onPriceSelect).toBeUndefined();

    await act(async () => {
      finish(true);
      await answer;
    });
    expect(getChartProps('ETH')?.onReferenceLineAction).toBe(
      mockReferenceLineAction,
    );
    expect(getChartProps('ETH')?.onPriceSelect).toBe(mockPriceSelect);
  });

  it('selects a panel with the token picked in its header', async () => {
    renderTradingViewCandles();
    const picker = mockTokenSelector.mock.calls.findLast(
      ([props]) =>
        props.testID === `${PerpTestIDs.NativeChartPanelToken}-panel-2`,
    )?.[0];

    act(() => picker?.onSelectToken({ mode: 'perp', coin: 'SOL' }));

    // The grid decides the selection and the switch together.
    expect(mockSelectSource).toHaveBeenCalledWith('panel-2', {
      kind: 'hyperliquid',
      coin: 'SOL',
      environment: 'mainnet',
    });
    expect(mockSwitchTradeInstrument).not.toHaveBeenCalled();
  });

  it('gives each panel a token picker of its own', async () => {
    renderTradingViewCandles();

    // A pick switches the trade instrument, as from the page's picker, and
    // the press on the picker selects its panel like any press in the panel.
    // Each picker knows its panel's token, to mark it in the list.
    await waitFor(() =>
      expect(
        mockTokenSelector.mock.calls.map(([props]) => [
          props.testID,
          props.coin,
          props.display.label,
        ]),
      ).toEqual(
        expect.arrayContaining([
          [`${PerpTestIDs.NativeChartPanelToken}-main`, 'BTC', 'BTCUSDC'],
          [`${PerpTestIDs.NativeChartPanelToken}-panel-2`, 'ETH', 'ETHUSDC'],
        ]),
      ),
    );
  });

  it('names every token with its live quote while split', async () => {
    const { unmount } = renderTradingViewCandles();

    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ coinName: 'ETH', assetId: 7 }),
      ),
    );
    // Each panel's quote gives its 24h change; its price is the latest trade.
    for (const coinName of ['BTC', 'ETH']) {
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({
          coinName,
          mode: 'perp',
          displayMode: 'percent',
        }),
      );
    }
    expect(
      new Set(mockQuote.mock.calls.map(([props]) => props.displayMode)),
    ).toEqual(new Set(['percent']));
    expect([...mockStreamedTrades].toSorted()).toEqual(['BTC', 'ETH']);
    // The perp quotes stream only while a panel shows them: each mark is
    // released again.
    expect(mockMarkAllAssetCtxsRequired.mock.calls.length).toBeGreaterThan(
      mockMarkAllAssetCtxsNotRequired.mock.calls.length,
    );
    unmount();
    expect(mockMarkAllAssetCtxsNotRequired.mock.calls.length).toBe(
      mockMarkAllAssetCtxsRequired.mock.calls.length,
    );
    expect(mockStreamedTrades).toEqual([]);
  });

  // OK-67943: the panel of the traded token showed its mark price in the
  // 24h change color beside the page header's latest trade.
  it('prices every panel by its latest trade, as the page header does', async () => {
    mockLatestTrades = {
      BTC: { px: '61705.0', side: 'A' },
      ETH: { px: '1733.9', side: 'B' },
    };
    const view = renderTradingViewCandles();
    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ coinName: 'ETH', assetId: 7 }),
      ),
    );

    expect(getPanelPrices(view)).toEqual([
      [formatLocalizedNumberString('61705.0'), '$red11'],
      [formatLocalizedNumberString('1733.9'), '$green11'],
    ]);
  });

  // PR #14834 review: the price waited for the panel's metadata, which can
  // still be loading or fail for good.
  it('prices a panel by its latest trade before its metadata loads', () => {
    mockLatestTrades = { ETH: { px: '1733.9', side: 'B' } };
    const loadMeta = mockGetSymbolMeta.getMockImplementation();
    mockGetSymbolMeta.mockImplementation(() => new Promise<never>(() => {}));
    try {
      const view = renderTradingViewCandles();

      expect(getPanelPrices(view)).toEqual([
        ['--', '$text'],
        [formatLocalizedNumberString('1733.9'), '$green11'],
      ]);
      expect([...mockStreamedTrades].toSorted()).toEqual(['BTC', 'ETH']);
      // Only the 24h change needs the asset, to find its quote.
      expect(mockQuote).not.toHaveBeenCalledWith(
        expect.objectContaining({ coinName: 'ETH' }),
      );
    } finally {
      mockGetSymbolMeta.mockImplementation(loadMeta);
    }
  });

  describe('the name on the price label among compared symbols', () => {
    const getSpotUniverse = (coin: string, baseName: string) => ({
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
    const showSpotTradeInstrument = (hasMarkets: boolean) => {
      mockCoin = '@107';
      mockHeaderInstrument = {
        mode: 'spot',
        coin: mockCoin,
        assetId: hasMarkets ? 10_107 : undefined,
        universe: hasMarkets ? getSpotUniverse(mockCoin, 'HYPE') : undefined,
      };
    };
    const getPriceLabelName = (coin: string) =>
      getChartProps(coin)?.compareMainSymbolLabel;

    // OK-68471: a reopened spot chart was named by its index, `@107`, until
    // the Compare dialog had been opened once, which loaded the spot markets.
    it('is the one in the chart header, without the Compare dialog', async () => {
      showSpotTradeInstrument(true);
      mockMultiChartLayout = {
        preset: '4',
        panels: {
          'panel-2': { source: ethSource },
          'panel-3': { source: { ...ethSource, coin: 'xyz:NVDA' } },
          'panel-4': { source: { ...ethSource, coin: '@143' } },
        },
      };
      const loadMeta = mockGetSymbolMeta.getMockImplementation();
      mockGetSymbolMeta.mockImplementation(async ({ coin }) => ({
        coin,
        assetId: 7,
        universe: { szDecimals: 3 },
        spotUniverse: getSpotUniverse(coin, 'ZEC'),
      }));
      try {
        renderTradingViewCandles();

        expect(getPriceLabelName('@107')).toBe('HYPE/USDC');
        expect(getPriceLabelName('ETH')).toBe('ETHUSDC');
        expect(getPriceLabelName('xyz:NVDA')).toBe('NVDAUSDC');
        await waitFor(() => expect(getPriceLabelName('@143')).toBe('ZEC/USDC'));
        expect(mockTokenSelector).toHaveBeenCalledWith(
          expect.objectContaining({
            coin: '@143',
            display: expect.objectContaining({ label: 'ZEC/USDC' }),
          }),
        );
      } finally {
        mockGetSymbolMeta.mockImplementation(loadMeta);
      }
    });

    it('waits for the spot markets rather than show a pair by its index', async () => {
      showSpotTradeInstrument(false);
      mockMultiChartLayout = {
        preset: '2h',
        panels: { 'panel-2': { source: { ...ethSource, coin: '@143' } } },
      };
      const loadMeta = mockGetSymbolMeta.getMockImplementation();
      mockGetSymbolMeta.mockImplementation(() => new Promise<never>(() => {}));
      try {
        const view = renderTradingViewCandles();

        // An empty name leaves the label without one.
        expect(getPriceLabelName('@107')).toBe('');
        expect(getPriceLabelName('@143')).toBe('');

        showSpotTradeInstrument(true);
        view.rerender(<PerpCandles />);
        expect(getPriceLabelName('@107')).toBe('HYPE/USDC');
      } finally {
        mockGetSymbolMeta.mockImplementation(loadMeta);
      }
    });
  });

  it('streams panel trades only while the page is in the foreground', async () => {
    mockRecentTradesForeground = false;
    const view = renderTradingViewCandles();
    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ coinName: 'ETH', assetId: 7 }),
      ),
    );

    expect(mockUseLatestTrade).toHaveBeenCalledWith('BTC', false);
    expect(mockUseLatestTrade).toHaveBeenCalledWith('ETH', false);
    expect(mockUseLatestTrade).not.toHaveBeenCalledWith(
      expect.anything(),
      true,
    );
    expect(mockStreamedTrades).toEqual([]);
    // No trade yet: neither side's color.
    expect(getPanelPrices(view)).toEqual([
      ['--', '$text'],
      ['--', '$text'],
    ]);
  });

  it('puts each panel interval picker after its token quote', async () => {
    const view = renderTradingViewCandles();
    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ coinName: 'ETH', assetId: 7 }),
      ),
    );

    // In tree order: each header ends with its own panel's picker.
    const headerItems = view.UNSAFE_root.findAll(
      (node) =>
        node.type === CtxPriceDisplay || node.type === MockPanelInterval,
    ).map((node) =>
      node.type === CtxPriceDisplay
        ? `quote:${(node.props as { coinName: string }).coinName}`
        : `interval:${(node.props as { panelId: string }).panelId}`,
    );
    expect(headerItems).toEqual([
      'quote:BTC',
      'interval:main',
      'quote:ETH',
      'interval:panel-2',
    ]);
  });

  it('shows the panel interval pickers only while the chart is on screen', async () => {
    const view = render(<PerpCandles isVisible={false} />);
    // Behind another workspace view, a picker left open would stay over it.
    expect(view.UNSAFE_queryAllByType(MockPanelInterval)).toEqual([]);

    view.rerender(<PerpCandles isVisible />);
    expect(
      view
        .UNSAFE_queryAllByType(MockPanelInterval)
        .map((node) => (node.props as { panelId: string }).panelId),
    ).toEqual(['main', 'panel-2']);

    view.rerender(<PerpCandles isVisible={false} />);
    expect(view.UNSAFE_queryAllByType(MockPanelInterval)).toEqual([]);
    // The second panel's own metadata lands inside the test.
    await waitFor(() =>
      expect(getChartProps('ETH')?.priceDecimalPlaces).toBe(3),
    );
  });

  it('leaves a single chart to the page header', () => {
    mockMultiChartLayout = { preset: '1', panels: {} };
    const view = renderTradingViewCandles();

    expect(mockTokenSelector).not.toHaveBeenCalled();
    expect(mockQuote).not.toHaveBeenCalled();
    // Its interval stays in its controls row.
    expect(view.UNSAFE_queryAllByType(MockPanelInterval)).toEqual([]);
  });

  it('streams spot quotes while a chart that is not trading shows spot', () => {
    mockMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: { ...ethSource, coin: '@107' } } },
    };
    const { unmount } = renderTradingViewCandles();

    expect(mockSetTradeRouteViewState).toHaveBeenCalledWith({
      chartPanelsSpotActive: true,
    });
    unmount();
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      chartPanelsSpotActive: false,
    });
  });

  it('lets go of the panel quotes while the workspace shows another view', async () => {
    mockMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: { ...ethSource, coin: '@107' } } },
    };
    render(<PerpMarketWorkspacePanel />);
    await waitFor(() => expect(mockMountedQuotes).toBeGreaterThan(0));
    expect(mockStreamedTrades.length).toBeGreaterThan(0);
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      chartPanelsSpotActive: true,
    });
    expect(mockMarkAllAssetCtxsRequired.mock.calls.length).toBeGreaterThan(
      mockMarkAllAssetCtxsNotRequired.mock.calls.length,
    );

    // The chart stays mounted behind the funding view.
    act(() => {
      appEventBus.emit(EAppEventBusNames.PerpShowFundingHistory, undefined);
    });
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      chartPanelsSpotActive: false,
    });
    expect(mockMarkAllAssetCtxsNotRequired.mock.calls.length).toBe(
      mockMarkAllAssetCtxsRequired.mock.calls.length,
    );
    // The headers drop their quotes, which would follow the trade
    // instrument's ticks, and their trade feeds.
    expect(mockMountedQuotes).toBe(0);
    expect(mockStreamedTrades).toEqual([]);
    expect(mockChartUnmount).not.toHaveBeenCalled();
    expect(getChartProps('@107')).toBeDefined();
  });

  it('streams the panel quotes again once the chart is back on screen', () => {
    mockMultiChartLayout = {
      preset: '2h',
      panels: { 'panel-2': { source: { ...ethSource, coin: '@107' } } },
    };
    const view = render(<PerpCandles isVisible={false} />);
    expect(mockSetTradeRouteViewState).not.toHaveBeenCalled();
    expect(mockMarkAllAssetCtxsRequired).not.toHaveBeenCalled();

    view.rerender(<PerpCandles isVisible />);
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      chartPanelsSpotActive: true,
    });
    expect(mockMarkAllAssetCtxsRequired).toHaveBeenCalled();
  });

  it('leaves spot quotes to the trade instrument in the selected panel', () => {
    mockMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: {
        main: { source: ethSource },
        'panel-2': { source: { ...ethSource, coin: '@107' } },
      },
    };
    renderTradingViewCandles();

    expect(mockSetTradeRouteViewState).not.toHaveBeenCalled();
  });

  it('goes by the panel selected on this page, not the one another page saved', () => {
    // Another page, e.g. an extension tab, selected the spot chart last.
    mockMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: {
        main: { source: ethSource },
        'panel-2': { source: { ...ethSource, coin: '@107' } },
      },
    };
    mockSelectedPanelId = 'main';
    renderTradingViewCandles();

    expect(mockMultiChartProps?.selectedPanelId).toBe('main');
    expect(mockMultiChartProps?.onSelectedPanelIdChange).toBe(
      mockSetSelectedPanelId,
    );
    // The spot chart is not this page's trading chart, so its quote streams.
    expect(getChartProps('@107')).toBeDefined();
    expect(mockSetTradeRouteViewState).toHaveBeenLastCalledWith({
      chartPanelsSpotActive: true,
    });
  });

  it('keeps a selected panel read-only until the trade instrument follows', () => {
    mockMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: { main: { source: btcSource } },
    };
    // The grid already shows ETH there, the trade instrument is still BTC.
    mockPendingActiveSource = ethSource;
    renderTradingViewCandles();

    const selected = getChartProps('ETH');
    expect(selected?.onReferenceLineAction).toBeUndefined();
    expect(selected?.onPriceSelect).toBeUndefined();
    expect(getChartProps('BTC')?.onReferenceLineAction).toBeUndefined();
  });

  it('switches the trade instrument to a selected panel token', async () => {
    renderTradingViewCandles();
    const select = mockMultiChartProps?.onSelectPanel;

    await expect(select?.(ethSource)).resolves.toBe(true);
    expect(mockSwitchTradeInstrument).toHaveBeenLastCalledWith({
      mode: 'perp',
      coin: 'ETH',
      requireSpotMetadata: true,
    });
    // A spot token goes only with its metadata: a chart the page cannot
    // trade on is none to select.
    await select?.({ ...ethSource, coin: '@107' });
    expect(mockSwitchTradeInstrument).toHaveBeenLastCalledWith({
      mode: 'spot',
      coin: '@107',
      requireSpotMetadata: true,
    });
    mockSwitchTradeInstrument.mockResolvedValueOnce(false);
    await expect(select?.(ethSource)).resolves.toBe(false);
  });

  it('saves its split view and trade instrument with each chart layout', async () => {
    renderTradingViewCandles();
    const provider = mockLayoutsProviderProps;
    expect(provider?.namespace).toBe('perps');
    expect(provider?.source).toEqual(btcSource);
    expect(provider?.multiChart?.layout).toBe(mockMultiChartLayout);

    // An opened layout's split view replaces the saved one under its key, and
    // its selected panel becomes this page's.
    const next: ITradingViewNativeMultiChartLayout = {
      preset: '4',
      panels: {},
    };
    provider?.multiChart?.replaceLayout(next);
    expect(mockReplaceMultiChartLayout).toHaveBeenLastCalledWith(
      expect.objectContaining({ layout: next, layoutKey: 'perps' }),
    );
    provider?.multiChart?.onSelectedPanelIdChange?.('panel-3');
    expect(mockSetSelectedPanelId).toHaveBeenLastCalledWith('panel-3');

    // Its token becomes the trade instrument, as a selected panel's does.
    await expect(provider?.onSourceChange?.(ethSource)).resolves.toBe(true);
    expect(mockSwitchTradeInstrument).toHaveBeenLastCalledWith({
      mode: 'perp',
      coin: 'ETH',
      requireSpotMetadata: true,
    });
    mockSwitchTradeInstrument.mockResolvedValueOnce(false);
    await expect(provider?.onSourceChange?.(ethSource)).resolves.toBe(false);
  });

  it('names spot pairs in the layout list by their display name', async () => {
    renderTradingViewCandles();
    await expect(
      Promise.resolve(
        mockLayoutsProviderProps?.getSourceLabel?.({
          ...ethSource,
          coin: 'xyz:NVDA',
        }),
      ),
    ).resolves.toBe('NVDA');
    mockGetSymbolMeta.mockResolvedValueOnce({
      spotUniverse: { baseName: 'PURR', quoteName: 'USDC' },
    } as unknown as Awaited<ReturnType<typeof mockGetSymbolMeta>>);
    await expect(
      Promise.resolve(
        mockLayoutsProviderProps?.getSourceLabel?.({
          ...ethSource,
          coin: '@1',
        }),
      ),
    ).resolves.toBe('PURR/USDC');
  });

  it('shows the trade instrument in every panel while the token is synced', () => {
    mockMultiChartLayout = { ...mockMultiChartLayout, sync: { symbol: true } };
    renderTradingViewCandles();

    expect(getChartProps('ETH')).toBeUndefined();
    const panels = mockNativeChart.mock.calls
      .map(([props]) => props)
      .filter((props) => props.testID?.endsWith('panel-2'));
    const panel = panels.at(-1);
    expect(panel?.source).toEqual(btcSource);
    // Only the selected panel trades.
    expect(panel?.onReferenceLineAction).toBeUndefined();
    const selected = mockNativeChart.mock.calls
      .map(([props]) => props)
      .findLast((props) => props.testID === undefined);
    expect(selected?.onReferenceLineAction).toBe(mockReferenceLineAction);
  });

  it('leaves spot quotes to the trade instrument while the token is synced', () => {
    mockMultiChartLayout = {
      preset: '2h',
      sync: { symbol: true },
      panels: { 'panel-2': { source: { ...ethSource, coin: '@107' } } },
    };
    renderTradingViewCandles();

    expect(mockSetTradeRouteViewState).not.toHaveBeenCalled();
  });

  it('stays a single chart on native layouts', () => {
    const nativePlatform = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      renderTradingViewCandles();
      expect(getChartProps('ETH')).toBeUndefined();
    } finally {
      nativePlatform.restore();
    }
  });

  it('draws the liquidation map on every panel of the desktop layout', () => {
    renderTradingViewCandles();

    for (const coin of ['BTC', 'ETH']) {
      const chart = getChartProps(coin);
      expect(chart?.chartComponents).toContain(mockLiquidationMap);
      expect(chart?.onPriceUpdate).toBe(mockLiquidationMapPriceUpdate);
      // Its switch and settings are a section of the panel's chart settings.
      expect(chart?.nativeChartSettingsExtraSections).toBe(
        mockLiquidationMapSettingsSections,
      );
      // The chart reports the hovered range to the card beside it.
      expect(chart?.onLiquidationMapHover).toBe(mockLiquidationMapHover);
    }
    expect(mockLiquidationMapCard).toHaveBeenCalledWith(
      mockLiquidationMapCardProps,
    );
  });

  it('refreshes the liquidation map of a panel only while the chart is on screen', () => {
    const shownTo = (coin: string) =>
      mockLiquidationMapHook.mock.calls.findLast(
        ([instrument]) => instrument.coin === coin,
      )?.[1];
    const view = render(<PerpCandles isVisible={false} />);
    // Behind another workspace view.
    expect(['BTC', 'ETH'].map(shownTo)).toEqual([false, false]);

    view.rerender(<PerpCandles isVisible />);
    expect(['BTC', 'ETH'].map(shownTo)).toEqual([true, true]);
  });

  it('aligns the trigger distance with its label when the column wraps and moves back', () => {
    const { PerpLiquidationMapCard } = jest.requireActual<
      typeof import('./PerpLiquidationMapCard')
    >('./PerpLiquidationMapCard');
    const ref = createRef<IPerpLiquidationMapCardHandle>();
    const view = render(
      <PerpLiquidationMapCard
        ref={ref}
        groups={[{ groupSize: 1, sizeLabel: '0.05%', buckets: [] }]}
        longColor="red"
        shortColor="green"
      />,
    );
    const range = { priceLow: 43_514, priceHigh: 43_535 };
    act(() => {
      ref.current?.setHover({
        componentId: 'perp-liquidation-map',
        groupIndex: 0,
        ...range,
        bucket: { ...range, side: 'long', notionalUsd: 3_360_000 },
        referencePrice: 45_000,
        anchor: { x: 300, y: 200 },
        side: 'right',
      });
    });
    const column = view.UNSAFE_getByProps({
      children: ETranslations.limit_price_trigger,
    }).parent!;
    for (const [x, alignment] of [
      [130, 'flex-end'],
      [0, 'flex-start'],
      [130, 'flex-end'],
    ] as const) {
      fireEvent(column, 'layout', {
        nativeEvent: { layout: { x, height: 40 } },
      });
      expect(column.props.alignItems).toBe(alignment);
    }
  });

  it('drags the what-if line of the map, and order lines as before', async () => {
    mockWhatIfLineId = 'what-if';
    try {
      renderTradingViewCandles();
      const action = getChartProps('BTC')?.onReferenceLineAction;
      expect(action).toBeDefined();

      const whatIfMove = {
        id: 'what-if',
        originalPrice: 1,
        price: 2,
        type: 'priceChange' as const,
      };
      await action?.(whatIfMove);
      expect(mockWhatIfLineAction).toHaveBeenCalledWith(whatIfMove);
      expect(mockReferenceLineAction).not.toHaveBeenCalled();

      const orderMove = { ...whatIfMove, id: 'order' };
      await action?.(orderMove);
      expect(mockWhatIfLineAction).toHaveBeenCalledTimes(1);
    } finally {
      mockWhatIfLineId = undefined;
    }
  });

  it.each([
    { layout: 'phone app', gtMd: false, isNative: true },
    { layout: 'tablet app', gtMd: true, isNative: true },
    // Mobile web, or a small web, extension or desktop window.
    { layout: 'mobile', gtMd: false, isNative: false },
  ] as const)(
    'leaves the liquidation map out of every other layout ($layout)',
    ({ gtMd, isNative }) => {
      const nativePlatform = jest.replaceProperty(
        platformEnv,
        'isNative',
        isNative,
      );
      mockGtMd = gtMd;
      try {
        renderTradingViewCandles();
        const chart = getChartProps('BTC');
        expect(chart).toBeDefined();
        expect(chart?.chartComponents).not.toContain(mockLiquidationMap);
        expect(chart?.onPriceUpdate).toBeUndefined();
        expect(chart?.nativeChartSettingsExtraSections).toBeUndefined();
        expect(chart?.onLiquidationMapHover).toBeUndefined();
        expect(mockLiquidationMapCard).not.toHaveBeenCalled();
      } finally {
        nativePlatform.restore();
      }
    },
  );

  describe('a panel of the floating window', () => {
    function renderPanel(isInFloatingWindow: boolean) {
      return render(
        <PerpNativeSplitPanel
          activeDisplay={{ label: 'BTC' }}
          enableTradingUi={false}
          hostProps={{ storageNamespace: 'perps' }}
          isInFloatingWindow={isInFloatingWindow}
          isVisible
          panel={{
            id: 'panel-2',
            index: 1,
            isMain: false,
            isActive: false,
            isSplit: true,
            isSymbolSynced: false,
            source: ethSource,
            layoutControl: null,
            intervalControl: null,
            selectSource: jest.fn(),
          }}
        />,
      );
    }

    function offersFloatingWindow() {
      const trailing = mockNativeChart.mock.lastCall?.[0]
        .nativeControlsTrailing as ReactElement<{ children?: ReactNode }>;
      return Children.toArray(trailing.props.children).some(
        (child) =>
          isValidElement(child) && child.type === PerpFloatingChartButton,
      );
    }

    // The window stays open over another page, or while the page is in the
    // background, and its quotes must keep going there.
    it('streams its quote while it is visible, wherever the page is', () => {
      mockRecentTradesForeground = false;
      renderPanel(true);

      expect(mockUseLatestTrade).toHaveBeenLastCalledWith('ETH', true);
      expect(mockStreamedTrades).toEqual(['ETH']);
      expect(offersFloatingWindow()).toBe(false);
    });

    it('follows the page and offers the floating window on the page', () => {
      mockRecentTradesForeground = false;
      renderPanel(false);

      expect(mockUseLatestTrade).toHaveBeenLastCalledWith('ETH', false);
      expect(mockStreamedTrades).toEqual([]);
      expect(offersFloatingWindow()).toBe(true);
    });
  });
});

it('covers unknown precision until metadata arrives without remounting the chart', () => {
  mockCustomSettings.chartMode = 'native';
  mockSzDecimals = undefined;
  const view = renderTradingViewCandles();

  expect(mockNativeChart.mock.lastCall?.[0].priceDecimalPlaces).toBeUndefined();
  expect(mockNativeChart.mock.lastCall?.[0].isPricePrecisionLoading).toBe(true);
  const chart = view.UNSAFE_getByType(TradingViewNative);

  mockSzDecimals = 2;
  view.rerender(<PerpCandles />);
  expect(mockNativeChart.mock.lastCall?.[0].priceDecimalPlaces).toBe(4);
  expect(mockNativeChart.mock.lastCall?.[0].isPricePrecisionLoading).toBe(
    false,
  );
  expect(view.UNSAFE_getByType(TradingViewNative)).toBe(chart);
});

it.each([
  ['perp', 6],
  ['spot', 8],
] as const)(
  'bounds missing %s metadata and accepts late precision without remounting',
  (mode, fallbackDecimals) => {
    jest.useFakeTimers();
    mockInstrumentMode = mode;
    mockCustomSettings.chartMode = 'native';
    mockSzDecimals = undefined;
    const view = renderTradingViewCandles();
    try {
      act(() => jest.advanceTimersByTime(4000));
      mockCoin = mode === 'spot' ? '@143' : 'ZEC';
      view.rerender(<PerpCandles />);
      const chart = view.UNSAFE_getByType(TradingViewNative);
      act(() => jest.advanceTimersByTime(1000));
      expect(mockNativeChart.mock.lastCall?.[0].isPricePrecisionLoading).toBe(
        true,
      );
      act(() => jest.advanceTimersByTime(4000));
      expect(mockNativeChart.mock.lastCall?.[0].isPricePrecisionLoading).toBe(
        false,
      );
      expect(mockNativeChart.mock.lastCall?.[0].priceDecimalPlaces).toBe(
        fallbackDecimals,
      );
      mockSzDecimals = 2;
      view.rerender(<PerpCandles />);
      expect(mockNativeChart.mock.lastCall?.[0].priceDecimalPlaces).toBe(
        fallbackDecimals - 2,
      );
      expect(view.UNSAFE_getByType(TradingViewNative)).toBe(chart);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  },
);

it.each([
  ['perp', 'ZEC', 'USDC', 'ZEC', 'ZEC'],
  ['perp', 'xyz:ZEC', 'USDC', 'ZEC', 'xyzZEC'],
  ['spot', 'ZEC', 'USDC', 'ZEC/USDC', 'ZEC'],
  ['spot', 'LINK', 'USDT0', 'LINK/USDT0', 'LINK'],
] as const)(
  'shows the mobile %s fullscreen label for %s/%s with its token icon',
  (mode, baseName, quoteName, name, imageName) => {
    const nativePlatform = jest.replaceProperty(platformEnv, 'isNative', true);
    mockCustomSettings.chartMode = 'native';
    mockCoin = mode === 'spot' ? '@143' : baseName;
    mockHeaderInstrument =
      mode === 'spot'
        ? {
            mode,
            coin: mockCoin,
            assetId: 10_143,
            universe: {
              name: mockCoin,
              index: 143,
              tokens: [1, 0],
              isCanonical: true,
              assetId: 10_143,
              baseName,
              quoteName,
              displayName: baseName,
              baseSzDecimals: 2,
            },
          }
        : { mode, coin: mockCoin, assetId: 1, universe: undefined };
    try {
      renderTradingViewCandles();
      const image = `https://uni.onekey-asset.com/static/hyperliquid/${imageName}.png`;
      expect(
        mockNativeChart.mock.lastCall?.[0].nativeChartFullscreenHeader,
      ).toMatchObject({
        props: {
          name,
          ...(mode === 'spot'
            ? { tokenImageUri: image }
            : { tokenImageUris: [image] }),
        },
      });
    } finally {
      nativePlatform.restore();
    }
  },
);

it.each([
  { layout: 'desktop', gtMd: true, isNative: false, enableDrawings: true },
  // A small web, extension or desktop window.
  { layout: 'mobile', gtMd: false, isNative: false, enableDrawings: false },
  { layout: 'app', gtMd: false, isNative: true, enableDrawings: false },
  { layout: 'tablet app', gtMd: true, isNative: true, enableDrawings: false },
] as const)(
  'offers drawing tools only in the desktop layout ($layout)',
  ({ gtMd, isNative, enableDrawings }) => {
    const nativePlatform = jest.replaceProperty(
      platformEnv,
      'isNative',
      isNative,
    );
    mockGtMd = gtMd;
    mockCustomSettings.chartMode = 'native';

    try {
      renderTradingViewCandles();

      const chart = mockNativeChart.mock.lastCall?.[0];
      expect(chart?.nativeControlsLayoutMode).toBe(
        gtMd && !isNative ? 'desktop' : 'mobile',
      );
      expect(Boolean(chart?.enableDrawings)).toBe(enableDrawings);
    } finally {
      nativePlatform.restore();
    }
  },
);

it.each([false, true])(
  'coordinates the native chart with page scrolling only on iOS (%s)',
  (isNativeIOS) => {
    const nativeIOSPlatform = jest.replaceProperty(
      platformEnv,
      'isNativeIOS',
      isNativeIOS,
    );
    mockCustomSettings.chartMode = 'native';

    try {
      renderTradingViewCandles();

      expect(mockNativeChart.mock.lastCall?.[0].prioritizePageScroll).toBe(
        isNativeIOS,
      );
    } finally {
      nativeIOSPlatform.restore();
    }
  },
);

it.each(['app', 'narrow web'])(
  'keeps the Pro toolbar and candles when Easy uses the line chart (%s)',
  (platform) => {
    const native = jest.replaceProperty(
      platformEnv,
      'isNative',
      platform === 'app',
    );
    const web = jest.replaceProperty(
      platformEnv,
      'isWeb',
      platform === 'narrow web',
    );
    mockGtMd = false;
    try {
      mockCustomSettings.simpleMarketChartMode = 'line';
      const view = renderTradingViewCandles();
      const props = mockNativeChart.mock.lastCall?.[0];
      expect(props).toMatchObject({
        compactPriceLabels: true,
        holdToInspect: true,
        defaultBackgroundColor: undefined,
        maxSelectableSubIndicatorCount: 4,
        mobileControlsAppearance: { denseIndicators: true },
        prioritizePageScroll: true,
        showNativeIndicatorQuickBar: true,
      });
      expect(props?.mobileControlsAppearance?.renderIntervals).toBeUndefined();
      expect(props?.mobileControlsAppearance?.settingsButton).toBeUndefined();
      expect(props?.mobileControlsPaddingHorizontal).toBeUndefined();
      expect(props?.nativeChartSettingsInToolbar).toBe(platform === 'app');
      if (platform === 'app') {
        expect(props?.mobileToolbarExtra).toMatchObject({
          type: PerpFloatingChartButton,
        });
      } else {
        expect(props?.mobileToolbarExtra).toBeUndefined();
      }
      expect(view.UNSAFE_queryAllByType(MobileSimpleChartFrame)).toHaveLength(
        0,
      );
      act(() =>
        mockNativeChart.mock.lastCall?.[0].onNativeChartFullscreenChange?.(
          true,
        ),
      );
      expect(
        mockNativeChart.mock.lastCall?.[0].compactPriceLabels,
      ).toBeUndefined();
      act(() =>
        mockNativeChart.mock.lastCall?.[0].onNativeChartFullscreenChange?.(
          false,
        ),
      );
      expect(mockNativeChart.mock.lastCall?.[0].compactPriceLabels).toBe(true);
    } finally {
      web.restore();
      native.restore();
    }
  },
);

it('offers the floating chart in the mobile TradingView toolbar', () => {
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  mockCustomSettings.chartMode = 'tradingView';
  try {
    const view = renderTradingViewCandles();
    expect(
      mockTradingViewChart.mock.lastCall?.[0].mobileToolbarExtra,
    ).toMatchObject({
      type: PerpFloatingChartButton,
    });
    native.replaceValue(false);
    view.rerender(<PerpCandles />);
    expect(
      mockTradingViewChart.mock.lastCall?.[0].mobileToolbarExtra,
    ).toBeUndefined();
  } finally {
    native.restore();
  }
});

it('offers the floating chart at the end of the desktop toolbar in both chart modes', () => {
  const native = jest.replaceProperty(platformEnv, 'isNative', false);
  try {
    mockCustomSettings.chartMode = 'tradingView';
    const view = renderTradingViewCandles();
    expect(
      mockTradingViewChart.mock.lastCall?.[0].nativeControlsTrailing,
    ).toMatchObject({ type: PerpFloatingChartButton });

    mockCustomSettings.chartMode = 'native';
    view.rerender(<PerpCandles />);
    const trailing = mockNativeChart.mock.lastCall?.[0]
      .nativeControlsTrailing as ReactElement<{ children?: ReactNode }>;
    expect(
      Children.toArray(trailing.props.children).some(
        (child) =>
          isValidElement(child) && child.type === PerpFloatingChartButton,
      ),
    ).toBe(true);
  } finally {
    native.restore();
  }
});

describe('PerpCandles account switch', () => {
  it('leaves the rebuild decision to the chart instead of remounting it', () => {
    mockCustomSettings.chartMode = 'tradingView';
    const { rerender } = renderTradingViewCandles();
    mockAccountAddress = '0xDEF';
    rerender(<PerpCandles />);
    mockAccountAddress = undefined;
    rerender(<PerpCandles />);

    expect(mockChartMount).toHaveBeenCalledTimes(1);
    expect(mockChartUnmount).not.toHaveBeenCalled();
    expect(mockChartUserAddress).toHaveBeenLastCalledWith(undefined);
    expect(mockChartUserAddress).toHaveBeenCalledWith('0xDEF');
  });
});

it.each(['web', 'desktop'] as const)(
  'keeps the %s trade feed warm for 30 seconds and drops it on a hidden market change',
  (platform) => {
    jest.useFakeTimers();
    const web = jest.replaceProperty(platformEnv, 'isWeb', platform === 'web');
    const desktop = jest.replaceProperty(
      platformEnv,
      'isDesktop',
      platform === 'desktop',
    );
    const view = render(
      <PerpDesktopOrderBookPanel initialOrderBookHeight={400} />,
    );
    const select = (label: ETranslations) => {
      act(view.UNSAFE_getByProps({ label }).props.onPress as () => void);
    };
    try {
      expect(mockRecentTrades).not.toHaveBeenCalled();
      select(ETranslations.perps_trades__title);
      expect(mockRecentTrades.mock.lastCall?.[0]).toEqual({
        active: true,
        visible: true,
      });
      select(ETranslations.perps_order_book);
      act(() => {
        jest.advanceTimersByTime(29_999);
      });
      expect(mockRecentTrades.mock.lastCall?.[0]).toEqual({
        active: true,
        visible: false,
      });
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(mockRecentTrades.mock.lastCall?.[0]).toEqual({
        active: false,
        visible: false,
      });
      select(ETranslations.perps_trades__title);
      select(ETranslations.perps_order_book);
      mockRecentTradesForeground = false;
      view.rerender(<PerpDesktopOrderBookPanel initialOrderBookHeight={400} />);
      mockRecentTradesForeground = true;
      view.rerender(<PerpDesktopOrderBookPanel initialOrderBookHeight={400} />);
      expect(mockRecentTrades.mock.lastCall?.[0]).toEqual({
        active: false,
        visible: false,
      });
      select(ETranslations.perps_trades__title);
      select(ETranslations.perps_order_book);
      mockRecentTrades.mockClear();
      mockCoin = 'BTC';
      view.rerender(<PerpDesktopOrderBookPanel initialOrderBookHeight={400} />);
      expect(mockRecentTrades).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      web.restore();
      desktop.restore();
      jest.useRealTimers();
    }
  },
);

it.each(['web', 'desktop'] as const)(
  'opens recent trades from the narrow %s workspace',
  (platform) => {
    const web = jest.replaceProperty(platformEnv, 'isWeb', platform === 'web');
    const desktop = jest.replaceProperty(
      platformEnv,
      'isDesktop',
      platform === 'desktop',
    );
    const native = jest.replaceProperty(platformEnv, 'isNative', false);
    const view = render(<PerpMarketWorkspacePanel />);
    try {
      expect(mockRecentTrades).not.toHaveBeenCalled();
      act(
        view.UNSAFE_getByProps({ label: ETranslations.perps_trades__title })
          .props.onPress as () => void,
      );
      expect(mockRecentTrades.mock.lastCall?.[0]).toEqual({
        active: true,
        visible: true,
      });
    } finally {
      view.unmount();
      native.restore();
      desktop.restore();
      web.restore();
    }
  },
);

it.each(['native', 'tradingView'] as const)(
  'opens depth in the chart area and preserves the %s chart on return',
  (chartMode) => {
    const desktop = jest.replaceProperty(platformEnv, 'isDesktop', true);
    const native = jest.replaceProperty(platformEnv, 'isNative', false);
    mockCustomSettings.chartMode = chartMode;
    const view = render(<PerpCandles />);
    const depthChart = () => view.UNSAFE_getByProps({ depthChart: true });
    try {
      const depthEntry = depthChart();
      expect(depthEntry.props.depthChartVisible).toBe(false);
      act(() => mockWorkspaceSelect?.onChange('depth'));
      expect(depthChart()).toBe(depthEntry);
      expect(depthEntry.props.depthChartVisible).toBe(true);
      expect(mockSetCustomSettings).not.toHaveBeenCalled();
      act(() => mockWorkspaceSelect?.onChange(chartMode));
      expect(depthEntry.props.depthChartVisible).toBe(false);
      expect(mockSetCustomSettings).not.toHaveBeenCalled();
      expect(mockChartUnmount).not.toHaveBeenCalled();
      view.rerender(<PerpCandles isVisible={false} />);
      expect(depthEntry.props.depthChartVisible).toBe(false);
    } finally {
      view.unmount();
      native.restore();
      desktop.restore();
    }
  },
);

// Stands in for the workspace header that shows the chart's view actions.
function MockHeader({ children }: { children?: ReactNode }) {
  return children;
}
const renderInHeader = (actions: ReactNode) => (
  <MockHeader>{actions}</MockHeader>
);

it('puts only the depth chart expand toggle in the workspace header while depth shows', () => {
  const desktop = jest.replaceProperty(platformEnv, 'isDesktop', true);
  const native = jest.replaceProperty(platformEnv, 'isNative', false);
  mockCustomSettings.chartMode = 'native';
  const view = render(
    <TradingViewDesktopHeaderActionsContext.Provider value={renderInHeader}>
      <PerpCandles />
    </TradingViewDesktopHeaderActionsContext.Provider>,
  );
  const depthToggles = () =>
    view.UNSAFE_queryAllByProps({ testID: 'perp-depth-fullscreen-toggle' });
  try {
    // The candles put their own actions in the header.
    expect(mockChartHeaderActions).toBe(renderInHeader);
    expect(depthToggles()).toHaveLength(0);

    act(() => mockWorkspaceSelect?.onChange('depth'));
    expect(mockSetTradeRouteViewState).toHaveBeenCalledWith({
      desktopDepthChartActive: true,
    });
    // The hidden candles keep theirs out of it, and depth puts its toggle in.
    expect(mockChartHeaderActions).not.toBe(renderInHeader);
    expect(mockChartHeaderActions?.('candle actions')).toBeNull();
    const [toggle] = depthToggles();
    expect(toggle).toBeDefined();
    expect(
      view.UNSAFE_getByType(MockHeader).findAllByProps({
        testID: 'perp-depth-fullscreen-toggle',
      }),
    ).toHaveLength(1);
    act(() => (toggle.props.onPress as () => void)());
    const update = mockSetLayoutState.mock.lastCall?.[0] as (prev: {
      chartExpanded?: boolean;
    }) => { chartExpanded?: boolean };
    expect(update({ chartExpanded: false })).toEqual({ chartExpanded: true });

    act(() => mockWorkspaceSelect?.onChange('native'));
    expect(mockSetTradeRouteViewState).toHaveBeenCalledWith({
      desktopDepthChartActive: false,
    });
    expect(mockChartHeaderActions).toBe(renderInHeader);
    expect(depthToggles()).toHaveLength(0);
  } finally {
    view.unmount();
    native.restore();
    desktop.restore();
  }
});

it('keeps the depth chart expand toggle in its row without a workspace header', () => {
  const desktop = jest.replaceProperty(platformEnv, 'isDesktop', true);
  const native = jest.replaceProperty(platformEnv, 'isNative', false);
  mockCustomSettings.chartMode = 'native';
  const view = render(<PerpCandles />);
  try {
    expect(mockChartHeaderActions).toBeNull();
    act(() => mockWorkspaceSelect?.onChange('depth'));
    expect(mockChartHeaderActions).toBeNull();
    expect(
      view.UNSAFE_queryAllByProps({ testID: 'perp-depth-fullscreen-toggle' }),
    ).toHaveLength(1);
  } finally {
    view.unmount();
    native.restore();
    desktop.restore();
  }
});

it('keeps the original extension order book without recent trades or depth tabs', () => {
  const web = jest.replaceProperty(platformEnv, 'isWeb', false);
  const desktop = jest.replaceProperty(platformEnv, 'isDesktop', false);
  const native = jest.replaceProperty(platformEnv, 'isNative', false);
  const extension = jest.replaceProperty(platformEnv, 'isExtension', true);
  const view = render(
    <>
      <PerpDesktopOrderBookPanel initialOrderBookHeight={400} />
      <PerpMarketWorkspacePanel />
    </>,
  );
  try {
    expect(
      view.UNSAFE_queryAllByProps({
        label: ETranslations.perps_trades__title,
      }),
    ).toHaveLength(0);
    expect(
      view.UNSAFE_queryAllByProps({
        label: ETranslations.perp_depth_chart__title,
      }),
    ).toHaveLength(0);
    expect(
      view.UNSAFE_queryAllByProps({ label: ETranslations.perps_order_book }),
    ).toHaveLength(1);
    expect(mockRecentTrades).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    extension.restore();
    native.restore();
    desktop.restore();
    web.restore();
  }
});

describe.each([
  ['standalone chart', PerpCandles],
  ['mobile chart', PerpCandles],
  ['desktop workspace', PerpMarketWorkspacePanel],
] as const)('%s chart mode preference', (_name, Chart) => {
  beforeEach(() => {
    jest.replaceProperty(platformEnv, 'isNative', _name === 'mobile chart');
  });

  afterEach(() => jest.restoreAllMocks());

  it('defaults to native and switches to TradingView when no preference exists', () => {
    const view = render(<Chart />);

    expect(mockNativeChart).toHaveBeenCalled();
    expect(mockChartMount).not.toHaveBeenCalled();
    act(() => mockNativeChart.mock.lastCall?.[0].onChartSwitch?.());
    view.rerender(<Chart />);

    expect(mockChartMount).toHaveBeenCalledTimes(1);
    expect(mockCustomSettings).toEqual({
      chartMode: 'tradingView',
      showChartLines: false,
      simpleMarketChartMode: 'candles',
    });
  });

  it('restores a saved native chart preference', () => {
    mockCustomSettings.chartMode = 'native';
    render(<Chart />);

    expect(mockNativeChart).toHaveBeenCalled();
    expect(mockChartMount).not.toHaveBeenCalled();
    expect(mockSetCustomSettings).not.toHaveBeenCalled();
  });

  it('remembers both choices across remounts and preserves other settings', () => {
    mockCustomSettings.chartMode = 'tradingView';
    const first = render(<Chart />);
    expect(mockChartMount).toHaveBeenCalledTimes(1);
    expect(mockChartModeSelect).not.toHaveBeenCalled();
    expect(
      mockTradingViewChart.mock.lastCall?.[0].enableNativeChartControls,
    ).toBe(true);

    act(() => mockTradingViewChart.mock.lastCall?.[0].onChartSwitch?.());
    first.rerender(<Chart />);
    expect(mockNativeChart).toHaveBeenCalled();
    expect(mockCustomSettings).toEqual({
      chartMode: 'native',
      showChartLines: false,
      simpleMarketChartMode: 'candles',
    });
    first.unmount();

    const second = render(<Chart />);
    expect(mockChartMount).toHaveBeenCalledTimes(1);
    act(() => {
      mockNativeChart.mock.lastCall?.[0].onChartSwitch?.();
    });
    second.unmount();

    render(<Chart />);
    expect(mockChartMount).toHaveBeenCalledTimes(2);
    expect(mockChartModeSelect).not.toHaveBeenCalled();
    expect(mockCustomSettings).toEqual({
      chartMode: 'tradingView',
      showChartLines: false,
      simpleMarketChartMode: 'candles',
    });
  });
});
