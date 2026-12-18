import { useCallback, useRef } from 'react';

import { Haptics } from '@onekeyhq/components';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import { useAmountEditor } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountEditor';
import type { IAutoSizeExternalInput } from '@onekeyhq/kit/src/views/Send/components/SendAutoSizeAmountInput/AutoSizeInput.types';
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
  const { applyKey, applyPaste, reset } = editor;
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

  const onClear = useCallback(() => {
    if (enabled && accept('')) {
      latest.current = '';
      reset();
    }
  }, [accept, enabled, reset]);

  const onExternalInput = useCallback(
    (input: IAutoSizeExternalInput) => {
      if (!enabled) return;
      if (input.type === 'key') {
        onKeyPress(input.key);
        return;
      }
      const result = applyPaste(latest.current, input.text, {
        maxDecimals,
        trimExcessZeros: true,
        accept,
      });
      if (result.status === 'accepted') latest.current = result.value;
      if (result.status === 'rejected') Haptics.warning();
    },
    [accept, applyPaste, enabled, maxDecimals, onKeyPress],
  );

  return {
    inputProps: platformEnv.isNative ? { editor, onExternalInput } : undefined,
    keyProps: {
      onKeyPress,
      onClear,
      hasDecimal: value.includes('.') && !editor.decimalSelected,
    },
  };
}
