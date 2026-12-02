import axios from 'axios';

import { EthereumSUSDe } from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import ServiceStaking from './ServiceStaking';

const params = {
  accountId: 'test',
  accountAddress: '0x1111111111111111111111111111111111111111',
  provider: 'pendle',
  networkId: 'evm--1',
  symbol: 'USDe',
  vault: EthereumSUSDe,
};
const serverError = new OneKeyServerApiError({ code: 70_018 });
const tuple = (end: number, amount: number) =>
  `0x${end.toString(16).padStart(64, '0')}${amount.toString(16).padStart(64, '0')}`;

function setup() {
  const rpc = jest.fn<Promise<unknown[]>, [unknown]>();
  const service = new ServiceStaking({
    backgroundApi: {
      serviceAccountProfile: { _getWalletTypeHeader: async () => ({}) },
      serviceDApp: { proxyRPCCall: rpc },
    },
  });
  const client = axios.create();
  const get = jest.spyOn(client, 'get').mockRejectedValue(serverError);
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, rpc, get };
}

describe('desktop Pendle USDe cooldown detail', () => {
  const previousDesktop = platformEnv.isDesktop;
  const previousBackground = globalThis.$onekeyIsInBackground;
  beforeEach(() => {
    platformEnv.isDesktop = true;
    globalThis.$onekeyIsInBackground = true;
  });
  afterEach(() => {
    platformEnv.isDesktop = previousDesktop;
    globalThis.$onekeyIsInBackground = previousBackground;
    jest.restoreAllMocks();
  });

  it('resolves only an explicit zero underlying amount for the requested Ethereum account', async () => {
    const { service, rpc } = setup();
    rpc.mockResolvedValue([Promise.resolve(tuple(1800, 0))]);
    await expect(
      service.fetchAirdropInvestmentDetail(params),
    ).resolves.toBeNull();
    expect(rpc).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        request: expect.objectContaining({
          method: 'eth_call',
          params: [
            {
              to: EthereumSUSDe,
              data: `0x01320fe2${params.accountAddress.slice(2).padStart(64, '0')}`,
            },
            'latest',
          ],
        }),
      }),
    );
  });

  it.each([
    tuple(1800, 1),
    tuple(0, 1),
    '0x',
    '0x01',
    `0x${'ff'.repeat(32)}${'00'.repeat(32)}`,
  ])(
    'keeps a funded or unverifiable cooldown unresolved (%s)',
    async (result) => {
      const { service, rpc } = setup();
      rpc.mockResolvedValue([result]);
      await expect(
        service.fetchAirdropInvestmentDetail(params),
      ).rejects.toThrow();
    },
  );

  it('keeps the source unresolved when the independent read fails', async () => {
    const { service, rpc } = setup();
    rpc.mockRejectedValue(new Error('RPC read failed'));
    await expect(service.fetchAirdropInvestmentDetail(params)).rejects.toBe(
      serverError,
    );
  });

  it.each([
    { provider: 'ethena' },
    { networkId: 'evm--56' },
    { symbol: 'sUSDe' },
    { vault: params.accountAddress },
    { ptAddress: params.accountAddress },
  ])('keeps other investment identities independent (%o)', async (change) => {
    const { service, rpc } = setup();
    await expect(
      service.fetchAirdropInvestmentDetail({ ...params, ...change }),
    ).rejects.toBe(serverError);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('retains successful responses and other service errors without a cooldown lookup', async () => {
    const { service, rpc, get } = setup();
    const detail = { assets: [] };
    get.mockResolvedValueOnce({ data: { data: detail } });
    await expect(service.fetchAirdropInvestmentDetail(params)).resolves.toEqual(
      detail,
    );
    get.mockRejectedValueOnce(new OneKeyServerApiError({ code: 50_000 }));
    await expect(
      service.fetchAirdropInvestmentDetail(params),
    ).rejects.toThrow();
    get.mockResolvedValueOnce({ data: { data: null } });
    await expect(
      service.fetchAirdropInvestmentDetail(params),
    ).rejects.toThrow();
    platformEnv.isDesktop = false;
    await expect(service.fetchAirdropInvestmentDetail(params)).rejects.toBe(
      serverError,
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});
