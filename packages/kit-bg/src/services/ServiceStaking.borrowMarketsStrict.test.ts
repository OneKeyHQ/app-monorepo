import axios, { AxiosHeaders } from 'axios';
import { omit } from 'lodash';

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

  it('keeps the other markets when one is malformed', async () => {
    const { service, get } = createHarness();
    const noLogo = omit(market, ['logoURI']);
    const other = { ...market, marketAddress: '0xdef' };
    get.mockResolvedValueOnce(
      httpResponse({
        code: 0,
        data: { markets: [{ ...market, provider: '' }, noLogo, other] },
      }),
    );
    await expect(service.getBorrowMarketsStrict()).resolves.toEqual([
      market,
      other,
    ]);
  });

  it('hands out reserves without their malformed asset rows', async () => {
    const { service, get } = createHarness();
    const text = (value: string) => ({ text: value });
    const row = (symbol: string) => ({
      reserveAddress: `0x${symbol}`,
      token: { symbol },
      walletBalance: { title: text('1e-8'), description: text('$0.00') },
    });
    const reserves = {
      overview: { netWorth: text('$0'), netApy: text('0%') },
      supplied: {
        suppliedBalance: { title: text('$0') },
        suppliedApy: { title: text('0%') },
        assets: [],
      },
      borrowed: {
        borrowedBalance: { title: text('$0') },
        borrowedApy: { title: text('0%') },
        assets: [],
      },
      supply: { assets: [row('usdc'), { reserveAddress: '0xdai' }] },
      borrow: { assets: [] },
    };
    get.mockResolvedValueOnce(httpResponse({ code: 0, data: reserves }));
    await expect(
      service.getBorrowReserves({
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: '0xabc',
      }),
    ).resolves.toEqual({ ...reserves, supply: { assets: [row('usdc')] } });
  });

  it('retains the legacy missing-list fallback', async () => {
    const { service, get } = createHarness();
    get.mockResolvedValue(httpResponse({ data: {} }));
    await expect(service.getBorrowMarkets()).resolves.toEqual([]);
  });
});
