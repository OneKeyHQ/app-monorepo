import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ISwapMaxAmountSnapshot } from '../utils/swapAmountUtils';
import type { GestureResponderEvent } from 'react-native';

type IPendingSelection = { value: string; start: number; end: number };

export function useSwapAmountEditor({
  value,
  maxAmountSnapshot,
  focused,
  enabled,
  onCardTouch,
}: {
  value: string;
  maxAmountSnapshot?: ISwapMaxAmountSnapshot;
  focused: boolean;
  enabled: boolean;
  onCardTouch?: (event: GestureResponderEvent) => void;
}) {
  const editor = useAmountEditor(value);
  const { onSelection: commitSelection, reset, revision } = editor;
  const androidKeypad = platformEnv.isNativeAndroid && enabled;
  const isMax = Boolean(value && maxAmountSnapshot?.displayAmount === value);
  const activeMaxSnapshot = isMax ? maxAmountSnapshot : undefined;
  const [position, setPosition] = useState<{
    revision: number;
    caret: number;
  }>();
  const activeCaret =
    position?.revision === revision ? position.caret : editor.caret;
  const fieldCaret = focused ? activeCaret : 0;
  // touchStamp tracks an active direct touch inside the input so a parent
  // card press for that same gesture never overrides it to open at the end.
  // pendingSelection holds a native selection emitted just before onFocus
  // (Android View marks itself focused before Editor.onFocusChanged selects
  // lastTapPosition and before onFocusChange fires).
  const liveRef = useRef({
    revision,
    focused,
    isMax,
    value,
    maxSnapshot: activeMaxSnapshot,
    openAtEnd: false,
    touchStamp: undefined as number | null | undefined,
    pendingSelection: undefined as IPendingSelection | undefined,
  });

  const clearPendingGesture = useCallback(() => {
    const live = liveRef.current;
    live.openAtEnd = false;
    live.touchStamp = undefined;
    live.pendingSelection = undefined;
  }, []);

  useLayoutEffect(() => {
    const live = liveRef.current;
    const sameValue = live.value === value;
    // Reset only when a confirmed Max snapshot commits for the same value;
    // a new value is already reset by useAmountEditor, and failed/pending taps
    // leave the user's manual selection untouched.
    const committedSameValueMax =
      androidKeypad &&
      focused &&
      sameValue &&
      activeMaxSnapshot !== undefined &&
      activeMaxSnapshot !== live.maxSnapshot;
    const sameMaxSnapshot =
      !activeMaxSnapshot || activeMaxSnapshot === live.maxSnapshot;
    const pending =
      androidKeypad &&
      !focused &&
      live.revision === revision &&
      sameValue &&
      sameMaxSnapshot;
    live.revision = revision;
    live.focused = focused;
    live.isMax = isMax;
    live.value = value;
    if (!sameValue || activeMaxSnapshot) live.maxSnapshot = activeMaxSnapshot;
    if (!pending) clearPendingGesture();
    if (committedSameValueMax) {
      reset();
      if (position) setPosition(undefined);
      return;
    }
    if (androidKeypad && !focused && position) setPosition(undefined);
  }, [
    activeMaxSnapshot,
    androidKeypad,
    clearPendingGesture,
    focused,
    isMax,
    position,
    reset,
    revision,
    value,
  ]);

  // Card-blank or programmatic focus opens at the end unless a direct field
  // touch started the same gesture.
  const focus = useCallback(() => {
    const live = liveRef.current;
    const field = editor.fieldRef.current;
    if (!field) return;
    if (androidKeypad && !live.focused && live.touchStamp === undefined) {
      live.openAtEnd = true;
      live.pendingSelection = undefined;
    }
    live.touchStamp = undefined;
    field.focus();
  }, [androidKeypad, editor.fieldRef]);

  const onTouchStart = useCallback((event?: GestureResponderEvent) => {
    const live = liveRef.current;
    if (live.focused) return;
    const stamp = event?.nativeEvent?.timestamp ?? null;
    if (live.touchStamp !== undefined && live.touchStamp !== stamp) {
      live.pendingSelection = undefined;
    }
    live.openAtEnd = false;
    live.touchStamp = stamp;
  }, []);

  const handleCardTouch = useCallback(
    (event: GestureResponderEvent) => {
      if (
        (event?.nativeEvent?.timestamp ?? null) !== liveRef.current.touchStamp
      )
        clearPendingGesture();
      onCardTouch?.(event);
    },
    [clearPendingGesture, onCardTouch],
  );

  const onFocus = useCallback(() => {
    const live = liveRef.current;
    const { openAtEnd, pendingSelection } = live;
    clearPendingGesture();
    if (!androidKeypad || live.focused) return;
    live.focused = true;
    // Blur parks Android's native caret at 0. Keep 0 on direct non-Max taps
    // without writing the end so index-0 taps (no onSelectionChanged) and any
    // real native selection (before or after onFocus) work in any bridge order.
    if (openAtEnd || !live.value) return;
    const pending =
      pendingSelection?.value === live.value ? pendingSelection : undefined;
    const isRange = pending ? pending.start !== pending.end : false;
    if (live.isMax && !isRange) return;
    commitSelection(pending ?? { value: live.value, start: 0, end: 0 });
    setPosition((prev) =>
      prev && prev.revision > live.revision
        ? prev
        : { revision: live.revision, caret: 0 },
    );
  }, [androidKeypad, clearPendingGesture, commitSelection]);

  const onBlur = useCallback(() => {
    liveRef.current.focused = false;
    clearPendingGesture();
    if (enabled) reset();
  }, [clearPendingGesture, enabled, reset]);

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
          live.revision !== revision ||
          live.value !== value ||
          range.value !== value ||
          start < 0 ||
          start > end ||
          end > value.length
        )
          return;
        if (!live.focused) {
          // Buffer a genuine native selection emitted just before onFocus while
          // blurred; ignore post-blur pre-commit events (focused still true)
          // and blur's (0, 0) echo without mutating the blurred caret.
          if (!focused) {
            live.pendingSelection =
              start === 0 && end === 0 ? undefined : { value, start, end };
          }
          return;
        }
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
  };
}
