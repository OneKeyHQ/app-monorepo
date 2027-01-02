/** @jest-environment jsdom */

import { act } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';
import type {
  IUniversalSearchAddress,
  IUniversalSearchBatchResult,
  IUniversalSearchDapp,
  IUniversalSearchPerp,
  IUniversalSearchResultItem,
  IUniversalSearchSettings,
  IUniversalSearchV2MarketToken,
} from '@onekeyhq/shared/types/search';

import { UniversalSearch } from './UniversalSearch';

let mockWatchlistItems: IMarketWatchListItemV2[] = [];
let mockResults: IUniversalSearchBatchResult = {};
let mockStocks: IMarketStockPublicItem[] = [];
let mockSettingsResults: IUniversalSearchSettings[] = [];
const mockSearch = jest.fn(async () => mockResults);
const mockUniversalSearchQuery = jest.fn<void, unknown[]>();
const mockHelpCenterSearch = jest.fn<
  Promise<{ items: IUniversalSearchResultItem[] }>,
  []
>(async () => ({ items: [] }));
const mockLookUp = jest.fn<Promise<unknown>, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockFetchAssetDetail = jest.fn<
  Promise<unknown>,
  [{ assetId: string; autoHandleError: boolean }]
>();
let mockGtMd = true;
let mockBodyWidth = 0;
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockStockResult = {
  total: 0,
  isLoading: false,
  isError: false,
  isLoadingMore: false,
  isLoadMoreError: false,
  canLoadMore: false,
  isRevalidatingFirstPage: false,
  loadMore: jest.fn(),
  refresh: jest.fn(),
};

jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('use-debounce', () => ({
  useDebouncedCallback: (callback: unknown) => callback,
}));
jest.mock('react-native-reanimated', () => ({
  useSharedValue: (value: string) =>
    jest.requireActual<typeof import('react')>('react').useRef({ value })
      .current,
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  const Body = ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }) => (
    <div>
      <button
        type="button"
        data-testid="search-body-layout"
        onClick={() =>
          onLayout?.({ nativeEvent: { layout: { width: mockBodyWidth } } })
        }
      >
        Layout
      </button>
      {children}
    </div>
  );
  return {
    Page: Object.assign(Container, { Header: () => null, Body }),
    View: Container,
    YStack: Container,
    XStack: Container,
    Stack: Container,
    ScrollView: Container,
    SizableText: Container,
    Skeleton: () => null,
    Icon: () => null,
    Spinner: () => <div data-testid="spinner" />,
    Toast: { error: (props: unknown) => mockToastError(props) },
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children: ReactNode;
      onPress: () => void;
      testID: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Empty: ({ title }: { title: string }) => <div>{title}</div>,
    SearchBar: ({
      placeholder,
      value,
      onChangeText,
      onSearchTextChange,
    }: {
      placeholder?: string;
      value: string;
      onChangeText: (value: string) => void;
      onSearchTextChange: (value: string) => void;
    }) => (
      <input
        aria-label="Search"
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChangeText(event.target.value);
          onSearchTextChange(event.target.value);
        }}
      />
    ),
    TabBar: ({
      tabNames,
      onTabPress,
      focusedTab,
    }: {
      tabNames: string[];
      onTabPress: (name: string) => void;
      focusedTab: { value: string };
    }) => (
      <div>
        {tabNames.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={focusedTab.value === name}
            onClick={() => onTabPress(name)}
          >
            {name}
          </button>
        ))}
      </div>
    ),
    SectionList: ({
      sections,
      renderItem,
      ListEmptyComponent,
      ListFooterComponent,
    }: {
      sections: { data: IUniversalSearchResultItem[] }[];
      renderItem: (info: { item: IUniversalSearchResultItem }) => ReactNode;
      ListEmptyComponent?: ReactNode;
      ListFooterComponent?: ReactNode;
    }) => (
      <div data-testid="results">
        {sections.length === 0
          ? ListEmptyComponent
          : sections.flatMap((section) =>
              section.data.map((item, index) => (
                <div key={index}>{renderItem({ item })}</div>
              )),
            )}
        {ListFooterComponent}
      </div>
    ),
    useMedia: () => ({ gtMd: mockGtMd }),
    isLiquidGlassAvailable: () => false,
  };
});
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceUniversalSearch: {
      universalSearch: () => mockSearch(),
      searchUrlAccount: (params: unknown) => mockLookUp(params),
      universalSearchOfHelpCenter: () => mockHelpCenterSearch(),
      universalSearchRecommend: async () => ({}),
    },
    serviceToken: { getAllAggregateTokenInfo: async () => ({}) },
    serviceMarket: {
      fetchMarketAssetDetail: (params: {
        assetId: string;
        autoHandleError: boolean;
      }) => mockFetchAssetDetail(params),
    },
  },
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: <T,>(callback: () => Promise<T>, deps: unknown[]) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const [result, setResult] = React.useState<T>();
    React.useEffect(() => {
      let mounted = true;
      void callback().then((value) => {
        if (mounted) setResult(value);
      });
      return () => {
        mounted = false;
      };
      // Match the hook's caller-provided request dependencies.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return { result };
  },
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: () => undefined,
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({}),
}));
jest.mock('../../../states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [{ data: mockWatchlistItems }],
}));
jest.mock('../../../states/jotai/contexts/tokenList/cells', () => ({
  useHomeTokenListSnapshot: () => ({ map: {}, tokens: [] }),
}));
jest.mock('../../../components/AccountSelector', () => ({}));
jest.mock('../../../components/ListItem', () => ({ ListItem: () => null }));
jest.mock('../../Home/components/HomeTokenListProvider', () => ({}));
jest.mock('../../Market/MarketWatchListProviderMirror', () => ({}));
jest.mock('../../Market/MarketWatchListProviderMirrorV2', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({}),
);
jest.mock('./UniversalSearchProviderMirror', () => ({}));
jest.mock('./components/RecentSearched', () => ({
  RecentSearched: () => null,
}));
jest.mock('../components/MarketTableHeader', () => ({
  MarketTableHeader: ({
    metric,
    changeTitle,
    showRank,
  }: {
    metric?: string;
    changeTitle?: string;
    showRank?: boolean;
  }) => (
    <span
      data-testid="market-table-header"
      data-metric={metric}
      data-change-title={changeTitle}
      data-show-rank={String(showRank)}
    />
  ),
}));
jest.mock('../hooks/useSettingsSearch', () => ({
  useSettingsSearch: () => () => mockSettingsResults,
}));
jest.mock('../hooks/useUniversalSearchMarketPress', () => ({
  useUniversalSearchMarketPress: () => jest.fn(),
}));
jest.mock('../components/SearchResultItems', () => {
  const Row = ({
    item,
    watchlistIdentity,
  }: {
    item: IUniversalSearchResultItem;
    watchlistIdentity?: IMarketWatchListItemV2;
  }) => (
    <span
      data-testid="result-row"
      data-asset-id={watchlistIdentity?.assetId}
      data-chain-id={watchlistIdentity?.chainId}
    >
      {'symbol' in item.payload ? item.payload.symbol : ''}
      {'name' in item.payload ? item.payload.name : ''}
      {'title' in item.payload ? item.payload.title : ''}
    </span>
  );
  return {
    UniversalSearchV2MarketTokenItem: Row,
    UniversalSearchPerpItem: Row,
    UniversalSearchAddressItem: Row,
    UniversalSearchAccountAssetItem: Row,
    UniversalSearchDappItem: Row,
    UniversalSearchSettingsItem: Row,
    UniversalSearchHelpCenterItem: Row,
    UniversalSearchCustomerSupportItem: Row,
  };
});
jest.mock('../components/UniversalSearchTokenCard', () => ({
  UniversalSearchTokenCard: ({
    item,
  }: {
    item: IUniversalSearchV2MarketToken;
  }) => <span data-testid="token-card">{item.payload.network}</span>,
}));
jest.mock('../components/UniversalSearchAddressLookup', () => ({
  UniversalSearchAddressLookup: (props: {
    address: string;
    isLookingUp: boolean;
    onLookUp: () => void;
    // The web search row, shown here by its title and the text it searches.
    children?: {
      props: { item: IUniversalSearchDapp; hex64WebSearchText?: string };
    } | null;
  }) => (
    <>
      <button
        type="button"
        disabled={props.isLookingUp}
        onClick={props.onLookUp}
      >
        {`look up ${props.address}`}
      </button>
      {props.children ? (
        <i
          data-testid="web-search-row"
          data-text={props.children.props.hex64WebSearchText}
        >
          {props.children.props.item.payload.name}
        </i>
      ) : null}
    </>
  ),
  UniversalSearchNotSearchedLine: () => <p>may be a private key</p>,
}));
jest.mock('../components/UniversalSearchMarketResults', () => ({
  useUniversalSearchSelectorTokens: (items: IUniversalSearchV2MarketToken[]) =>
    jest.requireActual<typeof import('react')>('react').useMemo(() => {
      const entries = items.map((raw) => ({
        raw,
        token: { id: `${raw.payload.network}_${raw.payload.address}` },
      }));
      return {
        entries,
        tokens: entries.map(({ token }) => token),
        itemByTokenId: new Map(
          entries.map(({ raw, token }) => [token.id, raw]),
        ),
      };
    }, [items]),
  UniversalSearchTokenTab: ({
    tokens,
    showTradeButton,
  }: {
    tokens: { id: string }[];
    showTradeButton?: boolean;
  }) => (
    <div
      data-testid="tokens-tab"
      data-trade={String(Boolean(showTradeButton))}
      data-token-ids={tokens.map(({ id }) => id).join()}
    />
  ),
  toUniversalSearchStockItem: (stock: IMarketStockPublicItem) => ({
    type: EUniversalSearchType.MarketStock,
    payload: { ...stock, network: '', address: '' },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MarketTokenSelectorSearchResults',
  () => ({
    MarketSearchSectionTitle: () => null,
    MarketSearchShowMoreButton: () => null,
    MarketSearchStockSection: () => null,
    MarketSearchTokenSection: ({
      items,
      showMore,
      showTradeButton,
    }: {
      items: { id: string }[];
      showMore: boolean;
      showTradeButton?: boolean;
    }) => (
      <>
        <div
          data-testid="token-section"
          data-trade={String(Boolean(showTradeButton))}
          data-token-ids={items.map(({ id }) => id).join()}
        />
        {showMore ? <span>show more tokens</span> : null}
      </>
    ),
    SearchResultsSkeleton: () => null,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MobileMarketSelectorBrowseLists',
  () => ({ MobileSelectorSearchSkeleton: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MobileMarketTokenSelectorSearchResults',
  () => ({
    MobileMarketSearchAllList: ({
      sections,
    }: {
      sections: { key: string; header?: ReactNode; body: ReactNode }[];
    }) => (
      <div>
        {sections.map((section) => (
          <div key={section.key}>
            {section.header}
            {section.body}
          </div>
        ))}
      </div>
    ),
    MobileMarketSearchStockRows: ({
      tableLayout,
    }: {
      tableLayout?: boolean;
    }) => (
      <div
        data-testid="mobile-stock-rows"
        data-table-layout={String(tableLayout)}
      />
    ),
    MobileMarketSearchTokenRows: ({
      entries,
      showMore,
      tableLayout,
      showTradeButton,
    }: {
      entries: { token: { id: string } }[];
      showMore: boolean;
      tableLayout?: boolean;
      showTradeButton?: boolean;
    }) => (
      <>
        <div
          data-testid="mobile-token-rows"
          data-token-ids={entries.map(({ token }) => token.id).join()}
          data-table-layout={String(tableLayout)}
          data-trade={String(showTradeButton)}
        />
        {showMore ? <span>show more tokens</span> : null}
      </>
    ),
    MobileMarketSearchTokenList: ({
      entries,
      listHeader,
      tableLayout,
      showTradeButton,
    }: {
      entries: { token: { id: string } }[];
      listHeader?: ReactNode;
      tableLayout?: boolean;
      showTradeButton?: boolean;
    }) => (
      <>
        {listHeader}
        <div
          data-testid="tokens-tab"
          data-token-ids={entries.map(({ token }) => token.id).join()}
          data-trade={String(Boolean(tableLayout && showTradeButton))}
        />
      </>
    ),
    MobileMarketSearchSectionTitle: () => null,
    MobileMarketSearchShowMoreButton: () => null,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMarketTokenSelectorSearchState',
  () => ({
    useStockLoadMoreOnScrollEnd: () => undefined,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMarketStockSelectorList',
  () => ({
    useMarketStockSelectorList: ({ query }: { query: string }) => ({
      ...mockStockResult,
      items: query ? mockStocks : [],
    }),
  }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: {
        universalSearchQuery: (...args: unknown[]) => {
          mockUniversalSearchQuery(...args);
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: {},
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    // Read while modules load, before any `let` here is initialized; tests
    // change them through `setIsWeb` and `setIsNative`.
    isWeb: true,
    isWebDappMode: false,
    isNative: false,
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: jest.fn(() => ({ profile: { kind: 'normal' } })),
  },
}));

function setIsWeb(isWeb: boolean) {
  jest.requireMock<{ default: { isWeb: boolean } }>(
    '@onekeyhq/shared/src/platformEnv',
  ).default.isWeb = isWeb;
}

function setIsNative(isNative: boolean) {
  jest.requireMock<{ default: { isNative: boolean } }>(
    '@onekeyhq/shared/src/platformEnv',
  ).default.isNative = isNative;
}

function setTravelMode(isTravelMode: boolean) {
  jest
    .requireMock<{
      travelModeManager: { getRuntimeEnvironmentSync: jest.Mock };
    }>('@onekeyhq/shared/src/travelMode')
    .travelModeManager.getRuntimeEnvironmentSync.mockReturnValue({
      profile: { kind: isTravelMode ? 'travel-mode' : 'normal' },
    });
}

async function search(filterTypes?: EUniversalSearchType[]) {
  const view = render(
    <UniversalSearch
      source={EUniversalSearchSource.Unknown}
      filterTypes={filterTypes}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
    target: { value: 'match' },
  });
  await waitFor(() => expect(mockSearch).toHaveBeenCalled());
  await waitFor(() =>
    expect(
      filterTypes?.includes(EUniversalSearchType.Dapp)
        ? screen.queryByText(ETranslations.global_no_results)
        : screen.queryByRole('button', { name: ETranslations.global_all }),
    ).toBeTruthy(),
  );
  return view;
}

beforeEach(() => {
  mockGtMd = true;
  setIsNative(false);
  mockBodyWidth = 0;
  mockWatchlistItems = [];
  mockStocks = [];
  mockResults = {};
  mockSettingsResults = [];
  setIsWeb(true);
  setTravelMode(false);
  mockSearch.mockClear();
  mockSearch.mockImplementation(async () => mockResults);
  mockHelpCenterSearch.mockReset();
  mockHelpCenterSearch.mockImplementation(async () => ({ items: [] }));
  mockUniversalSearchQuery.mockClear();
  mockFetchAssetDetail.mockReset();
  mockStockResult.isLoading = false;
  mockStockResult.canLoadMore = false;
  mockStockResult.isLoadingMore = false;
  mockStockResult.isLoadMoreError = false;
  mockStockResult.isError = false;
  mockStockResult.loadMore.mockReset();
  mockStockResult.refresh.mockReset();
});

it('uses native search body width for mobile list columns without changing the list owner', async () => {
  setIsNative(true);
  mockGtMd = true;
  mockStocks = [
    {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
    },
  ];
  await search();
  const layout = screen.getByTestId('search-body-layout');
  for (const [width, expected] of [
    [767, 'false'],
    [768, 'true'],
    [767, 'false'],
  ] as const) {
    mockBodyWidth = width;
    fireEvent.click(layout);
    expect(screen.getByTestId('mobile-stock-rows').dataset.tableLayout).toBe(
      expected,
    );
    if (expected === 'true') {
      expect(
        screen.getByTestId('market-table-header').dataset.changeTitle,
      ).toBe('change');
      expect(screen.getByTestId('market-table-header').dataset.showRank).toBe(
        'false',
      );
    }
  }
});

describe.each([
  ['desktop', true],
  ['mobile', false],
] as const)('search tabs on %s', (_layout, gtMd) => {
  beforeEach(() => {
    mockGtMd = gtMd;
  });

  it('hides Watchlist when the query has no results', async () => {
    await search();
    expect(
      screen.queryByRole('button', { name: ETranslations.global_watchlist }),
    ).toBeNull();
    expect(
      screen
        .getByRole('button', { name: ETranslations.global_all })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
  });

  it.each([false, true])(
    'keeps result tabs without Watchlist when saved favorites=%s',
    async (hasFavorites) => {
      mockWatchlistItems = hasFavorites
        ? [
            { assetId: 'ethereum', chainId: '', contractAddress: '' },
            { stockId: 'ETHA', chainId: '', contractAddress: '' },
          ]
        : [];
      mockResults = {
        [EUniversalSearchType.V2MarketToken]: {
          items: [
            {
              type: EUniversalSearchType.V2MarketToken,
              payload: { network: 'evm--1', address: '', symbol: 'ETH' },
            } as IUniversalSearchV2MarketToken,
          ],
        },
        [EUniversalSearchType.Perp]: {
          items: [
            {
              type: EUniversalSearchType.Perp,
              payload: { assetType: 'perps', name: 'ETH' },
            } as IUniversalSearchPerp,
          ],
        },
      };
      mockStocks = [
        {
          stockId: 'ETHA',
          symbol: 'ETHA',
          name: 'Ethereum ETF',
          logoUrl: '',
          assetType: 'stock',
          currency: 'USD',
        },
      ];
      mockStockResult.canLoadMore = true;
      await search();
      expect(
        screen.queryByRole('button', { name: ETranslations.global_watchlist }),
      ).toBeNull();
      for (const title of [
        ETranslations.global_all,
        ETranslations.perps_token_selector_stocks,
        ETranslations.global_universal_search_tabs_tokens,
        ETranslations.global_perp,
      ]) {
        expect(screen.getByRole('button', { name: title })).toBeTruthy();
      }
      fireEvent.click(
        screen.getByRole('button', { name: ETranslations.global_perp }),
      );
      expect(
        screen
          .getByRole('button', { name: ETranslations.global_perp })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      expect(screen.getByTestId('result-row').textContent).toBe('ETH');
      expect(mockFetchAssetDetail).not.toHaveBeenCalled();
      expect(mockStockResult.loadMore).not.toHaveBeenCalled();
    },
  );

  it('does not restore Watchlist after clearing and retyping a query', async () => {
    await search();
    const input = screen.getByRole('textbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: '' } });
    expect(
      screen.queryByRole('button', { name: ETranslations.global_watchlist }),
    ).toBeNull();
    fireEvent.change(input, { target: { value: 'ETH' } });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: ETranslations.global_all }),
      ).toBeTruthy(),
    );
    expect(
      screen.queryByRole('button', { name: ETranslations.global_watchlist }),
    ).toBeNull();
  });
});

const helpCenterArticle = {
  type: EUniversalSearchType.HelpCenter,
  payload: {
    id: '1',
    title: 'Backup article',
    summary: '',
    url: 'https://help.onekey.so/articles/1',
  },
} as const;

function resolveHelpCenterAfter(delayMs: number) {
  const state = { settled: false };
  mockHelpCenterSearch.mockImplementation(
    () =>
      new Promise((resolve) => {
        setTimeout(() => {
          state.settled = true;
          resolve({ items: [helpCenterArticle] });
        }, delayMs);
      }),
  );
  return state;
}

function typeQuery() {
  render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
    target: { value: 'match' },
  });
}

it('shows help center articles within the wait budget and counts them once', async () => {
  resolveHelpCenterAfter(200);
  typeQuery();
  await waitFor(() => expect(screen.getByText('Backup article')).toBeTruthy());
  await waitFor(() =>
    expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1),
  );
  expect(mockUniversalSearchQuery).toHaveBeenCalledWith(
    expect.objectContaining({ resultCount: 1, exposedTypes: 'helpCenter:1' }),
  );
});

it('uses help center articles that land before slower search rounds finish', async () => {
  resolveHelpCenterAfter(1700);
  mockSearch.mockImplementation(
    () =>
      new Promise((resolve) => {
        setTimeout(() => resolve(mockResults), 1000);
      }),
  );
  typeQuery();
  await waitFor(() => expect(screen.getByText('Backup article')).toBeTruthy(), {
    timeout: 4000,
  });
  expect(screen.queryByText(ETranslations.global_no_results)).toBeNull();
  await waitFor(() =>
    expect(mockUniversalSearchQuery).toHaveBeenCalledWith(
      expect.objectContaining({ exposedTypes: 'helpCenter:1' }),
    ),
  );
});

it('ends the search without help center articles slower than the budget', async () => {
  const helpCenter = resolveHelpCenterAfter(1700);
  typeQuery();
  await waitFor(
    () =>
      expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy(),
    { timeout: 4000 },
  );
  await waitFor(() =>
    expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1),
  );
  await waitFor(() => expect(helpCenter.settled).toBe(true), {
    timeout: 4000,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText('Backup article')).toBeNull();
  expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1);
});

it('keeps Watchlist hidden for DApp-only searches', async () => {
  await search([EUniversalSearchType.Dapp]);
  expect(
    screen.queryByRole('button', { name: ETranslations.global_watchlist }),
  ).toBeNull();
});

it.each([
  ['the default scope', undefined, ETranslations.global_search_everything],
  [
    'market assets only',
    [
      EUniversalSearchType.MarketStock,
      EUniversalSearchType.V2MarketToken,
      EUniversalSearchType.Perp,
    ],
    ETranslations.market_search_token_stock_address,
  ],
  [
    'dApps only',
    [EUniversalSearchType.Dapp],
    ETranslations.global_search_everything,
  ],
])('names what %s searches in the placeholder', (_, filterTypes, expected) => {
  render(
    <UniversalSearch
      source={EUniversalSearchSource.Unknown}
      filterTypes={filterTypes}
    />,
  );
  expect(
    screen.getByRole('textbox', { name: 'Search' }).getAttribute('placeholder'),
  ).toBe(expected);
});

const supportTitle = ETranslations.global_contact_us;

async function searchFor(
  query: string,
  props: Pick<
    ComponentProps<typeof UniversalSearch>,
    'filterTypes' | 'initialTab'
  > = {},
) {
  render(
    <UniversalSearch source={EUniversalSearchSource.Unknown} {...props} />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
    target: { value: query },
  });
  // A search logs once, after its last round has painted.
  await waitFor(() =>
    expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1),
  );
}

// Result rows, the token card and token sections in screen order.
function getResultOrder() {
  return Array.from(
    document.querySelectorAll(
      '[data-testid="result-row"], [data-testid="token-card"], [data-testid="token-section"], [data-testid="mobile-token-rows"]',
    ),
  ).map((node) => {
    switch (node.getAttribute('data-testid')) {
      case 'result-row':
        return node.textContent;
      case 'token-card':
        return `card ${node.textContent}`;
      default:
        return 'tokens';
    }
  });
}

function settingsResult(id: string, title: string): IUniversalSearchSettings {
  return {
    type: EUniversalSearchType.Settings,
    payload: { id, title, icon: '', sectionTitle: '', sectionIcon: '' },
  };
}

describe.each([
  ['desktop', true],
  ['mobile', false],
] as const)('customer support search on %s', (_layout, gtMd) => {
  beforeEach(() => {
    mockGtMd = gtMd;
  });

  it.each([undefined, 'market'] as const)(
    'leads every other result (initialTab=%s)',
    async (initialTab) => {
      mockResults = {
        [EUniversalSearchType.V2MarketToken]: {
          items: [
            {
              type: EUniversalSearchType.V2MarketToken,
              payload: { network: 'evm--1', address: '', symbol: 'ETH' },
            } as IUniversalSearchV2MarketToken,
          ],
        },
        [EUniversalSearchType.Perp]: {
          items: [
            {
              type: EUniversalSearchType.Perp,
              payload: { assetType: 'perps', name: 'ETH' },
            } as IUniversalSearchPerp,
          ],
        },
      };
      mockHelpCenterSearch.mockImplementation(async () => ({
        items: [helpCenterArticle],
      }));

      await searchFor('客服', { initialTab });

      expect(getResultOrder()).toEqual([
        supportTitle,
        'tokens',
        'ETH',
        'Backup article',
      ]);
      // Support has no tab of its own.
      expect(
        screen.queryByRole('button', {
          name: ETranslations.settings_support_hub,
        }),
      ).toBeNull();
      expect(mockUniversalSearchQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          resultCount: 4,
          exposedTypes: expect.stringMatching(/^customerSupport:1,/),
        }),
      );
    },
  );

  // No query here is the support label: labels render as message ids.
  it.each(['客服', 'support', 'サポート'])(
    'is the only result when nothing else matches (%s)',
    async (query) => {
      await searchFor(query);
      expect(getResultOrder()).toEqual([supportTitle]);
      expect(screen.queryByText(ETranslations.global_no_results)).toBeNull();
    },
  );

  it('stays when the background search fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockSearch.mockImplementation(async () => {
      throw new OneKeyLocalError('offline');
    });
    await searchFor('客服');
    expect(getResultOrder()).toEqual([supportTitle]);
    consoleError.mockRestore();
  });

  it('is left out of other queries', async () => {
    mockResults = {
      [EUniversalSearchType.Perp]: {
        items: [
          {
            type: EUniversalSearchType.Perp,
            payload: { assetType: 'perps', name: 'ETH' },
          } as IUniversalSearchPerp,
        ],
      },
    };
    await searchFor('客服小何');
    expect(getResultOrder()).toEqual(['ETH']);
  });

  it.each([
    [undefined, [supportTitle]],
    // A DApps preset lands on DApps, which never lists support.
    ['dapp', []],
  ] as const)(
    'shows while the market search is still pending (initialTab=%s)',
    async (initialTab, expectedOrder) => {
      mockSearch.mockImplementation(() => new Promise(() => undefined));
      render(
        <UniversalSearch
          source={EUniversalSearchSource.Unknown}
          initialTab={initialTab}
        />,
      );
      fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
        target: { value: '客服' },
      });
      await waitFor(() => expect(mockSearch).toHaveBeenCalled());
      expect(getResultOrder()).toEqual(expectedOrder);
      expect(mockUniversalSearchQuery).not.toHaveBeenCalled();
    },
  );

  it('is left out in travel mode, where support is off', async () => {
    setTravelMode(true);
    await searchFor('客服');
    expect(getResultOrder()).toEqual([]);
  });

  it('is left out of a search scoped to market assets', async () => {
    await searchFor('客服', {
      filterTypes: [
        EUniversalSearchType.MarketStock,
        EUniversalSearchType.V2MarketToken,
        EUniversalSearchType.Perp,
      ],
    });
    expect(getResultOrder()).toEqual([]);
  });
});

describe('when the support header reads like a type tab', () => {
  // Hindi translates Support hub and Help center alike.
  let formatMessage: jest.SpyInstance;
  beforeEach(() => {
    formatMessage = jest
      .spyOn(mockIntl, 'formatMessage')
      .mockImplementation(({ id }) =>
        id === ETranslations.settings_support_hub
          ? ETranslations.settings_help_center
          : id,
      );
  });
  afterEach(() => {
    formatMessage.mockRestore();
  });

  it('does not show that tab for support alone', async () => {
    await searchFor('客服');
    expect(getResultOrder()).toEqual([supportTitle]);
    expect(
      screen.queryByRole('button', {
        name: ETranslations.settings_help_center,
      }),
    ).toBeNull();
  });

  it('keeps support out of that tab', async () => {
    mockHelpCenterSearch.mockImplementation(async () => ({
      items: [helpCenterArticle],
    }));
    await searchFor('客服');
    fireEvent.click(
      screen.getByRole('button', { name: ETranslations.settings_help_center }),
    );
    expect(getResultOrder()).toEqual(['Backup article']);
  });
});

it.each([
  ['客服', [supportTitle, 'Clear cache']],
  ['match', ['Settings support', 'Clear cache']],
])(
  'leaves the settings support entry out only for a support search (%s)',
  async (query, expectedOrder) => {
    // Web leaves settings out of search.
    setIsWeb(false);
    mockSettingsResults = [
      settingsResult('contact-us', 'Settings support'),
      settingsResult('clear-cache', 'Clear cache'),
    ];
    await searchFor(query);
    expect(getResultOrder()).toEqual(expectedOrder);
  },
);

describe.each([
  ['desktop', true],
  ['mobile', false],
] as const)('contract address search on %s', (_layout, gtMd) => {
  const address = '0x6982508145454Ce325dDbE47a25d4ec3d2311933';
  const tokenOn = (network: string, liquidity: string, symbol = 'PEPE') =>
    ({
      type: EUniversalSearchType.V2MarketToken,
      payload: { network, address, symbol, liquidity },
    }) as IUniversalSearchV2MarketToken;
  const getListedTokens = () =>
    screen
      .getByTestId(gtMd ? 'token-section' : 'mobile-token-rows')
      .getAttribute('data-token-ids');

  beforeEach(() => {
    mockGtMd = gtMd;
    mockStocks = [
      {
        stockId: 'PEPE',
        symbol: 'PEPE',
        name: 'Pepe',
        logoUrl: '',
        assetType: 'stock',
        currency: 'USD',
      },
    ];
    mockResults = {
      [EUniversalSearchType.Address]: {
        items: [
          {
            type: EUniversalSearchType.Address,
            payload: { name: 'Wallet result' },
          } as unknown as IUniversalSearchAddress,
        ],
      },
      [EUniversalSearchType.V2MarketToken]: {
        items: [
          tokenOn('evm--1', '10'),
          tokenOn('evm--8453', '500'),
          tokenOn('evm--56', '--', ''),
        ],
      },
    };
  });

  it.each([undefined, 'market'] as const)(
    'leads with the most liquid token, then the other named ones (initialTab=%s)',
    async (initialTab) => {
      await searchFor(address.toLowerCase(), { initialTab });
      // A card on mobile, the first row of the table on desktop.
      expect(getResultOrder()).toEqual([
        ...(gtMd ? [] : ['card evm--8453']),
        'tokens',
        'Wallet result',
      ]);
      expect(getListedTokens()).toBe(
        [...(gtMd ? [`evm--8453_${address}`] : []), `evm--1_${address}`].join(),
      );
      if (gtMd) {
        expect(screen.getByTestId('token-section').dataset.trade).toBe('true');
      }
      // Neither changes the logged results.
      expect(mockUniversalSearchQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          exposedTypes: expect.stringContaining('market:3'),
        }),
      );
    },
  );

  it('gives no preview row to blank records or to the card', async () => {
    const blanks = ['1', '2', '3', '4', '5'].map((id) =>
      tokenOn(`evm--${id}`, '--', ''),
    );
    mockResults[EUniversalSearchType.V2MarketToken] = {
      items: [...blanks, tokenOn('evm--10', '3'), tokenOn('evm--8453', '500')],
    };
    await searchFor(address);
    expect(getListedTokens()).toBe(
      [...(gtMd ? [`evm--8453_${address}`] : []), `evm--10_${address}`].join(),
    );
    expect(screen.queryByText('show more tokens')).toBeNull();
  });

  it('leaves the tokens out when every match is a blank record', async () => {
    mockResults[EUniversalSearchType.V2MarketToken] = {
      items: [tokenOn('evm--1', '--', ''), tokenOn('evm--56', '--', '')],
    };
    await searchFor(address);
    expect(getResultOrder()).toEqual(['Wallet result']);
  });

  it('keeps the usual order and rows for a name search', async () => {
    await searchFor('PEPE');
    expect(getResultOrder()).toEqual(['Wallet result', 'tokens']);
    expect(getListedTokens()).toBe(
      `evm--1_${address},evm--8453_${address},evm--56_${address}`,
    );
    if (gtMd) {
      expect(screen.getByTestId('token-section').dataset.trade).toBe('false');
    }
  });

  it('turns the card into the first table row on a wide native list', async () => {
    setIsNative(true);
    await searchFor(address);
    const layout = screen.getByTestId('search-body-layout');
    for (const width of [767, 768, 767]) {
      mockBodyWidth = width;
      fireEvent.click(layout);
      const isWide = width >= 768;
      expect(screen.queryByTestId('token-card') !== null).toBe(!isWide);
      const rows = screen.getByTestId('mobile-token-rows').dataset;
      expect(rows.tableLayout).toBe(String(isWide));
      expect(rows.trade).toBe('true');
      expect(rows.tokenIds).toBe(
        [
          ...(isWide ? [`evm--8453_${address}`] : []),
          `evm--1_${address}`,
        ].join(),
      );
    }
  });

  const openTokensTab = () =>
    fireEvent.click(
      screen.getByRole('button', {
        name: ETranslations.global_universal_search_tabs_tokens,
      }),
    );
  // The Tokens tab as [the card's network, the rows, whether rows can trade].
  const getTokensTab = () => {
    const { tokenIds, trade } = screen.getByTestId('tokens-tab').dataset;
    return [
      screen.queryByTestId('token-card')?.textContent,
      tokenIds?.replaceAll(`_${address}`, ''),
      trade,
    ];
  };

  it('lists the tokens in the Tokens tab like in All', async () => {
    await searchFor(address);
    openTokensTab();
    expect(getTokensTab()).toEqual(
      gtMd
        ? [undefined, 'evm--8453,evm--1', 'true']
        : ['evm--8453', 'evm--1', 'false'],
    );
  });

  it('shows a lone token once in the Tokens tab', async () => {
    mockResults[EUniversalSearchType.V2MarketToken] = {
      items: [tokenOn('evm--1', '10')],
    };
    await searchFor(address);
    openTokensTab();
    expect(getTokensTab()).toEqual(
      gtMd ? [undefined, 'evm--1', 'true'] : ['evm--1', '', 'false'],
    );
    expect(screen.queryByText(ETranslations.global_no_results)).toBeNull();
  });

  it.each([
    ['a name search', 'PEPE', 'PEPE'],
    ['blank records alone', address, ''],
  ])('keeps the Tokens tab as it was for %s', async (_name, query, symbol) => {
    mockResults[EUniversalSearchType.V2MarketToken] = {
      items: [tokenOn('evm--1', '10', symbol), tokenOn('evm--56', '500', '')],
    };
    await searchFor(query);
    openTokensTab();
    expect(getTokensTab()).toEqual([undefined, 'evm--1,evm--56', 'false']);
  });

  it('turns the Tokens tab card into the first table row on a wide native list', async () => {
    setIsNative(true);
    await searchFor(address);
    openTokensTab();
    for (const width of [767, 768, 767]) {
      mockBodyWidth = width;
      fireEvent.click(screen.getByTestId('search-body-layout'));
      expect(getTokensTab()).toEqual(
        width >= 768
          ? [undefined, 'evm--8453,evm--1', 'true']
          : ['evm--8453', 'evm--1', 'false'],
      );
    }
  });

  it('shows no card in a DApp-only search', async () => {
    mockResults = {};
    await searchFor(address, { filterTypes: [EUniversalSearchType.Dapp] });
    expect(getResultOrder()).toEqual([]);
  });
});

describe('look up by address', () => {
  // secp256k1 private key 1: public, and the shape of an Aptos address.
  const HEX = `0x${'0'.repeat(63)}1`;
  const found = {
    type: EUniversalSearchType.Address,
    payload: { name: 'Found' },
  } as unknown as IUniversalSearchAddress;
  const row = () =>
    screen.queryByRole<HTMLButtonElement>('button', { name: /^look up / });
  const press = async () => {
    await searchFor(HEX);
    fireEvent.click(row()!);
  };
  beforeEach(() => {
    mockLookUp.mockReset();
    mockToastError.mockReset();
  });

  it.each([HEX, HEX.slice(2), ` 0X${'A'.repeat(64)} `])(
    'offers the row for %s and sends nothing before a press',
    async (text) => {
      await searchFor(text);
      expect(row()?.textContent).toBe(`look up ${text.trim()}`);
      expect(mockLookUp).not.toHaveBeenCalled();
    },
  );

  it.each([`${HEX} note`, `key=${HEX}`, HEX.slice(0, -1)])(
    'offers no row for %s',
    async (text) => {
      await searchFor(text);
      expect(row()).toBeNull();
      expect(screen.queryByText(ETranslations.global_no_results)).toBeTruthy();
    },
  );

  it.each([HEX, HEX.slice(2)])(
    'offers the web search of %s below the lookup row, with that text',
    async (text) => {
      await searchFor(text);
      const webSearch = screen.getByTestId('web-search-row');
      expect(webSearch.textContent).toBe(
        `${ETranslations.explore_search_placeholder} "${text}"`,
      );
      expect(webSearch.dataset.text).toBe(text);
      expect(row()?.compareDocumentPosition(webSearch)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    },
  );

  it('offers no web search when the search leaves dApps out', async () => {
    await searchFor(HEX, { filterTypes: [EUniversalSearchType.Address] });
    expect(row()).toBeTruthy();
    expect(screen.queryByTestId('web-search-row')).toBeNull();
  });

  it('offers no row when an account on the device has the address', async () => {
    mockResults = { [EUniversalSearchType.Address]: { items: [found] } };
    await searchFor(HEX);
    expect(getResultOrder()).toEqual(['Found']);
    expect(row()).toBeNull();
  });

  it('shows what the check of a press finds', async () => {
    mockLookUp.mockResolvedValue({ items: [found] });
    await press();
    await waitFor(() => expect(getResultOrder()).toEqual(['Found']));
    expect(mockLookUp.mock.calls).toEqual([
      [{ input: HEX, networkId: undefined, isHex64AddressLookup: true }],
    ]);
    expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1);
  });

  it('keeps the line about a private key above the accounts of a press, and only there', async () => {
    const line = () => screen.queryByText('may be a private key');
    mockLookUp.mockResolvedValue({ items: [found] });
    await press();
    await waitFor(() => expect(getResultOrder()).toEqual(['Found']));
    expect(
      line()?.compareDocumentPosition(screen.getByTestId('result-row')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // The rows of a search for other text come without the line.
    mockResults = { [EUniversalSearchType.Address]: { items: [found] } };
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: `${HEX.slice(0, -1)}2` },
    });
    await waitFor(() =>
      expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(2),
    );
    expect(getResultOrder()).toEqual(['Found']);
    expect(line()).toBeNull();
  });

  it('prints nothing with the text while it is typed and after a press', async () => {
    const written: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (method) =>
        jest.spyOn(console, method).mockImplementation((...args) => {
          written.push(args);
        }),
    );
    mockLookUp.mockResolvedValue({ items: [found] });
    await press();
    await waitFor(() => expect(getResultOrder()).toEqual(['Found']));
    spies.forEach((spy) => spy.mockRestore());
    // Objects are read in full, and errors by their message.
    expect(
      [JSON.stringify(written), ...written.flat().map(String)].join('\n'),
    ).not.toContain(HEX.slice(2));
  });

  it('shows the empty state when a press finds nothing', async () => {
    mockLookUp.mockResolvedValue({ items: [] });
    await press();
    await screen.findByText(ETranslations.global_no_results);
    expect(row()).toBeNull();
  });

  it('shows one error and the row again when the check fails', async () => {
    // An error the shared layer would show a toast of its own for.
    const error = Object.assign(new Error('chunk'), { autoToast: true });
    mockLookUp.mockRejectedValue(error);
    await press();
    expect(row()?.disabled).toBe(true);
    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    // The check runs on the device: the toast names no network request.
    expect(mockToastError).toHaveBeenCalledWith({
      title: ETranslations.token_selector_search_failed__title,
    });
    expect(row()?.disabled).toBe(false);
    expect(error.autoToast).toBe(false);
  });

  it('shows no error for a check that fails after the search is closed', async () => {
    let fail = (_: Error) => {};
    mockLookUp.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await press();
    cleanup();
    await act(async () => fail(new Error('chunk')));
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('drops a late answer and starts changed text without a lookup', async () => {
    let answer = (_: unknown) => {};
    mockLookUp.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await press();
    const changed = `${HEX.slice(0, -1)}2`;
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: changed },
    });
    await waitFor(() => expect(row()?.disabled).toBe(false));
    await act(async () => answer({ items: [found] }));
    expect(row()?.textContent).toBe(`look up ${changed}`);
    expect(getResultOrder()).toEqual([]);
  });
});
