import { useMemo } from 'react';

import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  getPerpsAccountDisplaySnapshotEntry,
  usePerpsAccountDisplayReadyAtom,
  usePerpsAccountDisplaySnapshotAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  isPerpsAccountAddressMatched,
  isPerpsAccountSelectionResolved,
} from '../utils/accountScopedData';

export function usePerpsAccountDisplayState() {
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [displayReady] = usePerpsAccountDisplayReadyAtom();
  const [displaySnapshot] = usePerpsAccountDisplaySnapshotAtom();
  const [perpsActiveAccount] = usePerpsActiveAccountAtom();
  const [perpsAccountStatus] = usePerpsActiveAccountStatusAtom();
  const { activeAccount: selectedWalletAccount } = useActiveAccount({ num: 0 });

  const snapshotLookupIndexedAccountId = selectedWalletAccount.ready
    ? selectedWalletAccount.indexedAccount?.id
    : perpsActiveAccount.indexedAccountId;
  const snapshotLookupAccountId = selectedWalletAccount.ready
    ? selectedWalletAccount.account?.id
    : perpsActiveAccount.accountId;
  const isExternal = Boolean(
    snapshotLookupAccountId &&
    accountUtils.isExternalAccount({ accountId: snapshotLookupAccountId }),
  );
  const walletAddress = isExternal
    ? selectedWalletAccount.account?.address
    : perpsActiveAccount.accountAddress;
  const snapshotLookupAccountAddress =
    !selectedWalletAccount.ready ||
    snapshotLookupIndexedAccountId ||
    snapshotLookupAccountId
      ? walletAddress
      : undefined;
  const selectedId = snapshotLookupIndexedAccountId || snapshotLookupAccountId;
  // A completed lookup with no EVM address takes precedence over old values
  // so the wallet setup action is still reachable.
  const unavailable = Boolean(
    selectedId &&
    (selectedId === perpsActiveAccount.unavailableForAccountId ||
      (selectedId === perpsActiveAccount.indexedAccountId &&
        perpsAccountStatus.canCreateAddress)),
  );
  const snapshotEntry = useMemo(
    () =>
      unavailable
        ? undefined
        : getPerpsAccountDisplaySnapshotEntry({
            snapshot: displaySnapshot,
            accountAddress: snapshotLookupAccountAddress,
            indexedAccountId: snapshotLookupIndexedAccountId,
            accountId: snapshotLookupAccountId,
            deriveType:
              selectedWalletAccount.deriveType ?? perpsActiveAccount.deriveType,
          }),
    [
      unavailable,
      displaySnapshot,
      perpsActiveAccount.deriveType,
      selectedWalletAccount.deriveType,
      snapshotLookupAccountAddress,
      snapshotLookupAccountId,
      snapshotLookupIndexedAccountId,
    ],
  );
  const isLiveStatusPending = Boolean(
    !displayReady.statusReady && snapshotEntry?.account.accountAddress,
  );
  const isActiveAccountForSelection =
    isPerpsAccountSelectionResolved({
      selectedWalletReady: selectedWalletAccount.ready,
      selectAccountLoading: false,
      selectedAccountId: selectedWalletAccount.account?.id,
      selectedIndexedAccountId: selectedWalletAccount.indexedAccount?.id,
      activeAccountId: perpsActiveAccount.accountId,
      activeIndexedAccountId: perpsActiveAccount.indexedAccountId,
    }) &&
    (!isExternal ||
      isPerpsAccountAddressMatched({
        activeAccountAddress: perpsActiveAccount.accountAddress,
        dataAccountAddress: snapshotLookupAccountAddress,
      }));
  const isAccountSelectionResolved =
    isActiveAccountForSelection && !perpsAccountLoading.selectAccountLoading;
  const shouldShowConnectWalletPrompt =
    (platformEnv.isWeb || platformEnv.isDesktop) &&
    isAccountSelectionResolved &&
    (!perpsActiveAccount.accountAddress ||
      perpsAccountStatus.accountNotSupport) &&
    !perpsAccountStatus.canCreateAddress;

  return {
    displayReady,
    displaySnapshot,
    isActiveAccountForSelection,
    isAccountSelectionResolved,
    isLiveStatusPending,
    perpsAccountLoading,
    perpsAccountStatus,
    perpsActiveAccount,
    selectedWalletAccount,
    shouldShowConnectWalletPrompt,
    snapshotEntry,
    snapshotLookupAccountAddress,
    snapshotLookupAccountId,
    snapshotLookupIndexedAccountId,
  };
}
