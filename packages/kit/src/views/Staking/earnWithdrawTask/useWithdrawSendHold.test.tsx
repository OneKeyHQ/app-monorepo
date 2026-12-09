/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockResolveFact = jest.fn<
  Promise<{ status: 'accepted'; txid: string } | { status: 'unknown' }>,
  [unknown]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSend: {
      resolveBroadcastAcceptanceFactByUuid: (params: unknown) =>
        mockResolveFact(params),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: { page: { workflowDiagnostic: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import { act, renderHook, waitFor } from '@testing-library/react';

import { useWithdrawSendHold } from './useWithdrawSendHold';
import {
  getWithdrawSendKey,
  withdrawSendRegistry,
} from './withdrawSendRegistry';

const position = {
  accountId: 'account-1',
  networkId: 'evm--1',
  provider: 'morpho',
  vault: '0xVault',
};
const key = getWithdrawSendKey(position);
const send = { accountId: 'account-1', networkId: 'evm--1', uuids: ['u1'] };

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveFact.mockResolvedValue({ status: 'unknown' });
});
afterEach(() => {
  const blocked = withdrawSendRegistry.findBlocked(key);
  if (blocked) withdrawSendRegistry.settle(key, blocked.attemptId);
});

// WD-FOREIGN-3: every Withdraw entry of a position reads the same hold
describe('the hold of a withdrawal whose send is unknown', () => {
  it('holds the position, and only that position, while the send is unknown', () => {
    const hook = renderHook(() => useWithdrawSendHold(position));
    const other = renderHook(() =>
      useWithdrawSendHold({ ...position, provider: 'aave' }),
    );
    expect(hook.result.current).toEqual({ isBlocked: false });
    act(() => withdrawSendRegistry.block(key, 'a1', send));
    expect(hook.result.current.isBlocked).toBe(true);
    expect(hook.result.current.notice).toEqual(
      expect.objectContaining({
        testID: 'withdraw-unknown',
        canDismiss: false,
      }),
    );
    expect(other.result.current).toEqual({ isBlocked: false });
  });

  it('lets go once a recheck finds the withdrawal on record', async () => {
    const onRecheck = jest.fn();
    act(() => withdrawSendRegistry.block(key, 'a1', send));
    const hook = renderHook(() => useWithdrawSendHold(position, onRecheck));
    mockResolveFact.mockResolvedValueOnce({ status: 'accepted', txid: '0x1' });
    act(() => hook.result.current.notice?.onRecheck());
    await waitFor(() => expect(hook.result.current.isBlocked).toBe(false));
    expect(onRecheck).toHaveBeenCalledTimes(1);
    expect(mockResolveFact).toHaveBeenCalledWith({
      uuid: 'u1',
      accountId: 'account-1',
      networkId: 'evm--1',
    });
  });

  it('offers Dismiss after a recheck that could not settle it, and lets go on it', async () => {
    act(() => withdrawSendRegistry.block(key, 'a1', send));
    const hook = renderHook(() => useWithdrawSendHold(position));
    act(() => hook.result.current.notice?.onRecheck());
    await waitFor(() =>
      expect(hook.result.current.notice?.canDismiss).toBe(true),
    );
    expect(hook.result.current.isBlocked).toBe(true);
    await act(async () => {
      await hook.result.current.notice?.onDismiss?.();
    });
    expect(hook.result.current.isBlocked).toBe(false);
  });
});
