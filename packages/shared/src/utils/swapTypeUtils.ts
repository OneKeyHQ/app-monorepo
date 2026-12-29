import { ESwapTabSwitchType } from '../../types/swap/types';

import type { ISwapNetwork, ISwapNetworkBase } from '../../types/swap/types';

// Swap Pro is retired: Native Limit now uses the merged Limit mode under
// Swap & Bridge while the third top tab becomes TWAP (OK-68713 / OK-68356).
export const SWAP_PRO_ENABLED = false;
export const swapProFeatureConfig = {
  enabled: SWAP_PRO_ENABLED,
};

export function isSwapProModeActive(
  swapType?: ESwapTabSwitchType,
  isNative?: boolean,
) {
  return Boolean(
    swapProFeatureConfig.enabled &&
    isNative &&
    swapType === ESwapTabSwitchType.LIMIT,
  );
}

// The Swap tab takes a network that trades on its own chain or across chains.
export function canNetworkEnterSwap(
  network?: Pick<ISwapNetwork, 'supportSingleSwap' | 'supportCrossChainSwap'>,
) {
  return Boolean(network?.supportSingleSwap || network?.supportCrossChainSwap);
}

export function getVisibleSwapTabSwitchType(type?: ESwapTabSwitchType) {
  return type === ESwapTabSwitchType.BRIDGE ? ESwapTabSwitchType.SWAP : type;
}

// Top-level Trade tab highlighted in the header. Limit lives inside Swap & Bridge.
export function getSwapTopTabType(type?: ESwapTabSwitchType) {
  if (type === ESwapTabSwitchType.STOCK || type === ESwapTabSwitchType.TWAP) {
    return type;
  }
  return ESwapTabSwitchType.SWAP;
}

export function getSwapSupportCheckType(type?: ESwapTabSwitchType) {
  return type === ESwapTabSwitchType.BRIDGE
    ? ESwapTabSwitchType.BRIDGE
    : getVisibleSwapTabSwitchType(type);
}

export function isSwapTwapSupportedNetwork(
  network?: Pick<ISwapNetworkBase, 'networkId' | 'supportTwap'>,
) {
  return Boolean(network?.supportTwap);
}

// Older network caches can predate TWAP and omit the flag on every entry.
export function hasTwapNetworkFlags(networks: readonly ISwapNetworkBase[]) {
  return networks.some((net) => typeof net.supportTwap === 'boolean');
}

export function canSelectTwapNetwork(
  networks: readonly ISwapNetworkBase[],
  networkId: string,
) {
  return (
    !hasTwapNetworkFlags(networks) ||
    networks.some(
      (net) => net.networkId === networkId && isSwapTwapSupportedNetwork(net),
    )
  );
}
