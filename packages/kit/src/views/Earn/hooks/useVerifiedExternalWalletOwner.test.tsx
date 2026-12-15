/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import {
  getExternalAccountIdentity,
  getExternalWalletRevision,
  hasExternalWalletOwner,
  invalidateExternalWalletOwner,
} from './externalWalletOwnerRegistry';
import { useVerifiedExternalWalletOwner } from './useVerifiedExternalWalletOwner';

const accountId = 'external--wc--test--0';
const mockGetDBAccount = jest.fn<
  Promise<ReturnType<typeof account>>,
  [unknown]
>();
const mockReloadActiveAccountInfo = jest.fn(async () => ({}));
let mockSelectorVersion = 0;
let mockSelected = 0;
let mockAligned = true;
let mockDbMissing = false;
let mockHasStore = true;
let mockSelectorReads = 0;
let mockWallet:
  | { connected: Record<string, string>; selected: Record<string, number> }
  | undefined;

function account(
  selected: number,
  connectedAddresses: Record<string, string> = { evm: '0xaaa,0xbbb' },
  selectedAddress: Record<string, number> = { evm: selected },
) {
  return {
    id: accountId,
    name: 'External',
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address: '',
    addresses: {},
    connectedAddresses,
    selectedAddress,
    connectionInfoRaw: 'private-connection-data',
  };
}

// The account the selector shows: the wallet a test set, else the pick
const mockSelectorAccount = () =>
  mockWallet
    ? account(0, mockWallet.connected, mockWallet.selected)
    : account(mockSelected);

// What the selector holds when a check reads it, as the hooks read it
const mockReadSelector = () => ({
  selected: { othersWalletAccountId: accountId },
  active: { dbAccount: mockDbMissing ? undefined : mockSelectorAccount() },
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getDBAccount: (args: unknown) => mockGetDBAccount(args) },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<{ default: Record<string, unknown> }>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isNative: false,
  },
}));
// Read when the hooks run, so a test can switch the platform
const mockPlatformEnv = jest.requireMock<{ default: { isNative: boolean } }>(
  '@onekeyhq/shared/src/platformEnv',
).default;
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorContextData: () => ({
    store: mockHasStore ? {} : undefined,
  }),
  useSelectedAccount: () => ({
    selectedAccount: { othersWalletAccountId: accountId },
  }),
  useActiveAccount: () => {
    mockSelectorReads += 1;
    return {
      activeAccount: {
        dbAccount: mockDbMissing ? undefined : mockSelectorAccount(),
      },
    };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: { reloadActiveAccountInfo: mockReloadActiveAccountInfo },
    }),
  }),
);
jest.mock('./useEarnSelectorRevision', () => {
  const { useCallback } = jest.requireActual<typeof import('react')>('react');
  return {
    useEarnSelectorRevision: () => {
      const version = mockSelectorVersion;
      const isCurrent = useCallback(
        () => version === mockSelectorVersion,
        [version],
      );
      return {
        version,
        isAligned: mockAligned,
        read: mockReadSelector,
        subscribeToChanges: () => () => undefined,
        isCurrent,
        isSelectionCurrent: isCurrent,
      };
    },
  };
});

it('notifies a captured capability when its owner unmounts', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const owner = view.result.current;
  const listener = jest.fn();
  const unsubscribe = owner.subscribe(listener);
  view.unmount();
  expect(owner.isCurrent()).toBe(false);
  expect(listener).toHaveBeenCalled();
  unsubscribe();
});

function emit(
  event: 'AccountUpdate' | 'AccountRemove' | 'WalletClear',
  payload?: { accountId?: string; indexedAccountId?: string },
) {
  if (event === 'AccountUpdate')
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  if (event === 'AccountRemove')
    void appEventBus.emit(EAppEventBusNames.AccountRemove, payload);
  if (event === 'WalletClear')
    void appEventBus.emit(EAppEventBusNames.WalletClear, undefined);
}

beforeEach(() => {
  mockHasStore = true;
  mockPlatformEnv.isNative = false;
  mockSelectorReads = 0;
  mockSelectorVersion = 0;
  mockSelected = 0;
  mockAligned = true;
  mockDbMissing = false;
  mockWallet = undefined;
  mockReloadActiveAccountInfo.mockReset().mockResolvedValue({});
  mockGetDBAccount
    .mockReset()
    .mockImplementation(async () => account(mockSelected));
  act(() => emit('WalletClear'));
});

it('requires matching live and selector identities and restores the original opaque token', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const first = view.result.current.ownerToken;
  expect(first).toBeDefined();
  expect(first).not.toContain('0xaaa');
  const old = view.result.current.isCurrent;
  mockGetDBAccount.mockResolvedValue(account(1));
  act(() => {
    emit('AccountUpdate');
    // A routine update checks again behind the owner on screen
    expect(old()).toBe(true);
  });
  await waitFor(() => expect(view.result.current.isReady).toBe(false));
  expect(old()).toBe(false);
  mockSelected = 1;
  mockSelectorVersion += 1;
  view.rerender();
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  expect(view.result.current.ownerToken).not.toBe(first);
  mockSelected = 0;
  mockSelectorVersion += 1;
  mockGetDBAccount.mockResolvedValue(account(0));
  act(() => emit('AccountUpdate'));
  view.rerender();
  await waitFor(() => expect(view.result.current.ownerToken).toBe(first));
});

it('ignores an old database response after A to B to A updates', async () => {
  const pending = Promise.withResolvers<ReturnType<typeof account>>();
  mockGetDBAccount
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(account(0));
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(mockGetDBAccount).toHaveBeenCalledTimes(1));
  act(() => {
    mockSelectorVersion += 2;
    emit('AccountUpdate');
    emit('AccountUpdate');
  });
  view.rerender();
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const token = view.result.current.ownerToken;
  await act(async () => {
    pending.resolve(account(0));
    await pending.promise;
  });
  expect(view.result.current.isReady).toBe(true);
  expect(view.result.current.ownerToken).toBe(token);
});

it('keeps the identity pending when the database cannot be verified', async () => {
  mockGetDBAccount.mockRejectedValue(new Error('unavailable'));
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(mockGetDBAccount).toHaveBeenCalled());
  expect(view.result.current.isReady).toBe(false);
  expect(view.result.current.ownerToken).toBeUndefined();
});

it('retries an unavailable identity and stops retrying after success', async () => {
  jest.useFakeTimers();
  try {
    mockGetDBAccount
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValue(account(0));
    const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
    await act(async () => {});
    expect(view.result.current.isReady).toBe(false);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(8000);
    });
    expect(view.result.current.isReady).toBe(true);
    expect(mockGetDBAccount).toHaveBeenCalledTimes(2);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockGetDBAccount).toHaveBeenCalledTimes(2);
    view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('can reload the selector when its database account was unavailable', async () => {
  mockDbMissing = true;
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  expect(view.result.current.isReady).toBe(false);
  expect(mockGetDBAccount).not.toHaveBeenCalled();
  mockReloadActiveAccountInfo.mockImplementationOnce(async () => {
    mockDbMissing = false;
    return {};
  });
  await act(async () => {
    expect(await view.result.current.retry()).toBe(true);
  });
  view.rerender();
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  expect(mockReloadActiveAccountInfo).toHaveBeenCalledTimes(1);
});

it('deduplicates a retry and rejects its result if selection changes', async () => {
  mockDbMissing = true;
  const pending = Promise.withResolvers<object>();
  mockReloadActiveAccountInfo.mockReturnValueOnce(pending.promise);
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  const before = getExternalWalletRevision(accountId);
  const first = view.result.current.retry();
  const second = view.result.current.retry();
  expect(first).toBe(second);
  expect(mockReloadActiveAccountInfo).toHaveBeenCalledTimes(1);
  mockSelectorVersion += 1;
  await act(async () => {
    pending.resolve({});
    expect(await first).toBe(false);
  });
  expect(getExternalWalletRevision(accountId)).toBe(before);
});

it('does not treat an accepted retry as a verified identity', async () => {
  mockDbMissing = true;
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await act(async () => {
    expect(await view.result.current.retry()).toBe(true);
  });
  expect(view.result.current.isReady).toBe(false);
});

it('invalidates a failed owner check without invalidating a different account', () => {
  const first = getExternalWalletRevision(accountId);
  const other = getExternalWalletRevision('external--wc--other--0');
  act(() => invalidateExternalWalletOwner(accountId));
  expect(getExternalWalletRevision(accountId)).not.toBe(first);
  expect(getExternalWalletRevision('external--wc--other--0')).toBe(other);
});

it('synchronously invalidates the owner when a live verification detects a changed identity', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const isCurrent = view.result.current.isCurrent;
  const verifyCurrent = view.result.current.verifyCurrent;
  mockGetDBAccount.mockResolvedValue(account(1));
  await act(async () => {
    expect(await verifyCurrent()).toBe(false);
    expect(isCurrent()).toBe(false);
  });
  expect(view.result.current.isReady).toBe(false);
});

it('does not invalidate a newer owner when an older verification finishes late', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const pending = Promise.withResolvers<ReturnType<typeof account>>();
  mockGetDBAccount
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(account(1));
  const oldCheck = view.result.current.verifyCurrent();
  mockSelected = 1;
  mockSelectorVersion += 1;
  act(() => emit('AccountUpdate'));
  view.rerender();
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const newToken = view.result.current.ownerToken;
  await act(async () => {
    pending.resolve(account(0));
    expect(await oldCheck).toBe(false);
  });
  expect(view.result.current.ownerToken).toBe(newToken);
  expect(view.result.current.isReady).toBe(true);
});

it('does not carry an external owner token to an ordinary account', async () => {
  const view = renderHook(
    ({ id }: { id: string }) => useVerifiedExternalWalletOwner(id),
    { initialProps: { id: accountId } },
  );
  await waitFor(() => expect(view.result.current.ownerToken).toBeDefined());
  view.rerender({ id: 'hd--account' });
  expect(view.result.current.isReady).toBe(true);
  expect(view.result.current.ownerToken).toBeUndefined();
});

it('keeps the owner, its token and its callbacks through a chain switch', async () => {
  const onChain = (chain: string) => ({
    ...account(0),
    createAtNetwork: chain,
    connectedAddresses: { [chain]: '0xaaa,0xbbb', evm: '0xaaa,0xbbb' },
    selectedAddress: { [chain]: 0, evm: 0 },
  });
  mockGetDBAccount.mockImplementation(async () => onChain('evm--1'));
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const { ownerToken, validationRevision, sharedRevision, isCurrent } =
    view.result.current;
  expect(validationRevision).toBe(ownerToken);
  expect(sharedRevision).toBe(ownerToken);
  // MetaMask files the same addresses under the new chain
  expect(getExternalAccountIdentity(onChain('evm--8453'), accountId)).toBe(
    getExternalAccountIdentity(onChain('evm--1'), accountId),
  );
  mockGetDBAccount.mockImplementation(async () => onChain('evm--8453'));
  act(() => emit('AccountUpdate'));
  expect(isCurrent()).toBe(true);
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  view.rerender();
  expect(view.result.current.isReady).toBe(true);
  expect(view.result.current.hasError).toBe(false);
  expect(view.result.current.ownerToken).toBe(ownerToken);
  expect(view.result.current.validationRevision).toBe(validationRevision);
  expect(isCurrent()).toBe(true);
});

it('tells wallets apart by the address they resolve to, not the chain they file it under', () => {
  const identity = (connected: Record<string, string>) =>
    getExternalAccountIdentity(account(0, connected, {}), accountId);
  // With no pick a wallet resolves its first address
  expect(identity({ evm: '0xaaa,0xbbb' })).not.toBe(
    identity({ evm: '0xbbb,0xaaa' }),
  );
  expect(identity({ 'sol--101': 'S1,S2' })).not.toBe(
    identity({ 'sol--101': 'S2,S1' }),
  );
  expect(identity({ 'evm--1': '0xaaa,0xbbb' })).toBe(
    identity({ 'evm--8453': '0xaaa,0xbbb' }),
  );
});

it('gives drafts a new owner when the default address changes, and keeps it through a chain switch', async () => {
  const showWallet = (connected: Record<string, string>) => {
    mockWallet = { connected, selected: {} };
    mockSelectorVersion += 1;
    mockGetDBAccount.mockImplementation(async () => account(0, connected, {}));
  };
  showWallet({ evm: '0xaaa,0xbbb' });
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const first = view.result.current.ownerToken;
  expect(first).toBeDefined();
  // The wallet reorders its addresses: it resolves 0xbbb now
  showWallet({ evm: '0xbbb,0xaaa' });
  act(() => emit('AccountUpdate'));
  view.rerender();
  await waitFor(() => {
    expect(view.result.current.isReady).toBe(true);
    expect(view.result.current.ownerToken).not.toBe(first);
  });
  const second = view.result.current.ownerToken;
  // MetaMask files the same addresses under the new chain
  showWallet({ 'evm--8453': '0xbbb,0xaaa' });
  act(() => emit('AccountUpdate'));
  view.rerender();
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  expect(view.result.current.ownerToken).toBe(second);
  expect(view.result.current.validationRevision).toBe(second);
});

it('treats EVM address casing as the same identity but preserves Solana casing', () => {
  const first = account(0);
  const evmUpper = { ...first, connectedAddresses: { evm: '0xAAA,0xBBB' } };
  expect(getExternalAccountIdentity(first, accountId)).toBe(
    getExternalAccountIdentity(evmUpper, accountId),
  );
  const sol = { ...first, impl: 'sol', connectedAddresses: { sol: 'AbC' } };
  const solLower = { ...sol, connectedAddresses: { sol: 'abc' } };
  expect(getExternalAccountIdentity(sol, accountId)).not.toBe(
    getExternalAccountIdentity(solLower, accountId),
  );
});

it('rejects malformed or empty external address identity', () => {
  const malformed = account(0);
  Reflect.set(malformed, 'connectedAddresses', { evm: 42 });
  expect(getExternalAccountIdentity(malformed, accountId)).toBeUndefined();
  const empty = { ...account(0), connectedAddresses: {}, selectedAddress: {} };
  expect(getExternalAccountIdentity(empty, accountId)).toBeUndefined();
});

it('invalidates old owner tokens when the account is removed', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const first = view.result.current.ownerToken;
  if (!first) throw new OneKeyLocalError('missing token');
  expect(hasExternalWalletOwner(first)).toBe(true);
  act(() => emit('AccountRemove', { accountId }));
  expect(hasExternalWalletOwner(first)).toBe(false);
  await waitFor(() => expect(view.result.current.ownerToken).not.toBe(first));
});

it('preserves external owner tokens when an unrelated indexed account is removed', async () => {
  const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  const token = view.result.current.ownerToken;
  if (!token) throw new OneKeyLocalError('missing token');
  act(() => emit('AccountRemove', { indexedAccountId: 'hd--index-1' }));
  expect(hasExternalWalletOwner(token)).toBe(true);
  await waitFor(() => expect(view.result.current.ownerToken).toBe(token));
});

describe('outside an account selector', () => {
  it("keeps native's earlier answer: every check passes", async () => {
    mockPlatformEnv.isNative = true;
    mockHasStore = false;
    const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
    expect(view.result.current.isReady).toBe(true);
    expect(view.result.current.hasError).toBe(false);
    expect(view.result.current.ownerToken).toBeUndefined();
    expect(view.result.current.isCurrent()).toBe(true);
    await expect(view.result.current.verifyCurrent()).resolves.toBe(true);
    await expect(view.result.current.retry()).resolves.toBe(false);
    // The selector's hooks, which need its store, never ran
    expect(mockSelectorReads).toBe(0);
    expect(mockGetDBAccount).not.toHaveBeenCalled();
  });

  it('runs the checks on native inside an account selector', async () => {
    mockPlatformEnv.isNative = true;
    const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
    await waitFor(() => expect(view.result.current.isReady).toBe(true));
    expect(view.result.current.ownerToken).toBeDefined();
    expect(mockGetDBAccount).toHaveBeenCalled();
  });

  it('takes the checked path on the web even without a store', () => {
    mockHasStore = false;
    renderHook(() => useVerifiedExternalWalletOwner(accountId));
    expect(mockSelectorReads).toBeGreaterThan(0);
  });
});

it('logs sanitized workflowDiagnostic once per retry cycle and on verify/retry failures without PII', async () => {
  const spy = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
  jest.useFakeTimers();
  try {
    mockGetDBAccount.mockRejectedValue(new Error('db unavailable'));
    const view = renderHook(() => useVerifiedExternalWalletOwner(accountId));
    await act(async () => {});
    await act(async () => {
      await jest.advanceTimersByTimeAsync(16_000);
    });
    expect(
      spy.mock.calls.filter(([payload]) => payload.reason === 'resolveFailed'),
    ).toHaveLength(1);
    view.unmount();
  } finally {
    jest.useRealTimers();
  }

  spy.mockClear();
  mockGetDBAccount.mockResolvedValue(account(0));
  const verified = renderHook(() => useVerifiedExternalWalletOwner(accountId));
  await waitFor(() => expect(verified.result.current.isReady).toBe(true));

  mockGetDBAccount.mockRejectedValueOnce(new Error('verify failed'));
  await act(async () => {
    await expect(verified.result.current.verifyCurrent()).resolves.toBe(false);
  });
  expect(spy).toHaveBeenCalledWith(
    {
      flow: 'earn',
      step: 'verifyExternalWalletOwner',
      reason: 'verifyFailed',
    },
    expect.any(Error),
  );

  mockReloadActiveAccountInfo.mockRejectedValueOnce(new Error('reload failed'));
  await act(async () => {
    await expect(verified.result.current.retry()).resolves.toBe(false);
  });
  expect(spy).toHaveBeenCalledWith(
    {
      flow: 'earn',
      step: 'verifyExternalWalletOwner',
      reason: 'retryFailed',
    },
    expect.any(Error),
  );

  const serializedCalls = JSON.stringify(
    spy.mock.calls.map(([payload]) => payload),
  );
  expect(serializedCalls).not.toContain(accountId);
  expect(serializedCalls).not.toContain('0xaaa');
  spy.mockRestore();
});
