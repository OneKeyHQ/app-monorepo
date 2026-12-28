import { getSwapTokenSelectorTokenKey } from '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop/SwapTokenSelectorDesktop.utils';
import {
  mergeSwapSearchTokenBalance,
  sortAllNetworkTokens,
} from '@onekeyhq/kit/src/views/Swap/hooks/useSwapTokens.utils';
import { stripSwapTokenAccountFields } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceOwnerUtils';
import type { IEarnPayWithToken } from '@onekeyhq/shared/src/routes';
import { isTokenSelectorDappTokenFilterSupportedNetworkBase } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { matchesPayTokenKeyword } from '../EarnRouter/earnRouter.utils';

// The all-network request is anonymous. Its answers own token metadata
// (including risk), but only the captured payment accounts own balances.
// One native asset can be payable from several derivations of the same wallet.
export function getPayWithNetworkTokens({
  tokens,
  held,
  networks,
  keyword,
  lpToken,
}: {
  tokens: ISwapToken[];
  held: IEarnPayWithToken[];
  networks: ISwapNetwork[];
  keyword: string;
  lpToken?: boolean;
}): IEarnPayWithToken[] {
  const allowed = new Map(
    networks
      .filter(
        (network) =>
          !lpToken ||
          isTokenSelectorDappTokenFilterSupportedNetworkBase(network),
      )
      .map((network) => [network.networkId, network]),
  );
  const balances = new Map<string, IEarnPayWithToken[]>();
  held.forEach((token) => {
    if (!allowed.has(token.networkId)) return;
    const key = getSwapTokenSelectorTokenKey(token);
    const payers = balances.get(key) ?? [];
    payers.push(token);
    balances.set(key, payers);
  });
  const rows: IEarnPayWithToken[] = [];
  tokens.forEach((token) => {
    const network = allowed.get(token.networkId);
    if (!network) return;
    const key = getSwapTokenSelectorTokenKey(token);
    const payers = balances.get(key);
    const metadata = {
      ...stripSwapTokenAccountFields(token),
      payWithAccountId: undefined,
      payerLabel: undefined,
      networkLogoURI: token.networkLogoURI || network.logoURI,
    };
    if (payers) {
      balances.delete(key);
      for (const payer of payers) {
        rows.push({
          ...mergeSwapSearchTokenBalance(metadata, payer),
          payWithAccountId: payer.payWithAccountId,
          payerLabel: payer.payerLabel,
        });
      }
    } else {
      rows.push(metadata);
    }
  });
  // Pay with also accepts held assets which the Swap directory omits.
  if (!lpToken) {
    for (const payers of balances.values()) {
      rows.push(
        ...payers.filter((token) => matchesPayTokenKeyword(token, keyword)),
      );
    }
  }
  return sortAllNetworkTokens(rows);
}
