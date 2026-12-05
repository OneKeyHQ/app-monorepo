/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import { getTradingViewNativeSource } from './getTradingViewNativeSource';
import { clearTradingViewNativeDataProviderCache } from './providers/createTradingViewNativeDataProvider';
import { useTradingViewNativeKLine } from './useTradingViewNativeKLine';

import type { ITradingViewNativeSource } from '../types';

// The data providers are real here: only the requests they send and the
// visibility signal are replaced.
interface IMarketRefreshMockBag {
  fetchMarketTokenKline: jest.Mock<
    Promise<IMarketTokenKLineResponse>,
    [{ interval?: string; timeFrom?: number; timeTo?: number }]
  >;
  fetchTokenChart: jest.Mock<Promise<IMarketTokenChart>, [string, string]>;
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

describe('TradingViewNative K-line of a Market chart without a realtime feed', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    clearTradingViewNativeDataProviderCache();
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
