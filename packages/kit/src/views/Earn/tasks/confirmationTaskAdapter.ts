import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import type {
  IEarnTransactionTaskAdapter,
  IEarnTransactionTaskPreparation,
} from './transactionTaskController';

type IConfirmationCallbacks<TSuccess, TError> = {
  onSuccess: (data: TSuccess) => void | Promise<void>;
  // The confirmation could not be opened
  onFail: (error: TError) => void;
  // The confirmation was closed with nothing sent
  onCancel: () => void;
  // A send is starting. Throws, closing the confirmation, when its step ended
  // meanwhile
  onSendObserved: () => void;
  // That send did not go through; the confirmation stays open for another
  onSendBlocked: () => void;
  // The same, reporting the failure as onFail does
  onSendFailed: (error: TError) => void;
  // The form this confirmation belongs to has moved on: closes it
  close: () => BeforeSendAbortError;
  onLateBroadcastAccepted: (txid: string) => boolean;
};

/** One adapter instance represents one navigation attempt. */
export function createEarnConfirmationTaskAdapter<
  TIdentity,
  TStep,
  TPrepared,
  TSuccess,
  TError,
>({
  prepare,
  navigate,
  onSuccess,
  onBroadcastAccepted,
  onFail,
  onCancel,
  onObserverError,
  getTxid,
}: {
  prepare: (
    context: Parameters<
      IEarnTransactionTaskAdapter<TIdentity, TStep, TPrepared, never>['prepare']
    >[0],
  ) => Promise<TPrepared>;
  navigate: (
    prepared: TPrepared,
    callbacks: IConfirmationCallbacks<TSuccess, TError>,
  ) => Promise<void>;
  onSuccess?: (data: TSuccess, prepared: TPrepared) => void | Promise<void>;
  onBroadcastAccepted?: (txid: string) => void;
  onFail?: (error: TError, prepared: TPrepared) => void;
  onCancel?: (prepared: TPrepared) => void;
  onObserverError: (error: unknown) => void;
  getTxid: (data: TSuccess) => string | undefined;
}) {
  type IPreparation = IEarnTransactionTaskPreparation<TPrepared, never>;
  let resolveNavigation: (result: 'finished' | 'notStarted') => void = () =>
    undefined;
  let rejectNavigation: (error: unknown) => void = () => undefined;
  let navigationStarted = false;
  let taskStarted = false;
  const navigation = new Promise<'finished' | 'notStarted'>(
    (resolve, reject) => {
      resolveNavigation = resolve;
      rejectNavigation = reject;
    },
  );
  const observe = (update: () => void) => {
    try {
      update();
    } catch (error) {
      try {
        onObserverError(error);
      } catch (reporterError) {
        defaultLogger.staking.page.workflowDiagnostic(
          { flow: 'earn', step: 'notifyTaskObserver' },
          reporterError,
        );
      }
    }
  };
  const adapter: IEarnTransactionTaskAdapter<
    TIdentity,
    TStep,
    TPrepared,
    IPreparation
  > = {
    confirmationLifecycle: 'detached',
    prepare: async (context) => {
      try {
        const prepared = await prepare(context);
        if (context.signal.aborted) resolveNavigation('notStarted');
        else {
          context.signal.addEventListener(
            'abort',
            () => {
              if (!navigationStarted) resolveNavigation('notStarted');
            },
            { once: true },
          );
        }
        return { type: 'confirm', prepared };
      } catch (error) {
        rejectNavigation(error);
        throw error;
      }
    },
    confirm: async ({
      prepared,
      onSubmitted,
      onSendObserved,
      onSendBlocked,
      onConfirmationFailed,
      onConfirmationCancelled,
      onConfirmationSettled,
      onLateBroadcastAccepted,
    }) => {
      navigationStarted = true;
      let observedSuccess = false;
      // Reported once, whichever way the page closes
      let closed = false;
      const cancelled = () => {
        if (closed) return;
        closed = true;
        try {
          onCancel?.(prepared);
        } finally {
          observe(onConfirmationCancelled);
        }
      };
      // The page closes itself on this error and reports no cancel after it
      const close = () =>
        new BeforeSendAbortError('Earn confirmation closed', () => {
          cancelled();
          return true;
        });
      try {
        await navigate(prepared, {
          onSuccess: (data) => {
            if (onConfirmationSettled) {
              if (observedSuccess) return;
              observedSuccess = true;
              let result: void | Promise<void> = undefined;
              let callbackFailed = false;
              try {
                result = onSuccess?.(data, prepared);
              } catch (error) {
                callbackFailed = true;
                throw error;
              } finally {
                let txid = '';
                observe(() => {
                  txid = getTxid(data) ?? '';
                });
                observe(() => {
                  if (onSubmitted(txid) && txid.trim())
                    onBroadcastAccepted?.(txid);
                });
                if (callbackFailed)
                  observe(() => onConfirmationSettled('failed'));
              }
              if (result) {
                return result.then(
                  () => observe(() => onConfirmationSettled('success')),
                  (error) => {
                    observe(() => onConfirmationSettled('failed'));
                    throw error;
                  },
                );
              }
              observe(() => onConfirmationSettled('success'));
              return result;
            }
            try {
              return onSuccess?.(data, prepared);
            } finally {
              let txid = '';
              observe(() => {
                txid = getTxid(data) ?? '';
              });
              observe(() => {
                if (onSubmitted(txid) && txid.trim())
                  onBroadcastAccepted?.(txid);
              });
            }
          },
          onFail: (error) => {
            try {
              onFail?.(error, prepared);
            } finally {
              observe(onConfirmationFailed);
            }
          },
          onCancel: cancelled,
          onSendObserved: () => {
            let open = false;
            observe(() => {
              open = onSendObserved();
            });
            if (!open) throw close();
          },
          onSendBlocked: () => observe(onSendBlocked),
          onSendFailed: (error) => {
            try {
              onFail?.(error, prepared);
            } finally {
              observe(onSendBlocked);
            }
          },
          close,
          onLateBroadcastAccepted: (txid) => {
            let accepted = false;
            observe(() => {
              accepted = onLateBroadcastAccepted(txid);
              if (accepted && txid.trim()) onBroadcastAccepted?.(txid);
            });
            return accepted;
          },
        });
        resolveNavigation('finished');
        return { type: 'detached' };
      } catch (error) {
        rejectNavigation(error);
        throw error;
      }
    },
    waitForFinalStatus: async () => {
      throw new OneKeyLocalError(
        'Confirmation handoff does not check chain status',
      );
    },
    verify: async () => {
      throw new OneKeyLocalError(
        'Confirmation handoff does not verify chain status',
      );
    },
  };
  const start = (runTask: () => Promise<void>) => {
    if (!taskStarted) {
      taskStarted = true;
      try {
        void runTask().then(() => {
          if (!navigationStarted) resolveNavigation('notStarted');
        }, rejectNavigation);
      } catch (error) {
        rejectNavigation(error);
      }
    }
    return navigation;
  };
  return { adapter, navigation, start };
}
