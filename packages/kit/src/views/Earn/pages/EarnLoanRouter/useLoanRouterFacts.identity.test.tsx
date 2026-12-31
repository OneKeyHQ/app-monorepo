/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useLoanRouterFacts } from './useLoanRouterFacts';

import type { ILoanRoute } from './loanRouter.utils';

const mockListeners = new Set<(payload: unknown) => void>();
const mockReserves = jest.fn<Promise<unknown>, [unknown]>();
const mockGetAddress = jest.fn<Promise<string>, []>();
const mockEarnAccount = jest.fn<Promise<unknown>, []>();
let mockSelectorVersion = 0;
let mockSelectorAligned = true;
let mockRouteFocused = true;
const mockSetStopPolling = jest.fn<boolean, [boolean]>();
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocused,
}));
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
  default: { isNative: false },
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
      return {
        result,
        run,
        isLoading: false,
        setStopPolling: mockSetStopPolling,
      };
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
  platformEnv.isNative = false;
  mockSelectorVersion = 0;
  mockSelectorAligned = true;
  mockRouteFocused = true;
  mockSetStopPolling.mockReset().mockReturnValue(false);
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

it('retires the prior currency and its captured action before refreshing the same account', async () => {
  const pending = Promise.withResolvers<unknown>();
  mockReserves
    .mockResolvedValueOnce(reserves('1'))
    .mockReturnValueOnce(pending.promise);
  const view = renderHook(
    (currencyId: string) => useLoanRouterFacts({ routes: [route], currencyId }),
    { initialProps: 'usd' },
  );
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  const previous = view.result.current.isFactsCurrent;
  view.rerender('cny');
  expect(previous()).toBe(false);
  expect(view.result.current.byRoute.has('market')).toBe(false);
  await act(async () => {
    pending.resolve(reserves('2'));
    await pending.promise;
  });
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  expect(previous()).toBe(false);
});

it('requires a new USD result after returning from a pending CNY request', async () => {
  const cny = Promise.withResolvers<unknown>();
  const usd = Promise.withResolvers<unknown>();
  mockReserves
    .mockResolvedValueOnce(reserves('1'))
    .mockReturnValueOnce(cny.promise)
    .mockReturnValueOnce(usd.promise);
  const view = renderHook(
    (currencyId: string) => useLoanRouterFacts({ routes: [route], currencyId }),
    { initialProps: 'usd' },
  );
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  const previous = view.result.current.isFactsCurrent;
  view.rerender('cny');
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(2));
  view.rerender('usd');
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(3));
  expect(previous()).toBe(false);
  expect(view.result.current.byRoute.has('market')).toBe(false);
  expect(view.result.current.isFactsCurrent()).toBe(false);
  await act(async () => {
    cny.resolve(reserves('99'));
    await cny.promise;
  });
  expect(view.result.current.byRoute.has('market')).toBe(false);
  await act(async () => {
    usd.resolve(reserves('2'));
    await usd.promise;
  });
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  expect(previous()).toBe(false);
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

// An account update used to reload the facts in Electron alone
it.each([false, true])(
  'invalidates a captured action synchronously and reloads after an account update (isNative=%s)',
  async (isNative) => {
    platformEnv.isNative = isNative;
    mockReserves.mockResolvedValue(reserves('1'));
    const view = renderHook(() => useLoanRouterFacts({ routes: [route] }));
    await waitFor(() =>
      expect(view.result.current.isFactsCurrent()).toBe(true),
    );
    const wasCurrent = view.result.current.isFactsCurrent;
    act(() => {
      mockListeners.forEach((listener) => listener(undefined));
      expect(wasCurrent()).toBe(false);
    });
    await waitFor(() =>
      expect(view.result.current.isFactsCurrent()).toBe(true),
    );
    expect(mockReserves).toHaveBeenCalledTimes(2);
  },
);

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
  expect(view.result.current.isRoutePending('market')).toBe(true);
  await waitFor(() => expect(view.result.current.hasFailedRoutes).toBe(true));
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.byRoute.has('market')).toBe(false);
  expect(view.result.current.isRoutePending('market')).toBe(false);
  mockGetAddress.mockResolvedValue('0xowner');
  await act(async () => {
    await view.result.current.refresh();
  });
  expect(view.result.current.hasFailedRoutes).toBe(false);
  expect(view.result.current.isRoutePending('market')).toBe(false);
  expect(view.result.current.byRoute.has('market')).toBe(true);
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

it('pauses only the timed read while another page covers the window', async () => {
  mockReserves.mockResolvedValue(reserves('1'));
  const other: ILoanRoute = { ...route, key: 'other' };
  const view = renderHook(
    ({ routes }: { routes: ILoanRoute[] }) => useLoanRouterFacts({ routes }),
    { initialProps: { routes: [route] } },
  );
  await waitFor(() => expect(view.result.current.isFactsCurrent()).toBe(true));
  expect(mockSetStopPolling).toHaveBeenLastCalledWith(false);

  mockRouteFocused = false;
  view.rerender({ routes: [route] });
  expect(mockSetStopPolling).toHaveBeenLastCalledWith(true);
  expect(mockReserves).toHaveBeenCalledTimes(1);

  // A read the routes ask for still runs while covered, and the pause is
  // applied again after it
  mockSetStopPolling.mockClear();
  view.rerender({ routes: [route, other] });
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(2));
  expect(mockSetStopPolling).toHaveBeenLastCalledWith(true);

  mockRouteFocused = true;
  view.rerender({ routes: [route, other] });
  expect(mockSetStopPolling).toHaveBeenLastCalledWith(false);
});

it('reports a failed reserve read once for shared routes and recovers on refresh (OK-69814)', async () => {
  const log = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
  try {
    const failure = new Error('synthetic reserve failure');
    mockReserves
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(reserves('2'));
    const routes = [
      route,
      { ...route, key: 'same-market' },
      {
        ...route,
        key: 'another',
        market: { ...route.market, marketAddress: 'another' },
      },
    ];
    const view = renderHook(() => useLoanRouterFacts({ routes }));
    await waitFor(() => expect(view.result.current.hasFailedRoutes).toBe(true));
    expect(mockReserves).toHaveBeenCalledTimes(2);
    expect(view.result.current.byRoute.has('market')).toBe(false);
    expect(view.result.current.byRoute.has('same-market')).toBe(false);
    expect(view.result.current.byRoute.has('another')).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      {
        flow: 'borrow',
        step: 'readLoanMarketPosition',
        reason: 'reserveReadFailed',
        networkId: 'evm--1',
      },
      failure,
    );
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.hasFailedRoutes).toBe(false);
    expect(view.result.current.byRoute.get('market')?.collateralSupplied).toBe(
      2,
    );
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});
