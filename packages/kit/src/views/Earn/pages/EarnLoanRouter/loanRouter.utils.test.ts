import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import { buildReserveBorrowParams } from '../../../Borrow/pages/ReserveDetails/components/reservePosition.utils';

import {
  buildLoanRoutes,
  buildLoanRoutesForPicks,
  buildLoanSelectTokens,
  changeLoanPickNetwork,
  cutLoanAmount,
  fitsLoanDecimals,
  getLoanBorrowOptions,
  getLoanCardMetrics,
  getLoanForLtv,
  getLoanForPositionLtv,
  getLoanHealthTone,
  getLoanLtvBar,
  getLoanPlaces,
  getLoanRouteMetrics,
  getLoanRunAfterSupply,
  getLoanSteps,
  hasLoanSupplySettled,
  isLoanLtvOverCap,
  isLoanPlanStopped,
  isSameReserve,
  listLoanMarkets,
  listLoanSelectNetworks,
  listPickMarkets,
  loanOperationKey,
  parseLoanFigure,
  pickLoanBarPrices,
  pickLoanBorrowPick,
  pickLoanPayToken,
  rankLoanRoutes,
  scopeLoanPick,
  snapLoanLtv,
  stepLoanLtv,
  toLoanTxOutcome,
} from './loanRouter.utils';
import {
  getLoanPayPathForToken,
  getLoanWrappedFundingToken,
} from './loanWrappedFunding';

import type { ILoanRoute, ILoanRouteFacts } from './loanRouter.utils';
import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnAssetPick } from '../EarnAssetSelect/earnAssetSelect.utils';

const token = (symbol: string, address = `0x${symbol.toLowerCase()}`) => ({
  address,
  name: symbol,
  symbol,
  decimals: 18,
  logoURI: `${symbol}.png`,
  networkId: 'evm--1',
});

const supplyAsset = (
  symbol: string,
  { apy = '1', ltv = '78', canBeCollateral = true } = {},
) => ({
  reserveAddress: `0x${symbol.toLowerCase()}`,
  token: token(symbol),
  apyDetail: { apy },
  categories: [],
  canBeCollateral,
  liquidationLtv: ltv,
  walletBalance: { title: { text: '0' }, description: { text: '0' } },
  supplyButton: {},
});

const borrowAsset = (
  symbol: string,
  { apy = '4', borrowFactor = '1' } = {},
) => ({
  reserveAddress: `0x${symbol.toLowerCase()}`,
  token: token(symbol),
  apyDetail: { apy },
  categories: [],
  canBeBorrowed: true,
  available: { title: { text: '0' }, description: { text: '0' } },
  borrowButton: {},
  borrowFactor,
});

const market = (
  name: string,
  marketAddress: string,
  supply: ReturnType<typeof supplyAsset>[],
  borrow: ReturnType<typeof borrowAsset>[],
) =>
  ({
    market: {
      provider: 'aave',
      networkId: 'evm--1',
      name,
      logoURI: '',
      marketAddress,
      network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
    },
    reserves: {
      supplied: { assets: [] },
      borrowed: { assets: [] },
      supply: { assets: supply },
      borrow: { assets: borrow },
    },
  }) as unknown as IEarnDesktopMarketReserves;

const MARKETS = [
  market(
    'Core',
    '0xcore',
    [supplyAsset('WBTC', { apy: '0', ltv: '78' }), supplyAsset('USDC')],
    [borrowAsset('USDC', { apy: '4.5' }), borrowAsset('WBTC')],
  ),
  market(
    'Prime',
    '0xprime',
    [supplyAsset('WBTC', { apy: '0.1', ltv: '75' })],
    [borrowAsset('USDC', { apy: '3' })],
  ),
];

const BASE_ID = 'evm--8453';

describe('Aave native reserve wrapped funding', () => {
  const address = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const eth = {
    ...supplyAsset('ETH'),
    reserveAddress: '',
    token: token('ETH', ''),
  };
  const weth = {
    ...supplyAsset('WETH'),
    reserveAddress: address,
    token: token('WETH', address),
  };
  const usdc = borrowAsset('USDC');
  const source = market('Core', '0xcore', [eth, weth], [usdc]);
  const [nativeRoute] = buildLoanRoutes({
    markets: [source],
    collateralSymbol: 'ETH',
    borrowSymbol: 'USDC',
  });
  it('keeps a selected WETH loan when collateral changes to the stable class', () => {
    const current = {
      kind: 'token' as const,
      symbol: 'WETH',
      contractAddress: address,
      networkId: 'evm--1',
    };
    const entry = market(
      'Core',
      '0xcore',
      [supplyAsset('USDC')],
      [
        { ...borrowAsset('ETH'), reserveAddress: '', token: token('ETH', '') },
        {
          ...borrowAsset('WETH'),
          reserveAddress: address,
          token: token('WETH', address),
        },
      ],
    );
    expect(
      pickLoanBorrowPick({
        markets: [entry],
        directoryRouteKey: `aave:evm--1:0xcore|0xusdc|${address}`,
        current,
        collateral: { kind: 'class', assetClass: 'stable' },
        stableSymbols: new Set(['USDC']),
      }),
    ).toEqual(current);
  });

  it('keeps an explicit WETH directory pair distinct from the native ETH route', () => {
    const directoryRouteKey = `aave:evm--1:${source.market.marketAddress}|${address}|${usdc.reserveAddress}`;
    const picks = {
      markets: [source],
      collateral: { kind: 'token' as const, symbol: 'WETH' },
      borrow: { kind: 'token' as const, symbol: 'USDC' },
      stableSymbols: new Set<string>(),
    };
    expect(buildLoanRoutesForPicks(picks)).toEqual([]);
    expect(
      buildLoanSelectTokens({
        ...picks,
        side: 'borrow',
        directoryRouteKey,
      }).map((option) => option.symbol),
    ).toContain('USDC');
    expect(
      pickLoanBorrowPick({
        ...picks,
        current: picks.borrow,
        directoryRouteKey,
      }),
    ).toEqual(picks.borrow);
    expect(
      buildLoanRoutesForPicks({ ...picks, directoryRouteKey }),
    ).toMatchObject([
      { key: directoryRouteKey, collateral: { reserveAddress: address } },
    ]);
    // Switching the borrow side to an asset class keeps the directory WETH collateral route
    expect(
      buildLoanRoutesForPicks({
        ...picks,
        borrow: { kind: 'class', assetClass: 'stable' },
        stableSymbols: new Set(['USDC']),
        directoryRouteKey,
      }),
    ).toMatchObject([
      { collateral: { reserveAddress: address, symbol: 'WETH' } },
    ]);
    // WETH and ETH routes on the same Aave gateway market share the canonical supply operation key
    const [wethRoute] = buildLoanRoutesForPicks({
      ...picks,
      directoryRouteKey,
    });
    expect(
      loanOperationKey(
        {
          route: wethRoute,
          networkAccountId: 'account',
          accountAddress: '0xowner',
        },
        'supply',
      ),
    ).toBe(
      loanOperationKey(
        {
          route: nativeRoute,
          networkAccountId: 'account',
          accountAddress: '0xowner',
        },
        'supply',
      ),
    );
  });

  const payToken = {
    key: 'weth',
    accountId: 'account',
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
    token: { ...token('WETH', address), $key: 'weth', isNative: false },
  };

  it('binds the exact market ERC20 to the native position route', () => {
    expect(nativeRoute.collateral.reserveAddress).toBe('');
    expect(
      getLoanWrappedFundingToken({
        route: nativeRoute,
        payToken,
        accountId: 'account',
        markets: [source],
      }),
    ).toEqual(expect.objectContaining({ address, reserveAddress: address }));
  });

  it('binds the exact market native gateway reserve to a WETH directory route paid with native ETH', () => {
    const wethRoute: ILoanRoute = {
      ...nativeRoute,
      collateral: {
        ...nativeRoute.collateral,
        address,
        reserveAddress: address,
        symbol: 'WETH',
      },
    };
    const nativePayToken = {
      ...payToken,
      key: 'eth',
      token: {
        ...token('ETH', ''),
        $key: 'eth',
        isNative: true,
      },
    };
    const wrapped = getLoanWrappedFundingToken({
      route: wethRoute,
      payToken: nativePayToken,
      accountId: 'account',
      markets: [source],
    });
    expect(wrapped).toEqual(
      expect.objectContaining({
        symbol: 'ETH',
        address: '',
        reserveAddress: '',
        decimals: 18,
      }),
    );
    expect(
      getLoanPayPathForToken({
        route: wethRoute,
        payToken: nativePayToken,
        wrappedFundingToken: wrapped,
      }),
    ).toBe('direct');
    // Picker native token carrying a sentinel contractAddress still resolves via isNative
    expect(
      getLoanWrappedFundingToken({
        route: wethRoute,
        payToken: {
          ...nativePayToken,
          token: {
            ...nativePayToken.token,
            address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
          },
        },
        accountId: 'account',
        markets: [source],
      }),
    ).toEqual(expect.objectContaining({ address: '', reserveAddress: '' }));
    // Non-Aave markets (e.g. Morpho) and missing native gateway reserves do not substitute native ETH
    expect(
      getLoanWrappedFundingToken({
        route: {
          ...wethRoute,
          market: { ...wethRoute.market, provider: 'morpho' },
        },
        payToken: nativePayToken,
        accountId: 'account',
        markets: [
          {
            ...source,
            market: { ...source.market, provider: 'morpho' },
          },
        ],
      }),
    ).toBeUndefined();
    expect(
      getLoanWrappedFundingToken({
        route: wethRoute,
        payToken: nativePayToken,
        accountId: 'account',
        markets: [market('Core', '0xcore', [weth], [borrowAsset('USDC')])],
      }),
    ).toBeUndefined();
    expect(
      getLoanWrappedFundingToken({
        route: {
          ...wethRoute,
          collateral: {
            ...wethRoute.collateral,
            address: '0xother',
            reserveAddress: '0xother',
          },
        },
        payToken: nativePayToken,
        accountId: 'account',
        markets: [source],
      }),
    ).toBeUndefined();
  });

  it('rejects wrong account, network, contract and missing market reserve', () => {
    const check = (
      overrides: Partial<Parameters<typeof getLoanWrappedFundingToken>[0]>,
    ) =>
      getLoanWrappedFundingToken({
        route: nativeRoute,
        payToken,
        accountId: 'account',
        markets: [source],
        ...overrides,
      });
    expect(check({ accountId: 'other' })).toBeUndefined();
    expect(
      check({ payToken: { ...payToken, networkId: 'evm--8453' } }),
    ).toBeUndefined();
    expect(
      check({
        payToken: {
          ...payToken,
          token: { ...payToken.token, address: '0xother' },
        },
      }),
    ).toBeUndefined();
    expect(
      check({
        markets: [
          market('Other', '0xother', [eth, weth], [borrowAsset('USDC')]),
        ],
      }),
    ).toBeUndefined();
    expect(
      check({
        markets: [market('Core', '0xcore', [eth], [borrowAsset('USDC')])],
      }),
    ).toBeUndefined();
    expect(getLoanPayPathForToken({ route: nativeRoute, payToken })).toBe(
      'swap',
    );
    expect(
      getLoanPayPathForToken({
        route: nativeRoute,
        payToken,
        wrappedFundingToken: check({}),
      }),
    ).toBe('direct');
  });

  it('binds payment to the selected network, native identity and ERC20 contract', () => {
    const route = {
      ...nativeRoute,
      collateral: {
        ...nativeRoute.collateral,
        address,
        reserveAddress: address,
        symbol: 'WETH',
      },
    };
    const pick = (
      contract: string,
      isNative = false,
      networkId = 'evm--1',
    ) => ({
      ...payToken,
      networkId,
      token: { ...payToken.token, address: contract, isNative },
    });
    expect(getLoanPayPathForToken({ route })).toBe('direct');
    expect(
      getLoanPayPathForToken({ route, payToken: pick(address.toUpperCase()) }),
    ).toBe('direct');
    expect(getLoanPayPathForToken({ route, payToken: pick('0xother') })).toBe(
      'swap',
    );
    expect(getLoanPayPathForToken({ route, payToken: pick('', true) })).toBe(
      'swap',
    );
    expect(
      getLoanPayPathForToken({ route: nativeRoute, payToken: pick('', true) }),
    ).toBe('direct');
    expect(
      getLoanPayPathForToken({
        route,
        payToken: pick(address, false, BASE_ID),
      }),
    ).toBe('bridge');
  });

  it('does not spend native SOL for a selected token named WSOL', () => {
    const solRoute: ILoanRoute = {
      ...nativeRoute,
      market: {
        ...nativeRoute.market,
        provider: 'Kamino',
        networkId: 'sol--101',
      },
      collateral: {
        ...nativeRoute.collateral,
        symbol: 'SOL',
        networkId: 'sol--101',
      },
    };
    const wrappedSol = {
      ...payToken,
      networkId: 'sol--101',
      token: { ...payToken.token, symbol: 'WSOL', networkId: 'sol--101' },
    };
    expect(
      getLoanPayPathForToken({ route: solRoute, payToken: wrappedSol }),
    ).toBe('swap');
  });
});

const facts = (overrides: Partial<ILoanRouteFacts> = {}): ILoanRouteFacts => ({
  hasAccount: true,
  networkAccountId: 'account',
  collateralPrice: 80_000,
  borrowPrice: 1,
  maxLtv: 0.73,
  liquidationLtv: 0.78,
  liquidity: 10_000_000,
  weightedCollateral: 0,
  debt: 0,
  collateralValue: 0,
  debtValue: 0,
  collateralSupplied: 0,
  collateralWeighted: 0,
  borrowableNow: 0,
  collateralAssets: [],
  debtAssets: [],
  positionNetValue: 0,
  positionAnnualNet: 0,
  canBorrowHere: true,
  ...overrides,
});

describe('buildLoanRoutes', () => {
  it('finds every market that takes the collateral and lends the loan', () => {
    const routes = buildLoanRoutes({
      markets: MARKETS,
      collateralSymbol: 'wbtc',
      borrowSymbol: 'USDC',
    });
    expect(routes.map((route) => route.market.marketAddress)).toEqual([
      '0xcore',
      '0xprime',
    ]);
    expect(routes[0].key).toBe('aave:evm--1:0xcore|0xwbtc|0xusdc');
    expect(routes[0].collateral.liquidationLtv).toBeCloseTo(0.78);
    expect(routes[1].borrow.borrowApy).toBe(3);
  });

  it('never pairs an asset with itself', () => {
    expect(
      buildLoanRoutes({
        markets: MARKETS,
        collateralSymbol: 'WBTC',
        borrowSymbol: 'WBTC',
      }),
    ).toEqual([]);
  });
});

describe('getLoanBorrowOptions', () => {
  it('lists what any market lends against the collateral, once each', () => {
    const options = getLoanBorrowOptions({
      markets: MARKETS,
      collateralSymbol: 'WBTC',
      stableSymbols: new Set(['USDC']),
    });
    expect(options.map((option) => option.symbol)).toEqual(['USDC']);
  });

  it('names every network a token is lent on, once each', () => {
    const arbitrum = market(
      'Arbitrum',
      '0xarb',
      [supplyAsset('WBTC')],
      [borrowAsset('USDC')],
    );
    arbitrum.market.networkId = 'evm--42161';
    arbitrum.market.network = {
      ...arbitrum.market.network,
      networkId: 'evm--42161',
      name: 'Arbitrum',
    };
    const options = getLoanBorrowOptions({
      markets: [...MARKETS, arbitrum],
      collateralSymbol: 'WBTC',
      stableSymbols: new Set(['USDC']),
    });
    expect(
      options.map((option) => option.networks.map((network) => network.name)),
    ).toEqual([['Ethereum', 'Arbitrum']]);
  });
});

// The same pair on a second network: Base lends USDC and DAI against WBTC,
// and takes ETH too
const onNetwork = (
  entry: IEarnDesktopMarketReserves,
  networkId: string,
  name: string,
) => {
  entry.market.networkId = networkId;
  entry.market.network = {
    ...entry.market.network,
    networkId,
    name,
    logoURI: `${name}.png`,
  };
  return entry;
};
const NETWORK_MARKETS = [
  ...MARKETS,
  onNetwork(
    market(
      'Base',
      '0xbase',
      [supplyAsset('WBTC', { apy: '0.2' }), supplyAsset('ETH')],
      [borrowAsset('USDC', { apy: '5' }), borrowAsset('DAI', { apy: '2.5' })],
    ),
    BASE_ID,
    'Base',
  ),
];
const STABLES = new Set(['USDC', 'DAI']);
const WBTC: IEarnAssetPick = { kind: 'token', symbol: 'WBTC' };
const USDC: IEarnAssetPick = { kind: 'token', symbol: 'USDC' };

describe('the network both picks are on', () => {
  it('retains the exact deposit and borrow contract and never silently substitutes their same-chain namesakes', () => {
    const exactSupply = {
      ...WBTC,
      networkId: 'evm--1',
      contractAddress: '0xaaaa',
    } as const;
    const exactBorrow = {
      ...USDC,
      networkId: 'evm--1',
      contractAddress: '0xbbbb',
    } as const;
    const source = (
      name: string,
      collateralAddress: string,
      borrowAddress: string,
    ) =>
      market(
        name,
        name,
        [{ ...supplyAsset('WBTC'), token: token('WBTC', collateralAddress) }],
        [{ ...borrowAsset('USDC'), token: token('USDC', borrowAddress) }],
      );
    const good = source('good', '0xAAAA', '0xBBBB');
    const wrongCollateral = source('wrong collateral', '0xdifferent', '0xbbbb');
    const wrongBorrow = source('wrong borrow', '0xaaaa', '0xdifferent');
    expect(scopeLoanPick(exactSupply)).toEqual(exactSupply);
    expect(scopeLoanPick(exactBorrow, 'evm--1')).toEqual(exactBorrow);
    expect(changeLoanPickNetwork(exactBorrow, BASE_ID)).toEqual({
      ...USDC,
      networkId: BASE_ID,
    });
    const routes = buildLoanRoutesForPicks({
      markets: [good, wrongCollateral, wrongBorrow],
      collateral: exactSupply,
      borrow: exactBorrow,
      stableSymbols: STABLES,
    });
    expect(routes.map((route) => route.market.name)).toEqual(['good']);
    const choose = (markets: IEarnDesktopMarketReserves[]) =>
      pickLoanBorrowPick({
        markets,
        collateral: exactSupply,
        current: exactBorrow,
        stableSymbols: STABLES,
      });
    expect(choose([good, wrongBorrow])).toEqual(exactBorrow);
    expect(choose([wrongBorrow])).toBeUndefined();
    expect(choose([wrongCollateral])).toBeUndefined();
  });

  it('compares reserve addresses according to the market network', () => {
    const a = { reserveAddress: 'AbC', symbol: 'USDC' };
    const b = { ...a, reserveAddress: 'abc' };
    expect(isSameReserve(a, b, 'sol--101')).toBe(false);
    expect(isSameReserve(a, b, 'evm--1')).toBe(true);
  });

  it('puts a pick on one network, or back on every network', () => {
    expect(scopeLoanPick(WBTC, BASE_ID)).toEqual({
      kind: 'token',
      symbol: 'WBTC',
      networkId: BASE_ID,
    });
    expect(
      scopeLoanPick({
        kind: 'class',
        assetClass: 'stable',
        networkId: BASE_ID,
      }),
    ).toEqual({ kind: 'class', assetClass: 'stable' });
  });

  it("lists every network's markets, or the picks' network alone", () => {
    const routesOn = (networkId?: string) =>
      buildLoanRoutesForPicks({
        markets: NETWORK_MARKETS,
        collateral: scopeLoanPick(WBTC, networkId),
        borrow: scopeLoanPick(USDC, networkId),
        stableSymbols: STABLES,
      }).map((route) => route.market.marketAddress);
    expect(routesOn()).toEqual(['0xcore', '0xprime', '0xbase']);
    expect(routesOn(BASE_ID)).toEqual(['0xbase']);
    expect(routesOn('evm--1')).toEqual(['0xcore', '0xprime']);
  });

  it('keeps the loan where the network lends it, else one lent there', () => {
    const dai: IEarnAssetPick = { kind: 'token', symbol: 'DAI' };
    const pick = (networkId?: string) =>
      pickLoanBorrowPick({
        markets: NETWORK_MARKETS,
        collateral: WBTC,
        current: dai,
        stableSymbols: STABLES,
        networkId,
      });
    // Only Base lends DAI against WBTC
    expect(pick()).toEqual(dai);
    expect(pick(BASE_ID)).toEqual(dai);
    expect(pick('evm--1')).toEqual(USDC);
  });

  it('falls back to the cheapest stable token the network lends', () => {
    const ARBITRUM_ID = 'evm--42161';
    // Aave Arbitrum as it lent against ETH on 11-05: GHO comes first by
    // name, USDC is cheaper
    const markets = [
      onNetwork(
        market(
          'Arbitrum',
          '0xarbitrum',
          [supplyAsset('ETH')],
          [
            borrowAsset('GHO', { apy: '4.57' }),
            borrowAsset('USDC', { apy: '4.16' }),
            borrowAsset('WBTC', { apy: '0.31' }),
          ],
        ),
        ARBITRUM_ID,
        'Arbitrum',
      ),
    ];
    expect(
      pickLoanBorrowPick({
        markets,
        collateral: { kind: 'token', symbol: 'ETH' },
        current: { kind: 'token', symbol: 'USDtb' },
        stableSymbols: new Set(['GHO', 'USDC', 'USDtb']),
        networkId: ARBITRUM_ID,
      }),
    ).toEqual(USDC);
  });
});

describe("Morpho's markets, one per pair (OK-70493)", () => {
  const pairToken = (symbol: string) => ({
    reserveAddress: `0x${symbol.toLowerCase()}`,
    symbol,
    logoURI: `${symbol}.png`,
  });
  const pair = (
    collateral: string,
    loan: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    marketAddress: `0x${collateral}-${loan}`,
    marketName: `${collateral} / ${loan} · 86%`,
    collateral: pairToken(collateral),
    loan: pairToken(loan),
    // Earn takes deposits in a few of the markets that lend
    canSupply: false,
    canBorrow: true,
    borrowApy: '3.5',
    liquidationLtv: '86',
    ...overrides,
  });
  const morpho = (pairs: ReturnType<typeof pair>[]) => {
    const entry = onNetwork(
      market('Morpho Market', '0xmorpho', [], []),
      BASE_ID,
      'Base',
    );
    entry.market.provider = 'morpho-market';
    return {
      ...entry,
      reserves: { ...entry.reserves, pairs },
    } as IEarnDesktopMarketReserves;
  };
  const entry = morpho([
    pair('WBTC', 'USDC'),
    pair('WETH', 'USDC', { canSupply: true, canBorrow: false }),
    pair('ARB', 'USDC', { liquidationLtv: '0' }),
  ]);
  const listed = listLoanMarkets([...MARKETS, entry]);
  const picks = {
    markets: listed,
    collateral: WBTC,
    borrow: USDC,
    stableSymbols: STABLES,
  };

  it('lists each pair as a market of its own, and the others as they are', () => {
    expect(listed.slice(0, 2)).toEqual(MARKETS);
    expect(
      listed
        .slice(2)
        .map(({ market: item, reserves, listing }) => [
          item.marketAddress,
          item.name,
          item.network.name,
          reserves,
          listing?.entry,
        ]),
    ).toEqual(
      ['WBTC', 'WETH', 'ARB'].map((symbol) => [
        `0x${symbol}-USDC`,
        `${symbol} / USDC · 86%`,
        'Base',
        undefined,
        entry.market,
      ]),
    );
  });

  it('says once that a whole entry failed since', () => {
    expect(
      listLoanMarkets([{ ...entry, reservesUnavailable: true }]).filter(
        (item) => item.reservesUnavailable,
      ),
    ).toEqual([{ market: entry.market, reservesUnavailable: true }]);
  });

  it('counts a pair for the picks it lends to, before it is read in full', () => {
    const addressesFor = (
      collateral: IEarnAssetPick,
      borrow: IEarnAssetPick = USDC,
    ) =>
      listPickMarkets({ ...picks, collateral, borrow }).map(
        (item) => item.market.marketAddress,
      );
    expect(addressesFor(WBTC)).toEqual(['0xcore', '0xprime', '0xWBTC-USDC']);
    expect(addressesFor({ ...WBTC, networkId: BASE_ID })).toEqual([
      '0xWBTC-USDC',
    ]);
    expect(
      addressesFor(
        { kind: 'class', assetClass: 'btc' },
        { kind: 'class', assetClass: 'stable' },
      ),
    ).toEqual(['0xcore', '0xprime', '0xWBTC-USDC']);
    // Not lent against, and no collateral at a zero limit
    expect(addressesFor({ kind: 'token', symbol: 'WETH' })).toEqual([]);
    expect(addressesFor({ kind: 'token', symbol: 'ARB' })).toEqual([]);
    // No route until its reserves are read
    expect(
      buildLoanRoutesForPicks(picks).map((route) => route.market.marketAddress),
    ).toEqual(['0xcore', '0xprime']);
  });

  it('names its route after the protocol, with the pair and limit under it', () => {
    const [route] = buildLoanRoutesForPicks({
      ...picks,
      markets: listed
        .filter((item) => item.listing)
        .slice(0, 1)
        .map((item) => ({
          ...item,
          reserves: market('', '', [supplyAsset('WBTC')], [borrowAsset('USDC')])
            .reserves,
        })),
    });
    expect(route).toMatchObject({
      key: 'morpho-market:evm--8453:0xwbtc-usdc|0xwbtc|0xusdc',
      marketLabel: 'Morpho',
      marketPair: 'WBTC / USDC 86%',
    });
  });

  it('offers its tokens in both selectors, with its borrow rate', () => {
    const supply = buildLoanSelectTokens({
      markets: listed,
      side: 'supply',
      stableSymbols: STABLES,
    });
    expect(
      supply
        .find((item) => item.symbol === 'WBTC')
        ?.networks.map((item) => item.id),
    ).toEqual(['evm--1', BASE_ID]);
    expect(supply.some((item) => item.symbol === 'ARB')).toBe(false);
    const borrow = buildLoanSelectTokens({
      markets: listed,
      side: 'borrow',
      collateral: { ...WBTC, networkId: BASE_ID },
      stableSymbols: STABLES,
    });
    expect(borrow.map((item) => [item.symbol, item.networks[0].rate])).toEqual([
      ['USDC', 3.5],
    ]);
    expect(
      pickLoanBorrowPick({
        markets: listed,
        collateral: WBTC,
        current: USDC,
        stableSymbols: STABLES,
        networkId: BASE_ID,
      }),
    ).toEqual(USDC);
  });
});

describe('buildLoanSelectTokens', () => {
  it('preserves Solana mint case and deduplicates EVM addresses by network rules', () => {
    const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const makeMarket = (networkId: string, address: string) => {
      const collateral = supplyAsset('USDC');
      collateral.token.address = address;
      collateral.token.networkId = networkId;
      return onNetwork(
        market(
          'Test',
          `${networkId}-${address}`,
          [collateral],
          [borrowAsset('SOL')],
        ),
        networkId,
        networkId,
      );
    };
    const markets = [
      makeMarket('sol--101', mint),
      makeMarket('sol--101', mint),
      makeMarket('sol--101', mint.toLowerCase()),
      makeMarket('evm--1', '0xAbCd'),
      makeMarket('evm--1', '0xaBcD'),
    ];
    const tokens = buildLoanSelectTokens({
      markets,
      side: 'supply',
      stableSymbols: STABLES,
    });
    expect(tokens.find((item) => item.symbol === 'USDC')?.addresses).toEqual([
      { networkId: 'sol--101', address: mint },
      { networkId: 'sol--101', address: mint.toLowerCase() },
      { networkId: 'evm--1', address: '0xAbCd' },
    ]);
  });

  it('gives each network what the wallet holds there, and the total on every network', () => {
    const holdings = new Map([
      [
        'WBTC',
        new Map([
          ['evm--1', { amount: '0.5', fiatValueUsd: '40000' }],
          [BASE_ID, { amount: '0.25', fiatValueUsd: '20000' }],
        ]),
      ],
      // Held where no market takes it: in the total (Pay with bridges it),
      // on no network's line
      ['ETH', new Map([['evm--1', { amount: '1', fiatValueUsd: '3000' }]])],
    ]);
    const tokens = buildLoanSelectTokens({
      markets: NETWORK_MARKETS,
      side: 'supply',
      stableSymbols: STABLES,
      holdings,
    });
    const wbtc = tokens.find((item) => item.symbol === 'WBTC');
    expect(
      wbtc?.networks.map((network) => [
        network.id,
        network.balance,
        network.fiatValue,
      ]),
    ).toEqual([
      ['evm--1', '0.5', 40_000],
      [BASE_ID, '0.25', 20_000],
    ]);
    expect(wbtc?.balance).toBe('0.75');
    expect(wbtc?.fiatValue).toBe(60_000);
    const eth = tokens.find((item) => item.symbol === 'ETH');
    expect(eth?.networks.map((network) => network.id)).toEqual([BASE_ID]);
    expect(eth?.balance).toBe('1');
    expect(eth?.fiatValue).toBe(3000);
    expect(eth?.networks[0].balance).toBeUndefined();
  });

  it('gives each network its lowest borrow rate, and the lowest of all', () => {
    const tokens = buildLoanSelectTokens({
      markets: NETWORK_MARKETS,
      side: 'borrow',
      collateral: WBTC,
      stableSymbols: STABLES,
    });
    const usdc = tokens.find((item) => item.symbol === 'USDC');
    // Core 4.5% and Prime 3% on Ethereum, 5% on Base
    expect(usdc?.networks.map((network) => [network.id, network.rate])).toEqual(
      [
        ['evm--1', 3],
        [BASE_ID, 5],
      ],
    );
    expect(usdc?.rate).toBe(3);
    const dai = tokens.find((item) => item.symbol === 'DAI');
    expect(dai?.networks.map((network) => network.id)).toEqual([BASE_ID]);
    expect(dai?.rate).toBe(2.5);
  });

  it("orders both sides' network columns the same, each with its own", () => {
    const borrowTokens = buildLoanSelectTokens({
      markets: NETWORK_MARKETS,
      side: 'borrow',
      collateral: WBTC,
      stableSymbols: STABLES,
    });
    const order = [
      { id: BASE_ID, name: 'Base', logoURI: '' },
      { id: 'evm--1', name: 'Ethereum', logoURI: '' },
    ];
    const idsOf = (
      networks: ReturnType<typeof listLoanSelectNetworks>,
    ): string[] => networks.map((network) => network.id);
    expect(
      idsOf(listLoanSelectNetworks({ order, tokens: borrowTokens })),
    ).toEqual([BASE_ID, 'evm--1']);
    expect(
      idsOf(
        listLoanSelectNetworks({
          order,
          tokens: borrowTokens.filter((item) => item.symbol === 'DAI'),
        }),
      ),
    ).toEqual([BASE_ID]);
    // A network the order lacks comes after it
    expect(
      idsOf(
        listLoanSelectNetworks({ order: [order[1]], tokens: borrowTokens }),
      ),
    ).toEqual(['evm--1', BASE_ID]);
  });
});

describe('Pay with across networks', () => {
  const held = (
    symbol: string,
    networkId: string,
    amount: string,
    fiatValueUsd: string,
  ) => ({
    key: `${networkId}|${symbol}`,
    networkId,
    token: { symbol },
    amount,
    fiatValueUsd,
  });
  const wallet = [
    held('WETH', 'evm--1', '0.001', '3'),
    held('USDC', 'evm--1', '500', '500'),
    held('ETH', BASE_ID, '0.01', '30'),
  ];

  it('starts on the largest holding of the collateral, on any network', () => {
    expect(pickLoanPayToken(wallet, 'WETH')?.key).toBe(`${BASE_ID}|ETH`);
  });

  // LOANS-01: a bridge from another network can't run, so the market's own
  // network comes first
  it("starts on the market's network: the collateral, else what swaps into it", () => {
    // The smaller holding of the collateral there beats a larger one elsewhere
    expect(pickLoanPayToken(wallet, 'WETH', 'evm--1')?.key).toBe('evm--1|WETH');
    // Its wrapped twin there counts as the collateral
    expect(pickLoanPayToken(wallet, 'ETH', 'evm--1')?.key).toBe('evm--1|WETH');
    // No collateral there: the largest holding there, which a swap turns
    // into it, not the collateral on another network
    expect(pickLoanPayToken(wallet, 'WBTC', BASE_ID)?.key).toBe(
      `${BASE_ID}|ETH`,
    );
    expect(pickLoanPayToken(wallet, 'WBTC', 'evm--1')?.key).toBe('evm--1|USDC');
  });

  it('starts on another network only with nothing held on the market network', () => {
    expect(pickLoanPayToken(wallet, 'WETH', 'evm--42161')?.key).toBe(
      `${BASE_ID}|ETH`,
    );
    expect(pickLoanPayToken(wallet, 'WBTC', 'evm--42161')?.key).toBe(
      'evm--1|USDC',
    );
  });

  it('else starts on the largest holding of anything', () => {
    expect(pickLoanPayToken(wallet, 'WBTC')?.key).toBe('evm--1|USDC');
    expect(pickLoanPayToken(wallet, '')?.key).toBe('evm--1|USDC');
    expect(pickLoanPayToken([], 'WBTC')).toBeUndefined();
  });

  it('compares one asset by amount where no value is known', () => {
    const unpriced = [
      held('ETH', 'evm--1', '0.001', '0'),
      held('ETH', 'evm--42161', '0.5', '0'),
      held('ETH', BASE_ID, '0.5', '0'),
    ];
    // Equal amounts keep the list's order
    expect(pickLoanPayToken(unpriced, 'ETH')?.key).toBe('evm--42161|ETH');
  });
});

describe('getLoanRouteMetrics', () => {
  const [core] = buildLoanRoutes({
    markets: MARKETS,
    collateralSymbol: 'WBTC',
    borrowSymbol: 'USDC',
  });

  it('works out the plan at the chosen LTV before amounts are typed', () => {
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: facts(),
      collateralAmount: '',
      borrowAmount: '',
      ltvStage: 0.5,
    });
    // (0 - 4.5 x 0.5) / 0.5
    expect(metrics.netApy).toBeCloseTo(-4.5);
    expect(metrics.ltv).toBe(0.5);
    expect(metrics.block).toBeUndefined();
  });

  it('works out the health factor and liquidation price for the amounts', () => {
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: facts(),
      collateralAmount: '1',
      borrowAmount: '40000',
    });
    // 80,000 x 0.78 / 40,000
    expect(metrics.healthFactor).toBeCloseTo(1.56);
    // 40,000 / (1 x 0.78)
    expect(metrics.liquidationPrice).toBeCloseTo(51_282.05, 1);
    expect(metrics.ltv).toBeCloseTo(0.5);
    // 80,000 x 0.73
    expect(metrics.maxBorrow).toBeCloseTo(58_400);
    expect(metrics.annualNet).toBeCloseTo(-1800);
  });

  it('says why a market can not take the loan', () => {
    const over = getLoanRouteMetrics({
      route: core,
      facts: facts(),
      collateralAmount: '1',
      borrowAmount: '60000',
    });
    // With what the LTV would be: 60,000 / 80,000
    expect(over.block).toEqual({ kind: 'maxLtv', maxLtv: 0.73, ltv: 0.75 });

    const dry = getLoanRouteMetrics({
      route: core,
      facts: facts({ liquidity: 1000 }),
      collateralAmount: '1',
      borrowAmount: '40000',
    });
    expect(dry.block).toEqual({ kind: 'liquidity', liquidity: 1000 });

    const eMode = getLoanRouteMetrics({
      route: core,
      facts: facts({ canBorrowHere: false, eModeLabel: 'ETH correlated' }),
      collateralAmount: '1',
      borrowAmount: '1',
    });
    expect(eMode.block).toEqual({
      kind: 'borrowable',
      eModeLabel: 'ETH correlated',
    });

    const noAccount = getLoanRouteMetrics({
      route: core,
      facts: facts({ hasAccount: false, networkAccountId: undefined }),
      collateralAmount: '',
      borrowAmount: '',
    });
    expect(noAccount.block).toEqual({ kind: 'account' });
  });

  it('checks a loan against the position alone, and holds it without its figures', () => {
    const position = {
      weightedCollateral: 7800,
      debt: 2000,
      collateralValue: 10_000,
      debtValue: 2000,
      borrowableNow: 3000,
    };
    const borrowOnly = (
      overrides: Partial<ILoanRouteFacts> | undefined,
      borrowAmount: string,
    ) =>
      getLoanRouteMetrics({
        route: core,
        facts: overrides ? facts(overrides) : undefined,
        collateralAmount: '',
        borrowAmount,
      });
    // Without the figures or the prices nothing could check it
    expect(borrowOnly(undefined, '100').block).toEqual({
      kind: 'dataUnavailable',
    });
    expect(
      borrowOnly(
        { ...position, collateralPrice: undefined, borrowPrice: undefined },
        '100',
      ).block,
    ).toEqual({ kind: 'dataUnavailable' });
    // The collateral's Max LTV missing, what the account can borrow now
    // still limits the loan: (2000 + 3000) / 10,000
    const within = borrowOnly({ ...position, maxLtv: undefined }, '3000');
    expect(within.maxBorrow).toBeCloseTo(3000);
    expect(within.maxLtv).toBeCloseTo(0.5);
    expect(within.block).toBeUndefined();
    expect(
      borrowOnly({ ...position, maxLtv: undefined }, '3500').block,
    ).toEqual({ kind: 'maxLtv', maxLtv: 0.5, ltv: 0.55 });
    // Nothing to borrow against and no Max LTV to name
    expect(borrowOnly({ maxLtv: undefined }, '100').block).toEqual({
      kind: 'dataUnavailable',
    });
    // Nothing typed stays unchecked
    expect(borrowOnly(undefined, '').block).toBeUndefined();
  });

  it('counts the position already in the market', () => {
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: facts({
        weightedCollateral: 10_000,
        debt: 5000,
        collateralValue: 12_500,
        debtValue: 5000,
        borrowableNow: 4000,
      }),
      collateralAmount: '1',
      borrowAmount: '10000',
    });
    expect(metrics.healthFactorBefore).toBeCloseTo(2);
    // (10,000 + 62,400) / 15,000
    expect(metrics.healthFactor).toBeCloseTo(4.8267, 3);
    // The whole position's: 5,000 / 12,500, then 15,000 / 92,500
    expect(metrics.ltvBefore).toBeCloseTo(0.4);
    expect(metrics.ltv).toBeCloseTo(0.1622, 3);
    // (5,000 + 4,000 + 58,400) / 92,500
    expect(metrics.maxLtv).toBeCloseTo(0.7286, 3);
  });

  it('counts nothing new toward a loan where the collateral is switched off', () => {
    const position = facts({
      weightedCollateral: 10_000,
      debt: 5000,
      collateralValue: 12_500,
      debtValue: 5000,
      borrowableNow: 4000,
      // WBTC supplied already with its collateral switch off
      collateralSupplied: 0.5,
      collateralOff: true,
    });
    const withSupply = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1',
      borrowAmount: '1000',
    });
    // The new WBTC adds no borrowing power: only what the account can
    // borrow now
    expect(withSupply.maxBorrow).toBeCloseTo(4000);
    // 10,000 / (5,000 + 1,000)
    expect(withSupply.healthFactor).toBeCloseTo(1.6667, 3);
    // It can't be seized, so it has no liquidation price
    expect(withSupply.liquidationPrice).toBeUndefined();
    // 6,000 / 12,500 and (5,000 + 4,000) / 12,500
    expect(withSupply.ltv).toBeCloseTo(0.48);
    expect(withSupply.maxLtv).toBeCloseTo(0.72);
    expect(withSupply.block).toEqual({ kind: 'collateralOff' });
    expect(isLoanPlanStopped(withSupply.block, false)).toBe(true);

    // A loan the rest of the position covers doesn't need it
    expect(
      getLoanRouteMetrics({
        route: core,
        facts: position,
        collateralAmount: '',
        borrowAmount: '1000',
      }).block,
    ).toBeUndefined();
    // Past that, turning the switch on is what it takes
    expect(
      getLoanRouteMetrics({
        route: core,
        facts: position,
        collateralAmount: '',
        borrowAmount: '5000',
      }).block,
    ).toEqual({ kind: 'collateralOff' });

    // A supply alone still goes in, and still backs nothing
    const supplyAlone = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1',
      borrowAmount: '',
    });
    expect(supplyAlone.block).toBeUndefined();
    expect(supplyAlone.healthFactor).toBeCloseTo(2);
    expect(supplyAlone.liquidationPrice).toBeUndefined();
    expect(isLoanPlanStopped({ kind: 'collateralOff' }, true)).toBe(false);
  });

  it('blocks a loan past the position limit, at the limit the row shows', () => {
    const position = facts({
      weightedCollateral: 10_000,
      debt: 5000,
      collateralValue: 12_500,
      debtValue: 5000,
      borrowableNow: 4000,
    });
    // 4,000 + 58,400 more at most
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1',
      borrowAmount: '62500',
    });
    expect(metrics.block).toEqual({
      kind: 'maxLtv',
      maxLtv: metrics.maxLtv,
      ltv: metrics.ltv,
    });
    expect(metrics.ltv).toBeGreaterThan(metrics.maxLtv ?? 1);
  });

  it('shows a loan alone by what it costs a year, with no rate', () => {
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: facts({
        weightedCollateral: 100_000,
        debt: 0,
        collateralValue: 125_000,
        borrowableNow: 50_000,
      }),
      collateralAmount: '',
      borrowAmount: '1000',
      ltvStage: undefined,
    });
    expect(metrics.netApy).toBeUndefined();
    // 1,000 x 4.5%
    expect(metrics.annualNet).toBeCloseTo(-45);
    expect(metrics.block).toBeUndefined();
  });

  it('gives no rate to a plan that takes out more than it puts in', () => {
    const metrics = getLoanRouteMetrics({
      route: core,
      facts: facts({
        collateralPrice: 1,
        weightedCollateral: 100_000,
        collateralValue: 125_000,
        borrowableNow: 50_000,
      }),
      collateralAmount: '1000',
      borrowAmount: '2000',
    });
    // 1,000 x 0% - 2,000 x 4.5%
    expect(metrics.annualNet).toBeCloseTo(-90);
    expect(metrics.netApy).toBeUndefined();
  });

  it("gives the plan's own rate where the market holds no position", () => {
    const position = facts({
      collateralPrice: 1,
      weightedCollateral: 100_000,
      collateralValue: 125_000,
      borrowableNow: 50_000,
    });
    const within = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1000',
      borrowAmount: '700',
    });
    // (0 - 700 x 4.5%) / 300
    expect(within.netApy).toBeCloseTo(-10.5);
    expect(within.netApyBefore).toBeUndefined();
    // Past the pair's 73% it is still a rate
    const past = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1000',
      borrowAmount: '800',
    });
    // (0 - 800 x 4.5%) / 200
    expect(past.netApy).toBeCloseTo(-18);
    expect(past.annualNet).toBeCloseTo(-36);
    expect(past.block).toBeUndefined();
  });

  it("gives the whole position's rate, before and after, where it has one", () => {
    const position = facts({
      collateralPrice: 1,
      weightedCollateral: 100_000,
      collateralValue: 125_000,
      borrowableNow: 50_000,
      positionNetValue: 10_000,
      positionAnnualNet: 300,
    });
    const untyped = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '',
      borrowAmount: '',
    });
    expect(untyped.netApyBefore).toBeCloseTo(3);
    expect(untyped.netApy).toBeCloseTo(3);
    const typed = getLoanRouteMetrics({
      route: core,
      facts: position,
      collateralAmount: '1000',
      borrowAmount: '700',
    });
    // (300 - 700 x 4.5%) / (10,000 + 300)
    expect(typed.netApy).toBeCloseTo((300 - 31.5) / 103);
    expect(typed.netApyBefore).toBeCloseTo(3);
  });

  it('holds only a fresh pair to its limit before amounts are typed', () => {
    const fresh = getLoanRouteMetrics({
      route: core,
      facts: facts(),
      collateralAmount: '',
      borrowAmount: '',
      ltvStage: 0.75,
    });
    expect(fresh.block).toEqual({ kind: 'maxLtv', maxLtv: 0.73, ltv: 0.75 });
    expect(fresh.maxLtv).toBeCloseTo(0.73);

    const withPosition = getLoanRouteMetrics({
      route: core,
      facts: facts({
        weightedCollateral: 10_000,
        debt: 5000,
        collateralValue: 12_500,
        debtValue: 5000,
        borrowableNow: 4000,
      }),
      collateralAmount: '',
      borrowAmount: '',
      ltvStage: 0.75,
    });
    expect(withPosition.block).toBeUndefined();
  });

  it("lowers the limit by the loan token's borrow factor", () => {
    const [prime] = buildLoanRoutes({
      markets: [
        market(
          'Volatile',
          '0xvolatile',
          [supplyAsset('USDC', { ltv: '80' })],
          [borrowAsset('SOL', { borrowFactor: '1.25' })],
        ),
      ],
      collateralSymbol: 'USDC',
      borrowSymbol: 'SOL',
    });
    const metrics = getLoanRouteMetrics({
      route: prime,
      facts: facts({ collateralPrice: 1, borrowPrice: 1, maxLtv: 0.75 }),
      collateralAmount: '100',
      borrowAmount: '61',
    });
    expect(metrics.maxLtv).toBeCloseTo(0.6);
    expect(metrics.block).toEqual({ kind: 'maxLtv', maxLtv: 0.6, ltv: 0.61 });
  });
});

describe('rankLoanRoutes', () => {
  const route = (key: string) => ({ key, marketLabel: key }) as ILoanRoute;

  it('puts the markets that can take the loan first, best plan first', () => {
    const ranked = rankLoanRoutes([
      { route: route('a'), metrics: { netApy: 5, block: { kind: 'account' } } },
      { route: route('b'), metrics: { netApy: 1 } },
      { route: route('c'), metrics: { netApy: 3 } },
    ]);
    expect(ranked.map((item) => item.route.key)).toEqual(['c', 'b', 'a']);
  });

  it('keeps gains ahead of losses without comparing percentages to currency', () => {
    const ranked = rankLoanRoutes([
      { route: route('cost'), metrics: { annualNet: -2 } },
      { route: route('loss'), metrics: { netApy: -5, annualNet: -1 } },
      { route: route('gain'), metrics: { annualNet: 20 } },
      { route: route('rate'), metrics: { netApy: 1, annualNet: 2 } },
    ]);
    expect(ranked.map((item) => item.route.key)).toEqual([
      'rate',
      'gain',
      'loss',
      'cost',
    ]);
  });
});

describe('getLoanForLtv', () => {
  it('lends a share of the collateral value in the loan token', () => {
    expect(
      getLoanForLtv({
        collateralAmount: '2',
        ltv: 0.5,
        collateralPrice: 0.9998,
        borrowPrice: 2306.77,
        decimals: 18,
      }),
    ).toBe('0.00043341');
    expect(
      getLoanForLtv({
        collateralAmount: '',
        ltv: 0.5,
        collateralPrice: 1,
        borrowPrice: 1,
        decimals: 6,
      }),
    ).toBe('');
  });
});

describe('getLoanForPositionLtv', () => {
  it('lends what brings the whole position to the LTV', () => {
    // 0.5 x (7.02 + 1) - 2 = 2.01, at 2,000 a token
    expect(
      getLoanForPositionLtv({
        ltv: 0.5,
        collateralValue: 7.02,
        debtValue: 2,
        newCollateralValue: 1,
        borrowPrice: 2000,
        decimals: 18,
      }),
    ).toBe('0.001005');
  });

  it('rounds the loan as far as the LTV it gives still reads the same', () => {
    // 0.7 x (2.78 + 4.58) - 1.45 = 3.702 USDT at 1.0001: four places on
    // $7.36 of collateral
    expect(
      getLoanForPositionLtv({
        ltv: 0.7,
        collateralValue: 2.78,
        debtValue: 1.45,
        newCollateralValue: 4.58,
        borrowPrice: 1.0001,
        decimals: 6,
      }),
    ).toBe('3.7016');
    // One place on $10,000, whole tokens on $1,000,000
    expect(
      getLoanForPositionLtv({
        ltv: 0.5,
        collateralValue: 0,
        debtValue: 0,
        newCollateralValue: 10_000,
        borrowPrice: 1.0001,
        decimals: 6,
      }),
    ).toBe('4999.5');
    expect(
      getLoanForPositionLtv({
        ltv: 0.5,
        collateralValue: 0,
        debtValue: 0,
        newCollateralValue: 1_000_000,
        borrowPrice: 1.0001,
        decimals: 6,
      }),
    ).toBe('499950');
  });

  it('lends nothing at or below the debt already there', () => {
    expect(
      getLoanForPositionLtv({
        ltv: 0.2,
        collateralValue: 7.02,
        debtValue: 2,
        newCollateralValue: 1,
        borrowPrice: 2000,
        decimals: 18,
      }),
    ).toBe('');
  });
});

describe('getLoanPlaces', () => {
  it('keeps a small ETH loan to eight places and caps at the token', () => {
    expect(
      getLoanPlaces({ collateralValue: 4.58, borrowPrice: 2300, decimals: 18 }),
    ).toBe(8);
    expect(
      getLoanPlaces({ collateralValue: 4.58, borrowPrice: 1, decimals: 6 }),
    ).toBe(4);
    expect(
      getLoanPlaces({ collateralValue: 0, borrowPrice: 1, decimals: 6 }),
    ).toBe(6);
  });
});

describe('snapLoanLtv and stepLoanLtv', () => {
  const bounds = { lower: 0.1967, upper: 0.808 };

  it('lands a drag on whole percents, the floor and Max as stops', () => {
    expect(snapLoanLtv(0.7006, bounds)).toBeCloseTo(0.7, 10);
    expect(snapLoanLtv(0.806, bounds)).toBe(0.808);
    expect(snapLoanLtv(0.194, bounds)).toBe(0.1967);
    expect(snapLoanLtv(0.199, bounds)).toBeCloseTo(0.2, 10);
  });

  it('steps a key press to the next whole percent, or ten', () => {
    const step = (value: number, size: number, direction: 1 | -1) =>
      stepLoanLtv(value, { step: size, direction, ...bounds });
    expect(step(0.519, 0.01, 1)).toBeCloseTo(0.52, 10);
    expect(step(0.519, 0.01, -1)).toBeCloseTo(0.51, 10);
    expect(step(0.52, 0.01, 1)).toBeCloseTo(0.53, 10);
    expect(step(0.52, 0.01, -1)).toBeCloseTo(0.51, 10);
    expect(step(0.519, 0.1, 1)).toBeCloseTo(0.6, 10);
    expect(step(0.2, 0.01, -1)).toBe(0.1967);
    expect(step(0.8, 0.01, 1)).toBe(0.808);
  });
});

describe('amounts within the token decimals (LOANS-24)', () => {
  it('reads an amount with more decimals than the token as not fitting', () => {
    expect(fitsLoanDecimals('1.123456', 6)).toBe(true);
    expect(fitsLoanDecimals('1.1234567', 6)).toBe(false);
    expect(fitsLoanDecimals('1.', 6)).toBe(true);
    expect(fitsLoanDecimals('', 6)).toBe(true);
  });

  it('cuts an amount down to the decimals, and keeps one that fits', () => {
    expect(cutLoanAmount('1.123456789', 6)).toBe('1.123456');
    expect(cutLoanAmount('0.0000009', 6)).toBe('0');
    expect(cutLoanAmount('2.5', 6)).toBe('2.5');
    expect(cutLoanAmount('', 6)).toBe('');
  });
});

describe('isLoanLtvOverCap', () => {
  it('is past Max LTV only beyond it, as the bar dims', () => {
    expect(isLoanLtvOverCap(0.81, 0.8)).toBe(true);
    expect(isLoanLtvOverCap(0.8, 0.8)).toBe(false);
    expect(isLoanLtvOverCap(0.8 + 1e-12, 0.8)).toBe(false);
    expect(isLoanLtvOverCap(0.79, 0.8)).toBe(false);
    expect(isLoanLtvOverCap(0.81, undefined)).toBe(false);
    expect(isLoanLtvOverCap(undefined, 0.8)).toBe(false);
  });
});

describe('getLoanLtvBar', () => {
  const [core] = buildLoanRoutes({
    markets: MARKETS,
    collateralSymbol: 'WBTC',
    borrowSymbol: 'USDC',
  });

  it('starts the bar at the debt already in the market', () => {
    const bar = getLoanLtvBar({
      route: core,
      facts: facts({
        weightedCollateral: 5.68,
        debt: 2,
        collateralValue: 7.02,
        debtValue: 2,
      }),
      maxLtv: 0.7643,
      newCollateralValue: 1,
      loanValue: 0.5,
      previewLtv: 0.5,
    });
    // 2 / 8.02, then 2.5 / 8.02
    expect(bar.used).toBeCloseTo(0.2494, 3);
    expect(bar.value).toBeCloseTo(0.3117, 3);
    // (5.68 + 1 x 0.78) / 8.02
    expect(bar.liquidation).toBeCloseTo(0.8055, 3);
    expect(bar.cap).toBe(0.7643);
    expect(bar.isPreview).toBe(false);
  });

  it("shows a fresh pair's plan before anything backs it", () => {
    const bar = getLoanLtvBar({
      route: core,
      facts: facts(),
      maxLtv: 0.73,
      newCollateralValue: 0,
      loanValue: 0,
      previewLtv: 0.5,
    });
    expect(bar).toEqual({
      used: 0,
      value: 0.5,
      cap: 0.73,
      liquidation: 0.78,
      isPreview: true,
    });
  });

  it('puts nothing new behind the loan while the collateral is switched off', () => {
    const bar = getLoanLtvBar({
      route: core,
      facts: facts({
        weightedCollateral: 5.68,
        debt: 2,
        collateralValue: 7.02,
        debtValue: 2,
        collateralOff: true,
      }),
      maxLtv: 0.7643,
      newCollateralValue: 1,
      loanValue: 0.5,
      previewLtv: 0.5,
    });
    // 2 / 7.02, then 2.5 / 7.02: the supply backs none of it
    expect(bar.used).toBeCloseTo(0.2849, 3);
    expect(bar.value).toBeCloseTo(0.3561, 3);
    // 5.68 / 7.02
    expect(bar.liquidation).toBeCloseTo(0.8091, 3);
  });
});

describe('a plan without a loan', () => {
  const [core, prime] = buildLoanRoutes({
    markets: MARKETS,
    collateralSymbol: 'WBTC',
    borrowSymbol: 'USDC',
  });

  it('meets no loan limit and earns the supply rate', () => {
    const metrics = getLoanRouteMetrics({
      route: prime,
      facts: facts({ liquidity: 10, maxLtv: 0.1 }),
      collateralAmount: '1',
      borrowAmount: '',
    });
    expect(metrics.block).toBeUndefined();
    expect(metrics.netApy).toBeCloseTo(0.1);
    // 80,000 x 0.1%
    expect(metrics.annualNet).toBeCloseTo(80);
    expect(metrics.healthFactor).toBeUndefined();
    expect(metrics.liquidationPrice).toBeUndefined();
  });

  it('is stopped only where the account can not use the network', () => {
    const blocks = [
      { kind: 'borrowable' },
      { kind: 'liquidity', liquidity: 10 },
      { kind: 'maxLtv', maxLtv: 0.4, ltv: 0.5 },
    ] as const;
    blocks.forEach((block) => {
      expect(isLoanPlanStopped(block, true)).toBe(false);
      expect(isLoanPlanStopped(block, false)).toBe(true);
    });
    expect(isLoanPlanStopped({ kind: 'account' }, true)).toBe(true);
    expect(isLoanPlanStopped({ kind: 'account' }, false)).toBe(true);
    expect(isLoanPlanStopped(undefined, false)).toBe(false);
  });

  it("keeps the card's reason where the reference loan doesn't fit", () => {
    const metrics = getLoanCardMetrics({
      route: core,
      facts: facts({ liquidity: 10 }),
      collateralAmount: '1',
      borrowAmount: '',
      ltvStage: 0,
      isReference: true,
    });
    // 40,000 at 50% LTV, past the 10 left
    expect(metrics.block).toEqual({ kind: 'liquidity', liquidity: 10 });
    expect(isLoanPlanStopped(metrics.block, true)).toBe(false);
  });
});

describe('getLoanCardMetrics', () => {
  const [highSupply, lowBorrow] = buildLoanRoutes({
    markets: [
      market(
        'Steep',
        '0xsteep',
        [supplyAsset('WBTC', { apy: '2' })],
        [borrowAsset('USDC', { apy: '10' })],
      ),
      market(
        'Cheap',
        '0xcheap',
        [supplyAsset('WBTC', { apy: '1' })],
        [borrowAsset('USDC', { apy: '2' })],
      ),
    ],
    collateralSymbol: 'WBTC',
    borrowSymbol: 'USDC',
  });

  const rank = (isReference: boolean, collateralAmount = '1') =>
    rankLoanRoutes(
      [highSupply, lowBorrow].map((route) => ({
        route,
        metrics: getLoanCardMetrics({
          route,
          facts: facts(),
          collateralAmount,
          borrowAmount: '',
          ltvStage: 0,
          isReference,
        }),
      })),
    ).map((item) => item.route.marketLabel);

  it('compares the markets at half the collateral until a loan is typed', () => {
    const steep = getLoanCardMetrics({
      route: highSupply,
      facts: facts(),
      collateralAmount: '1',
      borrowAmount: '',
      ltvStage: 0,
      isReference: true,
    });
    expect(steep.ltv).toBeCloseTo(0.5);
    // (2 - 10 x 0.5) / 0.5
    expect(steep.netApy).toBeCloseTo(-6);
    // The pair at 50% LTV: the cheaper loan wins, as on the Loans list
    expect(rank(true)).toEqual([lowBorrow.marketLabel, highSupply.marketLabel]);
    expect(rank(true, '')).toEqual([
      lowBorrow.marketLabel,
      highSupply.marketLabel,
    ]);
    // A supply alone would put the higher supply rate first
    expect(rank(false)).toEqual([
      highSupply.marketLabel,
      lowBorrow.marketLabel,
    ]);
  });

  it("gives the pair's own rate with nothing typed, a position or not", () => {
    const position = facts({
      collateralPrice: 1,
      weightedCollateral: 100_000,
      collateralValue: 125_000,
      borrowableNow: 50_000,
      positionNetValue: 10_000,
      positionAnnualNet: 300,
    });
    const reference = getLoanCardMetrics({
      route: lowBorrow,
      facts: position,
      collateralAmount: '',
      borrowAmount: '',
      ltvStage: 0,
      isReference: true,
    });
    // (1 - 2 x 0.5) / 0.5
    expect(reference.netApy).toBeCloseTo(0);
    expect(reference.netApyBefore).toBeCloseTo(3);
    const asTyped = getLoanCardMetrics({
      route: lowBorrow,
      facts: position,
      collateralAmount: '',
      borrowAmount: '',
      ltvStage: 0,
      isReference: false,
    });
    expect(asTyped.netApy).toBeCloseTo(3);
  });

  it('follows the loan once one is typed', () => {
    const metrics = getLoanCardMetrics({
      route: lowBorrow,
      facts: facts(),
      collateralAmount: '1',
      borrowAmount: '20000',
      isReference: false,
    });
    expect(metrics.ltv).toBeCloseTo(0.25);
  });

  const held = facts({
    collateralPrice: 3000,
    collateralValue: 10,
    weightedCollateral: 7.8,
    debt: 5,
    debtValue: 5,
    borrowableNow: 2.3,
    positionNetValue: 5,
    positionAnnualNet: -0.3,
  });
  const plan = {
    route: highSupply,
    facts: held,
    collateralAmount: '0.003',
    borrowAmount: '1',
  };

  it('compares just the new loan while the form and risk limits include the existing position', () => {
    const card = getLoanCardMetrics({ ...plan, isReference: false });
    const form = getLoanRouteMetrics(plan);
    // Supply earns 9 × 2%, borrowing costs 1 × 10%. The plan puts in 8 net.
    expect(card.annualNet).toBeCloseTo(0.08);
    expect(card.netApy).toBeCloseTo(1);
    expect(form.netApyBefore).toBeCloseTo(-6);
    expect(form.netApy).toBeCloseTo((-0.22 / 13) * 100);
    expect(card.healthFactor).toBeCloseTo((7.8 + 9 * 0.78) / 6);
    expect(card.ltv).toBeCloseTo(6 / 19);
    expect(card.maxBorrow).toBe(form.maxBorrow);
    expect(card.block).toBeUndefined();
  });

  it('orders cards by the displayed rate even if market prices reverse annual earnings', () => {
    const higherRate = getLoanCardMetrics({ ...plan, isReference: false });
    const higherIncome = getLoanCardMetrics({
      ...plan,
      route: lowBorrow,
      facts: facts({ collateralPrice: 3500 }),
      isReference: false,
    });
    expect(higherIncome.annualNet).toBeCloseTo(0.085);
    expect(higherIncome.netApy).toBeCloseTo((0.085 / 9.5) * 100);
    const ranked = rankLoanRoutes([
      { route: lowBorrow, metrics: higherIncome },
      { route: highSupply, metrics: higherRate },
    ]);
    expect(ranked[0].route).toBe(highSupply);
  });

  it('keeps a funded reference card at the pair rate and a borrow-only card at yearly cost', () => {
    const reference = getLoanCardMetrics({
      ...plan,
      borrowAmount: '',
      isReference: true,
    });
    expect(reference.netApy).toBeCloseTo(-6);
    const borrowOnly = { ...plan, collateralAmount: '' };
    const card = getLoanCardMetrics({ ...borrowOnly, isReference: false });
    expect(card.netApy).toBeUndefined();
    expect(card.annualNet).toBeCloseTo(-0.1);
    expect(getLoanRouteMetrics(borrowOnly).netApy).toBeCloseTo(-10);
  });

  it('does not substitute the existing rate for an unpriced loan', () => {
    const card = getLoanCardMetrics({
      ...plan,
      facts: { ...held, borrowPrice: undefined },
      isReference: false,
    });
    expect(card.block?.kind).toBe('dataUnavailable');
    expect(card.netApy).toBeUndefined();
    expect(card.annualNet).toBeUndefined();
  });

  it('shows annual cost when the supplied and borrowed values are exactly equal', () => {
    const equal = {
      ...plan,
      facts: { ...held, collateralPrice: 2001, borrowableNow: 100 },
      collateralAmount: '0.1',
      borrowAmount: '200.1',
      isReference: false,
    };
    const card = getLoanCardMetrics(equal);
    expect(card.netApy).toBeUndefined();
    expect(card.annualNet).toBeCloseTo(-16.008);
    const positive = getLoanCardMetrics({
      ...equal,
      borrowAmount: '200.099999',
    });
    expect(positive.netApy).toBeCloseTo(-1_600_799_990, 1);
  });

  it('preserves the rate for a small positive difference at token precision', () => {
    const card = getLoanCardMetrics({
      route: {
        ...highSupply,
        collateral: { ...highSupply.collateral, symbol: 'ETH', decimals: 18 },
        borrow: { ...highSupply.borrow, borrowApy: 2 },
      },
      facts: { ...held, collateralPrice: 2000, borrowableNow: 1000 },
      collateralAmount: '1.0000000000000001',
      borrowAmount: '2000',
      isReference: false,
    });
    expect(card.netApy).toBeCloseTo(2);
  });
});

describe('getLoanSteps', () => {
  const steps = (
    hasCollateral: boolean,
    hasLoan: boolean,
    conversion?: 'swap' | 'bridge',
    hasApproval = false,
  ) => getLoanSteps({ hasCollateral, hasLoan, conversion, hasApproval });

  it("names the window's own steps before anything is typed", () => {
    expect(steps(false, false)).toEqual(['supply', 'borrow']);
    expect(steps(false, false, 'swap')).toEqual(['swap', 'supply', 'borrow']);
    expect(steps(false, false, 'bridge')).toEqual([
      'bridge',
      'supply',
      'borrow',
    ]);
  });

  it('previews a direct loan only with usable credit and no new supply', () => {
    const empty = { hasCollateral: false, hasLoan: false, hasApproval: false };
    const credit = { ...empty, emptyFormBorrowLimit: '0.06484' };
    expect(getLoanSteps(credit)).toEqual(['borrow']);
    expect(getLoanSteps({ ...credit, hasCollateral: true })).toEqual([
      'supply',
    ]);
    expect(
      getLoanSteps({ ...credit, hasCollateral: true, hasLoan: true }),
    ).toEqual(['supply', 'borrow']);
    for (const limit of ['0', '', 'NaN', undefined]) {
      expect(getLoanSteps({ ...empty, emptyFormBorrowLimit: limit })).toEqual([
        'supply',
        'borrow',
      ]);
    }
  });

  it('runs a supply alone in one step, after a swap or an approval', () => {
    expect(steps(true, false)).toEqual(['supply']);
    expect(steps(true, false, 'swap')).toEqual(['swap', 'supply']);
    expect(steps(true, false, undefined, true)).toEqual(['approve', 'supply']);
  });

  it('runs the loan after the supply, or alone', () => {
    expect(steps(true, true)).toEqual(['supply', 'borrow']);
    expect(steps(true, true, undefined, true)).toEqual([
      'approve',
      'supply',
      'borrow',
    ]);
    // The allowance is read once the swap is in
    expect(steps(true, true, 'swap', true)).toEqual([
      'swap',
      'supply',
      'borrow',
    ]);
    expect(steps(false, true, 'swap')).toEqual(['borrow']);
  });

  it('bridges first where the collateral comes from another network', () => {
    expect(steps(true, false, 'bridge')).toEqual(['bridge', 'supply']);
    // The allowance is read once the bridge is in, on the market's network
    expect(steps(true, true, 'bridge', true)).toEqual([
      'bridge',
      'supply',
      'borrow',
    ]);
    // A loan alone borrows against what the market holds: nothing to bridge
    expect(steps(false, true, 'bridge')).toEqual(['borrow']);
  });
});

describe('after the supply', () => {
  it('reads the final status as what came of the supply', () => {
    expect(toLoanTxOutcome(EOnChainHistoryTxStatus.Success)).toBe('landed');
    expect(toLoanTxOutcome(EOnChainHistoryTxStatus.Failed)).toBe('failed');
    // The wait ran out
    expect(toLoanTxOutcome(EOnChainHistoryTxStatus.Pending)).toBe('pending');
    expect(toLoanTxOutcome(undefined)).toBe('pending');
  });

  it('never ends a failed supply as supplied, with a loan or without', () => {
    [false, true].forEach((hasLoan) => {
      expect(getLoanRunAfterSupply({ outcome: 'failed', hasLoan })).toBe(
        'failed',
      );
      expect(getLoanRunAfterSupply({ outcome: 'rejected', hasLoan })).toBe(
        'idle',
      );
    });
  });

  it('waits for a supply to land before completion or borrowing', () => {
    expect(getLoanRunAfterSupply({ outcome: 'landed', hasLoan: false })).toBe(
      'done',
    );
    expect(getLoanRunAfterSupply({ outcome: 'pending', hasLoan: false })).toBe(
      'pending',
    );
    expect(getLoanRunAfterSupply({ outcome: 'landed', hasLoan: true })).toBe(
      'borrow',
    );
    expect(getLoanRunAfterSupply({ outcome: 'pending', hasLoan: true })).toBe(
      'pending',
    );
  });
});

describe('parseLoanFigure', () => {
  it('reads the server figures', () => {
    expect(parseLoanFigure('79,594.7677')).toBeCloseTo(79_594.7677);
    expect(parseLoanFigure('73.00%')).toBe(73);
    expect(parseLoanFigure('0.0<subscripts>5</subscripts>3')).toBe(0.000_003);
    expect(parseLoanFigure('1.2e-7')).toBe(1.2e-7);
    expect(parseLoanFigure('unknown 503')).toBeUndefined();
    expect(parseLoanFigure(undefined)).toBeUndefined();
  });
});

describe('getLoanHealthTone', () => {
  // Where the server's quotes put 1.50, 1.49, 1.10 and 1.09 (10-28)
  it('reads the bands the server colors: 1.5 and up, 1.1 to 1.5, under 1.1', () => {
    expect(getLoanHealthTone(undefined)).toBe('success');
    expect(getLoanHealthTone(Infinity)).toBe('success');
    expect(getLoanHealthTone(1.5)).toBe('success');
    expect(getLoanHealthTone(1.49)).toBe('caution');
    expect(getLoanHealthTone(1.1)).toBe('caution');
    expect(getLoanHealthTone(1.09)).toBe('critical');
    expect(getLoanHealthTone(0.9)).toBe('critical');
  });
});

describe('confirmed supply position reconciliation', () => {
  it('requires a valid baseline and the newly supplied position delta', () => {
    expect(
      hasLoanSupplySettled({ before: undefined, amount: '5', current: '100' }),
    ).toBe(false);
    expect(
      hasLoanSupplySettled({ before: '100', amount: '5', current: '100' }),
    ).toBe(false);
    expect(
      hasLoanSupplySettled({ before: '100', amount: '5', current: '104.995' }),
    ).toBe(true);
    expect(
      hasLoanSupplySettled({ before: '0', amount: '5', current: '5' }),
    ).toBe(true);
    expect(
      hasLoanSupplySettled({ before: 'NaN', amount: '5', current: '5' }),
    ).toBe(false);
    expect(
      hasLoanSupplySettled({ before: '0', amount: '0', current: '5' }),
    ).toBe(false);
    expect(
      hasLoanSupplySettled({ before: '0', amount: '5', current: undefined }),
    ).toBe(false);
  });

  it('compares small balance deltas without number precision loss', () => {
    expect(
      hasLoanSupplySettled({
        before: '100000000',
        amount: '0.00000001',
        current: '100000000',
      }),
    ).toBe(false);
    expect(
      hasLoanSupplySettled({
        before: '100000000',
        amount: '0.00000001',
        current: '100000000.00000001',
      }),
    ).toBe(true);
  });
});

describe('pickLoanBarPrices', () => {
  const routes = [{ key: 'a' }, { key: 'b' }];
  const byRoute = new Map([
    ['a', { borrowPrice: 1 }],
    ['b', { borrowPrice: 2 }],
  ]);
  const fallback = { route: routes[0], facts: { borrowPrice: 1 } };

  it('writes a dragged loan in the prices of the market whose bar is on screen (LOANS-26)', () => {
    // The bar held under the pointer comes first, then the one picked
    expect(
      pickLoanBarPrices({
        routes,
        byRoute,
        heldKey: 'b',
        pickedKey: 'a',
        fallback,
      }),
    ).toEqual({ route: routes[1], facts: { borrowPrice: 2 } });
    expect(
      pickLoanBarPrices({ routes, byRoute, pickedKey: 'b', fallback })?.facts,
    ).toEqual({ borrowPrice: 2 });
    // The picked market's figures not in yet: no other market's prices
    expect(
      pickLoanBarPrices({
        routes,
        byRoute: new Map([['a', { borrowPrice: 1 }]]),
        pickedKey: 'b',
        fallback,
      }),
    ).toBeUndefined();
  });

  it('lets the first market with prices stand in only while none is picked', () => {
    expect(pickLoanBarPrices({ routes, byRoute, fallback })).toBe(fallback);
    expect(
      pickLoanBarPrices({ routes, byRoute, pickedKey: 'gone', fallback }),
    ).toBe(fallback);
    expect(pickLoanBarPrices({ routes, byRoute })).toBeUndefined();
  });
});

describe('Kamino SOL reserve detail to loan routes', () => {
  const networkId = 'sol--101';
  const mint = 'So11111111111111111111111111111111111111112';
  const source = { provider: 'kamino', networkId, marketAddress: 'Main' };
  const reserveAddress = 'SolReserve';
  const sol = {
    ...borrowAsset('SOL'),
    reserveAddress,
    token: { ...token('SOL', ''), networkId, decimals: 9 },
  };
  const entry = (asset = sol, address = 'Main') => {
    const result = market(
      'Main',
      address,
      ['PYUSD', 'USDC'].map((symbol) => ({
        ...supplyAsset(symbol),
        reserveAddress: `${symbol}Reserve`,
        token: { ...token(symbol, `${symbol}Mint`), networkId, decimals: 6 },
      })),
      [
        asset,
        {
          ...borrowAsset('USDT'),
          reserveAddress: 'UsdtReserve',
          token: { ...token('USDT', 'UsdtMint'), networkId, decimals: 6 },
        },
      ],
    );
    return {
      ...result,
      market: {
        ...result.market,
        provider: 'kamino',
        networkId,
        network: { networkId, name: 'Solana', logoURI: '' },
      },
    };
  };
  const options = (contractAddress = mint, supplied = true) => {
    const params = buildReserveBorrowParams({
      market: source,
      symbol: 'SOL',
      contractAddress,
      reserveAddress,
      wide: true,
      collateral: supplied
        ? {
            symbol: 'PYUSD',
            reserveAddress: 'PYUSDReserve',
            contractAddress: 'PYUSDMint',
          }
        : undefined,
    });
    return {
      markets: [entry()],
      stableSymbols: new Set(['PYUSD', 'USDC']),
      ...params,
      collateral: params.collateralClass
        ? {
            kind: 'class' as const,
            assetClass: params.collateralClass,
            networkId,
          }
        : {
            kind: 'token' as const,
            symbol: params.collateral,
            networkId,
            contractAddress: params.collateralContractAddress,
          },
      borrow: {
        kind: 'token' as const,
        symbol: params.borrow,
        networkId,
        contractAddress: params.borrowContractAddress,
      },
    };
  };

  it('opens the same native reserve for an existing position or a stable class', () => {
    const request = options();
    expect(buildLoanRoutesForPicks(request)).toMatchObject([
      {
        key: request.routeKey,
        borrow: { address: '', reserveAddress, symbol: 'SOL' },
      },
    ]);
    expect(
      buildLoanRoutesForPicks(options(mint, false)).map(
        (r) => r.collateral.symbol,
      ),
    ).toEqual(['PYUSD', 'USDC']);
    expect(
      pickLoanBorrowPick({
        ...request,
        current: request.borrow,
        collateral: USDC,
      }),
    ).toEqual(request.borrow);
  });

  it('matches the same provider through a mixed-case reserve link', () => {
    const request = options();
    const linked = buildReserveBorrowParams({
      market: { ...source, provider: 'Kamino' },
      symbol: 'SOL',
      contractAddress: mint,
      reserveAddress,
      wide: true,
    });
    const listed = entry();
    listed.market.provider = 'KAMINO';
    expect(
      buildLoanRoutesForPicks({
        ...request,
        markets: [listed],
        borrowReserveKey: linked.borrowReserveKey,
      }),
    ).toHaveLength(1);
  });

  it('does not alias unrelated mints, markets, reserves or unavailable assets', () => {
    expect(buildLoanRoutesForPicks(options('unknown'))).toEqual([]);
    expect(
      buildLoanRoutesForPicks({ ...options(), borrowReserveKey: undefined }),
    ).toEqual([]);
    expect(
      buildLoanRoutesForPicks({
        ...options(),
        markets: [
          entry(sol, 'main'),
          entry({ ...sol, token: { ...sol.token, networkId: 'evm--1' } }),
          entry({ ...sol, token: { ...sol.token, decimals: 18 } }),
          entry({ ...sol, token: { ...sol.token, address: mint } }, 'Other'),
          entry({ ...sol, reserveAddress: 'solReserve' }),
          entry({ ...sol, canBeBorrowed: false }),
          entry({ ...sol, token: { ...sol.token, address: 'unknown' } }),
        ],
      }),
    ).toEqual([]);
  });
});

it('matches mixed-case reserve links against the same EVM directory pair', () => {
  const collateral = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
  const borrow = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const core = market(
    'Core',
    '0xcore',
    [
      {
        ...supplyAsset('WETH'),
        reserveAddress: collateral.toLowerCase(),
        token: token('WETH', collateral.toLowerCase()),
      },
    ],
    [
      {
        ...borrowAsset('USDC'),
        reserveAddress: borrow.toLowerCase(),
        token: token('USDC', borrow.toLowerCase()),
      },
    ],
  );
  const request = buildReserveBorrowParams({
    market: core.market,
    symbol: 'USDC',
    reserveAddress: borrow,
    contractAddress: borrow.toLowerCase(),
    collateral: {
      symbol: 'WETH',
      reserveAddress: collateral,
      contractAddress: collateral.toLowerCase(),
    },
    wide: true,
  });
  const { networkId } = core.market;
  const routes = buildLoanRoutesForPicks({
    markets: [core],
    collateral: {
      kind: 'token',
      networkId,
      symbol: request.collateral,
      contractAddress: request.collateralContractAddress,
    },
    borrow: {
      kind: 'token',
      networkId,
      symbol: request.borrow,
      contractAddress: request.borrowContractAddress,
    },
    stableSymbols: new Set(['USDC']),
    directoryRouteKey: request.routeKey,
  });
  expect(routes).toHaveLength(1);
  expect(routes[0].key).toBe(request.routeKey);
});
