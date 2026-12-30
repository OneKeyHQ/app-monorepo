/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { StockSimpleChart, StockSimpleChartContent } from './StockSimpleChart';
import { fetchStockSimpleChartPoints } from './stockSimpleChartData';
import { stockSimpleChartSeriesCache } from './stockSimpleChartSeriesCache';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const deferredModule = jest.requireActual(
    '../../../../../../../components/src/hooks/useDeferredPromise',
  ) as typeof import('@onekeyhq/components/src/hooks/useDeferredPromise');
  const Frame = ({
    children,
    testID,
  }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  );
  return {
    Stack: Frame,
    YStack: Frame,
    SizableText: Frame,
    Button: Frame,
    Icon: () => null,
    Skeleton: () => null,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../hooks/useMarketKlineLivePrice', () => ({
  useMarketKlineLivePrice: () => undefined,
}));
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({}),
}));
jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({ stockId: 'NATIVE-ADAPTER' }),
}));
jest.mock('./stockSimpleChartData', () => ({
  ...jest.requireActual<typeof import('./stockSimpleChartData')>(
    './stockSimpleChartData',
  ),
  fetchStockSimpleChartPoints: jest.fn(),
}));
let mockOnChartDrawn: ((drawnAt: number) => void) | undefined;
jest.mock('@onekeyhq/kit/src/components/StockPriceLineChart', () => ({
  StockPriceLineChart: ({
    data,
    onChartDrawn,
  }: {
    data: IMarketTokenChart;
    onChartDrawn?: (drawnAt: number) => void;
  }) => {
    mockOnChartDrawn = onChartDrawn;
    return <div data-testid="drawn-series">{JSON.stringify(data)}</div>;
  },
}));

const mockFetchPoints = jest.mocked(fetchStockSimpleChartPoints);
const base = {
  retainOnRemount: true,
  networkId: '',
  tokenAddress: '',
  isNative: false,
  priceMode: 'share' as const,
  range: '1D' as const,
};
const points: IMarketTokenChart = [
  [1_800_000_000, 10],
  [1_800_000_300, 12],
];

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mockFetchPoints.mockReset();
  jest.replaceProperty(platformEnv, 'isNative', false);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('starts a ready native chart request before mount timers run', () => {
  jest.useFakeTimers();
  try {
    jest.replaceProperty(platformEnv, 'isNative', true);
    mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
    const view = render(
      <StockSimpleChartContent {...base} stockId="IMMEDIATE-MOUNT" />,
    );
    expect(mockFetchPoints).toHaveBeenCalledTimes(1);
    expect(mockFetchPoints).toHaveBeenCalledWith(
      expect.objectContaining({
        stockId: 'IMMEDIATE-MOUNT',
        priceMode: 'share',
      }),
    );
    view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('replays a loaded series on remount while a slow refresh is pending', async () => {
  let now = 1_800_000_600_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockFetchPoints.mockResolvedValueOnce(points);
  const first = render(<StockSimpleChartContent {...base} stockId="REMOUNT" />);
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('drawn-series')).toBeTruthy());
  first.unmount();

  now += 61_000;
  const refresh = deferred<IMarketTokenChart>();
  mockFetchPoints.mockReturnValueOnce(refresh.promise);
  render(<StockSimpleChartContent {...base} stockId="REMOUNT" />);
  expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();
  expect(screen.getByTestId('drawn-series').textContent).toBe(
    JSON.stringify(points),
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));
  expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();

  const updated: IMarketTokenChart = [
    [1_800_000_000, 20],
    [1_800_000_300, 22],
  ];
  await act(async () => refresh.resolve(updated));
  expect(screen.getByTestId('drawn-series').textContent).toBe(
    JSON.stringify(updated),
  );
});

it('reports the frame its line was drawn in, and whether an earlier open loaded it', async () => {
  let now = 1_800_000_600_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.replaceProperty(platformEnv, 'isNative', true);
  const onChartShown = jest.fn();
  const chart = (
    <StockSimpleChartContent
      {...base}
      stockId="SHOWN"
      onChartShown={onChartShown}
    />
  );
  const request = deferred<IMarketTokenChart>();
  mockFetchPoints.mockReturnValueOnce(request.promise);
  const first = render(chart);
  // The native canvas is there from the start, empty under the loading state.
  expect(screen.getByTestId('drawn-series').textContent).toBe('[]');
  expect(mockOnChartDrawn).toBeUndefined();
  now += 400;
  await act(async () => request.resolve(points));
  await waitFor(() => expect(mockOnChartDrawn).toBeDefined());
  expect(onChartShown).not.toHaveBeenCalled();
  mockOnChartDrawn?.(1234);
  expect(onChartShown.mock.calls).toEqual([
    [{ isKeptData: false, shownAt: 1234 }],
  ]);
  first.unmount();

  now += 61_000;
  const refresh = deferred<IMarketTokenChart>();
  mockFetchPoints.mockReturnValueOnce(refresh.promise);
  render(chart);
  const onKeptChartDrawn = mockOnChartDrawn;
  // The refresh can arrive before the report of the kept line's frame.
  await act(async () => refresh.resolve(points));
  await waitFor(() => expect(mockOnChartDrawn).not.toBe(onKeptChartDrawn));
  onKeptChartDrawn?.(1300);
  expect(onChartShown).toHaveBeenLastCalledWith({
    isKeptData: true,
    shownAt: 1300,
  });
});

it.each(['stock', 'range', 'price mode'])(
  'does not replay another %s when remounting',
  async (change) => {
    const stockId = `SCOPE-${change}`;
    mockFetchPoints.mockResolvedValueOnce(points);
    const first = render(
      <StockSimpleChartContent {...base} stockId={stockId} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('drawn-series')).toBeTruthy(),
    );
    first.unmount();
    mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
    render(
      <StockSimpleChartContent
        {...base}
        stockId={change === 'stock' ? 'OTHER' : stockId}
        range={change === 'range' ? '1W' : '1D'}
        priceMode={change === 'price mode' ? 'token' : 'share'}
        networkId={change === 'price mode' ? 'evm--1' : ''}
        tokenAddress={change === 'price mode' ? '0xstock' : ''}
      />,
    );
    expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
    expect(screen.queryByTestId('drawn-series')).toBeNull();
  },
);

it('does not seed a revisit from a response that completed after unmount', async () => {
  const abandoned = deferred<IMarketTokenChart>();
  mockFetchPoints.mockReturnValueOnce(abandoned.promise);
  const first = render(
    <StockSimpleChartContent {...base} stockId="ABANDONED" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  first.unmount();
  await act(async () => abandoned.resolve(points));

  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  render(<StockSimpleChartContent {...base} stockId="ABANDONED" />);
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  expect(screen.queryByTestId('drawn-series')).toBeNull();
});

it('drops a previous series when a successful refresh reports no points', async () => {
  let now = 1_800_000_600_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockFetchPoints.mockResolvedValueOnce(points);
  const first = render(<StockSimpleChartContent {...base} stockId="EMPTY" />);
  await waitFor(() => expect(screen.getByTestId('drawn-series')).toBeTruthy());
  first.unmount();

  now += 61_000;
  mockFetchPoints.mockResolvedValueOnce([]);
  const second = render(<StockSimpleChartContent {...base} stockId="EMPTY" />);
  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy(),
  );
  second.unmount();

  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  render(<StockSimpleChartContent {...base} stockId="EMPTY" />);
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
});

it('does not restore an older series after a newer same-scope request reports no points', async () => {
  const older = deferred<IMarketTokenChart>();
  const newer = deferred<IMarketTokenChart>();
  mockFetchPoints
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(newer.promise);
  const first = render(
    <StockSimpleChartContent {...base} stockId="ORDERING" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  const second = render(
    <StockSimpleChartContent {...base} stockId="ORDERING" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));
  await act(async () => newer.resolve([]));
  await act(async () => older.resolve(points));
  first.unmount();
  second.unmount();

  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  render(<StockSimpleChartContent {...base} stockId="ORDERING" />);
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  expect(screen.queryByTestId('drawn-series')).toBeNull();
});

it('keeps the current line on failed polls without replaying it past five minutes', async () => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  try {
    mockFetchPoints
      .mockResolvedValueOnce(points)
      .mockRejectedValue(new Error('offline'));
    const first = render(
      <StockSimpleChartContent {...base} stockId="EXPIRED-FAILURES" />,
    );
    await act(async () => jest.advanceTimersByTimeAsync(0));
    await act(async () => jest.advanceTimersByTimeAsync(6 * 60_000));
    expect(mockFetchPoints.mock.calls.length).toBeGreaterThan(2);
    expect(screen.getByTestId('drawn-series').textContent).toBe(
      JSON.stringify(points),
    );
    expect(screen.queryByTestId('stock-simple-chart-error')).toBeNull();
    first.unmount();
    mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
    const second = render(
      <StockSimpleChartContent {...base} stockId="EXPIRED-FAILURES" />,
    );
    expect(screen.queryByTestId('drawn-series')).toBeNull();
    expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
    second.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('expires replay data even when a pending request renewed the cache entry', async () => {
  let now = 1_800_000_600_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockFetchPoints.mockResolvedValueOnce(points);
  const first = render(
    <StockSimpleChartContent {...base} stockId="EXPIRED-PENDING" />,
  );
  await waitFor(() => expect(screen.getByTestId('drawn-series')).toBeTruthy());
  first.unmount();
  now += 299_000;
  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  const second = render(
    <StockSimpleChartContent {...base} stockId="EXPIRED-PENDING" />,
  );
  expect(screen.getByTestId('drawn-series')).toBeTruthy();
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));
  second.unmount();
  now += 2000;
  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  render(<StockSimpleChartContent {...base} stockId="EXPIRED-PENDING" />);
  expect(screen.queryByTestId('drawn-series')).toBeNull();
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
});

it('keeps the native canvas mounted while first data loads and replaces the skeleton with its curve', async () => {
  jest.replaceProperty(platformEnv, 'isNative', true);
  const request = deferred<IMarketTokenChart>();
  mockFetchPoints.mockReturnValueOnce(request.promise);
  render(<StockSimpleChartContent {...base} stockId="EARLY-CANVAS" />);
  const canvas = screen.getByTestId('drawn-series');
  expect(canvas.textContent).toBe('[]');
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  await act(async () => request.resolve(points));
  expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();
  expect(screen.getByTestId('drawn-series')).toBe(canvas);
  expect(canvas.textContent).toBe(JSON.stringify(points));
});

it.each([
  ['native', true],
  ['desktop and web', false],
])(
  'reuses the Market adapter curve on re-entry on %s without waiting for another request',
  async (_platform, isNative) => {
    jest.replaceProperty(platformEnv, 'isNative', isNative);
    stockSimpleChartSeriesCache.clear();
    mockFetchPoints.mockResolvedValueOnce(points);
    const first = render(<StockSimpleChart range="1D" priceMode="share" />);
    await waitFor(() =>
      expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull(),
    );
    first.unmount();
    render(<StockSimpleChart range="1D" priceMode="share" />);
    expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();
    expect(screen.getByTestId('drawn-series').textContent).toBe(
      JSON.stringify(points),
    );
    expect(mockFetchPoints).toHaveBeenCalledTimes(1);
  },
);

it('replays the matching price-mode cache as soon as the mode resolves on a mounted chart', async () => {
  mockFetchPoints.mockResolvedValueOnce(points);
  const first = render(
    <StockSimpleChartContent {...base} stockId="MODE-RESOLVED" />,
  );
  await waitFor(() => expect(screen.getByTestId('drawn-series')).toBeTruthy());
  first.unmount();
  mockFetchPoints.mockReturnValueOnce(deferred<IMarketTokenChart>().promise);
  const { rerender } = render(
    <StockSimpleChartContent
      {...base}
      stockId="MODE-RESOLVED"
      priceMode="token"
      networkId="evm--1"
      tokenAddress="0xstock"
    />,
  );
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  rerender(<StockSimpleChartContent {...base} stockId="MODE-RESOLVED" />);
  expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();
  expect(screen.getByTestId('drawn-series').textContent).toBe(
    JSON.stringify(points),
  );
});

it('auto-falls back rightward on initial empty DEX token range and keeps empty state on manual range clicks', async () => {
  const weekPoints: IMarketTokenChart = [
    [1_700_000_000, 10],
    [1_700_003_600, 12],
  ];
  mockFetchPoints.mockImplementation(async ({ range }) =>
    range === '1W' ? weekPoints : [],
  );
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-EMBER',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: true,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} range="1D" />,
  );
  await waitFor(() => expect(onRangeFallback).toHaveBeenCalledWith('1W'));
  expect(screen.getByTestId('drawn-series').textContent).toBe(
    JSON.stringify(weekPoints),
  );

  // Syncing the parent range to the fallback reuses the fetched series with no extra request.
  const callsAfterFallback = mockFetchPoints.mock.calls.length;
  rerender(<StockSimpleChartContent {...dexBase} range="1W" />);
  await waitFor(() =>
    expect(screen.getByTestId('drawn-series').textContent).toBe(
      JSON.stringify(weekPoints),
    ),
  );
  expect(mockFetchPoints).toHaveBeenCalledTimes(callsAfterFallback);

  // Manual click to an empty range keeps the empty state instead of auto-falling back.
  onRangeFallback.mockClear();
  mockFetchPoints.mockClear();
  rerender(<StockSimpleChartContent {...dexBase} range="1H" />);
  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy(),
  );
  expect(onRangeFallback).not.toHaveBeenCalled();
  expect(mockFetchPoints.mock.calls.map(([arg]) => arg.range)).toEqual(['1H']);

  // Switching to another DEX token re-enables initial auto-fallback.
  const otherMonthPoints: IMarketTokenChart = [
    [1_700_000_000, 50],
    [1_700_014_400, 55],
  ];
  mockFetchPoints.mockImplementation(async ({ range }) =>
    range === '1M' ? otherMonthPoints : [],
  );
  rerender(
    <StockSimpleChartContent
      {...dexBase}
      tokenAddress="5dvXTZ-OTHER"
      range="1D"
    />,
  );
  await waitFor(() => expect(onRangeFallback).toHaveBeenCalledWith('1M'));
  expect(screen.getByTestId('drawn-series').textContent).toBe(
    JSON.stringify(otherMonthPoints),
  );
});

it('cancels initial auto-fallback when the user switches range before the first load finishes', async () => {
  const initialRequest = deferred<IMarketTokenChart>();
  const manualRequest = deferred<IMarketTokenChart>();
  mockFetchPoints
    .mockReturnValueOnce(initialRequest.promise)
    .mockReturnValueOnce(manualRequest.promise);
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-MIDFLIGHT',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: false,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} range="1D" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));

  rerender(<StockSimpleChartContent {...dexBase} range="1H" />);
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));

  await act(async () => {
    initialRequest.resolve([]);
    manualRequest.resolve([]);
  });
  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy(),
  );
  expect(onRangeFallback).not.toHaveBeenCalled();
  expect(mockFetchPoints).toHaveBeenCalledTimes(2);
});

it('does not let a stale initial empty response trigger fallback after switching 1D -> 1H -> 1D', async () => {
  const staleInitialRequest = deferred<IMarketTokenChart>();
  const manualOneHourRequest = deferred<IMarketTokenChart>();
  const manualOneDayRequest = deferred<IMarketTokenChart>();
  mockFetchPoints
    .mockReturnValueOnce(staleInitialRequest.promise)
    .mockReturnValueOnce(manualOneHourRequest.promise)
    .mockReturnValueOnce(manualOneDayRequest.promise);
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-ROUNDTRIP',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: false,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} range="1D" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));

  rerender(<StockSimpleChartContent {...dexBase} range="1H" />);
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));

  rerender(<StockSimpleChartContent {...dexBase} range="1D" />);
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(3));

  await act(async () => {
    staleInitialRequest.resolve([]);
    manualOneHourRequest.resolve([]);
    manualOneDayRequest.resolve([]);
  });
  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy(),
  );
  expect(onRangeFallback).not.toHaveBeenCalled();
  expect(mockFetchPoints).toHaveBeenCalledTimes(3);
});

it('stops in-flight fallback probes when a retained chart becomes inactive', async () => {
  const initialRequest = deferred<IMarketTokenChart>();
  const firstFallbackRequest = deferred<IMarketTokenChart>();
  mockFetchPoints
    .mockReturnValueOnce(initialRequest.promise)
    .mockReturnValueOnce(firstFallbackRequest.promise);
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-INACTIVE',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: false,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} active range="1D" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  await act(async () => {
    initialRequest.resolve([]);
  });
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));

  rerender(<StockSimpleChartContent {...dexBase} active={false} range="1D" />);
  await act(async () => {
    firstFallbackRequest.resolve([
      [1_700_000_000, 10],
      [1_700_003_600, 12],
    ]);
  });

  expect(onRangeFallback).not.toHaveBeenCalled();
  expect(mockFetchPoints).toHaveBeenCalledTimes(2);
});

it('respects allowAutoFallback=false on remount so manual empty selections survive Simple -> Pro -> Simple', async () => {
  mockFetchPoints.mockResolvedValue([]);
  const onRangeFallback = jest.fn();
  render(
    <StockSimpleChartContent
      allowAutoFallback={false}
      isNative={false}
      networkId="sol--101"
      tokenAddress="5dvXTZ-REMOUNT-EMPTY"
      priceMode="token"
      range="1H"
      retainOnRemount={false}
      retainPreviousRange={false}
      onRangeFallback={onRangeFallback}
    />,
  );

  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy(),
  );
  expect(onRangeFallback).not.toHaveBeenCalled();
  expect(mockFetchPoints.mock.calls.map(([arg]) => arg.range)).toEqual(['1H']);
});

it('caches empty All probes for the All refresh floor instead of re-probing every 30s', async () => {
  jest.useFakeTimers();
  try {
    mockFetchPoints.mockResolvedValue([]);
    render(
      <StockSimpleChartContent
        allowAutoFallback={false}
        isNative={false}
        networkId="sol--101"
        tokenAddress="5dvXTZ-EMPTY-ALL"
        priceMode="token"
        range="All"
        retainOnRemount={false}
        retainPreviousRange={false}
      />,
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
      await Promise.resolve();
    });
    expect(mockFetchPoints).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(90_000);
      await Promise.resolve();
    });
    expect(mockFetchPoints).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it('resumes initial auto-fallback after a retained chart becomes active again', async () => {
  const initialRequest = deferred<IMarketTokenChart>();
  const interruptedProbe = deferred<IMarketTokenChart>();
  const weekPoints: IMarketTokenChart = [
    [1_700_000_000, 10],
    [1_700_003_600, 12],
  ];
  mockFetchPoints
    .mockReturnValueOnce(initialRequest.promise)
    .mockReturnValueOnce(interruptedProbe.promise)
    .mockImplementation(async ({ range }) =>
      range === '1W' ? weekPoints : [],
    );
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-RESUME',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: false,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} active range="1D" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  await act(async () => initialRequest.resolve([]));
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));

  rerender(<StockSimpleChartContent {...dexBase} active={false} range="1D" />);
  await act(async () => interruptedProbe.resolve(weekPoints));
  expect(onRangeFallback).not.toHaveBeenCalled();

  rerender(<StockSimpleChartContent {...dexBase} active range="1D" />);
  await waitFor(() => expect(onRangeFallback).toHaveBeenCalledWith('1W'));
});

it('ignores a pending fallback probe when allowAutoFallback flips to false mid-flight', async () => {
  const initialRequest = deferred<IMarketTokenChart>();
  const fallbackProbe = deferred<IMarketTokenChart>();
  mockFetchPoints
    .mockReturnValueOnce(initialRequest.promise)
    .mockReturnValueOnce(fallbackProbe.promise);
  const onRangeFallback = jest.fn();
  const dexBase = {
    isNative: false,
    networkId: 'sol--101',
    tokenAddress: '5dvXTZ-SAME-CLICK',
    priceMode: 'token' as const,
    retainOnRemount: false,
    retainPreviousRange: false,
    onRangeFallback,
  };

  const { rerender } = render(
    <StockSimpleChartContent {...dexBase} allowAutoFallback range="1D" />,
  );
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(1));
  await act(async () => initialRequest.resolve([]));
  await waitFor(() => expect(mockFetchPoints).toHaveBeenCalledTimes(2));

  rerender(
    <StockSimpleChartContent
      {...dexBase}
      allowAutoFallback={false}
      range="1D"
    />,
  );
  await act(async () =>
    fallbackProbe.resolve([
      [1_700_000_000, 10],
      [1_700_003_600, 12],
    ]),
  );

  expect(onRangeFallback).not.toHaveBeenCalled();
});

it('shows error retry instead of empty state when a fallback range probe fails', async () => {
  mockFetchPoints.mockImplementation(async ({ range }) => {
    if (range === '1W') {
      return Promise.reject(new Error('probe failed'));
    }
    return [];
  });
  const onRangeFallback = jest.fn();

  render(
    <StockSimpleChartContent
      isNative={false}
      networkId="sol--101"
      tokenAddress="5dvXTZ-PROBE-ERR"
      priceMode="token"
      range="1D"
      retainOnRemount={false}
      retainPreviousRange={false}
      onRangeFallback={onRangeFallback}
    />,
  );

  await waitFor(() =>
    expect(screen.getByTestId('stock-simple-chart-error')).toBeTruthy(),
  );
  expect(onRangeFallback).not.toHaveBeenCalled();
});

it('does not exclude DEX All fallback intervals when earlier probes queried CoinGecko', async () => {
  const allPoints: IMarketTokenChart = [
    [1_700_000_000, 10],
    [1_700_086_400, 12],
  ];
  mockFetchPoints.mockImplementation(async ({ range }) =>
    range === 'All' ? allPoints : [],
  );
  const onRangeFallback = jest.fn();

  render(
    <StockSimpleChartContent
      coinGeckoId="aapl-xstock"
      isNative={false}
      networkId="sol--101"
      tokenAddress="0xcontract"
      priceMode="token"
      range="1D"
      retainOnRemount={false}
      retainPreviousRange={false}
      onRangeFallback={onRangeFallback}
    />,
  );

  await waitFor(() => expect(onRangeFallback).toHaveBeenCalledWith('All'));
  const allCall = mockFetchPoints.mock.calls.find(
    ([arg]) => arg.range === 'All',
  )?.[0];
  expect(allCall?.excludeAllFallbackIntervals).toBeUndefined();
});
