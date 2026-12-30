import { buildBorrowMarketKey } from '@onekeyhq/shared/src/utils/borrowMarketKey';
import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import {
  buildLoanPairs,
  foldLeadPairRows,
  loanPairMatchesSearch,
  pickWalletLoanPairs,
} from './earnDesktopLoans.utils';

import type { IEarnDesktopLoanPair } from './earnDesktopHome.utils';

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
  supply,
}: {
  borrow: {
    symbol: string;
    apy: string;
    canBeBorrowed?: boolean;
    borrowFactor?: string;
  }[];
  supply: {
    symbol: string;
    apy: string;
    canBeCollateral: boolean;
    liquidationLtv: string;
  }[];
}) =>
  ({
    borrow: {
      assets: borrow.map((item) => ({
        reserveAddress: `borrow-${item.symbol}`,
        token: token(item.symbol),
        apyDetail: { apy: item.apy },
        canBeBorrowed: item.canBeBorrowed,
        borrowFactor: item.borrowFactor,
      })),
    },
    supply: {
      assets: supply.map((item) => ({
        reserveAddress: `supply-${item.symbol}`,
        token: token(item.symbol),
        apyDetail: { apy: item.apy },
        canBeCollateral: item.canBeCollateral,
        liquidationLtv: item.liquidationLtv,
      })),
    },
  }) as unknown as IBorrowReserveItem;

const stable = new Set(['USDC', 'USDT', 'PYUSD']);

const aaveCore = {
  market: market('aave', 'evm--1', 'Aave Core Instance'),
  reserves: reserves({
    borrow: [
      { symbol: 'ETH', apy: '1.95' },
      { symbol: 'USDC', apy: '4.59' },
      { symbol: 'GHO', apy: '4.6', canBeBorrowed: false },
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
      { symbol: 'WBTC', apy: '0', canBeCollateral: true, liquidationLtv: '78' },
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

const describePair = (pair: ReturnType<typeof buildLoanPairs>[number]) =>
  `${pair.collateral.symbol}>${pair.borrow.symbol}`;

describe('loan pair rows', () => {
  it('gives each collateral, asset to borrow and market a row of its own', () => {
    const pairs = buildLoanPairs({
      markets: [aaveCore],
      stableSymbols: stable,
    });
    // WETH is ETH's twin, GHO can't be borrowed, sUSDe isn't collateral,
    // syrupUSDT can't back half its value and ETH never borrows ETH. WBTC
    // and cbBTC earn the same and still keep a row each
    expect(
      pairs.map((pair) => [describePair(pair), Number(pair.netApy.toFixed(2))]),
    ).toEqual([
      ['WBTC>ETH', -1.95],
      ['cbBTC>ETH', -1.95],
      ['USDC>ETH', 5.79],
      ['ETH>USDC', -1.99],
      ['WBTC>USDC', -4.59],
      ['cbBTC>USDC', -4.59],
    ]);
    expect(new Set(pairs.map((pair) => pair.key)).size).toBe(pairs.length);
    expect(pairs[1].key).toBe(
      `${buildBorrowMarketKey(aaveCore.market)}|supply-cbBTC|borrow-ETH`,
    );
    expect(pairs[1].marketLabel).toBe('Aave Core');
    expect(pairs[1].collateral.type).toBe('btc');
    expect(pairs[1].borrow.type).toBe('eth');
  });

  it("keeps the wallet's rows by the collateral each row shows", () => {
    const pairs = buildLoanPairs({
      markets: [aaveCore],
      stableSymbols: stable,
    });
    // The wallet's tokens as collectWalletTokenKeys writes them
    const held = (networkId: string, symbol: string) =>
      new Set([`${networkId}|${symbol.toUpperCase()}`]);
    const rows = pickWalletLoanPairs(
      pairs,
      held(aaveCore.market.networkId, 'cbBTC'),
    );
    expect(rows.map(describePair)).toEqual(['cbBTC>ETH', 'cbBTC>USDC']);
    // The same rows the list shows, keys and all
    rows.forEach((row) => expect(pairs).toContain(row));
    // Held on another network, it borrows nothing here
    expect(pickWalletLoanPairs(pairs, held('evm--10', 'cbBTC'))).toEqual([]);
  });

  it('counts a loan at its borrow factor against the limit', () => {
    const kamino = {
      market: market('kamino', 'sol--101', 'Kamino Main Market'),
      reserves: reserves({
        borrow: [
          { symbol: 'SOL', apy: '5.42', borrowFactor: '1.25' },
          { symbol: 'USDC', apy: '5.89', borrowFactor: '1' },
        ],
        supply: [
          {
            symbol: 'JitoSOL',
            apy: '0',
            canBeCollateral: true,
            liquidationLtv: '0.65',
          },
        ],
      }),
    };
    // 50% x 1.25 is too close to a 65% limit; 50% of USDC is not
    expect(
      buildLoanPairs({ markets: [kamino], stableSymbols: stable }).map(
        describePair,
      ),
    ).toEqual(['JitoSOL>USDC']);
  });

  it('skips a market whose reserves never arrived', () => {
    expect(
      buildLoanPairs({
        markets: [{ market: market('kamino', 'sol--101', 'Kamino') }],
        stableSymbols: stable,
      }),
    ).toEqual([]);
  });

  it('finds a pair only by what its row shows', () => {
    const [wbtcEth] = buildLoanPairs({
      markets: [aaveCore],
      stableSymbols: stable,
    });
    expect(loanPairMatchesSearch(wbtcEth, '')).toBe(true);
    expect(loanPairMatchesSearch(wbtcEth, ' wbtc ')).toBe(true);
    expect(loanPairMatchesSearch(wbtcEth, 'ETH')).toBe(true);
    expect(loanPairMatchesSearch(wbtcEth, 'core')).toBe(true);
    // cbBTC has its own row; WBTC's doesn't answer for it
    expect(loanPairMatchesSearch(wbtcEth, 'cbbtc')).toBe(false);
  });
});

describe('foldLeadPairRows (OK-70493)', () => {
  const row = (
    provider: string,
    networkId: string,
    name: string,
    [collateral, borrow] = ['cbBTC', 'USDC'],
  ) =>
    ({
      key: name,
      market: market(provider, networkId, name),
      collateral: { symbol: collateral },
      borrow: { symbol: borrow },
    }) as unknown as IEarnDesktopLoanPair;
  const morphoBase = row('morpho-market', 'evm--8453', 'cbBTC / USDC · 86%');
  const morphoEthereum = row('morpho-market', 'evm--1', 'cbBTC / USDC · 77%');
  const core = row('aave', 'evm--1', 'Aave Core Instance');
  const otherPairs = [
    row('aave', 'evm--1', 'Aave Core USDT', ['cbBTC', 'USDT']),
    row('aave', 'evm--1', 'Aave Core WBTC', ['WBTC', 'USDC']),
  ];
  const keysOf = ({ rows, folded }: ReturnType<typeof foldLeadPairRows>) => ({
    rows: rows.map((item) => item.key),
    folded: folded.map((item) => item.key),
  });

  it("takes out the pair's other markets, Morpho's elsewhere included, and nothing else", () => {
    expect(
      keysOf(
        foldLeadPairRows({
          rows: [core, ...otherPairs, morphoEthereum, morphoBase],
          query: {},
          isComplete: true,
        }),
      ),
    ).toEqual({
      rows: ['Aave Core USDT', 'Aave Core WBTC', 'cbBTC / USDC · 86%'],
      folded: ['Aave Core Instance', 'cbBTC / USDC · 77%'],
    });
  });

  it('leaves the rows as they are once the lead is known not to be there', () => {
    const rows = [core, ...otherPairs, morphoEthereum];
    const result = foldLeadPairRows({ rows, query: {}, isComplete: true });
    expect(result.rows).toBe(rows);
    expect(result.folded).toEqual([]);
  });

  it.each([
    ['any network', {}, true],
    ['Base among the networks', { networkIds: ['evm--1', 'evm--8453'] }, true],
    ['another network', { networkIds: ['evm--1'] }, false],
    [
      'a wallet with cbBTC on Base',
      {
        supplyTokenIds: [
          'evm--8453:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
        ],
      },
      true,
    ],
    [
      'a wallet with cbBTC on Ethereum alone',
      {
        supplyTokenIds: ['evm--1:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf'],
      },
      false,
    ],
    ['a search for the token', { keyword: 'cbBTC' }, true],
    ["a search for the other market's name", { keyword: 'aave' }, false],
  ])(
    'tells from the question whether the lead is still to come: %s',
    (_, query, isHeld) => {
      expect(
        keysOf(foldLeadPairRows({ rows: [core], query, isComplete: false })),
      ).toEqual(
        isHeld
          ? { rows: [], folded: ['Aave Core Instance'] }
          : { rows: ['Aave Core Instance'], folded: [] },
      );
    },
  );
});

describe('loan pairs a market lists itself (B15)', () => {
  const listed = (
    loanPairs: {
      collateralReserveAddress: string;
      borrowReserveAddress: string;
      netApy: string;
      maxLtv: string;
    }[],
  ) => ({
    market: { ...aaveCore.market, loanPairs },
    reserves: aaveCore.reserves,
  });

  it('shows only the pairs the market lends to at the assumed loan, at its Net APY', () => {
    const pairs = buildLoanPairs({
      markets: [
        listed([
          {
            collateralReserveAddress: 'supply-WBTC',
            borrowReserveAddress: 'borrow-USDC',
            netApy: '-3.5',
            maxLtv: '0.73',
          },
          // Under the assumed 50% loan: no row
          {
            collateralReserveAddress: 'supply-cbBTC',
            borrowReserveAddress: 'borrow-USDC',
            netApy: '-3.6',
            maxLtv: '0.4',
          },
          // syrupUSDT's liquidation LTV alone would drop it; the server's
          // Max LTV keeps it
          {
            collateralReserveAddress: 'supply-syrupUSDT',
            borrowReserveAddress: 'borrow-ETH',
            netApy: '2.05',
            maxLtv: '0.5',
          },
        ]),
      ],
      stableSymbols: stable,
    });
    expect(pairs.map((pair) => [describePair(pair), pair.netApy])).toEqual([
      ['syrupUSDT>ETH', 2.05],
      ['WBTC>USDC', -3.5],
    ]);
  });

  it('keeps the formula and the liquidation stand-in where a market lists none', () => {
    const pairs = buildLoanPairs({
      markets: [aaveCore],
      stableSymbols: stable,
    });
    expect(aaveCore.market.loanPairs).toBeUndefined();
    expect(pairs.map(describePair)).toContain('WBTC>USDC');
    expect(pairs.map(describePair)).not.toContain('syrupUSDT>ETH');
  });

  it("matches a native token's empty reserve and an address in any case", () => {
    const native = {
      market: {
        ...aaveCore.market,
        loanPairs: [
          {
            collateralReserveAddress: '',
            borrowReserveAddress: '0xABC',
            netApy: '1.25',
            maxLtv: '0.8',
          },
        ],
      },
      reserves: {
        borrow: {
          assets: [
            {
              reserveAddress: '0xabc',
              token: token('USDC'),
              apyDetail: { apy: '4' },
            },
          ],
        },
        supply: {
          assets: [
            {
              reserveAddress: '',
              token: token('ETH'),
              apyDetail: { apy: '2' },
              canBeCollateral: true,
              liquidationLtv: '83',
            },
          ],
        },
      } as unknown as IBorrowReserveItem,
    };
    expect(
      buildLoanPairs({ markets: [native], stableSymbols: stable }).map(
        (pair) => [describePair(pair), pair.netApy],
      ),
    ).toEqual([['ETH>USDC', 1.25]]);
  });
});
