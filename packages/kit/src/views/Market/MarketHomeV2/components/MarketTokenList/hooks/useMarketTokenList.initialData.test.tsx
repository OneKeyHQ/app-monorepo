/** @jest-environment jsdom */

import { act, render, renderHook, waitFor } from '@testing-library/react';

import { getMarketHomeTokenListSeedForInit } from '@onekeyhq/kit/src/views/Market/utils/marketHomeTokenListSeed';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IMarketBasicConfigNetwork,
  IMarketTokenListResponse,
} from '@onekeyhq/shared/types/marketV2';

import { transformApiItemToToken } from '../utils/tokenListHelpers';

import { fetchMarketTokenListForPlatform } from './marketTokenListPlatformApi';
import { useMarketTokenList } from './useMarketTokenList';

const mockTrackNetworkLoading = jest.fn();
let mockLocale = 'en-US';
let mockNetworkList: IMarketBasicConfigNetwork[] = [];

jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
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
  useLocaleVariant: () => mockLocale,
}));

jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useMarketBasicConfig: () => ({
    minLiquidity: 5000,
    networkList: mockNetworkList,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/hooks/useNetworkLoadingAnalytics',
  () => ({
    useNetworkLoadingAnalytics: () => ({
      trackNetworkLoading: mockTrackNetworkLoading,
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/Market/utils/marketHomeTokenListSeed',
  () => ({
    discardMarketHomeTokenListSeedForInit: jest.fn(),
    getMarketHomeTokenListSeedForInit: jest.fn(() => undefined),
  }),
);

jest.mock('@onekeyhq/kit/src/views/Market/utils/marketReactPerf', () => ({
  markMarketReactPerf: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isWeb: true },
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isAllNetwork: ({ networkId }: { networkId: string }) =>
      networkId === 'onekeyall--0',
    isEvmNetwork: ({ networkId }: { networkId: string }) =>
      networkId.startsWith('evm--'),
    getNetworkImpl: ({ networkId }: { networkId: string }) =>
      networkId.split('--')[0],
  },
}));

jest.mock('../utils/tokenListHelpers', () => {
  type ITokenItem = {
    address: string;
    name: string;
    symbol: string;
    networkId?: string;
    priceChange24hPercent?: string;
  };
  type ITransformOptions = {
    chainId: string;
    networkLogoUriMap?: ReadonlyMap<string, string>;
    networkLogoUri: string;
  };
  const getMarketTokenNetworkLogoUri = ({
    tokenNetworkId,
    chainId,
    networkLogoUriMap,
    networkLogoUri,
  }: ITransformOptions & { tokenNetworkId?: string }) => {
    if (!tokenNetworkId) {
      return networkLogoUri;
    }
    return (
      networkLogoUriMap?.get(tokenNetworkId) ||
      (tokenNetworkId === chainId ? networkLogoUri : '')
    );
  };

  return {
    buildMarketNetworkLogoUriMap: (networkList: IMarketBasicConfigNetwork[]) =>
      new Map(
        networkList.map(
          (network) => [network.networkId, network.logoUrl] as const,
        ),
      ),
    getMarketTokenNetworkLogoUri,
    getNetworkLogoUri: (networkId: string) =>
      networkId === 'evm--1' ? 'network-logo' : '',
    marketTokenKey: (item: {
      assetId?: string;
      stockId?: string;
      perpsCoin?: string;
      networkId: string;
      address?: string;
      isNative?: boolean;
    }) => {
      if (item.assetId) return `asset:${item.assetId}`;
      if (item.stockId) return `stock:${item.stockId}`;
      return item.perpsCoin
        ? `perps:${item.perpsCoin}`
        : `${item.networkId}:${(item.address || '').toLowerCase()}:${item.isNative ? 1 : 0}`;
    },
    toMarketRowKey: (raw: string) => raw.trim().slice(0, 256).trimEnd(),
    transformApiItemToToken: jest.fn(
      (item: ITokenItem, options: ITransformOptions) => {
        const tokenNetworkId = item.networkId || options.chainId;
        const networkLogoUri = getMarketTokenNetworkLogoUri({
          tokenNetworkId: item.networkId,
          ...options,
        });
        return {
          id: item.address,
          name: item.name,
          symbol: item.symbol,
          address: item.address,
          decimals: 18,
          price: 1,
          change24h: Number(item.priceChange24hPercent) || 0,
          priceChangeRaw: item.priceChange24hPercent,
          marketCap: 0,
          liquidity: 0,
          transactions: 0,
          uniqueTraders: 0,
          holders: 0,
          turnover: 0,
          tokenImageUri: '',
          networkLogoUri,
          networkId: tokenNetworkId,
          chainId: tokenNetworkId,
        };
      },
    ),
  };
});

jest.mock('./marketTokenListPlatformApi', () => ({
  fetchMarketTokenListForPlatform: jest.fn(),
}));

function createDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

function createResponse(
  address: string,
  name: string,
  symbol: string,
  priceChange24hPercent?: string,
): IMarketTokenListResponse {
  return {
    list: [{ address, name, symbol, decimals: 18, priceChange24hPercent }],
    total: 1,
  };
}

describe('useMarketTokenList initial data', () => {
  const mutablePlatformEnv = platformEnv as {
    isNative: boolean;
    isWeb: boolean;
    isDesktop?: boolean;
  };
  const cacheKey = swrKeys.marketHomeTokenList({
    networkId: 'evm--1',
    locale: 'en-US',
    sortBy: 'v24hUSD',
    sortType: 'desc',
    pageSize: 20,
    minLiquidity: 5000,
    type: 'trending',
  });
  const mockFetchMarketTokenList = jest.mocked(fetchMarketTokenListForPlatform);
  const mockTransformApiItemToToken = jest.mocked(transformApiItemToToken);

  beforeEach(() => {
    Object.defineProperty(globalThis, 'requestIdleCallback', {
      configurable: true,
      value: (callback: () => void) => setTimeout(callback, 0),
    });
    Object.defineProperty(globalThis, 'cancelIdleCallback', {
      configurable: true,
      value: jest.fn(),
    });
    mutablePlatformEnv.isNative = false;
    mutablePlatformEnv.isWeb = true;
    mutablePlatformEnv.isDesktop = false;
    mockLocale = 'en-US';
    mockNetworkList = [];
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
    mockFetchMarketTokenList.mockReset();
    mockTransformApiItemToToken.mockClear();
    mockTrackNetworkLoading.mockReset();
    jest.mocked(getMarketHomeTokenListSeedForInit).mockReset();
  });

  afterEach(() => {
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
  });

  describe('desktop initial cached ranking', () => {
    const query = {
      networkId: 'evm--1',
      type: 'trending' as const,
      pollingInterval: 0,
    };
    const rowSymbols = (data: { symbol: string }[]) =>
      data.map((item) => item.symbol);
    function ranking(
      symbols: string[],
      change = '1',
    ): IMarketTokenListResponse {
      return {
        list: symbols.flatMap(
          (symbol) =>
            createResponse(`0x${symbol}`, symbol, symbol, change).list,
        ),
        total: 100,
      };
    }
    beforeEach(() => {
      mutablePlatformEnv.isWeb = false;
      mutablePlatformEnv.isDesktop = true;
    });

    it('paints cache immediately, refreshes quotes in place, then adopts the next poll ranking', async () => {
      const cached = ranking(['A', 'B', 'C']);
      const remote = ranking(['B', 'D', 'A'], '2');
      const first = createDeferred<IMarketTokenListResponse>();
      const second = createDeferred<IMarketTokenListResponse>();
      swrCacheUtils.set(cacheKey, cached);
      mockFetchMarketTokenList
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const { result, unmount } = renderHook(() =>
        useMarketTokenList({ ...query, pollingInterval: 100 }),
      );
      expect(rowSymbols(result.current.data)).toEqual(['A', 'B', 'C']);
      await act(async () => {
        first.resolve(remote);
        await first.promise;
      });
      await waitFor(() => expect(result.current.data[0].change24h).toBe(2));
      expect(rowSymbols(result.current.data)).toEqual(['A', 'B', 'C']);
      expect(result.current.data[2].change24h).toBe(1);
      expect(swrCacheUtils.get(cacheKey)).toMatchObject(remote);
      await act(async () => {
        second.resolve(remote);
        await second.promise;
      });
      await waitFor(() =>
        expect(rowSymbols(result.current.data)).toEqual(['B', 'D', 'A']),
      );
      unmount();
    });

    it.each(['refetch', 'network change'])(
      'adopts the latest ranking after %s and ignores the pending initial result',
      async (action) => {
        swrCacheUtils.set(cacheKey, ranking(['A', 'B']));
        const first = createDeferred<IMarketTokenListResponse>();
        mockFetchMarketTokenList
          .mockReturnValueOnce(first.promise)
          .mockResolvedValueOnce(ranking(['B', 'D']));
        const { result, rerender } = renderHook(
          ({ networkId }) => useMarketTokenList({ ...query, networkId }),
          { initialProps: { networkId: query.networkId } },
        );
        await waitFor(() =>
          expect(mockFetchMarketTokenList).toHaveBeenCalledTimes(1),
        );
        if (action === 'refetch') {
          await act(async () => result.current.refetch());
        } else {
          rerender({ networkId: 'evm--56' });
        }
        await waitFor(() =>
          expect(rowSymbols(result.current.data)).toEqual(['B', 'D']),
        );
        await act(async () => {
          first.resolve(ranking(['C', 'A']));
          await first.promise;
        });
        expect(rowSymbols(result.current.data)).toEqual(['B', 'D']);
      },
    );

    it.each([false, true])(
      'shows the remote ranking with no cached rows (empty entry=%s)',
      async (emptyEntry) => {
        if (emptyEntry) swrCacheUtils.set(cacheKey, ranking([]));
        mockFetchMarketTokenList.mockResolvedValueOnce(ranking(['B', 'A']));
        const { result } = renderHook(() => useMarketTokenList(query));
        expect(result.current.data).toEqual([]);
        await waitFor(() =>
          expect(rowSymbols(result.current.data)).toEqual(['B', 'A']),
        );
      },
    );

    it('clears cached rows when the first response is an authoritative empty ranking', async () => {
      swrCacheUtils.set(cacheKey, ranking(['A', 'B']));
      const empty = { list: [], total: 0 };
      mockFetchMarketTokenList.mockResolvedValueOnce(empty);
      const { result } = renderHook(() => useMarketTokenList(query));
      expect(rowSymbols(result.current.data)).toEqual(['A', 'B']);
      await waitFor(() => expect(result.current.data).toEqual([]));
      expect(swrCacheUtils.get(cacheKey)).toMatchObject(empty);
    });

    it('reconciles page one before appending the refreshed next page', async () => {
      swrCacheUtils.set(cacheKey, ranking(['A', 'B']));
      mockFetchMarketTokenList
        .mockResolvedValueOnce(ranking(['B', 'D']))
        .mockResolvedValueOnce(ranking(['E']));
      const { result } = renderHook(() => useMarketTokenList(query));
      await waitFor(() =>
        expect(result.current.isProvisionalFirstPageResult).toBe(false),
      );
      expect(rowSymbols(result.current.data)).toEqual(['A', 'B']);
      await act(async () => {
        await result.current.loadMore();
      });
      expect(mockFetchMarketTokenList.mock.calls[1][0].page).toBe(2);
      expect(rowSymbols(result.current.data)).toEqual(['B', 'D', 'E']);
    });
  });

  it('reuses unchanged API rows with missing token precision after refetch', async () => {
    const actualHelpers = jest.requireActual<
      typeof import('../utils/tokenListHelpers')
    >('../utils/tokenListHelpers');
    const previousImplementation =
      mockTransformApiItemToToken.getMockImplementation();
    mockTransformApiItemToToken.mockImplementation(
      actualHelpers.transformApiItemToToken,
    );
    mockFetchMarketTokenList.mockImplementation(async () => ({
      list: [
        {
          address: '0xtoken',
          name: 'Token',
          symbol: 'TOKEN',
          decimals: null as unknown as number,
        },
      ],
      total: 1,
    }));

    try {
      const { result } = renderHook(() =>
        useMarketTokenList({
          networkId: 'evm--1',
          pollingInterval: 0,
          type: 'trending',
        }),
      );
      await waitFor(() => expect(result.current.data).toHaveLength(1));
      const previousRows = result.current.data;
      await act(async () => result.current.refetch());

      expect(result.current.data[0]).toBe(previousRows[0]);
      expect(result.current.data).toBe(previousRows);
    } finally {
      if (previousImplementation) {
        mockTransformApiItemToToken.mockImplementation(previousImplementation);
      }
    }
  });

  it('takes the refreshed 24h quote of a row whose list columns stay the same', async () => {
    const actualHelpers = jest.requireActual<
      typeof import('../utils/tokenListHelpers')
    >('../utils/tokenListHelpers');
    const previousImplementation =
      mockTransformApiItemToToken.getMockImplementation();
    mockTransformApiItemToToken.mockImplementation(
      actualHelpers.transformApiItemToToken,
    );
    // The list shows the 1h figures, and the refresh leaves them as they are.
    const listed = {
      address: '0xtoken',
      name: 'Token',
      symbol: 'TOKEN',
      decimals: 18,
      price: '10',
      priceChange1hPercent: '-4',
      price1hAgo: '12.5',
      volume1h: '100',
    };
    mockFetchMarketTokenList
      .mockResolvedValueOnce({
        list: [
          {
            ...listed,
            priceChange24hPercent: '100',
            price24hAgo: '5',
            volume24h: '9000',
          },
        ],
        total: 1,
      })
      .mockResolvedValue({
        list: [
          {
            ...listed,
            priceChange24hPercent: '25',
            price24hAgo: '8',
            volume24h: '9500',
          },
        ],
        total: 1,
      });

    try {
      const { result } = renderHook(() =>
        useMarketTokenList({
          networkId: 'evm--1',
          pollingInterval: 0,
          timeRange: '1h',
          type: 'trending',
        }),
      );
      await waitFor(() => expect(result.current.data).toHaveLength(1));
      expect(
        actualHelpers.getMarketToken24hQuote(result.current.data[0]),
      ).toEqual({ change24h: 100, turnover: 9000 });
      await act(async () => result.current.refetch());

      // What Market detail opens with when the row is pressed now.
      expect(result.current.data[0]).toMatchObject({
        change24h: -4,
        turnover: 100,
      });
      expect(
        actualHelpers.getMarketToken24hQuote(result.current.data[0]),
      ).toEqual({ change24h: 25, turnover: 9500 });
    } finally {
      if (previousImplementation) {
        mockTransformApiItemToToken.mockImplementation(previousImplementation);
      }
    }
  });

  it('paints the default Trending seed before the remote response arrives', async () => {
    const seed = {
      ...createResponse('0xseed', 'Seed Token', 'SEED'),
      __fromSeed: true,
    };
    const remoteRequest = createDeferred<IMarketTokenListResponse>();
    jest.mocked(getMarketHomeTokenListSeedForInit).mockReturnValue(seed);
    mockFetchMarketTokenList
      .mockResolvedValueOnce(seed)
      .mockReturnValue(remoteRequest.promise);
    const renderedTokenIds: string[][] = [];
    const { result } = renderHook(() => {
      const value = useMarketTokenList({
        networkId: 'onekeyall--0',
        pollingInterval: 0,
        type: 'trending',
        timeRange: '1h',
        useApiDefaultSort: true,
      });
      renderedTokenIds.push(value.data.map((item) => item.id));
      return value;
    });

    expect(renderedTokenIds[0]).toEqual(['0xseed']);
    await waitFor(() =>
      expect(mockFetchMarketTokenList).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: '',
          sortBy: undefined,
          sortType: undefined,
        }),
        { forceRemote: true },
      ),
    );
    await act(async () => {
      remoteRequest.resolve(
        createResponse('0xremote', 'Remote Token', 'REMOTE'),
      );
      await remoteRequest.promise;
    });
    await waitFor(() =>
      expect(result.current.data.map((item) => item.id)).toEqual(['0xremote']),
    );
  });

  it('does not show the default Trending seed for an explicitly sorted query', () => {
    jest.mocked(getMarketHomeTokenListSeedForInit).mockReturnValue({
      ...createResponse('0xseed', 'Seed Token', 'SEED'),
      __fromSeed: true,
    });
    mockFetchMarketTokenList.mockReturnValue(
      createDeferred<IMarketTokenListResponse>().promise,
    );
    const { result } = renderHook(() =>
      useMarketTokenList({
        networkId: 'onekeyall--0',
        pollingInterval: 0,
        type: 'trending',
        timeRange: '1h',
      }),
    );

    expect(result.current.data).toEqual([]);
  });

  it('keeps the switching skeleton until a successful response is transformed', async () => {
    const remoteResponse = createResponse('0xremote', 'Remote Token', 'REMOTE');
    const remoteRequest = createDeferred<IMarketTokenListResponse>();
    const renderedStates: Array<{
      data: string[];
      isLoading: boolean | undefined;
      isNetworkSwitching: boolean;
    }> = [];

    mockFetchMarketTokenList.mockReturnValueOnce(remoteRequest.promise);

    function Probe() {
      const result = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      renderedStates.push({
        data: result.data.map((item) => item.id),
        isLoading: result.isLoading,
        isNetworkSwitching: result.isNetworkSwitching,
      });
      return null;
    }

    render(<Probe />);

    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      remoteRequest.resolve(remoteResponse);
      await remoteRequest.promise;
    });

    await waitFor(() => {
      expect(renderedStates.at(-1)).toMatchObject({
        data: ['0xremote'],
        isNetworkSwitching: false,
      });
    });
    expect(
      renderedStates.some(
        (state) =>
          state.isLoading === false &&
          !state.isNetworkSwitching &&
          state.data.length === 0,
      ),
    ).toBe(false);
  });

  it('clears stale rows when a network switch request fails', async () => {
    const failedRequest = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList
      .mockResolvedValueOnce(createResponse('0xold', 'Old Token', 'OLD'))
      .mockReturnValueOnce(failedRequest.promise);

    const { result, rerender } = renderHook(
      ({ networkId }) =>
        useMarketTokenList({
          networkId,
          pollingInterval: 0,
          type: 'trending',
        }),
      { initialProps: { networkId: 'evm--1' } },
    );

    await waitFor(() => {
      expect(result.current.data.map((item) => item.id)).toEqual(['0xold']);
    });

    rerender({ networkId: 'evm--137' });
    await waitFor(() => {
      expect(result.current.isNetworkSwitching).toBe(true);
    });
    expect(result.current.data).toEqual([]);

    await act(async () => {
      failedRequest.reject(new Error('request failed'));
      await failedRequest.promise.catch(() => undefined);
    });

    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: [],
        isLoading: false,
        isNetworkSwitching: false,
      });
    });
  });

  it('keeps the current scope when an earlier first-page request rejects', async () => {
    const staleRequest = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList
      .mockReturnValueOnce(staleRequest.promise)
      .mockResolvedValueOnce(createResponse('0xcurrent', 'Current', 'CURRENT'));
    const { result, rerender } = renderHook(
      ({ networkId }) =>
        useMarketTokenList({ networkId, pollingInterval: 0, type: 'trending' }),
      { initialProps: { networkId: 'evm--1' } },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(true));
    rerender({ networkId: 'evm--137' });
    await waitFor(() =>
      expect(result.current.data.map((item) => item.id)).toEqual(['0xcurrent']),
    );
    await act(async () => {
      staleRequest.reject(new Error('stale scope failed'));
      await staleRequest.promise.catch(() => undefined);
    });
    expect(result.current.data.map((item) => item.id)).toEqual(['0xcurrent']);
    expect(result.current.isNetworkSwitching).toBe(false);
  });

  it('keeps the switching skeleton until a retry response is transformed', async () => {
    const failedRequest = createDeferred<IMarketTokenListResponse>();
    const recoveredRequest = createDeferred<IMarketTokenListResponse>();
    const renderedStates: Array<{
      data: string[];
      isLoading: boolean | undefined;
      isNetworkSwitching: boolean;
    }> = [];
    mockFetchMarketTokenList
      .mockReturnValueOnce(failedRequest.promise)
      .mockReturnValueOnce(recoveredRequest.promise);

    const { result } = renderHook(() => {
      const value = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      renderedStates.push({
        data: value.data.map((item) => item.id),
        isLoading: value.isLoading,
        isNetworkSwitching: value.isNetworkSwitching,
      });
      return value;
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });
    await act(async () => {
      failedRequest.reject(new Error('request failed'));
      await failedRequest.promise.catch(() => undefined);
    });
    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: [],
        isLoading: false,
        isNetworkSwitching: false,
      });
    });

    const retryRenderStart = renderedStates.length;
    let retryPromise: Promise<void> | undefined;
    act(() => {
      retryPromise = result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(true);
    });
    await act(async () => {
      recoveredRequest.resolve(
        createResponse('0xrecovered', 'Recovered Token', 'RECOVERED'),
      );
      await retryPromise;
    });

    await waitFor(() => {
      expect(result.current.data.map((item) => item.id)).toEqual([
        '0xrecovered',
      ]);
    });
    expect(
      renderedStates
        .slice(retryRenderStart)
        .some(
          (state) =>
            state.isLoading === false &&
            !state.isNetworkSwitching &&
            state.data.length === 0,
        ),
    ).toBe(false);
  });

  it('renders SWR rows on the first frame, then replaces and caches the remote page', async () => {
    const cachedResponse = createResponse('0xcached', 'Cached Token', 'CACHED');
    const remoteResponse = createResponse('0xremote', 'Remote Token', 'REMOTE');
    const remoteRequest = createDeferred<IMarketTokenListResponse>();
    const renderedTokenIds: string[][] = [];

    swrCacheUtils.set(cacheKey, cachedResponse);
    mockFetchMarketTokenList.mockReturnValueOnce(remoteRequest.promise);

    function Probe() {
      const result = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      renderedTokenIds.push(result.data.map((item) => item.id));
      return null;
    }

    render(<Probe />);

    expect(renderedTokenIds[0]).toEqual(['0xcached']);
    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'evm--1',
          page: 1,
          type: 'trending',
        }),
        { forceRemote: true },
      );
    });

    await act(async () => {
      remoteRequest.resolve(remoteResponse);
      await remoteRequest.promise;
    });

    await waitFor(() => {
      expect(renderedTokenIds.at(-1)).toEqual(['0xremote']);
    });
    expect(swrCacheUtils.get<IMarketTokenListResponse>(cacheKey)).toMatchObject(
      remoteResponse,
    );
  });

  it('replaces a missing price change when a refresh returns zero', async () => {
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList
      .mockResolvedValueOnce(createResponse('0xtoken', 'Token', 'TOKEN', '-'))
      .mockResolvedValueOnce(createResponse('0xtoken', 'Token', 'TOKEN', '0'));

    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    render(<Probe />);

    await waitFor(() => {
      expect(latestResult?.data[0]?.priceChangeRaw).toBe('-');
    });

    await act(async () => {
      latestResult?.refresh();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(latestResult?.data[0]?.priceChangeRaw).toBe('0');
    });
  });

  it('replays native SWR rows synchronously without using the web seed path', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    const cachedResponse = createResponse('0xcached', 'Cached Token', 'CACHED');
    const remoteRequest = createDeferred<IMarketTokenListResponse>();
    const renderedTokenIds: string[][] = [];

    swrCacheUtils.set(cacheKey, cachedResponse);
    mockFetchMarketTokenList.mockReturnValueOnce(remoteRequest.promise);

    function Probe() {
      const result = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      renderedTokenIds.push(result.data.map((item) => item.id));
      return null;
    }

    render(<Probe />);

    expect(renderedTokenIds[0]).toEqual(['0xcached']);
    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'evm--1',
          page: 1,
          type: 'trending',
        }),
        undefined,
      );
    });
  });

  it('requests the current locale immediately after it changes', async () => {
    mockFetchMarketTokenList.mockResolvedValue(
      createResponse('0xremote', 'Remote Token', 'REMOTE'),
    );

    function Probe() {
      useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    const { rerender } = render(<Probe />);

    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledTimes(1);
    });

    mockLocale = 'zh-CN';
    rerender(<Probe />);

    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledTimes(2);
    });
  });

  it('passes dynamic Market network logos to token transformation', async () => {
    mockNetworkList = [
      {
        networkId: 'evm--143',
        index: 1,
        name: 'Monad',
        logoUrl: 'https://example.com/monad.png',
        explorerUrl: 'https://example.com',
        chainId: '143',
      },
    ];
    mockFetchMarketTokenList.mockResolvedValue({
      list: [
        {
          address: '0xmonad',
          name: 'Monad Token',
          symbol: 'MON',
          decimals: 18,
          networkId: 'evm--143',
        },
      ],
      total: 1,
    });

    function Probe() {
      useMarketTokenList({
        networkId: 'evm--143',
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    render(<Probe />);

    await waitFor(() => {
      const transformOptions = mockTransformApiItemToToken.mock.calls.find(
        ([item]) => item.address === '0xmonad',
      )?.[1];
      expect(transformOptions?.networkLogoUri).toBe(
        'https://example.com/monad.png',
      );
      expect(transformOptions?.networkLogoUriMap?.get('evm--143')).toBe(
        'https://example.com/monad.png',
      );
    });
  });

  it('keeps loaded pages and uses the latest logos when config resolves before page 2', async () => {
    const pageTwoRequest = createDeferred<IMarketTokenListResponse>();
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    let loadMorePromise: Promise<void> | undefined;

    mockFetchMarketTokenList.mockResolvedValueOnce({
      list: [
        {
          address: '0xpage1',
          name: 'Page One',
          symbol: 'ONE',
          decimals: 18,
          networkId: 'evm--143',
        },
      ],
      total: 2,
    });

    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--143',
        pageSize: 1,
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    const view = render(<Probe />);
    await waitFor(() => expect(latestResult?.canLoadMore).toBe(true));

    mockFetchMarketTokenList.mockReturnValueOnce(pageTwoRequest.promise);
    await act(async () => {
      loadMorePromise = latestResult?.loadMore();
      await Promise.resolve();
    });

    mockNetworkList = [
      {
        networkId: 'evm--143',
        index: 1,
        name: 'Monad',
        logoUrl: 'https://example.com/monad.png',
        explorerUrl: 'https://example.com',
        chainId: '143',
      },
    ];
    view.rerender(<Probe />);
    await waitFor(() => {
      expect(latestResult?.data).toHaveLength(1);
      expect(latestResult?.data[0]?.networkLogoUri).toBe(
        'https://example.com/monad.png',
      );
    });

    await act(async () => {
      pageTwoRequest.resolve({
        list: [
          {
            address: '0xpage2',
            name: 'Page Two',
            symbol: 'TWO',
            decimals: 18,
            networkId: 'evm--143',
          },
        ],
        total: 2,
      });
      await loadMorePromise;
    });

    await waitFor(() => {
      expect(latestResult?.data).toHaveLength(2);
      expect(
        latestResult?.data.every(
          (item) => item.networkLogoUri === 'https://example.com/monad.png',
        ),
      ).toBe(true);
    });
  });

  it('deduplicates overlapping native ranking pages without losing page progress', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList.mockImplementation(async ({ page }) =>
      page === 1
        ? {
            list: [
              {
                address: '0xDuplicate',
                name: 'Page One',
                symbol: 'ONE',
                decimals: 18,
              },
            ],
            total: 2,
          }
        : {
            list: [
              {
                address: '0xduplicate',
                name: 'Moved Ranking',
                symbol: 'ONE',
                decimals: 18,
              },
              {
                address: '0xunique',
                name: 'Page Two',
                symbol: 'TWO',
                decimals: 18,
              },
            ],
            total: 2,
          },
    );

    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pageSize: 1,
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    render(<Probe />);
    await waitFor(() => expect(latestResult?.canLoadMore).toBe(true));
    await act(async () => latestResult?.loadMore());
    await waitFor(() => {
      expect(latestResult?.data.map((item) => item.id)).toEqual([
        '0xDuplicate',
        '0xunique',
      ]);
      expect(latestResult?.currentPage).toBe(2);
    });
  });

  it('refreshes every loaded page without resetting pagination when config resolves later', async () => {
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;

    mockFetchMarketTokenList
      .mockResolvedValueOnce({
        list: [
          {
            address: '0xpage1',
            name: 'Page One',
            symbol: 'ONE',
            decimals: 18,
            networkId: 'evm--143',
          },
        ],
        total: 2,
      })
      .mockResolvedValueOnce({
        list: [
          {
            address: '0xpage2',
            name: 'Page Two',
            symbol: 'TWO',
            decimals: 18,
            networkId: 'evm--143',
          },
        ],
        total: 2,
      });

    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--143',
        pageSize: 1,
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }

    const view = render(<Probe />);
    await waitFor(() => expect(latestResult?.canLoadMore).toBe(true));

    await act(async () => {
      await latestResult?.loadMore();
    });
    await waitFor(() => {
      expect(latestResult?.data).toHaveLength(2);
      expect(latestResult?.currentPage).toBe(2);
    });

    mockNetworkList = [
      {
        networkId: 'evm--143',
        index: 1,
        name: 'Monad',
        logoUrl: 'https://example.com/monad.png',
        explorerUrl: 'https://example.com',
        chainId: '143',
      },
    ];
    view.rerender(<Probe />);

    await waitFor(() => {
      expect(latestResult?.data).toHaveLength(2);
      expect(latestResult?.currentPage).toBe(2);
      expect(
        latestResult?.data.every(
          (item) => item.networkLogoUri === 'https://example.com/monad.png',
        ),
      ).toBe(true);
    });
  });

  it('shows the bootstrap rows immediately with the API default order, then refreshes them', async () => {
    jest.mocked(getMarketHomeTokenListSeedForInit).mockReturnValue({
      ...createResponse('0xseed', 'Seed Token', 'SEED'),
      __fromSeed: true,
    });
    const remoteRequest = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockReturnValue(remoteRequest.promise);
    const { result } = renderHook(() =>
      useMarketTokenList({
        networkId: 'onekeyall--0',
        pollingInterval: 0,
        type: 'trending',
        timeRange: '1h',
        useApiDefaultSort: true,
      }),
    );
    expect(result.current.data.map((item) => item.symbol)).toEqual(['SEED']);

    await waitFor(() => {
      expect(mockFetchMarketTokenList).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: '',
          page: 1,
          sortBy: undefined,
          sortType: undefined,
          type: 'trending',
        }),
        undefined,
      );
    });
    await act(async () => {
      remoteRequest.resolve(
        createResponse('0xremote', 'Remote Token', 'REMOTE'),
      );
      await remoteRequest.promise;
    });
    expect(result.current.data.map((item) => item.symbol)).toEqual(['REMOTE']);
  });
  it('ends native network-switch loading on failure and recovers through refetch', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList.mockRejectedValue(new Error('offline'));
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }
    render(<Probe />);
    await waitFor(() => expect(latestResult?.isError).toBe(true));
    expect(latestResult?.isLoading).toBe(false);
    expect(latestResult?.isNetworkSwitching).toBe(false);
    expect(latestResult?.data).toEqual([]);
    mockFetchMarketTokenList.mockImplementation(async (_params, options) => {
      if (!options?.forceRemote) {
        return Promise.reject(new Error('cached offline failure'));
      }
      return createResponse('0xremote', 'Remote Token', 'REMOTE');
    });
    await act(async () => latestResult?.refetch());
    expect(latestResult?.isError).toBe(false);
    expect(latestResult?.data[0]?.id).toBe('0xremote');
  });

  it('exposes a desktop Retry path after the first token list request fails', async () => {
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList.mockRejectedValue(new Error('offline'));
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'robinhood_meme',
      });
      return null;
    }
    render(<Probe />);
    await waitFor(() => expect(latestResult?.isError).toBe(true));
    expect(latestResult?.isLoading).toBe(false);
    expect(latestResult?.data).toEqual([]);
    mockFetchMarketTokenList.mockImplementation(async (_params, options) => {
      if (!options?.forceRemote) {
        return Promise.reject(new Error('cached offline failure'));
      }
      return createResponse('0xremote', 'Remote Token', 'REMOTE');
    });
    await act(async () => latestResult?.refetch());
    expect(latestResult?.isError).toBe(false);
    expect(latestResult?.data[0]?.id).toBe('0xremote');
  });

  it('ends native cold-start loading when the network is initialized after mount', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList.mockRejectedValue(new Error('offline'));
    function Probe({ networkId }: { networkId: string }) {
      latestResult = useMarketTokenList({
        networkId,
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }
    const { rerender } = render(<Probe networkId="" />);
    await act(async () => latestResult?.refetch());
    expect(mockFetchMarketTokenList).not.toHaveBeenCalled();
    rerender(<Probe networkId="evm--1" />);
    await waitFor(() => expect(latestResult?.isError).toBe(true));
    expect(latestResult?.isLoading).toBe(false);
    expect(latestResult?.isNetworkSwitching).toBe(false);
    expect(latestResult?.data).toEqual([]);
    mockFetchMarketTokenList.mockResolvedValue(
      createResponse('0xremote', 'Remote Token', 'REMOTE'),
    );
    await act(async () => latestResult?.refetch());
    expect(latestResult?.isError).toBe(false);
    expect(latestResult?.isLoading).toBe(false);
    expect(latestResult?.data[0]?.id).toBe('0xremote');
  });

  it('keeps native rows when an offline refresh uses the last successful response', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    mockFetchMarketTokenList.mockResolvedValue(
      createResponse('0xremote', 'Remote Token', 'REMOTE'),
    );
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        type: 'trending',
      });
      return null;
    }
    render(<Probe />);
    await waitFor(() => expect(latestResult?.data[0]?.id).toBe('0xremote'));
    mockFetchMarketTokenList.mockRejectedValue(new Error('offline'));
    await act(async () => latestResult?.refetch());
    expect(latestResult?.isError).toBe(true);
    expect(latestResult?.data[0]?.id).toBe('0xremote');
    expect(latestResult?.isLoading).toBe(false);
  });

  it('starts only one native page request for concurrent end-reached events', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    const nextPage = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockImplementation(async ({ page }) =>
      page === 1
        ? { ...createResponse('first', 'First', 'FIRST'), total: 4 }
        : nextPage.promise,
    );
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 1,
        type: 'trending',
      });
      return null;
    }
    render(<Probe />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );
    let requests: Promise<void>[] = [];
    act(() => {
      if (latestResult) {
        requests = [latestResult.loadMore(), latestResult.loadMore()];
      }
    });
    const nextPageCalls = mockFetchMarketTokenList.mock.calls.filter(
      ([params]) => params.page === 2,
    ).length;
    await act(async () => {
      nextPage.resolve({
        ...createResponse('second', 'Second', 'SECOND'),
        total: 4,
      });
      await Promise.all(requests);
    });
    expect(nextPageCalls).toBe(1);
    expect(latestResult?.data.map((item) => item.id)).toEqual([
      'first',
      'second',
    ]);
  });

  it.each([false, true])(
    'holds a failed page until an explicit load-more retry (native=%s)',
    async (isNative) => {
      mutablePlatformEnv.isNative = isNative;
      mutablePlatformEnv.isWeb = !isNative;
      let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
      let loadMoreAttempt = 0;
      mockFetchMarketTokenList.mockImplementation(async ({ page }) => {
        if (page === 1) {
          return {
            ...createResponse('first', 'First', 'FIRST'),
            total: 2,
          };
        }
        loadMoreAttempt += 1;
        if (loadMoreAttempt === 1) {
          throw new OneKeyLocalError('offline');
        }
        return {
          ...createResponse('second', 'Second', 'SECOND'),
          total: 2,
        };
      });
      function Probe() {
        latestResult = useMarketTokenList({
          networkId: 'evm--1',
          pollingInterval: 0,
          pageSize: 1,
          type: 'trending',
        });
        return null;
      }
      render(<Probe />);
      await waitFor(() => expect(latestResult?.canLoadMore).toBe(true));

      const beforeFailure = latestResult?.data;
      await act(async () => latestResult?.loadMore());
      expect(latestResult?.data).toEqual(beforeFailure);
      expect(loadMoreAttempt).toBe(1);
      expect(latestResult?.isLoadMoreError).toBe(true);
      expect(latestResult?.canLoadMore).toBe(true);

      await act(async () => latestResult?.loadMore());
      expect(latestResult?.isLoadMoreError).toBe(false);
      expect(latestResult?.data.map((item) => item.id)).toEqual([
        'first',
        'second',
      ]);
    },
  );

  it('does not append an old native page after a refreshed first page', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    const nextPage = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockImplementation(async ({ page }) =>
      page === 1
        ? { ...createResponse('first', 'First', 'FIRST'), total: 4 }
        : nextPage.promise,
    );
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 1,
        type: 'trending',
      });
      return null;
    }
    render(<Probe />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );
    let pending: Promise<void> | undefined;
    act(() => {
      pending = latestResult?.loadMore();
    });
    expect(latestResult?.isLoadingMore).toBe(true);
    mockFetchMarketTokenList.mockResolvedValue({
      ...createResponse('fresh', 'Fresh', 'FRESH'),
      total: 4,
    });
    await act(async () => latestResult?.refetch());
    await act(async () => {
      nextPage.resolve({
        ...createResponse('stale', 'Stale', 'STALE'),
        total: 4,
      });
      await pending;
    });
    expect(latestResult?.data.map((item) => item.id)).toEqual(['fresh']);
    expect(latestResult?.currentPage).toBe(1);
    expect(latestResult?.isLoadingMore).toBe(false);
  });

  it('keeps current native pagination loading when an old category finishes', async () => {
    mutablePlatformEnv.isNative = true;
    mutablePlatformEnv.isWeb = false;
    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    const oldPage = createDeferred<IMarketTokenListResponse>();
    const newPage = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockImplementation(async ({ page, category }) => {
      if (page !== 1)
        return category === 'old' ? oldPage.promise : newPage.promise;
      return { ...createResponse(category || '', 'Token', 'TOKEN'), total: 4 };
    });
    function Probe({ category }: { category: string }) {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 1,
        type: 'trending',
        category,
      });
      return null;
    }
    const view = render(<Probe category="old" />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );
    let oldRequest: Promise<void> | undefined;
    act(() => {
      oldRequest = latestResult?.loadMore();
    });
    view.rerender(<Probe category="new" />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );
    let newRequest: Promise<void> | undefined;
    act(() => {
      newRequest = latestResult?.loadMore();
    });
    await act(async () => {
      oldPage.resolve(createResponse('stale', 'Stale', 'STALE'));
      await oldRequest;
    });
    const loadingAfterOldCompletion = latestResult?.isLoadingMore;
    await act(async () => {
      newPage.resolve(createResponse('current', 'Current', 'CURRENT'));
      await newRequest;
    });
    expect(loadingAfterOldCompletion).toBe(true);
    expect(latestResult?.data.map((item) => item.id)).toEqual([
      'new',
      'current',
    ]);
    expect(latestResult?.isLoadingMore).toBe(false);
  });

  it('keeps isLoading true on the transition render when sort or query changes without cache (OK-61779)', async () => {
    const snapshots: Array<{
      sortBy?: string;
      sortType?: 'asc' | 'desc';
      count: number;
      isLoading: boolean;
    }> = [];
    const sortedDeferred = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockImplementation(async ({ sortBy }) => {
      if (sortBy === 'liquidity') {
        return sortedDeferred.promise;
      }
      return createResponse('initial', 'Initial', 'INIT');
    });

    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    function Probe() {
      const result = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 20,
        type: 'trending',
      });
      latestResult = result;
      snapshots.push({
        sortBy: result.sortBy,
        sortType: result.sortType,
        count: result.data.length,
        isLoading: result.isLoading,
      });
      return null;
    }

    render(<Probe />);
    await waitFor(() =>
      expect(latestResult?.data.map((item) => item.id)).toEqual(['initial']),
    );
    await waitFor(() => expect(latestResult?.isLoading).toBe(false));

    snapshots.length = 0;
    act(() => {
      latestResult?.setSortBy('liquidity');
      latestResult?.setSortType('asc');
    });

    // No render during the sort transition may expose empty data with isLoading=false.
    expect(snapshots.some((snap) => snap.count === 0 && !snap.isLoading)).toBe(
      false,
    );
    expect(latestResult?.isLoading).toBe(true);

    await act(async () => {
      sortedDeferred.resolve({ list: [], total: 0 });
      await sortedDeferred.promise;
    });

    await waitFor(() => expect(latestResult?.isLoading).toBe(false));
    expect(latestResult?.data).toEqual([]);
  });

  it('clears pending loading state when a newly sorted query fails (OK-61779)', async () => {
    const failedDeferred = createDeferred<IMarketTokenListResponse>();
    mockFetchMarketTokenList.mockImplementation(async ({ sortBy }) => {
      if (sortBy === 'mc') {
        return failedDeferred.promise;
      }
      return createResponse('initial', 'Initial', 'INIT');
    });

    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    function Probe() {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 20,
        type: 'trending',
      });
      return null;
    }

    render(<Probe />);
    await waitFor(() => expect(latestResult?.isLoading).toBe(false));

    act(() => {
      latestResult?.setSortBy('mc');
      latestResult?.setSortType('desc');
    });
    expect(latestResult?.isLoading).toBe(true);

    await act(async () => {
      failedDeferred.reject(new Error('network error'));
      await failedDeferred.promise.catch(() => undefined);
    });

    await waitFor(() => expect(latestResult?.isLoading).toBe(false));
    expect(latestResult?.isError).toBe(true);
    expect(latestResult?.data).toEqual([]);
  });

  it('bypasses service cache on same-query revalidation after cooldown and pauses inactive tabs (OK-62112)', async () => {
    let now = 5_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      mutablePlatformEnv.isWeb = false;
      mutablePlatformEnv.isNative = true;
      mockFetchMarketTokenList.mockResolvedValue(
        createResponse('tok1', 'Token 1', 'TK1'),
      );

      let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
      const Probe = ({
        category,
        isTabActive = true,
      }: {
        category: string;
        isTabActive?: boolean;
      }) => {
        latestResult = useMarketTokenList({
          networkId: 'evm--1',
          pollingInterval: 0,
          pageSize: 20,
          type: category,
          isTabActive,
        });
        return null;
      };

      const view = render(<Probe category="trending" />);
      await waitFor(() =>
        expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
      );
      expect(mockFetchMarketTokenList).toHaveBeenCalled();
      for (const [, options] of mockFetchMarketTokenList.mock.calls) {
        expect(options).toBeUndefined();
      }

      // Same-query revalidation after >= 3s bypasses ServiceMarketV2 memoizee cache.
      mockFetchMarketTokenList.mockClear();
      now += 3500;
      await act(async () => {
        latestResult?.refresh();
        await Promise.resolve();
      });
      await waitFor(() =>
        expect(mockFetchMarketTokenList).toHaveBeenCalledTimes(1),
      );
      expect(mockFetchMarketTokenList).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'trending' }),
        { forceRemote: true },
      );

      // An inactive sibling tab pauses focus-gated refreshes until active again.
      mockFetchMarketTokenList.mockClear();
      now += 4000;
      view.rerender(<Probe category="trending" isTabActive={false} />);
      await act(async () => {
        latestResult?.refresh();
        await Promise.resolve();
      });
      expect(mockFetchMarketTokenList).not.toHaveBeenCalled();

      // Switching to a different active query does NOT pass forceRemote on its initial load.
      mockFetchMarketTokenList.mockClear();
      now += 4000;
      view.rerender(<Probe category="meme" isTabActive />);
      await waitFor(() =>
        expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
      );
      expect(mockFetchMarketTokenList).toHaveBeenCalled();
      expect(mockFetchMarketTokenList.mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({ type: 'meme' }),
      );
      expect(mockFetchMarketTokenList.mock.calls[0]?.[1]).toBeUndefined();
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('preserves already-loaded paginated rows across tab switches while explicit refetch resets to page 1 (OK-62112)', async () => {
    mutablePlatformEnv.isWeb = false;
    mutablePlatformEnv.isNative = true;
    let firstPageSymbol = 'P1';
    mockFetchMarketTokenList.mockImplementation(async ({ page }) =>
      page === 1
        ? {
            ...createResponse('page1', 'Page 1', firstPageSymbol),
            total: 4,
          }
        : {
            ...createResponse('page2', 'Page 2', 'P2'),
            total: 4,
          },
    );

    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    const Probe = ({ isTabActive }: { isTabActive: boolean }) => {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 1,
        type: 'trending',
        isTabActive,
      });
      return null;
    };

    const view = render(<Probe isTabActive />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );

    await act(async () => {
      await latestResult?.loadMore();
    });
    await waitFor(() =>
      expect(latestResult?.data.map((item) => item.id)).toEqual([
        'page1',
        'page2',
      ]),
    );
    expect(latestResult?.currentPage).toBe(2);

    // Switch away to another pager tab, then return: focus revalidation refreshes
    // page 1 while keeping already-loaded page 2 intact.
    firstPageSymbol = 'P1-NEW';
    view.rerender(<Probe isTabActive={false} />);
    view.rerender(<Probe isTabActive />);

    await waitFor(() => expect(latestResult?.data[0]?.symbol).toBe('P1-NEW'));
    expect(latestResult?.data.map((item) => item.id)).toEqual([
      'page1',
      'page2',
    ]);
    expect(latestResult?.currentPage).toBe(2);

    // Explicit refetch still resets to page 1.
    firstPageSymbol = 'P1-RESET';
    await act(async () => {
      await latestResult?.refetch();
    });
    await waitFor(() =>
      expect(latestResult?.data.map((item) => item.id)).toEqual(['page1']),
    );
    expect(latestResult?.data[0]?.symbol).toBe('P1-RESET');
    expect(latestResult?.currentPage).toBe(1);
  });

  it('drops displaced page-1 rows during paginated refresh and clears hasReachedEnd when total grows (OK-62112)', async () => {
    mutablePlatformEnv.isWeb = false;
    mutablePlatformEnv.isNative = true;
    let firstPageList = [
      { address: 'a1', name: 'A1', symbol: 'A1', decimals: 18 },
      { address: 'a2', name: 'A2', symbol: 'A2', decimals: 18 },
    ];
    let total = 4;
    let page3List: IMarketTokenListResponse['list'] = [];
    const requestedPages: number[] = [];
    mockFetchMarketTokenList.mockImplementation(async ({ page }) => {
      requestedPages.push(page ?? 1);
      if (page === 1) {
        return { list: firstPageList, total };
      }
      if (page === 2) {
        return {
          list: [
            { address: 'b1', name: 'B1', symbol: 'B1', decimals: 18 },
            { address: 'b2', name: 'B2', symbol: 'B2', decimals: 18 },
          ],
          total,
        };
      }
      return { list: page3List, total };
    });

    let latestResult: ReturnType<typeof useMarketTokenList> | undefined;
    const Probe = ({ isTabActive }: { isTabActive: boolean }) => {
      latestResult = useMarketTokenList({
        networkId: 'evm--1',
        pollingInterval: 0,
        pageSize: 2,
        type: 'trending',
        isTabActive,
      });
      return null;
    };

    const view = render(<Probe isTabActive />);
    await waitFor(() =>
      expect(latestResult?.isProvisionalFirstPageResult).toBe(false),
    );

    // Load page 2 -> 4 rows loaded.
    await act(async () => {
      await latestResult?.loadMore();
    });
    expect(latestResult?.data.map((item) => item.id)).toEqual([
      'a1',
      'a2',
      'b1',
      'b2',
    ]);
    expect(latestResult?.currentPage).toBe(2);

    // Total grows to 6, but page 3 is momentarily empty -> sets hasReachedEnd.
    total = 6;
    view.rerender(<Probe isTabActive={false} />);
    view.rerender(<Probe isTabActive />);
    await waitFor(() => expect(latestResult?.totalCount).toBe(6));
    await act(async () => {
      await latestResult?.loadMore();
    });
    expect(latestResult?.canLoadMore).toBe(false);

    // Next refresh introduces a new page-1 token (displacing a2) and reports total=8.
    // Displaced a2 must NOT be kept in tailRows (row count stays 4, not 5),
    // and hasReachedEnd must clear so page 3 is requested (not skipped to page 4).
    firstPageList = [
      { address: 'new1', name: 'NEW1', symbol: 'NEW1', decimals: 18 },
      { address: 'a1', name: 'A1', symbol: 'A1', decimals: 18 },
    ];
    total = 8;
    page3List = [
      { address: 'c1', name: 'C1', symbol: 'C1', decimals: 18 },
      { address: 'c2', name: 'C2', symbol: 'C2', decimals: 18 },
    ];
    requestedPages.length = 0;

    view.rerender(<Probe isTabActive={false} />);
    view.rerender(<Probe isTabActive />);

    await waitFor(() =>
      expect(latestResult?.data.map((item) => item.id)).toEqual([
        'new1',
        'a1',
        'b1',
        'b2',
      ]),
    );
    expect(latestResult?.currentPage).toBe(2);
    expect(latestResult?.canLoadMore).toBe(true);

    await act(async () => {
      await latestResult?.loadMore();
    });
    expect(requestedPages).toContain(3);
    expect(requestedPages).not.toContain(4);
    expect(latestResult?.data.map((item) => item.id)).toEqual([
      'new1',
      'a1',
      'b1',
      'b2',
      'c1',
      'c2',
    ]);
  });
});
