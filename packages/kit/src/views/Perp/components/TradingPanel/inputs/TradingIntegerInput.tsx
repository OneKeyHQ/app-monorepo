import { forwardRef, useId } from 'react';

import type { IInputProps, IInputRef } from '@onekeyhq/components';
import { KeypadInput } from '@onekeyhq/kit/src/components/AmountInput/KeypadInput';

import { useTradingKeypadField } from './tradingKeypad';

// Dialog.FormField supplies value/onChange to custom controls. Keep its
// validation and ref so auto-focus still waits for the sheet to open.
export const TradingIntegerInput = forwardRef<
  IInputRef,
  Omit<IInputProps, 'onChange'> & {
    onChange?: (text: string) => void;
  }
>(({ value = '', onChange, onBlur, onFocus, maxLength, ...props }, ref) => {
  const id = useId();
  const keypad = useTradingKeypadField({
    id,
    enabled: !props.disabled,
    value,
    onChange: (text) => onChange?.(text),
    validator: (text) => maxLength === undefined || text.length <= maxLength,
    showDecimal: false,
  });
  return (
    <KeypadInput
      {...props}
      testID={props.testID}
      ref={ref}
      value={value}
      onChangeText={onChange}
      maxLength={maxLength}
      keypad={keypad}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
});
TradingIntegerInput.displayName = 'TradingIntegerInput';
