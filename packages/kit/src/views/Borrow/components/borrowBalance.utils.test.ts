import {
  getBorrowBalanceAmount,
  getBorrowBalanceRawAmount,
} from './borrowBalance.utils';

const text = (value: string) => ({ text: value });

describe('getBorrowBalanceRawAmount', () => {
  it('prefers the raw number over the amount rounded for display', () => {
    expect(
      getBorrowBalanceRawAmount({ number: '0.0000001', amount: '0' }),
    ).toBe('0.0000001');
  });

  it('falls back to the amount when the number is missing', () => {
    expect(getBorrowBalanceRawAmount({ amount: '12.5' })).toBe('12.5');
  });

  it('never reads the display title and never defaults to zero', () => {
    const titled = { title: text('5'), description: text('') };
    expect(getBorrowBalanceRawAmount(titled)).toBeUndefined();
    expect(getBorrowBalanceRawAmount(undefined)).toBeUndefined();
    // The display reader keeps its own fallbacks
    expect(getBorrowBalanceAmount(titled)).toBe('5');
  });

  it('treats an invalid or negative figure as unknown', () => {
    expect(getBorrowBalanceRawAmount({ number: 'abc' })).toBeUndefined();
    expect(getBorrowBalanceRawAmount({ amount: '-1' })).toBeUndefined();
    expect(getBorrowBalanceRawAmount({ number: 'Infinity' })).toBeUndefined();
    // An invalid number is not replaced by the rounded amount
    expect(
      getBorrowBalanceRawAmount({ number: 'abc', amount: '1' }),
    ).toBeUndefined();
  });

  it('writes the figure as a fixed decimal', () => {
    expect(getBorrowBalanceRawAmount({ number: '1e-8' })).toBe('0.00000001');
  });
});
