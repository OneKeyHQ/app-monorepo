/** @jest-environment jsdom */
import { useEffect, useRef, useState } from 'react';

import { act, renderHook } from '@testing-library/react';

import {
  StockShareTitleQuoteProvider,
  useStockShareTitleQuote,
} from './StockShareTitleQuoteContext';

const mockNow = new Date('2026-12-22T06:52:00Z');
const mockClose = Date.parse('2026-12-21T21:00:00Z') / 1000;
const mockFetchChart = jest.fn(async ({ period }: { period: string }) => ({
  points:
    period === '24h'
      ? [{ t: mockNow.getTime() / 1000 - 60, c: 136.64, session: 'overnight' }]
      : [
          { t: mockClose - 86_400, c: 141.22 },
          { t: mockClose, c: 141.44 },
        ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketStockChart: (params: { period: string }) =>
        mockFetchChart(params),
    },
  },
}));
const mockPollingIntervals: (number | undefined)[] = [];
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    load: () => Promise<unknown>,
    deps: unknown[],
    options: { pollingInterval?: number },
  ) => {
    mockPollingIntervals.push(options.pollingInterval);
    const key = JSON.stringify(deps);
    const loadRef = useRef(load);
    loadRef.current = load;
    const [result, setResult] = useState<unknown>();
    useEffect(() => {
      void loadRef.current().then(setResult, () => undefined);
    }, [key]);
    return { result };
  },
}));
let mockSession = 'overnight';
jest.mock('@onekeyhq/kit/src/hooks/useUSMarketTradingHours', () => ({
  useUSMarketTradingHours: () => ({
    tradingHours: { currentSessionKey: mockSession, segments: [] },
    now: mockNow,
  }),
}));
jest.mock('../components/StockSimpleChart/stockSimpleChartData', () => ({
  hasStockSimpleChartSessions: (detail?: { tags?: string[] }) =>
    Boolean(detail?.tags?.includes('US')),
}));
let mockTokenPaused: boolean | undefined;
jest.mock('./useTokenDetail', () => ({
  useTokenDetail: () => ({
    tokenDetail: { stock: { isPaused: mockTokenPaused } },
  }),
}));
let mockVariantPaused = false;
let mockPriceMode: 'share' | 'token' = 'token';
let mockTags = ['US'];
jest.mock('./StockDetailContext', () => ({
  useStockDetail: () => ({
    stockId: 'NVDA',
    selectedTokenVariant: { tradingHours: { isPaused: mockVariantPaused } },
    priceSource: { priceMode: mockPriceMode },
    stockDetail: {
      tags: mockTags,
      price: '141.44',
      priceUpdatedAt: new Date(mockClose * 1000).toISOString(),
      priceChange24hValue: '0.22',
      priceChange24hPercent: '0.16',
      marketStatus: { isOpen: true, session: 'OVERNIGHT' },
    },
  }),
}));

beforeEach(() => {
  jest.useFakeTimers({ now: mockNow });
  mockFetchChart.mockClear();
  mockPollingIntervals.length = 0;
  mockSession = 'overnight';
  mockPriceMode = 'token';
  mockTags = ['US'];
  mockTokenPaused = undefined;
  mockVariantPaused = false;
});
afterEach(() => jest.useRealTimers());

const setup = async () => {
  const view = renderHook(() => useStockShareTitleQuote(), {
    wrapper: StockShareTitleQuoteProvider,
  });
  await act(async () => undefined);
  return view;
};

it('shows both prices at once when switching from the token price', async () => {
  const { result, rerender } = await setup();
  expect(result.current).toBeUndefined();
  expect(mockFetchChart).toHaveBeenCalledTimes(2);
  expect(mockPollingIntervals.every((value) => value === undefined)).toBe(true);

  for (const mode of ['share', 'token', 'share'] as const) {
    mockPriceMode = mode;
    rerender();
    if (mode === 'share') {
      // Read before any request could answer.
      expect(result.current?.isLatestPending).toBe(false);
      expect(result.current?.main.price).toBe('141.44');
      expect(result.current?.latest?.price).toBe('136.64');
    } else {
      expect(result.current).toBeUndefined();
    }
  }
  expect(mockFetchChart).toHaveBeenCalledTimes(2);
  expect(mockPollingIntervals.at(-1)).toBeGreaterThan(0);
});

it.each([
  ['regular trading', 'regular', ['US']],
  ['a listing without sessions', 'overnight', ['HK']],
])('requests nothing extra for %s', async (_name, session, tags) => {
  mockSession = session;
  mockTags = tags;
  mockPriceMode = 'share';
  await setup();
  expect(mockFetchChart).not.toHaveBeenCalled();
});

it('stops loading when the first request fails', async () => {
  mockPriceMode = 'share';
  mockFetchChart.mockRejectedValueOnce(new Error('offline'));
  const { result } = await setup();
  expect(result.current).toMatchObject({
    latest: undefined,
    isLatestPending: false,
  });
});

it.each([
  [true, false, true],
  [false, true, false],
  [undefined, true, true],
])(
  'reads a halt like the status chip (token %s, variant %s)',
  async (tokenPaused, variantPaused, isHalted) => {
    mockPriceMode = 'share';
    mockTokenPaused = tokenPaused;
    mockVariantPaused = variantPaused;
    const { result } = await setup();
    expect(result.current?.isHalted).toBe(isHalted);
  },
);
