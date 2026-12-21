import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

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

// Invalidate queued callbacks on a lock, unmount or change of editing
// context. Value echoes belong to the same session, including batched keys.
export function useAmountEditSession(
  enabled: boolean,
  scope: string | (() => void) | undefined,
) {
  // Never replay an edit captured under a different separator convention.
  const locale = appLocale.intl.locale;
  const session = useMemo(
    () => ({ enabled, scope, locale }),
    [enabled, scope, locale],
  );
  const active = useRef<typeof session | null>(null);
  useLayoutEffect(() => {
    active.current = session;
    return () => {
      active.current = null;
    };
  }, [session]);
  return useCallback(
    () => session.enabled && active.current === session,
    [session],
  );
}

export function useAmountEditor(value: string, controlSelection = false) {
  const fieldRef = useRef<{ focus: () => void; blur: () => void } | null>(null);
  const blur = useCallback(() => fieldRef.current?.blur(), []);
  // Overlay taps, hardware keys and paste share one accepted value and
  // selection. Either input surface may still be rendering an older amount.
  const state = useRef<IEditState>({ committed: value });
  // Keep callbacks from earlier renders valid until the form replaces
  // the amount. Returning to the same digits must not revive an old callback.
  const snapshot = useMemo(() => ({ value }), [value]);
  const active = useRef(new WeakSet<typeof snapshot>());
  const awaitingEcho = useRef<string[]>([]);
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
  const reset = useCallback(() => {
    // Send also clears its selection when deleting the last digit.
    awaitingEcho.current = awaitingEcho.current.at(-1) === '' ? [''] : [];
    update();
  }, [update]);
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
    const { committed, selection } = state.current;
    if (committed !== value) {
      const echoed = awaitingEcho.current.lastIndexOf(value);
      if (echoed >= 0) {
        // An intermediate echo must not discard more recent edits.
        awaitingEcho.current.splice(0, echoed + 1);
        state.current.committed = value;
      } else if (selection?.value === value) {
        awaitingEcho.current = [];
        state.current = { committed: value, selection };
      } else {
        // A programmatic change (e.g. Max) starts a new editing session.
        active.current = new WeakSet();
        state.current.committed = value;
        awaitingEcho.current = [];
        update();
      }
    }
    active.current.add(snapshot);
  }, [snapshot, update, value]);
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
      if (!active.current.has(snapshot)) return { status: 'rejected' };
      if (
        !live &&
        valueAtEvent !== snapshot.value &&
        valueAtEvent !== committed &&
        valueAtEvent !== pending &&
        valueAtEvent !== current?.value
      )
        return { status: 'rejected' };
      const selection =
        live && current?.value !== valueAtEvent ? undefined : current;
      const text =
        selection?.value ?? (live ? valueAtEvent : (pending ?? committed));
      const result = editAmount(text, selection, edit, options);
      if (result.status === 'accepted') {
        if (options?.accept && !options.accept(result.value))
          return { status: 'rejected' };
        // Batched edits can return to the original amount without a render.
        if (result.value === committed) awaitingEcho.current = [];
        else awaitingEcho.current.push(result.value);
        const { caret } = result;
        update({ value: result.value, start: caret, end: caret });
        return { status: 'accepted', value: result.value };
      }
      if (result.status === 'unchanged' && result.caret !== undefined)
        update({ value: text, start: result.caret, end: result.caret });
      return result;
    },
    [snapshot, update],
  );
  const applyPaste = useCallback(
    (source: IAmountSource, paste: string, options?: IEditOptions) =>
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
