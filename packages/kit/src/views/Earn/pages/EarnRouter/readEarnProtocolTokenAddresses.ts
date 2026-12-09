import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import {
  isNativeTokenContractAddress,
  normalizeTokenContractAddress,
} from '@onekeyhq/shared/src/utils/tokenAddressUtils';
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

// Staking configs and vault token details hold for the session; a failed read
// is dropped and retried next time
const tokenAddressReads = new Map<string, Promise<string | undefined>>();
const settledTokenAddresses = new Map<string, string>();
const detailLimit = pLimit(6);

/**
 * The contract each protocol takes deposits in: from local staking config in
 * one batch call, or from protocol details for backend-driven symbol sets
 * such as Pendle. Native coins have no token contract.
 */
export async function readEarnProtocolTokenAddresses(
  items: IStakeProtocolListItem[],
  onProgress?: (partial: Map<string, string>) => void,
) {
  const unique = new Map<string, IStakeProtocolListItem>();
  items.forEach((item) => {
    const key = getProtocolTokenKey(item);
    if (item.symbol && !unique.has(key)) unique.set(key, item);
  });
  // The tokens not read yet this session: static config flows in one batch,
  // Pendle's backend-driven symbols via bounded protocol-detail reads
  const missing = [...unique].filter(([key]) => !tokenAddressReads.has(key));
  const configMissing = missing.filter(
    ([, item]) =>
      !earnUtils.isPendleProvider({ providerName: item.provider.name }),
  );
  const pendleMissing = missing.filter(([, item]) =>
    earnUtils.isPendleProvider({ providerName: item.provider.name }),
  );
  let configBatchRead: Promise<(string | null)[]> | undefined;
  if (configMissing.length) {
    const read =
      backgroundApiProxy.serviceStaking.getStakingConfigTokenAddresses(
        configMissing.map(([, item]) => ({
          networkId: item.network.networkId,
          provider: item.provider.name,
          symbol: item.symbol ?? '',
        })),
      );
    configBatchRead = read;
    configMissing.forEach(([key], index) => {
      tokenAddressReads.set(
        key,
        read.then((addresses) => {
          const resolved = addresses[index] ?? undefined;
          if (resolved) settledTokenAddresses.set(key, resolved);
          return resolved;
        }),
      );
    });
  }
  pendleMissing.forEach(([key, item]) => {
    const read = detailLimit(async () => {
      const detail = await backgroundApiProxy.serviceStaking.getProtocolDetails(
        {
          networkId: item.network.networkId,
          provider: item.provider.name,
          symbol: item.symbol ?? '',
          vault: item.provider.vault,
        },
      );
      const info = detail?.token?.info;
      const resolved =
        info?.address &&
        !info.isNative &&
        !isNativeTokenContractAddress({
          networkId: item.network.networkId,
          contractAddress: info.address,
        })
          ? info.address
          : undefined;
      if (resolved) settledTokenAddresses.set(key, resolved);
      return resolved;
    });
    tokenAddressReads.set(key, read);
  });
  if (onProgress && pendleMissing.length && configBatchRead) {
    void configBatchRead
      .then(() => {
        const partial = new Map<string, string>();
        unique.forEach((_item, key) => {
          const address = settledTokenAddresses.get(key);
          if (address) partial.set(key, address);
        });
        if (partial.size) onProgress(partial);
      })
      .catch(() => undefined);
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
      const tokenAddress = tokenAddresses.get(getProtocolTokenKey(offer.item));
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
