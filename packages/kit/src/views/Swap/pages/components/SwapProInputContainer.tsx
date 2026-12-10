import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { InputAccessoryView } from 'react-native';

import {
  Input,
  SizableText,
  Skeleton,
  Stack,
  YStack,
} from '@onekeyhq/components';
import type { IInputRef } from '@onekeyhq/components';
import { AmountRejectShake } from '@onekeyhq/kit/src/components/AmountKeypad';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useSwapFromTokenAmountAtom,
  useSwapProInputAmountAtom,
  useSwapProTradeTypeAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { validateAmountInput } from '@onekeyhq/kit/src/utils/validateAmountInput';
import {
  buildSwapMaxAmountSnapshot,
  getSwapDisplayDecimals,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ESwapProTradeType,
  SwapAmountInputAccessoryViewID,
} from '@onekeyhq/shared/types/swap/types';

import {
  useSwapLimitPriceCheck,
  useSwapProAccount,
  useSwapProInputToken,
  useSwapProToToken,
} from '../../hooks/useSwapPro';
import { useSwapProAmountSlider } from '../../hooks/useSwapProAmountSlider';
import { SwapTestIDs } from '../../testIDs';

import { SwapAmountKeypad } from './SwapAmountKeypad';
import { useSwapAmountKeypadStore } from './SwapAmountKeypadContext';
import { PercentageStageOnKeyboard } from './SwapInputContainer';
import SwapProAmountSlider from './SwapProAmountSlider';

import type { TextInput } from 'react-native';

interface ISwapProInputContainerProps {
  isLoading?: boolean;
  onSelectPercentageStage: (stage: number) => void;
}

const SwapProInputContainer = ({
  isLoading,
  onSelectPercentageStage,
}: ISwapProInputContainerProps) => {
  const intl = useIntl();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const [fromInputAmount, setFromInputAmount] = useSwapFromTokenAmountAtom();
  const [swapProInputAmount, setSwapProInputAmount] =
    useSwapProInputAmountAtom();
  const inputRef = useRef<IInputRef & TextInput>(null);
  const inputToken = useSwapProInputToken();
  const toToken = useSwapProToToken();
  const { result: proAccount } = useSwapProAccount();
  // On phones and tablets (the page provides the keypad's store) a market
  // order's amount is typed on Swap's in-app keypad, up while the amount
  // holds the focus; a limit order keeps the system keyboard, as Swap's
  // Limit does
  const amountKeypadStore = useSwapAmountKeypadStore();
  const keypadApplies =
    Boolean(amountKeypadStore) && swapProTradeType === ESwapProTradeType.MARKET;
  const isRouteFocused = useRouteIsFocused();
  const [amountFocused, setAmountFocused] = useState(false);
  // Bumped when the keypad refuses a key, which shakes the amount
  const [keypadRejectTick, setKeypadRejectTick] = useState(0);
  const handleKeypadReject = useCallback(
    () => setKeypadRejectTick((tick) => tick + 1),
    [],
  );
  const handleInputChange = useCallback(
    (text: string) => {
      if (
        validateAmountInput(
          text,
          getSwapDisplayDecimals(
            inputToken?.decimals,
            inputToken?.balanceMultiplier,
          ),
        )
      ) {
        if (swapProTradeType === ESwapProTradeType.MARKET) {
          setSwapProInputAmount(text);
        } else {
          setFromInputAmount({
            value: text,
            isInput: true,
          });
        }
      }
    },
    [
      inputToken?.balanceMultiplier,
      inputToken?.decimals,
      setFromInputAmount,
      setSwapProInputAmount,
      swapProTradeType,
    ],
  );

  const isFocusedRef = useRef(false);
  const inputValue = useMemo(() => {
    return swapProTradeType === ESwapProTradeType.MARKET
      ? swapProInputAmount
      : fromInputAmount.value;
  }, [swapProTradeType, swapProInputAmount, fromInputAmount.value]);

  const handleMaxAmountChange = useCallback(
    (rawAmount: string) => {
      const accountAddress = proAccount?.addressDetail.address;
      if (
        !inputToken ||
        !('accountAddress' in inputToken) ||
        inputToken.accountAddress !== accountAddress
      )
        return;
      const maxAmountSnapshot = buildSwapMaxAmountSnapshot({
        rawAmount,
        token: inputToken,
        accountId: proAccount?.id,
        accountAddress,
      });
      if (!maxAmountSnapshot) return;
      if (swapProTradeType === ESwapProTradeType.MARKET) {
        setSwapProInputAmount(
          maxAmountSnapshot.displayAmount,
          maxAmountSnapshot,
        );
      } else {
        setFromInputAmount({
          value: maxAmountSnapshot.displayAmount,
          isInput: true,
          maxAmountSnapshot,
        });
      }
    },
    [
      inputToken,
      proAccount,
      setFromInputAmount,
      setSwapProInputAmount,
      swapProTradeType,
    ],
  );

  const {
    sliderValue,
    sliderDisabled,
    onSliderChange,
    onSlideStart,
    onSlideComplete,
  } = useSwapProAmountSlider({
    inputAmount: inputValue,
    onAmountChange: handleInputChange,
    onMaxAmountChange: handleMaxAmountChange,
  });

  // Reset scroll position to show text from the beginning when value changes and input is not focused
  useEffect(() => {
    if (!isFocusedRef.current) {
      inputRef.current?.setSelection?.(0, 0);
    }
  }, [inputValue]);

  const onInputBlur = useCallback(() => {
    isFocusedRef.current = false;
    setAmountFocused(false);
    inputRef.current?.setSelection?.(0, 0);
  }, []);

  const onInputFocus = useCallback(() => {
    isFocusedRef.current = true;
    setAmountFocused(true);
  }, []);

  useSwapLimitPriceCheck(inputToken, toToken);

  const amountBox = (
    <YStack
      onPress={
        platformEnv.isNativeIOSPhone
          ? () => inputRef.current?.focus()
          : undefined
      }
      borderRadius="$2"
      bg="$bgStrong"
      alignItems="center"
      pt="$1.5"
      pb="$0.5"
    >
      {isLoading ? (
        <Skeleton width="$10" height="$4" borderRadius="$full" />
      ) : (
        <SizableText
          size="$bodySm"
          color="$textDisabled"
          textAlign="center"
          numberOfLines={1}
          maxWidth="$40"
        >
          {inputToken?.symbol ?? '-'}
        </SizableText>
      )}
      <Input
        ref={inputRef}
        testID={SwapTestIDs.fromAmountInput}
        size="small"
        textAlign="center"
        containerProps={{
          width: '100%',
          borderWidth: 0,
          bg: '$transparent',
        }}
        keyboardType="decimal-pad"
        value={inputValue}
        onBlur={onInputBlur}
        onFocus={onInputFocus}
        onChangeText={handleInputChange}
        // The caret stays and paste still works; the system keyboard and its
        // quick amounts don't come up
        {...(keypadApplies ? { showSoftInputOnFocus: false } : {})}
        inputAccessoryViewID={
          platformEnv.isNativeIOSPhone && !keypadApplies
            ? SwapAmountInputAccessoryViewID
            : undefined
        }
        placeholder={intl.formatMessage({
          id: ETranslations.dexmarket_details_history_amount,
        })}
      />
    </YStack>
  );

  return (
    // gap $2.5 + the slider's built-in 11px half hit-area ≈ 21px above the
    // track, matching the 11px below it + the $2.5 panel gap to the next
    // group, so the slider sits vertically centered between its neighbors.
    <YStack
      gap="$2.5"
      // Touches on the amount or its slider keep the keypad up
      onTouchStart={
        keypadApplies ? amountKeypadStore?.markPayCardTouch : undefined
      }
    >
      {keypadApplies ? (
        <AmountRejectShake trigger={keypadRejectTick}>
          {amountBox}
        </AmountRejectShake>
      ) : (
        amountBox
      )}
      <SwapProAmountSlider
        value={sliderValue}
        disabled={sliderDisabled}
        onChange={onSliderChange}
        onSlideStart={onSlideStart}
        onSlideComplete={onSlideComplete}
      />
      {keypadApplies && isRouteFocused ? (
        <SwapAmountKeypad
          visible={amountFocused}
          token={inputToken}
          value={inputValue ?? ''}
          onChange={handleInputChange}
          onReject={handleKeypadReject}
          disabled={isLoading}
          stagesDisabled={sliderDisabled}
          onSelectStage={onSelectPercentageStage}
        />
      ) : null}
      {platformEnv.isNativeIOSPhone && !keypadApplies ? (
        // The accessory's page host can overlap the amount card; its keyboard
        // content is hosted separately by React Native.
        <Stack position="absolute" pointerEvents="none">
          <InputAccessoryView nativeID={SwapAmountInputAccessoryViewID}>
            <PercentageStageOnKeyboard
              onSelectPercentageStage={onSelectPercentageStage}
            />
          </InputAccessoryView>
        </Stack>
      ) : null}
    </YStack>
  );
};

export default SwapProInputContainer;
