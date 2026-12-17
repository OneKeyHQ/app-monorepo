import type { IInputProps } from '@onekeyhq/components';
import type { IAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';
import type { IAmountEditor } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountEditor';

// What reaches a read-only amount from outside the in-app keypad: a typed
// hardware key, or a paste
export type IAutoSizeExternalInput =
  | { type: 'key'; key: IAmountKeypadKey }
  | { type: 'paste'; text: string };

export type IAutoSizeInputRef = {
  focus: () => void;
  blur: () => void;
};

export type IAutoSizeInputProps = {
  // Controlled input text used by both web and native implementations.
  // iOS native can pass a hidden pulse marker to force prop write-back.
  value: string;
  fontSize: number;
  maxFontSize: number;
  minFontSize: number;
  availableInlineWidth: number;
  // False until the container's onLayout lands and availableInlineWidth is
  // the real width rather than the window-width seed.
  isInlineWidthMeasured?: boolean;
  inlineTextAlignMode?: 'auto' | 'center';
  editor?: IAmountEditor;
  inputAnimation?: 'typing' | 'instant';
  currencyLabel?: string;
  inlineTokenSymbol?: string;
  inlinePrefixGapPx: number;
  inlineSuffixGapPx: number;
  fontFamily: string;
  // Shared selection color for web/native text cursor and selection.
  selectionColor: string;
  bridgeSelectionColor?: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  editable?: boolean;
  keyboardType?: IInputProps['keyboardType'];
  returnKeyType?: IInputProps['returnKeyType'];
  onFocus?: IInputProps['onFocus'];
  onBlur?: IInputProps['onBlur'];
  // Shared text color for amount/prefix/suffix in native auto-size input.
  textColor?: string;
  placeholderColor?: string;
  // Background color is currently used by native auto-size input.
  backgroundColor?: string;
  // Native only, with the read-only animated amount
  onExternalInput?: (input: IAutoSizeExternalInput) => void;
};
