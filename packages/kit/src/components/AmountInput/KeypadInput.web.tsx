import { forwardRef } from 'react';

import { Input } from '@onekeyhq/components';
import type { IInputProps, IInputRef } from '@onekeyhq/components';

import type { IFixedAmountKeypad } from '.';

// These fields only have an in-app keypad on native. Keep its editor out of
// the web entry bundle and pass the ordinary input its original props.
export const KeypadInput = forwardRef<
  IInputRef,
  IInputProps & { keypad?: IFixedAmountKeypad }
>(({ keypad: _keypad, ...props }, ref) => (
  <Input ref={ref} {...props} testID={props.testID} />
));
KeypadInput.displayName = 'KeypadInput';
