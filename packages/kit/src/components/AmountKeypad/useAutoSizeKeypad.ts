import { useLayoutEffect } from 'react';

import { callback as nitroCallback } from 'react-native-nitro-modules';

import { type IAmountKeypadKey, isAmountKeypadKey } from './amountKeypadRules';

import type { IAmountEditor } from './useAmountEditor';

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
  if (paste) {
    emit({ type: 'paste', text });
    return;
  }
  const key = text === ',' ? '.' : text;
  if (!key) emit({ type: 'key', key: 'backspace' });
  else if (isAmountKeypadKey(key)) emit({ type: 'key', key });
}

// The native field owns its live selection. Send a new caret only when
// an edit is committed, and release the range when this field unmounts.
export function useAutoSizeKeypad({
  value,
  editor,
  animation,
  onExternalInput,
}: {
  value: string;
  editor?: IAmountEditor;
  animation?: 'typing' | 'instant';
  onExternalInput?: (input: IAutoSizeExternalInput) => void;
}) {
  const input = editor && onExternalInput;
  const reset = input ? editor?.reset : undefined;
  useLayoutEffect(() => reset, [reset]);
  return {
    keypadState:
      editor || animation
        ? {
            value,
            caret: editor?.caret ?? value.length,
            revision: editor?.revision ?? 0,
            animated: animation === 'typing',
          }
        : undefined,
    onKeypadSelection:
      input && editor
        ? wrapCallback((text: string, start: number, end: number) =>
            editor.onSelection({ value: text, start, end }),
          )
        : undefined,
    onKeypadInput: input
      ? wrapCallback((text: string, paste: boolean) =>
          forwardKeypadInput(text, paste, input),
        )
      : undefined,
  };
}
