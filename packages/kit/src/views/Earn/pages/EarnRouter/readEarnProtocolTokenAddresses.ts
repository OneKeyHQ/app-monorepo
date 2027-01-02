import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { IEarnAssetContractMatch } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

/** A protocol's deposit token: its network, provider and symbol */
export const getProtocolTokenKey = (item: IStakeProtocolListItem) =>
  JSON.stringify([
    item.network.networkId,
    item.provider.name.toLowerCase(),
    item.symbol ?? '',
  ]);

// The staking config ships with the app, so a read holds for the session;
// a failed one is dropped and asked again next time
const tokenAddressReads = new Map<string, Promise<string | undefined>>();

/**
 * The contract each protocol takes deposits in, as the app's staking config
 * names it. A network's own coin, a disabled flow, a provider the config
 * does not know and Pendle's many tokens have none
 */
export async function readEarnProtocolTokenAddresses(
  items: IStakeProtocolListItem[],
) {
  const unique = new Map<string, IStakeProtocolListItem>();
  items.forEach((item) => {
    const key = getProtocolTokenKey(item);
    if (item.symbol && !unique.has(key)) unique.set(key, item);
  });
  // The tokens not read yet this session, in one background call
  const missing = [...unique].filter(([key]) => !tokenAddressReads.has(key));
  if (missing.length) {
    const read =
      backgroundApiProxy.serviceStaking.getStakingConfigTokenAddresses(
        missing.map(([, item]) => ({
          networkId: item.network.networkId,
          provider: item.provider.name,
          symbol: item.symbol ?? '',
        })),
      );
    missing.forEach(([key], index) => {
      tokenAddressReads.set(
        key,
        read.then((addresses) => addresses[index] ?? undefined),
      );
    });
  }
  const entries = await Promise.all(
    [...unique.keys()].map(async (key) => {
      const read = tokenAddressReads.get(key);
      try {
        return { key, address: await read };
      } catch {
        if (tokenAddressReads.get(key) === read) tokenAddressReads.delete(key);
        return { key, address: undefined };
      }
    }),
  );
  const addresses = new Map<string, string>();
  entries.forEach(({ key, address }) => {
    if (address) addresses.set(key, address);
  });
  return addresses;
}

/**
 * A pasted contract bound to the protocol offers whose configured token it
 * is, on the network picked or on any: the binding the contract resolver
 * makes from each protocol's details, without asking for them
 */
export function matchEarnProtocolContracts({
  address,
  selectedNetworkId,
  offersBySymbol,
  tokenAddresses,
}: {
  address: string;
  selectedNetworkId?: string;
  offersBySymbol: Map<string, IEarnDesktopHoldOffer[]>;
  tokenAddresses: Map<string, string>;
}): IEarnAssetContractMatch[] {
  const matches: IEarnAssetContractMatch[] = [];
  offersBySymbol.forEach((offers, symbol) => {
    const byNetwork = new Map<string, IEarnAssetContractMatch>();
    offers.forEach((offer) => {
      if (offer.kind !== 'protocol') return;
      const networkId = offer.item.network.networkId;
      if (selectedNetworkId && selectedNetworkId !== networkId) return;
      const tokenAddress =
        offer.strategyKind === 'usdai-usdc'
          ? ArbitrumUSDC
          : tokenAddresses.get(getProtocolTokenKey(offer.item));
      const pasted = normalizeTokenContractAddress({
        networkId,
        contractAddress: address,
      });
      if (
        !tokenAddress ||
        !pasted ||
        normalizeTokenContractAddress({
          networkId,
          contractAddress: tokenAddress,
        }) !== pasted
      )
        return;
      const match = byNetwork.get(networkId) ?? {
        symbol,
        networkId,
        address,
        protocolOfferKeys: [],
        rate: offer.apr,
      };
      if (!match.protocolOfferKeys.includes(offer.key))
        match.protocolOfferKeys.push(offer.key);
      match.rate = Math.max(match.rate, offer.apr);
      byNetwork.set(networkId, match);
    });
    matches.push(...byNetwork.values());
  });
  return matches;
}

/** Two bindings of one pasted contract, each token and network once */
export function mergeEarnContractMatches(
  matches: IEarnAssetContractMatch[],
  more: IEarnAssetContractMatch[],
) {
  const merged = matches.map((match) => ({
    ...match,
    protocolOfferKeys: [...match.protocolOfferKeys],
  }));
  more.forEach((match) => {
    const kept = merged.find(
      (item) =>
        item.symbol === match.symbol && item.networkId === match.networkId,
    );
    if (!kept) {
      merged.push({
        ...match,
        protocolOfferKeys: [...match.protocolOfferKeys],
      });
      return;
    }
    match.protocolOfferKeys.forEach((key) => {
      if (!kept.protocolOfferKeys.includes(key))
        kept.protocolOfferKeys.push(key);
    });
    kept.rate = Math.max(kept.rate, match.rate);
  });
  return merged;
}
