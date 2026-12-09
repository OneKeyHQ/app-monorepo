/** @jest-environment jsdom */

import { Children, useLayoutEffect } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode, Ref } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  within,
} from '@testing-library/react';

import type { NativePerpsMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITokenSelectorFavoriteOrderEntry } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';

import type { LayoutChangeEvent } from 'react-native';

const pushModal = jest.fn();
const navigation = { pushModal, isFocused: () => true };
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
let listedMarkets: string[] = [];
let cachedMarkets: string[] = [];
let quoteContexts: {
  markPx: string;
  prevDayPx: string;
  dayNtlVlm: string;
}[][] = [];

const position = { position: { coin: 'ETH', leverage: { value: 7 } } };
const activePositions = [position];
const getOrderDisplayLeverage = jest.fn(async () => 12);
const order = {
  oid: 1,
  coin: 'xyz:GOLD',
  side: 'B',
  orderType: 'Limit',
  sz: '1',
  limitPx: '10',
};
const accountA = { accountAddress: 'account-a', accountId: 'wallet-a' };
const walletA = { account: { id: 'wallet-a' }, ready: true };
const initialAccountValue = {
  accountValue: '500',
  withdrawable: '90',
  availableUsdc: '90',
  hasOutcomeBalances: false,
};
let hideValue = false;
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
const mocks = {
  'react-intl': {
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
  },
  '@react-navigation/core': {
    useIsFocused: () => true,
    useNavigation: () => navigation,
  },
  '@onekeyhq/components': {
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
    Skeleton: Empty,
    SkeletonContainer: ({
      isLoading,
      children,
    }: PropsWithChildren<{ isLoading: boolean }>) =>
      isLoading ? null : children,
    Spinner: Empty,
    XStack: Box,
    YStack: Box,
    useTheme: () => ({
      bgAccent: { val: 'green' },
      bgSubdued: { val: '#fafafa' },
      bgApp: { val: '#fff' },
    }),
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
    usePerpsActivePositionAtom: () => [
      { accountAddress: 'account-a', activePositions },
    ],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms': {
    useSimpleMarketAssetCtxs: () => quoteContexts,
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
    perpsFavoritesOrderPersistAtom: { set: setFavoritesOrder },
    useSettingsValuePersistAtom: () => [{ hideValue }],
    usePerpsActiveAccountAtom: () => [accountA],
    usePerpsAccountLoadingInfoAtom: () => [{ selectAccountLoading: false }],
    usePerpsComputedAccountValueAtom: () => [initialAccountValue],
    usePerpsAccountDisplaySnapshotAtom: () => [{ entries: {} }],
    getPerpsAccountDisplaySnapshotEntry: () => undefined,
    EJotaiContextStoreNames: { marketWatchListV2: 'marketWatchListV2' },
    usePerpTokenSelectorTabsAtom: () => [[]],
  },
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms': {
    useActiveAccount: () => ({ activeAccount: walletA }),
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
  '../hooks/usePerpsAssetCtx': { usePerpsAssetCtx: () => ({}) },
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
    SimpleMarketCategories: Empty,
  },
  'react-native': {
    ...jest.requireActual<typeof import('react-native')>('react-native'),
    View: Box,
  },
  'react-native-pager-view': {
    ScrollEdgeEffect: { Hard: 'hard' },
    CollapsiblePagerView: ({
      header,
      children,
      initialPage,
    }: PropsWithChildren<{ header: ReactNode; initialPage: number }>) => (
      <>
        {header}
        {Children.toArray(children)[initialPage]}
      </>
    ),
  },
  'react-native-reanimated': {
    __esModule: true,
    default: { createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (value: number) => ({ value }),
    useEvent: () => undefined,
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': { useThemeVariant: () => 'light' },
  '@onekeyhq/kit/src/components/NativePerpsMarketList': {
    NativePerpsMarketList: ({
      tokens,
      listEmpty,
      onOpen,
      onRefresh,
    }: ComponentProps<typeof NativePerpsMarketList>) => (
      <>
        <Box testID="pull" onPress={onRefresh} />
        {tokens.length
          ? tokens.map((token) => (
              <Box
                key={token.name}
                testID={token.testID}
                onPress={() => onOpen(token.name)}
              >
                <span>{token.displayName}</span>
                <span>{token.markPrice ?? '--'}</span>
                <span>{token.volume24h ?? '--'}</span>
                <span>{token.change24hPercent ?? '--'}</span>
              </Box>
            ))
          : listEmpty}
      </>
    ),
  },
  '../components/Simple/SimpleNetworkAlert': { SimpleNetworkAlert: Empty },
  '../components/Simple/SimplePositionCard': {
    SimplePositionSummary: ({ onPress }: { onPress: () => void }) => (
      <Box testID="position" onPress={onPress} />
    ),
  },
  '../components/Simple/SimpleTwapEntry': { SimpleTwapEntry: Empty },
  '../components/Simple/SimpleValue': {
    SimpleValue: ({ value }: { value: string }) => (
      <span data-testid="available-usdc">{value}</span>
    ),
  },
};
Object.entries(mocks).forEach(([path, exports]) =>
  jest.doMock(path, () => exports),
);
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

it('masks the account balance when privacy is enabled', () => {
  const view = render(<PerpSimpleLayout />);
  const balance = view.getByTestId('perps-simple-toggle-assets');
  expect(balance.textContent).toBe('$500.00');
  hideValue = true;
  try {
    view.rerender(<PerpSimpleLayout />);
    expect(balance.textContent).toBe('****');
  } finally {
    hideValue = false;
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

it('requests missing leverage only when an order on the selected tab is visible', async () => {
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
  ordinaryOrders = [order, { ...order, oid: 2, coin: 'BTC' }];
  try {
    const view = render(<PerpSimpleLayout />);
    expect(show.size).toBe(0);
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
    expect(show.size).toBe(2);
    expect(getOrderDisplayLeverage).not.toHaveBeenCalled();
    const row = view.getByTestId('perps-simple-order-xyz:GOLD');
    await act(async () => {
      for (const [target, intersect] of show) {
        if (row.contains(target)) intersect();
      }
    });
    expect(await within(row).findByText('12x')).toBeTruthy();
    expect(getOrderDisplayLeverage).toHaveBeenCalledTimes(1);
    expect(getOrderDisplayLeverage).toHaveBeenCalledWith({
      user: accountA.accountAddress,
      coin: order.coin,
    });
  } finally {
    globalThis.IntersectionObserver = previousObserver;
    online = false;
    ordinaryOrders = [order];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});

it('measures one native order list while stationary and loads leverage after scrolling', async () => {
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
  ordinaryOrders = Array.from({ length: 100 }, (_, index) => ({
    ...order,
    oid: index + 1,
    coin: `COIN-${index}`,
  }));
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
    fireEvent.click(view.getByTestId('perps-simple-orders-tab'));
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
    ordinaryOrders = [order];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
    Reflect.deleteProperty(HTMLElement.prototype, 'measureInWindow');
    stack.mockRestore();
    windowSize.mockRestore();
    native.restore();
    jest.useRealTimers();
  }
});

it('removes a finished TWAP from home and market detail before the active snapshot changes', () => {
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
      expect(view.getByTestId(id).textContent).toBe(
        `${ETranslations.perp_open_orders_title}1`,
      );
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
    await view.findByText(ETranslations.global_retry);
    listedMarkets = ['ETH'];
    online = true;
    view.rerender(<PerpSimpleLayout />);
    const ethRow = within(await view.findByTestId('perps-simple-market-ETH'));
    expect(ethRow.getByText('ETH')).toBeTruthy();
    expect(ethRow.getAllByText('--')).toHaveLength(3);
    quoteContexts = [[{ markPx: '120', prevDayPx: '100', dayNtlVlm: '500' }]];
    view.rerender(<PerpSimpleLayout />);
    expect(ethRow.getByText('120')).toBeTruthy();
    expect(ethRow.getByText('20')).toBeTruthy();
    fireEvent.click(ethRow.getByText('ETH'));
    expect(pushModal).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({ coin: 'ETH' }),
      }),
    );
    listedMarkets = ['SOL'];
    await act(async () => {
      fireEvent.click(view.getByTestId('pull'));
    });
    expect(await view.findByText('SOL')).toBeTruthy();
  } finally {
    quoteContexts = [];
    usePromiseResult.mockReset().mockReturnValue({ run: refresh });
  }
});
