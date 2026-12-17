/**
 * @jest-environment jsdom
 */

import { HttpRequestError } from '@nktkas/hyperliquid';
import { act, renderHook } from '@testing-library/react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ICandle } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { getTradingViewNativeSource } from './getTradingViewNativeSource';
import { useTradingViewNativeKLine } from './useTradingViewNativeKLine';

import type { ITradingViewNativeSource } from '../types';

// The chart's real data path, from the K-line hook through the Hyperliquid
// provider to the gateway; only the SDK's network calls are replaced.
interface IHyperliquidSdkMocks {
  candleSnapshot: jest.Mock<
    Promise<ICandle[]>,
    [
      { coin: string; endTime: number; interval: string; startTime: number },
      AbortSignal?,
    ]
  >;
}

const globalMockBag = globalThis as typeof globalThis & {
  __tradingViewNativeRateLimitSdkMocks?: IHyperliquidSdkMocks;
};

jest.mock('@nktkas/hyperliquid', () => {
  const bag: IHyperliquidSdkMocks = { candleSnapshot: jest.fn() };
  (
    globalThis as typeof globalThis & {
      __tradingViewNativeRateLimitSdkMocks?: IHyperliquidSdkMocks;
    }
  ).__tradingViewNativeRateLimitSdkMocks = bag;
  return {
    HttpRequestError: class extends Error {
      response?: Response;

      constructor({ response }: { response?: Response }) {
        super('HTTP request failed');
        this.response = response;
      }
    },
    HttpTransport: jest.fn(),
    InfoClient: jest.fn(() => ({ candleSnapshot: bag.candleSnapshot })),
    SubscriptionClient: jest.fn(() => ({
      candle: jest.fn(async () => ({
        unsubscribe: jest.fn(async () => undefined),
      })),
    })),
    WebSocketTransport: jest.fn(() => ({
      close: jest.fn(),
      ready: jest.fn(async () => undefined),
    })),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketKLineData',
  () => ({ fetchMarketKLineData: jest.fn() }),
);

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketStockKLineData',
  () => ({ fetchMarketStockKLineData: jest.fn() }),
);

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { MarketWSDataUpdate: 'MarketWSDataUpdate' },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => undefined,
      setObject: () => undefined,
    },
  },
}));

jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: {
      log: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
    },
  },
}));

// The Market detail page's source for BTC: the whitelist sends it to the
// Hyperliquid feed, the one Perps charts use.
const MARKET_BTC_SOURCE = getTradingViewNativeSource({
  hyperliquidCoin: '',
  hyperliquidWhitelistBranch: 'market',
  isNative: true,
  marketDataSource: 'polling',
  networkId: getNetworkIdsMap().btc,
  symbol: 'BTC',
  tokenAddress: '',
});
const PERPS_ETH_SOURCE: ITradingViewNativeSource = {
  kind: 'hyperliquid',
  coin: 'ETH',
  environment: 'mainnet',
};

const NOW = 1_780_000_000_000;
const SDK_INTERVALS: Record<string, { sdk: string; seconds: number }> = {
  '1': { sdk: '1m', seconds: 60 },
  '15': { sdk: '15m', seconds: 900 },
  '60': { sdk: '1h', seconds: 3600 },
  '240': { sdk: '4h', seconds: 14_400 },
};

function getSdkMocks() {
  const mocks = globalMockBag.__tradingViewNativeRateLimitSdkMocks;
  if (!mocks) {
    throw new OneKeyLocalError('The Hyperliquid SDK mock is not installed');
  }
  return mocks;
}

// jsdom has no `Response`; the gateway only reads the status.
function httpError(status: number) {
  return new HttpRequestError({ response: { status } as Response });
}

// The two newest candles of the asked range, so each interval's chart differs.
function buildCandles({
  endTime,
  interval,
}: {
  endTime: number;
  interval: string;
}): ICandle[] {
  const seconds =
    Object.values(SDK_INTERVALS).find(({ sdk }) => sdk === interval)?.seconds ??
    3600;
  const latest = Math.floor(endTime / 1000 / seconds) * seconds;
  return [latest - seconds, latest].map((time) => ({
    t: time * 1000,
    T: (time + seconds) * 1000 - 1,
    s: 'BTC',
    i: interval,
    o: '63000',
    h: '64000',
    l: '62000',
    c: '63500',
    v: '15',
    n: 10,
  })) as ICandle[];
}

async function advance(milliseconds: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(milliseconds);
  });
}

function countRequests(interval: string) {
  return getSdkMocks().candleSnapshot.mock.calls.filter(
    ([request]) => request.interval === SDK_INTERVALS[interval].sdk,
  ).length;
}

function countCoinRequests(coin: string) {
  return getSdkMocks().candleSnapshot.mock.calls.filter(
    ([request]) => request.coin === coin,
  ).length;
}

describe('TradingViewNative K-line under a Hyperliquid rate limit', () => {
  // What Hyperliquid answers; a test changes it while the chart runs.
  let response: 'candles' | 'rateLimit' | 'serverError';

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    response = 'candles';
    const { candleSnapshot } = getSdkMocks();
    candleSnapshot.mockReset();
    candleSnapshot.mockImplementation(async (request) => {
      if (response === 'rateLimit') {
        throw httpError(429);
      }
      if (response === 'serverError') {
        throw httpError(500);
      }
      return buildCandles(request);
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function renderLoadedChart(source: ITradingViewNativeSource) {
    const chart = renderHook((props) => useTradingViewNativeKLine(props), {
      initialProps: { source },
    });
    await advance(100);
    expect(chart.result.current.dataState.status).toBe('live');
    expect(chart.result.current.displayedInterval.value).toBe('60');
    return chart;
  }

  it.each([
    ['the Market detail chart', MARKET_BTC_SOURCE],
    ['a Perps chart', PERPS_ETH_SOURCE],
  ])(
    'finishes an interval switch of %s once a limit that outlasted ten retries lifts',
    async (_name, source) => {
      const { result } = await renderLoadedChart(source);

      response = 'rateLimit';
      act(() => result.current.handleIntervalChange('15'));
      // Three and a half minutes of limit, far past the chart's ten quick
      // retries: the switch still stands, over the previous interval's candles.
      await advance(210_000);
      expect(result.current.intervalConfig.activeInterval).toBe('15');
      expect(result.current.displayedInterval.value).toBe('60');
      expect(result.current.dataState.status).not.toBe('error');

      response = 'candles';
      await advance(30_000);
      expect(result.current.intervalConfig.activeInterval).toBe('15');
      expect(result.current.displayedInterval.value).toBe('15');
      expect(result.current.dataState.status).toBe('live');
      // The candles reach the present, a candle past the one that was current
      // at the switch.
      expect(result.current.points.at(-1)?.t).toBe(
        Math.floor(Date.now() / 1000 / 900) * 900,
      );
    },
  );

  it('finishes the last of many quick interval switches made during a limit', async () => {
    const { result } = await renderLoadedChart(MARKET_BTC_SOURCE);

    response = 'rateLimit';
    const switches = ['15', '240', '1', '60'];
    for (let index = 0; index < 13; index += 1) {
      act(() =>
        result.current.handleIntervalChange(switches[index % switches.length]),
      );
      await advance(1500);
    }
    // The thirteenth switch, to 15m, stands although every switch before it
    // met the limit as well.
    await advance(10_000);
    expect(result.current.intervalConfig.activeInterval).toBe('15');

    response = 'candles';
    await advance(5000);
    expect(result.current.displayedInterval.value).toBe('15');
    expect(result.current.dataState.status).toBe('live');
  });

  it('stops asking for an interval, a symbol or a chart that is gone', async () => {
    const { rerender, result, unmount } =
      await renderLoadedChart(MARKET_BTC_SOURCE);

    response = 'rateLimit';
    act(() => result.current.handleIntervalChange('15'));
    await advance(2000);
    const sentFor15m = countRequests('15');
    expect(sentFor15m).toBeGreaterThan(0);
    act(() => result.current.handleIntervalChange('240'));
    await advance(120_000);
    expect(countRequests('15')).toBe(sentFor15m);

    // Another symbol in the same chart takes over the wait.
    const sentForBtc = countCoinRequests('BTC');
    expect(sentForBtc).toBeGreaterThan(0);
    rerender({ source: PERPS_ETH_SOURCE });
    await advance(120_000);
    expect(countCoinRequests('BTC')).toBe(sentForBtc);

    // Leaving the page ends the wait too.
    const sentForEth = countCoinRequests('ETH');
    expect(sentForEth).toBeGreaterThan(0);
    unmount();
    await advance(120_000);
    expect(countCoinRequests('ETH')).toBe(sentForEth);
  });

  it('gives up on older history while the limit lasts, as before', async () => {
    const { candleSnapshot } = getSdkMocks();
    // The latest candles load; the older history behind them is limited.
    candleSnapshot.mockImplementation(async (request) => {
      if (request.endTime < NOW - 60_000) {
        throw httpError(429);
      }
      return buildCandles(request);
    });
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: MARKET_BTC_SOURCE }),
    );
    await advance(100);
    expect(result.current.dataState.status).toBe('live');
    const olderRequests = () =>
      candleSnapshot.mock.calls.filter(
        ([request]) => request.endTime < NOW - 60_000,
      ).length;

    await advance(120_000);
    const sentBeforeGivingUp = olderRequests();
    expect(sentBeforeGivingUp).toBeGreaterThan(0);
    await advance(10 * 60_000);
    expect(olderRequests()).toBe(sentBeforeGivingUp);
    expect(result.current.dataState.status).toBe('live');
  });

  it('rolls an interval switch back after other errors, without the rate-limit wait', async () => {
    const { result } = await renderLoadedChart(MARKET_BTC_SOURCE);

    response = 'serverError';
    act(() => result.current.handleIntervalChange('15'));
    // The request and the hook's own two retries, then the previous interval.
    await advance(10_000);
    expect(countRequests('15')).toBe(3);
    expect(result.current.intervalConfig.activeInterval).toBe('60');
    expect(result.current.displayedInterval.value).toBe('60');

    await advance(10 * 60_000);
    expect(countRequests('15')).toBe(3);
  });
});
