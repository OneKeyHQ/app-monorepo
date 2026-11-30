/** @jest-environment jsdom */

import { createContext, useContext } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IPageHeaderProps } from '@onekeyhq/components/src/layouts/Page/PageHeader';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import {
  createPerpsTestExchange,
  perpsTestSdk,
  perpsTestSdkModule,
} from '../__fixtures__/perpsTestExchange';

import type { ISimpleMarketChartPrice } from '../components/Simple/SimpleMarketChart';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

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
const midPrice = '120';
const assetCtx = { markPrice: '120', change24h: '20', change24hPercent: 20 };
let positionOwner = 'account-a';
let accountAddress = 'account-a';
const sdkOrder = perpsTestSdk.order;
const ordersClose = jest.fn();
const dispatchClose = jest.fn();
let closeContent: ReactNode;
let dismissClose: (() => void) | undefined;
let renderHeaderTitle: (() => ReactNode) | undefined;
const scrollHandlers = new WeakMap<
  HTMLElement,
  (event: NativeSyntheticEvent<NativeScrollEvent>) => void
>();
const navigation = {
  setOptions: (options: { headerTitle?: () => ReactNode }) => {
    renderHeaderTitle = options.headerTitle;
  },
  push: jest.fn(),
  popStack: jest.fn(),
};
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
  onLayout,
  onScroll,
  onPress,
  disabled,
}: PropsWithChildren<{
  testID?: string;
  animated?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}>) => {
  return (
    <div
      data-testid={testID}
      data-animated={animated}
      data-disabled={disabled}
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
  '@nktkas/hyperliquid': perpsTestSdkModule,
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
    useNavigation: () => navigation,
    useIsFocused: () => true,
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
    useSimpleMarketFocus: () => ({
      failed: false,
      isSwitching: false,
      retry: jest.fn(),
    }),
  },
  '../hooks/usePerpsAccountScopedActivePositions': {
    usePerpsAccountScopedPositionsState: () => ({
      activePositions: useContext(CloseFormScope).positions ?? positions,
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
    useTradingPrice: () => ({
      midPrice: midPrice,
      isValid: true,
    }),
  },
  '../PerpsAccountSelectorProviderMirror': {
    PerpsAccountSelectorProviderMirror: Mirror,
  },
  '../PerpsProviderMirror': { PerpsProviderMirror: Mirror },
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
    SimpleMarketPortfolio: Empty,
  },
  '../components/Simple/SimpleOrderBook': {
    SimpleOrderBook: Empty,
  },
  '../components/Simple/SimpleTradeHistory': {
    SimpleTradeHistory: Empty,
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

it.each([
  { isNative: true, isNativeIOS: true, isWeb: false },
  { isNative: true, isNativeIOS: false, isWeb: false },
  { isNative: false, isNativeIOS: false, isWeb: true },
])(
  'updates the navigation and scrolling header prices while scrubbing (%j)',
  (platform) => {
    Object.assign(mocks['@onekeyhq/shared/src/platformEnv'].default, platform);
    const { getByRole, getByTestId } = render(<PerpSimpleMarket />);
    expect(renderHeaderTitle).toBeDefined();
    render(<>{renderHeaderTitle?.()}</>);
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
      for (const y of [0, 100, 300, 600, 1000, 600, 100, 0]) {
        act(() => {
          scrollHandlers.get(getByTestId('perps-simple-market-scroll'))?.({
            nativeEvent: { contentOffset: { x: 0, y } },
          } as NativeSyntheticEvent<NativeScrollEvent>);
        });
        expect(getByTestId('perps-simple-position-footer')).toBe(footer);
        expect(footer.textContent).toContain('67.55');
      }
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
