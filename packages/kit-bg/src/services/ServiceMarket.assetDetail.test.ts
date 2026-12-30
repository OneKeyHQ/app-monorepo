import axios, { AxiosError } from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import ServiceMarket from './ServiceMarket';
import ServiceMarketV2 from './ServiceMarketV2';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {
    getClient = jest.fn();

    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

const createService = () => {
  const client = axios.create();
  const get = jest.spyOn(client, 'get');
  const service = new ServiceMarket({ backgroundApi: {} });
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, get };
};

it('opts only background prefetch into silent request handling', async () => {
  const { service, get } = createService();
  const data = { asset: { symbol: 'BTC' } };
  get.mockResolvedValue({ data: { code: 0, data } });
  await expect(
    service.fetchMarketAssetDetail({
      assetId: 'bitcoin',
      autoHandleError: false,
    }),
  ).resolves.toBe(data);
  expect(get).toHaveBeenLastCalledWith(
    '/utility/v1/market/asset/detail',
    expect.objectContaining({ autoHandleError: false }),
  );
  const { service: normalService, get: normalGet } = createService();
  normalGet.mockResolvedValue({ data: { code: 0, data } });
  await normalService.fetchMarketAssetDetail({ assetId: 'bitcoin' });
  expect(normalGet).toHaveBeenLastCalledWith(
    '/utility/v1/market/asset/detail',
    {
      params: { assetId: 'bitcoin', variantId: undefined, currency: 'usd' },
    },
  );
});

describe('market asset detail reuse', () => {
  const detail = {
    asset: { symbol: 'BTC' },
    selectedVariant: { variantId: 'btc-native' },
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('merges concurrent lookups, reuses selectedVariant, and expires by TTL', async () => {
    jest.useFakeTimers();
    const { service, get } = createService();
    let resolveFirst: (v: {
      data: { code: number; data: typeof detail };
    }) => void = () => {};
    const pending = new Promise<{
      data: { code: number; data: typeof detail };
    }>((resolve) => {
      resolveFirst = resolve;
    });
    get
      .mockReturnValueOnce(pending)
      .mockResolvedValue({ data: { code: 0, data: detail } });

    const req1 = service.fetchMarketAssetDetail({ assetId: 'btc' });
    const req2 = service.fetchMarketAssetDetail({ assetId: 'btc' });
    resolveFirst({ data: { code: 0, data: detail } });
    await expect(Promise.all([req1, req2])).resolves.toEqual([detail, detail]);

    await expect(
      service.fetchMarketAssetDetail({
        assetId: 'btc',
        variantId: 'btc-native',
      }),
    ).resolves.toBe(detail);
    expect(get).toHaveBeenCalledTimes(1);

    await service.fetchMarketAssetDetail({
      assetId: 'btc',
      variantId: 'btc-wrapped',
    });
    await service.fetchMarketAssetDetail({ assetId: 'btc', currency: 'eur' });
    jest.advanceTimersByTime(3000);
    await service.fetchMarketAssetDetail({ assetId: 'btc' });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('never caches failed or invalid responses', async () => {
    const { service, get } = createService();
    get
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: { code: 0, data: null } })
      .mockResolvedValueOnce({ data: { code: 0, data: null } })
      .mockResolvedValueOnce({ data: { code: 123, data: detail } })
      .mockResolvedValueOnce({ data: { code: 123, data: detail } });

    await expect(
      service.fetchMarketAssetDetail({ assetId: 'btc' }),
    ).rejects.toThrow('offline');
    await expect(
      service.fetchMarketAssetDetail({ assetId: 'btc' }),
    ).resolves.toBeNull();
    await expect(
      service.fetchMarketAssetDetail({
        assetId: 'btc',
        autoHandleError: false,
      }),
    ).rejects.toMatchObject({ autoToast: false });
    await expect(
      service.fetchMarketAssetDetail({ assetId: 'btc' }),
    ).resolves.toBe(detail);
    await expect(
      service.fetchMarketAssetDetail({
        assetId: 'btc',
        autoHandleError: false,
      }),
    ).rejects.toMatchObject({ autoToast: false });
    expect(get).toHaveBeenCalledTimes(5);
  });
});

it('requests a token chart without the error toast only when asked to', async () => {
  const { service, get } = createService();
  get.mockResolvedValue({ data: { code: 0, data: [[1, 2]] } });
  await service.fetchTokenChart('dogecoin', '1', { autoHandleError: false });
  expect(get).toHaveBeenLastCalledWith(
    '/utility/v1/market/token/chart',
    expect.objectContaining({ autoHandleError: false }),
  );
  await service.fetchTokenChart('dogecoin', '1');
  expect(get.mock.lastCall?.[1]).not.toHaveProperty('autoHandleError');
});

it('drops the toast of an HTTP 403 only for a silent candle request', async () => {
  const { service, get } = createService();
  const market = new ServiceMarketV2({ backgroundApi: {} });
  jest
    .spyOn(market, 'getClient')
    .mockImplementation((name) => service.getClient(name));
  // The interceptor asks for this toast whatever autoHandleError says.
  get.mockImplementation(async () => {
    throw new OneKeyServerApiError({
      autoToast: true,
      code: 403,
      httpStatusCode: 403,
      message: '403 Forbidden',
    });
  });
  const candles = {
    autoHandleError: false,
    networkId: 'evm--1',
    tokenAddress: '0xabc',
  };

  await expect(
    market.fetchMarketTokenKline({ ...candles, autoToast: false }),
  ).rejects.toMatchObject({ autoToast: false });
  await expect(market.fetchMarketTokenKline(candles)).rejects.toMatchObject({
    autoToast: true,
  });
  await expect(
    service.fetchTokenChart('dogecoin', '1', { autoHandleError: false }),
  ).rejects.toMatchObject({ autoToast: false });
  await expect(service.fetchTokenChart('dogecoin', '1')).rejects.toMatchObject({
    autoToast: true,
  });
});

it.each([
  { code: 123, data: { asset: { symbol: 'BTC' } } },
  { code: 0, data: null },
])(
  'keeps invalid prefetch responses retryable without a toast',
  async (data) => {
    const { service, get } = createService();
    get.mockResolvedValue({ data });
    await expect(
      service.fetchMarketAssetDetail({
        assetId: 'bitcoin',
        autoHandleError: false,
      }),
    ).rejects.toMatchObject({ autoToast: false });
  },
);

it('silences prefetch request errors before they cross the background proxy', async () => {
  const { service, get } = createService();
  const error = Object.assign(new Error('offline'), { autoToast: true });
  get.mockRejectedValue(error);
  await expect(
    service.fetchMarketAssetDetail({
      assetId: 'bitcoin',
      autoHandleError: false,
    }),
  ).rejects.toMatchObject({ autoToast: false });
});

it('preserves normal callers error handling', async () => {
  const { service, get } = createService();
  const error = Object.assign(new Error('offline'), { autoToast: true });
  get.mockRejectedValue(error);
  await expect(
    service.fetchMarketAssetDetail({ assetId: 'bitcoin' }),
  ).rejects.toMatchObject({ autoToast: true });
});

describe('listing watchlist quote timeout recovery', () => {
  const identity = { assetId: 'btc' };
  const detail = { asset: { symbol: 'BTC' }, market: { price: '50000' } };
  const timeoutError = () => new AxiosError('Timed out', AxiosError.ETIMEDOUT);

  beforeEach(() => {
    jest.replaceProperty(platformEnv, 'isNativeIOS', true);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('shares a single retry between a prefetch and overlapping watchlist batches', async () => {
    jest.useFakeTimers();
    const { service, get } = createService();
    get
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            setTimeout(() => reject(timeoutError()), 30_000);
          }),
      )
      .mockResolvedValueOnce({ data: { code: 0, data: detail } });
    const market = new ServiceMarketV2({
      backgroundApi: { serviceMarket: service },
    });

    const prefetch = market.fetchMarketListingWatchlistQuotes([identity]);
    await jest.advanceTimersByTimeAsync(20_000);
    expect(get).toHaveBeenCalledTimes(1);

    const results = Promise.all([
      prefetch,
      market.fetchMarketListingWatchlistQuotes([identity]),
      market.fetchMarketListingWatchlistQuotes([identity]),
    ]);
    await jest.advanceTimersByTimeAsync(10_000);

    await expect(results).resolves.toEqual(
      Array.from({ length: 3 }, () => [{ symbol: 'BTC', price: '50000' }]),
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0]?.[1]?.transitional?.clarifyTimeoutError).toBe(
      true,
    );
  });

  it('aborts the only retry at the deadline and keeps the missing slot', async () => {
    jest.useFakeTimers();
    const { service, get } = createService();
    get.mockRejectedValueOnce(timeoutError()).mockImplementationOnce(
      (_url, config) =>
        new Promise((_resolve, reject) => {
          config?.signal?.addEventListener?.('abort', () => {
            reject(new axios.CanceledError());
          });
        }),
    );
    const market = new ServiceMarketV2({
      backgroundApi: { serviceMarket: service },
    });

    const quotes = market.fetchMarketListingWatchlistQuotes([identity]);
    await jest.advanceTimersByTimeAsync(3000);

    await expect(quotes).resolves.toEqual([undefined]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1]?.[1]?.timeout).toBe(3000);
    expect(get.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  });

  it('does not retry an XHR abort', async () => {
    const { service, get } = createService();
    const error = new AxiosError('Request aborted', AxiosError.ECONNABORTED);
    get.mockRejectedValueOnce(error);

    await expect(
      service.fetchMarketAssetDetailForWatchlistQuote(identity.assetId),
    ).rejects.toBe(error);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('distinguishes confirmed 404 omissions from transport failures in quote results', async () => {
    const { service, get } = createService();
    get
      .mockResolvedValueOnce({ data: { code: 0, data: detail } })
      .mockRejectedValueOnce(
        new OneKeyServerApiError({
          autoToast: false,
          code: 404,
          httpStatusCode: 404,
          message: 'Not Found',
        }),
      )
      .mockRejectedValueOnce(new Error('offline'));
    const market = new ServiceMarketV2({
      backgroundApi: { serviceMarket: service },
    });

    await expect(
      market.fetchMarketListingWatchlistQuoteResults([
        { assetId: 'btc' },
        { assetId: 'delisted' },
        { assetId: 'flaky' },
      ]),
    ).resolves.toEqual([
      { quote: { symbol: 'BTC', price: '50000' }, failed: false },
      { quote: undefined, failed: false },
      { quote: undefined, failed: true },
    ]);
  });
});

it('pins compact modal quotes to USD without changing other callers currency', async () => {
  const { service, get } = createService();
  get.mockResolvedValue({
    data: { data: { stats: { currentPrice: '50000' } } },
  });
  await service.fetchMarketTokenDetail('bitcoin', true, 'usd');
  expect(get).toHaveBeenLastCalledWith('/utility/v1/market/detail', {
    params: { id: 'bitcoin', explorer_platforms: true },
    headers: { 'x-onekey-request-currency': 'usd' },
  });
  await service.fetchMarketTokenDetail('bitcoin');
  expect(get).toHaveBeenLastCalledWith('/utility/v1/market/detail', {
    params: { id: 'bitcoin', explorer_platforms: true },
  });
});
