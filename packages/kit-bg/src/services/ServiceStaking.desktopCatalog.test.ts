import axios, { AxiosHeaders } from 'axios';

import {
  settingsAtomInitialValue,
  settingsPersistAtom,
} from '../states/jotai/atoms/settings';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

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

const success = { code: 0, data: { currency: 'usd', items: [] } };
it('merges duplicate directory reads, serializes repeated network IDs and retries after invalid data', async () => {
  const { service, client, get } = setup();
  const networkIds = ['sol--101', 'evm--1'];
  get
    .mockResolvedValueOnce(response({ data: { items: null } }))
    .mockResolvedValue(response(success));
  await expect(service.getEarnCatalog({ networkIds })).rejects.toThrow();
  await Promise.all([
    service.getEarnCatalog({ networkIds }),
    service.getEarnCatalog({ networkIds: networkIds.toReversed() }),
  ]);
  expect(get).toHaveBeenCalledTimes(2);
  const [url, config] = get.mock.calls[1];
  expect(client.getUri({ url, ...config })).toBe(
    '/earn/v1/earn-catalog?networkIds=evm--1&networkIds=sol--101',
  );
  await service.getEarnCatalog({ networkIds, refresh: true });
  expect(get).toHaveBeenCalledTimes(3);
});
it('shares recommendations only for the same account, sending no account IDs or public keys', async () => {
  const { service, client } = setup();
  const post = jest.spyOn(client, 'post').mockResolvedValue(response(success));
  const resolve = jest
    .spyOn(service, 'getEarnAvailableAccountsParams')
    .mockResolvedValue([
      { networkId: 'evm--1', accountAddress: '0xABC', publicKey: 'public' },
      { networkId: 'evm--8453', accountAddress: '0xabc' },
      { networkId: 'sol--101', accountAddress: 'SolCase' },
    ]);
  const scope = { accountId: 'account', networkId: 'evm--1' };
  await Promise.all([
    service.getHoldingEarn(scope),
    service.getHoldingEarn(scope),
  ]);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('/earn/v1/holding-earn', {
    accounts: [
      { impl: 'evm', accountAddress: '0xabc' },
      { impl: 'sol', accountAddress: 'SolCase' },
    ],
  });
  await service.getHoldingEarn({ ...scope, accountId: 'other' });
  expect(post).toHaveBeenCalledTimes(2);
  resolve.mockResolvedValue([]);
  expect((await service.getHoldingEarn(scope)).items).toHaveLength(0);
  resolve.mockResolvedValue(
    Array.from({ length: 51 }, (_, i) => ({
      networkId: 'evm--1',
      accountAddress: `account-${i}`,
    })),
  );
  await expect(service.getHoldingEarn(scope)).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(2);
});
