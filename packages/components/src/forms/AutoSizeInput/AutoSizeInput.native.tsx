import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { AutoSizeInputView } from '@onekeyfe/react-native-auto-size-input';
import {
  type HybridView,
  callback as nitroCallback,
} from 'react-native-nitro-modules';

import { useThemeName } from '../../hooks/useStyle';
import { Haptics } from '../../primitives/Haptics';
import { Stack } from '../../primitives/Stack';

import { formatAmountInput } from './amountEditor';
import { useAutoSizeKeypad } from './useAutoSizeKeypad';

import type {
  IAutoSizeFieldProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';
import type {
  AutoSizeInputMethods,
  AutoSizeInputProps,
} from '@onekeyfe/react-native-auto-size-input';

const wrapNitroCallback = nitroCallback;
type IAutoSizeNativeRef = HybridView<AutoSizeInputProps, AutoSizeInputMethods>;

// @onekeyfe/react-native-auto-size-input pads the contentAutoWidth input slot
// by 8 (contentAutoWidthPadding, in dp/pt) on both platforms. With the amount
// left-aligned that padding sits between the digits and the suffix symbol, so
// fold it into the suffix gap to keep the visual spacing unchanged.
const NATIVE_CONTENT_AUTO_WIDTH_PADDING = 8;

const mapAutoSizeKeyboardType = (keyboardType?: string): string | undefined => {
  switch (keyboardType) {
    case 'decimal-pad':
      return 'decimalPad';
    case 'number-pad':
      return 'numberPad';
    case 'email-address':
      return 'emailAddress';
    case 'phone-pad':
      return 'phonePad';
    default:
      return keyboardType;
  }
};

export const AutoSizeInput = forwardRef<IAutoSizeInputRef, IAutoSizeFieldProps>(
  (
    {
      value,
      testID,
      accessibilityLabel,
      autoFocus,
      height,
      autoSize = true,
      textAlign,
      fontWeight,
      maxDecimals,
      trimExcessZeros,
      commitIdenticalPaste,
      maxFontSize,
      minFontSize,
      inputAnimation,
      editor,
      currencyLabel,
      inlineTokenSymbol,
      inlinePrefixGapPx,
      inlineSuffixGapPx,
      fontFamily,
      onChangeText: onLocalizedText,
      onKeypadChange,
      placeholder,
      editable,
      keyboardType,
      returnKeyType,
      onFocus,
      onBlur,
      textColor,
      placeholderColor,
      selectionColor,
      backgroundColor,
      onExternalInput,
    }: IAutoSizeFieldProps,
    ref,
  ) => {
    const nativeInputRef = useRef<IAutoSizeNativeRef | null>(null);
    const [mostRecentEventCount, setMostRecentEventCount] = useState(0);
    const themeName = useThemeName();

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          nativeInputRef.current?.focus?.();
        },
        blur: () => {
          nativeInputRef.current?.blur();
        },
      }),
      [],
    );

    // Keep the caret on the left of the placeholder in both token and fiat
    // mode (OK-63413): a right-aligned suffix layout parked the empty-state
    // caret after the "0" while the fiat prefix layout parked it before.
    const autoSizeTextAlign = useMemo<'center' | 'left'>(() => {
      if (currencyLabel || inlineTokenSymbol) {
        return 'left';
      }
      return 'center';
    }, [currencyLabel, inlineTokenSymbol]);
    const suffixMarginLeft = inlineTokenSymbol
      ? Math.max(inlineSuffixGapPx - NATIVE_CONTENT_AUTO_WIDTH_PADDING, 0)
      : 0;

    const fixed = !autoSize;
    const fieldRef = editor?.fieldRef;
    useLayoutEffect(
      () => () => {
        if (fieldRef) fieldRef.current = null;
      },
      [fieldRef],
    );
    // A page with its own keypad can supply a policy (e.g. Send Max).
    // For an ordinary amount the editor accepts hardware keys and paste.
    const handleInput: IAutoSizeFieldProps['onExternalInput'] = (input) => {
      if (!editable || !editor) return;
      const result =
        input.type === 'paste'
          ? editor.applyPaste(value, input.text, {
              maxDecimals,
              trimExcessZeros,
              commitIdenticalPaste,
              accept: onKeypadChange,
            })
          : editor.applyKey(value, input.key, {
              maxDecimals,
              accept: onKeypadChange,
            });
      if (result.status === 'rejected') Haptics.warning();
    };
    // Custom keyboards and display-only amounts share native digit layout.
    // Ordinary fields keep the system keyboard and controlled text protocol.
    const keypad = useAutoSizeKeypad({
      value,
      keyboardType,
      editor,
      // External keypads own their lock (editable=false hides the system keyboard).
      enabled: Boolean(onExternalInput || editable),
      animation: editor || editable === false ? inputAnimation : undefined,
      onExternalInput: onExternalInput ?? (editor ? handleInput : undefined),
    });
    const { keypadState, onKeypadInput: keypadInput } = keypad;
    const keypadRole = keypadInput ? 'keypad' : 'display';
    const sideColor = keypadState && !value ? placeholderColor : textColor;
    const fieldStyle = useMemo(
      () => ({ width: '100%' as const, height: height ?? (fixed ? 44 : 64) }),
      [height, fixed],
    );
    const field = (
      <AutoSizeInputView
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        keypadAutoFocus={autoFocus}
        key={keypadState ? keypadRole : 'input'}
        {...keypad}
        contentCentered={!fixed || textAlign === 'center'}
        style={fieldStyle}
        mostRecentEventCount={keypadState ? undefined : mostRecentEventCount}
        text={keypadState ? undefined : formatAmountInput(value)}
        placeholder={placeholder ?? '0'}
        prefix={currencyLabel ?? ''}
        suffix={inlineTokenSymbol ?? ''}
        fontSize={maxFontSize}
        minFontSize={minFontSize}
        textAlign={fixed ? (textAlign ?? 'left') : autoSizeTextAlign}
        fontFamily={fontFamily}
        fontWeight={fixed ? (fontWeight ?? '600') : '500'}
        editable={keypadInput && onExternalInput ? true : (editable ?? true)}
        keyboardType={mapAutoSizeKeyboardType(keyboardType ?? 'decimal-pad')}
        keyboardAppearance={/dark/.test(themeName) ? 'dark' : 'light'}
        returnKeyType={returnKeyType}
        autoCorrect={false}
        autoCapitalize="none"
        textColor={textColor}
        prefixColor={sideColor}
        suffixColor={sideColor}
        placeholderColor={placeholderColor}
        selectionColor={selectionColor}
        prefixMarginRight={currencyLabel ? inlinePrefixGapPx : 0}
        suffixMarginLeft={
          keypadState && inlineTokenSymbol
            ? inlineSuffixGapPx
            : suffixMarginLeft
        }
        showBorder={false}
        inputBackgroundColor={backgroundColor}
        contentAutoWidth={
          !fixed ||
          (textAlign === 'center' &&
            Boolean(currencyLabel || inlineTokenSymbol))
        }
        onChangeText={
          keypadState
            ? undefined
            : wrapNitroCallback((text) => {
                setMostRecentEventCount((eventCount) => eventCount + 1);
                onLocalizedText(text);
              })
        }
        onFocus={
          wrapNitroCallback(() => {
            if (!keypadState || keypadInput) onFocus?.({} as never);
          }) as never
        }
        onBlur={
          wrapNitroCallback(() => {
            if (!keypadState || keypadInput) onBlur?.({} as never);
          }) as never
        }
        hybridRef={wrapNitroCallback((hybridViewRef: IAutoSizeNativeRef) => {
          nativeInputRef.current = hybridViewRef;
          if (fieldRef) fieldRef.current = hybridViewRef;
        })}
      />
    );
    if (fixed) return field;
    return (
      <Stack width="100%" alignItems="center" py="$1" overflow="hidden">
        {field}
      </Stack>
    );
  },
);

AutoSizeInput.displayName = 'AutoSizeInput';
