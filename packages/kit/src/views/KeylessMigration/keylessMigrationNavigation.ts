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
}: {
  navigation: ReturnType<typeof useAppNavigation>;
  walletId: string;
}): Promise<boolean> {
  if (!walletId) return false;

  await backgroundApiProxy.serviceAccount.generateWalletsMissingMetaWithUserInteraction(
    { walletId },
  );
  await backgroundApiProxy.serviceBatchCreateAccount.prepareBatchCreate();

  const ethNetworkId = getNetworkIdsMap().eth;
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
  if (
    networkIdsCompatible?.includes(ethNetworkId) &&
    isNetworkEnabled(ethNetworkId)
  ) {
    defaultNetworkId = ethNetworkId;
  }
  if (!defaultNetworkId) {
    defaultNetworkId = networkIdsCompatible?.find(
      (id) =>
        networkUtils.isEvmNetwork({ networkId: id }) && isNetworkEnabled(id),
    );
  }
  if (!defaultNetworkId) {
    defaultNetworkId =
      networkIdsCompatible?.find((id) => isNetworkEnabled(id)) ??
      networkIdsCompatible?.[0];
  }

  if (!defaultNetworkId) return false;

  navigation.pushModal(EModalRoutes.AccountManagerStacks, {
    screen: EAccountManagerStacksRoutes.BatchCreateAccountPreview,
    params: {
      walletId,
      networkId: defaultNetworkId,
    },
  });
  return true;
}
