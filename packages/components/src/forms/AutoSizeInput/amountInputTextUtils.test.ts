import {
  createAmountInputCharacters,
  sanitizeAmountInputText,
  updateAmountInputCharacters,
} from './amountInputTextUtils';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

const SANITIZE_CASES: Array<[string, string, string | undefined]> = [
  ['empty input', '', ''],
  ['single decimal comma', '5,125', '5125'],
  ['sentence ending', '5.125。', undefined],
  ['grouped German amount', '1.234,56', '1.23456'],
  ['grouped English amount', '1,234.56', '1234.56'],
  ['two amounts', '5 USDC ≈ $5', undefined],
  ['trailing point', '5.', '5.'],
  ['plain integer', '1234', '1234'],
  ['letters inside digits', '1a234g', undefined],
  ['letters around a leading decimal', 'a.5g', undefined],
  ['letters only', 'abc', undefined],
  ['negative marker', '-1.2', undefined],
  ['spaces inside digits', ' 1 2 . 3 ', undefined],
  ['redundant integer zeros', '000123', undefined],
  ['redundant decimal zeros', '000.12', undefined],
  ['leading decimal', '.5', '0.5'],
  ['consecutive leading decimals', '..5', undefined],
  ['consecutive decimals', '1..23', undefined],
  ['multiple separated decimals', '1.2.3', undefined],
  ['mixed decimal separators', '1，2。3', undefined],
  ['comma-leading decimal', ',5', '5'],
];

describe('sanitizeAmountInputText', () => {
  it.each(SANITIZE_CASES)('%s', (_name, input, expected) => {
    expect(sanitizeAmountInputText(input)).toBe(expected);
  });

  it('preserves delete followed by additional digits', () => {
    const nativeValues = [
      '1',
      '12',
      '123',
      '1234',
      '123',
      '1235',
      '12356',
      '123567',
    ];

    expect(nativeValues.map(sanitizeAmountInputText)).toEqual(nativeValues);
  });

  it('rejects repeated decimals without merging their digits', () => {
    const nativeValues = ['1', '1.', '1..', '1..2', '1..23'];

    expect(nativeValues.map(sanitizeAmountInputText)).toEqual([
      '1',
      '1.',
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('amount input character identity', () => {
  it('preserves exact strings when pasting a large token amount', () => {
    const text = '12345678901234567890.000012300';
    const next = updateAmountInputCharacters(
      createAmountInputCharacters(''),
      text,
    );
    expect(next.text).toBe(text);
    expect(next.characters.map(({ char }) => char).join('')).toBe(text);
  });
});
