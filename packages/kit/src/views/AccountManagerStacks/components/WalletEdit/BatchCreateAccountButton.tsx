import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { ActionList } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type {
  IDBDevice,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { AccountManagerTestIDs } from '../../testIDs';

import { openBatchCreateAccountsForWallet } from './openBatchCreateAccountsForWallet';

export function BatchCreateAccountButton({
  focusedWalletInfo,
  activeAccount,
  currentNetworkId,
  onClose,
}: {
  focusedWalletInfo:
    | {
        wallet: IDBWallet;
        device: IDBDevice | undefined;
      }
    | undefined;
  activeAccount: IAccountSelectorActiveAccountInfo;
  currentNetworkId?: string;
  onClose: () => void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();

  const handleBatchCreateAccount = useCallback(async () => {
    if (!focusedWalletInfo?.wallet?.id) {
      return;
    }
    const walletId = focusedWalletInfo?.wallet?.id || '';

    await openBatchCreateAccountsForWallet({
      navigation,
      walletId,
      preferredNetworkId: currentNetworkId ?? activeAccount.network?.id,
    });
  }, [
    activeAccount.network?.id,
    currentNetworkId,
    focusedWalletInfo,
    navigation,
  ]);

  return (
    <ActionList.Item
      testID={AccountManagerTestIDs.batchCreateAccountButton}
      icon="ChecklistOutline"
      label={intl.formatMessage({
        id: ETranslations.global_manage_accounts,
      })}
      onClose={onClose}
      onPress={() => {
        void handleBatchCreateAccount();
      }}
    />
  );
}
