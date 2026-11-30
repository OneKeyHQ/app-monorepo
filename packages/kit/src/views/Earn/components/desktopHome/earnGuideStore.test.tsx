/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { earnGuideStore, useEarnGuide } from './earnGuideStore';
import { useEarnDesktopGuide } from './useEarnDesktopGuide';

import type { IEarnGuideSaved } from './earnGuide.utils';

jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => true,
}));
jest.mock('@onekeyhq/components/src/shared/imperativeOverlayMount', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/routes/Modal/lazyModalNavigator', () => ({
  preloadModalNavigator: async () => {},
}));
jest.mock('../../../Staking/router', () => ({
  preloadEarnGuide: async () => {},
}));
jest.mock('./EarnGuideGhost', () => ({}));

let mockPersisted: Record<string, IEarnGuideSaved> = {};
let mockIsDesktop = true;
let mockStorageMode: 'ok' | 'drop' | 'throw' = 'ok';
let mockHoldWrite:
  | ((value: Record<string, IEarnGuideSaved>) => Promise<void>)
  | undefined;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDesktop() {
      return mockIsDesktop;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => mockPersisted,
      getString: () => JSON.stringify(mockPersisted),
      setObject: (_key: string, value: Record<string, IEarnGuideSaved>) => {
        if (mockStorageMode === 'throw')
          throw new OneKeyLocalError('storage unavailable');
        if (mockStorageMode === 'drop') return undefined;
        if (mockHoldWrite) {
          const hold = mockHoldWrite;
          mockHoldWrite = undefined;
          return hold(value);
        }
        mockPersisted = structuredClone(value);
        return Promise.resolve();
      },
    },
  },
}));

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
  expect(result.current.state.done[0]).toBe(true);
  act(() => {
    earnGuideStore.setLive({ ...live('gas-b'), hasGas: false });
    earnGuideStore.setLive({ ...live('gas-a'), hasGas: false });
  });
  expect(result.current.state.done[0]).toBe(false);
});

it('keeps skip, undo, collapse and progress isolated by account', () => {
  const { result } = renderHook(() => useEarnGuide());
  act(() => {
    earnGuideStore.save('account-a', { vaultKey: 'vault-a' });
    earnGuideStore.setCollapsed('account-a', true);
    earnGuideStore.setSkipped('account-a', true);
    earnGuideStore.setLive(live('account-a'));
  });
  expect(result.current.isShown).toBe(false);
  expect(result.current.isSkipped).toBe(true);
  expect(result.current.isCollapsed).toBe(true);
  expect(result.current.state.current).toBe(3);
  expect(result.current.displayState.current).toBe(2);

  act(() => earnGuideStore.setLive(live('account-b')));
  expect(result.current.isShown).toBe(true);
  expect(result.current.isSkipped).toBe(false);
  expect(result.current.isCollapsed).toBe(false);
  expect(result.current.saved.vaultKey).toBeUndefined();

  act(() => earnGuideStore.setLive(live('account-a')));
  expect(result.current.isShown).toBe(false);
  act(() => earnGuideStore.setSkipped('account-a', false));
  expect(result.current.isShown).toBe(true);
  expect(result.current.isCollapsed).toBe(true);
  expect(result.current.saved.vaultKey).toBe('vault-a');

  act(() => {
    earnGuideStore.setSkipped('none', true);
    earnGuideStore.setLive(live('none'));
  });
  expect(result.current.isShown).toBe(false);
  act(() => earnGuideStore.setLive(live('account-b')));
  expect(result.current.isShown).toBe(true);
});

it('loads older saved progress and persists the new display choices', () => {
  mockPersisted = {
    legacy: { vaultKey: 'legacy-vault', depositedAt: 123, amount: '4' },
  };
  jest.isolateModules(() => {
    const { earnGuideStore: restored } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    expect(restored.getSnapshot().saved.legacy).toEqual({
      vaultKey: 'legacy-vault',
      depositedAt: 123,
      amount: '4',
    });
    restored.setCollapsed('legacy', true);
    restored.setSkipped('legacy', true);
  });
  jest.isolateModules(() => {
    const { earnGuideStore: restored } =
      require('./earnGuideStore') as typeof import('./earnGuideStore');
    expect(restored.getSnapshot().saved.legacy).toEqual({
      vaultKey: 'legacy-vault',
      depositedAt: 123,
      amount: '4',
      collapsed: true,
      skipped: true,
    });
    restored.setSkipped('legacy', false);
    expect(restored.getSnapshot().saved.legacy).toMatchObject({
      depositedAt: 123,
      skipped: false,
      collapsed: true,
    });
  });
});

it('resets completed progress while retaining display preferences', () => {
  earnGuideStore.save('reset-account', {
    vaultKey: 'vault',
    depositedAt: 456,
    amount: '8',
    completed: true,
    skipped: true,
    collapsed: true,
  });
  earnGuideStore.save('other-account', { vaultKey: 'other' });
  earnGuideStore.reset('reset-account');
  expect(earnGuideStore.getSnapshot().saved['reset-account']).toEqual({
    skipped: true,
    collapsed: true,
  });
  expect(earnGuideStore.getSnapshot().saved['other-account']).toEqual({
    vaultKey: 'other',
  });

  earnGuideStore.save('legacy-reset', { completed: true });
  earnGuideStore.reset('legacy-reset');
  expect(earnGuideStore.getSnapshot().saved['legacy-reset']).toBeUndefined();
});

it('resets legacy completion only for the wallet whose empty portfolio is shown', () => {
  const first = 'legacy-guide-owner';
  const second = 'completed-guide-owner';
  const currentProgress = {
    flowVersion: 2 as const,
    completed: true,
    depositedAt: 123,
    skipped: true,
  };
  earnGuideStore.save(first, { completed: true, collapsed: true });
  earnGuideStore.save(second, currentProgress);
  const view = renderHook(
    ({ accountId, hasPositions }) =>
      useEarnDesktopGuide({
        accountId,
        hasWallet: true,
        hasPositions,
        isLoading: false,
        walletNetworkGroups: [],
        isActive: true,
        isWide: true,
      }),
    { initialProps: { accountId: first, hasPositions: true } },
  );
  view.rerender({ accountId: second, hasPositions: false });
  expect(earnGuideStore.getSnapshot().saved[second]).toEqual(currentProgress);
  expect(view.result.current.guide.isShown).toBe(false);
  view.rerender({ accountId: first, hasPositions: false });
  expect(earnGuideStore.getSnapshot().saved[first]).toEqual({
    collapsed: true,
  });
  view.unmount();
});

it.each(['web', 'native'])(
  'does not apply persisted desktop display choices on %s',
  () => {
    mockIsDesktop = false;
    try {
      const { result, unmount } = renderHook(() => useEarnGuide());
      act(() => {
        earnGuideStore.setSkipped('non-desktop', true);
        earnGuideStore.setCollapsed('non-desktop', true);
        earnGuideStore.setLive(live('non-desktop'));
      });
      expect(result.current.isShown).toBe(true);
      expect(result.current.isSkipped).toBe(false);
      expect(result.current.isCollapsed).toBe(false);
      unmount();
    } finally {
      mockIsDesktop = true;
    }
  },
);

it('retains submitted progress after a silently dropped write and retries only storage', async () => {
  mockStorageMode = 'drop';
  const patch = { depositedAt: 12_345, amount: '7', vaultKey: 'vault' };
  let saved: Promise<boolean> = Promise.resolve(true);
  act(() => {
    saved = earnGuideStore.saveSubmitted('pending-drop', patch, 'tx-drop');
  });
  expect(earnGuideStore.getSnapshot().saved['pending-drop']).toMatchObject({
    ...patch,
    submissionId: 'tx-drop',
  });
  await act(async () => {
    expect(await saved).toBe(false);
  });
  expect(
    earnGuideStore.getSnapshot().pendingSubmitted?.['pending-drop']?.status,
  ).toBe('failed');
  act(() => {
    earnGuideStore.setSkipped('pending-drop', true);
    earnGuideStore.setCollapsed('pending-drop', true);
    earnGuideStore.reset('pending-drop');
  });
  expect(earnGuideStore.getSnapshot().saved['pending-drop']).toMatchObject({
    ...patch,
    skipped: true,
    collapsed: true,
  });
  mockStorageMode = 'ok';
  await act(async () => {
    expect(await earnGuideStore.retrySubmitted('pending-drop')).toBe(true);
  });
  expect(
    earnGuideStore.getSnapshot().pendingSubmitted?.['pending-drop'],
  ).toBeUndefined();
  expect(mockPersisted['pending-drop']).toMatchObject({
    ...patch,
    submissionId: 'tx-drop',
    skipped: true,
    collapsed: true,
  });
});

it('records a retryable submitted receipt even if storage and a subscriber throw', async () => {
  mockStorageMode = 'throw';
  const unsubscribe = earnGuideStore.subscribe(() => {
    throw new OneKeyLocalError('listener');
  });
  let saved: Promise<boolean> = Promise.resolve(true);
  expect(() => {
    saved = earnGuideStore.saveSubmitted(
      'pending-throw',
      { depositedAt: 10, amount: '2', vaultKey: 'v' },
      'tx-throw',
    );
  }).not.toThrow();
  expect(
    earnGuideStore.getSnapshot().saved['pending-throw']?.submissionId,
  ).toBe('tx-throw');
  expect(await saved).toBe(false);
  expect(
    earnGuideStore.getSnapshot().pendingSubmitted?.['pending-throw']?.status,
  ).toBe('failed');
  unsubscribe();
  mockStorageMode = 'ok';
  await act(async () => {
    expect(await earnGuideStore.retrySubmitted('pending-throw')).toBe(true);
  });
});

it('serializes the receipt behind earlier writes and preserves newer account and display changes', async () => {
  let releaseWrite: () => void = () => {};
  mockHoldWrite = (value) =>
    new Promise((resolve) => {
      releaseWrite = () => {
        mockPersisted = structuredClone(value);
        resolve();
      };
    });
  act(() => earnGuideStore.save('parallel-account', { vaultKey: 'before' }));
  let pending: Promise<boolean> = Promise.resolve(false);
  act(() => {
    pending = earnGuideStore.saveSubmitted(
      'parallel-submitted',
      { depositedAt: 333, amount: '5', vaultKey: 'v' },
      'tx-parallel',
    );
    earnGuideStore.setSkipped('parallel-submitted', true);
    earnGuideStore.setCollapsed('parallel-submitted', true);
    earnGuideStore.save('parallel-account', { vaultKey: 'after' });
    earnGuideStore.save('parallel-submitted', {
      vaultKey: 'must-not-replace-pending-receipt',
    });
  });
  await act(async () => {
    releaseWrite();
    expect(await pending).toBe(true);
  });
  expect(mockPersisted['parallel-account']?.vaultKey).toBe('after');
  expect(mockPersisted['parallel-submitted']).toMatchObject({
    submissionId: 'tx-parallel',
    vaultKey: 'v',
    skipped: true,
    collapsed: true,
  });
});

it('does not confirm an older receipt when a newer receipt replaces it during a write', async () => {
  let releaseWrite: () => void = () => {};
  mockHoldWrite = (value) =>
    new Promise((resolve) => {
      releaseWrite = () => {
        mockPersisted = structuredClone(value);
        resolve();
      };
    });
  const first = earnGuideStore.saveSubmitted(
    'replace-scope',
    { depositedAt: 100, amount: '1', vaultKey: 'v1' },
    'receipt-first',
  );
  await act(async () => {
    await Promise.resolve();
  });
  const second = earnGuideStore.saveSubmitted(
    'replace-scope',
    { depositedAt: 200, amount: '2', vaultKey: 'v2' },
    'receipt-second',
  );
  await act(async () => {
    releaseWrite();
    expect(await first).toBe(false);
    expect(await second).toBe(true);
  });
  expect(mockPersisted['replace-scope']).toMatchObject({
    submissionId: 'receipt-second',
    vaultKey: 'v2',
    amount: '2',
  });
});

it('persists another account’s changes made while a submitted write fails', async () => {
  let rejectWrite: (error: Error) => void = () => {};
  mockHoldWrite = () =>
    new Promise((_resolve, reject) => {
      rejectWrite = reject;
    });
  const submitted = earnGuideStore.saveSubmitted(
    'failed-write-account',
    { depositedAt: 1, amount: '1', vaultKey: 'vault' },
    'failed-write-receipt',
  );
  await act(async () => {
    await Promise.resolve();
  });
  act(() => earnGuideStore.setSkipped('concurrent-preference-account', true));
  await act(async () => {
    rejectWrite(new Error('storage failure'));
    expect(await submitted).toBe(false);
  });
  expect(
    earnGuideStore.getSnapshot().pendingSubmitted?.['failed-write-account']
      ?.status,
  ).toBe('failed');
  expect(mockPersisted['concurrent-preference-account']).toEqual({
    skipped: true,
  });
});

it('writes a newer receipt when the earlier write for that account fails', async () => {
  let rejectWrite: (error: Error) => void = () => {};
  mockHoldWrite = () =>
    new Promise((_resolve, reject) => {
      rejectWrite = reject;
    });
  const first = earnGuideStore.saveSubmitted(
    'replace-after-failure',
    { depositedAt: 100, amount: '1', vaultKey: 'v1' },
    'failed-old-receipt',
  );
  await act(async () => {
    await Promise.resolve();
  });
  const second = earnGuideStore.saveSubmitted(
    'replace-after-failure',
    { depositedAt: 200, amount: '2', vaultKey: 'v2' },
    'new-receipt',
  );
  await act(async () => {
    rejectWrite(new Error('storage failure'));
    expect(await first).toBe(false);
    expect(await second).toBe(true);
  });
  expect(mockPersisted['replace-after-failure']).toMatchObject({
    submissionId: 'new-receipt',
    vaultKey: 'v2',
    amount: '2',
  });
});

it('flushes changes queued by a receipt confirmation listener', async () => {
  const patch = { depositedAt: 40, amount: '4', vaultKey: 'vault' };
  let queued = false;
  let next: Promise<boolean> | undefined;
  const unsubscribe = earnGuideStore.subscribe(() => {
    const state = earnGuideStore.getSnapshot();
    if (
      !queued &&
      state.saved['finish-window']?.submissionId === 'first' &&
      !state.pendingSubmitted?.['finish-window']
    ) {
      queued = true;
      queueMicrotask(() => {
        earnGuideStore.setSkipped('finish-preference', true);
        next = earnGuideStore.saveSubmitted('finish-next', patch, 'second');
      });
    }
  });
  try {
    expect(
      await earnGuideStore.saveSubmitted('finish-window', patch, 'first'),
    ).toBe(true);
    await Promise.resolve();
    expect(next).toBeDefined();
    expect(await next).toBe(true);
    expect(mockPersisted['finish-preference']).toEqual({ skipped: true });
    expect(mockPersisted['finish-next']?.submissionId).toBe('second');
  } finally {
    unsubscribe();
  }
});

it('flushes changes queued by a receipt failure listener', async () => {
  const patch = { depositedAt: 50, amount: '5', vaultKey: 'vault' };
  let rejectWrite: (error: Error) => void = () => {};
  let next: Promise<boolean> | undefined;
  mockHoldWrite = () =>
    new Promise((_resolve, reject) => {
      rejectWrite = reject;
    });
  let queued = false;
  const unsubscribe = earnGuideStore.subscribe(() => {
    if (
      !queued &&
      earnGuideStore.getSnapshot().pendingSubmitted?.['failure-window']
        ?.status === 'failed'
    ) {
      queued = true;
      queueMicrotask(() => {
        earnGuideStore.setCollapsed('failure-preference', true);
        next = earnGuideStore.saveSubmitted('failure-next', patch, 'next');
      });
    }
  });
  try {
    const first = earnGuideStore.saveSubmitted(
      'failure-window',
      patch,
      'first',
    );
    await Promise.resolve();
    rejectWrite(new Error('storage failure'));
    expect(await first).toBe(false);
    await Promise.resolve();
    expect(next).toBeDefined();
    expect(await next).toBe(true);
    expect(mockPersisted['failure-preference']).toEqual({ collapsed: true });
    expect(mockPersisted['failure-next']?.submissionId).toBe('next');
    expect(
      earnGuideStore.getSnapshot().pendingSubmitted?.['failure-window']?.status,
    ).toBe('failed');
  } finally {
    unsubscribe();
  }
});

it('keeps an unverified submission isolated until its own reconciliation token clears it', () => {
  act(() => {
    earnGuideStore.save('reconcile-a', { vaultKey: 'prior' });
    expect(
      earnGuideStore.setReconciliationStatus(
        'reconcile-a',
        'token-a',
        'checking',
      ),
    ).toBe(true);
    expect(
      earnGuideStore.setReconciliationStatus(
        'reconcile-a',
        'token-b',
        'pending',
      ),
    ).toBe(false);
    earnGuideStore.clearReconciliation('reconcile-a', 'token-b');
    earnGuideStore.reset('reconcile-a');
  });
  expect(
    earnGuideStore.getSnapshot().pendingReconciliation?.['reconcile-a'],
  ).toEqual({ token: 'token-a', status: 'checking' });
  expect(earnGuideStore.getSnapshot().saved['reconcile-a']?.vaultKey).toBe(
    'prior',
  );
  const { result } = renderHook(() => useEarnGuide());
  act(() => earnGuideStore.setLive(live('reconcile-a')));
  expect(result.current.reconciliationStatus).toBe('checking');
  act(() => earnGuideStore.setLive(live('reconcile-b')));
  expect(result.current.reconciliationStatus).toBeUndefined();
  act(() => earnGuideStore.clearReconciliation('reconcile-a', 'token-a'));
  expect(
    earnGuideStore.getSnapshot().pendingReconciliation?.['reconcile-a'],
  ).toBeUndefined();
});
