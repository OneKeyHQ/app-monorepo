import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { applyAmountKey, keyStartsNewAmount } from './amountKeypadRules';

import type { IAmountSelection } from './amountKeypadRules';

type ISelection = IAmountSelection & { value: string };

export function useAmountEditor(value: string) {
  // Two keypad taps can arrive before the form renders the first edit.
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
  const reset = useCallback(() => update(), [update]);
  useLayoutEffect(() => {
    // A programmatic amount change (e.g. Max) invalidates the previous range.
    if (latest.current && latest.current.value !== value) reset();
  }, [reset, value]);
  const onSelection = useCallback(
    (next: ISelection, native = false) => {
      // A hardware edit can emit a selection in the same batch as the
      // text change, before TextInput has received the new controlled value.
      const current = latest.current;
      if (next.value !== value || next.end > value.length) return;
      if (current && current.value !== value) return;
      if (current?.start === next.start && current.end === next.end) return;
      latest.current = next;
      // Native owns the live range. Don't send a new caret down or rerender
      // the whole form as the user moves a handle across digits.
      const includesDecimal = value.slice(next.start, next.end).includes('.');
      if (
        includesDecimal !==
        !!current?.value.slice(current.start, current.end).includes('.')
      )
        setDecimalSelected(includesDecimal);
      if (!native) setRange(next);
    },
    [value],
  );

  const applyKey = useCallback<typeof applyAmountKey>(
    (text, key, options) => {
      const selection =
        latest.current?.value === text ? latest.current : undefined;
      const result = applyAmountKey(text, key, { ...options, selection });
      if (
        result.status === 'unchanged' &&
        selection &&
        text.slice(selection.start, selection.end) === key
      ) {
        // Replacing the same digit collapses the range without cancelling Max.
        update({ ...selection, start: selection.end });
      }
      if (result.status === 'accepted') {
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

  return useMemo(() => {
    const { start, end } =
      range?.value === value
        ? range
        : { start: value.length, end: value.length };
    return {
      applyKey,
      onSelection,
      reset,
      decimalSelected,
      revision,
      selection: { start, end },
    };
  }, [applyKey, decimalSelected, onSelection, reset, revision, range, value]);
}

export type IAmountEditor = ReturnType<typeof useAmountEditor>;
