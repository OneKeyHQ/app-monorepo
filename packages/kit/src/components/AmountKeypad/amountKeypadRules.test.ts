import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { getAmountKeypadRowHeight } from './AmountKeypadKey.types';
import {
  applyAmountKey,
  fitAmountKeypadRowHeight,
  isAmountKeypadKey,
  parseAmountText,
  parseKeypadAmount,
} from './amountKeypadRules';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

describe('applyAmountKey', () => {
  it('edits at the native selection in 0.50|29 (OK-69464)', () => {
    const selection = { start: 4, end: 4 };
    expect(applyAmountKey('0.5029', 'backspace', { selection })).toEqual({
      status: 'accepted',
      value: '0.529',
    });
    expect(applyAmountKey('0.5029', '6', { selection })).toEqual({
      status: 'accepted',
      value: '0.50629',
    });
  });

  it('replaces a range and validates the complete result', () => {
    const selection = { start: 2, end: 4 };
    expect(applyAmountKey('12.34', 'backspace', { selection })).toEqual({
      status: 'accepted',
      value: '124',
    });
    expect(applyAmountKey('12.34', '.', { selection })).toEqual({
      status: 'accepted',
      value: '12.4',
    });
    expect(
      applyAmountKey('12.34', '8', { selection: { start: 0, end: 5 } }),
    ).toEqual({
      status: 'accepted',
      value: '8',
    });
    expect(
      applyAmountKey('1.23', '4', {
        selection: { start: 3, end: 3 },
        maxDecimals: 2,
      }),
    ).toEqual({ status: 'rejected' });
    expect(
      applyAmountKey('12', 'backspace', { selection: { start: 0, end: 0 } }),
    ).toEqual({ status: 'unchanged' });
    expect(
      applyAmountKey('0.05', 'backspace', { selection: { start: 2, end: 2 } }),
    ).toEqual({ status: 'accepted', value: '5' });
  });

  it('only moves the caret for a completed same-value replacement', () => {
    const selection = { start: 0, end: 2 };
    expect(applyAmountKey('0.50', '.', { selection })).toEqual({
      status: 'unchanged',
      caret: 2,
    });
    expect(applyAmountKey('12.50', '.', { selection })).toEqual({
      status: 'unchanged',
    });
  });

  it('appends digits and replaces a lone leading zero', () => {
    expect(applyAmountKey('', '5')).toEqual({ status: 'accepted', value: '5' });
    expect(applyAmountKey('12', '3')).toEqual({
      status: 'accepted',
      value: '123',
    });
    expect(applyAmountKey('0', '7')).toEqual({
      status: 'accepted',
      value: '7',
    });
    expect(applyAmountKey('0', '0')).toEqual({ status: 'unchanged' });
  });

  it('seeds 0. for a decimal point on nothing and ignores a second one', () => {
    expect(applyAmountKey('', '.')).toEqual({
      status: 'accepted',
      value: '0.',
    });
    expect(applyAmountKey('1.5', '.')).toEqual({ status: 'unchanged' });
  });

  it('deletes one character, and does nothing on an empty amount', () => {
    expect(applyAmountKey('1.5', 'backspace')).toEqual({
      status: 'accepted',
      value: '1.',
    });
    expect(applyAmountKey('', 'backspace')).toEqual({ status: 'unchanged' });
  });

  it('refuses a decimal past maxDecimals', () => {
    expect(applyAmountKey('1.25', '9', { maxDecimals: 2 })).toEqual({
      status: 'rejected',
    });
    expect(applyAmountKey('1.2', '9', { maxDecimals: 2 })).toEqual({
      status: 'accepted',
      value: '1.29',
    });
    // Whole digits are never limited by maxDecimals
    expect(applyAmountKey('125', '9', { maxDecimals: 0 })).toEqual({
      status: 'accepted',
      value: '1259',
    });
  });

  it('deletes from an amount set longer than maxDecimals, and starts over on any other key', () => {
    // A switch to fiat, or Max in fiat, keeps every digit of the figure
    expect(
      applyAmountKey('12.344443', 'backspace', { maxDecimals: 2 }),
    ).toEqual({ status: 'accepted', value: '12.34444' });
    expect(applyAmountKey('0.975', '5', { maxDecimals: 2 })).toEqual({
      status: 'accepted',
      value: '5',
    });
    expect(applyAmountKey('0.975', '0', { maxDecimals: 2 })).toEqual({
      status: 'accepted',
      value: '0',
    });
    expect(applyAmountKey('0.975', '.', { maxDecimals: 2 })).toEqual({
      status: 'accepted',
      value: '0.',
    });
    // At the limit a further decimal is still refused
    expect(applyAmountKey('0.97', '5', { maxDecimals: 2 })).toEqual({
      status: 'rejected',
    });
  });

  it('refuses a decimal point when only whole numbers are allowed', () => {
    expect(applyAmountKey('12', '.', { maxDecimals: 0 })).toEqual({
      status: 'rejected',
    });
  });
});

describe('isAmountKeypadKey', () => {
  it('accepts the keypad keys only', () => {
    expect(isAmountKeypadKey('0')).toBe(true);
    expect(isAmountKeypadKey('.')).toBe(true);
    expect(isAmountKeypadKey('backspace')).toBe(true);
    expect(isAmountKeypadKey('a')).toBe(false);
    expect(isAmountKeypadKey(',')).toBe(false);
  });
});

describe('parseAmountText', () => {
  it('reads one number in the app format', () => {
    expect(parseAmountText('0.01', { decimalSeparator: '.' })).toBe('0.01');
    expect(parseAmountText(' 1,234.5 ', { decimalSeparator: '.' })).toBe(
      '1234.5',
    );
    expect(parseAmountText('1.234,5', { decimalSeparator: ',' })).toBe(
      '1234.5',
    );
    expect(parseAmountText('.5', { decimalSeparator: '.' })).toBe('0.5');
  });

  it('refuses text that does not read as exactly one number', () => {
    // A comma that is not a group of three is not a decimal point in English
    expect(parseAmountText('1,5', { decimalSeparator: '.' })).toBeUndefined();
    expect(
      parseAmountText('0.5 SOL (≈ $33)', { decimalSeparator: '.' }),
    ).toBeUndefined();
    expect(parseAmountText('-3', { decimalSeparator: '.' })).toBeUndefined();
    expect(parseAmountText('abc', { decimalSeparator: '.' })).toBeUndefined();
    expect(parseAmountText('.', { decimalSeparator: '.' })).toBeUndefined();
  });

  it('refuses a negative in any form', () => {
    // Hyphen-minus, minus sign, en dash, full-width and small hyphen-minus
    for (const sign of ['-', '\u2212', '\u2013', '\uFF0D', '\uFE63']) {
      expect(
        parseAmountText(`${sign}5`, { decimalSeparator: '.' }),
      ).toBeUndefined();
    }
    // The sign set apart from the number or after it, or the number in
    // parentheses as accounting writes a negative
    for (const text of ['- 5', '-$1,234.5', '$-5', '5-', '(5)', '($5.00)']) {
      expect(parseAmountText(text, { decimalSeparator: '.' })).toBeUndefined();
    }
    // Parentheses without the number leave it positive
    expect(
      parseAmountText('5 USDC (Ethereum)', { decimalSeparator: '.' }),
    ).toBe('5');
  });

  it('reads the app language groups: spaces and Indian grouping', () => {
    const { locale } = appLocale.intl;
    try {
      appLocale.intl.locale = 'fr-FR';
      expect(parseAmountText('1 234,50')).toBe('1234.5');
      expect(parseKeypadAmount('Env. 5.125 USDC')).toBe('5.125');
      expect(parseKeypadAmount('Env. ，5 USDC。')).toBe('.5');
      expect(parseKeypadAmount('Env. 1\u202F234,50 USDC')).toBe('1234.50');
      expect(parseKeypadAmount('Env. 1 23 USDC')).toBeUndefined();
      expect(parseKeypadAmount('5 USD et 125 USD')).toBeUndefined();
      expect(parseAmountText('1\u202F234,50 €')).toBe('1234.5');
      expect(parseAmountText('1.234,5')).toBe('1234.5');
      expect(parseAmountText('1 23')).toBeUndefined();
      expect(parseAmountText('-1 234,50 €')).toBeUndefined();
      expect(parseAmountText('(1 234,50 €)')).toBeUndefined();
      appLocale.intl.locale = 'hi-IN';
      expect(parseAmountText('1,23,456.78')).toBe('123456.78');
      expect(parseAmountText('₹1,23,456.78')).toBe('123456.78');
      expect(parseAmountText('1,234,567')).toBe('1234567');
      expect(parseAmountText('1,5')).toBeUndefined();
      expect(parseAmountText('-₹1,23,456.78')).toBeUndefined();
    } finally {
      appLocale.intl.locale = locale;
    }
  });

  it('rounds extra decimals down to maxDecimals', () => {
    expect(
      parseAmountText('1.239', { decimalSeparator: '.', maxDecimals: 2 }),
    ).toBe('1.23');
    expect(
      parseAmountText('7.9', { decimalSeparator: '.', maxDecimals: 0 }),
    ).toBe('7');
  });

  it("falls back to the app language's separator", () => {
    expect(parseAmountText('2.5')).toBe('2.5');
  });
});

describe('fitAmountKeypadRowHeight', () => {
  it('keeps full rows while the amount has its room', () => {
    expect(
      fitAmountKeypadRowHeight({ roomAtFullHeight: 310, minRoom: 240 }),
    ).toBe(64);
    expect(
      fitAmountKeypadRowHeight({ roomAtFullHeight: 240, minRoom: 240 }),
    ).toBe(64);
  });

  it('shortens the rows just enough to give the amount its room', () => {
    // 30pt short: 8pt off each of the four rows
    expect(
      fitAmountKeypadRowHeight({ roomAtFullHeight: 310, minRoom: 340 }),
    ).toBe(56);
    // An iPhone SE's send page
    expect(
      fitAmountKeypadRowHeight({ roomAtFullHeight: 179, minRoom: 240 }),
    ).toBe(48);
  });

  it('never goes below the compact rows', () => {
    expect(
      fitAmountKeypadRowHeight({ roomAtFullHeight: 80, minRoom: 240 }),
    ).toBe(48);
  });
});

describe('getAmountKeypadRowHeight', () => {
  // A wide iPad keypad may shorten its rows below the 48pt compact size so a
  // page's button above it stays clear of the keys
  it('keeps a fitted row height down to 40pt', () => {
    expect(getAmountKeypadRowHeight(44)).toBe(44);
  });

  it('holds a fitted row height to the 40–64pt range', () => {
    expect(getAmountKeypadRowHeight(30)).toBe(40);
    expect(getAmountKeypadRowHeight(80)).toBe(64);
  });

  it('keeps the named sizes', () => {
    expect(getAmountKeypadRowHeight('compact')).toBe(48);
    expect(getAmountKeypadRowHeight('default')).toBe(64);
  });
});

it('distinguishes a zero fraction from a grouped integer in English', () => {
  const { locale } = appLocale.intl;
  try {
    appLocale.intl.locale = 'en-US';
    expect(parseKeypadAmount('0,125 USDC')).toBe('0.125');
    expect(parseKeypadAmount(',125')).toBe('.125');
    expect(parseKeypadAmount('1,234')).toBe('1234');
    expect(parseKeypadAmount('金额，1,234')).toBe('1234');
    expect(parseAmountText('0,125')).toBe('0.125');
  } finally {
    appLocale.intl.locale = locale;
  }
});

it('reads an ungrouped keypad decimal in German without multiplying it by 1000', () => {
  const { locale } = appLocale.intl;
  try {
    appLocale.intl.locale = 'de';
    expect(parseKeypadAmount('5.125')).toBe('5.125');
    expect(parseKeypadAmount('5，125')).toBe('5.125');
    expect(parseKeypadAmount('5。125')).toBe('5.125');
    expect(parseKeypadAmount('，50')).toBe('.50');
    expect(parseKeypadAmount('1。234。567')).toBeUndefined();
    expect(parseKeypadAmount('-，5')).toBeUndefined();
    expect(parseKeypadAmount('5.125 ETH')).toBe('5.125');
    expect(parseKeypadAmount('5,125')).toBe('5.125');
    expect(parseKeypadAmount('0,')).toBe('0.');
    expect(parseKeypadAmount('12,345 USDC。')).toBe('12.345');
    expect(parseKeypadAmount('金额， 12,345 USDC')).toBe('12.345');
    expect(parseKeypadAmount('金额，12,345 USDC')).toBe('12.345');
    expect(parseKeypadAmount('12,345。')).toBe('12.345');
    expect(parseKeypadAmount('12,345。。 USDC')).toBe('12.345');
    expect(parseKeypadAmount('12,345。6')).toBeUndefined();
    expect(parseKeypadAmount('1.234,56 USDC。')).toBe('1234.56');
    expect(parseKeypadAmount('5。125 USDC。')).toBe('5.125');
    expect(parseKeypadAmount('5.125 USDC, memo')).toBe('5.125');
    expect(parseKeypadAmount('5。125 USDC (4 EUR)')).toBeUndefined();
    expect(parseKeypadAmount('1.234,25')).toBe('1234.25');
    expect(parseKeypadAmount('1.234.567')).toBe('1234567');
    expect(parseKeypadAmount('1.234.567 ETH')).toBe('1234567');
    expect(parseKeypadAmount('1.23.456')).toBeUndefined();
    expect(parseKeypadAmount('-1.234.567')).toBeUndefined();
    expect(parseKeypadAmount('-5.125')).toBeUndefined();
    expect(parseAmountText('5.125')).toBe('5125');
  } finally {
    appLocale.intl.locale = locale;
  }
});

describe('full-width decimal input in German', () => {
  const { locale } = appLocale.intl;
  beforeEach(() => {
    appLocale.intl.locale = 'de';
  });
  afterEach(() => {
    appLocale.intl.locale = locale;
  });

  it('requires digits on both sides of a comma to disambiguate a label', () => {
    for (const parse of [parseAmountText, parseKeypadAmount]) {
      expect(parse('USDC，50, payable today')).toBeUndefined();
      expect(parse('金额。50,')).toBeUndefined();
      expect(parse('USDC，50,25')).toBe('50.25');
      expect(parse('金额，1.234,56')).toBe('1234.56');
    }
  });

  it('keeps a leading decimal on whole-field Send and Buy paste', () => {
    expect(parseAmountText('，50', { maxDecimals: 2 })).toBe('0.5');
    expect(parseAmountText('。50 USDC')).toBe('0.5');
    expect(parseAmountText('，509', { maxDecimals: 2 })).toBe('0.50');
    expect(parseAmountText('-，50')).toBeUndefined();
    expect(parseAmountText('。，50')).toBeUndefined();
    expect(parseAmountText('，50 USDC (2 EUR)')).toBeUndefined();
  });

  it('accepts verified groups and rejects ambiguous mixed separators', () => {
    for (const parse of [parseAmountText, parseKeypadAmount]) {
      expect(parse('1,234,567。89')).toBe('1234567.89');
      expect(parse('1,234,567，89')).toBe('1234567.89');
      expect(parse('1,234。89')).toBeUndefined();
      expect(parse('1,23,567。89')).toBeUndefined();
      expect(parse('0,123,456。78')).toBeUndefined();
      expect(parse('1,234,567。8。9')).toBeUndefined();
    }
  });
});

it.each(['，', '。'])(
  'rejects ambiguous label punctuation %s on both paste paths',
  (mark) => {
    for (const parse of [parseAmountText, parseKeypadAmount]) {
      expect(parse(`Amount${mark}50 USDC`)).toBeUndefined();
      expect(parse(`金额${mark}50`)).toBeUndefined();
      expect(parse(`Amount${mark} 50 USDC`)).toBe('50');
      expect(parse('Amount 50 USDC')).toBe('50');
    }
    expect(parseAmountText(`${mark}50`)).toBe('0.5');
    expect(parseKeypadAmount(`${mark}50`)).toBe('.50');
  },
);

it('ignores trailing punctuation after a decimal without losing a decimal key', () => {
  for (const parse of [parseAmountText, parseKeypadAmount]) {
    expect(parse('5.25。')).toBe('5.25');
    expect(parse('5。25，')).toBe('5.25');
    expect(parse('5.25。6')).toBeUndefined();
    expect(parse('5.25。 6 USDC')).toBeUndefined();
  }
  expect(parseKeypadAmount('5。')).toBe('5.');
});
