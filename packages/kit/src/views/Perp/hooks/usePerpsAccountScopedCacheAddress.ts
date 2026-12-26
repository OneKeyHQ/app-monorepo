import { useMemo } from 'react';

import {
  getPerpsAccountDisplaySnapshotEntry,
  usePerpsAccountDisplaySnapshotAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector/atoms';
import {
  isPerpsAccountAddressMatched,
  isPerpsAccountSelectionResolved,
} from '../utils/accountScopedData';

function usePerpsAccountIdentity() {
  const [activeAccount] = usePerpsActiveAccountAtom();
  const { activeAccount: selectedWalletAccount } = useActiveAccount({ num: 0 });
  const { account, indexedAccount, ready } = selectedWalletAccount;
  const selectedId = indexedAccount?.id ?? account?.id;
  // A failed HD lookup can keep the indexed ID even when no address exists.
  const isAccountUnavailable = Boolean(
    selectedId && activeAccount.unavailableForAccountId === selectedId,
  );
  // A connected wallet can change addresses without changing its account id.
  const isExternal = Boolean(
    account?.id && accountUtils.isExternalAccount({ accountId: account.id }),
  );
  const addressMatches =
    !isExternal ||
    isPerpsAccountAddressMatched({
      activeAccountAddress: activeAccount.accountAddress,
      dataAccountAddress: account?.address,
    });
  const isAccountSelectionMatched =
    !isAccountUnavailable &&
    addressMatches &&
    isPerpsAccountSelectionResolved({
      selectedWalletReady: ready,
      selectAccountLoading: false,
      selectedAccountId: account?.id,
      selectedIndexedAccountId: indexedAccount?.id,
      activeAccountId: activeAccount.accountId,
      activeIndexedAccountId: activeAccount.indexedAccountId,
    });
  return {
    selectedWalletAccount,
    activeAddress: addressMatches ? activeAccount.accountAddress : null,
    isExternal,
    isAccountUnavailable,
    isAccountSelectionMatched,
  };
}

export function usePerpsAccountScopedCacheAddress() {
  const {
    selectedWalletAccount,
    activeAddress,
    isExternal,
    isAccountUnavailable,
    isAccountSelectionMatched,
  } = usePerpsAccountIdentity();
  const [displaySnapshot] = usePerpsAccountDisplaySnapshotAtom();

  return useMemo(() => {
    if (!selectedWalletAccount.ready || isAccountUnavailable) {
      return null;
    }
    if (isExternal || (activeAddress && isAccountSelectionMatched)) {
      return activeAddress;
    }

    return (
      getPerpsAccountDisplaySnapshotEntry({
        snapshot: displaySnapshot,
        indexedAccountId: selectedWalletAccount.indexedAccount?.id,
        accountId: selectedWalletAccount.account?.id,
        deriveType: selectedWalletAccount.deriveType,
      })?.account.accountAddress ?? null
    );
  }, [
    activeAddress,
    displaySnapshot,
    isAccountSelectionMatched,
    isAccountUnavailable,
    isExternal,
    selectedWalletAccount.account?.id,
    selectedWalletAccount.deriveType,
    selectedWalletAccount.indexedAccount?.id,
    selectedWalletAccount.ready,
  ]);
}

export function usePerpsAccountSelectionState() {
  const {
    selectedWalletAccount,
    isAccountUnavailable,
    isAccountSelectionMatched,
  } = usePerpsAccountIdentity();
  const [{ selectAccountLoading }] = usePerpsAccountLoadingInfoAtom();
  // A refresh of the same wallet suspends actions without changing ownership.
  const isAccountSelectionResolved =
    isAccountSelectionMatched && !selectAccountLoading;
  const isAccountSelectionPending =
    !selectedWalletAccount.ready ||
    selectAccountLoading ||
    (!isAccountSelectionResolved && !isAccountUnavailable);
  return {
    isAccountSelectionResolved,
    isAccountSelectionPending,
    isAccountSelectionMatched,
  };
}

export function useIsPerpsAccountSelectionResolved() {
  return usePerpsAccountSelectionState().isAccountSelectionResolved;
}
