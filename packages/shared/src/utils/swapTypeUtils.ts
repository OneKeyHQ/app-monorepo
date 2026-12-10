import { ESwapTabSwitchType } from '../../types/swap/types';

import type { ISwapNetwork } from '../../types/swap/types';

// The Swap tab takes a network that trades on its own chain or across chains.
export function canNetworkEnterSwap(
  network?: Pick<ISwapNetwork, 'supportSingleSwap' | 'supportCrossChainSwap'>,
) {
  return Boolean(network?.supportSingleSwap || network?.supportCrossChainSwap);
}

export function getVisibleSwapTabSwitchType(type?: ESwapTabSwitchType) {
  return type === ESwapTabSwitchType.BRIDGE ? ESwapTabSwitchType.SWAP : type;
}

export function getSwapSupportCheckType(type?: ESwapTabSwitchType) {
  return type === ESwapTabSwitchType.BRIDGE
    ? ESwapTabSwitchType.BRIDGE
    : getVisibleSwapTabSwitchType(type);
}
