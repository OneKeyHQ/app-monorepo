import type { IAmountEditor } from './useAmountEditor';
import type { IAutoSizeExternalInput } from './useAutoSizeKeypad';
import type { IInputProps } from '../Input';
import type { GestureResponderEvent, HostInstance } from 'react-native';

export type { IAutoSizeExternalInput };

export type IAutoSizeInputRef = {
  focus: () => void;
  blur: () => void;
};

export type IAutoSizeInputProps = {
  value: string;
  // Return false to reject the edit without advancing the selection.
  onChangeText?: (value: string) => void | boolean;
  validator?: (value: string) => boolean;
  maxDecimals?: number;
  // Only remove pasted fractional zeros beyond maxDecimals.
  trimExcessZeros?: boolean;
  // Notify a form when an explicit paste replaces a preset with equal digits.
  commitIdenticalPaste?: boolean;
  // False keeps fontSize fixed and scrolls long amounts horizontally.
  autoSize?: boolean;
  animated?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  fontWeight?: '400' | '500' | '600';
  // Nitro focus events carry no RN target. Measure the field's host instead.
  onKeypadFocus?: (host: HostInstance | null) => void;
  onTouchStart?: (event: GestureResponderEvent) => void;
  fontSize?: number;
  minFontSize?: number;
  maxFontSize?: number;
  prefix?: string;
  suffix?: string;
  height?: number;
  testID?: string;
  accessibilityLabel?: string;
  autoFocus?: boolean;
  inlineTextAlignMode?: 'auto' | 'center';
  // Share this editor with an in-app keypad. Omit for system input.
  editor?: IAmountEditor;
  onExternalInput?: (input: IAutoSizeExternalInput) => void;
  placeholder?: string;
  editable?: boolean;
  keyboardType?: IInputProps['keyboardType'];
  returnKeyType?: IInputProps['returnKeyType'];
  onFocus?: IInputProps['onFocus'];
  onBlur?: IInputProps['onBlur'];
};

export type IAutoSizeFieldProps = Omit<
  IAutoSizeInputProps,
  'prefix' | 'suffix' | 'animated' | 'validator'
> & {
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
  inputAnimation?: 'typing' | 'instant';
  currencyLabel?: string;
  inlineTokenSymbol?: string;
  inlinePrefixGapPx: number;
  inlineSuffixGapPx: number;
  fontFamily: string;
  // Shared selection color for web/native text cursor and selection.
  selectionColor: string;
  // Browser and system keyboard events carry localized, untrusted text.
  onChangeText: (localizedText: string) => void | boolean;
  // The shared editor has already parsed the edit. Validate this canonical
  // candidate directly, without interpreting its dot as a grouping mark.
  onKeypadChange: (canonicalAmount: string) => boolean;
  // Shared text color for amount/prefix/suffix in native auto-size input.
  textColor?: string;
  placeholderColor?: string;
  // Background color is currently used by native auto-size input.
  backgroundColor?: string;
};
