import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  getLoanLtvBar,
  getLoanRouteMetrics,
  hasLoanSupplySettled,
  isLoanPlanStopped,
} from './loanRouter.utils';
import {
  canSupplyForLoan,
  createLoanReads,
  getLoanNetworkAccountId,
  readLoanRoutePosition,
  readRouteFacts,
} from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';

const mockDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockGetReserves = jest.fn<Promise<unknown>, [unknown]>();
const mockGetAddress = jest.fn<Promise<string>, [unknown]>();
const mockGetEarnAccount = jest.fn<Promise<unknown>, [unknown]>();
const mockGetDBAccount = jest.fn<Promise<unknown>, [unknown]>();
const mockGetAllAccounts = jest.fn<Promise<unknown>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (params: unknown) => mockGetAddress(params),
      getDBAccount: (params: unknown) => mockGetDBAccount(params),
      getWallet: async ({ walletId }: { walletId: string }) => ({
        id: walletId,
      }),
      checkAccountNetworkNotSupported: async () => ({ networkImpl: 'sol' }),
      getDbAccountIdFromIndexedAccountId: async () => 'sol-account',
      getAllAccounts: (params: unknown) => mockGetAllAccounts(params),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: async () => 'default',
    },
    serviceStaking: {
      getBorrowReserves: (params: unknown) => mockGetReserves(params),
      getBorrowHealthFactor: jest.fn(async () => undefined),
      getBorrowEModeStatus: jest.fn(async () => undefined),
      getBorrowReserveDetails: (params: unknown) => mockDetails(params),
      getEarnAccount: (params: unknown) => mockGetEarnAccount(params),
    },
  },
}));

beforeEach(() => {
  mockDetails.mockReset().mockResolvedValue(undefined);
  mockGetReserves.mockReset();
  mockGetEarnAccount.mockReset();
  mockGetDBAccount.mockReset();
  mockGetAllAccounts.mockReset();
  mockGetAddress.mockReset();
});

const route: ILoanRoute = {
  key: 'market',
  marketLabel: 'Aave',
  market: {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: 'market',
    name: 'Aave',
    logoURI: '',
    network: {
      networkId: 'evm--1',
      network: 'Ethereum',
      name: 'Ethereum',
      symbol: 'ETH',
      decimals: 18,
      logoURI: '',
      indexerSupported: true,
      fallbackSupported: true,
      nativeTokenAddress: '',
      coingeckoPlatform: 'ethereum',
      nativeTokenCoingeckoId: 'ethereum',
    },
  },
  collateral: {
    reserveAddress: 'wbtc',
    symbol: 'WBTC',
    name: 'WBTC',
    logoURI: '',
    address: 'wbtc',
    decimals: 8,
    networkId: 'evm--1',
    supplyApy: 1,
    liquidationLtv: 0.8,
  },
  borrow: {
    reserveAddress: 'usdc',
    symbol: 'USDC',
    name: 'USDC',
    logoURI: '',
    address: 'usdc',
    decimals: 6,
    networkId: 'evm--1',
    borrowApy: 2,
    borrowFactor: 1,
  },
};

describe('a Kamino market without a resolved account', () => {
  const networkId = 'sol--101';
  const kamino = {
    ...route,
    market: { ...route.market, provider: 'kamino', networkId },
    collateral: { ...route.collateral, symbol: 'USDC', networkId },
    borrow: { ...route.borrow, symbol: 'EURC', networkId },
  };
  const read = (account: { accountId: string; indexedAccountId?: string }) =>
    readRouteFacts({ route: kamino, account, reads: createLoanReads() });
  const accountId = 'watching--evm--owner';
  const indexed = { accountId: '', indexedAccountId: 'hd-1--0' };

  beforeEach(() => {
    mockGetEarnAccount.mockResolvedValue(null);
  });

  it('blocks an EVM-only account but still reads the public market', async () => {
    mockGetDBAccount.mockResolvedValue({ id: accountId, impl: 'evm' });
    const facts = await read({ accountId });
    expect(facts?.hasAccount).toBe(false);
    expect(facts?.createAddress).toBeUndefined();
    expect(mockGetReserves).not.toHaveBeenCalled();
    expect(mockDetails).toHaveBeenCalledTimes(2);
  });

  it('keeps guest previews available without manufacturing an account', async () => {
    const facts = await read({ accountId: '' });
    expect(facts?.hasAccount).toBe(true);
    expect(facts?.networkAccountId).toBeUndefined();
    expect(mockGetEarnAccount).not.toHaveBeenCalled();
  });

  it('offers creation only when the indexed account really lacks an address', async () => {
    mockGetAllAccounts.mockResolvedValue({ accounts: [] });
    const facts = await read(indexed);
    expect(facts?.hasAccount).toBe(false);
    expect(facts?.createAddress).toEqual({
      walletId: 'hd-1',
      indexedAccountId: indexed.indexedAccountId,
      networkId,
      deriveType: 'default',
    });
    mockGetAllAccounts.mockResolvedValue({ accounts: [{ id: 'sol-account' }] });
    await expect(read(indexed)).resolves.toBeUndefined();
  });

  it('does not offer Solana address creation on BTC-only hardware', async () => {
    mockGetAllAccounts.mockResolvedValue({ accounts: [] });
    const facts = await read({ accountId: '', indexedAccountId: 'hw-1--0' });
    expect(facts?.hasAccount).toBe(false);
    expect(facts?.createAddress).toBeUndefined();
  });

  it('treats a lookup error or an unresolved compatible account as retryable', async () => {
    mockGetEarnAccount.mockRejectedValueOnce(new OneKeyLocalError('offline'));
    await expect(read({ accountId })).resolves.toBeUndefined();
    mockGetEarnAccount.mockResolvedValueOnce(undefined);
    mockGetDBAccount.mockResolvedValue({ id: accountId, impl: 'evm' });
    await expect(read({ accountId })).resolves.toBeUndefined();
    mockGetDBAccount.mockResolvedValue({ id: accountId, impl: 'sol' });
    await expect(read({ accountId })).resolves.toBeUndefined();
    mockGetAllAccounts.mockRejectedValue(
      new OneKeyLocalError('DB unavailable'),
    );
    await expect(read(indexed)).resolves.toBeUndefined();
  });
});

it('binds facts and the position request to the same verified address', async () => {
  mockGetEarnAccount.mockResolvedValueOnce({
    accountId: 'account',
    accountAddress: '0xowner',
  });
  mockGetAddress.mockResolvedValueOnce('0xOWNER');
  mockGetReserves.mockResolvedValueOnce({
    supply: { assets: [] },
    borrow: { assets: [] },
  });
  const facts = await readRouteFacts({
    route,
    account: { accountId: 'account' },
    reads: createLoanReads(),
  });
  expect(facts?.accountAddress).toBe('0xowner');
  expect(mockGetReserves).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'account',
      expectedAccountAddress: '0xowner',
    }),
  );
});

it('discards facts when the account address changes while position data loads', async () => {
  mockGetEarnAccount.mockResolvedValueOnce({
    accountId: 'account',
    accountAddress: '0xowner',
  });
  mockGetAddress.mockResolvedValueOnce('0xother');
  mockGetReserves.mockResolvedValueOnce({
    supply: { assets: [] },
    borrow: { assets: [] },
  });
  await expect(
    readRouteFacts({
      route,
      account: { accountId: 'account' },
      reads: createLoanReads(),
    }),
  ).resolves.toBeUndefined();
});

it('does not treat differently cased Solana addresses as the same account', async () => {
  const solRoute = {
    ...route,
    market: { ...route.market, provider: 'kamino', networkId: 'sol--101' },
  };
  mockGetEarnAccount.mockResolvedValueOnce({
    accountId: 'account',
    accountAddress: 'AbC',
  });
  mockGetAddress.mockResolvedValueOnce('abc');
  mockGetReserves.mockResolvedValueOnce({
    supply: { assets: [] },
    borrow: { assets: [] },
  });
  await expect(
    readRouteFacts({
      route: solRoute,
      account: { accountId: 'account' },
      reads: createLoanReads(),
    }),
  ).resolves.toBeUndefined();
});

it('preserves account ID resolution but refuses facts when its address is missing', async () => {
  mockGetEarnAccount.mockResolvedValue({ accountId: 'account' });
  const account = { accountId: 'account' };
  await expect(
    getLoanNetworkAccountId({ account, networkId: 'evm--1' }),
  ).resolves.toBe('account');
  await expect(
    readRouteFacts({ route, account, reads: createLoanReads() }),
  ).resolves.toBeUndefined();
  mockGetEarnAccount.mockReset();
});

it('keeps supplied balance as a fixed decimal through the position read', async () => {
  const reserves = {
    supplied: {
      assets: [
        {
          reserveAddress: 'wbtc',
          token: { symbol: 'WBTC' },
          suppliedAmount: { amount: '1e-8' },
        },
      ],
    },
    borrowed: { assets: [] },
    supply: { assets: [] },
    borrow: { assets: [] },
  };
  mockGetReserves.mockResolvedValueOnce(reserves);
  await expect(
    readLoanRoutePosition({ route, networkAccountId: 'account' }),
  ).resolves.toEqual(
    expect.objectContaining({ collateralSupplied: '0.00000001' }),
  );
});

it('does not treat an invalid matching supplied balance as zero', async () => {
  const reserves = {
    supplied: {
      assets: [
        {
          reserveAddress: 'wbtc',
          token: { symbol: 'WBTC' },
          suppliedAmount: { amount: 'invalid' },
        },
      ],
    },
    borrowed: { assets: [] },
    supply: { assets: [] },
    borrow: { assets: [] },
  };
  mockGetReserves.mockResolvedValueOnce(reserves);
  await expect(
    readLoanRoutePosition({ route, networkAccountId: 'account' }),
  ).resolves.toBeUndefined();
});

it('reads the exact WETH wallet balance separately from the native ETH balance', async () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const nativeCollateral = {
    ...route.collateral,
    address: '',
    reserveAddress: '',
    symbol: 'ETH',
    decimals: 18,
  };
  mockGetReserves.mockResolvedValueOnce({
    supply: {
      assets: [
        {
          reserveAddress: '',
          token: { address: '', symbol: 'ETH', decimals: 18 },
          walletBalance: { amount: '9' },
        },
        {
          reserveAddress: '0xother',
          token: { address: '0xother', symbol: 'WETH', decimals: 18 },
          walletBalance: { amount: '42' },
        },
        {
          reserveAddress: wethAddress,
          token: { address: wethAddress, symbol: 'WETH', decimals: 18 },
          walletBalance: { amount: '0' },
        },
      ],
    },
  });
  await expect(
    readLoanRoutePosition({
      route: { ...route, collateral: nativeCollateral },
      networkAccountId: 'account',
    }),
  ).resolves.toMatchObject({
    walletBalance: '9',
    wrappedWalletBalance: { address: wethAddress, amount: '0' },
  });
  expect(mockGetReserves).toHaveBeenLastCalledWith(
    expect.objectContaining({ accountId: 'account', networkId: 'evm--1' }),
  );
});

it('reads Aave native gateway balance and supplied ETH position for a WETH directory route', async () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const wethCollateral = {
    ...route.collateral,
    address: wethAddress,
    reserveAddress: wethAddress,
    symbol: 'WETH',
    decimals: 18,
  };
  mockGetReserves.mockResolvedValueOnce({
    supplied: {
      assets: [
        {
          reserveAddress: '',
          token: { address: '', symbol: 'ETH', decimals: 18 },
          suppliedAmount: {
            number: '0.00125',
            amount: '0.001',
            fiatValue: '4',
          },
          liquidationLtv: '83',
          canBeCollateral: true,
          usageAsCollateral: false,
        },
      ],
    },
    borrowed: { assets: [] },
    borrow: { assets: [] },
    supply: {
      assets: [
        {
          reserveAddress: '',
          token: { address: '', symbol: 'ETH', decimals: 18 },
          walletBalance: { number: '0.5', amount: '0.5' },
        },
        {
          reserveAddress: wethAddress,
          token: { address: wethAddress, symbol: 'WETH', decimals: 18 },
          walletBalance: { amount: '0' },
        },
      ],
    },
  });
  const position = await readLoanRoutePosition({
    route: { ...route, collateral: wethCollateral },
    networkAccountId: 'account',
  });
  expect(position).toMatchObject({
    collateralSupplied: '0.00125',
    collateralOff: true,
    walletBalance: '0',
    wrappedWalletBalance: { address: '', amount: '0.5' },
  });
  expect(
    hasLoanSupplySettled({
      before: '0',
      amount: '0.00125',
      current: position?.collateralSupplied,
    }),
  ).toBe(true);

  // Non-Aave providers do not alias native ETH supplied rows onto WETH routes
  mockGetReserves.mockResolvedValueOnce({
    supplied: {
      assets: [
        {
          reserveAddress: '',
          token: { address: '', symbol: 'ETH', decimals: 18 },
          suppliedAmount: { number: '0.00125', amount: '0.001' },
        },
      ],
    },
    borrowed: { assets: [] },
    borrow: { assets: [] },
    supply: {
      assets: [
        {
          reserveAddress: '',
          token: { address: '', symbol: 'ETH', decimals: 18 },
          walletBalance: { amount: '0.5' },
        },
      ],
    },
  });
  await expect(
    readLoanRoutePosition({
      route: {
        ...route,
        market: { ...route.market, provider: 'morpho' },
        collateral: wethCollateral,
      },
      networkAccountId: 'account',
    }),
  ).resolves.toMatchObject({
    collateralSupplied: '0',
    wrappedWalletBalance: undefined,
  });
});

it('reads the raw supplied number, not the amount rounded for display', async () => {
  mockGetReserves.mockResolvedValueOnce({
    supplied: {
      assets: [
        {
          reserveAddress: 'wbtc',
          token: { symbol: 'WBTC' },
          suppliedAmount: { number: '0.0000001', amount: '0' },
        },
      ],
    },
    borrowed: { assets: [] },
    supply: { assets: [] },
    borrow: { assets: [] },
  });
  const position = await readLoanRoutePosition({
    route,
    networkAccountId: 'account',
  });
  expect(position?.collateralSupplied).toBe('0.0000001');
  // A supply of that size counts as settled
  expect(
    hasLoanSupplySettled({
      before: '0',
      amount: '0.0000001',
      current: position?.collateralSupplied,
    }),
  ).toBe(true);
});

describe('the WETH wallet balance', () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const nativeRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      address: '',
      reserveAddress: '',
      symbol: 'ETH',
      decimals: 18,
    },
  };

  it.each([
    ['the raw number first', { number: '1.5', amount: '1' }, '1.5'],
    ['the amount without a number', { amount: '2' }, '2'],
    ['nothing from the title alone', { title: { text: '3' } }, undefined],
  ])('reads %s', async (_case, walletBalance, expected) => {
    mockGetReserves.mockResolvedValueOnce({
      supply: {
        assets: [
          {
            reserveAddress: wethAddress,
            token: { address: wethAddress, symbol: 'WETH', decimals: 18 },
            walletBalance,
          },
        ],
      },
    });
    const position = await readLoanRoutePosition({
      route: nativeRoute,
      networkAccountId: 'account',
    });
    expect(position?.wrappedWalletBalance).toEqual(
      expected === undefined
        ? undefined
        : { address: wethAddress, amount: expected },
    );
  });
});

function prepareLoanOwner() {
  mockGetEarnAccount.mockResolvedValueOnce({
    accountId: 'account',
    accountAddress: '0xowner',
  });
  mockGetAddress.mockResolvedValueOnce('0xOWNER');
  mockGetReserves.mockResolvedValueOnce({
    supply: { assets: [] },
    borrow: {
      assets: [
        {
          reserveAddress: 'usdc',
          token: { symbol: 'USDC' },
          available: { fiatValue: '0' },
        },
      ],
    },
  });
}

it.each([
  {
    eligible: true,
    max: '93%',
    threshold: '95%',
    expectedMax: 0.93,
    expectedThreshold: 0.95,
  },
  {
    eligible: false,
    max: '0%',
    threshold: '0%',
    expectedMax: 0,
    expectedThreshold: 0,
  },
])(
  'uses the account risk parameters when collateral eligibility is $eligible',
  async ({ eligible, max, threshold, expectedMax, expectedThreshold }) => {
    prepareLoanOwner();
    mockDetails
      .mockResolvedValueOnce({
        oraclePrice: '100',
        supply: {
          canBeCollateral: eligible,
          maxLtv: { text: { text: max } },
          liquidationLtv: { text: { text: threshold } },
        },
      })
      .mockResolvedValueOnce({ oraclePrice: '1' });
    const facts = await readRouteFacts({
      route,
      account: { accountId: 'account' },
      reads: createLoanReads(),
    });
    for (const reserveAddress of ['wbtc', 'usdc']) {
      expect(mockDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'account',
          expectedAccountAddress: '0xowner',
          reserveAddress,
        }),
      );
    }
    expect(facts).toMatchObject({
      maxLtv: expectedMax,
      liquidationLtv: expectedThreshold,
    });
    const metrics = getLoanRouteMetrics({
      route,
      facts,
      collateralAmount: '1',
      borrowAmount: '50',
    });
    expect(metrics.maxBorrow).toBe(expectedMax * 100);
    expect(metrics.healthFactor).toBeCloseTo(expectedThreshold * 2);
    expect(metrics.block?.kind).toBe(eligible ? undefined : 'maxLtv');
    const bar = getLoanLtvBar({
      route,
      facts,
      newCollateralValue: 100,
      loanValue: 50,
      previewLtv: 0.5,
    });
    expect(bar.liquidation).toBe(eligible ? expectedThreshold : undefined);
  },
);

it.each(['wbtc', 'usdc'])(
  'blocks a combined plan when %s details fail but permits a standalone supply',
  async (failedReserve) => {
    prepareLoanOwner();
    const collateral = {
      oraclePrice: '100',
      supply: {
        canBeCollateral: true,
        maxLtv: { text: { text: '75%' } },
        liquidationLtv: { text: { text: '80%' } },
      },
    };
    if (failedReserve === 'wbtc') {
      mockDetails
        .mockRejectedValueOnce(new Error('503'))
        .mockResolvedValueOnce({ oraclePrice: '1' });
    } else {
      mockDetails
        .mockResolvedValueOnce(collateral)
        .mockRejectedValueOnce(new Error('503'));
    }
    const facts = await readRouteFacts({
      route,
      account: { accountId: 'account' },
      reads: createLoanReads(),
    });
    expect(facts?.accountAddress).toBe('0xowner');
    const input = { route, facts, collateralAmount: '1' };
    const { block } = getLoanRouteMetrics({ ...input, borrowAmount: '80' });
    expect(block?.kind).toBe('dataUnavailable');
    expect(isLoanPlanStopped(block, false)).toBe(true);
    expect(
      getLoanRouteMetrics({ ...input, borrowAmount: '' }).block,
    ).toBeUndefined();
  },
);

it.each([
  ['aave', 'evm--1', '0xowner', '2,300.98', '75.00%', '80.00%'],
  ['kamino', 'sol--101', 'AbC', '145.23', '70.00%', '75.00%'],
])(
  'accepts a funded combined plan under the current %s reserve limits',
  async (provider, networkId, owner, price, max, threshold) => {
    const userRoute = {
      ...route,
      market: { ...route.market, provider, networkId },
    };
    mockGetReserves.mockResolvedValueOnce({
      borrow: {
        assets: [{ reserveAddress: 'usdc', token: { symbol: 'USDC' } }],
      },
    });
    const position = await readLoanRoutePosition({
      route: userRoute,
      networkAccountId: 'account',
      expectedAccountAddress: owner,
    });
    expect(position?.canBorrowHere).toBe(true);
    if (!position)
      throw new OneKeyLocalError('Expected a resolved account position');
    mockDetails
      .mockResolvedValueOnce({
        oraclePrice: price,
        supply: {
          canBeCollateral: true,
          maxLtv: { text: { text: max } },
          liquidationLtv: { text: { text: threshold } },
        },
      })
      .mockResolvedValueOnce({ oraclePrice: '1', liquidity: '2.45M' });
    await expect(
      canSupplyForLoan({
        route: userRoute,
        accountId: 'account',
        expectedAccountAddress: owner,
        position,
        collateralAmount: '1',
        borrowAmount: '70',
      }),
    ).resolves.toBe(true);
    for (const reserveAddress of ['wbtc', 'usdc']) {
      expect(mockDetails).toHaveBeenCalledWith({
        accountId: 'account',
        expectedAccountAddress: owner,
        marketAddress: 'market',
        networkId,
        provider,
        reserveAddress,
      });
    }
  },
);

it.each([
  [false, '0.5', true],
  [true, '0.5', undefined],
  [undefined, '0.5', undefined],
  [false, '0', undefined],
])(
  'reads whether supplied collateral is switched off (usage %s, %s supplied)',
  async (usageAsCollateral, amount, collateralOff) => {
    mockGetReserves.mockResolvedValueOnce({
      supplied: {
        assets: [
          {
            reserveAddress: 'wbtc',
            token: { symbol: 'WBTC' },
            suppliedAmount: { amount },
            usageAsCollateral,
          },
        ],
      },
      borrowed: { assets: [] },
      supply: { assets: [] },
      borrow: { assets: [] },
    });
    const position = await readLoanRoutePosition({
      route,
      networkAccountId: 'account',
    });
    expect(position?.collateralOff).toBe(collateralOff);
  },
);

it('refuses a loan that leans on collateral switched off, not a supply alone', async () => {
  mockGetReserves.mockResolvedValueOnce({
    supplied: {
      assets: [
        {
          reserveAddress: 'wbtc',
          token: { symbol: 'WBTC' },
          suppliedAmount: { amount: '0.5', fiatValue: '1150' },
          liquidationLtv: '80',
          usageAsCollateral: false,
        },
      ],
    },
    borrowed: { assets: [] },
    supply: { assets: [] },
    borrow: {
      assets: [{ reserveAddress: 'usdc', token: { symbol: 'USDC' } }],
    },
  });
  const position = await readLoanRoutePosition({
    route,
    networkAccountId: 'account',
    expectedAccountAddress: '0xowner',
  });
  if (!position)
    throw new OneKeyLocalError('Expected a resolved account position');
  expect(position.collateralOff).toBe(true);
  const check = (
    plan: { collateralAmount: string; borrowAmount: string },
    current = position,
  ) => {
    mockDetails
      .mockResolvedValueOnce({
        oraclePrice: '2,300.98',
        supply: {
          canBeCollateral: true,
          maxLtv: { text: { text: '75.00%' } },
          liquidationLtv: { text: { text: '80.00%' } },
        },
      })
      .mockResolvedValueOnce({ oraclePrice: '1', liquidity: '2.45M' });
    return canSupplyForLoan({
      route,
      accountId: 'account',
      expectedAccountAddress: '0xowner',
      position: current,
      ...plan,
    });
  };
  await expect(
    check({ collateralAmount: '1', borrowAmount: '70' }),
  ).resolves.toBe(false);
  await expect(
    check({ collateralAmount: '1', borrowAmount: '' }),
  ).resolves.toBe(true);
  // The same plan goes in once the switch is on
  await expect(
    check(
      { collateralAmount: '1', borrowAmount: '70' },
      { ...position, collateralOff: undefined },
    ),
  ).resolves.toBe(true);
});

it('keeps an explicitly disabled account reserve unavailable for borrowing', async () => {
  const market = { ...route.market, provider: 'kamino', networkId: 'sol--101' };
  mockGetReserves.mockResolvedValueOnce({
    borrow: {
      assets: [
        {
          reserveAddress: 'SolReserve',
          token: { symbol: 'SOL' },
          canBeBorrowed: false,
        },
      ],
    },
  });
  const position = await readLoanRoutePosition({
    route: {
      ...route,
      market,
      borrow: {
        ...route.borrow,
        networkId: market.networkId,
        symbol: 'SOL',
        address: '',
        reserveAddress: 'SolReserve',
        decimals: 9,
      },
    },
    networkAccountId: 'account',
    expectedAccountAddress: 'AbC',
  });
  expect(position?.canBorrowHere).toBe(false);
});
