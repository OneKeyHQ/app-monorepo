/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockResolveFact = jest.fn<
  Promise<{ status: 'accepted'; txid: string } | { status: 'unknown' }>,
  [unknown]
>();
const mockDiagnostic = jest.fn<void, [unknown, unknown?]>();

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
    staking: {
      page: {
        workflowDiagnostic: (params: unknown, error?: unknown) =>
          mockDiagnostic(params, error),
      },
    },
  },
}));

import { act, renderHook } from '@testing-library/react';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  createWithdrawSendRegistry,
  getWithdrawSendKey,
  useWithdrawSendBlocked,
  watchWithdrawSend,
} from './withdrawSendRegistry';

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];
type IParams = Parameters<INavigate>[0];

const send = { accountId: 'account-1', networkId: 'evm--1', uuids: ['u1'] };
const sent = (txid: string) =>
  [
    { signedTx: { txid, rawTx: '0x', encodedTx: null } },
  ] as unknown as ISendTxOnSuccessData[];

function watch() {
  const navigate = jest.fn<Promise<void>, [IParams]>(async () => undefined);
  const onUnknown = jest.fn<void, [{ uuids: readonly string[] }]>();
  const onKnown = jest.fn<void, []>();
  const watched = watchWithdrawSend(navigate, { onUnknown, onKnown });
  return { navigate, onUnknown, onKnown, watched };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('getWithdrawSendKey', () => {
  it('names a vault only for providers whose withdrawal sends one', () => {
    expect(
      getWithdrawSendKey({
        accountId: 'a',
        networkId: 'evm--1',
        provider: 'Morpho',
        vault: '0xABC',
      }),
    ).toBe(JSON.stringify(['a', 'evm--1', 'morpho', '0xabc']));
    expect(
      getWithdrawSendKey({
        accountId: 'a',
        networkId: 'evm--1',
        provider: 'Lido',
        vault: '0xABC',
      }),
    ).toBe(JSON.stringify(['a', 'evm--1', 'lido', '']));
  });
});

describe('withdraw send registry', () => {
  it('holds a position until the same attempt is settled', () => {
    const registry = createWithdrawSendRegistry();
    const listener = jest.fn();
    registry.subscribe(listener);
    registry.block('key', 'a1', send);
    expect(registry.findBlocked('key')).toEqual({ attemptId: 'a1' });
    expect(registry.settle('key', 'other')).toBe(false);
    expect(registry.findBlocked('key')).toEqual({ attemptId: 'a1' });
    expect(registry.settle('key', 'a1')).toBe(true);
    expect(registry.findBlocked('key')).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('lets a dismissed attempt go only while it is the one blocked, and logs it', () => {
    const registry = createWithdrawSendRegistry();
    registry.block('key', 'a1', send);
    registry.block('key', 'a2', send);
    expect(registry.dismissBlocked('key', { attemptId: 'a1' })).toBe(false);
    expect(mockDiagnostic).toHaveBeenLastCalledWith(
      expect.objectContaining({
        flow: 'withdrawal',
        step: 'abandonWithdrawal',
        attemptId: 'a1',
        reason: 'claimUnchanged',
      }),
      undefined,
    );
    expect(registry.dismissBlocked('key', { attemptId: 'a2' })).toBe(true);
    expect(mockDiagnostic).toHaveBeenLastCalledWith(
      expect.objectContaining({ attemptId: 'a2', reason: 'userDismissed' }),
      undefined,
    );
    expect(registry.findBlocked('key')).toBeUndefined();
  });

  it('releases a withdrawal a recheck finds on record by its last transaction', async () => {
    const registry = createWithdrawSendRegistry();
    registry.block('key', 'a1', { ...send, uuids: ['approve', 'withdraw'] });
    mockResolveFact.mockResolvedValueOnce({ status: 'unknown' });
    await expect(registry.recheck('key')).resolves.toBe(false);
    expect(registry.findBlocked('key')).toEqual({ attemptId: 'a1' });
    mockResolveFact.mockResolvedValueOnce({ status: 'accepted', txid: '0x1' });
    await expect(registry.recheck('key')).resolves.toBe(true);
    expect(mockResolveFact).toHaveBeenLastCalledWith({
      uuid: 'withdraw',
      accountId: 'account-1',
      networkId: 'evm--1',
    });
    expect(registry.findBlocked('key')).toBeUndefined();
  });

  it('keeps the hold when a recheck cannot look the send up', async () => {
    const registry = createWithdrawSendRegistry();
    registry.block('key', 'a1', { ...send, uuids: [] });
    await expect(registry.recheck('key')).resolves.toBe(false);
    expect(mockResolveFact).not.toHaveBeenCalled();
    registry.block('key', 'a2', send);
    mockResolveFact.mockRejectedValueOnce(new Error('bridge'));
    await expect(registry.recheck('key')).resolves.toBe(false);
    expect(registry.findBlocked('key')).toEqual({ attemptId: 'a2' });
  });

  it('re-renders a reader when the hold changes', () => {
    const registry = createWithdrawSendRegistry();
    const { result } = renderHook(() =>
      useWithdrawSendBlocked('key', registry),
    );
    expect(result.current).toBeUndefined();
    act(() => registry.block('key', 'a1', send));
    expect(result.current).toEqual({ attemptId: 'a1' });
    act(() => {
      registry.settle('key', 'a1');
    });
    expect(result.current).toBeUndefined();
  });
});

describe('watchWithdrawSend', () => {
  it('reports a send that started and then failed or closed as unknown', async () => {
    const { navigate, onUnknown, onKnown, watched } = watch();
    const onConfirmationFail = jest.fn();
    await watched({
      onBeforeSend: jest.fn(async () => undefined),
      onConfirmationFail,
      onCancel: jest.fn(),
    });
    const params = navigate.mock.calls[0][0];
    await params.onBeforeSend?.({
      unsignedTxs: [{ uuid: 'u1' } as IUnsignedTxPro],
    });
    params.onConfirmationFail?.(new Error('timeout'));
    expect(onConfirmationFail).toHaveBeenCalledTimes(1);
    expect(onUnknown).toHaveBeenCalledWith({ uuids: ['u1'] });
    // The page closing after that adds nothing
    params.onCancel?.();
    expect(onUnknown).toHaveBeenCalledTimes(1);
    expect(onKnown).not.toHaveBeenCalled();
  });

  it('does not report a confirmation that closed before its send or after a known pre-send failure', async () => {
    const { navigate, onUnknown, watched } = watch();
    const onSafePreSendFail = jest.fn();
    await watched({
      onBeforeSend: jest.fn(async () => undefined),
      onSafePreSendFail,
      onFail: jest.fn(),
      onCancel: jest.fn(),
    });
    const params = navigate.mock.calls[0][0];
    params.onFail?.(new Error('build'));
    params.onCancel?.();
    await params.onBeforeSend?.();
    params.onSafePreSendFail?.(new Error('password cancelled'));
    expect(onSafePreSendFail).toHaveBeenCalledTimes(1);
    params.onCancel?.();
    expect(onUnknown).not.toHaveBeenCalled();
  });

  it('does not count a send whose pre-send check threw', async () => {
    const { navigate, onUnknown, watched } = watch();
    await watched({
      onBeforeSend: jest.fn(async () => {
        throw new OneKeyLocalError('stale');
      }),
      onConfirmationFail: jest.fn(),
    });
    const params = navigate.mock.calls[0][0];
    await expect(params.onBeforeSend?.()).rejects.toThrow('stale');
    params.onConfirmationFail?.(new Error('stale'));
    expect(onUnknown).not.toHaveBeenCalled();
  });

  it('tells a success with a hash from one without', async () => {
    const { navigate, onUnknown, onKnown, watched } = watch();
    const onSuccess = jest.fn();
    await watched({ onBeforeSend: async () => undefined, onSuccess });
    const params = navigate.mock.calls[0][0];
    await params.onBeforeSend?.();
    params.onSuccess?.(sent(''));
    expect(onUnknown).toHaveBeenCalledTimes(1);
    params.onSuccess?.(sent('0xabc'));
    expect(onKnown).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(2);
  });

  it('reports a late hash as known after its observer ran', async () => {
    const { navigate, onKnown, watched } = watch();
    const onLateBroadcastAccepted = jest.fn(async () => {
      expect(onKnown).not.toHaveBeenCalled();
    });
    await watched({ onLateBroadcastAccepted });
    await navigate.mock.calls[0][0].onLateBroadcastAccepted?.({
      uuid: 'u1',
      accountId: 'account-1',
      networkId: 'evm--1',
      txid: '0xlate',
    });
    expect(onLateBroadcastAccepted).toHaveBeenCalledTimes(1);
    expect(onKnown).toHaveBeenCalledTimes(1);
  });

  it('keeps which failure callbacks exist and passes sign-only confirmations through', async () => {
    const { navigate, watched } = watch();
    await watched({ onConfirmationFail: jest.fn() });
    expect(navigate.mock.calls[0][0].onFail).toBeUndefined();
    expect(navigate.mock.calls[0][0].onSafePreSendFail).toBeUndefined();
    const signOnly = { signOnly: true, onSuccess: jest.fn() };
    await watched(signOnly);
    expect(navigate.mock.calls[1][0]).toBe(signOnly);
  });
});
