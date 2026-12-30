import axios from 'axios';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IFetchTokenListParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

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
    // Through the stable coin check's own cache, down to its request.
    checkStable.mockRestore();
    const stableRequest = jest.fn();
    jest.spyOn(service, 'getRawDataClient').mockResolvedValue(
      axios.create({
        adapter: async (config) => {
          stableRequest(config.url);
          return {
            data: {
              data: [
                {
                  networkId: 'evm--1',
                  results: [
                    {
                      contractAddress: usdc.contractAddress,
                      isStableCoin: true,
                    },
                  ],
                },
              ],
            },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      }),
    );
    await Promise.all([
      service.getStockFundingFromToken(params),
      service.getStockFundingFromToken(params),
    ]);
    await service.getStockFundingFromToken({
      ...params,
      toToken: { ...params.toToken, symbol: 'USDT' },
    });
    expect(fetchTokens).toHaveBeenCalledTimes(1);
    expect(stableRequest).toHaveBeenCalledTimes(1);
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

  it('goes by symbol only on the networks whose stable coin check failed', async () => {
    const { service, getAccounts, fetchTokens, checkStable } = createService();
    const notStable = {
      ...usdc,
      contractAddress: '0xnotstable',
      balanceParsed: '200',
      fiatValue: '200',
    };
    const unchecked = {
      ...usdc,
      networkId: 'evm--42161',
      contractAddress: '0xunchecked',
      balanceParsed: '60',
      fiatValue: '60',
    };
    jest.spyOn(service, 'getCacheSwapSupportNetworks').mockResolvedValue(
      ['evm--1', 'evm--42161', 'evm--56'].map((networkId) => ({
        networkId,
        name: networkId,
        symbol: '',
        supportCrossChainSwap: true,
        supportSingleSwap: true,
      })),
    );
    getAccounts.mockResolvedValue({
      accountIdKey: 'account',
      swapSupportAccounts: ['evm--1', 'evm--42161'].map(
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
    fetchTokens.mockImplementation(async ({ networkId }) =>
      networkId === 'evm--1' ? [notStable] : [unchecked],
    );
    // The backend says the larger USDC is no stable coin; the other
    // network's check fails.
    checkStable.mockImplementation(async ({ list }) => {
      if (list[0].networkId === 'evm--42161') {
        throw new OneKeyLocalError('offline');
      }
      return [
        {
          networkId: 'evm--1',
          results: [
            { contractAddress: notStable.contractAddress, isStableCoin: false },
          ],
        },
      ];
    });
    await expect(service.getStockFundingFromToken(params)).resolves.toEqual(
      unchecked,
    );
    await expect(service.getStockTopUpSourceToken(params)).resolves.toEqual(
      unchecked,
    );
  });

  it('refreshes holdings after 60 seconds', async () => {
    const { service, fetchTokens } = createService();
    await service.getStockFundingFromToken(params);
    jest.runAllTicks();
    jest.advanceTimersByTime(60_001);
    await service.getStockFundingFromToken(params);
    expect(fetchTokens).toHaveBeenCalledTimes(2);
  });

  describe('funded stock pay networks', () => {
    const account = {
      accountKey: 'wallet|account|default',
      indexedAccountId: 'account',
    };
    const payToken = (networkId: string, symbol: string) => ({
      networkId,
      contractAddress: `0x${symbol.toLowerCase()}`,
      symbol,
      decimals: 6,
    });
    function createFundedService(balances: Record<string, string | undefined>) {
      const getNetworkAccount = jest.fn(
        async ({ networkId }: { networkId: string }) => {
          if (networkId === 'sol--101')
            throw new OneKeyLocalError('No account');
          return { id: `${networkId}-account`, address: '0xaccount' };
        },
      );
      const service = new ServiceSwap({
        backgroundApi: {
          serviceNetwork: {
            getGlobalDeriveTypeOfNetwork: jest
              .fn()
              .mockResolvedValue('default'),
          },
          serviceAccount: { getNetworkAccount },
        },
      });
      const fetchConfig = jest
        .spyOn(service, 'fetchSpeedSwapConfig')
        .mockImplementation(async ({ networkId }) => ({
          provider: '',
          speedConfig: {
            slippage: 0.5,
            spenderAddress: '',
            defaultTokens: [
              { ...payToken(networkId, 'ETH'), isNative: true },
              payToken(networkId, 'USDC'),
              payToken(networkId, 'USDT'),
              payToken(networkId, 'DAI'),
            ],
            defaultLimitTokens: [],
            swapMevNetConfig: [],
          },
          supportSpeedSwap: true,
          onlySupportCrossChain: false,
          onlySupportSingleChain: false,
          unavailable: networkId === 'evm--8453',
        }));
      const fetchDetails = jest
        .spyOn(service, 'fetchSwapTokenDetails')
        .mockImplementation(async ({ networkId, contractAddress }) => {
          const symbol = contractAddress === '0xusdc' ? 'USDC' : 'USDT';
          const balance = balances[`${networkId}:${symbol}`];
          if (balance === 'error') throw new OneKeyLocalError('offline');
          if (balance === 'pending') return new Promise<never>(() => undefined);
          return [
            {
              ...payToken(networkId, symbol),
              balanceParsed: balance,
              fiatValue: balance,
              price: '1',
            },
          ];
        });
      return { service, fetchConfig, fetchDetails, getNetworkAccount };
    }

    it('lists the networks holding 20 USD of USDT or USDC and asks only about those tokens', async () => {
      const { service, fetchDetails, getNetworkAccount } = createFundedService({
        'evm--1:USDC': '5',
        'evm--1:USDT': '19',
        'evm--56:USDC': '0',
        'evm--56:USDT': '20',
      });
      await expect(
        service.getStockFundedPayNetworkIds({
          stockFunding: account,
          networkIds: ['evm--1', 'evm--56', 'evm--56', ''],
        }),
      ).resolves.toEqual({
        fundedNetworkIds: ['evm--56'],
        failedNetworkIds: [],
      });
      expect(getNetworkAccount).toHaveBeenCalledWith({
        deriveType: 'default',
        indexedAccountId: 'account',
        accountId: undefined,
        networkId: 'evm--56',
      });
      expect(fetchDetails).toHaveBeenCalledTimes(4);
      expect(fetchDetails).toHaveBeenCalledWith({
        protocol: 'Stock',
        networkId: 'evm--56',
        contractAddress: '0xusdt',
        accountId: 'evm--56-account',
        accountAddress: '0xaccount',
        currency: 'usd',
        throwOnError: true,
      });
    });

    it('takes one readable balance that covers a buy, whatever the other read says', async () => {
      const { service, fetchDetails } = createFundedService({
        'evm--1:USDC': 'error',
        'evm--1:USDT': '100',
        'evm--56:USDC': '50',
        'evm--56:USDT': undefined,
        // Does not wait for a read that never returns.
        'evm--10:USDC': 'pending',
        'evm--10:USDT': '20',
      });
      const ask = () =>
        service.getStockFundedPayNetworkIds({
          stockFunding: account,
          networkIds: ['evm--1', 'evm--56', 'evm--10'],
        });
      const funded = {
        fundedNetworkIds: ['evm--1', 'evm--56', 'evm--10'],
        failedNetworkIds: [],
      };
      await expect(ask()).resolves.toEqual(funded);
      // Settled, so kept like any other answer.
      await expect(ask()).resolves.toEqual(funded);
      expect(fetchDetails).toHaveBeenCalledTimes(6);
    });

    it('names a network it could not read as failed and asks again next time', async () => {
      const { service, fetchDetails } = createFundedService({
        'evm--1:USDC': 'error',
        'evm--1:USDT': '19',
        'evm--56:USDC': '5',
        'evm--56:USDT': undefined,
        'evm--8453:USDC': '100',
        'evm--8453:USDT': '100',
        'sol--101:USDC': '100',
        'sol--101:USDT': '100',
      });
      const ask = () =>
        service.getStockFundedPayNetworkIds({
          stockFunding: account,
          networkIds: ['evm--1', 'evm--56', 'evm--8453', 'sol--101'],
        });
      const unknown = {
        fundedNetworkIds: [],
        failedNetworkIds: ['evm--1', 'evm--56', 'evm--8453', 'sol--101'],
      };
      await expect(ask()).resolves.toEqual(unknown);
      const calls = fetchDetails.mock.calls.length;
      jest.runAllTicks();
      await expect(ask()).resolves.toEqual(unknown);
      expect(fetchDetails.mock.calls.length).toBe(calls * 2);
    });

    it('keeps an answer for 60 seconds per account and network', async () => {
      const { service, fetchDetails } = createFundedService({
        'evm--1:USDC': '30',
        'evm--1:USDT': '0',
      });
      const ask = (stockFunding = account) =>
        service.getStockFundedPayNetworkIds({
          stockFunding,
          networkIds: ['evm--1'],
        });
      const funded = { fundedNetworkIds: ['evm--1'], failedNetworkIds: [] };
      await expect(ask()).resolves.toEqual(funded);
      await expect(ask()).resolves.toEqual(funded);
      expect(fetchDetails).toHaveBeenCalledTimes(2);
      await ask({ accountKey: 'other', indexedAccountId: 'other' });
      expect(fetchDetails).toHaveBeenCalledTimes(4);
      jest.runAllTicks();
      jest.advanceTimersByTime(59_000);
      await ask();
      expect(fetchDetails).toHaveBeenCalledTimes(4);
      jest.advanceTimersByTime(1001);
      await ask();
      expect(fetchDetails).toHaveBeenCalledTimes(6);
    });

    it('has nothing to report without an account', async () => {
      const { service, fetchConfig } = createFundedService({});
      await expect(
        service.getStockFundedPayNetworkIds({
          stockFunding: { accountKey: '' },
          networkIds: ['evm--1'],
        }),
      ).resolves.toEqual({ fundedNetworkIds: [], failedNetworkIds: [] });
      expect(fetchConfig).not.toHaveBeenCalled();
    });
  });
});

describe('stock top-up source', () => {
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

  const bnb = {
    networkId: 'evm--56',
    contractAddress: '',
    symbol: 'BNB',
    isNative: true,
    decimals: 18,
    price: '600',
    balanceParsed: '0.05',
    fiatValue: '30',
  };

  // The pay network swaps in place, and holds the given tokens.
  function createTopUpService(payNetworkTokens: ISwapToken[]) {
    const created = createService();
    const { service, getAccounts, fetchTokens } = created;
    jest.spyOn(service, 'getCacheSwapSupportNetworks').mockResolvedValue(
      ['evm--1', 'evm--56'].map((networkId) => ({
        networkId,
        name: networkId,
        symbol: '',
        supportCrossChainSwap: true,
        supportSingleSwap: true,
      })),
    );
    getAccounts.mockResolvedValue({
      accountIdKey: 'account',
      swapSupportAccounts: ['evm--1', 'evm--56'].map(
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
    fetchTokens.mockImplementation(async ({ networkId }) =>
      networkId === 'evm--56' ? payNetworkTokens : [usdc],
    );
    const reserve = jest
      .spyOn(service, 'fetchSwapNativeTokenConfig')
      .mockImplementation(async ({ networkId }) => ({
        networkId,
        reserveGas: 0.01,
      }));
    const fetchDetails = jest
      .spyOn(service, 'fetchSwapTokenDetails')
      .mockResolvedValue([{ ...bnb, balanceParsed: '0', fiatValue: '0' }]);
    return { ...created, reserve, fetchDetails };
  }

  it('scans the pay network too and starts on its native token', async () => {
    const { service, getAccounts, checkStable, reserve } = createTopUpService([
      bnb,
    ]);
    await expect(service.getStockTopUpSourceToken(params)).resolves.toEqual(
      bnb,
    );
    expect(
      getAccounts.mock.calls[0][0].swapSupportNetworks.map(
        (network) => network.networkId,
      ),
    ).toEqual(['evm--1', 'evm--56']);
    // Native tokens are never sent to the stable coin check.
    expect(checkStable).toHaveBeenCalledWith({
      list: [{ networkId: 'evm--1', contractAddressList: ['0xusdc'] }],
    });
    // The pay token list's own swap entry still only looks elsewhere.
    await expect(service.getStockFundingFromToken(params)).resolves.toEqual(
      usdc,
    );
    // Fee reserves are read only for a choice that names a shortfall.
    expect(reserve).not.toHaveBeenCalled();
  });

  it('prefers a holding that covers what the buy is short of', async () => {
    // $30 of BNB, of which $24 is spendable, against $10 of USDC elsewhere.
    const { service } = createTopUpService([bnb]);
    await expect(
      service.getStockTopUpSourceToken({ ...params, neededUsd: '9' }),
    ).resolves.toEqual(bnb);
    const small = createTopUpService([
      { ...bnb, balanceParsed: '0.02', fiatValue: '12' },
    ]);
    await expect(
      small.service.getStockTopUpSourceToken({ ...params, neededUsd: '9' }),
    ).resolves.toEqual(usdc);
  });

  it('falls back to the pay network native token, held or not', async () => {
    const dust = { ...bnb, balanceParsed: '0.001', fiatValue: '0.6' };
    const held = createTopUpService([dust]);
    held.checkStable.mockResolvedValue([]);
    await expect(
      held.service.getStockTopUpSourceToken(params),
    ).resolves.toEqual(dust);
    expect(held.fetchDetails).not.toHaveBeenCalled();

    const none = createTopUpService([]);
    none.checkStable.mockResolvedValue([]);
    Object.assign(none.service.backgroundApi.serviceNetwork, {
      getGlobalDeriveTypeOfNetwork: jest.fn().mockResolvedValue('default'),
    });
    Object.assign(none.service.backgroundApi.serviceAccount, {
      getNetworkAccount: jest
        .fn()
        .mockResolvedValue({ id: 'bnb-account', address: '0xaccount' }),
    });
    await expect(
      none.service.getStockTopUpSourceToken(params),
    ).resolves.toEqual({ ...bnb, balanceParsed: '0', fiatValue: '0' });
    expect(none.fetchDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--56',
        contractAddress: '',
        accountId: 'bnb-account',
      }),
    );
  });

  it('never sells the asset the funds are to buy, not even as the fallback', async () => {
    const wbnb = {
      ...bnb,
      contractAddress: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
      symbol: 'WBNB',
      isNative: false,
    };
    const { service } = createTopUpService([bnb]);
    await expect(
      service.getStockTopUpSourceToken({ ...params, buyToken: wbnb }),
    ).resolves.toEqual(usdc);

    const onlyBnb = createTopUpService([bnb]);
    onlyBnb.checkStable.mockResolvedValue([]);
    await expect(
      onlyBnb.service.getStockTopUpSourceToken({ ...params, buyToken: wbnb }),
    ).resolves.toBeUndefined();
  });

  const usdt = {
    ...usdc,
    symbol: 'USDT',
    contractAddress: '0xusdt',
    isNative: false,
  };
  const verifiedStables = (...tokens: (typeof usdc)[]) => [
    {
      networkId: tokens[0].networkId,
      results: tokens.map(({ contractAddress }) => ({
        contractAddress,
        isStableCoin: true,
      })),
    },
  ];

  it('uses verified same-chain stables only for TWAP and rechecks each target on shared holdings', async () => {
    const { service, fetchTokens, checkStable } = createTopUpService([]);
    const eth = { ...bnb, networkId: usdc.networkId, symbol: 'ETH' };
    const buyToken = {
      ...eth,
      isNative: false,
      symbol: 'WETH',
      contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    };
    fetchTokens.mockImplementation(async ({ networkId }) =>
      networkId === usdc.networkId ? [eth, usdc, usdt] : [],
    );
    checkStable.mockResolvedValue(verifiedStables(usdc, usdt));
    const ask = (toToken: typeof usdc) =>
      service.getStockTopUpSourceToken({ ...params, toToken, buyToken });
    await expect(Promise.all([ask(usdc), ask(usdt)])).resolves.toEqual([
      usdt,
      usdc,
    ]);
    await expect(
      service.getStockTopUpSourceToken({ ...params, toToken: usdc }),
    ).resolves.toEqual(eth);
    checkStable.mockRejectedValue(new Error('offline'));
    await expect(ask(usdc)).resolves.toBeUndefined();
  });

  it('resolves an address-only TWAP buy on its own network before excluding its bridged variants', async () => {
    const { service } = createService();
    const networkId = 'evm--42161';
    const contractAddress = '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8';
    const buyToken = {
      ...usdc,
      networkId,
      contractAddress,
      symbol: contractAddress,
    };
    const ask = () =>
      service.getStockTopUpSourceToken({
        ...params,
        toToken: { ...usdt, networkId },
        buyToken,
      });
    const details = jest.spyOn(service, 'fetchSwapTokenDetails');
    const unrelated = { ...buyToken, symbol: 'UNI' };
    const wrongNetwork = { ...unrelated, networkId: 'evm--1' };
    details.mockResolvedValueOnce([
      wrongNetwork,
      { ...unrelated, contractAddress: '0xother' },
      { ...buyToken, symbol: 'USDC.e' },
    ]);
    await expect(ask()).resolves.toBeUndefined();
    expect(details).toHaveBeenCalledWith(
      expect.objectContaining({ networkId, contractAddress }),
    );
    details.mockResolvedValueOnce([unrelated]);
    await expect(ask()).resolves.toEqual(usdc);
    details.mockResolvedValueOnce([buyToken, wrongNetwork]);
    await expect(ask()).resolves.toBeUndefined();
    details.mockRejectedValueOnce(new Error('offline'));
    await expect(ask()).resolves.toBeUndefined();
  });

  it('leaves From to the user when the pay network cannot swap in place', async () => {
    const { service, checkStable } = createService();
    checkStable.mockResolvedValue([]);
    const fetchDetails = jest.spyOn(service, 'fetchSwapTokenDetails');
    await expect(
      service.getStockTopUpSourceToken(params),
    ).resolves.toBeUndefined();
    expect(fetchDetails).not.toHaveBeenCalled();
  });

  describe('pay network first', () => {
    const ethUsdc = { ...usdc, balanceParsed: '518', fiatValue: '518' };
    const settles = async (promise: Promise<unknown>) => {
      let settled = false;
      void promise.then(() => {
        settled = true;
      });
      await jest.advanceTimersByTimeAsync(0);
      return settled;
    };

    // The pay network's own account resolves, so its holdings can answer
    // before the others. Other networks answer when `release` is called.
    function createPayFirstService(
      payNetworkTokens: ISwapToken[],
      payAccountId = 'evm--56-account',
      bridgeTokens: ISwapToken[] = [ethUsdc],
    ) {
      const created = createTopUpService(payNetworkTokens);
      Object.assign(created.service.backgroundApi.serviceNetwork, {
        getGlobalDeriveTypeOfNetwork: jest.fn().mockResolvedValue('default'),
      });
      Object.assign(created.service.backgroundApi.serviceAccount, {
        getNetworkAccount: jest
          .fn()
          .mockResolvedValue({ id: payAccountId, address: '0xaccount' }),
      });
      let release: () => void = () => undefined;
      const othersAnswered = new Promise<void>((resolve) => {
        release = resolve;
      });
      created.fetchTokens.mockImplementation(async ({ networkId }) => {
        if (networkId === 'evm--56') return payNetworkTokens;
        await othersAnswered;
        return bridgeTokens;
      });
      return { ...created, release };
    }

    it('answers before the other networks when its native token settles it', async () => {
      const { service } = createPayFirstService([bnb]);
      // $30 of BNB with no shortfall named; $24 of it spendable against $10.
      await expect(service.getStockTopUpSourceToken(params)).resolves.toEqual(
        bnb,
      );
      await expect(
        service.getStockTopUpSourceToken({ ...params, neededUsd: '10' }),
      ).resolves.toEqual(bnb);
    });

    const localUsdt = { ...usdt, networkId: bnb.networkId };

    it('does not delay a covering native balance for a pending TWAP stable check', async () => {
      const { service, checkStable } = createPayFirstService([bnb, localUsdt]);
      checkStable.mockImplementation(() => new Promise<never>(() => undefined));
      const source = service.getStockTopUpSourceToken({
        ...params,
        neededUsd: '10',
        buyToken: localUsdt,
      });
      expect(await settles(source)).toBe(true);
      await expect(source).resolves.toEqual(bnb);
    });

    it.each([
      { price: '1', fiatValue: '3' },
      { price: undefined, fiatValue: undefined },
    ])(
      'uses a verified 3 USDT TWAP source in both paths with price $price',
      async (quote) => {
        const local = { ...localUsdt, balanceParsed: '3', ...quote };
        const request = { ...params, buyToken: bnb, neededUsd: '2.55' };
        const early = createPayFirstService([bnb, local]);
        early.checkStable.mockResolvedValue(verifiedStables(localUsdt));
        const source = early.service.getStockTopUpSourceToken(request);
        const settled = await settles(source);
        early.release();
        expect(settled).toBe(true);
        await expect(source).resolves.toEqual(local);

        const full = createTopUpService([bnb, local]);
        full.checkStable.mockResolvedValue(verifiedStables(localUsdt));
        await expect(
          full.service.getStockTopUpSourceToken(request),
        ).resolves.toEqual(local);
      },
    );

    it('waits for a funded bridge instead of defaulting to a TWAP swap without gas', async () => {
      const eth = { ...bnb, networkId: ethUsdc.networkId, symbol: 'ETH' };
      const { service, checkStable, release } = createPayFirstService(
        [localUsdt],
        undefined,
        [eth, ethUsdc],
      );
      checkStable.mockResolvedValue([
        ...verifiedStables(localUsdt),
        ...verifiedStables(ethUsdc),
      ]);
      const source = service.getStockTopUpSourceToken({
        ...params,
        buyToken: bnb,
        neededUsd: '9',
      });
      const settled = await settles(source);
      release();
      expect(settled).toBe(false);
      await expect(source).resolves.toEqual(ethUsdc);
    });

    it('checks native gas reserve for TWAP even when neededUsd is omitted', async () => {
      const dustBnb = { ...bnb, balanceParsed: '0.001', fiatValue: '0.6' };
      const eth = { ...bnb, networkId: ethUsdc.networkId, symbol: 'ETH' };
      const { service, checkStable, release } = createPayFirstService(
        [dustBnb, localUsdt],
        undefined,
        [eth, ethUsdc],
      );
      checkStable.mockResolvedValue([
        ...verifiedStables(localUsdt),
        ...verifiedStables(ethUsdc),
      ]);
      const source = service.getStockTopUpSourceToken({
        ...params,
        buyToken: bnb,
      });
      const settled = await settles(source);
      release();
      expect(settled).toBe(false);
      await expect(source).resolves.toEqual(ethUsdc);
    });

    it('excludes dust and airdrop tokens from stablecoin classification', async () => {
      const spam = {
        ...localUsdt,
        symbol: 'SPAM',
        contractAddress: '0xspam',
        balanceParsed: '100',
        price: undefined,
        fiatValue: undefined,
      };
      const smallSpam = {
        ...localUsdt,
        symbol: 'MEME',
        contractAddress: '0xmeme',
        balanceParsed: '1',
        price: '0.5',
        fiatValue: '0.5',
      };
      const local = {
        ...localUsdt,
        balanceParsed: '3',
        price: '1',
        fiatValue: '3',
      };
      const { service, checkStable, release } = createPayFirstService(
        [bnb, local, spam, smallSpam],
        undefined,
        [usdc, { ...usdc, contractAddress: '0xdust', fiatValue: '1' }],
      );
      checkStable.mockResolvedValue(verifiedStables(localUsdt));
      const source = service.getStockTopUpSourceToken({
        ...params,
        buyToken: bnb,
        neededUsd: '2.55',
      });
      await settles(source);
      release();
      await expect(source).resolves.toEqual(local);
      expect(checkStable).toHaveBeenCalledWith({
        list: [
          {
            networkId: local.networkId,
            contractAddressList: [local.contractAddress],
          },
        ],
      });
    });

    it('never assumes one dollar for an unverified TWAP source', async () => {
      const { service, fetchTokens, checkStable } = createTopUpService([]);
      fetchTokens.mockImplementation(async ({ networkId }) =>
        networkId
          ? [{ ...usdt, networkId, price: undefined, fiatValue: undefined }]
          : [],
      );
      const request = { ...params, buyToken: bnb, neededUsd: '9' };
      checkStable.mockResolvedValue([]);
      await expect(
        service.getStockTopUpSourceToken(request),
      ).resolves.toBeUndefined();
      checkStable.mockRejectedValue(new Error('offline'));
      await expect(
        service.getStockTopUpSourceToken(request),
      ).resolves.toBeUndefined();
    });

    it('waits for the other networks, however late, when one of them could cover more', async () => {
      const { service, release } = createPayFirstService([bnb]);
      const source = service.getStockTopUpSourceToken({
        ...params,
        neededUsd: '45',
      });
      const getMore = service.getStockFundingFromToken(params);
      // $24 of BNB is spendable: only the late network covers the buy.
      await jest.advanceTimersByTimeAsync(1500);
      expect(await settles(source)).toBe(false);
      expect(await settles(getMore)).toBe(false);
      release();
      await expect(source).resolves.toEqual(ethUsdc);
      await expect(getMore).resolves.toEqual(ethUsdc);
    });

    it('reads every network when the pay account is not the one they use', async () => {
      const rich = { ...bnb, balanceParsed: '1', fiatValue: '600' };
      const { service, fetchTokens, release } = createPayFirstService(
        [{ ...bnb, balanceParsed: '0.02', fiatValue: '12' }],
        'stale-account',
      );
      const payNetworkRead = fetchTokens.getMockImplementation();
      fetchTokens.mockImplementation(async (request) =>
        request.accountId === 'stale-account'
          ? [rich]
          : (payNetworkRead?.(request) ?? []),
      );
      const source = service.getStockTopUpSourceToken({
        ...params,
        neededUsd: '9',
      });
      expect(await settles(source)).toBe(false);
      release();
      await expect(source).resolves.toEqual(ethUsdc);
    });

    it('answers from every network when a read only the early pick needs stalls', async () => {
      const { service, fetchTokens, release } = createPayFirstService(
        [{ ...bnb, balanceParsed: '0.02', fiatValue: '12' }],
        'stale-account',
      );
      const payNetworkRead = fetchTokens.getMockImplementation();
      fetchTokens.mockImplementation(async (request) =>
        request.accountId === 'stale-account'
          ? new Promise<never>(() => undefined)
          : (payNetworkRead?.(request) ?? []),
      );
      const source = service.getStockTopUpSourceToken({
        ...params,
        neededUsd: '9',
      });
      release();
      await jest.advanceTimersByTimeAsync(1000);
      expect(await settles(source)).toBe(true);
      await expect(source).resolves.toEqual(ethUsdc);
    });

    it('does not wait on the fee reserve of a pay network holding no native token', async () => {
      const { service, reserve, release } = createPayFirstService([]);
      reserve.mockImplementation(
        ({ networkId }) =>
          new Promise<{ networkId: string; reserveGas: number }>((resolve) => {
            setTimeout(() => resolve({ networkId, reserveGas: 0.01 }), 60_000);
          }),
      );
      const source = service.getStockTopUpSourceToken({
        ...params,
        neededUsd: '45',
      });
      release();
      await jest.advanceTimersByTimeAsync(1000);
      expect(await settles(source)).toBe(true);
      await expect(source).resolves.toEqual(ethUsdc);
    });

    it('still falls back to its native token when it is the only network', async () => {
      // The scan finds the account on the pay network alone, so nothing is
      // left to wait for even though nothing qualifies.
      const createPayOnlyService = (payNetworkTokens: (typeof bnb)[]) => {
        const created = createPayFirstService(payNetworkTokens);
        created.getAccounts.mockResolvedValue({
          accountIdKey: 'account',
          swapSupportAccounts: [
            {
              networkId: 'evm--56',
              accountId: 'evm--56-account',
              apiAddress: '0xaccount',
              isTestnet: false,
            } as IAllNetworkAccountInfo,
          ],
          supportAccountsFetchFailed: false,
        });
        return created;
      };
      const dust = { ...bnb, balanceParsed: '0.001', fiatValue: '0.6' };
      const held = createPayOnlyService([dust]);
      await expect(
        held.service.getStockTopUpSourceToken(params),
      ).resolves.toEqual(dust);
      expect(held.fetchDetails).not.toHaveBeenCalled();

      const none = createPayOnlyService([]);
      await expect(
        none.service.getStockTopUpSourceToken(params),
      ).resolves.toEqual({ ...bnb, balanceParsed: '0', fiatValue: '0' });
      expect(none.fetchDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'evm--56',
          contractAddress: '',
          accountId: 'evm--56-account',
        }),
      );
    });

    it('skips another derivation native token when topping up a wrapped TWAP sell token', async () => {
      const wbnb: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
        symbol: 'WBNB',
        decimals: 18,
      };
      const mismatchedRequest = {
        stockFunding: {
          ...params.stockFunding,
          twapTarget: {
            networkId: 'evm--56',
            accountId: 'order-owner-account',
            address: '0xowner',
          },
        },
        toToken: wbnb,
        buyToken: localUsdt,
        neededUsd: '10',
      };

      const { service, release } = createPayFirstService([bnb]);
      const source = service.getStockTopUpSourceToken(mismatchedRequest);
      expect(await settles(source)).toBe(false);
      release();
      await expect(source).resolves.toEqual(ethUsdc);

      // Keep the native gas balance visible so a same-chain stablecoin can swap
      // directly instead of falling back to a cross-chain bridge.
      const localUsdc = {
        ...localUsdt,
        symbol: 'USDC',
        contractAddress: '0xlocalusdc',
        balanceParsed: '25',
        price: '1',
        fiatValue: '25',
      };
      const withLocalStable = createPayFirstService([bnb, localUsdc]);
      withLocalStable.checkStable.mockResolvedValue(verifiedStables(localUsdc));
      const localStableSource =
        withLocalStable.service.getStockTopUpSourceToken(mismatchedRequest);
      expect(await settles(localStableSource)).toBe(true);
      withLocalStable.release();
      await expect(localStableSource).resolves.toEqual(localUsdc);

      const noBridge = createPayFirstService([bnb], undefined, []);
      const emptyFallback =
        noBridge.service.getStockTopUpSourceToken(mismatchedRequest);
      noBridge.release();
      await expect(emptyFallback).resolves.toBeUndefined();

      const matching = createPayFirstService([bnb]);
      const matchingSource = matching.service.getStockTopUpSourceToken({
        ...mismatchedRequest,
        stockFunding: {
          ...params.stockFunding,
          twapTarget: {
            networkId: 'evm--56',
            accountId: 'evm--56-account',
            address: '0xaccount',
          },
        },
      });
      expect(await settles(matchingSource)).toBe(true);
      await expect(matchingSource).resolves.toEqual(bnb);
    });
  });

  it('reads holdings outside the shared token list queue', async () => {
    const { service, fetchTokens } = createService();
    fetchTokens.mockRestore();
    const busyAsked: string[] = [];
    jest.spyOn(service, 'getClient').mockResolvedValue(
      axios.create({
        adapter: async (config) => {
          const { networkId } = config.params as IFetchTokenListParams;
          // Other token list reads hold every slot of the shared queue.
          if (networkId?.startsWith('busy')) {
            busyAsked.push(networkId);
            return new Promise<never>(() => undefined);
          }
          return {
            data: { data: [usdc] },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      }),
    );
    for (let index = 0; index < 8; index += 1) {
      void service.fetchSwapTokens({
        networkId: `busy--${index}`,
        protocol: 'swap',
        currency: 'usd',
        tokenListPriority: 'foreground',
      });
    }
    await jest.advanceTimersByTimeAsync(1000);
    expect(busyAsked).toHaveLength(6);
    await expect(service.getStockFundingFromToken(params)).resolves.toEqual({
      ...usdc,
      currency: 'usd',
    });
  });
});
