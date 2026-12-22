/** @jest-environment jsdom */
import React, { useEffect, useRef } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/native';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import { resolveSwapMarketAsset } from '../utils/resolveSwapMarketAsset';

import { MarketDetailV2 } from './MarketDetailV2';

const mockState: {
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  stackMountCount: number;
  layoutFireCount: number;
  isHeaderHeightSettled: boolean;
  isInitialTokenDetailPending: boolean;
  isMarketAssetResolving: boolean;
  retryMarketAsset?: () => void;
  currentTokenDetailPreview?: IMarketTokenDetailPreview;
  stockDetail: {
    isStockRoute: boolean;
    selectedTokenVariant?: { networkId: string; contractAddress: string };
    isTokenVariantPending: boolean;
    stockPreview?: { symbol?: string; name?: string };
    priceSource: {
      isPriceSourceReady: boolean;
      sharePriceAvailable: boolean;
      handlePriceModeChange?: (source: 'share' | 'token') => void;
    };
  };
  routeParams: Record<string, unknown>;
} = {
  nativeModules: {},
  stackMountCount: 0,
  layoutFireCount: 0,
  isHeaderHeightSettled: true,
  isInitialTokenDetailPending: false,
  isMarketAssetResolving: false,
  retryMarketAsset: undefined,
  currentTokenDetailPreview: undefined,
  stockDetail: {
    isStockRoute: false,
    selectedTokenVariant: undefined,
    isTokenVariantPending: false,
    stockPreview: undefined,
    priceSource: {
      isPriceSourceReady: true,
      sharePriceAvailable: false,
      handlePriceModeChange: undefined,
    },
  },
  routeParams: {},
};

const mockResolveSwapMarketAsset = jest.mocked(resolveSwapMarketAsset);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  StatusBar: () => null,
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
}));

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    markBootSuccess: jest.fn(),
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
    isNativeIOS26Plus: true,
    isNativeIOSPad: false,
    isDesktop: false,
    isWeb: false,
    isExtension: false,
    isNativeBackgroundThread: false,
  },
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/BootRecovery/index.native')
  >('@onekeyhq/shared/src/modules/BootRecovery/index.native'),
);

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () =>
    jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native')
    >(
      '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native',
    ),
);

jest.mock('@react-navigation/elements', () => ({
  useHeaderHeight: () => 100,
}));

jest.mock('@react-navigation/native', () => ({
  NavigationContext: React.createContext(undefined),
  useFocusEffect: () => undefined,
  useIsFocused: () => true,
  useRoute: () => ({ params: mockState.routeParams }),
}));

jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  useThemeName: () => 'dark',
}));

jest.mock('../../../../../components/src/hocs', () => ({
  useIsModalPage: () => false,
}));

jest.mock('../../../../../components/src/layouts/Page/hooks', () => ({
  useIsIpadModalPage: () => false,
}));

jest.mock(
  '../../../../../components/src/layouts/Page/iPadModalPageContext',
  () => ({
    iPadModalPageContext: React.createContext(undefined),
    useIPadModalPageSizeChange: () => ({
      layout: undefined,
      onPageLayout: undefined,
    }),
  }),
);

jest.mock(
  '../../../../../components/src/layouts/Page/PageOverlayOwner',
  () => ({
    PageOverlayOwner: ({ children }: { children?: ReactNode }) => (
      <>{children}</>
    ),
  }),
);

jest.mock('../../../../../components/src/primitives', () => {
  const Stack = ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
  }) => {
    const firedRef = useRef(false);
    const onLayoutRef = useRef(onLayout);
    onLayoutRef.current = onLayout;
    useEffect(() => {
      mockState.stackMountCount += 1;
      if (!firedRef.current && onLayoutRef.current) {
        firedRef.current = true;
        mockState.layoutFireCount += 1;
        onLayoutRef.current({
          nativeEvent: { layout: { width: 390, height: 844 } },
        });
      }
    }, []);
    return <div data-testid="basic-page-stack">{children}</div>;
  };
  return {
    Stack,
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

jest.mock('@onekeyhq/components', () => {
  const View = ({
    children,
    testID,
    opacity,
  }: PropsWithChildren<{ testID?: string; opacity?: number }>) => (
    <div data-testid={testID} data-opacity={opacity}>
      {children}
    </div>
  );
  const Page = Object.assign(
    ({
      children,
      reportIOSBootRecoveryReady,
    }: PropsWithChildren<{ reportIOSBootRecoveryReady?: boolean }>) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BasicPage } =
        require('../../../../../components/src/layouts/Page/BasicPage.native') as typeof import('../../../../../components/src/layouts/Page/BasicPage.native');
      return (
        <BasicPage reportIOSBootRecoveryReady={reportIOSBootRecoveryReady}>
          {children}
        </BasicPage>
      );
    },
    { Header: () => null, Body: View },
  );

  return {
    useThemeName: () => 'dark',
    BACK_SWIPE_EDGE_WIDTH: 30,
    Button: ({
      children,
      onPress,
      testID,
    }: PropsWithChildren<{ onPress?: () => void; testID?: string }>) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    HeaderScrollGestureContext: React.createContext({
      gestures: [],
      excludeStartEdgeWidth: 0,
    }),
    Page,
    SizableText: View,
    Stack: View,
    rootNavigationRef: { current: null },
    useBackSwipeEdgeWidth: () => 30,
    useIsModalPage: () => false,
    useIsOverlayPage: () => true,
    useMedia: () => ({ md: true, gtLg: false }),
    usePreventRemove: () => undefined,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    useTabSceneWindow: () => ({ width: 390, height: 844 }),
  };
});

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  getRootRoutersLength: () => 1,
  useRouteIsFocused: () => true,
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => {
  const actionsRef = {
    current: {
      prepareStockTokenDetail: jest.fn(),
      prepareTokenDetailPreview: jest.fn(),
      clearTokenDetail: jest.fn(),
    },
  };
  return {
    useTokenDetailActions: () => actionsRef,
    useTokenDetailPreviewAtom: () => [mockState.currentTokenDetailPreview],
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { marketWatchListV2: 'marketWatchListV2' },
  useMarketDetailChartDisplayModePersistAtom: () => [{ mode: 'simple' }],
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: { navigation: { homeTokenNavigation: jest.fn() } },
  },
}));

jest.mock(
  '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone',
  () => ({
    isFoldableIPhone: () => false,
  }),
);

jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));

jest.mock('../../../provider/TradingViewEmbedGlobalPreload', () => ({
  TradingViewEmbedGlobalPreload: () => null,
}));

jest.mock('../../Earn/hooks/useHeaderHeightCacheKey', () => ({
  useHeaderHeightCacheKey: () => 'default',
}));

jest.mock('../../Earn/hooks/useNativeStackHeaderHeightEstimate', () => ({
  useNativeStackHeaderHeightEstimate: () => 100,
}));

jest.mock('../../Earn/hooks/useSettledHeaderHeight', () => ({
  useSettledHeaderHeight: () => ({
    paddingTop: 100,
    isSettled: mockState.isHeaderHeightSettled,
  }),
}));

jest.mock('../hooks', () => ({
  useMarketDetailLeaveAnalytics: () => undefined,
  useMarketEnterAnalytics: () => undefined,
}));

jest.mock('../MarketTabLayout/MarketTwoColumnContext', () => ({
  useMarketTwoColumn: () => ({ setChartFullscreen: jest.fn() }),
}));

jest.mock('../MarketWatchListProviderMirrorV2', () => ({
  MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));

jest.mock('../utils/marketDetailAnalytics', () => ({
  MarketDetailAnalyticsProvider: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
  logMarketDetailChartModeSwitch: jest.fn(),
  resolveMarketDetailAnalyticsAsset: () => ({ detailKind: 'token' }),
}));

jest.mock('../utils/marketDetailNavigation', () => ({
  finishMarketDetailTabBarTransition: jest.fn(),
  getMarketDetailIOSNavigationOptions: () => undefined,
  isMarketTabDetailRoute: () => true,
  isSwapStockTripEnded: () => false,
  markSwapTokenLookupResolved: jest.fn(),
}));

jest.mock('../utils/resolveSwapMarketAsset', () => ({
  resolveSwapMarketAsset: jest.fn(),
}));

jest.mock('./components/MarketDetailHeader', () => ({
  MarketDetailHeader: () => <div data-testid="market-detail-header" />,
}));

jest.mock('./components/MarketDetailInvalidParamsFallback', () => ({
  MarketDetailInvalidParamsFallback: () => <div data-testid="invalid-params" />,
}));

jest.mock('./hooks', () => ({
  BtcMetadataProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  StockDetailProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useAutoRefreshTokenDetail: () => ({
    marketAssetDetail: undefined,
    isMarketAssetDetailLoading: false,
    isInitialTokenDetailPending: mockState.isInitialTokenDetailPending,
    legacyDetailSwrKey: undefined,
  }),
  useStockDetail: () => mockState.stockDetail,
}));

jest.mock('./hooks/MarketSimpleChartRangeChangeContext', () => ({
  MarketSimpleChartRangeChangeProvider: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));

jest.mock('./hooks/useAutoRefreshTokenDetail', () => ({
  useSyncMarketCurrentTokenLiveData: () => undefined,
}));

jest.mock('./hooks/useLegacyMarketAsset', () => ({
  useLegacyMarketAsset: () => ({ assetParams: undefined }),
}));

jest.mock('./hooks/useMarketDetailBackNavigation', () => ({
  useSwapStockBackTrip: () => undefined,
}));

jest.mock('./hooks/useMarketDetailChartMode', () => ({
  useMarketDetailChartMode: () => ({
    isTradingViewNative: true,
    toggleChartMode: jest.fn(),
  }),
}));

jest.mock('./hooks/useMarketDetailTabBarVisibility', () => ({
  useMarketDetailTabBarVisibility: () => undefined,
}));

jest.mock('./hooks/usePendingMarketAsset', () => ({
  usePendingMarketAsset: () => ({
    isResolving: mockState.isMarketAssetResolving,
    retry: mockState.retryMarketAsset,
  }),
}));

jest.mock('./hooks/useSyncMarketWidgetQuote', () => ({
  useSyncMarketWidgetQuote: () => undefined,
}));

jest.mock('./layouts/MarketDetailResponsiveLayout', () => ({
  MarketDetailResponsiveLayout: ({
    isLayoutPending,
    isInitialContentPending,
    pendingMarketAsset,
  }: {
    isLayoutPending?: boolean;
    isInitialContentPending?: boolean;
    pendingMarketAsset?: unknown;
  }) => {
    if (
      !mockState.stockDetail.isStockRoute &&
      !pendingMarketAsset &&
      (isLayoutPending || isInitialContentPending)
    ) {
      return <div data-testid="market-detail-initial-loading" />;
    }
    return (
      <div data-testid="market-detail-content">
        {mockState.stockDetail.isStockRoute &&
        !pendingMarketAsset &&
        mockState.stockDetail.priceSource.sharePriceAvailable ? (
          <div>
            <button
              type="button"
              data-testid="stock-mobile-price-mode-share"
              onClick={() =>
                mockState.stockDetail.priceSource.handlePriceModeChange?.(
                  'share',
                )
              }
            >
              Share
            </button>
            <button
              type="button"
              data-testid="stock-mobile-price-mode-token"
              onClick={() =>
                mockState.stockDetail.priceSource.handlePriceModeChange?.(
                  'token',
                )
              }
            >
              Token
            </button>
          </div>
        ) : null}
      </div>
    );
  },
}));

jest.mock('./utils/marketDetailPagePreload', () => ({
  preloadMarketDetailV2BodyModules: jest.fn(),
}));

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createIOSNativeModuleMock(generation = 23) {
  return {
    getRuntimeGeneration: jest.fn(async () => generation),
    getRuntimeGenerationForRuntime: jest.fn(async () => generation),
    markMainUIReady: jest.fn(async () => true),
    markMainUIReadyWithToken: jest.fn<
      Promise<boolean>,
      [number, string, boolean, string]
    >(async () => true),
    revokeMainUIReady: jest.fn(async () => true),
    waitForMainUIStabilityProbe: jest.fn(() => new Promise(() => undefined)),
    ackMainUIStabilityProbe: jest.fn(async () => true),
  };
}

function createNavigation(
  onSetParams?: (next: Record<string, unknown>) => void,
) {
  return {
    isFocused: () => true,
    addListener: () => () => undefined,
    getState: () => ({ routeNames: [ETabMarketRoutes.MarketDetailV2] }),
    setOptions: jest.fn(),
    setParams: jest.fn((next: Record<string, unknown>) => onSetParams?.(next)),
  };
}

function buildProps(
  params: Record<string, unknown>,
  navigation: ReturnType<typeof createNavigation>,
) {
  mockState.routeParams = params;
  return {
    route: {
      key: 'market-detail-v2',
      name: ETabMarketRoutes.MarketDetailV2,
      params,
    },
    navigation,
  } as unknown as ComponentProps<typeof MarketDetailV2>;
}

async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('MarketDetailV2 iOS boot recovery readiness regression', () => {
  beforeEach(() => {
    mockResolveSwapMarketAsset.mockReset();
    mockState.stackMountCount = 0;
    mockState.layoutFireCount = 0;
    mockState.isHeaderHeightSettled = true;
    mockState.isInitialTokenDetailPending = false;
    mockState.isMarketAssetResolving = false;
    mockState.retryMarketAsset = undefined;
    mockState.currentTokenDetailPreview = undefined;
    mockState.stockDetail = {
      isStockRoute: false,
      selectedTokenVariant: undefined,
      isTokenVariantPending: false,
      stockPreview: undefined,
      priceSource: {
        isPriceSourceReady: true,
        sharePriceAvailable: false,
        handlePriceModeChange: undefined,
      },
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    cleanup();
  });

  it('gates initial loading shell, reports content without a second onLayout, and revokes on deep-link route change', async () => {
    const iosMod = createIOSNativeModuleMock(23);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createNavigation();

    mockState.isInitialTokenDetailPending = true;
    const initialParams = { network: 'evm--1', tokenAddress: '0xaaa' };

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(initialParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(mockState.stackMountCount).toBe(1);
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Initial token detail settles -> reports ready on same Page with no new onLayout.
    mockState.isInitialTokenDetailPending = false;
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(initialParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-content')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const readyToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Route changes to another token without preview -> enters pending spinner and revokes.
    mockState.isInitialTokenDetailPending = true;
    const nextParams = { network: 'evm--1', tokenAddress: '0xbbb' };
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(nextParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(23, readyToken);

    mockState.isInitialTokenDetailPending = false;
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(nextParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });

  it('handles swap asset lookup pending -> error retry -> in-flight revoke -> resolved content', async () => {
    const iosMod = createIOSNativeModuleMock(25);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const firstLookup = createDeferred<{
      network: string;
      tokenAddress: string;
      isNative: boolean;
    }>();
    const retryLookup = createDeferred<{
      network: string;
      tokenAddress: string;
      isNative: boolean;
    }>();
    mockResolveSwapMarketAsset
      .mockReturnValueOnce(firstLookup.promise as never)
      .mockReturnValueOnce(retryLookup.promise as never);

    let currentParams: Record<string, unknown> = {
      network: 'evm--1',
      tokenAddress: '',
      isNative: true,
      swapTokenSymbol: 'ETH',
    };
    const rerenderRef: { current?: (ui: React.ReactElement) => void } = {};
    const navigation = createNavigation((next) => {
      currentParams = { ...currentParams, ...next };
      mockState.isInitialTokenDetailPending = true;
      rerenderRef.current?.(
        <NavigationContext.Provider value={navigation as never}>
          <MarketDetailV2 {...buildProps(currentParams, navigation)} />
        </NavigationContext.Provider>,
      );
    });

    const view = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(currentParams, navigation)} />
      </NavigationContext.Provider>,
    );
    rerenderRef.current = view.rerender;
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Lookup fails -> enabled retry button reports ready without a second onLayout.
    firstLookup.reject(new Error('lookup failed'));
    await flushMicrotasks();

    const retryButton = screen.getByTestId('market-asset-lookup-retry');
    expect(retryButton).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const errorToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Clicking retry clears lookupError -> back to spinner, revokes readiness.
    fireEvent.click(retryButton);
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(25, errorToken);

    // Retry resolves identity, token detail still pending -> remains gated until settled.
    retryLookup.resolve({
      network: 'evm--1',
      tokenAddress: '0xeth',
      isNative: true,
    });
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-initial-loading')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    mockState.isInitialTokenDetailPending = false;
    view.rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(currentParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-content')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });

  it('treats valid route preview and pendingMarketAsset preview as ready once body opacity is visible', async () => {
    const iosMod = createIOSNativeModuleMock(27);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createNavigation();

    // Body hidden (opacity=0) while header height settles blocks readiness even with valid preview.
    mockState.isHeaderHeightSettled = false;
    mockState.isInitialTokenDetailPending = true;
    const previewParams = {
      network: 'evm--1',
      tokenAddress: '0xaaa',
      legacyTokenPreview: {
        address: '0xaaa',
        networkId: 'evm--1',
        name: 'Token A',
        symbol: 'TKA',
        decimals: 18,
        price: 12.34,
        selectedAt: Date.now(),
      },
    };

    const { rerender, unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(previewParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Header height settles -> body opacity becomes 1 -> valid preview reports ready with no new layout.
    mockState.isHeaderHeightSettled = true;
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(previewParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-content')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    unmount();

    // pendingMarketAsset preview also reports ready instead of being treated as pure loading.
    mockState.stackMountCount = 0;
    mockState.layoutFireCount = 0;
    mockState.isMarketAssetResolving = true;
    mockState.isInitialTokenDetailPending = true;
    const pendingAssetParams = {
      network: '',
      tokenAddress: '',
      marketTokenId: 'shib',
      pendingMarketAsset: { symbol: 'SHIB', price: 0.000_01 },
    };

    render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(pendingAssetParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-content')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });

  it('reports cold stock detail without preview immediately when stock price controls are usable and holds steady past 25s', async () => {
    jest.useFakeTimers();
    const iosMod = createIOSNativeModuleMock(29);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createNavigation();
    const handlePriceModeChange = jest.fn();

    mockState.isInitialTokenDetailPending = true;
    mockState.stockDetail = {
      isStockRoute: true,
      selectedTokenVariant: undefined,
      isTokenVariantPending: true,
      stockPreview: undefined,
      priceSource: {
        isPriceSourceReady: false,
        sharePriceAvailable: true,
        handlePriceModeChange,
      },
    };
    const stockParams = { stockId: 'AAPL', network: '', tokenAddress: '' };

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-content')).toBeTruthy();
    expect(screen.queryByTestId('market-detail-initial-loading')).toBeNull();
    fireEvent.click(screen.getByTestId('stock-mobile-price-mode-share'));
    expect(handlePriceModeChange).toHaveBeenCalledWith('share');
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Hold initial quote/token requests pending past the 25s startup hang window.
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    await flushMicrotasks();

    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Transitioning to error fallback (sharePriceAvailable=false, isPriceSourceReady=true)
    // keeps readiness intact without revoking.
    mockState.stockDetail = {
      ...mockState.stockDetail,
      priceSource: {
        isPriceSourceReady: true,
        sharePriceAvailable: false,
        handlePriceModeChange,
      },
    };
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();
  });

  it('keeps cold stock detail gated while body opacity is 0 even when stock price controls are available', async () => {
    const iosMod = createIOSNativeModuleMock(31);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createNavigation();

    mockState.isHeaderHeightSettled = false;
    mockState.isInitialTokenDetailPending = true;
    mockState.stockDetail = {
      isStockRoute: true,
      selectedTokenVariant: undefined,
      isTokenVariantPending: true,
      stockPreview: undefined,
      priceSource: {
        isPriceSourceReady: false,
        sharePriceAvailable: true,
      },
    };
    const stockParams = { stockId: 'AAPL', network: '', tokenAddress: '' };

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(
      screen.getByTestId('market-detail-page').getAttribute('data-opacity'),
    ).toBe('0');
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    mockState.isHeaderHeightSettled = true;
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(
      screen.getByTestId('market-detail-page').getAttribute('data-opacity'),
    ).toBe('1');
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
  });

  it('gates cold stock detail without preview or usable price controls until price source settles, and reports immediately with stockPreview', async () => {
    const iosMod = createIOSNativeModuleMock(33);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createNavigation();

    mockState.isInitialTokenDetailPending = true;
    mockState.stockDetail = {
      isStockRoute: true,
      selectedTokenVariant: undefined,
      isTokenVariantPending: true,
      stockPreview: undefined,
      priceSource: {
        isPriceSourceReady: false,
        sharePriceAvailable: false,
      },
    };
    const stockParams = { stockId: 'AAPL', network: '', tokenAddress: '' };

    const { rerender, unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.queryByTestId('stock-mobile-price-mode-share')).toBeNull();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Once stock price source resolves (or errors with fallback), reports ready without new layout.
    mockState.stockDetail = {
      ...mockState.stockDetail,
      priceSource: {
        isPriceSourceReady: true,
        sharePriceAvailable: false,
      },
    };
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    unmount();

    // With a valid stockPreview, reports ready immediately even while pending and without price controls.
    mockState.stackMountCount = 0;
    mockState.layoutFireCount = 0;
    mockState.stockDetail = {
      isStockRoute: true,
      selectedTokenVariant: undefined,
      isTokenVariantPending: true,
      stockPreview: { symbol: 'AAPL', name: 'Apple' },
      priceSource: {
        isPriceSourceReady: false,
        sharePriceAvailable: false,
      },
    };

    render(
      <NavigationContext.Provider value={navigation as never}>
        <MarketDetailV2 {...buildProps(stockParams, navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });
});
