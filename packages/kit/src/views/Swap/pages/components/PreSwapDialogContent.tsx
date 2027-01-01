import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Divider,
  HeightTransition,
  Icon,
  Notice,
  NumberSizeableText,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useSwapLimitPriceMarketPriceAtom,
  useSwapLimitPriceUseRateAtom,
  useSwapStepNetFeeLevelAtom,
  useSwapStepsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  filterSwapHistoryPendingList,
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { ICustomPriorityFeeOverride } from '@onekeyhq/shared/src/utils/marketPresetFeeUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  ESwapNetworkFeeLevel,
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  IQuoteTip,
  ISwapPreSwapData,
  ISwapReviewQuoteValidity,
  ISwapStep,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapApproveTransactionStatus,
  ESwapLimitOrderStatus,
  ESwapSlippageSegmentKey,
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import PreSwapConfirmResult from '../../components/PreSwapConfirmResult';
import PreSwapInfoGroup, {
  type ISwapReviewNetworkFeeSelectValue,
  SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE,
} from '../../components/PreSwapInfoGroup';
import PreSwapStep from '../../components/PreSwapStep';
import { PreSwapTipInfo } from '../../components/PreSwapTipInfo';
import PreSwapTokenItem from '../../components/PreSwapTokenItem';
import {
  type ISwapReviewSlippageSaveScope,
  SwapReviewSlippageEditor,
} from '../../components/SwapReviewSlippageEditor';
import { useSwapReviewQuoteExpiry } from '../../hooks/useSwapReviewQuoteExpiry';
import { resolveQuoteShowTip } from '../../utils/quoteShowTipUtils';
import {
  getSwapDisplayAmount,
  hasScaledSwapLimitPair,
} from '../../utils/swapAmountUtils';
import { getSwapReviewOrderId } from '../../utils/swapReviewAnalytics';
import {
  ESwapReviewRebuildPhase,
  isSwapReviewConfirmBlocked,
  isSwapReviewRebuildInProgress,
} from '../../utils/swapReviewRebuildStateMachine';
import {
  type ISwapReviewState,
  NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
  canRefreshSwapReviewSteps,
  invalidateSwapReviewForSlippageChange,
  resolveSwapReviewResultStep,
  shouldShowSwapReviewToAmountSkeleton,
} from '../../utils/swapReviewState';
import { updateSwapSlippageSettings } from '../../utils/swapSlippageSettings';
import { reconcileSwapStepWithHistory } from '../../utils/swapStepHistory';
import { getSwapAnalyticsCategoryFromSwapType } from '../../utils/swapStockAnalytics';
import { buildSwapStockReviewDisplay } from '../../utils/swapStockReviewUtils';
import { getSwapExecutionTypeFromQuoteResult } from '../../utils/swapTypeUtils';

import { usePrivateReviewBackground } from './SwapReviewPrivacy';

import type { ISwapReviewRebuildOptions } from '../../hooks/useSwapReviewActions';
import type {
  ISwapReviewAnalytics,
  ISwapReviewPreparation,
} from '../../utils/swapReviewAnalytics';
import type { ISwapReviewRebuildState } from '../../utils/swapReviewRebuildStateMachine';

interface IPreSwapDialogContentProps {
  reviewAnalytics?: ISwapReviewAnalytics;
  analyticsCreateFrom?: string;
  analyticsInitialState?: ISwapReviewState;
  isNetworkFeeConfirmationPending?: () => boolean;
  onConfirm: (
    isQuoteValid?: ISwapReviewQuoteValidity,
    onCancelConfirmation?: () => void,
  ) => void;
  onDone: () => void;
  disableGlobalApproveSync?: boolean;
  preSwapBeforeStepActions: (
    data?: IFetchQuoteResult,
    currentFromToken?: ISwapToken,
    currentToToken?: ISwapToken,
    reviewPreparation?: ISwapReviewPreparation,
  ) => void | Promise<void>;
  preSwapStepsStart: (swapStepsValues?: {
    steps: ISwapStep[];
    preSwapData: ISwapPreSwapData;
    quoteResult?: IFetchQuoteResult;
    isQuoteValid?: ISwapReviewQuoteValidity;
  }) => void | Promise<void>;
  defaultNetworkFeeLevel?: ESwapNetworkFeeLevel;
  defaultCustomPriorityFee?: ICustomPriorityFeeOverride;
  showCustomNetworkFeeOption?: boolean;
  isSwapPro?: boolean;
  rebuildReviewWithSlippage?: (
    slippagePercentage: number,
    options?: ISwapReviewRebuildOptions,
  ) => Promise<void>;
  refreshReviewQuote?: () => Promise<void>;
  reviewRebuildState?: ISwapReviewRebuildState;
  resetUncommittedReviewRebuildError?: () => void;
  saveSlippageForFutureOrders?: (
    slippagePercentage: number,
  ) => Promise<void> | void;
  disableSaveSlippageForFutureOrders?: boolean;
}

const PreSwapDialogContent = ({
  reviewAnalytics,
  analyticsInitialState,
  analyticsCreateFrom = 'swapPage',
  onDone,
  onConfirm,
  isNetworkFeeConfirmationPending,
  disableGlobalApproveSync = false,
  preSwapBeforeStepActions,
  preSwapStepsStart,
  defaultNetworkFeeLevel,
  defaultCustomPriorityFee,
  showCustomNetworkFeeOption,
  isSwapPro,
  rebuildReviewWithSlippage,
  refreshReviewQuote,
  reviewRebuildState,
  resetUncommittedReviewRebuildError,
  saveSlippageForFutureOrders,
  disableSaveSlippageForFutureOrders,
}: IPreSwapDialogContentProps) => {
  const intl = useIntl();
  const { md } = useMedia();
  const [, setSettings] = useSettingsAtom();
  const [settingsPersist] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [slippageEditorOpen, setSlippageEditorOpen] = useState(false);
  const [slippageSavingScope, setSlippageSavingScope] = useState<
    ISwapReviewSlippageSaveScope | undefined
  >(undefined);
  const [isRefreshingQuote, setIsRefreshingQuote] = useState(false);
  const isRefreshingQuoteRef = useRef(false);
  const resumeQuoteRef = useRef<(() => void) | undefined>(undefined);
  const isMountedRef = useRef(true);
  const analyticsPreparationCount = useRef(0);
  const [analyticsPreparationRevision, setAnalyticsPreparationRevision] =
    useState(0);
  const [swapSteps, setSwapSteps] = useSwapStepsAtom();
  const [swapStepNetFeeLevel, setSwapStepNetFeeLevel] =
    useSwapStepNetFeeLevelAtom();
  const effectiveCustomPriorityFee =
    defaultCustomPriorityFee ?? swapStepNetFeeLevel.customPriorityFee;
  const effectiveNetworkFeeLevel =
    defaultNetworkFeeLevel ?? swapStepNetFeeLevel.networkFeeLevel;
  const customNetworkFeeOption = useMemo(() => {
    if (!showCustomNetworkFeeOption && !effectiveCustomPriorityFee) {
      return undefined;
    }

    return {
      label: intl.formatMessage({ id: ETranslations.transaction_custom }),
      networkFeeLevel: effectiveNetworkFeeLevel,
      customPriorityFee: effectiveCustomPriorityFee,
    };
  }, [
    effectiveCustomPriorityFee,
    effectiveNetworkFeeLevel,
    intl,
    showCustomNetworkFeeOption,
  ]);
  const [networkFeeSelectValue, setNetworkFeeSelectValue] =
    useState<ISwapReviewNetworkFeeSelectValue>(
      customNetworkFeeOption
        ? SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE
        : effectiveNetworkFeeLevel,
    );
  const customNetworkFeeOptionRef = useRef(customNetworkFeeOption);
  const customNetworkFeeOptionKey = useMemo(() => {
    if (!customNetworkFeeOption) {
      return undefined;
    }

    const customPriorityFee = customNetworkFeeOption.customPriorityFee;
    return [
      customNetworkFeeOption.label,
      customNetworkFeeOption.networkFeeLevel,
      customPriorityFee?.customValue ?? '',
      customPriorityFee?.customRange?.min ?? '',
      customPriorityFee?.customRange?.max ?? '',
    ].join('|');
  }, [customNetworkFeeOption]);
  const initializedCustomNetworkFeeOptionKeyRef = useRef(
    customNetworkFeeOptionKey,
  );
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    customNetworkFeeOptionRef.current = customNetworkFeeOption;

    if (!customNetworkFeeOptionKey) {
      if (networkFeeSelectValue === SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE) {
        setNetworkFeeSelectValue(swapStepNetFeeLevel.networkFeeLevel);
      }
      return;
    }

    if (
      initializedCustomNetworkFeeOptionKeyRef.current !==
      customNetworkFeeOptionKey
    ) {
      initializedCustomNetworkFeeOptionKeyRef.current =
        customNetworkFeeOptionKey;
      setNetworkFeeSelectValue(SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE);
    }
  }, [
    customNetworkFeeOption,
    customNetworkFeeOptionKey,
    networkFeeSelectValue,
    swapStepNetFeeLevel.networkFeeLevel,
  ]);
  const swapStepsRef = useRef(swapSteps);
  const latestApproveTxIdRef = useRef<
    | {
        txId: string;
        approvalRequestId?: string;
        quoteId?: string;
        expiryKey?: string;
      }
    | undefined
  >(undefined);
  const handledApproveStatusRef = useRef('');
  const approvalContinuationRef = useRef<
    | {
        quoteResult?: IFetchQuoteResult;
        expiryKey?: string;
        stepIndex: number;
        txHash?: string;
      }
    | undefined
  >(undefined);
  if (!isEqual(swapStepsRef.current, swapSteps)) {
    swapStepsRef.current = swapSteps;
  }
  const { preSwapData, quoteResult } = useMemo(() => {
    return {
      preSwapData: swapSteps.preSwapData,
      quoteResult: swapSteps.quoteResult,
    };
  }, [swapSteps]);
  const { fromAmount, toAmount } = useMemo(() => {
    return {
      fromAmount: preSwapData?.fromTokenAmount || '0',
      toAmount: preSwapData?.toTokenAmount || '0',
    };
  }, [preSwapData]);
  const stockReviewDisplay = useMemo(
    () =>
      buildSwapStockReviewDisplay({
        currencyMap,
        fromAmount,
        fromToken: preSwapData?.fromToken,
        targetCurrency: settingsPersist.currencyInfo.id,
        toAmount,
        toToken: preSwapData?.toToken,
      }),
    [
      currencyMap,
      fromAmount,
      preSwapData?.fromToken,
      preSwapData?.toToken,
      settingsPersist.currencyInfo.id,
      toAmount,
    ],
  );
  const [limitPriceUseRate] = useSwapLimitPriceUseRateAtom();
  const [limitPriceMarketPrice] = useSwapLimitPriceMarketPriceAtom();
  // A limit order whose rate the market already beats will likely fill
  // immediately at the market price — surface that before the user confirms.
  // Both rates are "toToken per fromToken", so a single comparison covers the
  // BUY and SELL directions; gate on the quote's own protocol (not UI state)
  // and require both rates to belong to the reviewed pair.
  const showMarketableFillTip = useMemo(() => {
    if (
      getSwapExecutionTypeFromQuoteResult(quoteResult) !==
      ESwapTabSwitchType.LIMIT
    ) {
      return false;
    }
    const userRate = new BigNumber(limitPriceUseRate?.rate ?? '0');
    const marketRate = new BigNumber(limitPriceMarketPrice?.rate ?? '0');
    if (
      !userRate.isFinite() ||
      !marketRate.isFinite() ||
      userRate.lte(0) ||
      marketRate.lte(0)
    ) {
      return false;
    }
    const pairMatched =
      equalTokenNoCaseSensitive({
        token1: limitPriceUseRate?.fromToken,
        token2: preSwapData?.fromToken,
      }) &&
      equalTokenNoCaseSensitive({
        token1: limitPriceUseRate?.toToken,
        token2: preSwapData?.toToken,
      }) &&
      equalTokenNoCaseSensitive({
        token1: limitPriceMarketPrice?.fromToken,
        token2: preSwapData?.fromToken,
      }) &&
      equalTokenNoCaseSensitive({
        token1: limitPriceMarketPrice?.toToken,
        token2: preSwapData?.toToken,
      });
    if (!pairMatched) {
      return false;
    }
    if (hasScaledSwapLimitPair(preSwapData?.fromToken, preSwapData?.toToken)) {
      const reviewPayDisplayAmount = getSwapDisplayAmount(
        preSwapData?.fromTokenAmount ?? '',
        preSwapData?.fromToken?.balanceMultiplier,
      );
      const reviewReceiveDisplayAmount = getSwapDisplayAmount(
        preSwapData?.toTokenAmount ?? '',
        preSwapData?.toToken?.balanceMultiplier,
      );
      return Boolean(
        reviewPayDisplayAmount &&
        reviewReceiveDisplayAmount &&
        new BigNumber(reviewReceiveDisplayAmount).lt(
          new BigNumber(reviewPayDisplayAmount).times(marketRate),
        ),
      );
    }
    return userRate.lt(marketRate);
  }, [
    quoteResult,
    limitPriceUseRate,
    limitPriceMarketPrice,
    preSwapData?.fromToken,
    preSwapData?.fromTokenAmount,
    preSwapData?.toToken,
    preSwapData?.toTokenAmount,
  ]);
  const { activeAccount } = useActiveAccount({ num: 0 });
  const isHwWallet = useMemo(
    () =>
      accountUtils.isHwWallet({
        walletId: activeAccount?.wallet?.id ?? '',
      }),
    [activeAccount?.wallet?.id],
  );
  const isExternalAccount = useMemo(
    () =>
      accountUtils.isExternalWallet({
        walletId: activeAccount?.wallet?.id ?? '',
      }),
    [activeAccount?.wallet?.id],
  );

  useEffect(() => {
    if (!isHwWallet || !activeAccount?.wallet?.id) {
      return;
    }

    void backgroundApiProxy.serviceHardware.preInitializeDeviceForSign({
      walletId: activeAccount.wallet.id,
    });
  }, [activeAccount?.wallet?.id, isHwWallet]);

  const [inAppNotificationAtom, setInAppNotificationAtom] =
    useInAppNotificationAtom();
  const inAppNotificationRef = useRef(inAppNotificationAtom);
  inAppNotificationRef.current = inAppNotificationAtom;

  const [showPreSwapTipInfo, setShowPreSwapTipInfo] = useState<
    IQuoteTip | undefined
  >(undefined);

  const validatedQuoteShowTip = useMemo(
    () =>
      resolveQuoteShowTip({
        quoteShowTip: quoteResult?.quoteShowTip,
        fromToken: preSwapData?.fromToken,
        toToken: preSwapData?.toToken,
        fromAmount,
        toAmount,
      }),
    [
      fromAmount,
      preSwapData?.fromToken,
      preSwapData?.toToken,
      quoteResult?.quoteShowTip,
      toAmount,
    ],
  );
  const isXmrSource = isXmrSwapNetwork(preSwapData.fromToken?.networkId);
  const needsXmrPreparation =
    isXmrSource && !preSwapData.swapBuildResultData?.xmrPrepared;
  const isPrimaryButtonDisabled = useMemo(
    () =>
      Boolean(
        preSwapData?.estimateNetworkFeeLoading ||
        preSwapData?.swapBuildLoading ||
        preSwapData?.stepBeforeActionsLoading ||
        preSwapData?.stepBeforeActionsError ||
        isRefreshingQuote ||
        needsXmrPreparation ||
        isSwapReviewConfirmBlocked(reviewRebuildState?.phase),
      ),
    [
      preSwapData?.estimateNetworkFeeLoading,
      preSwapData?.stepBeforeActionsError,
      preSwapData?.stepBeforeActionsLoading,
      preSwapData?.swapBuildLoading,
      isRefreshingQuote,
      needsXmrPreparation,
      reviewRebuildState?.phase,
    ],
  );
  const {
    expired: quoteExpired,
    checkExpired,
    confirmQuote,
    captureQuoteValidity,
  } = useSwapReviewQuoteExpiry({
    enabled: Boolean(refreshReviewQuote) || isXmrSource,
    quoteResult,
    expiryKey: preSwapData.reviewQuoteExpiryKey,
    absoluteDeadline: isXmrSource
      ? preSwapData.swapBuildResultData?.orderDeadline
      : undefined,
    expiredTime:
      preSwapData.swapBuildResultData?.swapInfo?.swapBuildResData.result
        ?.expiredTime ?? quoteResult?.expiredTime,
    ready: Boolean(
      swapSteps.steps[0]?.status === ESwapStepStatus.READY &&
      !isPrimaryButtonDisabled &&
      (!preSwapData.supportPreBuild ||
        !preSwapData.supportNetworkFeeLevel ||
        preSwapData.swapBuildResultData),
    ),
  });

  useEffect(() => {
    if (quoteExpired) {
      setShowPreSwapTipInfo(undefined);
    }
  }, [quoteExpired]);

  // Returning to review after a fee change resumes the original provider
  // deadline. A second confirmation must not extend the quote's lifetime.
  useEffect(() => {
    if (
      preSwapData.reviewRequiresConfirmation &&
      swapSteps.steps[0]?.type === ESwapStepType.BATCH_APPROVE_SWAP &&
      swapSteps.steps[0].status === ESwapStepStatus.READY
    ) {
      resumeQuoteRef.current?.();
      resumeQuoteRef.current = undefined;
    }
  }, [preSwapData.reviewRequiresConfirmation, swapSteps.steps]);

  const isQuoteValid = useCallback(() => !checkExpired(), [checkExpired]);

  useEffect(() => {
    const stepIndex = swapSteps.steps.findIndex(
      (step) =>
        step.type === ESwapStepType.APPROVE_TX &&
        step.status === ESwapStepStatus.PENDING &&
        step.approvalTrackingRequestId,
    );
    const step = swapSteps.steps[stepIndex];
    if (!step?.approvalTrackingRequestId) return;
    const isTracked = () => {
      const approval = inAppNotificationRef.current.swapApprovingTransaction;
      return (
        approval !== undefined &&
        approval.approvalRequestId === step.approvalTrackingRequestId &&
        approval.txId === step.txHash
      );
    };
    if (isTracked()) return;
    const expiryKey = swapSteps.preSwapData.reviewQuoteExpiryKey;
    const timer = setTimeout(() => {
      if (isTracked()) return;
      setSwapSteps((prev) => {
        const current = prev.steps[stepIndex];
        if (
          prev.preSwapData.reviewQuoteExpiryKey !== expiryKey ||
          current?.status !== ESwapStepStatus.PENDING ||
          current.approvalTrackingRequestId !==
            step.approvalTrackingRequestId ||
          current.txHash !== step.txHash
        )
          return prev;
        return {
          ...prev,
          steps: prev.steps.map((item, index) =>
            index === stepIndex
              ? {
                  ...item,
                  status: ESwapStepStatus.FAILED,
                  canRetry: false,
                  submitResultUnknown: true,
                  errorMessage: intl.formatMessage({
                    id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
                  }),
                }
              : item,
          ),
        };
      });
    }, 10_000);
    return () => clearTimeout(timer);
  }, [
    swapSteps.steps,
    swapSteps.preSwapData.reviewQuoteExpiryKey,
    inAppNotificationAtom.swapApprovingTransaction,
    intl,
    setSwapSteps,
  ]);

  const handleRefreshQuote = useCallback(async () => {
    if (
      !refreshReviewQuote ||
      isRefreshingQuoteRef.current ||
      slippageSavingScope ||
      isPrimaryButtonDisabled ||
      !canRefreshSwapReviewSteps(swapStepsRef.current.steps) ||
      !checkExpired()
    ) {
      return;
    }
    isRefreshingQuoteRef.current = true;
    setIsRefreshingQuote(true);
    try {
      await refreshReviewQuote();
    } catch (error) {
      if (isMountedRef.current) {
        errorToastUtils.toastIfError(error);
        errorToastUtils.showToastOfError(error);
      }
    } finally {
      isRefreshingQuoteRef.current = false;
      if (isMountedRef.current) {
        setIsRefreshingQuote(false);
      }
    }
  }, [
    checkExpired,
    isPrimaryButtonDisabled,
    refreshReviewQuote,
    slippageSavingScope,
  ]);

  const handleSlippageEditorOpenChange = useCallback(
    (open: boolean) => {
      if (
        !slippageSavingScope &&
        !isRefreshingQuoteRef.current &&
        !isSwapReviewRebuildInProgress(reviewRebuildState?.phase)
      ) {
        if (!open) {
          resetUncommittedReviewRebuildError?.();
        }
        setSlippageEditorOpen(open);
      }
    },
    [
      resetUncommittedReviewRebuildError,
      reviewRebuildState?.phase,
      slippageSavingScope,
    ],
  );
  const handleSaveSlippage = useCallback(
    async (scope: ISwapReviewSlippageSaveScope, slippagePercentage: number) => {
      if (
        !rebuildReviewWithSlippage ||
        slippageSavingScope ||
        isRefreshingQuoteRef.current
      ) {
        return;
      }

      setSlippageSavingScope(scope);
      let editorReleased = false;
      const releaseEditor = () => {
        if (editorReleased || !isMountedRef.current) {
          return;
        }
        editorReleased = true;
        setSlippageEditorOpen(false);
        setSlippageSavingScope(undefined);

        if (scope !== 'future') {
          return;
        }
        if (saveSlippageForFutureOrders) {
          void Promise.resolve(
            saveSlippageForFutureOrders(slippagePercentage),
          ).catch((error: unknown) => {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          });
        } else {
          updateSwapSlippageSettings({
            setSettings,
            mode: ESwapSlippageSegmentKey.CUSTOM,
            customValue: slippagePercentage,
          });
        }
      };
      try {
        await rebuildReviewWithSlippage(slippagePercentage, {
          onExecutionReady: releaseEditor,
        });
        releaseEditor();
      } catch (error) {
        errorToastUtils.toastIfError(error);
        errorToastUtils.showToastOfError(error);
      } finally {
        if (isMountedRef.current) {
          setSlippageSavingScope(undefined);
        }
      }
    },
    [
      rebuildReviewWithSlippage,
      saveSlippageForFutureOrders,
      setSettings,
      slippageSavingScope,
    ],
  );

  const handleConfirmPress = useCallback(() => {
    if (
      isNetworkFeeConfirmationPending?.() ||
      isRefreshingQuoteRef.current ||
      isPrimaryButtonDisabled ||
      !isQuoteValid()
    ) {
      return;
    }
    const resumeQuote = confirmQuote();
    if (!resumeQuote) return;
    reviewAnalytics?.confirm(
      quoteResult?.quoteId,
      getSwapReviewOrderId(preSwapData.swapBuildResultData?.swapInfo),
    );
    resumeQuoteRef.current = resumeQuote;
    if (validatedQuoteShowTip) {
      setShowPreSwapTipInfo(validatedQuoteShowTip);
    } else {
      if (refreshReviewQuote) {
        onConfirm(captureQuoteValidity(), resumeQuote);
      } else {
        onConfirm(undefined, resumeQuote);
      }
    }
  }, [
    isPrimaryButtonDisabled,
    isQuoteValid,
    isNetworkFeeConfirmationPending,
    onConfirm,
    validatedQuoteShowTip,
    reviewAnalytics,
    quoteResult?.quoteId,
    preSwapData.swapBuildResultData?.swapInfo,
    refreshReviewQuote,
    captureQuoteValidity,
    confirmQuote,
  ]);

  const tipOnConfirm = useCallback(() => {
    if (
      isRefreshingQuoteRef.current ||
      isPrimaryButtonDisabled ||
      !isQuoteValid()
    ) {
      resumeQuoteRef.current?.();
      resumeQuoteRef.current = undefined;
      setShowPreSwapTipInfo(undefined);
      return;
    }
    const resumeQuote = resumeQuoteRef.current;
    if (refreshReviewQuote) {
      onConfirm(captureQuoteValidity(), resumeQuote);
    } else {
      onConfirm(undefined, resumeQuote);
    }
    setShowPreSwapTipInfo(undefined);
  }, [
    isPrimaryButtonDisabled,
    isQuoteValid,
    onConfirm,
    refreshReviewQuote,
    captureQuoteValidity,
  ]);
  const tipOnCancel = useCallback(() => {
    resumeQuoteRef.current?.();
    resumeQuoteRef.current = undefined;
    setShowPreSwapTipInfo(undefined);
  }, []);
  const handleRetry = useCallback(() => {
    if (
      isRefreshingQuoteRef.current ||
      (refreshReviewQuote && !isQuoteValid())
    ) {
      return;
    }
    if (refreshReviewQuote) {
      onConfirm(captureQuoteValidity());
    } else {
      onConfirm();
    }
  }, [captureQuoteValidity, isQuoteValid, onConfirm, refreshReviewQuote]);
  useEffect(() => {
    if (disableGlobalApproveSync) {
      return;
    }

    const approveTransaction = inAppNotificationAtom.swapApprovingTransaction;
    if (approveTransaction?.txId) {
      latestApproveTxIdRef.current = {
        txId: approveTransaction.txId,
        approvalRequestId: approveTransaction.approvalRequestId,
        quoteId: approveTransaction.quoteId,
        expiryKey: swapStepsRef.current.preSwapData.reviewQuoteExpiryKey,
      };
    }

    if (
      approveTransaction &&
      approveTransaction.status !== ESwapApproveTransactionStatus.PENDING
    ) {
      const approveTxIdFromNotification = approveTransaction.txId ?? '';
      const previousApproval = latestApproveTxIdRef.current;
      const canReusePreviousTxId = Boolean(
        previousApproval &&
        ((approveTransaction.approvalRequestId &&
          previousApproval.approvalRequestId ===
            approveTransaction.approvalRequestId) ||
          (!approveTransaction.approvalRequestId &&
            !previousApproval.approvalRequestId &&
            approveTransaction.quoteId &&
            previousApproval.quoteId === approveTransaction.quoteId &&
            previousApproval.expiryKey ===
              swapStepsRef.current.preSwapData.reviewQuoteExpiryKey)),
      );
      const trackedApproveTxId =
        approveTxIdFromNotification ||
        (canReusePreviousTxId ? previousApproval?.txId : '') ||
        '';
      const isSameApproval = (current?: typeof approveTransaction) =>
        Boolean(
          current &&
          current.status === approveTransaction.status &&
          (current === approveTransaction ||
            (approveTransaction.approvalRequestId &&
              current.approvalRequestId ===
                approveTransaction.approvalRequestId) ||
            (approveTransaction.txId &&
              current.txId === approveTransaction.txId)),
        );
      const isResetApproveTransaction = approveTransaction.amount === '0';
      const isFallbackTrackedApproveTxId =
        !approveTxIdFromNotification && !!trackedApproveTxId;
      const approveStatusKey = `${approveTransaction.approvalRequestId ?? ''}:${trackedApproveTxId || 'no-tx'}:${
        isResetApproveTransaction ? 'reset' : 'approve'
      }:${approveTransaction.status}`;
      if (handledApproveStatusRef.current === approveStatusKey) {
        return;
      }
      handledApproveStatusRef.current = approveStatusKey;

      const approveStepStatus =
        approveTransaction.status === ESwapApproveTransactionStatus.SUCCESS
          ? ESwapStepStatus.SUCCESS
          : ESwapStepStatus.FAILED;

      const currentSwapSteps = swapStepsRef.current;
      const stepIndex = currentSwapSteps.steps.findIndex((step) => {
        if (
          step.approvalTrackingRequestId &&
          step.approvalTrackingRequestId !==
            approveTransaction.approvalRequestId
        ) {
          return false;
        }
        if (
          trackedApproveTxId &&
          step.txHash === trackedApproveTxId &&
          Boolean(step.isResetApprove) === isResetApproveTransaction
        ) {
          return (
            !isFallbackTrackedApproveTxId ||
            step.status === ESwapStepStatus.PENDING
          );
        }
        return (
          step.type === ESwapStepType.APPROVE_TX &&
          step.status === ESwapStepStatus.PENDING &&
          Boolean(step.isResetApprove) === isResetApproveTransaction &&
          (!step.txHash || step.txHash === trackedApproveTxId)
        );
      });

      if (stepIndex === -1) {
        setInAppNotificationAtom((prev) =>
          isSameApproval(prev.swapApprovingTransaction)
            ? { ...prev, swapApprovingTransaction: undefined }
            : prev,
        );
        return;
      }

      const updatedSteps: ISwapStep[] = [...currentSwapSteps.steps];
      const confirmedTxHash =
        approveTxIdFromNotification ||
        updatedSteps[stepIndex].txHash ||
        trackedApproveTxId ||
        undefined;
      const approvalResultUnknown =
        approveStepStatus === ESwapStepStatus.SUCCESS && !confirmedTxHash;
      updatedSteps[stepIndex] = {
        ...updatedSteps[stepIndex],
        status: approvalResultUnknown
          ? ESwapStepStatus.FAILED
          : approveStepStatus,
        txHash: confirmedTxHash,
        approvalConfirmedFailed:
          approveStepStatus === ESwapStepStatus.FAILED &&
          Boolean(confirmedTxHash),
        stepSubTitle: undefined,
        ...(approvalResultUnknown
          ? {
              canRetry: false,
              submitResultUnknown: true,
              errorMessage: intl.formatMessage({
                id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
              }),
            }
          : {}),
      };

      if (
        approveStepStatus === ESwapStepStatus.SUCCESS &&
        !approvalResultUnknown &&
        !currentSwapSteps.preSwapData.reviewRequiresConfirmation &&
        (!refreshReviewQuote || !checkExpired())
      ) {
        approvalContinuationRef.current = {
          quoteResult: currentSwapSteps.quoteResult,
          expiryKey: currentSwapSteps.preSwapData.reviewQuoteExpiryKey,
          stepIndex,
          txHash: updatedSteps[stepIndex].txHash,
        };
      }

      setSwapSteps((prevSteps) =>
        prevSteps.preSwapData.reviewQuoteExpiryKey ===
          currentSwapSteps.preSwapData.reviewQuoteExpiryKey &&
        isEqual(prevSteps.quoteResult, currentSwapSteps.quoteResult) &&
        isEqual(prevSteps.steps, currentSwapSteps.steps)
          ? { ...prevSteps, steps: updatedSteps }
          : prevSteps,
      );
      setInAppNotificationAtom((prev) =>
        isSameApproval(prev.swapApprovingTransaction)
          ? { ...prev, swapApprovingTransaction: undefined }
          : prev,
      );
    }
  }, [
    disableGlobalApproveSync,
    inAppNotificationAtom.swapApprovingTransaction,
    setSwapSteps,
    refreshReviewQuote,
    checkExpired,
    intl,
    setInAppNotificationAtom,
  ]);

  useEffect(() => {
    const pending = approvalContinuationRef.current;
    if (!pending) return;
    if (
      pending.expiryKey !== swapSteps.preSwapData.reviewQuoteExpiryKey ||
      !isEqual(pending.quoteResult, swapSteps.quoteResult)
    ) {
      approvalContinuationRef.current = undefined;
      return;
    }
    const step = swapSteps.steps[pending.stepIndex];
    if (step?.status === ESwapStepStatus.PENDING) return;
    approvalContinuationRef.current = undefined;
    if (
      !step ||
      step.status !== ESwapStepStatus.SUCCESS ||
      step.txHash !== pending.txHash ||
      !swapSteps.quoteResult ||
      (refreshReviewQuote && checkExpired())
    )
      return;
    void preSwapStepsStart({
      steps: swapSteps.steps,
      preSwapData: swapSteps.preSwapData,
      quoteResult: swapSteps.quoteResult,
      ...(refreshReviewQuote ? { isQuoteValid: captureQuoteValidity() } : {}),
    });
  }, [
    swapSteps,
    refreshReviewQuote,
    checkExpired,
    captureQuoteValidity,
    preSwapStepsStart,
  ]);

  useLayoutEffect(() => {
    const initialQuote = analyticsInitialState?.quoteResult ?? quoteResult;
    const initialData = analyticsInitialState?.preSwapData ?? preSwapData;
    reviewAnalytics?.open({
      quoteId: initialQuote?.quoteId,
      swapProvider: initialQuote?.info.provider ?? '',
      swapType: getSwapAnalyticsCategoryFromSwapType(
        getSwapExecutionTypeFromQuoteResult(initialQuote),
        isSwapPro,
      ),
      sourceChain: initialData.fromToken?.networkId ?? '',
      receivedChain: initialData.toToken?.networkId ?? '',
      sourceTokenSymbol: initialData.fromToken?.symbol ?? '',
      receivedTokenSymbol: initialData.toToken?.symbol ?? '',
      createFrom: analyticsCreateFrom,
      walletType: activeAccount?.wallet?.type ?? 'unknown',
      supportPreBuild: !!initialData.supportPreBuild,
      needApprove: !!initialQuote?.allowanceResult,
    });
  }, [
    reviewAnalytics,
    analyticsInitialState,
    quoteResult,
    preSwapData,
    analyticsCreateFrom,
    isSwapPro,
    activeAccount?.wallet?.type,
  ]);

  useLayoutEffect(() => {
    if (
      isXmrSource ||
      (swapStepsRef.current.preSwapData.supportNetworkFeeLevel &&
        swapStepsRef.current.preSwapData.supportPreBuild)
    ) {
      analyticsPreparationCount.current += 1;
      void Promise.resolve(
        preSwapBeforeStepActions(
          swapStepsRef.current.quoteResult,
          swapStepsRef.current.preSwapData.fromToken,
          swapStepsRef.current.preSwapData.toToken,
          reviewAnalytics?.beginPreparation(),
        ),
      ).finally(() => {
        analyticsPreparationCount.current -= 1;
        if (isMountedRef.current) {
          setAnalyticsPreparationRevision((value) => value + 1);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isXmrSource,
    swapStepNetFeeLevel.networkFeeLevel,
    swapStepNetFeeLevel.customPriorityFee?.customValue,
  ]);

  const handleSelectNetworkFeeLevel = useCallback(
    (value: ISwapReviewNetworkFeeSelectValue) => {
      if (value === SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE) {
        const customNetworkFeeOptionValue = customNetworkFeeOptionRef.current;
        if (!customNetworkFeeOptionValue) {
          return;
        }
        setNetworkFeeSelectValue(SWAP_REVIEW_CUSTOM_NETWORK_FEE_VALUE);
        setSwapStepNetFeeLevel({
          networkFeeLevel: customNetworkFeeOptionValue.networkFeeLevel,
          customPriorityFee: customNetworkFeeOptionValue.customPriorityFee,
        });
        return;
      }

      setNetworkFeeSelectValue(value);
      setSwapStepNetFeeLevel({
        networkFeeLevel: value,
      });
    },
    [setSwapStepNetFeeLevel],
  );

  const lastStep = useMemo(() => {
    return swapSteps.steps[swapSteps.steps.length - 1];
  }, [swapSteps]);

  useEffect(() => {
    if (lastStep?.txHash || lastStep?.orderId) {
      let findStepItem: ISwapTxHistory | IFetchLimitOrderRes | undefined;
      if (preSwapData?.swapType !== ESwapTabSwitchType.LIMIT) {
        findStepItem = filterSwapHistoryPendingList(
          inAppNotificationAtom.swapHistoryPendingList,
        ).find((item) =>
          item.txInfo.useOrderId
            ? item.txInfo.orderId === lastStep?.orderId
            : item.txInfo.txId === lastStep?.txHash,
        );
      } else {
        findStepItem = inAppNotificationAtom.swapLimitOrders.find(
          (item) => item.orderId === lastStep?.orderId,
        );
      }
      if (findStepItem && preSwapData?.swapType !== ESwapTabSwitchType.LIMIT) {
        setSwapSteps(
          (prevSteps: {
            steps: ISwapStep[];
            preSwapData: ISwapPreSwapData;
          }) => {
            const newSteps = [...prevSteps.steps];
            newSteps[newSteps.length - 1] = reconcileSwapStepWithHistory({
              step: newSteps[newSteps.length - 1],
              historyStatus: (findStepItem as ISwapTxHistory).status,
              txId: (findStepItem as ISwapTxHistory).txInfo.txId,
            });
            return {
              ...prevSteps,
              steps: newSteps,
            };
          },
        );
      } else if (
        findStepItem &&
        preSwapData?.swapType === ESwapTabSwitchType.LIMIT &&
        findStepItem.status !== ESwapLimitOrderStatus.OPEN &&
        findStepItem.status !== ESwapLimitOrderStatus.PRESIGNATURE_PENDING
      ) {
        let stepStatus = ESwapStepStatus.PENDING;
        if (
          findStepItem.status === ESwapLimitOrderStatus.FULFILLED ||
          findStepItem.status === ESwapLimitOrderStatus.PARTIALLY_FILLED
        ) {
          stepStatus = ESwapStepStatus.SUCCESS;
        } else if (
          findStepItem.status === ESwapLimitOrderStatus.CANCELLED ||
          findStepItem.status === ESwapLimitOrderStatus.EXPIRED
        ) {
          stepStatus = ESwapStepStatus.FAILED;
        }
        setSwapSteps(
          (prevSteps: {
            steps: ISwapStep[];
            preSwapData: ISwapPreSwapData;
          }) => {
            const newSteps = [...prevSteps.steps];
            newSteps[newSteps.length - 1] = {
              ...newSteps[newSteps.length - 1],
              status: stepStatus,
            };
            return {
              ...prevSteps,
              steps: newSteps,
            };
          },
        );
      }
    }
  }, [
    inAppNotificationAtom.swapHistoryPendingList,
    inAppNotificationAtom.swapLimitOrders,
    lastStep?.orderId,
    lastStep?.txHash,
    preSwapData?.swapType,
    setSwapSteps,
  ]);

  // A result-unknown sponsored send on any step ends this review (OK-64746):
  // the result page then reports that step even while later steps are READY.
  const { resultStep, showResultContent } = useMemo(
    () => resolveSwapReviewResultStep(swapSteps.steps),
    [swapSteps.steps],
  );
  const retryFailedApproval =
    resultStep?.type === ESwapStepType.APPROVE_TX &&
    resultStep.status === ESwapStepStatus.FAILED &&
    resultStep.canRetry &&
    !resultStep.submitResultUnknown &&
    resultStep !== swapSteps.steps[swapSteps.steps.length - 1];
  const canShowExpiredQuoteRefresh = Boolean(
    quoteExpired &&
    refreshReviewQuote &&
    canRefreshSwapReviewSteps(swapSteps.steps),
  );
  const canResumeAfterApproval = Boolean(
    preSwapData.reviewRequiresConfirmation &&
    canRefreshSwapReviewSteps(swapSteps.steps),
  );
  const supportSlippageRebuild = Boolean(
    rebuildReviewWithSlippage &&
    !isRefreshingQuote &&
    preSwapData?.swapBuildResultData?.swapInfo?.swapBuildResData
      .supportRebuildTx &&
    !preSwapData?.unSupportSlippage &&
    swapSteps.steps[0]?.status === ESwapStepStatus.READY &&
    !showResultContent,
  );
  const handleSetNativeBtcMinSlippage = useCallback(() => {
    if (supportSlippageRebuild) {
      void handleSaveSlippage('current', NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE);
      return;
    }

    setSwapSteps((prev) =>
      invalidateSwapReviewForSlippageChange({
        reviewState: prev,
        slippagePercentage: NATIVE_BTC_MIN_SLIPPAGE_PERCENTAGE,
      }),
    );
  }, [handleSaveSlippage, setSwapSteps, supportSlippageRebuild]);
  const showMobileSlippageEditor =
    platformEnv.isNative && supportSlippageRebuild && slippageEditorOpen;

  useEffect(() => {
    if (!swapSteps.steps.length) return;
    const loading =
      analyticsPreparationCount.current > 0 ||
      Boolean(
        preSwapData.estimateNetworkFeeLoading ||
        preSwapData.swapBuildLoading ||
        preSwapData.stepBeforeActionsLoading ||
        isSwapReviewRebuildInProgress(reviewRebuildState?.phase),
      );
    reviewAnalytics?.observe({
      ready:
        !loading &&
        !isPrimaryButtonDisabled &&
        swapSteps.steps[0]?.status === ESwapStepStatus.READY &&
        !showResultContent &&
        !showMobileSlippageEditor &&
        !showPreSwapTipInfo,
      error:
        !!preSwapData.stepBeforeActionsError ||
        reviewRebuildState?.phase === ESwapReviewRebuildPhase.Error,
      loading,
      fallback: !!preSwapData.shouldFallback,
      supportPreBuild: !!preSwapData.supportPreBuild,
      quoteId: quoteResult?.quoteId,
      orderId: getSwapReviewOrderId(preSwapData.swapBuildResultData?.swapInfo),
    });
  }, [
    analyticsPreparationRevision,
    reviewAnalytics,
    swapSteps.steps,
    preSwapData,
    quoteResult?.quoteId,
    isPrimaryButtonDisabled,
    showResultContent,
    showMobileSlippageEditor,
    showPreSwapTipInfo,
    reviewRebuildState?.phase,
  ]);

  const actionBtnTest = useMemo(() => {
    if (preSwapData?.isHWAndExBatchTransfer) {
      if (isHwWallet) {
        return intl.formatMessage({
          id: quoteResult?.allowanceResult?.shouldResetApprove
            ? ETranslations.swap_review_confirm_3_on_device
            : ETranslations.swap_review_confirm_2_on_device,
        });
      }
      if (isExternalAccount) {
        return intl.formatMessage({
          id: quoteResult?.allowanceResult?.shouldResetApprove
            ? ETranslations.swap_review_confirm_3_on_wallet
            : ETranslations.swap_review_confirm_2_on_wallet,
        });
      }
    }
    return intl.formatMessage({
      id: isHwWallet
        ? ETranslations.global_confirm_on_device
        : ETranslations.global_confirm,
    });
  }, [
    intl,
    isExternalAccount,
    isHwWallet,
    preSwapData?.isHWAndExBatchTransfer,
    quoteResult?.allowanceResult?.shouldResetApprove,
  ]);

  const visibleResult =
    showResultContent && !canShowExpiredQuoteRefresh ? resultStep : undefined;
  const privateReview = usePrivateReviewBackground(!showMobileSlippageEditor);

  if (showMobileSlippageEditor) {
    return (
      <>
        <Dialog.Header showExitButton={false}>
          <XStack
            testID="swap-review-slippage-back"
            alignItems="center"
            gap="$2"
            cursor="pointer"
            onPress={() => handleSlippageEditorOpenChange(false)}
          >
            <Icon name="ChevronLeftSmallOutline" size="$6" color="$icon" />
            <Dialog.Title>
              {intl.formatMessage({
                id: ETranslations.trade_silp_edit_slippage,
              })}
            </Dialog.Title>
          </XStack>
        </Dialog.Header>
        <HeightTransition initialHeight={355}>
          <Stack pt="$2">
            <SwapReviewSlippageEditor
              disableSaveSlippageForFutureOrders={
                disableSaveSlippageForFutureOrders
              }
              initialValue={preSwapData.slippage ?? 0}
              savingScope={slippageSavingScope}
              showTitle={false}
              onSave={handleSaveSlippage}
            />
          </Stack>
        </HeightTransition>
      </>
    );
  }

  const reviewTitle = intl.formatMessage({
    id: ETranslations.global_review_order,
  });
  return (
    <HeightTransition initialHeight={355}>
      <Dialog.Header title={reviewTitle} showExitButton={!slippageSavingScope}>
        {privateReview ? (
          <XStack
            alignItems="center"
            gap="$2"
            minHeight={
              isLiquidGlassAvailable() && !slippageSavingScope ? 38 : undefined
            }
          >
            <Stack
              accessible
              accessibilityRole="image"
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.trade_privacy_mode,
              })}
            >
              <Icon name="AnonymousHiddenOutline" size="$6" color="$icon" />
            </Stack>
            <Dialog.Title flexShrink={1}>{reviewTitle}</Dialog.Title>
          </XStack>
        ) : null}
      </Dialog.Header>
      {visibleResult ? (
        <PreSwapConfirmResult
          onConfirm={retryFailedApproval ? handleRetry : onDone}
          fromToken={preSwapData?.fromToken}
          supportUrl={quoteResult?.supportUrl}
          lastStep={visibleResult}
        />
      ) : (
        <YStack gap="$4">
          {/* You pay */}
          <YStack gap="$1">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.swap_review_you_pay,
              })}
            </SizableText>

            {/* From token item */}
            <PreSwapTokenItem
              token={preSwapData?.fromToken}
              amount={fromAmount}
              strictCurrencyConversion={
                preSwapData?.strictCurrencyConversion ||
                preSwapData?.swapType === ESwapTabSwitchType.STOCK
              }
            />
          </YStack>
          {/* You received */}
          <YStack gap="$1">
            <XStack alignItems="center" gap="$1">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.provider_sort_item_received,
                })}
              </SizableText>
              <Popover
                title={intl.formatMessage({
                  id: ETranslations.provider_sort_item_received,
                })}
                renderTrigger={
                  <Icon
                    cursor="pointer"
                    name="InfoCircleOutline"
                    size="$3.5"
                    color="$iconSubdued"
                  />
                }
                renderContent={() => {
                  return (
                    <Stack p="$4">
                      {quoteResult?.isFloating ? (
                        <SizableText size="$bodyMd">
                          {intl.formatMessage({
                            id: ETranslations.provider_route_changelly_float,
                          })}
                        </SizableText>
                      ) : (
                        <SizableText size="$bodyMd">
                          {intl.formatMessage({
                            id: ETranslations.provider_ios_popover_onekey_fee_content_sub,
                          })}
                        </SizableText>
                      )}
                    </Stack>
                  );
                }}
              />
            </XStack>

            {/* To token item */}
            <PreSwapTokenItem
              token={preSwapData?.toToken}
              amount={toAmount}
              strictCurrencyConversion={
                preSwapData?.strictCurrencyConversion ||
                preSwapData?.swapType === ESwapTabSwitchType.STOCK
              }
              loading={shouldShowSwapReviewToAmountSkeleton({
                swapBuildLoading: preSwapData.swapBuildLoading,
                toTokenAmount: preSwapData.toTokenAmount,
              })}
              isFloating={quoteResult?.isFloating}
              rateDifference={preSwapData.rateDifference}
            />
          </YStack>

          {stockReviewDisplay ? (
            <>
              <Divider testID="swap-stock-review-divider" />
              <YStack testID="swap-stock-review-info" gap="$3">
                <XStack
                  testID="swap-stock-review-estimated-shares"
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$3"
                >
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.market_est_shares,
                    })}
                  </SizableText>
                  <NumberSizeableText
                    size="$bodyMdMedium"
                    formatter="balance"
                    formatterOptions={{
                      tokenSymbol: stockReviewDisplay.underlyingSymbol,
                    }}
                  >
                    {stockReviewDisplay.estimatedShares}
                  </NumberSizeableText>
                </XStack>
              </YStack>
            </>
          ) : null}

          {showMarketableFillTip ? (
            <Notice
              type="warning"
              title={intl.formatMessage({
                id: ETranslations.limit_marketable_fill_tip,
              })}
            />
          ) : null}

          {stockReviewDisplay ? null : <Divider />}

          {swapSteps.steps.length > 0 &&
          (swapSteps.steps[0].status === ESwapStepStatus.READY ||
            canShowExpiredQuoteRefresh ||
            canResumeAfterApproval) ? (
            <YStack gap="$4">
              {/* Info items */}
              {showPreSwapTipInfo ? (
                <PreSwapTipInfo
                  quoteShowTip={showPreSwapTipInfo}
                  onConfirm={tipOnConfirm}
                  onCancel={tipOnCancel}
                  fromToken={preSwapData?.fromToken}
                  toToken={preSwapData?.toToken}
                  fromAmount={fromAmount}
                  toAmount={toAmount}
                />
              ) : (
                <>
                  <PreSwapInfoGroup
                    preSwapData={swapSteps.preSwapData}
                    onSetNativeBtcMinSlippage={handleSetNativeBtcMinSlippage}
                    nativeBtcMinSlippageSaving={
                      slippageSavingScope === 'current'
                    }
                    isSwapPro={isSwapPro}
                    onSelectNetworkFeeLevel={handleSelectNetworkFeeLevel}
                    customNetworkFeeOptionLabel={
                      customNetworkFeeOptionRef.current?.label
                    }
                    networkFeeSelectValue={networkFeeSelectValue}
                    slippageEditor={
                      supportSlippageRebuild
                        ? {
                            disableSaveSlippageForFutureOrders,
                            open: slippageEditorOpen,
                            savingScope: slippageSavingScope,
                            onOpenChange: handleSlippageEditorOpenChange,
                            onSave: handleSaveSlippage,
                          }
                        : undefined
                    }
                  />
                  {/* Primary button */}
                  <Button
                    testID="swap-btn"
                    variant="primary"
                    onPress={
                      quoteExpired ? handleRefreshQuote : handleConfirmPress
                    }
                    size={md ? 'large' : 'medium'}
                    loading={isRefreshingQuote}
                    disabled={
                      isPrimaryButtonDisabled ||
                      (isXmrSource && quoteExpired && !refreshReviewQuote)
                    }
                  >
                    {quoteExpired
                      ? intl.formatMessage({
                          id: ETranslations.swap_page_button_refresh_quotes,
                        })
                      : actionBtnTest}
                  </Button>
                </>
              )}
            </YStack>
          ) : (
            <PreSwapStep steps={swapSteps.steps} onRetry={handleRetry} />
          )}
        </YStack>
      )}
    </HeightTransition>
  );
};

export default PreSwapDialogContent;
