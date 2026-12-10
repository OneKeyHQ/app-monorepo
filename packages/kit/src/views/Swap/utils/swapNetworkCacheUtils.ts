import { isNil } from 'lodash';

import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

function hasSwapNetworkSupportFields(network: ISwapNetwork) {
  return (
    (!isNil(network.supportCrossChainSwap) ||
      !isNil(network.supportSingleSwap)) &&
    !isNil(network.supportLimit) &&
    !isNil(network.supportStock)
  );
}

export function isSwapNetworkReadyForTokenSelector(network: ISwapNetwork) {
  return (
    hasSwapNetworkSupportFields(network) &&
    typeof network.backendIndex === 'boolean' &&
    typeof network.isDeFiEnabled === 'boolean'
  );
}

export function isSwapNetworkCacheCompatible(networks?: ISwapNetwork[] | null) {
  return (
    !!networks?.length && networks.every(isSwapNetworkReadyForTokenSelector)
  );
}

export function isSwapNetworkCacheReadyForBasicList(
  networks?: ISwapNetwork[] | null,
) {
  return (
    !!networks?.length &&
    networks.every(
      (network) =>
        typeof network.networkId === 'string' &&
        network.networkId.length > 0 &&
        hasSwapNetworkSupportFields(network),
    )
  );
}

export function canUseSwapNetworkCacheAsSortSource(
  networks?: ISwapNetwork[] | null,
) {
  return (
    !!networks?.length &&
    networks.every(
      (network) =>
        typeof network.networkId === 'string' && network.networkId.length > 0,
    )
  );
}

export function mergeSwapNetworksWithCachedSort({
  cachedNetworks,
  fetchedNetworks,
}: {
  cachedNetworks?: ISwapNetwork[] | null;
  fetchedNetworks: ISwapNetwork[];
}) {
  if (!cachedNetworks?.length || !fetchedNetworks.length) {
    return fetchedNetworks;
  }

  return cachedNetworks
    .filter((network) =>
      fetchedNetworks.find((item) => item.networkId === network.networkId),
    )
    .map((network) => {
      const fetchedNetwork = fetchedNetworks.find(
        (item) => item.networkId === network.networkId,
      );
      const mergedNetwork = { ...network, ...fetchedNetwork };
      if (isXmrSwapNetwork(network.networkId)) {
        // Split-runtime replies omit undefined fields when serialized.
        mergedNetwork.defaultSelectToken = fetchedNetwork?.defaultSelectToken;
        mergedNetwork.defaultSelectTokenDetail =
          fetchedNetwork?.defaultSelectTokenDetail;
      }
      if (typeof fetchedNetwork?.isDeFiEnabled !== 'boolean') {
        delete mergedNetwork.isDeFiEnabled;
      }
      if (typeof fetchedNetwork?.supportTwap !== 'boolean') {
        delete mergedNetwork.supportTwap;
      }
      return mergedNetwork;
    })
    .concat(
      fetchedNetworks.filter(
        (network) =>
          !cachedNetworks.find((item) => item.networkId === network.networkId),
      ),
    );
}

export function buildSwapNetworkReadyKey(networks: ISwapNetwork[]) {
  return networks
    .map((network) =>
      [
        network.networkId,
        network.supportSingleSwap,
        network.supportCrossChainSwap,
        network.supportLimit,
        network.supportTwap,
        network.supportStock,
        network.backendIndex,
        network.isDeFiEnabled,
      ].join(':'),
    )
    .toSorted()
    .join('|');
}
