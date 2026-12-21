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
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';

import { persistBroadcastedSendHistory } from '../../hooks/swapBroadcastSuccess';

export type ITwapFeePresetIndex = 0 | 1 | 2;

export interface ISendTwapDirectTransactionParams {
  networkId: string;
  accountId: string;
  userAddress: string;
  feePresetIndex?: ITwapFeePresetIndex;
  prevNonce?: number;
  encodedTx?: IEncodedTx;
  approveInfo?: IApproveInfo;
  wrappedInfo?: IWrappedInfo;
  wrapAttempt?: {
    uuid: string;
    onSubmission: (txid: string | undefined) => void;
  };
}

export interface ISendTwapDirectTransactionResult {
  txid: string;
  nonce?: number;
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

  const feeInfoUnit: IFeeInfoUnit = {
    common: feeResp.common,
    gas: feeResp.gas?.[feePresetIndex] ?? feeResp.gas?.[1] ?? feeResp.gas?.[0],
    gasEIP1559:
      feeResp.gasEIP1559?.[feePresetIndex] ??
      feeResp.gasEIP1559?.[1] ??
      feeResp.gasEIP1559?.[0],
  };

  const updatedUnsignedTx =
    await backgroundApiProxy.serviceSend.updateUnsignedTx({
      networkId,
      accountId,
      unsignedTx,
      feeInfo: feeInfoUnit,
    });

  const calc = calculateFeeForSend({
    feeInfo: feeInfoUnit,
    nativeTokenPrice: feeResp.common?.nativeTokenPrice ?? 0,
    txSize: updatedUnsignedTx.txSize ?? unsignedTx.txSize,
  });

  const stageFeeInfo = {
    feeInfo: feeInfoUnit,
    total: calc.total,
    totalNative: calc.totalNative,
    totalFiat: calc.totalFiat,
    totalNativeForDisplay: calc.totalNativeForDisplay,
    totalFiatForDisplay: calc.totalFiatForDisplay,
  };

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
      feeAmount: calc.totalNative,
      feeTokenSymbol: feeResp.common?.nativeSymbol ?? '',
      doubleConfirm: true,
    },
    encodedTx: updatedUnsignedTx.encodedTx,
  });

  const signedTx = await backgroundApiProxy.serviceSend
    .signAndSendTransaction({
      networkId,
      accountId,
      unsignedTx: updatedUnsignedTx,
      signOnly: false,
      ...(wrapAttempt && {
        isTwapWrap: true,
        preserveBroadcastTxIdOnError: true,
      }),
      stageFeeInfo,
    })
    .catch((error: unknown) => {
      if (wrapAttempt) {
        const context = getBroadcastTxContext(error, networkId);
        const rejectedBeforeSend = accountUtils.isExternalAccount({ accountId })
          ? isTwapUserCancelledError(error)
          : isSwapReviewSigningFailureBeforeBroadcast(error);
        if (context || !rejectedBeforeSend) {
          wrapAttempt.onSubmission(context?.txId);
        }
      }
      throw error;
    });
  wrapAttempt?.onSubmission(signedTx.txid);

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
}
