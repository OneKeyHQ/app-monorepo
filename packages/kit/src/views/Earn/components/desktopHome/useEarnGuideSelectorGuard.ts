import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { useAccountSelectorContextData } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';

import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
} from './externalGuideScopeRegistry';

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
    captured,
    read,
    isCurrent: isSelectionCurrent,
    isOwnerCurrent,
  } = useEarnSelectorRevision();
  const externalSnapshot = useSyncExternalStore(
    subscribeExternalGuideScope,
    getExternalGuideScopeSnapshot,
    getExternalGuideScopeSnapshot,
  );
  const external = Boolean(
    !captured.selected?.indexedAccountId &&
    captured.selected?.othersWalletAccountId &&
    accountUtils.isExternalAccount({
      accountId: captured.selected.othersWalletAccountId,
    }),
  );
  const externalGeneration = external ? externalSnapshot.generation : undefined;
  const externalIdentityGeneration = external
    ? externalSnapshot.identityGeneration
    : undefined;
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
    const currentExternal = external
      ? getExternalGuideScopeSnapshot()
      : undefined;
    if (
      currentExternal &&
      (currentExternal.generation !== externalGeneration ||
        currentExternal.identityGeneration !== externalIdentityGeneration)
    )
      return false;
    if (indexedId)
      return active.indexedAccount?.id === indexedId && scope === indexedId;
    if (otherId) {
      if ((active.dbAccount?.id ?? active.account?.id) !== otherId)
        return false;
      if (!active.account && !active.indexedAccount) return scope === 'none';
      if (accountUtils.isExternalAccount({ accountId: otherId }))
        return currentExternal?.verifiedScope === scope;
      return active.account?.id === scope;
    }
    return !active.account && !active.indexedAccount && scope === 'none';
  }, [
    currentScope,
    external,
    hasSelector,
    externalGeneration,
    externalIdentityGeneration,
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
