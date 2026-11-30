/** @jest-environment jsdom */

import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IPageHeaderProps } from '@onekeyhq/components/src/layouts/Page/PageHeader';
import type { IBackgroundApi } from '@onekeyhq/kit-bg/src/apis/IBackgroundApi';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import type { ISimpleMarketChartPrice } from '../components/Simple/SimpleMarketChart';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

const NavigationUpdates = createContext(0);
const externalId = 'external--60--test-connection';
const initialCloseScope = {};
const CloseFormScope = createContext<{
  selectedAddress?: string;
  positions?: IPerpsAssetPosition[];
}>(initialCloseScope);
const closeDialog = jest.fn();
const route = { params: { coin: 'BTC' } };
const instrument: {
  mode: string;
  coin: string;
  assetId?: number;
  universe?: { name: string };
} = { mode: 'perp', coin: 'BTC', assetId: 0, universe: { name: 'BTC' } };
const positionItem: IPerpsAssetPosition = {
  type: 'oneWay',
  position: {
    coin: 'BTC',
    szi: '0.00104',
    leverage: { type: 'cross', value: 31 },
    entryPx: '64778',
    positionValue: '67.55',
    unrealizedPnl: '0.18',
    returnOnEquity: '0.0833',
    marginUsed: '2.21',
    liquidationPx: '63620.4',
    maxLeverage: 40,
    cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
  },
};
let positions: IPerpsAssetPosition[] = [];
let portfolioRenders = 0;
let midPrice = '120';
let assetCtx = { markPrice: '120', change24h: '20', change24hPercent: 20 };
let marketContentRenders = 0;
let metricRenders = 0;
let positionOwner = 'account-a';
let accountAddress = 'account-a';
const sdkOrder = jest.fn();
const ordersClose = jest.fn();
const dispatchClose = jest.fn();
let closeContent: ReactNode;
let dismissClose: (() => void) | undefined;
const quoteListeners = new Set<() => void>();
const subscribeQuotes = (listener: () => void) => {
  quoteListeners.add(listener);
  return () => {
    quoteListeners.delete(listener);
  };
};
function updateMidPrice(price: string) {
  act(() => {
    midPrice = price;
    quoteListeners.forEach((listener) => listener());
  });
}
let renderHeaderTitle: (() => ReactNode) | undefined;
let chartRenders = 0;
const sectionRenders = { info: 0, history: 0, orderBook: 0, footer: 0 };
const scrollHandlers = new WeakMap<
  HTMLElement,
  (event: NativeSyntheticEvent<NativeScrollEvent>) => void
>();
let notifyNavigationUpdate = () => {};
let reportNavigationUpdates = false;
const setOptions = jest.fn((options: { headerTitle?: () => ReactNode }) => {
  renderHeaderTitle = options.headerTitle;
  if (reportNavigationUpdates) notifyNavigationUpdate();
});
const navigation = { setOptions, push: jest.fn(), popStack: jest.fn() };
const marketSettings = { mobileTradingMode: 'simple' };
const persistedMode = jest.fn(async () => marketSettings);
const theme = {
  bgSubdued: { val: 'white' },
  bgApp: { val: 'black' },
  text: { val: 'black' },
};
const pressHandlers = new WeakMap<HTMLElement, () => void>();
const layoutHandlers = new WeakMap<
  HTMLElement,
  (event: LayoutChangeEvent) => void
>();
const Box = ({
  children,
  testID,
  animated,
  minWidth,
  alignSelf,
  onLayout,
  onScroll,
  onPress,
  disabled,
}: PropsWithChildren<{
  testID?: string;
  animated?: boolean;
  disabled?: boolean;
  minWidth?: number;
  alignSelf?: string;
  onPress?: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}>) => {
  if (testID === 'perps-simple-market-metrics') metricRenders += 1;
  return (
    <div
      data-testid={testID}
      data-animated={animated}
      data-disabled={disabled}
      data-min-width={minWidth}
      data-align-self={alignSelf}
      ref={(element) => {
        if (element && onLayout) layoutHandlers.set(element, onLayout);
        if (element && onPress && !disabled)
          pressHandlers.set(element, onPress);
        if (element && onScroll) scrollHandlers.set(element, onScroll);
      }}
    >
      {children}
    </div>
  );
};
const Empty = () => null;
const Mirror = ({ children }: PropsWithChildren) => children;

const mocks = {
  '@nktkas/hyperliquid': {
    HttpTransport: jest.fn(),
    ExchangeClient: jest.fn(() => ({ order: sdkOrder })),
  },
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients': {
    hyperLiquidApiClients: {},
  },
  'react-native': {
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  },
  'react-native-reanimated': { useReducedMotion: () => false },
  'react-intl': {
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
  },
  '@react-navigation/native': {
    useRoute: () => route,
    useNavigation: () => {
      useContext(NavigationUpdates);
      return navigation;
    },
    useIsFocused: () => {
      useContext(NavigationUpdates);
      return true;
    },
  },
  '@onekeyfe/react-native-native-overlay': {
    useOverlayPageScope: () => ({}),
    OverlayPageHostScope: Mirror,
    OverlayPageOwnerScope: Mirror,
  },
  '../../../../../components/src/hocs': { useIsOverlayPage: () => false },
  '../../../../../components/src/hooks': { useTheme: () => theme },
  '../../../../../components/src/primitives/Button/GlassHeaderContext': {
    toNoGlassHeaderItems: () => undefined,
    wrapHeaderRenderInGlass: (callback: unknown) => callback,
  },
  '../../../../../components/src/layouts/Navigation/Header/HeaderSearchBar': {
    __esModule: true,
    default: Empty,
  },
  '@onekeyhq/components': {
    Toast: { success: jest.fn(), error: jest.fn() },
    DebugRenderTracker: Box,
    DashText: Box,
    IconButton: Empty,
    Tooltip: Empty,
    useInPageDialog: () => ({}),
    Dialog: {
      show: (params: { renderContent: ReactNode; onClose: () => void }) => {
        closeContent = params.renderContent;
        dismissClose = params.onClose;
        return {
          close: closeDialog.mockImplementation(params.onClose),
          isExist: () => true,
        };
      },
    },
    Page: Object.assign(Box, {
      Header: (props: IPageHeaderProps) => {
        const { PageHeader } = jest.requireActual<
          typeof import('../../../../../components/src/layouts/Page/PageHeader')
        >('../../../../../components/src/layouts/Page/PageHeader');
        return <PageHeader {...props} />;
      },
      Body: Box,
      Footer: (props: PropsWithChildren) => {
        sectionRenders.footer += 1;
        return <Box {...props} />;
      },
    }),
    Button: Box,
    Divider: () => <hr data-testid="market-footer-divider" />,
    Icon: Empty,
    ScrollView: Box,
    SizableText: Box,
    Skeleton: Empty,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: false }),
    useTheme: () => theme,
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true, isNativeIOS: true, isWeb: false },
  },
  '@onekeyhq/shared/src/utils/perpsUtils': {
    ...jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/perpsUtils')
    >('@onekeyhq/shared/src/utils/perpsUtils'),
    parseDexCoin: (coin: string) => ({ displayName: coin }),
    formatPerpsCompactUsd: String,
  },
  '@onekeyhq/kit/src/components/RollingNumberText': {
    RollingNumberText: Box,
  },
  '@onekeyhq/kit/src/hooks/useAppNavigation': {
    __esModule: true,
    default: () => navigation,
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': {
    useThemeVariant: () => 'light',
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useHyperliquidActions: () => ({
      current: { ordersClose: dispatchClose, resetTradingForm: jest.fn() },
    }),
    usePerpsAllMidsAtom: () => [{ mids: { BTC: '50000' } }],
    useActiveTradeInstrumentAtom: () => [instrument],
    useTradingLoadingAtom: () => [false],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms': {
    useActiveAccount: () => ({
      activeAccount: {
        ready: true,
        account: {
          id: externalId,
          address: useContext(CloseFormScope).selectedAddress ?? accountAddress,
        },
      },
    }),
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    perpsActiveAccountAtom: { get: async () => ({ accountAddress }) },
    perpsActiveAccountStatusAtom: {
      get: async () => ({ canTrade: true, details: { agentOk: true } }),
    },
    usePerpsActiveAccountAtom: () => [
      { accountId: externalId, accountAddress },
    ],
    usePerpsCustomSettingsAtom: () => [marketSettings],
    perpsCustomSettingsAtom: { ready: async () => {}, get: persistedMode },
  },
  '../hooks/useSimpleMarketFocus': {
    useSimpleMarketFocus: () => {
      marketContentRenders += 1;
      return { failed: false, isSwitching: false, retry: jest.fn() };
    },
  },
  '../hooks/usePerpsAccountScopedActivePositions': {
    usePerpsAccountScopedPositionsState: () => ({
      activePositions: useContext(CloseFormScope).positions ?? positions,
      accountAddress: positionOwner,
    }),
  },
  '../hooks/usePerpsAssetCtx': {
    usePerpsAssetCtx: () => ({
      assetCtx: useSyncExternalStore(subscribeQuotes, () => assetCtx),
      isLoading: false,
    }),
  },
  '../hooks/useTradingPrice': {
    useTradingPrice: () => ({
      midPrice: useSyncExternalStore(subscribeQuotes, () => midPrice),
      isValid: true,
    }),
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: Mirror },
  '../utils/simpleDisplay': { simplePrice: String, simpleUsd: String },
  '../components/MarketDetail/PerpMarketIntroContent': {
    PerpMarketIntroContent: () => {
      sectionRenders.info += 1;
      return null;
    },
  },
  '@onekeyhq/kit/src/hooks/usePromiseResult': {
    usePromiseResult: () => ({
      result: { assetId: 0, universe: { szDecimals: 5 } },
    }),
  },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {
      serviceHyperliquidExchange: { ordersClose },
      serviceHyperliquid: { getMarketOrderReferencePrice: async () => '50000' },
    },
  },
  '@onekeyhq/shared/src/locale/appLocale': {
    appLocale: {
      intl: { formatMessage: ({ id }: { id: string }) => id },
      onLocaleChange: () => {},
      getLocale: () => 'en',
    },
  },
  '@onekeyhq/kit/src/components/ListItem': { ListItem: Box },
  '../hooks/usePerpsMidPrice': {
    usePerpsMidPrice: () => ({ midFormattedByDecimals: '50000' }),
  },
  '../hooks/useShowPositionShare': { useShowPositionShare: () => ({}) },
  '../hooks/usePerpsAccountScopedOpenOrdersByCoin': {
    usePerpsAccountScopedOpenOrdersByCoin: () => [],
  },
  '../hooks/useCoinOrderBookTop': { useCoinOrderBookTop: () => ({}) },
  '../components/PerpKeyboardAwareDialogContent': {
    PerpKeyboardAwareDialogContent: Mirror,
  },
  '../components/PerpsSlider': { PerpsSlider: Empty },
  '../components/TradingGuardWrapper': { TradingGuardWrapper: Mirror },
  '../components/TradingPanel/inputs/TradingFormInput': {
    TradingFormInput: Empty,
  },
  '../components/TradingPanel/inputs/PriceInput': { PriceInput: Empty },
  '../components/TradingPanel/modals/AggressiveLimitPriceWarning': {
    AggressiveLimitPriceWarning: Empty,
  },
  '../components/OrderInfoPanel/AddPositionModal': {},
  '../components/OrderInfoPanel/AdjustPositionMarginModal': {},
  '../components/OrderInfoPanel/SetTpslModal': {},
  '../components/OrderInfoPanel/ReversePositionModal': {},
  '../components/OrderInfoPanel/Components/PositionFundingDetails': {
    PositionFundingDetails: Empty,
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '../components/Simple/SimpleMarketHeader': {
    SimpleMarketHeader: ({
      price,
      changeLabel,
    }: {
      price: string;
      changeLabel: string;
    }) => (
      <div data-testid="scrolling-header-price">
        {price} {changeLabel}
      </div>
    ),
  },
  '../components/Simple/SimpleMarketPortfolio': {
    SimpleMarketPortfolio: () => {
      portfolioRenders += 1;
      return null;
    },
  },
  '../components/Simple/SimpleOrderBook': {
    SimpleOrderBook: () => {
      sectionRenders.orderBook += 1;
      return null;
    },
  },
  '../components/Simple/SimpleTradeHistory': {
    SimpleTradeHistory: () => {
      sectionRenders.history += 1;
      return null;
    },
  },
  '../components/TokenSelector/PerpTokenSelectorRow': {
    FavoriteButton: Empty,
  },
  '../components/Simple/SimpleMarketChart': {
    SimpleMarketChart: ({
      onPriceChange,
    }: {
      onPriceChange: (price: ISimpleMarketChartPrice) => void;
    }) => {
      chartRenders += 1;
      return (
        <>
          {[110, 115, 120].map((price) => (
            <button
              key={price}
              type="button"
              onClick={() =>
                onPriceChange({
                  coin: 'BTC',
                  range: '1D',
                  price,
                  change: String(price - 100),
                  changePercent: price - 100,
                  isScrubbing: price !== 120,
                })
              }
            >
              {price}
            </button>
          ))}
        </>
      );
    },
  },
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { default: PerpSimpleMarket } =
  require('./PerpSimpleMarket') as typeof import('./PerpSimpleMarket');

function Navigator() {
  const [updates, setUpdates] = useState(0);
  // Model the navigator notifying its screen after Page.Header sets options.
  // Bound the failure so a regression cannot hang the test runner.
  expect(updates).toBeLessThanOrEqual(10);
  notifyNavigationUpdate = () => setUpdates((value) => value + 1);
  return (
    <NavigationUpdates.Provider value={updates}>
      <PerpSimpleMarket />
    </NavigationUpdates.Provider>
  );
}

it.each(['simple', 'pro'])(
  'uses the persisted %s mode before dismissing a restored detail screen',
  async (mobileTradingMode) => {
    marketSettings.mobileTradingMode = 'pro';
    persistedMode.mockResolvedValueOnce({ mobileTradingMode });
    navigation.popStack.mockClear();
    try {
      render(<PerpSimpleMarket />);
      expect(navigation.popStack).not.toHaveBeenCalled();
      await act(async () => {});
      expect(navigation.popStack).toHaveBeenCalledTimes(
        mobileTradingMode === 'pro' ? 1 : 0,
      );
    } finally {
      marketSettings.mobileTradingMode = 'simple';
    }
  },
);

it.each(['assetId', 'universe'] as const)(
  'disables the trade buttons while the route coin lacks its %s',
  (field) => {
    const loaded = { ...instrument };
    instrument[field] = undefined;
    try {
      const { getByTestId, rerender } = render(<PerpSimpleMarket />);
      const short = getByTestId('PerpSimpleMarket-4');
      const long = getByTestId('PerpSimpleMarket-3');
      expect(short.dataset.disabled).toBe('true');
      expect(long.dataset.disabled).toBe('true');
      Object.assign(instrument, loaded);
      rerender(<PerpSimpleMarket />);
      expect(short.dataset.disabled).toBe('false');
      expect(long.dataset.disabled).toBe('false');
    } finally {
      Object.assign(instrument, loaded);
    }
  },
);

it('keeps metric widths stable across rounded layouts and shorter values', () => {
  reportNavigationUpdates = false;
  const { getByTestId, rerender } = render(<PerpSimpleMarket />);
  const getColumn = () => {
    const column = getByTestId(
      'perps-simple-market-metrics',
    ).querySelector<HTMLElement>('[data-min-width]');
    expect(column).not.toBeNull();
    return column!;
  };
  const measure = (intrinsicWidth: number) => {
    const column = getColumn();
    const measured = [
      column,
      ...column.querySelectorAll<HTMLElement>('div'),
    ].find((element) => layoutHandlers.has(element));
    expect(measured).toBeDefined();
    if (!measured) return;
    // Model native floating-point noise and the width of stretched content.
    const constrainedWidth = Number(
      measured.dataset.minWidth ??
        (measured.dataset.alignSelf === 'flex-start'
          ? 0
          : column.dataset.minWidth),
    );
    const width = Math.max(intrinsicWidth, constrainedWidth) + 0.000_01;
    act(() => {
      layoutHandlers.get(measured)?.({
        nativeEvent: { layout: { x: 0, y: 0, height: 40, width } },
      } as LayoutChangeEvent);
    });
  };

  for (let index = 0; index < 20; index += 1) measure(60.25);
  expect(getColumn().dataset.minWidth).toBe('61');
  for (let index = 0; index < 20; index += 1) measure(48.25);
  expect(getColumn().dataset.minWidth).toBe('61');
  for (let index = 0; index < 20; index += 1) measure(68.25);
  expect(getColumn().dataset.minWidth).toBe('69');

  try {
    route.params.coin = 'ETH';
    rerender(<PerpSimpleMarket />);
    expect(getColumn().dataset.minWidth).toBe('0');
  } finally {
    route.params.coin = 'BTC';
  }
});

it.each([
  { isNative: true, isNativeIOS: true, isWeb: false },
  { isNative: true, isNativeIOS: false, isWeb: false },
  { isNative: false, isNativeIOS: false, isWeb: true },
])(
  'updates linked prices without navigation updates while scrubbing (%j)',
  (platform) => {
    Object.assign(mocks['@onekeyhq/shared/src/platformEnv'].default, platform);
    reportNavigationUpdates = false;
    setOptions.mockClear();
    const { getByRole, getByTestId } = render(<Navigator />);
    expect(renderHeaderTitle).toBeDefined();
    render(<>{renderHeaderTitle?.()}</>);
    reportNavigationUpdates = true;
    setOptions.mockClear();
    for (const price of [110, 115, 120]) {
      fireEvent.click(getByRole('button', { name: String(price) }));
      const displayed = getByTestId('perps-simple-market-price');
      expect(displayed.textContent).toBe(String(price));
      expect(getByTestId('scrolling-header-price').textContent).toBe(
        `${price} +${(price - 100).toFixed(2)}%`,
      );
      expect(displayed.getAttribute('data-animated')).toBe(
        String(price === 120),
      );
      expect(getByTestId('perps-simple-market-change').textContent).toBe(
        `(+${(price - 100).toFixed(2)}%)`,
      );
    }
    expect(setOptions).not.toHaveBeenCalled();
  },
);

it.each([
  { isNative: true, isNativeIOS: true, isWeb: false },
  { isNative: true, isNativeIOS: false, isWeb: false },
  { isNative: false, isNativeIOS: false, isWeb: true },
])(
  'keeps the position footer visible throughout scrolling and scoped to the current coin (%j)',
  (platform) => {
    Object.assign(mocks['@onekeyhq/shared/src/platformEnv'].default, platform);
    reportNavigationUpdates = false;
    const item = positionItem;
    positions = [item];
    instrument.coin = 'ETH';
    try {
      const { getByTestId, queryByTestId, rerender } = render(
        <PerpSimpleMarket />,
      );
      const close = getByTestId('perps-simple-close-position');
      const add = getByTestId('perps-simple-add-position');
      expect(close.getAttribute('data-disabled')).toBe('true');
      expect(add.getAttribute('data-disabled')).toBe('true');
      expect(getByTestId('perps-simple-market-price').textContent).toBe('--');
      instrument.coin = 'BTC';
      rerender(<PerpSimpleMarket />);
      expect(close.getAttribute('data-disabled')).toBe('false');
      expect(add.getAttribute('data-disabled')).toBe('false');
      const footer = getByTestId('perps-simple-position-footer');
      expect(footer.textContent).toContain('perp.position_title');
      expect(footer.textContent).toContain('perp.position_b');
      expect(footer.textContent).toContain('67.55');
      expect(footer.textContent).toContain('+0.18');
      expect(
        footer.querySelector('[data-testid="market-footer-divider"]'),
      ).not.toBeNull();
      const priceBlock = getByTestId('perps-simple-market-price').parentElement;
      expect(priceBlock).not.toBeNull();
      if (!priceBlock) return;
      act(() => {
        layoutHandlers.get(priceBlock)?.({
          nativeEvent: { layout: { x: 0, y: 0, width: 350, height: 64 } },
        } as LayoutChangeEvent);
      });
      const renders = portfolioRenders;
      const navigationUpdates = setOptions.mock.calls.length;
      for (const y of [0, 100, 300, 600, 1000, 600, 100, 0]) {
        act(() => {
          scrollHandlers.get(getByTestId('perps-simple-market-scroll'))?.({
            nativeEvent: { contentOffset: { x: 0, y } },
          } as NativeSyntheticEvent<NativeScrollEvent>);
        });
        expect(getByTestId('perps-simple-position-footer')).toBe(footer);
        expect(footer.textContent).toContain('67.55');
      }
      expect(portfolioRenders).toBe(renders);
      expect(setOptions).toHaveBeenCalledTimes(navigationUpdates);
      positions = [
        {
          ...item,
          position: {
            ...item.position,
            szi: '-0.00104',
            positionValue: '68.10',
            unrealizedPnl: '-0.37',
          },
        },
      ];
      rerender(<PerpSimpleMarket />);
      expect(footer.textContent).toContain('perp.position_s');
      expect(footer.textContent).toContain('68.10');
      expect(footer.textContent).toContain('-0.37');
      route.params.coin = 'ETH';
      rerender(<PerpSimpleMarket />);
      expect(queryByTestId('perps-simple-position-footer')).toBeNull();
      route.params.coin = 'BTC';
      positions = [];
      rerender(<PerpSimpleMarket />);
      expect(queryByTestId('perps-simple-position-footer')).toBeNull();
    } finally {
      instrument.coin = 'BTC';
      positions = [];
      route.params.coin = 'BTC';
    }
  },
);

it('isolates the page and unrelated sections from live quotes and chart feedback', () => {
  reportNavigationUpdates = false;
  const { getByRole, getByTestId, rerender } = render(<PerpSimpleMarket />);
  const before = { ...sectionRenders, portfolio: portfolioRenders };
  const chartRendersBefore = chartRenders;
  const pageRendersBefore = marketContentRenders;
  const metricRendersBefore = metricRenders;
  const navigationUpdatesBefore = setOptions.mock.calls.length;
  try {
    for (const price of ['121', '122', '123']) {
      updateMidPrice(price);
      expect(getByTestId('perps-simple-market-price').textContent).toBe(price);
    }
    for (const price of [110, 115, 120]) {
      fireEvent.click(getByRole('button', { name: String(price) }));
      expect(getByTestId('perps-simple-market-price').textContent).toBe(
        String(price),
      );
    }
    expect(metricRenders).toBe(metricRendersBefore);
    act(() => {
      assetCtx = { markPrice: '124', change24h: '24', change24hPercent: 24 };
      quoteListeners.forEach((listener) => listener());
    });
    expect(getByTestId('perps-simple-market-metrics').textContent).toContain(
      '124',
    );
    expect(metricRenders).toBe(metricRendersBefore + 1);
    expect(marketContentRenders).toBe(pageRendersBefore);
    expect(setOptions).toHaveBeenCalledTimes(navigationUpdatesBefore);
    expect({ ...sectionRenders, portfolio: portfolioRenders }).toEqual(before);
    // The line chart consumes timestamped market frames independently.
    expect(chartRenders).toBe(chartRendersBefore);
    route.params.coin = 'ETH';
    rerender(<PerpSimpleMarket />);
    expect(sectionRenders.info).toBeGreaterThan(before.info);
    expect(sectionRenders.history).toBeGreaterThan(before.history);
    expect(portfolioRenders).toBeGreaterThan(before.portfolio);
    expect(sectionRenders.footer).toBeGreaterThan(before.footer);
  } finally {
    midPrice = '120';
    assetCtx = { markPrice: '120', change24h: '20', change24hPercent: 20 };
    route.params.coin = 'BTC';
  }
});

it.each(['Easy', 'Pro'] as const)(
  'closes the displayed row for its owner from %s',
  async (mode) => {
    const { PositionRow } = jest.requireActual<
      typeof import('../components/OrderInfoPanel/Components/PositionsRow')
    >('../components/OrderInfoPanel/Components/PositionsRow');
    const { useHyperliquidActions } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
    const { ProviderJotaiContextHyperliquid } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
    const store = createStore();
    const { result } = renderHook(useHyperliquidActions, {
      wrapper: ({ children }: PropsWithChildren) => (
        <ProviderJotaiContextHyperliquid store={store}>
          {children}
        </ProviderJotaiContextHyperliquid>
      ),
    });
    dispatchClose.mockImplementation(result.current.current.ordersClose);
    const { default: ServiceHyperliquidExchange } =
      await import('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange');
    const previousScope = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    const exchange = new ServiceHyperliquidExchange({
      backgroundApi: {
        simpleDb: {
          perp: {
            getPerpData: async () => ({}),
            getTradingUniverse: async () => ({
              universesByDex: [[{ assetId: 0, szDecimals: 5 }]],
            }),
            getSpotMeta: async () => ({ universes: [] }),
          },
        },
        serviceHyperliquidWallet: { getOnekeyWallet: async () => ({}) },
        serviceRookieGuide: { recordTaskCompleted: jest.fn() },
      } as unknown as IBackgroundApi,
    });
    ordersClose.mockImplementation(exchange.ordersClose.bind(exchange));
    sdkOrder.mockResolvedValue({
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ resting: { oid: 1 } }] },
      },
    });
    positionOwner = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    accountAddress = positionOwner.toLowerCase();
    positions = [positionItem];
    try {
      const row =
        mode === 'Easy' ? (
          <PerpSimpleMarket />
        ) : (
          <PositionRow
            mockedPosition={{
              index: 0,
              accountAddress: positionOwner,
              activePosition: positionItem,
            }}
            cellMinWidth={900}
            columnConfigs={Array.from({ length: 10 }, (_, i) => ({
              key: String(i),
              title: String(i),
            }))}
            handleViewTpslOrders={jest.fn()}
            fundingHistory={[]}
            isFundingHistoryLoading={false}
            isFundingHistoryError={false}
          />
        );
      const pressClose = (view: ReturnType<typeof render>) => {
        const close =
          mode === 'Easy'
            ? view.getByTestId('perps-simple-close-position')
            : view.getByText('perp.position_market').parentElement!;
        act(() => pressHandlers.get(close)?.());
      };
      closeContent = undefined;
      accountAddress = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const stale = render(row);
      pressClose(stale);
      expect(closeContent).toBeUndefined();
      stale.unmount();
      accountAddress = positionOwner.toLowerCase();
      const view = render(row);
      if (mode === 'Easy') {
        act(() =>
          pressHandlers.get(view.getByTestId('perps-simple-add-position'))?.(),
        );
        expect(navigation.push).toHaveBeenCalledWith('MobilePerpSimpleOrder', {
          coin: 'BTC',
          side: 'long',
          addPositionAccountAddress: positionOwner,
        });
      }
      pressClose(view);
      const dialog = render(<>{closeContent}</>);
      const confirm = () =>
        pressHandlers.get(dialog.getByTestId('perp-processed-value-btn'))?.();
      await exchange.setup({
        userAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        userAccountId: 'wallet-a',
      });
      await act(async () => {
        await expect(confirm()).rejects.toThrow(
          'active_trading_account_changed__msg',
        );
      });
      expect(sdkOrder).not.toHaveBeenCalled();
      await exchange.setup({
        userAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        userAccountId: 'wallet-b',
      });
      await act(async () => confirm());
      expect(sdkOrder).toHaveBeenCalledTimes(1);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [
            expect.objectContaining({
              a: 0,
              b: false,
              r: true,
              s: positionItem.position.szi,
            }),
          ],
        }),
      );
      expect(ordersClose).toHaveBeenCalledWith(
        [
          {
            assetId: 0,
            isBuy: true,
            size: positionItem.position.szi,
            midPx: '50000',
          },
        ],
        expect.objectContaining({ expectedAccountAddress: positionOwner }),
      );
    } finally {
      globalThis.$onekeyIsInBackground = previousScope;
      sdkOrder.mockClear();
      dismissClose?.();
      ordersClose.mockClear();
      accountAddress = 'account-a';
      positionOwner = accountAddress;
      positions = [];
    }
  },
);

it.each([
  {
    change: 'external wallet changes address',
    scope: { selectedAddress: 'account-b' },
  },
  {
    change: 'position reaches zero',
    scope: {
      positions: [
        { ...positionItem, position: { ...positionItem.position, szi: '0' } },
      ],
    },
  },
])('dismisses the close-position dialog when the $change', ({ scope }) => {
  positions = [positionItem];
  try {
    const page = render(<PerpSimpleMarket />);
    act(() =>
      pressHandlers.get(page.getByTestId('perps-simple-close-position'))?.(),
    );
    const dialog = render(
      <CloseFormScope.Provider value={initialCloseScope}>
        {closeContent}
      </CloseFormScope.Provider>,
    );
    expect(dialog.getByTestId('perp-processed-value-btn')).toBeTruthy();
    closeDialog.mockClear();
    dialog.rerender(
      <CloseFormScope.Provider value={scope}>
        {closeContent}
      </CloseFormScope.Provider>,
    );
    expect(closeDialog).toHaveBeenCalledTimes(1);
    expect(dialog.queryByTestId('perp-processed-value-btn')).toBeNull();
  } finally {
    dismissClose?.();
    positions = [];
  }
});
