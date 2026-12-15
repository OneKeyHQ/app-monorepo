import { createContext, useContext, useEffect } from 'react';
import type { ReactNode } from 'react';

import { Keyboard } from 'react-native';

import { useScrollView } from '@onekeyhq/components';

import type { GestureResponderEvent, TextInputFocusEvent } from 'react-native';

// An amount the keys type into: the value as its field holds it and the field's own change handler, so a key goes
// through the checks typing does.
export type IBulkSendAmountKeypadField = {
  value: string;
  onChange: (value: string) => void;
  maxDecimals?: number;
};

export type IBulkSendAmountKeypadActiveField = IBulkSendAmountKeypadField & {
  id: string;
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
  const fields = new Map<string, IBulkSendAmountKeypadActiveField>();
  const listeners = new Set<() => void>();
  let activeId: string | undefined;
  // The focused input itself: putting the keys away blurs it directly, as React Native's own focus record can miss a
  // switch between two inputs (and Keyboard.dismiss with it)
  let activeNode: IMeasurableNode | undefined;
  let version = 0;
  let keptTouchStamp: number | undefined;
  const emit = () => {
    version += 1;
    listeners.forEach((listener) => listener());
  };
  const dismiss = () => {
    const node = activeNode;
    activeNode = undefined;
    if (activeId !== undefined) {
      activeId = undefined;
      emit();
    }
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
    getActiveField: () => (activeId ? fields.get(activeId) : undefined),
    isActive: (id: string) => activeId === id,
    register: (id: string, field: IBulkSendAmountKeypadField) => {
      fields.set(id, { ...field, id });
      if (id === activeId) emit();
    },
    unregister: (id: string) => {
      fields.delete(id);
      if (id === activeId) {
        activeId = undefined;
        activeNode = undefined;
        emit();
      }
    },
    focus: (id: string, node?: IMeasurableNode) => {
      activeNode = node;
      if (activeId === id) return;
      activeId = id;
      emit();
    },
    // A blur that arrives after another amount took the focus leaves the keys with that one
    blur: (id: string) => {
      if (activeId !== id) return;
      activeId = undefined;
      activeNode = undefined;
      emit();
    },
    // A key goes to the amount the keys were drawn for, and only while it still holds them: the keys reach a newly focused
    // amount a render after the focus moves, and a key pressed in between must not change the amount before.
    edit: (id: string, value: string) => {
      if (activeId !== id) return;
      fields.get(id)?.onChange(value);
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

// An amount on the in-app keys: the props its input takes, or none (the system keyboard, on the web and desktop).
export function useBulkSendAmountKeypadField({
  id,
  value,
  onChange,
  maxDecimals,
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
  const isOn = Boolean(store) && !disabled;
  // The keys read the amount as it is now
  useEffect(() => {
    if (!store || !isOn) return;
    store.register(id, { value: value ?? '', onChange, maxDecimals });
  }, [id, isOn, maxDecimals, onChange, store, value]);
  useEffect(() => {
    if (!store) return undefined;
    return () => store.unregister(id);
  }, [id, store]);
  // An amount turning read-only while it holds the keys puts them away
  useEffect(() => {
    if (store && disabled && store.isActive(id)) store.dismiss();
  }, [disabled, id, store]);
  if (!store || !isOn) return {};
  return {
    showSoftInputOnFocus: false,
    onTouchStart: store.keepTouch,
    onFocus: (event: TextInputFocusEvent) => {
      const node = event.currentTarget as unknown as IMeasurableNode;
      store.focus(id, node);
      // Once the keys are up, the amount scrolls clear of the footer over them (a recipient low in the list). The
      // page's scroll view ends where the footer starts; it and the amount are measured alike, inside the page's sheet,
      // so the sheet's own offset cancels out.
      setTimeout(() => {
        const scrollView =
          scrollViewRef.current as unknown as IScrollableNode | null;
        scrollView?.measureInWindow?.((_sx, scrollY, _sw, scrollHeight) => {
          node?.measureInWindow?.((_x, y, _width, height) => {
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
    onBlur: () => store.blur(id),
  };
}
