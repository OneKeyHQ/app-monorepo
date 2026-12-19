import { useCallback } from 'react';

import { Haptics } from '@onekeyhq/components';
import type { IAutoSizeExternalInput } from '@onekeyhq/components/src/forms/AutoSizeInput/AutoSizeInput.types';
import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Simple orders and transfers validate their own precision and order limits.
// Only advance the selection once the form has accepted the edit.
export function usePerpsAmountKeypad(
  value: string,
  accept: (next: string) => boolean,
  enabled: boolean,
  maxDecimals: number,
) {
  const editor = useAmountEditor(value);
  const { applyKey, applyPaste } = editor;

  const onKeyPress = useCallback(
    (key: IAmountKeypadKey) => {
      if (!enabled) return false;
      const result = applyKey(value, key, { accept });
      return result.status !== 'rejected';
    },
    [accept, applyKey, enabled, value],
  );

  const onClear = useCallback(() => {
    if (enabled) applyKey(value, 'clear', { accept });
  }, [accept, applyKey, enabled, value]);

  const onExternalInput = useCallback(
    (input: IAutoSizeExternalInput) => {
      if (!enabled) return;
      if (input.type === 'key') {
        onKeyPress(input.key);
        return;
      }
      const result = applyPaste(value, input.text, {
        maxDecimals,
        trimExcessZeros: true,
        accept,
      });
      if (result.status === 'rejected') Haptics.warning();
    },
    [accept, applyPaste, enabled, maxDecimals, onKeyPress, value],
  );

  return {
    inputProps: {
      maxDecimals,
      trimExcessZeros: true,
      ...(platformEnv.isNative && { editor, onExternalInput }),
    },
    keyProps: {
      onKeyPress,
      onClear,
      hasDecimal: value.includes('.') && !editor.decimalSelected,
    },
  };
}
