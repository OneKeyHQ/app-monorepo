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

import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import { buildKeyboardPressProps } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable';
import { isEarnDesktopDesignPlatform } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useReportEarnFormRunning } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFormRunning';
import { useIsEarnActionInline } from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import StakingFormWrapper from '@onekeyhq/kit/src/views/Staking/components/StakingFormWrapper';
import {
  EarnFormCompactContext,
  EarnFormSummaryPart,
} from '@onekeyhq/kit/src/views/Staking/components/UniversalStake/EarnFormSummary';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { getTypedAmountValue } from '@onekeyhq/kit/src/views/Staking/utils/utils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useUniversalBorrowAction } from '../UniversalBorrowAction';

import { buildMorphoDelegationApproveTarget } from './borrowApproval.utils';
import { useAmountInput } from './hooks/useAmountInput';
import { useBorrowApproval } from './hooks/useBorrowApproval';
import { useManagePositionState } from './hooks/useManagePositionState';
import { useTokenSelector } from './hooks/useTokenSelector';
import { ManagePositionContext } from './ManagePositionContext';
import { ActionFooter } from './modules/ActionFooter';
import { AmountInputSection } from './modules/AmountInputSection';
import { InfoDisplaySection } from './modules/InfoDisplaySection';
import { getAnnualSupplyValue } from './utils';

import type {
  IManagePositionActions,
  IManagePositionContextValue,
  IManagePositionProps,
  IManagePositionState,
  ITokenSelectorTriggerProps,
} from './types';
import type { IBorrowWorkflowHandoff } from '../../hooks/borrowConfirmationTask';

export function ManagePosition(props: IManagePositionProps) {
  const intl = useIntl();
  const isCompact = useContext(EarnFormCompactContext);
  const {
    accountId,
    networkId,
    providerName,
    borrowMarketAddress,
    borrowReserveAddress,
    action,
    isDisabled,
    onConfirm,
    onTokenSelect,
    decimals,
    balance,
    maxBalance,
    tokenSymbol,
    tokenImageUri,
    selectableAssets,
    selectableAssetsLoading,
    approveType,
    approveTarget,
    borrowDelegationApproveTarget,
    currentAllowance,
    ownerCapability,
  } = props;

  // State management
  const {
    state: baseState,
    amountValue,
    setAmountValue,
    submitting,
    setSubmitting,
  } = useManagePositionState(props);
  const inputRevisionRef = useRef(0);
  const setSelectorAmountValue = useCallback(
    (value: string) => {
      if (ownerCapability && !ownerCapability.isCurrent()) return;
      inputRevisionRef.current += 1;
      setAmountValue(value);
    },
    [ownerCapability, setAmountValue],
  );

  // Amount input handlers
  const {
    onChangeAmountValue,
    onMax,
    onSelectPercentageStage,
    onBlurAmountValue,
  } = useAmountInput({
    action,
    decimals,
    balance,
    maxBalance,
    amountValue,
    setAmountValue,
  });

  // Token selector
  const { selectorMode, handleOpenTokenSelector, tokenSelectorTriggerProps } =
    useTokenSelector({
      action,
      accountId,
      networkId,
      providerName,
      borrowMarketAddress,
      borrowReserveAddress,
      tokenSymbol,
      tokenImageUri,
      networkLogoURI: baseState.networkLogoURI,
      selectableAssets,
      selectableAssetsLoading,
      onTokenSelect,
      setAmountValue: setSelectorAmountValue,
    });

  // Action result (validation, transaction confirmation, etc.)
  const actionResult = useUniversalBorrowAction({
    action,
    accountId,
    networkId,
    provider: providerName,
    marketAddress: borrowMarketAddress,
    reserveAddress: borrowReserveAddress,
    amount: amountValue,
    isDisabled,
    withdrawAll: baseState.isWithdrawAll,
    repayAll: baseState.isRepayAll,
  });

  // Clear amount when the transaction reserve scope changes (not as it
  // mounts: a start amount is already in the box)
  const reserveScope = `${action}|${borrowReserveAddress ?? ''}`;
  const reserveScopeRef = useRef(reserveScope);
  useEffect(() => {
    if (reserveScopeRef.current === reserveScope) {
      return;
    }
    reserveScopeRef.current = reserveScope;
    setAmountValue('');
  }, [reserveScope, setAmountValue]);

  // Entered once, as soon as both it and the decimals are in. After the clear
  // above, which also runs on mount (effects run in order). The loading form
  // StakeSection shows first is this same instance, without either
  const {
    initialAmount,
    onAmountChange,
    autoSubmitKey,
    onAutoSubmit,
    isAutoSubmitCurrent: isAutoSubmitCapabilityCurrent,
    preserveSubmittedAmount,
  } = props;
  const isInitialAmountAppliedRef = useRef(false);
  const [isInitialAmountApplied, setIsInitialAmountApplied] = useState(false);
  const consumedAutoSubmitKeyRef = useRef<number | undefined>(undefined);
  const submitScope = useCommittedEarnScopeGuard(
    JSON.stringify([
      accountId,
      networkId,
      providerName,
      borrowMarketAddress,
      borrowReserveAddress,
      action,
      amountValue,
    ]),
  );
  const consumeAutoSubmit = useCallback(() => {
    if (
      autoSubmitKey === undefined ||
      consumedAutoSubmitKeyRef.current === autoSubmitKey
    ) {
      return;
    }
    consumedAutoSubmitKeyRef.current = autoSubmitKey;
    onAutoSubmit?.();
  }, [autoSubmitKey, onAutoSubmit]);
  const cancelAutoSubmitForEdit = useCallback(() => {
    if (autoSubmitKey === undefined) return;
    consumeAutoSubmit();
    if (!isInitialAmountAppliedRef.current) {
      isInitialAmountAppliedRef.current = true;
      setIsInitialAmountApplied(true);
    }
  }, [consumeAutoSubmit, autoSubmitKey]);
  const isAutoSubmitCurrent = useCallback(
    () =>
      autoSubmitKey !== undefined &&
      consumedAutoSubmitKeyRef.current !== autoSubmitKey &&
      (!isAutoSubmitCapabilityCurrent || isAutoSubmitCapabilityCurrent()),
    [autoSubmitKey, isAutoSubmitCapabilityCurrent],
  );
  const onUserChangeAmountValue = useCallback(
    (value: string) => {
      inputRevisionRef.current += 1;
      cancelAutoSubmitForEdit();
      return onChangeAmountValue(value);
    },
    [cancelAutoSubmitForEdit, onChangeAmountValue],
  );
  const onUserMax = useCallback(() => {
    inputRevisionRef.current += 1;
    cancelAutoSubmitForEdit();
    onMax();
  }, [cancelAutoSubmitForEdit, onMax]);
  const onUserSelectPercentageStage = useCallback(
    (percent: number) => {
      inputRevisionRef.current += 1;
      cancelAutoSubmitForEdit();
      onSelectPercentageStage(percent);
    },
    [cancelAutoSubmitForEdit, onSelectPercentageStage],
  );
  const onUserBlurAmountValue = useCallback(() => {
    inputRevisionRef.current += 1;
    onBlurAmountValue();
  }, [onBlurAmountValue]);
  // What is typed goes out as it changes; while the start amount is still
  // to come the box is only empty for now
  useEffect(() => {
    if (initialAmount && !isInitialAmountAppliedRef.current) {
      return;
    }
    onAmountChange?.(amountValue);
  }, [amountValue, initialAmount, onAmountChange]);
  useEffect(() => {
    if (
      isInitialAmountAppliedRef.current ||
      !initialAmount ||
      decimals === undefined
    ) {
      return;
    }
    isInitialAmountAppliedRef.current = true;
    onChangeAmountValue(initialAmount);
    setIsInitialAmountApplied(true);
  }, [decimals, initialAmount, onChangeAmountValue]);

  // Read as the submit runs: new figures, a new price or a new handler from
  // the parent must not give submitBorrowAction a new identity, which
  // useBorrowApproval takes for a new request and so drops a running
  // approval (MANAGE-15)
  const submitInputs = useMemo(
    () => ({
      onConfirm,
      intl,
      transactionConfirmation: actionResult.transactionConfirmation,
      transactionConfirmationLoading:
        actionResult.transactionConfirmationLoading,
      price: baseState.price,
      symbol: tokenSymbol ?? baseState.token?.symbol,
      currencySymbol: baseState.currencySymbol,
    }),
    [
      onConfirm,
      intl,
      actionResult.transactionConfirmation,
      actionResult.transactionConfirmationLoading,
      baseState.price,
      tokenSymbol,
      baseState.token?.symbol,
      baseState.currencySymbol,
    ],
  );
  const submitInputsRef = useRef(submitInputs);
  // Committed values only: a render that never commits (one that suspends)
  // must not hand the submit its handler
  useLayoutEffect(() => {
    submitInputsRef.current = submitInputs;
  }, [submitInputs]);

  // Submit handler
  const submitBorrowAction = useCallback(
    async (
      accountAddress?: string,
      workflowHandoff?: IBorrowWorkflowHandoff,
    ) => {
      if (!submitInputsRef.current.onConfirm) return;

      const revision = inputRevisionRef.current;
      const isScopeCurrent = submitScope.capture();
      const isOwnerAndInputCurrent = () =>
        !ownerCapability ||
        (ownerCapability.isCurrent() &&
          isScopeCurrent() &&
          inputRevisionRef.current === revision);

      if (
        ownerCapability &&
        (!isOwnerAndInputCurrent() ||
          !(await ownerCapability.verifyCurrent()) ||
          !isOwnerAndInputCurrent())
      ) {
        return;
      }

      const latest = submitInputsRef.current;
      if (!latest.onConfirm) return;
      const amount = getTypedAmountValue(amountValue);
      const supplied = new BigNumber(amount);
      const apy = new BigNumber(
        latest.transactionConfirmation?.apyDetail?.apy ?? '',
      );
      const receiptOutcome =
        isEarnDesktopDesignPlatform() &&
        props.isEarnForm &&
        action === 'supply' &&
        supplied.isFinite() &&
        supplied.gt(0) &&
        apy.isFinite() &&
        apy.gt(0) &&
        !latest.transactionConfirmationLoading
          ? {
              label: latest.intl.formatMessage({
                id: ETranslations.earn_est_annual_rewards__title,
              }),
              values: [
                getAnnualSupplyValue({
                  amount: supplied,
                  apy,
                  price: latest.price,
                  symbol: latest.symbol,
                  currencySymbol: latest.currencySymbol,
                }),
              ],
              isEarning: true,
            }
          : undefined;
      const started = await latest.onConfirm({
        amount,
        receiptOutcome,
        withdrawAll: baseState.isWithdrawAll,
        repayAll: baseState.isRepayAll,
        accountAddress,
        workflowHandoff,
        isSubmitCurrent: ownerCapability ? isOwnerAndInputCurrent : undefined,
      });

      if (started === false) {
        return;
      }

      if (!preserveSubmittedAmount && isOwnerAndInputCurrent()) {
        setAmountValue('');
      }
    },
    [
      amountValue,
      baseState.isWithdrawAll,
      baseState.isRepayAll,
      action,
      props.isEarnForm,
      setAmountValue,
      ownerCapability,
      submitScope,
      preserveSubmittedAmount,
    ],
  );

  const morphoDelegationApproveTarget = useMemo(
    () =>
      buildMorphoDelegationApproveTarget({
        action,
        accountId,
        networkId,
        provider: providerName,
        marketAddress: borrowMarketAddress,
        reserveAddress: borrowReserveAddress,
        isAllowed: !actionResult.isAuthorizationNeeded,
      }),
    [
      accountId,
      action,
      actionResult.isAuthorizationNeeded,
      borrowMarketAddress,
      borrowReserveAddress,
      networkId,
      providerName,
    ],
  );
  const approval = useBorrowApproval({
    action,
    accountAddress: props.accountAddress,
    ownerCapability,
    providerName,
    amountValue,
    repayAll: baseState.isRepayAll,
    withdrawAll: baseState.isWithdrawAll,
    approveType,
    approveTarget,
    borrowDelegationApproveTarget:
      borrowDelegationApproveTarget ?? morphoDelegationApproveTarget,
    currentAllowance,
    onApprovedSubmit: submitBorrowAction,
    onApprovedTaskSubmit: submitBorrowAction,
  });
  // The Earn window keeps its cards still while the press runs (EARN-09)
  useReportEarnFormRunning(submitting || approval.approving);

  const {
    onTokenSelectorPress,
    payWithTrigger,
    amountBoxBottom,
    amountBoxTestID,
    onRefreshBalance,
  } = props;
  const payWithTriggerOnPress = payWithTrigger?.onPress;
  const payWithTriggerOnKeyDown = payWithTrigger?.onKeyDown;
  const onUserOpenPayWith = useCallback(() => {
    inputRevisionRef.current += 1;
    consumeAutoSubmit();
    (payWithTriggerOnPress ?? onTokenSelectorPress)?.();
  }, [consumeAutoSubmit, onTokenSelectorPress, payWithTriggerOnPress]);
  const onUserOpenTokenSelector = useCallback(() => {
    inputRevisionRef.current += 1;
    consumeAutoSubmit();
    handleOpenTokenSelector();
  }, [consumeAutoSubmit, handleOpenTokenSelector]);
  const onUserPayWithKeyDown = useCallback<
    NonNullable<ITokenSelectorTriggerProps['onKeyDown']>
  >(
    (event) => {
      if (
        event.target === event.currentTarget &&
        (event.key === 'Enter' || event.key === ' ')
      ) {
        inputRevisionRef.current += 1;
        consumeAutoSubmit();
      }
      payWithTriggerOnKeyDown?.(event);
    },
    [consumeAutoSubmit, payWithTriggerOnKeyDown],
  );
  const effectiveTokenSelectorTriggerProps = useMemo(() => {
    if (approval.isFormInteractionLocked) {
      return {
        ...tokenSelectorTriggerProps,
        disabled: true,
        onPress: undefined,
        popover: undefined,
      };
    }
    if (onTokenSelectorPress) {
      return {
        ...tokenSelectorTriggerProps,
        disabled: false,
        popover: undefined,
        // Reachable from the keyboard, as a picker that opens on press
        ...payWithTrigger,
        ...(payWithTriggerOnKeyDown
          ? { onKeyDown: onUserPayWithKeyDown }
          : buildKeyboardPressProps(onUserOpenPayWith)),
        onPress: onUserOpenPayWith,
      };
    }
    if (tokenSelectorTriggerProps.onPress) {
      return {
        ...tokenSelectorTriggerProps,
        onPress: onUserOpenTokenSelector,
      };
    }
    return tokenSelectorTriggerProps;
  }, [
    approval.isFormInteractionLocked,
    onTokenSelectorPress,
    onUserOpenPayWith,
    onUserPayWithKeyDown,
    payWithTriggerOnKeyDown,
    onUserOpenTokenSelector,
    payWithTrigger,
    tokenSelectorTriggerProps,
  ]);

  // As the Earn forms' (UniversalStake): on native the modal's form types its
  // amount on the in-app keypad, not the system keyboard; a form whose button
  // stands inline keeps the system keyboard. The keypad comes up only while
  // the amount is being typed, so the rows under it (the health factor) and
  // the button stay in view until it's tapped (OK-69465). 100% is Max, as the
  // balance's tap
  const isActionInline = useIsEarnActionInline(baseState.isInModalContext);
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad: platformEnv.isNative && !isActionInline,
    testIDPrefix: 'borrow-amount',
    value: amountValue,
    onChange: onUserChangeAmountValue,
    maxDecimals: decimals ?? 6,
    balance,
    onSelectStage: (stage) =>
      stage === 100 ? onUserMax() : onUserSelectPercentageStage(stage),
    tokenSymbol: effectiveTokenSelectorTriggerProps.selectedTokenSymbol,
    disabled:
      Boolean(isDisabled) || approval.isFormInteractionLocked || submitting,
  });

  // Build complete state
  const state: IManagePositionState = useMemo(
    () => ({
      ...baseState,
      amountValue,
      submitting,
      tokenSelectorMode: selectorMode,
      tokenSelectorTriggerProps: effectiveTokenSelectorTriggerProps,
      amountBoxBottom,
      amountBoxTestID,
      onRefreshBalance,
    }),
    [
      baseState,
      amountValue,
      submitting,
      selectorMode,
      effectiveTokenSelectorTriggerProps,
      amountBoxBottom,
      amountBoxTestID,
      onRefreshBalance,
    ],
  );

  // Build actions
  const actions: IManagePositionActions = useMemo(
    () => ({
      setAmountValue,
      setSubmitting,
      onChangeAmountValue: onUserChangeAmountValue,
      onBlurAmountValue: onUserBlurAmountValue,
      onMax: onUserMax,
      onSelectPercentageStage: onUserSelectPercentageStage,
      onTokenSelect,
      handleOpenTokenSelector: onUserOpenTokenSelector,
      onSubmit: submitBorrowAction,
    }),
    [
      setAmountValue,
      setSubmitting,
      onUserChangeAmountValue,
      onUserBlurAmountValue,
      onUserMax,
      onUserSelectPercentageStage,
      onTokenSelect,
      onUserOpenTokenSelector,
      submitBorrowAction,
    ],
  );

  // Build context value
  const contextValue: IManagePositionContextValue = useMemo(
    () => ({
      state,
      actions,
      actionResult,
      approval,
      amountKeypad,
    }),
    [state, actions, actionResult, approval, amountKeypad],
  );

  const splitsSummary = isCompact && Boolean(state.isEarnForm);

  return (
    <ManagePositionContext.Provider value={contextValue}>
      <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
        {/* Desktop amount errors appear above the protocol; phone errors
            stay below it. */}
        <AmountInputSection
          title={props.inputTitle}
          afterInput={props.offerSwitch}
        />
        {/* In a compact window the result stands over the button and the
            rows fold under it, so the button keeps its place */}
        {splitsSummary ? (
          <EarnFormSummaryPart part="result">
            <InfoDisplaySection showSwapOrBridge={props.showSwapOrBridge} />
          </EarnFormSummaryPart>
        ) : (
          <InfoDisplaySection showSwapOrBridge={props.showSwapOrBridge} />
        )}
        <ActionFooter
          autoSubmitKey={props.autoSubmitKey}
          autoSubmitAmount={props.autoSubmitAmount}
          autoSubmitAmountReady={isInitialAmountApplied}
          isAutoSubmitCurrent={isAutoSubmitCurrent}
          ownerCapability={ownerCapability}
          onAutoSubmit={consumeAutoSubmit}
        />
        {splitsSummary ? (
          <EarnFormSummaryPart part="details">
            <InfoDisplaySection showSwapOrBridge={props.showSwapOrBridge} />
          </EarnFormSummaryPart>
        ) : null}
      </StakingFormWrapper>
    </ManagePositionContext.Provider>
  );
}

// Re-export types and context hook for external use
export { useManagePositionContext } from './ManagePositionContext';
export type {
  IManagePositionProps,
  IManagePositionConfirmParams,
  IBorrowActionType,
} from './types';

// Re-export modules for custom composition
export { AmountInputSection } from './modules/AmountInputSection';
export { InfoDisplaySection } from './modules/InfoDisplaySection';
export { ActionFooter } from './modules/ActionFooter';
