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
  const selectedId =
    selectedWalletAccount.indexedAccount?.id ??
    selectedWalletAccount.account?.id;
  // A failed HD lookup can keep the indexed ID even when no address exists.
  const isAccountUnavailable = Boolean(
    selectedId && activeAccount.unavailableForAccountId === selectedId,
  );
  return { activeAccount, selectedWalletAccount, isAccountUnavailable };
}

export function usePerpsAccountScopedCacheAddress() {
  const { activeAccount, selectedWalletAccount, isAccountUnavailable } =
    usePerpsAccountIdentity();
  const [displaySnapshot] = usePerpsAccountDisplaySnapshotAtom();

  return useMemo(() => {
    if (!selectedWalletAccount.ready || isAccountUnavailable) {
      return null;
    }

    if (
      selectedWalletAccount.account?.id &&
      accountUtils.isExternalAccount({
        accountId: selectedWalletAccount.account.id,
      })
    ) {
      // A connected wallet can change addresses without changing its account id.
      return isPerpsAccountAddressMatched({
        activeAccountAddress: activeAccount.accountAddress,
        dataAccountAddress: selectedWalletAccount.account.address,
      })
        ? activeAccount.accountAddress
        : null;
    }

    if (
      activeAccount.accountAddress &&
      isPerpsAccountSelectionResolved({
        selectedWalletReady: selectedWalletAccount.ready,
        selectAccountLoading: false,
        selectedAccountId: selectedWalletAccount.account?.id,
        selectedIndexedAccountId: selectedWalletAccount.indexedAccount?.id,
        activeAccountId: activeAccount.accountId,
        activeIndexedAccountId: activeAccount.indexedAccountId,
      })
    ) {
      return activeAccount.accountAddress;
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
    activeAccount.accountAddress,
    activeAccount.accountId,
    activeAccount.indexedAccountId,
    displaySnapshot,
    isAccountUnavailable,
    selectedWalletAccount.account?.id,
    selectedWalletAccount.account?.address,
    selectedWalletAccount.deriveType,
    selectedWalletAccount.indexedAccount?.id,
    selectedWalletAccount.ready,
  ]);
}

export function usePerpsAccountSelectionState() {
  const { activeAccount, selectedWalletAccount, isAccountUnavailable } =
    usePerpsAccountIdentity();
  const [{ selectAccountLoading }] = usePerpsAccountLoadingInfoAtom();
  const selectedAccount = selectedWalletAccount.account;
  // A refresh of the same wallet suspends actions without changing ownership.
  const isAccountSelectionMatched =
    !isAccountUnavailable &&
    isPerpsAccountSelectionResolved({
      selectedWalletReady: selectedWalletAccount.ready,
      selectAccountLoading: false,
      selectedAccountId: selectedAccount?.id,
      selectedIndexedAccountId: selectedWalletAccount.indexedAccount?.id,
      activeAccountId: activeAccount.accountId,
      activeIndexedAccountId: activeAccount.indexedAccountId,
    }) &&
    (!selectedAccount?.id ||
      !accountUtils.isExternalAccount({ accountId: selectedAccount.id }) ||
      isPerpsAccountAddressMatched({
        activeAccountAddress: activeAccount.accountAddress,
        dataAccountAddress: selectedAccount.address,
      }));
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
