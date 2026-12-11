/*
yarn test packages/shared/src/utils/portfolioPayload.test.ts
*/
import { appLocale } from '../locale/appLocale';

import {
  buildPortfolioPayloadHash,
  buildPortfolioPayload as buildPortfolioPayloadImpl,
} from './portfolioPayload';

import type { IBuildPortfolioPayloadParams } from './portfolioPayload';
import type { ICurrencyItem } from '../../types/currency';
import type { IAccountToken, ITokenFiat } from '../../types/token';

const currencyMap: Record<string, ICurrencyItem> = {
  usd: { id: 'usd', unit: '$', name: 'US Dollar', type: ['fiat'], value: '1' },
  cny: {
    id: 'cny',
    unit: '¥',
    name: 'Chinese Yuan',
    type: ['fiat'],
    value: '7',
  },
};
const defaultLocale = appLocale.intl.locale;
const defaultMessages = appLocale.intl.messages;

describe('Portfolio v2 category amounts', () => {
  const params: IBuildPortfolioPayloadParams = {
    account: { label: '1', addressMasked: '' },
    currencyMap,
    displayCurrency: { id: 'usd', symbol: '$' },
    schemaVersion: 2,
    categoryFiat: { defiFiat: '200', perpsFiat: '300' },
    totalFiat: '1000',
    totalFiatCurrency: 'usd',
    totalTokenCount: 4,
    timestamp: 1_789_380_000_000,
    tokenMap: { eth: buildFiat({ fiatValue: '800' }) },
    tokens: [buildToken({ $key: 'eth', networkId: 'evm--1' })],
  };

  test('adds category net worth without changing token allocations', () => {
    const payload = buildPortfolioPayload(params);
    expect(Object.keys(payload)).toHaveLength(10);
    expect(payload).toMatchObject({
      v: 2,
      tokensFiat: '$1.00K',
      defiFiat: '$200.00',
      perpsFiat: '$300.00',
      totalFiat: '$1,500.00',
      tokenCount: 1,
      tokens: [{ portfolioPercentage: 80 }],
      otherTokens: { count: 3, fiat: '$200.00', portfolioPercentage: 20 },
    });
  });

  test('uses the displayed Home total when no category snapshot is supplied', () => {
    expect(
      buildPortfolioPayload({ ...params, categoryFiat: undefined }),
    ).toMatchObject({
      v: 2,
      tokensFiat: '$1.00K',
      defiFiat: '—',
      perpsFiat: '—',
      totalFiat: '$1,000.00',
    });
  });

  test('uses the rendered Home total while preserving its known categories', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        homeTotalFiatUsd: '600',
        categoryFiat: { defiFiat: '200', perpsFiat: '300' },
      }),
    ).toMatchObject({
      v: 2,
      tokensFiat: '$1.00K',
      defiFiat: '$200.00',
      perpsFiat: '$300.00',
      totalFiat: '$600.00',
      tokens: [{ portfolioPercentage: 80 }],
      otherTokens: { fiat: '$200.00', portfolioPercentage: 20 },
    });
  });

  test('keeps the rendered Home total when a category is unavailable', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        homeTotalFiatUsd: '600',
        categoryFiat: { perpsFiat: '300' },
      }),
    ).toMatchObject({
      defiFiat: '—',
      perpsFiat: '$300.00',
      totalFiat: '$600.00',
    });
  });

  test('converts all categories into the same display currency', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        displayCurrency: { id: 'cny', symbol: '¥' },
      }),
    ).toMatchObject({
      tokensFiat: '¥7.00K',
      defiFiat: '¥1.40K',
      perpsFiat: '¥2.10K',
      totalFiat: '¥10,500.00',
    });
  });

  test.each([undefined, '', 'NaN', 'Infinity'])(
    'keeps unavailable DeFi (%s) and the total unknown',
    (defiFiat) => {
      expect(
        buildPortfolioPayload({
          ...params,
          categoryFiat: { defiFiat, perpsFiat: '300' },
        }),
      ).toMatchObject({
        tokensFiat: '$1.00K',
        defiFiat: '—',
        perpsFiat: '$300.00',
        totalFiat: '—',
      });
    },
  );

  test('does not turn missing conversion rates into a zero net worth', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        currencyMap: {},
        displayCurrency: { id: 'cny', symbol: '¥' },
        totalFiatCurrency: 'cny',
        tokenMap: { eth: buildFiat({ fiatValue: '800', currency: 'cny' }) },
      }),
    ).toMatchObject({
      tokensFiat: '¥1.00K',
      defiFiat: '—',
      perpsFiat: '—',
      totalFiat: '—',
    });
  });

  test('distinguishes synchronized zero assets from unavailable amounts', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        totalFiat: '0',
        totalTokenCount: 0,
        tokens: [],
        tokenMap: {},
        categoryFiat: { defiFiat: '0', perpsFiat: '0' },
      }),
    ).toMatchObject({
      v: 2,
      tokensFiat: '$0.00',
      defiFiat: '$0.00',
      perpsFiat: '$0.00',
      totalFiat: '$0.00',
      tokenCount: 0,
      tokens: [],
      otherTokens: { count: 0, fiat: '$0.00', portfolioPercentage: 0 },
    });
  });

  test('matches the app formatting rules for DeFi and Perps net worth', () => {
    expect(
      buildPortfolioPayload({
        ...params,
        categoryFiat: { defiFiat: '-1200', perpsFiat: '100' },
      }),
    ).toMatchObject({
      defiFiat: '-$1.20K',
      perpsFiat: '$100.00',
      totalFiat: '-$100.00',
    });
    expect(
      buildPortfolioPayload({
        ...params,
        categoryFiat: { defiFiat: '-0.001', perpsFiat: '0' },
      }),
    ).toMatchObject({ defiFiat: '-$0.00', perpsFiat: '$0.00' });
    expect(
      buildPortfolioPayload({
        ...params,
        categoryFiat: { defiFiat: '0.004', perpsFiat: '0.004' },
      }),
    ).toMatchObject({ defiFiat: '$0.00', perpsFiat: '< $0.01' });
    expect(
      buildPortfolioPayload({
        ...params,
        categoryFiat: { defiFiat: '0.005', perpsFiat: '-0.004' },
      }),
    ).toMatchObject({ defiFiat: '$0.01', perpsFiat: '> -$0.01' });
  });

  test('keeps the seven-field v1 shape and token-only total', () => {
    const payload = buildPortfolioPayload({ ...params, schemaVersion: 1 });
    expect(Object.keys(payload)).toHaveLength(7);
    expect(payload).toMatchObject({ v: 1, totalFiat: '$1,000.00' });
    expect(payload).not.toHaveProperty('tokensFiat');
    expect(payload).not.toHaveProperty('defiFiat');
    expect(payload).not.toHaveProperty('perpsFiat');
  });

  test('deduplicates category changes independently of timestamps', () => {
    const payload = buildPortfolioPayload(params);
    expect(buildPortfolioPayloadHash(payload)).toBe(
      buildPortfolioPayloadHash(
        buildPortfolioPayload({
          ...params,
          timestamp: params.timestamp + 1000,
        }),
      ),
    );
    expect(buildPortfolioPayloadHash(payload)).not.toBe(
      buildPortfolioPayloadHash(
        buildPortfolioPayload({
          ...params,
          categoryFiat: { defiFiat: '201', perpsFiat: '300' },
        }),
      ),
    );
  });
});

function buildToken(params: Partial<IAccountToken>): IAccountToken {
  return {
    $key: params.$key ?? 'eth',
    address: params.address ?? '0xeeee',
    decimals: params.decimals ?? 18,
    isNative: params.isNative ?? true,
    name: params.name ?? 'Ethereum',
    symbol: params.symbol ?? 'ETH',
    ...params,
  };
}

function buildFiat(params: Partial<ITokenFiat>): ITokenFiat {
  return {
    balance: params.balance ?? '1',
    balanceParsed: params.balanceParsed ?? '1',
    fiatValue: params.fiatValue ?? '100',
    price: params.price ?? 100,
    currency: params.currency ?? 'usd',
    ...params,
  };
}

function buildPortfolioPayload(
  params: Omit<IBuildPortfolioPayloadParams, 'totalFiatCurrency'> & {
    totalFiatCurrency?: string;
  },
) {
  return buildPortfolioPayloadImpl({
    ...params,
    totalFiatCurrency: params.totalFiatCurrency ?? params.displayCurrency.id,
  });
}

describe('buildPortfolioPayload', () => {
  afterEach(() => {
    appLocale.setLocale(defaultLocale, defaultMessages);
  });

  describe.each([1, 2] as const)('v%s account label', (schemaVersion) => {
    test.each([
      ['', ''],
      ['1', '1'],
      ['Account #1', 'Account #1'],
      ['A'.repeat(47), 'A'.repeat(47)],
      ['A'.repeat(48), `${'A'.repeat(44)}...`],
      [`${'账'.repeat(15)}AB`, `${'账'.repeat(15)}AB`],
      ['账'.repeat(16), `${'账'.repeat(14)}...`],
      [`${'😀'.repeat(11)}ABC`, `${'😀'.repeat(11)}ABC`],
      ['😀'.repeat(12), `${'😀'.repeat(11)}...`],
    ])(
      'bounds %s to 47 UTF-8 bytes without changing the source',
      (label, expected) => {
        const account = Object.freeze({ label, addressMasked: '0x12...ab' });
        const payload = buildPortfolioPayload({
          account,
          currencyMap,
          displayCurrency: { id: 'usd', symbol: '$' },
          schemaVersion,
          totalFiat: '0',
          totalTokenCount: 0,
          timestamp: 1_780_900_000,
          tokenMap: {},
          tokens: [],
        });

        expect(payload.account).toEqual({
          label: expected,
          addressMasked: account.addressMasked,
        });
        expect(
          Buffer.byteLength(payload.account.label, 'utf8'),
        ).toBeLessThanOrEqual(47);
        expect(account.label).toBe(label);
      },
    );
  });

  test.each([
    ['Short name', 'Short name'],
    ['A'.repeat(47), 'A'.repeat(47)],
    ['A'.repeat(48), `${'A'.repeat(44)}...`],
    [
      'Taiwan Semiconductor Manufacturing (Ondo Tokenized)',
      'Taiwan Semiconductor Manufacturing (Ondo Tok...',
    ],
    ['Bitcoin (BTC)', 'Bitcoin (BTC)'],
  ])('bounds token name %s to the firmware 47-byte limit', (name, expected) => {
    const token = buildToken({ $key: 'token', name, symbol: 'TSMon' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '1',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        token: buildFiat({ fiatValue: '1' }),
      },
      tokens: [token],
    });

    expect(payload.tokens[0].name).toBe(expected);
    expect(
      Buffer.byteLength(payload.tokens[0].name, 'utf8'),
    ).toBeLessThanOrEqual(47);
    expect(token.name).toBe(name);
  });

  test.each([
    ['币'.repeat(15)],
    ['币'.repeat(16)],
    [`${'A'.repeat(43)}币`],
    ['😀'.repeat(11)],
    ['Token 😀'],
    ['Ｅｔｈｅｒ (full-width)'],
    [''],
    ['   '],
    [null as unknown as string],
    [undefined as unknown as string],
  ])(
    'sends unknown for token name %s outside the wallet-label character set',
    (name) => {
      const token = buildToken({ $key: 'token', name, symbol: 'TSMon' });
      const payload = buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id: 'usd', symbol: '$' },
        totalFiat: '1',
        totalTokenCount: 1,
        timestamp: 1_780_900_000,
        tokenMap: {
          token: buildFiat({ fiatValue: '1' }),
        },
        tokens: [token],
      });

      expect(payload.tokens[0].name).toBe('unknown');
      expect(token.name).toBe(name);
    },
  );

  test.each([
    ['123456789012345', '123456789012345'],
    ['1234567890123456', '123456789012345'],
    ['USD₮0', 'USD₮0'],
    ['Café', 'Café'],
    [`${'A'.repeat(14)}é`, 'A'.repeat(14)],
    ['USD₮0USD₮0₮', 'USD₮0USD₮0'],
    ['USD₮0USD₮0USD₮0', 'USD₮0USD₮0U'],
  ])(
    'preserves firmware-renderable token symbol %s within the 15-byte limit',
    (symbol, expected) => {
      const token = buildToken({ $key: 'token', symbol });
      const payload = buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id: 'usd', symbol: '$' },
        totalFiat: '1',
        totalTokenCount: 1,
        timestamp: 1_780_900_000,
        tokenMap: {
          token: buildFiat({ fiatValue: '1' }),
        },
        tokens: [token],
      });

      expect(payload.tokens[0].symbol).toBe(expected);
      expect(
        Buffer.byteLength(payload.tokens[0].symbol, 'utf8'),
      ).toBeLessThanOrEqual(15);
      expect(token.symbol).toBe(symbol);
    },
  );

  test.each([
    ['CJK', '币安人生'],
    ['mixed CJK', '币币币币A币'],
    ['mixed emoji', 'ABC😀DEF😀GHI'],
    ['trailing emoji', 'Token😀'],
    ['full-width', 'ＢＴＣ'],
    ['control character', '\u0007BTC'],
    ['zero-width space', '\u200B'],
    ['zero-width characters', '\u200B\u200C\u200D'],
    ['bidi override', '\u202EBTC'],
    ['soft hyphen', '\u00ADBTC'],
    ['word joiner', '\u2060BTC'],
    ['unassigned general punctuation', '\u2065BTC'],
    ['missing Roobert hyphen glyph', 'USD\u2010T'],
    ['missing Roobert Latin Extended-B glyph', 'ƵBTC'],
    ['missing Roobert Latin Extended Additional glyph', 'ḀBC'],
    ['missing Roobert punctuation glyph', 'TOKEN‼'],
  ])(
    'sends unknown for %s token symbol outside the firmware font set',
    (_label, symbol) => {
      const token = buildToken({ $key: 'token', symbol });
      const payload = buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id: 'usd', symbol: '$' },
        totalFiat: '1',
        totalTokenCount: 1,
        timestamp: 1_780_900_000,
        tokenMap: {
          token: buildFiat({ fiatValue: '1' }),
        },
        tokens: [token],
      });

      expect(payload.tokens[0].symbol).toBe('unknown');
      expect(token.symbol).toBe(symbol);
    },
  );

  test('sends unknown when aggregate token commonSymbol is outside the firmware font set', () => {
    const token = buildToken({
      $key: 'agg-token',
      commonSymbol: '币安人生',
      isAggregateToken: true,
      name: '币安人生',
      symbol: 'CNTOKEN',
    });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {
        'agg-token': buildFiat({ fiatValue: '1' }),
      },
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '1',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [token],
    });

    expect(payload.tokens[0].symbol).toBe('unknown');
    expect(payload.tokens[0].name).toBe('unknown');
    expect(token.commonSymbol).toBe('币安人生');
  });

  test('preserves firmware-renderable non-ASCII aggregate token commonSymbol', () => {
    const token = buildToken({
      $key: 'agg-usdt0',
      commonSymbol: 'USD₮0',
      isAggregateToken: true,
      name: 'USDt0',
      symbol: 'USD₮0',
    });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {
        'agg-usdt0': buildFiat({ fiatValue: '1' }),
      },
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '1',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [token],
    });

    expect(payload.tokens[0].symbol).toBe('USD₮0');
    expect(payload.tokens[0].name).toBe('USDt0');
  });

  test('excludes advertising and zero-fiat tokens before selecting the hardware top five', () => {
    const advertising = buildToken({
      $key: 'advertising',
      name: 'Telegram @TronVanity88_bot',
      symbol: 'Telegram @TronVanity88_bot',
    });
    const zeroFiat = buildToken({
      $key: 'zero-fiat',
      name: 'Binance USD',
      symbol: 'BUSD.e',
    });
    const valid = buildToken({
      $key: 'valid',
      name: 'Solana',
      symbol: 'SOL',
    });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '150',
      totalTokenCount: 3,
      timestamp: 1_780_900_000,
      tokenMap: {
        advertising: buildFiat({ fiatValue: '100' }),
        'zero-fiat': buildFiat({ fiatValue: '0' }),
        valid: buildFiat({ fiatValue: '50' }),
      },
      tokens: [advertising, zeroFiat, valid],
    });

    expect(payload.tokens.map((token) => token.symbol)).toEqual(['SOL']);
    expect(payload.otherTokens).toEqual({
      count: 1,
      fiat: '$100.00',
      portfolioPercentage: 66.67,
    });
  });

  test.each([
    ['0', '0'],
    ['0.123456', '0.1235'],
    ['0.0123456', '0.01235'],
    ['0.00123456', '0.001235'],
    ['0.000123456', '0.0001235'],
    ['0.00099999', '0.001'],
    ['0.000099999', '0.0001'],
    ['0.0000099999', '0.0₄1'],
    ['0.00007276', '0.0₄7276'],
    ['0.0000041', '0.0₅41'],
    ['1.23456', '1.235'],
    ['12.3456', '12.35'],
    ['123.456', '123.5'],
    ['999.94', '999.9'],
    ['999.99', '1K'],
    ['1234.5678', '1.235K'],
    ['12345.678', '12.35K'],
    ['123456.789', '123.5K'],
    ['999950', '1M'],
    ['999999.9', '1M'],
    ['123456789', '123.5M'],
    ['1234567890', '1.235B'],
    ['1234567890123', '1.235T'],
    ['1234567890123456', '1.235Q'],
    ['999940000000000000', '999.9Q'],
    ['999950000000000000', '>999.9Q'],
  ])('formats Pro 2 token balance %s as %s', (balanceParsed, expected) => {
    const token = buildToken({ $key: 'token', symbol: 'TOKEN' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '1',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        token: buildFiat({ balanceParsed, fiatValue: '1' }),
      },
      tokens: [token],
    });

    expect(payload.tokens[0].balance).toBe(expected);
  });

  test.each([
    ['0', '$0.00'],
    ['0.009', '< $0.01'],
    ['75.247', '$75.25'],
    ['123456789012.34', '$123,456,789,012.34'],
    ['122222222222222222222222222222222', '$1.222e+32'],
    ['123456789012345678901234567890.12', '$1.235e+29'],
  ])('formats Pro 2 total fiat %s as %s', (totalFiat, expected) => {
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat,
      totalTokenCount: 0,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [],
    });

    expect(payload.totalFiat).toBe(expected);
  });

  test('uses the App locale separators and preserves an ISO currency unit space', () => {
    appLocale.setLocale('de', {} as typeof defaultMessages);
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'khr', symbol: 'KHR' },
      totalFiat: '123456789012.34',
      totalTokenCount: 0,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [],
    });

    expect(payload.totalFiat).toBe('KHR 123.456.789.012,34');
  });

  test.each([
    ['gtq', 'Q'],
    ['zmw', 'ZK'],
  ])(
    'separates alphabetic %s currency symbol %s from the amount',
    (id, symbol) => {
      const payload = buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id, symbol },
        totalFiat: '0.04',
        totalTokenCount: 0,
        timestamp: 1_780_900_000,
        tokenMap: {},
        tokens: [],
      });

      expect(payload.totalFiat).toBe(`${symbol} 0.04`);
    },
  );

  test.each([
    ['eur', '€'],
    ['krw', '₩'],
    ['inr', '₹'],
    ['rub', '₽'],
    ['try', '₺'],
    ['vnd', '₫'],
    ['thb', '฿'],
    ['php', '₱'],
    ['ngn', '₦'],
    ['uah', '₴'],
    ['ils', '₪'],
    ['btc', '₿'],
    ['kzt', '₸'],
    ['crc', '₡'],
    ['pyg', '₲'],
    ['ghs', '₵'],
    ['lak', '₭'],
    ['mnt', '₮'],
    ['azn', '₼'],
    ['gel', '₾'],
    ['pkr', '₨'],
    ['bdt', '৳'],
    ['khr', '៛'],
    ['afn', '؋'],
  ])('keeps firmware-supported %s currency glyph %s', (id, symbol) => {
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id, symbol },
      totalFiat: '0',
      totalTokenCount: 0,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [],
    });

    expect(payload.totalFiat).toBe(`${symbol}0.00`);
  });

  test.each([
    ['unsupported emoji glyph', 'xyz', '🪙', 'XYZ 0.00'],
    ['zero-width space', 'usd', '\u200B$', 'USD 0.00'],
    ['line separator', 'usd', 'A\u2028B', 'USD 0.00'],
    ['thin space missing from Roobert font', 'usd', 'US\u2009$', 'USD 0.00'],
  ])(
    'falls back to the ISO code for %s unavailable in the firmware fonts',
    (_label, id, symbol, expected) => {
      const payload = buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id, symbol },
        totalFiat: '0',
        totalTokenCount: 0,
        timestamp: 1_780_900_000,
        tokenMap: {},
        tokens: [],
      });

      expect(payload.totalFiat).toBe(expected);
    },
  );

  test('keeps every hardware amount within seven significant digits', () => {
    const token = buildToken({ $key: 'token', symbol: 'TOKEN' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '12345678.9012345',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        token: buildFiat({
          balanceParsed: '12345678.9012345',
          fiatValue: '12345678.9012345',
        }),
      },
      tokens: [token],
    });
    const amounts = [
      payload.tokens[0].balance,
      payload.tokens[0].fiatValue,
      payload.otherTokens.fiat,
    ];

    for (const amount of amounts) {
      const significantDigits = amount
        .replace(/[^0-9]/gu, '')
        .replace(/^0+/u, '').length;
      expect(significantDigits).toBeLessThanOrEqual(7);
    }
  });

  test('uses the UI token order and converts all fiat values to the display currency', () => {
    const lowValueFirst = buildToken({
      $key: 'low',
      symbol: 'LOW',
      name: 'Low Value',
      coingeckoId: 'low-value',
    });
    const highValueSecond = buildToken({
      $key: 'high',
      symbol: 'HIGH',
      name: 'High Value',
      coingeckoId: 'high-value',
    });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'cny', symbol: '¥' },
      totalFiat: '101',
      totalFiatCurrency: 'usd',
      totalTokenCount: 2,
      timestamp: 1_780_900_000,
      tokenMap: {
        low: buildFiat({ fiatValue: '1', price: 1 }),
        high: buildFiat({ fiatValue: '100', price: 100 }),
      },
      tokens: [lowValueFirst, highValueSecond],
    });

    expect(payload.tokens.map((token) => token.symbol)).toEqual([
      'LOW',
      'HIGH',
    ]);
    expect(payload.tokens[0]).toMatchObject({
      contractAddress: '',
      fiatValue: '¥7.00',
      iconName: null,
      isAllNetworks: false,
      isNative: true,
      portfolioPercentage: 0.99,
    });
    expect(payload.tokens[1]).toMatchObject({
      contractAddress: '',
      fiatValue: '¥700.00',
      iconName: null,
      isAllNetworks: false,
      isNative: true,
      portfolioPercentage: 99.01,
    });
    expect(Object.keys(payload).toSorted()).toEqual(
      [
        'account',
        'otherTokens',
        'tokenCount',
        'tokens',
        'totalFiat',
        'ts',
        'v',
      ].toSorted(),
    );
    expect(Object.keys(payload.tokens[0]).toSorted()).toEqual(
      [
        'balance',
        'contractAddress',
        'fiatValue',
        'iconName',
        'isAllNetworks',
        'isNative',
        'name',
        'networkId',
        'portfolioPercentage',
        'symbol',
      ].toSorted(),
    );
    expect(payload.totalFiat).toBe('¥707.00');
    expect(payload.otherTokens).toEqual({
      count: 0,
      fiat: '¥0.00',
      portfolioPercentage: 0,
    });
  });

  test('rejects a total whose source currency cannot be converted', () => {
    expect(() =>
      buildPortfolioPayload({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id: 'eur', symbol: '€' },
        totalFiat: '100',
        totalFiatCurrency: 'usd',
        totalTokenCount: 0,
        timestamp: 1_780_900_000,
        tokenMap: {},
        tokens: [],
      }),
    ).toThrow(
      /Unable to convert Portfolio total from usd to eur: missing-rate/u,
    );
  });

  test('requires the total source currency at the payload boundary', () => {
    expect(() =>
      buildPortfolioPayloadImpl({
        account: { label: 'Account #1', addressMasked: '0x12...ab' },
        aggregateTokenMap: {},
        currencyMap,
        displayCurrency: { id: 'usd', symbol: '$' },
        totalFiat: '100',
        totalFiatCurrency: '',
        totalTokenCount: 0,
        timestamp: 1_780_900_000,
        tokenMap: {},
        tokens: [],
      }),
    ).toThrow('Portfolio total source currency is required');
  });

  test('only marks iconName for allowlisted native and contract tokens', () => {
    const ethNative = buildToken({
      $key: 'eth',
      address: '0xeeee',
      isNative: true,
      name: 'Ethereum',
      networkId: 'evm--1',
      symbol: 'ETH',
    });
    const fakeUsdt = buildToken({
      $key: 'fake-usdt',
      address: '0x0000000000000000000000000000000000000001',
      isNative: false,
      name: 'Tether USD',
      networkId: 'evm--1',
      symbol: 'USDT',
    });
    const realUsdt = buildToken({
      $key: 'real-usdt',
      address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      isNative: false,
      name: 'Tether USD',
      networkId: 'evm--1',
      symbol: 'USDT',
    });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '297',
      totalTokenCount: 3,
      timestamp: 1_780_900_000,
      tokenMap: {
        eth: buildFiat({ fiatValue: '100', price: 100 }),
        'fake-usdt': buildFiat({ fiatValue: '99', price: 1 }),
        'real-usdt': buildFiat({ fiatValue: '98', price: 1 }),
      },
      tokens: [ethNative, fakeUsdt, realUsdt],
    });

    expect(payload.tokens.map((token) => token.iconName)).toEqual([
      'ETH',
      null,
      'USDT',
    ]);
    expect(payload.tokens[0]).toMatchObject({
      contractAddress: '',
      isNative: true,
    });
    expect(payload.tokens[1]).toMatchObject({
      contractAddress: '0x0000000000000000000000000000000000000001',
      isNative: false,
    });
    expect(payload.tokens[2]).toMatchObject({
      contractAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      isNative: false,
    });
  });

  test('normalizes names only for allowlisted portfolio tokens', () => {
    const ethNative = buildToken({
      $key: 'eth',
      isNative: true,
      name: 'Ether',
      networkId: 'evm--1',
      symbol: 'ETH',
    });
    const ethUsdt = buildToken({
      $key: 'eth-usdt',
      address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
      isNative: false,
      name: 'Tether',
      networkId: 'evm--1',
      symbol: 'USDT',
    });
    const aggregateUsdc = buildToken({
      $key: 'aggregate_USDC_',
      commonSymbol: 'USDC',
      isAggregateToken: true,
      name: 'USDC',
      networkId: 'aggregate',
      symbol: 'USDC',
    });
    const unknownUsdt = buildToken({
      $key: 'unknown-usdt',
      address: '0x0000000000000000000000000000000000000001',
      isNative: false,
      name: 'Unknown Tether',
      networkId: 'evm--1',
      symbol: 'USDT',
    });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {
        aggregate_USDC_: buildFiat({ fiatValue: '100', price: 1 }),
      },
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '400',
      totalTokenCount: 4,
      timestamp: 1_780_900_000,
      tokenMap: {
        eth: buildFiat({ fiatValue: '100', price: 100 }),
        'eth-usdt': buildFiat({ fiatValue: '100', price: 1 }),
        'unknown-usdt': buildFiat({ fiatValue: '100', price: 1 }),
      },
      tokens: [ethNative, ethUsdt, aggregateUsdc, unknownUsdt],
    });

    expect(payload.tokens.map((token) => token.name)).toEqual([
      'Ethereum',
      'Tether USD',
      'USD Coin',
      'Unknown Tether',
    ]);
  });

  test('keeps chain-native contract addresses when the native coin has one', () => {
    const suiNative = buildToken({
      $key: 'sui',
      address: '0x2::sui::SUI',
      isNative: true,
      name: 'Sui',
      networkId: 'sui--mainnet',
      symbol: 'SUI',
    });
    const aptNative = buildToken({
      $key: 'apt',
      address: '0x1::aptos_coin::AptosCoin',
      isNative: true,
      name: 'Aptos',
      networkId: 'aptos--1',
      symbol: 'APT',
    });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '199',
      totalTokenCount: 2,
      timestamp: 1_780_900_000,
      tokenMap: {
        apt: buildFiat({ fiatValue: '100', price: 100 }),
        sui: buildFiat({ fiatValue: '99', price: 1 }),
      },
      tokens: [suiNative, aptNative],
    });

    expect(payload.tokens[0]).toMatchObject({
      contractAddress: '0x2::sui::SUI',
      isNative: true,
      networkId: 'sui--mainnet',
    });
    expect(payload.tokens[1]).toMatchObject({
      contractAddress: '0x1::aptos_coin::AptosCoin',
      isNative: true,
      networkId: 'aptos--1',
    });
  });

  test('keeps an aggregate token grouped and reads fiat basis from aggregateTokenMap', () => {
    const aggregate = buildToken({
      $key: 'aggregate_ETH_',
      address: 'aggregate_ETH_',
      commonSymbol: 'ETH',
      isAggregateToken: true,
      name: 'Ethereum',
      networkId: 'aggregate',
      symbol: 'ETH',
    });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {
        aggregate_ETH_: buildFiat({
          balanceParsed: '2',
          fiatValue: '200',
          price: 100,
        }),
      },
      currencyMap,
      displayCurrency: { id: 'cny', symbol: '¥' },
      totalFiat: '1400',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [aggregate],
    });

    expect(payload.tokens).toHaveLength(1);
    expect(payload.tokens[0]).toMatchObject({
      balance: '2',
      contractAddress: '',
      fiatValue: '¥1.40K',
      iconName: 'ETH',
      isAllNetworks: true,
      isNative: false,
      networkId: '',
      portfolioPercentage: 100,
    });
  });

  test('excludes a token when its fiat value cannot be converted', () => {
    const first = buildToken({ $key: 'first', symbol: 'FIRST' });
    const missingRate = buildToken({ $key: 'missing', symbol: 'MISS' });

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'eur', symbol: '€' },
      totalFiat: '101',
      totalTokenCount: 2,
      timestamp: 1_780_900_000,
      tokenMap: {
        first: buildFiat({ fiatValue: '1', price: 1, currency: undefined }),
        missing: buildFiat({ fiatValue: '100', price: 100, currency: 'usd' }),
      },
      tokens: [first, missingRate],
    });

    expect(payload.tokens.map((token) => token.symbol)).toEqual(['FIRST']);
    expect(payload.tokens[0].fiatValue).toBe('€1.00');
    expect(payload.totalFiat).toBe('€101.00');
    expect(payload.otherTokens).toEqual({
      count: 1,
      fiat: '€100.00',
      portfolioPercentage: 99.01,
    });
  });

  test('limits the payload to five tokens and summarizes the remainder', () => {
    const tokens = Array.from({ length: 12 }, (_, index) =>
      buildToken({
        $key: `token-${index}`,
        name: `Token ${index}`,
        symbol: `T${index}`,
      }),
    );
    const tokenMap = Object.fromEntries(
      tokens.map((token, index) => [
        token.$key,
        buildFiat({ fiatValue: String(100 - index), price: 1 }),
      ]),
    );

    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '1134',
      totalTokenCount: 12,
      timestamp: 1_780_900_000,
      tokenMap,
      tokens,
    });

    expect(payload.tokens).toHaveLength(5);
    expect(payload.tokenCount).toBe(5);
    expect(payload.tokens.map((token) => token.symbol)).toEqual(
      tokens.slice(0, 5).map((token) => token.symbol),
    );
    expect(payload.otherTokens).toEqual({
      count: 7,
      fiat: '$644.00',
      portfolioPercentage: 56.79,
    });
    expect(
      payload.tokens.reduce(
        (total, token) => total + token.portfolioPercentage,
        payload.otherTokens.portfolioPercentage,
      ),
    ).toBe(100);
  });

  test('uses the dedicated Pro 2 precision for fiat and balances', () => {
    const token = buildToken({ $key: 'btc', symbol: 'BTC' });
    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '27112.105',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        btc: buildFiat({
          balanceParsed: '0.41308123',
          fiatValue: '27112.105',
          price: 65_631.11,
        }),
      },
      tokens: [token],
    });

    expect(payload.totalFiat).toBe('$27,112.11');
    expect(payload.tokens[0]).toMatchObject({
      balance: '0.4131',
      fiatValue: '$27.11K',
      portfolioPercentage: 100,
    });
    expect(payload.otherTokens).toEqual({
      count: 0,
      fiat: '$0.00',
      portfolioPercentage: 0,
    });
  });

  test('uses two decimals for large fiat units and caps values beyond Q', () => {
    const billionToken = buildToken({ $key: 'billion', symbol: 'BILLION' });
    const trillionToken = buildToken({
      $key: 'trillion',
      symbol: 'TRILLION',
    });
    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '39477128561230002184512.1242',
      totalTokenCount: 2,
      timestamp: 1_780_900_000,
      tokenMap: {
        billion: buildFiat({
          fiatValue: '235382184512.1242',
          price: 1,
        }),
        trillion: buildFiat({
          fiatValue: '564230002184512.1242',
          price: 1,
        }),
      },
      tokens: [billionToken, trillionToken],
    });

    expect(payload.totalFiat).toBe('$39,477,128,561,230,002,184,512.12');
    expect(payload.tokens.map((token) => token.fiatValue)).toEqual([
      '$235.38B',
      '$564.23T',
    ]);
  });

  test('keeps four meaningful balance decimals after leading zeros', () => {
    const token = buildToken({ $key: 'small', symbol: 'SMALL' });
    const payload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0.01',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        small: buildFiat({
          balanceParsed: '0.00001234567',
          fiatValue: '0.01',
          price: 1,
        }),
      },
      tokens: [token],
    });

    expect(payload.tokens[0].balance).toBe('0.0₄1235');
  });

  test('uses a Unicode subscript starting at four leading zeros', () => {
    const token = buildToken({ $key: 'small', symbol: 'SMALL' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0.1',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        small: buildFiat({
          balanceParsed: '0.00007276',
          fiatValue: '0.1',
          price: 1,
        }),
      },
      tokens: [token],
    });

    expect(payload.tokens[0].balance).toBe('0.0₄7276');
    expect(payload.tokens[0].balance).not.toMatch(/[eE]/);
  });

  test('uses App display formatting for sub-cent fiat values', () => {
    const token = buildToken({ $key: 'dust', symbol: 'DUST' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0.009',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        dust: buildFiat({ balanceParsed: '0.0000041', fiatValue: '0.009' }),
      },
      tokens: [token],
    });

    expect(payload.totalFiat).toBe('< $0.01');
    expect(payload.totalFiat).not.toContain('＜');
    expect(payload.tokens[0]).toMatchObject({
      balance: '0.0₅41',
      fiatValue: '< $0.01',
      portfolioPercentage: 100,
    });
  });

  test('serializes multi-digit leading-zero counts as Unicode subscripts', () => {
    const token = buildToken({ $key: 'dust', symbol: 'DUST' });
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0.01',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        dust: buildFiat({
          balanceParsed: `0.${'0'.repeat(12)}41`,
          fiatValue: '0.01',
        }),
      },
      tokens: [token],
    });

    expect(payload.tokens[0].balance).toBe('0.0₁₂41');
  });

  test('validates the final display amount against the 47-byte limit', () => {
    const baseParams = {
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      totalFiat: '0',
      totalTokenCount: 0,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [],
    };

    expect(
      buildPortfolioPayload({
        ...baseParams,
        displayCurrency: { id: 'usd', symbol: 'A'.repeat(43) },
      }).totalFiat,
    ).toHaveLength(47);
    expect(() =>
      buildPortfolioPayload({
        ...baseParams,
        displayCurrency: { id: 'usd', symbol: '₅'.repeat(15) },
      }),
    ).toThrow(/1-47 UTF-8 bytes/u);
  });

  test('does not transmit zero-price tokens or count them as other assets', () => {
    const tokens = Array.from({ length: 3 }, (_, index) =>
      buildToken({ $key: `zero-${index}`, symbol: `ZERO${index}` }),
    );
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0',
      totalTokenCount: 3,
      timestamp: 1_780_900_000,
      tokenMap: Object.fromEntries(
        tokens.map((token, index) => [
          token.$key,
          buildFiat({
            fiatValue: index === 2 ? '100' : '0',
            price: 0,
          }),
        ]),
      ),
      tokens,
    });

    expect(payload.tokenCount).toBe(0);
    expect(payload.tokens).toEqual([]);
    expect(payload.otherTokens).toEqual({
      count: 0,
      fiat: '$0.00',
      portfolioPercentage: 0,
    });
  });

  test('builds an empty portfolio without NaN display values', () => {
    const payload = buildPortfolioPayload({
      account: { label: 'Account #1', addressMasked: '0x12...ab' },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'usd', symbol: '$' },
      totalFiat: '0',
      totalTokenCount: 0,
      timestamp: 1_780_900_000,
      tokenMap: {},
      tokens: [],
    });

    expect(payload).toMatchObject({
      tokenCount: 0,
      tokens: [],
      totalFiat: '$0.00',
      otherTokens: {
        count: 0,
        fiat: '$0.00',
        portfolioPercentage: 0,
      },
    });
  });

  test('content hash excludes ts but includes portfolio content', () => {
    const token = buildToken({ $key: 'eth', symbol: 'ETH' });
    const basePayload = buildPortfolioPayload({
      account: {
        label: 'Account #1',
        addressMasked: '0x12...ab',
      },
      aggregateTokenMap: {},
      currencyMap,
      displayCurrency: { id: 'cny', symbol: '¥' },
      totalFiat: '700',
      totalTokenCount: 1,
      timestamp: 1_780_900_000,
      tokenMap: {
        eth: buildFiat({ fiatValue: '100', price: 100 }),
      },
      tokens: [token],
    });

    expect(
      buildPortfolioPayloadHash({
        ...basePayload,
        ts: 1_780_909_999,
      }),
    ).toBe(buildPortfolioPayloadHash(basePayload));
    expect(
      buildPortfolioPayloadHash({
        ...basePayload,
        totalFiat: '¥701.00',
      }),
    ).not.toBe(buildPortfolioPayloadHash(basePayload));
  });
});
