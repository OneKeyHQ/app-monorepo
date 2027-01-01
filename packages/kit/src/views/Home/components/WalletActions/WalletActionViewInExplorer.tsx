import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { runAfterActionListClose } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import AddressTypeSelector from '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelector';
import { useBlockExplorerNavigation } from '@onekeyhq/kit/src/hooks/useBlockExplorerNavigation';
import { useBotWalletDeactivatedStatus } from '@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells';
import { shouldWarnBotWalletInteract } from '@onekeyhq/kit/src/utils/botWalletStatusUtils';
import { showBotWalletDeactivatedWarningDialog } from '@onekeyhq/kit/src/utils/botWalletWarningDialog';
import { openExplorerAddressUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import { WalletMoreItem } from './WalletMoreItem';

export function WalletActionViewInExplorer({
  onClose,
}: {
  onClose: () => void | Promise<void>;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });

  const { network, account, wallet, vaultSettings, indexedAccount } =
    activeAccount;

  const intl = useIntl();

  const { map } = useHomeTokenListSnapshot();

  const viewExplorerDisabled = useMemo(() => {
    if (!network?.isCustomNetwork) {
      return false;
    }
    if (network?.explorerURL) {
      return false;
    }
    return true;
  }, [network?.isCustomNetwork, network?.explorerURL]);

  const { isBotWallet, isBotWalletDeactivated } = useBotWalletDeactivatedStatus(
    {
      walletId: wallet?.id,
    },
  );

  const confirmExplorerAccess = useCallback(async () => {
    if (
      !shouldWarnBotWalletInteract({
        isBotWallet,
        isBotWalletDeactivated,
      })
    ) {
      return true;
    }
    return showBotWalletDeactivatedWarningDialog(undefined, {
      waitForClose: platformEnv.isNative,
    });
  }, [isBotWallet, isBotWalletDeactivated]);

  const { requiresNetworkSelection, openExplorer } = useBlockExplorerNavigation(
    network,
    wallet?.id,
  );
  // On All Networks, an imported or watched account still lives on the one
  // network it was added on. An EVM address is the exception: it is valid on
  // every EVM network, so the user picks one.
  const createAtNetwork = account?.createAtNetwork;
  const singleNetworkId =
    network?.isAllNetworks &&
    accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
    createAtNetwork &&
    !networkUtils.isEvmNetwork({ networkId: createAtNetwork })
      ? createAtNetwork
      : undefined;

  const openAddressInExplorer = useCallback(
    async (address?: string) => {
      defaultLogger.wallet.walletActions.actionViewInExplorer({
        walletType: wallet?.type ?? '',
        networkId: network?.id ?? '',
        source: 'homePage',
      });

      if (requiresNetworkSelection && !singleNetworkId) {
        // iOS cannot push the page while the sheet is still closing.
        await runAfterActionListClose(
          onClose,
          () =>
            openExplorer({
              accountId: account?.id,
              indexedAccountId: indexedAccount?.id,
            }),
          { waitForAnimation: platformEnv.isNative },
        );
        return;
      }

      await runAfterActionListClose(
        onClose,
        () =>
          openExplorerAddressUrl({
            networkId: singleNetworkId ?? network?.id,
            address,
          }),
        { waitForAnimation: false },
      );
    },
    [
      account?.id,
      indexedAccount?.id,
      network?.id,
      onClose,
      openExplorer,
      requiresNetworkSelection,
      singleNetworkId,
      wallet?.type,
    ],
  );

  const handleViewInExplorer = useCallback(async () => {
    if (
      await backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
        walletId: wallet?.id ?? '',
      })
    ) {
      return;
    }

    if (await confirmExplorerAccess()) {
      await openAddressInExplorer(account?.address);
    }
  }, [
    account?.address,
    confirmExplorerAccess,
    openAddressInExplorer,
    wallet?.id,
  ]);

  if (
    !viewExplorerDisabled &&
    !network?.isAllNetworks &&
    !accountUtils.isOthersWallet({ walletId: wallet?.id ?? '' }) &&
    vaultSettings?.mergeDeriveAssetsEnabled
  ) {
    return (
      <AddressTypeSelector
        whenCollapsed="skip"
        closeBeforeSelect={platformEnv.isNative}
        walletId={wallet?.id ?? ''}
        networkId={network?.id ?? ''}
        indexedAccountId={indexedAccount?.id ?? ''}
        renderSelectorTrigger={
          <WalletMoreItem
            trackID="wallet-view-in-explorer"
            icon="GlobusOutline"
            label={intl.formatMessage({
              id: ETranslations.global_view_in_blockchain_explorer,
            })}
            tileLabel={intl.formatMessage({
              id: ETranslations.global_block_explorer,
            })}
            onClose={() => {}}
            onPress={() => {}}
          />
        }
        tokenMap={map}
        onSelect={async ({
          account: a,
        }: {
          account: INetworkAccount | undefined;
        }) => {
          if (await confirmExplorerAccess()) {
            await openAddressInExplorer(a?.address);
          }
        }}
      />
    );
  }

  return (
    <WalletMoreItem
      trackID="wallet-view-in-explorer"
      icon="GlobusOutline"
      label={intl.formatMessage({
        id: ETranslations.global_view_in_blockchain_explorer,
      })}
      tileLabel={intl.formatMessage({
        id: ETranslations.global_block_explorer,
      })}
      onClose={() => {}}
      onPress={handleViewInExplorer}
      disabled={viewExplorerDisabled}
    />
  );
}
