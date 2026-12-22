/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { getTradingViewNativeSource } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource';
import { clearTradingViewNativeDataProviderCache } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/createTradingViewNativeDataProvider';
import {
  clearTradingViewNativeRecentCharts,
  useTradingViewNativeKLine,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/useTradingViewNativeKLine';
import { clearMarketKLineEarlyRequest } from '@onekeyhq/kit/src/components/TradingView/utils/marketKLineRequest';

import {
  buildStockSimpleChartScopeKey,
  fetchStockSimpleChartPoints,
} from '../components/StockSimpleChart/stockSimpleChartData';
import {
  buildStockSimpleChartSeriesCacheKey,
  stockSimpleChartSeriesCache,
} from '../components/StockSimpleChart/stockSimpleChartSeriesCache';

import { useOpenMarketDetailChart } from './useOpenMarketDetailChart.native';

import type { IOpenMarketDetailChartToken } from './useOpenMarketDetailChart';

// The charts' own request code is real here, so a change to what either chart
// asks for first fails these tests instead of adding a request to every open.
const mockFetch = jest.fn();
const mockStart = jest.fn();
let mockMode: 'pro' | 'simple' = 'simple';
let mockChartMode: 'native' | 'tradingView' = 'native';
let mockIsEnabled = true;
let mockIntervals: Record<string, unknown> | undefined;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenKline: (params: unknown): unknown => mockFetch(params),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  getDevSettingsMarketChartEarlyRequestEnabled: () => mockIsEnabled,
  useDevSettingsPersistAtom: () => [{ enabled: false }],
  useMarketDetailChartDisplayModePersistAtom: () => [{ mode: mockMode }],
  useMarketDetailChartModePersistAtom: () => [{ chartMode: mockChartMode }],
}));
jest.mock('../utils/marketDetailChartOpenTiming', () => ({
  startMarketDetailChartOpen: (params: unknown) => {
    mockStart(params);
  },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { MarketWSDataUpdate: 'MarketWSDataUpdate' },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway',
  () => ({ tradingViewNativeHyperliquidGateway: {} }),
);
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => mockIntervals,
      setObject: () => undefined,
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { networkDoctor: { log: { error: jest.fn() } } },
}));
jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));

const NOW = Date.UTC(2026, 11, 22, 8, 30, 0);
const token: IOpenMarketDetailChartToken = {
  isNative: false,
  isPageReused: false,
  marketTokenCategory: undefined,
  networkId: 'sol--101',
  openedAt: NOW - 80,
  symbol: 'TKA',
  tokenAddress: 'TokenA',
};
const lineScope = {
  isNative: token.isNative,
  networkId: token.networkId,
  priceMode: 'token' as const,
  range: '1D' as const,
  tokenAddress: token.tokenAddress,
};

function tap(tapped = token) {
  const { result } = renderHook(() => useOpenMarketDetailChart());
  result.current(tapped);
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockFetch.mockReset().mockImplementation(async () => ({
    points: [
      { o: 1, h: 1, l: 1, c: 1, v: 1, t: NOW / 1000 - 600 },
      { o: 1, h: 2, l: 1, c: 2, v: 1, t: NOW / 1000 - 300 },
    ],
    total: 2,
  }));
  mockStart.mockReset();
  mockMode = 'simple';
  mockChartMode = 'native';
  mockIsEnabled = true;
  mockIntervals = undefined;
  clearMarketKLineEarlyRequest();
  clearTradingViewNativeRecentCharts();
  clearTradingViewNativeDataProviderCache();
  stockSimpleChartSeriesCache.clear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('sends the line chart request with the tap, and the chart sends no other', async () => {
  tap();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1500);
  const points = await fetchStockSimpleChartPoints(lineScope);
  expect(points.at(-1)).toEqual([NOW / 1000 - 300, 2]);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenCalledWith({
    isRequestedEarly: true,
    networkId: 'sol--101',
    openedAt: NOW - 80,
    tokenAddress: 'TokenA',
  });
});

it.each([
  ['the default interval', undefined],
  ['the interval the user picked', '1M'],
])(
  'sends the candles request with the tap for %s, and the chart sends no other',
  async (_name, interval) => {
    mockMode = 'pro';
    mockIntervals = interval
      ? { token: { interval, timestamp: 0, version: 1 } }
      : undefined;
    tap();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({ interval: interval ?? '1H' }),
    );
    jest.advanceTimersByTime(1500);
    const { result, unmount } = renderHook(() =>
      useTradingViewNativeKLine({
        source: getTradingViewNativeSource({
          hyperliquidCoin: '',
          hyperliquidWhitelistBranch: 'market',
          marketDataSource: undefined,
          ...token,
        }),
      }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.points).toHaveLength(2);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    unmount();
  },
);

it('sends nothing when the line chart opens with a recent line', () => {
  stockSimpleChartSeriesCache.set(
    buildStockSimpleChartSeriesCacheKey({
      isNative: false,
      scopeKey: buildStockSimpleChartScopeKey(lineScope),
    }),
    {
      requestedSeq: 1,
      series: {
        key: buildStockSimpleChartScopeKey(lineScope),
        data: [[NOW / 1000 - 300, 2]],
        loadedAt: NOW - 59_000,
        seq: 1,
      },
    },
  );
  tap();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({ isRequestedEarly: false }),
  );
  // A minute after it loaded, the chart refreshes that line as it opens.
  jest.advanceTimersByTime(1000);
  tap();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('leaves Hyperliquid candles to their chart', () => {
  mockMode = 'pro';
  tap({
    ...token,
    isNative: true,
    marketTokenCategory: 'trending',
    networkId: 'sol--101',
    symbol: 'SOL',
    tokenAddress: '',
  });
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockStart).toHaveBeenCalledTimes(1);
});

it('leaves TradingView to its WebView, but not the line chart', () => {
  mockMode = 'pro';
  mockChartMode = 'tradingView';
  tap();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  mockMode = 'simple';
  tap();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('only times the chart while the developer switch is off', async () => {
  // Sent before the switch, for a page the user left at once.
  tap();
  mockIsEnabled = false;
  tap();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenLastCalledWith(
    expect.objectContaining({ isRequestedEarly: false }),
  );
  await fetchStockSimpleChartPoints(lineScope);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it.each(['simple', 'pro'] as const)(
  'only times the %s chart of a page that is already open',
  (mode) => {
    mockMode = mode;
    tap({ ...token, isPageReused: true });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ isRequestedEarly: false }),
    );
  },
);

it('only times a native token whose page looks up its asset', () => {
  const nativeToken = {
    ...token,
    isNative: true,
    networkId: 'evm--56',
    symbol: 'BNB',
    tokenAddress: '',
  };
  tap(nativeToken);
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({ isRequestedEarly: false }),
  );
  // A list with a category opens the token itself.
  tap({ ...nativeToken, marketTokenCategory: 'trending' });
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
