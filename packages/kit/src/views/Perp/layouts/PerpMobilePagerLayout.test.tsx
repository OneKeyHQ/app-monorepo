/** @jest-environment jsdom */

import type { PropsWithChildren, RefObject } from 'react';

import { act, fireEvent, render, within } from '@testing-library/react';

import type { IAppPagerProps } from '@onekeyhq/kit/src/components/AppPager/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import MobilePerpMarket from '../pages/MobilePerpMarket';

import { PerpMobilePagerLayout } from './PerpMobilePagerLayout.tsx';
import { ETabName } from './perpMobileTabName';

import type { ITradingKeypad } from '../components/TradingPanel/inputs/tradingKeypad';

let mockPager: IAppPagerProps;
type IViewportLayout = (event: {
  nativeEvent: { layout: { height: number } };
}) => void;
let mockPageViewportLayout: IViewportLayout | undefined;
let mockOuterPager: {
  onLayout?: IViewportLayout;
  initialPage?: number;
  scrollEnabled?: boolean;
  onPageSelected?: (event: { nativeEvent: { position: number } }) => void;
  onPageScroll?: (event: { position: number; offset: number }) => void;
};
type ITabLayoutEvent = {
  nativeEvent: { layout: { x: number; width: number } };
};
const mockTabLayouts = new Map<string, (event: ITabLayoutEvent) => void>();
let mockInitialTab: 'info' | 'funding' | undefined;
let mockUnderlineX: number | undefined;
const mockOuterSetPage = jest.fn();
let mockKeypad: ITradingKeypad;
let mockBannerViewport: RefObject<HTMLDivElement | null>;
let mockSetChartOverlayOpen: (open: boolean) => void;
const mockScroll = jest.fn();
const mockOffsets = new Map<string, (y: number) => void>();
let mockFocusedTab: string;
const mockJump = jest.fn();
const mockCloseAll = jest.fn<void, unknown[]>();
const mockOwner = '0xabc';
let mockResumeSnapshot:
  | {
      accountAddress: string;
      activePositions: { position: { coin: string } }[];
    }
  | undefined;
let mockPositionFilter = false;
const mockOrders = [
  { coin: 'ETH', oid: 1 },
  { coin: 'BTC', oid: 2 },
];

let mockTwapStart: number | undefined;
let mockFrontTab = ETabRoutes.Perp;
const mockTabListeners = new Set<() => void>();
let mockMode: 'perp' | 'spot' = 'perp';
let mockCoin = 'ETH';
let mockInfoLoading = false;
let mockPane: 'primary' | 'secondary' | undefined;
let mockTopChartEnabled: boolean;
const mockNavigate = { pop: jest.fn(), pushModal: jest.fn() };

jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  View: ({
    children,
    ref,
    style,
    pointerEvents,
    accessibilityElementsHidden,
  }: PropsWithChildren<{
    ref?: RefObject<HTMLDivElement | null>;
    style?: React.CSSProperties;
    pointerEvents?: string;
    accessibilityElementsHidden?: boolean;
  }>) => (
    <div
      ref={ref}
      style={style}
      data-pointer-events={pointerEvents}
      aria-hidden={accessibilityElementsHidden}
    >
      {children}
    </div>
  ),
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('react-native-pager-view', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const PagerView = ({
    children,
    ref,
    scrollEnabled,
    initialPage,
    onLayout,
    onPageSelected,
    onPageScroll,
    testID,
  }: PropsWithChildren<{
    ref?: React.Ref<{ setPage: (index: number) => void }>;
    scrollEnabled?: boolean;
    initialPage?: number;
    onLayout?: IViewportLayout;
    onPageSelected?: (event: { nativeEvent: { position: number } }) => void;
    onPageScroll?: (event: { position: number; offset: number }) => void;
    testID?: string;
  }>) => {
    mockOuterPager = {
      onLayout,
      scrollEnabled,
      initialPage,
      onPageSelected,
      onPageScroll,
    };
    React.useImperativeHandle(ref, () => ({
      setPage: mockOuterSetPage,
    }));
    const items = React.Children.toArray(children);
    return (
      <div data-testid={testID}>
        {items.map((child) => {
          const element = child as React.ReactElement;
          const rawKey = String(element.key ?? '').replace(/^\.\$/, '');
          return (
            <div key={rawKey} data-testid={`page-${rawKey}`}>
              {element}
            </div>
          );
        })}
      </div>
    );
  };
  return {
    __esModule: true,
    default: PagerView,
    NativeScroller: ({
      children,
      pagerScrollKey,
      ref,
      onScroll,
    }: PropsWithChildren<{
      pagerScrollKey: string;
      ref?: React.Ref<{ scrollTo: (options: { y: number }) => void }>;
      onScroll?: (event: {
        nativeEvent: { contentOffset: { y: number } };
      }) => void;
    }>) => {
      React.useImperativeHandle(ref, () => ({
        scrollTo: ({ y }) => {
          mockScroll(pagerScrollKey, y);
        },
      }));
      mockOffsets.set(pagerScrollKey, (y) =>
        onScroll?.({ nativeEvent: { contentOffset: { y } } }),
      );
      return <section data-testid={pagerScrollKey}>{children}</section>;
    },
  };
});
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    createAnimatedComponent: (component: unknown) => component,
    View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  },
  interpolate: (value: number, _input: number[], output: number[]) => {
    const index = Math.min(Math.floor(value), output.length - 1);
    return (
      output[index] +
      (value - index) * ((output[index + 1] ?? output[index]) - output[index])
    );
  },
  useAnimatedStyle: (fn: () => { transform: [{ translateX: number }] }) => {
    const style = fn();
    mockUnderlineX = style.transform[0].translateX;
    return style;
  },
  useEvent: (handler: unknown) => handler,
  useSharedValue: (initial: unknown) =>
    jest
      .requireActual<typeof import('react')>('react')
      .useRef({ value: initial }).current,
}));
jest.mock('../components/TradingPanel/inputs/TradingFormKeypad', () => ({
  TradingFormKeypad: ({ keypad }: { keypad: ITradingKeypad }) => {
    mockKeypad = keypad;
    return <div data-testid="keypad" />;
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(
      ({
        children,
        scrollProps,
      }: PropsWithChildren<{
        scrollProps?: { onLayout?: IViewportLayout };
      }>) => {
        mockPageViewportLayout = scrollProps?.onLayout;
        return <Stack>{children}</Stack>;
      },
      { Header: () => null, Body: Stack },
    ),
    rootNavigationRef: {
      current: {
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { index: 0, routes: [{ name: mockFrontTab }] },
            },
          ],
        }),
        addListener: (_event: string, listener: () => void) => {
          mockTabListeners.add(listener);
          return () => mockTabListeners.delete(listener);
        },
      },
    },
    Checkbox: () => null,
    Button: ({
      children,
      disabled,
      testID,
      onPress,
      id,
      role,
      'aria-label': ariaLabel,
      'aria-controls': ariaControls,
      'aria-selected': ariaSelected,
      tabIndex,
      onFocus,
      onBlur,
      onKeyDown,
    }: PropsWithChildren<
      React.ComponentPropsWithoutRef<'button'> & {
        testID?: string;
        onPress?: () => void;
      }
    >) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
        id={id}
        role={role}
        aria-label={ariaLabel}
        aria-controls={ariaControls}
        aria-selected={ariaSelected}
        tabIndex={tabIndex}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      >
        {children}
      </button>
    ),
    GlassButtonCapsule: Stack,
    Icon: Stack,
    ScrollView: Stack,
    getFontSize: (size: string) => (size === '$headingSm' ? 14 : 12),
    SizableText: ({ children, size }: PropsWithChildren<{ size?: string }>) => (
      <span data-size={size}>{children}</span>
    ),
    Spinner: () => <div data-testid="preview" />,
    usePageWidth: () => 400,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    useInPagePane: () => mockPane,
    useTabSceneWindow: () => ({ width: 1133, height: 744 }),
    RefreshControl: () => null,
    XStack: ({
      children,
      testID,
      onPress,
      onLayout,
      accessible,
      accessibilityRole,
      accessibilityLabel,
      accessibilityState,
    }: PropsWithChildren<{
      testID?: string;
      onPress?: () => void;
      onLayout?: (event: ITabLayoutEvent) => void;
      accessible?: boolean;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityState?: { selected: boolean };
    }>) => {
      if (testID && onLayout) mockTabLayouts.set(testID, onLayout);
      return onPress ? (
        <button
          type="button"
          data-testid={testID}
          role={accessible ? accessibilityRole : undefined}
          aria-label={accessibilityLabel}
          aria-selected={accessibilityState?.selected}
          onClick={onPress}
        >
          {children}
        </button>
      ) : (
        <div data-testid={testID}>{children}</div>
      );
    },
    YStack: ({
      children,
      id,
      role,
      'aria-labelledby': labelledBy,
      display,
    }: PropsWithChildren<
      React.ComponentPropsWithoutRef<'div'> & { display?: string }
    >) => (
      <div
        id={id}
        role={role}
        aria-labelledby={labelledBy}
        hidden={display === 'none'}
      >
        {children}
      </div>
    ),
    s: (value: number) => value,
    fs: (value: number) => value,
    BRAND_FONT_NATIVE_FAMILY: { medium: 'Medium', semibold: 'Semibold' },
    useTheme: () => ({
      borderActive: { val: '#ffffff' },
      borderSubdued: { val: '#ddd' },
      bgApp: { val: '#fff' },
      bgActive: { val: '#eee' },
      bgHover: { val: '#eee' },
      text: { val: '#111' },
      textSubdued: { val: '#666' },
      iconSubdued: { val: '#666' },
    }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: ({
    activeTab,
    children,
  }: {
    activeTab: string;
    children: (tab: string, visible: boolean) => React.ReactNode;
  }) => children(activeTab, true),
}));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/AppPager', () => ({
  AppPager: (props: IAppPagerProps) => {
    const { useImperativeHandle } =
      jest.requireActual<typeof import('react')>('react');
    mockPager = props;
    useImperativeHandle(props.ref, () => ({
      jumpToTab: mockJump,
      getFocusedTab: () => mockFocusedTab,
      setIndex: jest.fn(),
      getCurrentIndex: () =>
        props.pages.findIndex((page) => page.key === mockFocusedTab),
      syncCurrentPage: jest.fn(),
    }));
    return (
      <>
        {props.renderHeader?.()}
        {props.pages.map((page) => (
          <div key={page.key} data-testid={`page-${page.key}`}>
            {page.children}
          </div>
        ))}
      </>
    );
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSpotPairDisplayMapAtom: () => [{}],
  useSpotPairDisplayNameMapAtom: () => [{}],
  usePerpsCustomSettingsAtom: () => [{ chartPosition: 'top' }],
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockOwner }],
  usePerpsActiveAssetAtom: () => [{ coin: mockCoin }],
  useSpotActiveOpenOrdersAtom: () => [
    { accountAddress: mockOwner, openOrders: [] },
  ],
  useSpotBalancesAtom: () => [{ balances: [] }],
  usePerpsSpotBalancesAtom: () => [undefined],
  usePerpsActiveAccountSummaryAtom: () => [undefined],
  usePerpsAbstractionModeAtom: () => [undefined],
}));
jest.mock('../hooks/usePerpMobileInfoPanel', () => ({
  usePerpMobileInfoPanel: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [activeTab, handleTabChange] = useState('Positions');
    return { activeTab, handleTabChange };
  },
}));
jest.mock('../hooks/usePerpsAccountScopedCacheAddress', () => ({
  usePerpsAccountScopedCacheAddress: () => mockOwner,
  usePerpsAccountSelectionState: () => ({ isAccountSelectionResolved: true }),
}));
jest.mock('../hooks/usePerpsResumeSnapshot', () => ({
  usePerpsResumeSnapshot: () => mockResumeSnapshot,
}));
jest.mock('../hooks/usePerpsAccountScopedActiveTwapOrders', () => ({
  usePerpsAccountScopedActiveTwapOrders: () => ({
    activeRuntimeInfoById: new Map(),
    twapOrders:
      mockTwapStart === undefined
        ? []
        : [
            {
              twapId: 1,
              state: {
                coin: 'ETH',
                timestamp: mockTwapStart,
                minutes: 5,
                executedSz: '0',
                executedNtl: '0',
                sz: '1',
                side: 'B',
              },
            },
          ],
  }),
}));
jest.mock('../hooks/useVisibleSpotHoldingsCount', () => ({
  useVisibleSpotHoldingsCount: () => 0,
}));
jest.mock('../hooks/usePerpOrderInfoPanel', () => ({
  usePerpUserFundingHistory: () => ({ records: [] }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsActivePositionAtom: () => [{ activePositions: [] }],
  usePerpsActiveOpenOrdersAtom: () => [
    { accountAddress: mockOwner, openOrders: mockOrders },
  ],
  usePerpsActiveTwapOrdersAtom: () => [{ accountAddress: mockOwner }],
  useOrderFilterByCurrentTokenAtom: () => [true],
  usePositionFilterByCurrentTokenAtom: () => [mockPositionFilter],
}));
jest.mock('../components/OrderInfoPanel/List/SpotBalanceList', () => ({
  SpotBalanceList: () => <button type="button">Balances</button>,
}));
jest.mock('../components/OrderInfoPanel/CloseAllPositionsModal', () => ({
  showCloseAllPositionsDialog: (...args: unknown[]) => mockCloseAll(...args),
}));
jest.mock('../components/OrderInfoPanel/CancelAllOrdersModal', () => ({}));
jest.mock(
  '../components/OrderInfoPanel/Components/PerpPositionsEmptyState',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('../components/OrderInfoPanel/Components/OrderInfoSubTabs', () => ({
  OrderInfoSubTabs: () => null,
}));
jest.mock(
  '../components/OrderInfoPanel/Components/MobileOpenOrdersListHeader',
  () => ({ MobileOpenOrdersListHeader: () => null }),
);
jest.mock('../components/OrderInfoPanel/hooks/useOpenOrderActions', () => ({
  useOpenOrderActions: () => ({ chasingOrderIds: new Set() }),
}));
jest.mock('../components/OrderInfoPanel/utils', () => ({
  getOrderAssetDisplayName: (coin: string) => coin,
  getTwapSideInfo: () => ({ text: 'Long' }),
}));
jest.mock('../components/OrderInfoPanel/Components/PositionsRow', () => ({
  PositionRow: ({
    mockedPosition,
    isResuming,
  }: {
    mockedPosition: {
      accountAddress?: string;
      activePosition: { position: { coin: string } };
    };
    isResuming?: boolean;
  }) => (
    <div
      data-testid="position-row"
      data-owner={mockedPosition.accountAddress}
      data-resuming={isResuming}
    >
      {mockedPosition.activePosition.position.coin}
    </div>
  ),
}));
jest.mock('../components/OrderInfoPanel/Components/OpenOrdersRow', () => ({
  OpenOrdersRow: ({ order }: { order: { coin: string } }) => (
    <button type="button" data-testid="order-row">
      {order.coin}
    </button>
  ),
}));
jest.mock('../components/OrderInfoPanel/List/CommonTableListView', () => ({
  CommonTableListView: ({
    data,
    keyExtractor,
    listLoading,
    renderRow,
    ListHeaderComponent,
  }: {
    data: unknown[];
    keyExtractor?: (item: unknown, index: number) => string;
    listLoading: boolean;
    renderRow: (item: unknown, index: number) => React.ReactNode;
    ListHeaderComponent: React.ReactNode;
  }) => (
    <>
      {ListHeaderComponent}
      {listLoading ? (
        <div data-testid="list-loading" />
      ) : (
        data.map((item, index) => (
          <div key={keyExtractor?.(item, index) ?? index}>
            {renderRow(item, index)}
          </div>
        ))
      )}
    </>
  ),
}));
jest.mock('../components/PerpMobileChartPanel', () => ({
  PerpMobileChartPanel: () => null,
}));
jest.mock('../components/PerpMobileNetworkAlert', () => ({
  PerpMobileNetworkAlert: () => <div data-testid="network-alert" />,
}));
jest.mock('../components/PerpMobileTopChartProvider', () => ({
  PerpMobileTopChartProvider: ({
    children,
    isEnabled,
  }: PropsWithChildren<{ isEnabled: boolean }>) => {
    mockTopChartEnabled = isEnabled;
    return children;
  },
  PerpMobileTopChartTicker: () => <div data-testid="ticker" />,
  PerpMobileTopChartContent: () => null,
}));
jest.mock('../components/PerpsRecallBanner', () => ({
  PerpsRecallBanner: ({
    viewportRef,
  }: {
    viewportRef: RefObject<HTMLDivElement | null>;
  }) => {
    mockBannerViewport = viewportRef;
    return <div data-testid="recall-banner" />;
  },
}));
jest.mock('../components/PerpTips', () => ({
  PerpTips: () => <div data-testid="campaign-banner" />,
}));
jest.mock('../components/TradingPanel/PerpTradingPanel', () => ({
  PerpTradingPanel: () => null,
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({ current: { loadTwapData: jest.fn() } }),
  useTradeRouteViewStateAtom: () => [
    { openOrdersSubTab: mockTwapStart === undefined ? 'basic' : 'twap' },
  ],
  useActiveTradeInstrumentAtom: () => [{ coin: mockCoin, mode: mockMode }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  isNativeIOS: true,
  isWeb: false,
  isJest: true,
}));
jest.mock(
  '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone',
  () => ({
    isFoldableIPhone: () => false,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings',
  () => ({
    useTradingViewNativeSubIndicatorCount: () => 0,
  }),
);
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TradingModeBadge', () => ({
  TradingModeBadge: () => null,
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigate,
}));
jest.mock('../../../hooks/useAppRoute', () => ({
  __esModule: true,
  useAppRoute: () => ({ params: { initialTab: mockInitialTab } }),
}));
jest.mock('../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({
    displayName: 'ETH',
    baseName: 'ETH',
    mode: mockMode,
  }),
}));
jest.mock('../hooks/usePerpMarketDetail', () => ({
  usePerpResolvedMarketDetail: () => ({ isLoading: mockInfoLoading }),
}));
jest.mock('../hooks/usePrewarmPerpsTokenSelectorImages', () => ({
  usePrewarmPerpsTokenSelectorImages: () => jest.fn(),
}));
jest.mock('../components/MarketDetail/PerpFundingChart', () => ({
  PerpFundingChart: ({ isActive }: { isActive: boolean }) => (
    <div data-testid="funding-chart" data-active={String(isActive)} />
  ),
}));
jest.mock('../components/MarketDetail/PerpMarketIntroContent', () => ({
  PerpMarketIntroContent: ({
    enabled,
    resolvedMarketDetail,
  }: {
    enabled: boolean;
    resolvedMarketDetail: { isLoading: boolean };
  }) =>
    enabled ? (
      <div>
        {resolvedMarketDetail.isLoading
          ? 'Loading information'
          : 'Cached information'}
      </div>
    ) : null,
}));
jest.mock('../components/PerpCandles', () => ({
  PerpCandles: ({
    onInteractionOverlayOpenChange,
  }: {
    onInteractionOverlayOpenChange: (open: boolean) => void;
  }) => {
    mockSetChartOverlayOpen = onInteractionOverlayOpenChange;
    return null;
  },
}));
jest.mock('../components/PerpOrderBook', () => ({
  PerpOrderBook: ({
    horizontalMaxLevelsPerSide,
    visualUpdatesEnabled = true,
    depthChartPagerPreview,
    depthChartVisible,
    depthChart,
  }: {
    horizontalMaxLevelsPerSide?: number;
    visualUpdatesEnabled?: boolean;
    depthChartPagerPreview?: boolean;
    depthChartVisible?: boolean;
    depthChart?: boolean;
  }) =>
    depthChart ? (
      <div
        data-testid="depth-chart"
        data-preview={depthChartPagerPreview}
        data-active={depthChartVisible}
      />
    ) : (
      <div
        data-testid="ladder"
        data-levels={horizontalMaxLevelsPerSide}
        data-active={visualUpdatesEnabled}
      />
    ),
}));
jest.mock('../components/PerpMarketFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../components/PerpRecentTrades', () => ({
  PerpRecentTrades: ({
    active,
    visible,
    pagerPage,
    scrollEnabled,
  }: {
    active: boolean;
    visible: boolean;
    pagerPage?: boolean;
    scrollEnabled?: boolean;
  }) => (
    <div
      hidden={!visible && !pagerPage}
      data-testid="trades"
      data-active={String(active)}
      data-visible={String(visible)}
      data-pager-page={String(Boolean(pagerPage))}
      data-scroll-enabled={String(scrollEnabled ?? true)}
    />
  ),
}));
jest.mock('../components/TickerBar/MobilePerpMarketHeader', () => ({
  MobilePerpMarketHeader: () => null,
}));
jest.mock('../components/TokenSelector/PerpTokenSelectorRow', () => ({
  FavoriteButton: () => null,
}));
jest.mock('../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: PropsWithChildren) =>
    children,
}));
jest.mock('../utils/PerpsCensusProfiler', () => ({
  PerpsCensusProfiler: ({ children }: PropsWithChildren) => children,
}));

const pressNativeTab = (key: string) =>
  act(() =>
    mockPager.onNativeTabPress?.({ nativeEvent: { key } } as Parameters<
      NonNullable<IAppPagerProps['onNativeTabPress']>
    >[0]),
  );

afterEach(() => {
  mockResumeSnapshot = undefined;
  mockPositionFilter = false;
  mockPane = undefined;
  mockCoin = 'ETH';
  jest.restoreAllMocks();
  mockMode = 'perp';
  mockInitialTab = undefined;
  mockTabLayouts.clear();
  mockUnderlineX = undefined;
});

it('keeps the campaign banner above the ticker and measures recall inside the pager', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  const viewport = mockBannerViewport.current;
  const banner = view.getByTestId('campaign-banner');
  const ticker = view.getByTestId('ticker');
  expect(banner.compareDocumentPosition(ticker)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(viewport?.contains(banner)).toBe(false);
  expect(viewport?.contains(ticker)).toBe(false);
  expect(viewport?.contains(view.getByTestId('network-alert'))).toBe(true);
  expect(viewport?.contains(view.getByTestId('recall-banner'))).toBe(true);
  expect(viewport?.style.overflow).toBe('hidden');
});

it('leaves the chart to the column beside the form on a tablet in landscape', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  expect(mockTopChartEnabled).toBe(true);
  mockPane = 'primary';
  view.rerender(<PerpMobilePagerLayout />);
  expect(mockTopChartEnabled).toBe(false);
  view.unmount();

  // The chart fills that column, so the column has no pages to swipe.
  mockPane = undefined;
  const market = render(<MobilePerpMarket />);
  expect(market.queryByTestId('page-orderbook')).toBeTruthy();
  mockPane = 'secondary';
  market.rerender(<MobilePerpMarket />);
  expect(market.queryByTestId('page-orderbook')).toBeNull();
});

const selectTab = (tabName: ETabName, index: number) => {
  const prevTabName = mockFocusedTab;
  mockFocusedTab = tabName;
  act(() =>
    mockPager.onTabChange?.({ tabName, index, prevIndex: 0, prevTabName }),
  );
};

it('keeps the full position count and filters retained rows by the current coin', () => {
  mockFocusedTab = ETabName.Positions;
  mockPositionFilter = true;
  mockResumeSnapshot = {
    accountAddress: mockOwner,
    activePositions: ['BTC', 'ETH'].map((coin) => ({ position: { coin } })),
  };
  const view = render(<PerpMobilePagerLayout />);
  const positions = within(view.getByTestId(ETabName.Positions));
  expect(mockPager.nativeTabBar?.items?.[0]?.title).toMatch(/\(2\)$/);
  expect(positions.getByTestId('position-row').textContent).toBe('ETH');
  expect(
    positions.getByTestId('position-row').getAttribute('data-resuming'),
  ).toBe('true');
  expect(positions.getByTestId('perp-btn').hasAttribute('disabled')).toBe(true);

  selectTab(ETabName.OpenOrders, 1);
  mockCoin = 'BTC';
  selectTab(ETabName.Positions, 0);
  expect(positions.getByTestId('position-row').textContent).toBe('BTC');

  selectTab(ETabName.OpenOrders, 1);
  mockResumeSnapshot = { ...mockResumeSnapshot, activePositions: [] };
  selectTab(ETabName.Positions, 0);
  expect(positions.queryByTestId('position-row')).toBeNull();
  expect(positions.queryByTestId('list-loading')).toBeNull();
  expect(mockPager.nativeTabBar?.items?.[0]?.title).not.toMatch(/\(2\)$/);
});

it('previews unvisited tabs and retains filtered orders without interaction between visits', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  const orders = within(view.getByTestId(ETabName.OpenOrders));
  const balances = within(view.getByTestId(ETabName.Balances));

  // The previews are available during a partial swipe, even with no selection event.
  expect(orders.getByTestId('preview')).toBeTruthy();
  expect(orders.queryByRole('button')).toBeNull();
  expect(balances.getByTestId('preview')).toBeTruthy();

  pressNativeTab(ETabName.Balances);
  expect(mockJump).toHaveBeenLastCalledWith(ETabName.Balances);
  expect(mockPager.nativeTabBar).toMatchObject({
    selectedKey: ETabName.Positions,
    style: { fontSize: 14 },
  });
  expect(balances.queryByRole('button')).toBeNull();

  selectTab(ETabName.OpenOrders, 1);
  const row = orders.getByTestId('order-row');
  expect(row.textContent).toBe('ETH');
  expect(orders.queryByTestId('preview')).toBeNull();
  selectTab(ETabName.Balances, 2);
  expect(orders.queryByTestId('preview')).toBeNull();
  expect(orders.getByTestId('order-row')).toBe(row);
  expect(
    row.closest('[data-pointer-events="none"]')?.getAttribute('aria-hidden'),
  ).toBe('true');
  mockCoin = 'BTC';
  selectTab(ETabName.OpenOrders, 1);
  expect(orders.getByTestId('order-row').textContent).toBe('BTC');
  expect(orders.queryByText('ETH')).toBeNull();
  expect(orders.getByTestId('order-row')).not.toBe(row);
  expect(
    orders.getByTestId('order-row').closest('[data-pointer-events="auto"]'),
  ).toBeTruthy();
  selectTab(ETabName.Positions, 0);
  expect(orders.queryByTestId('preview')).toBeNull();
  expect(orders.getByTestId('order-row').textContent).toBe('BTC');
});

it('pauses the mounted TWAP clock offscreen and catches up immediately on return', () => {
  jest.useFakeTimers();
  const showTab = (tab: ETabRoutes) =>
    act(() => {
      mockFrontTab = tab;
      mockTabListeners.forEach((listener) => listener());
    });
  mockFocusedTab = ETabName.Positions;
  mockCoin = 'ETH';
  mockTwapStart = Date.now();
  try {
    const view = render(<PerpMobilePagerLayout />);
    const orders = within(view.getByTestId(ETabName.OpenOrders));
    selectTab(ETabName.OpenOrders, 1);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    const clock = orders.getByText('00:00:01 / 5m');
    selectTab(ETabName.Balances, 2);
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(orders.getByText('00:00:01 / 5m')).toBe(clock);
    selectTab(ETabName.OpenOrders, 1);
    expect(orders.getByText('00:00:06 / 5m')).toBe(clock);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(orders.getByText('00:00:07 / 5m')).toBe(clock);
    showTab(ETabRoutes.Home);
    act(() => jest.advanceTimersByTime(3000));
    expect(orders.getByText('00:00:07 / 5m')).toBe(clock);
    showTab(ETabRoutes.Perp);
    expect(orders.getByText('00:00:10 / 5m')).toBe(clock);
  } finally {
    mockFrontTab = ETabRoutes.Perp;
    mockTwapStart = undefined;
    jest.useRealTimers();
  }
});

it('reveals the shared order field in only the focused scroller and dismisses on tab change', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  expect(view.getByTestId('keypad')).toBeTruthy();
  const blur = jest.fn();
  const focus = () =>
    mockKeypad.focus(
      {
        id: 'size',
        isEmpty: true,
        hasDecimal: false,
        showDecimal: true,
        onKeyPress: jest.fn(),
        onClear: jest.fn(),
        blurInput: blur,
      },
      {
        measureInWindow: (
          callback: (x: number, y: number, w: number, h: number) => void,
        ) => callback(0, 480, 200, 36),
      } as unknown as Parameters<ITradingKeypad['focus']>[1],
    );
  mockOffsets.get(ETabName.Positions)?.(-300);
  mockOffsets.get(ETabName.OpenOrders)?.(65);
  focus();
  mockKeypad.reveal('size', 500);
  expect(mockScroll).toHaveBeenLastCalledWith(ETabName.Positions, -268);
  mockFocusedTab = ETabName.OpenOrders;
  act(() =>
    mockPager.onTabChange?.({
      prevIndex: 0,
      index: 1,
      prevTabName: ETabName.Positions,
      tabName: mockFocusedTab,
    }),
  );
  expect(blur).toHaveBeenCalledTimes(1);
  expect(mockKeypad.getActiveId()).toBeUndefined();
  focus();
  mockKeypad.reveal('size', 500);
  expect(mockScroll).toHaveBeenLastCalledWith(ETabName.OpenOrders, 97);
});

it('keeps the native underline on scroll progress while selection events update accessibility', () => {
  mockInitialTab = 'info';
  const view = render(<MobilePerpMarket />);
  const marketTabs = () =>
    view
      .getAllByRole('tab')
      .filter((tab) =>
        tab.getAttribute('data-testid')?.startsWith('perp-market-tab-'),
      );
  const selectedTabs = () =>
    marketTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
  const info = view.getByTestId('perp-market-tab-info');
  const data = view.getByTestId('perp-market-tab-funding');
  for (const tab of marketTabs()) {
    expect(tab.querySelector('[data-size]')?.getAttribute('data-size')).toBe(
      '$headingSm',
    );
  }
  act(() =>
    marketTabs().forEach((tab, index) => {
      const id = tab.getAttribute('data-testid') ?? '';
      mockTabLayouts.get(id)?.({
        nativeEvent: { layout: { x: index * 100, width: 50 } },
      });
    }),
  );
  expect(mockOuterPager.initialPage).toBe(1);
  expect(mockUnderlineX).toBe(100);
  expect(selectedTabs()).toEqual([info]);
  expect(info.getAttribute('aria-label')).toBe(info.textContent);

  fireEvent.click(data);
  expect(mockOuterSetPage).toHaveBeenLastCalledWith(2);
  expect(selectedTabs()).toEqual([info]);
  const scroll = (position: number, offset: number) => {
    act(() => mockOuterPager.onPageScroll?.({ position, offset }));
    view.rerender(<MobilePerpMarket />);
  };
  const select = (position: number) =>
    act(() => mockOuterPager.onPageSelected?.({ nativeEvent: { position } }));
  scroll(1, 0.25);
  expect(mockUnderlineX).toBe(125);
  select(2);
  expect(selectedTabs()).toEqual([data]);
  expect(mockUnderlineX).toBe(125);
  scroll(1, 0.75);
  expect(mockUnderlineX).toBe(175);
  scroll(2, 0);
  expect(mockUnderlineX).toBe(200);
  scroll(1, 0.5);
  scroll(2, 0);
  expect(mockUnderlineX).toBe(200);
  select(8);
  expect(selectedTabs()).toEqual([data]);

  mockMode = 'spot';
  view.rerender(<MobilePerpMarket />);
  expect(mockOuterPager.initialPage).toBe(0);
  const spotChart = view.getByTestId('perp-market-tab-orderbook');
  expect(marketTabs()).toEqual([
    spotChart,
    view.getByTestId('perp-market-tab-info'),
  ]);
  expect(selectedTabs()).toEqual([spotChart]);
});

it('previews market information and waits for native selection before starting the funding page', () => {
  mockInfoLoading = true;
  mockOuterSetPage.mockClear();
  const view = render(<MobilePerpMarket />);
  const info = within(view.getByTestId('page-info'));
  const funding = within(view.getByTestId('page-funding'));
  expect(info.getByText('Loading information')).toBeTruthy();
  expect(funding.getByTestId('preview')).toBeTruthy();

  mockInfoLoading = false;
  view.rerender(<MobilePerpMarket />);
  expect(info.getByText('Cached information')).toBeTruthy();
  fireEvent.click(view.getByTestId('perp-market-tab-funding'));
  expect(mockOuterSetPage).toHaveBeenLastCalledWith(2);
  expect(funding.queryByTestId('funding-chart')).toBeNull();

  act(() =>
    mockOuterPager.onPageSelected?.({
      nativeEvent: { position: 2 },
    }),
  );
  const chart = funding.getByTestId('funding-chart');
  expect(chart.getAttribute('data-active')).toBe('true');
  act(() =>
    mockOuterPager.onPageSelected?.({
      nativeEvent: { position: 1 },
    }),
  );
  expect(funding.getByTestId('funding-chart')).toBe(chart);
  expect(chart.getAttribute('data-active')).toBe('false');

  mockMode = 'spot';
  view.rerender(<MobilePerpMarket />);
  expect(view.queryByTestId('page-funding')).toBeNull();
  expect(info.getByText('Cached information')).toBeTruthy();
  mockMode = 'perp';
});

it('keeps legacy book tabs keyboard-linked and clears the trades visit when the coin changes', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  jest.replaceProperty(platformEnv, 'isWeb', true);
  const view = render(<MobilePerpMarket />);
  act(() =>
    mockPageViewportLayout?.({ nativeEvent: { layout: { height: 580 } } }),
  );
  expect(view.getByTestId('ladder').dataset.levels).toBe('20');
  const orderBook = view.getByTestId('perp-market-order-book-tab');
  const trades = view.getByTestId('perp-market-recent-trades-tab');
  const depth = view.getByTestId('perp-market-depth-tab');
  expect(orderBook.getAttribute('aria-selected')).toBe('true');
  expect(orderBook.tabIndex).toBe(0);
  expect(trades.tabIndex).toBe(-1);
  expect(view.queryByTestId('trades')).toBeNull();

  act(() => orderBook.focus());
  fireEvent.keyDown(orderBook, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(trades);
  expect(trades.tabIndex).toBe(0);
  expect(orderBook.getAttribute('aria-selected')).toBe('true');

  fireEvent.click(trades);
  const panel = view.getByRole('tabpanel');
  expect(panel.id).toBe(trades.getAttribute('aria-controls'));
  expect(panel.getAttribute('aria-labelledby')).toBe(trades.id);
  expect(trades.getAttribute('aria-selected')).toBe('true');
  const rows = within(panel).getByTestId('trades');
  expect(rows.getAttribute('data-active')).toBe('true');
  expect(rows.getAttribute('data-pager-page')).toBe('false');

  fireEvent.click(depth);
  expect(depth.getAttribute('aria-selected')).toBe('true');
  expect(panel.hidden).toBe(true);
  expect(view.getByTestId('trades')).toBe(rows);
  expect(rows.getAttribute('data-active')).toBe('false');

  mockCoin = 'BTC';
  view.rerender(<MobilePerpMarket />);
  expect(view.queryByTestId('trades')).toBeNull();
  mockCoin = 'ETH';
  view.rerender(<MobilePerpMarket />);
  expect(view.queryByTestId('trades')).toBeNull();
  fireEvent.click(trades);
  expect(view.getByTestId('trades').getAttribute('data-active')).toBe('true');
});

function selectBookPage(index: number) {
  const prevTabName = mockPager.nativeTabBar?.selectedKey ?? '';
  act(() =>
    mockPager.onTabChange?.({
      index,
      tabName: mockPager.pages[index].name,
      prevIndex: mockPager.pages.findIndex((page) => page.name === prevTabName),
      prevTabName,
    }),
  );
}

it.each([true, false])(
  'fits full rows below the sticky tabs when the viewport resizes (iOS: %s)',
  (ios) => {
    jest.replaceProperty(platformEnv, 'isNativeIOS', ios);
    const view = render(<MobilePerpMarket />);
    const ladder = view.getByTestId('ladder');
    const { onLayout } = mockOuterPager;
    expect(ladder.dataset.levels).toBe('13');
    for (const [height, levels] of [
      [712, 25],
      [0, 25],
      [411, 12],
      [412, 13],
      [712, 25],
    ]) {
      act(() => onLayout?.({ nativeEvent: { layout: { height } } }));
      expect(ladder.dataset.levels).toBe(String(levels));
    }
  },
);

it('routes native book pill taps through the same selection as swipes', () => {
  render(<MobilePerpMarket />);
  expect(mockPager.renderTabBar).toBeUndefined();
  expect(mockPager.nativeTabBar).toMatchObject({
    controlled: true,
    selectedKey: 'orderBook',
    items: [
      { key: 'orderBook', testID: 'perp-market-order-book-tab' },
      { key: 'trades', testID: 'perp-market-recent-trades-tab' },
      { key: 'depth', testID: 'perp-market-depth-tab' },
    ],
    style: {
      variant: 'pill',
      height: 40,
      contentPaddingVertical: 6,
      itemSpacing: 4,
      fontSize: 14,
      indicatorColor: '#eee',
      activeTextColor: '#111',
      inactiveTextColor: '#666',
      indicatorAnimationEnabled: false,
    },
  });
  pressNativeTab('depth');
  expect(mockJump).toHaveBeenLastCalledWith('depth');
  selectBookPage(2);
  expect(mockPager.nativeTabBar?.selectedKey).toBe('depth');
  selectBookPage(1);
  expect(mockPager.nativeTabBar?.selectedKey).toBe('trades');
});

it.each([
  ['info', 1],
  ['funding', 2],
] as const)(
  'mounts recent trades directly in the nested chart book pager and pauses the feed while on %s',
  (_tabName, index) => {
    const view = render(<MobilePerpMarket />);
    const chart = within(view.getByTestId('page-orderbook'));
    const tradesPage = chart.getByTestId('page-trades');
    // Recent trades is a direct NativeList pager page, not wrapped in NativeScroller.
    expect(within(tradesPage).queryByTestId('trades')).toBeTruthy();
    expect(tradesPage.querySelector('section')).toBeNull();
    const rows = chart.getByTestId('trades');
    expect(rows.getAttribute('data-pager-page')).toBe('true');
    expect(rows.getAttribute('data-scroll-enabled')).toBe('true');
    expect(rows.getAttribute('data-active')).toBe('false');
    expect(rows.getAttribute('data-visible')).toBe('false');

    const ladder = chart.getByTestId('ladder');
    const depth = chart.getByTestId('depth-chart');
    expect(ladder.getAttribute('data-active')).toBe('true');
    expect(depth.getAttribute('data-preview')).toBe('true');
    expect(depth.getAttribute('data-active')).toBe('false');
    selectBookPage(2);
    expect(depth.getAttribute('data-active')).toBe('true');
    expect(ladder.getAttribute('data-active')).toBe('false');

    selectBookPage(1);
    expect(depth.getAttribute('data-active')).toBe('false');
    expect(ladder.getAttribute('data-active')).toBe('false');
    expect(rows.getAttribute('data-active')).toBe('true');
    expect(rows.getAttribute('data-visible')).toBe('true');

    act(() =>
      mockOuterPager.onPageSelected?.({
        nativeEvent: { position: index },
      }),
    );
    expect(chart.getByTestId('trades')).toBe(rows);
    expect(rows.getAttribute('data-active')).toBe('false');
    expect(rows.getAttribute('data-visible')).toBe('true');

    act(() =>
      mockOuterPager.onPageSelected?.({
        nativeEvent: { position: 0 },
      }),
    );
    expect(chart.getByTestId('trades')).toBe(rows);
    expect(rows.getAttribute('data-active')).toBe('true');
    selectBookPage(0);
    expect(chart.getByTestId('trades')).toBe(rows);
    expect(rows.getAttribute('data-active')).toBe('false');
    expect(rows.getAttribute('data-visible')).toBe('true');
    expect(ladder.getAttribute('data-active')).toBe('true');
    act(() =>
      mockOuterPager.onPageSelected?.({ nativeEvent: { position: index } }),
    );
    expect(ladder.getAttribute('data-active')).toBe('false');
    act(() =>
      mockOuterPager.onPageSelected?.({ nativeEvent: { position: 0 } }),
    );
    expect(ladder.getAttribute('data-active')).toBe('true');
  },
);

it.each([
  ['info', 1],
  ['funding', 2],
] as const)(
  'keeps %s swipeable while a chart overlay locks the chart pagers and trades list',
  (_tabName, index) => {
    const view = render(<MobilePerpMarket />);
    const rows = within(view.getByTestId('page-orderbook')).getByTestId(
      'trades',
    );
    expect(mockOuterPager.scrollEnabled).toBe(true);
    expect(mockPager.disableScroll).toBe(false);
    expect(mockPager.disableVerticalScroll).toBe(false);
    expect(rows.getAttribute('data-scroll-enabled')).toBe('true');

    act(() => mockSetChartOverlayOpen(true));
    expect(mockOuterPager.scrollEnabled).toBe(false);
    expect(mockPager.disableScroll).toBe(true);
    expect(mockPager.disableVerticalScroll).toBe(true);
    expect(rows.getAttribute('data-scroll-enabled')).toBe('false');

    act(() =>
      mockOuterPager.onPageSelected?.({
        nativeEvent: { position: index },
      }),
    );
    expect(mockOuterPager.scrollEnabled).toBe(true);

    act(() =>
      mockOuterPager.onPageSelected?.({
        nativeEvent: { position: 0 },
      }),
    );
    expect(mockOuterPager.scrollEnabled).toBe(false);
    act(() => mockSetChartOverlayOpen(false));
    expect(mockOuterPager.scrollEnabled).toBe(true);
    expect(mockPager.disableScroll).toBe(false);
    expect(mockPager.disableVerticalScroll).toBe(false);
    expect(rows.getAttribute('data-scroll-enabled')).toBe('true');
  },
);

it('initializes the keypad locale in isolation', () => {
  jest.isolateModules(() => {
    expect(() => {
      jest.requireActual('@onekeyhq/shared/src/locale/appLocale');
    }).not.toThrow();
  });
});
