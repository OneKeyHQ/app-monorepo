import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import { isHex64TokenContractOnNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

// Search text that is exactly 32-byte hex. It has the form of a private key
// and, on some networks, of a token contract, so it is never searched: the
// selector matches it against the tokens it already has, and looks it up by
// contract only when the user asks. No other text is handled this way.
export function getSwapTokenContractKeyword(keywords?: string) {
  const text = keywords?.trim() ?? '';
  return isHex64KeyFormat(text) ? text.toLowerCase() : undefined;
}

// The tokens among `sources` with that contract, one per network. A token from
// an earlier source wins, so a holding keeps its balance.
export function findSwapTokensByContract({
  contractAddress,
  sources,
}: {
  contractAddress: string;
  sources: (readonly ISwapToken[] | undefined)[];
}): ISwapToken[] {
  const found = new Map<string, ISwapToken>();
  for (const tokens of sources) {
    for (const token of tokens ?? []) {
      if (
        !found.has(token.networkId) &&
        token.contractAddress?.toLowerCase() === contractAddress
      ) {
        found.set(token.networkId, token);
      }
    }
  }
  return [...found.values()];
}

// The networks where that text has the form of a token contract.
export function filterSwapTokenContractNetworks<
  T extends { networkId: string },
>({
  contractAddress,
  networks,
}: {
  contractAddress: string;
  networks: readonly T[];
}): T[] {
  return networks.filter(({ networkId }) =>
    isHex64TokenContractOnNetwork({ networkId, contractAddress }),
  );
}
