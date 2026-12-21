import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Keyboard } from 'react-native';

import { Stack, YStack } from '@onekeyhq/components';
import type { IButtonProps } from '@onekeyhq/components';
import {
  AmountKeypad,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { PercentageStageOnKeyboard } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import {
  EarnFeeShortReason,
  EarnWaysFundingValue,
  EarnWaysRow,
  buildEarnBalanceNeed,
  resolveEarnFeeRowState,
  shouldEstimateEarnFee,
  useEarnFeeShortReason,
  useEarnFeeShortfall,
  useEarnWays,
} from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow';
import { useEarnWaysNeed } from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/useEarnWaysNeed';
import { useIsEarnPhoneSheet } from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { isEarnOwnerGuardedAccount } from '@onekeyhq/kit/src/views/Earn/hooks/earnOwnerGuard';
import { useIsEarnWideDesktop } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import {
  EARN_FOOT_ROW_INSET,
  EarnFormFooter,
  useIsEarnActionInline,
} from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import { EstimateNetworkFee } from '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee';
import { useEarnFeeSponsored } from '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee/useEarnFeeSponsored';
import {
  EStakeProgressStep,
  StakeProgress,
} from '@onekeyhq/kit/src/views/Staking/components/StakeProgress';
import {
  EarnFormCompactContext,
  EarnFormFold,
  EarnFormRow,
} from '@onekeyhq/kit/src/views/Staking/components/UniversalStake/EarnFormSummary';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { BorrowTestIDs } from '../../../testIDs';
import { showLiquidationRiskDialog } from '../../showLiquidationRiskDialog';
import { useExternalFundsBalance } from '../hooks/useExternalFundsBalance';
import { useManagePositionContext } from '../ManagePositionContext';

import type { IActionFooterProps, IBorrowActionType } from '../types';

const ACTION_LABEL_MAP: Record<IBorrowActionType, ETranslations> = {
  supply: ETranslations.defi_supply,
  withdraw: ETranslations.global_withdraw,
  borrow: ETranslations.global_borrow,
  repay: ETranslations.defi_repay,
};

export function ActionFooter({
  isInModalContext: isInModalContextProp,
  beforeFooter,
  isAmountFocused,
  ownerCapability,
  autoSubmitKey,
  autoSubmitAmount,
  autoSubmitAmountReady,
  isAutoSubmitCurrent,
  onAutoSubmit,
}: IActionFooterProps) {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const isCompact = useContext(EarnFormCompactContext);
  const { state, actions, actionResult, approval } = useManagePositionContext();
  const {
    action,
    actionLabel: actionLabelProp,
    amountValue,
    submitting,
    isDisabled,
    isInsufficientBalance,
    isAmountInvalid,
    isInModalContext: isInModalContextState,
    isEarnForm,
    balance,
    decimals,
    tokenSelectorTriggerProps,
    keypadRaised = false,
  } = state;

  const {
    checkAmountLoading,
    estimateFeeResp,
    feePayerAddress,
    isCheckAmountMessageError,
    checkAmountResult,
    riskOfLiquidationAlert,
    transactionConfirmationLoading,
  } = actionResult;

  const {
    onSubmit,
    onSelectPercentageStage,
    setSubmitting,
    onChangeAmountValue,
    onMax,
    onAmountReject,
  } = actions;
  const {
    approving,
    isFormInteractionLocked,
    approvalProgressStarted,
    loadingAllowance,
    shouldApprove,
    ensureReadyToSubmit,
    onApprove,
  } = approval;

  const isInModalContext = isInModalContextProp ?? isInModalContextState;
  // In the Earn forms the button keeps its look while the amount is checked
  // (no spinner, no grey that comes and goes with each keystroke), as the
  // staking forms' does; a press in that moment goes once the check is in
  const keepsLookWhileChecking = Boolean(isEarnForm);
  const checkIntent = useMemo(
    () => ({
      accountId: state.accountId,
      networkId: state.networkId,
      providerName: state.providerName,
      marketAddress: state.borrowMarketAddress,
      reserveAddress: state.borrowReserveAddress,
      action,
      amountValue,
      isWithdrawAll: state.isWithdrawAll,
      isRepayAll: state.isRepayAll,
    }),
    [
      state.accountId,
      state.networkId,
      state.providerName,
      state.borrowMarketAddress,
      state.borrowReserveAddress,
      action,
      amountValue,
      state.isWithdrawAll,
      state.isRepayAll,
    ],
  );
  const [waitingCheckIntent, setWaitingCheckIntent] = useState<{
    intent: object;
    owner: typeof ownerCapability;
  }>();
  const isPressWaitingCheck = Boolean(
    waitingCheckIntent &&
    waitingCheckIntent.intent === checkIntent &&
    (!waitingCheckIntent.owner || waitingCheckIntent.owner.isCurrent()),
  );
  useEffect(() => {
    const invalidate = () => setWaitingCheckIntent(undefined);
    appEventBus.on(EAppEventBusNames.AccountUpdate, invalidate);
    return () => {
      appEventBus.off(EAppEventBusNames.AccountUpdate, invalidate);
    };
  }, []);

  const businessActionLabel = useMemo(
    () =>
      actionLabelProp ?? intl.formatMessage({ id: ACTION_LABEL_MAP[action] }),
    [actionLabelProp, action, intl],
  );

  // In the Earn forms it stays off while this amount's figures are on their
  // way, and turns on as they land; an answer that fails lets it go, as the
  // rows go to dashes
  const isFiguresComing =
    keepsLookWhileChecking && transactionConfirmationLoading;
  // Only the amount check's explicit pass lets the action go
  const isUnconfirmedCheck = !checkAmountLoading && checkAmountResult !== true;

  // Disable state
  // Borrow action doesn't check isInsufficientBalance because it's borrowing from protocol
  const isButtonDisabled = useMemo(() => {
    const baseDisabled =
      isDisabled ||
      isAmountInvalid ||
      BigNumber(amountValue).isLessThanOrEqualTo(0) ||
      isCheckAmountMessageError ||
      checkAmountResult === false ||
      isUnconfirmedCheck ||
      (checkAmountLoading && !keepsLookWhileChecking) ||
      isFiguresComing;

    // Borrow doesn't need to check wallet balance
    if (action === 'borrow') {
      return baseDisabled;
    }

    return baseDisabled || isInsufficientBalance;
  }, [
    action,
    isDisabled,
    isAmountInvalid,
    amountValue,
    isInsufficientBalance,
    isCheckAmountMessageError,
    checkAmountResult,
    checkAmountLoading,
    keepsLookWhileChecking,
    isFiguresComing,
    isUnconfirmedCheck,
  ]);

  // What is short, the amount's token or the fee's coin, and the ways to
  // bring it (WAYS-01/02): the desktop design's fee row and ways row; the
  // phone design's ways row (large) once its panel ships. They keep out of a
  // press that runs
  const isDesktopDesign = useIsEarnWideDesktop();
  const isEarnPhoneSheet = useIsEarnPhoneSheet();
  const canUseWays =
    (isDesktopDesign || isEarnPhoneSheet) &&
    !isDisabled &&
    !submitting &&
    !approving &&
    !approvalProgressStarted &&
    !isFormInteractionLocked;
  const amount = new BigNumber(amountValue);
  const amountDecimals = amount.decimalPlaces();
  // Supply and repay spend the wallet's own token, a repay up to the debt
  const spendsWalletToken =
    action === 'supply' ||
    (action === 'repay' && amount.lte(state.debtBalance ?? ''));
  const canFundAmount = Boolean(
    canUseWays &&
    spendsWalletToken &&
    !isAmountInvalid &&
    amount.isFinite() &&
    amount.gt(0) &&
    (state.decimals === undefined ||
      (amountDecimals !== null && amountDecimals <= state.decimals)) &&
    state.token?.symbol,
  );
  const isExternal = isEarnOwnerGuardedAccount(state.accountId);
  // What is short counts only from a balance read for this account and
  // network (an external wallet's: while the owner it was read for holds)
  const formBalance = new BigNumber(state.balance);
  const readBalance =
    state.tokenInfo?.balanceVerified &&
    state.tokenInfo.accountId === state.accountId &&
    state.tokenInfo.networkId === state.networkId &&
    formBalance.isFinite() &&
    !formBalance.isNegative() &&
    formBalance.eq(state.tokenInfo.balanceParsed)
      ? state.balance
      : undefined;
  const externalFunds = useExternalFundsBalance({
    enabled: isExternal && canFundAmount,
    accountId: isExternal ? state.accountId : undefined,
    verifiedBalance: readBalance,
    ownerCapability,
  });
  const verifiedBalance = isExternal ? externalFunds.balance : readBalance;
  const balanceNeed = useMemo(
    () =>
      canFundAmount && state.token && verifiedBalance !== undefined
        ? buildEarnBalanceNeed({
            token: state.token,
            networkId: state.networkId,
            accountId: state.accountId,
            walletId: accountUtils.getWalletIdFromAccountId({
              accountId: state.accountId,
            }),
            indexedAccountId: state.tokenInfo?.indexedAccountId,
            amount: amountValue,
            balance: verifiedBalance,
          })
        : undefined,
    [
      amountValue,
      canFundAmount,
      state.accountId,
      state.networkId,
      state.token,
      state.tokenInfo?.indexedAccountId,
      verifiedBalance,
    ],
  );
  // "OneKey Sponsored" in the fee's place when every transaction the press
  // signs is sponsored (WAYS-05)
  const isFeeSponsored = useEarnFeeSponsored({
    accountId: state.accountId,
    networkId: state.networkId,
    sponsor: estimateFeeResp?.sponsor,
    needsApproval: shouldApprove,
  });
  // A borrow draws on the market: only the other actions need the amount in
  // hand before their fee means anything
  const canEstimateFee = shouldEstimateEarnFee({
    amount: amountValue,
    isInsufficientBalance: action !== 'borrow' && isInsufficientBalance,
    isAmountInvalid,
  });
  const feeShortfall = useEarnFeeShortfall({
    accountId: canUseWays ? state.accountId : undefined,
    networkId: canUseWays ? state.networkId : undefined,
    feePayerAddress: canUseWays ? feePayerAddress : undefined,
    feeFiatValue: estimateFeeResp?.feeFiatValue,
    // Supplying or repaying the network's coin spends it besides the fee
    reservedNativeAmount:
      spendsWalletToken && state.token?.isNative ? amountValue : undefined,
    isSponsored: isFeeSponsored,
    enabled: canUseWays && canEstimateFee,
  });
  const feeShortReason = useEarnFeeShortReason(feeShortfall.feeShortfall);
  const wayPick = useEarnWaysNeed({
    balanceNeed,
    feeNeed: feeShortfall.need,
    isFeeShort: feeShortfall.isFeeShort,
  });
  const ways = useEarnWays({
    need: canUseWays ? wayPick.need : undefined,
    purpose: wayPick.purpose,
    refresh:
      wayPick.purpose === 'balance'
        ? state.onRefreshBalance
        : feeShortfall.refresh,
    isCurrent: externalFunds.isCurrent,
    verifyCurrent: externalFunds.verifyCurrent,
    enabled: canUseWays,
  });
  // While the ways have the button it runs the way picked, and says so
  const waysButton = canUseWays && ways.active ? ways.button : undefined;
  // The fee can't be paid: the ways run instead, or nothing
  const isFeeShort = canUseWays && feeShortfall.isFeeShort;
  // What keeps a press that waited (a check, a handoff) from going
  const isConfirmBlocked =
    isButtonDisabled || isFeeShort || Boolean(waysButton);

  const confirmBorrowLiquidationRisk = useCallback(async () => {
    if (action !== 'borrow' || !riskOfLiquidationAlert) {
      return true;
    }

    return showLiquidationRiskDialog(intl);
  }, [action, intl, riskOfLiquidationAlert]);

  const blurAmount = state.amountInputEditor?.blur;
  // Handle submit with liquidation risk check for borrow
  const handleSubmit = useCallback(async () => {
    try {
      blurAmount?.();
      Keyboard.dismiss();

      const confirmed = await confirmBorrowLiquidationRisk();
      if (!confirmed) {
        return;
      }

      setSubmitting(true);
      const readyToSubmit = await ensureReadyToSubmit();
      if (!readyToSubmit) {
        return;
      }
      await onSubmit();
    } finally {
      setSubmitting(false);
    }
  }, [
    blurAmount,
    confirmBorrowLiquidationRisk,
    ensureReadyToSubmit,
    onSubmit,
    setSubmitting,
  ]);

  const handleConfirm = useCallback(async () => {
    if (ownerCapability && !ownerCapability.isCurrent()) return;
    if (isUnconfirmedCheck || isFeeShort) return;
    if (keepsLookWhileChecking && checkAmountLoading) {
      setWaitingCheckIntent({ intent: checkIntent, owner: ownerCapability });
      return;
    }
    if (shouldApprove) {
      blurAmount?.();
      Keyboard.dismiss();
      const confirmed = await confirmBorrowLiquidationRisk();
      if (!confirmed) {
        return;
      }
      await onApprove();
      return;
    }
    await handleSubmit();
  }, [
    checkAmountLoading,
    checkIntent,
    blurAmount,
    confirmBorrowLiquidationRisk,
    handleSubmit,
    isFeeShort,
    isUnconfirmedCheck,
    keepsLookWhileChecking,
    onApprove,
    ownerCapability,
    shouldApprove,
  ]);

  const isBusy = submitting || loadingAllowance || isFormInteractionLocked;
  const isConfirmLoading =
    isBusy ||
    (keepsLookWhileChecking ? isPressWaitingCheck : checkAmountLoading);
  useEffect(() => {
    if (!waitingCheckIntent) {
      return;
    }
    if (!isPressWaitingCheck) {
      setWaitingCheckIntent(undefined);
      return;
    }
    if (checkAmountLoading) {
      return;
    }
    setWaitingCheckIntent(undefined);
    if (checkAmountResult === true && !isConfirmBlocked && !isBusy) {
      void handleConfirm();
    }
  }, [
    checkAmountLoading,
    checkAmountResult,
    handleConfirm,
    isBusy,
    isConfirmBlocked,
    isPressWaitingCheck,
    waitingCheckIntent,
  ]);
  const autoSubmittedKeyRef = useRef<number | undefined>(undefined);
  const autoSubmitIntentRef = useRef<
    { key: number; intent: object } | undefined
  >(undefined);
  useEffect(() => {
    if (
      autoSubmitKey === undefined ||
      autoSubmittedKeyRef.current === autoSubmitKey
    ) {
      return;
    }
    if (isAutoSubmitCurrent && !isAutoSubmitCurrent()) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    if (!autoSubmitAmountReady) return;
    if (
      !autoSubmitIntentRef.current ||
      autoSubmitIntentRef.current.key !== autoSubmitKey
    ) {
      autoSubmitIntentRef.current = { key: autoSubmitKey, intent: checkIntent };
    }
    if (
      !autoSubmitAmount ||
      !new BigNumber(amountValue).eq(autoSubmitAmount) ||
      autoSubmitIntentRef.current.intent !== checkIntent
    ) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    if (
      checkAmountLoading ||
      checkAmountResult !== true ||
      isConfirmBlocked ||
      isConfirmLoading
    )
      return;
    autoSubmittedKeyRef.current = autoSubmitKey;
    onAutoSubmit?.();
    void handleConfirm();
  }, [
    autoSubmitKey,
    autoSubmitAmount,
    autoSubmitAmountReady,
    amountValue,
    checkIntent,
    checkAmountLoading,
    checkAmountResult,
    handleConfirm,
    isConfirmBlocked,
    isConfirmLoading,
    isAutoSubmitCurrent,
    onAutoSubmit,
  ]);

  const handleManualConfirm = useCallback(() => {
    if (
      autoSubmitKey !== undefined &&
      autoSubmittedKeyRef.current !== autoSubmitKey
    ) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
    }
    void handleConfirm();
  }, [autoSubmitKey, handleConfirm, onAutoSubmit]);

  // The press approves, then carries on with the action by itself
  const actionText = shouldApprove
    ? earnCopy.approveAnd(businessActionLabel)
    : businessActionLabel;
  const confirmText = waysButton?.label ?? actionText;

  // The steps show as soon as the button names them ("Approve and
  // Supply"), before the press as well as while it runs. A window that
  // keeps its form short leaves them to the button until the press
  const hasStartedSteps =
    approving ||
    submitting ||
    isFormInteractionLocked ||
    approvalProgressStarted;
  const isShowStakeProgress =
    !!amountValue &&
    (shouldApprove || approvalProgressStarted) &&
    (!isCompact || hasStartedSteps);

  const progressContent = isShowStakeProgress ? (
    <StakeProgress
      currentStep={
        shouldApprove ? EStakeProgressStep.approve : EStakeProgressStep.deposit
      }
      step1LabelId={ETranslations.global_approve}
      step2Label={businessActionLabel}
      isRunning={
        isEarnForm && (approving || submitting || isFormInteractionLocked)
      }
    />
  ) : null;

  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const feeRowState = resolveEarnFeeRowState({
    canEstimate: canEstimateFee,
    feeFiatValue: estimateFeeResp?.feeFiatValue,
    isSponsored: isFeeSponsored,
    isFunding: canUseWays && ways.phase === 'funding' && ways.purpose === 'fee',
    isFeeShort,
  });
  // What stands in for the fee: why it can't be paid, or the way bringing
  // its coin
  let feeStandIn: ReactNode;
  if (feeRowState === 'short') {
    feeStandIn = <EarnFeeShortReason>{feeShortReason}</EarnFeeShortReason>;
  } else if (feeRowState === 'funding') {
    feeStandIn = <EarnWaysFundingValue ways={ways} />;
  }
  const showsFeeValue =
    feeStandIn !== undefined ||
    feeRowState === 'sponsored' ||
    (feeRowState === 'amount' && Number(estimateFeeResp?.feeFiatValue) > 0);
  const showsWaysRow = canUseWays && ways.visible;
  // Every action's fee on the desktop design, over the ways and the button,
  // in line with the rows over it and the words in the amount box: their
  // 14 px inset from the button's edges (D473 had 16; 12-11)
  const feeInset = isActionInline ? '$3.5' : EARN_FOOT_ROW_INSET;
  const hasFeeFigure = showsFeeValue && Boolean(estimateFeeResp);
  // In a window the row is there while it has something to show: before an
  // amount it would be its label over a dash (QA 048, 055). A page's form,
  // its button right under the row, holds the row's place
  const showsFootFee = hasFeeFigure || !isInModalContext;
  const feeRow = isDesktopDesign ? (
    <EarnFormFold shows={showsFootFee}>
      <Stack
        testID="earn-offer-network-fee"
        px={feeInset}
        pb={isActionInline && !showsWaysRow ? '$5' : undefined}
      >
        {hasFeeFigure && estimateFeeResp ? (
          <EstimateNetworkFee
            isVisible
            estimateFeeResp={estimateFeeResp}
            value={feeStandIn}
            isSponsored={feeRowState === 'sponsored'}
          />
        ) : (
          <EarnFormRow
            label={intl.formatMessage({
              id: ETranslations.global_est_network_fee,
            })}
          />
        )}
      </Stack>
    </EarnFormFold>
  ) : null;

  // The steps belong to the action; a way on the button has none
  const waysProgress = waysButton ? null : progressContent;
  const confirmButtonProps: IButtonProps = waysButton
    ? {
        testID: BorrowTestIDs.actionConfirmBtn,
        onPress: () => {
          void ways.run();
        },
        loading: waysButton.loading,
        disabled: waysButton.disabled,
        ...(waysButton.icon ? { icon: waysButton.icon } : null),
      }
    : {
        testID: BorrowTestIDs.actionConfirmBtn,
        onPress: handleManualConfirm,
        loading: isConfirmLoading,
        disabled: isButtonDisabled || isFeeShort,
      };

  // The in-app keypad in the modal's footer on native (the amount box drops
  // its system keyboard to match, AmountInputSection), up only while the
  // amount holds the focus, as Swap's: the rows under the amount stay in view
  // until it's tapped (OK-69465). Down, the slot holds the button; up, the
  // quick amounts until there's an amount, then the button in their place.
  // 100% is Max, as the balance's tap. A way on the button doesn't act on
  // the amount, so it takes the slot from the start
  const isInAppKeypad = platformEnv.isNative && !isActionInline;
  const amountInputDisabled = isDisabled || isFormInteractionLocked;
  const keypadTokenSymbol = tokenSelectorTriggerProps?.selectedTokenSymbol;
  const keypadZone = isInAppKeypad
    ? (actionButton: ReactNode) => (
        <AmountKeypadPanel
          showAction={
            !keypadRaised || Number(amountValue) > 0 || Boolean(waysButton)
          }
          keysLowered={!keypadRaised}
          action={actionButton}
          shortcuts={[25, 50, 100].map((stage) => (
            <AmountKeypadShortcut
              key={stage}
              testID={`borrow-amount-shortcut-${stage}`}
              disabled={
                amountInputDisabled || submitting || !(Number(balance) > 0)
              }
              onPress={() =>
                stage === 100 ? onMax() : onSelectPercentageStage(stage)
              }
            >
              {`${stage}%`}
            </AmountKeypadShortcut>
          ))}
        >
          <AmountKeypad
            editor={state.amountInputEditor}
            testID="borrow-amount-keypad"
            value={amountValue}
            onChange={onChangeAmountValue}
            maxDecimals={decimals ?? 6}
            onReject={onAmountReject}
            // The keys stay on screen while submitting, so they stop with it
            disabled={amountInputDisabled || submitting}
            accessibilityAnnouncement={`${amountValue || '0'} ${
              keypadTokenSymbol ?? ''
            }`}
          />
        </AmountKeypadPanel>
      )
    : undefined;

  return (
    <>
      {beforeFooter ?? state.beforeFooter}
      {/* As every Earn form's: one button the form's full width, in the
          modal's footer or under the form, the steps above it */}
      <EarnFormFooter
        isInModalContext={Boolean(isInModalContext)}
        extraContent={
          feeRow || showsWaysRow ? (
            <YStack>
              {feeRow}
              {showsWaysRow ? (
                <EarnWaysRow
                  ways={ways}
                  pt={feeRow && showsFootFee ? '$4' : undefined}
                  pb={isActionInline ? '$3' : undefined}
                  px={isActionInline ? undefined : '$5'}
                />
              ) : null}
            </YStack>
          ) : undefined
        }
        progress={waysProgress}
        confirmText={confirmText}
        confirmButtonProps={confirmButtonProps}
        keypadZone={keypadZone}
        keyboardStage={
          isInAppKeypad || platformEnv.isNativeIOSPhone ? null : (
            <PercentageStageOnKeyboard
              isAmountFocused={
                Boolean(isAmountFocused) &&
                !isDisabled &&
                !isFormInteractionLocked
              }
              onSelectPercentageStage={
                isFormInteractionLocked ? undefined : onSelectPercentageStage
              }
            />
          )
        }
      />
    </>
  );
}
