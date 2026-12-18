import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  AMOUNT_KEYPAD_INPUT_PROPS,
  applyAmountKey,
  keyStartsNewAmount,
  parseKeypadAmount,
} from './amountKeypadRules';

import type {
  IAmountKeyResult,
  IAmountKeypadAction,
  IAmountSelection,
} from './amountKeypadRules';
import type { TextInputSelectionChangeEvent } from 'react-native';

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
  const nativeEdit = useRef<string | undefined>(undefined);
  const reset = useCallback(() => {
    nativeEdit.current = undefined;
    update();
  }, [update]);
  const onNativeChange = useCallback(
    (text: string) => {
      const previous = latest.current;
      const suffix = previous ? previous.value.length - previous.end : 0;
      const caret = Math.max(0, text.length - suffix);
      nativeEdit.current = text;
      update({ value: text, start: caret, end: caret });
    },
    [update],
  );
  useLayoutEffect(() => {
    nativeEdit.current = undefined;
    // A programmatic amount change (e.g. Max) invalidates the previous range.
    if (latest.current && latest.current.value !== value) reset();
  }, [reset, value]);
  const onSelection = useCallback(
    (event: ISelection) => {
      const text = nativeEdit.current ?? value;
      const next =
        nativeEdit.current === undefined ? event : { ...event, value: text };
      // A hardware edit can emit a selection in the same batch as the
      // text change, before native has received the new controlled value.
      const current = latest.current;
      if (
        next.value !== text ||
        next.start < 0 ||
        next.start > next.end ||
        next.end > text.length
      )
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
    [controlSelection, value],
  );

  const applyPaste = useCallback(
    (
      fallback: string,
      pasted: string,
      {
        maxDecimals,
        accept,
        trimExcessZeros,
      }: {
        maxDecimals?: number;
        accept?: (value: string) => boolean;
        trimExcessZeros?: boolean;
      } = {},
    ): IAmountKeyResult => {
      const selection = latest.current;
      const text = selection?.value ?? fallback;
      const start = selection?.start ?? text.length;
      const end = selection?.end ?? text.length;
      const fragment = parseKeypadAmount(pasted);
      if (fragment === undefined) return { status: 'rejected' };
      const suffix = text.slice(end);
      const joined = (text.slice(0, start) + fragment + suffix)
        .replace(/^\./, '0.')
        .replace(/^0+(?=\d)/, '');
      if (!/^\d+(?:\.\d*)?$/.test(joined)) return { status: 'rejected' };
      let next = joined;
      if (
        maxDecimals !== undefined &&
        keyStartsNewAmount(joined, maxDecimals)
      ) {
        // Only trailing zeros of the complete amount are redundant. Zeros
        // inside a pasted fragment can change the value of the suffix.
        const point = joined.indexOf('.');
        const limit = point + 1 + maxDecimals;
        if (!trimExcessZeros || !/^0+$/.test(joined.slice(limit)))
          return { status: 'rejected' };
        next = joined.slice(0, maxDecimals === 0 ? point : limit);
      }
      if (next !== text && accept && !accept(next))
        return { status: 'rejected' };
      const caret = Math.min(
        next.length,
        Math.max(0, joined.length - suffix.length),
      );
      update({ value: next, start: caret, end: caret });
      return text === next
        ? { status: 'unchanged', caret }
        : { status: 'accepted', value: next };
    },
    [update],
  );

  const applyKey = useCallback(
    (
      fallback: string,
      key: IAmountKeypadAction,
      options?: { maxDecimals?: number; accept?: (value: string) => boolean },
    ): IAmountKeyResult => {
      const selection = latest.current;
      const text = selection?.value ?? fallback;
      const result = applyAmountKey(text, key, {
        maxDecimals: options?.maxDecimals,
        selection,
      });
      if (result.status === 'unchanged' && result.caret !== undefined) {
        update({ value: text, start: result.caret, end: result.caret });
      }
      if (result.status === 'accepted') {
        // Some forms enforce additional limits. A refused key must leave
        // the native selection intact for the next edit.
        if (options?.accept && !options.accept(result.value))
          return { status: 'rejected' };
        const resetAmount =
          key !== 'backspace' && keyStartsNewAmount(text, options?.maxDecimals);
        const suffixLength =
          selection && !resetAmount ? text.length - selection.end : 0;
        const caret = Math.max(0, result.value.length - suffixLength);
        update({ value: result.value, start: caret, end: caret });
      }
      return result;
    },
    [update],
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
