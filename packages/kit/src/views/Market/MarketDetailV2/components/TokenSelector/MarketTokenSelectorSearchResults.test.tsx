/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import {
  MarketTokenSelectorSearchResults,
  TokenTabList,
} from './MarketTokenSelectorSearchResults';

import type { IMarketSearchResultToken } from './MarketTokenSelectorSearchResults';

const mockStockPress = jest.fn();
const mockMarketPress = jest.fn();
const mockRefresh = jest.fn();
const mockLoadMore = jest.fn(() => Promise.resolve());
type IMockStockSelectorResult = {
  isRevalidatingFirstPage: boolean;
  items: IMarketStockPublicItem[];
  isLoading: boolean;
  isError: boolean;
  isLoadingMore: boolean;
  isLoadMoreError: boolean;
  canLoadMore: boolean;
  loadMore: () => Promise<void>;
  refresh: () => void;
};
const mockUseMarketStockSelectorList = jest.fn<
  IMockStockSelectorResult,
  [{ query: string; searchOnly?: boolean }]
>();

const createStock = (stockId: string): IMarketStockPublicItem => ({
  stockId,
  symbol: stockId,
  name: stockId,
  logoUrl: '',
  assetType: 'stock',
  currency: 'USD',
});

const defaultStockResult = {
  isRevalidatingFirstPage: false,
  items: [createStock('AAPL')],
  isLoading: false,
  isError: false,
  isLoadingMore: false,
  isLoadMoreError: false,
  canLoadMore: false,
  loadMore: mockLoadMore,
  refresh: mockRefresh,
};

// The tab bar is `TabBar` underneath (covered by its own test); a plain
// row of buttons keeps these tests on the selector's own logic.
jest.mock('./selectorTabBar', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  return {
    SelectorTabBar: ({
      tabs,
      onChange,
      testIDPrefix,
    }: {
      tabs: { id: string; label: string }[];
      onChange: (tabId: string) => void;
      testIDPrefix: string;
    }) =>
      ReactModule.createElement(
        'div',
        null,
        tabs.map((tab) =>
          ReactModule.createElement(
            'button',
            {
              key: tab.id,
              type: 'button',
              'data-testid': `${testIDPrefix}${tab.id}`,
              onClick: () => onChange(tab.id),
            },
            tab.label,
          ),
        ),
      ),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) =>
    onPress ? (
      <button data-testid={testID} type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Badge: Object.assign(Container, { Text: Container }),
    ListView: ({
      data,
      renderItem,
      ListHeaderComponent,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown }) => ReactNode;
      ListHeaderComponent?: ReactNode;
    }) => (
      <div>
        {ListHeaderComponent}
        {data.map((item) => renderItem({ item }))}
      </div>
    ),
    Stack: Container,
    Skeleton: () => <div data-testid="skeleton" />,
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
    Empty: ({ title }: { title?: string }) => (
      <div data-testid="empty">{title}</div>
    ),
    ScrollView: ({
      children,
      onScroll,
    }: {
      children?: ReactNode;
      onScroll?: (event: unknown) => void;
    }) => (
      <div>
        {children}
        {/* Fires a scroll that reaches the end of the content. */}
        <button
          data-testid="scroll-to-end"
          aria-label="scroll to end"
          type="button"
          onClick={() =>
            onScroll?.({
              nativeEvent: {
                contentOffset: { y: 1000 },
                layoutMeasurement: { height: 500 },
                contentSize: { height: 1500 },
              },
            })
          }
        />
      </div>
    ),
    SizableText: Container,
    Spinner: () => <div data-testid="spinner" />,
    Table: ({
      dataSource,
      onRow,
    }: {
      dataSource: Array<{ id?: string; stockId?: string }>;
      onRow: (item: { id?: string; stockId?: string }) => {
        onPress: () => void;
      };
    }) => (
      <div>
        {dataSource.map((item) => {
          const id = item.stockId ?? item.id ?? '';
          return (
            <button
              key={id}
              data-testid={`search-row-${id}`}
              type="button"
              onClick={onRow(item).onPress}
            >
              {id}
            </button>
          );
        })}
      </div>
    ),
    Icon: () => null,
    // Forwards press props so a pressable row, like Show more, can be clicked.
    XStack: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div data-testid={testID} onClick={onPress}>
        {children}
      </div>
    ),
    YStack: Container,
  };
});

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/useMarketStockColumns',
  () => ({ useMarketStockColumns: () => [] }),
);
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/MarketStockStar',
  () => ({ MarketStockStar: () => null }),
);
jest.mock('./selectorTable', () => ({
  SelectorTableHeader: ({
    cells,
    nameColumnWidth,
  }: {
    cells: { key: string }[];
    nameColumnWidth: number;
  }) => (
    <span data-testid="table-header" data-name-width={nameColumnWidth}>
      {cells.map(({ key }) => key).join()}
    </span>
  ),
  SelectorPriceChangeCell: () => null,
  SelectorAmountCell: () => null,
  getNextSelectorSortOrder: () => undefined,
  sortSelectorRows: (rows: unknown[]) => rows,
  StockLoadMoreFooter: ({
    isLoadMoreError,
    onRetry,
    testID,
  }: {
    isLoadMoreError: boolean;
    onRetry: () => void;
    testID: string;
  }) =>
    isLoadMoreError ? (
      <button
        data-testid={testID}
        aria-label="retry"
        type="button"
        onClick={onRetry}
      />
    ) : null,
}));
// Rows render as plain buttons so the tests can press them by id.
jest.mock('./MarketTokenSelectorRow', () => ({
  MarketTokenSelectorRow: ({
    item,
    onPress,
    nameColumnWidth,
    showTradeButton,
  }: {
    item: { id: string };
    onPress: (item: { id: string }) => void;
    nameColumnWidth: number;
    showTradeButton?: boolean;
  }) => (
    <button
      data-testid={`search-row-${item.id}`}
      data-name-width={nameColumnWidth}
      data-trade={String(Boolean(showTradeButton))}
      type="button"
      onClick={() => onPress(item)}
    >
      {item.id}
    </button>
  ),
}));
jest.mock('./useMarketStockSelectorList', () => ({
  useMarketStockSelectorList: (options: { query: string }) =>
    mockUseMarketStockSelectorList(options),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [{ data: [] }],
}));

const marketItem = {
  name: 'AAPL xStock',
  price: '100',
  symbol: 'AAPLx',
  address: '0xaapl',
  network: 'evm--1',
  logoUrl: '',
  isNative: false,
  decimals: 18,
  liquidity: '1000',
  volume_24h: '500',
  networkLogoURI: '',
};

it.each([
  [undefined, 'liquidity,priceChange,marketCap,turnover'],
  [true, 'liquidity,priceChange,marketCap,turnover,trade'],
])(
  'keeps the Tokens tab header over its rows with showTradeButton=%s',
  (showTradeButton, columns) => {
    render(
      <TokenTabList
        items={[{ id: 'pepe' } as IMarketSearchResultToken]}
        onPress={jest.fn()}
        showTradeButton={showTradeButton}
      />,
    );
    const header = screen.getByTestId('table-header');
    const row = screen.getByTestId('search-row-pepe');
    expect(header.textContent).toBe(columns);
    expect(row.dataset.trade).toBe(String(Boolean(showTradeButton)));
    expect(row.dataset.nameWidth).toBe(header.dataset.nameWidth);
  },
);

describe('MarketTokenSelectorSearchResults', () => {
  beforeEach(() => {
    mockStockPress.mockReset();
    mockMarketPress.mockReset();
    mockRefresh.mockReset();
    mockLoadMore.mockClear();
    mockUseMarketStockSelectorList.mockReset();
    mockUseMarketStockSelectorList.mockReturnValue(defaultStockResult);
  });

  it('shows token and stock tabs with separate navigation identities', () => {
    render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(
      screen.getByTestId('market-token-selector-search-tab-all'),
    ).toBeTruthy();
    expect(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    ).toBeTruthy();
    expect(
      screen.getByTestId('market-token-selector-search-tab-tokens'),
    ).toBeTruthy();
    expect(
      screen.queryByTestId('market-token-selector-search-tab-watchlist'),
    ).toBeNull();
    expect(screen.getByTestId('market-stock-selector-row-AAPL')).toBeTruthy();
    expect(mockUseMarketStockSelectorList).toHaveBeenCalledWith({
      query: 'aapl',
      searchOnly: true,
    });

    fireEvent.click(screen.getByTestId('search-row-evm--1_0xaapl'));
    expect(mockMarketPress).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'evm--1_0xaapl',
        address: '0xaapl',
        networkId: 'evm--1',
      }),
    );

    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    );
    fireEvent.click(screen.getByTestId('search-row-AAPL'));
    expect(mockStockPress).toHaveBeenCalledWith(defaultStockResult.items[0]);
  });

  it('preserves asset-only search identities through conversion and selection', () => {
    render(
      <MarketTokenSelectorSearchResults
        query="coin"
        marketItems={['bitcoin', 'ethereum'].map((assetId) => ({
          ...marketItem,
          assetId,
          network: '',
          address: '',
        }))}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );
    fireEvent.click(screen.getByTestId('search-row-market_asset_bitcoin'));
    expect(mockMarketPress).toHaveBeenLastCalledWith(
      expect.objectContaining({
        assetId: 'bitcoin',
        address: '',
        networkId: '',
      }),
    );
    fireEvent.click(screen.getByTestId('search-row-market_asset_ethereum'));
    expect(mockMarketPress).toHaveBeenLastCalledWith(
      expect.objectContaining({
        assetId: 'ethereum',
        address: '',
        networkId: '',
      }),
    );
  });

  it('filters stock and token rows and resets to tokens for a new query', () => {
    const { rerender } = render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    );
    expect(screen.getByTestId('search-row-AAPL')).toBeTruthy();
    expect(screen.queryByTestId('search-row-evm--1_0xaapl')).toBeNull();

    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-tokens'),
    );
    expect(screen.queryByTestId('search-row-AAPL')).toBeNull();
    expect(screen.getByTestId('search-row-evm--1_0xaapl')).toBeTruthy();

    rerender(
      <MarketTokenSelectorSearchResults
        query="apple"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );
    expect(screen.getByTestId('market-stock-selector-row-AAPL')).toBeTruthy();
    expect(screen.getByTestId('search-row-evm--1_0xaapl')).toBeTruthy();
  });

  it('keeps market results available when stock search fails', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      items: [],
      isError: true,
    });

    render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(screen.getByTestId('search-row-evm--1_0xaapl')).toBeTruthy();
    expect(
      screen.queryByTestId('market-token-selector-search-tab-stocks'),
    ).toBeNull();
  });

  it('expands a stock section without mixing token rows', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      items: ['AAPL', 'MSFT', 'NVDA', 'TSLA'].map(createStock),
    });

    render(
      <MarketTokenSelectorSearchResults
        query="stock"
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    );
    expect(screen.getByTestId('search-row-TSLA')).toBeTruthy();
    expect(screen.queryByTestId('search-row-evm--1_0xaapl')).toBeNull();
  });

  it('renders the Stocks tab with the shared stock table and its paging', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      canLoadMore: true,
    });
    render(
      <MarketTokenSelectorSearchResults
        query="stock"
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );
    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    );
    fireEvent.click(screen.getByTestId('search-row-AAPL'));
    expect(mockStockPress).toHaveBeenCalledWith(defaultStockResult.items[0]);
  });

  it('lists every token on All when tokens are the only section', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      items: [],
    });
    const tokens = ['1', '2', '3', '4'].map((suffix) => ({
      ...marketItem,
      address: `0x${suffix}`,
      symbol: `BTC${suffix}`,
    }));

    render(
      <MarketTokenSelectorSearchResults
        query="btc"
        marketItems={tokens}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(
      screen.queryByTestId('market-token-selector-search-tab-stocks'),
    ).toBeNull();
    expect(screen.getByTestId('search-row-evm--1_0x4')).toBeTruthy();
    expect(
      screen.queryByTestId('market-token-selector-market-search-show-more'),
    ).toBeNull();
  });

  it('previews five per section and jumps to the tab on Show more', () => {
    const tokens = ['1', '2', '3', '4', '5', '6'].map((suffix) => ({
      ...marketItem,
      address: `0x${suffix}`,
      symbol: `BTC${suffix}`,
    }));

    render(
      <MarketTokenSelectorSearchResults
        query="btc"
        marketItems={tokens}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(screen.getByTestId('search-row-evm--1_0x5')).toBeTruthy();
    expect(screen.queryByTestId('search-row-evm--1_0x6')).toBeNull();
    fireEvent.click(
      screen.getByTestId('market-token-selector-market-search-show-more'),
    );
    expect(screen.getByTestId('search-row-evm--1_0x6')).toBeTruthy();
    expect(screen.queryByTestId('market-stock-selector-row-AAPL')).toBeNull();
  });

  it('hides the Tokens tab when only stocks match', () => {
    render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(
      screen.queryByTestId('market-token-selector-search-tab-tokens'),
    ).toBeNull();
    expect(
      screen.getByTestId('market-token-selector-search-tab-stocks'),
    ).toBeTruthy();
  });

  it('keeps a bare stock listing out of the Tokens list', () => {
    render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[
          marketItem,
          {
            ...marketItem,
            name: 'Apple',
            symbol: 'AAPL',
            address: '',
            network: '',
            stockId: 'AAPL',
          },
        ]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    fireEvent.click(
      screen.getByTestId('market-token-selector-search-tab-tokens'),
    );
    expect(screen.getByTestId('search-row-evm--1_0xaapl')).toBeTruthy();
    expect(screen.queryByTestId('search-row-AAPL')).toBeNull();
  });

  it('asks the stock hook for search-only results', () => {
    render(
      <MarketTokenSelectorSearchResults
        query="   "
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(mockUseMarketStockSelectorList).toHaveBeenCalledWith({
      query: '   ',
      searchOnly: true,
    });
  });

  it('shows one skeleton for the whole area until both searches answer', () => {
    const { rerender } = render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[]}
        isMarketLoading
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('market-stock-selector-row-AAPL')).toBeNull();
    expect(
      screen.queryByTestId('market-token-selector-search-tab-stocks'),
    ).toBeNull();

    rerender(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );
    expect(screen.queryByTestId('skeleton')).toBeNull();
    expect(screen.getByTestId('market-stock-selector-row-AAPL')).toBeTruthy();
    expect(screen.getByTestId('search-row-evm--1_0xaapl')).toBeTruthy();
  });

  it('loads the next stock page as All scrolls when stocks are the only section', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      canLoadMore: true,
    });
    const { rerender } = render(
      <MarketTokenSelectorSearchResults
        query="stock"
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    fireEvent.click(screen.getByTestId('scroll-to-end'));
    expect(mockLoadMore).toHaveBeenCalledTimes(1);

    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      canLoadMore: true,
      isLoadMoreError: true,
    });
    rerender(
      <MarketTokenSelectorSearchResults
        query="stock"
        marketItems={[]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );
    fireEvent.click(
      screen.getByTestId('market-token-selector-stock-search-load-more-retry'),
    );
    expect(mockLoadMore).toHaveBeenCalledTimes(2);
  });

  it('does not page stocks from All when tokens share the tab', () => {
    mockUseMarketStockSelectorList.mockReturnValue({
      ...defaultStockResult,
      canLoadMore: true,
    });
    render(
      <MarketTokenSelectorSearchResults
        query="aapl"
        marketItems={[marketItem]}
        onStockPress={mockStockPress}
        onMarketPress={mockMarketPress}
      />,
    );

    fireEvent.click(screen.getByTestId('scroll-to-end'));
    expect(mockLoadMore).not.toHaveBeenCalled();
  });
});
