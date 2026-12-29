import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type {
  IApproveInfo,
  IWrappedInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyError } from '@onekeyhq/shared/src/errors';
import { isSwapReviewSigningFailureBeforeBroadcast } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { getBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import type {
  IFeeInfoUnit,
  IFeesInfoUnit,
  ISendSelectedFeeInfo,
} from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';

import { persistBroadcastedSendHistory } from '../../hooks/swapBroadcastSuccess';

export type ITwapFeePresetIndex = 0 | 1 | 2;

// Preview, initial submission and a same-payload retry must use the same
// fee selection, including networks that return fewer than three presets.
export function selectTwapFee(
  {
    common,
    gas,
    gasEIP1559,
  }: Pick<IFeesInfoUnit, 'common' | 'gas' | 'gasEIP1559'>,
  index: ITwapFeePresetIndex,
): IFeeInfoUnit {
  return {
    common,
    gas: gas?.[index] ?? gas?.[1] ?? gas?.[0],
    gasEIP1559: gasEIP1559?.[index] ?? gasEIP1559?.[1] ?? gasEIP1559?.[0],
  };
}

export function calculateTwapFee(
  feeInfo: IFeeInfoUnit,
  txSize?: number,
): ISendSelectedFeeInfo {
  const calc = calculateFeeForSend({
    feeInfo,
    nativeTokenPrice: feeInfo.common?.nativeTokenPrice ?? 0,
    txSize,
  });
  return {
    feeInfo,
    total: calc.total,
    totalNative: calc.totalNative,
    totalFiat: calc.totalFiat,
    totalNativeForDisplay: calc.totalNativeForDisplay,
    totalFiatForDisplay: calc.totalFiatForDisplay,
  };
}

export interface ISendTwapDirectTransactionParams {
  networkId: string;
  accountId: string;
  userAddress: string;
  feePresetIndex?: ITwapFeePresetIndex;
  prevNonce?: number;
  encodedTx?: IEncodedTx;
  approveInfo?: IApproveInfo;
  wrappedInfo?: IWrappedInfo;
  cancelAttempt?: {
    orderId: string;
    onSubmission: (txid: string) => void;
  };
  wrapAttempt?: {
    uuid: string;
    onSubmission: (
      result: ISendTwapDirectTransactionResult | undefined,
    ) => void;
  };
}

export interface ISendTwapDirectTransactionResult {
  txid: string;
  nonce?: number;
  replay?: {
    send: () => Promise<ISendTwapDirectTransactionResult>;
    fee: ISendSelectedFeeInfo;
  };
}

export function isTwapUserCancelledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const info = error as Record<string, unknown>;
  if (
    info.name === EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
    info.className === EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
    info.code === HardwareErrorCode.ActionCancelled ||
    info.code === HardwareErrorCode.PinCancelled ||
    info.key === 'global.cancel' ||
    info.code === 4001
  ) {
    return true;
  }
  const message = String(info.message ?? '').toLowerCase();
  return (
    message.includes('user_cancelled') ||
    message.includes('user cancelled') ||
    message.includes('user canceled') ||
    message.includes('user rejected') ||
    message.includes('user denied') ||
    message.includes('action cancelled')
  );
}

export function getSafeTwapErrorToastTitle(
  error: unknown,
  fallbackTitle: string,
): string {
  if (error instanceof OneKeyError && error.message) {
    return error.message;
  }
  return fallbackTitle;
}

export async function sendTwapDirectTransaction({
  networkId,
  accountId,
  userAddress,
  feePresetIndex = 1,
  prevNonce,
  encodedTx,
  approveInfo,
  wrappedInfo,
  wrapAttempt,
  cancelAttempt,
}: ISendTwapDirectTransactionParams): Promise<ISendTwapDirectTransactionResult> {
  if (approveInfo || wrappedInfo) {
    await backgroundApiProxy.serviceSwap.assertTwapDirectTxAllowed?.({
      networkId,
      spender: approveInfo?.spender,
      approveAmount: approveInfo?.amount,
      isMaxApprove: approveInfo?.isMax,
      wrapContract: wrappedInfo?.contract,
    });
  }
  const prepared =
    await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
      networkId,
      accountId,
      encodedTx,
      approveInfo,
      wrappedInfo,
      prevNonce,
      isInternalSwap: true,
    });
  // Keep the background broadcast record addressable even if the bridge
  // disconnects before it can return the transaction hash.
  const unsignedTx =
    wrappedInfo && wrapAttempt
      ? { ...prepared, uuid: wrapAttempt.uuid }
      : prepared;

  const builtEstimateParams =
    await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
      networkId,
      accountId,
      encodedTx: unsignedTx.encodedTx,
    });

  const feeResp = await backgroundApiProxy.serviceGas.estimateFee({
    ...builtEstimateParams,
    accountAddress: userAddress,
    networkId,
    accountId,
    scenario: 'swap',
  });

  const feeInfoUnit = selectTwapFee(feeResp, feePresetIndex);

  const updatedUnsignedTx =
    await backgroundApiProxy.serviceSend.updateUnsignedTx({
      networkId,
      accountId,
      unsignedTx,
      feeInfo: feeInfoUnit,
    });

  const stageFeeInfo = calculateTwapFee(
    feeInfoUnit,
    updatedUnsignedTx.txSize ?? unsignedTx.txSize,
  );

  await backgroundApiProxy.serviceSend.precheckUnsignedTxs({
    networkId,
    accountId,
    unsignedTxs: [updatedUnsignedTx],
    precheckTiming: ESendPreCheckTimingEnum.Confirm,
    feeInfos: [stageFeeInfo],
  });

  await backgroundApiProxy.serviceTransaction.verifyTransaction({
    networkId,
    accountId,
    verifyTxTasks: ['feeInfo'],
    verifyTxFeeInfoParams: {
      feeAmount: stageFeeInfo.totalNative,
      feeTokenSymbol: feeResp.common?.nativeSymbol ?? '',
      doubleConfirm: true,
    },
    encodedTx: updatedUnsignedTx.encodedTx,
  });

  // Keep the reviewed fee and transaction for a user-initiated replay.
  // Only the background has the signed bytes, and it must match the hash.
  const submit = async (
    twapWrapReplayTxId?: string,
  ): Promise<ISendTwapDirectTransactionResult> => {
    const signedTx = await backgroundApiProxy.serviceSend
      .signAndSendTransaction({
        networkId,
        accountId,
        unsignedTx: updatedUnsignedTx,
        signOnly: false,
        ...(cancelAttempt && { twapCancelOrderId: cancelAttempt.orderId }),
        ...(wrapAttempt && {
          isTwapWrap: true,
          twapWrapReplayTxId,
          preserveBroadcastTxIdOnError: true,
        }),
        stageFeeInfo,
      })
      .catch((error: unknown) => {
        if (wrapAttempt) {
          const context = getBroadcastTxContext(error, networkId);
          const rejectedBeforeSend = accountUtils.isExternalAccount({
            accountId,
          })
            ? isTwapUserCancelledError(error)
            : isSwapReviewSigningFailureBeforeBroadcast(error);
          if (
            context &&
            (!twapWrapReplayTxId || twapWrapReplayTxId === context.txId)
          ) {
            const { txId } = context;
            wrapAttempt.onSubmission({
              txid: txId,
              ...(context.replayTwapWrap && {
                replay: {
                  send: () => submit(txId),
                  fee: stageFeeInfo,
                },
              }),
            });
          } else if (!twapWrapReplayTxId && !rejectedBeforeSend) {
            wrapAttempt.onSubmission(undefined);
          }
        }
        throw error;
      });
    wrapAttempt?.onSubmission({ txid: signedTx.txid });
    // The background has recorded the cancellation. History can take longer.
    cancelAttempt?.onSubmission(signedTx.txid);

    await persistBroadcastedSendHistory({
      buildDecodedTx: () =>
        backgroundApiProxy.serviceSend.buildDecodedTx({
          networkId,
          accountId,
          unsignedTx: updatedUnsignedTx,
          signedTx,
          feeInfo: stageFeeInfo,
          saveToLocalHistory: true,
        }),
      saveHistory: (decodedTx) =>
        backgroundApiProxy.serviceHistory.saveSendConfirmHistoryTxs({
          networkId,
          accountId,
          data: {
            signedTx,
            decodedTx,
            approveInfo: updatedUnsignedTx.approveInfo,
            feeInfo: feeInfoUnit,
          },
        }),
    });

    return {
      txid: signedTx.txid,
      // A replay used the original payload. Its replacement's nonce was never spent.
      nonce: signedTx.isReplayedPayload ? undefined : updatedUnsignedTx.nonce,
    };
  };
  return submit();
}
