import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  parseEarnCatalog,
  parseEarnHoldings,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';

import {
  appendCatalogStrategies,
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
// A holding's row, which a token with an offer it can pay for always has
function projectHeld(item: unknown, currency = 'eur') {
  const response = parseEarnHoldings({ currency, items: [item] });
  const row = projectHolding(response.items[0], response.currency);
  if (!row) throw new OneKeyLocalError('No row for the holding');
  return row;
}
it('preserves the holding estimate and opens the recommended offer, even across networks', () => {
  const row = projectHeld(holding);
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
// OK-68935: USDG held on Arbitrum alone, the server's pick Pendle on
// Ethereum. A market's form takes no Pay with, so only USDG on Ethereum pays
// for Pendle there
const pendle = {
  ...candidate,
  offerId: 'pendle',
  provider: 'pendle',
  providerName: 'Pendle',
  symbol: 'USDG',
  vault: '0xb986',
  productType: 'fixed',
  rate: { kind: 'apy', value: '3.16' },
  aprInfo: { normal: { text: '3.16%' } },
};
const aave = (networkId: string, rate: string) => ({
  ...candidate,
  offerId: `aave-${networkId}`,
  provider: 'aave',
  providerName: 'Aave',
  symbol: 'USDG',
  networkId,
  vault: undefined,
  rate: { kind: 'apy', value: rate },
  aprInfo: undefined,
});
const usdg = {
  assetId: 'usdg',
  category: 'stable',
  symbol: 'USDG',
  logoURI: '',
  networks: [{ networkId: 'evm--42161', logoURI: '' }],
  balance: '27',
  balanceFiatValue: '27',
  annualEarningsFiatValue: '0.8532',
  apy: '3.16',
  aprInfo: { normal: { text: '3.16%' } },
  preferredOfferId: 'pendle',
  protocols: [pendle, aave('evm--1', '2.5'), aave('evm--42161', '2')],
};
it('recommends what USDG on Arbitrum alone pays for, never Pendle on Ethereum', () => {
  const row = projectHeld(usdg, 'usd');
  // The best rate Pay with brings USDG to, bridged from Arbitrum
  expect(getHoldRowTarget(row)).toMatchObject({
    networkId: 'evm--1',
    offerKey: 'aave-evm--1',
  });
  expect(row.asset.apr).toBe('2.5');
  // Its rate and what 27 USDG earn a year at it, not Pendle's
  expect(row.recommendation?.item).toMatchObject({
    preferredOfferId: 'aave-evm--1',
    apy: '2.5',
    aprInfo: { normal: { text: '2.50%' } },
    annualEarningsFiatValue: '0.675',
  });
  // Pendle is still offered, after what the row recommends
  expect(row.offers.map((offer) => offer.key)).toEqual([
    'aave-evm--1',
    'pendle',
    'aave-evm--42161',
  ]);
  expect(row.token.networkId).toBe('evm--1');
  expect(row.networkIds).toEqual(['evm--42161']);
});
it("keeps the server's Pendle where USDG is held on Ethereum too", () => {
  const row = projectHeld(
    {
      ...usdg,
      networks: [
        { networkId: 'evm--42161', logoURI: '' },
        { networkId: 'evm--1', logoURI: '' },
      ],
    },
    'usd',
  );
  expect(getHoldRowTarget(row)).toMatchObject({
    networkId: 'evm--1',
    offerKey: 'pendle',
  });
  expect(row.recommendation?.item.annualEarningsFiatValue).toBe('0.8532');
  expect(row.offers.map((offer) => offer.key)).toEqual([
    'pendle',
    'aave-evm--1',
    'aave-evm--42161',
  ]);
});
it('lists no row for a token that pays for none of its open offers', () => {
  const response = parseEarnHoldings({
    currency: 'usd',
    items: [
      {
        ...usdg,
        // Aave on Arbitrum is closed: Pendle on Ethereum is all there is
        protocols: [pendle, { ...aave('evm--42161', '2'), disable: true }],
      },
    ],
  });
  expect(projectHolding(response.items[0], response.currency)).toBeUndefined();
});
it('never recommends USDai on a network the token is not held on', () => {
  // USDai's form pays with USDC on its own network alone
  const usdAi = {
    ...candidate,
    offerId: 'usdai',
    provider: 'USDai',
    providerName: 'USD.AI',
    symbol: 'USDG',
    vault: '0x0a1a',
    rate: { kind: 'apy', value: '9' },
    aprInfo: undefined,
  };
  const row = projectHeld(
    { ...usdg, protocols: [pendle, usdAi, aave('evm--1', '2.5')] },
    'usd',
  );
  expect(getHoldRowTarget(row)).toMatchObject({ offerKey: 'aave-evm--1' });
});
it('writes no percentage or yearly figure for points or a rate not known', () => {
  for (const rate of [null, { kind: 'points', value: '3' }]) {
    const row = projectHeld(
      { ...usdg, protocols: [pendle, { ...aave('evm--1', '2.5'), rate }] },
      'usd',
    );
    expect(row.recommendation?.item).toMatchObject({
      preferredOfferId: 'aave-evm--1',
      aprInfo: { normal: { text: '—' } },
      annualEarningsFiatValue: '0',
    });
  }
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

it('projects Arbitrum USD.AI from USDai into flexible USDC offers without duplicating existing entries (OK-70861, OK-70862)', () => {
  const usdc = asCatalog({
    assetId: 'usdc',
    category: 'stable',
    symbol: 'USDC',
    logoURI: '',
    productType: 'flexible',
    rateRange: { kind: 'apy', min: '4', max: '8' },
    tvlFiatValue: '1000',
    offers: [
      {
        ...protocol,
        offerId: 'morpho-usdc',
        networkId: 'evm--1',
        provider: 'morpho',
        symbol: 'USDC',
        token: { address: '0xa0b8', decimals: 6 },
      },
    ],
  });
  const usdAi = asCatalog({
    assetId: 'usd-ai',
    category: 'stable',
    symbol: 'USDai',
    logoURI: '',
    productType: 'flexible',
    rateRange: { kind: 'apy', min: '12', max: '12' },
    tvlFiatValue: '500',
    offers: [
      {
        ...protocol,
        offerId: 'usd-ai-arb',
        networkId: 'evm--42161',
        provider: 'USDai',
        symbol: 'USDai',
        vault: '0x0b2b',
        rate: { kind: 'apy', value: '12' },
        token: { address: '0x0a1a', decimals: 18 },
      },
    ],
  });
  const rows = appendCatalogStrategies([
    projectCatalog(usdc, new Map(), 'usd'),
    projectCatalog(usdAi, new Map(), 'usd'),
  ]);
  expect(rows[0].offers).toHaveLength(2);
  // OK-70861: 12% USD.AI strategy sorts ahead of 3.1% plain USDC by descending APY
  expect(rows[0].offers.map((offer) => offer.key)).toEqual([
    'strategy:usdai-usdc:usd-ai-arb',
    'morpho-usdc',
  ]);
  expect(
    rows[0].offers.find((offer) => offer.strategyKind === 'usdai-usdc'),
  ).toMatchObject({
    key: 'strategy:usdai-usdc:usd-ai-arb',
    strategyKind: 'usdai-usdc',
    catalogAsset: { assetId: 'usdc', category: 'stable' },
    item: { symbol: 'USDai', network: { networkId: 'evm--42161' } },
  });
  expect(rows[0].asset.protocols.map((p) => p.networkId)).toEqual([
    'evm--1',
    'evm--42161',
  ]);
  // Idempotent if called again
  expect(appendCatalogStrategies(rows)[0].offers).toHaveLength(2);
});
