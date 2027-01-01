import { createContext, useContext, useLayoutEffect } from 'react';
import type { RefObject } from 'react';

import type { IAutoSizeExternalInput } from '@onekeyhq/components';
import {
  useAmountEditor,
  useFocusedAmountEditSession,
} from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';

import type {
  GestureResponderEvent,
  HostInstance,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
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
  blurInput: () => void;
};

const TAP_MAX_DISTANCE = 8;

// Each page or dialog owns its focus. Only the panel subscribes to every edit.
export function createTradingKeypad(
  scroll:
    | RefObject<ScrollViewInstance | null>
    | { scrollBy: (dy: number) => void },
  { holdOnBlur = false } = {},
) {
  let panel: { field: IField; holding: boolean; session: number } | undefined;
  const getField = () => (panel?.holding ? undefined : panel?.field);
  const getActiveId = () => getField()?.id;
  let session = 0;
  let input: HostInstance | undefined;
  let scrollY = 0;
  let fieldTouch: number | undefined;
  let outsideTap: { x: number; y: number } | undefined;
  const cancelTap = () => {
    outsideTap = undefined;
  };
  const listeners = new Set<() => void>();
  const publish = (field?: IField, holding = false) => {
    if ((holding ? undefined : field?.id) !== getActiveId()) {
      session += 1;
      // An outside tap can end after native blur, and must still dismiss.
      if (!holding) cancelTap();
    }
    // Keep the same keys through blur, but never forward queued gestures to
    // the next editing session, even when the same input regains focus.
    const panelSession = holding ? (panel?.session ?? session) : session;
    panel = field ? { field, holding, session: panelSession } : undefined;
    listeners.forEach((notify) => notify());
  };
  const dismiss = () => {
    if (!panel) return;
    const active = getField();
    input = undefined;
    publish();
    active?.blurInput();
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    holdOnBlur,
    getPanel: () => panel,
    getField,
    getActiveId,
    getFieldSession: (id: string) =>
      getActiveId() === id ? session : undefined,
    // Measure within the scroll content. A fitted sheet changes its window
    // position when the keys appear, but its content coordinates stay valid.
    revealInDialog(id: string, viewportHeight: number) {
      if (!('current' in scroll)) return;
      const view = scroll.current;
      const content = view?.getInnerViewRef();
      if (!view || !content || !input) return;
      input.measureLayout(content, (_x, y, _width, height) => {
        if (getActiveId() !== id) return;
        const top = Math.max(0, y - 12);
        const bottom = y + height + 12;
        if (top < view.scrollTop) {
          view.scrollTo({ y: top, animated: true });
        } else if (bottom > view.scrollTop + viewportHeight) {
          view.scrollTo({ y: bottom - viewportHeight, animated: true });
        }
      });
    },
    focus(field: IField, node: HostInstance | null) {
      input = node ?? undefined;
      publish(field);
    },
    update(field: IField) {
      if (getActiveId() === field.id) publish(field);
    },
    blur(id: string) {
      if (getActiveId() !== id) return;
      input = undefined;
      // Revoke the editing session immediately, even if the keys stay visible.
      if (holdOnBlur) publish(getField(), true);
      else publish();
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
          panel && timestamp !== fieldTouch && touches.length === 1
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
        if (getActiveId() !== id) return;
        const overlap = y + height + 16 - keypadTop;
        if (overlap <= 0) return;
        if ('scrollBy' in scroll) {
          scroll.scrollBy(overlap);
        } else {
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
  percentSign,
}: {
  id: string;
  enabled: boolean;
  value: string;
  // Return false when the field rejects the text synchronously.
  onChange: (text: string) => boolean | void;
  validator?: (text: string) => boolean;
  showDecimal: boolean;
  shortcuts?: ITradingKeypadShortcut[];
  replaceOnKeyPress?: boolean;
  percentSign?: '+' | '-';
}) {
  const context = useContext(TradingKeypadContext);
  const keypad = enabled ? context : undefined;
  const editor = useAmountEditor(value, { synchronous: true });
  const { active, bindFocus } = useFocusedAmountEditSession(id, keypad);
  const options = {
    replaceAll: replaceOnKeyPress,
    maxDecimals: showDecimal ? undefined : 0,
    accept: (next: string) =>
      (showDecimal || /^\d*$/.test(next)) &&
      validator?.(next) !== false &&
      onChange(next) !== false,
  };
  const press = (key: IAmountKeypadKey | 'clear') => {
    if (active()) editor.applyKey(value, key, options);
  };
  const onExternalInput = (input: IAutoSizeExternalInput) => {
    if (!active()) return;
    if (input.type === 'key') {
      press(input.key);
      return;
    }
    let { text } = input;
    // A signed return must agree with the sign printed by this field.
    if (percentSign && /^[+-]/.test(text)) {
      if (text[0] !== percentSign || !/\d/.test(text)) return;
      text = text.slice(1);
    }
    if (!showDecimal && !/^\d+$/.test(text)) return;
    editor.applyPaste(value, text, options);
  };
  const field: IField = {
    id,
    showDecimal,
    shortcuts: shortcuts?.map((shortcut) => ({
      ...shortcut,
      onPress: () => {
        if (shortcut.disabled || !active()) return;
        editor.reset();
        shortcut.onPress();
      },
    })),
    isEmpty: !value,
    hasDecimal:
      !replaceOnKeyPress && value.includes('.') && !editor.decimalSelected,
    onKeyPress: press,
    onClear: () => press('clear'),
    blurInput: editor.blur,
  };
  useLayoutEffect(() => {
    keypad?.update(field);
  });
  useLayoutEffect(() => () => keypad?.blur(id), [id, keypad]);
  if (!keypad) return undefined;
  return {
    editor,
    onExternalInput,
    onTouchStart: keypad.keepTouch,
    onKeypadFocus: (host: HostInstance | null) => {
      keypad.focus(field, host);
      bindFocus();
    },
    onBlur: () => {
      keypad.blur(id);
      editor.reset();
    },
  };
}
