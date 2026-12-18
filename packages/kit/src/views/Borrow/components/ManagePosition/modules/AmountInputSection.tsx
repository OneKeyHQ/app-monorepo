import { useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  HeightTransition,
  Notice,
  NoticeGroup,
  SizableText,
  Stack,
  YStack,
} from '@onekeyhq/components';
import { AmountRejectShake } from '@onekeyhq/kit/src/components/AmountKeypad';
import { getCheckAmountAlertProps } from '@onekeyhq/kit/src/components/EarnAlertContent';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { useIsEarnActionInline } from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import {
  StakingAmountInput,
  useEarnAmountBoxCarry,
} from '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useManagePositionContext } from '../ManagePositionContext';

import type { IAmountInputSectionProps, IBorrowActionType } from '../types';

const ACTION_LABEL_MAP: Record<IBorrowActionType, ETranslations> = {
  supply: ETranslations.defi_supply,
  withdraw: ETranslations.global_withdraw,
  borrow: ETranslations.global_borrow,
  repay: ETranslations.defi_repay,
};

export function AmountInputSection({
  title,
  afterInput,
  onAmountFocusChange,
}: IAmountInputSectionProps) {
  const { state, actions, actionResult, approval } = useManagePositionContext();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { handleOpenWebSite } = useBrowserAction().current;

  const {
    action,
    actionLabel: actionLabelProp,
    amountValue,
    balance,
    maxBalance,
    isDisabled,
    isInsufficientBalance,
    currentValue,
    currencySymbol,
    tokenSelectorTriggerProps,
    isEarnForm,
    amountBoxBottom,
    amountBoxTestID,
    onRefreshBalance,
    isInModalContext,
    amountInputEditor,
    amountRejectTick = 0,
  } = state;

  const { checkAmountMessage, checkAmountAlerts, isCheckAmountMessageError } =
    actionResult;

  const {
    onChangeAmountValue,
    onMax,
    onSelectPercentageStage,
    onBlurAmountValue,
    onKeypadFocusChange,
    markAmountTouch,
  } = actions;

  // Action label
  const actionLabel = useMemo(
    () =>
      title ??
      actionLabelProp ??
      intl.formatMessage({ id: ACTION_LABEL_MAP[action] }),
    [title, actionLabelProp, action, intl],
  );

  const amountInputDisabled = isDisabled || approval.isFormInteractionLocked;
  // As the Earn forms' (UniversalStake): on native the modal's form types its
  // amount on the in-app keypad in its footer (ActionFooter), not the system
  // keyboard; a form whose button stands inline keeps the system keyboard
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const isInAppKeypad = platformEnv.isNative && !isActionInline;
  // The Earn window keeps what a supply's box shows for the next protocol's
  // loading form (QA 054)
  useEarnAmountBoxCarry(
    isEarnForm &&
      action === 'supply' &&
      !isDisabled &&
      tokenSelectorTriggerProps?.selectedTokenSymbol
      ? {
          title: actionLabel,
          tokenSymbol: tokenSelectorTriggerProps.selectedTokenSymbol,
          tokenImageUri: tokenSelectorTriggerProps.selectedTokenImageUri,
          networkImageUri: tokenSelectorTriggerProps.selectedNetworkImageUri,
          hasTokenPicker: Boolean(
            tokenSelectorTriggerProps.onPress ||
            tokenSelectorTriggerProps.popover?.content,
          ),
          fiatValue: currentValue,
          currency: currencySymbol,
          balance,
        }
      : undefined,
  );
  const handleSelectPercentageStage = useCallback(
    (stage: number) => {
      if (!approval.isFormInteractionLocked) {
        onSelectPercentageStage(stage);
      }
    },
    [approval.isFormInteractionLocked, onSelectPercentageStage],
  );

  // Borrow action doesn't check isInsufficientBalance for hasError
  // because borrow is borrowing from the protocol, not spending wallet balance
  const hasError = useMemo(() => {
    if (action === 'borrow') {
      return isCheckAmountMessageError;
    }
    return isInsufficientBalance || isCheckAmountMessageError;
  }, [action, isInsufficientBalance, isCheckAmountMessageError]);

  // Only withdraw/repay need the overlay mask when disabled
  const showOverlayMask =
    amountInputDisabled && (action === 'withdraw' || action === 'repay');

  // Input props. With the in-app keypad the form opens with it down, so the
  // rows under the amount are in view; a tap on the amount brings it up
  const inputProps = useMemo(
    () => ({
      placeholder: '0',
      autoFocus: !amountInputDisabled && !isInAppKeypad,
    }),
    [amountInputDisabled, isInAppKeypad],
  );

  // Balance props
  const balanceIconText = useMemo(
    () => intl.formatMessage({ id: ETranslations.global_available }),
    [intl],
  );

  // A supply spends the wallet's own balance, so it keeps the wallet icon
  // while the market's cap is still loading rather than reading "Available"
  // for a moment
  const balanceProps = useMemo(
    () => ({
      value: balance,
      iconText: maxBalance || action === 'supply' ? undefined : balanceIconText,
      onPress: amountInputDisabled ? undefined : onMax,
    }),
    [balance, maxBalance, action, balanceIconText, amountInputDisabled, onMax],
  );

  // Value props. The Earn forms show "$0.00" before an amount, as Swap does
  const valueProps = useMemo(
    () => ({
      value: currentValue,
      currency: currentValue || isEarnForm ? currencySymbol : undefined,
    }),
    [currentValue, currencySymbol, isEarnForm],
  );

  // The Earn forms say what is wrong with the amount in one red line under
  // the box: the server's check, else more than the balance
  let amountErrorText: string | undefined;
  if (isEarnForm && new BigNumber(amountValue).gt(0)) {
    if (isCheckAmountMessageError) {
      amountErrorText = checkAmountMessage;
    } else if (isInsufficientBalance) {
      amountErrorText = intl.formatMessage({
        id: ETranslations.earn_insufficient_balance,
      });
    }
  }

  // A warning that says what the red line already says (the server's own
  // check of the balance) would say it twice, and push the form down as it
  // comes in a moment later
  const lineText = amountErrorText?.trim().toLowerCase();
  const shownAlerts = lineText
    ? checkAmountAlerts.filter(
        (alert) =>
          ![alert.title?.text, alert.text?.text, alert.description?.text].some(
            (text) => text?.trim().toLowerCase() === lineText,
          ),
      )
    : checkAmountAlerts;

  // Max amount text
  const maxAmountText = useMemo(
    () => intl.formatMessage({ id: ETranslations.global_max }),
    [intl],
  );

  const amountField = (
    <Stack
      position="relative"
      opacity={amountInputDisabled ? 0.7 : 1}
      onTouchStart={isInAppKeypad ? markAmountTouch : undefined}
    >
      <StakingAmountInput
        title={actionLabel}
        disabled={amountInputDisabled}
        hasError={hasError}
        value={amountValue}
        onChange={onChangeAmountValue}
        onBlur={onBlurAmountValue}
        tokenSelectorTriggerProps={tokenSelectorTriggerProps}
        inputProps={inputProps}
        balanceProps={balanceProps}
        valueProps={valueProps}
        enableMaxAmount
        maxAmountText={maxAmountText}
        usePercentageKeyboardAccessory
        onAmountFocusChange={onAmountFocusChange}
        onSelectPercentageStage={handleSelectPercentageStage}
        bottomContent={amountBoxBottom}
        boxTestID={amountBoxTestID}
        onRefreshBalance={onRefreshBalance}
        keypad={
          isInAppKeypad && amountInputEditor
            ? { editor: amountInputEditor, maxDecimals: state.decimals ?? 6 }
            : undefined
        }
        inAppKeypad={isInAppKeypad}
        onKeypadFocusChange={isInAppKeypad ? onKeypadFocusChange : undefined}
      />
      {showOverlayMask ? (
        <Stack position="absolute" w="100%" h="100%" zIndex={1} />
      ) : null}
    </Stack>
  );
  const amountBox = isInAppKeypad ? (
    <AmountRejectShake trigger={amountRejectTick}>
      {amountField}
    </AmountRejectShake>
  ) : (
    amountField
  );

  // The line brings its own space, so no line leaves no gap. Its 14 px inset
  // is the amount box's own (StakingAmountInput), so the text lines up
  const amountErrorLine = (
    <HeightTransition duration={200}>
      {amountErrorText ? (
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
  );

  return (
    // With a card under the box, the section spaces as the deposit forms do
    <YStack gap={afterInput ? '$4' : '$3'}>
      {isEarnForm ? (
        <YStack>
          {amountBox}
          {!afterInput ? amountErrorLine : null}
        </YStack>
      ) : (
        amountBox
      )}
      {afterInput}
      {/* Under the protocol row or the offers, so they stay in place as
          the error comes and goes */}
      {isEarnForm && afterInput ? (
        <YStack mt="$-4">{amountErrorLine}</YStack>
      ) : null}

      <NoticeGroup>
        {isCheckAmountMessageError && !isEarnForm ? (
          <Notice type="critical" announce title={checkAmountMessage} />
        ) : null}

        {shownAlerts.map((alert, index) => (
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
    </YStack>
  );
}
