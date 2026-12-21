/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';

import { useEarnSelectorRevision } from './useEarnSelectorRevision';

const mockStore = createStore();
let mockHasStore = true;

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
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({
    store: mockHasStore ? mockStore : undefined,
  }),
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
  mockHasStore = true;
  mockPlatformEnv.isNative = false;
  mockStore.set(selectedAccountsAtom(), { 0: selected('a') });
  mockStore.set(activeAccountsAtom(), { 0: active('a') });
  mockStore.set(activeAccountEpochAtom(), { 0: 1 });
});

it.each([false, true])(
  'follows the account selector (native: %s): a switch makes what was captured stale',
  (isNative) => {
    mockPlatformEnv.isNative = isNative;
    const view = renderHook(() => useEarnSelectorRevision());
    const before = view.result.current;
    expect(before.isAligned).toBe(true);
    expect(before.isCurrent()).toBe(true);
    act(() => {
      mockStore.set(selectedAccountsAtom(), { 0: selected('b') });
      mockStore.set(activeAccountsAtom(), { 0: active('b') });
    });
    expect(before.isCurrent()).toBe(false);
    expect(before.isOwnerCurrent()).toBe(false);
    expect(before.isSelectionCurrent()).toBe(false);
    expect(view.result.current.isCurrent()).toBe(true);
  },
);

it("keeps native's earlier answer outside an account selector", () => {
  mockPlatformEnv.isNative = true;
  mockHasStore = false;
  const view = renderHook(() => useEarnSelectorRevision());
  const revision = view.result.current;
  expect(revision.isAligned).toBe(true);
  expect(revision.isCurrent()).toBe(true);
  expect(revision.isOwnerCurrent()).toBe(true);
  expect(revision.isSelectionCurrent()).toBe(true);
  expect(revision.captured.selected).toBeUndefined();
  const listener = jest.fn();
  const stop = revision.subscribeToChanges(listener);
  stop();
  expect(listener).not.toHaveBeenCalled();
});

it('still fails loudly on the web outside an account selector', () => {
  mockHasStore = false;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => renderHook(() => useEarnSelectorRevision())).toThrow(
    'Account selector store not initialized',
  );
});
