import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import { runAfterActionListClose } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useCopyAddressWithDeriveType } from '@onekeyhq/kit/src/hooks/useCopyAccountAddress';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { shouldBlockBotWalletCopyAddress } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalReceiveParamList } from '@onekeyhq/shared/src/routes';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useAllNetworkCopyAddressHandler } from '../../../WalletAddress/hooks/useAllNetworkCopyAddressHandler';

import { WalletMoreItem } from './WalletMoreItem';

export function WalletActionCopy({ onClose }: { onClose: () => void }) {
  const { activeAccount } = useActiveAccount({ num: 0 });

  const {
    network,
    account,
    wallet,
    vaultSettings,
    indexedAccount,
    deriveInfoItems,
  } = activeAccount;

  const intl = useIntl();

  const navigation =
    useAppNavigation<IPageNavigationProp<IModalReceiveParamList>>();
  const copyAddressWithDeriveType = useCopyAddressWithDeriveType();

  const { isAllNetworkEnabled, handleAllNetworkCopyAddress } =
    useAllNetworkCopyAddressHandler({
      activeAccount,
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
        accountId: activeAccount?.dbAccount?.id ?? account?.id,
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
      source: 'homePage',
      isSoftwareWalletOnlyUser,
    });
    if (isAllNetworkEnabled) {
      void handleAllNetworkCopyAddress();
    } else if (accountUtils.isHwOrQrWallet({ walletId: wallet?.id ?? '' })) {
      navigation.pushModal(EModalRoutes.ReceiveModal, {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          networkId: network?.id ?? '',
          accountId: account?.id ?? '',
          walletId: wallet?.id ?? '',
          source: 'copyAddress',
        },
      });
    } else if (
      !network?.isAllNetworks &&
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
        deriveInfo: deriveInfoItems.find(
          (item) => item.value === defaultDeriveType,
        )?.item,
        networkName: network?.shortname,
      });
    } else {
      let networkName = network?.shortname;

      if (
        network?.isAllNetworks &&
        accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
        account?.createAtNetwork
      ) {
        const createAtNetwork =
          await backgroundApiProxy.serviceNetwork.getNetworkSafe({
            networkId: account.createAtNetwork,
          });
        networkName = createAtNetwork?.shortname ?? networkName;
      }

      copyAddressWithDeriveType({
        address: account?.address || '',
        networkName,
      });
    }
    onClose();
  }, [
    wallet?.id,
    wallet?.type,
    network?.id,
    network?.isAllNetworks,
    network?.shortname,
    isSoftwareWalletOnlyUser,
    isAllNetworkEnabled,
    vaultSettings?.mergeDeriveAssetsEnabled,
    onClose,
    handleAllNetworkCopyAddress,
    navigation,
    account?.id,
    activeAccount?.dbAccount?.id,
    account?.createAtNetwork,
    account?.address,
    indexedAccount?.id,
    copyAddressWithDeriveType,
    isKeylessSunsetWallet,
    deriveInfoItems,
    isCopyBlocked,
  ]);

  return (
    <WalletMoreItem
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
