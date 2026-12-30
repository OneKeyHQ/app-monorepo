import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

export function portfolioItemKey(item: IMarketAccountPortfolioDisplayItem) {
  return stringUtils.stableStringify([
    item.networkId,
    item.tokenId,
    item.accountAddress,
    item.tokenAddress,
  ]);
}
