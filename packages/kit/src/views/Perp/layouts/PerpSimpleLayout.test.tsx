/** @jest-environment jsdom */

import {
  Children,
  forwardRef,
  isValidElement,
  startTransition,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  ComponentProps,
  PropsWithChildren,
  ReactElement,
  Ref,
} from 'react';

import {
  act,
  fireEvent,
  renderHook,
  render as renderView,
  within,
} from '@testing-library/react';
import { createStore } from 'jotai';

import type { NativeMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';
import type { IPerpDynamicTab } from '@onekeyhq/kit-bg/src/services/ServiceWebviewPerp/ServiceWebviewPerp';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { ITokenSelectorFavoriteOrderEntry } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import type { IPerpsAssetCtx } from '@onekeyhq/shared/types/hyperliquid';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import { getSimpleMarketQuote } from '../utils/simpleDisplay';

import type { LayoutChangeEvent } from 'react-native';

jest.mock('../utils/simpleDisplay', () => {
  const actual = jest.requireActual<typeof import('../utils/simpleDisplay')>(
    '../utils/simpleDisplay',
  );
  return {
    ...actual,
    getSimpleMarketQuote: jest.fn(actual.getSimpleMarketQuote),
  };
});

const pendingQuote = '- -';
const pushModal = jest.fn();
const push = jest.fn();
const useInPagePane = jest.fn((): 'primary' | undefined => undefined);
const getIsInPageTwoColumn = jest.fn(() => false);
const fetchCandles = jest.fn().mockResolvedValue({ points: [], total: 0 });
const navigateRoot = jest.fn();
const navigation = { push, pushModal, isFocused: () => true };
const actions = {
  current: {
    switchTradeInstrument: jest.fn(),
    refreshAllPerpsData: jest.fn(),
    loadTwapData: jest.fn(),
    markAllAssetCtxsRequired: () => {},
    markAllAssetCtxsNotRequired: () => {},
  },
};
const watchlistActions = {
  current: { moveToTopV2: jest.fn(), refreshWatchListV2: jest.fn() },
};
let watchlist: { perpsCoin?: string; assetId?: string }[] = [];
const setFavoritesOrder = jest.fn<
  void,
  [
    (prev: { sequence: ITokenSelectorFavoriteOrderEntry[] }) => {
      sequence: ITokenSelectorFavoriteOrderEntry[];
    },
  ]
>();
const refresh = jest.fn();
const usePromiseResult = jest.fn().mockReturnValue({ run: refresh });
let online = false;
let homeFocused = true;
let listedMarkets: string[] = [];
let cachedMarkets: string[] = [];
const position = { position: { coin: 'ETH', leverage: { value: 7 } } };
let activePositions = [position];
let resumePositions:
  | { owner: string; positions: typeof activePositions }
  | undefined;
let positionOwner: string | undefined = 'account-a';
const renderPosition = jest.fn();
const getOrderDisplayLeverage = jest.fn(async () => 12);
const order = {
  oid: 1,
  coin: 'xyz:GOLD',
  side: 'B',
  orderType: 'Limit',
  isPositionTpsl: false,
  isTrigger: false,
  sz: '1',
  limitPx: '10',
};
const accountA = { accountAddress: 'account-a', accountId: 'wallet-a' };
const walletA = {
  account: { id: 'wallet-a', address: 'account-a' },
  ready: true,
};
let selectedWallet = walletA;
let activeAccount: {
  accountAddress: string | null;
  accountId: string | null;
  unavailableForAccountId?: string;
} = accountA;
let tabs: IPerpDynamicTab[] | null = [];
const initialAccountValue = {
  isLoading: false,
  accountValue: '500',
  withdrawable: '90',
  availableUsdc: '90',
  hasOutcomeBalances: false,
};
let computedValue: {
  isLoading: boolean;
  accountValue?: string;
  availableUsdc?: string;
  hasOutcomeBalances?: boolean;
} = initialAccountValue;
let hideValue = false;
let summaryReady = true;
let savedDisplayEntry:
  | {
      account: { accountAddress: string };
      hasOutcomeBalances: boolean;
      accountValue: string;
    }
  | undefined;
const twap = { twapId: 1, state: { coin: 'BTC', timestamp: 1 } };
let ordinaryOrders = [order];
let activeTwapOrders: (typeof twap)[] = [];
let finishedTwapOrders: {
  twapId: number;
  time: number;
  state: typeof twap.state;
  status: { status: 'finished' };
}[] = [];
const showDepositWithdrawModal = jest.fn();
const Box = ({
  children,
  ref,
  disabled,
  onPress,
  testID,
}: PropsWithChildren<{
  ref?: Ref<HTMLDivElement>;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}>) =>
  onPress ? (
    <button
      type="button"
      data-testid={testID}
      onClick={onPress}
      disabled={disabled}
    >
      {children}
    </button>
  ) : (
    <div ref={ref} data-testid={testID}>
      {children}
    </div>
  );
const Empty = () => null;
const testTheme = new Proxy({}, { get: () => ({ val: '#888888' }) });
const testIntl = { formatMessage: ({ id }: { id: string }) => id };

type IMeasuredSlot = { onLayout: (event: LayoutChangeEvent) => void };
let measureSlots: ((slots: IMeasuredSlot['onLayout'][]) => void) | undefined;
let dropNextPageCommand = false;
const layoutEvent = (height = 100) =>
  ({
    nativeEvent: { layout: { x: 0, y: 0, width: 400, height } },
  }) as LayoutChangeEvent;

// The native pager keeps neighboring categories mounted and acknowledges page commands.
const TestMarketPager = forwardRef<
  { setPageWithoutAnimation: (index: number) => void },
  PropsWithChildren<{
    onLayout: IMeasuredSlot['onLayout'];
    header: ReactElement<{ children: ReactElement<IMeasuredSlot> }>;
    style: { opacity?: number };
    pointerEvents: string;
    accessibilityElementsHidden: boolean;
    stickyHeader: ReactElement<IMeasuredSlot>;
    initialPage: number;
    testID: string;
    onPageSelected: (event: { nativeEvent: { position: number } }) => void;
    onPageScrollStateChanged: (event: {
      nativeEvent: { pageScrollState: 'dragging' | 'idle' };
    }) => void;
  }>
>(
  (
    {
      header,
      style,
      pointerEvents,
      accessibilityElementsHidden,
      stickyHeader,
      onLayout,
      initialPage,
      children,
      onPageSelected,
      onPageScrollStateChanged,
      testID,
    },
    ref,
  ) => {
    const [selected, setSelected] = useState(initialPage);
    // iOS can receive a page command before rebuilding its native slots.
    const mountedPages = useRef(Children.count(children));
    const receivedCommand = useRef(false);
    const drag = useRef<{ queued?: number } | undefined>(undefined);
    useLayoutEffect(() => {
      if (platformEnv.isNativeIOS && !receivedCommand.current)
        setSelected(initialPage);
    }, [initialPage]);
    useEffect(() => {
      if (drag.current) return;
      const count = Children.count(children);
      if (!platformEnv.isNativeIOS || count <= mountedPages.current) {
        mountedPages.current = count;
        return;
      }
      // Native insertion can finish after the controller's next frame.
      const frame = requestAnimationFrame(() => {
        // The UIKit transition can still be draining when Fabric reports layout.
        Children.forEach(children, (child) => {
          if (isValidElement<IMeasuredSlot>(child))
            child.props.onLayout?.(layoutEvent());
        });
        if (!drag.current) mountedPages.current = count;
      });
      return () => cancelAnimationFrame(frame);
    }, [children]);
    useLayoutEffect(() => {
      if (!platformEnv.isNative) return;
      const slots = [
        onLayout,
        header.props.children.props.onLayout,
        stickyHeader.props.onLayout,
      ];
      if (measureSlots) measureSlots(slots);
      else slots.forEach((measure) => measure(layoutEvent()));
    }, [header, onLayout, stickyHeader]);
    useImperativeHandle(ref, () => ({
      setPageWithoutAnimation(index) {
        if (dropNextPageCommand) {
          dropNextPageCommand = false;
          return;
        }
        if (platformEnv.isNativeIOS && index >= mountedPages.current) return;
        receivedCommand.current = true;
        if (drag.current) {
          drag.current.queued = index;
          return;
        }
        setSelected(index);
        onPageSelected({ nativeEvent: { position: index } });
      },
    }));
    return (
      <div
        data-testid={testID}
        data-initial-page={initialPage}
        style={{ opacity: style.opacity }}
        aria-hidden={accessibilityElementsHidden}
        data-pointer-events={pointerEvents}
        onTouchStart={() => {
          if (platformEnv.isNativeIOS) drag.current ??= {};
          onPageScrollStateChanged({
            nativeEvent: { pageScrollState: 'dragging' },
          });
        }}
        onTouchEnd={({ changedTouches }) => {
          const pageIndex = changedTouches?.[0]?.clientX < 100 ? 1 : 0;
          setSelected(pageIndex);
          // UIKit suppresses a conflicting swipe result, then drains the
          // queued command against the rebuilt slots after reporting idle.
          if (
            drag.current?.queued === undefined ||
            drag.current.queued === pageIndex
          ) {
            onPageSelected({ nativeEvent: { position: pageIndex } });
          }
          onPageScrollStateChanged({
            nativeEvent: { pageScrollState: 'idle' },
          });
          if (drag.current) {
            const { queued } = drag.current;
            drag.current = undefined;
            mountedPages.current = Children.count(children);
            if (
              queued !== undefined &&
              queued !== pageIndex &&
              queued < mountedPages.current
            ) {
              setSelected(queued);
              onPageSelected({ nativeEvent: { position: queued } });
            }
          }
        }}
      >
        {header}
        {stickyHeader}
        {Children.map(children, (child, index) => (
          <div role="tabpanel" hidden={index !== selected}>
            {child}
          </div>
        ))}
      </div>
    );
  },
);
TestMarketPager.displayName = 'TestMarketPager';

const mocks = {
  '@onekeyfe/react-native-native-list': { NativeList: Empty },
  'react-intl': {
    useIntl: () => testIntl,
  },
  '@react-navigation/core': {
    useIsFocused: () => homeFocused,
    useNavigation: () => navigation,
  },
  '@onekeyhq/components': {
    useInPagePane,
    getIsInPageTwoColumn,
    rootNavigationRef: { current: { navigate: navigateRoot } },
    useDeferredPromise: jest.requireActual<
      typeof import('../../../../../components/src/hooks/useDeferredPromise')
    >('../../../../../components/src/hooks/useDeferredPromise')
      .useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: online }),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    Button: Box,
    Icon: Empty,
    NumberSizeableText: Box,
    Select: Empty,
    SizableText: Box,
    Skeleton: ({ height }: { height: number | string }) => (
      <div role="progressbar" data-height={height} />
    ),
    SkeletonContainer: ({
      isLoading,
      children,
    }: PropsWithChildren<{ isLoading: boolean }>) =>
      isLoading ? <div role="progressbar" /> : children,
    Spinner: () => <div data-testid="spinner" />,
    XStack: Box,
    YStack: Box,
    Stack: Box,
    useTheme: () => testTheme,
    useScrollContentTabBarOffset: () => 0,
  },
  '@onekeyhq/kit/src/hooks/useAppNavigation': {
    __esModule: true,
    default: () => navigation,
  },
  '@onekeyhq/kit/src/hooks/usePromiseResult': {
    usePromiseResult,
  },
  '@onekeyhq/kit/src/hooks/useRouteIsFocused': {
    useRouteIsFocusedWhenEnabled: () => true,
  },
  '@onekeyhq/shared/src/utils/swrCacheUtils': {
    swrCacheUtils: {
      get: jest.fn(),
      getWithTimestamp: jest.fn(),
      set: jest.fn(),
    },
  },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {
      serviceMarketV2: { reconcilePerpsFavorites: jest.fn() },
      serviceHyperliquid: {
        getPortfolioHistory: async () => [],
        getOrderDisplayLeverage,
        getTokenSearchAliases: async () => ({}),
        getTradingUniverse: async () => ({
          universesByDex: [
            cachedMarkets.map((name, assetId) => ({ name, assetId })),
          ],
        }),
        refreshTradingMeta: async () => {
          if (!online) throw new OneKeyLocalError('offline');
          cachedMarkets = listedMarkets;
        },
      },
    },
  },
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger':
    {
      useAccountSelectorTrigger: () => ({ showAccountSelector: jest.fn() }),
    },
  '@onekeyhq/kit/src/components/LightweightChart': { LightweightChart: Empty },
  '@onekeyhq/kit/src/components/RollingNumberText': { RollingNumberText: Box },
  '@onekeyhq/kit/src/components/Token': { Token: Empty },
  '@onekeyhq/kit/src/components/MarketPerpsTokenListItem/PerpsRowBadges': {
    LeverageBadge: Empty,
    PerpDexBadge: Empty,
    SubtitleText: Box,
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid': {
    useHyperliquidActions: () => actions,
    useActiveTradeInstrumentAtom: () => [{ mode: 'perp', coin: 'BTC' }],
    usePerpsResumePositionsAtom: () => [resumePositions],
    usePerpsActivePositionAtom: () => [
      { accountAddress: positionOwner, activePositions },
    ],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms': {
    usePerpsActiveOpenOrdersAtom: () => [
      { accountAddress: 'account-a', openOrders: ordinaryOrders },
    ],
    usePerpsTwapHistoryAtom: () => [
      { accountAddress: 'account-a', history: finishedTwapOrders },
    ],
    usePerpsActiveTwapOrdersAtom: () => [
      { accountAddress: 'account-a', twapOrders: activeTwapOrders },
    ],
  },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    usePerpsCustomSettingsAtom: () => [{}],
    useAppIsLockedAtom: () => [false],
    usePerpsTradingViewIndicatorSettingsPersistAtom: () => [undefined],
    perpsFavoritesOrderPersistAtom: { set: setFavoritesOrder },
    useSettingsValuePersistAtom: () => [{ hideValue }],
    usePerpsActiveAccountAtom: () => [activeAccount],
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    usePerpsComputedAccountValueAtom: () => [computedValue],
    usePerpsAccountDisplaySnapshotAtom: () => [{ entries: {} }],
    usePerpsAccountDisplayReadyAtom: () => [{ summaryReady }],
    usePerpsActiveAccountStatusAtom: () => [{}],
    getPerpsAccountDisplaySnapshotEntry: () => savedDisplayEntry,
    EJotaiContextStoreNames: { marketWatchListV2: 'marketWatchListV2' },
    usePerpTokenSelectorTabsAtom: () => [tabs],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms': {
    useActiveAccount: () => ({ activeAccount: selectedWallet }),
  },
  '@onekeyhq/shared/src/errors/utils/errorToastUtils': {
    __esModule: true,
    default: { toastIfError: jest.fn() },
  },
  '@onekeyhq/shared/src/logger/logger': {
    defaultLogger: {
      perp: { hyperliquid: { coldStartInitializationError: jest.fn() } },
    },
  },
  '../../Market/MarketWatchListProviderMirrorV2': {
    MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) =>
      children,
  },
  '@onekeyhq/kit/src/states/jotai/contexts/marketV2': {
    useMarketWatchListV2Atom: () => [{ data: watchlist, isMounted: true }],
    useRefreshWatchListV2OnEvents: jest.fn(),
    useWatchListV2Actions: () => watchlistActions,
  },
  '../hooks/useShowDepositWithdrawModal': {
    useShowDepositWithdrawModal: () => ({ showDepositWithdrawModal }),
  },
  '../hooks/useShowPositionShare': { useShowPositionShare: () => ({}) },
  '../hooks/usePerpsAccountScopedOpenOrdersByCoin': {
    usePerpsAccountScopedOpenOrdersByCoin: () => [],
  },
  '../components/OrderInfoPanel/hooks/useOpenOrderActions': {
    useOpenOrderActions: () => ({}),
  },
  '../hooks/useShowPortfolio': {
    useShowPortfolio: () => ({ showPortfolio: jest.fn() }),
  },
  '../components/PerpActionButton': { PerpActionButton: Box },
  '../components/Simple/SimpleLeverageBadge': {
    SimpleLeverageBadge: ({ leverage }: { leverage: number }) => (
      <span>{leverage}x</span>
    ),
  },
  '../components/Simple/SimpleMarketCategories': {
    SimpleMarketCategories: ({
      tabs: items,
      progressPageIds,
      selectedId,
      onSelect,
      isLoading,
    }: {
      tabs: IPerpDynamicTab[];
      progressPageIds?: string[];
      selectedId: string;
      onSelect: (id: string) => void;
      isLoading?: boolean;
    }) => (
      <>
        {isLoading ? <Box testID="perps-simple-categories-loading" /> : null}
        {items.map(({ tabId, name }) => (
          <button
            type="button"
            aria-pressed={selectedId === tabId}
            data-progress-index={(
              progressPageIds ?? items.map((item) => item.tabId)
            ).indexOf(tabId)}
            key={tabId}
            data-testid={`category-${tabId}`}
            onClick={() => onSelect(tabId)}
          >
            {name}
          </button>
        ))}
      </>
    ),
  },
  'react-native': {
    ...jest.requireActual<typeof import('react-native')>('react-native'),
    View: Box,
  },
  'react-native-pager-view': {
    ScrollEdgeEffect: { Hard: 'hard' },
    CollapsiblePagerView: TestMarketPager,
  },
  'react-native-reanimated': {
    __esModule: true,
    default: { createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (value: number | string) => useRef({ value }).current,
    useEvent: () => undefined,
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': { useThemeVariant: () => 'light' },
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway':
    { tradingViewNativeHyperliquidGateway: { fetchCandles } },
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader':
    { TradingViewNativeTokenHeader: Empty },
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask': {
    TradingViewChartLoadingMask: Box,
  },
  '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls':
    { TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT: 40 },
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart': {
    TOKEN_SIMPLE_CHART_RANGES: ['1D'],
  },
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart': {
    MobileSimpleChartFrame: Box,
  },
  '@onekeyhq/kit/src/components/StockPriceLineChart': {
    StockPriceLineChart: ({ data }: { data: IMarketTokenChart }) => (
      <span>{data[0][1]}</span>
    ),
  },
  '../hooks/usePerpsMarketDataFreshness': {
    usePerpsMarketDataFreshness: () => ({ isReady: false }),
  },
  '../components/PerpsNativeChart': { PerpsNativeChart: Empty },
  '../components/Simple/SimpleNetworkAlert': { SimpleNetworkAlert: Empty },
  '../components/Simple/SimplePositionCard': {
    SimplePositionSummary: ({
      onPress,
      assetId,
    }: {
      onPress: () => void;
      assetId?: number;
    }) => {
      renderPosition(assetId);
      return <Box testID="position" onPress={onPress} />;
    },
  },
};
Object.entries(mocks).forEach(([path, exports]) =>
  jest.doMock(path, () => exports),
);
const realQuoteAtoms = jest.requireActual<
  typeof import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
>('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
const { ProviderJotaiContextHyperliquid, perpsAllAssetCtxsAtom } =
  realQuoteAtoms;
jest.doMock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms',
  () => ({
    ...mocks['@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms'],
    useSimpleMarketAssetCtxs: realQuoteAtoms.useSimpleMarketAssetCtxs,
  }),
);
jest.doMock(
  '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList',
  () => ({
    ...jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList')
    >('@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList'),
    NativeMarketList: ({
      rows,
      loading,
      listEmpty,
      onRefresh,
      onRowAction,
      testID,
    }: ComponentProps<typeof NativeMarketList>) => (
      <div data-testid={testID} aria-busy={loading}>
        <Box testID="pull" onPress={onRefresh} />
        {rows.length
          ? rows.map((row) => (
              <Box
                key={row.key}
                testID={row.testID}
                onPress={() =>
                  onRowAction({ rowKey: row.key, actionKey: 'open-detail' })
                }
              >
                <span>{row.title}</span>
                <span>{row.price}</span>
                <span>{row.subtitle}</span>
                <span>{row.change?.text}</span>
              </Box>
            ))
          : !loading && listEmpty}
      </div>
    ),
  }),
);
const store = createStore();
function render(screen: ReactElement) {
  return renderView(screen, {
    wrapper: ({ children }) => (
      <ProviderJotaiContextHyperliquid store={store}>
        {children}
      </ProviderJotaiContextHyperliquid>
    ),
  });
}
function publishQuotes(...quotes: Partial<IPerpsAssetCtx>[]) {
  act(() => {
    store.set(perpsAllAssetCtxsAtom(), {
      // A first exchange frame can omit fields declared required by the SDK.
      assetCtxsByDex: [quotes as IPerpsAssetCtx[]],
    });
  });
}
afterEach(() => publishQuotes());

const { default: PerpSimpleLayout } =
  jest.requireActual<typeof import('./PerpSimpleLayout')>('./PerpSimpleLayout');
it('reads the Market order of perpetuals and moves the exact contract to the top of that watchlist', async () => {
  const { useSimpleMarketFavorites } = jest.requireActual<
    typeof import('../components/Simple/useSimpleMarketFavorites')
  >('../components/Simple/useSimpleMarketFavorites');
  const btc = { perpsCoin: 'BTC' };
  const dexBtc = { perpsCoin: 'xyz:BTC' };
  const spot = { assetId: 'bitcoin' };
  watchlist = [btc, spot, dexBtc];
  try {
    const view = renderHook(useSimpleMarketFavorites);
    expect([...view.result.current.coins]).toEqual(['BTC', 'xyz:BTC']);
    expect(
      mocks['@onekeyhq/kit/src/background/instance/backgroundApiProxy'].default
        .serviceMarketV2.reconcilePerpsFavorites,
    ).not.toHaveBeenCalled();
    await view.result.current.moveToTop('xyz:BTC');
    expect(watchlistActions.current.moveToTopV2).toHaveBeenCalledWith({
      chainId: '',
      contractAddress: '',
      perpsCoin: 'xyz:BTC',
    });
    const reorder = setFavoritesOrder.mock.lastCall?.[0];
    const other = { mode: 'perp', coinName: 'BTC' } as const;
    const pinned = { mode: 'perp', coinName: 'xyz:BTC' } as const;
    expect(reorder?.({ sequence: [other, pinned] })).toEqual({
      sequence: [pinned, other],
    });
    watchlist = [dexBtc, spot, btc];
    view.rerender();
    expect([...view.result.current.coins]).toEqual(['xyz:BTC', 'BTC']);
  } finally {
    watchlist = [];
  }
});

it('disables withdrawal for a watch-only account and enables it after switching back', () => {
  const previousId = accountA.accountId;
  const watchingId = 'watching--60--0x1111111111111111111111111111111111111111';
  accountA.accountId = watchingId;
  walletA.account.id = watchingId;
  showDepositWithdrawModal.mockClear();
  try {
    const view = render(<PerpSimpleLayout />);
    const withdraw = () => view.getByTestId('PerpSimpleLayout-2');
    expect(withdraw()).toHaveProperty('disabled', true);
    fireEvent.click(withdraw());
    expect(showDepositWithdrawModal).not.toHaveBeenCalled();

    accountA.accountId = previousId;
    walletA.account.id = previousId;
    view.rerender(<PerpSimpleLayout />);
    expect(withdraw()).toHaveProperty('disabled', false);
    fireEvent.click(withdraw());
    expect(showDepositWithdrawModal).toHaveBeenCalledWith('withdraw');
  } finally {
    accountA.accountId = previousId;
    walletA.account.id = previousId;
  }
});

it('masks balances from the first native preview through reveal', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  hideValue = true;
  try {
    const view = render(<PerpSimpleLayout />);
    const preview = within(view.getByTestId('perps-simple-home-preview'));
    expect(preview.getByTestId('perps-simple-toggle-assets').textContent).toBe(
      '****',
    );
    expect(
      preview.getByTestId('perps-simple-available-balance').textContent,
    ).toContain('****');
    expect(preview.queryByText('$500.00')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(16);
    });
    const balance = view.getByTestId('perps-simple-toggle-assets');
    expect(balance.textContent).toBe('****');
    hideValue = false;
    view.rerender(<PerpSimpleLayout />);
    expect(balance.textContent).toBe('$500.00');
  } finally {
    native.restore();
    jest.useRealTimers();
    hideValue = false;
  }
});

it('sizes the native preview from owned positions or visible orders while positions load', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  positionOwner = undefined;
  activePositions = [];
  ordinaryOrders = [];
  try {
    const view = render(<PerpSimpleLayout />);
    const rows = () =>
      view
        .getByTestId('perps-simple-home-preview')
        .querySelectorAll('[data-height="72"]');
    expect(rows()).toHaveLength(0);
    ordinaryOrders = [order];
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(1);
    // TWAPs do not contribute to the simple preview.
    activeTwapOrders = [twap, twap, twap];
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(1);
    activeTwapOrders = [];
    positionOwner = 'account-a';
    activePositions = Array.from({ length: 7 }, () => position);
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(6);
    resumePositions = { owner: positionOwner, positions: activePositions };
    positionOwner = undefined;
    activePositions = [];
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(6);
    resumePositions = undefined;
    positionOwner = 'account-a';
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(1);
    activeAccount = {
      accountAddress: null,
      accountId: null,
      unavailableForAccountId: walletA.account.id,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(rows()).toHaveLength(0);
  } finally {
    activeAccount = accountA;
    activePositions = [position];
    activeTwapOrders = [];
    ordinaryOrders = [order];
    positionOwner = 'account-a';
    resumePositions = undefined;
    native.restore();
    jest.useRealTimers();
  }
});

it('skips covered position rows and opens the latest position on return', () => {
  const view = render(<PerpSimpleLayout />);
  try {
    homeFocused = false;
    view.rerender(<PerpSimpleLayout />);
    renderPosition.mockClear();
    // Backgrounding invalidates positions before the new owner snapshot arrives.
    activePositions = [];
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('perps-simple-order-xyz:GOLD')).toBeNull();
    activePositions = [{ position: { coin: 'BTC', leverage: { value: 3 } } }];
    view.rerender(<PerpSimpleLayout />);
    expect(renderPosition).not.toHaveBeenCalled();
    homeFocused = true;
    view.rerender(<PerpSimpleLayout />);
    fireEvent.click(view.getByTestId('position'));
    expect(pushModal).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({ coin: 'BTC' }),
      }),
    );
  } finally {
    homeFocused = true;
    activePositions = [position];
  }
});

it("keeps the account's last positions until a fresh snapshot arrives", () => {
  const view = render(<PerpSimpleLayout />);
  const positionsTab = () => view.queryByTestId('perps-simple-positions-tab');
  const orderRow = () => view.queryByTestId('perps-simple-order-xyz:GOLD');
  const updatePositions = (snapshot: typeof activePositions | undefined) => {
    resumePositions =
      !snapshot && positionOwner
        ? { owner: positionOwner, positions: activePositions }
        : undefined;
    positionOwner = snapshot ? 'account-a' : undefined;
    activePositions = snapshot ?? [];
    view.rerender(<PerpSimpleLayout />);
  };
  try {
    expect(view.getByTestId('position')).toBeTruthy();
    // Returning from the background clears the live snapshot.
    updatePositions(undefined);
    expect(positionsTab()?.textContent).not.toContain('--');
    expect(view.getByTestId('position')).toBeTruthy();
    expect(orderRow()).toBeNull();
    updatePositions([]);
    expect(positionsTab()).toBeNull();
    expect(orderRow()).toBeTruthy();

    updatePositions([position]);
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
    updatePositions(undefined);
    expect(orderRow()).toBeTruthy();
    activeAccount = { accountId: 'wallet-b', accountAddress: 'account-b' };
    selectedWallet = {
      account: { id: 'wallet-b', address: 'account-b' },
      ready: true,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(positionsTab()).toBeNull();
    expect(orderRow()).toBeNull();

    // A confirmed unavailable account must not keep its last rows.
    activeAccount = accountA;
    selectedWallet = walletA;
    updatePositions([position]);
    updatePositions(undefined);
    expect(view.getByTestId('position')).toBeTruthy();
    savedDisplayEntry = {
      account: { accountAddress: 'account-a' },
      hasOutcomeBalances: false,
      accountValue: '95',
    };
    activeAccount = {
      accountAddress: null,
      accountId: null,
      unavailableForAccountId: walletA.account.id,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('position')).toBeNull();
  } finally {
    activeAccount = accountA;
    selectedWallet = walletA;
    savedDisplayEntry = undefined;
    activePositions = [position];
    resumePositions = undefined;
    positionOwner = 'account-a';
  }
});

it('shows the matching position leverage on open orders for the same contract', () => {
  ordinaryOrders = [
    { ...order, coin: 'ETH' },
    { ...order, oid: 2, coin: 'xyz:ETH' },
  ];
  try {
    const view = render(<PerpSimpleLayout />);
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
    expect(
      within(view.getByTestId('perps-simple-order-ETH')).getByText(
        ETranslations.perp_long,
      ),
    ).toBeTruthy();
    expect(view.getByTestId('perps-simple-order-ETH').textContent).toContain(
      '7x',
    );
    expect(
      view.getByTestId('perps-simple-order-xyz:ETH').textContent,
    ).not.toContain('7x');
  } finally {
    ordinaryOrders = [order];
  }
});

it('keeps the original withdrawal entry for nonpositive values unless prediction shares are held', () => {
  const previous = initialAccountValue.accountValue;
  initialAccountValue.hasOutcomeBalances = true;
  try {
    initialAccountValue.accountValue = '102.50';
    const view = render(<PerpSimpleLayout />);
    const balance = view.getByTestId('perps-simple-toggle-assets');
    expect(balance.textContent).toBe('$102.50');
    initialAccountValue.accountValue = '0';
    view.rerender(<PerpSimpleLayout />);
    expect(balance.textContent).toBe('$0.00');
    expect(view.getByTestId('PerpSimpleLayout-2').textContent).toBe(
      ETranslations.perp_trade_withdraw,
    );
    initialAccountValue.hasOutcomeBalances = false;
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('PerpSimpleLayout-2')).toBeNull();
    initialAccountValue.accountValue = '-10';
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('PerpSimpleLayout-2')).toBeNull();
  } finally {
    initialAccountValue.accountValue = previous;
    initialAccountValue.hasOutcomeBalances = false;
  }
});

it('requests leverage only for visible orders without a live or retained position', async () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/hooks/usePromiseResult')
  >('@onekeyhq/kit/src/hooks/usePromiseResult');
  online = true;
  usePromiseResult.mockImplementation(actual.usePromiseResult);
  const previousObserver = globalThis.IntersectionObserver;
  const show = new Map<Element, () => void>();
  globalThis.IntersectionObserver = jest.fn(
    (callback: IntersectionObserverCallback) => ({
      observe: (target: Element) =>
        show.set(target, () =>
          callback(
            [
              {
                target,
                isIntersecting: true,
                intersectionRatio: 1,
              } as IntersectionObserverEntry,
            ],
            {} as IntersectionObserver,
          ),
        ),
      disconnect: jest.fn(),
    }),
  ) as unknown as typeof IntersectionObserver;
  ordinaryOrders = [
    order,
    { ...order, oid: 2, coin: 'BTC' },
    { ...order, oid: 3, coin: 'ETH' },
  ];
  try {
    const view = render(<PerpSimpleLayout />);
    expect(show.size).toBe(0);
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
    expect(show.size).toBe(2);
    expect(getOrderDisplayLeverage).not.toHaveBeenCalled();
    const row = view.getByTestId('perps-simple-order-xyz:GOLD');
    const eth = view.getByTestId('perps-simple-order-ETH');
    expect(eth.textContent).toContain('7x');
    resumePositions = { owner: 'account-a', positions: activePositions };
    positionOwner = undefined;
    activePositions = [];
    view.rerender(<PerpSimpleLayout />);
    expect(eth.textContent).not.toContain('7x');
    await act(async () => {
      for (const [target, intersect] of show) {
        if (row.contains(target) || eth.contains(target)) intersect();
      }
    });
    expect(await within(row).findByText('12x')).toBeTruthy();
    expect(getOrderDisplayLeverage).toHaveBeenCalledTimes(1);
    expect(getOrderDisplayLeverage).toHaveBeenCalledWith({
      user: accountA.accountAddress,
      coin: order.coin,
    });

    resumePositions = undefined;
    positionOwner = 'account-a';
    activePositions = [{ position: { coin: 'ETH', leverage: { value: 4 } } }];
    view.rerender(<PerpSimpleLayout />);
    expect(eth.textContent).toContain('4x');
  } finally {
    resumePositions = undefined;
    positionOwner = 'account-a';
    activePositions = [position];
    globalThis.IntersectionObserver = previousObserver;
    online = false;
    ordinaryOrders = [order];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('batches native portfolio rows even when the pager reports a fixed window offset', async () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  const { Dimensions } =
    jest.requireMock<typeof import('react-native')>('react-native');
  const windowSize = jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ width: 400, height: 800, scale: 1, fontScale: 1 });
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/hooks/usePromiseResult')
  >('@onekeyhq/kit/src/hooks/usePromiseResult');
  online = true;
  usePromiseResult.mockImplementation(actual.usePromiseResult);
  let listY = 900;
  const measure = jest.fn(
    (callback: (x: number, y: number, width: number, height: number) => void) =>
      callback(0, listY, 400, 10_000),
  );
  const stack = jest
    .spyOn(mocks['@onekeyhq/components'], 'YStack')
    .mockImplementation(function MeasuredStack(
      props: ComponentProps<typeof Box> & {
        onLayout?: (event: LayoutChangeEvent) => void;
      },
    ) {
      const { onLayout, testID } = props;
      useLayoutEffect(() => {
        if (!testID?.startsWith('perps-simple-order-')) return;
        const index = Number(testID.split('-').at(-1));
        onLayout?.({
          nativeEvent: {
            layout: { x: 0, y: index * 100, width: 400, height: 100 },
          },
        } as LayoutChangeEvent);
      }, [onLayout, testID]);
      return <Box {...props} />;
    });
  Object.defineProperty(HTMLElement.prototype, 'measureInWindow', {
    configurable: true,
    value: measure,
  });
  activePositions = Array.from({ length: 177 }, (_, index) => ({
    position: { ...position.position, coin: `POS-${index}` },
  }));
  const batchSize = 8;
  const allOrders = Array.from({ length: 100 }, (_, index) => ({
    ...order,
    oid: index + 1,
    coin: `COIN-${index}`,
  }));
  ordinaryOrders = allOrders.slice(0, -batchSize);
  getOrderDisplayLeverage.mockClear();
  const originalIdle = globalThis.requestIdleCallback;
  const originalCancel = globalThis.cancelIdleCallback;
  globalThis.requestIdleCallback = (callback) =>
    Number(
      globalThis.setTimeout(
        () => callback({ didTimeout: false, timeRemaining: () => 50 }),
        0,
      ),
    );
  globalThis.cancelIdleCallback = (id) => globalThis.clearTimeout(id);
  try {
    const view = render(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(
      view.getByTestId('perps-simple-positions-tab').textContent,
    ).toContain('177');
    const firstScreen = view.getAllByTestId('position');
    expect(firstScreen).toHaveLength(batchSize);
    // Native pager scrolling can leave measureInWindow unchanged on iOS.
    const finishRows = (total: number) => {
      for (let start = batchSize; start < total; start += batchSize) {
        act(() => {
          jest.advanceTimersByTime(16);
        });
      }
    };
    finishRows(activePositions.length);
    const rows = view.getAllByTestId('position');
    expect(rows).toHaveLength(177);
    expect(rows[0]).toBe(firstScreen[0]);
    renderPosition.mockClear();
    activePositions = activePositions.map(({ position: data }, index) => ({
      position: {
        ...data,
        liquidationPx: index === 1 ? '123' : undefined,
        positionValue: index === 2 ? '200' : undefined,
        leverage: { value: index === 0 ? 5 : data.leverage.value },
      },
    }));
    view.rerender(<PerpSimpleLayout />);
    expect(renderPosition).toHaveBeenCalledTimes(3);
    renderPosition.mockClear();
    activePositions = activePositions.map(({ position: data }, index) => ({
      position: index === 1 ? { ...data, unrealizedPnl: '11' } : data,
    }));
    view.rerender(<PerpSimpleLayout />);
    expect(renderPosition).toHaveBeenCalledTimes(1);
    fireEvent.click(rows[rows.length - 1]);
    expect(pushModal).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({ coin: 'POS-176' }),
      }),
    );
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
    expect(view.queryByTestId('perps-simple-order-COIN-8')).toBeNull();
    // A live update and the next batch can commit with the same number of rows left.
    act(() => {
      jest.advanceTimersByTime(16);
      ordinaryOrders = allOrders;
      startTransition(() => view.rerender(<PerpSimpleLayout />));
    });
    expect(view.getByTestId('perps-simple-order-COIN-15')).toBeTruthy();
    finishRows(ordinaryOrders.length - batchSize);
    expect(view.getByTestId('perps-simple-order-COIN-99')).toBeTruthy();
    measure.mockClear();
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(measure).toHaveBeenCalledTimes(10);
    expect(getOrderDisplayLeverage).not.toHaveBeenCalled();
    listY = 750;
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(getOrderDisplayLeverage).toHaveBeenCalledTimes(1);
    expect(getOrderDisplayLeverage).toHaveBeenCalledWith({
      user: accountA.accountAddress,
      coin: 'COIN-0',
    });
    expect(view.getByTestId('perps-simple-order-COIN-0').textContent).toContain(
      '12x',
    );
    view.unmount();
    measure.mockClear();
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(measure).not.toHaveBeenCalled();
  } finally {
    globalThis.requestIdleCallback = originalIdle;
    globalThis.cancelIdleCallback = originalCancel;
    online = false;
    activePositions = [position];
    ordinaryOrders = [order];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
    Reflect.deleteProperty(HTMLElement.prototype, 'measureInWindow');
    stack.mockRestore();
    windowSize.mockRestore();
    native.restore();
    jest.useRealTimers();
  }
});

it('counts only ordinary perp limits regardless of the position snapshot', () => {
  const tp = {
    ...order,
    coin: 'ETH',
    orderType: 'Take Profit Market',
    isTrigger: true,
    isPositionTpsl: true,
    reduceOnly: true,
  };
  ordinaryOrders = [
    tp,
    { ...tp, oid: 2, isPositionTpsl: false },
    { ...order, oid: 3, isTrigger: true },
    { ...order, oid: 4, isPositionTpsl: true },
    { ...order, oid: 5, coin: '@123' },
    { ...order, oid: 6, orderType: 'Stop Limit' },
  ];
  try {
    const view = render(<PerpSimpleLayout />);
    expect(view.queryByTestId('perps-simple-orders-tab')).toBeNull();
    ordinaryOrders = [...ordinaryOrders, { ...order, oid: 7 }];
    view.rerender(<PerpSimpleLayout />);
    expect(view.getByTestId('perps-simple-orders-tab').textContent).toBe(
      `${ETranslations.perp_open_orders_title}1`,
    );
    activePositions = [];
    view.rerender(<PerpSimpleLayout />);
    expect(view.getByTestId('perps-simple-orders-tab').textContent).toBe(
      `${ETranslations.perp_open_orders_title}1`,
    );
  } finally {
    activePositions = [position];
    ordinaryOrders = [order];
  }
});

it('excludes active and finished TWAPs from both simple order tabs', () => {
  const { SimpleMarketPortfolio } = jest.requireActual<
    typeof import('../components/Simple/SimpleMarketPortfolio')
  >('../components/Simple/SimpleMarketPortfolio');
  const screens = () => (
    <>
      <PerpSimpleLayout />
      <SimpleMarketPortfolio coin="BTC" />
    </>
  );
  ordinaryOrders = [];
  activeTwapOrders = [twap];
  try {
    const view = render(screens());
    const orderTabs = [
      'perps-simple-orders-tab',
      'perps-simple-market-orders-tab',
    ];
    for (const id of orderTabs) {
      expect(view.queryByTestId(id)).toBeNull();
    }
    finishedTwapOrders = [{ ...twap, time: 2, status: { status: 'finished' } }];
    view.rerender(screens());
    for (const id of orderTabs) {
      expect(view.queryByTestId(id)).toBeNull();
    }
  } finally {
    ordinaryOrders = [order];
    activeTwapOrders = [];
    finishedTwapOrders = [];
  }
});

it('recovers an uncached market list on reconnect and reloads it on pull', async () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/hooks/usePromiseResult')
  >('@onekeyhq/kit/src/hooks/usePromiseResult');
  usePromiseResult.mockImplementation(actual.usePromiseResult);
  online = false;
  cachedMarkets = [];
  try {
    const view = render(<PerpSimpleLayout />);
    const page = within(view.getByRole('tabpanel'));
    await page.findByText(ETranslations.global_retry);
    listedMarkets = ['ETH'];
    online = true;
    view.rerender(<PerpSimpleLayout />);
    const ethRow = within(await page.findByTestId('perps-simple-market-ETH'));
    expect(ethRow.getByText('ETH')).toBeTruthy();
    expect(ethRow.queryAllByText('--')).toHaveLength(0);
    expect(
      ethRow.queryAllByText(ETranslations.tray_loading_title),
    ).toHaveLength(0);
    expect(ethRow.getAllByText(pendingQuote)).toHaveLength(3);
    publishQuotes({ markPx: '120', prevDayPx: '100', dayNtlVlm: '500' });
    expect(ethRow.getByText('$120.00')).toBeTruthy();
    expect(ethRow.getByText('+20.00%')).toBeTruthy();
    fireEvent.click(ethRow.getByText('ETH'));
    expect(pushModal).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({ coin: 'ETH' }),
      }),
    );
    listedMarkets = ['SOL'];
    await act(async () => {
      fireEvent.click(page.getByTestId('pull'));
    });
    expect(await view.findByText('SOL')).toBeTruthy();
  } finally {
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

function mockMarketList(names: string[]) {
  const markets = names.map((name, assetId) => ({ name, assetId }));
  usePromiseResult.mockImplementation(
    (_load: unknown, _deps: unknown, options?: { swrKey?: string }) =>
      options?.swrKey?.startsWith('perpsSimpleMarkets')
        ? { result: markets, run: refresh }
        : { run: refresh },
  );
}

it('matches liquidation quotes by full coin name when contract metadata arrives', () => {
  try {
    activePositions = [
      { position: { coin: 'xyz:ETH', leverage: { value: 3 } } },
    ];
    mockMarketList(['ETH']);
    const view = render(<PerpSimpleLayout />);
    expect(renderPosition).toHaveBeenLastCalledWith(undefined);
    mockMarketList(['ETH', 'xyz:ETH']);
    view.rerender(<PerpSimpleLayout />);
    expect(renderPosition).toHaveBeenLastCalledWith(1);
  } finally {
    activePositions = [position];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('reuses unchanged markets after a refresh and still handles new quotes', () => {
  try {
    mockMarketList(['BTC']);
    publishQuotes({ markPx: '51' });
    const view = render(<PerpSimpleLayout />);
    expect(view.getByText('$51.00')).toBeTruthy();
    jest.mocked(getSimpleMarketQuote).mockClear();

    mockMarketList(['BTC']);
    view.rerender(<PerpSimpleLayout />);
    expect(getSimpleMarketQuote).not.toHaveBeenCalled();

    publishQuotes({ markPx: '52' });
    expect(view.getByText('$52.00')).toBeTruthy();
  } finally {
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('shares the 1D request started by a market press with the opening line chart', async () => {
  const pending = Promise.withResolvers<IMarketTokenKLineResponse>();
  fetchCandles.mockClear().mockReturnValueOnce(pending.promise);
  mockMarketList(['SUI']);
  try {
    const home = render(<PerpSimpleLayout />);
    await act(async () => {
      fireEvent.click(home.getByTestId('perps-simple-market-SUI'));
    });
    expect(fetchCandles).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'SUI', interval: '5m' }),
    );
    home.unmount();

    const { SimpleMarketChart } = jest.requireActual<
      typeof import('../components/Simple/SimpleMarketChart')
    >('../components/Simple/SimpleMarketChart');
    online = true;
    usePromiseResult.mockImplementation(
      jest.requireActual<
        typeof import('@onekeyhq/kit/src/hooks/usePromiseResult')
      >('@onekeyhq/kit/src/hooks/usePromiseResult').usePromiseResult,
    );
    const detail = render(<SimpleMarketChart coin="SUI" active />);
    const t = Math.floor(Date.now() / 1000) - 60;
    await act(async () =>
      pending.resolve({
        points: [{ t, o: 4, h: 4, l: 4, c: 4, v: 1 }],
        total: 1,
      }),
    );
    expect(detail.getByText('4')).toBeTruthy();
    expect(detail.queryByTestId('perps-simple-chart-loading')).toBeNull();
    expect(fetchCandles).toHaveBeenCalledTimes(1);
  } finally {
    online = false;
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('opens a contract beside the list on iPad landscape', () => {
  useInPagePane.mockReturnValue('primary');
  getIsInPageTwoColumn.mockReturnValue(true);
  mockMarketList(['SOL']);
  pushModal.mockClear();
  push.mockClear();
  try {
    const view = render(<PerpSimpleLayout />);
    fireEvent.click(view.getByTestId('perps-simple-market-SOL'));
    expect(navigateRoot).toHaveBeenCalledWith(
      ERootRoutes.Main,
      expect.objectContaining({
        screen: ETabRoutes.Perp,
        params: expect.objectContaining({
          screen: EModalPerpRoutes.MobilePerpSimpleMarket,
          params: expect.objectContaining({ coin: 'SOL' }),
        }),
      }),
    );
    expect(push).not.toHaveBeenCalled();
    expect(pushModal).not.toHaveBeenCalled();
  } finally {
    useInPagePane.mockReturnValue(undefined);
    getIsInPageTwoColumn.mockReturnValue(false);
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('shows only ready quote fields and preserves confirmed zero volume and change', () => {
  mockMarketList(['BTC']);
  try {
    publishQuotes({ markPx: '51' });
    const view = render(<PerpSimpleLayout />);
    const row = within(view.getByTestId('perps-simple-market-BTC'));
    expect(row.getByText('$51.00')).toBeTruthy();
    expect(row.getAllByText(pendingQuote)).toHaveLength(2);
    publishQuotes({ markPx: '51', dayNtlVlm: '0', prevDayPx: '51' });
    expect(row.getByText('$0')).toBeTruthy();
    expect(row.getByText('+0.00%')).toBeTruthy();
    expect(row.queryByText(pendingQuote)).toBeNull();
    publishQuotes({ markPx: '51', dayNtlVlm: '0', prevDayPx: '0' });
    expect(row.getByText('--')).toBeTruthy();
    expect(row.queryByText(pendingQuote)).toBeNull();
  } finally {
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('skips native quotes when Market goes straight through the tab to a detail', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  mockMarketList(['BTC']);
  homeFocused = false;
  try {
    const view = render(<PerpSimpleLayout />);
    const pager = () => view.queryByTestId('perps-simple-market-pager');
    expect(pager()).toBeNull();
    expect(view.queryByTestId('perps-simple-home-preview')).toBeNull();
    homeFocused = true;
    view.rerender(<PerpSimpleLayout />);
    homeFocused = false;
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(32);
    });
    expect(pager()).toBeNull();
    homeFocused = true;
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(16);
    });
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(view.getByTestId('perps-simple-market-BTC')).toBeTruthy();
    const shown = pager();
    expect(shown).toBeTruthy();
    homeFocused = false;
    view.rerender(<PerpSimpleLayout />);
    expect(pager()).toBe(shown);
    view.unmount();
  } finally {
    homeFocused = true;
    native.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('resumes pending quote fields when the home regains focus', () => {
  mockMarketList(['BTC']);
  homeFocused = false;
  try {
    const view = render(<PerpSimpleLayout />);
    const row = within(view.getByTestId('perps-simple-market-BTC'));
    expect(row.queryByText(pendingQuote)).toBeNull();
    expect(row.getAllByText('--')).toHaveLength(3);
    homeFocused = true;
    view.rerender(<PerpSimpleLayout />);
    expect(row.getAllByText(pendingQuote)).toHaveLength(3);
  } finally {
    homeFocused = true;
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('keeps the last quote on a retained category and reads the latest one on return', () => {
  mockMarketList(['BTC', 'ETH']);
  tabs = [{ tabId: 'majors', name: 'Majors', tokens: ['ETH'] }];
  try {
    publishQuotes({ markPx: '100' }, { markPx: '200' });
    const view = render(<PerpSimpleLayout />);
    const all = within(view.getByRole('tabpanel'));
    const btc = within(all.getByTestId('perps-simple-market-BTC'));
    expect(btc.getByText('$100.00')).toBeTruthy();
    fireEvent.click(view.getByTestId('category-majors'));
    const majors = within(view.getByRole('tabpanel'));
    const eth = within(majors.getByTestId('perps-simple-market-ETH'));
    expect(majors.queryByTestId('perps-simple-market-BTC')).toBeNull();
    publishQuotes({ markPx: '125' }, { markPx: '250' });
    expect(eth.getByText('$250.00')).toBeTruthy();
    expect(btc.getByText('$100.00')).toBeTruthy();
    fireEvent.click(view.getByTestId('category-perps'));
    expect(
      within(view.getByRole('tabpanel')).getByText('$125.00'),
    ).toBeTruthy();
  } finally {
    tabs = [];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('keeps the preview until all native sizes are measured, then builds the selected market first', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  mockMarketList(['BTC', 'ETH']);
  tabs = [{ tabId: 'majors', name: 'Majors', tokens: ['ETH'] }];
  let slots: IMeasuredSlot['onLayout'][] = [];
  measureSlots = (next) => {
    slots = next;
  };
  try {
    const view = render(<PerpSimpleLayout />);
    const preview = view.getByTestId('perps-simple-home-preview');
    const pagerId = 'perps-simple-market-pager';
    expect(view.queryByTestId(pagerId)).toBeNull();
    expect(view.queryByTestId('spinner')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(16);
    });
    const pager = view.getByTestId(pagerId);
    const majors = view.getByTestId('perps-simple-market-list-majors');
    for (const measure of slots) {
      act(() => measure(layoutEvent(0)));
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(pager.style.opacity).toBe('0');
      expect(pager.getAttribute('aria-hidden')).toBe('true');
      expect(pager.getAttribute('data-pointer-events')).toBe('none');
      expect(view.getByTestId('perps-simple-home-preview')).toBe(preview);
      expect(view.queryByTestId('spinner')).toBeNull();
      expect(view.queryByText('BTC')).toBeNull();
      expect(view.queryByText('ETH')).toBeNull();
      act(() => measure(layoutEvent()));
    }
    expect(view.queryByTestId('perps-simple-home-preview')).toBeNull();
    expect(pager.style.opacity).toBe('');
    expect(pager.getAttribute('data-pointer-events')).toBe('auto');
    expect(view.queryByText('BTC')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(within(view.getByRole('tabpanel')).getByText('BTC')).toBeTruthy();
    expect(within(majors).queryByText('ETH')).toBeNull();
    expect(within(majors).queryByText(ETranslations.global_no_data)).toBeNull();
    publishQuotes({ markPx: '100' }, { markPx: '250' });
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(view.getByTestId('perps-simple-market-list-majors')).toBe(majors);
    expect(within(majors).getByText('$250.00')).toBeTruthy();
  } finally {
    measureSlots = undefined;
    tabs = [];
    native.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('starts with the selected category even when markets arrive many frames after reveal', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  tabs = [{ tabId: 'majors', name: 'Majors', tokens: ['ETH'] }];
  try {
    const view = render(<PerpSimpleLayout />);
    const frame = () =>
      act(() => {
        jest.advanceTimersByTime(16);
      });
    for (let i = 0; i < 6; i += 1) frame();
    mockMarketList(['BTC', 'ETH']);
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByText('ETH')).toBeNull();
    frame();
    expect(within(view.getByRole('tabpanel')).getByText('BTC')).toBeTruthy();
    const majors = within(view.getByTestId('perps-simple-market-list-majors'));
    expect(majors.queryByText('ETH')).toBeNull();
    frame();
    expect(majors.getByText('ETH')).toBeTruthy();
  } finally {
    tabs = [];
    native.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('mounts on All when a new category moves it before the first native frame', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  mockMarketList(['BTC']);
  tabs = null;
  try {
    const view = render(<PerpSimpleLayout />);
    tabs = [{ tabId: 'hot', name: 'Hot', tokens: ['BTC'] }];
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('perps-simple-market-pager')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(
      within(view.getByRole('tabpanel')).getByTestId(
        'perps-simple-market-list-perps',
      ),
    ).toBeTruthy();
  } finally {
    tabs = [];
    native.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('previews the latest partial quote on the neighboring page when a swipe begins', () => {
  mockMarketList(['ETH']);
  tabs = [{ tabId: 'majors', name: 'Majors', tokens: ['ETH'] }];
  try {
    const view = render(<PerpSimpleLayout />);
    const majors = within(view.getByTestId('perps-simple-market-list-majors'));
    const eth = within(majors.getByTestId('perps-simple-market-ETH'));
    publishQuotes({ markPx: '250' });
    expect(eth.getAllByText('--')).toHaveLength(3);
    fireEvent.touchStart(view.getByTestId('perps-simple-market-pager'));
    expect(eth.getByText('$250.00')).toBeTruthy();
    expect(eth.getAllByText(pendingQuote)).toHaveLength(2);
    expect(
      within(view.getByRole('tabpanel')).getByTestId(
        'perps-simple-market-list-perps',
      ),
    ).toBeTruthy();
  } finally {
    tabs = [];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('keeps the rendered All rows during early category switches on native', () => {
  jest.useFakeTimers();
  const native = jest.replaceProperty(platformEnv, 'isNative', true);
  mockMarketList(['BTC', 'ETH']);
  tabs = [{ tabId: 'majors', name: 'Majors', tokens: ['ETH'] }];
  try {
    const view = render(<PerpSimpleLayout />);
    const frame = () =>
      act(() => {
        jest.advanceTimersByTime(16);
      });
    frame();
    frame();
    const all = within(view.getByTestId('perps-simple-market-list-perps'));
    const btc = all.getByText('BTC');
    fireEvent.click(view.getByTestId('category-majors'));
    expect(all.getByText('BTC')).toBe(btc);
    fireEvent.click(view.getByTestId('category-perps'));
    expect(within(view.getByRole('tabpanel')).getByText('BTC')).toBe(btc);
  } finally {
    tabs = [];
    native.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it.each(['never', 'before', 'before and after', 'after Favorites', 'swiped'])(
  'keeps All visible when iOS inserts Hot and New (interaction: %s)',
  (tapped) => {
    jest.useFakeTimers();
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    mockMarketList(['BTC', 'ETH']);
    tabs = null;
    try {
      const view = render(<PerpSimpleLayout />);
      const active = () => within(view.getByRole('tabpanel'));
      expect(active().getByText('BTC')).toBeTruthy();
      const pager = view.getByTestId('perps-simple-market-pager');
      const tapAll = () => fireEvent.click(view.getByTestId('category-perps'));
      if (tapped === 'after Favorites') {
        fireEvent.click(view.getByTestId('category-favorites'));
        expect(
          active().getByTestId('perps-simple-market-list-favorites'),
        ).toBeTruthy();
      }
      if (tapped === 'swiped') {
        fireEvent.touchStart(pager);
        fireEvent.touchEnd(pager);
        fireEvent.touchStart(pager);
        fireEvent.touchEnd(pager, { changedTouches: [{ clientX: 12 }] });
      } else if (tapped !== 'never') tapAll();
      tabs = [
        { tabId: 'hot', name: 'Hot', tokens: ['ETH'] },
        { tabId: 'newList', name: 'New', tokens: ['ETH'] },
      ];
      view.rerender(<PerpSimpleLayout />);
      if (tapped === 'before and after') tapAll();
      // No frame of Hot or a blank page before native layout catches up.
      expect(
        active().getByTestId('perps-simple-market-list-perps'),
      ).toBeTruthy();
      expect(view.getByTestId('perps-simple-market-pager')).toBe(pager);
      expect(view.getByRole('button', { pressed: true })).toBe(
        view.getByTestId('category-perps'),
      );
      fireEvent.click(view.getByText('Hot'));
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(active().getByTestId('perps-simple-market-list-hot')).toBeTruthy();
      tabs = [{ ...tabs[0], tokens: ['BTC'] }, tabs[1]];
      view.rerender(<PerpSimpleLayout />);
      expect(active().getByText('BTC')).toBeTruthy();
      expect(view.getByTestId('perps-simple-market-pager')).toBe(pager);
    } finally {
      tabs = [];
      ios.restore();
      jest.useRealTimers();
      usePromiseResult.mockReset().mockReturnValue({ run: refresh });
    }
  },
);

it.each([
  ['favorites', false],
  ['hot', true],
])(
  'shows %s when iOS inserts categories during a swipe (tapped Hot: %s)',
  (expected, tapHot) => {
    jest.useFakeTimers();
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    mockMarketList(['BTC', 'ETH']);
    tabs = null;
    try {
      const view = render(<PerpSimpleLayout />);
      const pager = view.getByTestId('perps-simple-market-pager');
      fireEvent.touchStart(pager);
      tabs = [{ tabId: 'hot', name: 'Hot', tokens: ['ETH'] }];
      view.rerender(<PerpSimpleLayout />);
      act(() => {
        jest.advanceTimersByTime(16);
      });
      if (tapHot) fireEvent.click(view.getByText('Hot'));
      fireEvent.touchEnd(pager);
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(view.getByRole('button', { pressed: true })).toBe(
        view.getByTestId(`category-${expected}`),
      );
      expect(
        within(view.getByRole('tabpanel')).getByTestId(
          `perps-simple-market-list-${expected}`,
        ),
      ).toBeTruthy();
    } finally {
      tabs = [];
      ios.restore();
      jest.useRealTimers();
      usePromiseResult.mockReset().mockReturnValue({ run: refresh });
    }
  },
);

it.each([null, []])(
  'does not feed swipes back into iOS initialPage with server tabs %j',
  (serverTabs) => {
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    mockMarketList(['BTC']);
    tabs = serverTabs;
    try {
      const view = render(<PerpSimpleLayout />);
      const pager = view.getByTestId('perps-simple-market-pager');
      expect(pager.dataset.initialPage).toBe('1');
      fireEvent.touchStart(pager);
      fireEvent.touchEnd(pager);
      expect(
        within(view.getByRole('tabpanel')).getByTestId(
          'perps-simple-market-list-favorites',
        ),
      ).toBeTruthy();
      expect(pager.dataset.initialPage).toBe('1');
      fireEvent.touchStart(pager);
      fireEvent.touchEnd(pager, { changedTouches: [{ clientX: 12 }] });
      expect(within(view.getByRole('tabpanel')).getByText('BTC')).toBeTruthy();
    } finally {
      tabs = [];
      ios.restore();
      usePromiseResult.mockReset().mockReturnValue({ run: refresh });
    }
  },
);

it.each([
  ['insert', 'perps'],
  ['insert and drag again', 'perps'],
  ['tap while dragging', 'favorites'],
  ['tap and drag again', 'perps'],
  ['tap between two insertions', 'hot'],
])('honors the last iOS gesture before idle (%s)', (interaction, expected) => {
  jest.useFakeTimers();
  const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  mockMarketList(['BTC', 'ETH']);
  tabs = null;
  try {
    const view = render(<PerpSimpleLayout />);
    const pager = view.getByTestId('perps-simple-market-pager');
    fireEvent.click(view.getByTestId('category-favorites'));
    fireEvent.touchStart(pager);
    const hot = { tabId: 'hot', name: 'Hot', tokens: ['ETH'] };
    if (
      interaction === 'tap while dragging' ||
      interaction === 'tap and drag again'
    ) {
      fireEvent.click(view.getByTestId('category-favorites'));
      if (interaction === 'tap and drag again') fireEvent.touchStart(pager);
    } else {
      tabs = [hot];
      view.rerender(<PerpSimpleLayout />);
      if (interaction === 'insert') {
        expect(
          view
            .getByTestId('category-perps')
            .getAttribute('data-progress-index'),
        ).toBe('1');
        expect(
          view.getByTestId('category-hot').getAttribute('data-progress-index'),
        ).toBe('-1');
      }
      if (interaction === 'insert and drag again') fireEvent.touchStart(pager);
      if (interaction === 'tap between two insertions') {
        fireEvent.click(view.getByTestId('category-hot'));
        tabs = [hot, { tabId: 'newList', name: 'New', tokens: ['BTC'] }];
        view.rerender(<PerpSimpleLayout />);
      }
    }
    fireEvent.touchEnd(pager, { changedTouches: [{ clientX: 12 }] });
    if (interaction === 'insert' || interaction === 'insert and drag again') {
      expect(
        view.getByTestId('category-perps').getAttribute('data-progress-index'),
      ).toBe('2');
      // Rebuilding the slots must not expose Hot at the old All index.
      expect(
        within(view.getByRole('tabpanel')).getByTestId(
          'perps-simple-market-list-perps',
        ),
      ).toBeTruthy();
    }
    act(() => {
      jest.advanceTimersByTime(48);
    });
    expect(view.getByRole('button', { pressed: true })).toBe(
      view.getByTestId(`category-${expected}`),
    );
    const active = within(view.getByRole('tabpanel'));
    expect(
      active.getByTestId(`perps-simple-market-list-${expected}`),
    ).toBeTruthy();
    if (expected === 'perps') expect(active.getByText('BTC')).toBeTruthy();
  } finally {
    tabs = [];
    ios.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('keeps a deferred Favorites tap when Hot arrives between idle and the next frame', () => {
  jest.useFakeTimers();
  const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  mockMarketList(['BTC', 'ETH']);
  tabs = null;
  try {
    const view = render(<PerpSimpleLayout />);
    const pager = view.getByTestId('perps-simple-market-pager');
    fireEvent.touchStart(pager);
    fireEvent.click(view.getByTestId('category-favorites'));
    fireEvent.touchEnd(pager);
    tabs = [{ tabId: 'hot', name: 'Hot', tokens: ['ETH'] }];
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(48);
    });
    expect(view.getByRole('button', { pressed: true })).toBe(
      view.getByTestId('category-favorites'),
    );
    expect(
      within(view.getByRole('tabpanel')).getByTestId(
        'perps-simple-market-list-favorites',
      ),
    ).toBeTruthy();
  } finally {
    tabs = [];
    ios.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('recovers a second iOS insertion after an early layout and a reorder without layout', () => {
  jest.useFakeTimers();
  const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  mockMarketList(['BTC', 'ETH']);
  const majors = { tabId: 'majors', name: 'Majors', tokens: ['BTC'] };
  const metals = { tabId: 'metals', name: 'Metals', tokens: ['ETH'] };
  const hot = { tabId: 'hot', name: 'Hot', tokens: ['ETH'] };
  tabs = [majors, metals];
  try {
    const view = render(<PerpSimpleLayout />);
    const active = () => within(view.getByRole('tabpanel'));
    fireEvent.click(view.getByTestId('category-metals'));
    tabs = [hot, majors, metals];
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(48);
    });
    expect(
      active().getByTestId('perps-simple-market-list-metals'),
    ).toBeTruthy();
    dropNextPageCommand = true;
    tabs = [hot, metals, majors];
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(48);
    });
    expect(
      active().getByTestId('perps-simple-market-list-metals'),
    ).toBeTruthy();
    expect(view.getByRole('button', { pressed: true })).toBe(
      view.getByTestId('category-metals'),
    );
  } finally {
    dropNextPageCommand = false;
    tabs = [];
    ios.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('respects a newer selection when iOS reorders and then removes categories', () => {
  jest.useFakeTimers();
  const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  mockMarketList(['BTC', 'ETH']);
  const majors = { tabId: 'majors', name: 'Majors', tokens: ['BTC'] };
  const metals = { tabId: 'metals', name: 'Metals', tokens: ['ETH'] };
  tabs = [majors, metals];
  try {
    const view = render(<PerpSimpleLayout />);
    const active = () => within(view.getByRole('tabpanel'));
    fireEvent.click(view.getByTestId('category-majors'));
    tabs = [metals, majors];
    view.rerender(<PerpSimpleLayout />);
    expect(active().getByText('BTC')).toBeTruthy();
    fireEvent.click(view.getByTestId('category-metals'));
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(
      active().getByTestId('perps-simple-market-list-metals'),
    ).toBeTruthy();
    tabs = [majors];
    view.rerender(<PerpSimpleLayout />);
    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(active().getByTestId('perps-simple-market-list-perps')).toBeTruthy();
  } finally {
    tabs = [];
    ios.restore();
    jest.useRealTimers();
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('indicates pending categories on a new profile and allows selection when resolved', () => {
  mockMarketList(['BTC', 'xyz:NVDA']);
  tabs = null;
  try {
    const view = render(<PerpSimpleLayout />);
    expect(view.getByTestId('perps-simple-categories-loading')).toBeTruthy();
    tabs = [];
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByTestId('perps-simple-categories-loading')).toBeNull();
    expect(view.getByTestId('category-perps')).toBeTruthy();
    tabs = [{ tabId: 'stocks', name: 'Stocks', tokens: ['xyz:NVDA'] }];
    view.rerender(<PerpSimpleLayout />);
    expect(view.getByTestId('perps-simple-market-BTC')).toBeTruthy();
    fireEvent.click(view.getByText('Stocks'));
    const stocks = within(view.getByRole('tabpanel'));
    expect(stocks.queryByTestId('perps-simple-market-BTC')).toBeNull();
    expect(stocks.getByTestId('perps-simple-market-xyz:NVDA')).toBeTruthy();
  } finally {
    tabs = [];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('keeps both balances loading until the selected wallet has a Perps account result', () => {
  activeAccount = { accountAddress: null, accountId: null };
  try {
    const view = render(<PerpSimpleLayout />);
    const total = within(view.getByTestId('perps-simple-toggle-assets'));
    const available = within(
      view.getByTestId('perps-simple-available-balance'),
    );
    expect(total.getByRole('progressbar')).toBeTruthy();
    expect(available.getByRole('progressbar')).toBeTruthy();

    savedDisplayEntry = {
      account: accountA,
      hasOutcomeBalances: false,
      accountValue: '95',
    };
    summaryReady = false;
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$95.00')).toBeTruthy();
    activeAccount = {
      ...activeAccount,
      unavailableForAccountId: walletA.account.id,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('--')).toBeTruthy();
    expect(available.getByText('--')).toBeTruthy();

    activeAccount = accountA;
    summaryReady = true;
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$500.00')).toBeTruthy();
    expect(available.getByText('$90.00')).toBeTruthy();
  } finally {
    activeAccount = accountA;
    summaryReady = true;
    savedDisplayEntry = undefined;
  }
});

it('holds pending totals while showing confirmed available USDC and zero balances', () => {
  try {
    computedValue = {
      isLoading: true,
      accountValue: '100',
      availableUsdc: '88',
    };
    const view = render(<PerpSimpleLayout />);
    const total = within(view.getByTestId('perps-simple-toggle-assets'));
    expect(total.queryByText('$100.00')).toBeNull();
    expect(total.getByRole('progressbar')).toBeTruthy();
    expect(view.getByText('$88.00')).toBeTruthy();
    computedValue = {
      isLoading: false,
      accountValue: '112',
      availableUsdc: '88',
    };
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$112.00')).toBeTruthy();
    computedValue = { isLoading: false, accountValue: '112' };
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$112.00')).toBeTruthy();
    expect(
      within(view.getByTestId('perps-simple-available-balance')).getByRole(
        'progressbar',
      ),
    ).toBeTruthy();
    computedValue = { isLoading: false, accountValue: '0', availableUsdc: '0' };
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$0.00')).toBeTruthy();
    expect(view.getAllByText('$0.00')).toHaveLength(2);
  } finally {
    computedValue = initialAccountValue;
  }
});

it('keeps the saved total until the live balance is ready', () => {
  try {
    savedDisplayEntry = {
      account: { accountAddress: 'account-a' },
      hasOutcomeBalances: false,
      accountValue: '95',
    };
    computedValue = { isLoading: true };
    const view = render(<PerpSimpleLayout />);
    const total = within(view.getByTestId('perps-simple-toggle-assets'));
    expect(total.getByText('$95.00')).toBeTruthy();
    expect(total.queryByRole('progressbar')).toBeNull();
    computedValue = { isLoading: false, accountValue: '112' };
    summaryReady = false;
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$95.00')).toBeTruthy();
    summaryReady = true;
    view.rerender(<PerpSimpleLayout />);
    expect(total.getByText('$112.00')).toBeTruthy();
  } finally {
    summaryReady = true;
    savedDisplayEntry = undefined;
    computedValue = initialAccountValue;
  }
});

it("shows a connected wallet's saved total before perps selects its address", () => {
  const externalId = 'external--60--test-connection';
  activeAccount = { accountId: null, accountAddress: null };
  savedDisplayEntry = {
    account: { accountAddress: '0xaaa' },
    hasOutcomeBalances: false,
    accountValue: '95',
  };
  selectedWallet = {
    account: { id: externalId, address: '0xaaa' },
    ready: true,
  };
  computedValue = { isLoading: true };
  try {
    const view = render(<PerpSimpleLayout />);
    const total = within(view.getByTestId('perps-simple-toggle-assets'));
    expect(total.getByText('$95.00')).toBeTruthy();
    selectedWallet = {
      account: { id: externalId, address: '0xbbb' },
      ready: true,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(total.queryByText('$95.00')).toBeNull();
  } finally {
    selectedWallet = walletA;
    savedDisplayEntry = undefined;
    activeAccount = accountA;
    computedValue = initialAccountValue;
  }
});

it('removes the previous balance when an external account changes address before perps catches up', () => {
  const externalId = 'external--60--test-connection';
  activeAccount = { accountId: externalId, accountAddress: '0xaaa' };
  savedDisplayEntry = {
    account: { accountAddress: '0xaaa' },
    hasOutcomeBalances: false,
    accountValue: '95',
  };
  selectedWallet = {
    account: { id: externalId, address: '0xaaa' },
    ready: true,
  };
  try {
    const view = render(<PerpSimpleLayout />);
    expect(view.getByText('$500.00')).toBeTruthy();
    selectedWallet = {
      account: { id: externalId, address: '0xbbb' },
      ready: true,
    };
    view.rerender(<PerpSimpleLayout />);
    expect(view.queryByText('$500.00')).toBeNull();
    expect(view.queryByText('$90.00')).toBeNull();
    expect(view.queryByText('$95.00')).toBeNull();
    expect(
      within(view.getByTestId('perps-simple-toggle-assets')).getByRole(
        'progressbar',
      ),
    ).toBeTruthy();
    activeAccount = { accountId: externalId, accountAddress: '0xbbb' };
    computedValue = {
      isLoading: false,
      accountValue: '35',
      availableUsdc: '25',
    };
    view.rerender(<PerpSimpleLayout />);
    expect(view.getByText('$35.00')).toBeTruthy();
    expect(view.getByText('$25.00')).toBeTruthy();
  } finally {
    selectedWallet = walletA;
    savedDisplayEntry = undefined;
    activeAccount = accountA;
    computedValue = initialAccountValue;
  }
});
