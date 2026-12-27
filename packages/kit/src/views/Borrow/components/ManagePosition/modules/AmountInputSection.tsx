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
import { getCheckAmountAlertProps } from '@onekeyhq/kit/src/components/EarnAlertContent';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { formatEarnWayAmount } from '@onekeyhq/kit/src/views/Earn/components/EarnWaysRow';
import { useIsEarnDesktopDesign } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import {
  StakingAmountInput,
  useEarnAmountBoxCarry,
} from '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput';
import { ETranslations } from '@onekeyhq/shared/src/locale';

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
}: IAmountInputSectionProps) {
  const { state, actions, actionResult, approval, amountKeypad } =
    useManagePositionContext();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { handleOpenWebSite } = useBrowserAction().current;
  const isDesktopDesign = useIsEarnDesktopDesign();

  const {
    action,
    actionLabel: actionLabelProp,
    amountValue,
    balance,
    maxBalance,
    debtBalance,
    token,
    isDisabled,
    isInsufficientBalance,
    currentValue,
    currencySymbol,
    tokenSelectorTriggerProps,
    isEarnForm,
    amountBoxBottom,
    amountBoxTestID,
    onRefreshBalance,
  } = state;

  const { checkAmountMessage, checkAmountAlerts, isCheckAmountMessageError } =
    actionResult;

  const {
    onChangeAmountValue,
    onMax,
    onSelectPercentageStage,
    onBlurAmountValue,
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

  // Input props
  const inputProps = useMemo(
    () => ({
      placeholder: '0',
      autoFocus: !amountInputDisabled,
    }),
    [amountInputDisabled],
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

  // Value props. The Earn forms, and every form in the desktop design, show
  // "$0.00" before an amount, as Swap does
  const valueProps = useMemo(
    () => ({
      value: currentValue,
      currency:
        currentValue || isEarnForm || isDesktopDesign
          ? currencySymbol
          : undefined,
    }),
    [currentValue, currencySymbol, isDesktopDesign, isEarnForm],
  );

  // On the desktop a supply, and a repay up to the debt, says how much the
  // wallet is short of; the button tops it up
  const amount = new BigNumber(amountValue);
  const spendsWallet =
    isDesktopDesign && (action === 'supply' || action === 'repay');
  const isShort = Boolean(
    spendsWallet &&
    isInsufficientBalance &&
    (action === 'supply' || amount.lte(debtBalance ?? '')),
  );
  // The Earn forms say what is wrong with the amount in one red line under
  // the box: how much is missing, the server's check, else more than the
  // balance
  const hasErrorLine = isEarnForm || spendsWallet;
  let amountErrorText: string | undefined;
  if (hasErrorLine && amount.gt(0)) {
    if (isShort && token) {
      amountErrorText = intl.formatMessage(
        { id: ETranslations.defi_emode_amount_short__desc },
        { short: formatEarnWayAmount(amount.minus(balance), token) },
      );
    } else if (isEarnForm && isCheckAmountMessageError) {
      amountErrorText = checkAmountMessage;
    } else if (isEarnForm && isInsufficientBalance) {
      amountErrorText = intl.formatMessage({
        id: ETranslations.earn_insufficient_balance,
      });
    }
  }

  // A warning that says what the red line already says (the server's own
  // check of the balance) would say it twice, and push the form down as it
  // comes in a moment later. Anything else the server says still shows
  const saidTexts = amountErrorText
    ? [
        amountErrorText,
        ...(isShort
          ? [
              intl.formatMessage({
                id: ETranslations.earn_insufficient_balance,
              }),
            ]
          : []),
      ].map((text) => text.trim().toLowerCase())
    : [];
  const isSaid = (text: string | undefined) =>
    saidTexts.includes((text ?? '').trim().toLowerCase());
  const shownAlerts = checkAmountAlerts.filter(
    (alert) =>
      ![alert.title?.text, alert.text?.text, alert.description?.text].some(
        isSaid,
      ),
  );

  // Max amount text
  const maxAmountText = useMemo(
    () => intl.formatMessage({ id: ETranslations.global_max }),
    [intl],
  );

  const amountBox = amountKeypad.renderAmountBox(
    <Stack position="relative" opacity={amountInputDisabled ? 0.7 : 1}>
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
        onSelectPercentageStage={handleSelectPercentageStage}
        bottomContent={amountBoxBottom}
        boxTestID={amountBoxTestID}
        onRefreshBalance={onRefreshBalance}
        {...amountKeypad.inputProps}
      />
      {showOverlayMask ? (
        <Stack position="absolute" w="100%" h="100%" zIndex={1} />
      ) : null}
    </Stack>,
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
      {hasErrorLine ? (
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
      {hasErrorLine && afterInput ? (
        <YStack mt="$-4">{amountErrorLine}</YStack>
      ) : null}

      <NoticeGroup>
        {isCheckAmountMessageError && !isSaid(checkAmountMessage) ? (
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
