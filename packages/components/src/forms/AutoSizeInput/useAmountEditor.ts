import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { AMOUNT_KEYPAD_INPUT_PROPS, editAmount } from './amountEditor';

import type {
  IAmountEdit,
  IAmountEditOptions,
  IAmountKeyResult,
  IAmountKeypadAction,
  IAmountSelection,
} from './amountEditor';
import type { TextInputSelectionChangeEvent } from 'react-native';

type IEditOptions = IAmountEditOptions & {
  accept?: (value: string) => boolean;
};

type ISelection = IAmountSelection & { value: string };

export function useAmountEditor(value: string, controlSelection = false) {
  const fieldRef = useRef<{ focus: () => void; blur: () => void } | null>(null);
  const blur = useCallback(() => fieldRef.current?.blur(), []);
  // Overlay taps, hardware keys and paste share one accepted value and
  // selection. Either input surface may still be rendering an older amount.
  const latest = useRef<ISelection | undefined>(undefined);
  const [range, setRange] = useState<ISelection>();
  const [revision, setRevision] = useState(0);
  const [decimalSelected, setDecimalSelected] = useState(false);
  const update = useCallback((next?: ISelection) => {
    latest.current = next;
    setRange(next);
    setDecimalSelected(false);
    // Also collapse a native selection after replacing it with identical text.
    setRevision((previous) => previous + 1);
  }, []);
  // RN can send text and its new selection together, before the form
  // echoes the text. Only carry the caret across edits originating in RN.
  const selectionSource = useRef<{ committed: string; pending?: string }>({
    committed: value,
  });
  const reset = useCallback(() => {
    selectionSource.current.pending = undefined;
    update();
  }, [update]);
  const onNativeChange = useCallback(
    (text: string) => {
      const previous = latest.current;
      const suffix = previous ? previous.value.length - previous.end : 0;
      const caret = Math.max(0, text.length - suffix);
      selectionSource.current.pending = text;
      update({ value: text, start: caret, end: caret });
    },
    [update],
  );
  useLayoutEffect(() => {
    selectionSource.current = { committed: value };
    // A programmatic amount change (e.g. Max) invalidates the previous range.
    if (latest.current && latest.current.value !== value) reset();
  }, [reset, value]);
  const onSelection = useCallback(
    (event: ISelection) => {
      // A queued callback can outlive the render that registered it.
      const { committed, pending } = selectionSource.current;
      if (event.value !== committed && event.value !== pending) return;
      const text = pending ?? committed;
      const next = event.value === text ? event : { ...event, value: text };
      const current = latest.current;
      if (next.start < 0 || next.start > next.end || next.end > text.length)
        return;
      if (current && current.value !== text) return;
      if (current?.start === next.start && current.end === next.end) return;
      latest.current = next;
      // RN TextInput needs to echo the live selection. AutoSizeInput owns
      // its native range and only needs a caret after a keypad edit.
      if (controlSelection) setRange(next);
      const includesDecimal = text.slice(next.start, next.end).includes('.');
      if (
        includesDecimal !==
        !!current?.value.slice(current.start, current.end).includes('.')
      )
        setDecimalSelected(includesDecimal);
    },
    [controlSelection],
  );

  const apply = useCallback(
    (
      fallback: string,
      edit: IAmountEdit,
      options?: IEditOptions,
    ): IAmountKeyResult => {
      const selection = latest.current;
      // A live selection owns the latest edit, even if the overlay lags.
      // Once Max clears it, ignore callbacks carrying the previous amount.
      const { committed, pending } = selectionSource.current;
      const text = selection?.value ?? pending ?? committed;
      if (!selection && fallback !== text) return { status: 'rejected' };
      const result = editAmount(text, selection, edit, options);
      if (result.status === 'accepted') {
        if (options?.accept && !options.accept(result.value))
          return { status: 'rejected' };
        const { caret } = result;
        update({ value: result.value, start: caret, end: caret });
        return { status: 'accepted', value: result.value };
      }
      if (result.status === 'unchanged' && result.caret !== undefined)
        update({ value: text, start: result.caret, end: result.caret });
      return result;
    },
    [update],
  );
  const applyPaste = useCallback(
    (fallback: string, paste: string, options?: IEditOptions) =>
      apply(fallback, { paste }, options),
    [apply],
  );
  const applyKey = useCallback(
    (fallback: string, key: IAmountKeypadAction, options?: IEditOptions) =>
      apply(fallback, { key }, options),
    [apply],
  );

  return useMemo(
    () => ({
      fieldRef,
      blur,
      applyKey,
      applyPaste,
      onNativeChange,
      onSelection,
      reset,
      decimalSelected,
      revision,
      selection:
        range?.value === value
          ? { start: range.start, end: range.end }
          : { start: value.length, end: value.length },
      caret: range?.value === value ? range.end : value.length,
    }),
    [
      applyKey,
      applyPaste,
      onNativeChange,
      blur,
      decimalSelected,
      onSelection,
      reset,
      revision,
      range,
      value,
    ],
  );
}

export type IAmountEditor = ReturnType<typeof useAmountEditor>;

export function useAmountInputEditor(value: string) {
  const editor = useAmountEditor(value, true);
  const { onSelection, selection } = editor;
  const inputProps = useMemo(
    () => ({
      ...AMOUNT_KEYPAD_INPUT_PROPS,
      autoScrollToTop: false,
      selection,
      onSelectionChange: ({ nativeEvent }: TextInputSelectionChangeEvent) =>
        onSelection({ value, ...nativeEvent.selection }),
    }),
    [onSelection, selection, value],
  );
  return useMemo(() => ({ editor, inputProps }), [editor, inputProps]);
}
