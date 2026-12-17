/** @jest-environment jsdom */

import type { PropsWithChildren, RefObject } from 'react';

import { act, fireEvent, render, within } from '@testing-library/react';

import type { IAppPagerProps } from '@onekeyhq/kit/src/components/AppPager/types';

import MobilePerpMarket from '../pages/MobilePerpMarket';

import { PerpMobilePagerLayout } from './PerpMobilePagerLayout.tsx';
import { ETabName } from './perpMobileTabName';

import type { ITradingKeypad } from '../components/TradingPanel/inputs/tradingKeypad';

let mockPager: IAppPagerProps;
let mockKeypad: ITradingKeypad;
let mockBannerViewport: RefObject<HTMLDivElement | null>;
let mockOrdersLayout: ((height: number) => void) | undefined;
let mockSetChartOverlayOpen: (open: boolean) => void;
const mockScroll = jest.fn();
const mockOffsets = new Map<string, (y: number) => void>();
let mockFocusedTab: string;
const mockJump = jest.fn();
let mockMode: 'perp' | 'spot' = 'perp';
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
    onLayout,
    style,
  }: PropsWithChildren<{
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
    ref?: RefObject<HTMLDivElement | null>;
    style?: React.CSSProperties;
  }>) => {
    if (onLayout) {
      mockOrdersLayout = (height) =>
        onLayout({ nativeEvent: { layout: { height } } });
    }
    return (
      <div ref={ref} style={style}>
        {children}
      </div>
    );
  },
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('react-native-pager-view', () => ({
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
    const { useImperativeHandle } =
      jest.requireActual<typeof import('react')>('react');
    useImperativeHandle(ref, () => ({
      scrollTo: ({ y }) => {
        mockScroll(pagerScrollKey, y);
      },
    }));
    mockOffsets.set(pagerScrollKey, (y) =>
      onScroll?.({ nativeEvent: { contentOffset: { y } } }),
    );
    return <section data-testid={pagerScrollKey}>{children}</section>;
  },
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
    Page: Object.assign(Stack, { Header: () => null, Body: Stack }),
    Button: ({
      children,
      testID,
      onPress,
    }: PropsWithChildren<{
      testID?: string;
      onPress?: () => void;
    }>) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    GlassButtonCapsule: Stack,
    Icon: Stack,
    ScrollView: Stack,
    SizableText: Stack,
    Spinner: () => <div data-testid="preview" />,
    usePageWidth: () => 400,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
    useInPagePane: () => mockPane,
    useTabSceneWindow: () => ({ width: 1133, height: 744 }),
    RefreshControl: () => null,
    XStack: Stack,
    YStack: Stack,
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: () => null,
}));
jest.mock('react-native-reanimated', () => ({}));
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
  usePerpsCustomSettingsAtom: () => [{ chartPosition: 'top' }],
}));
jest.mock('../hooks/usePerpMobileInfoPanel', () => ({
  usePerpMobileInfoPanel: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [activeTab, handleTabChange] = useState('Positions');
    return { activeTab, handleTabChange };
  },
}));
jest.mock('./PerpMobileLayout', () => ({
  tabNameToTranslationKey: {},
  usePerpMobileInfoTabTitles: () => undefined,
  PerpMobileInfoPanelBody: ({
    tab,
    isActive,
  }: {
    tab: string;
    isActive: boolean;
  }) =>
    tab === 'OpenOrders' && !isActive ? null : (
      <button type="button">{tab}</button>
    ),
}));
jest.mock('../components/perpPagerNativeTabBar', () => ({
  usePerpPagerNativeTabBarStyle: () => undefined,
  usePerpPagerToolbarItem: () => undefined,
}));
jest.mock('../components/PerpMobileChartPanel', () => ({
  PerpMobileChartPanel: () => null,
}));
jest.mock('../components/PerpMobileNetworkAlert', () => ({
  PerpMobileNetworkAlert: () => null,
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
jest.mock('../components/PerpTips', () => ({ PerpTips: () => null }));
jest.mock('../components/TradingPanel/PerpTradingPanel', () => ({
  PerpTradingPanel: () => null,
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ coin: 'ETH', mode: mockMode }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  isNativeIOS: true,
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
  useAppRoute: () => ({ params: {} }),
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
jest.mock('../hooks/usePerpMarketTabList', () => ({
  usePerpMarketTabList: () => ({ getPanelProps: () => ({}) }),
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
jest.mock('../components/PerpOrderBook', () => ({ PerpOrderBook: () => null }));
jest.mock('../components/PerpMarketFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../components/PerpRecentTrades', () => ({
  PerpRecentTrades: ({
    active,
    visible,
  }: {
    active: boolean;
    visible: boolean;
  }) =>
    visible ? <div data-testid="trades" data-active={String(active)} /> : null,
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

afterEach(() => {
  mockPane = undefined;
});

it('measures recall impressions inside the clipped pager below the ticker', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  const viewport = mockBannerViewport.current;
  expect(viewport?.contains(view.getByTestId('recall-banner'))).toBe(true);
  expect(viewport?.contains(view.getByTestId('ticker'))).toBe(false);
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

it('previews first visits and hidden orders without mounting or activating the destination', () => {
  mockFocusedTab = ETabName.Positions;
  const view = render(<PerpMobilePagerLayout />);
  const orders = within(view.getByTestId(ETabName.OpenOrders));
  const balances = within(view.getByTestId(ETabName.Balances));
  const pressTab = (key: ETabName) =>
    act(() =>
      mockPager.onNativeTabPress?.({ nativeEvent: { key } } as Parameters<
        NonNullable<IAppPagerProps['onNativeTabPress']>
      >[0]),
    );
  const selectTab = (tabName: ETabName, index: number) => {
    const prevTabName = mockFocusedTab;
    mockFocusedTab = tabName;
    act(() =>
      mockPager.onTabChange?.({ tabName, index, prevIndex: 0, prevTabName }),
    );
  };

  // The previews are available during a partial swipe, even with no selection event.
  expect(orders.getByTestId('preview')).toBeTruthy();
  expect(orders.queryByRole('button')).toBeNull();
  expect(balances.getByTestId('preview')).toBeTruthy();

  pressTab(ETabName.Balances);
  expect(mockJump).toHaveBeenLastCalledWith(ETabName.Balances);
  expect(mockPager.nativeTabBar?.selectedKey).toBe(ETabName.Positions);
  expect(balances.queryByRole('button')).toBeNull();

  selectTab(ETabName.OpenOrders, 1);
  expect(orders.getByRole('button')).toBeTruthy();
  expect(orders.queryByTestId('preview')).toBeNull();
  act(() => mockOrdersLayout?.(1240));
  selectTab(ETabName.Balances, 2);
  expect(orders.getByTestId('preview').parentElement?.style.minHeight).toBe(
    '1240px',
  );
  expect(orders.queryByRole('button')).toBeNull();
  selectTab(ETabName.OpenOrders, 1);
  expect(orders.getByRole('button').parentElement?.style.minHeight).toBe('');
  act(() => mockOrdersLayout?.(280));
  selectTab(ETabName.Balances, 2);
  expect(orders.getByTestId('preview').parentElement?.style.minHeight).toBe(
    '280px',
  );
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
      },
      {
        currentTarget: {
          blur,
          measureInWindow: (
            callback: (x: number, y: number, w: number, h: number) => void,
          ) => callback(0, 480, 200, 36),
        },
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

it('previews market information and waits for native selection before starting the funding page', () => {
  mockInfoLoading = true;
  const view = render(<MobilePerpMarket />);
  const info = within(view.getByTestId('page-info'));
  const funding = within(view.getByTestId('page-funding'));
  expect(info.getByText('Loading information')).toBeTruthy();
  expect(funding.getByTestId('preview')).toBeTruthy();

  mockInfoLoading = false;
  view.rerender(<MobilePerpMarket />);
  expect(info.getByText('Cached information')).toBeTruthy();
  act(() =>
    mockPager.onNativeTabPress?.({
      nativeEvent: { key: 'funding' },
    } as Parameters<NonNullable<IAppPagerProps['onNativeTabPress']>>[0]),
  );
  expect(mockJump).toHaveBeenLastCalledWith('funding');
  expect(mockPager.nativeTabBar?.selectedKey).toBe('orderbook');
  expect(funding.queryByTestId('funding-chart')).toBeNull();

  act(() =>
    mockPager.onTabChange?.({
      tabName: 'funding',
      index: 2,
      prevIndex: 0,
      prevTabName: 'orderbook',
    }),
  );
  const chart = funding.getByTestId('funding-chart');
  expect(chart.getAttribute('data-active')).toBe('true');
  act(() =>
    mockPager.onTabChange?.({
      tabName: 'info',
      index: 1,
      prevIndex: 2,
      prevTabName: 'funding',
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

it.each([
  ['info', 1],
  ['funding', 2],
] as const)(
  'keeps trade rows mounted but pauses the feed while on %s',
  (tabName, index) => {
    const view = render(<MobilePerpMarket />);
    const chart = within(view.getByTestId('page-orderbook'));
    fireEvent.click(chart.getByTestId('perp-market-recent-trades-tab'));
    const rows = chart.getByTestId('trades');
    expect(rows.getAttribute('data-active')).toBe('true');

    act(() =>
      mockPager.onTabChange?.({
        tabName,
        index,
        prevTabName: 'orderbook',
        prevIndex: 0,
      }),
    );
    expect(chart.queryByTestId('trades')).toBe(rows);
    expect(rows.getAttribute('data-active')).toBe('false');

    act(() =>
      mockPager.onTabChange?.({
        tabName: 'orderbook',
        index: 0,
        prevTabName: tabName,
        prevIndex: index,
      }),
    );
    expect(chart.getByTestId('trades')).toBe(rows);
    expect(rows.getAttribute('data-active')).toBe('true');
    fireEvent.click(chart.getByTestId('perp-market-order-book-tab'));
    expect(chart.queryByTestId('trades')).toBeNull();
  },
);

it.each([
  ['info', 1],
  ['funding', 2],
] as const)(
  'keeps %s swipeable while a chart overlay is open',
  (tabName, index) => {
    render(<MobilePerpMarket />);
    expect(mockPager.disableScroll).toBe(false);
    act(() => mockSetChartOverlayOpen(true));
    expect(mockPager.disableScroll).toBe(true);

    act(() =>
      mockPager.onTabChange?.({
        tabName,
        index,
        prevTabName: 'orderbook',
        prevIndex: 0,
      }),
    );
    expect(mockPager.disableScroll).toBe(false);

    act(() =>
      mockPager.onTabChange?.({
        tabName: 'orderbook',
        index: 0,
        prevTabName: tabName,
        prevIndex: index,
      }),
    );
    expect(mockPager.disableScroll).toBe(true);
    act(() => mockSetChartOverlayOpen(false));
    expect(mockPager.disableScroll).toBe(false);
  },
);

it('initializes the keypad locale in isolation', () => {
  jest.isolateModules(() => {
    expect(() => {
      jest.requireActual('@onekeyhq/shared/src/locale/appLocale');
    }).not.toThrow();
  });
});
