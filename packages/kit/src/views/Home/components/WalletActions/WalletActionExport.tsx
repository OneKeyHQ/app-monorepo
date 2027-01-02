import { useCallback } from 'react';

import { Dialog, useClipboard } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  blockIfKeylessSunset,
  getKeylessDestinationWalletId,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDisabledToast } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ECoreApiExportedSecretKeyType } from '@onekeyhq/shared/src/types/coreEnums';

import { WalletMoreItem } from './WalletMoreItem';

export function WalletActionExport({ onClose }: { onClose: () => void }) {
  const { activeAccount } = useActiveAccount({ num: 0 });

  const { copyText } = useClipboard();

  const { network, account, wallet } = activeAccount;
  const keylessWalletId = getKeylessDestinationWalletId({
    walletId: wallet?.id,
    accountId: account?.id,
  });
  const { blockReason } = useBotWalletDeactivatedStatus({
    walletId: keylessWalletId ?? wallet?.id,
  });

  const exportAccountCredentialKey = useCallback(
    async ({ keyType }: { keyType: ECoreApiExportedSecretKeyType }) => {
      const checkSunset = () =>
        blockIfKeylessSunset({ walletId: keylessWalletId }, 'export');
      const params = {
        accountId: account?.id || '',
        networkId: network?.id || '',
        keyType,
      };
      const key =
        keyType === ECoreApiExportedSecretKeyType.xpub ||
        keyType === ECoreApiExportedSecretKeyType.publicKey
          ? await backgroundApiProxy.serviceAccount.exportAccountPublicKey(
              params,
            )
          : await backgroundApiProxy.serviceAccount.exportAccountSecretKey(
              params,
            );
      if (!key) {
        if (keylessWalletId) {
          showBotWalletDisabledToast('export', 'keylessSunset');
        }
        return;
      }
      if (keylessWalletId && (await checkSunset())) return;
      Dialog.show({
        title: 'Key',
        description: key,
        onConfirmText: 'Copy',
        async onConfirm() {
          if (keylessWalletId && (await checkSunset())) return;
          copyText(key);
        },
      });
      onClose();
    },
    [account?.id, network?.id, keylessWalletId, copyText, onClose],
  );

  if (blockReason) {
    return null;
  }

  return (
    <>
      <WalletMoreItem
        trackID="wallet-export-public-key"
        icon="MinusLargeOutline"
        label="Export Public Key"
        onClose={() => {}}
        onPress={() => {
          defaultLogger.wallet.walletActions.actionExportPublicKey({
            walletType: wallet?.type ?? '',
            networkId: network?.id ?? '',
            source: 'homePage',
          });
          void exportAccountCredentialKey({
            keyType: ECoreApiExportedSecretKeyType.publicKey,
          });
        }}
      />
      <WalletMoreItem
        trackID="wallet-export-xpub"
        icon="MinusLargeOutline"
        label="Export xpub"
        onClose={() => {}}
        onPress={() => {
          defaultLogger.wallet.walletActions.actionExportXpub({
            walletType: wallet?.type ?? '',
            networkId: network?.id ?? '',
            source: 'homePage',
          });
          void exportAccountCredentialKey({
            keyType: ECoreApiExportedSecretKeyType.xpub,
          });
        }}
      />
      <WalletMoreItem
        trackID="wallet-export-private-key"
        icon="MinusLargeOutline"
        label="Export Private Key"
        onClose={() => {}}
        onPress={() => {
          defaultLogger.wallet.walletActions.actionExportPrivateKey({
            walletType: wallet?.type ?? '',
            networkId: network?.id ?? '',
            source: 'homePage',
          });
          void exportAccountCredentialKey({
            keyType: ECoreApiExportedSecretKeyType.privateKey,
          });
        }}
      />
      <WalletMoreItem
        trackID="wallet-export-xprvt"
        icon="MinusLargeOutline"
        label="Export xprvt"
        onClose={() => {}}
        onPress={() => {
          defaultLogger.wallet.walletActions.actionExportXprvt({
            walletType: wallet?.type ?? '',
            networkId: network?.id ?? '',
            source: 'homePage',
          });
          void exportAccountCredentialKey({
            keyType: ECoreApiExportedSecretKeyType.xprvt,
          });
        }}
      />
    </>
  );
}
