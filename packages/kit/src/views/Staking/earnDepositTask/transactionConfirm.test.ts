import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';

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

async function stateOf(promise: Promise<unknown>) {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  promise.then(
    () => {
      state = 'resolved';
    },
    () => {
      state = 'rejected';
    },
  );
  await Promise.resolve();
  await Promise.resolve();
  return state;
}

async function sendError(params: IParams | undefined) {
  return Promise.resolve()
    .then(() => params?.onBeforeSend?.())
    .then(
      () => undefined,
      (error: unknown) => error,
    );
}

describe('Earn transaction confirmation', () => {
  it('waits for the confirmation callback, not the navigation promise', async () => {
    const { navigate, getParams } = captureNavigation();
    const submitted = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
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

  // A wrong password, a watch-only account or an RPC error fails the attempt,
  // never the task: the page stays open and Confirm works again
  it.each(['onSafePreSendFail', 'onConfirmationFail'] as const)(
    'leaves the confirmation open after a failed attempt and sends on the next (%s)',
    async (callback) => {
      const { navigate, getParams } = captureNavigation();
      const started = jest.fn();
      const blocked = jest.fn();
      const result = waitForEarnTransactionConfirm({
        navigationToTxConfirm: navigate,
        onSendStarted: started,
        onSendBlocked: blocked,
      });
      await getParams()?.onBeforeSend?.();
      getParams()?.[callback]?.(new OneKeyLocalError('wrong password'));
      expect(blocked).toHaveBeenCalledTimes(1);
      expect(await stateOf(result)).toBe('pending');

      expect(await sendError(getParams())).toBeUndefined();
      expect(started).toHaveBeenCalledTimes(2);
      getParams()?.onSuccess?.([]);
      await expect(result).resolves.toEqual({ status: 'success', data: [] });
    },
  );

  it('rolls back only a send that had started', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      onSendBlocked: blocked,
    });
    getParams()?.onSafePreSendFail?.(new OneKeyLocalError('fee unavailable'));
    expect(blocked).not.toHaveBeenCalled();
    expect(await stateOf(result)).toBe('pending');
  });

  it('ends as cancelled when the confirmation is closed', async () => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      onSendBlocked: blocked,
    });
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(blocked).not.toHaveBeenCalled();
  });

  it('rejects when the confirmation could not be opened', async () => {
    const failed = new OneKeyLocalError('build failed');
    const { navigate, getParams } = captureNavigation();
    const viaCallback = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
    });
    getParams()?.onFail?.(failed);
    await expect(viaCallback).rejects.toBe(failed);

    await expect(
      waitForEarnTransactionConfirm({
        navigationToTxConfirm: async () => {
          throw failed;
        },
      }),
    ).rejects.toBe(failed);
  });

  it('closes the confirmation of an aborted task instead of sending', async () => {
    const { navigate, getParams } = captureNavigation();
    const controller = new AbortController();
    const started = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      signal: controller.signal,
      onSendStarted: started,
    });
    controller.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    const error = await sendError(getParams());
    expect(error).toBeInstanceOf(BeforeSendAbortError);
    // The page closes itself on this error
    expect((error as BeforeSendAbortError).onAbort()).toBe(true);
    expect(started).not.toHaveBeenCalled();
  });

  it('closes a confirmation whose form moved on, before any pre-action', async () => {
    const { navigate, getParams } = captureNavigation();
    let current = true;
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      isNavigationCurrent: () => current,
    });
    await Promise.resolve();
    current = false;
    expect(() => getParams()?.onBeforePreActions?.()).toThrow(
      BeforeSendAbortError,
    );
    const error = await sendError(getParams());
    expect(error).toBeInstanceOf(BeforeSendAbortError);
    expect((error as BeforeSendAbortError).onAbort()).toBe(true);
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('settles as cancelled when an async onBeforePreActions aborts the confirmation', async () => {
    const { navigate, getParams } = captureNavigation();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      onBeforePreActions: async () => {
        throw new BeforeSendAbortError(
          'USD.AI confirmation expired',
          () => true,
        );
      },
    });
    await Promise.resolve();
    let caught: unknown;
    try {
      await getParams()?.onBeforePreActions?.();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BeforeSendAbortError);
    expect((caught as BeforeSendAbortError).onAbort()).toBe(true);
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('keeps an ordinary guard failure on the open confirmation', async () => {
    const { navigate, getParams } = captureNavigation();
    const refused = new OneKeyLocalError('account changed');
    const started = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      beforeSendGuard: async () => {
        throw refused;
      },
      onSendStarted: started,
    });
    expect(await sendError(getParams())).toBe(refused);
    expect(started).not.toHaveBeenCalled();
    expect(await stateOf(result)).toBe('pending');
  });

  it('closes when the guard fails because the form moved on', async () => {
    const { navigate, getParams } = captureNavigation();
    let current = true;
    waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      isNavigationCurrent: () => current,
      beforeSendGuard: async () => {
        current = false;
        throw new OneKeyLocalError('expired');
      },
    }).catch(() => undefined);
    expect(await sendError(getParams())).toBeInstanceOf(BeforeSendAbortError);
  });

  it.each([
    { title: 'the task may no longer send', canSendNow: false, throws: false },
    { title: 'the step is over', canSendNow: true, throws: true },
  ])('closes when $title', async ({ canSendNow, throws }) => {
    const { navigate, getParams } = captureNavigation();
    const blocked = jest.fn();
    waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      canSendNow: () => canSendNow,
      onSendStarted: () => {
        if (throws) throw new OneKeyLocalError('step over');
      },
      onSendBlocked: blocked,
    }).catch(() => undefined);
    expect(await sendError(getParams())).toBeInstanceOf(BeforeSendAbortError);
    // No send started, so there is none to roll back
    getParams()?.onSafePreSendFail?.(new OneKeyLocalError('closed'));
    expect(blocked).not.toHaveBeenCalled();
  });

  it('closes, and takes the started send back, when the form turns it down while its start is recorded', async () => {
    const { navigate, getParams } = captureNavigation();
    let valid = true;
    const blocked = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      canSendNow: () => valid,
      onSendStarted: () => {
        valid = false;
      },
      onSendBlocked: blocked,
    });
    const error = await sendError(getParams());
    expect(error).toBeInstanceOf(BeforeSendAbortError);
    expect(blocked).toHaveBeenCalledTimes(1);
    // The page closes itself on this error, which ends the wait
    expect((error as BeforeSendAbortError).onAbort()).toBe(true);
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });

  it('reports a success that arrives after the confirmation ended as late', async () => {
    const { navigate, getParams } = captureNavigation();
    const submitted = jest.fn();
    const succeeded = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      onSubmitted: submitted,
      onConfirmSuccess: succeeded,
    });
    await getParams()?.onBeforeSend?.();
    getParams()?.onCancel?.();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    getParams()?.onSuccess?.([]);
    expect(submitted).toHaveBeenCalledWith([], { lateAfterSettlement: true });
    expect(succeeded).not.toHaveBeenCalled();
  });

  it('settles success even if the submission observer throws', async () => {
    const { navigate, getParams } = captureNavigation();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      onSubmitted: () => {
        throw new OneKeyLocalError('observer failed');
      },
    });
    await getParams()?.onBeforeSend?.();
    expect(() => getParams()?.onSuccess?.([])).toThrow('observer failed');
    await expect(result).resolves.toEqual({ status: 'success', data: [] });
  });

  it('ends as cancelled when navigation returns for a form that moved on', async () => {
    let current = true;
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: async () => {
        current = false;
      },
      isNavigationCurrent: () => current,
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
  });
});
