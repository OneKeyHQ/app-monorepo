import type {
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IBorrowReservePair,
} from '@onekeyhq/shared/types/staking';

import { MORPHO_MARKET_PROVIDER } from './borrowMarketDisplayName';
import { buildBorrowMarketKey } from './borrowMarketKey';

// Morpho's markets are a pair each, and there are hundreds. The server lists
// them as one entry per network that names its pairs. Past that entry a pair
// is a market like Aave's: its own address, name, position and Health Factor

export const toPairMarket = (
  market: IBorrowMarketItem,
  pair: Pick<IBorrowReservePair, 'marketAddress' | 'marketName'>,
): IBorrowMarketItem => ({
  ...market,
  marketAddress: pair.marketAddress,
  name: pair.marketName,
});

/** A market's entry in the server's list: its own, or the one its pair is in */
export const findMarketEntry = (
  entries: IBorrowMarketItem[] | null | undefined,
  market: Pick<IBorrowMarketItem, 'provider' | 'networkId' | 'marketAddress'>,
): IBorrowMarketItem | undefined => {
  const key = buildBorrowMarketKey(market);
  return entries?.find(
    (entry) =>
      buildBorrowMarketKey(entry) === key ||
      (market.provider === MORPHO_MARKET_PROVIDER &&
        entry.provider === market.provider &&
        entry.networkId === market.networkId),
  );
};

/**
 * The account's position in each of a network's pairs, from the one answer
 * that covers them all. An entry without pairs, with nothing held in them, or
 * whose rows don't name their market, stays as it is
 */
export function splitPairPositions<
  T extends {
    market: IBorrowMarketItem;
    reserves?: IBorrowReserveItem;
    healthFactor?: IBorrowHealthFactor;
  },
>(entries: T[]): T[] {
  return entries.flatMap((entry) => {
    const { market, reserves } = entry;
    if (!reserves?.pairs) {
      return [entry];
    }
    const { pairs, alerts, overview, supplied, borrowed } = reserves;
    const heldByKey = new Map<string, string>();
    for (const { marketAddress } of [...supplied.assets, ...borrowed.assets]) {
      const raw = marketAddress ?? '';
      const normalized = raw.toLowerCase();
      if (!heldByKey.has(normalized)) {
        heldByKey.set(normalized, raw);
      }
    }
    if (!heldByKey.size || heldByKey.has('')) {
      return [entry];
    }
    const held = [...heldByKey.entries()];
    return held.map(([normalizedAddress, rawAddress]) => {
      const pair = pairs.find(
        (item) => item.marketAddress.toLowerCase() === normalizedAddress,
      );
      const health = pair?.healthFactorDetail;
      const status = health?.button?.data?.healthFactorDetail?.status;
      const isOwn = (asset: { marketAddress?: string }) =>
        asset.marketAddress?.toLowerCase() === normalizedAddress;
      const hasLoan = borrowed.assets.some(isOwn);
      return {
        ...entry,
        // A market the server no longer lists keeps the entry's own name
        market: pair
          ? toPairMarket(market, pair)
          : { ...market, marketAddress: rawAddress },
        reserves: {
          ...reserves,
          pairs: undefined,
          // The warnings are about the loans at risk, whichever they are. A
          // loan whose health isn't told may be one
          alerts:
            held.length === 1 || (hasLoan && status?.badge !== 'success')
              ? alerts
              : [],
          // The entry's rate is every pair's together
          overview:
            held.length === 1
              ? overview
              : { ...overview, netApy: { text: '' } },
          supplied: { ...supplied, assets: supplied.assets.filter(isOwn) },
          borrowed: { ...borrowed, assets: borrowed.assets.filter(isOwn) },
        },
        healthFactor: health ? { healthFactor: health } : undefined,
      };
    });
  });
}
