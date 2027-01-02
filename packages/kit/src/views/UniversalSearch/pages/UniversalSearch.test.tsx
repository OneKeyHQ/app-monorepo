/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';
import type {
  IUniversalSearchBatchResult,
  IUniversalSearchPerp,
  IUniversalSearchResultItem,
  IUniversalSearchV2MarketToken,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchTestIDs } from '../testIDs';

import { UniversalSearch } from './UniversalSearch';

let mockWatchlistItems: IMarketWatchListItemV2[] = [];
let mockResults: IUniversalSearchBatchResult = {};
let mockStocks: IMarketStockPublicItem[] = [];
type IMockSearchParams = {
  input: string;
  isLocalOnly?: boolean;
  isExplicitLookup?: boolean;
};
const mockSearch = jest.fn(async (_params: IMockSearchParams) => mockResults);
const mockStockQuery = jest.fn<void, [string]>();
const mockUniversalSearchQuery = jest.fn<void, unknown[]>();
const mockHelpCenterSearch = jest.fn<
  Promise<{ items: IUniversalSearchResultItem[] }>,
  [{ input: string }]
>(async () => ({ items: [] }));
const mockFetchAssetDetail = jest.fn<
  Promise<unknown>,
  [{ assetId: string; autoHandleError: boolean }]
>();
let mockRecentText = '';
let mockGtMd = true;
let mockIsNative = false;
let mockBodyWidth = 0;
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockEmptyTokens = {
  tokens: [],
  entries: [],
  itemByTokenId: new Map<string, IUniversalSearchV2MarketToken>(),
};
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

let mockUseRealDebounce = false;
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('use-debounce', () => ({
  useDebouncedCallback: (
    callback: (...args: unknown[]) => unknown,
    wait?: number,
  ) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const callbackRef = React.useRef(callback);
    callbackRef.current = callback;
    const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    return React.useMemo(() => {
      const fn = (...args: unknown[]) => {
        if (!mockUseRealDebounce) {
          return callbackRef.current(...args);
        }
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
        }
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          void callbackRef.current(...args);
        }, wait ?? 0);
        return undefined;
      };
      fn.cancel = () => {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      };
      return fn;
    }, [wait]);
  },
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
      value,
      onChangeText,
      onSearchTextChange,
    }: {
      value: string;
      onChangeText: (value: string) => void;
      onSearchTextChange: (value: string) => void;
    }) => {
      const { useImeCompositionLock } = jest.requireActual<
        typeof import('@onekeyhq/shared/src/utils/imeUtils')
      >('@onekeyhq/shared/src/utils/imeUtils');
      const compositionLock = useImeCompositionLock();
      return (
        <input
          aria-label="Search"
          value={value}
          onCompositionStart={() => {
            compositionLock.start();
          }}
          onChange={(event) => {
            onChangeText(event.target.value);
            if (!mockIsNative && compositionLock.isComposing()) {
              return;
            }
            // Like the native search bar, which drops the spaces of an IME.
            onSearchTextChange(event.target.value.replaceAll('\u2006', ''));
          }}
          onCompositionEnd={(event) => {
            compositionLock.end();
            onSearchTextChange((event.target as HTMLInputElement).value);
          }}
        />
      );
    },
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
      ListHeaderComponent,
      ListEmptyComponent,
      ListFooterComponent,
    }: {
      sections: { data: IUniversalSearchResultItem[] }[];
      renderItem: (info: { item: IUniversalSearchResultItem }) => ReactNode;
      ListHeaderComponent?: ReactNode;
      ListEmptyComponent?: ReactNode;
      ListFooterComponent?: ReactNode;
    }) => (
      <div data-testid="results">
        {ListHeaderComponent}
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
      universalSearch: (params: IMockSearchParams) => mockSearch(params),
      universalSearchOfHelpCenter: (params: { input: string }) =>
        mockHelpCenterSearch(params),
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
jest.mock('../../../components/ListItem', () => ({
  ListItem: ({
    title,
    testID,
    onPress,
  }: {
    title?: string;
    testID?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
    </button>
  ),
}));
jest.mock('../../Home/components/HomeTokenListProvider', () => ({}));
jest.mock('../../Market/MarketWatchListProviderMirror', () => ({}));
jest.mock('../../Market/MarketWatchListProviderMirrorV2', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({}),
);
jest.mock('./UniversalSearchProviderMirror', () => ({}));
jest.mock('./components/RecentSearched', () => ({
  RecentSearched: ({
    onSearchTextFill,
  }: {
    onSearchTextFill: (text: string) => void;
  }) => (
    <button
      type="button"
      data-testid="recent-search"
      onClick={() => onSearchTextFill(mockRecentText)}
    >
      Recent
    </button>
  ),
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
  useSettingsSearch: () => () => [],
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
  };
});
jest.mock('../components/UniversalSearchMarketResults', () => ({
  useUniversalSearchSelectorTokens: () => mockEmptyTokens,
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
    MarketSearchTokenSection: () => null,
    SearchResultsSkeleton: () => <div data-testid="search-results-skeleton" />,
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
      tableLayout,
    }: {
      tableLayout?: boolean;
    }) => (
      <div
        data-testid="mobile-token-rows"
        data-table-layout={String(tableLayout)}
      />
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
    useMarketStockSelectorList: ({ query }: { query: string }) => {
      if (query) mockStockQuery(query);
      return { ...mockStockResult, items: query ? mockStocks : [] };
    },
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
    isWeb: true,
    isWebDappMode: false,
    get isNative() {
      return mockIsNative;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({ profile: { kind: 'normal' } }),
  },
}));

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
  mockUseRealDebounce = false;
  mockGtMd = true;
  mockIsNative = false;
  mockBodyWidth = 0;
  mockWatchlistItems = [];
  mockStocks = [];
  mockResults = {};
  mockSearch.mockClear();
  mockSearch.mockImplementation(async () => mockResults);
  mockHelpCenterSearch.mockReset();
  mockHelpCenterSearch.mockImplementation(async () => ({ items: [] }));
  mockUniversalSearchQuery.mockClear();
  mockStockQuery.mockClear();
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
  mockIsNative = true;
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

describe('search text', () => {
  // Public test vectors: BIP39 reference phrases and private key 1.
  // cspell:ignore abierto
  const PHRASE =
    'legal winner thank year wave sausage worth useful legal winner thank yellow';
  const HEX_32 = `0x${'0'.repeat(63)}1`;
  const unsearchable = [
    PHRASE,
    PHRASE.toUpperCase().split(' ').join(', '),
    PHRASE.split(' ').slice(0, 11).join(' '),
    PHRASE.replace('sausage', 'sausge'),
    PHRASE.replace('sausage', 'sausagge').replace('useful', 'usefull'),
    PHRASE.split(' ')
      .map((word, index) => `${index + 1}. ${word}`)
      .join(' '),
    `${'的 '.repeat(11)}在`,
    Array.from({ length: 5 }, () => 'apple').join('\u2006'),
    `${'ábaco '.repeat(11)}abierto`,
    `privateKey:${HEX_32}`,
    `private key ${HEX_32}`,
    `privateKey:${'4'.repeat(87)}`,
    `${'abandon '.repeat(23)}art`,
    'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
    `xprv${'9s21ZrQH'.repeat(13)}`,
  ];
  let consoleOutput: jest.SpyInstance[] = [];

  beforeEach(() => {
    consoleOutput = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (method) => jest.spyOn(console, method).mockImplementation(() => {}),
    );
  });

  afterEach(() => {
    consoleOutput.forEach((spy) => spy.mockRestore());
  });

  const type = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value },
    });
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

  const expectNoConsoleOutput = () =>
    consoleOutput.forEach((spy) => expect(spy).not.toHaveBeenCalled());

  const expectNothingSent = () => {
    expect(mockSearch).not.toHaveBeenCalled();
    expect(mockHelpCenterSearch).not.toHaveBeenCalled();
    expect(mockStockQuery).not.toHaveBeenCalled();
    expect(mockUniversalSearchQuery).not.toHaveBeenCalled();
    expectNoConsoleOutput();
  };

  it.each(unsearchable)(
    'shows no results and sends nothing for %j',
    async (text) => {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      type(text);
      await settle();
      expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
      expectNothingSent();
    },
  );

  it('checks the text again when the search bar drops the spaces of an IME', async () => {
    render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
    // Searchable with the spaces, but not without them.
    type(
      'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'
        .match(/.{4}/g)
        ?.join('\u2006') ?? '',
    );
    await settle();
    expectNothingSent();
  });

  it('sends nothing for such text from a recent search', async () => {
    mockRecentText = PHRASE.split(' ').join('\n');
    render(
      <UniversalSearch
        source={EUniversalSearchSource.Unknown}
        filterTypes={[EUniversalSearchType.Dapp]}
      />,
    );
    fireEvent.click(screen.getByTestId('recent-search'));
    await settle();
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    expectNothingSent();
  });

  it('drops the results of the text before it and searches the next text', async () => {
    mockHelpCenterSearch.mockImplementation(async () => ({
      items: [helpCenterArticle],
    }));
    render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
    type('backup');
    await waitFor(() =>
      expect(screen.getByText('Backup article')).toBeTruthy(),
    );
    type(PHRASE);
    await settle();
    expect(screen.queryByText('Backup article')).toBeNull();
    type('backup again');
    await waitFor(() =>
      expect(screen.getByText('Backup article')).toBeTruthy(),
    );
    expect(mockHelpCenterSearch.mock.calls).toEqual([
      [{ input: 'backup' }],
      [{ input: 'backup again' }],
    ]);
  });

  it('does not show a response that arrives after such text', async () => {
    const responses: (() => void)[] = [];
    const later = <T,>(value: T) =>
      new Promise<T>((resolve) => {
        responses.push(() => resolve(value));
      });
    mockSearch.mockImplementation(() =>
      later({
        [EUniversalSearchType.Perp]: {
          items: [
            {
              type: EUniversalSearchType.Perp,
              payload: { assetType: 'perps', name: 'UNI perp' },
            } as IUniversalSearchPerp,
          ],
        },
      }),
    );
    mockHelpCenterSearch.mockImplementation(() =>
      later({ items: [helpCenterArticle] }),
    );
    render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
    type('uniswap');
    await settle();
    expect(responses.length).toBeGreaterThan(1);
    const sentBefore = mockSearch.mock.calls.length;

    type(PHRASE);
    responses.splice(0).forEach((respond) => respond());
    await settle();

    expect(responses).toEqual([]);
    expect(mockSearch).toHaveBeenCalledTimes(sentBefore);
    expect(screen.queryByText('UNI perp')).toBeNull();
    expect(screen.queryByText('Backup article')).toBeNull();
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();
    expect(mockUniversalSearchQuery).not.toHaveBeenCalled();
  });

  it('recovers search and syncs controlled input after Web/Desktop IME compositionend commits valid text following rejected input', async () => {
    mockHelpCenterSearch.mockImplementation(async () => ({
      items: [helpCenterArticle],
    }));
    render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
    const input = screen.getByRole('textbox', { name: 'Search' });
    // Rejected pre-commit composition text sets rejectedRawValueRef.
    fireEvent.change(input, {
      target: { value: 'apple apple apple apple apple' },
    });
    await settle();
    expectNothingSent();
    expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();

    // IME compositionend delivers a new valid committed string directly to
    // onSearchTextChange without another onChangeText call.
    fireEvent.compositionEnd(input, { target: { value: '比特币' } });
    await waitFor(() =>
      expect(screen.getByText('Backup article')).toBeTruthy(),
    );
    expect((input as HTMLInputElement).value).toBe('比特币');
    expect(mockHelpCenterSearch).toHaveBeenCalledWith({ input: '比特币' });
  });

  it('does not revert controlled input when IME composition starts before a previous debounce fires', () => {
    jest.useFakeTimers();
    mockUseRealDebounce = true;
    try {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      const input = screen.getByRole('textbox', { name: 'Search' });

      fireEvent.change(input, { target: { value: 'eth' } });
      act(() => {
        jest.advanceTimersByTime(100);
      });

      // Start IME composition: SearchBar only fires onChangeText while composing.
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'ethbi' } });

      // Advance past the original 500ms debounce window.
      act(() => {
        jest.advanceTimersByTime(500);
      });

      expect((input as HTMLInputElement).value).toBe('ethbi');
      expect(mockSearch).not.toHaveBeenCalled();
      expect(mockHelpCenterSearch).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('resets loading state cleanly when rejected text arrives via compositionend alone', () => {
    jest.useFakeTimers();
    mockUseRealDebounce = true;
    try {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      const input = screen.getByRole('textbox', { name: 'Search' });

      // Enter loading state during active IME composition.
      fireEvent.change(input, { target: { value: 'eth' } });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'ethbi' } });
      expect(screen.getByTestId('search-results-skeleton')).toBeTruthy();

      // Commit rejected text via compositionend alone (no subsequent change).
      fireEvent.compositionEnd(input, {
        target: { value: 'apple apple apple apple apple' },
      });

      expect((input as HTMLInputElement).value).toBe(
        'apple apple apple apple apple',
      );
      expect(screen.queryByTestId('search-results-skeleton')).toBeNull();
      expect(screen.getByText(ETranslations.global_no_results)).toBeTruthy();

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expectNothingSent();
    } finally {
      jest.useRealTimers();
    }
  });

  it('executes search and exits loading when RN-web fires input in the same turn after compositionend', async () => {
    jest.useFakeTimers();
    mockUseRealDebounce = true;
    mockHelpCenterSearch.mockImplementation(async () => ({
      items: [helpCenterArticle],
    }));
    try {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      const input = screen.getByRole('textbox', { name: 'Search' });

      // Start IME composition with pre-commit text "bi".
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'bi' } });
      expect(screen.getByTestId('search-results-skeleton')).toBeTruthy();
      expect(mockSearch).not.toHaveBeenCalled();

      // RN-web order: compositionend commits "币", followed in the same turn
      // by an input/onChangeText event while the Enter guard timer is pending.
      fireEvent.compositionEnd(input, { target: { value: '币' } });
      fireEvent.change(input, { target: { value: '币' } });
      expect((input as HTMLInputElement).value).toBe('币');

      // Advance past debounce and flush async search promises.
      await act(async () => {
        jest.advanceTimersByTime(600);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({ input: '币', isLocalOnly: false }),
      );
      expect(mockHelpCenterSearch).toHaveBeenCalledWith({ input: '币' });
      expect(screen.queryByTestId('search-results-skeleton')).toBeNull();
      expect(screen.getByText('Backup article')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    'usdc',
    'Lido Staked Ether',
    '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    `https://etherscan.io/tx/${HEX_32}`,
    'app.uniswap.org',
    'how to buy bitcoin with credit card',
    '如何备份助记词',
    '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    `${HEX_32}::usdc::USDC`,
    // The service and the stock list send this one nowhere.
    '4'.repeat(87),
  ])('searches %j and logs the query without it', async (text) => {
    render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
    type(text);
    await waitFor(() =>
      expect(mockUniversalSearchQuery).toHaveBeenCalledTimes(1),
    );
    expect(mockSearch).toHaveBeenCalledWith(
      expect.objectContaining({ input: text, isLocalOnly: false }),
    );
    expect(screen.queryByTestId(UniversalSearchTestIDs.lookupBtn)).toBeNull();
    expect(mockHelpCenterSearch).toHaveBeenCalledWith({ input: text });
    expect(mockStockQuery).toHaveBeenCalledWith(text);
    expect(mockUniversalSearchQuery.mock.calls).toEqual([
      [
        {
          source: EUniversalSearchSource.Unknown,
          resultCount: 0,
          exposedTypes: '',
        },
      ],
    ]);
    expectNoConsoleOutput();
  });

  describe('32 bytes in hex', () => {
    const ADDRESS = `0x${'ab'.repeat(32)}`;
    const OTHER_ADDRESS = `0x${'cd'.repeat(32)}`;
    const lookupRow = () =>
      screen.queryByTestId(UniversalSearchTestIDs.lookupBtn);
    // What goes out: the searches that are not limited to the app.
    const lookups = () =>
      mockSearch.mock.calls
        .filter(([{ isLocalOnly }]) => !isLocalOnly)
        .map(([{ input }]) => input);
    const pressLookup = async () => {
      fireEvent.click(screen.getByTestId(UniversalSearchTestIDs.lookupBtn));
      await settle();
    };
    const addressResult = (name: string) => ({
      [EUniversalSearchType.Address]: {
        items: [
          {
            type: EUniversalSearchType.Address,
            payload: { name },
          } as unknown as IUniversalSearchResultItem,
        ],
      },
    });

    beforeEach(() => {
      mockSearch.mockImplementation(async ({ isLocalOnly }) =>
        isLocalOnly ? {} : addressResult('Address row'),
      );
    });

    it.each([HEX_32, HEX_32.slice(2), ADDRESS])(
      'looks %s up when asked',
      async (text) => {
        render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
        type(text);
        await settle();
        expect(mockSearch).toHaveBeenCalled();
        expect(lookups()).toEqual([]);
        expect(lookupRow()?.textContent).toBe(
          ETranslations.history_search_address_or_hash__title,
        );
        expect(screen.queryByText(ETranslations.global_no_results)).toBeNull();
        expect(screen.queryByText('Address row')).toBeNull();

        await pressLookup();
        expect(new Set(lookups())).toEqual(new Set([text]));
        expect(mockSearch).toHaveBeenCalledWith(
          expect.objectContaining({
            input: text,
            isLocalOnly: false,
            isExplicitLookup: true,
          }),
        );
        expect(screen.getByText('Address row')).toBeTruthy();
        expect(lookupRow()).toBeNull();
        expect(JSON.stringify(mockUniversalSearchQuery.mock.calls)).not.toMatch(
          /[0-9a-f]{20}/i,
        );
        expectNoConsoleOutput();
      },
    );

    it('syncs controlled input and shows lookup button when compositionend commits a 32-byte hex after rejected input', async () => {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      const input = screen.getByRole('textbox', { name: 'Search' });
      fireEvent.change(input, {
        target: { value: 'apple apple apple apple apple' },
      });
      await settle();
      expectNothingSent();

      fireEvent.compositionEnd(input, { target: { value: ADDRESS } });
      await settle();
      expect((input as HTMLInputElement).value).toBe(ADDRESS);
      expect(lookups()).toEqual([]);
      expect(lookupRow()?.textContent).toBe(
        ETranslations.history_search_address_or_hash__title,
      );

      await pressLookup();
      expect(new Set(lookups())).toEqual(new Set([ADDRESS]));
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          input: ADDRESS,
          isLocalOnly: false,
          isExplicitLookup: true,
        }),
      );
      expect(screen.getByText('Address row')).toBeTruthy();
      expect(lookupRow()).toBeNull();
    });

    it('offers explicit lookup for token-only search on 0x-prefixed 32-byte hex', async () => {
      render(
        <UniversalSearch
          source={EUniversalSearchSource.Unknown}
          filterTypes={[EUniversalSearchType.V2MarketToken]}
        />,
      );
      type(ADDRESS);
      await settle();
      expect(lookups()).toEqual([]);
      expect(lookupRow()).toBeTruthy();

      await pressLookup();
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          input: ADDRESS,
          isLocalOnly: false,
          isExplicitLookup: true,
        }),
      );
    });

    it('asks again after every change of the text', async () => {
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      type(ADDRESS);
      await settle();
      await pressLookup();
      mockSearch.mockClear();

      for (const text of [OTHER_ADDRESS, ADDRESS, `${ADDRESS} `]) {
        type(text);
        await settle();
        expect(lookupRow()).toBeTruthy();
        expect(screen.queryByText('Address row')).toBeNull();
      }
      expect(mockSearch).toHaveBeenCalled();
      expect(lookups()).toEqual([]);
    });

    it('asks for text from a recent search', async () => {
      mockRecentText = ADDRESS;
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      fireEvent.click(screen.getByTestId('recent-search'));
      await settle();
      expect(lookupRow()).toBeTruthy();
      expect(lookups()).toEqual([]);
      await pressLookup();
      expect(new Set(lookups())).toEqual(new Set([ADDRESS]));
    });

    it('does not show a response that arrives after a change', async () => {
      const responses: (() => void)[] = [];
      mockSearch.mockImplementation(async ({ isLocalOnly }) => {
        if (!isLocalOnly) {
          await new Promise<void>((resolve) => {
            responses.push(resolve);
          });
          return addressResult('Late row');
        }
        return {};
      });
      render(<UniversalSearch source={EUniversalSearchSource.Unknown} />);
      type(ADDRESS);
      await settle();
      await pressLookup();
      expect(responses).toHaveLength(1);

      // Back to the same text, which was not asked for again.
      type(OTHER_ADDRESS);
      type(ADDRESS);
      responses.forEach((respond) => respond());
      await settle();
      expect(screen.queryByText('Late row')).toBeNull();
      expect(lookupRow()).toBeTruthy();
      expect(responses).toHaveLength(1);
    });

    it('offers no lookup where neither addresses nor tokens are searched', async () => {
      render(
        <UniversalSearch
          source={EUniversalSearchSource.Unknown}
          filterTypes={[EUniversalSearchType.Dapp]}
        />,
      );
      type(ADDRESS);
      await settle();
      expect(lookupRow()).toBeNull();
      expect(lookups()).toEqual([]);
    });
  });
});
