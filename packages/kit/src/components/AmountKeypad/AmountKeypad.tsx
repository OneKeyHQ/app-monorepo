import {
  memo,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { AccessibilityInfo } from 'react-native';

import {
  Haptics,
  ImpactFeedbackStyle,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AmountKeypadKey } from './AmountKeypadKey';
import {
  AMOUNT_KEYPAD_KEY_HEIGHT,
  getAmountKeypadRowHeight,
} from './AmountKeypadKey.types';
import {
  AMOUNT_KEYPAD_ROWS,
  applyAmountKey,
  fitAmountKeypadRowHeight,
  getAppDecimalSeparator,
  keyStartsNewAmount,
} from './amountKeypadRules';
import { useKeypadFitOnceUp } from './useKeypadFitOnceUp';

import type {
  IAmountKeypadActivation,
  IAmountKeypadSize,
} from './AmountKeypadKey.types';
import type {
  IAmountKeypadAction,
  IAmountKeypadKey,
} from './amountKeypadRules';
import type { LayoutChangeEvent } from 'react-native';

// A page opening: its slide in, with the footer and the amount card laid out
const PAGE_SETTLE_MS = 500;

// Fits the keypad to the page's room: full 64pt rows while the amount area
// (measured through onAmountAreaLayout) keeps minAmountRoom, shorter rows
// down to 48pt as the page runs out of room, so the amount is never pushed
// out. The room is the area's own height, not what's in it, so the keys
// don't move while the amount is typed. Once the page has settled the rows
// stay as they are: a notice that shows up later takes the amount's room, and
// the page scrolls if it has to.
export function useAmountKeypadFit({
  minAmountRoom,
  isKeypadShown = true,
}: {
  // Buy's review step has no keypad and isn't measured: the rows are settled
  // again as the keypad comes back
  isKeypadShown?: boolean;
  minAmountRoom: number;
}) {
  const [rowHeight, setRowHeight] = useState<number>(
    AMOUNT_KEYPAD_KEY_HEIGHT.default,
  );
  const [isMeasured, setIsMeasured] = useState(false);
  const keptRowHeight = useKeypadFitOnceUp({
    fit: rowHeight,
    isUp: isMeasured && isKeypadShown,
    settleMs: PAGE_SETTLE_MS,
  });
  // The rows the measured layout was drawn with
  const drawnRowHeight = useRef(keptRowHeight);
  drawnRowHeight.current = keptRowHeight;
  const roomAtFullHeight = useRef<number | undefined>(undefined);
  const refit = useCallback(() => {
    if (roomAtFullHeight.current === undefined) return;
    setRowHeight(
      fitAmountKeypadRowHeight({
        roomAtFullHeight: roomAtFullHeight.current,
        minRoom: minAmountRoom,
      }),
    );
  }, [minAmountRoom]);
  const onAmountAreaLayout = useCallback(
    (event: LayoutChangeEvent) => {
      roomAtFullHeight.current =
        event.nativeEvent.layout.height -
        AMOUNT_KEYPAD_ROWS.length *
          (AMOUNT_KEYPAD_KEY_HEIGHT.default - drawnRowHeight.current);
      setIsMeasured(true);
      refit();
    },
    [refit],
  );
  useEffect(refit, [refit]);
  return {
    keypadSize: keptRowHeight as IAmountKeypadSize,
    onAmountAreaLayout,
  };
}

// Room the keys keep under their last row, on top of the window's inset
export const AMOUNT_KEYPAD_BOTTOM_ROOM = platformEnv.isNativeAndroid ? 12 : 0;

export type IAmountKeypadKeysProps = {
  // A key the finger took. Return false only when the value refused it and
  // the field plays its own cue (a warning): the key then skips its tick. A
  // key that changes nothing (another leading zero) still ticks.
  onKeyPress: (key: IAmountKeypadKey) => boolean | void;
  // Holding backspace
  onClear: () => void;
  // The value already has a decimal point, so the decimal key dims
  hasDecimal?: boolean;
  // The value is empty, so backspace dims
  isEmpty?: boolean;
  // false leaves the decimal key out, for whole amounts
  showDecimal?: boolean;
  disabled?: boolean;
  size?: IAmountKeypadSize;
  // When a key is taken: as the finger lands (the default, like a system
  // keyboard), or as it lifts, so a drag that starts on a key types nothing
  activation?: IAmountKeypadActivation;
  testID?: string;
};

// The twelve keys on their own, for a field that does its own editing (a
// price edited at its caret, say); AmountKeypad builds on them. They bring
// the feel every amount field shares: a key taken ticks, holding backspace
// clears with a firmer haptic (screen readers get a "clear" action), the
// decimal key shows the app language's separator, and the whole pad dims
// when disabled.
function BasicAmountKeypadKeys({
  onKeyPress,
  onClear,
  hasDecimal = false,
  isEmpty = false,
  showDecimal = true,
  disabled = false,
  size = 'default',
  activation = 'press-in',
  testID,
}: IAmountKeypadKeysProps) {
  const intl = useIntl();
  const separator = getAppDecimalSeparator();

  // The keys keep stable handlers, so typing doesn't re-render all twelve
  const latest = useRef({ onKeyPress, onClear, disabled });
  latest.current = { onKeyPress, onClear, disabled };
  const press = useCallback((key: IAmountKeypadKey) => {
    if (latest.current.disabled) return;
    if (latest.current.onKeyPress(key) !== false) Haptics.keyboardTap();
  }, []);
  const clear = useCallback(() => {
    if (latest.current.disabled) return;
    Haptics.impact(ImpactFeedbackStyle.Medium);
    latest.current.onClear();
  }, []);

  // "Delete last digit", not the bare "Delete": several languages translate
  // that the same as the "Clear" action below
  const deleteLabel = intl.formatMessage({
    id: ETranslations.perp_simple_delete_digit__action,
  });
  const clearLabel = intl.formatMessage({ id: ETranslations.global_clear });

  return (
    <YStack
      testID={testID}
      // RN 0.88.0, 2026-12-30. Restoring opacity on exit moved the native keys.
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      opacity={disabled ? 0.4 : 1}
      pb={AMOUNT_KEYPAD_BOTTOM_ROOM}
    >
      {AMOUNT_KEYPAD_ROWS.map((row) => (
        // The keys' 4pt inset lines their surfaces up with the content edge
        <XStack key={row.join('-')} mx="$-1">
          {row.map((key) => {
            if (key === '.' && !showDecimal) {
              return (
                <YStack
                  key={key}
                  flex={1}
                  height={getAmountKeypadRowHeight(size)}
                />
              );
            }
            const dimmed =
              (key === '.' && hasDecimal) || (key === 'backspace' && isEmpty);
            let label: string = key;
            if (key === 'backspace') label = deleteLabel;
            else if (key === '.') label = separator;
            return (
              <AmountKeypadKey
                key={key}
                value={key}
                label={label}
                clearLabel={clearLabel}
                separator={separator}
                size={size}
                activation={activation}
                disabled={disabled || dimmed}
                dimmed={dimmed}
                onPress={press}
                onClear={clear}
              />
            );
          })}
        </XStack>
      ))}
    </YStack>
  );
}

export const AmountKeypadKeys = memo(BasicAmountKeypadKeys);

export type IAmountKeypadProps = {
  // The amount, with '.' as its decimal point. Leave it unset (and use
  // defaultValue) to let the keypad keep the amount itself.
  value?: string;
  defaultValue?: string;
  editor?: Pick<IAmountEditor, 'applyKey' | 'decimalSelected'>;
  // Every edit made on the keypad, the long-press clear ('') included. A
  // controlled parent takes the value as sent: the keypad has checked it.
  // Explicit false rejects the edit before the caret and pending value advance.
  onChange?: (value: string) => void | boolean;
  // Digits allowed after the decimal point; 0 leaves the decimal key out
  maxDecimals?: number;
  // A key the amount can't take; the keypad has already played a warning
  // haptic, so the page only adds its own cue (e.g. shaking the amount)
  onReject?: () => void;
  disabled?: boolean;
  // Read out by screen readers after each edit made on the keypad, e.g.
  // "0.5 SOL"
  accessibilityAnnouncement?: string;
  size?: IAmountKeypadSize;
  activation?: IAmountKeypadActivation;
  testID?: string;
};

// The in-app amount keypad: the keys plus the editing rules every amount
// shares. A refused key plays a warning haptic and calls onReject; the
// decimal key dims once the amount has one (unless the next key starts a new
// amount), backspace on an empty amount.
// It has no primary button: pages place theirs (see AmountKeypadPanel).
function BasicAmountKeypad({
  value: valueProp,
  defaultValue = '',
  editor,
  onChange,
  maxDecimals,
  onReject,
  disabled = false,
  accessibilityAnnouncement,
  size = 'default',
  activation = 'press-in',
  testID,
}: IAmountKeypadProps) {
  const [innerValue, setInnerValue] = useState(defaultValue);
  const isControlled = valueProp !== undefined;
  const value = isControlled ? valueProp : innerValue;

  // Amounts sent to a controlled parent that it hasn't shown back yet. The
  // keys build on the last of them: a parent can show an amount a render
  // late (Swap's keypad lives in an overlay fed by the page), and a key
  // typed meanwhile must not build on the old amount and lose a digit. An
  // amount the parent sets itself (a quick amount, Max) is taken as it comes.
  const awaitingEcho = useRef<string[]>([]);
  const shownValue = useRef(value);
  if (isControlled && value !== shownValue.current) {
    shownValue.current = value;
    const echoed = awaitingEcho.current.indexOf(value);
    awaitingEcho.current =
      echoed >= 0 ? awaitingEcho.current.slice(echoed + 1) : [];
  }
  // Caught up with the last one sent (it may skip the ones between)
  if (awaitingEcho.current.at(-1) === value) awaitingEcho.current = [];
  const current = awaitingEcho.current.at(-1) ?? value;

  // The amount is updated as soon as a key is taken, so two taps before the
  // next render build on each other
  const latestValue = useRef(current);
  latestValue.current = current;
  const latest = useRef({ value, maxDecimals, editor, onChange, onReject });
  latest.current = { value, maxDecimals, editor, onChange, onReject };
  const pendingAnnouncement = useRef(false);
  // Renders again after a key, so the dimmed keys follow what was typed
  // before a parent that shows it late does
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  const commit = useCallback(
    (next: string) => {
      if (latest.current.onChange?.(next) === false) return false;
      latestValue.current = next;
      if (isControlled) {
        awaitingEcho.current.push(next);
        rerender();
      } else setInnerValue(next);
      pendingAnnouncement.current = true;
      return true;
    },
    [isControlled],
  );

  const press = useCallback(
    (key: IAmountKeypadAction) => {
      const { editor: activeEditor, maxDecimals: precision } = latest.current;
      // The editor owns pending edits from every input surface. Identify
      // this overlay by the rendered value, not its last local key.
      const result = activeEditor
        ? activeEditor.applyKey(latest.current.value, key, {
            maxDecimals: precision,
            accept: commit,
          })
        : applyAmountKey(latestValue.current, key, { maxDecimals: precision });
      // The finger was heard even when the amount stays as it is
      if (result.status === 'unchanged') return true;
      if (result.status === 'rejected') {
        Haptics.warning();
        latest.current.onReject?.();
        return false;
      }
      return activeEditor ? true : commit(result.value);
    },
    [commit],
  );

  const clear = useCallback(() => {
    // The next edit can arrive before the form echoes the empty amount.
    press('clear');
  }, [press]);

  useEffect(() => {
    if (!pendingAnnouncement.current || !accessibilityAnnouncement) return;
    pendingAnnouncement.current = false;
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (!enabled) return;
      if (platformEnv.isNativeIOS) {
        // Interrupts the previous announcement instead of queueing behind it
        AccessibilityInfo.announceForAccessibilityWithOptions(
          accessibilityAnnouncement,
          { queue: false },
        );
      } else {
        AccessibilityInfo.announceForAccessibility(accessibilityAnnouncement);
      }
    });
  }, [accessibilityAnnouncement]);

  return (
    <AmountKeypadKeys
      testID={testID}
      onKeyPress={press}
      onClear={clear}
      hasDecimal={
        !editor?.decimalSelected &&
        current.includes('.') &&
        !keyStartsNewAmount(current, maxDecimals)
      }
      isEmpty={current === ''}
      showDecimal={maxDecimals !== 0}
      disabled={disabled}
      size={size}
      activation={activation}
    />
  );
}

export const AmountKeypad = memo(BasicAmountKeypad);
