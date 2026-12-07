/** @jest-environment jsdom */

import { Children } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, within } from '@testing-library/react';

import type { NativePerpsMarketList } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketNativeList/MobileMarketNativeLists';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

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
  isAccountValuePartial: false,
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
  disabled,
  onPress,
  testID,
}: PropsWithChildren<{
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
    <div data-testid={testID}>{children}</div>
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
      serviceHyperliquid: {
        getPortfolioHistory: async () => [],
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
      { accountAddress: 'account-a', activePositions: [position] },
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
  '../hooks/usePerpsFavorites': {
    usePerpsFavorites: () => ({ favoriteItems: [] }),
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
  '@onekeyhq/kit/src/views/Market/components/watchListHooksV2': {
    useRefreshWatchListV2OnFocus: () => {},
  },
  '@onekeyhq/kit/src/views/Market/MarketWatchListProviderMirrorV2': {
    MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) => (
      <>{children}</>
    ),
  },
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketNativeList/MobileMarketNativeLists':
    {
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
