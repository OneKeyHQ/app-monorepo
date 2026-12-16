/** @jest-environment jsdom */
import { getPathFromState } from '@react-navigation/core';
import { StackRouter } from '@react-navigation/routers';
import { act, renderHook } from '@testing-library/react';

import { navigateToMarketTokenDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/navigateToMarketTokenDetail';
import { useMobileStockSelectorNavigation } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMobileStockSelectorNavigation';
import { finishMarketDetailTabBarTransition } from '@onekeyhq/kit/src/views/Market/utils/marketDetailNavigation';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketStockDetailRouteParams } from '@onekeyhq/shared/src/routes';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';

import {
  hasExplicitMarketStockTokenIdentity,
  shouldRetainCurrentStockTokenDetail,
  useToMarketStockDetailPage,
} from './useToMarketStockDetailPage';

const mockReplace = jest.fn();
const mockSetParams = jest.fn();
const mockPopToTop = jest.fn();
const mockPush = jest.fn();
const mockSwitchTabAsync = jest.fn<Promise<void>, [unknown]>(() =>
  Promise.resolve(),
);
let mockIsModalPage = false;
let mockCurrentRouteName: string = ETabMarketRoutes.MarketDetailV2;
let mockCurrentRouteParams: Partial<IMarketStockDetailRouteParams> | undefined;
let mockTravelMode = false;
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/dismissMobileTokenSelectorKeyboard',
  () => ({
    dismissMobileTokenSelectorKeyboard: jest.fn(),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload',
  () => ({
    prewarmMarketTokenDetailPreviewImages: jest.fn(),
  }),
);
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({
      profile: { kind: mockTravelMode ? 'travel-mode' : 'normal' },
    }),
  },
}));
jest.mock('@react-navigation/native', () => {
  const { CommonActions, StackActions } = jest.requireActual<
    typeof import('@react-navigation/routers')
  >('@react-navigation/routers');
  return {
    CommonActions,
    StackActions,
    useRoute: () => ({
      name: mockCurrentRouteName,
      params: mockCurrentRouteParams,
    }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    replace: mockReplace,
    setParams: mockSetParams,
    popToTop: mockPopToTop,
    push: mockPush,
  }),
}));

const mockPrepareStockTokenDetail = jest.fn();
const mockOpenExtensionMarketStockDetail = jest.fn<Promise<void>, [unknown]>(
  () => Promise.resolve(),
);
const mockPreloadMarketDetailV2Page = jest.fn(() => Promise.resolve());
const mockGetRootState = jest.fn();
const mockGetCurrentRoute = jest.fn();
type IStackAction = Parameters<
  ReturnType<typeof StackRouter>['getStateForAction']
>[1];
const mockDispatch = jest.fn<void, [IStackAction]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      openExtensionMarketStockDetail: (params: unknown) =>
        mockOpenExtensionMarketStockDetail(params),
    },
  },
}));

jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => false,
  ESplitViewType: { UNKNOWN: 'UNKNOWN' },
  rootNavigationRef: {
    current: {
      getRootState: (): unknown => mockGetRootState() as unknown,
      getCurrentRoute: (): unknown => mockGetCurrentRoute() as unknown,
      dispatch: (action: IStackAction) => mockDispatch(action),
      navigate: jest.fn(),
    },
  },
  switchTabAsync: (route: unknown) => mockSwitchTabAsync(route),
  useIsModalPage: () => mockIsModalPage,
  useMedia: () => ({ gtLg: true }),
  useSplitViewType: () => 'UNKNOWN',
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useTokenDetailActions: () => ({
    current: { prepareStockTokenDetail: mockPrepareStockTokenDetail },
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload',
  () => ({
    preloadMarketDetailV2Page: () => mockPreloadMarketDetailV2Page(),
  }),
);

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    CleanTokenDetailInTabletDetailView: 'CleanTokenDetailInTabletDetailView',
    HideTabBar: 'HideTabBar',
  },
  appEventBus: { emit: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: true,
    isExtensionUiPopup: false,
    isExtensionUiSidePanel: false,
    isNative: false,
    isWeb: false,
  },
}));

jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({
  closeExtensionPopupAfterExpandTabOpen: jest.fn(),
}));

const mockNavigate: jest.Mock = jest.requireMock('@onekeyhq/components')
  .rootNavigationRef.current.navigate;
const mockedPlatformEnv = platformEnv as typeof platformEnv & {
  isExtensionUiPopup: boolean;
  isExtensionUiSidePanel: boolean;
  isDesktop: boolean;
  isNative: boolean;
  isWeb: boolean;
};
const mockCloseExtensionPopupAfterExpandTabOpen = jest.mocked(
  closeExtensionPopupAfterExpandTabOpen,
);

describe('shouldRetainCurrentStockTokenDetail', () => {
  const sameStock = {
    currentHasExplicitToken: false,
    currentStockId: 'AAPL',
    nextHasTokenParams: false,
    nextStockId: 'aapl',
    replaceCurrentDetail: true,
  };

  it('keeps an unresolved same-stock reselection', () => {
    expect(shouldRetainCurrentStockTokenDetail(sameStock)).toBe(true);
  });

  it('does not keep an explicit variant when the base stock is reselected', () => {
    expect(
      shouldRetainCurrentStockTokenDetail({
        ...sameStock,
        currentHasExplicitToken: true,
      }),
    ).toBe(false);
  });

  it('does not keep a different stock', () => {
    expect(
      shouldRetainCurrentStockTokenDetail({
        ...sameStock,
        nextStockId: 'GOOG',
      }),
    ).toBe(false);
  });
});

describe('hasExplicitMarketStockTokenIdentity', () => {
  it('treats a contract address as an explicit variant', () => {
    expect(hasExplicitMarketStockTokenIdentity({ tokenAddress: '0xabc' })).toBe(
      true,
    );
  });

  it('treats a native coin as an explicit variant', () => {
    expect(hasExplicitMarketStockTokenIdentity({ isNative: true })).toBe(true);
  });

  it('ignores an unresolved stock route', () => {
    expect(
      hasExplicitMarketStockTokenIdentity({
        isNative: false,
        tokenAddress: '',
      }),
    ).toBe(false);
  });
});

describe('useToMarketStockDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTravelMode = false;
    mockedPlatformEnv.isExtensionUiPopup = false;
    mockedPlatformEnv.isExtensionUiSidePanel = false;
    mockedPlatformEnv.isDesktop = true;
    mockedPlatformEnv.isNative = false;
    Object.assign(mockedPlatformEnv, {
      isNativeIOS: false,
      isNativeAndroid: false,
    });
    mockedPlatformEnv.isWeb = false;
    mockIsModalPage = false;
    mockCurrentRouteName = ETabMarketRoutes.MarketDetailV2;
    mockCurrentRouteParams = undefined;
    mockGetRootState.mockReturnValue(undefined);
    mockGetCurrentRoute.mockReturnValue(undefined);
    mockDispatch.mockReset();
  });

  afterEach(() => {
    finishMarketDetailTabBarTransition();
  });

  it('reports that travel mode suppressed navigation', async () => {
    mockTravelMode = true;
    const { result } = renderHook(() => useToMarketStockDetailPage());
    await expect(result.current('AAPL')).resolves.toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPreloadMarketDetailV2Page).not.toHaveBeenCalled();
  });

  it('propagates native preload failure without navigating', async () => {
    mockedPlatformEnv.isNative = true;
    mockPreloadMarketDetailV2Page.mockRejectedValueOnce(
      new Error('Preload failed'),
    );
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await expect(result.current('AAPL')).rejects.toThrow('Preload failed');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('stops obsolete navigation after native preloading', async () => {
    mockedPlatformEnv.isNative = true;
    let complete = () => {};
    mockPreloadMarketDetailV2Page.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    let isCurrent = true;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    const pending = result.current('AAPL', {
      isCurrentRequest: () => isCurrent,
    });
    isCurrent = false;
    complete();
    await expect(pending).resolves.toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('reports successful navigation', async () => {
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await expect(result.current('AAPL')).resolves.toBe(true);
    expect(mockPush).toHaveBeenCalled();
  });

  it.each([
    ['native', '123.45'],
    ['native', 'NaN'],
    ['native', 'Infinity'],
    ['native', '-1'],
    ['web', '123.45'],
    ['desktop', '123.45'],
  ] as const)(
    'passes only valid share snapshots to the native route (%s, %s)',
    async (platform, price) => {
      mockedPlatformEnv.isNative = platform === 'native';
      mockedPlatformEnv.isDesktop = platform === 'desktop';
      mockedPlatformEnv.isWeb = platform === 'web';
      const { result } = renderHook(() => useToMarketStockDetailPage());
      await act(async () => {
        await result.current({
          stockId: 'AAPL',
          symbol: 'AAPL',
          name: 'Apple',
          logoUrl: '',
          price,
          priceChange24hPercent: '1.5',
        });
      });
      const navigationArgs = mockNavigate.mock.calls[0] as [
        unknown,
        { params: { params: IMarketStockDetailRouteParams } },
      ];
      const params = navigationArgs[1].params.params;
      if (platform === 'native' && price === '123.45')
        expect(params.stockPreviewQuote).toEqual({
          source: 'share',
          price: '123.45',
          priceChange24hPercent: '1.5',
        });
      else {
        expect(params.stockPreviewQuote).toBeUndefined();
      }
      if (platform !== 'native') {
        const path = getPathFromState(
          { routes: [{ name: 'MarketStockDetail', params }] },
          { screens: { MarketStockDetail: 'market/stock/:stockId' } },
        );
        expect(path).not.toContain('stockPreviewQuote');
        expect(decodeURIComponent(path)).not.toContain('[object Object]');
      }
    },
  );

  it('resets the tab stack before opening a different detail type on web', async () => {
    mockedPlatformEnv.isDesktop = false;
    mockedPlatformEnv.isWeb = true;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await act(async () => {
      await result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: 'aapl.png',
      });
    });
    expect(mockPopToTop).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(ETabMarketRoutes.MarketStockDetail, {
      stockId: 'AAPL',
      stockPreviewSymbol: 'AAPL',
      stockPreviewName: 'Apple',
      stockPreviewLogoUrl: 'aapl.png',
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('keeps the desktop detail route when the selector switches from a token to a stock', async () => {
    mockGetRootState.mockReturnValue({
      key: 'root',
      routes: [
        {
          name: 'main',
          state: {
            key: 'market-stack',
            index: 1,
            routes: [
              { key: 'list', name: 'TabMarket' },
              { key: 'detail', name: 'MarketDetailV2' },
            ],
          },
        },
      ],
    });
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await act(async () => {
      await result.current('TSM');
    });
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'RESET',
        target: 'market-stack',
        payload: expect.objectContaining({
          routes: expect.arrayContaining([
            expect.objectContaining({
              key: 'detail',
              name: 'MarketStockDetail',
              params: expect.objectContaining({ stockId: 'TSM' }),
            }),
          ]),
        }),
      }),
    );
    expect(mockPopToTop).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('updates the current stock route without remounting the detail page', async () => {
    mockCurrentRouteName = ETabMarketRoutes.MarketStockDetail;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current({
        stockId: 'GOOG',
        symbol: 'GOOG',
        name: 'Alphabet Inc.',
        logoUrl: 'goog.png',
      });
    });

    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: 'GOOG',
        from: undefined,
        disableTrade: undefined,
        showFavoriteButton: undefined,
        tokenAddress: undefined,
        network: undefined,
        isNative: undefined,
        stockPreviewSymbol: 'GOOG',
        stockPreviewName: 'Alphabet Inc.',
        stockPreviewLogoUrl: 'goog.png',
        marketTokenId: undefined,
        marketTokenCategory: undefined,
        legacyTokenPreview: undefined,
      }),
    );
    expect(mockPopToTop).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockPrepareStockTokenDetail).toHaveBeenCalledTimes(1);
  });

  it('preserves loaded detail when reselecting the current unresolved stock', async () => {
    mockCurrentRouteName = ETabMarketRoutes.MarketStockDetail;
    mockCurrentRouteParams = { stockId: 'AAPL' };
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current({
        stockId: 'aapl',
        symbol: 'AAPL',
        name: 'Apple Inc.',
        logoUrl: 'aapl.png',
      });
    });

    expect(mockPrepareStockTokenDetail).not.toHaveBeenCalled();
    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({ stockId: 'aapl' }),
    );
  });

  it('clears the previous variant when the current stock is reselected without one', async () => {
    mockCurrentRouteName = ETabMarketRoutes.MarketStockDetail;
    mockCurrentRouteParams = {
      stockId: 'AAPL',
      tokenAddress: '0xold',
      network: 'evm--1',
      isNative: false,
    };
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current({
        stockId: 'aapl',
        symbol: 'AAPL',
        name: 'Apple Inc.',
        logoUrl: 'aapl.png',
      });
    });

    expect(mockPrepareStockTokenDetail).toHaveBeenCalledWith({
      tokenAddress: '',
      networkId: '',
    });
    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: 'aapl',
        tokenAddress: undefined,
      }),
    );
  });

  it.each(['desktop', 'web'])(
    'clears selection policies when shallow-merging a retained %s route',
    async (platform) => {
      mockedPlatformEnv.isDesktop = platform === 'desktop';
      mockedPlatformEnv.isWeb = platform === 'web';
      mockCurrentRouteName = ETabMarketRoutes.MarketStockDetail;
      let params: IMarketStockDetailRouteParams = {
        stockId: 'AAPL',
        from: EEnterWay.Search,
        disableTrade: true,
        showFavoriteButton: false,
        tokenAddress: 'old-token',
        network: 'evm--1',
        isNative: false,
      };
      mockSetParams.mockImplementationOnce(
        (update: Partial<IMarketStockDetailRouteParams>) => {
          params = { ...params, ...update };
        },
      );
      const { result } = renderHook(() =>
        useToMarketStockDetailPage({ replaceCurrentDetail: true }),
      );
      await act(async () => {
        await result.current('GOOG');
      });
      expect(params.stockId).toBe('GOOG');
      expect(params.disableTrade).toBeUndefined();
      expect(params.showFavoriteButton).toBeUndefined();
      expect(params.from).toBeUndefined();
      expect(params.tokenAddress).toBeUndefined();
      expect(params.network).toBeUndefined();
      expect(params.isNative).toBeUndefined();
    },
  );

  it('preserves native stock navigation when another stock detail is active', async () => {
    mockedPlatformEnv.isDesktop = false;
    mockedPlatformEnv.isNative = true;
    mockCurrentRouteName = ETabMarketRoutes.MarketStockDetail;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current({
        stockId: 'GOOG',
        symbol: 'GOOG',
        name: 'Alphabet Inc.',
        logoUrl: 'goog.png',
      });
    });

    expect(mockSetParams).not.toHaveBeenCalled();
    expect(mockPopToTop).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(
      ETabMarketRoutes.MarketStockDetail,
      expect.objectContaining({ stockId: 'GOOG' }),
    );
  });

  it('dismisses the market modal before opening the selected stock', async () => {
    mockIsModalPage = true;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await act(async () => {
      await result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: 'aapl.png',
      });
    });
    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Market);
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketStockDetail,
        params: {
          stockId: 'AAPL',
          stockPreviewSymbol: 'AAPL',
          stockPreviewName: 'Apple',
          stockPreviewLogoUrl: 'aapl.png',
        },
      },
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the selected stock in Market after dismissing a native modal', async () => {
    mockIsModalPage = true;
    mockedPlatformEnv.isNative = true;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current('AAPL');
    });

    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Market);
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketStockDetail,
        params: { stockId: 'AAPL' },
      },
    });
  });

  it.each([
    ETabMarketRoutes.MarketNativeDetail,
    ETabMarketRoutes.MarketDetailV2,
    ETabMarketRoutes.MarketStockDetail,
  ])(
    'replaces %s when a native selector chooses a stock',
    async (sourceName) => {
      mockedPlatformEnv.isNative = true;
      mockedPlatformEnv.isDesktop = false;
      mockIsModalPage = true;
      mockCurrentRouteName = 'MobileTokenSelector';
      const router = StackRouter({});
      const config = {
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketNativeDetail,
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketStockDetail,
        ],
        routeParamList: {},
        routeGetIdList: {},
      };
      let stack: ReturnType<typeof router.getInitialState> = {
        ...router.getInitialState(config),
        key: 'market-stack',
        index: 1,
        routes: [
          {
            key: 'list',
            name: ETabMarketRoutes.TabMarket,
          },
          { key: 'detail', name: sourceName, params: { stockId: 'AAPL' } },
        ],
      };
      let modalOpen = true;
      mockGetRootState.mockImplementation(() => ({
        key: 'root',
        index: modalOpen ? 1 : 0,
        routes: [
          { name: 'main', state: stack },
          ...(modalOpen
            ? [{ key: 'selector', name: 'MobileTokenSelector' }]
            : []),
        ],
      }));
      mockGetCurrentRoute.mockImplementation(() =>
        modalOpen
          ? { key: 'selector', name: 'MobileTokenSelector' }
          : stack.routes[stack.index],
      );
      mockDispatch.mockImplementation((action: IStackAction) => {
        const next = router.getStateForAction(stack, action, config);
        if (next) {
          queueMicrotask(() => {
            stack = router.getRehydratedState(next, config);
          });
        }
      });
      mockSwitchTabAsync.mockImplementationOnce(async () => {
        // Closing the root modal restores its snapshot before child updates commit.
        const capturedStack = stack;
        await Promise.resolve();
        stack = capturedStack;
        modalOpen = false;
      });
      const { result } = renderHook(() =>
        useToMarketStockDetailPage({ replaceCurrentDetail: true }),
      );
      await act(async () => {
        await result.current('NVDA');
      });
      expect(stack.routes.map((route) => route.name)).toEqual([
        ETabMarketRoutes.TabMarket,
        sourceName === ETabMarketRoutes.MarketNativeDetail
          ? ETabMarketRoutes.MarketStockDetail
          : sourceName,
      ]);
      if (sourceName !== ETabMarketRoutes.MarketNativeDetail) {
        expect(stack.routes[1].key).toBe('detail');
      }
      expect(stack.routes[1].params).toEqual(
        expect.objectContaining({ stockId: 'NVDA' }),
      );
      expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Market);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockDispatch.mock.invocationCallOrder[0]).toBeGreaterThan(
        mockSwitchTabAsync.mock.invocationCallOrder[0],
      );
      const afterBack = router.getStateForAction(
        stack,
        { type: 'POP', payload: { count: 1 } },
        config,
      );
      expect(afterBack?.routes.map((route) => route.name)).toEqual([
        ETabMarketRoutes.TabMarket,
      ]);
    },
  );

  it('does not clear detail or navigate when a native selection expires during modal dismissal', async () => {
    mockIsModalPage = true;
    mockedPlatformEnv.isNative = true;
    mockedPlatformEnv.isDesktop = false;
    let isCurrent = true;
    mockSwitchTabAsync.mockImplementationOnce(async () => {
      isCurrent = false;
    });
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ replaceCurrentDetail: true }),
    );
    await act(async () => {
      await expect(
        result.current('NVDA', { isCurrentRequest: () => isCurrent }),
      ).resolves.toBe(false);
    });
    expect(mockPrepareStockTokenDetail).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('cancels native stock navigation when the selector is dismissed during preload', async () => {
    mockIsModalPage = true;
    mockedPlatformEnv.isNative = true;
    mockedPlatformEnv.isDesktop = false;
    let completePreload = () => {};
    mockPreloadMarketDetailV2Page.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          completePreload = resolve;
        }),
    );
    const closeSelector = jest.fn();
    const onError = jest.fn();
    const requestIdRef = { current: 0 };
    const selector = renderHook(() => {
      const navigate = useToMarketStockDetailPage({
        replaceCurrentDetail: true,
      });
      return useMobileStockSelectorNavigation({
        navigate,
        requestIdRef,
        closeSelector,
        onError,
      });
    });
    act(() =>
      selector.result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: '',
        assetType: 'stock',
        currency: 'USD',
      }),
    );
    selector.unmount();
    await act(async () => completePreload());
    expect(mockPrepareStockTokenDetail).not.toHaveBeenCalled();
    expect(mockSwitchTabAsync).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(closeSelector).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('opens the native stock detail after switching tabs unmounts the selector', async () => {
    mockIsModalPage = true;
    mockedPlatformEnv.isNative = true;
    mockedPlatformEnv.isDesktop = false;
    const requestIdRef = { current: 0 };
    const closeSelector = jest.fn();
    const onError = jest.fn();
    const selector = renderHook(() => {
      const navigate = useToMarketStockDetailPage({
        replaceCurrentDetail: true,
      });
      return useMobileStockSelectorNavigation({
        navigate,
        requestIdRef,
        closeSelector,
        onError,
      });
    });
    mockSwitchTabAsync.mockImplementationOnce(async () => {
      selector.unmount();
      await Promise.resolve();
    });
    await act(async () =>
      selector.result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: '',
        assetType: 'stock',
        currency: 'USD',
      }),
    );
    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Market);
    expect(mockNavigate).toHaveBeenCalledWith(
      ERootRoutes.Main,
      expect.objectContaining({
        screen: ETabRoutes.Market,
        params: expect.objectContaining({
          screen: ETabMarketRoutes.MarketStockDetail,
        }),
      }),
    );
    expect(closeSelector).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('preserves the token fallback after closing and unmounting the selector', async () => {
    jest.useFakeTimers();
    try {
      mockedPlatformEnv.isNative = true;
      mockedPlatformEnv.isDesktop = false;
      const requestIdRef = { current: 1 };
      const requestId = requestIdRef.current;
      const selector = renderHook(() =>
        useMobileStockSelectorNavigation({
          navigate: jest.fn(),
          requestIdRef,
          closeSelector: jest.fn(),
          onError: jest.fn(),
        }),
      );
      await act(async () =>
        navigateToMarketTokenDetail(
          { address: '0xabc', networkId: 'evm--1' },
          {
            tokenDetailActions: {
              current: {
                prepareStockTokenDetail: mockPrepareStockTokenDetail,
                prepareTokenDetailPreview: jest.fn(),
                clearTokenDetail: jest.fn(),
                changeActiveToken: jest.fn(async () => {}),
              },
            },
            isCurrentRequest: () => requestId === requestIdRef.current,
            beforeNavigate: () => selector.unmount(),
          },
        ),
      );
      expect(mockNavigate).not.toHaveBeenCalled();
      act(() => jest.advanceTimersByTime(100));
      expect(mockNavigate).toHaveBeenCalledWith(
        ERootRoutes.Main,
        expect.objectContaining({
          screen: ETabRoutes.Market,
          params: expect.objectContaining({
            screen: ETabMarketRoutes.MarketDetailV2,
          }),
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketDetailV2,
  ])(
    'preserves native %s when the modal reselects its current stock',
    async (routeName) => {
      mockIsModalPage = true;
      mockedPlatformEnv.isDesktop = false;
      mockedPlatformEnv.isNative = true;
      mockCurrentRouteName = 'MobileTokenSelector';
      mockGetRootState.mockReturnValue({
        key: 'root',
        index: 1,
        routes: [
          {
            name: 'main',
            state: {
              key: 'market-stack',
              index: 1,
              routes: [
                { key: 'list', name: ETabMarketRoutes.TabMarket },
                {
                  key: 'stock-detail',
                  name: routeName,
                  params: { stockId: 'AAPL' },
                },
              ],
            },
          },
          { key: 'selector', name: 'MobileTokenSelector' },
        ],
      });
      const { result } = renderHook(() =>
        useToMarketStockDetailPage({ replaceCurrentDetail: true }),
      );

      await act(async () => {
        await result.current({
          stockId: 'aapl',
          symbol: 'AAPL',
          name: 'Apple',
          logoUrl: 'aapl.png',
        });
      });

      expect(mockPrepareStockTokenDetail).not.toHaveBeenCalled();
      expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Market);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'SET_PARAMS', source: 'stock-detail' }),
      );
    },
  );

  it('preserves the selected stock preview in the detail route seed', async () => {
    const stockPreview = {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: 'https://example.com/aapl.png',
    };
    const { result } = renderHook(() => useToMarketStockDetailPage());

    await act(async () => {
      await result.current(stockPreview);
    });

    expect(mockPrepareStockTokenDetail).toHaveBeenCalledWith({
      tokenAddress: '',
      networkId: '',
      isNative: undefined,
    });
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketStockDetail,
        params: {
          stockId: 'AAPL',
          stockPreviewSymbol: 'AAPL',
          stockPreviewName: 'Apple Inc.',
          stockPreviewLogoUrl: 'https://example.com/aapl.png',
        },
      },
    });
  });

  it('preserves the resolved stock variant identity for navigation', async () => {
    const { result } = renderHook(() => useToMarketStockDetailPage());

    await act(async () => {
      await result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple Inc.',
        logoUrl: 'https://example.com/aapl.png',
        tokenAddress: '0xstock',
        networkId: 'evm--1',
        isNative: false,
      });
    });

    expect(mockPrepareStockTokenDetail).toHaveBeenCalledWith({
      tokenAddress: '0xstock',
      networkId: 'evm--1',
      isNative: false,
    });
  });

  it('forwards the selected stock preview through extension expansion', async () => {
    mockedPlatformEnv.isExtensionUiPopup = true;
    const { result } = renderHook(() => useToMarketStockDetailPage());

    await act(async () => {
      await result.current({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple Inc.',
        logoUrl: 'https://example.com/aapl.png',
      });
    });

    expect(mockOpenExtensionMarketStockDetail).toHaveBeenCalledWith({
      stockId: 'AAPL',
      stockPreviewSymbol: 'AAPL',
      stockPreviewName: 'Apple Inc.',
      stockPreviewLogoUrl: 'https://example.com/aapl.png',
      from: 'ExtensionPopup',
    });
    expect(mockCloseExtensionPopupAfterExpandTabOpen).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each(['iOS', 'Android'])(
    'opens a list stock on %s while the detail preload is pending',
    async (platform) => {
      Object.assign(mockedPlatformEnv, {
        isDesktop: false,
        isNative: true,
        isNativeIOS: platform === 'iOS',
        isNativeAndroid: platform === 'Android',
      });
      const { result } = renderHook(() =>
        useToMarketStockDetailPage({ from: EEnterWay.MarketList }),
      );
      let finishPreload: (() => void) | undefined;
      const preload = new Promise<void>((resolve) => {
        finishPreload = resolve;
      });
      mockPreloadMarketDetailV2Page.mockReturnValue(preload);

      const navigation = result.current('AAPL');
      try {
        expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Main, {
          screen: ETabRoutes.Market,
          params: {
            screen: ETabMarketRoutes.MarketStockDetail,
            params: { stockId: 'AAPL', from: EEnterWay.MarketList },
          },
        });
      } finally {
        mockPreloadMarketDetailV2Page.mockResolvedValue(undefined);
        finishPreload?.();
        await navigation;
      }
    },
  );

  it('carries the stock list entry category in the detail route', async () => {
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({
        from: EEnterWay.MarketList,
        entryCategory: 'stocks',
      }),
    );
    await act(async () => {
      await result.current('AAPL');
    });
    const navigationArgs = mockNavigate.mock.calls[0] as [
      unknown,
      { params: { params: IMarketStockDetailRouteParams } },
    ];
    expect(navigationArgs[1].params.params).toEqual({
      stockId: 'AAPL',
      from: EEnterWay.MarketList,
      entryCategory: 'stocks',
    });
  });

  it('forwards the entry category through extension expansion', async () => {
    mockedPlatformEnv.isExtensionUiPopup = true;
    const { result } = renderHook(() =>
      useToMarketStockDetailPage({ entryCategory: 'stocks' }),
    );
    await act(async () => {
      await result.current('AAPL');
    });
    expect(mockOpenExtensionMarketStockDetail).toHaveBeenCalledWith({
      stockId: 'AAPL',
      from: 'ExtensionPopup',
      entryCategory: 'stocks',
    });
  });
});
