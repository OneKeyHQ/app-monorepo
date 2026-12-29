import axios, { AxiosHeaders } from 'axios';

import type { IEarnLoanPairsParams } from '@onekeyhq/shared/types/earn/loanPairs';

import {
  settingsAtomInitialValue,
  settingsPersistAtom,
} from '../states/jotai/atoms/settings';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

const query: IEarnLoanPairsParams = {
  networkIds: ['evm--1', 'sol--101'],
  supplyTokenIds: ['evm--1:', 'sol--101:Coin'],
  sortBy: 'netApy50Ltv',
  sortOrder: 'desc',
  page: 1,
  limit: 20,
};
const pair = {
  pairId: 'id',
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xabc',
  marketName: 'Aave',
  marketLogoURI: '',
  supply: { reserveAddress: '', symbol: 'ETH', logoURI: '' },
  borrow: { reserveAddress: '0x123', symbol: 'USDC', logoURI: '' },
  supplyApy: '1.01',
  borrowApy: '2.8',
  netApy50Ltv: '-0.78',
};
const data = {
  items: [pair],
  total: 1,
  facets: {
    supplyAssetTypes: ['eth'],
    borrowAssetTypes: ['stable'],
    networks: [{ networkId: 'evm--1', count: 1 }],
  },
};
function response(body: unknown): AxiosResponse<unknown> {
  return {
    data: body,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}
function setup() {
  jest
    .spyOn(settingsPersistAtom, 'get')
    .mockResolvedValue(settingsAtomInitialValue);
  const service = new ServiceStaking({ backgroundApi: {} });
  const client = axios.create();
  const get = jest.spyOn(client, 'get');
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, client, get };
}
const wasInBackground = globalThis.$onekeyIsInBackground;
beforeAll(() => {
  globalThis.$onekeyIsInBackground = true;
});
afterAll(() => {
  globalThis.$onekeyIsInBackground = wasInBackground;
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('shares the preview and directory read, sending arrays as repeated GET parameters', async () => {
  const { service, client, get } = setup();
  get.mockResolvedValue(response({ code: 0, data }));
  const rows = await Promise.all([
    service.getBorrowLoanPairs(query),
    service.getBorrowLoanPairs({ ...query }),
  ]);
  expect(rows).toEqual([data, data]);
  expect(get).toHaveBeenCalledTimes(1);
  const [url, config] = get.mock.calls[0];
  expect(url).toBe('/earn/v1/borrow/loan-pairs');
  const request = new URL(
    client.getUri({ url, ...config }),
    'https://example.test',
  );
  expect(request.searchParams.getAll('networkIds')).toEqual(query.networkIds);
  expect(request.searchParams.getAll('supplyTokenIds')).toEqual(
    query.supplyTokenIds,
  );
  await service.getBorrowLoanPairs({ ...query, page: 2 });
  expect(get).toHaveBeenCalledTimes(2);
});

it('shares a new read on manual refresh without forwarding the generation', async () => {
  const { service, get } = setup();
  const fresh = { ...data, items: [{ ...pair, pairId: 'fresh' }] };
  get
    .mockResolvedValueOnce(response({ code: 0, data }))
    .mockResolvedValue(response({ code: 0, data: fresh }));
  expect(await service.getBorrowLoanPairs(query)).toEqual(data);
  const refreshed = { ...query, refreshGeneration: 1 };
  expect(
    await Promise.all([
      service.getBorrowLoanPairs(refreshed),
      service.getBorrowLoanPairs({ ...refreshed }),
    ]),
  ).toEqual([fresh, fresh]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][1]?.params).toEqual(query);
  // A newly mounted home starts its counter at zero.
  await service.clearAvailableAssetsCache();
  expect(await service.getBorrowLoanPairs(query)).toEqual(fresh);
  expect(get).toHaveBeenCalledTimes(3);
});

it('rejects malformed and error responses and permits the next retry', async () => {
  const { service, get } = setup();
  get
    .mockResolvedValueOnce(response({ code: 500, data }))
    .mockResolvedValueOnce(
      response({
        code: 0,
        data: { ...data, items: [{ ...pair, netApy50Ltv: 'invalid' }] },
      }),
    )
    .mockResolvedValueOnce(response({ code: 0, data }));
  await expect(service.getBorrowLoanPairs(query)).rejects.toThrow();
  await expect(service.getBorrowLoanPairs(query)).rejects.toThrow();
  await expect(service.getBorrowLoanPairs(query)).resolves.toEqual(data);
  expect(get).toHaveBeenCalledTimes(3);
});
