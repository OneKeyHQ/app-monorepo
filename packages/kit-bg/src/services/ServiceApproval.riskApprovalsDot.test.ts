import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';

import ServiceApproval from './ServiceApproval';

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
  },
}));

const NOW = 1_800_000_000_000;
const DAY_MS = timerUtils.getTimeDurationMs({ day: 1 });
const ALL_NETWORK_ID = getNetworkIdsMap().onekeyall;
const ETH = 'evm--1';
const BSC = 'evm--56';
const HD_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
const HD_BSC_ACCOUNT = "hd-1--m/44'/60'/0'/0/0--bsc";
const HD_ALL_NETWORK_ACCOUNT = 'hd-1--allnetwork-0';
const IMPORTED_ACCOUNT = 'imported--60--0xabc';

type ITarget = { networkId: string; accountId: string };

function createService({
  reviewTimes = {},
  riskApprovals = [],
  delegations = [],
}: {
  reviewTimes?: Record<string, number>;
  riskApprovals?: ITarget[];
  delegations?: (ITarget & { riskReason?: string })[];
}) {
  const getDbAccountIdFromIndexedAccountId = jest.fn(
    async () => HD_ALL_NETWORK_ACCOUNT,
  );
  const service = new ServiceApproval({
    backgroundApi: {
      simpleDb: {
        approval: {
          getApprovalResurfaceDaysConfig: jest.fn(async () => ({
            approvalResurfaceDays: 14,
            approvalAlertResurfaceDays: 30,
          })),
          getRiskApprovalsLastReviewTimes: jest.fn(async (targets: ITarget[]) =>
            targets.map(
              ({ networkId, accountId }) =>
                reviewTimes[`${networkId}_${accountId}`],
            ),
          ),
        },
      },
      serviceAccount: { getDbAccountIdFromIndexedAccountId },
    },
  });
  const fetchAccountApprovals = jest
    .spyOn(service, 'fetchAccountApprovals')
    .mockResolvedValue({
      delegations,
      contractApprovals: [
        { networkId: ETH, accountId: HD_ACCOUNT, isRiskContract: false },
        ...riskApprovals.map((item) => ({ ...item, isRiskContract: true })),
      ],
    } as unknown as Awaited<
      ReturnType<ServiceApproval['fetchAccountApprovals']>
    >);
  return { service, getDbAccountIdFromIndexedAccountId, fetchAccountApprovals };
}

const reviewedDaysAgo = (days: number) => NOW - days * DAY_MS;

describe('ServiceApproval.shouldShowRiskApprovalsDot', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('single network', () => {
    const params = {
      networkId: ETH,
      accountId: HD_ACCOUNT,
      indexedAccountId: 'hd-1--0',
    };
    const riskApprovals = [{ networkId: ETH, accountId: HD_ACCOUNT }];

    it('stays hidden without risk approvals', async () => {
      const { service } = createService({});
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        false,
      );
    });

    it('includes risky delegations even without token approvals', async () => {
      const { service } = createService({
        delegations: [{ ...riskApprovals[0], riskReason: 'risk' }],
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        true,
      );
    });

    it('shows the dot when never reviewed', async () => {
      const { service } = createService({ riskApprovals });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        true,
      );
    });

    it('hides the dot within the resurface window without fetching', async () => {
      const { service, fetchAccountApprovals } = createService({
        riskApprovals,
        reviewTimes: { [`${ETH}_${HD_ACCOUNT}`]: reviewedDaysAgo(29) },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        false,
      );
      expect(fetchAccountApprovals).not.toHaveBeenCalled();
    });

    it('shows the dot again after the resurface window', async () => {
      const { service } = createService({
        riskApprovals,
        reviewTimes: { [`${ETH}_${HD_ACCOUNT}`]: reviewedDaysAgo(31) },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        true,
      );
    });

    it('hides the dot when All Networks was reviewed for the HD account', async () => {
      const { service, getDbAccountIdFromIndexedAccountId } = createService({
        riskApprovals,
        reviewTimes: {
          [`${ALL_NETWORK_ID}_${HD_ALL_NETWORK_ACCOUNT}`]: reviewedDaysAgo(1),
        },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        false,
      );
      expect(getDbAccountIdFromIndexedAccountId).toHaveBeenCalledWith({
        indexedAccountId: 'hd-1--0',
        networkId: ALL_NETWORK_ID,
        deriveType: 'default',
      });
    });

    it('hides the dot when All Networks was reviewed for an imported account', async () => {
      const { service, getDbAccountIdFromIndexedAccountId } = createService({
        riskApprovals: [{ networkId: ETH, accountId: IMPORTED_ACCOUNT }],
        reviewTimes: {
          [`${ALL_NETWORK_ID}_${IMPORTED_ACCOUNT}`]: reviewedDaysAgo(1),
        },
      });
      await expect(
        service.shouldShowRiskApprovalsDot({
          networkId: ETH,
          accountId: IMPORTED_ACCOUNT,
        }),
      ).resolves.toBe(false);
      expect(getDbAccountIdFromIndexedAccountId).not.toHaveBeenCalled();
    });

    it('still shows the dot when only another network was reviewed', async () => {
      const { service } = createService({
        riskApprovals,
        reviewTimes: { [`${BSC}_${HD_BSC_ACCOUNT}`]: reviewedDaysAgo(1) },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        true,
      );
    });
  });

  describe('All Networks', () => {
    const params = {
      networkId: ALL_NETWORK_ID,
      accountId: HD_ALL_NETWORK_ACCOUNT,
      indexedAccountId: 'hd-1--0',
    };
    const riskApprovals = [
      { networkId: ETH, accountId: HD_ACCOUNT },
      { networkId: ETH, accountId: HD_ACCOUNT },
      { networkId: BSC, accountId: HD_BSC_ACCOUNT },
    ];

    it('hides the dot when All Networks was reviewed', async () => {
      const { service, fetchAccountApprovals } = createService({
        riskApprovals,
        reviewTimes: {
          [`${ALL_NETWORK_ID}_${HD_ALL_NETWORK_ACCOUNT}`]: reviewedDaysAgo(1),
        },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        false,
      );
      expect(fetchAccountApprovals).not.toHaveBeenCalled();
    });

    it('hides the dot when every risky network was reviewed individually', async () => {
      const { service } = createService({
        riskApprovals,
        reviewTimes: {
          [`${ETH}_${HD_ACCOUNT}`]: reviewedDaysAgo(1),
          [`${BSC}_${HD_BSC_ACCOUNT}`]: reviewedDaysAgo(2),
        },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        false,
      );
    });

    it('shows the dot when a risky network was not reviewed', async () => {
      const { service } = createService({
        riskApprovals,
        reviewTimes: { [`${ETH}_${HD_ACCOUNT}`]: reviewedDaysAgo(1) },
      });
      await expect(service.shouldShowRiskApprovalsDot(params)).resolves.toBe(
        true,
      );
    });
  });
});

describe('EIP-7702 approval response and transaction preparation', () => {
  const owner = '0x1111111111111111111111111111111111111111';
  const delegateAddress = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const params = {
    accountId: HD_ACCOUNT,
    networkId: ETH,
    indexedAccountId: undefined,
  };
  const row = { accountId: HD_ACCOUNT, networkId: ETH, owner, delegateAddress };

  function setup(data: Record<string, unknown>) {
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          contractApprovals: [],
          tokenMap: {},
          contractMap: {},
          ...data,
        },
      },
    });
    const parseTransaction = jest.fn().mockResolvedValue({
      type: EParseTxType.RevokeDelegation,
      display: { title: 'Revoke delegation' },
    });
    const pending = jest.fn().mockResolvedValue([]);
    const isThirdPartyHwByWalletId = jest.fn().mockResolvedValue(false);
    const service = new ServiceApproval({
      backgroundApi: {
        serviceAccountProfile: { _getWalletTypeHeader: jest.fn() },
        serviceAccount: {
          getAccountAddressForApi: jest.fn().mockResolvedValue(owner),
          isThirdPartyHwByWalletId,
        },
        serviceAllNetwork: {
          buildAllNetworkAccountsForApiParam: jest.fn().mockResolvedValue({
            allNetworkAccounts: [
              { accountId: HD_ACCOUNT, networkId: ETH, accountAddress: owner },
              {
                accountId: HD_BSC_ACCOUNT,
                networkId: BSC,
                accountAddress: owner,
              },
            ],
          }),
        },
        simpleDb: {
          localHistory: { getAccountsLocalHistoryPendingTxs: pending },
        },
        serviceSend: { getNextNonce: jest.fn().mockResolvedValue(255) },
        serviceSignatureConfirm: { parseTransaction },
        serviceDApp: {
          proxyRPCCall: jest
            .fn()
            .mockResolvedValue([`0xef0100${delegateAddress.slice(2)}`]),
        },
      },
    });
    const get = jest.fn(post);
    service.getClient = jest.fn().mockResolvedValue({ post, get });
    return {
      service,
      pending,
      parseTransaction,
      get,
      post,
      isThirdPartyHwByWalletId,
    };
  }

  it('reads a single-network delegation without token approvals and marks a matching pending revoke', async () => {
    const { service, pending, get } = setup({
      erc7702Delegator: { address: delegateAddress, riskReason: '  flagged  ' },
      contractMap: { [`${ETH}_${delegateAddress}`]: { label: 'Delegate' } },
    });
    pending.mockResolvedValue([
      {
        decodedTx: {
          networkId: ETH,
          owner,
          txParseType: EParseTxType.RevokeDelegation,
        },
      },
    ]);
    const { delegations, contractApprovals } =
      await service.fetchAccountApprovals(params);
    expect(delegations).toEqual([
      {
        ...row,
        label: 'Delegate',
        riskReason: 'flagged',
        isPending: true,
        canRevoke: true,
      },
    ]);
    expect(contractApprovals).toEqual([]);
    expect(get).toHaveBeenCalledWith(
      '/wallet/v1/account/token-approval/list',
      expect.objectContaining({
        params: { networkId: ETH, accountAddress: owner, withPermit2: true },
      }),
    );
    await expect(service.buildRevokeDelegationTx(row)).rejects.toThrow(
      'pending',
    );
  });

  it('joins batched rows to the exact owner and chain, ignoring ambiguous single-network data', async () => {
    const { service } = setup({
      erc7702Delegator: { address: owner },
      erc7702DelegatorMap: {
        [`${BSC}_${owner}`]: { address: delegateAddress },
      },
    });
    const { delegations } = await service.fetchAccountApprovals({
      ...params,
      networkId: ALL_NETWORK_ID,
    });
    expect(delegations).toEqual([
      {
        ...row,
        accountId: HD_BSC_ACCOUNT,
        networkId: BSC,
        isPending: false,
        canRevoke: true,
      },
    ]);
  });

  it.each([
    {},
    {
      erc7702Delegator: {
        address: '0x0000000000000000000000000000000000000000',
      },
    },
  ])('keeps the legacy list when no delegation is present', async (data) => {
    const { service, pending } = setup(data);
    await expect(service.fetchAccountApprovals(params)).resolves.toMatchObject({
      delegations: [],
      contractApprovals: [],
    });
    expect(pending).not.toHaveBeenCalled();
  });

  it('builds the unsigned revocation for TxConfirm before requesting transaction parsing', async () => {
    const { service, parseTransaction } = setup({
      erc7702Delegator: { address: delegateAddress },
    });
    const result = await service.buildRevokeDelegationTx({
      ...row,
      owner: delegateAddress,
    });
    expect(result).toMatchObject({
      revokeDelegation: { delegateAddress },
      encodedTx: {
        from: owner,
        to: owner,
        nonce: 255,
        txType: 4,
        authorizationList: [
          {
            address: '0x0000000000000000000000000000000000000000',
            nonce: '0x100',
            chainId: '1',
          },
        ],
      },
    });
    expect(parseTransaction).not.toHaveBeenCalled();
  });

  it('builds the revocation for a OneKey hardware account only', async () => {
    const hwRow = { ...row, accountId: HD_ACCOUNT.replace(/^hd-/, 'hw-') };
    const { service, isThirdPartyHwByWalletId } = setup({
      erc7702Delegator: { address: delegateAddress },
    });
    await expect(service.buildRevokeDelegationTx(hwRow)).resolves.toMatchObject(
      {
        accountId: hwRow.accountId,
        revokeDelegation: { delegateAddress },
      },
    );

    const hwParams = { ...params, accountId: hwRow.accountId };
    await expect(
      service.fetchAccountApprovals(hwParams),
    ).resolves.toMatchObject({ delegations: [{ canRevoke: true }] });

    isThirdPartyHwByWalletId.mockResolvedValue(true);
    await expect(service.buildRevokeDelegationTx(hwRow)).rejects.toThrow(
      'EIP-7702 revocation is unavailable for this account',
    );
    // Lists hide Revoke for the accounts preparation rejects.
    await expect(
      service.fetchAccountApprovals(hwParams),
    ).resolves.toMatchObject({ delegations: [{ canRevoke: false }] });
  });
});
