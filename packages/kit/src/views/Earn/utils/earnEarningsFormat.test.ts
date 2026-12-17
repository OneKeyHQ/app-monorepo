import BigNumber from 'bignumber.js';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import {
  formatEarnEarnings,
  formatEarnEarningsZero,
  formatEarnLiveEarnings,
  formatEarnSyncingEarnings,
  getEarnEarningsColor,
  isEarnEarningsTicking,
} from './earnEarningsFormat';

const usd = { currency: '$' };
const defaultLocale = appLocale.intl.locale;
const defaultMessages = appLocale.intl.messages;

describe('formatEarnEarnings', () => {
  afterEach(() => {
    appLocale.setLocale(defaultLocale, defaultMessages);
  });

  it.each([
    ['0', '+$0.00', '$text'],
    ['-0', '+$0.00', '$text'],
    ['0.0053', '+$0.0053', '$textSuccess'],
    ['-0.0053', '-$0.0053', '$text'],
    ['0.005309469', '+$0.0053', '$textSuccess'],
    ['0.0099', '+$0.0099', '$textSuccess'],
    // The second significant digit is written when it is a zero too
    ['0.00499', '+$0.0050', '$textSuccess'],
    ['0.005', '+$0.0050', '$textSuccess'],
    ['-0.005', '-$0.0050', '$text'],
    ['0.0001', '+$0.00010', '$textSuccess'],
    ['0.000995', '+$0.0010', '$textSuccess'],
    ['0.009999', '+$0.01', '$textSuccess'],
    ['-0.009999', '-$0.01', '$text'],
    ['0.01', '+$0.01', '$textSuccess'],
    ['1.553', '+$1.55', '$textSuccess'],
    ['1.555', '+$1.56', '$textSuccess'],
    ['-0.0187', '-$0.02', '$text'],
    ['-0.42', '-$0.42', '$text'],
    ['1234567.891', '+$1,234,567.89', '$textSuccess'],
    ['0.000000123', '+$0.00000012', '$textSuccess'],
    ['1e-7', '+$0.00000010', '$textSuccess'],
  ])('writes %s in fiat as %s', (value, text, color) => {
    expect(formatEarnEarnings(value, usd)).toEqual({ text, color });
  });

  it('never writes the value formatter\'s "< 0.01"', () => {
    for (const value of ['0.0001', '-0.0001', '0.004', '-0.004']) {
      expect(formatEarnEarnings(value, usd)?.text).not.toContain('<');
    }
  });

  it('accepts numbers and BigNumbers', () => {
    expect(formatEarnEarnings(1.5, usd)?.text).toBe('+$1.50');
    expect(formatEarnEarnings(new BigNumber('-2'), usd)?.text).toBe('-$2.00');
  });

  it('uses the given currency sign', () => {
    expect(formatEarnEarnings('12.3', { currency: '€' })?.text).toBe('+€12.30');
  });

  it.each([
    ['0', 'SOL', '+0 SOL', '$text'],
    ['0.1862', 'USDC', '+0.1862 USDC', '$textSuccess'],
    ['0.040550118302', 'U', '+0.04055 U', '$textSuccess'],
    ['0.00343021311', 'U', '+0.00343 U', '$textSuccess'],
    ['0.0000012', 'ETH', '+0.0000012 ETH', '$textSuccess'],
    ['-0.01869', 'USDC', '-0.01869 USDC', '$text'],
    ['1234.56789', 'USDC', '+1,234.5679 USDC', '$textSuccess'],
    ['1500000000', 'USDC', '+1.5B USDC', '$textSuccess'],
  ])('writes %s %s as %s', (value, tokenSymbol, text, color) => {
    expect(formatEarnEarnings(value, { tokenSymbol })).toEqual({ text, color });
  });

  it.each([undefined, null, '', 'abc', 'NaN', 'Infinity', Number.NaN])(
    'gives nothing for %p',
    (value) => {
      expect(formatEarnEarnings(value, usd)).toBeUndefined();
      expect(
        formatEarnEarnings(value, { tokenSymbol: 'USDC' }),
      ).toBeUndefined();
    },
  );

  it('writes the locale separators', () => {
    appLocale.setLocale('de', {} as typeof defaultMessages);
    expect(formatEarnEarnings('0.0053', usd)?.text).toBe('+$0,0053');
    expect(formatEarnEarnings('0.005', usd)?.text).toBe('+$0,0050');
    expect(formatEarnEarnings('1234.5', usd)?.text).toBe('+$1.234,50');
    expect(formatEarnEarnings('0.04562', { tokenSymbol: 'USDe' })?.text).toBe(
      '+0,04562 USDe',
    );
  });
});

describe('formatEarnEarningsZero', () => {
  afterEach(() => {
    appLocale.setLocale(defaultLocale, defaultMessages);
  });

  it('writes an unsigned zero in the currency or the token', () => {
    expect(formatEarnEarningsZero(usd)).toBe('$0.00');
    expect(formatEarnEarningsZero({ currency: '€' })).toBe('€0.00');
    expect(formatEarnEarningsZero({ tokenSymbol: 'USDC' })).toBe('0.00 USDC');
  });

  it('writes the locale separator', () => {
    appLocale.setLocale('de', {} as typeof defaultMessages);
    expect(formatEarnEarningsZero({ tokenSymbol: 'USDC' })).toBe('0,00 USDC');
  });
});

describe('formatEarnSyncingEarnings', () => {
  it.each([
    ['0', { tokenSymbol: 'USDC' }, '0.00 USDC'],
    ['-0', { tokenSymbol: 'USDC' }, '0.00 USDC'],
    ['0', usd, '$0.00'],
  ])(
    'writes %s not counted yet as an unsigned, subdued zero',
    (value, unit, text) => {
      expect(formatEarnSyncingEarnings(value, unit)).toEqual({
        text,
        color: '$textSubdued',
      });
    },
  );

  it.each([
    ['58.9', { tokenSymbol: 'USDC' }],
    ['0.0053', usd],
    ['-0.42', usd],
  ])('keeps a last figure %s as it is written', (value, unit) => {
    expect(formatEarnSyncingEarnings(value, unit)).toEqual(
      formatEarnEarnings(value, unit),
    );
  });

  it.each([undefined, null, '', 'abc'])('gives nothing for %p', (value) => {
    expect(
      formatEarnSyncingEarnings(value, { tokenSymbol: 'USDC' }),
    ).toBeUndefined();
  });
});

describe('getEarnEarningsColor', () => {
  it.each([
    ['0.0001', '$textSuccess'],
    ['12', '$textSuccess'],
    ['0', '$text'],
    ['-0', '$text'],
    ['-0.5', '$text'],
    ['abc', '$text'],
    [undefined, '$text'],
  ])('colors %p as %s', (value, color) => {
    expect(getEarnEarningsColor(value)).toBe(color);
  });
});

// The account in BACKEND-REQUIREMENTS §3.3: 1.1 cents a day, so the 7th
// decimal changes about once a second
const RATE = '0.011063920135';
const DAY_MS = 86_400_000;

describe('formatEarnLiveEarnings', () => {
  afterEach(() => {
    appLocale.setLocale(defaultLocale, defaultMessages);
  });

  const live = (
    value: string,
    elapsedMs: number,
    ratePerDay: string | undefined,
  ) => formatEarnLiveEarnings({ value, currency: '$', ratePerDay, elapsedMs });

  it.each([
    ['1.553180214377', 0, '+$1.55', '31802', '$textSuccess'],
    ['1.553180214377', DAY_MS, '+$1.56', '42441', '$textSuccess'],
    ['1.5599999', 0, '+$1.55', '99999', '$textSuccess'],
    ['0.005309469', 0, '+$0.0053', '094', '$textSuccess'],
    ['0.005', 0, '+$0.0050', '000', '$textSuccess'],
    ['0', 0, '+$0.00', '00000', '$text'],
    ['0', 1000, '+$0.00', '00001', '$textSuccess'],
    ['1234.5', 0, '+$1,234.50', '00000', '$textSuccess'],
  ])(
    'writes %s after %d ms as %s with %s dimmed',
    (value, elapsedMs, text, tail, color) => {
      expect(live(value, elapsedMs, RATE)).toEqual({ text, tail, color });
    },
  );

  it('counts from asOf, not before it', () => {
    expect(live('1.553180214377', -60_000, RATE)).toEqual(
      live('1.553180214377', 0, RATE),
    );
  });

  it('adds nothing for a clock that reads no time', () => {
    expect(live('1.553180214377', Number.NaN, RATE)).toEqual(
      live('1.553180214377', 0, RATE),
    );
  });

  it('runs the tail to the decimal that changes about once a second', () => {
    // $50 a day is 0.00058 a second: three places
    expect(live('1.553180214377', 0, '50')?.tail).toBe('3');
    // Over a dollar a second the cents themselves count
    expect(live('1.553180214377', 1000, '100000')).toEqual({
      text: '+$2.71',
      tail: '',
      color: '$textSuccess',
    });
  });

  it.each([
    ['1.553180214377', '0', '+$1.55', '$textSuccess'],
    ['1.553180214377', '-0.002', '+$1.55', '$textSuccess'],
    ['1.553180214377', '1e-12', '+$1.55', '$textSuccess'],
    ['1.553180214377', 'abc', '+$1.55', '$textSuccess'],
    ['1.553180214377', undefined, '+$1.55', '$textSuccess'],
    ['-0.42', RATE, '-$0.42', '$text'],
    ['0.0053', '0', '+$0.0053', '$textSuccess'],
  ])(
    'writes %s at a rate of %s as the figure that stands still',
    (value, ratePerDay, text, color) => {
      expect(live(value, DAY_MS, ratePerDay)).toEqual({
        text,
        tail: '',
        color,
      });
    },
  );

  it('gives nothing for a value that is not a number', () => {
    expect(live('', 0, RATE)).toBeUndefined();
    expect(live('n/a', 0, RATE)).toBeUndefined();
  });

  it('writes the locale separators', () => {
    appLocale.setLocale('de', {} as typeof defaultMessages);
    expect(live('1.553180214377', 0, RATE)).toMatchObject({
      text: '+$1,55',
      tail: '31802',
    });
    expect(live('0.005309469', 0, RATE)).toMatchObject({
      text: '+$0,0053',
      tail: '094',
    });
  });
});

describe('isEarnEarningsTicking', () => {
  it.each([
    ['1.55', RATE, true],
    ['0', RATE, true],
    ['-0.42', RATE, false],
    ['1.55', '0', false],
    ['1.55', '-0.01', false],
    ['1.55', '1e-12', false],
    ['1.55', undefined, false],
    [undefined, RATE, false],
  ])('%p at %p: %p', (value, ratePerDay, ticking) => {
    expect(isEarnEarningsTicking(value, ratePerDay)).toBe(ticking);
  });
});
