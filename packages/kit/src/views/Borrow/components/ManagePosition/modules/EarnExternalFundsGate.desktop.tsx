import { useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner.desktop';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { isVerifiedEarnBalance } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/verifiedBalance';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { EarnAddFunds } from './EarnAddFunds';

import type { IEarnExternalFundsGateProps } from './EarnExternalFundsGate';

export function EarnExternalFundsGate({
  action = 'supply',
  accountId,
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  token,
  amount,
  formBalance,
  ownerCapability,
  children,
}: IEarnExternalFundsGateProps) {
  const owner = useVerifiedExternalWalletOwner(accountId);
  const { ownerToken, validationRevision, isReady, isCurrent, verifyCurrent } =
    owner;
  const key = JSON.stringify([
    action,
    accountId,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    token.address,
    token.networkId,
    token.decimals,
    token.isNative,
    ownerToken,
    validationRevision,
  ]);
  const scope = useCommittedEarnScopeGuard(key);
  const [result, setResult] = useState<{ key: string; balance: string }>();

  useEffect(() => {
    if (!isReady || !ownerToken) return undefined;
    let cancelled = false;
    const current = () =>
      !cancelled &&
      scope.isCurrent() &&
      isCurrent() &&
      (!ownerCapability || ownerCapability.isCurrent());
    const verify = async () => {
      if (!current() || !(await verifyCurrent())) return false;
      if (ownerCapability && !(await ownerCapability.verifyCurrent()))
        return false;
      return current();
    };
    const load = async () => {
      if (!(await verify())) return;
      const address =
        await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
      if (!address || !(await verify())) return;
      const page = await backgroundApiProxy.serviceStaking.getBorrowManagePage({
        accountId,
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
        (token.networkId && token.networkId !== networkId) ||
        actualToken.isNative !== token.isNative ||
        actualToken.decimals !== token.decimals ||
        normalize(actualToken.address) !== normalize(token.address)
      )
        return;
      if (current()) setResult({ key, balance: data.balance });
    };
    void load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    action,
    accountId,
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    token.address,
    token.networkId,
    token.decimals,
    token.isNative,
    ownerToken,
    isReady,
    isCurrent,
    verifyCurrent,
    ownerCapability,
    key,
    scope,
  ]);

  const balance =
    result?.key === key ? new BigNumber(result.balance) : undefined;
  const amountBN = new BigNumber(amount);
  if (
    balance &&
    isCurrent() &&
    (!ownerCapability || ownerCapability.isCurrent()) &&
    isVerifiedEarnBalance(formBalance) &&
    balance.eq(formBalance) &&
    amountBN.isFinite() &&
    amountBN.gt(balance)
  ) {
    return (
      <EarnAddFunds
        accountId={accountId}
        networkId={networkId}
        token={token}
        shortfall={amountBN.minus(balance).toFixed()}
        ownerCapability={ownerCapability}
      />
    );
  }
  return children;
}
