import { createContext, useContext, useLayoutEffect } from 'react';
import type { ReactNode } from 'react';

import { Keyboard } from 'react-native';

import { useScrollView } from '@onekeyhq/components';
import type { IAutoSizeExternalInput } from '@onekeyhq/components';
import {
  type IAmountEditor,
  useAmountEditor,
  useFocusedAmountEditSession,
} from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';

import type { GestureResponderEvent, HostInstance } from 'react-native';

// An amount the keys type into: the value as its field holds it and the field's own change handler, so a key goes
// through the checks typing does.
export type IBulkSendAmountKeypadField = {
  value: string;
  editor?: IAmountEditor;
  onChange: (value: string) => void;
  maxDecimals?: number;
};

type IMeasurableNode = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
  blur?: () => void;
};

type IScrollableNode = IMeasurableNode & {
  scrollTo?: (options: { y: number; animated: boolean }) => void;
};

// The keys come up and go down as the system keyboard does (Swap's keypad values)
export const BULK_SEND_KEYPAD_RISE_MS = 250;
export const BULK_SEND_KEYPAD_FALL_MS = 200;
// Room kept between an amount scrolled into view and the footer riding on the keys
const REVEAL_GAP = 16;

// Bulk Send's amounts on the in-app keypad, as Swap's pay amount (OK-69357): an amount's focus raises the keys and
// they type into it; a touch anywhere else on the page, or a drag, puts them away. One per page.
export function createBulkSendAmountKeypadStore() {
  const fields = new Map<string, IBulkSendAmountKeypadField>();
  const listeners = new Set<() => void>();
  let activeId: string | undefined;
  // Every change of the amount holding the keys starts a session: the keys are drawn for one, and a key from an earlier
  // one is turned away
  let session = 0;
  // The focused input itself: putting the keys away blurs it directly, as React Native's own focus record can miss a
  // switch between two inputs (and Keyboard.dismiss with it)
  let activeNode: IMeasurableNode | undefined;
  let version = 0;
  let keptTouchStamp: number | undefined;
  const emit = () => {
    version += 1;
    listeners.forEach((listener) => listener());
  };
  const setActive = (id: string | undefined) => {
    activeId = id;
    session += 1;
    emit();
  };
  const dismiss = () => {
    const node = activeNode;
    activeNode = undefined;
    if (activeId !== undefined) setActive(undefined);
    node?.blur?.();
    Keyboard.dismiss();
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
    getActiveField: (): IBulkSendAmountKeypadField | undefined => {
      const field = activeId ? fields.get(activeId) : undefined;
      const editor = field?.editor;
      if (!field || !editor) return field;
      const forSession = session;
      // Check before applying the key. Rejecting just the form change
      // would still move the old field's caret and queue a pending value.
      const applyKey: IAmountEditor['applyKey'] = (...args) =>
        session === forSession
          ? editor.applyKey(...args)
          : { status: 'rejected' };
      return { ...field, editor: { ...editor, applyKey } };
    },
    getSession: () => session,
    getFieldSession: (id: string) => (activeId === id ? session : undefined),
    isActive: (id: string) => activeId === id,
    register: (id: string, field: IBulkSendAmountKeypadField) => {
      fields.set(id, field);
      if (id === activeId) emit();
    },
    unregister: (id: string) => {
      fields.delete(id);
      if (id === activeId) {
        activeNode = undefined;
        setActive(undefined);
      }
    },
    focus: (id: string, node?: IMeasurableNode) => {
      activeNode = node;
      if (activeId === id) return;
      setActive(id);
    },
    // A blur that arrives after another amount took the focus leaves the keys with that one
    blur: (id: string) => {
      if (activeId !== id) return;
      activeNode = undefined;
      setActive(undefined);
    },
    // A key goes to the amount holding the keys only if they were drawn in its session: the keys reach a newly focused
    // amount a render after the focus moves, and a key pressed in between must change neither amount.
    edit: (forSession: number, value: string) => {
      if (forSession !== session || activeId === undefined) return;
      fields.get(activeId)?.onChange(value);
    },
    dismiss,
    // Touches that keep the keys up: on an amount, and on the footer's controls riding on them (its button, Max), which
    // must not drop from under the finger mid-press. A touch bubbles from where it lands up to the page, so these mark it
    // first; anywhere else on the footer puts the keys away like the rest of the page.
    keepTouch: (event: GestureResponderEvent) => {
      keptTouchStamp = event.nativeEvent.timestamp;
    },
    handlePageTouchStart: (event: GestureResponderEvent) => {
      const isKept = event.nativeEvent.timestamp === keptTouchStamp;
      keptTouchStamp = undefined;
      if (activeId !== undefined && !isKept) dismiss();
    },
    // The keys aren't the system keyboard, which the scroll view's drag would put away
    handleScrollBeginDrag: () => {
      if (activeId !== undefined) dismiss();
    },
  };
}

export type IBulkSendAmountKeypadStore = ReturnType<
  typeof createBulkSendAmountKeypadStore
>;

// Provided by the amounts page on phones and tablets only
export const BulkSendAmountKeypadContext = createContext<
  IBulkSendAmountKeypadStore | undefined
>(undefined);

export function useBulkSendAmountKeypadStore() {
  return useContext(BulkSendAmountKeypadContext);
}

export type IBulkSendAmountKeypadScopeProps = {
  children: ReactNode;
  maxDecimals?: number;
  tokenSymbol?: string;
};

export const BulkSendPrecisionContext = createContext<number | undefined>(
  undefined,
);

// An amount on the in-app keys: the props its input takes, or none (the system keyboard, on the web and desktop).
export function useBulkSendAmountKeypadField({
  id,
  value,
  onChange,
  maxDecimals: fieldDecimals,
  disabled,
}: {
  id: string;
  value: string | undefined;
  onChange: (value: string) => void;
  maxDecimals?: number;
  // Read-only (Max): the keys leave it alone
  disabled?: boolean;
}) {
  const store = useBulkSendAmountKeypadStore();
  const { scrollViewRef, pageOffsetRef } = useScrollView();
  const tokenDecimals = useContext(BulkSendPrecisionContext);
  const maxDecimals = fieldDecimals ?? tokenDecimals;
  const editor = useAmountEditor(value ?? '');
  const isOn = Boolean(store) && !disabled;
  const { active, bindFocus } = useFocusedAmountEditSession(
    id,
    disabled ? undefined : store,
  );
  // The keys read the amount as it is now
  useLayoutEffect(() => {
    if (!store || !isOn) return;
    store.register(id, { value: value ?? '', editor, onChange, maxDecimals });
  }, [editor, id, isOn, maxDecimals, onChange, store, value]);
  useLayoutEffect(() => {
    if (!store) return undefined;
    return () => store.unregister(id);
  }, [id, store]);
  // An amount turning read-only while it holds the keys puts them away
  useLayoutEffect(() => {
    if (store && disabled && store.isActive(id)) store.dismiss();
  }, [disabled, id, store]);
  if (!store || !isOn) return undefined;
  return {
    editor,
    maxDecimals,
    onExternalInput: (input: IAutoSizeExternalInput) => {
      if (!active()) return;
      const options = {
        maxDecimals,
        accept: (next: string) => {
          onChange(next);
          return true;
        },
      };
      if (input.type === 'paste')
        editor.applyPaste(value ?? '', input.text, options);
      else editor.applyKey(value ?? '', input.key, options);
    },
    onTouchStart: store.keepTouch,
    onKeypadFocus: (node: HostInstance | null) => {
      store.focus(id, { blur: editor.blur });
      bindFocus();
      const session = store.getSession();
      // Once the keys are up, the amount scrolls clear of the footer over them (a recipient low in the list). The
      // page's scroll view ends where the footer starts; it and the amount are measured alike, inside the page's sheet,
      // so the sheet's own offset cancels out.
      setTimeout(() => {
        if (store.getSession() !== session) return;
        const scrollView =
          scrollViewRef.current as unknown as IScrollableNode | null;
        scrollView?.measureInWindow?.((_sx, scrollY, _sw, scrollHeight) => {
          node?.measureInWindow?.((_x, y, _width, height) => {
            if (store.getSession() !== session) return;
            const overlap = y + height + REVEAL_GAP - (scrollY + scrollHeight);
            if (overlap > 0 && typeof scrollView.scrollTo === 'function') {
              scrollView.scrollTo({
                y: pageOffsetRef.current.y + overlap,
                animated: true,
              });
            }
          });
        });
      }, BULK_SEND_KEYPAD_RISE_MS + 30);
    },
    onBlur: () => {
      editor.reset();
      store.blur(id);
    },
  };
}
