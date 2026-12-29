import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { IEarnAssetContractMatch } from '@onekeyhq/shared/types/earn/earnAssetSelect';
import type { IToken } from '@onekeyhq/shared/types/token';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopWalletNetworkGroup,
} from '../../components/desktopHome/earnDesktopHome.utils';

type IProtocolOffer = Extract<IEarnDesktopHoldOffer, { kind: 'protocol' }>;

function matchesTokenAddress(
  info: Pick<IToken, 'networkId' | 'isNative' | 'address'> | undefined,
  networkId: string,
  address: string,
) {
  return (
    !!info?.address &&
    !info.isNative &&
    (!info.networkId || info.networkId === networkId) &&
    normalizeTokenContractAddress({
      networkId,
      contractAddress: info.address,
    }) ===
      normalizeTokenContractAddress({ networkId, contractAddress: address })
  );
}

export async function resolveEarnAssetContracts({
  address,
  selectedNetworkId,
  offersBySymbol,
  holdings,
  signal,
}: {
  address: string;
  selectedNetworkId?: string;
  offersBySymbol: Map<string, IEarnDesktopHoldOffer[]>;
  holdings: IEarnDesktopWalletNetworkGroup[];
  signal: AbortSignal;
}) {
  const byNetwork = new Map<string, Map<string, IProtocolOffer[]>>();
  const hints = new Map<string, Set<string>>();
  const matches: IEarnAssetContractMatch[] = [];
  let incomplete = false;
  const normalized = (networkId: string, value: string) =>
    normalizeTokenContractAddress({ networkId, contractAddress: value });
  const addHint = (networkId: string, symbol: string) => {
    const symbols = hints.get(networkId) ?? new Set<string>();
    symbols.add(symbol.toLowerCase());
    hints.set(networkId, symbols);
  };
  offersBySymbol.forEach((offers, symbol) => {
    offers.forEach((offer) => {
      const networkId =
        offer.kind === 'protocol'
          ? offer.item.network.networkId
          : offer.offer.market.networkId;
      if (selectedNetworkId && selectedNetworkId !== networkId) return;
      if (offer.kind === 'lending') {
        if (
          offer.offer.tokenAddress &&
          normalized(networkId, offer.offer.tokenAddress) ===
            normalized(networkId, address)
        )
          addHint(networkId, symbol);
        return;
      }
      const bySymbol =
        byNetwork.get(networkId) ?? new Map<string, IProtocolOffer[]>();
      const entries = bySymbol.get(symbol) ?? [];
      entries.push(offer);
      bySymbol.set(symbol, entries);
      byNetwork.set(networkId, bySymbol);
    });
  });
  holdings.forEach((group) => {
    if (!byNetwork.has(group.networkId)) return;
    group.tokens.forEach((token) => {
      if (matchesTokenAddress(token, group.networkId, address))
        addHint(group.networkId, token.symbol);
    });
  });

  const limit = pLimit(4);
  await Promise.all(
    [...byNetwork].map(async ([networkId, bySymbol]) => {
      const evm = networkUtils.isEvmNetwork({ networkId });
      if (/^0x/i.test(address) !== evm) return;
      if (
        !evm &&
        !networkUtils.isSolanaNetworkByNetworkId(networkId) &&
        !networkUtils.isTronNetworkByNetworkId(networkId)
      )
        return;
      // Wallet holdings and lending reserves only identify candidate symbols.
      // When the wallet has no match, use public metadata without an account.
      if (!hints.has(networkId) && !signal.aborted) {
        try {
          const token = await limit(async () =>
            signal.aborted
              ? undefined
              : backgroundApiProxy.serviceToken.fetchTokenInfoOnly({
                  networkId,
                  tokenAddress: address,
                }),
          );
          const info = token?.info;
          if (info?.symbol && matchesTokenAddress(info, networkId, address))
            addHint(networkId, info.symbol);
        } catch {
          incomplete = true;
        }
      }
      await Promise.all(
        [...(hints.get(networkId) ?? [])].map(async (symbol) => {
          const offers = bySymbol.get(symbol) ?? [];
          const keys = await Promise.all(
            [
              ...new Map(offers.map((offer) => [offer.key, offer])).values(),
            ].map((offer) =>
              limit(async () => {
                if (signal.aborted || !offer.item.symbol) return undefined;
                try {
                  const detail =
                    await backgroundApiProxy.serviceStaking.getProtocolDetails({
                      networkId,
                      provider: offer.item.provider.name,
                      symbol: offer.item.symbol,
                      vault: offer.item.provider.vault,
                    });
                  const info = detail?.token?.info;
                  if (matchesTokenAddress(info, networkId, address))
                    return offer.key;
                } catch {
                  incomplete = true;
                }
                return undefined;
              }),
            ),
          );
          const protocolOfferKeys = keys.filter(
            (key): key is string => key !== undefined,
          );
          if (protocolOfferKeys.length)
            matches.push({
              symbol,
              networkId,
              address,
              protocolOfferKeys,
              rate: Math.max(
                ...offers
                  .filter((offer) => protocolOfferKeys.includes(offer.key))
                  .map((offer) => offer.apr),
              ),
            });
        }),
      );
    }),
  );
  return { matches, incomplete };
}
