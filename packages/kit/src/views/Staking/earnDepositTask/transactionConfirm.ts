import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { createEarnPreActionTracker } from '@onekeyhq/kit/src/views/Earn/tasks/earnPreActionTracker';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

type INavigateToTxConfirm = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];
type ITransactionParams = Pick<
  Parameters<INavigateToTxConfirm>[0],
  | 'encodedTx'
  | 'wrappedInfo'
  | 'stakingInfo'
  | 'approvesInfo'
  | 'useFeeInTx'
  | 'feeInfoEditable'
  | 'isNavigationCurrent'
  | 'onBeforePreActions'
  | 'onLateBroadcastAccepted'
>;

export type IEarnTxConfirmResult =
  | { status: 'success'; data: ISendTxOnSuccessData[] }
  | { status: 'cancel' };

/**
 * Opens the confirmation and waits for how it ends: sent, or closed. As any
 * send's, an attempt that fails leaves the confirmation open, for the user to
 * try again there or close it; nothing settles until then. Rejects only when
 * the confirmation could not be opened.
 */
export function waitForEarnTransactionConfirm({
  navigationToTxConfirm,
  signal,
  beforeSendGuard,
  canSendNow,
  onSendStarted,
  onSendBlocked,
  onUncertainFailure,
  onPreActionsUncertain,
  onSubmitted,
  onConfirmSuccess,
  ...params
}: ITransactionParams & {
  navigationToTxConfirm: INavigateToTxConfirm;
  signal?: AbortSignal;
  beforeSendGuard?: (
    params?: Parameters<
      NonNullable<Parameters<INavigateToTxConfirm>[0]['onBeforeSend']>
    >[0],
  ) => Promise<void>;
  canSendNow?: () => boolean;
  // A send of this confirmation is starting; throws when its step is over
  onSendStarted?: () => void;
  // That send did not go through, and the confirmation is still open
  onSendBlocked?: () => void;
  onUncertainFailure?: () => void;
  onPreActionsUncertain?: () => void;
  onSubmitted?: (
    data: ISendTxOnSuccessData[],
    options?: { lateAfterSettlement: boolean },
  ) => void;
  onConfirmSuccess?: () => void;
}): Promise<IEarnTxConfirmResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let sending = false;
    const preActions = createEarnPreActionTracker();
    const notifyUncertain = () => {
      if (settled) return;
      if (sending) onUncertainFailure?.();
      else if (preActions.mayHaveSideEffects) onPreActionsUncertain?.();
    };

    const resolveOnce = (result: IEarnTxConfirmResult) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    };
    function onAbort() {
      notifyUncertain();
      resolveOnce({ status: 'cancel' });
    }
    // The form this confirmation belongs to has moved on
    const isStale = () =>
      settled ||
      Boolean(signal?.aborted) ||
      Boolean(params.isNavigationCurrent && !params.isNavigationCurrent());
    // Such a confirmation closes instead of sending
    const closeStale = () =>
      new BeforeSendAbortError('Earn confirmation closed', () => {
        onAbort();
        return true;
      });
    const wrapAbortError = (error: unknown) => {
      if (!(error instanceof BeforeSendAbortError)) return error;
      return new BeforeSendAbortError(error.message, () => {
        const handled = error.onAbort();
        if (handled) onAbort();
        return handled;
      });
    };
    const rollBack = () => {
      if (!sending) return;
      sending = false;
      if (!settled) onSendBlocked?.();
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    void navigationToTxConfirm({
      ...params,
      onBeforePreActions: (...args) => {
        if (isStale()) throw closeStale();
        try {
          const result = params.onBeforePreActions?.(...args);
          if (
            result &&
            typeof (result as Promise<unknown>).then === 'function'
          ) {
            return Promise.resolve(result).catch((error) => {
              throw isStale() ? closeStale() : wrapAbortError(error);
            });
          }
          return result;
        } catch (error) {
          throw isStale() ? closeStale() : wrapAbortError(error);
        }
      },
      onPreActionsLifecycle: (event) => {
        preActions.record(event);
      },
      onBeforeSend: async (sendParams) => {
        preActions.beforeSend(sendParams);
        if (isStale()) throw closeStale();
        try {
          await beforeSendGuard?.(sendParams);
        } catch (error) {
          throw isStale() ? closeStale() : wrapAbortError(error);
        }
        if (isStale() || (canSendNow && !canSendNow())) throw closeStale();
        try {
          onSendStarted?.();
        } catch {
          throw closeStale();
        }
        sending = true;
        // Recording the start can itself end the form's say
        if (isStale() || (canSendNow && !canSendNow())) {
          rollBack();
          throw closeStale();
        }
      },
      onSuccess: (data) => {
        try {
          onSubmitted?.(data, { lateAfterSettlement: settled });
          if (!settled) onConfirmSuccess?.();
        } finally {
          resolveOnce({ status: 'success', data });
        }
      },
      onSafePreSendFail: rollBack,
      onConfirmationFail: () => {
        notifyUncertain();
        if (!onUncertainFailure) rollBack();
      },
      onFail: rejectOnce,
      onCancel: onAbort,
    })
      .then(() => {
        if (params.isNavigationCurrent && !params.isNavigationCurrent()) {
          onAbort();
        }
      })
      .catch(rejectOnce);
  });
}
