import { calculateMarketTokenLivePriceChange } from '../../MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers';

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

  it('writes out a change that prints with an exponent before the cut', () => {
    // The live 24h change of a price a hair above its base price.
    const change = calculateMarketTokenLivePriceChange({
      price: 1.000_000_001,
      priceChangeBasePrice: 1,
    });
    expect(String(change)).toContain('e-7');
    expect(formatPriceChangeDisplay(change)).toEqual({
      color: '$textSuccess',
      display: '+0.0000%',
    });
    expect(formatPriceChangeDisplay('-1.2e-7').display).toBe('-0.000%');
    expect(formatPriceChangeDisplay('2.5e+3').display).toBe('+2500%');
    expect(formatPriceChangeDisplay(1.5e21).display).toBe(
      '+1500000000000000000000%',
    );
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
