import { isNetworkScopedTokenContract } from '@onekeyhq/shared/src/utils/searchInputUtils';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

export type ITokenSelectorSearchTokenList<TContext extends string = string> = {
  tokens: IAccountToken[];
  searchKey: string;
  filterContext: TContext;
};

// Backend search results are only meaningful for the exact keywords + filter
// context they were fetched with. Keep them while the selector stays on that
// query and clear them the moment it moves on, so the local filter never
// merges rows that belong to another query.
export function resolveSearchTokenListForKeywords<TContext extends string>({
  prev,
  keywords,
  filterContext,
}: {
  prev: ITokenSelectorSearchTokenList<TContext>;
  keywords: string;
  filterContext: TContext;
}): ITokenSelectorSearchTokenList<TContext> {
  if (prev.searchKey === keywords && prev.filterContext === filterContext) {
    return prev;
  }
  return { tokens: [], searchKey: '', filterContext };
}

// A response may apply only when (1) no newer request superseded it and (2)
// the input still reads the keywords it was fetched for. (2) closes the window
// between the live key moving on and the next request firing: without it a
// slower response for an intermediate query ("usd" while editing "usdt" into
// "sol") lands after the user finished typing and shows the wrong list until
// the next debounce fires (OK-61484).
export function shouldApplySearchResponse({
  requestContext,
  latestRequestContext,
  keywords,
  liveSearchKey,
}: {
  requestContext: string;
  latestRequestContext: string;
  keywords: string;
  liveSearchKey: string;
}): boolean {
  return requestContext === latestRequestContext && keywords === liveSearchKey;
}

// Resolves the target networkId and keywords for TokenSelector remote search.
// Keeps the current single-chain scope when the query is a network-specific
// contract format (e.g. 32-byte hex on Aptos/Starknet/CKB/NEAR/Cardano or a
// 33-byte Cardano asset unit) so widening to All Networks does not block it,
// while widening other cross-network queries to allNetworksId.
export function resolveTokenSelectorSearchRequest({
  keywords,
  networkId,
  crossNetworkSearchEnabled,
  crossNetworkQuery,
  allNetworksId,
}: {
  keywords: string;
  networkId: string;
  crossNetworkSearchEnabled: boolean;
  crossNetworkQuery?: { networkId?: string; keywords: string };
  allNetworksId: string;
}): { networkId: string; keywords: string } {
  const effectiveKeywords = crossNetworkQuery?.keywords ?? keywords;
  const effectiveNetworkId =
    crossNetworkQuery?.networkId ??
    (crossNetworkSearchEnabled &&
    !isNetworkScopedTokenContract(keywords, networkId)
      ? allNetworksId
      : networkId);
  return {
    networkId: effectiveNetworkId,
    keywords: effectiveKeywords,
  };
}
