import {
  getTradingViewNativeMarketTokenKey,
  getTradingViewNativeSource,
  getTradingViewNativeSourceKey,
} from './getTradingViewNativeSource';

describe('TradingViewNative source resolver', () => {
  it('normalizes stock identities independently from token sources', () => {
    expect(
      getTradingViewNativeSourceKey({ kind: 'stock', stockId: ' aapl ' }),
    ).toBe('stock:AAPL');
  });

  it('prefers a normalized Hyperliquid coin', () => {
    expect(
      getTradingViewNativeSource({
        hyperliquidCoin: ' BTC ',
        marketDataSource: 'websocket',
        networkId: 'btc--0',
        symbol: 'BTC',
        tokenAddress: '',
      }),
    ).toEqual({
      kind: 'hyperliquid',
      coin: 'BTC',
      environment: 'mainnet',
    });
  });

  it('applies Hyperliquid mappings only for the requested branch', () => {
    const tokenIdentity = {
      hyperliquidCoin: '',
      isNative: true,
      marketDataSource: undefined,
      networkId: 'evm--999',
      symbol: 'HYPE',
      tokenAddress: '',
    } as const;

    expect(
      getTradingViewNativeSource({
        ...tokenIdentity,
        hyperliquidWhitelistBranch: 'swap',
      }),
    ).toEqual({
      kind: 'hyperliquid',
      coin: '@107',
      environment: 'mainnet',
    });
    expect(
      getTradingViewNativeSource({
        ...tokenIdentity,
        hyperliquidWhitelistBranch: 'market',
      }),
    ).toEqual({
      kind: 'market',
      isNative: true,
      networkId: 'evm--999',
      tokenAddress: '',
      symbol: 'HYPE',
      realtime: 'disabled',
    });
  });

  it('keeps the Market transport in the Market source variant', () => {
    const source = getTradingViewNativeSource({
      hyperliquidCoin: '',
      marketDataSource: 'websocket',
      networkId: 'evm--1',
      symbol: 'TOKEN',
      tokenAddress: '0xAbC',
    });

    expect(source).toEqual({
      kind: 'market',
      networkId: 'evm--1',
      tokenAddress: '0xAbC',
      symbol: 'TOKEN',
      realtime: 'websocket',
    });
    expect(getTradingViewNativeSourceKey(source)).toBe('market:evm--1:0xabc');
  });

  it('keeps the native-token identity for interval persistence', () => {
    const source = getTradingViewNativeSource({
      hyperliquidCoin: '',
      isNative: true,
      marketDataSource: 'polling',
      networkId: 'evm--1',
      symbol: 'ETH',
      tokenAddress: '0xeeee',
    });

    expect(source).toEqual({
      kind: 'market',
      isNative: true,
      networkId: 'evm--1',
      tokenAddress: '0xeeee',
      symbol: 'ETH',
      realtime: 'disabled',
    });
    expect(getTradingViewNativeSourceKey(source)).toBe(
      'market:evm--1:0xeeee:native',
    );
  });

  it('normalizes the Market token identity independently from its symbol', () => {
    expect(
      getTradingViewNativeMarketTokenKey({
        networkId: ' evm--1 ',
        tokenAddress: '0xAbC',
      }),
    ).toBe('market:evm--1:0xabc');

    const source = getTradingViewNativeSource({
      hyperliquidCoin: '',
      marketDataSource: 'polling',
      networkId: 'evm--1',
      symbol: 'eth',
      tokenAddress: '0xAbC',
    });

    expect(getTradingViewNativeSourceKey(source)).toBe('market:evm--1:0xabc');
  });

  it('folds the case of hex addresses but not of Move names', () => {
    const getKey = (tokenAddress: string) =>
      getTradingViewNativeMarketTokenKey({
        networkId: 'sui--mainnet',
        tokenAddress,
      });
    expect(getKey('0xAb::pool::LP<0xCd::usdc::USDC>')).toBe(
      'market:sui--mainnet:0xab::pool::LP<0xcd::usdc::USDC>',
    );
    // Another case of a name is another token.
    expect(getKey('0xab::pool::USD')).not.toBe(getKey('0xab::pool::Usd'));
  });

  it('keeps a CoinGecko fallback hint inside the Market source', () => {
    const source = getTradingViewNativeSource({
      fallbackCoinGeckoId: ' bitcoin ',
      hyperliquidCoin: '',
      marketDataSource: 'polling',
      networkId: 'btc--0',
      symbol: 'BTC',
      tokenAddress: '',
    });

    expect(source).toEqual({
      kind: 'market',
      fallbackCoinGeckoId: 'bitcoin',
      networkId: 'btc--0',
      tokenAddress: '',
      symbol: 'BTC',
      realtime: 'disabled',
    });
    expect(getTradingViewNativeSourceKey(source)).toBe(
      'market:btc--0::BTC:coingecko:bitcoin',
    );
  });
});
