import BigNumber from 'bignumber.js';
import { isObject } from 'lodash';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isGasAccountSubmitResultUnknownError } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type {
  ESwapNetworkFeeLevel,
  IFetchBuildTxResult,
  IFetchQuoteResult,
  ISwapApproveTransaction,
  ISwapGasInfo,
  ISwapPreSwapData,
  ISwapStep,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import type {
  ISwapReviewAnalytics,
  ISwapReviewPreparation,
} from './swapReviewAnalytics';
import type { ESwapReviewRebuildPhase } from './swapReviewRebuildStateMachine';

export const NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE = 1;

export function hasSubmittedSwapReviewOrder(preSwapData: ISwapPreSwapData) {
  const build = preSwapData.swapBuildResultData?.swapInfo?.swapBuildResData;
  const context: unknown = build?.ctx;
  if (!context || typeof context !== 'object') {
    return false;
  }
  return Boolean(
    Reflect.get(context, 'oneInchFusionOrderHash') ||
    (Reflect.get(context, 'cowSwapOrderId') && !build?.tx),
  );
}

export function canRefreshSwapReviewSteps(steps: ISwapStep[]) {
  let hasReadyStep = false;
  for (const step of steps) {
    if (step.submitResultUnknown) {
      return false;
    }
    if (
      step.status === ESwapStepStatus.READY ||
      (step.status === ESwapStepStatus.FAILED && step.canRetry)
    ) {
      if (
        step.orderId ||
        (step.txHash &&
          !(
            step.type === ESwapStepType.APPROVE_TX &&
            step.status === ESwapStepStatus.FAILED &&
            step.approvalConfirmedFailed
          ))
      ) {
        return false;
      }
      hasReadyStep = true;
    } else if (
      hasReadyStep ||
      step.type !== ESwapStepType.APPROVE_TX ||
      step.status !== ESwapStepStatus.SUCCESS ||
      !step.txHash
    ) {
      return false;
    }
  }
  return hasReadyStep;
}

// A refresh replaces the step list. Keep completed approvals scoped to this
// review so a later quote cannot reintroduce them, even after another refresh.
export function createSwapReviewApprovalGuard() {
  let completed: 'reset' | 'approve' | undefined;
  return (
    steps: ISwapStep[],
    nextAllowance: IFetchQuoteResult['allowanceResult'],
  ) => {
    for (const step of steps) {
      if (
        step.type === ESwapStepType.APPROVE_TX &&
        step.status === ESwapStepStatus.SUCCESS &&
        step.txHash
      ) {
        completed = step.isResetApprove ? 'reset' : 'approve';
      }
    }
    // Reject the quote instead of discarding its allowance requirement.
    return (
      !nextAllowance ||
      !completed ||
      (completed === 'reset' && !nextAllowance.shouldResetApprove)
    );
  };
}

export type ISwapStepSignAndSendProgress = {
  hasUncertainSend: boolean;
  succeededCount: number;
  succeededApproveCount: number;
};

export function shouldFallbackSwapStep({
  error,
  stepType,
  signAndSendProgress,
}: {
  error: unknown;
  stepType: ESwapStepType;
  signAndSendProgress: ISwapStepSignAndSendProgress;
}) {
  const hasSubmittedNonApproveTx =
    signAndSendProgress.succeededCount >
    signAndSendProgress.succeededApproveCount;
  const wouldReplaySubmittedTx =
    signAndSendProgress.succeededCount > 0 &&
    stepType !== ESwapStepType.BATCH_APPROVE_SWAP;

  if (
    signAndSendProgress.hasUncertainSend ||
    hasSubmittedNonApproveTx ||
    wouldReplaySubmittedTx
  ) {
    return false;
  }

  const errorInfo = isObject(error) ? (error as Record<string, unknown>) : {};

  return (
    errorInfo.name !== EOneKeyErrorClassNames.OneKeyAppError &&
    errorInfo.name !== EOneKeyErrorClassNames.OneKeyHardwareError &&
    errorInfo.className !== EOneKeyErrorClassNames.OneKeyHardwareError &&
    errorInfo.$isHardwareError !== true &&
    errorInfo.key !== 'global.cancel' &&
    errorInfo.code !== 803 &&
    errorInfo.code !== -99_999 &&
    !String(errorInfo.message ?? '')
      .toLowerCase()
      .includes('reject') &&
    stepType !== ESwapStepType.SIGN_MESSAGE &&
    errorInfo.name !== 'buildSwapApi'
  );
}

// True once any step in this review ended result-unknown (OK-64746). The
// review is then terminal: no step restarts and no second confirm.
export function hasSwapStepSubmitResultUnknown(steps: ISwapStep[]) {
  return steps.some((step) => step.submitResultUnknown);
}

// Which step the review result page reports and whether it shows at all. A
// result-unknown sponsored send on any step ends the review (OK-64746): later
// steps never run, so that step's check-activity result and the Done exit
// must show instead of waiting for the final step to leave READY.
export function resolveSwapReviewResultStep(steps: ISwapStep[]): {
  resultStep: ISwapStep | undefined;
  showResultContent: boolean;
} {
  const resultUnknownStep = steps.find((step) => step.submitResultUnknown);
  if (resultUnknownStep) {
    return { resultStep: resultUnknownStep, showResultContent: true };
  }
  const lastStep = steps[steps.length - 1];
  const failedApprovalIndex =
    lastStep?.status === ESwapStepStatus.READY
      ? steps.findIndex(
          (step) =>
            step.type === ESwapStepType.APPROVE_TX &&
            step.status === ESwapStepStatus.FAILED &&
            step.canRetry &&
            step.errorMessage,
        )
      : -1;
  if (
    failedApprovalIndex >= 0 &&
    steps
      .slice(failedApprovalIndex + 1)
      .every((step) => step.status === ESwapStepStatus.READY)
  ) {
    return {
      resultStep: steps[failedApprovalIndex],
      showResultContent: true,
    };
  }
  return {
    resultStep: lastStep,
    showResultContent:
      !!lastStep &&
      lastStep.status !== ESwapStepStatus.READY &&
      lastStep.status !== ESwapStepStatus.LOADING,
  };
}

// Patch for a step whose send threw. A result-unknown sponsored send is
// pinned as a non-retryable failure with the check-activity copy; every
// other failure keeps its own message and retry rules.
export function buildSwapStepFailurePatch({
  error,
  errorMessage,
  resultUnknownMessage,
}: {
  error: unknown;
  errorMessage?: string;
  resultUnknownMessage: string;
}): Partial<ISwapStep> {
  if (isGasAccountSubmitResultUnknownError(error)) {
    return {
      status: ESwapStepStatus.FAILED,
      errorMessage: resultUnknownMessage,
      canRetry: false,
      submitResultUnknown: true,
    };
  }
  return {
    status: ESwapStepStatus.FAILED,
    errorMessage,
  };
}

export function markSubmittedSwapApprovalsCompleted({
  steps,
  succeededApproveCount,
}: {
  steps: ISwapStep[];
  succeededApproveCount: number;
}) {
  let remainingSucceededApprovals = succeededApproveCount;

  return steps.map((step) => {
    if (
      step.type !== ESwapStepType.APPROVE_TX ||
      remainingSucceededApprovals <= 0
    ) {
      return step;
    }

    remainingSucceededApprovals -= 1;
    return {
      ...step,
      status: ESwapStepStatus.SUCCESS,
    };
  });
}

type INativeBtcSwapTokenIdentity = Pick<ISwapToken, 'isNative' | 'networkId'>;

export function isNativeBitcoinMainnetToken(
  token?: INativeBtcSwapTokenIdentity,
) {
  return Boolean(token?.isNative && networkUtils.isBTCMainnet(token.networkId));
}

export function shouldShowNativeBtcLowSlippageWarning({
  fromToken,
  toToken,
  slippage,
  swapType,
  isSwapPro,
}: {
  fromToken?: INativeBtcSwapTokenIdentity;
  toToken?: INativeBtcSwapTokenIdentity;
  slippage?: number;
  swapType?: ESwapTabSwitchType;
  isSwapPro?: boolean;
}) {
  if (
    isSwapPro ||
    (swapType !== ESwapTabSwitchType.SWAP &&
      swapType !== ESwapTabSwitchType.BRIDGE)
  ) {
    return false;
  }

  const slippageBN = new BigNumber(slippage ?? Number.NaN);
  if (
    !slippageBN.isFinite() ||
    slippageBN.isNegative() ||
    slippageBN.gte(NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE)
  ) {
    return false;
  }

  return (
    isNativeBitcoinMainnetToken(fromToken) ||
    isNativeBitcoinMainnetToken(toToken)
  );
}

export function calculateMinToAmountBySlippage({
  toTokenAmount,
  toTokenDecimals,
  slippage,
}: {
  toTokenAmount?: string;
  toTokenDecimals?: number;
  slippage: number;
}) {
  const toTokenAmountBN = new BigNumber(toTokenAmount ?? Number.NaN);
  const slippageBN = new BigNumber(slippage);
  if (
    !toTokenAmountBN.isFinite() ||
    toTokenAmountBN.isNegative() ||
    !slippageBN.isFinite() ||
    slippageBN.isNegative() ||
    slippageBN.gte(100)
  ) {
    return undefined;
  }

  const minToAmountBN = toTokenAmountBN
    .multipliedBy(new BigNumber(100).minus(slippageBN))
    .dividedBy(100);
  if (
    typeof toTokenDecimals === 'number' &&
    Number.isInteger(toTokenDecimals) &&
    toTokenDecimals >= 0
  ) {
    return minToAmountBN
      .decimalPlaces(toTokenDecimals, BigNumber.ROUND_DOWN)
      .toFixed();
  }
  return minToAmountBN.toFixed();
}

export function invalidateSwapReviewForSlippageChange({
  reviewState,
  slippagePercentage,
}: {
  reviewState: ISwapReviewState;
  slippagePercentage: number;
}): ISwapReviewState {
  const nextMinToAmount = calculateMinToAmountBySlippage({
    toTokenAmount: reviewState.preSwapData.toTokenAmount,
    toTokenDecimals: reviewState.preSwapData.toToken?.decimals,
    slippage: slippagePercentage,
  });
  const minToAmount = nextMinToAmount ?? reviewState.preSwapData.minToAmount;

  return {
    ...reviewState,
    quoteResult: reviewState.quoteResult
      ? {
          ...reviewState.quoteResult,
          slippage: slippagePercentage,
          minToAmount,
          quoteResultCtx: buildCustomSlippageQuoteResultCtx(
            reviewState.quoteResult.quoteResultCtx,
          ),
        }
      : reviewState.quoteResult,
    preSwapData: {
      ...reviewState.preSwapData,
      slippage: slippagePercentage,
      minToAmount,
      swapBuildResultData: undefined,
      netWorkFee: undefined,
      supportNetworkFeeLevel: false,
      estimateNetworkFeeLoading: false,
      requiresSlippageRebuildOnConfirm: true,
    },
  };
}

export type ISwapReviewGasInfoEntry = {
  encodeTx: IEncodedTx;
  gasInfo: ISwapGasInfo;
};

export type ISwapReviewState = {
  steps: ISwapStep[];
  preSwapData: ISwapPreSwapData;
  quoteResult?: IFetchQuoteResult;
};

const CUSTOM_SLIPPAGE_QUOTE_CONTEXT_KEYS = [
  'okxQuoteResultCtx',
  'oneInchAggregateCtx',
  'zeroXQuoteResultCtx',
  'jupiterQuoteResultCtx',
  'panoraQuoteResultCtx',
  'hifiSwapQuoteResultCtx',
] as const;

export function buildCustomSlippageQuoteResultCtx(quoteResultCtx: unknown) {
  if (!quoteResultCtx || typeof quoteResultCtx !== 'object') {
    return quoteResultCtx;
  }

  const nextQuoteResultCtx = {
    ...(quoteResultCtx as Record<string, unknown>),
  };
  CUSTOM_SLIPPAGE_QUOTE_CONTEXT_KEYS.forEach((key) => {
    const providerContext = nextQuoteResultCtx[key];
    if (providerContext && typeof providerContext === 'object') {
      nextQuoteResultCtx[key] = {
        ...(providerContext as Record<string, unknown>),
        slippageType: 'Custom',
      };
    }
  });

  return nextQuoteResultCtx;
}

export function buildRebuiltSwapReviewQuoteResult({
  quoteResult,
  buildResult,
  slippagePercentage,
}: {
  quoteResult: IFetchQuoteResult;
  buildResult: IFetchBuildTxResult;
  slippagePercentage: number;
}): IFetchQuoteResult {
  return {
    ...quoteResult,
    ...buildResult,
    fromTokenInfo: quoteResult.fromTokenInfo,
    toTokenInfo: quoteResult.toTokenInfo,
    allowanceResult: quoteResult.allowanceResult,
    quoteResultCtx: quoteResult.quoteResultCtx,
    slippage: slippagePercentage,
  };
}

export function resolveSwapReviewNeedFetchGasAfterRebuild({
  fallbackToSeparateTxConfirm,
  previousNeedFetchGas,
}: {
  fallbackToSeparateTxConfirm: boolean;
  previousNeedFetchGas?: boolean;
}) {
  return fallbackToSeparateTxConfirm || Boolean(previousNeedFetchGas);
}

/**
 * Applies a partial update to one review step addressed by its index.
 *
 * Review steps are written from several asynchronous flows that may still be
 * running after the review dialog was closed and the steps were cleared. Writing
 * an index that no longer exists would turn the array into a sparse one, and the
 * next spread or deep clone materializes those holes as real `undefined` entries,
 * which then break every consumer reading `step.status`. Such stale writes are
 * dropped instead of corrupting the review state.
 */
export function updateSwapReviewStep({
  reviewState,
  stepIndex,
  partialStep,
}: {
  reviewState: ISwapReviewState;
  stepIndex: number;
  partialStep: Partial<ISwapStep>;
}): ISwapReviewState {
  const targetStep = reviewState.steps[stepIndex];
  if (!targetStep) {
    return reviewState;
  }

  const nextSteps = [...reviewState.steps];
  nextSteps[stepIndex] = {
    ...targetStep,
    ...partialStep,
  };
  return {
    ...reviewState,
    steps: nextSteps,
  };
}

export function hasInFlightSwapReviewWork({
  steps,
  preSwapData,
}: {
  steps: ISwapStep[];
  preSwapData: ISwapPreSwapData;
}) {
  return Boolean(
    preSwapData.swapBuildLoading ||
    preSwapData.estimateNetworkFeeLoading ||
    preSwapData.stepBeforeActionsLoading ||
    // Steps are assembled by concurrent asynchronous flows, so a missing entry
    // must not break this render-time check.
    steps.some(
      (step) =>
        step?.status === ESwapStepStatus.LOADING ||
        step?.status === ESwapStepStatus.PENDING,
    ),
  );
}

export function shouldCloseSwapReviewOnFocusLoss({
  isFocused,
  isAppLocked,
  hasInFlightReviewWork,
  initialRootRouterCount,
  currentRootRouterCount,
}: {
  isFocused: boolean;
  isAppLocked: boolean;
  hasInFlightReviewWork: boolean;
  initialRootRouterCount: number;
  currentRootRouterCount: number;
}) {
  if (isFocused || isAppLocked || hasInFlightReviewWork) {
    return false;
  }

  return currentRootRouterCount <= initialRootRouterCount;
}

export function shouldShowSwapReviewToAmountSkeleton({
  swapBuildLoading,
  toTokenAmount,
}: Pick<ISwapPreSwapData, 'swapBuildLoading' | 'toTokenAmount'>) {
  return Boolean(swapBuildLoading && !toTokenAmount);
}

export type ISwapReviewBroadcastResult = {
  txHash?: string;
  orderId?: string;
  gasFeeFiatValue?: string;
  gasFeeInNative?: string;
};

export type ISwapReviewCustomPriorityFee = {
  customValue: string;
};

export type ISwapReviewApproveBroadcastResult = {
  txHash: string;
  amount: string;
};

export type ISwapReviewAdapter = {
  prepareReview: (params?: {
    reviewAnalytics?: ISwapReviewAnalytics;
    reviewPreparation?: ISwapReviewPreparation;
    fromAmount?: string;
    fromToken?: IFetchQuoteResult['fromTokenInfo'];
    toToken?: IFetchQuoteResult['toTokenInfo'];
    isWrap?: boolean;
    quoteResult?: IFetchQuoteResult;
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
  }) => Promise<ISwapReviewState>;
  rebuildReview?: (params: {
    slippagePercentage: number;
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    isCurrent: () => boolean;
    onPhaseChange: (
      phase:
        | ESwapReviewRebuildPhase.BuildingTransaction
        | ESwapReviewRebuildPhase.PreparingExecution,
    ) => void;
    onExecutionReady: (reviewState: ISwapReviewState) => void;
  }) => Promise<ISwapReviewState>;
  saveSlippageForFutureOrders?: (
    slippagePercentage: number,
  ) => Promise<void> | void;
  sendApproveTx: (params: {
    amount: string;
    gasInfos?: ISwapReviewGasInfoEntry[];
    isResetApprove?: boolean;
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    quoteResult: IFetchQuoteResult;
    onBroadcast?: (result: ISwapReviewApproveBroadcastResult) => void;
    onCancel?: () => void;
  }) => Promise<void>;
  sendSwapTx: (params?: {
    approvesInfo?: IApproveInfo[];
    gasInfos?: ISwapReviewGasInfoEntry[];
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    onBroadcast?: (result: ISwapReviewBroadcastResult) => void;
    onCancel?: () => void;
  }) => Promise<void>;
  sendWrappedTx: (params?: {
    gasInfos?: ISwapReviewGasInfoEntry[];
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    onBroadcast?: (result: ISwapReviewBroadcastResult) => void;
    onCancel?: () => void;
  }) => Promise<void>;
  sendSignMessage: (params?: {
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    onBroadcast?: (result: ISwapReviewBroadcastResult) => void;
    onCancel?: () => void;
  }) => Promise<void>;
  buildApproveInfos: (quoteResult?: IFetchQuoteResult) => IApproveInfo[];
};

export enum ESwapReviewApproveTransactionSource {
  None = 'none',
  Swap = 'swap',
  SpeedSwap = 'speedSwap',
}

export function getSwapReviewApproveTransaction({
  source,
  inAppNotificationAtom,
}: {
  source: ESwapReviewApproveTransactionSource;
  inAppNotificationAtom: {
    swapApprovingTransaction?: ISwapApproveTransaction;
    speedSwapApprovingTransaction?: ISwapApproveTransaction;
  };
}) {
  if (source === ESwapReviewApproveTransactionSource.SpeedSwap) {
    return inAppNotificationAtom.speedSwapApprovingTransaction;
  }

  if (source === ESwapReviewApproveTransactionSource.Swap) {
    return inAppNotificationAtom.swapApprovingTransaction;
  }

  return undefined;
}
