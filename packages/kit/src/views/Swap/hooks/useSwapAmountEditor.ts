import { useCallback, useMemo, useState } from 'react';

import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export function useSwapAmountEditor({
  value,
  isMax,
  focused,
  enabled,
  onBalanceMaxPress,
  onSelectPercentageStage,
}: {
  value: string;
  isMax: boolean;
  focused: boolean;
  enabled: boolean;
  onBalanceMaxPress?: () => void;
  onSelectPercentageStage?: (stage: number) => void;
}) {
  const editor = useAmountEditor(value);
  const androidKeypad = platformEnv.isNativeAndroid && enabled;
  const editing = androidKeypad && focused;
  const [position, setPosition] = useState<{
    revision: number;
    caret: number;
  }>();

  // Repeated Max may leave the value unchanged. Reset on the action itself
  // so the next key still edits the end.
  const { reset } = editor;
  const handleMax = useCallback(() => {
    reset();
    onBalanceMaxPress?.();
  }, [onBalanceMaxPress, reset]);
  const handleStage = useCallback(
    (stage: number) => {
      if (stage === 100) reset();
      onSelectPercentageStage?.(stage);
    },
    [onSelectPercentageStage, reset],
  );

  // Android scrolls to the caret even after blur. Show the leading digits
  // for every amount, including one typed by hand or edited after Max.
  const fieldEditor = useMemo<typeof editor>(() => {
    if (!androidKeypad) return editor;
    const { revision } = editor;
    const activeCaret =
      position?.revision === revision ? position.caret : editor.caret;
    return {
      ...editor,
      caret: focused ? activeCaret : 0,
      onSelection(range) {
        const { start, end } = range;
        if (
          range.value !== value ||
          start < 0 ||
          start > end ||
          end > value.length
        )
          return;
        // A tap on the clipped prefix can arrive together with focus. Max
        // opens at the end, but keep a deliberate range or non-Max tap.
        if (!focused && start === end && (isMax || end === 0)) return;
        editor.onSelection(range);
        // Android only scrolls the keypad input on a caret commit. Mirror
        // moves within this edit without ever collapsing a live range.
        if (focused && start !== end) return;
        const caret = focused ? end : 0;
        setPosition((previous) =>
          previous?.revision === revision && previous.caret === caret
            ? previous
            : { revision, caret },
        );
      },
    };
  }, [androidKeypad, editor, focused, isMax, position, value]);
  return {
    editor: fieldEditor,
    onMax: editing && onBalanceMaxPress ? handleMax : onBalanceMaxPress,
    onSelectStage:
      editing && onSelectPercentageStage
        ? handleStage
        : onSelectPercentageStage,
  };
}
