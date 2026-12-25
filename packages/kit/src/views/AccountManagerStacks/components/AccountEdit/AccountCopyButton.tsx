import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import { ActionList, runAfterActionListClose } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useCopyAddressWithDeriveType } from '@onekeyhq/kit/src/hooks/useCopyAccountAddress';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { shouldBlockBotWalletCopyAddress } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalReceiveParamList } from '@onekeyhq/shared/src/routes';
import {
  EModalReceiveRoutes,
  EModalRoutes,
  EModalWalletAddressRoutes,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

export function AccountCopyButton({
  avatarNetworkId,
  indexedAccount,
  account,
  wallet,
  onClose,
}: {
  avatarNetworkId?: string;
  indexedAccount?: IDBIndexedAccount;
  account?: IDBAccount;
  wallet?: IDBWallet;
  onClose: () => void;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });

  const navigation =
    useAppNavigation<IPageNavigationProp<IModalReceiveParamList>>();
  const copyAddressWithDeriveType = useCopyAddressWithDeriveType();

  const currentNetworkId =
    avatarNetworkId || account?.createAtNetwork || activeAccount?.network?.id;

  const { network, vaultSettings } = useAccountData({
    networkId: currentNetworkId,
  });

  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();

  const { isBotWallet, isBotWalletDeactivated, isKeylessSunsetWallet } =
    useBotWalletDeactivatedStatus({
      walletId: wallet?.id,
    });
  const isCopyBlocked = shouldBlockBotWalletCopyAddress({
    isBotWallet,
    isBotWalletDeactivated,
  });

  const handleCopyAddress = useCallback(async () => {
    if (isCopyBlocked) {
      if (isKeylessSunsetWallet) {
        showBotWalletDisabledToast('copyAddress', { isKeylessSunset: true });
      } else {
        showBotWalletDisabledToast('copyAddress');
      }
      return;
    }
    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: wallet?.id,
        accountId:
          account?.id ??
          indexedAccount?.associateAccount?.id ??
          indexedAccount?.id,
        presentDialog: (show) =>
          runAfterActionListClose(onClose, show, {
            waitForAnimation: platformEnv.isNative,
          }),
      })
    ) {
      return;
    }
    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: wallet?.id ?? '',
      })
    ) {
      return;
    }

    defaultLogger.wallet.walletActions.actionCopyAddress({
      walletType: wallet?.type ?? '',
      networkId: network?.id ?? '',
      source: 'accountSelector',
      isSoftwareWalletOnlyUser,
    });
    if (network?.isAllNetworks) {
      navigation.pushModal(EModalRoutes.WalletAddress, {
        screen: EModalWalletAddressRoutes.WalletAddress,
        params: {
          accountId: account?.id ?? indexedAccount?.associateAccount?.id ?? '',
          indexedAccountId: indexedAccount?.id ?? '',
          walletId: wallet?.id,
        },
      });
    } else if (accountUtils.isHwOrQrWallet({ walletId: wallet?.id ?? '' })) {
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          networkId: network?.id ?? '',
          accountId: account?.id ?? indexedAccount?.associateAccount?.id ?? '',
          walletId: wallet?.id ?? '',
          source: 'copyAddress',
        },
      });
    } else if (
      !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
      vaultSettings?.mergeDeriveAssetsEnabled
    ) {
      const defaultDeriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: network?.id ?? '',
        });

      const { accounts } =
        await backgroundApiProxy.serviceAccount.getAccountsByIndexedAccounts({
          indexedAccountIds: [indexedAccount?.id ?? ''],
          networkId: network?.id ?? '',
          deriveType: defaultDeriveType,
        });

      copyAddressWithDeriveType({
        address: accounts?.[0]?.address || '',
        deriveInfo: activeAccount?.deriveInfoItems?.find(
          (item) => item.value === defaultDeriveType,
        )?.item,
        networkName: network?.name,
      });
    } else {
      copyAddressWithDeriveType({
        address:
          account?.address || indexedAccount?.associateAccount?.address || '',
        networkName: network?.name,
      });
    }
    onClose();
  }, [
    wallet?.id,
    wallet?.type,
    network?.id,
    network?.isAllNetworks,
    network?.name,
    isSoftwareWalletOnlyUser,
    vaultSettings?.mergeDeriveAssetsEnabled,
    onClose,
    navigation,
    account?.id,
    account?.address,
    indexedAccount?.associateAccount?.id,
    indexedAccount?.associateAccount?.address,
    indexedAccount?.id,
    copyAddressWithDeriveType,
    activeAccount?.deriveInfoItems,
    isCopyBlocked,
    isKeylessSunsetWallet,
  ]);

  return (
    <ActionList.Item
      trackID="wallet-copy"
      icon="Copy3Outline"
      label={intl.formatMessage({ id: ETranslations.global_copy_address })}
      onClose={() => {}}
      onPress={handleCopyAddress}
      disabled={isCopyBlocked}
      allowPressWhenDisabled={isCopyBlocked}
    />
  );
}
