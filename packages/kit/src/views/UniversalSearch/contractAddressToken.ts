import { orderBy } from 'lodash';

import { normalizeMarketTokenAddress } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketTokenIdentity';
import type { IUniversalSearchResultItem } from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

/**
 * The token results whose contract address is exactly the searched text,
 * including the records without a symbol the search returns for chains it
 * holds no token data for.
 */
export function matchContractAddress(
  items: IUniversalSearchResultItem[],
  input: string,
) {
  const query = input.trim();
  // Would match native coins, which have no address.
  if (!query) {
    return [];
  }
  return items.flatMap((item) => {
    if (item.type !== EUniversalSearchType.V2MarketToken) {
      return [];
    }
    const { address, network } = item.payload;
    return network &&
      normalizeMarketTokenAddress(address, network) ===
        normalizeMarketTokenAddress(query, network)
      ? [item]
      : [];
  });
}

/**
 * The matched token to lead with. One address can be a token on several
 * chains: the most liquid one is taken, or the first result when none has
 * liquidity. Records without a symbol are passed over.
 */
export function findContractAddressToken(
  items: IUniversalSearchResultItem[],
  input: string,
) {
  const matches = matchContractAddress(items, input).filter(({ payload }) =>
    payload.symbol?.trim(),
  );
  // A stable sort, so equal ones keep the order of the results.
  return orderBy(
    matches,
    ({ payload }) => Number(payload.liquidity) || 0,
    'desc',
  ).at(0);
}
