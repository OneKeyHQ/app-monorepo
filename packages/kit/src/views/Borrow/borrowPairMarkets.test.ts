import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import { findMarketEntry, splitPairPositions } from './borrowPairMarkets';

const market = (provider: string, networkId: string, marketAddress: string) =>
  ({
    provider,
    networkId,
    marketAddress,
    name: 'Morpho Market',
    logoURI: 'morpho.png',
    network: { networkId, name: networkId, logoURI: '' },
  }) as IBorrowMarketItem;

const morphoBase = market('morpho-market', 'evm--8453', '0xmorpho');

const health = (value: string, badge: string) => ({
  text: { text: value },
  button: { data: { healthFactorDetail: { status: { badge } } } },
});
const pair = (symbol: string, healthFactorDetail?: unknown) => ({
  marketAddress: `0x${symbol}`,
  marketName: `${symbol} / USDC · 86%`,
  healthFactorDetail,
});
const asset = (symbol: string, marketAddress?: string) => ({
  marketAddress,
  token: { symbol },
});
const reserves = ({
  pairs,
  supplied = [],
  borrowed = [],
}: {
  pairs?: unknown[];
  supplied?: unknown[];
  borrowed?: unknown[];
}) =>
  ({
    pairs,
    alerts: [{ badge: 'warning' }],
    overview: { netWorth: { text: '$3' }, netApy: { text: '-1%' } },
    supplied: { assets: supplied },
    borrowed: { assets: borrowed },
  }) as unknown as IBorrowReserveItem;

const describeEntry = (entry: {
  market: IBorrowMarketItem;
  reserves?: IBorrowReserveItem;
  healthFactor?: { healthFactor: { text: { text: string } } };
}) => ({
  id: entry.market.marketAddress,
  name: entry.market.name,
  supplied: entry.reserves?.supplied.assets.map((item) => item.token.symbol),
  borrowed: entry.reserves?.borrowed.assets.map((item) => item.token.symbol),
  health: entry.healthFactor?.healthFactor.text.text,
  netApy: entry.reserves?.overview.netApy.text,
  alerts: entry.reserves?.alerts?.length,
});

describe('splitPairPositions', () => {
  it('gives each market held its own name, assets and Health Factor', () => {
    const entries = splitPairPositions([
      {
        market: morphoBase,
        accountId: 'account',
        reserves: reserves({
          pairs: [
            pair('cbBTC', health('1.45', 'critical')),
            pair('WETH', health('3.44', 'success')),
            pair('cbETH'),
          ],
          supplied: [asset('cbBTC', '0xcbBTC'), asset('WETH', '0xWETH')],
          borrowed: [asset('USDC', '0xcbBTC'), asset('USDC', '0xWETH')],
        }),
      },
    ]);
    // The entry's Net APY is both loans' together, and its warning is about
    // the one at risk
    expect(entries.map(describeEntry)).toEqual([
      {
        id: '0xcbBTC',
        name: 'cbBTC / USDC · 86%',
        supplied: ['cbBTC'],
        borrowed: ['USDC'],
        health: '1.45',
        netApy: '',
        alerts: 1,
      },
      {
        id: '0xWETH',
        name: 'WETH / USDC · 86%',
        supplied: ['WETH'],
        borrowed: ['USDC'],
        health: '3.44',
        netApy: '',
        alerts: 0,
      },
    ]);
    expect(entries.map((entry) => entry.accountId)).toEqual([
      'account',
      'account',
    ]);
    expect(entries.some((entry) => entry.reserves.pairs)).toBe(false);
  });

  it("keeps the warnings on a loan whose Health Factor isn't told", () => {
    const entries = splitPairPositions([
      {
        market: morphoBase,
        reserves: reserves({
          // cbBTC's market is listed no more, and cbETH backs no loan
          pairs: [pair('WETH', health('3.44', 'success')), pair('cbETH')],
          supplied: [
            asset('cbBTC', '0xcbBTC'),
            asset('WETH', '0xWETH'),
            asset('cbETH', '0xcbETH'),
          ],
          borrowed: [asset('USDC', '0xcbBTC'), asset('USDC', '0xWETH')],
        }),
      },
    ]);
    expect(
      entries.map((entry) => [
        entry.market.marketAddress,
        entry.reserves.alerts?.length,
      ]),
    ).toEqual([
      ['0xcbBTC', 1],
      ['0xWETH', 0],
      ['0xcbETH', 0],
    ]);
  });

  it("keeps a lone market's Net APY and warnings, and no Health Factor without a debt", () => {
    expect(
      splitPairPositions([
        {
          market: morphoBase,
          reserves: reserves({
            pairs: [pair('cbBTC')],
            supplied: [asset('cbBTC', '0xcbBTC')],
          }),
        },
      ]).map(describeEntry),
    ).toEqual([
      {
        id: '0xcbBTC',
        name: 'cbBTC / USDC · 86%',
        supplied: ['cbBTC'],
        borrowed: [],
        health: undefined,
        netApy: '-1%',
        alerts: 1,
      },
    ]);
  });

  it('keeps a loan in a market the server lists no more', () => {
    const [entry] = splitPairPositions([
      {
        market: morphoBase,
        reserves: reserves({
          pairs: [],
          supplied: [asset('cbBTC', '0xcbBTC')],
          borrowed: [asset('USDC', '0xcbBTC')],
        }),
      },
    ]);
    expect(describeEntry(entry)).toMatchObject({
      id: '0xcbBTC',
      name: 'Morpho Market',
      supplied: ['cbBTC'],
      borrowed: ['USDC'],
    });
  });

  it.each([
    ['is not split into pairs', { borrowed: [asset('USDC')] }],
    ['holds nothing', { pairs: [pair('cbBTC')] }],
    [
      "doesn't say which market a row is in",
      {
        pairs: [pair('cbBTC')],
        supplied: [asset('cbBTC', '0xcbBTC')],
        borrowed: [asset('USDC')],
      },
    ],
  ])('leaves an entry whole that %s', (_, input) => {
    const entry = { market: morphoBase, reserves: reserves(input) };
    expect(splitPairPositions([entry])).toEqual([entry]);
  });

  it('leaves a market whole whose reserves never arrived', () => {
    const entry = { market: morphoBase };
    expect(splitPairPositions([entry])).toEqual([entry]);
  });
});

describe('findMarketEntry', () => {
  const aave = market('aave', 'evm--1', '0xpool');
  const morphoEthereum = market('morpho-market', 'evm--1', '0xmorpho');
  const entries = [aave, morphoEthereum, morphoBase];

  it("finds a market's own entry, and a Morpho pair's network's", () => {
    expect(findMarketEntry(entries, { ...aave, marketAddress: '0xPOOL' })).toBe(
      aave,
    );
    expect(
      findMarketEntry(entries, { ...morphoBase, marketAddress: '0xcbBTC' }),
    ).toBe(morphoBase);
  });

  it('finds none for an unknown market or before the list is in', () => {
    expect(
      findMarketEntry(entries, { ...aave, marketAddress: '0xother' }),
    ).toBeUndefined();
    expect(
      findMarketEntry(entries, { ...morphoBase, networkId: 'evm--10' }),
    ).toBeUndefined();
    expect(findMarketEntry(undefined, morphoBase)).toBeUndefined();
  });
});
