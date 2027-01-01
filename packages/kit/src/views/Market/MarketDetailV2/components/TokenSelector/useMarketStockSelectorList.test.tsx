/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type { IMarketStockPublicListResponse } from '@onekeyhq/shared/types/marketV2';

import { buildMarketStockListQueryKey } from '../../../MarketHomeV2/components/MarketStockList/utils';

import { MarketStockSelectorList } from './MarketStockSelectorList';
import { useMarketStockSelectorList } from './useMarketStockSelectorList';

const mockPreloadImages = jest.fn(async () => true);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/useMarketStockColumns',
  () => ({ useMarketStockColumns: () => [] }),
);

jest.mock('@onekeyhq/components', () => ({
  preloadImages: () => mockPreloadImages(),
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Spinner: () => <div data-testid="loading" />,
  Empty: () => <div data-testid="empty" />,
  ListEndIndicator: () => null,
  Table: ({
    dataSource,
    onEndReached,
  }: {
    dataSource: IMarketStockPublicListResponse['items'];
    onEndReached: () => void;
  }) => (
    <div data-testid="stock-table">
      {dataSource.map((item) => (
        <div key={item.stockId}>{item.symbol}</div>
      ))}
      <button type="button" onClick={onEndReached}>
        Load more
      </button>
    </div>
  ),
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  s: (value: number) => value,
  useDeferredPromise: () => ({
    promise: Promise.resolve(null),
    reset: jest.fn(),
    resolve: jest.fn(),
  }),
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketStockList: jest.fn(),
      searchMarketStocks: jest.fn(),
    },
  },
}));

const fetchList = jest.mocked(
  // eslint-disable-next-line @typescript-eslint/unbound-method
  backgroundApiProxy.serviceMarketV2.fetchMarketStockList,
);
const searchStocks = jest.mocked(
  // eslint-disable-next-line @typescript-eslint/unbound-method
  backgroundApiProxy.serviceMarketV2.searchMarketStocks,
);

const createStock = (stockId: string) => ({
  stockId,
  symbol: stockId,
  name: stockId,
  logoUrl: '',
  assetType: 'stock' as const,
  currency: 'USD' as const,
});

const firstPage: IMarketStockPublicListResponse = {
  items: [createStock('AAPL')],
  total: 2,
  nextCursor: 'next',
};
const secondPage: IMarketStockPublicListResponse = {
  items: [createStock('AAPL'), createStock('MSFT')],
  total: 2,
};

function seedHomeStockList(response: IMarketStockPublicListResponse) {
  const queryKey = buildMarketStockListQueryKey({ locale: 'en-US' });
  swrCacheUtils.set(swrKeys.marketHomeStocks(queryKey), {
    queryKey,
    response,
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mockPreloadImages.mockReset().mockResolvedValue(true);
  fetchList.mockReset();
  searchStocks.mockReset();
  swrCacheUtils.clearAll();
});

it('prewarms cold first-page logos before publishing the stock rows', async () => {
  const images = deferred<boolean>();
  mockPreloadImages.mockReturnValue(images.promise);
  const response = {
    items: [
      { ...createStock('COLD'), logoUrl: 'https://example.com/cold.png' },
    ],
    total: 1,
  };
  fetchList.mockResolvedValue(response);
  const { result } = renderHook(() => useMarketStockSelectorList({}));

  await waitFor(() => expect(mockPreloadImages).toHaveBeenCalled());
  expect(result.current.items).toEqual([]);

  await act(async () => images.resolve(true));
  await waitFor(() => expect(result.current.items).toEqual(response.items));
});

it('publishes the first page when image prewarming times out', async () => {
  mockPreloadImages.mockReturnValue(new Promise(() => {}));
  const response = {
    items: [
      { ...createStock('SLOW'), logoUrl: 'https://example.com/slow.png' },
    ],
    total: 1,
  };
  fetchList.mockResolvedValue(response);
  const { result } = renderHook(() => useMarketStockSelectorList({}));

  await waitFor(() => expect(result.current.items).toEqual(response.items));
  expect(result.current.isError).toBe(false);
});

it('reuses the pending image request after the first-page prewarm times out', async () => {
  const images = deferred<boolean>();
  mockPreloadImages.mockReturnValue(images.promise);
  const response = {
    items: [
      { ...createStock('PENDING'), logoUrl: 'https://example.com/pending.png' },
    ],
    total: 1,
  };
  fetchList.mockResolvedValue(response);
  const { result } = renderHook(() => useMarketStockSelectorList({}));

  await waitFor(() => expect(result.current.items).toEqual(response.items));
  expect(mockPreloadImages).toHaveBeenCalledTimes(1);

  await act(async () => images.resolve(true));
  await waitFor(() => expect(result.current.isImagePrewarming).toBe(false));
  expect(mockPreloadImages).toHaveBeenCalledTimes(1);
});

it('retries an expired prewarm without letting its late completion clear the replacement', async () => {
  const oldImages = deferred<boolean>();
  const newImages = deferred<boolean>();
  mockPreloadImages
    .mockReturnValueOnce(oldImages.promise)
    .mockReturnValue(newImages.promise);
  const response = {
    items: [
      { ...createStock('STALLED'), logoUrl: 'https://example.com/stalled.png' },
    ],
    total: 1,
  };
  fetchList.mockResolvedValue(response);
  const first = renderHook(() => useMarketStockSelectorList({}));
  await waitFor(() =>
    expect(first.result.current.items).toEqual(response.items),
  );
  first.unmount();
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 30_001);
  try {
    const second = renderHook(() => useMarketStockSelectorList({}));
    await waitFor(() => expect(mockPreloadImages).toHaveBeenCalledTimes(2));
    await act(async () => oldImages.resolve(false));
    second.unmount();
    const third = renderHook(() => useMarketStockSelectorList({}));
    await waitFor(() => expect(fetchList).toHaveBeenCalledTimes(3));
    expect(mockPreloadImages).toHaveBeenCalledTimes(2);
    await act(async () => newImages.resolve(true));
    third.unmount();
  } finally {
    clock.mockRestore();
  }
});

it('loads selector pages and appends unique stocks', async () => {
  fetchList.mockImplementation(async (params) =>
    params?.cursor ? secondPage : firstPage,
  );

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '  ' }),
  );
  await waitFor(() => expect(result.current.items).toEqual(firstPage.items));
  expect(result.current.canLoadMore).toBe(true);

  await act(async () => result.current.loadMore());

  await waitFor(() =>
    expect(result.current.items.map((item) => item.stockId)).toEqual([
      'AAPL',
      'MSFT',
    ]),
  );
  expect(fetchList).toHaveBeenNthCalledWith(1, { limit: 20 });
  expect(fetchList).toHaveBeenNthCalledWith(2, {
    cursor: 'next',
    limit: 20,
  });
  expect(result.current.canLoadMore).toBe(false);
});

it('does not load the default stock list for whitespace search-only queries', async () => {
  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '  ', searchOnly: true }),
  );

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.items).toEqual([]);
  expect(fetchList).not.toHaveBeenCalled();
  expect(searchStocks).not.toHaveBeenCalled();
});

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;
// 64 bytes, like a transaction signature.
const BASE58_64_BYTES = '4'.repeat(87);

it.each([
  { query: WORD_LIST_TEXT, searchOnly: true },
  { query: WORD_LIST_TEXT, searchOnly: false },
  { query: HEX_32, searchOnly: true },
  { query: BASE58_64_BYTES, searchOnly: true },
])('requests nothing for %j', async (params) => {
  const { result } = renderHook(() => useMarketStockSelectorList(params));

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.items).toEqual([]);
  expect(fetchList).not.toHaveBeenCalled();
  expect(searchStocks).not.toHaveBeenCalled();
});

it('passes the normalized query and cursor to search pages', async () => {
  searchStocks.mockImplementation(async (params) =>
    params.cursor ? secondPage : firstPage,
  );

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '  aapl  ' }),
  );
  await waitFor(() => expect(result.current.items).toEqual(firstPage.items));

  await act(async () => result.current.loadMore());

  await waitFor(() => expect(result.current.items).toHaveLength(2));
  expect(searchStocks).toHaveBeenNthCalledWith(1, {
    query: 'aapl',
    limit: 20,
  });
  expect(searchStocks).toHaveBeenNthCalledWith(2, {
    query: 'aapl',
    cursor: 'next',
    limit: 20,
  });
});

it('starts only one request for concurrent end-reached events', async () => {
  let resolveNextPage: (
    response: IMarketStockPublicListResponse,
  ) => void = () => undefined;
  const nextPage = new Promise<IMarketStockPublicListResponse>((resolve) => {
    resolveNextPage = resolve;
  });
  fetchList.mockImplementation(async (params) =>
    params?.cursor ? nextPage : firstPage,
  );

  const { result } = renderHook(() => useMarketStockSelectorList({}));
  await waitFor(() => expect(result.current.canLoadMore).toBe(true));

  let requests: Promise<void>[] = [];
  act(() => {
    requests = [result.current.loadMore(), result.current.loadMore()];
  });
  expect(
    fetchList.mock.calls.filter(([params]) => params?.cursor),
  ).toHaveLength(1);

  await act(async () => {
    resolveNextPage(secondPage);
    await Promise.all(requests);
  });
});

it.each([
  ['', 'mu'],
  ['mu', 'aapl'],
  ['mu', ''],
])(
  'replaces the table through loading when query changes from %s to %s',
  async (initialQuery, nextQuery) => {
    fetchList.mockResolvedValue(firstPage);
    searchStocks.mockResolvedValue(firstPage);
    const onItemPress = jest.fn();
    const { rerender } = render(
      <MarketStockSelectorList
        query={initialQuery}
        onItemPress={onItemPress}
      />,
    );
    const previousTable = await screen.findByTestId('stock-table');

    let resolveFirstPage: (
      response: IMarketStockPublicListResponse,
    ) => void = () => undefined;
    const pendingPage = new Promise<IMarketStockPublicListResponse>(
      (resolve) => {
        resolveFirstPage = resolve;
      },
    );
    fetchList.mockReturnValue(pendingPage);
    searchStocks.mockReturnValue(pendingPage);
    rerender(
      <MarketStockSelectorList query={nextQuery} onItemPress={onItemPress} />,
    );

    expect(screen.queryByTestId('stock-table')).toBeNull();
    expect(screen.getByTestId('loading')).toBeTruthy();
    expect(previousTable.isConnected).toBe(false);

    await act(async () => {
      resolveFirstPage({ items: [createStock('MU')], total: 1 });
      await pendingPage;
    });
    const nextTable = await screen.findByTestId('stock-table');
    expect(nextTable).not.toBe(previousTable);
    expect(nextTable.textContent).toContain('MU');
    expect(nextTable.textContent).not.toContain('AAPL');
  },
);

it('shows cached home stocks immediately instead of replacing the table with loading', async () => {
  seedHomeStockList(firstPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);
  const onItemPress = jest.fn();
  render(<MarketStockSelectorList query="" onItemPress={onItemPress} />);

  expect(screen.getByTestId('stock-table').textContent).toContain('AAPL');
  expect(screen.queryByTestId('loading')).toBeNull();

  await act(async () => {
    pending.resolve(firstPage);
    await pending.promise;
  });
});

it('replays the selector cache on remount without a loading flash', async () => {
  fetchList.mockResolvedValue(firstPage);
  const onItemPress = jest.fn();
  const { unmount } = render(
    <MarketStockSelectorList query="" onItemPress={onItemPress} />,
  );
  await screen.findByTestId('stock-table');
  unmount();

  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);
  render(<MarketStockSelectorList query="" onItemPress={onItemPress} />);

  expect(screen.getByTestId('stock-table').textContent).toContain('AAPL');
  expect(screen.queryByTestId('loading')).toBeNull();

  await act(async () => {
    pending.resolve(firstPage);
    await pending.promise;
  });
});

it('hydrates the default list from the home stocks cache before the request resolves', async () => {
  seedHomeStockList(firstPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );

  expect(result.current.items).toEqual(firstPage.items);
  expect(result.current.isLoading).toBe(false);

  await act(async () => {
    pending.resolve(firstPage);
    await pending.promise;
  });
});

it('hydrates only the home first page when the cached response has extra pages', () => {
  const queryKey = buildMarketStockListQueryKey({ locale: 'en-US' });
  swrCacheUtils.set(swrKeys.marketHomeStocks(queryKey), {
    queryKey,
    firstPage,
    response: {
      items: [...firstPage.items, createStock('MSFT')],
      total: 2,
    },
    loadedPageCount: 2,
  });
  fetchList.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );

  expect(result.current.items.map((item) => item.stockId)).toEqual(['AAPL']);
  expect(result.current.isLoading).toBe(false);
});

it('rejects an expired stock snapshot on entry', () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now - 6 * 60 * 1000);
  seedHomeStockList(firstPage);
  clock.mockRestore();
  fetchList.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );

  expect(result.current.items).toEqual([]);
  expect(result.current.isLoading).toBe(true);
});

it('keeps cached rows when remote revalidation fails', async () => {
  seedHomeStockList(firstPage);
  fetchList.mockRejectedValue(new Error('offline'));

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );
  expect(result.current.items).toEqual(firstPage.items);
  expect(result.current.isRevalidatingFirstPage).toBe(true);

  await waitFor(() =>
    expect(result.current.isRevalidatingFirstPage).toBe(false),
  );
  expect(result.current.items).toEqual(firstPage.items);
  expect(result.current.isError).toBe(false);
  expect(result.current.isLoading).toBe(false);
  expect(result.current.canLoadMore).toBe(true);
});

it('replays cached rows immediately but waits for remote page one before pagination', async () => {
  seedHomeStockList(firstPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );
  expect(result.current.items).toEqual(firstPage.items);
  expect(result.current.isLoading).toBe(false);
  expect(result.current.canLoadMore).toBe(false);
  expect(result.current.isRevalidatingFirstPage).toBe(true);

  await act(async () => result.current.loadMore());
  expect(fetchList.mock.calls.every(([params]) => !params?.cursor)).toBe(true);

  await act(async () => {
    pending.resolve(firstPage);
    await pending.promise;
  });
  await waitFor(() => expect(result.current.canLoadMore).toBe(true));
  expect(result.current.isRevalidatingFirstPage).toBe(false);
});

it('queues end-reached during first-page revalidation', async () => {
  seedHomeStockList(firstPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );
  expect(result.current.isRevalidatingFirstPage).toBe(true);
  await act(async () => result.current.loadMore());

  fetchList.mockImplementation(async (params) =>
    params?.cursor ? secondPage : firstPage,
  );
  await act(async () => {
    pending.resolve(firstPage);
    await pending.promise;
  });
  await waitFor(() =>
    expect(result.current.items.map((item) => item.stockId)).toEqual([
      'AAPL',
      'MSFT',
    ]),
  );
});

it('loads the next page when revalidation preserves all 20 cached rows', async () => {
  const cachedPage: IMarketStockPublicListResponse = {
    items: Array.from({ length: 20 }, (_, index) => createStock(`S${index}`)),
    total: 21,
    nextCursor: 'cached-next',
  };
  const remotePage = { ...cachedPage, nextCursor: 'remote-next' };
  seedHomeStockList(cachedPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockImplementation(async (params) =>
    params?.cursor
      ? { items: [createStock('LAST')], total: 21 }
      : pending.promise,
  );
  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );
  expect(result.current.items).toHaveLength(20);
  expect(result.current.canLoadMore).toBe(false);
  expect(result.current.isRevalidatingFirstPage).toBe(true);
  await act(async () => result.current.loadMore());
  expect(fetchList).toHaveBeenCalledTimes(1);

  await act(async () => pending.resolve(remotePage));

  await waitFor(() => expect(result.current.items).toHaveLength(21));
  expect(fetchList).toHaveBeenCalledTimes(2);
  expect(fetchList).toHaveBeenLastCalledWith({
    cursor: 'remote-next',
    limit: 20,
  });
  expect(result.current.items[20]?.stockId).toBe('LAST');
});

it('uses the remote first-page cursor when a queued load-more flushes', async () => {
  const cachedPage: IMarketStockPublicListResponse = {
    items: [createStock('AAPL')],
    total: 2,
    nextCursor: 'cached-next',
  };
  const remotePage: IMarketStockPublicListResponse = {
    items: [createStock('NVDA')],
    total: 2,
    nextCursor: 'remote-next',
  };
  const remoteSecondPage: IMarketStockPublicListResponse = {
    items: [createStock('NVDA'), createStock('MSFT')],
    total: 2,
  };
  seedHomeStockList(cachedPage);
  const pending = deferred<IMarketStockPublicListResponse>();
  fetchList.mockReturnValue(pending.promise);

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ query: '' }),
  );
  expect(result.current.items.map((item) => item.stockId)).toEqual(['AAPL']);
  expect(result.current.isRevalidatingFirstPage).toBe(true);
  await act(async () => result.current.loadMore());

  fetchList.mockImplementation(async (params) => {
    if (params?.cursor === 'remote-next') {
      return remoteSecondPage;
    }
    if (params?.cursor === 'cached-next') {
      return {
        items: [createStock('CACHED')],
        total: 2,
      };
    }
    return remotePage;
  });
  await act(async () => {
    pending.resolve(remotePage);
    await pending.promise;
  });
  await waitFor(() =>
    expect(result.current.items.map((item) => item.stockId)).toEqual([
      'NVDA',
      'MSFT',
    ]),
  );
  expect(fetchList).toHaveBeenCalledWith({
    cursor: 'remote-next',
    limit: 20,
  });
  expect(
    fetchList.mock.calls.some(([params]) => params?.cursor === 'cached-next'),
  ).toBe(false);
});

it('keeps the same table during pagination with the real selector hook', async () => {
  let resolvePage: (response: IMarketStockPublicListResponse) => void = () =>
    undefined;
  const pendingPage = new Promise<IMarketStockPublicListResponse>((resolve) => {
    resolvePage = resolve;
  });
  searchStocks.mockImplementation(async (params) =>
    params.cursor ? pendingPage : firstPage,
  );
  render(<MarketStockSelectorList query="aapl" onItemPress={jest.fn()} />);
  const table = await screen.findByTestId('stock-table');

  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() =>
    expect(searchStocks).toHaveBeenCalledWith({
      query: 'aapl',
      cursor: 'next',
      limit: 20,
    }),
  );
  expect(screen.getByTestId('stock-table')).toBe(table);

  await act(async () => {
    resolvePage(secondPage);
    await pendingPage;
  });
  await waitFor(() => expect(table.textContent).toContain('MSFT'));
  expect(screen.getByTestId('stock-table')).toBe(table);
});

it('keeps home category cache rows when the selector first request fails', async () => {
  const queryKey = buildMarketStockListQueryKey({
    locale: 'en-US',
    category: 'ai-tech',
  });
  swrCacheUtils.set(swrKeys.marketHomeStocks(queryKey), {
    queryKey,
    response: firstPage,
  });
  fetchList.mockRejectedValue(new Error('offline'));

  const { result } = renderHook(() =>
    useMarketStockSelectorList({ category: 'ai-tech' }),
  );
  expect(result.current.items).toEqual(firstPage.items);
  await waitFor(() =>
    expect(fetchList).toHaveBeenCalledWith({ limit: 20, category: 'ai-tech' }),
  );
  await waitFor(() =>
    expect(result.current.isRevalidatingFirstPage).toBe(false),
  );
  expect(result.current.items).toEqual(firstPage.items);
  expect(result.current.isError).toBe(false);
});
