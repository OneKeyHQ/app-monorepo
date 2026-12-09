/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

if (typeof globalThis.requestIdleCallback === 'undefined') {
  (
    globalThis as unknown as {
      requestIdleCallback: (cb: () => void) => ReturnType<typeof setTimeout>;
    }
  ).requestIdleCallback = (cb) => setTimeout(cb, 0);
}

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/components', () => {
  const deferredPromiseModule = require('../../../../../../../components/src/hooks/useDeferredPromise');
  const netInfoModule = require('../../../../../../../components/src/hooks/useNetInfo');
  return {
    __esModule: true,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: deferredPromiseModule.useDeferredPromise,
    useNetInfo: netInfoModule.useNetInfo,
  };
});

type IHistoryResponse = {
  results: { timestamp: number; impliedApy: string; underlyingApy: string }[];
  hasNonZeroUnderlyingApy: boolean;
};

const mockGetApyHistory = jest.fn<
  Promise<{ timestamp: number; apy: string }[]>,
  []
>();

type IRangeParams = { range: '1w' | '1m' | '3m' | '1y' };
const mockGetApyHistoryForRange = jest.fn<
  Promise<{
    items: { timestamp: number; apy: string }[];
    range?: IRangeParams['range'];
    from?: number;
  }>,
  [IRangeParams]
>();

const mockGetUnderlyingApyHistory = jest.fn<
  Promise<IHistoryResponse>,
  [{ vault: string }]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getUnderlyingApyHistory: (params: { vault: string }) =>
        mockGetUnderlyingApyHistory(params),
      getApyHistory: () => mockGetApyHistory(),
      getApyHistoryForRange: (params: IRangeParams) =>
        mockGetApyHistoryForRange(params),
    },
  },
}));

import { StrictMode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useEarnApyHistory } from './useEarnApyHistory';

function deferred<T = IHistoryResponse>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  // A request a test never makes must not fail the run as unhandled.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

function historyOf(impliedApy: string): IHistoryResponse {
  return {
    results: [{ timestamp: 1, impliedApy, underlyingApy: '4' }],
    hasNonZeroUnderlyingApy: true,
  };
}

const marketA = {
  networkId: 'evm--1',
  symbol: 'sUSDe',
  provider: 'pendle',
  vault: '0xaaa',
  enabled: true,
};
const marketB = { ...marketA, symbol: 'USDG', vault: '0xbbb' };

describe('useEarnApyHistory', () => {
  let requests: Record<string, ReturnType<typeof deferred<IHistoryResponse>>>;

  beforeEach(() => {
    requests = { '0xaaa': deferred(), '0xbbb': deferred() };
    mockGetUnderlyingApyHistory.mockImplementation(
      ({ vault }) => requests[vault].promise,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('requests standard APY history for ordinary providers', async () => {
    mockGetApyHistory.mockResolvedValue([{ timestamp: 1, apy: '3' }]);
    const { result } = renderHook(() =>
      useEarnApyHistory({ ...marketA, provider: 'lido' }),
    );
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory).toEqual([
        { timestamp: 1, apy: '3' },
      ]),
    );
    expect(mockGetUnderlyingApyHistory).not.toHaveBeenCalled();
  });

  it('reports a desktop history failure and retries without treating it as empty', async () => {
    mockGetApyHistory
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ timestamp: 1, apy: '3' }]);
    const { result } = renderHook(() =>
      useEarnApyHistory({
        ...marketA,
        provider: 'lido',
        reportChartErrors: true,
      }),
    );
    await waitFor(() => expect(result.current.isChartError).toBe(true));
    expect(result.current.isChartLoading).toBe(false);
    expect(result.current.chartData).toBeUndefined();
    await act(async () => result.current.retryChart());
    await waitFor(() => expect(result.current.isChartError).toBe(false));
    expect(result.current.chartData?.impliedApyHistory).toEqual([
      { timestamp: 1, apy: '3' },
    ]);
    expect(mockGetApyHistory).toHaveBeenCalledTimes(2);
  });

  it('can retry a failed desktop history after effects reconnect', async () => {
    mockGetApyHistory.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(
      () =>
        useEarnApyHistory({
          ...marketA,
          provider: 'lido',
          reportChartErrors: true,
        }),
      { wrapper: StrictMode },
    );
    await waitFor(() => expect(result.current.isChartError).toBe(true));
    mockGetApyHistory.mockResolvedValue([{ timestamp: 1, apy: '3' }]);
    await act(async () => result.current.retryChart());
    await waitFor(() => expect(result.current.isChartError).toBe(false));
    expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('3');
  });

  it('starts a desktop history after details become available following reconnection', async () => {
    mockGetApyHistory.mockResolvedValue([{ timestamp: 1, apy: '3' }]);
    const props = {
      ...marketA,
      provider: 'lido',
      reportChartErrors: true,
      enabled: false,
    };
    const { result, rerender } = renderHook(
      (next: typeof props) => useEarnApyHistory(next),
      { initialProps: props, wrapper: StrictMode },
    );
    await act(async () => {});
    expect(mockGetApyHistory).not.toHaveBeenCalled();
    rerender({ ...props, enabled: true });
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('3'),
    );
  });

  it('keeps a successful empty history distinct from a desktop failure', async () => {
    mockGetApyHistory.mockResolvedValueOnce([]);
    const { result } = renderHook(() =>
      useEarnApyHistory({
        ...marketA,
        provider: 'lido',
        reportChartErrors: true,
      }),
    );
    await waitFor(() => expect(result.current.isChartLoading).toBe(false));
    expect(result.current.isChartError).toBe(false);
    expect(result.current.chartData?.impliedApyHistory).toEqual([]);
  });

  it('ignores an old market request after switching A to B to A', async () => {
    type IStandardHistory = { timestamp: number; apy: string }[];
    const firstA = deferred<IStandardHistory>();
    const marketBRequest = deferred<IStandardHistory>();
    const secondA = deferred<IStandardHistory>();
    mockGetApyHistory
      .mockReturnValueOnce(firstA.promise)
      .mockReturnValueOnce(marketBRequest.promise)
      .mockReturnValueOnce(secondA.promise);
    const firstMarket = {
      ...marketA,
      provider: 'lido',
      reportChartErrors: true,
    };
    const secondMarket = {
      ...marketB,
      provider: 'lido',
      reportChartErrors: true,
    };
    const { result, rerender } = renderHook(
      (props: typeof firstMarket) => useEarnApyHistory(props),
      { initialProps: firstMarket },
    );
    await waitFor(() => expect(mockGetApyHistory).toHaveBeenCalledTimes(1));
    rerender(secondMarket);
    await waitFor(() => expect(mockGetApyHistory).toHaveBeenCalledTimes(2));
    rerender(firstMarket);
    await waitFor(() => expect(mockGetApyHistory).toHaveBeenCalledTimes(3));
    await act(async () => firstA.reject(new Error('old failure')));
    expect(result.current.isChartLoading).toBe(true);
    expect(result.current.isChartError).toBe(false);
    await act(async () => secondA.resolve([{ timestamp: 1, apy: '7' }]));
    await waitFor(() => expect(result.current.isChartLoading).toBe(false));
    await act(async () => marketBRequest.resolve([{ timestamp: 1, apy: '9' }]));
    expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('7');
    expect(result.current.isChartError).toBe(false);
  });

  it('keeps the latest retry when an older retry fails later', async () => {
    type IStandardHistory = { timestamp: number; apy: string }[];
    const firstRetry = deferred<IStandardHistory>();
    const secondRetry = deferred<IStandardHistory>();
    mockGetApyHistory
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(firstRetry.promise)
      .mockReturnValueOnce(secondRetry.promise);
    const { result } = renderHook(() =>
      useEarnApyHistory({
        ...marketA,
        provider: 'lido',
        reportChartErrors: true,
      }),
    );
    await waitFor(() => expect(result.current.isChartError).toBe(true));
    act(() => {
      void result.current.retryChart();
      void result.current.retryChart();
    });
    await waitFor(() => expect(mockGetApyHistory).toHaveBeenCalledTimes(3));
    expect(result.current.isChartLoading).toBe(true);
    await act(async () => secondRetry.resolve([{ timestamp: 1, apy: '8' }]));
    await waitFor(() => expect(result.current.isChartLoading).toBe(false));
    await act(async () => firstRetry.reject(new Error('late failure')));
    expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('8');
    expect(result.current.isChartError).toBe(false);
  });

  it('requests the history once the details are in, and keeps it while they reload', async () => {
    const { result, rerender } = renderHook(
      (props: typeof marketA) => useEarnApyHistory(props),
      { initialProps: { ...marketA, enabled: false } },
    );
    await act(async () => {});
    expect(mockGetUnderlyingApyHistory).not.toHaveBeenCalled();
    expect(result.current.isChartLoading).toBe(true);

    rerender(marketA);
    await act(async () => {
      requests['0xaaa'].resolve(historyOf('5.09'));
    });
    await waitFor(() => expect(result.current.chartData).toBeDefined());

    // The details reload after an account switch, for one.
    rerender({ ...marketA, enabled: false });
    await act(async () => {});
    expect(mockGetUnderlyingApyHistory).toHaveBeenCalledTimes(1);
    expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('5.09');
  });

  it('drops the previous market’s history while the next one loads', async () => {
    const { result, rerender } = renderHook(
      (props: typeof marketA) => useEarnApyHistory(props),
      { initialProps: marketA },
    );
    await act(async () => {
      requests['0xaaa'].resolve(historyOf('5.09'));
    });
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe(
        '5.09',
      ),
    );

    rerender(marketB);
    expect(result.current.chartData).toBeUndefined();
    expect(result.current.isChartLoading).toBe(true);

    await act(async () => {
      requests['0xbbb'].resolve(historyOf('7.2'));
    });
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory?.[0]?.apy).toBe('7.2'),
    );
    expect(result.current.isChartLoading).toBe(false);
  });

  it('settles to no history when the next market’s request ends without data', async () => {
    const { result, rerender } = renderHook(
      (props: typeof marketA) => useEarnApyHistory(props),
      { initialProps: marketA },
    );
    await act(async () => {
      requests['0xaaa'].resolve(historyOf('5.09'));
    });
    await waitFor(() => expect(result.current.chartData).toBeDefined());

    rerender(marketB);
    await waitFor(() =>
      expect(mockGetUnderlyingApyHistory).toHaveBeenCalledWith(
        expect.objectContaining({ vault: '0xbbb' }),
      ),
    );
    // usePromiseResult re-throws any other error after settling it, which
    // fails a Jest run; a cancelled request settles the same way without it.
    await act(async () => {
      requests['0xbbb'].reject(new DOMException('cancelled', 'AbortError'));
    });
    await waitFor(() => expect(result.current.isChartLoading).toBe(false));
    expect(result.current.chartData).toBeUndefined();
  });
});

// G1.12 (B16): the wide chart's range is asked of the server while it cuts
// ranges; once it sends the full series, the chart cuts every range from it
describe('useEarnApyHistory desktop ranges', () => {
  const lido = { ...marketA, provider: 'lido', reportChartErrors: true };
  // A second apart: the chart draws one point per second
  const points = (...apys: string[]) =>
    apys.map((apy, index) => ({ timestamp: (index + 1) * 1000, apy }));

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("draws the server's cut of each range and asks nothing again for one it has", async () => {
    mockGetApyHistoryForRange.mockImplementation(async ({ range }) => ({
      items: range === '1y' ? points('3', '4') : points('5', '6'),
      range,
    }));
    const { result, rerender } = renderHook(
      ({ desktopRange }: { desktopRange: IRangeParams['range'] }) =>
        useEarnApyHistory({ ...lido, desktopRange }),
      { initialProps: { desktopRange: '1y' } },
    );
    await waitFor(() =>
      expect(result.current.chartData?.rangeCut).toEqual({
        range: '1y',
        from: undefined,
      }),
    );
    expect(result.current.serverDesktopRange).toBe('1y');
    rerender({ desktopRange: '1w' });
    expect(result.current.isChartLoading).toBe(true);
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory).toEqual(
        points('5', '6'),
      ),
    );
    rerender({ desktopRange: '1y' });
    expect(result.current.isChartLoading).toBe(false);
    expect(result.current.chartData?.impliedApyHistory).toEqual(
      points('3', '4'),
    );
    expect(mockGetApyHistoryForRange.mock.calls.map(([p]) => p.range)).toEqual([
      '1y',
      '1w',
    ]);
    expect(mockGetApyHistory).not.toHaveBeenCalled();
  });

  it('cuts every range from the full series once the server sends it', async () => {
    mockGetApyHistoryForRange.mockResolvedValue({ items: points('3', '4') });
    const { result, rerender } = renderHook(
      ({ desktopRange }: { desktopRange: IRangeParams['range'] }) =>
        useEarnApyHistory({ ...lido, desktopRange }),
      { initialProps: { desktopRange: '1y' } },
    );
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory).toEqual(
        points('3', '4'),
      ),
    );
    expect(result.current.chartData?.rangeCut).toBeUndefined();
    expect(result.current.serverDesktopRange).toBeUndefined();
    rerender({ desktopRange: '1w' });
    expect(result.current.isChartLoading).toBe(false);
    expect(result.current.chartData?.impliedApyHistory).toEqual(
      points('3', '4'),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetApyHistoryForRange).toHaveBeenCalledTimes(1);
    expect(mockGetApyHistory).not.toHaveBeenCalled();
  });

  it('moves past a range the server cut fewer than two points for', async () => {
    mockGetApyHistoryForRange.mockImplementation(async ({ range }) => ({
      items: range === '1y' ? points('3') : points('5', '6'),
      range,
    }));
    const { result } = renderHook(() =>
      useEarnApyHistory({ ...lido, desktopRange: '1y' }),
    );
    await waitFor(() => expect(result.current.serverDesktopRange).toBe('3m'));
    await waitFor(() =>
      expect(result.current.chartData?.impliedApyHistory).toEqual(
        points('5', '6'),
      ),
    );
    expect(result.current.desktopRangesWithoutLine).toEqual(['1y']);
    expect(mockGetApyHistoryForRange.mock.calls.map(([p]) => p.range)).toEqual([
      '1y',
      '3m',
    ]);
  });

  it('never asks a range for the underlying history', async () => {
    const request = deferred();
    mockGetUnderlyingApyHistory.mockImplementation(() => request.promise);
    const { result } = renderHook(() =>
      useEarnApyHistory({ ...marketA, desktopRange: '1w' }),
    );
    await act(async () => {
      request.resolve(historyOf('7'));
      await request.promise;
    });
    await waitFor(() => expect(result.current.chartData).toBeDefined());
    expect(result.current.serverDesktopRange).toBeUndefined();
    expect(mockGetApyHistoryForRange).not.toHaveBeenCalled();
  });
});
