import axios, { AxiosError } from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';

import evmSettings from '../vaults/impls/evm/settings';

import ServiceStaking from './ServiceStaking';

const accountAddress = '0x1111111111111111111111111111111111111111';
const orderId = 'c1ebd8af-e053-43b0-b560-b2b4bad7fc54';
const accepted = { tx: null, orderId };
const params = {
  networkId: 'evm--56',
  accountId: 'hd-1--evm--56',
  expectedAccountAddress: accountAddress,
  symbol: 'USDT',
  provider: 'unitas',
  vault: '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae',
  amount: '2.1',
  identity: 'convert',
  intervalMs: 1,
  timeoutMs: 200,
};
const order = {
  orderId,
  networkId: params.networkId,
  provider: params.provider,
  action: 'unstake',
  status: 'success',
};

const mockGetAccount = jest.fn(async () => ({ address: accountAddress }));
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: async () => ({
      getAccount: mockGetAccount,
    }),
  },
}));

function serverError(code: number, httpStatusCode = 200) {
  return new OneKeyServerApiError({
    code,
    httpStatusCode,
    message: 'Server response',
  });
}

function createHarness() {
  const service = new ServiceStaking({
    backgroundApi: {
      serviceNetwork: { getVaultSettings: async () => evmSettings },
      serviceAccount: { getAccount: mockGetAccount },
    },
  });
  const client = axios.create();
  const post = jest
    .spyOn(client, 'post')
    .mockRejectedValue(new Error('Unexpected POST'));
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  const get = jest
    .spyOn(client, 'get')
    .mockRejectedValue(new Error('Unexpected GET'));
  return { service, post, get };
}

const previousBackground = globalThis.$onekeyIsInBackground;
beforeAll(() => {
  globalThis.$onekeyIsInBackground = true;
});

afterAll(() => {
  globalThis.$onekeyIsInBackground = previousBackground;
});

describe('ServiceStaking.requestServerExecutedClaim', () => {
  it('waits for the accepted order and keeps polling options off the wire', async () => {
    const { service, post, get } = createHarness();
    post.mockResolvedValueOnce({ data: { code: 0, data: accepted } });
    get.mockResolvedValueOnce({ data: { code: 0, data: order } });

    await expect(service.requestServerExecutedClaim(params)).resolves.toEqual({
      status: 'success',
      order,
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/earn/v2/claim', {
      accountAddress,
      networkId: params.networkId,
      provider: params.provider,
      symbol: params.symbol,
      identity: params.identity,
      amount: params.amount,
      vault: params.vault,
    });
  });

  it('retries only while the server has no claimable amount', async () => {
    const { service, post, get } = createHarness();
    get.mockResolvedValueOnce({ data: { code: 0, data: order } });
    post
      .mockRejectedValueOnce(serverError(70_813))
      .mockRejectedValueOnce(
        Object.assign(serverError(70_813), { code: '70813' }),
      )
      .mockResolvedValueOnce({ data: { code: 0, data: accepted } });

    await expect(service.requestServerExecutedClaim(params)).resolves.toEqual({
      status: 'success',
      order,
    });
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('does not repeat a conversion for a new account at the same ID', async () => {
    const { service, post } = createHarness();
    mockGetAccount
      .mockResolvedValueOnce({ address: accountAddress })
      .mockResolvedValueOnce({
        address: '0x2222222222222222222222222222222222222222',
      });
    post.mockRejectedValueOnce(serverError(70_813));
    await expect(service.requestServerExecutedClaim(params)).resolves.toEqual({
      status: 'unconfirmed',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('guards the same conversion through submission and polling, then releases it for retry', async () => {
    const { service, post, get } = createHarness();
    const pending = Promise.withResolvers<{
      data: { data: typeof accepted };
    }>();
    const polling = Promise.withResolvers<void>();
    const detail = Promise.withResolvers<{ data: { data: typeof order } }>();
    get.mockImplementationOnce(() => {
      polling.resolve();
      return detail.promise;
    });
    post
      .mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(serverError(70_903))
      .mockRejectedValueOnce(serverError(70_903));
    const first = service.requestServerExecutedClaim(params);
    const duplicate = service.requestServerExecutedClaim(params);
    pending.resolve({ data: { data: accepted } });
    await expect(duplicate).resolves.toEqual({ status: 'unconfirmed' });
    await polling.promise;
    await expect(
      service.requestServerExecutedClaim({
        ...params,
        provider: 'Unitas',
      }),
    ).resolves.toEqual({ status: 'unconfirmed' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);
    // An imported copy of the same address submits the same conversion.
    await expect(
      service.requestServerExecutedClaim({
        ...params,
        accountId: 'hd-2--evm--56',
      }),
    ).resolves.toEqual({ status: 'unconfirmed' });
    const otherAddress = '0x2222222222222222222222222222222222222222';
    mockGetAccount.mockResolvedValueOnce({ address: otherAddress });
    await expect(
      service.requestServerExecutedClaim({
        ...params,
        accountId: 'hd-3--evm--56',
        expectedAccountAddress: otherAddress,
      }),
    ).resolves.toMatchObject({ status: 'rejected' });
    detail.resolve({ data: { data: { ...order, status: 'failed' } } });
    await expect(first).resolves.toMatchObject({ status: 'failed' });
    await expect(
      service.requestServerExecutedClaim(params),
    ).resolves.toMatchObject({ status: 'rejected' });
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('ignores unscoped and stale results before settling the original order', async () => {
    const { service, get } = createHarness();
    const { networkId, accountId, expectedAccountAddress } = params;
    const failed = { ...order, status: 'failed' };
    for (const data of [
      { status: 'failed' },
      { ...failed, orderId: 'another-order' },
      { ...failed, networkId: 'evm--1' },
      { ...failed, provider: 'other' },
      order,
    ]) {
      get.mockResolvedValueOnce({ data: { code: 0, data } });
    }
    const result = await service.waitForServerExecutedOrder({
      networkId,
      accountId,
      orderId,
      expectedAccountAddress,
      refreshScope: { provider: 'Unitas' },
      intervalMs: 1,
      timeoutMs: 200,
    });
    expect(result.status).toBe('success');
    expect(get).toHaveBeenCalledTimes(5);
  });

  it('never queries the original order under a replacement address', async () => {
    const { service, get } = createHarness();
    mockGetAccount.mockResolvedValueOnce({
      address: '0x2222222222222222222222222222222222222222',
    });
    const result = await service.waitForServerExecutedOrder({
      networkId: params.networkId,
      accountId: params.accountId,
      orderId,
      expectedAccountAddress: accountAddress,
      timeoutMs: 0,
    });
    expect(result.status).toBe('timeout');
    expect(get).not.toHaveBeenCalled();
  });

  it('does not settle a late response against a replacement account', async () => {
    const { service, get } = createHarness();
    const { networkId, accountId, provider, expectedAccountAddress } = params;
    mockGetAccount
      .mockResolvedValueOnce({ address: accountAddress })
      .mockResolvedValueOnce({
        address: '0x2222222222222222222222222222222222222222',
      });
    get.mockResolvedValueOnce({
      data: {
        code: 0,
        data: {
          networkId,
          provider,
          orderId,
          action: 'unstake',
          status: 'failed',
        },
      },
    });
    await expect(
      service.waitForServerExecutedOrder({
        networkId,
        accountId,
        orderId,
        expectedAccountAddress,
        refreshScope: { provider },
      }),
    ).resolves.toEqual({ status: 'accountChanged' });
  });

  it.each([0, 30])(
    'bounds the wait for the claim at %i ms',
    async (timeoutMs) => {
      const { service, post } = createHarness();
      post.mockRejectedValue(serverError(70_813));

      await expect(
        service.requestServerExecutedClaim({ ...params, timeoutMs }),
      ).resolves.toEqual({ status: 'timeout' });
      if (timeoutMs === 0) expect(post).toHaveBeenCalledTimes(1);
      else expect(post.mock.calls.length).toBeGreaterThan(1);
    },
  );

  it('does not replay a POST if the wait outlives the deadline', async () => {
    const { service, post } = createHarness();
    post.mockRejectedValue(serverError(70_813));
    await expect(
      service.requestServerExecutedClaim({
        ...params,
        intervalMs: 25,
        timeoutMs: 10,
      }),
    ).resolves.toEqual({ status: 'timeout' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([70_008, 70_022, 70_028, 70_902, 70_903, 70_905])(
    'keeps the reason for an explicit rejection (%i)',
    async (code) => {
      const { service, post } = createHarness();
      const rejection = serverError(code);
      post.mockRejectedValueOnce(rejection);
      await expect(service.requestServerExecutedClaim(params)).resolves.toEqual(
        {
          status: 'rejected',
          message: rejection.message,
        },
      );
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    new AxiosError('Network Error', AxiosError.ERR_NETWORK),
    new AxiosError('timeout of 30000ms exceeded', AxiosError.ECONNABORTED),
    serverError(50_000),
    serverError(70_018),
    serverError(70_906),
    serverError(70_813, 503),
    serverError(70_905, 502),
    Object.assign(new Error('Local error'), { code: 70_813 }),
  ])('does not replay or report a failed conversion for %p', async (error) => {
    const { service, post } = createHarness();
    post.mockRejectedValueOnce(error);
    await expect(service.requestServerExecutedClaim(params)).resolves.toEqual({
      status: 'unconfirmed',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([
    { tx: null },
    { tx: null, orderId: '   ' },
    { tx: null, orderId: 'not-a-uuid' },
    { tx: null, orderId: 42 },
    { tx: { to: '0x1', data: '0x', value: '0' }, orderId },
  ])('does not accept or replay an invalid order response %p', async (data) => {
    const { service, post } = createHarness();
    post.mockResolvedValueOnce({ data: { code: 0, data } });
    await expect(service.requestServerExecutedClaim(params)).resolves.toEqual({
      status: 'unconfirmed',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
