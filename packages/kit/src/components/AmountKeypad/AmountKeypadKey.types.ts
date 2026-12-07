import type { IAmountKeypadKey } from './amountKeypadRules';

export type IAmountKeypadSize = 'default' | 'compact';
export type IAmountKeypadActivation = 'press-in' | 'release';

export const AMOUNT_KEYPAD_KEY_HEIGHT: Record<IAmountKeypadSize, number> = {
  default: 64,
  compact: 48,
};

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
