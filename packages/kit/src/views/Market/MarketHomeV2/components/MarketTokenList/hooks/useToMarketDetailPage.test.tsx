/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { Toast, rootNavigationRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { finishMarketDetailTabBarTransition } from '@onekeyhq/kit/src/views/Market/utils/marketDetailNavigation';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { transformApiItemToToken } from '../utils/tokenListHelpers';

import { useToDetailPage } from './useToMarketDetailPage';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const mockNavigationPush = jest.fn();
const mockNavigationReplace = jest.fn();
const mockNavigationSetParams = jest.fn();
const mockNavigationDispatch = jest.fn();
const mockGetRootState = jest.fn();
const mockClearTokenDetail = jest.fn();
const mockPrepareStockTokenDetail = jest.fn();
const mockPrepareTokenDetailPreview = jest.fn();
const mockGetCurrentRoute = jest.fn<{ name: string; key: string }, []>();
let mockCurrentRouteName = 'MarketDetailV2';
let mockTravelMode = false;

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({
      profile: { kind: mockTravelMode ? 'travel-mode' : 'standard' },
    }),
  },
}));

jest.mock('@react-navigation/native', () => ({
  useRoute: jest.fn(() => ({
    name: mockCurrentRouteName,
    key: 'market-detail',
  })),
  CommonActions: {
    reset: (state: unknown) => ({ type: 'RESET', payload: state }),
    setParams: (params: unknown) => ({
      type: 'SET_PARAMS',
      payload: { params },
    }),
  },
  StackActions: {
    replace: (name: string, params: unknown) => ({
      type: 'REPLACE',
      payload: { name, params },
    }),
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isExtensionUiPopup: true,
    isExtensionUiSidePanel: false,
    isNative: false,
  },
}));

jest.mock('@onekeyhq/shared/src/logger/scopes/dex', () => ({
  EEnterWay: {
    ExtensionPopup: 'ExtensionPopup',
    ExtensionSidePanel: 'ExtensionSidePanel',
    MarketList: 'MarketList',
    Search: 'Search',
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: { fetchMarketAssetDetail: jest.fn() },
    serviceApp: {
      openExtensionMarketTokenDetail: jest.fn(),
      openExtensionMarketStockDetail: jest.fn(),
    },
  },
}));

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload',
  () => ({
    preloadMarketDetailV2Page: jest.fn(() => Promise.resolve()),
  }),
);

const mockOpenMarketDetailChart = jest.fn();
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useOpenMarketDetailChart',
  () => ({ useOpenMarketDetailChart: () => mockOpenMarketDetailChart }),
);

jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => false,
  isNativeTablet: () => false,
  Toast: { error: jest.fn() },
  s: (value: number) => value,
  rootNavigationRef: {
    current: {
      navigate: jest.fn(),
      getCurrentRoute: () => mockGetCurrentRoute(),
      getRootState: (): unknown => mockGetRootState() as unknown,
      dispatch: (action: unknown) => {
        mockNavigationDispatch(action);
      },
    },
  },
  useMedia: jest.fn(() => ({ gtLg: false })),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    push: mockNavigationPush,
    replace: mockNavigationReplace,
    setParams: mockNavigationSetParams,
  })),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useTokenDetailActions: jest.fn(() => ({
    current: {
      clearTokenDetail: mockClearTokenDetail,
      prepareStockTokenDetail: mockPrepareStockTokenDetail,
      prepareTokenDetailPreview: mockPrepareTokenDetailPreview,
    },
  })),
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    HideTabBar: 'HideTabBar',
  },
  appEventBus: {
    emit: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    getNetworkShortCode: jest.fn(() => 'eth'),
  },
}));

describe('useToDetailPage', () => {
  const originalWindowClose = globalThis.close;
  let openExtensionMarketTokenDetailMock: jest.Mock;
  let openExtensionMarketStockDetailMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
      .mockReset();
    Object.assign(platformEnv, {
      isNative: false,
      isNativeIOS: false,
      isNativeAndroid: false,
      isDesktop: false,
    });
    jest.useFakeTimers();
    mockCurrentRouteName = 'MarketDetailV2';
    mockGetRootState.mockReturnValue(undefined);
    mockGetCurrentRoute.mockReturnValue({
      name: mockCurrentRouteName,
      key: 'market-detail',
    });
    mockTravelMode = false;
    (
      platformEnv as typeof platformEnv & {
        isExtensionUiPopup: boolean;
      }
    ).isExtensionUiPopup = true;
    openExtensionMarketTokenDetailMock = jest.spyOn(
      backgroundApiProxy.serviceApp,
      'openExtensionMarketTokenDetail',
    ) as unknown as jest.Mock;
    openExtensionMarketTokenDetailMock.mockResolvedValue(undefined);
    openExtensionMarketStockDetailMock = jest.spyOn(
      backgroundApiProxy.serviceApp,
      'openExtensionMarketStockDetail',
    ) as unknown as jest.Mock;
    openExtensionMarketStockDetailMock.mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'close', {
      configurable: true,
      value: jest.fn(),
    });
  });

  afterEach(() => {
    finishMarketDetailTabBarTransition();
    jest.useRealTimers();
    Object.defineProperty(globalThis, 'close', {
      configurable: true,
      value: originalWindowClose,
    });
  });

  it('consumes failed asset navigation requests and displays an error', async () => {
    jest
      .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
      .mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useToDetailPage());
    await act(async () => {
      await expect(
        result.current({
          assetId: 'bitcoin',
          networkId: '',
          tokenAddress: '',
          symbol: 'BTC',
        }),
      ).resolves.toBeUndefined();
    });
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(mockNavigationPush).not.toHaveBeenCalled();
    expect(openExtensionMarketTokenDetailMock).not.toHaveBeenCalled();
  });

  it('reports a failed extension handoff without closing the popup', async () => {
    openExtensionMarketTokenDetailMock.mockRejectedValueOnce(
      new Error('storage unavailable'),
    );
    const { result } = renderHook(() => useToDetailPage());
    await act(async () => {
      await expect(
        result.current({
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'ABC',
        }),
      ).resolves.toBeUndefined();
    });
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(globalThis.close).not.toHaveBeenCalled();
  });

  it('asks for the chart of an ordinary token before its page opens', async () => {
    platformEnv.isExtensionUiPopup = false;
    platformEnv.isNative = true;
    const { result } = renderHook(() =>
      useToDetailPage({
        from: EEnterWay.MarketList,
        marketTokenCategory: 'trending',
      }),
    );
    await act(async () => {
      const opening = result.current({
        networkId: 'evm--1',
        tokenAddress: '0xtoken',
        symbol: 'TOKEN',
      });
      // In the task of the tap: the page can mount before the next one.
      expect(mockOpenMarketDetailChart.mock.calls).toEqual([
        [
          {
            isNative: false,
            isPageReused: false,
            marketTokenCategory: 'trending',
            networkId: 'evm--1',
            openedAt: Date.now(),
            symbol: 'TOKEN',
            tokenAddress: '0xtoken',
          },
        ],
      ]);
      await opening;
    });
    expect(mockNavigationPush).toHaveBeenCalledTimes(1);
    expect(mockOpenMarketDetailChart.mock.invocationCallOrder[0]).toBeLessThan(
      mockNavigationPush.mock.invocationCallOrder[0],
    );
  });

  it.each([
    [true, 'the token selector', { replaceCurrentDetail: true }, 'detail'],
    [true, 'a search', { switchToMarketTabFirst: true }, 'detail'],
    [false, 'a search', { switchToMarketTabFirst: true }, 'list'],
    [false, 'a list', {}, 'detail'],
  ])(
    'tells the chart whether the open page is reused: %s for %s (%j) on the %s',
    async (isPageReused, _name, options, current) => {
      platformEnv.isExtensionUiPopup = false;
      platformEnv.isNative = true;
      mockGetRootState.mockReturnValue({
        index: 0,
        routes: [
          {
            name: 'main',
            state: {
              key: 'market-stack',
              routes: [
                { name: 'TabMarket' },
                ...(current === 'detail' ? [{ name: 'MarketDetailV2' }] : []),
              ],
            },
          },
        ],
      });
      const { result } = renderHook(() => useToDetailPage(options));
      const tappedAt = Date.now() - 80;
      await act(async () => {
        await result.current(
          { networkId: 'evm--1', tokenAddress: '0xtoken', symbol: 'TOKEN' },
          { tappedAt },
        );
      });
      expect(mockOpenMarketDetailChart).toHaveBeenCalledWith(
        expect.objectContaining({
          isPageReused,
          openedAt: tappedAt,
        }),
      );
    },
  );

  it.each([
    ['an asset', { assetId: 'bitcoin', symbol: 'BTC' }],
    ['a resolved asset', { marketTokenId: 'bitcoin', symbol: 'BTC' }],
    ['a stock', { stockId: 'AAPL', symbol: 'AAPL' }],
  ])('does not ask for a token chart for %s', async (_name, item) => {
    platformEnv.isExtensionUiPopup = false;
    platformEnv.isNative = true;
    const { result } = renderHook(() =>
      useToDetailPage({ from: EEnterWay.MarketList }),
    );
    await act(async () => {
      await result.current({ networkId: 'btc--0', tokenAddress: '', ...item });
    });
    expect(mockNavigationPush).toHaveBeenCalledTimes(1);
    expect(mockOpenMarketDetailChart).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'falls back to the searched native token when asset detail fails (extension=%s)',
    async (extension) => {
      platformEnv.isExtensionUiPopup = extension;
      jest
        .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
        .mockRejectedValueOnce(new Error('offline'));
      const { result } = renderHook(() => useToDetailPage());
      await act(async () => {
        await result.current({
          assetId: 'ethereum',
          networkId: 'evm--8453',
          tokenAddress: '',
          symbol: 'ETH',
          isNative: true,
        });
      });
      const expectedParams = {
        network: 'eth',
        tokenAddress: '',
        isNative: true,
      };
      if (extension) {
        expect(openExtensionMarketTokenDetailMock).toHaveBeenCalledWith({
          ...expectedParams,
          from: EEnterWay.ExtensionPopup,
          tokenDetailPreview: undefined,
        });
      } else {
        expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
          ...expectedParams,
          from: undefined,
        });
      }
      expect(Toast.error).not.toHaveBeenCalled();
      expect(networkUtils.getNetworkShortCode).toHaveBeenCalledWith({
        networkId: 'evm--8453',
      });
    },
  );

  it('ignores asset detail presses before resolving a variant in Travel Mode', async () => {
    mockTravelMode = true;
    const fetchMarketAssetDetail = jest.spyOn(
      backgroundApiProxy.serviceMarket,
      'fetchMarketAssetDetail',
    );
    const { result } = renderHook(() => useToDetailPage());
    const preloadCalls = jest.mocked(preloadMarketDetailV2Page).mock.calls
      .length;

    await act(async () => {
      await result.current({
        assetId: 'bitcoin',
        networkId: '',
        tokenAddress: '',
        symbol: 'BTC',
      });
    });

    expect(fetchMarketAssetDetail).not.toHaveBeenCalled();
    expect(preloadMarketDetailV2Page).toHaveBeenCalledTimes(preloadCalls);
    expect(mockNavigationPush).not.toHaveBeenCalled();
    expect(mockNavigationReplace).not.toHaveBeenCalled();
    expect(openExtensionMarketTokenDetailMock).not.toHaveBeenCalled();
  });

  const assetItem = {
    assetId: 'bitcoin',
    networkId: '',
    tokenAddress: '',
    symbol: 'BTC',
  };
  const stockItem = {
    stockId: 'AAPL',
    networkId: '',
    tokenAddress: '',
    symbol: 'AAPL',
  };
  const tokenItem = {
    networkId: 'evm--1',
    tokenAddress: '0xtoken',
    symbol: 'TOKEN',
  };
  const assetDetail = {
    about: '',
    asset: { assetId: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', logoUrl: '' },
    variants: [],
    selectedVariant: {
      variantId: 'bitcoin-native',
      networkId: 'btc--0',
      tokenAddress: '',
      networkName: 'Bitcoin',
      networkSymbol: 'BTC',
      networkLogoUrl: '',
      isNative: true,
      isDefault: true,
    },
    market: {
      price: '',
      priceChange24h: '',
      priceChange24hPercent: '',
      marketCap: '',
      marketCapRank: null,
      volume24h: '',
      circulatingSupply: '',
      fdv: '',
      totalSupply: '',
      maxSupply: '',
    },
    performance: {
      priceChange7dPercent: '',
      price7dAgo: '',
      priceChange30dPercent: '',
      price30dAgo: '',
      priceChange3mPercent: '',
      price3mAgo: '',
      priceChange1yPercent: '',
      price1yAgo: '',
      allTimeHighChangePercent: '',
      allTimeHighPrice: '',
    },
  };

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return { promise, resolve, reject };
  }

  it.each([true, false])(
    'preserves the searched native variant in extension=%s navigation',
    async (extension) => {
      platformEnv.isExtensionUiPopup = extension;
      const mainnet = {
        ...assetDetail.selectedVariant,
        variantId: 'ethereum-mainnet',
        networkId: 'evm--1',
      };
      const base = {
        ...mainnet,
        variantId: 'ethereum-base',
        networkId: 'evm--8453',
      };
      jest
        .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
        .mockResolvedValueOnce({
          ...assetDetail,
          selectedVariant: mainnet,
          variants: [mainnet, base],
        });
      const { result } = renderHook(() => useToDetailPage());
      await act(async () => {
        await result.current({
          assetId: 'ethereum',
          networkId: base.networkId,
          tokenAddress: '',
          symbol: 'ETH',
          isNative: true,
        });
      });
      const expected = expect.objectContaining({
        marketTokenId: 'ethereum',
        marketVariantId: base.variantId,
      });
      if (extension)
        expect(openExtensionMarketTokenDetailMock).toHaveBeenCalledWith(
          expected,
        );
      else
        expect(mockNavigationPush).toHaveBeenCalledWith(
          'MarketDetailV2',
          expected,
        );
    },
  );

  it('does not substitute the default network when the searched variant is unavailable', async () => {
    jest
      .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
      .mockResolvedValueOnce(assetDetail);
    const { result } = renderHook(() => useToDetailPage());
    await act(async () => {
      await result.current({
        assetId: 'bitcoin',
        networkId: 'btc--unavailable',
        tokenAddress: '',
        symbol: 'BTC',
        isNative: true,
      });
    });
    expect(openExtensionMarketTokenDetailMock).not.toHaveBeenCalled();
    expect(mockNavigationPush).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['asset', { ...assetItem, assetId: 'ethereum', symbol: 'ETH' }],
    ['stock', stockItem],
    ['token', tokenItem],
  ])(
    'ignores a late asset response after selecting another %s',
    async (_type, nextItem) => {
      Object.assign(platformEnv, { isExtensionUiPopup: false });
      const first = deferred<typeof assetDetail>();
      const fetchAssetDetail = jest
        .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
        .mockImplementationOnce(() => first.promise)
        .mockResolvedValueOnce(assetDetail);
      const { result, rerender } = renderHook(() => useToDetailPage());
      const firstNavigation = result.current(assetItem);
      await waitFor(() => {
        expect(fetchAssetDetail).toHaveBeenCalledTimes(1);
      });
      rerender();
      await act(async () => {
        await result.current(nextItem);
      });
      expect(mockNavigationPush).toHaveBeenCalledTimes(1);
      const lastNavigation = mockNavigationPush.mock.calls[0];
      await act(async () => {
        first.resolve(assetDetail);
        await firstNavigation;
      });
      expect(mockNavigationPush).toHaveBeenCalledTimes(1);
      expect(mockNavigationPush.mock.calls[0]).toEqual(lastNavigation);
      expect(Toast.error).not.toHaveBeenCalled();
    },
  );

  it.each(['', 'btc--0'])(
    'suppresses superseded asset failures (network=%s)',
    async (networkId) => {
      const first = deferred<typeof assetDetail>();
      const fetchAssetDetail = jest
        .spyOn(backgroundApiProxy.serviceMarket, 'fetchMarketAssetDetail')
        .mockImplementationOnce(() => first.promise);
      const { result } = renderHook(() => useToDetailPage());
      const firstNavigation = result.current({ ...assetItem, networkId });
      await waitFor(() => {
        expect(fetchAssetDetail).toHaveBeenCalledTimes(1);
      });
      await act(async () => {
        await result.current(stockItem);
        first.reject(new Error('offline'));
        await firstNavigation;
      });
      expect(Toast.error).not.toHaveBeenCalled();
      expect(openExtensionMarketStockDetailMock).toHaveBeenCalledTimes(1);
      expect(openExtensionMarketTokenDetailMock).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'opens a native asset without waiting for its identity (from search=%s)',
    async (switchToMarketTabFirst) => {
      Object.assign(platformEnv, { isExtensionUiPopup: false, isNative: true });
      const fetchAssetDetail = jest.spyOn(
        backgroundApiProxy.serviceMarket,
        'fetchMarketAssetDetail',
      );
      const navigate = jest.spyOn(rootNavigationRef.current!, 'navigate');
      const { result } = renderHook(() =>
        useToDetailPage({ switchToMarketTabFirst }),
      );
      await act(async () => {
        await result.current({
          ...assetItem,
          networkId: 'btc--0',
          isNative: true,
        });
      });

      const params = expect.objectContaining({
        network: 'btc--0',
        tokenAddress: '',
        isNative: true,
        marketTokenId: 'bitcoin',
        pendingMarketAsset: expect.objectContaining({ symbol: 'BTC' }),
      });
      if (switchToMarketTabFirst) {
        expect(navigate).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            params: { screen: 'MarketDetailV2', params },
          }),
        );
      } else {
        expect(mockNavigationPush).toHaveBeenCalledWith(
          'MarketDetailV2',
          params,
        );
      }
      expect(fetchAssetDetail).not.toHaveBeenCalled();
    },
  );

  it.each(['iOS', 'Android'])(
    'opens a list token on %s while the detail preload is pending',
    async (platform) => {
      Object.assign(platformEnv, {
        isExtensionUiPopup: false,
        isNative: true,
        isNativeIOS: platform === 'iOS',
        isNativeAndroid: platform === 'Android',
      });
      const preload = deferred<void>();
      jest.mocked(preloadMarketDetailV2Page).mockReturnValue(preload.promise);
      const { result } = renderHook(() =>
        useToDetailPage({ from: EEnterWay.MarketList }),
      );
      const navigation = result.current(tokenItem);
      try {
        expect(mockNavigationPush).toHaveBeenCalledWith(
          'MarketDetailV2',
          expect.objectContaining({
            tokenAddress: tokenItem.tokenAddress,
            from: EEnterWay.MarketList,
          }),
        );
      } finally {
        jest.mocked(preloadMarketDetailV2Page).mockResolvedValue(undefined);
        preload.resolve();
        await navigation;
      }
    },
  );

  it('ignores superseded native preload completion', async () => {
    Object.assign(platformEnv, { isExtensionUiPopup: false, isNative: true });
    const { result } = renderHook(() => useToDetailPage());
    const first = deferred<void>();
    jest
      .mocked(preloadMarketDetailV2Page)
      .mockImplementationOnce(() => first.promise);
    const firstNavigation = result.current(tokenItem);
    await act(async () => {
      await result.current(stockItem);
      first.resolve();
      await firstNavigation;
    });
    expect(mockNavigationPush).toHaveBeenCalledTimes(1);
    expect(mockNavigationPush).toHaveBeenCalledWith(
      'MarketStockDetail',
      expect.objectContaining({ stockId: 'AAPL' }),
    );
  });

  it('only runs the latest selection across separate search row hooks', async () => {
    Object.assign(platformEnv, { isExtensionUiPopup: false });
    const first = renderHook(() =>
      useToDetailPage({ switchToMarketTabFirst: true }),
    );
    const second = renderHook(() =>
      useToDetailPage({ switchToMarketTabFirst: true }),
    );
    const pending = deferred<void>();
    jest
      .mocked(preloadMarketDetailV2Page)
      .mockImplementationOnce(() => pending.promise);
    const navigate = jest.spyOn(rootNavigationRef.current!, 'navigate');
    const firstNavigation = first.result.current(tokenItem);
    await act(async () => {
      await second.result.current(stockItem);
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve();
      await firstNavigation;
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({ screen: 'MarketStockDetail' }),
      }),
    );
  });

  it('only runs the latest desktop navigation while preloading', async () => {
    Object.assign(platformEnv, { isExtensionUiPopup: false });
    const navigateSpy = jest.spyOn(rootNavigationRef.current!, 'navigate');
    const { result } = renderHook(() =>
      useToDetailPage({ switchToMarketTabFirst: true }),
    );
    await act(async () => {
      await Promise.all([result.current(tokenItem), result.current(stockItem)]);
    });
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({
          screen: 'MarketStockDetail',
          params: expect.objectContaining({ stockId: 'AAPL' }),
        }),
      }),
    );
  });

  it('carries desktop search preview into the destination without changing the visible detail', async () => {
    Object.assign(platformEnv, { isExtensionUiPopup: false, isNative: false });
    const preview = {
      address: '0xabc',
      networkId: 'evm--1',
      symbol: 'ABC',
      name: 'ABC',
      decimals: 18,
      selectedAt: 1,
    };
    const { result } = renderHook(() =>
      useToDetailPage({
        switchToMarketTabFirst: true,
      }),
    );
    const ready = deferred<void>();
    jest
      .mocked(preloadMarketDetailV2Page)
      .mockImplementationOnce(() => ready.promise);
    const navigate = jest.spyOn(rootNavigationRef.current!, 'navigate');
    let navigation: Promise<void> | undefined;
    act(() => {
      navigation = result.current({
        ...tokenItem,
        tokenDetailPreview: preview,
      });
    });
    expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
    expect(mockClearTokenDetail).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    await act(async () => {
      ready.resolve();
      await navigation;
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({
          screen: 'MarketDetailV2',
          params: expect.objectContaining({
            legacyTokenPreview: preview,
          }),
        }),
      }),
    );
    expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
    expect(mockClearTokenDetail).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'initializes a generated list preview at the platform owner (native=%s)',
    async (isNative) => {
      Object.assign(platformEnv, { isExtensionUiPopup: false, isNative });
      const { result } = renderHook(() => useToDetailPage());
      await act(async () => {
        await result.current({ ...tokenItem, name: 'ABC Token', decimals: 18 });
      });
      const preview = expect.objectContaining({
        name: 'ABC Token',
        decimals: 18,
        networkId: tokenItem.networkId,
        address: tokenItem.tokenAddress,
      });
      if (isNative) {
        expect(mockPrepareTokenDetailPreview).toHaveBeenCalledTimes(1);
        expect(mockPrepareTokenDetailPreview).toHaveBeenCalledWith(preview);
        expect(mockNavigationPush.mock.calls[0][1]).not.toHaveProperty(
          'legacyTokenPreview',
        );
      } else {
        expect(mockNavigationPush).toHaveBeenCalledWith(
          'MarketDetailV2',
          expect.objectContaining({ legacyTokenPreview: preview }),
        );
        expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
      }
      expect(mockClearTokenDetail).not.toHaveBeenCalled();
    },
  );

  it.each([Number.NaN, -1, 1.5])(
    'does not construct a navigation preview with invalid decimals %p',
    async (decimals) => {
      Object.assign(platformEnv, { isExtensionUiPopup: false, isNative: true });
      const { result } = renderHook(() => useToDetailPage());
      await act(async () => {
        await result.current({ ...tokenItem, name: 'ABC Token', decimals });
      });

      expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
      expect(mockNavigationPush).toHaveBeenCalledWith(
        'MarketDetailV2',
        expect.not.objectContaining({ legacyTokenPreview: expect.anything() }),
      );
    },
  );

  it('navigates stock items with stockId instead of chain identity', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xaapl',
        networkId: 'evm--1',
        symbol: 'AAPLon',
        stockId: 'AAPL',
        disableTrade: true,
        showFavoriteButton: false,
        stock: {
          subtitle: 'Apple Inc.',
          sourceLogoUri: '',
          stockId: 'AAPL',
        },
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketStockDetail', {
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
      network: 'eth',
      isNative: undefined,
      from: undefined,
      disableTrade: true,
      showFavoriteButton: false,
    });
    expect(preloadMarketDetailV2Page).toHaveBeenLastCalledWith({
      includeBodyModules: true,
      includeHeavyModules: true,
      isStockRoute: true,
      layout: 'mobile',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it.each([
    ['the selected spot category', { marketTokenCategory: 'hot' }, 'hot'],
    [
      'the entry category over the spot category',
      { marketTokenCategory: 'hot', entryCategory: 'watchlist' },
      'watchlist',
    ],
  ])(
    'carries %s as the stock entry category',
    async (_, options, entryCategory) => {
      const mockedPlatformEnv = platformEnv as typeof platformEnv & {
        isExtensionUiPopup: boolean;
      };
      mockedPlatformEnv.isExtensionUiPopup = false;
      const { result } = renderHook(() =>
        useToDetailPage({ ...options, from: EEnterWay.MarketList }),
      );

      await act(async () => {
        await result.current({
          tokenAddress: '0xaapl',
          networkId: 'evm--1',
          symbol: 'AAPLon',
          stockId: 'AAPL',
        });
      });

      // Stock routes never carry marketTokenCategory: detail behavior
      // branches on it.
      expect(mockNavigationPush).toHaveBeenCalledWith('MarketStockDetail', {
        stockId: 'AAPL',
        tokenAddress: '0xaapl',
        network: 'eth',
        isNative: undefined,
        from: EEnterWay.MarketList,
        entryCategory,
      });
      mockedPlatformEnv.isExtensionUiPopup = true;
    },
  );

  it('carries the watchlist entry category on token detail only as analytics', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({
        from: EEnterWay.MarketList,
        entryCategory: 'watchlist',
      }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'ETH',
        isNative: true,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '',
      network: 'eth',
      isNative: true,
      from: EEnterWay.MarketList,
      entryCategory: 'watchlist',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('forwards the stock entry category through the extension handoff', async () => {
    const { result } = renderHook(() =>
      useToDetailPage({ entryCategory: 'watchlist' }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '0xaapl',
        networkId: 'evm--1',
        symbol: 'AAPLon',
        stockId: 'AAPL',
      });
    });

    expect(openExtensionMarketStockDetailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: 'AAPL',
        from: EEnterWay.ExtensionPopup,
        entryCategory: 'watchlist',
      }),
    );
  });

  it('keeps a given stock preview symbol on the stock route', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'AAPL',
        stockId: 'AAPL.US',
        stockPreviewSymbol: 'AAPL',
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketStockDetail', {
      stockId: 'AAPL.US',
      tokenAddress: '',
      network: 'eth',
      isNative: undefined,
      from: undefined,
      stockPreviewSymbol: 'AAPL',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('forwards a given stock preview symbol through the extension handoff', async () => {
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'AAPL',
        stockId: 'AAPL.US',
        stockPreviewSymbol: 'AAPL',
      });
    });

    expect(openExtensionMarketStockDetailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: 'AAPL.US',
        stockPreviewSymbol: 'AAPL',
        from: EEnterWay.ExtensionPopup,
      }),
    );
  });

  it('navigates items whose stock id is only nested on stock', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xaapl',
        networkId: 'evm--1',
        symbol: 'AAPLon',
        stock: {
          subtitle: 'Apple Inc.',
          sourceLogoUri: '',
          stockId: 'aapl',
        },
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketStockDetail', {
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
      network: 'eth',
      isNative: undefined,
      from: undefined,
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('navigates xStocks search items without a stock id to token detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xc156',
        networkId: 'evm--196',
        name: 'Airbnb xStock',
        symbol: 'ABNBx',
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '0xc156',
      network: 'eth',
      isNative: undefined,
      from: undefined,
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('falls back to replacing a stock detail when the tab stack is unavailable', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({ replaceCurrentDetail: true }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '0xaapl',
        networkId: 'evm--1',
        symbol: 'AAPLon',
        stockId: 'AAPL',
        stock: {
          subtitle: 'Apple Inc.',
          sourceLogoUri: '',
          underlyingAssetTicker: 'AAPL',
        },
      });
    });

    expect(mockNavigationReplace).toHaveBeenCalledWith('MarketStockDetail', {
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
      network: 'eth',
      isNative: undefined,
      from: undefined,
    });
    expect(mockNavigationPush).not.toHaveBeenCalled();
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it.each([true, false])(
    'retains the sidebar route when selecting a stock=%s',
    async (isStock) => {
      platformEnv.isExtensionUiPopup = false;
      mockCurrentRouteName = isStock ? 'MarketDetailV2' : 'MarketStockDetail';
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
                { key: 'market-detail', name: mockCurrentRouteName },
              ],
            },
          },
        ],
      });
      const { result } = renderHook(() =>
        useToDetailPage({ replaceCurrentDetail: true }),
      );
      await act(async () => {
        await result.current({
          ...tokenItem,
          ...(isStock ? { stockId: 'TSM' } : {}),
        });
      });
      expect(mockNavigationDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'RESET',
          target: 'market-stack',
          payload: expect.objectContaining({
            routes: expect.arrayContaining([
              expect.objectContaining({
                key: 'market-detail',
                name: isStock ? 'MarketStockDetail' : 'MarketDetailV2',
              }),
            ]),
          }),
        }),
      );
      expect(mockNavigationReplace).not.toHaveBeenCalled();
      expect(mockNavigationPush).not.toHaveBeenCalled();
    },
  );

  it('updates the current V2 detail route without replacing it', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({
        marketTokenCategory: 'top_coins',
        replaceCurrentDetail: true,
      }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'ETH',
        isNative: true,
        marketTokenId: 'ethereum',
      });
    });

    expect(mockNavigationSetParams).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenAddress: '',
        network: 'eth',
        isNative: true,
        marketTokenId: 'ethereum',
        marketTokenCategory: 'top_coins',
      }),
    );
    expect(mockNavigationPush).not.toHaveBeenCalled();
    expect(mockNavigationReplace).not.toHaveBeenCalled();
  });

  it('replaces a native token detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    mockCurrentRouteName = 'MarketNativeDetail';
    const { result } = renderHook(() =>
      useToDetailPage({
        marketTokenCategory: 'top_coins',
        replaceCurrentDetail: true,
      }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'ETH',
        isNative: true,
      });
    });

    expect(mockNavigationReplace).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '',
      network: 'eth',
      isNative: true,
      from: undefined,
      marketTokenCategory: 'top_coins',
    });
  });

  it('previews the 24h figures of a row listed under a shorter time range', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());
    // A list row under the 1h range: -4% and 100 of volume over the hour,
    // +50% and 9000 over the day.
    const row = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        price: '12',
        priceChange1hPercent: '-4',
        priceChange24hPercent: '50',
        price1hAgo: '12.5',
        price24hAgo: '8',
        volume1h: '100',
        volume24h: '9000',
      },
      { chainId: 'evm--1', networkLogoUri: '', timeRange: '1h' },
    );
    expect(row.change24h).toBe(-4);

    await act(async () => {
      await result.current({ ...row, tokenAddress: row.address });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith(
      'MarketDetailV2',
      expect.objectContaining({
        legacyTokenPreview: expect.objectContaining({
          price: 12,
          change24h: 50,
          turnover: 9000,
        }),
      }),
    );
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('preserves the originating market category for normal token detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({ marketTokenCategory: 'top_coins' }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--1',
        symbol: 'ETH',
        isNative: true,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '',
      network: 'eth',
      isNative: true,
      from: undefined,
      marketTokenCategory: 'top_coins',
    });
    expect(preloadMarketDetailV2Page).toHaveBeenLastCalledWith({
      includeBodyModules: true,
      includeHeavyModules: true,
      isStockRoute: false,
      layout: 'mobile',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('forwards legacy top-coins compatibility params to V2 detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({ marketTokenCategory: 'top_coins' }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'evm--999',
        symbol: 'HYPE',
        isNative: true,
        marketTokenId: 'hyperliquid',
        skipMarketDataFetch: true,
        disableTrade: true,
        showFavoriteButton: false,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '',
      network: 'eth',
      isNative: true,
      from: undefined,
      marketTokenId: 'hyperliquid',
      skipMarketDataFetch: true,
      disableTrade: true,
      showFavoriteButton: false,
      marketTokenCategory: 'top_coins',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('preserves asset and variant identity for Top Coins detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() =>
      useToDetailPage({ marketTokenCategory: 'top_coins' }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '',
        networkId: 'doge--0',
        symbol: 'DOGE',
        isNative: true,
        marketTokenId: 'doge',
        marketVariantId: 'doge-doge--0-1',
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '',
      network: 'eth',
      isNative: true,
      from: undefined,
      marketTokenId: 'doge',
      marketVariantId: 'doge-doge--0-1',
      marketTokenCategory: 'top_coins',
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('opens an ordinary search result directly with its preview', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const tokenDetailPreview = {
      address: '0xbtc',
      networkId: 'evm--1',
      isNative: false,
      name: 'Bitcoin',
      symbol: 'BTC',
      decimals: 8,
      selectedAt: 1,
    };
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xbtc',
        networkId: 'evm--1',
        symbol: 'BTC',
        isNative: false,
        tokenDetailPreview,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: '0xbtc',
      network: 'eth',
      isNative: false,
      from: undefined,
      legacyTokenPreview: tokenDetailPreview,
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('preserves native search identity without inferring an asset', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const tokenDetailPreview = {
      address: 'native',
      networkId: 'btc--0',
      isNative: true,
      name: 'Bitcoin',
      symbol: 'BTC',
      decimals: 8,
      selectedAt: 1,
    };
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: 'native',
        networkId: 'btc--0',
        symbol: 'BTC',
        isNative: true,
        tokenDetailPreview,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: 'native',
      network: 'eth',
      isNative: true,
      from: undefined,
      legacyTokenPreview: tokenDetailPreview,
    });
    expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('does not block a later ordinary token navigation', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xfirst',
        networkId: 'evm--1',
        symbol: 'FIRST',
        isNative: false,
      });
      await result.current({
        tokenAddress: '0xsecond',
        networkId: 'evm--1',
        symbol: 'SECOND',
        isNative: false,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledTimes(2);
    expect(mockNavigationPush).toHaveBeenLastCalledWith(
      'MarketDetailV2',
      expect.objectContaining({
        tokenAddress: '0xsecond',
      }),
    );
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('keeps chain identity when the backend does not provide an assetId', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: 'DifferentBitcoinToken',
        networkId: 'sol--101',
        symbol: 'BTC',
        isNative: false,
      });
    });

    expect(mockNavigationPush).toHaveBeenCalledWith('MarketDetailV2', {
      tokenAddress: 'DifferentBitcoinToken',
      network: 'eth',
      isNative: false,
      from: undefined,
    });
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('uses a complete search preview for ordinary token detail', async () => {
    const mockedPlatformEnv = platformEnv as typeof platformEnv & {
      isExtensionUiPopup: boolean;
    };
    mockedPlatformEnv.isExtensionUiPopup = false;
    const tokenDetailPreview = {
      address: '0xabc',
      networkId: 'evm--1',
      isNative: false,
      name: 'ABC Token',
      symbol: 'ABC',
      decimals: 18,
      price: 1,
      selectedAt: 1,
    };
    const { result } = renderHook(() => useToDetailPage());

    await act(async () => {
      await result.current({
        tokenAddress: '0xabc',
        networkId: 'evm--1',
        symbol: 'ABC',
        isNative: false,
        tokenDetailPreview,
      });
    });

    expect(mockPrepareTokenDetailPreview).not.toHaveBeenCalled();
    expect(mockClearTokenDetail).not.toHaveBeenCalled();
    expect(mockNavigationPush).toHaveBeenCalledWith(
      'MarketDetailV2',
      expect.objectContaining({ legacyTokenPreview: tokenDetailPreview }),
    );
    mockedPlatformEnv.isExtensionUiPopup = true;
  });

  it('opens stock detail by stockId from an extension surface', async () => {
    const { result } = renderHook(() =>
      useToDetailPage({ showFavoriteButton: false }),
    );

    await act(async () => {
      await result.current({
        tokenAddress: '0xaapl',
        networkId: 'evm--1',
        symbol: 'AAPLon',
        disableTrade: true,
        stockId: 'AAPL',
        stock: {
          subtitle: 'Apple Inc.',
          sourceLogoUri: '',
          underlyingAssetTicker: 'AAPL',
        },
      });
    });

    expect(openExtensionMarketStockDetailMock).toHaveBeenCalledWith({
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
      network: 'eth',
      isNative: undefined,
      from: EEnterWay.ExtensionPopup,
      disableTrade: true,
      showFavoriteButton: false,
    });
    expect(openExtensionMarketTokenDetailMock).not.toHaveBeenCalled();
  });

  it('delays closing the extension popup after opening market token detail in expand tab', async () => {
    const { result } = renderHook(() =>
      useToDetailPage({
        switchToMarketTabFirst: true,
        from: EEnterWay.Search,
        showFavoriteButton: false,
      }),
    );

    const tokenDetailPreview = {
      address: '0xabc',
      networkId: 'evm--1',
      isNative: false,
      name: 'ABC Token',
      symbol: 'ABC',
      decimals: 18,
      selectedAt: 1,
    };

    await act(async () => {
      await result.current({
        tokenAddress: '0xabc',
        networkId: 'evm--1',
        symbol: 'ABC',
        isNative: false,
        tokenDetailPreview,
      });
    });

    expect(openExtensionMarketTokenDetailMock).toHaveBeenCalledWith({
      tokenAddress: '0xabc',
      network: 'eth',
      isNative: false,
      from: EEnterWay.Search,
      showFavoriteButton: false,
      tokenDetailPreview,
    });
    expect(globalThis.close).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(100);
    });

    expect(globalThis.close).toHaveBeenCalledTimes(1);
  });
});
