/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { useLoanRouterFacts } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';

const mockListeners = new Set<(payload: unknown) => void>();
const mockReserves = jest.fn<Promise<unknown>, [unknown]>();
const mockGetAddress = jest.fn<Promise<string>, []>();
const mockEarnAccount = jest.fn<Promise<unknown>, []>();
let mockSelectorVersion = 0;
let mockSelectorAligned = true;
jest.mock('../../hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => {
    const version = mockSelectorVersion;
    return {
      version,
      isAligned: mockSelectorAligned,
      isCurrent: () => version === mockSelectorVersion,
    };
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { AccountUpdate: 'AccountUpdate' },
  appEventBus: {
    on: (_event: string, listener: (payload: unknown) => void) =>
      mockListeners.add(listener),
    off: (_event: string, listener: (payload: unknown) => void) =>
      mockListeners.delete(listener),
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({
    selectedAccount: { othersWalletAccountId: 'account' },
  }),
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const { useCallback, useEffect, useRef, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (read: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = useState<unknown>();
      const readRef = useRef(read);
      readRef.current = read;
      const run = useCallback(
        async () => setResult(await readRef.current()),
        [],
      );
      const depsKey = JSON.stringify(deps);
      useEffect(() => {
        if (depsKey) void run();
      }, [depsKey, run]);
      return { result, run, isLoading: false };
    },
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: () => mockGetAddress() },
    serviceStaking: {
      getEarnAccount: () => mockEarnAccount(),
      getBorrowReserves: (params: unknown) => mockReserves(params),
      getBorrowHealthFactor: async () => undefined,
      getBorrowReserveDetails: async () => undefined,
      getBorrowEModeStatus: async () => undefined,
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
    reserveAddress: 'eth',
    symbol: 'ETH',
    name: 'ETH',
    logoURI: '',
    address: 'eth',
    decimals: 18,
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
const reserves = (amount: string) => ({
  supplied: {
    assets: [
      {
        reserveAddress: 'eth',
        token: { symbol: 'ETH' },
        suppliedAmount: { amount },
      },
    ],
  },
  borrowed: { assets: [] },
  supply: { assets: [] },
  borrow: { assets: [] },
});

beforeEach(() => {
  mockSelectorVersion = 0;
  mockSelectorAligned = true;
  mockListeners.clear();
  mockReserves.mockReset();
  mockGetAddress.mockReset();
  mockGetAddress.mockResolvedValue('0xowner');
  mockEarnAccount.mockReset();
  mockEarnAccount.mockResolvedValue({
    accountId: 'account',
    accountAddress: '0xowner',
  });
});

it('requires fresh facts after a selector A to B to A change', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockReserves
    .mockResolvedValueOnce(reserves('1'))
    .mockReturnValueOnce(pending.promise);
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  const previous = view.result.current.isFactsCurrent;
  mockSelectorVersion += 2;
  expect(previous()).toBe(false);
  view.rerender();
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(2));
  expect(view.result.current.isFactsCurrent()).toBe(false);
  expect(view.result.current.byRoute.has('market')).toBe(false);
  await act(async () => {
    pending.resolve(reserves('2'));
    await pending.promise;
  });
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  expect(view.result.current.byRoute.get('market')?.collateralSupplied).toBe(2);
});

it('does not authorize facts while selected and active accounts are out of sync', async () => {
  mockReserves.mockResolvedValue(reserves('1'));
  mockSelectorAligned = false;
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() =>
    expect(view.result.current.byRoute.has('market')).toBe(true),
  );
  expect(view.result.current.isFactsCurrent()).toBe(false);
  mockSelectorVersion += 1;
  mockSelectorAligned = true;
  view.rerender();
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
});

it('invalidates a captured action synchronously and reloads after an account update', async () => {
  mockReserves.mockResolvedValue(reserves('1'));
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  const wasCurrent = view.result.current.isFactsCurrent;
  act(() => {
    mockListeners.forEach((listener) => listener(undefined));
    expect(wasCurrent()).toBe(false);
  });
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  expect(mockReserves).toHaveBeenCalledTimes(2);
});

it('keeps verified facts for an update that does not change account data', async () => {
  mockReserves.mockResolvedValue(reserves('1'));
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  const isCurrent = view.result.current.isFactsCurrent;
  act(() =>
    mockListeners.forEach((listener) =>
      listener({ isAccountDataChanged: false }),
    ),
  );
  expect(isCurrent()).toBe(true);
  expect(mockReserves).toHaveBeenCalledTimes(1);
});

it('keeps the tracking owner while new account facts are being checked', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockReserves
    .mockResolvedValueOnce(reserves('1'))
    .mockReturnValueOnce(pending.promise);
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  act(() => mockListeners.forEach((listener) => listener(undefined)));
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(2));
  expect(view.result.current.byRoute.has('market')).toBe(false);
  expect(
    view.result.current.trackingByRoute.get('market')?.accountAddress,
  ).toBe('0xowner');
  expect(view.result.current.isFactsCurrent()).toBe(false);
  await act(async () => {
    pending.resolve(reserves('2'));
    await pending.promise;
  });
  await waitFor(() =>
    expect(view.result.current.byRoute.get('market')?.collateralSupplied).toBe(
      2,
    ),
  );
});

it.each(['failure', 'null'] as const)(
  'keeps the tracking owner when account resolution returns %s',
  async (outcome) => {
    mockReserves.mockResolvedValue(reserves('1'));
    const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
    await waitFor(() =>
      expect(view.result.current.isFactsCurrent()).toBe(true),
    );
    if (outcome === 'failure')
      mockEarnAccount.mockRejectedValue(new Error('unavailable'));
    else mockEarnAccount.mockResolvedValue(null);
    act(() => mockListeners.forEach((listener) => listener(undefined)));
    await waitFor(() => expect(mockEarnAccount).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(view.result.current.isFactsCurrent()).toBe(true),
    );
    expect(
      view.result.current.byRoute.get('market')?.networkAccountId,
    ).toBeUndefined();
    expect(
      view.result.current.trackingByRoute.get('market')?.accountAddress,
    ).toBe('0xowner');
  },
);

it('does not publish account facts when final address verification fails', async () => {
  mockReserves.mockResolvedValue(reserves('1'));
  mockGetAddress.mockRejectedValue(new Error('unavailable'));
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(view.result.current.hasFailedRoutes).toBe(true));
  expect(view.result.current.byRoute.has('market')).toBe(false);
});

it('does not publish a late result from before an A to B to A update', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockReserves
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(reserves('1'));
  const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(1));
  act(() => {
    mockListeners.forEach((listener) => listener(undefined));
    mockListeners.forEach((listener) => listener(undefined));
  });
  await waitFor(() =>
    expect(view.result.current.byRoute.get('market')?.collateralSupplied).toBe(
      1,
    ),
  );
  await act(async () => {
    pending.resolve(reserves('99'));
    await pending.promise;
  });
  expect(view.result.current.byRoute.get('market')?.collateralSupplied).toBe(1);
  expect(view.result.current.isFactsCurrent()).toBe(false);
  await act(async () => {
    await view.result.current.refresh();
  });
  expect(view.result.current.isFactsCurrent()).toBe(true);
});
