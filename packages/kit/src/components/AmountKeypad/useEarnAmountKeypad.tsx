import { useCallback, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { Stack } from '@onekeyhq/components';
import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import { AmountRejectShake } from '@onekeyhq/kit/src/components/AmountKeypad';

import { EarnAmountKeypad } from './EarnAmountKeypad';
import { useAmountKeypadRaise } from './useAmountKeypadRaise';

/**
 * An Earn or Borrow form's amount typed on the in-app keypad, which comes up
 * over the form's steps and button only while the amount is being typed
 * (OK-70031). Each part of the form takes its share: the StakingAmountInput
 * inputProps, with renderAmountBox around it, the StakingFormWrapper
 * onFormTouchStart, the EarnFormFooter keypad and keypadRaised.
 *
 * onChange has to answer false to an amount it refuses, or the caret moves on
 * without it
 */
export function useEarnAmountKeypad({
  isInAppKeypad,
  ...keypadProps
}: Omit<ComponentProps<typeof EarnAmountKeypad>, 'editor' | 'onReject'> & {
  // Without it the form keeps the system keyboard: off native, and where its
  // button stands inline
  isInAppKeypad: boolean | undefined;
}) {
  const { value, maxDecimals, disabled = false } = keypadProps;
  const editor = useAmountEditor(value);
  const {
    keypadRaised,
    onKeypadFocusChange,
    markAmountTouch,
    onFormTouchStart,
  } = useAmountKeypadRaise({ blurAmount: editor.blur, isLocked: disabled });
  // Bumped to shake the amount when the keypad refuses a key
  const [rejectTick, setRejectTick] = useState(0);
  const handleReject = useCallback(() => {
    setRejectTick((tick) => tick + 1);
  }, []);

  return {
    keypadRaised,
    // Puts the keypad away
    blurAmount: editor.blur,
    onFormTouchStart,
    inputProps: isInAppKeypad
      ? {
          inAppKeypad: true,
          keypad: { editor, maxDecimals },
          onKeypadFocusChange,
        }
      : undefined,
    renderAmountBox: (amountBox: ReactNode) =>
      isInAppKeypad ? (
        <AmountRejectShake trigger={rejectTick}>
          <Stack onTouchStart={markAmountTouch}>{amountBox}</Stack>
        </AmountRejectShake>
      ) : (
        amountBox
      ),
    keypad: isInAppKeypad ? (
      <EarnAmountKeypad
        {...keypadProps}
        editor={editor}
        onReject={handleReject}
      />
    ) : undefined,
  };
}

export type IEarnAmountKeypad = ReturnType<typeof useEarnAmountKeypad>;
