/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { useBorrowReserveDetailData } from './useBorrowReserveDetailData';

const mockGetDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockGetReserves = jest.fn<Promise<unknown>, [unknown]>();
const mockRefreshAccount = jest.fn();
const mockAccount: {
  address: string;
  id: string | undefined;
  indexedAccountId?: string;
  isLoading: boolean;
  isError?: boolean;
} = { address: '0xA', id: 'account-1', isLoading: false };
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowReserveDetails: (params: unknown) => mockGetDetails(params),
      getBorrowReserves: (params: unknown) => mockGetReserves(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { indexedAccount: undefined } }),
  useSelectedAccount: () => ({ selectedAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({
    earnAccount: mockAccount.id
      ? {
          account: {
            id: mockAccount.id,
            address: mockAccount.address,
            indexedAccountId: mockAccount.indexedAccountId,
          },
        }
      : undefined,
    isLoading: mockAccount.isLoading,
    isError: mockAccount.isError,
    refreshAccount: mockRefreshAccount,
  }),
}));
let mockFocused = true;
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  useDeferredPromise: jest.requireActual<
    typeof import('../../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));

const reserve = {
  supply: { apyDetail: { apy: '1' } },
  borrow: { apyDetail: { apy: '3' } },
};

const params = {
  accountId: 'account-1',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: 'market-a',
  reserveAddress: 'reserve',
};

beforeEach(() => {
  mockFocused = true;
  mockAccount.address = '0xA';
  mockAccount.id = 'account-1';
  mockAccount.indexedAccountId = undefined;
  mockAccount.isLoading = false;
  mockAccount.isError = false;
});

it('does not expose a previous account or market result while the new read fails', async () => {
  mockAccount.address = '0xA';
  mockGetDetails.mockReset();
  mockGetDetails.mockResolvedValueOnce({
    ...reserve,
    userInfo: { suppliedBalance: '10' },
  });
  mockGetDetails.mockRejectedValue(new Error('offline'));
  const hook = renderHook(
    (props: typeof params) => useBorrowReserveDetailData(props),
    { initialProps: params },
  );
  await waitFor(() =>
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('10'),
  );
  expect(mockGetDetails).toHaveBeenCalledWith(
    expect.objectContaining({ expectedAccountAddress: '0xA' }),
  );
  mockAccount.address = '0xB';
  hook.rerender(params);
  expect(hook.result.current.userInfo).toBeUndefined();
  await act(async () => {
    await Promise.resolve();
  });
  expect(hook.result.current.userInfo).toBeUndefined();
  expect(mockGetDetails).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedAccountAddress: '0xB' }),
  );
  hook.rerender({ ...params, marketAddress: 'market-b' });
  expect(hook.result.current.userInfo).toBeUndefined();
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  expect(hook.result.current.details).toBeUndefined();
});

it('does not expose an old address response arriving after a new address', async () => {
  mockAccount.address = '0xA';
  mockGetDetails.mockReset();
  let finishOld: (value: {
    userInfo: { suppliedBalance: string };
  }) => void = () => undefined;
  const old = new Promise<{ userInfo: { suppliedBalance: string } }>(
    (resolve) => {
      finishOld = resolve;
    },
  );
  mockGetDetails
    .mockReturnValueOnce(old)
    .mockResolvedValue({ ...reserve, userInfo: { suppliedBalance: '2' } });
  const hook = renderHook(
    (props: typeof params) => useBorrowReserveDetailData(props),
    { initialProps: params },
  );
  mockAccount.address = '0xB';
  hook.rerender(params);
  await waitFor(() =>
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('2'),
  );
  await act(async () => {
    finishOld({ ...reserve, userInfo: { suppliedBalance: '10' } });
    await old;
  });
  expect(hook.result.current.userInfo?.suppliedBalance).not.toBe('10');
  mockGetDetails.mockRejectedValueOnce(new Error('timeout'));
  await act(async () => {
    await hook.result.current.refreshData();
  });
  expect(hook.result.current.userInfo?.suppliedBalance).toBe('2');
});

it('retries a failed wallet lookup instead of treating it as public access', async () => {
  mockAccount.id = undefined;
  mockAccount.isError = true;
  mockGetDetails.mockReset();
  mockGetReserves.mockReset();
  const hook = renderHook(() =>
    useBorrowReserveDetailData({
      ...params,
      resolveTokenMetadata: 'public-only',
    }),
  );
  await act(async () => {
    await hook.result.current.refreshData();
  });
  expect(mockGetDetails).not.toHaveBeenCalled();
  expect(mockGetReserves).not.toHaveBeenCalled();
  expect(mockRefreshAccount).toHaveBeenCalledTimes(1);
  expect(hook.result.current.isLoading).toBe(false);
  expect(hook.result.current.details).toBeUndefined();
  mockAccount.id = params.accountId;
  mockAccount.isError = false;
  mockGetDetails.mockResolvedValue({
    ...reserve,
    userInfo: { suppliedBalance: '3' },
  });
  hook.rerender();
  await waitFor(() =>
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('3'),
  );
});

it('only looks up share metadata separately when there is no position reader', async () => {
  mockGetDetails.mockReset().mockResolvedValue(reserve);
  const title = { text: '0' };
  mockGetReserves.mockReset().mockResolvedValue({
    overview: { netWorth: title, netApy: title },
    supplied: {
      suppliedBalance: { title },
      suppliedApy: { title },
      assets: [],
    },
    borrowed: {
      borrowedBalance: { title },
      borrowedApy: { title },
      assets: [],
    },
    borrow: { assets: [] },
    supply: {
      assets: [
        {
          reserveAddress: 'reserve',
          token: { symbol: 'USDC', logoURI: 'usdc.png' },
          walletBalance: { title, description: title },
        },
      ],
    },
  });
  const hook = renderHook(() =>
    useBorrowReserveDetailData({
      ...params,
      resolveTokenMetadata: 'public-only',
    }),
  );
  await waitFor(() => expect(hook.result.current.details).toEqual(reserve));
  expect(mockGetReserves).not.toHaveBeenCalled();
  mockAccount.id = undefined;
  mockAccount.isLoading = true;
  hook.rerender();
  expect(mockGetReserves).not.toHaveBeenCalled();
  mockAccount.isLoading = false;
  hook.rerender();
  await waitFor(() =>
    expect(hook.result.current.reserveToken?.logoURI).toBe('usdc.png'),
  );
  expect(mockGetReserves).toHaveBeenCalledTimes(1);
  expect(mockGetReserves).toHaveBeenCalledWith(
    expect.not.objectContaining({ accountId: expect.anything() }),
  );
});

it('continues to load public reserve details without an account', async () => {
  mockGetDetails.mockReset();
  mockGetDetails.mockResolvedValue({ ...reserve, symbol: 'USDC' });
  const hook = renderHook(() =>
    useBorrowReserveDetailData({ ...params, accountId: undefined }),
  );
  await waitFor(() =>
    expect(hook.result.current.details).toEqual({ ...reserve, symbol: 'USDC' }),
  );
  expect(mockGetDetails).toHaveBeenCalledWith(
    expect.not.objectContaining({ accountId: expect.anything() }),
  );
});

// QA 078: a Solana market opened from the Earn list by a wallet whose active
// account was an EVM one. The route's id never matched the wallet's Solana
// account, nothing was read, and the page said "An error occurred"
describe("a market on another network than the route's account", () => {
  const solana = {
    ...params,
    accountId: 'evm-account',
    indexedAccountId: 'hd-1--0',
    networkId: 'sol--101',
    provider: 'kamino',
  };

  it('keeps one pending read through account verification and forces a fresh read on refresh', async () => {
    mockAccount.id = 'sol-account';
    mockAccount.address = 'So1ana';
    mockAccount.indexedAccountId = 'hd-1--0';
    let finishOld: (value: unknown) => void = () => undefined;
    const old = new Promise<unknown>((resolve) => {
      finishOld = resolve;
    });
    mockGetDetails
      .mockReset()
      .mockReturnValueOnce(old)
      .mockResolvedValueOnce({ ...reserve, userInfo: { suppliedBalance: '2' } })
      .mockRejectedValue(new Error('offline'));
    const hook = renderHook(() => useBorrowReserveDetailData(solana));
    mockAccount.isLoading = true;
    hook.rerender();
    expect(hook.result.current.earnAccount).toBeUndefined();
    mockAccount.isLoading = false;
    hook.rerender();
    expect(mockGetDetails).toHaveBeenCalledTimes(1);
    await act(async () => {
      await hook.result.current.refreshData();
    });
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('2');
    await act(async () => {
      finishOld({ ...reserve, userInfo: { suppliedBalance: '1' } });
      await old;
    });
    await act(async () => {
      await hook.result.current.refreshData();
    });
    expect(mockGetDetails).toHaveBeenCalledTimes(3);
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('2');
  });

  it("reads with the same wallet's account on the market's network", async () => {
    mockAccount.id = 'sol-account';
    mockAccount.address = 'So1ana';
    mockAccount.indexedAccountId = 'hd-1--0';
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValue({
      ...reserve,
      userInfo: { suppliedBalance: '3' },
    });
    const hook = renderHook(() => useBorrowReserveDetailData(solana));
    await waitFor(() =>
      expect(hook.result.current.userInfo?.suppliedBalance).toBe('3'),
    );
    expect(mockGetDetails).toHaveBeenLastCalledWith(
      expect.objectContaining({
        accountId: 'sol-account',
        expectedAccountAddress: 'So1ana',
      }),
    );
  });

  it('reads the market as anyone does when the wallet has no account there', async () => {
    mockAccount.id = undefined;
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValue({ ...reserve, symbol: 'SOL' });
    const hook = renderHook(() => useBorrowReserveDetailData(solana));
    await waitFor(() =>
      expect(hook.result.current.details).toEqual({
        ...reserve,
        symbol: 'SOL',
      }),
    );
    expect(mockGetDetails).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ accountId: expect.anything() }),
    );
  });

  it('waits while the account is still being looked up', async () => {
    mockAccount.id = undefined;
    mockAccount.isLoading = true;
    mockGetDetails.mockReset();
    const hook = renderHook(() => useBorrowReserveDetailData(solana));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetDetails).not.toHaveBeenCalled();
    expect(hook.result.current.isLoading).toBe(true);
    mockAccount.isLoading = false;
    mockAccount.id = 'sol-account';
    mockAccount.indexedAccountId = solana.indexedAccountId;
    mockGetDetails.mockRejectedValueOnce(new Error('timeout'));
    hook.rerender();
    expect(hook.result.current.isLoading).toBe(true);
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  });

  it("never reads with another wallet's account", async () => {
    mockAccount.id = 'sol-account';
    mockAccount.address = 'So1ana';
    mockAccount.indexedAccountId = 'hd-2--0';
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValue({ ...reserve, symbol: 'SOL' });
    const hook = renderHook(() => useBorrowReserveDetailData(solana));
    await waitFor(() =>
      expect(hook.result.current.details).toEqual({
        ...reserve,
        symbol: 'SOL',
      }),
    );
    expect(hook.result.current.earnAccount).toBeUndefined();
    expect(mockGetDetails).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ accountId: expect.anything() }),
    );
  });

  it('does not leak an unverified earnAccount while a switched indexedAccountId is still loading (OK-70212)', async () => {
    mockAccount.id = 'sol-account-1';
    mockAccount.address = 'So1ana1';
    mockAccount.indexedAccountId = 'hd-1--0';
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValue({
      ...reserve,
      userInfo: { suppliedBalance: '5' },
    });
    const initialSolanaProps: Parameters<typeof useBorrowReserveDetailData>[0] =
      solana;
    const hook = renderHook(
      (props: Parameters<typeof useBorrowReserveDetailData>[0]) =>
        useBorrowReserveDetailData(props),
      { initialProps: initialSolanaProps },
    );
    await waitFor(() =>
      expect(hook.result.current.earnAccount?.account.id).toBe('sol-account-1'),
    );

    mockAccount.isLoading = true;
    await act(async () => {
      hook.rerender({
        ...solana,
        accountId: undefined,
        indexedAccountId: 'hd-1--1',
      });
      await Promise.resolve();
    });
    expect(hook.result.current.earnAccount).toBeUndefined();
    expect(hook.result.current.userInfo).toBeUndefined();
  });
});

// QA 099: on the reserve's page, the account was switched on the home; back
// on the page the new account's read timed out. The answer of the account
// before stayed the hook's last one, which it took for a read still on its
// way: the skeleton never left and nothing offered to read again
describe('a read that fails', () => {
  it.each([null, {}])(
    'rejects an unusable detail response %p',
    async (data) => {
      mockGetDetails.mockReset().mockResolvedValueOnce(data);
      const hook = renderHook(() => useBorrowReserveDetailData(params));
      await act(async () => {
        await Promise.resolve();
      });
      expect(hook.result.current.details).toBeUndefined();
      expect(hook.result.current.isLoading).toBe(false);
    },
  );

  it('settles as failed for the account it was made for, not as loading', async () => {
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValueOnce({
      ...reserve,
      userInfo: { suppliedBalance: '10' },
    });
    mockGetDetails.mockRejectedValue(new Error('timeout of 10000ms exceeded'));
    const hook = renderHook(
      (props: typeof params) => useBorrowReserveDetailData(props),
      { initialProps: params },
    );
    await waitFor(() =>
      expect(hook.result.current.userInfo?.suppliedBalance).toBe('10'),
    );
    expect(hook.result.current.isLoading).toBe(false);

    mockAccount.address = '0xB';
    hook.rerender(params);
    // The new account's read is out: the page loads
    expect(hook.result.current.isLoading).toBe(true);
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    expect(hook.result.current.details).toBeUndefined();
    expect(hook.result.current.userInfo).toBeUndefined();

    // Read again, it answers
    mockGetDetails.mockResolvedValue({
      ...reserve,
      userInfo: { suppliedBalance: '3' },
    });
    await act(async () => {
      await hook.result.current.refreshData();
    });
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('3');
    expect(hook.result.current.isLoading).toBe(false);
  });

  it('keeps what the page shows when a later read of the same reserve fails', async () => {
    mockGetDetails.mockReset();
    mockGetDetails.mockResolvedValueOnce({
      ...reserve,
      userInfo: { suppliedBalance: '10' },
    });
    mockGetDetails.mockRejectedValue(new Error('offline'));
    const hook = renderHook(
      (props: typeof params) => useBorrowReserveDetailData(props),
      { initialProps: params },
    );
    await waitFor(() =>
      expect(hook.result.current.userInfo?.suppliedBalance).toBe('10'),
    );
    await act(async () => {
      await hook.result.current.refreshData();
    });
    expect(hook.result.current.userInfo?.suppliedBalance).toBe('10');
    expect(hook.result.current.isLoading).toBe(false);
  });
});
