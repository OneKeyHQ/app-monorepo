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
} from './amountKeypadRules';

import type {
  IAmountKeypadActivation,
  IAmountKeypadSize,
} from './AmountKeypadKey.types';
import type { IAmountKeypadKey } from './amountKeypadRules';
import type { LayoutChangeEvent } from 'react-native';

// Fits the keypad to the page's room: full 64pt rows while the amount area
// (measured through onAmountAreaLayout) keeps minAmountRoom, shorter rows
// down to 48pt as the page runs out of room, so the amount is never pushed
// out. The room is the area's own height, not what's in it, so the keys
// don't move while the amount is typed.
export function useAmountKeypadFit({
  minAmountRoom,
}: {
  minAmountRoom: number;
}) {
  const [rowHeight, setRowHeight] = useState<number>(
    AMOUNT_KEYPAD_KEY_HEIGHT.default,
  );
  // The rows the measured layout was drawn with
  const drawnRowHeight = useRef(rowHeight);
  drawnRowHeight.current = rowHeight;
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
      refit();
    },
    [refit],
  );
  useEffect(refit, [refit]);
  return { keypadSize: rowHeight as IAmountKeypadSize, onAmountAreaLayout };
}

export type IAmountKeypadKeysProps = {
  // A key the finger took. Return false when the value didn't take it: the
  // key then skips its tick, and the field plays its own cue.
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
    if (latest.current.onKeyPress(key) !== false) Haptics.selection();
  }, []);
  const clear = useCallback(() => {
    if (latest.current.disabled) return;
    Haptics.impact(ImpactFeedbackStyle.Medium);
    latest.current.onClear();
  }, []);

  const deleteLabel = intl.formatMessage({ id: ETranslations.global_delete });
  const clearLabel = intl.formatMessage({ id: ETranslations.global_clear });

  return (
    <YStack
      testID={testID}
      opacity={disabled ? 0.4 : 1}
      pb={platformEnv.isNativeAndroid ? '$3' : '$0'}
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
  // Every edit made on the keypad, the long-press clear ('') included
  onChange?: (value: string) => void;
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
// decimal key dims once the amount has one, backspace on an empty amount.
// It has no primary button: pages place theirs (see AmountKeypadPanel).
function BasicAmountKeypad({
  value: valueProp,
  defaultValue = '',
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

  // The amount is updated as soon as a key is taken, so two taps before the
  // next render build on each other
  const latestValue = useRef(value);
  latestValue.current = value;
  const latest = useRef({ maxDecimals, onChange, onReject });
  latest.current = { maxDecimals, onChange, onReject };
  const pendingAnnouncement = useRef(false);
  // A controlled parent may refuse an edit and keep its value; rendering
  // again (in the same batch as its own update) puts latestValue back on
  // whatever value it kept
  const [, resync] = useReducer((count: number) => count + 1, 0);

  const commit = useCallback(
    (next: string) => {
      latestValue.current = next;
      if (isControlled) resync();
      else setInnerValue(next);
      latest.current.onChange?.(next);
      pendingAnnouncement.current = true;
    },
    [isControlled],
  );

  const press = useCallback(
    (key: IAmountKeypadKey) => {
      const result = applyAmountKey(latestValue.current, key, {
        maxDecimals: latest.current.maxDecimals,
      });
      if (result.status === 'unchanged') return false;
      if (result.status === 'rejected') {
        Haptics.warning();
        latest.current.onReject?.();
        return false;
      }
      commit(result.value);
      return true;
    },
    [commit],
  );

  const clear = useCallback(() => {
    if (latestValue.current) commit('');
  }, [commit]);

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
      hasDecimal={value.includes('.')}
      isEmpty={value === ''}
      showDecimal={maxDecimals !== 0}
      disabled={disabled}
      size={size}
      activation={activation}
    />
  );
}

export const AmountKeypad = memo(BasicAmountKeypad);
