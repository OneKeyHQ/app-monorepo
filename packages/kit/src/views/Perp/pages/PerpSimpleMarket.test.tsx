/** @jest-environment jsdom */
/* oxlint-disable react/jsx-no-constructed-context-values */

import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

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
let hideValue = true;
let hasMarketOrders = false;
let focused = true;
const liveQuote = { midPrice: '120', isValid: true };
let assetLoading = false;
const assetCtx = {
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
  color,
  testID,
  onPress,
  disabled,
  justifyContent,
  display,
  accessibilityElementsHidden,
}: PropsWithChildren<{
  color?: string;
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  justifyContent?: string;
  display?: string;
  accessibilityElementsHidden?: boolean;
}>) =>
  onPress ? (
    <button
      type="button"
      disabled={disabled}
      data-testid={testID}
      data-justify={justifyContent}
      onClick={onPress}
      ref={(element) => {
        if (element && !disabled) pressHandlers.set(element, onPress);
      }}
    >
      {children}
    </button>
  ) : (
    <div
      data-testid={testID}
      data-color={color}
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
      }: {
        headerTitle?: () => ReactNode;
        headerLeft?: () => ReactNode;
      }) => (
        <>
          {headerLeft?.()}
          {headerTitle?.()}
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
    useSettingsValuePersistAtom: () => [{ hideValue }],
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
      assetCtx,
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
const { SimplePositionSummary } =
  require('../components/Simple/SimplePositionCard') as typeof import('../components/Simple/SimplePositionCard');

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
    assetCtx.markPrice = '121';
    sheet.rerender(<>{options.renderContent}</>);
    expect(panel.getByText('121')).toBeTruthy();
    expect(panel.getByText('3630')).toBeTruthy();
    for (const [rate, value, color] of [
      ['0.000013', '0.0013%', '$green11'],
      ['-0.000002', '-0.0002%', '$red11'],
      ['0', '0.0000%', '$green11'],
      ['NaN', '--', '$text'],
    ]) {
      assetCtx.fundingRate = rate;
      view.rerender(<PerpSimpleMarket />);
      sheet.rerender(<section key={rate}>{options.renderContent}</section>);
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

it('honors repeated entries for the same coin without resetting manual tabs on quotes', () => {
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
