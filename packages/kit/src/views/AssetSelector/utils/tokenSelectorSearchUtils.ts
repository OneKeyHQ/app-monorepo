import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { isHex64TokenAddressOnNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import type {
  IAccountToken,
  ISearchTokensParams,
} from '@onekeyhq/shared/types/token';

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

// The backend request of one search run. A stripped network name scopes it to
// that network in either mode. Otherwise single-network cross mode widens to
// onekeyall, while all-networks mode keeps its own networkId (already
// onekeyall).
// A 32-byte hex keyword stays on the selected network when it is a token
// address there: the background withholds it from a wider search, where it
// cannot be told from a private key.
// The text as typed goes along for the background's credential check:
// stripping a network name can leave most of a recovery phrase.
export function buildTokenSelectorSearchParams({
  keywords,
  networkId,
  crossNetworkSearchEnabled,
  crossNetworkQuery,
}: {
  keywords: string;
  networkId: string;
  crossNetworkSearchEnabled: boolean;
  crossNetworkQuery: { networkId?: string; keywords: string } | undefined;
}): Pick<ISearchTokensParams, 'networkId' | 'keywords' | 'typedKeywords'> {
  const widenToAllNetworks =
    crossNetworkSearchEnabled &&
    !isHex64TokenAddressOnNetwork({ networkId, keywords });
  return {
    networkId:
      crossNetworkQuery?.networkId ??
      (widenToAllNetworks ? getNetworkIdsMap().onekeyall : networkId),
    keywords: crossNetworkQuery?.keywords ?? keywords,
    typedKeywords: keywords,
  };
}
