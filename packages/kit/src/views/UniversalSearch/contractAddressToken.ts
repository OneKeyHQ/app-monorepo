import { orderBy } from 'lodash';

import {
  hasMarketContractAddress,
  normalizeMarketTokenAddress,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketTokenIdentity';
import type { IUniversalSearchResultItem } from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

/**
 * The token result whose contract address is exactly the searched text. One
 * address can be a token on several chains: the most liquid one is taken, or
 * the first result when none has liquidity. Records without a symbol, which
 * the search returns for chains it holds no token data for, are passed over.
 */
export function findContractAddressToken(
  items: IUniversalSearchResultItem[],
  input: string,
) {
  const query = input.trim();
  if (!hasMarketContractAddress(query)) {
    return undefined;
  }
  const matches = items.flatMap((item) => {
    if (item.type !== EUniversalSearchType.V2MarketToken) {
      return [];
    }
    const { address, network, symbol } = item.payload;
    return network &&
      symbol?.trim() &&
      normalizeMarketTokenAddress(address, network) ===
        normalizeMarketTokenAddress(query, network)
      ? [item]
      : [];
  });
  // A stable sort, so equal ones keep the order of the results.
  return orderBy(
    matches,
    ({ payload }) => Number(payload.liquidity) || 0,
    'desc',
  ).at(0);
}
