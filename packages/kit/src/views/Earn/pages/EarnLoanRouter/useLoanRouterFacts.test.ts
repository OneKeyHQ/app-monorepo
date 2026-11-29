import {
  createLoanReads,
  getLoanNetworkAccountId,
  readLoanRoutePosition,
  readRouteFacts,
} from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';

const mockGetReserves = jest.fn<Promise<unknown>, [unknown]>();
const mockGetAddress = jest.fn<Promise<string>, [unknown]>();
const mockGetEarnAccount = jest.fn<Promise<unknown>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (params: unknown) => mockGetAddress(params),
    },
    serviceStaking: {
      getBorrowReserves: (params: unknown) => mockGetReserves(params),
      getBorrowHealthFactor: jest.fn(async () => undefined),
      getBorrowEModeStatus: jest.fn(async () => undefined),
      getBorrowReserveDetails: jest.fn(async () => undefined),
      getEarnAccount: (params: unknown) => mockGetEarnAccount(params),
    },
  },
}));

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
