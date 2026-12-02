/** @jest-environment jsdom */

import { StrictMode } from 'react';
import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision.desktop';

import { getDesktopGuideScope } from './earnGuide.utils';
import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
  verifyExternalGuideScope,
} from './externalGuideScopeRegistry';
import { useEarnGuideScroll } from './useEarnGuideScroll';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard.desktop';

const mockStore = createStore();
const mockSetCollapsed = jest.fn<void, [string, boolean]>();
let mockLiveScope = 'a';
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    getSnapshot: () => ({
      saved: {},
      live: {
        scope: mockLiveScope,
        hasWallet: true,
        isWatching: false,
        hasPositions: false,
        isLoading: false,
        hasGas: false,
      },
    }),
    setCollapsed: (scope: string, collapsed: boolean) =>
      mockSetCollapsed(scope, collapsed),
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockStore }),
}));

const selected = (id: string) => ({
  ...defaultSelectedAccount(),
  walletId: `wallet-${id}`,
  indexedAccountId: id,
});
const active = (id: string) => ({
  ...defaultActiveAccountInfo(),
  ready: true,
  wallet: {
    id: `wallet-${id}`,
    name: id,
    type: 'hd' as const,
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 0,
  },
  indexedAccount: {
    id,
    name: id,
    walletId: `wallet-${id}`,
    index: 0,
    idHash: id,
  },
});

beforeEach(() => {
  mockSetCollapsed.mockClear();
  mockLiveScope = 'a';
  mockStore.set(selectedAccountsAtom(), { 0: selected('a') });
  mockStore.set(activeAccountsAtom(), { 0: active('a') });
  mockStore.set(activeAccountEpochAtom(), { 0: 1 });
});

it('guards the registered scroll handler during account switches and after unmount', () => {
  const handlers: Array<((offset: number) => void) | null> = [];
  const register = (handler: ((offset: number) => void) | null) => {
    handlers.push(handler);
  };
  const { rerender, unmount } = renderHook(
    ({ scope, isActive }) => {
      const selectorGuard = useEarnGuideSelectorGuard({
        scope,
        currentScope: scope,
      });
      useEarnGuideScroll({
        currentScope: scope,
        isActive,
        selectorGuard,
        onRegister: register,
      });
    },
    { initialProps: { scope: 'a', isActive: true } },
  );
  const oldScroll = handlers.at(-1);
  if (!oldScroll)
    throw new OneKeyLocalError('scroll handler was not registered');
  act(() => oldScroll(120));
  expect(mockSetCollapsed).toHaveBeenCalledWith('a', true);
  mockSetCollapsed.mockClear();
  act(() => {
    mockStore.set(selectedAccountsAtom(), { 0: selected('b') });
    oldScroll(120);
  });
  expect(mockSetCollapsed).not.toHaveBeenCalled();
  mockLiveScope = 'b';
  act(() => mockStore.set(activeAccountsAtom(), { 0: active('b') }));
  rerender({ scope: 'b', isActive: true });
  act(() => oldScroll(120));
  expect(mockSetCollapsed).toHaveBeenCalledWith('b', true);
  mockSetCollapsed.mockClear();
  rerender({ scope: 'b', isActive: false });
  act(() => oldScroll(120));
  expect(mockSetCollapsed).not.toHaveBeenCalled();
  unmount();
  act(() => oldScroll(120));
  expect(mockSetCollapsed).not.toHaveBeenCalled();
});

it('invalidates old callbacks synchronously for A to B to A and permits a stable B', () => {
  const { result, rerender } = renderHook(
    ({ scope }) => useEarnGuideSelectorGuard({ scope, currentScope: scope }),
    { initialProps: { scope: 'a' } },
  );
  const old = result.current;
  expect(old.isCurrent()).toBe(true);
  act(() => {
    mockStore.set(selectedAccountsAtom(), { 0: selected('b') });
    expect(old.isCurrent()).toBe(false);
    expect(old.isOwnerCurrent()).toBe(false);
    mockStore.set(selectedAccountsAtom(), { 0: selected('a') });
    expect(old.isCurrent()).toBe(false);
  });
  act(() => mockStore.set(selectedAccountsAtom(), { 0: selected('b') }));
  rerender({ scope: 'b' });
  expect(result.current.isCurrent()).toBe(false);
  act(() => mockStore.set(activeAccountsAtom(), { 0: active('b') }));
  expect(result.current.isCurrent()).toBe(true);
});

it('advances the selector version on an A to B to A change and detects partial selection', () => {
  const { result } = renderHook(() => useEarnSelectorRevision());
  const initial = result.current;
  expect(initial.isAligned).toBe(true);
  act(() => {
    mockStore.set(selectedAccountsAtom(), { 0: selected('b') });
    expect(initial.isCurrent()).toBe(false);
    mockStore.set(selectedAccountsAtom(), { 0: selected('a') });
    expect(initial.isCurrent()).toBe(false);
  });
  expect(result.current.version).toBeGreaterThan(initial.version);
  expect(result.current.isAligned).toBe(true);
  act(() => mockStore.set(selectedAccountsAtom(), { 0: selected('b') }));
  expect(result.current.isAligned).toBe(false);
  act(() => mockStore.set(activeAccountsAtom(), { 0: active('b') }));
  expect(result.current.isAligned).toBe(true);
});

it('keeps the selected intent through active-account hydration but invalidates A to B to A', () => {
  mockStore.set(activeAccountsAtom(), { 0: defaultActiveAccountInfo() });
  const { result } = renderHook(() => useEarnSelectorRevision());
  const initial = result.current;
  expect(initial.isSelectionCurrent()).toBe(true);
  const listener = jest.fn();
  const unsubscribe = initial.subscribeToChanges(listener);
  act(() => mockStore.set(activeAccountsAtom(), { 0: active('a') }));
  expect(initial.isSelectionCurrent()).toBe(true);
  expect(listener).toHaveBeenCalled();
  unsubscribe();
  expect(result.current.isCurrent()).toBe(true);
  act(() => {
    mockStore.set(selectedAccountsAtom(), { 0: selected('b') });
    mockStore.set(selectedAccountsAtom(), { 0: selected('a') });
  });
  expect(initial.isSelectionCurrent()).toBe(false);
});

it('invalidates an old UI action on epoch changes without invalidating the owner', () => {
  const { result } = renderHook(() =>
    useEarnGuideSelectorGuard({ scope: 'a', currentScope: 'a' }),
  );
  const old = result.current;
  act(() => mockStore.set(activeAccountEpochAtom(), { 0: 2 }));
  expect(old.isCurrent()).toBe(false);
  expect(old.isOwnerCurrent()).toBe(true);
  expect(result.current.isCurrent()).toBe(true);
});

it('ignores changes in another selector slot', () => {
  const { result } = renderHook(() =>
    useEarnGuideSelectorGuard({ scope: 'a', currentScope: 'a' }),
  );
  const old = result.current;
  act(() => {
    mockStore.set(selectedAccountsAtom(), {
      0: selected('a'),
      1: selected('b'),
    });
    mockStore.set(activeAccountsAtom(), { 0: active('a'), 1: active('b') });
    mockStore.set(activeAccountEpochAtom(), { 0: 1, 1: 3 });
  });
  expect(old.isCurrent()).toBe(true);
});

it('allows a stable empty selection and an empty selected wallet, but not an in-flight selection', () => {
  mockStore.set(selectedAccountsAtom(), { 0: defaultSelectedAccount() });
  mockStore.set(activeAccountsAtom(), {
    0: { ...defaultActiveAccountInfo(), ready: true },
  });
  const { result } = renderHook(() =>
    useEarnGuideSelectorGuard({ scope: 'none', currentScope: 'none' }),
  );
  expect(result.current.isCurrent()).toBe(true);
  act(() => mockStore.set(selectedAccountsAtom(), { 0: selected('a') }));
  expect(result.current.isCurrent()).toBe(false);
  const wallet = active('a').wallet;
  act(() => {
    mockStore.set(selectedAccountsAtom(), {
      0: { ...defaultSelectedAccount(), walletId: wallet.id },
    });
    mockStore.set(activeAccountsAtom(), {
      0: { ...defaultActiveAccountInfo(), ready: true, wallet },
    });
  });
  expect(result.current.isCurrent()).toBe(true);
});

it('keeps the no-account state available for an incompatible network with a matching db account', () => {
  const id = 'external--eth--injected--example';
  const wallet = active('a').wallet;
  mockStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: wallet.id,
      othersWalletAccountId: id,
    },
  });
  mockStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet,
      dbAccount: {
        id,
        name: id,
        type: undefined,
        path: '',
        coinType: '60',
        impl: 'evm',
        pub: '',
        address: '',
      },
    },
  });
  const { result } = renderHook(() =>
    useEarnGuideSelectorGuard({ scope: 'none', currentScope: 'none' }),
  );
  expect(result.current.isCurrent()).toBe(true);
});

it('rejects an external account when its verified Base scope is invalidated', () => {
  const id = 'external--eth--injected--example';
  const address = '0x1111111111111111111111111111111111111111';
  const wallet = active('a').wallet;
  const dbAccount = {
    id,
    name: id,
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address,
  };
  mockStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: wallet.id,
      othersWalletAccountId: id,
    },
  });
  mockStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet,
      dbAccount,
      account: {
        ...dbAccount,
        addressDetail: {
          isValid: true,
          networkId: 'evm--8453',
          address,
          baseAddress: address,
          normalizedAddress: address,
          displayAddress: address,
          allowEmptyAddress: false,
        },
      },
    },
  });
  const scope = getDesktopGuideScope({
    accountId: id,
    baseAccountId: id,
    baseAddress: address,
  }).scope;
  const stop = subscribeExternalGuideScope(() => {});
  try {
    expect(
      verifyExternalGuideScope(
        getExternalGuideScopeSnapshot().generation,
        scope,
      ),
    ).toBe(true);
    const { result } = renderHook(() =>
      useEarnGuideSelectorGuard({ scope, currentScope: scope }),
    );
    const old = result.current;
    expect(old.isCurrent()).toBe(true);
    act(() => {
      void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
      expect(old.isCurrent()).toBe(false);
      expect(
        verifyExternalGuideScope(
          getExternalGuideScopeSnapshot().generation,
          scope,
        ),
      ).toBe(true);
      expect(old.isCurrent()).toBe(false);
    });
    expect(old.isCurrent()).toBe(false);
    expect(result.current.isCurrent()).toBe(true);
    const current = result.current;
    act(() => {
      const generation = getExternalGuideScopeSnapshot().generation;
      expect(verifyExternalGuideScope(generation, 'another-base-scope')).toBe(
        true,
      );
      expect(verifyExternalGuideScope(generation, scope)).toBe(true);
      expect(current.isCurrent()).toBe(false);
    });
    expect(result.current.isCurrent()).toBe(true);
  } finally {
    stop();
  }
});

it('allows the current callback after StrictMode subscription replay and rejects it after unmount', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>{children}</StrictMode>
  );
  const { result, unmount } = renderHook(
    () => useEarnGuideSelectorGuard({ scope: 'a', currentScope: 'a' }),
    { wrapper },
  );
  const current = result.current;
  expect(current.isCurrent()).toBe(true);
  unmount();
  expect(current.isCurrent()).toBe(false);
  expect(current.isOwnerCurrent()).toBe(false);
});
