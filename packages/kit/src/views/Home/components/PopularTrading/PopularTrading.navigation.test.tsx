/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketListingWatchlistQuote } from '@onekeyhq/shared/types/market';
import type {
  IMarketBasicConfigResponse,
  IMarketStockPublicItem,
} from '@onekeyhq/shared/types/marketV2';

import { PopularTrading } from './PopularTrading';

import type { IFavoriteTokenDisplay } from './types';

const mockRecord: IFavoriteTokenDisplay = {
  assetId: 'bitcoin',
  chainId: '',
  contractAddress: '',
  isNative: false,
  symbol: 'BTC',
  name: 'Bitcoin',
  logoUrl: '',
  price: 1,
  priceChange24h: 0,
  marketCap: 1,
  volume24h: 1,
};
let mockCategoryRecord = mockRecord;
let mockShowFavorites = false;
let mockRecommendationResult: IFavoriteTokenDisplay[] | undefined;
let mockRefreshFavorites: () => Promise<void>;
let mockUseRealPromiseResult = false;
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual(
    '../../../../../../components/src/hooks/useDeferredPromise',
  ) as typeof import('@onekeyhq/components/src/hooks/useDeferredPromise');
  const Stack = ({
    children,
    minHeight,
    height,
    testID,
    onPress,
    disabled,
  }: PropsWithChildren<{
    minHeight?: number;
    height?: number;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
  }>) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        style={{ minHeight, height }}
        onClick={onPress}
        disabled={disabled}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID} style={{ minHeight, height }}>
        {children}
      </div>
    );
  return {
    Stack,
    XStack: Stack,
    YStack: Stack,
    SizableText: Stack,
    Button: Stack,
    HeightTransition: ({ children }: PropsWithChildren) => (
      <div data-testid="market-height-transition">{children}</div>
    ),
    Icon: ({ name }: { name: string }) =>
      name === 'CheckRadioSolid' ? (
        <span data-testid="recommend-selected" />
      ) : null,
    IconButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" aria-label="Remove favorite" onClick={onPress} />
    ),
    useMedia: () => ({ md: false }),
    Toast: { error: jest.fn(), success: jest.fn() },
    rootNavigationRef: { current: { navigate: jest.fn() } },
    getSharedButtonStyles: () => ({ sharedFrameStyles: {} }),
    useDeferredPromise,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: false,
    isExtensionUiPopup: true,
    isWeb: false,
    isNative: false,
    isNativeAndroid: false,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { getNetworkShortCode: () => 'btc' },
}));
jest.mock('@onekeyhq/shared/src/utils/perpsUtils', () => ({
  getTokenSubtitle: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    dex: {
      watchlist: {
        dexAddToWatchlist: jest.fn(),
        dexRemoveFromWatchlist: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: { openExtensionMarketTokenDetail: jest.fn() },
    serviceMarket: { fetchMarketAssetDetail: jest.fn() },
    serviceHyperliquid: { getTokenSearchAliases: jest.fn() },
    serviceMarketV2: {
      fetchMarketPerpsTokenList: jest.fn(),
      syncToPerpsAtom: jest.fn(),
      getMarketWatchListV2: jest.fn(),
      fetchMarketBasicConfig: jest.fn(),
      fetchMarketListingWatchlistQuote: jest.fn(),
      fetchMarketStockBatch: jest.fn(),
      addMarketWatchListV2: jest.fn(),
      removeMarketWatchListV2: jest.fn(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Loading', () => ({
  ListLoading: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ switchTab: jest.fn() }),
}));
jest.mock('@react-navigation/native', () => ({
  CommonActions: {
    setParams: jest.fn((params: unknown) => ({
      type: 'SET_PARAMS',
      payload: { params },
    })),
    reset: jest.fn((state: unknown) => ({
      type: 'RESET',
      payload: state,
    })),
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    method: () => Promise<void>,
    _deps: unknown[],
    options?: { watchLoading?: boolean },
  ) => {
    if (options?.watchLoading) mockRefreshFavorites = method;
    if (mockUseRealPromiseResult) {
      const { usePromiseResult: actualImplementation } = jest.requireActual(
        '@onekeyhq/kit/src/hooks/usePromiseResult',
      ) as typeof import('@onekeyhq/kit/src/hooks/usePromiseResult');
      return actualImplementation(method, _deps, options);
    }
    return {
      isLoading: false,
      run: options?.watchLoading ? method : jest.fn(),
      result: options?.watchLoading ? undefined : mockRecommendationResult,
    };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../../../Market/hooks', () => ({
  useMarketBasicConfig: () => ({
    isLoading: false,
    homeTab: [],
    perpsCategories: [],
    spotCategories: [],
  }),
  useNavigateToMarketTab: () => jest.fn(),
  usePerpsNavigation: () => ({ navigateToPerps: jest.fn() }),
}));
jest.mock('../../../Market/MarketHomeV2/components/CategorySelector', () => ({
  CategorySelector: () => null,
}));
jest.mock(
  '../../../Market/MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers',
  () => ({ getNativeTokenInfo: jest.fn() }),
);
jest.mock(
  '../../../Market/MarketHomeV2/components/MarketTopCoinsList/hooks/useMarketTopCoins',
  () => ({ useMarketTopCoinResolver: () => jest.fn() }),
);
jest.mock('../RichBlock/RichBlock', () => ({
  RichBlock: ({ content }: { content: ReactNode }) => <div>{content}</div>,
}));
jest.mock('./metricColumns', () => ({
  HOME_MARKET_TABLE_ROW_MIN_HEIGHT: 68,
  HOME_MARKET_TABLE_HEADER_MIN_HEIGHT: 0,
  renderPopularTradingStockBadges: () => null,
}));
jest.mock('./useHomeMarketCategoryTokens', () => ({
  useHomeMarketCategoryTokens: () => ({
    categoryTokens: [mockCategoryRecord],
    isCategoryLoading: false,
  }),
}));
jest.mock('./utils', () => ({
  buildHomeMarketCategories: ({
    favoritesCategory,
  }: {
    favoritesCategory: { id: string; name: string };
  }) =>
    mockShowFavorites
      ? [favoritesCategory]
      : [{ id: 'top_coins', name: 'Top Coins' }],
  getTokenKey: (token: IFavoriteTokenDisplay) =>
    token.assetId ?? token.stockId ?? token.perpsCoin ?? token.symbol,
  buildHomeRecommendAddSortIndexes: () => [1000, 1001, 1002, 1003],
  shouldShowHomeRecommendCards: ({
    visibleFavoriteCount,
  }: {
    visibleFavoriteCount: number;
  }) => visibleFavoriteCount === 0,
  mapMarketPerpsTokenToDisplay: ({
    token,
  }: {
    token: { name: string; displayName: string; markPrice: string };
  }): IFavoriteTokenDisplay => ({
    chainId: '',
    contractAddress: '',
    isNative: false,
    symbol: token.displayName,
    name: token.displayName,
    logoUrl: '',
    price: Number(token.markPrice),
    priceChange24h: 0,
    marketCap: 0,
    volume24h: 0,
    perpsCoin: token.name,
  }),
}));
jest.mock('./MarketCategoryTokenList', () => ({
  PopularTradingTokenListRows: ({
    tokens,
    renderStarButton,
  }: {
    tokens: IFavoriteTokenDisplay[];
    renderStarButton: (record: IFavoriteTokenDisplay) => ReactNode;
  }) => (
    <div data-testid="favorite-list">
      {tokens.map((token) => token.symbol).join(', ')}
      {tokens.map((token) => (
        <span
          key={
            token.assetId ?? token.stockId ?? token.perpsCoin ?? token.symbol
          }
        >
          {renderStarButton(token)}
        </span>
      ))}
    </div>
  ),
  MarketCategoryTokenList: ({
    onTokenPress,
    onStarPress,
  }: {
    onTokenPress: (record: IFavoriteTokenDisplay) => void;
    onStarPress: (record: IFavoriteTokenDisplay) => Promise<void>;
  }) => (
    <>
      <button type="button" onClick={() => onTokenPress(mockRecord)}>
        Open token
      </button>
      <button
        type="button"
        onClick={() => void onStarPress(mockCategoryRecord)}
      >
        Toggle favorite
      </button>
    </>
  ),
}));

const openDetail = jest.spyOn(
  backgroundApiProxy.serviceApp,
  'openExtensionMarketTokenDetail',
);
const fetchAsset = jest.spyOn(
  backgroundApiProxy.serviceMarket,
  'fetchMarketAssetDetail',
);
const getWatchList = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'getMarketWatchListV2',
);
const fetchRecommendations = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'fetchMarketBasicConfig',
);
const fetchListingQuote = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'fetchMarketListingWatchlistQuote',
);
const fetchStockBatch = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'fetchMarketStockBatch',
);
const addWatchList = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'addMarketWatchListV2',
);
const removeWatchList = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'removeMarketWatchListV2',
);
const fetchPerps = jest.spyOn(
  backgroundApiProxy.serviceMarketV2,
  'fetchMarketPerpsTokenList',
);
beforeEach(() => {
  jest.clearAllMocks();
  mockCategoryRecord = mockRecord;
  fetchPerps.mockReset().mockResolvedValue({ tokens: [], updatedAt: 0 });
  jest.replaceProperty(platformEnv, 'isNative', false);
  jest.replaceProperty(platformEnv, 'isNativeAndroid', false);
  jest.replaceProperty(platformEnv, 'isDesktop', false);
  jest.replaceProperty(platformEnv, 'isExtensionUiPopup', true);
  jest.replaceProperty(platformEnv, 'isWeb', false);
  mockShowFavorites = false;
  mockRecommendationResult = undefined;
  mockUseRealPromiseResult = false;
  getWatchList.mockReset().mockResolvedValue({ data: [] });
  fetchRecommendations.mockReset();
  fetchListingQuote.mockReset();
  fetchStockBatch.mockReset().mockResolvedValue([]);
  addWatchList.mockReset().mockResolvedValue(undefined);
  removeWatchList.mockReset().mockResolvedValue(undefined);
  openDetail.mockReset().mockResolvedValue(undefined);
  fetchAsset.mockReset().mockResolvedValue({
    selectedVariant: {
      networkId: 'btc--0',
      tokenAddress: '',
      isNative: true,
      variantId: 'bitcoin-native',
    },
  } as Awaited<
    ReturnType<typeof backgroundApiProxy.serviceMarket.fetchMarketAssetDetail>
  >);
});

afterEach(() => {
  jest.useRealTimers();
});

it('reserves the same content space when switching to empty favorites in non-desktop table layout', async () => {
  mockRecommendationResult = [mockRecord];
  const view = render(<PopularTrading tableLayout />);
  const content = screen.getByTestId('home-market-content');
  const height = content.style.minHeight;
  expect(Number.parseFloat(height)).toBeGreaterThan(0);
  expect(screen.getByText('Open token')).toBeTruthy();
  mockShowFavorites = true;
  view.rerender(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  expect(screen.queryByText('Open token')).toBeNull();
  expect(screen.getByTestId('home-header-actions-btn')).toBeTruthy();
  expect(screen.getByText('Bitcoin').closest('[style*="min-height"]')).toBe(
    content,
  );
  expect(screen.getByTestId('home-market-content')).toBe(content);
  expect(content.style.minHeight).toBe(height);
});

it('sizes desktop empty favorites to their content while keeping category height reserved across switches', async () => {
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  jest.replaceProperty(platformEnv, 'isExtensionUiPopup', false);
  mockRecommendationResult = [mockRecord];
  const view = render(<PopularTrading tableLayout />);
  await act(mockRefreshFavorites);
  const content = screen.getByTestId('home-market-content');
  const transition = content.parentElement;
  const categoryMinHeight = content.style.minHeight;
  expect(Number.parseFloat(categoryMinHeight)).toBeGreaterThan(0);

  mockShowFavorites = true;
  view.rerender(<PopularTrading tableLayout />);
  expect(screen.getByTestId('home-header-actions-btn')).toBeTruthy();
  expect(content.style.minHeight).toBe('');
  expect(screen.getByTestId('market-height-transition')).toBe(transition);

  mockShowFavorites = false;
  view.rerender(<PopularTrading tableLayout />);
  expect(screen.getByText('Open token')).toBeTruthy();
  expect(content.style.minHeight).toBe(categoryMinHeight);
  expect(screen.getByTestId('market-height-transition')).toBe(transition);
});

it('keeps keyboard focus on Add Tokens when the desktop layout changes', async () => {
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  jest.replaceProperty(platformEnv, 'isExtensionUiPopup', false);
  mockShowFavorites = true;
  mockRecommendationResult = [mockRecord];
  const view = render(<PopularTrading tableLayout />);
  await act(mockRefreshFavorites);
  const addTokens = screen.getByTestId('home-header-actions-btn');
  addTokens.focus();
  expect(document.activeElement).toBe(addTokens);

  view.rerender(<PopularTrading tableLayout={false} />);
  expect(document.activeElement).toBe(addTokens);

  view.rerender(<PopularTrading tableLayout />);
  expect(document.activeElement).toBe(addTokens);
});

it('does not reserve table height for mobile recommendation cards', async () => {
  mockShowFavorites = true;
  mockRecommendationResult = [mockRecord];
  const view = render(<PopularTrading />);
  await act(async () => mockRefreshFavorites());
  const content = screen.getByTestId('home-market-content');
  expect(content.style.minHeight).toBe('');
  expect(screen.getByText('Bitcoin')).toBeTruthy();
  expect(
    screen.getByTestId('home-header-actions-btn').hasAttribute('disabled'),
  ).toBe(false);
  view.unmount();
});

it('keeps Android category height unchanged when favorites become nonempty or empty', async () => {
  jest.replaceProperty(platformEnv, 'isNative', true);
  jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
  jest.replaceProperty(platformEnv, 'isExtensionUiPopup', false);
  mockRecommendationResult = [mockRecord];
  render(<PopularTrading />);
  await act(async () => mockRefreshFavorites());
  const content = screen.getByTestId('home-market-content');
  const initialMinHeight = content.style.minHeight;

  for (const count of [1, 2, 0]) {
    getWatchList.mockResolvedValue({
      data: Array.from({ length: count }, (_, index) => ({
        assetId: `asset-${index}`,
        chainId: '',
        contractAddress: '',
      })),
    });
    fetchListingQuote.mockImplementation(async ({ assetId }) => ({
      symbol: assetId ?? '',
      name: assetId ?? '',
      logoUrl: '',
      price: '1',
    }));
    await act(mockRefreshFavorites);
    expect(screen.getByText('Open token')).toBeTruthy();
    expect(screen.getByTestId('home-market-content')).toBe(content);
    expect(content.style.minHeight).toBe(initialMinHeight);
  }
});

it.each(
  [1, 2, 3, 4].flatMap((count) => [
    { count, tableLayout: true, isNative: false },
    { count, tableLayout: false, isNative: false },
    { count, tableLayout: true, isNative: true },
    { count, tableLayout: false, isNative: true },
  ]),
)(
  'sizes $count favorites to their content in table layout $tableLayout on native $isNative',
  async ({ count, tableLayout, isNative }) => {
    jest.replaceProperty(platformEnv, 'isNative', isNative);
    jest.replaceProperty(platformEnv, 'isExtensionUiPopup', !isNative);
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: Array.from({ length: count }, (_, index) => ({
        assetId: `asset-${index}`,
        chainId: '',
        contractAddress: '',
      })),
    });
    fetchListingQuote.mockImplementation(async ({ assetId }) => ({
      symbol: assetId ?? '',
      name: assetId ?? '',
      logoUrl: '',
      price: '1',
    }));
    render(<PopularTrading tableLayout={tableLayout} />);
    await act(async () => mockRefreshFavorites());

    const list = screen.getByTestId('favorite-list');
    expect(list.textContent).toBe(
      Array.from(
        { length: Math.min(count, 3) },
        (_, index) => `asset-${index}`,
      ).join(', '),
    );
    expect(list.closest('[style*="min-height"]')).toBeNull();
    expect(list.closest<HTMLElement>('[style*="height:"]')).toBeNull();
    expect(
      screen
        .getByTestId('home-market-content')
        .querySelector('[style*="height: 50px"]'),
    ).toBeNull();
    expect(
      Boolean(screen.queryByTestId('home-show-view-more-button-btn')),
    ).toBe(count > 3);
  },
);

it('keeps the current view until recommendations are ready after clearing favorites', async () => {
  mockShowFavorites = true;
  getWatchList.mockResolvedValue({
    data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
  });
  fetchListingQuote.mockResolvedValue({
    symbol: 'BTC',
    name: 'Bitcoin',
    logoUrl: '',
  });
  render(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  expect(screen.getByTestId('favorite-list').textContent).toBe('BTC');

  getWatchList.mockResolvedValue({ data: [] });
  const config = Promise.withResolvers<IMarketBasicConfigResponse>();
  fetchRecommendations.mockReturnValueOnce(config.promise);
  let refresh: Promise<void>;
  await act(async () => {
    refresh = mockRefreshFavorites();
  });
  expect(screen.queryByText(ETranslations.global_no_data)).toBeNull();
  expect(screen.getByTestId('favorite-list').textContent).toBe('BTC');

  await act(async () => {
    config.resolve({
      code: 0,
      message: '',
      data: {
        tradingViewUrl: '',
        networkList: [],
        recommendTokens: [],
        searchRecommendTokens: [],
        refreshInterval: 30,
        minLiquidity: 0,
      },
    });
    await refresh;
  });
  expect(screen.queryByTestId('favorite-list')).toBeNull();
  expect(screen.getByText(ETranslations.global_no_data)).toBeTruthy();
});

it('switches directly to preloaded recommendations when the last favorite is removed', async () => {
  mockShowFavorites = true;
  mockRecommendationResult = [
    { ...mockRecord, assetId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  ];
  getWatchList.mockResolvedValue({
    data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
  });
  fetchListingQuote.mockResolvedValue({
    symbol: 'BTC',
    name: 'Bitcoin',
    logoUrl: '',
  });
  render(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  getWatchList.mockResolvedValue({ data: [] });
  await act(async () => mockRefreshFavorites());
  expect(screen.queryByTestId('favorite-list')).toBeNull();
  expect(screen.queryByText(ETranslations.global_no_data)).toBeNull();
  expect(screen.getByText('Ethereum')).toBeTruthy();
});

it('clears removed favorites even when recommendations fail before the preload succeeds', async () => {
  mockShowFavorites = true;
  getWatchList.mockResolvedValue({
    data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
  });
  fetchListingQuote.mockResolvedValue({
    symbol: 'BTC',
    name: 'Bitcoin',
    logoUrl: '',
  });
  render(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  expect(screen.getByTestId('favorite-list').textContent).toBe('BTC');

  getWatchList.mockResolvedValue({ data: [] });
  fetchRecommendations.mockRejectedValue(new Error('offline'));
  await act(async () => mockRefreshFavorites());
  expect(screen.queryByTestId('favorite-list')).toBeNull();
  expect(screen.getByText(ETranslations.global_no_data)).toBeTruthy();
});

describe('recommendation refresh lifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUseRealPromiseResult = true;
    mockShowFavorites = true;
    fetchRecommendations.mockResolvedValue({
      data: { recommendTokens: [{ assetId: 'ethereum' }] },
    } as IMarketBasicConfigResponse);
    fetchListingQuote.mockResolvedValue({
      symbol: 'ETH',
      name: 'Ethereum',
      logoUrl: '',
    });
  });

  it('refreshes recommendations after preloading and retains them during a failed poll', async () => {
    const view = render(<PopularTrading tableLayout />);
    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Ethereum')).toBeTruthy();

    fetchListingQuote.mockResolvedValue({
      symbol: 'SOL',
      name: 'Solana',
      logoUrl: '',
    });
    fetchRecommendations.mockResolvedValue({
      data: { recommendTokens: [{ assetId: 'solana' }] },
    } as IMarketBasicConfigResponse);
    await act(async () => jest.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('Solana')).toBeTruthy();
    expect(screen.queryByText('Ethereum')).toBeNull();

    fetchRecommendations.mockRejectedValue(new Error('offline'));
    await act(async () => jest.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText('Solana')).toBeTruthy();
    expect(screen.queryByText(ETranslations.global_no_data)).toBeNull();
    view.unmount();
  });

  it('isolates failed optional preloads while showing favorites', async () => {
    getWatchList.mockResolvedValue({
      data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
    });
    fetchListingQuote.mockResolvedValue({
      symbol: 'BTC',
      name: 'Bitcoin',
      logoUrl: '',
    });
    const error = Object.assign(new Error('recommendations unavailable'), {
      autoToast: true,
    });
    fetchRecommendations.mockRejectedValue(error);
    const view = render(<PopularTrading tableLayout />);
    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId('favorite-list').textContent).toBe('BTC');
    expect(error.autoToast).toBe(false);
    expect(Toast.error).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('recommendation selection during refresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUseRealPromiseResult = true;
    mockShowFavorites = true;
    fetchRecommendations.mockResolvedValue({
      data: {
        recommendTokens: [{ assetId: 'ethereum' }, { assetId: 'solana' }],
      },
    } as IMarketBasicConfigResponse);
    fetchListingQuote.mockImplementation(async ({ assetId }) => ({
      symbol: assetId === 'ethereum' ? 'ETH' : 'SOL',
      name: assetId === 'ethereum' ? 'Ethereum' : 'Solana',
      logoUrl: '',
      price: '1',
    }));
  });

  it.each([true, false])(
    'keeps a deselected recommendation out of Add after polling in table layout %p',
    async (tableLayout) => {
      const view = render(<PopularTrading tableLayout={tableLayout} />);
      await act(async () => jest.advanceTimersByTimeAsync(0));
      expect(screen.getAllByTestId('recommend-selected')).toHaveLength(2);
      fireEvent.click(screen.getByText('Ethereum'));
      expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);

      await act(async () => jest.advanceTimersByTimeAsync(30_000));
      expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);
      await act(async () =>
        fireEvent.click(screen.getByTestId('home-header-actions-btn')),
      );
      expect(addWatchList).toHaveBeenCalledTimes(1);
      expect(addWatchList).toHaveBeenCalledWith({
        callerName: 'PopularTrading',
        watchList: [expect.objectContaining({ assetId: 'solana' })],
      });
      expect(Toast.error).not.toHaveBeenCalled();
      view.unmount();
    },
  );

  it('keeps all recommendations deselected after polling', async () => {
    const view = render(<PopularTrading tableLayout />);
    await act(async () => jest.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByText('Ethereum'));
    fireEvent.click(screen.getByText('Solana'));
    expect(screen.queryAllByTestId('recommend-selected')).toHaveLength(0);
    await act(async () => jest.advanceTimersByTimeAsync(30_000));
    expect(screen.queryAllByTestId('recommend-selected')).toHaveLength(0);
    expect(
      screen.getByTestId('home-header-actions-btn').hasAttribute('disabled'),
    ).toBe(true);
    await act(async () =>
      fireEvent.click(screen.getByTestId('home-header-actions-btn')),
    );
    expect(addWatchList).not.toHaveBeenCalled();
    view.unmount();
  });

  it('selects newly recommended tokens while preserving deselections and dropping removed tokens', async () => {
    const view = render(<PopularTrading tableLayout />);
    await act(async () => jest.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByText('Ethereum'));
    fetchRecommendations.mockResolvedValue({
      data: {
        recommendTokens: [{ assetId: 'ethereum' }, { assetId: 'bitcoin' }],
      },
    } as IMarketBasicConfigResponse);
    fetchListingQuote.mockImplementation(async ({ assetId }) => ({
      symbol: assetId ?? '',
      name: assetId ?? '',
      logoUrl: '',
    }));
    await act(async () => jest.advanceTimersByTimeAsync(30_000));
    expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);
    await act(async () =>
      fireEvent.click(screen.getByTestId('home-header-actions-btn')),
    );
    expect(addWatchList).toHaveBeenCalledWith({
      callerName: 'PopularTrading',
      watchList: [expect.objectContaining({ assetId: 'bitcoin' })],
    });
    view.unmount();
  });
});

it('resolves the asset before opening and reports an async extension open failure once', async () => {
  openDetail.mockRejectedValueOnce(new Error('open failed'));
  render(<PopularTrading tableLayout />);
  await act(async () => {
    fireEvent.click(screen.getByText('Open token'));
  });
  expect(openDetail).toHaveBeenCalledWith(
    expect.objectContaining({
      network: 'btc',
      tokenAddress: '',
      isNative: true,
      marketTokenId: 'bitcoin',
    }),
  );
  expect(Toast.error).toHaveBeenCalledTimes(1);
});

it('does not show an error for an older click after a newer selection succeeds', async () => {
  let rejectFirst: (error: Error) => void = () => undefined;
  openDetail.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectFirst = reject;
      }),
  );
  render(<PopularTrading tableLayout />);
  await act(async () => {
    fireEvent.click(screen.getByText('Open token'));
  });
  await act(async () => {
    fireEvent.click(screen.getByText('Open token'));
  });
  await act(async () => {
    rejectFirst(new Error('late failure'));
  });
  expect(openDetail).toHaveBeenCalledTimes(2);
  expect(Toast.error).not.toHaveBeenCalled();
});

it('does not display an error when the extension detail opens successfully', async () => {
  render(<PopularTrading tableLayout />);
  await act(async () => {
    fireEvent.click(screen.getByText('Open token'));
  });
  expect(openDetail).toHaveBeenCalledTimes(1);
  expect(Toast.error).not.toHaveBeenCalled();
});

it('excludes both XMR favorites from the Web display limit and quote requests', async () => {
  jest.replaceProperty(platformEnv, 'isWeb', true);
  jest.replaceProperty(platformEnv, 'isExtensionUiPopup', false);
  mockShowFavorites = true;
  getWatchList.mockResolvedValue({
    data: [
      { assetId: 'monero', chainId: '', contractAddress: '' },
      { chainId: 'xmr--0', contractAddress: '', isNative: true },
      ...['btc', 'eth', 'sol'].map((assetId) => ({
        assetId,
        chainId: '',
        contractAddress: '',
      })),
    ],
  });
  fetchListingQuote.mockImplementation(async ({ assetId }) => ({
    symbol: assetId?.toUpperCase() ?? '',
    name: assetId ?? '',
    logoUrl: '',
  }));
  render(<PopularTrading tableLayout />);
  await act(mockRefreshFavorites);

  expect(screen.getByTestId('favorite-list').textContent).toBe('BTC, ETH, SOL');
  expect(screen.queryByTestId('home-show-view-more-button-btn')).toBeNull();
  expect(fetchListingQuote.mock.calls.map(([item]) => item.assetId)).toEqual([
    'btc',
    'eth',
    'sol',
  ]);
  expect(removeWatchList).not.toHaveBeenCalled();
});

it('removes a favorite before the remaining quote refresh settles', async () => {
  mockShowFavorites = true;
  getWatchList.mockResolvedValue({
    data: [
      { assetId: 'bitcoin', chainId: '', contractAddress: '' },
      { assetId: 'ethereum', chainId: '', contractAddress: '' },
    ],
  });
  fetchListingQuote.mockImplementation(async (item) => ({
    symbol: item.assetId === 'bitcoin' ? 'BTC' : 'ETH',
    name: item.assetId === 'bitcoin' ? 'Bitcoin' : 'Ethereum',
    logoUrl: '',
  }));
  render(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  expect(screen.getByTestId('favorite-list').textContent).toBe('BTC, ETH');

  const quote = Promise.withResolvers<
    IMarketListingWatchlistQuote | undefined
  >();
  getWatchList.mockResolvedValue({
    data: [{ assetId: 'ethereum', chainId: '', contractAddress: '' }],
  });
  fetchListingQuote.mockReturnValue(quote.promise);
  await act(async () =>
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Remove favorite' })[0],
    ),
  );
  expect(screen.getByTestId('favorite-list').textContent).toBe('ETH');
  await act(async () =>
    quote.resolve({ symbol: 'ETH', name: 'Ethereum', logoUrl: '' }),
  );
  expect(screen.getByTestId('favorite-list').textContent).toBe('ETH');
});

it('does not restore removed favorites when an older quote request finishes last', async () => {
  mockShowFavorites = true;
  getWatchList.mockResolvedValue({
    data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
  });
  const quote = Promise.withResolvers<
    IMarketListingWatchlistQuote | undefined
  >();
  fetchListingQuote.mockReturnValue(quote.promise);
  render(<PopularTrading tableLayout />);
  let oldRefresh: Promise<void>;
  await act(async () => {
    oldRefresh = mockRefreshFavorites();
  });

  getWatchList.mockResolvedValue({ data: [] });
  mockRecommendationResult = [];
  fetchRecommendations.mockResolvedValue({
    code: 0,
    message: '',
    data: {
      tradingViewUrl: '',
      networkList: [],
      recommendTokens: [],
      searchRecommendTokens: [],
      refreshInterval: 30,
      minLiquidity: 0,
    },
  });
  await act(async () => mockRefreshFavorites());
  await act(async () => {
    quote.resolve({ symbol: 'BTC', name: 'Bitcoin', logoUrl: '' });
    await oldRefresh;
  });
  expect(screen.queryByTestId('favorite-list')).toBeNull();
  expect(screen.getByText(ETranslations.global_no_data)).toBeTruthy();
});

it('keeps a token pending until its membership refresh settles before allowing another toggle', async () => {
  const membership =
    Promise.withResolvers<
      Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceMarketV2.getMarketWatchListV2
        >
      >
    >();
  const quote = Promise.withResolvers<
    IMarketListingWatchlistQuote | undefined
  >();
  getWatchList.mockReturnValueOnce(membership.promise);
  fetchListingQuote.mockReturnValueOnce(quote.promise);
  render(<PopularTrading tableLayout />);

  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Toggle favorite' })),
  );
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Toggle favorite' })),
  );
  expect(addWatchList).toHaveBeenCalledTimes(1);

  await act(async () => {
    membership.resolve({
      data: [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }],
    });
  });
  getWatchList.mockResolvedValue({ data: [] });
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Toggle favorite' })),
  );
  expect(removeWatchList).toHaveBeenCalledTimes(1);
  expect(addWatchList).toHaveBeenCalledTimes(1);
  await act(async () =>
    quote.resolve({ symbol: 'BTC', name: 'Bitcoin', logoUrl: '' }),
  );
  expect(Toast.error).not.toHaveBeenCalled();
});

describe.each(['spot', 'perps'])('%s favorite error handling', (kind) => {
  beforeEach(() => {
    if (kind === 'perps') {
      mockCategoryRecord = {
        ...mockRecord,
        assetId: undefined,
        perpsCoin: 'BTC',
      };
    }
  });

  it('does not report a saved favorite as failed when membership revalidation rejects', async () => {
    const error = Object.assign(new Error('readback failed'), {
      autoToast: true,
    });
    getWatchList.mockRejectedValueOnce(error);
    render(<PopularTrading tableLayout />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Toggle favorite' })),
    );
    expect(addWatchList).toHaveBeenCalledTimes(1);
    expect(Toast.error).not.toHaveBeenCalled();
    expect(error.autoToast).toBe(false);
  });

  it('still reports an actual favorite write failure', async () => {
    addWatchList.mockRejectedValueOnce(new Error('write failed'));
    render(<PopularTrading tableLayout />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Toggle favorite' })),
    );
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });
});

it('preserves recommendation deselections while polling an unchanged cached favorite with no quote', async () => {
  mockShowFavorites = true;
  mockCategoryRecord = { ...mockRecord, assetId: undefined, perpsCoin: 'BTC' };
  mockRecommendationResult = [
    { ...mockRecord, assetId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
    { ...mockRecord, assetId: 'solana', symbol: 'SOL', name: 'Solana' },
  ];
  getWatchList.mockResolvedValue({
    data: [{ chainId: '', contractAddress: '', perpsCoin: 'BTC' }],
  });
  render(<PopularTrading tableLayout />);
  await act(async () => mockRefreshFavorites());
  fireEvent.click(screen.getByText('Ethereum'));
  expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);

  const quote =
    Promise.withResolvers<
      Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceMarketV2.fetchMarketPerpsTokenList
        >
      >
    >();
  fetchPerps.mockReturnValueOnce(quote.promise);
  let refresh: Promise<void>;
  await act(async () => {
    refresh = mockRefreshFavorites();
  });
  expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);
  await act(async () => {
    quote.resolve({ tokens: [], updatedAt: 0 });
    await refresh;
  });
  expect(screen.getAllByTestId('recommend-selected')).toHaveLength(1);
  await act(async () =>
    fireEvent.click(screen.getByTestId('home-header-actions-btn')),
  );
  expect(addWatchList).toHaveBeenCalledWith({
    callerName: 'PopularTrading',
    watchList: [expect.objectContaining({ assetId: 'solana' })],
  });
});

describe('delisted listing favorites (OK-64243)', () => {
  const stockQuote = (stockId: string): IMarketStockPublicItem => ({
    stockId,
    symbol: stockId,
    name: stockId,
    logoUrl: `https://cdn.example/${stockId}.png`,
    assetType: 'stock',
    currency: 'USD',
    price: '100',
    priceChange24hPercent: '1.5',
    volume24h: '1000000',
  });

  it('omits delisted stock favorites from Home favorites without rendering placeholder rows', async () => {
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch.mockResolvedValue([stockQuote('AAPL'), stockQuote('NVDA')]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe('AAPL, NVDA');
    expect(screen.queryByTestId('home-show-view-more-button-btn')).toBeNull();
    expect(fetchStockBatch).toHaveBeenCalledWith({
      stockIds: ['ICBC', 'AAPL', 'NVDA'],
    });
  });

  it('backfills valid favorites past delisted stocks and updates View more accurately', async () => {
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { stockId: 'TSLA', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch
      .mockResolvedValueOnce([stockQuote('AAPL'), stockQuote('NVDA')])
      .mockResolvedValueOnce([stockQuote('TSLA')]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe(
      'AAPL, NVDA, TSLA',
    );
    expect(screen.queryByTestId('home-show-view-more-button-btn')).toBeNull();
    expect(fetchStockBatch).toHaveBeenNthCalledWith(1, {
      stockIds: ['ICBC', 'AAPL', 'NVDA'],
    });
    expect(fetchStockBatch).toHaveBeenNthCalledWith(2, {
      stockIds: ['TSLA'],
    });

    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { stockId: 'TSLA', chainId: '', contractAddress: '' },
        { stockId: 'MSFT', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch
      .mockResolvedValueOnce([stockQuote('AAPL'), stockQuote('NVDA')])
      .mockResolvedValueOnce([stockQuote('TSLA')]);
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe(
      'AAPL, NVDA, TSLA',
    );
    expect(screen.getByTestId('home-show-view-more-button-btn')).toBeTruthy();
  });

  it('falls back to recommendation cards when every stored stock favorite is delisted', async () => {
    mockShowFavorites = true;
    mockRecommendationResult = [
      { ...mockRecord, assetId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
    ];
    getWatchList.mockResolvedValue({
      data: [{ stockId: 'ICBC', chainId: '', contractAddress: '' }],
    });
    fetchStockBatch.mockResolvedValue([]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(screen.queryByTestId('favorite-list')).toBeNull();
    expect(screen.getByText('Ethereum')).toBeTruthy();
  });

  it('stops backfilling when the stock batch request fails', async () => {
    mockShowFavorites = true;
    mockRecommendationResult = [mockRecord];
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { stockId: 'TSLA', chainId: '', contractAddress: '' },
        { stockId: 'MSFT', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch.mockRejectedValue(new Error('offline'));
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(fetchStockBatch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('favorite-list')).toBeNull();
  });

  it('retains previously loaded stock favorites when a refresh fails and clears them on confirmed omission', async () => {
    mockShowFavorites = true;
    mockRecommendationResult = [
      { ...mockRecord, assetId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
    ];
    getWatchList.mockResolvedValue({
      data: [{ stockId: 'AAPL', chainId: '', contractAddress: '' }],
    });
    fetchStockBatch.mockResolvedValueOnce([stockQuote('AAPL')]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());
    expect(screen.getByTestId('favorite-list').textContent).toBe('AAPL');

    fetchStockBatch.mockRejectedValueOnce(new Error('offline'));
    await act(async () => mockRefreshFavorites());
    expect(screen.getByTestId('favorite-list').textContent).toBe('AAPL');

    fetchStockBatch.mockResolvedValueOnce([]);
    await act(async () => mockRefreshFavorites());
    expect(screen.queryByTestId('favorite-list')).toBeNull();
    expect(screen.getByText('Ethereum')).toBeTruthy();
  });

  it('keeps View more visible when backfill reaches its pass cap with unchecked favorites remaining', async () => {
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { stockId: 'DEL1', chainId: '', contractAddress: '' },
        { stockId: 'DEL2', chainId: '', contractAddress: '' },
        { stockId: 'DEL3', chainId: '', contractAddress: '' },
        { stockId: 'DEL4', chainId: '', contractAddress: '' },
        { stockId: 'DEL5', chainId: '', contractAddress: '' },
        { stockId: 'TSLA', chainId: '', contractAddress: '' },
        { stockId: 'MSFT', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch
      .mockResolvedValueOnce([stockQuote('AAPL'), stockQuote('NVDA')])
      .mockResolvedValue([]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe('AAPL, NVDA');
    expect(screen.getByTestId('home-show-view-more-button-btn')).toBeTruthy();
  });

  it('retains cached favorites from later batches when an earlier asset quote fails', async () => {
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { assetId: 'flaky', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
      ],
    });
    fetchListingQuote.mockResolvedValueOnce({
      symbol: 'FLAKY',
      name: 'Flaky',
      logoUrl: '',
      price: '10',
    });
    fetchStockBatch
      .mockResolvedValueOnce([stockQuote('AAPL')])
      .mockResolvedValueOnce([stockQuote('NVDA')]);
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());
    expect(screen.getByTestId('favorite-list').textContent).toBe(
      'FLAKY, AAPL, NVDA',
    );

    // Next refresh: the asset quote fails without a cache entry (simulated by a
    // new failing asset replacing it), stopping further network batches while
    // keeping already-cached NVDA visible from the tail.
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { assetId: 'new-flaky', chainId: '', contractAddress: '' },
        { stockId: 'AAPL', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
      ],
    });
    fetchListingQuote.mockRejectedValueOnce(new Error('timeout'));
    fetchStockBatch.mockResolvedValueOnce([stockQuote('AAPL')]);
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe('AAPL, NVDA');
    expect(fetchStockBatch).toHaveBeenCalledTimes(3);
  });

  it('does not promote an unquoted recommendation into a favorite row when its quote fails', async () => {
    mockShowFavorites = true;
    mockRecommendationResult = [
      {
        ...mockRecord,
        assetId: undefined,
        stockId: 'ICBC',
        symbol: 'ICBC',
        name: 'ICBC',
        price: NaN,
        priceChange24h: NaN,
        marketCap: NaN,
        volume24h: NaN,
      },
    ];
    getWatchList.mockResolvedValue({
      data: [{ stockId: 'ICBC', chainId: '', contractAddress: '' }],
    });
    fetchStockBatch.mockRejectedValueOnce(new Error('offline'));
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());

    expect(screen.queryByTestId('favorite-list')).toBeNull();
  });

  it('uses the current Perps universe instead of restoring a delisted tail Perps row when stocks fail', async () => {
    const perpsToken = (name: string) => ({
      name,
      displayName: name,
      maxLeverage: 20,
      tokenImageUrl: '',
      markPrice: '100',
      prevDayPrice: '99',
      change24hPercent: 1,
      volume24h: '1000',
      openInterest: '500',
      fundingRate: '0.0001',
    });
    mockShowFavorites = true;
    getWatchList.mockResolvedValue({
      data: [
        { stockId: 'ICBC', chainId: '', contractAddress: '' },
        { perpsCoin: 'BTC', chainId: '', contractAddress: '' },
        { perpsCoin: 'ETH', chainId: '', contractAddress: '' },
        { perpsCoin: 'SOL', chainId: '', contractAddress: '' },
      ],
    });
    fetchStockBatch.mockResolvedValueOnce([]);
    fetchPerps.mockResolvedValueOnce({
      tokens: [perpsToken('BTC'), perpsToken('ETH'), perpsToken('SOL')],
      updatedAt: 1,
    });
    render(<PopularTrading tableLayout />);
    await act(async () => mockRefreshFavorites());
    expect(screen.getByTestId('favorite-list').textContent).toBe(
      'BTC, ETH, SOL',
    );

    // Next poll: stock batch fails while the authoritative category='all' Perps
    // response succeeds and omits delisted SOL. SOL must be evicted, not
    // restored from cache.
    fetchStockBatch.mockRejectedValueOnce(new Error('offline'));
    fetchPerps.mockResolvedValueOnce({
      tokens: [perpsToken('BTC'), perpsToken('ETH')],
      updatedAt: 2,
    });
    await act(async () => mockRefreshFavorites());

    expect(screen.getByTestId('favorite-list').textContent).toBe('BTC, ETH');
    expect(screen.queryByTestId('home-show-view-more-button-btn')).toBeNull();
  });
});
