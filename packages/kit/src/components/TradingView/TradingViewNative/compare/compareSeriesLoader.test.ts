import { getTradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

import {
  TradingViewNativeCompareSeriesLoader,
  getTradingViewNativeCompareMissingRanges,
  getTradingViewNativeCompareTimeBlocks,
} from './compareSeriesLoader';

import type { ITradingViewNativeDataProvider } from '../data/providers/types';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

const mockProvider: { current: ITradingViewNativeDataProvider | null } = {
  current: null,
};

jest.mock('../data/providers/createTradingViewNativeDataProvider', () => ({
  createTradingViewNativeDataProvider: () => mockProvider.current,
}));
jest.mock('../data/tradingViewNativeDataLogger', () => ({
  logTradingViewNativeDataError: jest.fn(),
}));

const HOUR = 3600;
const HOUR_INTERVAL: ITradingViewNativeKLineInterval = {
  hyperliquidValue: '1h',
  label: '1H',
  marketWsValue: '1H',
  seconds: HOUR,
  value: '60',
};

function candle(t: number, c: number) {
  return { c, h: c, l: c, o: c, t, v: 1 };
}

function flushPromises() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('TradingViewNative compare series loader', () => {
  it('splits the main series where it jumps in time', () => {
    expect(
      getTradingViewNativeCompareTimeBlocks({
        candleIntervalSeconds: HOUR,
        points: [{ t: 0 }, { t: HOUR }, { t: 500 * HOUR }, { t: 501 * HOUR }],
      }),
    ).toEqual([
      { from: 0, to: 2 * HOUR },
      { from: 500 * HOUR, to: 502 * HOUR },
    ]);
    expect(
      getTradingViewNativeCompareTimeBlocks({
        candleIntervalSeconds: HOUR,
        points: [],
      }),
    ).toEqual([]);
  });

  it('finds what a range still misses, newest first', () => {
    expect(
      getTradingViewNativeCompareMissingRanges(
        [
          { from: 10, to: 20 },
          { from: 30, to: 40 },
        ],
        { from: 0, to: 50 },
      ),
    ).toEqual([
      { from: 40, to: 50 },
      { from: 20, to: 30 },
      { from: 0, to: 10 },
    ]);
    expect(
      getTradingViewNativeCompareMissingRanges([{ from: 0, to: 50 }], {
        from: 10,
        to: 40,
      }),
    ).toEqual([]);
  });

  it('loads the latest candles, then the older ones the main series has', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const latestFrom = nowSeconds - 10 * HOUR;
    const fetchHistory = jest.fn(
      async ({ timeFrom, timeTo }: { timeFrom: number; timeTo: number }) => {
        const points = [];
        for (
          let t = Math.ceil(timeFrom / HOUR) * HOUR;
          t <= timeTo;
          t += HOUR
        ) {
          points.push(candle(t, t / HOUR));
        }
        return { points, total: points.length };
      },
    );
    mockProvider.current = {
      fetchHistory,
      getHistoryRequestCandleCount: () => 100,
      getInitialHistoryRequestCandleCount: () => 10,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime: jest.fn(),
      supportsRealtime: false,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:ETH',
    );
    const listener = jest.fn();
    loader.subscribe(listener);
    loader.sync({
      blocks: [{ from: latestFrom - 30 * HOUR, to: nowSeconds }],
      interval: HOUR_INTERVAL,
    });
    for (let index = 0; index < 5; index += 1) {
      await flushPromises();
    }
    expect(fetchHistory).toHaveBeenCalledTimes(2);
    expect(fetchHistory.mock.calls[0][0]).toMatchObject({
      followsLatest: true,
      timeTo: nowSeconds,
    });
    const snapshot = loader.getSnapshot('60');
    expect(snapshot.status).toBe('ready');
    expect(snapshot.points[0].t).toBeLessThanOrEqual(latestFrom - 30 * HOUR);
    expect(listener).toHaveBeenCalled();
    loader.dispose();
  });

  it('keeps live candles over the history that loads with them', async () => {
    let onPoint: ((point: unknown) => void) | undefined;
    let resolveHistory: (value: unknown) => void = () => undefined;
    const nowSeconds = Math.floor(Date.now() / 1000);
    const latest = Math.floor(nowSeconds / HOUR) * HOUR;
    mockProvider.current = {
      fetchHistory: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveHistory = resolve;
          }),
      ) as unknown as ITradingViewNativeDataProvider['fetchHistory'],
      getHistoryRequestCandleCount: () => 100,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime: jest.fn(async (request) => {
        onPoint = request.onPoint as (point: unknown) => void;
        return {
          ensure: async () => undefined,
          unsubscribe: async () => undefined,
        };
      }),
      supportsRealtime: true,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:ETH',
    );
    loader.sync({ blocks: [], interval: HOUR_INTERVAL });
    loader.setRealtimeInterval(HOUR_INTERVAL);
    await flushPromises();
    onPoint?.(candle(latest, 42));
    resolveHistory({
      points: [candle(latest - HOUR, 40), candle(latest, 41)],
      total: 2,
    });
    await flushPromises();
    await flushPromises();
    expect(loader.getSnapshot('60').points.map(({ c }) => c)).toEqual([40, 42]);
    onPoint?.(candle(latest, 43));
    expect(loader.getSnapshot('60').points.at(-1)?.c).toBe(43);
    loader.dispose();
  });

  it('lets history read again replace live candles from before the read', async () => {
    let onPoint: ((point: unknown) => void) | undefined;
    const nowSeconds = Math.floor(Date.now() / 1000);
    const latest = Math.floor(nowSeconds / HOUR) * HOUR;
    const fetchHistory = jest
      .fn()
      .mockResolvedValueOnce({
        points: [candle(latest - HOUR, 100), candle(latest, 100)],
        total: 2,
      })
      // The candle closed while the page was hidden.
      .mockResolvedValueOnce({
        points: [candle(latest - HOUR, 100), candle(latest, 110)],
        total: 2,
      });
    mockProvider.current = {
      fetchHistory,
      getHistoryRequestCandleCount: () => 100,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime: jest.fn(async (request) => {
        onPoint = request.onPoint as (point: unknown) => void;
        return {
          ensure: async () => undefined,
          unsubscribe: async () => undefined,
        };
      }),
      supportsRealtime: true,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:ETH',
    );
    loader.sync({ blocks: [], interval: HOUR_INTERVAL });
    loader.setRealtimeInterval(HOUR_INTERVAL);
    await flushPromises();
    onPoint?.(candle(latest, 101));
    expect(loader.getSnapshot('60').points.at(-1)?.c).toBe(101);
    loader.setRealtimeInterval(null);
    loader.refreshLatest();
    await flushPromises();
    await flushPromises();
    expect(fetchHistory).toHaveBeenCalledTimes(2);
    expect(loader.getSnapshot('60').points.at(-1)?.c).toBe(110);
    loader.dispose();
  });

  it('starts a live subscription again on a heal after it failed', async () => {
    const subscribeRealtime = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({
        ensure: async () => undefined,
        unsubscribe: async () => undefined,
      });
    mockProvider.current = {
      fetchHistory: jest.fn(async () => ({ points: [], total: 0 })),
      getHistoryRequestCandleCount: () => 100,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime,
      supportsRealtime: true,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:ETH',
    );
    loader.setRealtimeInterval(HOUR_INTERVAL);
    await flushPromises();
    loader.setRealtimeInterval(HOUR_INTERVAL);
    expect(subscribeRealtime).toHaveBeenCalledTimes(1);
    loader.heal(HOUR_INTERVAL);
    await flushPromises();
    expect(subscribeRealtime).toHaveBeenCalledTimes(2);
    // Live and not quiet: nothing to heal.
    loader.heal(HOUR_INTERVAL);
    expect(subscribeRealtime).toHaveBeenCalledTimes(2);
    loader.dispose();
  });

  it('loads history that failed again on a heal', async () => {
    jest.useFakeTimers();
    try {
      const latest = Math.floor(Date.now() / 1000 / HOUR) * HOUR;
      const fetchHistory = jest.fn().mockRejectedValue(new Error('offline'));
      mockProvider.current = {
        fetchHistory,
        getHistoryRequestCandleCount: () => 100,
        hasMoreHistory: () => false,
        isReady: true,
        key: 'test',
        subscribeRealtime: jest.fn(),
        supportsRealtime: false,
      };
      const loader = new TradingViewNativeCompareSeriesLoader(
        { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
        'hyperliquid:mainnet:ETH',
      );
      loader.sync({ blocks: [], interval: HOUR_INTERVAL });
      await jest.advanceTimersByTimeAsync(5000);
      expect(fetchHistory).toHaveBeenCalledTimes(3);
      expect(loader.getSnapshot('60').status).toBe('error');
      fetchHistory.mockResolvedValue({
        points: [candle(latest, 50)],
        total: 1,
      });
      loader.heal(HOUR_INTERVAL);
      await jest.advanceTimersByTimeAsync(0);
      expect(fetchHistory).toHaveBeenCalledTimes(4);
      expect(loader.getSnapshot('60')).toMatchObject({
        points: [candle(latest, 50)],
        status: 'ready',
      });
      loader.dispose();
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends no request once disposed during a retry wait', async () => {
    jest.useFakeTimers();
    try {
      const fetchHistory = jest.fn().mockRejectedValue(new Error('offline'));
      mockProvider.current = {
        fetchHistory,
        getHistoryRequestCandleCount: () => 100,
        hasMoreHistory: () => false,
        isReady: true,
        key: 'test',
        subscribeRealtime: jest.fn(),
        supportsRealtime: false,
      };
      const loader = new TradingViewNativeCompareSeriesLoader(
        { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
        'hyperliquid:mainnet:ETH',
      );
      loader.sync({ blocks: [], interval: HOUR_INTERVAL });
      await jest.advanceTimersByTimeAsync(0);
      expect(fetchHistory).toHaveBeenCalledTimes(1);
      loader.dispose();
      await jest.advanceTimersByTimeAsync(5000);
      expect(fetchHistory).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('follows the closes of Hyperliquid days for weeks and months', async () => {
    const DAY = 24 * HOUR;
    const WEEK = 7 * DAY;
    const weekInterval = getTradingViewNativeKLineInterval(
      '1W',
    ) as ITradingViewNativeKLineInterval;
    const monthInterval = getTradingViewNativeKLineInterval(
      '1M',
    ) as ITradingViewNativeKLineInterval;
    const nowSeconds = Math.floor(Date.now() / 1000);
    const week = nowSeconds - (nowSeconds % WEEK);
    let onPoint: ((point: unknown) => void) | undefined;
    const subscribeRealtime = jest.fn(async (request) => {
      onPoint = request.onPoint as (point: unknown) => void;
      return {
        ensure: async () => undefined,
        unsubscribe: async () => undefined,
      };
    });
    mockProvider.current = {
      fetchHistory: jest.fn(async () => ({
        points: [candle(week - WEEK, 100), candle(week, 101)],
        total: 2,
      })),
      getHistoryRequestCandleCount: () => 100,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime,
      supportsRealtime: true,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:ETH',
    );
    loader.sync({ blocks: [], interval: weekInterval });
    loader.setRealtimeInterval(weekInterval);
    await flushPromises();
    await flushPromises();
    // Its live weeks need the week's earlier days read first; days do not.
    expect(subscribeRealtime.mock.calls[0][0].interval.value).toBe('1D');
    onPoint?.(candle(week + 2 * DAY, 105));
    expect(loader.getSnapshot('1W').points.at(-1)).toMatchObject({
      c: 105,
      t: week,
    });
    // A late update of the day before is not the week's close.
    onPoint?.(candle(week + DAY, 104));
    expect(loader.getSnapshot('1W').points.at(-1)?.c).toBe(105);
    // A day of the next week starts its candle.
    onPoint?.(candle(week + WEEK, 106));
    expect(loader.getSnapshot('1W').points.at(-1)).toMatchObject({
      c: 106,
      t: week + WEEK,
    });

    loader.setRealtimeInterval(monthInterval);
    expect(subscribeRealtime.mock.calls[1][0].interval.value).toBe('1D');
    loader.setRealtimeInterval(HOUR_INTERVAL);
    expect(subscribeRealtime.mock.calls[2][0].interval.value).toBe('60');
    loader.dispose();
  });

  it('puts the first days of a symbol with no history in their week', async () => {
    const DAY = 24 * HOUR;
    const weekInterval = getTradingViewNativeKLineInterval(
      '1W',
    ) as ITradingViewNativeKLineInterval;
    const monday = Date.UTC(2027, 0, 11) / 1000;
    let onPoint: ((point: unknown) => void) | undefined;
    mockProvider.current = {
      // A new pair before its first trade.
      fetchHistory: jest.fn(async () => ({ points: [], total: 0 })),
      getHistoryRequestCandleCount: () => 100,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime: jest.fn(async (request) => {
        onPoint = request.onPoint as (point: unknown) => void;
        return {
          ensure: async () => undefined,
          unsubscribe: async () => undefined,
        };
      }),
      supportsRealtime: true,
    };
    const loader = new TradingViewNativeCompareSeriesLoader(
      { coin: '@300', environment: 'mainnet', kind: 'hyperliquid' },
      'hyperliquid:mainnet:@300',
    );
    loader.sync({ blocks: [], interval: weekInterval });
    loader.setRealtimeInterval(weekInterval);
    await flushPromises();
    await flushPromises();
    expect(loader.getSnapshot('1W').status).toBe('ready');
    onPoint?.(candle(monday + 2 * DAY, 7));
    onPoint?.(candle(monday + 3 * DAY, 8));
    expect(loader.getSnapshot('1W').points).toEqual([
      { c: 8, h: 8, l: 7, o: 7, t: monday, v: 0 },
    ]);
    loader.dispose();
  });
});
