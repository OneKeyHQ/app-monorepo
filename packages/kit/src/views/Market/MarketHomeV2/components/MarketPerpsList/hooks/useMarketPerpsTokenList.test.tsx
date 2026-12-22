/** @jest-environment jsdom */
import { act, render, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IMarketPerpsTokenListData } from '@onekeyhq/shared/types/marketV2';

import { useMarketPerpsTokenList } from './useMarketPerpsTokenList';

const mockFetchMarketPerpsTokenList = jest.fn<
  Promise<IMarketPerpsTokenListData>,
  [{ category?: string }]
>();
const mockGetTokenSearchAliases = jest.fn<
  Promise<Record<string, string[]>>,
  []
>();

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

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketPerpsTokenList: (params: { category?: string }) =>
        mockFetchMarketPerpsTokenList(params),
    },
    serviceHyperliquid: {
      getTokenSearchAliases: () => mockGetTokenSearchAliases(),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isWeb: true },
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

function createPerpsResponse(name: string): IMarketPerpsTokenListData {
  return {
    updatedAt: Date.now(),
    tokens: [
      {
        name,
        displayName: name,
        maxLeverage: 20,
        tokenImageUrl: `https://example.com/${name}.png`,
        markPrice: '100',
        prevDayPrice: '95',
        change24hPercent: 5.26,
        volume24h: '1000000',
        openInterest: '500000',
        fundingRate: '0.0001',
      },
    ],
  };
}

describe('useMarketPerpsTokenList category transitions (OK-61779)', () => {
  const mutablePlatformEnv = platformEnv as {
    isNative: boolean;
    isWeb: boolean;
  };
  let pendingPollingWaits: Array<ReturnType<typeof createDeferred<void>>> = [];
  let unhandledRejections: unknown[] = [];
  const handleUnhandledRejection = (reason: unknown) => {
    unhandledRejections.push(reason);
  };

  async function flushPendingPollingWaits() {
    const waits = pendingPollingWaits.splice(0);
    await act(async () => {
      waits.forEach((waitDeferred) => waitDeferred.resolve(undefined));
      await Promise.all(waits.map((waitDeferred) => waitDeferred.promise));
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  beforeEach(() => {
    mutablePlatformEnv.isNative = false;
    mutablePlatformEnv.isWeb = true;
    pendingPollingWaits = [];
    unhandledRejections = [];
    process.on('unhandledRejection', handleUnhandledRejection);
    jest.spyOn(timerUtils, 'wait').mockImplementation(() => {
      const waitDeferred = createDeferred<void>();
      pendingPollingWaits.push(waitDeferred);
      return waitDeferred.promise;
    });
    mockFetchMarketPerpsTokenList.mockReset();
    mockGetTokenSearchAliases.mockReset();
    mockGetTokenSearchAliases.mockResolvedValue({});
  });

  afterEach(() => {
    process.off('unhandledRejection', handleUnhandledRejection);
    jest.restoreAllMocks();
  });

  it('keeps isLoading true on the transition render when switching categories without flashing empty', async () => {
    const snapshots: Array<{
      categoryId: string;
      count: number;
      isLoading: boolean;
    }> = [];
    const stocksDeferred = createDeferred<IMarketPerpsTokenListData>();
    mockFetchMarketPerpsTokenList.mockImplementation(
      async ({ category }: { category?: string }) => {
        if (category === 'stocks') {
          return stocksDeferred.promise;
        }
        return createPerpsResponse('BTC');
      },
    );

    let latestResult: ReturnType<typeof useMarketPerpsTokenList> | undefined;
    function Probe({ categoryId }: { categoryId: string }) {
      const result = useMarketPerpsTokenList({
        selectedCategoryId: categoryId,
      });
      latestResult = result;
      snapshots.push({
        categoryId,
        count: result.tokens.length,
        isLoading: result.isLoading,
      });
      return null;
    }

    const view = render(<Probe categoryId="crypto" />);
    await waitFor(() =>
      expect(latestResult?.tokens.map((t) => t.name)).toEqual(['BTC']),
    );
    await waitFor(() => expect(latestResult?.isLoading).toBe(false));

    snapshots.length = 0;
    view.rerender(<Probe categoryId="stocks" />);

    expect(snapshots.some((snap) => snap.count === 0 && !snap.isLoading)).toBe(
      false,
    );
    expect(latestResult?.isLoading).toBe(true);

    await act(async () => {
      stocksDeferred.resolve({ updatedAt: Date.now(), tokens: [] });
      await stocksDeferred.promise;
    });

    await waitFor(() => expect(latestResult?.isLoading).toBe(false));
    expect(latestResult?.tokens).toEqual([]);

    view.unmount();
    await flushPendingPollingWaits();
  });

  it('exits loading state when the switched category request fails on web', async () => {
    const failedDeferred = createDeferred<IMarketPerpsTokenListData>();
    mockFetchMarketPerpsTokenList.mockImplementation(
      async ({ category }: { category?: string }) => {
        if (category === 'forex') {
          return failedDeferred.promise;
        }
        return createPerpsResponse('ETH');
      },
    );

    let latestResult: ReturnType<typeof useMarketPerpsTokenList> | undefined;
    function Probe({ categoryId }: { categoryId: string }) {
      latestResult = useMarketPerpsTokenList({
        selectedCategoryId: categoryId,
      });
      return null;
    }

    const view = render(<Probe categoryId="crypto" />);
    await waitFor(() => expect(latestResult?.isLoading).toBe(false));

    view.rerender(<Probe categoryId="forex" />);
    expect(latestResult?.isLoading).toBe(true);

    await act(async () => {
      failedDeferred.reject(new Error('network error'));
      await failedDeferred.promise.catch(() => undefined);
    });

    await waitFor(() => expect(latestResult?.isLoading).toBe(false));
    expect(latestResult?.isError).toBe(true);
    expect(latestResult?.tokens).toEqual([]);

    view.unmount();
    await flushPendingPollingWaits();
    expect(unhandledRejections).toEqual([]);
  });

  it('ignores a stale earlier A success after A -> B -> A fails so web does not get stuck loading', async () => {
    const firstADeferred = createDeferred<IMarketPerpsTokenListData>();
    const bDeferred = createDeferred<IMarketPerpsTokenListData>();
    const secondADeferred = createDeferred<IMarketPerpsTokenListData>();
    let aCalls = 0;

    mockFetchMarketPerpsTokenList.mockImplementation(
      async ({ category }: { category?: string }) => {
        if (category === 'crypto') {
          aCalls += 1;
          return aCalls === 1
            ? firstADeferred.promise
            : secondADeferred.promise;
        }
        return bDeferred.promise;
      },
    );

    let latestResult: ReturnType<typeof useMarketPerpsTokenList> | undefined;
    function Probe({ categoryId }: { categoryId: string }) {
      latestResult = useMarketPerpsTokenList({
        selectedCategoryId: categoryId,
      });
      return null;
    }

    const view = render(<Probe categoryId="crypto" />);
    await waitFor(() => expect(aCalls).toBe(1));

    view.rerender(<Probe categoryId="stocks" />);
    await waitFor(() =>
      expect(mockFetchMarketPerpsTokenList).toHaveBeenCalledWith({
        category: 'stocks',
      }),
    );

    view.rerender(<Probe categoryId="crypto" />);
    await waitFor(() => expect(aCalls).toBe(2));

    // Newer A fails first.
    await act(async () => {
      secondADeferred.reject(new Error('latest A failed'));
      await secondADeferred.promise.catch(() => undefined);
    });

    await waitFor(() => expect(latestResult?.isLoading).toBe(false));
    expect(latestResult?.isError).toBe(true);

    // Stale older A then succeeds; its result is discarded by usePromiseResult
    // and must NOT clear the active error and leave the list stuck loading.
    await act(async () => {
      firstADeferred.resolve(createPerpsResponse('BTC'));
      await firstADeferred.promise;
    });

    expect(latestResult?.isLoading).toBe(false);
    expect(latestResult?.isError).toBe(true);
    expect(latestResult?.tokens).toEqual([]);

    view.unmount();
    await flushPendingPollingWaits();
    expect(unhandledRejections).toEqual([]);
  });
});
