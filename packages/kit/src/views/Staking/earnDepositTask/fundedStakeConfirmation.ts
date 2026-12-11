import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import type { reserveEarnFundingContinuation } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingContinuation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { SafePreActionsGuardError } from '@onekeyhq/shared/src/errors/SafePreActionsGuardError';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

export type IStakeFundingGuard = NonNullable<
  ReturnType<typeof reserveEarnFundingContinuation>
>;

const fundingPreActions = new WeakMap<
  IStakeFundingGuard,
  {
    outstanding: Set<string>;
    released: boolean;
    owner?: symbol;
    sendOwner?: symbol;
  }
>();

export function withStakeFundingConfirmation({
  navigationToTxConfirm,
  guard,
  onFundingError,
  intl,
}: {
  navigationToTxConfirm: INavigate;
  guard: IStakeFundingGuard;
  onFundingError: (error: unknown) => void;
  intl: IntlShape;
}): INavigate {
  let sharedPreActions = fundingPreActions.get(guard);
  if (!sharedPreActions) {
    sharedPreActions = { outstanding: new Set(), released: false };
    fundingPreActions.set(guard, sharedPreActions);
  }
  const shared = sharedPreActions;
  return async (params) => {
    if (shared.owner || shared.released)
      throw new OneKeyLocalError(
        intl.formatMessage({
          // A released receipt has to be reviewed again; one in use first
          // has to settle
          id: shared.released
            ? ETranslations.privacy_error_review_expired__msg
            : ETranslations.privacy_error_pending_send__msg,
        }),
      );
    // Wrapping and approvals use their existing task state, independently
    // of the deposit whose confirmation consumes the funded receipt.
    if (!params.encodedTx || params.wrappedInfo || params.approvesInfo?.length)
      return navigationToTxConfirm(params);

    const confirmationOwner = Symbol('funded-confirmation');
    shared.owner = confirmationOwner;
    let sendObserved = false;
    let guardEntered = false;
    let closed = false;
    let blockedRetry = false;
    let uncertain = false;
    let released = false;
    const preActions = new Map<string, 'running' | 'safe' | 'unsafe'>();
    const invokeFunding = (operation: () => Promise<void>) => {
      try {
        void operation().catch(onFundingError);
      } catch (error) {
        onFundingError(error);
      }
    };
    const release = () => {
      closed = true;
      if (released) return;
      released = true;
      shared.released = true;
      invokeFunding(guard.onSafeCancel);
    };
    const markUncertain = () => {
      if (uncertain) return;
      uncertain = true;
      invokeFunding(guard.onUncertain);
    };
    const settleClosed = () => {
      closed = true;
      if (
        sendObserved ||
        Boolean(shared.sendOwner) ||
        shared.outstanding.size > 0 ||
        [...preActions.values()].some((status) => status !== 'safe')
      ) {
        markUncertain();
      } else {
        release();
      }
    };
    try {
      await navigationToTxConfirm({
        ...params,
        preserveBatchTxIds: true,
        onSuccess: (data) => {
          guard.onSent(data);
          return params.onSuccess?.(data);
        },
        onPreActionsLifecycle: (event) => {
          if (
            event.status === 'noSideEffect' &&
            !preActions.has(event.attemptId)
          )
            return;
          if (event.status === 'started') {
            if (
              shared.released ||
              shared.owner !== confirmationOwner ||
              (shared.sendOwner && shared.sendOwner !== confirmationOwner) ||
              (shared.outstanding.size > 0 &&
                !shared.outstanding.has(event.attemptId))
            )
              throw new SafePreActionsGuardError(
                'Another pre-action is unresolved',
              );
            shared.outstanding.add(event.attemptId);
            if (!preActions.has(event.attemptId))
              preActions.set(event.attemptId, 'running');
          } else if (preActions.get(event.attemptId) === 'running') {
            preActions.set(
              event.attemptId,
              event.status === 'noSideEffect' ? 'safe' : 'unsafe',
            );
            if (event.status === 'noSideEffect')
              shared.outstanding.delete(event.attemptId);
          } else if (!preActions.has(event.attemptId)) {
            preActions.set(event.attemptId, 'unsafe');
            shared.outstanding.add(event.attemptId);
          }
          if (closed) settleClosed();
          params.onPreActionsLifecycle?.(event);
        },
        onBeforeSend: async (sendParams) => {
          if (
            closed ||
            guardEntered ||
            shared.released ||
            shared.owner !== confirmationOwner ||
            (shared.sendOwner && shared.sendOwner !== confirmationOwner) ||
            [...shared.outstanding].some((id) => !preActions.has(id))
          ) {
            blockedRetry = true;
            throw new OneKeyLocalError('Stake confirmation closed');
          }
          guardEntered = true;
          shared.sendOwner = confirmationOwner;
          try {
            await guard.beforeSend(sendParams);
            if (closed || shared.released || shared.owner !== confirmationOwner)
              throw new OneKeyLocalError('Stake confirmation closed');
            await params.onBeforeSend?.(sendParams);
            if (closed || shared.released || shared.owner !== confirmationOwner)
              throw new OneKeyLocalError('Stake confirmation closed');
            sendObserved = true;
          } finally {
            if (!sendObserved && shared.sendOwner === confirmationOwner) {
              shared.sendOwner = undefined;
              if (closed) settleClosed();
            }
          }
        },
        onFail: (error) => {
          settleClosed();
          params.onFail?.(error);
        },
        onConfirmationFail: (error) => {
          sendObserved = true;
          closed = true;
          markUncertain();
          (params.onConfirmationFail ?? params.onFail)?.(error);
        },
        onSafePreSendFail: (error) => {
          if (shared.sendOwner === confirmationOwner)
            shared.sendOwner = undefined;
          if (guardEntered && !closed && !blockedRetry) {
            sendObserved = false;
            settleClosed();
          }
          (params.onSafePreSendFail ?? params.onFail)?.(error);
        },
        onCancel: () => {
          settleClosed();
          params.onCancel?.();
        },
      });
      if (
        params.isNavigationCurrent &&
        !params.isNavigationCurrent() &&
        !sendObserved
      ) {
        if (preActions.size || shared.outstanding.size || shared.sendOwner)
          settleClosed();
        else {
          shared.released = true;
          await guard.onNotStarted();
        }
      }
    } catch (error) {
      if (
        sendObserved ||
        preActions.size ||
        shared.outstanding.size ||
        shared.sendOwner
      )
        settleClosed();
      else {
        shared.released = true;
        await guard.onSafeCancel();
      }
      throw error;
    }
  };
}
