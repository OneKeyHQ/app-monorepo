const USD_STABLE_SYMBOLS = new Set([
  'USDC',
  'USDT',
  'USDT0',
  'USD₮',
  'USD₮0',
  'USD1',
  'RLUSD',
  'DAI',
  'USDS',
  'USDE',
  'PYUSD',
  'FDUSD',
  'USDC.E',
  'USDBC',
]);

// Symbol-only and synchronous: it picks which side a displayed price is quoted
// in (TWAP and limit orders). Logic that must be exact asks the backend by
// contract address through fetchSwapStableTokenStatus in swapStableCoinUtils.
// Kept free of imports so pure display helpers can use it.
export function isSwapUsdStableSymbol(symbol?: string): boolean {
  if (!symbol) return false;
  return USD_STABLE_SYMBOLS.has(symbol.trim().toUpperCase());
}
