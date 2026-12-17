/** @jest-environment jsdom */

import { Suspense, startTransition, useEffect, useState } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import { flushSync } from 'react-dom';

import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import { depositTaskRegistry } from './registry';
import { createDepositRecording, runDepositTask } from './runDepositTask';
import {
  createDepositTask,
  createDepositTaskState,
  reduceDepositTask,
} from './state';
import { useDepositTask } from './useDepositTask';
import { useRetainedDepositTask } from './useRetainedDepositTask';

import type { IDepositTaskHandle } from './types';

const mockRecoveryAddress = jest.fn<Promise<string>, []>();
const mockFinalStatus = jest.fn<
  Promise<EOnChainHistoryTxStatus | undefined>,
  [unknown]
>();
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (input: unknown) => mockFinalStatus(input),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: () => mockRecoveryAddress() },
  },
}));

function makeTask(id: string) {
  return createDepositTask({
    taskId: id,
    identity: {
      accountId: 'account',
      accountAddress: 'owner',
      networkId: 'network',
      provider: 'provider',
      vault: 'vault',
      inputTokenAddress: 'token',
      depositTokenAddress: 'token',
      amount: '1',
      spenderAddress: 'spender',
    },
    steps: [{ id: 'deposit', kind: 'deposit' }],
  });
}

function makeHandle(task: ReturnType<typeof makeTask>): IDepositTaskHandle {
  return {
    getTask: () => task,
    run: jest.fn(),
    retry: jest.fn(),
    retryStatus: jest.fn(),
    cancel: jest.fn(),
    dispose: jest.fn(),
  };
}

function reserveDetached(
  ownerKey: string,
  state: ReturnType<typeof createDepositTaskState>,
) {
  const token = depositTaskRegistry.reserve(ownerKey, state);
  expect(token).toBeDefined();
  if (!token) return;
  const handle = {
    ...makeHandle(state.getTask()),
    taskState: state,
    getTask: state.getTask,
    subscribeRecovery: () => () => undefined,
    retryDetachedRecording: async () => undefined,
  };
  expect(
    depositTaskRegistry.retainRecordingHandle(ownerKey, token, handle),
  ).toBe(true);
  expect(depositTaskRegistry.detach(ownerKey, token, handle)).toBe(true);
  return token;
}

describe('useDepositTask', () => {
  beforeEach(() => {
    mockRecoveryAddress.mockReset().mockResolvedValue('owner');
    mockFinalStatus.mockReset().mockResolvedValue(undefined);
  });

  it('observes a safely cancelled task when a suspended form is revealed', async () => {
    let task = makeTask('hidden-cancel');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    const handle = { ...makeHandle(task), getTask: () => task };
    let current: ReturnType<typeof useDepositTask> | undefined;
    const never = new Promise<never>(() => undefined);
    const Block = ({ hidden }: { hidden: boolean }) => {
      if (hidden) throw never;
      return null;
    };
    const Form = () => {
      const state = useDepositTask(
        'hidden-cancel-scope',
        'hidden-cancel-owner',
      );
      useEffect(() => {
        current = state;
      }, [state]);
      return (
        <span data-testid="task-status">
          {state.task?.steps[0].status.type ?? 'none'}
        </span>
      );
    };
    const Harness = () => {
      const [hidden, setHidden] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setHidden(true)}>
            Hide
          </button>
          <button type="button" onClick={() => setHidden(false)}>
            Show
          </button>
          <Suspense fallback={<span>Hidden</span>}>
            <Form />
            <Block hidden={hidden} />
          </Suspense>
        </>
      );
    };
    const screen = render(<Harness />);
    await waitFor(() => expect(current).toBeDefined());
    act(() => {
      current?.onTaskReady(handle);
    });
    expect(screen.getByTestId('task-status').textContent).toBe('awaitingUser');
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.getByText('Hidden')).toBeTruthy();
    act(() => {
      task = reduceDepositTask(task, { ...event, type: 'cancel' });
      current?.onTaskChange(task);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByTestId('task-status').textContent).toBe('cancelled');
    screen.unmount();
  });

  it('releases an abandoned EtherFi setup on unmount', () => {
    const task = createDepositTask({
      taskId: 'etherfi-abandoned',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'approve', kind: 'approve' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'approve', attemptId: 'a' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'approval-tx' });
    state.dispatch({ ...event, type: 'confirmed' });
    state.dispatch({ ...event, type: 'verified' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
    };
    const ownerKey = 'etherfi-abandoned-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      view.result.current.onTaskReady(handle);
    });
    expect(depositTaskRegistry.find(ownerKey)).toBeDefined();
    view.unmount();
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
  });

  it('retains the reservation for an EtherFi transaction with an unknown outcome', () => {
    const task = makeTask('etherfi-unknown');
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'deposit', attemptId: 'a' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'deposit-tx' });
    state.dispatch({ ...event, type: 'cancel' });
    expect(state.getTask().steps[0].status.type).toBe('unknown');
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
    };
    const ownerKey = 'etherfi-unknown-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      view.result.current.onTaskReady(handle);
    });
    view.unmount();
    const entry = depositTaskRegistry.find(ownerKey);
    expect(entry?.state).toBe(state);
    if (entry) depositTaskRegistry.release(ownerKey, entry.token);
  });

  // A send closed with nothing sent has no result to wait for: it holds
  // nothing once its page is gone
  it.each([true, false])(
    'releases the reservation of a send closed with nothing sent on unmount (cancel on exit: %s)',
    (cancelOnExit) => {
      const task = makeTask('closed-unsent');
      const state = createDepositTaskState(task);
      const event = { taskId: task.taskId, stepId: 'deposit', attemptId: 'a' };
      state.dispatch({ ...event, type: 'start' });
      state.dispatch({ ...event, type: 'confirmationOpened' });
      state.dispatch({ ...event, type: 'sendStarted' });
      state.dispatch({ ...event, type: 'cancel' });
      expect(state.getTask().steps[0].status).toEqual({ type: 'cancelled' });
      const handle = {
        ...makeHandle(task),
        taskState: state,
        getTask: state.getTask,
      };
      const ownerKey = 'closed-unsent-owner';
      const view = renderHook(() =>
        useDepositTask('scope', ownerKey, null, cancelOnExit),
      );
      act(() => {
        view.result.current.onTaskReady(handle);
      });
      expect(depositTaskRegistry.find(ownerKey)).toBeDefined();
      view.unmount();
      expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    },
  );

  it('releases a successfully recorded deposit when the original account reopens', async () => {
    const baseTask = makeTask('recorded-after-exit');
    const task = {
      ...baseTask,
      identity: { ...baseTask.identity, provider: 'etherfi' },
    };
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'deposit', attemptId: 'a' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'tx' });
    state.dispatch({ ...event, type: 'handoff' });
    state.setRecording(Symbol('recorder'), event, {
      txid: 'tx',
      status: 'succeeded',
    });
    const ownerKey = 'recorded-after-exit-owner';
    const token = reserveDetached(ownerKey, state);
    expect(token).toBeDefined();
    const onFinished = jest.fn();
    const view = renderHook(() => useRetainedDepositTask(ownerKey, onFinished));
    await waitFor(() =>
      expect(depositTaskRegistry.find(ownerKey)).toBeUndefined(),
    );
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(view.result.current.status).toBe('none');
    view.unmount();
  });

  it('does not finish an EtherFi recording after the committed owner changes', async () => {
    const baseTask = makeTask('recorded-before-switch');
    const task = {
      ...baseTask,
      identity: { ...baseTask.identity, provider: 'etherfi' },
    };
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'deposit', attemptId: 'a' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'tx' });
    state.dispatch({ ...event, type: 'handoff' });
    state.setRecording(Symbol('recorder'), event, {
      txid: 'tx',
      status: 'succeeded',
    });
    const ownerKey = 'recording-owner-before-switch';
    const token = reserveDetached(ownerKey, state);
    expect(token).toBeDefined();
    let resolveAccount: (address: string) => void = () => undefined;
    mockRecoveryAddress.mockResolvedValueOnce('owner').mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAccount = resolve;
      }),
    );
    const onFinished = jest.fn();
    const view = renderHook(
      ({ owner }: { owner: string }) =>
        useRetainedDepositTask(owner, onFinished),
      {
        initialProps: { owner: ownerKey },
      },
    );
    await waitFor(() => expect(mockRecoveryAddress).toHaveBeenCalledTimes(2));
    view.rerender({ owner: 'different-owner' });
    await act(async () => resolveAccount('owner'));
    expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
    expect(onFinished).not.toHaveBeenCalled();
    view.unmount();
    if (token) depositTaskRegistry.release(ownerKey, token);
  });

  it('preserves recorded tasks for other providers', async () => {
    const task = makeTask('other-provider-recording');
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'deposit', attemptId: 'a' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'tx' });
    state.dispatch({ ...event, type: 'handoff' });
    state.setRecording(Symbol('recorder'), event, {
      txid: 'tx',
      status: 'succeeded',
    });
    const ownerKey = 'other-provider-recording-owner';
    const token = reserveDetached(ownerKey, state);
    expect(token).toBeDefined();
    const onFinished = jest.fn();
    const view = renderHook(() => useRetainedDepositTask(ownerKey, onFinished));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
    expect(onFinished).not.toHaveBeenCalled();
    view.unmount();
    if (token) depositTaskRegistry.release(ownerKey, token);
  });

  it('clears a cancelled EtherFi task after a completed setup step', () => {
    const task = createDepositTask({
      taskId: 'etherfi-cancelled',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'approve', kind: 'approve' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const state = createDepositTaskState(task);
    const approve = { taskId: task.taskId, stepId: 'approve', attemptId: 'a' };
    state.dispatch({ ...approve, type: 'start' });
    state.dispatch({ ...approve, type: 'confirmationOpened' });
    state.dispatch({ ...approve, type: 'sendStarted' });
    state.dispatch({ ...approve, type: 'submitted', txid: 'approval-tx' });
    state.dispatch({ ...approve, type: 'confirmed' });
    state.dispatch({ ...approve, type: 'verified' });
    const deposit = { taskId: task.taskId, stepId: 'deposit', attemptId: 'b' };
    state.dispatch({ ...deposit, type: 'start' });
    state.dispatch({ ...deposit, type: 'confirmationOpened' });
    state.dispatch({ ...deposit, type: 'cancel' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
    };
    const ownerKey = 'etherfi-cancelled-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      view.result.current.onTaskReady(handle);
    });
    act(() => {
      expect(view.result.current.clearTaskAfterCancel()).toBe(true);
    });
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    expect(view.result.current.task).toBeUndefined();
    view.unmount();
  });

  it('keeps the original reservation if a broadcast is observed during cancellation cleanup', () => {
    const task = makeTask('cancelled-dispose-broadcast');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'cancel' });
    let recoveryListener: (() => void) | undefined;
    const subscribeRecovery = jest.fn((listener: () => void) => {
      recoveryListener = listener;
      return () => {
        if (recoveryListener === listener) recoveryListener = undefined;
      };
    });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
      dispose: jest.fn(() => {
        recoveryListener = undefined;
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
      }),
      subscribeRecovery,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'cancelled-dispose-broadcast-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      expect(view.result.current.onTaskReady(handle)).toBe(true);
    });
    const original = depositTaskRegistry.find(ownerKey);
    act(() => {
      expect(view.result.current.clearTaskAfterCancel()).toBe(false);
    });
    expect(state.getTask().steps[0].status).toEqual({
      type: 'unknown',
      txid: 'late-tx',
      chainConfirmed: false,
    });
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(depositTaskRegistry.find(ownerKey)?.detached).toBe(true);
    expect(subscribeRecovery).toHaveBeenCalledTimes(1);
    // Another hash for the same send changes nothing; the first is the one
    // asked about
    act(() => {
      state.dispatch({
        ...event,
        type: 'lateBroadcastAccepted',
        txid: 'other-tx',
      });
      state.dispatch({ ...event, type: 'retryStatus' });
    });
    expect(view.result.current.task?.steps[0].status).toEqual({
      type: 'confirming',
      txid: 'late-tx',
    });
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('updates a detached blocker after returning from another owner with a handle', () => {
    const task = makeTask('cleanup-blocker-owner-a');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const oldHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: () => {
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
      },
    };
    const view = renderHook(
      ({ ownerKey }) => useDepositTask(ownerKey, ownerKey, null, false),
      { initialProps: { ownerKey: 'cleanup-owner-a' } },
    );
    act(() => {
      view.result.current.onTaskReady(oldHandle);
      expect(view.result.current.clearTaskBeforeAnySend(oldHandle)).toBe(false);
    });
    const original = depositTaskRegistry.find('cleanup-owner-a');
    view.rerender({ ownerKey: 'cleanup-owner-b' });
    const otherHandle = makeHandle(makeTask('other-owner-task'));
    act(() => {
      view.result.current.onTaskReady(otherHandle);
    });
    view.rerender({ ownerKey: 'cleanup-owner-a' });
    expect(view.result.current.task?.steps[0].status.type).toBe('unknown');
    act(() => {
      state.dispatch({ ...event, type: 'retryStatus' });
    });
    expect(view.result.current.task?.steps[0].status).toEqual({
      type: 'confirming',
      txid: 'late-tx',
    });
    view.unmount();
    if (original)
      depositTaskRegistry.release('cleanup-owner-a', original.token);
  });

  it('does not clear a new owner task registered during old task disposal', () => {
    let task = makeTask('old-owner-cancelled');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'cancel' });
    const nextHandle = makeHandle(makeTask('new-owner-task'));
    const view = renderHook(
      ({ ownerKey }) => useDepositTask('scope', ownerKey, null, true),
      { initialProps: { ownerKey: 'old-owner' } },
    );
    const oldHandle = {
      ...makeHandle(task),
      wasCancelled: () => true,
      dispose: () => {
        flushSync(() => view.rerender({ ownerKey: 'new-owner' }));
        view.result.current.onTaskReady(nextHandle);
      },
    };
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    act(() => {
      view.result.current.clearTaskAfterCancel();
    });
    expect(view.result.current.task?.taskId).toBe('new-owner-task');
    expect(view.result.current.getCurrentHandle()).toBe(nextHandle);
    view.unmount();
  });

  it('does not clear a replacement task through the old handle fallback', () => {
    const cancelledTask = (taskId: string) => {
      let task = makeTask(taskId);
      const event = { taskId, stepId: 'deposit', attemptId: 'attempt' };
      task = reduceDepositTask(task, { ...event, type: 'start' });
      return reduceDepositTask(task, { ...event, type: 'cancel' });
    };
    const nextHandle = makeHandle(cancelledTask('replacement-task'));
    const view = renderHook(() => useDepositTask('scope', 'owner', null, true));
    const oldHandle = {
      ...makeHandle(cancelledTask('old-task')),
      wasCancelled: () => true,
      dispose: () => view.result.current.onTaskReady(nextHandle),
    };
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    act(() => {
      expect(view.result.current.clearTaskAfterCancel(oldHandle)).toBe(true);
      expect(view.result.current.clearTaskBeforeAnySend(oldHandle)).toBe(false);
    });
    expect(view.result.current.task?.taskId).toBe('replacement-task');
    expect(view.result.current.getCurrentHandle()).toBe(nextHandle);
    expect(nextHandle.dispose).not.toHaveBeenCalled();
    view.unmount();
  });

  it('does not re-register the same disposed handle during cleanup', () => {
    let task = makeTask('disposed-self-registration');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'cancel' });
    const view = renderHook(() =>
      useDepositTask('scope', 'owner', null, false),
    );
    let disposed = false;
    let reentered: boolean | undefined;
    const handle = {
      ...makeHandle(task),
      isExecutionCurrent: () => !disposed,
      dispose: jest.fn(() => {
        if (disposed) return;
        disposed = true;
        reentered = view.result.current.onTaskReady(handle);
      }),
    };
    act(() => {
      expect(view.result.current.onTaskReady(handle)).toBe(true);
    });
    act(() => {
      expect(view.result.current.clearTaskBeforeAnySend(handle)).toBe(true);
    });
    expect(reentered).toBe(false);
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    expect(view.result.current.task).toBeUndefined();
    view.unmount();
  });

  it('rejects nested registration while replacing a task', () => {
    const view = renderHook(() => useDepositTask('scope', 'owner', null, true));
    const nested = makeHandle(makeTask('nested'));
    const replacement = makeHandle(makeTask('replacement'));
    let nestedAccepted: boolean | undefined;
    let disposing = false;
    const previous = {
      ...makeHandle(makeTask('previous')),
      dispose: jest.fn(() => {
        if (disposing) return;
        disposing = true;
        nestedAccepted = view.result.current.onTaskReady(nested);
      }),
    };
    act(() => {
      expect(view.result.current.onTaskReady(previous)).toBe(true);
    });
    act(() => {
      expect(view.result.current.onTaskReady(replacement)).toBe(true);
    });
    expect(nestedAccepted).toBe(false);
    expect(nested.dispose).toHaveBeenCalledTimes(1);
    expect(view.result.current.getCurrentHandle()).toBe(replacement);
    expect(view.result.current.task?.taskId).toBe('replacement');
    view.unmount();
  });

  it('releases a newly created empty reservation if its owner changes during registration', () => {
    const task = makeTask('registration-owner-change');
    const state = createDepositTaskState(task);
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'registration-owner-change-a';
    const view = renderHook(
      ({ owner }) => useDepositTask('scope', owner, null, true),
      { initialProps: { owner: ownerKey } },
    );
    const register = view.result.current.onTaskReady;
    let changed = false;
    const unsubscribe = depositTaskRegistry.subscribe(() => {
      if (!changed && depositTaskRegistry.find(ownerKey)) {
        changed = true;
        flushSync(() =>
          view.rerender({ owner: 'registration-owner-change-b' }),
        );
      }
    });
    act(() => {
      expect(register(handle)).toBe(false);
    });
    expect(changed).toBe(true);
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    unsubscribe();
    view.unmount();
    const leaked = depositTaskRegistry.find(ownerKey);
    if (leaked) depositTaskRegistry.release(ownerKey, leaked.token);
  });

  it('rolls back registration when the execution capability expires during notification', () => {
    const task = makeTask('registration-capability-expired');
    const state = createDepositTaskState(task);
    let current = true;
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      isExecutionCurrent: () => current,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'registration-capability-expired-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const unsubscribe = depositTaskRegistry.subscribe(() => {
      if (depositTaskRegistry.find(ownerKey)) current = false;
    });
    act(() => {
      expect(view.result.current.onTaskReady(handle)).toBe(false);
    });
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    unsubscribe();
    view.unmount();
    const leaked = depositTaskRegistry.find(ownerKey);
    if (leaked) depositTaskRegistry.release(ownerKey, leaked.token);
  });

  it('retains a newly registered reservation if disposal reveals a broadcast after owner change', () => {
    const task = makeTask('registration-owner-change-broadcast');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: jest.fn(() => {
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
      }),
    };
    const ownerKey = 'registration-owner-change-broadcast-a';
    const view = renderHook(
      ({ owner }) => useDepositTask('scope', owner, null, true),
      { initialProps: { owner: ownerKey } },
    );
    const register = view.result.current.onTaskReady;
    let changed = false;
    const unsubscribe = depositTaskRegistry.subscribe(() => {
      if (!changed && depositTaskRegistry.find(ownerKey)) {
        changed = true;
        flushSync(() =>
          view.rerender({ owner: 'registration-owner-change-broadcast-b' }),
        );
      }
    });
    act(() => expect(register(handle)).toBe(false));
    const retained = depositTaskRegistry.find(ownerKey);
    expect(retained?.state).toBe(state);
    expect(retained?.detached).toBe(true);
    expect(state.getTask().steps[0].status.type).toBe('unknown');
    expect(view.result.current.task).toBeUndefined();
    unsubscribe();
    view.unmount();
    if (retained) depositTaskRegistry.release(ownerKey, retained.token);
  });

  it('keeps a detached terminal task visible when owner changes during reattachment', () => {
    const task = makeTask('detached-terminal-owner-change');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'submitted', txid: 'tx' });
    const ownerKey = 'detached-terminal-owner-a';
    const view = renderHook(
      ({ owner }) => useDepositTask(owner, owner, null, false),
      { initialProps: { owner: ownerKey } },
    );
    let switched = false;
    const previous = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: () => {
        if (switched) return;
        switched = true;
        flushSync(() => view.rerender({ owner: 'detached-terminal-owner-b' }));
      },
    };
    act(() => {
      expect(view.result.current.onTaskReady(previous)).toBe(true);
    });
    const original = depositTaskRegistry.find(ownerKey);
    view.rerender({ owner: 'detached-terminal-owner-b' });
    state.dispatch({ ...event, type: 'chainFailed' });
    view.rerender({ owner: ownerKey });
    const replacement = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    act(() => {
      expect(view.result.current.onTaskReady(replacement)).toBe(false);
    });
    expect(switched).toBe(true);
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.detached).toBe(true);
    view.rerender({ owner: ownerKey });
    expect(view.result.current.task?.steps[0].status).toEqual({
      type: 'failed',
      stage: 'onChain',
      txid: 'tx',
    });
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('does not release a task taken over by another hook when the old hook unmounts', () => {
    const task = makeTask('unmount-after-takeover');
    const state = createDepositTaskState(task);
    const ownerKey = 'unmount-after-takeover-owner';
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    });
    const first = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const second = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const firstHandle = makeRecoveryHandle();
    const secondHandle = makeRecoveryHandle();
    act(() => expect(first.result.current.onTaskReady(firstHandle)).toBe(true));
    const entry = depositTaskRegistry.find(ownerKey);
    expect(entry).toBeDefined();
    if (!entry) return;
    act(() =>
      expect(
        depositTaskRegistry.detach(ownerKey, entry.token, firstHandle),
      ).toBe(true),
    );
    act(() =>
      expect(second.result.current.onTaskReady(secondHandle)).toBe(true),
    );
    expect(entry.recordingHandle).toBe(secondHandle);
    first.unmount();
    expect(depositTaskRegistry.find(ownerKey)).toBe(entry);
    expect(second.result.current.getCurrentHandle()).toBe(secondHandle);
    second.unmount();
    const remaining = depositTaskRegistry.find(ownerKey);
    if (remaining) depositTaskRegistry.release(ownerKey, remaining.token);
  });

  it('does not finish a retained recording after another hook takes it over', async () => {
    let task = makeTask('finish-after-takeover');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const state = createDepositTaskState(task);
    const ownerKey = 'finish-after-takeover-owner';
    const token = reserveDetached(ownerKey, state);
    expect(token).toBeDefined();
    let resolveAddress: (address: string) => void = () => undefined;
    mockRecoveryAddress.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAddress = resolve;
      }),
    );
    const first = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const second = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    let finishing: Promise<boolean> = Promise.resolve(false);
    act(() => {
      finishing = first.result.current.finishRecordingTask(task.taskId, 'tx');
    });
    act(() => expect(second.result.current.onTaskReady(handle)).toBe(true));
    await act(async () => resolveAddress('owner'));
    expect(await finishing).toBe(false);
    expect(depositTaskRegistry.find(ownerKey)?.recordingHandle).toBe(handle);
    first.unmount();
    second.unmount();
    const remaining = depositTaskRegistry.find(ownerKey);
    if (remaining) depositTaskRegistry.release(ownerKey, remaining.token);
  });

  it('does not report recording cleanup success if another hook takes it over during disposal', () => {
    let task = makeTask('clear-after-takeover');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const state = createDepositTaskState(task);
    const ownerKey = 'clear-after-takeover-owner';
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    });
    const first = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const second = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const replacement = makeRecoveryHandle();
    const oldHandle = {
      ...makeRecoveryHandle(),
      dispose: jest.fn(() => {
        const entry = depositTaskRegistry.find(ownerKey);
        if (!entry) return;
        depositTaskRegistry.detach(ownerKey, entry.token, oldHandle);
        second.result.current.onTaskReady(replacement);
      }),
    };
    act(() => expect(first.result.current.onTaskReady(oldHandle)).toBe(true));
    act(() =>
      expect(first.result.current.clearRecordingTask(task.taskId, 'tx')).toBe(
        false,
      ),
    );
    expect(depositTaskRegistry.find(ownerKey)?.recordingHandle).toBe(
      replacement,
    );
    expect(second.result.current.getCurrentHandle()).toBe(replacement);
    first.unmount();
    second.unmount();
    const remaining = depositTaskRegistry.find(ownerKey);
    if (remaining) depositTaskRegistry.release(ownerKey, remaining.token);
  });

  it('does not retry a retained recording after another hook takes it over', async () => {
    let task = makeTask('retry-after-takeover');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'failed' } };
    const state = createDepositTaskState(task);
    const ownerKey = 'retry-after-takeover-owner';
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: jest.fn(async () => undefined),
    });
    const oldHandle = makeRecoveryHandle();
    const token = depositTaskRegistry.reserve(ownerKey, state);
    expect(token).toBeDefined();
    if (!token) return;
    expect(
      depositTaskRegistry.retainRecordingHandle(ownerKey, token, oldHandle),
    ).toBe(true);
    expect(depositTaskRegistry.detach(ownerKey, token, oldHandle)).toBe(true);
    let resolveAddress: (address: string) => void = () => undefined;
    mockRecoveryAddress.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAddress = resolve;
      }),
    );
    const first = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const second = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const retry = first.result.current.getRecordingHandle();
    expect(retry).toBeDefined();
    if (!retry) return;
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => {
      pending = retry.retryRecording();
    });
    const replacement = makeRecoveryHandle();
    act(() =>
      expect(second.result.current.onTaskReady(replacement)).toBe(true),
    );
    await act(async () => resolveAddress('owner'));
    expect(await pending).toBe(false);
    expect(oldHandle.retryDetachedRecording).not.toHaveBeenCalled();
    expect(depositTaskRegistry.find(ownerKey)?.recordingHandle).toBe(
      replacement,
    );
    first.unmount();
    second.unmount();
    const remaining = depositTaskRegistry.find(ownerKey);
    if (remaining) depositTaskRegistry.release(ownerKey, remaining.token);
  });

  it('does not overwrite another hook that takes the same state during reservation notification', () => {
    const task = makeTask('concurrent-registration');
    const state = createDepositTaskState(task);
    const ownerKey = 'concurrent-registration-owner';
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    });
    const first = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const second = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const firstHandle = makeRecoveryHandle();
    const secondHandle = makeRecoveryHandle();
    let acceptedSecond: boolean | undefined;
    let entering = false;
    const unsubscribe = depositTaskRegistry.subscribe(() => {
      if (!entering && depositTaskRegistry.find(ownerKey)) {
        entering = true;
        acceptedSecond = second.result.current.onTaskReady(secondHandle);
      }
    });
    act(() => {
      expect(first.result.current.onTaskReady(firstHandle)).toBe(false);
    });
    expect(acceptedSecond).toBe(true);
    expect(firstHandle.dispose).toHaveBeenCalledTimes(1);
    expect(first.result.current.getCurrentHandle()).toBeUndefined();
    expect(second.result.current.getCurrentHandle()).toBe(secondHandle);
    expect(depositTaskRegistry.find(ownerKey)?.recordingHandle).toBe(
      secondHandle,
    );
    unsubscribe();
    first.unmount();
    second.unmount();
    const entry = depositTaskRegistry.find(ownerKey);
    if (entry) depositTaskRegistry.release(ownerKey, entry.token);
  });

  it('does not expose a handle after its reservation is detached or taken over', () => {
    const task = makeTask('lost-reservation-ownership');
    const state = createDepositTaskState(task);
    const ownerKey = 'lost-reservation-ownership-owner';
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    });
    const handle = makeRecoveryHandle();
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      expect(view.result.current.onTaskReady(handle)).toBe(true);
    });
    const entry = depositTaskRegistry.find(ownerKey);
    expect(entry).toBeDefined();
    if (!entry) return;
    expect(view.result.current.getCurrentHandle()).toBe(handle);
    act(() => {
      expect(depositTaskRegistry.detach(ownerKey, entry.token, handle)).toBe(
        true,
      );
    });
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    view.unmount();
    depositTaskRegistry.release(ownerKey, entry.token);
  });

  it('retains a newly uncertain previous task and rejects a different replacement', () => {
    const task = makeTask('replaced-late-broadcast');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const ownerKey = 'replaced-late-broadcast-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const nested = makeHandle(makeTask('nested-replacement'));
    const replacementState = createDepositTaskState(
      makeTask('other-replacement'),
    );
    const replacement = {
      ...makeHandle(replacementState.getTask()),
      taskState: replacementState,
    };
    let nestedAccepted: boolean | undefined;
    let disposing = false;
    const previous = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: jest.fn(() => {
        if (disposing) return;
        disposing = true;
        nestedAccepted = view.result.current.onTaskReady(nested);
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
      }),
    };
    act(() => {
      expect(view.result.current.onTaskReady(previous)).toBe(true);
    });
    const original = depositTaskRegistry.find(ownerKey);
    act(() => {
      expect(view.result.current.onTaskReady(replacement)).toBe(false);
    });
    expect(nestedAccepted).toBe(false);
    expect(nested.dispose).toHaveBeenCalledTimes(1);
    expect(replacement.dispose).toHaveBeenCalledTimes(1);
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.detached).toBe(true);
    expect(view.result.current.task?.steps[0].status).toEqual({
      type: 'unknown',
      chainConfirmed: false,
      txid: 'late-tx',
    });
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('keeps the same reservation token when a replacement takes over the same state', () => {
    const task = makeTask('same-state-handoff');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const ownerKey = 'same-state-handoff-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const makeRecoveryHandle = () => ({
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    });
    const previous = makeRecoveryHandle();
    const replacement = makeRecoveryHandle();
    act(() => expect(view.result.current.onTaskReady(previous)).toBe(true));
    const original = depositTaskRegistry.find(ownerKey);
    act(() => expect(view.result.current.onTaskReady(replacement)).toBe(true));
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.recordingHandle).toBe(replacement);
    expect(view.result.current.getCurrentHandle()).toBe(replacement);
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('keeps the reservation when a non-EtherFi task reattaches during cleanup', () => {
    const task = makeTask('non-etherfi-replacement');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const nextHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'non-etherfi-replacement-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, false),
    );
    const oldHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: () => view.result.current.onTaskReady(nextHandle),
    };
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    const original = depositTaskRegistry.find(ownerKey);
    act(() => {
      expect(view.result.current.clearTaskBeforeAnySend(oldHandle)).toBe(false);
    });
    expect(view.result.current.getCurrentHandle()).toBe(nextHandle);
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.recordingHandle).toBe(nextHandle);
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('does not replace a newly registered handle with an old detached blocker', () => {
    const task = makeTask('same-state-replacement');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const nextHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'same-state-replacement-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const oldHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: () => {
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
        view.result.current.onTaskReady(nextHandle);
      },
    };
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    const original = depositTaskRegistry.find(ownerKey);
    act(() =>
      expect(view.result.current.clearTaskAfterCancel(oldHandle)).toBe(false),
    );
    expect(view.result.current.getCurrentHandle()).toBe(nextHandle);
    expect(view.result.current.task?.steps[0].status.type).toBe('unknown');
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.recordingHandle).toBe(nextHandle);
    expect(original?.detached).toBe(false);
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('does not install an old blocker if detaching synchronously reattaches the same state', () => {
    const task = makeTask('reattached-during-notification');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'cancel' });
    const nextHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'reattached-during-notification-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    const oldHandle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
      dispose: jest.fn(() => {
        state.dispatch({
          ...event,
          type: 'lateBroadcastAccepted',
          txid: 'late-tx',
        });
      }),
    };
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    const original = depositTaskRegistry.find(ownerKey);
    let reattached = false;
    const unsubscribe = depositTaskRegistry.subscribe(() => {
      if (!reattached && depositTaskRegistry.find(ownerKey)?.detached) {
        reattached = true;
        view.result.current.onTaskReady(nextHandle);
      }
    });
    act(() =>
      expect(view.result.current.clearTaskAfterCancel(oldHandle)).toBe(false),
    );
    expect(reattached).toBe(true);
    expect(view.result.current.getCurrentHandle()).toBe(nextHandle);
    expect(view.result.current.task?.steps[0].status.type).toBe('unknown');
    expect(original?.recordingHandle).toBe(nextHandle);
    expect(original?.detached).toBe(false);
    const thirdHandle = { ...nextHandle, dispose: jest.fn() };
    act(() => expect(view.result.current.onTaskReady(thirdHandle)).toBe(true));
    expect(oldHandle.dispose).toHaveBeenCalledTimes(1);
    expect(view.result.current.getCurrentHandle()).toBe(thirdHandle);
    unsubscribe();
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('retains the real controller state when its cancelled attempt reports a broadcast during disposal', async () => {
    const task = makeTask('real-cancelled-dispose-broadcast');
    const state = createDepositTaskState(task);
    const ownerKey = 'real-cancelled-dispose-broadcast-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    let reportLate: (txid: string) => boolean = () => false;
    let acceptedLate = false;
    await act(async () => {
      await runDepositTask({
        task,
        taskState: state,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: undefined }),
          confirm: async ({ onLateBroadcastAccepted }) => {
            reportLate = onLateBroadcastAccepted;
            return { type: 'cancelled' };
          },
          waitForFinalStatus: async () => 'unknown',
          verify: async () => false,
        },
        signal: new AbortController().signal,
        isCurrent: () => true,
        onTaskReady: (handle) =>
          view.result.current.onTaskReady({
            ...handle,
            dispose: () => {
              handle.dispose();
              acceptedLate = reportLate('late-tx');
            },
          }),
        onTaskChange: (next) => view.result.current.onTaskChange(next),
        formatMessage: (id) => id,
      });
    });
    expect(state.getTask().steps[0].status.type).toBe('cancelled');
    const original = depositTaskRegistry.find(ownerKey);
    act(() => {
      expect(view.result.current.clearTaskAfterCancel()).toBe(false);
    });
    expect(acceptedLate).toBe(true);
    expect(state.getTask().steps[0].status).toEqual({
      type: 'unknown',
      txid: 'late-tx',
      chainConfirmed: false,
    });
    expect(depositTaskRegistry.find(ownerKey)).toBe(original);
    expect(original?.detached).toBe(true);
    view.unmount();
    if (original) depositTaskRegistry.release(ownerKey, original.token);
  });

  it('releases the cancelled EtherFi deposit and preserves the confirmed wrap receipt', () => {
    const task = createDepositTask({
      taskId: 'etherfi-cancelled-after-wrap',
      identity: { ...makeTask('identity').identity, provider: 'etherfi' },
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const state = createDepositTaskState(task);
    const wrap = { taskId: task.taskId, stepId: 'wrap', attemptId: 'a' };
    state.dispatch({ ...wrap, type: 'start' });
    state.dispatch({ ...wrap, type: 'confirmationOpened' });
    state.dispatch({ ...wrap, type: 'sendStarted' });
    state.dispatch({ ...wrap, type: 'submitted', txid: 'wrap-tx' });
    state.dispatch({ ...wrap, type: 'confirmed' });
    state.dispatch({ ...wrap, type: 'verified' });
    const deposit = { taskId: task.taskId, stepId: 'deposit', attemptId: 'b' };
    state.dispatch({ ...deposit, type: 'start' });
    state.dispatch({ ...deposit, type: 'confirmationOpened' });
    state.dispatch({ ...deposit, type: 'cancel' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
    };
    const ownerKey = 'etherfi-cancelled-after-wrap-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      view.result.current.onTaskReady(handle);
    });
    act(() => {
      expect(view.result.current.clearTaskAfterCancel(handle)).toBe(true);
    });
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    expect(state.getTask().steps[0].status).toEqual({
      type: 'succeeded',
      txid: 'wrap-tx',
    });
    expect(state.getTask().steps[1].status.type).toBe('cancelled');
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    view.unmount();
  });

  it('reopens the form after a confirmed wrap and cancelled deposit without replaying either transaction', () => {
    const task = createDepositTask({
      taskId: 'etherfi-wrap-reopen',
      identity: { ...makeTask('identity').identity, provider: 'etherfi' },
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const state = createDepositTaskState(task);
    const wrap = { taskId: task.taskId, stepId: 'wrap', attemptId: 'a' };
    state.dispatch({ ...wrap, type: 'start' });
    state.dispatch({ ...wrap, type: 'confirmationOpened' });
    state.dispatch({ ...wrap, type: 'sendStarted' });
    state.dispatch({ ...wrap, type: 'submitted', txid: 'wrap-tx' });
    state.dispatch({ ...wrap, type: 'confirmed' });
    state.dispatch({ ...wrap, type: 'verified' });
    const deposit = { taskId: task.taskId, stepId: 'deposit', attemptId: 'b' };
    state.dispatch({ ...deposit, type: 'start' });
    state.dispatch({ ...deposit, type: 'confirmationOpened' });
    state.dispatch({ ...deposit, type: 'cancel' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      wasCancelled: () => true,
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: async () => undefined,
    };
    const ownerKey = 'etherfi-wrap-reopen-owner';
    const view = renderHook(() =>
      useDepositTask('scope', ownerKey, null, true),
    );
    act(() => {
      view.result.current.onTaskReady(handle);
    });
    expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
    view.unmount();
    expect(depositTaskRegistry.find(ownerKey)).toBeUndefined();
    const reopened = renderHook(() => useRetainedDepositTask(ownerKey));
    expect(reopened.result.current.status).toBe('none');
    expect(state.getTask().steps[0].status).toEqual({
      type: 'succeeded',
      txid: 'wrap-tx',
    });
    expect(state.getTask().steps[1].status.type).toBe('cancelled');
    expect(handle.run).not.toHaveBeenCalled();
    expect(handle.retry).not.toHaveBeenCalled();
    reopened.unmount();
  });

  it('records a late deposit submission without changing a different account task', async () => {
    const baseTask = makeTask('cancelled-late-deposit');
    const task = {
      ...baseTask,
      identity: { ...baseTask.identity, provider: 'etherfi' },
    };
    const state = createDepositTaskState(task);
    const saveOrder = jest.fn(async () => undefined);
    const recording = createDepositRecording({
      isCurrent: () => true,
      onError: jest.fn(),
    });
    let publishLateSubmission: (() => Promise<void>) | undefined;
    let executionCurrent = true;
    const first = renderHook(() =>
      useDepositTask('scope', 'late-recording-owner', null, true),
    );
    let run: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      run = runDepositTask({
        task,
        taskState: state,
        recording,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: undefined }),
          confirm: async ({
            taskId,
            step,
            attemptId,
            onBeforeSend,
            onSubmitted,
            signal,
          }) => {
            onBeforeSend();
            publishLateSubmission = async () => {
              if (onSubmitted('late-deposit-tx')) {
                await recording.start(
                  'late-deposit-tx',
                  saveOrder,
                  () => undefined,
                  {
                    taskId,
                    stepId: step.id,
                    attemptId,
                  },
                );
              }
            };
            return new Promise((resolve) => {
              signal.addEventListener(
                'abort',
                () => resolve({ type: 'cancelled' }),
                {
                  once: true,
                },
              );
            });
          },
          waitForFinalStatus: async () => 'unknown',
          verify: async () => false,
        },
        signal: new AbortController().signal,
        isCurrent: () => executionCurrent,
        onTaskReady: first.result.current.onTaskReady,
        onTaskChange: first.result.current.onTaskChange,
        formatMessage: (id) => id,
      });
      await Promise.resolve();
    });
    expect(publishLateSubmission).toBeDefined();
    executionCurrent = false;
    first.unmount();
    await run;
    // Closed with nothing sent, as far as it knew: it holds nothing
    expect(depositTaskRegistry.find('late-recording-owner')).toBeUndefined();
    const second = renderHook(() =>
      useDepositTask('scope', 'late-recording-other-owner', null, true),
    );
    const originalNewTask = makeTask('next-deposit');
    const newTask = {
      ...originalNewTask,
      identity: {
        ...originalNewTask.identity,
        accountId: 'other',
        accountAddress: 'other',
      },
    };
    const newHandle = {
      ...makeHandle(newTask),
      taskState: createDepositTaskState(newTask),
    };
    act(() => {
      expect(second.result.current.onTaskReady(newHandle)).toBe(true);
    });
    await act(async () => publishLateSubmission?.());
    expect(saveOrder).toHaveBeenCalledTimes(1);
    expect(state.getTask().recording?.txid).toBe('late-deposit-tx');
    expect(second.result.current.task?.taskId).toBe(newTask.taskId);
    expect(depositTaskRegistry.find('late-recording-other-owner')?.state).toBe(
      newHandle.taskState,
    );
    // The hash that arrived late is on record, and still holds nothing
    expect(depositTaskRegistry.find('late-recording-owner')).toBeUndefined();
    second.unmount();
    const newEntry = depositTaskRegistry.find('late-recording-other-owner');
    if (newEntry)
      depositTaskRegistry.release('late-recording-other-owner', newEntry.token);
  });

  it('only dismisses an uncertain remote recording after explicit action and a final transaction status', async () => {
    let task = makeTask('remote-unknown');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'remoteUnknown' } };
    const handle = {
      ...makeHandle(task),
      taskState: createDepositTaskState(task),
    };
    const { result, unmount } = renderHook(() =>
      useDepositTask('remote-unknown-scope', 'remote-unknown-owner'),
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    await act(async () => {
      expect(await result.current.finishRecordingTask(task.taskId, 'tx')).toBe(
        false,
      );
      expect(
        await result.current.finishRecordingTask(
          task.taskId,
          'tx',
          undefined,
          true,
        ),
      ).toBe(false);
    });
    expect(depositTaskRegistry.find('remote-unknown-owner')).toBeDefined();
    mockFinalStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    await act(async () => {
      expect(
        await result.current.finishRecordingTask(
          task.taskId,
          'tx',
          undefined,
          true,
        ),
      ).toBe(true);
    });
    expect(mockFinalStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account',
        networkId: 'network',
        txid: 'tx',
        maxAttempts: 1,
      }),
    );
    expect(depositTaskRegistry.find('remote-unknown-owner')).toBeUndefined();
    unmount();
  });

  it('keeps an uncertain recording when the account changes during the final status query', async () => {
    let task = makeTask('remote-unknown-switch');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'remoteUnknown' } };
    const handle = {
      ...makeHandle(task),
      taskState: createDepositTaskState(task),
    };
    const ownerKey = 'remote-unknown-switch-owner';
    const { result, unmount } = renderHook(() =>
      useDepositTask('scope', ownerKey),
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    let resolveStatus: (status: EOnChainHistoryTxStatus) => void = () =>
      undefined;
    mockFinalStatus.mockReturnValue(
      new Promise((resolve) => {
        resolveStatus = resolve;
      }),
    );
    let finished: Promise<boolean> = Promise.resolve(true);
    await act(async () => {
      finished = result.current.finishRecordingTask(
        task.taskId,
        'tx',
        undefined,
        true,
      );
      await Promise.resolve();
    });
    mockRecoveryAddress.mockResolvedValue('other-owner');
    await act(async () => {
      resolveStatus(EOnChainHistoryTxStatus.Success);
      expect(await finished).toBe(false);
    });
    expect(depositTaskRegistry.find(ownerKey)).toBeDefined();
    unmount();
    const entry = depositTaskRegistry.find(ownerKey);
    if (entry) depositTaskRegistry.release(ownerKey, entry.token);
  });

  it('preserves a wrapped task across unmount without running the old handle', async () => {
    let task = createDepositTask({
      taskId: 'remount-wrap',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'approve', kind: 'approve' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const event = { taskId: task.taskId, stepId: 'wrap', attemptId: 'wrap-1' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...event,
      type: 'submitted',
      txid: 'wrap-tx',
    });
    task = reduceDepositTask(task, { ...event, type: 'confirmed' });
    task = reduceDepositTask(task, { ...event, type: 'verified' });
    const taskState = createDepositTaskState(task);
    const handle = { ...makeHandle(task), taskState };
    const first = renderHook(() =>
      useDepositTask('scope-remount', 'owner-remount'),
    );
    act(() => {
      first.result.current.onTaskReady(handle);
    });
    expect(first.result.current.task?.taskId).toBe(task.taskId);
    first.unmount();
    const second = renderHook(() =>
      useDepositTask('scope-remount', 'owner-remount'),
    );
    await waitFor(() =>
      expect(second.result.current.task?.taskId).toBe(task.taskId),
    );
    expect(second.result.current.task?.steps[0].status).toEqual({
      type: 'succeeded',
      txid: 'wrap-tx',
    });
    expect(handle.dispose).toHaveBeenCalledTimes(1);
    expect(handle.run).not.toHaveBeenCalled();
    expect(handle.retry).not.toHaveBeenCalled();
    second.unmount();
    const reservation = depositTaskRegistry.find('owner-remount');
    if (reservation) {
      depositTaskRegistry.release('owner-remount', reservation.token);
    }
  });

  it('preserves an approved direct deposit across unmount', async () => {
    const task = createDepositTask({
      taskId: 'remount-approved',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'approve', kind: 'approve' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const taskState = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'approve',
      attemptId: 'approval-1',
    };
    taskState.dispatch({ ...event, type: 'start' });
    taskState.dispatch({ ...event, type: 'confirmationOpened' });
    taskState.dispatch({ ...event, type: 'sendStarted' });
    taskState.dispatch({ ...event, type: 'submitted', txid: 'approval-tx' });
    taskState.dispatch({ ...event, type: 'confirmed' });
    taskState.dispatch({ ...event, type: 'verified' });
    const handle = { ...makeHandle(taskState.getTask()), taskState };
    const first = renderHook(() =>
      useDepositTask('scope-approved', 'owner-approved'),
    );
    act(() => {
      first.result.current.onTaskReady(handle);
    });
    first.unmount();
    const second = renderHook(() =>
      useDepositTask('scope-approved', 'owner-approved'),
    );
    await waitFor(() =>
      expect(second.result.current.task?.taskId).toBe(task.taskId),
    );
    expect(second.result.current.task?.steps[0].status).toEqual({
      type: 'succeeded',
      txid: 'approval-tx',
    });
    second.unmount();
    const reservation = depositTaskRegistry.find('owner-approved');
    if (reservation)
      depositTaskRegistry.release('owner-approved', reservation.token);
  });

  it('reports a conflicting reservation instead of silently ignoring a new task', () => {
    const firstState = createDepositTaskState(makeTask('first-reservation'));
    const secondState = createDepositTaskState(makeTask('second-reservation'));
    const firstHandle = {
      ...makeHandle(firstState.getTask()),
      taskState: firstState,
    };
    const secondHandle = {
      ...makeHandle(secondState.getTask()),
      taskState: secondState,
    };
    const first = renderHook(() =>
      useDepositTask('scope-conflict-1', 'owner-conflict-1'),
    );
    const second = renderHook(() =>
      useDepositTask('scope-conflict-2', 'owner-conflict-2'),
    );
    act(() => {
      first.result.current.onTaskReady(firstHandle);
    });
    expect(() =>
      act(() => second.result.current.onTaskReady(secondHandle)),
    ).toThrow('Another deposit task is still pending');
    expect(secondHandle.dispose).toHaveBeenCalled();
    first.unmount();
    second.unmount();
  });

  it('rebinds the same retained state after a scope change', () => {
    let task = createDepositTask({
      taskId: 'reattach-scope',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const event = { taskId: task.taskId, stepId: 'wrap', attemptId: 'wrap-1' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...event,
      type: 'submitted',
      txid: 'wrap-tx',
    });
    task = reduceDepositTask(task, { ...event, type: 'confirmed' });
    task = reduceDepositTask(task, { ...event, type: 'verified' });
    const taskState = createDepositTaskState(task);
    const oldHandle = { ...makeHandle(task), taskState };
    const newHandle = { ...makeHandle(task), taskState };
    const view = renderHook(
      ({ scope }) => useDepositTask(scope, 'owner-reattach'),
      {
        initialProps: { scope: 'before' },
      },
    );
    act(() => {
      view.result.current.onTaskReady(oldHandle);
    });
    view.rerender({ scope: 'after' });
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    act(() => {
      expect(view.result.current.onTaskReady(newHandle)).toBe(true);
    });
    expect(oldHandle.dispose).toHaveBeenCalledTimes(1);
    expect(view.result.current.getCurrentHandle()).toBe(newHandle);
    view.unmount();
    const reservation = depositTaskRegistry.find('owner-reattach');
    if (reservation)
      depositTaskRegistry.release('owner-reattach', reservation.token);
  });

  it('holds nothing for a send in flight once its page unmounts, also when its hash arrives later', async () => {
    const task = createDepositTask({
      taskId: 'late-after-unmount',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const state = createDepositTaskState(task);
    const event = { taskId: task.taskId, stepId: 'wrap', attemptId: 'wrap-1' };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    const handle = {
      ...makeHandle(task),
      taskState: state,
      getTask: state.getTask,
      dispose: jest.fn(() => {
        state.dispatch({ ...event, type: 'cancel' });
      }),
    };
    const first = renderHook(() => useDepositTask('late-scope', 'late-owner'));
    act(() => {
      first.result.current.onTaskReady(handle);
    });
    first.unmount();
    expect(depositTaskRegistry.find('late-owner')).toBeUndefined();
    state.dispatch({
      ...event,
      type: 'lateBroadcastAccepted',
      txid: 'late-wrap-tx',
    });
    expect(state.getTask().steps[0].status).toEqual({
      type: 'unknown',
      txid: 'late-wrap-tx',
      chainConfirmed: false,
    });
    const second = renderHook(() => useDepositTask('late-scope', 'late-owner'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(second.result.current.task).toBeUndefined();
    expect(handle.run).not.toHaveBeenCalled();
    second.unmount();
  });

  it('finishes an already recorded deposit after unmount and rechecks its account', async () => {
    let task = makeTask('remount-recorded');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'deposit-1',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...event,
      type: 'submitted',
      txid: 'deposit-tx',
    });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'deposit-tx', status: 'succeeded' } };
    const taskState = createDepositTaskState(task);
    const handle = { ...makeHandle(task), taskState };
    const first = renderHook(() =>
      useDepositTask('scope-recorded', 'owner-recorded'),
    );
    act(() => {
      first.result.current.onTaskReady(handle);
    });
    first.unmount();
    const second = renderHook(() =>
      useDepositTask('scope-recorded', 'owner-recorded'),
    );
    await waitFor(() =>
      expect(second.result.current.task?.taskId).toBe(task.taskId),
    );
    mockRecoveryAddress.mockResolvedValueOnce('other-owner');
    let finished = false;
    await act(async () => {
      finished = await second.result.current.finishRecordingTask(
        task.taskId,
        'deposit-tx',
      );
    });
    expect(finished).toBe(false);
    await act(async () => {
      finished = await second.result.current.finishRecordingTask(
        task.taskId,
        'deposit-tx',
      );
    });
    expect(finished).toBe(true);
    expect(depositTaskRegistry.find('owner-recorded')).toBeUndefined();
    second.unmount();
  });

  it('retries a failed order recording after the page unmounts and remounts', async () => {
    const task = makeTask('remount-failed-recording');
    const taskState = createDepositTaskState(task);
    const save = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error('Local order storage failed'))
      .mockRejectedValueOnce(new Error('Local order storage still unavailable'))
      .mockResolvedValueOnce(undefined);
    const recording = createDepositRecording({
      isCurrent: () => true,
      onError: jest.fn(),
    });
    const first = renderHook(() =>
      useDepositTask('scope-failed-recording', 'owner-failed-recording'),
    );
    await act(async () => {
      await runDepositTask({
        task,
        taskState,
        recording,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: undefined }),
          confirm: async ({
            taskId,
            step,
            attemptId,
            onBeforeSend,
            onSubmitted,
          }) => {
            onBeforeSend();
            if (onSubmitted('deposit-tx')) {
              await recording.start('deposit-tx', save, () => undefined, {
                taskId,
                stepId: step.id,
                attemptId,
              });
            }
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'unknown',
          verify: async () => false,
        },
        signal: new AbortController().signal,
        isCurrent: () => true,
        onTaskReady: first.result.current.onTaskReady,
        onTaskChange: first.result.current.onTaskChange,
        formatMessage: (id) => id,
      });
    });
    expect(taskState.getTask().recording?.status).toBe('failed');
    first.unmount();
    const second = renderHook(() =>
      useDepositTask('scope-failed-recording', 'owner-failed-recording'),
    );
    await waitFor(() =>
      expect(second.result.current.task?.recording?.status).toBe('failed'),
    );
    const handle = second.result.current.getRecordingHandle();
    expect(handle).toBeDefined();
    mockRecoveryAddress.mockResolvedValueOnce('other-owner');
    await act(async () => {
      expect(await handle?.retryRecording()).toBe(false);
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      await expect(handle?.retryRecording()).rejects.toThrow(
        'Local order storage still unavailable',
      );
    });
    expect(taskState.getTask().recording?.status).toBe('failed');
    await act(async () => {
      await handle?.retryRecording();
    });
    expect(save).toHaveBeenCalledTimes(3);
    expect(taskState.getTask().recording?.status).toBe('succeeded');
    await act(async () => {
      expect(
        await second.result.current.finishRecordingTask(
          task.taskId,
          'deposit-tx',
        ),
      ).toBe(true);
    });
    expect(depositTaskRegistry.find('owner-failed-recording')).toBeUndefined();
    second.unmount();
    const reservation = depositTaskRegistry.find('owner-failed-recording');
    if (reservation)
      depositTaskRegistry.release('owner-failed-recording', reservation.token);
  });

  it('does not retry recording after the actual account address changes', async () => {
    let task = makeTask('address-check');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'failed' } };
    const handle = makeHandle(task);
    handle.retryRecording = jest.fn();
    const { result } = renderHook(() => useDepositTask('scope', 'owner'));
    act(() => {
      result.current.onTaskReady(handle);
    });
    mockRecoveryAddress.mockResolvedValue('other-owner');
    let retried: boolean | undefined;
    await act(async () => {
      retried = await result.current.getRecordingHandle()?.retryRecording();
    });
    expect(retried).toBe(false);
    expect(handle.retryRecording).not.toHaveBeenCalled();
  });

  it('does not finish a recording after the actual account address changes', async () => {
    let task = makeTask('finish-address-check');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const handle = makeHandle(task);
    const { result } = renderHook(() => useDepositTask('scope', 'owner'));
    act(() => {
      result.current.onTaskReady(handle);
    });
    mockRecoveryAddress.mockResolvedValue('other-owner');
    let finished: boolean | undefined;
    await act(async () => {
      finished = await result.current.finishRecordingTask(task.taskId, 'tx');
    });
    expect(finished).toBe(false);
    expect(handle.dispose).not.toHaveBeenCalled();
    expect(result.current.task?.taskId).toBe(task.taskId);
    mockRecoveryAddress.mockResolvedValue('owner');
    await act(async () => {
      finished = await result.current.finishRecordingTask(task.taskId, 'tx');
    });
    expect(finished).toBe(true);
    expect(handle.dispose).toHaveBeenCalledTimes(1);
  });

  it('shares one completion when automatic and manual finish overlap', async () => {
    let task = makeTask('finish-single-flight');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const handle = makeHandle(task);
    let resolveAddress: (value: string) => void = () => undefined;
    mockRecoveryAddress.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveAddress = resolve;
      }),
    );
    const { result } = renderHook(() => useDepositTask('scope', 'owner'));
    act(() => {
      result.current.onTaskReady(handle);
    });
    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    let actionCurrent = true;
    act(() => {
      first = result.current.finishRecordingTask(
        task.taskId,
        'tx',
        () => actionCurrent,
      );
      actionCurrent = false;
      second = result.current.finishRecordingTask(task.taskId, 'tx');
    });
    expect(mockRecoveryAddress).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveAddress('owner');
      await Promise.all([first, second]);
    });
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(handle.dispose).toHaveBeenCalledTimes(1);
  });

  it('retains the recording if an automatic completion loses its action lease', async () => {
    let task = makeTask('finish-expired');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const handle = makeHandle(task);
    let resolveAddress: (value: string) => void = () => undefined;
    mockRecoveryAddress.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveAddress = resolve;
      }),
    );
    const { result } = renderHook(() => useDepositTask('scope', 'owner'));
    act(() => {
      result.current.onTaskReady(handle);
    });
    let current = true;
    const automatic = result.current.finishRecordingTask(
      task.taskId,
      'tx',
      () => current,
    );
    current = false;
    resolveAddress('owner');
    await expect(automatic).resolves.toBe(false);
    expect(handle.dispose).not.toHaveBeenCalled();
    expect(result.current.task?.taskId).toBe(task.taskId);
  });

  it('does not retry when the owner scope changes while the address is being resolved', async () => {
    let task = makeTask('address-race');
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'failed' } };
    const handle = makeHandle(task);
    handle.retryRecording = jest.fn();
    let resolveAddress: (value: string) => void = () => undefined;
    mockRecoveryAddress.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveAddress = resolve;
      }),
    );
    const { result, rerender } = renderHook(
      ({ owner }) => useDepositTask('scope', owner),
      {
        initialProps: { owner: 'account-a' },
      },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    const recovery = result.current.getRecordingHandle();
    const retry = recovery?.retryRecording();
    rerender({ owner: 'account-b' });
    resolveAddress('owner');
    await expect(retry).resolves.toBe(false);
    expect(handle.retryRecording).not.toHaveBeenCalled();
  });
  it('keeps a completed wrap visible and blocks replacement after the execution scope changes', () => {
    let task = createDepositTask({
      taskId: 'wrapped',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'approve', kind: 'approve' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const wrap = { taskId: task.taskId, stepId: 'wrap', attemptId: 'wrap-1' };
    task = reduceDepositTask(task, { ...wrap, type: 'start' });
    task = reduceDepositTask(task, { ...wrap, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...wrap, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...wrap,
      type: 'submitted',
      txid: 'wrap-tx',
    });
    task = reduceDepositTask(task, { ...wrap, type: 'confirmed' });
    task = reduceDepositTask(task, { ...wrap, type: 'verified' });
    const approval = {
      taskId: task.taskId,
      stepId: 'approve',
      attemptId: 'approval-1',
    };
    task = reduceDepositTask(task, { ...approval, type: 'start' });
    task = reduceDepositTask(task, { ...approval, type: 'cancel' });
    const handle = makeHandle(task);
    const { result, rerender } = renderHook(
      ({ scope, owner }) => useDepositTask(scope, owner),
      { initialProps: { scope: 'original', owner: 'account-a' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ scope: 'changed', owner: 'account-a' });
    expect(result.current.task?.taskId).toBe('wrapped');
    expect(result.current.getCurrentHandle()).toBeUndefined();
    const competing = makeHandle(makeTask('competing'));
    act(() => {
      result.current.onTaskReady(competing);
    });
    expect(competing.dispose).toHaveBeenCalledTimes(1);
    rerender({ scope: 'changed', owner: 'account-b' });
    expect(result.current.task).toBeUndefined();
    rerender({ scope: 'changed', owner: 'account-a' });
    expect(result.current.task?.taskId).toBe('wrapped');
  });

  it('keeps a handed-off deposit blocked until its recording has been resolved', () => {
    let task = createDepositTask({
      taskId: 'wrapped',
      identity: makeTask('identity').identity,
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const wrap = { taskId: task.taskId, stepId: 'wrap', attemptId: 'wrap-1' };
    task = reduceDepositTask(task, { ...wrap, type: 'start' });
    task = reduceDepositTask(task, { ...wrap, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...wrap, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...wrap,
      type: 'submitted',
      txid: 'wrap-tx',
    });
    task = reduceDepositTask(task, { ...wrap, type: 'confirmed' });
    task = reduceDepositTask(task, { ...wrap, type: 'verified' });
    const deposit = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'deposit-1',
    };
    task = reduceDepositTask(task, { ...deposit, type: 'start' });
    task = reduceDepositTask(task, { ...deposit, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...deposit, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...deposit,
      type: 'submitted',
      txid: 'deposit-tx',
    });
    task = reduceDepositTask(task, { ...deposit, type: 'handoff' });
    const handle = makeHandle(task);
    const { result, rerender } = renderHook(
      ({ scope }) => useDepositTask(scope, 'account-a'),
      { initialProps: { scope: 'original' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ scope: 'changed' });
    expect(result.current.task?.taskId).toBe('wrapped');
    const next = makeHandle(makeTask('next'));
    act(() => {
      result.current.onTaskReady(next);
    });
    expect(next.dispose).toHaveBeenCalledTimes(1);
  });

  it('refreshes recovery availability after every committed return to the same owner', async () => {
    let task = makeTask('first');
    const event = { taskId: 'first', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'failed' } };
    const handle = {
      ...makeHandle(task),
      subscribeRecovery: () => () => undefined,
      retryDetachedRecording: jest.fn(async () => undefined),
    };
    const { result, rerender } = renderHook(
      ({ owner }) => {
        const state = useDepositTask(owner, owner);
        return { ...state, canRecover: Boolean(state.getRecordingHandle()) };
      },
      { initialProps: { owner: 'account-a' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    expect(result.current.canRecover).toBe(true);
    const oldRecovery = result.current.getRecordingHandle();
    rerender({ owner: 'account-b' });
    expect(result.current.canRecover).toBe(false);
    rerender({ owner: 'account-a' });
    expect(result.current.canRecover).toBe(true);
    const firstReturnRecovery = result.current.getRecordingHandle();
    await act(async () => oldRecovery?.retryRecording());
    expect(handle.retryDetachedRecording).not.toHaveBeenCalled();
    rerender({ owner: 'account-b' });
    rerender({ owner: 'account-a' });
    expect(result.current.canRecover).toBe(true);
    await act(async () => firstReturnRecovery?.retryRecording());
    expect(handle.retryDetachedRecording).not.toHaveBeenCalled();
    await act(async () =>
      result.current.getRecordingHandle()?.retryRecording(),
    );
    expect(handle.retryDetachedRecording).toHaveBeenCalledTimes(1);
  });

  it.each(['succeeded', 'failed'] as const)(
    'keeps detached recording %s in sync across owner switches',
    async (status) => {
      let task = makeTask('first');
      const event = {
        taskId: 'first',
        stepId: 'deposit',
        attemptId: 'attempt',
      };
      task = reduceDepositTask(task, { ...event, type: 'start' });
      task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
      task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
      task = reduceDepositTask(task, {
        ...event,
        type: 'submitted',
        txid: 'tx',
      });
      task = reduceDepositTask(task, { ...event, type: 'handoff' });
      task = { ...task, recording: { txid: 'tx', status: 'pending' } };
      const listeners = new Set<() => void>();
      const retryDetachedRecording = jest.fn(
        async (isCurrent: () => boolean) => {
          if (isCurrent())
            task = { ...task, recording: { txid: 'tx', status: 'pending' } };
        },
      );
      const handle = {
        ...makeHandle(task),
        getTask: () => task,
        subscribeRecovery: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        retryDetachedRecording,
      };
      const { result, rerender, unmount } = renderHook(
        ({ owner }) => useDepositTask(owner, owner),
        { initialProps: { owner: 'account-a' } },
      );
      act(() => {
        result.current.onTaskReady(handle);
      });
      rerender({ owner: 'account-b' });
      const other = makeHandle(makeTask('second'));
      act(() => {
        result.current.onTaskReady(other);
      });
      expect(handle.dispose).not.toHaveBeenCalled();
      act(() => {
        task = { ...task, recording: { txid: 'tx', status } };
        listeners.forEach((listener) => listener());
      });
      expect(result.current.task?.taskId).toBe('second');
      rerender({ owner: 'account-a' });
      expect(result.current.task?.recording?.status).toBe(status);
      expect(result.current.getCurrentHandle()).toBeUndefined();
      const recovery = result.current.getRecordingHandle();
      expect(recovery).toBeDefined();
      expect(recovery).not.toHaveProperty('run');
      if (status === 'failed') {
        await act(async () => recovery?.retryRecording());
        expect(retryDetachedRecording).toHaveBeenCalledTimes(1);
      } else {
        expect(result.current.clearRecordingTask('first', 'tx')).toBe(true);
      }
      rerender({ owner: 'account-b' });
      await act(async () => recovery?.retryRecording());
      expect(retryDetachedRecording).toHaveBeenCalledTimes(
        status === 'failed' ? 1 : 0,
      );
      unmount();
    },
  );

  it('updates a detached task when its transaction id arrives after leaving the owner', () => {
    let task = makeTask('first');
    const event = { taskId: 'first', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    const listeners = new Set<() => void>();
    const handle = {
      ...makeHandle(task),
      getTask: () => task,
      subscribeRecovery: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      retryDetachedRecording: jest.fn(async () => undefined),
    };
    const { result, rerender } = renderHook(
      ({ owner }) => useDepositTask(owner, owner),
      { initialProps: { owner: 'account-a' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ owner: 'account-b' });
    act(() => {
      task = reduceDepositTask(task, {
        ...event,
        type: 'submitted',
        txid: 'tx',
      });
      task = reduceDepositTask(task, { ...event, type: 'handoff' });
      task = { ...task, recording: { txid: 'tx', status: 'pending' } };
      listeners.forEach((listener) => listener());
    });
    expect(result.current.task).toBeUndefined();
    rerender({ owner: 'account-a' });
    expect(result.current.task?.recording?.status).toBe('pending');
    act(() => {
      task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
      listeners.forEach((listener) => listener());
    });
    expect(result.current.task?.recording?.status).toBe('succeeded');
    expect(result.current.getCurrentHandle()).toBeUndefined();
  });

  it('keeps only recording recovery available when the execution scope changes within the same owner', async () => {
    let task = makeTask('first');
    const event = { taskId: 'first', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'failed' } };
    const handle = makeHandle(task);
    handle.retryRecording = jest.fn();
    const { result, rerender } = renderHook(
      ({ scope, owner }) => useDepositTask(scope, owner),
      { initialProps: { scope: 'spender-a', owner: 'account-a' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ scope: 'spender-loading', owner: 'account-a' });
    expect(result.current.task?.recording?.status).toBe('failed');
    expect(result.current.getCurrentHandle()).toBeUndefined();
    const recovery = result.current.getRecordingHandle();
    expect(recovery).toBeDefined();
    expect(recovery).not.toHaveProperty('run');
    expect(recovery).not.toHaveProperty('retry');
    expect(recovery).not.toHaveProperty('retryStatus');
    await act(async () => recovery?.retryRecording());
    expect(handle.retryRecording).toHaveBeenCalledTimes(1);
    const competing = makeHandle(makeTask('competing'));
    act(() => {
      result.current.onTaskReady(competing);
    });
    expect(competing.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.task?.taskId).toBe('first');
    rerender({ scope: 'spender-a', owner: 'account-a' });
    expect(result.current.task?.taskId).toBe('first');
    rerender({ scope: 'spender-a', owner: 'account-b' });
    await act(async () => recovery?.retryRecording());
    expect(handle.retryRecording).toHaveBeenCalledTimes(1);
    expect(result.current.task).toBeUndefined();
    expect(result.current.getRecordingHandle()).toBeUndefined();
    rerender({ scope: 'spender-a', owner: 'account-a' });
    expect(result.current.task?.taskId).toBe('first');
    expect(result.current.getRecordingHandle()).toBeUndefined();
    const competingAfterOwnerReturn = makeHandle(makeTask('third'));
    act(() => {
      result.current.onTaskReady(competingAfterOwnerReturn);
    });
    expect(competingAfterOwnerReturn.dispose).toHaveBeenCalledTimes(1);
  });

  it('never exposes a task after an owner-only scope change', () => {
    const handle = makeHandle(makeTask('first'));
    const { result, rerender } = renderHook(
      ({ owner }) => useDepositTask('same-action', owner),
      { initialProps: { owner: 'account-a' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    expect(result.current.getCurrentHandle()).toBe(handle);
    rerender({ owner: 'account-b' });
    expect(result.current.task).toBeUndefined();
    expect(result.current.getCurrentHandle()).toBeUndefined();
  });

  it('does not expose the execution handle once its own lease is invalid', () => {
    const handle = makeHandle(makeTask('first'));
    let current = true;
    handle.isExecutionCurrent = () => current;
    const { result, rerender } = renderHook(() =>
      useDepositTask('scope', 'owner'),
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    expect(result.current.getCurrentHandle()).toBe(handle);
    current = false;
    rerender();
    expect(result.current.getCurrentHandle()).toBeUndefined();
  });

  it('retains an uncertain transaction as a read-only blocker after execution scope changes', () => {
    let task = makeTask('first');
    const event = { taskId: 'first', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...event,
      type: 'submitted',
      txid: 'deposit-tx',
    });
    task = reduceDepositTask(task, { ...event, type: 'cancel' });
    const handle = makeHandle(task);
    const { result, rerender } = renderHook(
      ({ scope }) => useDepositTask(scope, 'owner'),
      { initialProps: { scope: 'first' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ scope: 'changed' });
    expect(result.current.task?.steps[0].status.type).toBe('unknown');
    expect(result.current.getCurrentHandle()).toBeUndefined();
    expect(result.current.getRecordingHandle()).toBeUndefined();
    const competing = makeHandle(makeTask('second'));
    act(() => {
      result.current.onTaskReady(competing);
    });
    expect(competing.dispose).toHaveBeenCalledTimes(1);
    expect(handle.dispose).not.toHaveBeenCalled();
    rerender({ scope: 'first' });
    expect(result.current.task?.taskId).toBe('first');
    expect(result.current.getCurrentHandle()).toBeUndefined();
  });
  it('keeps the current task when a concurrent scope render is abandoned', async () => {
    let task = makeTask('first');
    const event = { taskId: 'first', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    const handle = makeHandle(task);
    const startSecondTask = jest.fn();
    const observeCurrentHandle = jest.fn();
    const renderSecondScope = jest.fn();
    const suspended = new Promise<void>(() => undefined);

    function Form({ scope }: { scope: string }) {
      const {
        onTaskReady,
        task: currentTask,
        getCurrentHandle,
      } = useDepositTask(scope);
      useEffect(() => {
        onTaskReady(handle);
      }, [onTaskReady]);
      if (scope === 'second') {
        renderSecondScope();
        throw suspended;
      }
      return (
        <div>
          <span data-testid="task">{currentTask?.taskId ?? 'none'}</span>
          <button
            type="button"
            onClick={() => {
              const currentHandle = getCurrentHandle();
              observeCurrentHandle(currentHandle);
              if (!currentHandle) startSecondTask();
            }}
          >
            Start another task
          </button>
        </div>
      );
    }

    function Harness() {
      const [scope, setScope] = useState('first');
      const [, setRevision] = useState(0);
      return (
        <>
          <button
            type="button"
            onClick={() => startTransition(() => setScope('second'))}
          >
            Start transition
          </button>
          <button type="button" onClick={() => setScope('first')}>
            Abandon transition
          </button>
          <button
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Rerender form
          </button>
          <Suspense fallback={<span>loading</span>}>
            <Form scope={scope} />
          </Suspense>
        </>
      );
    }

    const screen = render(<Harness />);
    expect(screen.getByTestId('task').textContent).toBe('first');
    fireEvent.click(screen.getByText('Start another task'));
    expect(observeCurrentHandle).toHaveBeenLastCalledWith(handle);
    expect(startSecondTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Start transition'));
    await waitFor(() => expect(renderSecondScope).toHaveBeenCalled());
    expect(screen.getByTestId('task').textContent).toBe('first');
    fireEvent.click(screen.getByText('Abandon transition'));
    expect(screen.getByTestId('task').textContent).toBe('first');
    fireEvent.click(screen.getByText('Start another task'));
    expect(observeCurrentHandle).toHaveBeenLastCalledWith(handle);
    expect(startSecondTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Rerender form'));
    expect(screen.getByTestId('task').textContent).toBe('first');
    expect(handle.dispose).not.toHaveBeenCalled();
  });

  it('does not reactivate an old task after switching away and back', () => {
    const task = makeTask('first');
    const handle = makeHandle(task);
    const { result, rerender, unmount } = renderHook(
      ({ scope }) => useDepositTask(scope),
      { initialProps: { scope: 'first' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    expect(result.current.task).toBe(task);
    rerender({ scope: 'second' });
    expect(result.current.getCurrentHandle()).toBeUndefined();
    rerender({ scope: 'first' });
    expect(result.current.task).toBeUndefined();
    expect(result.current.getCurrentHandle()).toBeUndefined();
    unmount();
    expect(handle.dispose).toHaveBeenCalledTimes(1);
  });

  it('disposes a late task from the previous scope without replacing the current task', () => {
    const staleHandle = makeHandle(makeTask('old'));
    const currentTask = makeTask('new');
    const currentHandle = makeHandle(currentTask);
    const { result, rerender } = renderHook(
      ({ scope }) => useDepositTask(scope),
      { initialProps: { scope: 'first' } },
    );
    const onOldTaskReady = result.current.onTaskReady;
    rerender({ scope: 'second' });
    act(() => {
      result.current.onTaskReady(currentHandle);
    });
    expect(result.current.getCurrentHandle()).toBe(currentHandle);

    act(() => {
      onOldTaskReady(staleHandle);
    });
    expect(result.current.getCurrentHandle()).toBe(currentHandle);
    expect(result.current.task).toBe(currentTask);
    expect(currentHandle.dispose).not.toHaveBeenCalled();
    expect(staleHandle.dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps the task handle through a same-scope rerender', () => {
    const task = makeTask('first');
    const handle = makeHandle(task);
    const { result, rerender } = renderHook(
      ({ scope }) => useDepositTask(scope),
      { initialProps: { scope: 'first' } },
    );
    act(() => {
      result.current.onTaskReady(handle);
    });
    rerender({ scope: 'first' });
    expect(result.current.getCurrentHandle()).toBe(handle);
    expect(result.current.task).toBe(task);
    expect(handle.dispose).not.toHaveBeenCalled();
  });

  it('keeps the task visible when its execution handle expires', () => {
    const task = makeTask('expired-execution');
    let executionCurrent = true;
    const handle = {
      ...makeHandle(task),
      isExecutionCurrent: () => executionCurrent,
    };
    const view = renderHook(() => useDepositTask('scope', 'owner'));
    act(() => {
      expect(view.result.current.onTaskReady(handle)).toBe(true);
    });
    expect(view.result.current.getCurrentHandle()).toBe(handle);
    executionCurrent = false;
    expect(view.result.current.getCurrentHandle()).toBeUndefined();
    expect(view.result.current.task).toBe(task);
    view.unmount();
  });

  it('shows a detached task without exposing an executable handle', async () => {
    const ownerKey = 'detached-task-without-handle';
    const task = makeTask('detached-task-without-handle');
    const state = createDepositTaskState(task);
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    state.dispatch({ ...event, type: 'start' });
    state.dispatch({ ...event, type: 'confirmationOpened' });
    state.dispatch({ ...event, type: 'sendStarted' });
    state.dispatch({ ...event, type: 'cancel' });
    const token = reserveDetached(ownerKey, state);
    const view = renderHook(() => useDepositTask('scope', ownerKey));
    try {
      await waitFor(() =>
        expect(view.result.current.task?.taskId).toBe(task.taskId),
      );
      expect(view.result.current.getCurrentHandle()).toBeUndefined();
      expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
    } finally {
      view.unmount();
      if (token) depositTaskRegistry.release(ownerKey, token);
    }
  });

  it('disposes a task registered after unmount', () => {
    const handle = makeHandle(makeTask('late'));
    const { result, unmount } = renderHook(() => useDepositTask('scope'));
    const onTaskReady = result.current.onTaskReady;
    unmount();
    act(() => {
      onTaskReady(handle);
    });
    expect(handle.dispose).toHaveBeenCalledTimes(1);
  });

  it('ignores late updates after replacing a task', () => {
    const oldTask = makeTask('old');
    const oldHandle = makeHandle(oldTask);
    const newTask = makeTask('new');
    const newHandle = makeHandle(newTask);
    const { result } = renderHook(() => useDepositTask('scope'));
    act(() => {
      result.current.onTaskReady(oldHandle);
    });
    act(() => {
      result.current.onTaskReady(newHandle);
    });
    act(() => result.current.onTaskChange(oldTask));
    expect(oldHandle.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.task).toBe(newTask);
  });

  it('does not discard an uncertain broadcast as an unsent task', () => {
    let task = makeTask('task');
    const event = { taskId: 'task', stepId: 'deposit', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, {
      ...event,
      type: 'submitted',
      txid: 'deposit-tx',
    });
    task = reduceDepositTask(task, { ...event, type: 'cancel' });
    const handle = makeHandle(task);
    const { result } = renderHook(() => useDepositTask('scope'));
    act(() => {
      result.current.onTaskReady(handle);
    });
    expect(result.current.clearTaskBeforeAnySend()).toBe(false);
    expect(result.current.getCurrentHandle()).toBe(handle);
    expect(handle.dispose).not.toHaveBeenCalled();
  });

  // A wrong password, a watch-only account or an RPC error ends an attempt
  // with nothing sent: the form is free at once
  it.each(['cancel', 'fail'] as const)(
    'clears a send that ended with nothing sent as an unsent task (%s)',
    (end) => {
      let task = makeTask('task');
      const event = { taskId: 'task', stepId: 'deposit', attemptId: 'attempt' };
      task = reduceDepositTask(task, { ...event, type: 'start' });
      task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
      task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
      task = reduceDepositTask(task, { ...event, type: end });
      const handle = makeHandle(task);
      const { result } = renderHook(() => useDepositTask('scope'));
      act(() => {
        result.current.onTaskReady(handle);
      });
      act(() => {
        expect(result.current.clearTaskBeforeAnySend()).toBe(true);
      });
      expect(handle.dispose).toHaveBeenCalledTimes(1);
      expect(result.current.getCurrentHandle()).toBeUndefined();
      expect(result.current.task).toBeUndefined();
    },
  );
});
