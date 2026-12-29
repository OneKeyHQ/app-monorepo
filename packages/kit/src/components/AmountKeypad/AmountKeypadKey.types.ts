import type { IAmountKeypadKey } from './amountKeypadRules';

// 'default' (64pt rows), 'compact' (48pt), or a fitted row height for a
// keypad fitted to its page (see useAmountKeypadFit)
export type IAmountKeypadSize = 'default' | 'compact' | number;
export type IAmountKeypadActivation = 'press-in' | 'release';

export const AMOUNT_KEYPAD_KEY_HEIGHT = {
  default: 64,
  compact: 48,
} as const;

// Shortest a fitted row may get: only a keypad spanning a wide tablet window
// goes below the compact size, to keep clear of the page's button above it
export const AMOUNT_KEYPAD_MIN_ROW_HEIGHT = 40;

// Rows this tall or taller keep the full-size digits; shorter ones get the
// smaller digits
const LARGE_DIGIT_MIN_ROW_HEIGHT = 56;

// A size's row height, a number held to the 40–64pt range
export function getAmountKeypadRowHeight(size: IAmountKeypadSize): number {
  if (size === 'default') return AMOUNT_KEYPAD_KEY_HEIGHT.default;
  if (size === 'compact') return AMOUNT_KEYPAD_KEY_HEIGHT.compact;
  return Math.min(
    AMOUNT_KEYPAD_KEY_HEIGHT.default,
    Math.max(AMOUNT_KEYPAD_MIN_ROW_HEIGHT, Math.round(size)),
  );
}

export function getAmountKeypadDigitSize(size: IAmountKeypadSize) {
  return getAmountKeypadRowHeight(size) >= LARGE_DIGIT_MIN_ROW_HEIGHT
    ? '$heading2xl'
    : '$headingXl';
}

// Holding backspace this long clears the amount
export const AMOUNT_KEYPAD_CLEAR_DELAY_MS = 500;

export type IAmountKeypadKeyProps = {
  value: IAmountKeypadKey;
  label: string;
  clearLabel: string;
  separator: string;
  size: IAmountKeypadSize;
  activation: IAmountKeypadActivation;
  disabled: boolean;
  // Can't be used right now (a second decimal point, backspace on nothing)
  dimmed: boolean;
  onPress: (key: IAmountKeypadKey) => void;
  onClear: () => void;
};
