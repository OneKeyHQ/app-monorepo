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

// A native callback captures a rendered value. Send can instead read the
// live form synchronously, including replacements before the next render.
type IAmountSource = string | (() => string);
type IEditState = {
  committed: string;
  selection?: ISelection;
  pending?: string;
  mapOffset?: (offset: number) => number;
};

export function useAmountEditor(value: string, controlSelection = false) {
  const fieldRef = useRef<{ focus: () => void; blur: () => void } | null>(null);
  const blur = useCallback(() => fieldRef.current?.blur(), []);
  // Overlay taps, hardware keys and paste share one accepted value and
  // selection. Either input surface may still be rendering an older amount.
  const state = useRef<IEditState>({ committed: value });
  const [range, setRange] = useState<ISelection>();
  const [revision, setRevision] = useState(0);
  const [decimalSelected, setDecimalSelected] = useState(false);
  const update = useCallback(
    (next?: ISelection, native?: Pick<IEditState, 'pending' | 'mapOffset'>) => {
      state.current = {
        committed: state.current.committed,
        selection: next,
        ...native,
      };
      setRange(next);
      setDecimalSelected(false);
      // Also collapse a native selection after replacing it with identical text.
      setRevision((previous) => previous + 1);
    },
    [],
  );
  const reset = useCallback(() => update(), [update]);
  const onNativeChange = useCallback(
    (text: string, mapOffset?: (offset: number) => number) => {
      const previous = state.current.selection;
      const suffix = previous ? previous.value.length - previous.end : 0;
      const caret = Math.max(0, text.length - suffix);
      update(
        { value: text, start: caret, end: caret },
        { pending: text, mapOffset },
      );
    },
    [update],
  );
  useLayoutEffect(() => {
    const { selection } = state.current;
    state.current = { committed: value, selection };
    // A programmatic amount change (e.g. Max) invalidates the previous range.
    if (selection && selection.value !== value) reset();
  }, [reset, value]);
  const onSelection = useCallback(
    (event: ISelection) => {
      // A queued callback can outlive the render that registered it.
      const {
        committed,
        pending,
        mapOffset,
        selection: current,
      } = state.current;
      if (event.value !== committed && event.value !== pending) return;
      const text = pending ?? committed;
      if (current && current.value !== text) return;
      // Only the selection paired with the raw native edit needs mapping.
      // Editor renders alone do not mean the form has echoed the edit.
      const next = {
        value: text,
        start: mapOffset ? mapOffset(event.start) : event.start,
        end: mapOffset ? mapOffset(event.end) : event.end,
      };
      state.current.mapOffset = undefined;
      if (next.start < 0 || next.start > next.end || next.end > text.length)
        return;
      if (current?.start === next.start && current.end === next.end) return;
      state.current.selection = next;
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
      source: IAmountSource,
      edit: IAmountEdit,
      options?: IEditOptions,
    ): IAmountKeyResult => {
      const { committed, pending, selection: current } = state.current;
      const live = typeof source === 'function';
      const valueAtEvent = live ? source() : source;
      // A new selection after Max cannot make an old callback valid again.
      if (
        !live &&
        valueAtEvent !== committed &&
        valueAtEvent !== pending &&
        valueAtEvent !== current?.value
      )
        return { status: 'rejected' };
      const selection =
        live && current?.value !== valueAtEvent ? undefined : current;
      const text = selection?.value ?? valueAtEvent;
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
    (source: string, paste: string, options?: IEditOptions) =>
      apply(source, { paste }, options),
    [apply],
  );
  const applyKey = useCallback(
    (source: IAmountSource, key: IAmountKeypadAction, options?: IEditOptions) =>
      apply(source, { key }, options),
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
