import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { LOCALE_SEPARATORS } from '@onekeyhq/shared/src/utils/numberUtils';

import {
  editAmount,
  exceedsEditPrecision,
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

// One explicit decimal can come from a different locale or from an ungrouped
// wallet amount. It must never disappear just because three digits follow it.
describe.each(Object.keys(LOCALE_SEPARATORS))(
  'amount paste in %s',
  (locale) => {
    const original = appLocale.intl.locale;
    beforeEach(() => {
      appLocale.intl.locale = locale;
    });
    afterEach(() => {
      appLocale.intl.locale = original;
    });

    it('recognizes the locale’s own grouping without using it to infer a single separator', () => {
      const { decimal, grouping, indianGrouping } = LOCALE_SEPARATORS[locale];
      const integer = (
        indianGrouping ? ['12', '34', '567'] : ['1', '234', '567']
      ).join(grouping);
      expect(parseAmountText([integer, '89'].join(decimal))).toBe('1234567.89');
      expect(parseAmountText('12,34,567.89')).toBe(
        indianGrouping ? '1234567.89' : undefined,
      );
    });

    it.each([
      ['5125', '5125'],
      ['5.125', '5.125'],
      ['5,125', '5.125'],
      ['5.125。', '5.125'],
      ['5,125。', '5.125'],
      ['0,125', '0.125'],
      ['5.12', '5.12'],
      ['5,12', '5.12'],
      ['1,234', '1.234'],
      ['5.125 USDC', '5.125'],
      ['5，125', '5.125'],
      ['5。125', '5.125'],
      ['1.234,56', '1234.56'],
      ['1,234.56', '1234.56'],
      ['1 234,56', '1234.56'],
      ['1\u202f234,56', '1234.56'],
      ['1\u00a0234.56', '1234.56'],
      ['1,234,567', '1234567'],
      ['1.234.567', '1234567'],
      ['1,234,567.89', '1234567.89'],
      ['1.234.567,89', '1234567.89'],
      [
        '9007199254740993.123456789012345678',
        '9007199254740993.123456789012345678',
      ],
    ])(
      'reads %s identically for whole amounts and replacements',
      (paste, value) => {
        expect(parseAmountText(paste)).toBe(value);
        expect(parseKeypadAmount(paste)).toBe(value);
        expect(parseEditedAmount(paste)).toBe(value);
        expect(editAmount('86', { start: 0, end: 2 }, { paste })).toEqual({
          status: 'accepted',
          value,
          caret: value.length,
        });
        expect(parseAmountText(value)).toBe(value);
      },
    );

    it.each([
      '-100',
      '5 USDC ≈ $5',
      '1.2.3',
      '1,2,3',
      '0,125,000',
      '0.125.000',
      '1 23,45',
      '1,2.34',
      '1.2,34',
      '1.234,56.78',
      '1e3',
      '(5,125)',
    ])('rejects %s without editing the selection', (paste) => {
      expect(parseAmountText(paste)).toBeUndefined();
      expect(parseEditedAmount(paste)).toBeUndefined();
      expect(editAmount('123', { start: 1, end: 2 }, { paste })).toEqual({
        status: 'rejected',
      });
    });

    it.each(['.', ',', '。', '，'])(
      'treats a standalone %s as an edit only',
      (paste) => {
        expect(parseAmountText(paste)).toBeUndefined();
        for (const [text, start, end, maxDecimals] of [
          ['5', 1, 1, 2],
          ['', 0, 0, 2],
          ['1.5', 1, 2, 2],
          ['1.5', 3, 3, 2],
          ['5', 1, 1, 0],
        ] as const) {
          expect(
            editAmount(text, { start, end }, { paste }, { maxDecimals }),
          ).toEqual(
            editAmount(text, { start, end }, { key: '.' }, { maxDecimals }),
          );
        }
      },
    );

    it.each(['5.125', '5,125', '5.125。'])(
      'applies precision only after parsing %s',
      (paste) => {
        expect(parseAmountText(paste, { maxDecimals: 2 })).toBe('5.12');
        expect(parseAmountText(paste, { maxDecimals: 6 })).toBe('5.125');
        expect(
          editAmount('', undefined, { paste }, { maxDecimals: 2 }),
        ).toEqual({ status: 'rejected' });
      },
    );
  },
);
