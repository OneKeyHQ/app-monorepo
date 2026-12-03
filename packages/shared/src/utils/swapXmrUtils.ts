import { presetNetworksMap } from '../config/presetNetworks';
import { XMR_COINGECKO_ID } from '../config/xmr';
import platformEnv from '../platformEnv';

import type { ISwapToken } from '../../types/swap/types';

export function isXmrSwapNetwork(networkId?: string) {
  return networkId === presetNetworksMap.xmr.id;
}

export function normalizeXmrSwapTokenBalanceMultiplier(token: ISwapToken) {
  if (
    isXmrSwapNetwork(token.networkId) &&
    token.balanceMultiplier !== undefined
  ) {
    return { ...token, balanceMultiplier: undefined };
  }
  return token;
}

export function isXmrUnavailableOnWeb(networkId?: string) {
  return platformEnv.isWeb && isXmrSwapNetwork(networkId);
}

export function isMarketXmrUnavailableOnWeb({
  networkId,
  assetId,
}: {
  networkId?: string;
  assetId?: string;
}) {
  // Asset-level Market lists identify Monero by its CoinGecko ID.
  return isXmrUnavailableOnWeb(
    assetId === XMR_COINGECKO_ID ? presetNetworksMap.xmr.id : networkId,
  );
}

export function isXmrSwapProvider(provider: string) {
  return provider === 'SwapChangelly' || provider === 'SwapRocketX';
}

export function hasXmrMainnetPrimaryAddressShape(
  address?: string,
): address is string {
  return Boolean(address && /^4[1-9A-HJ-NP-Za-km-z]{94}$/.test(address));
}

// XMR has no 100% stage: its network fee is only known once the provider
// transfer is built, so a full-balance amount cannot be offered.
export function getXmrSwapPercentageStages(stages: number[]) {
  return stages.filter((stage) => stage < 100);
}
