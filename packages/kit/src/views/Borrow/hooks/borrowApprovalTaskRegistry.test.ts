import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { createEarnWorkflowTask } from '../../Earn/tasks/earnWorkflowTaskState';

import { createBorrowApprovalTaskRegistry } from './borrowApprovalTaskRegistry';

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
  const controller = { getTask: () => task };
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
  const controller = { getTask: () => task };
  expect(registry.reserve(scope, controller)).toBeDefined();
  expect(
    registry.reserve({ ...scope, accountAddress: 'abc' }, controller),
  ).toBeDefined();
});

describe('an approval that ended or lost its outcome', () => {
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
    const registry = createBorrowApprovalTaskRegistry();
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
    const token = registry.reserve(scope, { getTask: () => task });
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
    };
  }

  it.each([
    { type: 'unknown', txid: '0xApprove', chainConfirmed: false },
    { type: 'unknown', txid: '0xApprove', chainConfirmed: true },
  ] as const)(
    'holds nothing once its outcome is unknown, so it can be sent again: %o',
    (status) => {
      const { registry, token, setStatus } = setup();
      setStatus(status);
      expect(registry.find(scope)).toBeUndefined();
      const next = createEarnWorkflowTask({
        taskId: 'next-task',
        identity: {
          accountId: scope.accountId,
          networkId: scope.networkId,
          provider: 'aave',
        },
        steps: [{ id: 'approve', kind: 'approve', lateSubmitted: 'unknown' }],
      });
      const nextToken = registry.reserve(scope, { getTask: () => next });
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
      setStatus({ type: 'confirming', txid: '0xApprove' });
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

  it.each([
    { type: 'awaitingUser' },
    { type: 'sending' },
    { type: 'confirming', txid: '0xApprove' },
  ] as const)('holds a live approval, however long it takes: %o', (status) => {
    const { registry, setStatus } = setup();
    setStatus(status);
    expect(registry.find(scope)?.type).toBe('owned');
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
    const registry = createBorrowApprovalTaskRegistry();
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
    const token = registry.reserve(scope, { getTask: () => task });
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
    };
  }

  it.each([
    { type: 'ready' },
    { type: 'awaitingUser' },
    { type: 'sending' },
    { type: 'confirming', txid: '0xReset' },
  ] as const)(
    'reports an open reset to its owner and to aliases: %o',
    (status) => {
      const { registry, setReset } = setup();
      setReset(status);
      expect(registry.isResetPending(scope)).toBe(true);
      expect(registry.isResetPending(alias)).toBe(true);
      expect(registry.find(scope)?.type).toBe('owned');
    },
  );

  it.each([
    { type: 'unknown', txid: '0xReset', chainConfirmed: false },
    { type: 'cancelled' },
    { type: 'failed', stage: 'beforeSend' },
    { type: 'failed', stage: 'onChain', txid: '0xReset' },
  ] as const)(
    'holds nothing for a reset that ended or lost its outcome: %o',
    (status) => {
      const { registry, setReset } = setup();
      setReset(status);
      expect(registry.isResetPending(scope)).toBe(false);
      expect(registry.find(scope)).toBeUndefined();
    },
  );

  it('does not report the approval that follows a finished reset', () => {
    const { registry, setApprove } = setup();
    setApprove({ type: 'confirming', txid: '0xApprove' });
    expect(registry.find(scope)?.type).toBe('owned');
    expect(registry.isResetPending(scope)).toBe(false);
    expect(registry.isResetPending(alias)).toBe(false);
  });
});
