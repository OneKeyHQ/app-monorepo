import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { GestureResponderEvent } from 'react-native';

type IPhase = 'blur' | 'open' | 'dropEnd' | 'edit';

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
  // touchStamp: undefined = no direct touch, null = touched without timestamp, number = event timestamp.
  const liveRef = useRef<{
    revision: number;
    caret: number;
    phase: IPhase;
    isMax: boolean;
    value: string;
    touchStamp?: number | null;
  }>({
    revision,
    caret: fieldCaret,
    phase: focused ? 'edit' : 'blur',
    isMax,
    value,
  });

  useLayoutEffect(() => {
    const prev = liveRef.current;
    const same = prev.revision === revision && prev.value === value;
    const keep =
      same &&
      Boolean(value) &&
      ((prev.phase === 'open' && !isMax && fieldCaret === value.length) ||
        prev.phase === 'dropEnd');
    let phase: IPhase = 'blur';
    if (focused) phase = keep ? prev.phase : 'edit';
    liveRef.current = {
      revision,
      caret: fieldCaret,
      phase,
      isMax,
      value,
      touchStamp:
        androidKeypad && !focused && !isMax && same
          ? prev.touchStamp
          : undefined,
    };
    if (androidKeypad && !focused && position) setPosition(undefined);
  }, [androidKeypad, fieldCaret, focused, isMax, position, revision, value]);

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

  // Blur parks Android's native caret at 0. Tapping before the first digit
  // keeps 0 without emitting onSelectionChanged, so seed 0 on direct non-Max
  // touches until any real native selection overrides it.
  const seedStart = useCallback(
    (targetRevision: number, targetValue: string) => {
      commitSelection({ value: targetValue, start: 0, end: 0 });
      setPosition((prev) =>
        prev && prev.revision > targetRevision
          ? prev
          : { revision: targetRevision, caret: 0 },
      );
    },
    [commitSelection],
  );

  const onTouchStart = useCallback(
    (event?: GestureResponderEvent) => {
      const live = liveRef.current;
      if (live.phase === 'dropEnd') {
        live.phase = 'edit';
        return;
      }
      if (live.isMax) return;
      if (live.phase === 'blur') {
        live.touchStamp = event?.nativeEvent?.timestamp ?? null;
      } else if (live.phase === 'open' && live.value) {
        // Nitro onFocus can commit before Fabric flushes onTouchStart.
        live.phase = live.caret === live.value.length ? 'dropEnd' : 'edit';
        seedStart(live.revision, live.value);
      }
    },
    [seedStart],
  );

  const handleCardTouch = useCallback(
    (event: GestureResponderEvent) => {
      const { touchStamp } = liveRef.current;
      if (
        touchStamp !== undefined &&
        event?.nativeEvent?.timestamp !== touchStamp
      ) {
        liveRef.current.touchStamp = undefined;
      }
      onCardTouch?.(event);
    },
    [onCardTouch],
  );

  const onFocus = useCallback(() => {
    const live = liveRef.current;
    const touched = live.touchStamp !== undefined;
    live.touchStamp = undefined;
    if (!androidKeypad || live.phase !== 'blur') return;
    const fromField = touched && !live.isMax && Boolean(live.value);
    live.phase = fromField ? 'edit' : 'open';
    if (fromField) seedStart(live.revision, live.value);
  }, [androidKeypad, seedStart]);

  const onBlur = useCallback(() => {
    liveRef.current.phase = 'blur';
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
          live.phase === 'blur' ||
          live.revision !== revision ||
          live.value !== value ||
          range.value !== value ||
          start < 0 ||
          start > end ||
          end > value.length
        )
          return;
        const dropEnd =
          live.phase === 'dropEnd' &&
          start === value.length &&
          end === value.length;
        live.phase = 'edit';
        if (dropEnd) return;
        const isRange = start !== end;
        // Max opens at the end unless a deliberate range arrives with focus.
        // Focused ranges and focus-batch selections keep live.caret so native
        // never collapses a live range or echoes over the user's selection.
        const ignoreMaxTap = !focused && !isRange && live.isMax;
        commitSelection(
          ignoreMaxTap
            ? { value, start: value.length, end: value.length }
            : range,
        );
        let caret = live.caret;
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
