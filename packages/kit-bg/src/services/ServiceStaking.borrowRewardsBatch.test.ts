import axios, { AxiosHeaders } from 'axios';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

const inBackground = globalThis.$onekeyIsInBackground;
const owner = { accountId: 'account', indexedAccountId: 'indexed' };
const empty = { items: [], errors: [] };

function response(value: unknown): AxiosResponse<unknown> {
  return {
    data: { code: 0, data: value },
    status: 200,
    statusText: 'OK',
    config: { headers: new AxiosHeaders() },
    headers: {},
  };
}

function setup() {
  const service = new ServiceStaking({ backgroundApi: {} });
  const client = axios.create();
  const post = jest.spyOn(client, 'post').mockResolvedValue(response(empty));
  const accounts = jest.spyOn(service, 'getEarnAvailableAccountsParams');
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, accounts, post };
}

beforeAll(() => {
  globalThis.$onekeyIsInBackground = true;
});
afterAll(() => {
  globalThis.$onekeyIsInBackground = inBackground;
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('submits one batch for all Earn accounts, deduplicating EVM and preserving Solana case', async () => {
  const { service, accounts, post } = setup();
  accounts.mockResolvedValue([
    { networkId: 'evm--1', accountAddress: '0xaBc' },
    { networkId: 'evm--42161', accountAddress: '0xABC' },
    { networkId: 'evm--10', accountAddress: '0xdef' },
    {
      networkId: 'sol--101',
      accountAddress: 'MixedCase',
      publicKey: 'ignored',
    },
  ]);
  expect(await service.getBorrowRewardsBatch(owner)).toEqual(empty);
  expect(accounts).toHaveBeenCalledWith({
    ...owner,
    networkId: getNetworkIdsMap().onekeyall,
    requireComplete: true,
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('/earn/v1/borrow/rewards/batch', {
    accounts: [
      { impl: 'evm', accountAddress: '0xabc' },
      { impl: 'evm', accountAddress: '0xdef' },
      { impl: 'sol', accountAddress: 'MixedCase' },
    ],
  });
});

it('skips a wallet without addresses, and never converts an invalid batch into a successful empty read', async () => {
  const { service, accounts, post } = setup();
  accounts
    .mockResolvedValueOnce([])
    .mockResolvedValue([{ networkId: 'evm--1', accountAddress: '0xabc' }]);
  expect(await service.getBorrowRewardsBatch(owner)).toEqual(empty);
  expect(post).not.toHaveBeenCalled();
  post.mockResolvedValueOnce(response({ items: [] }));
  await expect(service.getBorrowRewardsBatch(owner)).rejects.toThrow();
});
