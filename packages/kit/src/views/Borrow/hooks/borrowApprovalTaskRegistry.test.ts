import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { createEarnWorkflowTask } from '../../Earn/tasks/earnWorkflowTaskState';

import {
  BORROW_APPROVAL_UNKNOWN_HOLD_MS,
  BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS,
  createBorrowApprovalTaskRegistry,
} from './borrowApprovalTaskRegistry';

import type { IEarnTaskScope } from '../../Earn/tasks/earnTaskPlan';
import type {
  IEarnWorkflowTask,
  IEarnWorkflowTaskStep,
} from '../../Earn/tasks/earnWorkflowTaskState';
import type { IEarnTransactionStepStatus } from '../../Earn/tasks/transactionStep';

it('reserves one live task per account, chain, address and approval target', () => {
  const registry = createBorrowApprovalTaskRegistry();
  const scope = {
    accountId: 'account',
    networkId: 'evm--1',
    accountAddress: '0xAB',
    kind: 'token' as const,
    target: '0xCD',
    asset: '0xEF',
  };
  const task = createEarnWorkflowTask({
    taskId: 'task',
    identity: {
      accountId: scope.accountId,
      networkId: scope.networkId,
      provider: 'aave',
    },
    steps: [{ id: 'approve', kind: 'approve', lateSubmitted: 'unknown' }],
  });
  const controller = { getTask: () => task, recordRecovery: () => true };
  const token = registry.reserve(scope, controller);
  expect(token).toBeDefined();
  expect(
    registry.reserve(
      { ...scope, accountAddress: '0xab', target: '0xcd', asset: '0xef' },
      controller,
    ),
  ).toBeUndefined();
  const ownerEntry = registry.find(scope);
  expect(ownerEntry?.type).toBe('owned');
  if (ownerEntry?.type !== 'owned')
    throw new OneKeyLocalError('missing owner entry');
  expect(ownerEntry.controller).toBe(controller);
  const alias = {
    ...scope,
    accountId: 'other-account',
    accountAddress: '0xab',
  };
  expect(registry.find(alias)).toEqual({ type: 'conflict' });
  expect(registry.reserve(alias, controller)).toBeUndefined();
  if (!token) throw new OneKeyLocalError('missing reservation');
  expect(registry.release(alias, token)).toBe(false);
  expect(registry.acquireRecovery(alias, token)).toBeUndefined();
  expect(
    registry.reserve({ ...scope, accountAddress: '0x99' }, controller),
  ).toBeDefined();
  expect(
    registry.reserve({ ...scope, target: '0x12' }, controller),
  ).toBeDefined();
  expect(
    registry.reserve({ ...scope, networkId: 'evm--2' }, controller),
  ).toBeDefined();
  expect(registry.release(scope, Symbol('wrong'))).toBe(false);
  const lease = registry.acquireRecovery(scope, token);
  expect(lease).toBeDefined();
  expect(registry.acquireRecovery(scope, token)).toBeUndefined();
  if (!lease) throw new OneKeyLocalError('missing recovery lease');
  expect(registry.releaseRecovery(alias, token, lease)).toBe(false);
  expect(registry.releaseRecovery(scope, token, Symbol('wrong'))).toBe(false);
  expect(registry.releaseRecovery(scope, token, lease)).toBe(true);
  expect(registry.acquireRecovery(scope, token)).toBeDefined();
  expect(registry.release(scope, token)).toBe(true);
  expect(registry.find(scope)).toBeUndefined();
});

it('keeps case-sensitive chain addresses distinct', () => {
  const registry = createBorrowApprovalTaskRegistry();
  const scope = {
    accountId: 'account',
    networkId: 'sol--101',
    accountAddress: 'AbC',
    kind: 'delegation' as const,
    target: 'Market',
    asset: 'Asset',
  };
  const task = createEarnWorkflowTask({
    taskId: 'task',
    identity: {
      accountId: scope.accountId,
      networkId: scope.networkId,
      provider: 'kamino',
    },
    steps: [{ id: 'approve', kind: 'approve', lateSubmitted: 'unknown' }],
  });
  const controller = { getTask: () => task, recordRecovery: () => true };
  expect(registry.reserve(scope, controller)).toBeDefined();
  expect(
    registry.reserve({ ...scope, accountAddress: 'abc' }, controller),
  ).toBeDefined();
});

describe('unknown approval hold', () => {
  const scope = {
    accountId: 'account',
    networkId: 'evm--1',
    accountAddress: '0xAB',
    kind: 'token' as const,
    target: '0xCD',
    asset: '0xEF',
  };
  const approveStep = (
    status: IEarnTransactionStepStatus,
  ): IEarnWorkflowTaskStep => ({
    id: 'approve',
    kind: 'approve',
    lateSubmitted: 'unknown',
    attemptId: 'attempt',
    status,
  });

  function setup() {
    let clock = 1000;
    const registry = createBorrowApprovalTaskRegistry({ now: () => clock });
    const initial = createEarnWorkflowTask({
      taskId: 'task',
      identity: {
        accountId: scope.accountId,
        networkId: scope.networkId,
        provider: 'aave',
      },
      steps: [{ id: 'approve', kind: 'approve', lateSubmitted: 'unknown' }],
    });
    let task: IEarnWorkflowTask<IEarnTaskScope> = initial;
    const controller = { getTask: () => task, recordRecovery: () => true };
    const token = registry.reserve(scope, controller);
    if (!token) throw new OneKeyLocalError('missing reservation');
    return {
      registry,
      token,
      setStatus: (status: IEarnTransactionStepStatus) => {
        task = { ...initial, steps: [approveStep(status)] };
      },
      setTask: (
        next: (
          initialTask: IEarnWorkflowTask<IEarnTaskScope>,
        ) => IEarnWorkflowTask<IEarnTaskScope>,
      ) => {
        task = next(initial);
      },
      setClock: (value: number) => {
        clock = value;
      },
    };
  }

  it('releases an unknown approval without a txid one minute after its outcome became unknown', () => {
    const { registry, token, setStatus, setClock } = setup();
    setStatus({ type: 'sending' });
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_HOLD_MS * 5);
    expect(registry.find(scope)?.type).toBe('owned');
    setStatus({ type: 'unknown', chainConfirmed: false });
    registry.markUnknown(scope, token);
    const unknownAt = 1000 + BORROW_APPROVAL_UNKNOWN_HOLD_MS * 5;
    setClock(unknownAt + BORROW_APPROVAL_UNKNOWN_HOLD_MS - 1);
    expect(registry.find(scope)?.type).toBe('owned');
    setClock(unknownAt + BORROW_APPROVAL_UNKNOWN_HOLD_MS);
    expect(registry.find(scope)).toBeUndefined();
    expect(registry.release(scope, token)).toBe(false);
  });

  it.each([
    { type: 'unknown', txid: '0xApprove', chainConfirmed: false },
    { type: 'unknown', txid: '0xApprove', chainConfirmed: true },
    { type: 'unknown', chainConfirmed: false, txidConflict: ['0xA', '0xB'] },
  ] as const)(
    'holds an unknown approval with a known transaction for ten minutes: %o',
    (status) => {
      const { registry, token, setStatus, setClock } = setup();
      setStatus(status);
      registry.markUnknown(scope, token);
      setClock(1000 + BORROW_APPROVAL_UNKNOWN_HOLD_MS);
      expect(registry.find(scope)?.type).toBe('owned');
      setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS - 1);
      expect(registry.find(scope)?.type).toBe('owned');
      setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS);
      const next = createEarnWorkflowTask({
        taskId: 'next-task',
        identity: {
          accountId: scope.accountId,
          networkId: scope.networkId,
          provider: 'aave',
        },
        steps: [{ id: 'approve', kind: 'approve', lateSubmitted: 'unknown' }],
      });
      const nextToken = registry.reserve(scope, {
        getTask: () => next,
        recordRecovery: () => true,
      });
      expect(nextToken).toBeDefined();
      expect(nextToken).not.toBe(token);
      expect(registry.release(scope, token)).toBe(false);
    },
  );

  it.each([
    { type: 'cancelled' },
    { type: 'failed', stage: 'beforeSend' },
    { type: 'failed', stage: 'onChain', txid: '0xApprove' },
  ] as const)(
    'releases a reservation whose approval settled while nobody listened: %o',
    (status) => {
      const { registry, token, setStatus } = setup();
      setStatus({ type: 'unknown', chainConfirmed: false });
      registry.markUnknown(scope, token);
      expect(registry.find(scope)?.type).toBe('owned');
      setStatus(status);
      expect(registry.find(scope)).toBeUndefined();
      expect(registry.release(scope, token)).toBe(false);
    },
  );

  it('releases a reservation once its approval succeeded and the task moved on', () => {
    const { registry, setTask } = setup();
    setTask((initial) => ({
      ...initial,
      currentStepIndex: 1,
      steps: [
        approveStep({ type: 'succeeded', txid: '0xApprove' }),
        { id: 'prepareBusiness', kind: 'wait', status: { type: 'ready' } },
      ],
    }));
    expect(registry.find(scope)).toBeUndefined();
  });

  it('keeps the first unknown sighting and expires alias lookups too', () => {
    const { registry, token, setStatus, setClock } = setup();
    const alias = {
      ...scope,
      accountId: 'other-account',
      accountAddress: '0xab',
    };
    registry.markUnknown(scope, token);
    setStatus({ type: 'unknown', chainConfirmed: false });
    registry.markUnknown(alias, token);
    registry.markUnknown(scope, Symbol('wrong'));
    setClock(5000);
    expect(registry.find(alias)).toEqual({ type: 'conflict' });
    setClock(6000);
    registry.markUnknown(scope, token);
    setClock(5000 + BORROW_APPROVAL_UNKNOWN_HOLD_MS - 1);
    expect(registry.find(scope)?.type).toBe('owned');
    setClock(5000 + BORROW_APPROVAL_UNKNOWN_HOLD_MS);
    expect(registry.find(alias)).toBeUndefined();
    expect(registry.find(scope)).toBeUndefined();
  });

  it('never expires a live approval or one a recovery is checking', () => {
    const { registry, token, setStatus, setClock } = setup();
    setStatus({ type: 'awaitingUser' });
    registry.markUnknown(scope, token);
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS * 10);
    expect(registry.find(scope)?.type).toBe('owned');
    setStatus({ type: 'confirming', txid: '0xApprove' });
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS * 15);
    expect(registry.find(scope)?.type).toBe('owned');
    setStatus({ type: 'unknown', chainConfirmed: false });
    registry.markUnknown(scope, token);
    const lease = registry.acquireRecovery(scope, token);
    if (!lease) throw new OneKeyLocalError('missing recovery lease');
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS * 20);
    expect(registry.find(scope)?.type).toBe('owned');
    expect(registry.releaseRecovery(scope, token, lease)).toBe(true);
    expect(registry.find(scope)).toBeUndefined();
  });
});

describe('pending reset to zero', () => {
  const scope = {
    accountId: 'account',
    networkId: 'evm--1',
    accountAddress: '0xAB',
    kind: 'token' as const,
    target: '0xCD',
    asset: '0xEF',
  };
  const alias = {
    ...scope,
    accountId: 'other-account',
    accountAddress: '0xab',
  };
  const transactionStep = (
    id: 'reset' | 'approve',
    status: IEarnTransactionStepStatus,
  ): IEarnWorkflowTaskStep => ({
    id,
    kind: id === 'reset' ? 'resetApproval' : 'approve',
    lateSubmitted: 'unknown',
    attemptId: `${id}-attempt`,
    status,
  });

  function setup() {
    let clock = 1000;
    const registry = createBorrowApprovalTaskRegistry({ now: () => clock });
    const initial = createEarnWorkflowTask({
      taskId: 'task',
      identity: {
        accountId: scope.accountId,
        networkId: scope.networkId,
        provider: 'aave',
      },
      steps: [
        { id: 'reset', kind: 'resetApproval', lateSubmitted: 'unknown' },
        { id: 'approve', kind: 'approve', lateSubmitted: 'unknown' },
      ],
    });
    let task: IEarnWorkflowTask<IEarnTaskScope> = initial;
    const token = registry.reserve(scope, {
      getTask: () => task,
      recordRecovery: () => true,
    });
    if (!token) throw new OneKeyLocalError('missing reservation');
    return {
      registry,
      token,
      setReset: (status: IEarnTransactionStepStatus) => {
        task = {
          ...initial,
          steps: [transactionStep('reset', status), initial.steps[1]],
        };
      },
      setApprove: (status: IEarnTransactionStepStatus) => {
        task = {
          ...initial,
          currentStepIndex: 1,
          steps: [
            transactionStep('reset', { type: 'succeeded', txid: '0xReset' }),
            transactionStep('approve', status),
          ],
        };
      },
      setClock: (value: number) => {
        clock = value;
      },
    };
  }

  it.each([
    { type: 'ready' },
    { type: 'awaitingUser' },
    { type: 'sending' },
    { type: 'confirming', txid: '0xReset' },
    { type: 'unknown', chainConfirmed: false },
    { type: 'unknown', txid: '0xReset', chainConfirmed: false },
  ] as const)(
    'reports a reset that may still land to its owner and to aliases: %o',
    (status) => {
      const { registry, setReset } = setup();
      setReset(status);
      expect(registry.isResetPending(scope)).toBe(true);
      expect(registry.isResetPending(alias)).toBe(true);
      expect(registry.find(scope)?.type).toBe('owned');
    },
  );

  it.each([
    { type: 'cancelled' },
    { type: 'failed', stage: 'beforeSend' },
    { type: 'failed', stage: 'onChain', txid: '0xReset' },
  ] as const)(
    'does not report a reset that can no longer land: %o',
    (status) => {
      const { registry, token, setReset } = setup();
      const lease = registry.acquireRecovery(scope, token);
      if (!lease) throw new OneKeyLocalError('missing recovery lease');
      setReset(status);
      expect(registry.find(scope)?.type).toBe('owned');
      expect(registry.isResetPending(scope)).toBe(false);
      expect(registry.releaseRecovery(scope, token, lease)).toBe(true);
      expect(registry.isResetPending(scope)).toBe(false);
      expect(registry.find(scope)).toBeUndefined();
    },
  );

  it('does not report the approval that follows a finished reset', () => {
    const { registry, setApprove } = setup();
    setApprove({ type: 'unknown', txid: '0xApprove', chainConfirmed: false });
    expect(registry.find(scope)?.type).toBe('owned');
    expect(registry.isResetPending(scope)).toBe(false);
    expect(registry.isResetPending(alias)).toBe(false);
  });

  it('stops reporting an unknown reset once its hold ends', () => {
    const { registry, token, setReset, setClock } = setup();
    setReset({ type: 'unknown', txid: '0xReset', chainConfirmed: false });
    registry.markUnknown(scope, token);
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS - 1);
    expect(registry.isResetPending(scope)).toBe(true);
    setClock(1000 + BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS);
    expect(registry.isResetPending(scope)).toBe(false);
    expect(registry.find(scope)).toBeUndefined();
  });
});
