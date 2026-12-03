import { useEffect } from 'react';

import { useIntl } from 'react-intl';

import { ActionList, Notice, YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useWalletBackupActionList } from '@onekeyhq/kit/src/components/WalletBackup/WalletBackupActions';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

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

// Under the From row: what the backup is for, and an action that starts it. The notice already says why, so the action
// opens the ways to back up straight away, without the app's general backup dialog first.
export function WalletBackupNote({
  wallet,
}: {
  wallet: IDBWallet | undefined;
}) {
  const intl = useIntl();
  const backupList = useWalletBackupActionList({ wallet });
  return (
    <YStack pb="$3">
      <Notice
        type="critical"
        title={intl.formatMessage({
          id: ETranslations.tx_confirm_backup_note__title,
        })}
        description={intl.formatMessage({
          id: ETranslations.tx_confirm_backup_note__desc,
        })}
        action={{
          primary: intl.formatMessage({ id: ETranslations.global_backup }),
          onPrimaryPress: () => {
            ActionList.show(backupList);
          },
        }}
      />
    </YStack>
  );
}
