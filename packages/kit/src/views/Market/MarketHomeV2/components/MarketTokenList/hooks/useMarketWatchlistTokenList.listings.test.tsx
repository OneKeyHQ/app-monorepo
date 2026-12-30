/** @jest-environment jsdom */
import type { RefObject } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IMarketListingWatchlistQuote,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type {
  IMarketPerpsTokenListData,
  IMarketStockPublicItem,
} from '@onekeyhq/shared/types/marketV2';

import {
  type IMarketWatchlistDataCache,
  marketWatchlistDataCacheRef,
  useMarketWatchlistTokenList,
} from './useMarketWatchlistTokenList';

const mockQuote = jest.fn<
  Promise<IMarketListingWatchlistQuote | undefined>,
  unknown[]
>();
const mockStockBatch = jest.fn<
  Promise<IMarketStockPublicItem[]>,
  [{ stockIds: string[] }]
>();
const mockBatch = jest.fn<Promise<{ list: unknown[] }>, unknown[]>(
  async () => ({
    list: [],
  }),
);
const mockMigrateLegacyNative = jest.fn<
  Promise<{ migratedKeys: string[]; unresolvedKeys: string[] }>,
  [{ items: IMarketWatchListItemV2[] }]
>(async () => ({
  migratedKeys: [],
  unresolvedKeys: [],
}));
const mockPerps = jest.fn<Promise<IMarketPerpsTokenListData>, []>(async () => ({
  tokens: [],
  updatedAt: 0,
}));
const mockTokenSearchAliases = jest.fn(async () => ({}));
const mockNetworks: [] = [];
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components', () => ({ useCarouselIndex: () => 0 }));
jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useMarketBasicConfig: () => ({ networkList: mockNetworks }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTokenSearchAliases: () => mockTokenSearchAliases(),
    },
    serviceMarketV2: {
      fetchMarketPerpsTokenList: () => mockPerps(),
      fetchMarketListingWatchlistQuote: (...args: unknown[]) =>
        mockQuote(...args),
      fetchMarketStockBatch: (params: { stockIds: string[] }) =>
        mockStockBatch(params),
      fetchMarketTokenListBatch: (...args: unknown[]) => mockBatch(...args),
      migrateLegacyNativeWatchListItemsV2: (params: {
        items: IMarketWatchListItemV2[];
      }) => mockMigrateLegacyNative(params),
    },
  },
}));
const mockPromiseOptionsHistory: Record<string, unknown>[] = [];
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (
      method: () => Promise<unknown>,
      deps: unknown[],
      options?: Record<string, unknown>,
    ) => {
      if (options) {
        mockPromiseOptionsHistory.push(options);
      }
      const [result, setResult] = React.useState<unknown>();
      const [isLoading, setLoading] = React.useState(true);
      const methodRef = React.useRef(method);
      methodRef.current = method;
      const activeRef = React.useRef(true);
      const execute = React.useCallback(async () => {
        setLoading(true);
        try {
          const value = await methodRef.current();
          if (activeRef.current) {
            setResult(value);
            setLoading(false);
          }
          return value;
        } catch {
          // A rejected request keeps the previous result and stops loading.
          if (activeRef.current) {
            setLoading(false);
          }
          return undefined;
        }
      }, []);
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- dynamic deps, same contract as usePromiseResult
      React.useEffect(() => {
        activeRef.current = true;
        // Match usePromiseResult: a new dependency generation marks loading
        // before the request resolves. The flag stays false on the render
        // that changed the deps.
        let active = true;
        setLoading(true);
        void methodRef.current().then(
          (value) => {
            if (active) {
              setResult(value);
              setLoading(false);
            }
          },
          () => {
            // A rejected request keeps the previous result and stops loading.
            if (active) {
              setLoading(false);
            }
          },
        );
        return () => {
          active = false;
          activeRef.current = false;
        };
        // The mock follows the dynamic dependency contract of usePromiseResult.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { result, isLoading, run: execute };
    },
  };
});
const stockItem = (
  stockId: string,
  overrides: Partial<IMarketStockPublicItem> = {},
): IMarketStockPublicItem => ({
  stockId,
  symbol: stockId,
  name: stockId,
  logoUrl: '',
  assetType: 'stock',
  currency: 'USD',
  ...overrides,
});
beforeEach(() => {
  jest.clearAllMocks();
  mockPromiseOptionsHistory.length = 0;
  platformEnv.isNative = false;
  mockStockBatch.mockResolvedValue([]);
  mockPerps.mockResolvedValue({ tokens: [], updatedAt: 0 });
  mockMigrateLegacyNative.mockResolvedValue({
    migratedKeys: [],
    unresolvedKeys: [],
  });
  marketWatchlistDataCacheRef.current = undefined;
});

it.each([true, false])(
  'uses stored NEAR identity with or without a contract quote (%s)',
  async (hasContractQuote) => {
    const chainId = 'near--0';
    const contractAddress = 'usdt.tether-token.near';
    const watchlist = [
      { chainId, contractAddress: '', sortIndex: 1 },
      { chainId, contractAddress, sortIndex: 0 },
      {
        chainId: 'evm--1',
        contractAddress: '0xaave',
        sortIndex: 2,
      },
    ];
    mockBatch.mockResolvedValue({
      list: [
        {
          address: 'native',
          networkId: chainId,
          name: 'NEAR',
          symbol: 'NEAR',
          isNative: true,
        },
        ...(hasContractQuote
          ? [
              {
                address: contractAddress,
                networkId: chainId,
                name: 'Tether',
                symbol: 'USDT',
              },
            ]
          : []),
        {
          address: '0xaave',
          networkId: 'evm--1',
          name: 'Aave',
          symbol: 'AAVE',
        },
      ],
    });
    const { result } = renderHook(() =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockBatch).toHaveBeenCalledWith({
      tokenAddressList: [
        { chainId, contractAddress: '', isNative: true },
        { chainId, contractAddress, isNative: false },
        { chainId: 'evm--1', contractAddress: '0xaave', isNative: false },
      ],
    });
    expect(result.current.data).toMatchObject([
      ...(hasContractQuote
        ? [{ address: contractAddress, symbol: 'USDT', isNative: false }]
        : []),
      { address: '', quoteAddress: 'native', symbol: 'NEAR', isNative: true },
      { address: '0xaave', symbol: 'AAVE', isNative: false },
    ]);
    expect(new Set(result.current.data.map((item) => item.id)).size).toBe(
      result.current.data.length,
    );
  },
);

it.each([false, true])(
  'settles failed requests until the watchlist identity changes, native=%s',
  async (isNative) => {
    platformEnv.isNative = isNative;
    mockBatch.mockRejectedValue(new Error('network'));
    const watchlist = [
      { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 0 },
    ];
    const { result, rerender } = renderHook(
      ({ items }: { items: IMarketWatchListItemV2[] }) =>
        useMarketWatchlistTokenList({ watchlist: items, pollingInterval: 0 }),
      { initialProps: { items: watchlist } },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasSettledAllSources).toBe(true);
    expect(result.current.hasLoadedAllSources).toBe(false);
    expect(result.current.isSpotError).toBe(isNative);
    expect(result.current.isPerpsError).toBe(false);
    expect(result.current.hasUnresolvedSpotFavorites).toBe(true);

    let resolveSpot: (value: { list: unknown[] }) => void = () => {};
    mockBatch.mockReturnValue(
      new Promise((resolve) => {
        resolveSpot = resolve;
      }),
    );
    rerender({ items: [...watchlist] });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.hasSettledAllSources).toBe(true);

    rerender({
      items: [
        ...watchlist,
        { chainId: 'evm--1', contractAddress: '0xnew', sortIndex: 1 },
      ],
    });
    expect(result.current.hasSettledAllSources).toBe(false);
    await act(async () => resolveSpot({ list: [] }));
    await waitFor(() => expect(result.current.hasLoadedAllSources).toBe(true));
    expect(result.current.hasSettledAllSources).toBe(true);
    expect(result.current.isSpotError).toBe(false);
    // A successful batch can still omit a favorite; it remains unresolved.
    expect(result.current.hasUnresolvedSpotFavorites).toBe(true);
  },
);

it.each([false, true])(
  'resolves spot coverage from the current favorites and cache, cached=%s',
  async (hasCachedSpot) => {
    platformEnv.isNative = true;
    mockBatch.mockRejectedValue(new Error('network'));
    mockStockBatch.mockResolvedValue([stockItem('AAPL')]);
    const watchlist = [
      {
        chainId: 'evm--1',
        contractAddress: '0x1111111111111111111111111111111111111111',
        sortIndex: 0,
      },
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
    ];
    const spotToken = {
      address: '0x1111111111111111111111111111111111111111',
      name: 'Aave',
      symbol: 'AAVE',
      decimals: 18,
      networkId: 'evm--1',
    };
    const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
      current: hasCachedSpot ? { spot: { list: [spotToken] } } : undefined,
    };
    const { result, rerender } = renderHook(
      ({ items }: { items: IMarketWatchListItemV2[] }) =>
        useMarketWatchlistTokenList({
          watchlist: items,
          pollingInterval: 0,
          dataCacheRef,
        }),
      { initialProps: { items: watchlist } },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isSpotError).toBe(true);
    expect(result.current.hasUnresolvedSpotFavorites).toBe(!hasCachedSpot);
    expect(result.current.data).toHaveLength(hasCachedSpot ? 2 : 1);

    // A cache for AAVE does not cover a newly added spot favorite.
    mockBatch.mockResolvedValue({ list: [spotToken] });
    rerender({
      items: [
        ...watchlist,
        {
          chainId: 'evm--1',
          contractAddress: '0x2222222222222222222222222222222222222222',
          sortIndex: 2,
        },
      ],
    });
    await waitFor(() => expect(result.current.isSpotError).toBe(false));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasUnresolvedSpotFavorites).toBe(true);

    rerender({ items: watchlist });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.hasUnresolvedSpotFavorites).toBe(false);
  },
);

it('reports Perps refresh failures separately from Spot errors', async () => {
  platformEnv.isNative = true;
  mockPerps.mockRejectedValue(new Error('network'));
  const watchlist = [
    { perpsCoin: 'BTC', chainId: '', contractAddress: '', sortIndex: 0 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.isPerpsError).toBe(true);
  expect(result.current.isSpotError).toBe(false);
  expect(result.current.isError).toBe(true);
  expect(result.current.hasSettledAllSources).toBe(true);
});
it('holds the first paint until spot and listing quotes have both settled', async () => {
  let resolveSpot: (value: { list: unknown[] }) => void = () => {};
  let resolveQuote: (value: IMarketListingWatchlistQuote) => void = () => {};
  mockBatch.mockReturnValue(
    new Promise((resolve) => {
      resolveSpot = resolve;
    }),
  );
  mockQuote.mockReturnValue(
    new Promise((resolve) => {
      resolveQuote = resolve;
    }),
  );
  const watchlist = [
    { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 0 },
    { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(mockBatch).toHaveBeenCalled());
  await waitFor(() => expect(mockQuote).toHaveBeenCalled());

  resolveSpot({
    list: [
      {
        address: '0xaave',
        name: 'Aave',
        symbol: 'AAVE',
        decimals: 18,
        networkId: 'evm--1',
      },
    ],
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.data).toEqual([]);
  expect(result.current.isLoading).toBe(true);

  resolveQuote({
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: '',
    price: '1',
    priceChange24hPercent: '1',
  });
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual([
      'BTC',
      'AAVE',
    ]),
  );
});
it('keeps holding after an empty watchlist hydrates', async () => {
  let resolveSpot: (value: { list: unknown[] }) => void = () => {};
  let resolveQuote: (value: IMarketListingWatchlistQuote) => void = () => {};
  const { result, rerender } = renderHook(
    ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    { initialProps: { watchlist: [] as IMarketWatchListItemV2[] } },
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);

  mockBatch.mockReturnValue(
    new Promise((resolve) => {
      resolveSpot = resolve;
    }),
  );
  mockQuote.mockReturnValue(
    new Promise((resolve) => {
      resolveQuote = resolve;
    }),
  );
  rerender({
    watchlist: [
      { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 0 },
      { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 1 },
    ],
  });
  expect(result.current.data).toEqual([]);
  expect(result.current.isLoading).toBe(true);

  await waitFor(() => expect(mockBatch).toHaveBeenCalled());
  resolveSpot({
    list: [
      {
        address: '0xaave',
        name: 'Aave',
        symbol: 'AAVE',
        decimals: 18,
        networkId: 'evm--1',
      },
    ],
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.data).toEqual([]);

  resolveQuote({
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: '',
    price: '1',
    priceChange24hPercent: '1',
  });
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual([
      'BTC',
      'AAVE',
    ]),
  );
});
it('ignores cache written during the first load', async () => {
  let resolveSpot: (value: { list: unknown[] }) => void = () => {};
  let resolveQuote: (value: IMarketListingWatchlistQuote) => void = () => {};
  mockBatch.mockReturnValue(
    new Promise((resolve) => {
      resolveSpot = resolve;
    }),
  );
  mockQuote.mockReturnValue(
    new Promise((resolve) => {
      resolveQuote = resolve;
    }),
  );
  const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
    current: undefined,
  };
  const watchlist = [
    { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 0 },
    { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  await waitFor(() => expect(mockBatch).toHaveBeenCalled());

  resolveSpot({
    list: [
      {
        address: '0xaave',
        name: 'Aave',
        symbol: 'AAVE',
        decimals: 18,
        networkId: 'evm--1',
      },
    ],
  });
  await waitFor(() =>
    expect(dataCacheRef.current?.spot?.list?.length).toBeGreaterThan(0),
  );
  expect(result.current.data).toEqual([]);

  resolveQuote({
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: '',
    price: '1',
    priceChange24hPercent: '1',
  });
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual([
      'BTC',
      'AAVE',
    ]),
  );
});
it('loads assets by ID and stocks through the batch API without touching the chain token batch', async () => {
  mockQuote.mockResolvedValue({
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: '',
    price: '123',
    priceChange24hPercent: '2',
  });
  mockStockBatch.mockResolvedValue([
    stockItem('AAPL', { name: 'Apple', price: '321', volume24h: '9' }),
  ]);
  const watchlist = [
    { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 2 },
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual([
      'AAPL',
      'BTC',
    ]),
  );
  expect(result.current.data.map((item) => item.id)).toEqual([
    'stock:AAPL',
    'asset:bitcoin',
  ]);
  expect(result.current.data[0]).toMatchObject({
    name: 'Apple',
    price: 321,
    turnover: 9,
  });
  expect(mockQuote).toHaveBeenCalledTimes(1);
  expect(mockQuote).toHaveBeenCalledWith(
    expect.objectContaining({ assetId: 'bitcoin' }),
  );
  expect(mockBatch).not.toHaveBeenCalled();
});
it('treats empty stock price changes as missing without hiding zero values', async () => {
  mockStockBatch.mockResolvedValue([
    stockItem('ICBC', {
      name: 'ICBC Quote',
      priceChange24hPercent: '',
    }),
    stockItem('AAPL', {
      name: 'Apple Quote',
      priceChange24hPercent: '0',
    }),
  ]);
  const watchlist = [
    { stockId: 'ICBC', chainId: '', contractAddress: '', sortIndex: 0 },
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() =>
    expect(result.current.data.map((item) => item.name)).toEqual([
      'ICBC Quote',
      'Apple Quote',
    ]),
  );
  expect(result.current.data[0]?.priceChangeRaw).toBe('-');
  expect(result.current.data[0]?.change24h).toBeNaN();
  expect(result.current.data[1]).toMatchObject({
    priceChangeRaw: '0',
    change24h: 0,
  });
});
it('requests every favorited stock in one batch call', async () => {
  const watchlist = [
    { stockId: 'TSLA', chainId: '', contractAddress: '', sortIndex: 0 },
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
  ];
  renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(mockStockBatch).toHaveBeenCalledTimes(1));
  expect(mockStockBatch).toHaveBeenCalledWith({ stockIds: ['TSLA', 'AAPL'] });
});
it('skips the stock batch call when no stock is favorited', async () => {
  mockQuote.mockResolvedValue({ name: 'Bitcoin', symbol: 'BTC', logoUrl: '' });
  const watchlist = [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(mockStockBatch).not.toHaveBeenCalled();
});
it('omits a delisted stock that the batch omits and marks sources loaded', async () => {
  mockStockBatch.mockResolvedValue([stockItem('AAPL', { name: 'Apple' })]);
  const watchlist = [
    { stockId: 'ICBC', chainId: '', contractAddress: '', sortIndex: 0 },
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data.map((item) => item.name)).toEqual(['Apple']);
  expect(result.current.hasLoadedAllSources).toBe(true);
  expect(result.current.isError).toBe(false);
});
it('shows empty state when every favorited stock is delisted and clears stale cached quotes', async () => {
  mockStockBatch.mockResolvedValue([stockItem('ICBC', { name: 'ICBC' })]);
  const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
    current: undefined,
  };
  const watchlist = [
    { stockId: 'ICBC', chainId: '', contractAddress: '', sortIndex: 0 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual(['ICBC']),
  );

  mockStockBatch.mockResolvedValue([]);
  await act(async () => result.current.refetchAll());
  await waitFor(() => expect(result.current.data).toEqual([]));
  expect(result.current.hasLoadedAllSources).toBe(true);
  expect(result.current.showsEmptyState).toBe(true);
  expect(result.current.isError).toBe(false);
});
it.each([false, true])(
  'omits cold stocks and reports failure when the stock batch fails, native=%s',
  async (isNative) => {
    platformEnv.isNative = isNative;
    mockStockBatch.mockRejectedValue(new Error('unavailable'));
    const watchlist = [{ stockId: 'AAPL', chainId: '', contractAddress: '' }];
    const { result } = renderHook(() =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toEqual([]);
    expect(result.current.hasLoadedAllSources).toBe(false);
    expect(result.current.isStockListingError).toBe(isNative);
    expect(result.current.isListingError).toBe(isNative);
    expect(result.current.isError).toBe(isNative);
    expect(result.current.showsEmptyState).toBe(!isNative);
  },
);
it('keeps cached stock rows on screen when a later stock batch refresh fails', async () => {
  platformEnv.isNative = true;
  mockStockBatch.mockResolvedValue([
    stockItem('AAPL', { name: 'Apple', price: '321' }),
  ]);
  const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
    current: undefined,
  };
  const watchlist = [
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  await waitFor(() =>
    expect(result.current.data.map((item) => item.symbol)).toEqual(['AAPL']),
  );

  mockStockBatch.mockRejectedValue(new Error('offline'));
  await act(async () => result.current.refetchAll());
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toEqual([
    expect.objectContaining({ id: 'stock:AAPL', name: 'Apple', price: 321 }),
  ]);
  expect(result.current.hasLoadedAllSources).toBe(false);
});
it('omits a confirmed 404 delisted asset instead of rendering a fallback placeholder row', async () => {
  mockQuote.mockRejectedValue(
    Object.assign(new Error('Not Found'), { httpStatusCode: 404 }),
  );
  const watchlist = [{ assetId: 'delisted', chainId: '', contractAddress: '' }];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);
  expect(result.current.hasLoadedAllSources).toBe(true);
  expect(result.current.isError).toBe(false);
  expect(result.current.showsEmptyState).toBe(true);
});
it.each([false, true])(
  'keeps cached asset quotes and reports transport failure on asset lookup errors, native=%s',
  async (isNative) => {
    platformEnv.isNative = isNative;
    mockQuote.mockRejectedValue(new Error('offline'));
    const watchlist = [
      { assetId: 'bitcoin', chainId: '', contractAddress: '' },
    ];
    const cold = renderHook(() =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    );
    await waitFor(() => expect(cold.result.current.isLoading).toBe(false));
    expect(cold.result.current.data).toEqual([]);
    expect(cold.result.current.hasLoadedAllSources).toBe(false);
    expect(cold.result.current.isAssetListingError).toBe(isNative);
    expect(cold.result.current.isError).toBe(isNative);
    expect(cold.result.current.showsEmptyState).toBe(!isNative);
    cold.unmount();

    mockQuote.mockResolvedValue({
      name: 'Bitcoin',
      symbol: 'BTC',
      logoUrl: '',
      price: '50000',
    });
    const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
      current: undefined,
    };
    const warm = renderHook(() =>
      useMarketWatchlistTokenList({
        watchlist,
        pollingInterval: 0,
        dataCacheRef,
      }),
    );
    await waitFor(() =>
      expect(warm.result.current.data.map((item) => item.symbol)).toEqual([
        'BTC',
      ]),
    );
    mockQuote.mockRejectedValue(new Error('timeout'));
    await act(async () => warm.result.current.refetchAll());
    await waitFor(() =>
      expect(warm.result.current.hasLoadedAllSources).toBe(false),
    );
    expect(warm.result.current.data).toEqual([
      expect.objectContaining({ id: 'asset:bitcoin', symbol: 'BTC' }),
    ]);
    expect(warm.result.current.isAssetListingError).toBe(isNative);
  },
);
it('carries stock variants through for the company-name hover reveal', async () => {
  const variants = [
    { tokenId: 'sol-aaplx', issuer: 'xStocks', logoUrl: '' },
    { tokenId: 'eth-aapl', issuer: 'Ondo', logoUrl: '' },
  ];
  mockStockBatch.mockResolvedValue([
    stockItem('AAPL', { name: 'Apple Inc.', variants }),
  ]);
  mockQuote.mockResolvedValue({ name: 'Bitcoin', symbol: 'BTC', logoUrl: '' });
  const watchlist = [
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
    { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() =>
    expect(result.current.data.map((item) => item.name)).toEqual([
      'Apple Inc.',
      'Bitcoin',
    ]),
  );
  expect(result.current.data[0].stockVariants).toEqual(variants);
  expect(result.current.data[1].stockVariants).toBeUndefined();
});
it('withholds listing rows until the first quote batch resolves', async () => {
  let resolveBatch: (items: IMarketStockPublicItem[]) => void = () => {};
  mockStockBatch.mockReturnValue(
    new Promise<IMarketStockPublicItem[]>((resolve) => {
      resolveBatch = resolve;
    }),
  );
  const watchlist = [
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(mockStockBatch).toHaveBeenCalledTimes(1));

  // A row built from the watchlist record alone would show NaN metrics, and it
  // would also hide the list's "loading with no rows" fallback.
  expect(result.current.data).toEqual([]);
  expect(result.current.isLoading).toBe(true);

  resolveBatch([stockItem('AAPL', { name: 'Apple', price: '321' })]);
  await waitFor(() =>
    expect(result.current.data).toEqual([
      expect.objectContaining({ id: 'stock:AAPL', name: 'Apple', price: 321 }),
    ]),
  );
});
it('holds the first paint when only one watchlist source is cached', async () => {
  let resolveQuote: (value: IMarketListingWatchlistQuote) => void = () => {};
  mockQuote.mockReturnValue(
    new Promise((resolve) => {
      resolveQuote = resolve;
    }),
  );
  mockBatch.mockReturnValue(new Promise(() => {}));
  const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
    current: {
      spot: {
        list: [
          {
            address: '0xaave',
            name: 'Aave',
            symbol: 'AAVE',
            decimals: 18,
            networkId: 'evm--1',
          },
        ],
      },
    },
  };
  const watchlist = [
    { assetId: 'bitcoin', chainId: '', contractAddress: '', sortIndex: 0 },
    { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 1 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  await waitFor(() => expect(mockQuote).toHaveBeenCalled());
  expect(result.current.data).toEqual([]);
  expect(result.current.isLoading).toBe(true);

  resolveQuote({
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: '',
    price: '1',
    priceChange24hPercent: '1',
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.data).toEqual([]);
  expect(result.current.isLoading).toBe(true);
});
it('reuses the cached quote batch so a remount renders rows immediately', async () => {
  mockStockBatch.mockResolvedValue([
    stockItem('AAPL', { name: 'Apple', price: '321' }),
  ]);
  const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
    current: undefined,
  };
  const watchlist = [
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
  ];
  const first = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  await waitFor(() => expect(first.result.current.data).toHaveLength(1));
  first.unmount();

  // The token selector unmounts this list on every tab switch, so the refetch
  // must not blank the rows that were already on screen.
  mockStockBatch.mockReturnValue(
    new Promise<IMarketStockPublicItem[]>(() => {}),
  );
  const second = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef,
    }),
  );
  expect(second.result.current.data).toEqual([
    expect.objectContaining({ id: 'stock:AAPL', name: 'Apple', price: 321 }),
  ]);
});
it.each([false, true])(
  'reuses a successful empty spot result only for the same favorites, changed=%s',
  async (changed) => {
    mockBatch.mockResolvedValue({ list: [] });
    mockStockBatch.mockResolvedValue([
      stockItem('AAPL', { name: 'Apple', price: '321' }),
    ]);
    const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
      current: undefined,
    };
    const watchlist = [
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
      { chainId: 'evm--1', contractAddress: '0xunresolved', sortIndex: 1 },
    ];
    const first = renderHook(() =>
      useMarketWatchlistTokenList({
        watchlist,
        pollingInterval: 0,
        dataCacheRef,
      }),
    );
    await waitFor(() =>
      expect(first.result.current.hasLoadedAllSources).toBe(true),
    );
    expect(first.result.current.data).toHaveLength(1);
    first.unmount();

    mockBatch.mockReturnValue(new Promise(() => {}));
    mockStockBatch.mockReturnValue(new Promise(() => {}));
    const nextWatchlist = changed
      ? [watchlist[0], { ...watchlist[1], contractAddress: '0xnew' }]
      : watchlist;
    const second = renderHook(() =>
      useMarketWatchlistTokenList({
        watchlist: nextWatchlist,
        pollingInterval: 0,
        dataCacheRef,
      }),
    );
    expect(second.result.current.data.map((item) => item.symbol)).toEqual(
      changed ? [] : ['AAPL'],
    );
    expect(second.result.current.isLoading).toBe(true);
    await act(async () => {});
    second.unmount();
    mockBatch.mockResolvedValue({ list: [] });
  },
);

it('withholds a newly favorited listing while the previous batch is reused', async () => {
  mockStockBatch.mockResolvedValue([
    stockItem('AAPL', { name: 'Apple', price: '321' }),
  ]);
  const { result, rerender } = renderHook(
    ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    {
      initialProps: {
        watchlist: [
          { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
        ],
      },
    },
  );
  await waitFor(() => expect(result.current.data).toHaveLength(1));

  // usePromiseResult keeps the resolved batch while the new request is in
  // flight, and that batch has no entry for TSLA. Rendering TSLA against it
  // would show NaN metrics, but AAPL is covered and must stay on screen.
  mockStockBatch.mockReturnValue(
    new Promise<IMarketStockPublicItem[]>(() => {}),
  );
  rerender({
    watchlist: [
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
      { stockId: 'TSLA', chainId: '', contractAddress: '', sortIndex: 1 },
    ],
  });

  expect(result.current.data).toEqual([
    expect.objectContaining({ id: 'stock:AAPL', name: 'Apple', price: 321 }),
  ]);
});
it.each([false, true])(
  'waits for every current listing on remount, with empty spot cache=%s',
  async (withSpot) => {
    mockBatch.mockResolvedValue({ list: [] });
    mockStockBatch.mockResolvedValue([stockItem('AAPL')]);
    const dataCacheRef: RefObject<IMarketWatchlistDataCache | undefined> = {
      current: undefined,
    };
    const watchlist: IMarketWatchListItemV2[] = [
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
      ...(withSpot
        ? [{ chainId: 'evm--1', contractAddress: '0xunresolved', sortIndex: 1 }]
        : []),
    ];
    const first = renderHook(() =>
      useMarketWatchlistTokenList({
        watchlist,
        pollingInterval: 0,
        dataCacheRef,
      }),
    );
    await waitFor(() =>
      expect(first.result.current.hasLoadedAllSources).toBe(true),
    );
    first.unmount();
    const nextWatchlist = [
      ...watchlist,
      { stockId: 'TSLA', chainId: '', contractAddress: '', sortIndex: 2 },
    ];
    let resolveBatch: (items: IMarketStockPublicItem[]) => void = () => {};
    mockStockBatch.mockReturnValue(
      new Promise((resolve) => {
        resolveBatch = resolve;
      }),
    );
    const second = renderHook(() =>
      useMarketWatchlistTokenList({
        watchlist: nextWatchlist,
        pollingInterval: 0,
        dataCacheRef,
      }),
    );
    expect(second.result.current.data).toEqual([]);
    expect(second.result.current.isLoading).toBe(true);
    await act(async () => resolveBatch([stockItem('AAPL'), stockItem('TSLA')]));
    await waitFor(() =>
      expect(second.result.current.data.map((item) => item.symbol)).toEqual([
        'AAPL',
        'TSLA',
      ]),
    );
  },
);

it('reuses home quotes in the selector without restoring removed favorites', async () => {
  mockStockBatch.mockResolvedValue([stockItem('AAPL'), stockItem('MSFT')]);
  mockBatch.mockResolvedValue({
    list: [
      {
        address: '0xaave',
        name: 'Aave',
        symbol: 'AAVE',
        decimals: 18,
        networkId: 'evm--1',
      },
    ],
  });
  mockPerps.mockResolvedValue({
    tokens: [
      {
        name: 'BTC',
        displayName: 'BTC',
        maxLeverage: 40,
        tokenImageUrl: '',
        markPrice: '100000',
        prevDayPrice: '99000',
        change24hPercent: 1,
        volume24h: '1000000',
        openInterest: '1000',
        fundingRate: '0.0001',
      },
    ],
    updatedAt: 0,
  });
  const watchlist = [
    { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
    { stockId: 'MSFT', chainId: '', contractAddress: '', sortIndex: 1 },
    { perpsCoin: 'BTC', chainId: '', contractAddress: '', sortIndex: 2 },
    { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 3 },
  ];
  const home = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      pollingInterval: 0,
      dataCacheRef: marketWatchlistDataCacheRef,
    }),
  );
  await waitFor(() => expect(home.result.current.data).toHaveLength(4));
  home.unmount();

  mockStockBatch.mockReturnValue(new Promise(() => {}));
  mockPerps.mockReturnValue(new Promise(() => {}));
  mockBatch.mockReturnValue(new Promise(() => {}));
  const cachedQuotes = marketWatchlistDataCacheRef.current;
  const selectorWatchlist = watchlist.filter((item) => item.stockId !== 'MSFT');
  const pendingWatchlist: IMarketWatchListItemV2[] = [];
  const selector = renderHook(
    ({ ready }: { ready: boolean }) =>
      useMarketWatchlistTokenList({
        watchlist: ready ? selectorWatchlist : pendingWatchlist,
        isWatchlistReady: ready,
        pollingInterval: 0,
        dataCacheRef: marketWatchlistDataCacheRef,
      }),
    { initialProps: { ready: false } },
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(marketWatchlistDataCacheRef.current).toEqual(cachedQuotes);

  selector.rerender({ ready: true });
  expect(selector.result.current.data.map((item) => item.symbol)).toEqual([
    'AAPL',
    'BTC',
    'AAVE',
  ]);
  selector.unmount();

  const reopenedSelector = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist: selectorWatchlist,
      pollingInterval: 0,
      dataCacheRef: marketWatchlistDataCacheRef,
    }),
  );
  expect(
    reopenedSelector.result.current.data.map((item) => item.symbol),
  ).toEqual(['AAPL', 'BTC', 'AAVE']);
  await act(async () => {
    await Promise.resolve();
  });
});

it('keeps a hydrated empty watchlist empty and clears its quote cache', async () => {
  const watchlist: IMarketWatchListItemV2[] = [];
  marketWatchlistDataCacheRef.current = {
    listing: [{ key: 'stock:AAPL', quote: undefined }],
  };
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist,
      isWatchlistReady: true,
      pollingInterval: 0,
      dataCacheRef: marketWatchlistDataCacheRef,
    }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);
  expect(marketWatchlistDataCacheRef.current?.listing).toEqual([]);
});

it('reports a failed spot request as not loaded rather than an empty watchlist', async () => {
  mockBatch.mockRejectedValue(new Error('network'));
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist: [
        { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 0 },
      ],
      pollingInterval: 0,
    }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);
  // Desktop and web leave `isError` to native; the missing result is the signal.
  expect(result.current.isError).toBe(false);
  expect(result.current.hasLoadedAllSources).toBe(false);
});
it('reports loaded sources when a successful batch drops every favorite', async () => {
  mockBatch.mockResolvedValue({ list: [] });
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({
      watchlist: [
        { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 0 },
      ],
      pollingInterval: 0,
    }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);
  expect(result.current.hasLoadedAllSources).toBe(true);
});
it('does not count the previous watchlist result as loaded after a failed request', async () => {
  mockBatch.mockResolvedValue({ list: [] });
  const { result, rerender } = renderHook(
    ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    { initialProps: { watchlist: [] as IMarketWatchListItemV2[] } },
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));

  // The new request fails, and usePromiseResult keeps the empty result from
  // the previous watchlist.
  mockBatch.mockRejectedValue(new Error('network'));
  rerender({
    watchlist: [{ chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 0 }],
  });
  await waitFor(() => expect(mockBatch).toHaveBeenCalled());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data).toEqual([]);
  expect(result.current.hasLoadedAllSources).toBe(false);
});
it('does not count a listing as loaded while its first paint is held', async () => {
  mockBatch.mockResolvedValue({ list: [] });
  const { result, rerender } = renderHook(
    ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    { initialProps: { watchlist: [] as IMarketWatchListItemV2[] } },
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));

  mockStockBatch.mockReturnValue(
    new Promise<IMarketStockPublicItem[]>(() => {}),
  );
  rerender({
    watchlist: [
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 0 },
    ],
  });
  await waitFor(() => expect(mockStockBatch).toHaveBeenCalled());
  expect(result.current.data).toEqual([]);
  expect(result.current.hasLoadedAllSources).toBe(false);
});
it('does not count a new listing as loaded from the previous quote batch', async () => {
  mockBatch.mockResolvedValue({ list: [] });
  const spot = { chainId: 'evm--1', contractAddress: '0xaave', sortIndex: 0 };
  const { result, rerender } = renderHook(
    ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
      useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
    { initialProps: { watchlist: [spot] as IMarketWatchListItemV2[] } },
  );
  // The batch drops the only favorite, so the list settles loaded and empty.
  await waitFor(() => expect(result.current.hasLoadedAllSources).toBe(true));
  expect(result.current.data).toEqual([]);

  mockStockBatch.mockReturnValue(
    new Promise<IMarketStockPublicItem[]>(() => {}),
  );
  rerender({
    watchlist: [
      spot,
      { stockId: 'AAPL', chainId: '', contractAddress: '', sortIndex: 1 },
    ],
  });
  await waitFor(() => expect(mockStockBatch).toHaveBeenCalled());
  expect(result.current.hasLoadedAllSources).toBe(false);
});

it('migrates omitted legacy native favorites, skips settled keys, and retries transient failures', async () => {
  const native = (
    chainId: string,
    sortIndex: number,
  ): IMarketWatchListItemV2 => ({
    chainId,
    contractAddress: '',
    isNative: true,
    sortIndex,
  });
  const [xrp, unknownNative, flakyDoge, btc] = [
    native('xrp--0', 0),
    native('unknown--0', 1),
    native('doge--0', 2),
    native('btc--0', 3),
  ];
  mockBatch.mockResolvedValue({
    list: [
      {
        networkId: 'btc--0',
        address: '',
        isNative: true,
        symbol: 'BTC',
        name: 'Bitcoin',
        price: '50000',
      },
    ],
  });
  mockMigrateLegacyNative
    .mockResolvedValueOnce({
      migratedKeys: ['xrp--0:'],
      unresolvedKeys: ['unknown--0:'],
    })
    .mockResolvedValueOnce({ migratedKeys: ['doge--0:'], unresolvedKeys: [] });

  const watchlist = [xrp, unknownNative, flakyDoge, btc];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  await waitFor(() => expect(mockMigrateLegacyNative).toHaveBeenCalledTimes(2));
  expect(mockMigrateLegacyNative).toHaveBeenNthCalledWith(1, {
    items: [xrp, unknownNative, flakyDoge],
  });
  expect(mockMigrateLegacyNative).toHaveBeenNthCalledWith(2, {
    items: [flakyDoge],
  });
});

it('does not migrate legacy native favorites when batch request fails on native', async () => {
  platformEnv.isNative = true;
  mockBatch.mockRejectedValue(new Error('offline'));
  const watchlist: IMarketWatchListItemV2[] = [
    { chainId: 'xrp--0', contractAddress: '', isNative: true, sortIndex: 0 },
  ];
  const { result } = renderHook(() =>
    useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
  );
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(mockMigrateLegacyNative).not.toHaveBeenCalled();
});

it.each([false, true])(
  'keeps an empty watchlist idle across fresh empty array references and skips focus revalidation (native=%s)',
  async (isNative) => {
    platformEnv.isNative = isNative;
    const { result, rerender } = renderHook(
      ({ watchlist }: { watchlist: IMarketWatchListItemV2[] }) =>
        useMarketWatchlistTokenList({ watchlist, pollingInterval: 0 }),
      { initialProps: { watchlist: [] as IMarketWatchListItemV2[] } },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.showsEmptyState).toBe(true);

    mockPromiseOptionsHistory.length = 0;
    rerender({ watchlist: [] });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.showsEmptyState).toBe(true);
    expect(
      mockPromiseOptionsHistory.every(
        (options) =>
          options.revalidateOnFocus !== true &&
          options.revalidateOnReconnect !== true,
      ),
    ).toBe(true);
    expect(mockBatch).not.toHaveBeenCalled();
    expect(mockStockBatch).not.toHaveBeenCalled();
  },
);
