import { useCallback } from 'react';

import { Haptics } from '@onekeyhq/components';
import type { IAutoSizeExternalInput } from '@onekeyhq/components/src/forms/AutoSizeInput/AutoSizeInput.types';
import {
  useAmountEditSession,
  useAmountEditor,
} from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Simple orders and transfers validate their own precision and order limits.
// Only advance the selection once the form has accepted the edit.
export function usePerpsAmountKeypad(
  value: string,
  accept: (next: string) => boolean,
  enabled: boolean,
  maxDecimals: number,
  scope: string,
) {
  const editor = useAmountEditor(value);
  const { applyKey, applyPaste } = editor;

  const canEdit = useAmountEditSession(enabled, scope);

  const onKeyPress = useCallback(
    (key: IAmountKeypadKey) => {
      if (!canEdit()) return false;
      const result = applyKey(value, key, { accept });
      return result.status !== 'rejected';
    },
    [accept, applyKey, canEdit, value],
  );

  const onClear = useCallback(() => {
    if (canEdit()) applyKey(value, 'clear', { accept });
  }, [accept, applyKey, canEdit, value]);

  const onExternalInput = useCallback(
    (input: IAutoSizeExternalInput) => {
      if (!canEdit()) return;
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
    [accept, applyPaste, canEdit, maxDecimals, onKeyPress, value],
  );

  return {
    inputProps: {
      maxDecimals,
      trimExcessZeros: true,
      ...(platformEnv.isNative && { autoSize: false, editor, onExternalInput }),
    },
    keyProps: {
      onKeyPress,
      onClear,
      hasDecimal: value.includes('.') && !editor.decimalSelected,
    },
  };
}
