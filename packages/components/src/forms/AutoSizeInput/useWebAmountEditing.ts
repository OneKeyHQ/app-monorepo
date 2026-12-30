import { useCallback, useLayoutEffect, useRef } from 'react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import {
  acceptsAmountText,
  editAmount,
  formatAmountInput,
  getAppDecimalSeparator,
  isAmountKeypadKey,
  isTypedDecimal,
} from './amountEditor';

import type { IAmountEdit, IAmountSelection } from './amountEditor';
import type { IAutoSizeFieldProps } from './AutoSizeInput.types';

type ISnapshot = IAmountSelection & { value: string };
type IStep = { before: ISnapshot; after: ISnapshot; group?: string | symbol };
type IHistory = {
  past: IStep[];
  future: IStep[];
  browser?: Pick<IStep, 'before' | 'group'>;
  composition?: symbol;
  pending?: IStep;
  managed?: boolean;
  restoring?: ISnapshot;
};

function snapshot(input: HTMLInputElement): ISnapshot {
  return {
    value: input.value,
    start: input.selectionStart ?? input.value.length,
    end: input.selectionEnd ?? input.value.length,
  };
}

function reconcileCaret(input: HTMLInputElement, step: IStep) {
  const caret = Math.min(step.after.end, input.value.length);
  input.setSelectionRange(caret, caret);
}

function select(input: HTMLInputElement, target: ISnapshot) {
  input.setSelectionRange(target.start, target.end);
}

// One browser undo/redo can span several input events, such as a
// backspace followed by a replacement digit. Keep its two endpoints.
function syncBrowserHistory(
  history: IHistory,
  result: ISnapshot,
  redo: boolean,
) {
  const from = redo ? history.future : history.past;
  const to = redo ? history.past : history.future;
  const current = from.at(-1);
  const target = redo ? 'after' : 'before';
  const index = from.findLastIndex(
    (item) => item[target].value === result.value,
  );
  if (!current || (index < 0 && !current.group)) {
    history.past.length = 0;
    history.future.length = 0;
    return;
  }

  const moved = redo
    ? { before: current.before, after: result }
    : { before: result, after: current.after };
  if (index >= 0) {
    from.length = index;
  } else {
    // The browser split a typing group. Keep its remaining portion.
    current[redo ? 'before' : 'after'] = result;
  }
  to.push(moved);
  if (history.past.length + history.future.length > 100) to.shift();
}

// Browser undo cannot cross a controlled replacement. Keep a bounded
// timeline of accepted edits, grouping consecutive typing or deletions.
function record(history: IHistory, step: IStep) {
  const { before, group } = step;
  if (group === 'historyUndo' || group === 'historyRedo') {
    syncBrowserHistory(history, step.after, group === 'historyRedo');
    return;
  }
  const previous = history.past.at(-1);
  if (
    group &&
    previous?.group === group &&
    !history.future.length &&
    (typeof group === 'symbol' ||
      (before.start === before.end && previous.after.end === before.start))
  ) {
    previous.after = step.after;
    // Cancelling a composition may restore the original text.
    if (typeof group === 'symbol' && previous.before.value === step.after.value)
      history.past.pop();
  } else {
    history.past.push(step);
    if (history.past.length > 100) history.past.shift();
  }
  history.future.length = 0;
}

export function useWebAmountEditing({
  value,
  editable,
  maxDecimals,
  trimExcessZeros,
  commitIdenticalPaste,
  keyboardType,
  onChangeText,
}: Pick<
  IAutoSizeFieldProps,
  | 'value'
  | 'editable'
  | 'maxDecimals'
  | 'trimExcessZeros'
  | 'commitIdenticalPaste'
  | 'keyboardType'
  | 'onChangeText'
>) {
  const container = useRef<HTMLDivElement>(null);
  const edits = useRef<IHistory>({ past: [], future: [] });

  // Snapshots contain localized text, even if the current draft is an integer.
  const locale = appLocale.intl.locale;
  useLayoutEffect(() => {
    edits.current = { past: [], future: [] };
  }, [locale, keyboardType]);

  const submit = useCallback(
    (step: IStep) => {
      const history = edits.current;
      history.pending = step;
      if (onChangeText(step.after.value) === false) {
        history.pending = undefined;
        return false;
      }
      // A no-op (e.g. rounding back to the same amount) may not render.
      // Never attribute a later Max or asset switch to that edit.
      queueMicrotask(() => {
        if (history.pending !== step) return;
        history.pending = undefined;
        const input = container.current?.querySelector('input');
        if (input && input.value === step.before.value && !input.readOnly)
          reconcileCaret(input, step);
      });
      return true;
    },
    [onChangeText],
  );

  const handleText = useCallback(
    (text: string) => {
      const history = edits.current;
      const browser = history.browser;
      history.browser = undefined;
      const input = container.current?.querySelector('input');
      if (!browser || !input) {
        onChangeText(text);
        return;
      }
      if (!submit({ ...browser, after: { ...snapshot(input), value: text } })) {
        // Restore both before React resets the controlled input at the end
        // of this event. A value-only reset moves the caret to the end.
        history.managed = true;
        input.value = browser.before.value;
        select(input, browser.before);
      }
    },
    [onChangeText, submit],
  );

  useLayoutEffect(() => {
    const input = container.current?.querySelector('input');
    if (!input) {
      edits.current = { past: [], future: [] };
      return;
    }
    const history = edits.current;
    const step = history.pending;
    const restoring = history.restoring;
    history.pending = undefined;
    history.restoring = undefined;
    if (step && value !== step.before.value) {
      // Send can round the candidate. The controlled echo is authoritative.
      if (step.after.value !== value) {
        const caret = Math.min(step.after.end, value.length);
        step.after = { value, start: caret, end: caret };
        history.managed = true;
        // Normalization ends a typing run. An IME session still represents
        // one edit even if a later update turns a comma into a point.
        if (typeof step.group !== 'symbol') step.group = undefined;
      }
      record(history, step);
      if (history.managed) select(input, step.after);
    } else if (step) {
      // An accepted, rounded replacement still consumes the selection.
      // It does not add an undo step or invalidate redo.
      if (editable) reconcileCaret(input, step);
    } else if (restoring?.value === value) {
      select(input, restoring);
    } else {
      const current =
        history.past.at(-1)?.after ?? history.future.at(-1)?.before;
      if (current && current.value !== value) {
        history.past.length = 0;
        history.future.length = 0;
        history.browser = undefined;
        history.managed = false;
      }
    }

    // A submission lock only suspends editing. A new controlled value
    // must still invalidate the previous history while the field is locked.
    if (!editable) {
      history.browser = undefined;
      history.composition = undefined;
      return;
    }

    const edit = (
      event: Event,
      action: IAmountEdit,
      browserValue: string,
      range?: IAmountSelection,
    ) => {
      const before = snapshot(input);
      const result = editAmount(
        before.value.replace(getAppDecimalSeparator(), '.'),
        range ?? before,
        action,
        {
          maxDecimals,
          trimExcessZeros,
          commitIdenticalPaste,
        },
      );
      const display =
        result.status === 'accepted'
          ? formatAmountInput(result.value)
          : before.value;
      // A browser may skip the input event for an identical replacement.
      if (
        result.status === 'accepted' &&
        display === browserValue &&
        display !== before.value
      )
        return;
      event.preventDefault();
      history.browser = undefined;
      if (result.status === 'rejected' || result.caret === undefined) return;
      const after = {
        value: display,
        start: result.caret,
        end: result.caret,
      };
      if (after.value === before.value) {
        // A preset can become a fixed amount without changing text or history.
        if (result.status === 'accepted' && onChangeText(display) === false)
          return;
        if (before.start !== before.end) select(input, after);
      } else if (submit({ before, after })) history.managed = true;
    };
    const rejectInvalidText = (event: Event, text: string) => {
      if (acceptsAmountText(text, keyboardType)) return false;
      event.preventDefault();
      history.browser = undefined;
      return true;
    };
    const paste = (event: ClipboardEvent) => {
      if (!event.cancelable || !event.clipboardData) return;
      const text = event.clipboardData.getData('text/plain');
      if (rejectInvalidText(event, text)) return;
      const before = snapshot(input);
      history.browser = { before };
      edit(
        event,
        { paste: text },
        before.value.slice(0, before.start) +
          text +
          before.value.slice(before.end),
      );
    };
    const restore = (event: Event, redo: boolean) => {
      // Leave pure browser edits on the platform undo stack. Once a
      // controlled write breaks it, handle both sides of that boundary.
      if (!event.cancelable || !history.managed) return;
      event.preventDefault();
      const from = redo ? history.future : history.past;
      const to = redo ? history.past : history.future;
      const item = from.at(-1);
      if (!item || input.value !== (redo ? item.before : item.after).value)
        return;
      const target = redo ? item.after : item.before;
      history.restoring = target;
      if (onChangeText(target.value) === false) {
        history.restoring = undefined;
        return;
      }
      from.pop();
      to.push(item);
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      const key = event.key.toLowerCase();
      if (key === 'z') restore(event, event.shiftKey);
      else if (
        key === 'y' &&
        event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      )
        restore(event, true);
    };
    const startComposition = () => {
      history.composition = Symbol('composition');
      history.browser = { before: snapshot(input), group: history.composition };
    };
    const endComposition = () => {
      history.composition = undefined;
      history.browser = undefined;
    };
    const beforeInput = (event: InputEvent) => {
      history.browser = undefined;
      if (history.composition || event.isComposing || !event.cancelable) {
        // Keep the browser in charge of IME updates. Record only changes
        // accepted by the controlled field, grouped by composition session.
        history.browser = {
          before: snapshot(input),
          group: history.composition,
        };
        return;
      }
      const { inputType } = event;
      if (
        inputType === 'insertText' &&
        event.data &&
        rejectInvalidText(event, event.data)
      )
        return;
      if (inputType === 'historyUndo' || inputType === 'historyRedo') {
        restore(event, inputType === 'historyRedo');
        return;
      }
      const before = snapshot(input);
      const { value: text, start, end } = before;
      const group = [
        'insertText',
        'deleteContentBackward',
        'deleteContentForward',
      ].includes(inputType)
        ? inputType
        : undefined;
      history.browser = { before, group };
      if (
        inputType === 'deleteContentBackward' ||
        inputType === 'deleteContentForward'
      ) {
        // Delete a range in either direction. Undo needs the original caret.
        const collapsed = start === end;
        const forward = inputType === 'deleteContentForward';
        const from = collapsed && !forward ? Math.max(0, start - 1) : start;
        const to = collapsed && forward ? Math.min(end + 1, text.length) : end;
        if (from === to) return;
        edit(
          event,
          { key: 'backspace' },
          text.slice(0, from) + text.slice(to),
          { start: from, end: to },
        );
      } else if (inputType === 'insertText' && event.data?.length === 1) {
        // The keyboard region can differ from the app locale. A single
        // typed mark is a decimal key. Pasted text keeps the locale grammar.
        const key = isTypedDecimal(event.data) ? '.' : event.data;
        edit(
          event,
          isAmountKeypadKey(key) ? { key } : { paste: key },
          text.slice(0, start) + event.data + text.slice(end),
        );
      }
    };
    // Menu commands can emit input without beforeinput. Observe the
    // browser's committed action before React Native Web calls handleText.
    const browserInput = ({ inputType, data, isComposing }: InputEvent) => {
      if (
        inputType === 'insertText' &&
        !history.composition &&
        !isComposing &&
        data?.length === 1
      ) {
        const end = input.selectionEnd;
        if (!end || input.value[end - 1] !== data) return;
        // When beforeinput is missing, recover the replaced range from the
        // unchanged prefix and suffix before normalizing the typed character.
        if (!history.browser) {
          const start = end - 1;
          const replacedEnd = value.length - (input.value.length - end);
          if (
            start <= replacedEnd &&
            value.startsWith(input.value.slice(0, start)) &&
            value.endsWith(input.value.slice(end))
          ) {
            history.browser = { before: { value, start, end: replacedEnd } };
          }
        }
        if (isTypedDecimal(data) && acceptsAmountText(data, keyboardType)) {
          const decimal = getAppDecimalSeparator();
          if (end === 1) {
            input.setRangeText(`0${decimal}`, 0, 1);
            input.setSelectionRange(2, 2);
            if (history.browser && input.value !== value)
              history.managed = true;
          } else if (data !== decimal) {
            input.setRangeText(decimal, end - 1, end, 'end');
          }
        }
        // React skips onChange for identical replacements. The old selection
        // belongs to this event and must never be restored by the next one.
        if (input.value === value) history.browser = undefined;
      }
      if (inputType === 'historyUndo' || inputType === 'historyRedo') {
        const before =
          history.past.at(-1)?.after ?? history.future.at(-1)?.before;
        if (before) history.browser = { before, group: inputType };
      }
    };
    input.addEventListener('compositionstart', startComposition);
    input.addEventListener('compositionend', endComposition);
    input.addEventListener('input', browserInput, true);
    input.addEventListener('paste', paste);
    input.addEventListener('keydown', keydown);
    input.addEventListener('beforeinput', beforeInput);
    return () => {
      input.removeEventListener('compositionstart', startComposition);
      input.removeEventListener('compositionend', endComposition);
      input.removeEventListener('input', browserInput, true);
      input.removeEventListener('paste', paste);
      input.removeEventListener('keydown', keydown);
      input.removeEventListener('beforeinput', beforeInput);
    };
  });
  return { container, handleText };
}
