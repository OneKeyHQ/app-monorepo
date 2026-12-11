import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { UserCancel } from '@onekeyhq/shared/src/errors/errors/hardwareErrors';

import { createDepositTaskController } from './controller';
import { createDepositTask } from './state';
import { waitForEarnTransactionConfirm } from './transactionConfirm';

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];
type IParams = Parameters<INavigate>[0];

function captureNavigation() {
  let params: IParams | undefined;
  const navigate: INavigate = async (value) => {
    params = value;
  };
  return { navigate, getParams: () => params };
}

describe('Earn transaction confirmation', () => {
  it('waits for the confirmation callback, not the navigation promise', async () => {
    const { navigate, getParams } = captureNavigation();
    const submitted = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSubmitted: submitted,
    });
    await Promise.resolve();
    expect(submitted).not.toHaveBeenCalled();
    await getParams()?.onBeforeSend?.();
    getParams()?.onSuccess?.([]);
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(submitted).toHaveBeenCalledWith([], { lateAfterSettlement: false });
  });

  it('keeps a task pending after a safe pre-send failure and accepts a retry', async () => {
    const { navigate, getParams } = captureNavigation();
    const submitted = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSubmitted: submitted,
      onUncertainFailure: uncertain,
    });
    getParams()?.onSafePreSendFail?.(new Error('precheck unavailable'));
    await getParams()?.onBeforeSend?.();
    getParams()?.onSuccess?.([]);
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(uncertain).not.toHaveBeenCalled();
  });

  it('treats abort before send as cancellation and blocks the stale confirmation', async () => {
    const { navigate, getParams } = captureNavigation();
    const controller = new AbortController();
    const unknown = jest.fn();
    const safeCancel = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onUncertainFailure: unknown,
      onPreActionsUncertain: jest.fn(),
      onSafeCancel: safeCancel,
    });
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(unknown).not.toHaveBeenCalled();
    expect(safeCancel).not.toHaveBeenCalled();
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
    expect(() =>
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'stale',
        status: 'started',
      }),
    ).toThrow('expired');
  });

  it('records an explicit cancellation before send once, even after navigation becomes stale', async () => {
    const { navigate, getParams } = captureNavigation();
    const safeCancel = jest.fn();
    let current = true;
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      isNavigationCurrent: () => current,
      onPreActionsUncertain: jest.fn(),
      onSafeCancel: safeCancel,
    });
    current = false;
    getParams()?.onCancel?.();
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(safeCancel).toHaveBeenCalledTimes(1);
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
  });

  it('blocks a reentrant send while reporting a safe cancellation', async () => {
    const { navigate, getParams } = captureNavigation();
    const started = jest.fn();
    let reentrantError: unknown;
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: jest.fn(),
      onSendStarted: started,
      onSafeCancel: () => {
        try {
          void getParams()?.onBeforeSend?.();
        } catch (error) {
          reentrantError = error;
        }
      },
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(reentrantError).toEqual(
      expect.objectContaining({ message: 'expired' }),
    );
    expect(started).not.toHaveBeenCalled();
  });

  it('does not report a safe cancellation while send-start is being recorded', async () => {
    const { navigate, getParams } = captureNavigation();
    const safeCancel = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: jest.fn(),
      onSafeCancel: safeCancel,
      onSendStarted: () => getParams()?.onCancel?.(),
    });
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(safeCancel).not.toHaveBeenCalled();
  });

  it.each(['send', 'pre-action'] as const)(
    'does not record a safe cancellation after %s has started',
    async (stage) => {
      const { navigate, getParams } = captureNavigation();
      const safeCancel = jest.fn();
      const result = waitForEarnTransactionConfirm({
        navigationToTxConfirm: navigate,
        expiredMessage: 'expired',
        onPreActionsUncertain: jest.fn(),
        onSafeCancel: safeCancel,
      });
      if (stage === 'send') await getParams()?.onBeforeSend?.();
      else
        getParams()?.onPreActionsLifecycle?.({
          attemptId: 'pre-action',
          status: 'started',
        });
      getParams()?.onCancel?.();
      await expect(result).resolves.toEqual({ status: 'cancel' });
      expect(safeCancel).not.toHaveBeenCalled();
    },
  );

  it('does not report a safe cancellation for an active pre-action without an uncertainty observer', async () => {
    const { navigate, getParams } = captureNavigation();
    const safeCancel = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSafeCancel: safeCancel,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'pre-action',
      status: 'started',
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(safeCancel).not.toHaveBeenCalled();
  });

  it('rejects a late pre-action after safe cancellation without an uncertainty observer', async () => {
    const { navigate, getParams } = captureNavigation();
    const safeCancel = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSafeCancel: safeCancel,
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(safeCancel).toHaveBeenCalledTimes(1);
    expect(() =>
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'late',
        status: 'started',
      }),
    ).toThrow('expired');
  });

  it('blocks a pending send guard after a safe cancellation', async () => {
    const { navigate, getParams } = captureNavigation();
    const safeCancel = jest.fn();
    const started = jest.fn();
    let release: () => void = () => undefined;
    const guard = new Promise<void>((resolve) => {
      release = resolve;
    });
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      beforeSendGuard: () => guard,
      onPreActionsUncertain: jest.fn(),
      onSafeCancel: safeCancel,
      onSendStarted: started,
    });
    const sendResult = Promise.resolve(getParams()?.onBeforeSend?.()).then(
      () => 'sent',
      () => 'blocked',
    );
    getParams()?.onCancel?.();
    release();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    await expect(sendResult).resolves.toBe('blocked');
    expect(safeCancel).toHaveBeenCalledTimes(1);
    expect(started).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'abort', 'fail'] as const)(
    'marks an active pre-action uncertain synchronously on %s',
    async (exit) => {
      const { navigate, getParams } = captureNavigation();
      const abortController = new AbortController();
      const uncertain = jest.fn();
      const result = waitForEarnTransactionConfirm({
        navigationToTxConfirm: navigate,
        expiredMessage: 'expired',
        signal: abortController.signal,
        onPreActionsUncertain: uncertain,
      });
      const outcome = result.catch((error: unknown) => error);
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'one',
        status: 'started',
      });
      if (exit === 'abort') abortController.abort();
      else if (exit === 'cancel') getParams()?.onCancel?.();
      else getParams()?.onFail?.(new OneKeyLocalError('failed'));
      expect(uncertain).toHaveBeenCalledTimes(1);
      getParams()?.onCancel?.();
      expect(uncertain).toHaveBeenCalledTimes(1);
      await outcome;
    },
  );

  it('keeps a completed no-effect pre-action safely cancellable', async () => {
    const { navigate, getParams } = captureNavigation();
    const uncertain = jest.fn();
    const safeCancel = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onSafeCancel: safeCancel,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(uncertain).not.toHaveBeenCalled();
    expect(safeCancel).toHaveBeenCalledTimes(1);
  });

  it('resolves a cancelled in-flight pre-action only after all attempts report no side effect', async () => {
    const { navigate, getParams } = captureNavigation();
    const pending = jest.fn();
    const safe = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onCancelledPreActionsPending: pending,
      onCancelledPreActionsResolvedSafe: safe,
    });
    for (const attemptId of ['one', 'two']) {
      getParams()?.onPreActionsLifecycle?.({ attemptId, status: 'started' });
    }
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(pending).toHaveBeenCalledTimes(1);
    expect(uncertain).not.toHaveBeenCalled();
    const token = pending.mock.calls[0][0];
    expect(typeof token).toBe('string');
    expect(token).toBeTruthy();
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    expect(safe).not.toHaveBeenCalled();
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'two',
      status: 'noSideEffect',
    });
    expect(safe).toHaveBeenCalledTimes(1);
    expect(safe).toHaveBeenCalledWith(token);
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
  });

  it.each(['sideEffect', 'unknown'] as const)(
    'does not resolve cancelled pre-actions with a %s outcome',
    async (status) => {
      const { navigate, getParams } = captureNavigation();
      const pending = jest.fn();
      const safe = jest.fn();
      const result = waitForEarnTransactionConfirm({
        navigationToTxConfirm: navigate,
        expiredMessage: 'expired',
        onPreActionsUncertain: jest.fn(),
        onCancelledPreActionsPending: pending,
        onCancelledPreActionsResolvedSafe: safe,
      });
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'one',
        status: 'started',
      });
      getParams()?.onCancel?.();
      getParams()?.onPreActionsLifecycle?.({ attemptId: 'one', status });
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'one',
        status: 'noSideEffect',
      });
      await expect(result).resolves.toEqual({ status: 'cancel' });
      expect(pending).toHaveBeenCalledTimes(1);
      expect(safe).not.toHaveBeenCalled();
    },
  );

  it('publishes the pending token before a reentrant safe outcome', async () => {
    const { navigate, getParams } = captureNavigation();
    const events: string[] = [];
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: jest.fn(),
      onCancelledPreActionsPending: () => {
        events.push('pending-start');
        getParams()?.onPreActionsLifecycle?.({
          attemptId: 'one',
          status: 'noSideEffect',
        });
        events.push('pending-end');
      },
      onCancelledPreActionsResolvedSafe: () => events.push('safe'),
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(events).toEqual(['pending-start', 'pending-end', 'safe']);
  });

  it('does not resolve an aborted pre-action as a user cancellation', async () => {
    const { navigate, getParams } = captureNavigation();
    const controller = new AbortController();
    const pending = jest.fn();
    const safe = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onPreActionsUncertain: uncertain,
      onCancelledPreActionsPending: pending,
      onCancelledPreActionsResolvedSafe: safe,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    controller.abort();
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(pending).not.toHaveBeenCalled();
    expect(safe).not.toHaveBeenCalled();
  });

  it('invalidates cancellation evidence on a duplicate started event', async () => {
    const { navigate, getParams } = captureNavigation();
    const pending = jest.fn();
    const safe = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onCancelledPreActionsPending: pending,
      onCancelledPreActionsResolvedSafe: safe,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onCancel?.();
    expect(() =>
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'one',
        status: 'started',
      }),
    ).toThrow('expired');
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(pending).toHaveBeenCalledTimes(1);
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(safe).not.toHaveBeenCalled();
  });

  it('invalidates cancellation evidence on a late failure', async () => {
    const { navigate, getParams } = captureNavigation();
    const safe = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onCancelledPreActionsPending: jest.fn(),
      onCancelledPreActionsResolvedSafe: safe,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onCancel?.();
    getParams()?.onFail?.(new OneKeyLocalError('late failure'));
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(safe).not.toHaveBeenCalled();
  });

  it('invalidates cancellation evidence if navigation later rejects', async () => {
    let rejectNavigation: (error: Error) => void = () => undefined;
    const navigation = new Promise<void>((_resolve, reject) => {
      rejectNavigation = reject;
    });
    let params: IParams | undefined;
    const safe = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: (value) => {
        params = value;
        return navigation;
      },
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onCancelledPreActionsPending: jest.fn(),
      onCancelledPreActionsResolvedSafe: safe,
    });
    params?.onPreActionsLifecycle?.({ attemptId: 'one', status: 'started' });
    params?.onCancel?.();
    rejectNavigation(new OneKeyLocalError('navigation failed'));
    await expect(result).resolves.toEqual({ status: 'cancel' });
    await Promise.resolve();
    params?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(safe).not.toHaveBeenCalled();
  });

  it('marks a started pre-action uncertain when navigation rejects', async () => {
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: async (options) => {
        options.onPreActionsLifecycle?.({
          attemptId: 'one',
          status: 'started',
        });
        throw new OneKeyLocalError('navigation failed');
      },
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
    });
    await expect(result).rejects.toThrow('navigation failed');
    expect(uncertain).toHaveBeenCalledTimes(1);
  });

  it('retains a safe retry when pre-actions completed without side effects', async () => {
    const { navigate, getParams } = captureNavigation();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'noSideEffect',
    });
    getParams()?.onSafePreSendFail?.(
      new OneKeyLocalError('safe precheck failure'),
    );
    await getParams()?.onBeforeSend?.();
    getParams()?.onSuccess?.([]);
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
    expect(uncertain).not.toHaveBeenCalled();
  });

  it('does not mark a pre-action unknown when it is rejected before starting', async () => {
    const { navigate, getParams } = captureNavigation();
    const uncertain = jest.fn();
    let current = true;
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      isNavigationCurrent: () => current,
      onPreActionsUncertain: uncertain,
    });
    current = false;
    expect(() =>
      getParams()?.onPreActionsLifecycle?.({
        attemptId: 'rejected',
        status: 'started',
      }),
    ).toThrow('expired');
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'rejected',
      status: 'noSideEffect',
    });
    getParams()?.onSafePreSendFail?.(new OneKeyLocalError('expired'));
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(uncertain).not.toHaveBeenCalled();
  });

  it('does not classify device rejection as safe after a side-effecting pre-action', async () => {
    const { navigate, getParams } = captureNavigation();
    const uncertain = jest.fn();
    const blocked = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      allowDeviceRejectionRetry: true,
      onPreActionsUncertain: uncertain,
      onSendBlocked: blocked,
    });
    const outcome = result.catch((error: unknown) => error);
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'started',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'one',
      status: 'sideEffect',
    });
    await getParams()?.onBeforeSend?.();
    getParams()?.onFail?.(new UserCancel());
    await outcome;
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(blocked).not.toHaveBeenCalled();
  });

  it('does not downgrade a side effect after another pre-action succeeds without one', async () => {
    const { navigate, getParams } = captureNavigation();
    const uncertain = jest.fn();
    const blocked = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onPreActionsUncertain: uncertain,
      onSendBlocked: blocked,
    });
    const outcome = result.catch((error: unknown) => error);
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'first',
      status: 'started',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'first',
      status: 'sideEffect',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'second',
      status: 'started',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'second',
      status: 'noSideEffect',
    });
    getParams()?.onPreActionsLifecycle?.({
      attemptId: 'first',
      status: 'noSideEffect',
    });
    await getParams()?.onBeforeSend?.();
    getParams()?.onSafePreSendFail?.(
      new OneKeyLocalError('safe main send failure'),
    );
    await outcome;
    expect(uncertain).toHaveBeenCalledTimes(1);
    expect(blocked).not.toHaveBeenCalled();
  });

  it('preserves a late submitted result after cancellation following send', async () => {
    const { navigate, getParams } = captureNavigation();
    const controller = new AbortController();
    const unknown = jest.fn();
    const submitted = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onUncertainFailure: unknown,
      onSubmitted: submitted,
    });
    await getParams()?.onBeforeSend?.();
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(unknown).toHaveBeenCalledTimes(1);
    getParams()?.onSuccess?.([]);
    getParams()?.onSuccess?.([]);
    expect(submitted).toHaveBeenCalledTimes(2);
  });

  it.each(['cancel', 'fail'] as const)(
    'marks success after %s following send-start as late',
    async (exit) => {
      const { navigate, getParams } = captureNavigation();
      const submitted = jest.fn();
      const result = waitForEarnTransactionConfirm({
        navigationToTxConfirm: navigate,
        expiredMessage: 'expired',
        onSubmitted: submitted,
      });
      const outcome = result.catch((error: unknown) => error);
      await getParams()?.onBeforeSend?.();
      if (exit === 'cancel') {
        getParams()?.onCancel?.();
        await expect(outcome).resolves.toEqual({ status: 'cancel' });
      } else {
        getParams()?.onFail?.(new OneKeyLocalError('send failed'));
        await expect(outcome).resolves.toEqual(
          expect.objectContaining({ message: 'send failed' }),
        );
      }
      expect(submitted).not.toHaveBeenCalled();
      getParams()?.onSuccess?.([]);
      expect(submitted).toHaveBeenCalledTimes(1);
      expect(submitted).toHaveBeenCalledWith([], { lateAfterSettlement: true });
    },
  );

  it('does not report a success arriving after cancellation before send-start', async () => {
    const { navigate, getParams } = captureNavigation();
    const submitted = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSubmitted: submitted,
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    getParams()?.onSuccess?.([]);
    expect(submitted).not.toHaveBeenCalled();
  });

  it('blocks sending when scope becomes stale inside the send-start callback', async () => {
    const { navigate, getParams } = captureNavigation();
    const controller = new AbortController();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onSendStarted: () => controller.abort(),
    });
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('waits for the send guard and rechecks the scope before allowing a send', async () => {
    const { navigate, getParams } = captureNavigation();
    let resolveGuard: () => void = () => undefined;
    const guard = new Promise<void>((resolve) => {
      resolveGuard = resolve;
    });
    let current = true;
    const started = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      isNavigationCurrent: () => current,
      beforeSendGuard: async () => guard,
      onSendStarted: started,
    });
    const beforeSend = getParams()?.onBeforeSend?.();
    expect(started).not.toHaveBeenCalled();
    current = false;
    resolveGuard();
    await expect(beforeSend).rejects.toThrow('expired');
    expect(started).not.toHaveBeenCalled();
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('blocks sending when permission changes while the async guard is pending', async () => {
    const { navigate, getParams } = captureNavigation();
    let finishGuard: () => void = () => undefined;
    const pendingGuard = new Promise<void>((resolve) => {
      finishGuard = resolve;
    });
    let allowed = true;
    const started = jest.fn();
    const canSendNow = jest.fn(() => allowed);
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      beforeSendGuard: async () => pendingGuard,
      canSendNow,
      onSendStarted: started,
    });
    const beforeSend = getParams()?.onBeforeSend?.();
    expect(canSendNow).not.toHaveBeenCalled();
    allowed = false;
    finishGuard();
    await expect(beforeSend).rejects.toThrow('expired');
    expect(canSendNow).toHaveBeenCalledTimes(1);
    expect(started).not.toHaveBeenCalled();
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('does not enter the send phase when the synchronous check rejects', async () => {
    const { navigate, getParams } = captureNavigation();
    const started = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      canSendNow: () => false,
      onSendStarted: started,
    });
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
    expect(started).not.toHaveBeenCalled();
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('enters the send phase and reports submission when the check allows it', async () => {
    const { navigate, getParams } = captureNavigation();
    const started = jest.fn();
    const submitted = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      beforeSendGuard: async () => undefined,
      canSendNow: () => true,
      onSendStarted: started,
      onSubmitted: submitted,
    });
    await getParams()?.onBeforeSend?.();
    expect(started).toHaveBeenCalledTimes(1);
    getParams()?.onSuccess?.([]);
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it.each(['guard', 'abort', 'callback throws'] as const)(
    'keeps a transaction retryable when %s blocks before sending',
    async (block) => {
      let allowed = true;
      const actualSend = jest.fn();
      const navigate: INavigate = async (params) => {
        try {
          await params.onBeforeSend?.();
          actualSend();
        } catch (error) {
          params.onFail?.(
            error instanceof Error ? error : new OneKeyLocalError('expired'),
          );
        }
      };
      const controller = createDepositTaskController({
        task: createDepositTask({
          taskId: 'task',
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
        }),
        isCurrent: () => true,
        onChange: () => undefined,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: undefined }),
          confirm: async ({ onBeforeSend, onSendBlocked, signal }) => {
            await waitForEarnTransactionConfirm({
              navigationToTxConfirm: navigate,
              expiredMessage: 'expired',
              canSendNow: () => allowed,
              onSendBlocked,
              signal,
              onSendStarted: () => {
                onBeforeSend();
                if (block === 'guard') allowed = false;
                if (block === 'abort') controller.cancel();
                if (block === 'callback throws')
                  throw new OneKeyLocalError('start callback failed');
              },
            });
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'unknown',
          verify: async () => false,
        },
      });
      await controller.run();
      expect(actualSend).not.toHaveBeenCalled();
      expect(controller.getTask().steps[0].status).toEqual({
        type: 'failed',
        stage: 'beforeSend',
      });
    },
  );

  it('does not treat a second send attempt as unsent after the first was allowed', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const controller = new AbortController();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onSendBlocked: blocked,
    });
    await getParams()?.onBeforeSend?.();
    expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
    expect(blocked).not.toHaveBeenCalled();
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('does not treat a concurrently prepared second send as unsent', async () => {
    const { navigate, getParams } = captureNavigation();
    let releaseGuard: () => void = () => undefined;
    const guard = new Promise<void>((resolve) => {
      releaseGuard = resolve;
    });
    const blocked = jest.fn();
    const controller = new AbortController();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      beforeSendGuard: () => guard,
      onSendBlocked: blocked,
    });
    const first = getParams()?.onBeforeSend?.();
    const second = getParams()?.onBeforeSend?.();
    releaseGuard();
    await expect(first).resolves.toBeUndefined();
    await expect(second).rejects.toThrow('expired');
    expect(blocked).not.toHaveBeenCalled();
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('rejects a reentrant send check without marking the active attempt unsent', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const controller = new AbortController();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      signal: controller.signal,
      onSendBlocked: blocked,
      onSendStarted: () => {
        expect(() => getParams()?.onBeforeSend?.()).toThrow('expired');
      },
    });
    await getParams()?.onBeforeSend?.();
    expect(blocked).not.toHaveBeenCalled();
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('settles success even if the submission observer throws', async () => {
    const { navigate, getParams } = captureNavigation();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSubmitted: () => {
        throw new OneKeyLocalError('observer failed');
      },
    });
    expect(() => getParams()?.onSuccess?.([])).toThrow('observer failed');
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
  });

  it('settles the original failure even if the uncertainty observer throws', async () => {
    const { navigate, getParams } = captureNavigation();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onUncertainFailure: () => {
        throw new OneKeyLocalError('observer failed');
      },
    });
    expect(() =>
      getParams()?.onFail?.(new OneKeyLocalError('original failure')),
    ).toThrow('observer failed');
    await expect(result).rejects.toThrow('original failure');
  });

  it('reports failure after send as uncertain and settles once', async () => {
    const { navigate, getParams } = captureNavigation();
    const unknown = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onUncertainFailure: unknown,
    });
    await getParams()?.onBeforeSend?.();
    getParams()?.onFail?.(new Error('send failed'));
    getParams()?.onCancel?.();
    await expect(result).rejects.toThrow('send failed');
    expect(unknown).toHaveBeenCalledTimes(1);
  });

  it('marks an explicit device rejection retryable before broadcasting', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      allowDeviceRejectionRetry: true,
      onSendBlocked: blocked,
      onUncertainFailure: uncertain,
    });
    const outcome = result.catch((error: unknown) => error);
    await getParams()?.onBeforeSend?.();
    getParams()?.onFail?.(new UserCancel());
    getParams()?.onCancel?.();
    expect(await outcome).toBeInstanceOf(UserCancel);
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(uncertain).not.toHaveBeenCalled();
  });

  it('keeps a device rejection uncertain without a verified transaction policy', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      expiredMessage: 'expired',
      onSendBlocked: blocked,
      onUncertainFailure: uncertain,
    });
    const outcome = result.catch((error: unknown) => error);
    await getParams()?.onBeforeSend?.();
    getParams()?.onFail?.(new UserCancel());
    expect(await outcome).toBeInstanceOf(UserCancel);
    expect(blocked).not.toHaveBeenCalled();
    expect(uncertain).toHaveBeenCalledTimes(1);
  });
});
