import type { IAmountEditor } from '../AmountKeypad/useAmountEditor';

export type IFixedAmountKeypad = {
  editor: IAmountEditor;
  maxDecimals?: number;
  onFocus?: () => void;
  onBlur?: () => void;
};

export type IFixedAmountInputProps = {
  keypad: IFixedAmountKeypad;
  value: string;
  onChange?: (value: string) => void | boolean;
  editable: boolean;
  autoFocus: boolean;
  fontSize: number;
  height: number;
  placeholder: string;
  testID?: string;
  accessibilityLabel?: string;
};

// The ordinary AmountInput handles system keyboards and non-native platforms.
export function FixedAmountInput(_props: IFixedAmountInputProps) {
  return null;
}
