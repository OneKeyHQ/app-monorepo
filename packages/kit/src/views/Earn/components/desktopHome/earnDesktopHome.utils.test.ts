import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type {
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IEarnPortfolioInvestment,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import {
  buildEarnHomeListRows,
  buildEarnStakeOfferKey,
  buildHoldRows,
  buildLoanOffers,
  buildMarketCard,
  buildNetworkView,
  buildOfferRows,
  buildProtocolShares,
  buildTokenOffers,
  buildValueShares,
  collectLendingOffers,
  collectNetworkOffers,
  collectTileRows,
  computeNetWorth,
  countEarnHomeListNetworks,
  countsAsLoanCollateral,
  deriveLendingSupply,
  dropWrappedTwins,
  filterEarnHomeListRows,
  findPositionDeposit,
  formatLoanPositionNetApy,
  formatSharePercent,
  getAssetSortApr,
  getEarnHomeListCategories,
  getEarnHomeListRowTarget,
  getEarnHomeListState,
  getHoldRowImageUri,
  getHoldRowTarget,
  getLoanAssetType,
  getLoanNetApy,
  isEarnHomeListRowInCategory,
  isHomeSubtotalUpdating,
  isSameLoanAsset,
  parseCompactFiatText,
  pickEarnHomeTrendingRows,
  pickHomeOfferSlot,
  pickLoanPreviewPairs,
  pickTileOffers,
  sortEarnHomeListRows,
  sortEarnRowsByDefault,
  sortLoanPairs,
  sortLoansByRisk,
  sumBorrowedFiat,
  sumEarnHomeDeposits,
  sumPortfolioDeposits,
  sumWalletHoldings,
  summarizeLoanPosition,
  widenAssetAprWithLending,
} from './earnDesktopHome.utils';
import { buildLoanPairs } from './earnDesktopLoans.utils';

import type {
  IEarnDesktopLendingOffer,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

const investment = (
  code: string,
  totalFiatValue: string,
  networkId = 'evm--1',
) =>
  ({
    totalFiatValue,
    protocol: {
      providerDetail: { code, name: code.toUpperCase(), logoURI: '' },
    },
    network: { networkId, name: '', logoURI: '' },
    assets: [],
    airdropAssets: [],
  }) as unknown as IEarnPortfolioInvestment;

// One provider's positions as the portfolio hands them over: merged into one
// investment that keeps the first position's protocol, each asset carrying
// its own request's total
const mergedInvestment = (
  code: string,
  positions: {
    symbol: string;
    fiatValue: string;
    networkId?: string;
    vault?: string;
  }[],
) =>
  ({
    totalFiatValue: positions
      .reduce((sum, item) => sum + Number(item.fiatValue), 0)
      .toString(),
    protocol: {
      symbol: positions[0]?.symbol,
      providerDetail: { code, name: code, logoURI: '' },
    },
    network: {
      networkId: positions[0]?.networkId ?? 'evm--1',
      name: '',
      logoURI: '',
    },
    assets: positions.map((item) => ({
      token: { info: { symbol: item.symbol, logoURI: '' } },
      rewardAssets: [],
      assetsStatus: [],
      metadata: {
        protocol: {
          vault: item.vault,
          providerDetail: { code, name: code, logoURI: '' },
        },
        network: {
          networkId: item.networkId ?? 'evm--1',
          name: '',
          logoURI: '',
        },
        fiatValue: item.fiatValue,
      },
    })),
    airdropAssets: [],
  }) as unknown as IEarnPortfolioInvestment;

const market = (provider: string, networkId: string, name: string) =>
  ({
    provider,
    networkId,
    name,
    logoURI: '',
    marketAddress: `0x${provider}${networkId.length}`,
  }) as unknown as IBorrowMarketItem;

const token = (symbol: string) => ({
  networkId: 'evm--1',
  address: `0x${symbol}`,
  name: symbol,
  symbol,
  decimals: 18,
  logoURI: `${symbol}.png`,
});

const reserves = ({
  borrow,
  supply = [],
  supplied = [],
  borrowed,
}: {
  borrow: {
    symbol: string;
    apy: string;
    total: string;
    canBeBorrowed?: boolean;
    borrowFactor?: string;
  }[];
  supply?: {
    symbol: string;
    apy?: string;
    canBeCollateral: boolean;
    liquidationLtv?: string;
  }[];
  supplied?: { symbol: string; fiatValue: string; apy?: string }[];
  borrowed?: { symbol: string; fiatValue: string; apy: string }[];
}) =>
  ({
    ...(borrowed
      ? {
          borrowed: {
            assets: borrowed.map((item) => ({
              reserveAddress: `Borrowed-${item.symbol}`,
              token: token(item.symbol),
              apyDetail: { apy: item.apy },
              borrowedAmount: { fiatValue: item.fiatValue },
            })),
          },
        }
      : {}),
    borrow: {
      assets: borrow.map((item) => ({
        reserveAddress: `borrow-${item.symbol}`,
        token: token(item.symbol),
        apyDetail: { apy: item.apy },
        totalBorrowed: { text: item.total },
        canBeBorrowed: item.canBeBorrowed,
        borrowFactor: item.borrowFactor,
      })),
    },
    supply: {
      assets: supply.map((item) => ({
        reserveAddress: `supply-${item.symbol}`,
        token: token(item.symbol),
        apyDetail: { apy: item.apy ?? '0' },
        canBeCollateral: item.canBeCollateral,
        liquidationLtv: item.liquidationLtv,
        reserveSize: { text: '$1.00M' },
      })),
    },
    supplied: {
      assets: supplied.map((item) => ({
        reserveAddress: `Supply-${item.symbol}`,
        token: token(item.symbol),
        apyDetail: { apy: item.apy ?? '0' },
        suppliedAmount: { fiatValue: item.fiatValue },
      })),
    },
  }) as unknown as IBorrowReserveItem;

describe('parseCompactFiatText', () => {
  it.each([
    ['$4.18B', 4.18e9],
    ['$565.76K', 565_760],
    ['$167.60M', 167_600_000],
    ['$1,234.5', 1234.5],
    ['$0', 0],
    [undefined, 0],
  ])('reads %s', (text, expected) => {
    expect(parseCompactFiatText(text)).toBeCloseTo(expected);
  });
});

const walletToken = (
  symbol: string,
  key: string,
  extra: Partial<IAccountToken> = {},
): IAccountToken => ({
  $key: key,
  symbol,
  name: symbol,
  address: key,
  decimals: 6,
  isNative: false,
  ...extra,
});

const walletFiat = (
  balanceParsed: string,
  fiatValue: string,
  extra: Partial<ITokenFiat> = {},
): ITokenFiat => ({
  balance: balanceParsed,
  balanceParsed,
  fiatValue,
  price: 1,
  currency: 'usd',
  ...extra,
});

describe('sumWalletHoldings', () => {
  it('adds a token up across networks', () => {
    // The 10-21 test wallet: USDC on Ethereum and on Arbitrum
    const holdings = sumWalletHoldings([
      {
        tokens: [walletToken('USDC', 'eth_usdc'), walletToken('ETH', 'eth')],
        map: {
          eth_usdc: walletFiat('4.025784', '4.02489832752'),
          eth: walletFiat('0.000723', '1.76'),
        },
      },
      {
        tokens: [walletToken('USDC', 'arb_usdc')],
        map: { arb_usdc: walletFiat('385.739546', '385.655454778972') },
      },
    ]);
    expect(holdings.get('usdc')).toEqual({
      amount: '389.76533',
      fiatValueUsd: '389.680353106492',
    });
    expect(holdings.get('eth')).toEqual({
      amount: '0.000723',
      fiatValueUsd: '1.76',
    });
  });

  it('scales a rebase balance, whose value is already scaled', () => {
    const holdings = sumWalletHoldings([
      {
        tokens: [walletToken('TSLAx', 'sol_x')],
        map: { sol_x: walletFiat('2', '900', { balanceMultiplier: '1.5' }) },
      },
    ]);
    expect(holdings.get('tslax')).toEqual({ amount: '3', fiatValueUsd: '900' });
  });

  it('leaves out DeFi positions, shared-balance twins and empty balances', () => {
    const holdings = sumWalletHoldings([
      {
        tokens: [
          walletToken('USDC', 'a', { defiMarked: true }),
          walletToken('USDC', 'b'),
          walletToken('USDC', 'c'),
          walletToken('DAI', 'd'),
          walletToken('USDT', 'missing'),
        ],
        map: {
          a: walletFiat('10', '10'),
          b: walletFiat('5', '5', { sharedBalanceExcludedFromTotal: true }),
          c: walletFiat('1', '1'),
          d: walletFiat('0', '0'),
        },
      },
    ]);
    expect(holdings.get('usdc')).toEqual({ amount: '1', fiatValueUsd: '1' });
    expect(holdings.has('dai')).toBe(false);
    expect(holdings.has('usdt')).toBe(false);
  });

  it('keeps the amount but not a value in another currency', () => {
    const holdings = sumWalletHoldings([
      {
        tokens: [walletToken('EURC', 'e')],
        map: { e: walletFiat('2', '1.8', { currency: 'eur' }) },
      },
    ]);
    expect(holdings.get('eurc')).toEqual({ amount: '2', fiatValueUsd: '0' });
  });
});

describe('buildProtocolShares', () => {
  it('keeps the top three and sums the rest to 100', () => {
    const shares = buildProtocolShares({
      investments: [
        investment('bitway', '53'),
        investment('morpho', '24'),
        investment('spark', '17'),
        investment('lido', '4'),
        investment('pendle', '2'),
      ],
    });
    expect(shares.top.map((item) => [item.key, item.percent])).toEqual([
      ['bitway', 53],
      ['morpho', 24],
      ['spark', 17],
    ]);
    expect(shares.rest).toMatchObject({ count: 2, percent: 6 });
    // The bar's "2 more" names them
    expect(shares.rest?.items.map((item) => [item.key, item.percent])).toEqual([
      ['lido', 4],
      ['pendle', 2],
    ]);
    expect(shares.total).toBe(100);
  });

  it('adds lending supply to its provider', () => {
    const shares = buildProtocolShares({
      investments: [investment('morpho', '10')],
      lendingSupplies: [
        {
          provider: 'aave',
          name: 'Aave',
          fiatValue: 50,
          netValue: 30,
          tokens: [{ symbol: 'ETH' }],
          debtValue: 20,
        },
        { provider: 'Morpho', name: 'Morpho', fiatValue: 10, netValue: 10 },
      ],
    });
    expect(shares.top.map((item) => [item.key, item.value])).toEqual([
      ['aave', 30],
      ['morpho', 20],
    ]);
    // The hover card reads supplied 50, borrowed 20
    expect(shares.top[0]).toMatchObject({
      debtValue: 20,
      tokens: [{ symbol: 'ETH' }],
    });
    expect(shares.rest).toBeUndefined();
  });

  it('is empty without deposits', () => {
    expect(buildProtocolShares({ investments: [] })).toEqual({
      top: [],
      total: 0,
    });
  });

  it('keeps a rest that rounds to nothing', () => {
    const shares = buildProtocolShares({
      investments: [
        investment('bitway', '600'),
        investment('morpho', '300'),
        investment('spark', '99.6'),
        investment('lido', '0.4'),
      ],
    });
    expect(shares.rest).toMatchObject({ count: 1, percent: 0 });
    expect(formatSharePercent(shares.rest?.percent ?? 0)).toBe('<1%');
    expect(formatSharePercent(shares.top[0].percent)).toBe('60%');
  });
});

describe('buildValueShares', () => {
  it('adds up one protocol across networks, keeping its first name', () => {
    const shares = buildValueShares({
      items: [
        { key: 'morpho', name: 'Morpho', value: 40 },
        { key: 'pendle', name: 'Pendle', value: 30 },
        { key: 'morpho', name: 'Morpho Blue', value: 20 },
        { key: 'spark', name: 'Spark', value: 6 },
        { key: 'lido', name: 'Lido', value: 4 },
        { key: 'aave', name: 'Aave', value: 0 },
      ],
    });
    expect(shares.top.map((item) => [item.name, item.percent])).toEqual([
      ['Morpho', 60],
      ['Pendle', 30],
      ['Spark', 6],
    ]);
    expect(shares.rest).toMatchObject({ count: 1, percent: 4 });
  });

  it('keeps what each protocol holds and what is borrowed there', () => {
    const shares = buildValueShares({
      items: [
        {
          key: 'aave',
          name: 'Aave',
          value: 30,
          tokens: [{ symbol: 'USDC' }, { symbol: 'ETH' }],
          debtValue: 20,
        },
        {
          key: 'morpho',
          name: 'Morpho',
          value: 25,
          tokens: [{ symbol: 'USDC' }],
        },
        {
          key: 'aave',
          name: 'Aave',
          value: 10,
          tokens: [{ symbol: 'eth' }, { symbol: 'WBTC' }],
          debtValue: 5,
        },
      ],
    });
    expect(shares.top[0]).toMatchObject({
      key: 'aave',
      value: 40,
      debtValue: 25,
      tokens: [{ symbol: 'USDC' }, { symbol: 'ETH' }, { symbol: 'WBTC' }],
    });
    expect(shares.top[1].debtValue).toBeUndefined();
  });
});

describe('getAssetSortApr', () => {
  it('sorts a range by its top', () => {
    expect(
      getAssetSortApr({
        aprWithoutFee: '14.78',
        minAprInfo: { normal: { text: '14.78% APY' } },
        maxAprInfo: { normal: { text: '15.87% APY' } },
      } as IEarnAvailableAsset),
    ).toBe(15.87);
  });

  it('ignores a maximum when the displayed range is incomplete', () => {
    expect(
      getAssetSortApr({
        aprWithoutFee: '1',
        maxAprInfo: { normal: { text: '10%' } },
        aprInfo: { normal: { text: '2%' } },
      } as IEarnAvailableAsset),
    ).toBe(2);
    expect(
      getAssetSortApr({
        aprWithoutFee: '1',
        rewardUnit: '',
        minAprInfo: { normal: { text: '3%' } },
        maxAprInfo: { normal: { text: '10%' } },
        aprInfo: { normal: { text: '2%' } },
      } as IEarnAvailableAsset),
    ).toBe(2);
  });

  it('uses the displayed deprecated rate before the raw fallback', () => {
    expect(
      getAssetSortApr({
        aprWithoutFee: '1',
        aprInfo: { deprecated: { text: '2.5%' } },
      } as IEarnAvailableAsset),
    ).toBe(2.5);
  });

  it('reads the highlighted rate before the plain one', () => {
    expect(
      getAssetSortApr({
        aprWithoutFee: '4.1',
        aprInfo: {
          highlight: { text: '5.42%' },
          normal: { text: '4.10%' },
        },
      } as IEarnAvailableAsset),
    ).toBe(5.42);
  });

  it('falls back to the rate without fee', () => {
    expect(
      getAssetSortApr({ aprWithoutFee: '3.5' } as IEarnAvailableAsset),
    ).toBe(3.5);
  });
});

describe('portfolio deposits', () => {
  // The test account on 20 Oct: Bitway's USDT and U arrive as one investment
  // whose protocol names USDT only
  const bitway = mergedInvestment('bitway', [
    { symbol: 'USDT', fiatValue: '58.71', vault: '0xvault' },
    { symbol: 'U', fiatValue: '7.07' },
  ]);

  it('credits each token its own deposit', () => {
    const { byToken } = sumPortfolioDeposits([bitway]);
    expect(byToken.get('usdt')).toBeCloseTo(58.71);
    expect(byToken.get('u')).toBeCloseTo(7.07);
  });

  it('finds the offer that holds a deposit', () => {
    const deposits = sumPortfolioDeposits([bitway]);
    const usdt = { provider: 'Bitway', networkId: 'evm--1', symbol: 'USDT' };
    expect(
      findPositionDeposit(deposits, { ...usdt, vault: '0xVAULT' }),
    ).toBeCloseTo(58.71);
    // An offer without a vault takes the token's deposit at that provider
    expect(findPositionDeposit(deposits, usdt)).toBeCloseTo(58.71);
    // A position without a vault matches an offer that has one
    expect(
      findPositionDeposit(deposits, {
        ...usdt,
        symbol: 'U',
        vault: '0xother',
      }),
    ).toBeCloseTo(7.07);
    // Two different vaults never match
    expect(
      findPositionDeposit(deposits, { ...usdt, vault: '0xother' }),
    ).toBeUndefined();
    expect(
      findPositionDeposit(deposits, { ...usdt, networkId: 'evm--56' }),
    ).toBeUndefined();
  });
});

describe('pickTileOffers', () => {
  it('gives each empty tile its own offer', () => {
    expect(
      pickTileOffers({
        rewardsEmpty: true,
        withdrawalsEmpty: true,
        loansEmpty: false,
        walletEmpty: true,
        poolsAvailable: false,
      }),
    ).toEqual({
      rewards: 'trending',
      withdrawals: 'fixedIncome',
      loans: undefined,
      wallet: 'borrow',
    });
  });

  it('shows Pools on the wallet tile once Pools ships', () => {
    expect(
      pickTileOffers({
        rewardsEmpty: false,
        withdrawalsEmpty: false,
        loansEmpty: false,
        walletEmpty: true,
        poolsAvailable: true,
      }).wallet,
    ).toBe('pools');
  });

  it('leaves the wallet tile without an offer when every offer is in use', () => {
    expect(
      pickTileOffers({
        rewardsEmpty: true,
        withdrawalsEmpty: true,
        loansEmpty: true,
        walletEmpty: true,
        poolsAvailable: false,
      }).wallet,
    ).toBeUndefined();
  });
});

describe('buildMarketCard', () => {
  it('ranks by amount borrowed and lists collateral once', () => {
    const card = buildMarketCard({
      market: market('aave', 'evm--42161', 'Aave Arbitrum Market'),
      reserves: reserves({
        borrow: [
          { symbol: 'WBTC', apy: '0.73', total: '$11.68M' },
          { symbol: 'ETH', apy: '1.97', total: '$133.36M' },
          { symbol: 'USDC', apy: '3.42', total: '$167.60M' },
          { symbol: 'USDT', apy: '4.19', total: '$39.11M' },
          {
            symbol: 'GHO',
            apy: '3.54',
            total: '$565.76K',
            canBeBorrowed: false,
          },
        ],
        supply: [
          { symbol: 'WBTC', canBeCollateral: true, liquidationLtv: '78' },
          { symbol: 'ETH', canBeCollateral: true, liquidationLtv: '84' },
          { symbol: 'ETH', canBeCollateral: true, liquidationLtv: '84' },
          { symbol: 'GHO', canBeCollateral: false },
          { symbol: 'USDe', canBeCollateral: true, liquidationLtv: '0' },
        ],
      }),
    });
    expect(card.label).toBe('Aave Arbitrum');
    expect(card.topBorrow.map((row) => row.symbol)).toEqual([
      'USDC',
      'ETH',
      'USDT',
    ]);
    expect(card.moreCount).toBe(1);
    expect(card.collateral.map((item) => item.symbol)).toEqual(['WBTC', 'ETH']);
  });

  it('is empty before the reserves load', () => {
    const card = buildMarketCard({
      market: market('kamino', 'sol--101', 'Kamino Main Market'),
    });
    expect(card.topBorrow).toEqual([]);
    expect(card.moreCount).toBe(0);
    expect(card.collateral).toEqual([]);
  });
});

describe('buildLoanOffers', () => {
  it('ranks the most borrowed assets, each where supplying pays most', () => {
    const offers = buildLoanOffers([
      {
        market: market('aave', 'evm--1', 'Aave Core Instance'),
        reserves: reserves({
          borrow: [
            { symbol: 'ETH', apy: '1.96', total: '$4.18B' },
            { symbol: 'USDC', apy: '4.59', total: '$2.24B' },
          ],
          supply: [
            { symbol: 'ETH', apy: '1.3', canBeCollateral: true },
            { symbol: 'USDC', apy: '3.87', canBeCollateral: true },
          ],
        }),
      },
      {
        market: market('aave', 'evm--42161', 'Aave Arbitrum Market'),
        reserves: reserves({
          borrow: [{ symbol: 'USDC', apy: '3.42', total: '$167.60M' }],
          supply: [{ symbol: 'USDC', apy: '2.49', canBeCollateral: true }],
        }),
      },
      {
        market: market('kamino', 'sol--101', 'Main Market'),
        reserves: reserves({
          borrow: [{ symbol: 'USDC', apy: '5.89', total: '$123.14M' }],
          supply: [{ symbol: 'USDC', apy: '4.33', canBeCollateral: true }],
        }),
      },
    ]);
    // The supply rate, not the borrow rate, and Kamino pays most for USDC
    expect(
      offers.map((offer) => [offer.symbol, offer.market.networkId, offer.apy]),
    ).toEqual([
      ['ETH', 'evm--1', '1.3'],
      ['USDC', 'sol--101', '4.33'],
    ]);
  });

  it('leaves out an asset no market pays to supply', () => {
    expect(
      buildLoanOffers([
        {
          market: market('aave', 'evm--1', 'Aave Core Instance'),
          reserves: reserves({
            borrow: [
              { symbol: 'GHO', apy: '5.2', total: '$300.00M' },
              { symbol: 'USDT', apy: '4.34', total: '$2.49B' },
            ],
            supply: [
              { symbol: 'GHO', apy: '0', canBeCollateral: false },
              { symbol: 'USDT', apy: '3.38', canBeCollateral: true },
            ],
          }),
        },
      ]).map((offer) => offer.symbol),
    ).toEqual(['USDT']);
  });
});

describe('collectLendingOffers', () => {
  it('groups supply by symbol with the deposited amount', () => {
    const core = market('aave', 'evm--1', 'Aave Core Instance');
    const offers = collectLendingOffers({
      markets: [
        {
          market: core,
          reserves: reserves({
            borrow: [],
            supply: [{ symbol: 'USDC', apy: '3.86', canBeCollateral: true }],
          }),
        },
      ],
      supplied: new Map([
        [`aave:evm--1:${core.marketAddress}:supply-usdc`, 2.9],
      ]),
    });
    const usdc = offers.get('usdc');
    expect(usdc?.map((offer) => [offer.marketLabel, offer.apy])).toEqual([
      ['Aave Core', '3.86'],
    ]);
    expect(usdc?.[0].tvlText).toBe('$1.00M');
    expect(usdc?.[0].depositedFiatValue).toBe(2.9);
  });
});

describe('loan totals', () => {
  const entries = [
    {
      market: market('aave', 'evm--1', 'Aave Core Instance'),
      reserves: reserves({
        borrow: [],
        borrowed: [
          { symbol: 'USDC', fiatValue: '365', apy: '10%' },
          { symbol: 'ETH', fiatValue: '730', apy: '2.5' },
        ],
      }),
    },
    { market: market('kamino', 'sol--101', 'Kamino Main Market') },
  ];

  it('sums what every loan owes', () => {
    expect(sumBorrowedFiat(entries).toNumber()).toBe(1095);
  });

  it('is zero without loans', () => {
    expect(sumBorrowedFiat([]).toNumber()).toBe(0);
  });

  it('nets the loans out of net worth', () => {
    expect(
      computeNetWorth({
        depositsFiatValue: '135.6',
        lendingTotal: 10.9,
        borrowedTotal: sumBorrowedFiat(entries),
      }),
    ).toBe('-948.5');
    expect(
      computeNetWorth({
        depositsFiatValue: undefined,
        lendingTotal: 0,
        borrowedTotal: sumBorrowedFiat([]),
      }),
    ).toBe('0');
  });
});

describe("a position's collateral", () => {
  type ISuppliedAsset = Parameters<typeof countsAsLoanCollateral>[0];
  // Aave Arbitrum as the server read it (11-05): USDC switched on though it
  // can't be switched on again (LTV 0 there), USDT and ARB switched off
  const position = {
    supplied: {
      assets: (
        [
          ['USDC', '10.04', true, false],
          ['USDT', '2.01', false, false],
          ['ARB', '0.17', false, false],
        ] as const
      ).map(([symbol, fiatValue, usageAsCollateral, canBeCollateral]) => ({
        reserveAddress: `Supply-${symbol}`,
        token: token(symbol),
        suppliedAmount: { fiatValue },
        usageAsCollateral,
        canBeCollateral,
      })),
    },
    borrowed: {
      assets: [
        {
          reserveAddress: 'Borrowed-ETH',
          token: token('ETH'),
          borrowedAmount: { fiatValue: '5.70' },
        },
      ],
    },
  } as unknown as IBorrowReserveItem;

  it("counts an asset switched on, as the market's health factor does", () => {
    const summary = summarizeLoanPosition(position);
    expect(summary.collateralValue).toBeCloseTo(10.04, 10);
    expect(summary.collateralAssets.map((asset) => asset.symbol)).toEqual([
      'USDC',
    ]);
    expect(summary.debtValue).toBeCloseTo(5.7, 10);
  });

  it("goes by whether an asset can back a loan where the switch isn't given", () => {
    const asset = (fields: Partial<ISuppliedAsset>) =>
      ({ ...fields }) as ISuppliedAsset;
    expect(countsAsLoanCollateral(asset({ canBeCollateral: true }))).toBe(true);
    expect(countsAsLoanCollateral(asset({ canBeCollateral: false }))).toBe(
      false,
    );
    expect(countsAsLoanCollateral(asset({}))).toBe(true);
    expect(
      countsAsLoanCollateral(
        asset({ usageAsCollateral: false, canBeCollateral: true }),
      ),
    ).toBe(false);
  });
});

describe("a loan position's Net APY", () => {
  const position = (
    supplied: [fiatValue: string, apy: string][],
    borrowed: [fiatValue: string, apy: string][],
    serverNetApy?: string,
  ) =>
    ({
      overview: serverNetApy ? { netApy: { text: serverNetApy } } : undefined,
      supplied: {
        assets: supplied.map(([fiatValue, apy]) => ({
          suppliedAmount: { fiatValue },
          apyDetail: { apy },
        })),
      },
      borrowed: {
        assets: borrowed.map(([fiatValue, apy]) => ({
          borrowedAmount: { fiatValue },
          apyDetail: { apy },
        })),
      },
    }) as unknown as IBorrowReserveItem;

  it("nets every supply's interest against every loan's, over what the position is worth", () => {
    // 1,000 at 3% less 400 at 5%, over the 600 it is worth
    expect(
      formatLoanPositionNetApy(position([['1000', '3']], [['400', '5']])),
    ).toBe('1.67%');
    // 1,000 at 1% less 400 at 6.5%
    expect(
      formatLoanPositionNetApy(position([['1000', '1']], [['400', '6.5']])),
    ).toBe('-2.67%');
  });

  it("takes the server's figure where the position is worth nothing, and none for a dash", () => {
    expect(
      formatLoanPositionNetApy(position([], [['400', '5']], '-3.10%')),
    ).toBe('-3.10%');
    expect(
      formatLoanPositionNetApy(position([], [['400', '5']], '-')),
    ).toBeUndefined();
    expect(formatLoanPositionNetApy(undefined)).toBeUndefined();
  });
});

describe('sortLoansByRisk', () => {
  const loan = (name: string, factor?: string) => ({
    name,
    healthFactor: factor
      ? ({ healthFactor: { text: { text: factor } } } as IBorrowHealthFactor)
      : undefined,
  });

  it('puts a loan without a figure after those at risk, before the healthy ones', () => {
    expect(
      sortLoansByRisk([
        loan('healthy', '1.62'),
        loan('unread'),
        loan('healthiest', '3.4'),
        loan('moderate', '1.32'),
        loan('high risk', '1.08'),
      ]).map(({ name }) => name),
    ).toEqual(['high risk', 'moderate', 'unread', 'healthy', 'healthiest']);
  });

  it.each([
    ['the healthy one', [loan('healthy', '1.50'), loan('unread')]],
    ['the one without a figure', [loan('unread'), loan('healthy', '1.50')]],
  ])(
    'puts a loan without a figure before one at exactly 1.50, %s read first',
    (_, loans) => {
      expect(sortLoansByRisk(loans).map(({ name }) => name)).toEqual([
        'unread',
        'healthy',
      ]);
    },
  );
});

describe('deriveLendingSupply', () => {
  const core = market('aave', 'evm--1', 'Aave Core Instance');
  const kamino = market('kamino', 'sol--101', 'Kamino Main Market');
  const entries = [
    {
      market: core,
      reserves: reserves({
        borrow: [],
        supplied: [
          { symbol: 'cbBTC', fiatValue: '3.00' },
          { symbol: 'USDC', fiatValue: '2.90', apy: '3.65' },
        ],
      }),
    },
    {
      market: kamino,
      reserves: reserves({
        borrow: [],
        supplied: [
          { symbol: 'USDC', fiatValue: '5' },
          { symbol: 'SOL', fiatValue: '4', apy: '7.3' },
        ],
      }),
    },
  ];

  it('sums supply per market and keys it by reserve', () => {
    const result = deriveLendingSupply({ entries, investments: [] });
    expect(result.lendingTotal).toBeCloseTo(14.9);
    expect(result.lendingSupplies.map((item) => item.name)).toEqual([
      'Aave',
      'Kamino',
    ]);
    expect(
      result.supplied.get(`aave:evm--1:${core.marketAddress}:supply-usdc`),
    ).toBe(2.9);
  });

  it("splits a market's supply net of what it borrows there", () => {
    const withLoan = [
      {
        market: core,
        reserves: {
          ...reserves({
            borrow: [],
            supplied: [{ symbol: 'ETH', fiatValue: '2.84' }],
          }),
          borrowed: {
            assets: [{ borrowedAmount: { fiatValue: '1.49' } }],
          },
        } as unknown as IBorrowReserveItem,
      },
    ];
    const [aave] = deriveLendingSupply({
      entries: withLoan,
      investments: [],
    }).lendingSupplies;
    // Net Worth subtracts the loan apart; the split shows what is left
    expect(aave.fiatValue).toBeCloseTo(2.84);
    expect(aave.netValue).toBeCloseTo(1.35);
  });

  it('estimates a day of what the supply earns', () => {
    const result = deriveLendingSupply({ entries, investments: [] });
    // 2.90 at 3.65% and 4 at 7.3%, for a day
    expect(result.interest24h).toBeCloseTo(
      (2.9 * 0.0365 + 4 * 0.073) / 365,
      10,
    );
  });

  it('skips only the token the Earn portfolio already reports', () => {
    // Kamino USDC has a staking config, so the portfolio holds it; the SOL
    // supplied in the same market still counts, as its loans would
    const result = deriveLendingSupply({
      entries,
      investments: [
        mergedInvestment('kamino', [
          { symbol: 'USDC', fiatValue: '5', networkId: 'sol--101' },
        ]),
      ],
    });
    expect(
      result.lendingSupplies.map((item) => [item.name, item.fiatValue]),
    ).toEqual([
      ['Aave', 5.9],
      ['Kamino', 4],
    ]);
    expect(result.lendingTotal).toBeCloseTo(9.9);
    expect(
      result.supplied.has(
        `kamino:sol--101:${kamino.marketAddress}:supply-usdc`,
      ),
    ).toBe(false);
  });
});

describe('collectTileRows', () => {
  // Shaped like the test account's live rows (20 Oct): principal ready to
  // claim under rewardAssets, pending rewards under assetsStatus, classified
  // airdrop rows, and Lista's unclassified Check row
  const claim = (type = 'claim') => ({
    type,
    disabled: false,
    text: { text: 'Claim' },
  });
  const meta = (code: string, networkId = 'evm--56') => ({
    protocol: { providerDetail: { code, name: code, logoURI: '' } },
    network: { networkId, name: '', logoURI: '' },
  });
  const portfolioAsset = (
    code: string,
    symbol: string,
    rewardAssets: object[],
    assetsStatus: object[],
  ) => ({
    token: { info: { symbol, logoURI: `${symbol}.png` } },
    rewardAssets,
    assetsStatus,
    metadata: meta(code),
  });
  const airdrop = (code: string, symbol: string, rows: object[]) => ({
    token: { info: { symbol, logoURI: `${symbol}.png` } },
    airdropAssets: rows,
    metadata: meta(code),
  });
  const investments = [
    {
      assets: [
        portfolioAsset(
          'bitway',
          'USDT',
          [
            {
              kind: 'claimablePrincipal',
              amount: '2',
              fiatValue: '2.00',
              title: { text: '2 USDT' },
              button: claim('claimOrder'),
            },
          ],
          [
            {
              kind: 'active',
              amount: '56.61',
              fiatValue: '56.57',
              title: { text: '' },
            },
            {
              kind: 'pendingReward',
              amount: '0.0954',
              fiatValue: '0.0953',
              title: { text: '' },
            },
          ],
        ),
        portfolioAsset(
          'bitway',
          'U',
          [
            {
              kind: 'claimablePrincipal',
              amount: '3.0079',
              fiatValue: '3.01',
              title: { text: '' },
              button: claim('claimOrder'),
            },
          ],
          [
            {
              kind: 'unstaking',
              amount: '1',
              fiatValue: '1.00',
              title: { text: '' },
            },
            {
              kind: 'pendingReward',
              amount: '0.002116',
              fiatValue: '0.0021',
              title: { text: '' },
            },
          ],
        ),
      ],
      airdropAssets: [],
    },
    {
      assets: [],
      airdropAssets: [
        airdrop('morpho', 'KAT', [
          {
            kind: 'reward',
            amount: '17.07',
            fiatValue: '0.069',
            title: { text: '' },
            button: claim('claimAirdrop'),
          },
          {
            kind: 'pendingReward',
            amount: '0.0779',
            fiatValue: '0.0003',
            title: { text: '' },
          },
        ]),
        airdrop('pendle', 'USDe', [
          {
            kind: 'claimablePrincipal',
            amount: '0.2502',
            fiatValue: '0.25',
            title: { text: '' },
            button: claim(),
          },
        ]),
        airdrop('lista', 'LISTA', [
          {
            key: 'listaTokenReward',
            title: { text: '0 LISTA' },
            button: {
              type: 'listaCheck',
              disabled: false,
              text: { text: 'Check' },
            },
          },
          {
            key: 'listaTokenReward',
            kind: 'pendingReward',
            amount: '0',
            fiatValue: '0',
            title: { text: '0 LISTA' },
          },
        ]),
      ],
    },
  ] as unknown as IEarnPortfolioInvestment[];

  it('files every row by its kind', () => {
    const { rewards, withdrawals } = collectTileRows(investments);
    expect(
      rewards.rows.map((row) => [row.symbol, row.amount, row.isPending]),
    ).toEqual([
      ['KAT', '17.07', false],
      ['USDT', '0.0954', true],
      ['U', '0.002116', true],
      ['KAT', '0.0779', true],
    ]);
    expect(rewards.totalFiatValue).toBeCloseTo(0.1667);
    expect(withdrawals.rows.map((row) => [row.symbol, row.kind])).toEqual([
      ['U', 'claimablePrincipal'],
      ['USDT', 'claimablePrincipal'],
      ['USDe', 'claimablePrincipal'],
      ['U', 'unstaking'],
    ]);
    expect(withdrawals.totalFiatValue).toBeCloseTo(6.26);
  });

  it('does not offer a claim when a reward has no button', () => {
    const sampleInvestment = investments[0];
    const asset = sampleInvestment.assets[0];
    const reward = asset.rewardAssets[0];
    const { rewards, withdrawals } = collectTileRows([
      {
        ...sampleInvestment,
        assets: [
          {
            ...asset,
            rewardAssets: [
              { ...reward, kind: 'reward', amount: '3', button: undefined },
              { ...reward, kind: 'reward', amount: '4' },
              {
                ...reward,
                kind: 'claimablePrincipal',
                amount: '5',
                button: undefined,
              },
              {
                ...reward,
                kind: 'pendingReward',
                amount: '0',
                button: undefined,
              },
              { ...reward, kind: undefined, amount: '6', button: undefined },
            ],
            assetsStatus: [],
          },
        ],
        airdropAssets: [],
      },
    ]);

    const pending = rewards.rows.find((row) => row.amount === '3');
    const claimable = rewards.rows.find((row) => row.amount === '4');
    expect(pending?.isPending).toBe(true);
    expect(pending?.action).toBeUndefined();
    expect(claimable?.action?.reward.button).toBe(reward.button);
    expect(rewards.rows.map((row) => row.amount).toSorted()).toEqual([
      '3',
      '4',
    ]);
    expect(withdrawals.rows).toHaveLength(1);
    expect(withdrawals.rows[0].amount).toBe('5');
    expect(withdrawals.rows[0].action).toBeUndefined();
  });

  it('keeps the claim on claimable rows only', () => {
    const { rewards, withdrawals } = collectTileRows(investments);
    expect(rewards.rows[0].action?.source).toBe('airdrop');
    expect(rewards.rows[1].action).toBeUndefined();
    expect(withdrawals.rows[0].action?.source).toBe('asset');
    expect(withdrawals.rows[3].action).toBeUndefined();
  });
});

const protocol = (
  provider: string,
  networkId: string,
  apr: string,
  extra: Partial<IStakeProtocolListItem> = {},
) =>
  ({
    provider: {
      name: provider,
      vault: `${provider}-vault`,
      aprWithoutFee: apr,
    },
    network: { networkId, name: networkId, logoURI: '' },
    isEarning: false,
    ...extra,
  }) as unknown as IStakeProtocolListItem;
const lending = (provider: string, networkId: string, apy: string) =>
  ({
    key: `${provider}:${networkId}:usdc`,
    market: market(provider, networkId, provider),
    marketLabel: provider,
    reserveAddress: 'usdc',
    symbol: 'USDC',
    logoURI: '',
    apy,
  }) as IEarnDesktopLendingOffer;

describe('buildOfferRows', () => {
  const asset = (symbol: string, networkIds: string[]) =>
    ({
      symbol,
      name: symbol,
      logoURI: '',
      protocols: networkIds.map((networkId) => ({
        networkId,
        provider: 'x',
      })),
    }) as unknown as IEarnAvailableAsset;
  const withTvl = (
    item: IStakeProtocolListItem,
    tvl: string,
    extra: Record<string, unknown> = {},
  ) =>
    ({
      ...item,
      provider: { ...item.provider, tvl, ...extra },
    }) as unknown as IStakeProtocolListItem;

  it('makes a row per network with the TVL of the offers there', () => {
    const rows = buildOfferRows({
      assets: [asset('USDT', ['evm--1', 'evm--56'])],
      protocolsBySymbol: new Map([
        [
          'usdt',
          [
            withTvl(protocol('spark', 'evm--1', '6.07'), '$664.54M'),
            withTvl(protocol('morpho', 'evm--1', '2.12'), '$5.46M'),
            withTvl(protocol('bitway', 'evm--56', '7.5'), '$1.50M'),
          ],
        ],
      ]),
      lendingOffers: new Map(),
      isFixedRate: false,
    });
    expect(
      rows.map((row) => [row.networkId, row.offers[0].apr, row.tvl]),
    ).toEqual([
      ['evm--1', 6.07, 670_000_000],
      ['evm--56', 7.5, 1_500_000],
    ]);
  });

  it('counts withdraw-only protocols for neither rate nor TVL', () => {
    const [row] = buildOfferRows({
      assets: [asset('ETH', ['evm--1'])],
      protocolsBySymbol: new Map([
        [
          'eth',
          [
            withTvl(protocol('lido', 'evm--1', '2.9'), '$24.09B', {
              group: 'withdrawOnly',
            }),
            withTvl(protocol('everstake', 'evm--1', '2.57'), '$1.26B'),
          ],
        ],
      ]),
      lendingOffers: new Map(),
      isFixedRate: false,
    });
    expect([row.offers[0].apr, row.tvl]).toEqual([2.57, 1_260_000_000]);
  });

  it('keeps fixed-rate offers for Fixed Income alone', () => {
    const protocols = new Map([
      [
        'usde',
        [
          withTvl(protocol('ethena', 'evm--1', '4.28'), '$1.52M'),
          withTvl(protocol('pendle', 'evm--1', '9.1'), '$40.00M'),
        ],
      ],
    ]);
    const rate = (isFixedRate: boolean) =>
      buildOfferRows({
        assets: [asset('USDe', ['evm--1'])],
        protocolsBySymbol: protocols,
        lendingOffers: new Map(),
        isFixedRate,
      }).map((row) => row.offers.map((offer) => offer.apr));
    expect(rate(false)).toEqual([[4.28]]);
    expect(rate(true)).toEqual([[9.1]]);
  });

  it('adds lending rates but not their reserves to the TVL', () => {
    const [row] = buildOfferRows({
      assets: [asset('USDC', ['evm--1'])],
      protocolsBySymbol: new Map([
        ['usdc', [withTvl(protocol('spark', 'evm--1', '3.1'), '$300.00M')]],
      ]),
      lendingOffers: new Map([
        ['usdc', [{ ...lending('aave', 'evm--1', '3.87'), tvlText: '$3.00B' }]],
      ]),
      isFixedRate: false,
    });
    expect([row.offers[0].kind, row.offers[0].apr, row.tvl]).toEqual([
      'lending',
      3.87,
      300_000_000,
    ]);
  });
});

describe('collectNetworkOffers', () => {
  const redeemOnly = { aprInfo: { button: { type: 'redeem' } } };

  it('lists the offers on the given network, the best rate first', () => {
    // USDC on Ethereum, as the 10-21 test wallet holds it
    const offers = collectNetworkOffers({
      networkId: 'evm--1',
      protocols: [
        protocol('morpho', 'evm--1', '3.82'),
        protocol('morpho', 'evm--8453', '6.3'),
        protocol('spark', 'evm--1', '5.42'),
      ],
      lendingOffers: [
        lending('aave', 'evm--42161', '2.37'),
        lending('aave', 'evm--1', '3.85'),
      ],
    });
    expect(offers.map((offer) => [offer.kind, offer.key, offer.apr])).toEqual([
      ['protocol', 'evm--1-spark-spark-vault', 5.42],
      ['lending', 'aave:evm--1:usdc', 3.85],
      ['protocol', 'evm--1-morpho-morpho-vault', 3.82],
    ]);
  });

  it('leaves out redeem-only offers and rates of 0 or below', () => {
    const offers = collectNetworkOffers({
      networkId: 'evm--1',
      protocols: [
        protocol('spark', 'evm--1', '5.42'),
        protocol('morpho', 'evm--1', '6.1', redeemOnly),
        protocol('bitway', 'evm--1', '0'),
        protocol('falcon', 'evm--1', '-0.4'),
      ],
      lendingOffers: [lending('aave', 'evm--1', '0.00')],
    });
    expect(offers.map((offer) => offer.key)).toEqual([
      'evm--1-spark-spark-vault',
    ]);
  });

  it('lists a lending market the protocol list carries only once', () => {
    // Kamino USDC has a staking config, so the list carries the market
    expect(
      collectNetworkOffers({
        networkId: 'sol--101',
        protocols: [protocol('Kamino', 'sol--101', '4.58')],
        lendingOffers: [lending('kamino', 'sol--101', '6.10')],
      }).map((offer) => [offer.kind, offer.apr]),
    ).toEqual([['protocol', 4.58]]);
    // normalizeToEarnProvider reads the list's "staked" as Lista
    expect(
      collectNetworkOffers({
        networkId: 'evm--56',
        protocols: [protocol('staked', 'evm--56', '2.1')],
        lendingOffers: [lending('lista', 'evm--56', '3.4')],
      }).map((offer) => offer.kind),
    ).toEqual(['protocol']);
  });

  it('keeps a lending market whose protocol entry is left out', () => {
    const kamino = lending('kamino', 'sol--101', '6.10');
    expect(
      collectNetworkOffers({
        networkId: 'sol--101',
        protocols: [protocol('kamino', 'sol--101', '0')],
        lendingOffers: [kamino],
      }).map((offer) => [offer.kind, offer.apr]),
    ).toEqual([['lending', 6.1]]);
    expect(
      collectNetworkOffers({
        networkId: 'sol--101',
        protocols: [protocol('kamino', 'sol--101', '4.58', redeemOnly)],
        lendingOffers: [kamino],
      }).map((offer) => [offer.kind, offer.apr]),
    ).toEqual([['lending', 6.1]]);
    // The same provider on another network doesn't hide it either
    expect(
      collectNetworkOffers({
        networkId: 'evm--1',
        protocols: [protocol('aave', 'evm--42161', '2.9')],
        lendingOffers: [lending('aave', 'evm--1', '3.85')],
      }).map((offer) => [offer.kind, offer.apr]),
    ).toEqual([['lending', 3.85]]);
  });

  it.each([
    ['Pendle', undefined, true],
    ['Pendle', null, true],
    ['pendle', 'simpleEarn', false],
    ['Pendle', 'staking', true],
    ['Falcon', ' fixedRate ', true],
    ['Ethena', undefined, false],
  ] as const)(
    'reads %s with category %p as fixed rate: %p',
    (provider, category, isFixedRate) => {
      const item = protocol(provider, 'evm--1', '7.85');
      const [offer] = collectNetworkOffers({
        networkId: 'evm--1',
        protocols: [{ ...item, provider: { ...item.provider, category } }],
        lendingOffers: [],
      });
      expect(offer.isFixedRate).toBe(isFixedRate);
    },
  );

  it('keys each offer by where it deposits', () => {
    // USDe on Ethereum: a Pendle market, an offer without a vault, and Aave
    const core = market('aave', 'evm--1', 'Aave Core Instance');
    const ethena = protocol('ethena', 'evm--1', '4.8');
    const offers = collectNetworkOffers({
      networkId: 'evm--1',
      protocols: [
        protocol('pendle', 'evm--1', '7.85'),
        { ...ethena, provider: { ...ethena.provider, vault: undefined } },
      ],
      lendingOffers:
        collectLendingOffers({
          markets: [
            {
              market: core,
              reserves: reserves({
                borrow: [],
                supply: [{ symbol: 'USDe', apy: '2.9', canBeCollateral: true }],
              }),
            },
          ],
        }).get('usde') ?? [],
    });
    expect(offers.map((offer) => [offer.key, offer.isFixedRate])).toEqual([
      ['evm--1-pendle-pendle-vault', true],
      ['evm--1-ethena-', false],
      [`aave:evm--1:${core.marketAddress}:supply-USDe`, false],
    ]);
  });
});

// VAULT-07: the vault page opens the Earn window on the key the window's own
// offers carry
describe('buildEarnStakeOfferKey', () => {
  it('keys a protocol offer as the Earn window and the token rows do', () => {
    const item = protocol('Morpho', 'evm--1', '3.82');
    const key = buildEarnStakeOfferKey({
      networkId: 'evm--1',
      providerName: item.provider.name,
      vault: item.provider.vault,
    });
    expect(key).toBe('evm--1-Morpho-Morpho-vault');
    expect(
      collectNetworkOffers({
        networkId: 'evm--1',
        protocols: [item],
        lendingOffers: [],
      }).map((offer) => offer.key),
    ).toEqual([key]);
    expect(
      buildTokenOffers({
        protocols: [item],
        lendingOffers: [],
        isFixedRate: false,
      }).map((offer) => offer.key),
    ).toEqual([key]);
  });

  it('leaves the vault part empty for a provider without one', () => {
    expect(
      buildEarnStakeOfferKey({ networkId: 'evm--1', providerName: 'lido' }),
    ).toBe('evm--1-lido-');
  });
});

describe('buildHoldRows', () => {
  const earnAsset = (symbol: string) =>
    ({
      symbol,
      name: symbol,
      logoURI: '',
      protocols: [],
    }) as unknown as IEarnAvailableAsset;

  // The 10-21 test wallet: USDC on Arbitrum, Ethereum and Avalanche
  const usdcGroups: IEarnDesktopWalletNetworkGroup[] = [
    {
      accountId: 'a',
      networkId: 'evm--1',
      tokens: [walletToken('USDC', 'eth_usdc', { logoURI: 'eth.png' })],
      map: { eth_usdc: walletFiat('4.025784', '4.02') },
    },
    {
      accountId: 'b',
      networkId: 'evm--42161',
      tokens: [walletToken('USDC', 'arb_usdc', { logoURI: 'arb.png' })],
      map: { arb_usdc: walletFiat('355.739591', '355.53') },
    },
    {
      accountId: 'c',
      networkId: 'evm--43114',
      tokens: [walletToken('USDC', 'avax_usdc')],
      map: { avax_usdc: walletFiat('105.4', '105.34') },
    },
  ];
  const usdcProtocols = new Map([
    [
      'usdc',
      [
        protocol('spark', 'evm--1', '5.42'),
        protocol('morpho', 'evm--1', '3.82'),
        protocol('kamino', 'sol--101', '6.1'),
      ],
    ],
  ]);
  const usdcLending = new Map([
    [
      'usdc',
      [
        lending('aave', 'evm--42161', '2.37'),
        lending('aave', 'evm--1', '3.85'),
      ],
    ],
  ]);

  it('keeps a lending-only holding read-only while the public market refreshes', () => {
    const inputs = {
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: new Map(),
      lendingOffers: usdcLending,
    };
    const [current] = buildHoldRows(inputs);
    const [retained] = buildHoldRows({
      ...inputs,
      lendingOffers: new Map(),
      retainedLendingOffers: usdcLending,
    });
    expect(retained).toEqual({ ...current, offersUnavailable: true });
    const [healthy] = buildHoldRows({
      ...inputs,
      protocolsBySymbol: usdcProtocols,
      lendingOffers: new Map(),
      retainedLendingOffers: usdcLending,
    });
    expect(healthy.offersUnavailable).toBeUndefined();
    expect(healthy.offers.every((offer) => offer.kind === 'protocol')).toBe(
      true,
    );
    expect(buildHoldRows({ ...inputs, lendingOffers: new Map() })).toEqual([]);
  });

  it('keeps the aggregate USDC logo as wallet balances arrive on other networks', () => {
    const ethGroup = {
      ...usdcGroups[0],
      map: { eth_usdc: walletFiat('24', '24') },
    };
    const asset = { ...earnAsset('USDC'), logoURI: 'catalog-usdc.png' };
    const inputs = {
      assets: [asset],
      protocolsBySymbol: usdcProtocols,
      lendingOffers: usdcLending,
    };
    const [cached] = buildHoldRows({ ...inputs, groups: [ethGroup] });
    const [fresh] = buildHoldRows({
      ...inputs,
      groups: [ethGroup, ...usdcGroups.slice(1)],
    });
    expect([cached, fresh].map((row) => row.token.logoURI)).toEqual([
      'eth.png',
      'arb.png',
    ]);
    expect([cached, fresh].map((row) => getHoldRowImageUri(row))).toEqual([
      'catalog-usdc.png',
      'catalog-usdc.png',
    ]);
    expect(getHoldRowImageUri({ ...fresh, asset: earnAsset('USDC') })).toBe(
      'arb.png',
    );
  });

  it('lists a token once, added up over the networks it sits on', () => {
    const rows = buildHoldRows({
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: usdcProtocols,
      lendingOffers: usdcLending,
    });
    expect(rows).toHaveLength(1);
    const [usdc] = rows;
    expect(usdc.key).toBe('usdc');
    // Avalanche pays nothing but its USDC counts: Earn bridges it
    expect(usdc.amount).toBe('465.165375');
    expect(usdc.fiatValueUsd).toBe('464.89');
    // The networks it sits on, the most valuable first
    expect(usdc.networkIds).toEqual(['evm--42161', 'evm--43114', 'evm--1']);
    // The token as listed where the wallet holds the most of it
    expect(usdc.token.logoURI).toBe('arb.png');
    // Every network's offers, the best rate first
    expect(usdc.offers.map((offer) => offer.apr)).toEqual([
      6.1, 5.42, 3.85, 3.82, 2.37,
    ]);
    expect(getHoldRowTarget(usdc)).toEqual({
      networkId: 'sol--101',
      provider: 'kamino',
      offerKey: 'sol--101-kamino-kamino-vault',
    });
  });

  // OK-68935: USDC on Arbitrum alone. A market's form (Pendle) and USDai's
  // take nothing from another network, so the offers Pay with brings it to
  // lead, the best rate first
  it('leads with what the token pays for from where it is held', () => {
    const inputs = {
      groups: [usdcGroups[1]],
      assets: [earnAsset('USDC')],
      protocolsBySymbol: new Map([
        [
          'usdc',
          [
            protocol('pendle', 'evm--1', '9'),
            protocol('USDai', 'evm--1', '8'),
            protocol('spark', 'evm--1', '5.42'),
          ],
        ],
      ]),
      lendingOffers: usdcLending,
    };
    const [usdc] = buildHoldRows(inputs);
    expect(usdc.offers.map((offer) => offer.apr)).toEqual([
      5.42, 3.85, 2.37, 9, 8,
    ]);
    expect(getHoldRowTarget(usdc)).toEqual({
      networkId: 'evm--1',
      provider: 'spark',
      offerKey: 'evm--1-spark-spark-vault',
    });
    // Neither pays: the token has no row
    expect(
      buildHoldRows({
        ...inputs,
        protocolsBySymbol: new Map([
          ['usdc', [protocol('pendle', 'evm--1', '9')]],
        ]),
        lendingOffers: new Map(),
      }),
    ).toEqual([]);
  });

  it('opens the current lending offer when the same symbol’s staking list fails', () => {
    const [row] = buildHoldRows({
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: usdcProtocols,
      failedProtocolSymbols: ['USDC'],
      lendingOffers: usdcLending,
    });
    expect(row.offersUnavailable).toBeUndefined();
    expect(row.offers.map((offer) => offer.kind)).toEqual([
      'lending',
      'lending',
    ]);
    expect(getHoldRowTarget(row).provider).toBe('aave');
  });

  it('counts only the offers on networks the wallet has an account on', () => {
    // An EVM address has no Solana account to deposit Kamino's USDC from
    const [usdc] = buildHoldRows({
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: usdcProtocols,
      lendingOffers: usdcLending,
      accountNetworkIds: ['evm--1', 'evm--42161', 'evm--43114'],
    });
    expect(usdc.offers.map((offer) => offer.apr)).toEqual([
      5.42, 3.85, 3.82, 2.37,
    ]);
    expect(getHoldRowTarget(usdc)).toEqual({
      networkId: 'evm--1',
      provider: 'spark',
      offerKey: 'evm--1-spark-spark-vault',
    });
    // A lending market's protocol is the market's own
    const [onArbitrum] = buildHoldRows({
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: usdcProtocols,
      lendingOffers: usdcLending,
      accountNetworkIds: ['evm--42161'],
    });
    expect(getHoldRowTarget(onArbitrum)).toEqual({
      networkId: 'evm--42161',
      provider: 'aave',
      offerKey: 'aave:evm--42161:usdc',
    });
  });

  it('leaves out a token Earn offers nowhere the wallet can take it', () => {
    const rows = buildHoldRows({
      groups: [
        {
          accountId: 'a',
          networkId: 'evm--1',
          tokens: [
            walletToken('USDC', 'eth_usdc'),
            walletToken('PEPE', 'eth_pepe'),
            walletToken('USDT', 'eth_usdt'),
          ],
          map: {
            eth_usdc: walletFiat('10', '10'),
            eth_pepe: walletFiat('1000', '50'),
            eth_usdt: walletFiat('20', '20'),
          },
        },
      ],
      // PEPE isn't listed; USDT is, but pays only on Solana
      assets: [earnAsset('USDC'), earnAsset('USDT')],
      protocolsBySymbol: new Map([
        ['usdc', [protocol('spark', 'evm--8453', '4')]],
        ['usdt', [protocol('kamino', 'sol--101', '5')]],
      ]),
      lendingOffers: new Map(),
      accountNetworkIds: ['evm--1', 'evm--8453'],
    });
    // USDC pays on Base only, where the wallet holds none: it still counts
    expect(rows.map((row) => [row.token.symbol, row.networkIds])).toEqual([
      ['USDC', ['evm--1']],
    ]);
  });

  it('leads with the offer that needs no bridge when two pay the same', () => {
    const [usdc] = buildHoldRows({
      groups: usdcGroups,
      assets: [earnAsset('USDC')],
      protocolsBySymbol: new Map([
        [
          'usdc',
          [
            protocol('spark', 'evm--8453', '4'),
            protocol('spark', 'evm--1', '4'),
          ],
        ],
      ]),
      lendingOffers: new Map(),
    });
    expect(getHoldRowTarget(usdc).networkId).toBe('evm--1');
  });

  it('leaves out redeem-only and zero-rate offers, and a market listed twice', () => {
    const rows = buildHoldRows({
      groups: [
        {
          accountId: 'a',
          networkId: 'sol--101',
          tokens: [
            walletToken('USDC', 'sol_usdc'),
            walletToken('USDC', 'sol_position', { defiMarked: true }),
          ],
          map: {
            sol_usdc: walletFiat('10', '10'),
            sol_position: walletFiat('50', '50'),
          },
        },
      ],
      assets: [earnAsset('USDC')],
      protocolsBySymbol: new Map([
        [
          'usdc',
          [
            protocol('kamino', 'sol--101', '4.58'),
            protocol('jupiter', 'sol--101', '6.1', {
              aprInfo: { button: { type: 'redeem' } },
            }),
            protocol('drift', 'sol--101', '0'),
          ],
        ],
      ]),
      lendingOffers: new Map([
        ['usdc', [lending('kamino', 'sol--101', '6.10')]],
      ]),
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].fiatValueUsd).toBe('10');
    expect(rows[0].offers.map((offer) => [offer.kind, offer.apr])).toEqual([
      ['protocol', 4.58],
    ]);
  });

  describe('the $10 entry', () => {
    const usdcOn = (
      networkId: string,
      value: string,
      extra: Partial<ITokenFiat> = {},
    ): IEarnDesktopWalletNetworkGroup => ({
      accountId: 'a',
      networkId,
      tokens: [walletToken('USDC', `${networkId}_usdc`)],
      map: { [`${networkId}_usdc`]: walletFiat(value, value, extra) },
    });
    const build = (groups: IEarnDesktopWalletNetworkGroup[]) =>
      buildHoldRows({
        groups,
        assets: [earnAsset('USDC')],
        protocolsBySymbol: new Map([
          ['usdc', [protocol('spark', 'evm--1', '4')]],
        ]),
        lendingOffers: new Map(),
      });

    it('takes a token worth $10 on one network, not one worth less', () => {
      expect(build([usdcOn('evm--1', '10')])).toHaveLength(1);
      expect(build([usdcOn('evm--1', '9.99')])).toEqual([]);
    });

    it("doesn't add smaller balances on several networks up to an entry", () => {
      expect(
        build([
          usdcOn('evm--1', '6'),
          usdcOn('evm--42161', '6'),
          usdcOn('evm--8453', '6'),
        ]),
      ).toEqual([]);
    });

    it('counts a token that comes in on every network it sits on', () => {
      const [usdc] = build([usdcOn('evm--1', '3'), usdcOn('evm--42161', '12')]);
      expect(usdc.amount).toBe('15');
      expect(usdc.fiatValueUsd).toBe('15');
      expect(usdc.networkIds).toEqual(['evm--42161', 'evm--1']);
    });

    it('leaves out a token whose value in USD is not known', () => {
      expect(build([usdcOn('evm--1', '50', { currency: 'eur' })])).toEqual([]);
    });
  });
});

describe('share percents', () => {
  it('never rounds a share to 100% while another holds some', () => {
    const shares = buildValueShares({
      items: [
        { key: 'morpho', name: 'Morpho', value: 99.6 },
        { key: 'lido', name: 'Lido', value: 0.4 },
      ],
    });
    expect(
      shares.top.map((item) => [item.key, formatSharePercent(item.percent)]),
    ).toEqual([
      ['morpho', '99%'],
      ['lido', '<1%'],
    ]);
  });

  it('writes a share under 1% as "<1%", the rest too, never a 1% it does not reach', () => {
    const shares = buildValueShares({
      items: [
        { key: 'morpho', name: 'Morpho', value: 60 },
        { key: 'spark', name: 'Spark', value: 39.4 },
        { key: 'lido', name: 'Lido', value: 0.4 },
        { key: 'pendle', name: 'Pendle', value: 0.2 },
      ],
      topCount: 2,
    });
    expect(shares.top.map((item) => item.percent)).toEqual([60, 39]);
    expect(shares.rest).toMatchObject({ count: 2, percent: 0 });
    expect(formatSharePercent(shares.rest?.percent ?? 0)).toBe('<1%');
    expect(shares.rest?.items.map((item) => item.percent)).toEqual([0, 0]);
  });

  it('gives a rest from 1% what the top leaves, so the legend adds up to 100', () => {
    const shares = buildValueShares({
      items: [
        { key: 'morpho', name: 'Morpho', value: 50.4 },
        { key: 'spark', name: 'Spark', value: 30.4 },
        { key: 'pendle', name: 'Pendle', value: 17.2 },
        { key: 'lido', name: 'Lido', value: 1 },
        { key: 'aave', name: 'Aave', value: 1 },
      ],
    });
    expect(shares.top.map((item) => item.percent)).toEqual([50, 30, 17]);
    expect(shares.rest).toMatchObject({ count: 2, percent: 3 });
  });
});

describe('sortEarnRowsByDefault', () => {
  it('lifts deposits, the biggest first, and keeps the catalog order for the rest', () => {
    // Balances and TVL reorder nothing
    const rows = [
      { key: 'usdt', depositedFiatValue: 0, balanceFiatValue: 900, tvl: 9e9 },
      { key: 'eth', depositedFiatValue: 50, balanceFiatValue: 0, tvl: 1 },
      { key: 'usdc', depositedFiatValue: 0, balanceFiatValue: 5, tvl: 1e6 },
      { key: 'wbtc', depositedFiatValue: 200, balanceFiatValue: 0, tvl: 2 },
      { key: 'sol', depositedFiatValue: 0, balanceFiatValue: 0, tvl: 5e9 },
    ];
    expect(sortEarnRowsByDefault(rows).map((row) => row.key)).toEqual([
      'wbtc',
      'eth',
      'usdt',
      'usdc',
      'sol',
    ]);
    // A copy: the catalog's list keeps its order
    expect(rows.map((row) => row.key)).toEqual([
      'usdt',
      'eth',
      'usdc',
      'wbtc',
      'sol',
    ]);
  });
});

describe('pickHomeOfferSlot', () => {
  it('shows holdings when the wallet has some, else offers only to an account without positions', () => {
    const pick = (input: Partial<Parameters<typeof pickHomeOfferSlot>[0]>) =>
      pickHomeOfferSlot({
        isLoading: false,
        holdRowCount: 0,
        hasPositions: false,
        ...input,
      });
    expect(pick({ isLoading: true })).toBe('skeleton');
    expect(pick({ holdRowCount: 2 })).toBe('holdings');
    expect(pick({ holdRowCount: 2, hasPositions: true })).toBe('holdings');
    // D120 is the empty account's home
    expect(pick({})).toBe('offers');
    // Positions and nothing in the wallet to earn on: neither (D100)
    expect(pick({ hasPositions: true })).toBe('none');
  });
});

describe('loan pairs', () => {
  const stable = new Set(['USDC', 'USDT', 'PYUSD']);

  it('groups tokens by the asset they stand for', () => {
    expect(
      ['WBTC', 'cbBTC', 'BTC.b', 'ETH', 'wstETH', 'JitoSOL', 'SOL', 'USDC'].map(
        (symbol) => getLoanAssetType(symbol, stable),
      ),
    ).toEqual(['btc', 'btc', 'btc', 'eth', 'eth', 'sol', 'sol', 'stable']);
    // Any USD token and the stable tokens the list may miss
    expect(getLoanAssetType('sUSDe', stable)).toBe('stable');
    expect(getLoanAssetType('GHO', stable)).toBe('stable');
    expect(getLoanAssetType('LINK', stable)).toBe('other');
  });

  it('treats only one-to-one wrapped tokens as the asset they wrap', () => {
    expect(isSameLoanAsset('ETH', 'weth')).toBe(true);
    expect(isSameLoanAsset('WBTC', 'BTC')).toBe(true);
    expect(isSameLoanAsset('SOL', 'WSOL')).toBe(true);
    expect(isSameLoanAsset('usdc', 'USDC')).toBe(true);
    // Shares worth more than what they wrap keep their own amounts
    expect(isSameLoanAsset('stETH', 'wstETH')).toBe(false);
    expect(isSameLoanAsset('eETH', 'weETH')).toBe(false);
    expect(isSameLoanAsset('WETH', 'wstETH')).toBe(false);
    const asset = (symbol: string) => ({ token: { symbol } });
    expect(
      dropWrappedTwins(
        ['ETH', 'WETH', 'stETH', 'wstETH', 'eETH', 'weETH'].map(asset),
      ).map((item) => item.token.symbol),
    ).toEqual(['ETH', 'stETH', 'wstETH', 'eETH', 'weETH']);
  });

  it('works out Net APY over what the position is worth after the loan', () => {
    // Half the collateral borrowed: 2 x supply less borrow
    expect(getLoanNetApy({ supplyApy: 1.3, borrowApy: 4.59 })).toBeCloseTo(
      -1.99,
    );
    expect(getLoanNetApy({ supplyApy: 0, borrowApy: 3.21 })).toBeCloseTo(-3.21);
    // Aave's own figure for 100 supplied at 10% and 60 borrowed at 8%
    expect(
      getLoanNetApy({ supplyApy: 10, borrowApy: 8, ltv: 0.6 }),
    ).toBeCloseTo(13);
  });

  const aaveCore = {
    market: market('aave', 'evm--1', 'Aave Core Instance'),
    reserves: reserves({
      borrow: [
        { symbol: 'ETH', apy: '1.95', total: '$4.18B' },
        { symbol: 'USDC', apy: '4.59', total: '$2.24B' },
        { symbol: 'GHO', apy: '4.6', total: '$300M', canBeBorrowed: false },
      ],
      supply: [
        {
          symbol: 'ETH',
          apy: '1.3',
          canBeCollateral: true,
          liquidationLtv: '83',
        },
        {
          symbol: 'WETH',
          apy: '1.3',
          canBeCollateral: true,
          liquidationLtv: '83',
        },
        {
          symbol: 'WBTC',
          apy: '0',
          canBeCollateral: true,
          liquidationLtv: '78',
        },
        {
          symbol: 'cbBTC',
          apy: '0',
          canBeCollateral: true,
          liquidationLtv: '73',
        },
        {
          symbol: 'USDC',
          apy: '3.87',
          canBeCollateral: true,
          liquidationLtv: '78',
        },
        {
          symbol: 'syrupUSDT',
          apy: '4',
          canBeCollateral: true,
          liquidationLtv: '10',
        },
        {
          symbol: 'sUSDe',
          apy: '0',
          canBeCollateral: false,
          liquidationLtv: '75',
        },
      ],
    }),
  };

  // The live builder gives every form of an asset its row; these cases read
  // the four the sort and the preview turn on
  const aaveCorePairs = () =>
    buildLoanPairs({ markets: [aaveCore], stableSymbols: stable }).filter(
      (pair) =>
        ['USDC>ETH', 'WBTC>ETH', 'ETH>USDC', 'WBTC>USDC'].includes(
          `${pair.collateral.symbol}>${pair.borrow.symbol}`,
        ),
    );

  it('sorts each rate with its better end first', () => {
    const pairs = aaveCorePairs();
    const order = (sort: 'net' | 'supply' | 'borrow', dir?: 'asc' | 'desc') =>
      sortLoanPairs(pairs, sort, dir).map(
        (pair) => `${pair.collateral.symbol}>${pair.borrow.symbol}`,
      );
    expect(order('net')).toEqual([
      'USDC>ETH',
      'WBTC>ETH',
      'ETH>USDC',
      'WBTC>USDC',
    ]);
    // The cheapest loan first, ties by Net APY
    expect(order('borrow')).toEqual([
      'USDC>ETH',
      'WBTC>ETH',
      'ETH>USDC',
      'WBTC>USDC',
    ]);
    expect(order('supply')).toEqual([
      'USDC>ETH',
      'ETH>USDC',
      'WBTC>ETH',
      'WBTC>USDC',
    ]);
    expect(order('net', 'asc')).toEqual([
      'WBTC>USDC',
      'ETH>USDC',
      'WBTC>ETH',
      'USDC>ETH',
    ]);
  });

  it('previews the pairs the Loans list starts on', () => {
    const pairs = aaveCorePairs();
    const names = (list: typeof pairs) =>
      list.map((pair) => `${pair.collateral.symbol}>${pair.borrow.symbol}`);
    // A stable token to borrow, the best net APY first
    expect(names(pickLoanPreviewPairs(pairs, 3))).toEqual([
      'ETH>USDC',
      'WBTC>USDC',
    ]);
    expect(names(pickLoanPreviewPairs(pairs, 1))).toEqual(['ETH>USDC']);
  });
});

describe('an open token in the Earn table', () => {
  const withProvider = (
    item: IStakeProtocolListItem,
    fields: Record<string, unknown>,
  ) =>
    ({
      ...item,
      provider: { ...item.provider, ...fields },
    }) as unknown as IStakeProtocolListItem;
  // USDC as the 10-28 data lists it: two Morpho vaults on Base among them
  const usdcProtocols = [
    protocol('spark', 'evm--1', '5.19'),
    withProvider(protocol('morpho', 'evm--8453', '4.6327'), { vault: 'a' }),
    withProvider(protocol('morpho', 'evm--8453', '4.6297'), { vault: 'b' }),
    protocol('morpho', 'evm--1', '3.82'),
  ];
  const usdcLending = [
    lending('aave', 'evm--1', '3.85'),
    lending('aave', 'evm--42161', '2.37'),
  ];
  const usdcNetworks = ['evm--1', 'evm--8453', 'evm--42161'];

  it('omits a failed lending reserve even when stale protocols no longer suppress lending', () => {
    const failed = market('kamino', 'sol--101', 'Failed reserve');
    const current = { ...failed, marketAddress: 'current-market' };
    const lendingBySymbol = collectLendingOffers({
      markets: [
        { market: failed },
        {
          market: current,
          reserves: reserves({
            borrow: [],
            supply: [{ symbol: 'USDC', apy: '6.1', canBeCollateral: true }],
          }),
        },
      ],
    });
    const offers = buildTokenOffers({
      protocols: [protocol('Kamino', 'sol--101', '4.58')],
      protocolsUnavailable: true,
      lendingOffers: lendingBySymbol.get('usdc') ?? [],
      isFixedRate: false,
    });
    expect(
      offers.flatMap((offer) =>
        offer.kind === 'lending' ? [offer.offer.market.marketAddress] : [],
      ),
    ).toEqual([current.marketAddress]);
  });

  it('keeps the independent lending option while the protocol list is stale', () => {
    const offers = buildTokenOffers({
      protocols: [protocol('Kamino', 'sol--101', '4.58')],
      protocolsUnavailable: true,
      lendingOffers: [lending('kamino', 'sol--101', '6.10')],
      isFixedRate: false,
    });
    expect(offers.map((item) => item.kind)).toEqual(['protocol', 'lending']);
  });

  it('lists the protocols of its kind and the markets the list lacks', () => {
    const offers = buildTokenOffers({
      protocols: [
        ...usdcProtocols,
        protocol('pendle', 'evm--1', '9.1'),
        protocol('Kamino', 'sol--101', '4.58'),
      ],
      lendingOffers: [...usdcLending, lending('kamino', 'sol--101', '6.10')],
      isFixedRate: false,
    });
    expect(offers.map((offer) => [offer.kind, offer.key, offer.apr])).toEqual([
      ['protocol', 'evm--1-spark-spark-vault', 5.19],
      ['protocol', 'evm--8453-morpho-a', 4.6327],
      ['protocol', 'evm--8453-morpho-b', 4.6297],
      ['protocol', 'evm--1-morpho-morpho-vault', 3.82],
      ['protocol', 'sol--101-Kamino-Kamino-vault', 4.58],
      ['lending', 'aave:evm--1:usdc', 3.85],
      ['lending', 'aave:evm--42161:usdc', 2.37],
    ]);
  });

  it.each([
    ['zero rate', protocol('kamino', 'sol--101', '0')],
    [
      'redeem only',
      protocol('kamino', 'sol--101', '4.58', {
        aprInfo: { button: { type: 'redeem' } },
      }),
    ],
    [
      'withdraw only',
      withProvider(protocol('kamino', 'sol--101', '4.58'), {
        group: 'withdrawOnly',
      }),
    ],
  ])('keeps the lending option when the protocol is %s', (_label, item) => {
    const kamino = lending('kamino', 'sol--101', '6.10');
    const list = (isHeld?: () => boolean) =>
      buildTokenOffers({
        protocols: [item],
        lendingOffers: [kamino],
        isFixedRate: false,
        isHeld,
      });
    // The list is the ways in, each with the window behind its button: an
    // option that takes nothing in, or pays nothing, is no row of it (QA 080,
    // rows with an empty button cell)
    expect(list().map((offer) => offer.kind)).toEqual(['lending']);
    expect(list()[0].key).toBe(kamino.key);
    // Held, it stays: the token's deposited total adds up, and its row opens
    // the page it is taken out on
    expect(list(() => true).map((offer) => offer.kind)).toEqual([
      'protocol',
      'lending',
    ]);
  });

  it('lists a market that pays nothing only where the account supplies it', () => {
    const idle = lending('aave', 'evm--1', '0');
    const keys = (offers: (typeof idle)[]) =>
      buildTokenOffers({
        protocols: [],
        lendingOffers: offers,
        isFixedRate: false,
      }).map((offer) => offer.key);
    expect(keys([idle])).toEqual([]);
    expect(keys([{ ...idle, depositedFiatValue: 12 }])).toEqual([idle.key]);
  });

  // QA 079: DAI read 0.00% over an Aave row paying 2.31%
  it("widens a row's rate to cover the lending markets it lists, and leaves the server's own wording within it", () => {
    const rate = (asset: Parameters<typeof widenAssetAprWithLending>[0]) =>
      asset.aprInfo?.normal?.text ?? asset.aprWithoutFee;
    const idle = { aprWithoutFee: '0.00%', rewardUnit: 'APY' as const };
    expect(
      rate(widenAssetAprWithLending(idle, [lending('aave', 'evm--1', '2.31')])),
    ).toBe('2.31%');
    // Two markets over a protocol that pays nothing: theirs is the range
    expect(
      rate(
        widenAssetAprWithLending(idle, [
          lending('aave', 'evm--1', '2.31'),
          lending('aave', 'evm--42161', '1.2'),
        ]),
      ),
    ).toBe('1.20% - 2.31%');
    // A market inside what the server states changes nothing, color and all
    const stated = {
      aprWithoutFee: '4.40%',
      rewardUnit: 'APY' as const,
      aprInfo: { normal: { text: '4.40%', color: '$textSuccess' as const } },
    };
    expect(
      widenAssetAprWithLending(stated, [lending('aave', 'evm--1', '1.39')]),
    ).toBe(stated);
    expect(widenAssetAprWithLending(stated, [])).toBe(stated);
    // A stated range grows at the end a market passes
    const ranged = {
      aprWithoutFee: '5.88%',
      rewardUnit: 'APY' as const,
      minAprInfo: { normal: { text: '3.00%' } },
      maxAprInfo: { normal: { text: '5.88%' } },
    };
    expect(
      rate(widenAssetAprWithLending(ranged, [lending('aave', 'evm--1', '7')])),
    ).toBe('3.00% - 7.00%');
    expect(
      rate(widenAssetAprWithLending(ranged, [lending('aave', 'evm--1', '1')])),
    ).toBe('1.00% - 5.88%');
    expect(
      widenAssetAprWithLending(ranged, [lending('aave', 'evm--1', '4')]),
    ).toBe(ranged);
  });

  it('keeps to the picked networks', () => {
    const keys = (networkIds: string[]) =>
      buildTokenOffers({
        protocols: usdcProtocols,
        lendingOffers: usdcLending,
        isFixedRate: false,
        networkIds,
      }).map((offer) => offer.key);
    expect(keys(['evm--8453'])).toEqual([
      'evm--8453-morpho-a',
      'evm--8453-morpho-b',
    ]);
    expect(keys(['evm--42161'])).toEqual(['aave:evm--42161:usdc']);
    expect(keys([])).toHaveLength(6);
  });

  it('lists no lending markets for a fixed-rate token', () => {
    expect(
      buildTokenOffers({
        protocols: [protocol('pendle', 'evm--1', '9.1')],
        lendingOffers: usdcLending,
        isFixedRate: true,
      }).map((offer) => offer.kind),
    ).toEqual(['protocol']);
  });

  it('shows a filtered row the rates and networks of its offers there', () => {
    const view = (pickedNetworkIds: string[]) =>
      buildNetworkView({
        protocols: usdcProtocols,
        lendingOffers: usdcLending,
        isFixedRate: false,
        rowNetworkIds: usdcNetworks,
        pickedNetworkIds,
      });
    expect(view(['evm--8453'])).toEqual({
      networkIds: ['evm--8453'],
      aprRange: { min: 4.6297, max: 4.6327 },
    });
    // In the row's order, whatever order the networks were picked in
    expect(view(['evm--42161', 'evm--8453'])).toEqual({
      networkIds: ['evm--8453', 'evm--42161'],
      aprRange: { min: 2.37, max: 4.6327 },
    });
  });

  it('keeps a badge to the networks of the offers carrying it', () => {
    const bonus = { tag: 'Bonus', badgeType: 'success' };
    const own = { tag: 'New', badgeType: 'info' };
    const tags = (pickedNetworkIds: string[]) =>
      buildNetworkView({
        protocols: [
          withProvider(usdcProtocols[0], { badges: [bonus] }),
          ...usdcProtocols.slice(1),
        ],
        lendingOffers: usdcLending,
        isFixedRate: false,
        rowNetworkIds: usdcNetworks,
        pickedNetworkIds,
        badges: [bonus, own],
      }).badges?.map((badge) => badge.tag);
    // Spark's Bonus is on Ethereum; a badge no offer carries stays
    expect(tags(['evm--1'])).toEqual(['Bonus', 'New']);
    expect(tags(['evm--8453'])).toEqual(['New']);
    expect(tags(['evm--8453', 'evm--1'])).toEqual(['Bonus', 'New']);
  });

  it('colors a filtered rate as the offers there color theirs', () => {
    const green = '#1E8055';
    const color = (pickedNetworkIds: string[]) =>
      buildNetworkView({
        protocols: [
          protocol('spark', 'evm--1', '5.19', {
            aprInfo: { normal: { text: '5.19%', color: green } },
          } as unknown as Partial<IStakeProtocolListItem>),
          ...usdcProtocols.slice(1),
        ],
        lendingOffers: usdcLending,
        isFixedRate: false,
        rowNetworkIds: usdcNetworks,
        pickedNetworkIds,
      }).aprColor;
    // Spark's green is on Ethereum; Base's Morpho rates have no color
    expect(color(['evm--1'])).toBe(green);
    expect(color(['evm--8453'])).toBeUndefined();
    expect(color(['evm--8453', 'evm--1'])).toBe(green);
  });

  it('counts no withdraw-only, redeem-only or zero-rate offer', () => {
    const view = buildNetworkView({
      protocols: [
        withProvider(protocol('lido', 'evm--1', '2.32'), {
          group: 'withdrawOnly',
        }),
        protocol('stakefish', 'evm--1', '2.52', {
          aprInfo: { button: { type: 'redeem' } },
        } as Partial<IStakeProtocolListItem>),
        protocol('everstake', 'evm--1', '0'),
      ],
      lendingOffers: [],
      isFixedRate: false,
      rowNetworkIds: ['evm--1'],
      pickedNetworkIds: ['evm--1'],
    });
    // Nothing there pays: the picked network still shows, without a rate
    expect(view).toEqual({ networkIds: ['evm--1'] });
  });

  it('keeps a fixed-rate row to its fixed-rate offers', () => {
    expect(
      buildNetworkView({
        protocols: [
          protocol('ethena', 'evm--1', '4.28'),
          protocol('pendle', 'evm--1', '9.1'),
        ],
        lendingOffers: [lending('aave', 'evm--1', '3.85')],
        isFixedRate: true,
        rowNetworkIds: ['evm--1'],
        pickedNetworkIds: ['evm--1'],
      }).aprRange,
    ).toEqual({ min: 9.1, max: 9.1 });
  });
});

describe('desktop home partial valuation', () => {
  const firstRead = {
    canDisplay: true,
    hasPricedPrincipal: true,
    principalRead: 'pending',
    isPortfolioSettled: false,
    hasPositionSnapshot: false,
    hasReadError: false,
  } as const;
  it('shows known balances while independent reads are pending', () => {
    expect(isHomeSubtotalUpdating(firstRead)).toBe(true);
    const settled = {
      ...firstRead,
      principalRead: 'complete',
      isPortfolioSettled: true,
    } as const;
    expect(isHomeSubtotalUpdating(settled)).toBe(true);
    expect(
      isHomeSubtotalUpdating({ ...settled, hasPositionSnapshot: true }),
    ).toBe(false);
    expect(isHomeSubtotalUpdating({ ...settled, hasReadError: true })).toBe(
      false,
    );
  });
  it.each([
    { canDisplay: false },
    { hasPricedPrincipal: false },
    { isPortfolioSettled: true },
  ])('does not display an unverified subtotal: %j', (condition) => {
    expect(isHomeSubtotalUpdating({ ...firstRead, ...condition })).toBe(false);
  });
});

describe("the phone home's Earn tab", () => {
  const asset = (symbol: string, networkIds: string[], extra = {}) =>
    ({
      symbol,
      name: `${symbol} token`,
      logoURI: '',
      aprWithoutFee: '0',
      protocols: networkIds.map((networkId) => ({ networkId, provider: 'x' })),
      ...extra,
    }) as unknown as IEarnAvailableAsset;
  const classOf = (symbol: string) => getLoanAssetType(symbol, new Set());
  const usdc = asset('USDC', ['evm--1', 'evm--8453'], { aprWithoutFee: '5' });
  const eth = asset('ETH', ['evm--1'], { aprWithoutFee: '3' });
  const sol = asset('SOL', ['sol--101'], { aprWithoutFee: '7' });
  const ptUsde = asset('USDe', ['evm--1'], { aprWithoutFee: '12' });

  const rows = buildEarnHomeListRows({
    trendingAssets: [usdc, eth, sol],
    fixedRateAssets: [ptUsde],
    depositedBySymbol: new Map([
      ['eth', 40],
      ['sol', 900],
    ]),
    lendingOffers: new Map([['usdc', [lending('aave', 'evm--42161', '4')]]]),
    symbolTvl: new Map([
      ['usdc', 300],
      ['eth', 200],
      ['sol', 100],
      ['usde', 50],
    ]),
  });

  it('builds a row per token and kind, on every network that offers it', () => {
    expect(rows.map((row) => row.key)).toEqual([
      'earn:USDC',
      'earn:ETH',
      'earn:SOL',
      'fixed:USDe',
    ]);
    // A lending market adds its network to a flexible row only
    expect(rows[0].networkIds).toEqual(['evm--1', 'evm--8453', 'evm--42161']);
    expect(rows[1].depositedFiatValue).toBe(40);
    expect(rows[0].depositedFiatValue).toBe(0);
  });

  it('counts a lending supply with the portfolio principal', () => {
    const deposited = sumEarnHomeDeposits({
      deposits: sumPortfolioDeposits([
        mergedInvestment('lido', [{ symbol: 'ETH', fiatValue: '30' }]),
      ]),
      lendingOffers: new Map([
        [
          'eth',
          [
            {
              ...lending('aave', 'evm--1', '2'),
              symbol: 'ETH',
              depositedFiatValue: 12,
            },
          ],
        ],
      ]),
    });
    expect(deposited.get('eth')).toBe(42);
  });

  it('puts the rows with a position first, the biggest first, by Default (HOME-18)', () => {
    expect(sortEarnHomeListRows(rows, 'default').map((row) => row.key)).toEqual(
      ['earn:SOL', 'earn:ETH', 'earn:USDC', 'fixed:USDe'],
    );
  });

  it('sorts by the rate either way, the larger TVL first between equal rates', () => {
    expect(sortEarnHomeListRows(rows, 'aprDesc').map((row) => row.key)).toEqual(
      ['fixed:USDe', 'earn:SOL', 'earn:USDC', 'earn:ETH'],
    );
    expect(sortEarnHomeListRows(rows, 'aprAsc').map((row) => row.key)).toEqual([
      'earn:ETH',
      'earn:USDC',
      'earn:SOL',
      'fixed:USDe',
    ]);
    const tied = buildEarnHomeListRows({
      trendingAssets: [
        asset('DAI', ['evm--1'], { aprWithoutFee: '5' }),
        asset('USDT', ['evm--1'], { aprWithoutFee: '5' }),
      ],
      fixedRateAssets: [],
      depositedBySymbol: new Map(),
      lendingOffers: new Map(),
      symbolTvl: new Map([
        ['dai', 1],
        ['usdt', 9],
      ]),
    });
    expect(sortEarnHomeListRows(tied, 'aprDesc').map((row) => row.key)).toEqual(
      ['earn:USDT', 'earn:DAI'],
    );
  });

  it('lists the kinds the rows have, in the pickers order, Fixed Income last', () => {
    expect(
      getEarnHomeListCategories({
        rows,
        classOf,
        order: ['stable', 'eth', 'btc', 'sol', 'other'],
      }),
    ).toEqual(['all', 'stable', 'eth', 'sol', 'fixedIncome']);
    expect(
      getEarnHomeListCategories({
        rows: rows.slice(1, 2),
        classOf,
        order: ['stable', 'eth', 'btc', 'sol', 'other'],
      }),
    ).toEqual(['all', 'eth']);
  });

  it('keeps a kind to the flexible rows and Fixed Income to the fixed ones', () => {
    const inCategory = (
      category: Parameters<typeof isEarnHomeListRowInCategory>[0]['category'],
    ) =>
      rows
        .filter((row) =>
          isEarnHomeListRowInCategory({ row, category, classOf }),
        )
        .map((row) => row.key);
    expect(inCategory('all')).toHaveLength(4);
    // USDe is a stable token, but its fixed-rate row is Fixed Income's
    expect(inCategory('stable')).toEqual(['earn:USDC']);
    expect(inCategory('fixedIncome')).toEqual(['fixed:USDe']);
  });

  it('filters by the picked network and by the symbol or the name (P472, P474)', () => {
    expect(
      filterEarnHomeListRows(rows, { networkIds: ['evm--8453'] }).map(
        (row) => row.key,
      ),
    ).toEqual(['earn:USDC']);
    expect(
      filterEarnHomeListRows(rows, { keyword: ' us ' }).map((row) => row.key),
    ).toEqual(['earn:USDC', 'fixed:USDe']);
    expect(
      filterEarnHomeListRows(rows, { keyword: 'SOL TOKEN' }).map(
        (row) => row.key,
      ),
    ).toEqual(['earn:SOL']);
    expect(
      filterEarnHomeListRows(rows, {
        networkIds: ['sol--101'],
        keyword: 'eth',
      }),
    ).toEqual([]);
    expect(filterEarnHomeListRows(rows, {})).toHaveLength(4);
  });

  it('counts the rows on each network', () => {
    expect(countEarnHomeListNetworks(rows)).toEqual({
      'evm--1': 3,
      'evm--8453': 1,
      'evm--42161': 1,
      'sol--101': 1,
    });
  });

  it("opens a row on its kind's best offer, on the picked network when one is (P476)", () => {
    const protocols = [
      protocol('morpho', 'evm--1', '6'),
      protocol('spark', 'evm--8453', '8'),
      protocol('pendle', 'evm--1', '15', {
        provider: {
          name: 'pendle',
          vault: 'pt-vault',
          aprWithoutFee: '15',
          category: 'fixedRate',
        },
      } as Partial<IStakeProtocolListItem>),
      protocol('closed', 'evm--1', '20', {
        provider: {
          name: 'closed',
          vault: 'closed-vault',
          aprWithoutFee: '20',
          group: 'withdrawOnly',
        },
      } as unknown as Partial<IStakeProtocolListItem>),
    ];
    const lendingOffers = [lending('aave', 'evm--1', '9')];
    expect(
      getEarnHomeListRowTarget({
        row: { isFixedRate: false, networkIds: ['evm--1', 'evm--8453'] },
        protocols,
        lendingOffers,
      }),
    ).toEqual({ networkId: 'evm--1', offerKey: 'aave:evm--1:usdc' });
    expect(
      getEarnHomeListRowTarget({
        row: { isFixedRate: false, networkIds: ['evm--1', 'evm--8453'] },
        protocols,
        lendingOffers,
        pickedNetworkIds: ['evm--8453'],
      }),
    ).toEqual({
      networkId: 'evm--8453',
      offerKey: buildEarnStakeOfferKey({
        networkId: 'evm--8453',
        providerName: 'spark',
        vault: 'spark-vault',
      }),
    });
    // A fixed row opens the buy offer; a withdraw-only one takes no deposit
    expect(
      getEarnHomeListRowTarget({
        row: { isFixedRate: true, networkIds: ['evm--1'] },
        protocols,
        lendingOffers,
      }),
    ).toEqual({
      networkId: 'evm--1',
      offerKey: buildEarnStakeOfferKey({
        networkId: 'evm--1',
        providerName: 'pendle',
        vault: 'pt-vault',
      }),
    });
    // Before the offers are read, the panel picks the rate
    expect(
      getEarnHomeListRowTarget({
        row: { isFixedRate: false, networkIds: ['evm--1', 'evm--8453'] },
        protocols: [],
        lendingOffers: [],
        pickedNetworkIds: ['evm--8453'],
      }),
    ).toEqual({ networkId: 'evm--8453' });
  });

  it('picks the most deposited Trending rows (P467)', () => {
    const withTvl = (item: IStakeProtocolListItem, tvl: string) =>
      ({
        ...item,
        provider: { ...item.provider, tvl },
      }) as unknown as IStakeProtocolListItem;
    const trending = pickEarnHomeTrendingRows({
      rows: buildOfferRows({
        assets: [usdc, eth, sol],
        protocolsBySymbol: new Map([
          ['usdc', [withTvl(protocol('morpho', 'evm--1', '5'), '$2M')]],
          ['eth', [withTvl(protocol('lido', 'evm--1', '3'), '$9M')]],
          ['sol', [withTvl(protocol('jito', 'sol--101', '7'), '$5M')]],
        ]),
        lendingOffers: new Map(),
        isFixedRate: false,
      }),
      count: 2,
    });
    expect(trending.map((row) => row.key)).toEqual([
      'eth|evm--1',
      'sol|sol--101',
    ]);
  });

  it("keeps the guide's USDC in Trending while its entry card shows (D120, P456)", () => {
    const withTvl = (item: IStakeProtocolListItem, tvl: string) =>
      ({
        ...item,
        provider: { ...item.provider, tvl },
      }) as unknown as IStakeProtocolListItem;
    const input = {
      rows: buildOfferRows({
        assets: [usdc, eth, sol],
        protocolsBySymbol: new Map([
          ['usdc', [withTvl(protocol('morpho', 'evm--1', '5'), '$2M')]],
          ['eth', [withTvl(protocol('lido', 'evm--1', '3'), '$9M')]],
          ['sol', [withTvl(protocol('jito', 'sol--101', '7'), '$5M')]],
        ]),
        lendingOffers: new Map(),
        isFixedRate: false,
      }),
      count: 2,
    };
    const findUsdc = (list: { key: string }[]) =>
      list.find((row) => row.key.startsWith('usdc|'))?.key;
    // Left out by the most deposited: USDC takes the last place
    expect(
      pickEarnHomeTrendingRows({ ...input, findPinnedKey: findUsdc }).map(
        (row) => row.key,
      ),
    ).toEqual(['eth|evm--1', 'usdc|evm--1']);
    // Already there: the list is the most deposited as it is
    expect(
      pickEarnHomeTrendingRows({
        ...input,
        count: 3,
        findPinnedKey: findUsdc,
      }).map((row) => row.key),
    ).toEqual(['eth|evm--1', 'sol|sol--101', 'usdc|evm--1']);
    // Nothing to pin: unchanged
    expect(
      pickEarnHomeTrendingRows({
        ...input,
        findPinnedKey: () => undefined,
      }).map((row) => row.key),
    ).toEqual(['eth|evm--1', 'sol|sol--101']);
  });
});

describe("the phone home's Earn tab states (P477, P192, P475)", () => {
  const state = (
    overrides: Partial<Parameters<typeof getEarnHomeListState>[0]> = {},
  ) =>
    getEarnHomeListState({
      catalogState: 'ready',
      isClassifying: false,
      hasClassificationError: false,
      catalogRowCount: 12,
      rowCount: 0,
      keyword: '',
      ...overrides,
    });

  it('keeps the rows it has, whatever failed beside them', () => {
    expect(state({ rowCount: 3 })).toBe('rows');
    expect(state({ rowCount: 3, catalogState: 'unavailable' })).toBe('rows');
    expect(state({ rowCount: 3, hasClassificationError: true })).toBe('rows');
  });

  it("draws the rows' outline while the catalog or the kinds come in", () => {
    expect(state({ catalogState: 'loading', catalogRowCount: 0 })).toBe(
      'loading',
    );
    expect(state({ isClassifying: true })).toBe('loading');
  });

  it('fails in its frame, an empty catalog counting as a failed read', () => {
    expect(state({ catalogState: 'unavailable', catalogRowCount: 0 })).toBe(
      'failed',
    );
    expect(state({ hasClassificationError: true })).toBe('failed');
    // The app reads a failed list as an empty one
    expect(state({ catalogRowCount: 0 })).toBe('failed');
  });

  it("tells a search's miss from a filter left empty", () => {
    expect(state({ keyword: ' usdx ' })).toBe('noMatch');
    expect(state({ keyword: '  ' })).toBe('empty');
  });
});
