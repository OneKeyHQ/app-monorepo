/** @jest-environment jsdom */

import * as React from 'react';
import type { ReactNode } from 'react';

import { act, render, renderHook, waitFor } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useEarnDesktopWalletHoldings } from './useEarnDesktopHomeData';

const accountId = 'external--wc--holdings-test--0';
let mockActiveAccountId = accountId;
let mockSelected = 0;
let mockBackgroundSelected = 0;
let mockSelectorVersion = 0;
let mockSelectedAccountId = accountId;
const mockGetDBAccount = jest.fn(async () => account(mockBackgroundSelected));
const mockGetAllNetworkAccounts = jest.fn(async (_args: unknown) => ({
  accountsInfo: [
    {
      accountId: mockActiveAccountId,
      networkId: 'evm--1',
      apiAddress: mockBackgroundSelected ? '0xbbb' : '0xaaa',
    },
  ],
}));
const local = (amount: string, symbol = 'USDC') => {
  const key = symbol.toLowerCase();
  const tokenListMap: Record<
    string,
    { balanceParsed: string; fiatValue: string }
  > = {
    [key]: {
      balanceParsed: amount,
      fiatValue: '1',
    },
  };
  return [
    {
      accountId: mockActiveAccountId,
      networkId: 'evm--1',
      tokenList: [{ $key: key, symbol }],
      smallBalanceTokenList: [],
      tokenListMap,
    },
  ];
};
const mockGetAccountsLocalTokens = jest.fn(
  async (): Promise<Array<ReturnType<typeof local>[number] | null>> =>
    local(mockBackgroundSelected ? '2' : '1'),
);
const mockGetAddress = jest.fn(async () =>
  mockBackgroundSelected ? '0xbbb' : '0xaaa',
);
const mockFetchAccountTokens = jest.fn(async (_args: unknown) => fresh('3'));

function fresh(amount: string, symbol = 'USDC') {
  const key = symbol.toLowerCase();
  const map: Record<string, { balanceParsed: string; fiatValue: string }> = {
    [key]: { balanceParsed: amount, fiatValue: amount },
  };
  return {
    tokens: {
      data: [{ $key: key, symbol }],
      map,
    },
    smallBalanceTokens: { data: [], map: {} },
  };
}

function account(selected: number) {
  return {
    id: mockActiveAccountId,
    name: 'External',
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address: '',
    addresses: {},
    connectedAddresses: { evm: '0xaaa,0xbbb' },
    selectedAddress: { evm: selected },
  };
}

// What the selector holds when a check reads it, as the hooks read it
const mockReadSelector = () => ({
  selected: { othersWalletAccountId: mockSelectedAccountId },
  active: { dbAccount: account(mockSelected) },
});

jest.mock('@onekeyhq/components', () => {
  const deferredModule = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getDBAccount: () => mockGetDBAccount(),
      getAccountAddressForApi: () => mockGetAddress(),
    },
    serviceAllNetwork: {
      getAllNetworkAccounts: (args: unknown) => mockGetAllNetworkAccounts(args),
    },
    serviceToken: {
      getAccountsLocalTokens: () => mockGetAccountsLocalTokens(),
      fetchAccountTokens: (args: unknown) => mockFetchAccountTokens(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  // The screen sits in an account selector
  useAccountSelectorContextData: () => ({ store: {} }),
  useSelectedAccount: () => ({
    selectedAccount: { othersWalletAccountId: mockSelectedAccountId },
  }),
  useActiveAccount: () => ({
    activeAccount: {
      ready: true,
      account: { id: mockActiveAccountId },
      dbAccount: account(mockSelected),
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: { reloadActiveAccountInfo: async () => undefined },
    }),
  }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/platformEnv')
  >('@onekeyhq/shared/src/platformEnv');
  return { __esModule: true, default: { ...actual.default, isNative: false } };
});

beforeEach(() => {
  mockActiveAccountId = accountId;
  mockSelected = 0;
  mockBackgroundSelected = 0;
  mockSelectorVersion = 0;
  mockSelectedAccountId = accountId;
  mockGetDBAccount.mockClear();
  mockGetAllNetworkAccounts.mockClear();
  mockGetAccountsLocalTokens
    .mockReset()
    .mockImplementation(async () => local(mockBackgroundSelected ? '2' : '1'));
  mockGetAddress
    .mockReset()
    .mockImplementation(async () =>
      mockBackgroundSelected ? '0xbbb' : '0xaaa',
    );
  mockFetchAccountTokens.mockReset().mockImplementation(async () => fresh('3'));
  act(() => void appEventBus.emit(EAppEventBusNames.WalletClear, undefined));
});
jest.mock('../../hooks/useEarnSelectorRevision', () => {
  const { useCallback, useRef } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useEarnSelectorRevision: () => {
      const initial = useRef(mockSelectorVersion);
      const expected = mockSelectorVersion;
      const version = expected - initial.current;
      const isCurrent = useCallback(
        () => expected === mockSelectorVersion,
        [expected],
      );
      return {
        version,
        isAligned: true,
        read: mockReadSelector,
        isCurrent,
        isSelectionCurrent: isCurrent,
        isOwnerCurrent: isCurrent,
        subscribeToChanges: () => () => undefined,
      };
    },
  };
});

it('hides old external-wallet holdings once the wallet is found holding another address', async () => {
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.ownerAccountId).toBe(accountId);
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('1');

  act(() => {
    mockBackgroundSelected = 1;
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  });
  view.rerender();
  await waitFor(() => expect(view.result.current.isLoaded).toBe(false));
  expect(view.result.current.holdings.size).toBe(0);

  mockSelected = 1;
  mockSelectorVersion += 1;
  view.rerender();
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('2'),
  );
  expect(mockGetAllNetworkAccounts).toHaveBeenLastCalledWith(
    expect.objectContaining({ skipCache: true }),
  );
});

it('keeps an external account on the shared wallet path on native', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
  try {
    const view = renderHook(() =>
      useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.isExternalOwner).toBe(false);
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('1');
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
  }
});

it('hides an old external account while the selector switches to an imported account', async () => {
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('1');
  act(() => {
    mockSelectedAccountId = 'imported--another-account';
    mockSelectorVersion += 1;
  });
  view.rerender();
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.holdings.size).toBe(0);
});

it('leaves a failed network out without failing the external wallet, and reads it again on refresh', async () => {
  mockFetchAccountTokens.mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  await act(async () => {});
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.networkGroups).toHaveLength(0);
  expect(mockFetchAccountTokens).toHaveBeenCalledWith(
    expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
  );
  await act(async () => view.result.current.refresh());
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.isLoaded).toBe(true);
});

it('uses verified Base balances for the guide and leaves a failed external network out', async () => {
  const base = 'evm--8453';
  const networks = [base, 'evm--1'];
  const accounts = {
    accountsInfo: networks.map((networkId) => ({
      accountId,
      networkId,
      apiAddress: '0xaaa',
    })),
  };
  mockGetAllNetworkAccounts
    .mockResolvedValueOnce(accounts)
    .mockResolvedValueOnce(accounts);
  const cached = networks.map((networkId) => ({ ...local('1')[0], networkId }));
  mockGetAccountsLocalTokens
    .mockResolvedValueOnce(cached)
    .mockResolvedValueOnce(cached);
  const baseRead = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockReturnValueOnce(baseRead.promise)
    .mockRejectedValue(new Error('unavailable'));

  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: networks,
    }),
  );
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  expect(view.result.current.isGuideBalanceReady).toBe(false);
  await act(async () => {
    baseRead.resolve(fresh('0'));
    await baseRead.promise;
  });
  await waitFor(() =>
    expect(view.result.current.isGuideBalanceReady).toBe(true),
  );
  expect(view.result.current.hasError).toBe(false);
  expect(
    view.result.current.networkGroups.map(({ networkId }) => networkId),
  ).toEqual([base]);

  await act(async () => view.result.current.refresh());
  await waitFor(() =>
    expect(view.result.current.isGuideBalanceReady).toBe(false),
  );
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.networkGroups).toHaveLength(0);
});

it("shows A's own read again after switching A to B to A, never B's", async () => {
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockReturnValueOnce(old.promise)
    .mockImplementation(async () => fresh(mockBackgroundSelected ? '2' : '3'));
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  act(() => {
    mockBackgroundSelected = 1;
    mockSelected = 1;
    mockSelectorVersion += 1;
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  });
  view.rerender();
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('2'),
  );
  act(() => {
    mockBackgroundSelected = 0;
    mockSelected = 0;
    mockSelectorVersion += 1;
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  });
  view.rerender();
  // The same owner is back, with its cached list and its read in flight
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('1'),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('99'),
  );
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2);
});

it('keeps a later forced read when the original shared read finishes last', async () => {
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(fresh('5'));
  const view = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  ]);
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(view.result.current[1]?.accounts).toHaveLength(1));
  await act(async () => view.result.current[1]?.refresh());
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(view.result.current[1]?.holdings.get('usdc')?.amount).toBe('5'),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  await waitFor(() =>
    expect(view.result.current[0]?.holdings.get('usdc')?.amount).toBe('5'),
  );
});

it('shares a pending token list between two views of the same wallet', async () => {
  mockActiveAccountId = 'imported--holdings-overlap--0';
  mockSelectedAccountId = '';
  const pending = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens.mockReturnValue(pending.promise);
  const useHoldings = () =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    });
  const first = renderHook(useHoldings);
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  const second = renderHook(useHoldings);
  await waitFor(() =>
    expect(mockGetAccountsLocalTokens).toHaveBeenCalledTimes(2),
  );

  await act(async () => {
    pending.resolve(fresh('5'));
    await pending.promise;
  });
  await waitFor(() => {
    expect(first.result.current.holdings.get('usdc')?.amount).toBe('5');
    expect(second.result.current.holdings.get('usdc')?.amount).toBe('5');
  });
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1);
});

it('restores the same verified owner cache while its next read is pending', async () => {
  const useWallet = () =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    });
  const first = renderHook(useWallet);
  await waitFor(() =>
    expect(first.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  first.unmount();
  const pending =
    Promise.withResolvers<
      Awaited<ReturnType<typeof mockGetAllNetworkAccounts>>
    >();
  mockGetAllNetworkAccounts.mockReturnValueOnce(pending.promise);
  const second = renderHook(useWallet);
  await waitFor(() =>
    expect(second.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  expect(second.result.current.isLoaded).toBe(true);
  await act(async () => {
    pending.resolve({
      accountsInfo: [{ accountId, networkId: 'evm--1', apiAddress: '0xaaa' }],
    });
    await pending.promise;
  });
});

it('does not display expired shared balances when an inactive view mounts', async () => {
  const first = renderHook(() =>
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  );
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  first.unmount();
  const callsBefore = mockGetDBAccount.mock.calls.length;
  const future = Date.now() + 121_000;
  const now = jest.spyOn(Date, 'now').mockReturnValue(future);
  try {
    const second = renderHook(() =>
      useEarnDesktopWalletHoldings({ isActive: false, refreshNetworkIds: [] }),
    );
    await waitFor(() =>
      expect(mockGetDBAccount.mock.calls.length).toBeGreaterThan(callsBefore),
    );
    expect(second.result.current.isLoaded).toBe(false);
    expect(second.result.current.holdings.size).toBe(0);
    second.unmount();
  } finally {
    now.mockRestore();
  }
});

it('leaves out a previous fresh group when its address cannot be verified', async () => {
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  mockGetAddress.mockRejectedValueOnce(new Error('unavailable'));
  mockGetAccountsLocalTokens.mockResolvedValueOnce([]);
  await act(async () => view.result.current.refresh());
  await waitFor(() =>
    expect(view.result.current.networkGroups).toHaveLength(0),
  );
  expect(view.result.current.holdings.get('usdc')).toBeUndefined();
});

it('does not let an older success bring back a network whose newer read failed', async () => {
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockReturnValueOnce(old.promise)
    .mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  ]);
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(view.result.current[1]?.accounts).toHaveLength(1));
  await act(async () => view.result.current[1]?.refresh());
  await waitFor(() =>
    expect(view.result.current[1]?.networkGroups).toHaveLength(0),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  await act(async () => {});
  expect(view.result.current[0]?.networkGroups).toHaveLength(0);
  expect(view.result.current[0]?.hasError).toBe(false);
});

it('keeps the later cache read when two views finish in reverse order', async () => {
  const old =
    Promise.withResolvers<
      Awaited<ReturnType<typeof mockGetAccountsLocalTokens>>
    >();
  mockGetAccountsLocalTokens
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(local('5'));
  const view = renderHook(() => [
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  ]);
  await waitFor(() =>
    expect(view.result.current[1]?.holdings.get('usdc')?.amount).toBe('5'),
  );
  await act(async () => {
    old.resolve(local('99'));
    await old.promise;
  });
  await waitFor(() =>
    expect(view.result.current[0]?.holdings.get('usdc')?.amount).toBe('5'),
  );
});

it('takes a newer network failure out of another already loaded view', async () => {
  const later = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('5'))
    .mockReturnValueOnce(later.promise);
  const view = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  ]);
  await waitFor(() =>
    expect(view.result.current[0]?.holdings.get('usdc')?.amount).toBe('5'),
  );
  await waitFor(() =>
    expect(view.result.current[1]?.holdings.get('usdc')?.amount).toBe('5'),
  );
  await act(async () => view.result.current[1]?.refresh());
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  await act(async () => {
    later.reject(new Error('offline'));
    await later.promise.catch(() => undefined);
  });
  await waitFor(() =>
    expect(view.result.current[0]?.networkGroups).toHaveLength(0),
  );
  expect(view.result.current[0]?.hasError).toBe(false);
});

it('leaves an unread network out of views that do not refresh it', async () => {
  const later = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens.mockReturnValueOnce(later.promise);
  const view = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  ]);
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1));
  await act(async () => {
    later.reject(new Error('offline'));
    await later.promise.catch(() => undefined);
  });
  await waitFor(() =>
    expect(view.result.current[1]?.networkGroups).toHaveLength(0),
  );
  expect(view.result.current[1]?.hasError).toBe(false);
});

it('keeps the holdings and reads nothing again when only the header network changes', async () => {
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  const calls = mockGetAccountsLocalTokens.mock.calls.length;
  act(() => {
    mockSelectorVersion += 1;
  });
  view.rerender();
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('1');
  await act(async () => {});
  expect(mockGetAccountsLocalTokens).toHaveBeenCalledTimes(calls);
});

// React 19 exposes Activity at runtime, ahead of the installed React types.
const WalletActivity = (
  React as typeof React & {
    Activity: React.ComponentType<{
      mode: 'visible' | 'hidden';
      children?: ReactNode;
    }>;
  }
).Activity;

it('preserves a forced wallet refresh across retained effect reconnection', async () => {
  const pending = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('3'))
    .mockReturnValue(pending.promise);
  const resultRef: {
    current?: ReturnType<typeof useEarnDesktopWalletHoldings>;
  } = {};
  function Probe() {
    resultRef.current = useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    });
    return null;
  }
  const view = render(
    <WalletActivity mode="visible">
      <Probe />
    </WalletActivity>,
  );
  await waitFor(() =>
    expect(resultRef.current?.holdings.get('usdc')?.amount).toBe('3'),
  );
  act(() => {
    void resultRef.current?.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  view.rerender(
    <WalletActivity mode="hidden">
      <Probe />
    </WalletActivity>,
  );
  view.rerender(
    <WalletActivity mode="visible">
      <Probe />
    </WalletActivity>,
  );
  await act(async () => {
    pending.resolve(fresh('5'));
    await pending.promise;
  });
  await waitFor(() =>
    expect(resultRef.current?.holdings.get('usdc')?.amount).toBe('5'),
  );
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2);
  view.unmount();
});

it('keeps the latest forced refresh when an older one finishes late', async () => {
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  const current = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('3'))
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(current.promise);
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  act(() => {
    void view.result.current.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  act(() => {
    void view.result.current.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(3));
  await act(async () => {
    current.resolve(fresh('5'));
    await current.promise;
  });
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('5'),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('5');
  view.unmount();
});

it('does not publish an older wallet refresh while a newer refresh prepares', async () => {
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  const nextCache = Promise.withResolvers<ReturnType<typeof local>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('3'))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(fresh('5'));
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  act(() => {
    void view.result.current.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  const cacheCalls = mockGetAccountsLocalTokens.mock.calls.length;
  mockGetAccountsLocalTokens.mockReturnValueOnce(nextCache.promise);
  act(() => {
    void view.result.current.refresh();
  });
  await waitFor(() =>
    expect(mockGetAccountsLocalTokens).toHaveBeenCalledTimes(cacheCalls + 1),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('3');
  await act(async () => {
    nextCache.resolve(local('1'));
    await nextCache.promise;
  });
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('5'),
  );
  view.unmount();
});

it('refreshes an internal wallet when the latest cache lookup fails', async () => {
  mockActiveAccountId = 'imported--holdings-test--0';
  mockSelectedAccountId = '';
  const old = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('3'))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(fresh('5'));
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('3'),
  );
  act(() => {
    void view.result.current.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  mockGetAccountsLocalTokens.mockRejectedValueOnce(new Error('cache offline'));
  await act(async () => {
    await view.result.current.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('5'),
  );
  await act(async () => {
    old.resolve(fresh('99'));
    await old.promise;
  });
  expect(view.result.current.holdings.get('usdc')?.amount).toBe('5');
  view.unmount();
});

it('keeps isFreshLoaded true within 119.9s first-frame TTL and false after 120.1s expiry until fresh balances return (P2-R18-02)', async () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2026-12-31T00:00:00Z'));
    mockActiveAccountId = 'external--wc--fresh-ttl-test--0';
    mockSelectedAccountId = mockActiveAccountId;
    mockSelected = 0;
    mockBackgroundSelected = 0;
    mockGetAccountsLocalTokens.mockResolvedValue(local('1'));
    mockFetchAccountTokens.mockResolvedValue(fresh('10'));

    const first = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(first.result.current.isFreshLoaded).toBe(true));
    first.unmount();

    // At 119.9s (< 120s first-frame TTL): retained fresh frame is still valid -> isFreshLoaded is true before new RPC resolves
    jest.advanceTimersByTime(119_900);
    const pendingAt119 = Promise.withResolvers<ReturnType<typeof fresh>>();
    mockFetchAccountTokens.mockReturnValueOnce(pendingAt119.promise);
    const withinTtl = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(withinTtl.result.current.isLoaded).toBe(true));
    expect(withinTtl.result.current.isFreshLoaded).toBe(true);
    await act(async () => {
      pendingAt119.resolve(fresh('10'));
      await pendingAt119.promise;
    });
    withinTtl.unmount();

    // Advance 120.1s past that fresh write: localDB cache ('1') loads first with isLoaded=true & isFreshLoaded=false until fresh fetch ('10') settles
    jest.advanceTimersByTime(120_100);
    const pendingAt120 = Promise.withResolvers<ReturnType<typeof fresh>>();
    mockFetchAccountTokens.mockReturnValueOnce(pendingAt120.promise);
    const afterTtl = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(afterTtl.result.current.isLoaded).toBe(true));
    expect(afterTtl.result.current.holdings.get('usdc')?.amount).toBe('1');
    expect(afterTtl.result.current.isFreshLoaded).toBe(false);

    await act(async () => {
      pendingAt120.resolve(fresh('10'));
      await pendingAt120.promise;
    });
    await waitFor(() =>
      expect(afterTtl.result.current.isFreshLoaded).toBe(true),
    );
    expect(afterTtl.result.current.holdings.get('usdc')?.amount).toBe('10');
    afterTtl.unmount();

    // R20-04: WarmDepositPage on Arbitrum republishing merged firstFrame after 120.1s must NOT mark >120s Ethereum group as fresh
    mockGetAllNetworkAccounts.mockResolvedValue({
      accountsInfo: [
        {
          accountId: mockActiveAccountId,
          networkId: 'evm--1',
          apiAddress: '0xaaa',
        },
        {
          accountId: mockActiveAccountId,
          networkId: 'evm--42161',
          apiAddress: '0xaaa',
        },
      ],
    });
    jest.advanceTimersByTime(120_100);
    const pendingEthRpc = Promise.withResolvers<ReturnType<typeof fresh>>();
    mockFetchAccountTokens.mockImplementation((args: unknown) => {
      const netId = (args as { networkId?: string })?.networkId;
      return netId === 'evm--1'
        ? pendingEthRpc.promise
        : Promise.resolve(fresh('10'));
    });
    const arbWarm = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--42161'],
      }),
    );
    await waitFor(() =>
      expect(arbWarm.result.current.isFreshLoaded).toBe(true),
    );
    const ethView = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(ethView.result.current.isLoaded).toBe(true));
    expect(ethView.result.current.isFreshLoaded).toBe(false);
    await act(async () => {
      pendingEthRpc.resolve(fresh('10'));
      await pendingEthRpc.promise;
    });
    await waitFor(() =>
      expect(ethView.result.current.isFreshLoaded).toBe(true),
    );
    arbWarm.unmount();
    ethView.unmount();

    // R20-05: Balance RPC failure must NOT mark isFreshLoaded=true
    jest.advanceTimersByTime(120_100);
    mockFetchAccountTokens.mockRejectedValueOnce(new Error('rpc failed'));
    const failedRpcView = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() =>
      expect(failedRpcView.result.current.isLoaded).toBe(true),
    );
    expect(failedRpcView.result.current.isFreshLoaded).toBe(false);
    failedRpcView.unmount();

    // P2-R21-02: Mounted external & internal views crossing 120s TTL must invalidate isFreshLoaded immediately
    for (const walletCase of [
      { id: 'external--wc--mounted-ttl-test--0', external: true },
      { id: 'imported--mounted-ttl-test--0', external: false },
    ]) {
      mockActiveAccountId = walletCase.id;
      mockSelectedAccountId = walletCase.external ? walletCase.id : '';
      mockGetAllNetworkAccounts.mockResolvedValue({
        accountsInfo: [
          {
            accountId: walletCase.id,
            networkId: 'evm--1',
            apiAddress: '0xaaa',
          },
          {
            accountId: walletCase.id,
            networkId: 'evm--42161',
            apiAddress: '0xaaa',
          },
        ],
      });
      mockGetAccountsLocalTokens.mockResolvedValue(local('1'));
      mockFetchAccountTokens.mockResolvedValue(fresh('10'));
      const mountedEth = renderHook(() =>
        useEarnDesktopWalletHoldings({
          isActive: true,
          refreshNetworkIds: ['evm--1'],
        }),
      );
      await waitFor(() =>
        expect(mountedEth.result.current.isFreshLoaded).toBe(true),
      );
      act(() => {
        jest.advanceTimersByTime(115_000);
      });
      const pendingEthRefresh =
        Promise.withResolvers<ReturnType<typeof fresh>>();
      mockFetchAccountTokens.mockImplementation((args: unknown) => {
        const netId = (args as { networkId?: string })?.networkId;
        return netId === 'evm--1'
          ? pendingEthRefresh.promise
          : Promise.resolve(fresh('10'));
      });
      const arbWarmNext = renderHook(() =>
        useEarnDesktopWalletHoldings({
          isActive: true,
          refreshNetworkIds: ['evm--42161'],
        }),
      );
      await waitFor(() =>
        expect(arbWarmNext.result.current.isFreshLoaded).toBe(true),
      );
      act(() => {
        jest.advanceTimersByTime(6100);
      });
      mountedEth.rerender();
      expect(mountedEth.result.current.isFreshLoaded).toBe(false);
      await act(async () => {
        pendingEthRefresh.resolve(fresh('10'));
        await pendingEthRefresh.promise;
      });
      arbWarmNext.unmount();
      mountedEth.unmount();
    }
  } finally {
    jest.useRealTimers();
  }
});

it('propagates internal-wallet RPC failures across sibling views and fetches again on immediate remount (P2-R21-03)', async () => {
  mockActiveAccountId = 'imported--dual-view-fail--0';
  mockSelectedAccountId = '';
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockGetAccountsLocalTokens.mockResolvedValue(local('1'));
  const forcedFail = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('5'))
    .mockReturnValueOnce(forcedFail.promise)
    .mockResolvedValueOnce(fresh('8'));

  const dualView = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  ]);
  await waitFor(() =>
    expect([
      dualView.result.current[0]?.isFreshLoaded,
      dualView.result.current[1]?.isFreshLoaded,
    ]).toEqual([true, true]),
  );
  await act(async () => {
    void dualView.result.current[1]?.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  await act(async () => {
    forcedFail.reject(new Error('rpc offline'));
    await forcedFail.promise.catch(() => undefined);
  });
  await waitFor(() =>
    expect([
      dualView.result.current[0]?.isFreshLoaded,
      dualView.result.current[1]?.isFreshLoaded,
    ]).toEqual([false, false]),
  );
  dualView.unmount();

  // Remount immediately after network recovery: must NOT reuse stale pre-failure balance
  const remounted = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(remounted.result.current.isFreshLoaded).toBe(true),
  );
  expect(remounted.result.current.holdings.get('usdc')?.amount).toBe('8');
  remounted.unmount();
});

it('keeps isFreshLoaded false when account or address loading fails before any balance RPC runs (P2-R21-04)', async () => {
  // 1. External wallet getAccountAddressForApi fails
  mockActiveAccountId = 'external--wc--addr-fail--0';
  mockSelectedAccountId = mockActiveAccountId;
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockGetAddress.mockRejectedValueOnce(new Error('address unavailable'));
  const externalAddressFailureView = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(externalAddressFailureView.result.current.isLoaded).toBe(true),
  );
  expect(externalAddressFailureView.result.current.accounts).toEqual([]);
  expect(externalAddressFailureView.result.current.isFreshLoaded).toBe(false);
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(0);
  externalAddressFailureView.unmount();

  // 2. Internal wallet first getAllNetworkAccounts fails
  mockActiveAccountId = 'imported--net-account-fail--0';
  mockSelectedAccountId = '';
  mockGetAllNetworkAccounts.mockRejectedValueOnce(
    new Error('accounts unavailable'),
  );
  const internalAccountFailureView = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(internalAccountFailureView.result.current.isLoaded).toBe(true),
  );
  expect(internalAccountFailureView.result.current.accounts).toEqual([]);
  expect(internalAccountFailureView.result.current.isFreshLoaded).toBe(false);
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(0);
  internalAccountFailureView.unmount();

  // 3. Internal wallet first getAccountsLocalTokens fails
  mockActiveAccountId = 'imported--local-token-fail--0';
  mockSelectedAccountId = '';
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockGetAccountsLocalTokens.mockRejectedValueOnce(
    new Error('local db unavailable'),
  );
  const internalLocalFailureView = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() =>
    expect(internalLocalFailureView.result.current.isLoaded).toBe(true),
  );
  expect(internalLocalFailureView.result.current.accounts).toEqual([]);
  expect(internalLocalFailureView.result.current.isFreshLoaded).toBe(false);
  expect(mockFetchAccountTokens).toHaveBeenCalledTimes(0);
  internalLocalFailureView.unmount();
});

it('keeps internal-wallet holdings and isFreshLoaded on the same snapshot across async transitions and sibling recovery (P2-R22-01)', async () => {
  // 1. Local cache ETH -> async RPC USDT: never renders an intermediate frame where isFreshLoaded=true while holdings still only have ETH
  mockActiveAccountId = 'imported--atomic-fresh-snapshot--0';
  mockSelectedAccountId = '';
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockGetAccountsLocalTokens.mockResolvedValue(local('1', 'ETH'));
  const pendingUsdt = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens.mockReturnValueOnce(pendingUsdt.promise);

  const observedFrames: Array<{
    isFreshLoaded: boolean;
    hasEth: boolean;
    hasUsdt: boolean;
  }> = [];
  function SnapshotProbe() {
    const state = useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    });
    observedFrames.push({
      isFreshLoaded: state.isFreshLoaded,
      hasEth: state.holdings.has('eth'),
      hasUsdt: state.holdings.has('usdt'),
    });
    return null;
  }
  const probeView = render(<SnapshotProbe />);
  await waitFor(() =>
    expect(observedFrames.some((frame) => frame.hasEth)).toBe(true),
  );
  await act(async () => {
    pendingUsdt.resolve(fresh('10', 'USDT'));
    await pendingUsdt.promise;
  });
  await waitFor(() =>
    expect(
      observedFrames.some((frame) => frame.isFreshLoaded && frame.hasUsdt),
    ).toBe(true),
  );
  expect(
    observedFrames.some(
      (frame) => frame.isFreshLoaded && frame.hasEth && !frame.hasUsdt,
    ),
  ).toBe(false);
  probeView.unmount();

  // 2. Mounted sibling recovery: View 0 fails ('5' / false), Sibling View 1 refreshes and succeeds ('8' / true) -> View 0 updates to '8' / true too
  mockActiveAccountId = 'imported--sibling-recovery-snapshot--0';
  mockSelectedAccountId = '';
  mockFetchAccountTokens.mockReset();
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockGetAccountsLocalTokens.mockResolvedValue(local('1'));
  const view0Fail = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens
    .mockResolvedValueOnce(fresh('5'))
    .mockReturnValueOnce(view0Fail.promise)
    .mockResolvedValueOnce(fresh('8'));

  const siblingViews = renderHook(() => [
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  ]);
  await waitFor(() =>
    expect([
      siblingViews.result.current[0]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[0]?.isFreshLoaded,
      siblingViews.result.current[1]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[1]?.isFreshLoaded,
    ]).toEqual(['5', true, '5', true]),
  );
  await act(async () => {
    void siblingViews.result.current[0]?.refresh();
  });
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  await act(async () => {
    view0Fail.reject(new Error('rpc offline'));
    await view0Fail.promise.catch(() => undefined);
  });
  await waitFor(() =>
    expect([
      siblingViews.result.current[0]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[0]?.isFreshLoaded,
      siblingViews.result.current[1]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[1]?.isFreshLoaded,
    ]).toEqual(['5', false, '5', false]),
  );
  await act(async () => {
    await siblingViews.result.current[1]?.refresh();
  });
  await waitFor(() =>
    expect([
      siblingViews.result.current[0]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[0]?.isFreshLoaded,
      siblingViews.result.current[1]?.holdings.get('usdc')?.amount,
      siblingViews.result.current[1]?.isFreshLoaded,
    ]).toEqual(['8', true, '8', true]),
  );
  siblingViews.unmount();

  // 3. P2-R23-01: Internal wallet disabling Ethereum (keeping only Arbitrum) must drop Ethereum's old shared fresh group
  mockActiveAccountId = 'hd--disable-network-test--0';
  mockSelectedAccountId = '';
  let enabledNetworks = ['evm--1', 'evm--42161'];
  mockGetAllNetworkAccounts.mockImplementation(async () => ({
    accountsInfo: enabledNetworks.map((networkId) => ({
      accountId: mockActiveAccountId,
      networkId,
      apiAddress: '0xaaa',
    })),
  }));
  mockGetAccountsLocalTokens.mockImplementation(async () =>
    enabledNetworks.map((networkId) => ({
      ...local('0', networkId === 'evm--1' ? 'USDT' : 'USDC')[0],
      networkId,
    })),
  );
  mockFetchAccountTokens.mockImplementation(async (args: unknown) => {
    const netId = (args as { networkId?: string })?.networkId;
    return netId === 'evm--1' ? fresh('5', 'USDT') : fresh('2', 'USDC');
  });
  const sibling = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1', 'evm--42161'],
    }),
  );
  await waitFor(() =>
    expect(sibling.result.current.holdings.get('usdt')?.amount).toBe('5'),
  );
  const networkFilterView = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1', 'evm--42161'],
    }),
  );
  await waitFor(() =>
    expect(networkFilterView.result.current.holdings.get('usdt')?.amount).toBe(
      '5',
    ),
  );
  enabledNetworks = ['evm--42161'];
  await act(async () => {
    await networkFilterView.result.current.refresh();
  });
  await waitFor(() =>
    expect(networkFilterView.result.current.accountNetworkIds).toEqual([
      'evm--42161',
    ]),
  );
  expect(networkFilterView.result.current.holdings.get('usdt')).toBeUndefined();
  expect(networkFilterView.result.current.holdings.get('usdc')?.amount).toBe(
    '2',
  );
  expect(sibling.result.current.accountNetworkIds).toEqual(['evm--42161']);
  expect(sibling.result.current.holdings.has('usdt')).toBe(false);
  sibling.unmount();
  networkFilterView.unmount();

  // 4. P2-R23-02: Mounted sibling view recovered to '8' must stay on '8' / false (never regressing to '5' / false) after 120.1s TTL expiry
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2026-12-31T02:00:00Z'));
    mockActiveAccountId = 'imported--ttl-retain-recovered--0';
    mockSelectedAccountId = '';
    mockGetAllNetworkAccounts.mockResolvedValue({
      accountsInfo: [
        {
          accountId: mockActiveAccountId,
          networkId: 'evm--1',
          apiAddress: '0xaaa',
        },
      ],
    });
    mockGetAccountsLocalTokens.mockResolvedValue(local('1'));
    const failOnce = Promise.withResolvers<ReturnType<typeof fresh>>();
    mockFetchAccountTokens
      .mockResolvedValueOnce(fresh('5'))
      .mockReturnValueOnce(failOnce.promise)
      .mockResolvedValueOnce(fresh('8'));

    const ttlSiblings = renderHook(() => [
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    ]);
    await waitFor(() =>
      expect([
        ttlSiblings.result.current[0]?.holdings.get('usdc')?.amount,
        ttlSiblings.result.current[0]?.isFreshLoaded,
      ]).toEqual(['5', true]),
    );
    await act(async () => {
      void ttlSiblings.result.current[0]?.refresh();
    });
    await act(async () => {
      failOnce.reject(new Error('rpc offline'));
      await failOnce.promise.catch(() => undefined);
    });
    await waitFor(() =>
      expect(ttlSiblings.result.current[0]?.isFreshLoaded).toBe(false),
    );
    await act(async () => {
      await ttlSiblings.result.current[1]?.refresh();
    });
    await waitFor(() =>
      expect([
        ttlSiblings.result.current[0]?.holdings.get('usdc')?.amount,
        ttlSiblings.result.current[0]?.isFreshLoaded,
        ttlSiblings.result.current[1]?.holdings.get('usdc')?.amount,
        ttlSiblings.result.current[1]?.isFreshLoaded,
      ]).toEqual(['8', true, '8', true]),
    );
    act(() => {
      jest.advanceTimersByTime(120_100);
    });
    expect([
      ttlSiblings.result.current[0]?.holdings.get('usdc')?.amount,
      ttlSiblings.result.current[0]?.isFreshLoaded,
      ttlSiblings.result.current[1]?.holdings.get('usdc')?.amount,
      ttlSiblings.result.current[1]?.isFreshLoaded,
    ]).toEqual(['8', false, '8', false]);
    ttlSiblings.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('invalidates a still young external balance after a null local read until the next successful RPC', async () => {
  mockActiveAccountId = 'external--wc--null--1';
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: [
      {
        accountId: mockActiveAccountId,
        networkId: 'evm--1',
        apiAddress: '0xaaa',
      },
    ],
  });
  mockSelectedAccountId = mockActiveAccountId;
  mockFetchAccountTokens.mockResolvedValueOnce(fresh('5', 'USDT'));
  const view = renderHook(() =>
    useEarnDesktopWalletHoldings({
      isActive: true,
      refreshNetworkIds: ['evm--1'],
    }),
  );
  await waitFor(() => expect(view.result.current.isFreshLoaded).toBe(true));
  expect(view.result.current.holdings.get('usdt')?.amount).toBe('5');
  mockGetAccountsLocalTokens.mockResolvedValueOnce([null]);
  const pending = Promise.withResolvers<ReturnType<typeof fresh>>();
  mockFetchAccountTokens.mockReturnValueOnce(pending.promise);
  await act(async () => view.result.current.refresh());
  await waitFor(() => expect(mockFetchAccountTokens).toHaveBeenCalledTimes(2));
  expect(view.result.current.networkGroups).toHaveLength(0);
  expect(view.result.current.isFreshLoaded).toBe(false);
  // A second local read cannot re-authorize the pre-failure RPC.
  const sibling = renderHook(() =>
    useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
  );
  await waitFor(() => expect(sibling.result.current.isLoaded).toBe(true));
  await waitFor(() =>
    expect(mockGetAccountsLocalTokens).toHaveBeenCalledTimes(3),
  );
  expect(view.result.current.isFreshLoaded).toBe(false);
  expect(view.result.current.networkGroups).toHaveLength(0);
  sibling.unmount();
  await act(async () => {
    pending.resolve(fresh('8', 'USDT'));
    await pending.promise;
  });
  await waitFor(() => expect(view.result.current.isFreshLoaded).toBe(true));
  expect(view.result.current.holdings.get('usdt')?.amount).toBe('8');
});

it('keeps a failed local read from another view past the first-frame TTL until a newer RPC succeeds', async () => {
  jest.useFakeTimers();
  try {
    mockActiveAccountId = 'external--wc--sibling-expiry--0';
    mockSelectedAccountId = mockActiveAccountId;
    mockGetAllNetworkAccounts.mockResolvedValue({
      accountsInfo: [
        {
          accountId: mockActiveAccountId,
          networkId: 'evm--1',
          apiAddress: '0xaaa',
        },
      ],
    });
    mockFetchAccountTokens
      .mockResolvedValueOnce(fresh('5'))
      .mockResolvedValueOnce(fresh('8'));
    const view = renderHook(() =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(view.result.current.isFreshLoaded).toBe(true));
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('5');

    mockGetAccountsLocalTokens.mockResolvedValueOnce([null]);
    const sibling = renderHook(() =>
      useEarnDesktopWalletHoldings({ isActive: true, refreshNetworkIds: [] }),
    );
    await waitFor(() =>
      expect(view.result.current.networkGroups).toHaveLength(0),
    );
    sibling.unmount();
    act(() => {
      jest.advanceTimersByTime(120_100);
    });
    view.rerender();
    expect(view.result.current.isFreshLoaded).toBe(false);
    expect(view.result.current.holdings.has('usdc')).toBe(false);
    expect(mockFetchAccountTokens).toHaveBeenCalledTimes(1);
    await act(async () => view.result.current.refresh());
    await waitFor(() => expect(view.result.current.isFreshLoaded).toBe(true));
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('8');
    view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('refreshes a held payment network after it leaves the Earn catalog and its balance expires', async () => {
  mockActiveAccountId = 'hd--wallet--ttl--1';
  mockSelectedAccountId = '';
  const networks = ['evm--1', 'evm--42161'];
  mockGetAllNetworkAccounts.mockResolvedValue({
    accountsInfo: networks.map((networkId) => ({
      networkId,
      accountId: mockActiveAccountId,
      apiAddress: '0xaaa',
    })),
  });
  mockGetAccountsLocalTokens.mockImplementation(async () =>
    networks.map((networkId) => ({ ...local('0')[0], networkId })),
  );
  let expired = false;
  mockFetchAccountTokens.mockImplementation(async (args: unknown) =>
    (args as { networkId: string }).networkId === 'evm--1'
      ? fresh('5', 'ETH')
      : fresh(expired ? '0' : '2', 'USDC'),
  );
  const view = renderHook(
    (refreshNetworkIds: string[]) =>
      useEarnDesktopWalletHoldings({
        isActive: true,
        refreshNetworkIds,
        isPaySource: (group) =>
          group.tokens.some((token) => token.symbol === 'USDC'),
      }),
    { initialProps: networks },
  );
  await waitFor(() =>
    expect(view.result.current.holdings.get('usdc')?.amount).toBe('2'),
  );
  expired = true;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 121_000);
  try {
    mockFetchAccountTokens.mockClear();
    view.rerender(['evm--1']);
    expect(view.result.current.isFreshLoaded).toBe(false);
    await act(async () => {
      await view.result.current.refresh();
    });
    await waitFor(() => expect(view.result.current.isFreshLoaded).toBe(true));
    expect(mockFetchAccountTokens).toHaveBeenCalledWith(
      expect.objectContaining({ networkId: 'evm--42161' }),
    );
    expect(view.result.current.holdings.get('usdc')?.amount).not.toBe('2');
  } finally {
    clock.mockRestore();
    view.unmount();
  }
});
