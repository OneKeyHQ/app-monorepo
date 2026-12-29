import type { ITradingViewNativeSource } from '../types';

/** A short name for a source, for hosts that do not name their symbol. */
export function getTradingViewNativeSourceLabel(
  source: ITradingViewNativeSource,
) {
  if (source.kind === 'hyperliquid') {
    // Sub-DEX coins carry their DEX, e.g. `xyz:NVDA`.
    return source.coin.split(':').pop() ?? source.coin;
  }
  if (source.kind === 'market') {
    return source.symbol.toUpperCase();
  }
  if (source.kind === 'stock') {
    return source.stockId.toUpperCase();
  }
  return source.assetId.toUpperCase();
}
