/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  MobileSelectorCategoryTokenList,
  MobileSelectorSearchTokenRow,
  MobileSelectorStockTable,
  MobileSelectorTopCoinsList,
  MobileSelectorWatchlistList,
} from './MobileMarketSelectorBrowseLists';

import type { useMarketStockSelectorList } from './useMarketStockSelectorList';
import type { IMarketToken } from '../../../MarketHomeV2/components/MarketTokenList/MarketTokenData';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

const mockRefreshWatchListV2 = jest.fn(() => Promise.resolve());
const mockRefetch = jest.fn(() => Promise.resolve());
let mockListState: { isError: boolean } = { isError: false };
const mockLoadMore = jest.fn(() => Promise.resolve());
let mockBrowseData: IMarketToken[] = [];
const mockIsMarketStockAlwaysOpen = jest.fn((..._args: unknown[]) => false);
let mockIsLoadMoreError = false;
let mockWatchlistCount = 0;
let mockIsMounted = true;
let mockIsWatchlistLoading = false;
let mockHasLoadedAllSources = false;
let mockHasSettledAllSources = false;
let mockFailedSource: 'spot' | 'perps' = 'spot';
let mockHasUnresolvedSpotFavorites = false;
const mockEventHandlers = new Map<string, () => Promise<void>>();
const mockOn = jest.fn((name: string, handler: () => Promise<void>) => {
  mockEventHandlers.set(name, handler);
});
const mockOff = jest.fn((name: string) => {
  mockEventHandlers.delete(name);
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  FlatList: ({
    data,
    renderItem,
    ListFooterComponent,
    onEndReached,
    keyboardDismissMode,
  }: {
    data: unknown[];
    renderItem: (info: { item: unknown }) => ReactNode;
    ListFooterComponent?: ReactNode;
    onEndReached?: () => void;
    keyboardDismissMode?: string;
  }) => (
    <div data-testid="browse-list" data-keyboard-mode={keyboardDismissMode}>
      {data.map((item, index) => (
        <div key={index}>{renderItem({ item })}</div>
      ))}
      {ListFooterComponent}
      <button type="button" onClick={onEndReached}>
        Reach end
      </button>
    </div>
  ),
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) => (
    <div role="presentation" onClick={onPress}>
      {children}
    </div>
  );
  return {
    Badge: Object.assign(Container, { Text: Container }),
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button data-testid={testID} type="button" onClick={onPress}>
        {children}
      </button>
    ),
    NumberSizeableText: ({
      children,
      formatter,
      formatterOptions,
      numberOfLines,
    }: {
      children?: ReactNode;
      formatter?: string;
      formatterOptions?: { currency?: string; capAtMaxT?: boolean };
      numberOfLines?: number;
    }) => (
      <span
        data-testid="number"
        data-formatter={formatter}
        data-currency={formatterOptions?.currency}
        data-cap-at-max-t={String(formatterOptions?.capAtMaxT)}
        data-number-of-lines={numberOfLines}
      >
        {children}
      </span>
    ),
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    Spinner: () => <div role="progressbar" />,
    Stack: Container,
    XStack: Container,
    YStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [
    {
      data: Array.from({ length: mockWatchlistCount }, () => ({})),
      isMounted: mockIsMounted,
    },
  ],
  useWatchListV2Actions: () => ({
    current: { refreshWatchListV2: mockRefreshWatchListV2 },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/MarketStockStar',
  () => ({ MarketStockStar: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/utils',
  () => ({
    isMarketStockAlwaysOpen: (...args: unknown[]) =>
      mockIsMarketStockAlwaysOpen(...args),
    parseMarketStockNumber: () => undefined,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/MarketStockAlwaysOpenIcon',
  () => ({ MarketStockAlwaysOpenIcon: () => <span aria-label="24/7" /> }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/useMarketHomeTokenListWebSocket',
  () => ({ applyMarketTokenListLiveOverrides: () => [] }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/useMarketTokenList',
  () => ({
    useMarketTokenList: () => ({
      data: mockBrowseData,
      isLoading: false,
      isError: mockListState.isError,
      isLoadMoreError: mockIsLoadMoreError,
      isLoadingMore: false,
      canLoadMore: true,
      loadMore: mockLoadMore,
      refetch: mockRefetch,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/useMarketWatchlistTokenList',
  () => ({
    marketWatchlistDataCacheRef: { current: undefined },
    useMarketWatchlistTokenList: ({ pageSize }: { pageSize: number }) => ({
      data: mockBrowseData.slice(0, pageSize),
      isLoading: mockIsWatchlistLoading,
      hasLoadedAllSources: mockHasLoadedAllSources,
      hasSettledAllSources: mockHasSettledAllSources,
      isError: mockListState.isError,
      isSpotError: mockListState.isError && mockFailedSource === 'spot',
      isPerpsError: mockListState.isError && mockFailedSource === 'perps',
      hasUnresolvedSpotFavorites: mockHasUnresolvedSpotFavorites,
      refetch: mockRefetch,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Market/MarketHomeV2/utils', () => ({
  isTrendingStyleSpotCategory: () => false,
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    RefreshMarketWatchList: 'RefreshMarketWatchList',
    MarketWatchListV2Changed: 'MarketWatchListV2Changed',
  },
  appEventBus: {
    on: (name: string, handler: () => Promise<void>) => mockOn(name, handler),
    off: (name: string) => mockOff(name),
  },
}));
jest.mock('../../../components/CommunityRecognizedBadge', () => ({
  CommunityRecognizedBadge: () => null,
}));
jest.mock('../../../components/MarketListingStar', () => ({
  MarketListingStar: () => null,
}));
jest.mock('../../../components/PerpsBadges', () => ({
  LeverageBadge: ({ leverage }: { leverage: number }) => (
    <span>{`${leverage}x`}</span>
  ),
  PerpDexBadge: ({ dexLabel }: { dexLabel?: string }) =>
    dexLabel ? <span>{dexLabel}</span> : null,
}));
jest.mock('../../utils/marketDetailImagePreload', () => ({
  prewarmMarketTokenImages: jest.fn(),
}));
jest.mock('./selectorStar', () => ({
  SelectorTokenStar: () => null,
}));
jest.mock('./SelectorWatchlistRecommendations', () => ({
  SelectorWatchlistRecommendations: () => (
    <div data-testid="recommendations">Recommend tokens</div>
  ),
}));

jest.mock('./useMarketStockSelectorList', () => ({
  useMarketStockSelectorList: () => ({ items: [] }),
}));

const searchToken: IMarketToken = {
  id: 'evm--1_0xaapl',
  name: 'Apple xStock',
  symbol: 'AAPLx',
  address: '0xaapl',
  decimals: 18,
  price: 100,
  change24h: 0,
  marketCap: 0,
  liquidity: 1000,
  transactions: 0,
  uniqueTraders: 0,
  holders: 0,
  turnover: 500,
  tokenImageUri: '',
  networkLogoUri: '',
  networkId: 'evm--1',
};

describe('MobileSelectorSearchTokenRow price change', () => {
  // The price renders through NumberSizeableText too, so the change is the
  // second number when present.
  it('shows -- when the feed omits the change', () => {
    render(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: undefined }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getAllByTestId('number')).toHaveLength(1);
    expect(screen.getAllByText('--').length).toBeGreaterThan(0);
  });

  it("shows -- when the feed sends '-'", () => {
    render(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: '-' }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getAllByTestId('number')).toHaveLength(1);
  });

  it("keeps a real '0' as a number", () => {
    render(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: '0' }}
        onPress={jest.fn()}
      />,
    );
    const numbers = screen.getAllByTestId('number');
    expect(numbers).toHaveLength(2);
    expect(numbers[1]?.textContent).toBe('0');
  });

  it('keeps shared selector rows compact by default and switches only when requested', () => {
    const onPress = jest.fn();
    const { rerender } = render(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: '0' }}
        onPress={onPress}
      />,
    );
    expect(screen.getAllByTestId('number')).toHaveLength(2);

    rerender(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: '0' }}
        onPress={onPress}
        tableLayout
      />,
    );
    expect(screen.getAllByTestId('number')).toHaveLength(4);
    expect(screen.getByText('1000')).toBeTruthy();
    expect(screen.getByText('500')).toBeTruthy();
    for (const value of screen.getAllByTestId('number').slice(-2)) {
      expect(value.dataset.formatter).toBe('marketCap');
      expect(value.dataset.currency).toBe('$');
      expect(value.dataset.capAtMaxT).toBe('true');
      expect(value.dataset.numberOfLines).toBe('1');
    }

    rerender(
      <MobileSelectorSearchTokenRow
        item={{ ...searchToken, priceChangeRaw: '0' }}
        onPress={onPress}
      />,
    );
    expect(screen.getAllByTestId('number')).toHaveLength(2);
  });
});

it.each([
  [
    'a wide row with liquidity',
    { tableLayout: true, showTradeButton: true },
    1,
  ],
  [
    'a wide row without liquidity',
    { tableLayout: true, showTradeButton: true },
    0,
  ],
  ['a wide row of a list that does not ask for it', { tableLayout: true }, 0],
  ['a narrow row', { showTradeButton: true }, 0],
])('offers trading on %s only as expected', (name, props, count) => {
  const onPress = jest.fn();
  render(
    <MobileSelectorSearchTokenRow
      item={{
        ...searchToken,
        liquidity: name.includes('without') ? 0 : 1000,
      }}
      onPress={onPress}
      {...props}
    />,
  );
  const buttons = screen.queryAllByTestId('market-token-row-trade-btn-AAPLx');
  expect(buttons).toHaveLength(count);
  buttons.forEach((button) => fireEvent.click(button));
  expect(onPress.mock.calls.length > 0).toBe(count > 0);
});

describe('MobileSelectorWatchlistList', () => {
  beforeEach(() => {
    mockRefreshWatchListV2.mockClear();
    mockOn.mockClear();
    mockOff.mockClear();
    mockEventHandlers.clear();
  });

  it('refreshes the watchlist on watchlist events until unmounted', async () => {
    const { unmount } = render(
      <MobileSelectorWatchlistList onItemPress={jest.fn()} />,
    );

    expect([...mockEventHandlers.keys()].toSorted()).toEqual([
      'MarketWatchListV2Changed',
      'RefreshMarketWatchList',
    ]);
    await mockEventHandlers.get('MarketWatchListV2Changed')?.();
    expect(mockRefreshWatchListV2).toHaveBeenCalledTimes(1);

    unmount();
    expect(mockEventHandlers.size).toBe(0);
  });
});

describe('mobile selector list load failures', () => {
  beforeEach(() => {
    mockRefetch.mockClear();
    mockListState = { isError: true };
  });

  afterAll(() => {
    mockListState = { isError: false };
  });

  it('offers a retry when Favorites fail to load', () => {
    render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);

    expect(screen.queryByText('market.favorites_empty')).toBeNull();
    fireEvent.click(
      screen.getByTestId('mobile-market-token-selector-favorites-retry'),
    );
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('offers a retry when a token category fails to load', () => {
    render(
      <MobileSelectorCategoryTokenList
        category="trending"
        timeRange="24h"
        onItemPress={jest.fn()}
      />,
    );

    fireEvent.click(
      screen.getByTestId('mobile-market-token-selector-category-retry'),
    );
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

describe('mobile selector review regressions', () => {
  beforeEach(() => {
    mockListState = { isError: false };
    mockBrowseData = [];
    mockIsLoadMoreError = false;
    mockWatchlistCount = 0;
    mockLoadMore.mockClear();
  });

  it('offers a retry for an empty failed Top Coins list', () => {
    const retry = jest.fn();
    render(
      <MobileSelectorTopCoinsList
        data={[]}
        isLoading={false}
        isError
        onRetry={retry}
        onItemPress={jest.fn()}
      />,
    );
    fireEvent.click(
      screen.getByTestId('mobile-market-token-selector-top-coins-retry'),
    );
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('keeps favorites beyond the first 100 rows available', () => {
    mockWatchlistCount = 101;
    mockBrowseData = Array.from({ length: 101 }, (_, index) => ({
      ...searchToken,
      id: String(index),
      symbol: `TOKEN${index}`,
    }));
    render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);
    expect(screen.getByText('TOKEN100')).toBeTruthy();
  });

  it('keeps token rows visible and retries a failed page on demand', () => {
    mockBrowseData = [searchToken];
    mockIsLoadMoreError = true;
    render(
      <MobileSelectorCategoryTokenList
        category="trending"
        timeRange="24h"
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.getByText('AAPLx')).toBeTruthy();
    fireEvent.click(screen.getByText('Reach end'));
    expect(mockLoadMore).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByTestId(
        'mobile-market-token-selector-category-load-more-retry',
      ),
    );
    expect(mockLoadMore).toHaveBeenCalledTimes(1);
  });

  it('keeps stock rows visible and retries a failed page on demand', () => {
    const result: ReturnType<typeof useMarketStockSelectorList> = {
      items: [
        {
          stockId: 'AAPL',
          symbol: 'AAPL',
          name: 'Apple',
          logoUrl: '',
          assetType: 'stock',
          currency: 'USD',
        },
      ],
      total: 2,
      isLoading: false,
      isError: false,
      isLoadingMore: false,
      isLoadMoreError: true,
      isImagePrewarming: false,
      canLoadMore: true,
      isRevalidatingFirstPage: false,
      loadMore: mockLoadMore,
      refresh: jest.fn(),
    };
    render(
      <MobileSelectorStockTable result={result} onItemPress={jest.fn()} />,
    );
    expect(screen.getByText('AAPL')).toBeTruthy();
    fireEvent.click(screen.getByText('Reach end'));
    expect(mockLoadMore).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByTestId('mobile-market-token-selector-stock-load-more-retry'),
    );
    expect(mockLoadMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    { isLoadingMore: false, isLoadMoreError: false, calls: 1 },
    { isLoadingMore: true, isLoadMoreError: false, calls: 0 },
    { isLoadingMore: false, isLoadMoreError: true, calls: 0 },
  ])(
    'queues cached stock pagination during revalidation: %j',
    ({ isLoadingMore, isLoadMoreError, calls }) => {
      const result: ReturnType<typeof useMarketStockSelectorList> = {
        items: Array.from({ length: 20 }, (_, index) => ({
          stockId: `stock-${index}`,
          symbol: `STOCK${index}`,
          name: `Stock ${index}`,
          logoUrl: '',
          assetType: 'stock',
          currency: 'USD',
        })),
        total: 21,
        isLoading: false,
        isError: false,
        isLoadingMore,
        isLoadMoreError,
        isImagePrewarming: false,
        canLoadMore: false,
        isRevalidatingFirstPage: true,
        loadMore: mockLoadMore,
        refresh: jest.fn(),
      };
      render(
        <MobileSelectorStockTable result={result} onItemPress={jest.fn()} />,
      );

      fireEvent.click(screen.getByText('Reach end'));

      expect(mockLoadMore).toHaveBeenCalledTimes(calls);
    },
  );
});

describe('mobile selector partial favorites', () => {
  beforeEach(() => {
    mockBrowseData = [searchToken];
    mockWatchlistCount = 2;
    mockListState = { isError: false };
    mockIsMounted = true;
    mockIsWatchlistLoading = true;
    mockRefetch.mockClear();
  });

  afterEach(() => {
    mockBrowseData = [];
    mockWatchlistCount = 0;
    mockListState = { isError: false };
    mockIsWatchlistLoading = false;
  });

  it('keeps cached favorites visible while missing favorites load', () => {
    const onItemPress = jest.fn();
    const { rerender } = render(
      <MobileSelectorWatchlistList onItemPress={onItemPress} />,
    );
    expect(screen.getByText('AAPLx')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeTruthy();
    fireEvent.click(screen.getByText('AAPLx'));
    expect(onItemPress).toHaveBeenCalledWith(searchToken);

    mockBrowseData = [
      searchToken,
      { ...searchToken, id: 'stock:MSFT', symbol: 'MSFT', stockId: 'MSFT' },
    ];
    mockIsWatchlistLoading = false;
    rerender(<MobileSelectorWatchlistList onItemPress={onItemPress} />);
    expect(screen.getByText('AAPLx')).toBeTruthy();
    expect(screen.getByText('MSFT')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps cached favorites visible and retries a failed partial refresh', () => {
    mockIsWatchlistLoading = false;
    mockListState = { isError: true };
    render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);
    expect(screen.getByText('AAPLx')).toBeTruthy();
    fireEvent.click(
      screen.getByTestId('mobile-market-token-selector-favorites-retry'),
    );
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('does not show a loader when all favorites are cached during refresh', () => {
    mockWatchlistCount = 1;
    render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);
    expect(screen.getByText('AAPLx')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('does not show an empty category while missing favorites load', () => {
    render(
      <MobileSelectorWatchlistList
        watchlistFilter="stocks"
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.queryByText('global.no_results')).toBeNull();
    expect(screen.queryByTestId('recommendations')).toBeNull();
  });
});

describe('mobile selector unavailable favorites', () => {
  afterEach(() => {
    mockHasLoadedAllSources = false;
    mockHasSettledAllSources = false;
    mockFailedSource = 'spot';
    mockHasUnresolvedSpotFavorites = false;
    mockIsWatchlistLoading = false;
    mockBrowseData = [];
    mockWatchlistCount = 0;
    mockListState = { isError: false };
  });

  it.each([false, true])(
    'offers retry after a successful fetch followed by failure, cached rows=%s',
    (hasCachedRows) => {
      mockBrowseData = hasCachedRows ? [searchToken] : [];
      mockWatchlistCount = 2;
      mockIsMounted = true;
      mockListState = { isError: false };
      mockHasLoadedAllSources = true;
      mockHasSettledAllSources = true;
      mockIsWatchlistLoading = false;
      mockRefetch.mockClear();
      const renderList = () => (
        <MobileSelectorWatchlistList onItemPress={jest.fn()} />
      );
      const { rerender } = render(renderList());
      expect(
        screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
      ).toBeNull();

      mockListState = { isError: true };
      rerender(renderList());
      expect(screen.queryByTestId('recommendations')).toBeNull();
      if (hasCachedRows) {
        expect(screen.getByText('AAPLx')).toBeTruthy();
      }
      fireEvent.click(
        screen.getByTestId('mobile-market-token-selector-favorites-retry'),
      );
      expect(mockRefetch).toHaveBeenCalledTimes(1);

      mockListState = { isError: false };
      rerender(renderList());
      expect(
        screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
      ).toBeNull();
      expect(screen.queryByRole('progressbar')).toBeNull();
    },
  );

  it.each(['all', 'stocks', 'perps'] as const)(
    'keeps the settled %s view stable while unavailable favorites refresh',
    (filter) => {
      mockBrowseData = filter === 'perps' ? [] : [searchToken];
      mockWatchlistCount = 2;
      mockIsMounted = true;
      mockListState = { isError: false };
      mockHasLoadedAllSources = true;
      mockHasSettledAllSources = true;
      mockIsWatchlistLoading = false;
      const renderList = () => (
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={jest.fn()}
        />
      );
      const { rerender } = render(renderList());
      const settledView =
        filter === 'all'
          ? screen.getByText('AAPLx')
          : screen.getByText('global.no_results');

      mockIsWatchlistLoading = true;
      rerender(renderList());
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(settledView.isConnected).toBe(true);

      // A newly added favorite starts a new unresolved request generation.
      mockHasLoadedAllSources = false;
      mockHasSettledAllSources = false;
      rerender(renderList());
      expect(screen.getByRole('progressbar')).toBeTruthy();
    },
  );

  it.each([
    ['perps', 'stocks'],
    ['perps', 'spot'],
    ['spot', 'perps'],
    ['spot', 'stocks'],
  ] as const)(
    'does not show a %s error in the unrelated %s category',
    (source, filter) => {
      mockFailedSource = source;
      mockListState = { isError: true };
      mockHasSettledAllSources = true;
      mockHasLoadedAllSources = source === 'perps';
      mockWatchlistCount = 2;
      mockBrowseData = [
        { ...searchToken, perpsCoin: source === 'perps' ? 'BTC' : undefined },
      ];
      render(
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={jest.fn()}
        />,
      );
      expect(screen.getByText('global.no_results')).toBeTruthy();
      expect(
        screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
      ).toBeNull();
    },
  );

  it.each(['spot', 'perps'] as const)(
    'keeps %s errors and retry visible while failed requests poll',
    (source) => {
      mockFailedSource = source;
      mockListState = { isError: true };
      mockHasSettledAllSources = true;
      mockWatchlistCount = 2;
      mockBrowseData = [{ ...searchToken, id: 'stock:AAPL', stockId: 'AAPL' }];
      const renderList = () => (
        <MobileSelectorWatchlistList
          watchlistFilter={source}
          onItemPress={jest.fn()}
        />
      );
      const { rerender } = render(renderList());
      const retry = screen.getByTestId(
        'mobile-market-token-selector-favorites-retry',
      );

      mockIsWatchlistLoading = true;
      rerender(renderList());
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(retry.isConnected).toBe(true);
      mockRefetch.mockClear();
      fireEvent.click(retry);
      expect(mockRefetch).toHaveBeenCalledTimes(1);

      mockIsWatchlistLoading = false;
      rerender(renderList());
      expect(retry.isConnected).toBe(true);
    },
  );

  it.each([false, true])(
    'retries unresolved tokenized stocks without spot cache, listing rows=%s',
    (hasListingRows) => {
      mockFailedSource = 'spot';
      mockListState = { isError: true };
      mockHasSettledAllSources = true;
      mockHasUnresolvedSpotFavorites = true;
      mockWatchlistCount = hasListingRows ? 2 : 1;
      const listing = {
        ...searchToken,
        id: 'stock:AAPL',
        symbol: 'AAPL',
        stockId: 'AAPL',
      };
      mockBrowseData = hasListingRows ? [listing] : [];
      const renderList = () => (
        <MobileSelectorWatchlistList
          watchlistFilter="stocks"
          onItemPress={jest.fn()}
        />
      );
      const { rerender } = render(renderList());
      expect(screen.queryByText('global.no_results')).toBeNull();
      if (hasListingRows) expect(screen.getByText('AAPL')).toBeTruthy();
      const retry = screen.getByTestId(
        'mobile-market-token-selector-favorites-retry',
      );
      mockRefetch.mockClear();
      fireEvent.click(retry);
      expect(mockRefetch).toHaveBeenCalledTimes(1);

      mockIsWatchlistLoading = true;
      rerender(renderList());
      expect(retry.isConnected).toBe(true);
      expect(screen.queryByRole('progressbar')).toBeNull();

      mockIsWatchlistLoading = false;
      mockListState = { isError: false };
      mockHasUnresolvedSpotFavorites = false;
      const tokenizedStock = {
        ...searchToken,
        stock: { subtitle: 'Apple', source: 'xstock', sourceLogoUri: '' },
      };
      mockBrowseData = hasListingRows
        ? [listing, tokenizedStock]
        : [tokenizedStock];
      rerender(renderList());
      expect(screen.getByText('AAPLx')).toBeTruthy();
      expect(
        screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
      ).toBeNull();
    },
  );

  it.each([
    {
      source: 'perps',
      filter: 'stocks',
      token: { ...searchToken, stockId: 'AAPL' },
      hasRetry: false,
    },
    {
      source: 'perps',
      filter: 'spot',
      token: searchToken,
      hasRetry: false,
    },
    {
      source: 'spot',
      filter: 'perps',
      token: { ...searchToken, perpsCoin: 'BTC' },
      hasRetry: false,
    },
    {
      source: 'spot',
      filter: 'stocks',
      token: {
        ...searchToken,
        stock: { subtitle: 'Apple', source: 'xstock', sourceLogoUri: '' },
      },
      hasRetry: true,
    },
  ] as const)(
    'scopes the $filter footer to $source failures, retry=$hasRetry',
    ({ source, filter, token, hasRetry }) => {
      mockFailedSource = source;
      mockListState = { isError: true };
      mockHasSettledAllSources = true;
      mockWatchlistCount = 2;
      mockBrowseData = [token];
      const renderList = () => (
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={jest.fn()}
        />
      );
      const { rerender } = render(renderList());
      expect(screen.getByText(token.symbol)).toBeTruthy();
      expect(
        Boolean(
          screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
        ),
      ).toBe(hasRetry);

      mockIsWatchlistLoading = true;
      rerender(renderList());
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(
        Boolean(
          screen.queryByTestId('mobile-market-token-selector-favorites-retry'),
        ),
      ).toBe(hasRetry);
    },
  );

  it('keeps a settled empty category stable during failed web polling', () => {
    // Web requests throw without setting the native source error flags.
    mockHasSettledAllSources = true;
    mockWatchlistCount = 2;
    mockBrowseData = [{ ...searchToken, id: 'stock:AAPL', stockId: 'AAPL' }];
    const renderList = () => (
      <MobileSelectorWatchlistList
        watchlistFilter="spot"
        onItemPress={jest.fn()}
      />
    );
    const { rerender } = render(renderList());
    const emptyView = screen.getByText('global.no_results');
    mockIsWatchlistLoading = true;
    rerender(renderList());
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(emptyView.isConnected).toBe(true);
  });
});

describe('mobile selector recommendations', () => {
  beforeEach(() => {
    mockBrowseData = [];
    mockWatchlistCount = 0;
    mockListState = { isError: false };
    mockIsMounted = true;
    mockIsWatchlistLoading = false;
  });
  afterEach(() => {
    mockIsMounted = true;
    mockIsWatchlistLoading = false;
  });

  it('shows recommendations for an empty Favorites tab and replaces them with added rows', () => {
    const onItemPress = jest.fn();
    const { rerender } = render(
      <MobileSelectorWatchlistList onItemPress={onItemPress} />,
    );
    expect(screen.getByTestId('recommendations')).toBeTruthy();
    mockWatchlistCount = 1;
    mockBrowseData = [searchToken];
    rerender(<MobileSelectorWatchlistList onItemPress={onItemPress} />);
    expect(screen.queryByTestId('recommendations')).toBeNull();
    expect(screen.getByText('AAPLx')).toBeTruthy();
    expect(onItemPress).not.toHaveBeenCalled();
  });

  it('lists perps favorites instead of recommendations', () => {
    mockWatchlistCount = 1;
    mockBrowseData = [
      {
        ...searchToken,
        symbol: 'BTC',
        perpsCoin: 'xyz:BTC',
        perpsSubtitle: 'Bitcoin',
        maxLeverage: 40,
        priceChangeRaw: undefined,
        change24h: -1.9,
      },
    ];
    render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);
    expect(screen.queryByTestId('recommendations')).toBeNull();
    expect(screen.getByText('BTC')).toBeTruthy();
    expect(screen.getByText('40x')).toBeTruthy();
    expect(screen.getByText('xyz')).toBeTruthy();
    expect(screen.getByText('Bitcoin')).toBeTruthy();
    // A perp's change has no `priceChangeRaw` and still renders as a number.
    expect(screen.getByText('-1.9')).toBeTruthy();
  });

  it('shows no results, not recommendations, on an empty Perps view', () => {
    mockWatchlistCount = 0;
    mockBrowseData = [];
    render(
      <MobileSelectorWatchlistList
        watchlistFilter="perps"
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('recommendations')).toBeNull();
  });

  it.each(['initializing', 'loading', 'error'])(
    'does not show recommendations while %s',
    (state) => {
      mockIsMounted = state !== 'initializing';
      mockIsWatchlistLoading = state === 'loading';
      mockListState = { isError: state === 'error' };
      render(<MobileSelectorWatchlistList onItemPress={jest.fn()} />);
      expect(screen.queryByTestId('recommendations')).toBeNull();
    },
  );
});

describe('mobile Favorites categories', () => {
  beforeEach(() => {
    mockListState = { isError: false };
    mockIsMounted = true;
    mockIsWatchlistLoading = false;
    mockBrowseData = [
      {
        ...searchToken,
        id: 'btc',
        symbol: 'BTC',
        assetId: 'bitcoin',
        address: '',
        networkId: '',
      },
      { ...searchToken, id: 'aapl', symbol: 'AAPL', stockId: 'AAPL' },
      {
        ...searchToken,
        id: 'nvda',
        symbol: 'NVDAx',
        stock: { subtitle: 'NVIDIA', source: 'xstock', sourceLogoUri: '' },
      },
      { ...searchToken, id: 'eth', symbol: 'ETH', isNative: true, address: '' },
      { ...searchToken, id: 'perp', symbol: 'PERP', perpsCoin: 'BTC' },
    ];
    mockWatchlistCount = mockBrowseData.length;
  });

  it.each([
    ['all', ['BTC', 'AAPL', 'NVDAx', 'ETH', 'PERP']],
    ['spot', ['BTC', 'ETH']],
    ['stocks', ['AAPL', 'NVDAx']],
    ['perps', ['PERP']],
  ] as const)(
    'shows only %s favorites and keeps row navigation intact',
    (filter, expected) => {
      const onItemPress = jest.fn();
      render(
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={onItemPress}
        />,
      );
      for (const item of mockBrowseData) {
        expect(Boolean(screen.queryByText(item.symbol))).toBe(
          expected.some((symbol) => symbol === item.symbol),
        );
      }
      fireEvent.click(screen.getByText(expected[0]));
      expect(onItemPress).toHaveBeenCalledWith(
        mockBrowseData.find((item) => item.symbol === expected[0]),
      );
    },
  );

  it.each([
    [true, 1],
    [false, 0],
  ] as const)(
    'marks a favorited stock listing as 24/7 when the rule says %s',
    (alwaysOpen, iconCount) => {
      mockIsMarketStockAlwaysOpen.mockReturnValue(alwaysOpen);
      const stockVariants = [{ tokenId: 'bstock', issuer: 'bstock' }];
      mockBrowseData = [
        {
          ...searchToken,
          id: 'stock:AAPL',
          symbol: 'AAPL',
          stockId: 'AAPL',
          networkId: '',
          address: '',
          stockVariants,
        },
      ];
      mockWatchlistCount = mockBrowseData.length;
      render(
        <MobileSelectorWatchlistList
          watchlistFilter="stocks"
          onItemPress={jest.fn()}
        />,
      );
      expect(screen.queryAllByLabelText('24/7')).toHaveLength(iconCount);
      expect(mockIsMarketStockAlwaysOpen).toHaveBeenCalledWith({
        variants: stockVariants,
      });
      mockIsMarketStockAlwaysOpen.mockReturnValue(false);
    },
  );

  it('shows an empty result rather than recommendations for an empty category', () => {
    mockBrowseData = [mockBrowseData[0]];
    render(
      <MobileSelectorWatchlistList
        watchlistFilter="stocks"
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('recommendations')).toBeNull();
    expect(screen.getByText('global.no_results')).toBeTruthy();
  });

  it.each([
    ['stocks', 0],
    ['spot', 1],
  ] as const)(
    'keeps an empty %s category visible while other favorites refresh',
    (filter, itemIndex) => {
      mockBrowseData = [mockBrowseData[itemIndex]];
      mockWatchlistCount = mockBrowseData.length;
      const onItemPress = jest.fn();
      const content = (
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={onItemPress}
        />
      );
      const { rerender } = render(content);
      expect(screen.getByText('global.no_results')).toBeTruthy();

      mockIsWatchlistLoading = true;
      rerender(
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={onItemPress}
        />,
      );
      expect(screen.getByText('global.no_results')).toBeTruthy();
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(screen.queryByTestId('recommendations')).toBeNull();

      mockIsWatchlistLoading = false;
      rerender(content);
      expect(screen.getByText('global.no_results')).toBeTruthy();
    },
  );

  it('shows loading before any favorites have been loaded', () => {
    mockBrowseData = [];
    mockIsWatchlistLoading = true;
    render(
      <MobileSelectorWatchlistList
        watchlistFilter="stocks"
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.queryByText('global.no_results')).toBeNull();
    expect(screen.queryByTestId('recommendations')).toBeNull();
  });

  it.each(['spot', 'stocks'] as const)(
    'uses the correct %s empty state when no favorites exist',
    (filter) => {
      mockBrowseData = [];
      mockWatchlistCount = 0;
      render(
        <MobileSelectorWatchlistList
          watchlistFilter={filter}
          onItemPress={jest.fn()}
        />,
      );
      expect(Boolean(screen.queryByTestId('recommendations'))).toBe(
        filter === 'spot',
      );
    },
  );
});

describe('selector browse keyboard behavior', () => {
  afterEach(() => {
    platformEnv.isNative = false;
  });
  it.each([false, true])(
    'limits scroll dismissal to native=%s across all browse lists',
    (isNative) => {
      platformEnv.isNative = isNative;
      mockBrowseData = [searchToken];
      mockWatchlistCount = 1;
      mockIsMounted = true;
      mockIsWatchlistLoading = false;
      mockListState = { isError: false };
      const onItemPress = jest.fn();
      const { rerender } = render(
        <MobileSelectorWatchlistList onItemPress={onItemPress} />,
      );
      const expectPolicy = () =>
        expect(
          screen.getByTestId('browse-list').getAttribute('data-keyboard-mode'),
        ).toBe(isNative ? 'on-drag' : 'none');
      expectPolicy();
      rerender(
        <MobileSelectorTopCoinsList
          data={[]}
          isLoading={false}
          isError={false}
          onRetry={jest.fn()}
          onItemPress={onItemPress}
        />,
      );
      expectPolicy();
      rerender(
        <MobileSelectorStockTable
          result={{
            items: [],
            total: 0,
            isLoading: false,
            isError: false,
            isLoadingMore: false,
            isLoadMoreError: false,
            isImagePrewarming: false,
            canLoadMore: false,
            isRevalidatingFirstPage: false,
            loadMore: mockLoadMore,
            refresh: jest.fn(),
          }}
          onItemPress={jest.fn()}
        />,
      );
      expectPolicy();
    },
  );
});
