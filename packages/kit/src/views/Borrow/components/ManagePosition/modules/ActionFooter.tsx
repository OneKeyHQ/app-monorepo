import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { Keyboard } from 'react-native';

import { Stack } from '@onekeyhq/components';
import { PercentageStageOnKeyboard } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import { useEarnDesktopHomeCopy } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy';
import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
} from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import { EstimateNetworkFee } from '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee';
import {
  EStakeProgressStep,
  StakeProgress,
} from '@onekeyhq/kit/src/views/Staking/components/StakeProgress';
import {
  EarnFormCompactContext,
  EarnFormRow,
  EarnFormSwitchingContext,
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
import { useManagePositionContext } from '../ManagePositionContext';

import { EarnAddFunds } from './EarnAddFunds';
import { EarnExternalFundsGate } from './EarnExternalFundsGate';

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
  const formActionPlacement = useContext(EarnFormActionPlacementContext);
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
  } = state;

  const {
    checkAmountLoading,
    estimateFeeResp,
    isCheckAmountMessageError,
    checkAmountResult,
    riskOfLiquidationAlert,
    transactionConfirmationLoading,
  } = actionResult;

  const { onSubmit, onSelectPercentageStage, setSubmitting } = actions;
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
  const isUnconfirmedDesktopCheck = Boolean(
    platformEnv.isDesktop && !checkAmountLoading && checkAmountResult !== true,
  );

  // Disable state
  // Borrow action doesn't check isInsufficientBalance because it's borrowing from protocol
  const isButtonDisabled = useMemo(() => {
    const baseDisabled =
      isDisabled ||
      isAmountInvalid ||
      BigNumber(amountValue).isLessThanOrEqualTo(0) ||
      isCheckAmountMessageError ||
      checkAmountResult === false ||
      isUnconfirmedDesktopCheck ||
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
    isUnconfirmedDesktopCheck,
  ]);

  const confirmBorrowLiquidationRisk = useCallback(async () => {
    if (action !== 'borrow' || !riskOfLiquidationAlert) {
      return true;
    }

    return showLiquidationRiskDialog(intl);
  }, [action, intl, riskOfLiquidationAlert]);

  // Handle submit with liquidation risk check for borrow
  const handleSubmit = useCallback(async () => {
    try {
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
    confirmBorrowLiquidationRisk,
    ensureReadyToSubmit,
    onSubmit,
    setSubmitting,
  ]);

  const isSwitchingOffer = useContext(EarnFormSwitchingContext);
  const handleConfirm = useCallback(async () => {
    if (ownerCapability && !ownerCapability.isCurrent()) return;
    if (isUnconfirmedDesktopCheck) return;
    // Picked another protocol a moment ago: this form is the one being left
    if (isSwitchingOffer) {
      return;
    }
    if (keepsLookWhileChecking && checkAmountLoading) {
      setWaitingCheckIntent({ intent: checkIntent, owner: ownerCapability });
      return;
    }
    if (shouldApprove) {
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
    confirmBorrowLiquidationRisk,
    handleSubmit,
    isSwitchingOffer,
    isUnconfirmedDesktopCheck,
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
    if (checkAmountResult === true && !isButtonDisabled && !isBusy) {
      void handleConfirm();
    }
  }, [
    checkAmountLoading,
    checkAmountResult,
    handleConfirm,
    isBusy,
    isButtonDisabled,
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
      autoSubmitIntentRef.current.intent !== checkIntent ||
      isSwitchingOffer
    ) {
      autoSubmittedKeyRef.current = autoSubmitKey;
      onAutoSubmit?.();
      return;
    }
    if (
      checkAmountLoading ||
      checkAmountResult !== true ||
      isButtonDisabled ||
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
    isButtonDisabled,
    isConfirmLoading,
    isAutoSubmitCurrent,
    isSwitchingOffer,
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
  const confirmText = shouldApprove
    ? earnCopy.approveAnd(businessActionLabel)
    : businessActionLabel;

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

  const amount = new BigNumber(amountValue);
  const balance = new BigNumber(state.balance);
  const amountDecimals = amount.decimalPlaces();
  const isExternal = Boolean(
    platformEnv.isDesktop &&
    accountUtils.isExternalAccount({ accountId: state.accountId }),
  );
  const canFundAction =
    (action === 'supply' && isEarnForm) ||
    (action === 'repay' && amount.lte(state.debtBalance ?? ''));
  const canCheckExternalFunds = Boolean(
    isExternal &&
    canFundAction &&
    isInModalContext &&
    !isDisabled &&
    !isAmountInvalid &&
    !isBusy &&
    !approving &&
    !approvalProgressStarted &&
    !isSwitchingOffer &&
    amount.isFinite() &&
    amount.isPositive() &&
    (state.decimals === undefined ||
      (amountDecimals !== null && amountDecimals <= state.decimals)) &&
    state.token?.symbol,
  );
  const canAddFunds = Boolean(
    !isExternal &&
    platformEnv.isDesktop &&
    canFundAction &&
    isInModalContext &&
    isInsufficientBalance &&
    !isDisabled &&
    !isAmountInvalid &&
    !isBusy &&
    !approving &&
    !approvalProgressStarted &&
    !isSwitchingOffer &&
    amount.isFinite() &&
    amount.isPositive() &&
    balance.isFinite() &&
    !balance.isNegative() &&
    amount.gt(balance) &&
    state.tokenInfo?.balanceVerified &&
    state.tokenInfo.accountId === state.accountId &&
    state.tokenInfo.networkId === state.networkId &&
    balance.eq(state.tokenInfo.balanceParsed) &&
    (state.decimals === undefined ||
      (amountDecimals !== null && amountDecimals <= state.decimals)) &&
    state.token?.symbol,
  );

  if (canAddFunds && state.token) {
    return (
      <>
        {beforeFooter ?? state.beforeFooter}
        <EarnAddFunds
          accountId={state.accountId}
          networkId={state.networkId}
          token={state.token}
          shortfall={amount.minus(balance).toFixed()}
          ownerCapability={ownerCapability}
        />
      </>
    );
  }

  const normalFooter = (
    <>
      {/* As every Earn form's: one button the form's full width, in the
          modal's footer or under the form, the steps above it */}
      <EarnFormFooter
        isInModalContext={Boolean(isInModalContext)}
        extraContent={
          platformEnv.isDesktop &&
          isEarnForm &&
          action === 'supply' &&
          typeof formActionPlacement === 'number' ? (
            <Stack pl={36} pr="$8" testID="earn-offer-network-fee">
              {estimateFeeResp && Number(estimateFeeResp.feeFiatValue) > 0 ? (
                <EstimateNetworkFee
                  isVisible
                  estimateFeeResp={estimateFeeResp}
                />
              ) : (
                <EarnFormRow
                  label={intl.formatMessage({
                    id: ETranslations.global_est_network_fee,
                  })}
                />
              )}
            </Stack>
          ) : undefined
        }
        progress={progressContent}
        confirmText={confirmText}
        confirmButtonProps={{
          testID: BorrowTestIDs.actionConfirmBtn,
          onPress: handleManualConfirm,
          loading: isConfirmLoading,
          disabled: isButtonDisabled,
        }}
        keyboardStage={
          platformEnv.isNativeIOSPhone ? null : (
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

  return (
    <>
      {beforeFooter ?? state.beforeFooter}
      {canCheckExternalFunds && state.token ? (
        <EarnExternalFundsGate
          action={action === 'repay' ? 'repay' : 'supply'}
          accountId={state.accountId}
          networkId={state.networkId}
          provider={state.providerName}
          marketAddress={state.borrowMarketAddress}
          reserveAddress={state.borrowReserveAddress}
          token={state.token}
          amount={amountValue}
          formBalance={state.balance}
          ownerCapability={ownerCapability}
        >
          {normalFooter}
        </EarnExternalFundsGate>
      ) : (
        normalFooter
      )}
    </>
  );
}
