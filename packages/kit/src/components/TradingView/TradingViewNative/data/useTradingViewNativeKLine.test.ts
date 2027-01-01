/**
 * @jest-environment jsdom
 */
// cspell:ignore macd

import {
  Suspense,
  createElement,
  startTransition,
  use,
  useLayoutEffect,
} from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import { getTradingViewNativeCandleX } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/chartViewport';
import { fetchMarketStockKLineData } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketStockKLineData';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IMarketTokenKLineDataPoint,
  IMarketTokenKLineResponse,
} from '@onekeyhq/shared/types/marketV2';

import { shouldReplaceTradingViewNativeChartPoints } from '../native/chartRuntimeData';
import { calculateTradingViewNativeSimpleMovingAverage } from '../utils/chartIndicators/ma';
import { calculateTradingViewNativeMacd } from '../utils/chartIndicators/macd';
import {
  createTradingViewNativeChartRuntimeState,
  getTradingViewNativeChartRuntimeVisiblePointRange,
  getTradingViewNativeViewportRequestEvent,
  reduceTradingViewNativeChartRuntime,
} from '../utils/chartRuntime';
import { getTradingViewNativeRenderDataRevision } from '../utils/chartType';

import { getTradingViewNativeSourceKey } from './getTradingViewNativeSource';
import { createTradingViewNativeDataProvider } from './providers/createTradingViewNativeDataProvider';
import { createTradingViewNativeStockDataProvider } from './providers/stock/stockDataProvider';
import { emitTradingViewNativeDebugEvent } from './tradingViewNativeDebugLogger';
import {
  readTradingViewNativeActiveInterval,
  saveTradingViewNativeActiveInterval,
} from './tradingViewNativeIntervalStorage';
import {
  clearTradingViewNativeHistoryBoundaryPrefetchCache,
  clearTradingViewNativeRecentCharts,
  useTradingViewNativeKLine,
} from './useTradingViewNativeKLine';

import type {
  ITradingViewNativeDataProvider,
  ITradingViewNativeHistoryPageInfo,
  ITradingViewNativeHistoryRequest,
  ITradingViewNativeHistoryResponse,
  ITradingViewNativeRealtimeSubscriptionRequest,
} from './providers/types';
import type { ITradingViewNativeChartInterval } from './tradingViewNativeIntervals';
import type {
  ITradingViewNativeCandleTimeMode,
  ITradingViewNativeSource,
} from '../types';

const mockFetchHistory = jest.fn<
  Promise<ITradingViewNativeHistoryResponse | null>,
  [ITradingViewNativeHistoryRequest]
>();

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketStockKLineData',
  () => ({
    fetchMarketStockKLineData: jest.fn(),
  }),
);
const mockHasMoreHistory = jest.fn<
  boolean,
  [ITradingViewNativeHistoryPageInfo]
>();
const mockEnsure = jest.fn<Promise<void>, []>();
const mockUnsubscribe = jest.fn<Promise<void>, []>();
const mockSubscribeRealtime = jest.fn<
  ReturnType<ITradingViewNativeDataProvider['subscribeRealtime']>,
  [ITradingViewNativeRealtimeSubscriptionRequest]
>();
let realtimePointListener:
  | ITradingViewNativeRealtimeSubscriptionRequest['onPoint']
  | undefined;
let mockCurrentVisibility = true;
// The chart follows visibility and focus; outside desktop both are the same
// signal, so every listener gets each change.
const mockVisibilityListeners = new Set<(isVisible: boolean) => void>();
let mockHistoryBatchSize = 1;
let mockHistoryRequestCandleCount = 1;
let mockInitialHistoryRequestCandleCount: number | undefined;
let mockRealtimeInterval: ITradingViewNativeDataProvider['realtimeInterval'];
let mockCandleTimeMode: ITradingViewNativeCandleTimeMode = 'calendar';
const mockIntervalStorage = new Map<string, unknown>();

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: (key: string) => mockIntervalStorage.get(key),
      setObject: (key: string, value: unknown) =>
        mockIntervalStorage.set(key, value),
    },
  },
}));

jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () => ({
  getCurrentVisibilityState: () => mockCurrentVisibility,
  onVisibilityStateChange: (listener: (isVisible: boolean) => void) => {
    mockVisibilityListeners.add(listener);
    return () => {
      mockVisibilityListeners.delete(listener);
    };
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: { log: { error: jest.fn() } },
  },
}));

jest.mock('./providers/createTradingViewNativeDataProvider', () => ({
  createTradingViewNativeDataProvider: jest.fn(),
}));

jest.mock('./tradingViewNativeDebugLogger', () => ({
  emitTradingViewNativeDebugEvent: jest.fn(),
  getTradingViewNativeDebugErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
}));

jest.mock('./tradingViewNativeIntervalStorage', () => {
  const actual = jest.requireActual<
    typeof import('./tradingViewNativeIntervalStorage')
  >('./tradingViewNativeIntervalStorage');
  return {
    ...actual,
    readTradingViewNativeActiveInterval: jest.fn(),
    saveTradingViewNativeActiveInterval: jest.fn(),
  };
});

const mockCreateTradingViewNativeDataProvider =
  createTradingViewNativeDataProvider as jest.MockedFunction<
    typeof createTradingViewNativeDataProvider
  >;
const mockEmitTradingViewNativeDebugEvent = jest.mocked(
  emitTradingViewNativeDebugEvent,
);
const mockReadTradingViewNativeActiveInterval = jest.mocked(
  readTradingViewNativeActiveInterval,
);
const mockSaveTradingViewNativeActiveInterval = jest.mocked(
  saveTradingViewNativeActiveInterval,
);

function buildResponse(
  close: number,
  timestamp = close,
): IMarketTokenKLineResponse {
  return {
    points: [
      {
        o: close,
        h: close + 1,
        l: close - 1,
        c: close,
        v: 10,
        t: timestamp,
      },
    ],
    total: 1,
  };
}

function buildMultiPointResponse(
  candles: { close: number; timestamp: number }[],
): IMarketTokenKLineResponse {
  return {
    points: candles.map(({ close, timestamp }) => ({
      o: close,
      h: close + 1,
      l: close - 1,
      c: close,
      v: 10,
      t: timestamp,
    })),
    total: candles.length,
  };
}

function buildFallbackMultiPointResponse(
  candles: { close: number; timestamp: number }[],
): ITradingViewNativeHistoryResponse {
  return {
    ...buildMultiPointResponse(candles),
    historySource: 'fallback',
  };
}

function buildSequentialResponse({
  count,
  firstTimestamp,
  startingClose = 1,
}: {
  count: number;
  firstTimestamp: number;
  startingClose?: number;
}) {
  return buildMultiPointResponse(
    Array.from({ length: count }, (_, index) => ({
      close: startingClose + index,
      timestamp: firstTimestamp + index * 3600,
    })),
  );
}

function createDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

function buildProviderKey(source: ITradingViewNativeSource) {
  return getTradingViewNativeSourceKey(source);
}

function buildPerpsSource(coin: string): ITradingViewNativeSource {
  return { kind: 'hyperliquid', coin, environment: 'mainnet' };
}

function buildMarketSource({
  fallbackCoinGeckoId,
  isNative,
  networkId = 'evm--1',
  realtime = 'disabled',
  symbol = 'TOKEN',
  tokenAddress = '0x123',
}: {
  fallbackCoinGeckoId?: string;
  isNative?: boolean;
  networkId?: string;
  realtime?: 'disabled' | 'websocket';
  symbol?: string;
  tokenAddress?: string;
} = {}): ITradingViewNativeSource {
  return {
    kind: 'market',
    ...(fallbackCoinGeckoId ? { fallbackCoinGeckoId } : {}),
    ...(isNative ? { isNative: true } : {}),
    networkId,
    tokenAddress,
    symbol,
    realtime,
  };
}

function pushRealtimePoint(point: IMarketTokenKLineDataPoint) {
  act(() => realtimePointListener?.(point));
}

function updateVisibility(isVisible: boolean) {
  mockCurrentVisibility = isVisible;
  act(() => mockVisibilityListeners.forEach((listener) => listener(isVisible)));
}

async function renderPerpsRealtimeGap(
  interval: ITradingViewNativeChartInterval,
  step: number,
) {
  const left = 1_728_000_000;
  const middle = left + step;
  const right = middle + step;
  let now = left + 1;
  jest.spyOn(Date, 'now').mockImplementation(() => now * 1000);
  mockReadTradingViewNativeActiveInterval.mockReturnValue(interval);
  mockHistoryBatchSize = 2;
  const gap = createDeferred<IMarketTokenKLineResponse>();
  mockFetchHistory
    .mockResolvedValueOnce(buildResponse(100, left))
    .mockReturnValueOnce(gap.promise)
    .mockResolvedValue({ points: [], total: 0 });
  const source = buildPerpsSource('REALTIME_GAP');
  const { result } = renderHook(() => useTradingViewNativeKLine({ source }));
  await waitFor(() => expect(result.current.dataState.status).toBe('live'));
  pushRealtimePoint(buildResponse(105, left).points[0]);
  now = right + 1;
  pushRealtimePoint(buildResponse(120, right).points[0]);
  act(() =>
    result.current.handleVisiblePointRangeChange({
      startIndex: 0,
      endIndex: 2,
    }),
  );
  return { gap, left, middle, result, right };
}

describe('TradingViewNative K-line data state machine', () => {
  beforeEach(() => {
    clearTradingViewNativeHistoryBoundaryPrefetchCache();
    clearTradingViewNativeRecentCharts();
    mockIntervalStorage.clear();
    jest.clearAllMocks();
    mockFetchHistory.mockReset();
    mockReadTradingViewNativeActiveInterval.mockReset();
    mockReadTradingViewNativeActiveInterval.mockReturnValue('60');
    mockSaveTradingViewNativeActiveInterval.mockReset();
    mockHasMoreHistory.mockImplementation(
      ({ historySource, receivedPointCount }) =>
        historySource !== 'fallback' &&
        receivedPointCount >= mockHistoryBatchSize,
    );
    mockHistoryBatchSize = 1;
    mockHistoryRequestCandleCount = 1;
    mockRealtimeInterval = undefined;
    mockCandleTimeMode = 'calendar';
    mockCurrentVisibility = true;
    mockVisibilityListeners.clear();
    realtimePointListener = undefined;
    mockEnsure.mockResolvedValue(undefined);
    mockUnsubscribe.mockResolvedValue(undefined);
    mockSubscribeRealtime.mockImplementation(async (request) => {
      realtimePointListener = request.onPoint;
      return {
        ensure: mockEnsure,
        unsubscribe: mockUnsubscribe,
      };
    });
    mockInitialHistoryRequestCandleCount = undefined;
    mockCreateTradingViewNativeDataProvider.mockImplementation((source) => ({
      getCandleTimeMode: () => mockCandleTimeMode,
      getHistoryRequestCandleCount: () => mockHistoryRequestCandleCount,
      getInitialHistoryRequestCandleCount: () =>
        mockInitialHistoryRequestCandleCount ?? mockHistoryRequestCandleCount,
      hasMoreHistory: mockHasMoreHistory,
      historyRefreshInterval:
        source.kind === 'asset' || source.kind === 'market'
          ? 30_000
          : undefined,
      isReady: true,
      key: buildProviderKey(source),
      realtimeInterval: mockRealtimeInterval,
      supportsRealtime:
        source.kind === 'hyperliquid' ||
        (source.kind === 'market' && source.realtime === 'websocket'),
      fetchHistory: mockFetchHistory,
      subscribeRealtime: mockSubscribeRealtime,
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('keeps a panned candle at the same x when focus fills a gap beside the visible last candle', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_030_000);
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockHistoryRequestCandleCount = 8;
    mockHasMoreHistory.mockReturnValue(false);
    const candles = Array.from({ length: 7 }, (_, i) => ({
      timestamp: 999_660 + i * 60,
      close: 80 + i,
    }));
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse(candles.filter((_, i) => i !== 5)),
      )
      .mockResolvedValue(buildMultiPointResponse(candles));
    const { result, rerender } = renderHook(
      ({ active }) =>
        useTradingViewNativeKLine({
          active,
          source: { kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' },
        }),
      { initialProps: { active: true } },
    );
    await waitFor(() => expect(result.current.points).toHaveLength(6));
    const chartWidth = 140;
    const state = reduceTradingViewNativeChartRuntime(
      createTradingViewNativeChartRuntimeState({
        initialRightOffset: { type: 'pointCount', value: 4 },
      }),
      { type: 'panMoved', chartWidth, pointCount: 6, offset: 8 },
    );
    const range = getTradingViewNativeChartRuntimeVisiblePointRange({
      state,
      chartWidth,
      pointCount: 6,
    });
    expect(range).toMatchObject({ endIndex: 6, followsLive: false });
    act(() => result.current.handleVisiblePointRangeChange(range));
    const x = (viewport: typeof state.viewport) =>
      getTradingViewNativeCandleX({
        ...viewport,
        priceAxisX: chartWidth,
        pointCount: result.current.points.length,
        index: result.current.points.findIndex(
          ({ t }) => t === candles[2].timestamp,
        ),
      });
    const before = x(state.viewport);
    rerender({ active: false });
    rerender({ active: true });
    await waitFor(() => expect(result.current.points).toHaveLength(7));
    const request = result.current.viewportRequest;
    const event =
      request &&
      getTradingViewNativeViewportRequestEvent({
        applied: { chartWidth, requestId: 0 },
        chartWidth,
        points: result.current.points,
        request,
      });
    expect(
      x(
        event
          ? reduceTradingViewNativeChartRuntime(state, event).viewport
          : state.viewport,
      ),
    ).toBe(before);
  });

  it('stops after one empty stock scan and allows a manual retry', async () => {
    jest.useFakeTimers();
    const fetchStock = jest.mocked(fetchMarketStockKLineData);
    fetchStock.mockReset();
    fetchStock.mockResolvedValue({ pointType: 'ohlc', points: [], total: 0 });
    mockCreateTradingViewNativeDataProvider.mockReturnValue(
      createTradingViewNativeStockDataProvider({
        kind: 'stock',
        stockId: 'AAPL',
      }),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: { kind: 'stock', stockId: 'AAPL' } }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.dataState.status).toBe('error');
    expect(fetchStock).toHaveBeenCalledTimes(8);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(fetchStock).toHaveBeenCalledTimes(8);
    fetchStock.mockResolvedValue(
      buildResponse(100, Math.floor(Date.now() / 1000)),
    );
    act(() => result.current.handleRetry());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.points).toHaveLength(1);
    expect(fetchStock).toHaveBeenCalledTimes(9);
  });

  it('retries stock transport failures before accepting history', async () => {
    jest.useFakeTimers();
    const fetchStock = jest.mocked(fetchMarketStockKLineData);
    fetchStock.mockReset();
    fetchStock.mockRejectedValueOnce(new Error('Network unavailable'));
    fetchStock.mockResolvedValue(
      buildResponse(100, Math.floor(Date.now() / 1000)),
    );
    mockCreateTradingViewNativeDataProvider.mockReturnValue(
      createTradingViewNativeStockDataProvider({
        kind: 'stock',
        stockId: 'AAPL',
      }),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: { kind: 'stock', stockId: 'AAPL' } }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1001);
    });
    expect(fetchStock).toHaveBeenCalledTimes(2);
    expect(result.current.points).toHaveLength(1);
  });

  it.each(['1W', '1M'] as const)(
    'replaces unsupported stored stock interval %s before fetching',
    async (storedInterval) => {
      mockReadTradingViewNativeActiveInterval.mockReturnValue(storedInterval);
      mockFetchHistory.mockResolvedValue(buildResponse(100, 1_000_000));
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({
          source: { kind: 'stock', stockId: 'AAPL' },
        }),
      );
      await waitFor(() => expect(mockFetchHistory).toHaveBeenCalled());
      expect(result.current.intervalConfig.activeInterval).toBe('60');
      expect(
        result.current.intervalConfig.intervals.map(
          (interval) => interval.value,
        ),
      ).toEqual(['1', '5', '15', '30', '60', '240', '1D']);
      expect(
        mockFetchHistory.mock.calls.every(
          ([request]) => request.interval.value === '60',
        ),
      ).toBe(true);
      act(() => result.current.handleIntervalChange(storedInterval));
      expect(result.current.intervalConfig.activeInterval).toBe('60');
    },
  );

  it('preserves the self-maintained Asset source for history requests', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(0.08, 1_000_000));

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'asset', assetId: 'doge' },
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    expect(mockCreateTradingViewNativeDataProvider).toHaveBeenCalledWith({
      kind: 'asset',
      assetId: 'doge',
    });
    expect(mockSubscribeRealtime).not.toHaveBeenCalled();
  });

  it('requests the full provider batch on the initial history load', async () => {
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 3;
    jest.spyOn(Date, 'now').mockReturnValue(100_000_000);
    mockFetchHistory.mockResolvedValue(
      buildMultiPointResponse([
        { close: 90, timestamp: 92_800 },
        { close: 100, timestamp: 96_400 },
        { close: 110, timestamp: 100_000 },
      ]),
    );

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(3));
    expect(mockFetchHistory.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 89_200,
        timeTo: 100_000,
      }),
    );
  });

  it('publishes history and fallback decisions to the development event log', async () => {
    mockFetchHistory.mockResolvedValue({
      ...buildResponse(100, 100_000),
      historySource: 'fallback',
    });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'history.request' }),
    );
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ historySource: 'fallback' }),
        level: 'warning',
        name: 'history.response',
      }),
    );
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warning',
        name: 'history.fallback.used',
      }),
    );
  });

  it('follows the window that shows the chart when that is not the app page', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    // Another window of the page, e.g. a floating chart.
    let windowVisibility: DocumentVisibilityState = 'visible';
    const hostDocument = document.implementation.createHTMLDocument('');
    Object.defineProperty(hostDocument, 'visibilityState', {
      get: () => windowVisibility,
    });
    const setWindowVisibility = (next: DocumentVisibilityState) => {
      windowVisibility = next;
      act(() => {
        hostDocument.dispatchEvent(new Event('visibilitychange'));
      });
    };

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ hostDocument, source: buildMarketSource() }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    // The app goes to the background and returns while the window stays on
    // screen: its chart never stopped.
    updateVisibility(false);
    updateVisibility(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    // The window itself is hidden and shown again.
    setWindowVisibility('hidden');
    setWindowVisibility('visible');
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
  });

  it('logs a fallback response as dropped after primary history is selected', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockResolvedValueOnce({
        ...buildResponse(110, 100_000),
        historySource: 'fallback',
      });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    mockEmitTradingViewNativeDebugEvent.mockClear();

    updateVisibility(false);
    updateVisibility(true);
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));

    expect(result.current.points[0]?.c).toBe(100);
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          historySource: 'fallback',
          reason: 'source-mismatch',
          selectedHistorySource: 'primary',
        }),
        level: 'warning',
        name: 'history.response.dropped',
      }),
    );
    expect(
      mockEmitTradingViewNativeDebugEvent.mock.calls.some(
        ([event]) => event.name === 'history.fallback.used',
      ),
    ).toBe(false);
    expect(
      mockEmitTradingViewNativeDebugEvent.mock.calls.some(
        ([event]) =>
          event.name === 'history.response' &&
          event.details?.historySource === 'fallback',
      ),
    ).toBe(false);
  });

  it('keeps the selected history source across every interval', async () => {
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '60') {
        return buildResponse(100, 200_000);
      }
      if (interval.value === '1W') {
        return {
          ...buildResponse(80, 100_000),
          historySource: 'fallback',
        };
      }
      return {
        ...buildResponse(90, 110_000),
        historySource: 'fallback',
      };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    mockEmitTradingViewNativeDebugEvent.mockClear();
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.some(
          ([request]) => request.interval.value === '1W',
        ),
      ).toBe(true),
    );

    expect(result.current.calendarAvailableTimeRange).toBeUndefined();
    expect(
      mockFetchHistory.mock.calls.some(
        ([request]) => request.interval.value === '1D',
      ),
    ).toBe(false);
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          historySource: 'fallback',
          interval: '1W',
          reason: 'source-mismatch',
          selectedHistorySource: 'primary',
        }),
        level: 'warning',
        name: 'history.response.dropped',
      }),
    );
  });

  it('logs a resolved response as aborted after its request is cancelled', async () => {
    const historyRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory.mockReturnValue(historyRequest.promise);

    const { unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(1));
    const request = mockFetchHistory.mock.calls[0]?.[0];

    unmount();
    expect(request?.signal.aborted).toBe(true);
    mockEmitTradingViewNativeDebugEvent.mockClear();
    historyRequest.resolve({
      ...buildResponse(100, 100_000),
      historySource: 'fallback',
    });

    await waitFor(() =>
      expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({ historySource: 'fallback' }),
          level: 'warning',
          name: 'history.response.aborted',
        }),
      ),
    );
    expect(
      mockEmitTradingViewNativeDebugEvent.mock.calls.some(
        ([event]) =>
          event.name === 'history.response' ||
          event.name === 'history.fallback.used',
      ),
    ).toBe(false);
  });

  it('selects a line chart from single-value history metadata', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory.mockResolvedValue({
      ...buildMultiPointResponse([
        { close: 100, timestamp: 96_400 },
        { close: 110, timestamp: 100_000 },
      ]),
      pointType: 'single',
    });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    expect(result.current.chartType).toBe('line');
  });

  it('selects a line chart from single-value fallback history metadata', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory.mockResolvedValue({
      ...buildMultiPointResponse([
        { close: 100, timestamp: 96_400 },
        { close: 110, timestamp: 100_000 },
      ]),
      historySource: 'fallback',
      pointType: 'single',
    });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    expect(result.current.chartType).toBe('line');
  });

  it('retains a line chart when foreground refresh returns OHLC history', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce({
        ...buildMultiPointResponse([
          { close: 100, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
        pointType: 'single',
      })
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 101, timestamp: 96_400 },
          { close: 111, timestamp: 100_000 },
        ]),
      );

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.chartType).toBe('line'));
    updateVisibility(false);
    updateVisibility(true);

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(result.current.chartType).toBe('line');
  });

  it('does not splice primary history into CoinGecko fallback history', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce({
        ...buildMultiPointResponse([
          { close: 100, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
        historySource: 'fallback',
        pointType: 'single',
      })
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 101, timestamp: 96_400 },
          { close: 111, timestamp: 100_000 },
        ]),
      );

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.chartType).toBe('line'));
    updateVisibility(false);
    updateVisibility(true);

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(result.current.chartType).toBe('line');
    expect(result.current.points.map((point) => point.c)).toEqual([100, 110]);
  });

  it('shows recently viewed Perps candles immediately while refreshing and rejects another coin response', async () => {
    const otherCoin = createDeferred<IMarketTokenKLineResponse | null>();
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValueOnce(otherCoin.promise)
      .mockReturnValueOnce(refresh.promise);
    const { result, rerender } = renderHook(
      ({ coin }: { coin: string }) =>
        useTradingViewNativeKLine({
          source: buildPerpsSource(coin),
          storageNamespace: 'perps',
        }),
      { initialProps: { coin: 'RECENT_BTC' } },
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));

    rerender({ coin: 'RECENT_ETH' });
    expect(result.current.points).toEqual([]);
    await act(async () => {
      otherCoin.resolve(buildResponse(200, 100_000));
      await otherCoin.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));
    const previousCoinListener = realtimePointListener;
    rerender({ coin: 'RECENT_BTC' });
    expect(result.current.points[0]?.c).toBe(100);
    expect(result.current.dataState.status).not.toBe('loading');
    act(() => previousCoinListener?.(buildResponse(300, 200_000).points[0]));
    expect(result.current.points[0]?.c).toBe(100);
    await act(async () => {
      refresh.resolve(buildResponse(110, 100_000));
      await refresh.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(110));
  });

  it.each(['remount', 'coin switch'])(
    'restores the error/retry path when a cached Perps refresh fails after %s',
    async (scenario) => {
      jest.useFakeTimers();
      const coin = `RECENT_FAILURE_${scenario}`;
      mockFetchHistory.mockResolvedValueOnce(buildResponse(100, 100_000));
      const renderChart = () =>
        renderHook(
          ({ selectedCoin }: { selectedCoin: string }) =>
            useTradingViewNativeKLine({
              source: buildPerpsSource(selectedCoin),
              storageNamespace: 'perps',
            }),
          { initialProps: { selectedCoin: coin } },
        );
      let chart = renderChart();
      await waitFor(() => expect(chart.result.current.points[0]?.c).toBe(100));
      mockFetchHistory.mockRejectedValue(new Error('snapshot refresh failed'));
      if (scenario === 'remount') {
        chart.unmount();
        chart = renderChart();
      } else {
        mockFetchHistory.mockResolvedValueOnce(buildResponse(200, 100_000));
        chart.rerender({ selectedCoin: `${coin}_OTHER` });
        await waitFor(() =>
          expect(chart.result.current.points[0]?.c).toBe(200),
        );
        chart.rerender({ selectedCoin: coin });
      }
      expect(chart.result.current.points[0]?.c).toBe(100);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(4001);
      });
      expect(chart.result.current.points).toEqual([]);
      expect(chart.result.current.dataState.status).toBe('error');

      const nextMount = renderChart();
      expect(nextMount.result.current.points).toEqual([]);
      nextMount.unmount();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_001);
      });
      const retry = createDeferred<IMarketTokenKLineResponse | null>();
      mockFetchHistory.mockReturnValue(retry.promise);
      act(() => chart.result.current.handleRetry());
      expect(chart.result.current.points).toEqual([]);
      expect(chart.result.current.dataState.status).toBe('loading');
      await act(async () => {
        retry.resolve(buildResponse(110, 100_000));
        await retry.promise;
      });
      await waitFor(() => expect(chart.result.current.points[0]?.c).toBe(110));
      expect(chart.result.current.dataState.status).toBe('live');
    },
  );

  it('keeps live candles and allows older-history retry after indicator warmup fails', async () => {
    jest.useFakeTimers();
    mockHistoryRequestCandleCount = 5000;
    mockInitialHistoryRequestCandleCount = 500;
    const now = Math.floor(Date.now() / 1000);
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, now - 3600))
      .mockRejectedValue(new Error('indicator warmup failed'));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('WARMUP_FAILURE'),
        storageNamespace: 'perps',
      }),
    );
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
    // Only the latest candles follow the time of a rate-limited retry; the
    // warmup range stays fixed.
    expect(
      mockFetchHistory.mock.calls.map(
        ([request]) => request.followsLatest ?? false,
      ),
    ).toEqual([true, false, false, false]);
    // And only they wait a rate limit out past the chart's retries.
    expect(
      mockFetchHistory.mock.calls.map(([request]) => request.waitOutRateLimit),
    ).toEqual(['untilAborted', undefined, undefined, undefined]);
    expect(result.current.dataState.status).toBe('live');
    pushRealtimePoint(buildResponse(105, now - 3600).points[0]);
    expect(result.current.points.map(({ c }) => c)).toEqual([105]);

    mockFetchHistory.mockResolvedValueOnce(buildResponse(90, now - 7200));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() =>
      expect(result.current.points.map(({ c }) => c)).toEqual([90, 105]),
    );
    expect(result.current.dataState.status).toBe('live');
  });

  it('still reports a failed current-history refresh as stale when live chart data exists', async () => {
    jest.useFakeTimers();
    mockFetchHistory.mockResolvedValueOnce(buildResponse(100, 100_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('CURRENT_REFRESH_FAILURE'),
        storageNamespace: 'perps',
      }),
    );
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    mockFetchHistory.mockRejectedValue(new Error('current history failed'));
    act(() => result.current.handleRetry());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(result.current.points[0]?.c).toBe(100);
    expect(result.current.dataState.status).toBe('stale');
  });

  it('bounds recently viewed candle snapshots and expires them after one minute', async () => {
    const source = buildPerpsSource('RECENT_LIMIT');
    const response = buildResponse(100, 100_000);
    response.points = Array.from({ length: 1100 }, (_, index) => ({
      ...response.points[0],
      t: 100_000 + index * 60,
    }));
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(response)
      .mockReturnValue(refresh.promise);
    const first = renderHook(() =>
      useTradingViewNativeKLine({ source, storageNamespace: 'perps' }),
    );
    await waitFor(() => expect(first.result.current.points).toHaveLength(1100));
    first.unmount();

    const recent = renderHook(() =>
      useTradingViewNativeKLine({ source, storageNamespace: 'perps' }),
    );
    expect(recent.result.current.points).toHaveLength(1000);
    expect(recent.result.current.points[0]?.t).toBe(106_000);
    recent.unmount();

    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 60_001);
    const expired = renderHook(() =>
      useTradingViewNativeKLine({ source, storageNamespace: 'perps' }),
    );
    expect(expired.result.current.points).toEqual([]);
  });

  it('shows a Market token its recent candles at once when its chart opens again', async () => {
    const source = buildMarketSource({ tokenAddress: '0xrecent' });
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValueOnce(refresh.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(first.result.current.points).toEqual([]);
    expect(first.result.current.dataState.status).toBe('loading');
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    expect(first.result.current.isShowingRecentChartData).toBe(false);
    first.unmount();

    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(again.result.current.points[0]?.c).toBe(100);
    expect(again.result.current.isShowingRecentChartData).toBe(true);
    expect(again.result.current.dataState.status).not.toBe('loading');
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    await act(async () => {
      refresh.resolve(buildResponse(110, 100_000));
      await refresh.promise;
    });
    await waitFor(() => expect(again.result.current.points[0]?.c).toBe(110));
    expect(again.result.current.isShowingRecentChartData).toBe(false);
  });

  it('does not show a Move token the recent candles of one that differs in case', async () => {
    const network = { networkId: 'sui--mainnet' };
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValueOnce(
        createDeferred<IMarketTokenKLineResponse | null>().promise,
      );
    const first = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({
          ...network,
          tokenAddress: '0x42::pool::USD',
        }),
      }),
    );
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    const other = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({
          ...network,
          tokenAddress: '0x42::pool::Usd',
        }),
      }),
    );
    expect(other.result.current.points).toEqual([]);
    expect(other.result.current.dataState.status).toBe('loading');
  });

  it('draws recent single-value candles as a line again when a Market chart opens again', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    const source = buildMarketSource({ tokenAddress: '0xrecent-single' });
    const refresh = createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce({
        ...buildMultiPointResponse([
          { close: 100, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
        pointType: 'single',
      })
      .mockReturnValueOnce(refresh.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points).toHaveLength(2));
    expect(first.result.current.chartType).toBe('line');
    first.unmount();

    // The chart that opens has no history of its own to tell the type from.
    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(again.result.current.points).toHaveLength(2);
    expect(again.result.current.chartType).toBe('line');

    // The history that replaces the candles tells it again.
    await act(async () => {
      refresh.resolve(
        buildMultiPointResponse([
          { close: 101, timestamp: 96_400 },
          { close: 111, timestamp: 100_000 },
        ]),
      );
      await refresh.promise;
    });
    await waitFor(() => expect(again.result.current.points[1]?.c).toBe(111));
    expect(again.result.current.chartType).toBe('candlestick');
  });

  it('keeps recent candles in the time buckets of their history when a Market chart opens again', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    const source = buildMarketSource({ tokenAddress: '0xrecent-time-mode' });
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
      )
      .mockReturnValueOnce(refresh.promise);
    // The history came from the source with fixed buckets.
    mockCandleTimeMode = 'fixed';
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points).toHaveLength(2));
    expect(first.result.current.candleTimeMode).toBe('fixed');
    first.unmount();

    // The provider of the chart that opens has not picked a source yet.
    mockCandleTimeMode = 'calendar';
    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(again.result.current.isShowingRecentChartData).toBe(true);
    expect(again.result.current.candleTimeMode).toBe('fixed');

    // The history that replaces the candles brings its own mode.
    await act(async () => {
      refresh.resolve(
        buildMultiPointResponse([
          { close: 101, timestamp: 96_400 },
          { close: 111, timestamp: 100_000 },
        ]),
      );
      await refresh.promise;
    });
    await waitFor(() => expect(again.result.current.points[1]?.c).toBe(111));
    expect(again.result.current.isShowingRecentChartData).toBe(false);
    expect(again.result.current.candleTimeMode).toBe('calendar');
  });

  it('has the chart draw every candle again when history replaces as many recent candles', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    const source = buildMarketSource({ tokenAddress: '0xrecent-redraw' });
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
      )
      .mockReturnValueOnce(refresh.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points).toHaveLength(2));
    first.unmount();

    // What the native chart compares to pick between drawing every candle
    // again and moving the last one.
    const getPicture = ({
      chartPictureVersion,
      chartType,
      points,
    }: ReturnType<typeof useTradingViewNativeKLine>) => ({
      pointCount: points.length,
      renderDataRevision: getTradingViewNativeRenderDataRevision({
        chartPictureVersion,
        chartType,
      }),
    });
    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    const recentPicture = getPicture(again.result.current);
    expect(recentPicture.pointCount).toBe(2);

    // An earlier candle changed and the last one did not.
    await act(async () => {
      refresh.resolve(
        buildMultiPointResponse([
          { close: 90, timestamp: 96_400 },
          { close: 110, timestamp: 100_000 },
        ]),
      );
      await refresh.promise;
    });
    await waitFor(() => expect(again.result.current.points[0]?.c).toBe(90));
    expect(
      shouldReplaceTradingViewNativeChartPoints({
        current: getPicture(again.result.current),
        previous: recentPicture,
      }),
    ).toBe(true);
  });

  it('gives the recent candles of each chart another picture version', async () => {
    const pending = createDeferred<IMarketTokenKLineResponse | null>();
    const openAgain = async (tokenAddress: string) => {
      const source = buildMarketSource({ tokenAddress });
      mockFetchHistory
        .mockResolvedValueOnce(buildResponse(100, 100_000))
        .mockReturnValueOnce(pending.promise);
      const first = renderHook(() => useTradingViewNativeKLine({ source }));
      await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
      first.unmount();
      const again = renderHook(() => useTradingViewNativeKLine({ source }));
      const { chartPictureVersion } = again.result.current;
      again.unmount();
      return chartPictureVersion;
    };

    const firstVersion = await openAgain('0xrecent-version-a');
    const secondVersion = await openAgain('0xrecent-version-b');
    // Loaded history counts from 0.
    expect(firstVersion).toBeLessThan(0);
    expect(secondVersion).toBeLessThan(0);
    expect(secondVersion).not.toBe(firstVersion);
  });

  it('never shows a Market chart the recent candles of another token, network or interval', async () => {
    const source = buildMarketSource({ tokenAddress: '0xscoped' });
    const pending = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValue(pending.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    const otherToken = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ tokenAddress: '0xscoped-other' }),
      }),
    );
    expect(otherToken.result.current.points).toEqual([]);
    otherToken.unmount();

    const otherNetwork = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({
          networkId: 'evm--56',
          tokenAddress: '0xscoped',
        }),
      }),
    );
    expect(otherNetwork.result.current.points).toEqual([]);
    otherNetwork.unmount();

    mockReadTradingViewNativeActiveInterval.mockReturnValue('15');
    const otherInterval = renderHook(() =>
      useTradingViewNativeKLine({ source }),
    );
    expect(otherInterval.result.current.intervalConfig.activeInterval).toBe(
      '15',
    );
    expect(otherInterval.result.current.points).toEqual([]);
  });

  it('drops a Market token its recent candles after one minute', async () => {
    const source = buildMarketSource({ tokenAddress: '0xexpired' });
    const pending = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValue(pending.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 60_001);
    const expired = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(expired.result.current.points).toEqual([]);
    expect(expired.result.current.dataState.status).toBe('loading');
  });

  it('restores the error and retry path when a Market refresh over recent candles fails', async () => {
    jest.useFakeTimers();
    const source = buildMarketSource({ tokenAddress: '0xrecent-failure' });
    mockFetchHistory.mockResolvedValueOnce(buildResponse(100, 100_000));
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    mockFetchHistory.mockRejectedValue(new Error('history refresh failed'));
    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(again.result.current.points[0]?.c).toBe(100);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(again.result.current.points).toEqual([]);
    expect(again.result.current.dataState.status).toBe('error');

    const nextMount = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(nextMount.result.current.points).toEqual([]);
  });

  it('loads a stock chart every time it opens', async () => {
    const source: ITradingViewNativeSource = { kind: 'stock', stockId: 'AAPL' };
    const pending = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValue(pending.promise);
    const first = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    const again = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(again.result.current.points).toEqual([]);
  });

  it('never reuses Perps snapshots for another interval or the Market chart', async () => {
    const source = buildPerpsSource('RECENT_SCOPED');
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockReturnValue(refresh.promise);
    const first = renderHook(() =>
      useTradingViewNativeKLine({ source, storageNamespace: 'perps' }),
    );
    await waitFor(() => expect(first.result.current.points[0]?.c).toBe(100));
    first.unmount();

    const market = renderHook(() => useTradingViewNativeKLine({ source }));
    expect(market.result.current.points).toEqual([]);
    market.unmount();

    mockReadTradingViewNativeActiveInterval.mockReturnValue('15');
    const nextInterval = renderHook(() =>
      useTradingViewNativeKLine({ source, storageNamespace: 'perps' }),
    );
    expect(nextInterval.result.current.intervalConfig.activeInterval).toBe(
      '15',
    );
    expect(nextInterval.result.current.points).toEqual([]);
  });

  it('renders a fast initial page then restores older candles needed by MA600', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_702_160_000_000);
    mockHistoryRequestCandleCount = 5000;
    mockInitialHistoryRequestCandleCount = 500;
    const point = buildResponse(1, 1_700_000_000).points[0];
    const points = Array.from({ length: 600 }, (_, index) => ({
      ...point,
      t: 1_700_000_000 + index * 3600,
      c: index + 1,
    }));
    const older = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce({ points: points.slice(100), total: 500 })
      .mockReturnValueOnce(older.promise);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('WARMUP_MA600'),
        storageNamespace: 'perps',
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(500));
    expect(result.current.dataState.status).not.toBe('loading');
    await act(async () => {
      older.resolve({ points: points.slice(0, 100), total: 100 });
      await older.promise;
    });
    await waitFor(() => expect(result.current.points).toHaveLength(600));
    expect(
      calculateTradingViewNativeSimpleMovingAverage(
        result.current.points.map(({ c }) => c),
        600,
      ).at(-1),
    ).toBe(300.5);
  });

  it('rechecks the same visible candles after their indices shift during warmup', async () => {
    const left = 1_728_000_000;
    let now = left + 1;
    jest.spyOn(Date, 'now').mockImplementation(() => now * 1000);
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockHistoryRequestCandleCount = 4;
    mockInitialHistoryRequestCandleCount = 1;
    mockHistoryBatchSize = 2;
    const warmup = createDeferred<IMarketTokenKLineResponse>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, left))
      .mockReturnValueOnce(warmup.promise)
      .mockResolvedValueOnce(buildResponse(110, left + 60));
    const source = buildPerpsSource('WARMUP_VISIBLE_GAP');
    const { result } = renderHook(() => useTradingViewNativeKLine({ source }));
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);

    now = left + 121;
    pushRealtimePoint(buildResponse(120, left + 120).points[0]);
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    // More than the viewport search padding can be inserted before the observed gap.
    act(() => {
      for (let i = 30; i > 0; i -= 1) {
        realtimePointListener?.(buildResponse(95, left - i * 60).points[0]);
      }
    });
    await act(async () => {
      warmup.resolve({ points: [], total: 0 });
      await warmup.promise;
    });

    await waitFor(() =>
      expect(result.current.points.slice(-3).map(({ c }) => c)).toEqual([
        100, 110, 120,
      ]),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeFrom: left, timeTo: left + 119 }),
    );
  });

  it('falls back to the full window when the fast latest window contains no candles', async () => {
    mockHistoryRequestCandleCount = 5000;
    mockInitialHistoryRequestCandleCount = 500;
    mockFetchHistory
      .mockResolvedValueOnce({ points: [], total: 0 })
      .mockResolvedValueOnce(buildResponse(100, 100_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('WARMUP_SPARSE'),
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    const first = mockFetchHistory.mock.calls[0]?.[0];
    const fallback = mockFetchHistory.mock.calls[1]?.[0];
    expect(first && fallback && first.timeFrom - fallback.timeFrom).toBe(
      4500 * 3600,
    );
    expect(result.current.dataState.status).not.toBe('error');
  });

  it('drops indicator warmup responses after switching to another coin', async () => {
    mockHistoryRequestCandleCount = 5000;
    mockInitialHistoryRequestCandleCount = 500;
    const older = createDeferred<IMarketTokenKLineResponse | null>();
    const now = Math.floor(Date.now() / 1000);
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, now - 3600))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue(buildResponse(200, now - 3600));
    const { result, rerender } = renderHook(
      ({ coin }: { coin: string }) =>
        useTradingViewNativeKLine({
          source: buildPerpsSource(coin),
        }),
      { initialProps: { coin: 'WARMUP_OLD' } },
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    const signal = mockFetchHistory.mock.calls[1]?.[0].signal;
    rerender({ coin: 'WARMUP_NEW' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      older.resolve(buildResponse(1, now - 7200));
      await older.promise;
    });
    expect(result.current.points.map(({ c }) => c)).toEqual([200]);
  });

  it('evicts the oldest candle snapshot after eight recently viewed series', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    for (let index = 0; index < 9; index += 1) {
      const chart = renderHook(() =>
        useTradingViewNativeKLine({
          source: buildPerpsSource(`RECENT_EVICT_${index}`),
          storageNamespace: 'perps',
        }),
      );
      await waitFor(() => expect(chart.result.current.points[0]?.c).toBe(100));
      chart.unmount();
    }
    const refresh = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory.mockReturnValue(refresh.promise);
    const evicted = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('RECENT_EVICT_0'),
        storageNamespace: 'perps',
      }),
    );
    expect(evicted.result.current.points).toEqual([]);
    evicted.unmount();
    const retained = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildPerpsSource('RECENT_EVICT_8'),
        storageNamespace: 'perps',
      }),
    );
    expect(retained.result.current.points[0]?.c).toBe(100);
  });

  it('restores the saved interval before the initial history request', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('15');
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    expect(result.current.intervalConfig.activeInterval).toBe('15');
    expect(mockFetchHistory.mock.calls[0]?.[0].interval.value).toBe('15');
    expect(mockReadTradingViewNativeActiveInterval).toHaveBeenCalledTimes(1);
    expect(mockReadTradingViewNativeActiveInterval).toHaveBeenCalledWith(
      'token',
    );
  });

  it('limits drawing history to the displayed chart interval and refreshes the loader on interval changes', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(1));
    const minuteLoader = result.current.loadDrawingHistory;
    const requestsBefore = mockFetchHistory.mock.calls.length;
    await expect(
      minuteLoader(0, 6000 * 60, new AbortController().signal),
    ).resolves.toBeNull();
    expect(mockFetchHistory).toHaveBeenCalledTimes(requestsBefore);

    act(() => result.current.handleIntervalChange('60'));
    await waitFor(() =>
      expect(result.current.loadDrawingHistory).not.toBe(minuteLoader),
    );
    const data = await result.current.loadDrawingHistory(
      0,
      6000 * 60,
      new AbortController().signal,
    );
    expect(data?.interval).toBe(300);
    expect(mockFetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '5' }),
      }),
    );
  });

  it('restores a new source namespace before effects can persist the old interval', async () => {
    mockReadTradingViewNativeActiveInterval.mockImplementation((namespace) =>
      namespace === 'native' ? '240' : '15',
    );
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    const { result, rerender } = renderHook(
      ({ isNative }: { isNative: boolean }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({
            isNative,
            tokenAddress: '0xeeee',
          }),
        }),
      { initialProps: { isNative: false } },
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    mockSaveTradingViewNativeActiveInterval.mockClear();
    rerender({ isNative: true });

    expect(result.current.intervalConfig.activeInterval).toBe('240');
    expect(result.current.dataProviderKey).toBe('market:evm--1:0xeeee:native');
    expect(result.current.points).toEqual([]);
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalledWith({
      interval: '15',
      namespace: 'native',
    });
    await waitFor(() =>
      expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenCalledWith({
        interval: '240',
        namespace: 'native',
      }),
    );
  });

  it('persists an interval after its candles are displayed', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockResolvedValueOnce(buildResponse(110, 200_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    mockSaveTradingViewNativeActiveInterval.mockClear();
    act(() => result.current.handleIntervalChange('15'));
    await waitFor(() => expect(result.current.points[0]?.c).toBe(110));

    expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenLastCalledWith({
      interval: '15',
      namespace: 'token',
    });
  });

  it.each(['3', '2H', '8H', '12H', '3D'])(
    'preserves TradingView interval %s through Original loading until the user selects a new interval',
    async (interval) => {
      const storage = jest.requireActual<
        typeof import('./tradingViewNativeIntervalStorage')
      >('./tradingViewNativeIntervalStorage');
      mockReadTradingViewNativeActiveInterval.mockImplementation(
        storage.readTradingViewNativeActiveInterval,
      );
      mockSaveTradingViewNativeActiveInterval.mockImplementation(
        storage.saveTradingViewNativeActiveInterval,
      );
      await storage.saveTradingViewActiveInterval({
        interval,
        namespace: 'perps',
      });
      mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({
          source: { kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' },
          storageNamespace: 'perps',
        }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(1));
      expect(result.current.intervalConfig.activeInterval).toBe('60');
      expect(storage.readStoredTradingViewActiveInterval('perps')).toBe(
        storage.normalizeTradingViewStoredInterval(interval),
      );

      act(() => result.current.handleIntervalChange('60'));
      expect(storage.readStoredTradingViewActiveInterval('perps')).toBe('60');
      act(() => result.current.handleIntervalChange('240'));
      await waitFor(() =>
        expect(result.current.intervalConfig.activeInterval).toBe('240'),
      );
      expect(storage.readStoredTradingViewActiveInterval('perps')).toBe('240');
    },
  );

  it('persists a selected interval before its history request finishes', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100_000))
      .mockImplementationOnce(() => new Promise(() => {}));
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    mockSaveTradingViewNativeActiveInterval.mockClear();
    act(() => result.current.handleIntervalChange('15'));
    expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenLastCalledWith({
      interval: '15',
      namespace: 'token',
    });
    unmount();
  });

  it('restores and saves Swap intervals independently for the same token', async () => {
    mockReadTradingViewNativeActiveInterval.mockImplementation((namespace) =>
      namespace === 'swap' ? '240' : '15',
    );
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    const source = buildMarketSource();
    const { result, rerender } = renderHook(
      ({ storageNamespace }: { storageNamespace: 'market' | 'swap' }) =>
        useTradingViewNativeKLine({ source, storageNamespace }),
      { initialProps: { storageNamespace: 'market' } },
    );
    await waitFor(() => expect(result.current.points).toHaveLength(1));
    expect(result.current.intervalConfig.activeInterval).toBe('15');

    mockSaveTradingViewNativeActiveInterval.mockClear();
    rerender({ storageNamespace: 'swap' });
    expect(result.current.intervalConfig.activeInterval).toBe('240');
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalledWith({
      interval: '15',
      namespace: 'swap',
    });
    await waitFor(() =>
      expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenCalledWith({
        interval: '240',
        namespace: 'swap',
      }),
    );

    mockSaveTradingViewNativeActiveInterval.mockClear();
    act(() => result.current.handleIntervalChange('1D'));
    await waitFor(() =>
      expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenCalledWith({
        interval: '1D',
        namespace: 'swap',
      }),
    );
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalledWith(
      expect.objectContaining({ namespace: 'token' }),
    );
  });

  it('gives each chart one rate-limit retry count for all its requests', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(100, 100_000));
    const firstChart = renderHook(() =>
      useTradingViewNativeKLine({ source: buildPerpsSource('BTC') }),
    );
    await waitFor(() =>
      expect(firstChart.result.current.points).toHaveLength(1),
    );
    const firstChartCallCount = mockFetchHistory.mock.calls.length;
    // E.g. the next split-view panel, on the same token.
    const secondChart = renderHook(() =>
      useTradingViewNativeKLine({ source: buildPerpsSource('BTC') }),
    );
    await waitFor(() =>
      expect(secondChart.result.current.points).toHaveLength(1),
    );

    const counts = mockFetchHistory.mock.calls.map(
      ([request]) => request.rateLimitRetries,
    );
    const [firstCount] = counts;
    const secondCount = counts[firstChartCallCount];
    expect(firstCount).toEqual({ used: 0 });
    expect(secondCount).toEqual({ used: 0 });
    expect(secondCount).not.toBe(firstCount);
    expect(
      counts.map((count) => (count === firstCount ? 'first' : 'second')),
    ).toEqual([
      ...Array<string>(firstChartCallCount).fill('first'),
      ...Array<string>(counts.length - firstChartCallCount).fill('second'),
    ]);
    // A perps chart's realtime subscription loads 1W/1M history too.
    expect(mockSubscribeRealtime.mock.calls[0]?.[0].rateLimitRetries).toBe(
      firstCount,
    );
  });

  it("starts every load with all of the chart's rate-limit retries", async () => {
    const usedAtLoadStart: number[] = [];
    // The provider counts on the chart's object. Here each load leaves every
    // retry used, as a limit does that an interval switch cuts short.
    mockFetchHistory.mockImplementation(
      async ({ followsLatest, rateLimitRetries }) => {
        if (followsLatest && rateLimitRetries) {
          usedAtLoadStart.push(rateLimitRetries.used);
          rateLimitRetries.used = 10;
        }
        return buildResponse(100, 100_000);
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildPerpsSource('BTC') }),
    );
    await waitFor(() => expect(usedAtLoadStart).toHaveLength(1));

    act(() => result.current.handleIntervalChange('15'));
    await waitFor(() => expect(usedAtLoadStart).toHaveLength(2));
    act(() => result.current.handleRetry());
    await waitFor(() => expect(usedAtLoadStart).toHaveLength(3));

    expect(usedAtLoadStart).toEqual([0, 0, 0]);
  });

  it('records a rate-limited history request once per retry pace', async () => {
    mockFetchHistory.mockImplementation(async ({ onRateLimitWait }) => {
      // The provider waits ten times at one pace, then goes on at a slower one.
      for (let retry = 0; retry < 10; retry += 1) {
        onRateLimitWait?.(5000);
      }
      onRateLimitWait?.(30_000);
      onRateLimitWait?.(30_000);
      return buildResponse(100, 100_000);
    });
    renderHook(() =>
      useTradingViewNativeKLine({ source: buildPerpsSource('BTC') }),
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalled());

    const waits = mockEmitTradingViewNativeDebugEvent.mock.calls
      .map(([event]) => event)
      .filter(({ name }) => name === 'history.request.rate-limited');
    const firstRequestWaits = waits.filter(
      ({ details }) => details?.requestId === waits[0]?.details?.requestId,
    );
    expect(
      firstRequestWaits.map(({ details, level }) => [
        details?.retryDelayMs,
        level,
      ]),
    ).toEqual([
      [5000, 'warning'],
      [30_000, 'warning'],
    ]);
    // The request's start event carries the same id.
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          requestId: waits[0]?.details?.requestId,
        }),
        name: 'history.request',
      }),
    );
  });

  it('refines the weekly history boundary with daily data and caches it for 24 hours', async () => {
    let now = 200_000_000;
    mockHistoryBatchSize = 2;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return buildResponse(80, 100_000);
      }
      if (interval.value === '1D') {
        return buildResponse(90, 110_000);
      }
      return buildResponse(100, 200_000);
    });
    const { rerender, result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1W',
        ),
      ).toHaveLength(1),
    );
    expect(
      mockFetchHistory.mock.calls.find(
        ([request]) => request.interval.value === '1W',
      )?.[0],
    ).toEqual(
      expect.objectContaining({
        timeFrom: 0,
        timeTo: 200_000,
      }),
    );
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: 110_000,
      }),
    );
    const availableTimeRange = result.current.calendarAvailableTimeRange;
    rerender();
    expect(result.current.calendarAvailableTimeRange).toBe(availableTimeRange);
    expect(
      mockFetchHistory.mock.calls.find(
        ([request]) => request.interval.value === '1D',
      )?.[0],
    ).toEqual(
      expect.objectContaining({
        timeFrom: 13_600,
        timeTo: 200_000,
      }),
    );
    // No chart aborts the shared prefetch, so only its requests fail fast on
    // a rate limit.
    expect(
      mockFetchHistory.mock.calls
        .filter(([request]) => request.waitOutRateLimit === false)
        .map(([request]) => request.interval.value),
    ).toEqual(['1W', '1D']);

    now += 24 * 60 * 60 * 1000 - 1;
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await act(async () => Promise.resolve());
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1W',
      ),
    ).toHaveLength(1);
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1D',
      ),
    ).toHaveLength(1);

    now += 2;
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1W',
        ),
      ).toHaveLength(2),
    );
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1D',
        ),
      ).toHaveLength(2),
    );
  });

  it('paginates a truncated weekly page before exposing the daily boundary', async () => {
    mockHistoryBatchSize = 1;
    mockFetchHistory.mockImplementation(async ({ interval }) =>
      interval.value === '1W'
        ? buildResponse(80, 100_000)
        : buildResponse(100, 200_000),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1W',
        ),
      ).toHaveLength(2),
    );
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: 200_000,
      }),
    );
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1D',
      ),
    ).toHaveLength(1);
  });

  it('does not cache a failed daily boundary refinement', async () => {
    jest.useFakeTimers();
    let dailyRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return buildResponse(80, 100_000);
      }
      if (interval.value === '1D') {
        dailyRequestCount += 1;
        return dailyRequestCount <= 3 ? null : buildResponse(90, 110_000);
      }
      return buildResponse(100, 200_000);
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => Promise.resolve());
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(dailyRequestCount).toBe(3);
    expect(result.current.calendarAvailableTimeRange).toBeUndefined();

    act(() => result.current.handleHistoryBoundaryPrefetch());
    await act(async () => Promise.resolve());
    expect(dailyRequestCount).toBe(4);
    expect(result.current.calendarAvailableTimeRange).toEqual({
      from: 110_000,
    });
  });

  it('keeps a February 1 fixed monthly bucket through realtime updates', async () => {
    mockCandleTimeMode = 'fixed';
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1M');
    const timestamp = Date.UTC(2027, 1, 1) / 1000;
    mockFetchHistory.mockResolvedValue(buildResponse(100, timestamp));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
    expect(result.current.candleTimeMode).toBe('fixed');
    act(() => {
      realtimePointListener?.({
        price: 105,
        t: Date.UTC(2027, 2, 1) / 1000,
      });
    });
    expect(result.current.points).toHaveLength(1);
    expect(result.current.points[0]).toMatchObject({ c: 105, t: timestamp });
    act(() => {
      realtimePointListener?.({
        price: 110,
        t: Date.UTC(2027, 2, 3) / 1000,
      });
    });
    expect(result.current.points).toHaveLength(2);
    expect(result.current.points.at(-1)).toMatchObject({
      c: 110,
      t: timestamp + 30 * 24 * 60 * 60,
    });
  });

  it.each([
    ['1', 60],
    ['5', 5 * 60],
  ] as const)(
    'backfills %s-minute Market history after a sparse initial page',
    async (activeInterval, intervalSeconds) => {
      const initialTimestamp = 1_000_000;
      const boundaryTimestamp = initialTimestamp - 2000 * intervalSeconds;
      const historicalPoints = Array.from({ length: 196 }, (_, index) => ({
        close: 70 + index,
        timestamp: initialTimestamp - (196 - index) * intervalSeconds,
      }));
      mockHistoryBatchSize = 299;
      mockHistoryRequestCandleCount = 2000;
      mockReadTradingViewNativeActiveInterval.mockReturnValue(activeInterval);
      let activeIntervalRequestCount = 0;
      mockFetchHistory.mockImplementation(
        async ({ interval, timeFrom, timeTo }) => {
          if (interval.value === '1W') {
            return buildResponse(50, boundaryTimestamp - 3600);
          }
          if (interval.value === '1D') {
            return buildResponse(60, boundaryTimestamp);
          }

          activeIntervalRequestCount += 1;
          if (activeIntervalRequestCount === 1) {
            return buildMultiPointResponse([
              { close: 100, timestamp: initialTimestamp },
              { close: 110, timestamp: initialTimestamp + intervalSeconds },
            ]);
          }
          expect({ timeFrom, timeTo }).toEqual({
            timeFrom: boundaryTimestamp,
            timeTo: initialTimestamp - 1,
          });
          return buildMultiPointResponse(
            historicalPoints.filter(
              (point) =>
                point.timestamp >= timeFrom && point.timestamp <= timeTo,
            ),
          );
        },
      );
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source: buildMarketSource() }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(198));
      expect(mockFetchHistory).toHaveBeenCalledTimes(4);
      expect(activeIntervalRequestCount).toBe(2);
      expect(result.current.points[0]?.t).toBe(historicalPoints[0]?.timestamp);
    },
  );

  it('continues through short and empty time windows until the next-screen target', async () => {
    const intervalSeconds = 60;
    const initialTimestamp = 1_000_000;
    const requestCandleCount = 200;
    const firstRange = { timeFrom: 987_999, timeTo: 999_999 };
    const secondRange = { timeFrom: 975_998, timeTo: 987_998 };
    const thirdRange = { timeFrom: 963_997, timeTo: 975_997 };
    const boundaryTimestamp = 900_000;
    const firstRangePoints = Array.from({ length: 22 }, (_, index) => ({
      close: 70 + index,
      timestamp: firstRange.timeFrom + 1 + index * intervalSeconds,
    }));
    const thirdRangePoints = Array.from({ length: 169 }, (_, index) => ({
      close: 100 + index,
      timestamp: thirdRange.timeFrom + 1 + index * intervalSeconds,
    }));
    const nextLoadMoreRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = requestCandleCount;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1W') {
          return buildResponse(50, boundaryTimestamp - 3600);
        }
        if (interval.value === '1D') {
          return buildResponse(60, boundaryTimestamp);
        }

        activeIntervalRequestCount += 1;
        if (activeIntervalRequestCount === 1) {
          return buildMultiPointResponse(
            Array.from({ length: 7 }, (_, index) => ({
              close: 100 + index,
              timestamp: initialTimestamp + index * intervalSeconds,
            })),
          );
        }
        if (activeIntervalRequestCount === 2) {
          expect({ timeFrom, timeTo }).toEqual(firstRange);
          return buildMultiPointResponse(firstRangePoints);
        }
        if (activeIntervalRequestCount === 3) {
          expect({ timeFrom, timeTo }).toEqual(secondRange);
          return { points: [], total: 0 };
        }
        if (activeIntervalRequestCount === 4) {
          expect({ timeFrom, timeTo }).toEqual(thirdRange);
          return buildMultiPointResponse(thirdRangePoints);
        }
        return nextLoadMoreRequest.promise;
      },
    );
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(198));
    expect(activeIntervalRequestCount).toBe(4);
    expect(result.current.points[0]?.t).toBe(thirdRangePoints[0]?.timestamp);

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: result.current.points.length,
        startIndex: 0,
      }),
    );
    await waitFor(() => expect(activeIntervalRequestCount).toBe(5));
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1',
      )[4]?.[0],
    ).toEqual(
      expect.objectContaining({
        timeTo: thirdRange.timeFrom - 1,
      }),
    );

    unmount();
  });

  it('continues sparse recovery after dropping a fallback response', async () => {
    const intervalSeconds = 60;
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 900_000;
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 200;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1W') {
          return buildResponse(50, boundaryTimestamp - 3600);
        }
        if (interval.value === '1D') {
          return buildResponse(60, boundaryTimestamp);
        }

        activeIntervalRequestCount += 1;
        if (activeIntervalRequestCount === 1) {
          return buildMultiPointResponse(
            Array.from({ length: 7 }, (_, index) => ({
              close: 100 + index,
              timestamp: initialTimestamp + index * intervalSeconds,
            })),
          );
        }
        if (activeIntervalRequestCount === 2) {
          return {
            ...buildResponse(80, timeFrom + 1),
            historySource: 'fallback',
          };
        }
        return buildMultiPointResponse(
          Array.from({ length: 191 }, (_, index) => ({
            close: 70 + index,
            timestamp: timeFrom + 1 + index * intervalSeconds,
          })).filter(
            (point) => point.timestamp >= timeFrom && point.timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(198));
    expect(activeIntervalRequestCount).toBe(3);
  });

  it('uses the earliest candle in a capped boundary page as the next cursor', async () => {
    const intervalSeconds = 60;
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 800_000;
    const cappedPoints = Array.from({ length: 299 }, (_, index) => ({
      close: 70 + index,
      timestamp: 880_100 + index * 400,
    }));
    const nextLoadMoreRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2000;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1W') {
          return buildResponse(50, boundaryTimestamp - 3600);
        }
        if (interval.value === '1D') {
          return buildResponse(60, boundaryTimestamp);
        }

        activeIntervalRequestCount += 1;
        if (activeIntervalRequestCount === 1) {
          return buildMultiPointResponse(
            Array.from({ length: 7 }, (_, index) => ({
              close: 100 + index,
              timestamp: initialTimestamp + index * intervalSeconds,
            })),
          );
        }
        if (activeIntervalRequestCount === 2) {
          expect({ timeFrom, timeTo }).toEqual({
            timeFrom: 879_999,
            timeTo: initialTimestamp - 1,
          });
          return buildMultiPointResponse(cappedPoints);
        }
        return nextLoadMoreRequest.promise;
      },
    );
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(306));
    expect(activeIntervalRequestCount).toBe(2);

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: result.current.points.length,
        startIndex: 0,
      }),
    );
    await waitFor(() => expect(activeIntervalRequestCount).toBe(3));
    const activeIntervalRequests = mockFetchHistory.mock.calls
      .map(([request]) => request)
      .filter((request) => request.interval.value === '1');
    expect(activeIntervalRequests[2]).toEqual(
      expect.objectContaining({
        timeTo: (cappedPoints[0]?.timestamp ?? 0) - 1,
      }),
    );

    unmount();
  });

  it('stops a recovery batch after twenty-five consecutive empty time windows', async () => {
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 900_000;
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    const resumedLoadMoreRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return buildResponse(50, boundaryTimestamp - 3600);
      }
      if (interval.value === '1D') {
        return buildResponse(60, boundaryTimestamp);
      }

      activeIntervalRequestCount += 1;
      if (activeIntervalRequestCount === 1) {
        return buildMultiPointResponse([
          { close: 100, timestamp: initialTimestamp },
          { close: 110, timestamp: initialTimestamp + 60 },
        ]);
      }
      if (activeIntervalRequestCount === 27) {
        return resumedLoadMoreRequest.promise;
      }
      return { points: [], total: 0 };
    });
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(activeIntervalRequestCount).toBe(26));
    expect(result.current.points).toHaveLength(2);
    expect(result.current.calendarAvailableTimeRange).toEqual({
      from: boundaryTimestamp,
    });
    const recoveryRequests = mockFetchHistory.mock.calls
      .map(([request]) => request)
      .filter((request) => request.interval.value === '1')
      .slice(1);
    expect(recoveryRequests).toHaveLength(25);
    recoveryRequests.slice(1).forEach((request, index) => {
      expect(request.timeTo).toBe(recoveryRequests[index].timeFrom - 1);
    });
    expect(recoveryRequests.at(-1)?.timeFrom).toBe(996_975);
    expect(recoveryRequests.at(-1)?.timeFrom).toBeGreaterThan(
      boundaryTimestamp,
    );

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(activeIntervalRequestCount).toBe(27));
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1',
      )[26]?.[0],
    ).toEqual(
      expect.objectContaining({
        timeTo: 996_974,
      }),
    );

    unmount();
  });

  it('resets the consecutive empty-window limit after receiving a candle', async () => {
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 900_000;
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval, timeFrom }) => {
      if (interval.value === '1W') {
        return buildResponse(50, boundaryTimestamp - 3600);
      }
      if (interval.value === '1D') {
        return buildResponse(60, boundaryTimestamp);
      }

      activeIntervalRequestCount += 1;
      if (activeIntervalRequestCount === 1) {
        return buildMultiPointResponse(
          Array.from({ length: 196 }, (_, index) => ({
            close: 100 + index,
            timestamp: initialTimestamp + index * 60,
          })),
        );
      }
      const recoveryRequestCount = activeIntervalRequestCount - 1;
      if (recoveryRequestCount === 25 || recoveryRequestCount === 50) {
        return buildResponse(70 + recoveryRequestCount, timeFrom + 1);
      }
      return { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(198));
    expect(activeIntervalRequestCount).toBe(51);
  });

  it('resets the one-hundred-request limit for each user load-more interaction', async () => {
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 100_000;
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    let sparseWindowRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval, timeFrom }) => {
      if (interval.value === '1W') {
        return buildResponse(50, boundaryTimestamp - 3600);
      }
      if (interval.value === '1D') {
        return buildResponse(60, boundaryTimestamp);
      }

      activeIntervalRequestCount += 1;
      if (activeIntervalRequestCount === 1) {
        return buildMultiPointResponse([
          { close: 100, timestamp: initialTimestamp },
          { close: 110, timestamp: initialTimestamp + 60 },
        ]);
      }

      sparseWindowRequestCount += 1;
      return sparseWindowRequestCount % 25 === 0
        ? buildResponse(70 + sparseWindowRequestCount, timeFrom + 1)
        : { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(100), {
      timeout: 5000,
    });
    expect(activeIntervalRequestCount).toBe(98);

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(200), {
      timeout: 5000,
    });
    expect(activeIntervalRequestCount).toBe(198);
  });

  it('counts an empty load-more window toward the twenty-five-window limit', async () => {
    const initialTimestamp = 1_000_000;
    const boundaryTimestamp = 900_000;
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return buildResponse(50, boundaryTimestamp - 3600);
      }
      if (interval.value === '1D') {
        return buildResponse(60, boundaryTimestamp);
      }

      activeIntervalRequestCount += 1;
      if (activeIntervalRequestCount === 1) {
        return buildMultiPointResponse(
          Array.from({ length: 299 }, (_, index) => ({
            close: 100 + index,
            timestamp: initialTimestamp + index * 60,
          })),
        );
      }
      return { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(299));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: boundaryTimestamp,
      }),
    );

    expect(activeIntervalRequestCount).toBe(26);
    expect(
      mockFetchHistory.mock.calls
        .map(([request]) => request)
        .filter((request) => request.interval.value === '1')
        .slice(2),
    ).toHaveLength(24);
  });

  it.each([
    ['1', 60],
    ['5', 5 * 60],
  ] as const)(
    'continues %s-minute Market load-more after a short non-empty page',
    async (activeInterval, intervalSeconds) => {
      const boundaryTimestamp = 110_000;
      const standardTimeFrom = 999_999 - 99 * intervalSeconds;
      const recoveryTimeTo = standardTimeFrom - 1;
      const recoveryTimeFrom = Math.max(
        recoveryTimeTo - 2000 * intervalSeconds,
        boundaryTimestamp,
      );
      mockHistoryBatchSize = 299;
      mockHistoryRequestCandleCount = 2000;
      mockReadTradingViewNativeActiveInterval.mockReturnValue(activeInterval);
      let activeIntervalRequestCount = 0;
      const recoveryPoints = Array.from({ length: 98 }, (_, index) => ({
        close: 70 + index,
        timestamp: 920_100 + index * intervalSeconds,
      }));
      mockFetchHistory.mockImplementation(
        async ({ interval, timeFrom, timeTo }) => {
          if (interval.value === '1W') {
            return buildResponse(50, 100_000);
          }
          if (interval.value === '1D') {
            return buildResponse(60, boundaryTimestamp);
          }

          activeIntervalRequestCount += 1;
          if (activeIntervalRequestCount === 1) {
            return buildMultiPointResponse(
              Array.from({ length: 299 }, (_, index) => ({
                close: 100 + index,
                timestamp: 1_000_000 + index * intervalSeconds,
              })),
            );
          }
          if (activeIntervalRequestCount === 2) {
            return buildResponse(90, 995_000);
          }
          return buildMultiPointResponse(
            recoveryPoints.filter(
              (point) =>
                point.timestamp >= timeFrom && point.timestamp <= timeTo,
            ),
          );
        },
      );
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source: buildMarketSource() }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(299));
      act(() =>
        result.current.handleVisiblePointRangeChange({ startIndex: 0 }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(398));
      expect(result.current.points[0]?.t).toBe(920_100);
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === activeInterval,
        )[2]?.[0],
      ).toEqual(
        expect.objectContaining({
          timeFrom: recoveryTimeFrom,
          timeTo: recoveryTimeTo,
        }),
      );
      expect(result.current.points.some((point) => point.t === 995_000)).toBe(
        true,
      );
      expect(mockFetchHistory).toHaveBeenCalledTimes(5);
    },
  );

  it.each([
    ['1', 60],
    ['5', 5 * 60],
  ] as const)(
    'keeps all %s-minute Market history returned beyond the preload target',
    async (activeInterval, intervalSeconds) => {
      const currentTimestamp = 2_000_000;
      const initialFirstTimestamp = currentTimestamp - 298 * intervalSeconds;
      const returnedOlderPointCount = 45;
      const olderFirstTimestamp =
        initialFirstTimestamp - returnedOlderPointCount * intervalSeconds;
      mockHistoryBatchSize = 299;
      mockHistoryRequestCandleCount = 2000;
      mockReadTradingViewNativeActiveInterval.mockReturnValue(activeInterval);
      jest.spyOn(Date, 'now').mockReturnValue(currentTimestamp * 1000);
      mockFetchHistory
        .mockResolvedValueOnce(
          buildMultiPointResponse(
            Array.from({ length: 299 }, (_, index) => ({
              close: 100 + index,
              timestamp: initialFirstTimestamp + index * intervalSeconds,
            })),
          ),
        )
        .mockResolvedValueOnce(
          buildMultiPointResponse(
            Array.from({ length: returnedOlderPointCount }, (_, index) => ({
              close: 70 + index,
              timestamp: olderFirstTimestamp + index * intervalSeconds,
            })),
          ),
        );
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source: buildMarketSource() }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(299));
      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: 91,
          startIndex: 31,
        }),
      );
      expect(mockFetchHistory).toHaveBeenCalledTimes(1);

      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: 90,
          startIndex: 30,
        }),
      );
      await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
      expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
        expect.objectContaining({
          timeFrom: initialFirstTimestamp - 30 * intervalSeconds - 1,
          timeTo: initialFirstTimestamp - 1,
        }),
      );
      await waitFor(() =>
        expect(result.current.points).toHaveLength(
          299 + returnedOlderPointCount,
        ),
      );
      expect(result.current.points[0]?.t).toBe(olderFirstTimestamp);
    },
  );

  it('stops sparse Market pagination at the refined daily boundary', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return buildResponse(50, 100_000);
      }
      if (interval.value === '1D') {
        return buildResponse(60, 110_000);
      }
      if (interval.value === '1') {
        return mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1',
        ).length === 1
          ? buildMultiPointResponse([
              { close: 100, timestamp: 110_000 },
              { close: 110, timestamp: 110_060 },
            ])
          : { points: [], total: 0 };
      }
      return { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: 110_000,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
  });

  it('keeps sparse pagination retryable after boundary prefetch fails', async () => {
    jest.useFakeTimers();
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2000;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let activeIntervalRequestCount = 0;
    let weeklyRequestCount = 0;
    const recoveryPoints = Array.from({ length: 99 }, (_, index) => ({
      close: 70 + index,
      timestamp: 920_100 + index * 60,
    }));
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1W') {
          weeklyRequestCount += 1;
          return weeklyRequestCount <= 3 ? null : buildResponse(50, 100_000);
        }
        if (interval.value === '1D') {
          return buildResponse(60, 110_000);
        }

        activeIntervalRequestCount += 1;
        if (activeIntervalRequestCount === 1) {
          return buildMultiPointResponse(
            Array.from({ length: 299 }, (_, index) => ({
              close: 100 + index,
              timestamp: 1_000_000 + index * 60,
            })),
          );
        }
        if (activeIntervalRequestCount <= 3) {
          return { points: [], total: 0 };
        }
        return buildMultiPointResponse(
          recoveryPoints.filter(
            (point) => point.timestamp >= timeFrom && point.timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(299));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(weeklyRequestCount).toBe(3);
    expect(activeIntervalRequestCount).toBe(2);

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(result.current.points).toHaveLength(398));
    expect(weeklyRequestCount).toBe(4);
    expect(activeIntervalRequestCount).toBe(4);
  });

  it('keeps load-more ownership when aborted initial recovery settles', async () => {
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 2;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const boundaryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    const loadMoreRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    let activeIntervalRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1W') {
        return boundaryRequest.promise;
      }
      if (interval.value === '1D') {
        return buildResponse(60, 110_000);
      }

      activeIntervalRequestCount += 1;
      if (activeIntervalRequestCount === 1) {
        return buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_000_060 },
        ]);
      }
      if (activeIntervalRequestCount === 2) {
        return buildMultiPointResponse([
          { close: 80, timestamp: 900_000 },
          { close: 90, timestamp: 900_060 },
        ]);
      }
      return loadMoreRequest.promise;
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.some(
          ([request]) => request.interval.value === '1W',
        ),
      ).toBe(true),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 900_000,
        to: 900_060,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(activeIntervalRequestCount).toBe(3));

    await act(async () => {
      boundaryRequest.resolve(buildResponse(50, 100_000));
      await boundaryRequest.promise;
      await Promise.resolve();
    });
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await act(async () => Promise.resolve());
    expect(activeIntervalRequestCount).toBe(3);

    await act(async () => {
      loadMoreRequest.resolve(
        buildMultiPointResponse([
          { close: 60, timestamp: 899_000 },
          { close: 70, timestamp: 899_060 },
          { close: 80, timestamp: 899_120 },
        ]),
      );
      await loadMoreRequest.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.t).toBe(899_000));
  });

  it('does not paginate CoinGecko fallback data as Market history', async () => {
    mockHistoryBatchSize = 1;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory.mockResolvedValue({
      ...buildResponse(100, 1_000_000),
      historySource: 'fallback',
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    expect(mockHasMoreHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        historySource: 'fallback',
        receivedPointCount: 1,
      }),
    );

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);
  });

  it('loads history around a timestamp before exposing a viewport request', async () => {
    mockHistoryRequestCandleCount = 4;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 996_400 },
          { close: 110, timestamp: 1_000_000 },
        ]),
      )
      .mockResolvedValueOnce(buildResponse(80, 500_000))
      .mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 500_000,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 492_800,
        timeTo: 507_200,
      }),
    );
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 500_001,
        timeTo: 507_200,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toEqual([
      500_000, 996_400, 1_000_000,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        requestId: 1,
        target: {
          kind: 'timestamp',
          timestamp: 500_000,
        },
      }),
    );
  });

  it('clamps a target before available history to the earliest candle', async () => {
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 4;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: 500_000 },
          { close: 80, timestamp: 503_600 },
        ]),
      )
      .mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 100_000,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 503_601,
        timeTo: 507_200,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toEqual([
      500_000, 503_600, 1_000_000, 1_003_600,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: 500_000,
        },
      }),
    );
  });

  it('clamps a target after available history to the latest candle', async () => {
    mockFetchHistory.mockResolvedValue(
      buildMultiPointResponse([
        { close: 100, timestamp: 100_000 },
        { close: 110, timestamp: 103_600 },
      ]),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 200_000,
      });
    });

    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: 103_600,
        },
      }),
    );
  });

  it('clamps an empty future target response without probing the old boundary', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 100_000 },
          { close: 110, timestamp: 103_600 },
        ]),
      )
      .mockResolvedValueOnce({ points: [], total: 0 });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 200_000,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: 103_600,
        },
      }),
    );
  });

  it('loads the latest interval page when a future range switches intervals', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const latestIntervalTimestamp = currentTimestamp - 300;
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockHasMoreHistory.mockImplementation(
      ({ interval }) => interval.value === '1',
    );
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        return buildMultiPointResponse(
          [
            {
              close: 110,
              timestamp: latestIntervalTimestamp,
            },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('5', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('5'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(mockFetchHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '5' }),
        timeFrom: currentTimestamp - 24 * 3600,
        timeTo: currentTimestamp,
      }),
    );
    expect(result.current.intervalConfig.activeInterval).toBe('5');
    expect(result.current.points.map((point) => point.t)).toEqual([
      latestIntervalTimestamp,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: latestIntervalTimestamp,
        },
      }),
    );
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 1,
        startIndex: 0,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('loads the latest interval page for a future range while initial history is pending', async () => {
    const initialHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const latestIntervalTimestamp = currentTimestamp - 300;
    let initialHistorySignal: AbortSignal | undefined;
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, signal, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          initialHistorySignal = signal;
          return initialHistoryRequest.promise;
        }
        return buildFallbackMultiPointResponse(
          [
            {
              close: 110,
              timestamp: latestIntervalTimestamp,
            },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(initialHistorySignal).toBeDefined());
    act(() =>
      result.current.handleIntervalChange('5', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('5'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });

    expect(initialHistorySignal?.aborted).toBe(true);
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.isSwitchingInterval).toBe(false);
    expect(result.current.points.map((point) => point.t)).toEqual([
      latestIntervalTimestamp,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: latestIntervalTimestamp,
        },
      }),
    );
  });

  it('loads a later historical range instead of the latest page after an earlier historical jump', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const firstHistoricalRange = {
      from: 500_000,
      to: 503_600,
    };
    const secondHistoricalRange = {
      from: 1_000_000,
      to: 1_003_600,
    };
    const latestIntervalTimestamp = currentTimestamp - 900;
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        const availableCandles =
          interval.value === '5'
            ? [
                { close: 70, timestamp: firstHistoricalRange.from },
                { close: 80, timestamp: firstHistoricalRange.to },
              ]
            : [
                { close: 90, timestamp: secondHistoricalRange.from },
                { close: 100, timestamp: secondHistoricalRange.to },
                { close: 110, timestamp: latestIntervalTimestamp },
              ];
        return buildMultiPointResponse(
          availableCandles.filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('5', {
        skipNextHistoryRequest: true,
      }),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...firstHistoricalRange,
      });
    });
    expect(result.current.points.map((point) => point.t)).toEqual([
      firstHistoricalRange.from,
      firstHistoricalRange.to,
    ]);

    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...secondHistoricalRange,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: secondHistoricalRange.from - 900,
        timeTo: secondHistoricalRange.to + 900,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toEqual([
      secondHistoricalRange.from,
      secondHistoricalRange.to,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timeRange',
          ...secondHistoricalRange,
        },
      }),
    );
  });

  it('loads the latest page for a future range after a historical jump keeps the same interval', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    const latestCandles = Array.from({ length: 50 }, (_, index) => ({
      close: 100 + index,
      timestamp: currentTimestamp - (50 - index) * 900,
    }));
    const latestIntervalTimestamp =
      latestCandles[latestCandles.length - 1]?.timestamp;
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        const filteredCandles = [
          { close: 70, timestamp: historicalRange.from },
          { close: 80, timestamp: historicalRange.to },
          ...latestCandles,
        ].filter(
          ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
        );
        return buildMultiPointResponse(filteredCandles);
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    expect(result.current.points.map((point) => point.t)).toEqual([
      historicalRange.from,
      historicalRange.to,
    ]);

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: currentTimestamp - 288 * 900,
        timeTo: currentTimestamp,
      }),
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: latestIntervalTimestamp,
        },
      }),
    );
    expect(result.current.points).toHaveLength(52);

    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: result.current.points.length,
        startIndex: result.current.points.length - 10,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
  });

  it('merges a realtime candle that arrives while a future latest page is loading', async () => {
    const latestHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    const latestHistoryCandles = Array.from({ length: 50 }, (_, index) => ({
      close: 100 + index,
      timestamp: currentTimestamp - (51 - index) * 900,
    }));
    const realtimePoint = {
      o: 200,
      h: 202,
      l: 199,
      c: 201,
      v: 12,
      t: currentTimestamp - 900,
    };
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        if (timeTo === currentTimestamp) {
          return latestHistoryRequest.promise;
        }
        return buildMultiPointResponse(
          [
            { close: 70, timestamp: historicalRange.from },
            { close: 80, timestamp: historicalRange.to },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    pushRealtimePoint(realtimePoint);
    expect(result.current.points.map((point) => point.t)).toEqual([
      historicalRange.from,
      historicalRange.to,
    ]);

    await act(async () => {
      latestHistoryRequest.resolve(
        buildMultiPointResponse(latestHistoryCandles),
      );
      await navigationPromise;
    });

    expect(result.current.points[result.current.points.length - 1]).toEqual(
      realtimePoint,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: realtimePoint.t,
        },
      }),
    );
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: result.current.points.length,
        startIndex: result.current.points.length - 10,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
  });

  it('uses a buffered realtime candle when a future latest page is empty', async () => {
    const latestHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    const realtimePoint = {
      o: 200,
      h: 202,
      l: 199,
      c: 201,
      v: 12,
      t: currentTimestamp - 900,
    };
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        if (timeTo === currentTimestamp) {
          return latestHistoryRequest.promise;
        }
        return buildMultiPointResponse(
          [
            { close: 70, timestamp: historicalRange.from },
            { close: 80, timestamp: historicalRange.to },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    pushRealtimePoint(realtimePoint);

    await act(async () => {
      latestHistoryRequest.resolve({ points: [], total: 0 });
      await navigationPromise;
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(result.current.points[result.current.points.length - 1]).toEqual(
      realtimePoint,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: realtimePoint.t,
        },
      }),
    );
  });

  it('discards realtime before history when a future request crosses an interval boundary', async () => {
    const latestHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    let currentTimeMilliseconds = 2_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => currentTimeMilliseconds);
    const currentTimestamp = 2_000_000;
    const realtimePoint = {
      o: 200,
      h: 202,
      l: 199,
      c: 201,
      v: 12,
      t: currentTimestamp + 900,
    };
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(async ({ interval }) =>
      interval.value === '1'
        ? buildResponse(100, currentTimestamp - 60)
        : latestHistoryRequest.promise,
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2));

    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    currentTimeMilliseconds = realtimePoint.t * 1000;
    pushRealtimePoint(realtimePoint);

    await act(async () => {
      latestHistoryRequest.resolve({ points: [], total: 0 });
      await navigationPromise;
    });

    expect(result.current.intervalConfig.activeInterval).toBe('1');
    expect(result.current.points).toEqual(
      buildResponse(100, currentTimestamp - 60).points,
    );
    expect(result.current.viewportRequest).toBeNull();
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith({
      details: expect.objectContaining({
        pointTimestamp: realtimePoint.t,
        reason: 'history-not-ready',
      }),
      level: 'warning',
      name: 'realtime.point.ignored',
    });
  });

  it('advances the newer cursor when go-to-date crosses now after a historical jump', async () => {
    const crossNowHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    const crossNowRange = {
      from: currentTimestamp - 3 * 24 * 3600,
      to: currentTimestamp + 4 * 24 * 3600,
    };
    const latestHistoryCandles = Array.from({ length: 50 }, (_, index) => ({
      close: 100 + index,
      timestamp: currentTimestamp - (51 - index) * 3600,
    }));
    const bufferedRealtimePoint = {
      o: 200,
      h: 202,
      l: 199,
      c: 201,
      v: 12,
      t: currentTimestamp - 3 * 3600,
    };
    const realtimePoint = {
      o: 201,
      h: 203,
      l: 200,
      c: 202,
      v: 14,
      t: currentTimestamp - 3600,
    };
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '1') {
          return buildResponse(100, currentTimestamp - 60);
        }
        if (timeFrom === crossNowRange.from - 3600) {
          return crossNowHistoryRequest.promise;
        }
        return buildMultiPointResponse(
          [
            { close: 70, timestamp: historicalRange.from },
            { close: 80, timestamp: historicalRange.to },
            ...latestHistoryCandles,
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    act(() =>
      result.current.handleIntervalChange('60', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('60'),
    );
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...crossNowRange,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    pushRealtimePoint(bufferedRealtimePoint);

    await act(async () => {
      crossNowHistoryRequest.resolve(
        buildMultiPointResponse(latestHistoryCandles),
      );
      await navigationPromise;
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
    const latestHistoryTimestamp =
      latestHistoryCandles[latestHistoryCandles.length - 1]?.timestamp;
    expect(result.current.points[result.current.points.length - 1]?.t).toBe(
      latestHistoryTimestamp,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timeRange',
          from: crossNowRange.from,
          to: latestHistoryTimestamp,
        },
      }),
    );
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: result.current.points.length,
        startIndex: result.current.points.length - 10,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
    pushRealtimePoint(realtimePoint);
    expect(result.current.points[result.current.points.length - 1]).toEqual(
      realtimePoint,
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
  });

  it('does not clamp a cross-now go-to-date target to an old historical window when both pages are empty', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    const crossNowRange = {
      from: currentTimestamp - 3 * 24 * 3600,
      to: currentTimestamp + 4 * 24 * 3600,
    };
    mockHistoryRequestCandleCount = 2000;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let hourlyRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1') {
        return buildResponse(100, currentTimestamp - 60);
      }
      hourlyRequestCount += 1;
      return hourlyRequestCount === 1
        ? buildMultiPointResponse([
            { close: 70, timestamp: historicalRange.from },
            { close: 80, timestamp: historicalRange.to },
          ])
        : { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('60', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('60'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...crossNowRange,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
    expect(result.current.points.map((point) => point.t)).toEqual([
      historicalRange.from,
      historicalRange.to,
    ]);
    expect(result.current.viewportRequest).toBeNull();
    expect(
      mockFetchHistory.mock.calls.some(
        ([request]) => request.interval.value === '1W',
      ),
    ).toBe(false);
  });

  it('does not treat an old historical window as the latest when its future refresh is empty', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    const historicalRange = {
      from: 500_000,
      to: 503_600,
    };
    mockHistoryRequestCandleCount = 2000;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    let fifteenMinuteRequestCount = 0;
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '1') {
        return buildResponse(100, currentTimestamp - 60);
      }
      fifteenMinuteRequestCount += 1;
      return fifteenMinuteRequestCount === 1
        ? buildMultiPointResponse([
            { close: 70, timestamp: historicalRange.from },
            { close: 80, timestamp: historicalRange.to },
          ])
        : { points: [], total: 0 };
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        ...historicalRange,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: currentTimestamp - 2000 * 900,
        timeTo: currentTimestamp,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toEqual([
      historicalRange.from,
      historicalRange.to,
    ]);
    expect(result.current.viewportRequest).toBeNull();
    expect(
      mockFetchHistory.mock.calls.some(
        ([request]) => request.interval.value === '1W',
      ),
    ).toBe(false);
  });

  it('rolls back an interval switch when its future latest page is empty without probing the earliest boundary', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    const currentTimestamp = 2_000_000;
    mockHistoryRequestCandleCount = 288;
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(async ({ interval }) =>
      interval.value === '1'
        ? buildResponse(100, currentTimestamp - 60)
        : { points: [], total: 0 },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('5', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('5'),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: currentTimestamp + 16 * 3600,
        to: currentTimestamp + 24 * 3600,
      });
    });

    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('1'),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '5' }),
        timeFrom: currentTimestamp - 24 * 3600,
        timeTo: currentTimestamp,
      }),
    );
    expect(
      mockFetchHistory.mock.calls.some(
        ([request]) => request.interval.value === '1W',
      ),
    ).toBe(false);
    expect(result.current.points.map((point) => point.t)).toEqual([
      currentTimestamp - 60,
    ]);
    expect(result.current.viewportRequest).toBeNull();
  });

  it('searches for the real earliest candle when the target page is empty', async () => {
    const targetTimestamp = 100_000;
    const earliestTimestamp = 500_000;
    const availableCandles = [
      { close: 70, timestamp: earliestTimestamp },
      { close: 80, timestamp: earliestTimestamp + 3600 },
      { close: 90, timestamp: earliestTimestamp + 7200 },
    ];
    mockHistoryBatchSize = 4;
    mockHistoryRequestCandleCount = 4;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockImplementation(async ({ timeFrom, timeTo }) =>
        buildMultiPointResponse(
          availableCandles.filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        ),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.filter(
          ([request]) => request.interval.value === '1W',
        ),
      ).toHaveLength(1),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '1W' }),
        timeFrom: 0,
      }),
    );
    expect(
      mockFetchHistory.mock.calls.filter(
        ([request]) => request.interval.value === '1W',
      ),
    ).toHaveLength(1);
    expect(result.current.points.map((point) => point.t)).toEqual([
      earliestTimestamp,
      earliestTimestamp + 3600,
      earliestTimestamp + 7200,
      1_000_000,
      1_003_600,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: earliestTimestamp,
        },
      }),
    );
  });

  it('finishes an interval switch at the prefetched boundary for a pre-listing range', async () => {
    const earliestTimestamp = 510_000;
    mockHistoryBatchSize = 2;
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '60') {
          return buildResponse(100, 1_000_000);
        }
        if (interval.value === '1W') {
          return buildResponse(80, 500_000);
        }
        if (interval.value === '1D') {
          return buildResponse(90, earliestTimestamp);
        }
        return buildMultiPointResponse(
          [
            { close: 70, timestamp: earliestTimestamp },
            { close: 80, timestamp: earliestTimestamp + 900 },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: earliestTimestamp,
      }),
    );
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 101_000,
      });
    });

    expect(result.current.isSwitchingInterval).toBe(false);
    expect(result.current.points.map((point) => point.t)).toEqual([
      earliestTimestamp,
      earliestTimestamp + 900,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: earliestTimestamp,
        },
      }),
    );
  });

  it('uses a prefetched boundary before the initial chart history is ready', async () => {
    const initialHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    const earliestTimestamp = 510_000;
    mockHistoryBatchSize = 2;
    jest.spyOn(Date, 'now').mockReturnValue(2_000_000_000);
    mockFetchHistory.mockImplementation(
      async ({ interval, timeFrom, timeTo }) => {
        if (interval.value === '60') {
          return initialHistoryRequest.promise;
        }
        if (interval.value === '1W') {
          return buildResponse(80, 500_000);
        }
        if (interval.value === '1D') {
          return buildResponse(90, earliestTimestamp);
        }
        return buildMultiPointResponse(
          [
            { close: 70, timestamp: earliestTimestamp },
            { close: 80, timestamp: earliestTimestamp + 900 },
          ].filter(
            ({ timestamp }) => timestamp >= timeFrom && timestamp <= timeTo,
          ),
        );
      },
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    act(() => result.current.handleHistoryBoundaryPrefetch());
    await waitFor(() =>
      expect(result.current.calendarAvailableTimeRange).toEqual({
        from: earliestTimestamp,
      }),
    );
    expect(result.current.points).toEqual([]);

    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 101_000,
      });
    });

    expect(result.current.points.map((point) => point.t)).toEqual([
      earliestTimestamp,
      earliestTimestamp + 900,
    ]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: earliestTimestamp,
        },
      }),
    );
  });

  it('keeps the target inside the native Market 200-point history page', async () => {
    const targetTimestamp = 10_000_000;
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          {
            close: 100,
            timestamp: targetTimestamp + 14 * 24 * 3600,
          },
          {
            close: 110,
            timestamp: targetTimestamp + 24 * 24 * 3600,
          },
        ]),
      )
      .mockImplementationOnce(async ({ timeTo }) =>
        buildSequentialResponse({
          count: 200,
          firstTimestamp: timeTo - 199 * 3600,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp - 1802 * 3600,
        timeTo: targetTimestamp + 198 * 3600,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toContain(
      targetTimestamp,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: targetTimestamp,
        },
      }),
    );
  });

  it('loads older target pages before exposing the viewport request', async () => {
    const targetTimestamp = 10_000_000;
    const olderTargetPage =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: targetTimestamp + 100_000 },
          { close: 110, timestamp: targetTimestamp + 103_600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 80, timestamp: targetTimestamp + 10_000 },
          { close: 90, timestamp: targetTimestamp + 13_600 },
        ]),
      )
      .mockReturnValueOnce(olderTargetPage.promise);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));

    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeTo: targetTimestamp + 9999,
      }),
    );
    expect(result.current.points).toHaveLength(2);
    expect(result.current.viewportRequest).toBeNull();

    await act(async () => {
      olderTargetPage.resolve(buildResponse(70, targetTimestamp));
      await navigationPromise;
    });

    expect(result.current.points.map((point) => point.t)).toContain(
      targetTimestamp,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: targetTimestamp,
        },
      }),
    );
  });

  it('extends a short target page before exposing the viewport', async () => {
    const targetTimestamp = 100_000;
    const forwardRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockHistoryBatchSize = 300;
    mockHistoryRequestCandleCount = 400;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 3,
          firstTimestamp: targetTimestamp + 10 * 3600,
          startingClose: 70,
        }),
      )
      .mockReturnValueOnce(forwardRequest.promise);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));

    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 12 * 3600 + 1,
        timeTo: targetTimestamp + 208 * 3600,
      }),
    );
    expect(result.current.points).toHaveLength(2);
    expect(result.current.viewportRequest).toBeNull();

    await act(async () => {
      forwardRequest.resolve(
        buildSequentialResponse({
          count: 196,
          firstTimestamp: targetTimestamp + 13 * 3600,
          startingClose: 73,
        }),
      );
      await navigationPromise;
    });

    expect(result.current.points).toHaveLength(201);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timestamp',
          timestamp: targetTimestamp + 10 * 3600,
        },
      }),
    );
  });

  it('keeps the requested target anchored while filling the visible history gap', async () => {
    const targetTimestamp = 100_000;
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 10,
          firstTimestamp: 1_000_000,
          startingClose: 100,
        }),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: targetTimestamp },
          { close: 80, timestamp: targetTimestamp + 3600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 100,
          firstTimestamp: targetTimestamp + 2 * 3600,
          startingClose: 81,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 100,
          firstTimestamp: targetTimestamp + 102 * 3600,
          startingClose: 181,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(10));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });
    const navigationRequestId = result.current.viewportRequest?.requestId;
    expect(result.current.points).toHaveLength(12);
    act(() =>
      result.current.handleViewportRequestApplied(navigationRequestId ?? 0),
    );

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 3601,
        timeTo: targetTimestamp + 101 * 3600,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(112));
    expect(result.current.points.map((point) => point.t)).toContain(
      targetTimestamp + 101 * 3600,
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        preserveVisibleAnchor: true,
        requestId: (navigationRequestId ?? 0) + 1,
        target: {
          kind: 'timestamp',
          timestamp: targetTimestamp,
        },
      }),
    );
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 82,
        startIndex: 0,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 83,
        startIndex: 0,
      }),
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(4));
    expect(mockFetchHistory.mock.calls[3]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 101 * 3600 + 1,
        timeTo: targetTimestamp + 201 * 3600,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(212));

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 203,
        startIndex: 101,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
  });

  it('fills a gap from the side the middle of the plot is on', async () => {
    const targetTimestamp = 1_000_000;
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 10,
          firstTimestamp: 100_000,
          startingClose: 100,
        }),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: targetTimestamp },
          { close: 80, timestamp: targetTimestamp + 3600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 100,
          firstTimestamp: targetTimestamp - 100 * 3600,
          startingClose: 200,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(10));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: targetTimestamp,
        to: targetTimestamp + 3600,
      });
    });
    const navigationRequestId = result.current.viewportRequest?.requestId;
    expect(result.current.points).toHaveLength(12);
    act(() =>
      result.current.handleViewportRequestApplied(navigationRequestId ?? 0),
    );

    // The range sits at the middle of a plot that is empty to its right, so
    // the points in view are centered on the older page across the gap.
    act(() =>
      result.current.handleVisiblePointRangeChange({
        centerIndex: 10,
        endIndex: 12,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp - 100 * 3600,
        timeTo: targetTimestamp - 1,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(112));
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        preserveVisibleAnchor: true,
        requestId: (navigationRequestId ?? 0) + 1,
        target: {
          kind: 'timestamp',
          timestamp: targetTimestamp,
        },
      }),
    );
  });

  it('fills the gaps of the view a request left when the chart reports it at once', async () => {
    const targetTimestamp = 100_000;
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 10,
          firstTimestamp: 1_000_000,
          startingClose: 100,
        }),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: targetTimestamp },
          { close: 80, timestamp: targetTimestamp + 3600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 100,
          firstTimestamp: targetTimestamp + 2 * 3600,
          startingClose: 81,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(10));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });

    // The web chart applies the request and reports the resulting view in one
    // commit. No other report follows when that view does not move again.
    act(() => {
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      );
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      });
    });

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 3601,
        timeTo: targetTimestamp + 101 * 3600,
      }),
    );
  });

  it('has no candle in view once the plot is panned past the newest one', async () => {
    const firstTimestamp = 100_000;
    const newestTimestamp = firstTimestamp + 9 * 3600;
    mockFetchHistory.mockResolvedValueOnce(
      buildSequentialResponse({ count: 10, firstTimestamp }),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(10));

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 10,
        startIndex: 8,
      }),
    );
    expect(
      result.current.getVisibleTimeRange({ requireCandleInView: true }),
    ).toEqual({
      from: newestTimestamp - 3600,
      to: newestTimestamp + 3600,
    });

    // A plot cropped on the left reaches its pan limit with the newest candle
    // outside it. The chart then reports an empty range past the last point.
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 10,
        startIndex: 10,
      }),
    );
    expect(
      result.current.getVisibleTimeRange({ requireCandleInView: true }),
    ).toBeUndefined();
    // Callers that only need a span or an anchor keep the nearest candle.
    expect(result.current.getVisibleTimeRange()).toEqual({
      from: newestTimestamp,
      to: newestTimestamp + 3600,
    });
  });

  it('continues scanning after an empty visible-gap window', async () => {
    const targetTimestamp = 100_000;
    mockHistoryBatchSize = 3;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 10,
          firstTimestamp: 1_000_000,
          startingClose: 100,
        }),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: targetTimestamp },
          { close: 80, timestamp: targetTimestamp + 3600 },
        ]),
      )
      .mockResolvedValueOnce({ points: [], total: 0 })
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 100,
          firstTimestamp: targetTimestamp + 102 * 3600,
          startingClose: 81,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(10));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: targetTimestamp,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(4));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 3601,
        timeTo: targetTimestamp + 101 * 3600,
      }),
    );
    expect(mockFetchHistory.mock.calls[3]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: targetTimestamp + 101 * 3600 + 1,
        timeTo: targetTimestamp + 201 * 3600,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(112));
  });

  it('navigates within loaded history without another request', async () => {
    mockFetchHistory.mockResolvedValue(
      buildMultiPointResponse([
        { close: 100, timestamp: 100 },
        { close: 110, timestamp: 200 },
      ]),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 120,
        to: 180,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(1);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        requestId: 1,
        target: {
          kind: 'timeRange',
          from: 120,
          to: 180,
        },
      }),
    );

    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    expect(result.current.viewportRequest).toBeNull();
  });

  it('loads both ends of a large time range without walking every middle page', async () => {
    const rangeFrom = 10_000_000;
    const rangeTo = 100_000_000;
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 2,
          firstTimestamp: 200_000_000,
          startingClose: 100,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 200,
          firstTimestamp: rangeTo - 199 * 3600,
          startingClose: 200,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 199,
          firstTimestamp: rangeFrom,
          startingClose: 400,
        }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: rangeFrom,
        to: rangeTo,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: rangeFrom - 1802 * 3600,
        timeTo: rangeFrom + 198 * 3600,
      }),
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: {
          kind: 'timeRange',
          from: rangeFrom,
          to: rangeTo,
        },
      }),
    );
  });

  it('fetches a target that falls inside a gap between loaded pages', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 80, timestamp: 100 },
          { close: 110, timestamp: 1_000_000 },
        ]),
      )
      .mockResolvedValueOnce(buildResponse(90, 500_000))
      .mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 500_000,
      });
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 500_001,
        timeTo: 503_600,
      }),
    );
    expect(result.current.points.map((point) => point.t)).toContain(500_000);
  });

  it('does not navigate or probe boundaries after a null target response', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 80, timestamp: 100 },
          { close: 110, timestamp: 1_000_000 },
        ]),
      )
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => Promise.resolve());
    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 500_000,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4001);
      await navigationPromise;
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(4);
    expect(result.current.points.map((point) => point.t)).toEqual([
      100, 1_000_000,
    ]);
    expect(result.current.viewportRequest).toBeNull();
  });

  it('keeps previous candles and rolls back when an interval switch fails', async () => {
    const initialRequest = createDeferred<IMarketTokenKLineResponse | null>();
    const intervalRequest = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockReturnValueOnce(initialRequest.promise)
      .mockReturnValueOnce(intervalRequest.promise)
      .mockResolvedValue(null);

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      initialRequest.resolve(buildResponse(100));
      await initialRequest.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));

    mockSaveTradingViewNativeActiveInterval.mockClear();
    act(() => result.current.handleIntervalChange('1'));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(result.current.points[0]?.c).toBe(100);
    expect(result.current.candleIntervalSeconds).toBe(60 * 60);
    expect(result.current.isSwitchingInterval).toBe(true);

    jest.useFakeTimers();
    await act(async () => {
      intervalRequest.resolve(null);
      await intervalRequest.promise;
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(4001);
    });
    jest.useRealTimers();
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('60'),
    );
    expect(result.current.points[0]?.c).toBe(100);
    expect(result.current.dataState.status).toBe('stale');
    expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenLastCalledWith({
      interval: '60',
      namespace: 'token',
    });
  });

  it('keeps the empty state when the user manually switches to an empty market interval', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100))
      .mockResolvedValueOnce({ points: [], total: 0 });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));

    act(() => result.current.handleIntervalChange('1'));
    await waitFor(() => expect(result.current.dataState.status).toBe('empty'));
    expect(result.current.intervalConfig.activeInterval).toBe('1');
    expect(result.current.points).toEqual([]);
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('auto-falls back rightward up to 1D on initial empty market interval without overwriting preference', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(async ({ interval }) =>
      interval.value === '15'
        ? buildResponse(123, 1_000_000)
        : { points: [], total: 0 },
    );

    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0xquiet' } },
    );

    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(123));
    expect(
      mockFetchHistory.mock.calls.map(([request]) => request.interval.value),
    ).toEqual(['1', '5', '15']);
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalled();

    // Opening another token restores the user's persisted 1m preference.
    mockFetchHistory
      .mockReset()
      .mockResolvedValue(buildResponse(456, 2_000_000));
    rerender({ tokenAddress: '0xactive' });
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('1'),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(456));
  });

  it('stops auto-fallback at 1D and shows empty state when no interval through 1D has data', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockResolvedValue({ points: [], total: 0 });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.dataState.status).toBe('empty'));
    expect(result.current.intervalConfig.activeInterval).toBe('1');
    expect(result.current.points).toEqual([]);
    expect(
      mockFetchHistory.mock.calls.map(([request]) => request.interval.value),
    ).toEqual(['1', '5', '15', '30', '60', '240', '1D']);
  });

  it('steps leftward on initial load when a persisted coarse interval like 1W is empty', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1W');
    mockFetchHistory.mockImplementation(async ({ interval }) =>
      interval.value === '240'
        ? buildResponse(88, 1_000_000)
        : { points: [], total: 0 },
    );

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('240'),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(88));
    expect(
      mockFetchHistory.mock.calls.map(([request]) => request.interval.value),
    ).toEqual(['1W', '1D', '240']);
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalled();
  });

  it('keeps a manually selected empty market interval on app return without rolling back', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockResolvedValue({ points: [], total: 0 });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.points[0]?.c).toBe(100);

    act(() => result.current.handleIntervalChange('1'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.intervalConfig.activeInterval).toBe('1');
    expect(result.current.dataState.status).toBe('empty');

    mockSaveTradingViewNativeActiveInterval.mockClear();
    updateVisibility(false);
    updateVisibility(true);
    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(4001);
      await Promise.resolve();
    });

    expect(result.current.intervalConfig.activeInterval).toBe('1');
    expect(result.current.dataState.status).toBe('empty');
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalled();
  });

  it('does not persist an automatic fallback interval when a later manual switch fails and rolls back', async () => {
    jest.useFakeTimers();
    mockReadTradingViewNativeActiveInterval.mockReturnValue('5');
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '15') {
        return buildResponse(123, 1_000_000);
      }
      if (interval.value === '1') {
        throw new OneKeyLocalError('network failed');
      }
      return { points: [], total: 0 };
    });

    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0xquiet' } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.intervalConfig.activeInterval).toBe('15');
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalled();

    act(() => result.current.handleIntervalChange('1'));
    mockSaveTradingViewNativeActiveInterval.mockClear();
    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(4001);
      await Promise.resolve();
    });

    expect(result.current.intervalConfig.activeInterval).toBe('15');
    expect(mockSaveTradingViewNativeActiveInterval).toHaveBeenCalledWith({
      interval: '5',
      namespace: 'token',
    });
    expect(mockSaveTradingViewNativeActiveInterval).not.toHaveBeenCalledWith({
      interval: '15',
      namespace: 'token',
    });

    // Switching to another token still restores the stored preference rather than 15m.
    mockFetchHistory
      .mockReset()
      .mockResolvedValue(buildResponse(456, 2_000_000));
    rerender({ tokenAddress: '0xactive' });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.intervalConfig.activeInterval).toBe('5');
  });

  it('keeps loaded candles visible when a timer refresh returns an empty window', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockResolvedValue({ points: [], total: 0 });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.points.map((point) => point.c)).toEqual([100]);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.points.map((point) => point.c)).toEqual([100]);
    expect(result.current.dataState.status).not.toBe('empty');
  });

  it('surfaces error retry instead of empty state when fallback probes fail transiently', async () => {
    jest.useFakeTimers();
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockImplementation(async ({ interval }) => {
      if (interval.value === '15') {
        return null;
      }
      return { points: [], total: 0 };
    });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.dataState.status).toBe('error');
    expect(result.current.intervalConfig.activeInterval).toBe('1');

    // A later empty timer poll must not overwrite the error/Retry state.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.dataState.status).toBe('error');
    expect(result.current.intervalConfig.activeInterval).toBe('1');
  });

  it('preserves older-history recovery when initial auto-fallback lands on a sparse 5m page', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockHistoryBatchSize = 10;
    mockHistoryRequestCandleCount = 100;
    const latestTimestamp = 1_000_000;
    const olderTimestamp = latestTimestamp - 3600;
    const boundaryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();

    mockFetchHistory.mockImplementation(async ({ interval, timeTo }) => {
      if (interval.value === '1') {
        return { points: [], total: 0 };
      }
      if (interval.value === '5' && timeTo >= latestTimestamp) {
        return buildResponse(120, latestTimestamp);
      }
      if (interval.value === '1W') {
        return boundaryRequest.promise;
      }
      if (interval.value === '1D') {
        return buildResponse(90, olderTimestamp);
      }
      if (interval.value === '5') {
        return buildResponse(95, olderTimestamp);
      }
      return { points: [], total: 0 };
    });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('5'),
    );
    await waitFor(() =>
      expect(
        mockFetchHistory.mock.calls.some(
          ([req]) => req.interval.value === '1W',
        ),
      ).toBe(true),
    );
    const weeklyCall = mockFetchHistory.mock.calls.find(
      ([req]) => req.interval.value === '1W',
    )?.[0];
    expect(weeklyCall?.signal.aborted).toBe(false);

    await act(async () => {
      boundaryRequest.resolve(buildResponse(90, olderTimestamp));
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(result.current.points.map((point) => point.t)).toEqual([
        olderTimestamp,
        latestTimestamp,
      ]),
    );
  });

  it('keeps polling an empty WebSocket-backed market interval until trades resume', async () => {
    jest.useFakeTimers();
    mockFetchHistory.mockResolvedValue({ points: [], total: 0 });

    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.dataState.status).toBe('empty');

    mockFetchHistory.mockResolvedValue(buildResponse(200, 1_000_000));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.points.map((point) => point.c)).toEqual([200]);
    expect(result.current.dataState.status).toBe('live');
  });

  it('aborts selected-interval history when time navigation takes over', async () => {
    const intervalRequest = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockReturnValueOnce(intervalRequest.promise)
      .mockResolvedValueOnce(buildResponse(80, 500_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    act(() => result.current.handleIntervalChange('1'));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    const intervalHistorySignal = mockFetchHistory.mock.calls[1]?.[0].signal;
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 500_000,
      });
    });

    expect(result.current.candleIntervalSeconds).toBe(60);
    expect(result.current.points.map((point) => point.t)).toEqual([500_000]);
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        target: { kind: 'timestamp', timestamp: 500_000 },
      }),
    );
    expect(intervalHistorySignal?.aborted).toBe(true);

    await act(async () => {
      intervalRequest.resolve(buildResponse(110, 1_000_000));
      await intervalRequest.promise;
    });
    expect(result.current.points.map((point) => point.t)).toEqual([500_000]);
  });

  it('loads newer pages without moving a historical viewport to the right edge', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 990_000))
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 70 + index,
            timestamp: 100_000 + index * 900,
          })),
        ),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 170 + index,
            timestamp: 190_000 + index * 900,
          })),
        ),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 270 + index,
            timestamp: 280_000 + index * 900,
          })),
        ),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 189_100,
      });
    });
    const viewportRequestId = result.current.viewportRequest?.requestId;
    act(() =>
      result.current.handleViewportRequestApplied(viewportRequestId ?? 0),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 100,
        startIndex: 80,
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(200));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: 189_101,
        timeTo: 279_100,
      }),
    );
    expect(result.current.viewportRequest).toEqual(
      expect.objectContaining({
        preserveVisibleAnchor: true,
        target: {
          kind: 'timestamp',
          timestamp: 180_100,
        },
      }),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 200,
        startIndex: 0,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 100,
        startIndex: 80,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);

    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 200,
        startIndex: 180,
      }),
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(4));
  });

  it('loads newer history on to the time a split view chart follows in one page', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 990_000))
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 70 + index,
            timestamp: 100_000 + index * 900,
          })),
        ),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 445 }, (_, index) => ({
            close: 170 + index,
            timestamp: 190_000 + index * 900,
          })),
        ),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    // A picked date range leaves the chart with that range's candles only.
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 189_100,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    // The chart lines up with another one of the split view, much further on.
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 100,
        startIndex: 80,
        followedTimeRange: { from: 480_000, to: 500_000 },
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(545));
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    // Past the followed time at once, instead of 100 candles a page.
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: 189_101,
        timeTo: 590_000,
      }),
    );
  });

  it('fills a history gap on to the time a split view chart follows in one page', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_036_000_000);
    mockHistoryBatchSize = 1000;
    mockHistoryRequestCandleCount = 1000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({ count: 10, firstTimestamp: 1_000_000 }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({ count: 3, firstTimestamp: 100_000 }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({ count: 200, firstTimestamp: 110_800 }),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(10));
    // A picked date range on the same interval leaves a gap before the
    // latest candles.
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 107_200,
      });
    });
    expect(result.current.points).toHaveLength(13);
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    // Another chart of the split view leads, at a time inside the gap.
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 4,
        startIndex: 0,
        followedTimeRange: { from: 500_000, to: 520_000 },
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(213));
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 107_201,
        timeTo: 880_000,
      }),
    );
  });

  it('loads newer pages without recentering an empty future viewport', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 990_000))
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 70 + index,
            timestamp: 100_000 + index * 900,
          })),
        ),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 170 + index,
            timestamp: 190_000 + index * 900,
          })),
        ),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse(
          Array.from({ length: 100 }, (_, index) => ({
            close: 270 + index,
            timestamp: 280_000 + index * 900,
          })),
        ),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await waitFor(() =>
      expect(result.current.intervalConfig.activeInterval).toBe('15'),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 189_100,
      });
    });
    const viewportRequestId = result.current.viewportRequest?.requestId;
    act(() =>
      result.current.handleViewportRequestApplied(viewportRequestId ?? 0),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 100,
        startIndex: 100,
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(200));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '15' }),
        timeFrom: 189_101,
        timeTo: 279_100,
      }),
    );
    expect(result.current.viewportRequest).toBeNull();
  });

  it('finds the next newer candle after an empty forward window', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(300_000_000);
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 290_000))
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 70, timestamp: 100_000 },
          { close: 80, timestamp: 100_900 },
        ]),
      )
      .mockResolvedValueOnce({ points: [], total: 0 })
      .mockResolvedValueOnce(buildResponse(90, 192_000))
      .mockResolvedValueOnce({ points: [], total: 0 });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 100_900,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );

    await waitFor(() =>
      expect(result.current.points.map((point) => point.t)).toContain(192_000),
    );
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 100_901,
        timeTo: 190_900,
      }),
    );
    expect(mockFetchHistory.mock.calls[3]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 190_901,
        timeTo: 300_000,
      }),
    );
  });

  it('does not let a bounded time-range response disable older pagination', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(108_100_000);
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    const targetPoints = Array.from({ length: 10 }, (_, index) => ({
      close: 70 + index,
      timestamp: 100_000 + index * 900,
    }));
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 108_100))
      .mockResolvedValueOnce(buildMultiPointResponse(targetPoints))
      .mockResolvedValueOnce(buildResponse(60, 99_100));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() =>
      result.current.handleIntervalChange('15', {
        skipNextHistoryRequest: true,
      }),
    );
    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 100_000,
        to: 108_100,
      });
    });
    act(() =>
      result.current.handleViewportRequestApplied(
        result.current.viewportRequest?.requestId ?? 0,
      ),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 10,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeTo: 99_999,
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.t).toBe(99_100));
  });

  it('hides another series immediately and ignores its obsolete response', async () => {
    const firstRequest = createDeferred<IMarketTokenKLineResponse | null>();
    const secondRequest = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise);

    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0x123' } },
    );

    rerender({ tokenAddress: '0x456' });
    expect(result.current.points).toEqual([]);

    await act(async () => {
      secondRequest.resolve(buildResponse(200));
      await secondRequest.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));

    await act(async () => {
      firstRequest.resolve(buildResponse(100));
      await firstRequest.promise;
    });
    expect(result.current.points[0]?.c).toBe(200);
  });

  it('applies Market metadata without restarting in-flight address history', async () => {
    const historyRequest = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory.mockReturnValue(historyRequest.promise);
    const { result, rerender } = renderHook(
      ({
        realtime,
        symbol,
      }: {
        realtime: 'disabled' | 'websocket';
        symbol: string;
      }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ realtime, symbol }),
        }),
      {
        initialProps: {
          realtime: 'disabled' as 'disabled' | 'websocket',
          symbol: '',
        },
      },
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(1));
    const initialHistorySignal = mockFetchHistory.mock.calls[0]?.[0].signal;
    expect(mockSubscribeRealtime).not.toHaveBeenCalled();
    expect(result.current.dataProviderKey).toBe('market:evm--1:0x123');

    rerender({ realtime: 'websocket', symbol: 'MSTRon' });
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);
    expect(initialHistorySignal?.aborted).toBe(false);
    expect(result.current.dataProviderKey).toBe('market:evm--1:0x123');

    await act(async () => {
      historyRequest.resolve(buildResponse(100));
      await historyRequest.promise;
    });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);
  });

  it('keeps realtime subscribed when time navigation aborts initial history', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(500_000_000);
    const initialHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory
      .mockReturnValueOnce(initialHistoryRequest.promise)
      .mockResolvedValueOnce(buildResponse(90, 499_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    const initialHistorySignal = mockFetchHistory.mock.calls[0]?.[0].signal;
    const realtimeSignal = mockSubscribeRealtime.mock.calls[0]?.[0].signal;

    await act(async () => {
      await result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: 499_000,
        to: 499_000,
      });
    });

    expect(initialHistorySignal?.aborted).toBe(true);
    expect(realtimeSignal?.aborted).toBe(false);
    pushRealtimePoint({
      o: 90,
      h: 101,
      l: 89,
      c: 100,
      v: 12,
      t: 500_000,
    });
    expect(result.current.points.map((point) => point.t)).toEqual([
      499_000, 500_000,
    ]);
  });

  it('merges replacement and appended realtime candles', async () => {
    const handleRealtimePoint = jest.fn();
    mockFetchHistory.mockResolvedValue(buildResponse(100));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint: handleRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
    expect(result.current.dataState.status).toBe('live');
    pushRealtimePoint({ o: 100, h: 106, l: 99, c: 105, v: 12, t: 100 });
    expect(result.current.chartPictureVersion).toBe(0);
    pushRealtimePoint({ o: 105, h: 111, l: 104, c: 110, v: 8, t: 200 });

    expect(result.current.points.map((point) => point.c)).toEqual([105, 110]);
    expect(result.current.chartPictureVersion).toBe(1);
    expect(result.current.dataState.status).toBe('live');
    expect(handleRealtimePoint).toHaveBeenNthCalledWith(1, {
      o: 100,
      h: 106,
      l: 99,
      c: 105,
      v: 12,
      t: 100,
    });
    expect(handleRealtimePoint).toHaveBeenNthCalledWith(2, {
      o: 105,
      h: 111,
      l: 104,
      c: 110,
      v: 8,
      t: 200,
    });
  });

  it.each([
    ['1m', '1', 60],
    ['5m', '5', 300],
    ['15m', '15', 900],
    ['30m', '30', 1800],
    ['1h', '60', 3600],
    ['4h', '240', 14_400],
    ['1d', '1D', 86_400],
  ] as const)(
    'repairs one missing Hyperliquid %s candle with a single bounded request',
    async (hyperliquidValue, interval, step) => {
      const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
        interval,
        step,
      );
      await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
      expect(mockFetchHistory).toHaveBeenLastCalledWith(
        expect.objectContaining({
          interval: expect.objectContaining({ hyperliquidValue }),
          timeFrom: left,
          timeTo: right - 1,
        }),
      );
      pushRealtimePoint(buildResponse(125, right).points[0]);
      const repaired = buildMultiPointResponse([
        { close: 110, timestamp: left },
        { close: 115, timestamp: middle },
      ]);
      await act(async () => {
        gap.resolve({
          points: [
            ...buildResponse(80, left - step).points,
            ...repaired.points,
            ...buildResponse(90, right).points,
          ],
          total: 4,
        });
        await gap.promise;
      });
      expect(result.current.points).toEqual([
        ...repaired.points,
        ...buildResponse(125, right).points,
      ]);
      expect(result.current.viewportRequest).toBeNull();
      expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    },
  );

  it('keeps late Hyperliquid ticks for the left and missing candles during local repair', async () => {
    const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
      '1',
      60,
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    act(() =>
      result.current.handleVisiblePointRangeChange({
        startIndex: 0,
        endIndex: 1,
      }),
    );

    await act(async () => {
      realtimePointListener?.(buildResponse(105, left).points[0]);
      realtimePointListener?.(buildResponse(118, middle).points[0]);
      gap.resolve(
        buildMultiPointResponse([
          { close: 110, timestamp: left },
          { close: 115, timestamp: middle },
        ]),
      );
      await gap.promise;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 105],
      [middle, 118],
      [right, 120],
    ]);
    expect(result.current.viewportRequest).toBeNull();
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it.each(['latest page', 'indicator warmup'] as const)(
    'keeps the newer Hyperliquid %s when an earlier gap response arrives later',
    async (page) => {
      const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
        '1',
        60,
      );
      await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
      mockHistoryRequestCandleCount = 3;
      const refresh = createDeferred<IMarketTokenKLineResponse>();
      const fromWarmup = page === 'indicator warmup';
      if (fromWarmup) {
        mockInitialHistoryRequestCandleCount = 1;
        mockFetchHistory.mockResolvedValueOnce(buildResponse(120, right));
      }
      mockFetchHistory.mockReturnValueOnce(refresh.promise);
      act(() => result.current.handleRetry());
      await waitFor(() =>
        expect(mockFetchHistory).toHaveBeenCalledTimes(fromWarmup ? 4 : 3),
      );

      const refreshed = buildMultiPointResponse([
        { close: 111, timestamp: left },
        { close: 116, timestamp: middle },
      ]);
      const expected = [
        ...refreshed.points,
        ...buildResponse(120, right).points,
      ];
      await act(async () => {
        refresh.resolve(refreshed);
        await refresh.promise;
      });
      expect(result.current.points).toEqual(expected);

      await act(async () => {
        gap.resolve(
          buildMultiPointResponse([
            { close: 110, timestamp: left },
            { close: 115, timestamp: middle },
          ]),
        );
        await gap.promise;
      });
      expect(result.current.points).toEqual(expected);
      expect(mockFetchHistory).toHaveBeenCalledTimes(fromWarmup ? 4 : 3);
    },
  );

  it('orders Hyperliquid gap repairs by the successful retry and keeps later realtime ticks', async () => {
    jest.useFakeTimers();
    const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
      '1',
      60,
    );
    const retry = createDeferred<IMarketTokenKLineResponse>();
    mockFetchHistory.mockReturnValueOnce(retry.promise);
    await act(async () => {
      gap.reject(new Error('transient read error'));
      await gap.promise.catch(() => undefined);
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    pushRealtimePoint(buildResponse(106, left).points[0]);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);

    pushRealtimePoint(buildResponse(118, middle).points[0]);
    await act(async () => {
      retry.resolve(
        buildMultiPointResponse([
          { close: 110, timestamp: left },
          { close: 115, timestamp: middle },
        ]),
      );
      await retry.promise;
    });

    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 110],
      [middle, 118],
      [right, 120],
    ]);
  });

  it('orders a rate-limited Hyperliquid gap repair by its last send and keeps later realtime ticks', async () => {
    const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
      '1',
      60,
    );
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));

    // The provider waits out the rate limit and sends the request again itself.
    pushRealtimePoint(buildResponse(106, left).points[0]);
    mockFetchHistory.mock.calls[1]?.[0].onRateLimitRetry?.();
    pushRealtimePoint(buildResponse(118, middle).points[0]);
    await act(async () => {
      gap.resolve(
        buildMultiPointResponse([
          { close: 110, timestamp: left },
          { close: 115, timestamp: middle },
        ]),
      );
      await gap.promise;
    });

    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 110],
      [middle, 118],
      [right, 120],
    ]);
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('updates a repaired Hyperliquid candle during date navigation and keeps later realtime ticks', async () => {
    const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
      '1',
      60,
    );
    await act(async () => {
      gap.resolve(
        buildMultiPointResponse([
          { close: 110, timestamp: left },
          { close: 115, timestamp: middle },
        ]),
      );
      await gap.promise;
    });
    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 110],
      [middle, 115],
      [right, 120],
    ]);

    mockHistoryRequestCandleCount = 10;
    const latest = createDeferred<IMarketTokenKLineResponse>();
    mockFetchHistory.mockReturnValueOnce(latest.promise);
    let navigationPromise = Promise.resolve();
    act(() => {
      navigationPromise = result.current.handleViewportTargetChange({
        kind: 'timeRange',
        from: right + 300,
        to: right + 600,
      });
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);

    pushRealtimePoint(buildResponse(125, right).points[0]);
    await act(async () => {
      latest.resolve(
        buildMultiPointResponse([
          { close: 111, timestamp: left },
          { close: 116, timestamp: middle },
          { close: 121, timestamp: right },
        ]),
      );
      await navigationPromise;
    });

    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 111],
      [middle, 116],
      [right, 125],
    ]);
  });

  it.each([
    { mode: 'live', followsLive: true },
    { mode: 'panned', followsLive: false },
  ])(
    'preserves the $mode viewport during Hyperliquid gap repair after a delayed visible range report',
    async ({ followsLive }) => {
      const { gap, left, middle, result, right } = await renderPerpsRealtimeGap(
        '1',
        60,
      );
      const pointCount = result.current.points.length;
      const range = {
        startIndex: 0,
        endIndex: pointCount,
        followsLive,
      };
      const next = right + 60;
      pushRealtimePoint(buildResponse(125, next).points[0]);
      expect(result.current.points).toHaveLength(pointCount + 1);
      act(() => result.current.handleVisiblePointRangeChange(range));

      await act(async () => {
        gap.resolve(
          buildMultiPointResponse([
            { close: 110, timestamp: left },
            { close: 115, timestamp: middle },
          ]),
        );
        await gap.promise;
      });

      expect(result.current.points.map((point) => point.t)).toEqual([
        left,
        middle,
        right,
        next,
      ]);
      expect(result.current.viewportRequest).toEqual(
        followsLive
          ? null
          : expect.objectContaining({
              preserveVisibleAnchor: true,
              insertedAfterAnchor: 1,
              target: { kind: 'timestamp', timestamp: left },
            }),
      );
    },
  );

  it('does not request the same Hyperliquid gap again after an empty response', async () => {
    const { gap, left, result, right } = await renderPerpsRealtimeGap('1', 60);
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    await act(async () => {
      gap.resolve({ points: [], total: 0 });
      await gap.promise;
    });

    pushRealtimePoint(buildResponse(125, right).points[0]);
    await act(async () =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );

    expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
      [left, 105],
      [right, 125],
    ]);
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('applies price ticks to 1m candles without replacing history OHLCV', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
    mockFetchHistory.mockResolvedValue(buildResponse(100, 3720));
    const onRealtimePoint = jest.fn();
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());

    act(() => {
      realtimePointListener?.({ price: 105, t: 3730 });
      realtimePointListener?.({ price: 95, t: 3731 });
    });
    expect(result.current.points).toEqual([
      { o: 100, h: 105, l: 95, c: 95, v: 10, t: 3720 },
    ]);
    expect(onRealtimePoint).toHaveBeenLastCalledWith(result.current.points[0]);

    act(() => {
      realtimePointListener?.({ price: 110, t: 3780 });
      realtimePointListener?.({ price: 115, t: 3781 });
      realtimePointListener?.({ price: 90, t: 3779 });
    });
    expect(result.current.points).toEqual([
      { o: 100, h: 105, l: 95, c: 95, v: 10, t: 3720 },
      { o: 110, h: 115, l: 110, c: 115, v: 0, t: 3780 },
    ]);
    expect(onRealtimePoint).toHaveBeenCalledTimes(4);
    expect(onRealtimePoint).toHaveBeenLastCalledWith(result.current.points[1]);
  });

  it('keeps one fixed realtime subscription across chart interval changes', async () => {
    mockRealtimeInterval = '15';
    mockFetchHistory.mockResolvedValue(buildResponse(100, 3600));
    const onRealtimePoint = jest.fn();
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1));
    const request = mockSubscribeRealtime.mock.calls[0][0];
    expect(request.interval.marketWsValue).toBe('15m');

    for (const interval of ['1', '15', '240', '1D', '1'] as const) {
      act(() => result.current.handleIntervalChange(interval));
      await waitFor(() => {
        expect(result.current.intervalConfig.activeInterval).toBe(interval);
        expect(result.current.points[0]?.c).toBe(100);
      });
      expect(request.getActiveInterval?.().value).toBe(interval);
      expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1);
      expect(mockUnsubscribe).not.toHaveBeenCalled();
      expect(request.signal.aborted).toBe(false);
      act(() => request.onPoint({ price: 105, t: 3630 }));
      expect(result.current.points.at(-1)?.c).toBe(105);
      expect(onRealtimePoint).toHaveBeenLastCalledWith(
        result.current.points.at(-1),
      );
    }
    unmount();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(request.signal.aborted).toBe(true);
  });

  it.each([
    [
      '60',
      '2026-09-17T04:00:00Z',
      '2026-09-17T05:02:00Z',
      '2026-09-17T05:00:00Z',
    ],
    [
      '1W',
      '2026-09-14T00:00:00Z',
      '2026-09-21T01:00:00Z',
      '2026-09-21T00:00:00Z',
    ],
    [
      '1M',
      '2026-01-01T00:00:00Z',
      '2026-03-01T01:00:00Z',
      '2026-03-01T00:00:00Z',
    ],
    [
      '1M',
      '2026-01-31T16:00:00Z',
      '2026-02-28T17:00:00Z',
      '2026-02-28T16:00:00Z',
    ],
  ] as const)(
    'keeps the %s history boundary when a price tick starts a new candle',
    async (interval, historyDate, tickDate, expectedDate) => {
      mockReadTradingViewNativeActiveInterval.mockReturnValue(interval);
      const historyTimestamp = Date.parse(historyDate) / 1000;
      mockFetchHistory.mockResolvedValue(buildResponse(100, historyTimestamp));
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ realtime: 'websocket' }),
        }),
      );
      await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
      await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
      act(() => {
        realtimePointListener?.({ price: 105, t: Date.parse(tickDate) / 1000 });
      });
      expect(result.current.points.at(-1)).toEqual({
        o: 105,
        h: 105,
        l: 105,
        c: 105,
        v: 0,
        t: Date.parse(expectedDate) / 1000,
      });
      expect(result.current.points[0]).toEqual(
        buildResponse(100, historyTimestamp).points[0],
      );
    },
  );

  it.each(['commit', 'cancel'] as const)(
    'keeps the committed subscription live through a suspended source change and %s',
    async (outcome) => {
      mockFetchHistory.mockResolvedValue(buildResponse(100));
      const currentPriceUpdate = jest.fn();
      const pendingPriceUpdate = jest.fn();
      const suspendedRender = jest.fn();
      const suspension = createDeferred<void>();
      const currentSource = buildMarketSource({ realtime: 'websocket' });
      const pendingSource = buildMarketSource({
        tokenAddress: '0x456',
        realtime: 'websocket',
      });
      const currentProps = {
        source: currentSource,
        onRealtimePoint: currentPriceUpdate,
        shouldSuspend: false,
      };
      const pendingProps = {
        source: pendingSource,
        onRealtimePoint: pendingPriceUpdate,
        shouldSuspend: true,
      };
      const { result, rerender } = renderHook(
        ({ source, onRealtimePoint, shouldSuspend }) => {
          const chart = useTradingViewNativeKLine({ source, onRealtimePoint });
          if (shouldSuspend) {
            suspendedRender();
            use(suspension.promise);
          }
          return chart;
        },
        {
          initialProps: currentProps,
          wrapper: ({ children }) =>
            createElement(Suspense, { fallback: null }, children),
        },
      );
      await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
      await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
      const currentSubscription = mockSubscribeRealtime.mock.calls[0][0];

      await act(async () => {
        startTransition(() => rerender(pendingProps));
      });

      expect(suspendedRender).toHaveBeenCalled();
      expect(currentSubscription.signal.aborted).toBe(false);
      expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1);
      const currentPoint = { o: 100, h: 106, l: 99, c: 105, v: 12, t: 200 };
      await act(async () => {
        currentSubscription.onPoint(currentPoint);
      });

      expect(currentPriceUpdate).toHaveBeenCalledTimes(1);
      expect(currentPriceUpdate).toHaveBeenLastCalledWith(currentPoint);
      expect(pendingPriceUpdate).not.toHaveBeenCalled();
      expect(result.current.points.at(-1)).toEqual(currentPoint);

      const finalProps = outcome === 'commit' ? pendingProps : currentProps;
      await act(async () => {
        rerender({ ...finalProps, shouldSuspend: false });
      });
      await waitFor(() =>
        expect(mockSubscribeRealtime).toHaveBeenCalledTimes(
          outcome === 'commit' ? 2 : 1,
        ),
      );
      expect(currentSubscription.signal.aborted).toBe(outcome === 'commit');
      const nextPoint = { ...currentPoint, c: 110, h: 111, t: 300 };
      await act(async () => {
        realtimePointListener?.(nextPoint);
      });

      expect(finalProps.onRealtimePoint).toHaveBeenLastCalledWith(nextPoint);
      expect(result.current.points.at(-1)).toEqual(nextPoint);
    },
  );

  it.each([
    { networkId: 'evm--1', tokenAddress: '0x456' },
    { networkId: 'evm--8453', tokenAddress: '0x123' },
  ])(
    'rejects old subscription prices before passive cleanup after switching to %j',
    async (nextToken) => {
      mockFetchHistory.mockResolvedValue(buildResponse(100));
      const previousPriceUpdate = jest.fn();
      const nextPriceUpdate = jest.fn();
      const emitPreviousPoint = jest.fn();
      let emittedBeforeCleanup = false;
      const { result, rerender } = renderHook(
        ({ networkId, tokenAddress, onRealtimePoint }) => {
          const chart = useTradingViewNativeKLine({
            onRealtimePoint,
            source: buildMarketSource({
              networkId,
              tokenAddress,
              realtime: 'websocket',
            }),
          });
          useLayoutEffect(() => {
            if (networkId !== 'evm--1' || tokenAddress !== '0x123') {
              emitPreviousPoint();
            }
          }, [networkId, tokenAddress]);
          return chart;
        },
        {
          initialProps: {
            networkId: 'evm--1',
            tokenAddress: '0x123',
            onRealtimePoint: previousPriceUpdate,
          },
        },
      );

      await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
      await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
      const previousSubscription = mockSubscribeRealtime.mock.calls[0][0];
      const previousSignal = previousSubscription.signal;
      emitPreviousPoint.mockImplementation(() => {
        emittedBeforeCleanup = !previousSignal.aborted;
        previousSubscription.onPoint({
          o: 100,
          h: 106,
          l: 99,
          c: 105,
          v: 12,
          t: 100,
        });
      });

      rerender({ ...nextToken, onRealtimePoint: nextPriceUpdate });

      expect(emittedBeforeCleanup).toBe(true);
      expect(previousPriceUpdate).not.toHaveBeenCalled();
      expect(nextPriceUpdate).not.toHaveBeenCalled();
      expect(previousSignal.aborted).toBe(true);

      await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
      await waitFor(() =>
        expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2),
      );
      const currentPoint = { o: 100, h: 111, l: 99, c: 110, v: 12, t: 200 };
      pushRealtimePoint(currentPoint);
      expect(nextPriceUpdate).toHaveBeenCalledTimes(1);
      expect(nextPriceUpdate).toHaveBeenLastCalledWith(currentPoint);
    },
  );

  it('updates an older candle without publishing it as the latest price', async () => {
    mockFetchHistory.mockResolvedValue(
      buildMultiPointResponse([
        { close: 100, timestamp: 100 },
        { close: 200, timestamp: 200 },
      ]),
    );
    const onRealtimePoint = jest.fn();
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(2));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());

    pushRealtimePoint({ o: 100, h: 106, l: 99, c: 105, v: 12, t: 100 });

    expect(result.current.points.map((point) => point.c)).toEqual([105, 200]);
    expect(onRealtimePoint).not.toHaveBeenCalled();
  });

  it('ignores delayed price updates within a batch and keeps updates to the current candle', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(100));
    const onRealtimePoint = jest.fn();
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );
    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
    const currentPoint = { o: 100, h: 301, l: 99, c: 300, v: 12, t: 300 };
    const updatedPoint = { ...currentPoint, c: 310, h: 311 };

    act(() => {
      realtimePointListener?.(currentPoint);
      realtimePointListener?.({ ...currentPoint, c: 250, t: 200 });
      realtimePointListener?.(updatedPoint);
    });

    expect(onRealtimePoint).toHaveBeenCalledTimes(2);
    expect(onRealtimePoint).toHaveBeenNthCalledWith(1, currentPoint);
    expect(onRealtimePoint).toHaveBeenNthCalledWith(2, updatedPoint);
    expect(result.current.points.at(-1)).toEqual(updatedPoint);
  });

  it('discards realtime candles until initial history is ready', async () => {
    const historyRequest = createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory.mockReturnValue(historyRequest.promise);
    const handleRealtimePoint = jest.fn();
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        onRealtimePoint: handleRealtimePoint,
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalled());
    pushRealtimePoint({ o: 100, h: 106, l: 99, c: 105, v: 12, t: 100 });
    expect(result.current.points).toEqual([]);
    expect(handleRealtimePoint).not.toHaveBeenCalled();
    expect(mockEmitTradingViewNativeDebugEvent).toHaveBeenCalledWith({
      details: expect.objectContaining({
        reason: 'history-not-ready',
      }),
      level: 'warning',
      name: 'realtime.point.ignored',
    });
    await act(async () => {
      historyRequest.resolve(buildResponse(100));
      await historyRequest.promise;
    });

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    pushRealtimePoint({ o: 100, h: 106, l: 99, c: 105, v: 12, t: 100 });
    expect(result.current.points[0]?.c).toBe(105);
    expect(handleRealtimePoint).toHaveBeenCalledTimes(1);
  });

  it('preloads older history from a half-screen buffer to a full screen', async () => {
    mockHistoryBatchSize = 150;
    mockHistoryRequestCandleCount = 45;
    const olderHistoryRequest =
      createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 150,
          firstTimestamp: 1_000_000,
          startingClose: 100,
        }),
      )
      .mockReturnValueOnce(olderHistoryRequest.promise)
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 249, timestamp: 1_536_400 },
          { close: 250, timestamp: 1_540_000 },
        ]),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(150));
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 136,
        startIndex: 46,
      }),
    );
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.handleVisiblePointRangeChange({
        endIndex: 135,
        startIndex: 45,
      });
      result.current.handleVisiblePointRangeChange({
        endIndex: 90,
        startIndex: 0,
      });
    });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({ value: '60' }),
        timeFrom: 837_999,
        timeTo: 999_999,
      }),
    );

    await act(async () => {
      olderHistoryRequest.resolve(
        buildSequentialResponse({
          count: 45,
          firstTimestamp: 838_000,
          startingClose: 55,
        }),
      );
      await olderHistoryRequest.promise;
    });
    await waitFor(() => expect(result.current.points).toHaveLength(195));
    expect(result.current.points.slice(0, 3).map((point) => point.c)).toEqual([
      55, 56, 57,
    ]);

    updateVisibility(false);
    updateVisibility(true);
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.points).toHaveLength(196));
    expect(result.current.points.at(-1)?.c).toBe(250);
  });

  it.each([
    { loadsMore: true, olderCount: 32, visibleCount: 53 },
    { loadsMore: false, olderCount: 33, visibleCount: 53 },
    { loadsMore: true, olderCount: 32, visibleCount: 20 },
    { loadsMore: false, olderCount: 33, visibleCount: 20 },
  ])(
    'loads older stock candles until MACD can start with the view: $olderCount before $visibleCount visible ones',
    async ({ loadsMore, olderCount, visibleCount }) => {
      const count = olderCount + visibleCount;
      mockFetchHistory
        .mockResolvedValueOnce(
          buildSequentialResponse({ count, firstTimestamp: 1_000_000 }),
        )
        .mockResolvedValueOnce(buildResponse(1, 996_400));
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({
          source: { kind: 'stock', stockId: 'AAPL' },
        }),
      );
      await waitFor(() => expect(result.current.points).toHaveLength(count));
      const macd = calculateTradingViewNativeMacd(
        result.current.points.map((point) => point.c),
      );
      expect(macd.signal[olderCount] === null).toBe(loadsMore);
      expect(macd.histogram[olderCount] === null).toBe(loadsMore);

      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: count,
          startIndex: olderCount,
        }),
      );

      await waitFor(() =>
        expect(result.current.points).toHaveLength(count + Number(loadsMore)),
      );
      expect(mockFetchHistory).toHaveBeenCalledTimes(loadsMore ? 2 : 1);
    },
  );

  it.each<[string, ITradingViewNativeSource]>([
    ['token', buildMarketSource()],
    ['Perps', buildPerpsSource('BTC')],
    ['asset', { kind: 'asset', assetId: 'btc' }],
  ])(
    'loads no older %s candles while half a view of them is loaded',
    async (_name, source) => {
      mockFetchHistory.mockResolvedValueOnce(
        buildSequentialResponse({ count: 81, firstTimestamp: 1_000_000 }),
      );
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source }),
      );
      await waitFor(() => expect(result.current.points).toHaveLength(81));

      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: 81,
          startIndex: 28,
        }),
      );

      expect(mockFetchHistory).toHaveBeenCalledTimes(1);
    },
  );

  it('retries a transient older-history failure automatically', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(110, 1_003_600))
      .mockRejectedValueOnce(new Error('temporary older-history failure'))
      .mockResolvedValueOnce(buildResponse(90, 996_400));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1001);
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(result.current.points.map((point) => point.t)).toEqual([
      996_400, 1_003_600,
    ]);
  });

  it('keeps an OHLC chart when a single-value older page is empty', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce({
        pointType: 'single',
        points: [],
        total: 0,
      });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    expect(result.current.chartType).toBe('candlestick');
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(result.current.chartType).toBe('candlestick');

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('does not prepend CoinGecko fallback history to Market history', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce({
        ...buildMultiPointResponse([
          { close: 80, timestamp: 992_800 },
          { close: 90, timestamp: 996_400 },
        ]),
        historySource: 'fallback',
        pointType: 'single',
      });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    expect(result.current.chartType).toBe('candlestick');
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(result.current.points).toHaveLength(2);
    expect(result.current.points.map((point) => point.c)).toEqual([100, 110]);
    expect(result.current.chartType).toBe('candlestick');
  });

  it('follows the Market API 2000-slot window and 299-point page contract', async () => {
    mockHistoryBatchSize = 299;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 299,
          firstTimestamp: 10_000_000,
          startingClose: 1000,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 299,
          firstTimestamp: 8_923_600,
          startingClose: 700,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 298,
          firstTimestamp: 7_850_800,
          startingClose: 400,
        }),
      )
      .mockResolvedValueOnce(buildResponse(399, 7_847_200));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(299));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 2_799_999,
        timeTo: 9_999_999,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(598));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    expect(mockFetchHistory.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 1_723_599,
        timeTo: 8_923_599,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(896));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(4));
    expect(mockFetchHistory.mock.calls[3]?.[0]).toEqual(
      expect.objectContaining({
        timeFrom: 650_799,
        timeTo: 7_850_799,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(897));
  });

  it('continues native Market pagination after a sparse 199-point page', async () => {
    mockHistoryBatchSize = 200;
    mockHistoryRequestCandleCount = 2000;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 200,
          firstTimestamp: 10_000_000,
          startingClose: 1000,
        }),
      )
      .mockResolvedValueOnce(
        buildSequentialResponse({
          count: 199,
          firstTimestamp: 9_283_600,
          startingClose: 800,
        }),
      )
      .mockResolvedValueOnce(buildResponse(799, 9_280_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ tokenAddress: '' }),
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(200));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.points).toHaveLength(399));

    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.points).toHaveLength(400));
  });

  it('keeps loading earlier stock pages and merges candles in time order', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 101, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce(buildResponse(99, 900_000))
      .mockResolvedValueOnce(buildResponse(98, 800_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'stock', stockId: 'AAPL' },
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(result.current.points).toHaveLength(3));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(result.current.points).toHaveLength(4));
    expect(result.current.points.map((point) => point.c)).toEqual([
      98, 99, 100, 101,
    ]);
    expect(mockFetchHistory.mock.calls[1][0].timeTo).toBe(999_999);
    expect(mockFetchHistory.mock.calls[2][0].timeTo).toBe(899_999);
    expect(
      mockFetchHistory.mock.calls.every(
        ([request]) => request.allowEarlierHistory,
      ),
    ).toBe(true);
  });

  it('does not request a market closure again that an earlier stock page already covered', async () => {
    // One page spans 100 hourly candles, as a stock page does.
    mockHistoryRequestCandleCount = 100;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 101, timestamp: 1_003_600 },
        ]),
      )
      // Inside the page's own window, with the closure after it.
      .mockResolvedValueOnce(buildResponse(99, 900_000))
      .mockResolvedValueOnce(buildResponse(98, 600_000));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'stock', stockId: 'AAPL' },
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(3));
    expect(mockFetchHistory.mock.calls[1][0]).toEqual(
      expect.objectContaining({ timeFrom: 639_999, timeTo: 999_999 }),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 3,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(4));
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2][0]).toEqual(
      expect.objectContaining({ timeFrom: 539_999, timeTo: 899_999 }),
    );
  });

  it('pages on past a weekend that the stock provider already scanned back over', async () => {
    mockReadTradingViewNativeActiveInterval.mockReturnValue('5');
    const monday = 1_000_000;
    // 56 hours earlier, more than the 400 candles one gap scan asks for at 5m.
    const friday = monday - 56 * 3600;
    const thursday = friday - 24 * 3600;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: monday },
          { close: 101, timestamp: monday + 300 },
        ]),
      )
      // Before the page's own window: the provider scanned back to find it.
      .mockResolvedValueOnce(buildResponse(99, friday))
      .mockResolvedValueOnce(buildResponse(98, thursday));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'stock', stockId: 'AAPL' },
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 2,
        startIndex: 0,
      }),
    );
    await waitFor(() => expect(result.current.points).toHaveLength(3));
    expect(mockFetchHistory.mock.calls[1][0]).toEqual(
      expect.objectContaining({ timeFrom: monday - 301, timeTo: monday - 1 }),
    );
    act(() =>
      result.current.handleVisiblePointRangeChange({
        endIndex: 3,
        startIndex: 0,
      }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(4));
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchHistory.mock.calls[2][0].timeTo).toBe(friday - 1);
  });

  it('fills the first view of a stock whose pages end in closed hours', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 11, 21, 16) });
    const hour = 3600;
    // Seven candles a day, Monday to Friday, from 14:00 UTC.
    const hasCandle = (timestamp: number) => {
      const date = new Date(timestamp * 1000);
      const weekday = date.getUTCDay();
      const time = date.getUTCHours();
      return weekday > 0 && weekday < 6 && time >= 14 && time < 21;
    };
    const fetchStock = jest.mocked(fetchMarketStockKLineData);
    fetchStock.mockReset();
    fetchStock.mockImplementation(async ({ timeFrom, timeTo }) => {
      const candles: { close: number; timestamp: number }[] = [];
      for (
        let timestamp = Math.ceil(timeFrom / hour) * hour;
        timestamp <= timeTo;
        timestamp += hour
      ) {
        if (hasCandle(timestamp)) {
          candles.push({ close: 100, timestamp });
        }
      }
      return { ...buildMultiPointResponse(candles), pointType: 'ohlc' };
    });
    mockCreateTradingViewNativeDataProvider.mockReturnValue(
      createTradingViewNativeStockDataProvider({
        kind: 'stock',
        stockId: 'AAPL',
      }),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: { kind: 'stock', stockId: 'AAPL' } }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    // Like the chart: shows the newest 53 candles and reports its range again
    // only when the number of candles has changed.
    let reportedCount = 0;
    while (result.current.points.length !== reportedCount) {
      const endIndex = result.current.points.length;
      await act(async () => {
        result.current.handleVisiblePointRangeChange({
          endIndex,
          followsLive: true,
          startIndex: Math.max(endIndex - 53, 0),
        });
        await jest.advanceTimersByTimeAsync(0);
      });
      reportedCount = endIndex;
    }

    // Enough for the first DEA value at the first candle in view.
    expect(reportedCount).toBeGreaterThanOrEqual(53 + 33);
    // Every request reaches further back, so no closed hours are asked twice.
    const requestEnds = fetchStock.mock.calls.map(([{ timeTo }]) => timeTo);
    expect(requestEnds).toEqual(
      [...new Set(requestEnds)].toSorted((first, second) => second - first),
    );
  });

  it.each<[string, ITradingViewNativeSource]>([
    ['token', buildMarketSource()],
    ['Perps', buildPerpsSource('BTC')],
    ['asset', { kind: 'asset', assetId: 'btc' }],
  ])(
    'still loads the candles that an older %s page left out before its end',
    async (_name, source) => {
      mockHistoryRequestCandleCount = 100;
      mockFetchHistory
        .mockResolvedValueOnce(
          buildMultiPointResponse([
            { close: 100, timestamp: 1_000_000 },
            { close: 101, timestamp: 1_003_600 },
          ]),
        )
        .mockResolvedValueOnce(buildResponse(98, 900_000))
        .mockResolvedValueOnce(buildResponse(99, 950_000));
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source }),
      );
      await waitFor(() => expect(result.current.points).toHaveLength(2));
      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: 2,
          startIndex: 0,
        }),
      );
      await waitFor(() => expect(result.current.points).toHaveLength(3));
      act(() =>
        result.current.handleVisiblePointRangeChange({
          endIndex: 3,
          startIndex: 0,
        }),
      );

      await waitFor(() => expect(result.current.points).toHaveLength(4));
      expect(mockFetchHistory.mock.calls[2][0].timeTo).toBe(999_999);
    },
  );

  it('loads older history through the Hyperliquid provider path', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 63_000, timestamp: 1_000_000 },
          { close: 64_000, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce(buildResponse(62_000, 996_400));
    const source: ITradingViewNativeSource = {
      kind: 'hyperliquid',
      coin: 'BTC',
      environment: 'mainnet',
    };
    const { result } = renderHook(() => useTradingViewNativeKLine({ source }));

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    expect(mockFetchHistory.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        interval: expect.objectContaining({
          hyperliquidValue: '1h',
          value: '60',
        }),
        timeFrom: 992_799,
        timeTo: 999_999,
      }),
    );
    await waitFor(() =>
      expect(result.current.points.map((point) => point.c)).toEqual([
        62_000, 63_000, 64_000,
      ]),
    );
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
  });

  it('aborts an obsolete older page when the series changes', async () => {
    const olderHistoryRequest =
      createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockReturnValueOnce(olderHistoryRequest.promise)
      .mockResolvedValueOnce(buildResponse(200, 2_000_000));
    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0x123' } },
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    const obsoleteRequest = mockFetchHistory.mock.calls[1]?.[0];

    rerender({ tokenAddress: '0x456' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));
    expect(obsoleteRequest?.signal.aborted).toBe(true);

    await act(async () => {
      olderHistoryRequest.resolve(buildResponse(90, 996_400));
      await olderHistoryRequest.promise;
    });
    expect(result.current.points.map((point) => point.c)).toEqual([200]);
  });

  it('ignores single-value metadata from an aborted older page', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    const olderHistoryRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockReturnValueOnce(olderHistoryRequest.promise)
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 200, timestamp: 2_000_000 },
          { close: 210, timestamp: 2_003_600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 120, timestamp: 1_100_000 },
          { close: 130, timestamp: 1_103_600 },
        ]),
      );
    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0x123' } },
    );

    await waitFor(() =>
      expect(result.current.points.map((point) => point.c)).toEqual([100, 110]),
    );
    expect(result.current.chartType).toBe('candlestick');
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    const obsoleteRequest = mockFetchHistory.mock.calls[1]?.[0];

    rerender({ tokenAddress: '0x456' });
    await waitFor(() =>
      expect(result.current.points.map((point) => point.c)).toEqual([200, 210]),
    );
    expect(obsoleteRequest?.signal.aborted).toBe(true);

    await act(async () => {
      olderHistoryRequest.resolve({
        ...buildMultiPointResponse([
          { close: 80, timestamp: 992_800 },
          { close: 90, timestamp: 996_400 },
        ]),
        pointType: 'single',
      });
      await olderHistoryRequest.promise;
    });

    rerender({ tokenAddress: '0x123' });
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(4));
    await waitFor(() =>
      expect(result.current.points.map((point) => point.c)).toEqual([120, 130]),
    );
    expect(result.current.chartType).toBe('candlestick');
  });

  it('resets history source selection when a series lifecycle restarts', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(
        buildFallbackMultiPointResponse([{ close: 100, timestamp: 1_000_000 }]),
      )
      .mockResolvedValueOnce(buildResponse(200, 2_000_000))
      .mockResolvedValueOnce(buildResponse(120, 1_100_000));
    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0x123' } },
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));

    rerender({ tokenAddress: '0x456' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));

    rerender({ tokenAddress: '0x123' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(120));
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
  });

  it('resets chart type classification when a series lifecycle restarts', async () => {
    mockHistoryBatchSize = 2;
    mockHistoryRequestCandleCount = 2;
    mockFetchHistory
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 100, timestamp: 1_000_000 },
          { close: 110, timestamp: 1_003_600 },
        ]),
      )
      .mockResolvedValueOnce(
        buildMultiPointResponse([
          { close: 200, timestamp: 2_000_000 },
          { close: 210, timestamp: 2_003_600 },
        ]),
      )
      .mockResolvedValueOnce({
        ...buildFallbackMultiPointResponse([
          { close: 120, timestamp: 1_100_000 },
          { close: 130, timestamp: 1_103_600 },
        ]),
        pointType: 'single',
      });
    const { result, rerender } = renderHook(
      ({ tokenAddress }: { tokenAddress: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ tokenAddress }),
        }),
      { initialProps: { tokenAddress: '0x123' } },
    );

    await waitFor(() => expect(result.current.points).toHaveLength(2));
    expect(result.current.points[0]?.c).toBe(100);
    expect(result.current.chartType).toBe('candlestick');

    rerender({ tokenAddress: '0x456' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));

    rerender({ tokenAddress: '0x123' });
    await waitFor(() => expect(result.current.points[0]?.c).toBe(120));
    expect(result.current.chartType).toBe('line');
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
  });

  it('resets the series when the CoinGecko fallback identity changes', async () => {
    const olderHistoryRequest =
      createDeferred<IMarketTokenKLineResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockReturnValueOnce(olderHistoryRequest.promise)
      .mockResolvedValueOnce(buildResponse(200, 2_000_000));
    const { result, rerender } = renderHook(
      ({ fallbackCoinGeckoId }: { fallbackCoinGeckoId: string }) =>
        useTradingViewNativeKLine({
          source: buildMarketSource({ fallbackCoinGeckoId }),
        }),
      { initialProps: { fallbackCoinGeckoId: 'coin-a' } },
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    act(() => result.current.handleVisiblePointRangeChange({ startIndex: 0 }));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    const obsoleteRequest = mockFetchHistory.mock.calls[1]?.[0];

    rerender({ fallbackCoinGeckoId: 'coin-b' });
    expect(result.current.points).toEqual([]);
    expect(obsoleteRequest?.signal.aborted).toBe(true);
    await waitFor(() => expect(result.current.points[0]?.c).toBe(200));

    await act(async () => {
      olderHistoryRequest.resolve(buildResponse(90, 996_400));
      await olderHistoryRequest.promise;
    });
    expect(result.current.points.map((point) => point.c)).toEqual([200]);
  });

  it('routes Hyperliquid through the provider boundary', async () => {
    mockFetchHistory.mockResolvedValue(buildResponse(63_000));
    const source: ITradingViewNativeSource = {
      kind: 'hyperliquid',
      coin: 'BTC',
      environment: 'mainnet',
    };
    const { result } = renderHook(() => useTradingViewNativeKLine({ source }));

    await waitFor(() => expect(result.current.points[0]?.c).toBe(63_000));
    expect(mockCreateTradingViewNativeDataProvider).toHaveBeenCalledWith(
      source,
    );
    expect(mockSubscribeRealtime).toHaveBeenCalledWith(
      expect.objectContaining({
        interval: expect.objectContaining({ hyperliquidValue: '1h' }),
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('retries a transient history failure automatically', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce(buildResponse(100));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(1001);
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.points[0]?.c).toBe(100);
  });

  it('refreshes history after returning to the foreground', async () => {
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100))
      .mockResolvedValueOnce({
        points: [
          ...buildResponse(100, 100).points,
          ...buildResponse(110, 200).points,
        ],
        total: 2,
      });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await waitFor(() => expect(result.current.points).toHaveLength(1));
    updateVisibility(false);
    updateVisibility(true);

    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(result.current.points.map((point) => point.c)).toEqual([100, 110]),
    );
  });

  it.each(['foreground', 'manual retry'] as const)(
    'merges a Hyperliquid snapshot with realtime ticks on %s',
    async (trigger) => {
      const left = 1_728_000_000;
      const middle = left + 60;
      const right = left + 120;
      jest.spyOn(Date, 'now').mockReturnValue((right + 1) * 1000);
      mockReadTradingViewNativeActiveInterval.mockReturnValue('1');
      mockHistoryRequestCandleCount = 3;
      const refresh = createDeferred<IMarketTokenKLineResponse>();
      mockFetchHistory
        .mockResolvedValueOnce(
          buildMultiPointResponse([
            { close: 100, timestamp: left },
            { close: 110, timestamp: middle },
            { close: 120, timestamp: right },
          ]),
        )
        .mockReturnValueOnce(refresh.promise);
      const source = buildPerpsSource('REALTIME_REFRESH');
      const { result } = renderHook(() =>
        useTradingViewNativeKLine({ source }),
      );
      await waitFor(() => expect(result.current.dataState.status).toBe('live'));
      pushRealtimePoint(buildResponse(105, left).points[0]);
      pushRealtimePoint(buildResponse(115, middle).points[0]);
      pushRealtimePoint(buildResponse(125, right).points[0]);

      if (trigger === 'foreground') {
        updateVisibility(false);
        updateVisibility(true);
      } else {
        act(() => result.current.handleRetry());
      }
      await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2),
      );
      pushRealtimePoint(buildResponse(118, middle).points[0]);

      await act(async () => {
        refresh.resolve(
          buildMultiPointResponse([
            { close: 106, timestamp: left },
            { close: 116, timestamp: middle },
          ]),
        );
        await refresh.promise;
      });

      expect(result.current.points.map(({ t, c }) => [t, c])).toEqual([
        [left, 106],
        [middle, 118],
        [right, 125],
      ]);
    },
  );

  it('polls Asset history while the chart stays visible', async () => {
    jest.useFakeTimers();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 100))
      .mockResolvedValueOnce({
        points: [
          ...buildResponse(100, 100).points,
          ...buildResponse(110, 200).points,
        ],
        total: 2,
      });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'asset', assetId: 'doge' },
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.points[0]?.c).toBe(100);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.points.map((point) => point.c)).toEqual([100, 110]);
  });

  it('raises no toast for the full window or the warmup of a polling request', async () => {
    jest.useFakeTimers();
    mockInitialHistoryRequestCandleCount = 2;
    mockHistoryRequestCandleCount = 10;
    const latest = buildResponse(100, Math.floor(Date.now() / 1000) - 60);
    const empty = { points: [], total: 0 };
    mockFetchHistory
      // Opening the chart: the short window, then the indicator warmup.
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce(empty)
      // First tick: no candles in the short window, so the full one follows.
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(latest)
      // Second tick: the short window and the warmup again.
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce(empty);
    renderHook(() =>
      useTradingViewNativeKLine({ source: { kind: 'asset', assetId: 'doge' } }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });

    expect(
      mockFetchHistory.mock.calls.map(
        ([{ autoHandleError, interval, timeFrom, timeTo }]) => [
          Math.round((timeTo - timeFrom) / interval.seconds),
          autoHandleError,
        ],
      ),
    ).toEqual([
      [2, undefined],
      [10, undefined],
      [2, false],
      [10, false],
      [2, false],
      [10, false],
    ]);
  });

  it('does not replace a slow Asset history request with a polling request', async () => {
    jest.useFakeTimers();
    const initialRequest =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory
      .mockReturnValueOnce(initialRequest.promise)
      .mockResolvedValueOnce(buildResponse(110, 200));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: { kind: 'asset', assetId: 'doge' },
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    await act(async () => {
      initialRequest.resolve(buildResponse(100, 100));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.points[0]?.c).toBe(100);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.points.map((point) => point.c)).toEqual([100, 110]);
  });

  it('skips a polling request while time navigation loads another interval', async () => {
    jest.useFakeTimers();
    const navigation =
      createDeferred<ITradingViewNativeHistoryResponse | null>();
    mockFetchHistory
      .mockResolvedValueOnce(buildResponse(100, 1_000_000))
      .mockReturnValueOnce(navigation.promise)
      .mockRejectedValue(new Error('refresh failed'));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.points[0]?.c).toBe(100);

    act(() =>
      result.current.handleIntervalChange('1', {
        skipNextHistoryRequest: true,
      }),
    );
    act(() => {
      void result.current.handleViewportTargetChange({
        kind: 'timestamp',
        timestamp: 500_000,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    // A refresh that fails here would put the previous interval back.
    expect(mockFetchHistory).toHaveBeenCalledTimes(2);
    expect(result.current.intervalConfig.activeInterval).toBe('1');

    await act(async () => {
      navigation.resolve(buildResponse(80, 500_000));
      await navigation.promise;
    });
    expect(result.current.candleIntervalSeconds).toBe(60);
    expect(result.current.points.map((point) => point.t)).toEqual([500_000]);
  });

  it('keeps a quiet healthy subscription live without advancing price freshness', async () => {
    jest.useFakeTimers();
    mockFetchHistory.mockResolvedValue(buildResponse(100));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await waitFor(() => expect(result.current.points[0]?.c).toBe(100));
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    const historyUpdatedAt = result.current.dataState.lastUpdatedAt;

    await act(async () => {
      await jest.advanceTimersByTimeAsync(90_001);
    });

    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(result.current.dataState.status).toBe('live');
    expect(result.current.dataState.lastUpdatedAt).toBe(historyUpdatedAt);

    pushRealtimePoint({ o: 100, h: 106, l: 99, c: 105, v: 12, t: 100 });
    expect(result.current.dataState.status).toBe('live');
    expect(result.current.dataState.lastUpdatedAt).toBeGreaterThan(
      historyUpdatedAt ?? 0,
    );
  });

  it('reports a history failure and aborts realtime work on cleanup', async () => {
    jest.useFakeTimers();
    const error = new Error('history unavailable');
    mockFetchHistory.mockRejectedValue(error);
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({
        source: buildMarketSource({ realtime: 'websocket' }),
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(result.current.dataState.status).toBe('error');
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);
    const realtimeRequest = mockSubscribeRealtime.mock.calls[0]?.[0];
    unmount();

    expect(realtimeRequest?.signal.aborted).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  });

  it('retries history on demand after the automatic retries are exhausted', async () => {
    jest.useFakeTimers();
    mockFetchHistory.mockRejectedValue(new Error('history unavailable'));
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildMarketSource() }),
    );

    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(4001);
    });
    expect(result.current.dataState.status).toBe('error');
    expect(mockFetchHistory).toHaveBeenCalledTimes(3);

    mockFetchHistory.mockReset();
    mockFetchHistory.mockResolvedValue(buildResponse(100));
    act(() => result.current.handleRetry());

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.points[0]?.c).toBe(100);
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);
  });
});
