import { act, renderHook } from '@testing-library/react-native';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { createPermitStakeWorkflow } from './permitStakeWorkflow';
import {
  createPermitStakeWorkflowRegistry,
  getPermitStakeWorkflowKey,
  usePermitStakeWorkflowBlocked,
} from './permitStakeWorkflowRegistry';

it('uses chain-aware address comparison for a reservation resource', () => {
  const identity = {
    networkId: 'evm--1',
    accountAddress: '0xAa',
    provider: 'Morpho',
    vault: '0xBb',
  };
  expect(getPermitStakeWorkflowKey(identity)).toBe(
    getPermitStakeWorkflowKey({
      ...identity,
      accountAddress: '0xaa',
      vault: '0xbb',
      provider: 'morpho',
    }),
  );
  expect(
    getPermitStakeWorkflowKey({ ...identity, networkId: 'sol--101' }),
  ).not.toBe(
    getPermitStakeWorkflowKey({
      ...identity,
      networkId: 'sol--101',
      accountAddress: '0xaa',
    }),
  );
});

it('exposes only a conflict to a different account and restricts owner operations', () => {
  const registry = createPermitStakeWorkflowRegistry();
  const workflow = createPermitStakeWorkflow({
    taskId: 'task',
    identity: {
      accountId: 'owner',
      networkId: 'evm--1',
      accountAddress: '0xowner',
      provider: 'morpho',
      action: 'stake',
      intent: {
        amount: '1',
        symbol: 'USDC',
        inputTokenAddress: '0xtoken',
        protocolVault: '0xvault',
        spenderAddress: '0xspender',
      },
    },
    sign: async () => 'signature',
    submit: async () => undefined,
    isCurrent: () => true,
    isResultCurrent: () => true,
    onSubmitted: jest.fn(),
    onAsyncError: jest.fn(),
  });
  const token = registry.reserve('chain-resource', 'owner', workflow);
  expect(token).toBeDefined();
  if (!token) return;
  expect(registry.find('chain-resource', 'other')).toEqual({
    kind: 'conflict',
  });
  expect(registry.reserve('chain-resource', 'other', workflow)).toBeUndefined();
  expect(registry.release('chain-resource', 'other', token)).toBe(false);
  expect(
    registry.acquireRecovery('chain-resource', 'other', token),
  ).toBeUndefined();
  const lease = registry.acquireRecovery('chain-resource', 'owner', token);
  expect(lease).toBeDefined();
  if (!lease) return;
  expect(
    registry.releaseRecovery('chain-resource', 'other', token, lease),
  ).toBe(false);
  expect(
    registry.releaseRecovery('chain-resource', 'owner', token, lease),
  ).toBe(true);
  expect(registry.release('chain-resource', 'owner', token)).toBe(true);
});

type ITestDepositStatus =
  | { type: 'sending' }
  | {
      type: 'unknown';
      txid?: string;
      chainConfirmed: boolean;
      txidConflict?: readonly string[];
    }
  | { type: 'handedOff'; txid: string };

function makeDepositWorkflow(initial: ITestDepositStatus) {
  let status = initial;
  const listeners = new Set<() => void>();
  const getTask = () => ({
    currentStepIndex: 2,
    steps: [
      { id: 'permit', kind: 'sign', status: { type: 'completed' } },
      { id: 'prepareDeposit', kind: 'wait', status: { type: 'completed' } },
      {
        id: 'deposit',
        kind: 'deposit',
        lateSubmitted: 'confirming',
        attemptId: 'deposit-attempt',
        status,
      },
    ],
  });
  return {
    workflow: {
      getTask,
      recordRecovery: () => false,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    } as unknown as Parameters<
      ReturnType<typeof createPermitStakeWorkflowRegistry>['reserve']
    >[2],
    setStatus: (next: ITestDepositStatus) => {
      status = next;
      listeners.forEach((listener) => listener());
    },
    listenerCount: () => listeners.size,
  };
}

describe('a permit deposit whose outcome is unknown (STK-05)', () => {
  it.each([
    ['without a hash', { type: 'unknown', chainConfirmed: false }, true],
    [
      'with conflicting hashes',
      {
        type: 'unknown',
        txid: '0xa',
        chainConfirmed: false,
        txidConflict: ['0xb'],
      },
      true,
    ],
    // One reported hash is checked on chain instead
    [
      'with one reported hash',
      { type: 'unknown', txid: '0xa', chainConfirmed: false },
      false,
    ],
    ['while sending', { type: 'sending' }, false],
  ] as const)('is blocked for its owner only %s', (_label, status, blocked) => {
    const registry = createPermitStakeWorkflowRegistry();
    const { workflow } = makeDepositWorkflow(status);
    const token = registry.reserve('vault', 'owner', workflow);
    if (!token) throw new OneKeyLocalError('Missing reservation');
    expect(registry.findBlocked('vault', 'owner')).toEqual(
      blocked ? { token, attemptId: 'deposit-attempt' } : undefined,
    );
    expect(registry.findBlocked('vault', 'other')).toBeUndefined();
  });

  it('is not offered while a recovery checks it', () => {
    const registry = createPermitStakeWorkflowRegistry();
    const { workflow } = makeDepositWorkflow({
      type: 'unknown',
      chainConfirmed: false,
    });
    const token = registry.reserve('vault', 'owner', workflow);
    if (!token) throw new OneKeyLocalError('Missing reservation');
    const lease = registry.acquireRecovery('vault', 'owner', token);
    if (!lease) throw new OneKeyLocalError('Missing lease');
    expect(registry.findBlocked('vault', 'owner')).toBeUndefined();
    registry.releaseRecovery('vault', 'owner', token, lease);
    expect(registry.findBlocked('vault', 'owner')).toBeDefined();
  });

  it('lets the owner dismiss the blocked attempt, logs it, and frees the vault', () => {
    const log = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
    const registry = createPermitStakeWorkflowRegistry();
    const deposit = makeDepositWorkflow({
      type: 'unknown',
      chainConfirmed: false,
    });
    const token = registry.reserve('vault', 'owner', deposit.workflow);
    if (!token) throw new OneKeyLocalError('Missing reservation');
    const blocked = registry.findBlocked('vault', 'owner');
    if (!blocked) throw new OneKeyLocalError('Missing blocked deposit');
    expect(
      registry.dismissBlocked('vault', 'owner', {
        ...blocked,
        attemptId: 'stale',
      }),
    ).toBe(false);
    expect(registry.dismissBlocked('vault', 'other', blocked)).toBe(false);
    expect(registry.find('vault', 'owner')).toBeDefined();
    expect(registry.dismissBlocked('vault', 'owner', blocked)).toBe(true);
    expect(log).toHaveBeenLastCalledWith({
      flow: 'earn',
      step: 'abandonPermitDeposit',
      attemptId: 'deposit-attempt',
      reason: 'userDismissed',
    });
    expect(registry.find('vault', 'owner')).toBeUndefined();
    // The dismissed workflow is no longer watched
    expect(deposit.listenerCount()).toBe(0);
    expect(registry.dismissBlocked('vault', 'owner', blocked)).toBe(false);
    expect(log).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: 'claimUnchanged' }),
    );
    expect(
      registry.reserve(
        'vault',
        'owner',
        makeDepositWorkflow({ type: 'sending' }).workflow,
      ),
    ).toBeDefined();
    log.mockRestore();
  });

  it('keeps a deposit that reported its hash after the recheck', () => {
    const registry = createPermitStakeWorkflowRegistry();
    const deposit = makeDepositWorkflow({
      type: 'unknown',
      chainConfirmed: false,
    });
    registry.reserve('vault', 'owner', deposit.workflow);
    const blocked = registry.findBlocked('vault', 'owner');
    if (!blocked) throw new OneKeyLocalError('Missing blocked deposit');
    deposit.setStatus({ type: 'handedOff', txid: '0xlate' });
    expect(registry.dismissBlocked('vault', 'owner', blocked)).toBe(false);
    expect(registry.find('vault', 'owner')).toBeDefined();
  });

  it('shows the blocked deposit as its workflow changes', () => {
    const registry = createPermitStakeWorkflowRegistry();
    const deposit = makeDepositWorkflow({ type: 'sending' });
    const { result } = renderHook(() =>
      usePermitStakeWorkflowBlocked('vault', 'owner', registry),
    );
    expect(result.current).toBeUndefined();
    let token: symbol | undefined;
    act(() => {
      token = registry.reserve('vault', 'owner', deposit.workflow);
    });
    expect(result.current).toBeUndefined();
    act(() => {
      deposit.setStatus({ type: 'unknown', chainConfirmed: false });
    });
    expect(result.current).toEqual({ token, attemptId: 'deposit-attempt' });
    act(() => {
      if (result.current)
        registry.dismissBlocked('vault', 'owner', result.current);
    });
    expect(result.current).toBeUndefined();
  });
});
