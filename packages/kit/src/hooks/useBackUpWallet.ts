import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import { ensureSensitiveTextEncoded } from '@onekeyhq/shared/src/utils/sensitiveTextUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';
import { getManualBackupMnemonic } from '../components/WalletBackup/getManualBackupMnemonic';
import useLiteCard from '../views/LiteCard/hooks/useLiteCard';
import { useCloudBackup } from '../views/Onboardingv2/hooks/useCloudBackup';

import { useAccountData } from './useAccountData';
import useAppNavigation from './useAppNavigation';
import {
  navigateToBackupWalletReminderPage,
  navigateToKeyTagBackupDotMapPage,
} from './usePageNavigation';

function useBackUpWallet({
  walletId,
  returnToSource,
  sourceWallet,
}: {
  walletId: string;
  returnToSource?: boolean;
  sourceWallet?: IDBWallet;
}) {
  const intl = useIntl();
  const { wallet: loadedWallet } = useAccountData({
    walletId: sourceWallet ? undefined : walletId,
  });
  const wallet = sourceWallet ?? loadedWallet;

  const navigation = useAppNavigation();
  const liteCard = useLiteCard();

  const { supportCloudBackup, cloudBackupFeatureInfo, startBackup } =
    useCloudBackup({ returnToSource });

  const handleBackUpByPhrase = useCallback(async () => {
    if (!wallet?.id) {
      return;
    }
    const result = await getManualBackupMnemonic(wallet.id, intl);
    if (!result) return;
    const { mnemonic } = result;
    if (mnemonic) ensureSensitiveTextEncoded(mnemonic);

    navigateToBackupWalletReminderPage({
      returnToSource,
      walletId: wallet?.id ?? '',
      isWalletBackedUp: wallet?.backuped ?? false,
      mnemonic,
    });
    defaultLogger.account.wallet.backupWallet('manualBackup');
  }, [wallet?.backuped, wallet?.id, intl, returnToSource]);

  const handleBackUpByLiteCard = useCallback(async () => {
    await liteCard.backupWallet(wallet?.id);

    defaultLogger.account.wallet.backupWallet('liteCard');
  }, [liteCard, wallet?.id]);

  const handleBackUpByKeyTag = useCallback(async () => {
    if (wallet) {
      const { mnemonic: encodedText } =
        await backgroundApiProxy.serviceAccount.getHDAccountMnemonic({
          walletId: wallet.id,
          reason: EReasonForNeedPassword.Security,
        });
      if (encodedText) ensureSensitiveTextEncoded(encodedText);
      navigateToKeyTagBackupDotMapPage({
        returnToSource,
        walletId: wallet.id,
        isWalletBackedUp: wallet.backuped,
        encodedText,
        title: wallet.name,
      });
      defaultLogger.account.wallet.backupWallet('keyTag');
    }
  }, [wallet, returnToSource]);

  const handleBackUpByCloud = useCallback(async () => {
    defaultLogger.account.wallet.backupWallet('cloud');

    if (!returnToSource) {
      navigation.navigate(ERootRoutes.Main, undefined, { pop: true });
      await timerUtils.wait(100);
    }
    await startBackup({
      alwaysGoToBackupDetail: true,
    });
    defaultLogger.account.wallet.backupWallet('cloud');
  }, [navigation, startBackup, returnToSource]);

  return {
    handleBackUpByPhrase,
    handleBackUpByLiteCard,
    handleBackUpByKeyTag,
    handleBackUpByCloud,
    supportCloudBackup,
    cloudBackupFeatureInfo,
  };
}

export { useBackUpWallet };
