import { useEffect } from 'react';

import { useIntl } from 'react-intl';

import { YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { showWalletBackupDialog } from '@onekeyhq/kit/src/components/WalletBackup/WalletBackupDialog';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { SignatureConfirmRowNote } from '../SignatureConfirmPage/SignatureConfirmRow';

// A site's request from a wallet whose recovery phrase isn't backed up waits for the backup (S5.2). The page knows it
// when it opens, so the button says it before the tap (today a dialog after it); a backup made meanwhile clears it.
export function useSiteRequestBackupBlock({
  accountId,
  isSiteRequest,
}: {
  accountId: string;
  isSiteRequest: boolean;
}) {
  const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
  const isHdWallet = accountUtils.isHdWallet({ walletId });
  const { result: wallet, run } = usePromiseResult(async () => {
    if (!isSiteRequest || !isHdWallet) {
      return undefined;
    }
    return backgroundApiProxy.serviceAccount.getWallet({ walletId });
  }, [isHdWallet, isSiteRequest, walletId]);
  useEffect(() => {
    const refresh = () => {
      void run();
    };
    appEventBus.on(EAppEventBusNames.WalletUpdate, refresh);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, refresh);
    };
  }, [run]);
  return { isNotBackedUp: Boolean(wallet && !wallet.backuped), wallet };
}

// Under the From row: what the backup is for, and a tap that starts it.
export function WalletBackupNote({
  wallet,
}: {
  wallet: IDBWallet | undefined;
}) {
  const intl = useIntl();
  return (
    <YStack pb="$3">
      <SignatureConfirmRowNote
        icon="ErrorOutline"
        title={intl.formatMessage({
          id: ETranslations.tx_confirm_backup_note__title,
        })}
        description={intl.formatMessage({
          id: ETranslations.tx_confirm_backup_note__desc,
        })}
        onPress={() => showWalletBackupDialog({ wallet, intl })}
      />
    </YStack>
  );
}
