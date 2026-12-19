import { useLayoutEffect, useRef } from 'react';

import { editAmount, isAmountKeypadKey } from './amountEditor';

import type { IAmountEdit, IAmountSelection } from './amountEditor';
import type { IAutoSizeFieldProps } from './AutoSizeInput.types';

type ISnapshot = IAmountSelection & { value: string };

function snapshot(input: HTMLInputElement): ISnapshot {
  return {
    value: input.value,
    start: input.selectionStart ?? input.value.length,
    end: input.selectionEnd ?? input.value.length,
  };
}

// Keep browser editing, composition and undo intact for ordinary input. A
// normalized paste or key is a controlled write that the browser cannot undo.
// Remember those replacements only while the field still shows the result.
export function useWebAmountEditing({
  value,
  editable,
  maxDecimals,
  trimExcessZeros,
  onChangeText,
}: Pick<
  IAutoSizeFieldProps,
  'value' | 'editable' | 'maxDecimals' | 'trimExcessZeros' | 'onChangeText'
>) {
  const container = useRef<HTMLDivElement>(null);
  const pending = useRef<ISnapshot | undefined>(undefined);
  const replacement = useRef<
    { before: ISnapshot; after: ISnapshot; undone: boolean } | undefined
  >(undefined);
  useLayoutEffect(() => {
    const root = container.current;
    const input = root?.querySelector('input');
    if (!input || !editable) {
      pending.current = undefined;
      replacement.current = undefined;
      return;
    }
    const next = pending.current;
    pending.current = undefined;
    if (next && next.value === value && input.value === value) {
      input.setSelectionRange(next.start, next.end);
    }
    const last = replacement.current;
    if (last && (last.undone ? last.before : last.after).value !== value)
      replacement.current = undefined;

    const commit = (target: ISnapshot) => {
      if (target.value === value) {
        input.setSelectionRange(target.start, target.end);
        return true;
      }
      pending.current = target;
      if (onChangeText(target.value) === false) {
        pending.current = undefined;
        return false;
      }
      return true;
    };
    const edit = (event: Event, action: IAmountEdit, browserValue?: string) => {
      const before = snapshot(input);
      const result = editAmount(before.value, before, action, {
        maxDecimals,
        trimExcessZeros,
      });
      if (result.status === 'accepted' && result.value === browserValue) return;
      event.preventDefault();
      if (result.status === 'rejected' || result.caret === undefined) return;
      const after = {
        value: result.status === 'accepted' ? result.value : before.value,
        start: result.caret,
        end: result.caret,
      };
      if (commit(after) && after.value !== before.value)
        replacement.current = { before, after, undone: false };
    };
    const paste = (event: ClipboardEvent) => {
      if (!event.cancelable || !event.clipboardData) return;
      const text = event.clipboardData.getData('text/plain');
      const before = snapshot(input);
      edit(
        event,
        { paste: text },
        before.value.slice(0, before.start) +
          text +
          before.value.slice(before.end),
      );
    };
    const restore = (event: Event, redo: boolean) => {
      const step = replacement.current;
      if (!step || step.undone !== redo || !event.cancelable) return;
      if (input.value !== (redo ? step.before : step.after).value) return;
      event.preventDefault();
      if (commit(redo ? step.after : step.before)) step.undone = !redo;
    };
    const keydown = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
      )
        return;
      if (event.key.toLowerCase() === 'z') restore(event, event.shiftKey);
    };
    const beforeInput = (event: InputEvent) => {
      if (event.isComposing || !event.cancelable) return;
      if (
        event.inputType === 'historyUndo' ||
        event.inputType === 'historyRedo'
      ) {
        restore(event, event.inputType === 'historyRedo');
        return;
      }
      const { value: text, start, end } = snapshot(input);
      if (event.inputType === 'deleteContentBackward') {
        const from = start === end ? Math.max(0, start - 1) : start;
        edit(
          event,
          { key: 'backspace' },
          text.slice(0, from) + text.slice(end),
        );
      } else if (event.inputType === 'insertText' && event.data?.length === 1) {
        const key = event.data.replace(/[。，,]/g, '.');
        if (isAmountKeypadKey(key))
          edit(
            event,
            { key },
            text.slice(0, start) + event.data + text.slice(end),
          );
      }
    };
    input.addEventListener('paste', paste);
    input.addEventListener('keydown', keydown);
    input.addEventListener('beforeinput', beforeInput);
    return () => {
      input.removeEventListener('paste', paste);
      input.removeEventListener('keydown', keydown);
      input.removeEventListener('beforeinput', beforeInput);
    };
  });
  return container;
}
