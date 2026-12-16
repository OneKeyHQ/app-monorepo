import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { AutoSizeInputView } from '@onekeyfe/react-native-auto-size-input';
import { AppState, Platform, StyleSheet, TextInput } from 'react-native';
import {
  type HybridView,
  callback as nitroCallback,
} from 'react-native-nitro-modules';

import { Stack, useThemeName } from '@onekeyhq/components';
import { isAmountKeypadKey } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';

import { AnimatedAmountText } from './AnimatedAmountText';

import type {
  IAutoSizeExternalInput,
  IAutoSizeInputProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';
import type {
  AutoSizeInputMethods,
  AutoSizeInputProps,
} from '@onekeyfe/react-native-auto-size-input';
import type { TextInputInstance } from 'react-native';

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

// An invisible native field over the read-only amount. The in-app keypad
// replaces only the system keyboard (the field never raises it), so the
// amount still takes a paste (long-press, or a second tap) and a hardware
// keyboard. The field always holds one zero-width character so a hardware
// Backspace has something to delete.
const INPUT_SENTINEL = '\u200B';
const TYPED_AMOUNT_KEY = /^[\d.,]$/;

function AmountInputBridge({
  fontSize,
  onExternalInput,
}: {
  fontSize: number;
  onExternalInput: (input: IAutoSizeExternalInput) => void;
}) {
  const inputRef = useRef<TextInputInstance>(null);
  // Set when iOS already reported the change as a typed key (it never does
  // for a paste); Android reports no hardware keys at all
  const keyHandledRef = useRef(false);
  // Returns whether the key is one the amount takes, i.e. one whose text
  // change onChangeText will report next
  const sendKey = (key: string): boolean => {
    if (key === 'Backspace') {
      onExternalInput({ type: 'key', key: 'backspace' });
      return true;
    }
    if (!TYPED_AMOUNT_KEY.test(key)) return false;
    // Either separator types the decimal point, as on the keypad
    const amountKey = /\d/.test(key) ? key : '.';
    if (!isAmountKeypadKey(amountKey)) return false;
    onExternalInput({ type: 'key', key: amountKey });
    return true;
  };
  // Android shows the system keyboard for the focused field when the window
  // regains focus (back from the recent apps view, OK-69399), whatever
  // showSoftInputOnFocus says: that flag only covers focus given to the
  // field. So the field lets go of the focus while the window is away and
  // takes it back once the window has it again, as a focus given to it.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    let refocus = false;
    const subscriptions = [
      AppState.addEventListener('blur', () => {
        if (!inputRef.current?.isFocused()) return;
        refocus = true;
        inputRef.current.blur();
      }),
      AppState.addEventListener('focus', () => {
        if (!refocus) return;
        refocus = false;
        inputRef.current?.focus();
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  // A Backspace only reaches us when there is a character before the caret
  const keepCaretAfterSentinel = () => {
    requestAnimationFrame(() => inputRef.current?.setSelection(1, 1));
  };
  return (
    <TextInput
      ref={inputRef}
      style={[StyleSheet.absoluteFill, { color: 'transparent', fontSize }]}
      textAlign="center"
      value={INPUT_SENTINEL}
      // Focused from the start, like the field it stands in for: a long-press
      // pastes right away and a hardware keyboard types without a tap first
      autoFocus
      showSoftInputOnFocus={false}
      // iPadOS would still show its shortcut bar, which it reports as a
      // keyboard the in-app keypad would have to clear
      disableKeyboardShortcuts
      selectionColor="transparent"
      autoCorrect={false}
      spellCheck={false}
      autoComplete="off"
      keyboardType="decimal-pad"
      // A hardware Enter keeps the focus, so typing goes on after it
      submitBehavior="submit"
      // The amount above it is the accessible element
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
      onFocus={keepCaretAfterSentinel}
      onKeyPress={(event) => {
        // Keys that change no amount (Enter, arrows) must not swallow the
        // next change, which may be a paste
        keyHandledRef.current = sendKey(event.nativeEvent.key);
      }}
      onChangeText={(text) => {
        keepCaretAfterSentinel();
        if (keyHandledRef.current) {
          keyHandledRef.current = false;
          return;
        }
        const added = text.split(INPUT_SENTINEL).join('');
        if (!text) {
          sendKey('Backspace');
        } else if (added.length === 1 && Platform.OS === 'android') {
          // Android reports no hardware keys, so a lone character there is
          // taken as typed. On iOS every typed key was reported above, so a
          // change it didn't report is a paste, one digit included: it
          // replaces the amount rather than adding to it.
          sendKey(added);
        } else if (added) {
          onExternalInput({ type: 'paste', text: added });
        }
      }}
    />
  );
}

export const AutoSizeInput = forwardRef<IAutoSizeInputRef, IAutoSizeInputProps>(
  (
    {
      value,
      maxFontSize,
      minFontSize,
      availableInlineWidth,
      inputAnimation,
      currencyLabel,
      inlineTokenSymbol,
      inlinePrefixGapPx,
      inlineSuffixGapPx,
      fontFamily,
      onChangeText,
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
    }: IAutoSizeInputProps,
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

    if (inputAnimation && editable === false) {
      return (
        <Stack
          width="100%"
          py="$1"
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${currencyLabel ?? ''}${value || placeholder || '0'}${inlineTokenSymbol ? ` ${inlineTokenSymbol}` : ''}`}
        >
          <Stack
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <AnimatedAmountText
              value={value}
              animated={inputAnimation === 'typing'}
              fontFamily={fontFamily}
              maxFontSize={maxFontSize}
              minFontSize={minFontSize}
              availableWidth={availableInlineWidth}
              height={64}
              prefix={currencyLabel}
              suffix={inlineTokenSymbol}
              prefixGap={inlinePrefixGapPx}
              suffixGap={inlineSuffixGapPx}
              placeholder={placeholder}
            />
          </Stack>
          {onExternalInput ? (
            <AmountInputBridge
              fontSize={maxFontSize}
              onExternalInput={onExternalInput}
            />
          ) : null}
        </Stack>
      );
    }

    return (
      <Stack width="100%" alignItems="center" py="$1" overflow="hidden">
        <AutoSizeInputView
          contentCentered
          style={{
            width: '100%',
            height: 64,
          }}
          mostRecentEventCount={mostRecentEventCount}
          text={value}
          placeholder={placeholder ?? '0'}
          prefix={currencyLabel ?? ''}
          suffix={inlineTokenSymbol ?? ''}
          fontSize={maxFontSize}
          minFontSize={minFontSize}
          textAlign={autoSizeTextAlign}
          fontFamily={fontFamily}
          fontWeight="500"
          editable={editable ?? true}
          keyboardType={mapAutoSizeKeyboardType(keyboardType ?? 'decimal-pad')}
          keyboardAppearance={/dark/.test(themeName) ? 'dark' : 'light'}
          returnKeyType={returnKeyType}
          autoCorrect={false}
          autoCapitalize="none"
          textColor={textColor}
          prefixColor={textColor}
          suffixColor={textColor}
          placeholderColor={placeholderColor}
          selectionColor={selectionColor}
          prefixMarginRight={currencyLabel ? inlinePrefixGapPx : 0}
          suffixMarginLeft={suffixMarginLeft}
          showBorder={false}
          inputBackgroundColor={backgroundColor}
          contentAutoWidth
          onChangeText={wrapNitroCallback((text) => {
            setMostRecentEventCount((eventCount) => eventCount + 1);
            onChangeText(text);
          })}
          onFocus={
            wrapNitroCallback(() => {
              onFocus?.({} as never);
            }) as never
          }
          onBlur={
            wrapNitroCallback(() => {
              onBlur?.({} as never);
            }) as never
          }
          hybridRef={wrapNitroCallback((hybridViewRef: IAutoSizeNativeRef) => {
            nativeInputRef.current = hybridViewRef;
          })}
        />
        {/* A read-only amount still takes a paste and a hardware keyboard */}
        {editable === false && onExternalInput ? (
          <AmountInputBridge
            fontSize={maxFontSize}
            onExternalInput={onExternalInput}
          />
        ) : null}
      </Stack>
    );
  },
);

AutoSizeInput.displayName = 'AutoSizeInput';
