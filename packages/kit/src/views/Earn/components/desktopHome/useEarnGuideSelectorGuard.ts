import { useCallback, useMemo } from 'react';

import { useAccountSelectorContextData } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';

export type IEarnGuideSelectorGuardParams = {
  scope: string;
  currentScope: string;
  isScopePending?: boolean;
};
export type IEarnGuideSelectorGuard = {
  isCurrent: () => boolean;
  isOwnerCurrent: () => boolean;
};

export function useEarnGuideSelectorGuard({
  scope,
  currentScope,
  isScopePending,
}: IEarnGuideSelectorGuardParams): IEarnGuideSelectorGuard {
  // A native screen outside an account selector has no selection to follow
  // (useEarnSelectorRevision): there the scopes alone decide
  const hasSelector = Boolean(useAccountSelectorContextData().store);
  const {
    read,
    isCurrent: isSelectionCurrent,
    isOwnerCurrent,
  } = useEarnSelectorRevision();
  const isCurrent = useCallback(() => {
    if (!hasSelector) return !isScopePending && scope === currentScope;
    const { selected, active } = read();
    if (
      !isSelectionCurrent() ||
      isScopePending ||
      scope !== currentScope ||
      !active?.ready ||
      selected?.walletId !== active.wallet?.id
    )
      return false;
    const indexedId = selected?.indexedAccountId;
    const otherId = selected?.othersWalletAccountId;
    if (indexedId)
      return active.indexedAccount?.id === indexedId && scope === indexedId;
    if (otherId) {
      if ((active.dbAccount?.id ?? active.account?.id) !== otherId)
        return false;
      if (!active.account && !active.indexedAccount) return scope === 'none';
      // An external scope holds the wallet's Base address: it lasts while
      // the wallet holds the same addresses, through a chain switch too
      if (accountUtils.isExternalAccount({ accountId: otherId }))
        return isOwnerCurrent();
      return active.account?.id === scope;
    }
    return !active.account && !active.indexedAccount && scope === 'none';
  }, [
    currentScope,
    hasSelector,
    isOwnerCurrent,
    isSelectionCurrent,
    isScopePending,
    scope,
    read,
  ]);
  return useMemo(
    () => ({ isCurrent, isOwnerCurrent }),
    [isCurrent, isOwnerCurrent],
  );
}
