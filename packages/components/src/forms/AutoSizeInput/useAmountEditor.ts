import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { editAmount } from './amountEditor';

import type {
  IAmountEdit,
  IAmountEditOptions,
  IAmountKeyResult,
  IAmountKeypadAction,
  IAmountSelection,
} from './amountEditor';

type IEditOptions = IAmountEditOptions & {
  accept?: (value: string) => boolean;
  replaceAll?: boolean;
};

type ISelection = IAmountSelection & { value: string };

// A native callback captures a rendered value. Send can instead read the
// live form synchronously, including replacements before the next render.
type IAmountSource = string | (() => string);
type IEditState = {
  committed: string;
  selection?: ISelection;
};

// Invalidate queued callbacks on a lock, unmount or change of editing
// context. Value echoes belong to the same session, including batched keys.
export function useAmountEditSession(
  enabled: boolean,
  scope: string | (() => void) | undefined,
  keyboardType?: string,
) {
  // Never replay an edit captured under a different separator convention.
  const locale = appLocale.intl.locale;
  const session = useMemo(
    () => ({ enabled, scope, locale, keyboardType }),
    [enabled, scope, locale, keyboardType],
  );
  const active = useRef<typeof session | null>(null);
  useLayoutEffect(() => {
    active.current = session;
    return () => {
      active.current = null;
    };
  }, [session]);
  return useCallback(
    () =>
      session.enabled &&
      active.current === session &&
      session.locale === appLocale.intl.locale,
    [session],
  );
}

type IKeypadSessionStore = {
  subscribe: (listener: () => void) => () => void;
  getFieldSession: (id: string) => number | undefined;
};

const noSubscription = () => () => undefined;

// Subscribe only to this field's focus transitions. Check the live session
// too, since focus can leave and return before React commits another render.
export function useFocusedAmountEditSession(
  id: string,
  store: IKeypadSessionStore | undefined,
) {
  const getSession = () => store?.getFieldSession(id);
  let session = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    getSession,
    getSession,
  );
  const canEdit = useAmountEditSession(Boolean(store), id);
  return {
    // Focus and the first hardware edit can arrive in one batch. Bind this
    // render once, so refocusing cannot revive any of its queued callbacks.
    bindFocus: () => {
      session ??= getSession();
    },
    active: () =>
      session !== undefined && session === getSession() && canEdit(),
  };
}

export function useAmountEditor(
  value: string,
  { selectAll = false, synchronous = false } = {},
) {
  const fieldRef = useRef<{ focus: () => void; blur: () => void } | null>(null);
  const blur = useCallback(() => fieldRef.current?.blur(), []);
  // Overlay taps, hardware keys and paste share one accepted value and
  // selection. Either input surface may still be rendering an older amount.
  const [range, setRange] = useState<ISelection | undefined>(() =>
    selectAll && value ? { value, start: 0, end: value.length } : undefined,
  );
  const state = useRef<IEditState>({
    committed: value,
    selection: range,
  });
  // Keep callbacks from earlier renders valid until the form replaces
  // the amount. Returning to the same digits must not revive an old callback.
  const snapshot = useMemo(() => ({ value }), [value]);
  const active = useRef(new WeakSet<typeof snapshot>());
  const awaitingEcho = useRef<string[]>([]);
  // Synchronous forms may silently decline an edit by rendering the old
  // value. Keep their last real selection until the next controlled echo.
  const beforeEdit = useRef<ISelection | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  const [decimalSelected, setDecimalSelected] = useState(
    selectAll && value.includes('.'),
  );
  const update = useCallback((next?: ISelection) => {
    state.current = {
      committed: state.current.committed,
      selection: next,
    };
    setRange(next);
    setDecimalSelected(!!next?.value.slice(next.start, next.end).includes('.'));
    // Also collapse a native selection after replacing it with identical text.
    setRevision((previous) => previous + 1);
  }, []);
  const reset = useCallback(() => {
    // Send also clears its selection when deleting the last digit.
    awaitingEcho.current = awaitingEcho.current.at(-1) === '' ? [''] : [];
    update();
  }, [update]);
  useLayoutEffect(() => {
    const { committed, selection } = state.current;
    if (synchronous && committed === value && awaitingEcho.current.length) {
      awaitingEcho.current = [];
      update(beforeEdit.current);
    }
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
  }, [snapshot, update, value, synchronous, revision]);
  const onSelection = useCallback((event: ISelection) => {
    // A queued callback can outlive the render that registered it.
    const { committed, selection: current } = state.current;
    if (event.value !== committed || (current && current.value !== committed))
      return;
    const next = event;
    const text = event.value;
    if (next.start < 0 || next.start > next.end || next.end > text.length)
      return;
    if (current?.start === next.start && current.end === next.end) return;
    state.current.selection = next;
    const includesDecimal = text.slice(next.start, next.end).includes('.');
    if (
      includesDecimal !==
      !!current?.value.slice(current.start, current.end).includes('.')
    )
      setDecimalSelected(includesDecimal);
  }, []);

  const apply = useCallback(
    (
      source: IAmountSource,
      edit: IAmountEdit,
      options?: IEditOptions,
    ): IAmountKeyResult => {
      const { committed, selection: current } = state.current;
      const live = typeof source === 'function';
      const valueAtEvent = live ? source() : source;
      if (!active.current.has(snapshot)) return { status: 'rejected' };
      if (
        !live &&
        valueAtEvent !== snapshot.value &&
        valueAtEvent !== committed &&
        valueAtEvent !== current?.value
      )
        return { status: 'rejected' };
      const selection =
        live && current?.value !== valueAtEvent ? undefined : current;
      const text = selection?.value ?? (live ? valueAtEvent : committed);
      const target =
        options?.replaceAll && !awaitingEcho.current.length
          ? { start: 0, end: text.length }
          : selection;
      const result = editAmount(text, target, edit, options);
      if (result.status === 'accepted') {
        if (options?.accept && !options.accept(result.value))
          return { status: 'rejected' };
        if (!awaitingEcho.current.length) beforeEdit.current = current;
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
