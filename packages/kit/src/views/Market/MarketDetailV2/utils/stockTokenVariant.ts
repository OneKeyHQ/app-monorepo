import {
  getDefaultStockTokenVariant,
  isStockTokenVariantTradable,
} from '@onekeyhq/shared/src/utils/stockTokenVariant';
import {
  equalTokenNoCaseSensitive,
  normalizeTokenContractAddress,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';

export {
  getDefaultStockTokenVariant,
  isStockTokenVariantTradable,
} from '@onekeyhq/shared/src/utils/stockTokenVariant';

// The tradable variant a route names, if it names one.
export function findStockRouteTokenVariant({
  variants,
  routeNetworkId,
  routeTokenAddress,
}: {
  variants: IMarketStockTokenVariant[];
  routeNetworkId?: string;
  routeTokenAddress?: string;
}) {
  return variants.find(
    (item) =>
      isStockTokenVariantTradable(item) &&
      equalTokenNoCaseSensitive({
        token1: {
          networkId: item.networkId,
          contractAddress: item.contractAddress,
        },
        token2: {
          networkId: routeNetworkId,
          contractAddress: routeTokenAddress,
        },
      }),
  );
}

/**
 * The variant a stock detail opens on: the tradable variant the route names,
 * otherwise the stock's default tradable variant. `fundedNetworkIds` only
 * shapes that default; a route's own token is never second-guessed.
 */
export function resolveStockTokenVariantSelection({
  variants,
  defaultTokenId,
  routeNetworkId,
  routeTokenAddress,
  preferredIssuer,
  fundedNetworkIds,
}: {
  variants: IMarketStockTokenVariant[];
  defaultTokenId?: string;
  routeNetworkId?: string;
  routeTokenAddress?: string;
  preferredIssuer?: string;
  fundedNetworkIds?: ReadonlySet<string>;
}) {
  return (
    findStockRouteTokenVariant({
      variants,
      routeNetworkId,
      routeTokenAddress,
    }) ??
    getDefaultStockTokenVariant(
      variants,
      defaultTokenId,
      preferredIssuer,
      fundedNetworkIds,
    )
  );
}
/**
 * Identity a portfolio balance lookup is keyed on. Lives here rather than
 * beside the fetch so a component can ask whether a variant's balance was
 * established without pulling the background proxy in with it.
 */
export function getStockPortfolioVariantKey(variant: IMarketStockTokenVariant) {
  const contractAddress =
    normalizeTokenContractAddress({
      networkId: variant.networkId,
      contractAddress: variant.contractAddress,
    }) ?? variant.contractAddress;
  return `${variant.networkId}:${contractAddress}`;
}

export function getStockTokenVariantActionIdentity(
  variant?: IMarketStockTokenVariant,
) {
  if (!variant?.networkId?.trim() || !variant.contractAddress?.trim()) {
    return undefined;
  }

  return {
    networkId: variant.networkId,
    address: variant.contractAddress,
    symbol: variant.symbol,
  };
}
