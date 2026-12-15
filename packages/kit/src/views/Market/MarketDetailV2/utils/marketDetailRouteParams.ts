import type {
  ETabMarketRoutes,
  ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';

export type IMarketDetailRouteParams =
  | ITabMarketParamList[ETabMarketRoutes.MarketDetailV2]
  | ITabMarketParamList[ETabMarketRoutes.MarketStockDetail]
  | ITabMarketParamList[ETabMarketRoutes.MarketNativeDetail];

function hasNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function getSafeMarketDetailRouteParams<T extends object>(
  params: T | null | undefined,
): T | undefined {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return undefined;
  }
  return params;
}

export function hasValidMarketDetailTarget(
  params: unknown,
): params is IMarketDetailRouteParams {
  const safeParams = getSafeMarketDetailRouteParams(
    params as Record<string, unknown> | null | undefined,
  );
  if (!safeParams) {
    return false;
  }
  return (
    hasNonEmptyString(safeParams.stockId) ||
    hasNonEmptyString(safeParams.marketTokenId) ||
    hasNonEmptyString(safeParams.swapTokenSymbol) ||
    hasNonEmptyString(safeParams.network) ||
    hasNonEmptyString(safeParams.tokenAddress)
  );
}
