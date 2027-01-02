import type { IKeyOfIcons } from '@onekeyhq/components';
import { ActionList } from '@onekeyhq/components';
import type { IExportKeyType } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { navigateToBackupWalletReminderPage } from '@onekeyhq/kit/src/hooks/usePageNavigation';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { ensureSensitiveTextEncoded } from '@onekeyhq/shared/src/utils/sensitiveTextUtils';

export function AccountExportPrivateKeyButton({
  testID,
  accountName,
  indexedAccount,
  account,
  onClose,
  icon,
  label,
  exportType,
  wallet,
}: {
  testID?: string;
  accountName?: string;
  indexedAccount?: IDBIndexedAccount;
  account?: IDBAccount;
  onClose: () => void;
  icon: IKeyOfIcons;
  label: string;
  exportType: IExportKeyType;
  wallet?: IDBWallet;
}) {
  const navigation = useAppNavigation();

  const keylessWalletId = getKeylessDestinationWalletId({
    walletId: wallet?.id ?? indexedAccount?.walletId,
    accountId: account?.id,
    indexedAccountId: indexedAccount?.id,
  });
  const walletId = keylessWalletId ?? wallet?.id ?? indexedAccount?.walletId;
  const { blockReason } = useBotWalletDeactivatedStatus({ walletId });

  return (
    <ActionList.Item
      testID={testID}
      icon={icon}
      label={label}
      onClose={() => {}}
      disabled={!!blockReason}
      allowPressWhenDisabled={!!blockReason}
      onPress={async () => {
        if (blockReason) {
          showBotWalletDisabledToast('export', blockReason);
          return;
        }
        if (
          await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
            walletId: walletId ?? '',
          })
        ) {
          onClose?.();
          return;
        }

        if (
          keylessWalletId &&
          (await blockIfKeylessSunset({ walletId: keylessWalletId }, 'export'))
        ) {
          return;
        }
        if (exportType === 'mnemonic') {
          onClose?.();
          const { mnemonic } =
            await backgroundApiProxy.serviceAccount.getTonImportedAccountMnemonic(
              {
                accountId: account?.id ?? '',
              },
            );
          if (mnemonic) ensureSensitiveTextEncoded(mnemonic);
          navigateToBackupWalletReminderPage({
            walletId: walletId ?? '',
            accountName: accountName ?? '',
            isWalletBackedUp: wallet?.backuped ?? false,
            mnemonic,
          });
          return;
        }
        onClose?.();
        navigation.pushModal(EModalRoutes.AccountManagerStacks, {
          screen: EAccountManagerStacksRoutes.ExportPrivateKeysPage,
          params: {
            indexedAccount,
            account,
            accountName,
            title: label,
            exportType,
          },
        });
      }}
    />
  );
}
