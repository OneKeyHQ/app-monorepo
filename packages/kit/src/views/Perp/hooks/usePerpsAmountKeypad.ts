import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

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

  // Native callbacks may arrive after submission starts or the form reopens.
  // Keep the editor and its selection, but expire the previous callbacks.
  const session = useMemo(() => ({ enabled }), [enabled]);
  const activeSession = useRef<typeof session | null>(null);
  useLayoutEffect(() => {
    activeSession.current = session;
    return () => {
      activeSession.current = null;
    };
  }, [session]);
  const canEdit = useCallback(
    () => session.enabled && activeSession.current === session,
    [session],
  );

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
      ...(platformEnv.isNative && { editor, onExternalInput }),
    },
    keyProps: {
      onKeyPress,
      onClear,
      hasDecimal: value.includes('.') && !editor.decimalSelected,
    },
  };
}
