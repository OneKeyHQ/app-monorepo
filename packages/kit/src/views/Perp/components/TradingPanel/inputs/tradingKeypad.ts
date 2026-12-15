import { createContext, useContext, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

import { applyAmountKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';

import type {
  GestureResponderEvent,
  HostInstance,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
  TextInputFocusEvent,
  TextInputSelectionChangeEvent,
} from 'react-native';

export type ITradingKeypadShortcut = {
  label: string;
  onPress: () => void;
  testID: string;
  disabled?: boolean;
};

type IField = {
  id: string;
  showDecimal: boolean;
  hasDecimal: boolean;
  isEmpty: boolean;
  shortcuts?: ITradingKeypadShortcut[];
  onKeyPress: (key: IAmountKeypadKey) => void;
  onClear: () => void;
};

const TAP_MAX_DISTANCE = 8;

// Each page or dialog owns its focus. Only the panel subscribes to every edit.
export function createTradingKeypad(
  scroll: RefObject<ScrollViewInstance | null>,
) {
  let active: IField | undefined;
  let input: (HostInstance & { blur: () => void }) | undefined;
  let scrollY = 0;
  let fieldTouch: number | undefined;
  let outsideTap: { x: number; y: number } | undefined;
  const cancelTap = () => {
    outsideTap = undefined;
  };
  const listeners = new Set<() => void>();
  const publish = (field?: IField) => {
    if (field?.id !== active?.id) cancelTap();
    active = field;
    listeners.forEach((notify) => notify());
  };
  const dismiss = () => {
    if (!active) return;
    const node = input;
    input = undefined;
    publish();
    node?.blur();
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getField: () => active,
    getActiveId: () => active?.id,
    // Measure within the scroll content. A fitted sheet changes its window
    // position when the keys appear, but its content coordinates stay valid.
    revealInDialog(id: string, viewportHeight: number) {
      const view = scroll.current;
      const content = view?.getInnerViewRef();
      if (!view || !content || !input) return;
      input.measureLayout(content, (_x, y, _width, height) => {
        if (active?.id !== id) return;
        const top = Math.max(0, y - 12);
        const bottom = y + height + 12;
        if (top < view.scrollTop) {
          view.scrollTo({ y: top, animated: true });
        } else if (bottom > view.scrollTop + viewportHeight) {
          view.scrollTo({ y: bottom - viewportHeight, animated: true });
        }
      });
    },
    focus(field: IField, event: TextInputFocusEvent) {
      input = event.currentTarget as typeof input;
      publish(field);
    },
    update(field: IField) {
      if (active?.id === field.id) publish(field);
    },
    blur(id: string) {
      if (active?.id !== id) return;
      input = undefined;
      publish();
    },
    dismiss,
    keepTouch: (event: GestureResponderEvent) => {
      fieldTouch = event.nativeEvent.timestamp;
    },
    scrollProps: {
      keyboardDismissMode: 'none' as const,
      // A drag starts with the same touch as a tap. Keep the form and
      // keyboard in place until a tap outside the input actually ends.
      onTouchStart: (event: GestureResponderEvent) => {
        const { timestamp, touches, pageX, pageY } = event.nativeEvent;
        outsideTap =
          active && timestamp !== fieldTouch && touches.length === 1
            ? { x: pageX, y: pageY }
            : undefined;
        fieldTouch = undefined;
      },
      onScrollBeginDrag: cancelTap,
      onTouchCancel: cancelTap,
      onTouchEnd: (event: GestureResponderEvent) => {
        if (!outsideTap) return;
        const { pageX, pageY } = event.nativeEvent;
        const distance = Math.hypot(pageX - outsideTap.x, pageY - outsideTap.y);
        cancelTap();
        if (distance <= TAP_MAX_DISTANCE) dismiss();
      },
      onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
        scrollY = event.nativeEvent.contentOffset.y;
      },
    },
    reveal(id: string, keypadTop: number) {
      input?.measureInWindow((_x, y, _width, height) => {
        if (active?.id !== id) return;
        const overlap = y + height + 16 - keypadTop;
        if (overlap > 0) {
          scroll.current?.scrollTo({ y: scrollY + overlap, animated: true });
        }
      });
    },
  };
}

export type ITradingKeypad = ReturnType<typeof createTradingKeypad>;
export const TradingKeypadContext = createContext<ITradingKeypad | undefined>(
  undefined,
);

export function useTradingKeypadField({
  id,
  enabled,
  value,
  onChange,
  validator,
  showDecimal,
  shortcuts,
  replaceOnKeyPress,
}: {
  id: string;
  enabled: boolean;
  value: string;
  onChange: (text: string) => void;
  validator?: (text: string) => boolean;
  showDecimal: boolean;
  shortcuts?: ITradingKeypadShortcut[];
  replaceOnKeyPress?: boolean;
}) {
  const context = useContext(TradingKeypadContext);
  const keypad = enabled ? context : undefined;
  const [edit, setEdit] = useState<{
    value: string;
    start: number;
    end: number;
  }>();
  // A preset, order book tap or unit change can replace the entire value.
  const selection = edit?.value === value ? edit : undefined;
  // A percentage preset is a display value. Edit it like a full selection.
  const start = replaceOnKeyPress ? 0 : (selection?.start ?? value.length);
  const end = replaceOnKeyPress
    ? value.length
    : (selection?.end ?? value.length);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const replace = (text: string, caret: number) => {
    if (keypad?.getField()?.id !== id || (validator && !validator(text)))
      return;
    onChange(text);
    setEdit({ value: text, start: caret, end: caret });
  };
  const field: IField = {
    id,
    showDecimal,
    shortcuts: shortcuts?.map((shortcut) => ({
      ...shortcut,
      onPress: () => {
        if (shortcut.disabled || keypad?.getField()?.id !== id) return;
        setEdit(undefined);
        shortcut.onPress();
      },
    })),
    isEmpty: !value,
    hasDecimal: (before + after).includes('.'),
    onKeyPress(key) {
      if (key === 'backspace' && start !== end) {
        replace(before + after, start);
        return;
      }
      if (key === '.' && (!showDecimal || after.includes('.'))) return;
      const next = applyAmountKey(before, key);
      if (next.status === 'accepted') {
        replace(next.value + after, next.value.length);
      } else if (next.status === 'unchanged' && key === '0' && start !== end) {
        // A leading zero stays zero, but it still replaces the selected text.
        replace(before + after, start);
      }
    },
    onClear: () => replace('', 0),
  };
  useLayoutEffect(() => {
    keypad?.update(field);
  });
  useLayoutEffect(() => () => keypad?.blur(id), [id, keypad]);
  if (!keypad) return undefined;
  return {
    showSoftInputOnFocus: false,
    autoScrollToTop: false,
    onTouchStart: keypad.keepTouch,
    onFocus: (event: TextInputFocusEvent) => keypad.focus(field, event),
    onBlur: () => {
      keypad.blur(id);
      setEdit(undefined);
    },
    selection: selection && { start, end },
    onSelectionChange: ({ nativeEvent }: TextInputSelectionChangeEvent) => {
      const next = nativeEvent.selection;
      if (
        keypad.getField()?.id === id &&
        (next.start !== start || next.end !== end)
      ) {
        setEdit({ value, ...next });
      }
    },
  };
}
