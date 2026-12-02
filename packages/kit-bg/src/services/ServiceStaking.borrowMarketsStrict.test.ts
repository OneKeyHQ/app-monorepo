import axios, { AxiosHeaders } from 'axios';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

const market = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xabc',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};

function createHarness() {
  const service = new ServiceStaking({ backgroundApi: {} });
  const client = axios.create();
  const get = jest.spyOn(client, 'get');
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, get };
}

function httpResponse(data: unknown): AxiosResponse<unknown> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

describe('strict borrow markets service', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it('returns validated results without caching successive reads', async () => {
    const { service, get } = createHarness();
    get.mockResolvedValueOnce(
      httpResponse({ code: 0, data: { markets: [market] } }),
    );
    get.mockResolvedValueOnce(httpResponse({ code: 0, data: { markets: [] } }));
    expect(await service.getBorrowMarketsStrict()).toEqual([market]);
    expect(await service.getBorrowMarketsStrict()).toEqual([]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith('/earn/v1/borrow/markets');
  });

  it('rejects invalid and failed responses and retries on the next call', async () => {
    const { service, get } = createHarness();
    get.mockResolvedValueOnce(httpResponse({ data: {} }));
    get.mockRejectedValueOnce(new Error('offline'));
    get.mockResolvedValueOnce(
      httpResponse({ code: 0, data: { markets: [market] } }),
    );
    await expect(service.getBorrowMarketsStrict()).rejects.toThrow();
    await expect(service.getBorrowMarketsStrict()).rejects.toThrow('offline');
    await expect(service.getBorrowMarketsStrict()).resolves.toEqual([market]);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('retains the legacy missing-list fallback', async () => {
    const { service, get } = createHarness();
    get.mockResolvedValue(httpResponse({ data: {} }));
    await expect(service.getBorrowMarkets()).resolves.toEqual([]);
  });
});
