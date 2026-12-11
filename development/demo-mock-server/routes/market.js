function ok(data) {
  return {
    code: 0,
    message: 'ok',
    data,
  };
}

const MARKET_ASSETS = [
  {
    assetId: 'btc',
    coingeckoId: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    logoUrl:
      'https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png?1696501400',
    price: 82_500,
    priceChange1h: 0.45,
    priceChange24h: 1.85,
    priceChange7d: 4.12,
    marketCap: 1_630_000_000_000,
    volume24h: 28_500_000_000,
    rank: 1,
    networkId: 'btc--0',
    tokenAddress: '',
    networkName: 'Bitcoin',
    networkSymbol: 'BTC',
  },
  {
    assetId: 'eth',
    coingeckoId: 'ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    logoUrl:
      'https://coin-images.coingecko.com/coins/images/279/large/ethereum.png?1696501628',
    price: 2500,
    priceChange1h: 0.72,
    priceChange24h: 2.35,
    priceChange7d: 5.4,
    marketCap: 301_000_000_000,
    volume24h: 14_200_000_000,
    rank: 2,
    networkId: 'evm--1',
    tokenAddress: '',
    networkName: 'Ethereum',
    networkSymbol: 'ETH',
  },
  {
    assetId: 'sol',
    coingeckoId: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    logoUrl:
      'https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1696504756',
    price: 145,
    priceChange1h: 1.15,
    priceChange24h: 3.12,
    priceChange7d: 8.6,
    marketCap: 69_000_000_000,
    volume24h: 3_400_000_000,
    rank: 5,
    networkId: 'sol--101',
    tokenAddress: '',
    networkName: 'Solana',
    networkSymbol: 'SOL',
  },
  {
    assetId: 'bnb',
    coingeckoId: 'binancecoin',
    symbol: 'BNB',
    name: 'BNB',
    logoUrl: 'https://uni.onekey-asset.com/static/chain/bsc.png',
    price: 610,
    priceChange1h: 0.2,
    priceChange24h: 1.45,
    priceChange7d: 2.8,
    marketCap: 88_000_000_000,
    volume24h: 1_500_000_000,
    rank: 4,
    networkId: 'evm--56',
    tokenAddress: '',
    networkName: 'BNB Chain',
    networkSymbol: 'BNB',
  },
  {
    assetId: 'usdc',
    coingeckoId: 'usd-coin',
    symbol: 'USDC',
    name: 'USD Coin',
    logoUrl:
      'https://uni.onekey-asset.com/server-service-indexer/evm--1/tokens/address-0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48-1744000000000.png',
    price: 1.0,
    priceChange1h: 0.0,
    priceChange24h: 0.01,
    priceChange7d: 0.0,
    marketCap: 56_000_000_000,
    volume24h: 6_200_000_000,
    rank: 6,
    networkId: 'evm--1',
    tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    networkName: 'Ethereum',
    networkSymbol: 'ETH',
  },
];

function generateSparkline(basePrice, points = 24) {
  const out = [];
  let p = basePrice * 0.97;
  for (let i = 0; i < points; i += 1) {
    const wave = Math.sin(i * 0.6) * 0.012 + 0.0015;
    p *= 1 + wave;
    out.push(Number(p.toFixed(4)));
  }
  return out;
}

function generateCandles(basePrice, count = 48, stepSec = 3600) {
  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - count * stepSec;
  const candles = [];
  let prevClose = basePrice * 0.94;
  for (let i = 0; i < count; i += 1) {
    const t = startSec + i * stepSec;
    const drift = Math.sin(i * 0.45) * 0.015 + 0.0012;
    const open = prevClose;
    const close = open * (1 + drift);
    const high = Math.max(open, close) * 1.008;
    const low = Math.min(open, close) * 0.992;
    const volume = basePrice * (1200 + (i % 7) * 350);
    candles.push({
      time: t * 1000,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: Number(volume.toFixed(2)),
    });
    prevClose = close;
  }
  return candles;
}

function getMarketTokenDecimals(symbol) {
  if (symbol === 'BTC') return 8;
  if (symbol === 'SOL') return 9;
  return 18;
}

function handleMarketRoute({ method, pathname, query, body, fixtures }) {
  const fullPath = `${pathname}${query.toString() ? `?${query.toString()}` : ''}`;

  // Try exact fixture first for basic-config, banners, exchange rates, etc.
  const exactFixture = fixtures.match(
    method,
    fullPath,
    body ? JSON.stringify(body) : '',
  );
  if (exactFixture) {
    return { status: exactFixture.status, body: exactFixture.json };
  }

  if (pathname === '/utility/v1/link-config') {
    return { status: 200, body: ok({}) };
  }

  if (pathname === '/utility/v1/setting') {
    return { status: 200, body: ok({ value: false }) };
  }

  if (pathname === '/utility/v1/app-update') {
    return { status: 200, body: ok({ isNeedUpdate: false }) };
  }

  if (pathname === '/utility/v1/market/category/list') {
    return {
      status: 200,
      body: ok([
        {
          categoryId: 'all',
          name: 'All',
          type: 'Market',
          enable: true,
          defaultSelected: true,
          sequenceId: 1,
          coingeckoIds: MARKET_ASSETS.map((a) => a.coingeckoId),
          origin: 'mock',
        },
        {
          categoryId: 'layer1',
          name: 'Layer 1',
          type: 'Market',
          enable: true,
          defaultSelected: false,
          sequenceId: 2,
          coingeckoIds: ['bitcoin', 'ethereum', 'solana', 'binancecoin'],
          origin: 'mock',
        },
      ]),
    };
  }

  if (pathname === '/utility/v1/market/asset/list') {
    return {
      status: 200,
      body: ok({
        list: MARKET_ASSETS.map((a) => ({
          assetId: a.assetId,
          symbol: a.symbol,
          name: a.name,
          logoUrl: a.logoUrl,
          price: String(a.price),
          priceChange24hPercent: String(a.priceChange24h),
          priceChange7dPercent: String(a.priceChange7d),
          marketCap: String(a.marketCap),
          volume24h: String(a.volume24h),
          sparkline24h: generateSparkline(a.price),
        })),
        total: MARKET_ASSETS.length,
      }),
    };
  }

  if (pathname === '/utility/v1/market/asset/detail') {
    const assetId = (query.get('assetId') || 'btc').toLowerCase();
    const asset =
      MARKET_ASSETS.find(
        (a) => a.assetId === assetId || a.coingeckoId === assetId,
      ) || MARKET_ASSETS[0];
    const variant = {
      variantId: `${asset.networkId}_native`,
      networkId: asset.networkId,
      tokenAddress: asset.tokenAddress,
      networkName: asset.networkName,
      networkSymbol: asset.networkSymbol,
      networkLogoUrl: asset.logoUrl,
      isNative: !asset.tokenAddress,
      isDefault: true,
    };
    return {
      status: 200,
      body: ok({
        about: `${asset.name} (${asset.symbol}) — OneKey Local Demo Mock Market Data.`,
        asset: {
          assetId: asset.assetId,
          name: asset.name,
          symbol: asset.symbol,
          logoUrl: asset.logoUrl,
        },
        variants: [variant],
        selectedVariant: variant,
        market: {
          price: String(asset.price),
          priceChange24h: String((asset.price * asset.priceChange24h) / 100),
          priceChange24hPercent: String(asset.priceChange24h),
          marketCap: String(asset.marketCap),
          marketCapRank: asset.rank,
          volume24h: String(asset.volume24h),
          circulatingSupply: '19800000',
          fdv: String(asset.marketCap * 1.05),
          totalSupply: '21000000',
          maxSupply: '21000000',
        },
        performance: {
          priceChange7dPercent: String(asset.priceChange7d),
          price7dAgo: String(asset.price * 0.95),
          priceChange30dPercent: '12.4',
          price30dAgo: String(asset.price * 0.89),
          priceChange3mPercent: '22.8',
          price3mAgo: String(asset.price * 0.81),
          priceChange1yPercent: '45.2',
          price1yAgo: String(asset.price * 0.68),
          allTimeHighChangePercent: '-8.4',
          allTimeHighPrice: String(asset.price * 1.09),
        },
      }),
    };
  }

  if (pathname === '/utility/v1/market/asset/kline') {
    const assetId = (query.get('assetId') || 'btc').toLowerCase();
    const asset =
      MARKET_ASSETS.find(
        (a) => a.assetId === assetId || a.coingeckoId === assetId,
      ) || MARKET_ASSETS[0];
    const candles = generateCandles(asset.price);
    return {
      status: 200,
      body: ok({
        list: candles,
        kline: candles.map((c) => [
          c.time,
          c.open,
          c.high,
          c.low,
          c.close,
          c.volume,
        ]),
      }),
    };
  }

  if (pathname === '/utility/v1/market/token/chart') {
    const candles = generateCandles(2500);
    return {
      status: 200,
      body: ok(candles.map((c) => [c.time, c.close])),
    };
  }

  if (
    pathname === '/utility/v2/market/trending' ||
    pathname === '/utility/v2/market/search' ||
    pathname === '/utility/v1/market/search'
  ) {
    const q = (query.get('keyword') || query.get('query') || '').toLowerCase();
    const filtered = q
      ? MARKET_ASSETS.filter(
          (a) =>
            a.symbol.toLowerCase().includes(q) ||
            a.name.toLowerCase().includes(q),
        )
      : MARKET_ASSETS;
    return {
      status: 200,
      body: ok(
        filtered.map((a) => ({
          networkId: a.networkId,
          address: a.tokenAddress,
          symbol: a.symbol,
          name: a.name,
          logoUrl: a.logoUrl,
          decimals: getMarketTokenDecimals(a.symbol),
          isNative: !a.tokenAddress,
          price: String(a.price),
          priceChange24hPercent: String(a.priceChange24h),
          marketCap: String(a.marketCap),
          volume24h: String(a.volume24h),
        })),
      ),
    };
  }

  return null;
}

module.exports = {
  handleMarketRoute,
};
