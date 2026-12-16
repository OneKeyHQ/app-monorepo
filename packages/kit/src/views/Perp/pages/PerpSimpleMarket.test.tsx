/** @jest-environment jsdom */
/* oxlint-disable react/jsx-no-constructed-context-values */

import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, createStore } from 'jotai';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import {
  type ITokenSelectorFavoriteAction,
  updateTokenSelectorFavoriteCoins,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import {
  createPerpsTestExchange,
  perpsTestSdk,
  perpsTestSdkModule,
} from '../__fixtures__/perpsTestExchange';

import type { SimpleMarketChart } from '../components/Simple/SimpleMarketChart';

const externalId = 'external--60--test-connection';
const route: {
  name: EModalPerpRoutes;
  params: IModalPerpParamList[EModalPerpRoutes.MobilePerpSimpleMarket];
} = { name: EModalPerpRoutes.MobilePerpSimpleMarket, params: { coin: 'BTC' } };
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
let hasMarketOrders = false;
let focused = true;
const liveQuote = { midPrice: '120', isValid: true };
const assetCtx = { markPrice: '120', change24h: '20', change24hPercent: 20 };
let positionOwner: string | undefined = 'account-a';
let accountAddress = 'account-a';
const sdkOrder = perpsTestSdk.order;
const ordersClose = jest.fn();
const getMarketOrderReferencePrice = jest.fn().mockResolvedValue('50000');
const getOrderSigner = jest.fn();
const cancelOrder = jest.fn();
const getSymbolsMetaMap = jest.fn();
const ensureTradingEnabled = jest.fn();
let persistedFavorites: string[] = [];
const updateTokenSelectorFavorite = jest.fn(
  ({
    coin,
    action,
  }: {
    coin: string;
    action: ITokenSelectorFavoriteAction;
  }) => {
    persistedFavorites = updateTokenSelectorFavoriteCoins({
      favorites: persistedFavorites,
      coin,
      action,
    }).favorites;
  },
);
const dispatchClose = jest.fn();
let closeContent: ReactNode;
let dismissClose: (() => void) | undefined;
let modalPage = true;
const navigation = {
  setOptions: jest.fn(),
  push: jest.fn(),
  popStack: jest.fn(),
  popToTop: jest.fn(),
};
const marketSettings = { mobileTradingMode: 'simple' };
const pageDialog = { show: jest.fn() };
const persistedMode = jest.fn(async () => marketSettings);
const theme = {
  bgSubdued: { val: 'white' },
  bgApp: { val: 'black' },
  text: { val: 'black' },
};
const pressHandlers = new WeakMap<HTMLElement, () => void>();
const Box = ({
  children,
  testID,
  onPress,
  disabled,
}: PropsWithChildren<{
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
}>) =>
  onPress ? (
    <button
      type="button"
      disabled={disabled}
      data-testid={testID}
      onClick={onPress}
      ref={(element) => {
        if (element && !disabled) pressHandlers.set(element, onPress);
      }}
    >
      {children}
    </button>
  ) : (
    <div data-testid={testID}>{children}</div>
  );
const Empty = () => null;
const Mirror = ({ children }: PropsWithChildren) => children;

const renderChart = jest.fn(
  ({ coin, assetId }: ComponentProps<typeof SimpleMarketChart>) => (
    <div data-testid="market-chart" data-coin={coin} data-asset={assetId} />
  ),
);

let pressBackKey: (() => void) | undefined;
const mocks = {
  '@nktkas/hyperliquid': perpsTestSdkModule,
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients': {
    hyperLiquidApiClients: {},
  },
  'react-native': {},
  'react-native-reanimated': { useReducedMotion: () => false },
  'react-intl': {
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
  },
  '@react-navigation/elements': { useHeaderHeight: () => 0 },
  '@react-navigation/native': {
    useRoute: () => route,
    useNavigation: () => navigation,
    useIsFocused: () => focused,
  },
  '@onekeyfe/react-native-native-overlay': {
    useOverlayPageScope: () => ({}),
    OverlayPageHostScope: Mirror,
    OverlayPageOwnerScope: Mirror,
  },
  '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageBackHandler': {
    useInPageBackHandler: (goBack?: () => void) => {
      pressBackKey = goBack;
    },
  },
  '@onekeyhq/components': {
    useTabSceneWindow: () => ({ width: 390, height: 844 }),
    useIsModalPage: () => modalPage,
    useSafeAreaInsets: () => ({ bottom: 20 }),
    useScrollContentTabBarOffset: () => 70,
    NavCloseButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" aria-label="close" onClick={onPress} />
    ),
    NavBackButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" aria-label="back" onClick={onPress} />
    ),
    Toast: { success: jest.fn(), error: jest.fn() },
    DebugRenderTracker: Box,
    DashText: Box,
    IconButton: ({
      icon,
      ...props
    }: ComponentProps<typeof Box> & { icon: string }) => (
      <Box {...props}>{icon}</Box>
    ),
    Tooltip: Empty,
    useInPageDialog: () => pageDialog,
    Dialog: {
      show: (params: { renderContent: ReactNode; onClose: () => void }) => {
        closeContent = params.renderContent;
        dismissClose = params.onClose;
        return {
          close: params.onClose,
          isExist: () => true,
        };
      },
    },
    Page: Object.assign(Box, {
      Header: ({ headerLeft }: { headerLeft?: () => ReactNode }) =>
        headerLeft?.() ?? null,
      Body: Box,
      Footer: Box,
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
    default: {
      isNative: true,
      isNativeIOS: true,
      isNativeMainThread: true,
      enableNativeBackgroundThread: true,
      isWeb: false,
    },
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
      current: {
        ordersClose: dispatchClose,
        getOrderSigner,
        cancelOrder,
        resetTradingForm: jest.fn(),
      },
    }),
    usePerpsActiveOpenOrdersAtom: () => [
      { accountAddress, openOrders: [{ coin: 'BTC', oid: 7 }] },
    ],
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
          address: accountAddress,
        },
      },
    }),
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    useSettingsValuePersistAtom: () => [{ hideValue: true }],
    usePerpTokenFavoritesPersistAtom: () => [{ favorites: persistedFavorites }],
    useSpotTokenFavoritesPersistAtom: () => [{ favorites: [] }],
    usePerpsFavoritesOrderPersistAtom: () => [{ sequence: [] }],
    usePerpsAccountDisplaySnapshotAtom: () => [{ entries: {} }],
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    perpsActiveAccountAtom: {
      atom: () => atom({ accountId: externalId, accountAddress }),
      get: async () => ({ accountAddress }),
    },
    perpsActiveAccountStatusAtom: {
      atom: () => atom({ details: { signingMode: 'main' } }),
      get: async () => ({
        canTrade: true,
        details: { signingMode: 'main', agentOk: false },
      }),
    },
    usePerpsActiveAccountAtom: () => [
      { accountId: externalId, accountAddress },
    ],
    useSpotActiveOpenOrdersAtom: () => [{ accountAddress, openOrders: [] }],
    usePerpsCustomSettingsAtom: () => [marketSettings],
    perpsCustomSettingsAtom: { ready: async () => {}, get: persistedMode },
  },
  '../hooks/useSimpleMarketFocus': {
    useSimpleMarketFocus: () => ({
      failed: false,
      isSwitching: false,
      retry: jest.fn(),
    }),
  },
  '../hooks/usePerpsAccountScopedActivePositions': {
    usePerpsAccountScopedPositionsState: () => ({
      activePositions: positions,
      accountAddress: positionOwner,
    }),
  },
  '../hooks/usePerpsAssetCtx': {
    usePerpsAssetCtx: () => ({
      assetCtx: assetCtx,
      isLoading: false,
    }),
  },
  '../hooks/useTradingPrice': {
    useTradingPrice: () => liveQuote,
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: Mirror },
  '../hooks/useEnableTradingWithDepositFallback': {
    useEnsureTradingEnabled: () => ensureTradingEnabled,
  },
  '../utils/simpleDisplay': { simplePrice: String, simpleUsd: String },
  '../components/MarketDetail/PerpMarketIntroContent': {
    PerpMarketIntroContent: Empty,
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
      serviceHyperliquid: {
        getSymbolsMetaMap,
        getMarketOrderReferencePrice,
        updateTokenSelectorFavorite,
      },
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
  '@onekeyhq/kit/src/components/Token': { Token: Empty },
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
  '../components/OrderInfoPanel/SetTpslModal': {},
  '../components/OrderInfoPanel/ReversePositionModal': {},
  '../components/OrderInfoPanel/Components/PositionFundingDetails': {
    PositionFundingDetails: Empty,
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '../components/Simple/SimpleMarketHeader': {
    SimpleMarketHeader: Empty,
  },
  '../hooks/usePerpsAccountScopedActiveTwapOrders': {
    usePerpsAccountScopedActiveTwapOrders: () => ({
      twapOrders: hasMarketOrders ? [{ state: { coin: 'BTC' } }] : [],
    }),
  },
  '../components/Simple/SimpleTwapEntry': {
    SimpleTwapEntry: () => <Box testID="active-twap-row" />,
  },
  '../components/OrderInfoPanel/hooks/useOpenOrderActions': {
    useOpenOrderActions: () => ({}),
  },
  '../components/PerpOrderBook': {
    PerpOrderBook: ({ summaryMode }: { summaryMode?: string }) => (
      <div data-testid="book-summary">{summaryMode}</div>
    ),
  },
  '../components/Simple/SimpleTradeHistory': {
    SimpleTradeHistory: Empty,
  },
  '../components/TokenSelector/PerpTokenSelectorRow': {
    FavoriteButton: Empty,
  },
  '../components/Simple/SimpleMarketChart': {
    SimpleMarketChart: renderChart,
  },
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { PerpSimplePairContext } = jest.requireActual<
  typeof import('../PerpTabLayout/perpTabLayoutState')
>('../PerpTabLayout/perpTabLayoutState');
const { default: PerpSimpleMarket } =
  require('./PerpSimpleMarket') as typeof import('./PerpSimpleMarket');

it('shows the position in both the card and footer with assets hidden on home', () => {
  const { locale, messages } = appLocale.intl;
  appLocale.setLocale('de', messages);
  positions = [
    {
      ...positionItem,
      position: {
        ...positionItem.position,
        leverage: { type: 'isolated', value: 31, rawUsd: '2.21' },
      },
    },
  ];
  try {
    const view = render(<PerpSimpleMarket />);
    expect(view.getAllByText('67.55')).toHaveLength(2);
    expect(view.getAllByText('+0.18')).toHaveLength(2);
    expect(view.getByText('0,00104 BTC')).toBeTruthy();
    expect(view.getByText('+8,33%')).toBeTruthy();
    expect(
      view.getByTestId('perps-simple-position-margin').textContent,
    ).toContain('2.21');
    fireEvent.click(view.getByTestId('perps-simple-position-margin'));
    expect(pageDialog.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: ETranslations.perp_trading_adjust_margin,
      }),
    );
    expect(
      view
        .getByTestId('perps-simple-position-share-BTC')
        .hasAttribute('disabled'),
    ).toBe(false);
  } finally {
    appLocale.setLocale(locale, messages);
    positions = [];
  }
});

it.each([false, true])(
  'exits Easy market on a Pro switch (modal=%s)',
  async (modal) => {
    modalPage = modal;
    const view = render(<PerpSimpleMarket />);
    try {
      marketSettings.mobileTradingMode = 'pro';
      await act(async () => {
        view.rerender(<PerpSimpleMarket />);
      });
      expect(navigation.popStack).toHaveBeenCalledTimes(modal ? 1 : 0);
      expect(navigation.popToTop).toHaveBeenCalledTimes(modal ? 0 : 1);
    } finally {
      marketSettings.mobileTradingMode = 'simple';
      modalPage = true;
      view.unmount();
      jest.clearAllMocks();
    }
  },
);

it.each([
  ['close', true],
  ['back', false],
])(
  'leaves the Perps tab through its layout with a %s button',
  (name, isBesideList) => {
    const close = jest.fn();
    const view = render(
      <PerpSimplePairContext.Provider value={{ isBesideList, close }}>
        <PerpSimpleMarket />
      </PerpSimplePairContext.Provider>,
    );
    fireEvent.click(view.getByRole('button', { name }));
    expect(close).toHaveBeenCalledTimes(1);
    pressBackKey?.();
    expect(close).toHaveBeenCalledTimes(2);
  },
);

it('keeps the header button of the modal', () => {
  const view = render(<PerpSimpleMarket />);
  expect(view.queryByRole('button', { name: /close|back/ })).toBeNull();
  expect(pressBackKey).toBeUndefined();
});

it('shows the new chart at the top when the split pane reuses the detail route', () => {
  const view = render(<PerpSimpleMarket />);
  const previous = view.getByTestId('perps-simple-market-scroll');
  previous.scrollTop = 500;
  try {
    route.params.coin = 'ETH';
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-market-scroll').scrollTop).toBe(0);
    instrument.coin = 'ETH';
    instrument.assetId = 1;
    instrument.universe = { name: 'ETH' };
    view.rerender(<PerpSimpleMarket />);
    const chart = view.getByTestId('market-chart');
    expect(chart.dataset.coin).toBe('ETH');
    expect(chart.dataset.asset).toBe('1');
  } finally {
    route.params.coin = 'BTC';
    instrument.coin = 'BTC';
    instrument.assetId = 0;
    instrument.universe = { name: 'BTC' };
  }
});

it('preserves the order book across focus changes and hides data for another market', () => {
  const view = render(<PerpSimpleMarket />);
  const card = view.getByTestId('perps-simple-order-book');
  const summary = view.getByTestId('book-summary');
  try {
    focused = false;
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-order-book')).toBe(card);
    expect(view.getByTestId('book-summary')).toBe(summary);
    expect(summary.textContent).toBe('paused');

    focused = true;
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('book-summary')).toBe(summary);
    expect(summary.textContent).toBe('live');

    instrument.coin = 'ETH';
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-order-book')).toBe(card);
    expect(view.queryByTestId('book-summary')).toBeNull();
    expect(card.hasAttribute('disabled')).toBe(true);
  } finally {
    instrument.coin = 'BTC';
    focused = true;
  }
});

it('keeps the chart immediately above the matching position while switching BTC → ETH → BTC', () => {
  positions = ['BTC', 'ETH'].map((coin) => ({
    ...positionItem,
    position: { ...positionItem.position, coin },
  }));
  instrument.coin = 'SOL';
  try {
    for (const coin of ['BTC', 'ETH', 'BTC']) {
      route.params.coin = coin;
      const view = render(<PerpSimpleMarket />);
      const scroll = view.getByTestId('perps-simple-market-scroll');
      const position = view.getByTestId(`perps-simple-position-share-${coin}`);
      const portfolio = Array.from(scroll.children).find((section) =>
        section.contains(position),
      );
      const chart = view.queryByTestId('market-chart');
      expect(chart?.dataset.coin).toBe(coin);
      expect(chart?.dataset.asset).toBeUndefined();
      expect(portfolio?.previousElementSibling).toBe(chart);

      instrument.coin = coin;
      instrument.assetId = coin === 'BTC' ? 0 : 1;
      instrument.universe = { name: coin };
      view.rerender(<PerpSimpleMarket />);
      expect(view.getByTestId('market-chart')).toBe(chart);
      expect(chart?.dataset.asset).toBe(String(instrument.assetId));
      expect(portfolio?.previousElementSibling).toBe(chart);
      expect(view.getByTestId(`perps-simple-position-share-${coin}`)).toBe(
        position,
      );
      view.unmount();
    }
  } finally {
    route.params.coin = 'BTC';
    Object.assign(instrument, {
      coin: 'BTC',
      assetId: 0,
      universe: { name: 'BTC' },
    });
    positions = [];
  }
});

it('keeps the headline on the live quote while chart performance changes', () => {
  const view = render(<PerpSimpleMarket />);
  const headline = view.getByTestId('perps-simple-market-price');
  const report = renderChart.mock.lastCall?.[0].onPerformanceChange;
  expect(headline.textContent).toBe('120');
  try {
    act(() => report?.({ coin: 'BTC', range: '1W', changePercent: -7 }));
    expect(view.getByTestId('perps-simple-market-change').textContent).toBe(
      '(-7.00%)',
    );
    expect(headline.textContent).toBe('120');
    liveQuote.midPrice = '121';
    act(() => report?.({ coin: 'BTC', range: '1W', changePercent: -3 }));
    expect(headline.textContent).toBe('121');
    liveQuote.isValid = false;
    act(() => report?.({ coin: 'BTC', range: '1Y', changePercent: 15 }));
    expect(headline.textContent).toBe('--');
  } finally {
    liveQuote.midPrice = '120';
    liveQuote.isValid = true;
  }
});

it('holds the displayed quote and both changes until the scrub ends', () => {
  const view = render(<PerpSimpleMarket />);
  const chart = renderChart.mock.lastCall?.[0];
  const headline = view.getByTestId('perps-simple-market-price');
  const percent = view.getByTestId('perps-simple-market-change');
  try {
    act(() =>
      chart?.onPerformanceChange?.({
        coin: 'BTC',
        range: '1W',
        change: '20',
        changePercent: 10,
      }),
    );
    act(() => chart?.onScrubChange?.(true));
    liveQuote.midPrice = '117';
    act(() =>
      chart?.onPerformanceChange?.({
        coin: 'BTC',
        range: '1W',
        change: '17',
        changePercent: 8.5,
      }),
    );
    expect(headline.textContent).toBe('120');
    expect(percent.textContent).toBe('(+10.00%)');
    expect(percent.previousElementSibling?.textContent).toBe('+20');
    act(() => chart?.onScrubChange?.(false));
    expect(headline.textContent).toBe('117');
    expect(percent.textContent).toBe('(+8.50%)');
    expect(percent.previousElementSibling?.textContent).toBe('+17');
  } finally {
    liveQuote.midPrice = '120';
  }
});

it('honors repeated split entries for the same coin without resetting manual tabs on quotes', () => {
  try {
    hasMarketOrders = true;
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    const chart = view.getByTestId('market-chart');
    const position = () =>
      view.queryByTestId('perps-simple-position-share-BTC');
    const orders = () => view.queryByTestId('active-twap-row');
    const refresh = () => {
      positions = [{ ...positionItem }];
      view.rerender(<PerpSimpleMarket />);
    };
    expect(position()).toBeTruthy();
    route.params = { coin: 'BTC', initialPortfolioTab: 'orders' };
    refresh();
    expect(orders()).toBeTruthy();
    fireEvent.click(view.getByTestId('perps-simple-market-positions-tab'));
    refresh();
    expect(position()).toBeTruthy();
    route.params = { ...route.params };
    refresh();
    expect(orders()).toBeTruthy();
    route.params = { coin: 'BTC' };
    refresh();
    expect(position()).toBeTruthy();
    expect(view.getByTestId('market-chart')).toBe(chart);
  } finally {
    route.params = { coin: 'BTC' };
    positions = [];
    hasMarketOrders = false;
  }
});

it('does not mount market orders instead of a position during a resume', () => {
  try {
    hasMarketOrders = true;
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-market-orders-tab')).toBeTruthy();
    positionOwner = undefined;
    positions = [];
    view.rerender(<PerpSimpleMarket />);
    expect(view.queryByTestId('active-twap-row')).toBeNull();
    expect(
      view.getByTestId('perps-simple-market-positions-tab').textContent,
    ).toContain('--');
    expect(view.queryByTestId('perps-simple-position-share-BTC')).toBeNull();
    positionOwner = accountAddress;
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('active-twap-row')).toBeTruthy();
  } finally {
    hasMarketOrders = false;
    positionOwner = accountAddress;
    positions = [];
  }
});

it('waits for the current account snapshot before showing flat-market actions on resume', () => {
  try {
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-close-position')).toBeTruthy();

    positionOwner = undefined;
    positions = [];
    view.rerender(<PerpSimpleMarket />);
    expect(view.queryByTestId('perps-simple-close-position')).toBeNull();
    expect(view.queryByTestId('PerpSimpleMarket-3')).toBeNull();
    expect(view.queryByTestId('PerpSimpleMarket-4')).toBeNull();

    positionOwner = accountAddress;
    positions = [positionItem];
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-add-position')).toBeTruthy();

    positions = [];
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('PerpSimpleMarket-3')).toBeTruthy();
    expect(view.getByTestId('PerpSimpleMarket-4')).toBeTruthy();
  } finally {
    positionOwner = accountAddress;
    positions = [];
  }
});

it('opens the long and short order forms in footer order without a position', () => {
  const view = render(<PerpSimpleMarket />);
  const long = view.getByTestId('PerpSimpleMarket-3');
  const short = view.getByTestId('PerpSimpleMarket-4');
  expect(long.parentElement?.previousElementSibling).toBe(
    view.getByTestId('market-footer-divider'),
  );
  expect(long.nextElementSibling).toBe(short);
  fireEvent.click(long);
  expect(navigation.push).toHaveBeenLastCalledWith('MobilePerpSimpleOrder', {
    coin: 'BTC',
    side: 'long',
  });
  fireEvent.click(short);
  expect(navigation.push).toHaveBeenLastCalledWith('MobilePerpSimpleOrder', {
    coin: 'BTC',
    side: 'short',
  });
});

it('opens either side for the notification coin while the previous market is active', () => {
  route.params.coin = 'ETH';
  try {
    const view = render(<PerpSimpleMarket />);
    for (const [button, side] of [
      ['PerpSimpleMarket-3', 'long'],
      ['PerpSimpleMarket-4', 'short'],
    ]) {
      navigation.push.mockClear();
      fireEvent.click(view.getByTestId(button));
      expect(navigation.push).toHaveBeenCalledWith('MobilePerpSimpleOrder', {
        coin: 'ETH',
        side,
      });
    }
  } finally {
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
    const previousScope = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    const exchange = createPerpsTestExchange();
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
        fireEvent.click(close);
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
        fireEvent.click(view.getByTestId('perps-simple-add-position'));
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
      getMarketOrderReferencePrice.mockClear();
      getOrderSigner.mockReturnValue(undefined);
      await act(async () => confirm());
      expect(getMarketOrderReferencePrice).not.toHaveBeenCalled();
      const mainSigner = { accountId: externalId, mode: 'main' };
      getOrderSigner.mockReturnValue(mainSigner);
      await exchange.setup({
        userAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        userAccountId: externalId,
      });
      await act(async () => {
        await expect(confirm()).rejects.toThrow(
          'active_trading_account_changed__msg',
        );
      });
      expect(sdkOrder).not.toHaveBeenCalled();
      await exchange.setup({
        userAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        userAccountId: externalId,
      });
      getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'agent' });
      getMarketOrderReferencePrice.mockImplementationOnce(async () => {
        getOrderSigner.mockReturnValue(mainSigner);
        return '50000';
      });
      await act(async () => {
        await expect(confirm()).rejects.toThrow(
          'active_trading_account_changed__msg',
        );
      });
      expect(sdkOrder).not.toHaveBeenCalled();
      await act(async () => confirm());
      expect(sdkOrder).toHaveBeenCalledTimes(1);
      expect(sdkOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orders: [
            expect.objectContaining({
              a: 0,
              b: false,
              p: '46000',
              r: true,
              s: positionItem.position.szi,
              t: { limit: { tif: 'FrontendMarket' } },
            }),
          ],
        }),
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

it('pins Cancel All to the signer and owner selected before async checks', async () => {
  const { showCancelAllOrdersDialog } =
    await import('../components/OrderInfoPanel/CancelAllOrdersModal');
  const instance = showCancelAllOrdersDialog(undefined, accountAddress);
  const close = jest.spyOn(instance, 'close').mockResolvedValue(undefined);
  const view = render(<>{closeContent}</>);
  const confirm = () =>
    act(async () => {
      fireEvent.click(view.getByTestId('perp-button-text-btn'));
    });
  getOrderSigner.mockReturnValue(undefined);
  await confirm();
  expect(ensureTradingEnabled).not.toHaveBeenCalled();
  expect(cancelOrder).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();

  const signer = { accountId: externalId, mode: 'agent' };
  const nextSigner = { ...signer, mode: 'main' };
  getOrderSigner.mockReturnValue(signer);
  ensureTradingEnabled.mockImplementationOnce(async () => {
    getOrderSigner.mockReturnValue(nextSigner);
  });
  getSymbolsMetaMap.mockResolvedValue({ BTC: { assetId: 0 } });
  cancelOrder.mockRejectedValueOnce(new Error('Signer changed'));
  await confirm();
  expect(cancelOrder).toHaveBeenCalledWith({
    expectedAccountAddress: accountAddress,
    expectedSigner: signer,
    orders: [{ assetId: 0, oid: 7 }],
  });
  expect(close).not.toHaveBeenCalled();

  await confirm();
  expect(cancelOrder).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedSigner: nextSigner }),
  );
  expect(close).toHaveBeenCalledTimes(1);
});

it('sends each native favorite tap to the background before a new atom snapshot arrives', () => {
  const { FavoriteButton } = jest.requireActual<
    typeof import('../components/TokenSelector/PerpTokenSelectorRow')
  >('../components/TokenSelector/PerpTokenSelectorRow');
  persistedFavorites = [];
  const view = render(<FavoriteButton coin="BTC" />);
  const star = view.getByTestId('perp-already-favorite-icon-btn');
  act(() => {
    fireEvent.click(star);
    fireEvent.click(star);
  });
  expect(persistedFavorites).toEqual([]);
  expect(updateTokenSelectorFavorite.mock.calls).toEqual([
    [{ coin: 'BTC', mode: 'perp', action: 'toggle' }],
    [{ coin: 'BTC', mode: 'perp', action: 'toggle' }],
  ]);
  fireEvent.click(star);
  view.unmount();
  const reopened = render(<FavoriteButton coin="BTC" />);
  expect(
    reopened.getByTestId('perp-already-favorite-icon-btn').textContent,
  ).toBe('StarSolid');
});
