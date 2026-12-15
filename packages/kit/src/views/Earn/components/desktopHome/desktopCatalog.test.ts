import {
  parseEarnCatalog,
  parseEarnHoldings,
} from '@onekeyhq/shared/types/earn/desktopCatalog';

import {
  compareCatalogValues,
  getCatalogDeposits,
  isCatalogEntryAvailable,
  projectCatalog,
  projectHolding,
} from './desktopCatalog';
import { getHoldRowTarget } from './earnDesktopHome.utils';

const protocol = {
  kind: 'protocol',
  offerId: 'entry',
  networkId: 'evm--1',
  provider: 'etherfi',
  symbol: 'ETH',
  vault: '0xabc',
  logoURI: '',
  rate: { kind: 'apy', value: '3.100000000000000001' },
  actions: ['deposit'],
  actionType: 'deposit',
  withdrawal: [{ kind: 'instant' }],
  token: { address: '', decimals: 18 },
  tvlFiatValue: null,
};
const asset = { assetId: 'eth', category: 'eth', symbol: 'ETH', logoURI: '' };
const catalogItem = {
  ...asset,
  productType: 'flexible',
  rateRange: { kind: 'apy', min: '3', max: '3.1' },
  tvlFiatValue: '0',
  offers: [protocol],
};
const asCatalog = (item: unknown) =>
  parseEarnCatalog({ currency: 'eur', items: [item] }).items[0];
const candidate = {
  ...protocol,
  actionType: undefined,
  providerName: 'EtherFi',
  networkLogoURI: '',
  productType: 'flexible',
  disable: false,
  aprInfo: { normal: { text: '3.1%' } },
};
const holding = {
  ...asset,
  networks: [{ networkId: 'evm--1', logoURI: '' }],
  balance: '1100',
  balanceFiatValue: '800',
  annualEarningsFiatValue: '21.123',
  apy: '2.64',
  aprInfo: { normal: { text: '2.64%' } },
  preferredOfferId: 'preferred',
  protocols: [
    { ...candidate, disable: true, disableReason: 'Closed' },
    {
      ...candidate,
      offerId: 'preferred',
      networkId: 'evm--8453',
      vault: '0xdef',
    },
  ],
};
it('preserves the holding estimate and opens the recommended offer, even across networks', () => {
  const response = parseEarnHoldings({ currency: 'eur', items: [holding] });
  const row = projectHolding(response.items[0], response.currency);
  expect(row.recommendation?.item.annualEarningsFiatValue).toBe('21.123');
  expect(row.recommendation?.currency).toBe('eur');
  expect(row.offers[0].catalogOffer).toMatchObject({
    disable: true,
    disableReason: 'Closed',
  });
  expect(getHoldRowTarget(row)).toMatchObject({
    networkId: 'evm--8453',
    offerKey: 'preferred',
  });
  expect(() =>
    parseEarnHoldings({
      currency: 'eur',
      items: [{ ...holding, preferredOfferId: 'entry' }],
    }),
  ).toThrow();
});
it('distinguishes unknown, zero, points and close decimal rates', () => {
  expect(compareCatalogValues('3.100000000000000001', '3.1', true)).toBe(-1);
  expect(compareCatalogValues(undefined, '0', false)).toBe(1);
  expect(compareCatalogValues(null, '0', true)).toBe(1);
  expect(() => asCatalog({ ...catalogItem, tvlFiatValue: 'NaN' })).toThrow();
  const entry = asCatalog({
    ...catalogItem,
    offers: [
      {
        ...protocol,
        actionType: undefined,
        actions: ['withdrawOnly', 'redeem'],
        rate: { kind: 'points', value: '0' },
      },
    ],
  });
  expect(isCatalogEntryAvailable(entry.offers[0])).toBe(false);
  expect(projectCatalog(entry, new Map(), 'eur').offers[0].apr).toBe(0);
});
it('uses the same underlying deposit once without changing either action route', () => {
  const item = asCatalog({
    ...catalogItem,
    offers: [
      protocol,
      {
        ...protocol,
        offerId: 'wrapped',
        symbol: 'WETH',
        vault: '0xdef',
        positionRef: {
          provider: 'etherfi',
          networkId: 'evm--1',
          symbol: 'ETH',
          vault: '0xabc',
        },
      },
    ],
  });
  const deposits = {
    byToken: new Map<string, number>(),
    byPosition: new Map([['etherfi:evm--1:eth:0xabc', 13]]),
    byProtocolToken: new Map<
      string,
      { fiatValue: number; vaults: Set<string> }
    >(),
  };
  const amounts = getCatalogDeposits(item, deposits, [], () => 'loaded');
  expect(amounts.total).toBe(13);
  expect([...amounts.byOffer.values()]).toEqual([13, 13]);
  expect(projectCatalog(item, new Map(), 'eur').offers[1]).toMatchObject({
    key: 'wrapped',
    item: { symbol: 'WETH', provider: { vault: '0xdef' } },
  });
  const failed = getCatalogDeposits(item, deposits, [], () => 'failed');
  expect(failed.complete).toBe(false);
  expect(failed.byOffer.size).toBe(0);
  deposits.byPosition.clear();
  expect(
    getCatalogDeposits(item, deposits, [], () => 'loaded').byOffer.get('entry'),
  ).toBe(0);
});
