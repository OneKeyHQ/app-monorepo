/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { BaseUSDC } from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import {
  beginGuideDepositOrigin,
  cancelGuideDepositOrigin,
  recordGuideDepositSubmitted,
  useGuideDepositOriginLifetime,
} from './guideDepositOrigin';

import type { IEarnGuideSaved } from './earnGuide.utils';
import type { IEarnGuideDepositSubmitted } from '../../utils/guideDepositSubmitted';

const mockSave = jest.fn<Promise<boolean>, [string, IEarnGuideSaved, string]>();
let mockLive:
  | { scope: string; hasWallet: boolean; isWatching: boolean }
  | undefined;
let mockPreview: number | undefined;
let mockSequence = 0;
let mockVerifiedScope: string | undefined;
let mockPending: Record<
  string,
  { token: string; status: 'checking' | 'pending' }
>;
const mockStoreListeners = new Set<() => void>();
const mockScopeListeners = new Set<() => void>();
let mockOnMark: (() => void) | undefined;

jest.mock('@onekeyhq/shared/src/utils/miscUtils', () => ({
  generateUUID: () => {
    mockSequence += 1;
    return `00000000-0000-4000-8000-${String(mockSequence).padStart(12, '0')}`;
  },
}));
jest.mock('./earnGuide.utils', () => ({
  EARN_GUIDE_SYMBOL: 'USDC',
  getEarnGuideNetworkId: () => 'evm--8453',
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    saveSubmitted: (scope: string, patch: IEarnGuideSaved, receiptId: string) =>
      mockSave(scope, patch, receiptId),
    getSnapshot: () => ({
      live: mockLive,
      previewStep: mockPreview,
      pendingReconciliation: mockPending,
    }),
    subscribe: (listener: () => void) => {
      mockStoreListeners.add(listener);
      return () => mockStoreListeners.delete(listener);
    },
    setReconciliationStatus: (
      scope: string,
      token: string,
      status: 'checking' | 'pending',
    ) => {
      if (mockPending[scope] && mockPending[scope].token !== token)
        return false;
      mockPending[scope] = { token, status };
      mockOnMark?.();
      mockStoreListeners.forEach((listener) => listener());
      return true;
    },
    clearReconciliation: (scope: string, token: string) => {
      if (mockPending[scope]?.token === token) delete mockPending[scope];
      mockStoreListeners.forEach((listener) => listener());
    },
  },
}));
jest.mock('./externalGuideScopeRegistry', () => ({
  getExternalGuideScopeSnapshot: () => ({ verifiedScope: mockVerifiedScope }),
  subscribeExternalGuideScope: (listener: () => void) => {
    mockScopeListeners.add(listener);
    return () => mockScopeListeners.delete(listener);
  },
}));

const event: IEarnGuideDepositSubmitted = {
  accountId: 'account-a',
  accountAddress: '0xAbC',
  networkId: 'evm--8453',
  provider: 'morpho',
  vault: '0xvault',
  tokenAddress: BaseUSDC,
  tokenIsNative: false,
  symbol: 'USDC',
  amount: '2',
  txid: '0xtx',
  offerKey: 'offer-a',
};
let current = true;
const origin = () => ({
  scope: 'wallet-a',
  accountId: 'account-a',
  accountAddress: '0xabc',
  networkId: 'evm--8453',
  isCurrent: () => current,
  isOwnerCurrent: () => current,
  isExternal: false,
});

beforeEach(() => {
  mockSave.mockReset().mockResolvedValue(true);
  mockLive = { scope: 'wallet-a', hasWallet: true, isWatching: false };
  mockPreview = undefined;
  mockPending = {};
  mockVerifiedScope = 'wallet-a';
  mockOnMark = undefined;
  current = true;
});

it('records one accepted transaction for the registered owner and consumes the token', () => {
  const token = beginGuideDepositOrigin(origin());
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);
  expect(mockSave).toHaveBeenCalledWith(
    'wallet-a',
    expect.objectContaining({
      amount: '2',
      vaultKey: 'offer-a',
      depositedAt: expect.any(Number),
    }),
    token,
  );
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  expect(mockSave).toHaveBeenCalledTimes(1);
});

it('rejects an older token and respects cancellation', () => {
  const first = beginGuideDepositOrigin(origin());
  const second = beginGuideDepositOrigin(origin());
  expect(recordGuideDepositSubmitted(first, event)).toBe(false);
  cancelGuideDepositOrigin(second);
  expect(recordGuideDepositSubmitted(second, event)).toBe(false);
  expect(mockSave).not.toHaveBeenCalled();
});

it.each([
  { accountId: 'account-b' },
  { accountAddress: '0xother' },
  { networkId: 'evm--1' },
  { symbol: 'ETH' },
  { txid: '' },
  { offerKey: '' },
  { amount: '0' },
  { amount: 'NaN' },
  { tokenAddress: '' },
  { tokenAddress: '0xother' },
  { tokenIsNative: true },
  { provider: '' },
])('does not apply a transaction from another identity: %j', (changed) => {
  const token = beginGuideDepositOrigin(origin());
  expect(recordGuideDepositSubmitted(token, { ...event, ...changed })).toBe(
    false,
  );
  expect(mockSave).not.toHaveBeenCalled();
});

it('rejects stale generations, account switches, watching wallets and previews', () => {
  const token = beginGuideDepositOrigin(origin());
  current = false;
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  current = true;
  mockLive = { scope: 'wallet-b', hasWallet: true, isWatching: false };
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  mockLive = { scope: 'wallet-a', hasWallet: true, isWatching: true };
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  mockLive = { scope: 'wallet-a', hasWallet: true, isWatching: false };
  mockPreview = 3;
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  expect(mockSave).not.toHaveBeenCalled();
});

it('keeps the origin through StrictMode effect replay and cancels after unmount', async () => {
  const token = beginGuideDepositOrigin(origin());
  const view = renderHook(
    ({ currentToken }) => useGuideDepositOriginLifetime(currentToken),
    { reactStrictMode: true, initialProps: { currentToken: token } },
  );
  await act(async () => Promise.resolve());
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);

  const next = beginGuideDepositOrigin(origin());
  view.rerender({ currentToken: next });
  view.unmount();
  await act(async () => Promise.resolve());
  expect(recordGuideDepositSubmitted(next, event)).toBe(false);
});

it('consumes the submitted event once even when the save operation rejects', async () => {
  mockSave.mockRejectedValue(
    new Error('synthetic sensitive transaction details'),
  );
  const log = jest.spyOn(defaultLogger.staking.page, '_emitLog');
  try {
    const token = beginGuideDepositOrigin(origin());
    expect(recordGuideDepositSubmitted(token, event)).toBe(true);
    expect(recordGuideDepositSubmitted(token, event)).toBe(false);
    await act(async () => Promise.resolve());
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      'workflowDiagnostic',
      [
        expect.objectContaining({
          flow: 'earn',
          step: 'recordGuideProgress',
          attemptId: token,
        }),
      ],
      [expect.objectContaining({ type: 'local' })],
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'synthetic sensitive transaction details',
    );
  } finally {
    log.mockRestore();
  }
});

it('freezes a submission during an account refresh and saves once after the same scope is verified', () => {
  const token = beginGuideDepositOrigin({
    ...origin(),
    isExternal: true,
    isOwnerCurrent: () => true,
  });
  const view = renderHook(() => useGuideDepositOriginLifetime(token));
  current = false;
  mockVerifiedScope = undefined;
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);
  expect(recordGuideDepositSubmitted(token, event)).toBe(false);
  expect(mockSave).not.toHaveBeenCalled();
  expect(mockPending['wallet-a']?.status).toBe('checking');
  view.unmount();
  mockVerifiedScope = 'wallet-a';
  mockScopeListeners.forEach((listener) => listener());
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave).toHaveBeenCalledWith(
    'wallet-a',
    expect.objectContaining({ amount: '2', vaultKey: 'offer-a' }),
    token,
  );
  expect(mockPending['wallet-a']).toBeUndefined();
});

it('does not record a frozen submission after the selected owner changes', () => {
  let ownerCurrent = true;
  const scope = 'wallet-changed';
  mockLive = { scope, hasWallet: true, isWatching: false };
  const token = beginGuideDepositOrigin({
    ...origin(),
    scope,
    isExternal: true,
    isOwnerCurrent: () => ownerCurrent,
  });
  current = false;
  mockVerifiedScope = undefined;
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);
  ownerCurrent = false;
  mockVerifiedScope = scope;
  mockScopeListeners.forEach((listener) => listener());
  expect(mockSave).not.toHaveBeenCalled();
  expect(mockPending[scope]?.status).toBe('pending');
  ownerCurrent = true;
  mockScopeListeners.forEach((listener) => listener());
  expect(mockSave).not.toHaveBeenCalled();
});

it('preserves a pending notice if the owner changed before the callback arrived', () => {
  const scope = 'wallet-before-callback';
  let ownerCurrent = true;
  mockLive = { scope, hasWallet: true, isWatching: false };
  const token = beginGuideDepositOrigin({
    ...origin(),
    scope,
    isExternal: true,
    isOwnerCurrent: () => ownerCurrent,
  });
  ownerCurrent = false;
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);
  expect(mockPending[scope]?.status).toBe('pending');
  expect(mockSave).not.toHaveBeenCalled();
});

it('rejects a mismatched submitted identity without freezing it', () => {
  const token = beginGuideDepositOrigin({
    ...origin(),
    isExternal: true,
    isOwnerCurrent: () => true,
  });
  current = false;
  mockVerifiedScope = undefined;
  expect(
    recordGuideDepositSubmitted(token, { ...event, accountAddress: '0xother' }),
  ).toBe(false);
  expect(mockPending['wallet-a']).toBeUndefined();
  expect(mockSave).not.toHaveBeenCalled();
});

it('keeps a timed-out address lookup pending until the same owner resolves', () => {
  jest.useFakeTimers();
  try {
    const scope = 'wallet-timeout';
    mockLive = { scope, hasWallet: true, isWatching: false };
    const token = beginGuideDepositOrigin({
      ...origin(),
      scope,
      isExternal: true,
      isOwnerCurrent: () => true,
    });
    current = false;
    mockVerifiedScope = undefined;
    expect(recordGuideDepositSubmitted(token, event)).toBe(true);
    act(() => jest.advanceTimersByTime(15_000));
    expect(mockPending[scope]?.status).toBe('pending');
    expect(mockSave).not.toHaveBeenCalled();
    mockVerifiedScope = scope;
    mockScopeListeners.forEach((listener) => listener());
    expect(mockSave).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it('consumes the token before notifying listeners, including reentrant callbacks', () => {
  const token = beginGuideDepositOrigin(origin());
  let nested: boolean | undefined;
  mockOnMark = () => {
    nested = recordGuideDepositSubmitted(token, event);
  };
  expect(recordGuideDepositSubmitted(token, event)).toBe(true);
  expect(nested).toBe(false);
  expect(mockSave).toHaveBeenCalledTimes(1);
});
