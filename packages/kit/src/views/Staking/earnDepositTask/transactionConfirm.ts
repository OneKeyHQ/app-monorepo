import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { SafePreActionsGuardError } from '@onekeyhq/shared/src/errors/SafePreActionsGuardError';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isHardwareErrorByCode } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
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

export function waitForEarnTransactionConfirm({
  navigationToTxConfirm,
  expiredMessage,
  signal,
  beforeSendGuard,
  canSendNow,
  allowDeviceRejectionRetry,
  allowManualResubmission,
  onSendStarted,
  onSendBlocked,
  onSubmitted,
  onConfirmSuccess,
  onUncertainFailure,
  onPreActionsUncertain,
  onSafeCancel,
  onCancelledPreActionsPending,
  onCancelledPreActionsResolvedSafe,
  ...params
}: ITransactionParams & {
  navigationToTxConfirm: INavigateToTxConfirm;
  expiredMessage: string;
  signal?: AbortSignal;
  beforeSendGuard?: (
    params?: Parameters<
      NonNullable<Parameters<INavigateToTxConfirm>[0]['onBeforeSend']>
    >[0],
  ) => Promise<void>;
  canSendNow?: () => boolean;
  allowDeviceRejectionRetry?: boolean;
  allowManualResubmission?: boolean;
  onSendStarted?: () => void;
  onSendBlocked?: () => void;
  onSubmitted?: (
    data: ISendTxOnSuccessData[],
    options?: { lateAfterSettlement: boolean },
  ) => void;
  onConfirmSuccess?: () => void;
  onUncertainFailure?: () => void;
  onPreActionsUncertain?: () => void;
  onSafeCancel?: () => void;
  onCancelledPreActionsPending?: (token: string) => void;
  onCancelledPreActionsResolvedSafe?: (token: string) => void;
}): Promise<IEarnTxConfirmResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let sendStarted = false;
    let sendGuardInProgress = false;
    let preActionsUncertainNotified = false;
    let cancellationToken: string | undefined;
    let publishingCancellation = false;
    let cancellationInvalidated = false;
    const preActions = new Map<string, 'running' | 'safe' | 'unsafe'>();
    const hasTrackedUncertainPreActions = () =>
      [...preActions.values()].some((state) => state !== 'safe');
    const hasUncertainPreActions = () =>
      Boolean(onPreActionsUncertain) && hasTrackedUncertainPreActions();
    const notifyUncertainPreActions = () => {
      if (preActionsUncertainNotified || !hasUncertainPreActions()) return;
      preActionsUncertainNotified = true;
      onPreActionsUncertain?.();
    };
    const invalidateCancellationEvidence = () => {
      if (!cancellationToken) return;
      cancellationInvalidated = true;
      if (publishingCancellation) return;
      cancellationToken = undefined;
      onPreActionsUncertain?.();
    };
    const resolveCancelledPreActions = () => {
      const token = cancellationToken;
      if (!token || publishingCancellation) return;
      if (cancellationInvalidated || sendStarted || sendGuardInProgress) {
        invalidateCancellationEvidence();
        return;
      }
      if (hasTrackedUncertainPreActions()) return;
      cancellationToken = undefined;
      onCancelledPreActionsResolvedSafe?.(token);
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
      try {
        if (!settled) notifyUncertainPreActions();
        if (!settled && sendStarted) onUncertainFailure?.();
      } finally {
        resolveOnce({ status: 'cancel' });
      }
    }
    const isExpired = () =>
      settled ||
      signal?.aborted ||
      (params.isNavigationCurrent && !params.isNavigationCurrent());
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    void navigationToTxConfirm({
      ...params,
      onPreActionsLifecycle: ({ attemptId, status }) => {
        const previous = preActions.get(attemptId);
        if (status === 'started') {
          if (
            (onPreActionsUncertain ||
              onSafeCancel ||
              onCancelledPreActionsPending) &&
            isExpired()
          ) {
            if (previous) {
              preActions.set(attemptId, 'unsafe');
              invalidateCancellationEvidence();
            } else preActions.set(attemptId, 'safe');
            throw new SafePreActionsGuardError(expiredMessage);
          }
          preActions.set(attemptId, previous ? 'unsafe' : 'running');
        } else if (status === 'noSideEffect' && previous === 'running') {
          preActions.set(attemptId, 'safe');
        } else if (status !== 'noSideEffect' || !previous) {
          preActions.set(attemptId, 'unsafe');
          invalidateCancellationEvidence();
        }
        resolveCancelledPreActions();
      },
      onBeforeSend: (sendParams) => {
        if (!allowManualResubmission) {
          if (isExpired() || sendStarted || sendGuardInProgress)
            throw new OneKeyLocalError(expiredMessage);
          const markSending = () => {
            if (
              isExpired() ||
              sendStarted ||
              sendGuardInProgress ||
              (canSendNow && !canSendNow())
            )
              throw new OneKeyLocalError(expiredMessage);
            sendGuardInProgress = true;
            try {
              onSendStarted?.();
              if (isExpired() || (canSendNow && !canSendNow()))
                throw new OneKeyLocalError(expiredMessage);
              sendStarted = true;
            } catch (error) {
              if (!hasUncertainPreActions()) onSendBlocked?.();
              throw error;
            } finally {
              sendGuardInProgress = false;
            }
          };
          if (beforeSendGuard)
            return beforeSendGuard(sendParams).then(markSending);
          markSending();
          return;
        }
        if (isExpired() || sendGuardInProgress)
          throw new OneKeyLocalError(expiredMessage);
        sendGuardInProgress = true;
        const markSending = () => {
          if (isExpired() || (canSendNow && !canSendNow()))
            throw new OneKeyLocalError(expiredMessage);
          const firstSend = !sendStarted;
          try {
            if (firstSend) onSendStarted?.();
            if (isExpired() || (canSendNow && !canSendNow()))
              throw new OneKeyLocalError(expiredMessage);
            sendStarted = true;
          } catch (error) {
            if (firstSend && !hasUncertainPreActions()) onSendBlocked?.();
            throw error;
          }
        };
        if (beforeSendGuard)
          return Promise.resolve()
            .then(() => beforeSendGuard(sendParams))
            .then(markSending)
            .finally(() => {
              sendGuardInProgress = false;
            });
        try {
          markSending();
        } finally {
          sendGuardInProgress = false;
        }
      },
      onSuccess: (data) => {
        try {
          if (settled) invalidateCancellationEvidence();
          if (!settled || sendStarted)
            onSubmitted?.(data, { lateAfterSettlement: settled });
          if (!settled) onConfirmSuccess?.();
        } finally {
          resolveOnce({ status: 'success', data });
        }
      },
      onSafePreSendFail: (error) => {
        if (settled) invalidateCancellationEvidence();
        if (!settled && hasUncertainPreActions()) {
          try {
            notifyUncertainPreActions();
          } finally {
            rejectOnce(error);
          }
          return;
        }
        if (settled || !sendStarted) return;
        sendStarted = false;
        try {
          onSendBlocked?.();
        } finally {
          rejectOnce(error);
        }
      },
      onFail: (error) => {
        try {
          if (settled) invalidateCancellationEvidence();
          if (!settled) {
            notifyUncertainPreActions();
            const rejectedOnDevice =
              sendStarted &&
              !hasUncertainPreActions() &&
              allowDeviceRejectionRetry &&
              Boolean(onSendBlocked) &&
              isHardwareErrorByCode({
                error: error as IOneKeyError,
                code: HardwareErrorCode.ActionCancelled,
              });
            if (rejectedOnDevice) onSendBlocked?.();
            else onUncertainFailure?.();
          }
        } finally {
          rejectOnce(error);
        }
      },
      onCancel: () => {
        try {
          if (
            !settled &&
            !sendStarted &&
            !sendGuardInProgress &&
            onCancelledPreActionsPending &&
            onCancelledPreActionsResolvedSafe &&
            [...preActions.values()].some((state) => state === 'running') &&
            [...preActions.values()].every((state) => state !== 'unsafe')
          ) {
            const token = generateUUID();
            cancellationToken = token;
            preActionsUncertainNotified = true;
            resolveOnce({ status: 'cancel' });
            publishingCancellation = true;
            try {
              onCancelledPreActionsPending(token);
            } catch (error) {
              cancellationInvalidated = true;
              throw error;
            } finally {
              publishingCancellation = false;
              resolveCancelledPreActions();
            }
            return;
          }
          if (
            !settled &&
            !sendStarted &&
            !sendGuardInProgress &&
            !hasTrackedUncertainPreActions() &&
            onSafeCancel
          ) {
            resolveOnce({ status: 'cancel' });
            onSafeCancel();
            return;
          }
          if (!settled) notifyUncertainPreActions();
          if (!settled && sendStarted) onUncertainFailure?.();
        } finally {
          resolveOnce({ status: 'cancel' });
        }
      },
    })
      .then(() => {
        if (params.isNavigationCurrent && !params.isNavigationCurrent()) {
          onAbort();
        }
      })
      .catch((error: unknown) => {
        try {
          if (settled) invalidateCancellationEvidence();
          else notifyUncertainPreActions();
        } finally {
          rejectOnce(error);
        }
      });
  });
}
