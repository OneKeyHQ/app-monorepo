/** @jest-environment jsdom */

import { cloneElement, isValidElement } from 'react';
import type { CSSProperties, PropsWithChildren, ReactElement } from 'react';

import { act, render } from '@testing-library/react';

import { NativePerpsMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList';
import { MarketListWidthContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/MarketListWidthContext';
import { useSimpleMarketFavorites } from '@onekeyhq/kit/src/views/Perp/components/Simple/useSimpleMarketFavorites';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  MobileMarketNativePerpsList,
  MobileMarketNativeStockList,
  MobileMarketNativeTokenList,
  MobileMarketNativeTopCoinsList,
  MobileMarketNativeWatchlist,
  resolveMarketColumnMode,
} from './MobileMarketNativeLists';

import type { IMarketToken } from '../MarketTokenList/MarketTokenData';
import type {
  MarketRow,
  NativeListRef,
  NativeListSnapshot,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent } from 'react-native';

it('uses the measured list width and leading action budget for Market columns', () => {
  expect(resolveMarketColumnMode(767, false)).toBe('compact');
  expect(resolveMarketColumnMode(768, false)).toBe('two');
  expect(resolveMarketColumnMode(1023, false)).toBe('two');
  expect(resolveMarketColumnMode(1024, false)).toBe('three');
  expect(resolveMarketColumnMode(768, true)).toBe('two');
});

const mockPortalRender = jest.fn(
  (_name: unknown, _element: unknown): undefined => undefined,
);
const mockSetAnchorState = jest.fn();
const mockApplyPatches = jest.fn();
const mockActions = {
  current: {
    refreshWatchListV2: jest.fn().mockResolvedValue(undefined),
    moveToTopV2: jest.fn(),
    removeFromWatchListV2: jest.fn().mockResolvedValue(undefined),
    addPerpsIntoWatchListV2: jest.fn().mockResolvedValue(undefined),
    removePerpsFromWatchListV2: jest.fn().mockResolvedValue(undefined),
  },
};
const mockListingActions = {
  addIntoWatchListV2: jest.fn().mockResolvedValue(true),
  removeFromWatchListV2: jest.fn().mockResolvedValue(true),
};
const mockStockDetail = jest.fn();
const mockToDetailPageOptions = jest.fn();
const mockToStockDetailPageOptions = jest.fn();
const mockStockRefresh = jest.fn();
const mockStockLoadMore = jest.fn();
let mockStockIsRefreshing = false;
let mockStockIsRevalidatingFirstPage = false;
let mockStockIsRefreshError = false;
let mockStockIsLoadMoreError = false;
const mockTopCoinDetail = jest.fn();
let mockStockItems = [
  {
    stockId: 'AAPL',
    symbol: 'AAPL',
    name: 'Apple',
    logoUrl: 'https://example.com/aapl.png',
    assetType: 'stock',
    currency: 'USD',
    price: '200',
    priceChange24hPercent: '1',
  },
];
const mockTopCoins = [
  {
    assetId: 'bitcoin',
    symbol: 'btc',
    logoUrl: 'https://example.com/btc.png',
    price: '100',
    priceChange24hPercent: '1',
    priceChange7dPercent: '2',
    marketCap: '1000',
    volume24h: '100',
    sparkline24h: [],
  },
];
const mockWatchlistData: IMarketToken[] = [
  {
    id: 'tiny',
    name: 'Tiny Token',
    symbol: 'TINY',
    address: '0x1234',
    decimals: 18,
    price: 1,
    change24h: 2,
    marketCap: 100,
    liquidity: 10,
    transactions: 3,
    uniqueTraders: 2,
    holders: 2,
    turnover: 50,
    tokenImageUri: '',
    networkLogoUri: '',
    networkId: 'evm--1',
  },
];
let mockRowAction: ((event: RowActionEvent) => void) | undefined;
let mockEndReached: (() => void) | undefined;
let mockNativeRefresh: (() => void) | undefined;
let mockNativeSnapshot: NativeListSnapshot | undefined;
let mockNativeLayout: ((event: LayoutChangeEvent) => void) | undefined;
let mockNativeHeader: unknown;
let mockNativeListMounts = 0;

function collectHeaderText(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(collectHeaderText);
  if (isValidElement<{ children?: unknown }>(node)) {
    return collectHeaderText(node.props.children);
  }
  return [];
}

let mockTravelMode = false;
const mockRefetch = jest.fn();
const mockRefresh = jest.fn();
const mockLoadMore = jest.fn();
let mockCanLoadMore = false;
let mockIsLoadMoreError = false;
let mockIsNativeAndroid = false;
let mockEmptyWatchlist = false;
let mockStoredWatchlistEmpty = false;
let mockWatchlistMounted = true;
let mockWatchlistLoading = false;
const mockData: IMarketToken[] = [];
const mockPerpsTokens = [
  {
    name: 'xyz:SKHX',
    displayName: 'SKHX',
    dexLabel: 'xyz',
    maxLeverage: 10,
    tokenImageUrl: 'https://example.com/skhx.png',
    markPrice: '924',
    prevDayPrice: '900',
    change24hPercent: 2,
    volume24h: '1000',
    openInterest: '1',
    fundingRate: '0',
  },
];
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockTheme = Object.fromEntries(
  [
    'bgApp',
    'bgActive',
    'bgSubdued',
    'bgStrong',
    'text',
    'textSubdued',
    'textDisabled',
    'icon',
    'iconSubdued',
    'borderSubdued',
    'iconActive',
    'textSuccess',
    'iconSuccess',
    'textCritical',
    'bgCritical',
    'bgInverse',
    'textInverse',
    'textInfo',
    'textCaution',
    'bgAccent',
    'bgCriticalStrong',
    'neutral9',
    'neutral6',
    'neutral2',
    'bgInfo',
  ].map((key) => [key, { val: '#000000' }]),
);

jest.mock('@onekeyfe/react-native-native-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NativeList: React.forwardRef<
      Pick<NativeListRef, 'applyPatches' | 'setActionAnchorState'>,
      {
        snapshot: NativeListSnapshot;
        onRefresh?: () => void;
        onRowAction?: (event: RowActionEvent) => void;
        onEndReached?: () => void;
        onLayout?: (event: LayoutChangeEvent) => void;
        listHeader?: unknown;
      }
    >(
      (
        {
          snapshot,
          onRefresh,
          onRowAction,
          onEndReached,
          onLayout,
          listHeader,
        },
        ref,
      ) => {
        mockRowAction = onRowAction;
        mockEndReached = onEndReached;
        mockNativeRefresh = onRefresh;
        mockNativeSnapshot = snapshot;
        mockNativeLayout = onLayout;
        mockNativeHeader = listHeader;
        React.useEffect(() => {
          mockNativeListMounts += 1;
        }, []);
        React.useImperativeHandle(ref, () => ({
          applyPatches: mockApplyPatches,
          setActionAnchorState: mockSetAnchorState,
        }));
        return null;
      },
    ),
  };
});
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({
      profile: { kind: mockTravelMode ? 'travel-mode' : 'standard' },
    }),
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  get isNativeAndroid() {
    return mockIsNativeAndroid;
  },
  get isNativeIOS() {
    return !mockIsNativeAndroid;
  },
}));
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'dark',
}));
jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 402, height: 874 }) },
  PixelRatio: { get: () => 3 },
  StyleSheet: { create: (styles: Record<string, unknown>) => styles },
}));
jest.mock('react-native-pager-view', () => ({
  NativeScroller: ({
    children,
    testID,
    contentContainerStyle,
  }: PropsWithChildren<{
    testID?: string;
    contentContainerStyle?: CSSProperties;
  }>) => (
    <div
      data-testid={testID}
      data-native-scroller
      style={contentContainerStyle}
    >
      {children}
    </div>
  ),
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useTheme: () => mockTheme,
  Haptics: { impact: jest.fn() },
  ImpactFeedbackStyle: { Medium: 1 },
  Toast: { success: jest.fn() },
  mountImperativeOverlay: ({ node }: { node: unknown }) =>
    mockPortalRender('global', node),
}));
jest.mock('../MarketTokenList/hooks/useMarketTokenList', () => ({
  useMarketTokenList: () => ({
    data: mockData,
    isLoading: false,
    isLoadingMore: false,
    isLoadMoreError: mockIsLoadMoreError,
    canLoadMore: mockCanLoadMore,
    loadMore: mockLoadMore,
    refresh: mockRefresh,
    refetch: mockRefetch,
  }),
}));
jest.mock('../MarketTokenList/hooks/useToMarketDetailPage', () => ({
  useToDetailPage: (options: unknown) => {
    mockToDetailPageOptions(options);
    return jest.fn();
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsFavoritesOrderPersistAtom: { set: jest.fn() },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceMarketV2: {
    reconcilePerpsFavorites: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [
    {
      isMounted: mockWatchlistMounted,
      data: (mockStoredWatchlistEmpty ? [] : mockWatchlistData).map((item) => ({
        chainId: item.networkId,
        contractAddress: item.address,
        assetId: item.assetId,
        stockId: item.stockId,
        isNative: item.isNative,
        perpsCoin: item.perpsCoin,
      })),
    },
  ],
  useRefreshWatchListV2OnEvents: jest.fn(),
  useWatchListV2Actions: () => mockActions,
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/watchListHooksV2', () => ({
  useWatchListV2Action: () => mockListingActions,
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
jest.mock('@onekeyhq/shared/src/logger/scopes/dex', () => ({
  EEnterWay: { MarketList: 'MarketList' },
  EMarketEntryCategory: { Stocks: 'stocks', Watchlist: 'watchlist' },
  EWatchlistFrom: { Homepage: 'Homepage' },
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useMarketBasicConfig: () => ({ recommendedTokens: [] }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken',
  () => ({}),
);
jest.mock('../../../hooks/usePerpsNavigation', () => ({
  usePerpsNavigation: () => ({ navigateToPerps: jest.fn() }),
}));
jest.mock('../MarketPerpsList/hooks/useMarketPerpsTokenList', () => ({
  useMarketPerpsTokenList: () => ({
    tokens: mockPerpsTokens,
    isLoading: false,
    isError: false,
    refresh: mockRefresh,
  }),
}));
jest.mock('../MarketRecommendList', () => ({
  MarketRecommendList: () => <div>Recommended tokens</div>,
}));
jest.mock('../MarketStockList/hooks/useMarketStockList', () => ({
  useMarketStockList: () => ({
    items: mockStockItems,
    isLoading: false,
    isLoadingMore: false,
    isLoadMoreError: mockStockIsLoadMoreError,
    isRefreshing: mockStockIsRefreshing,
    isRevalidatingFirstPage: mockStockIsRevalidatingFirstPage,
    isRefreshError: mockStockIsRefreshError,
    isError: false,
    canLoadMore: !mockStockIsRevalidatingFirstPage,
    loadMore: mockStockLoadMore,
    refresh: mockStockRefresh,
  }),
}));
jest.mock('../MarketStockList/hooks/useToMarketStockDetailPage', () => ({
  useToMarketStockDetailPage: (options: unknown) => {
    mockToStockDetailPageOptions(options);
    return mockStockDetail;
  },
}));
jest.mock('../MarketTokenList/components/InlineActionBar', () => ({
  InlineActionBar: () => null,
}));
jest.mock('../MarketTokenList/hooks/useMarketWatchlistTokenList', () => ({
  useMarketWatchlistTokenList: () => ({
    data: mockEmptyWatchlist ? [] : mockWatchlistData,
    isLoading: mockWatchlistLoading,
    // Mirrors the hook: no stored favorites, or settled with no rows.
    showsEmptyState:
      mockStoredWatchlistEmpty || (!mockWatchlistLoading && mockEmptyWatchlist),
    refetch: mockRefetch,
  }),
}));
jest.mock('../MarketTokenList/hooks/useWatchlistFilteredGroups', () => ({
  useWatchlistFilteredGroups: (data: IMarketToken[]) => ({
    all: data,
    spot: data,
    stocks: [],
    perps: [],
  }),
}));
jest.mock('../MarketTopCoinsList/hooks/useMarketTopCoins', () => ({
  useMarketTopCoins: () => ({
    data: mockTopCoins,
    handleItemPress: mockTopCoinDetail,
    isLoading: false,
    isError: false,
    refresh: jest.fn(),
  }),
}));

describe.each([false, true])(
  'native stock refresh (Android=%s)',
  (isAndroid) => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockIsNativeAndroid = isAndroid;
      mockStockIsRefreshing = false;
      mockStockIsRefreshError = false;
      mockStockIsLoadMoreError = false;
    });

    afterEach(() => {
      mockStockIsRefreshing = false;
      mockStockIsRefreshError = false;
      mockStockIsLoadMoreError = false;
      mockIsNativeAndroid = false;
    });

    it('shows refresh failure in the native snapshot and retries refresh', async () => {
      mockStockIsRefreshError = true;
      render(
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(mockNativeSnapshot?.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'AAPL' }),
          expect.objectContaining({
            key: 'market-load-more-retry',
            actionKey: 'load-more-retry',
          }),
        ]),
      );
      expect(mockNativeSnapshot?.capabilities?.pullToRefresh).toBe(false);
      await act(async () => mockEndReached?.());
      expect(mockStockLoadMore).not.toHaveBeenCalled();
      await act(async () =>
        mockRowAction?.({
          actionKey: 'load-more-retry',
          rowKey: 'market-load-more-retry',
        }),
      );
      expect(mockStockRefresh).toHaveBeenCalledTimes(1);
      expect(mockStockLoadMore).not.toHaveBeenCalled();
    });

    it('keeps stock rows with a loading footer during refresh retry', () => {
      mockStockIsRefreshError = true;
      mockStockIsRefreshing = true;
      render(
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(mockNativeSnapshot?.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'AAPL' }),
          expect.objectContaining({
            key: 'market-loading-more',
            variant: 'loading',
          }),
        ]),
      );
      expect(
        mockNativeSnapshot?.rows.some((row) => row.key === 'market-end'),
      ).toBe(false);
    });

    it('hides the end indicator while cached stock rows await revalidation', () => {
      mockStockIsRevalidatingFirstPage = true;
      try {
        render(
          <MobileMarketNativeStockList
            selectedCategoryId="all"
            listContainerProps={{ paddingBottom: 20 }}
          />,
        );
        expect(
          mockNativeSnapshot?.rows.some((row) => row.key === 'market-end'),
        ).toBe(false);
        expect(
          mockNativeSnapshot?.rows.some(
            (row) => row.key === 'market-loading-more',
          ),
        ).toBe(false);
      } finally {
        mockStockIsRevalidatingFirstPage = false;
      }
    });

    it('keeps the native snapshot stable across silent refresh transitions', () => {
      const list = () => (
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={{ paddingBottom: 20 }}
        />
      );
      const { rerender } = render(list());
      const before = mockNativeSnapshot;
      mockStockIsRefreshing = true;
      rerender(list());
      expect(mockNativeSnapshot).toBe(before);
      mockStockIsRefreshing = false;
      rerender(list());
      expect(mockNativeSnapshot).toBe(before);
      const previousItems = mockStockItems;
      try {
        mockStockItems = previousItems.map((item) => ({
          ...item,
          price: '201',
        }));
        rerender(list());
        expect(mockNativeSnapshot).toBe(before);
        expect(mockApplyPatches).toHaveBeenCalled();
      } finally {
        mockStockItems = previousItems;
      }
    });

    it('still retries pagination when only loading the next page failed', async () => {
      mockStockIsLoadMoreError = true;
      render(
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      await act(async () =>
        mockRowAction?.({
          actionKey: 'load-more-retry',
          rowKey: 'market-load-more-retry',
        }),
      );
      expect(mockStockLoadMore).toHaveBeenCalledTimes(1);
      expect(mockStockRefresh).not.toHaveBeenCalled();
    });
  },
);

describe.each([false, true])(
  'Market pager list pull-to-refresh (Android=%s)',
  (isAndroid) => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockIsNativeAndroid = isAndroid;
      mockNativeRefresh = undefined;
      mockNativeSnapshot = undefined;
    });

    afterEach(() => {
      mockIsNativeAndroid = false;
    });

    it.each([
      [
        'token',
        () => (
          <MobileMarketNativeTokenList
            networkId="evm--1"
            listContainerProps={{ paddingBottom: 20 }}
          />
        ),
      ],
      [
        'stock',
        () => (
          <MobileMarketNativeStockList
            selectedCategoryId="all"
            listContainerProps={{ paddingBottom: 20 }}
          />
        ),
      ],
      [
        'top coins',
        () => (
          <MobileMarketNativeTopCoinsList
            dataCacheRef={{ current: undefined }}
            selectedCategoryId="all"
            listContainerProps={{ paddingBottom: 20 }}
          />
        ),
      ],
      [
        'watchlist',
        () => (
          <MobileMarketNativeWatchlist
            listContainerProps={{ paddingBottom: 20 }}
          />
        ),
      ],
    ])('disables pull-to-refresh on the %s list', (_name, renderList) => {
      render(renderList());

      expect(mockNativeSnapshot?.capabilities).toMatchObject({
        pullToRefresh: false,
        refreshing: false,
      });
      expect(mockNativeRefresh).toBeUndefined();
    });
  },
);

describe('Market pager list entry category', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsNativeAndroid = false;
    mockNativeRefresh = undefined;
    mockNativeSnapshot = undefined;
  });

  it('reports stock list detail entries under the stocks category', () => {
    render(
      <MobileMarketNativeStockList
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
    expect(mockToStockDetailPageOptions).toHaveBeenCalledWith({
      from: 'MarketList',
      entryCategory: 'stocks',
    });
  });

  it('reports watchlist detail entries under the watchlist category', () => {
    render(
      <MobileMarketNativeWatchlist
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
    expect(mockToDetailPageOptions).toHaveBeenCalledWith({
      from: 'MarketList',
      entryCategory: 'watchlist',
    });
  });
});

describe('MobileMarketNativeTokenList refresh', () => {
  beforeEach(() => {
    mockIsNativeAndroid = false;
    mockCanLoadMore = false;
    mockIsLoadMoreError = false;
    jest.clearAllMocks();
  });

  it.each([
    ['5m', 768],
    ['1h', 768],
    ['4h', 1024],
  ] as const)(
    'labels the %s change metric without implying 24h at width %i',
    (timeRange, width) => {
      render(
        <MobileMarketNativeTokenList
          networkId="evm--1"
          timeRange={timeRange}
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      act(() => {
        mockNativeLayout?.({
          nativeEvent: { layout: { width } },
        } as LayoutChangeEvent);
      });
      expect(collectHeaderText(mockNativeHeader)).toContain(
        ETranslations.dexmarket_token_change,
      );
      expect(collectHeaderText(mockNativeHeader)).not.toContain(
        ETranslations.dexmarket_banner_token_24hchange,
      );
    },
  );

  it('retries an error row through the uncached native request', async () => {
    mockRefetch.mockResolvedValue(undefined);
    render(
      <MobileMarketNativeTokenList
        networkId="evm--1"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );

    await act(async () => {
      mockRowAction?.({ actionKey: 'retry', rowKey: 'market-retry' });
    });

    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('pauses native auto-pagination after a failure and retries from the footer', async () => {
    mockCanLoadMore = true;
    mockIsLoadMoreError = true;
    render(
      <MobileMarketNativeTokenList
        networkId="evm--1"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );

    await act(async () => mockEndReached?.());
    expect(mockLoadMore).not.toHaveBeenCalled();

    await act(async () => {
      mockRowAction?.({
        actionKey: 'load-more-retry',
        rowKey: 'market-load-more-retry',
      });
    });
    expect(mockLoadMore).toHaveBeenCalledTimes(1);
  });
});

it.each([false, true])(
  'renders empty favorites in the pager scroller on every native platform (Android=%s)',
  (isAndroid) => {
    mockEmptyWatchlist = true;
    mockIsNativeAndroid = isAndroid;
    try {
      const { getByTestId } = render(
        <MobileMarketNativeWatchlist
          listContainerProps={{
            paddingBottom: 20,
            emptyContentPaddingTop: 20,
            emptyScrollContentMinHeight: 400,
          }}
        />,
      );
      const content = getByTestId('market-favorites-empty-scroll');
      expect(content.hasAttribute('data-native-scroller')).toBe(true);
      expect(content.style.flexGrow).toBe(isAndroid ? '' : '1');
      expect(content.style.paddingTop).toBe('20px');
      expect(content.style.paddingBottom).toBe(isAndroid ? '20px' : '');
      expect(content.style.minHeight).toBe('400px');
    } finally {
      mockEmptyWatchlist = false;
      mockIsNativeAndroid = false;
    }
  },
);

describe.each([false, true])(
  'native Favorites empty state (Android=%s)',
  (isAndroid) => {
    beforeEach(() => {
      mockIsNativeAndroid = isAndroid;
      mockEmptyWatchlist = true;
      mockStoredWatchlistEmpty = true;
      mockWatchlistLoading = true;
      mockNativeListMounts = 0;
      mockNativeSnapshot = undefined;
    });

    afterEach(() => {
      mockIsNativeAndroid = false;
      mockEmptyWatchlist = false;
      mockStoredWatchlistEmpty = false;
      mockWatchlistMounted = true;
      mockWatchlistLoading = false;
    });

    it('keeps recommendations visible during loading, revalidation and a tab remount', () => {
      const first = render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      const content = first.getByTestId('market-favorites-empty-scroll');
      expect(first.getByText('Recommended tokens')).toBeTruthy();

      mockWatchlistLoading = false;
      first.rerender(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(first.getByTestId('market-favorites-empty-scroll')).toBe(content);
      mockWatchlistLoading = true;
      first.rerender(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(first.getByTestId('market-favorites-empty-scroll')).toBe(content);
      first.unmount();

      const second = render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(second.getByText('Recommended tokens')).toBeTruthy();
      expect(second.getByTestId('market-favorites-empty-scroll')).toBeTruthy();
      expect(mockNativeListMounts).toBe(0);
    });

    it('reports the empty state when saved favorites resolve to no rows', () => {
      mockStoredWatchlistEmpty = false;
      mockWatchlistLoading = false;
      const onEmptyStateChange = jest.fn();
      const view = render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
          onEmptyStateChange={onEmptyStateChange}
        />,
      );
      expect(view.getByText('Recommended tokens')).toBeTruthy();
      expect(onEmptyStateChange).toHaveBeenLastCalledWith(true);

      mockEmptyWatchlist = false;
      view.rerender(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
          onEmptyStateChange={onEmptyStateChange}
        />,
      );
      expect(view.queryByText('Recommended tokens')).toBeNull();
      expect(onEmptyStateChange).toHaveBeenLastCalledWith(false);

      mockEmptyWatchlist = true;
      view.rerender(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
          onEmptyStateChange={onEmptyStateChange}
        />,
      );
      expect(onEmptyStateChange).toHaveBeenLastCalledWith(true);
      view.unmount();
      expect(onEmptyStateChange).toHaveBeenLastCalledWith(false);
    });

    it('waits for saved favorites to load and shows skeletons when favorites exist', () => {
      const { serviceMarketV2 } = jest.requireMock<{
        serviceMarketV2: { reconcilePerpsFavorites: jest.Mock };
      }>('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
      serviceMarketV2.reconcilePerpsFavorites.mockClear();

      mockWatchlistMounted = false;
      const view = render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(view.queryByText('Recommended tokens')).toBeNull();
      expect(view.queryByTestId('market-favorites-empty-scroll')).toBeNull();
      expect(mockNativeListMounts).toBe(0);
      expect(serviceMarketV2.reconcilePerpsFavorites).not.toHaveBeenCalled();

      mockWatchlistMounted = true;
      mockStoredWatchlistEmpty = false;
      view.rerender(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      expect(serviceMarketV2.reconcilePerpsFavorites).toHaveBeenCalledTimes(1);
      expect(view.queryByText('Recommended tokens')).toBeNull();
      expect(mockNativeSnapshot?.rows.length).toBeGreaterThan(0);
      expect(
        mockNativeSnapshot?.rows.every(
          (row) => row.type === 'system' && row.variant === 'loading',
        ),
      ).toBe(true);
    });
  },
);

describe('MobileMarketNativeWatchlist action anchor', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([296, 316])(
    'places the menu above touch y=%s while retaining its row binding',
    async (touchY) => {
      render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      const rowKey = mockNativeSnapshot?.rows.find(
        (row) => row.type === 'market',
      )?.key;
      expect(rowKey).toBeDefined();
      await act(async () => {
        mockRowAction?.({
          rowKey,
          actionKey: 'watchlist-menu',
          anchor: {
            token: 'binding-3',
            windowRect: { x: 0, y: 272, width: 402, height: 72 },
            windowPoint: { x: 180, y: touchY },
            source: 'row',
            generation: 2,
            layoutDirection: 'ltr',
          },
        });
      });
      expect(mockSetAnchorState).toHaveBeenCalledWith({
        token: 'binding-3',
        open: true,
      });
      const element = mockPortalRender.mock.calls[0][1] as ReactElement<{
        anchor: { x: number; y: number };
        isFirstItem: boolean;
        onToggleWatchlist: () => Promise<void>;
      }>;
      expect(element.props.anchor.x).toBeCloseTo(192.96);
      expect(element.props.anchor.y).toBe(touchY - 4);
      expect(element.props.isFirstItem).toBe(true);
      await act(async () => element.props.onToggleWatchlist());
      expect(mockActions.current.removeFromWatchListV2).toHaveBeenCalledWith(
        'evm--1',
        '0x1234',
        { assetId: undefined, stockId: undefined },
      );
      expect(mockSetAnchorState).toHaveBeenLastCalledWith({
        token: 'binding-3',
        open: false,
        restoreFocus: true,
      });
    },
  );
});

it('keeps actions bound to the selected row when addresses match across networks', async () => {
  jest.clearAllMocks();
  const original = [...mockWatchlistData];
  mockWatchlistData.push({
    ...original[0],
    id: 'second',
    networkId: 'evm--42161',
    symbol: 'OTHER',
  });
  try {
    render(
      <MobileMarketNativeWatchlist
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
    const rows =
      mockNativeSnapshot?.rows.filter((row) => row.type === 'market') ?? [];
    expect(rows).toHaveLength(2);
    expect(rows[0].key).not.toBe(rows[1].key);
    const toggleRow = async (rowKey: string) => {
      await act(async () =>
        mockRowAction?.({ rowKey, actionKey: 'watchlist-menu' }),
      );
      const element = mockPortalRender.mock.calls.at(-1)?.[1] as ReactElement<{
        onToggleWatchlist: () => Promise<void>;
      }>;
      await act(async () => element.props.onToggleWatchlist());
    };
    await toggleRow(rows[0].key);
    await toggleRow(rows[1].key);
    expect(mockActions.current.removeFromWatchListV2).toHaveBeenNthCalledWith(
      1,
      'evm--1',
      '0x1234',
      { assetId: undefined, stockId: undefined },
    );
    expect(mockActions.current.removeFromWatchListV2).toHaveBeenNthCalledWith(
      2,
      'evm--42161',
      '0x1234',
      { assetId: undefined, stockId: undefined },
    );
  } finally {
    mockWatchlistData.splice(0, mockWatchlistData.length, ...original);
  }
});

describe('MobileMarketNativeWatchlist system context menu', () => {
  const renderWatchlist = () =>
    render(
      <MobileMarketNativeWatchlist
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
  const watchlistRows = () => (mockNativeSnapshot?.rows ?? []) as MarketRow[];

  beforeEach(() => {
    jest.clearAllMocks();
    mockWatchlistData.push({
      ...mockWatchlistData[0],
      id: 'second',
      symbol: 'SEC',
      address: '0x5678',
    });
  });
  afterEach(() => {
    mockWatchlistData.splice(1);
    mockIsNativeAndroid = false;
  });

  it.each([false, true])(
    'gives rows the native menu and hides Move to top on the first row (android=%s)',
    (isAndroid) => {
      mockIsNativeAndroid = isAndroid;
      renderWatchlist();
      const [first, second] = watchlistRows();
      // Older native binaries ignore the menu and keep the long-press key.
      expect(first.longPressActionKey).toBe('watchlist-menu');
      expect(first.contextMenu?.actions.map((item) => item.actionKey)).toEqual([
        'watchlist-remove',
      ]);
      expect(second.longPressActionKey).toBe('watchlist-menu');
      expect(second.contextMenu).toEqual({
        actions: [
          {
            actionKey: 'watchlist-move-to-top',
            title: ETranslations.market_move_to_top,
            iosSystemImage: 'arrow.up.to.line',
            icon: 'AlignTopOutline',
          },
          {
            actionKey: 'watchlist-remove',
            title: ETranslations.market_remove_from_watchlist,
            iosSystemImage: 'star.slash',
            icon: 'DeleteOutline',
            destructive: true,
          },
        ],
      });
    },
  );

  it('runs the chosen entry without mounting the inline action bar', async () => {
    renderWatchlist();
    const rowKey = watchlistRows()[1].key;
    await act(async () =>
      mockRowAction?.({ rowKey, actionKey: 'watchlist-move-to-top' }),
    );
    expect(mockActions.current.moveToTopV2).toHaveBeenCalledWith(
      expect.objectContaining({ chainId: 'evm--1', contractAddress: '0x5678' }),
    );
    await act(async () =>
      mockRowAction?.({ rowKey, actionKey: 'watchlist-remove' }),
    );
    expect(mockActions.current.removeFromWatchListV2).toHaveBeenCalledWith(
      'evm--1',
      '0x5678',
      { assetId: undefined, stockId: undefined },
    );
    expect(mockPortalRender).not.toHaveBeenCalled();
    expect(mockSetAnchorState).not.toHaveBeenCalled();
  });
});

it.each([{ assetId: 'bitcoin' }, { stockId: 'AAPL' }])(
  'preserves listing identity through native watchlist menu actions: %j',
  async (identity) => {
    jest.clearAllMocks();
    const original = mockWatchlistData[0];
    mockWatchlistData[0] = {
      ...original,
      address: '',
      networkId: '',
      ...identity,
    };
    try {
      render(
        <MobileMarketNativeWatchlist
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );
      const rowKey = mockNativeSnapshot?.rows.find(
        (row) => row.type === 'market',
      )?.key;
      expect(rowKey).toBeDefined();
      await act(async () =>
        mockRowAction?.({ rowKey, actionKey: 'watchlist-menu' }),
      );
      const element = mockPortalRender.mock.calls[0][1] as ReactElement<{
        onMoveToTop: () => Promise<void>;
        onToggleWatchlist: () => Promise<void>;
      }>;
      await act(async () => element.props.onMoveToTop());
      expect(mockActions.current.moveToTopV2).toHaveBeenCalledWith(
        expect.objectContaining(identity),
      );
      await act(async () => element.props.onToggleWatchlist());
      expect(mockActions.current.removeFromWatchListV2).toHaveBeenCalledWith(
        '',
        '',
        expect.objectContaining(identity),
      );
    } finally {
      mockWatchlistData[0] = original;
    }
  },
);

describe('native market listing favorites', () => {
  it.each(['stock', 'top-coin'] as const)(
    'hides %s favorites and ignores stale native actions in Travel Mode',
    async (listingType) => {
      jest.clearAllMocks();
      mockTravelMode = true;
      try {
        render(
          listingType === 'stock' ? (
            <MobileMarketNativeStockList
              selectedCategoryId="all"
              listContainerProps={{ paddingBottom: 20 }}
            />
          ) : (
            <MobileMarketNativeTopCoinsList
              dataCacheRef={{ current: undefined }}
              selectedCategoryId="all"
              listContainerProps={{ paddingBottom: 20 }}
            />
          ),
        );
        const rowKey = listingType === 'stock' ? 'AAPL' : 'bitcoin';
        expect(mockNativeSnapshot?.rows[0]).toMatchObject({
          key: rowKey,
          leadingAction: undefined,
        });

        await act(async () => {
          mockRowAction?.({ rowKey, actionKey: 'toggle-favorite' });
        });

        expect(mockListingActions.addIntoWatchListV2).not.toHaveBeenCalled();
        expect(mockListingActions.removeFromWatchListV2).not.toHaveBeenCalled();
        expect(mockStockDetail).not.toHaveBeenCalled();
        expect(mockTopCoinDetail).not.toHaveBeenCalled();
      } finally {
        mockTravelMode = false;
      }
    },
  );

  it('hides favorites from stock and top-coin rows', () => {
    render(
      <MobileMarketNativeStockList
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
    expect(mockNativeSnapshot?.rows[0]).toMatchObject({
      key: 'AAPL',
      leadingAction: undefined,
    });

    render(
      <MobileMarketNativeTopCoinsList
        dataCacheRef={{ current: undefined }}
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );
    expect(mockNativeSnapshot?.rows[0]).toMatchObject({
      key: 'bitcoin',
      leadingAction: undefined,
    });
  });

  it('opens the favorite menu on long press, except in travel mode', () => {
    const renderStockList = () =>
      render(
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={{ paddingBottom: 20 }}
        />,
      );

    renderStockList();
    expect(mockNativeSnapshot?.rows[0]).toMatchObject({
      key: 'AAPL',
      longPressActionKey: 'favorite-menu',
    });

    mockTravelMode = true;
    try {
      renderStockList();
      expect(mockNativeSnapshot?.rows[0]).toMatchObject({ key: 'AAPL' });
      expect(
        (mockNativeSnapshot?.rows[0] as { longPressActionKey?: string })
          .longPressActionKey,
      ).toBeUndefined();
    } finally {
      mockTravelMode = false;
    }
  });

  it('mounts the new native favorite menu through the global overlay host', () => {
    jest.clearAllMocks();
    render(
      <MobileMarketNativeStockList
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
      />,
    );

    act(() => {
      mockRowAction?.({ actionKey: 'favorite-menu', rowKey: 'AAPL' });
    });
    expect(mockPortalRender).toHaveBeenCalledTimes(1);
    expect(mockPortalRender.mock.calls[0][0]).toBe('global');
    const menu = mockPortalRender.mock.calls[0][1] as ReactElement<{
      isInWatchlist: boolean;
    }>;
    expect(menu.props.isInWatchlist).toBe(false);
  });

  it('switches stock metric columns and header inside the same NativeList', () => {
    const previousItems = mockStockItems;
    const itemWithVolume = { ...mockStockItems[0], volume24h: '1000' };
    mockStockItems = [itemWithVolume];
    const onColumnModeChange = jest.fn();
    const mountCount = mockNativeListMounts;
    render(
      <MobileMarketNativeStockList
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
        onColumnModeChange={onColumnModeChange}
      />,
    );
    const metricKeys = () =>
      (
        mockNativeSnapshot?.rows[0] as {
          metrics?: readonly { key: string }[];
        }
      ).metrics?.map((metric) => metric.key);
    expect(metricKeys()).toBeUndefined();
    expect(mockNativeHeader).toBeUndefined();
    (
      [
        [768, 'two', ['price', 'change']],
        [1024, 'three', ['price', 'volume', 'change']],
        [767, 'compact', undefined],
      ] as const
    ).forEach(([width, expectedMode, expectedKeys]) => {
      act(() => {
        mockNativeLayout?.({
          nativeEvent: { layout: { width } },
        } as LayoutChangeEvent);
      });
      expect(onColumnModeChange).toHaveBeenLastCalledWith(expectedMode);
      expect(metricKeys()).toEqual(expectedKeys);
      expect(Boolean(mockNativeHeader)).toBe(expectedKeys !== undefined);
      if (expectedMode === 'three') {
        expect(collectHeaderText(mockNativeHeader)).toEqual([
          ETranslations.global_name,
          ETranslations.global_price,
          ETranslations.market_stock_volume__title,
          ETranslations.market_stock_change__title,
        ]);
      } else if (expectedMode === 'two') {
        expect(collectHeaderText(mockNativeHeader)).toEqual([
          `${ETranslations.global_name} / ${ETranslations.market_stock_volume__title}`,
          ETranslations.global_price,
          ETranslations.market_stock_change__title,
        ]);
      }
      const row = mockNativeSnapshot?.rows[0] as {
        title?: string;
        subtitle?: string;
        subtitlePrefix?: { text: string };
        volumeSubtitle?: boolean;
      };
      expect(row.volumeSubtitle).toBeUndefined();
      expect(row.title).toBe('Apple');
      if (expectedMode === 'three') {
        // Alone on its line, the ticker takes the place it has in compact rows:
        // iOS loses it when a resize moves it from one place to the other.
        expect(row.subtitle).toBe('AAPL');
        expect(row.subtitlePrefix).toBeUndefined();
      } else if (expectedMode === 'two') {
        // The list header names the volume, so the figure stays bare.
        expect(row.subtitlePrefix?.text).toBe('AAPL');
        expect(row.subtitle).toMatch(/^\$/);
      } else {
        // Compact rows have no column header: the ticker alone, no volume.
        expect(row.subtitle).toBe('AAPL');
        expect(row.subtitlePrefix).toBeUndefined();
      }
    });
    expect(mockNativeListMounts).toBe(mountCount + 1);
    mockStockItems = previousItems;
  });
});

it('keeps the columns of the width it will settle at while its width moves', () => {
  const previousItems = mockStockItems;
  const itemWithVolume = { ...mockStockItems[0], volume24h: '1000' };
  mockStockItems = [itemWithVolume];
  const onColumnModeChange = jest.fn();
  const renderAt = (settledWidth: number) => (
    <MarketListWidthContext.Provider value={settledWidth}>
      <MobileMarketNativeStockList
        selectedCategoryId="all"
        listContainerProps={{ paddingBottom: 20 }}
        onColumnModeChange={onColumnModeChange}
      />
    </MarketListWidthContext.Provider>
  );
  const metricCount = () =>
    (mockNativeSnapshot?.rows[0] as { metrics?: readonly unknown[] }).metrics
      ?.length;
  const { rerender } = render(renderAt(1372));
  expect(metricCount()).toBe(3);
  rerender(renderAt(686));
  [1200, 900, 686].forEach((width) => {
    act(() => {
      mockNativeLayout?.({
        nativeEvent: { layout: { width } },
      } as LayoutChangeEvent);
    });
    expect(metricCount()).toBeUndefined();
    expect(onColumnModeChange).toHaveBeenLastCalledWith('compact');
  });
  mockStockItems = previousItems;
});

describe('native listing favorite menus', () => {
  const listContainerProps = { paddingBottom: 20 };
  const trendingToken: IMarketToken = {
    ...mockWatchlistData[0],
    id: 'trending',
    symbol: 'TREND',
    address: '0x9999',
  };
  const favorite = (identity: Partial<IMarketToken>): IMarketToken => ({
    ...mockWatchlistData[0],
    networkId: '',
    address: '',
    ...identity,
  });
  const lists = [
    {
      name: 'token',
      list: (
        <MobileMarketNativeTokenList
          networkId="evm--1"
          listContainerProps={listContainerProps}
        />
      ),
      stored: trendingToken,
      add: () => mockListingActions.addIntoWatchListV2,
      remove: () => mockListingActions.removeFromWatchListV2,
      added: [
        [
          expect.objectContaining({
            chainId: 'evm--1',
            contractAddress: '0x9999',
          }),
        ],
      ],
      removed: ['evm--1', '0x9999', { assetId: undefined, stockId: undefined }],
    },
    {
      name: 'stock',
      list: (
        <MobileMarketNativeStockList
          selectedCategoryId="all"
          listContainerProps={listContainerProps}
        />
      ),
      stored: favorite({ stockId: 'AAPL' }),
      add: () => mockListingActions.addIntoWatchListV2,
      remove: () => mockListingActions.removeFromWatchListV2,
      added: [[expect.objectContaining({ stockId: 'AAPL' })]],
      removed: ['', '', { assetId: undefined, stockId: 'AAPL' }],
    },
    {
      name: 'top-coin',
      list: (
        <MobileMarketNativeTopCoinsList
          dataCacheRef={{ current: undefined }}
          selectedCategoryId="all"
          listContainerProps={listContainerProps}
        />
      ),
      stored: favorite({ assetId: 'bitcoin' }),
      add: () => mockListingActions.addIntoWatchListV2,
      remove: () => mockListingActions.removeFromWatchListV2,
      added: [[expect.objectContaining({ assetId: 'bitcoin' })]],
      removed: ['', '', { assetId: 'bitcoin', stockId: undefined }],
    },
    {
      name: 'perps',
      list: (
        <MobileMarketNativePerpsList
          dataCacheRef={{ current: undefined }}
          selectedCategoryId="all"
          listContainerProps={listContainerProps}
        />
      ),
      stored: favorite({ perpsCoin: 'xyz:SKHX' }),
      add: () => mockActions.current.addPerpsIntoWatchListV2,
      remove: () => mockActions.current.removePerpsFromWatchListV2,
      added: ['xyz:SKHX'],
      removed: ['xyz:SKHX'],
    },
  ];
  const firstRow = () => mockNativeSnapshot?.rows[0] as MarketRow;
  const menuKeys = () =>
    firstRow().contextMenu?.actions.map((item) => item.actionKey);
  const choose = (actionKey: string) =>
    act(async () => mockRowAction?.({ rowKey: firstRow().key, actionKey }));

  beforeEach(() => {
    jest.clearAllMocks();
    mockData.push(trendingToken);
  });
  afterEach(() => {
    mockData.splice(0);
    mockWatchlistData.splice(1);
    mockWatchlistMounted = true;
    mockTravelMode = false;
    mockIsNativeAndroid = false;
  });

  it('offers Move to top below the first Perps favorite in both menu presentations', async () => {
    const coins = ['GOLD', 'xyz:GOLD'];
    const tokens = coins.map((name) => ({
      name,
      displayName: 'GOLD',
      tokenImageUrl: '',
      maxLeverage: 20,
    }));
    const onOpen = jest.fn();
    const onMoveFavoriteToTop = jest.fn().mockResolvedValue(undefined);
    mockWatchlistData.push(
      ...coins.map((perpsCoin) => favorite({ perpsCoin })),
    );
    function EasyList({ items }: { items: typeof tokens }) {
      const favorites = useSimpleMarketFavorites();
      return (
        <NativePerpsMarketList
          favorites={favorites}
          tokens={items}
          listEmpty={<div />}
          listContainerProps={listContainerProps}
          onOpen={onOpen}
          onMoveFavoriteToTop={onMoveFavoriteToTop}
        />
      );
    }
    const { rerender } = render(<EasyList items={tokens} />);
    const rows = () => mockNativeSnapshot?.rows as MarketRow[];
    const menuKeysByRow = () =>
      rows().map((row) => [
        row.key,
        row.contextMenu?.actions.map((action) => action.actionKey),
      ]);
    expect(menuKeysByRow()).toEqual([
      ['GOLD', ['watchlist-remove']],
      ['xyz:GOLD', ['watchlist-move-to-top', 'watchlist-remove']],
    ]);
    await act(async () =>
      mockRowAction?.({
        rowKey: 'xyz:GOLD',
        actionKey: 'watchlist-move-to-top',
      }),
    );
    expect(onMoveFavoriteToTop).toHaveBeenCalledWith('xyz:GOLD');
    rerender(<EasyList items={[tokens[1], tokens[0]]} />);
    expect(menuKeysByRow()).toEqual([
      ['xyz:GOLD', ['watchlist-remove']],
      ['GOLD', ['watchlist-move-to-top', 'watchlist-remove']],
    ]);
    await act(async () =>
      mockRowAction?.({ rowKey: 'GOLD', actionKey: 'favorite-menu' }),
    );
    const bar = mockPortalRender.mock.calls.at(-1)?.[1] as ReactElement<{
      isFirstItem: boolean;
      onMoveToTop: () => void;
    }>;
    expect(bar.props.isFirstItem).toBe(false);
    await act(async () => bar.props.onMoveToTop());
    expect(onMoveFavoriteToTop).toHaveBeenLastCalledWith('GOLD');
    expect(onOpen).not.toHaveBeenCalled();
    await act(async () =>
      mockRowAction?.({ rowKey: 'xyz:GOLD', actionKey: 'watchlist-remove' }),
    );
    expect(
      mockActions.current.removePerpsFromWatchListV2,
    ).toHaveBeenLastCalledWith('xyz:GOLD');
    mockWatchlistData.splice(
      mockWatchlistData.findIndex((item) => item.perpsCoin === 'xyz:GOLD'),
      1,
    );
    rerender(<EasyList items={tokens} />);
    await act(async () =>
      mockRowAction?.({ rowKey: 'xyz:GOLD', actionKey: 'favorite-menu' }),
    );
    const addBar = mockPortalRender.mock.calls.at(-1)?.[1] as ReactElement<{
      isInWatchlist: boolean;
      onToggleWatchlist: () => void;
    }>;
    expect(addBar.props.isInWatchlist).toBe(false);
    await act(async () => addBar.props.onToggleWatchlist());
    expect(
      mockActions.current.addPerpsIntoWatchListV2,
    ).toHaveBeenLastCalledWith('xyz:GOLD');
  });

  it.each(
    lists.flatMap((item) =>
      [false, true].map((isAndroid) => ({ ...item, isAndroid })),
    ),
  )(
    'adds a $name row through its native menu (android=$isAndroid)',
    async ({ list, add, remove, added, isAndroid }) => {
      mockIsNativeAndroid = isAndroid;
      render(list);
      // Older native binaries ignore the menu and keep the long-press key.
      expect(firstRow().longPressActionKey).toBe('favorite-menu');
      expect(firstRow().contextMenu).toEqual({
        actions: [
          {
            actionKey: 'watchlist-add',
            title: ETranslations.market_add_to_watchlist,
            iosSystemImage: 'star',
            icon: 'StarOutline',
          },
        ],
      });
      await choose('watchlist-add');
      expect(add()).toHaveBeenCalledWith(...added);
      expect(remove()).not.toHaveBeenCalled();
      expect(mockPortalRender).not.toHaveBeenCalled();
    },
  );

  it.each(lists)(
    'removes a favorited $name row through its native menu',
    async ({ list, stored, add, remove, removed }) => {
      mockWatchlistData.push(stored);
      render(list);
      expect(menuKeys()).toEqual(['watchlist-remove']);
      expect(firstRow().contextMenu?.actions[0]).toMatchObject({
        title: ETranslations.market_remove_from_watchlist,
        destructive: true,
      });
      await choose('watchlist-remove');
      expect(remove()).toHaveBeenCalledWith(...removed);
      expect(add()).not.toHaveBeenCalled();
      expect(mockPortalRender).not.toHaveBeenCalled();
    },
  );

  it.each(lists)(
    'shows no menu on a $name row in travel mode or before favorites load',
    async ({ list, add, remove }) => {
      mockWatchlistMounted = false;
      const { unmount } = render(list);
      expect(firstRow()).not.toHaveProperty('contextMenu');
      unmount();

      mockWatchlistMounted = true;
      mockTravelMode = true;
      render(list);
      expect(firstRow()).not.toHaveProperty('contextMenu');
      // A menu opened before travel mode switched on no longer acts.
      await choose('watchlist-add');
      await choose('watchlist-remove');
      expect(add()).not.toHaveBeenCalled();
      expect(remove()).not.toHaveBeenCalled();
    },
  );

  it.each(lists)(
    'patches only the menu of a $name row when its favorite changes',
    ({ list, stored }) => {
      const { rerender } = render(list);
      const before = mockNativeSnapshot;
      const rowKey = firstRow().key;
      mockApplyPatches.mockClear();
      mockWatchlistData.push(stored);
      // The mocked store has no subscription; new props re-render the list.
      rerender(
        cloneElement(list, { listContainerProps: { ...listContainerProps } }),
      );
      expect(mockNativeSnapshot).toBe(before);
      expect(mockApplyPatches).toHaveBeenCalledTimes(1);
      expect(mockApplyPatches.mock.calls[0][0]).toEqual([
        {
          type: 'market',
          key: rowKey,
          changes: {
            contextMenu: {
              actions: [
                expect.objectContaining({ actionKey: 'watchlist-remove' }),
              ],
            },
          },
        },
      ]);
    },
  );
});
