/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import type { ITradingViewNativeProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MobileLayout as LegacyMobileLayout } from './legacyMobileLayout';
import { MobileLayout } from './MobileLayout';

let mockStockDetail: { marketStatus: { isOpen: boolean } } | undefined;
let mockStockDetailError = false;
let mockIsStockRoute = true;
let mockTokenAddress = '0xaapl';
let mockCurrencyId = 'usd';
let mockTabSceneWindow = { width: 402, height: 874 };
let mockSafeAreaInsets = { top: 0, bottom: 0 };
let mockChartMode: 'simple' | 'pro' = 'simple';
let mockPreferNative = true;
let mockViewportLayout:
  | ((event: {
      nativeEvent: { layout: { height: number; width?: number } };
    }) => void)
  | undefined;
let mockPageViewportLayout:
  | ((event: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void)
  | undefined;
let mockHeaderLayout:
  | ((event: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void)
  | undefined;
const mockMobileInformationTabs = jest.fn<
  void,
  [{ initialHeaderHeight?: number }]
>();
let mockAndroidTabContainerHeight: number | string | undefined;
const mockSimpleChart = jest.fn();
const mockNativeChart = jest.fn<void, [ITradingViewNativeProps]>();
const mockWebViewChart = jest.fn();
const mockInformationPanel = jest.fn();
const mockUseTokenSecurity = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Keyboard: { isVisible: () => false },
  useWindowDimensions: () => ({ width: 402, height: 874 }),
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return { useSharedValue: <T,>(value: T) => useRef({ value }).current };
});
jest.mock(
  '@onekeyhq/kit/src/components/InPageTwoColumn/useSteppedMotion',
  () => ({}),
);
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Stack = ({
    children,
    testID,
    h,
    height,
    pointerEvents,
    onLayout,
  }: {
    children?: ReactNode;
    testID?: string;
    h?: number | string;
    height?: number | string;
    pointerEvents?: string;
    onLayout?: (event: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void;
  }) => {
    if (pointerEvents === 'box-none' && onLayout) {
      mockHeaderLayout = onLayout;
    } else if (onLayout) {
      mockPageViewportLayout = onLayout;
    }
    if (height !== undefined) {
      mockAndroidTabContainerHeight = height;
    }
    return (
      <div data-testid={testID} data-stack-height={h}>
        {children}
      </div>
    );
  };
  return {
    useTabSceneWindow: () => mockTabSceneWindow,
    Stack,
    XStack: Stack,
    YStack: Stack,
    DelayedFreeze: Stack,
    HeaderScrollGestureWrapper: Stack,
    ScrollView: ({
      children,
      horizontal,
      onLayout,
    }: {
      children?: ReactNode;
      horizontal?: boolean;
      onLayout?: typeof mockViewportLayout;
    }) => {
      if (horizontal) {
        mockViewportLayout = onLayout;
      }
      return <div>{children}</div>;
    },
    TabBar: () => null,
    Skeleton: Stack,
    Spinner: () => null,
    HeaderScrollGestureContext: React.createContext({
      excludeStartEdgeWidth: 0,
    }),
    useIsOverlayPage: () => false,
    useInPageDialog: () => ({}),
    EInPageDialogType: {},
    useSafeAreaInsets: () => mockSafeAreaInsets,
    useScrollContentTabBarOffset: () => undefined,
    usePageWidth: () => 402,
  };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask',
  () => ({
    TradingViewChartLoadingMask: () => <div data-testid="chart-loading" />,
  }),
);
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNative: (props: ITradingViewNativeProps) => {
    mockNativeChart(props);
    return null;
  },
  getTradingViewNativeSourceKey: () => 'chart',
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader',
  () => ({
    TradingViewNativeTokenHeader: () => null,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage',
  () => ({
    getTradingViewNativeIntervalStorageNamespace: () => 'market',
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls',
  () => ({
    TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT: 46,
    TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT: 36,
  }),
);
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewV2', () =>
  jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/indicatorSelector/nativeIndicatorQuickBarState')
  >(
    '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/indicatorSelector/nativeIndicatorQuickBarState',
  ),
);
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: mockCurrencyId }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: true }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useMarketPerpsInfoStatusAtom: () => ['settled'],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketDetailChartDisplayModePersistAtom: () => [{ mode: mockChartMode }],
  useMarketTradingViewIndicatorSettingsPersistAtom: () => [{}],
  useMarketTradingViewSubIndicatorCountPersistAtom: () => [{}, jest.fn()],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({}));
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
    isNativeAndroid: false,
    isExtension: false,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { isBTCMainnet: () => false },
}));
jest.mock('../../hooks/usePerpsNavigation', () => ({
  usePerpsNavigation: () => ({}),
}));
jest.mock('../../MarketWatchListProviderMirrorV2', () => ({}));
jest.mock('../components/InformationPanel/InformationPanel', () => ({
  InformationPanel: (props: unknown) => {
    mockInformationPanel(props);
    return null;
  },
}));
jest.mock('../components/InformationPanel/StockMobilePriceHeader', () => ({
  STOCK_MOBILE_PRICE_HEADER_HEIGHT: 100,
}));
jest.mock(
  '../components/InformationTabs/components/Portfolio/hooks/usePortfolioData',
  () => ({ usePortfolioData: () => ({}) }),
);
jest.mock('../components/InformationTabs/hooks/useNetworkAccount', () => ({
  useNetworkAccount: () => ({}),
}));
jest.mock('../components/InformationTabs/layout/MobileInformationTabs', () => ({
  MobileInformationTabs: ({
    renderHeader,
    initialHeaderHeight,
  }: {
    renderHeader: () => ReactNode;
    initialHeaderHeight?: number;
  }) => {
    mockMobileInformationTabs({ initialHeaderHeight });
    return <>{renderHeader()}</>;
  },
}));
jest.mock(
  '../components/PerpetualTradingBanner/PerpetualTradingBanner',
  () => ({
    PerpetualTradingBanner: () => null,
  }),
);
jest.mock('../components/MarketTradingView/LazyMarketTradingView', () => ({
  LazyMobileMarketTradingView: (props: unknown) => {
    mockWebViewChart(props);
    return null;
  },
}));
jest.mock('../components/TokenSecurityAlert/hooks', () => ({
  useTokenSecurity: (params: unknown) => {
    mockUseTokenSecurity(params);
  },
}));
jest.mock('../hooks/StockDetailContext', () => {
  const { useStockPriceSourceState } = jest.requireActual<
    typeof import('../hooks/stockPriceSourceState')
  >('../hooks/stockPriceSourceState');
  return {
    useStockDetail: () => ({
      isStockRoute: mockIsStockRoute,
      stockId: mockIsStockRoute ? 'AAPL' : undefined,
      stockDetail: mockIsStockRoute ? mockStockDetail : undefined,
      priceSource: useStockPriceSourceState({
        stockId: mockIsStockRoute ? 'AAPL' : undefined,
        stockDetail: mockIsStockRoute ? mockStockDetail : undefined,
        isStockDetailError: mockStockDetailError,
      }),
    }),
  };
});
jest.mock('../hooks/useMarketDetailDisplayData', () => ({
  useMarketDetailDisplayData: () => ({
    networkId: 'evm--1',
    tokenAddress: mockTokenAddress,
  }),
}));
jest.mock('../hooks/useMarketKlineLivePrice', () => ({
  useMarketKlineLivePrice: jest.fn(),
}));
jest.mock('../hooks/useMarketNativeChartLayout', () => ({
  useMarketNativeChartLayout: () => ({ subIndicatorCount: 1 }),
}));
jest.mock('../hooks/useMarketNativeChartPriceUpdate', () => ({
  useMarketNativeChartPriceUpdate: () => jest.fn(),
}));
jest.mock('../hooks/useStockPortfolioData', () => ({
  useStockPortfolioData: () => ({}),
}));
jest.mock('../hooks/useTokenDetail', () => ({
  useMarketTradingViewParams: () => ({
    networkId: 'evm--1',
    tokenAddress: '0xaapl',
  }),
}));
jest.mock('../hooks/useTradingViewSubIndicatorCount', () => ({
  useTradingViewSubIndicatorCount: () => [1, jest.fn()],
}));
jest.mock('./MobileSimpleChart', () => {
  const { useStockPriceSource } = jest.requireActual<
    typeof import('../hooks/useStockPriceSource')
  >('../hooks/useStockPriceSource');
  return {
    MOBILE_SIMPLE_CHART_HEIGHT: 308,
    MobileChartModeControl: () => null,
    MobileSimpleChart: () => {
      mockSimpleChart({ priceMode: useStockPriceSource().priceMode });
      return null;
    },
  };
});

const renderLayout = (isChartFullscreen = false) => (
  <MobileLayout
    disableTrade
    isChartFullscreen={isChartFullscreen}
    isTradingViewNative={mockPreferNative}
    onChartFullscreenChange={jest.fn()}
    onChartSwitch={jest.fn()}
  />
);

it('asks for the security report while a native token page waits for its first detail', () => {
  const pending = {
    ...(renderLayout().props as ComponentProps<typeof MobileLayout>),
    isInitialContentPending: true,
    networkId: 'sol--101',
    tokenAddress: 'route',
  };
  mockIsStockRoute = false;
  try {
    const view = render(<MobileLayout {...pending} />);
    expect(view.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(mockUseTokenSecurity).toHaveBeenLastCalledWith({
      tokenAddress: 'route',
      networkId: 'sol--101',
    });

    // A native coin has no contract, and a Swap lookup may still rewrite it.
    mockUseTokenSecurity.mockClear();
    view.rerender(<MobileLayout {...pending} isNative />);
    view.rerender(<MobileLayout {...pending} isLayoutPending />);
    expect(view.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(mockUseTokenSecurity).not.toHaveBeenCalled();
  } finally {
    mockIsStockRoute = true;
  }
});

it('resizes both read-only extension pages to their measured viewport', () => {
  const isExtension = jest.replaceProperty(platformEnv, 'isExtension', true);
  const isNative = jest.replaceProperty(platformEnv, 'isNative', false);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  try {
    const { container } = render(
      <LegacyMobileLayout
        disableTrade
        isChartFullscreen={false}
        isTradingViewNative={false}
        onChartFullscreenChange={jest.fn()}
        onChartSwitch={jest.fn()}
      />,
    );
    const expectPageHeights = (height: number) => {
      act(() => {
        mockViewportLayout?.({ nativeEvent: { layout: { height } } });
      });
      expect(
        container.querySelectorAll(`[data-stack-height="${height}"]`),
      ).toHaveLength(2);
    };
    expectPageHeights(500);
    expectPageHeights(420);
  } finally {
    isExtension.restore();
    isNative.restore();
    isNativeIOS.restore();
    mockViewportLayout = undefined;
  }
});

it('leaves the drawing tools to the desktop layout in a small web window', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', false);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  jest.clearAllMocks();
  mockChartMode = 'pro';
  mockPreferNative = true;
  mockStockDetail = { marketStatus: { isOpen: true } };
  mockStockDetailError = false;
  try {
    render(renderLayout());

    expect(mockNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ nativeControlsLayoutMode: 'mobile' }),
    );
    expect(mockNativeChart).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ enableDrawings: true }),
    );
  } finally {
    isNative.restore();
    isNativeIOS.restore();
  }
});

it('reserves the indicator bar height and preserves the touch handler supplied by the chart', () => {
  mockIsStockRoute = false;
  mockChartMode = 'pro';
  mockPreferNative = true;
  const onTouchScroll = jest.fn();
  const QuickBar = ({
    onTouchScroll: onScroll,
  }: {
    onTouchScroll: () => void;
  }) => <button onClick={onScroll}>Indicators</button>;
  try {
    const view = render(renderLayout());
    const onNativeIndicatorQuickBarChange =
      mockNativeChart.mock.calls.at(-1)?.[0].onNativeIndicatorQuickBarChange;
    act(() => {
      onNativeIndicatorQuickBarChange?.({
        status: 'visible',
        quickBar: <QuickBar onTouchScroll={onTouchScroll} />,
      });
    });
    const button = view.getByText('Indicators');
    expect(button.parentElement?.getAttribute('data-stack-height')).toBe('36');
    button.click();
    expect(onTouchScroll).toHaveBeenCalledTimes(1);
    act(() => {
      onNativeIndicatorQuickBarChange?.({ status: 'hidden', quickBar: null });
    });
    expect(view.queryByText('Indicators')).toBeNull();
  } finally {
    mockIsStockRoute = true;
    mockChartMode = 'simple';
  }
});

it('provides an initial header height on Android Pro token detail and reuses measured header and viewport heights', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  const isNativeAndroid = jest.replaceProperty(
    platformEnv,
    'isNativeAndroid',
    true,
  );
  jest.clearAllMocks();
  mockIsStockRoute = false;
  mockChartMode = 'pro';
  mockPreferNative = true;
  mockHeaderLayout = undefined;
  mockPageViewportLayout = undefined;
  mockAndroidTabContainerHeight = undefined;
  try {
    const first = render(renderLayout());
    expect(
      mockMobileInformationTabs.mock.calls.at(-1)?.[0].initialHeaderHeight,
    ).toBeGreaterThan(0);

    act(() => {
      mockPageViewportLayout?.({
        nativeEvent: { layout: { width: 402, height: 690 } },
      });
      mockHeaderLayout?.({
        nativeEvent: { layout: { width: 402, height: 532 } },
      });
    });
    first.unmount();

    mockMobileInformationTabs.mockClear();
    mockAndroidTabContainerHeight = undefined;
    const second = render(renderLayout());
    expect(mockMobileInformationTabs).toHaveBeenLastCalledWith({
      initialHeaderHeight: 532,
    });
    expect(mockAndroidTabContainerHeight).toBe(690);
    second.unmount();
  } finally {
    mockIsStockRoute = true;
    isNative.restore();
    isNativeIOS.restore();
    isNativeAndroid.restore();
  }
});

it('accounts for the converted-price row in initial header height and cache key on USD-to-non-USD remount', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  const isNativeAndroid = jest.replaceProperty(
    platformEnv,
    'isNativeAndroid',
    true,
  );
  jest.clearAllMocks();
  mockIsStockRoute = false;
  mockChartMode = 'simple';
  mockPreferNative = true;
  mockCurrencyId = 'usd';
  mockTabSceneWindow = { width: 412, height: 915 };
  mockSafeAreaInsets = { top: 24, bottom: 16 };
  mockHeaderLayout = undefined;
  try {
    const usdView = render(renderLayout());
    const usdEstimate =
      mockMobileInformationTabs.mock.calls.at(-1)?.[0].initialHeaderHeight;
    expect(usdEstimate).toBeGreaterThan(0);

    act(() => {
      mockHeaderLayout?.({
        nativeEvent: { layout: { width: 412, height: 480 } },
      });
    });
    usdView.unmount();

    mockMobileInformationTabs.mockClear();
    mockCurrencyId = 'cny';
    const cnyView = render(renderLayout());
    const cnyEstimate =
      mockMobileInformationTabs.mock.calls.at(-1)?.[0].initialHeaderHeight;
    expect(cnyEstimate).toBe((usdEstimate ?? 0) + 16);
    expect(cnyEstimate).not.toBe(480);

    act(() => {
      mockHeaderLayout?.({
        nativeEvent: { layout: { width: 412, height: 498 } },
      });
    });
    cnyView.unmount();

    mockMobileInformationTabs.mockClear();
    const cnyRemount = render(renderLayout());
    expect(mockMobileInformationTabs).toHaveBeenLastCalledWith({
      initialHeaderHeight: 498,
    });
    cnyRemount.unmount();
  } finally {
    mockIsStockRoute = true;
    mockCurrencyId = 'usd';
    mockTabSceneWindow = { width: 402, height: 874 };
    mockSafeAreaInsets = { top: 0, bottom: 0 };
    isNative.restore();
    isNativeIOS.restore();
    isNativeAndroid.restore();
  }
});

it('refreshes Android viewport height when safe-area insets or orientation change', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  const isNativeAndroid = jest.replaceProperty(
    platformEnv,
    'isNativeAndroid',
    true,
  );
  jest.clearAllMocks();
  mockIsStockRoute = false;
  mockChartMode = 'pro';
  mockPreferNative = true;
  mockTabSceneWindow = { width: 430, height: 932 };
  mockSafeAreaInsets = { top: 24, bottom: 20 };
  mockPageViewportLayout = undefined;
  mockAndroidTabContainerHeight = undefined;
  try {
    const view = render(renderLayout());
    act(() => {
      mockPageViewportLayout?.({
        nativeEvent: { layout: { width: 430, height: 740 } },
      });
    });
    expect(mockAndroidTabContainerHeight).toBe(740);

    // Rotate to landscape: must drop the stale portrait height instead of
    // keeping 740 until a new layout arrives.
    mockTabSceneWindow = { width: 932, height: 430 };
    mockSafeAreaInsets = { top: 0, bottom: 16 };
    view.rerender(renderLayout());
    expect(mockAndroidTabContainerHeight).toBe(430 - 16 - 158);

    act(() => {
      mockPageViewportLayout?.({
        nativeEvent: { layout: { width: 932, height: 310 } },
      });
    });
    expect(mockAndroidTabContainerHeight).toBe(310);

    // Rotate back to portrait: immediately restores the cached portrait height.
    mockTabSceneWindow = { width: 430, height: 932 };
    mockSafeAreaInsets = { top: 24, bottom: 20 };
    view.rerender(renderLayout());
    expect(mockAndroidTabContainerHeight).toBe(740);
    view.unmount();
  } finally {
    mockIsStockRoute = true;
    mockTabSceneWindow = { width: 402, height: 874 };
    mockSafeAreaInsets = { top: 0, bottom: 0 };
    isNative.restore();
    isNativeIOS.restore();
    isNativeAndroid.restore();
  }
});

it('keeps the measured portrait viewport during regular iPhone fullscreen rotation', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  const isNativeAndroid = jest.replaceProperty(
    platformEnv,
    'isNativeAndroid',
    false,
  );
  jest.clearAllMocks();
  mockIsStockRoute = false;
  mockTokenAddress = '0xiphone-fullscreen';
  mockChartMode = 'pro';
  mockPreferNative = true;
  mockTabSceneWindow = { width: 393, height: 852 };
  mockSafeAreaInsets = { top: 59, bottom: 34 };
  mockPageViewportLayout = undefined;
  try {
    const view = render(renderLayout(false));
    act(() => {
      mockPageViewportLayout?.({
        nativeEvent: { layout: { width: 393, height: 680 } },
      });
    });
    const portraitChartHeight =
      view.container
        .querySelector('[data-stack-height]')
        ?.getAttribute('data-stack-height') ?? undefined;
    expect(portraitChartHeight).toBeTruthy();

    // Entering fullscreen rotates the iPhone window to landscape; keep the
    // measured portrait height instead of shrinking the inline chart.
    mockTabSceneWindow = { width: 852, height: 393 };
    mockSafeAreaInsets = { top: 0, bottom: 21 };
    view.rerender(renderLayout(true));
    expect(
      view.container
        .querySelector('[data-stack-height]')
        ?.getAttribute('data-stack-height'),
    ).toBe(portraitChartHeight);

    view.unmount();
  } finally {
    mockIsStockRoute = true;
    mockTokenAddress = '0xaapl';
    mockTabSceneWindow = { width: 402, height: 874 };
    mockSafeAreaInsets = { top: 0, bottom: 0 };
    isNative.restore();
    isNativeIOS.restore();
    isNativeAndroid.restore();
  }
});

it('isolates cached header heights per token identity', () => {
  const isNative = jest.replaceProperty(platformEnv, 'isNative', true);
  const isNativeIOS = jest.replaceProperty(platformEnv, 'isNativeIOS', false);
  const isNativeAndroid = jest.replaceProperty(
    platformEnv,
    'isNativeAndroid',
    true,
  );
  jest.clearAllMocks();
  mockIsStockRoute = false;
  mockChartMode = 'simple';
  mockPreferNative = true;
  mockCurrencyId = 'usd';
  mockTabSceneWindow = { width: 412, height: 915 };
  mockSafeAreaInsets = { top: 24, bottom: 16 };
  mockHeaderLayout = undefined;
  try {
    mockTokenAddress = '0xtagged';
    const taggedView = render(renderLayout());
    const baselineEstimate =
      mockMobileInformationTabs.mock.calls.at(-1)?.[0].initialHeaderHeight;
    act(() => {
      mockHeaderLayout?.({
        nativeEvent: { layout: { width: 412, height: 524 } },
      });
    });
    taggedView.unmount();

    mockMobileInformationTabs.mockClear();
    mockTokenAddress = '0xuntagged';
    const untaggedView = render(renderLayout());
    expect(mockMobileInformationTabs).toHaveBeenLastCalledWith({
      initialHeaderHeight: baselineEstimate,
    });
    untaggedView.unmount();

    mockMobileInformationTabs.mockClear();
    mockTokenAddress = '0xtagged';
    const taggedRemount = render(renderLayout());
    expect(mockMobileInformationTabs).toHaveBeenLastCalledWith({
      initialHeaderHeight: 524,
    });
    taggedRemount.unmount();
  } finally {
    mockIsStockRoute = true;
    mockTokenAddress = '0xaapl';
    mockTabSceneWindow = { width: 402, height: 874 };
    mockSafeAreaInsets = { top: 0, bottom: 0 };
    isNative.restore();
    isNativeIOS.restore();
    isNativeAndroid.restore();
  }
});

describe.each([
  ['simple', true],
  ['pro', true],
  ['pro', false],
] as const)(
  '%s mobile stock chart initialization (native=%s)',
  (mode, preferNative) => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockChartMode = mode;
      mockPreferNative = preferNative;
      mockStockDetail = undefined;
      mockStockDetailError = false;
    });

    it.each([
      ['open', 'share'],
      ['closed', 'token'],
      ['failed', 'token'],
    ] as const)(
      'waits for the %s market default before mounting a chart',
      (status, source) => {
        const view = render(renderLayout());
        expect(view.getByTestId('chart-loading')).toBeTruthy();
        expect(mockSimpleChart).not.toHaveBeenCalled();
        expect(mockNativeChart).not.toHaveBeenCalled();
        expect(mockWebViewChart).not.toHaveBeenCalled();

        mockStockDetail =
          status === 'failed'
            ? undefined
            : { marketStatus: { isOpen: status === 'open' } };
        mockStockDetailError = status === 'failed';
        view.rerender(renderLayout());
        expect(view.queryByTestId('chart-loading')).toBeNull();
        if (mode === 'simple') {
          expect(mockSimpleChart).toHaveBeenLastCalledWith({
            priceMode: source,
          });
        } else if (!preferNative && source === 'token') {
          expect(mockWebViewChart).toHaveBeenLastCalledWith(
            expect.objectContaining({ tokenAddress: '0xaapl' }),
          );
          expect(mockNativeChart).not.toHaveBeenCalled();
        } else {
          expect(mockNativeChart).toHaveBeenLastCalledWith(
            expect.objectContaining({
              source: expect.objectContaining({
                kind: source === 'share' ? 'stock' : 'market',
              }),
            }),
          );
        }
      },
    );
  },
);

it('forwards isTokenDetailRequestPending through LegacyMobileLayout to InformationPanel', () => {
  jest.clearAllMocks();
  mockIsStockRoute = false;
  try {
    render(
      <LegacyMobileLayout
        isChartFullscreen={false}
        isTradingViewNative={false}
        isTokenDetailRequestPending={false}
        onChartFullscreenChange={jest.fn()}
        onChartSwitch={jest.fn()}
      />,
    );
    expect(mockInformationPanel).toHaveBeenLastCalledWith(
      expect.objectContaining({
        isTokenDetailRequestPending: false,
      }),
    );
  } finally {
    mockIsStockRoute = true;
  }
});
