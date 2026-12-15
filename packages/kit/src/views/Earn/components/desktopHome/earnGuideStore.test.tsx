/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { earnGuideStore, useEarnGuide } from './earnGuideStore';
import { useEarnDesktopGuide } from './useEarnDesktopGuide';

import type { IEarnGuideSavedStored } from './earnGuide.utils';

jest.mock('@onekeyhq/kit/src/routes/LazyRootNavigators', () => ({
  preloadModalNavigator: async () => {},
}));

let mockPersisted: Record<string, IEarnGuideSavedStored> = {};
let mockStorageMode: 'ok' | 'reject' | 'throw' = 'ok';
let mockWrites = 0;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => mockPersisted,
      setObject: (
        _key: string,
        value: Record<string, IEarnGuideSavedStored>,
      ) => {
        mockWrites += 1;
        if (mockStorageMode === 'throw')
          throw new OneKeyLocalError('storage unavailable');
        if (mockStorageMode === 'reject')
          return Promise.reject(new OneKeyLocalError('write failed'));
        mockPersisted = structuredClone(value);
        return Promise.resolve();
      },
    },
  },
}));

beforeEach(() => {
  mockStorageMode = 'ok';
  mockWrites = 0;
});

const live = (scope: string) => ({
  scope,
  hasWallet: scope !== 'none',
  isWatching: false,
  hasPositions: false,
  isLoading: false,
  hasGas: true,
});

it('clears a polled gas balance when switching accounts, including switching back', () => {
  const { result } = renderHook(() => useEarnGuide());
  act(() => {
    earnGuideStore.setLive({ ...live('gas-a'), hasGas: false });
    earnGuideStore.setPolledGas({ scope: 'gas-a', amount: 0.001 });
  });
  expect(result.current.flow.done.fee).toBe(true);
  act(() => {
    earnGuideStore.setLive({ ...live('gas-b'), hasGas: false });
    earnGuideStore.setLive({ ...live('gas-a'), hasGas: false });
  });
  expect(result.current.flow.done.fee).toBe(false);
});

it("keeps the X's session hide and the compact form isolated by account (GUIDE-07)", () => {
  const { result } = renderHook(() => useEarnGuide());
  act(() => {
    earnGuideStore.setCollapsed('account-a', true);
    earnGuideStore.hideForSession('account-a');
    earnGuideStore.setLive(live('account-a'));
  });
  expect(result.current.isShown).toBe(false);
  expect(result.current.isCollapsed).toBe(true);

  act(() => earnGuideStore.setLive(live('account-b')));
  expect(result.current.isShown).toBe(true);
  expect(result.current.isCollapsed).toBe(false);

  act(() => earnGuideStore.setLive(live('account-a')));
  expect(result.current.isShown).toBe(false);
  act(() => earnGuideStore.showForSession('account-a'));
  expect(result.current.isShown).toBe(true);
  expect(result.current.isCollapsed).toBe(true);

  act(() => {
    earnGuideStore.hideForSession('none');
    earnGuideStore.setLive(live('none'));
  });
  expect(result.current.isShown).toBe(false);
  act(() => earnGuideStore.setLive(live('account-b')));
  expect(result.current.isShown).toBe(true);
});

it('hides for the session only, so the next launch shows the guide again (GUIDE-07)', () => {
  mockPersisted = { kept: { started: true, collapsed: true } };
  jest.isolateModules(() => {
    const { earnGuideStore: launched } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    launched.hideForSession('kept');
    expect(launched.getSnapshot().hiddenScopes.has('kept')).toBe(true);
    launched.setCollapsed('kept', false);
  });
  // Nothing of the hide was written
  expect(mockPersisted.kept).toEqual({ started: true, collapsed: false });
  jest.isolateModules(() => {
    const { earnGuideStore: relaunched } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    expect(relaunched.getSnapshot().hiddenScopes.has('kept')).toBe(false);
  });
});

it('reads guides saved before 12-06 as started, with the fee step and a skip folded', () => {
  mockPersisted = {
    legacy: { vaultKey: 'legacy-vault', depositedAt: 123, amount: '4' },
    skippedLegacy: { skipped: true, flowVersion: 2 },
    finished: { completed: true, flowVersion: 2, depositedAt: 9 },
  };
  jest.isolateModules(() => {
    const { earnGuideStore: restored } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    expect(restored.getSnapshot().saved).toEqual({
      legacy: { started: true, feeStep: true },
      skippedLegacy: { started: true, feeStep: true, collapsed: true },
      finished: { started: true, feeStep: true, completed: true },
    });
    restored.setCollapsed('legacy', true);
  });
  expect(mockPersisted.legacy).toEqual({
    started: true,
    feeStep: true,
    collapsed: true,
  });
});

const renderDesktopGuide = (accountId: string) =>
  renderHook(
    ({ hasPositions }) =>
      useEarnDesktopGuide({
        accountId,
        hasWallet: true,
        hasPositions,
        isLoading: false,
        walletNetworkGroups: [],
      }),
    { initialProps: { hasPositions: false } },
  );

it('starts the guide as it shows, then decides the fee step once and only adds it (G1.6)', () => {
  const scope = 'fee-account';
  const view = renderDesktopGuide(scope);
  // The sponsorship read is out: started, with the fee step shown by the rule
  expect(earnGuideStore.getSnapshot().saved[scope]).toEqual({ started: true });
  expect(view.result.current.guide.flow.steps).toEqual([
    'fee',
    'deposit',
    'view',
  ]);
  act(() => earnGuideStore.setSponsor({ scope, sponsored: false }));
  expect(earnGuideStore.getSnapshot().saved[scope]).toEqual({
    started: true,
    feeStep: true,
  });
  // ETH lands: the step stays, done, and the count stays three (D176)
  act(() => earnGuideStore.setPolledGas({ scope, amount: 0.001 }));
  expect(earnGuideStore.getSnapshot().saved[scope]?.feeStep).toBe(true);
  expect(view.result.current.guide.flow).toMatchObject({
    steps: ['fee', 'deposit', 'view'],
    current: 'deposit',
  });
  view.unmount();
});

it('leaves the fee step out when the deposit is sponsored', () => {
  const scope = 'sponsored-account';
  act(() => earnGuideStore.setSponsor({ scope, sponsored: true }));
  const view = renderDesktopGuide(scope);
  expect(earnGuideStore.getSnapshot().saved[scope]).toEqual({
    started: true,
    feeStep: false,
  });
  expect(view.result.current.guide.flow.steps).toEqual(['deposit', 'view']);
  view.unmount();
});

it('keeps the guide for its last step after a first position, and never brings an ended one back', () => {
  const scope = 'landing-account';
  const view = renderDesktopGuide(scope);
  view.rerender({ hasPositions: true });
  expect(view.result.current.guide.isShown).toBe(true);
  expect(view.result.current.guide.flow.current).toBe('view');
  act(() => earnGuideStore.save(scope, { completed: true }));
  expect(view.result.current.guide.isShown).toBe(false);
  // Withdrawing everything later does not restart it
  view.rerender({ hasPositions: false });
  expect(view.result.current.guide.isShown).toBe(false);
  expect(earnGuideStore.getSnapshot().saved[scope]?.completed).toBe(true);
  view.unmount();
});

it('applies persisted display choices on web', () => {
  const { result, unmount } = renderHook(() => useEarnGuide());
  act(() => {
    earnGuideStore.setCollapsed('web-display', true);
    earnGuideStore.setLive(live('web-display'));
  });
  expect(result.current.isShown).toBe(true);
  expect(result.current.isCollapsed).toBe(true);
  unmount();
});

// The phone guide folds into its bar as the desktop's into its pill, and the
// fold outlives a restart there too (P402): the native-only reset is gone
it('applies the folded guide on native too (P402)', () => {
  platformEnv.isNative = true;
  try {
    const { result, unmount } = renderHook(() => useEarnGuide());
    act(() => {
      earnGuideStore.setCollapsed('native-display', true);
      earnGuideStore.setLive(live('native-display'));
    });
    expect(result.current.isShown).toBe(true);
    expect(result.current.isCollapsed).toBe(true);
    unmount();
  } finally {
    platformEnv.isNative = false;
  }
});

it('keeps the folded guide and its steps across a relaunch (P402, GUIDE-07)', () => {
  act(() => {
    earnGuideStore.save('relaunch', { started: true, feeStep: true });
    earnGuideStore.setCollapsed('relaunch', true);
  });
  expect(mockPersisted.relaunch).toEqual({
    started: true,
    feeStep: true,
    collapsed: true,
  });
  jest.isolateModules(() => {
    const { earnGuideStore: relaunched } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    expect(relaunched.getSnapshot().saved.relaunch).toEqual({
      started: true,
      feeStep: true,
      collapsed: true,
    });
  });
});

it('writes a fold only when it changes', () => {
  act(() => earnGuideStore.setCollapsed('fold-once', true));
  expect(mockWrites).toBe(1);
  act(() => earnGuideStore.setCollapsed('fold-once', true));
  expect(mockWrites).toBe(1);
  act(() => earnGuideStore.setCollapsed('fold-once', false));
  expect(mockWrites).toBe(2);
});

it("keeps the session's progress when storage fails, and the next write carries it", async () => {
  mockStorageMode = 'throw';
  act(() => earnGuideStore.save('failing', { started: true }));
  expect(earnGuideStore.getSnapshot().saved.failing).toEqual({ started: true });
  mockStorageMode = 'reject';
  act(() => earnGuideStore.setCollapsed('failing', true));
  await act(async () => {
    await Promise.resolve();
  });
  expect(earnGuideStore.getSnapshot().saved.failing).toEqual({
    started: true,
    collapsed: true,
  });
  mockStorageMode = 'ok';
  act(() => earnGuideStore.save('failing', { feeStep: false }));
  expect(mockPersisted.failing).toEqual({
    started: true,
    collapsed: true,
    feeStep: false,
  });
});

it("counts the window's step cards, each released once (D120)", () => {
  const { result, unmount } = renderHook(() => useEarnGuide());
  expect(result.current.isCardOpen).toBe(false);
  let releaseFirst = () => {};
  let releaseSecond = () => {};
  act(() => {
    releaseFirst = earnGuideStore.openWindowCard();
    releaseSecond = earnGuideStore.openWindowCard();
  });
  expect(result.current.isCardOpen).toBe(true);
  act(() => {
    releaseFirst();
    releaseFirst();
  });
  expect(result.current.isCardOpen).toBe(true);
  act(() => releaseSecond());
  expect(result.current.isCardOpen).toBe(false);
  unmount();
});
