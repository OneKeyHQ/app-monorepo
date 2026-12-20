import { isSwapUsdStableSymbol } from './swapStableSymbolUtils';

describe('isSwapUsdStableSymbol', () => {
  it.each([
    ['USDC', true],
    ['usdt', true],
    [' DAI ', true],
    ['gho', true],
    ['USDC.e', true],
    ['ETH', false],
    ['WBTC', false],
    ['', false],
    [undefined, false],
  ])('%s is a USD stablecoin symbol: %s', (symbol, expected) => {
    expect(isSwapUsdStableSymbol(symbol)).toBe(expected);
  });
});
