import {
  parseEarnCatalog,
  parseEarnHoldings,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';

import {
  compareCatalogValues,
  getCatalogDeposits,
  isCatalogEntryAvailable,
  isWithdrawOnlyOffer,
  projectCatalog,
  projectHolding,
  sortTokenOffers,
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
// OK-69151: Lido and Babylon came back closed to deposits, their positions
// still taken out, and their rows said nothing of it
it('says an offer is withdraw only where the catalog says so, not wherever deposits are closed', () => {
  const entry = asCatalog({
    ...catalogItem,
    offers: [
      {
        ...protocol,
        offerId: 'lido',
        provider: 'lido',
        actionType: undefined,
        actions: ['withdrawOnly', 'redeem'],
      },
      // Paused: no way in for now
      { ...protocol, offerId: 'paused', actionType: undefined },
      // Out of reach in a region: its way out only
      {
        ...protocol,
        offerId: 'region',
        actionType: undefined,
        actions: ['redeem'],
      },
      { ...protocol, offerId: 'open' },
    ],
  });
  const withdrawOnly = Object.fromEntries(
    projectCatalog(entry, new Map(), 'eur').offers.map((offer) => [
      offer.key,
      offer.kind === 'protocol' ? isWithdrawOnlyOffer(offer) : undefined,
    ]),
  );
  expect(withdrawOnly).toEqual({
    lido: true,
    paused: false,
    region: false,
    open: false,
  });
  // The protocols list, with no catalog offer, says so in its group
  expect(
    isWithdrawOnlyOffer({
      item: { provider: { group: EStakeProtocolGroupEnum.WithdrawOnly } },
    }),
  ).toBe(true);
  expect(
    isWithdrawOnlyOffer({
      item: { provider: { group: EStakeProtocolGroupEnum.Available } },
    }),
  ).toBe(false);
});
it('ranks by rate the offers that show one, Withdrawal only after them either way', () => {
  const entry = asCatalog({
    ...catalogItem,
    offers: [
      {
        ...protocol,
        offerId: 'lido',
        provider: 'lido',
        actionType: undefined,
        actions: ['withdrawOnly', 'redeem'],
        rate: { kind: 'apy', value: '9' },
      },
      { ...protocol, offerId: 'low', rate: { kind: 'apy', value: '2' } },
      { ...protocol, offerId: 'high', rate: { kind: 'apy', value: '5' } },
    ],
  });
  const offers = projectCatalog(entry, new Map(), 'eur').offers.map(
    (offer) => ({ ...offer, tvl: 0 }),
  );
  const order = (direction: 'asc' | 'desc', isCatalog: boolean) =>
    sortTokenOffers(offers, { key: 'apr', direction }, isCatalog).map(
      (offer) => offer.key,
    );
  // The catalog's rates and the protocol list's alike
  for (const isCatalog of [true, false]) {
    expect(order('desc', isCatalog)).toEqual(['high', 'low', 'lido']);
    expect(order('asc', isCatalog)).toEqual(['low', 'high', 'lido']);
  }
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
  const read = jest.fn(() => 13);
  const amounts = getCatalogDeposits(item, [], read);
  expect(amounts.total).toBe(13);
  expect([...amounts.byOffer.values()]).toEqual([13, 13]);
  expect(projectCatalog(item, new Map(), 'eur').offers[1]).toMatchObject({
    key: 'wrapped',
    item: { symbol: 'WETH', provider: { vault: '0xdef' } },
  });
  const failed = getCatalogDeposits(item, [], () => 'failed');
  expect(failed.complete).toBe(false);
  expect(failed.byOffer.size).toBe(0);
  expect(read).toHaveBeenCalledWith('etherfi', 'evm--1', 'ETH', '0xabc');
  expect(getCatalogDeposits(item, []).byOffer.size).toBe(0);
  read.mockReturnValue(0);
  expect(getCatalogDeposits(item, [], read).byOffer.get('entry')).toBe(0);
});
