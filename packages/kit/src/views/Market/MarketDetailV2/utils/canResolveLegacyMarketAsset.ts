import { findLegacyMarketWatchlistItem } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

/**
 * Whether Market detail, opened for this token, looks for an asset the token
 * belongs to. When it finds one, the page shows the asset and its chart.
 */
export function canResolveLegacyMarketAsset({
  isNative,
  marketTokenCategory,
  networkId,
  tokenAddress,
  watchlistItems,
}: {
  isNative: boolean;
  marketTokenCategory: string | undefined;
  networkId: string;
  tokenAddress: string;
  watchlistItems: IMarketWatchListItemV2[];
}) {
  const network = networkUtils.getLocalNetworkInfo(networkId);
  return Boolean(
    !marketTokenCategory &&
    network &&
    !network.isTestnet &&
    (isNative ||
      findLegacyMarketWatchlistItem(watchlistItems, {
        isNative,
        networkId,
        tokenAddress,
      })),
  );
}
