import { worthOf } from './worth';

import type { IWorthAsk } from './worth';

const ETH = 'evm--1';
const BASE = {
  walletId: 'hd-1',
  linkedAccountId: 'hd-1--0',
  targetCurrency: 'usd',
  currencyMap: {
    usd: { id: 'usd', unit: '$', name: 'USD', type: ['fiat'], value: '1' },
    eur: { id: 'eur', unit: '€', name: 'EUR', type: ['fiat'], value: '0.5' },
  },
} as unknown as IWorthAsk;
const itemOf = (value: unknown, more = {}) =>
  ({ currency: 'usd', value, ...more }) as IWorthAsk['item'];
const worth = (ask: Partial<IWorthAsk>) =>
  worthOf({ ...BASE, ...ask })?.toFixed();

describe('worthOf', () => {
  it('tells nothing known from nothing there', () => {
    expect(worth({})).toBeUndefined();
    expect(
      worth({ item: { currency: undefined } as IWorthAsk['item'] }),
    ).toBeUndefined();
    expect(worth({ item: itemOf('0') })).toBe('0');
  });

  it('is in the currency that is on', () => {
    expect(worth({ item: itemOf('10'), targetCurrency: 'eur' })).toBe('5');
  });

  it('takes what is known of the account in use', () => {
    expect(
      worth({ item: itemOf('10'), active: { value: '12', currency: 'usd' } }),
    ).toBe('12');
  });

  it('counts only the network that is meant', () => {
    const value = { [`hd-1--0_${ETH}`]: '7', 'hd-1--0_btc--0': '100' };
    expect(worth({ item: itemOf(value), linkedNetworkId: ETH })).toBe('7');
  });

  it('does not say zero where that network was not read', () => {
    const item = itemOf({ 'hd-1--0_btc--0': '100' });
    expect(worth({ item, linkedNetworkId: ETH })).toBeUndefined();
  });

  it('adds what is in DeFi there', () => {
    const deFi = { overview: { [ETH]: { netWorth: 3 } } };
    expect(worth({ item: itemOf('10', { deFi }), linkedNetworkId: ETH })).toBe(
      '13',
    );
  });
});
