import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';

import ServiceApproval from './ServiceApproval';

const mockPost = jest.fn();
const mockGet = jest.fn();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }

    getClient = async () => ({ post: mockPost, get: mockGet });
  },
}));

const ALL_NETWORK_ID = getNetworkIdsMap().onekeyall;
const ETH = getNetworkIdsMap().eth;
const TRON = getNetworkIdsMap().trx;
const BTC = getNetworkIdsMap().btc;
const LIST_PATH = '/wallet/v1/account/token-approval/list';

const HD_EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
const HD_TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const HD_ALL_NETWORK_ACCOUNT = 'hd-1--allnetwork-0';
// Placeholder addresses: a TRON address is base58 and case sensitive.
const EVM_OWNER = '0x1111111111111111111111111111111111111111';
const TRON_OWNER = 'TOwnerAddressMixedCase1111111111111';
const TRON_TOKEN = 'TTokenAddressMixedCase111111111111';
const TRON_SPENDER = 'TSpenderAddressMixedCase1111111111';

function tronApproval(latestApprovalTime: number) {
  return {
    networkId: TRON,
    contractAddress: TRON_SPENDER,
    latestApprovalTime,
    highestRiskLevel: 0,
    approvals: [
      {
        networkId: TRON,
        tokenAddress: TRON_TOKEN,
        spenderAddress: TRON_SPENDER,
        allowance: '1',
        allowanceParsed: '1',
        isInfiniteAmount: false,
        time: latestApprovalTime,
        riskLevel: 0,
      },
    ],
  };
}

function createService({
  allNetworkAccounts = [],
}: {
  allNetworkAccounts?: {
    accountId?: string;
    networkId: string;
    accountAddress: string;
  }[];
}) {
  const buildAllNetworkAccountsForApiParam = jest.fn(async () => ({
    allNetworkAccounts,
  }));
  const getAccountAddressForApi = jest.fn(async () => TRON_OWNER);
  const service = new ServiceApproval({
    backgroundApi: {
      serviceAllNetwork: { buildAllNetworkAccountsForApiParam },
      serviceAccount: { getAccountAddressForApi },
      serviceAccountProfile: { _getWalletTypeHeader: async () => ({}) },
    },
  });
  return {
    service,
    buildAllNetworkAccountsForApiParam,
    getAccountAddressForApi,
  };
}

describe('ServiceApproval.fetchAccountApprovals with a TRON account', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockGet.mockReset();
  });

  it('lists approvals on TRON mainnet', () => {
    expect(getNetworksSupportBulkRevokeApproval()[TRON]).toBe(true);
  });

  it('asks All Networks for the TRON account next to the EVM one', async () => {
    const now = Date.now();
    mockPost.mockResolvedValue({
      data: {
        data: {
          contractApprovals: [
            tronApproval(now - 2000),
            {
              ...tronApproval(now - 1000),
              networkId: ETH,
              contractAddress: '0x2222222222222222222222222222222222222222',
            },
          ],
          tokenMap: { [`${TRON}_${TRON_TOKEN}`]: { price: '1' } },
          contractMap: {},
        },
      },
    });
    const { service } = createService({
      allNetworkAccounts: [
        {
          accountId: HD_EVM_ACCOUNT,
          networkId: ETH,
          accountAddress: EVM_OWNER,
        },
        // No approvals are listed on this network, so it is not asked for.
        { accountId: 'hd-1--btc', networkId: BTC, accountAddress: 'bc1q' },
        {
          accountId: HD_TRON_ACCOUNT,
          networkId: TRON,
          accountAddress: TRON_OWNER,
        },
      ],
    });

    const result = await service.fetchAccountApprovals({
      accountId: HD_ALL_NETWORK_ACCOUNT,
      networkId: ALL_NETWORK_ID,
      indexedAccountId: 'hd-1--0',
    });

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledWith(
      LIST_PATH,
      {
        queries: [
          {
            accountId: HD_EVM_ACCOUNT,
            networkId: ETH,
            accountAddress: EVM_OWNER,
            withPermit2: true,
          },
          {
            accountId: HD_TRON_ACCOUNT,
            networkId: TRON,
            // Sent as the account holds it: lowercasing would name another address.
            accountAddress: TRON_OWNER,
            withPermit2: true,
          },
        ],
      },
      { headers: {} },
    );
    // Each approval is signed for by the account of its own network.
    expect(
      result.contractApprovals.map(({ networkId, accountId, owner }) => ({
        networkId,
        accountId,
        owner,
      })),
    ).toEqual([
      { networkId: ETH, accountId: HD_EVM_ACCOUNT, owner: EVM_OWNER },
      { networkId: TRON, accountId: HD_TRON_ACCOUNT, owner: TRON_OWNER },
    ]);
    // TRON has no EIP-7702 delegation to list.
    expect(result.delegations).toEqual([]);
    expect(result.tokenMap).toEqual({
      [`${TRON}_${TRON_TOKEN}`]: { price: '1' },
    });
  });

  it('asks for nothing when no account is on a network with approvals', async () => {
    const { service } = createService({
      allNetworkAccounts: [
        { accountId: 'hd-1--btc', networkId: BTC, accountAddress: 'bc1q' },
      ],
    });

    await expect(
      service.fetchAccountApprovals({
        accountId: HD_ALL_NETWORK_ACCOUNT,
        networkId: ALL_NETWORK_ID,
        indexedAccountId: 'hd-1--0',
      }),
    ).resolves.toEqual({
      delegations: [],
      contractApprovals: [],
      tokenMap: {},
      contractMap: {},
    });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('asks the TRON network alone for a watch-only TRON account', async () => {
    const watchingAccount = `watching--195--${TRON_OWNER}`;
    mockGet.mockResolvedValue({
      data: {
        data: {
          contractApprovals: [tronApproval(Date.now() - 1000)],
          tokenMap: {},
          contractMap: {},
        },
      },
    });
    const { service, getAccountAddressForApi } = createService({});

    const result = await service.fetchAccountApprovals({
      accountId: watchingAccount,
      networkId: TRON,
      indexedAccountId: undefined,
    });

    expect(getAccountAddressForApi).toHaveBeenCalledWith({
      accountId: watchingAccount,
      networkId: TRON,
    });
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockGet).toHaveBeenCalledWith(LIST_PATH, {
      headers: {},
      params: {
        networkId: TRON,
        accountAddress: TRON_OWNER,
        withPermit2: true,
      },
    });
    expect(result.contractApprovals).toEqual([
      expect.objectContaining({
        networkId: TRON,
        accountId: watchingAccount,
        owner: TRON_OWNER,
        contractAddress: TRON_SPENDER,
      }),
    ]);
  });
});
