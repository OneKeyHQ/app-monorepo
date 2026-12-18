import { useCallback, useRef } from 'react';

import { Haptics } from '@onekeyhq/components';
import {
  type IAmountKeypadKey,
  parseKeypadAmount,
} from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import { useAmountEditor } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountEditor';
import type { IAutoSizeExternalInput } from '@onekeyhq/kit/src/views/Send/components/SendAutoSizeAmountInput/AutoSizeInput.types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Simple orders and transfers validate their own precision and order limits.
// Only advance the selection once the form has accepted the edit.
export function usePerpsAmountKeypad(
  value: string,
  accept: (next: string) => boolean,
  enabled: boolean,
) {
  const editor = useAmountEditor(value);
  const { applyKey, reset } = editor;
  const latest = useRef(value);
  latest.current = value;

  const onKeyPress = useCallback(
    (key: IAmountKeypadKey) => {
      if (!enabled) return false;
      const result = applyKey(latest.current, key, { accept });
      if (result.status === 'accepted') latest.current = result.value;
      return result.status !== 'rejected';
    },
    [accept, applyKey, enabled],
  );

  const replace = useCallback(
    (text: string) => {
      if (!enabled) return;
      if (accept(text)) {
        latest.current = text;
        reset();
      }
    },
    [accept, enabled, reset],
  );

  const onExternalInput = useCallback(
    (input: IAutoSizeExternalInput) => {
      if (!enabled) return;
      if (input.type === 'key') {
        onKeyPress(input.key);
        return;
      }
      const pasted = parseKeypadAmount(input.text);
      if (pasted === undefined) Haptics.warning();
      else replace(pasted);
    },
    [enabled, onKeyPress, replace],
  );

  return {
    inputProps: platformEnv.isNative ? { editor, onExternalInput } : undefined,
    keyProps: {
      onKeyPress,
      onClear: () => replace(''),
      hasDecimal: value.includes('.') && !editor.decimalSelected,
    },
  };
}
