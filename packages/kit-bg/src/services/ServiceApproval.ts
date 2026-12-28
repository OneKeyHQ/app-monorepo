import { isNil, uniqBy } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getNetworksSupportBulkRevokeApproval } from '@onekeyhq/shared/src/config/presetNetworks';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { TX_RISKY_LEVEL_SPAM } from '@onekeyhq/shared/src/walletConnect/constant';
import type {
  IContractApproval,
  IEip7702Delegation,
  IFetchAccountApprovalsParams,
  IFetchAccountApprovalsResponse,
} from '@onekeyhq/shared/types/approval';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';

import ServiceBase from './ServiceBase';

@backgroundClass()
class ServiceApproval extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  async getDelegationCode(networkId: string, owner: string): Promise<string> {
    const [result] = await this.backgroundApi.serviceDApp.proxyRPCCall<string>({
      networkId,
      origin: '',
      request: {
        method: 'eth_getCode',
        params: [owner, 'latest'],
        jsonrpc: '2.0',
        id: 1,
      },
    });
    const code: unknown = await result;
    if (typeof code !== 'string' || !/^0x[0-9a-f]*$/i.test(code))
      throw new OneKeyLocalError({
        message: 'Unable to verify delegation',
        key: ETranslations.global_an_error_occurred_desc,
      });
    return code.toLowerCase();
  }

  async checkRevokeDelegationResult({
    networkId,
    owner,
  }: {
    networkId: string;
    owner: string;
  }) {
    const code = await this.getDelegationCode(networkId, owner);
    defaultLogger.approval.revokeSuggestion.revokeDelegation({
      networkId,
      stage: code === '0x' ? 'cleared' : 'stillDelegated',
    });
  }

  async canRevokeDelegation(accountId: string) {
    if (
      accountUtils.isHdAccount({ accountId }) ||
      accountUtils.isImportedAccount({ accountId })
    )
      return true;
    // Only the OneKey device keyring signs the authorization. A third-party
    // keyring would sign the transaction without it.
    return (
      accountUtils.isHwAccount({ accountId }) &&
      !(await this.backgroundApi.serviceAccount.isThirdPartyHwByWalletId({
        walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
      }))
    );
  }

  @backgroundMethod()
  async buildRevokeDelegationTx({
    accountId,
    networkId,
    delegateAddress,
  }: IEip7702Delegation): Promise<IUnsignedTxPro> {
    if (
      !networkUtils.isEvmNetwork({ networkId }) ||
      !(await this.canRevokeDelegation(accountId))
    ) {
      throw new OneKeyLocalError({
        message: 'EIP-7702 revocation is unavailable for this account',
        key: ETranslations.wallet_unsupported_network_desc,
      });
    }
    const { delegations } = await this.fetchAccountApprovals({
      accountId,
      networkId,
      indexedAccountId: undefined,
    });
    const current = delegations.find(
      (item) =>
        item.delegateAddress.toLowerCase() === delegateAddress.toLowerCase(),
    );
    if (current?.isPending)
      throw new OneKeyLocalError({
        message: 'Delegation revocation is pending',
        key: ETranslations.global_pending,
      });
    if (!current)
      throw new OneKeyLocalError({
        message: 'Delegation changed. Refresh approvals.',
        key: ETranslations.global_an_error_occurred_desc,
      });
    const { owner } = current;
    const [nonce, code] = await Promise.all([
      this.backgroundApi.serviceSend.getNextNonce({
        accountId,
        networkId,
        accountAddress: owner,
      }),
      this.getDelegationCode(networkId, owner),
    ]);
    if (code !== `0xef0100${current.delegateAddress.slice(2).toLowerCase()}`) {
      throw new OneKeyLocalError({
        message: 'Delegation changed. Refresh approvals.',
        key: ETranslations.global_an_error_occurred_desc,
      });
    }
    const chainId = networkUtils.getNetworkChainId({ networkId });
    const { ZERO_DELEGATE } =
      await import('@onekeyhq/core/src/chains/evm/sdkEvm/revokeDelegation');
    return {
      uuid: generateUUID(),
      accountId,
      networkId,
      nonce,
      encodedTx: {
        from: owner,
        to: owner,
        value: '0x0',
        data: '0x',
        txType: 4,
        nonce,
        chainId,
        authorizationList: [
          {
            chainId,
            address: ZERO_DELEGATE,
            nonce: `0x${(nonce + 1).toString(16)}`,
          },
        ],
      },
      revokeDelegation: {
        delegateAddress: current.delegateAddress,
        riskReason: current.riskReason,
        title: appLocale.intl.formatMessage({
          id: ETranslations.approval__eip7702_revoke__action,
        }),
      },
    };
  }

  // The networks this account can be asked for approvals on, each with the
  // account to ask. A standalone account (imported, watch-only, external)
  // answers only for networks of its own chain. An HD or hardware account
  // answers only where its address is created.
  @backgroundMethod()
  public async getApprovalQueryAccounts({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId: string | undefined;
  }): Promise<Record<string, string>> {
    const { serviceAccount, serviceNetwork } = this.backgroundApi;
    const networkIds = Object.keys(getNetworksSupportBulkRevokeApproval());
    let queryAccountIds: (string | undefined)[] = [];

    if (indexedAccountId) {
      const { accounts } =
        await serviceAccount.getAccountsInSameIndexedAccountId({
          indexedAccountId,
        });
      const createdAccountIds = new Set(accounts.map((account) => account.id));
      queryAccountIds = await Promise.all(
        networkIds.map(async (networkId) => {
          const deriveType = await serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId,
          });
          const dbAccountId =
            await serviceAccount.getDbAccountIdFromIndexedAccountId({
              indexedAccountId,
              networkId,
              deriveType,
            });
          return createdAccountIds.has(dbAccountId) ? dbAccountId : undefined;
        }),
      );
    } else {
      const account = accountId
        ? await serviceAccount.getDBAccountSafe({ accountId })
        : undefined;
      if (account) {
        queryAccountIds = networkIds.map((networkId) =>
          accountUtils.isAccountCompatibleWithNetwork({ account, networkId })
            ? account.id
            : undefined,
        );
      }
    }

    const result: Record<string, string> = {};
    networkIds.forEach((networkId, index) => {
      const queryAccountId = queryAccountIds[index];
      if (queryAccountId) {
        result[networkId] = queryAccountId;
      }
    });
    return result;
  }

  @backgroundMethod()
  public async fetchAccountApprovals(params: IFetchAccountApprovalsParams) {
    const { accountId, networkId, indexedAccountId, networksEnabledOnly } =
      params;

    let queries: {
      accountAddress: string;
      networkId: string;
      accountId: string;
      withPermit2: boolean;
    }[] = [];
    const networksSupportBulkRevokeApproval =
      getNetworksSupportBulkRevokeApproval();

    if (networkUtils.isAllNetwork({ networkId })) {
      const { allNetworkAccounts } =
        await this.backgroundApi.serviceAllNetwork.buildAllNetworkAccountsForApiParam(
          {
            accountId,
            networkId,
            indexedAccountId,
            excludeIncompatibleWithWalletAccounts: true,
            withoutAccountId: false,
            networksEnabledOnly,
          },
        );
      queries = allNetworkAccounts.flatMap(
        ({
          accountId: itemAccountId,
          networkId: itemNetworkId,
          accountAddress,
        }) => {
          if (
            !networksSupportBulkRevokeApproval[itemNetworkId] ||
            !itemAccountId ||
            !accountAddress
          ) {
            return [];
          }
          return [
            {
              accountId: itemAccountId,
              networkId: itemNetworkId,
              accountAddress,
              withPermit2: true,
            },
          ];
        },
      );
    } else {
      let accountAddress = params.accountAddress;
      if (!accountAddress) {
        accountAddress =
          await this.backgroundApi.serviceAccount.getAccountAddressForApi({
            accountId,
            networkId,
          });
      }

      queries.push({
        accountAddress,
        networkId,
        accountId,
        withPermit2: Boolean(networksSupportBulkRevokeApproval[networkId]),
      });
    }

    if (queries.length === 0) {
      return {
        delegations: [],
        contractApprovals: [],
        tokenMap: {},
        contractMap: {},
      };
    }

    const client = await this.getClient(EServiceEndpointEnum.Wallet);

    const headers =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      });
    const listPath = '/wallet/v1/account/token-approval/list';
    type IListResponse = { data: IFetchAccountApprovalsResponse };
    const resp = networkUtils.isAllNetwork({ networkId })
      ? await client.post<IListResponse>(listPath, { queries }, { headers })
      : await client.get<IListResponse>(listPath, {
          headers,
          params: {
            networkId,
            accountAddress: queries[0].accountAddress,
            withPermit2: queries[0].withPermit2,
          },
        });

    const { erc7702Delegator, erc7702DelegatorMap, contractMap } =
      resp.data.data;
    const delegations: IEip7702Delegation[] = [];
    queries.forEach((query) => {
      const delegator =
        erc7702DelegatorMap?.[
          `${query.networkId}_${query.accountAddress.toLowerCase()}`
        ] ?? (queries.length === 1 ? erc7702Delegator : undefined);
      if (
        !delegator ||
        !/^0x[0-9a-f]{40}$/i.test(delegator.address) ||
        /^0x0{40}$/i.test(delegator.address)
      )
        return;
      const info =
        contractMap?.[`${query.networkId}_${delegator.address.toLowerCase()}`];
      delegations.push({
        networkId: query.networkId,
        accountId: query.accountId,
        owner: query.accountAddress,
        delegateAddress:
          info?.tip?.toLowerCase() === delegator.address.toLowerCase()
            ? info.tip
            : delegator.address,
        label: info?.label,
        logoURI: info?.logoURI,
        riskReason: delegator.riskReason?.trim() || undefined,
      });
    });

    if (delegations.length) {
      await Promise.all(
        delegations.map(async (delegation) => {
          delegation.canRevoke = await this.canRevokeDelegation(
            delegation.accountId,
          );
        }),
      );
      const pending =
        await this.backgroundApi.simpleDb.localHistory.getAccountsLocalHistoryPendingTxs(
          delegations.map(({ owner, networkId: id }) => ({
            networkId: id,
            accountAddress: owner,
          })),
        );
      for (const delegation of delegations) {
        delegation.isPending = pending.some(
          ({ decodedTx }) =>
            decodedTx.txParseType === EParseTxType.RevokeDelegation &&
            decodedTx.networkId === delegation.networkId &&
            decodedTx.owner.toLowerCase() === delegation.owner.toLowerCase(),
        );
      }
    }

    const contractApprovals = resp.data.data.contractApprovals ?? [];

    const riskApprovals: IContractApproval[] = [];
    const normalApprovals: IContractApproval[] = [];

    // 90 days
    const inactiveApprovalTime = timerUtils.getTimeDurationMs({ day: 90 });
    const now = Date.now();

    for (const item of contractApprovals) {
      const query = queries.find((q) => q.networkId === item.networkId) as {
        accountId: string;
        networkId: string;
        accountAddress: string;
      };

      if (item.highestRiskLevel >= TX_RISKY_LEVEL_SPAM) {
        riskApprovals.push({
          ...item,
          accountId: query.accountId,
          owner: query.accountAddress,
          isRiskContract: true,
        });
      } else {
        normalApprovals.push({
          ...item,
          accountId: query.accountId,
          owner: query.accountAddress,
          isInactiveApproval:
            now - item.latestApprovalTime > inactiveApprovalTime,
        });
      }
    }

    return {
      ...resp.data.data,
      delegations,
      contractApprovals: [
        ...riskApprovals.toSorted(
          (a, b) => b.latestApprovalTime - a.latestApprovalTime,
        ),
        ...normalApprovals.toSorted(
          (a, b) => b.latestApprovalTime - a.latestApprovalTime,
        ),
      ],
    };
  }

  @backgroundMethod()
  async shouldShowRiskApprovalsRevokeSuggestion({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    let xfp: string | undefined;

    if (!accountUtils.isOthersAccount({ accountId })) {
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
        walletId,
      });
      xfp = wallet?.xfp;
    }

    const config =
      await this.backgroundApi.simpleDb.approval.getRiskApprovalsRevokeSuggestionConfig(
        {
          accountId,
          indexedAccountId,
          xfp,
        },
      );
    if (config && config.lastShowTime) {
      const { approvalResurfaceDays } =
        await this.getApprovalResurfaceDaysConfig();
      const interval = Date.now() - config.lastShowTime;
      if (
        interval > timerUtils.getTimeDurationMs({ day: approvalResurfaceDays })
      ) {
        return true;
      }
      return false;
    }

    return true;
  }

  @backgroundMethod()
  async shouldShowInactiveApprovalsRevokeSuggestion({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    let xfp: string | undefined;

    if (!accountUtils.isOthersAccount({ accountId })) {
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
        walletId,
      });
      xfp = wallet?.xfp;
    }
    const config =
      await this.backgroundApi.simpleDb.approval.getInactiveApprovalsRevokeSuggestionConfig(
        {
          accountId,
          indexedAccountId,
          xfp,
        },
      );
    if (config && config.lastShowTime) {
      const interval = Date.now() - config.lastShowTime;
      const { approvalResurfaceDays } =
        await this.getApprovalResurfaceDaysConfig();
      if (
        interval > timerUtils.getTimeDurationMs({ day: approvalResurfaceDays })
      ) {
        return true;
      }
      return false;
    }

    return true;
  }

  @backgroundMethod()
  async shouldShowInactiveApprovalsAlert({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    const config =
      await this.backgroundApi.simpleDb.approval.getInactiveApprovalsAlertConfig(
        {
          networkId,
          accountId,
        },
      );
    if (config && config.lastShowTime) {
      const interval = Date.now() - config.lastShowTime;
      const { approvalAlertResurfaceDays } =
        await this.getApprovalResurfaceDaysConfig();
      if (
        interval >
        timerUtils.getTimeDurationMs({ day: approvalAlertResurfaceDays })
      ) {
        return true;
      }
      return false;
    }

    return true;
  }

  @backgroundMethod()
  async shouldShowRiskApprovalsAlert({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    const config =
      await this.backgroundApi.simpleDb.approval.getRiskApprovalsAlertConfig({
        networkId,
        accountId,
      });
    if (config && config.lastShowTime) {
      const interval = Date.now() - config.lastShowTime;
      const { approvalAlertResurfaceDays } =
        await this.getApprovalResurfaceDaysConfig();
      if (
        interval >
        timerUtils.getTimeDurationMs({ day: approvalAlertResurfaceDays })
      ) {
        return true;
      }
      return false;
    }

    return true;
  }

  // The home dot treats a review on All Networks as covering every network,
  // while a single-network review only covers that network.
  @backgroundMethod()
  async shouldShowRiskApprovalsDot({
    networkId,
    accountId,
    indexedAccountId,
    accountAddress,
  }: {
    networkId: string;
    accountId: string;
    indexedAccountId?: string;
    accountAddress?: string;
  }) {
    const { approvalAlertResurfaceDays } =
      await this.getApprovalResurfaceDaysConfig();
    const resurfaceMs = timerUtils.getTimeDurationMs({
      day: approvalAlertResurfaceDays,
    });
    const now = Date.now();
    const countStaleReviews = async (
      targets: { networkId: string; accountId: string }[],
    ) => {
      const reviewTimes =
        await this.backgroundApi.simpleDb.approval.getRiskApprovalsLastReviewTimes(
          targets,
        );
      return reviewTimes.filter(
        (time) => isNil(time) || now - time > resurfaceMs,
      ).length;
    };

    const isAllNetwork = networkUtils.isAllNetwork({ networkId });
    const coveringTargets = [{ networkId, accountId }];
    if (!isAllNetwork) {
      const allNetworkAccountId = await this._getAllNetworkAccountIdSafe({
        accountId,
        indexedAccountId,
      });
      if (allNetworkAccountId) {
        coveringTargets.push({
          networkId: getNetworkIdsMap().onekeyall,
          accountId: allNetworkAccountId,
        });
      }
    }
    // Skip the approvals request while a covering review is still fresh.
    if ((await countStaleReviews(coveringTargets)) < coveringTargets.length) {
      return false;
    }

    const { contractApprovals, delegations } = await this.fetchAccountApprovals(
      {
        networkId,
        accountId,
        indexedAccountId,
        accountAddress,
      },
    );
    const riskApprovals = [
      ...contractApprovals.filter((item) => item.isRiskContract),
      ...delegations.filter((item) => item.riskReason),
    ];
    if (riskApprovals.length === 0) {
      return false;
    }
    if (!isAllNetwork) {
      return true;
    }
    const riskTargets = uniqBy(
      riskApprovals,
      (item) => `${item.networkId}_${item.accountId}`,
    ).map((item) => ({ networkId: item.networkId, accountId: item.accountId }));
    return (await countStaleReviews(riskTargets)) > 0;
  }

  async _getAllNetworkAccountIdSafe({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    if (accountUtils.isOthersAccount({ accountId })) {
      return accountId;
    }
    if (!indexedAccountId) {
      return undefined;
    }
    try {
      return await this.backgroundApi.serviceAccount.getDbAccountIdFromIndexedAccountId(
        {
          indexedAccountId,
          networkId: getNetworkIdsMap().onekeyall,
          deriveType: 'default',
        },
      );
    } catch {
      return undefined;
    }
  }

  @backgroundMethod()
  async markRiskApprovalsDotSeen({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    await this.backgroundApi.simpleDb.approval.updateRiskApprovalsDotConfig({
      networkId,
      accountId,
    });
  }

  @backgroundMethod()
  async updateRiskApprovalsRevokeSuggestionConfig({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    let xfp: string | undefined;

    if (!accountUtils.isOthersAccount({ accountId })) {
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
        walletId,
      });
      xfp = wallet?.xfp;
    }

    await this.backgroundApi.simpleDb.approval.updateRiskApprovalsRevokeSuggestionConfig(
      {
        accountId,
        indexedAccountId,
        xfp,
      },
    );
  }

  @backgroundMethod()
  async updateInactiveApprovalsRevokeSuggestionConfig({
    accountId,
    indexedAccountId,
  }: {
    accountId: string;
    indexedAccountId?: string;
  }) {
    let xfp: string | undefined;

    if (!accountUtils.isOthersAccount({ accountId })) {
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
        walletId,
      });
      xfp = wallet?.xfp;
    }
    await this.backgroundApi.simpleDb.approval.updateInactiveApprovalsRevokeSuggestionConfig(
      {
        accountId,
        indexedAccountId,
        xfp,
      },
    );
  }

  @backgroundMethod()
  async updateInactiveApprovalsAlertConfig({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    await this.backgroundApi.simpleDb.approval.updateInactiveApprovalsAlertConfig(
      {
        networkId,
        accountId,
      },
    );
  }

  @backgroundMethod()
  async updateRiskApprovalsAlertConfig({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    await this.backgroundApi.simpleDb.approval.updateRiskApprovalsAlertConfig({
      networkId,
      accountId,
    });
  }

  @backgroundMethod()
  async updateApprovalResurfaceDaysConfig({
    approvalResurfaceDays,
    approvalAlertResurfaceDays,
  }: {
    approvalResurfaceDays: number;
    approvalAlertResurfaceDays: number;
  }) {
    await this.backgroundApi.simpleDb.approval.updateApprovalResurfaceDaysConfig(
      {
        approvalResurfaceDays,
        approvalAlertResurfaceDays,
      },
    );
  }

  @backgroundMethod()
  async getApprovalResurfaceDaysConfig() {
    return (
      (await this.backgroundApi.simpleDb.approval.getApprovalResurfaceDaysConfig()) ?? {
        approvalResurfaceDays: 14,
        approvalAlertResurfaceDays: 30,
      }
    );
  }
}

export default ServiceApproval;
