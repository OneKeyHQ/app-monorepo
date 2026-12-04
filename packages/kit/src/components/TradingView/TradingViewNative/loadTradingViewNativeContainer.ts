// The one import of the chart, so every page shares its chunk. The chart's
// layout flows load from that chunk, which leaves the chart's own modules
// out of theirs.
export const loadTradingViewNativeContainer = () =>
  import('./TradingViewNativeContainer');
