/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import { getTradingViewNativeSource } from './getTradingViewNativeSource';
import { clearTradingViewNativeDataProviderCache } from './providers/createTradingViewNativeDataProvider';
import {
  clearTradingViewNativeHistoryBoundaryPrefetchCache,
  clearTradingViewNativeRecentCharts,
  useTradingViewNativeKLine,
} from './useTradingViewNativeKLine';

import type { ITradingViewNativeSource } from '../types';

// The data providers are real here: only the requests they send and the
// visibility signal are replaced.
interface IMarketRefreshMockBag {
  fetchMarketTokenKline: jest.Mock<
    Promise<IMarketTokenKLineResponse>,
    [
      {
        autoToast?: boolean;
        interval?: string;
        timeFrom?: number;
        timeTo?: number;
      },
    ]
  >;
  fetchTokenChart: jest.Mock<
    Promise<IMarketTokenChart>,
    [string, string, { autoHandleError?: boolean }?]
  >;
  subscribeOHLCV: jest.Mock;
}

const globalMockBag = globalThis as typeof globalThis & {
  __tradingViewNativeMarketRefreshMocks?: IMarketRefreshMockBag;
};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const mocks: IMarketRefreshMockBag = {
    fetchMarketTokenKline: jest.fn(),
    fetchTokenChart: jest.fn(),
    subscribeOHLCV: jest.fn().mockResolvedValue(undefined),
  };
  (
    globalThis as typeof globalThis & {
      __tradingViewNativeMarketRefreshMocks?: IMarketRefreshMockBag;
    }
  ).__tradingViewNativeMarketRefreshMocks = mocks;
  return {
    __esModule: true,
    default: {
      serviceMarket: { fetchTokenChart: mocks.fetchTokenChart },
      serviceMarketV2: { fetchMarketTokenKline: mocks.fetchMarketTokenKline },
      serviceMarketWS: {
        clearDataCount: jest.fn().mockResolvedValue(undefined),
        connect: jest.fn().mockResolvedValue(undefined),
        ensureSubscription: jest.fn().mockResolvedValue(undefined),
        subscribeOHLCV: mocks.subscribeOHLCV,
        unsubscribeOHLCV: jest.fn().mockResolvedValue(undefined),
      },
      serviceToken: { fetchTokenInfoOnly: jest.fn() },
    },
  };
});

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { MarketWSDataUpdate: 'MarketWSDataUpdate' },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));

jest.mock(
  './providers/hyperliquid/tradingViewNativeHyperliquidGateway',
  () => ({
    tradingViewNativeHyperliquidGateway: {},
  }),
);

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => undefined,
      setObject: () => undefined,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: { log: { error: jest.fn() } },
  },
}));

let mockCurrentVisibility = true;
const mockVisibilityListeners = new Set<(isVisible: boolean) => void>();

jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () => ({
  getCurrentVisibilityState: () => mockCurrentVisibility,
  onVisibilityStateChange: (listener: (isVisible: boolean) => void) => {
    mockVisibilityListeners.add(listener);
    return () => {
      mockVisibilityListeners.delete(listener);
    };
  },
}));

const REFRESH_INTERVAL = 30_000;
const HOUR = 3600;
// Half past an hour, so a refresh stays inside the current 1h candle.
const NOW = Date.UTC(2026, 11, 4, 8, 30, 0);
const CURRENT_CANDLE = Math.floor(NOW / 1000 / HOUR) * HOUR;
const PREVIOUS_CANDLE = CURRENT_CANDLE - HOUR;

// The sources the wallet's Market detail page builds in TokenPriceChart.
function buildWalletMarketSource(
  token: 'doge' | 'monero',
  marketDataSource?: 'websocket',
): ITradingViewNativeSource {
  return getTradingViewNativeSource({
    fallbackCoinGeckoId: token,
    hyperliquidCoin: '',
    hyperliquidWhitelistBranch: 'market',
    isNative: true,
    marketDataSource,
    networkId: token === 'doge' ? 'doge--0' : 'xmr--0',
    symbol: token === 'doge' ? 'doge' : 'xmr',
    tokenAddress: '',
  });
}

function buildCandles(
  candles: [timestamp: number, close: number][],
): IMarketTokenKLineResponse {
  return {
    points: candles.map(([t, c]) => ({
      o: c,
      h: c + 1,
      l: c - 1,
      c,
      v: 10,
      t,
    })),
    total: candles.length,
  };
}

function getMocks() {
  const mocks = globalMockBag.__tradingViewNativeMarketRefreshMocks;
  if (!mocks) {
    throw new OneKeyLocalError('Market refresh mocks are not installed');
  }
  return mocks;
}

function updateVisibility(isVisible: boolean) {
  mockCurrentVisibility = isVisible;
  act(() => mockVisibilityListeners.forEach((listener) => listener(isVisible)));
}

async function settle() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

function getCloses(result: {
  current: ReturnType<typeof useTradingViewNativeKLine>;
}) {
  return result.current.points.map(({ t, c }) => [t, c]);
}

// A token neither source has candles for, after the first load gave up.
async function renderChartWithoutData() {
  const { fetchMarketTokenKline } = getMocks();
  fetchMarketTokenKline.mockImplementation(
    () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ points: [], total: 0 }), 1000);
      }),
  );
  const statuses: string[] = [];
  const { result } = renderHook(() => {
    const chart = useTradingViewNativeKLine({
      source: buildWalletMarketSource('doge'),
    });
    statuses.push(chart.dataState.status);
    return chart;
  });
  expect(result.current.dataState.status).toBe('loading');
  await advance(10_000);
  expect(result.current.dataState.status).toBe('empty');
  fetchMarketTokenKline.mockClear();
  statuses.length = 0;
  return { fetchMarketTokenKline, result, statuses };
}

describe('TradingViewNative K-line of a Market chart without a realtime feed', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    clearTradingViewNativeDataProviderCache();
    clearTradingViewNativeHistoryBoundaryPrefetchCache();
    clearTradingViewNativeRecentCharts();
    mockCurrentVisibility = true;
    mockVisibilityListeners.clear();
    const mocks = getMocks();
    // A reset also drops responses a failed test left queued.
    mocks.fetchMarketTokenKline
      .mockReset()
      .mockResolvedValue({ points: [], total: 0 });
    mocks.fetchTokenChart.mockReset().mockResolvedValue([]);
    mocks.subscribeOHLCV.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('updates the last candle while the chart stays open', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline
      .mockResolvedValueOnce(
        buildCandles([
          [PREVIOUS_CANDLE, 100],
          [CURRENT_CANDLE, 101],
        ]),
      )
      .mockResolvedValueOnce(
        buildCandles([
          [PREVIOUS_CANDLE, 100],
          [CURRENT_CANDLE, 105],
        ]),
      )
      .mockResolvedValueOnce(
        buildCandles([
          [PREVIOUS_CANDLE, 100],
          [CURRENT_CANDLE, 107],
        ]),
      );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    await settle();
    expect(getCloses(result)).toEqual([
      [PREVIOUS_CANDLE, 100],
      [CURRENT_CANDLE, 101],
    ]);

    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    expect(getCloses(result)).toEqual([
      [PREVIOUS_CANDLE, 100],
      [CURRENT_CANDLE, 105],
    ]);

    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);
    expect(getCloses(result)).toEqual([
      [PREVIOUS_CANDLE, 100],
      [CURRENT_CANDLE, 107],
    ]);
    // Each refresh asks for candles up to the time it runs.
    expect(
      fetchMarketTokenKline.mock.calls.map(([request]) => request.timeTo),
    ).toEqual([
      NOW / 1000,
      NOW / 1000 + REFRESH_INTERVAL / 1000,
      NOW / 1000 + (2 * REFRESH_INTERVAL) / 1000,
    ]);
  });

  it('extends a CoinGecko price line while the chart stays open', async () => {
    const { fetchMarketTokenKline, fetchTokenChart } = getMocks();
    // The Market K-line has no candles for this token, so its history comes
    // from the CoinGecko chart.
    fetchTokenChart
      .mockResolvedValueOnce([[(CURRENT_CANDLE - 600) * 1000, 300]])
      .mockResolvedValueOnce([
        [(CURRENT_CANDLE - 600) * 1000, 300],
        [(CURRENT_CANDLE + 1500) * 1000, 310],
      ]);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('monero') }),
    );
    await settle();
    expect(getCloses(result)).toEqual([[PREVIOUS_CANDLE, 300]]);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);

    await advance(REFRESH_INTERVAL);
    expect(fetchTokenChart).toHaveBeenCalledTimes(2);
    expect(getCloses(result)).toEqual([
      [PREVIOUS_CANDLE, 300],
      [CURRENT_CANDLE, 310],
    ]);
    // The history source is settled, so a refresh costs one request.
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);
  });

  it('stops refreshing while the app is hidden and once the chart closes', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline.mockResolvedValue(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    const { unmount } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    await settle();
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);

    updateVisibility(false);
    await advance(3 * REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);

    // Coming back loads the candles missed meanwhile, then the timer resumes.
    updateVisibility(true);
    await settle();
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);

    unmount();
    await advance(3 * REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);
  });

  it('holds the timer under another page and catches up once on the way back', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline.mockResolvedValue(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    const { rerender } = renderHook(
      ({ isCovered }) =>
        useTradingViewNativeKLine({
          isCovered,
          source: buildWalletMarketSource('doge'),
        }),
      { initialProps: { isCovered: false } },
    );
    await settle();
    rerender({ isCovered: true });
    await advance(REFRESH_INTERVAL);
    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);

    rerender({ isCovered: false });
    await settle();
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    expect(fetchMarketTokenKline.mock.lastCall?.[0].autoToast).toBe(false);

    // A page that comes and goes between two ticks costs nothing.
    rerender({ isCovered: true });
    rerender({ isCovered: false });
    await settle();
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);
  });

  it.each([
    { name: 'before', shownFirst: false },
    { name: 'after', shownFirst: true },
  ])(
    'reloads once when the chart is uncovered $name the return to the app',
    async ({ shownFirst }) => {
      const { fetchMarketTokenKline } = getMocks();
      fetchMarketTokenKline.mockResolvedValue(
        buildCandles([[CURRENT_CANDLE, 101]]),
      );
      const { rerender } = renderHook(
        ({ isCovered }) =>
          useTradingViewNativeKLine({
            isCovered,
            source: buildWalletMarketSource('doge'),
          }),
        { initialProps: { isCovered: true } },
      );
      // A refresh is held under the lock screen. Then Face ID hides the app.
      await advance(REFRESH_INTERVAL);
      updateVisibility(false);
      if (!shownFirst) {
        rerender({ isCovered: false });
        await settle();
        expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);
      }
      updateVisibility(true);
      await settle();
      rerender({ isCovered: false });
      await settle();
      expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
      expect(
        fetchMarketTokenKline.mock.lastCall?.[0].autoToast,
      ).toBeUndefined();
    },
  );

  it('tries a failed timer refresh once and again on the next tick', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline.mockResolvedValueOnce(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    await settle();

    fetchMarketTokenKline
      .mockRejectedValueOnce(new OneKeyLocalError('Request failed'))
      .mockResolvedValueOnce(buildCandles([[CURRENT_CANDLE, 105]]));
    await advance(2 * REFRESH_INTERVAL - 1);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    expect(getCloses(result)).toEqual([[CURRENT_CANDLE, 101]]);

    await advance(1);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);
    expect(getCloses(result)).toEqual([[CURRENT_CANDLE, 105]]);
    // Only the timer's requests fail without a toast.
    expect(
      fetchMarketTokenKline.mock.calls.map(([request]) => request.autoToast),
    ).toEqual([undefined, false, false]);
  });

  it('keeps the no-data view while the timer refreshes the chart', async () => {
    const { fetchMarketTokenKline, result, statuses } =
      await renderChartWithoutData();

    await advance(REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);
    expect(statuses).not.toContain('loading');
    expect(result.current.dataState.status).toBe('empty');

    // The user's own Retry does show that it loads.
    act(() => result.current.handleRetry());
    expect(result.current.dataState.status).toBe('loading');
  });

  it('retries the refresh of a chart the user comes back to and keeps its view meanwhile', async () => {
    const { fetchMarketTokenKline, result, statuses } =
      await renderChartWithoutData();

    updateVisibility(false);
    updateVisibility(true);
    // Two empty answers, 1 s and 3 s before the next try.
    await advance(5999);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(2);
    expect(statuses).not.toContain('loading');
    expect(result.current.dataState.status).toBe('empty');

    fetchMarketTokenKline.mockResolvedValue(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    await advance(1);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(3);
    expect(getCloses(result)).toEqual([[CURRENT_CANDLE, 101]]);
  });

  it('raises no error toast when CoinGecko fails on a timer refresh', async () => {
    const { fetchTokenChart } = getMocks();
    fetchTokenChart.mockResolvedValueOnce([
      [(CURRENT_CANDLE - 600) * 1000, 300],
    ]);
    renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('monero') }),
    );
    await settle();

    // As in the app: a failed request raises a toast unless it turned that off.
    const showToast = jest.fn();
    fetchTokenChart.mockImplementation(async (_coinGeckoId, _days, options) => {
      if (options?.autoHandleError !== false) {
        showToast();
      }
      return [];
    });
    await advance(REFRESH_INTERVAL);
    expect(fetchTokenChart).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();

    // Coming back still reports it, as opening the chart does.
    updateVisibility(false);
    updateVisibility(true);
    await settle();
    expect(fetchTokenChart).toHaveBeenCalledTimes(3);
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it('recovers sparse history after a timer refresh without an error toast', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline.mockRejectedValue(
      new OneKeyLocalError('Request failed'),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    act(() => result.current.handleIntervalChange('5'));
    await advance(REFRESH_INTERVAL - 1);
    expect(result.current.dataState.status).toBe('error');

    // The first refresh with candles looks for the start of the history, then
    // loads the windows up to it.
    const firstDay = CURRENT_CANDLE - 48 * HOUR;
    let answerWeekly: () => void = () => undefined;
    const weeklyAnswer = new Promise<void>((resolve) => {
      answerWeekly = resolve;
    });
    fetchMarketTokenKline
      .mockReset()
      .mockImplementation(async ({ interval }) => {
        if (interval === '1W') {
          await weeklyAnswer;
        }
        return buildCandles([
          [interval === '5m' ? CURRENT_CANDLE : firstDay, 101],
        ]);
      });
    await advance(1);
    // The calendar looks for the same start and does report a failure.
    act(() => result.current.handleHistoryBoundaryPrefetch());
    answerWeekly();
    await settle();
    expect(
      fetchMarketTokenKline.mock.calls.map(([{ autoToast, interval }]) => [
        interval,
        autoToast,
      ]),
    ).toEqual([
      ['5m', false],
      ['1W', false],
      ['1W', undefined],
      ['1D', false],
      ['1D', undefined],
      ['5m', false],
    ]);
  });

  it('goes on scanning for older candles where it stopped before a timer refresh', async () => {
    const { fetchMarketTokenKline } = getMocks();
    // Trades 60 days ago and now: opening the 1m chart scans some 35 days.
    const firstTrade = CURRENT_CANDLE - 60 * 24 * HOUR;
    fetchMarketTokenKline.mockImplementation(
      async ({ timeFrom = 0, timeTo = 0 }) =>
        buildCandles(
          (
            [
              [firstTrade, 100],
              [CURRENT_CANDLE, 101],
            ] as [number, number][]
          ).filter(([t]) => t >= timeFrom && t <= timeTo),
        ),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    act(() => result.current.handleIntervalChange('1'));
    await settle();
    await advance(REFRESH_INTERVAL);
    await settle();
    expect(getCloses(result)).toEqual([[CURRENT_CANDLE, 101]]);

    act(() =>
      result.current.handleVisiblePointRangeChange({
        startIndex: 0,
        endIndex: 1,
      }),
    );
    await settle();
    expect(getCloses(result)).toEqual([
      [firstTrade, 100],
      [CURRENT_CANDLE, 101],
    ]);
  });

  it('refreshes only the selected interval after an interval change', async () => {
    const { fetchMarketTokenKline } = getMocks();
    fetchMarketTokenKline.mockResolvedValue(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: buildWalletMarketSource('doge') }),
    );
    await settle();
    await advance(REFRESH_INTERVAL / 2);

    act(() => result.current.handleIntervalChange('15'));
    await settle();
    expect(
      fetchMarketTokenKline.mock.calls.map(([request]) => request.interval),
    ).toEqual(['1H', '15m']);

    await advance(REFRESH_INTERVAL);
    await advance(REFRESH_INTERVAL);
    expect(
      fetchMarketTokenKline.mock.calls.map(([request]) => request.interval),
    ).toEqual(['1H', '15m', '15m', '15m']);
  });

  it('leaves a Market chart with the websocket feed to its feed', async () => {
    const { fetchMarketTokenKline, subscribeOHLCV } = getMocks();
    fetchMarketTokenKline.mockResolvedValue(
      buildCandles([[CURRENT_CANDLE, 101]]),
    );
    renderHook(() =>
      useTradingViewNativeKLine({
        source: buildWalletMarketSource('doge', 'websocket'),
      }),
    );
    await settle();
    expect(subscribeOHLCV).toHaveBeenCalledTimes(1);

    await advance(3 * REFRESH_INTERVAL);
    expect(fetchMarketTokenKline).toHaveBeenCalledTimes(1);
  });
});
