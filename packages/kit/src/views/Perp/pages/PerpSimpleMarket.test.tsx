/** @jest-environment jsdom */
/* oxlint-disable react/jsx-no-constructed-context-values */

import {
  type ComponentProps,
  type PropsWithChildren,
  type ReactNode,
  useSyncExternalStore,
} from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  within,
} from '@testing-library/react';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, createStore } from 'jotai';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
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
import type { usePerpsResumeSnapshot } from '../hooks/usePerpsResumeSnapshot';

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
let resumeSnapshot: ReturnType<typeof usePerpsResumeSnapshot>;
let closeSzDecimals: number | undefined = 5;
const positionListeners = new Set<() => void>();
function subscribePositions(listener: () => void) {
  positionListeners.add(listener);
  return () => {
    positionListeners.delete(listener);
  };
}
function changePositionSize(szi: string) {
  positions = [
    {
      ...positionItem,
      position: { ...positionItem.position, szi, liquidationPx: '30000' },
    },
  ];
  positionListeners.forEach((notify) => notify());
}
let hideValue = true;
const marketOrder = {
  coin: 'BTC',
  oid: 1,
  side: 'A',
  orderType: 'Limit',
  isTrigger: false,
  isPositionTpsl: false,
  reduceOnly: false,
  limitPx: '47994',
  triggerPx: '47994',
  triggerCondition: 'Price above 47994',
  origSz: '0.005',
  sz: '0.003',
  timestamp: 1_700_000_000_000,
};
let marketOrders: (typeof marketOrder)[] = [];
const cancelMarketOrder = jest.fn();
const editPositionTpsl = jest.fn();
let focused = true;
const liveQuote = { midPrice: '120', isValid: true };
let assetLoading = false;
const assetListeners = new Set<() => void>();
function subscribeAsset(listener: () => void) {
  assetListeners.add(listener);
  return () => {
    assetListeners.delete(listener);
  };
}
let assetCtx = {
  markPrice: '119',
  change24h: '20',
  change24hPercent: 20,
  fundingRate: '0.000013',
  oraclePrice: '118',
  openInterest: '30',
  volume24h: '5000',
};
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
let tabInFront = ETabRoutes.Perp;
const switchTabAsync = jest.fn();
const navigation = {
  setOptions: jest.fn(),
  push: jest.fn(),
  pushModal: jest.fn(),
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
const disabledPressHandlers = new WeakMap<HTMLElement, () => void>();
const Box = ({
  children,
  gap,
  size,
  iconSize,
  iconProps,
  color,
  bg,
  testID,
  onPress,
  disabled,
  hoverStyle,
  pressStyle,
  justifyContent,
  display,
  accessibilityLabel,
  accessibilityElementsHidden,
}: PropsWithChildren<{
  gap?: string;
  size?: string;
  iconSize?: string;
  iconProps?: { size?: string; scale?: number };
  color?: string;
  bg?: string;
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  hoverStyle?: { opacity?: number };
  pressStyle?: { opacity?: number };
  justifyContent?: string;
  display?: string;
  accessibilityLabel?: string;
  alignContent?: string;
  minHeight?: number;
  onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
  accessibilityElementsHidden?: boolean;
}>) =>
  onPress ? (
    <button
      type="button"
      disabled={disabled}
      data-testid={testID}
      data-justify={justifyContent}
      data-size={size}
      data-icon-size={iconSize ?? iconProps?.size}
      data-icon-scale={iconProps?.scale}
      data-hover-opacity={hoverStyle?.opacity}
      data-press-opacity={pressStyle?.opacity}
      onClick={onPress}
      ref={(element) => {
        if (element) {
          (disabled ? disabledPressHandlers : pressHandlers).set(
            element,
            onPress,
          );
        }
      }}
    >
      {children}
    </button>
  ) : (
    <div
      data-testid={testID}
      aria-label={accessibilityLabel}
      data-color={color}
      data-bg={bg}
      data-gap={gap}
      hidden={display === 'none' || accessibilityElementsHidden}
    >
      {children}
    </div>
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
    useIntl: () => ({
      formatMessage: ({ id }: { id: string }, values?: { distance?: string }) =>
        values?.distance ? `${id} ${values.distance}` : id,
      formatNumber: String,
    }),
  },
  '@react-navigation/core': { useIsFocused: () => focused },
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
    HeaderIconButton: Box,
    useInGlassHeader: jest.fn(() => false),
    useTabSceneWindow: () => ({ width: 390, height: 844 }),
    useIsModalPage: () => modalPage,
    switchTabAsync,
    rootNavigationRef: {
      current: {
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { routes: [{ name: tabInFront }] },
            },
            {
              name: ERootRoutes.Modal,
              state: { routes: [{ state: { routes: [route] } }] },
            },
          ],
        }),
      },
    },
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
    Notice: ({
      type,
      icon,
      title,
      description,
    }: {
      type: string;
      icon?: string;
      title: string;
      description?: string;
    }) => (
      <div data-testid={`notice-${type}`} data-icon={icon}>
        {title}
        {description}
      </div>
    ),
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
      Header: ({
        headerTitle,
        headerLeft,
        headerRight,
      }: {
        headerTitle?: () => ReactNode;
        headerLeft?: () => ReactNode;
        headerRight?: () => ReactNode;
      }) => (
        <>
          {headerLeft?.()}
          {headerTitle?.()}
          <header>{headerRight?.()}</header>
        </>
      ),
      Body: Box,
      Footer: Box,
    }),
    Button: Box,
    Badge: Object.assign(
      ({
        children,
        onPress,
        badgeType,
        testID,
      }: PropsWithChildren<{
        onPress: () => void;
        badgeType?: string;
        testID: string;
      }>) => (
        <span
          role="button"
          tabIndex={0}
          data-testid={testID}
          data-tone={badgeType ?? 'default'}
          onClick={onPress}
          onKeyDown={onPress}
        >
          {children}
        </span>
      ),
      { Text: Box },
    ),
    Divider: () => <hr data-testid="market-footer-divider" />,
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
    ScrollView: Box,
    SizableText: Box,
    NumberSizeableText: Box,
    Skeleton: Empty,
    getTokenValue: () => 20,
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
      isNativeIOSPad: false,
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
  '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore': {
    jotaiContextStore: {
      getStore: () => ({
        get: () => ({
          accountAddress: positionOwner,
          activePositions: positions,
        }),
      }),
    },
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useHyperliquidActions: () => ({
      current: {
        ordersClose: dispatchClose,
        showSetPositionTpslUI: editPositionTpsl,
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
    useSettingsValuePersistAtom: () => [{ hideValue }],
    EJotaiContextStoreNames: { perps: 'perps' },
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
      activePositions: useSyncExternalStore(
        subscribePositions,
        () => positions,
      ),
      accountAddress: positionOwner,
    }),
  },
  '../hooks/usePerpsResumeSnapshot': {
    usePerpsResumeSnapshot: () => resumeSnapshot,
  },
  '../hooks/usePerpsAssetCtx': {
    usePerpsAssetCtx: () => ({
      assetCtx: useSyncExternalStore(subscribeAsset, () => assetCtx),
      isLoading: assetLoading,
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
      result:
        closeSzDecimals === undefined
          ? undefined
          : { assetId: 0, universe: { szDecimals: closeSzDecimals } },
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
    usePerpsAccountScopedOpenOrdersByCoin: () => marketOrders,
  },
  '../hooks/useCoinOrderBookTop': { useCoinOrderBookTop: () => ({}) },
  '../components/PerpKeyboardAwareDialogContent': {
    PerpKeyboardAwareDialogContent: ({
      children,
      keypadAction,
    }: {
      children: ReactNode | ((pinned: boolean) => ReactNode);
      keypadAction?: ReactNode;
    }) => (
      <div
        data-testid="dialog-body"
        data-has-keypad-action={Boolean(keypadAction)}
      >
        {typeof children === 'function' ? children(false) : children}
      </div>
    ),
  },
  '../components/PerpsSlider': {
    PerpsSlider: ({
      value,
      onChange,
    }: {
      value: number;
      onChange: (value: number) => void;
    }) => (
      <input
        type="range"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    ),
  },
  '../components/TradingGuardWrapper': { TradingGuardWrapper: Mirror },
  '../components/TradingPanel/inputs/TradingFormInput': {
    TradingFormInput: ({
      value,
      onChange,
      validator,
      keypadShortcuts,
    }: {
      value: string;
      onChange: (value: string) => void;
      validator?: (value: string) => boolean;
      keypadShortcuts?: unknown[];
    }) => (
      <input
        aria-label="Amount"
        data-testid="close-amount"
        data-shortcut-count={keypadShortcuts?.length ?? 0}
        value={value}
        onChange={(e) => {
          if (!validator || validator(e.target.value)) onChange(e.target.value);
        }}
      />
    ),
  },
  '../components/TradingPanel/inputs/PriceInput': {
    PriceInput: ({
      value,
      onChange,
    }: {
      value: string;
      onChange: (value: string) => void;
    }) => (
      <input
        aria-label="Limit price"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    ),
  },
  '../components/TradingPanel/modals/AggressiveLimitPriceWarning': {
    AggressiveLimitPriceWarning: Empty,
  },
  '../components/OrderInfoPanel/AddPositionDialog': {},
  '../components/OrderInfoPanel/SetTpslModal': {},
  '../components/OrderInfoPanel/ReversePositionModal': {},
  '../components/OrderInfoPanel/Components/PositionFundingDetails': {
    PositionFundingDetails: Empty,
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '@onekeyhq/kit/src/views/Market/components/PerpsBadges': {
    PerpDexBadge: Empty,
    LeverageBadge: ({
      leverage,
      compact,
      minWidth,
    }: {
      leverage: number;
      compact?: boolean;
      minWidth?: number;
    }) => (
      <span data-compact={compact} style={{ minWidth }}>
        {leverage}x
      </span>
    ),
  },
  '../components/OrderInfoPanel/hooks/useOpenOrderActions': {
    useOpenOrderActions: () => ({
      canMutateScopedOrders: true,
      chasingOrderIds: new Set(),
      handleCancelOrder: cancelMarketOrder,
    }),
  },
  '../components/PerpOrderBook': {
    PerpOrderBook: ({ summaryMode }: { summaryMode?: string }) => (
      <div data-testid="book-summary">{summaryMode}</div>
    ),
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
const { SimplePositionSummary } =
  require('../components/Simple/SimplePositionCard') as typeof import('../components/Simple/SimplePositionCard');

it.each([
  [20.000_015, 'center'],
  [42, undefined],
] as const)(
  'preserves the home position layout on resume at a measured height of %f',
  (height, alignContent) => {
    const stacks = jest.spyOn(mocks['@onekeyhq/components'], 'XStack');
    const details = () =>
      stacks.mock.calls.findLast(([props]) => props.onLayout)?.[0];
    const row = (owner?: string) => (
      <SimplePositionSummary
        item={positionItem}
        accountAddress={owner}
        onPress={jest.fn()}
      />
    );
    const badge = 'perps-simple-liquidation-BTC';
    hideValue = false;
    try {
      const view = render(row(accountAddress));
      expect(view.getByTestId(badge)).toBeTruthy();
      details()?.onLayout?.({ nativeEvent: { layout: { height } } });
      view.rerender(row());
      expect(view.queryByTestId(badge)).toBeNull();
      expect(details()).toMatchObject({ minHeight: height, alignContent });
      view.rerender(row(accountAddress));
      expect(view.getByTestId(badge)).toBeTruthy();
      expect(details()?.minHeight).toBeUndefined();
    } finally {
      stacks.mockRestore();
      hideValue = true;
    }
  },
);

it('opens live liquidation distance without opening the market and hides it for private or unavailable positions', () => {
  const close = jest.fn();
  pageDialog.show.mockClear().mockReturnValueOnce({ close });
  const onPress = jest.fn();
  const item = {
    ...positionItem,
    position: {
      ...positionItem.position,
      szi: '2',
      positionValue: '200',
      liquidationPx: '78.09',
    },
  };
  const row = () => (
    <SimplePositionSummary
      item={positions[0]}
      assetId={0}
      accountAddress={accountAddress}
      onPress={onPress}
    />
  );
  positions = [item];
  assetCtx.markPrice = '100';
  const id = 'perps-simple-liquidation-BTC';
  try {
    const view = render(row());
    expect(view.queryByTestId(id)).toBeNull();
    hideValue = false;
    view.rerender(row());
    const badge = view.getByTestId(id);
    expect(view.getByText(ETranslations.perp_long)).toBeTruthy();
    expect(view.getByText('BTC').nextElementSibling?.textContent).toBe('31x');
    expect(
      view.getByText(ETranslations.perp_long).nextElementSibling?.textContent,
    ).toBe('|');
    expect(badge.previousElementSibling?.textContent).toBe(
      ETranslations.perp_trade_cross,
    );
    expect(view.queryByText(ETranslations.perp_trade_long)).toBeNull();
    expect(badge.textContent).toBe('21.91%');
    expect(badge.dataset.tone).toBe('default');
    fireEvent.click(badge);
    fireEvent.click(badge);
    expect(onPress).not.toHaveBeenCalled();
    expect(pageDialog.show).toHaveBeenCalledTimes(1);
    const [options] = pageDialog.show.mock.calls[0] as [
      { renderContent: ReactNode },
    ];
    expect(options).toMatchObject({
      title: `BTC ${ETranslations.perp_liquidation_distance__title}`,
      showFooter: false,
    });
    const sheet = render(<>{options.renderContent}</>);
    const warning = sheet.getByTestId('notice-warning');
    expect(warning.textContent).toContain(
      `${ETranslations.perp_liquidation_distance_long__desc} 21.91%`,
    );
    expect(warning.textContent).toContain(
      ETranslations.perp_cross_liquidation_price__desc,
    );
    expect(sheet.container.textContent).not.toContain(
      ETranslations.perp_trade_margin_type,
    );
    expect(sheet.container.textContent).toContain(
      ETranslations.perp_trade_cross,
    );
    assetCtx.markPrice = '90';
    view.rerender(row());
    sheet.rerender(<section>{options.renderContent}</section>);
    expect(badge.textContent).toBe('13.23%');
    expect(sheet.container.textContent).toContain('13.23%');
    assetCtx.markPrice = '100';
    positions = [
      {
        ...item,
        position: {
          ...item.position,
          szi: '-2',
          liquidationPx: '110',
          leverage: { type: 'isolated', value: 3, rawUsd: '200' },
        },
      },
    ];
    view.rerender(row());
    sheet.rerender(<div>{options.renderContent}</div>);
    expect(view.getByText(ETranslations.perp_short)).toBeTruthy();
    expect(view.getByText('BTC').nextElementSibling?.textContent).toBe('3x');
    expect(view.getByText('3x').dataset.compact).toBe('true');
    expect(view.getByText('3x').style.minWidth).toBe('');
    expect(badge.previousElementSibling?.textContent).toBe(
      ETranslations.perp_trade_isolated,
    );
    expect(view.queryByText(ETranslations.perp_trade_short)).toBeNull();
    expect(badge.dataset.tone).toBe('default');
    expect(sheet.getByTestId('notice-warning').textContent).toContain(
      `${ETranslations.perp_liquidation_distance_short__desc} 10.00%`,
    );
    expect(sheet.container.textContent).not.toContain(
      ETranslations.perp_cross_liquidation_price__desc,
    );
    expect(sheet.container.textContent).not.toContain(
      ETranslations.perp_trade_cross,
    );
    for (const [liquidationPx, summary, detail, warn] of [
      ['129.99', '29.99%', '29.99%', true],
      ['130', '30.00%', '30.00%', true],
      ['130.001', '30.00%', '30.00%', false],
      ['130.01', '30.01%', '30.01%', false],
      ['199.99', '99.99%', '99.99%', false],
      ['200', '100%', '100.00%', false],
      ['200.001', '≥100%', '100.00%', false],
      ['21703.75', '≥100%', '21,603.75%', false],
    ] as const) {
      positions[0] = {
        ...item,
        position: { ...item.position, szi: '-2', liquidationPx },
      };
      view.rerender(row());
      expect(badge.textContent).toBe(summary);
      sheet.rerender(
        <section key={liquidationPx}>{options.renderContent}</section>,
      );
      const notice = sheet.getByTestId(
        warn ? 'notice-warning' : 'notice-success',
      );
      expect(notice.textContent).toContain(detail);
      expect(
        within(badge).getByTestId(
          warn ? 'icon-ErrorOutline' : 'icon-InfoCircleOutline',
        ),
      ).toBeTruthy();
    }
    assetLoading = true;
    for (const [liquidationPx, label] of [
      ['95', '5.00%'],
      ['99.999', '<0.01%'],
      ['101', '0.00%'],
    ]) {
      positions[0] = { ...item, position: { ...item.position, liquidationPx } };
      view.rerender(row());
      expect(badge.dataset.tone).toBe('default');
      expect(badge.textContent).toBe(label);
    }
    sheet.rerender(<section>{options.renderContent}</section>);
    expect(sheet.getByTestId('notice-warning').textContent).toContain(
      ETranslations.perp_liquidation_threshold_reached__msg,
    );
    for (const liquidationPx of [null, '0']) {
      positions[0] = { ...item, position: { ...item.position, liquidationPx } };
      view.rerender(row());
      expect(view.getByTestId(id).textContent).toBe('100%');
      sheet.rerender(
        <section key={liquidationPx}>{options.renderContent}</section>,
      );
      expect(within(sheet.container).getByText('N/A')).toBeTruthy();
      const notice = sheet.getByTestId('notice-success');
      expect(notice.dataset.icon).toBe('InfoCircleOutline');
      expect(within(badge).getByTestId('icon-InfoCircleOutline')).toBeTruthy();
      expect(notice.textContent).toContain(
        `${ETranslations.perp_liquidation_distance_long__desc} 100%`,
      );
      expect(notice.textContent).toContain(
        ETranslations.perp_cross_liquidation_price__desc,
      );
    }
    positionOwner = 'account-b';
    sheet.rerender(<>{options.renderContent}</>);
    expect(sheet.container.textContent).toBe('');
    for (const invalid of [
      { liquidationPx: null, szi: '-2' },
      {
        liquidationPx: '0',
        leverage: { type: 'isolated' as const, value: 3, rawUsd: '200' },
      },
      { liquidationPx: null, positionValue: '0' },
      { liquidationPx: '-1' },
      { liquidationPx: 'NaN' },
      { szi: '0' },
      { positionValue: '0' },
    ]) {
      positions[0] = { ...item, position: { ...item.position, ...invalid } };
      view.rerender(row());
      expect(view.queryByTestId(id)).toBeNull();
    }
    expect(close).toHaveBeenCalledTimes(1);
    // A late dismissal from the previous sheet must not unlock its replacement.
    const first = pageDialog.show.mock.calls[0][0] as { onClose: () => void };
    positions = [item];
    positionOwner = accountAddress;
    view.rerender(row());
    pageDialog.show.mockReturnValueOnce({ close: jest.fn() });
    fireEvent.click(view.getByTestId(id));
    first.onClose();
    fireEvent.click(view.getByTestId(id));
    expect(pageDialog.show).toHaveBeenCalledTimes(2);
    fireEvent.click(view.getByTestId('perps-simple-position-BTC'));
    expect(onPress).toHaveBeenCalledTimes(1);
  } finally {
    positions = [];
    hideValue = true;
    assetCtx.markPrice = '119';
    assetLoading = false;
    positionOwner = 'account-a';
  }
});

it('centers the visible token group only on iPad without reserving hidden quote width', () => {
  const platform = mocks['@onekeyhq/shared/src/platformEnv'].default;
  platform.isNativeIOSPad = true;
  try {
    const view = render(<PerpSimpleMarket />);
    const title = view.getByTestId('perps-simple-market-token-selector');
    expect(title.dataset.justify).toBe('center');
    expect(title.querySelector('[hidden]')).toBeTruthy();
    view.unmount();
  } finally {
    platform.isNativeIOSPad = false;
  }
  const phone = render(<PerpSimpleMarket />);
  expect(
    phone.getByTestId('perps-simple-market-token-selector').dataset.justify,
  ).toBeUndefined();
});

it.each([true, false])(
  'matches the simple home header buttons in glass and preserves plain headers (glass=%s)',
  (glass) => {
    const useGlass = mocks['@onekeyhq/components'].useInGlassHeader;
    useGlass.mockReturnValue(glass);
    try {
      const view = render(<PerpSimpleMarket />);
      const header = within(view.getByRole('banner'));
      const history = header.getByTestId('perps-simple-history');
      const favorite = header.getByTestId('perp-already-favorite-icon-btn');
      expect(history.parentElement).toBe(favorite.parentElement);
      expect(history.parentElement?.dataset.gap).toBe(glass ? '$2.5' : '$5');
      for (const button of [history, favorite]) {
        expect(button.dataset.size).toBe(glass ? 'medium' : 'small');
        expect(button.dataset.iconSize).toBe('$6');
      }
      expect(favorite.dataset.iconScale).toBe(
        glass ? String(20 / 24) : undefined,
      );
    } finally {
      useGlass.mockReturnValue(false);
    }
  },
);

it('opens trade history for the displayed market from the header even before the instrument switches', () => {
  const view = render(<PerpSimpleMarket />);
  try {
    for (const coin of ['BTC', 'xyz:TSLA']) {
      route.params = { coin };
      view.rerender(<PerpSimpleMarket />);
      const header = within(view.getByRole('banner'));
      fireEvent.click(header.getByTestId('perps-simple-history'));
      expect(navigation.pushModal).toHaveBeenLastCalledWith(
        EModalRoutes.PerpModal,
        {
          screen: EModalPerpRoutes.PerpTradersHistoryList,
          params: { initialTab: 'Trades', coin, sourceSimpleMarketCoin: coin },
        },
      );
    }
  } finally {
    route.params = { coin: 'BTC' };
  }
});

it('shows mark price and funding and opens all seven live metrics without moving the chart', () => {
  const close = jest.fn();
  pageDialog.show.mockClear().mockReturnValueOnce({ close });
  const view = render(<PerpSimpleMarket />);
  const row = view.getByTestId('perps-simple-market-metrics');
  const chart = view.getByTestId('market-chart');
  try {
    expect(row.textContent).toBe(
      `${ETranslations.perp_position_mark_price}119${ETranslations.perp_position_funding}0.0013%`,
    );
    fireEvent.click(row);
    fireEvent.click(row);
    expect(pageDialog.show).toHaveBeenCalledTimes(1);
    const [options] = pageDialog.show.mock.calls[0] as [
      { renderContent: ReactNode },
    ];
    expect(options).toMatchObject({
      title: `BTC ${ETranslations.trade_stock_market_data}`,
      showFooter: false,
      contentContainerProps: { pb: '$1' },
      boundedSheetLayout: true,
    });
    assetLoading = true;
    const sheet = render(<>{options.renderContent}</>);
    const panel = within(sheet.container);
    expect(panel.getAllByText('--')).toHaveLength(7);
    assetLoading = false;
    sheet.rerender(<div>{options.renderContent}</div>);
    for (const value of ['119', '0.0013%', '5000', '30', '118', '20', '3570']) {
      expect(panel.getByText(value)).toBeTruthy();
    }
    expect(view.getByTestId('market-chart')).toBe(chart);
    const updateAsset = (patch: Partial<typeof assetCtx>) => {
      act(() => {
        assetCtx = { ...assetCtx, ...patch };
        assetListeners.forEach((notify) => notify());
      });
    };
    updateAsset({ markPrice: '121' });
    expect(within(row).getByText('121')).toBeTruthy();
    expect(panel.getByText('121')).toBeTruthy();
    expect(panel.getByText('3630')).toBeTruthy();
    for (const [rate, value, color] of [
      ['0.000013', '0.0013%', '$green11'],
      ['-0.000002', '-0.0002%', '$red11'],
      ['0', '0.0000%', '$green11'],
      ['NaN', '--', '$text'],
    ]) {
      updateAsset({ fundingRate: rate });
      expect(within(row).getByText(value).dataset.color).toBe(color);
      expect(panel.getByText(value).dataset.color).toBe(color);
    }
    instrument.coin = 'ETH';
    view.rerender(<PerpSimpleMarket />);
    expect(close).toHaveBeenCalledTimes(1);
    expect(within(row).getAllByText('--')).toHaveLength(2);
    fireEvent.click(row);
    expect(pageDialog.show).toHaveBeenCalledTimes(1);
    instrument.coin = 'BTC';
    view.rerender(<PerpSimpleMarket />);
    pageDialog.show.mockReturnValueOnce({ close: jest.fn() });
    fireEvent.click(row);
    const first = pageDialog.show.mock.calls[0][0] as { onClose: () => void };
    first.onClose();
    fireEvent.click(row);
    expect(pageDialog.show).toHaveBeenCalledTimes(2);
  } finally {
    instrument.coin = 'BTC';
    assetCtx.fundingRate = '0.000013';
    assetLoading = false;
    assetCtx.markPrice = '119';
  }
});

it('shows a read-only liquidation distance in the market position only when available', () => {
  pageDialog.show.mockClear();
  const item = {
    ...positionItem,
    position: {
      ...positionItem.position,
      szi: '1',
      positionValue: '95',
      liquidationPx: '78.09',
    },
  };
  positions = [item];
  assetCtx.markPrice = '100';
  try {
    const view = render(<PerpSimpleMarket />);
    const row = view.getByTestId('perps-simple-liquidation-BTC');
    expect(
      view.getByText(`${ETranslations.perp_trade_cross} 31x`),
    ).toBeTruthy();
    expect(
      within(row).getByText(ETranslations.perp_liquidation_distance__title),
    ).toBeTruthy();
    expect(within(row).getByText('21.91%')).toBeTruthy();
    fireEvent.click(row);
    expect(pageDialog.show).not.toHaveBeenCalled();
    expect(row.closest('button')).toBeNull();
    positions = [
      { ...item, position: { ...item.position, liquidationPx: null } },
    ];
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByText('N/A')).toBeTruthy();
    expect(within(row).getByText('100%')).toBeTruthy();
    expect(row.closest('button')).toBeNull();
    positions = [item];
    view.rerender(<PerpSimpleMarket />);
    expect(within(row).getByText('21.91%')).toBeTruthy();
  } finally {
    positions = [];
    assetCtx.markPrice = '119';
  }
});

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

it.each([
  ['a page of the Perps tab', false, ETabRoutes.Perp, 'popToTop'],
  ['a modal over the Perps tab', true, ETabRoutes.Perp, 'popStack'],
  ['a modal over another tab', true, ETabRoutes.Home, 'switchTabAsync'],
] as const)(
  'goes on in the Perps tab after a Pro switch in %s',
  async (_page, modal, tab, exit) => {
    modalPage = modal;
    tabInFront = tab;
    const view = render(<PerpSimpleMarket />);
    try {
      marketSettings.mobileTradingMode = 'pro';
      await act(async () => {
        view.rerender(<PerpSimpleMarket />);
      });
      expect(navigation.popStack.mock.calls).toHaveLength(
        exit === 'popStack' ? 1 : 0,
      );
      expect(navigation.popToTop.mock.calls).toHaveLength(
        exit === 'popToTop' ? 1 : 0,
      );
      expect(switchTabAsync.mock.calls.map(([to]: ETabRoutes[]) => to)).toEqual(
        exit === 'switchTabAsync' ? [ETabRoutes.Perp] : [],
      );
    } finally {
      marketSettings.mobileTradingMode = 'simple';
      modalPage = true;
      tabInFront = ETabRoutes.Perp;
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

it('shows the new chart at the top when the column reuses the detail route', () => {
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

it('shows only position TP/SL on the card and only ordinary limits in open orders', () => {
  const tp = {
    ...marketOrder,
    isTrigger: true,
    isPositionTpsl: true,
    reduceOnly: true,
    orderType: 'Trigger',
    origSz: '0',
    sz: '0',
  };
  const sl = {
    ...tp,
    oid: 2,
    triggerCondition: 'Price below 47105',
    triggerPx: '47105',
  };
  const position = {
    ...positionItem,
    position: {
      ...positionItem.position,
      leverage: { type: 'isolated' as const, value: 40, rawUsd: '6.40' },
      szi: '0.00534',
      entryPx: '47401',
    },
  };
  positions = [position];
  marketOrders = [
    tp,
    sl,
    { ...marketOrder, oid: 3, isTrigger: true, orderType: 'Stop Market' },
  ];
  try {
    const view = render(<PerpSimpleMarket />);
    const tab = 'perps-simple-market-orders-tab';
    expect(view.queryByTestId(tab)).toBeNull();
    const card = within(view.getByTestId('perps-simple-position-card'));
    expect(
      card.getByText(ETranslations.perp_position_entry_price),
    ).toBeTruthy();
    expect(card.getByText('+3.17')).toBeTruthy();
    expect(card.getByText('-1.58')).toBeTruthy();
    expect(card.queryByText(ETranslations.perp_position_tp_sl)).toBeNull();
    const margin = card.getByTestId('perps-simple-position-margin');
    const tpPrice = card.getByText(ETranslations.perp_trade_tp_price);
    expect(margin.nextElementSibling?.contains(tpPrice)).toBe(true);
    const editIcon = (kind: 'tp' | 'sl') =>
      within(card.getByTestId(`perps-simple-edit-${kind}`)).getByTestId(
        'icon-PencilOutline',
      );
    fireEvent.click(editIcon('tp'));
    expect(editPositionTpsl).toHaveBeenCalledWith(
      expect.objectContaining({
        position: position.position,
        expectedAccountAddress: accountAddress,
      }),
    );
    expect(card.queryByTestId(/perps-simple-cancel-tpsl-/)).toBeNull();
    fireEvent.click(editIcon('sl'));
    expect(editPositionTpsl).toHaveBeenCalledTimes(2);
    expect(cancelMarketOrder).not.toHaveBeenCalled();
    marketOrders = [tp];
    positions = [{ ...position }];
    view.rerender(<PerpSimpleMarket />);
    const addStop = card.getByTestId('perps-simple-add-sl');
    expect(addStop.textContent).toContain(ETranslations.perp_trade_sl_price);
    expect(addStop.textContent).toContain(ETranslations.global_add);
    expect(within(addStop).queryByTestId('icon-PencilOutline')).toBeNull();
    expect(editIcon('tp')).toBeTruthy();
    expect(card.getByText('+3.17')).toBeTruthy();
    for (const row of [
      margin,
      card.getByTestId('perps-simple-edit-tp'),
      addStop,
    ]) {
      expect(row.getAttribute('data-hover-opacity')).toBe('0.8');
      expect(row.getAttribute('data-press-opacity')).toBe('0.6');
    }
    expect(card.queryByTestId(/perps-simple-cancel-tpsl-/)).toBeNull();
    fireEvent.click(addStop);
    expect(editPositionTpsl).toHaveBeenCalledTimes(3);
    const standalone = {
      ...tp,
      oid: 4,
      isPositionTpsl: false,
      orderType: 'Take Profit Market',
      sz: '0.002',
      origSz: '0.002',
    };
    marketOrders = [standalone, { ...tp, coin: 'xyz:BTC', oid: 5 }];
    positions = [{ ...position }];
    view.rerender(<PerpSimpleMarket />);
    expect(view.queryByTestId(tab)).toBeNull();
    expect(card.getByTestId('perps-simple-add-tp')).toBeTruthy();
    expect(card.queryByText('+1.19')).toBeNull();

    const limit = { ...marketOrder, oid: 6, reduceOnly: true };
    marketOrders = [tp, sl, standalone, { ...tp, oid: 7 }, limit];
    positions = [{ ...position }];
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId(tab).textContent).toBe(
      `${ETranslations.perp_open_orders_title}1`,
    );
    fireEvent.click(view.getByTestId(tab));
    expect(view.getAllByTestId(/perps-simple-close-order-/)).toHaveLength(1);
    fireEvent.click(view.getByTestId('perps-simple-close-order-6'));
    expect(cancelMarketOrder).toHaveBeenCalledWith(limit);
  } finally {
    marketOrders = [];
    positions = [];
  }
});

it('shows a fixed-size limit stop only on its matching position', () => {
  marketOrders = [
    {
      ...marketOrder,
      isPositionTpsl: true,
      isTrigger: true,
      reduceOnly: true,
      orderType: 'Stop Limit',
      triggerPx: '49000',
      limitPx: '48000',
      sz: '0.002',
    },
  ];
  const item = {
    ...positionItem,
    position: { ...positionItem.position, entryPx: '50000', szi: '0.003' },
  };
  positions = [item];
  try {
    const view = render(<PerpSimpleMarket />);
    expect(view.getByText('-4.00')).toBeTruthy();
    expect(view.getByText('0.002 BTC')).toBeTruthy();
    expect(
      view.getByText(`${ETranslations.perp_trade_limit_pirce} 48000`),
    ).toBeTruthy();
    const addProfit = view.getByTestId('perps-simple-add-tp');
    expect(addProfit.textContent).toContain(ETranslations.perp_trade_tp_price);
    expect(addProfit.textContent).toContain(ETranslations.global_add);
    expect(within(addProfit).queryByTestId('icon-PencilOutline')).toBeNull();
    expect(
      within(view.getByTestId('perps-simple-edit-sl')).getByTestId(
        'icon-PencilOutline',
      ),
    ).toBeTruthy();
    positionOwner = 'account-b';
    positions = [{ ...item }];
    view.rerender(<PerpSimpleMarket />);
    expect(view.queryByText('-4.00')).toBeNull();
    expect(view.queryByText('0.002 BTC')).toBeNull();
    expect(view.queryByTestId('perps-simple-market-orders-tab')).toBeNull();
    positionOwner = accountAddress;
    positions = [{ ...item }];
    marketOrders = [];
    view.rerender(<PerpSimpleMarket />);
    const card = within(view.getByTestId('perps-simple-position-card'));
    expect(card.queryByText(ETranslations.perp_position_tp_sl)).toBeNull();
    const tp = card.getByTestId('perps-simple-add-tp');
    const sl = card.getByTestId('perps-simple-add-sl');
    expect(tp.nextElementSibling).toBe(sl);
    expect(tp.textContent).toContain(ETranslations.perp_trade_tp_price);
    expect(sl.textContent).toContain(ETranslations.perp_trade_sl_price);
    expect(card.getAllByText(`+ ${ETranslations.global_add}`)).toHaveLength(2);
    editPositionTpsl.mockClear();
    fireEvent.click(tp);
    fireEvent.click(sl);
    expect(editPositionTpsl).toHaveBeenCalledTimes(2);
    expect(view.queryByTestId('perps-simple-market-orders-tab')).toBeNull();
  } finally {
    marketOrders = [];
    positions = [];
    positionOwner = accountAddress;
  }
});

it.each([
  ['B', '1', ETranslations.perp_long, ETranslations.perp_order_close_short],
  ['A', '-1', ETranslations.perp_short, ETranslations.perp_order_close_long],
] as const)(
  'shows the %s badge on both market positions and keeps order direction labels',
  (side, szi, direction, closeLabel) => {
    positions = [
      { ...positionItem, position: { ...positionItem.position, szi } },
    ];
    marketOrders = [
      { ...marketOrder, side },
      { ...marketOrder, side, oid: 2, reduceOnly: true },
    ];
    try {
      const view = render(<PerpSimpleMarket />);
      for (const id of [
        'perps-simple-position-card',
        'perps-simple-position-status',
      ]) {
        const position = within(view.getByTestId(id));
        const badge = position.getByText(
          side === 'B'
            ? ETranslations.perp_position_b
            : ETranslations.perp_position_s,
        );
        expect(badge.parentElement?.dataset.bg).toBe(
          side === 'B' ? '$bgAccent' : '$bgCriticalStrong',
        );
        expect(badge.getAttribute('aria-label')).toBe(direction);
        expect(badge.dataset.color).toBe(
          side === 'B' ? '$textInverse' : '$textOnColor',
        );
        expect(position.queryByText(direction)).toBeNull();
      }
      fireEvent.click(view.getByTestId('perps-simple-market-orders-tab'));
      const orders = view.getAllByTestId('perps-simple-order-BTC');
      expect(within(orders[0]).getByText(direction)).toBeTruthy();
      expect(within(orders[1]).getByText(closeLabel)).toBeTruthy();
    } finally {
      positions = [];
      marketOrders = [];
    }
  },
);

it('honors repeated entries for the same coin without resetting manual tabs on quotes', () => {
  try {
    marketOrders = [marketOrder];
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    const chart = view.getByTestId('market-chart');
    const position = () =>
      view.queryByTestId('perps-simple-position-share-BTC');
    const orders = () => view.queryByTestId('perps-simple-close-order-1');
    const refresh = () => {
      positions = [{ ...positionItem }];
      view.rerender(<PerpSimpleMarket />);
    };
    expect(position()).toBeTruthy();
    route.params = { coin: 'BTC', initialPortfolioTab: 'orders' };
    refresh();
    expect(orders()).toBeTruthy();
    expect(view.getByText('0.003 / 0.005 BTC')).toBeTruthy();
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
    marketOrders = [];
  }
});

it('keeps the order leverage badge while the same position is read-only', () => {
  try {
    route.params = { coin: 'BTC', initialPortfolioTab: 'orders' };
    marketOrders = [marketOrder];
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    const order = within(view.getByTestId('perps-simple-order-BTC'));
    expect(order.getByText('31x')).toBeTruthy();
    resumeSnapshot = { accountAddress, activePositions: positions };
    positionOwner = undefined;
    positions = [];
    view.rerender(<PerpSimpleMarket />);
    expect(order.getByText('31x')).toBeTruthy();
  } finally {
    route.params = { coin: 'BTC' };
    marketOrders = [];
    positions = [];
    positionOwner = accountAddress;
    resumeSnapshot = undefined;
  }
});

it('does not mount market orders instead of a position during a resume', () => {
  try {
    marketOrders = [marketOrder];
    positions = [positionItem];
    const view = render(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-market-orders-tab')).toBeTruthy();
    positionOwner = undefined;
    positions = [];
    view.rerender(<PerpSimpleMarket />);
    expect(view.queryByTestId('perps-simple-close-order-1')).toBeNull();
    expect(
      view.getByTestId('perps-simple-market-positions-tab').textContent,
    ).toContain('--');
    expect(view.queryByTestId('perps-simple-position-share-BTC')).toBeNull();
    positionOwner = accountAddress;
    view.rerender(<PerpSimpleMarket />);
    expect(view.getByTestId('perps-simple-close-order-1')).toBeTruthy();
  } finally {
    marketOrders = [];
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

it('preserves the Easy position card and footer without enabling actions on the resume snapshot', () => {
  positions = [
    {
      ...positionItem,
      position: {
        ...positionItem.position,
        szi: '1',
        liquidationPx: '80',
        leverage: { type: 'isolated', value: 31, rawUsd: '2.21' },
      },
    },
  ];
  assetCtx.markPrice = '100';
  marketOrders = [
    {
      ...marketOrder,
      isPositionTpsl: true,
      isTrigger: true,
      reduceOnly: true,
      orderType: 'Trigger',
      origSz: '0',
      sz: '0',
    },
  ];
  try {
    const view = render(<PerpSimpleMarket />);
    const card = view.getByTestId('perps-simple-position-card');
    const footer = view.getByTestId('perps-simple-position-footer');
    const original = [card.textContent, footer.textContent];
    const close = view.getByTestId('perps-simple-close-position');
    const add = view.getByTestId('perps-simple-add-position');
    expect(within(card).getByText('20.00%')).toBeTruthy();
    expect(within(card).getByText('47994')).toBeTruthy();

    resumeSnapshot = { accountAddress, activePositions: positions };
    positions = [];
    positionOwner = undefined;
    marketOrders = [];
    assetCtx.markPrice = '160';
    view.rerender(<PerpSimpleMarket />);
    expect([card.textContent, footer.textContent]).toEqual(original);
    expect(within(card).getAllByTestId('icon-PencilOutline')).toHaveLength(2);
    const actions = [...within(card).getAllByRole('button'), close, add];
    expect(actions).toHaveLength(6);
    expect(actions.every((button) => button.hasAttribute('disabled'))).toBe(
      true,
    );
    closeContent = undefined;
    disabledPressHandlers.get(close)?.();
    expect(closeContent).toBeUndefined();

    resumeSnapshot = undefined;
    positionOwner = accountAddress;
    positions = [positionItem];
    view.rerender(<PerpSimpleMarket />);
    expect(within(card).queryByText('20.00%')).toBeNull();
    expect(within(card).getByTestId('perps-simple-add-tp')).toBeTruthy();
    expect([close, add].some((button) => button.hasAttribute('disabled'))).toBe(
      false,
    );
  } finally {
    positions = [];
    positionOwner = accountAddress;
    resumeSnapshot = undefined;
    marketOrders = [];
    assetCtx.markPrice = '119';
  }
});

it('keeps both flat-market buttons in place and disabled during a short resume', () => {
  const view = render(<PerpSimpleMarket />);
  const long = view.getByTestId('PerpSimpleMarket-3');
  const short = view.getByTestId('PerpSimpleMarket-4');
  try {
    positionOwner = undefined;
    resumeSnapshot = { accountAddress, activePositions: [] };
    view.rerender(<PerpSimpleMarket />);
    expect(long.hasAttribute('disabled')).toBe(true);
    expect(short.hasAttribute('disabled')).toBe(true);
    expect(view.queryByText(ETranslations.global_syncing)).toBeNull();
    resumeSnapshot = undefined;
    positionOwner = accountAddress;
    view.rerender(<PerpSimpleMarket />);
    expect(long.hasAttribute('disabled')).toBe(false);
    expect(short.hasAttribute('disabled')).toBe(false);
  } finally {
    positionOwner = accountAddress;
    resumeSnapshot = undefined;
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

it.each([
  ['simple', 'market'],
  ['simple', 'limit'],
  ['pro', 'market'],
  ['pro', 'limit'],
] as const)(
  'sizes new %s %s close selections from the remaining position',
  async (tradingUiMode, type) => {
    const { showClosePositionDialog } =
      await import('../components/OrderInfoPanel/ClosePositionModal');
    changePositionSize('0.002');
    getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'main' });
    dispatchClose.mockClear();
    try {
      showClosePositionDialog({
        tradingUiMode,
        type,
        position: positions[0].position,
        expectedAccountAddress: accountAddress,
        intl: appLocale.intl,
      });
      const dialog = render(<>{closeContent}</>, { reactStrictMode: true });
      const slider = dialog.getByRole('slider');
      const amount = dialog.getByRole('textbox', { name: 'Amount' });
      const confirm = dialog.getByTestId('perp-processed-value-btn');
      act(() => changePositionSize('0.001'));
      expect(dialog.getByText('0.001 BTC')).toBeTruthy();
      expect(amount.getAttribute('value')).toBe('0.002');
      expect(confirm.hasAttribute('disabled')).toBe(true);
      expect(slider.getAttribute('value')).toBe('0');
      fireEvent.change(slider, { target: { value: 100 } });
      expect(amount.getAttribute('value')).toBe('0.001');
      expect(confirm.hasAttribute('disabled')).toBe(false);
      fireEvent.change(amount, { target: { value: '0.0016' } });
      expect(amount.getAttribute('value')).toBe('0.001');
      for (const [percentage, expected] of [
        [40, '0.0004'],
        [80, '0.0008'],
      ] as const) {
        fireEvent.change(slider, {
          target: { value: percentage },
        });
        expect(amount.getAttribute('value')).toBe(expected);
      }
      for (const [size, percentage] of [
        ['0.004', '20'],
        ['0.002', '40'],
      ]) {
        act(() => changePositionSize(size));
        expect(amount.getAttribute('value')).toBe('0.0008');
        expect(slider.getAttribute('value')).toBe(percentage);
      }
      await act(async () => pressHandlers.get(confirm)?.());
      expect(dispatchClose).toHaveBeenCalledWith(
        [expect.objectContaining({ assetId: 0, size: '0.0008', isBuy: true })],
        expect.objectContaining({
          tradingUiMode,
          expectedAccountAddress: accountAddress,
        }),
      );
    } finally {
      dismissClose?.();
      positions = [];
    }
  },
);

it('uses the position at selection even when lot precision arrives later', () => {
  changePositionSize('0.002');
  closeSzDecimals = undefined;
  try {
    const market = render(<PerpSimpleMarket />);
    fireEvent.click(market.getByTestId('perps-simple-close-position'));
    const dialog = within(render(<>{closeContent}</>).container);
    const slider = dialog.getByRole('slider');
    fireEvent.change(slider, { target: { value: 40 } });
    closeSzDecimals = 5;
    act(() => changePositionSize('0.001'));
    expect(dialog.getByRole('textbox').getAttribute('value')).toBe('0.0008');
    expect(slider.getAttribute('value')).toBe('80');
  } finally {
    closeSzDecimals = 5;
    dismissClose?.();
    positions = [];
  }
});

it('preserves manual input but never submits a partial lot when precision arrives late', async () => {
  changePositionSize('4');
  closeSzDecimals = undefined;
  getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'main' });
  dispatchClose.mockClear();
  try {
    const market = render(<PerpSimpleMarket />);
    fireEvent.click(market.getByTestId('perps-simple-close-position'));
    const dialog = within(render(<>{closeContent}</>).container);
    const amount = dialog.getByRole('textbox');
    const confirm = dialog.getByTestId('perp-processed-value-btn');
    fireEvent.change(amount, { target: { value: '1.99' } });
    closeSzDecimals = 0;
    act(() => changePositionSize('3'));
    expect(amount.getAttribute('value')).toBe('1.99');
    expect(confirm.hasAttribute('disabled')).toBe(true);
    await act(async () => disabledPressHandlers.get(confirm)?.());
    expect(dispatchClose).not.toHaveBeenCalled();
    act(() => changePositionSize('1'));
    fireEvent.change(amount, { target: { value: '1.98' } });
    expect(amount.getAttribute('value')).toBe('1.99');
    for (const value of ['1.9', '1.']) {
      fireEvent.change(amount, { target: { value } });
      expect(amount.getAttribute('value')).toBe(value);
      expect(confirm.hasAttribute('disabled')).toBe(true);
    }
    fireEvent.change(amount, { target: { value: '1' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    act(() => changePositionSize('3'));
    fireEvent.change(amount, { target: { value: '2' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    await act(async () => pressHandlers.get(confirm)?.());
    expect(dispatchClose).toHaveBeenCalledTimes(1);
    expect(dispatchClose).toHaveBeenCalledWith(
      [expect.objectContaining({ size: '2' })],
      expect.anything(),
    );
  } finally {
    closeSzDecimals = 5;
    dismissClose?.();
    positions = [];
  }
});

it('keeps the entered coin amount and only recomputes the close slider on size changes', () => {
  changePositionSize('0.002');
  try {
    const market = render(<PerpSimpleMarket />);
    fireEvent.click(market.getByTestId('perps-simple-close-position'));
    const dialog = within(render(<>{closeContent}</>).container);
    const slider = dialog.getByRole('slider');
    const amount = dialog.getByRole('textbox');
    fireEvent.change(slider, { target: { value: 40 } });
    act(() => changePositionSize('0.001'));
    expect(amount.getAttribute('value')).toBe('0.0008');
    expect(slider.getAttribute('value')).toBe('80');
    fireEvent.change(amount, { target: { value: '0.00080' } });
    act(() => changePositionSize('0.004'));
    expect(amount.getAttribute('value')).toBe('0.00080');
    expect(slider.getAttribute('value')).toBe('20');
    act(() => changePositionSize('0.00003'));
    fireEvent.change(slider, { target: { value: 50 } });
    // A fraction of a lot is truncated without moving the thumb mid-drag.
    expect(amount.getAttribute('value')).toBe('0.00001');
    expect(slider.getAttribute('value')).toBe('50');
    act(() => changePositionSize('0.00004'));
    expect(slider.getAttribute('value')).toBe('25');
    act(() => changePositionSize('0.00003'));
    expect(Number(slider.getAttribute('value'))).toBeCloseTo(100 / 3);
    expect(amount.getAttribute('value')).toBe('0.00001');
    fireEvent.change(amount, { target: { value: '' } });
    act(() => changePositionSize('0.003'));
    expect(amount.getAttribute('value')).toBe('');
    expect(slider.getAttribute('value')).toBe('0');
    expect(
      dialog.getByTestId('perp-processed-value-btn').hasAttribute('disabled'),
    ).toBe(true);
  } finally {
    dismissClose?.();
    positions = [];
  }
});

it.each([
  ['market', '0.001', false, false],
  ['limit', '0.001', false, false],
  ['market', '0', false, false],
  ['limit', '-0.003', false, false],
  ['market', '0.003', true, false],
  ['limit', '0.003', false, true],
] as const)(
  'checks the store before a %s close when size is %s and owner changed=%s before rerender',
  async (type, szi, switched, valid) => {
    const { showClosePositionDialog } =
      await import('../components/OrderInfoPanel/ClosePositionModal');
    changePositionSize('0.002');
    getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'main' });
    dispatchClose.mockClear();
    const owner = positionOwner;
    try {
      showClosePositionDialog({
        tradingUiMode: 'pro',
        type,
        position: positions[0].position,
        expectedAccountAddress: accountAddress,
        intl: appLocale.intl,
      });
      const dialog = render(<>{closeContent}</>);
      const confirm = pressHandlers.get(
        dialog.getByTestId('perp-processed-value-btn'),
      );
      expect(confirm).toBeDefined();
      // Change the underlying snapshot without notifying React yet.
      positions = [
        { ...positionItem, position: { ...positionItem.position, szi } },
      ];
      if (switched) positionOwner = 'account-b';
      await act(async () => confirm?.());
      if (!valid) {
        expect(dispatchClose).not.toHaveBeenCalled();
        return;
      }
      expect(dispatchClose).toHaveBeenCalledWith(
        [expect.objectContaining({ size: '0.002' })],
        expect.anything(),
      );
    } finally {
      positionOwner = owner;
      dismissClose?.();
      positions = [];
    }
  },
);

it.each([
  'position shrinks',
  'active account switches',
  'dialog unmounts',
] as const)(
  'stops a market close when the %s during pricing',
  async (change) => {
    const previousAddress = accountAddress;
    changePositionSize('0.002');
    getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'main' });
    dispatchClose.mockClear();
    try {
      const market = render(<PerpSimpleMarket />);
      fireEvent.click(market.getByTestId('perps-simple-close-position'));
      const view = render(<>{closeContent}</>);
      const dialog = within(view.container);
      const pending = Promise.withResolvers<string>();
      getMarketOrderReferencePrice.mockClear();
      getMarketOrderReferencePrice.mockReturnValueOnce(pending.promise);
      let submitted: unknown;
      act(() => {
        submitted = pressHandlers.get(
          dialog.getByTestId('perp-processed-value-btn'),
        )?.();
      });
      if (change === 'position shrinks') {
        act(() => changePositionSize('0.001'));
      } else if (change === 'dialog unmounts') {
        view.unmount();
      } else {
        // The active account can update before the position feed or React.
        accountAddress = 'account-b';
      }
      await act(async () => {
        pending.resolve('50000');
        await submitted;
      });
      expect(getMarketOrderReferencePrice).toHaveBeenCalledWith('BTC');
      expect(dispatchClose).not.toHaveBeenCalled();
    } finally {
      accountAddress = previousAddress;
      dismissClose?.();
      positions = [];
    }
  },
);

it('rejects a partial decimal at limit close dispatch and permits a corrected price', async () => {
  const { showClosePositionDialog } =
    await import('../components/OrderInfoPanel/ClosePositionModal');
  changePositionSize('0.002');
  getOrderSigner.mockReturnValue({ accountId: externalId, mode: 'main' });
  dispatchClose.mockClear();
  try {
    showClosePositionDialog({
      tradingUiMode: 'pro',
      type: 'limit',
      position: positions[0].position,
      expectedAccountAddress: accountAddress,
      intl: appLocale.intl,
    });
    const dialog = render(<>{closeContent}</>);
    const price = dialog.getByRole('textbox', { name: 'Limit price' });
    const confirm = dialog.getByTestId('perp-processed-value-btn');
    fireEvent.change(price, { target: { value: '.' } });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    // Verify the dispatch guard independently of the button's disabled state.
    const submit = disabledPressHandlers.get(confirm);
    expect(submit).toBeDefined();
    await act(async () => submit?.());
    expect(dispatchClose).not.toHaveBeenCalled();
    fireEvent.change(price, { target: { value: '50200' } });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    await act(async () => pressHandlers.get(confirm)?.());
    expect(dispatchClose).toHaveBeenCalledWith(
      [expect.objectContaining({ size: '0.002', limitPx: '50200' })],
      expect.anything(),
    );
  } finally {
    dismissClose?.();
    positions = [];
  }
});

it('resets estimated profit when the close amount is cleared', () => {
  positions = [
    {
      ...positionItem,
      position: { ...positionItem.position, szi: '0.01', entryPx: '48000' },
    },
  ];
  try {
    const market = render(<PerpSimpleMarket />);
    fireEvent.click(market.getByTestId('perps-simple-close-position'));
    const dialog = within(render(<>{closeContent}</>).container);
    const amount = dialog.getByRole('textbox');
    const confirm = dialog.getByTestId('perp-processed-value-btn');
    fireEvent.change(amount, { target: { value: '0.005' } });
    expect(dialog.getByText('$10.00')).toBeTruthy();
    for (const value of ['.', '', '0']) {
      fireEvent.change(amount, { target: { value } });
      expect(dialog.getByText('$0.00')).toBeTruthy();
      expect(dialog.getByRole('slider').getAttribute('value')).toBe('0');
      expect(confirm.hasAttribute('disabled')).toBe(true);
    }
    fireEvent.change(amount, { target: { value: '0.002' } });
    expect(dialog.getByText('$4.00')).toBeTruthy();
    expect(confirm.hasAttribute('disabled')).toBe(false);
  } finally {
    dismissClose?.();
    positions = [];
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
      expect(dialog.getByTestId('dialog-body').dataset.hasKeypadAction).toBe(
        String(mode === 'Pro'),
      );
      if (mode === 'Easy') {
        expect(dialog.getByTestId('close-amount').dataset.shortcutCount).toBe(
          '0',
        );
      }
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
