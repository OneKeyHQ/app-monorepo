type IWalletListItemForNoWalletCheck =
  | {
      isMocked?: boolean;
      deprecated?: boolean;
    }
  | undefined;

export function isWalletListResolvedNoWallet({
  wallets,
}: {
  wallets: IWalletListItemForNoWalletCheck[] | undefined;
}) {
  if (!wallets) {
    return false;
  }
  return wallets.every((wallet) => !!(wallet?.isMocked || wallet?.deprecated));
}

export function shouldShowNoWalletContent({
  forceNoWalletContent,
  hasNoUsableWallet,
  accountSelectorStorageInitDone,
  accountSelectorActiveAccountInitDone,
  walletListResolvedNoWallet,
  activeWalletUnavailable,
  activeWalletId,
  walletListWalletIds,
}: {
  forceNoWalletContent?: boolean;
  hasNoUsableWallet: boolean;
  accountSelectorStorageInitDone: boolean;
  accountSelectorActiveAccountInitDone: boolean;
  walletListResolvedNoWallet: boolean;
  activeWalletUnavailable?: boolean;
  activeWalletId?: string;
  walletListWalletIds?: string[];
}) {
  if (forceNoWalletContent) {
    return true;
  }

  const walletListResolvedCurrentUnusableWalletOnly =
    !!activeWalletId &&
    !!walletListWalletIds &&
    walletListWalletIds.length === 1 &&
    walletListWalletIds[0] === activeWalletId;

  return (
    hasNoUsableWallet &&
    accountSelectorStorageInitDone &&
    accountSelectorActiveAccountInitDone &&
    (walletListResolvedNoWallet ||
      (!!activeWalletUnavailable &&
        walletListResolvedCurrentUnusableWalletOnly))
  );
}

export function isHomePageMainUIVisible({
  ready,
  isTravelModeRuntime,
  hasNoUsableWallet,
  showNoWalletContent,
  isAccountSelectorSyncLoading,
}: {
  ready: boolean;
  isTravelModeRuntime: boolean;
  hasNoUsableWallet: boolean;
  showNoWalletContent: boolean;
  isAccountSelectorSyncLoading: boolean;
}) {
  if (!ready && !isTravelModeRuntime) {
    return false;
  }
  if (!hasNoUsableWallet) {
    return true;
  }
  return showNoWalletContent && !isAccountSelectorSyncLoading;
}
