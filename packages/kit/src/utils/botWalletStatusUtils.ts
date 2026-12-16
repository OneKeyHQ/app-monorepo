import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

export type IBotWalletNameBadge = {
  key: 'deactivated' | 'sunset';
  label: string;
  tone: 'subdued' | 'caution';
};

export function getBotWalletNameBadges({
  isBotWallet,
  isBotWalletDeactivated,
  isKeylessWallet,
  isKeylessSunset,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
  isKeylessWallet?: boolean;
  isKeylessSunset?: boolean;
}): IBotWalletNameBadge[] {
  if (isKeylessWallet && isKeylessSunset) {
    return [
      {
        key: 'sunset',
        label: '即将下线',
        tone: 'caution',
      },
    ];
  }
  if (!isBotWallet || !isBotWalletDeactivated) {
    return [];
  }

  return [
    {
      key: 'deactivated',
      label: '已停用',
      tone: 'caution',
    },
  ];
}

export function shouldBlockBotWalletReceive({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldHideBotWalletExport({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldBlockBotWalletCopyAddress({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldBlockBotWalletBeReceiver({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldBlockBotWalletReferralAddressDisplay({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldWarnBotWalletInteract({
  isBotWallet,
  isBotWalletDeactivated,
}: {
  isBotWallet: boolean;
  isBotWalletDeactivated: boolean;
}) {
  return isBotWallet && isBotWalletDeactivated;
}

export function shouldHideBotWalletMnemonicBackupEntry({
  isBotWallet,
}: {
  isBotWallet: boolean;
}) {
  return isBotWallet;
}

export function shouldShowMnemonicBackupEntryForWallet({
  walletId,
  isKeylessWallet,
}: {
  walletId?: string;
  isKeylessWallet?: boolean;
}) {
  if (isKeylessWallet) {
    return false;
  }

  return (
    accountUtils.isHdWallet({ walletId }) &&
    !shouldHideBotWalletMnemonicBackupEntry({
      isBotWallet: accountUtils.isBotWallet({ walletId }),
    })
  );
}
