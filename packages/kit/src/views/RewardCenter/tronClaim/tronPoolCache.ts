import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

export type ITronPool = { remaining: number; total: number };

// Today's free-energy inventory is one pool shared by every address, unlike
// the claim state and the monthly quota, which belong to an address. The last
// known pool of a network is kept for the app session: switching accounts or
// reopening the page shows it at once and updates it in place, instead of
// going back to a placeholder and restarting the progress bar from zero.
const tronPoolCache = new Map<string, ITronPool>();

export function clearTronPoolCache() {
  tronPoolCache.clear();
}

export function rememberTronPool(networkId: string, pool: ITronPool) {
  tronPoolCache.set(networkId, pool);
}

export function readTronPool(networkId: string) {
  return tronPoolCache.get(networkId);
}

// The last known pool of a TRON network, for a caller that has to paint the
// claim view before an account has been resolved.
export function getCachedTronPool(networkId?: string) {
  return tronPoolCache.get(
    networkId && networkUtils.isTronNetworkByNetworkId(networkId)
      ? networkId
      : getNetworkIdsMap().trx,
  );
}
