import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import type { reserveEarnFundingContinuation } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingContinuation';
import { EarnFundingUnavailableError } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingRegistry';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

export type IStakeFundingGuard = NonNullable<
  ReturnType<typeof reserveEarnFundingContinuation>
>;

/**
 * The deposit confirmation that spends a funded receipt (what a swap or a
 * wrap brought). The receipt is claimed as a send starts. It is free again
 * when the confirmation closes with nothing sent, and stays on record, with
 * the send's uuid, when a send may be out.
 */
export function withStakeFundingConfirmation({
  navigationToTxConfirm,
  guard,
  onFundingError,
}: {
  navigationToTxConfirm: INavigate;
  guard: IStakeFundingGuard;
  onFundingError: (error: unknown) => void;
}): INavigate {
  return async (params) => {
    // Wrapping and approvals use their existing task state, independently
    // of the deposit whose confirmation consumes the funded receipt.
    if (!params.encodedTx || params.wrappedInfo || params.approvesInfo?.length)
      return navigationToTxConfirm(params);

    // A send of this confirmation is under way
    let sending = false;
    // A send ended without a result
    let uncertain = false;
    let sent = false;
    let ended = false;
    const end = () => {
      if (ended || sent) return;
      ended = true;
      void (
        sending || uncertain ? guard.onUncertain() : guard.onSafeCancel()
      ).catch(onFundingError);
    };
    try {
      await navigationToTxConfirm({
        ...params,
        preserveBatchTxIds: true,
        onSuccess: (data) => {
          sent = true;
          guard.onSent(data);
          return params.onSuccess?.(data);
        },
        onBeforeSend: async (sendParams) => {
          try {
            await guard.beforeSend(sendParams);
            await params.onBeforeSend?.(sendParams);
          } catch (error) {
            // The page closes itself on these, with no cancel to follow
            if (error instanceof BeforeSendAbortError) {
              throw new BeforeSendAbortError(error.message, () => {
                const closed = error.onAbort();
                if (closed) end();
                return closed;
              });
            }
            // A send of this deposit is already on its way
            if (error instanceof EarnFundingUnavailableError) {
              throw new BeforeSendAbortError(error.message, () => {
                end();
                params.onCancel?.();
                return true;
              });
            }
            throw error;
          }
          sending = true;
        },
        // The confirmation never opened
        onFail: (error) => {
          end();
          params.onFail?.(error);
        },
        onConfirmationFail: (error) => {
          if (sending) {
            sending = false;
            uncertain = true;
          }
          (params.onConfirmationFail ?? params.onFail)?.(error);
        },
        onSafePreSendFail: (error) => {
          sending = false;
          (params.onSafePreSendFail ?? params.onFail)?.(error);
        },
        onCancel: () => {
          end();
          params.onCancel?.();
        },
      });
      if (
        params.isNavigationCurrent &&
        !params.isNavigationCurrent() &&
        !sending &&
        !sent &&
        !uncertain &&
        !ended
      ) {
        ended = true;
        await guard.onNotStarted();
      }
    } catch (error) {
      end();
      throw error;
    }
  };
}
