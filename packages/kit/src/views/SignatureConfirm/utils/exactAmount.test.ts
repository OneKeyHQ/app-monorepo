import { formatExactAmount } from './exactAmount';

describe('formatExactAmount', () => {
  it('keeps every digit of an amount a balance would round', () => {
    expect(formatExactAmount('1.23454')).toBe('1.23454');
    expect(formatExactAmount('0.123456789012345678')).toBe(
      '0.123456789012345678',
    );
  });

  it('groups a large amount instead of shortening it to a unit', () => {
    expect(formatExactAmount('1234567.89')).toBe('1,234,567.89');
    expect(formatExactAmount('1000000000')).toBe('1,000,000,000');
  });

  it('writes leading zeros and exponents out in full', () => {
    expect(formatExactAmount('0.00000914')).toBe('0.00000914');
    expect(formatExactAmount('9.14e-6')).toBe('0.00000914');
  });

  it('keeps the plus of an amount added to an allowance', () => {
    expect(formatExactAmount('+1234.5')).toBe('+1,234.5');
    expect(formatExactAmount('1234.5')).toBe('1,234.5');
  });

  it('passes through text that is not a number', () => {
    expect(formatExactAmount('Unlimited')).toBe('Unlimited');
    expect(formatExactAmount('Infinity')).toBe('Infinity');
  });
});
