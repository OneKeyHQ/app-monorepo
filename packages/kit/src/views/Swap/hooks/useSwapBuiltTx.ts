import { useCallback, useEffect, useMemo, useRef } from 'react';

import {
  OrderBalance,
  hashify,
  normalizeBuyTokenBalance,
  timestamp,
} from '@cowprotocol/contracts';
import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import BigNumber from 'bignumber.js';
import { cloneDeep, isEqual, isNil } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Toast,
  rootNavigationRef,
  useIsOverlayPage,
} from '@onekeyhq/components';
import type {
  IEncodedTx,
  ISignedTxPro,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import {
  getScaledSwapLimitOrderBaseUnits,
  getSwapDisplayRate,
  getSwapLimitOrderBaseUnits,
  hasScaledSwapLimitPair,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  getDevSettingsSwapGasAccountApproveSequenceEnabled,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import type {
  IApproveInfo,
  IBuildUnsignedTxParams,
  ITransferInfo,
  IWrappedInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import {
  BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
  BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP,
} from '@onekeyhq/shared/src/consts/walletConsts';
import { OneKeyAppError, OneKeyError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import {
  isSwapReviewQuoteExpiredWithoutSubmission,
  isSwapReviewSigningFailureBeforeBroadcast,
} from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import {
  EGasAccountRequestStage,
  getGasAccountRequestStage,
  isGasAccountSubmitResultUnknownError,
} from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { createLazySdkLoader } from '@onekeyhq/shared/src/utils/lazySdkLoader';
import { applyCustomPriorityFeeToGasInfo } from '@onekeyhq/shared/src/utils/marketPresetFeeUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { toBigIntHex } from '@onekeyhq/shared/src/utils/numberUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type {
  IEstimateFeeParams,
  IFeeAlgo,
  IFeeCkb,
  IFeeDot,
  IFeeInfoUnit,
  IFeeSol,
  IFeeSui,
  IFeeTron,
  IFeeUTXO,
  IGasAccountQuote,
  IGasEIP1559,
  IGasLegacy,
  IGasPayer,
} from '@onekeyhq/shared/types/fee';
import {
  EMessageTypesEth,
  ESigningScheme,
} from '@onekeyhq/shared/types/message';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EInternalDappEnum,
  type IStakeTx,
} from '@onekeyhq/shared/types/staking';
import type { ISwapReviewAnalyticsContext } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import type {
  ESwapCancelLimitOrderSource,
  ESwapQuoteSource,
  IFetchBuildTxResponse,
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  IOneInchOrderStruct,
  IQuoteResultFeeOtherFeeInfo,
  ISwapGasInfo,
  ISwapPreSwapData,
  ISwapReviewQuoteValidity,
  ISwapStep,
  ISwapToken,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapApproveTransactionStatus,
  ESwapDirectionType,
  ESwapNetworkFeeLevel,
  ESwapQuoteKind,
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
  EWrappedType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISendTxBaseParams,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useIsMounted } from '../../../hooks/useIsMounted';
import { useSignatureConfirm } from '../../../hooks/useSignatureConfirm';
import {
  type ISwapTokenPair,
  swapFromTokenAmountAtom,
  swapToAnotherAccountAddressAtom,
  swapToTokenAmountAtom,
  swapTwapIntervalSecondsAtom,
  swapTwapNumberOfPartsAtom,
  swapTwapPriceProtectionPercentAtom,
  swapTwapProtectionDraftAtom,
  swapTwapProtectionRateAtom,
  swapTypeSwitchAtom,
  useSwapBuildTxFetchingAtom,
  useSwapContextData,
  useSwapFromTokenAmountAtom,
  useSwapLimitExpirationTimeAtom,
  useSwapLimitPartiallyFillAtom,
  useSwapProInputAmountAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapQuoteListAtom,
  useSwapRecentTokenPairAttribution,
  useSwapStepNetFeeLevelAtom,
  useSwapStepsAtom,
  useSwapToAnotherAccountAddressAtom,
  useSwapToAnotherAccountSwitch,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import { EGasAccountErrorStrategy } from '../../SignatureConfirm/constants/gasAccountErrorCodes';
import { buildSwapApproveAndSendSteps } from '../utils/buildSwapReviewState';
import {
  buildDirectSwapGasAccountAnalyticsContext,
  buildDirectSwapGasAccountUiState,
  createGasAccountReviewSession,
  logDirectSwapGasAccountDecision,
  logGasAccountReviewExit,
  markGasAccountReviewSubmitted,
  runDirectSwapGasAccountStep,
  sendDirectSwapWithGasAccountAnalytics,
} from '../utils/gasAccountAnalytics';
import {
  type ISwapBtcOutputValidationError,
  buildNativeTokenFromGasInfo,
  checkSwapBalanceSufficientFromAmount,
  checkSwapLatestBalanceSufficient,
  getSwapEncodedTxSize,
  getSwapQuoteBalanceRequirements,
  getSwapRequiredNativeBalanceAmount,
  validateSwapBtcOutputs,
} from '../utils/swapBalanceUtils';
import { getSwapBalanceInsufficientMessage } from '../utils/swapErrorUtils';
import {
  SwapSequenceReviewRequired,
  applyEvmThorSwapGasLimit,
  canReuseSwapReviewGasInfo,
  getSwapGasAccountDeadline,
  getSwapGasAccountSequenceQuote,
  isSwapGasCoveredBySponsor,
  markSwapGasAccountSequenceFunding,
  shouldRequestSwapGasAccount,
} from '../utils/swapGasUtils';
import { getSwapBuildOrderId } from '../utils/swapHistoryIdentity';
import { buildSwapRateDifference } from '../utils/swapRateDifferenceUtils';
import {
  type ISwapReviewAnalytics,
  type ISwapReviewPreparation,
  getSwapReviewErrorMessage,
  getSwapReviewOrderId,
  logSwapReviewApiResult,
  measureSwapReviewStage,
} from '../utils/swapReviewAnalytics';
import {
  type ISwapStepSignAndSendProgress,
  buildCustomSlippageQuoteResultCtx,
  buildRebuiltSwapReviewQuoteResult,
  buildSwapStepFailurePatch,
  canRefreshSwapReviewSteps,
  hasSwapStepSubmitResultUnknown,
  markSubmittedSwapApprovalsCompleted,
  resolveSwapReviewNeedFetchGasAfterRebuild,
  shouldFallbackSwapStep,
  updateSwapReviewStep,
} from '../utils/swapReviewState';
import {
  getStockTradeAnalyticsPayload,
  getSwapAnalyticsCategoryFromSwapType,
  getSwapTradeSource,
} from '../utils/swapStockAnalytics';
import {
  getSwapExecutionTypeFromQuoteResult,
  isSwapProModeActive,
} from '../utils/swapTypeUtils';
import {
  XmrSwapPreflightError,
  assertXmrSwapBalance,
  assertXmrSwapSyncReady,
  getXmrSwapOrderDeadline,
  readXmrSwapAmountAtomic,
  readXmrSwapTotalAtomic,
  readXmrSwapTransfer,
} from '../utils/xmrSwapExecution';

import {
  completeBroadcastedSwapSuccess,
  completeSignedNoSendSwapSuccess,
  persistBroadcastedSendHistory,
} from './swapBroadcastSuccess';
import { useSwapAddressInfo } from './useSwapAccount';
import { useSwapBuildTxInfo, useSwapProAccount } from './useSwapPro';
import {
  useSwapActionState,
  useSwapSlippagePercentageModeInfo,
} from './useSwapState';
import { useSwapTxHistoryActions } from './useSwapTxHistory';

const getEthers = createLazySdkLoader(() => import('ethers'));

type ISwapGasFeeInfo = {
  encodeTx: IEncodedTx;
  gasInfo: ISwapGasInfo;
  txSize?: number;
};

type ISwapSendTxResult = ISignedTxPro & {
  gasFeeFiatValue?: string;
  gasFeeInNative?: string;
  isNetworkFeeSponsored?: boolean;
};

type IEstimateNetworkFeeResult = {
  fallbackToSeparateTxConfirm?: boolean;
  insufficientBatchBalance?: boolean;
  netWorkFee?: ISwapPreSwapData['netWorkFee'];
};

type IBuildSwapActionOptions = {
  reviewAnalyticsContext?: ISwapReviewAnalyticsContext;
  reviewPreparation?: ISwapReviewPreparation;
  isPreBuild?: boolean;
  skipLoading?: boolean;
  forceRebuild?: boolean;
  slippagePercentage?: number;
  useCustomSlippage?: boolean;
  updateReviewState?: boolean;
  onQuoteBalanceChecked?: () => void;
  reviewGuard?: ISwapReviewRequestGuard;
};

type ISwapReviewState = {
  steps: ISwapStep[];
  preSwapData: ISwapPreSwapData;
  quoteResult?: IFetchQuoteResult;
};

type ISwapReviewRequestGuard = {
  quoteResult: IFetchQuoteResult;
  isCurrent: () => boolean;
  execution?: {
    state: ISwapReviewState;
    consumeInput: () => void;
    batchFeePayer?: 'gasAccount' | 'user';
    isQuoteValid?: ISwapReviewQuoteValidity;
    onBroadcast?: IUseSwapBuildTxOptions['onSwapBroadcast'];
  };
};

type IEstimateNetworkFeeOptions = {
  reviewPreparation?: ISwapReviewPreparation;
  updateReviewState?: boolean;
  reviewGuard?: ISwapReviewRequestGuard;
  prefetchedOnChainNonce?: IBuildUnsignedTxParams['prefetchedOnChainNonce'];
  vaultSettingsResult?: Promise<
    PromiseSettledResult<
      Awaited<
        ReturnType<typeof backgroundApiProxy.serviceNetwork.getVaultSettings>
      >
    >
  >;
  review?: ISwapReviewState;
  quoteResult?: IFetchQuoteResult;
};

type IUseSwapBuildTxOptions = {
  isFocused?: boolean;
  reviewAnalyticsRef?: { current: ISwapReviewAnalytics | undefined };
  onSwapBroadcast?: (isReviewCurrent?: () => boolean) => void | Promise<void>;
  marketSwapApprovalFlowId?: string;
  buildTxSource?: ESwapQuoteSource;
};

type ISwapSignAndSendProgressEvent = {
  stage: 'entered' | 'succeeded' | 'notSubmitted';
  isApprove: boolean;
  txId?: string;
  isResetApprove?: boolean;
};

type ISwapSignAndSendProgressCallback = (
  event: ISwapSignAndSendProgressEvent,
) => void;

function canExecuteSwapReview(reviewGuard?: ISwapReviewRequestGuard) {
  return !reviewGuard || !!reviewGuard.execution || reviewGuard.isCurrent();
}

class SwapReviewQuoteExpiredError extends Error {}

function isSwapSendCancelled(error: unknown, accountId?: string) {
  const sendError = error as IOneKeyError;
  return (
    sendError?.name === EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
    sendError?.className ===
      EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
    sendError?.code === HardwareErrorCode.ActionCancelled ||
    (sendError?.code === HardwareErrorCode.PinCancelled &&
      (sendError.$isHardwareError === true ||
        (!!accountId && accountUtils.isHwAccount({ accountId }))))
  );
}

function getReviewFee({ gasInfo, txSize }: ISwapGasFeeInfo) {
  return calculateFeeForSend({
    feeInfo: gasInfo as IFeeInfoUnit,
    nativeTokenPrice: gasInfo.common?.nativeTokenPrice ?? 0,
    txSize,
  });
}

// A small move in the suggested price need not change either signature.
// Keep the reviewed price only inside the new quote's supported range.
function keepReviewedGasPrice(
  reviewed: ISwapGasFeeInfo | undefined,
  fresh: ISwapGasFeeInfo,
  low?: IGasLegacy,
) {
  const previous = reviewed?.gasInfo;
  const next = fresh.gasInfo;
  if (
    !reviewed ||
    !previous?.gas ||
    !next.gas ||
    !low ||
    previous.gasEIP1559 ||
    next.gasEIP1559 ||
    previous.payer !== 'user' ||
    next.payer !== 'user' ||
    isSwapGasCoveredBySponsor(previous) ||
    isSwapGasCoveredBySponsor(next) ||
    !previous.common ||
    !next.common ||
    previous.common.feeDecimals !== next.common.feeDecimals ||
    previous.common.nativeDecimals !== next.common.nativeDecimals ||
    previous.common.feeSymbol !== next.common.feeSymbol ||
    previous.common.nativeSymbol !== next.common.nativeSymbol ||
    previous.gas.gasLimit !== next.gas.gasLimit ||
    !isEqual(reviewed.encodeTx, fresh.encodeTx)
  )
    return fresh;
  const price = new BigNumber(previous.gas.gasPrice);
  const suggested = new BigNumber(next.gas.gasPrice);
  const floor = new BigNumber(low.gasPrice);
  if (
    !price.gt(0) ||
    !floor.gt(0) ||
    !price.gte(floor) ||
    !suggested.gt(price) ||
    !suggested.isFinite() ||
    !suggested.lte(price.times('1.01'))
  )
    return fresh;
  return {
    ...fresh,
    gasInfo: { ...next, gas: { ...next.gas, gasPrice: previous.gas.gasPrice } },
  };
}

function isBatchWithinReviewedFees(
  reviewed: ISwapGasFeeInfo[] | undefined,
  fresh: ISwapGasFeeInfo[],
) {
  if (reviewed?.length !== fresh.length) return false;
  // Each signature has its own cap. The displayed EIP-1559 estimate can
  // also rise without a change to either cap.
  let displayDelta = new BigNumber(0);
  for (const [index, leg] of fresh.entries()) {
    const before = getReviewFee(reviewed[index]);
    const after = getReviewFee(leg);
    if (!new BigNumber(after.totalNative).lte(before.totalNative)) return false;
    displayDelta = displayDelta
      .plus(after.totalNativeMinForDisplay)
      .minus(before.totalNativeMinForDisplay);
  }
  return displayDelta.lte(0);
}

function buildReviewNetworkFee(gasInfos: ISwapGasFeeInfo[]) {
  const total = gasInfos.reduce(
    (sum, leg) => sum.plus(getReviewFee(leg).totalFiatMinForDisplay),
    new BigNumber(0),
  );
  return {
    gasInfos,
    gasFeeFiatValue: total.isZero() ? undefined : total.toFixed(),
  };
}

function assertSwapReviewQuoteValid(reviewGuard?: ISwapReviewRequestGuard) {
  if (reviewGuard?.execution?.isQuoteValid?.() === false) {
    throw new SwapReviewQuoteExpiredError('Swap review quote expired');
  }
}

function assertSwapReviewExecutionAllowed(
  reviewGuard?: ISwapReviewRequestGuard,
) {
  if (!canExecuteSwapReview(reviewGuard)) {
    throw new OneKeyError('Swap review is no longer active');
  }
}

function canFallbackToSeparateTxConfirm({
  buildUnsignedParams,
  approveUnsignedTxArr,
}: {
  buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams;
  approveUnsignedTxArr?: IUnsignedTxPro[];
}) {
  return Boolean(
    approveUnsignedTxArr?.length &&
    (buildUnsignedParams.encodedTx ||
      buildUnsignedParams.transfersInfo?.length),
  );
}

function getSwapCreateFrom({
  isSwapPro,
  isModalPage,
}: {
  isSwapPro: boolean;
  isModalPage: boolean;
}) {
  if (isSwapPro) {
    return 'swapPro';
  }
  if (isModalPage) {
    return 'modal';
  }
  return 'swapPage';
}

/**
 * React hook that manages the full lifecycle of building, approving, signing, and sending swap transactions in a multi-step workflow.
 *
 * Integrates with background APIs, handles UI state updates, fee checks, error handling, and event logging for swap operations. Supports various swap protocols, approval flows, limit order cancellation, and fallback UI confirmations. Returns functions to start the swap steps execution and to cancel limit orders.
 *
 * @returns An object with `preSwapStepsStart` to initiate the swap steps process and `cancelLimitOrder` to cancel a limit order.
 */
export function useSwapBuildTx({
  isFocused,
  reviewAnalyticsRef,
  onSwapBroadcast,
  marketSwapApprovalFlowId,
  buildTxSource,
}: IUseSwapBuildTxOptions = {}) {
  const onSwapBroadcastRef = useRef(onSwapBroadcast);
  onSwapBroadcastRef.current = onSwapBroadcast;
  const intl = useIntl();
  const { fromSelectToken: fromToken, toSelectToken: toToken } =
    useSwapBuildTxInfo();
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const [, setSwapBuildTxFetching] = useSwapBuildTxFetchingAtom();
  const [inAppNotification, setInAppNotificationAtom] =
    useInAppNotificationAtom();
  const inAppNotificationRef = useRef(inAppNotification);
  inAppNotificationRef.current = inAppNotification;
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const { getRecentTokenPairSelectionFor, clearRecentTokenPairSelection } =
    useSwapRecentTokenPairAttribution().current;
  // The "Recent trades" pick each logged order was attributed to, keyed by
  // order id, so a sent order clears exactly that pick and not a newer one.
  const recentPairPickByOrderIdRef = useRef(new Map<string, ISwapTokenPair>());
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const swapProAccount = useSwapProAccount();
  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(swapTypeSwitch, platformEnv.isNative);
  }, [swapTypeSwitch]);
  const fromUserAddress = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.addressDetail.address;
    }
    return swapFromAddressInfo.address;
  }, [
    focusSwapPro,
    swapProAccount.result?.addressDetail.address,
    swapFromAddressInfo.address,
  ]);
  const toUserAddress = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.addressDetail.address;
    }
    return swapToAddressInfo.address;
  }, [
    focusSwapPro,
    swapProAccount.result?.addressDetail.address,
    swapToAddressInfo.address,
  ]);
  const fromAccountId = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.id;
    }
    return swapFromAddressInfo.accountInfo?.account?.id;
  }, [
    focusSwapPro,
    swapProAccount.result?.id,
    swapFromAddressInfo.accountInfo?.account?.id,
  ]);
  const toAccountId = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.id;
    }
    return swapToAddressInfo.accountInfo?.account?.id;
  }, [
    focusSwapPro,
    swapProAccount.result?.id,
    swapToAddressInfo.accountInfo?.account?.id,
  ]);
  const fromAccountIndexedAccountId = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.indexedAccountId;
    }
    return swapFromAddressInfo.accountInfo?.indexedAccount?.id;
  }, [
    focusSwapPro,
    swapProAccount.result?.indexedAccountId,
    swapFromAddressInfo.accountInfo?.indexedAccount?.id,
  ]);
  const fromAccountNetworkId = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.addressDetail.networkId;
    }
    return swapFromAddressInfo.networkId;
  }, [
    focusSwapPro,
    swapProAccount.result?.addressDetail.networkId,
    swapFromAddressInfo.networkId,
  ]);
  const dbAccountId = useMemo(() => {
    if (focusSwapPro) {
      return swapProAccount.result?.id;
    }
    return swapFromAddressInfo.accountInfo?.dbAccount?.id;
  }, [
    focusSwapPro,
    swapFromAddressInfo.accountInfo?.dbAccount?.id,
    swapProAccount.result?.id,
  ]);
  const { generateSwapHistoryItem, getXmrPendingHistoryItem } =
    useSwapTxHistoryActions();
  const [swapLimitExpirationTime] = useSwapLimitExpirationTimeAtom();
  const [swapLimitPartiallyFillObj] = useSwapLimitPartiallyFillAtom();
  const [swapSteps, setSwapSteps] = useSwapStepsAtom();
  const [persistSettings, setPersistSettings] = useSettingsPersistAtom();
  const [devSettings] = useDevSettingsPersistAtom();
  // Whether an approve + swap sequence may ask for Gas Account sponsorship
  // (OK-68612): dev-only for now, and never for an external-wallet account,
  // which always pays the fee its own wallet estimates.
  const allowGasAccountApproveSequence =
    persistSettings.useGasAccountByDefault !== false &&
    getDevSettingsSwapGasAccountApproveSequenceEnabled(devSettings) &&
    !accountUtils.isExternalAccount({ accountId: fromAccountId ?? '' });
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const { isFirstTimeSwap } = persistSettings;
  const swapActionState = useSwapActionState();
  const [swapNetWorkFeeLevel] = useSwapStepNetFeeLevelAtom();
  const [fromInput, setSwapFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toInput, setSwapToTokenAmount] = useSwapToTokenAmountAtom();
  const [, setSwapQuoteResultList] = useSwapQuoteListAtom();
  const [proInput, setSwapProFromAmount] = useSwapProInputAmountAtom();
  const [, setSwapQuoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const { store } = useSwapContextData();
  const isMounted = useIsMounted();
  const [recipientEnabled, setRecipientEnabled, resetRecipient] =
    useSwapToAnotherAccountSwitch();
  const { navigationToMessageConfirm, navigationToTxConfirm } =
    useSignatureConfirm({
      accountId: fromAccountId ?? '',
      networkId: fromAccountNetworkId ?? '',
    });

  const swapStepsRef = useRef(swapSteps);
  const rebuildSwapRequestIdRef = useRef(0);
  const reviewUsesCustomSlippageRef = useRef(false);
  const reviewPreparationRequestIdRef = useRef(0);
  const xmrSubmittedReviewsRef = useRef(new WeakSet<IFetchQuoteResult>());
  const reviewSessionRef = useRef({ active: false });
  const payer = {
    fromAccountId,
    fromAccountNetworkId,
    fromUserAddress,
  };
  const reviewOwner = { ...payer, toAccountId, toUserAddress };
  const reviewOwnerRef = useRef(reviewOwner);
  reviewOwnerRef.current = reviewOwner;
  const isTwap = swapTypeSwitch === ESwapTabSwitchType.TWAP;
  const inputIdentity = {
    // TWAP tracks the selected recipient directly in captureTwapReviewInput.
    // Another Swap can change the resolved TO account via the shared switch.
    ...(isTwap ? payer : reviewOwner),
    fromToken: [fromToken?.networkId, fromToken?.contractAddress],
    toToken: [toToken?.networkId, toToken?.contractAddress],
    amount: focusSwapPro
      ? proInput
      : (toInput.isInput ? toInput : fromInput).value,
    direction: toInput.isInput ? 'to' : 'from',
  };
  const inputIdentityRef = useRef(inputIdentity);
  if (!isEqual(inputIdentityRef.current, inputIdentity)) {
    inputIdentityRef.current = inputIdentity;
  }
  if (swapStepsRef.current !== swapSteps) {
    swapStepsRef.current = swapSteps;
  }
  const beginSwapReview = useCallback(() => {
    reviewSessionRef.current = { active: true };
    reviewUsesCustomSlippageRef.current = false;
  }, []);
  const invalidateSwapReview = useCallback(() => {
    reviewPreparationRequestIdRef.current += 1;
    rebuildSwapRequestIdRef.current += 1;
    reviewSessionRef.current.active = false;
  }, []);
  useEffect(() => invalidateSwapReview, [invalidateSwapReview]);
  const updateSwapReviewState = useCallback(
    (
      updater: (prev: ISwapReviewState) => ISwapReviewState,
      reviewGuard?: ISwapReviewRequestGuard,
    ) => {
      // Confirmed execution owns its snapshot even after its dialog closes.
      if (reviewGuard?.execution) {
        reviewGuard.execution.state = updater(reviewGuard.execution.state);
      }
      let updated = !!reviewGuard?.execution;
      setSwapSteps((prev) => {
        if (
          reviewGuard &&
          (!reviewGuard.isCurrent() ||
            prev.quoteResult !== reviewGuard.quoteResult)
        ) {
          return prev;
        }
        updated = true;
        return updater(prev);
      });
      return updated;
    },
    [setSwapSteps],
  );
  const gasAccountReviewSessionRef = useRef<
    ReturnType<typeof createGasAccountReviewSession> | undefined
  >(undefined);

  const beginGasAccountReviewSession = useCallback(() => {
    gasAccountReviewSessionRef.current = createGasAccountReviewSession();
  }, []);

  const endGasAccountReviewSession = useCallback(() => {
    logGasAccountReviewExit(gasAccountReviewSessionRef.current);
    gasAccountReviewSessionRef.current = undefined;
  }, []);

  const markCurrentGasAccountReviewSubmitted = useCallback(() => {
    markGasAccountReviewSubmitted(gasAccountReviewSessionRef.current);
  }, []);

  const isModalPage = useIsOverlayPage();

  const buildSeparateApproveAndSwapSteps = useCallback(
    (quoteResult?: IFetchQuoteResult) =>
      buildSwapApproveAndSendSteps({
        quoteResult,
        texts: {
          approveAndSwap: intl.formatMessage({
            id: ETranslations.swap_page_approve_and_swap,
          }),
          revokeApprove: intl.formatMessage(
            {
              id: ETranslations.global_revoke_approve,
            },
            {
              symbol: quoteResult?.fromTokenInfo.symbol ?? fromToken?.symbol,
            },
          ),
          approveTokenWithTarget: intl.formatMessage(
            {
              id: ETranslations.swap_page_approve_button,
            },
            {
              token: quoteResult?.fromTokenInfo.symbol ?? fromToken?.symbol,
              target: quoteResult?.info.providerName,
            },
          ),
          confirmSwap: intl.formatMessage({
            id: ETranslations.swap_review_confirm_swap,
          }),
          swap: intl.formatMessage({
            id: ETranslations.global_swap,
          }),
        },
      }),
    [fromToken?.symbol, intl],
  );

  const syncRecentTokenPairs = useCallback(
    async ({
      swapFromToken,
      swapToToken,
    }: {
      swapFromToken: ISwapToken;
      swapToToken: ISwapToken;
    }) => {
      await backgroundApiProxy.serviceSwap.swapRecentTokenPairsUpdate({
        fromToken: swapFromToken,
        toToken: swapToToken,
      });
    },
    [],
  );

  const clearAmounts = useCallback(() => {
    setSwapFromTokenAmount({ value: '', isInput: false });
    setSwapToTokenAmount({ value: '', isInput: false });
  }, [setSwapFromTokenAmount, setSwapToTokenAmount]);

  // Keep ownership above the responsive TWAP layout. A delayed create must
  // never consume a newer draft or a recipient selected again at the same address.
  const [recipientDraft] = useSwapToAnotherAccountAddressAtom();
  type ITwapReview = {
    clearedRecipient?: typeof recipientDraft;
    consumeOnReturn?: () => void;
  };
  const twapReviewRef = useRef<ITwapReview | undefined>(undefined);
  const twapReady = isTwap && Boolean(fromAccountId && fromUserAddress);
  useEffect(() => {
    const review = twapReviewRef.current;
    if (!twapReady || !review) return;
    if (review.consumeOnReturn) {
      const consume = review.consumeOnReturn;
      review.consumeOnReturn = undefined;
      consume();
      return;
    }
    // A different Swap surface can own the shared switch until we regain focus.
    if (!isFocused || !review.clearedRecipient) return;
    const unchanged = recipientDraft === review.clearedRecipient;
    review.clearedRecipient = undefined;
    if (unchanged && recipientEnabled) setRecipientEnabled(false);
  }, [
    isFocused,
    twapReady,
    recipientDraft,
    recipientEnabled,
    setRecipientEnabled,
  ]);

  const captureTwapReviewInput = useCallback(
    (receivingAddress: string) => {
      const review: ITwapReview = {};
      twapReviewRef.current = review;
      const isCurrent = () =>
        isMounted.current && twapReviewRef.current === review;
      const identity = inputIdentityRef.current;
      const input = store?.get(swapFromTokenAmountAtom());
      const recipient = store?.get(swapToAnotherAccountAddressAtom());
      const protectionDraft = store?.get(swapTwapProtectionDraftAtom());
      const readSchedule = () => [
        store?.get(swapTwapIntervalSecondsAtom()),
        store?.get(swapTwapNumberOfPartsAtom()),
        // A fixed rate can outlive a quote and its derived percentage.
        store?.get(swapTwapProtectionRateAtom()) ??
          store?.get(swapTwapPriceProtectionPercentAtom()),
      ];
      const schedule = readSchedule();
      const consumeInput = () => {
        if (
          !isCurrent() ||
          !store ||
          !input ||
          store.get(swapToAnotherAccountAddressAtom()) !== recipient
        ) {
          return false;
        }
        // Tab switches park the exact input object. Recheck it once the
        // restored network's payer is resolved, leaving the active tab alone.
        const current = inputIdentityRef.current;
        if (
          store.get(swapTypeSwitchAtom()) !== ESwapTabSwitchType.TWAP ||
          !current.fromAccountId ||
          !current.fromUserAddress
        ) {
          review.consumeOnReturn = consumeInput;
          return false;
        }
        const edit = store.get(swapTwapProtectionDraftAtom());
        if (
          (edit && !edit.displayOnly && edit !== protectionDraft) ||
          !isEqual(identity, current) ||
          store.get(swapFromTokenAmountAtom()) !== input ||
          !isEqual(schedule, readSchedule())
        ) {
          return false;
        }
        clearAmounts();
        if (recipientEnabled && recipient?.address === receivingAddress) {
          const cleared = {
            ...recipient,
            address: undefined,
            networkId: undefined,
            accountInfo: undefined,
          };
          if (recipient.enabled !== undefined) {
            cleared.enabled = false;
          } else {
            review.clearedRecipient = cleared;
          }
          store.set(swapToAnotherAccountAddressAtom(), cleared);
        }
        return true;
      };
      return { isCurrent, consumeInput };
    },
    [clearAmounts, isMounted, recipientEnabled, store],
  );

  const clearSubmittedRecipient = useCallback(() => {
    // Selecting the same address again creates a new local draft.
    if (store?.get(swapToAnotherAccountAddressAtom()) === recipientDraft) {
      resetRecipient();
    }
  }, [recipientDraft, resetRecipient, store]);

  const clearQuoteData = useCallback(() => {
    clearAmounts();
    setSwapProFromAmount('');
    setSwapQuoteResultList([]);
    setSwapQuoteEventTotalCount({
      count: 0,
    });
    clearSubmittedRecipient();
  }, [
    clearAmounts,
    clearSubmittedRecipient,
    setSwapQuoteEventTotalCount,
    setSwapQuoteResultList,
    setSwapProFromAmount,
  ]);

  const goBackQrCodeModal = useCallback(() => {
    if (
      rootNavigationRef.current?.canGoBack() &&
      rootNavigationRef.current?.getCurrentRoute()?.name ===
        EScanQrCodeModalPages.ScanQrCodeStack
    ) {
      rootNavigationRef.current?.goBack();
    }
  }, []);

  // Binds the current "Recent trades" pick to the order built for it, so the
  // pick is released when that order (fresh or cached) is sent.
  const bindRecentTokenPairAttribution = useCallback(
    (buildSwapRes: IFetchBuildTxResponse) => {
      const pick = getRecentTokenPairSelectionFor({
        fromToken: buildSwapRes.result?.fromTokenInfo,
        toToken: buildSwapRes.result?.toTokenInfo,
      });
      const orderId = getSwapBuildOrderId(buildSwapRes);
      if (pick && orderId) {
        recentPairPickByOrderIdRef.current.set(orderId, pick);
      }
      return pick;
    },
    [getRecentTokenPairSelectionFor],
  );

  const releaseRecentTokenPairAttribution = useCallback(
    (swapInfo: ISwapTxInfo) => {
      const orderId = getSwapBuildOrderId(swapInfo.swapBuildResData);
      const pick = orderId
        ? recentPairPickByOrderIdRef.current.get(orderId)
        : undefined;
      if (orderId && pick) {
        recentPairPickByOrderIdRef.current.delete(orderId);
        clearRecentTokenPairSelection(pick);
      }
    },
    [clearRecentTokenPairSelection],
  );

  const onBuildTxSuccess = useCallback(
    async (
      txId: string,
      swapInfo: ISwapTxInfo,
      orderId?: string,
      gasFeeFiatValue?: string,
      gasFeeInNative?: string,
      isNetworkFeeSponsored?: boolean,
      reviewGuard?: ISwapReviewRequestGuard,
    ) => {
      if (swapInfo) {
        // A recent-pair tap attributes one sent order, not every later one.
        releaseRecentTokenPairAttribution(swapInfo);
        if (reviewGuard?.execution) {
          reviewGuard.execution.consumeInput();
        } else if (!reviewGuard || reviewGuard.isCurrent()) {
          clearQuoteData();
        }
        if (!reviewGuard || reviewGuard.isCurrent()) {
          setSwapSteps((prevSteps) =>
            updateSwapReviewStep({
              reviewState: prevSteps,
              stepIndex: prevSteps.steps.length - 1,
              partialStep: {
                status: ESwapStepStatus.PENDING,
                txHash: txId,
                orderId,
              },
            }),
          );
          if (
            accountUtils.isQrAccount({
              accountId: fromAccountId ?? '',
            })
          ) {
            void goBackQrCodeModal();
          }
        }
        await completeBroadcastedSwapSuccess({
          txId,
          swapInfo:
            isNetworkFeeSponsored === undefined
              ? swapInfo
              : { ...swapInfo, isNetworkFeeSponsored },
          gasFeeFiatValue,
          gasFeeInNative,
          generateSwapHistoryItem,
          onSwapBroadcast: () =>
            (
              reviewGuard?.execution?.onBroadcast ?? onSwapBroadcastRef.current
            )?.(reviewGuard?.isCurrent),
        });
        if (
          swapInfo.sender.token.networkId === swapInfo.receiver.token.networkId
        ) {
          void backgroundApiProxy.serviceNotification.blockNotificationForTxId({
            networkId: swapInfo.sender.token.networkId,
            tx: txId,
          });
        }
      }
    },
    [
      clearQuoteData,
      goBackQrCodeModal,
      generateSwapHistoryItem,
      setSwapSteps,
      releaseRecentTokenPairAttribution,
      fromAccountId,
    ],
  );

  const handleBuildTxSuccessWithSignedNoSend = useCallback(
    async ({
      swapInfo,
      orderId,
      reviewGuard,
    }: {
      orderId?: string;
      reviewGuard?: ISwapReviewRequestGuard;
      swapInfo: ISwapTxInfo;
    }) => {
      if (swapInfo) {
        releaseRecentTokenPairAttribution(swapInfo);
        if (reviewGuard?.execution) {
          reviewGuard.execution.consumeInput();
        } else if (!reviewGuard || reviewGuard.isCurrent()) {
          clearQuoteData();
        }
        if (!reviewGuard || reviewGuard.isCurrent()) {
          if (
            accountUtils.isQrAccount({
              accountId: fromAccountId ?? '',
            })
          ) {
            rootNavigationRef.current?.goBack();
          }
          setSwapSteps((prevSteps) =>
            updateSwapReviewStep({
              reviewState: prevSteps,
              stepIndex: prevSteps.steps.length - 1,
              partialStep: {
                status: ESwapStepStatus.PENDING,
                orderId,
              },
            }),
          );
        }
        await completeSignedNoSendSwapSuccess({
          swapInfo,
          generateSwapHistoryItem,
          onSwapBroadcast: () =>
            (
              reviewGuard?.execution?.onBroadcast ?? onSwapBroadcastRef.current
            )?.(reviewGuard?.isCurrent),
        });
      }
    },
    [
      clearQuoteData,
      generateSwapHistoryItem,
      setSwapSteps,
      releaseRecentTokenPairAttribution,
      fromAccountId,
    ],
  );

  const getSwapBalanceInsufficientToast = useCallback(
    ({
      networkId,
      tokenSymbol,
      reserveAmount,
    }: {
      networkId?: string;
      tokenSymbol: string;
      reserveAmount?: string;
    }) => {
      return getSwapBalanceInsufficientMessage({
        intl,
        networkId,
        tokenSymbol,
        reserveAmount,
      });
    },
    [intl],
  );

  const getSwapBtcOutputValidationToast = useCallback(
    ({
      networkId,
      tokenSymbol,
      validationError,
    }: {
      networkId?: string;
      tokenSymbol: string;
      validationError: ISwapBtcOutputValidationError;
    }) => {
      if (validationError.type === 'payment_output_less_than_order_amount') {
        return getSwapBalanceInsufficientToast({
          networkId,
          tokenSymbol,
        });
      }

      return {
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_swap_failed,
        }),
        message: intl.formatMessage({
          id: ETranslations.global_unknown_error_retry_message,
        }),
      };
    },
    [getSwapBalanceInsufficientToast, intl],
  );

  const assertXmrSourceReady = useCallback(
    async (networkId: string, accountId: string, amountAtomic: string) => {
      const privacyChain = backgroundApiProxy.servicePrivacyChain;
      const accountScope = { networkId, accountId };
      const [state, readiness] = await Promise.all([
        privacyChain.getLocalWalletAccountState(accountScope),
        privacyChain.getLocalWalletSendReadiness(accountScope),
      ]);
      assertXmrSwapSyncReady({ state, readiness, intl });
      const [balance, pending] = await Promise.all([
        privacyChain.getLocalWalletAccountBalance(accountScope),
        privacyChain.getLocalWalletHasPendingSend(accountScope),
      ]);
      assertXmrSwapBalance({ amountAtomic, balance, pending, intl });
    },
    [intl],
  );

  const checkQuoteBalances = useCallback(
    async (quoteResult: IFetchQuoteResult) => {
      if (isXmrSwapNetwork(quoteResult.fromTokenInfo.networkId)) {
        const amountAtomic = readXmrSwapAmountAtomic(quoteResult.fromAmount);
        if (
          !fromAccountId ||
          !fromAccountNetworkId ||
          !isXmrSwapNetwork(fromAccountNetworkId) ||
          !amountAtomic ||
          quoteResult.fee?.otherFeeInfos?.some(
            ({ amount }) => !new BigNumber(amount).isZero(),
          )
        ) {
          throw new XmrSwapPreflightError(
            intl.formatMessage({
              id: ETranslations.privacy_error_build_failed__msg,
            }),
          );
        }
        await assertXmrSourceReady(
          fromAccountNetworkId,
          fromAccountId,
          amountAtomic,
        );
        return true;
      }
      const requirements = getSwapQuoteBalanceRequirements({
        fromToken: quoteResult.fromTokenInfo,
        fromAmount: quoteResult.fromAmount,
        otherFeeInfos: quoteResult.fee?.otherFeeInfos,
      });
      const results = await Promise.all(
        requirements.map((item) =>
          checkSwapLatestBalanceSufficient({
            token: item.token,
            amount: item.amount,
            accountAddress: fromUserAddress,
            accountId: fromAccountId,
            accountNetworkId: fromAccountNetworkId,
          }),
        ),
      );
      const insufficientIndex = results.findIndex((item) => !item.isSufficient);
      if (insufficientIndex !== -1) {
        const requirement = requirements[insufficientIndex];
        const result = results[insufficientIndex];
        const sourceAmountIsInsufficient =
          insufficientIndex === 0 &&
          new BigNumber(result.balance ?? '').lt(quoteResult.fromAmount ?? '');
        Toast.error({
          ...getSwapBalanceInsufficientToast({
            networkId: requirement.token.networkId,
            tokenSymbol: result.tokenSymbol ?? requirement.token.symbol,
            reserveAmount: sourceAmountIsInsufficient
              ? undefined
              : requirement.reserveAmount,
          }),
        });
        return false;
      }
      return true;
    },
    [
      assertXmrSourceReady,
      fromAccountNetworkId,
      fromUserAddress,
      fromAccountId,
      getSwapBalanceInsufficientToast,
      intl,
    ],
  );

  const showLatestBalanceInsufficientToast = useCallback(
    (networkId: string | undefined, tokenSymbol: string) => {
      Toast.error({
        ...getSwapBalanceInsufficientToast({
          networkId,
          tokenSymbol,
        }),
      });
    },
    [getSwapBalanceInsufficientToast],
  );

  const checkLatestFromTokenBalance = useCallback(
    async (token: ISwapToken, amount: string) => {
      const checkResult = await checkSwapLatestBalanceSufficient({
        token,
        amount,
        accountAddress: fromUserAddress,
        accountId: fromAccountId,
        accountNetworkId: fromAccountNetworkId,
      });
      if (!checkResult.isSufficient) {
        showLatestBalanceInsufficientToast(
          token.networkId,
          checkResult.tokenSymbol,
        );
        return false;
      }
      return true;
    },
    [
      fromAccountId,
      fromAccountNetworkId,
      fromUserAddress,
      showLatestBalanceInsufficientToast,
    ],
  );

  const checkLatestNativeTokenBalance = useCallback(
    async ({
      gasInfos,
      networkId,
      token,
      amount,
      otherFeeInfos,
      cachedNativeBalance,
      prefetchedNativeBalance,
      solanaRent,
    }: {
      gasInfos?: { gasInfo?: ISwapGasInfo; txSize?: number }[];
      networkId?: string;
      token?: ISwapToken;
      amount?: string;
      otherFeeInfos?: IQuoteResultFeeOtherFeeInfo[];
      cachedNativeBalance?: string;
      prefetchedNativeBalance?: {
        balance: string;
        fetchedAt: number;
        token: ISwapToken;
      };
      solanaRent?: string;
    }) => {
      const nativeBalanceRequirement = getSwapRequiredNativeBalanceAmount({
        gasInfos,
        networkId,
        fromToken: token,
        fromAmount: amount,
        otherFeeInfos,
        solanaRent,
      });
      if (!nativeBalanceRequirement && cachedNativeBalance !== undefined) {
        return {
          isSufficient: true,
          nativeBalance: cachedNativeBalance,
        };
      }
      const firstGasInfo = gasInfos?.find((item) => item.gasInfo)?.gasInfo;
      const nativeToken =
        nativeBalanceRequirement?.token ??
        (firstGasInfo
          ? buildNativeTokenFromGasInfo({
              gasInfo: firstGasInfo,
              networkId,
              fromToken: token,
            })
          : undefined);
      if (!nativeToken) {
        return { isSufficient: true };
      }

      const canUsePrefetchedBalance = Boolean(
        prefetchedNativeBalance &&
        prefetchedNativeBalance.token.networkId === nativeToken.networkId &&
        prefetchedNativeBalance.token.contractAddress.toLowerCase() ===
          nativeToken.contractAddress.toLowerCase() &&
        Date.now() - prefetchedNativeBalance.fetchedAt >= 0 &&
        Date.now() - prefetchedNativeBalance.fetchedAt <= 1000,
      );
      const checkResult =
        canUsePrefetchedBalance && prefetchedNativeBalance
          ? checkSwapBalanceSufficientFromAmount({
              balance: prefetchedNativeBalance.balance,
              amount: nativeBalanceRequirement?.amount ?? '0',
              tokenSymbol: nativeToken.symbol,
            })
          : await checkSwapLatestBalanceSufficient({
              token: nativeToken,
              amount: nativeBalanceRequirement?.amount ?? '0',
              accountAddress: fromUserAddress,
              accountId: fromAccountId,
              accountNetworkId: fromAccountNetworkId,
            });
      if (!checkResult.isSufficient) {
        const toastId = [
          'swap-native-balance-insufficient',
          nativeToken.networkId,
          checkResult.tokenSymbol,
          nativeBalanceRequirement?.reserveAmount,
        ].join('-');
        const { title, message } = getSwapBalanceInsufficientToast({
          networkId: nativeToken.networkId,
          tokenSymbol: checkResult.tokenSymbol,
          reserveAmount: nativeBalanceRequirement?.includesFromAmount
            ? undefined
            : nativeBalanceRequirement?.reserveAmount,
        });
        Toast.error({
          title,
          message,
          toastId,
        });
        return {
          isSufficient: false,
          nativeBalance: checkResult.balance,
        };
      }
      return {
        isSufficient: true,
        nativeBalance: checkResult.balance,
      };
    },
    [
      fromAccountId,
      fromAccountNetworkId,
      fromUserAddress,
      getSwapBalanceInsufficientToast,
    ],
  );

  const cancelLimitOrder = useCallback(
    async (item: IFetchLimitOrderRes, source: ESwapCancelLimitOrderSource) => {
      if (item.cancelInfo) {
        const { domain, types, data, signedType } = item.cancelInfo;
        const { ethers: ethersLib } = await getEthers();
        const populated = await ethersLib.utils._TypedDataEncoder.resolveNames(
          domain,
          types,
          data,
          async (value: string) => value,
        );
        const dataMessage = JSON.stringify(
          ethersLib.utils._TypedDataEncoder.getPayload(
            populated.domain,
            types,
            populated.value,
          ),
        );
        if (!fromAccountIndexedAccountId && !fromAccountId) {
          throw new OneKeyError('No account found');
        }
        let orderAccount: INetworkAccount | undefined;
        try {
          const defaultDeriveType =
            await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
              {
                networkId: item.networkId,
              },
            );
          orderAccount =
            await backgroundApiProxy.serviceAccount.getNetworkAccount({
              accountId: fromAccountIndexedAccountId
                ? undefined
                : fromAccountId,
              indexedAccountId: fromAccountIndexedAccountId ?? '',
              networkId: item.networkId,
              deriveType: defaultDeriveType ?? 'default',
            });
        } catch (_e) {
          orderAccount = undefined;
        }
        if (dataMessage) {
          const signHash = await new Promise<string>((resolve, reject) => {
            if (dataMessage && item.userAddress && orderAccount) {
              navigationToMessageConfirm({
                accountId: orderAccount.id,
                networkId: item.networkId,
                unsignedMessage: {
                  type: signedType ?? EMessageTypesEth.TYPED_DATA_V4,
                  message: dataMessage,
                  payload: [item.userAddress.toLowerCase(), dataMessage],
                },
                walletInternalSign: true,
                onSuccess: (result: string) => {
                  resolve(result);
                },
                onFail: (error: Error) => {
                  reject(error);
                },
                onCancel: () => {
                  reject(new Error('user cancel'));
                },
              });
            } else {
              reject(
                new Error(
                  `missing data: dataMessage: ${dataMessage ?? ''}, address: ${
                    orderAccount?.addressDetail.address ?? ''
                  }, networkId: ${item.networkId ?? ''}`,
                ),
              );
            }
          });
          if (signHash) {
            await backgroundApiProxy.serviceSwap.cancelLimitOrder({
              orderIds: [item.orderId],
              signature: signHash,
              signingScheme: ESigningScheme.EIP712,
              networkId: item.networkId,
              provider: item.provider,
              userAddress: item.userAddress,
            });
            await backgroundApiProxy.serviceSwap.swapLimitOrdersFetchLoop(
              fromAccountIndexedAccountId,
              !fromAccountIndexedAccountId
                ? (fromAccountId ?? dbAccountId)
                : undefined,
              true,
            );
            defaultLogger.swap.cancelLimitOrder.cancelLimitOrder({
              cancelFrom: source,
              chain: item.networkId,
              sourceTokenSymbol: item.fromTokenInfo.symbol,
              receivedTokenSymbol: item.toTokenInfo.symbol,
              sellTokenAmount: item.fromAmount,
            });
          }
        }
      }
    },
    [
      fromAccountIndexedAccountId,
      fromAccountId,
      navigationToMessageConfirm,
      dbAccountId,
    ],
  );

  const updateUnsignedTxAndSendTx = useCallback(
    async ({
      stepIndex,
      networkId,
      accountId,
      unsignedTxItem,
      gasInfo,
      isApprove,
      onSignAndSendProgress,
      reviewGuard,
    }: {
      stepIndex: number;
      networkId: string;
      accountId: string;
      unsignedTxItem: IUnsignedTxPro;
      gasInfo: ISwapGasInfo;
      isApprove: boolean;
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback;
      reviewGuard?: ISwapReviewRequestGuard;
    }) => {
      const updateExecutionState = (
        updater: (prev: ISwapReviewState) => ISwapReviewState,
      ) => updateSwapReviewState(updater, reviewGuard);
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (!gasInfo.common) {
        throw new OneKeyError('gasInfo.common is required');
      }
      const updatedUnsignedTxItem =
        await backgroundApiProxy.serviceSend.updateUnsignedTx({
          networkId,
          accountId,
          unsignedTx: unsignedTxItem,
          feeInfo: {
            common: {
              baseFee: gasInfo.common?.baseFee,
              feeDecimals: gasInfo.common?.feeDecimals,
              feeSymbol: gasInfo.common?.feeSymbol,
              nativeDecimals: gasInfo.common?.nativeDecimals,
              nativeSymbol: gasInfo.common?.nativeSymbol,
              nativeTokenPrice: gasInfo.common?.nativeTokenPrice,
            },
            gas: gasInfo.gas,
            gasEIP1559: gasInfo.gasEIP1559,
            feeUTXO: gasInfo.feeUTXO,
            feeTron: gasInfo.feeTron,
            feeSol: gasInfo.feeSol,
            feeCkb: gasInfo.feeCkb,
            feeAlgo: gasInfo.feeAlgo,
            feeDot: gasInfo.feeDot,
            feeBudget: gasInfo.feeBudget,
          },
        });
      const txSize =
        getSwapEncodedTxSize(updatedUnsignedTxItem.encodedTx) ??
        updatedUnsignedTxItem.txSize ??
        getSwapEncodedTxSize(unsignedTxItem.encodedTx) ??
        unsignedTxItem.txSize;
      const btcOutputValidationError = validateSwapBtcOutputs({
        networkId,
        encodedTx: updatedUnsignedTxItem.encodedTx,
        transferInfo:
          unsignedTxItem.transfersInfo?.[0] ??
          updatedUnsignedTxItem.transfersInfo?.[0],
      });
      if (btcOutputValidationError) {
        const tokenSymbol =
          updatedUnsignedTxItem.swapInfo?.sender.token.symbol ??
          unsignedTxItem.swapInfo?.sender.token.symbol ??
          gasInfo.common?.nativeSymbol ??
          '';
        const validationToast = getSwapBtcOutputValidationToast({
          networkId,
          tokenSymbol,
          validationError: btcOutputValidationError,
        });
        Toast.error({
          ...validationToast,
          toastId: [
            'swap-btc-output-validation',
            networkId,
            tokenSymbol,
            btcOutputValidationError.type,
            btcOutputValidationError.expectedAmountBase ?? '',
            btcOutputValidationError.actualAmountBase ?? '',
          ].join('-'),
        });
        throw new OneKeyAppError(
          [validationToast.title, validationToast.message]
            .filter(Boolean)
            .join(' '),
        );
      }
      const {
        totalNative,
        total,
        totalFiat,
        totalFiatForDisplay,
        totalNativeForDisplay,
      } = calculateFeeForSend({
        feeInfo: gasInfo as IFeeInfoUnit,
        nativeTokenPrice: gasInfo.common?.nativeTokenPrice ?? 0,
        txSize,
      });
      const checkLatestNativeBalanceRes = await checkLatestNativeTokenBalance({
        gasInfos: [{ gasInfo, txSize }],
        solanaRent: unsignedTxItem.solanaRent,
        networkId,
        token: unsignedTxItem.swapInfo?.sender.token,
        amount: unsignedTxItem.swapInfo?.sender.amount,
        otherFeeInfos:
          unsignedTxItem.swapInfo?.swapBuildResData.result?.fee?.otherFeeInfos,
        cachedNativeBalance: gasAccountReviewSessionRef.current?.nativeBalance,
      });
      const gasAccountAnalyticsContext =
        buildDirectSwapGasAccountAnalyticsContext({
          entryPoint: 'swapDirect',
          networkId,
          unsignedTx: unsignedTxItem,
          gasInfo,
          txSize,
          nativeBalance: checkLatestNativeBalanceRes.nativeBalance,
          useGasAccountByDefault: persistSettings.useGasAccountByDefault,
          fiatCurrency: persistSettings.currencyInfo.id,
        });
      if (!checkLatestNativeBalanceRes.isSufficient) {
        throw new OneKeyAppError('checkLatestNativeTokenBalance failed');
      }
      assertSwapReviewExecutionAllowed(reviewGuard);
      updateExecutionState((prev) =>
        updateSwapReviewStep({
          reviewState: prev,
          stepIndex,
          partialStep: {
            stepSubTitle: intl.formatMessage({
              id: ETranslations.swap_process_sign_and_sent_tx,
            }),
          },
        }),
      );
      await runDirectSwapGasAccountStep({
        context: gasAccountAnalyticsContext,
        failureStage: 'precheck',
        task: async () => {
          await backgroundApiProxy.serviceSend.precheckUnsignedTxs({
            networkId,
            accountId,
            unsignedTxs: [updatedUnsignedTxItem],
            precheckTiming: ESendPreCheckTimingEnum.Confirm,
          });
          assertSwapReviewExecutionAllowed(reviewGuard);
          await backgroundApiProxy.serviceTransaction.verifyTransaction({
            networkId,
            accountId,
            verifyTxTasks: ['feeInfo'],
            verifyTxFeeInfoParams: {
              feeAmount: totalNative,
              feeTokenSymbol: gasInfo.common?.nativeSymbol ?? '',
              doubleConfirm: true,
            },
            encodedTx: updatedUnsignedTxItem.encodedTx,
          });
        },
      });
      const gasAccountUiState = buildDirectSwapGasAccountUiState({
        gasInfo,
        unsignedTx: updatedUnsignedTxItem,
      });
      const sequenceQuote =
        isApprove && gasAccountUiState?.gasAccountQuote?.sequenceLegCount === 2
          ? gasAccountUiState.gasAccountQuote
          : undefined;
      const sequenceDeadline = sequenceQuote
        ? getSwapGasAccountDeadline(sequenceQuote)
        : undefined;
      let isNetworkFeeSponsored = isSwapGasCoveredBySponsor(gasInfo);
      const sendTxParams = {
        networkId,
        accountId,
        unsignedTx: updatedUnsignedTxItem,
        signOnly: false as const,
        // The direct pipeline never passes through the confirm page's fee
        // footer, so hand the resolved fee to the device stage card here.
        stageFeeInfo: {
          feeInfo: gasInfo as IFeeInfoUnit,
          total,
          totalNative,
          totalFiat,
          totalNativeForDisplay,
          totalFiatForDisplay,
        },
      };
      assertSwapReviewQuoteValid(reviewGuard);
      const res = await sendDirectSwapWithGasAccountAnalytics({
        context: gasAccountAnalyticsContext,
        gasAccountUiState,
        send: async (uiState) => {
          assertSwapReviewExecutionAllowed(reviewGuard);
          assertSwapReviewQuoteValid(reviewGuard);
          const reviewDeadline = reviewGuard?.execution?.isQuoteValid?.deadline;
          if (
            sequenceDeadline !== undefined &&
            !(sequenceDeadline > Date.now())
          ) {
            throw new SwapSequenceReviewRequired(true);
          }
          onSignAndSendProgress?.({ stage: 'entered', isApprove });
          try {
            return await backgroundApiProxy.serviceSend.signAndSendTransaction({
              ...sendTxParams,
              gasAccountUiState: uiState,
              // Only approval carries the quote, but both legs use its RPC.
              useDefaultRpc:
                !!sequenceQuote || gasInfo.gasAccountSequenceFunded,
              reviewQuoteValidUntil:
                sequenceDeadline === undefined
                  ? reviewDeadline
                  : Math.min(sequenceDeadline, reviewDeadline ?? Infinity),
            });
          } catch (error) {
            if (isSwapReviewSigningFailureBeforeBroadcast(error)) {
              onSignAndSendProgress?.({ stage: 'notSubmitted', isApprove });
              throw error;
            }
            if (isSwapReviewQuoteExpiredWithoutSubmission(error)) {
              onSignAndSendProgress?.({ stage: 'notSubmitted', isApprove });
              if (
                sequenceDeadline !== undefined &&
                sequenceDeadline <= Date.now()
              ) {
                throw new SwapSequenceReviewRequired(true);
              }
              throw new SwapReviewQuoteExpiredError(
                'Swap review quote expired',
              );
            }
            throw error;
          }
        },
        onGasAccountError: (error, entry) => {
          (error as IOneKeyError).autoToast = false;
          const message = intl.formatMessage({ id: entry.messageKey });
          if (sequenceQuote && entry.resultUnknown) throw error;
          if (!entry.suppressToast) {
            Toast.error({ title: message });
          }
          if (
            sequenceQuote &&
            (entry.strategy === EGasAccountErrorStrategy.Fallback ||
              entry.strategy === EGasAccountErrorStrategy.Refresh)
          ) {
            onSignAndSendProgress?.({ stage: 'notSubmitted', isApprove });
            throw new SwapSequenceReviewRequired(
              entry.strategy === EGasAccountErrorStrategy.Refresh,
            );
          }
          if (entry.strategy === EGasAccountErrorStrategy.Fallback) {
            isNetworkFeeSponsored = false;
            onSignAndSendProgress?.({ stage: 'notSubmitted', isApprove });
            return;
          }
          throw new OneKeyAppError({ message, autoToast: false });
        },
      });
      onSignAndSendProgress?.({
        stage: 'succeeded',
        isApprove,
        txId: res.txid,
        isResetApprove: updatedUnsignedTxItem.approveInfo?.amount === '0',
      });
      await persistBroadcastedSendHistory({
        buildDecodedTx: () =>
          backgroundApiProxy.serviceSend.buildDecodedTx({
            networkId,
            accountId,
            unsignedTx: updatedUnsignedTxItem,
            // a replayed payload is recorded as it is on the wire
            signedTx: res,
            feeInfo: {
              feeInfo: gasInfo as IFeeInfoUnit,
              total,
              totalNative,
              totalFiat,
              totalNativeForDisplay,
              totalFiatForDisplay,
            },
            saveToLocalHistory: true,
          }),
        saveHistory: (decodedTx) =>
          backgroundApiProxy.serviceHistory.saveSendConfirmHistoryTxs({
            networkId,
            accountId,
            data: {
              signedTx: res,
              decodedTx,
              approveInfo: updatedUnsignedTxItem.approveInfo,
              feeInfo: gasInfo as IFeeInfoUnit,
            },
          }),
      });
      return {
        ...res,
        gasFeeFiatValue: totalFiatForDisplay,
        gasFeeInNative: totalNativeForDisplay,
        isNetworkFeeSponsored,
      };
    },
    [
      checkLatestNativeTokenBalance,
      getSwapBtcOutputValidationToast,
      intl,
      persistSettings.currencyInfo.id,
      persistSettings.useGasAccountByDefault,
      updateSwapReviewState,
    ],
  );

  const swapEstimateFeeEvent = useCallback(
    (
      status: ESwapEventAPIStatus,
      networkId: string,
      accountId: string,
      message?: string,
      encodedTx?: string,
      swapInfo?: ISwapTxInfo,
      isBatch?: boolean,
    ) => {
      const swapType = getSwapExecutionTypeFromQuoteResult(
        swapInfo?.swapBuildResData.result,
      );
      defaultLogger.swap.swapEstimateFee.swapEstimateFee({
        status,
        message:
          message === undefined
            ? undefined
            : getSwapReviewErrorMessage(message),
        ...swapInfo?.reviewAnalyticsContext,
        quoteId:
          swapInfo?.reviewAnalyticsContext?.quoteId ??
          swapInfo?.swapBuildResData.result.quoteId,
        orderId: getSwapReviewOrderId(swapInfo) ?? '',
        swapType,
        slippage: slippageItem.value.toString(),
        router: JSON.stringify(
          swapInfo?.swapBuildResData.result.routesData ?? [],
        ),
        fromNetworkId: swapInfo?.sender.token.networkId ?? '',
        toNetworkId: swapInfo?.receiver.token.networkId ?? '',
        fromTokenSymbol: swapInfo?.sender.token.symbol ?? '',
        toTokenSymbol: swapInfo?.receiver.token.symbol ?? '',
        fromTokenAmount: swapInfo?.sender.amount ?? '',
        toTokenAmount: swapInfo?.receiver.amount ?? '',
        provider: swapInfo?.swapBuildResData.result.info.provider ?? '',
        providerName: swapInfo?.swapBuildResData.result.info.providerName ?? '',
        networkId,
        accountId,
        encodedTx: encodedTx ?? '',
        isBatch,
      });
    },
    [slippageItem.value],
  );

  const swapSendTxEvent = useCallback(
    (
      status: ESwapEventAPIStatus,
      networkId: string,
      accountId: string,
      error?: unknown,
      encodedTx?: string,
      swapInfo?: ISwapTxInfo,
      quoteResult?: IFetchQuoteResult,
    ) => {
      const swapType = getSwapExecutionTypeFromQuoteResult(
        swapInfo?.swapBuildResData.result,
      );
      defaultLogger.swap.swapSendTx.swapSendTx({
        fromAddress: fromUserAddress ?? '',
        toAddress: toUserAddress ?? '',
        status,
        error,
        ...swapInfo?.reviewAnalyticsContext,
        quoteId:
          swapInfo?.reviewAnalyticsContext?.quoteId ??
          swapInfo?.swapBuildResData.result.quoteId,
        orderId: getSwapReviewOrderId(swapInfo) ?? '',
        swapType,
        slippage: slippageItem.value.toString(),
        fromNetworkId: swapInfo?.sender.token.networkId ?? '',
        toNetworkId: swapInfo?.receiver.token.networkId ?? '',
        fromTokenSymbol: swapInfo?.sender.token.symbol ?? '',
        toTokenSymbol: swapInfo?.receiver.token.symbol ?? '',
        fromTokenAmount: swapInfo?.sender.amount ?? '',
        toTokenAmount: swapInfo?.receiver.amount ?? '',
        quoteToTokenAmount: quoteResult?.toAmount ?? '',
        router: JSON.stringify(
          swapInfo?.swapBuildResData.result.routesData ?? [],
        ),
        provider: swapInfo?.swapBuildResData.result.info.provider ?? '',
        providerName: swapInfo?.swapBuildResData.result.info.providerName ?? '',
        networkId,
        accountId,
        encodedTx: encodedTx ?? '',
      });
    },
    [slippageItem.value, fromUserAddress, toUserAddress],
  );

  const handleApproveFallbackOnSuccess = useCallback(
    (
      stepIndex: number,
      res?: ISendTxOnSuccessData[],
      shouldWaitApprove?: boolean,
      reviewGuard?: ISwapReviewRequestGuard,
      approvalRequestId?: string,
    ) => {
      if (res?.[0]) {
        const transactionSignedInfo = res[0].signedTx;
        const approveInfo = res[0].approveInfo;
        const txId = transactionSignedInfo.txid;
        setInAppNotificationAtom((prev) => {
          if (
            approvalRequestId &&
            prev.swapApprovingTransaction?.approvalRequestId ===
              approvalRequestId
          ) {
            return {
              ...prev,
              swapApprovingTransaction: {
                ...prev.swapApprovingTransaction,
                txId,
                status: shouldWaitApprove
                  ? prev.swapApprovingTransaction.status
                  : ESwapApproveTransactionStatus.SUCCESS,
                resetApproveIsMax: !!approveInfo?.isMax,
                ...(approveInfo
                  ? {
                      amount: approveInfo.amount,
                    }
                  : {}),
              },
            };
          }
          return prev;
        });
        if (!shouldWaitApprove && (!reviewGuard || reviewGuard.isCurrent())) {
          setSwapSteps((prev) =>
            updateSwapReviewStep({
              reviewState: prev,
              stepIndex,
              partialStep: {
                status: ESwapStepStatus.SUCCESS,
              },
            }),
          );
        }
      }
    },
    [setInAppNotificationAtom, setSwapSteps],
  );
  const handleApproveFallbackOnCancel = useCallback(
    (
      stepIndex: number,
      reviewGuard?: ISwapReviewRequestGuard,
      approvalRequestId?: string,
    ) => {
      if (approvalRequestId) {
        setInAppNotificationAtom((prev) =>
          prev.swapApprovingTransaction?.approvalRequestId ===
            approvalRequestId && !prev.swapApprovingTransaction.txId
            ? { ...prev, swapApprovingTransaction: undefined }
            : prev,
        );
      }
      if (reviewGuard && !reviewGuard.isCurrent()) {
        return;
      }
      setSwapSteps((prevSteps) =>
        updateSwapReviewStep({
          reviewState: prevSteps,
          stepIndex,
          partialStep: {
            status: ESwapStepStatus.FAILED,
          },
        }),
      );
    },
    [setSwapSteps, setInAppNotificationAtom],
  );

  const restoreExpiredFallbackReview = useCallback(
    (
      stepIndex: number,
      reviewGuard?: ISwapReviewRequestGuard,
      approvalRequestId?: string,
      resourceRental?: { txid: string; orderId?: string },
    ): boolean => {
      if (!reviewGuard?.isCurrent()) {
        return false;
      }
      const step = swapStepsRef.current.steps[stepIndex];
      if (!step || step.txHash || step.orderId || step.submitResultUnknown) {
        return false;
      }
      if (resourceRental) {
        updateSwapReviewState(
          (prev) =>
            updateSwapReviewStep({
              reviewState: prev,
              stepIndex,
              partialStep: {
                status: ESwapStepStatus.FAILED,
                canRetry: false,
                submitResultUnknown: true,
                resourceRental,
                errorMessage: intl.formatMessage({
                  id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                }),
              },
            }),
          reviewGuard,
        );
        return true;
      }
      if (approvalRequestId) {
        setInAppNotificationAtom((prev) =>
          prev.swapApprovingTransaction?.approvalRequestId ===
            approvalRequestId && !prev.swapApprovingTransaction.txId
            ? { ...prev, swapApprovingTransaction: undefined }
            : prev,
        );
      }
      updateSwapReviewState(
        (prev) =>
          updateSwapReviewStep({
            reviewState: prev,
            stepIndex,
            partialStep: {
              status: ESwapStepStatus.READY,
              stepSubTitle: undefined,
              errorMessage: undefined,
            },
          }),
        reviewGuard,
      );
      return true;
    },
    [intl, setInAppNotificationAtom, updateSwapReviewState],
  );

  const handleBuildTxFallbackOnSuccess = useCallback(
    async (
      res?: ISendTxOnSuccessData[],
      orderId?: string,
      reviewGuard?: ISwapReviewRequestGuard,
    ) => {
      if (res?.[0]) {
        const transactionSignedInfo = res[0].signedTx;
        const txId = transactionSignedInfo.txid;
        const { swapInfo } = transactionSignedInfo;
        const transactionDecodedInfo = res[0].decodedTx;
        const { totalFeeInNative, totalFeeFiatValue } = transactionDecodedInfo;
        if (swapInfo) {
          void onBuildTxSuccess(
            txId,
            swapInfo,
            orderId,
            totalFeeFiatValue,
            totalFeeInNative,
            res[0].isNetworkFeeSponsored,
            reviewGuard,
          );
        }
      }
      // An approval may come first; the swap carries the attribution to release.
      const sentSwapInfo = res?.find((item) => item.signedTx.swapInfo)?.signedTx
        .swapInfo;
      if (sentSwapInfo) {
        releaseRecentTokenPairAttribution(sentSwapInfo);
      }
    },
    [onBuildTxSuccess, releaseRecentTokenPairAttribution],
  );

  const handleBuildTxFallbackOnCancel = useCallback(
    async (stepIndex: number, reviewGuard?: ISwapReviewRequestGuard) => {
      if (reviewGuard && !reviewGuard.isCurrent()) {
        return;
      }
      setSwapSteps((prev) =>
        updateSwapReviewStep({
          reviewState: prev,
          stepIndex,
          partialStep: {
            status: ESwapStepStatus.FAILED,
          },
        }),
      );
    },
    [setSwapSteps],
  );

  const updateStepTitle = useCallback(
    (
      stepIndex: number,
      i: number,
      approveUnsignedTxArr?: IUnsignedTxPro[],
      reviewGuard?: ISwapReviewRequestGuard,
    ) => {
      if (reviewGuard && !reviewGuard.isCurrent()) return;
      if (swapStepsRef.current?.preSwapData?.isHWAndExBatchTransfer) {
        setSwapSteps((prev) =>
          updateSwapReviewStep({
            reviewState: prev,
            stepIndex,
            partialStep: {
              stepTitle: `${intl.formatMessage({
                id: ETranslations.swap_page_approve_and_swap,
              })} [ ${i + 1} / ${(approveUnsignedTxArr?.length ?? 0) + 1} ]`,
            },
          }),
        );
      }
    },
    [intl, setSwapSteps],
  );

  const onApproveTxSuccess = useCallback(
    (reviewGuard?: ISwapReviewRequestGuard) => {
      if (reviewGuard && !reviewGuard.isCurrent()) {
        return;
      }
      if (
        accountUtils.isQrAccount({
          accountId: fromAccountId ?? '',
        })
      ) {
        goBackQrCodeModal();
      }
    },
    [goBackQrCodeModal, fromAccountId],
  );

  const findGasInfo = useCallback(
    (stepGasInfos: ISwapGasFeeInfo[], encodedTx: IEncodedTx) => {
      return stepGasInfos?.find(
        (s) =>
          isEqual(s.encodeTx, encodedTx) ||
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          ((s.encodeTx as any)?.rawSignTx &&
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            (encodedTx as any)?.rawSignTx &&
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            (s.encodeTx as any)?.rawSignTx ===
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              (encodedTx as any)?.rawSignTx),
      );
    },
    [],
  );

  const buildGasInfo = useCallback(
    (
      gasRes: {
        gas?: IGasLegacy[];
        gasEIP1559?: IGasEIP1559[];
        feeUTXO?: IFeeUTXO[];
        feeTron?: IFeeTron[];
        feeSol?: IFeeSol[];
        feeCkb?: IFeeCkb[];
        feeAlgo?: IFeeAlgo[];
        feeDot?: IFeeDot[];
        feeBudget?: IFeeSui[];
        payer?: IGasPayer;
        gasAccountEligible?: boolean;
        gasAccountQuote?: IGasAccountQuote;
        gasAccountScenarioReason?: string;
        gasAccountSkipReason?: string;
      },
      gasCommon: {
        baseFee?: string;
        feeDecimals: number;
        feeSymbol: string;
        nativeDecimals: number;
        nativeSymbol: string;
        nativeTokenPrice?: number;
      },
      estimateFeeParams?: IEstimateFeeParams,
      useSponsoredRate = false,
    ) => {
      const feeLevel = useSponsoredRate ? undefined : swapNetWorkFeeLevel;
      let gasLet = gasRes.gas?.[1] ?? gasRes.gas?.[0];
      let gasEIP1559Let = gasRes.gasEIP1559?.[1] ?? gasRes.gasEIP1559?.[0];
      let feeUTXOLet = gasRes.feeUTXO?.[1] ?? gasRes.feeUTXO?.[0];
      let feeTronLet = gasRes.feeTron?.[1] ?? gasRes.feeTron?.[0];
      let feeSolLet = gasRes.feeSol?.[1] ?? gasRes.feeSol?.[0];
      let feeCkbLet = gasRes.feeCkb?.[1] ?? gasRes.feeCkb?.[0];
      let feeAlgoLet = gasRes.feeAlgo?.[1] ?? gasRes.feeAlgo?.[0];
      let feeDotLet = gasRes.feeDot?.[1] ?? gasRes.feeDot?.[0];
      let feeBudgetLet = gasRes.feeBudget?.[1] ?? gasRes.feeBudget?.[0];
      if (feeLevel?.networkFeeLevel === ESwapNetworkFeeLevel.LOW) {
        gasLet = gasRes.gas?.[0];
        gasEIP1559Let = gasRes.gasEIP1559?.[0];
        feeUTXOLet = gasRes.feeUTXO?.[0];
        feeTronLet = gasRes.feeTron?.[0];
        feeSolLet = gasRes.feeSol?.[0];
        feeCkbLet = gasRes.feeCkb?.[0];
        feeAlgoLet = gasRes.feeAlgo?.[0];
        feeDotLet = gasRes.feeDot?.[0];
        feeBudgetLet = gasRes.feeBudget?.[0];
      }
      if (feeLevel?.networkFeeLevel === ESwapNetworkFeeLevel.HIGH) {
        gasLet = gasRes.gas?.[2] ?? gasRes.gas?.[1] ?? gasRes.gas?.[0];
        gasEIP1559Let =
          gasRes.gasEIP1559?.[2] ??
          gasRes.gasEIP1559?.[1] ??
          gasRes.gasEIP1559?.[0];
        feeUTXOLet = gasRes.feeUTXO?.[0];
        feeTronLet = gasRes.feeTron?.[0];
        feeSolLet = gasRes.feeSol?.[0];
        feeCkbLet = gasRes.feeCkb?.[0];
        feeAlgoLet = gasRes.feeAlgo?.[0];
        feeDotLet = gasRes.feeDot?.[0];
        feeBudgetLet = gasRes.feeBudget?.[0];
      }

      const gasInfo = applyCustomPriorityFeeToGasInfo({
        gasInfo: {
          common: gasCommon,
          gas: gasLet,
          gasEIP1559: gasEIP1559Let,
          feeUTXO: feeUTXOLet,
          feeTron: feeTronLet,
          feeSol: feeSolLet,
          feeCkb: feeCkbLet,
          feeAlgo: feeAlgoLet,
          feeDot: feeDotLet,
          feeBudget: feeBudgetLet,
        },
        customPriorityFee: feeLevel?.customPriorityFee,
        estimateFeeParams,
      });
      // Gas Account sponsorship never applies to external-wallet accounts,
      // but `serviceGas.estimateFee` does not distinguish them. Drop the
      // sponsor flags at the source so the native-balance precheck, the fee
      // display, and the tx handed to the external wallet all use the real fee.
      if (accountUtils.isExternalAccount({ accountId: fromAccountId ?? '' })) {
        return gasInfo;
      }
      // Carry the Gas Account result from estimate-fee so it flows into the
      // preview badge and the send path broadcast quoteId.
      return {
        ...gasInfo,
        payer: gasRes.payer,
        gasAccountEligible: gasRes.gasAccountEligible,
        gasAccountQuote: gasRes.gasAccountQuote,
        gasAccountScenarioReason: gasRes.gasAccountScenarioReason,
        gasAccountSkipReason: gasRes.gasAccountSkipReason,
      };
    },
    [fromAccountId, swapNetWorkFeeLevel],
  );

  const estimateSwapBatch = useCallback(
    async ({
      networkId,
      accountId,
      accountAddress,
      transactions,
      requestSponsor,
      swapInfo,
      reviewPreparation,
      reviewedFees,
      refreshNonce = false,
    }: {
      networkId: string;
      accountId: string;
      accountAddress: string;
      transactions: IUnsignedTxPro[];
      requestSponsor: boolean;
      swapInfo?: ISwapTxInfo;
      reviewPreparation?: ISwapReviewPreparation;
      reviewedFees?: ISwapGasFeeInfo[];
      refreshNonce?: boolean;
    }) => {
      const refreshNonces = async () => {
        const nonce = await backgroundApiProxy.serviceSend.getNextNonce({
          networkId,
          accountId,
          accountAddress,
        });
        return Promise.all(
          transactions.map((unsignedTx, index) =>
            backgroundApiProxy.serviceSend.updateUnsignedTx({
              networkId,
              accountId,
              unsignedTx,
              nonceInfo: { nonce: nonce + index },
            }),
          ),
        );
      };
      const estimate = async (txs: IUnsignedTxPro[]) => {
        const params = await Promise.all(
          txs.map(({ encodedTx }) =>
            backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId,
              accountId,
              encodedTx,
            }),
          ),
        );
        const encodedTxs = params.map((p) => p.encodedTx ?? {});
        const response = await backgroundApiProxy.serviceGas
          .batchEstimateFee({
            networkId,
            accountId,
            encodedTxs,
            accountAddress,
            gasAccountEnabled: requestSponsor,
            scenario: 'swap',
            lockedUserNonce: txs[0].nonce,
          })
          .catch((error: unknown) => {
            void swapEstimateFeeEvent(
              ESwapEventAPIStatus.FAIL,
              networkId,
              accountId,
              getSwapReviewErrorMessage(error),
              undefined,
              swapInfo,
              true,
            );
            throw error;
          });
        void swapEstimateFeeEvent(
          ESwapEventAPIStatus.SUCCESS,
          networkId,
          accountId,
          undefined,
          undefined,
          swapInfo,
          true,
        );
        if (response.txFees.length !== txs.length) {
          throw new OneKeyAppError('Incomplete swap batch estimate');
        }
        const first = response.txFees[0];
        const quote = getSwapGasAccountSequenceQuote(response.txFees);
        const staleNonce =
          first.gasAccountSkipReason === 'sponsor_user_nonce_stale' ||
          first.gasAccountScenarioReason === 'sponsor_user_nonce_stale';
        const expired =
          quote && !(getSwapGasAccountDeadline(quote) > Date.now());
        return { txs, params, response, staleNonce, expired, quote };
      };

      return measureSwapReviewStage(
        reviewPreparation,
        'estimateFee',
        async () => {
          let batch = await estimate(
            refreshNonce ? await refreshNonces() : transactions,
          );
          // Refresh only a stale binding, once. A simulation refusal or
          // throttling is a final fee decision for this request.
          if (requestSponsor && (batch.staleNonce || batch.expired)) {
            batch = await estimate(
              batch.staleNonce ? await refreshNonces() : batch.txs,
            );
          }
          if (requestSponsor && (batch.staleNonce || batch.expired)) {
            throw new OneKeyAppError('Stale swap batch estimate');
          }
          const { txs, response, params } = batch;
          const sponsored = requestSponsor && !!batch.quote;
          const fees = markSwapGasAccountSequenceFunding(
            response.txFees.map((fee, index) =>
              buildGasInfo(
                fee,
                response.common,
                params[index].estimateFeeParams,
                sponsored,
              ),
            ),
            requestSponsor,
          );
          return {
            txs,
            gasInfos: txs.map((tx, i) => {
              const leg = {
                encodeTx: tx.encodedTx,
                gasInfo: fees[i],
                txSize: tx.txSize,
              };
              return keepReviewedGasPrice(
                reviewedFees?.[i],
                leg,
                response.txFees[i].gas?.[0],
              );
            }),
          };
        },
      );
    },
    [buildGasInfo, swapEstimateFeeEvent],
  );

  const sendTxActions = useCallback(
    async (
      isApprove: boolean,
      stepIndex: number,
      networkId: string,
      accountId: string,
      buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams,
      approveUnsignedTxArr?: IUnsignedTxPro[],
      quoteResult?: IFetchQuoteResult,
      needFetchGas?: boolean,
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback,
      reviewGuard?: ISwapReviewRequestGuard,
    ) => {
      const updateExecutionState = (
        updater: (prev: ISwapReviewState) => ISwapReviewState,
      ) => updateSwapReviewState(updater, reviewGuard);
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (!fromToken || !fromAccountId || !fromUserAddress) {
        throw new OneKeyError('account error');
      }
      const stepGasInfos = (
        reviewGuard?.execution?.state ?? swapStepsRef.current
      ).preSwapData.netWorkFee?.gasInfos;
      const swapInfo = buildUnsignedParams?.swapInfo;
      // Honor an explicit confirmation of the new self-paid total.
      const batchFeePayer = reviewGuard?.execution?.batchFeePayer;
      const isGasAccountEnabled = await shouldRequestSwapGasAccount({
        networkId,
        swapInfo,
        quoteResult,
        approveTxCount: approveUnsignedTxArr?.length,
        allowApproveSequence:
          allowGasAccountApproveSequence && batchFeePayer !== 'user',
      });
      const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
      if (approveUnsignedTxArr?.length && approveUnsignedTxArr.length > 0) {
        buildUnsignedParamsCheckNonce.prevNonce =
          approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
      }
      updateExecutionState((prev) =>
        updateSwapReviewStep({
          reviewState: prev,
          stepIndex,
          partialStep: {
            stepSubTitle: intl.formatMessage({
              id: ETranslations.swap_process_build_and_estimate_tx,
            }),
          },
        }),
      );
      let lastTxRes: ISwapSendTxResult | undefined;
      const unsignedTx =
        await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
          ...buildUnsignedParamsCheckNonce,
          isInternalSwap: true,
        });
      const vaultSettings =
        await backgroundApiProxy.serviceNetwork.getVaultSettings({
          networkId,
        });
      const supportsBatch = vaultSettings.supportBatchEstimateFee?.[networkId];
      if (
        batchFeePayer &&
        (approveUnsignedTxArr?.length !== 1 || !supportsBatch)
      ) {
        throw new OneKeyAppError('Swap approval sequence changed');
      }
      if (approveUnsignedTxArr?.length && supportsBatch) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        // A send-time quote can be the first sponsored estimate. Keep its
        // failures out of the separate-transaction fallback as well.
        if (isGasAccountEnabled && reviewGuard?.execution) {
          reviewGuard.execution.batchFeePayer = 'gasAccount';
        }
        const cachedFees =
          isGasAccountEnabled || batchFeePayer
            ? []
            : unsignedTxArr.flatMap((tx) => {
                const cached = findGasInfo(stepGasInfos ?? [], tx.encodedTx);
                return cached &&
                  canReuseSwapReviewGasInfo({
                    cachedGasInfo: cached.gasInfo,
                    needFetchGas,
                    isGasAccountEnabled,
                  })
                  ? [cached]
                  : [];
              });
        const estimate = (
          transactions: IUnsignedTxPro[],
          requestSponsor: boolean,
          refreshNonce = false,
        ) =>
          estimateSwapBatch({
            accountId,
            networkId,
            accountAddress: fromUserAddress,
            transactions,
            requestSponsor,
            refreshNonce,
            swapInfo,
            reviewedFees:
              batchFeePayer !== 'gasAccount' &&
              (batchFeePayer === 'user' || allowGasAccountApproveSequence) &&
              transactions.length === 2
                ? stepGasInfos
                : undefined,
          });
        const batch =
          cachedFees.length === unsignedTxArr.length
            ? { txs: unsignedTxArr, gasInfos: cachedFees }
            : await estimate(unsignedTxArr, isGasAccountEnabled);
        const checkBatchBalance = (gasInfos: ISwapGasFeeInfo[]) =>
          checkLatestNativeTokenBalance({
            networkId,
            gasInfos,
            solanaRent: unsignedTx.solanaRent,
            token: swapInfo?.sender.token,
            amount: swapInfo?.sender.amount,
            otherFeeInfos: swapInfo?.swapBuildResData.result.fee?.otherFeeInfos,
          });
        const returnToReview = (
          gasInfos: ISwapGasFeeInfo[],
          sufficient: boolean,
        ) => {
          const netWorkFee = buildReviewNetworkFee(gasInfos);
          updateExecutionState((prev) => ({
            ...updateSwapReviewStep({
              reviewState: prev,
              stepIndex,
              partialStep: {
                status: ESwapStepStatus.READY,
                stepSubTitle: undefined,
              },
            }),
            preSwapData: {
              ...prev.preSwapData,
              netWorkFee,
              reviewRequiresConfirmation: true,
              stepBeforeActionsError: !sufficient,
              supportNetworkFeeLevel: true,
            },
          }));
        };
        const quote = getSwapGasAccountSequenceQuote(
          batch.gasInfos.map(({ gasInfo }) => gasInfo),
        );
        if (
          !quote &&
          (batchFeePayer ||
            (allowGasAccountApproveSequence && unsignedTxArr.length === 2))
        ) {
          const balance = await checkBatchBalance(batch.gasInfos);
          const isSufficient =
            balance.isSufficient && balance.nativeBalance !== undefined;
          const lostSponsor = batchFeePayer === 'gasAccount';
          if (
            lostSponsor ||
            !isSufficient ||
            !isBatchWithinReviewedFees(stepGasInfos, batch.gasInfos)
          ) {
            if (isSufficient && reviewGuard?.isCurrent()) {
              if (lostSponsor) {
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.wallet_gas_sponsor_unavailable_switched_to_network_fee__msg,
                  }),
                });
              } else {
                Toast.message({
                  title: intl.formatMessage({
                    id: ETranslations.network_fee_check_unavailable__desc,
                  }),
                });
              }
            }
            returnToReview(batch.gasInfos, isSufficient);
            return;
          }
        }
        for (let i = 0; i < batch.txs.length; i += 1) {
          const unsignedTxItem = batch.txs[i];
          const isApproval = i < batch.txs.length - 1;
          try {
            assertSwapReviewExecutionAllowed(reviewGuard);
            updateStepTitle(stepIndex, i, approveUnsignedTxArr, reviewGuard);
            const res = await updateUnsignedTxAndSendTx({
              isApprove: isApproval,
              onSignAndSendProgress,
              reviewGuard,
              stepIndex,
              networkId,
              accountId,
              unsignedTxItem,
              gasInfo: batch.gasInfos[i].gasInfo,
            });
            if (isApproval) {
              onApproveTxSuccess(reviewGuard);
            } else {
              lastTxRes = res;
            }
          } catch (error) {
            if (quote && i === 0) {
              if (error instanceof SwapSequenceReviewRequired) {
                const next = await estimate(
                  batch.txs,
                  error.refreshSponsor,
                  error.refreshSponsor,
                );
                const balance = await checkBatchBalance(next.gasInfos);
                returnToReview(
                  next.gasInfos,
                  balance.isSufficient &&
                    (isSwapGasCoveredBySponsor(next.gasInfos[0].gasInfo) ||
                      balance.nativeBalance !== undefined),
                );
                return;
              }
              // A transport failure can reach us without a mapped GA code.
              // Only an accepted approval for this exact signed payload can
              // advance to swap; never resubmit the approval on uncertainty.
              if (
                !unsignedTxItem.uuid ||
                isSwapSendCancelled(error, accountId) ||
                isSwapReviewSigningFailureBeforeBroadcast(error) ||
                (!isGasAccountSubmitResultUnknownError(error) &&
                  getGasAccountRequestStage(error) !==
                    EGasAccountRequestStage.Send)
              ) {
                throw error;
              }
              const fact = await backgroundApiProxy.serviceSend
                .resolveBroadcastAcceptanceFactByUuid({
                  uuid: unsignedTxItem.uuid,
                  networkId,
                  accountId,
                  expectedAccountAddress: fromUserAddress,
                })
                .catch(() => {
                  defaultLogger.app.error.log(
                    '[Swap] approvalAcceptance: lookupFailed',
                  );
                  throw error;
                });
              if (fact?.status !== 'accepted') {
                defaultLogger.app.error.log(
                  '[Swap] approvalAcceptance: unconfirmed',
                );
                throw error;
              }
              if (fact.sourceTxFailed) {
                updateExecutionState((prev) =>
                  updateSwapReviewStep({
                    reviewState: prev,
                    stepIndex,
                    partialStep: {
                      status: ESwapStepStatus.FAILED,
                      canRetry: false,
                      txHash: fact.txid,
                      errorMessage: intl.formatMessage({
                        id: ETranslations.swap_review_transaction_failed,
                      }),
                    },
                  }),
                );
                return;
              }
              onSignAndSendProgress?.({
                stage: 'succeeded',
                isApprove: true,
                txId: fact.txid,
              });
              onApproveTxSuccess(reviewGuard);
            } else {
              if (!isApprove && !isApproval) {
                void swapSendTxEvent(
                  ESwapEventAPIStatus.FAIL,
                  networkId,
                  accountId,
                  error,
                  JSON.stringify(unsignedTxItem.encodedTx ?? ''),
                  swapInfo,
                  quoteResult,
                );
              }
              throw error;
            }
          }
        }
      } else if (
        approveUnsignedTxArr?.length &&
        approveUnsignedTxArr.length > 0
      ) {
        const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
        if (
          unsignedTxArr.every((tx) =>
            findGasInfo(stepGasInfos ?? [], tx.encodedTx),
          ) &&
          !needFetchGas
        ) {
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            const gasInfoFinal = findGasInfo(
              stepGasInfos ?? [],
              unsignedTxItem.encodedTx,
            )?.gasInfo;
            if (gasInfoFinal) {
              try {
                assertSwapReviewExecutionAllowed(reviewGuard);
                updateStepTitle(
                  stepIndex,
                  i,
                  approveUnsignedTxArr,
                  reviewGuard,
                );
                const res = await updateUnsignedTxAndSendTx({
                  isApprove: i < unsignedTxArr.length - 1,
                  onSignAndSendProgress,
                  reviewGuard,
                  stepIndex,
                  networkId,
                  accountId,
                  unsignedTxItem,
                  gasInfo: gasInfoFinal,
                });
                if (i === unsignedTxArr.length - 1) {
                  lastTxRes = res;
                } else {
                  void onApproveTxSuccess(reviewGuard);
                }
              } catch (e) {
                if (!isApprove && i === unsignedTxArr.length - 1) {
                  void swapSendTxEvent(
                    ESwapEventAPIStatus.FAIL,
                    networkId,
                    accountId,
                    e,
                    JSON.stringify(unsignedTxItem.encodedTx ?? ''),
                    swapInfo,
                    quoteResult,
                  );
                }
                throw e;
              }
            }
          }
        } else {
          let lastTxUseGasInfo: IFeeInfoUnit | undefined;
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            if (i === unsignedTxArr.length - 1) {
              let specialGasLimit: string | undefined;
              const unsignedTxSwapInfo = unsignedTxItem.swapInfo;
              const internalSwapGasLimit =
                unsignedTxSwapInfo?.swapBuildResData.result.gasLimit;
              const internalSwapRoutes =
                unsignedTxSwapInfo?.swapBuildResData.result.routesData;
              const baseGasLimit =
                lastTxUseGasInfo?.gas?.gasLimit ??
                lastTxUseGasInfo?.gasEIP1559?.gasLimit;
              if (!isNil(internalSwapGasLimit)) {
                specialGasLimit = new BigNumber(internalSwapGasLimit).toFixed();
              } else if (internalSwapRoutes && internalSwapRoutes.length > 0) {
                const allRoutesLength = internalSwapRoutes.reduce(
                  (acc, cur) => acc.plus(cur.subRoutes?.flat().length ?? 1),
                  new BigNumber(0),
                );
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    allRoutesLength
                      .plus(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
                      .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP),
                  )
                  .toFixed();
              } else {
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    new BigNumber(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP).plus(
                      BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
                    ),
                  )
                  .toFixed();
              }
              const lastTxGasInfo = {
                common: lastTxUseGasInfo?.common,
                gas: lastTxUseGasInfo?.gas
                  ? {
                      ...lastTxUseGasInfo.gas,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gas.gasLimit,
                    }
                  : undefined,
                gasEIP1559: lastTxUseGasInfo?.gasEIP1559
                  ? {
                      ...lastTxUseGasInfo.gasEIP1559,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gasEIP1559.gasLimit,
                    }
                  : undefined,
              };
              assertSwapReviewExecutionAllowed(reviewGuard);
              updateStepTitle(stepIndex, i, approveUnsignedTxArr, reviewGuard);
              try {
                lastTxRes = await updateUnsignedTxAndSendTx({
                  isApprove: false,
                  onSignAndSendProgress,
                  reviewGuard,
                  stepIndex,
                  networkId,
                  accountId,
                  unsignedTxItem,
                  gasInfo: lastTxGasInfo,
                });
              } catch (error) {
                const errorInfo = error as IOneKeyError | undefined;
                const isUserCancellation =
                  errorInfo?.key === 'global.cancel' ||
                  errorInfo?.code === 803 ||
                  String(errorInfo?.message ?? '')
                    .toLowerCase()
                    .includes('reject');
                if (!isUserCancellation) {
                  logSwapReviewApiResult({
                    event: 'sendTx',
                    swapInfo,
                    status: ESwapEventAPIStatus.FAIL,
                    error,
                  });
                }
                throw error;
              }
            } else {
              const estimateFeeParams =
                await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                  networkId,
                  accountId,
                  encodedTx: unsignedTxItem.encodedTx,
                });
              const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
                ...estimateFeeParams,
                accountAddress: fromUserAddress,
                networkId,
                accountId,
                scenario: 'swap',
              });
              const gasParseInfo = buildGasInfo(
                gasRes,
                gasRes.common,
                estimateFeeParams.estimateFeeParams,
              );
              if (i === unsignedTxArr.length - 2) {
                lastTxUseGasInfo = {
                  common: gasRes.common,
                  gas: gasParseInfo.gas,
                  gasEIP1559: gasParseInfo.gasEIP1559,
                };
              }
              assertSwapReviewExecutionAllowed(reviewGuard);
              updateStepTitle(stepIndex, i, approveUnsignedTxArr, reviewGuard);
              await updateUnsignedTxAndSendTx({
                isApprove: true,
                onSignAndSendProgress,
                reviewGuard,
                stepIndex,
                networkId,
                accountId,
                unsignedTxItem,
                gasInfo: gasParseInfo,
              });
              void onApproveTxSuccess(reviewGuard);
            }
          }
        }
      } else if (
        canReuseSwapReviewGasInfo({
          cachedGasInfo: findGasInfo(stepGasInfos ?? [], unsignedTx.encodedTx)
            ?.gasInfo,
          needFetchGas,
          isGasAccountEnabled,
        })
      ) {
        const gasInfoFinal = findGasInfo(
          stepGasInfos ?? [],
          unsignedTx.encodedTx,
        )?.gasInfo;
        if (gasInfoFinal) {
          try {
            lastTxRes = await updateUnsignedTxAndSendTx({
              isApprove,
              onSignAndSendProgress,
              reviewGuard,
              stepIndex,
              networkId,
              accountId,
              unsignedTxItem: unsignedTx,
              gasInfo: gasInfoFinal,
            });
          } catch (e) {
            if (!isApprove) {
              void swapSendTxEvent(
                ESwapEventAPIStatus.FAIL,
                networkId,
                accountId,
                e,
                JSON.stringify(unsignedTx.encodedTx ?? ''),
                swapInfo,
                quoteResult,
              );
            }
            throw e;
          }
        }
      } else {
        const estimateFeeParams =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            networkId,
            accountId,
            encodedTx: unsignedTx.encodedTx,
          });
        let estimateSucceeded = false;
        try {
          const gasRes = await backgroundApiProxy.serviceGas.estimateFee({
            ...estimateFeeParams,
            accountAddress: fromUserAddress,
            networkId,
            accountId,
            scenario: 'swap',
            gasAccountEnabled: isGasAccountEnabled,
            transfersInfo: unsignedTx.transfersInfo,
            // Bind the sponsor quote to the nonce that will actually broadcast.
            // prepareSendConfirmUnsignedTx already resolved it on the same
            // unsignedTx, so estimate and broadcast share one nonce (avoids the
            // 40209 NONCE_CHANGED quote drift seen on the confirm page).
            lockedUserNonce:
              typeof unsignedTx.nonce === 'number'
                ? unsignedTx.nonce
                : undefined,
          });
          estimateSucceeded = true;
          if (!isApprove) {
            void swapEstimateFeeEvent(
              ESwapEventAPIStatus.SUCCESS,
              networkId,
              accountId,
              undefined,
              JSON.stringify(unsignedTx.encodedTx ?? ''),
              swapInfo,
            );
          }
          const gasParseInfo = applyEvmThorSwapGasLimit({
            networkId,
            buildTx: unsignedTx.swapInfo?.swapBuildResData,
            gasInfo: buildGasInfo(
              gasRes,
              gasRes.common,
              estimateFeeParams.estimateFeeParams,
            ),
          });
          try {
            lastTxRes = await updateUnsignedTxAndSendTx({
              isApprove,
              onSignAndSendProgress,
              reviewGuard,
              stepIndex,
              networkId,
              accountId,
              unsignedTxItem: unsignedTx,
              gasInfo: gasParseInfo,
            });
          } catch (e) {
            if (!isApprove) {
              void swapSendTxEvent(
                ESwapEventAPIStatus.FAIL,
                networkId,
                accountId,
                e,
                JSON.stringify(unsignedTx.encodedTx ?? ''),
                swapInfo,
                quoteResult,
              );
            }
            throw e;
          }
        } catch (e: any) {
          if (!estimateSucceeded && !isApprove) {
            void swapEstimateFeeEvent(
              ESwapEventAPIStatus.FAIL,
              networkId,
              accountId,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              e?.message ?? 'unknown error',
              JSON.stringify(unsignedTx.encodedTx ?? ''),
              swapInfo,
            );
          }
          throw e;
        }
      }
      if (!isApprove && lastTxRes) {
        void swapSendTxEvent(
          ESwapEventAPIStatus.SUCCESS,
          networkId,
          accountId,
          undefined,
          JSON.stringify(unsignedTx.encodedTx ?? ''),
          swapInfo,
          quoteResult,
        );
      }
      return lastTxRes;
    },
    [
      fromToken,
      fromAccountId,
      fromUserAddress,
      updateSwapReviewState,
      intl,
      findGasInfo,
      estimateSwapBatch,
      checkLatestNativeTokenBalance,
      updateStepTitle,
      updateUnsignedTxAndSendTx,
      onApproveTxSuccess,
      swapSendTxEvent,
      swapEstimateFeeEvent,
      buildGasInfo,
      allowGasAccountApproveSequence,
    ],
  );

  const getApproveUnsignedTx = useCallback(
    async (
      amount: string,
      isMax: boolean,
      data?: IFetchQuoteResult,
      prevNonce?: number,
    ) => {
      if (data?.allowanceResult?.allowanceTarget && fromUserAddress) {
        const approveInfo: IApproveInfo = {
          owner: fromUserAddress,
          spender: data.allowanceResult.allowanceTarget,
          amount,
          isMax: amount === '0' ? false : isMax,
          tokenInfo: {
            ...data.fromTokenInfo,
            isNative: !!data.fromTokenInfo.isNative,
            address: data.fromTokenInfo.contractAddress,
            name: data.fromTokenInfo.name ?? data.fromTokenInfo.symbol,
          },
          swapApproveRes: data,
        };
        if (fromAccountId) {
          const unsignedTx =
            await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
              networkId: data.fromTokenInfo.networkId,
              accountId: fromAccountId ?? '',
              approveInfo,
              prevNonce,
            });
          return { unsignedTx, approveInfo };
        }
      }
      return { unsignedTx: undefined, approveInfo: undefined };
    },
    [fromAccountId, fromUserAddress],
  );
  const approveTxNew = useCallback(
    async (
      stepIndex: number,
      amount: string,
      isMax: boolean,
      data?: IFetchQuoteResult,
      shouldFallback?: boolean,
      shouldWaitApprove?: boolean,
      needFetchGas?: boolean,
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback,
      reviewGuard?: ISwapReviewRequestGuard,
      approvalRequestId?: string,
    ) => {
      assertSwapReviewExecutionAllowed(reviewGuard);

      if (data?.allowanceResult?.allowanceTarget && fromUserAddress) {
        const approveInfo: IApproveInfo = {
          owner: fromUserAddress,
          spender: data.allowanceResult.allowanceTarget,
          amount,
          isMax: amount === '0' ? false : isMax,
          tokenInfo: {
            ...data.fromTokenInfo,
            isNative: !!data.fromTokenInfo.isNative,
            address: data.fromTokenInfo.contractAddress,
            name: data.fromTokenInfo.name ?? data.fromTokenInfo.symbol,
          },
          swapApproveRes: data,
        };
        if (fromAccountId) {
          if (shouldFallback) {
            const checkReviewQuoteBeforeSend = (params?: {
              preSendTx?: { txid: string; orderId?: string };
            }) => {
              assertSwapReviewExecutionAllowed(reviewGuard);
              if (reviewGuard?.execution?.isQuoteValid?.() === false) {
                throw new BeforeSendAbortError(
                  'Swap review quote expired',
                  () =>
                    restoreExpiredFallbackReview(
                      stepIndex,
                      reviewGuard,
                      approvalRequestId,
                      params?.preSendTx,
                    ),
                );
              }
            };
            await navigationToTxConfirm({
              isInternalSwap: true,
              isNavigationCurrent: () => canExecuteSwapReview(reviewGuard),
              onBeforePreActions: () => checkReviewQuoteBeforeSend(),
              onBeforeSend: checkReviewQuoteBeforeSend,
              reviewQuoteValidUntil:
                reviewGuard?.execution?.isQuoteValid?.deadline,
              approvesInfo: [approveInfo],
              onSuccess: (successData: ISendTxOnSuccessData[]) =>
                handleApproveFallbackOnSuccess(
                  stepIndex,
                  successData,
                  shouldWaitApprove,
                  reviewGuard,
                  approvalRequestId,
                ),
              onCancel: () =>
                handleApproveFallbackOnCancel(
                  stepIndex,
                  reviewGuard,
                  approvalRequestId,
                ),
            });
          } else {
            const res = await sendTxActions(
              true,
              stepIndex,
              data.fromTokenInfo.networkId,
              fromAccountId ?? '',
              {
                networkId: data.fromTokenInfo.networkId,
                accountId: fromAccountId ?? '',
                approveInfo,
              },
              undefined,
              data,
              needFetchGas,
              onSignAndSendProgress,
              reviewGuard,
            );
            if (res) {
              void onApproveTxSuccess(reviewGuard);
            }
            return res;
          }
        }
      }
    },
    [
      onApproveTxSuccess,
      handleApproveFallbackOnCancel,
      handleApproveFallbackOnSuccess,
      restoreExpiredFallbackReview,
      navigationToTxConfirm,
      sendTxActions,
      fromAccountId,
      fromUserAddress,
    ],
  );

  const logSwapBuildResult = useCallback(
    (
      buildSwapRes: IFetchBuildTxResponse,
      quoteResult: IFetchQuoteResult,
      slippagePercentage: number,
      reviewAnalyticsContext: ISwapReviewAnalyticsContext | undefined,
      isPreBuild: boolean,
    ) => {
      try {
        const swapType = getSwapExecutionTypeFromQuoteResult(
          buildSwapRes.result,
        );
        const buildRoutes = buildSwapRes.result?.routesData;
        const quoteRoutes = quoteResult?.routesData;
        const routes =
          !buildRoutes?.length && quoteRoutes?.length
            ? quoteRoutes
            : buildRoutes;
        const recentPairPick = bindRecentTokenPairAttribution(buildSwapRes);
        defaultLogger.swap.createSwapOrder.swapCreateOrder({
          ...reviewAnalyticsContext,
          quoteId: reviewAnalyticsContext?.quoteId ?? quoteResult?.quoteId,
          isPreBuild,
          fromTokenAmount: buildSwapRes.result?.fromAmount ?? '',
          toTokenAmount: buildSwapRes.result?.toAmount ?? '',
          quoteToTokenAmount: quoteResult?.toAmount ?? '',
          fromAddress: fromUserAddress ?? '',
          toAddress: toUserAddress ?? '',
          status: ESwapEventAPIStatus.SUCCESS,
          walletType:
            swapFromAddressInfo.accountInfo?.wallet?.type ?? 'unknown',
          deviceType: swapFromAddressInfo.accountInfo?.device?.deviceType,
          swapProvider: buildSwapRes.result?.info.provider ?? '',
          swapProviderName: buildSwapRes.result?.info.providerName ?? '',
          swapType,
          slippage: slippagePercentage.toString(),
          sourceChain: buildSwapRes.result?.fromTokenInfo.networkId ?? '',
          receivedChain: buildSwapRes.result?.toTokenInfo.networkId ?? '',
          sourceTokenSymbol: buildSwapRes.result?.fromTokenInfo.symbol ?? '',
          receivedTokenSymbol: buildSwapRes.result?.toTokenInfo.symbol ?? '',
          feeType: buildSwapRes.result?.fee?.percentageFee?.toString() ?? '0',
          router: JSON.stringify(routes ?? ''),
          isFirstTime: isFirstTimeSwap,
          createFrom: getSwapCreateFrom({
            isSwapPro: focusSwapPro,
            isModalPage,
          }),
          fromRecentTokenPair: !!recentPairPick,
          orderId: buildSwapRes?.orderId ?? '',
          orderType: getSwapAnalyticsCategoryFromSwapType(swapType),
          ...getStockTradeAnalyticsPayload({
            protocol: buildSwapRes.result?.protocol,
            fromToken: buildSwapRes.result?.fromTokenInfo,
            toToken: buildSwapRes.result?.toTokenInfo,
          }),
        });
      } catch {
        // Analytics must not turn a successful build into a transaction failure.
      }
    },
    [
      fromUserAddress,
      toUserAddress,
      swapFromAddressInfo.accountInfo?.wallet?.type,
      swapFromAddressInfo.accountInfo?.device?.deviceType,
      isFirstTimeSwap,
      focusSwapPro,
      isModalPage,
      bindRecentTokenPairAttribution,
    ],
  );

  const swapBuildFinish = useCallback(
    async (buildSwapRes: { orderId?: string; result?: IFetchQuoteResult }) => {
      if (buildSwapRes?.result?.protocol === EProtocolOfExchange.SWAP) {
        void syncRecentTokenPairs({
          swapFromToken: fromToken as ISwapToken,
          swapToToken: toToken as ISwapToken,
        });
      } else if (buildSwapRes?.result?.protocol === EProtocolOfExchange.LIMIT) {
        appEventBus.emit(
          EAppEventBusNames.SwapLimitOrderBuildSuccess,
          undefined,
        );
        void backgroundApiProxy.serviceSwap.swapLimitOrdersFetchLoop(
          fromAccountIndexedAccountId,
          !fromAccountIndexedAccountId
            ? (fromAccountId ?? dbAccountId)
            : undefined,
          true,
        );
      }

      setPersistSettings((prev) => ({
        ...prev,
        isFirstTimeSwap: false,
      }));
    },
    [
      fromToken,
      setPersistSettings,
      fromAccountId,
      dbAccountId,
      fromAccountIndexedAccountId,
      syncRecentTokenPairs,
      toToken,
    ],
  );

  const buildSwapAction = useCallback(
    async (
      currentFromToken?: ISwapToken,
      currentToToken?: ISwapToken,
      data?: IFetchQuoteResult,
      options?: IBuildSwapActionOptions,
    ): Promise<NonNullable<ISwapPreSwapData['swapBuildResultData']>> => {
      const {
        skipLoading = false,
        forceRebuild = false,
        slippagePercentage,
        useCustomSlippage = false,
        updateReviewState = true,
        onQuoteBalanceChecked,
        reviewGuard,
        reviewPreparation,
        isPreBuild = false,
        reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
          data?.quoteId,
        ),
      } = options ?? {};
      const updateReviewSteps = (
        updater: (prev: ISwapReviewState) => ISwapReviewState,
      ) => updateSwapReviewState(updater, reviewGuard);
      const getReviewState = () =>
        reviewGuard?.execution?.state ?? swapStepsRef.current;
      const reviewSlippagePercentage =
        getReviewState().preSwapData.slippage ?? slippageItem.value;
      const effectiveSlippagePercentage =
        slippagePercentage ??
        (data?.protocol === EProtocolOfExchange.STOCK
          ? (data.slippage ?? reviewSlippagePercentage)
          : reviewSlippagePercentage);
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        const { fromAmount, toAmount } = data;
        const isXmrSource = isXmrSwapNetwork(data.fromTokenInfo.networkId);
        const existingBuildResult =
          getReviewState().preSwapData.swapBuildResultData;
        const matchesCurrentQuoteAndAccount = (
          buildResult: ISwapPreSwapData['swapBuildResultData'],
        ) =>
          buildResult?.reviewQuoteResult === data &&
          buildResult.swapInfo?.sender.accountInfo.accountId ===
            fromAccountId &&
          buildResult.swapInfo.accountAddress === fromUserAddress &&
          buildResult.swapInfo.receivingAddress === toUserAddress &&
          buildResult.swapInfo.receiver.accountInfo.accountId ===
            (toAccountId ?? '') &&
          (buildResult.orderDeadline === undefined ||
            Date.now() < buildResult.orderDeadline);
        const needsBuildContext =
          forceRebuild ||
          !matchesCurrentQuoteAndAccount(existingBuildResult) ||
          existingBuildResult?.slippagePercentage !==
            effectiveSlippagePercentage;
        const buildContextResult = needsBuildContext
          ? Promise.allSettled([
              backgroundApiProxy.serviceSwap.prepareSwapBuildTxContext({
                accountId: fromAccountId,
                protocol: data.protocol ?? EProtocolOfExchange.SWAP,
              }),
            ]).then(([result]) => result)
          : undefined;
        await measureSwapReviewStage(
          reviewPreparation,
          'balanceCheck',
          async () => {
            const checkRes = await checkQuoteBalances(data);
            if (!checkRes) {
              throw new OneKeyAppError('checkQuoteBalances failed');
            }
          },
        );
        if (!canExecuteSwapReview(reviewGuard)) {
          throw new OneKeyError('Swap review changed while building');
        }
        onQuoteBalanceChecked?.();
        const cachedBuildResult =
          getReviewState().preSwapData.swapBuildResultData;
        if (
          !forceRebuild &&
          cachedBuildResult &&
          matchesCurrentQuoteAndAccount(cachedBuildResult) &&
          cachedBuildResult.slippagePercentage === effectiveSlippagePercentage
        ) {
          if (reviewPreparation) {
            reviewPreparation.timings.buildTxMs ??= 0;
          }
          if (cachedBuildResult.swapInfo) {
            bindRecentTokenPairAttribution(
              cachedBuildResult.swapInfo.swapBuildResData,
            );
          }
          return {
            ...cachedBuildResult,
            swapInfo: cachedBuildResult.swapInfo
              ? {
                  ...cachedBuildResult.swapInfo,
                  reviewAnalyticsContext: reviewAnalyticsContext
                    ? {
                        ...reviewAnalyticsContext,
                        orderId:
                          cachedBuildResult.swapInfo.swapBuildResData.orderId,
                      }
                    : undefined,
                }
              : undefined,
          };
        }
        let buildSwapRes: IFetchBuildTxResponse | undefined;
        let xmrTransferInfo: ITransferInfo | undefined;
        let orderRequestedAt = 0;
        const logBuildFailure = (error: unknown) => {
          try {
            const swapType = getSwapExecutionTypeFromQuoteResult(data);
            defaultLogger.swap.createSwapOrder.swapCreateOrder({
              ...reviewAnalyticsContext,
              quoteId: reviewAnalyticsContext?.quoteId ?? data?.quoteId,
              isPreBuild,
              fromTokenAmount: data?.fromAmount ?? '',
              toTokenAmount: buildSwapRes?.result?.toAmount ?? '',
              quoteToTokenAmount: data?.toAmount ?? '',
              fromAddress: fromUserAddress ?? '',
              toAddress: toUserAddress ?? '',
              status: ESwapEventAPIStatus.FAIL,
              walletType:
                swapFromAddressInfo.accountInfo?.wallet?.type ?? 'unknown',
              deviceType: swapFromAddressInfo.accountInfo?.device?.deviceType,
              message: getSwapReviewErrorMessage(error),
              swapProvider: data?.info.provider ?? '',
              swapProviderName: data?.info.providerName ?? '',
              swapType,
              slippage: effectiveSlippagePercentage.toString(),
              sourceChain: data?.fromTokenInfo.networkId ?? '',
              receivedChain: data?.toTokenInfo.networkId ?? '',
              sourceTokenSymbol: data?.fromTokenInfo.symbol ?? '',
              receivedTokenSymbol: data?.toTokenInfo.symbol ?? '',
              feeType: data?.fee?.percentageFee?.toString() ?? '0',
              router: JSON.stringify(data?.routesData ?? ''),
              isFirstTime: isFirstTimeSwap,
              createFrom: getSwapCreateFrom({
                isSwapPro: focusSwapPro,
                isModalPage,
              }),
              fromRecentTokenPair: !!getRecentTokenPairSelectionFor({
                fromToken: data?.fromTokenInfo,
                toToken: data?.toTokenInfo,
              }),
              orderId: buildSwapRes?.orderId ?? '',
              orderType: getSwapAnalyticsCategoryFromSwapType(swapType),
              ...getStockTradeAnalyticsPayload({
                protocol: data?.protocol,
                fromToken: data?.fromTokenInfo,
                toToken: data?.toTokenInfo,
              }),
            });
          } catch {
            // Logging must not change the original build failure or empty response.
          }
        };
        try {
          if (!skipLoading && updateReviewState) {
            updateReviewSteps((prev) => ({
              ...prev,
              preSwapData: {
                ...prev.preSwapData,
                swapBuildLoading: true,
              },
            }));
          }
          const requestFromToken =
            forceRebuild && currentFromToken
              ? currentFromToken
              : data.fromTokenInfo;
          const requestToToken =
            forceRebuild && currentToToken ? currentToToken : data.toTokenInfo;
          // The prefetched build context carries the referral lookup, so the
          // remaining wait for it is part of the build stage.
          const settledBuildContext = await measureSwapReviewStage(
            reviewPreparation,
            'buildTx',
            async () => {
              const result = await buildContextResult;
              if (result?.status === 'rejected') {
                throw result.reason;
              }
              return result;
            },
          );
          assertSwapReviewExecutionAllowed(reviewGuard);
          buildSwapRes = await measureSwapReviewStage(
            reviewPreparation,
            'buildTx',
            () => {
              assertSwapReviewQuoteValid(reviewGuard);
              orderRequestedAt = Date.now();
              return backgroundApiProxy.serviceSwap.fetchBuildTx({
                fromToken: requestFromToken,
                toToken: requestToToken,
                toTokenAmount: toAmount,
                fromTokenAmount: fromAmount,
                slippagePercentage: effectiveSlippagePercentage,
                receivingAddress: toUserAddress ?? '',
                userAddress: fromUserAddress,
                provider: data.info.provider,
                accountId: fromAccountId ?? '',
                quoteResultCtx: useCustomSlippage
                  ? buildCustomSlippageQuoteResultCtx(data.quoteResultCtx)
                  : data.quoteResultCtx,
                protocol: data.protocol ?? EProtocolOfExchange.SWAP,
                kind: data.kind ?? ESwapQuoteKind.SELL,
                walletType: swapFromAddressInfo.accountInfo?.wallet?.type ?? '',
                deviceType: swapFromAddressInfo.accountInfo?.device?.deviceType,
                source: quoteActionLock.source ?? buildTxSource,
                tradeSource: getSwapTradeSource({
                  protocol: data.protocol,
                  isSwapPro: focusSwapPro,
                }),
                preparedContext: settledBuildContext?.value,
                reviewQuoteValidUntil:
                  reviewGuard?.execution?.isQuoteValid?.deadline,
              });
            },
          );
          if (buildSwapRes?.reviewQuoteExpiredBeforeSubmit) {
            throw new SwapReviewQuoteExpiredError('Swap review quote expired');
          }
          if (isXmrSource && buildSwapRes) {
            xmrTransferInfo = readXmrSwapTransfer({
              build: buildSwapRes,
              quote: data,
              sender: fromUserAddress,
              intl,
            });
            const addressStatus =
              await backgroundApiProxy.serviceValidator.validateAddress({
                networkId: fromAccountNetworkId,
                address: xmrTransferInfo.to,
              });
            if (addressStatus !== 'valid') {
              throw new XmrSwapPreflightError(
                intl.formatMessage({ id: ETranslations.send_address_invalid }),
              );
            }
          }
        } catch (e: any) {
          if (!skipLoading && updateReviewState) {
            updateReviewSteps((prev) => ({
              ...prev,
              preSwapData: {
                ...prev.preSwapData,
                swapBuildLoading: false,
              },
            }));
          }
          if (e instanceof SwapReviewQuoteExpiredError) throw e;
          logBuildFailure(e);
          if (e instanceof XmrSwapPreflightError) throw e;
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          const ne = new Error(e?.message ?? 'unknown error');
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          ne.name = 'buildSwapApi';
          throw ne;
        }
        if (buildSwapRes) {
          logSwapBuildResult(
            buildSwapRes,
            data,
            effectiveSlippagePercentage,
            reviewAnalyticsContext,
            isPreBuild,
          );
        } else {
          const error = new OneKeyAppError('Empty build response');
          reviewPreparation?.fail('buildTx', error);
          logBuildFailure(error);
        }
        let skipSendTransAction = false;
        if (buildSwapRes) {
          const orderDeadline = isXmrSource
            ? getXmrSwapOrderDeadline(
                orderRequestedAt,
                buildSwapRes.result.expiredTime ?? data.expiredTime,
              )
            : undefined;
          let transferInfo: ITransferInfo | undefined;
          let encodedTx: IEncodedTx | undefined;
          if (isXmrSource) {
            transferInfo = xmrTransferInfo;
          } else if (buildSwapRes?.swftOrder) {
            encodedTx = undefined;
            // swft order
            transferInfo = {
              from: fromUserAddress ?? '',
              tokenInfo: {
                ...buildSwapRes.result.fromTokenInfo,
                isNative: !!buildSwapRes.result.fromTokenInfo.isNative,
                address: buildSwapRes.result.fromTokenInfo.contractAddress,
                name:
                  buildSwapRes.result.fromTokenInfo.name ??
                  buildSwapRes.result.fromTokenInfo.symbol,
              },
              to: buildSwapRes.swftOrder.platformAddr,
              amount: buildSwapRes.swftOrder.depositCoinAmt,
              memo: buildSwapRes.swftOrder.memo,
            };
          } else if (buildSwapRes?.changellyOrder) {
            encodedTx = undefined;
            // changelly order
            transferInfo = {
              from: fromUserAddress ?? '',
              tokenInfo: {
                ...buildSwapRes.result.fromTokenInfo,
                isNative: !!buildSwapRes.result.fromTokenInfo.isNative,
                address: buildSwapRes.result.fromTokenInfo.contractAddress,
                name:
                  buildSwapRes.result.fromTokenInfo.name ??
                  buildSwapRes.result.fromTokenInfo.symbol,
              },
              to: buildSwapRes.changellyOrder.payinAddress,
              amount: buildSwapRes.changellyOrder.amountExpectedFrom,
              memo: buildSwapRes.changellyOrder.payinExtraId,
            };
          } else if (buildSwapRes?.thorSwapCallData) {
            encodedTx = undefined;
            transferInfo = {
              from: fromUserAddress ?? '',
              tokenInfo: {
                ...buildSwapRes.result.fromTokenInfo,
                isNative: !!buildSwapRes.result.fromTokenInfo.isNative,
                address: buildSwapRes.result.fromTokenInfo.contractAddress,
                name:
                  buildSwapRes.result.fromTokenInfo.name ??
                  buildSwapRes.result.fromTokenInfo.symbol,
              },
              to: buildSwapRes.thorSwapCallData.vault,
              opReturn: buildSwapRes.thorSwapCallData.hasStreamingSwap
                ? buildSwapRes.thorSwapCallData.memoStreamingSwap
                : buildSwapRes.thorSwapCallData.memo,
              amount: new BigNumber(buildSwapRes.thorSwapCallData.amount)
                .shiftedBy(-data.fromTokenInfo.decimals)
                .toFixed(),
            };
          } else if (buildSwapRes?.OKXTxObject) {
            encodedTx =
              await backgroundApiProxy.serviceSwap.buildOkxSwapEncodedTx({
                accountId: fromAccountId ?? '',
                networkId: buildSwapRes.result.fromTokenInfo.networkId,
                okxTx: buildSwapRes.OKXTxObject,
                fromTokenInfo: buildSwapRes.result.fromTokenInfo,
                type: getSwapExecutionTypeFromQuoteResult(buildSwapRes.result),
              });
          } else if (buildSwapRes?.LMTronObject) {
            encodedTx =
              await backgroundApiProxy.serviceSwap.buildLMSwapEncodedTx({
                accountId: fromAccountId ?? '',
                networkId: buildSwapRes.result.fromTokenInfo.networkId,
                lmTx: buildSwapRes.LMTronObject,
              });
          } else if (buildSwapRes.tronTxData) {
            transferInfo = undefined;
            encodedTx = buildSwapRes.tronTxData;
          } else if (buildSwapRes.xrpTxData) {
            transferInfo = undefined;
            encodedTx = buildSwapRes.xrpTxData;
          } else if (buildSwapRes?.tx) {
            transferInfo = undefined;
            if (
              typeof buildSwapRes.tx !== 'string' &&
              'data' in buildSwapRes.tx
            ) {
              const valueHex = toBigIntHex(
                new BigNumber(buildSwapRes.tx.value ?? 0),
              );
              encodedTx = {
                ...buildSwapRes?.tx,
                value: valueHex,
                from: fromUserAddress ?? '',
              };
            } else {
              encodedTx = buildSwapRes.tx;
            }
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          } else if (buildSwapRes.btcData || buildSwapRes.suiBase64Data) {
            let inputTx: IStakeTx | undefined;
            if (buildSwapRes.btcData) {
              if (
                buildSwapRes.btcData.addressType.includes(
                  swapFromAddressInfo.accountInfo?.deriveInfo
                    ?.addressEncoding ?? '',
                )
              ) {
                inputTx = {
                  psbtHex: buildSwapRes.btcData.hexStr,
                };
              } else {
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.feedback_derivation_path_restriction,
                  }),
                });
                throw new OneKeyAppError('BTC derivation path restriction');
              }
            }
            if (buildSwapRes.suiBase64Data) {
              inputTx = buildSwapRes.suiBase64Data;
            }
            if (inputTx) {
              encodedTx =
                await backgroundApiProxy.serviceStaking.buildInternalDappTx({
                  accountId: fromAccountId ?? '',
                  networkId: fromAccountNetworkId ?? '',
                  tx: inputTx,
                  internalDappType: EInternalDappEnum.Swap,
                });
            }
          } else if (
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            buildSwapRes?.ctx?.cowSwapOrderId ||
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            buildSwapRes?.ctx?.oneInchFusionOrderHash ||
            buildSwapRes.result.swapShouldSignedData
          ) {
            skipSendTransAction = true;
          }
          // check gasLimit
          const buildGasLimitBN = new BigNumber(
            buildSwapRes.result?.gasLimit ?? 0,
          );
          const quoteGasLimitBN = new BigNumber(data?.gasLimit ?? 0);
          if (
            (buildGasLimitBN.isNaN() || buildGasLimitBN.isZero()) &&
            !quoteGasLimitBN.isNaN() &&
            !quoteGasLimitBN.isZero()
          ) {
            buildSwapRes.result.gasLimit = quoteGasLimitBN.toNumber();
          }
          // check routes
          if (
            !buildSwapRes.result?.routesData?.length &&
            data?.routesData?.length
          ) {
            buildSwapRes.result.routesData = data.routesData;
          }

          const swapInfo: ISwapTxInfo = {
            reviewAnalyticsContext: reviewAnalyticsContext
              ? {
                  ...reviewAnalyticsContext,
                  orderId: buildSwapRes.orderId,
                }
              : undefined,
            protocol:
              buildSwapRes.result.protocol ??
              data.protocol ??
              EProtocolOfExchange.SWAP,
            sender: {
              amount: buildSwapRes.result.fromAmount ?? data.fromAmount,
              token: currentFromToken ?? buildSwapRes.result.fromTokenInfo,
              accountInfo: {
                accountId: fromAccountId ?? '',
                networkId: buildSwapRes.result.fromTokenInfo.networkId,
              },
            },
            receiver: {
              amount: buildSwapRes.result.toAmount ?? data.toAmount,
              token: currentToToken ?? buildSwapRes.result.toTokenInfo,
              accountInfo: {
                accountId: toAccountId ?? '',
                networkId: buildSwapRes.result.toTokenInfo.networkId,
              },
            },
            accountAddress: fromUserAddress ?? '',
            receivingAddress: toUserAddress ?? '',
            swapBuildResData: {
              ...buildSwapRes,
              result: {
                ...buildSwapRes.result,
                slippage:
                  slippagePercentage ??
                  buildSwapRes.result.slippage ??
                  effectiveSlippagePercentage,
              },
            },
          };
          const orderId = getSwapBuildOrderId(buildSwapRes);
          let xmrPrepared: NonNullable<
            ISwapPreSwapData['swapBuildResultData']
          >['xmrPrepared'];
          if (isXmrSource) {
            const pendingHistory = getXmrPendingHistoryItem(swapInfo);
            if (!transferInfo || !pendingHistory) {
              throw new XmrSwapPreflightError(
                intl.formatMessage({
                  id: ETranslations.privacy_error_build_failed__msg,
                }),
              );
            }
            if (!canExecuteSwapReview(reviewGuard)) {
              throw new OneKeyError('Swap review changed while building');
            }
            const xmrTransfer = transferInfo;
            xmrPrepared = await measureSwapReviewStage(
              reviewPreparation,
              'estimateFee',
              async () => {
                const unsignedTx =
                  await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
                    {
                      networkId: fromAccountNetworkId,
                      accountId: fromAccountId,
                      transfersInfo: [xmrTransfer],
                      swapInfo,
                      isInternalSwap: true,
                    },
                  );
                const totalAtomic = readXmrSwapTotalAtomic(
                  unsignedTx.encodedTx,
                  xmrTransfer,
                );
                if (!totalAtomic) {
                  throw new XmrSwapPreflightError(
                    intl.formatMessage({
                      id: ETranslations.privacy_error_build_failed__msg,
                    }),
                  );
                }
                await assertXmrSourceReady(
                  fromAccountNetworkId,
                  fromAccountId,
                  totalAtomic,
                );
                if (!canExecuteSwapReview(reviewGuard)) {
                  throw new OneKeyError('Swap review changed while building');
                }
                const { common, feeUTXO } =
                  await backgroundApiProxy.serviceGas.estimateFee({
                    networkId: fromAccountNetworkId,
                    accountId: fromAccountId,
                    accountAddress: xmrTransfer.from,
                    encodedTx: unsignedTx.encodedTx,
                  });
                if (!feeUTXO?.[0]?.feeValue) {
                  throw new XmrSwapPreflightError(
                    intl.formatMessage({
                      id: ETranslations.privacy_error_build_failed__msg,
                    }),
                  );
                }
                const feeInfo = { common, feeUTXO: feeUTXO[0] };
                const fee = calculateFeeForSend({
                  feeInfo,
                  nativeTokenPrice: common.nativeTokenPrice ?? 0,
                });
                return {
                  unsignedTx: {
                    ...unsignedTx,
                    swapInfo: {
                      ...swapInfo,
                      ...unsignedTx.swapInfo,
                      xmrPendingHistoryItem: {
                        ...pendingHistory,
                        txInfo: {
                          ...pendingHistory.txInfo,
                          gasFeeFiatValue: common.nativeTokenPrice
                            ? fee.totalFiat
                            : undefined,
                        },
                      },
                    },
                  },
                  totalAtomic,
                  fee: { ...fee, feeInfo },
                };
              },
            );
          }
          // A signed-order build may already have submitted the order. Keep
          // its history even after closing, while guarded UI writes stay inert.
          if (!canExecuteSwapReview(reviewGuard) && !skipSendTransAction) {
            throw new OneKeyError('Swap review changed while building');
          }
          if (updateReviewState) {
            const builtFromAmount =
              buildSwapRes.result.fromAmount ?? data.fromAmount;
            const builtToAmount = buildSwapRes.result.toAmount ?? data.toAmount;
            const builtInstantRate = new BigNumber(builtToAmount)
              .dividedBy(builtFromAmount)
              .toFixed();
            const reviewUpdated = updateReviewSteps((prev) => ({
              ...prev,
              preSwapData: {
                ...prev.preSwapData,
                swapBuildLoading: false,
                requiresSlippageRebuildOnConfirm: false,
                toTokenAmount: builtToAmount,
                rateDifference:
                  data.protocol === EProtocolOfExchange.LIMIT
                    ? undefined
                    : buildSwapRateDifference({
                        fromTokenPrice: prev.preSwapData.fromToken?.price,
                        toTokenPrice: prev.preSwapData.toToken?.price,
                        fromTokenCurrency: prev.preSwapData.fromToken?.currency,
                        toTokenCurrency: prev.preSwapData.toToken?.currency,
                        defaultTokenCurrency: persistSettings.currencyInfo.id,
                        currencyMap,
                        instantRate: getSwapDisplayRate(
                          builtInstantRate,
                          prev.preSwapData.fromToken?.balanceMultiplier,
                          prev.preSwapData.toToken?.balanceMultiplier,
                        ),
                        strictCurrencyConversion:
                          prev.preSwapData.strictCurrencyConversion ||
                          prev.preSwapData.swapType ===
                            ESwapTabSwitchType.STOCK,
                      }),
                swapBuildResultData: {
                  reviewQuoteResult: data,
                  swapInfo,
                  orderId,
                  orderDeadline,
                  slippagePercentage: effectiveSlippagePercentage,
                  skipSendTransAction,
                  encodedTx,
                  transferInfo,
                  ...(xmrPrepared ? { xmrPrepared } : {}),
                },
              },
            }));
            if (!reviewUpdated && !skipSendTransAction) {
              throw new OneKeyError('Swap review changed while building');
            }
          }
          void swapBuildFinish(buildSwapRes);
          return {
            reviewQuoteResult: data,
            swapInfo,
            orderId,
            orderDeadline,
            slippagePercentage: effectiveSlippagePercentage,
            skipSendTransAction,
            encodedTx,
            transferInfo,
            ...(xmrPrepared ? { xmrPrepared } : {}),
          };
        }
      }
      if (!skipLoading && updateReviewState) {
        updateReviewSteps((prev) => ({
          ...prev,
          preSwapData: {
            ...prev.preSwapData,
            swapBuildLoading: false,
          },
        }));
      }
      return {};
    },
    [
      slippageItem,
      fromUserAddress,
      toUserAddress,
      fromAccountNetworkId,
      fromAccountId,
      updateSwapReviewState,
      checkQuoteBalances,
      reviewAnalyticsRef,
      swapFromAddressInfo.accountInfo?.wallet?.type,
      swapFromAddressInfo.accountInfo?.device?.deviceType,
      quoteActionLock.source,
      buildTxSource,
      assertXmrSourceReady,
      getXmrPendingHistoryItem,
      swapFromAddressInfo.accountInfo?.deriveInfo?.addressEncoding,
      focusSwapPro,
      isFirstTimeSwap,
      isModalPage,
      toAccountId,
      swapBuildFinish,
      logSwapBuildResult,
      getRecentTokenPairSelectionFor,
      bindRecentTokenPairAttribution,
      intl,
      persistSettings.currencyInfo.id,
      currencyMap,
    ],
  );

  const sendPreparedXmrSwap = useCallback(
    async ({
      networkId,
      accountId,
      quote,
      stepIndex,
      onSignAndSendProgress,
      reviewGuard,
    }: {
      networkId: string;
      accountId: string;
      quote: IFetchQuoteResult;
      stepIndex: number;
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback;
      reviewGuard?: ISwapReviewRequestGuard;
    }) => {
      const build =
        reviewGuard?.execution?.state.preSwapData.swapBuildResultData;
      const swapInfo = build?.swapInfo;
      const prepared = build?.xmrPrepared;
      if (
        !prepared ||
        !swapInfo ||
        build.reviewQuoteResult !== quote ||
        swapInfo.sender.accountInfo.accountId !== accountId ||
        swapInfo.sender.accountInfo.networkId !== networkId ||
        swapInfo.accountAddress !== fromUserAddress ||
        swapInfo.receivingAddress !== toUserAddress ||
        swapInfo.receiver.accountInfo.accountId !== (toAccountId ?? '')
      ) {
        throw new XmrSwapPreflightError(
          intl.formatMessage({
            id: ETranslations.privacy_error_build_failed__msg,
          }),
        );
      }
      const { unsignedTx, fee, totalAtomic } = prepared;
      const quoteDeadline = reviewGuard?.execution?.isQuoteValid?.deadline;
      const orderDeadline = build.orderDeadline;
      const deadline =
        orderDeadline === undefined
          ? quoteDeadline
          : Math.min(orderDeadline, quoteDeadline ?? orderDeadline);
      const assertCurrentOrder = () => {
        assertSwapReviewExecutionAllowed(reviewGuard);
        assertSwapReviewQuoteValid(reviewGuard);
        if (deadline !== undefined && Date.now() >= deadline) {
          throw new SwapReviewQuoteExpiredError('Swap review quote expired');
        }
      };
      assertCurrentOrder();
      const submittedReviews = xmrSubmittedReviewsRef.current;
      submittedReviews.add(quote);
      let enteredSend = false;
      let signedTx: ISignedTxPro;
      try {
        await assertXmrSourceReady(networkId, accountId, totalAtomic);
        await backgroundApiProxy.serviceSend.precheckUnsignedTxs({
          networkId,
          accountId,
          unsignedTxs: [unsignedTx],
          precheckTiming: ESendPreCheckTimingEnum.Confirm,
          feeInfos: [fee],
        });
        const feeChanged =
          await backgroundApiProxy.serviceSend.preCheckIsFeeInfoOverflow({
            networkId,
            accountAddress: swapInfo.accountAddress,
            feeTokenSymbol: fee.feeInfo.common.feeSymbol,
            feeAmount: fee.totalNative,
            encodedTx: unsignedTx.encodedTx,
          });
        if (feeChanged) {
          throw new XmrSwapPreflightError(
            intl.formatMessage({
              id: ETranslations.privacy_error_review_expired__msg,
            }),
          );
        }
        assertCurrentOrder();
        updateSwapReviewState(
          (prev) =>
            updateSwapReviewStep({
              reviewState: prev,
              stepIndex,
              partialStep: {
                stepSubTitle: intl.formatMessage({
                  id: ETranslations.swap_process_sign_and_sent_tx,
                }),
              },
            }),
          reviewGuard,
        );
        onSignAndSendProgress?.({ stage: 'entered', isApprove: false });
        enteredSend = true;
        signedTx = await backgroundApiProxy.serviceSend.signAndSendTransaction({
          networkId,
          accountId,
          unsignedTx,
          signOnly: false,
          stageFeeInfo: fee,
          reviewQuoteValidUntil: deadline,
        });
      } catch (error) {
        const sendError = error as IOneKeyError | undefined;
        const expiredBeforeSend =
          isSwapReviewQuoteExpiredWithoutSubmission(error);
        if (
          !enteredSend ||
          expiredBeforeSend ||
          isSwapReviewSigningFailureBeforeBroadcast(error) ||
          sendError?.key === ETranslations.privacy_error_pending_send__msg ||
          sendError?.name ===
            EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
          sendError?.className ===
            EOneKeyErrorClassNames.PasswordPromptDialogCancel ||
          sendError?.code === HardwareErrorCode.ActionCancelled ||
          (sendError?.code === HardwareErrorCode.PinCancelled &&
            (sendError.$isHardwareError === true ||
              accountUtils.isHwAccount({ accountId })))
        ) {
          submittedReviews.delete(quote);
          onSignAndSendProgress?.({ stage: 'notSubmitted', isApprove: false });
        }
        if (expiredBeforeSend) {
          throw new SwapReviewQuoteExpiredError('Swap review quote expired');
        }
        throw error;
      }
      onSignAndSendProgress?.({
        stage: 'succeeded',
        isApprove: false,
        txId: signedTx.txid,
      });
      logSwapReviewApiResult({
        event: 'sendTx',
        swapInfo,
        status: ESwapEventAPIStatus.SUCCESS,
      });
      await persistBroadcastedSendHistory({
        buildDecodedTx: () =>
          backgroundApiProxy.serviceSend.buildDecodedTx({
            networkId,
            accountId,
            unsignedTx,
            signedTx,
            feeInfo: fee,
            saveToLocalHistory: true,
          }),
        saveHistory: (decodedTx) =>
          backgroundApiProxy.serviceHistory.saveSendConfirmHistoryTxs({
            networkId,
            accountId,
            data: { signedTx, decodedTx, feeInfo: fee.feeInfo },
          }),
      });
      void onBuildTxSuccess(
        signedTx.txid,
        swapInfo,
        build.orderId,
        fee.feeInfo.common.nativeTokenPrice ? fee.totalFiat : undefined,
        fee.totalNative,
        false,
        reviewGuard,
      );
    },
    [
      assertXmrSourceReady,
      fromUserAddress,
      intl,
      onBuildTxSuccess,
      toAccountId,
      toUserAddress,
      updateSwapReviewState,
    ],
  );

  const buildTxNew = useCallback(
    async (
      stepIndex: number,
      currentFromToken?: ISwapToken,
      currentToToken?: ISwapToken,
      data?: IFetchQuoteResult,
      approveUnsignedTxArr?: IUnsignedTxPro[],
      shouldFallback?: boolean,
      fallbackApproveInfos?: IApproveInfo[],
      needFetchGas?: boolean,
      skipLoading?: boolean,
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback,
      reviewGuard?: ISwapReviewRequestGuard,
      reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        data?.quoteId,
      ),
    ) => {
      const updateExecutionState = (
        updater: (prev: ISwapReviewState) => ISwapReviewState,
      ) => updateSwapReviewState(updater, reviewGuard);
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        if (isXmrSwapNetwork(fromAccountNetworkId)) {
          await sendPreparedXmrSwap({
            networkId: fromAccountNetworkId,
            accountId: fromAccountId,
            quote: data,
            stepIndex,
            onSignAndSendProgress,
            reviewGuard,
          });
          return;
        }
        updateExecutionState((prev) =>
          updateSwapReviewStep({
            reviewState: prev,
            stepIndex,
            partialStep: {
              stepSubTitle: intl.formatMessage({
                id: ETranslations.swap_process_create_order,
              }),
            },
          }),
        );
        const {
          skipSendTransAction,
          encodedTx,
          transferInfo,
          swapInfo,
          orderId,
        } = await buildSwapAction(currentFromToken, currentToToken, data, {
          skipLoading,
          reviewGuard,
          reviewAnalyticsContext,
        });
        if (swapInfo) {
          if (skipSendTransAction) {
            logSwapReviewApiResult({
              event: 'sendTx',
              swapInfo,
              status: ESwapEventAPIStatus.SUCCESS,
            });
            void handleBuildTxSuccessWithSignedNoSend({
              swapInfo,
              orderId,
              reviewGuard,
            });
          } else if (shouldFallback) {
            assertSwapReviewExecutionAllowed(reviewGuard);
            let sendSuccessLogged = false;
            const checkReviewQuoteBeforeSend = (params?: {
              preSendTx?: { txid: string; orderId?: string };
            }) => {
              assertSwapReviewExecutionAllowed(reviewGuard);
              if (reviewGuard?.execution?.isQuoteValid?.() === false) {
                throw new BeforeSendAbortError(
                  'Swap review quote expired',
                  () =>
                    restoreExpiredFallbackReview(
                      stepIndex,
                      reviewGuard,
                      undefined,
                      params?.preSendTx,
                    ),
                );
              }
            };
            await navigationToTxConfirm({
              isInternalSwap: true,
              isNavigationCurrent: () => canExecuteSwapReview(reviewGuard),
              onBeforePreActions: () => checkReviewQuoteBeforeSend(),
              onBeforeSend: checkReviewQuoteBeforeSend,
              reviewQuoteValidUntil:
                reviewGuard?.execution?.isQuoteValid?.deadline,
              transfersInfo: transferInfo ? [transferInfo] : undefined,
              encodedTx,
              approvesInfo:
                fallbackApproveInfos?.length && shouldFallback
                  ? fallbackApproveInfos
                  : undefined,
              swapInfo,
              onSuccess: (successData: ISendTxOnSuccessData[]) => {
                const sentSwap = successData.find(
                  (item) => item.signedTx.swapInfo && !item.approveInfo,
                );
                if (sentSwap && !sendSuccessLogged) {
                  sendSuccessLogged = true;
                  logSwapReviewApiResult({
                    event: 'sendTx',
                    swapInfo: sentSwap.signedTx.swapInfo,
                    status: ESwapEventAPIStatus.SUCCESS,
                  });
                }
                return handleBuildTxFallbackOnSuccess(
                  successData,
                  orderId,
                  reviewGuard,
                );
              },
              onCancel: () =>
                handleBuildTxFallbackOnCancel(stepIndex, reviewGuard),
            });
            if (!reviewGuard || reviewGuard.isCurrent()) {
              updateExecutionState((prev) =>
                updateSwapReviewStep({
                  reviewState: prev,
                  stepIndex,
                  partialStep: {
                    stepSubTitle: intl.formatMessage({
                      id: ETranslations.swap_process_build_and_estimate_tx,
                    }),
                  },
                }),
              );
            }
          } else {
            const sendTxRes = await sendTxActions(
              false,
              stepIndex,
              fromAccountNetworkId ?? '',
              fromAccountId ?? '',
              {
                networkId: fromAccountNetworkId ?? '',
                accountId: fromAccountId ?? '',
                transfersInfo: transferInfo ? [transferInfo] : undefined,
                encodedTx,
                swapInfo,
              },
              approveUnsignedTxArr,
              data,
              needFetchGas,
              onSignAndSendProgress,
              reviewGuard,
            );
            if (sendTxRes) {
              void onBuildTxSuccess(
                sendTxRes.txid,
                swapInfo,
                orderId,
                sendTxRes.gasFeeFiatValue,
                sendTxRes.gasFeeInNative,
                sendTxRes.isNetworkFeeSponsored,
                reviewGuard,
              );
            }
          }
        }
      }
    },
    [
      slippageItem,
      fromUserAddress,
      reviewAnalyticsRef,
      toUserAddress,
      fromAccountNetworkId,
      fromAccountId,
      updateSwapReviewState,
      buildSwapAction,
      sendPreparedXmrSwap,
      intl,
      handleBuildTxSuccessWithSignedNoSend,
      navigationToTxConfirm,
      handleBuildTxFallbackOnSuccess,
      handleBuildTxFallbackOnCancel,
      restoreExpiredFallbackReview,
      sendTxActions,
      onBuildTxSuccess,
    ],
  );

  const signMessage = useCallback(
    async (
      stepIndex: number,
      currentFromToken?: ISwapToken,
      currentToToken?: ISwapToken,
      data?: IFetchQuoteResult,
      needFetchGas?: boolean,
      reviewGuard?: ISwapReviewRequestGuard,
      reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        data?.quoteId,
      ),
    ) => {
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        const selectQuoteRes = cloneDeep(data);
        if (selectQuoteRes.swapShouldSignedData && fromAccountId) {
          const isScaledLimit =
            selectQuoteRes.protocol === EProtocolOfExchange.LIMIT &&
            hasScaledSwapLimitPair(
              selectQuoteRes.fromTokenInfo,
              selectQuoteRes.toTokenInfo,
            );
          if (isScaledLimit) {
            const { fromTokenAmount, toTokenAmount } = (
              reviewGuard?.execution?.state ?? swapStepsRef.current
            ).preSwapData;
            if (!fromTokenAmount || !toTokenAmount) {
              throw new OneKeyAppError('Invalid raw limit order amounts');
            }
            selectQuoteRes.fromAmount = fromTokenAmount;
            selectQuoteRes.toAmount = toTokenAmount;
          }
          const checkLatestBalanceRes = await checkLatestFromTokenBalance(
            selectQuoteRes.fromTokenInfo,
            selectQuoteRes.fromAmount ?? data.fromAmount,
          );
          if (!checkLatestBalanceRes) {
            throw new OneKeyAppError('checkLatestFromTokenBalance failed');
          }
          const {
            unSignedInfo,
            unSignedMessage,
            unSignedData,
            oneInchFusionOrder,
          } = selectQuoteRes.swapShouldSignedData;
          if (
            (unSignedMessage || unSignedData) &&
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            selectQuoteRes.quoteResultCtx?.cowSwapUnSignedOrder
          ) {
            const unSignedOrder: {
              sellTokenBalance: string;
              buyTokenBalance: string;
              validTo: number;
              appData: string;
              receiver: string;
              buyAmount: string;
              sellAmount: string;
              partiallyFillable: boolean;
            } =
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              selectQuoteRes.quoteResultCtx?.cowSwapUnSignedOrder;
            unSignedOrder.receiver = toUserAddress ?? '';
            let dataMessage = unSignedMessage;
            if (isScaledLimit && (dataMessage || !unSignedData)) {
              throw new OneKeyAppError(
                'Scaled limit order requires typed quote data',
              );
            }
            if (!dataMessage && unSignedData) {
              let validTo = unSignedOrder.validTo;
              const swapLimitExpirationTimeValueBN = new BigNumber(
                swapLimitExpirationTime.value,
              );
              const now = Math.floor(Date.now() / 1000); // 获取当前秒级时间戳
              validTo = new BigNumber(now)
                .plus(swapLimitExpirationTimeValueBN)
                .decimalPlaces(0)
                .toNumber();
              let finalBuyAmount = unSignedOrder.buyAmount;
              let finalSellAmount = unSignedOrder.sellAmount;
              if (isScaledLimit) {
                const orderAmounts = getScaledSwapLimitOrderBaseUnits({
                  amounts: {
                    fromTokenAmount: selectQuoteRes.fromAmount ?? '',
                    toTokenAmount: selectQuoteRes.toAmount ?? '',
                  },
                  fromToken: selectQuoteRes.fromTokenInfo,
                  toToken: selectQuoteRes.toTokenInfo,
                  kind: selectQuoteRes.kind,
                  quotedSellAmount: unSignedOrder.sellAmount,
                  quotedBuyAmount: unSignedOrder.buyAmount,
                });
                if (!orderAmounts) {
                  throw new OneKeyAppError(
                    'Limit order does not match the reviewed raw amounts',
                  );
                }
                finalSellAmount = orderAmounts.sellAmount;
                finalBuyAmount = orderAmounts.buyAmount;
              } else if (
                selectQuoteRes.protocol === EProtocolOfExchange.LIMIT
              ) {
                const isSell = selectQuoteRes.kind === ESwapQuoteKind.SELL;
                const token = isSell
                  ? (currentToToken ?? selectQuoteRes.toTokenInfo)
                  : (currentFromToken ?? selectQuoteRes.fromTokenInfo);
                const reviewData = (
                  reviewGuard?.execution?.state ?? swapStepsRef.current
                ).preSwapData;
                const finalAmount = getSwapLimitOrderBaseUnits({
                  rawFallback: isSell
                    ? (reviewData.toTokenAmount ?? selectQuoteRes.toAmount)
                    : (reviewData.fromTokenAmount ?? selectQuoteRes.fromAmount),
                  token,
                  rounding: isSell ? 'up' : 'down',
                });
                if (!finalAmount) {
                  throw new OneKeyAppError('Invalid raw limit order amount');
                }
                if (selectQuoteRes.kind === ESwapQuoteKind.SELL) {
                  finalBuyAmount = finalAmount;
                } else {
                  finalSellAmount = finalAmount;
                }
              }
              let partiallyFillable = unSignedOrder.partiallyFillable;
              if (swapLimitPartiallyFillObj.value !== partiallyFillable) {
                partiallyFillable = swapLimitPartiallyFillObj.value;
              }
              unSignedOrder.buyAmount = finalBuyAmount;
              unSignedOrder.sellAmount = finalSellAmount;
              unSignedOrder.validTo = validTo;
              unSignedOrder.partiallyFillable = partiallyFillable;
              const normalizeData = {
                ...unSignedOrder,
                sellTokenBalance:
                  (unSignedOrder.sellTokenBalance as OrderBalance) ??
                  OrderBalance.ERC20,
                buyTokenBalance: normalizeBuyTokenBalance(
                  unSignedOrder.buyTokenBalance as OrderBalance,
                ),
                validTo: timestamp(validTo),
                appData: hashify(unSignedOrder.appData),
              };
              const { ethers: ethersLib } = await getEthers();
              const populated =
                await ethersLib.utils._TypedDataEncoder.resolveNames(
                  unSignedData.domain,
                  unSignedData.types,
                  normalizeData,
                  async (value: string) => value,
                );
              dataMessage = JSON.stringify(
                ethersLib.utils._TypedDataEncoder.getPayload(
                  populated.domain,
                  unSignedData.types,
                  populated.value,
                ),
              );
            }
            if (dataMessage) {
              assertSwapReviewExecutionAllowed(reviewGuard);
              assertSwapReviewQuoteValid(reviewGuard);
              const signHash = await backgroundApiProxy.serviceSend.signMessage(
                {
                  unsignedMessage: {
                    type:
                      unSignedInfo.signedType ?? EMessageTypesEth.TYPED_DATA_V4,
                    message: dataMessage,
                    payload: [fromUserAddress.toLowerCase(), dataMessage],
                  },
                  networkId: fromAccountNetworkId ?? '',
                  accountId: fromAccountId ?? '',
                },
              );
              assertSwapReviewExecutionAllowed(reviewGuard);
              if (signHash) {
                assertSwapReviewQuoteValid(reviewGuard);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                selectQuoteRes.quoteResultCtx.cowSwapUnSignedOrder =
                  unSignedOrder;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                selectQuoteRes.quoteResultCtx.signedResult = {
                  signature: signHash,
                  signingScheme: ESigningScheme.EIP712,
                };
                const buildTxRes = await buildTxNew(
                  stepIndex,
                  currentFromToken,
                  currentToToken,
                  selectQuoteRes,
                  undefined,
                  undefined,
                  undefined,
                  needFetchGas,
                  true,
                  undefined,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
                return buildTxRes;
              }
              throw new OneKeyError('sign message failed');
            }
          } else if (oneInchFusionOrder) {
            const { makerAddress, typedData } = oneInchFusionOrder;
            const onInchFusionOrderInfo: {
              orderStruct: IOneInchOrderStruct;
              extension: string;
              quoteId: string;
              signature?: string;
              orderHash: string;
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            } = selectQuoteRes.quoteResultCtx?.oneInchFusionOrderCtx;
            if (makerAddress && typedData && onInchFusionOrderInfo) {
              const dataMessage = JSON.stringify(typedData);
              assertSwapReviewExecutionAllowed(reviewGuard);
              assertSwapReviewQuoteValid(reviewGuard);
              const signHash = await backgroundApiProxy.serviceSend.signMessage(
                {
                  unsignedMessage: {
                    type:
                      unSignedInfo.signedType ?? EMessageTypesEth.TYPED_DATA_V4,
                    message: dataMessage,
                    payload: [fromUserAddress.toLowerCase(), dataMessage],
                  },
                  networkId: fromAccountNetworkId ?? '',
                  accountId: fromAccountId ?? '',
                },
              );
              assertSwapReviewExecutionAllowed(reviewGuard);
              if (signHash) {
                assertSwapReviewQuoteValid(reviewGuard);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                selectQuoteRes.quoteResultCtx.oneInchFusionOrderCtx = {
                  ...onInchFusionOrderInfo,
                  signature: signHash,
                };
                const buildTxRes = await buildTxNew(
                  stepIndex,
                  currentFromToken,
                  currentToToken,
                  selectQuoteRes,
                  undefined,
                  undefined,
                  undefined,
                  needFetchGas,
                  true,
                  undefined,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
                return buildTxRes;
              }
              throw new OneKeyError('sign message failed');
            }
          }
        }
      }
    },
    [
      buildTxNew,
      checkLatestFromTokenBalance,
      slippageItem,
      fromAccountId,
      fromUserAddress,
      reviewAnalyticsRef,
      fromAccountNetworkId,
      swapLimitExpirationTime.value,
      swapLimitPartiallyFillObj.value,
      toUserAddress,
    ],
  );

  const wrappedTx = useCallback(
    async (
      stepIndex: number,
      data?: IFetchQuoteResult,
      fromTokenInfo?: ISwapToken,
      toTokenInfo?: ISwapToken,
      needFetchGas?: boolean,
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback,
      reviewGuard?: ISwapReviewRequestGuard,
      reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        data?.quoteId,
      ),
    ) => {
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (
        fromTokenInfo &&
        toTokenInfo &&
        fromUserAddress &&
        toUserAddress &&
        data?.fromAmount &&
        fromAccountId
      ) {
        setSwapBuildTxFetching(true);
        const wrappedType = fromTokenInfo.isNative
          ? EWrappedType.DEPOSIT
          : EWrappedType.WITHDRAW;
        const wrappedInfo: IWrappedInfo = {
          from: fromUserAddress ?? '',
          type: wrappedType,
          contract:
            wrappedType === EWrappedType.WITHDRAW
              ? fromTokenInfo.contractAddress
              : toTokenInfo.contractAddress,
          amount: data.fromAmount ?? '',
        };
        const swapInfo: ISwapTxInfo = {
          reviewAnalyticsContext,
          protocol: data?.protocol ?? EProtocolOfExchange.SWAP,
          sender: {
            amount: data.fromAmount ?? '',
            token: fromTokenInfo,
            accountInfo: {
              accountId: fromAccountId ?? '',
              networkId: fromTokenInfo.networkId,
            },
          },
          receiver: {
            amount: data.toAmount ?? '',
            token: toTokenInfo,
            accountInfo: {
              accountId: toAccountId ?? '',
              networkId: toTokenInfo.networkId,
            },
          },
          accountAddress: fromUserAddress ?? '',
          receivingAddress: toUserAddress ?? '',
          swapBuildResData: {
            result: { ...data },
            orderId: data.quoteId ?? '',
          },
        };
        // Wrapped sends skip the build log, so bind the pick here for the
        // shared success path to release it.
        bindRecentTokenPairAttribution(swapInfo.swapBuildResData);

        const sendTxRes = await sendTxActions(
          false,
          stepIndex,
          fromTokenInfo.networkId,
          fromAccountId ?? '',
          {
            networkId: fromTokenInfo.networkId,
            accountId: fromAccountId ?? '',
            wrappedInfo,
            swapInfo,
          },
          undefined,
          data,
          needFetchGas,
          onSignAndSendProgress,
          reviewGuard,
        );

        if (sendTxRes) {
          void syncRecentTokenPairs({
            swapFromToken: fromTokenInfo,
            swapToToken: toTokenInfo,
          });
          void onBuildTxSuccess(
            sendTxRes.txid,
            swapInfo,
            undefined,
            sendTxRes.gasFeeFiatValue,
            sendTxRes.gasFeeInNative,
            sendTxRes.isNetworkFeeSponsored,
            reviewGuard,
          );
          return sendTxRes;
        }
      }
    },
    [
      fromUserAddress,
      reviewAnalyticsRef,
      toUserAddress,
      fromAccountId,
      setSwapBuildTxFetching,
      toAccountId,
      sendTxActions,
      syncRecentTokenPairs,
      onBuildTxSuccess,
      bindRecentTokenPairAttribution,
    ],
  );

  const getApproveUnSignedTxArr = useCallback(
    async (data?: IFetchQuoteResult) => {
      let unsignedTxArr: IUnsignedTxPro[] = [];
      let fallbackApproveInfos: IApproveInfo[] = [];
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        let prevNonce: number | undefined;
        if (data.allowanceResult) {
          if (data.allowanceResult.shouldResetApprove) {
            const {
              unsignedTx: resetApproveUnsignedTx,
              approveInfo: resetApproveApproveInfo,
            } = await getApproveUnsignedTx(
              '0',
              !!swapActionState.approveUnLimit,
              data,
            );
            if (resetApproveUnsignedTx) {
              unsignedTxArr = [...unsignedTxArr, resetApproveUnsignedTx];
              prevNonce = resetApproveUnsignedTx.nonce;
            }
            if (resetApproveApproveInfo) {
              fallbackApproveInfos = [
                ...fallbackApproveInfos,
                resetApproveApproveInfo,
              ];
            }
          }
          const {
            unsignedTx: approveUnsignedTx,
            approveInfo: approveApproveInfo,
          } = await getApproveUnsignedTx(
            data.fromAmount,
            !!swapActionState.approveUnLimit,
            data,
            prevNonce,
          );
          if (approveUnsignedTx) {
            unsignedTxArr = [...unsignedTxArr, approveUnsignedTx];
          }
          if (approveApproveInfo) {
            fallbackApproveInfos = [
              ...fallbackApproveInfos,
              approveApproveInfo,
            ];
          }
        }
      }
      return {
        unsignedTxArr,
        fallbackApproveInfos,
      };
    },
    [
      slippageItem,
      fromUserAddress,
      fromAccountNetworkId,
      fromAccountId,
      toUserAddress,
      getApproveUnsignedTx,
      swapActionState.approveUnLimit,
    ],
  );
  const batchApproveSwap = useCallback(
    async (
      stepIndex: number,
      currentFromToken?: ISwapToken,
      currentToToken?: ISwapToken,
      data?: IFetchQuoteResult,
      shouldFallback?: boolean,
      needFetchGas?: boolean,
      onSignAndSendProgress?: ISwapSignAndSendProgressCallback,
      reviewGuard?: ISwapReviewRequestGuard,
      reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        data?.quoteId,
      ),
    ) => {
      assertSwapReviewExecutionAllowed(reviewGuard);
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        const { unsignedTxArr, fallbackApproveInfos } =
          await getApproveUnSignedTxArr(data);
        await buildTxNew(
          stepIndex,
          currentFromToken,
          currentToToken,
          data,
          unsignedTxArr,
          shouldFallback,
          fallbackApproveInfos,
          needFetchGas,
          undefined,
          onSignAndSendProgress,
          reviewGuard,
          reviewAnalyticsContext,
        );
      }
    },
    [
      slippageItem,
      fromUserAddress,
      reviewAnalyticsRef,
      fromAccountNetworkId,
      fromAccountId,
      toUserAddress,
      getApproveUnSignedTxArr,
      buildTxNew,
    ],
  );

  const estimateNetworkFee = useCallback(
    async (
      networkId: string,
      accountId: string,
      buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams,
      approveUnsignedTxArr?: IUnsignedTxPro[],
      options?: IEstimateNetworkFeeOptions,
    ): Promise<IEstimateNetworkFeeResult> => {
      // The Monero review already has the fixed fee from its prepared transaction.
      if (isXmrSwapNetwork(networkId)) return {};
      const {
        updateReviewState = true,
        reviewGuard,
        vaultSettingsResult,
        prefetchedOnChainNonce,
        quoteResult,
        reviewPreparation,
      } = options ?? {};
      const updateReviewSteps = (
        updater: (prev: typeof swapSteps) => typeof swapSteps,
      ) => {
        setSwapSteps((prev) =>
          reviewGuard &&
          (!reviewGuard.isCurrent() ||
            prev.quoteResult !== reviewGuard.quoteResult)
            ? prev
            : updater(prev),
        );
      };
      if (!fromToken || !fromAccountId || !fromUserAddress) {
        throw new OneKeyError('account error');
      }
      const gasAccountReviewSession = gasAccountReviewSessionRef.current;
      const swapInfo = buildUnsignedParams?.swapInfo;
      // Preview a sequence only if confirmation will actually send both legs
      // together. Separate approvals cannot use the quote from a batch.
      const currentReview = options?.review ?? swapStepsRef.current;
      const { steps } = currentReview;
      const expires =
        swapInfo?.swapBuildResData.result.expiredTime ??
        quoteResult?.expiredTime;
      const canBatch =
        steps.length === 1 &&
        steps[0].type === ESwapStepType.BATCH_APPROVE_SWAP &&
        !(
          currentReview.preSwapData.shouldFallback ||
          (expires !== undefined &&
            (platformEnv.isNative || platformEnv.isExtension))
        );
      const isGasAccountEnabled = await shouldRequestSwapGasAccount({
        networkId,
        swapInfo,
        quoteResult,
        approveTxCount: approveUnsignedTxArr?.length,
        allowApproveSequence: allowGasAccountApproveSequence && canBatch,
      });
      const buildUnsignedParamsCheckNonce = { ...buildUnsignedParams };
      if (approveUnsignedTxArr?.length && approveUnsignedTxArr.length > 0) {
        buildUnsignedParamsCheckNonce.prevNonce =
          approveUnsignedTxArr[approveUnsignedTxArr.length - 1].nonce;
      }
      let gasFeeInfos: ISwapGasFeeInfo[] = [];
      const unsignedTx = await measureSwapReviewStage(
        reviewPreparation,
        'prepareTx',
        () =>
          backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
            ...buildUnsignedParamsCheckNonce,
            isInternalSwap: true,
            prefetchedOnChainNonce: approveUnsignedTxArr?.length
              ? undefined
              : prefetchedOnChainNonce,
          }),
      );

      const nativeTokenForBalance: ISwapToken =
        fromToken.isNative && fromToken.networkId === networkId
          ? fromToken
          : {
              networkId,
              contractAddress: '',
              isNative: true,
              symbol: '',
              decimals: 0,
            };
      const prefetchedNativeBalance = Promise.allSettled([
        checkSwapLatestBalanceSufficient({
          token: nativeTokenForBalance,
          amount: '0',
          accountAddress: fromUserAddress,
          accountId,
          accountNetworkId: networkId,
        }),
      ]).then(([result]) =>
        result.status === 'fulfilled' && result.value.balance !== undefined
          ? {
              balance: result.value.balance,
              fetchedAt: Date.now(),
              token: nativeTokenForBalance,
            }
          : undefined,
      );

      if (updateReviewState) {
        updateReviewSteps((prev) => ({
          ...prev,
          preSwapData: {
            ...prev.preSwapData,
            estimateNetworkFeeLoading: true,
          },
        }));
      }
      try {
        const settledVaultSettings = vaultSettingsResult
          ? await vaultSettingsResult
          : (
              await Promise.allSettled([
                backgroundApiProxy.serviceNetwork.getVaultSettings({
                  networkId,
                }),
              ])
            )[0];
        if (settledVaultSettings.status === 'rejected') {
          throw settledVaultSettings.reason;
        }
        const vaultSettings = settledVaultSettings.value;
        if (
          approveUnsignedTxArr?.length &&
          approveUnsignedTxArr.length > 0 &&
          vaultSettings.supportBatchEstimateFee?.[networkId]
        ) {
          const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
          try {
            const batch = await estimateSwapBatch({
              networkId,
              accountId,
              accountAddress: fromUserAddress,
              transactions: unsignedTxArr,
              requestSponsor: isGasAccountEnabled,
              swapInfo,
              reviewPreparation,
            });
            gasFeeInfos = batch.gasInfos;
          } catch (error) {
            if (isGasAccountEnabled) throw error;
            if (
              canFallbackToSeparateTxConfirm({
                buildUnsignedParams,
                approveUnsignedTxArr,
              })
            ) {
              if (updateReviewState) {
                updateReviewSteps((prev) => ({
                  ...prev,
                  preSwapData: {
                    ...prev.preSwapData,
                    estimateNetworkFeeLoading: false,
                    netWorkFee: undefined,
                  },
                }));
              }
              return {
                fallbackToSeparateTxConfirm: true,
              };
            }
            throw error;
          }
        } else if (
          approveUnsignedTxArr?.length &&
          approveUnsignedTxArr.length > 0
        ) {
          const unsignedTxArr = [...approveUnsignedTxArr, unsignedTx];
          let lastTxUseGasInfo: IFeeInfoUnit | undefined;
          for (let i = 0; i < unsignedTxArr.length; i += 1) {
            const unsignedTxItem = unsignedTxArr[i];
            if (i === unsignedTxArr.length - 1) {
              let specialGasLimit: string | undefined;
              const unsignedTxSwapInfo = unsignedTxItem.swapInfo;
              const internalSwapGasLimit =
                unsignedTxSwapInfo?.swapBuildResData.result.gasLimit;
              const internalSwapRoutes =
                unsignedTxSwapInfo?.swapBuildResData.result.routesData;
              const baseGasLimit =
                lastTxUseGasInfo?.gas?.gasLimit ??
                lastTxUseGasInfo?.gasEIP1559?.gasLimit;
              if (!isNil(internalSwapGasLimit)) {
                specialGasLimit = new BigNumber(internalSwapGasLimit).toFixed();
              } else if (internalSwapRoutes && internalSwapRoutes.length > 0) {
                const allRoutesLength = internalSwapRoutes.reduce(
                  (acc, cur) => acc.plus(cur.subRoutes?.flat().length ?? 1),
                  new BigNumber(0),
                );
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    allRoutesLength
                      .plus(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP)
                      .plus(BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP),
                  )
                  .toFixed();
              } else {
                specialGasLimit = new BigNumber(baseGasLimit ?? 0)
                  .times(
                    new BigNumber(BATCH_SEND_TXS_FEE_UP_RATIO_FOR_SWAP).plus(
                      BATCH_APPROVE_GAS_FEE_RATIO_FOR_SWAP,
                    ),
                  )

                  .toFixed();
              }
              const lastTxGasInfo = {
                common: lastTxUseGasInfo?.common,
                gas: lastTxUseGasInfo?.gas
                  ? {
                      ...lastTxUseGasInfo.gas,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gas.gasLimit,
                    }
                  : undefined,
                gasEIP1559: lastTxUseGasInfo?.gasEIP1559
                  ? {
                      ...lastTxUseGasInfo.gasEIP1559,
                      gasLimit:
                        specialGasLimit ?? lastTxUseGasInfo.gasEIP1559.gasLimit,
                    }
                  : undefined,
              };
              gasFeeInfos.push({
                encodeTx: unsignedTxItem.encodedTx,
                gasInfo: lastTxGasInfo,
                txSize: unsignedTxItem.txSize,
              });
            } else {
              const estimateFeeParams = await measureSwapReviewStage(
                reviewPreparation,
                'estimateFee',
                () =>
                  backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                    networkId,
                    accountId,
                    encodedTx: unsignedTxItem.encodedTx,
                  }),
              );
              const gasRes = await measureSwapReviewStage(
                reviewPreparation,
                'estimateFee',
                () =>
                  backgroundApiProxy.serviceGas.estimateFee({
                    ...estimateFeeParams,
                    accountAddress: fromUserAddress ?? '',
                    networkId,
                    accountId,
                    scenario: 'swap',
                  }),
              );
              const gasParseInfo = buildGasInfo(
                gasRes,
                gasRes.common,
                estimateFeeParams.estimateFeeParams,
              );
              if (i === unsignedTxArr.length - 2) {
                lastTxUseGasInfo = {
                  common: gasRes.common,
                  gas: gasParseInfo.gas,
                  gasEIP1559: gasParseInfo.gasEIP1559,
                };
              }
              gasFeeInfos.push({
                encodeTx: unsignedTxItem.encodedTx,
                gasInfo: gasParseInfo,
                txSize: unsignedTxItem.txSize,
              });
            }
          }
        } else {
          const estimateFeeParams = await measureSwapReviewStage(
            reviewPreparation,
            'estimateFee',
            () =>
              backgroundApiProxy.serviceGas.buildEstimateFeeParams({
                networkId,
                accountId,
                encodedTx: unsignedTx.encodedTx,
              }),
          );
          let estimateSucceeded = false;
          try {
            const gasRes = await measureSwapReviewStage(
              reviewPreparation,
              'estimateFee',
              () =>
                backgroundApiProxy.serviceGas.estimateFee({
                  ...estimateFeeParams,
                  accountAddress: fromUserAddress ?? '',
                  networkId,
                  accountId,
                  scenario: 'swap',
                  gasAccountEnabled: isGasAccountEnabled,
                  transfersInfo: unsignedTx.transfersInfo,
                  lockedUserNonce:
                    typeof unsignedTx.nonce === 'number'
                      ? unsignedTx.nonce
                      : undefined,
                }),
            );
            estimateSucceeded = true;
            void swapEstimateFeeEvent(
              ESwapEventAPIStatus.SUCCESS,
              networkId,
              accountId,
              undefined,
              JSON.stringify(unsignedTx.encodedTx ?? ''),
              swapInfo,
            );
            const gasParseInfo = applyEvmThorSwapGasLimit({
              networkId,
              buildTx: unsignedTx.swapInfo?.swapBuildResData,
              gasInfo: buildGasInfo(
                gasRes,
                gasRes.common,
                estimateFeeParams.estimateFeeParams,
              ),
            });
            gasFeeInfos = [
              ...gasFeeInfos,
              {
                encodeTx: unsignedTx.encodedTx,
                gasInfo: gasParseInfo,
                txSize: unsignedTx.txSize,
              },
            ];
          } catch (e: any) {
            if (!estimateSucceeded) {
              void swapEstimateFeeEvent(
                ESwapEventAPIStatus.FAIL,
                networkId,
                accountId,
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                e?.message ?? 'unknown error',
                JSON.stringify(unsignedTx.encodedTx ?? ''),
                swapInfo,
              );
            }

            throw e;
          }
        }
        if (reviewGuard && !reviewGuard.isCurrent()) {
          throw new OneKeyError('Swap review changed while estimating fee');
        }
        const checkLatestNativeBalanceRes = await measureSwapReviewStage(
          reviewPreparation,
          'balanceCheck',
          async () =>
            checkLatestNativeTokenBalance({
              gasInfos: gasFeeInfos,
              solanaRent: unsignedTx.solanaRent,
              networkId,
              token: swapInfo?.sender.token,
              amount: swapInfo?.sender.amount,
              otherFeeInfos:
                swapInfo?.swapBuildResData.result?.fee?.otherFeeInfos,
              prefetchedNativeBalance: await prefetchedNativeBalance,
            }),
        );
        if (reviewGuard && !reviewGuard.isCurrent()) {
          throw new OneKeyError('Swap review changed while checking balance');
        }
        const swapGasFeeInfo = findGasInfo(gasFeeInfos, unsignedTx.encodedTx);
        const gasAccountAnalyticsContext = swapGasFeeInfo
          ? buildDirectSwapGasAccountAnalyticsContext({
              entryPoint: 'swapDirect',
              networkId,
              unsignedTx,
              gasInfo: swapGasFeeInfo.gasInfo,
              txSize: swapGasFeeInfo.txSize,
              nativeBalance: checkLatestNativeBalanceRes.nativeBalance,
              useGasAccountByDefault: persistSettings.useGasAccountByDefault,
              fiatCurrency: persistSettings.currencyInfo.id,
            })
          : undefined;
        if (
          gasAccountAnalyticsContext &&
          gasAccountReviewSession &&
          gasAccountReviewSessionRef.current === gasAccountReviewSession
        ) {
          gasAccountReviewSession.nativeBalance =
            checkLatestNativeBalanceRes.nativeBalance;
          gasAccountReviewSession.analyticsContext = gasAccountAnalyticsContext;
          if (!gasAccountReviewSession.decisionLogged) {
            gasAccountReviewSession.decisionLogged = true;
            logDirectSwapGasAccountDecision(gasAccountAnalyticsContext);
          }
        }
        const insufficientBatchBalance =
          !checkLatestNativeBalanceRes.isSufficient &&
          allowGasAccountApproveSequence &&
          canBatch &&
          gasFeeInfos.length === 2;
        if (
          !checkLatestNativeBalanceRes.isSufficient &&
          !insufficientBatchBalance
        ) {
          const error = new OneKeyAppError(
            'checkLatestNativeTokenBalance failed',
          );
          reviewPreparation?.fail('balanceCheck', error);
          throw error;
        }
        const netWorkFee = buildReviewNetworkFee(gasFeeInfos);
        if (updateReviewState) {
          updateReviewSteps((prev) => ({
            ...prev,
            preSwapData: {
              ...prev.preSwapData,
              netWorkFee,
              estimateNetworkFeeLoading: false,
            },
          }));
        }
        return { netWorkFee, insufficientBatchBalance };
      } catch (_e: any) {
        if (updateReviewState) {
          updateReviewSteps((prev) => ({
            ...prev,
            preSwapData: {
              ...prev.preSwapData,
              estimateNetworkFeeLoading: false,
            },
          }));
        }
        throw _e;
      }
    },
    [
      buildGasInfo,
      estimateSwapBatch,
      allowGasAccountApproveSequence,
      fromToken,
      setSwapSteps,
      swapEstimateFeeEvent,
      fromAccountId,
      fromUserAddress,
      checkLatestNativeTokenBalance,
      findGasInfo,
      persistSettings.currencyInfo.id,
      persistSettings.useGasAccountByDefault,
    ],
  );

  const rebuildSwapWithSlippage = useCallback(
    async ({
      slippagePercentage,
      preserveSlippageMode = false,
      freshQuoteUsesCustomSlippage,
      freshQuote,
      freshQuoteShouldFallback = false,
      buildFreshReviewState,
    }: {
      slippagePercentage: number;
      preserveSlippageMode?: boolean;
      freshQuoteUsesCustomSlippage?: boolean;
      freshQuote?: IFetchQuoteResult;
      freshQuoteShouldFallback?: boolean;
      buildFreshReviewState?: (
        quoteResult: IFetchQuoteResult,
        shouldFallback: boolean,
      ) => ISwapReviewState;
    }) => {
      const frozenReviewState = swapStepsRef.current;
      const frozenInputIdentity = inputIdentityRef.current;
      const frozenQuoteResult = frozenReviewState.quoteResult;
      const supportRebuildTx =
        frozenReviewState.preSwapData.swapBuildResultData?.swapInfo
          ?.swapBuildResData.supportRebuildTx;

      if (
        !frozenQuoteResult ||
        (!freshQuote && !supportRebuildTx) ||
        (freshQuote &&
          (!reviewSessionRef.current.active ||
            !canRefreshSwapReviewSteps(frozenReviewState.steps) ||
            !buildFreshReviewState))
      ) {
        throw new OneKeyError('Current swap quote does not support rebuilding');
      }

      const requestId = rebuildSwapRequestIdRef.current + 1;
      rebuildSwapRequestIdRef.current = requestId;
      const isGuardedRebuild =
        Boolean(freshQuote) ||
        isXmrSwapNetwork(frozenQuoteResult.fromTokenInfo.networkId);
      const isCurrentRebuild = (state: ISwapReviewState) =>
        requestId === rebuildSwapRequestIdRef.current &&
        reviewSessionRef.current.active &&
        isEqual(inputIdentityRef.current, frozenInputIdentity) &&
        state.quoteResult === frozenQuoteResult &&
        canRefreshSwapReviewSteps(state.steps);
      const rebuildGuard: ISwapReviewRequestGuard | undefined = isGuardedRebuild
        ? {
            quoteResult: frozenQuoteResult,
            isCurrent: () => isCurrentRebuild(swapStepsRef.current),
          }
        : undefined;
      if (rebuildGuard && !rebuildGuard.isCurrent()) {
        throw new OneKeyError('Swap review changed before rebuilding');
      }
      setSwapSteps((prev) =>
        isGuardedRebuild && !isCurrentRebuild(prev)
          ? prev
          : {
              ...prev,
              preSwapData: {
                ...prev.preSwapData,
                swapBuildLoading: true,
                estimateNetworkFeeLoading: false,
                stepBeforeActionsError: undefined,
              },
            },
      );

      try {
        const vaultSettingsResult = Promise.allSettled([
          backgroundApiProxy.serviceNetwork.getVaultSettings({
            networkId: fromAccountNetworkId ?? '',
          }),
        ]).then(([result]) => result);
        const rebuiltSwapBuildResultData = await buildSwapAction(
          frozenReviewState.preSwapData.fromToken,
          frozenReviewState.preSwapData.toToken,
          freshQuote ?? frozenQuoteResult,
          {
            forceRebuild: true,
            isPreBuild: freshQuote
              ? true
              : !reviewAnalyticsRef?.current?.isConfirmed(),
            slippagePercentage,
            useCustomSlippage: preserveSlippageMode
              ? (freshQuoteUsesCustomSlippage ??
                reviewUsesCustomSlippageRef.current)
              : true,
            updateReviewState: false,
            reviewGuard: rebuildGuard,
          },
        );
        const { swapInfo, transferInfo, encodedTx } =
          rebuiltSwapBuildResultData;
        if (!swapInfo) {
          throw new OneKeyError('Failed to rebuild swap transaction');
        }
        const rebuiltQuote = buildRebuiltSwapReviewQuoteResult({
          quoteResult: freshQuote ?? frozenQuoteResult,
          buildResult: swapInfo.swapBuildResData.result,
          slippagePercentage,
        });
        const rebuiltQuoteResult = freshQuote
          ? {
              ...rebuiltQuote,
              info: freshQuote.info,
              eventId: freshQuote.eventId,
            }
          : rebuiltQuote;
        const previewReview = freshQuote
          ? buildFreshReviewState?.(
              rebuiltQuoteResult,
              freshQuoteShouldFallback,
            )
          : undefined;
        const { unsignedTxArr } =
          await getApproveUnSignedTxArr(rebuiltQuoteResult);
        const estimateNetworkFeeResult = await estimateNetworkFee(
          fromAccountNetworkId ?? '',
          fromAccountId ?? '',
          {
            networkId: fromAccountNetworkId ?? '',
            accountId: fromAccountId ?? '',
            transfersInfo: transferInfo ? [transferInfo] : undefined,
            encodedTx,
            swapInfo,
          },
          unsignedTxArr,
          {
            updateReviewState: false,
            reviewGuard: rebuildGuard,
            vaultSettingsResult,
            quoteResult: rebuiltQuoteResult,
            review: previewReview,
          },
        );

        if (
          requestId !== rebuildSwapRequestIdRef.current ||
          swapStepsRef.current.quoteResult !== frozenQuoteResult ||
          (isGuardedRebuild && !isCurrentRebuild(swapStepsRef.current))
        ) {
          throw new OneKeyError('Swap review changed while rebuilding');
        }

        const shouldFallback = Boolean(
          estimateNetworkFeeResult.fallbackToSeparateTxConfirm ||
          (freshQuote && freshQuoteShouldFallback),
        );
        const freshReview =
          freshQuote && shouldFallback !== freshQuoteShouldFallback
            ? buildFreshReviewState?.(rebuiltQuoteResult, shouldFallback)
            : previewReview;
        const needFetchGasAfterRebuild =
          resolveSwapReviewNeedFetchGasAfterRebuild({
            fallbackToSeparateTxConfirm: shouldFallback,
            previousNeedFetchGas:
              freshReview?.preSwapData.needFetchGas ??
              frozenReviewState.preSwapData.needFetchGas,
          });
        const shouldResetSteps =
          shouldFallback || frozenReviewState.preSwapData.shouldFallback;
        const separateSteps = shouldResetSteps
          ? buildSeparateApproveAndSwapSteps(rebuiltQuoteResult)
          : undefined;
        if (!preserveSlippageMode) {
          reviewUsesCustomSlippageRef.current = true;
        }
        setSwapSteps((prev) =>
          isGuardedRebuild && !isCurrentRebuild(prev)
            ? prev
            : {
                ...prev,
                steps:
                  freshReview?.steps ??
                  (separateSteps?.length ? separateSteps : prev.steps),
                quoteResult: rebuiltQuoteResult,
                preSwapData: {
                  ...prev.preSwapData,
                  ...freshReview?.preSwapData,
                  reviewRequiresConfirmation: freshReview
                    ? freshReview.preSwapData.reviewRequiresConfirmation
                    : prev.preSwapData.reviewRequiresConfirmation,
                  fromTokenAmount: rebuiltQuoteResult.fromAmount,
                  toTokenAmount: rebuiltQuoteResult.toAmount,
                  rateDifference:
                    rebuiltQuoteResult.protocol === EProtocolOfExchange.LIMIT
                      ? undefined
                      : buildSwapRateDifference({
                          fromTokenPrice: prev.preSwapData.fromToken?.price,
                          toTokenPrice: prev.preSwapData.toToken?.price,
                          fromTokenCurrency:
                            prev.preSwapData.fromToken?.currency,
                          toTokenCurrency: prev.preSwapData.toToken?.currency,
                          defaultTokenCurrency: persistSettings.currencyInfo.id,
                          currencyMap,
                          strictCurrencyConversion:
                            prev.preSwapData.strictCurrencyConversion ||
                            prev.preSwapData.swapType ===
                              ESwapTabSwitchType.STOCK,
                          instantRate: getSwapDisplayRate(
                            new BigNumber(rebuiltQuoteResult.toAmount ?? '')
                              .dividedBy(rebuiltQuoteResult.fromAmount ?? '')
                              .toFixed(),
                            prev.preSwapData.fromToken?.balanceMultiplier,
                            prev.preSwapData.toToken?.balanceMultiplier,
                          ),
                        }),
                  minToAmount: rebuiltQuoteResult.minToAmount,
                  providerInfo: rebuiltQuoteResult.info,
                  fee: rebuiltQuoteResult.fee,
                  slippage: slippagePercentage,
                  swapBuildResultData: {
                    ...rebuiltSwapBuildResultData,
                    reviewQuoteResult: rebuiltQuoteResult,
                  },
                  swapBuildLoading: false,
                  estimateNetworkFeeLoading: false,
                  stepBeforeActionsLoading: false,
                  stepBeforeActionsError:
                    estimateNetworkFeeResult.insufficientBatchBalance ||
                    undefined,
                  ...(shouldFallback
                    ? {
                        shouldFallback: true,
                        needFetchGas: needFetchGasAfterRebuild,
                        supportNetworkFeeLevel: false,
                        netWorkFee: undefined,
                      }
                    : {
                        shouldFallback: false,
                        needFetchGas: needFetchGasAfterRebuild,
                        supportNetworkFeeLevel: true,
                        netWorkFee: estimateNetworkFeeResult.netWorkFee,
                      }),
                },
              },
        );
      } catch (error) {
        if (
          requestId === rebuildSwapRequestIdRef.current &&
          (!rebuildGuard || rebuildGuard.isCurrent()) &&
          swapStepsRef.current.quoteResult === frozenQuoteResult
        ) {
          setSwapSteps((prev) =>
            requestId !== rebuildSwapRequestIdRef.current ||
            prev.quoteResult !== frozenQuoteResult ||
            (isGuardedRebuild && !isCurrentRebuild(prev))
              ? prev
              : {
                  ...prev,
                  preSwapData: {
                    ...prev.preSwapData,
                    swapBuildLoading: false,
                    estimateNetworkFeeLoading: false,
                  },
                },
          );
        }
        throw error;
      }
    },
    [
      buildSeparateApproveAndSwapSteps,
      buildSwapAction,
      reviewAnalyticsRef,
      estimateNetworkFee,
      fromAccountId,
      fromAccountNetworkId,
      getApproveUnSignedTxArr,
      setSwapSteps,
      currencyMap,
      persistSettings.currencyInfo.id,
    ],
  );

  const preSwapBeforeStepActions = useCallback(
    async (
      data?: IFetchQuoteResult,
      currentFromToken?: ISwapToken,
      currentToToken?: ISwapToken,
      reviewPreparation?: ISwapReviewPreparation,
    ) => {
      const reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        data?.quoteId,
      );
      if (
        data?.fromTokenInfo &&
        data?.toTokenInfo &&
        data.fromAmount &&
        slippageItem &&
        data?.toAmount &&
        fromUserAddress &&
        toUserAddress &&
        fromAccountNetworkId &&
        fromAccountId
      ) {
        const requestId = reviewPreparationRequestIdRef.current + 1;
        reviewPreparationRequestIdRef.current = requestId;
        const isLatestRequest = () =>
          reviewPreparationRequestIdRef.current === requestId;
        const isCurrentRequest = () => {
          const owner = reviewOwnerRef.current;
          return (
            isLatestRequest() &&
            owner.fromAccountId === fromAccountId &&
            owner.fromAccountNetworkId === fromAccountNetworkId &&
            owner.fromUserAddress === fromUserAddress &&
            owner.toAccountId === toAccountId &&
            owner.toUserAddress === toUserAddress
          );
        };
        let cancelled = false;
        const reviewGuard: ISwapReviewRequestGuard = {
          quoteResult: data,
          isCurrent: () =>
            !cancelled &&
            isCurrentRequest() &&
            swapStepsRef.current.quoteResult === data,
        };
        setSwapSteps((prev) =>
          prev.quoteResult === data && isCurrentRequest()
            ? {
                ...prev,
                preSwapData: {
                  ...prev.preSwapData,
                  stepBeforeActionsLoading: true,
                  stepBeforeActionsError: undefined,
                },
              }
            : prev,
        );
        try {
          let prefetchedOnChainNonce:
            | IBuildUnsignedTxParams['prefetchedOnChainNonce']
            | undefined;
          const onQuoteBalanceChecked = () => {
            if (
              reviewGuard.isCurrent() &&
              !data.allowanceResult &&
              networkUtils.isEvmNetwork({ networkId: fromAccountNetworkId })
            ) {
              void Promise.allSettled([
                backgroundApiProxy.serviceAccountProfile.fetchAccountDetails({
                  networkId: fromAccountNetworkId,
                  accountId: fromAccountId,
                  withNonce: true,
                }),
              ]).then(([result]) => {
                if (
                  result.status === 'fulfilled' &&
                  result.value.nonce !== undefined
                ) {
                  prefetchedOnChainNonce = {
                    nonce: result.value.nonce,
                    fetchedAt: Date.now(),
                    accountId: fromAccountId,
                    networkId: fromAccountNetworkId,
                    accountAddress: fromUserAddress,
                  };
                }
              });
            }
          };
          const vaultSettingsResult = Promise.allSettled([
            backgroundApiProxy.serviceNetwork.getVaultSettings({
              networkId: fromAccountNetworkId,
            }),
          ]).then(([result]) => result);
          const [{ swapInfo, transferInfo, encodedTx }, { unsignedTxArr }] =
            await Promise.all([
              buildSwapAction(currentFromToken, currentToToken, data, {
                onQuoteBalanceChecked,
                reviewGuard,
                reviewPreparation,
                reviewAnalyticsContext,
                isPreBuild: true,
              }),
              measureSwapReviewStage(
                data.allowanceResult ? reviewPreparation : undefined,
                'approveTx',
                () => getApproveUnSignedTxArr(data),
              ),
            ]);
          if (!reviewGuard.isCurrent()) {
            throw new OneKeyError('Swap review changed before fee estimation');
          }
          const estimateNetworkFeeResult = await estimateNetworkFee(
            fromAccountNetworkId ?? '',
            fromAccountId ?? '',
            {
              networkId: fromAccountNetworkId ?? '',
              accountId: fromAccountId ?? '',
              transfersInfo: transferInfo ? [transferInfo] : undefined,
              encodedTx,
              swapInfo,
            },
            unsignedTxArr,
            {
              reviewGuard,
              vaultSettingsResult,
              prefetchedOnChainNonce,
              quoteResult: data,
              reviewPreparation,
            },
          );
          if (!reviewGuard.isCurrent()) {
            throw new OneKeyError('Swap review changed after fee estimation');
          }
          if (estimateNetworkFeeResult.fallbackToSeparateTxConfirm) {
            const separateSteps = buildSeparateApproveAndSwapSteps(data);
            if (separateSteps.length) {
              setSwapSteps((prev) =>
                prev.quoteResult === data && reviewGuard.isCurrent()
                  ? {
                      ...prev,
                      // A fee change can revisit a batch that was already
                      // split after submitting an approval. Keep its progress.
                      steps: prev.steps.some((step) => step.txHash)
                        ? prev.steps
                        : separateSteps,
                      preSwapData: {
                        ...prev.preSwapData,
                        shouldFallback: true,
                        needFetchGas: true,
                        supportNetworkFeeLevel: false,
                        netWorkFee: undefined,
                        estimateNetworkFeeLoading: false,
                        stepBeforeActionsLoading: false,
                        stepBeforeActionsError: undefined,
                      },
                    }
                  : prev,
              );
              return;
            }
          }
          setSwapSteps((prev) =>
            prev.quoteResult === data && reviewGuard.isCurrent()
              ? {
                  ...prev,
                  preSwapData: {
                    ...prev.preSwapData,
                    stepBeforeActionsLoading: false,
                    stepBeforeActionsError:
                      estimateNetworkFeeResult.insufficientBatchBalance ||
                      undefined,
                  },
                }
              : prev,
          );
        } catch (error) {
          if (isCurrentRequest() && error instanceof XmrSwapPreflightError) {
            Toast.error({ title: error.message });
          }
          cancelled = true;
          setSwapSteps((prev) =>
            prev.quoteResult === data && isLatestRequest()
              ? {
                  ...prev,
                  preSwapData: {
                    ...prev.preSwapData,
                    swapBuildLoading: false,
                    estimateNetworkFeeLoading: false,
                    stepBeforeActionsLoading: false,
                    stepBeforeActionsError: true,
                    netWorkFee: undefined,
                  },
                }
              : prev,
          );
        }
      }
    },
    [
      reviewAnalyticsRef,
      buildSwapAction,
      estimateNetworkFee,
      getApproveUnSignedTxArr,
      buildSeparateApproveAndSwapSteps,
      setSwapSteps,
      slippageItem,
      fromAccountId,
      fromAccountNetworkId,
      fromUserAddress,
      toAccountId,
      toUserAddress,
    ],
  );

  const preSwapStepsStart = useCallback(
    async (
      swapStepsValues?: {
        steps: ISwapStep[];
        preSwapData: ISwapPreSwapData;
        quoteResult?: IFetchQuoteResult;
        isQuoteValid?: ISwapReviewQuoteValidity;
      },
      executionGuard?: ISwapReviewRequestGuard,
      reviewAnalyticsContext = reviewAnalyticsRef?.current?.context(
        (swapStepsValues?.quoteResult ?? swapSteps.quoteResult)?.quoteId,
      ),
    ) => {
      let requestedSteps = swapStepsValues?.steps ?? swapSteps.steps;
      let requestedPreSwapData =
        swapStepsValues?.preSwapData ?? swapSteps.preSwapData;
      const quoteResultFinal =
        swapStepsValues?.quoteResult ?? swapSteps.quoteResult;
      if (!quoteResultFinal) {
        return;
      }
      const isXmrSource = isXmrSwapNetwork(
        quoteResultFinal.fromTokenInfo.networkId,
      );
      if (isXmrSource && xmrSubmittedReviewsRef.current.has(quoteResultFinal)) {
        return;
      }
      const session = reviewSessionRef.current;
      const reviewGuard: ISwapReviewRequestGuard = executionGuard ?? {
        quoteResult: quoteResultFinal,
        isCurrent: () => {
          const owner = reviewOwnerRef.current;
          return (
            session.active &&
            session === reviewSessionRef.current &&
            swapStepsRef.current.quoteResult === quoteResultFinal &&
            owner.fromAccountId === fromAccountId &&
            owner.fromAccountNetworkId === fromAccountNetworkId &&
            owner.fromUserAddress === fromUserAddress &&
            owner.toAccountId === toAccountId &&
            owner.toUserAddress === toUserAddress
          );
        },
      };
      if (!canExecuteSwapReview(reviewGuard)) {
        return;
      }
      const isBatch =
        requestedSteps[0]?.type === ESwapStepType.BATCH_APPROVE_SWAP;
      if (isBatch && requestedPreSwapData.stepBeforeActionsError) return;
      let batchFeePayer: 'gasAccount' | 'user' | undefined;
      if (isBatch) {
        if (
          getSwapGasAccountSequenceQuote(
            requestedPreSwapData.netWorkFee?.gasInfos?.map(
              ({ gasInfo }) => gasInfo,
            ) ?? [],
          )
        ) {
          batchFeePayer = 'gasAccount';
        } else if (requestedPreSwapData.reviewRequiresConfirmation) {
          batchFeePayer = 'user';
        }
      }
      if (!executionGuard && requestedPreSwapData.reviewRequiresConfirmation) {
        requestedPreSwapData = {
          ...requestedPreSwapData,
          reviewRequiresConfirmation: false,
        };
        setSwapSteps((prev) =>
          reviewGuard.isCurrent() && prev.quoteResult === quoteResultFinal
            ? {
                ...prev,
                preSwapData: {
                  ...prev.preSwapData,
                  reviewRequiresConfirmation: false,
                },
              }
            : prev,
        );
      }
      const expiryTime =
        requestedPreSwapData.swapBuildResultData?.swapInfo?.swapBuildResData
          .result.expiredTime ?? quoteResultFinal.expiredTime;
      if (
        !executionGuard &&
        swapStepsValues?.isQuoteValid &&
        expiryTime !== undefined &&
        (platformEnv.isNative ||
          platformEnv.isExtension ||
          requestedPreSwapData.shouldFallback) &&
        requestedSteps.length === 1 &&
        requestedSteps[0]?.type === ESwapStepType.BATCH_APPROVE_SWAP &&
        requestedSteps[0].status === ESwapStepStatus.READY
      ) {
        const separateSteps =
          buildSeparateApproveAndSwapSteps(quoteResultFinal);
        if (
          !separateSteps.some((step) => step.type === ESwapStepType.APPROVE_TX)
        ) {
          throw new OneKeyError('Swap approval information is missing');
        }
        requestedSteps = separateSteps;
        requestedPreSwapData = {
          ...requestedPreSwapData,
          needFetchGas: true,
          isHWAndExBatchTransfer: false,
        };
        const separateData = requestedPreSwapData;
        setSwapSteps((prev) =>
          reviewGuard.isCurrent() &&
          prev.quoteResult === quoteResultFinal &&
          prev.steps.length === 1 &&
          prev.steps[0]?.type === ESwapStepType.BATCH_APPROVE_SWAP &&
          prev.steps[0].status === ESwapStepStatus.READY
            ? { ...prev, steps: separateSteps, preSwapData: separateData }
            : prev,
        );
      }
      if (!reviewGuard.execution) {
        const inputAtConfirmation = inputIdentityRef.current;
        const amountAtom =
          inputAtConfirmation.direction === 'to'
            ? swapToTokenAmountAtom()
            : swapFromTokenAmountAtom();
        const amountAtConfirmation = store?.get(amountAtom);
        const preSwapData = cloneDeep(requestedPreSwapData);
        if (preSwapData.swapBuildResultData) {
          preSwapData.swapBuildResultData.reviewQuoteResult = quoteResultFinal;
        }
        reviewGuard.execution = {
          batchFeePayer,
          state: {
            steps: cloneDeep(requestedSteps),
            preSwapData,
            quoteResult: quoteResultFinal,
          },
          consumeInput: () => {
            if (session !== reviewSessionRef.current) return;
            const current = inputIdentityRef.current;
            if (inputAtConfirmation === current) {
              clearQuoteData();
            } else if (
              platformEnv.isExtensionUi &&
              recipientDraft.address &&
              recipientDraft.address === toUserAddress &&
              store?.get(amountAtom) === amountAtConfirmation &&
              isEqual(
                { ...current, toAccountId, toUserAddress },
                inputAtConfirmation,
              )
            ) {
              // A remote switch toggle can change only the resolved TO account.
              // Keep the new quote, but retire our submitted local recipient.
              clearSubmittedRecipient();
            }
          },
          isQuoteValid: swapStepsValues?.isQuoteValid,
          onBroadcast: onSwapBroadcastRef.current,
        };
      }
      const { steps: swapStepsValuesFinal, preSwapData: preSwapDataFinal } =
        reviewGuard.execution.state;
      // A result-unknown sponsored send already happened in this review: the
      // tx may be on chain, so nothing here may run again (OK-64746).
      if (hasSwapStepSubmitResultUnknown(swapStepsValuesFinal)) {
        return;
      }
      const updateExecutionState = (
        updater: (prev: ISwapReviewState) => ISwapReviewState,
      ) => updateSwapReviewState(updater, reviewGuard);
      if (
        fromAccountId &&
        accountUtils.isWatchingAccount({ accountId: fromAccountId })
      ) {
        const resultIndex = swapStepsValuesFinal.length - 1;
        const resultStep = swapStepsValuesFinal[resultIndex];
        if (
          resultStep?.status === ESwapStepStatus.READY ||
          (resultStep?.status === ESwapStepStatus.FAILED && resultStep.canRetry)
        ) {
          updateExecutionState((reviewState) =>
            updateSwapReviewStep({
              reviewState,
              stepIndex: resultIndex,
              partialStep: {
                status: ESwapStepStatus.FAILED,
                canRetry: false,
                errorMessage: intl.formatMessage({
                  id: ETranslations.wallet_error_trade_with_watched_account,
                }),
              },
            }),
          );
        }
        return;
      }
      if (swapStepsValuesFinal.length > 0) {
        for (let i = 0; i < swapStepsValuesFinal.length; i += 1) {
          if (!canExecuteSwapReview(reviewGuard)) {
            return;
          }
          const stepIndex = i;
          const step = swapStepsValuesFinal[i];
          const { type, isResetApprove, canRetry, status } = step;
          if (
            status === ESwapStepStatus.READY ||
            (canRetry && status === ESwapStepStatus.FAILED)
          ) {
            const signAndSendProgress: ISwapStepSignAndSendProgress = {
              hasUncertainSend: false,
              succeededCount: 0,
              succeededApproveCount: 0,
            };
            let lastSubmittedApproval:
              | { txId: string; isResetApprove: boolean }
              | undefined;
            const submittedApprovals: {
              txId: string;
              isResetApprove: boolean;
            }[] = [];
            const onSignAndSendProgress: ISwapSignAndSendProgressCallback = ({
              stage,
              isApprove,
              txId,
              isResetApprove: submittedResetApprove,
            }) => {
              if (stage === 'entered') {
                signAndSendProgress.hasUncertainSend = true;
              } else if (stage === 'notSubmitted') {
                signAndSendProgress.hasUncertainSend = false;
              } else {
                signAndSendProgress.hasUncertainSend = false;
                signAndSendProgress.succeededCount += 1;
                if (isApprove) {
                  signAndSendProgress.succeededApproveCount += 1;
                  lastSubmittedApproval = txId
                    ? { txId, isResetApprove: Boolean(submittedResetApprove) }
                    : undefined;
                  if (lastSubmittedApproval)
                    submittedApprovals.push(lastSubmittedApproval);
                }
              }
            };
            let approvalRequestId: string | undefined;
            try {
              if (
                status === ESwapStepStatus.FAILED &&
                step.approvalConfirmedFailed
              ) {
                updateExecutionState((prevSteps) =>
                  updateSwapReviewStep({
                    reviewState: prevSteps,
                    stepIndex: i,
                    partialStep: {
                      txHash: undefined,
                      approvalConfirmedFailed: undefined,
                      approvalTrackingRequestId: undefined,
                    },
                  }),
                );
              }
              assertSwapReviewQuoteValid(reviewGuard);
              updateExecutionState((prevSteps) =>
                updateSwapReviewStep({
                  reviewState: prevSteps,
                  stepIndex: i,
                  partialStep: {
                    status: ESwapStepStatus.LOADING,
                    errorMessage: undefined,
                    ...(canRetry &&
                      type !== ESwapStepType.APPROVE_TX && {
                        canRetry: false,
                      }),
                  },
                }),
              );
              if (type === ESwapStepType.APPROVE_TX) {
                const approveAmount = isResetApprove
                  ? '0'
                  : (quoteResultFinal.fromAmount ?? '0');
                const shouldTrackApproval =
                  step.shouldWaitApproved || preSwapDataFinal.shouldFallback;
                if (
                  shouldTrackApproval &&
                  preSwapDataFinal.fromToken &&
                  preSwapDataFinal.toToken
                ) {
                  const approvalFromToken = preSwapDataFinal.fromToken;
                  const approvalToToken = preSwapDataFinal.toToken;
                  approvalRequestId = generateUUID();
                  const requestId = approvalRequestId;
                  updateExecutionState((prevSteps) =>
                    updateSwapReviewStep({
                      reviewState: prevSteps,
                      stepIndex: i,
                      partialStep: { approvalTrackingRequestId: requestId },
                    }),
                  );
                  setInAppNotificationAtom((pre) => ({
                    ...pre,
                    swapApprovingTransaction: {
                      approvalRequestId,
                      marketSwapApprovalFlowId,
                      swapType:
                        getSwapExecutionTypeFromQuoteResult(quoteResultFinal),
                      protocol:
                        quoteResultFinal?.protocol ?? EProtocolOfExchange.SWAP,
                      provider: quoteResultFinal?.info.provider ?? '',
                      providerName: quoteResultFinal?.info.providerName ?? '',
                      unSupportReceiveAddressDifferent:
                        quoteResultFinal?.unSupportReceiveAddressDifferent,
                      fromToken: approvalFromToken,
                      toToken: approvalToToken,
                      quoteId: quoteResultFinal?.quoteId ?? '',
                      amount: approveAmount,
                      toAmount: preSwapDataFinal?.toTokenAmount ?? '',
                      useAddress: fromUserAddress ?? '',
                      spenderAddress:
                        preSwapDataFinal?.allowanceResult?.allowanceTarget ??
                        '',
                      status: ESwapApproveTransactionStatus.PENDING,
                      kind: quoteResultFinal?.kind ?? ESwapQuoteKind.SELL,
                      resetApproveIsMax: !!swapActionState.approveUnLimit,
                    },
                  }));
                }
                const approveSendTx = await approveTxNew(
                  stepIndex,
                  approveAmount,
                  !!swapActionState.approveUnLimit,
                  quoteResultFinal,
                  preSwapDataFinal.shouldFallback,
                  step.shouldWaitApproved,
                  preSwapDataFinal.needFetchGas,
                  onSignAndSendProgress,
                  reviewGuard,
                  approvalRequestId,
                );
                if (shouldTrackApproval) {
                  if (
                    !preSwapDataFinal.shouldFallback &&
                    !approveSendTx?.txid
                  ) {
                    const resultUnknown =
                      signAndSendProgress.succeededApproveCount > 0 ||
                      signAndSendProgress.hasUncertainSend;
                    setInAppNotificationAtom((prev) =>
                      prev.swapApprovingTransaction?.approvalRequestId ===
                      approvalRequestId
                        ? { ...prev, swapApprovingTransaction: undefined }
                        : prev,
                    );
                    updateExecutionState((prev) =>
                      updateSwapReviewStep({
                        reviewState: prev,
                        stepIndex: i,
                        partialStep: resultUnknown
                          ? {
                              status: ESwapStepStatus.FAILED,
                              canRetry: false,
                              submitResultUnknown: true,
                              errorMessage: intl.formatMessage({
                                id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                              }),
                            }
                          : {
                              status: ESwapStepStatus.FAILED,
                              errorMessage: intl.formatMessage({
                                id: ETranslations.global_unknown_error_retry_message,
                              }),
                            },
                      }),
                    );
                    return;
                  }
                  if (approveSendTx?.txid && approvalRequestId) {
                    setInAppNotificationAtom((pre) =>
                      pre.swapApprovingTransaction &&
                      pre.swapApprovingTransaction.approvalRequestId ===
                        approvalRequestId
                        ? {
                            ...pre,
                            swapApprovingTransaction: {
                              ...pre.swapApprovingTransaction,
                              txId: approveSendTx.txid,
                            },
                          }
                        : pre,
                    );
                  }
                  updateExecutionState((prev) => ({
                    ...prev,
                    steps: prev.steps.map((item, index) =>
                      index === i
                        ? {
                            ...item,
                            status: ESwapStepStatus.PENDING,
                            txHash: approveSendTx?.txid,
                            stepSubTitle: intl.formatMessage({
                              id: ETranslations.swap_btn_approving,
                            }),
                          }
                        : item,
                    ),
                  }));
                  break;
                }
              } else if (type === ESwapStepType.WRAP_TX) {
                await wrappedTx(
                  stepIndex,
                  quoteResultFinal,
                  preSwapDataFinal?.fromToken,
                  preSwapDataFinal?.toToken,
                  preSwapDataFinal?.needFetchGas,
                  onSignAndSendProgress,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
              } else if (type === ESwapStepType.SEND_TX) {
                await buildTxNew(
                  stepIndex,
                  preSwapDataFinal?.fromToken,
                  preSwapDataFinal?.toToken,
                  quoteResultFinal,
                  undefined,
                  preSwapDataFinal?.shouldFallback,
                  undefined,
                  preSwapDataFinal?.needFetchGas,
                  undefined,
                  onSignAndSendProgress,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
              } else if (type === ESwapStepType.SIGN_MESSAGE) {
                await signMessage(
                  stepIndex,
                  preSwapDataFinal?.fromToken,
                  preSwapDataFinal?.toToken,
                  quoteResultFinal,
                  preSwapDataFinal?.needFetchGas,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
              } else if (type === ESwapStepType.BATCH_APPROVE_SWAP) {
                await batchApproveSwap(
                  stepIndex,
                  preSwapDataFinal?.fromToken,
                  preSwapDataFinal?.toToken,
                  quoteResultFinal,
                  preSwapDataFinal?.shouldFallback,
                  preSwapDataFinal?.needFetchGas,
                  onSignAndSendProgress,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
              }

              if (!canExecuteSwapReview(reviewGuard)) {
                return;
              }
              if (
                i !== swapStepsValuesFinal.length - 1 &&
                !preSwapDataFinal?.shouldFallback
              ) {
                updateExecutionState((prevSteps) =>
                  updateSwapReviewStep({
                    reviewState: prevSteps,
                    stepIndex: i,
                    partialStep: {
                      status: ESwapStepStatus.SUCCESS,
                    },
                  }),
                );
              }
            } catch (error) {
              if (approvalRequestId) {
                setInAppNotificationAtom((pre) =>
                  pre.swapApprovingTransaction &&
                  pre.swapApprovingTransaction.approvalRequestId ===
                    approvalRequestId &&
                  !pre.swapApprovingTransaction.txId
                    ? { ...pre, swapApprovingTransaction: undefined }
                    : pre,
                );
              }
              if (!canExecuteSwapReview(reviewGuard)) {
                return;
              }
              if (
                signAndSendProgress.succeededApproveCount > 0 &&
                !lastSubmittedApproval
              ) {
                updateExecutionState((prevSteps) =>
                  updateSwapReviewStep({
                    reviewState: prevSteps,
                    stepIndex: i,
                    partialStep: {
                      status: ESwapStepStatus.FAILED,
                      canRetry: false,
                      submitResultUnknown: true,
                      errorMessage: intl.formatMessage({
                        id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                      }),
                    },
                  }),
                );
                return;
              }
              const rejectedBeforeSubmission = isSwapSendCancelled(
                error,
                fromAccountId,
              );
              const mustWaitForSubmittedApproval =
                step.type === ESwapStepType.BATCH_APPROVE_SWAP &&
                signAndSendProgress.succeededApproveCount > 0 &&
                (!signAndSendProgress.hasUncertainSend ||
                  rejectedBeforeSubmission) &&
                signAndSendProgress.succeededCount ===
                  signAndSendProgress.succeededApproveCount &&
                Boolean(reviewGuard.execution?.isQuoteValid) &&
                expiryTime !== undefined &&
                !isGasAccountSubmitResultUnknownError(error);
              if (
                error instanceof SwapReviewQuoteExpiredError ||
                mustWaitForSubmittedApproval
              ) {
                if (signAndSendProgress.succeededApproveCount > 0) {
                  const approval = lastSubmittedApproval;
                  const separateSteps =
                    buildSeparateApproveAndSwapSteps(quoteResultFinal);
                  const approvalIndex = separateSteps.findIndex(
                    (item) =>
                      item.type === ESwapStepType.APPROVE_TX &&
                      Boolean(item.isResetApprove) === approval?.isResetApprove,
                  );
                  const approvalStep = separateSteps[approvalIndex];
                  const earlierApprovals = separateSteps.slice(
                    0,
                    approvalIndex,
                  );
                  if (
                    !approval ||
                    !approvalStep ||
                    submittedApprovals.length !==
                      signAndSendProgress.succeededApproveCount ||
                    earlierApprovals.some(
                      (item) =>
                        item.type !== ESwapStepType.APPROVE_TX ||
                        !submittedApprovals.some(
                          (submitted) =>
                            submitted.isResetApprove ===
                            Boolean(item.isResetApprove),
                        ),
                    ) ||
                    !preSwapDataFinal.fromToken ||
                    !preSwapDataFinal.toToken ||
                    (inAppNotificationRef.current.swapApprovingTransaction &&
                      inAppNotificationRef.current.swapApprovingTransaction
                        .txId !== approval.txId)
                  ) {
                    updateExecutionState((prevSteps) =>
                      updateSwapReviewStep({
                        reviewState: prevSteps,
                        stepIndex: i,
                        partialStep: {
                          status: ESwapStepStatus.FAILED,
                          canRetry: false,
                          submitResultUnknown: true,
                          errorMessage: intl.formatMessage({
                            id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                          }),
                        },
                      }),
                    );
                    return;
                  }
                  const trackingId = generateUUID();
                  const approvalFromToken = preSwapDataFinal.fromToken;
                  const approvalToToken = preSwapDataFinal.toToken;
                  setInAppNotificationAtom((pre) => {
                    if (
                      pre.swapApprovingTransaction &&
                      pre.swapApprovingTransaction.txId !== approval.txId
                    ) {
                      return pre;
                    }
                    return {
                      ...pre,
                      swapApprovingTransaction: {
                        approvalRequestId: trackingId,
                        marketSwapApprovalFlowId,
                        swapType:
                          getSwapExecutionTypeFromQuoteResult(quoteResultFinal),
                        protocol:
                          quoteResultFinal.protocol ?? EProtocolOfExchange.SWAP,
                        provider: quoteResultFinal.info.provider,
                        providerName: quoteResultFinal.info.providerName,
                        unSupportReceiveAddressDifferent:
                          quoteResultFinal.unSupportReceiveAddressDifferent,
                        fromToken: approvalFromToken,
                        toToken: approvalToToken,
                        quoteId: quoteResultFinal.quoteId ?? '',
                        amount: approval.isResetApprove
                          ? '0'
                          : (quoteResultFinal.fromAmount ?? '0'),
                        toAmount: preSwapDataFinal.toTokenAmount ?? '',
                        useAddress: fromUserAddress ?? '',
                        spenderAddress:
                          quoteResultFinal.allowanceResult?.allowanceTarget ??
                          '',
                        status: ESwapApproveTransactionStatus.PENDING,
                        kind: quoteResultFinal.kind ?? ESwapQuoteKind.SELL,
                        resetApproveIsMax: !!swapActionState.approveUnLimit,
                        txId: approval.txId,
                      },
                    };
                  });
                  updateExecutionState((prevSteps) => ({
                    ...prevSteps,
                    preSwapData: {
                      ...prevSteps.preSwapData,
                      reviewRequiresConfirmation: true,
                    },
                    steps: [
                      ...earlierApprovals.map((item) => ({
                        ...item,
                        status: ESwapStepStatus.SUCCESS,
                        txHash: submittedApprovals.find(
                          (submitted) =>
                            submitted.isResetApprove ===
                            Boolean(item.isResetApprove),
                        )?.txId,
                      })),
                      {
                        ...approvalStep,
                        status: ESwapStepStatus.PENDING,
                        txHash: approval.txId,
                        approvalTrackingRequestId: trackingId,
                      },
                      ...separateSteps.slice(approvalIndex + 1),
                    ],
                  }));
                } else {
                  if (signAndSendProgress.hasUncertainSend) {
                    updateExecutionState((prevSteps) =>
                      updateSwapReviewStep({
                        reviewState: prevSteps,
                        stepIndex: i,
                        partialStep: {
                          status: ESwapStepStatus.FAILED,
                          canRetry: false,
                          submitResultUnknown: true,
                          errorMessage: intl.formatMessage({
                            id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                          }),
                        },
                      }),
                    );
                    return;
                  }
                  updateExecutionState((prevSteps) =>
                    updateSwapReviewStep({
                      reviewState: prevSteps,
                      stepIndex: i,
                      partialStep: {
                        status: ESwapStepStatus.READY,
                        errorMessage: undefined,
                      },
                    }),
                  );
                }
                return;
              }
              // A result-unknown sponsored send never re-enters the separate
              // confirm page either: that would rebuild and resend the tx.
              if (
                signAndSendProgress.succeededCount >
                  signAndSendProgress.succeededApproveCount ||
                (signAndSendProgress.hasUncertainSend &&
                  !rejectedBeforeSubmission)
              ) {
                updateExecutionState((prevSteps) =>
                  updateSwapReviewStep({
                    reviewState: prevSteps,
                    stepIndex: i,
                    partialStep: {
                      status: ESwapStepStatus.FAILED,
                      canRetry: false,
                      submitResultUnknown: true,
                      errorMessage: intl.formatMessage({
                        id: isXmrSource
                          ? ETranslations.privacy_error_broadcast_unknown__msg
                          : ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                      }),
                    },
                  }),
                );
                return;
              }
              const shouldFallback =
                !isXmrSource &&
                !isSwapReviewSigningFailureBeforeBroadcast(error) &&
                !(
                  step.type === ESwapStepType.BATCH_APPROVE_SWAP &&
                  reviewGuard.execution.batchFeePayer
                ) &&
                !isGasAccountSubmitResultUnknownError(error) &&
                shouldFallbackSwapStep({
                  error,
                  stepType: step.type,
                  signAndSendProgress,
                });
              const oneKeyError = error as IOneKeyError;
              let errorMessage: string | undefined =
                oneKeyError?.message ?? 'Unknown error';
              if (shouldFallback) {
                errorMessage = undefined;
              }
              if (oneKeyError?.key === 'global.cancel') {
                errorMessage = intl.formatMessage({
                  id: ETranslations.limit_cancel_order_title,
                });
              }
              let fallbackSwapStepsValues: {
                steps: ISwapStep[];
                preSwapData: ISwapPreSwapData;
                quoteResult?: IFetchQuoteResult | undefined;
              } = {
                steps: reviewGuard.execution.state.steps,
                preSwapData: reviewGuard.execution.state.preSwapData,
                quoteResult: reviewGuard.execution.state.quoteResult,
              };
              if (shouldFallback) {
                let newSteps = [...fallbackSwapStepsValues.steps];
                if (
                  step.type === ESwapStepType.BATCH_APPROVE_SWAP &&
                  signAndSendProgress.succeededApproveCount > 0
                ) {
                  newSteps = markSubmittedSwapApprovalsCompleted({
                    steps: buildSeparateApproveAndSwapSteps(quoteResultFinal),
                    succeededApproveCount:
                      signAndSendProgress.succeededApproveCount,
                  });
                } else if (
                  step.type === ESwapStepType.BATCH_APPROVE_SWAP &&
                  reviewGuard.execution?.isQuoteValid &&
                  expiryTime !== undefined
                ) {
                  newSteps = buildSeparateApproveAndSwapSteps(quoteResultFinal);
                } else if (newSteps[i]) {
                  newSteps[i] = {
                    ...newSteps[i],
                    status: ESwapStepStatus.READY,
                  };
                }
                fallbackSwapStepsValues = {
                  steps: newSteps,
                  preSwapData: {
                    ...fallbackSwapStepsValues.preSwapData,
                    shouldFallback,
                  },
                  quoteResult: fallbackSwapStepsValues.quoteResult,
                };
              }
              const failedStepPatch = buildSwapStepFailurePatch({
                error,
                errorMessage,
                resultUnknownMessage: intl.formatMessage({
                  id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                }),
              });
              if (
                signAndSendProgress.succeededCount === 0 &&
                isSwapReviewSigningFailureBeforeBroadcast(error)
              ) {
                failedStepPatch.canRetry = true;
              }
              updateExecutionState((prevSteps) => {
                if (shouldFallback) {
                  return {
                    ...prevSteps,
                    steps: fallbackSwapStepsValues.steps,
                    preSwapData: fallbackSwapStepsValues.preSwapData,
                    quoteResult: fallbackSwapStepsValues.quoteResult,
                  };
                }
                const nextState = updateSwapReviewStep({
                  reviewState: prevSteps,
                  stepIndex: i,
                  partialStep: failedStepPatch,
                });
                if (nextState === prevSteps) {
                  return prevSteps;
                }
                return {
                  ...nextState,
                  preSwapData: {
                    ...nextState.preSwapData,
                    shouldFallback: false,
                  },
                };
              });
              if (
                shouldFallback &&
                !swapStepsValues?.preSwapData.shouldFallback
              ) {
                await preSwapStepsStart(
                  fallbackSwapStepsValues,
                  reviewGuard,
                  reviewAnalyticsContext,
                );
              } else if (
                accountUtils.isQrAccount({
                  accountId: fromAccountId ?? '',
                }) &&
                oneKeyError?.key !== 'global.cancel' &&
                reviewGuard.isCurrent()
              ) {
                void goBackQrCodeModal();
              }
              break;
            }
          }
        }
      }
    },
    [
      clearQuoteData,
      clearSubmittedRecipient,
      recipientDraft.address,
      store,
      goBackQrCodeModal,
      swapSteps.steps,
      swapSteps.preSwapData,
      swapSteps.quoteResult,
      updateSwapReviewState,
      approveTxNew,
      swapActionState.approveUnLimit,
      intl,
      setSwapSteps,
      setInAppNotificationAtom,
      marketSwapApprovalFlowId,
      fromUserAddress,
      fromAccountId,
      fromAccountNetworkId,
      toAccountId,
      toUserAddress,
      wrappedTx,
      reviewAnalyticsRef,
      buildTxNew,
      signMessage,
      batchApproveSwap,
      buildSeparateApproveAndSwapSteps,
    ],
  );

  return {
    captureTwapReviewInput,
    preSwapStepsStart,
    cancelLimitOrder,
    preSwapBeforeStepActions,
    rebuildSwapWithSlippage,
    beginGasAccountReviewSession,
    endGasAccountReviewSession,
    beginSwapReview,
    invalidateSwapReview,
    markCurrentGasAccountReviewSubmitted,
  };
}
