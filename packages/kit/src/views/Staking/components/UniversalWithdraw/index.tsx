import type { PropsWithChildren, ReactElement, ReactNode } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Keyboard } from 'react-native';
import { useDebouncedCallback } from 'use-debounce';

import {
  Button,
  Dialog,
  HeightTransition,
  IconButton,
  Notice,
  NoticeGroup,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import { calcPercentBalance } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import {
  fillLeadingZero,
  validateAmountInputForStaking,
} from '@onekeyhq/kit/src/utils/validateAmountInput';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import {
  EarnFeeShortReason,
  EarnWaysFundingValue,
  EarnWaysRow,
  resolveEarnFeeRowState,
  showsEarnFeeRow,
  useEarnFeeShortReason,
  useEarnFeeShortfall,
  useEarnWays,
} from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow';
import { useIsEarnWideDesktop } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { readFirstFrame } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { createEarnConfirmationTaskAdapter } from '@onekeyhq/kit/src/views/Earn/tasks/confirmationTaskAdapter';
import { createEarnWithdrawApprovalTask } from '@onekeyhq/kit/src/views/Earn/tasks/earnWithdrawApprovalTask';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { useEarnRiskWarningGate } from '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EApproveType,
  ECheckAmountActionType,
  EClaimType,
  EStakingActionType,
} from '@onekeyhq/shared/types/staking';
import type {
  ICheckAmountAlert,
  IEarnActionIcon,
  IEarnAmountUnit,
  IEarnCancelWithdrawalActionIcon,
  IEarnEstimateFeeResp,
  IEarnText,
  IEarnTokenInfo,
  IEarnTransactionTip,
  IEarnWithdrawType,
  IEarnWithdrawWay,
  IProtocolInfo,
  IStakeTransactionConfirmation,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { getUniversalWithdrawProtocolPlan } from '../../earnWithdrawTask/types';
import { useCommittedEarnScopeGuard } from '../../hooks/useCommittedEarnScopeGuard';
import { useEarnActionGuard } from '../../hooks/useEarnActionGuard';
import { usePendleLayoutState } from '../../hooks/usePendleLayoutState';
import { useQuoteRefresh } from '../../hooks/useQuoteRefresh';
import { useTrackTokenAllowance } from '../../hooks/useUtilsHooks';
import { useHandleWithdraw } from '../../pages/ProtocolDetails/useHandleActions';
import {
  EARN_EMPTIED_HOLD_MS,
  countDecimalPlaces,
  getTypedAmountValue,
  isInvalidAmount,
  readEarnCheckAmountResponse,
} from '../../utils/utils';
import { CalculationListItem } from '../CalculationList';
import { EarnFormFooter, useIsEarnActionInline } from '../EarnFormFooter';
import { EstimateNetworkFee } from '../EstimateNetworkFee';
import { useEarnFeeSponsored } from '../EstimateNetworkFee/useEarnFeeSponsored';
import {
  type IManagePageV2ReceiveInputConfig,
  ManagePageV2ReceiveInput,
} from '../ManagePageV2ReceiveInput';
import {
  ActionPopupContent,
  EarnActionIcon,
} from '../ProtocolDetails/EarnActionIcon';
import {
  EarnText,
  getCheckAmountAlertProps,
  resolveEarnAlertType,
} from '../ProtocolDetails/EarnText';
import { usePendleTransactionDetails } from '../ProtocolDetails/PendleSharedComponents';
import {
  calcPriceImpactInfo,
  showHighPriceImpactDialog,
} from '../showHighPriceImpactDialog';
import { EStakeProgressStep, StakeProgress } from '../StakeProgress';
import {
  StakingAmountInput,
  useOnBlurAmountValue,
} from '../StakingAmountInput';
import StakingFormWrapper from '../StakingFormWrapper';
import {
  EarnFormFold,
  EarnFormRow,
  EarnFormSummary,
  buildRewardNoteRows,
  buildRewardsOutcome,
} from '../UniversalStake/EarnFormSummary';

import {
  getCheckAmountRequestKey,
  isLatestCheckAmountRequest,
} from './checkAmountRequestUtils';
import { EARN_PHONE_SMALL_BUTTON_HIT_SLOP } from './phone/EarnWithdrawPhoneLayout';
import { useIsEarnPhoneWithdraw } from './phone/useIsEarnPhoneWithdraw';
import {
  getFreshWithdrawPathPreview,
  getWithdrawFormTips,
  getWithdrawPathPreviewKey,
  isLatestTransactionConfirmationRequest,
  selectCurrentTransactionConfirmation,
} from './transactionConfirmationRequestUtils';
import {
  buildWithdrawWaysOutKey,
  keepWithdrawWaysOutShape,
} from './warmWithdrawWaysOut';
import {
  canContinueWithdrawalAfterApproval,
  getWithdrawApproveAmount,
  getWithdrawEstimateStep,
} from './withdrawAmountUtils';
import { WithdrawFormLine, getCheckAmountAlertLine } from './WithdrawFormLine';
import {
  type IWithdrawPathBox,
  LegacyWithdrawPathCards,
  LegacyWithdrawPathCardsPlaceholder,
  WithdrawPathCards,
  WithdrawPathCardsPlaceholder,
  WithdrawPathClaim,
  getClaimTipButton,
} from './WithdrawPathCards';

import type {
  IUniversalWithdrawContext,
  IUniversalWithdrawPrepared,
} from '../../../Earn/protocols/withdrawProtocolRuntime';
import type { IEarnWithdrawApprovalIdentity } from '../../../Earn/tasks/earnWithdrawApprovalTask';
import type { IEarnWorkflowTaskStep } from '../../../Earn/tasks/earnWorkflowTaskState';
import type { IUniversalWithdrawWorkflowHandoff } from '../../earnWithdrawTask/types';
import type { IEarnActionGuard } from '../../hooks/useEarnActionGuard';
import type {
  IEarnOutcome,
  IEarnOutcomeValue,
} from '../UniversalStake/EarnFormSummary';
import type { IntlShape } from 'react-intl';

type IFooterActionOverride = {
  text: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

type IUniversalWithdrawProps = {
  accountAddress: string;
  balance: string;
  price: string;

  accountId?: string;
  networkId?: string;

  providerLogo?: string;
  providerName?: string;

  decimals?: number;

  initialAmount?: string;
  /** Stands in the amount box's place: a whole-stake withdrawal lists its stakes there (D397) */
  amountSlot?: ReactNode;
  preserveSubmittedAmount?: boolean;
  tokenImageUri?: string;
  tokenSymbol?: string;
  requestSymbol?: string;

  minAmount?: string;

  estimateFeeResp?: IEarnEstimateFeeResp;

  protocolVault?: string;

  identity?: string;

  isDisabled?: boolean;

  inputTitle?: string;
  offerSwitch?: ReactNode;
  actionLabel?: string;

  onConfirm?: ({
    amount,
    withdrawAll,
    signature,
    message,
    isTaskIntentCurrent,
    effectiveApy,
    useEthenaCooldown,
    resumeEthenaCooldownUnstake,
    onStepChange,
    onEthenaCooldownUnstakeReady,
    onEthenaCooldownUnstakeCompleted,
    withdrawType,
    isActionCurrent,
    isSendCurrent,
    isResultCurrent,
    taskAccountAddress,
    workflowHandoff,
    receiveAmount,
  }: {
    amount: string;
    withdrawAll: boolean;
    // Stakefish: signature and message for withdraw all
    signature?: string;
    message?: string;
    isTaskIntentCurrent?: () => boolean;
    effectiveApy?: string | number;
    // Pendle: Ethena cooldown path vs instant swap
    useEthenaCooldown?: boolean;
    resumeEthenaCooldownUnstake?: boolean;
    // Pendle Ethena: step change callback for multi-step progress
    onStepChange?: (step: number) => void;
    onEthenaCooldownUnstakeReady?: () => void;
    onEthenaCooldownUnstakeCompleted?: () => void;
    withdrawType?: IEarnWithdrawType;
    isActionCurrent?: () => boolean;
    isSendCurrent?: () => boolean;
    isResultCurrent?: () => boolean;
    taskAccountAddress?: string;
    workflowHandoff?: IUniversalWithdrawWorkflowHandoff;
    // The selected way's You receive, net of its fee (WD-08); absent for
    // swaps and cancellations
    receiveAmount?: string;
    // Resolves false when the flow never started (risk disclaimer rejected), so
    // the form keeps the amount the user typed. Deliberately not
    // `boolean | void`: a caller that forgets to return the hook's result would
    // silently reset the form, which is how this shipped half-wired once.
  }) => Promise<boolean>;
  beforeFooter?: ReactElement | null;
  actionGuard?: IEarnActionGuard;
  footerActionOverride?: IFooterActionOverride;
  showApyDetail?: boolean;
  isInModalContext?: boolean;
  receiveInputConfig?: IManagePageV2ReceiveInputConfig;
  transactionInputTokenAddress?: string;
  transactionOutputTokenAddress?: string;
  isQuoteExpired?: boolean;
  onQuoteReset?: () => void;
  refreshKey?: number;
  onQuoteRefreshingChange?: (loading: boolean) => void;
  approveTarget?: {
    accountId: string;
    networkId: string;
    spenderAddress: string;
    token?: IToken;
  };
  currentAllowance?: string;
  approveType?: EApproveType;
  pendleSlippage?: number;
  initialWithdrawType?: IEarnWithdrawType;
  receiptTokenRate?: string;
  amountUnit?: IEarnAmountUnit;
  withdrawalSafetyPolicy?: 'confirm-and-revalidate';
  maxWithdrawAmountMode?: 'fixed';
  withdrawAssetsReady?: boolean;
  withdrawAssetsStatus?: 'error' | 'empty' | 'ready';
  onRetryWithdrawAssets?: () => void;
  showSingleWithdrawPath?: boolean;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
};

// A way's wait before an amount (B17). Interim until
// earn_withdraw_way_claimable_in_days__desc ('Claimable in ~{number} day(s)')
// lands
function getWithdrawWayWaitText(
  intl: IntlShape,
  waitSeconds?: number,
  // A single way's row reads as the longest wait, 'Up to 2 days'
  { upTo = false }: { upTo?: boolean } = {},
) {
  if (waitSeconds === undefined || !Number.isFinite(waitSeconds)) {
    return undefined;
  }
  if (waitSeconds <= 0) return undefined;
  if (waitSeconds >= 86_400) {
    return intl.formatMessage(
      {
        id: upTo
          ? ETranslations.earn_up_to_number_days
          : ETranslations.earn_number_days,
      },
      { number: Math.ceil(waitSeconds / 86_400) },
    );
  }
  if (waitSeconds >= 3600) {
    return intl.formatMessage(
      { id: ETranslations.earn_number_hours },
      { number: Math.ceil(waitSeconds / 3600) },
    );
  }
  return intl.formatMessage(
    { id: ETranslations.earn_number_minutes },
    { number: Math.ceil(waitSeconds / 60) },
  );
}

// A way's fee before an amount (B17): none, or the rate it takes. Interim
// until earn_withdraw_way_no_fee__desc ('No withdrawal fee') and
// earn_withdraw_way_fee_rate__desc ('{rate} fee') land: '0 Fee', or the bare
// rate
function getWithdrawWayFeeText(
  intl: IntlShape,
  feeRate?: string,
): IEarnText | undefined {
  if (feeRate === undefined) return undefined;
  const rate = new BigNumber(feeRate);
  if (!rate.isFinite() || rate.isNegative()) return undefined;
  if (rate.isZero()) {
    return {
      text: intl.formatMessage({ id: ETranslations.perp_0_fee }),
      color: '$textSuccess',
    };
  }
  return {
    text: `${rate.times(100).decimalPlaces(2).toFixed()}%`,
    color: '$textCritical',
  };
}

export function UniversalWithdraw({
  accountAddress,
  balance,
  price: inputPrice,
  accountId,
  networkId,
  tokenImageUri,
  tokenSymbol,
  requestSymbol,
  providerName,
  initialAmount,
  amountSlot,
  preserveSubmittedAmount,
  minAmount = '0',
  decimals,
  protocolVault,
  identity,
  isDisabled,
  inputTitle,
  offerSwitch,
  actionLabel,

  onConfirm,
  beforeFooter,
  actionGuard,
  footerActionOverride,
  showApyDetail = false,
  isInModalContext = false,
  receiveInputConfig,
  transactionInputTokenAddress,
  transactionOutputTokenAddress,
  isQuoteExpired,
  onQuoteReset,
  refreshKey,
  onQuoteRefreshingChange,
  approveTarget,
  currentAllowance,
  approveType = EApproveType.Legacy,
  pendleSlippage,
  initialWithdrawType,
  receiptTokenRate,
  amountUnit,
  withdrawalSafetyPolicy,
  maxWithdrawAmountMode,
  withdrawAssetsReady,
  withdrawAssetsStatus,
  onRetryWithdrawAssets,
  showSingleWithdrawPath,
  protocolInfo,
  tokenInfo,
}: PropsWithChildren<IUniversalWithdrawProps>) {
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const pendleSellTitlesQuote = useMemo<IStakeTransactionConfirmation>(
    () => ({
      rewards: copy.pendleSellRowTitles.map((title) => ({
        title: { text: title },
        description: { text: '–' },
      })),
      transactionDetails: {
        type: 'view',
        data: {
          transactionDetails: copy.pendleSellDetailTitles.map((title) => ({
            title: { text: title },
            description: { text: '–' },
          })),
        },
      },
      tip: { type: 'info', text: { text: copy.pendleSellNote } },
    }),
    [copy],
  );
  const navigation = useAppNavigation();
  const isEarnDesktopDesign = useIsEarnWideDesktop();
  // The phone design's withdraw sheet, once Phase 2 ships (P251-P270)
  const isPhoneWithdraw = useIsEarnPhoneWithdraw();
  const usesWithdrawRedesign = isEarnDesktopDesign || isPhoneWithdraw;
  const smallButtonHitSlop = isPhoneWithdraw
    ? EARN_PHONE_SMALL_BUTTON_HIT_SLOP
    : undefined;
  const handleWithdrawAction = useHandleWithdraw(
    JSON.stringify([
      accountId,
      accountAddress,
      networkId,
      providerName,
      protocolVault,
    ]),
  );
  const { handleOpenWebSite } = useBrowserAction().current;
  const withdrawInputToken =
    amountUnit === 'shares'
      ? undefined
      : protocolInfo?.withdrawApprove?.inputToken;
  const inputSymbol = withdrawInputToken?.symbol ?? tokenSymbol;
  const tokenPrice = withdrawInputToken?.price ?? inputPrice;
  const price = Number(tokenPrice) > 0 ? tokenPrice : '0';
  const [loading, setLoading] = useState<boolean>(false);
  const withdrawAllRef = useRef(false);
  const [isMaxSelected, setIsMaxSelected] = useState(false);
  const shouldUseLiveBalanceForMax = maxWithdrawAmountMode !== 'fixed';
  const isCancelWithdrawal = initialWithdrawType === 'cancel';
  const requiresConfirmedWithdrawal = Boolean(withdrawalSafetyPolicy);
  const earnProtocol = useMemo(
    () => getEarnProtocol(providerName ?? ''),
    [providerName],
  );
  const areWithdrawAssetsReady =
    isCancelWithdrawal ||
    amountUnit !== 'shares' ||
    (!!withdrawAssetsReady &&
      !!transactionInputTokenAddress &&
      transactionInputTokenAddress.toLowerCase() ===
        earnProtocol.getWithdrawShareAddress(protocolInfo)?.toLowerCase());
  const [typedAmountValue, setAmountValue] = useState(
    isCancelWithdrawal ? '0' : (initialAmount ?? ''),
  );
  const amountValue = getTypedAmountValue(typedAmountValue);
  const remainingLessThanMinAmountWarning = useMemo<boolean>(() => {
    const minimum = new BigNumber(minAmount);
    const amount = new BigNumber(amountValue);
    const available = new BigNumber(balance);
    const remaining = available.minus(amount);
    return (
      minimum.isFinite() &&
      minimum.gt(0) &&
      amount.isFinite() &&
      amount.gte(minimum) &&
      available.isFinite() &&
      remaining.gt(0) &&
      remaining.lt(minimum)
    );
  }, [minAmount, amountValue, balance]);
  // USDai quotes read the exact shares, even when the build uses withdrawAll.
  // Keep the typed amount so a balance change can undo the full redemption.
  const isVaultShareWithdrawal =
    earnUtils.isUSDaiProvider({ providerName: providerName ?? '' }) &&
    amountUnit === 'shares' &&
    !isCancelWithdrawal &&
    earnProtocol.getWithdrawShareSource() === 'vault';
  const redeemAllShares =
    isVaultShareWithdrawal &&
    areWithdrawAssetsReady &&
    shouldUseLiveBalanceForMax &&
    remainingLessThanMinAmountWarning;
  const isWithdrawAll = isMaxSelected || redeemAllShares;
  const [isEmptyHold, setIsEmptyHold] = useState(false);
  useEffect(() => {
    if (!isEmptyHold) return undefined;
    const timer = setTimeout(() => setIsEmptyHold(false), EARN_EMPTIED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [isEmptyHold, typedAmountValue]);
  const amountForRequest = useMemo(() => {
    if (redeemAllShares) {
      return new BigNumber(balance).toFixed();
    }
    if (maxWithdrawAmountMode !== 'fixed' || isInvalidAmount(amountValue)) {
      return amountValue;
    }
    const amount = new BigNumber(amountValue);
    return amount.isFinite() ? amount.toFixed() : amountValue;
  }, [amountValue, balance, maxWithdrawAmountMode, redeemAllShares]);
  const [selectedWithdrawPathIndex, setSelectedWithdrawPathIndex] = useState(0);
  const [claimRefreshKey, setClaimRefreshKey] = useState(0);
  const [awaitingClaimRefreshKey, setAwaitingClaimRefreshKey] =
    useState<number>();
  const pendingClaimsRef = useRef(
    new Map<
      string,
      {
        scope: string;
        txid: string;
        controller: AbortController;
      }
    >(),
  );
  const [, setPendingClaimsRevision] = useState(0);
  useEffect(
    () => () => {
      pendingClaimsRef.current.forEach((entry) => entry.controller.abort());
      pendingClaimsRef.current.clear();
    },
    [],
  );
  // Tracks the withdraw type the user explicitly picked in the path selector.
  // Default selection always prefers the first enabled option (instant); this
  // ref lets an explicit manual choice (e.g. queued in the overlap range) win,
  // but only while a box of that type is still enabled.
  const manualWithdrawTypeRef = useRef<IEarnWithdrawType | undefined>(
    undefined,
  );
  const [withdrawProgressStep, setWithdrawProgressStep] = useState(
    EStakeProgressStep.approve,
  );
  // Keep the host page from re-entering the pre-approve state mid flow.
  const [ignoreAllowanceCheck, setIgnoreAllowanceCheck] = useState(false);
  const [pendingEthenaCooldownUnstake, setPendingEthenaCooldownUnstake] =
    useState(false);
  const ethenaCooldownCompletedRef = useRef(false);
  const [transactionConfirmationSnapshot, setTransactionConfirmation] =
    useState<IStakeTransactionConfirmation | undefined>();
  const [resolvedTransactionConfirmationRequestKey, setResolvedRequestKey] =
    useState<string>();
  const [resolvedQuoteScope, setResolvedQuoteScope] = useState<string>();
  const checkAmountRequestIdRef = useRef(0);
  const checkAmountRequestKeyRef = useRef('');
  const transactionConfirmationRequestIdRef = useRef(0);
  const transactionConfirmationRequestKeyRef = useRef('');

  const {
    allowNonQueuedApproval,
    requireCurrentQuoteAfterApproval,
    enableQuoteRefresh,
    confirmPriceImpact: requiresPriceImpactConfirmation,
    action: withdrawalAction,
    transactionLayout,
  } = useMemo(() => earnProtocol.getWithdrawUiPolicy(), [earnProtocol]);
  const { skipEstimate: skipWithdrawFeeEstimate, includeTransactionIdentity } =
    useMemo(() => earnProtocol.getWithdrawFeePolicy(), [earnProtocol]);
  const isProtocolExecutedWithdraw = useMemo(
    () =>
      earnUtils.isProtocolExecutedWithdraw({
        providerName: providerName ?? '',
      }),
    [providerName],
  );
  const requiresEarnWithdrawPath = useMemo(
    () =>
      requiresConfirmedWithdrawal ||
      earnUtils.requiresEarnWithdrawPath({
        providerName: providerName ?? '',
      }),
    [requiresConfirmedWithdrawal, providerName],
  );
  const shouldSendProtocolVault = useMemo(
    () =>
      earnUtils.shouldSendEarnProtocolVault({
        providerName: providerName ?? '',
      }),
    [providerName],
  );

  const withdrawPathConfirmBoxes = useMemo(() => {
    return (
      transactionConfirmationSnapshot?.withdrawPath?.data?.confirmBoxes ?? []
    );
  }, [transactionConfirmationSnapshot?.withdrawPath?.data?.confirmBoxes]);

  const effectiveSelectedWithdrawPathIndex = useMemo(() => {
    if (withdrawPathConfirmBoxes.length <= 1) return 0;
    // Respect an explicit manual choice as long as a box of that withdraw type
    // is still enabled (keeps the selector meaningful, e.g. a user opting into
    // the queued path in the instant/queued overlap range).
    const manualType = manualWithdrawTypeRef.current;
    if (manualType) {
      const manualIndex = withdrawPathConfirmBoxes.findIndex(
        (box) => box.withdrawType === manualType && !box.disabled,
      );
      if (manualIndex >= 0) return manualIndex;
    }
    // Default: always prefer the first available option. Instant is index 0, so
    // instant wins whenever it is enabled (even when both are selectable);
    // queued is only auto-selected when instant is unavailable. Fall back to a
    // clamped index only if every option is disabled (to still show its tip).
    const firstEnabledIndex = withdrawPathConfirmBoxes.findIndex(
      (box) => !box.disabled,
    );
    if (firstEnabledIndex >= 0) return firstEnabledIndex;
    return Math.min(
      Math.max(selectedWithdrawPathIndex, 0),
      withdrawPathConfirmBoxes.length - 1,
    );
  }, [selectedWithdrawPathIndex, withdrawPathConfirmBoxes]);
  const shouldUseEthenaCooldown = earnProtocol.shouldUseEthenaCooldown({
    networkId,
    pathCount: withdrawPathConfirmBoxes.length,
    selectedPathIndex: effectiveSelectedWithdrawPathIndex,
  });

  useEffect(() => {
    if (selectedWithdrawPathIndex !== effectiveSelectedWithdrawPathIndex) {
      setSelectedWithdrawPathIndex(effectiveSelectedWithdrawPathIndex);
    }
  }, [effectiveSelectedWithdrawPathIndex, selectedWithdrawPathIndex]);

  const selectedWithdrawPath = useMemo(() => {
    if (!withdrawPathConfirmBoxes.length) return undefined;
    return (
      withdrawPathConfirmBoxes[effectiveSelectedWithdrawPathIndex] ??
      withdrawPathConfirmBoxes[0]
    );
  }, [withdrawPathConfirmBoxes, effectiveSelectedWithdrawPathIndex]);

  const selectedWithdrawType = useMemo<IEarnWithdrawType | undefined>(() => {
    if (isCancelWithdrawal) return 'cancel';
    return selectedWithdrawPath?.withdrawType;
  }, [isCancelWithdrawal, selectedWithdrawPath?.withdrawType]);

  const transactionConfirmationRequestParams = useMemo(
    () => ({
      accountId,
      accountAddress,
      actionSymbol: requestSymbol || tokenSymbol || '',
      amount: amountForRequest,
      amountUnit,
      areWithdrawAssetsReady,
      claimRefreshKey,
      identity,
      inputTokenAddress: transactionInputTokenAddress,
      isDisabled,
      networkId: networkId || '',
      outputTokenAddress: transactionOutputTokenAddress,
      provider: providerName || '',
      slippage: pendleSlippage,
      vault: shouldSendProtocolVault ? protocolVault || '' : '',
      withdrawType: selectedWithdrawType,
    }),
    [
      accountId,
      accountAddress,
      amountForRequest,
      amountUnit,
      areWithdrawAssetsReady,
      claimRefreshKey,
      identity,
      isDisabled,
      networkId,
      pendleSlippage,
      protocolVault,
      providerName,
      requestSymbol,
      selectedWithdrawType,
      shouldSendProtocolVault,
      tokenSymbol,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
    ],
  );
  const transactionConfirmationRequestKey = getWithdrawPathPreviewKey(
    transactionConfirmationRequestParams,
    selectedWithdrawType,
  );
  useLayoutEffect(() => {
    transactionConfirmationRequestKeyRef.current =
      transactionConfirmationRequestKey;
  }, [transactionConfirmationRequestKey]);

  const isEtherFiShareWithdrawal =
    amountUnit === 'shares' &&
    earnUtils.isEtherFiProvider({ providerName: providerName ?? '' });
  const quoteScope = JSON.stringify([
    accountId,
    accountAddress,
    networkId,
    providerName,
    requestSymbol || tokenSymbol || '',
    protocolVault,
    identity,
    transactionInputTokenAddress,
  ]);
  const [quoteSettlement, setQuoteSettlement] = useState<{
    key: string;
    status: 'pending' | 'succeeded' | 'failed';
  }>({ key: transactionConfirmationRequestKey, status: 'pending' });
  if (quoteSettlement.key !== transactionConfirmationRequestKey) {
    setQuoteSettlement({
      key: transactionConfirmationRequestKey,
      status: 'pending',
    });
  }
  const requiresSettledShareQuote =
    isEtherFiShareWithdrawal || isVaultShareWithdrawal;
  const isTransactionConfirmationCurrent =
    resolvedTransactionConfirmationRequestKey ===
      transactionConfirmationRequestKey &&
    (!requiresSettledShareQuote ||
      (quoteSettlement.key === transactionConfirmationRequestKey &&
        quoteSettlement.status === 'succeeded'));
  // Preserve the last response only to retain the selected path while loading.
  // Stale data is never rendered or submitted for providers that require it.
  const transactionConfirmation = selectCurrentTransactionConfirmation({
    snapshot: transactionConfirmationSnapshot,
    currentRequestKey: transactionConfirmationRequestKey,
    resolvedRequestKey:
      requiresSettledShareQuote && !isTransactionConfirmationCurrent
        ? undefined
        : resolvedTransactionConfirmationRequestKey,
    requiresCurrentRequest: requiresEarnWithdrawPath,
  });

  // The current answer's tips: what their buttons act on, and what the
  // legacy layout's notices show. The redesign's lines read the answer on
  // screen (shownTips)
  const { formTip: formTransactionTip, inlinePathTip } = getWithdrawFormTips(
    transactionConfirmation,
    effectiveSelectedWithdrawPathIndex,
  );

  const isQueuedWithdraw = selectedWithdrawType === 'queued';

  // A disabled footer override (vault details missing or failed, a protocol
  // switch) holds Cancel withdrawal and Claim with the footer, as they send
  // transactions too. An enabled one, such as Connect Wallet, holds nothing.
  const isActionLocked = Boolean(footerActionOverride?.disabled);
  const [approving, setApproving] = useState(false);
  const isTransacting = approving || loading;
  const earnAccountId = protocolInfo?.earnAccount?.accountId;
  // Cancel withdrawal sends a transaction of its own, so in a path row or a
  // notice it is held alike: by the server, the form, the lock, a withdrawal
  // or approval in flight, or no earn account to send it from
  const isCancelWithdrawalHeld = useCallback(
    (button: IEarnCancelWithdrawalActionIcon) =>
      Boolean(button.disabled) ||
      Boolean(isDisabled) ||
      isActionLocked ||
      isTransacting ||
      !earnAccountId,
    [earnAccountId, isActionLocked, isDisabled, isTransacting],
  );

  const handleTipAction = useCallback(
    async (tip?: IEarnTransactionTip) => {
      const button = tip?.button ?? formTransactionTip?.button;
      if (
        button?.type !== EStakingActionType.CancelWithdrawal ||
        isCancelWithdrawalHeld(button) ||
        !protocolInfo?.earnAccount?.accountId
      ) {
        return;
      }
      await handleWithdrawAction({
        withdrawType: EStakingActionType.CancelWithdrawal,
        protocolInfo,
        tokenInfo,
        accountId: protocolInfo.earnAccount.accountId,
        networkId: protocolInfo.networkId,
        symbol: protocolInfo.symbol,
        provider: protocolInfo.provider,
      });
    },
    [
      formTransactionTip?.button,
      handleWithdrawAction,
      isCancelWithdrawalHeld,
      protocolInfo,
      tokenInfo,
    ],
  );

  // Open the explainer dialog for a `popup` tip button (e.g. Spark's "Detail"
  // on the liquidity-request info banner → "Why is a liquidity request
  // required?"). Content is fully server-driven via the popup button's data.
  const handleShowTipPopup = useCallback((button?: IEarnActionIcon) => {
    if (button?.type !== 'popup') {
      return;
    }
    Dialog.show({
      title: button.data.title?.text ?? button.text?.text ?? '',
      renderContent: (
        <ActionPopupContent
          bulletList={button.data.bulletList}
          items={button.data.items}
          panel={button.data.panel}
          description={button.data.description}
          // Dialog's Content already applies px="$5" pb="$5"; drop the
          // component's own horizontal + bottom padding to avoid doubling
          // (align body with the dialog title, no extra bottom gap). Keep the
          // top padding for a comfortable title-to-body gap.
          containerProps={{ px: '$0', pb: '$0' }}
        />
      ),
      showFooter: false,
    });
  }, []);

  // A tip's own action, as a small button on its row or line: Cancel
  // withdrawal keeps its handler and is held alike everywhere; a popup button
  // opens the explainer dialog. Any other button, or none, adds nothing
  const renderTipAction = useCallback(
    (
      tip: IEarnTransactionTip | undefined,
      testID: string,
      options?: { isHeld?: boolean },
    ) => {
      const button = tip?.button;
      if (button?.type === EStakingActionType.CancelWithdrawal) {
        return (
          <Button
            testID={testID}
            size="small"
            variant="tertiary"
            hitSlop={smallButtonHitSlop}
            disabled={
              Boolean(options?.isHeld) || isCancelWithdrawalHeld(button)
            }
            onPress={() => {
              void handleTipAction(tip);
            }}
          >
            {button.text?.text ?? ''}
          </Button>
        );
      }
      if (button?.type === 'popup' && button.text?.text) {
        return (
          <Button
            testID={testID}
            size="small"
            variant="tertiary"
            hitSlop={smallButtonHitSlop}
            onPress={() => handleShowTipPopup(button)}
          >
            {button.text.text}
          </Button>
        );
      }
      return null;
    },
    [
      handleTipAction,
      handleShowTipPopup,
      isCancelWithdrawalHeld,
      smallButtonHitSlop,
    ],
  );

  const buildTipAlertAction = useCallback(
    (tip?: IEarnTransactionTip) => {
      const button = tip?.button;
      if (!button) {
        return undefined;
      }
      if (button.type === EStakingActionType.CancelWithdrawal) {
        return {
          primary: button.text?.text ?? '',
          isPrimaryDisabled: isCancelWithdrawalHeld(button),
          onPrimaryPress: () => {
            void handleTipAction(tip);
          },
        };
      }
      if (button.type === 'popup' && button.text?.text) {
        return {
          primary: button.text.text,
          onPrimaryPress: () => handleShowTipPopup(button),
        };
      }
      return undefined;
    },
    [handleShowTipPopup, handleTipAction, isCancelWithdrawalHeld],
  );

  const approveAmountValue = useMemo(
    () =>
      getWithdrawApproveAmount({
        amount: amountForRequest,
        amountUnit,
        withdrawType: selectedWithdrawType,
        receiptTokenRate,
        decimals: approveTarget?.token?.decimals ?? decimals ?? 0,
        withdrawAll: isWithdrawAll && shouldUseLiveBalanceForMax,
      }),
    [
      amountForRequest,
      amountUnit,
      selectedWithdrawType,
      receiptTokenRate,
      approveTarget?.token?.decimals,
      decimals,
      isWithdrawAll,
      shouldUseLiveBalanceForMax,
    ],
  );

  // --- Approve logic (Pendle sell and server-declared queued withdraw) ---
  const useApprove =
    (allowNonQueuedApproval || isQueuedWithdraw) &&
    !!approveTarget?.spenderAddress;
  const allowanceAbortRef = useRef<AbortController | undefined>(undefined);
  const approvalAttemptRef = useRef(0);
  const withdrawalReadyRef = useRef(false);
  const sendEligibilityRef = useRef(false);
  const sendEligible = Boolean(
    !isDisabled && areWithdrawAssetsReady && !footerActionOverride,
  );
  const actionGuardRef = useRef(actionGuard);
  useLayoutEffect(() => {
    sendEligibilityRef.current = sendEligible;
    actionGuardRef.current = actionGuard;
  }, [actionGuard, sendEligible]);
  const isWithdrawalGuardAllowed = useCallback(() => {
    const guard = actionGuardRef.current;
    return guard?.isActionAllowed
      ? guard.isActionAllowed()
      : !guard?.action && !guard?.blocked;
  }, []);
  const approvalScope = JSON.stringify([
    accountId,
    accountAddress,
    networkId,
    providerName,
    protocolVault,
    identity,
    amountForRequest,
    amountUnit,
    requiresConfirmedWithdrawal,
    approveAmountValue,
    isWithdrawAll,
    maxWithdrawAmountMode,
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    selectedWithdrawType,
    approveTarget?.accountId,
    approveTarget?.networkId,
    approveTarget?.token?.address,
    approveTarget?.spenderAddress,
    approveType,
  ]);
  const approvalScopeGuard = useCommittedEarnScopeGuard(approvalScope);
  const [approvalProgress, setApprovalProgress] = useState<{
    scope: string;
    status: 'pending' | 'confirmed';
  }>();
  useLayoutEffect(() => {
    setApprovalProgress(undefined);
  }, [approvalScope]);
  const approvalTargetScope = JSON.stringify([
    accountId,
    accountAddress,
    networkId,
    providerName,
    protocolVault,
    identity,
    amountUnit,
    maxWithdrawAmountMode,
    requestSymbol,
    tokenSymbol,
    pendleSlippage,
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    selectedWithdrawType,
    effectiveSelectedWithdrawPathIndex,
    withdrawPathConfirmBoxes.length,
    requiresConfirmedWithdrawal,
    approveTarget?.accountId,
    approveTarget?.networkId,
    approveTarget?.token?.address,
    approveTarget?.token?.decimals,
    approveTarget?.token?.isNative,
    approveTarget?.spenderAddress,
    approveType,
  ]);
  const approvalTargetScopeGuard =
    useCommittedEarnScopeGuard(approvalTargetScope);
  const latestApprovalSnapshotRef = useRef({
    amountForRequest,
    approveAmountValue,
    isWithdrawAll,
    transactionConfirmationRequestKey,
    resolvedTransactionConfirmationRequestKey,
    transactionConfirmation,
  });
  useLayoutEffect(() => {
    latestApprovalSnapshotRef.current = {
      amountForRequest,
      approveAmountValue,
      isWithdrawAll,
      transactionConfirmationRequestKey,
      resolvedTransactionConfirmationRequestKey,
      transactionConfirmation,
    };
  }, [
    amountForRequest,
    approveAmountValue,
    isWithdrawAll,
    transactionConfirmationRequestKey,
    resolvedTransactionConfirmationRequestKey,
    transactionConfirmation,
  ]);
  const approvalSendScopeGuard = useCommittedEarnScopeGuard(
    JSON.stringify([
      sendEligible,
      approveTarget?.token?.decimals,
      approveTarget?.token?.isNative,
    ]),
  );
  const sendScopeGuard = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      accountAddress,
      networkId,
      providerName,
      protocolVault,
      identity,
      amountUnit,
      maxWithdrawAmountMode,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
    ]),
  );
  // A balance refresh can switch between partial and full redemption. Keep
  // this separate from the auto-cleared input and from post-send callbacks.
  const vaultBalanceGuard = useCommittedEarnScopeGuard(
    isVaultShareWithdrawal ? JSON.stringify([balance, minAmount]) : '',
  );
  const sendAttemptRef = useRef(0);
  const policyScopeGuard = useCommittedEarnScopeGuard(
    requiresConfirmedWithdrawal ? 'strict' : 'legacy',
  );
  const isPolicyForRenderCurrent = useCallback(
    () => policyScopeGuard.isCurrent(),
    [policyScopeGuard],
  );
  const loadingOwnerRef = useRef<
    { isPolicyCurrent: () => boolean } | undefined
  >(undefined);
  const previousRequiresConfirmedWithdrawalRef = useRef(
    requiresConfirmedWithdrawal,
  );
  const previousApprovalTargetScopeRef = useRef(approvalTargetScope);
  useEffect(() => {
    if (
      requiresConfirmedWithdrawal ||
      previousRequiresConfirmedWithdrawalRef.current ||
      previousApprovalTargetScopeRef.current !== approvalTargetScope
    ) {
      approvalAttemptRef.current += 1;
      allowanceAbortRef.current?.abort();
      setApproving(false);
    }
    if (loadingOwnerRef.current && !loadingOwnerRef.current.isPolicyCurrent()) {
      loadingOwnerRef.current = undefined;
      setLoading(false);
    }
    previousRequiresConfirmedWithdrawalRef.current =
      requiresConfirmedWithdrawal;
    previousApprovalTargetScopeRef.current = approvalTargetScope;
  }, [approvalScope, approvalTargetScope, requiresConfirmedWithdrawal]);

  const actionSymbol = useMemo(
    () => requestSymbol || tokenSymbol || '',
    [requestSymbol, tokenSymbol],
  );

  const ensureRiskAccepted = useEarnRiskWarningGate();
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: approveTarget?.accountId ?? '',
    networkId: approveTarget?.networkId ?? '',
  });

  const {
    allowance,
    allowanceAvailable,
    allowanceError,
    retryAllowance,
    loading: loadingAllowance,
    trackAllowance,
    fetchAllowanceResponse,
  } = useTrackTokenAllowance({
    providerName: providerName ?? '',
    accountId: approveTarget?.accountId ?? '',
    networkId: approveTarget?.networkId ?? '',
    tokenAddress: approveTarget?.token?.address ?? '',
    spenderAddress: approveTarget?.spenderAddress ?? '',
    initialValue: currentAllowance,
    deferInitialRead: footerActionOverride?.loading,
    refreshOnMount: requiresConfirmedWithdrawal,
    retryTrackingOnError: requiresConfirmedWithdrawal,
    approveType,
  });

  const isFocus = useIsFocused();

  const needsApproval = useMemo(() => {
    if (!useApprove) return false;
    if (!isFocus) return true;
    const amountBN = new BigNumber(approveAmountValue);
    const allowanceBN = new BigNumber(allowance);
    return !amountBN.isNaN() && amountBN.gt(0) && allowanceBN.lt(amountBN);
  }, [useApprove, isFocus, approveAmountValue, allowance]);

  const shouldApprove = useMemo(
    () => needsApproval && !ignoreAllowanceCheck,
    [needsApproval, ignoreAllowanceCheck],
  );

  useEffect(
    () => () => {
      allowanceAbortRef.current?.abort();
      approvalAttemptRef.current += 1;
    },
    [],
  );

  const waitForAllowanceAfterApprove = useCallback(
    async ({
      requiredAmount,
      maxAttempts = 15,
      intervalMs = 2000,
      signal,
    }: {
      requiredAmount: string;
      maxAttempts?: number;
      intervalMs?: number;
      signal?: AbortSignal;
    }) => {
      if (!useApprove || !requiredAmount) {
        return true;
      }
      const requiredAmountBN = new BigNumber(requiredAmount);
      if (requiredAmountBN.isNaN() || requiredAmountBN.lte(0)) {
        return true;
      }
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (signal?.aborted) {
          return false;
        }
        try {
          const allowanceInfo = await fetchAllowanceResponse();
          const allowanceBN = new BigNumber(
            allowanceInfo.allowanceParsed || '0',
          );
          if (!allowanceBN.isNaN() && allowanceBN.gte(requiredAmountBN)) {
            return true;
          }
        } catch (error) {
          defaultLogger.staking.page.workflowDiagnostic(
            { flow: 'withdrawal', step: 'pollAllowance', networkId },
            error,
          );
        }
        if (attempt < maxAttempts - 1) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, intervalMs);
          });
        }
      }
      return false;
    },
    [useApprove, fetchAllowanceResponse, networkId],
  );

  // Refs to break circular dependency: onApprove needs onPress/fetchTransactionConfirmation
  // which are defined later. Assigned after their useCallback declarations.
  const onPressRef =
    useRef<
      (
        handoff?: IUniversalWithdrawWorkflowHandoff,
        setSendCurrent?: (isCurrent: () => boolean) => void,
      ) => Promise<void>
    >(undefined);
  const fetchTransactionConfirmationRef =
    useRef<
      (amount: string) => Promise<IStakeTransactionConfirmation | undefined>
    >(undefined);

  const onApprove = useCallback(async () => {
    if (!approveTarget?.token || !approveAmountValue) return;
    const approvalToken = approveTarget.token;
    if (!isPolicyForRenderCurrent()) return;
    const isScopeCurrent = approvalScopeGuard.capture();
    const isTargetCurrent = approvalTargetScopeGuard.capture();
    const isPolicyCurrent = policyScopeGuard.capture();
    const isSendScopeCurrent = approvalSendScopeGuard.capture();
    if (
      !isScopeCurrent() ||
      !isTargetCurrent() ||
      !isPolicyCurrent() ||
      (requiresConfirmedWithdrawal &&
        (!isSendScopeCurrent() ||
          !sendEligibilityRef.current ||
          !withdrawalReadyRef.current))
    ) {
      return;
    }
    approvalAttemptRef.current += 1;
    const attempt = approvalAttemptRef.current;
    const isApprovalCurrent = () =>
      isPolicyCurrent() &&
      isTargetCurrent() &&
      approvalAttemptRef.current === attempt &&
      (!requiresConfirmedWithdrawal || isScopeCurrent());
    const isApprovalSendCurrent = () =>
      isApprovalCurrent() &&
      (!requiresConfirmedWithdrawal ||
        (isSendScopeCurrent() &&
          sendEligibilityRef.current &&
          withdrawalReadyRef.current));
    const releaseApproving = () => {
      if (isPolicyCurrent() && approvalAttemptRef.current === attempt) {
        setApproving(false);
      }
    };
    if (
      !(await ensureRiskAccepted({
        provider: providerName ?? '',
        symbol: tokenSymbol,
        networkId,
      }))
    ) {
      return;
    }
    if (
      !isApprovalSendCurrent() ||
      (requiresConfirmedWithdrawal && !isWithdrawalGuardAllowed())
    )
      return;
    Keyboard.dismiss();
    setApproving(true);
    let abortController: AbortController | undefined;
    try {
      let approveAllowance = allowance;
      try {
        const allowanceInfo = await fetchAllowanceResponse();
        approveAllowance = allowanceInfo.allowanceParsed;
      } catch (error) {
        if (requiresConfirmedWithdrawal) throw error;
      }
      if (!isApprovalSendCurrent()) return;
      const allowanceBN = new BigNumber(approveAllowance);
      const amountBN = new BigNumber(approveAmountValue);
      if (
        requiresConfirmedWithdrawal &&
        (!allowanceBN.isFinite() || allowanceBN.isNegative())
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
        return;
      }
      if (!amountBN.isNaN() && allowanceBN.gte(amountBN)) {
        // The initial read may have failed. Reconcile the displayed allowance
        // before leaving the approval step, including for legacy withdrawals.
        retryAllowance();
        return;
      }
      const account = await backgroundApiProxy.serviceAccount.getAccount({
        accountId: approveTarget.accountId,
        networkId: approveTarget.networkId,
      });
      if (
        !isApprovalSendCurrent() ||
        (requiresConfirmedWithdrawal && !isWithdrawalGuardAllowed())
      )
        return;
      if (
        !accountId ||
        !networkId ||
        accountId !== approveTarget.accountId ||
        networkId !== approveTarget.networkId ||
        !accountAddress ||
        normalizeTaskAccountAddress(networkId, account.address) !==
          normalizeTaskAccountAddress(networkId, accountAddress)
      )
        throw new OneKeyLocalError('Earn withdrawal account changed');
      const config = await backgroundApiProxy.serviceStaking.getStakingConfigs({
        networkId,
        symbol: actionSymbol,
        provider: providerName ?? '',
      });
      if (!isApprovalSendCurrent()) return;
      if (!config) throw new OneKeyLocalError('Earn withdrawal config missing');
      const useEthenaCooldown = shouldUseEthenaCooldown;
      const plan = getUniversalWithdrawProtocolPlan({
        provider: providerName ?? '',
        config,
        useEthenaCooldown,
        resumeEthenaCooldownUnstake:
          useEthenaCooldown && pendingEthenaCooldownUnstake,
      });
      const taskIdentity: IEarnWithdrawApprovalIdentity = {
        accountId,
        accountAddress: account.address,
        networkId,
        provider: providerName ?? '',
        action: 'withdraw',
      };
      type IApprovalStep = Exclude<
        IEarnWorkflowTaskStep,
        { kind: 'sign' | 'external' | 'wait' }
      >;
      type IApprovalPrepared = { owner: string };
      const assertWithdrawApproval = async () => {
        if (
          !isApprovalSendCurrent() ||
          transactionConfirmationRequestKeyRef.current !==
            transactionConfirmationRequestKey ||
          (requiresConfirmedWithdrawal && !isWithdrawalGuardAllowed())
        )
          throw new OneKeyLocalError('Earn withdrawal selection changed');
        await backgroundApiProxy.serviceStaking.assertEarnApproval({
          accountId: approveTarget.accountId,
          networkId: approveTarget.networkId,
          expectedAccountAddress: account.address,
          provider: providerName ?? '',
          symbol: protocolInfo?.symbol ?? tokenSymbol ?? '',
          vault: protocolInfo?.vault,
          action: 'unstake',
          tokenAddress: approvalToken.address,
          spenderAddress: approveTarget.spenderAddress,
        });
        const currentAccount =
          await backgroundApiProxy.serviceAccount.getAccount({
            accountId: approveTarget.accountId,
            networkId: approveTarget.networkId,
          });
        if (
          !isApprovalSendCurrent() ||
          transactionConfirmationRequestKeyRef.current !==
            transactionConfirmationRequestKey ||
          (requiresConfirmedWithdrawal && !isWithdrawalGuardAllowed()) ||
          normalizeTaskAccountAddress(networkId, currentAccount.address) !==
            normalizeTaskAccountAddress(networkId, account.address)
        )
          throw new OneKeyLocalError('Earn withdrawal selection changed');
      };
      const confirmation = createEarnConfirmationTaskAdapter<
        IEarnWithdrawApprovalIdentity,
        IApprovalStep,
        IApprovalPrepared,
        ISendTxOnSuccessData[],
        Error
      >({
        prepare: async () => ({ owner: account.address }),
        navigate: async (prepared, callbacks) => {
          await assertWithdrawApproval();
          await navigationToTxConfirm({
            isNavigationCurrent: isApprovalSendCurrent,
            onBeforeSend: async () => {
              // The form this approval belongs to has moved on
              const isStale = () =>
                !isApprovalSendCurrent() ||
                (requiresConfirmedWithdrawal && !isWithdrawalGuardAllowed());
              if (isStale()) throw callbacks.close();
              const currentAccount =
                await backgroundApiProxy.serviceAccount.getAccount({
                  accountId: approveTarget.accountId,
                  networkId: approveTarget.networkId,
                });
              if (isStale()) throw callbacks.close();
              if (
                normalizeTaskAccountAddress(
                  networkId,
                  currentAccount.address,
                ) !== normalizeTaskAccountAddress(networkId, prepared.owner)
              )
                throw new OneKeyLocalError('Earn withdrawal account changed');
              await assertWithdrawApproval();
              callbacks.onSendObserved();
            },
            approvesInfo: [
              {
                owner: prepared.owner,
                spender: approveTarget.spenderAddress,
                amount: approveAmountValue,
                tokenInfo: approveTarget.token,
              },
            ],
            onSuccess: callbacks.onSuccess,
            onLateBroadcastAccepted: (fact) => {
              if (
                fact.accountId !== approveTarget.accountId ||
                fact.networkId !== approveTarget.networkId ||
                !fact.uuid.trim() ||
                !callbacks.onLateBroadcastAccepted(fact.txid)
              )
                return;
              if (isApprovalCurrent()) {
                if (requiresConfirmedWithdrawal) {
                  setApprovalProgress({
                    scope: approvalScope,
                    status: 'pending',
                  });
                }
                trackAllowance(fact.txid);
              }
            },
            onFail: callbacks.onFail,
            // As any send's, a failed attempt leaves the page open for
            // another; closing the page ends the step
            onSafePreSendFail: (error) => {
              callbacks.onSendBlocked();
              if (isApprovalCurrent()) errorToastUtils.showToastOfError(error);
            },
            onConfirmationFail: callbacks.onSendBlocked,
            onCancel: callbacks.onCancel,
          });
        },
        onSuccess: (data) => {
          if (!isApprovalCurrent()) return;
          const txid =
            data[0]?.signedTx?.txid?.trim() || data[0]?.decodedTx?.txid?.trim();
          // Sent with no hash to follow: the allowance says whether it landed
          if (!txid && requiresConfirmedWithdrawal) {
            retryAllowance();
            return;
          }
          if (requiresConfirmedWithdrawal && txid) {
            setApprovalProgress({ scope: approvalScope, status: 'pending' });
          }
          trackAllowance(txid || data[0]?.decodedTx?.txid || '');
        },
        onObserverError: (error) => {
          defaultLogger.staking.page.workflowDiagnostic(
            { flow: 'withdrawal', step: 'approvalCallback', networkId },
            error,
          );
        },
        getTxid: (data) =>
          data[0]?.signedTx?.txid?.trim() || data[0]?.decodedTx?.txid?.trim(),
      });
      void confirmation.navigation.catch((error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          { flow: 'withdrawal', step: 'navigateApproval', networkId },
          error,
        );
      });
      allowanceAbortRef.current?.abort();
      abortController = new AbortController();
      allowanceAbortRef.current = abortController;
      const taskAbort = abortController;
      let validatedSnapshot:
        | typeof latestApprovalSnapshotRef.current
        | undefined;
      let businessSendCurrent: (() => boolean) | undefined;
      const task = createEarnWithdrawApprovalTask<
        IApprovalPrepared,
        IUniversalWithdrawPrepared,
        IUniversalWithdrawContext
      >({
        taskId: generateUUID(),
        identity: taskIdentity,
        protocolSteps: plan.steps,
        initialContext: plan.initialContext,
        approval: {
          adapter: {
            ...confirmation.adapter,
            waitForFinalStatus: async ({ txid, signal }) => {
              const status = await waitForTxFinalStatus({
                accountId: approveTarget.accountId,
                networkId: approveTarget.networkId,
                txid,
                signal,
              });
              if (status === EOnChainHistoryTxStatus.Success) return 'success';
              if (status === EOnChainHistoryTxStatus.Failed) {
                if (isApprovalCurrent()) setApprovalProgress(undefined);
                return 'failed';
              }
              return 'unknown';
            },
            verify: async () => true,
          },
          handoffOnSubmit: !requiresConfirmedWithdrawal,
          allowMissingTxidAllowanceCheck: !requiresConfirmedWithdrawal,
        },
        allowanceCheck: async (signal) => {
          if (signal.aborted || !isApprovalSendCurrent()) return false;
          const snapshot = latestApprovalSnapshotRef.current;
          const requiredAmount = new BigNumber(snapshot.approveAmountValue);
          if (
            !requiredAmount.isFinite() ||
            requiredAmount.lte(0) ||
            !withdrawalReadyRef.current ||
            (requireCurrentQuoteAfterApproval &&
              snapshot.resolvedTransactionConfirmationRequestKey !==
                snapshot.transactionConfirmationRequestKey)
          )
            return false;
          const isSnapshotCurrent = () =>
            isApprovalSendCurrent() &&
            latestApprovalSnapshotRef.current === snapshot &&
            !signal.aborted;
          const canContinue = await canContinueWithdrawalAfterApproval({
            waitForAllowance: async () => {
              const allowanceReady = await waitForAllowanceAfterApprove({
                requiredAmount: snapshot.approveAmountValue,
                signal,
              });
              if (
                requiresConfirmedWithdrawal &&
                allowanceReady &&
                isSnapshotCurrent()
              ) {
                setApprovalProgress({
                  scope: approvalScope,
                  status: 'confirmed',
                });
              }
              return allowanceReady;
            },
            isCurrent: isSnapshotCurrent,
            verifyBeforeAction: requiresConfirmedWithdrawal
              ? actionGuardRef.current?.verifyBeforeAction
              : undefined,
          });
          if (
            !canContinue ||
            !isSnapshotCurrent() ||
            (requiresConfirmedWithdrawal &&
              (!withdrawalReadyRef.current || !isWithdrawalGuardAllowed()))
          )
            return false;
          validatedSnapshot = snapshot;
          return true;
        },
        prepareBusiness: async (handoff) => {
          const snapshot = validatedSnapshot;
          if (!snapshot || latestApprovalSnapshotRef.current !== snapshot)
            return;
          const guardedHandoff: IUniversalWithdrawWorkflowHandoff = {
            register: async (fragment) => {
              if (
                !isApprovalSendCurrent() ||
                latestApprovalSnapshotRef.current !== snapshot
              )
                return false;
              const started = await handoff.register(fragment);
              if (started && allowanceAbortRef.current === taskAbort)
                allowanceAbortRef.current = undefined;
              return started;
            },
          };
          await onPressRef.current?.(guardedHandoff, (isCurrent) => {
            businessSendCurrent = isCurrent;
          });
        },
        isCurrent: isApprovalCurrent,
        isCurrentAfterHandoff: () =>
          isPolicyCurrent() && (businessSendCurrent?.() ?? false),
        signal: taskAbort.signal,
        onAsyncError: (error) => errorToastUtils.showToastOfError(error),
      });
      await task.run();
    } catch (error) {
      if (isApprovalCurrent()) {
        errorToastUtils.toastIfError(error);
        errorToastUtils.showToastOfError(error);
      }
    } finally {
      if (allowanceAbortRef.current === abortController)
        allowanceAbortRef.current = undefined;
      releaseApproving();
    }
  }, [
    accountAddress,
    accountId,
    actionSymbol,
    allowance,
    approvalScope,
    approvalScopeGuard,
    approvalSendScopeGuard,
    approvalTargetScopeGuard,
    approveAmountValue,
    approveTarget,
    ensureRiskAccepted,
    fetchAllowanceResponse,
    intl,
    requireCurrentQuoteAfterApproval,
    shouldUseEthenaCooldown,
    isPolicyForRenderCurrent,
    isWithdrawalGuardAllowed,
    navigationToTxConfirm,
    networkId,
    pendingEthenaCooldownUnstake,
    policyScopeGuard,
    providerName,
    protocolInfo?.symbol,
    protocolInfo?.vault,
    requiresConfirmedWithdrawal,
    retryAllowance,
    tokenSymbol,
    trackAllowance,
    transactionConfirmationRequestKey,
    waitForAllowanceAfterApprove,
  ]);
  const [checkAmountMessage, setCheckoutAmountMessage] = useState('');
  const [checkAmountFetchFailed, setCheckAmountFetchFailed] = useState(false);
  const [checkAmountRetrySequence, setCheckAmountRetrySequence] = useState(0);
  const [checkAmountAlerts, setCheckAmountAlerts] = useState<
    ICheckAmountAlert[]
  >([]);

  // The stake the host withdraws and the amount it fixes for it: a stake
  // picked in the host's list is the same form with another withdrawal to
  // make. The amount follows it, and nothing typed, chosen or answered for
  // the last stake stays, as on a form opened for it; the button and the
  // rows keep their place while its answers come (OK-69809)
  const amountSeed = JSON.stringify([identity, initialAmount]);
  const [seededAmount, setSeededAmount] = useState(amountSeed);
  if (seededAmount !== amountSeed) {
    setSeededAmount(amountSeed);
    setAmountValue(isCancelWithdrawal ? '0' : (initialAmount ?? ''));
    setIsMaxSelected(false);
    setSelectedWithdrawPathIndex(0);
    setWithdrawProgressStep(EStakeProgressStep.approve);
    setIgnoreAllowanceCheck(false);
    setPendingEthenaCooldownUnstake(false);
    setCheckoutAmountMessage('');
    setCheckAmountAlerts([]);
    // The last stake's answer too: where the form reads an answer whatever
    // it was asked for, it would stand for this stake until its own came
    setTransactionConfirmation(undefined);
    setResolvedRequestKey(undefined);
    setResolvedQuoteScope(undefined);
    // And its withdrawal still on the way: the button is this stake's
    setLoading(false);
  }
  // Each seeding a mark of its own, as the button's guard keeps for its
  // scope: the same stake picked again after another is seeded anew, so
  // what a press made before does when it ends is not for this seeding
  const seedingRef = useRef<object>({});
  useLayoutEffect(() => {
    seedingRef.current = {};
    withdrawAllRef.current = false;
    manualWithdrawTypeRef.current = undefined;
    ethenaCooldownCompletedRef.current = false;
    loadingOwnerRef.current = undefined;
  }, [amountSeed]);

  const estimateAction = getWithdrawEstimateStep({
    requireConfirmedApproval: requiresConfirmedWithdrawal,
    assetsReady: areWithdrawAssetsReady,
    pathReady:
      isTransactionConfirmationCurrent &&
      !!selectedWithdrawType &&
      !selectedWithdrawPath?.disabled,
    withdrawType: selectedWithdrawType,
    allowanceAvailable,
    loadingAllowance,
    allowance,
    amount: approveAmountValue,
  })?.action;
  const estimateWithdrawAll = isWithdrawAll && shouldUseLiveBalanceForMax;
  const estimateFeeScopeKey = isEtherFiShareWithdrawal
    ? JSON.stringify([
        amountValue,
        amountForRequest,
        estimateAction,
        estimateWithdrawAll,
        skipWithdrawFeeEstimate,
        includeTransactionIdentity,
        isDisabled,
        accountId,
        accountAddress,
        networkId,
        providerName,
        actionSymbol,
        identity,
        protocolVault,
        shouldSendProtocolVault,
        balance,
        transactionInputTokenAddress,
        transactionOutputTokenAddress,
        selectedWithdrawType,
        isCancelWithdrawal,
        isTransactionConfirmationCurrent,
        areWithdrawAssetsReady,
        allowanceAvailable,
        loadingAllowance,
        allowance,
      ])
    : 'other-provider';
  const feeFundingKey = JSON.stringify([
    estimateFeeScopeKey,
    transactionConfirmationRequestKey,
    amountForRequest,
    estimateAction,
    estimateWithdrawAll,
    isDisabled,
    skipWithdrawFeeEstimate,
    selectedWithdrawType,
    accountAddress,
    balance,
  ]);
  const estimateFeeScope = useCommittedEarnScopeGuard(estimateFeeScopeKey);
  const committedEstimateFeeScope = useRef<typeof estimateFeeScope | undefined>(
    undefined,
  );
  const estimateFeeMounted = useRef(false);
  const estimateFeeRequestId = useRef(0);
  useLayoutEffect(() => {
    committedEstimateFeeScope.current = estimateFeeScope;
  }, [estimateFeeScope]);
  useEffect(() => {
    estimateFeeMounted.current = true;
    return () => {
      estimateFeeMounted.current = false;
    };
  }, []);
  const [failedEstimateFeeScope, setFailedEstimateFeeScope] =
    useState<typeof estimateFeeScope>();
  // The estimate that failed, by what it was asked for: its row says so and
  // asks again, where a dash read as nothing to estimate (OK-69218)
  const [failedFeeEstimateKey, setFailedFeeEstimateKey] = useState<string>();
  const {
    result: estimateFeeResult,
    isLoading: isFeeEstimateLoading,
    run: runFeeEstimate,
  } = usePromiseResult(
    async () => {
      estimateFeeRequestId.current += 1;
      const requestId = estimateFeeRequestId.current;
      setFailedFeeEstimateKey(undefined);
      if (isEtherFiShareWithdrawal) {
        setFailedEstimateFeeScope((previous) =>
          previous === estimateFeeScope ? undefined : previous,
        );
      }
      if (
        !accountId ||
        !networkId ||
        !providerName ||
        !actionSymbol ||
        (!isCancelWithdrawal && !BigNumber(amountValue).isGreaterThan(0))
      ) {
        return { scope: estimateFeeScope, value: undefined };
      }

      if (skipWithdrawFeeEstimate) {
        return { scope: estimateFeeScope, value: undefined };
      }

      if (!estimateAction || isDisabled)
        return { scope: estimateFeeScope, value: undefined };
      const markFeeFailure = (error: unknown): never => {
        // Only the latest estimate may fail the row: an older one's
        // failure says nothing of the stake or amount on screen
        if (
          estimateFeeMounted.current &&
          estimateFeeRequestId.current === requestId
        ) {
          setFailedFeeEstimateKey(feeFundingKey);
        }
        if (
          isEtherFiShareWithdrawal &&
          estimateFeeMounted.current &&
          committedEstimateFeeScope.current === estimateFeeScope &&
          estimateFeeRequestId.current === requestId
        ) {
          setFailedEstimateFeeScope(estimateFeeScope);
        }
        throw error;
      };
      const account = await backgroundApiProxy.serviceAccount
        .getAccount({
          accountId,
          networkId,
        })
        .catch(markFeeFailure);
      if (
        accountAddress &&
        normalizeTaskAccountAddress(networkId, account.address) !==
          normalizeTaskAccountAddress(networkId, accountAddress)
      )
        return { scope: estimateFeeScope, value: undefined };

      const resp = await backgroundApiProxy.serviceStaking
        .estimateFee({
          networkId,
          provider: providerName,
          symbol: actionSymbol,
          action: estimateAction,
          amount: isCancelWithdrawal ? '0' : amountForRequest || balance || '1',
          txId: includeTransactionIdentity ? identity : undefined,
          protocolVault: shouldSendProtocolVault ? protocolVault : undefined,
          identity,
          accountAddress: account.address,
          withdrawAll: estimateWithdrawAll,
          inputTokenAddress: transactionInputTokenAddress,
          outputTokenAddress: transactionOutputTokenAddress,
          withdrawType: selectedWithdrawType,
        })
        .catch(markFeeFailure);
      return {
        scope: estimateFeeScope,
        value: resp,
        feeFundingKey,
        feePayerAddress: account.address,
      };
    },
    [
      amountValue,
      amountForRequest,
      estimateAction,
      estimateWithdrawAll,
      skipWithdrawFeeEstimate,
      includeTransactionIdentity,
      isDisabled,
      accountId,
      accountAddress,
      networkId,
      providerName,
      actionSymbol,
      identity,
      protocolVault,
      shouldSendProtocolVault,
      balance,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      selectedWithdrawType,
      isCancelWithdrawal,
      feeFundingKey,
      estimateFeeScope,
      isEtherFiShareWithdrawal,
    ],
    {
      undefinedResultIfReRun: true,
      resumeOnEffectReconnect: isEtherFiShareWithdrawal,
      // The fee row holds a placeholder while its figure is on the way
      watchLoading: true,
    },
  );
  // The fee asked for what is on screen: a provider's stakes share one scope,
  // so the last stake's fee would stand for the stake picked until its own
  const estimateFeeResp =
    estimateFeeResult?.scope === estimateFeeScope &&
    estimateFeeResult.feeFundingKey === feeFundingKey
      ? estimateFeeResult.value
      : undefined;
  const isEstimatingFee =
    estimateFeeResult?.scope !== estimateFeeScope &&
    failedEstimateFeeScope !== estimateFeeScope;
  const isFeeEstimateFailed =
    failedFeeEstimateKey === feeFundingKey &&
    !isFeeEstimateLoading &&
    !estimateFeeResp;
  const retryFeeEstimate = useCallback(() => {
    // An estimate that fails again is on the row already, with Retry
    runFeeEstimate().catch(() => undefined);
  }, [runFeeEstimate]);
  const [lastFeeScope, setLastFeeScope] = useState<string>();
  if (
    isTransactionConfirmationCurrent &&
    estimateFeeResp &&
    Number(estimateFeeResp.feeFiatValue) > 0 &&
    lastFeeScope !== quoteScope
  )
    setLastFeeScope(quoteScope);

  const [
    {
      currencyInfo: { symbol },
    },
  ] = useSettingsPersistAtom();

  const network = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      }),
    [networkId],
  ).result;

  // Whole-stake order withdrawals (no editable amount box, or a disabled fixed
  // order input) pass preserveSubmittedAmount so closing the wallet
  // confirmation without signing returns to the picked stake ready to retry
  // (OK-70089)
  const keepsSubmittedAmount = Boolean(preserveSubmittedAmount);

  const resetAmount = useCallback(() => {
    if (!keepsSubmittedAmount) {
      setAmountValue(isCancelWithdrawal ? '0' : '');
      setCheckoutAmountMessage('');
      setCheckAmountAlerts([]);
      withdrawAllRef.current = false;
      setIsMaxSelected(false);
    } else if (initialAmount !== undefined) {
      setAmountValue(isCancelWithdrawal ? '0' : initialAmount);
      withdrawAllRef.current = false;
      setIsMaxSelected(false);
    }
    setIgnoreAllowanceCheck(false);
    setPendingEthenaCooldownUnstake(false);
  }, [initialAmount, isCancelWithdrawal, keepsSubmittedAmount]);

  const handleSelectWithdrawPath = useCallback(
    (index: number) => {
      const targetBox = withdrawPathConfirmBoxes[index];
      if (!targetBox || targetBox.disabled) {
        return;
      }
      if (index !== effectiveSelectedWithdrawPathIndex) {
        sendScopeGuard.invalidate();
      }
      // Remember the user's explicit choice so it is respected on later renders.
      manualWithdrawTypeRef.current = targetBox.withdrawType;
      setIgnoreAllowanceCheck(false);
      setPendingEthenaCooldownUnstake(false);
      setWithdrawProgressStep(EStakeProgressStep.approve);
      setSelectedWithdrawPathIndex(index);
    },
    [
      withdrawPathConfirmBoxes,
      effectiveSelectedWithdrawPathIndex,
      sendScopeGuard,
    ],
  );

  const confirmPriceImpact = useCallback(
    (resumeEthenaCooldownUnstake: boolean) => {
      if (
        !requiresPriceImpactConfirmation ||
        isCancelWithdrawal ||
        resumeEthenaCooldownUnstake
      ) {
        return true;
      }
      const payFiatValue =
        Number(amountForRequest) > 0 && Number(price) > 0
          ? new BigNumber(amountForRequest).multipliedBy(price).toFixed()
          : undefined;
      const impactInfo = calcPriceImpactInfo({
        payFiatValue,
        receiveConfig: receiveInputConfig,
        receiveDescription: transactionConfirmation?.receive,
      });
      if (!impactInfo) return true;
      return showHighPriceImpactDialog(intl, {
        percent: impactInfo.percent,
        lossAmount: `${symbol}${impactInfo.lossAmount}`,
      });
    },
    [
      amountForRequest,
      intl,
      isCancelWithdrawal,
      requiresPriceImpactConfirmation,
      price,
      receiveInputConfig,
      symbol,
      transactionConfirmation?.receive,
    ],
  );

  // The selected way's You receive: what the done view and the better
  // rate's Deposit start from (WD-08)
  const selectedWayReceiveAmount = useMemo(() => {
    if (isCancelWithdrawal || withdrawalAction === 'swap') return undefined;
    const description = isTransactionConfirmationCurrent
      ? transactionConfirmation?.withdrawPath?.data?.confirmBoxes?.find(
          (box) => box.withdrawType === selectedWithdrawType,
        )?.description
      : undefined;
    if (!description?.text?.trim()) return undefined;
    const receive = earnUtils.extractAmountFromText(description);
    return new BigNumber(receive).gt(0) ? receive : undefined;
  }, [
    isCancelWithdrawal,
    isTransactionConfirmationCurrent,
    selectedWithdrawType,
    transactionConfirmation?.withdrawPath?.data?.confirmBoxes,
    withdrawalAction,
  ]);

  const onPress = useCallback(
    async (
      workflowHandoff?: IUniversalWithdrawWorkflowHandoff,
      setSendCurrent?: (isCurrent: () => boolean) => void,
    ) => {
      const isScopeCurrent = approvalScopeGuard.capture();
      const isSendScopeCurrent = sendScopeGuard.capture();
      const isPolicyCurrent = policyScopeGuard.capture();
      if (!isScopeCurrent() || !isSendScopeCurrent() || !isPolicyCurrent()) {
        return;
      }
      sendAttemptRef.current += 1;
      const sendAttempt = sendAttemptRef.current;
      const pressedSeeding = seedingRef.current;
      const guardWithdrawal =
        requiresConfirmedWithdrawal ||
        Boolean(workflowHandoff) ||
        isVaultShareWithdrawal;
      const isVaultBalanceCurrent = vaultBalanceGuard.capture();
      const isResultCurrent = guardWithdrawal
        ? () => isSendScopeCurrent() && sendAttemptRef.current === sendAttempt
        : undefined;
      const isSendCurrent = isResultCurrent
        ? () =>
            isPolicyCurrent() &&
            isResultCurrent() &&
            isVaultBalanceCurrent() &&
            sendEligibilityRef.current &&
            isWithdrawalGuardAllowed()
        : undefined;
      const isActionCurrent = isSendCurrent
        ? () =>
            isSendCurrent() && isScopeCurrent() && withdrawalReadyRef.current
        : undefined;
      setSendCurrent?.(
        isSendCurrent ?? (() => isPolicyCurrent() && isSendScopeCurrent()),
      );
      if (
        !areWithdrawAssetsReady ||
        (requiresEarnWithdrawPath &&
          (!isTransactionConfirmationCurrent || !selectedWithdrawType))
      ) {
        return;
      }
      if (!isPolicyCurrent()) return;
      const loadingOwner = { isPolicyCurrent };
      loadingOwnerRef.current = loadingOwner;
      try {
        Keyboard.dismiss();
        setLoading(true);
        ethenaCooldownCompletedRef.current = false;
        const shouldResumeEthenaCooldownUnstake =
          shouldUseEthenaCooldown && pendingEthenaCooldownUnstake;

        const priceImpactDecision = confirmPriceImpact(
          shouldResumeEthenaCooldownUnstake,
        );
        if (
          typeof priceImpactDecision === 'boolean'
            ? !priceImpactDecision
            : !(await priceImpactDecision)
        )
          return;

        if (!isPolicyCurrent() || (isActionCurrent && !isActionCurrent()))
          return;
        let workflowRegistered = false;
        const trackedHandoff: IUniversalWithdrawWorkflowHandoff | undefined =
          workflowHandoff
            ? {
                register: (fragment) => {
                  workflowRegistered = true;
                  return workflowHandoff.register(fragment);
                },
              }
            : undefined;
        const isTaskIntentCurrent = () =>
          isPolicyCurrent() &&
          isScopeCurrent() &&
          (isActionCurrent?.() ?? true);
        const started = await onConfirm?.({
          amount: isCancelWithdrawal ? '0' : amountForRequest,
          withdrawAll:
            (withdrawAllRef.current || redeemAllShares) &&
            shouldUseLiveBalanceForMax,
          isTaskIntentCurrent,
          effectiveApy: transactionConfirmation?.effectiveApy,
          withdrawType: selectedWithdrawType,
          receiveAmount: selectedWayReceiveAmount,
          isActionCurrent,
          isSendCurrent,
          isResultCurrent,
          taskAccountAddress: accountAddress || undefined,
          workflowHandoff: trackedHandoff,
          useEthenaCooldown: shouldUseEthenaCooldown ? true : undefined,
          resumeEthenaCooldownUnstake: shouldResumeEthenaCooldownUnstake
            ? true
            : undefined,
          onStepChange: (step: number) => {
            setIgnoreAllowanceCheck(true);
            setWithdrawProgressStep(step);
            if (step >= EStakeProgressStep.unstake) {
              ethenaCooldownCompletedRef.current = true;
            }
          },
          onEthenaCooldownUnstakeReady: shouldUseEthenaCooldown
            ? () => {
                setIgnoreAllowanceCheck(true);
                setPendingEthenaCooldownUnstake(true);
                setWithdrawProgressStep(EStakeProgressStep.unstake);
              }
            : undefined,
          onEthenaCooldownUnstakeCompleted: shouldUseEthenaCooldown
            ? () => {
                resetAmount();
                setWithdrawProgressStep(EStakeProgressStep.approve);
                onQuoteReset?.();
              }
            : undefined,
        });
        if (
          started === false ||
          (workflowHandoff && !workflowRegistered) ||
          !isPolicyCurrent() ||
          (isActionCurrent && !isActionCurrent()) ||
          // Another stake was picked while this one's withdrawal was on its
          // way, even if this one was picked again since: what follows a
          // withdrawal is not for the stake now picked
          seedingRef.current !== pressedSeeding
        ) {
          return;
        }
        if (shouldUseEthenaCooldown) {
          if (ethenaCooldownCompletedRef.current) {
            resetAmount();
            setWithdrawProgressStep(EStakeProgressStep.approve);
            onQuoteReset?.();
          }
        } else {
          resetAmount();
          setWithdrawProgressStep(EStakeProgressStep.approve);
          // Auto-refresh quote countdown after swap completes
          onQuoteReset?.();
        }
      } finally {
        if (loadingOwnerRef.current === loadingOwner) {
          loadingOwnerRef.current = undefined;
          setLoading(false);
        }
      }
    },
    [
      amountForRequest,
      requiresConfirmedWithdrawal,
      isVaultShareWithdrawal,
      vaultBalanceGuard,
      approvalScopeGuard,
      sendScopeGuard,
      policyScopeGuard,
      isWithdrawalGuardAllowed,
      areWithdrawAssetsReady,
      onConfirm,
      onQuoteReset,
      resetAmount,
      accountAddress,
      shouldUseEthenaCooldown,
      confirmPriceImpact,
      transactionConfirmation?.effectiveApy,
      pendingEthenaCooldownUnstake,
      requiresEarnWithdrawPath,
      isTransactionConfirmationCurrent,
      selectedWithdrawType,
      selectedWayReceiveAmount,
      isCancelWithdrawal,
      redeemAllShares,
      shouldUseLiveBalanceForMax,
    ],
  );

  const [checkAmountLoading, setCheckAmountLoading] = useState(false);
  const [transactionConfirmationLoading, setTransactionConfirmationLoading] =
    useState(false);

  const isWithdrawPathReady =
    !requiresEarnWithdrawPath ||
    (!transactionConfirmationLoading &&
      isTransactionConfirmationCurrent &&
      !!selectedWithdrawType);

  const receiveQuoteLoading = Boolean(
    isEtherFiShareWithdrawal &&
    !isDisabled &&
    areWithdrawAssetsReady &&
    !isCancelWithdrawal &&
    !isInvalidAmount(amountForRequest) &&
    new BigNumber(amountForRequest).isGreaterThan(0) &&
    (transactionConfirmationLoading ||
      quoteSettlement.key !== transactionConfirmationRequestKey ||
      quoteSettlement.status === 'pending'),
  );
  const quoteLoading =
    checkAmountLoading || transactionConfirmationLoading || receiveQuoteLoading;

  const checkAmountRequestParams = useMemo(
    () => ({
      accountId,
      action: ECheckAmountActionType.UNSTAKING,
      amount: amountForRequest,
      identity,
      inputTokenAddress: transactionInputTokenAddress,
      networkId,
      outputTokenAddress: transactionOutputTokenAddress,
      protocolVault,
      provider: providerName,
      slippage: pendleSlippage,
      symbol: actionSymbol,
      withdrawAll: isWithdrawAll && shouldUseLiveBalanceForMax,
      withdrawType: selectedWithdrawType,
    }),
    [
      accountId,
      actionSymbol,
      amountForRequest,
      identity,
      isWithdrawAll,
      shouldUseLiveBalanceForMax,
      networkId,
      pendleSlippage,
      protocolVault,
      providerName,
      selectedWithdrawType,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
    ],
  );
  const checkAmountRequestKey = useMemo(
    () =>
      JSON.stringify([
        getCheckAmountRequestKey(checkAmountRequestParams),
        requiresConfirmedWithdrawal,
        requiresConfirmedWithdrawal ? accountAddress : undefined,
      ]),
    [accountAddress, requiresConfirmedWithdrawal, checkAmountRequestParams],
  );
  // USDai has one queued path. Its share minimum is the same before and
  // after the quote selects that path. Keep only that message across the
  // automatic rechecks, without reusing a verdict or skipping a check.
  const minimumScope =
    earnUtils.isUSDaiProvider({ providerName: providerName ?? '' }) &&
    (!selectedWithdrawType || selectedWithdrawType === 'queued') &&
    areWithdrawAssetsReady &&
    !isDisabled
      ? JSON.stringify([
          { ...checkAmountRequestParams, withdrawType: undefined },
          accountAddress,
          amountUnit,
          checkAmountRetrySequence,
          claimRefreshKey,
          intl.locale,
        ])
      : undefined;
  const checkAmountLifecycleKey = JSON.stringify([
    checkAmountRequestKey,
    checkAmountRetrySequence,
    isWithdrawPathReady,
    areWithdrawAssetsReady,
    isDisabled,
    minimumScope,
  ]);
  const [checkAmountSettlement, setCheckAmountSettlement] = useState<{
    key: string;
    settled: boolean;
    minimumScope?: string;
  }>({
    key: checkAmountLifecycleKey,
    settled: false,
  });
  if (checkAmountSettlement.key !== checkAmountLifecycleKey) {
    setCheckAmountSettlement({
      key: checkAmountLifecycleKey,
      settled: false,
      minimumScope:
        checkAmountSettlement.minimumScope === minimumScope
          ? minimumScope
          : undefined,
    });
  }
  useLayoutEffect(() => {
    checkAmountRequestKeyRef.current = checkAmountRequestKey;
  }, [checkAmountRequestKey]);

  const debouncedCheckAmount = useDebouncedCallback(
    async ({
      requestId,
      requestKey,
      settlementKey,
      params,
      messageScope,
    }: {
      requestId: number;
      requestKey: string;
      settlementKey: string;
      params: typeof checkAmountRequestParams;
      messageScope?: string;
    }) => {
      let minimumMessageScope: string | undefined;
      try {
        const response =
          await backgroundApiProxy.serviceStaking.checkAmount(params);
        if (
          !isLatestCheckAmountRequest({
            latestRequestId: checkAmountRequestIdRef.current,
            latestRequestKey: checkAmountRequestKeyRef.current,
            requestId,
            requestKey,
          })
        ) {
          return;
        }

        const verdict = readEarnCheckAmountResponse(response);
        if (verdict.passed) {
          setCheckoutAmountMessage('');
          setCheckAmountAlerts(verdict.alerts);
        } else {
          if (response.code === 70_044 && verdict.message) {
            minimumMessageScope = messageScope;
          }
          setCheckoutAmountMessage(
            verdict.message ??
              intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
          );
          setCheckAmountAlerts([]);
        }
      } catch {
        if (
          isLatestCheckAmountRequest({
            latestRequestId: checkAmountRequestIdRef.current,
            latestRequestKey: checkAmountRequestKeyRef.current,
            requestId,
            requestKey,
          })
        ) {
          setCheckoutAmountMessage(
            intl.formatMessage({ id: ETranslations.global_an_error_occurred }),
          );
          setCheckAmountAlerts([]);
          setCheckAmountFetchFailed(true);
        }
      } finally {
        if (
          isLatestCheckAmountRequest({
            latestRequestId: checkAmountRequestIdRef.current,
            latestRequestKey: checkAmountRequestKeyRef.current,
            requestId,
            requestKey,
          })
        ) {
          setCheckAmountSettlement({
            key: settlementKey,
            settled: true,
            minimumScope: minimumMessageScope,
          });
          setCheckAmountLoading(false);
        }
      }
    },
    300,
  );

  useEffect(() => {
    checkAmountRequestIdRef.current += 1;
    const requestId = checkAmountRequestIdRef.current;
    const requestKey = checkAmountRequestKey;
    const isCheckableAmount =
      areWithdrawAssetsReady &&
      (!requiresConfirmedWithdrawal || isWithdrawPathReady) &&
      !isDisabled &&
      !isCancelWithdrawal &&
      !isInvalidAmount(amountForRequest) &&
      new BigNumber(amountForRequest).isGreaterThan(0);

    if (!isCheckableAmount) {
      setCheckAmountLoading(false);
      setCheckoutAmountMessage('');
      setCheckAmountAlerts([]);
      setCheckAmountFetchFailed(false);
      return undefined;
    }

    setCheckAmountLoading(true);
    setCheckAmountFetchFailed(false);
    void debouncedCheckAmount({
      params: checkAmountRequestParams,
      requestId,
      requestKey,
      settlementKey: checkAmountLifecycleKey,
      messageScope: minimumScope,
    });

    return () => {
      if (checkAmountRequestIdRef.current === requestId) {
        checkAmountRequestIdRef.current += 1;
      }
      debouncedCheckAmount.cancel();
    };
  }, [
    amountForRequest,
    requiresConfirmedWithdrawal,
    areWithdrawAssetsReady,
    isWithdrawPathReady,
    isDisabled,
    checkAmountRequestKey,
    checkAmountLifecycleKey,
    checkAmountRetrySequence,
    checkAmountRequestParams,
    debouncedCheckAmount,
    minimumScope,
    isCancelWithdrawal,
  ]);

  const fetchTransactionConfirmation = useCallback(
    async (amount: string, withdrawType = selectedWithdrawType) => {
      if (isDisabled || !areWithdrawAssetsReady) {
        return undefined;
      }
      const resp =
        await backgroundApiProxy.serviceStaking.getTransactionConfirmation({
          networkId: networkId || '',
          provider: providerName || '',
          symbol: actionSymbol || '',
          vault: shouldSendProtocolVault ? protocolVault || '' : '',
          accountAddress,
          action: ECheckAmountActionType.UNSTAKING,
          amount,
          identity,
          inputTokenAddress: transactionInputTokenAddress,
          outputTokenAddress: transactionOutputTokenAddress,
          slippage: pendleSlippage,
          withdrawType,
        });
      return resp;
    },
    [
      isDisabled,
      areWithdrawAssetsReady,
      accountAddress,
      protocolVault,
      shouldSendProtocolVault,
      networkId,
      providerName,
      actionSymbol,
      identity,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      pendleSlippage,
      selectedWithdrawType,
    ],
  );

  const pathPreviewRef = useRef(
    new Map<
      string,
      { at: number; confirmation: IStakeTransactionConfirmation }
    >(),
  );
  const pendingPathPreviewRef = useRef(new Set<string>());
  useEffect(() => {
    if (
      !isTransactionConfirmationCurrent ||
      isCancelWithdrawal ||
      isDisabled ||
      !areWithdrawAssetsReady ||
      !accountId ||
      !accountAddress ||
      !networkId ||
      withdrawPathConfirmBoxes.length < 2 ||
      transactionLayout === 'market' ||
      isInvalidAmount(amountForRequest) ||
      !new BigNumber(amountForRequest).gt(0)
    )
      return undefined;
    let active = true;
    const cache = pathPreviewRef.current;
    const pending = pendingPathPreviewRef.current;
    const now = Date.now();
    cache.forEach((entry, key) => {
      if (now - entry.at >= 30_000) cache.delete(key);
    });
    withdrawPathConfirmBoxes.forEach((box) => {
      if (
        box.disabled ||
        !box.withdrawType ||
        box.withdrawType === selectedWithdrawType
      )
        return;
      const path = box.withdrawType;
      const key = getWithdrawPathPreviewKey(
        transactionConfirmationRequestParams,
        path,
      );
      if (pending.has(key) || cache.has(key)) return;
      pending.add(key);
      void fetchTransactionConfirmation(amountForRequest, path)
        .then((confirmation) => {
          if (active && confirmation)
            cache.set(key, { at: Date.now(), confirmation });
        })
        .catch(() => {
          // A failed speculative request is retried through the normal quote path.
        })
        .finally(() => pending.delete(key));
    });
    return () => {
      active = false;
    };
  }, [
    accountAddress,
    accountId,
    amountForRequest,
    areWithdrawAssetsReady,
    fetchTransactionConfirmation,
    isCancelWithdrawal,
    isDisabled,
    isTransactionConfirmationCurrent,
    networkId,
    selectedWithdrawType,
    transactionConfirmationRequestParams,
    transactionLayout,
    withdrawPathConfirmBoxes,
  ]);

  useLayoutEffect(() => {
    onPressRef.current = onPress;
    fetchTransactionConfirmationRef.current = fetchTransactionConfirmation;
  }, [fetchTransactionConfirmation, onPress]);

  const debouncedFetchTransactionConfirmation = useDebouncedCallback(
    async ({
      amount,
      requestId,
      requestKey,
      requestScope,
      withdrawType,
    }: {
      amount?: string;
      requestId: number;
      requestKey: string;
      requestScope: string;
      withdrawType?: IEarnWithdrawType;
    }) => {
      let quoteSucceeded = false;
      try {
        const resp = await fetchTransactionConfirmation(
          amount || '0',
          withdrawType,
        );
        if (
          !isLatestTransactionConfirmationRequest({
            requestId,
            requestKey,
            latestRequestId: transactionConfirmationRequestIdRef.current,
            latestRequestKey: transactionConfirmationRequestKeyRef.current,
          })
        ) {
          return;
        }
        setTransactionConfirmation(resp);
        if (
          resp &&
          amount &&
          new BigNumber(amount).gt(0) &&
          networkId &&
          providerName
        ) {
          keepWithdrawWaysOutShape({
            networkId,
            providerName,
            symbol: actionSymbol,
            vault: shouldSendProtocolVault ? protocolVault : undefined,
            confirmation: resp,
          });
        }
        setResolvedRequestKey(requestKey);
        quoteSucceeded = Boolean(resp);
        if (isEtherFiShareWithdrawal)
          setResolvedQuoteScope(resp ? requestScope : undefined);
        if (resp && amount && Number(amount) > 0) {
          onQuoteReset?.();
        }
      } catch {
        // The previous snapshot remains internal and cannot enable submission.
      } finally {
        if (
          isLatestTransactionConfirmationRequest({
            requestId,
            requestKey,
            latestRequestId: transactionConfirmationRequestIdRef.current,
            latestRequestKey: transactionConfirmationRequestKeyRef.current,
          })
        ) {
          setQuoteSettlement({
            key: requestKey,
            status: quoteSucceeded ? 'succeeded' : 'failed',
          });
          setTransactionConfirmationLoading(false);
        }
      }
    },
    350,
  );

  useEffect(() => {
    transactionConfirmationRequestIdRef.current += 1;
    const requestId = transactionConfirmationRequestIdRef.current;
    // OK-59850: an empty / "0" / "0.000" field used to reach the server here.
    // isInvalidAmount only rejects NaN and a trailing dot, and the fetch itself
    // falls back to '0', so clearing the input still issued a request and lit
    // the spinner (quoteLoading covers this flag too). The server resolves the
    // withdraw path on-chain regardless of how small the amount is, so the wait
    // was real — and nothing it returns for a non-positive amount is rendered.
    // Cancelling a queued withdrawal is the one flow with no amount to enter,
    // so it still has to be quoted.
    const isQuotableAmount =
      isCancelWithdrawal ||
      (!isInvalidAmount(amountForRequest) &&
        new BigNumber(amountForRequest).isGreaterThan(0));

    if (!isQuotableAmount || !areWithdrawAssetsReady || isDisabled) {
      // Bumping the id above already invalidates anything in flight; the
      // previous run's cleanup cancelled any pending debounce.
      setTransactionConfirmationLoading(false);
      return undefined;
    }

    if (isEtherFiShareWithdrawal) {
      setQuoteSettlement({
        key: transactionConfirmationRequestKey,
        status: 'pending',
      });
    }
    setTransactionConfirmationLoading(true);
    setQuoteSettlement({
      key: transactionConfirmationRequestKey,
      status: 'pending',
    });
    void debouncedFetchTransactionConfirmation({
      amount: amountForRequest,
      requestId,
      requestKey: transactionConfirmationRequestKey,
      requestScope: quoteScope,
      withdrawType: selectedWithdrawType,
    });
    return () => {
      if (transactionConfirmationRequestIdRef.current === requestId) {
        transactionConfirmationRequestIdRef.current += 1;
      }
      debouncedFetchTransactionConfirmation.cancel();
    };
  }, [
    amountForRequest,
    areWithdrawAssetsReady,
    isDisabled,
    debouncedFetchTransactionConfirmation,
    isCancelWithdrawal,
    isEtherFiShareWithdrawal,
    selectedWithdrawType,
    transactionConfirmationRequestKey,
    quoteScope,
  ]);

  const { quoteRefreshing, handleLocalRefreshQuote } = useQuoteRefresh({
    enabled: enableQuoteRefresh,
    refreshKey,
    amountValue: amountForRequest,
    fetchTransactionConfirmation,
    setTransactionConfirmation,
    onQuoteReset,
    onQuoteRefreshingChange,
  });

  const onChangeAmountValue = useCallback(
    (text: string, isMax = false) => {
      if (isCancelWithdrawal) {
        return false;
      }
      const value = fillLeadingZero(text);
      if (!validateAmountInputForStaking(value, decimals)) {
        return false;
      }
      const valueBN = new BigNumber(value);
      if (valueBN.isNaN()) {
        if (value === '') {
          sendScopeGuard.invalidate();
          // OK-59850 is handled by the checkAmount effect now: clearing the
          // field re-runs it, whose cleanup cancels the pending debounce and
          // whose non-checkable branch resets the loading state.
          setCheckoutAmountMessage('');
          setCheckAmountAlerts([]);
          setIgnoreAllowanceCheck(false);
          setPendingEthenaCooldownUnstake(false);
          setWithdrawProgressStep(EStakeProgressStep.approve);
          setIsEmptyHold(true);
          setAmountValue('');
          setIsMaxSelected(false);
          withdrawAllRef.current = false;
        }
        return value === '';
      }
      const isOverflowDecimals = Boolean(
        decimals &&
        Number(decimals) > 0 &&
        countDecimalPlaces(value) > decimals,
      );
      if (isOverflowDecimals) {
        setAmountValue((oldValue) => oldValue);
      } else {
        if (value !== amountValue || isMax !== isMaxSelected) {
          sendScopeGuard.invalidate();
        }
        setIgnoreAllowanceCheck(false);
        setPendingEthenaCooldownUnstake(false);
        setWithdrawProgressStep(EStakeProgressStep.approve);
        if (valueBN.gt(0)) setIsEmptyHold(false);
        setAmountValue(value);
      }
      withdrawAllRef.current = !!isMax;
      setIsMaxSelected(!!isMax);
      return !isOverflowDecimals;
    },
    [decimals, isCancelWithdrawal, amountValue, isMaxSelected, sendScopeGuard],
  );

  const currentValue = useMemo<string | undefined>(() => {
    if (Number(amountValue) > 0 && Number(price) > 0) {
      return BigNumber(amountValue).multipliedBy(price).toFixed();
    }
    return undefined;
  }, [amountValue, price]);

  const onBlurAmountValue = useOnBlurAmountValue(
    typedAmountValue,
    setAmountValue,
  );

  const onMax = useCallback(() => {
    onChangeAmountValue(balance, true);
  }, [onChangeAmountValue, balance]);

  const onSelectPercentageStage = useCallback(
    (percent: number) => {
      onChangeAmountValue(
        calcPercentBalance({
          balance,
          percent,
          decimals: Math.min(decimals ?? 6, 6),
        }),
      );
    },
    [balance, decimals, onChangeAmountValue],
  );

  // Only the settled check of the amount, path and retry on screen counts:
  // pending checks hold the button even when a minimum stays visible. Pending
  // mirrors isCheckableAmount in the check effect, so it never waits for a
  // check that is not made.
  const hasCurrentCheckAmountResult =
    checkAmountSettlement.key === checkAmountLifecycleKey &&
    checkAmountSettlement.settled;
  const isCurrentCheckAmountPending = Boolean(
    !isDisabled &&
    areWithdrawAssetsReady &&
    !isCancelWithdrawal &&
    (!requiresConfirmedWithdrawal || isWithdrawPathReady) &&
    !isInvalidAmount(amountForRequest) &&
    new BigNumber(amountForRequest).isGreaterThan(0) &&
    !hasCurrentCheckAmountResult,
  );
  const availableAmount = new BigNumber(balance);
  const isOverBalance =
    !isCancelWithdrawal &&
    !isDisabled &&
    !isInvalidAmount(amountValue) &&
    availableAmount.isFinite() &&
    availableAmount.gte(0) &&
    new BigNumber(amountValue).gt(availableAmount);
  const recheckingMinimum =
    isCurrentCheckAmountPending &&
    !!minimumScope &&
    checkAmountSettlement.minimumScope === minimumScope;
  const isCheckAmountMessageError =
    isOverBalance ||
    ((hasCurrentCheckAmountResult || recheckingMinimum) &&
      amountValue.length > 0 &&
      !!checkAmountMessage);
  const amountErrorText = isOverBalance
    ? intl.formatMessage({ id: ETranslations.earn_insufficient_balance })
    : checkAmountMessage;
  const hasCurrentCheckAmountAlerts =
    hasCurrentCheckAmountResult && checkAmountAlerts.length > 0;
  // Unitas rechecks the amount after the quote selects a withdrawal path.
  // Present that verdict and the path's tips together. A failed quote must
  // still let the first check explain why the amount cannot be sent.
  const syncPathFeedback =
    isEarnDesktopDesign &&
    isProtocolExecutedWithdraw &&
    areWithdrawAssetsReady &&
    !isDisabled &&
    !isCancelWithdrawal &&
    !isOverBalance &&
    new BigNumber(amountForRequest).gt(0);
  const waitForPathVerdict =
    syncPathFeedback &&
    !checkAmountFetchFailed &&
    quoteSettlement.status === 'pending';
  const showAmountError = isCheckAmountMessageError && !waitForPathVerdict;
  const holdFormTips =
    waitForPathVerdict || (syncPathFeedback && isCurrentCheckAmountPending);

  const isDisable = useMemo<boolean>(
    () =>
      isDisabled ||
      !areWithdrawAssetsReady ||
      (requiresConfirmedWithdrawal &&
        !isCancelWithdrawal &&
        isQueuedWithdraw &&
        (!allowanceAvailable || loadingAllowance)) ||
      !!selectedWithdrawPath?.disabled ||
      (!isCancelWithdrawal &&
        (isInvalidAmount(amountValue) ||
          BigNumber(amountValue).isLessThanOrEqualTo(0))) ||
      isCheckAmountMessageError ||
      hasCurrentCheckAmountAlerts ||
      checkAmountLoading ||
      isCurrentCheckAmountPending ||
      !isWithdrawPathReady,
    [
      isDisabled,
      requiresConfirmedWithdrawal,
      areWithdrawAssetsReady,
      allowanceAvailable,
      loadingAllowance,
      amountValue,
      isCheckAmountMessageError,
      hasCurrentCheckAmountAlerts,
      checkAmountLoading,
      isCurrentCheckAmountPending,
      isCancelWithdrawal,
      isQueuedWithdraw,
      isWithdrawPathReady,
      selectedWithdrawPath?.disabled,
    ],
  );

  const withdrawalReady = Boolean(
    !isDisabled &&
    areWithdrawAssetsReady &&
    !footerActionOverride &&
    !selectedWithdrawPath?.disabled &&
    (isCancelWithdrawal ||
      (!isInvalidAmount(amountValue) &&
        new BigNumber(amountValue).isGreaterThan(0))) &&
    !isCheckAmountMessageError &&
    !hasCurrentCheckAmountAlerts &&
    !checkAmountLoading &&
    !isCurrentCheckAmountPending &&
    isWithdrawPathReady,
  );
  useLayoutEffect(() => {
    withdrawalReadyRef.current = withdrawalReady;
    if (requiresConfirmedWithdrawal && !withdrawalReady) {
      approvalSendScopeGuard.invalidate();
    }
  }, [approvalSendScopeGuard, requiresConfirmedWithdrawal, withdrawalReady]);

  const {
    isPendleLikeLayout,
    pendleAccordionItems,
    pendleTipText,
    showExpiredRefresh,
    showReceiveInput,
    effectiveReceiveInputConfig,
    receiveArrowOverlayStyle,
  } = usePendleLayoutState({
    transactionLayout,
    transactionConfirmation,
    amountValue,
    showApyDetail,
    receiveInputConfig,
    networkLogoURI: network?.logoURI,
    isQuoteExpired,
    loading: quoteLoading,
  });

  // During approve/submit flow, don't show expired refresh — the transaction is in progress.
  const effectiveShowExpiredRefresh = showExpiredRefresh && !isTransacting;

  const amountInputDisabled = useMemo(() => {
    return isDisabled || initialAmount !== undefined || isCancelWithdrawal;
  }, [isDisabled, initialAmount, isCancelWithdrawal]);

  // EtherFi shares hold a placeholder over a fee shown for this quote while
  // the next one loads
  const showFeePlaceholder =
    isEtherFiShareWithdrawal &&
    lastFeeScope === quoteScope &&
    (receiveQuoteLoading || isEstimatingFee);
  // A fee the server pays shows as sponsored and never holds the withdrawal
  // back
  const isFeeSponsored = useEarnFeeSponsored({
    accountId: accountId ?? '',
    networkId: networkId ?? '',
    sponsor: estimateFeeResp?.sponsor,
    needsApproval: Boolean(shouldApprove),
  });

  const accordionContent = useMemo(() => {
    const items: ReactElement[] = [];
    if (!isCancelWithdrawal && Number(amountValue) <= 0) {
      return items;
    }

    if (isPendleLikeLayout) {
      return pendleAccordionItems;
    }

    const showReceivePlaceholder =
      receiveQuoteLoading &&
      resolvedQuoteScope === quoteScope &&
      !!transactionConfirmationSnapshot?.receive;
    if (transactionConfirmation?.receive || showReceivePlaceholder) {
      items.push(
        <CalculationListItem key="receive">
          {showReceivePlaceholder ? (
            <>
              <XStack h="$5" ai="center">
                <Skeleton h="$3.5" w="$20" />
              </XStack>
              <XStack h="$5" ai="center">
                <Skeleton h="$3.5" w="$16" />
              </XStack>
            </>
          ) : null}
          {!showReceivePlaceholder && transactionConfirmation?.receive ? (
            <>
              <CalculationListItem.Label
                size={transactionConfirmation.receive.title.size || '$bodyMd'}
                color={transactionConfirmation.receive.title.color}
                tooltip={
                  transactionConfirmation.receive.tooltip?.type === 'text'
                    ? transactionConfirmation.receive.tooltip.data?.title?.text
                    : undefined
                }
              >
                {transactionConfirmation.receive.title.text}
              </CalculationListItem.Label>
              <EarnText
                text={transactionConfirmation.receive.description}
                size="$bodyMdMedium"
              />
            </>
          ) : null}
        </CalculationListItem>,
      );
    }
    return items;
  }, [
    amountValue,
    quoteScope,
    receiveQuoteLoading,
    isCancelWithdrawal,
    isPendleLikeLayout,
    pendleAccordionItems,
    transactionConfirmation?.receive,
    transactionConfirmationSnapshot?.receive,
    resolvedQuoteScope,
  ]);

  const currentApprovalProgress =
    approvalProgress?.scope === approvalScope
      ? approvalProgress.status
      : undefined;
  const shouldShowPendleWithdrawProgress =
    useApprove &&
    !!amountValue &&
    !isInvalidAmount(amountValue) &&
    (shouldApprove ||
      !!currentApprovalProgress ||
      withdrawProgressStep > EStakeProgressStep.approve);
  const isEthenaCooldownWithdrawPath =
    shouldShowPendleWithdrawProgress &&
    withdrawPathConfirmBoxes.length > 1 &&
    effectiveSelectedWithdrawPathIndex === 0;
  const shouldResumeEthenaCooldownUnstake =
    isEthenaCooldownWithdrawPath && pendingEthenaCooldownUnstake;

  // The ways that bring in the coin the fee is short of (WAYS-01), in place
  // of the old top-up hint: the desktop design's, and the phone withdraw
  // sheet's once it ships; until then native keeps its fee row. A non-EVM,
  // non-Solana fee (Babylon's) is never short
  const canUseFeeWays = usesWithdrawRedesign && !isDisabled;
  const feeShortfall = useEarnFeeShortfall({
    accountId,
    networkId,
    feePayerAddress: estimateFeeResult?.feePayerAddress,
    feeFiatValue:
      estimateFeeResult?.feeFundingKey === feeFundingKey &&
      (!isEtherFiShareWithdrawal || isTransactionConfirmationCurrent)
        ? estimateFeeResp?.feeFiatValue
        : undefined,
    isSponsored: isFeeSponsored,
    enabled: canUseFeeWays,
  });
  const feeShortReason = useEarnFeeShortReason(feeShortfall.feeShortfall);
  const feeWays = useEarnWays({
    need: feeShortfall.need,
    purpose: 'fee',
    refresh: feeShortfall.refresh,
    isCurrent: sendScopeGuard.isCurrent,
    verifyCurrent: actionGuard?.verifyBeforeAction,
    enabled: canUseFeeWays,
  });
  const isFeeShort = canUseFeeWays && feeShortfall.isFeeShort;
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  // On native the modal's form types its amount on the in-app keypad instead
  // of the system keyboard; a form whose button stands inline, or one that
  // lists stakes in the amount's place, keeps the system keyboard. The keypad
  // comes up over the steps and the button only while the amount is being
  // typed (OK-70031). 100% is Max, the whole balance
  const isInAppKeypad = platformEnv.isNative && !isActionInline && !amountSlot;
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad,
    testIDPrefix: 'earn-withdraw-amount',
    value: typedAmountValue,
    onChange: onChangeAmountValue,
    maxDecimals: decimals ?? 6,
    balance,
    onSelectStage: (stage) =>
      stage === 100 ? onMax() : onSelectPercentageStage(stage),
    tokenSymbol: inputSymbol,
    disabled: amountInputDisabled || isTransacting,
  });

  const confirmText = useMemo(() => {
    if (shouldApprove) {
      // One tap covers both steps when the protocol submits the redeem request
      // itself after the approve (OK-66931).
      return isProtocolExecutedWithdraw
        ? ETranslations.earn_approve_and_withdraw__action
        : ETranslations.global_approve;
    }
    if (effectiveShowExpiredRefresh) return ETranslations.global_refresh;
    if (shouldResumeEthenaCooldownUnstake) return ETranslations.defi_unstake;
    if (isCancelWithdrawal) return ETranslations.global_confirm;
    if (withdrawalAction === 'swap') return ETranslations.global_swap;
    return ETranslations.global_withdraw;
  }, [
    shouldApprove,
    isProtocolExecutedWithdraw,
    effectiveShowExpiredRefresh,
    shouldResumeEthenaCooldownUnstake,
    isCancelWithdrawal,
    withdrawalAction,
  ]);

  const onWithdrawPress = useCallback(() => {
    void onPress();
  }, [onPress]);

  const confirmOnPress = useMemo(() => {
    if (shouldApprove) return onApprove;
    if (effectiveShowExpiredRefresh) return handleLocalRefreshQuote;
    return onWithdrawPress;
  }, [
    shouldApprove,
    effectiveShowExpiredRefresh,
    onApprove,
    handleLocalRefreshQuote,
    onWithdrawPress,
  ]);

  const actionIdentity = [
    accountId,
    accountAddress,
    networkId,
    providerName,
    protocolVault,
    // Two stakes of the same amount are two withdrawals: a press waiting on
    // one stake's answers never goes for the stake picked after it
    identity,
    amountForRequest,
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    initialWithdrawType,
    effectiveSelectedWithdrawPathIndex,
    approveType,
  ].join('|');
  const confirmLoading = useMemo(() => {
    if (shouldApprove)
      return (
        loadingAllowance ||
        approving ||
        (isEtherFiShareWithdrawal &&
          (receiveQuoteLoading ||
            checkAmountLoading ||
            isCurrentCheckAmountPending))
      );
    if (effectiveShowExpiredRefresh) return quoteRefreshing;
    return (
      loading ||
      checkAmountLoading ||
      receiveQuoteLoading ||
      isCurrentCheckAmountPending ||
      (requiresEarnWithdrawPath && transactionConfirmationLoading)
    );
  }, [
    shouldApprove,
    effectiveShowExpiredRefresh,
    loadingAllowance,
    approving,
    isEtherFiShareWithdrawal,
    receiveQuoteLoading,
    isCurrentCheckAmountPending,
    quoteRefreshing,
    loading,
    checkAmountLoading,
    requiresEarnWithdrawPath,
    transactionConfirmationLoading,
  ]);

  // A fee the wallet can't pay holds both steps; the fee's ways take the
  // button meanwhile
  const confirmDisabled = useMemo(() => {
    if (shouldApprove) return isDisable || isFeeShort;
    if (effectiveShowExpiredRefresh) return false;
    return isDisable || isFeeShort;
  }, [shouldApprove, effectiveShowExpiredRefresh, isDisable, isFeeShort]);

  // The amount on screen is fine as far as the form can tell, and what the
  // button waits for is on its way (the check, the ways out, the quote, the
  // allowance): it keeps its look through that (QA 050)
  // An EtherFi share withdrawal keeps its own button: it is held through
  // its quote and check by design, and nothing of an older quote may show
  const isCheckingAmount = Boolean(
    !isEtherFiShareWithdrawal &&
    !isDisabled &&
    areWithdrawAssetsReady &&
    !isCancelWithdrawal &&
    !isTransacting &&
    !isInvalidAmount(amountValue) &&
    new BigNumber(amountValue).gt(0) &&
    !isOverBalance &&
    (checkAmountLoading ||
      isCurrentCheckAmountPending ||
      receiveQuoteLoading ||
      quoteLoading ||
      loadingAllowance ||
      (requiresEarnWithdrawPath && transactionConfirmationLoading) ||
      quoteSettlement.key !== transactionConfirmationRequestKey ||
      quoteSettlement.status === 'pending'),
  );
  const guardedAction = useEarnActionGuard({
    isChecking: isCheckingAmount,
    action: {
      text:
        !shouldApprove &&
        !effectiveShowExpiredRefresh &&
        !shouldResumeEthenaCooldownUnstake &&
        !isCancelWithdrawal &&
        withdrawalAction === 'swap' &&
        actionLabel
          ? actionLabel
          : intl.formatMessage({ id: confirmText }),
      onPress: confirmOnPress,
      loading: confirmLoading,
      disabled: confirmDisabled,
    },
    override: footerActionOverride,
    guard: actionGuard,
    identity: actionIdentity,
  });
  const effectiveConfirmText = guardedAction.text;
  const effectiveConfirmOnPress = guardedAction.onPress;
  const effectiveConfirmLoading = Boolean(guardedAction.loading);
  const effectiveConfirmDisabled = Boolean(guardedAction.disabled);
  // While the fee's ways have the button it runs the way picked and says so;
  // the form's own override, the guard's step and a send or approval already
  // under way come first
  const feeWaysButton =
    canUseFeeWays &&
    feeWays.active &&
    !footerActionOverride &&
    !actionGuard?.action &&
    !isTransacting &&
    currentApprovalProgress !== 'pending'
      ? feeWays.button
      : undefined;

  // Keep previously shown figures only for the same account, market, and
  // selected path while the next quote is loading. They are never executable.
  const shownQuoteRef = useRef<
    | {
        scope: string;
        path?: IEarnWithdrawType;
        confirmation: IStakeTransactionConfirmation;
      }
    | undefined
  >(undefined);
  const summaryScope = JSON.stringify([
    quoteScope,
    transactionOutputTokenAddress,
    amountUnit,
    pendleSlippage,
    claimRefreshKey,
  ]);
  useLayoutEffect(() => {
    if (
      shownQuoteRef.current &&
      (shownQuoteRef.current.scope !== summaryScope ||
        shownQuoteRef.current.path !== selectedWithdrawType)
    ) {
      shownQuoteRef.current = undefined;
    }
    if (
      !holdFormTips &&
      isTransactionConfirmationCurrent &&
      transactionConfirmation
    ) {
      shownQuoteRef.current = {
        scope: summaryScope,
        path: selectedWithdrawType,
        confirmation: transactionConfirmation,
      };
    }
  }, [
    holdFormTips,
    summaryScope,
    selectedWithdrawType,
    isTransactionConfirmationCurrent,
    transactionConfirmation,
  ]);
  const heldConfirmation =
    shownQuoteRef.current?.scope === summaryScope &&
    shownQuoteRef.current.path === selectedWithdrawType
      ? shownQuoteRef.current.confirmation
      : undefined;
  const isSummaryUpdating = Boolean(
    !isDisabled &&
    areWithdrawAssetsReady &&
    !isCancelWithdrawal &&
    !isInvalidAmount(amountValue) &&
    new BigNumber(amountValue).gt(0) &&
    (receiveQuoteLoading ||
      quoteLoading ||
      quoteSettlement.key !== transactionConfirmationRequestKey ||
      quoteSettlement.status === 'pending'),
  );
  const pathPreview = isSummaryUpdating
    ? getFreshWithdrawPathPreview(
        pathPreviewRef.current,
        transactionConfirmationRequestKey,
        Date.now(),
      )
    : undefined;
  // An amount over the balance can't be sent: the line under the box says
  // so, and the form says nothing of what it would bring (QA 049: the result
  // and the server's notes stood for an amount no one holds)
  const displayConfirmation = isOverBalance
    ? undefined
    : ((isTransactionConfirmationCurrent
        ? transactionConfirmation
        : undefined) ??
      pathPreview ??
      (isSummaryUpdating || isEmptyHold ? heldConfirmation : undefined));
  // The tips of the answer on screen: this amount's or, while the next one
  // is on its way, the last one's, as the result and the rows under them
  // hold. Read from the current answer alone they left with every keystroke
  // and came back a second later, the rows jumping up and down (QA 096).
  // Held, a tip takes no press, as a held way takes none (WD-04)
  const shownTips = getWithdrawFormTips(
    holdFormTips ? heldConfirmation : displayConfirmation,
    effectiveSelectedWithdrawPathIndex,
  );
  const isShownTipHeld = holdFormTips || !isTransactionConfirmationCurrent;
  const displaySelectedPath =
    displayConfirmation?.withdrawPath?.data?.confirmBoxes?.find(
      (box) => box.withdrawType === selectedWithdrawType,
    );

  const showWithdrawPathPlaceholder =
    receiveQuoteLoading && resolvedQuoteScope === quoteScope;
  // The ways the last current answer showed for this scope stay while the
  // next answer is on its way (a way picked, a digit typed), not pressable,
  // rather than leaving and coming back (WD-04). Submission still waits for
  // the current answer
  const shownWaysRef = useRef<
    { scope: string; boxes: IWithdrawPathBox[] } | undefined
  >(undefined);
  useLayoutEffect(() => {
    if (shownWaysRef.current?.scope !== summaryScope) {
      shownWaysRef.current = undefined;
    }
    if (isTransactionConfirmationCurrent) {
      shownWaysRef.current =
        withdrawPathConfirmBoxes.length > 1
          ? { scope: summaryScope, boxes: withdrawPathConfirmBoxes }
          : undefined;
    }
  }, [
    isTransactionConfirmationCurrent,
    summaryScope,
    withdrawPathConfirmBoxes,
  ]);
  const isWaysHeld = Boolean(
    requiresEarnWithdrawPath &&
    !isEtherFiShareWithdrawal &&
    !isTransactionConfirmationCurrent &&
    isSummaryUpdating &&
    shownWaysRef.current?.scope === summaryScope &&
    shownWaysRef.current.boxes === withdrawPathConfirmBoxes,
  );
  const showWithdrawPathSummary =
    (!requiresEarnWithdrawPath ||
      isTransactionConfirmationCurrent ||
      showWithdrawPathPlaceholder ||
      isWaysHeld) &&
    (withdrawPathConfirmBoxes.length > 1 ||
      (showSingleWithdrawPath && withdrawPathConfirmBoxes.length === 1)) &&
    !!selectedWithdrawPath;

  // The ways before an amount (B17), behind the server's switch: read while
  // the box is empty; the quote takes over once there is an amount
  const isAmountEmpty = !new BigNumber(amountValue).gt(0);
  const previewVault = shouldSendProtocolVault ? protocolVault : undefined;
  const waysPreviewScope =
    usesWithdrawRedesign &&
    isAmountEmpty &&
    !isCancelWithdrawal &&
    !isDisabled &&
    areWithdrawAssetsReady &&
    networkId &&
    providerName &&
    actionSymbol &&
    accountAddress
      ? JSON.stringify([
          networkId,
          providerName,
          actionSymbol,
          previewVault,
          accountAddress,
          claimRefreshKey,
        ])
      : undefined;
  const [waysPreview, setWaysPreview] = useState<{
    scope: string;
    ways?: IEarnWithdrawWay[];
  }>();
  useEffect(() => {
    if (!waysPreviewScope || !networkId || !providerName || !accountAddress)
      return undefined;
    let active = true;
    void (async () => {
      let ways: IEarnWithdrawWay[] | undefined;
      try {
        ways = await backgroundApiProxy.serviceStaking.getWithdrawWays({
          networkId,
          provider: providerName,
          symbol: actionSymbol,
          vault: previewVault,
          accountAddress,
        });
      } catch {
        ways = undefined;
      }
      if (active) setWaysPreview({ scope: waysPreviewScope, ways });
    })();
    return () => {
      active = false;
    };
  }, [
    accountAddress,
    actionSymbol,
    networkId,
    previewVault,
    providerName,
    waysPreviewScope,
  ]);
  const previewWays =
    waysPreviewScope && waysPreview?.scope === waysPreviewScope
      ? waysPreview.ways
      : undefined;
  const previewBoxes = useMemo<IWithdrawPathBox[]>(
    () =>
      (previewWays ?? []).map((way) => {
        const wait = getWithdrawWayWaitText(intl, way.waitSeconds);
        const reason = way.reason?.trim();
        return {
          // Interim until earn_withdraw_way_instant__title and
          // earn_withdraw_way_queued__title land
          title: {
            text: intl.formatMessage({
              id:
                way.withdrawType === 'instant'
                  ? ETranslations.content__fast
                  : ETranslations.global_standard,
            }),
          },
          description: { text: '' },
          subtitle: wait ? { text: wait } : undefined,
          subtitleDescription: getWithdrawWayFeeText(intl, way.feeRate),
          withdrawType: way.withdrawType,
          disabled: way.disabled,
          tip:
            way.disabled && reason
              ? { type: 'info', text: { text: reason } }
              : undefined,
        };
      }),
    [intl, previewWays],
  );
  const showPreviewWays = previewBoxes.length > 1;
  // A pick before an amount carries into the quote, as a pick in its rows
  // does
  // The pick lives in manualWithdrawTypeRef; the revision draws it again
  const [, setPreviewPickRevision] = useState(0);
  const previewManualIndex = manualWithdrawTypeRef.current
    ? previewBoxes.findIndex(
        (box) =>
          box.withdrawType === manualWithdrawTypeRef.current && !box.disabled,
      )
    : -1;
  const previewSelectedIndex =
    previewManualIndex >= 0
      ? previewManualIndex
      : Math.max(
          previewBoxes.findIndex((box) => !box.disabled),
          0,
        );
  const handleSelectPreviewWay = useCallback(
    (index: number) => {
      const box = previewBoxes[index];
      if (!box || box.disabled) return;
      manualWithdrawTypeRef.current = box.withdrawType;
      setPreviewPickRevision((revision) => revision + 1);
    },
    [previewBoxes],
  );
  const showWithdrawPathRows =
    showWithdrawPathSummary &&
    withdrawPathConfirmBoxes.length > 1 &&
    (!showWithdrawPathPlaceholder || isWaysHeld) &&
    !showPreviewWays;
  // Before the first answer for a typed amount, the shape this vault's ways
  // had last time stands in; never for an empty amount, a form that sends
  // nothing, or once an answer is in, with or without ways (WD-07)
  const providerWaysOut =
    isSummaryUpdating &&
    !isTransactionConfirmationCurrent &&
    !transactionConfirmationSnapshot &&
    networkId &&
    providerName
      ? readFirstFrame<IWithdrawPathBox[]>(
          buildWithdrawWaysOutKey({
            networkId,
            providerName,
            symbol: actionSymbol,
            vault: previewVault,
          }),
          { orOlder: true },
        )
      : undefined;
  const waysOutStandIn =
    providerWaysOut && providerWaysOut.length > 1 ? providerWaysOut : undefined;

  const isPendleSell =
    isPendleLikeLayout && !isCancelWithdrawal && withdrawalAction === 'swap';
  const summaryConfirmation =
    displayConfirmation ?? (isPendleSell ? pendleSellTitlesQuote : undefined);
  const pendleDisplayRows = usePendleTransactionDetails({
    transactionConfirmation: summaryConfirmation,
    amountValue,
    isPendleLikeLayout,
    placeholder: !displayConfirmation,
  });
  const receiveLabel = intl.formatMessage({
    id: ETranslations.swap_review_you_receive,
  });
  const outcome: IEarnOutcome | undefined = isPendleLikeLayout
    ? undefined
    : {
        label: isCancelWithdrawal
          ? summaryConfirmation?.title?.text?.trim() || receiveLabel
          : receiveLabel,
        tooltip: summaryConfirmation?.tooltip,
        values: (() => {
          const values: IEarnOutcomeValue[] = [];
          const pathAmountText = displayConfirmation
            ? displaySelectedPath?.description
            : undefined;
          if (pathAmountText?.text?.trim()) {
            const pathAmount = new BigNumber(
              earnUtils.extractAmountFromText(pathAmountText),
            );
            // What comes out is priced as the token it is: a share withdrawal
            // pays out another token than the share typed
            const receivePrice =
              amountUnit === 'shares'
                ? receiveInputConfig?.price
                : (receiveInputConfig?.price ?? price);
            values.push({
              main: pathAmountText.text.trim(),
              suffix:
                Number(receivePrice) > 0 && pathAmount.gt(0)
                  ? numberFormat(
                      pathAmount.times(receivePrice ?? 0).toFixed(),
                      {
                        formatter: 'value',
                        formatterOptions: { currency: symbol },
                      },
                    )
                  : undefined,
            });
          } else if (displayConfirmation) {
            values.push(
              ...buildRewardsOutcome({
                transactionConfirmation: displayConfirmation,
                placeholderLabel: receiveLabel,
              }).values,
            );
          }
          return values;
        })(),
        isEarning: false,
      };
  let summaryFootnote: ReactNode;
  if (pendleTipText) {
    summaryFootnote = (
      <EarnText
        text={pendleTipText}
        size="$bodySm"
        color={pendleTipText.color ?? '$textInfo'}
      />
    );
  } else if (isPendleSell && !displayConfirmation) {
    summaryFootnote = (
      <EarnText
        text={pendleSellTitlesQuote.tip?.text}
        size="$bodySm"
        color="$textInfo"
      />
    );
  }
  const quoteScopeRef = useRef(quoteScope);
  useLayoutEffect(() => {
    quoteScopeRef.current = quoteScope;
  }, [quoteScope]);
  useEffect(
    () => () => {
      let changed = false;
      pendingClaimsRef.current.forEach((entry, key) => {
        if (entry.scope === quoteScope) {
          entry.controller.abort();
          pendingClaimsRef.current.delete(key);
          changed = true;
        }
      });
      if (changed) {
        setPendingClaimsRevision((rev) => rev + 1);
      }
    },
    [quoteScope],
  );
  const isClaimTxPending = Array.from(pendingClaimsRef.current.values()).some(
    (entry) => entry.scope === quoteScope,
  );
  const handleClaimed = useCallback(() => {
    setClaimRefreshKey((key) => {
      const next = key + 1;
      setAwaitingClaimRefreshKey(next);
      return next;
    });
  }, []);
  const handleClaimSubmitted = useCallback(
    ({
      txid,
      accountId: claimAccountId,
      networkId: claimNetworkId,
      expectedAccountAddress,
    }: {
      txid: string;
      accountId: string;
      networkId: string;
      expectedAccountAddress?: string;
    }) => {
      const trimmedTxid = txid.trim();
      const normalizedTxid = trimmedTxid.toLowerCase();
      if (!normalizedTxid) return;
      const submittedScope = quoteScopeRef.current;
      const claimKey = `${submittedScope}::${normalizedTxid}`;
      if (pendingClaimsRef.current.has(claimKey)) {
        return;
      }
      const controller = new AbortController();
      pendingClaimsRef.current.set(claimKey, {
        scope: submittedScope,
        txid: normalizedTxid,
        controller,
      });
      setPendingClaimsRevision((rev) => rev + 1);
      void (async () => {
        try {
          const finalStatus = await waitForTxFinalStatus({
            accountId: claimAccountId,
            networkId: claimNetworkId,
            txid: trimmedTxid,
            expectedAccountAddress,
            signal: controller.signal,
          });
          if (
            !controller.signal.aborted &&
            pendingClaimsRef.current.get(claimKey)?.controller === controller &&
            quoteScopeRef.current === submittedScope &&
            finalStatus === EOnChainHistoryTxStatus.Success
          ) {
            handleClaimed();
          }
        } finally {
          if (
            pendingClaimsRef.current.get(claimKey)?.controller === controller
          ) {
            pendingClaimsRef.current.delete(claimKey);
            setPendingClaimsRevision((rev) => rev + 1);
          }
        }
      })();
    },
    [handleClaimed],
  );
  const hasSettledClaimRefresh =
    awaitingClaimRefreshKey !== undefined &&
    claimRefreshKey >= awaitingClaimRefreshKey &&
    (isAmountEmpty
      ? !waysPreviewScope || waysPreview?.scope === waysPreviewScope
      : isTransactionConfirmationCurrent);
  useEffect(() => {
    if (hasSettledClaimRefresh) {
      setAwaitingClaimRefreshKey(undefined);
    }
  }, [hasSettledClaimRefresh]);
  const isClaimRefreshing =
    awaitingClaimRefreshKey !== undefined && !hasSettledClaimRefresh;
  const isClaimBusy = isClaimTxPending || isClaimRefreshing;
  // A single way's claim, on its own line under the result it holds back,
  // Claim on it whatever its state (WD-16, P0R-4)
  const claimRows =
    usesWithdrawRedesign &&
    isTransactionConfirmationCurrent &&
    !showWithdrawPathRows
      ? withdrawPathConfirmBoxes.flatMap((box, index) =>
          getClaimTipButton(box.tip) && protocolInfo && tokenInfo
            ? [
                <WithdrawPathClaim
                  key={`claim-${box.withdrawType ?? index}`}
                  hitSlop={smallButtonHitSlop}
                  placement="line"
                  testID={`earn-withdraw-claim-${box.withdrawType ?? index}`}
                  lineTestID="earn-withdraw-claim-line"
                  tip={box.tip}
                  protocolInfo={protocolInfo}
                  tokenInfo={tokenInfo}
                  isLocked={isActionLocked || isClaimBusy}
                  isClaimPending={isClaimBusy}
                  onClaimed={handleClaimed}
                  onClaimSubmitted={handleClaimSubmitted}
                />,
              ]
            : [],
        )
      : [];
  const summaryRows = (() => {
    const rows: ReactElement[] = [...claimRows];
    if (isPendleLikeLayout) {
      (summaryConfirmation?.rewards ?? []).forEach((reward, index) => {
        if (!reward.title?.text?.trim()) return;
        rows.push(
          <EarnFormRow
            key={`pendle-reward-${index}`}
            label={reward.title.text}
            tooltip={reward.tooltip}
            value={
              displayConfirmation ? (
                <EarnText
                  text={reward.description}
                  size="$bodyMdMedium"
                  textAlign="right"
                />
              ) : undefined
            }
          />,
        );
      });
      rows.push(...pendleDisplayRows);
    } else {
      rows.push(
        ...buildRewardNoteRows({
          transactionConfirmation: summaryConfirmation,
          withoutValues: !displayConfirmation,
        }),
      );
      // Before an amount, a single way's wait (B17)
      const singleWayWait =
        previewWays?.length === 1
          ? getWithdrawWayWaitText(intl, previewWays[0]?.waitSeconds, {
              upTo: true,
            })
          : undefined;
      if (singleWayWait) {
        rows.push(
          <EarnFormRow
            key="withdraw-way-preview"
            // Interim until earn_withdraw_claim_available__title ('Claim
            // available') lands
            label={intl.formatMessage({ id: ETranslations.earn_claimable })}
            value={
              <SizableText size="$bodyMdMedium" textAlign="right">
                {singleWayWait}
              </SizableText>
            }
          />,
        );
      }
      if (
        withdrawPathConfirmBoxes.length === 1 &&
        displaySelectedPath &&
        !(
          displaySelectedPath.withdrawType === 'instant' &&
          displaySelectedPath.subtitleDescription?.color === '$textSuccess'
        )
      ) {
        rows.push(
          <EarnFormRow
            key="withdraw-path"
            label={displaySelectedPath.title.text}
            value={
              <YStack ai="flex-end">
                {displaySelectedPath.subtitle?.text ? (
                  <SizableText size="$bodyMdMedium" textAlign="right">
                    {displaySelectedPath.subtitle.text}
                  </SizableText>
                ) : null}
                {displaySelectedPath.subtitleDescription?.text ? (
                  <SizableText
                    size="$bodySm"
                    color={
                      displaySelectedPath.subtitleDescription.color ||
                      '$textSubdued'
                    }
                    textAlign="right"
                  >
                    {displaySelectedPath.subtitleDescription.text}
                  </SizableText>
                ) : null}
              </YStack>
            }
          />,
        );
      }
      const liquidity = summaryConfirmation?.availableLiquidity;
      // Before an amount, what the way picked can pay out now
      const previewLiquidity =
        previewWays?.[previewSelectedIndex]?.availableLiquidity;
      if (liquidity) {
        rows.push(
          <EarnFormRow
            key="available-liquidity"
            label={liquidity.title.text}
            tooltip={liquidity.tooltip}
            value={
              <EarnText
                text={liquidity.description}
                size="$bodyMdMedium"
                textAlign="right"
              />
            }
          />,
        );
      } else if (previewLiquidity) {
        rows.push(
          <EarnFormRow
            key="available-liquidity"
            label={intl.formatMessage({
              id: ETranslations.defi_available_liquidity,
            })}
            value={
              <NumberSizeableText
                size="$bodyMdMedium"
                formatter="balance"
                formatterOptions={{ tokenSymbol: inputSymbol }}
              >
                {previewLiquidity}
              </NumberSizeableText>
            }
          />,
        );
      }
      // The server's Receive row says again what You receive already shows
      // from the selected way: kept only where it says something else
      const pathReceiveText = displayConfirmation
        ? displaySelectedPath?.description?.text?.trim()
        : undefined;
      const isReceiveRepeated =
        !isPendleLikeLayout &&
        Boolean(pathReceiveText) &&
        transactionConfirmation?.receive?.description?.text?.trim() ===
          pathReceiveText;
      if (!isReceiveRepeated) rows.push(...accordionContent);
    }
    if (!usesWithdrawRedesign) {
      const hasInlineFee =
        (isCancelWithdrawal || Number(amountValue) > 0) &&
        (showFeePlaceholder ||
          (estimateFeeResp &&
            (!isEtherFiShareWithdrawal || isTransactionConfirmationCurrent)));
      if (hasInlineFee) {
        rows.push(
          <EstimateNetworkFee
            key="network-fee"
            estimateFeeResp={estimateFeeResp}
            isSponsored={!showFeePlaceholder && isFeeSponsored}
            loading={showFeePlaceholder}
            isVisible
          />,
        );
      } else if (
        !earnUtils.isLidoProvider({ providerName: providerName ?? '' })
      ) {
        rows.push(
          <EarnFormRow
            key="network-fee"
            label={intl.formatMessage({
              id: ETranslations.global_est_network_fee,
            })}
            isLoading={isSummaryUpdating}
          />,
        );
      }
    }
    return rows;
  })();
  // Claim and Cancel stay in their rows while the ways are held, disabled,
  // so a held way keeps its look between answers
  const canInlinePathClaim = (box: IWithdrawPathBox) =>
    Boolean(
      (isTransactionConfirmationCurrent || isWaysHeld) &&
      showWithdrawPathRows &&
      getClaimTipButton(box.tip) &&
      protocolInfo &&
      tokenInfo,
    );

  const amountBox = (
    <Stack
      position="relative"
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      opacity={amountInputDisabled ? 0.7 : 1}
    >
      <StakingAmountInput
        title={
          inputTitle ||
          intl.formatMessage({ id: ETranslations.global_withdraw })
        }
        disabled={amountInputDisabled}
        hasError={showAmountError}
        value={typedAmountValue}
        onChange={onChangeAmountValue}
        onBlur={onBlurAmountValue}
        tokenSelectorTriggerProps={{
          selectedTokenImageUri: withdrawInputToken
            ? withdrawInputToken.logoURI
            : tokenImageUri,
          selectedTokenSymbol: inputSymbol,
          selectedNetworkImageUri: network?.logoURI,
        }}
        inputProps={{
          placeholder: '0',
          autoFocus: !amountInputDisabled,
        }}
        balanceProps={{
          value: balance,
          iconText: intl.formatMessage({
            id: ETranslations.global_available,
          }),
          onPress: onMax,
        }}
        valueProps={{
          value: currentValue,
          currency: symbol,
        }}
        enableMaxAmount
        usePercentageKeyboardAccessory
        {...amountKeypad.inputProps}
        onSelectPercentageStage={onSelectPercentageStage}
      />
      {amountInputDisabled ? (
        <Stack position="absolute" w="100%" h="100%" zIndex={1} />
      ) : null}
    </Stack>
  );

  const retryLabel = intl.formatMessage({ id: ETranslations.global_retry });
  const renderRetry = (testID: string, handleRetry: () => void) => (
    <Button
      testID={testID}
      size="small"
      variant="tertiary"
      hitSlop={smallButtonHitSlop}
      onPress={handleRetry}
    >
      {retryLabel}
    </Button>
  );
  // The fee over the button on every platform (WD-12): a dash until there is
  // something to send, and for Lido, whose fee can't be estimated before its
  // permit is signed (WD-13); why it can't be paid, or the balance a way is
  // bringing its coin from; Retry where the estimate failed
  const canEstimateFee =
    !isDisabled &&
    !skipWithdrawFeeEstimate &&
    (isCancelWithdrawal ||
      (new BigNumber(amountValue).gt(0) && !isOverBalance));
  const shownFeeFiatValue =
    !showFeePlaceholder &&
    estimateFeeResp &&
    (!isEtherFiShareWithdrawal || isTransactionConfirmationCurrent)
      ? estimateFeeResp.feeFiatValue
      : undefined;
  const feeRowState = resolveEarnFeeRowState({
    canEstimate: canEstimateFee,
    isLoading:
      Boolean(isFeeEstimateLoading) || showFeePlaceholder || isSummaryUpdating,
    feeFiatValue: shownFeeFiatValue,
    isSponsored: isFeeSponsored,
    isFunding:
      canUseFeeWays && feeWays.phase === 'funding' && feeWays.purpose === 'fee',
    isFeeShort,
    isFailed: isFeeEstimateFailed,
  });
  let feeValue: ReactNode;
  if (feeRowState === 'failed') {
    feeValue = renderRetry('earn-withdraw-network-fee-retry', retryFeeEstimate);
  } else if (feeRowState === 'sponsored') {
    feeValue = (
      <SizableText size="$bodyMdMedium" color="$textSuccess">
        {intl.formatMessage({
          id: ETranslations.wallet_onekey_sponsored__title,
        })}
      </SizableText>
    );
  } else if (feeRowState === 'short') {
    feeValue = <EarnFeeShortReason>{feeShortReason}</EarnFeeShortReason>;
  } else if (feeRowState === 'funding') {
    feeValue = <EarnWaysFundingValue ways={feeWays} />;
  } else if (feeRowState === 'amount' && Number(shownFeeFiatValue) > 0) {
    feeValue = (
      <NumberSizeableText
        size="$bodyMdMedium"
        formatter="value"
        formatterOptions={{ currency: symbol }}
      >
        {shownFeeFiatValue}
      </NumberSizeableText>
    );
  }
  const feeRow = (
    <EarnFormRow
      testID="earn-withdraw-network-fee"
      label={intl.formatMessage({ id: ETranslations.global_est_network_fee })}
      isLoading={feeRowState === 'loading'}
      value={feeValue}
    />
  );
  // In a window the row is there while it has something to show: before an
  // amount it would be its label over a dash (QA 048). A page's form holds
  // the row's place
  const showsFootFee =
    !isInModalContext ||
    showsEarnFeeRow({ state: feeRowState, feeFiatValue: shownFeeFiatValue });
  const showsFeeWaysRow = canUseFeeWays && feeWays.visible;

  // What the form has to say sits on a line under the amount or the ways,
  // never in a page banner (WD-16): a problem with the amount or with a read
  // the form needs, with Retry where one helps (GLOBAL-12), then the server's
  // warnings, then its tips
  const formLines: ReactElement[] = [];
  const amountErrorLine =
    showAmountError && amountErrorText ? (
      <WithdrawFormLine
        key="amount-error"
        testID="earn-amount-error"
        type="critical"
        text={amountErrorText}
        action={
          // Over the balance, asking the server again changes nothing
          checkAmountFetchFailed && !isOverBalance
            ? renderRetry('earn-amount-error-retry', () =>
                setCheckAmountRetrySequence((n) => n + 1),
              )
            : undefined
        }
      />
    ) : null;
  // Keep a balance error next to the amount, above the protocol card.
  const showErrorByAmount = isOverBalance && Boolean(offerSwitch);
  const showLegacyAmountError = isCheckAmountMessageError && !showErrorByAmount;
  if (amountErrorLine && !showErrorByAmount) {
    formLines.push(amountErrorLine);
  }
  if (
    amountUnit === 'shares' &&
    !isCancelWithdrawal &&
    (withdrawAssetsStatus === 'error' || withdrawAssetsStatus === 'empty')
  ) {
    formLines.push(
      <WithdrawFormLine
        key="withdraw-assets"
        testID="earn-withdraw-assets-error"
        type="critical"
        text={intl.formatMessage({
          id:
            withdrawAssetsStatus === 'empty'
              ? ETranslations.global_no_data
              : ETranslations.global_an_error_occurred,
        })}
        action={
          onRetryWithdrawAssets
            ? renderRetry('earn-withdraw-assets-retry', onRetryWithdrawAssets)
            : undefined
        }
      />,
    );
  }
  if (requiresConfirmedWithdrawal && useApprove && allowanceError) {
    formLines.push(
      <WithdrawFormLine
        key="allowance-error"
        testID="earn-withdraw-allowance-error"
        type="critical"
        text={intl.formatMessage({
          id: ETranslations.global_an_error_occurred,
        })}
        action={renderRetry('earn-withdraw-allowance-retry', retryAllowance)}
      />,
    );
  }
  if (remainingLessThanMinAmountWarning) {
    formLines.push(
      <WithdrawFormLine
        key="min-amount"
        testID="earn-withdraw-min-amount"
        type="warning"
        text={intl.formatMessage(
          { id: ETranslations.earn_unstake_all_due_to_min_withdrawal },
          { number: minAmount, symbol: inputSymbol },
        )}
      />,
    );
  }
  if (hasCurrentCheckAmountAlerts) {
    checkAmountAlerts.forEach((alert, index) => {
      const line = getCheckAmountAlertLine(alert);
      if (!line) return;
      const link = alert.button?.data?.link;
      const linkText = alert.button?.text?.text;
      formLines.push(
        <WithdrawFormLine
          key={`check-alert-${index}`}
          testID={`earn-withdraw-check-alert-${index}`}
          type={line.type}
          text={line.text}
          description={line.description}
          action={
            link && linkText ? (
              <Button
                testID={`earn-withdraw-check-alert-link-${index}`}
                size="small"
                variant="tertiary"
                hitSlop={smallButtonHitSlop}
                onPress={() =>
                  handleOpenWebSite({
                    navigation,
                    useCurrentWindow: false,
                    webSite: {
                      url: link,
                      title: link,
                      logo: undefined,
                      sortIndex: undefined,
                    },
                  })
                }
              >
                {linkText}
              </Button>
            ) : undefined
          }
        />,
      );
    });
  }
  // A single way's tip, with no rows to carry it, then the form's tip
  [
    {
      key: 'path-tip',
      tip: showWithdrawPathRows ? undefined : shownTips.inlinePathTip,
    },
    { key: 'form-tip', tip: shownTips.formTip },
  ].forEach(({ key, tip }) => {
    const text = tip?.text?.text?.trim();
    if (!tip || !text) return;
    // The Pendle summary says it already
    if (
      key === 'form-tip' &&
      pendleTipText?.text &&
      text === pendleTipText.text.trim() &&
      !tip.button &&
      !tip.description
    )
      return;
    // A claim's tip comes on its line with Claim
    if (
      key === 'path-tip' &&
      getClaimTipButton(tip) &&
      protocolInfo &&
      tokenInfo
    )
      return;
    formLines.push(
      <WithdrawFormLine
        key={key}
        testID={`earn-withdraw-${key}`}
        type={tip.type}
        text={tip.text}
        description={tip.description}
        isHeld={isShownTipHeld}
        action={renderTipAction(tip, `earn-withdraw-${key}-action`, {
          isHeld: isShownTipHeld,
        })}
      />,
    );
  });

  // While the fee's ways have the button it runs the way picked
  const confirmButtonProps = feeWaysButton
    ? {
        onPress: () => {
          void feeWays.run();
        },
        loading: feeWaysButton.loading,
        disabled: feeWaysButton.disabled,
        ...(feeWaysButton.icon ? { icon: feeWaysButton.icon } : null),
      }
    : {
        onPress: effectiveConfirmOnPress,
        loading: effectiveConfirmLoading,
        disabled: effectiveConfirmDisabled,
      };

  // Where the stakes stand in place of the amount box, what the stake
  // picked brings sits over the button, over its fee: the list takes the
  // window's height, and the rows under it would leave view (OK-69217)
  const pinsSummaryToFoot =
    usesWithdrawRedesign && Boolean(amountSlot) && !isActionInline;
  const showsPinnedSummary =
    pinsSummaryToFoot && new BigNumber(amountValue).gt(0);
  const formSummary = (
    <EarnFormSummary
      outcome={outcome}
      isLoading={isSummaryUpdating && !isOverBalance}
      isDimmed={isEmptyHold}
      rows={summaryRows}
      footnote={summaryFootnote}
      hidesEmptyFigures={Boolean(isInModalContext)}
    />
  );

  return (
    <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
      <Stack position="relative">
        <YStack gap="$2">
          {amountSlot ?? amountKeypad.renderAmountBox(amountBox)}
          <ManagePageV2ReceiveInput
            receive={transactionConfirmation?.receive}
            config={effectiveReceiveInputConfig}
            fiatSymbol={symbol}
            payFiatValue={currentValue}
            loading={
              isEtherFiShareWithdrawal ? receiveQuoteLoading : quoteLoading
            }
          />
        </YStack>
        {showReceiveInput && !amountSlot ? (
          <Stack
            ai="center"
            position="absolute"
            top="50%"
            left="50%"
            zIndex={2}
            pointerEvents="none"
            style={receiveArrowOverlayStyle}
          >
            <IconButton
              testID="staking-icon-btn"
              alignSelf="center"
              bg="$bgApp"
              variant="tertiary"
              icon="ArrowBottomOutline"
              iconProps={{
                color: '$icon',
              }}
              size="small"
              disabled
              opacity={1}
            />
          </Stack>
        ) : null}
      </Stack>

      {showErrorByAmount ? <Stack px="$3.5">{amountErrorLine}</Stack> : null}
      {offerSwitch}
      {usesWithdrawRedesign ? (
        <>
          {waysOutStandIn ? (
            <WithdrawPathCardsPlaceholder boxes={waysOutStandIn} />
          ) : null}
          {showPreviewWays ? (
            <WithdrawPathCards
              boxes={previewBoxes}
              selectedIndex={previewSelectedIndex}
              onSelect={handleSelectPreviewWay}
              disabled={Boolean(isDisabled)}
              hasInlineClaim={() => false}
              renderInlineAction={() => null}
            />
          ) : null}
          {showWithdrawPathSummary &&
          withdrawPathConfirmBoxes.length > 1 &&
          showWithdrawPathPlaceholder &&
          !isWaysHeld &&
          !showPreviewWays ? (
            <WithdrawPathCardsPlaceholder boxes={withdrawPathConfirmBoxes} />
          ) : null}
          {showWithdrawPathRows ? (
            <WithdrawPathCards
              boxes={withdrawPathConfirmBoxes}
              selectedIndex={effectiveSelectedWithdrawPathIndex}
              onSelect={handleSelectWithdrawPath}
              // Held between answers, the ways keep their look but take no pick
              disabled={
                Boolean(isDisabled) || showWithdrawPathPlaceholder || isWaysHeld
              }
              hasInlineClaim={canInlinePathClaim}
              renderInlineAction={(box, index) => {
                const tip = box.tip;
                if (canInlinePathClaim(box)) {
                  return (
                    <WithdrawPathClaim
                      placement="row"
                      hitSlop={smallButtonHitSlop}
                      testID={`earn-withdraw-path-claim-${box.withdrawType ?? index}`}
                      tip={tip}
                      protocolInfo={protocolInfo}
                      tokenInfo={tokenInfo}
                      isLocked={isActionLocked || isWaysHeld || isClaimBusy}
                      isClaimPending={isClaimBusy}
                      onClaimed={handleClaimed}
                      onClaimSubmitted={handleClaimSubmitted}
                    />
                  );
                }
                if (!isTransactionConfirmationCurrent && !isWaysHeld)
                  return null;
                return renderTipAction(
                  tip,
                  `earn-withdraw-path-${
                    tip?.button?.type === EStakingActionType.CancelWithdrawal
                      ? 'cancel'
                      : 'detail'
                  }-${box.withdrawType ?? index}`,
                  { isHeld: isWaysHeld },
                );
              }}
            />
          ) : null}
          {/* Always there, so its lines come and go: its margin takes back the
              form's gap while it is empty. The lines keep the amount box's own
              14 px inset, as the rows under them do */}
          <YStack mb="$-4">
            <HeightTransition duration={200} hide={!formLines.length}>
              <YStack pb="$4" px="$3.5" gap="$3">
                {formLines}
              </YStack>
            </HeightTransition>
          </YStack>
        </>
      ) : (
        <>
          {waysOutStandIn ? (
            <LegacyWithdrawPathCardsPlaceholder boxes={waysOutStandIn} />
          ) : null}
          {showWithdrawPathSummary &&
          withdrawPathConfirmBoxes.length > 1 &&
          showWithdrawPathPlaceholder ? (
            <LegacyWithdrawPathCardsPlaceholder
              boxes={withdrawPathConfirmBoxes}
            />
          ) : null}
          {showWithdrawPathSummary &&
          withdrawPathConfirmBoxes.length > 1 &&
          !showWithdrawPathPlaceholder ? (
            <LegacyWithdrawPathCards
              boxes={withdrawPathConfirmBoxes}
              selectedIndex={effectiveSelectedWithdrawPathIndex}
              onSelect={handleSelectWithdrawPath}
              disabled={Boolean(isDisabled) || showWithdrawPathPlaceholder}
            />
          ) : null}
          {isTransactionConfirmationCurrent
            ? withdrawPathConfirmBoxes.map((box, index) => {
                const claimButton = box.tip?.button;
                if (
                  claimButton?.type !== EClaimType.Claim ||
                  !claimButton.data ||
                  !box.tip?.text ||
                  !protocolInfo ||
                  !tokenInfo
                ) {
                  return null;
                }
                const claimData = claimButton.data;
                return (
                  <EarnActionIcon
                    key={`claim-${box.withdrawType ?? index}`}
                    actionIcon={claimButton}
                    protocolInfo={{
                      ...protocolInfo,
                      claimable: claimData.balance,
                    }}
                    tokenInfo={tokenInfo}
                    token={claimData.token.info}
                    onActionSuccess={handleClaimed}
                    trigger={({ onPress: onClaimPress, disabled }) => (
                      <Notice
                        type={resolveEarnAlertType(box.tip?.type)}
                        renderTitle={() => (
                          <EarnText text={box.tip?.text} size="$bodyMdMedium" />
                        )}
                        action={
                          disabled || isActionLocked
                            ? undefined
                            : {
                                primary: claimButton.text.text,
                                onPrimaryPress: onClaimPress,
                              }
                        }
                      />
                    )}
                  />
                );
              })
            : null}
          <HeightTransition duration={200}>
            {showLegacyAmountError && !checkAmountFetchFailed ? (
              <YStack pt="$2" px="$3.5">
                <SizableText
                  testID="earn-amount-error"
                  size="$bodyMd"
                  color="$textCritical"
                >
                  {amountErrorText}
                </SizableText>
              </YStack>
            ) : null}
          </HeightTransition>
          {showLegacyAmountError && checkAmountFetchFailed ? (
            <Notice
              type="critical"
              announce
              title={amountErrorText}
              action={
                !isOverBalance
                  ? {
                      primary: retryLabel,
                      onPrimaryPress: () =>
                        setCheckAmountRetrySequence((n) => n + 1),
                    }
                  : undefined
              }
            />
          ) : null}
          <NoticeGroup>
            {[
              { key: 'path-tip', tip: inlinePathTip },
              ...(isTransactionConfirmationCurrent
                ? withdrawPathConfirmBoxes
                    .map((box, index) => ({
                      key: `cancel-path-tip-${box.withdrawType ?? index}`,
                      tip: box.tip,
                    }))
                    .filter(
                      ({ tip }) =>
                        tip &&
                        tip !== inlinePathTip &&
                        tip.button?.type ===
                          EStakingActionType.CancelWithdrawal,
                    )
                : []),
              { key: 'form-tip', tip: formTransactionTip },
            ].map(({ key, tip }) =>
              tip?.text &&
              !(
                key === 'form-tip' &&
                pendleTipText?.text &&
                tip.text.text?.trim() === pendleTipText.text.trim() &&
                !tip.button &&
                !tip.description
              ) &&
              !(
                key === 'path-tip' &&
                isTransactionConfirmationCurrent &&
                tip.button?.type === EClaimType.Claim &&
                tip.button.data &&
                protocolInfo &&
                tokenInfo
              ) ? (
                <Notice
                  key={key}
                  type={resolveEarnAlertType(tip.type)}
                  renderTitle={() => (
                    <EarnText text={tip.text} size="$bodyMdMedium" />
                  )}
                  descriptionComponent={
                    tip.description ? (
                      <EarnText
                        text={tip.description}
                        size="$bodyMd"
                        color="$textSubdued"
                      />
                    ) : undefined
                  }
                  action={buildTipAlertAction(tip)}
                />
              ) : null,
            )}
            {remainingLessThanMinAmountWarning ? (
              <Notice
                type="warning"
                announce
                description={intl.formatMessage(
                  { id: ETranslations.earn_unstake_all_due_to_min_withdrawal },
                  { number: minAmount, symbol: inputSymbol },
                )}
              />
            ) : null}
            {hasCurrentCheckAmountAlerts
              ? checkAmountAlerts.map((alert, index) => (
                  <Notice
                    key={index}
                    {...getCheckAmountAlertProps(alert)}
                    action={
                      alert.button
                        ? {
                            primary: alert.button.text.text,
                            onPrimaryPress: () => {
                              if (alert.button?.data?.link) {
                                handleOpenWebSite({
                                  navigation,
                                  useCurrentWindow: false,
                                  webSite: {
                                    url: alert.button.data.link,
                                    title: alert.button.data.link,
                                    logo: undefined,
                                    sortIndex: undefined,
                                  },
                                });
                              }
                            },
                          }
                        : undefined
                    }
                  />
                ))
              : null}
          </NoticeGroup>
        </>
      )}
      {pinsSummaryToFoot ? null : formSummary}
      {!usesWithdrawRedesign &&
      amountUnit === 'shares' &&
      !isCancelWithdrawal &&
      (withdrawAssetsStatus === 'error' || withdrawAssetsStatus === 'empty') ? (
        <Notice
          type="critical"
          title={intl.formatMessage({
            id:
              withdrawAssetsStatus === 'empty'
                ? ETranslations.global_no_data
                : ETranslations.global_an_error_occurred,
          })}
          action={
            onRetryWithdrawAssets
              ? {
                  primary: retryLabel,
                  onPrimaryPress: onRetryWithdrawAssets,
                }
              : undefined
          }
        />
      ) : null}
      {!usesWithdrawRedesign &&
      requiresConfirmedWithdrawal &&
      useApprove &&
      allowanceError ? (
        <Notice
          type="critical"
          title={intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          })}
          action={{
            primary: retryLabel,
            onPrimaryPress: retryAllowance,
          }}
        />
      ) : null}
      {beforeFooter}
      <EarnFormFooter
        isInModalContext={isInModalContext}
        // The fee, and the ways that bring in its coin, over the steps and
        // the button, in the column of the rows above them
        extraContent={
          usesWithdrawRedesign ? (
            <YStack>
              {pinsSummaryToFoot ? (
                <EarnFormFold shows={showsPinnedSummary}>
                  <Stack px="$5" pt="$5">
                    {formSummary}
                  </Stack>
                </EarnFormFold>
              ) : null}
              <EarnFormFold shows={showsFootFee}>
                {isActionInline ? (
                  <Stack px="$3.5" pb="$3">
                    {feeRow}
                  </Stack>
                ) : (
                  // Under the pinned rows, a row's distance from them
                  <Stack px="$5" pt={showsPinnedSummary ? '$3' : '$5'}>
                    <Stack px="$3.5">{feeRow}</Stack>
                  </Stack>
                )}
              </EarnFormFold>
              {showsFeeWaysRow ? (
                <EarnWaysRow
                  ways={feeWays}
                  pt={isActionInline ? undefined : '$4'}
                  pb={isActionInline ? '$3' : undefined}
                  px={isActionInline ? undefined : '$5'}
                />
              ) : null}
            </YStack>
          ) : undefined
        }
        progress={
          shouldShowPendleWithdrawProgress ? (
            <StakeProgress
              approveType={approveType}
              // The step running spins while it runs (WD-18)
              isRunning={isTransacting || currentApprovalProgress === 'pending'}
              currentStep={
                currentApprovalProgress === 'pending' ||
                (shouldApprove &&
                  (isFocus || currentApprovalProgress !== 'confirmed'))
                  ? EStakeProgressStep.approve
                  : (Math.max(
                      withdrawProgressStep,
                      EStakeProgressStep.deposit,
                    ) as EStakeProgressStep)
              }
              step2LabelId={
                withdrawalAction === 'swap'
                  ? ETranslations.global_swap
                  : ETranslations.global_withdraw
              }
              step3LabelId={
                isEthenaCooldownWithdrawPath
                  ? ETranslations.defi_unstake
                  : undefined
              }
            />
          ) : null
        }
        confirmText={feeWaysButton?.label ?? effectiveConfirmText}
        confirmButtonProps={confirmButtonProps}
        keypad={amountKeypad.keypad}
        keypadRaised={amountKeypad.keypadRaised}
      />
    </StakingFormWrapper>
  );
}
