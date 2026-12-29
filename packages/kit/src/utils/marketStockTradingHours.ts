import { isOndoUSMarketStock } from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type { IMarketStockListVariant } from '@onekeyhq/shared/types/marketV2';

// The list feed carries no trading hours, so the 24/7 mark is inferred from
// the issuers: Ondo tokens follow the 24/5 US schedule, while the other
// issuers (xStocks, bStocks) trade around the clock.
export function isMarketStockAlwaysOpen({
  variants,
}: {
  variants?: readonly Pick<IMarketStockListVariant, 'issuer'>[];
}) {
  return Boolean(
    variants?.some((variant) => !isOndoUSMarketStock(variant.issuer)),
  );
}
