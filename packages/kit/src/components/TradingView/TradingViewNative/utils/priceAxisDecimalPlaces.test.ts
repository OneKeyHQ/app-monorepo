import { getTradingViewNativePriceAxisDecimalPlaces } from './priceAxisDecimalPlaces';

// `priceDecimalPlaces` is what the Perps chart passes: 6 - szDecimals for a
// perp, 8 - szDecimals for a spot pair.
function axisDecimals(
  coin: string,
  latestPrice: number | undefined,
  priceDecimalPlaces: number | undefined,
) {
  return getTradingViewNativePriceAxisDecimalPlaces({
    coin,
    latestPrice,
    priceDecimalPlaces,
    sourceKind: 'hyperliquid',
  });
}

describe('getTradingViewNativePriceAxisDecimalPlaces', () => {
  it('shows a perp priced at 1 or more at five significant figures at most', () => {
    expect(axisDecimals('HYPE', 61.6, 4)).toBe(3);
    expect(axisDecimals('ETH', 1483.1, 2)).toBe(1);
    expect(axisDecimals('BTC', 47_340, 1)).toBe(0);
    // A builder-deployed dex's perp follows the same rule.
    expect(axisDecimals('xyz:NVDA', 128.55, 3)).toBe(2);
  });

  it('never shows more than the instrument has', () => {
    // szDecimals 5: one decimal, where five figures would allow four.
    expect(axisDecimals('BTC', 9.5, 1)).toBe(1);
  });

  it('follows the latest price as it changes magnitude', () => {
    expect(axisDecimals('HYPE', 9.9876, 4)).toBe(4);
    expect(axisDecimals('HYPE', 10.012, 4)).toBe(3);
    expect(axisDecimals('HYPE', 100.5, 4)).toBe(2);
    // Below 1 the instrument's own decimals are kept.
    expect(axisDecimals('HYPE', 0.987_65, 4)).toBe(4);
  });

  it('keeps the decimals of a perp priced below 1', () => {
    expect(axisDecimals('kPEPE', 0.003_64, 6)).toBe(6);
    expect(axisDecimals('DOGE', 0.048_06, 6)).toBe(6);
  });

  it('keeps the decimals of a spot pair at any price', () => {
    expect(axisDecimals('@107', 61.609, 6)).toBe(6);
    expect(axisDecimals('@142', 47_283, 3)).toBe(3);
    expect(axisDecimals('PURR/USDC', 0.058_644, 8)).toBe(8);
    expect(axisDecimals('@367', 0.000_568, 6)).toBe(6);
  });

  it('keeps the decimals until a latest price is known', () => {
    expect(axisDecimals('ETH', undefined, 2)).toBe(2);
    expect(axisDecimals('ETH', Number.NaN, 2)).toBe(2);
    expect(axisDecimals('ETH', 1483.1, undefined)).toBeUndefined();
  });

  it('leaves the axis of other sources to their own decimals', () => {
    expect(
      getTradingViewNativePriceAxisDecimalPlaces({
        coin: undefined,
        latestPrice: 1483.1,
        priceDecimalPlaces: 2,
        sourceKind: 'market',
      }),
    ).toBeUndefined();
  });
});
