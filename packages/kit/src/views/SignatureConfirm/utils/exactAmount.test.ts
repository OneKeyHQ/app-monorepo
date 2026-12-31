import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';

import {
  formatExactAmount,
  formatHeroAmount,
  formatHeroRefundAmount,
  getHeroAmountWorth,
} from './exactAmount';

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

describe('formatHeroAmount', () => {
  it('writes what a transfer moves in full, to its last digit', () => {
    // OK-70639: a send of 0.01000001 read as 0.01 on the page.
    expect(formatHeroAmount('0.01000001', true)).toBe('0.01000001');
    // A Max send of 18 decimals keeps every digit.
    expect(formatHeroAmount('0.001015714988809078', true)).toBe(
      '0.001015714988809078',
    );
    expect(formatHeroAmount('1.23455', true)).toBe('1.23455');
    expect(formatHeroAmount('1234567.89', true)).toBe('1,234,567.89');
    expect(formatHeroAmount('0.00000914', true)).toBe('0.00000914');
    // A billion and more is grouped, not shortened to a unit.
    expect(formatHeroAmount('1234567890.123', true)).toBe('1,234,567,890.123');
  });

  it('writes an allowance in full, with the plus of an increase', () => {
    expect(formatHeroAmount('1.23454', true)).toBe('1.23454');
    expect(formatHeroAmount('+1234567890.5', true)).toBe('+1,234,567,890.5');
    expect(formatHeroAmount('+Unlimited', true)).toBe('+Unlimited');
  });

  it('passes through text that is not a number', () => {
    expect(formatHeroAmount('Unlimited', true)).toBe('Unlimited');
  });

  it("leaves today's page as it was: the amount as given", () => {
    expect(formatHeroAmount('1.23454', false)).toBe('1.23454');
    expect(formatHeroAmount('1.23454')).toBe('1.23454');
  });
});

describe('formatHeroRefundAmount', () => {
  it('writes an estimated refund as a balance, leading zeros written out', () => {
    expect(formatHeroRefundAmount('0.001015714988809078')).toBe('0.001016');
    expect(formatHeroRefundAmount('1.23454')).toBe('1.2345');
    expect(formatHeroRefundAmount('1.23455')).toBe('1.2346');
    expect(formatHeroRefundAmount('0.00000914')).toBe('0.00000914');
    // From a billion up it takes a unit, as a balance does.
    expect(formatHeroRefundAmount('1234567890.123')).toBe('1.2346B');
  });

  it('passes through text that is not a number', () => {
    expect(formatHeroRefundAmount('Unlimited')).toBe('Unlimited');
  });
});

describe('getHeroAmountWorth', () => {
  function rate(id: string, value: string): ICurrencyItem {
    return { id, unit: id, name: id, type: ['fiat'], value };
  }
  // One US dollar is 7 yuan here.
  const currencyMap = { usd: rate('usd', '1'), cny: rate('cny', '7') };

  it('converts a price the read request quoted in US dollars to the currency the app shows', () => {
    // 0.5 of a token priced at 40 dollars is 20 dollars: 140 yuan, not "20" under the yuan sign.
    expect(
      getHeroAmountWorth({
        amount: '0.5',
        price: '40',
        priceCurrency: 'usd',
        displayCurrency: 'cny',
        currencyMap,
      }),
    ).toBe('140');
  });

  it('leaves a price already in the currency the app shows as it is', () => {
    expect(
      getHeroAmountWorth({
        amount: '0.5',
        price: '40',
        priceCurrency: 'usd',
        displayCurrency: 'usd',
        currencyMap,
      }),
    ).toBe('20');
    // The send form's own price names no currency: it is in the app's.
    expect(
      getHeroAmountWorth({
        amount: '0.5',
        price: '280',
        displayCurrency: 'cny',
        currencyMap,
      }),
    ).toBe('140');
  });

  it('is the worth of what moves, whichever way', () => {
    expect(
      getHeroAmountWorth({
        amount: '-0.5',
        price: 40,
        priceCurrency: 'usd',
        displayCurrency: 'cny',
        currencyMap,
      }),
    ).toBe('140');
  });

  it('shows no worth rather than one in the wrong currency when the rate is unknown', () => {
    expect(
      getHeroAmountWorth({
        amount: '0.5',
        price: '40',
        priceCurrency: 'usd',
        displayCurrency: 'cny',
        currencyMap: {},
      }),
    ).toBeUndefined();
  });

  it('shows no worth without a price', () => {
    for (const price of [undefined, 0, '0', 'NaN']) {
      expect(
        getHeroAmountWorth({
          amount: '0.5',
          price,
          priceCurrency: 'usd',
          displayCurrency: 'cny',
          currencyMap,
        }),
      ).toBeUndefined();
    }
  });
});
