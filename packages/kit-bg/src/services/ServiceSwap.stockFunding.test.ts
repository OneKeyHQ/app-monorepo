import axios from 'axios';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IFetchTokenListParams } from '@onekeyhq/shared/types/swap/types';

import type { IAllNetworkAccountInfo } from './ServiceAllNetwork/ServiceAllNetwork';
let ServiceSwap: typeof import('./ServiceSwap').default;

const usdc = {
  networkId: 'evm--1',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
  price: '1',
  balanceParsed: '10',
  fiatValue: '10',
};
const params = {
  stockFunding: {
    accountKey: 'wallet|account|default',
    indexedAccountId: 'account',
  },
  toToken: { ...usdc, networkId: 'evm--56' },
};

function createService() {
  const showToast = jest.fn();
  const service = new ServiceSwap({
    backgroundApi: {
      serviceApp: { showToast },
      serviceAccount: {
        getAccountAddressForApi: jest.fn().mockResolvedValue('0xaccount'),
        getAccountXpub: jest.fn().mockResolvedValue(undefined),
      },
      serviceAccountProfile: {
        _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
      },
      serviceSetting: {
        getEffectiveInscriptionProtection: jest.fn().mockResolvedValue(false),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn().mockResolvedValue({
          networks: [
            { id: 'evm--1' },
            { id: 'evm--56' },
            { id: 'evm--42161' },
            { id: 'btc--0' },
          ],
        }),
      },
    },
  });
  jest.spyOn(service, 'getCacheSwapSupportNetworks').mockResolvedValue(
    ['evm--1', 'evm--56', 'btc--0', 'evm--11155111'].map((networkId) => ({
      networkId,
      name: networkId,
      symbol: '',
      supportCrossChainSwap: true,
    })),
  );
  const getAccounts = jest
    .spyOn(service, 'getSupportSwapAllAccounts')
    .mockResolvedValue({
      accountIdKey: 'account',
      swapSupportAccounts: [
        {
          networkId: 'evm--1',
          accountId: 'eth-account',
          apiAddress: '0xaccount',
          isTestnet: false,
        } as IAllNetworkAccountInfo,
      ],
      supportAccountsFetchFailed: false,
    });
  const fetchTokens = jest.spyOn(service, 'fetchSwapTokens').mockResolvedValue([
    usdc,
    { ...usdc, contractAddress: '0xzero', balanceParsed: '0' },
    {
      ...usdc,
      contractAddress: '0xdust',
      balanceParsed: '1',
      fiatValue: '1',
    },
  ]);
  const checkStable = jest
    .spyOn(service, 'checkStableCoinsList')
    .mockResolvedValue([
      {
        networkId: 'evm--1',
        results: [
          { contractAddress: usdc.contractAddress, isStableCoin: true },
        ],
      },
    ]);
  return { service, getAccounts, fetchTokens, checkStable, showToast };
}

describe('stock funding discovery', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  beforeAll(async () => {
    jest.useFakeTimers();
    ({ default: ServiceSwap } = await import('./ServiceSwap'));
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
    jest.useRealTimers();
  });

  it('queries cross-chain mainnets in USD and classifies only non-dust holdings', async () => {
    const { service, getAccounts, fetchTokens, checkStable } = createService();
    await expect(service.getStockFundingFromToken(params)).resolves.toEqual(
      usdc,
    );
    expect(
      getAccounts.mock.calls[0][0].swapSupportNetworks.map(
        (network) => network.networkId,
      ),
    ).toEqual(['evm--1']);
    expect(fetchTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'eth-account',
        accountAddress: '0xaccount',
        currency: 'usd',
        onlyAccountTokens: true,
      }),
    );
    expect(checkStable).toHaveBeenCalledWith({
      list: [{ networkId: 'evm--1', contractAddressList: ['0xusdc'] }],
    });
  });

  it('shares in-flight and cached discovery, but isolates accounts', async () => {
    const { service, fetchTokens, checkStable } = createService();
    await Promise.all([
      service.getStockFundingFromToken(params),
      service.getStockFundingFromToken(params),
    ]);
    await service.getStockFundingFromToken({
      ...params,
      toToken: { ...params.toToken, symbol: 'USDT' },
    });
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    expect(checkStable).toHaveBeenCalledTimes(1);
    await service.getStockFundingFromToken({
      ...params,
      stockFunding: { accountKey: 'other-account', indexedAccountId: 'other' },
    });
    expect(fetchTokens).toHaveBeenCalledTimes(2);
  });

  it('keeps partial discovery failures silent while selecting a holding from another chain', async () => {
    const { service, getAccounts, fetchTokens, checkStable, showToast } =
      createService();
    const candidate = { ...usdc, networkId: 'evm--42161' };
    jest.spyOn(service, 'getCacheSwapSupportNetworks').mockResolvedValue(
      ['evm--1', candidate.networkId].map((networkId) => ({
        networkId,
        name: networkId,
        symbol: '',
        supportCrossChainSwap: true,
      })),
    );
    getAccounts.mockResolvedValue({
      accountIdKey: 'account',
      swapSupportAccounts: ['evm--1', candidate.networkId].map(
        (networkId) =>
          ({
            networkId,
            accountId: `${networkId}-account`,
            apiAddress: '0xaccount',
            isTestnet: false,
          }) as IAllNetworkAccountInfo,
      ),
      supportAccountsFetchFailed: false,
    });
    checkStable.mockResolvedValue([
      {
        networkId: candidate.networkId,
        results: [
          { contractAddress: candidate.contractAddress, isStableCoin: true },
        ],
      },
    ]);
    fetchTokens.mockRestore();
    const client = axios.create({
      adapter: async (config) => {
        const { networkId } = config.params as IFetchTokenListParams;
        if (networkId === 'evm--1') {
          throw new OneKeyLocalError('Network unavailable');
        }
        return {
          data: { data: [candidate] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);

    await expect(service.getStockFundingFromToken(params)).resolves.toEqual({
      ...candidate,
      currency: 'usd',
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('falls back on request failure, but respects an explicit negative response', async () => {
    const failed = createService();
    failed.checkStable.mockRejectedValue(new Error('offline'));
    await expect(
      failed.service.getStockFundingFromToken(params),
    ).resolves.toEqual(usdc);
    const negative = createService();
    negative.checkStable.mockResolvedValue([]);
    await expect(
      negative.service.getStockFundingFromToken(params),
    ).resolves.toBeUndefined();
  });

  it('refreshes holdings after 60 seconds', async () => {
    const { service, fetchTokens } = createService();
    await service.getStockFundingFromToken(params);
    jest.runAllTicks();
    jest.advanceTimersByTime(60_001);
    await service.getStockFundingFromToken(params);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
  });
});
