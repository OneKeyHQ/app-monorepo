import { formatPriceChangeDisplay } from './statValue';

describe('formatPriceChangeDisplay', () => {
  it('cuts an ordinary change to six characters', () => {
    expect(formatPriceChangeDisplay('1.0532124')).toEqual({
      color: '$textSuccess',
      display: '+1.0532%',
    });
    expect(formatPriceChangeDisplay('-6.72')).toEqual({
      color: '$textCritical',
      display: '-6.72%',
    });
    expect(formatPriceChangeDisplay(12.345_678)).toEqual({
      color: '$textSuccess',
      display: '+12.345%',
    });
  });

  it('does not end the cut on the decimal point', () => {
    expect(formatPriceChangeDisplay('27505.32').display).toBe('+27505%');
    expect(formatPriceChangeDisplay('-2750.532').display).toBe('-2750%');
  });

  it('keeps every digit of the whole part', () => {
    expect(formatPriceChangeDisplay('1234567.89').display).toBe('+1234567%');
    expect(formatPriceChangeDisplay('-1234567.89').display).toBe('-1234567%');
    expect(formatPriceChangeDisplay(29_306_990).display).toBe('+29306990%');
  });

  it('shows a flat price and a missing value apart', () => {
    expect(formatPriceChangeDisplay('0')).toEqual({
      color: '$text',
      display: '0%',
    });
    for (const missing of [undefined, null, '', ' ', 'abc']) {
      expect(formatPriceChangeDisplay(missing)).toEqual({
        color: '$textSubdued',
        display: '--',
      });
    }
  });
});
