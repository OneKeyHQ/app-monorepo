import { useCallback, useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { isVerifiedEarnBalance } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/verifiedBalance';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import type { IManagePositionOwnerCapability } from '../types';

export type IUseExternalFundsBalanceParams = {
  // Reads only while the form can offer ways for its amount
  enabled: boolean;
  // The external wallet's account; any other account reads nothing
  accountId: string | undefined;
  action: 'supply' | 'repay';
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  token: IToken | undefined;
  // The form's own balance: the owner-bound one counts only while both agree
  formBalance: string;
  ownerCapability?: IManagePositionOwnerCapability;
};

/**
 * An external wallet's balance as the market reads it for the wallet's
 * current owner, and the owner checks a way has to pass before it opens. The
 * form's balance may still be the one of the address the wallet had before,
 * so what is short is only counted from a read bound to the owner that holds.
 */
export function useExternalFundsBalance({
  enabled,
  accountId,
  action,
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  token,
  formBalance,
  ownerCapability,
}: IUseExternalFundsBalanceParams) {
  const {
    ownerToken,
    validationRevision,
    isReady,
    isCurrent: isOwnerCurrent,
    verifyCurrent: verifyOwnerCurrent,
  } = useVerifiedExternalWalletOwner(accountId);
  const isCurrent = useCallback(
    () => isOwnerCurrent() && (!ownerCapability || ownerCapability.isCurrent()),
    [isOwnerCurrent, ownerCapability],
  );
  const verifyCurrent = useCallback(async () => {
    if (!isCurrent() || !(await verifyOwnerCurrent())) return false;
    if (ownerCapability && !(await ownerCapability.verifyCurrent()))
      return false;
    return isCurrent();
  }, [isCurrent, ownerCapability, verifyOwnerCurrent]);

  const tokenAddress = token?.address;
  const tokenNetworkId = token?.networkId;
  const tokenDecimals = token?.decimals;
  const tokenIsNative = token?.isNative;
  // A new form balance (funds that arrived) is read again for its owner
  const key = JSON.stringify([
    action,
    accountId,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    tokenAddress,
    tokenNetworkId,
    tokenDecimals,
    tokenIsNative,
    ownerToken,
    validationRevision,
    formBalance,
  ]);
  const scope = useCommittedEarnScopeGuard(key);
  const [result, setResult] = useState<{ key: string; balance: string }>();

  useEffect(() => {
    if (
      !enabled ||
      !accountId ||
      tokenAddress === undefined ||
      !isReady ||
      !ownerToken
    )
      return undefined;
    const ownerAccountId = accountId;
    const expectedTokenAddress = tokenAddress;
    let cancelled = false;
    const current = () => !cancelled && scope.isCurrent() && isCurrent();
    const verify = async () =>
      current() && (await verifyCurrent()) && current();
    const load = async () => {
      if (!(await verify())) return;
      const address =
        await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
          accountId: ownerAccountId,
          networkId,
        });
      if (!address || !(await verify())) return;
      const page = await backgroundApiProxy.serviceStaking.getBorrowManagePage({
        accountId: ownerAccountId,
        networkId,
        provider,
        marketAddress,
        reserveAddress,
        type: action,
        expectedAccountAddress: address,
      });
      if (!(await verify())) return;
      const data = page[action]?.data;
      const actualToken = data?.token?.info;
      const normalize = (value: string) =>
        networkUtils.isEvmNetwork({ networkId }) ? value.toLowerCase() : value;
      if (
        !data ||
        !actualToken ||
        !isVerifiedEarnBalance(data.balance) ||
        (actualToken.networkId && actualToken.networkId !== networkId) ||
        (tokenNetworkId && tokenNetworkId !== networkId) ||
        actualToken.isNative !== tokenIsNative ||
        actualToken.decimals !== tokenDecimals ||
        normalize(actualToken.address) !== normalize(expectedTokenAddress)
      )
        return;
      if (current()) setResult({ key, balance: data.balance });
    };
    void load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    action,
    accountId,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    tokenAddress,
    tokenNetworkId,
    tokenDecimals,
    tokenIsNative,
    ownerToken,
    isReady,
    isCurrent,
    verifyCurrent,
    key,
    scope,
  ]);

  const balance =
    enabled &&
    result?.key === key &&
    isCurrent() &&
    isVerifiedEarnBalance(formBalance) &&
    new BigNumber(result.balance).eq(formBalance)
      ? result.balance
      : undefined;
  return { balance, isCurrent, verifyCurrent };
}
