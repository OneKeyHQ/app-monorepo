import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { GestureResponderEvent } from 'react-native';

export function useSwapAmountEditor({
  value,
  isMax,
  focused,
  enabled,
  onCardTouch,
  onBalanceMaxPress,
  onSelectPercentageStage,
}: {
  value: string;
  isMax: boolean;
  focused: boolean;
  enabled: boolean;
  onCardTouch?: (event: GestureResponderEvent) => void;
  onBalanceMaxPress?: () => void;
  onSelectPercentageStage?: (stage: number) => void;
}) {
  const editor = useAmountEditor(value);
  const { onSelection: commitSelection, reset, revision } = editor;
  const androidKeypad = platformEnv.isNativeAndroid && enabled;
  const editing = androidKeypad && focused;
  const [position, setPosition] = useState<{
    revision: number;
    caret: number;
  }>();
  const activeCaret =
    position?.revision === revision ? position.caret : editor.caret;
  const fieldCaret = focused ? activeCaret : 0;
  // touchStamp tracks an active direct touch inside the input so a parent
  // card press for that same gesture never overrides it to open at the end.
  const liveRef = useRef({
    revision,
    focused,
    isMax,
    value,
    openAtEnd: false,
    touchStamp: undefined as number | null | undefined,
  });

  useLayoutEffect(() => {
    const live = liveRef.current;
    const pending =
      androidKeypad &&
      !focused &&
      live.revision === revision &&
      live.value === value;
    live.revision = revision;
    live.focused = focused;
    live.isMax = isMax;
    live.value = value;
    if (!pending) live.openAtEnd = false;
    if (!pending || isMax) live.touchStamp = undefined;
    if (androidKeypad && !focused && position) setPosition(undefined);
  }, [androidKeypad, focused, isMax, position, revision, value]);

  // Repeated Max may leave the value unchanged. Reset on the action itself
  // so the next key still edits the end.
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

  // Card-blank or programmatic focus opens at the end unless a direct field
  // touch started the same gesture.
  const focus = useCallback(() => {
    const live = liveRef.current;
    const field = editor.fieldRef.current;
    if (!field) return;
    if (androidKeypad && !live.focused && live.touchStamp === undefined) {
      live.openAtEnd = true;
    }
    live.touchStamp = undefined;
    field.focus();
  }, [androidKeypad, editor.fieldRef]);

  const onTouchStart = useCallback((event?: GestureResponderEvent) => {
    const live = liveRef.current;
    if (live.focused) return;
    live.openAtEnd = false;
    if (!live.isMax) live.touchStamp = event?.nativeEvent?.timestamp ?? null;
  }, []);

  const handleCardTouch = useCallback(
    (event: GestureResponderEvent) => {
      if (
        (event?.nativeEvent?.timestamp ?? null) !== liveRef.current.touchStamp
      )
        liveRef.current.touchStamp = undefined;
      onCardTouch?.(event);
    },
    [onCardTouch],
  );

  const onFocus = useCallback(() => {
    const live = liveRef.current;
    const { openAtEnd } = live;
    live.openAtEnd = false;
    live.touchStamp = undefined;
    if (!androidKeypad || live.focused) return;
    live.focused = true;
    // Blur parks Android's native caret at 0. Keep 0 on direct non-Max taps
    // without writing the end so index-0 taps (no onSelectionChanged) and any
    // real native selection (middle, end, or range) work in any bridge order.
    if (openAtEnd || live.isMax || !live.value) return;
    commitSelection({ value: live.value, start: 0, end: 0 });
    setPosition((prev) =>
      prev && prev.revision > live.revision
        ? prev
        : { revision: live.revision, caret: 0 },
    );
  }, [androidKeypad, commitSelection]);

  const onBlur = useCallback(() => {
    liveRef.current.focused = false;
    liveRef.current.openAtEnd = false;
    liveRef.current.touchStamp = undefined;
    if (enabled) reset();
  }, [enabled, reset]);

  // Android scrolls to the caret even after blur. Show the leading digits
  // for every amount, including one typed by hand or edited after Max.
  const fieldEditor = useMemo<typeof editor>(() => {
    if (!androidKeypad) return editor;
    return {
      ...editor,
      caret: fieldCaret,
      onSelection(range) {
        const { start, end } = range;
        const live = liveRef.current;
        if (
          !live.focused ||
          live.revision !== revision ||
          live.value !== value ||
          range.value !== value ||
          start < 0 ||
          start > end ||
          end > value.length
        )
          return;
        const isRange = start !== end;
        // Max opens at the end unless a deliberate range arrives with focus.
        // Focused ranges and focus-batch selections keep fieldCaret so native
        // never collapses a live range or echoes over the user's selection.
        const ignoreMaxTap = !focused && !isRange && live.isMax;
        commitSelection(
          ignoreMaxTap
            ? { value, start: value.length, end: value.length }
            : range,
        );
        let caret = fieldCaret;
        if (ignoreMaxTap) caret = editor.caret;
        else if (focused && !isRange) caret = end;
        setPosition((prev) => {
          if (prev && prev.revision > revision) return prev;
          const current =
            prev?.revision === revision ? prev.caret : editor.caret;
          if (current === caret) return prev;
          return caret === editor.caret ? undefined : { revision, caret };
        });
      },
    };
  }, [
    androidKeypad,
    commitSelection,
    editor,
    fieldCaret,
    focused,
    revision,
    value,
  ]);
  return {
    editor: fieldEditor,
    focus,
    onFocus,
    onBlur,
    onTouchStart: androidKeypad ? onTouchStart : undefined,
    onCardTouch: androidKeypad ? handleCardTouch : onCardTouch,
    onMax: editing && onBalanceMaxPress ? handleMax : onBalanceMaxPress,
    onSelectStage:
      editing && onSelectPercentageStage
        ? handleStage
        : onSelectPercentageStage,
  };
}
