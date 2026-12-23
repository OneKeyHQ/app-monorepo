import BigNumber from 'bignumber.js';

import { calcSwapProSliderAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapProAmountSliderUtils';

import {
  calculateMarketTokenLivePriceChange,
  getMarketToken24hQuote,
  getNativeTokenInfo,
  getStockMarketCapValue,
  getStockPeRatioValue,
  getStockVolume24hValue,
  normalizeStockMetadataValue,
  shouldShowStockSubtitleForTokens,
  shouldUseStockMetadataColumnsForTokens,
  sortMarketTokenListData,
  toMarketRowKey,
  transformApiItemToToken,
} from './tokenListHelpers';

function buildSortableToken(id: string, price: number) {
  return { id, price };
}

describe('market token decimals', () => {
  test.each([
    [18, 18],
    ['18', 18],
    [0, 0],
    ['0', 0],
    ['', undefined],
    ['  ', undefined],
    [null, undefined],
    [undefined, undefined],
    [-1, undefined],
    ['18.5', undefined],
    ['invalid', undefined],
    [Infinity, undefined],
    [true, undefined],
    [false, undefined],
  ])('normalizes API decimals %p for detail previews', (decimals, expected) => {
    const token = transformApiItemToToken(
      {
        address: '0x4a220e6096b25eadb88358cb44068a3248254675',
        name: 'Quant',
        symbol: 'QNT',
        // The API can return numeric strings despite declaring a number.
        decimals: decimals as number,
      },
      { chainId: 'evm--1', networkLogoUri: '' },
    );

    expect(token.decimals).toBe(expected);
  });

  test.each([
    [50, '6.1728'],
    [100, '12.345678'],
  ])(
    'supports a %p%% Swap Pro slider selection with missing precision',
    (percent, expected) => {
      const token = transformApiItemToToken(
        {
          address: '0xtoken',
          name: 'Token',
          symbol: 'TOKEN',
          decimals: null as unknown as number,
        },
        { chainId: 'evm--1', networkLogoUri: '' },
      );
      expect(
        calcSwapProSliderAmount({
          percent,
          availableBalance: new BigNumber('12.3456789'),
          decimals: token.decimals,
        }),
      ).toBe(expected);
    },
  );
});

describe('market token list sorting', () => {
  test('sorts the latest token values without mutating the source list', () => {
    const source = [
      buildSortableToken('first', 10),
      buildSortableToken('second', 20),
    ];
    const latest = source.map((token) =>
      token.id === 'first' ? { ...token, price: 30 } : token,
    );

    const sorted = sortMarketTokenListData({
      data: latest,
      field: 'price',
      order: 'desc',
    });

    expect(sorted.map((token) => token.id)).toEqual(['first', 'second']);
    expect(latest.map((token) => token.id)).toEqual(['first', 'second']);
  });

  test('keeps the original list when sorting is inactive', () => {
    const source = [buildSortableToken('first', 10)];

    expect(sortMarketTokenListData({ data: source })).toBe(source);
  });

  test.each(['asc', 'desc'] as const)(
    'keeps missing and invalid metrics last when sorting %s',
    (order) => {
      const source = [
        { id: 'missing', price: undefined },
        { id: 'high', price: 20 },
        { id: 'invalid', price: Number.NaN },
        { id: 'zero', price: 0 },
        { id: 'low', price: 10 },
      ];

      const sorted = sortMarketTokenListData({
        data: source,
        field: 'price',
        order,
      });

      expect(sorted.map((token) => token.id)).toEqual(
        order === 'asc'
          ? ['zero', 'low', 'high', 'missing', 'invalid']
          : ['high', 'low', 'zero', 'missing', 'invalid'],
      );
    },
  );
});

describe('stock metadata values', () => {
  test('preserves the stock ID from token list responses', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'NVIDIA Tokenized Stock',
        symbol: 'NVDAon',
        decimals: 18,
        stockId: 'NVDA',
        stock: {
          subtitle: 'NVIDIA Corporation',
          sourceLogoUri: '',
        },
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
      },
    );

    expect(token.stockId).toBe('NVDA');
  });

  test('normalizes numeric metadata values', () => {
    expect(normalizeStockMetadataValue(' 123.45 ')).toBe('123.45');
    expect(normalizeStockMetadataValue(0)).toBe('0');
  });

  test('returns undefined for missing or invalid metadata values', () => {
    expect(normalizeStockMetadataValue(undefined)).toBeUndefined();
    expect(normalizeStockMetadataValue(null)).toBeUndefined();
    expect(normalizeStockMetadataValue('')).toBeUndefined();
    expect(normalizeStockMetadataValue(' - ')).toBeUndefined();
  });

  test('reads display metrics only from stock metadata', () => {
    const record = {
      stock: {
        subtitle: 'Apple',
        sourceLogoUri: '',
        marketCap: '3100000000000',
        assetAnalysis: {
          volume24h: '150000000',
        },
        tradingActivity: {
          peRatio: '28.4',
        },
      },
    };

    expect(getStockMarketCapValue(record)).toBe('3100000000000');
    expect(getStockVolume24hValue(record)).toBe('150000000');
    expect(getStockPeRatioValue(record)).toBe('28.4');
  });

  test('does not provide fallback values when stock metadata is missing', () => {
    const record = {
      stock: {
        subtitle: 'Apple',
        sourceLogoUri: '',
      },
    };

    expect(getStockMarketCapValue(record)).toBeUndefined();
    expect(getStockVolume24hValue(record)).toBeUndefined();
    expect(getStockPeRatioValue(record)).toBeUndefined();
  });

  test('uses stock display metrics before token list metrics', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Stock Token',
        symbol: 'STOCK',
        decimals: 18,
        marketCap: '1000',
        volume24h: '2000',
        stock: {
          subtitle: 'Stock Token Inc.',
          sourceLogoUri: '',
          marketCap: '3000',
          assetAnalysis: {
            volume24h: '4000',
          },
        },
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
      },
    );

    expect(token.marketCap).toBe(3000);
    expect(token.turnover).toBe(4000);
  });

  test('uses 24h price change for stock rows regardless of selected time range', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Stock Token',
        symbol: 'STOCK',
        decimals: 18,
        priceChange1hPercent: '12.34',
        priceChange24hPercent: '-0.62',
        price1hAgo: '88',
        price24hAgo: '100',
        stock: {
          subtitle: 'Stock Token Inc.',
          sourceLogoUri: '',
        },
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '1h',
      },
    );

    expect(token.change24h).toBe(-0.62);
    expect(token.priceChangeBasePrice).toBe(100);
    expect(token.priceChangeRaw).toBe('-0.62');
  });

  test('keeps raw dash price change without treating zero as missing', () => {
    const baseToken = {
      address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
      name: 'Token',
      symbol: 'TOKEN',
      decimals: 18,
    };

    const missingChangeToken = transformApiItemToToken(
      {
        ...baseToken,
        priceChange24hPercent: '-',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
      },
    );
    const zeroChangeToken = transformApiItemToToken(
      {
        ...baseToken,
        priceChange24hPercent: '0',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
      },
    );

    expect(missingChangeToken.change24h).toBe(0);
    expect(missingChangeToken.priceChangeRaw).toBe('-');
    expect(zeroChangeToken.change24h).toBe(0);
    expect(zeroChangeToken.priceChangeRaw).toBe('0');
  });

  test('keeps raw dash price change in selected time range', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange1hPercent: '-',
        priceChange24hPercent: '1',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '1h',
      },
    );

    expect(token.change24h).toBe(0);
    expect(token.priceChangeRaw).toBe('-');
  });
});

describe('market home live price change', () => {
  test('stores the selected time range base price for websocket recalculation', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange1hPercent: '20',
        priceChange24hPercent: '50',
        price1hAgo: '10',
        price24hAgo: '8',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '1h',
      },
    );

    expect(token.change24h).toBe(20);
    expect(token.priceChangeBasePrice).toBe(10);
  });

  test('uses the 24h base price for the 24h time range', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange24hPercent: '50',
        price24hAgo: '8',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '24h',
      },
    );

    expect(token.priceChangeBasePrice).toBe(8);
  });

  test('does not fall back to 24h base price when the selected time range base is missing', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange1hPercent: '20',
        priceChange24hPercent: '50',
        price24hAgo: '8',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '1h',
      },
    );

    expect(token.priceChangeBasePrice).toBeUndefined();
  });

  test('does not fall back to 24h base price when the selected time range base is a placeholder', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange1hPercent: '20',
        priceChange24hPercent: '50',
        price1hAgo: '-',
        price24hAgo: '8',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '1h',
      },
    );

    expect(token.priceChangeBasePrice).toBeUndefined();
  });

  test('ignores backend placeholder base prices', () => {
    const token = transformApiItemToToken(
      {
        address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        priceChange24hPercent: '50',
        price24hAgo: '-',
      },
      {
        chainId: 'evm--1',
        networkLogoUri: '',
        timeRange: '24h',
      },
    );

    expect(token.priceChangeBasePrice).toBeUndefined();
  });

  test('calculates live price change from websocket price and base price', () => {
    expect(
      calculateMarketTokenLivePriceChange({
        price: 12,
        priceChangeBasePrice: 10,
      }),
    ).toBe(20);

    expect(
      calculateMarketTokenLivePriceChange({
        price: 8,
        priceChangeBasePrice: 10,
      }),
    ).toBe(-20);
  });

  test('skips live price change when price or base price is invalid', () => {
    expect(
      calculateMarketTokenLivePriceChange({
        price: 12,
        priceChangeBasePrice: undefined,
      }),
    ).toBeUndefined();
    expect(
      calculateMarketTokenLivePriceChange({
        price: 0,
        priceChangeBasePrice: 10,
      }),
    ).toBeUndefined();
    expect(
      calculateMarketTokenLivePriceChange({
        price: 12,
        priceChangeBasePrice: 0,
      }),
    ).toBeUndefined();
  });
});

describe('market home 24h quote for the detail preview', () => {
  const apiItem = {
    address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
    name: 'Token',
    symbol: 'TOKEN',
    decimals: 18,
    price: '12',
    priceChange1hPercent: '-4',
    priceChange24hPercent: '50',
    price1hAgo: '12.5',
    price24hAgo: '8',
    volume1h: '100',
    volume24h: '9000',
  };
  const options = {
    chainId: 'evm--1',
    networkLogoUri: '',
    timeRange: '1h' as const,
  };

  test('keeps the 24h quote beside the selected time range metrics', () => {
    const token = transformApiItemToToken(apiItem, options);

    expect(token.change24h).toBe(-4);
    expect(token.turnover).toBe(100);
    expect(token).toMatchObject({
      metricsTimeRange: '1h',
      priceChange24hPercent: 50,
      price24hAgo: 8,
      volume24h: 9000,
    });
  });

  test('reads the 24h figures of a row listed under a shorter time range', () => {
    const token = transformApiItemToToken(apiItem, options);

    expect(getMarketToken24hQuote(token)).toEqual({
      change24h: 50,
      turnover: 9000,
    });
  });

  test('measures the live price against the 24h base price', () => {
    const token = transformApiItemToToken(apiItem, options);

    expect(getMarketToken24hQuote({ ...token, price: 10 })).toEqual({
      change24h: 25,
      turnover: 9000,
    });
  });

  test('uses the list percentage when the 24h base price is missing', () => {
    const token = transformApiItemToToken(
      { ...apiItem, price24hAgo: undefined },
      options,
    );

    expect(getMarketToken24hQuote(token).change24h).toBe(50);
  });

  test('gives no 24h figure when the list has none, not the range metric', () => {
    const token = transformApiItemToToken(
      {
        ...apiItem,
        priceChange24hPercent: '-',
        price24hAgo: undefined,
        volume24h: undefined,
      },
      options,
    );

    expect(token.change24h).toBe(-4);
    expect(token.turnover).toBe(100);
    expect(getMarketToken24hQuote(token)).toEqual({
      change24h: undefined,
      turnover: undefined,
    });
  });

  test('treats a row without a time range as the 24h range', () => {
    const token = transformApiItemToToken(apiItem, {
      chainId: 'evm--1',
      networkLogoUri: '',
    });

    expect(token.metricsTimeRange).toBe('24h');
    expect(getMarketToken24hQuote(token)).toEqual({
      change24h: 50,
      turnover: 9000,
    });
  });

  test('passes through rows built outside the token list transform', () => {
    expect(
      getMarketToken24hQuote({ price: 1, change24h: 3, turnover: 7 }),
    ).toEqual({ change24h: 3, turnover: 7 });
  });
});

describe('market token network logos', () => {
  const tokenItem = {
    address: '0x390a684ef9cade28a7ad0dfa61ab1eb3842618c4',
    name: 'Token',
    symbol: 'TOKEN',
    decimals: 18,
  };

  test('uses the selected dynamic Market network logo', () => {
    const token = transformApiItemToToken(
      {
        ...tokenItem,
        networkId: 'evm--143',
      },
      {
        chainId: 'evm--143',
        networkLogoUri: 'https://example.com/monad.png',
      },
    );

    expect(token.networkLogoUri).toBe('https://example.com/monad.png');
  });

  test('resolves each dynamic network logo from Market config', () => {
    const networkLogoUriMap = new Map([
      ['evm--143', 'https://example.com/monad.png'],
      ['evm--4663', 'https://example.com/network-4663.png'],
    ]);

    const monadToken = transformApiItemToToken(
      {
        ...tokenItem,
        networkId: 'evm--143',
      },
      {
        chainId: 'onekeyall--0',
        networkLogoUri: '',
        networkLogoUriMap,
      },
    );
    const network4663Token = transformApiItemToToken(
      {
        ...tokenItem,
        networkId: 'evm--4663',
      },
      {
        chainId: 'onekeyall--0',
        networkLogoUri: '',
        networkLogoUriMap,
      },
    );

    expect(monadToken.networkLogoUri).toBe('https://example.com/monad.png');
    expect(network4663Token.networkLogoUri).toBe(
      'https://example.com/network-4663.png',
    );
  });

  test('does not reuse the selected network logo for another network', () => {
    const token = transformApiItemToToken(
      {
        ...tokenItem,
        networkId: 'evm--4663',
      },
      {
        chainId: 'evm--143',
        networkLogoUri: 'https://example.com/monad.png',
      },
    );

    expect(token.networkLogoUri).toBe('');
  });
});

describe('shouldShowStockSubtitleForTokens', () => {
  test('returns false for empty data', () => {
    expect(shouldShowStockSubtitleForTokens([])).toBe(false);
  });

  test('returns true when at least half of rows are stocks', () => {
    expect(
      shouldShowStockSubtitleForTokens([
        { stock: { subtitle: 'Apple', sourceLogoUri: '' } },
        { stock: { subtitle: 'Tesla', sourceLogoUri: '' } },
        { stock: { subtitle: 'NVIDIA', sourceLogoUri: '' } },
        { stock: { subtitle: 'Microsoft', sourceLogoUri: '' } },
        { stock: { subtitle: 'Amazon', sourceLogoUri: '' } },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
      ]),
    ).toBe(true);
  });

  test('returns false when stock rows are less than half', () => {
    expect(
      shouldShowStockSubtitleForTokens([
        { stock: { subtitle: 'Apple', sourceLogoUri: '' } },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
        { stock: undefined },
      ]),
    ).toBe(false);
  });
});

describe('shouldUseStockMetadataColumnsForTokens', () => {
  test('returns true only when all rows are stocks', () => {
    expect(
      shouldUseStockMetadataColumnsForTokens([
        { stock: { subtitle: 'Apple', sourceLogoUri: '' } },
        { stock: { subtitle: 'Tesla', sourceLogoUri: '' } },
      ]),
    ).toBe(true);
  });

  test('returns false for empty or mixed data', () => {
    expect(shouldUseStockMetadataColumnsForTokens([])).toBe(false);
    expect(
      shouldUseStockMetadataColumnsForTokens([
        { stock: { subtitle: 'Apple', sourceLogoUri: '' } },
        { stock: undefined },
      ]),
    ).toBe(false);
  });

  test('returns true for mixed data when stock columns are forced', () => {
    expect(
      shouldUseStockMetadataColumnsForTokens(
        [
          { stock: { subtitle: 'Apple', sourceLogoUri: '' } },
          { stock: undefined },
        ],
        { forceStockMetadataColumns: true },
      ),
    ).toBe(true);
  });

  test('returns false when automatic detection is disabled', () => {
    expect(
      shouldUseStockMetadataColumnsForTokens(
        [{ stock: { subtitle: 'Apple', sourceLogoUri: '' } }],
        { enableAutoDetection: false },
      ),
    ).toBe(false);
  });
});

test('preserves one stock identity across chain variants', () => {
  const tokens = ['evm--1', 'evm--42161'].map((chainId) =>
    transformApiItemToToken(
      {
        address: `0x${chainId}`,
        name: 'Apple',
        symbol: 'AAPLon',
        decimals: 18,
        stock: {
          subtitle: 'Apple',
          sourceLogoUri: '',
          stockId: ' aapl ',
          underlyingAssetTicker: 'OTHER',
        },
      },
      { chainId, networkLogoUri: '' },
    ),
  );
  expect(tokens.map((token) => token.stockId)).toEqual(['AAPL', 'AAPL']);
});

test('does not treat an underlying ticker as a stock id', () => {
  const token = transformApiItemToToken(
    {
      address: '0xaapl',
      name: 'Apple',
      symbol: 'AAPLon',
      decimals: 18,
      stock: {
        subtitle: 'Apple',
        sourceLogoUri: '',
        underlyingAssetTicker: 'aapl',
      },
    },
    { chainId: 'evm--1', networkLogoUri: '' },
  );
  expect(token.stockId).toBeUndefined();
});

describe('toMarketRowKey', () => {
  test('distinguishes different identities even beyond the maximum key length', () => {
    const prefix = 'a'.repeat(300);
    expect(toMarketRowKey(`${prefix}A`)).not.toBe(toMarketRowKey(`${prefix}B`));
  });

  test('distinguishes native tokens by network and keeps the ID stable when the logo changes', () => {
    const token = {
      address: '',
      name: 'ETH',
      symbol: 'ETH',
      isNative: true,
      decimals: 18,
    };
    const first = transformApiItemToToken(token, {
      chainId: 'evm--1',
      networkLogoUri: `${'x'.repeat(300)}a`,
    });
    const second = transformApiItemToToken(token, {
      chainId: 'evm--42161',
      networkLogoUri: `${'x'.repeat(300)}b`,
    });
    const updatedLogo = transformApiItemToToken(token, {
      chainId: 'evm--1',
      networkLogoUri: 'new-logo',
    });
    expect(first.id).not.toBe(second.id);
    expect(first.id).toBe(updatedLogo.id);
  });
  test('keeps padded identities valid and distinct from their trimmed form', () => {
    expect(toMarketRowKey(' TOKEN')).not.toBe(toMarketRowKey('TOKEN'));
    expect(toMarketRowKey('TOKEN ')).toMatch(/^h:[a-f0-9]{64}$/);
  });

  test('normalizes addresses according to their network', () => {
    const address = 'aBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890';
    expect(
      getNativeTokenInfo(false, address, 'sol--101').normalizedAddress,
    ).toBe(address);
    expect(getNativeTokenInfo(false, address, 'evm--1').normalizedAddress).toBe(
      address.toLowerCase(),
    );
    expect(getNativeTokenInfo(true, address, 'evm--1').normalizedAddress).toBe(
      '',
    );
    expect(getNativeTokenInfo(false, address).normalizedAddress).toBe(
      address.toLowerCase(),
    );
  });

  test('keeps short and hashed identities in separate namespaces', () => {
    const longKey = toMarketRowKey('x'.repeat(300));
    expect(toMarketRowKey(longKey)).not.toBe(longKey);
    expect(toMarketRowKey('clean-id')).toBe('s:clean-id');
    expect(longKey.length).toBeLessThanOrEqual(256);
  });
});
