import type { PropsWithChildren, ReactElement, ReactNode } from 'react';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Keyboard, StyleSheet } from 'react-native';
import { useDebouncedCallback } from 'use-debounce';

import {
  Accordion,
  Dialog,
  Divider,
  HeightTransition,
  Icon,
  IconButton,
  Image,
  Notice,
  NoticeGroup,
  NumberSizeableText,
  Page,
  Popover,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_HEIGHT,
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IAmountInputFormItemProps } from '@onekeyhq/kit/src/components/AmountInput';
import { useIsKeyboardOrKeypadShown } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import {
  PercentageStageOnKeyboard,
  calcPercentBalance,
} from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import { useAmountInputFocus } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { useEarnActions } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { isAccountIdDeactivatedBotWallet } from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDeactivatedWarningDialog } from '@onekeyhq/kit/src/utils/botWalletWarningDialog';
import {
  fillLeadingZero,
  getStartAmount,
  validateAmountInputForStaking,
} from '@onekeyhq/kit/src/utils/validateAmountInput';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import { EarnAprSuffixText } from '@onekeyhq/kit/src/views/Earn/components/EarnAprSuffixText';
import {
  EarnFeeShortReason,
  EarnWaysFundingValue,
  EarnWaysRow,
  buildEarnBalanceNeed,
  ceilEarnWayAmount,
  getEarnWaysSecondaryAction,
  resolveEarnFeeRowState,
  shouldEstimateEarnFee,
  showsEarnFeeRow,
  useEarnFeeShortReason,
  useEarnFeeShortfall,
  useEarnWays,
} from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow';
import { useEarnWaysNeed } from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/useEarnWaysNeed';
import { ProtocolListContent } from '@onekeyhq/kit/src/views/Earn/components/showProtocolListDialog';
import { useIsEarnPhoneSheet } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { isEarnOwnerGuardedAccount } from '@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useEarnSelectorRevision } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision';
import { useReportEarnFormRunning } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFormRunning';
import { usePublishEarnOfferPreview } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnOfferPreview';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { isEarnSignatureReusable } from '@onekeyhq/kit/src/views/Earn/tasks/earnSignatureExpiry';
import {
  getTaskAccountAddress,
  isTaskAccountAddress,
  isTaskAccountCurrent,
  normalizeTaskAccountAddress,
} from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import type { IFeeUTXO } from '@onekeyhq/shared/types/fee';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import type {
  ICheckAmountAlert,
  IEarnEstimateFeeResp,
  IEarnPermit2ApproveSignData,
  IEarnSelectField,
  IEarnStakeType,
  IEarnTokenInfo,
  IProtocolInfo,
  IStakeTransactionConfirmation,
} from '@onekeyhq/shared/types/staking';
import {
  EApproveType,
  ECheckAmountActionType,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { getWrappedTaskInterruption } from '../../earnDepositTask/interruption';
import { createPermitStakeWorkflow } from '../../earnDepositTask/permitStakeWorkflow';
import {
  getPermitStakeWorkflowKey,
  permitStakeWorkflowRegistry,
} from '../../earnDepositTask/permitStakeWorkflowRegistry';
import { queryRetainedTaskStatus } from '../../earnDepositTask/queryRetainedTaskStatus';
import { isRetryableDepositRecordingStatus } from '../../earnDepositTask/state';
import { useDepositTask } from '../../earnDepositTask/useDepositTask';
import { getDepositTaskOwnerKey } from '../../earnDepositTask/useRetainedDepositTask';
import { useCommittedEarnScopeGuard } from '../../hooks/useCommittedEarnScopeGuard';
import { useEarnActionGuard } from '../../hooks/useEarnActionGuard';
import { useEarnPermitApprove } from '../../hooks/useEarnPermitApprove';
import { useEarnSignMessageWithoutVerify } from '../../hooks/useEarnSignMessageWithoutVerify';
import { usePendleLayoutState } from '../../hooks/usePendleLayoutState';
import { useQuoteRefresh } from '../../hooks/useQuoteRefresh';
import { useTrackTokenAllowance } from '../../hooks/useUtilsHooks';
import {
  EARN_EMPTIED_HOLD_MS,
  countDecimalPlaces,
  getStakeTransactionConfirmationAction,
  getTypedAmountValue,
  isEarnSuccessCode,
  isInvalidAmount,
  normalizeEarnActionAmountScope,
  readEarnCheckAmountResponse,
  resolveStakeSubmissionConfirmation,
  shouldShowStakingSummaryCard,
  validateWrapStake,
} from '../../utils/utils';
import { BtcFeeRateInput } from '../BtcFeeRateInput';
import { CalculationListItem } from '../CalculationList';
import {
  EarnFormFooter,
  useEarnFootRowInset,
  useIsEarnActionInline,
} from '../EarnFormFooter';
import { showEarnRiskWarningDialog } from '../EarnRiskWarningDialog';
import {
  EstimateNetworkFee,
  useShowStakeEstimateGasAlert,
  waitForStakeEstimateGasAlert,
} from '../EstimateNetworkFee';
import { useEarnFeeSponsored } from '../EstimateNetworkFee/useEarnFeeSponsored';
import {
  type IManagePageV2ReceiveInputConfig,
  ManagePageV2ReceiveInput,
} from '../ManagePageV2ReceiveInput';
import { EarnActionIcon } from '../ProtocolDetails/EarnActionIcon';
import { EarnPlatformBonusSection } from '../ProtocolDetails/EarnPlatformBonusSection';
import {
  EarnText,
  getCheckAmountAlertProps,
} from '../ProtocolDetails/EarnText';
import { EarnTooltip } from '../ProtocolDetails/EarnTooltip';
import { EarnValidatorSelect } from '../ProtocolDetails/EarnValidatorSelect';
import {
  PendleAccordionTriggerContent,
  PendleSummarySection,
  usePendleTransactionDetails,
} from '../ProtocolDetails/PendleSharedComponents';
import { formatTvl } from '../ProtocolDisplayShared';
import {
  calcPriceImpactInfo,
  showHighPriceImpactDialog,
} from '../showHighPriceImpactDialog';
import {
  EStakeProgressStep,
  StakeProgress,
  StakeTaskProgress,
} from '../StakeProgress';
import {
  StakingAmountInput,
  useEarnAmountBoxCarry,
  useOnBlurAmountValue,
} from '../StakingAmountInput';
import { StakingAmountResultLine } from '../StakingAmountResultLine';
import StakingFormWrapper from '../StakingFormWrapper';
import { TradeOrBuy } from '../TradeOrBuy';
import { formatStakingDistanceToNowStrict } from '../utils';

import {
  EarnFormCompactContext,
  EarnFormFold,
  EarnFormRow,
  EarnFormSummary,
  EarnFormSummaryPart,
  buildOutcomeValueFromText,
  buildRewardNoteRows,
  buildRewardsOutcome,
  buildRowKeys,
  splitPendleRewardRows,
  withoutPendleDateRows,
} from './EarnFormSummary';
import { ProtocolSwitchRow } from './ProtocolSwitchRow';
import { hasStakingRewardsSummary } from './StakingConfirmationSummary';
import { useEarnRewardTokens } from './useEarnRewardTokens';

import type { IEarnOutcome } from './EarnFormSummary';
import type {
  IDepositTask,
  IDepositTaskState,
} from '../../earnDepositTask/state';
import type {
  IDepositTaskHandle,
  IDirectDepositTaskConfig,
  IEarnStakeConfirmParams,
  IStakeWorkflowHandoff,
} from '../../earnDepositTask/types';
import type { IRetainedDepositTask } from '../../earnDepositTask/useRetainedDepositTask';
import type { IEarnActionGuard } from '../../hooks/useEarnActionGuard';
import type {
  IManagePositionFooterAction,
  IManagePositionProtocolSwitchConfig,
} from '../../pages/ManagePosition/components/ManagePositionContent';
import type { FontSizeTokens } from 'tamagui';

// How long a form that just took another protocol's place keeps its amount
// box looking in use while what it still reads comes in
const AMOUNT_BOX_SETTLE_MS = 3000;

function ClosingDepositLine() {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setClosed(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <YStack
      h={closed ? 0 : 28}
      transition="quick"
      animateOnly={ANIMATE_ONLY_HEIGHT}
    />
  );
}

function withRewardUnit(text: string, rewardUnit: string): string {
  return /\s*(APY|APR)\s*$/i.test(text) ? text : `${text} ${rewardUnit}`;
}

function getStakeOutcome({
  confirmation,
  isMarket,
  withoutValues,
  annualLabel,
  maturityLabel,
  tokens,
}: {
  confirmation?: IStakeTransactionConfirmation;
  isMarket: boolean;
  withoutValues: boolean;
  annualLabel: string;
  maturityLabel: string;
  tokens?: string[];
}): IEarnOutcome | undefined {
  if (isMarket) {
    const { outcomeRow } = splitPendleRewardRows(
      (confirmation?.rewards ?? []).filter((reward) =>
        Boolean(
          reward?.title?.text?.trim() && reward.description?.text?.trim(),
        ),
      ),
    );
    const value = withoutValues
      ? undefined
      : buildOutcomeValueFromText(outcomeRow?.description);
    return {
      label: outcomeRow?.title.text.trim() || maturityLabel,
      tooltip: outcomeRow?.tooltip,
      values: value ? [value] : [],
      isEarning: true,
      hasNoteLine: true,
    };
  }
  if (
    confirmation &&
    !hasStakingRewardsSummary({ transactionConfirmation: confirmation })
  ) {
    return undefined;
  }
  return buildRewardsOutcome({
    transactionConfirmation: confirmation,
    placeholderLabel: annualLabel,
    withoutValues,
    offerTokens: tokens,
  });
}

export function getProtocolAprDisplay({
  protocol,
  fallbackText,
}: {
  protocol?: IManagePositionProtocolSwitchConfig['currentProtocol'];
  fallbackText?: string;
}) {
  const rewardUnit = protocol?.provider.rewardUnit || 'APR';

  if (protocol?.aprInfo?.highlight?.text) {
    return {
      text: withRewardUnit(protocol.aprInfo.highlight.text, rewardUnit),
      color: (protocol.aprInfo.highlight.color || '$textSuccess') as string,
      textDecorationLine: 'none' as const,
    };
  }

  if (protocol?.aprInfo?.normal?.text) {
    return {
      text: withRewardUnit(protocol.aprInfo.normal.text, rewardUnit),
      color: (protocol.aprInfo.normal.color || '$text') as string,
      textDecorationLine: 'none' as const,
    };
  }

  if (protocol?.aprInfo?.deprecated?.text) {
    return {
      text: withRewardUnit(protocol.aprInfo.deprecated.text, rewardUnit),
      color: (protocol.aprInfo.deprecated.color || '$textSubdued') as string,
      textDecorationLine: 'line-through' as const,
    };
  }

  if (protocol) {
    return {
      text: `${protocol.provider.aprWithoutFee || '0'} ${rewardUnit}`,
      color: '$textSuccess',
      textDecorationLine: 'none' as const,
    };
  }

  if (fallbackText) {
    return {
      text: fallbackText,
      color: '$textSuccess',
      textDecorationLine: 'none' as const,
    };
  }

  return undefined;
}

export { ProtocolSwitchRow } from './ProtocolSwitchRow';

function ProtocolSwitchTriggerRow({
  currentProtocol,
  fallbackProviderName,
  fallbackProviderLogoUri,
  fallbackAprText,
  isLoading,
  isSwitchEnabled,
  canSwitchProtocols,
  onPress,
}: {
  currentProtocol?: IManagePositionProtocolSwitchConfig['currentProtocol'];
  fallbackProviderName?: string;
  fallbackProviderLogoUri?: string;
  fallbackAprText?: string;
  isLoading?: boolean;
  /** Interactive right now — false while a tx is in flight (OK-58029) */
  isSwitchEnabled: boolean;
  /** Switchable in principle. Drives layout only, so a transient lock cannot
      change the rendered shape and remount the icon (OK-59957) */
  canSwitchProtocols: boolean;
  onPress: () => void;
}) {
  const providerName = getEarnProviderDisplayName(
    currentProtocol?.provider.name || fallbackProviderName || '',
  );
  const tvlText = formatTvl(currentProtocol?.provider.tvl);
  // Same layout as the quick-switcher dialog item (OK-58854): bottom-left
  // keeps only vaultName, TVL moves under APY/APR on the right
  const subtitle = currentProtocol?.provider.vaultName || '';
  const aprDisplay = getProtocolAprDisplay({
    protocol: currentProtocol,
    fallbackText: fallbackAprText,
  });
  // Presence follows canSwitchProtocols so locking the switcher mid-tx dims the
  // chevron instead of removing it (its removal reflowed the row) (OK-59957)
  const showChevron = canSwitchProtocols || isLoading;
  let aprElement = null;

  if (aprDisplay) {
    // Strikethrough case (deprecated) keeps the original rendering; the
    // regular case renders value + small APY/APR suffix
    aprElement =
      aprDisplay.textDecorationLine === 'line-through' ? (
        <SizableText
          size="$headingLg"
          color={aprDisplay.color}
          textDecorationLine={aprDisplay.textDecorationLine}
        >
          {aprDisplay.text}
        </SizableText>
      ) : (
        <EarnAprSuffixText
          text={aprDisplay.text}
          size="$headingLg"
          color={aprDisplay.color}
        />
      );
  } else if (isLoading) {
    aprElement = <Skeleton h="$5" w={72} borderRadius="$2" />;
  }

  return (
    <ProtocolSwitchRow
      testID="earn-protocol-switch-trigger"
      logoURI={currentProtocol?.provider.logoURI || fallbackProviderLogoUri}
      networkLogoURI={currentProtocol?.network.logoURI}
      name={providerName}
      subtitle={subtitle}
      aprElement={aprElement}
      tvlText={tvlText}
      isLoading={isLoading}
      isSwitchEnabled={isSwitchEnabled}
      showChevron={Boolean(showChevron)}
      onPress={onPress}
    />
  );
}

export function ProtocolSwitcher({
  tokenSymbol,
  accountId,
  fallbackProviderName,
  fallbackProviderLogoUri,
  fallbackAprText,
  protocolSwitchConfig,
  disabled,
}: {
  tokenSymbol: string;
  accountId: string;
  fallbackProviderName?: string;
  fallbackProviderLogoUri?: string;
  fallbackAprText?: string;
  protocolSwitchConfig: IManagePositionProtocolSwitchConfig;
  // Lock the switcher while an approve/stake is in flight, so the protocol list
  // can't be opened over the in-flight tx confirm dialog (OK-58029).
  disabled?: boolean;
}) {
  const intl = useIntl();
  const {
    currentProtocol,
    indexedAccountId,
    isLoading,
    onProtocolSelect,
    protocols,
    selectedProtocol,
  } = protocolSwitchConfig;
  // Split structural from interactive (OK-59957). canSwitchProtocols decides
  // whether the Popover wrapper exists; disabled only removes interactivity.
  // Deriving the tree shape from `disabled` made pressing the stake button
  // swap <Popover renderTrigger={trigger}/> for a bare <trigger/>, which
  // unmounted and remounted the row — reloading the remote protocol image
  // (the visible flicker) and reflowing it as the chevron vanished.
  const canSwitchProtocols = protocols.length > 1;
  const isSwitchEnabled = canSwitchProtocols && !disabled;
  const renderProtocolListContent = useCallback(
    ({
      closePopover,
      isOpen,
    }: {
      closePopover: () => void;
      isOpen?: boolean;
    }) => (
      <ProtocolListContent
        variant="switcher"
        isOpen={isOpen}
        symbol={tokenSymbol}
        accountId={accountId}
        indexedAccountId={indexedAccountId}
        protocols={protocols}
        isLoading={isLoading}
        selectedProtocol={selectedProtocol}
        onProtocolSelect={async (protocol) => {
          await onProtocolSelect(protocol);
          closePopover();
        }}
      />
    ),
    [
      accountId,
      indexedAccountId,
      isLoading,
      onProtocolSelect,
      protocols,
      selectedProtocol,
      tokenSymbol,
    ],
  );
  // Always-controlled open state (OK-59957). Passing `open` only while locked
  // would flip Popover between controlled and uncontrolled: its internal
  // isOpen would stay true through the lock and the list would pop itself open
  // again when the tx finished.
  const [isProtocolListOpen, setIsProtocolListOpen] = useState(false);
  const handleProtocolListOpenChange = useCallback(
    (nextOpen: boolean) => {
      setIsProtocolListOpen(nextOpen && isSwitchEnabled);
    },
    [isSwitchEnabled],
  );
  useEffect(() => {
    if (!isSwitchEnabled) {
      setIsProtocolListOpen(false);
    }
  }, [isSwitchEnabled]);

  const trigger = (
    <ProtocolSwitchTriggerRow
      currentProtocol={currentProtocol}
      fallbackProviderName={fallbackProviderName}
      fallbackProviderLogoUri={fallbackProviderLogoUri}
      fallbackAprText={fallbackAprText}
      isLoading={isLoading}
      isSwitchEnabled={isSwitchEnabled}
      canSwitchProtocols={canSwitchProtocols}
      onPress={() => {}}
    />
  );

  // Only a genuinely single-protocol asset drops the Popover wrapper — that is
  // stable for the lifetime of the screen, so the trigger is never remounted
  // mid-interaction (OK-59957)
  if (!canSwitchProtocols) {
    return trigger;
  }

  return (
    <Popover
      title={intl.formatMessage({ id: ETranslations.defi_select_protocol })}
      placement="bottom-end"
      // Locked mid-tx (OK-58029) simply stays closed, rather than unmounting
      // the Popover and changing the tree shape (OK-59957)
      open={isProtocolListOpen}
      onOpenChange={handleProtocolListOpenChange}
      renderTrigger={trigger}
      floatingPanelProps={{
        w: 360,
        p: '$0',
      }}
      renderContent={renderProtocolListContent}
    />
  );
}

type IUniversalStakeProps = {
  accountId: string;
  networkId: string;
  balance: string;
  isBalanceVerified?: boolean;

  tokenImageUri?: string;
  /**
   * Token metadata still resolving and no image came in via route params —
   * skeleton the icon instead of flashing the placeholder coin (OK-59961)
   */
  tokenImageLoading?: boolean;
  tokenSymbol?: string;
  isStakeAssetLoading?: boolean;
  isStakeAssetRefreshing?: boolean;

  decimals?: number;
  collapsesDepositLine?: boolean;
  initialAmount?: string;
  preserveSubmittedAmount?: boolean;

  providerName?: string;
  providerLogo?: string;

  minTransactionFee?: string;
  apr?: string;

  isDisabled?: boolean;
  recoveryBlocked?: boolean;
  balanceLoading?: boolean;

  estimateFeeUTXO?: Required<Pick<IFeeUTXO, 'feeRate'>>[];

  currentAllowance?: string;

  approveType?: EApproveType;
  // Resolves false when the flow never started (risk disclaimer rejected, a
  // pre-flight check failed), so the form keeps the amount the user typed.
  // Deliberately not `boolean | void`: a caller that forgets to return the
  // hook's result would silently reset the form.
  onConfirm?: (
    params: IEarnStakeConfirmParams,
    isActionCurrent?: () => boolean,
  ) => Promise<boolean>;
  onFeeRateChange?: (rate: string) => void;

  tokenInfo?: IEarnTokenInfo;
  protocolInfo?: IProtocolInfo;
  approveTarget: {
    accountId: string;
    networkId: string;
    spenderAddress: string;
    token?: IToken;
  };
  postWrapApproveTarget?: {
    spenderAddress: string;
    token?: IToken;
  };
  beforeFooter?: ReactElement | null;
  actionGuard?: IEarnActionGuard;
  // Setup transactions must settle before deposit is quoted and submitted.
  preparationPolicy?: 'confirm-setup-before-deposit';
  footerActionOverride?: IManagePositionFooterAction;
  autoSubmitKey?: number;
  completedFunding?: { kind: 'bridge' | 'swap'; actionLabel: string };
  // Pays with what a funding step brought (Pay with), on every platform: its
  // confirmation is single-use, so a retry goes through onConfirm again
  isFundedDeposit?: boolean;
  isAutoSubmitCurrent?: () => boolean;
  onAutoSubmit?: () => void;
  protocolSwitchConfig?: IManagePositionProtocolSwitchConfig;
  showApyDetail?: boolean;
  suppressPlatformBonus?: boolean;
  hideTradeOrBuy?: boolean;
  offerSwitch?: ReactNode;
  onAmountChange?: (amount: string) => void;
  isInModalContext?: boolean;
  showStandaloneKeyboardFooter?: boolean;
  ongoingValidator?: IEarnSelectField;
  receiveInputConfig?: IManagePageV2ReceiveInputConfig;
  transactionInputTokenAddress?: string;
  transactionOutputTokenAddress?: string;
  requestSymbol?: string;
  stakeType?: IEarnStakeType;
  inputTitle?: string;
  tokenSelectorTriggerProps?: Partial<
    NonNullable<IAmountInputFormItemProps['tokenSelectorTriggerProps']>
  >;
  amountBoxBottom?: ReactNode;
  amountBoxTestID?: string;
  onRefreshBalance?: () => Promise<unknown> | void;
  isQuoteExpired?: boolean;
  onQuoteReset?: () => void;
  onTaskRecoveryComplete?: (reason?: 'remoteUnknown') => void;
  refreshKey?: number;
  onQuoteRefreshingChange?: (loading: boolean) => void;
  pendleSlippage?: number;
  retainedTask?: IRetainedDepositTask | null;
};

// The validator message signed for a Stakefish deposit, with the provider's
// expiry for it (STK-10)
type IStakefishPermit = {
  signature: string;
  message: string;
  accountAddress: string;
  expiredAt?: string;
};

export function UniversalStake({
  accountId,
  networkId,
  balance,
  isBalanceVerified = false,
  decimals,
  collapsesDepositLine,
  initialAmount,
  preserveSubmittedAmount,
  minTransactionFee = '0',
  tokenImageUri,
  tokenImageLoading,
  tokenSymbol,
  isStakeAssetLoading,
  isStakeAssetRefreshing,
  providerName = '',
  providerLogo,
  estimateFeeUTXO,
  isDisabled,
  recoveryBlocked = false,
  balanceLoading,
  onConfirm,
  onFeeRateChange,
  protocolInfo,
  tokenInfo,
  approveType,
  approveTarget,
  postWrapApproveTarget,
  currentAllowance,
  beforeFooter,
  actionGuard,
  preparationPolicy: configuredPreparationPolicy,
  footerActionOverride,
  autoSubmitKey,
  completedFunding,
  isFundedDeposit,
  isAutoSubmitCurrent,
  onAutoSubmit,
  protocolSwitchConfig,
  showApyDetail = false,
  suppressPlatformBonus = false,
  hideTradeOrBuy = false,
  offerSwitch,
  onAmountChange,
  isInModalContext = false,
  showStandaloneKeyboardFooter = false,
  ongoingValidator,
  receiveInputConfig,
  transactionInputTokenAddress,
  transactionOutputTokenAddress,
  requestSymbol,
  stakeType,
  inputTitle,
  tokenSelectorTriggerProps,
  amountBoxBottom,
  amountBoxTestID,
  onRefreshBalance,
  isQuoteExpired,
  onQuoteReset,
  onTaskRecoveryComplete,
  refreshKey,
  onQuoteRefreshingChange,
  pendleSlippage,
  retainedTask,
}: PropsWithChildren<IUniversalStakeProps>) {
  const { isAmountFocused, onAmountFocusChange } = useAmountInputFocus();
  const intl = useIntl();
  const earnCopy = useEarnDesktopHomeCopy();
  const isCompact = useContext(EarnFormCompactContext);
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  // The phone panel's Details give way to the keyboard, so the year's
  // earnings stay in view over it (P491)
  const isKeyboardShown = useIsKeyboardOrKeypadShown();
  const hidesDetailsForKeyboard =
    isEarnPhoneSheet && isCompact && isKeyboardShown;
  const navigation = useAppNavigation();
  const { handleOpenWebSite } = useBrowserAction().current;
  const showEstimateGasAlert = useShowStakeEstimateGasAlert();
  // Per-address drafts are part of the desktop design's draft identity; native
  // keeps one form draft until the phone design can be verified on devices
  const externalAmount = isEarnOwnerGuardedAccount(accountId);
  const earnAccount = protocolInfo?.earnAccount;
  const draftAddress =
    externalAmount &&
    earnAccount?.accountId === accountId &&
    earnAccount.networkId === networkId
      ? earnAccount.accountAddress
      : undefined;
  const draftKey = externalAmount
    ? draftAddress &&
      JSON.stringify([
        accountId,
        networkId,
        normalizeTaskAccountAddress(networkId, draftAddress),
      ])
    : 'form';
  const draftGuard = useCommittedEarnScopeGuard(draftKey ?? '');
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    draftKey ? { [draftKey]: getStartAmount(initialAmount, decimals) } : {},
  );
  const editableAmountValue = (draftKey && drafts[draftKey]) || '';
  const setAmountValue = useCallback(
    (value: string) => {
      if (!draftKey || !draftGuard.isCurrent()) return;
      setDrafts((previous) =>
        previous[draftKey] === value
          ? previous
          : { ...previous, [draftKey]: value },
      );
    },
    [draftKey, draftGuard],
  );
  const typedAmountValue =
    retainedTask?.task.identity.amount ?? editableAmountValue;
  const amountValue = getTypedAmountValue(typedAmountValue);
  const isRawPrecisionOverflow =
    decimals !== undefined && countDecimalPlaces(typedAmountValue) > decimals;
  const isAmountPrecisionExceeded =
    decimals !== undefined && countDecimalPlaces(amountValue) > decimals;
  const isAmountPrecisionInvalid = isAmountPrecisionExceeded && !retainedTask;
  const precisionScope = useCommittedEarnScopeGuard(
    String(isAmountPrecisionExceeded),
  );
  const reviewPrecisionScope = useCommittedEarnScopeGuard(String(decimals));
  const isRetainedTask = Boolean(retainedTask);
  const transactionConfirmationAmountRef = useRef(amountValue);
  const [approving, setApproving] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const submitInFlight = useRef(false);
  const submissionLockRef = useRef(false);
  const recordingFinishLockRef = useRef(false);
  const [selectedValidator, setSelectedValidator] = useState<
    string | undefined
  >(ongoingValidator?.select?.defaultValue);

  // Reset selectedValidator when accountId/networkId changes (manage-page re-fetches)
  useEffect(() => {
    setSelectedValidator(ongoingValidator?.select?.defaultValue);
  }, [ongoingValidator?.select?.defaultValue]);

  const shouldSendProtocolVault = useMemo(
    () => earnUtils.shouldSendEarnProtocolVault({ providerName }),
    [providerName],
  );
  const [
    {
      currencyInfo: { symbol: currencySymbol },
    },
  ] = useSettingsPersistAtom();

  const network = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      }),
    [networkId],
  ).result;
  const networkLogoURI =
    protocolSwitchConfig?.currentProtocol?.network.logoURI ?? network?.logoURI;

  const [estimateFeeResp, setEstimateFeeResp] = useState<
    undefined | IEarnEstimateFeeResp
  >();

  const { getPermitSignature } = useEarnPermitApprove();
  const signPersonalMessage = useEarnSignMessageWithoutVerify();
  const { getPermitCache, updatePermitCache, removePermitCache } =
    useEarnActions().current;

  const earnProtocol = useMemo(
    () => getEarnProtocol(providerName),
    [providerName],
  );
  const isProtocolExecutedStake = useMemo(
    () => earnUtils.isProtocolExecutedStake({ providerName }),
    [providerName],
  );
  const stakePresentation = useMemo(
    () => earnProtocol.getStakePresentation(),
    [earnProtocol],
  );
  const stakePlan = earnProtocol.planStake({
    stakeType,
    preparationPolicy: configuredPreparationPolicy,
  });
  const { preparationPolicy, requiresCurrentQuote: requiresCurrentStakeQuote } =
    stakePlan;
  const actionSymbol = useMemo(
    () => requestSymbol || tokenInfo?.token.symbol || tokenSymbol || '',
    [requestSymbol, tokenInfo?.token.symbol, tokenSymbol],
  );
  const approvalScopeKey = JSON.stringify([
    accountId,
    protocolInfo?.earnAccount?.accountAddress,
    networkId,
    providerName,
    protocolInfo?.vault,
    actionSymbol,
    approveTarget.accountId,
    approveTarget.networkId,
    approveTarget.spenderAddress,
    approveTarget.token?.address,
    postWrapApproveTarget?.spenderAddress,
    postWrapApproveTarget?.token?.address,
    approveType,
    normalizeEarnActionAmountScope(amountValue),
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    stakeType,
    selectedValidator,
    pendleSlippage,
  ]);
  const recordingOwnerKey = getDepositTaskOwnerKey({
    accountId,
    accountAddress: protocolInfo?.earnAccount?.accountAddress,
    networkId,
    provider: providerName,
    vault: protocolInfo?.vault,
  });
  const taskAccountAddress =
    protocolInfo?.earnAccount?.accountId === accountId &&
    protocolInfo.earnAccount.networkId === networkId
      ? protocolInfo.earnAccount.accountAddress
      : undefined;
  const {
    task: activeDepositTask,
    getCurrentHandle: getCurrentDepositTaskHandle,
    getRecordingHandle,
    canFinishRestoredRecording,
    getRetainedTaskState,
    onTaskReady: onDepositTaskReady,
    onTaskChange: onDepositTaskChange,
    finishRecordingTask,
    clearTaskAfterCancel,
    clearTaskBeforeAnySend,
  } = useDepositTask(
    approvalScopeKey,
    recordingOwnerKey,
    retainedTask,
    earnUtils.isEtherFiProvider({ providerName }),
  );
  const approvalScopeGuard = useCommittedEarnScopeGuard(
    JSON.stringify([approvalScopeKey, recoveryBlocked]),
  );
  const recoveryActionGuard = useCommittedEarnScopeGuard(
    String(recoveryBlocked),
  );
  const permitWorkflowRef = useRef<
    { scope: string; cancel: () => void } | undefined
  >(undefined);
  useEffect(
    () => () => {
      if (permitWorkflowRef.current?.scope === approvalScopeKey)
        permitWorkflowRef.current.cancel();
    },
    [approvalScopeKey],
  );
  const recordingOwnerGuard = useCommittedEarnScopeGuard(recordingOwnerKey);
  const retainedQueryRef = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => {
      retainedQueryRef.current?.abort();
    },
    [recordingOwnerKey],
  );
  const validatorStake = useMemo(() => {
    const selectedOption = ongoingValidator?.select?.options?.find(
      (option) => option.value === selectedValidator,
    );
    return earnProtocol.resolveValidatorStake({
      symbol: actionSymbol,
      selectedValidator,
      isCreateNewValidator:
        selectedOption?.extra?.isCreateNewValidator === true,
    });
  }, [
    earnProtocol,
    actionSymbol,
    selectedValidator,
    ongoingValidator?.select?.options,
  ]);
  const requiresValidatorSignature = validatorStake.mode === 'create';
  const stakefishPermitRef = useRef<IStakefishPermit | undefined>(undefined);
  // Another try sends the kept message again only while the provider still
  // takes it
  const readStakefishPermit = useCallback(() => {
    const kept = stakefishPermitRef.current;
    if (kept && !isEarnSignatureReusable(kept.expiredAt, Date.now()))
      stakefishPermitRef.current = undefined;
    return stakefishPermitRef.current;
  }, []);

  useEffect(() => {
    stakefishPermitRef.current = undefined;
  }, [
    accountId,
    amountValue,
    actionSymbol,
    networkId,
    taskAccountAddress,
    providerName,
    selectedValidator,
  ]);

  const useApprove = useMemo(() => !!approveType, [approveType]);
  const usePermit2Approve = approveType === EApproveType.Permit;
  const permitSignatureRef = useRef<string | undefined>(undefined);
  const permit2DataRef = useRef<IEarnPermit2ApproveSignData | undefined>(
    undefined,
  );
  const allowanceAbortRef = useRef<AbortController | undefined>(undefined);
  const isFocus = useIsFocused();

  const {
    allowance,
    allowanceAvailable,
    allowanceError,
    loading: loadingAllowance,
    trackAllowance,
    retryAllowance,
    fetchAllowanceResponse,
  } = useTrackTokenAllowance({
    providerName,
    accountId: approveTarget.accountId,
    networkId: approveTarget.networkId,
    tokenAddress: approveTarget.token?.address || '',
    spenderAddress: approveTarget.spenderAddress,
    enabled: Boolean(
      useApprove && approveTarget.token && !approveTarget.token.isNative,
    ),
    initialValue: preparationPolicy
      ? currentAllowance
      : (currentAllowance ?? '0'),
    expectedAccountAddress: preparationPolicy ? taskAccountAddress : undefined,
    refreshVersion: preparationPolicy
      ? protocolInfo?.allowanceRefreshVersion
      : undefined,
    deferInitialRead: Boolean(
      preparationPolicy && footerActionOverride?.loading,
    ),
    refreshOnMount: Boolean(preparationPolicy),
    retryTrackingOnError: Boolean(preparationPolicy),
    approveType,
  });
  const shouldApproveWhenFocused = useMemo(() => {
    if (!useApprove) {
      return false;
    }

    const amountValueBN = BigNumber(amountValue);
    const allowanceBN = new BigNumber(allowance);

    permitSignatureRef.current = undefined;
    permit2DataRef.current = undefined;
    if (usePermit2Approve) {
      // Check permit cache first
      const permitCache = getPermitCache({
        providerName,
        approveSpenderAddress: getEarnProtocol(
          providerName,
        ).resolveAllowanceSpenderAddress({
          networkId: approveTarget.networkId,
          approveType,
          approveSpenderAddress: approveTarget.spenderAddress,
        }),
        accountId: approveTarget.accountId,
        networkId: approveTarget.networkId,
        tokenAddress: approveTarget.token?.address || '',
        amount: amountValue,
      });
      if (
        permitCache?.accountAddress &&
        taskAccountAddress &&
        isTaskAccountAddress(
          { networkId, accountAddress: taskAccountAddress },
          permitCache.accountAddress,
        )
      ) {
        permitSignatureRef.current = permitCache.signature;
        permit2DataRef.current = permitCache.permit2Data;
        return false;
      }
    }

    return !amountValueBN.isNaN() && allowanceBN.lt(amountValue);
  }, [
    useApprove,
    amountValue,
    allowance,
    usePermit2Approve,
    getPermitCache,
    providerName,
    approveType,
    approveTarget.spenderAddress,
    approveTarget.accountId,
    approveTarget.networkId,
    approveTarget.token?.address,
    taskAccountAddress,
    networkId,
  ]);
  const lastFocusedShouldApproveRef = useRef(shouldApproveWhenFocused);
  if (isFocus) {
    lastFocusedShouldApproveRef.current = shouldApproveWhenFocused;
  }
  const shouldApprove = isFocus
    ? shouldApproveWhenFocused
    : useApprove && lastFocusedShouldApproveRef.current;
  const isWrapStake = stakePlan.execution === 'wrappedTask';
  const confirmationAction = getStakeTransactionConfirmationAction({
    stakeType,
    shouldApprove,
    usePermitApprove: usePermit2Approve,
  });
  const isPreparationStep = isWrapStake || confirmationAction === 'approve';
  // A permit is consumed by the deposit, but signing it is still a setup
  // step. Keep the preview gate separate from fee and submission actions.
  const awaitingApproval =
    isEarnDesktopDesign &&
    useApprove &&
    (shouldApprove ||
      approving ||
      loadingAllowance ||
      (Boolean(approveTarget.token && !approveTarget.token.isNative) &&
        !allowanceAvailable));
  const isPreparationQuoteDeferred = Boolean(
    preparationPolicy && isPreparationStep,
  );
  const estimateFeeScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      protocolInfo?.earnAccount?.accountAddress,
      networkId,
      providerName,
      protocolInfo?.vault,
      tokenInfo?.token.address,
      actionSymbol,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      stakeType,
      approveTarget.spenderAddress,
      approveType,
      amountValue,
      allowance,
      confirmationAction,
      preparationPolicy,
    ]),
  );
  const feeDisplayScopeKey = JSON.stringify([
    accountId,
    protocolInfo?.earnAccount?.accountAddress,
    networkId,
    providerName,
    protocolInfo?.vault,
    tokenInfo?.token.address,
    actionSymbol,
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    stakeType,
    approveTarget.spenderAddress,
    approveType,
    allowance,
    confirmationAction,
    preparationPolicy,
  ]);
  const [displayFee, setDisplayFee] = useState<{
    feePayerAddress?: string;
    scope: string;
    amount: string;
    fee?: IEarnEstimateFeeResp;
  }>();
  const hideYieldPreview = Boolean(
    isPreparationQuoteDeferred || (preparationPolicy && shouldApprove),
  );

  const [transactionConfirmation, setTransactionConfirmation] = useState<
    IStakeTransactionConfirmation | undefined
  >();
  const validatorIdentity = validatorStake.identity;

  const fetchTransactionConfirmation = useCallback(
    async (
      amount: string,
      depositTokenAddress = transactionInputTokenAddress,
    ) => {
      if (isDisabled) {
        return undefined;
      }
      const resp =
        await backgroundApiProxy.serviceStaking.getTransactionConfirmation({
          networkId,
          provider: providerName,
          symbol: actionSymbol,
          vault: shouldSendProtocolVault ? protocolInfo?.vault || '' : '',
          accountAddress: protocolInfo?.earnAccount?.accountAddress || '',
          action: ECheckAmountActionType.STAKING,
          amount,
          identity: validatorIdentity,
          inputTokenAddress: depositTokenAddress,
          outputTokenAddress: transactionOutputTokenAddress,
          slippage: pendleSlippage,
        });
      return resp;
    },
    [
      isDisabled,
      networkId,
      providerName,
      actionSymbol,
      shouldSendProtocolVault,
      protocolInfo?.vault,
      protocolInfo?.earnAccount?.accountAddress,
      validatorIdentity,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      pendleSlippage,
    ],
  );

  const transactionConfirmationRequestIdRef = useRef(0);
  const transactionConfirmationScopeRef = useRef({
    fetchConfirmation: fetchTransactionConfirmation,
    isPreparationQuoteDeferred,
    isAmountPrecisionInvalid,
    shouldApprove,
    amount: amountValue,
    generation: 0,
  });
  useLayoutEffect(() => {
    transactionConfirmationAmountRef.current = amountValue;
    if (
      transactionConfirmationScopeRef.current.fetchConfirmation !==
        fetchTransactionConfirmation ||
      transactionConfirmationScopeRef.current.isPreparationQuoteDeferred !==
        isPreparationQuoteDeferred ||
      transactionConfirmationScopeRef.current.isAmountPrecisionInvalid !==
        isAmountPrecisionInvalid ||
      transactionConfirmationScopeRef.current.shouldApprove !== shouldApprove ||
      transactionConfirmationScopeRef.current.amount !== amountValue
    ) {
      transactionConfirmationRequestIdRef.current += 1;
      transactionConfirmationScopeRef.current = {
        fetchConfirmation: fetchTransactionConfirmation,
        isPreparationQuoteDeferred,
        isAmountPrecisionInvalid,
        shouldApprove,
        amount: amountValue,
        generation: transactionConfirmationScopeRef.current.generation + 1,
      };
    }
  }, [
    amountValue,
    fetchTransactionConfirmation,
    isAmountPrecisionInvalid,
    isPreparationQuoteDeferred,
    shouldApprove,
  ]);
  useLayoutEffect(
    () => () => {
      transactionConfirmationRequestIdRef.current += 1;
      transactionConfirmationScopeRef.current.generation += 1;
    },
    [],
  );
  const transactionConfirmationDataScopeRef = useRef<
    | {
        fetchConfirmation: typeof fetchTransactionConfirmation;
        amount: string;
        shouldApprove: boolean;
      }
    | undefined
  >(undefined);
  const [displayQuote, setDisplayQuote] = useState<{
    fetchConfirmation: typeof fetchTransactionConfirmation;
    amount: string;
    confirmation?: IStakeTransactionConfirmation;
  }>();
  const [failedQuote, setFailedQuote] = useState<{
    fetchConfirmation: typeof fetchTransactionConfirmation;
    amount: string;
  }>();
  const updateTransactionConfirmation = useCallback(
    (
      response: IStakeTransactionConfirmation | undefined,
      amount = amountValue,
      approvedScope = transactionConfirmationScopeRef.current.shouldApprove,
    ) => {
      transactionConfirmationDataScopeRef.current = {
        fetchConfirmation: fetchTransactionConfirmation,
        amount,
        shouldApprove: approvedScope,
      };
      setTransactionConfirmation(response);
      setFailedQuote(undefined);
      setDisplayQuote({
        fetchConfirmation: fetchTransactionConfirmation,
        amount,
        confirmation: response,
      });
    },
    [fetchTransactionConfirmation, amountValue],
  );

  const [transactionConfirmationLoading, setTransactionConfirmationLoading] =
    useState(false);
  // Whether getTransactionConfirmation has settled at least once (success OR
  // failure). The summary placeholder below is restricted to this first-load
  // window: protocols whose response carries no summary would otherwise pulse
  // the skeleton on every amount edit, and a failed first request would leave
  // the skeleton stuck forever.
  const [transactionConfirmationSettled, setTransactionConfirmationSettled] =
    useState(false);

  useEffect(() => {
    if (!isAmountPrecisionInvalid) return;
    transactionConfirmationDataScopeRef.current = undefined;
    setDisplayQuote(undefined);
    setFailedQuote(undefined);
  }, [isAmountPrecisionInvalid]);

  const debouncedFetchTransactionConfirmation = useDebouncedCallback(
    async (amount?: string) => {
      if (
        isEarnDesktopDesign &&
        transactionConfirmationScopeRef.current.isPreparationQuoteDeferred
      )
        return;
      transactionConfirmationRequestIdRef.current += 1;
      const requestId = transactionConfirmationRequestIdRef.current;
      const fetchConfirmation = fetchTransactionConfirmation;
      const generation = transactionConfirmationScopeRef.current.generation;
      const approvedScope =
        transactionConfirmationScopeRef.current.shouldApprove;
      const isCurrentRequest = () =>
        transactionConfirmationRequestIdRef.current === requestId &&
        transactionConfirmationAmountRef.current === amount &&
        transactionConfirmationScopeRef.current.generation === generation;
      setTransactionConfirmationLoading(true);
      try {
        const resp = await fetchConfirmation(amount || '0');
        if (!isCurrentRequest()) {
          return;
        }
        updateTransactionConfirmation(resp, amount, approvedScope);
        setFailedQuote(undefined);
        if (
          resp &&
          amount &&
          Number(amount) > 0 &&
          !isPreparationQuoteDeferred
        ) {
          onQuoteReset?.();
        }
      } catch {
        if (isCurrentRequest()) {
          transactionConfirmationDataScopeRef.current = undefined;
          setTransactionConfirmation(undefined);
          setFailedQuote({ fetchConfirmation, amount: amount || '' });
        }
      } finally {
        if (isCurrentRequest()) {
          setTransactionConfirmationSettled(true);
          setTransactionConfirmationLoading(false);
        }
      }
    },
    350,
  );

  useEffect(() => {
    // Switching ETH/WETH can keep the same amount, but the old quote describes a different action.
    transactionConfirmationDataScopeRef.current = undefined;
    if (isPreparationQuoteDeferred) {
      setDisplayQuote(undefined);
      setFailedQuote(undefined);
    }
    setTransactionConfirmation(undefined);
    setTransactionConfirmationLoading(false);
    setTransactionConfirmationSettled(false);
  }, [fetchTransactionConfirmation, isPreparationQuoteDeferred]);

  const protocolVault = shouldSendProtocolVault
    ? protocolInfo?.vault || ''
    : undefined;

  const fetchEstimateWithPayer = useCallback(
    async (
      amount?: string,
      action = confirmationAction,
      deposit?: { inputTokenAddress: string; stakeType: IEarnStakeType },
      hasCachedPermit = false,
    ) => {
      if (!amount) {
        return undefined;
      }
      const amountNumber = BigNumber(amount);
      if (amountNumber.isZero() || amountNumber.isNaN()) {
        return undefined;
      }

      const needsAllowance = amountNumber.gt(allowance);
      const useCachedMorphoPermit = Boolean(
        usePermit2Approve &&
        needsAllowance &&
        hasCachedPermit &&
        earnUtils.isMorphoProvider({ providerName }),
      );
      if (usePermit2Approve && needsAllowance && !useCachedMorphoPermit) {
        return undefined;
      }
      const permitParams: {
        approveType?: EApproveType.Permit;
      } = usePermit2Approve ? { approveType: EApproveType.Permit } : {};

      // Force the server's gas-limit estimate without placing a Permit in a GET query.
      const account = useCachedMorphoPermit
        ? undefined
        : await backgroundApiProxy.serviceAccount.getAccount({
            accountId,
            networkId,
          });
      const resp = await backgroundApiProxy.serviceStaking.estimateFee({
        networkId,
        provider: providerName,
        symbol: actionSymbol,
        action,
        amount: amountNumber.toFixed(),
        protocolVault,
        accountAddress: account?.address,
        inputTokenAddress:
          deposit?.inputTokenAddress ?? transactionInputTokenAddress,
        outputTokenAddress: transactionOutputTokenAddress,
        stakeType: deposit?.stakeType ?? stakeType,
        ...permitParams,
      });
      return resp
        ? { fee: resp, feePayerAddress: account?.address }
        : undefined;
    },
    [
      accountId,
      allowance,
      networkId,
      protocolVault,
      providerName,
      confirmationAction,
      actionSymbol,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      stakeType,
      usePermit2Approve,
    ],
  );

  const fetchEstimateFeeResp = useCallback(
    async (...params: Parameters<typeof fetchEstimateWithPayer>) =>
      (await fetchEstimateWithPayer(...params))?.fee,
    [fetchEstimateWithPayer],
  );
  const estimateFeeRequestIdRef = useRef(0);
  const debouncedFetchEstimateFeeResp = useDebouncedCallback(
    async (amount?: string) => {
      estimateFeeRequestIdRef.current += 1;
      const requestId = estimateFeeRequestIdRef.current;
      const isCurrentScope = estimateFeeScope.capture();
      if (!isCurrentScope()) return;
      const amountNumber = new BigNumber(amount || '0');
      const allowanceNumber = new BigNumber(allowance);
      if (
        preparationPolicy &&
        confirmationAction === 'approve' &&
        tokenInfo?.token &&
        earnUtils.isUSDTonETHNetwork(tokenInfo.token) &&
        allowanceNumber.isFinite() &&
        allowanceNumber.gt(0) &&
        amountNumber.isFinite() &&
        amountNumber.gt(allowanceNumber)
      ) {
        setEstimateFeeResp(undefined);
        setDisplayFee({ scope: feeDisplayScopeKey, amount: amount ?? '' });
        return;
      }
      try {
        const estimate = await fetchEstimateWithPayer(amount);
        const resp = estimate?.fee;
        if (isCurrentScope() && requestId === estimateFeeRequestIdRef.current) {
          setEstimateFeeResp(resp);
          setDisplayFee({
            scope: feeDisplayScopeKey,
            amount: amount ?? '',
            fee: resp,
            feePayerAddress: estimate?.feePayerAddress,
          });
        }
      } catch (error) {
        if (!isCurrentScope() || requestId !== estimateFeeRequestIdRef.current)
          return;
        setDisplayFee({ scope: feeDisplayScopeKey, amount: amount ?? '' });
        throw error;
      }
    },
    350,
  );

  const checkEstimateGasAlert = useCallback(
    async (
      onNext: () => Promise<void> | undefined,
      action = confirmationAction,
      isCurrent: () => boolean = () => true,
      isActionCurrent: () => boolean = isCurrent,
    ) => {
      if (!isCurrent()) return;
      if (usePermit2Approve) {
        return onNext();
      }

      setApproving(true);

      const response = await fetchEstimateFeeResp(amountValue, action).finally(
        () => {
          if (isCurrent()) setApproving(false);
        },
      );
      if (!isActionCurrent()) return;
      if (!response) {
        return onNext();
      }
      const daySpent = Number(response?.coverFeeSeconds || 0) / 3600 / 24;

      if (!daySpent || daySpent <= 5) {
        return onNext();
      }

      const accepted = await waitForStakeEstimateGasAlert({
        showAlert: showEstimateGasAlert,
        daysConsumed: formatStakingDistanceToNowStrict(
          response.coverFeeSeconds,
        ),
        estFiatValue: response.feeFiatValue,
      });
      if (accepted && isActionCurrent()) await onNext();
    },
    [
      usePermit2Approve,
      fetchEstimateFeeResp,
      amountValue,
      showEstimateGasAlert,
      confirmationAction,
    ],
  );

  const wrapStakeLabel = useMemo(
    () =>
      intl.formatMessage(
        { id: ETranslations.Limit_native_token_no_sell_wrap },
        {
          token:
            (preparationPolicy && postWrapApproveTarget?.token?.symbol) ||
            actionSymbol ||
            tokenInfo?.token.symbol ||
            tokenSymbol ||
            '',
        },
      ),
    [
      actionSymbol,
      intl,
      preparationPolicy,
      postWrapApproveTarget?.token?.symbol,
      tokenInfo?.token.symbol,
      tokenSymbol,
    ],
  );

  const fetchPostWrapAllowance = useCallback(async () => {
    if (
      !isWrapStake ||
      !postWrapApproveTarget?.token?.address ||
      !postWrapApproveTarget.spenderAddress
    ) {
      return undefined;
    }

    const allowanceInfo =
      await backgroundApiProxy.serviceStaking.fetchTokenAllowance({
        accountId,
        networkId,
        spenderAddress: postWrapApproveTarget.spenderAddress,
        tokenAddress: postWrapApproveTarget.token.address,
      });

    return allowanceInfo.allowanceParsed;
  }, [
    accountId,
    isWrapStake,
    networkId,
    postWrapApproveTarget?.spenderAddress,
    postWrapApproveTarget?.token?.address,
  ]);

  const getShouldShowPostWrapApproveStep = useCallback(
    (allowanceValue?: string) => {
      if (!isWrapStake) {
        return false;
      }

      const amountBN = new BigNumber(amountValue);
      if (amountBN.isNaN() || amountBN.lte(0)) {
        return false;
      }

      if (
        !postWrapApproveTarget?.token?.address ||
        !postWrapApproveTarget.spenderAddress
      ) {
        return true;
      }

      if (!allowanceValue?.trim()) return true;
      const allowanceBN = new BigNumber(allowanceValue);
      return (
        !allowanceBN.isFinite() ||
        allowanceBN.isNegative() ||
        allowanceBN.lt(amountBN)
      );
    },
    [
      amountValue,
      isWrapStake,
      postWrapApproveTarget?.spenderAddress,
      postWrapApproveTarget?.token?.address,
    ],
  );

  const postWrapAllowanceScope = useMemo(
    () => ({ accountId, networkId, fetchPostWrapAllowance }),
    [accountId, networkId, fetchPostWrapAllowance],
  );
  const { result: postWrapAllowanceResult } = usePromiseResult(
    async () => ({
      scope: postWrapAllowanceScope,
      allowance: await fetchPostWrapAllowance(),
    }),
    [fetchPostWrapAllowance, postWrapAllowanceScope],
    {
      undefinedResultIfReRun: true,
      undefinedResultIfError: true,
      keepResultIfError: true,
    },
  );

  const estimatedShouldShowPostWrapApproveStep = useMemo(
    () =>
      getShouldShowPostWrapApproveStep(
        postWrapAllowanceResult?.scope === postWrapAllowanceScope
          ? postWrapAllowanceResult.allowance
          : undefined,
      ),
    [
      getShouldShowPostWrapApproveStep,
      postWrapAllowanceResult,
      postWrapAllowanceScope,
    ],
  );
  const [
    shouldShowPostWrapApproveStepOverride,
    setShouldShowPostWrapApproveStepOverride,
  ] = useState<boolean | undefined>(undefined);
  const taskApproval = activeDepositTask?.steps.find(
    (step) => step.kind === 'approve',
  );
  const shouldShowPostWrapApproveStep =
    taskApproval?.status.type === 'skipped'
      ? false
      : (shouldShowPostWrapApproveStepOverride ??
        estimatedShouldShowPostWrapApproveStep);

  const stakeProgressStep2LabelId = useMemo(() => {
    if (shouldShowPostWrapApproveStep) {
      return ETranslations.global_approve;
    }
    // A market's stake is a purchase (Pendle's PT): "Buy", as its page and
    // its position say, not the trade behind it (12-11)
    return stakePresentation.action === 'swap'
      ? ETranslations.global_buy
      : undefined;
  }, [stakePresentation.action, shouldShowPostWrapApproveStep]);

  const stakeProgressStep3LabelId = shouldShowPostWrapApproveStep
    ? ETranslations.earn_deposit
    : undefined;

  useEffect(() => {
    if (isRetainedTask) {
      debouncedFetchEstimateFeeResp.cancel();
      debouncedFetchTransactionConfirmation.cancel();
      setTransactionConfirmation(undefined);
      setTransactionConfirmationLoading(false);
      return;
    }
    const amountValueBN = new BigNumber(amountValue);
    if (
      !isPreparationQuoteDeferred &&
      !isAmountPrecisionInvalid &&
      !isInvalidAmount(amountValue) &&
      amountValueBN.isGreaterThan(0)
    ) {
      void debouncedFetchTransactionConfirmation(amountValue);
    } else {
      debouncedFetchTransactionConfirmation.cancel();
      setTransactionConfirmation(undefined);
      setTransactionConfirmationLoading(false);
    }
    return () => {
      debouncedFetchTransactionConfirmation.cancel();
    };
  }, [
    shouldApprove,
    amountValue,
    debouncedFetchEstimateFeeResp,
    debouncedFetchTransactionConfirmation,
    fetchTransactionConfirmation,
    validatorIdentity,
    isPreparationQuoteDeferred,
    isRetainedTask,
    isAmountPrecisionInvalid,
  ]);

  const fetchCurrentRefreshQuote = useCallback(
    async (amount: string) => {
      const scope = transactionConfirmationScopeRef.current;
      if (scope.isAmountPrecisionInvalid)
        throw new OneKeyLocalError('Earn amount precision changed');
      debouncedFetchTransactionConfirmation.cancel();
      transactionConfirmationRequestIdRef.current += 1;
      const requestId = transactionConfirmationRequestIdRef.current;
      const fetchConfirmation = fetchTransactionConfirmation;
      const generation = scope.generation;
      const approvedScope = scope.shouldApprove;
      const isCurrentRequest = () =>
        transactionConfirmationRequestIdRef.current === requestId &&
        transactionConfirmationAmountRef.current === amount &&
        transactionConfirmationScopeRef.current.generation === generation;
      try {
        const result = await fetchConfirmation(amount);
        if (
          !isCurrentRequest() ||
          transactionConfirmationScopeRef.current.isAmountPrecisionInvalid
        )
          throw new OneKeyLocalError('Earn amount precision changed');
        updateTransactionConfirmation(result, amount, approvedScope);
        return result;
      } catch (error) {
        if (
          isCurrentRequest() &&
          !transactionConfirmationScopeRef.current.isAmountPrecisionInvalid
        ) {
          transactionConfirmationDataScopeRef.current = undefined;
          setTransactionConfirmation(undefined);
          setFailedQuote({ fetchConfirmation, amount: amount || '' });
        }
        throw error;
      } finally {
        if (isCurrentRequest()) {
          setTransactionConfirmationSettled(true);
          setTransactionConfirmationLoading(false);
        }
      }
    },
    [
      debouncedFetchTransactionConfirmation,
      fetchTransactionConfirmation,
      updateTransactionConfirmation,
    ],
  );
  const { quoteRefreshing, handleLocalRefreshQuote } = useQuoteRefresh({
    enabled:
      stakePresentation.quoteRefresh === 'periodic' &&
      !isPreparationQuoteDeferred &&
      !isRetainedTask &&
      !isAmountPrecisionInvalid,
    refreshKey,
    amountValue,
    fetchTransactionConfirmation: fetchCurrentRefreshQuote,
    setTransactionConfirmation: updateTransactionConfirmation,
    onQuoteReset,
    onQuoteRefreshingChange,
  });

  useEffect(
    () => () => {
      allowanceAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    allowanceAbortRef.current?.abort();
    setApproving(false);
  }, [approvalScopeKey, recoveryBlocked]);

  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: approveTarget.accountId,
    networkId: approveTarget.networkId,
  });

  const [amountValidation, setAmountValidation] = useState<{
    message: string;
    alerts: ICheckAmountAlert[];
    failed?: boolean;
  }>({ message: '', alerts: [] });
  const amountValidationRef = useRef(amountValidation);
  const updateAmountValidation = useCallback(
    (next: {
      message: string;
      alerts: ICheckAmountAlert[];
      failed?: boolean;
    }) => {
      amountValidationRef.current = next;
      setAmountValidation(next);
    },
    [],
  );
  const {
    message: checkAmountMessage,
    alerts: checkAmountAlerts,
    failed: checkAmountFailed,
  } = amountValidation;
  const [checkAmountLoading, setCheckAmountLoading] = useState(false);
  const checkAmountLoadingRef = useRef(false);
  const updateCheckAmountLoading = useCallback((loading: boolean) => {
    checkAmountLoadingRef.current = loading;
    setCheckAmountLoading(loading);
  }, []);
  // Consuming a handoff removes autoSubmitKey. Keep its last value so that
  // only a new handoff, not consumption, starts another amount check.
  const [checkHandoffKey, setCheckHandoffKey] = useState(autoSubmitKey);
  const [handoffCheckEpoch, setHandoffCheckEpoch] = useState(0);
  const isHandoffTaskActive = Boolean(activeDepositTask);
  const suspendHandoffFormCheck =
    checkHandoffKey !== undefined && isHandoffTaskActive;
  const [settledHandoffCheck, setSettledHandoffCheck] = useState<{
    key: number;
    amount: string;
    scope: ReturnType<typeof useCommittedEarnScopeGuard>;
  }>();
  const [failedHandoffCheck, setFailedHandoffCheck] = useState<{
    key: number;
    amount: string;
    scope: ReturnType<typeof useCommittedEarnScopeGuard>;
    message: string;
  }>();
  const failedHandoffCheckRef = useRef(failedHandoffCheck);
  useLayoutEffect(() => {
    failedHandoffCheckRef.current = failedHandoffCheck;
  }, [failedHandoffCheck]);
  const failedAutoSubmitKeyRef = useRef<number | undefined>(undefined);
  if (autoSubmitKey !== undefined && autoSubmitKey !== checkHandoffKey) {
    setCheckHandoffKey(autoSubmitKey);
  }
  const handoffCheckScope = useCommittedEarnScopeGuard(
    checkHandoffKey !== undefined
      ? JSON.stringify([
          checkHandoffKey,
          accountId,
          protocolInfo?.earnAccount?.accountAddress,
          networkId,
          actionSymbol,
          providerName,
          protocolVault,
          transactionInputTokenAddress,
          transactionOutputTokenAddress,
          pendleSlippage,
          stakeType,
          validatorIdentity,
          decimals,
          isAmountPrecisionInvalid,
          amountValue,
        ])
      : 'no-handoff',
  );
  const activeHandoffCheckScope = suspendHandoffFormCheck
    ? undefined
    : handoffCheckScope;
  const checkAmountRequestIdRef = useRef(0);
  useLayoutEffect(() => {
    checkAmountRequestIdRef.current += 1;
  }, [isAmountPrecisionInvalid]);
  useLayoutEffect(() => {
    if (checkHandoffKey === undefined) return undefined;
    checkAmountRequestIdRef.current += 1;
    setSettledHandoffCheck(undefined);
    setFailedHandoffCheck(undefined);
    if (!isHandoffTaskActive) setHandoffCheckEpoch((previous) => previous + 1);
    updateCheckAmountLoading(false);
    return () => {
      checkAmountRequestIdRef.current += 1;
    };
  }, [
    checkHandoffKey,
    handoffCheckScope,
    isHandoffTaskActive,
    updateCheckAmountLoading,
  ]);
  const [checkedAmount, setCheckedAmount] = useState<{
    amount: string;
    requestId: number;
  }>();
  const wrapValidationAttemptRef = useRef(0);

  const quoteLoading = checkAmountLoading || transactionConfirmationLoading;

  const requestCheckAmount = useCallback(
    async (
      amount: string,
      identity?: string,
      deposit?: { inputTokenAddress: string; stakeType: IEarnStakeType },
    ) => {
      const response = await backgroundApiProxy.serviceStaking.checkAmount({
        accountId,
        networkId,
        symbol: actionSymbol,
        provider: providerName,
        action: identity
          ? ECheckAmountActionType.RESTAKE
          : ECheckAmountActionType.STAKING,
        amount,
        protocolVault,
        withdrawAll: false,
        identity,
        inputTokenAddress:
          deposit?.inputTokenAddress ?? transactionInputTokenAddress,
        outputTokenAddress: transactionOutputTokenAddress,
        slippage: pendleSlippage,
        stakeType: deposit?.stakeType ?? stakeType,
      });
      const message: unknown = response.message;
      return {
        ...response,
        message: typeof message === 'string' && message.trim() ? message : '',
      };
    },
    [
      accountId,
      networkId,
      actionSymbol,
      providerName,
      protocolVault,
      transactionInputTokenAddress,
      transactionOutputTokenAddress,
      pendleSlippage,
      stakeType,
    ],
  );

  const checkAmount = useDebouncedCallback(
    async ({
      amount,
      identity,
      requestId,
      handoffKey,
      handoffScope,
    }: {
      amount: string;
      identity?: string;
      requestId: number;
      handoffKey?: number;
      handoffScope: ReturnType<typeof useCommittedEarnScopeGuard>;
    }) => {
      if (
        requestId !== checkAmountRequestIdRef.current ||
        isInvalidAmount(amount)
      ) {
        return;
      }
      // An empty form is represented as "0" by the initial effect. Treat it as
      // not entered yet so the disabled CTA does not flash a loading spinner.
      if (new BigNumber(amount).isLessThanOrEqualTo(0)) {
        return;
      }
      if (handoffKey !== undefined && getCurrentDepositTaskHandle()) {
        if (requestId === checkAmountRequestIdRef.current) {
          updateCheckAmountLoading(false);
        }
        return;
      }
      updateCheckAmountLoading(true);
      try {
        const response = await requestCheckAmount(amount, identity);
        if (
          requestId !== checkAmountRequestIdRef.current ||
          (handoffKey !== undefined &&
            (!handoffScope.isCurrent() || getCurrentDepositTaskHandle()))
        ) {
          return;
        }

        const verdict = readEarnCheckAmountResponse(response);
        if (verdict.passed) {
          updateAmountValidation({
            message: '',
            alerts: verdict.alerts,
          });
          setCheckedAmount({ amount, requestId });
          if (handoffKey !== undefined) {
            setSettledHandoffCheck({
              key: handoffKey,
              amount,
              scope: handoffScope,
            });
            setFailedHandoffCheck(undefined);
          }
        } else {
          const message =
            response.message ||
            intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            });
          if (handoffKey !== undefined) {
            failedAutoSubmitKeyRef.current = handoffKey;
            setFailedHandoffCheck({
              key: handoffKey,
              amount,
              scope: handoffScope,
              message,
            });
          }
          updateAmountValidation({ message, alerts: [], failed: true });
        }
      } catch (error) {
        if (handoffKey !== undefined) {
          if (
            requestId === checkAmountRequestIdRef.current &&
            handoffScope.isCurrent() &&
            !getCurrentDepositTaskHandle()
          ) {
            const message = intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            });
            failedAutoSubmitKeyRef.current = handoffKey;
            setFailedHandoffCheck({
              key: handoffKey,
              amount,
              scope: handoffScope,
              message,
            });
            updateAmountValidation({ message, alerts: [], failed: true });
          }
          return;
        }
        // A check that could not run leaves this amount unchecked: the button
        // stays off with a message rather than keeping the last amount's result
        if (requestId === checkAmountRequestIdRef.current) {
          updateAmountValidation({
            message: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
            alerts: [],
            failed: true,
          });
        }
        if (!preparationPolicy || !isWrapStake) throw error;
        if (requestId === checkAmountRequestIdRef.current) {
          errorToastUtils.toastIfError(error);
          errorToastUtils.showToastOfError(error);
        }
      } finally {
        if (requestId === checkAmountRequestIdRef.current) {
          updateCheckAmountLoading(false);
        }
      }
    },
    300,
  );

  useEffect(() => {
    checkAmount.cancel();
    checkAmountRequestIdRef.current += 1;
    const requestId = checkAmountRequestIdRef.current;
    // A verdict holds only for what it was asked: another validator, slippage
    // or deposit type with the same amount waits for its own
    setCheckedAmount((current) => (current ? undefined : current));
    const amount = amountValue || '0';
    const cleanup = () => {
      checkAmount.cancel();
      if (requestId === checkAmountRequestIdRef.current) {
        checkAmountRequestIdRef.current += 1;
      }
    };

    if (isRetainedTask) {
      if (checkHandoffKey !== undefined) setSettledHandoffCheck(undefined);
      updateAmountValidation({ message: '', alerts: [] });
      updateCheckAmountLoading(false);
      return cleanup;
    }

    if (suspendHandoffFormCheck) {
      updateCheckAmountLoading(false);
      return cleanup;
    }
    if (!activeHandoffCheckScope) return cleanup;

    if (isAmountPrecisionInvalid || isInvalidAmount(amount)) {
      if (checkHandoffKey !== undefined)
        setSettledHandoffCheck({
          key: checkHandoffKey,
          amount,
          scope: activeHandoffCheckScope,
        });
      updateCheckAmountLoading(false);
      return cleanup;
    }

    if (new BigNumber(amount).isLessThanOrEqualTo(0)) {
      if (checkHandoffKey !== undefined)
        setSettledHandoffCheck({
          key: checkHandoffKey,
          amount,
          scope: activeHandoffCheckScope,
        });
      updateAmountValidation({ message: '', alerts: [] });
      updateCheckAmountLoading(false);
      return cleanup;
    }

    // The button waits for this amount's check from the keystroke on, not
    // from when the debounce fires
    updateCheckAmountLoading(true);
    void checkAmount({
      amount,
      identity: validatorIdentity,
      requestId,
      handoffKey: checkHandoffKey,
      handoffScope: activeHandoffCheckScope,
    });
    return cleanup;
  }, [
    checkAmount,
    validatorIdentity,
    amountValue,
    updateAmountValidation,
    updateCheckAmountLoading,
    isRetainedTask,
    isAmountPrecisionInvalid,
    checkHandoffKey,
    handoffCheckEpoch,
    activeHandoffCheckScope,
    suspendHandoffFormCheck,
    requestCheckAmount,
  ]);

  const isInitialAmountAppliedRef = useRef(
    Boolean(getStartAmount(initialAmount, decimals)),
  );
  const amountAccountScope = JSON.stringify([accountId, networkId, draftKey]);
  const amountSeedRef = useRef<{
    handoffKey: number | undefined;
    accountScope: string;
    pendingAmount?: string;
  }>({
    handoffKey: autoSubmitKey,
    accountScope: amountAccountScope,
  });
  useLayoutEffect(() => {
    const current = amountSeedRef.current;
    const accountScope = amountAccountScope;
    const newHandoff =
      autoSubmitKey !== undefined && current.handoffKey !== autoSubmitKey;
    if (newHandoff) {
      amountSeedRef.current = {
        handoffKey: autoSubmitKey,
        accountScope,
      };
      isInitialAmountAppliedRef.current = false;
    } else if (current.accountScope !== accountScope) {
      amountSeedRef.current = {
        handoffKey: current.handoffKey,
        accountScope,
      };
      if (current.handoffKey !== undefined || externalAmount)
        isInitialAmountAppliedRef.current = true;
    }
  }, [amountAccountScope, autoSubmitKey, externalAmount]);
  const userEditRevisionRef = useRef(0);
  const [emptyEditRevision, setEmptyEditRevision] = useState(0);
  const autoSubmittedKeyRef = useRef<number | undefined>(undefined);
  const cancelAutoSubmitForEdit = useCallback(() => {
    if (
      autoSubmitKey === undefined ||
      autoSubmittedKeyRef.current === autoSubmitKey
    )
      return;
    autoSubmittedKeyRef.current = autoSubmitKey;
    onAutoSubmit?.();
  }, [autoSubmitKey, onAutoSubmit]);
  const onChangeAmountValue = useCallback(
    (text: string, isUserEdit = false) => {
      if (!draftKey || !draftGuard.isCurrent()) return false;
      if (
        submitting ||
        submissionLockRef.current ||
        activeDepositTask ||
        getCurrentDepositTaskHandle()
      )
        return false;
      if (isUserEdit) {
        userEditRevisionRef.current += 1;
        isInitialAmountAppliedRef.current = true;
        amountSeedRef.current.pendingAmount = undefined;
        if (text === '' && typedAmountValue === '')
          setEmptyEditRevision((revision) => revision + 1);
        cancelAutoSubmitForEdit();
      }
      const value = fillLeadingZero(text);
      const isReducingPrecision = Boolean(
        isRawPrecisionOverflow &&
        countDecimalPlaces(value) < countDecimalPlaces(typedAmountValue) &&
        validateAmountInputForStaking(
          value,
          countDecimalPlaces(typedAmountValue),
        ),
      );
      if (
        !validateAmountInputForStaking(value, decimals) &&
        !isReducingPrecision
      ) {
        return false;
      }
      const normalizedAmount = getTypedAmountValue(value);
      const amountChanged = normalizedAmount !== amountValue;
      if (amountChanged) estimateFeeRequestIdRef.current += 1;
      const valueBN = new BigNumber(value);
      if (valueBN.isNaN()) {
        if (value === '') {
          setAmountValue('');
          updateAmountValidation({ message: '', alerts: [] });
          if (amountChanged) void debouncedFetchEstimateFeeResp();
          return true;
        }
        return false;
      }
      const isOverflowDecimals = Boolean(
        decimals &&
        Number(decimals) > 0 &&
        countDecimalPlaces(value) > decimals,
      );
      if (!isOverflowDecimals || isReducingPrecision) {
        setAmountValue(value);
        if (amountChanged) void debouncedFetchEstimateFeeResp(normalizedAmount);
        return true;
      }
      return false;
    },
    [
      decimals,
      debouncedFetchEstimateFeeResp,
      amountValue,
      submitting,
      updateAmountValidation,
      getCurrentDepositTaskHandle,
      activeDepositTask,
      cancelAutoSubmitForEdit,
      isRawPrecisionOverflow,
      typedAmountValue,
      draftKey,
      draftGuard,
      setAmountValue,
    ],
  );
  const onUserChangeAmountValue = useCallback(
    (value: string) => {
      return onChangeAmountValue(value, true);
    },
    [onChangeAmountValue],
  );

  const onAmountChangeRef = useRef(onAmountChange);
  onAmountChangeRef.current = onAmountChange;
  const initialAmountRef = useRef(initialAmount);
  initialAmountRef.current = initialAmount;
  useEffect(() => {
    if (initialAmountRef.current && !isInitialAmountAppliedRef.current) return;
    onAmountChangeRef.current?.(typedAmountValue);
  }, [emptyEditRevision, typedAmountValue]);
  useEffect(() => {
    if (
      isInitialAmountAppliedRef.current ||
      !initialAmount ||
      decimals === undefined ||
      isRetainedTask
    ) {
      return;
    }
    const startAmount = getStartAmount(initialAmount, decimals);
    if (startAmount) {
      if (!onChangeAmountValue(startAmount)) return;
      if (getTypedAmountValue(startAmount) !== amountValue) {
        amountSeedRef.current.pendingAmount = getTypedAmountValue(startAmount);
      }
    }
    isInitialAmountAppliedRef.current = true;
  }, [
    amountValue,
    decimals,
    initialAmount,
    isRetainedTask,
    onChangeAmountValue,
  ]);

  const onBlurAmountValue = useOnBlurAmountValue(
    typedAmountValue,
    setAmountValue,
  );
  const [stakeProgressStep, setStakeProgressStep] = useState(
    EStakeProgressStep.approve,
  );
  const handleStakeProgressChange = useCallback(
    (step: number, options?: { shouldShowPostWrapApproveStep?: boolean }) => {
      if (options?.shouldShowPostWrapApproveStep !== undefined) {
        setShouldShowPostWrapApproveStepOverride(
          options.shouldShowPostWrapApproveStep,
        );
      }
      setStakeProgressStep(step);
    },
    [],
  );

  useEffect(() => {
    setShouldShowPostWrapApproveStepOverride(undefined);
    setStakeProgressStep(EStakeProgressStep.approve);
  }, [
    accountId,
    amountValue,
    networkId,
    postWrapApproveTarget?.spenderAddress,
    postWrapApproveTarget?.token?.address,
    stakeType,
  ]);

  const maxAmountValue = useMemo(() => {
    const balanceBN = new BigNumber(balance);
    if (balanceBN.isNaN()) {
      return balance;
    }

    const maxAmountBN = tokenInfo?.token?.isNative
      ? BigNumber.max(0, balanceBN.minus(minTransactionFee))
      : balanceBN;

    return typeof decimals === 'number'
      ? maxAmountBN.decimalPlaces(decimals, BigNumber.ROUND_DOWN).toFixed()
      : maxAmountBN.toFixed();
  }, [balance, decimals, minTransactionFee, tokenInfo?.token?.isNative]);

  const reserveGasFormatter: INumberFormatProps = useMemo(
    () => ({
      formatter: 'balance',
      formatterOptions: {
        tokenSymbol: tokenSymbol || tokenInfo?.token.symbol,
      },
    }),
    [tokenInfo?.token.symbol, tokenSymbol],
  );

  const showNativeTokenMaxToast = useCallback(() => {
    if (!tokenInfo?.token?.isNative) {
      return;
    }

    const reserveFeeBN = new BigNumber(minTransactionFee || 0);
    const reserveFeeFormatted =
      reserveFeeBN.gt(0) && !reserveFeeBN.isNaN()
        ? numberFormat(reserveFeeBN.toFixed(), reserveGasFormatter)
        : undefined;

    const message = intl.formatMessage(
      {
        id: reserveFeeFormatted
          ? ETranslations.swap_native_token_max_tip_already
          : ETranslations.swap_native_token_max_tip,
      },
      {
        num_token: reserveFeeFormatted,
      },
    );

    Toast.message({
      title: message,
    });
  }, [
    intl,
    minTransactionFee,
    reserveGasFormatter,
    tokenInfo?.token?.isNative,
  ]);

  const onMax = useCallback(() => {
    showNativeTokenMaxToast();
    onUserChangeAmountValue(maxAmountValue);
  }, [maxAmountValue, onUserChangeAmountValue, showNativeTokenMaxToast]);

  const onSelectPercentageStage = useCallback(
    (percent: number) => {
      if (percent === 100) {
        onMax();
        return;
      }
      onUserChangeAmountValue(
        calcPercentBalance({
          balance,
          percent,
          decimals: Math.min(decimals ?? 6, 6),
        }),
      );
    },
    [balance, decimals, onUserChangeAmountValue, onMax],
  );

  const currentValue = useMemo<string | undefined>(() => {
    if (Number(amountValue) > 0 && Number(tokenInfo?.price) > 0) {
      const amountValueBn = new BigNumber(amountValue);
      return amountValueBn.multipliedBy(tokenInfo?.price ?? '0').toFixed();
    }
    return undefined;
  }, [amountValue, tokenInfo?.price]);

  const isInsufficientBalance = useMemo<boolean>(
    () => new BigNumber(amountValue).gt(balance),
    [amountValue, balance],
  );

  const isStakingCapFull = useMemo(() => {
    if (!protocolInfo?.remainingCap) {
      return false;
    }
    const remainingCapBN = new BigNumber(protocolInfo.remainingCap);
    return !remainingCapBN.isNaN() && remainingCapBN.isEqualTo(0);
  }, [protocolInfo?.remainingCap]);

  const isCheckAmountMessageError =
    amountValue?.length > 0 && (!!checkAmountMessage || !!checkAmountFailed);
  // An amount the form will not send (over the balance, refused by the check,
  // or finer than the token) has no fee: its row shows a dash (WAYS-06)
  const canEstimateFee =
    !isRetainedTask &&
    shouldEstimateEarnFee({
      amount: amountValue,
      isInsufficientBalance,
      isAmountInvalid: isAmountPrecisionInvalid || isCheckAmountMessageError,
    });
  useLayoutEffect(() => {
    estimateFeeRequestIdRef.current += 1;
    setEstimateFeeResp(undefined);
    debouncedFetchEstimateFeeResp.cancel();
    if (canEstimateFee) {
      void debouncedFetchEstimateFeeResp(amountValue);
    }
    return () => debouncedFetchEstimateFeeResp.cancel();
  }, [
    estimateFeeScope,
    preparationPolicy,
    amountValue,
    debouncedFetchEstimateFeeResp,
    canEstimateFee,
  ]);
  const isHandoffCheckPending =
    !isRetainedTask &&
    checkHandoffKey !== undefined &&
    (settledHandoffCheck?.key !== checkHandoffKey ||
      settledHandoffCheck.amount !== (amountValue || '0') ||
      settledHandoffCheck.scope !== handoffCheckScope);
  const currentHandoffCheckFailure =
    !isRetainedTask &&
    !suspendHandoffFormCheck &&
    failedHandoffCheck &&
    failedHandoffCheck.key === checkHandoffKey &&
    failedHandoffCheck.amount === (amountValue || '0') &&
    failedHandoffCheck.scope === handoffCheckScope
      ? failedHandoffCheck
      : undefined;
  const retryHandoffCheck = useCallback(() => {
    if (
      !currentHandoffCheckFailure ||
      currentHandoffCheckFailure !== failedHandoffCheckRef.current ||
      !currentHandoffCheckFailure.scope.isCurrent() ||
      getCurrentDepositTaskHandle() ||
      checkAmountLoadingRef.current
    )
      return;
    setFailedHandoffCheck(undefined);
    setHandoffCheckEpoch((previous) => previous + 1);
  }, [currentHandoffCheckFailure, getCurrentDepositTaskHandle]);

  const amountInputDisabled = useMemo(() => {
    return (
      isDisabled ||
      isStakeAssetLoading ||
      isStakingCapFull ||
      submitting ||
      Boolean(activeDepositTask)
    );
  }, [
    activeDepositTask,
    isDisabled,
    isStakeAssetLoading,
    isStakingCapFull,
    submitting,
  ]);

  // The Earn window keeps what the box shows for the next protocol's loading
  // form. Loaded, this form's box looks in use while its own asset is still
  // read, with the balance it had if it shows the same token: it doesn't dim
  // and lose its chips a second time (QA 054)
  const amountBoxTitle =
    inputTitle || intl.formatMessage({ id: ETranslations.earn_deposit });
  const amountBoxToken = {
    selectedTokenImageUri: tokenImageUri,
    selectedTokenImageLoading: tokenImageLoading,
    selectedTokenSymbol: tokenSymbol,
    selectedNetworkImageUri: networkLogoURI,
    ...tokenSelectorTriggerProps,
  };
  const amountBoxCarry = useEarnAmountBoxCarry(
    !isStakeAssetLoading &&
      !balanceLoading &&
      amountBoxToken.selectedTokenSymbol
      ? {
          title: amountBoxTitle,
          nativeNetworkId:
            tokenInfo?.token.isNative &&
            tokenInfo.token.symbol === amountBoxToken.selectedTokenSymbol
              ? networkId
              : undefined,
          tokenSymbol: amountBoxToken.selectedTokenSymbol,
          tokenImageUri: amountBoxToken.selectedTokenImageUri,
          networkImageUri: amountBoxToken.selectedNetworkImageUri,
          hasTokenPicker: Boolean(
            amountBoxToken.onPress || amountBoxToken.popover?.content,
          ),
          fiatValue: currentValue,
          currency: currencySymbol,
          balance,
        }
      : undefined,
  );
  const carriedAmountBox = amountBoxCarry?.box.current;
  // What still comes in after the form lands (its asset, the asset's
  // approval) takes a second or so; a box still waiting after that takes its
  // disabled look, as one that can't be used does
  const [isAmountBoxSettling, setIsAmountBoxSettling] = useState(() =>
    Boolean(carriedAmountBox),
  );
  useEffect(() => {
    if (!isAmountBoxSettling) return undefined;
    const timer = setTimeout(
      () => setIsAmountBoxSettling(false),
      AMOUNT_BOX_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [isAmountBoxSettling]);
  const holdsAmountBoxLook =
    isAmountBoxSettling &&
    amountInputDisabled &&
    !isStakingCapFull &&
    !submitting &&
    !activeDepositTask;
  const isOwnBalanceLoading =
    Boolean(balanceLoading) ||
    Boolean(isStakeAssetLoading) ||
    (Boolean(footerActionOverride?.loading) && !offerSwitch);
  const carriedBalance =
    holdsAmountBoxLook &&
    isOwnBalanceLoading &&
    carriedAmountBox?.tokenSymbol === amountBoxToken.selectedTokenSymbol &&
    // Network icons can be absent until the asset read finishes. For a
    // confirmed native asset, use its network identity throughout that read.
    (carriedAmountBox?.nativeNetworkId
      ? amountBoxCarry?.keepsToken &&
        carriedAmountBox.nativeNetworkId === networkId
      : carriedAmountBox?.networkImageUri ===
        amountBoxToken.selectedNetworkImageUri)
      ? carriedAmountBox?.balance
      : undefined;

  const approvalReady = earnUtils.isEarnApprovalReady({
    networkId,
    tokenIsNative: approveTarget.token?.isNative,
    approveSpenderAddress: approveTarget.spenderAddress,
  });
  const isDisable = useMemo(() => {
    const amountValueBN = BigNumber(amountValue);
    return (
      !approvalReady ||
      isAmountPrecisionInvalid ||
      isHandoffCheckPending ||
      amountValueBN.isNaN() ||
      amountValueBN.isLessThanOrEqualTo(0) ||
      isInsufficientBalance ||
      isCheckAmountMessageError ||
      checkAmountAlerts.length > 0 ||
      isStakingCapFull ||
      checkAmountLoading ||
      // Only the amount on screen, once checked, can be sent
      (!isRetainedTask &&
        !suspendHandoffFormCheck &&
        checkedAmount?.amount !== amountValue)
    );
  }, [
    approvalReady,
    isAmountPrecisionInvalid,
    isHandoffCheckPending,
    isRetainedTask,
    suspendHandoffFormCheck,
    checkedAmount?.amount,
    amountValue,
    isCheckAmountMessageError,
    checkAmountAlerts.length,
    isInsufficientBalance,
    isStakingCapFull,
    checkAmountLoading,
  ]);

  const daysSpent = useMemo(() => {
    if (estimateFeeResp?.coverFeeSeconds) {
      return formatStakingDistanceToNowStrict(estimateFeeResp.coverFeeSeconds);
    }
  }, [estimateFeeResp?.coverFeeSeconds]);

  const resetActionStateRef = useRef({
    actionGuard,
    footerActionOverride,
    isDisabled,
    recoveryBlocked,
    isStakeAssetLoading,
    isStakeAssetRefreshing,
    isAmountPrecisionExceeded,
    isInvalid: isDisable,
    isInvalidWithoutValidation: false,
    isInvalidAfterWrapWithoutValidation: false,
  });
  const resetActionState = useMemo(
    () => ({
      actionGuard,
      footerActionOverride,
      isDisabled,
      recoveryBlocked,
      isStakeAssetLoading,
      isStakeAssetRefreshing,
      isAmountPrecisionExceeded,
      isInvalid: isDisable,
      isInvalidWithoutValidation:
        isAmountPrecisionExceeded ||
        !new BigNumber(amountValue).isFinite() ||
        new BigNumber(amountValue).lte(0) ||
        isInsufficientBalance ||
        isStakingCapFull,
      isInvalidAfterWrapWithoutValidation:
        isAmountPrecisionExceeded ||
        !new BigNumber(amountValue).isFinite() ||
        new BigNumber(amountValue).lte(0) ||
        isStakingCapFull,
    }),
    [
      actionGuard,
      footerActionOverride,
      isDisabled,
      recoveryBlocked,
      isStakeAssetLoading,
      isStakeAssetRefreshing,
      isAmountPrecisionExceeded,
      isDisable,
      amountValue,
      isInsufficientBalance,
      isStakingCapFull,
    ],
  );
  const assetRefreshGenerationRef = useRef(0);
  useLayoutEffect(() => {
    if (
      resetActionState.isStakeAssetRefreshing &&
      !resetActionStateRef.current.isStakeAssetRefreshing
    ) {
      assetRefreshGenerationRef.current += 1;
    }
    resetActionStateRef.current = resetActionState;
  }, [resetActionState]);
  const verifyPreparedAction = useCallback(async (isCurrent: () => boolean) => {
    const actionState = resetActionStateRef.current;
    if (
      !isCurrent() ||
      actionState.isDisabled ||
      actionState.recoveryBlocked ||
      actionState.isStakeAssetLoading ||
      actionState.isStakeAssetRefreshing ||
      actionState.isInvalid ||
      actionState.footerActionOverride ||
      actionState.actionGuard?.action ||
      (actionState.actionGuard?.isActionAllowed
        ? !actionState.actionGuard.isActionAllowed()
        : actionState.actionGuard?.blocked)
    ) {
      return false;
    }
    const verify = actionState.actionGuard?.verifyBeforeAction;
    if (verify && !(await verify())) return false;
    const current = resetActionStateRef.current;
    return Boolean(
      isCurrent() &&
      !current.isDisabled &&
      !current.recoveryBlocked &&
      !current.isStakeAssetLoading &&
      !current.isStakeAssetRefreshing &&
      !current.isInvalid &&
      !current.footerActionOverride &&
      !current.actionGuard?.action &&
      (current.actionGuard?.isActionAllowed
        ? current.actionGuard.isActionAllowed()
        : !current.actionGuard?.blocked) &&
      current.actionGuard?.verifyBeforeAction === verify,
    );
  }, []);

  const canSendDepositTask = useCallback(
    (
      isCurrent: () => boolean,
      step: 'wrap' | 'resetApproval' | 'approve' | 'deposit',
    ) => {
      const state = resetActionStateRef.current;
      return Boolean(
        isCurrent() &&
        !state.isDisabled &&
        !state.recoveryBlocked &&
        !state.isStakeAssetLoading &&
        !state.isStakeAssetRefreshing &&
        !checkAmountLoadingRef.current &&
        (isWrapStake && step !== 'wrap'
          ? !state.isInvalidAfterWrapWithoutValidation
          : !state.isInvalidWithoutValidation) &&
        !amountValidationRef.current.message &&
        !amountValidationRef.current.failed &&
        amountValidationRef.current.alerts.length === 0 &&
        !state.footerActionOverride &&
        !state.actionGuard?.action &&
        (state.actionGuard?.isActionAllowed
          ? state.actionGuard.isActionAllowed()
          : !state.actionGuard?.blocked),
      );
    },
    [isWrapStake],
  );

  const assertStakeApproval = useCallback(
    async (
      isCurrent: () => boolean,
      target: { spenderAddress: string; token?: IToken },
    ) => {
      if (!isCurrent() || resetActionStateRef.current.isAmountPrecisionExceeded)
        throw new OneKeyLocalError('Earn selection changed');
      if (!networkUtils.isEvmNetwork({ networkId }) || target.token?.isNative)
        return;
      if (
        !earnUtils.isEarnApprovalReady({
          networkId,
          tokenIsNative: target.token?.isNative,
          approveSpenderAddress: target.spenderAddress,
        })
      )
        throw new OneKeyLocalError('Earn approval is unavailable');
      if (
        !target.token?.address ||
        !target.spenderAddress ||
        approveTarget.accountId !== accountId ||
        approveTarget.networkId !== networkId
      )
        throw new OneKeyLocalError('Earn approval is unavailable');
      const address = await getTaskAccountAddress({ accountId, networkId });
      if (
        !isCurrent() ||
        resetActionStateRef.current.isAmountPrecisionExceeded ||
        !address ||
        (taskAccountAddress &&
          !isTaskAccountAddress(
            { networkId, accountAddress: taskAccountAddress },
            address,
          ))
      )
        throw new OneKeyLocalError('Earn approval account changed');
      await backgroundApiProxy.serviceStaking.assertEarnApproval({
        networkId,
        accountId,
        expectedAccountAddress: address,
        provider: providerName,
        symbol: earnUtils.isEtherFiProvider({ providerName })
          ? actionSymbol
          : (protocolInfo?.symbol ?? actionSymbol),
        vault: protocolInfo?.vault,
        ...(protocolInfo?.fromDepositCatalog && { fromDepositCatalog: true }),
        action: 'stake',
        tokenAddress: target.token.address,
        spenderAddress: target.spenderAddress,
      });
      if (
        !isCurrent() ||
        resetActionStateRef.current.isAmountPrecisionExceeded ||
        !(await isTaskAccountCurrent({
          accountId,
          networkId,
          accountAddress: address,
        })) ||
        !isCurrent() ||
        resetActionStateRef.current.isAmountPrecisionExceeded
      )
        throw new OneKeyLocalError('Earn selection changed');
    },
    [
      accountId,
      actionSymbol,
      approveTarget.accountId,
      approveTarget.networkId,
      networkId,
      protocolInfo?.symbol,
      protocolInfo?.fromDepositCatalog,
      protocolInfo?.vault,
      providerName,
      taskAccountAddress,
    ],
  );

  const verifyDepositTaskSend = useCallback(
    async (
      isCurrent: () => boolean,
      step: 'wrap' | 'resetApproval' | 'approve' | 'deposit',
      signal: AbortSignal,
    ) => {
      const deadline = Date.now() + 30_000;
      const isActive = () => !signal.aborted && isCurrent();
      const waitForAssetRefresh = async () => {
        while (resetActionStateRef.current.isStakeAssetRefreshing) {
          if (!isActive()) return false;
          const remaining = deadline - Date.now();
          if (remaining <= 0)
            throw new OneKeyLocalError('Earn balance refresh timed out');
          await new Promise<void>((resolve) => {
            const timer: { timeout?: ReturnType<typeof setTimeout> } = {};
            const finish = () => {
              clearTimeout(timer.timeout);
              signal.removeEventListener('abort', finish);
              resolve();
            };
            timer.timeout = setTimeout(finish, Math.min(100, remaining));
            signal.addEventListener('abort', finish, { once: true });
            if (signal.aborted) finish();
          });
        }
        return isActive();
      };
      while (isActive()) {
        if (
          resetActionStateRef.current.isStakeAssetRefreshing &&
          !(await waitForAssetRefresh())
        )
          return false;
        if (!canSendDepositTask(isCurrent, step)) return false;
        const refreshGeneration = assetRefreshGenerationRef.current;
        const verify =
          resetActionStateRef.current.actionGuard?.verifyBeforeAction;
        if (verify && !(await verify({ allowRevoke: false }))) return false;
        if (!isActive()) return false;
        if (assetRefreshGenerationRef.current === refreshGeneration) {
          if (!canSendDepositTask(isCurrent, step)) return false;
          if (step !== 'wrap') {
            if (isWrapStake && !postWrapApproveTarget)
              throw new OneKeyLocalError('Wrapped approval is unavailable');
            await assertStakeApproval(
              isCurrent,
              isWrapStake && postWrapApproveTarget
                ? postWrapApproveTarget
                : approveTarget,
            );
          }
          if (!isActive()) return false;
          if (assetRefreshGenerationRef.current === refreshGeneration) {
            return Boolean(
              canSendDepositTask(isCurrent, step) &&
              resetActionStateRef.current.actionGuard?.verifyBeforeAction ===
                verify,
            );
          }
        }
        if (Date.now() >= deadline)
          throw new OneKeyLocalError('Earn balance refresh timed out');
      }
      return false;
    },
    [
      canSendDepositTask,
      assertStakeApproval,
      isWrapStake,
      postWrapApproveTarget,
      approveTarget,
    ],
  );

  const confirmStakePriceImpact = useCallback(
    (confirmation?: IStakeTransactionConfirmation) => {
      if (stakePresentation.priceImpact !== 'confirm') return true;
      const payFiatValue =
        Number(amountValue) > 0 && Number(tokenInfo?.price) > 0
          ? new BigNumber(amountValue)
              .multipliedBy(tokenInfo?.price ?? '0')
              .toFixed()
          : undefined;
      const impactInfo = calcPriceImpactInfo({
        payFiatValue,
        receiveConfig: receiveInputConfig,
        receiveDescription: confirmation?.receive,
      });
      return impactInfo
        ? showHighPriceImpactDialog(intl, {
            percent: impactInfo.percent,
            lossAmount: `${currencySymbol}${impactInfo.lossAmount}`,
          })
        : true;
    },
    [
      stakePresentation.priceImpact,
      amountValue,
      tokenInfo?.price,
      receiveInputConfig,
      intl,
      currencySymbol,
    ],
  );

  const getReceiptOutcome = useCallback(
    (quote?: IStakeTransactionConfirmation) => {
      if (!isEarnDesktopDesignPlatform() || !quote) return undefined;
      const projected = getStakeOutcome({
        confirmation: quote,
        isMarket: stakePresentation.transactionLayout === 'market',
        withoutValues: false,
        annualLabel: earnCopy.estAnnualRewards,
        maturityLabel: earnCopy.atMaturityYouGet,
      });
      return projected?.values.length ? projected : undefined;
    },
    [earnCopy, stakePresentation.transactionLayout],
  );

  const prepareDepositTask = useCallback(
    async (
      signal: AbortSignal,
      isCurrent: () => boolean,
      inputTokenAddress: string,
    ): ReturnType<IDirectDepositTaskConfig['prepareDeposit']> => {
      const deposit = { inputTokenAddress, stakeType: 'normal' as const };
      if (signal.aborted || !isCurrent()) return { type: 'cancelled' };
      checkAmount.cancel();
      checkAmountRequestIdRef.current += 1;
      updateCheckAmountLoading(false);
      const validation = await requestCheckAmount(
        amountValue,
        undefined,
        deposit,
      );
      if (signal.aborted || !isCurrent()) return { type: 'cancelled' };
      const alerts = validation.data?.alerts || [];
      const valid = isEarnSuccessCode(validation.code);
      if (!valid || alerts.length > 0) {
        updateAmountValidation({
          message: valid
            ? ''
            : validation.message ||
              intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
          alerts,
          failed: !valid,
        });
        return { type: 'cancelled' };
      }
      updateAmountValidation({ message: '', alerts: [] });
      const confirmation = await fetchTransactionConfirmation(
        amountValue,
        deposit.inputTokenAddress,
      );
      if (signal.aborted || !isCurrent()) return { type: 'cancelled' };
      const deactivated = await isAccountIdDeactivatedBotWallet({
        accountId,
      });
      if (signal.aborted || !isCurrent()) return { type: 'cancelled' };
      if (deactivated) {
        const accepted = await showBotWalletDeactivatedWarningDialog(signal);
        if (!accepted || signal.aborted || !isCurrent())
          return { type: 'cancelled' };
      }
      const priceImpactDecision = confirmStakePriceImpact(confirmation);
      if (
        (typeof priceImpactDecision === 'boolean'
          ? !priceImpactDecision
          : !(await priceImpactDecision)) ||
        signal.aborted ||
        !isCurrent()
      ) {
        return { type: 'cancelled' };
      }
      const fee = await fetchEstimateFeeResp(
        amountValue,
        ECheckAmountActionType.STAKING,
        deposit,
      );
      if (signal.aborted || !isCurrent()) return { type: 'cancelled' };
      estimateFeeRequestIdRef.current += 1;
      debouncedFetchEstimateFeeResp.cancel();
      setEstimateFeeResp(fee);
      const daySpent = Number(fee?.coverFeeSeconds || 0) / 3600 / 24;
      if (fee && daySpent > 5) {
        const accepted = await waitForStakeEstimateGasAlert({
          showAlert: showEstimateGasAlert,
          daysConsumed: formatStakingDistanceToNowStrict(fee.coverFeeSeconds),
          estFiatValue: fee.feeFiatValue,
          signal,
        });
        if (!accepted || signal.aborted || !isCurrent())
          return { type: 'cancelled' };
      }
      if (
        signal.aborted ||
        !(await verifyDepositTaskSend(isCurrent, 'deposit', signal))
      ) {
        return { type: 'cancelled' };
      }
      return {
        type: 'confirm',
        effectiveApy: confirmation?.effectiveApy,
        receiptOutcome: confirmation
          ? (getReceiptOutcome(confirmation) ?? null)
          : undefined,
      };
    },
    [
      amountValue,
      requestCheckAmount,
      intl,
      fetchTransactionConfirmation,
      accountId,
      fetchEstimateFeeResp,
      debouncedFetchEstimateFeeResp,
      showEstimateGasAlert,
      verifyDepositTaskSend,
      checkAmount,
      updateCheckAmountLoading,
      updateAmountValidation,
      confirmStakePriceImpact,
      getReceiptOutcome,
    ],
  );

  const onApproveRef = useRef<(() => Promise<void>) | undefined>(undefined);

  const resetAmount = useCallback(() => {
    setAmountValue('');
    updateAmountValidation({ message: '', alerts: [] });
    // Reset stakefish permit signature and message
    stakefishPermitRef.current = undefined;
  }, [setAmountValue, updateAmountValidation]);

  const submitStake = useCallback(
    async (
      freshFee?: IEarnEstimateFeeResp,
      isApprovalCurrent?: () => boolean,
      signedPermit?: {
        signature: string;
        unsignedMessage?: IEarnPermit2ApproveSignData;
      },
      workflowHandoff?: IStakeWorkflowHandoff,
    ) => {
      const isCurrent = isApprovalCurrent ?? approvalScopeGuard.capture();
      const isPrecisionCurrent = precisionScope.capture();
      const isReviewPrecisionCurrent = reviewPrecisionScope.capture();
      const isSubmissionCurrent = () =>
        isCurrent() &&
        isPrecisionCurrent() &&
        isReviewPrecisionCurrent() &&
        !resetActionStateRef.current.isAmountPrecisionExceeded;
      if (!isSubmissionCurrent()) return;
      if (!approvalReady)
        throw new OneKeyLocalError('Earn approval is unavailable');
      if (approveTarget.token || useApprove) {
        await assertStakeApproval(isSubmissionCurrent, approveTarget);
      }
      if (usePermit2Approve && !workflowHandoff) {
        try {
          const address = await getTaskAccountAddress({
            accountId: approveTarget.accountId,
            networkId: approveTarget.networkId,
          });
          if (!isSubmissionCurrent()) return;
          if (
            taskAccountAddress &&
            !isTaskAccountAddress(
              { networkId, accountAddress: taskAccountAddress },
              address,
            )
          )
            throw new OneKeyLocalError('Task account changed before stake');
          const ownerKey = getPermitStakeWorkflowKey({
            networkId: approveTarget.networkId,
            accountAddress: address,
            provider: providerName,
            vault: protocolVault,
          });
          if (
            permitStakeWorkflowRegistry.find(ownerKey, approveTarget.accountId)
          ) {
            if (preparationPolicy)
              Toast.message({
                title: intl.formatMessage({ id: ETranslations.global_pending }),
              });
            else await onApproveRef.current?.();
            return;
          }
        } catch (error) {
          if (isCurrent()) {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          }
          return;
        }
      }
      Keyboard.dismiss();

      if (preparationPolicy && isWrapStake) {
        wrapValidationAttemptRef.current += 1;
        const attempt = wrapValidationAttemptRef.current;
        try {
          const validation = await validateWrapStake({
            check: () => requestCheckAmount(amountValue, validatorIdentity),
            isCurrent: () =>
              isSubmissionCurrent() &&
              attempt === wrapValidationAttemptRef.current,
          });
          if (validation.status === 'stale') return;
          if (validation.status === 'invalid') {
            updateAmountValidation({
              message:
                validation.message ||
                (validation.alerts.length
                  ? ''
                  : intl.formatMessage({
                      id: ETranslations.global_an_error_occurred,
                    })),
              alerts: validation.alerts,
              failed: validation.alerts.length === 0,
            });
            return;
          }
        } catch (error) {
          if (isCurrent() && attempt === wrapValidationAttemptRef.current) {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          }
          return;
        }
      }

      const hasCurrentQuote =
        displayQuote?.fetchConfirmation === fetchTransactionConfirmation &&
        displayQuote?.amount === amountValue &&
        displayQuote.confirmation === transactionConfirmation &&
        !(
          failedQuote?.fetchConfirmation === fetchTransactionConfirmation &&
          failedQuote.amount === amountValue
        );
      let fetchedSubmissionQuote = false;
      let depositConfirmation = transactionConfirmation;
      if (preparationPolicy || requiresCurrentStakeQuote) {
        try {
          depositConfirmation = await resolveStakeSubmissionConfirmation({
            deferredSetupQuote: Boolean(preparationPolicy),
            isWrapStake,
            requiresCurrentQuote: requiresCurrentStakeQuote,
            shouldApprove,
            confirmation: transactionConfirmation,
            isCurrentConfirmation:
              transactionConfirmationDataScopeRef.current?.fetchConfirmation ===
                fetchTransactionConfirmation &&
              transactionConfirmationDataScopeRef.current?.amount ===
                amountValue &&
              transactionConfirmationDataScopeRef.current?.shouldApprove ===
                shouldApprove &&
              !(
                failedQuote?.fetchConfirmation ===
                  fetchTransactionConfirmation &&
                failedQuote.amount === amountValue
              ),
            fetchConfirmation: async () => {
              const fresh = await fetchTransactionConfirmation(amountValue);
              fetchedSubmissionQuote = true;
              return fresh;
            },
          });
        } catch (error) {
          if (isCurrent()) {
            errorToastUtils.toastIfError(error);
            errorToastUtils.showToastOfError(error);
          }
          return;
        }
      }
      if (!isSubmissionCurrent()) return;
      // A successful empty preview is valid for legacy protocols; only request failures block submission.
      // Bot Wallet deactivated warning
      const isDeactivatedBot = await isAccountIdDeactivatedBotWallet({
        accountId,
      });
      if (!isSubmissionCurrent()) return;
      if (isDeactivatedBot) {
        const confirmed = await showBotWalletDeactivatedWarningDialog();
        if (!confirmed || !isSubmissionCurrent()) {
          return;
        }
      }

      // OK-59196: Stakefish signs a provider-facing message before any hook runs,
      // so the disclaimer has to gate this pre-transaction step. Not a duplicate
      // of the gate inside useUniversalStake — that one only covers the transaction
      // itself, and once accepted this call resolves immediately. Only create-new
      // validator stakes sign, so a top up never reaches this dialog.
      if (requiresValidatorSignature && !readStakefishPermit()) {
        const riskAcceptedBeforeSigning = await showEarnRiskWarningDialog({
          provider: providerName,
          symbol: actionSymbol,
          networkId,
          title: intl.formatMessage({ id: ETranslations.global_warning }),
        });
        if (!riskAcceptedBeforeSigning || !isSubmissionCurrent()) {
          return;
        }
      }

      // A permit explicitly obtained for this action remains bound to it even
      // if allowance has changed since the last render.
      // Stakefish only attaches it for a new validator; a top up must stay
      // signature-free so the Earn API routes it by publicKey.
      let finalPermitSignature: string | undefined;
      let finalMessage: string | undefined;
      let finalUnsignedMessage: IEarnPermit2ApproveSignData | undefined;
      if (
        usePermit2Approve &&
        (signedPermit || new BigNumber(amountValue).gt(allowance))
      ) {
        finalPermitSignature =
          signedPermit?.signature ?? permitSignatureRef.current;
        finalUnsignedMessage =
          signedPermit?.unsignedMessage ?? permit2DataRef.current;
      } else if (requiresValidatorSignature) {
        finalPermitSignature = stakefishPermitRef.current?.signature;
        finalMessage = stakefishPermitRef.current?.message;
      }

      const permitSignatureParams = finalPermitSignature
        ? {
            approveType: usePermit2Approve ? approveType : undefined,
            permitSignature: finalPermitSignature,
            unsignedMessage: finalUnsignedMessage,
            message: finalMessage,
          }
        : undefined;

      const validatorParams =
        validatorStake.mode === 'existing' && selectedValidator
          ? { validatorPubkey: selectedValidator }
          : undefined;

      const confirmationFee =
        usePermit2Approve && new BigNumber(amountValue).gt(allowance)
          ? freshFee
          : (freshFee ?? estimateFeeResp);
      const handleConfirm = async () => {
        if (!isSubmissionCurrent() || submissionLockRef.current) return;
        submissionLockRef.current = true;
        setSubmitting(true);
        let taskSettled = false;
        let attemptHandle: IDepositTaskHandle | undefined;
        let attemptPermit: IStakefishPermit | undefined;
        const canRecoverDepositRecording = recordingOwnerGuard.isCurrent;
        const handleInterruptedWrap = (task?: IDepositTask) => {
          if (!isWrapStake || !isCurrent()) return;
          const interruption = getWrappedTaskInterruption(
            task ?? getCurrentDepositTaskHandle()?.getTask(),
          );
          if (interruption !== 'submitted' && interruption !== 'unknown')
            return;
          if (!getCurrentDepositTaskHandle()) resetAmount();
          Toast.message({
            title: intl.formatMessage({
              id:
                interruption === 'submitted'
                  ? ETranslations.feedback_transaction_submitted
                  : ETranslations.global_an_error_occurred,
            }),
            message: postWrapApproveTarget?.token?.symbol
              ? `${intl.formatMessage({ id: ETranslations.global_wallet_balance })}: ${postWrapApproveTarget.token.symbol}`
              : intl.formatMessage({ id: ETranslations.global_wallet_balance }),
          });
        };
        try {
          if (
            preparationPolicy &&
            isApprovalCurrent &&
            !(await verifyPreparedAction(isSubmissionCurrent))
          ) {
            return;
          }
          const started = await onConfirm?.(
            {
              amount: amountValue,
              receiptOutcome:
                hasCurrentQuote || fetchedSubmissionQuote
                  ? getReceiptOutcome(depositConfirmation)
                  : undefined,
              effectiveApy: depositConfirmation?.effectiveApy,
              stakeType,
              taskMode: isWrapStake ? 'deposit' : undefined,
              taskAccountAddress:
                workflowHandoff?.accountAddress ?? taskAccountAddress,
              isSendCurrent: recordingOwnerGuard.capture(),
              isReviewPrecisionCurrent,
              workflowHandoff,
              workflowSpenderAddress: workflowHandoff
                ? approveTarget.spenderAddress
                : undefined,
              stakefishSignTask: requiresValidatorSignature
                ? {
                    isResultCurrent: recordingOwnerGuard.capture(),
                    sign: async (accountAddress) => {
                      if (!isSubmissionCurrent()) return undefined;
                      const kept = readStakefishPermit();
                      if (
                        kept &&
                        isTaskAccountAddress(
                          { networkId, accountAddress: kept.accountAddress },
                          accountAddress,
                        )
                      ) {
                        attemptPermit = kept;
                        return {
                          signature: kept.signature,
                          message: kept.message,
                        };
                      }
                      setApproving(true);
                      try {
                        const signed = await signPersonalMessage({
                          networkId,
                          accountId,
                          provider: providerName,
                          symbol: actionSymbol,
                          amount: new BigNumber(amountValue).toFixed(),
                          action: 'stake',
                          expectedAccountAddress: accountAddress,
                        });
                        if (!isSubmissionCurrent())
                          throw new OneKeyLocalError(
                            'Stakefish action expired',
                          );
                        attemptPermit = { ...signed, accountAddress };
                        stakefishPermitRef.current = attemptPermit;
                        return signed;
                      } catch (error) {
                        if (isCurrent())
                          defaultLogger.staking.page.workflowDiagnostic(
                            { flow: 'earn', step: 'signStakefishPermit' },
                            error,
                          );
                        return undefined;
                      } finally {
                        if (isCurrent()) setApproving(false);
                      }
                    },
                    beforeDeposit: async (signal) => {
                      let fee = confirmationFee;
                      if (
                        !fee ||
                        Number(fee.coverFeeSeconds || 0) / 3600 / 24 <= 5
                      ) {
                        setApproving(true);
                        try {
                          fee = await fetchEstimateFeeResp(
                            amountValue,
                            ECheckAmountActionType.STAKING,
                          );
                        } finally {
                          if (isCurrent()) setApproving(false);
                        }
                      }
                      if (signal.aborted || !isSubmissionCurrent())
                        return false;
                      const days =
                        Number(fee?.coverFeeSeconds || 0) / 3600 / 24;
                      if (fee && days > 5)
                        return waitForStakeEstimateGasAlert({
                          showAlert: showEstimateGasAlert,
                          daysConsumed: formatStakingDistanceToNowStrict(
                            fee.coverFeeSeconds,
                          ),
                          estFiatValue: fee.feeFiatValue,
                          signal,
                        });
                      return true;
                    },
                  }
                : undefined,
              beforeDepositTaskSend: isWrapStake
                ? (step, signal) =>
                    verifyDepositTaskSend(isCurrent, step, signal)
                : undefined,
              prepareWrappedDeposit:
                preparationPolicy && isWrapStake && postWrapApproveTarget?.token
                  ? (signal) =>
                      prepareDepositTask(
                        signal,
                        isCurrent,
                        postWrapApproveTarget.token?.address ?? '',
                      )
                  : undefined,
              canSendDepositTask: isWrapStake
                ? (step) => canSendDepositTask(isCurrent, step)
                : undefined,
              onDepositTaskReady: isWrapStake
                ? (handle) => {
                    const accepted = onDepositTaskReady(handle);
                    if (accepted) attemptHandle = handle;
                    return accepted;
                  }
                : undefined,
              onDepositTaskChange: isWrapStake
                ? onDepositTaskChange
                : undefined,
              canRecoverDepositRecording: isWrapStake
                ? canRecoverDepositRecording
                : undefined,
              onDepositTaskSettled: isWrapStake
                ? async (taskId, txid) => {
                    if (
                      !canRecoverDepositRecording() ||
                      !isCurrent() ||
                      !(await finishRecordingTask(taskId, txid, isCurrent)) ||
                      !canRecoverDepositRecording()
                    )
                      return;
                    taskSettled = true;
                    if (isCurrent()) {
                      resetAmount();
                      onQuoteReset?.();
                    }
                  }
                : undefined,
              onStepChange: isWrapStake ? undefined : handleStakeProgressChange,
              ...permitSignatureParams,
              ...validatorParams,
            },
            isSubmissionCurrent,
          );
          if (started === false) {
            const cancelledHandle = attemptHandle;
            if (
              cancelledHandle &&
              isCurrent() &&
              clearTaskAfterCancel(cancelledHandle)
            ) {
              handleInterruptedWrap(cancelledHandle.getTask());
            } else if (
              cancelledHandle &&
              !clearTaskBeforeAnySend(cancelledHandle) &&
              getCurrentDepositTaskHandle() === cancelledHandle
            ) {
              handleInterruptedWrap(cancelledHandle.getTask());
            }
            return;
          }
          if (!isCurrent()) return;
          if (
            !taskSettled &&
            !isWrapStake &&
            !workflowHandoff &&
            !preserveSubmittedAmount
          ) {
            resetAmount();
            // Auto-refresh quote countdown after swap completes
            onQuoteReset?.();
          }
        } catch (error) {
          // The provider may have refused the message the build carried: the
          // next try signs again
          if (attemptPermit && stakefishPermitRef.current === attemptPermit)
            stakefishPermitRef.current = undefined;
          if (
            attemptHandle &&
            !clearTaskBeforeAnySend(attemptHandle) &&
            getCurrentDepositTaskHandle() === attemptHandle
          )
            handleInterruptedWrap(attemptHandle.getTask());
          if (!isCurrent()) return;
          // Closing the fee dialog settles its promise before transaction building finishes.
          errorToastUtils.toastIfError(error);
          errorToastUtils.showToastOfError(error);
        } finally {
          submissionLockRef.current = false;
          setSubmitting(false);
        }
      };

      const priceImpactDecision = confirmStakePriceImpact(depositConfirmation);
      if (
        (typeof priceImpactDecision === 'boolean'
          ? !priceImpactDecision
          : !(await priceImpactDecision)) ||
        !isSubmissionCurrent()
      ) {
        return;
      }

      if (requiresValidatorSignature) {
        await handleConfirm();
        return;
      }
      if (confirmationFee) {
        const daySpent =
          Number(confirmationFee.coverFeeSeconds || 0) / 3600 / 24;

        if (daySpent && daySpent > 5) {
          const accepted = await waitForStakeEstimateGasAlert({
            showAlert: showEstimateGasAlert,
            daysConsumed: formatStakingDistanceToNowStrict(
              confirmationFee.coverFeeSeconds,
            ),
            estFiatValue: confirmationFee.feeFiatValue,
            signal: workflowHandoff?.signal,
          });
          if (accepted && isSubmissionCurrent()) await handleConfirm();
          return;
        }
      }

      if (!usePermit2Approve || (usePermit2Approve && !shouldApprove)) {
        await checkEstimateGasAlert(
          handleConfirm,
          ECheckAmountActionType.STAKING,
          isCurrent,
          isSubmissionCurrent,
        );
        return;
      }

      await handleConfirm();
    },
    [
      usePermit2Approve,
      useApprove,
      approvalReady,
      assertStakeApproval,
      approveTarget,
      approvalScopeGuard,
      precisionScope,
      reviewPrecisionScope,
      approveType,
      allowance,
      estimateFeeResp,
      displayQuote,
      failedQuote,
      getReceiptOutcome,
      shouldApprove,
      onConfirm,
      amountValue,
      showEstimateGasAlert,
      checkEstimateGasAlert,
      fetchEstimateFeeResp,
      confirmStakePriceImpact,
      validatorStake.mode,
      requiresCurrentStakeQuote,
      selectedValidator,
      requiresValidatorSignature,
      readStakefishPermit,
      signPersonalMessage,
      networkId,
      accountId,
      taskAccountAddress,
      actionSymbol,
      providerName,
      protocolVault,
      onQuoteReset,
      intl,
      transactionConfirmation,
      fetchTransactionConfirmation,
      preparationPolicy,
      requestCheckAmount,
      validatorIdentity,
      stakeType,
      isWrapStake,
      postWrapApproveTarget?.token,
      handleStakeProgressChange,
      onDepositTaskReady,
      onDepositTaskChange,
      clearTaskAfterCancel,
      clearTaskBeforeAnySend,
      finishRecordingTask,
      recordingOwnerGuard,
      getCurrentDepositTaskHandle,
      verifyPreparedAction,
      verifyDepositTaskSend,
      canSendDepositTask,
      prepareDepositTask,
      preserveSubmittedAmount,
      resetAmount,
      updateAmountValidation,
    ],
  );

  const onSubmit = useCallback(
    async (...args: Parameters<typeof submitStake>) => {
      // A second press can arrive before the first validation or fee dialog settles.
      if (submitInFlight.current) return;
      submitInFlight.current = true;
      setSubmitting(true);
      try {
        await submitStake(...args);
      } finally {
        submitInFlight.current = false;
        setSubmitting(false);
      }
    },
    [submitStake],
  );

  const { isCurrent: isAccountSelectionCurrent } = useEarnSelectorRevision();
  const startDirectDepositTask = useCallback(
    async (resumeTaskState?: IDepositTaskState) => {
      // Suspense reconnects the same desktop form. A different committed scope
      // has its own guard even when the user later returns to this account.
      const isCurrent = isEarnDesktopDesignPlatform()
        ? () => approvalScopeGuard.isCurrent() && isAccountSelectionCurrent()
        : approvalScopeGuard.capture();
      const isPrecisionCurrent = isEarnDesktopDesignPlatform()
        ? precisionScope.isCurrent
        : precisionScope.capture();
      const isSendAttemptCurrent = () => isCurrent() && isPrecisionCurrent();
      const canRecoverDepositRecording = recordingOwnerGuard.isCurrent;
      const token = approveTarget.token;
      if (
        !isSendAttemptCurrent() ||
        submissionLockRef.current ||
        !onConfirm ||
        !token ||
        token.isNative ||
        !token.address ||
        !approveTarget.spenderAddress ||
        approveTarget.accountId !== accountId ||
        approveTarget.networkId !== networkId ||
        transactionInputTokenAddress?.toLowerCase() !==
          token.address.toLowerCase()
      ) {
        return;
      }
      Keyboard.dismiss();
      submissionLockRef.current = true;
      setSubmitting(true);
      let attemptHandle: IDepositTaskHandle | undefined;
      try {
        const started = await onConfirm(
          {
            amount: amountValue,
            receiptOutcome:
              !resumeTaskState &&
              displayQuote?.fetchConfirmation ===
                fetchTransactionConfirmation &&
              displayQuote?.amount === amountValue &&
              !(
                failedQuote?.fetchConfirmation ===
                  fetchTransactionConfirmation &&
                failedQuote.amount === amountValue
              )
                ? getReceiptOutcome(displayQuote.confirmation)
                : undefined,
            stakeType: 'normal',
            taskMode: 'deposit',
            taskAccountAddress,
            resumeTaskState,
            beforeDepositTaskSend: (step, signal) =>
              verifyDepositTaskSend(isSendAttemptCurrent, step, signal),
            canSendDepositTask: (step) =>
              canSendDepositTask(isSendAttemptCurrent, step),
            onDepositTaskReady: (handle) => {
              const accepted = onDepositTaskReady(handle);
              if (accepted) attemptHandle = handle;
              return accepted;
            },
            onDepositTaskChange,
            canRecoverDepositRecording,
            onDepositTaskSettled: async (taskId, txid) => {
              if (
                !canRecoverDepositRecording() ||
                !isCurrent() ||
                !(await finishRecordingTask(taskId, txid, isCurrent)) ||
                !canRecoverDepositRecording()
              )
                return;
              if (isCurrent()) {
                setAmountValue('');
                updateAmountValidation({ message: '', alerts: [] });
                onQuoteReset?.();
              }
            },
            directDepositTask: {
              token,
              spenderAddress: approveTarget.spenderAddress,
              requiresAllowanceReset: earnUtils.isUSDTonETHNetwork({
                networkId,
                symbol: token.symbol,
              }),
              allowanceVerificationMode: preparationPolicy
                ? undefined
                : 'legacy',
              confirmReset: (signal) =>
                new Promise<boolean>((resolve, reject) => {
                  if (signal.aborted || !isSendAttemptCurrent()) {
                    resolve(false);
                    return;
                  }
                  let settled = false;
                  let confirming = false;
                  const dialogRef: {
                    current?: ReturnType<typeof Dialog.show>;
                  } = {};
                  function finish(confirmed: boolean) {
                    if (settled) return;
                    settled = true;
                    signal.removeEventListener('abort', abort);
                    resolve(confirmed);
                  }
                  function abort() {
                    finish(false);
                    if (dialogRef.current && !confirming) {
                      void Promise.resolve()
                        .then(() => dialogRef.current?.close())
                        .catch(errorToastUtils.showToastOfError);
                    }
                  }
                  signal.addEventListener('abort', abort, { once: true });
                  try {
                    dialogRef.current = Dialog.show({
                      onConfirmText: intl.formatMessage({
                        id: ETranslations.global_continue,
                      }),
                      showExitButton: false,
                      dismissOnOverlayPress: false,
                      onCancel: () => finish(false),
                      onClose: () => {
                        if (!confirming) finish(false);
                      },
                      onConfirm: async (instance) => {
                        confirming = true;
                        try {
                          await instance.close();
                          finish(!signal.aborted && isSendAttemptCurrent());
                        } catch (error) {
                          if (!settled) {
                            settled = true;
                            signal.removeEventListener('abort', abort);
                            reject(error);
                          }
                        }
                      },
                      title: intl.formatMessage({
                        id: ETranslations.swap_page_provider_approve_usdt_dialog_title,
                      }),
                      description: intl.formatMessage({
                        id: ETranslations.swap_page_provider_approve_usdt_dialog_content,
                      }),
                      icon: 'ErrorOutline',
                    });
                    if (signal.aborted) abort();
                  } catch (error) {
                    signal.removeEventListener('abort', abort);
                    reject(error);
                  }
                }),
              prepareDeposit: (signal) =>
                prepareDepositTask(signal, isSendAttemptCurrent, token.address),
            },
          },
          isCurrent,
        );
        if (!started && isCurrent()) {
          const cancelledHandle = attemptHandle;
          if (cancelledHandle && !clearTaskAfterCancel(cancelledHandle))
            clearTaskBeforeAnySend(cancelledHandle);
        }
      } catch (error) {
        if (attemptHandle) clearTaskBeforeAnySend(attemptHandle);
        if (isCurrent()) {
          errorToastUtils.toastIfError(error);
          errorToastUtils.showToastOfError(error);
        }
      } finally {
        submissionLockRef.current = false;
        setSubmitting(false);
      }
    },
    [
      approvalScopeGuard,
      isAccountSelectionCurrent,
      precisionScope,
      displayQuote,
      failedQuote,
      fetchTransactionConfirmation,
      getReceiptOutcome,
      approveTarget,
      onConfirm,
      accountId,
      taskAccountAddress,
      networkId,
      transactionInputTokenAddress,
      amountValue,
      verifyDepositTaskSend,
      canSendDepositTask,
      onDepositTaskReady,
      onDepositTaskChange,
      finishRecordingTask,
      recordingOwnerGuard,
      onQuoteReset,
      intl,
      prepareDepositTask,
      clearTaskAfterCancel,
      clearTaskBeforeAnySend,
      preparationPolicy,
      setAmountValue,
      updateAmountValidation,
    ],
  );

  // Starts a kept task's state over through the page's onConfirm: a retained
  // task, or a funded deposit whose single-use confirmation is spent
  const resumeDepositTaskState = useCallback(
    async (state: IDepositTaskState, onRecovered?: () => void) => {
      if (!onConfirm) return;
      const current = state.getTask();
      if (!current.steps.some((step) => step.kind === 'wrap')) {
        await startDirectDepositTask(state);
        return;
      }
      const wrappedToken = postWrapApproveTarget?.token;
      const isCurrent = approvalScopeGuard.capture();
      if (
        !isCurrent() ||
        !isWrapStake ||
        !wrappedToken ||
        submissionLockRef.current
      )
        return;
      submissionLockRef.current = true;
      setSubmitting(true);
      try {
        await onConfirm(
          {
            amount: current.identity.amount,
            stakeType: 'wrap',
            taskMode: 'deposit',
            taskAccountAddress,
            resumeTaskState: state,
            beforeDepositTaskSend: (step, signal) =>
              verifyDepositTaskSend(isCurrent, step, signal),
            canSendDepositTask: (step) => canSendDepositTask(isCurrent, step),
            prepareWrappedDeposit: preparationPolicy
              ? (signal) =>
                  prepareDepositTask(signal, isCurrent, wrappedToken.address)
              : undefined,
            onDepositTaskReady,
            onDepositTaskChange,
            canRecoverDepositRecording: recordingOwnerGuard.isCurrent,
            onDepositTaskSettled: async (taskId, txid) => {
              if (
                isCurrent() &&
                (await finishRecordingTask(taskId, txid, isCurrent)) &&
                recordingOwnerGuard.isCurrent()
              ) {
                setAmountValue('');
                updateAmountValidation({ message: '', alerts: [] });
                onQuoteReset?.();
                onRecovered?.();
              }
            },
          },
          isCurrent,
        );
      } catch (error) {
        if (isCurrent()) {
          errorToastUtils.toastIfError(error);
          errorToastUtils.showToastOfError(error);
        }
      } finally {
        submissionLockRef.current = false;
        setSubmitting(false);
      }
    },
    [
      onConfirm,
      startDirectDepositTask,
      postWrapApproveTarget,
      approvalScopeGuard,
      isWrapStake,
      taskAccountAddress,
      verifyDepositTaskSend,
      canSendDepositTask,
      prepareDepositTask,
      preparationPolicy,
      onDepositTaskReady,
      onDepositTaskChange,
      recordingOwnerGuard,
      finishRecordingTask,
      setAmountValue,
      updateAmountValidation,
      onQuoteReset,
    ],
  );

  const resumeRetainedDepositTask = useCallback(async () => {
    const state = getRetainedTaskState();
    if (
      !state ||
      !retainedTask ||
      state !== retainedTask.state ||
      submissionLockRef.current
    )
      return;
    const current = state.getTask();
    const currentStep = current.steps[current.currentStepIndex];
    if (
      currentStep?.status.type === 'unknown' ||
      currentStep?.status.type === 'confirming' ||
      currentStep?.status.type === 'verifying'
    ) {
      const controller = new AbortController();
      retainedQueryRef.current = controller;
      const isOwnerCurrent = recordingOwnerGuard.capture();
      submissionLockRef.current = true;
      setSubmitting(true);
      try {
        await queryRetainedTaskStatus({
          state,
          signal: controller.signal,
          isCurrent: () => isOwnerCurrent() && getRetainedTaskState() === state,
        });
      } catch (error) {
        if (isOwnerCurrent()) errorToastUtils.showToastOfError(error);
      } finally {
        if (retainedQueryRef.current === controller)
          retainedQueryRef.current = undefined;
        submissionLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }
    await resumeDepositTaskState(state, onTaskRecoveryComplete);
  }, [
    getRetainedTaskState,
    retainedTask,
    recordingOwnerGuard,
    resumeDepositTaskState,
    onTaskRecoveryComplete,
  ]);

  const showStakeProgressRef = useRef<Record<string, boolean>>({});

  // Holds the latest onApprove so the USDT reset flow (defined before onApprove)
  // can re-enter the approve step once the allowance has been reset to 0.
  const permitAttemptRef = useRef<symbol | undefined>(undefined);
  const approvalInvocationRef = useRef<symbol | undefined>(undefined);
  useLayoutEffect(() => {
    permitAttemptRef.current = undefined;
    approvalInvocationRef.current = undefined;
  }, [approvalScopeKey]);
  // Whitelist flag for the deliberate USDT-reset re-entry (OK-58027): that
  // flow re-enters onApprove while approving === true, so the reentry guard
  // must let it through (review P0). A ref (not a param) keeps onApprove
  // zero-arg — it is passed directly to the footer button's onPress, where a
  // press event would otherwise land in the options slot.
  const usdtResetReentryRef = useRef(false);

  const resetUSDTApproveValue = useCallback(
    async (isCurrent: () => boolean) => {
      if (!isCurrent()) return;
      const account = await backgroundApiProxy.serviceAccount.getAccount({
        accountId: approveTarget.accountId,
        networkId: approveTarget.networkId,
      });
      if (!isCurrent()) return;
      await assertStakeApproval(isCurrent, approveTarget);
      if (!approveTarget.token)
        throw new OneKeyLocalError('Earn approval token is unavailable');
      const approveResetInfo: IApproveInfo = {
        owner: account.address,
        spender: approveTarget.spenderAddress,
        amount: '0',
        isMax: false,
        tokenInfo: approveTarget.token,
      };
      const approvesInfo = [approveResetInfo];
      await navigationToTxConfirm({
        approvesInfo,
        isNavigationCurrent: isCurrent,
        onBeforeSend: () => assertStakeApproval(isCurrent, approveTarget),
        onSuccess(data) {
          if (!isCurrent()) return;
          // Poll for allowance updates until it becomes 0
          const pollAllowanceUntilZero = () => {
            let attempts = 0;
            const maxAttempts = 10; // Prevent infinite polling
            const pollInterval = 3000; // 3 seconds between polls

            async function checkAllowance() {
              try {
                if (!isCurrent()) return;
                // Fetch latest allowance
                const allowanceInfo = await fetchAllowanceResponse();
                if (!isCurrent()) return;

                if (allowanceInfo) {
                  // Allowance is now 0: the USDT reset landed on-chain. Re-enter
                  // the approve step to continue the flow (approve the new amount
                  // then submit the stake). onApprove re-reads the allowance, sees
                  // 0, and skips the reset branch — no loop. Without this the flow
                  // dead-ended right after the reset tx, so the stake never fired
                  // (OK-58027). Keep approving=true; onApprove owns the state from
                  // here — but observe rejections: onApprove awaits getAccount /
                  // navigationToTxConfirm outside any try/catch, and a swallowed
                  // reject would leave the confirm button stuck loading+disabled.
                  if (BigNumber(allowanceInfo.allowanceParsed).isZero()) {
                    if (preparationPolicy) {
                      if (!(await verifyPreparedAction(isCurrent))) {
                        if (isCurrent()) setApproving(false);
                        return;
                      }
                    }
                    // Bypass the approving-reentry guard: this deliberate
                    // re-entry runs with approving === true (OK-58027)
                    usdtResetReentryRef.current = true;
                    void onApproveRef.current?.().catch((e) => {
                      console.error(
                        'Re-enter approve after USDT reset failed:',
                        e,
                      );
                      if (isCurrent()) setApproving(false);
                    });
                    return;
                  }
                }

                attempts += 1;

                if (attempts < maxAttempts) {
                  scheduleCheck();
                } else {
                  if (isCurrent()) setApproving(false);
                }
              } catch (error) {
                console.error('Error polling for allowance:', error);
                if (isCurrent()) setApproving(false);
              }
            }
            function scheduleCheck() {
              setTimeout(() => {
                void checkAllowance();
              }, pollInterval);
            }
            scheduleCheck();
          };

          if (!preparationPolicy) {
            pollAllowanceUntilZero();
            return;
          }

          const txid =
            data[0]?.signedTx?.txid?.trim() || data[0]?.decodedTx?.txid?.trim();
          if (!txid) {
            Toast.message({
              title: intl.formatMessage({ id: ETranslations.global_pending }),
            });
            return;
          }
          allowanceAbortRef.current?.abort();
          const controller = new AbortController();
          allowanceAbortRef.current = controller;
          void (async () => {
            try {
              const status = await waitForTxFinalStatus({
                accountId: approveTarget.accountId,
                networkId: approveTarget.networkId,
                txid,
                signal: controller.signal,
              });
              if (!isCurrent() || controller.signal.aborted) return;
              if (status === EOnChainHistoryTxStatus.Success) {
                pollAllowanceUntilZero();
                return;
              }
              const failed = status === EOnChainHistoryTxStatus.Failed;
              const notify = failed ? Toast.error : Toast.message;
              notify({
                title: intl.formatMessage({
                  id: failed
                    ? ETranslations.global_failed
                    : ETranslations.global_pending,
                }),
              });
              if (failed) setApproving(false);
            } catch {
              if (isCurrent() && !controller.signal.aborted) {
                Toast.message({
                  title: intl.formatMessage({
                    id: ETranslations.global_pending,
                  }),
                });
              }
            }
          })();
        },
        onFail() {
          if (isCurrent()) setApproving(false);
        },
        onCancel() {
          if (isCurrent()) setApproving(false);
        },
      });
    },
    [
      approveTarget,
      assertStakeApproval,
      fetchAllowanceResponse,
      navigationToTxConfirm,
      preparationPolicy,
      verifyPreparedAction,
      intl,
    ],
  );

  const showResetUSDTApproveValueDialog = useCallback(
    (isCurrent: () => boolean) => {
      Dialog.show({
        onConfirmText: intl.formatMessage({
          id: ETranslations.global_continue,
        }),
        showExitButton: false,
        dismissOnOverlayPress: false,
        onCancel: () => {
          if (isCurrent()) setApproving(false);
        },
        onConfirm: () => {
          void resetUSDTApproveValue(isCurrent).catch((error: unknown) => {
            if (isCurrent()) {
              errorToastUtils.toastIfError(error);
              errorToastUtils.showToastOfError(error);
              setApproving(false);
            }
          });
        },
        title: intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_usdt_dialog_title,
        }),
        description: intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_usdt_dialog_content,
        }),
        icon: 'ErrorOutline',
      });
    },
    [intl, resetUSDTApproveValue],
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
      if (
        !useApprove ||
        usePermit2Approve ||
        tokenInfo?.token?.isNative ||
        !requiredAmount
      ) {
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
            { flow: 'earn', step: 'pollAllowance', networkId },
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
    [
      useApprove,
      usePermit2Approve,
      tokenInfo?.token?.isNative,
      fetchAllowanceResponse,
      networkId,
    ],
  );

  const onApprove = useCallback(async () => {
    if (approvalInvocationRef.current && !usdtResetReentryRef.current) return;
    if (usePermit2Approve && permitAttemptRef.current) return;
    const approvalInvocation = Symbol('approval-invocation');
    approvalInvocationRef.current = approvalInvocation;
    const permitAttempt = usePermit2Approve
      ? Symbol('permit-attempt')
      : undefined;
    if (permitAttempt) permitAttemptRef.current = permitAttempt;
    try {
      Keyboard.dismiss();
      const isCurrent = approvalScopeGuard.capture();
      // Take the approving lock synchronously BEFORE any await (review P1):
      // the confirm button's loading derives from `approving`, so awaiting
      // first would leave a double-tap window as wide as one bg IPC roundtrip.
      // The USDT reset flow (OK-58027) re-enters deliberately with
      // approving === true, so it is whitelisted via usdtResetReentryRef —
      // blocking it would dead-end the flow with the button stuck loading
      // (review P0)
      const isUsdtResetReentry = usdtResetReentryRef.current;
      usdtResetReentryRef.current = false;
      if (approving && !isUsdtResetReentry) {
        return;
      }
      setApproving(true);
      // OK-59196: the approve step is the user's first on-chain action in the
      // two-step flow and bypasses useUniversalStake, so the one-time risk
      // disclaimer must gate here too (once accepted it resolves immediately)
      const riskConfirmed = await showEarnRiskWarningDialog({
        provider: providerName,
        symbol: actionSymbol,
        networkId: approveTarget.networkId,
        title: intl.formatMessage({ id: ETranslations.global_warning }),
      });
      if (!isCurrent()) return;
      if (!riskConfirmed) {
        setApproving(false);
        return;
      }
      let approveAllowance = allowance;
      try {
        const allowanceInfo = await fetchAllowanceResponse();
        approveAllowance = allowanceInfo.allowanceParsed;
      } catch (e) {
        if (preparationPolicy && isCurrent()) {
          errorToastUtils.toastIfError(e);
          errorToastUtils.showToastOfError(e);
          setApproving(false);
          return;
        }
        defaultLogger.staking.page.workflowDiagnostic(
          { flow: 'earn', step: 'readAllowance', networkId },
          e,
        );
      }
      if (!isCurrent()) return;
      permitSignatureRef.current = undefined;
      permit2DataRef.current = undefined;
      showStakeProgressRef.current[amountValue] = true;

      const allowanceBN = BigNumber(approveAllowance);
      const amountBN = BigNumber(amountValue);

      if (
        preparationPolicy &&
        (!allowanceBN.isFinite() || allowanceBN.isNegative())
      ) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
        setApproving(false);
        return;
      }

      if (tokenInfo?.token && earnUtils.isUSDTonETHNetwork(tokenInfo?.token)) {
        if (allowanceBN.gt(0) && amountBN.gt(allowanceBN)) {
          showResetUSDTApproveValueDialog(isCurrent);
          return;
        }
      }

      if (preparationPolicy && usePermit2Approve && amountBN.lte(allowanceBN)) {
        setApproving(false);
        await onSubmit(undefined, isCurrent);
        return;
      }

      if (preparationPolicy && amountBN.lte(allowanceBN)) {
        retryAllowance();
        setApproving(false);
        return;
      }

      if (usePermit2Approve) {
        const handlePermit2Approve = async () => {
          try {
            const frozenAddress = await getTaskAccountAddress({
              accountId: approveTarget.accountId,
              networkId: approveTarget.networkId,
            });
            if (!isCurrent()) return;
            if (
              !frozenAddress ||
              (taskAccountAddress &&
                !isTaskAccountAddress(
                  { networkId, accountAddress: taskAccountAddress },
                  frozenAddress,
                ))
            ) {
              throw new OneKeyLocalError('Task account changed before Permit');
            }
            const permitOwnerKey = getPermitStakeWorkflowKey({
              networkId: approveTarget.networkId,
              accountAddress: frozenAddress,
              provider: providerName,
              vault: protocolVault,
            });
            const existing = permitStakeWorkflowRegistry.find(
              permitOwnerKey,
              approveTarget.accountId,
            );
            if (existing) {
              let recoveryStatus: 'pending' | 'confirmed' | 'failed' =
                'pending';
              const task =
                existing.kind === 'owned'
                  ? existing.controller.getTask()
                  : undefined;
              const step = task?.steps[task.currentStepIndex];
              if (
                existing.kind === 'owned' &&
                step?.kind === 'deposit' &&
                step.status.type === 'unknown' &&
                step.attemptId
              ) {
                const lease = permitStakeWorkflowRegistry.acquireRecovery(
                  permitOwnerKey,
                  approveTarget.accountId,
                  existing.token,
                );
                if (lease) {
                  try {
                    const status = await waitForTxFinalStatus({
                      accountId: approveTarget.accountId,
                      networkId: approveTarget.networkId,
                      txid: step.status.txid,
                      expectedAccountAddress: frozenAddress,
                    });
                    if (
                      isCurrent() &&
                      (await isTaskAccountCurrent({
                        accountId: approveTarget.accountId,
                        networkId: approveTarget.networkId,
                        accountAddress: frozenAddress,
                      })) &&
                      isCurrent() &&
                      (status === EOnChainHistoryTxStatus.Success ||
                        status === EOnChainHistoryTxStatus.Failed) &&
                      existing.controller.recordRecovery({
                        stepId: step.id,
                        attemptId: step.attemptId,
                        txid: step.status.txid,
                        status:
                          status === EOnChainHistoryTxStatus.Success
                            ? 'confirmed'
                            : 'failed',
                      })
                    ) {
                      const released = permitStakeWorkflowRegistry.release(
                        permitOwnerKey,
                        approveTarget.accountId,
                        existing.token,
                      );
                      if (released)
                        recoveryStatus =
                          status === EOnChainHistoryTxStatus.Success
                            ? 'confirmed'
                            : 'failed';
                    }
                  } finally {
                    permitStakeWorkflowRegistry.releaseRecovery(
                      permitOwnerKey,
                      approveTarget.accountId,
                      existing.token,
                      lease,
                    );
                  }
                }
              }
              if (isCurrent()) {
                let message = ETranslations.global_pending;
                if (recoveryStatus === 'confirmed')
                  message = ETranslations.global_done;
                else if (recoveryStatus === 'failed')
                  message = ETranslations.global_failed;
                Toast.message({
                  title: intl.formatMessage({ id: message }),
                });
                setApproving(false);
              }
              return;
            }
            const cacheKey = {
              providerName,
              approveSpenderAddress: getEarnProtocol(
                providerName,
              ).resolveAllowanceSpenderAddress({
                networkId: approveTarget.networkId,
                approveType,
                approveSpenderAddress: approveTarget.spenderAddress,
              }),
              accountId: approveTarget.accountId,
              networkId: approveTarget.networkId,
              tokenAddress: tokenInfo?.token?.address ?? '',
              amount: amountValue,
            };
            const resultCurrent = recordingOwnerGuard.capture();
            const workflow = createPermitStakeWorkflow<{
              signature: string;
              unsignedMessage?: IEarnPermit2ApproveSignData;
              fee: IEarnEstimateFeeResp | undefined;
            }>({
              taskId: generateUUID(),
              identity: {
                accountId: approveTarget.accountId,
                networkId: approveTarget.networkId,
                accountAddress: frozenAddress,
                provider: providerName,
                action: 'stake',
                intent: {
                  amount: amountValue,
                  symbol: actionSymbol,
                  inputTokenAddress: transactionInputTokenAddress ?? '',
                  protocolVault: protocolVault ?? '',
                  spenderAddress: approveTarget.spenderAddress,
                },
              },
              isCurrent,
              isResultCurrent: resultCurrent,
              onSubmitted: (signed) =>
                removePermitCache({
                  ...cacheKey,
                  expectedSignature: signed.signature,
                  expectedAccountAddress: frozenAddress,
                }),
              onAsyncError: (error) => {
                if (isCurrent()) errorToastUtils.showToastOfError(error);
              },
              sign: async (signal) => {
                const cached = getPermitCache(cacheKey);
                let hasCachedPermit = false;
                let signed: {
                  signature: string;
                  unsignedMessage?: IEarnPermit2ApproveSignData;
                };
                if (
                  cached?.accountAddress &&
                  isTaskAccountAddress(
                    { networkId, accountAddress: frozenAddress },
                    cached.accountAddress,
                  )
                ) {
                  signed = {
                    signature: cached.signature,
                    unsignedMessage: cached.permit2Data,
                  };
                  hasCachedPermit = true;
                } else {
                  const result = await getPermitSignature({
                    networkId: approveTarget.networkId,
                    accountId: approveTarget.accountId,
                    token: tokenInfo?.token as IToken,
                    amountValue,
                    providerName,
                    vaultAddress: protocolVault || '',
                    expectedAccountAddress: frozenAddress,
                    beforeSign: () =>
                      assertStakeApproval(isCurrent, approveTarget),
                  });
                  if (signal.aborted || !isCurrent()) return undefined;
                  signed = result;
                  updatePermitCache({
                    ...cacheKey,
                    accountAddress: frozenAddress,
                    signature: result.signature,
                    permit2Data: result.unsignedMessage,
                    expiredAt: Date.now() + 24 * 60 * 60 * 1000,
                  });
                }
                if (signal.aborted || !isCurrent()) return undefined;
                permitSignatureRef.current = signed.signature;
                permit2DataRef.current = signed.unsignedMessage;
                const fee = await fetchEstimateFeeResp(
                  amountValue,
                  undefined,
                  undefined,
                  hasCachedPermit,
                );
                if (signal.aborted || !isCurrent()) return undefined;
                setEstimateFeeResp(fee);
                return { ...signed, fee };
              },
              submit: async (signed, handoff) => {
                await onSubmit(
                  signed.fee,
                  isCurrent,
                  {
                    signature: signed.signature,
                    unsignedMessage: signed.unsignedMessage,
                  },
                  handoff,
                );
              },
            });
            const reservation = permitStakeWorkflowRegistry.reserve(
              permitOwnerKey,
              approveTarget.accountId,
              workflow,
            );
            if (!reservation) {
              Toast.message({
                title: intl.formatMessage({ id: ETranslations.global_pending }),
              });
              setApproving(false);
              return;
            }
            const unsubscribe = workflow.subscribe(() => {
              const task = workflow.getTask();
              const step = task.steps[task.currentStepIndex];
              const handedOff =
                task.steps.at(-1)?.kind === 'deposit' &&
                task.steps.at(-1)?.status.type === 'handedOff';
              const terminal =
                step?.status.type === 'cancelled' ||
                (step?.status.type === 'failed' &&
                  (step.kind === 'sign' ||
                    step.kind === 'wait' ||
                    step.kind === 'external' ||
                    step.status.stage === 'beforeSend')) ||
                handedOff;
              if (
                terminal &&
                permitStakeWorkflowRegistry.release(
                  permitOwnerKey,
                  approveTarget.accountId,
                  reservation,
                )
              ) {
                unsubscribe();
                if (handedOff && isCurrent() && !preserveSubmittedAmount) {
                  resetAmount();
                  onQuoteReset?.();
                }
              }
            });
            permitWorkflowRef.current = {
              scope: approvalScopeKey,
              cancel: workflow.cancel,
            };
            try {
              await workflow.run();
            } finally {
              if (permitWorkflowRef.current?.cancel === workflow.cancel)
                permitWorkflowRef.current = undefined;
            }
            if (isCurrent()) setApproving(false);
          } catch (error: unknown) {
            if (isCurrent()) {
              errorToastUtils.toastIfError(error);
              errorToastUtils.showToastOfError(error);
              defaultLogger.staking.page.workflowDiagnostic(
                { flow: 'earn', step: 'signPermit', networkId },
                error,
              );
              setApproving(false);
            }
          }
        };
        await checkEstimateGasAlert(handlePermit2Approve, undefined, isCurrent);
        return;
      }

      const account = await backgroundApiProxy.serviceAccount.getAccount({
        accountId: approveTarget.accountId,
        networkId: approveTarget.networkId,
      });
      if (!isCurrent()) return;
      if (
        preparationPolicy &&
        isUsdtResetReentry &&
        !(await verifyPreparedAction(isCurrent))
      ) {
        if (isCurrent()) setApproving(false);
        return;
      }

      try {
        await assertStakeApproval(isCurrent, approveTarget);
      } catch (error) {
        if (isCurrent()) {
          setApproving(false);
          errorToastUtils.showToastOfError(error);
        }
        return;
      }
      await navigationToTxConfirm({
        approvesInfo: [
          {
            owner: account.address,
            spender: approveTarget.spenderAddress,
            amount: amountValue,
            tokenInfo: approveTarget.token,
          },
        ],
        isNavigationCurrent: isCurrent,
        onBeforeSend: () => assertStakeApproval(isCurrent, approveTarget),
        onSuccess(data) {
          if (!isCurrent()) return;
          const txid =
            data[0]?.signedTx?.txid?.trim() || data[0]?.decodedTx?.txid?.trim();
          if (!txid && preparationPolicy) {
            Toast.message({
              title: intl.formatMessage({ id: ETranslations.global_pending }),
            });
            return;
          }
          trackAllowance(txid || data[0].decodedTx.txid);
          allowanceAbortRef.current?.abort();
          const abortController = new AbortController();
          allowanceAbortRef.current = abortController;
          void (async () => {
            try {
              if (preparationPolicy) {
                const status = await waitForTxFinalStatus({
                  accountId: approveTarget.accountId,
                  networkId: approveTarget.networkId,
                  txid: txid || data[0].decodedTx.txid,
                  signal: abortController.signal,
                });
                if (
                  status !== EOnChainHistoryTxStatus.Success ||
                  !isCurrent()
                ) {
                  return;
                }
              }
              const allowanceReady = await waitForAllowanceAfterApprove({
                requiredAmount: amountValue,
                signal: abortController.signal,
              });
              if (!allowanceReady || !isCurrent()) {
                return;
              }
              const freshFee = await fetchEstimateFeeResp(
                amountValue,
                ECheckAmountActionType.STAKING,
              );
              if (!isCurrent()) return;
              setEstimateFeeResp(freshFee);
              await onSubmit(freshFee, isCurrent);
            } catch (error) {
              if (isCurrent()) {
                errorToastUtils.toastIfError(error);
                errorToastUtils.showToastOfError(error);
              }
            } finally {
              if (isCurrent()) {
                setApproving(false);
              }
            }
          })();
        },
        onFail() {
          if (isCurrent()) setApproving(false);
        },
        onCancel() {
          if (isCurrent()) setApproving(false);
        },
      });
    } finally {
      if (approvalInvocationRef.current === approvalInvocation)
        approvalInvocationRef.current = undefined;
      if (permitAttempt && permitAttemptRef.current === permitAttempt)
        permitAttemptRef.current = undefined;
    }
  }, [
    resetAmount,
    preserveSubmittedAmount,
    onQuoteReset,
    approvalScopeGuard,
    approvalScopeKey,
    recordingOwnerGuard,
    taskAccountAddress,
    networkId,
    approving,
    allowance,
    amountValue,
    tokenInfo?.token,
    usePermit2Approve,
    preparationPolicy,
    verifyPreparedAction,
    approveTarget,
    assertStakeApproval,
    navigationToTxConfirm,
    fetchAllowanceResponse,
    showResetUSDTApproveValueDialog,
    checkEstimateGasAlert,
    getPermitCache,
    getPermitSignature,
    approveType,
    protocolVault,
    providerName,
    actionSymbol,
    updatePermitCache,
    removePermitCache,
    transactionInputTokenAddress,
    onSubmit,
    waitForAllowanceAfterApprove,
    fetchEstimateFeeResp,
    retryAllowance,
    trackAllowance,
    intl,
  ]);

  // Keep the ref pointing at the latest onApprove so the earlier-defined USDT
  // reset flow can re-enter it after the allowance is zeroed.
  useEffect(() => {
    onApproveRef.current = onApprove;
  }, [onApprove]);

  const {
    isPendleLikeLayout,
    pendleAccordionItems,
    pendleRewardRows,
    usePendleSummaryLayout,
    transactionDetailsTriggerText,
    apyDetail,
    showApyHeader,
    hasSummarySection,
    pendleTipText,
    showPendleTransactionSection,
    showExpiredRefresh,
    showReceiveInput,
    effectiveReceiveInputConfig,
    receiveArrowOverlayStyle,
  } = usePendleLayoutState({
    transactionLayout: stakePresentation.transactionLayout,
    transactionConfirmation,
    amountValue,
    showApyDetail,
    stakeType: preparationPolicy ? stakeType : undefined,
    action: preparationPolicy ? confirmationAction : undefined,
    hideYieldPreview,
    receiveInputConfig,
    networkLogoURI,
    isQuoteExpired,
    loading: quoteLoading,
  });

  // During approve/submit flow, don't show expired refresh — the transaction is in progress.
  // After swap completes, onQuoteReset will restart the countdown.
  const isTransacting = approving || submitting;
  const effectiveShowExpiredRefresh =
    showExpiredRefresh && !isTransacting && !awaitingApproval;

  const accordionContent = useMemo(() => {
    const items: ReactElement[] = [];
    if (Number(amountValue) <= 0) {
      return items;
    }

    if (isPendleLikeLayout) {
      return pendleAccordionItems;
    }

    if (!isPreparationQuoteDeferred && transactionConfirmation?.receive) {
      items.push(
        <CalculationListItem key="receive">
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
        </CalculationListItem>,
      );
    }
    if (stakePresentation.feeInput === 'utxo' && estimateFeeUTXO) {
      items.push(
        <BtcFeeRateInput
          key="btc-fee-rate-input"
          estimateFeeUTXO={estimateFeeUTXO}
          onFeeRateChange={onFeeRateChange}
        />,
      );
    }
    return items;
  }, [
    amountValue,
    estimateFeeUTXO,
    isPendleLikeLayout,
    isPreparationQuoteDeferred,
    onFeeRateChange,
    pendleAccordionItems,
    stakePresentation.feeInput,
    transactionConfirmation?.receive,
  ]);
  const isAccordionTriggerDisabled = !amountValue;
  const isPositiveAmount = useMemo(() => {
    const amountBN = new BigNumber(amountValue);
    return !amountBN.isNaN() && amountBN.gt(0);
  }, [amountValue]);
  const hadPositiveAmountRef = useRef(isPositiveAmount);
  const [holdingEmptiedAmount, setHoldingEmptiedAmount] = useState(false);
  const isEmptiedHolding =
    !isPositiveAmount && (holdingEmptiedAmount || hadPositiveAmountRef.current);
  useEffect(() => {
    if (isPositiveAmount) {
      hadPositiveAmountRef.current = true;
      setHoldingEmptiedAmount(false);
      return undefined;
    }
    if (!hadPositiveAmountRef.current) return undefined;
    setHoldingEmptiedAmount(true);
    const timer = setTimeout(() => {
      hadPositiveAmountRef.current = false;
      setHoldingEmptiedAmount(false);
    }, EARN_EMPTIED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [isPositiveAmount, typedAmountValue]);
  const hasVisibleTaskSetup = activeDepositTask?.steps.some((step) => {
    if (step.kind === 'deposit' || step.status.type === 'skipped') return false;
    if (
      isWrapStake ||
      shouldApprove ||
      showStakeProgressRef.current[amountValue]
    )
      return true;
    return !['waiting', 'ready', 'preparing'].includes(step.status.type);
  });
  // A window that keeps its form short leaves the steps to its button
  // ("Approve and Deposit") until the press, as its lending form and its
  // bridge do (11-10): the path says nothing the button doesn't, until a
  // step runs
  const hasStartedSetup =
    approving || Boolean(showStakeProgressRef.current[amountValue]);
  const showsSetupProgress =
    !activeDepositTask &&
    isPositiveAmount &&
    (isWrapStake ||
      (useApprove &&
        (shouldApprove || showStakeProgressRef.current[amountValue]))) &&
    (!isCompact || hasStartedSetup);
  const isShowStakeProgress =
    Boolean(hasVisibleTaskSetup) ||
    showsSetupProgress ||
    Boolean(completedFunding && (isPositiveAmount || activeDepositTask));
  const currentDepositTaskStep =
    activeDepositTask?.steps[activeDepositTask.currentStepIndex];
  const depositTaskStatus = currentDepositTaskStep?.status;
  const depositRecording = activeDepositTask?.recording;
  const hasRecordingHandle = Boolean(getRecordingHandle());
  const depositRecordingCanRetry =
    hasRecordingHandle &&
    isRetryableDepositRecordingStatus(depositRecording?.status);
  const depositRecordingCanFinish =
    (hasRecordingHandle || canFinishRestoredRecording) &&
    (depositRecording?.status === 'succeeded' ||
      depositRecording?.status === 'superseded' ||
      depositRecording?.status === 'notTracked' ||
      depositRecording?.status === 'remoteUnknown');
  const isRecoveryOnly = Boolean(
    activeDepositTask && !getCurrentDepositTaskHandle(),
  );
  const canResumeRetainedTask = Boolean(
    isRecoveryOnly &&
    retainedTask &&
    (depositTaskStatus?.type === 'ready' ||
      depositTaskStatus?.type === 'cancelled' ||
      depositTaskStatus?.type === 'failed' ||
      depositTaskStatus?.type === 'unknown' ||
      depositTaskStatus?.type === 'confirming' ||
      depositTaskStatus?.type === 'verifying'),
  );
  const depositTaskCanQuery =
    (!isRecoveryOnly || canResumeRetainedTask) &&
    Boolean(
      depositTaskStatus?.type === 'unknown' ||
      (isRecoveryOnly &&
        (depositTaskStatus?.type === 'confirming' ||
          depositTaskStatus?.type === 'verifying')),
    );
  const depositTaskCanAct = Boolean(
    canResumeRetainedTask ||
    (!isRecoveryOnly &&
      (depositTaskStatus?.type === 'ready' ||
        depositTaskStatus?.type === 'failed' ||
        depositTaskStatus?.type === 'cancelled')) ||
    depositRecordingCanRetry ||
    depositRecordingCanFinish ||
    depositTaskCanQuery,
  );
  const depositTaskLoading = Boolean(
    (!isRecoveryOnly &&
      (depositTaskStatus?.type === 'preparing' ||
        depositTaskStatus?.type === 'awaitingUser' ||
        depositTaskStatus?.type === 'sending' ||
        depositTaskStatus?.type === 'confirming' ||
        depositTaskStatus?.type === 'verifying')) ||
    depositRecording?.status === 'pending',
  );
  // The Earn window holds its offers still while this form runs a deposit
  useReportEarnFormRunning(
    submitting || approving || Boolean(activeDepositTask),
  );
  const stakeProgressCurrentStep = useMemo(() => {
    if (activeDepositTask && isWrapStake) {
      if (currentDepositTaskStep?.kind === 'wrap')
        return EStakeProgressStep.approve;
      if (currentDepositTaskStep?.kind === 'approve')
        return EStakeProgressStep.deposit;
      return shouldShowPostWrapApproveStep
        ? EStakeProgressStep.unstake
        : EStakeProgressStep.deposit;
    }
    if (isWrapStake) return stakeProgressStep;
    if (isDisable || shouldApprove) return EStakeProgressStep.approve;
    return EStakeProgressStep.deposit;
  }, [
    activeDepositTask,
    currentDepositTaskStep?.kind,
    isDisable,
    isWrapStake,
    shouldApprove,
    shouldShowPostWrapApproveStep,
    stakeProgressStep,
  ]);

  const isUnresolvedReset = (
    step: NonNullable<typeof activeDepositTask>['steps'][number],
  ) =>
    step.kind === 'resetApproval' &&
    !step.resetRequired &&
    !step.resetSendStarted &&
    !step.resetPriorAttempt &&
    (step.status.type === 'waiting' ||
      step.status.type === 'ready' ||
      step.status.type === 'preparing' ||
      (step.status.type === 'failed' &&
        step.status.stage === 'beforeSend' &&
        step.resetPreparationFailed));
  const currentResetIsUnresolved = Boolean(
    currentDepositTaskStep &&
    isUnresolvedReset(currentDepositTaskStep) &&
    (currentDepositTaskStep.status.type === 'ready' ||
      currentDepositTaskStep.status.type === 'preparing'),
  );
  const taskProgressSteps = activeDepositTask?.steps
    .filter(
      (step) => step.status.type !== 'skipped' && !isUnresolvedReset(step),
    )
    .map((step) => {
      let label = intl.formatMessage({ id: ETranslations.earn_deposit });
      if (step.kind === 'wrap') label = wrapStakeLabel;
      else if (step.kind === 'resetApproval')
        label = intl.formatMessage(
          { id: ETranslations.global_revoke_approve },
          { symbol: tokenInfo?.token.symbol || '' },
        );
      else if (step.kind === 'approve')
        label = intl.formatMessage({ id: ETranslations.global_approve });
      let status: 'waiting' | 'current' | 'completed' | 'submitted' = 'waiting';
      if (
        step.status.type === 'succeeded' ||
        step.status.type === 'allowanceSatisfied'
      )
        status = 'completed';
      else if (step.status.type === 'handedOff') status = 'submitted';
      else if (
        activeDepositTask.steps.indexOf(step) ===
          activeDepositTask.currentStepIndex ||
        (currentResetIsUnresolved &&
          step.kind === 'approve' &&
          activeDepositTask.steps.indexOf(step) ===
            activeDepositTask.currentStepIndex + 1)
      )
        status = 'current';
      const isRunning =
        status === 'current' &&
        ['preparing', 'sending', 'confirming', 'verifying'].includes(
          step.status.type,
        );
      return { id: step.id, label, status, isRunning };
    });
  const nativeWrapStepLabel =
    isEarnDesktopDesign &&
    isWrapStake &&
    depositTaskLoading &&
    earnUtils.isNativeProvider({ providerName })
      ? taskProgressSteps?.find((step) => step.status === 'current')?.label
      : undefined;
  const completedFundingLabel = completedFunding
    ? intl.formatMessage({
        id:
          completedFunding.kind === 'bridge'
            ? ETranslations.swap_page_bridge
            : ETranslations.global_swap,
      })
    : undefined;
  const fundingAction = completedFunding
    ? (completedFunding.kind === 'bridge'
        ? earnCopy.bridgeAnd
        : earnCopy.swapAnd)(completedFunding.actionLabel)
    : undefined;
  const fundingStep = completedFundingLabel
    ? {
        id: 'funding',
        label: completedFundingLabel,
        status: 'completed' as const,
      }
    : undefined;
  let stakeProgress = (
    <StakeProgress
      completedStepLabel={completedFundingLabel}
      approveType={approveType}
      currentStep={stakeProgressCurrentStep}
      step1Label={isWrapStake ? wrapStakeLabel : undefined}
      step2LabelId={stakeProgressStep2LabelId}
      step3LabelId={stakeProgressStep3LabelId}
    />
  );
  if (taskProgressSteps) {
    stakeProgress = (
      <StakeTaskProgress
        steps={
          fundingStep ? [fundingStep, ...taskProgressSteps] : taskProgressSteps
        }
      />
    );
  } else if (fundingStep && completedFunding && !showsSetupProgress) {
    stakeProgress = (
      <StakeTaskProgress
        steps={[
          fundingStep,
          {
            id: 'deposit',
            label: completedFunding.actionLabel,
            status: 'current',
            isRunning: submitting,
          },
        ]}
      />
    );
  }

  const onConfirmText = useMemo(() => {
    if (activeDepositTask) {
      if (depositRecordingCanFinish)
        return intl.formatMessage({ id: ETranslations.global_done });
      if (depositRecording?.status === 'remoteUnknown')
        return intl.formatMessage({ id: ETranslations.global_pending });
      if (isRecoveryOnly && !canResumeRetainedTask && !depositRecordingCanRetry)
        return intl.formatMessage({ id: ETranslations.global_pending });
      if (
        depositRecordingCanRetry ||
        depositTaskCanQuery ||
        (canResumeRetainedTask &&
          (depositTaskStatus?.type === 'confirming' ||
            depositTaskStatus?.type === 'verifying')) ||
        depositTaskStatus?.type === 'cancelled' ||
        depositTaskStatus?.type === 'failed'
      ) {
        return intl.formatMessage({ id: ETranslations.global_retry });
      }
      if (depositTaskStatus?.type === 'ready')
        return intl.formatMessage({ id: ETranslations.global_continue });
      if (depositTaskStatus?.type === 'unknown')
        return intl.formatMessage({ id: ETranslations.global_pending });
      if (!depositTaskStatus)
        return intl.formatMessage({
          id: ETranslations.feedback_transaction_submitted,
        });
    }
    if (effectiveShowExpiredRefresh) {
      return intl.formatMessage({ id: ETranslations.global_refresh });
    }
    if (
      fundingAction &&
      (submitting ||
        approving ||
        activeDepositTask ||
        autoSubmitKey !== undefined)
    ) {
      return fundingAction;
    }
    if (nativeWrapStepLabel) return nativeWrapStepLabel;
    if (
      isEarnDesktopDesignPlatform() &&
      activeDepositTask &&
      depositTaskLoading &&
      !isWrapStake
    ) {
      return intl.formatMessage({
        id:
          hasVisibleTaskSetup && !isWrapStake
            ? ETranslations.earn_approve_deposit
            : ETranslations.earn_deposit,
      });
    }
    if (!useApprove) {
      if (isWrapStake) {
        return wrapStakeLabel;
      }
      return intl.formatMessage({
        id:
          stakePresentation.action === 'swap'
            ? ETranslations.global_buy
            : ETranslations.earn_deposit,
      });
    }
    if (shouldApprove) {
      // The button names what one press runs: a wrapped stake approves alone;
      // every other deposit follows its approval in the same press (a Permit2
      // signature, a protocol that submits it itself, OK-66931, or the direct
      // approve-then-deposit task)
      if (isWrapStake) {
        return intl.formatMessage({ id: ETranslations.global_approve });
      }
      return stakePresentation.action === 'swap'
        ? earnCopy.approveAnd(
            intl.formatMessage({ id: ETranslations.global_buy }),
          )
        : intl.formatMessage({ id: ETranslations.earn_approve_deposit });
    }
    return intl.formatMessage({
      id:
        stakePresentation.action === 'swap'
          ? ETranslations.global_buy
          : ETranslations.earn_deposit,
    });
  }, [
    activeDepositTask,
    earnCopy,
    depositRecordingCanFinish,
    depositRecording?.status,
    isRecoveryOnly,
    canResumeRetainedTask,
    depositRecordingCanRetry,
    depositTaskCanQuery,
    depositTaskStatus,
    effectiveShowExpiredRefresh,
    fundingAction,
    submitting,
    approving,
    autoSubmitKey,
    depositTaskLoading,
    nativeWrapStepLabel,
    hasVisibleTaskSetup,
    useApprove,
    shouldApprove,
    intl,
    isWrapStake,
    wrapStakeLabel,
    stakePresentation.action,
  ]);

  const confirmOnPress = useMemo(() => {
    if (activeDepositTask) {
      return () => {
        if (depositRecordingCanFinish && depositRecording?.txid) {
          if (recordingFinishLockRef.current) return;
          recordingFinishLockRef.current = true;
          void finishRecordingTask(
            activeDepositTask.taskId,
            depositRecording.txid,
            undefined,
            depositRecording.status === 'remoteUnknown',
          )
            .then((finished) => {
              if (!recordingOwnerGuard.isCurrent()) return;
              if (finished) {
                setAmountValue('');
                updateAmountValidation({ message: '', alerts: [] });
                onQuoteReset?.();
                onTaskRecoveryComplete?.(
                  depositRecording.status === 'remoteUnknown'
                    ? 'remoteUnknown'
                    : undefined,
                );
              } else {
                Toast.message({
                  title: intl.formatMessage({
                    id:
                      depositRecording.status === 'remoteUnknown'
                        ? ETranslations.global_pending
                        : ETranslations.global_an_error_occurred,
                  }),
                });
              }
            })
            .catch((error: unknown) => {
              if (recordingOwnerGuard.isCurrent())
                errorToastUtils.showToastOfError(error);
            })
            .finally(() => {
              recordingFinishLockRef.current = false;
            });
          return;
        }
        if (depositRecordingCanRetry) {
          const recovery = getRecordingHandle();
          if (recovery) {
            void recovery
              .retryRecording()
              .then((started) => {
                if (!started && recordingOwnerGuard.isCurrent()) {
                  Toast.message({
                    title: intl.formatMessage({
                      id: ETranslations.global_an_error_occurred,
                    }),
                  });
                }
              })
              .catch((error: unknown) => {
                if (recordingOwnerGuard.isCurrent())
                  errorToastUtils.showToastOfError(error);
              });
          }
          return;
        }
        if (canResumeRetainedTask) {
          void resumeRetainedDepositTask();
          return;
        }
        const handle = getCurrentDepositTaskHandle();
        if (!handle) return;
        if (depositTaskStatus?.type === 'unknown') void handle.retryStatus();
        else if (
          depositTaskStatus?.type === 'cancelled' ||
          depositTaskStatus?.type === 'failed'
        ) {
          // A funded deposit's confirmation releases its funding once closed:
          // the page reserves it again, for the same task, on onConfirm
          if (isFundedDeposit && handle.taskState) {
            void resumeDepositTaskState(handle.taskState);
            return;
          }
          void handle.retry().then(() => {
            if (
              !clearTaskAfterCancel(handle) &&
              getCurrentDepositTaskHandle() === handle
            )
              clearTaskBeforeAnySend(handle);
          });
        } else if (depositTaskStatus?.type === 'ready') void handle.run();
      };
    }
    if (effectiveShowExpiredRefresh) return handleLocalRefreshQuote;
    if (
      (preparationPolicy || shouldApprove) &&
      useApprove &&
      !usePermit2Approve &&
      !isProtocolExecutedStake &&
      !isWrapStake
    )
      return () => void startDirectDepositTask();
    if (shouldApprove) return onApprove;
    if (
      usePermit2Approve &&
      permitSignatureRef.current &&
      new BigNumber(amountValue).gt(allowance)
    )
      return onApprove;
    return () => onSubmit();
  }, [
    activeDepositTask,
    depositRecording,
    depositRecordingCanFinish,
    depositRecordingCanRetry,
    depositTaskStatus,
    canResumeRetainedTask,
    resumeRetainedDepositTask,
    isFundedDeposit,
    resumeDepositTaskState,
    effectiveShowExpiredRefresh,
    preparationPolicy,
    useApprove,
    usePermit2Approve,
    amountValue,
    allowance,
    isWrapStake,
    isProtocolExecutedStake,
    startDirectDepositTask,
    clearTaskAfterCancel,
    clearTaskBeforeAnySend,
    getCurrentDepositTaskHandle,
    getRecordingHandle,
    recordingOwnerGuard,
    intl,
    finishRecordingTask,
    shouldApprove,
    handleLocalRefreshQuote,
    onApprove,
    onSubmit,
    setAmountValue,
    updateAmountValidation,
    onQuoteReset,
    onTaskRecoveryComplete,
  ]);

  const actionIdentity = [
    accountId,
    protocolInfo?.earnAccount?.accountAddress,
    networkId,
    providerName,
    protocolInfo?.vault,
    amountValue,
    transactionInputTokenAddress,
    transactionOutputTokenAddress,
    stakeType,
    approveType,
    recoveryBlocked,
  ].join('|');
  const runConfirmOnPress = useCallback(() => {
    if (!submissionLockRef.current) return confirmOnPress();
  }, [confirmOnPress]);
  // The spinner is for what the press started. A read the form makes on its
  // own (the allowance, the amount's check) keeps the button from being
  // pressed and leaves its look alone: with nothing typed the button blinked
  // into a spinner at each such read, twice as a protocol's form came in
  // (QA 054)
  let baseConfirmLoading = approving || submitting;
  let baseConfirmDisabled = Boolean(
    isDisabled ||
    isDisable ||
    loadingAllowance ||
    checkAmountLoading ||
    (preparationPolicy && useApprove && !allowanceAvailable),
  );
  if (activeDepositTask) {
    baseConfirmLoading = depositTaskLoading || submitting;
    baseConfirmDisabled =
      !depositTaskCanAct ||
      Boolean(
        isDisabled &&
        !depositTaskCanQuery &&
        !depositRecordingCanRetry &&
        !depositRecordingCanFinish,
      );
  } else if (effectiveShowExpiredRefresh) {
    baseConfirmLoading = quoteRefreshing;
    baseConfirmDisabled = isAmountPrecisionInvalid;
  }
  const footerOverride =
    isRecoveryOnly ||
    depositRecordingCanRetry ||
    depositRecordingCanFinish ||
    (depositTaskCanQuery && footerActionOverride?.allowStatusQuery)
      ? undefined
      : footerActionOverride;
  const footerGuard =
    isRecoveryOnly ||
    depositTaskCanQuery ||
    depositRecordingCanRetry ||
    depositRecordingCanFinish
      ? undefined
      : actionGuard;
  // The amount on screen is fine as far as the form can tell, and what the
  // button waits for is on its way (the amount's check, the allowance): it
  // keeps its look through that, as the withdraw form's does (QA 050)
  const amountToCheck = BigNumber(amountValue);
  const isCheckingAmount = Boolean(
    !activeDepositTask &&
    !effectiveShowExpiredRefresh &&
    !isDisabled &&
    !approving &&
    !submitting &&
    approvalReady &&
    !isAmountPrecisionInvalid &&
    amountToCheck.isFinite() &&
    amountToCheck.gt(0) &&
    !isInsufficientBalance &&
    !isStakingCapFull &&
    (checkAmountLoading ||
      isHandoffCheckPending ||
      loadingAllowance ||
      (!isRetainedTask &&
        !suspendHandoffFormCheck &&
        checkedAmount?.amount !== amountValue)),
  );
  const guardedAction = useEarnActionGuard({
    isChecking: isCheckingAmount,
    action: {
      text: onConfirmText,
      onPress: runConfirmOnPress,
      loading: baseConfirmLoading,
      disabled: Boolean(
        baseConfirmDisabled ||
        submitting ||
        (isStakeAssetLoading &&
          !depositTaskCanQuery &&
          !depositRecordingCanRetry &&
          !depositRecordingCanFinish) ||
        (isStakeAssetRefreshing &&
          !depositTaskCanQuery &&
          !depositRecordingCanRetry &&
          !depositRecordingCanFinish),
      ),
    },
    override: footerOverride,
    guard: footerGuard,
    identity: actionIdentity,
  });
  // While the asset loads, the word the form shows idle
  let loadingConfirmText = wrapStakeLabel;
  if (!isWrapStake) {
    loadingConfirmText = intl.formatMessage({
      id:
        stakePresentation.action === 'swap'
          ? ETranslations.global_buy
          : ETranslations.earn_deposit,
    });
  }
  const effectiveOnConfirmText =
    isStakeAssetLoading &&
    !depositTaskCanQuery &&
    !depositRecordingCanRetry &&
    !depositRecordingCanFinish
      ? fundingAction || loadingConfirmText
      : guardedAction.text;
  const effectiveConfirmOnPress = useCallback(() => {
    if (!recoveryBlocked && recoveryActionGuard.isCurrent()) {
      return guardedAction.onPress();
    }
  }, [guardedAction, recoveryActionGuard, recoveryBlocked]);
  const scopedDisplayFee =
    displayFee?.scope === feeDisplayScopeKey ? displayFee : undefined;
  const shownFee =
    (isPositiveAmount || isEmptiedHolding) && !isAmountPrecisionInvalid
      ? scopedDisplayFee?.fee
      : undefined;
  const isFeeUpdating = Boolean(
    isPositiveAmount &&
    !isAmountPrecisionInvalid &&
    !isRetainedTask &&
    scopedDisplayFee?.amount !== amountValue,
  );
  // "OneKey Sponsored" in the fee's place when every transaction the press
  // signs is sponsored (WAYS-05)
  const isFeeSponsored = useEarnFeeSponsored({
    accountId,
    networkId,
    sponsor: isFeeUpdating ? undefined : shownFee?.sponsor,
    needsApproval: Boolean(
      (useApprove && shouldApprove && !usePermit2Approve) || isWrapStake,
    ),
  });
  // What is short, the amount's token or the fee's coin, and the ways to
  // bring it (WAYS-01, P483, P499): shown on the desktop design and when the
  // phone sheet phase is active; legacy mobile/small-screen keeps TradeOrBuy.
  const usesWaysDesign = isEarnDesktopDesign || isEarnPhoneSheet;
  const canUseWays =
    usesWaysDesign &&
    !isRetainedTask &&
    !activeDepositTask &&
    !isDisabled &&
    !footerActionOverride;
  const feeShortfall = useEarnFeeShortfall({
    accountId: canUseWays ? accountId : undefined,
    networkId: canUseWays ? networkId : undefined,
    feePayerAddress: canUseWays ? scopedDisplayFee?.feePayerAddress : undefined,
    feeFiatValue: isFeeUpdating ? undefined : shownFee?.feeFiatValue,
    // A deposit of the network's coin spends it besides the fee
    reservedNativeAmount: tokenInfo?.token.isNative ? amountValue : undefined,
    isSponsored: isFeeSponsored,
    enabled: canUseWays && canEstimateFee && !isFeeUpdating,
  });
  const feeShortReason = useEarnFeeShortReason(feeShortfall.feeShortfall);
  const stakeToken = tokenInfo?.token;
  const balanceNeed = useMemo(
    () =>
      stakeToken
        ? buildEarnBalanceNeed({
            token: stakeToken,
            networkId,
            accountId,
            walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
            amount: isPositiveAmount ? amountValue : '0',
            balance,
          })
        : undefined,
    [accountId, amountValue, balance, isPositiveAmount, networkId, stakeToken],
  );
  const wayPick = useEarnWaysNeed({
    balanceNeed,
    feeNeed: feeShortfall.need,
    isFeeShort: feeShortfall.isFeeShort,
  });
  // No way fixes an amount the vault can't take: more decimals than its
  // token's, or a vault already full
  const vaultRefusesAmount = isAmountPrecisionInvalid || isStakingCapFull;
  const ways = useEarnWays({
    need: canUseWays && !vaultRefusesAmount ? wayPick.need : undefined,
    purpose: wayPick.purpose,
    // Both footers draw Receive beside Buy, the window's and the details
    // page's (OK-68939)
    pairOutsideWays: true,
    refresh:
      wayPick.purpose === 'balance' ? onRefreshBalance : feeShortfall.refresh,
    isCurrent: () =>
      approvalScopeGuard.isCurrent() && isAccountSelectionCurrent(),
    verifyCurrent: actionGuard?.verifyBeforeAction,
    enabled: canUseWays,
  });
  // While the ways have the button it runs the way picked, and says so. A
  // press already running, or a recovery to settle first, keeps the form's
  const waysButton =
    canUseWays && ways.active && !submitting && !approving && !recoveryBlocked
      ? ways.button
      : undefined;
  const isFeeShort = canUseWays && feeShortfall.isFeeShort;
  // The token's own read holds the button the same way: off, not spinning
  const effectiveConfirmLoading = Boolean(guardedAction.loading);
  const effectiveConfirmDisabled = Boolean(
    recoveryBlocked ||
    submitting ||
    (isStakeAssetLoading &&
      !depositRecordingCanRetry &&
      !depositRecordingCanFinish) ||
    (isStakeAssetRefreshing &&
      !depositTaskCanQuery &&
      !depositRecordingCanRetry &&
      !depositRecordingCanFinish) ||
    guardedAction.disabled ||
    // The fee can't be paid: the ways run instead, or nothing
    isFeeShort,
  );
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const footRowInset = useEarnFootRowInset(Boolean(isInModalContext));
  // On native the modal's form types its amount on the in-app keypad instead
  // of the system keyboard; a form whose button stands inline keeps the
  // system keyboard. The keypad comes up over the steps and the button only
  // while the amount is being typed (OK-70031). 100% is Max
  const isInAppKeypad = platformEnv.isNative && !isActionInline;
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad,
    testIDPrefix: 'earn-amount',
    value: typedAmountValue ?? '',
    onChange: onUserChangeAmountValue,
    maxDecimals: decimals ?? 6,
    balance,
    onSelectStage: onSelectPercentageStage,
    tokenSymbol,
    disabled: amountInputDisabled,
  });
  const showsWaysRow = canUseWays && ways.visible;
  const confirmText = waysButton?.label ?? effectiveOnConfirmText;
  const confirmButtonProps: IButtonProps = waysButton
    ? {
        onPress: () => {
          void ways.run();
        },
        loading: waysButton.loading,
        disabled: waysButton.disabled,
        ...(waysButton.icon ? { icon: waysButton.icon } : null),
      }
    : {
        onPress: effectiveConfirmOnPress,
        loading: effectiveConfirmLoading,
        disabled: effectiveConfirmDisabled,
      };

  useEffect(() => {
    if (
      autoSubmitKey === undefined ||
      autoSubmittedKeyRef.current === autoSubmitKey
    ) {
      return;
    }
    if (failedAutoSubmitKeyRef.current === autoSubmitKey) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    if (isAutoSubmitCurrent && !isAutoSubmitCurrent()) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    const pendingAmount = amountSeedRef.current.pendingAmount;
    if (pendingAmount !== undefined) {
      if (pendingAmount !== amountValue) return;
      amountSeedRef.current.pendingAmount = undefined;
    }
    if (
      isInitialAmountAppliedRef.current &&
      initialAmount &&
      getTypedAmountValue(initialAmount) !== amountValue
    ) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    if (
      !isInitialAmountAppliedRef.current ||
      !initialAmount ||
      checkedAmount?.amount !== amountValue ||
      checkedAmount.requestId !== checkAmountRequestIdRef.current ||
      effectiveShowExpiredRefresh ||
      effectiveConfirmDisabled ||
      effectiveConfirmLoading ||
      footerActionOverride ||
      actionGuard?.action ||
      isRetainedTask
    ) {
      return;
    }
    autoSubmittedKeyRef.current = autoSubmitKey;
    const editRevision = userEditRevisionRef.current;
    onAutoSubmit?.();
    if (userEditRevisionRef.current !== editRevision) return;
    if (isAutoSubmitCurrent && !isAutoSubmitCurrent()) return;
    void effectiveConfirmOnPress();
  }, [
    actionGuard?.action,
    amountValue,
    autoSubmitKey,
    checkedAmount,
    effectiveConfirmDisabled,
    effectiveConfirmLoading,
    effectiveConfirmOnPress,
    effectiveShowExpiredRefresh,
    footerActionOverride,
    initialAmount,
    failedHandoffCheck,
    isAutoSubmitCurrent,
    isRetainedTask,
    onAutoSubmit,
  ]);

  // The second button: Receive beside Buy while nothing held covers the need
  const footSecondaryAction = waysButton
    ? getEarnWaysSecondaryAction(ways)
    : undefined;
  // Over the details page's button, with the page's own spacing: the steps
  // and the ways 20 px apart, and 20 px over the button. Each part keeps its
  // own space, as the row draws nothing while Buy and Receive are buttons
  const showsPageProgress = isShowStakeProgress && !waysButton;
  const pageFootRows =
    showsPageProgress || showsWaysRow ? (
      <YStack>
        {showsPageProgress ? <Stack pb="$5">{stakeProgress}</Stack> : null}
        {showsWaysRow ? <EarnWaysRow ways={ways} pb="$5" /> : null}
      </YStack>
    ) : undefined;

  const summaryContent = useMemo(() => {
    if (!hasSummarySection) return null;
    if (usePendleSummaryLayout) {
      return (
        <PendleSummarySection
          // In the window the maturity date is the strip's under the form
          rewardRows={
            isCompact
              ? withoutPendleDateRows(pendleRewardRows)
              : pendleRewardRows
          }
          tipText={pendleTipText}
          loading={quoteLoading}
        />
      );
    }

    // When entering from trending list (protocolSwitchConfig present),
    // only show info-style rewards (those with title.color).
    // For details page and Position Manage modal, show the full content
    // including the "Est. annual rewards" title and all reward rows.
    const isFromTrending = !!protocolSwitchConfig;

    if (isFromTrending) {
      const infoRewards = transactionConfirmation?.rewards?.filter(
        (reward) => !!reward.title.color,
      );
      if (!infoRewards?.length) return null;
      return (
        <YStack gap="$2">
          {infoRewards.map((reward) => {
            const hasTooltip = reward.tooltip?.type === 'text';
            let descriptionTextSize = (
              hasTooltip ? '$bodyMd' : '$bodyLgMedium'
            ) as FontSizeTokens;
            if (reward.description.size) {
              descriptionTextSize = reward.description.size;
            }
            return (
              <XStack
                key={reward.title.text}
                gap="$1"
                ai="flex-start"
                mt="$1.5"
                flexWrap="wrap"
              >
                <XStack gap="$1" flex={1} flexWrap="wrap" ai="center">
                  <EarnText
                    text={reward.title}
                    color={reward.title.color}
                    size={reward.title.size}
                  />
                  <XStack gap="$1" flex={1} flexWrap="wrap" ai="center">
                    <EarnText
                      text={reward.description}
                      size={descriptionTextSize}
                      color={reward.description.color ?? '$textSubdued'}
                      flexShrink={1}
                    />
                    {hasTooltip ? (
                      <EarnTooltip
                        title={reward.title.text}
                        tooltip={reward.tooltip}
                      />
                    ) : null}
                  </XStack>
                </XStack>
              </XStack>
            );
          })}
        </YStack>
      );
    }

    // Full content for details page and Position Manage modal
    return (
      <YStack gap="$1.5">
        <XStack ai="center" gap="$1">
          <EarnText
            text={transactionConfirmation?.title}
            color="$textSubdued"
            size="$bodyMd"
            boldTextProps={{
              size: '$bodyMdMedium',
            }}
          />
          {transactionConfirmation?.tooltip ? (
            <EarnTooltip
              title={transactionConfirmation?.title?.text}
              tooltip={transactionConfirmation?.tooltip}
            />
          ) : null}
        </XStack>
        {transactionConfirmation?.rewards?.map((reward) => {
          const hasTooltip = reward.tooltip?.type === 'text';
          let descriptionTextSize = (
            hasTooltip ? '$bodyMd' : '$bodyLgMedium'
          ) as FontSizeTokens;
          if (reward.description.size) {
            descriptionTextSize = reward.description.size;
          }
          return (
            <XStack
              key={reward.title.text}
              gap="$1"
              ai="flex-start"
              flexWrap="wrap"
            >
              <XStack gap="$1" flex={1} flexWrap="wrap" ai="center">
                <EarnText
                  text={reward.title}
                  color={reward.title.color}
                  size={reward.title.size}
                />
                <XStack gap="$1" flex={1} flexWrap="wrap" ai="center">
                  <EarnText
                    text={reward.description}
                    size={descriptionTextSize}
                    color={reward.description.color ?? '$textSubdued'}
                    flexShrink={1}
                  />
                  {hasTooltip ? (
                    <EarnTooltip
                      title={reward.title.text}
                      tooltip={reward.tooltip}
                    />
                  ) : null}
                </XStack>
              </XStack>
            </XStack>
          );
        })}
      </YStack>
    );
  }, [
    hasSummarySection,
    usePendleSummaryLayout,
    pendleRewardRows,
    isCompact,
    pendleTipText,
    transactionConfirmation,
    quoteLoading,
    protocolSwitchConfig,
  ]);

  const shouldShowSummaryCard = shouldShowStakingSummaryCard({
    isDisabled,
    usesMarketLayout: stakePresentation.transactionLayout === 'market',
    amountValue,
    hasSummarySection,
    showPendleTransactionSection,
  });

  let tradeOrBuyContent: ReactElement | null = null;
  if (
    !usesWaysDesign &&
    !hideTradeOrBuy &&
    stakePresentation.transactionLayout !== 'market'
  ) {
    tradeOrBuyContent = isStakeAssetLoading ? (
      <XStack h="$8" />
    ) : (
      <TradeOrBuy
        token={tokenInfo?.token as IToken}
        accountId={accountId}
        networkId={networkId}
        containerStyle={{
          pt: '$0',
        }}
      />
    );
  }

  const platformBonus =
    suppressPlatformBonus || hideYieldPreview
      ? undefined
      : transactionConfirmation?.platformBonus;
  const shouldShowPlatformBonus = Boolean(platformBonus);

  const platformBonusContent = platformBonus ? (
    <EarnPlatformBonusSection
      platformBonus={platformBonus}
      protocolInfo={protocolInfo}
      tokenInfo={tokenInfo}
      footer={tradeOrBuyContent}
    />
  ) : null;

  // The "Est. annual rewards" summary depends on a second request
  // (getTransactionConfirmation) that resolves after managePageData. Without a
  // placeholder it pops in on the second stage and shoves the rest of the card
  // down. Reserve its space with a skeleton, but only during the first-load
  // window: once the quote settles (success or failure) never show it again,
  // so no-summary protocols don't pulse on amount edits and a failed request
  // doesn't leave the skeleton stuck.
  // Stakefish's trending entry uses a compact colored "earn starts" row instead
  // of the full title/value summary, so reserve the height of that row as well.
  const shouldReserveCompactSummary =
    Boolean(protocolSwitchConfig) && stakePresentation.summary === 'validator';
  const summaryPending =
    !hideYieldPreview &&
    !hasSummarySection &&
    !isPendleLikeLayout &&
    (!protocolSwitchConfig || shouldReserveCompactSummary) &&
    !isDisabled &&
    isPositiveAmount &&
    !isAmountPrecisionInvalid &&
    // A retained task's view asks for neither a quote nor a fee
    !isRetainedTask &&
    !transactionConfirmationSettled;

  const summaryLoadingContent = useMemo(() => {
    if (!summaryPending) {
      return null;
    }
    if (shouldReserveCompactSummary) {
      return (
        <YStack mt="$1.5">
          <Skeleton.BodyLg w={160} />
        </YStack>
      );
    }
    return (
      <YStack gap="$1.5">
        <Skeleton.BodyMd w={96} />
        <Skeleton.BodyLg w={140} />
      </YStack>
    );
  }, [shouldReserveCompactSummary, summaryPending]);

  // When entering from the trending list, the protocol selector is rendered as a
  // standalone (border-less) card above the summary card. The bordered summary
  // card should then only render when it actually has body content, otherwise it
  // would show up as an empty bordered box.
  const summaryCardHasBodyContent = Boolean(
    summaryContent ||
    summaryLoadingContent ||
    ongoingValidator ||
    (!shouldShowPlatformBonus && tradeOrBuyContent),
  );

  const shownQuoteScope = displayQuote;
  const hasMatchingQuoteScope =
    shownQuoteScope?.fetchConfirmation === fetchTransactionConfirmation;
  const shownConfirmation =
    hasMatchingQuoteScope &&
    !isPreparationQuoteDeferred &&
    !isRetainedTask &&
    !isAmountPrecisionInvalid
      ? displayQuote?.confirmation
      : undefined;
  const hasFailedCurrentQuote =
    failedQuote?.fetchConfirmation === fetchTransactionConfirmation &&
    failedQuote.amount === amountValue;
  const activePreview =
    isEarnDesktopDesign &&
    !hideYieldPreview &&
    !hasFailedCurrentQuote &&
    shownQuoteScope?.amount === amountValue
      ? shownConfirmation
      : undefined;
  usePublishEarnOfferPreview(activePreview);
  const hasSummaryValues =
    (isPositiveAmount || isEmptiedHolding) &&
    Boolean(shownConfirmation) &&
    !hasFailedCurrentQuote;
  // An amount with more decimals than the token has is never quoted or
  // estimated: its figures are not on their way
  const isSummaryUpdating = Boolean(
    !isPreparationQuoteDeferred &&
    !isAmountPrecisionInvalid &&
    !isRetainedTask &&
    ((isEmptiedHolding && !shownConfirmation) ||
      (isPositiveAmount &&
        !hasFailedCurrentQuote &&
        (quoteLoading || shownQuoteScope?.amount !== amountValue))),
  );
  const pendleSummaryRows = splitPendleRewardRows(
    isPendleLikeLayout
      ? (shownConfirmation?.rewards ?? []).filter(
          (reward) =>
            Boolean(reward?.title?.text?.trim()) &&
            Boolean(reward?.description?.text?.trim()),
        )
      : [],
  );
  const pendleDetailRows = usePendleTransactionDetails({
    transactionConfirmation: shownConfirmation,
    amountValue: shownQuoteScope?.amount ?? '',
    isPendleLikeLayout,
    placeholder: !hasSummaryValues,
  });
  const offerRewardTokens = useEarnRewardTokens({
    networkId,
    providerName: providerName ?? '',
    symbol: actionSymbol,
    vault: protocolInfo?.vault,
    preview: isEarnDesktopDesign ? (activePreview ?? null) : undefined,
    enabled: !isPendleLikeLayout && !hideYieldPreview,
  });
  const outcome = hideYieldPreview
    ? undefined
    : getStakeOutcome({
        confirmation: shownConfirmation,
        isMarket: isPendleLikeLayout,
        withoutValues: !hasSummaryValues,
        annualLabel: earnCopy.estAnnualRewards,
        maturityLabel: earnCopy.atMaturityYouGet,
        tokens: offerRewardTokens,
      });
  const formSummaryRows: ReactElement[] = [];
  const isPendleRowsReserved =
    isPendleLikeLayout &&
    !pendleSummaryRows.detailRows.length &&
    !pendleDetailRows.length;
  const feeRowState = resolveEarnFeeRowState({
    canEstimate: canEstimateFee,
    isLoading: isFeeUpdating,
    feeFiatValue: shownFee?.feeFiatValue,
    isSponsored: isFeeSponsored,
    isFunding: canUseWays && ways.phase === 'funding' && ways.purpose === 'fee',
    isFeeShort,
  });
  // What stands in for the fee: why it can't be paid, the way bringing its
  // coin, or a dash for an amount that won't be sent
  let feeStandIn: ReactNode;
  if (feeRowState === 'short') {
    feeStandIn = <EarnFeeShortReason>{feeShortReason}</EarnFeeShortReason>;
  } else if (feeRowState === 'funding') {
    feeStandIn = <EarnWaysFundingValue ways={ways} />;
  } else if (feeRowState === 'dash') {
    feeStandIn = (
      <SizableText size="$bodyMdMedium" color="$textSubdued">
        –
      </SizableText>
    );
  }
  const sponsoredFeeText = (
    <SizableText size="$bodyMdMedium" color="$textSuccess">
      {intl.formatMessage({ id: ETranslations.wallet_onekey_sponsored__title })}
    </SizableText>
  );
  // The Earn window pins the fee to the foot, over the ways and the button
  // (GLOBAL-03)
  const pinsFeeToFoot =
    isCompact &&
    Boolean(isInModalContext) &&
    stakePresentation.transactionLayout !== 'market';
  let feeRow: ReactElement | undefined;
  if (preparationPolicy && estimateFeeResp) {
    feeRow = (
      <EstimateNetworkFee
        key="network-fee"
        isVisible
        estimateFeeResp={estimateFeeResp}
        value={feeStandIn}
        isSponsored={feeRowState === 'sponsored'}
        onPress={() =>
          showEstimateGasAlert({
            daysConsumed: daysSpent,
            estFiatValue: estimateFeeResp.feeFiatValue,
          })
        }
      />
    );
  } else if (!usePermit2Approve) {
    // A dash is the row's own look without a value
    let feeValue: ReactNode = feeRowState === 'dash' ? undefined : feeStandIn;
    if (feeRowState === 'sponsored') {
      feeValue = sponsoredFeeText;
    } else if (
      feeRowState === 'amount' &&
      shownFee &&
      Number(shownFee.feeFiatValue) > 0
    ) {
      const feeText = (
        <NumberSizeableText
          size="$bodyMdMedium"
          formatter="value"
          formatterOptions={{ currency: currencySymbol }}
        >
          {shownFee.feeFiatValue}
        </NumberSizeableText>
      );
      // The wide desktop design's fee is plain text (WAYS-08): the loss check
      // runs on submit. The phone and narrow (< 768 px) layouts keep the dialog
      feeValue = isEarnDesktopDesign ? (
        feeText
      ) : (
        <XStack
          ai="center"
          cursor="pointer"
          onPress={() =>
            showEstimateGasAlert({
              daysConsumed: daysSpent,
              estFiatValue: shownFee.feeFiatValue,
            })
          }
        >
          {feeText}
          <Icon
            name="ChevronRightSmallOutline"
            size="$5"
            color="$iconSubdued"
          />
        </XStack>
      );
    }
    feeRow = (
      <EarnFormRow
        key="network-fee"
        testID="earn-stake-network-fee"
        label={intl.formatMessage({
          id: ETranslations.global_est_network_fee,
        })}
        isLoading={feeRowState === 'loading'}
        value={feeValue}
      />
    );
  }
  if (isPendleLikeLayout) {
    if (isPendleRowsReserved) {
      earnCopy.pendleRowTitles.forEach((title) => {
        formSummaryRows.push(<EarnFormRow key={title} label={title} />);
      });
    }
    const keys = buildRowKeys(
      pendleSummaryRows.detailRows.map((row) => row.title.text),
    );
    pendleSummaryRows.detailRows.forEach((row, index) => {
      formSummaryRows.push(
        <EarnFormRow
          key={keys[index]}
          label={row.title.text}
          tooltip={row.tooltip}
          value={
            hasSummaryValues ? (
              <EarnText text={row.description} size="$bodyMdMedium" />
            ) : undefined
          }
        />,
      );
    });
    formSummaryRows.push(...pendleDetailRows);
  } else {
    formSummaryRows.push(
      ...buildRewardNoteRows({
        transactionConfirmation: shownConfirmation,
        withoutValues: !hasSummaryValues,
      }),
    );
    if (shownConfirmation?.receive) {
      const receive = shownConfirmation.receive;
      formSummaryRows.push(
        <EarnFormRow
          key="receive"
          label={receive.title.text}
          tooltip={receive.tooltip}
          value={
            hasSummaryValues ? (
              <EarnText text={receive.description} size="$bodyMdMedium" />
            ) : undefined
          }
        />,
      );
    }
    if (feeRow && !pinsFeeToFoot) formSummaryRows.push(feeRow);
  }
  const footFeeRow = pinsFeeToFoot && !isPendleLikeLayout ? feeRow : undefined;
  // Over the window's button the row is there while it has something to show
  const showsFootFee = showsEarnFeeRow({
    state: feeRowState,
    feeFiatValue: (preparationPolicy && estimateFeeResp
      ? estimateFeeResp
      : shownFee
    )?.feeFiatValue,
  });
  // Protocol pages clear estimates with the input, even while the last
  // quote is retained. Compact and market forms manage their own transitions.
  const showsEstimates = isPositiveAmount || isCompact || isPendleLikeLayout;
  const formSummary = (
    <EarnFormSummary
      outcome={showsEstimates ? outcome : undefined}
      isLoading={isSummaryUpdating}
      isDimmed={isEmptiedHolding}
      rows={showsEstimates ? formSummaryRows : undefined}
      detailsPlaceholder={isPendleRowsReserved}
      footnote={
        pendleTipText || (!shouldShowPlatformBonus && tradeOrBuyContent) ? (
          <YStack gap="$3">
            {pendleTipText ? (
              <EarnText text={pendleTipText} size="$bodySm" />
            ) : null}
            {shouldShowPlatformBonus ? null : tradeOrBuyContent}
          </YStack>
        ) : undefined
      }
    />
  );
  const receiveAmount = earnUtils.extractAmountFromText(
    shownConfirmation?.receive?.description,
  );
  const hasReceiveFigure =
    hasSummaryValues && new BigNumber(receiveAmount).gt(0);
  const receiveLine = hasReceiveFigure
    ? `≈ ${numberFormat(receiveAmount, { formatter: 'balance' })} ${effectiveReceiveInputConfig?.tokenSymbol ?? ''}`
    : '–';
  const precisionErrorText = isAmountPrecisionInvalid
    ? intl.formatMessage(
        { id: ETranslations.wallet_bulk_send_error_max_decimal_places },
        { decimals },
      )
    : undefined;
  let amountErrorText: string | undefined;
  if (isPositiveAmount && !isDisabled) {
    if (isAmountPrecisionInvalid) {
      amountErrorText = precisionErrorText;
    } else if (isInsufficientBalance) {
      // How much is missing, which says the balance is short too, rounded
      // up as the ways' button says it
      amountErrorText = intl.formatMessage(
        { id: ETranslations.defi_emode_amount_short__desc },
        {
          short: `${numberFormat(
            ceilEarnWayAmount(
              new BigNumber(amountValue).minus(balance),
              decimals,
            ),
            { formatter: 'balance' },
          )} ${tokenSymbol ?? ''}`.trim(),
        },
      );
    } else if (isCheckAmountMessageError) {
      amountErrorText = checkAmountMessage;
    }
  }
  const canShowInlineAmountError =
    isEarnDesktopDesign &&
    stakePresentation.transactionLayout === 'standard' &&
    !showReceiveInput &&
    !currentHandoffCheckFailure;
  // The desktop design says a precision error in the same line (WAYS-06)
  const showInlinePrecisionError = Boolean(
    canShowInlineAmountError && isAmountPrecisionInvalid && amountErrorText,
  );
  const showInlineCheckAmountError = Boolean(
    canShowInlineAmountError &&
    !isAmountPrecisionInvalid &&
    !isInsufficientBalance &&
    isCheckAmountMessageError &&
    amountErrorText,
  );
  const showInlineBalanceError = Boolean(
    canShowInlineAmountError &&
    !isRetainedTask &&
    !amountInputDisabled &&
    !balanceLoading &&
    isBalanceVerified &&
    isInsufficientBalance &&
    amountErrorText,
  );
  const isDuplicateBalanceCheckError = Boolean(
    showInlineBalanceError &&
    isCheckAmountMessageError &&
    typeof checkAmountMessage === 'string' &&
    checkAmountMessage.trim().toLowerCase() ===
      amountErrorText?.trim().toLowerCase(),
  );

  const amountBox = (
    <Stack
      position="relative"
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      opacity={amountInputDisabled && !holdsAmountBoxLook ? 0.7 : 1}
    >
      <StakingAmountInput
        title={amountBoxTitle}
        disabled={amountInputDisabled}
        holdsLook={holdsAmountBoxLook}
        hasError={
          isAmountPrecisionInvalid ||
          isInsufficientBalance ||
          isCheckAmountMessageError
        }
        value={typedAmountValue}
        onChange={onUserChangeAmountValue}
        onBlur={onBlurAmountValue}
        tokenSelectorTriggerProps={{
          ...amountBoxToken,
          disabled: amountInputDisabled || tokenSelectorTriggerProps?.disabled,
          showDisabledChevron:
            holdsAmountBoxLook ||
            tokenSelectorTriggerProps?.showDisabledChevron,
        }}
        balanceProps={{
          value: carriedBalance ?? balance,
          onPress: onMax,
          // During a protocol switch the on-screen balance still belongs
          // to the previous protocol/network — show the built-in balance
          // skeleton instead of a stale value that jumps on load. The
          // same token's balance is the same one: it stays
          loading: carriedBalance === undefined && isOwnBalanceLoading,
        }}
        inputProps={{
          placeholder: '0',
          autoFocus: !amountInputDisabled,
        }}
        valueProps={{
          value: currentValue,
          currency: currencySymbol,
        }}
        enableMaxAmount
        usePercentageKeyboardAccessory
        onAmountFocusChange={onAmountFocusChange}
        onSelectPercentageStage={onSelectPercentageStage}
        bottomContent={amountBoxBottom}
        boxTestID={amountBoxTestID}
        onRefreshBalance={onRefreshBalance}
        {...amountKeypad.inputProps}
      />
      {amountInputDisabled ? (
        <Stack position="absolute" w="100%" h="100%" zIndex={1} />
      ) : null}
    </Stack>
  );

  return (
    <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
      <Stack position="relative">
        <YStack gap="$2">
          {amountKeypad.renderAmountBox(amountBox)}
          {showInlineCheckAmountError ||
          showInlineBalanceError ||
          showInlinePrecisionError ? (
            <SizableText
              testID="earn-inline-amount-error"
              px="$3.5"
              size="$bodyMd"
              color="$textCritical"
            >
              {amountErrorText}
            </SizableText>
          ) : null}
          {collapsesDepositLine ? <ClosingDepositLine /> : null}
          {isPendleLikeLayout && showReceiveInput ? (
            <HeightTransition duration={200} skipInitialAnimation>
              <YStack pt="$2">
                {amountErrorText ? (
                  <SizableText
                    testID="earn-amount-error"
                    px="$3.5"
                    size="$bodyMd"
                    color="$textCritical"
                  >
                    {amountErrorText}
                  </SizableText>
                ) : (
                  <StakingAmountResultLine
                    testID="earn-pendle-receive-amount"
                    label={intl.formatMessage({
                      id: ETranslations.swap_review_you_receive,
                    })}
                    value={receiveLine}
                    isPlaceholder={!hasReceiveFigure}
                    loading={isSummaryUpdating || isEmptiedHolding}
                  />
                )}
              </YStack>
            </HeightTransition>
          ) : (
            <ManagePageV2ReceiveInput
              receive={
                isPreparationQuoteDeferred
                  ? undefined
                  : transactionConfirmation?.receive
              }
              config={effectiveReceiveInputConfig}
              fiatSymbol={currencySymbol}
              payFiatValue={currentValue}
              loading={quoteLoading}
            />
          )}
        </YStack>
        {showReceiveInput && !isPendleLikeLayout ? (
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
      <NoticeGroup>
        {currentHandoffCheckFailure ? (
          <Notice
            type="critical"
            announce
            title={currentHandoffCheckFailure.message}
            action={{
              primary: intl.formatMessage({ id: ETranslations.global_retry }),
              onPrimaryPress: retryHandoffCheck,
            }}
          />
        ) : null}
        {!currentHandoffCheckFailure &&
        (isAmountPrecisionInvalid || isCheckAmountMessageError) &&
        !showInlinePrecisionError &&
        !showInlineCheckAmountError &&
        !isDuplicateBalanceCheckError &&
        // The line under the box says the balance is short; the server's
        // word on the same amount ("Deposit balance insufficient") would
        // say it twice
        !(showInlineBalanceError && !isAmountPrecisionInvalid) &&
        !(isPendleLikeLayout && showReceiveInput) ? (
          <Notice
            type="critical"
            announce
            title={precisionErrorText ?? checkAmountMessage}
          />
        ) : null}
        {checkAmountAlerts.map((alert, index) => (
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
        ))}
      </NoticeGroup>

      {protocolSwitchConfig ? (
        <ProtocolSwitcher
          tokenSymbol={actionSymbol}
          accountId={accountId}
          fallbackProviderName={providerName}
          fallbackProviderLogoUri={providerLogo}
          fallbackAprText={apyDetail?.description?.text}
          protocolSwitchConfig={protocolSwitchConfig}
          disabled={approving || submitting || Boolean(activeDepositTask)}
        />
      ) : (
        offerSwitch
      )}

      {stakePresentation.transactionLayout !== 'market' ? (
        <>
          {ongoingValidator ? (
            <EarnValidatorSelect
              field={ongoingValidator}
              value={selectedValidator}
              onChange={setSelectedValidator}
              disabled={amountInputDisabled}
            />
          ) : null}
          {isCompact ? (
            <EarnFormSummaryPart part="result">
              {formSummary}
            </EarnFormSummaryPart>
          ) : (
            formSummary
          )}
          {stakePresentation.feeInput === 'utxo' &&
          estimateFeeUTXO &&
          isPositiveAmount ? (
            <BtcFeeRateInput
              estimateFeeUTXO={estimateFeeUTXO}
              onFeeRateChange={onFeeRateChange}
            />
          ) : null}
        </>
      ) : null}
      {stakePresentation.transactionLayout === 'market' &&
      shouldShowSummaryCard &&
      (!protocolSwitchConfig || summaryCardHasBodyContent) ? (
        <YStack
          p="$3.5"
          // Its rule takes its own width off the sides, so the rows inside
          // stand on the form's line: the amount box's 14 px inset
          px={14 - StyleSheet.hairlineWidth}
          // The larger top padding exists to breathe above the summary heading
          // (est. rewards / APY / validator). When the card only holds the
          // trade-or-buy row (trending entry), keep the padding symmetric.
          pt={
            (showApyHeader && apyDetail && !protocolSwitchConfig) ||
            summaryContent ||
            summaryLoadingContent ||
            ongoingValidator
              ? '$5'
              : '$3.5'
          }
          borderRadius="$3"
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
        >
          {showApyHeader && apyDetail && !protocolSwitchConfig ? (
            <XStack gap="$1" ai="center" mb="$3.5">
              <EarnText
                text={apyDetail.description}
                size="$headingLg"
                color="$textSuccess"
              />
              <EarnActionIcon
                title={apyDetail.title.text}
                actionIcon={apyDetail.button}
              />
            </XStack>
          ) : null}
          <HeightTransition>
            {summaryContent || summaryLoadingContent ? (
              <>
                {summaryContent}
                {summaryLoadingContent}
                <Divider my="$5" />
              </>
            ) : null}
          </HeightTransition>
          <YStack gap="$5">
            {ongoingValidator ? (
              <EarnValidatorSelect
                field={ongoingValidator}
                value={selectedValidator}
                onChange={setSelectedValidator}
                disabled={amountInputDisabled}
              />
            ) : null}
            {showPendleTransactionSection && !protocolSwitchConfig ? (
              <Accordion
                overflow="hidden"
                width="100%"
                type="single"
                collapsible
                defaultValue=""
              >
                <Accordion.Item value="staking-accordion-content">
                  <Accordion.Trigger
                    unstyled
                    flexDirection="row"
                    alignItems="center"
                    alignSelf="flex-start"
                    px="$1"
                    mx="$-1"
                    width="100%"
                    justifyContent="space-between"
                    borderWidth={0}
                    bg="$transparent"
                    userSelect="none"
                    borderRadius="$1"
                    cursor={
                      isAccordionTriggerDisabled ? 'not-allowed' : 'pointer'
                    }
                    disabled={isAccordionTriggerDisabled}
                  >
                    {({ open }: { open: boolean }) => (
                      <>
                        {isPendleLikeLayout ? (
                          <PendleAccordionTriggerContent
                            open={open}
                            triggerText={transactionDetailsTriggerText?.text}
                            isDisabled={isAccordionTriggerDisabled}
                          />
                        ) : (
                          <>
                            <XStack gap="$1.5" alignItems="center">
                              <Image
                                width="$5"
                                height="$5"
                                src={providerLogo}
                                borderRadius="$2"
                              />
                              <SizableText size="$bodyMd">
                                {getEarnProviderDisplayName(providerName || '')}
                              </SizableText>
                            </XStack>
                            <YStack
                              transition="quick"
                              animateOnly={ANIMATE_ONLY_TRANSFORM}
                              rotate={
                                open && !isAccordionTriggerDisabled
                                  ? '180deg'
                                  : '0deg'
                              }
                              left="$2"
                            >
                              <Icon
                                name="ChevronDownSmallOutline"
                                color={
                                  isAccordionTriggerDisabled
                                    ? '$iconDisabled'
                                    : '$iconSubdued'
                                }
                                size="$5"
                              />
                            </YStack>
                          </>
                        )}
                      </>
                    )}
                  </Accordion.Trigger>
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                      px={0}
                      pb={0}
                      pt="$3.5"
                      gap="$2.5"
                    >
                      {accordionContent}
                      {Number(amountValue) > 0 &&
                      !isPendleLikeLayout &&
                      estimateFeeResp ? (
                        <EstimateNetworkFee
                          isVisible
                          estimateFeeResp={estimateFeeResp}
                          value={feeStandIn}
                          isSponsored={feeRowState === 'sponsored'}
                          onPress={() => {
                            showEstimateGasAlert({
                              daysConsumed: daysSpent,
                              estFiatValue: estimateFeeResp.feeFiatValue,
                            });
                          }}
                        />
                      ) : null}
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>
              </Accordion>
            ) : null}
            {shouldShowPlatformBonus ? null : tradeOrBuyContent}
          </YStack>
        </YStack>
      ) : null}
      {platformBonusContent}
      {preparationPolicy && useApprove && allowanceError ? (
        <Notice
          type="critical"
          title={intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          })}
          action={{
            primary: intl.formatMessage({ id: ETranslations.global_retry }),
            onPrimaryPress: retryAllowance,
          }}
        />
      ) : null}
      {depositRecording?.status === 'remoteUnknown' ? (
        <Notice
          type="warning"
          announce
          title={intl.formatMessage({ id: ETranslations.global_sync_error })}
          description={intl.formatMessage({
            id: ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
          })}
        />
      ) : null}
      {stakePresentation.transactionLayout !== 'market' &&
      isCompact &&
      !hidesDetailsForKeyboard ? (
        <EarnFormSummaryPart part="details">{formSummary}</EarnFormSummaryPart>
      ) : null}
      {beforeFooter}
      {isInModalContext ? (
        <EarnFormFooter
          isInModalContext
          secondaryAction={footSecondaryAction}
          extraContent={
            footFeeRow || showsWaysRow ? (
              <YStack>
                {footFeeRow ? (
                  // In line with the rows over it and the words in the amount
                  // box (their 14 px inset), as every Earn form's fee row
                  <EarnFormFold shows={showsFootFee}>
                    <YStack px={footRowInset}>{footFeeRow}</YStack>
                  </EarnFormFold>
                ) : null}
                {showsWaysRow ? (
                  <EarnWaysRow
                    ways={ways}
                    pt={footFeeRow && showsFootFee ? '$4' : undefined}
                    pb={isActionInline ? '$3' : undefined}
                    px={footRowInset === '$3.5' ? undefined : '$5'}
                  />
                ) : null}
              </YStack>
            ) : undefined
          }
          // While the ways have the button it runs a way, not these steps
          progress={isShowStakeProgress && !waysButton ? stakeProgress : null}
          confirmText={confirmText}
          confirmButtonProps={confirmButtonProps}
          keypad={amountKeypad.keypad}
          keypadRaised={amountKeypad.keypadRaised}
        />
      ) : (
        <>
          <EarnFormFooter
            isInModalContext={false}
            secondaryAction={footSecondaryAction}
            extraContent={pageFootRows}
            confirmText={confirmText}
            confirmButtonProps={confirmButtonProps}
          />
          {platformEnv.isNative &&
          !platformEnv.isNativeIOSPhone &&
          showStandaloneKeyboardFooter ? (
            <Page.Footer>
              <PercentageStageOnKeyboard
                isAmountFocused={isAmountFocused && !amountInputDisabled}
                onSelectPercentageStage={
                  amountInputDisabled ? undefined : onSelectPercentageStage
                }
              />
            </Page.Footer>
          ) : null}
        </>
      )}
    </StakingFormWrapper>
  );
}
