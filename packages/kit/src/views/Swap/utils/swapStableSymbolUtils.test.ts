import { isSwapUsdStableSymbol } from './swapStableSymbolUtils';

describe('isSwapUsdStableSymbol', () => {
  it.each([
    ['USDC', true],
    ['usdt', true],
    [' usdt0 ', true],
    ['USD₮0', true],
    ['usd₮', true],
    ['USD1', true],
    ['rlusd', true],
    ['USDT00', false],
    ['USD₮1', false],
    ['USD10', false],
    ['sRLUSD', false],
    [' DAI ', true],
    ['USDC.e', true],
    ['ETH', false],
    ['WBTC', false],
    ['', false],
    [undefined, false],
  ])('%s is a USD stablecoin symbol: %s', (symbol, expected) => {
    expect(isSwapUsdStableSymbol(symbol)).toBe(expected);
  });
});
