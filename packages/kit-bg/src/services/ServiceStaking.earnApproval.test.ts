import axios from 'axios';

import {
  ArbitrumSUSDai,
  ArbitrumUSDai,
  EtherFiLiquidReferContract,
  EthereumWETH,
  PendleRouterContract,
} from '@onekeyhq/shared/src/consts/addresses';
import {
  EApproveType,
  EStakeProtocolGroupEnum,
} from '@onekeyhq/shared/types/staking';
import type {
  IEarnManagePageResponse,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import {
  settingsAtomInitialValue,
  settingsPersistAtom,
} from '../states/jotai/atoms/settings';
import { vaultFactory } from '../vaults/factory';

import ServiceStaking from './ServiceStaking';

import type { AxiosInstance } from 'axios';

const vault = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';
const token = '0x55d398326f99059ff775485246999027b3197955';
const receipt = '0x3333333333333333333333333333333333333333';
const attacker = '0x000000000000000000000000000000000000dead';
const account = '0x1111111111111111111111111111111111111111';
const query = {
  networkId: 'evm--56',
  accountId: 'account-1',
  provider: 'Unitas',
  symbol: 'USDT',
  vault,
};
const approval = {
  ...query,
  action: 'stake' as const,
  tokenAddress: token,
  spenderAddress: vault,
  expectedAccountAddress: account,
};

const usdAiApproval = {
  ...approval,
  networkId: 'evm--42161',
  provider: 'usdai',
  symbol: 'USDai',
  vault: ArbitrumSUSDai,
  tokenAddress: ArbitrumUSDai,
  spenderAddress: ArbitrumSUSDai,
};

function harness(provider = 'Unitas', target = vault) {
  const page = {
    approve: { approveType: 'legacy', approveTarget: target },
    deposit: { data: { token: { info: { address: token } } } },
    withdrawApprove: { approveTarget: target, tokenAddress: receipt },
  } as IEarnManagePageResponse;
  const service = new ServiceStaking({
    backgroundApi: {
      serviceAccount: {
        getAccountAddressForApi: jest.fn().mockResolvedValue(account),
      },
      serviceAccountProfile: {
        _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
      },
    },
  });
  const protocol = {
    network: { networkId: 'evm--56' },
    provider: {
      name: provider,
      vault,
      group: EStakeProtocolGroupEnum.Available,
    },
  } as IStakeProtocolListItem;
  const getProtocolList = jest
    .spyOn(service, 'getProtocolList')
    .mockResolvedValue([protocol]);
  const get = jest.fn().mockResolvedValue({ data: { data: page } });
  jest
    .spyOn(service, 'getClient')
    .mockResolvedValue({ get } as unknown as AxiosInstance);
  jest.spyOn(service, 'getEarnAccount').mockResolvedValue(null);
  return { service, get, getProtocolList, page, protocol };
}

function mockStakeBuild(service: ServiceStaking) {
  jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
    getAccount: async () => ({ address: account }),
  } as unknown as Awaited<ReturnType<typeof vaultFactory.getVault>>);
  jest
    .spyOn(service, 'getStakingConfigs')
    .mockResolvedValue({ enabled: true } as Awaited<
      ReturnType<ServiceStaking['getStakingConfigs']>
    >);
}

describe('Earn approval boundary', () => {
  const previous = globalThis.$onekeyIsInBackground;
  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previous;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not create a reward order for an unverified USD.AI proxy', async () => {
    const { service } = harness();
    const client = jest.spyOn(service, 'getClient');
    await expect(
      service.buildClaimTransaction({
        ...query,
        networkId: usdAiApproval.networkId,
        provider: usdAiApproval.provider,
        symbol: usdAiApproval.symbol,
        vault: usdAiApproval.vault,
        claimType: 'airdrop',
      }),
    ).rejects.toThrow('USD.AI reward claim unavailable');
    expect(client).not.toHaveBeenCalled();
  });

  it.each(['getManagePage', 'getProtocolDetails'] as const)(
    'rejects an unknown route before %s even when the backend would return a valid form',
    async (method) => {
      const { service, get } = harness();
      await expect(
        service[method]({ ...query, vault: attacker, accountAddress: account }),
      ).rejects.toThrow('Earn protocol is unavailable');
      expect(get).not.toHaveBeenCalled();
    },
  );
  it('canonicalizes checksum vaults and includes withdraw-only positions', async () => {
    const { service, get, getProtocolList } = harness();
    await service.getManagePage({
      ...query,
      vault: vault.toUpperCase(),
      accountAddress: account,
    });
    expect(getProtocolList).toHaveBeenCalledWith(
      expect.objectContaining({ includeWithdrawOnly: true }),
    );
    expect(get).toHaveBeenCalledWith(
      '/earn/v1/manage-page',
      expect.objectContaining({ params: expect.objectContaining({ vault }) }),
    );
  });

  it('reuses the catalog only for the same server and display route, never for signing', async () => {
    const { service, page, getProtocolList } = harness();
    const client = axios.create({ baseURL: 'https://earn.test' });
    jest
      .spyOn(settingsPersistAtom, 'get')
      .mockResolvedValue(settingsAtomInitialValue);
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const get = jest
      .spyOn(client, 'get')
      .mockResolvedValue({ data: { data: page } });
    const offer = {
      kind: 'protocol',
      offerId: 'unitas',
      logoURI: '',
      networkId: query.networkId,
      provider: query.provider,
      symbol: query.symbol,
      vault,
      token: { address: token, decimals: 18 },
      actions: ['deposit'],
      actionType: 'deposit',
      rate: { kind: 'apy', value: '9' },
      withdrawal: [],
      tvlFiatValue: null,
    };
    get.mockResolvedValueOnce({
      data: {
        data: {
          currency: 'usd',
          items: [
            {
              assetId: 'usdt',
              symbol: 'USDT',
              logoURI: '',
              category: 'stable',
              productType: 'flexible',
              rateRange: { kind: 'apy', min: '9', max: '9' },
              tvlFiatValue: null,
              offers: [offer],
            },
          ],
        },
      },
    });
    await service.getEarnCatalog();
    const form = {
      ...query,
      accountAddress: account,
      fromDepositCatalog: true,
    };
    await expect(service.getManagePage(form)).resolves.toEqual(page);
    expect(getProtocolList).not.toHaveBeenCalled();
    getProtocolList.mockResolvedValue([]);
    await expect(
      service.getManagePage({ ...form, vault: attacker }),
    ).rejects.toThrow('Earn protocol is unavailable');
    await expect(
      service.getManagePage({ ...form, symbol: 'USDC' }),
    ).rejects.toThrow('Earn protocol is unavailable');
    await expect(service.assertEarnApproval(approval)).rejects.toThrow(
      'Earn protocol is unavailable',
    );
    client.defaults.baseURL = 'https://another.earn.test';
    await expect(service.getManagePage(form)).rejects.toThrow(
      'Earn protocol is unavailable',
    );
    client.defaults.baseURL = 'https://earn.test';
    await service.clearAvailableAssetsCache();
    await expect(service.getManagePage(form)).rejects.toThrow(
      'Earn protocol is unavailable',
    );
  });

  it('checks a matured Pendle vault with the holding account and requests public details', async () => {
    const { service, get, getProtocolList, protocol } = harness('Pendle');
    getProtocolList.mockRestore();
    const list = jest
      .spyOn(service, '_getProtocolList')
      .mockImplementation(async ({ accountAddress }) =>
        accountAddress === account ? [protocol] : [],
      );
    jest.spyOn(service, 'getEarnAccount').mockResolvedValue({
      accountId: query.accountId,
      accountAddress: account,
      networkId: query.networkId,
      walletId: 'wallet',
      account: {
        id: query.accountId,
        address: account,
        name: 'Position account',
        impl: 'evm',
        coinType: '60',
        path: '',
        type: undefined,
        pub: 'public-key',
        addressDetail: {
          isValid: true,
          networkId: query.networkId,
          address: account,
          baseAddress: account,
          normalizedAddress: account,
          displayAddress: account,
          allowEmptyAddress: false,
        },
      },
    });
    const publicQuery = {
      networkId: query.networkId,
      provider: 'pendle',
      symbol: 'sUSDe',
      vault,
    };
    await expect(service.getProtocolDetailsV2(publicQuery)).rejects.toThrow(
      'Earn protocol is unavailable',
    );
    expect(get).not.toHaveBeenCalled();
    await service.getProtocolDetailsV2({
      ...publicQuery,
      accountId: query.accountId,
      expectedAccountAddress: account,
      accountForValidationOnly: true,
    });
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ accountAddress: account }),
    );
    expect(get).toHaveBeenCalledWith(
      '/earn/v2/stake-protocol/detail',
      expect.objectContaining({ params: publicQuery }),
    );
  });

  it('cancels an account-scoped detail request when its expected address cannot be resolved', async () => {
    const { service, get } = harness();

    await expect(
      service.getProtocolDetailsV2({
        ...query,
        expectedAccountAddress: account,
      }),
    ).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    { enabled: false, group: EStakeProtocolGroupEnum.Available },
    { enabled: true, group: EStakeProtocolGroupEnum.WithdrawOnly },
  ])(
    'allows exits but blocks deposits for a registered vault with enabled=$enabled and group=$group',
    async ({ enabled, group }) => {
      const { service, getProtocolList, protocol } = harness();
      getProtocolList.mockRestore();
      jest
        .spyOn(service, '_getProtocolList')
        .mockResolvedValue([
          { ...protocol, provider: { ...protocol.provider, group } },
        ]);
      jest
        .spyOn(service, 'getStakingConfigs')
        .mockResolvedValue({ enabled } as NonNullable<
          Awaited<ReturnType<ServiceStaking['getStakingConfigs']>>
        >);
      jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
        getAccount: async () => ({ address: account }),
      } as unknown as Awaited<ReturnType<typeof vaultFactory.getVault>>);
      jest.spyOn(service, 'getClaimableList').mockResolvedValue({
        token: {
          name: 'USDu',
          symbol: 'USDu',
          address: receipt,
          decimals: 18,
          isNative: false,
        },
        items: [],
        claimApprove: {
          approveType: EApproveType.Legacy,
          approveTarget: vault,
          tokenAddress: receipt,
          symbol: 'USDu',
          decimals: 18,
        },
      });

      await expect(service.getProtocolDetails(query)).resolves.toBeDefined();
      await expect(
        service.getManagePage({ ...query, accountAddress: account }),
      ).resolves.toBeDefined();
      for (const action of ['unstake', 'claim'] as const) {
        const request = { ...approval, action, tokenAddress: receipt };
        await expect(
          service.assertEarnApproval(request),
        ).resolves.toBeUndefined();
        await expect(
          service.assertEarnApproval({ ...request, vault: attacker }),
        ).rejects.toThrow('Earn protocol is unavailable');
        await expect(
          service.assertEarnApproval({ ...request, spenderAddress: attacker }),
        ).rejects.toThrow();
      }
      await expect(service.assertEarnApproval(approval)).rejects.toThrow(
        'Earn protocol is unavailable',
      );
      await expect(
        service.buildStakeTransaction({
          ...query,
          protocolVault: vault,
          amount: '1',
        }),
      ).rejects.toThrow('Earn protocol is unavailable');
    },
  );

  it('does not accept an ambiguous omitted vault or an unavailable catalog', async () => {
    const { service, getProtocolList, protocol } = harness();
    getProtocolList
      .mockResolvedValueOnce([
        protocol,
        { ...protocol, provider: { ...protocol.provider, vault: attacker } },
      ])
      .mockResolvedValueOnce([]);
    await expect(
      service.assertEarnApproval({ ...approval, vault: undefined }),
    ).rejects.toThrow();
    await expect(service.assertEarnApproval(approval)).rejects.toThrow();
  });
  it('accepts Unitas deposit and independently rejects a substituted spender or token', async () => {
    const { service } = harness();
    await expect(service.assertEarnApproval(approval)).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...approval, spenderAddress: attacker }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...approval, tokenAddress: attacker }),
    ).rejects.toThrow();
  });
  it('pins standard USD.AI approvals even if the form and re-read agree on a different contract', async () => {
    const { service, page, protocol } = harness('USDai', attacker);
    protocol.network.networkId = usdAiApproval.networkId;
    protocol.provider.vault = ArbitrumSUSDai.toLowerCase();
    if (page.deposit?.data?.token) {
      page.deposit.data.token.info.address = ArbitrumUSDai.toLowerCase();
    }
    await expect(
      service.assertEarnApproval({
        ...usdAiApproval,
        spenderAddress: attacker,
      }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval(usdAiApproval),
    ).resolves.toBeUndefined();
    if (page.approve) page.approve.approveTarget = ArbitrumSUSDai;
    if (page.deposit?.data?.token)
      page.deposit.data.token.info.address = attacker;
    await expect(
      service.assertEarnApproval({ ...usdAiApproval, tokenAddress: attacker }),
    ).rejects.toThrow();
    await expect(service.assertEarnApproval(usdAiApproval)).rejects.toThrow();
  });

  it('rejects a matching USD.AI pair outside the registered Arbitrum deposit', async () => {
    const { service, page, protocol } = harness('USDai', ArbitrumSUSDai);
    if (page.deposit?.data?.token)
      page.deposit.data.token.info.address = ArbitrumUSDai;
    protocol.provider.vault = usdAiApproval.vault;
    await expect(
      service.assertEarnApproval({
        ...usdAiApproval,
        networkId: protocol.network.networkId,
      }),
    ).rejects.toThrow();
    protocol.network.networkId = usdAiApproval.networkId;
    protocol.provider.vault = attacker;
    await expect(
      service.assertEarnApproval({ ...usdAiApproval, vault: attacker }),
    ).rejects.toThrow();
    protocol.provider.vault = usdAiApproval.vault;
    if (page.withdrawApprove) page.withdrawApprove.tokenAddress = ArbitrumUSDai;
    await expect(
      service.assertEarnApproval({ ...usdAiApproval, action: 'unstake' }),
    ).rejects.toThrow();
  });

  it('keeps XAUt/XGLD separate from the USDu vault', async () => {
    const booster = '0x0a4db0575ce1518ba1d008cf7cc08aeb05f57b0e';
    const xaut = '0x21caef8a43163eea865baee23b9c2e327696a3bf';
    const { service, getProtocolList, page, protocol } = harness(
      'Unitas',
      booster,
    );
    getProtocolList.mockResolvedValue([
      { ...protocol, provider: { ...protocol.provider, vault: booster } },
    ]);
    if (page.deposit?.data?.token) page.deposit.data.token.info.address = xaut;
    const request = {
      ...approval,
      symbol: 'XAUt',
      vault: booster,
      tokenAddress: xaut,
      spenderAddress: booster,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...request, spenderAddress: vault }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...request, vault }),
    ).rejects.toThrow();
  });
  it.each([
    { provider: 'Babylon', networkId: 'btc--0', symbol: 'BTC' },
    { provider: 'Lido', networkId: 'evm--1', symbol: 'ETH' },
  ])(
    'rejects withdraw-only $provider catalog approvals and stake builds',
    async ({ provider, networkId, symbol }) => {
      const { service, getProtocolList, protocol, get } = harness(provider);
      const selection = {
        accountId: query.accountId,
        provider,
        networkId,
        symbol,
        fromDepositCatalog: true,
      };
      getProtocolList.mockResolvedValue([
        {
          ...protocol,
          network: { ...protocol.network, networkId },
          provider: {
            ...protocol.provider,
            vault: undefined,
            group: EStakeProtocolGroupEnum.WithdrawOnly,
          },
        },
      ]);
      mockStakeBuild(service);
      await expect(
        service.assertEarnApproval({
          ...approval,
          ...selection,
          vault: undefined,
        }),
      ).rejects.toThrow('Earn protocol is unavailable');
      await expect(
        service.buildStakeTransaction({ ...selection, amount: '1' }),
      ).rejects.toThrow('Earn protocol is unavailable');
      expect(getProtocolList).toHaveBeenCalledTimes(2);
      expect(getProtocolList).toHaveBeenCalledWith(
        expect.objectContaining({
          symbol,
          accountId: query.accountId,
          networkId,
          filterNetworkId: networkId,
          includeWithdrawOnly: true,
          throwOnReadError: true,
        }),
      );
      expect(get).not.toHaveBeenCalled();
    },
  );

  it.each([
    { provider: 'Lido', networkId: 'evm--1', symbol: 'ETH', vault: undefined },
    query,
  ])(
    'rechecks $provider catalog deposits when registration closes during the display cache lifetime',
    async ({ provider, networkId, symbol, vault: selectedVault }) => {
      const { service, getProtocolList, protocol, page } = harness(provider);
      getProtocolList.mockRestore();
      mockStakeBuild(service);
      const client = axios.create();
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: page } });
      const registration = (group: EStakeProtocolGroupEnum) => ({
        data: {
          data: {
            protocols: [
              {
                ...protocol,
                network: { ...protocol.network, networkId },
                provider: { ...protocol.provider, vault: selectedVault, group },
              },
            ],
          },
        },
      });
      const post = jest
        .spyOn(client, 'post')
        .mockResolvedValue(registration(EStakeProtocolGroupEnum.Available));
      const selection = { accountId: query.accountId, networkId, symbol };
      const display = { ...selection, throwOnReadError: true };
      await expect(service.getProtocolList(display)).resolves.toHaveLength(1);
      await expect(service.getProtocolList(display)).resolves.toHaveLength(1);
      expect(post).toHaveBeenCalledTimes(1);

      const deposit = { ...selection, provider, fromDepositCatalog: true };
      const approve = { ...approval, ...deposit, vault: selectedVault };
      await expect(
        service.assertEarnApproval(approve),
      ).resolves.toBeUndefined();
      expect(post).toHaveBeenCalledTimes(2);

      post.mockResolvedValue(
        registration(EStakeProtocolGroupEnum.WithdrawOnly),
      );
      await expect(
        service.buildStakeTransaction({
          ...deposit,
          protocolVault: selectedVault,
          amount: '1',
        }),
      ).rejects.toThrow('Earn protocol is unavailable');
      await expect(service.assertEarnApproval(approve)).rejects.toThrow(
        'Earn protocol is unavailable',
      );
      const error = new Error('registration unavailable');
      post.mockRejectedValueOnce(error);
      await expect(service.assertEarnApproval(approve)).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(5);
      expect(get).toHaveBeenCalledTimes(1);
    },
  );

  it('also rejects an unknown vault when building an already-approved deposit', async () => {
    const { service } = harness();
    mockStakeBuild(service);
    await expect(
      service.buildStakeTransaction({
        ...query,
        protocolVault: attacker,
        amount: '1',
      }),
    ).rejects.toThrow('Earn protocol is unavailable');
  });

  it('fails closed when Unitas approval metadata is missing', async () => {
    const { service, page } = harness();
    page.approve = undefined;
    await expect(service.assertEarnApproval(approval)).rejects.toThrow();
  });
  it('approves the XGLD receipt for withdrawal, not the underlying asset', async () => {
    const { service } = harness();
    await expect(
      service.assertEarnApproval({
        ...approval,
        action: 'unstake',
        tokenAddress: receipt,
      }),
    ).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...approval, action: 'unstake' }),
    ).rejects.toThrow();
  });
  it('uses USDu claim metadata without forwarding validation-only fields to the API', async () => {
    const { service, get } = harness();
    jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
      getAccount: async () => ({ address: account }),
    } as unknown as Awaited<ReturnType<typeof vaultFactory.getVault>>);
    get.mockResolvedValue({
      data: {
        data: {
          items: [],
          claimApprove: { approveTarget: vault, tokenAddress: receipt },
        },
      },
    });
    await expect(
      service.assertEarnApproval({
        ...approval,
        action: 'claim',
        tokenAddress: receipt,
      }),
    ).resolves.toBeUndefined();
    const params = get.mock.calls[0][1].params;
    expect(params).not.toHaveProperty('spenderAddress');
    expect(params).not.toHaveProperty('action');
    await expect(
      service.assertEarnApproval({ ...approval, action: 'claim' }),
    ).rejects.toThrow();
  });
  it.each(['Spark', 'Morpho', 'Bitway', 'Lista'])(
    'preserves %s legacy authorization',
    async (provider) => {
      const { service } = harness(
        provider,
        provider === 'Lista' ? token : vault,
      );
      await expect(
        service.assertEarnApproval({ ...approval, provider }),
      ).resolves.toBeUndefined();
    },
  );
  it('authorizes only the PT paid to the Pendle router when selling for another token', async () => {
    const { service, page } = harness('Pendle');
    page.withdrawApprove = undefined;
    page.sell = {
      payButton: { data: { token: { info: { address: receipt } } } },
      receiveButton: { data: { token: { info: { address: token } } } },
    } as NonNullable<IEarnManagePageResponse['sell']>;
    const assets = jest.spyOn(service, 'getEarnAssetsList').mockResolvedValue({
      assets: [{ info: { address: token } }],
    } as Awaited<ReturnType<ServiceStaking['getEarnAssetsList']>>);
    const request = {
      ...approval,
      provider: 'Pendle',
      action: 'unstake' as const,
      tokenAddress: receipt,
      spenderAddress: PendleRouterContract,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...request, tokenAddress: token }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...request, spenderAddress: attacker }),
    ).rejects.toThrow();
    page.sell.payButton = undefined;
    await expect(service.assertEarnApproval(request)).rejects.toThrow();
    expect(assets).not.toHaveBeenCalled();
  });

  it('honors explicit Pendle withdrawal metadata and still pins the router', async () => {
    const { service, page } = harness('Pendle', PendleRouterContract);
    page.sell = {
      payButton: { data: { token: { info: { address: token } } } },
    } as NonNullable<IEarnManagePageResponse['sell']>;
    const request = {
      ...approval,
      provider: 'Pendle',
      action: 'unstake' as const,
      tokenAddress: receipt,
      spenderAddress: PendleRouterContract,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...request, tokenAddress: token }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...request, spenderAddress: attacker }),
    ).rejects.toThrow();
  });
  it('binds EtherFi approvals to the selected asset and LiquidRefer, including wrapped ETH', async () => {
    const { service, page, getProtocolList } = harness(
      'EtherFi',
      EtherFiLiquidReferContract,
    );
    const networkId = 'evm--1';
    getProtocolList.mockResolvedValue([
      {
        network: { networkId },
        provider: {
          name: 'EtherFi',
          vault,
          group: EStakeProtocolGroupEnum.Available,
        },
      } as IStakeProtocolListItem,
    ]);
    const request = {
      ...approval,
      networkId,
      provider: 'EtherFi',
      symbol: 'USDC',
      spenderAddress: EtherFiLiquidReferContract,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    await expect(
      service.assertEarnApproval({ ...request, tokenAddress: attacker }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...request, spenderAddress: vault }),
    ).rejects.toThrow();
    page.deposit!.data!.token!.info.isNative = true;
    await expect(
      service.assertEarnApproval({
        ...request,
        symbol: 'ETH',
        tokenAddress: EthereumWETH,
      }),
    ).resolves.toBeUndefined();
  });

  it('validates an alternate EtherFi input against the selected vault catalog', async () => {
    const { service, getProtocolList } = harness(
      'EtherFi',
      EtherFiLiquidReferContract,
    );
    const networkId = 'evm--1';
    getProtocolList.mockResolvedValue([
      {
        network: { networkId },
        provider: {
          name: 'EtherFi',
          vault,
          group: EStakeProtocolGroupEnum.Available,
        },
      } as IStakeProtocolListItem,
    ]);
    const assets = jest.spyOn(service, 'getEarnAssetsList').mockResolvedValue({
      assets: [{ info: { address: receipt } }],
    } as Awaited<ReturnType<ServiceStaking['getEarnAssetsList']>>);
    const request = {
      ...approval,
      networkId,
      provider: 'EtherFi',
      symbol: 'USDC',
      tokenAddress: receipt,
      spenderAddress: EtherFiLiquidReferContract,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    expect(assets).toHaveBeenCalledWith(
      expect.objectContaining({ vault, action: 'stake', forceRefresh: true }),
    );
    await expect(
      service.assertEarnApproval({ ...request, tokenAddress: attacker }),
    ).rejects.toThrow();
    await expect(
      service.assertEarnApproval({ ...request, vault: attacker }),
    ).rejects.toThrow();
  });

  it('rejects approval when the resolved account changes during validation', async () => {
    const { service } = harness();
    const accountService = service.backgroundApi.serviceAccount;
    jest
      .spyOn(accountService, 'getAccountAddressForApi')
      .mockResolvedValueOnce(account)
      .mockResolvedValueOnce(attacker);
    await expect(service.assertEarnApproval(approval)).rejects.toThrow(
      'Earn approval account changed',
    );
  });

  it('checks the registered EtherFi receipt when withdrawal approval comes from details', async () => {
    const { service, page } = harness('EtherFi');
    page.withdrawApprove = undefined;
    page.withdraw = {
      data: { token: { info: { address: vault } } },
    } as IEarnManagePageResponse['withdraw'];
    const getDetail = jest
      .spyOn(service, 'getProtocolDetailsV2')
      .mockResolvedValue({
        withdrawApprove: { tokenAddress: vault, approveTarget: receipt },
      } as Awaited<ReturnType<ServiceStaking['getProtocolDetailsV2']>>);
    const request = {
      ...approval,
      provider: 'EtherFi',
      action: 'unstake' as const,
      tokenAddress: vault,
      spenderAddress: receipt,
    };
    await expect(service.assertEarnApproval(request)).resolves.toBeUndefined();
    getDetail.mockResolvedValue({
      withdrawApprove: { tokenAddress: attacker, approveTarget: receipt },
    } as Awaited<ReturnType<ServiceStaking['getProtocolDetailsV2']>>);
    await expect(
      service.assertEarnApproval({ ...request, tokenAddress: attacker }),
    ).rejects.toThrow();
  });

  it('retains the supported wrapped token for Native multi-asset deposits', async () => {
    const { service } = harness('Native');
    jest.spyOn(service, 'getEarnAssetsList').mockResolvedValue({
      assets: [{ info: { address: receipt } }],
    } as Awaited<ReturnType<ServiceStaking['getEarnAssetsList']>>);
    await expect(
      service.assertEarnApproval({
        ...approval,
        provider: 'Native',
        tokenAddress: receipt,
      }),
    ).resolves.toBeUndefined();
  });
});
