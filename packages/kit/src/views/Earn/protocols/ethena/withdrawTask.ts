import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { createEarnConfirmationTaskAdapter } from '../../tasks/confirmationTaskAdapter';
import { createEarnWorkflowTaskController } from '../../tasks/earnWorkflowTaskController';
import { createEarnWorkflowTask } from '../../tasks/earnWorkflowTaskState';
import { createLateEarnOrderRecorder } from '../../tasks/lateEarnOrderRecorder';

import { getEthenaWithdrawSteps } from './withdrawPlan';

import type { IEarnTaskScope } from '../../tasks/earnTaskPlan';
import type { IEarnWorkflowTaskStep } from '../../tasks/earnWorkflowTaskState';
import type { IEarnWithdrawTransaction } from '../withdrawProtocol';

type ITransactionStep = Exclude<
  IEarnWorkflowTaskStep,
  { kind: 'sign' | 'external' | 'wait' }
>;
type IPrepared = IEarnWithdrawTransaction;
type IStage = 'swap' | 'unstake';
export type IEthenaWithdrawContext = { swapTxid?: string };
type IContext = IEthenaWithdrawContext;
type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

export function createEthenaWithdrawAdapters<TIdentity extends IEarnTaskScope>({
  identity,
  signal,
  prepare,
  navigate,
  isActionCurrent,
  isSendCurrent,
  verifyBeforeSend,
  isExpectedCancellation,
  onSubmitted,
  waitForSwap,
  onUnknownSwap,
  onUnknownUnstake,
  onLateUnstakeBroadcast,
  onUnstakeSend,
  onUnstakeSendBlocked,
  onSwapSend,
  onSwapSendBlocked,
  onRetryBlocked,
  onFail,
  onObserverError,
  resolveResult,
  rejectResult,
}: Omit<IEthenaWithdrawTaskParams<TIdentity>, 'taskId' | 'resumeUnstake'> & {
  resolveResult: (result: boolean) => void;
  rejectResult: (error: unknown) => void;
}) {
  const recordLateOrder = createLateEarnOrderRecorder();
  const getAdapter: Parameters<
    typeof createEarnWorkflowTaskController<TIdentity, IContext, IPrepared>
  >[0]['getAdapter'] = (step) => {
    if (step.id === 'settlement' && step.kind === 'wait') {
      return {
        kind: 'wait',
        run: async ({ context }) => {
          if (!(await waitForSwap(context.swapTxid))) {
            resolveResult(false);
            return { type: 'unknown' };
          }
          return { type: 'completed', context };
        },
      };
    }
    if (
      (step.id !== 'swap' || step.kind !== 'swap') &&
      (step.id !== 'unstake' || step.kind !== 'protocol')
    ) {
      throw new OneKeyLocalError('Invalid Ethena withdrawal step');
    }
    const stage: IStage = step.id === 'swap' ? 'swap' : 'unstake';
    let sendObserved = false;
    // A known pre-send failure (a cancelled password or device) leaves the
    // page open for another try; closing the page then ends the attempt with
    // that failure rather than leaving the step unknown.
    let safeFailure: Error | undefined;
    const confirmation = createEarnConfirmationTaskAdapter<
      typeof identity,
      ITransactionStep,
      IPrepared,
      ISendTxOnSuccessData[],
      Error
    >({
      prepare: async () => prepare(stage),
      navigate: async (prepared, callbacks) => {
        let callbackStarted = false;
        // The page stays open after a failed send whose outcome is unknown,
        // but this attempt has already ended: a resend would not reach the
        // settlement or withdrawal steps and could repeat the transaction.
        const assertAttemptOpen = () => {
          if (callbackStarted)
            throw new BeforeSendAbortError(
              'Earn withdrawal outcome unknown',
              () => {
                onRetryBlocked?.();
                return true;
              },
            );
        };
        try {
          await navigate({
            encodedTx: prepared.encodedTx,
            stakingInfo: prepared.stakeInfo,
            isNavigationCurrent: () =>
              !signal?.aborted && (isActionCurrent?.() ?? true),
            onBeforeSend: verifyBeforeSend
              ? async () => {
                  assertAttemptOpen();
                  if (signal?.aborted || (isSendCurrent && !isSendCurrent()))
                    throw new OneKeyLocalError('Earn withdrawal expired');
                  await verifyBeforeSend();
                  if (signal?.aborted || (isSendCurrent && !isSendCurrent()))
                    throw new OneKeyLocalError('Earn withdrawal expired');
                  if (stage === 'swap' && !sendObserved) onSwapSend();
                  if (stage === 'unstake' && !sendObserved) onUnstakeSend?.();
                  sendObserved = true;
                  safeFailure = undefined;
                  callbacks.onSendObserved();
                }
              : () => {
                  assertAttemptOpen();
                  if (signal?.aborted || (isSendCurrent && !isSendCurrent()))
                    throw new OneKeyLocalError('Earn withdrawal expired');
                  if (stage === 'swap' && !sendObserved) onSwapSend();
                  if (stage === 'unstake' && !sendObserved) onUnstakeSend?.();
                  sendObserved = true;
                  safeFailure = undefined;
                  callbacks.onSendObserved();
                },
            // Nothing went out (a password or the device turned it down):
            // the page stays open and its Confirm carries on this attempt,
            // which ends only when the page closes
            onSafePreSendFail: (error) => {
              if (callbackStarted) return;
              if (sendObserved) {
                sendObserved = false;
                if (stage === 'swap') onSwapSendBlocked?.();
                if (stage === 'unstake') onUnstakeSendBlocked?.();
              }
              safeFailure = error;
              onFail?.(error);
            },
            onSuccess: (data) => {
              callbackStarted = true;
              return callbacks.onSuccess(data);
            },
            onLateBroadcastAccepted: async (fact) => {
              if (
                fact.accountId !== identity.accountId ||
                fact.networkId !== identity.networkId ||
                !fact.uuid.trim()
              )
                return;
              const accepted = callbacks.onLateBroadcastAccepted(fact.txid);
              if (stage === 'unstake' && onLateUnstakeBroadcast) {
                try {
                  const handled = await onLateUnstakeBroadcast(
                    fact.txid,
                    accepted,
                    prepared.stakeInfo,
                  );
                  if (handled || !accepted) return;
                } catch (error) {
                  onObserverError(error);
                  return;
                }
              }
              if (!accepted) return;
              const recordingResult = await recordLateOrder({
                fact,
                accountId: identity.accountId,
                networkId: identity.networkId,
                stakeInfo: prepared.stakeInfo,
              });
              if (stage === 'swap') onUnknownSwap(fact.txid);
              if (
                recordingResult !== 'synced' &&
                recordingResult !== 'notTracked' &&
                recordingResult !== 'superseded'
              ) {
                onObserverError(
                  new OneKeyLocalError('Unable to record late Earn order'),
                );
              }
            },
            onFail: (error) => {
              if (callbackStarted) return;
              callbackStarted = true;
              callbacks.onFail(error);
            },
            onConfirmationFail: (error) => {
              if (callbackStarted) return;
              callbackStarted = true;
              callbacks.onFail(error);
            },
            onCancel: () => {
              if (callbackStarted) return;
              callbackStarted = true;
              // The step saw the send start before that failure stopped it
              if (safeFailure) callbacks.onFail(safeFailure);
              else callbacks.onCancel();
            },
          });
        } catch (error) {
          if (!callbackStarted) callbacks.onFail(error as Error);
        }
      },
      onSuccess: async (data, prepared) => {
        try {
          await onSubmitted(stage, data, prepared.stakeInfo);
          if (stage === 'unstake') resolveResult(true);
        } catch (error) {
          rejectResult(error);
          throw error;
        }
      },
      onFail: (error) => {
        if (stage === 'swap' && sendObserved) onUnknownSwap();
        if (stage === 'unstake' && sendObserved) onUnknownUnstake?.();
        try {
          // The page already reported a known pre-send failure
          if (error !== safeFailure) onFail?.(error);
        } catch (callbackError) {
          rejectResult(callbackError);
          return;
        }
        resolveResult(stage === 'unstake');
      },
      onCancel: () => {
        if (stage === 'swap' && sendObserved) onUnknownSwap();
        if (stage === 'unstake' && sendObserved) onUnknownUnstake?.();
        resolveResult(stage === 'unstake');
      },
      onObserverError,
      getTxid: (data) =>
        data[0]?.signedTx?.txid?.trim() || data[0]?.decodedTx?.txid?.trim(),
      failureCertainty: (error) =>
        error === safeFailure ? 'beforeSend' : 'unknown',
      cancellationCertainty: () => (sendObserved ? 'unknown' : 'beforeSend'),
    });
    void confirmation.navigation.catch((error: unknown) => {
      if (isExpectedCancellation?.(error)) resolveResult(false);
      else rejectResult(error);
    });
    return {
      kind: 'transaction',
      adapter: confirmation.adapter,
      handoffOnSubmit: true,
      ...(stage === 'swap' ? { continueAfterMissingTxid: 'settlement' } : {}),
      submittedContext: (context, txid) => ({ ...context, swapTxid: txid }),
    };
  };
  return getAdapter;
}

type IEthenaWithdrawTaskParams<TIdentity extends IEarnTaskScope> = {
  taskId: string;
  identity: TIdentity;
  resumeUnstake: boolean;
  signal?: AbortSignal;
  prepare: (stage: IStage) => Promise<IPrepared>;
  navigate: INavigate;
  isActionCurrent?: () => boolean;
  isSendCurrent?: () => boolean;
  verifyBeforeSend?: () => Promise<void>;
  isExpectedCancellation?: (error: unknown) => boolean;
  onSubmitted: (
    stage: IStage,
    data: ISendTxOnSuccessData[],
    stakeInfo?: IStakingInfo,
  ) => Promise<void>;
  waitForSwap: (txid?: string) => Promise<boolean>;
  onUnknownSwap: (txid?: string) => void;
  onUnknownUnstake?: () => void;
  onLateUnstakeBroadcast?: (
    txid: string,
    accepted: boolean,
    stakeInfo?: IStakingInfo,
  ) => boolean | void | Promise<boolean | void>;
  onUnstakeSend?: () => void;
  onUnstakeSendBlocked?: () => void;
  onSwapSend: () => void;
  onSwapSendBlocked?: () => void;
  /** Explains why a resend from a stale confirmation page closed it. */
  onRetryBlocked?: () => void;
  onFail?: (error: Error) => void;
  onObserverError: (error: unknown) => void;
};

/** Builds the Pendle cooldown steps without owning a workflow controller. */
export function createEthenaWithdrawFragment<TIdentity extends IEarnTaskScope>({
  identity,
  resumeUnstake,
  signal,
  prepare,
  navigate,
  isActionCurrent,
  isSendCurrent,
  verifyBeforeSend,
  isExpectedCancellation,
  onSubmitted,
  waitForSwap,
  onUnknownSwap,
  onUnknownUnstake,
  onLateUnstakeBroadcast,
  onUnstakeSend,
  onUnstakeSendBlocked,
  onSwapSend,
  onSwapSendBlocked,
  onRetryBlocked,
  onFail,
  onObserverError,
}: Omit<IEthenaWithdrawTaskParams<TIdentity>, 'taskId'>) {
  let resolveResult: (result: boolean) => void = () => undefined;
  let rejectResult: (error: unknown) => void = () => undefined;
  const result = new Promise<boolean>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const getAdapter = createEthenaWithdrawAdapters({
    identity,
    signal,
    prepare,
    navigate,
    isActionCurrent,
    isSendCurrent,
    verifyBeforeSend,
    isExpectedCancellation,
    onSubmitted,
    waitForSwap,
    onUnknownSwap,
    onUnknownUnstake,
    onLateUnstakeBroadcast,
    onUnstakeSend,
    onUnstakeSendBlocked,
    onSwapSend,
    onSwapSendBlocked,
    onRetryBlocked,
    onFail,
    onObserverError,
    resolveResult,
    rejectResult,
  });
  return {
    identity,
    steps: getEthenaWithdrawSteps(resumeUnstake),
    getAdapter,
    result,
    cancel: () => resolveResult(false),
    fail: rejectResult,
  };
}

/** The provider supplies the existing protocol-specific build and settlement operations. */
export async function runEthenaWithdrawTask<TIdentity extends IEarnTaskScope>({
  taskId,
  ...params
}: IEthenaWithdrawTaskParams<TIdentity>) {
  const { identity, signal, isActionCurrent } = params;
  const fragment = createEthenaWithdrawFragment(params);
  const task = createEarnWorkflowTask({
    taskId,
    identity,
    steps: fragment.steps,
  });
  const controller = createEarnWorkflowTaskController<
    typeof identity,
    IContext,
    IPrepared
  >({
    task,
    initialContext: {},
    isCurrent: () => !signal?.aborted && (isActionCurrent?.() ?? true),
    expiredMessage: 'Earn withdrawal expired',
    onAsyncError: fragment.fail,
    getAdapter: fragment.getAdapter,
  });
  const abort = () => {
    controller.cancel();
    fragment.cancel();
  };
  const unsubscribe = controller.subscribe(() => {
    if (!(isActionCurrent?.() ?? true)) fragment.cancel();
  });
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) abort();
    else {
      void controller.run().then(() => {
        const snapshot = controller.getTask();
        const step = snapshot.steps[snapshot.currentStepIndex];
        if (
          !(isActionCurrent?.() ?? true) ||
          !step ||
          step.status.type === 'cancelled' ||
          step.status.type === 'failed'
        ) {
          fragment.cancel();
        }
      }, fragment.fail);
    }
    return await fragment.result;
  } finally {
    unsubscribe();
    signal?.removeEventListener('abort', abort);
  }
}
