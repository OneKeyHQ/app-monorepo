import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import networkUtils, {
  isEnabledNetworksInAllNetworks,
} from '@onekeyhq/shared/src/utils/networkUtils';

export async function openBatchCreateAccountsForWallet({
  navigation,
  walletId,
  preferredNetworkId,
}: {
  navigation: ReturnType<typeof useAppNavigation>;
  walletId: string;
  preferredNetworkId?: string;
}): Promise<boolean> {
  if (!walletId) return false;

  await backgroundApiProxy.serviceAccount.generateWalletsMissingMetaWithUserInteraction(
    { walletId },
  );
  await backgroundApiProxy.serviceBatchCreateAccount.prepareBatchCreate();

  const ethNetworkId = getNetworkIdsMap().eth;

  // Get compatible networks for this wallet (e.g. BTC-only wallets won't have EVM)
  const { networkIdsCompatible } =
    await backgroundApiProxy.serviceNetwork.getNetworkIdsCompatibleWithWalletId(
      { walletId },
    );

  const allNetworksState =
    await backgroundApiProxy.serviceAllNetwork.getAllNetworksState();

  const isNetworkEnabled = (id: string) =>
    isEnabledNetworksInAllNetworks({
      networkId: id,
      enabledNetworks: allNetworksState.enabledNetworks,
      disabledNetworks: allNetworksState.disabledNetworks,
      isTestnet: false,
    });

  let defaultNetworkId: string | undefined;

  // 1. In single-chain mode, keep the manager aligned with the current network.
  // The current network may be outside the portfolio-enabled list, but if the
  // user is already on that chain we should still use it as the default.
  if (
    preferredNetworkId &&
    !networkUtils.isAllNetwork({ networkId: preferredNetworkId }) &&
    networkIdsCompatible?.includes(preferredNetworkId)
  ) {
    defaultNetworkId = preferredNetworkId;
  }

  // 2. Prefer Ethereum if compatible and enabled
  if (
    !defaultNetworkId &&
    networkIdsCompatible?.includes(ethNetworkId) &&
    isNetworkEnabled(ethNetworkId)
  ) {
    defaultNetworkId = ethNetworkId;
  }

  // 3. Fall back to first enabled EVM network
  if (!defaultNetworkId) {
    defaultNetworkId = networkIdsCompatible?.find(
      (id) =>
        networkUtils.isEvmNetwork({ networkId: id }) && isNetworkEnabled(id),
    );
  }

  // 4. Fall back to first enabled compatible network of any type
  if (!defaultNetworkId) {
    defaultNetworkId =
      networkIdsCompatible?.find((id) => isNetworkEnabled(id)) ??
      networkIdsCompatible?.[0];
  }

  if (!defaultNetworkId) {
    return false;
  }

  navigation.pushModal(EModalRoutes.AccountManagerStacks, {
    screen: EAccountManagerStacksRoutes.BatchCreateAccountPreview,
    params: {
      walletId,
      networkId: defaultNetworkId,
    },
  });
  return true;
}
