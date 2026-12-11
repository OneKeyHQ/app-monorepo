/*
yarn test packages/kit-bg/src/services/ServiceToken.fetchAccountTokens.test.ts

Covers two fetchAccountTokens regressions:

1. All-network guard — regression guard for the
/wallet/v1/account/token/list?flag=token-selector 40003 flood: a first-frame
race in TokenSelector could call fetchAccountTokens with the all-network mock
networkId (`onekeyall--0`), which resolved `AllNetworkMockAddress` as
accountAddress and POSTed a request the wallet API always rejects. All-network
flows must fan out per real network BEFORE this method; a direct all-network
request must short-circuit to empty data without reaching the vault/network
layer.

2. dApp-token filtering — when the request excludes wallet tokens
(`withoutWalletToken`), explicit custom contracts returned by the server must
be stripped from every dApp-only token group before cache and account-worth
consumers see them.

3. Shared-balance groups (OK-63633) — Arc native USDC and the ERC-20 0x3600…
share one balance. The marked ERC-20 row must stay in `data` / `keys` / `map`
but be flagged out of totals when a valid native primary is in the response,
and be counted when it is not.

4. Saved has-assets flag — the saved lists are capped, so whether an account
held anything is read from the complete response before the cap.
*/

// --- jest.mock calls are hoisted above these imports by babel-jest ---

import BigNumber from 'bignumber.js';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ETokenDappType,
  type IAccountToken,
  type IFetchAccountTokensResp,
  type ITokenData,
} from '@onekeyhq/shared/types/token';

import { vaultFactory } from '../vaults/factory';

import ServiceToken from './ServiceToken';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  backgroundMethodForDev:
    () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
      d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
  checkDevOnlyPassword: jest.fn(),
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MemoryPressureWarning: 'MemoryPressureWarning',
  },
  appEventBus: {
    on: jest.fn(),
  },
}));

jest.mock('../states/jotai/atoms', () => ({
  settingsPersistAtom: {
    get: jest.fn(async () => ({ currencyInfo: { id: 'usd' } })),
  },
  currencyPersistAtom: {
    get: jest.fn(async () => ({ currencyMap: {} })),
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: jest.fn(),
  },
}));

jest.mock('../vaults/settings', () => ({
  getVaultSettings: jest.fn(),
}));

const mockFetchAccountTokensMapMissingKeys = jest.fn<void, unknown[]>();
const mockFetchAccountTokensMapMissingSymbols = jest.fn<void, unknown[]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    token: {
      request: {
        fetchAccountTokenAccountAddressAndXpubBothEmpty: jest.fn(),
        fetchAccountTokensBlockedAllNetworkRequest: jest.fn(),
        fetchAccountTokensMapMissingKeys: (...args: unknown[]): void => {
          mockFetchAccountTokensMapMissingKeys(...args);
        },
        fetchAccountTokensMapMissingSymbols: (...args: unknown[]): void => {
          mockFetchAccountTokensMapMissingSymbols(...args);
        },
      },
    },
  },
}));

const getVaultMock = vaultFactory.getVault as unknown as jest.Mock;

function createDeferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return {
    promise,
    resolve: (value: T) => resolve?.(value),
  };
}

function buildBackgroundApiStub() {
  return {
    serviceAccount: {
      getAccountXpub: jest.fn().mockResolvedValue(undefined),
      getAccountAddressForApi: jest.fn().mockResolvedValue('0xabc'),
      buildAccountXpubOrAddress: jest.fn().mockResolvedValue('0xabc'),
    },
    serviceCustomToken: {
      getCustomTokens: jest.fn().mockResolvedValue([]),
      getHiddenTokens: jest.fn().mockResolvedValue([]),
    },
    serviceToken: {
      getUnblockedTokens: jest.fn().mockResolvedValue([]),
      getBlockedTokens: jest.fn().mockResolvedValue([]),
      getAllAggregateTokenInfo: jest
        .fn()
        .mockResolvedValue({ allAggregateTokenMap: {} }),
    },
    serviceNetwork: {
      getVaultSettings: jest.fn().mockResolvedValue({}),
      getNetworkSafe: jest.fn().mockResolvedValue(undefined),
    },
  };
}

describe('ServiceToken.fetchAccountTokens all-network guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('short-circuits an all-network networkId to empty data without touching the vault', async () => {
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });
    // If the guard is missing the request would reach the vault layer.
    getVaultMock.mockRejectedValue(new Error('must not reach vault'));

    const resp = await service.fetchAccountTokens({
      accountId: 'hd-1--mock-all-network-account',
      networkId: getNetworkIdsMap().onekeyall,
      flag: 'token-selector',
    });

    expect(getVaultMock).not.toHaveBeenCalled();
    expect(resp.networkId).toBe(getNetworkIdsMap().onekeyall);
    expect(resp.tokens.data).toEqual([]);
    expect(resp.smallBalanceTokens.data).toEqual([]);
    expect(resp.riskTokens.data).toEqual([]);
  });

  it('lets real network ids pass through to the vault layer', async () => {
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });
    const sentinel = new Error('vault reached');
    getVaultMock.mockRejectedValue(sentinel);

    await expect(
      service.fetchAccountTokens({
        accountId: 'hd-1--evm-account',
        networkId: 'evm--1',
        flag: 'token-selector',
      }),
    ).rejects.toBe(sentinel);
    expect(getVaultMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a bound request for the all-network mock before logging or returning an empty balance', async () => {
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });
    await expect(
      service.fetchAccountTokens({
        accountId: 'account',
        networkId: getNetworkIdsMap().onekeyall,
        expectedAccountAddress: '0xabc',
      }),
    ).rejects.toThrow('Token balance requires a concrete network');
    expect(getVaultMock).not.toHaveBeenCalled();
  });

  it('rejects a bound all-networks request when the current context is unavailable', async () => {
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });
    await expect(
      service.fetchAccountTokens({
        accountId: 'account',
        networkId: 'evm--1',
        isAllNetworks: true,
        expectedAccountAddress: '0xabc',
      }),
    ).rejects.toThrow('Token balance request is unavailable');
    expect(getVaultMock).not.toHaveBeenCalled();
  });
});

const networkId = 'evm--1';

const walletToken: IAccountToken = {
  $key: 'wallet-token',
  address: '0xwallet',
  decimals: 18,
  isNative: false,
  name: 'Wallet token',
  symbol: 'WALLET',
  dappType: ETokenDappType.WalletToken,
  networkId,
};

const dappToken: IAccountToken = {
  $key: 'dapp-token',
  address: '0xdapp',
  decimals: 18,
  isNative: false,
  name: 'DeFi token',
  symbol: 'DEFI',
  dappName: 'DeFi protocol',
  networkId,
};

function buildTokenData(): ITokenData {
  return {
    data: [walletToken, dappToken],
    keys: `${walletToken.$key},${dappToken.$key}`,
    map: {
      [walletToken.$key]: {
        balance: '3',
        balanceParsed: '3',
        fiatValue: '3',
        price: 1,
      },
      [dappToken.$key]: {
        balance: '10',
        balanceParsed: '10',
        fiatValue: '10',
        price: 1,
      },
    },
    fiatValue: '13',
    currency: 'usd',
  };
}

describe('ServiceToken.fetchAccountTokens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    { network: 'evm--1', actual: '0xAbC', expected: '0xabc', matches: true },
    { network: 'evm--1', actual: '0xAbC', expected: '0xdef', matches: false },
    { network: 'sol--101', actual: 'AbC', expected: 'abc', matches: false },
    { network: 'evm--1', actual: '', expected: '', matches: false },
  ])(
    'checks the expected account before the token request: $network / $matches',
    async ({ network, actual, expected, matches }) => {
      const backgroundApi = buildBackgroundApiStub();
      backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        actual,
      );
      const sentinel = new Error('vault reached');
      getVaultMock.mockRejectedValue(sentinel);
      const service = new ServiceToken({ backgroundApi });
      await expect(
        service.fetchAccountTokens({
          accountId: 'account',
          networkId: network,
          expectedAccountAddress: expected,
          saveToLocal: false,
        }),
      ).rejects.toThrow(
        matches ? 'vault reached' : 'Token balance account changed',
      );
      expect(getVaultMock).toHaveBeenCalledTimes(matches ? 1 : 0);
    },
  );

  it('rejects a token response if the account changes while the request is in flight', async () => {
    const backgroundApi = buildBackgroundApiStub();
    backgroundApi.serviceAccount.getAccountAddressForApi
      .mockResolvedValueOnce('0xabc')
      .mockResolvedValue('0xother');
    const tokens = buildTokenData();
    const fetchTokenList = jest.fn(async () => ({
      data: {
        data: {
          tokens,
          riskTokens: { data: [], keys: '', map: {} },
          smallBalanceTokens: { data: [], keys: '', map: {} },
        },
      },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const service = new ServiceToken({ backgroundApi });
    await expect(
      service.fetchAccountTokens({
        accountId: 'account',
        networkId,
        expectedAccountAddress: '0xabc',
        saveToLocal: false,
      }),
    ).rejects.toThrow('Token balance account changed');
    expect(fetchTokenList).toHaveBeenCalledTimes(1);
    expect(fetchTokenList).toHaveBeenCalledWith(
      expect.objectContaining({
        requestApiParams: expect.not.objectContaining({
          expectedAccountAddress: expect.anything(),
        }),
      }),
    );
  });

  it('checks the live account before using a stale supplied database snapshot', async () => {
    const backgroundApi = buildBackgroundApiStub();
    backgroundApi.serviceAccount.getAccountAddressForApi.mockImplementation(
      async (params: { dbAccount?: unknown }) =>
        params.dbAccount ? '0xabc' : '0xother',
    );
    const service = new ServiceToken({ backgroundApi });
    const dbAccount = {
      id: 'account',
      name: 'Account',
      type: undefined,
      path: '',
      coinType: '60',
      impl: 'evm',
      pub: '',
      address: '0xabc',
    };
    await expect(
      service.fetchAccountTokens({
        accountId: 'account',
        networkId,
        dbAccount,
        expectedAccountAddress: '0xabc',
        saveToLocal: false,
      }),
    ).rejects.toThrow('Token balance account changed');
    expect(getVaultMock).not.toHaveBeenCalled();
  });

  it('returns a bound token response without forwarding the local expectation', async () => {
    const backgroundApi = buildBackgroundApiStub();
    backgroundApi.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xAbC',
    );
    const tokens = buildTokenData();
    const fetchTokenList = jest.fn(async () => ({
      data: {
        data: {
          tokens,
          riskTokens: { data: [], keys: '', map: {} },
          smallBalanceTokens: { data: [], keys: '', map: {} },
        },
      },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const service = new ServiceToken({ backgroundApi });
    const result = await service.fetchAccountTokens({
      accountId: 'account',
      networkId,
      expectedAccountAddress: '0xabc',
      saveToLocal: false,
    });
    expect(result.tokens.data).toHaveLength(2);
    expect(
      backgroundApi.serviceAccount.getAccountAddressForApi,
    ).toHaveBeenCalledTimes(3);
    expect(
      backgroundApi.serviceAccount.getAccountAddressForApi,
    ).toHaveBeenLastCalledWith({ accountId: 'account', networkId });
    expect(fetchTokenList).toHaveBeenCalledWith(
      expect.objectContaining({
        requestApiParams: expect.not.objectContaining({
          expectedAccountAddress: expect.anything(),
        }),
      }),
    );
  });

  it('does not persist a token response after its account changes', async () => {
    const update = jest.fn(async () => {});
    const backgroundApi = {
      ...buildBackgroundApiStub(),
      simpleDb: {
        localTokens: {
          reserveAccountTokenListWriteOrder: jest.fn(async () => 1),
          updateAccountTokenList: update,
        },
      },
    };
    backgroundApi.serviceAccount.getAccountAddressForApi
      .mockResolvedValueOnce('0xabc')
      .mockResolvedValue('0xother');
    const tokens = buildTokenData();
    const fetchTokenList = jest.fn(async () => ({
      data: {
        data: {
          tokens,
          riskTokens: { data: [], keys: '', map: {} },
          smallBalanceTokens: { data: [], keys: '', map: {} },
        },
      },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const service = new ServiceToken({ backgroundApi });
    await expect(
      service.fetchAccountTokens({
        accountId: 'account',
        networkId,
        expectedAccountAddress: '0xabc',
        saveToLocal: true,
      }),
    ).rejects.toThrow('Token balance account changed');
    expect(update).not.toHaveBeenCalled();
  });

  it('does not publish a snapshot when the owner changes during the overlay', async () => {
    const backgroundApi = buildBackgroundApiStub();
    backgroundApi.serviceAccount.getAccountAddressForApi
      .mockResolvedValueOnce('0xabc')
      .mockResolvedValueOnce('0xabc')
      .mockResolvedValue('0xother');
    const tokens = buildTokenData();
    const fetchTokenList = jest.fn(async () => ({
      data: {
        data: {
          tokens,
          riskTokens: { data: [], keys: '', map: {} },
          smallBalanceTokens: { data: [], keys: '', map: {} },
        },
      },
    }));
    const overlayStarted = Promise.withResolvers<void>();
    const overlayDone = Promise.withResolvers<void>();
    const overlaySessionTokenListResponse = jest.fn(async () => {
      overlayStarted.resolve();
      await overlayDone.promise;
    });
    getVaultMock.mockResolvedValue({
      fetchTokenList,
      overlaySessionTokenListResponse,
    });
    const service = new ServiceToken({ backgroundApi });
    const request = service.fetchAccountTokens({
      accountId: 'account',
      networkId,
      flag: 'dust-sweep',
      expectedAccountAddress: '0xabc',
      saveToLocal: false,
    });
    await overlayStarted.promise;
    overlayDone.resolve();
    await expect(request).rejects.toThrow('Token balance account changed');
    jest.spyOn(service, 'getAccountsLocalTokens').mockResolvedValue([]);
    await expect(
      service.getCachedAccountTokens({
        accounts: [
          { accountId: 'account', networkId, accountAddress: '0xabc' },
        ],
      }),
    ).resolves.toEqual([null]);
  });

  it('registers abort before preflight and scopes cancellation to Home requests', async () => {
    const homeAddress = createDeferred<string>();
    const selectorAddress = createDeferred<string>();
    const backgroundApi = buildBackgroundApiStub();
    backgroundApi.serviceAccount.getAccountAddressForApi.mockImplementation(
      ({ accountId }: { accountId: string }) =>
        accountId === 'home-account'
          ? homeAddress.promise
          : selectorAddress.promise,
    );
    const service = new ServiceToken({ backgroundApi });
    const vaultReached = new Error('selector vault reached');
    getVaultMock.mockRejectedValue(vaultReached);

    const homeRequest = service.fetchAccountTokens({
      accountId: 'home-account',
      networkId,
      flag: 'home-token-list',
    });
    const selectorRequest = service.fetchAccountTokens({
      accountId: 'selector-account',
      networkId,
      flag: 'token-selector',
    });
    await Promise.resolve();

    expect(service._fetchAccountTokensControllers).toHaveLength(2);
    await service.abortFetchAccountTokens({
      includedFlags: ['home-token-list'],
    });
    homeAddress.resolve('0xhome');
    selectorAddress.resolve('0xselector');

    await expect(homeRequest).rejects.toMatchObject({
      name: 'CanceledError',
    });
    await expect(selectorRequest).rejects.toBe(vaultReached);
    expect(service._fetchAccountTokensControllers).toHaveLength(0);
  });

  it('removes an explicit custom wallet token from every dApp-only token group', async () => {
    const response: IFetchAccountTokensResp = {
      tokens: buildTokenData(),
      riskTokens: buildTokenData(),
      smallBalanceTokens: buildTokenData(),
      allTokens: buildTokenData(),
    };
    const fetchTokenList = jest.fn(async () => ({
      data: { data: response },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });

    const service = new ServiceToken({
      backgroundApi: {
        serviceAccount: {
          getAccountXpub: jest.fn(async () => ''),
          getAccountAddressForApi: jest.fn(async () => '0xaccount'),
          buildAccountXpubOrAddress: jest.fn(
            async ({
              getAccountAddressFn,
            }: {
              getAccountAddressFn: () => Promise<string>;
            }) => getAccountAddressFn(),
          ),
        },
        serviceCustomToken: {
          getCustomTokens: jest.fn(
            async ({ networkId: requestedNetworkId }: { networkId: string }) =>
              requestedNetworkId === networkId ? [walletToken] : [],
          ),
          getHiddenTokens: jest.fn(async () => []),
        },
        serviceNetwork: {
          getVaultSettings: jest.fn(async () => ({
            mergeDeriveAssetsEnabled: false,
          })),
          getNetworkSafe: jest.fn(async () => ({ name: 'Ethereum' })),
        },
        serviceToken: {
          getUnblockedTokens: jest.fn(async () => []),
          getBlockedTokens: jest.fn(async () => []),
          getAllAggregateTokenInfo: jest.fn(async () => ({
            allAggregateTokenMap: {},
            allAggregateTokens: [],
          })),
        },
      },
    });

    const result = await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId,
      withoutDappToken: false,
      withoutWalletToken: true,
      saveToLocal: false,
    });

    expect(fetchTokenList).toHaveBeenCalledWith(
      expect.objectContaining({
        requestApiParams: expect.objectContaining({
          contractList: [walletToken.address],
          withoutDappToken: false,
          withoutWalletToken: true,
        }),
      }),
    );

    for (const groupName of [
      'tokens',
      'riskTokens',
      'smallBalanceTokens',
      'allTokens',
    ] as const) {
      expect(result[groupName]).toEqual(
        expect.objectContaining({
          data: [expect.objectContaining({ $key: dappToken.$key })],
          keys: dappToken.$key,
          map: {
            [dappToken.$key]: expect.objectContaining({ fiatValue: '10' }),
          },
          fiatValue: '10',
        }),
      );
    }
  });
});

const ARC_NETWORK_ID = 'evm--5042';
const ARC_ACCOUNT_ADDRESS = '0xabc';
const ARC_ERC20_ADDRESS = '0x3600000000000000000000000000000000000000';
const ARC_NATIVE_KEY = [ARC_NETWORK_ID, ARC_ACCOUNT_ADDRESS, 'native'].join(
  '_',
);
const ARC_ERC20_KEY = [
  ARC_NETWORK_ID,
  ARC_ACCOUNT_ADDRESS,
  ARC_ERC20_ADDRESS,
].join('_');

const arcNativeUsdc: IAccountToken = {
  $key: ARC_NATIVE_KEY,
  address: '',
  decimals: 18,
  isNative: true,
  name: 'Arc',
  symbol: 'USDC',
  networkId: ARC_NETWORK_ID,
};

const arcErc20Usdc: IAccountToken = {
  $key: ARC_ERC20_KEY,
  address: ARC_ERC20_ADDRESS,
  decimals: 6,
  isNative: false,
  name: 'USDC',
  symbol: 'USDC',
  networkId: ARC_NETWORK_ID,
  sharedBalanceExcluded: true,
  sharedBalanceWith: '',
};

function buildArcTokenData(tokens: IAccountToken[]): ITokenData {
  return {
    data: tokens,
    keys: tokens.map((t) => t.$key).join(','),
    map: Object.fromEntries(
      tokens.map((t) => [
        t.$key,
        {
          balance: '1456131',
          balanceParsed: '1.456131',
          fiatValue: '1.456131',
          price: 1,
        },
      ]),
    ),
    fiatValue: tokens
      .reduce((acc) => acc.plus('1.456131'), new BigNumber(0))
      .toFixed(),
    currency: 'usd',
  };
}

function buildArcService(response: IFetchAccountTokensResp) {
  const fetchTokenList = jest.fn(async () => ({ data: { data: response } }));
  getVaultMock.mockResolvedValue({ fetchTokenList });
  return new ServiceToken({
    backgroundApi: {
      serviceAccount: {
        getAccountXpub: jest.fn(async () => ''),
        getAccountAddressForApi: jest.fn(async () => '0xabc'),
        buildAccountXpubOrAddress: jest.fn(
          async ({
            getAccountAddressFn,
          }: {
            getAccountAddressFn: () => Promise<string>;
          }) => getAccountAddressFn(),
        ),
      },
      serviceCustomToken: {
        getCustomTokens: jest.fn(async () => []),
        getHiddenTokens: jest.fn(async () => []),
      },
      serviceNetwork: {
        getVaultSettings: jest.fn(async () => ({
          mergeDeriveAssetsEnabled: false,
        })),
        getNetworkSafe: jest.fn(async () => ({ name: 'Arc' })),
      },
      serviceToken: {
        getUnblockedTokens: jest.fn(async () => []),
        getBlockedTokens: jest.fn(async () => []),
        getAllAggregateTokenInfo: jest.fn(async () => ({
          allAggregateTokenMap: {},
          allAggregateTokens: [],
        })),
      },
    },
  });
}

describe('ServiceToken.fetchAccountTokens shared-balance groups (OK-63633)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps both Arc USDC rows listed but flags the ERC-20 row out of totals', async () => {
    const service = buildArcService({
      tokens: buildArcTokenData([arcNativeUsdc, arcErc20Usdc]),
      riskTokens: buildArcTokenData([]),
      smallBalanceTokens: buildArcTokenData([]),
    });

    const result = await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: ARC_NETWORK_ID,
      saveToLocal: false,
    });

    expect(result.tokens.data.map((t) => t.$key)).toEqual([
      ARC_NATIVE_KEY,
      ARC_ERC20_KEY,
    ]);
    expect(result.tokens.keys).toBe(`${ARC_NATIVE_KEY},${ARC_ERC20_KEY}`);
    expect(result.tokens.map[ARC_ERC20_KEY]).toEqual(
      expect.objectContaining({
        fiatValue: '1.456131',
        sharedBalanceExcludedFromTotal: true,
      }),
    );
    expect(
      result.tokens.map[ARC_NATIVE_KEY].sharedBalanceExcludedFromTotal,
    ).toBe(undefined);
    expect(result.tokens.fiatValue).toBe('1.456131');
  });

  it('counts the ERC-20 row when the native primary is not in the response', async () => {
    const service = buildArcService({
      tokens: buildArcTokenData([arcErc20Usdc]),
      riskTokens: buildArcTokenData([]),
      smallBalanceTokens: buildArcTokenData([]),
    });

    const result = await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: ARC_NETWORK_ID,
      saveToLocal: false,
    });

    expect(
      result.tokens.map[ARC_ERC20_KEY].sharedBalanceExcludedFromTotal,
    ).toBe(undefined);
    expect(result.tokens.fiatValue).toBe('1.456131');
  });

  it('finds the primary across buckets when the ERC-20 row lands in smallBalanceTokens', async () => {
    const service = buildArcService({
      tokens: buildArcTokenData([arcNativeUsdc]),
      riskTokens: buildArcTokenData([]),
      smallBalanceTokens: buildArcTokenData([arcErc20Usdc]),
    });

    const result = await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: ARC_NETWORK_ID,
      saveToLocal: false,
    });

    expect(
      result.smallBalanceTokens.map[ARC_ERC20_KEY]
        .sharedBalanceExcludedFromTotal,
    ).toBe(true);
    expect(result.smallBalanceTokens.fiatValue).toBe('0');
    expect(result.tokens.fiatValue).toBe('1.456131');
  });

  it('counts the ERC-20 row when the selector filter drops its primary', async () => {
    // The dApp-token filter classifies rows by dappType / dappName /
    // defiMarked. If it ever removes the primary but keeps the marked row,
    // the marked row is the only USDC left and must be counted once.
    const service = buildArcService({
      tokens: buildArcTokenData([
        { ...arcNativeUsdc, defiMarked: true },
        arcErc20Usdc,
      ]),
      riskTokens: buildArcTokenData([]),
      smallBalanceTokens: buildArcTokenData([]),
    });

    const result = await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: ARC_NETWORK_ID,
      saveToLocal: false,
      withoutDappToken: true,
      withoutWalletToken: false,
    });

    expect(result.tokens.data.map((t) => t.$key)).toEqual([ARC_ERC20_KEY]);
    expect(
      result.tokens.map[ARC_ERC20_KEY].sharedBalanceExcludedFromTotal,
    ).toBe(undefined);
    expect(result.tokens.fiatValue).toBe('1.456131');
  });
});

describe('ServiceToken.fetchAccountTokens saved has-assets flag', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads the flag from the complete response, not the capped lists', async () => {
    const emptyToken: IAccountToken = { ...walletToken, $key: 'empty-token' };
    const riskyToken: IAccountToken = {
      ...walletToken,
      $key: 'risky-token',
      address: '0xrisky',
    };
    const group = (token?: IAccountToken, balance = '0'): ITokenData => ({
      data: token ? [token] : [],
      keys: token?.$key ?? '',
      map: token
        ? {
            [token.$key]: {
              balance,
              balanceParsed: balance,
              fiatValue: '0',
              price: 0,
            },
          }
        : {},
      fiatValue: '0',
      currency: 'usd',
    });
    const fetchTokenList = jest.fn(async () => ({
      data: {
        data: {
          tokens: group(emptyToken),
          riskTokens: group(riskyToken, '5'),
          smallBalanceTokens: group(),
        },
      },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const updateAccountTokenList = jest.fn(async () => undefined);
    const backgroundApi = {
      ...buildBackgroundApiStub(),
      simpleDb: {
        localTokens: {
          reserveAccountTokenListWriteOrder: jest.fn(async () => 1),
          updateAccountTokenList,
        },
      },
    };
    backgroundApi.serviceAccount.buildAccountXpubOrAddress.mockImplementation(
      async ({
        getAccountAddressFn,
      }: {
        getAccountAddressFn: () => Promise<string>;
      }) => getAccountAddressFn(),
    );
    const service = new ServiceToken({ backgroundApi });

    await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId,
      saveToLocal: true,
      // The risky holding is the one dropped from the saved lists.
      saveToLocalLimit: 1,
    });

    expect(updateAccountTokenList).toHaveBeenCalledWith(
      expect.objectContaining({
        riskyTokenList: [],
        tokenListMap: { [emptyToken.$key]: expect.anything() },
        hasAssets: true,
      }),
    );
  });
});

describe('ServiceToken.fetchAccountTokens map / data mismatch diagnostic (OK-66042)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildResponse(
    dropKeyFromTokensMap: boolean,
  ): IFetchAccountTokensResp {
    const tokens = buildTokenData();
    if (dropKeyFromTokensMap) {
      delete tokens.map[dappToken.$key];
    }
    return {
      tokens,
      riskTokens: { data: [], keys: '', map: {} },
      smallBalanceTokens: { data: [], keys: '', map: {} },
    };
  }

  it('logs the rows the response lists without a map entry', async () => {
    const fetchTokenList = jest.fn(async () => ({
      data: { data: buildResponse(true) },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });

    await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId,
      flag: 'home-token-list',
      saveToLocal: false,
    });

    // The server-bound entry carries only counts; the symbols stay in the
    // device log.
    expect(mockFetchAccountTokensMapMissingKeys).toHaveBeenCalledWith({
      networkId,
      flag: 'home-token-list',
      missingCount: 1,
      groups: { tokens: 1 },
    });
    expect(mockFetchAccountTokensMapMissingSymbols).toHaveBeenCalledWith({
      networkId,
      flag: 'home-token-list',
      symbols: [dappToken.symbol],
    });
  });

  it('stays silent when every row has a map entry', async () => {
    const fetchTokenList = jest.fn(async () => ({
      data: { data: buildResponse(false) },
    }));
    getVaultMock.mockResolvedValue({ fetchTokenList });
    const service = new ServiceToken({
      backgroundApi: buildBackgroundApiStub(),
    });

    await service.fetchAccountTokens({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId,
      flag: 'home-token-list',
      saveToLocal: false,
    });

    expect(mockFetchAccountTokensMapMissingKeys).not.toHaveBeenCalled();
    expect(mockFetchAccountTokensMapMissingSymbols).not.toHaveBeenCalled();
  });
});
