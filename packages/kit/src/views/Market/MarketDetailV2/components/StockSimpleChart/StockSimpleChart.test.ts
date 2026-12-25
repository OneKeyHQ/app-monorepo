import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import {
  STOCK_SHARE_SIMPLE_CHART_RANGES,
  STOCK_SIMPLE_CHART_POLLING_MS,
  TOKEN_SIMPLE_CHART_RANGES,
  applyStockSimpleChartClosingPrice,
  buildStockSimpleChartScopeKey,
  canAutoFallbackStockSimpleChartRange,
  fetchStockSimpleChartPoints,
  getStockSimpleChartFallbackBucketSeconds,
  getTokenSimpleChartExcludedAllFallbackIntervals,
  getTokenSimpleChartFallbackRanges,
  hasStockSimpleChartSessions,
  isStockSimpleChartListingPaused,
  isStockSimpleChartRangeLive,
  isStockSimpleChartRangeUp,
  isStockSimpleChartSessionFromPreviousDay,
  isStockSimpleChartSessionRunning,
  isStockSimpleChartSessionSeriesCurrent,
  mergeStockSimpleChartLivePrice,
  resolveStockSimpleChartBucketSeconds,
  resolveStockSimpleChartCloseReference,
  resolveStockSimpleChartDisplayPoints,
  resolveStockSimpleChartHeadlinePreviousClose,
  resolveStockSimpleChartLivePrice,
  resolveStockSimpleChartMarketSession,
  resolveStockSimpleChartMinRefreshMs,
  resolveStockSimpleChartPreviousClose,
  resolveStockSimpleChartPulseLastPoint,
  resolveStockSimpleChartRangeChange,
  resolveStockSimpleChartRangeForPriceMode,
  resolveStockSimpleChartRequestScope,
  resolveStockSimpleChartSessionEnd,
  resolveStockSimpleChartTrend,
  shouldEndStockSimpleChartOnLatestTrade,
  shouldMergeStockSimpleChartLivePrice,
  shouldStoreStockSimpleChartSeries,
} from './stockSimpleChartData';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      fetchMarketAssetKline: jest.fn(),
      fetchTokenChart: jest.fn(),
    },
    serviceMarketV2: {
      fetchMarketStockChart: jest.fn(),
      fetchMarketTokenKline: jest.fn(),
    },
    serviceToken: {
      fetchTokenInfoOnly: jest.fn(),
    },
  },
}));

describe('fetchStockSimpleChartPoints', () => {
  const serviceMarket = backgroundApiProxy.serviceMarket as jest.Mocked<
    typeof backgroundApiProxy.serviceMarket
  >;
  const serviceMarketAsset = backgroundApiProxy.serviceMarket as unknown as {
    fetchMarketAssetKline: jest.Mock;
  };
  const serviceMarketV2 = backgroundApiProxy.serviceMarketV2 as jest.Mocked<
    typeof backgroundApiProxy.serviceMarketV2
  >;
  const serviceToken = backgroundApiProxy.serviceToken as jest.Mocked<
    typeof backgroundApiProxy.serviceToken
  >;
  const nowSeconds = 2_000_000_000;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(nowSeconds * 1000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['1H', '1h'],
    ['1D', '1d'],
  ] as const)(
    'preserves backend-filtered %s history during Sunday overnight',
    async (range, period) => {
      // Monday in Beijing is still Sunday overnight in New York.
      const overnightNow = Date.parse('2026-09-28T03:23:09Z') / 1000;
      const fridayClose = Date.parse('2026-09-26T00:00:00Z') / 1000;
      jest.spyOn(Date, 'now').mockReturnValue(overnightNow * 1000);
      const points = Array.from({ length: 60 }, (_, index) => ({
        t: fridayClose - (59 - index) * 60,
        o: 100,
        h: 102,
        l: 99,
        c: 101,
        v: 1,
      }));
      serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
        stockId: 'AAPL',
        period,
        currency: 'USD',
        points,
      });
      const history = await fetchStockSimpleChartPoints({
        isNative: false,
        networkId: '',
        priceMode: 'share',
        range,
        stockId: 'AAPL',
        tokenAddress: '',
      });
      const displayed = resolveStockSimpleChartDisplayPoints({
        livePrice: '101',
        nowSeconds: overnightNow,
        points: history,
      });
      expect(displayed).toEqual([
        ...points.map((point) => [point.t, point.c]),
        [overnightNow, 101],
      ]);
    },
  );

  it.each([
    ['1H', '1h'],
    ['1D', '24h'],
    ['1W', '1w'],
    ['1M', '1m'],
    ['1Y', '1y'],
    ['5Y', 'all'],
    ['All', 'all'],
  ] as const)(
    'requests %s without limiting or truncating points',
    async (range, period) => {
      const points = Array.from({ length: 601 }, (_, index) => ({
        t: nowSeconds - (601 - index) * 86_400,
        o: 100,
        h: 102,
        l: 99,
        c: 101,
        v: 1,
      }));
      serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
        stockId: 'AAPL',
        period,
        currency: 'USD',
        points,
      });
      const result = await fetchStockSimpleChartPoints({
        isNative: false,
        networkId: '',
        priceMode: 'share',
        range,
        stockId: 'AAPL',
        tokenAddress: '',
      });
      expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
        [{ stockId: 'AAPL', period }],
      ]);
      expect(result).toEqual(points.map((point) => [point.t, point.c]));
    },
  );

  it.each([
    ['overnight', { period: '1d', session: 'overnight' }],
    ['preMarket', { period: '1d', session: 'preMarket' }],
    ['regular', { period: '1d', session: 'regular' }],
    ['postMarket', { period: '1d', session: 'postMarket' }],
    // Full hours is the plain trading day, so it needs no session parameter.
    ['fullHours', { period: '1d' }],
  ] as const)(
    'requests the %s session of the latest trading day',
    async (session, expectedParams) => {
      serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
        stockId: 'AAPL',
        period: '1d',
        currency: 'USD',
        points: [{ t: nowSeconds - 60, o: 100, h: 102, l: 99, c: 101, v: 1 }],
      });
      const result = await fetchStockSimpleChartPoints({
        isNative: false,
        networkId: '',
        priceMode: 'share',
        // A session always draws the trading day, whatever range is carried.
        range: '1W',
        session,
        stockId: 'AAPL',
        tokenAddress: '',
      });
      expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
        [{ stockId: 'AAPL', ...expectedParams }],
      ]);
      expect(result).toEqual([[nowSeconds - 60, 101]]);
    },
  );

  it('asks a listing without sessions for its trading day on 1D', async () => {
    serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
      stockId: 'TCENT',
      period: '1d',
      currency: 'USD',
      points: [{ t: nowSeconds - 60, o: 1, h: 1, l: 1, c: 1, v: 1 }],
    });
    await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: '',
      priceMode: 'share',
      range: '1D',
      // A session cannot reach a listing that has none.
      session: 'preMarket',
      sessionsSupported: false,
      stockId: 'TCENT',
      tokenAddress: '',
    });
    expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
      [{ stockId: 'TCENT', period: '1d' }],
    ]);
  });

  it('keeps the latest trading hour after the stock market closes', async () => {
    const lastTradeSeconds = nowSeconds - 12 * 60 * 60;
    serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
      stockId: 'AAPL',
      period: '1h',
      currency: 'USD',
      points: [
        {
          t: lastTradeSeconds - 30 * 60,
          o: 100,
          h: 101,
          l: 99,
          c: 100,
          v: 1,
        },
        {
          t: lastTradeSeconds,
          o: 101,
          h: 102,
          l: 100,
          c: 101,
          v: 2,
        },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: '',
      priceMode: 'share',
      range: '1H',
      stockId: 'AAPL',
      tokenAddress: '',
    });

    expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
      [{ stockId: 'AAPL', period: '1h' }],
    ]);
    expect(result).toEqual([
      [lastTradeSeconds - 30 * 60, 100],
      [lastTradeSeconds, 101],
    ]);
  });

  it('keeps the latest trading day over a weekend', async () => {
    const lastTradeSeconds = nowSeconds - 2 * 24 * 60 * 60;
    serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
      stockId: 'AAPL',
      period: '1d',
      currency: 'USD',
      points: [
        {
          t: lastTradeSeconds,
          o: 100,
          h: 102,
          l: 99,
          c: 101,
          v: 1,
        },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: '',
      priceMode: 'share',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '',
    });

    expect(result).toEqual([[lastTradeSeconds, 101]]);
  });

  it('keeps every returned point in the one-month share chart', async () => {
    const lastTradeSeconds = nowSeconds - 15 * 24 * 60 * 60;
    serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
      stockId: 'AAPL',
      period: '1m',
      currency: 'USD',
      points: [
        {
          t: lastTradeSeconds - 31 * 24 * 60 * 60,
          o: 100,
          h: 101,
          l: 99,
          c: 100,
          v: 1,
        },
        {
          t: lastTradeSeconds - 20 * 24 * 60 * 60,
          o: 101,
          h: 102,
          l: 100,
          c: 101,
          v: 2,
        },
        {
          t: lastTradeSeconds,
          o: 102,
          h: 103,
          l: 101,
          c: 102,
          v: 3,
        },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: '',
      priceMode: 'share',
      range: '1M',
      stockId: 'AAPL',
      tokenAddress: '',
    });

    expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
      [{ stockId: 'AAPL', period: '1m' }],
    ]);
    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toHaveLength(0);
    expect(result).toEqual([
      [lastTradeSeconds - 31 * 24 * 60 * 60, 100],
      [lastTradeSeconds - 20 * 24 * 60 * 60, 101],
      [lastTradeSeconds, 102],
    ]);
  });

  it('fills the buckets the token k-line feed skipped', async () => {
    const t = nowSeconds - 60 * 60;
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValue({
      total: 3,
      points: [
        { t, o: 10, h: 10, l: 10, c: 10, v: 0 },
        { t: t + 900, o: 12, h: 12, l: 12, c: 12, v: 0 },
        { t: t + 1200, o: 11, h: 11, l: 11, c: 11, v: 0 },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'token',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
    });

    // 1D asks for 5m buckets; the two the feed skipped carry the last close so
    // the chart's even point spacing still matches elapsed time.
    expect(result).toEqual([
      [t, 10],
      [t + 300, 10],
      [t + 600, 10],
      [t + 900, 12],
      [t + 1200, 11],
    ]);
  });

  it('keeps bounded token ranges on the token k-line API', async () => {
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValue({
      total: 1,
      points: [
        {
          t: nowSeconds - 60,
          o: 100,
          h: 101,
          l: 99,
          c: 100,
          v: 1,
        },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'token',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
    });

    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toEqual([
      [
        {
          interval: '5m',
          networkId: 'evm--1',
          tokenAddress: '0xaapl',
          timeFrom: nowSeconds - 24 * 60 * 60,
          timeTo: nowSeconds,
          autoHandleError: false,
        },
      ],
    ]);
    expect(serviceMarket.fetchTokenChart.mock.calls).toHaveLength(0);
    expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toHaveLength(0);
    expect(result).toEqual([[nowSeconds - 60, 100]]);
  });

  it('loads Top Coins from the self-maintained Asset K-line API', async () => {
    serviceMarketAsset.fetchMarketAssetKline.mockResolvedValue({
      pointType: 'single',
      total: 1,
      points: [
        {
          t: nowSeconds - 60,
          o: 0.08,
          h: 0.08,
          l: 0.08,
          c: 0.08,
          v: 0,
        },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: true,
      marketAssetId: 'doge',
      networkId: 'doge--0',
      priceMode: 'token',
      range: '1D',
      tokenAddress: '',
    });

    expect(serviceMarketAsset.fetchMarketAssetKline).toHaveBeenCalledWith({
      assetId: 'doge',
      interval: '5m',
      // Five minutes short of a day: at a full 86400s window the endpoint
      // ignores `interval` and answers with hourly buckets.
      timeFrom: nowSeconds - (24 * 60 * 60 - 5 * 60),
      timeTo: nowSeconds,
      currency: 'usd',
      autoHandleError: false,
    });
    expect(serviceMarket.fetchTokenChart.mock.calls).toHaveLength(0);
    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toHaveLength(0);
    expect(result).toEqual([[nowSeconds - 60, 0.08]]);
  });

  it('asks the Asset K-line API for its finest served interval on 1H', async () => {
    serviceMarketAsset.fetchMarketAssetKline.mockResolvedValue({
      pointType: 'single',
      total: 0,
      points: [],
    });

    await fetchStockSimpleChartPoints({
      isNative: true,
      marketAssetId: 'doge',
      networkId: 'doge--0',
      priceMode: 'token',
      range: '1H',
      tokenAddress: '',
    });

    expect(serviceMarketAsset.fetchMarketAssetKline).toHaveBeenCalledWith({
      assetId: 'doge',
      interval: '5m',
      timeFrom: nowSeconds - 60 * 60,
      timeTo: nowSeconds,
      currency: 'usd',
      autoHandleError: false,
    });
  });

  it('leaves the DEX token K-line intervals untouched', async () => {
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValue({
      total: 0,
      points: [],
    });

    await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'token',
      range: '1H',
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
    });

    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toEqual([
      [
        {
          interval: '1m',
          networkId: 'evm--1',
          tokenAddress: '0xaapl',
          timeFrom: nowSeconds - 60 * 60,
          timeTo: nowSeconds,
          autoHandleError: false,
        },
      ],
    ]);
  });

  it('requests complete Top Coins history without a CoinGecko lookup', async () => {
    serviceMarketAsset.fetchMarketAssetKline.mockResolvedValue({
      pointType: 'single',
      total: 0,
      points: [],
    });

    await fetchStockSimpleChartPoints({
      isNative: true,
      marketAssetId: 'doge',
      networkId: 'doge--0',
      priceMode: 'token',
      range: 'All',
      tokenAddress: '',
    });

    expect(serviceMarketAsset.fetchMarketAssetKline).toHaveBeenCalledWith({
      assetId: 'doge',
      interval: '1W',
      timeFrom: undefined,
      timeTo: undefined,
      currency: 'usd',
      autoHandleError: false,
    });
    expect(serviceToken.fetchTokenInfoOnly.mock.calls).toHaveLength(0);
    expect(serviceMarket.fetchTokenChart.mock.calls).toHaveLength(0);
  });

  it('silences background token requests only when requested by the chart', async () => {
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValue({
      total: 0,
      points: [],
    });
    serviceToken.fetchTokenInfoOnly.mockRejectedValueOnce(new Error('offline'));
    serviceMarket.fetchTokenChart.mockResolvedValue([]);
    const token = {
      isNative: false,
      networkId: 'evm--1',
      tokenAddress: '0xtoken',
      priceMode: 'token',
      silentTokenErrors: true,
    } as const;
    await fetchStockSimpleChartPoints({ ...token, range: '1W' });
    await fetchStockSimpleChartPoints({ ...token, range: 'All' });
    expect(
      serviceMarketV2.fetchMarketTokenKline.mock.calls[0][0].autoToast,
    ).toBe(false);
    expect(
      serviceToken.fetchTokenInfoOnly.mock.calls[0][0].autoHandleError,
    ).toBe(false);
    expect(
      serviceMarket.fetchTokenChart.mock.calls[0][2]?.autoHandleError,
    ).toBe(false);
  });

  it('loads the complete native-token history by its CoinGecko ID', async () => {
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: { coingeckoId: 'bitcoin' },
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockResolvedValue([
      [(nowSeconds - 60) * 1000, 78_432],
    ]);

    const result = await fetchStockSimpleChartPoints({
      isNative: true,
      networkId: 'btc--0',
      priceMode: 'token',
      range: 'All',
      tokenAddress: '',
    });

    expect(serviceMarket.fetchTokenChart.mock.calls).toEqual([
      [
        'bitcoin',
        'max',
        {
          requestCurrency: 'usd',
        },
      ],
    ]);
    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toHaveLength(0);
    expect(result).toEqual([[nowSeconds - 60, 78_432]]);
  });

  it('falls back to the token identity when no CoinGecko ID exists', async () => {
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: {},
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockResolvedValue([
      [(nowSeconds - 60) * 1000, 1],
    ]);

    await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'token',
      range: 'All',
      tokenAddress: '0xtoken',
    });

    expect(serviceMarket.fetchTokenChart.mock.calls).toEqual([
      [
        undefined,
        'max',
        {
          networkId: 'evm--1',
          requestCurrency: 'usd',
          tokenAddress: '0xtoken',
        },
      ],
    ]);
  });

  it('keeps All available for the stock share data source', async () => {
    serviceMarketV2.fetchMarketStockChart.mockResolvedValue({
      stockId: 'AAPL',
      period: 'all',
      currency: 'USD',
      points: [],
    });

    await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'share',
      range: 'All',
      stockId: 'AAPL',
      tokenAddress: '0xaapl',
    });

    expect(serviceMarketV2.fetchMarketStockChart.mock.calls).toEqual([
      [{ stockId: 'AAPL', period: 'all' }],
    ]);
  });

  it('uses CoinGecko chart data when V2 detail is unsupported', async () => {
    serviceMarket.fetchTokenChart.mockResolvedValue([
      [(nowSeconds - 2 * 24 * 60 * 60) * 1000, 80],
      [(nowSeconds - 60) * 1000, 84],
    ]);

    const result = await fetchStockSimpleChartPoints({
      coinGeckoId: 'hyperliquid',
      isNative: true,
      networkId: 'evm--999',
      priceMode: 'token',
      range: '1D',
      tokenAddress: '',
    });

    expect(serviceMarket.fetchTokenChart.mock.calls).toEqual([
      ['hyperliquid', '1', { requestCurrency: 'usd' }],
    ]);
    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toHaveLength(0);
    expect(result).toEqual([[nowSeconds - 60, 84]]);
  });

  it('falls back to DEX token k-line on All when CoinGecko returns empty', async () => {
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: {},
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockResolvedValue([]);
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValueOnce({
      total: 2,
      points: [
        { t: nowSeconds - 14 * 24 * 60 * 60, o: 1, h: 1, l: 1, c: 1, v: 10 },
        { t: nowSeconds - 7 * 24 * 60 * 60, o: 2, h: 2, l: 2, c: 2, v: 20 },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'sol--101',
      priceMode: 'token',
      range: 'All',
      tokenAddress: '5dvXTZ...QEC6',
    });

    expect(serviceMarketV2.fetchMarketTokenKline.mock.calls).toEqual([
      [
        {
          interval: '1W',
          networkId: 'sol--101',
          tokenAddress: '5dvXTZ...QEC6',
          timeFrom: nowSeconds - 5 * 365 * 24 * 60 * 60,
          timeTo: nowSeconds,
          autoHandleError: false,
        },
      ],
    ]);
    expect(result).toEqual([
      [nowSeconds - 14 * 24 * 60 * 60, 1],
      [nowSeconds - 7 * 24 * 60 * 60, 2],
    ]);
    expect(getStockSimpleChartFallbackBucketSeconds(result)).toBe(
      7 * 24 * 60 * 60,
    );
  });

  it('falls back to DEX token k-line on All even when coinGeckoId is supplied alongside contract identity', async () => {
    serviceMarket.fetchTokenChart.mockResolvedValueOnce([]);
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValueOnce({
      total: 2,
      points: [
        { t: nowSeconds - 14 * 24 * 60 * 60, o: 10, h: 10, l: 10, c: 10, v: 1 },
        { t: nowSeconds - 7 * 24 * 60 * 60, o: 12, h: 12, l: 12, c: 12, v: 2 },
      ],
    });

    const result = await fetchStockSimpleChartPoints({
      coinGeckoId: 'aapl-xstock',
      isNative: false,
      networkId: 'sol--101',
      priceMode: 'token',
      range: 'All',
      tokenAddress: 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp',
    });

    expect(serviceMarket.fetchTokenChart.mock.calls).toEqual([
      ['aapl-xstock', 'max', { requestCurrency: 'usd' }],
    ]);
    expect(result).toEqual([
      [nowSeconds - 14 * 24 * 60 * 60, 10],
      [nowSeconds - 7 * 24 * 60 * 60, 12],
    ]);
    expect(getStockSimpleChartFallbackBucketSeconds(result)).toBe(
      7 * 24 * 60 * 60,
    );
  });

  it('keeps unprobed fine intervals such as 1m available when excluding already-probed ranges on All fallback', async () => {
    const excluded = getTokenSimpleChartExcludedAllFallbackIntervals([
      '1D',
      '1W',
      '1M',
      '1Y',
    ]);
    expect(excluded).toEqual(['5m', '1H', '4H', '1D']);

    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: {},
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockResolvedValue([]);
    serviceMarketV2.fetchMarketTokenKline
      .mockResolvedValueOnce({ total: 0, points: [] })
      .mockResolvedValueOnce({
        total: 2,
        points: [
          { t: nowSeconds - 120, o: 1, h: 1, l: 1, c: 1, v: 1 },
          { t: nowSeconds - 60, o: 2, h: 2, l: 2, c: 2, v: 2 },
        ],
      });

    const result = await fetchStockSimpleChartPoints({
      excludeAllFallbackIntervals: excluded,
      isNative: false,
      networkId: 'sol--101',
      priceMode: 'token',
      range: 'All',
      tokenAddress: 'brand-new-token',
    });

    expect(
      serviceMarketV2.fetchMarketTokenKline.mock.calls.map(
        ([call]) => call.interval,
      ),
    ).toEqual(['1W', '1m']);
    expect(getStockSimpleChartFallbackBucketSeconds(result)).toBe(60);
  });

  it('steps down to finer k-line intervals on All for newly launched DEX tokens', async () => {
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: {},
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockResolvedValue([]);
    serviceMarketV2.fetchMarketTokenKline
      // 1W returns only 1 point; 1D returns 2 points.
      .mockResolvedValueOnce({
        total: 1,
        points: [
          { t: nowSeconds - 24 * 60 * 60, o: 1, h: 1, l: 1, c: 1, v: 5 },
        ],
      })
      .mockResolvedValueOnce({
        total: 2,
        points: [
          { t: nowSeconds - 2 * 24 * 60 * 60, o: 1, h: 1, l: 1, c: 1, v: 5 },
          { t: nowSeconds - 24 * 60 * 60, o: 2, h: 2, l: 2, c: 2, v: 8 },
        ],
      });

    const result = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'sol--101',
      priceMode: 'token',
      range: 'All',
      tokenAddress: 'new-token',
    });

    expect(
      serviceMarketV2.fetchMarketTokenKline.mock.calls.map(
        ([call]) => call.interval,
      ),
    ).toEqual(['1W', '1D']);
    expect(result).toEqual([
      [nowSeconds - 2 * 24 * 60 * 60, 1],
      [nowSeconds - 24 * 60 * 60, 2],
    ]);
  });

  it('falls back to DEX token k-line on All when CoinGecko throws and rethrows if both fail', async () => {
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: {},
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    serviceMarket.fetchTokenChart.mockRejectedValueOnce(new Error('not found'));
    serviceMarketV2.fetchMarketTokenKline.mockResolvedValueOnce({
      total: 2,
      points: [
        { t: nowSeconds - 14 * 24 * 60 * 60, o: 3, h: 3, l: 3, c: 3, v: 1 },
        { t: nowSeconds - 7 * 24 * 60 * 60, o: 4, h: 4, l: 4, c: 4, v: 2 },
      ],
    });

    const recovered = await fetchStockSimpleChartPoints({
      isNative: false,
      networkId: 'sol--101',
      priceMode: 'token',
      range: 'All',
      tokenAddress: 'unlisted',
    });
    expect(recovered).toEqual([
      [nowSeconds - 14 * 24 * 60 * 60, 3],
      [nowSeconds - 7 * 24 * 60 * 60, 4],
    ]);

    serviceMarket.fetchTokenChart.mockRejectedValueOnce(new Error('offline'));
    serviceMarketV2.fetchMarketTokenKline.mockRejectedValue(
      new Error('kline offline'),
    );
    await expect(
      fetchStockSimpleChartPoints({
        isNative: false,
        networkId: 'sol--101',
        priceMode: 'token',
        range: 'All',
        tokenAddress: 'unlisted',
      }),
    ).rejects.toThrow('offline');

    // A failed coarse candidate must not be masked by an empty finer candidate.
    serviceMarket.fetchTokenChart.mockResolvedValueOnce([]);
    serviceMarketV2.fetchMarketTokenKline
      .mockRejectedValueOnce(new Error('weekly failed'))
      .mockResolvedValue({ total: 0, points: [] });
    await expect(
      fetchStockSimpleChartPoints({
        isNative: false,
        networkId: 'sol--101',
        priceMode: 'token',
        range: 'All',
        tokenAddress: 'unlisted',
      }),
    ).rejects.toThrow('weekly failed');
  });
});

describe('DEX token simple chart fallback ranges', () => {
  it('enables auto-fallback for token mode without marketAssetId when DEX or contract identity is present', () => {
    expect(canAutoFallbackStockSimpleChartRange({ priceMode: 'token' })).toBe(
      true,
    );
    expect(
      canAutoFallbackStockSimpleChartRange({
        priceMode: 'token',
        marketAssetId: 'bitcoin',
      }),
    ).toBe(false);
    expect(
      canAutoFallbackStockSimpleChartRange({
        priceMode: 'token',
        coinGeckoId: 'bitcoin',
      }),
    ).toBe(false);
    expect(
      canAutoFallbackStockSimpleChartRange({
        priceMode: 'token',
        coinGeckoId: 'aapl-xstock',
        networkId: 'sol--101',
        tokenAddress: '0xcontract',
      }),
    ).toBe(true);
    expect(canAutoFallbackStockSimpleChartRange({ priceMode: 'share' })).toBe(
      false,
    );
  });

  it('expands rightward from short ranges and steps leftward from All or 1Y', () => {
    expect(getTokenSimpleChartFallbackRanges('1H')).toEqual([
      '1D',
      '1W',
      '1M',
      '1Y',
      'All',
    ]);
    expect(getTokenSimpleChartFallbackRanges('1D')).toEqual([
      '1W',
      '1M',
      '1Y',
      'All',
    ]);
    expect(getTokenSimpleChartFallbackRanges('1W')).toEqual([
      '1M',
      '1Y',
      'All',
    ]);
    expect(getTokenSimpleChartFallbackRanges('1M')).toEqual(['1Y', 'All']);
    expect(getTokenSimpleChartFallbackRanges('1Y')).toEqual([
      'All',
      '1M',
      '1W',
      '1D',
      '1H',
    ]);
    expect(getTokenSimpleChartFallbackRanges('All')).toEqual([
      '1Y',
      '1M',
      '1W',
      '1D',
      '1H',
    ]);
  });
});

describe('stock simple chart request identity', () => {
  it('ends token ranges on All and share ranges on 5Y', () => {
    expect(TOKEN_SIMPLE_CHART_RANGES).toContain('All');
    expect(TOKEN_SIMPLE_CHART_RANGES).not.toContain('5Y');
    expect(STOCK_SHARE_SIMPLE_CHART_RANGES).toContain('5Y');
    expect(STOCK_SHARE_SIMPLE_CHART_RANGES).not.toContain('All');
  });

  it.each([
    ['share', 'All', '5Y'],
    ['token', '5Y', 'All'],
    ['share', '1Y', '1Y'],
    ['token', 'All', 'All'],
  ] as const)(
    'resolves a %s-mode %s selection to %s',
    (priceMode, range, expected) => {
      expect(
        resolveStockSimpleChartRangeForPriceMode({ priceMode, range }),
      ).toBe(expected);
    },
  );

  it('ignores token variants while showing share prices', () => {
    const firstVariant = resolveStockSimpleChartRequestScope({
      coinGeckoId: 'first',
      isNative: false,
      marketAssetId: 'aapl',
      networkId: 'evm--1',
      priceMode: 'share',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xfirst',
    });
    const secondVariant = resolveStockSimpleChartRequestScope({
      coinGeckoId: 'second',
      isNative: false,
      marketAssetId: 'aapl',
      networkId: 'evm--8453',
      priceMode: 'share',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xsecond',
    });

    expect(secondVariant).toEqual(firstVariant);
  });

  it('keeps token variants in token-price request identity', () => {
    const firstVariant = resolveStockSimpleChartRequestScope({
      isNative: false,
      networkId: 'evm--1',
      priceMode: 'token',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xfirst',
    });
    const secondVariant = resolveStockSimpleChartRequestScope({
      isNative: false,
      networkId: 'evm--8453',
      priceMode: 'token',
      range: '1D',
      stockId: 'AAPL',
      tokenAddress: '0xsecond',
    });

    expect(secondVariant).not.toEqual(firstVariant);
  });
});

describe('resolveStockSimpleChartMarketSession', () => {
  it.each([
    [
      'the title session',
      { currentSession: 'overnight' as const },
      'OVERNIGHT',
    ],
    ['a closed title', {}, 'CLOSED'],
    ['the quote without a title', undefined, 'REGULAR'],
  ])('follows %s', (_name, titleQuote, expected) => {
    expect(
      resolveStockSimpleChartMarketSession({
        quoteSession: 'REGULAR',
        titleQuote,
      }),
    ).toBe(expected);
  });
});

describe('resolveStockSimpleChartCloseReference', () => {
  const stockDetail = { previousClose: '141.22' };
  it.each([
    ['a confirmed close', 'OVERNIGHT', true, '141.44'],
    ['no unconfirmed close overnight', 'OVERNIGHT', false, undefined],
    ['the title’s close in pre-market', 'PRE_MARKET', true, '141.44'],
    // A quote left from the day before still reports the close before that,
    // whether or not a newer trade is shown beside it.
    ['no unconfirmed close in pre-market', 'PRE_MARKET', false, undefined],
    ['the quote’s close in regular trading', 'REGULAR', true, '141.22'],
  ])('uses %s', (_name, marketSession, isCloseConfirmed, previousClose) => {
    expect(
      resolveStockSimpleChartCloseReference({
        marketSession,
        stockDetail,
        titleQuote: { main: { price: '141.44' }, isCloseConfirmed },
      })?.previousClose,
    ).toBe(previousClose);
  });
});

describe('resolveStockSimpleChartPreviousClose', () => {
  const stockDetail = { previousClose: '328.21' };

  it.each(['preMarket', 'regular', 'postMarket', 'fullHours'] as const)(
    'frames the share %s session with the reported previous close',
    (session) => {
      expect(
        resolveStockSimpleChartPreviousClose({
          priceMode: 'share',
          session,
          stockDetail,
        }),
      ).toBe(328.21);
    },
  );

  it('stays off for every range, which is measured from its first point', () => {
    expect(
      resolveStockSimpleChartPreviousClose({ priceMode: 'share', stockDetail }),
    ).toBeUndefined();
  });

  it('stays off for the token price and for missing quotes', () => {
    expect(
      resolveStockSimpleChartPreviousClose({
        priceMode: 'token',
        session: 'regular',
        stockDetail,
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartPreviousClose({
        priceMode: 'share',
        session: 'fullHours',
        stockDetail: undefined,
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartPreviousClose({
        priceMode: 'share',
        session: 'fullHours',
        stockDetail: { previousClose: '' },
      }),
    ).toBeUndefined();
  });
});

describe('isStockSimpleChartSessionFromPreviousDay', () => {
  it.each([
    // The market is in an earlier session, so a later one has not run today.
    ['regular', 'PRE_MARKET', true],
    ['postMarket', 'PRE_MARKET', true],
    ['postMarket', 'REGULAR', true],
    // The session is running or already ran today.
    ['preMarket', 'PRE_MARKET', false],
    ['preMarket', 'REGULAR', false],
    ['regular', 'REGULAR', false],
    ['regular', 'POST_MARKET', false],
    ['postMarket', 'POST_MARKET', false],
    // The overnight run starts the new trading day before the other sessions.
    ['overnight', 'OVERNIGHT', false],
    ['preMarket', 'OVERNIGHT', true],
    ['regular', 'OVERNIGHT', true],
    ['overnight', 'PRE_MARKET', false],
    // During closure every session belongs to the same last trading day.
    ['postMarket', 'CLOSED', false],
    ['regular', undefined, false],
    // Full hours opens with the trading day.
    ['fullHours', 'PRE_MARKET', false],
    [undefined, 'PRE_MARKET', false],
  ] as const)(
    'reads the %s session while the market is %s as %s',
    (session, marketSession, expected) => {
      expect(
        isStockSimpleChartSessionFromPreviousDay({ marketSession, session }),
      ).toBe(expected);
    },
  );

  it('drops the previous close line under a session drawn from yesterday', () => {
    const stockDetail = { previousClose: '349.08' };
    expect(
      resolveStockSimpleChartPreviousClose({
        marketSession: 'PRE_MARKET',
        priceMode: 'share',
        session: 'regular',
        stockDetail,
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartPreviousClose({
        marketSession: 'PRE_MARKET',
        priceMode: 'share',
        session: 'preMarket',
        stockDetail,
      }),
    ).toBe(349.08);
  });
});

describe('isStockSimpleChartSessionRunning', () => {
  it.each([
    ['overnight', 'OVERNIGHT', true],
    ['overnight', 'PRE_MARKET', false],
    ['preMarket', 'PRE_MARKET', true],
    ['preMarket', 'REGULAR', false],
    ['regular', 'REGULAR', true],
    ['regular', 'PRE_MARKET', false],
    ['postMarket', 'POST_MARKET', true],
    ['postMarket', 'OVERNIGHT', false],
    ['fullHours', 'PRE_MARKET', true],
    ['fullHours', 'REGULAR', true],
    ['fullHours', 'POST_MARKET', true],
    ['fullHours', 'OVERNIGHT', true],
    ['fullHours', 'CLOSED', false],
    ['fullHours', undefined, false],
    [undefined, 'REGULAR', false],
  ] as const)(
    'reads the %s session while the market is %s as %s',
    (session, marketSession, expected) => {
      expect(isStockSimpleChartSessionRunning({ marketSession, session })).toBe(
        expected,
      );
    },
  );
});

describe('isStockSimpleChartSessionSeriesCurrent', () => {
  const hour = 60 * 60;
  const open = 1_800_000_000;
  const series: IMarketTokenChart = [
    [open, 100],
    [open + 60, 101],
  ];

  it("reads today's run of a running session as current", () => {
    expect(
      isStockSimpleChartSessionSeriesCurrent({
        nowSeconds: open + 2 * hour,
        points: series,
        session: 'regular',
      }),
    ).toBe(true);
    expect(
      isStockSimpleChartSessionSeriesCurrent({
        nowSeconds: open + 15.9 * hour,
        points: series,
        session: 'fullHours',
      }),
    ).toBe(true);
  });

  it("reads yesterday's run left on screen after the open as stale", () => {
    // Regular selected through the open: the series still starts yesterday.
    expect(
      isStockSimpleChartSessionSeriesCurrent({
        nowSeconds: open + 24 * hour + 60,
        points: series,
        session: 'regular',
      }),
    ).toBe(false);
  });

  it('reads an empty series or no session as not current', () => {
    expect(
      isStockSimpleChartSessionSeriesCurrent({
        nowSeconds: open,
        points: [],
        session: 'regular',
      }),
    ).toBe(false);
    expect(
      isStockSimpleChartSessionSeriesCurrent({
        nowSeconds: open,
        points: series,
      }),
    ).toBe(false);
  });
});

describe('resolveStockSimpleChartSessionEnd', () => {
  const open = 1_800_000_000;
  const hour = 60 * 60;
  const after = (hours: number): IMarketTokenChart => [
    [open, 100],
    [open + hours * hour, 101],
  ];

  it('ends a live session its length after the open', () => {
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(1),
        session: 'preMarket',
      }),
    ).toBe(open + 5.5 * hour);
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(3),
        session: 'regular',
      }),
    ).toBe(open + 6.5 * hour);
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(4),
        session: 'fullHours',
      }),
    ).toBe(open + 23 * hour);
  });

  it('spans the chart when the session is not live, done, or empty', () => {
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: false,
        points: after(3),
        session: 'regular',
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(6.5),
        session: 'regular',
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: [],
        session: 'regular',
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(3),
      }),
    ).toBeUndefined();
  });

  it('ends at the server boundary on an early-close trading day', () => {
    expect(
      resolveStockSimpleChartSessionEnd({
        isSessionLive: true,
        points: after(3),
        session: 'fullHours',
        sessionWindow: {
          start: open,
          end: open + 20 * hour,
        },
      }),
    ).toBe(open + 20 * hour);
  });
});

describe('resolveStockSimpleChartHeadlinePreviousClose', () => {
  const stockDetail = { previousClose: '104' };

  it("keeps today's previous close while the chart draws an earlier run", () => {
    // Regular during pre-market draws yesterday without the reference line.
    expect(
      resolveStockSimpleChartPreviousClose({
        marketSession: 'PRE_MARKET',
        priceMode: 'share',
        session: 'regular',
        stockDetail,
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartHeadlinePreviousClose({
        priceMode: 'share',
        session: 'regular',
        stockDetail,
      }),
    ).toBe(104);
    // The headline then reads a gain from 104 to 106, not a loss from the
    // series' first candle at 110.
    expect(
      resolveStockSimpleChartRangeChange({
        points: [
          [100, 110],
          [200, 108],
        ],
        previousClose: 104,
        priceMode: 'share',
        range: '1D',
        session: 'regular',
        sharePrice: '106',
      }),
    ).toMatchObject({ baseline: 104, latest: 106 });
  });

  it('drops the reference line for a stale run of a running session', () => {
    expect(
      resolveStockSimpleChartPreviousClose({
        isPreviousDaySession: true,
        marketSession: 'REGULAR',
        priceMode: 'share',
        session: 'regular',
        stockDetail,
      }),
    ).toBeUndefined();
  });

  it('has none for ranges and the token price', () => {
    expect(
      resolveStockSimpleChartHeadlinePreviousClose({
        priceMode: 'share',
        stockDetail,
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartHeadlinePreviousClose({
        priceMode: 'token',
        session: 'regular',
        stockDetail,
      }),
    ).toBeUndefined();
  });
});

describe('a share listing without sessions', () => {
  const stockDetail = { previousClose: '400' };

  it('reads only US listings as having sessions', () => {
    expect(hasStockSimpleChartSessions({ tags: ['US'] })).toBe(true);
    expect(hasStockSimpleChartSessions({ tags: ['HK'] })).toBe(false);
    expect(hasStockSimpleChartSessions({})).toBe(false);
    expect(hasStockSimpleChartSessions(undefined)).toBe(false);
  });

  it('frames 1H and 1D with the previous close, as before sessions', () => {
    for (const range of ['1H', '1D'] as const) {
      expect(
        resolveStockSimpleChartPreviousClose({
          priceMode: 'share',
          range,
          sessionsSupported: false,
          stockDetail,
        }),
      ).toBe(400);
    }
    expect(
      resolveStockSimpleChartPreviousClose({
        priceMode: 'share',
        range: '1W',
        sessionsSupported: false,
        stockDetail,
      }),
    ).toBeUndefined();
  });

  it('measures its 1D from the previous close and reads it as today', () => {
    const change = resolveStockSimpleChartRangeChange({
      isTradingDay: true,
      points: [
        [100, 410],
        [200, 404],
      ],
      previousClose: 400,
      priceMode: 'share',
      range: '1D',
      sharePrice: '404',
    });
    expect(change).toEqual({
      priceMode: 'share',
      range: '1D',
      isTradingDay: true,
      baseline: 400,
      latest: 404,
    });
  });

  it('keys its 1D apart from the rolling 1D', () => {
    const scope = {
      networkId: '',
      priceMode: 'share' as const,
      range: '1D' as const,
      stockId: 'TCENT',
      tokenAddress: '',
    };
    expect(
      buildStockSimpleChartScopeKey({ ...scope, sessionsSupported: false }),
    ).not.toBe(buildStockSimpleChartScopeKey(scope));
  });
});

describe('resolveStockSimpleChartTrend', () => {
  const rising: IMarketTokenChart = [
    [100, 347.65],
    [200, 349.13],
  ];
  const falling: IMarketTokenChart = [
    [100, 350],
    [200, 348],
  ];
  const down = {
    priceMode: 'share',
    range: '1D',
    baseline: 10,
    latest: 9,
  } as const;
  const up = {
    priceMode: 'share',
    range: '1D',
    baseline: 10,
    latest: 11,
  } as const;

  it('follows the range move while the series belongs to it', () => {
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: false,
        points: rising,
        rangeChange: down,
      }),
    ).toBe('down');
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: false,
        points: falling,
        rangeChange: up,
      }),
    ).toBe('up');
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: false,
        points: falling,
      }),
    ).toBe('up');
  });

  it("ends on the line's own last point against a drawn previous close", () => {
    // Pre-market finished at 105 above a 100 close while the live quote is 95.
    const finishedPreMarket: IMarketTokenChart = [
      [100, 101],
      [200, 105],
    ];
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: false,
        points: finishedPreMarket,
        previousClose: 100,
        rangeChange: { ...down, baseline: 100, latest: 95 },
      }),
    ).toBe('up');
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: false,
        points: [
          [100, 101],
          [200, 99],
        ],
        previousClose: 100,
        rangeChange: up,
      }),
    ).toBe('down');
  });

  it('follows the drawn series for a session from the previous day', () => {
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: true,
        points: rising,
        rangeChange: down,
      }),
    ).toBe('up');
    expect(
      resolveStockSimpleChartTrend({
        isPreviousDaySession: true,
        points: falling,
        rangeChange: up,
      }),
    ).toBe('down');
    expect(
      resolveStockSimpleChartTrend({ isPreviousDaySession: true, points: [] }),
    ).toBe('up');
  });
});

describe('resolveStockSimpleChartRangeChange', () => {
  const points: IMarketTokenChart = [
    [100, 10],
    [200, 12],
    [300, 9],
  ];

  it('measures from the first point of the range', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        priceMode: 'token',
        range: '1W',
      }),
    ).toEqual({ priceMode: 'token', range: '1W', baseline: 10, latest: 9 });
  });

  it.each(['preMarket', 'regular', 'postMarket', 'fullHours'] as const)(
    'measures a share %s session from the previous close',
    (session) => {
      expect(
        resolveStockSimpleChartRangeChange({
          points,
          previousClose: 8,
          priceMode: 'share',
          range: '1D',
          session,
          sharePrice: '11',
        }),
      ).toEqual({
        priceMode: 'share',
        range: '1D',
        session,
        baseline: 8,
        latest: 11,
      });
    },
  );

  it('measures the rolling share 1D from its first point', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        previousClose: 8,
        priceMode: 'share',
        range: '1D',
        sharePrice: '11',
      }),
    ).toEqual({ priceMode: 'share', range: '1D', baseline: 10, latest: 11 });
  });

  it('ignores a session on the token price', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        previousClose: 8,
        priceMode: 'token',
        range: '1D',
        session: 'regular',
      }),
    ).toEqual({ priceMode: 'token', range: '1D', baseline: 10, latest: 9 });
  });

  it('keeps the first point for share 1H and for token 1D', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        previousClose: 8,
        priceMode: 'share',
        range: '1H',
        sharePrice: '9',
      })?.baseline,
    ).toBe(10);
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        previousClose: 8,
        priceMode: 'token',
        range: '1D',
      })?.baseline,
    ).toBe(10);
  });

  it('falls back to the first point when the share has no previous close', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points,
        priceMode: 'share',
        range: '1D',
        session: 'fullHours',
        sharePrice: '9',
      })?.baseline,
    ).toBe(10);
  });

  it('reports nothing without a usable series', () => {
    expect(
      resolveStockSimpleChartRangeChange({
        points: [],
        priceMode: 'token',
        range: '1D',
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartRangeChange({
        points: [
          [100, 0],
          [200, 1],
        ],
        priceMode: 'token',
        range: '1D',
      }),
    ).toBeUndefined();
  });

  it('reads a flat range as up', () => {
    expect(
      isStockSimpleChartRangeUp({
        priceMode: 'token',
        range: '1D',
        baseline: 5,
        latest: 5,
      }),
    ).toBe(true);
    expect(
      isStockSimpleChartRangeUp({
        priceMode: 'token',
        range: '1D',
        baseline: 5,
        latest: 4,
      }),
    ).toBe(false);
  });
});

describe('isStockSimpleChartRangeLive', () => {
  it.each([
    // Regular hours: the feed's last closed bucket trails the clock.
    ['1D', 'REGULAR', '2026-12-21T19:04:00Z', '2026-12-21T19:06:11Z', true],
    ['1W', 'REGULAR', '2026-12-21T18:30:00Z', '2026-12-21T19:06:11Z', true],
    ['1M', 'REGULAR', '2026-12-21T17:00:00Z', '2026-12-21T19:06:11Z', true],
    // Today's daily bucket is stamped with the coming close.
    ['1Y', 'REGULAR', '2026-12-21T21:00:00Z', '2026-12-21T19:06:11Z', true],
    ['5Y', 'REGULAR', '2026-12-21T21:00:00Z', '2026-12-21T19:06:11Z', true],
    [
      '1Y',
      'POST_MARKET',
      '2026-12-21T21:00:00Z',
      '2026-12-21T21:06:00Z',
      false,
    ],
    // Only 1D has overnight buckets.
    ['1D', 'OVERNIGHT', '2026-12-22T02:42:00Z', '2026-12-22T02:45:03Z', true],
    ['1W', 'OVERNIGHT', '2026-12-22T00:45:00Z', '2026-12-22T02:01:00Z', false],
    ['1M', 'OVERNIGHT', '2026-12-22T00:00:00Z', '2026-12-22T02:01:00Z', false],
    // The feed stopped.
    ['1D', 'REGULAR', '2026-12-21T18:00:00Z', '2026-12-21T19:06:11Z', false],
    ['1W', 'REGULAR', '2026-12-21T18:00:00Z', '2026-12-21T19:06:11Z', false],
    ['1M', 'REGULAR', '2026-12-21T16:00:00Z', '2026-12-21T19:06:11Z', false],
  ] as const)(
    'reads %s in %s with a tail at %s as of %s as live: %s',
    (range, marketSession, tail, now, expected) => {
      expect(
        isStockSimpleChartRangeLive({
          loadedAt: Date.parse(now),
          marketSession,
          nowSeconds: Date.parse(now) / 1000,
          points: [[Date.parse(tail) / 1000, 141]],
          priceMode: 'share',
          range,
          sessionsSupported: true,
        }),
      ).toBe(expected);
    },
  );

  it('leaves sessions, tokens and empty series to their own rules', () => {
    const live = {
      nowSeconds: 1_800_000_060,
      points: [[1_800_000_000, 141]] as [number, number][],
      priceMode: 'share' as const,
      range: '1D' as const,
      sessionsSupported: true,
    };
    expect(isStockSimpleChartRangeLive(live)).toBe(true);
    expect(isStockSimpleChartRangeLive({ ...live, session: 'regular' })).toBe(
      false,
    );
    expect(isStockSimpleChartRangeLive({ ...live, priceMode: 'token' })).toBe(
      false,
    );
    expect(isStockSimpleChartRangeLive({ ...live, points: [] })).toBe(false);
  });

  it.each([
    ['1Y', 19 * 60, true],
    ['1Y', 21 * 60, false],
    ['5Y', 19 * 60, true],
    ['5Y', 4 * 60 * 60, false],
    ['1Y', undefined, false],
  ] as const)(
    'stops reading %s as live once its series is %s seconds old: %s',
    (range, ageSeconds, expected) => {
      const now = Date.parse('2026-12-21T19:00:00Z');
      expect(
        isStockSimpleChartRangeLive({
          loadedAt:
            ageSeconds === undefined ? undefined : now - ageSeconds * 1000,
          marketSession: 'REGULAR',
          nowSeconds: now / 1000,
          points: [[Date.parse('2026-12-21T21:00:00Z') / 1000, 141]],
          priceMode: 'share',
          range,
          sessionsSupported: true,
        }),
      ).toBe(expected);
    },
  );
});

describe('isStockSimpleChartListingPaused', () => {
  const lunch = {
    nowSeconds: Date.parse('2026-12-22T04:39:39Z') / 1000,
    priceMode: 'share' as const,
    priceUpdatedAt: '2026-12-22T03:58:00.009Z',
    sessionsSupported: false,
  };

  it('reads a quote that stopped moving as a pause outside the US', () => {
    expect(isStockSimpleChartListingPaused(lunch)).toBe(true);
    expect(
      isStockSimpleChartListingPaused({
        ...lunch,
        nowSeconds: Date.parse('2026-12-22T04:03:00Z') / 1000,
      }),
    ).toBe(false);
    expect(
      isStockSimpleChartListingPaused({ ...lunch, priceUpdatedAt: undefined }),
    ).toBe(true);
  });

  it('leaves US listings and tokens to their own status', () => {
    expect(
      isStockSimpleChartListingPaused({ ...lunch, sessionsSupported: true }),
    ).toBe(false);
    expect(
      isStockSimpleChartListingPaused({ ...lunch, priceMode: 'token' }),
    ).toBe(false);
  });
});

describe('applyStockSimpleChartClosingPrice', () => {
  const close = Date.parse('2026-12-21T21:00:00Z') / 1000;
  const input = {
    livePrice: '141.44',
    points: [
      [close - 86_400, 140],
      [close, 141.2],
    ] as IMarketTokenChart,
    priceMode: 'share' as const,
    priceUpdatedAt: '2026-12-21T21:00:00.009Z',
    range: '1Y' as const,
  };

  it('replaces the price of the bucket the quote closes', () => {
    expect(applyStockSimpleChartClosingPrice(input)).toEqual([
      [close - 86_400, 140],
      [close, 141.44],
    ]);
  });

  it.each([
    ['an earlier quote', { priceUpdatedAt: '2026-12-21T20:58:00Z' }],
    ['a later quote', { priceUpdatedAt: '2026-12-22T09:05:00Z' }],
    ['no quote time', { priceUpdatedAt: undefined }],
    ['no price', { livePrice: undefined }],
    ['an intraday range', { range: '1D' }],
    ['the token price', { priceMode: 'token' }],
    ['the same price', { livePrice: '141.2' }],
  ] as const)('leaves the line alone for %s', (_name, override) => {
    expect(applyStockSimpleChartClosingPrice({ ...input, ...override })).toBe(
      input.points,
    );
  });
});

describe('resolveStockSimpleChartPulseLastPoint', () => {
  it('always pulses crypto, which trades around the clock', () => {
    expect(resolveStockSimpleChartPulseLastPoint({})).toBe(true);
    expect(
      resolveStockSimpleChartPulseLastPoint({
        stockDetail: null,
        tokenStock: null,
      }),
    ).toBe(true);
  });

  it('pulses a stock only while its market is open', () => {
    expect(
      resolveStockSimpleChartPulseLastPoint({
        stockId: 'AAPL',
        stockDetail: { marketStatus: { isOpen: true } },
      }),
    ).toBe(true);
    expect(
      resolveStockSimpleChartPulseLastPoint({
        stockId: 'AAPL',
        stockDetail: { marketStatus: { isOpen: false } },
      }),
    ).toBe(false);
    expect(resolveStockSimpleChartPulseLastPoint({ stockId: 'AAPL' })).toBe(
      false,
    );
    expect(
      resolveStockSimpleChartPulseLastPoint({ tokenStock: { isOpen: true } }),
    ).toBe(true);
    expect(
      resolveStockSimpleChartPulseLastPoint({ tokenStock: { isOpen: false } }),
    ).toBe(false);
  });
});

describe('resolveStockSimpleChartLivePrice', () => {
  it('uses the same quote the title reads in each price mode', () => {
    expect(
      resolveStockSimpleChartLivePrice({
        priceMode: 'token',
        stockDetail: { price: '334.76' },
        tokenDetail: { price: '332.41' },
      }),
    ).toBe('332.41');
    expect(
      resolveStockSimpleChartLivePrice({
        priceMode: 'share',
        stockDetail: { price: '334.76' },
        tokenDetail: { price: '332.41' },
      }),
    ).toBe('334.76');
  });
});

describe('resolveStockSimpleChartBucketSeconds', () => {
  it('uses the 5m asset buckets shown on an AAPL 1H simple chart', () => {
    expect(
      resolveStockSimpleChartBucketSeconds({
        marketAssetId: 'aapl',
        priceMode: 'token',
        range: '1H',
      }),
    ).toBe(5 * 60);
  });

  it('leaves share and All-range CoinGecko series without a fixed bucket', () => {
    expect(
      resolveStockSimpleChartBucketSeconds({
        priceMode: 'share',
        range: '1H',
      }),
    ).toBeUndefined();
    expect(
      resolveStockSimpleChartBucketSeconds({
        priceMode: 'token',
        range: 'All',
      }),
    ).toBeUndefined();
  });
});

describe('shouldMergeStockSimpleChartLivePrice', () => {
  const points: IMarketTokenChart = [
    [Date.parse('2026-11-12T00:59:00Z') / 1000, 158.8],
  ];

  it.each([
    ['2026-11-11T21:00:00Z', false],
    ['2026-11-12T00:58:59Z', false],
    ['2026-11-12T00:59:00Z', true],
    ['2026-11-12T00:59:30Z', true],
    [undefined, false],
    ['invalid', false],
  ] as const)(
    'only merges a Share quote at or after the last bucket start (%s)',
    (priceUpdatedAt, expected) => {
      expect(
        shouldMergeStockSimpleChartLivePrice({
          range: '1D',
          points,
          priceMode: 'share',
          priceUpdatedAt,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    // After the close the quote is the daily bucket's own price.
    ['1Y', '2026-12-21T21:00:00.000Z', false],
    ['5Y', '2026-12-21T21:00:00.000Z', false],
    // Quotes can carry stray milliseconds.
    ['1Y', '2026-12-21T21:00:00.009Z', false],
    // A new trade, e.g. in the next pre-market, moves past it.
    ['1Y', '2026-12-22T09:05:00.000Z', true],
    ['5Y', '2026-12-22T09:05:00.000Z', true],
  ] as const)(
    'merges a Share quote into the daily %s line only past its close (%s)',
    (range, priceUpdatedAt, expected) => {
      expect(
        shouldMergeStockSimpleChartLivePrice({
          points: [[Date.parse('2026-12-21T21:00:00Z') / 1000, 141.44]],
          priceMode: 'share',
          priceUpdatedAt,
          range,
        }),
      ).toBe(expected);
    },
  );

  it.each([
    ['preMarket', 'PRE_MARKET', true],
    ['preMarket', 'REGULAR', false],
    ['regular', 'REGULAR', true],
    ['regular', 'POST_MARKET', false],
    ['postMarket', 'POST_MARKET', true],
    ['postMarket', 'CLOSED', false],
    ['regular', undefined, false],
    // Full hours follows the quote timestamp alone.
    ['fullHours', 'OVERNIGHT', true],
    ['fullHours', undefined, true],
  ] as const)(
    'pins the quote to the %s session only while the market is %s',
    (session, marketSession, expected) => {
      expect(
        shouldMergeStockSimpleChartLivePrice({
          range: '1D',
          marketSession,
          points,
          priceMode: 'share',
          priceUpdatedAt: '2026-11-12T00:59:30Z',
          session,
        }),
      ).toBe(expected);
    },
  );

  it('keeps Token live merging independent of the share quote timestamp', () => {
    expect(
      shouldMergeStockSimpleChartLivePrice({
        range: '1D',
        points,
        priceMode: 'token',
        priceUpdatedAt: '2026-11-11T21:00:00Z',
      }),
    ).toBe(true);
  });
});

describe('mergeStockSimpleChartLivePrice', () => {
  const fiveMinutes = 5 * 60;
  const closedBucket = 1_725_000_000;
  const openBucket = closedBucket + fiveMinutes;
  const nowSeconds = openBucket + 120;
  const points: IMarketTokenChart = [
    [closedBucket, 331.2],
    [openBucket, 334.76],
  ];

  it('drops the open 5m cutoff and appends one live point at now', () => {
    expect(
      mergeStockSimpleChartLivePrice({
        intervalSeconds: fiveMinutes,
        livePrice: '332.41',
        nowSeconds,
        points,
      }),
    ).toEqual([
      [closedBucket, 331.2],
      [nowSeconds, 332.41],
    ]);
  });

  it('does not rewrite a closed 5m cutoff', () => {
    const closedPoints: IMarketTokenChart = [
      [closedBucket - fiveMinutes, 330],
      [closedBucket, 334.76],
    ];
    const now = closedBucket + fiveMinutes + 30;

    expect(
      mergeStockSimpleChartLivePrice({
        intervalSeconds: fiveMinutes,
        livePrice: '332.41',
        nowSeconds: now,
        points: closedPoints,
      }),
    ).toEqual([
      [closedBucket - fiveMinutes, 330],
      [closedBucket, 334.76],
      [now, 332.41],
    ]);
  });

  it('still pins a stale last-session 1H series to the title quote', () => {
    const now = closedBucket + 8 * 60 * 60;
    expect(
      mergeStockSimpleChartLivePrice({
        intervalSeconds: fiveMinutes,
        livePrice: '332.41',
        nowSeconds: now,
        points: [[closedBucket, 334.76]],
      }),
    ).toEqual([
      [closedBucket, 334.76],
      [now, 332.41],
    ]);
  });

  it('drops a clock-ahead last bar and appends the live point at now', () => {
    expect(
      mergeStockSimpleChartLivePrice({
        intervalSeconds: 60,
        livePrice: '0.0000653',
        nowSeconds: closedBucket,
        points: [
          [closedBucket - 60, 0.000_064_5],
          [closedBucket + 60, 0.000_064_59],
        ],
      }),
    ).toEqual([
      [closedBucket - 60, 0.000_064_5],
      [closedBucket, 0.000_065_3],
    ]);
  });

  it('drops every clock-ahead tail bar, not just the last one', () => {
    expect(
      mergeStockSimpleChartLivePrice({
        intervalSeconds: 60,
        livePrice: '0.0000653',
        nowSeconds: closedBucket,
        points: [
          [closedBucket - 120, 0.000_064_4],
          [closedBucket - 60, 0.000_064_5],
          [closedBucket + 60, 0.000_064_59],
          [closedBucket + 120, 0.000_064_6],
          [closedBucket + 180, 0.000_064_7],
        ],
      }),
    ).toEqual([
      [closedBucket - 120, 0.000_064_4],
      [closedBucket - 60, 0.000_064_5],
      [closedBucket, 0.000_065_3],
    ]);
  });

  it('appends a live point on All-range series without a bucket width', () => {
    expect(
      mergeStockSimpleChartLivePrice({
        livePrice: '332.41',
        nowSeconds: closedBucket + 60,
        points: [[closedBucket, 334.76]],
      }),
    ).toEqual([
      [closedBucket, 334.76],
      [closedBucket + 60, 332.41],
    ]);
  });

  it('leaves empty or invalid live quotes untouched', () => {
    expect(
      mergeStockSimpleChartLivePrice({
        livePrice: '332.41',
        nowSeconds,
        points: [],
      }),
    ).toEqual([]);
    expect(
      mergeStockSimpleChartLivePrice({
        livePrice: 'n/a',
        nowSeconds,
        points,
      }),
    ).toBe(points);
  });
});

describe('resolveStockSimpleChartDisplayPoints', () => {
  const mondayPreMarketNow = Date.parse('2026-09-21T08:18:00Z') / 1000;
  const mondayPreMarketOpen = Date.parse('2026-09-21T08:05:00Z') / 1000;

  it('pins the live quote to the history already filtered by the backend', () => {
    expect(
      resolveStockSimpleChartDisplayPoints({
        livePrice: '223.58',
        nowSeconds: mondayPreMarketNow,
        points: [[mondayPreMarketOpen, 223.1]],
      }),
    ).toEqual([
      [mondayPreMarketOpen, 223.1],
      [mondayPreMarketNow, 223.58],
    ]);
  });

  it('keeps last-session history until a live quote exists', () => {
    const points: IMarketTokenChart = [
      [Date.parse('2026-09-18T20:00:00Z') / 1000, 222],
    ];
    expect(
      resolveStockSimpleChartDisplayPoints({
        livePrice: undefined,
        nowSeconds: mondayPreMarketNow,
        points,
      }),
    ).toBe(points);
  });
});

describe('shouldStoreStockSimpleChartSeries', () => {
  const baseParams = {
    currentScopeKey: 'token|1D|evm--1|0xabc|||',
    requestScopeKey: 'token|1D|evm--1|0xabc|||',
    requestSeq: 2,
    storedSeq: 1,
  };

  it('stores a newer response for the current scope', () => {
    expect(shouldStoreStockSimpleChartSeries(baseParams)).toBe(true);
  });

  it('stores the first response of a session', () => {
    expect(
      shouldStoreStockSimpleChartSeries({
        ...baseParams,
        requestSeq: 1,
        storedSeq: undefined,
      }),
    ).toBe(true);
  });

  // Two refreshes of one scope can overlap and answer out of order; the older
  // one must not restore its series over the newer one.
  it('drops a response overtaken by a later request', () => {
    expect(
      shouldStoreStockSimpleChartSeries({
        ...baseParams,
        requestSeq: 2,
        storedSeq: 3,
      }),
    ).toBe(false);
  });

  it('drops a response whose scope the user has left', () => {
    expect(
      shouldStoreStockSimpleChartSeries({
        ...baseParams,
        currentScopeKey: 'token|1W|evm--1|0xabc|||',
      }),
    ).toBe(false);
  });
});

describe('resolveStockSimpleChartMinRefreshMs', () => {
  it('refetches fine-bucket ranges more often than coarse ones', () => {
    const oneHour = resolveStockSimpleChartMinRefreshMs({ range: '1H' });
    const oneYear = resolveStockSimpleChartMinRefreshMs({ range: '1Y' });
    expect(oneHour).toBeLessThan(oneYear);
  });

  it('keeps every range on a positive floor', () => {
    for (const range of TOKEN_SIMPLE_CHART_RANGES) {
      expect(resolveStockSimpleChartMinRefreshMs({ range })).toBeGreaterThan(0);
    }
  });

  // A per-range pollingInterval would make usePromiseResult withhold the
  // dependency-triggered run for the full new duration on every range switch.
  it('paces ranges without varying the polling interval', () => {
    expect(STOCK_SIMPLE_CHART_POLLING_MS).toBeGreaterThan(0);
    const floors = TOKEN_SIMPLE_CHART_RANGES.map((range) =>
      resolveStockSimpleChartMinRefreshMs({ range }),
    );
    expect(Math.min(...floors)).toBeGreaterThanOrEqual(
      STOCK_SIMPLE_CHART_POLLING_MS,
    );
  });
});

describe('buildStockSimpleChartScopeKey', () => {
  const baseScope = {
    networkId: 'evm--4663',
    priceMode: 'token' as const,
    range: '1D' as const,
    tokenAddress: '0xabc',
  };

  it('matches itself for an unchanged scope', () => {
    expect(buildStockSimpleChartScopeKey(baseScope)).toBe(
      buildStockSimpleChartScopeKey(baseScope),
    );
  });

  it('separates a different range, token, network or price mode', () => {
    const key = buildStockSimpleChartScopeKey(baseScope);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, range: '1W' }),
    ).not.toBe(key);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, tokenAddress: '0xdef' }),
    ).not.toBe(key);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, networkId: 'evm--56' }),
    ).not.toBe(key);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, priceMode: 'share' }),
    ).not.toBe(key);
  });

  it('separates a session from the rolling range and from other sessions', () => {
    const shareScope = { ...baseScope, priceMode: 'share' as const };
    const rollingKey = buildStockSimpleChartScopeKey(shareScope);
    const fullHoursKey = buildStockSimpleChartScopeKey({
      ...shareScope,
      session: 'fullHours',
    });
    expect(fullHoursKey).not.toBe(rollingKey);
    expect(
      buildStockSimpleChartScopeKey({ ...shareScope, session: 'regular' }),
    ).not.toBe(fullHoursKey);
  });

  it('separates series that only differ by their upstream id', () => {
    const key = buildStockSimpleChartScopeKey(baseScope);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, stockId: 'AAPL' }),
    ).not.toBe(key);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, marketAssetId: 'bitcoin' }),
    ).not.toBe(key);
    expect(
      buildStockSimpleChartScopeKey({ ...baseScope, coinGeckoId: 'bitcoin' }),
    ).not.toBe(key);
  });
});

describe('shouldEndStockSimpleChartOnLatestTrade', () => {
  const points: [number, number][] = [
    [1000, 141],
    [2000, 141.44],
  ];

  it('carries a range on to a newer overnight trade', () => {
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        marketSession: 'OVERNIGHT',
        nowSeconds: 30_000,
        points,
        range: '1W',
        tradedAt: 30_000,
      }),
    ).toBe(true);
    expect(
      resolveStockSimpleChartDisplayPoints({
        livePrice: '136.64',
        nowSeconds: 30_000,
        points,
      }).at(-1),
    ).toEqual([30_000, 136.64]);
  });

  it('keeps a session that is over on its own last bucket', () => {
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        marketSession: 'OVERNIGHT',
        nowSeconds: 30_000,
        points,
        range: '1D',
        session: 'postMarket',
        tradedAt: 30_000,
      }),
    ).toBe(false);
  });

  it('takes only its own trades into a single session', () => {
    const args = {
      marketSession: 'PRE_MARKET',
      nowSeconds: 30_000,
      points,
      range: '1D' as const,
      session: 'preMarket' as const,
      tradedAt: 30_000,
    };
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        ...args,
        tradeSession: 'overnight',
      }),
    ).toBe(false);
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        ...args,
        tradeSession: 'preMarket',
      }),
    ).toBe(true);
  });

  it('keeps a new day off full hours still showing the day before', () => {
    const args = {
      isSessionSeriesCurrent: false,
      marketSession: 'OVERNIGHT',
      nowSeconds: 30_000,
      points,
      range: '1D' as const,
      tradedAt: 30_000,
      tradeSession: 'overnight',
    };
    expect(
      shouldEndStockSimpleChartOnLatestTrade({ ...args, session: 'fullHours' }),
    ).toBe(false);
    // The rolling day runs across both, and a closed market has no new day.
    expect(shouldEndStockSimpleChartOnLatestTrade(args)).toBe(true);
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        ...args,
        marketSession: 'CLOSED',
        session: 'fullHours',
      }),
    ).toBe(true);
  });

  it('keeps a bucket newer than the trade', () => {
    const args = {
      marketSession: 'OVERNIGHT',
      nowSeconds: 30_000,
      points,
      range: '1D' as const,
    };
    expect(
      shouldEndStockSimpleChartOnLatestTrade({ ...args, tradedAt: 1940 }),
    ).toBe(false);
    expect(
      shouldEndStockSimpleChartOnLatestTrade({ ...args, tradedAt: 2060 }),
    ).toBe(true);
  });

  it('drops a trade the line has clearly outrun, but not for a daily bucket stamped ahead', () => {
    // The last bucket is today's, stamped with a close that is still ahead.
    const args = {
      marketSession: 'PRE_MARKET',
      nowSeconds: 1700,
      points,
      tradedAt: 1600,
    };
    expect(
      shouldEndStockSimpleChartOnLatestTrade({ ...args, range: '1D' }),
    ).toBe(false);
    expect(
      shouldEndStockSimpleChartOnLatestTrade({ ...args, range: '1Y' }),
    ).toBe(true);
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        ...args,
        range: '1Y',
        tradedAt: undefined,
      }),
    ).toBe(false);
  });

  it('keeps a closed daily bucket newer than a trade the title still holds', () => {
    // The title's feeds lag: its newest trade is Friday's post-market, while
    // the daily series already holds Monday's close.
    const friday = 1_000_000;
    const monday = friday + 3 * 86_400;
    const args = {
      marketSession: 'OVERNIGHT',
      nowSeconds: monday + 3600,
      points: [
        [friday, 100],
        [monday, 110],
      ] as [number, number][],
      range: '1Y' as const,
      tradedAt: friday + 1800,
    };
    expect(shouldEndStockSimpleChartOnLatestTrade(args)).toBe(false);
    // A trade made since that close still ends the line.
    expect(
      shouldEndStockSimpleChartOnLatestTrade({
        ...args,
        tradedAt: monday + 1800,
      }),
    ).toBe(true);
  });
});
