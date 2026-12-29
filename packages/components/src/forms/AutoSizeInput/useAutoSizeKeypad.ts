import { useLayoutEffect } from 'react';

import { callback as nitroCallback } from 'react-native-nitro-modules';

import {
  type IAmountKeypadKey,
  acceptsAmountText,
  formatAmountInput,
  getAppDecimalSeparator,
  isAmountDecimalKey,
  isAmountKeypadKey,
  isTypedDecimal,
} from './amountEditor';
import { type IAmountEditor, useAmountEditSession } from './useAmountEditor';

const wrapCallback = nitroCallback;

// What reaches a read-only amount from outside the in-app keypad: a typed
// hardware key, or a paste
export type IAutoSizeExternalInput =
  | { type: 'key'; key: IAmountKeypadKey }
  | { type: 'paste'; text: string };

function forwardKeypadInput(
  text: string,
  paste: boolean,
  emit: (input: IAutoSizeExternalInput) => void,
) {
  if (paste ? isAmountDecimalKey(text) : isTypedDecimal(text)) {
    emit({ type: 'key', key: '.' });
    return;
  }
  if (paste) {
    emit({ type: 'paste', text });
    return;
  }
  if (!text) emit({ type: 'key', key: 'backspace' });
  else if (isAmountKeypadKey(text)) emit({ type: 'key', key: text });
}

// The native field owns its live selection. Send a new caret only when
// an edit is committed, and release the range when this field unmounts.
export function useAutoSizeKeypad({
  value,
  editor,
  keyboardType,
  animation,
  enabled,
  onExternalInput,
}: {
  value: string;
  editor?: IAmountEditor;
  keyboardType?: string;
  enabled: boolean;
  animation?: 'typing' | 'instant';
  onExternalInput?: (input: IAutoSizeExternalInput) => void;
}) {
  const input = editor && onExternalInput;
  const reset = input ? editor?.reset : undefined;
  const canEdit = useAmountEditSession(
    enabled && Boolean(input),
    reset,
    keyboardType,
  );
  useLayoutEffect(() => reset, [reset]);
  return {
    // Native consumes this once on entry. Subsequent taps own the live range.
    keypadSelectAllOnEntry: Boolean(
      enabled &&
      input &&
      value &&
      editor?.selection.start === 0 &&
      editor.selection.end === value.length,
    ),
    keypadState:
      editor || animation
        ? {
            value: formatAmountInput(value),
            caret: editor?.caret ?? value.length,
            revision: editor?.revision ?? 0,
            animated: animation === 'typing',
          }
        : undefined,
    onKeypadSelection:
      input && editor
        ? wrapCallback((text: string, start: number, end: number) => {
            if (canEdit())
              editor.onSelection({
                value: text.replace(getAppDecimalSeparator(), '.'),
                start,
                end,
              });
          })
        : undefined,
    onKeypadInput: input
      ? wrapCallback((text: string, paste: boolean) => {
          if (canEdit() && acceptsAmountText(text, keyboardType))
            forwardKeypadInput(text, paste, input);
        })
      : undefined,
  };
}
