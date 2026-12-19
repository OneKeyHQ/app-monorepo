import { exceedsEditPrecision } from './amountEditor';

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
