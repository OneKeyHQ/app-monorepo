import {
  getDisplayPriceScaleDecimals,
  isSpotInstrument,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import type { ITradingViewNativeSource } from '../types';

/**
 * Decimals of a symbol's price axis: its ticks, crosshair value and latest
 * price label. The chart's own symbol and each compared one get theirs here,
 * so a compared symbol reads as it does on a chart of its own. Undefined for
 * a source whose axis shows `priceDecimalPlaces` as it is.
 */
export function getTradingViewNativePriceAxisDecimalPlaces({
  coin,
  latestPrice,
  priceDecimalPlaces,
  sourceKind,
}: {
  /** The coin of a Hyperliquid source. */
  coin: string | undefined;
  latestPrice: number | undefined;
  priceDecimalPlaces: number | undefined;
  sourceKind: ITradingViewNativeSource['kind'];
}) {
  if (sourceKind !== 'hyperliquid') return undefined;
  if (
    priceDecimalPlaces === undefined ||
    latestPrice === undefined ||
    !Number.isFinite(latestPrice) ||
    latestPrice < 1 ||
    isSpotInstrument(coin)
  ) {
    // Preserve spot and sub-dollar precision instead of applying the perp display scale.
    return priceDecimalPlaces;
  }
  return Math.min(
    priceDecimalPlaces,
    getDisplayPriceScaleDecimals(latestPrice),
  );
}
