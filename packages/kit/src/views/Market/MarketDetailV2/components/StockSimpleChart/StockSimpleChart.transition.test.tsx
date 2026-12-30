/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import { US_MARKET_23X5_CONFIG } from '@onekeyhq/shared/src/utils/tradingHoursUtils.testFixtures';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type {
  IMarketStockPublicDetail,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/marketV2';

import { StockSimpleChart, StockSimpleChartContent } from './StockSimpleChart';
import {
  type IStockSimpleChartRange,
  buildStockSimpleChartAssetKey,
  buildStockSimpleChartScopeKey,
} from './stockSimpleChartData';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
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
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenKline: async () => ({
        points: [{ t: Math.floor(Date.now() / 1000), c: 110 }],
      }),
    },
  },
}));
const mockMarketActions = { current: { applyChartPriceUpdate: jest.fn() } };
let mockRunLivePrice: (() => Promise<void>) | undefined;
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useTokenDetailActions: () => mockMarketActions,
  useMarketV2ContextData: () => ({ store: undefined }),
}));
const mockTokenDetail = jest.fn<
  { isNative?: boolean; networkId: string; tokenAddress: string },
  []
>();
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => mockTokenDetail(),
}));
jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({}),
}));
const mockPromiseResult = jest.fn<
  { result: ReturnType<typeof result>; isLoading: boolean; run: () => void },
  []
>();
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (factory: () => Promise<void>, deps: unknown[]) => {
    if (deps[0] === mockMarketActions) {
      mockRunLivePrice = factory;
      return {};
    }
    return mockPromiseResult();
  },
}));
const mockChart = jest.fn<
  void,
  [
    {
      data: IMarketTokenChart;
      minPriceRangeRatio?: number;
      previousClose?: number;
      pulseLastPoint: boolean;
      trend: 'up' | 'down';
    },
  ]
>();
jest.mock('@onekeyhq/kit/src/components/StockPriceLineChart', () => ({
  StockPriceLineChart: (props: Parameters<typeof mockChart>[0]) => {
    mockChart(props);
    return <div data-testid="rendered-chart" />;
  },
}));

const base = {
  networkId: 'evm--1',
  tokenAddress: '0xabc',
  priceMode: 'token' as const,
  range: '1D' as const,
};
const points: IMarketTokenChart = [
  [1_800_000_000, 10],
  [1_800_000_300, 12],
];
function result(
  range: IStockSimpleChartRange,
  data = points,
): {
  data: IMarketTokenChart;
  loadedAt?: number;
  range: IStockSimpleChartRange;
  scopeKey: string;
  assetKey: string;
  status: string;
} {
  return {
    data,
    range,
    scopeKey: buildStockSimpleChartScopeKey({ ...base, range }),
    assetKey: buildStockSimpleChartAssetKey(base),
    status: 'success',
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTokenDetail.mockReturnValue({
    isNative: false,
    networkId: base.networkId,
    tokenAddress: base.tokenAddress,
  });
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: false,
    run: jest.fn(),
  });
});

it('keeps a quiet price from filling the chart', () => {
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: false,
    run: jest.fn(),
  });
  render(<StockSimpleChartContent {...base} isNative={false} />);
  expect(mockChart.mock.calls.at(-1)?.[0].minPriceRangeRatio).toBe(0.004);
});

it.each(['1D', '1W', '1M'] as const)(
  'keeps the overnight Share %s line on the last candle while reporting the title quote',
  (range) => {
    const now = Date.parse('2026-11-12T03:00:00Z');
    const lastCandle = Date.parse('2026-11-12T00:59:00Z') / 1000;
    const history: IMarketTokenChart = [
      [Date.parse('2026-11-11T14:30:00Z') / 1000, 170],
      [lastCandle, 158.8],
    ];
    const onRangeChange = jest.fn();
    const onPriceUpdate = jest.fn();
    const props = {
      ...base,
      isNative: false,
      networkId: '',
      tokenAddress: '',
      priceMode: 'share' as const,
      stockId: 'NVDA',
      range,
      stockDetail: {
        price: '173.73',
        previousClose: '168.89',
        priceUpdatedAt: '2026-11-11T21:00:00Z',
        marketStatus: { isOpen: true, session: 'OVERNIGHT' },
        tags: ['US'],
      } as IMarketStockPublicDetail,
      onRangeChange,
      onPriceUpdate,
    };
    mockPromiseResult.mockReturnValue({
      result: {
        data: history,
        range,
        scopeKey: buildStockSimpleChartScopeKey(props),
        assetKey: buildStockSimpleChartAssetKey(props),
        status: 'success',
      },
      isLoading: false,
      run: jest.fn(),
    });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const { rerender } = render(<StockSimpleChartContent {...props} />);
      expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
        data: history,
        pulseLastPoint: false,
        trend: 'up',
      });
      expect(onRangeChange).toHaveBeenLastCalledWith({
        priceMode: 'share',
        range,
        // Both ranges are rolling windows, measured from their first point.
        baseline: 170,
        latest: 173.73,
      });
      expect(onPriceUpdate).toHaveBeenLastCalledWith(158.8);

      rerender(
        <StockSimpleChartContent
          {...props}
          stockDetail={{
            ...props.stockDetail,
            priceUpdatedAt: '2026-11-12T00:59:00Z',
          }}
        />,
      );
      expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
        data: [...history, [now / 1000, 173.73]],
        pulseLastPoint: true,
        trend: 'up',
      });
      expect(onPriceUpdate).toHaveBeenLastCalledWith(173.73);
    } finally {
      clock.mockRestore();
    }
  },
);

it.each([
  // Hong Kong trades while the US session it reports is overnight.
  ['1Y', '2026-12-22T02:46:31Z', '2026-12-22T02:43:00Z', true],
  ['5Y', '2026-12-22T02:46:31Z', '2026-12-22T02:43:00Z', true],
  // Its lunch break: the quote stops while the US status stays open.
  ['1Y', '2026-12-22T04:39:39Z', '2026-12-22T03:58:00.009Z', false],
  ['5Y', '2026-12-22T04:39:39Z', '2026-12-22T03:58:00.009Z', false],
  ['1Y', '2026-12-22T08:30:00Z', '2026-12-22T07:58:00Z', false],
] as const)(
  'pulses a Hong Kong Share %s line at %s, quoted at %s, only while it trades',
  (range, now, priceUpdatedAt, pulseLastPoint) => {
    const data: IMarketTokenChart = [
      [Date.parse('2026-12-21T08:00:00Z') / 1000, 44.61],
      [Date.parse('2026-12-22T08:00:00Z') / 1000, 44.89],
    ];
    const props = {
      ...base,
      isNative: false,
      networkId: '',
      tokenAddress: '',
      priceMode: 'share' as const,
      stockId: 'TCENT',
      range,
      stockDetail: {
        price: '44.89',
        priceUpdatedAt,
        marketStatus: { isOpen: true, session: 'OVERNIGHT' },
        tags: ['HK'],
      } as IMarketStockPublicDetail,
    };
    mockPromiseResult.mockReturnValue({
      result: {
        data,
        loadedAt: Date.parse(now),
        range,
        scopeKey: buildStockSimpleChartScopeKey({
          ...props,
          sessionsSupported: false,
        }),
        assetKey: buildStockSimpleChartAssetKey(props),
        status: 'success',
      },
      isLoading: false,
      run: jest.fn(),
    });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    try {
      render(<StockSimpleChartContent {...props} />);
      expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
        data,
        pulseLastPoint,
      });
    } finally {
      clock.mockRestore();
    }
  },
);

it.each([
  // The quote is stamped minutes behind the newest bucket.
  ['1D', 'REGULAR', '2026-12-21T19:04:00Z', '2026-12-21T19:06:11Z', true],
  // Overnight the quote stays at the regular close.
  ['1D', 'OVERNIGHT', '2026-12-22T02:42:00Z', '2026-12-22T02:45:03Z', true],
  ['1Y', 'REGULAR', '2026-12-21T21:00:00Z', '2026-12-21T19:06:11Z', true],
  // After the close the quote is the daily bucket's own price, not a live one.
  ['1Y', 'POST_MARKET', '2026-12-21T21:00:00Z', '2026-12-21T22:00:00Z', false],
  ['5Y', 'OVERNIGHT', '2026-12-21T21:00:00Z', '2026-12-22T02:45:03Z', false],
  // A closed market never pulses, however recent its last bucket.
  ['1D', 'CLOSED', '2026-12-22T00:59:00Z', '2026-12-22T01:01:00Z', false],
] as const)(
  'pulses a Share %s line in %s only while it runs, without a new point',
  (range, session, tail, now, pulseLastPoint) => {
    const data: IMarketTokenChart = [
      [Date.parse('2026-12-20T21:00:00Z') / 1000, 141.2],
      [Date.parse(tail) / 1000, 141.6],
    ];
    // Past the close a daily line settles on the closing quote, in place.
    const isDailyClosed = range !== '1D' && session !== 'REGULAR';
    const drawn: IMarketTokenChart = isDailyClosed
      ? [data[0], [data[1][0], 141.44]]
      : data;
    const props = {
      ...base,
      isNative: false,
      networkId: '',
      tokenAddress: '',
      priceMode: 'share' as const,
      stockId: 'NVDA',
      range,
      stockDetail: {
        price: '141.44',
        priceUpdatedAt:
          session === 'REGULAR'
            ? '2026-12-21T19:02:59Z'
            : '2026-12-21T21:00:00Z',
        marketStatus: { isOpen: session !== 'CLOSED', session },
        tags: ['US'],
      } as IMarketStockPublicDetail,
    };
    mockPromiseResult.mockReturnValue({
      result: {
        data,
        loadedAt: Date.parse(now),
        range,
        scopeKey: buildStockSimpleChartScopeKey(props),
        assetKey: buildStockSimpleChartAssetKey(props),
        status: 'success',
      },
      isLoading: false,
      run: jest.fn(),
    });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    try {
      render(<StockSimpleChartContent {...props} />);
      expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
        data: drawn,
        pulseLastPoint,
      });
    } finally {
      clock.mockRestore();
    }
  },
);

it.each([
  ['2026-12-21T18:55:00Z', true],
  ['2026-12-21T15:00:00Z', false],
] as const)(
  'keeps the 1Y line but drops its pulse once refreshes stop landing (%s)',
  (loadedAt, pulseLastPoint) => {
    const data: IMarketTokenChart = [
      [Date.parse('2026-12-18T21:00:00Z') / 1000, 141.2],
      [Date.parse('2026-12-21T21:00:00Z') / 1000, 141.6],
    ];
    const props = {
      ...base,
      isNative: false,
      networkId: '',
      tokenAddress: '',
      priceMode: 'share' as const,
      stockId: 'NVDA',
      range: '1Y' as const,
      stockDetail: {
        price: '141.44',
        priceUpdatedAt: '2026-12-21T18:57:59Z',
        marketStatus: { isOpen: true, session: 'REGULAR' },
        tags: ['US'],
      } as IMarketStockPublicDetail,
    };
    mockPromiseResult.mockReturnValue({
      result: {
        data,
        loadedAt: Date.parse(loadedAt),
        range: props.range,
        scopeKey: buildStockSimpleChartScopeKey(props),
        assetKey: buildStockSimpleChartAssetKey(props),
        status: 'success',
      },
      isLoading: false,
      run: jest.fn(),
    });
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-21T19:00:00Z'));
    try {
      render(<StockSimpleChartContent {...props} />);
      expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
        data,
        pulseLastPoint,
      });
    } finally {
      clock.mockRestore();
    }
  },
);

it("extends All sessions to today's scheduled close after the overnight window advances", () => {
  const props = {
    ...base,
    isNative: false,
    networkId: '',
    tokenAddress: '',
    priceMode: 'share' as const,
    stockId: 'AAPL',
    session: 'fullHours' as const,
    stockDetail: {
      marketStatus: { isOpen: true, session: 'REGULAR' },
      tags: ['US'],
    } as IMarketStockPublicDetail,
    tradingHours: {
      ...US_MARKET_23X5_CONFIG,
      sessions: US_MARKET_23X5_CONFIG.sessions.map((session) =>
        session.key === 'overnight'
          ? {
              ...session,
              start: session.start + 86_400,
              end: session.end + 86_400,
            }
          : session,
      ),
    },
  };
  const history: IMarketTokenChart = [
    [Date.parse('2026-12-07T02:05:00Z') / 1000, 155],
    [Date.parse('2026-12-07T15:59:00Z') / 1000, 160],
  ];
  mockPromiseResult.mockReturnValue({
    result: {
      data: history,
      range: '1D',
      scopeKey: buildStockSimpleChartScopeKey(props),
      assetKey: buildStockSimpleChartAssetKey(props),
      status: 'success',
    },
    isLoading: false,
    run: jest.fn(),
  });
  const clock = jest
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-12-07T16:00:00Z'));
  try {
    render(<StockSimpleChartContent {...props} />);
    expect(mockChart.mock.calls.at(-1)?.[0]).toMatchObject({
      data: history,
      timeSpanEnd: Date.parse('2026-12-08T01:00:00Z') / 1000,
    });
  } finally {
    clock.mockRestore();
  }
});

it('renders the Swap asset independently of the Market detail identity', () => {
  mockTokenDetail.mockReturnValue({
    networkId: 'evm--56',
    tokenAddress: '0xdef',
  });
  render(<StockSimpleChartContent {...base} isNative={false} />);
  expect(mockTokenDetail).not.toHaveBeenCalled();
  expect(screen.getByTestId('rendered-chart')).toBeTruthy();
  expect(mockChart.mock.calls.at(-1)?.[0].data).toEqual(points);
});

it('hides the previous Swap range until the requested range completes', () => {
  const { rerender } = render(
    <StockSimpleChartContent {...base} isNative={false} />,
  );
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: true,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...base} isNative={false} range="1W" />);
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  expect(screen.queryByTestId('rendered-chart')).toBeNull();
  mockPromiseResult.mockReturnValue({
    result: result('1W'),
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...base} isNative={false} range="1W" />);
  expect(screen.getByTestId('rendered-chart')).toBeTruthy();
});

it('reports the retained range until the next range succeeds, fails, or is empty', () => {
  const onRangeChange = jest.fn();
  const props = {
    ...base,
    isNative: false,
    retainPreviousRange: true,
    onRangeChange,
  };
  const { rerender } = render(<StockSimpleChartContent {...props} />);
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'token',
    range: '1D',
    baseline: 10,
    latest: 12,
  });
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: true,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1W" />);
  expect(screen.getByTestId('rendered-chart')).toBeTruthy();
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'token',
    range: '1D',
    baseline: 10,
    latest: 12,
  });
  mockPromiseResult.mockReturnValue({
    result: result('1W', [
      [1_800_000_000, 20],
      [1_800_000_300, 15],
    ]),
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1W" />);
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'token',
    range: '1W',
    baseline: 20,
    latest: 15,
  });
  mockPromiseResult.mockReturnValue({
    result: { ...result('1D', []), status: 'error' },
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1D" />);
  expect(screen.getByTestId('stock-simple-chart-error')).toBeTruthy();
  expect(onRangeChange).toHaveBeenLastCalledWith(undefined);
  mockPromiseResult.mockReturnValue({
    result: result('1D', []),
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1D" />);
  expect(screen.getByTestId('stock-simple-chart-empty')).toBeTruthy();
  expect(onRangeChange).toHaveBeenLastCalledWith(undefined);
});

it('keeps the drawn series through consecutive range changes and replaces it on completion', () => {
  const { rerender } = render(
    <StockSimpleChart range="1D" priceMode="token" />,
  );
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: true,
    run: jest.fn(),
  });
  for (const range of ['1W', '1M', '1Y'] as const) {
    rerender(<StockSimpleChart range={range} priceMode="token" />);
    expect(screen.queryByTestId('stock-simple-chart-loading')).toBeNull();
    expect(screen.getByTestId('rendered-chart')).toBeTruthy();
    expect(mockChart.mock.calls.at(-1)?.[0].data).toEqual(points);
  }
  const updated: IMarketTokenChart = [
    [1_800_000_000, 20],
    [1_800_000_300, 22],
  ];
  mockPromiseResult.mockReturnValue({
    result: result('1W', updated),
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChart range="1W" priceMode="token" />);
  expect(mockChart.mock.calls.at(-1)?.[0].data).toEqual(updated);
});

it.each(['token', 'network', 'price source', 'upstream id'])(
  'hides the previous series when changing %s',
  (change) => {
    const { rerender } = render(
      <StockSimpleChart range="1D" priceMode="token" />,
    );
    if (change === 'token')
      mockTokenDetail.mockReturnValue({
        networkId: base.networkId,
        tokenAddress: '0xdef',
      });
    if (change === 'network')
      mockTokenDetail.mockReturnValue({
        networkId: 'evm--56',
        tokenAddress: base.tokenAddress,
      });
    rerender(
      <StockSimpleChart
        range="1W"
        priceMode={change === 'price source' ? 'share' : 'token'}
        marketAssetId={change === 'upstream id' ? 'bitcoin' : undefined}
      />,
    );
    expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
    expect(screen.queryByTestId('rendered-chart')).toBeNull();
  },
);

it('keeps the initial loading state and shows a failed range request instead of stale data', () => {
  mockPromiseResult.mockReturnValue({
    result: { ...result('1D', []), status: 'pending' },
    isLoading: true,
    run: jest.fn(),
  });
  const { rerender } = render(
    <StockSimpleChart range="1D" priceMode="token" />,
  );
  expect(screen.getByTestId('stock-simple-chart-loading')).toBeTruthy();
  mockPromiseResult.mockReturnValue({
    result: { ...result('1W', []), status: 'error' },
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChart range="1W" priceMode="token" />);
  expect(screen.getByTestId('stock-simple-chart-error')).toBeTruthy();
  expect(screen.queryByTestId('rendered-chart')).toBeNull();
});

it('uses the real live-price polling hook to replace the stale Swap snapshot endpoint', async () => {
  render(
    <StockSimpleChartContent
      {...base}
      isNative={false}
      tokenDetail={
        {
          price: '100',
        } as IMarketTokenDetail
      }
    />,
  );
  expect(mockChart.mock.calls.at(-1)?.[0].data.at(-1)?.[1]).toBe(100);
  await act(async () => mockRunLivePrice?.());
  expect(mockChart.mock.calls.at(-1)?.[0].data.at(-1)?.[1]).toBe(110);
  expect(
    mockMarketActions.current.applyChartPriceUpdate,
  ).not.toHaveBeenCalled();
});

it('publishes the actual displayed last point and clears it when the chart fails', async () => {
  const onPriceUpdate = jest.fn();
  const props = {
    ...base,
    isNative: false,
    tokenDetail: { price: '100' } as IMarketTokenDetail,
    onPriceUpdate,
  };
  const { rerender } = render(<StockSimpleChartContent {...props} />);
  expect(onPriceUpdate).toHaveBeenLastCalledWith(100);
  await act(async () => mockRunLivePrice?.());
  expect(onPriceUpdate).toHaveBeenLastCalledWith(110);
  rerender(<StockSimpleChartContent {...props} requestError />);
  expect(onPriceUpdate).toHaveBeenLastCalledWith(undefined);
});

it('reports the drawn range and clears it while the next range loads or fails', () => {
  const onRangeChange = jest.fn();
  const props = { ...base, isNative: false, onRangeChange };
  const { rerender } = render(<StockSimpleChartContent {...props} />);
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'token',
    range: '1D',
    baseline: 10,
    latest: 12,
  });
  mockPromiseResult.mockReturnValue({
    result: result('1D'),
    isLoading: true,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1W" />);
  expect(onRangeChange).toHaveBeenLastCalledWith(undefined);
  mockPromiseResult.mockReturnValue({
    result: result('1W', [
      [1_800_000_000, 20],
      [1_800_000_300, 15],
    ]),
    isLoading: false,
    run: jest.fn(),
  });
  rerender(<StockSimpleChartContent {...props} range="1W" />);
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'token',
    range: '1W',
    baseline: 20,
    latest: 15,
  });
  rerender(<StockSimpleChartContent {...props} range="1W" requestError />);
  expect(onRangeChange).toHaveBeenLastCalledWith(undefined);
});

it('keeps a retained trading-day series on its own rules until the replacement lands', () => {
  // The chart answered before the stock detail, so the first series was the
  // trading day of a listing not yet known to have sessions.
  const onRangeChange = jest.fn();
  const shareBase = {
    networkId: '',
    tokenAddress: '',
    priceMode: 'share' as const,
    stockId: 'NVDA',
    range: '1D' as const,
  };
  const tradingDay = [
    [1_800_000_000, 110],
    [1_800_000_300, 106],
  ] as IMarketTokenChart;
  mockPromiseResult.mockReturnValue({
    result: {
      data: tradingDay,
      range: '1D',
      scopeKey: buildStockSimpleChartScopeKey({
        ...shareBase,
        sessionsSupported: false,
      }),
      assetKey: buildStockSimpleChartAssetKey(shareBase),
      sessionsSupported: false,
      status: 'success',
    } as ReturnType<typeof result>,
    isLoading: true,
    run: jest.fn(),
  });
  // The US tag has arrived and the session request is still in flight.
  render(
    <StockSimpleChartContent
      {...shareBase}
      isNative={false}
      retainPreviousRange
      session="fullHours"
      onRangeChange={onRangeChange}
      stockDetail={
        {
          price: '106',
          previousClose: '104',
          tags: ['US'],
        } as IMarketStockPublicDetail
      }
    />,
  );
  expect(onRangeChange).toHaveBeenLastCalledWith({
    priceMode: 'share',
    range: '1D',
    isTradingDay: true,
    baseline: 104,
    latest: 106,
  });
});

// The quote still names the session before the one the title is in.
it.each([
  {
    name: 'keeps the previous close when regular trading opens first in the title',
    now: '2026-12-22T14:30:10Z',
    session: 'fullHours' as const,
    quoteSession: 'PRE_MARKET',
    titleQuote: { currentSession: 'regular' as const, isRegular: true },
    mainPrice: '105',
    candles: ['2026-12-22T02:00:00Z', '2026-12-22T14:29:00Z'],
    previousClose: 100,
  },
  {
    name: 'measures a new overnight session from the close in the title',
    now: '2026-12-22T02:10:00Z',
    session: 'overnight' as const,
    quoteSession: 'POST_MARKET',
    titleQuote: { currentSession: 'overnight' as const },
    mainPrice: '104',
    candles: ['2026-12-22T02:00:00Z', '2026-12-22T02:08:00Z'],
    previousClose: 104,
  },
  {
    name: 'keeps a post-market trade off the regular session',
    now: '2026-12-21T21:06:00Z',
    session: 'regular' as const,
    quoteSession: 'REGULAR',
    titleQuote: {
      currentSession: 'postMarket' as const,
      latest: {
        price: '90',
        session: 'postMarket' as const,
        time: Date.parse('2026-12-21T21:05:00Z') / 1000,
        isCurrent: true,
      },
    },
    mainPrice: '104',
    candles: ['2026-12-21T14:30:00Z', '2026-12-21T20:59:00Z'],
    previousClose: 100,
  },
  {
    name: 'keeps a Sunday overnight trade off the full hours of Friday',
    now: '2026-12-21T02:06:00Z',
    session: 'fullHours' as const,
    quoteSession: 'OVERNIGHT',
    titleQuote: {
      currentSession: 'overnight' as const,
      latest: {
        price: '90',
        session: 'overnight' as const,
        time: Date.parse('2026-12-21T02:05:00Z') / 1000,
        isCurrent: true,
      },
    },
    mainPrice: '104',
    candles: ['2026-12-18T02:00:00Z', '2026-12-19T00:59:00Z'],
    previousClose: undefined,
  },
])(
  '$name',
  ({
    now,
    session,
    quoteSession,
    titleQuote,
    mainPrice,
    candles,
    previousClose,
  }) => {
    const data = candles.map((time, index): [number, number] => [
      Date.parse(time) / 1000,
      101 + index,
    ]);
    const props = {
      ...base,
      isNative: false,
      networkId: '',
      tokenAddress: '',
      priceMode: 'share' as const,
      stockId: 'NVDA',
      session,
      stockDetail: {
        price: mainPrice,
        previousClose: '100',
        priceUpdatedAt: '2026-12-18T21:00:00Z',
        marketStatus: { isOpen: true, session: quoteSession },
        tags: ['US'],
      } as IMarketStockPublicDetail,
      shareTitleQuote: {
        main: { price: mainPrice, time: Date.parse(now) / 1000 },
        isRegular: false,
        isClosed: false,
        isHalted: false,
        isCloseConfirmed: true,
        isMainPending: false,
        isLatestPending: false,
        ...titleQuote,
      },
    };
    mockPromiseResult.mockReturnValue({
      result: {
        ...result('1D', data),
        scopeKey: buildStockSimpleChartScopeKey(props),
        assetKey: buildStockSimpleChartAssetKey(props),
      },
      isLoading: false,
      run: jest.fn(),
    });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    try {
      render(<StockSimpleChartContent {...props} />);
      const chart = mockChart.mock.calls.at(-1)?.[0];
      expect(chart?.data).toEqual(data);
      expect(chart?.previousClose).toBe(previousClose);
      if (titleQuote.latest) {
        expect(chart?.pulseLastPoint).toBe(false);
      }
    } finally {
      clock.mockRestore();
    }
  },
);
