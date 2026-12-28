import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { LOCALE_SEPARATORS } from '@onekeyhq/shared/src/utils/numberUtils';

import {
  editAmount,
  exceedsEditPrecision,
  formatAmountInput,
  parseAmountText,
  parseEditedAmount,
  parseKeypadAmount,
} from './amountEditor';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

describe('precision of whole-value input events', () => {
  it('allows contiguous deletions from a full-precision amount', () => {
    expect(exceedsEditPrecision('12.345678', '12.34567', 2)).toBe(false);
    expect(exceedsEditPrecision('12.345678', '12.378', 2)).toBe(false);
    expect(exceedsEditPrecision('12.345678', '2.345678', 2)).toBe(false);
  });

  it('rejects extra decimals even when a replacement shortens the value', () => {
    expect(exceedsEditPrecision('12.345678', '12.399', 2)).toBe(true);
    expect(exceedsEditPrecision('12.34', '12.345', 2)).toBe(true);
    expect(exceedsEditPrecision('12.34', '12.345', undefined)).toBe(false);
    expect(exceedsEditPrecision('12.34', '12.39', 2)).toBe(false);
  });
});

// Matches the Hyperliquid web trade form. Store exact strings even when the
// upstream UI converts a large fractional input through a floating-point number.
describe.each(Object.keys(LOCALE_SEPARATORS))(
  'amount editing in %s',
  (locale) => {
    const original = appLocale.intl.locale;
    const { decimal: d, grouping: g } = LOCALE_SEPARATORS[locale];
    beforeEach(() => {
      appLocale.intl.locale = locale;
    });
    afterEach(() => {
      appLocale.intl.locale = original;
    });
    it('keeps a local three-place decimal even when it resembles foreign grouping', () => {
      const paste = `1${d}250`;
      expect(parseAmountText(paste)).toBe('1.25');
      for (const value of ['', '86']) {
        expect(
          editAmount(value, { start: 0, end: value.length }, { paste }),
        ).toEqual({
          status: 'accepted',
          value: '1.250',
          caret: 5,
        });
      }
    });

    it.each([
      ['5125', '5125'],
      [`5${d}125`, '5.125'],
      [`5${g}125`, '5125'],
      [`5${d}12`, '5.12'],
      [`5${g}12`, '512'],
      [`1${g}250`, '1250'],
      [`0${d}125`, '0.125'],
      [`1${g}234${d}56`, '1234.56'],
      [`1${d}234${g}56`, '1.23456'],
      [`1${g}234${g}567`, '1234567'],
      [`12${g}34${g}567${d}89`, '1234567.89'],
      [`5${g}${g}125`, '5125'],
      [`5${g}12${g}5`, '5125'],
      [
        `9007199254740993${d}123456789012345678`,
        '9007199254740993.123456789012345678',
      ],
    ])(
      'uses the same numeric value for %s across all field types',
      (raw, value) => {
        expect(parseAmountText(raw)).toBe(value);
        expect(parseEditedAmount(raw)).toBe(value);
        expect(parseKeypadAmount(raw)).toBe(value);
        expect(editAmount('86', { start: 0, end: 2 }, { paste: raw })).toEqual({
          status: 'accepted',
          value,
          caret: value.length,
        });
        expect(parseEditedAmount(formatAmountInput(value))).toBe(value);
        expect(formatAmountInput(value)).toBe(value.replace('.', d));
      },
    );
    it.each([
      '-100',
      '5 USDC ≈ $5',
      '5.125。',
      '5,125。',
      '5。125',
      '5，125',
      '5 USDC',
      '1,250 USDC',
      '1.250 USDC',
      '+5',
      '(5)',
      '1e3',
      '１２',
      ' 5',
      '5 ',
      '5\n',
      '1 234',
      '00',
      '001',
      '01',
      `0${g}125`,
      `1${d}234${d}567`,
      `1${d}${d}5`,
    ])('rejects %s before changing the field', (raw) => {
      expect(parseAmountText(raw)).toBeUndefined();
      expect(parseEditedAmount(raw)).toBeUndefined();
      expect(editAmount('86', { start: 0, end: 2 }, { paste: raw })).toEqual({
        status: 'rejected',
      });
    });
    it('recognizes the decimal key but ignores the group mark after 5', () => {
      expect(editAmount('5', undefined, { paste: d })).toEqual({
        status: 'accepted',
        value: '5.',
        caret: 2,
      });
      expect(editAmount('5', undefined, { paste: g })).toEqual({
        status: 'unchanged',
        caret: 1,
      });
      expect(editAmount('5', undefined, { key: '.' })).toEqual({
        status: 'accepted',
        value: '5.',
        caret: 2,
      });
      expect(parseAmountText(d)).toBeUndefined();
      expect(parseAmountText(g)).toBeUndefined();
      expect(parseEditedAmount('')).toBe('');
    });
    it('applies leading-zero validation to the completed selection', () => {
      const range = { start: 1, end: 2 };
      expect(editAmount('123', range, { paste: `0${g}125` })).toMatchObject({
        value: '101253',
        caret: 5,
      });
      expect(editAmount('123', range, { paste: '05' })).toMatchObject({
        value: '1053',
        caret: 3,
      });
      expect(editAmount('123', range, { paste: g })).toMatchObject({
        value: '13',
        caret: 1,
      });
      expect(editAmount('123', range, { paste: d })).toMatchObject({
        value: '1.3',
        caret: 2,
      });
      expect(editAmount('123', { start: 0, end: 1 }, { paste: '0' })).toEqual({
        status: 'rejected',
      });
    });
    it('applies the field precision only after interpreting the locale', () => {
      expect(parseAmountText(`5${d}125`, { maxDecimals: 2 })).toBe('5.12');
      expect(parseAmountText(`5${g}125`, { maxDecimals: 2 })).toBe('5125');
      expect(
        editAmount('', undefined, { paste: `5${d}125` }, { maxDecimals: 2 }),
      ).toEqual({ status: 'rejected' });
      expect(parseAmountText(`1${d}250`)).toBe('1.25');
      expect(parseEditedAmount(`1${d}250`)).toBe('1.250');
    });
  },
);
