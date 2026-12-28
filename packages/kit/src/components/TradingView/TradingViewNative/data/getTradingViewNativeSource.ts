import { getTradingViewNativeWhitelistedHyperliquidSource } from './tradingViewNativeHyperliquidWhitelist';

import type { ITradingViewNativeHyperliquidWhitelistBranch } from './tradingViewNativeHyperliquidWhitelist';
import type { ITradingViewNativeSource } from '../types';

/**
 * Folds the case of hex addresses, but not of the names after them on Move
 * chains (`0x42::pool::LP<0x2::sui::SUI>`), where another case is another token.
 */
export function normalizeTradingViewNativeAddress(address: string) {
  const trimmedAddress = address.trim();
  return trimmedAddress.startsWith('0x')
    ? trimmedAddress.replace(/\b0x[0-9a-f]+/gi, (hex) => hex.toLowerCase())
    : trimmedAddress;
}

function normalizeMarketSymbol(symbol: string) {
  return symbol.trim().toUpperCase();
}

export function getTradingViewNativeMarketTokenKey({
  networkId,
  tokenAddress,
}: Pick<
  Extract<ITradingViewNativeSource, { kind: 'market' }>,
  'networkId' | 'tokenAddress'
>) {
  return `market:${networkId.trim()}:${normalizeTradingViewNativeAddress(
    tokenAddress,
  )}`;
}

export function getTradingViewNativeSourceKey(
  source: ITradingViewNativeSource,
) {
  if (source.kind === 'asset') {
    return `asset:${source.assetId.trim().toLowerCase()}`;
  }
  if (source.kind === 'hyperliquid') {
    return `hyperliquid:${source.environment}:${source.coin.trim()}`;
  }
  if (source.kind === 'stock') {
    return `stock:${source.stockId.trim().toUpperCase()}`;
  }
  const marketTokenKey = getTradingViewNativeMarketTokenKey(source);
  const hasTokenAddress = Boolean(
    normalizeTradingViewNativeAddress(source.tokenAddress),
  );
  const marketSourceKey = `${marketTokenKey}${
    hasTokenAddress ? '' : `:${normalizeMarketSymbol(source.symbol)}`
  }${source.isNative ? ':native' : ''}`;
  const normalizedFallbackCoinGeckoId = source.fallbackCoinGeckoId?.trim();
  return normalizedFallbackCoinGeckoId
    ? `${marketSourceKey}:coingecko:${normalizedFallbackCoinGeckoId}`
    : marketSourceKey;
}

export function getTradingViewNativeSource({
  fallbackCoinGeckoId,
  hyperliquidCoin,
  hyperliquidWhitelistBranch,
  isNative,
  marketDataSource,
  networkId,
  symbol,
  tokenAddress,
}: {
  fallbackCoinGeckoId?: string;
  hyperliquidCoin: string;
  hyperliquidWhitelistBranch?: ITradingViewNativeHyperliquidWhitelistBranch;
  isNative?: boolean;
  marketDataSource: 'polling' | 'websocket' | undefined;
  networkId: string;
  symbol: string;
  tokenAddress: string;
}): ITradingViewNativeSource {
  const whitelistedSource = hyperliquidWhitelistBranch
    ? getTradingViewNativeWhitelistedHyperliquidSource({
        branch: hyperliquidWhitelistBranch,
        token: { isNative, networkId, tokenAddress },
      })
    : undefined;
  const normalizedHyperliquidCoin = (
    whitelistedSource?.coin ?? hyperliquidCoin
  ).trim();
  if (normalizedHyperliquidCoin) {
    return {
      kind: 'hyperliquid',
      coin: normalizedHyperliquidCoin,
      environment: 'mainnet',
    };
  }

  const marketSource: Extract<ITradingViewNativeSource, { kind: 'market' }> = {
    kind: 'market',
    ...(isNative ? { isNative: true } : {}),
    networkId,
    tokenAddress,
    symbol,
    realtime: marketDataSource === 'websocket' ? 'websocket' : 'disabled',
  };
  const normalizedFallbackCoinGeckoId = fallbackCoinGeckoId?.trim();
  if (normalizedFallbackCoinGeckoId) {
    marketSource.fallbackCoinGeckoId = normalizedFallbackCoinGeckoId;
  }
  return marketSource;
}
