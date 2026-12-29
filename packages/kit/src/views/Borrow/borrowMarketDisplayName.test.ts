import {
  getBorrowMarketLabel,
  getMarketOfferLabels,
} from './borrowMarketDisplayName';

describe('getBorrowMarketLabel', () => {
  it.each([
    ['Kamino Main Market', 'Kamino Main'],
    ['Aave Core Instance', 'Aave Core'],
    ['Aave Base Market', 'Aave Base'],
    ['Aave Prime Instance', 'Aave Prime'],
    ['Market Neutral Instance', 'Market Neutral'],
    ['Kamino JLP Market Instance', 'Kamino JLP'],
    ['Market', 'Market'],
    ['  Aave  Core  Instance ', 'Aave Core'],
    ['', ''],
  ])('formats "%s" as "%s"', (name, expected) => {
    expect(getBorrowMarketLabel({ name })).toBe(expected);
  });
});

// OK-70460
describe('getMarketOfferLabels', () => {
  it('leads a Morpho market with its protocol, the pair and LTV under it', () => {
    expect(
      getMarketOfferLabels({
        provider: 'morpho-market',
        name: 'kHYPE / USDC · 77%',
      }),
    ).toEqual({ marketLabel: 'Morpho', marketPair: 'kHYPE / USDC 77%' });
  });

  it('names a market after its protocol alone', () => {
    expect(
      getMarketOfferLabels({ provider: 'aave', name: 'Aave Core Instance' }),
    ).toEqual({ marketLabel: 'Aave Core' });
  });
});
