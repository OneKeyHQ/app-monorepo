import { useCallback, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { isEarnOwnerGuardedAccount } from '@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard';
import {
  buildManagePageFirstFrameKey,
  readFirstFrame,
  warmFirstFrame,
} from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { ISupportedSymbol } from '@onekeyhq/shared/types/earn';
import {
  EManagePositionType,
  EStakeProtocolGroupEnum,
  type IEarnTokenInfo,
  type IEarnWithdrawActionIcon,
  type IProtocolInfo,
  type IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';

import { buildLocalTxStatusSyncId } from '../../../utils/utils';

import { resolveProviderWithdrawApproval } from './providerWithdrawApproval';
import {
  buildManagePageApproveInfo,
  buildManagePageRequestKey,
  isSupplyClosedForNoneHeld,
} from './useManagePage.utils';
import { isVerifiedEarnBalance } from './verifiedBalance';

export { EManagePositionType };

export type IManagePageExternalOwner = {
  ownerToken?: string;
  validationRevision: string;
  isReady: boolean;
  hasError: boolean;
  isCurrent: () => boolean;
  verifyCurrent: () => Promise<boolean>;
  retry: () => Promise<boolean>;
};

const alwaysCurrent = () => true;
const alwaysVerified = async () => true;
const noRetry = async () => false;

type IStakingService = typeof backgroundApiProxy.serviceStaking;

// A position's window as a hover on it warmed it: the form opens on it and
// reads again at once (WD-19)
type IManagePageFirstFrame = {
  earnAccount: NonNullable<
    Awaited<ReturnType<IStakingService['getEarnAccount']>>
  >;
  managePageData: Awaited<ReturnType<IStakingService['getManagePage']>>;
  protocolList: Awaited<ReturnType<IStakingService['getProtocolList']>>;
  requestKey: string;
  depositsEnabled?: boolean;
};

type IWarmManagePageParams = {
  accountId: string;
  indexedAccountId: string | undefined;
  networkId: string;
  symbol: ISupportedSymbol;
  provider: string;
  vault: string | undefined;
  type?: EManagePositionType;
  reserveAddress?: string;
  marketAddress?: string;
};

export function warmManagePageData(params: IWarmManagePageParams) {
  if (isEarnOwnerGuardedAccount(params.accountId)) {
    return Promise.resolve(undefined);
  }
  const type = params.type ?? EManagePositionType.Staking;
  const requestKey = buildManagePageRequestKey({ ...params, type });
  return warmFirstFrame(buildManagePageFirstFrameKey(requestKey), async () => {
    const { accountId, networkId, indexedAccountId, symbol, provider, vault } =
      params;
    const earnAccount = await backgroundApiProxy.serviceStaking.getEarnAccount({
      accountId,
      networkId,
      indexedAccountId,
      btcOnlyTaproot: true,
    });
    if (!earnAccount?.accountAddress) return undefined;
    if (type !== EManagePositionType.Staking) {
      const managePageData =
        await backgroundApiProxy.serviceStaking.getBorrowManagePage({
          accountId: earnAccount.accountId,
          networkId,
          provider,
          marketAddress: params.marketAddress || '',
          reserveAddress: params.reserveAddress || '',
          type,
        });
      return { earnAccount, managePageData, requestKey };
    }
    const needsVerifiedProtocol = earnUtils.shouldSendEarnProtocolVault({
      providerName: provider,
    });
    const [managePageData, protocolList, stakingConfig] = await Promise.all([
      backgroundApiProxy.serviceStaking.getManagePage({
        accountId: earnAccount.accountId,
        networkId,
        symbol,
        provider,
        vault,
        accountAddress: earnAccount.accountAddress,
        shareInFlight: true,
        publicKey: networkUtils.isBTCNetwork(networkId)
          ? earnAccount.account.pub
          : undefined,
      }),
      backgroundApiProxy.serviceStaking.getProtocolList({
        symbol,
        accountId: earnAccount.accountId,
        networkId,
        filterNetworkId: networkId,
        includeWithdrawOnly: true,
        skipStakingConfigFilter: needsVerifiedProtocol,
      }),
      needsVerifiedProtocol
        ? backgroundApiProxy.serviceStaking.getStakingConfigs({
            networkId,
            provider,
            symbol,
          })
        : undefined,
    ]);
    if (
      needsVerifiedProtocol &&
      !earnUtils.findEarnProtocol({
        protocols: protocolList ?? [],
        networkId,
        providerName: provider,
        protocolVault: vault,
      })
    )
      return undefined;
    const firstFrame: IManagePageFirstFrame = {
      earnAccount,
      managePageData,
      protocolList,
      requestKey,
      depositsEnabled: stakingConfig?.enabled === true,
    };
    return firstFrame;
  }).catch(() => undefined);
}

/**
 * Load account actions and protocol metadata, resolving missing receipt
 * approval from the same protocol's details. Missing accounts or failed
 * requests return no form data; request keys isolate protocol switches.
 */
export const useManagePage = ({
  depositOnly,
  catalogProtocol,
  accountId,
  networkId,
  indexedAccountId,
  symbol,
  provider,
  vault,
  type = EManagePositionType.Staking,
  reserveAddress,
  marketAddress,
  revalidateOnFocus = true,
  undefinedResultIfReRun = false,
  externalOwner,
}: {
  accountId: string;
  indexedAccountId: string | undefined;
  networkId: string;
  symbol: ISupportedSymbol;
  provider: string;
  vault: string | undefined;
  type?: EManagePositionType;
  reserveAddress?: string;
  marketAddress?: string;
  revalidateOnFocus?: boolean;
  undefinedResultIfReRun?: boolean;
  externalOwner?: IManagePageExternalOwner;
  catalogProtocol?: IStakeProtocolListItem;
  depositOnly?: boolean;
}) => {
  const { locale } = useIntl();
  const { id: currencyId } = useCurrency();
  // Fingerprint of the request params. Stamped onto each result so callers can
  // tell — synchronously, during render — whether the data on screen belongs to
  // the currently requested protocol. This closes the effect-ordering race on
  // protocol switch: child effects (e.g. allowance fetch) run before this
  // hook's own reload effect flips isLoading, so isLoading alone can't guard
  // the first render where fresh params meet stale data.
  const baseRequestKey = buildManagePageRequestKey({
    accountId,
    indexedAccountId,
    networkId,
    symbol,
    provider,
    vault,
    type,
    reserveAddress,
    marketAddress,
  });
  const isExternal = Boolean(
    externalOwner && accountUtils.isExternalAccount({ accountId }),
  );
  const ownerCurrent = isExternal ? externalOwner?.isCurrent : alwaysCurrent;
  const verifyOwner = isExternal
    ? externalOwner?.verifyCurrent
    : alwaysVerified;
  const ownerReady = !isExternal || Boolean(externalOwner?.isReady);
  const matchedOffer =
    type === EManagePositionType.Staking &&
    catalogProtocol?.symbol === symbol &&
    (!earnUtils.shouldSendEarnProtocolVault({ providerName: provider }) ||
      Boolean(vault)) &&
    catalogProtocol.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly
      ? earnUtils.findEarnProtocol({
          protocols: [catalogProtocol],
          networkId,
          providerName: provider,
          protocolVault: vault,
        })
      : undefined;
  const accountKey = isExternal
    ? JSON.stringify([baseRequestKey, externalOwner?.ownerToken])
    : baseRequestKey;
  const fromDepositCatalog = Boolean(matchedOffer);
  const requestKey = fromDepositCatalog ? `deposit:${accountKey}` : accountKey;
  const needsVerifiedProtocol =
    type === EManagePositionType.Staking &&
    earnUtils.shouldSendEarnProtocolVault({ providerName: provider });
  // Read once, as the window opens. A provider whose withdrawal approval
  // comes from its details, and an owner-checked external wallet, wait for
  // their own read.
  const [firstFrame] = useState(() =>
    !matchedOffer &&
    !isExternal &&
    type === EManagePositionType.Staking &&
    getEarnProtocol(provider).getWithdrawApprovalSource() !== 'detail'
      ? readFirstFrame<IManagePageFirstFrame>(
          buildManagePageFirstFrameKey(baseRequestKey),
        )
      : undefined,
  );
  const initResult = useMemo(() => {
    if (!firstFrame?.protocolList || firstFrame.requestKey !== requestKey) {
      return undefined;
    }
    return {
      managePageData: firstFrame.managePageData,
      protocolList: firstFrame.protocolList,
      earnAccount: firstFrame.earnAccount,
      requestKey: firstFrame.requestKey,
      depositsEnabled: firstFrame.depositsEnabled === true,
      withdrawApprove: firstFrame.managePageData.withdrawApprove,
      withdrawApprovalUnavailable: false,
    };
  }, [firstFrame, requestKey]);

  const explicitRefreshCount = useRef(0);
  const [allowanceRefreshVersion, setAllowanceRefreshVersion] = useState(0);
  const {
    result,
    isLoading = true,
    run,
  } = usePromiseResult(
    async () => {
      const shareInFlight = explicitRefreshCount.current === 0;
      // A read with nothing to show, settled for this request
      const emptyResult = () => ({
        managePageData: undefined,
        protocolList: undefined,
        earnAccount: undefined,
        withdrawApprove: undefined,
        withdrawApprovalUnavailable: undefined,
        requestKey,
      });
      const ownerErrorResult = () => ({
        managePageData: undefined,
        protocolList: undefined,
        earnAccount: undefined,
        withdrawApprove: undefined,
        withdrawApprovalUnavailable: undefined,
        ownerError: true,
        requestKey,
      });
      try {
        if (isExternal && !ownerCurrent?.()) return undefined;
        if (isExternal && !(await verifyOwner?.())) {
          return ownerCurrent?.() ? ownerErrorResult() : undefined;
        }
        const isBorrowType = [
          EManagePositionType.Supply,
          EManagePositionType.Borrow,
          EManagePositionType.Withdraw,
          EManagePositionType.Repay,
        ].includes(type);

        const earnAccount =
          await backgroundApiProxy.serviceStaking.getEarnAccount({
            accountId,
            networkId,
            indexedAccountId,
            btcOnlyTaproot: true,
          });

        // No address on this network: the page says so, for an external
        // wallet as for any other
        if (!earnAccount || !earnAccount.accountAddress) {
          return isExternal && ownerCurrent?.() ? emptyResult() : undefined;
        }

        if (isExternal) {
          if (!ownerCurrent?.()) return undefined;
          const currentAddress =
            await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
              accountId: earnAccount.accountId,
              networkId,
            });
          if (!ownerCurrent?.()) return undefined;
          if (!(await verifyOwner?.())) {
            return ownerCurrent?.() ? ownerErrorResult() : undefined;
          }
          if (!currentAddress) return emptyResult();
          const addressesMatch = networkUtils.isEvmNetwork({ networkId })
            ? currentAddress.toLowerCase() ===
              earnAccount.accountAddress.toLowerCase()
            : currentAddress === earnAccount.accountAddress;
          if (!ownerCurrent?.()) return undefined;
          if (!addressesMatch) return ownerErrorResult();
        }

        if (isBorrowType) {
          const managePageData =
            await backgroundApiProxy.serviceStaking.getBorrowManagePage({
              accountId: earnAccount.accountId,
              networkId,
              provider,
              marketAddress: marketAddress || '',
              reserveAddress: reserveAddress || '',
              ...(isExternal
                ? { expectedAccountAddress: earnAccount.accountAddress }
                : {}),
              type: type as 'supply' | 'withdraw' | 'borrow' | 'repay',
            });

          if (isExternal && !ownerCurrent?.()) return undefined;
          if (isExternal && !(await verifyOwner?.())) {
            return ownerCurrent?.() ? ownerErrorResult() : undefined;
          }
          if (isExternal && !ownerCurrent?.()) return undefined;

          return {
            managePageData,
            protocolList: undefined,
            earnAccount,
            requestKey,
            withdrawApprove: managePageData.withdrawApprove,
          };
        }

        // The protocol list needs the resolved account to include matured positions.
        const networkAccountId = earnAccount.accountId;
        const [managePageData, protocolList, stakingConfig] = await Promise.all(
          [
            backgroundApiProxy.serviceStaking.getManagePage({
              ...(fromDepositCatalog && { fromDepositCatalog }),
              accountId: networkAccountId,
              networkId,
              symbol,
              provider,
              vault,
              accountAddress: earnAccount.accountAddress,
              shareInFlight,
              publicKey: networkUtils.isBTCNetwork(networkId)
                ? earnAccount.account.pub
                : undefined,
            }),
            fromDepositCatalog && needsVerifiedProtocol
              ? undefined
              : backgroundApiProxy.serviceStaking.getProtocolList({
                  symbol,
                  accountId: networkAccountId,
                  networkId,
                  filterNetworkId: networkId,
                  includeWithdrawOnly: true,
                  skipStakingConfigFilter: needsVerifiedProtocol,
                  ...(fromDepositCatalog && { throwOnReadError: true }),
                }),
            // Its failure fails the read, which offers Retry, rather than
            // closing deposits without a word (G2.4)
            needsVerifiedProtocol
              ? backgroundApiProxy.serviceStaking.getStakingConfigs({
                  networkId,
                  provider,
                  symbol,
                })
              : undefined,
          ],
        );

        // A catalog form can only deposit. A separate withdrawal form
        // resolves its own receipt approval and matured positions.
        const { withdrawApprove, withdrawApprovalUnavailable } =
          fromDepositCatalog || !protocolList
            ? {
                withdrawApprove: managePageData.withdrawApprove,
                withdrawApprovalUnavailable: true,
              }
            : await resolveProviderWithdrawApproval({
                provider,
                networkId,
                symbol,
                vault,
                locale,
                currencyId,
                managePageData,
                protocolList,
              });

        if (isExternal && !ownerCurrent?.()) return undefined;
        if (isExternal && !(await verifyOwner?.())) {
          return ownerCurrent?.() ? ownerErrorResult() : undefined;
        }
        if (isExternal && !ownerCurrent?.()) return undefined;

        return {
          managePageData,
          protocolList,
          earnAccount,
          requestKey,
          depositsEnabled: stakingConfig?.enabled === true,
          withdrawApprove,
          withdrawApprovalUnavailable,
        };
      } catch {
        if (isExternal && !ownerCurrent?.()) return undefined;
        // Settle the result with the CURRENT requestKey on failure, so a
        // rejected switch does not keep the previous protocol's requestKey
        // (and the switch-loading confirm button) around. A failed read is
        // not the wallet's fault, external or not: the page offers Retry
        return { ...emptyResult(), loadFailed: true };
      }
    },
    [
      networkId,
      symbol,
      provider,
      vault,
      accountId,
      indexedAccountId,
      type,
      reserveAddress,
      marketAddress,
      requestKey,
      needsVerifiedProtocol,
      fromDepositCatalog,
      locale,
      currencyId,
      isExternal,
      ownerCurrent,
      verifyOwner,
    ],
    {
      watchLoading: true,
      revalidateOnFocus,
      undefinedResultIfReRun,
      initResult,
    },
  );

  const refresh = useCallback(
    async (...args: Parameters<typeof run>) => {
      // An explicit refresh after settlement must start a new read even if a
      // pre-operation preview of this same form is still pending.
      explicitRefreshCount.current += 1;
      try {
        await run(...args);
        setAllowanceRefreshVersion((version) => version + 1);
      } finally {
        explicitRefreshCount.current -= 1;
      }
    },
    [run],
  );

  const isCurrentResult =
    result?.requestKey === requestKey &&
    (!isExternal || Boolean(ownerCurrent?.()));
  const ownerError = Boolean(
    isExternal &&
    (externalOwner?.hasError ||
      (isCurrentResult &&
        result &&
        'ownerError' in result &&
        result.ownerError)),
  );
  const loadFailed = Boolean(
    isCurrentResult && result && 'loadFailed' in result && result.loadFailed,
  );
  // Only the catalog source changed at the phone breakpoint. Preserve the
  // mounted deposit input, but leave both actions locked until revalidated.
  const switchingCatalog = Boolean(
    depositOnly &&
    type === EManagePositionType.Staking &&
    result?.managePageData &&
    result.requestKey ===
      (fromDepositCatalog ? accountKey : `deposit:${accountKey}`) &&
    (!isExternal || (ownerReady && ownerCurrent?.())),
  );
  const displayResult =
    isCurrentResult || switchingCatalog ? result : undefined;
  const protocolList = displayResult?.protocolList;
  const earnAccount = displayResult?.earnAccount;
  // Catalog entries synthesize Available. Non-vault providers still need
  // the account's registered group, even when the manage page allows deposits.
  const matchingProtocol =
    (needsVerifiedProtocol ? matchedOffer : undefined) ??
    earnUtils.findEarnProtocol({
      protocols: protocolList ?? [],
      networkId,
      providerName: provider,
      protocolVault: vault,
    });
  const managePageData =
    switchingCatalog || !needsVerifiedProtocol || matchingProtocol
      ? displayResult?.managePageData
      : undefined;
  const withdrawApprove = managePageData ? result?.withdrawApprove : undefined;
  const withdrawApprovalUnavailable = Boolean(
    managePageData && result?.withdrawApprovalUnavailable,
  );
  const depositsEnabled =
    isCurrentResult && result && 'depositsEnabled' in result
      ? result.depositsEnabled
      : undefined;

  // True while the data on screen was fetched for different params (protocol
  // switch in flight). Computed during render — no effect-timing dependence.
  const isStaleData = isExternal
    ? !isCurrentResult
    : !!result && result.requestKey !== requestKey;

  const resolvedProtocolVault = useMemo(() => {
    if (!needsVerifiedProtocol) {
      return vault;
    }
    return switchingCatalog ? vault : matchingProtocol?.provider.vault;
  }, [matchingProtocol, needsVerifiedProtocol, switchingCatalog, vault]);

  const tokenInfo: IEarnTokenInfo | undefined = useMemo(() => {
    if (!managePageData) {
      return undefined;
    }

    const isSwapManagePage = !!(managePageData.buy || managePageData.sell);

    const actionData = (() => {
      // Borrow manage-page uses supply/borrow actions for the first tab.
      if (type === EManagePositionType.Withdraw) {
        return (
          managePageData.withdraw ??
          managePageData.supply ??
          managePageData.deposit
        );
      }
      if (type === EManagePositionType.Supply) {
        return (
          managePageData.supply ??
          managePageData.withdraw ??
          managePageData.deposit
        );
      }
      if (type === EManagePositionType.Repay) {
        return (
          managePageData.repay ??
          managePageData.borrow ??
          managePageData.deposit
        );
      }
      if (type === EManagePositionType.Borrow) {
        return (
          managePageData.borrow ??
          managePageData.repay ??
          managePageData.deposit
        );
      }
      if (isSwapManagePage) {
        return managePageData.buy?.payButton ?? managePageData.deposit;
      }
      return managePageData.deposit ?? managePageData.buy?.payButton;
    })();

    if (!actionData?.data?.token) {
      return undefined;
    }

    const rawBalance = actionData.data.balance;
    const balanceBN = new BigNumber(rawBalance || '0');
    const balanceParsed = balanceBN.isNaN() ? '0' : balanceBN.toFixed();
    const balanceVerified = isVerifiedEarnBalance(rawBalance);

    return {
      balanceParsed,
      balanceVerified,
      token: actionData.data.token.info,
      price: actionData.data.token.price,
      networkId,
      provider,
      vault: resolvedProtocolVault,
      // The account the balance was read for: on an HD wallet the route
      // names none, and the forms count balances against this one
      accountId: earnAccount?.accountId ?? accountId,
    };
  }, [
    managePageData,
    networkId,
    provider,
    resolvedProtocolVault,
    accountId,
    earnAccount?.accountId,
    type,
  ]);

  const protocolInfo: IProtocolInfo | undefined = useMemo(() => {
    if (!managePageData) {
      return undefined;
    }
    const isSwapManagePage = !!(managePageData.buy || managePageData.sell);

    // Get withdraw action from managePageData
    const withdrawAction = managePageData.withdraw as
      | IEarnWithdrawActionIcon
      | undefined;
    const approve = buildManagePageApproveInfo({
      approve: managePageData.approve,
      approveAsset: managePageData.approveAsset,
      approveTarget: managePageData.approveTarget,
    });
    if (approve && !managePageData.approve) {
      approve.allowance = managePageData.borrowAllowance ?? approve.allowance;
    }

    return {
      symbol,
      provider,
      ...(fromDepositCatalog && { fromDepositCatalog }),
      vault: resolvedProtocolVault,
      networkId,
      earnAccount,
      activeBalance:
        (isSwapManagePage
          ? managePageData.sell?.payButton?.data?.balance
          : undefined) ??
        managePageData.withdraw?.data?.balance ??
        managePageData.sell?.payButton?.data?.balance ??
        managePageData.repay?.data?.balance,
      stakeTag: buildLocalTxStatusSyncId({
        providerName: provider,
        tokenSymbol: symbol,
        protocolVault: resolvedProtocolVault,
      }),
      providerDetail: {
        name: matchingProtocol?.provider.name || provider,
        logoURI: matchingProtocol?.provider.logoURI || '',
      },
      // withdraw
      withdrawAction,
      overflowBalance: managePageData.nums?.overflow,
      maxUnstakeAmount: managePageData.nums?.maxUnstakeAmount,
      minUnstakeAmount: managePageData.nums?.minUnstakeAmount,
      // staking
      minTransactionFee: managePageData.nums?.minTransactionFee,
      remainingCap: managePageData.nums?.remainingCap,
      // claim
      claimable: managePageData.nums?.claimable,
      // input decimals restriction
      protocolInputDecimals: managePageData.nums?.protocolInputDecimals,
      // repay max input balance; repay-all debt semantics use debtBalance
      maxRepayBalance: managePageData.repay?.data?.maxBalance,
      // debt balance for collateral repay mode
      debtBalance: managePageData.debt?.data?.balance,
      needsSetupLut: managePageData.needsSetupLut,
      // supply max balance for supply max button
      maxSupplyBalance: managePageData.supply?.data?.maxBalance,
      receiptTokenRate:
        withdrawApprove?.receiptTokenRate ??
        matchingProtocol?.provider.receiptTokenRate ??
        matchingProtocol?.provider.morphoTokenRate,
      morphoTokenRate: matchingProtocol?.provider.morphoTokenRate,
      // approve
      approve,
      allowanceRefreshVersion,
      approveAsset: approve?.approveAsset ?? managePageData.approveAsset,
      borrowAllowance: managePageData.borrowAllowance,
      withdrawApprove,
    } as IProtocolInfo;
  }, [
    managePageData,
    fromDepositCatalog,
    matchingProtocol,
    symbol,
    provider,
    resolvedProtocolVault,
    networkId,
    earnAccount,
    withdrawApprove,
    allowanceRefreshVersion,
  ]);

  // Closed whatever the account holds
  const depositClosed = useMemo(() => {
    if (switchingCatalog || (fromDepositCatalog && !matchingProtocol))
      return true;
    if (isExternal && (!ownerReady || !isCurrentResult || !managePageData)) {
      return true;
    }
    if (!managePageData) {
      return false;
    }
    // Withdraw-only closes deposits for every provider (Babylon too), not
    // only a vault's; the server's own action flag may lag (G2.4)
    return (
      matchingProtocol?.provider.group ===
        EStakeProtocolGroupEnum.WithdrawOnly ||
      Boolean(needsVerifiedProtocol && !depositsEnabled)
    );
  }, [
    managePageData,
    fromDepositCatalog,
    needsVerifiedProtocol,
    depositsEnabled,
    switchingCatalog,
    matchingProtocol,
    isExternal,
    ownerReady,
    isCurrentResult,
  ]);

  const depositDisabled = useMemo(() => {
    if (depositClosed) {
      return true;
    }
    if (!managePageData) {
      return false;
    }
    const isSwapManagePage = !!(managePageData.buy || managePageData.sell);
    if (
      [EManagePositionType.Supply, EManagePositionType.Withdraw].includes(type)
    ) {
      return (
        managePageData.supply?.disabled ??
        managePageData.deposit?.disabled ??
        false
      );
    }
    if (
      [EManagePositionType.Borrow, EManagePositionType.Repay].includes(type)
    ) {
      return (
        managePageData.borrow?.disabled ??
        managePageData.deposit?.disabled ??
        false
      );
    }
    if (isSwapManagePage) {
      return (
        managePageData.buy?.payButton?.disabled ??
        managePageData.deposit?.disabled ??
        false
      );
    }
    return (
      managePageData.deposit?.disabled ??
      managePageData.buy?.payButton?.disabled ??
      false
    );
  }, [managePageData, type, depositClosed]);

  // Closed by the server only as the account holds none of the token, which
  // a form paying with another token doesn't need
  const depositNeedsHolding = useMemo(
    () => !depositClosed && isSupplyClosedForNoneHeld({ managePageData, type }),
    [depositClosed, managePageData, type],
  );

  const withdrawDisabled = useMemo(() => {
    if (isExternal && (!ownerReady || !isCurrentResult || !managePageData)) {
      return true;
    }
    if (withdrawApprovalUnavailable) {
      return true;
    }
    if (!managePageData) {
      return false;
    }
    const isSwapManagePage = !!(managePageData.buy || managePageData.sell);
    if (
      [EManagePositionType.Supply, EManagePositionType.Withdraw].includes(type)
    ) {
      return managePageData.withdraw?.disabled ?? false;
    }
    if (
      [EManagePositionType.Borrow, EManagePositionType.Repay].includes(type)
    ) {
      return (
        managePageData.repay?.disabled ??
        managePageData.withdraw?.disabled ??
        false
      );
    }
    if (isSwapManagePage) {
      return (
        managePageData.sell?.payButton?.disabled ??
        managePageData.withdraw?.disabled ??
        false
      );
    }
    return (
      managePageData.withdraw?.disabled ??
      managePageData.sell?.payButton?.disabled ??
      false
    );
  }, [
    managePageData,
    type,
    withdrawApprovalUnavailable,
    isExternal,
    ownerReady,
    isCurrentResult,
  ]);

  const alerts = useMemo(
    () => managePageData?.alerts || [],
    [managePageData?.alerts],
  );
  const alertsHolding = useMemo(
    () => managePageData?.alertsHolding || [],
    [managePageData?.alertsHolding],
  );
  const alertsStake = useMemo(
    () => managePageData?.alertsStake || [],
    [managePageData?.alertsStake],
  );
  const alertsWithdraw = useMemo(
    () => managePageData?.alertsWithdraw || [],
    [managePageData?.alertsWithdraw],
  );

  const ongoingValidator = useMemo(
    () => managePageData?.ongoingValidator,
    [managePageData?.ongoingValidator],
  );

  // The ADA form reads its delegate action directly instead of the deposit tab.
  const formData = useMemo(() => {
    if (!fromDepositCatalog || !depositClosed || !managePageData?.delegate) {
      return managePageData;
    }
    return {
      ...managePageData,
      delegate: { ...managePageData.delegate, disabled: true },
    };
  }, [depositClosed, fromDepositCatalog, managePageData]);

  return {
    managePageData: formData,
    isLoading:
      isLoading ||
      (isExternal && (!ownerReady || !isCurrentResult) && !ownerError),
    isStaleData,
    ownerError,
    loadFailed,
    retryOwner: externalOwner?.retry ?? noRetry,
    run: refresh,
    tokenInfo,
    earnAccount,
    protocolInfo,
    depositDisabled,
    depositNeedsHolding,
    withdrawDisabled: switchingCatalog || withdrawDisabled,
    withdrawApprovalUnavailable,
    alerts,
    alertsHolding,
    alertsStake,
    alertsWithdraw,
    ongoingValidator,
  };
};
