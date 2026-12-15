import { useCallback } from 'react';

import { useVerifiedExternalWalletOwner } from '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner';

import type { IManagePositionOwnerCapability } from '../types';

export type IUseExternalFundsBalanceParams = {
  // Counts only while the form can offer ways for its amount
  enabled: boolean;
  // The external wallet's account; any other account counts nothing
  accountId: string | undefined;
  // The form's balance, when it was read for this account and network
  verifiedBalance: string | undefined;
  ownerCapability?: IManagePositionOwnerCapability;
};

/**
 * What an external wallet holds, for the ways, and the owner checks a way
 * passes before it opens. The form reads its balance for the wallet's
 * verified owner, so that balance counts while the owner holds, with no
 * second read to disagree with it
 */
export function useExternalFundsBalance({
  enabled,
  accountId,
  verifiedBalance,
  ownerCapability,
}: IUseExternalFundsBalanceParams) {
  const {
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

  const balance =
    enabled && accountId && isReady && isCurrent()
      ? verifiedBalance
      : undefined;
  return { balance, isCurrent, verifyCurrent };
}
