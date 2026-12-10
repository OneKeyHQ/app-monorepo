import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { isEligibilitySponsored } from '@onekeyhq/kit-bg/src/services/utils/earnSponsorUtils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import { isEarnFeeShownAsSponsored } from '../../../Staking/components/EstimateNetworkFee/useEarnFeeSponsored';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { useEarnAccount } from '../../../Staking/hooks/useEarnAccount';
import { useEarnWays } from '../EarnWaysRow/useEarnWays';

import {
  EARN_GUIDE_PROVIDER,
  EARN_GUIDE_SUGGESTED_GAS,
  EARN_GUIDE_SYMBOL,
  EARN_GUIDE_VAULT,
  getDesktopGuideScope,
  getEarnGuideNetworkId,
} from './earnGuide.utils';
import { earnGuideStore } from './earnGuideStore';
import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
} from './externalGuideScopeRegistry';

import type { IEarnGuide } from './earnGuideStore';
import type { IEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';
import type { IEarnWayNeed } from '../EarnWaysRow/earnWays.types';

const POLL_MS = 8000;

type INativeResult = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  token?: IToken;
};

/**
 * What the guide's window reads for the account on Base: its ETH (polled
 * while the fee step waits), whether the deposit would be sponsored, and the
 * fee step's ways (Card or Another wallet, GUIDE-09)
 */
export function useEarnFloatingGuideActions({
  guide,
  enabled,
  selectorGuard,
}: {
  guide: IEarnGuide;
  enabled: boolean;
  selectorGuard: IEarnGuideSelectorGuard;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const networkId = getEarnGuideNetworkId();
  // A window the guide is not on reads nothing for it
  const { earnAccount, isLoading: accountLoading } = useEarnAccount({
    networkId: enabled ? networkId : undefined,
  });
  const walletId = activeAccount.wallet?.id;
  const accountId = earnAccount?.accountId;
  const accountAddress = earnAccount?.accountAddress;
  const indexedAccountId = selectedAccount.indexedAccountId;
  // A position paid its fee, so the fee step is done with it too
  const feeCovered = guide.flow.done.fee;
  const externalScopeSnapshot = useSyncExternalStore(
    subscribeExternalGuideScope,
    getExternalGuideScopeSnapshot,
    getExternalGuideScopeSnapshot,
  );
  const external = Boolean(
    !indexedAccountId &&
    accountUtils.isExternalAccount({
      accountId: selectedAccount.othersWalletAccountId ?? '',
    }),
  );
  const expectedScope = getDesktopGuideScope({
    indexedAccountId,
    accountId: selectedAccount.othersWalletAccountId,
    baseAccountId: accountId,
    baseAddress: accountAddress,
    accountLoading,
  });
  const externalScopeIsCurrent = useCallback(() => {
    if (!external) return true;
    const current = getExternalGuideScopeSnapshot();
    return (
      current.generation === externalScopeSnapshot.generation &&
      current.verifiedScope === expectedScope.scope
    );
  }, [expectedScope.scope, external, externalScopeSnapshot.generation]);
  const activeAccountMatchesSelection = indexedAccountId
    ? activeAccount.indexedAccount?.id === indexedAccountId
    : Boolean(
        selectedAccount.othersWalletAccountId &&
        (activeAccount.dbAccount?.id ?? activeAccount.account?.id) ===
          selectedAccount.othersWalletAccountId,
      );
  const usable = Boolean(
    guide.live?.hasWallet &&
    guide.live.scope === guide.scope &&
    !expectedScope.isPending &&
    expectedScope.scope === guide.scope &&
    externalScopeIsCurrent() &&
    !guide.live.isWatching &&
    activeAccountMatchesSelection &&
    walletId &&
    earnAccount?.walletId === walletId &&
    accountId &&
    accountAddress &&
    !accountLoading,
  );
  const key = JSON.stringify([
    guide.scope,
    walletId,
    selectedAccount.indexedAccountId,
    selectedAccount.othersWalletAccountId,
    activeAccount.indexedAccount?.id,
    activeAccount.dbAccount?.id,
    activeAccount.account?.id,
    activeAccount.deriveType,
    accountId,
    accountAddress,
    networkId,
    guide.live?.hasWallet,
    guide.live?.isWatching,
    external ? externalScopeSnapshot.generation : undefined,
  ]);
  const scope = useCommittedEarnScopeGuard(key);
  useLayoutEffect(() => {
    // Account IDs for imported wallets can survive an address change.
    if (enabled) earnGuideStore.setPolledGas(undefined);
  }, [enabled, key]);
  const [native, setNative] = useState<INativeResult>();
  const nativeToken = native?.owner === scope ? native.token : undefined;

  useEffect(() => {
    if (!enabled || !usable || !accountId || !selectorGuard.isCurrent())
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    void backgroundApiProxy.serviceToken
      .getNativeToken({ accountId, networkId })
      .then(
        (token) => {
          if (!stopped && isCurrent())
            setNative({
              owner: scope,
              token:
                token?.isNative &&
                (!token.networkId || token.networkId === networkId)
                  ? token
                  : undefined,
            });
        },
        () => {
          if (!stopped && isCurrent()) setNative({ owner: scope });
        },
      );
    return () => {
      stopped = true;
    };
  }, [accountId, enabled, key, networkId, scope, selectorGuard, usable]);

  const guideScope = guide.scope;
  const earnBaseAccount = earnAccount?.account;
  // One read of ETH on Base for the guide: its own poll while the fee step
  // waits, and the fee ways' check once a way ran
  const readGas = useCallback(async () => {
    if (!usable || !earnBaseAccount || !selectorGuard.isCurrent()) return;
    const isScopeCurrent = scope.capture();
    try {
      const result =
        await backgroundApiProxy.serviceAccountProfile.fetchAccountNativeBalance(
          { account: earnBaseAccount, networkId },
        );
      const amount =
        result.balanceParsed === undefined
          ? undefined
          : new BigNumber(result.balanceParsed);
      const numericAmount = amount?.toNumber();
      if (
        amount?.isFinite() &&
        !amount.isNegative() &&
        numericAmount !== undefined &&
        Number.isFinite(numericAmount) &&
        isScopeCurrent() &&
        selectorGuard.isCurrent()
      )
        earnGuideStore.setPolledGas({
          scope: guideScope,
          amount: numericAmount,
        });
    } catch {
      /* A failed read is not a zero balance. */
    }
  }, [earnBaseAccount, guideScope, networkId, scope, selectorGuard, usable]);

  useEffect(() => {
    if (
      !enabled ||
      !usable ||
      !earnBaseAccount ||
      feeCovered ||
      !selectorGuard.isCurrent()
    )
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      await readGas();
      if (!stopped && isCurrent())
        timer = setTimeout(() => void run(), POLL_MS);
    };
    void run();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    earnBaseAccount,
    enabled,
    feeCovered,
    readGas,
    scope,
    selectorGuard,
    usable,
  ]);

  // Whether the deposit would be sponsored decides whether the guide needs
  // the fee step (G1.6). Read as the guide shows; the background keeps a good
  // answer until it expires. An approval comes first for a new depositor, so
  // it has to be covered too, and the confirmation page must waive the fee
  // as the form's fee row would (WAYS-05). Any doubt or failure counts as
  // not sponsored, which keeps the fee step
  const [{ useGasAccountByDefault }] = useSettingsPersistAtom();
  useEffect(() => {
    if (
      !enabled ||
      !usable ||
      !accountId ||
      !accountAddress ||
      !selectorGuard.isCurrent()
    )
      return undefined;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && selectorGuard.isCurrent();
    let stopped = false;
    const settle = (sponsored: boolean) => {
      if (!stopped && isCurrent())
        earnGuideStore.setSponsor({ scope: guideScope, sponsored });
    };
    const read = async () => {
      const eligibility =
        await backgroundApiProxy.serviceStaking.getSponsorEligibility({
          networkId,
          accountAddress,
          provider: EARN_GUIDE_PROVIDER,
          symbol: EARN_GUIDE_SYMBOL,
          vault: EARN_GUIDE_VAULT,
          action: 'deposit',
        });
      if (!isEligibilitySponsored(eligibility, true)) return false;
      const customRpc =
        await backgroundApiProxy.serviceCustomRpc.getCustomRpcForNetwork(
          networkId,
        );
      return isEarnFeeShownAsSponsored({
        sponsor: eligibility,
        needsApproval: true,
        isExternalAccount: accountUtils.isExternalAccount({ accountId }),
        isWatchingAccount: accountUtils.isWatchingAccount({ accountId }),
        isCustomRpcEnabled: Boolean(customRpc?.rpc && customRpc.enabled),
        useGasAccountByDefault,
      });
    };
    void read().then(settle, () => settle(false));
    return () => {
      stopped = true;
    };
  }, [
    accountAddress,
    accountId,
    enabled,
    guideScope,
    networkId,
    scope,
    selectorGuard,
    usable,
    useGasAccountByDefault,
  ]);

  // What the fee step lacks: the amount the hint suggests until ETH on Base
  // covers the fee ('0' then, so a way that ran can say it came in)
  const polledGas = guide.polledGas;
  const feeNeed = useMemo<IEarnWayNeed | undefined>(() => {
    if (!usable || !nativeToken || !accountId || !walletId) return undefined;
    return {
      token: nativeToken,
      networkId,
      accountId,
      walletId,
      indexedAccountId,
      amount: feeCovered ? '0' : EARN_GUIDE_SUGGESTED_GAS,
      held:
        polledGas === undefined
          ? undefined
          : new BigNumber(polledGas).toFixed(),
    };
  }, [
    accountId,
    feeCovered,
    indexedAccountId,
    nativeToken,
    networkId,
    polledGas,
    usable,
    walletId,
  ]);
  const isWayCurrent = useCallback(
    () =>
      enabledRef.current &&
      selectorGuard.isCurrent() &&
      externalScopeIsCurrent(),
    [externalScopeIsCurrent, selectorGuard],
  );
  // Card or Another wallet, as a form offers them when its fee coin is short
  // and nothing else in the wallet can cover it (GUIDE-09)
  const feeWays = useEarnWays({
    need: feeNeed,
    purpose: 'fee',
    refresh: readGas,
    isCurrent: isWayCurrent,
    enabled: enabled && usable,
  });

  return {
    feeWays,
    // The account the guide's ways and Pay with read, once it is usable
    account:
      usable && accountId && walletId
        ? { accountId, walletId, indexedAccountId }
        : undefined,
  };
}
