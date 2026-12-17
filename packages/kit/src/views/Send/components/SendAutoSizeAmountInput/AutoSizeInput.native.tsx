import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { AutoSizeInputView } from '@onekeyfe/react-native-auto-size-input';
import OneKeyTextInput from '@onekeyfe/react-native-text-input';
import { AppState, Platform, StyleSheet, TextInput } from 'react-native';
import {
  type HybridView,
  callback as nitroCallback,
} from 'react-native-nitro-modules';

import {
  EPasteEventPayloadItemType,
  type IPasteEventParams,
  Stack,
  useThemeName,
} from '@onekeyhq/components';
import {
  AMOUNT_KEYPAD_INPUT_PROPS,
  isAmountKeypadKey,
} from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';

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

// Fields without a selection-aware keypad keep a character for hardware
// Backspace. Send holds the actual amount so native hit testing works.
const INPUT_SENTINEL = '\u200B';
const TYPED_AMOUNT_KEY = /^[\d.,]$/;

function AmountInputBridge({
  fontSize,
  fontFamily,
  start,
  value,
  selectionColor,
  editor,
  onExternalInput,
}: {
  fontSize: number;
  fontFamily?: string;
  start?: number;
  value: string;
  selectionColor: string;
  editor?: IAutoSizeInputProps['editor'];
  onExternalInput: (input: IAutoSizeExternalInput) => void;
}) {
  const inputRef = useRef<TextInputInstance>(null);
  const androidEditor = Platform.OS === 'android' && editor;
  const BridgeInput = androidEditor ? OneKeyTextInput : TextInput;
  const keyHandledRef = useRef(false);
  const pasteEcho = useRef<string | undefined>(undefined);
  // Android reports a paste before applying it to the field. A single digit
  // would otherwise look just like hardware input in onChangeText.
  const handlePaste = ({ nativeEvent }: IPasteEventParams) => {
    const item = nativeEvent.items?.[0];
    if (
      !editor ||
      item?.type !== EPasteEventPayloadItemType.TextPlain ||
      !item.data
    )
      return;
    const { start: from, end: to } = editor.selection;
    const echo = value.slice(0, from) + item.data + value.slice(to);
    pasteEcho.current = echo === value ? undefined : echo;
    onExternalInput({ type: 'paste', text: item.data });
  };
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
    if (!editor)
      requestAnimationFrame(() => inputRef.current?.setSelection(1, 1));
  };
  return (
    <BridgeInput
      ref={inputRef}
      style={[
        StyleSheet.absoluteFill,
        { color: 'transparent', fontSize },
        editor && {
          fontFamily,
          padding: 0,
          paddingLeft: start,
          includeFontPadding: false,
        },
      ]}
      allowFontScaling={false}
      textAlign={editor ? 'left' : 'center'}
      value={editor ? value : INPUT_SENTINEL}
      selection={editor?.selection}
      onSelectionChange={
        editor
          ? ({ nativeEvent }) =>
              editor.onSelection({ value, ...nativeEvent.selection })
          : undefined
      }
      // Focused from the start, like the field it stands in for: a long-press
      // pastes right away and a hardware keyboard types without a tap first
      autoFocus
      {...AMOUNT_KEYPAD_INPUT_PROPS}
      selectionColor={editor ? selectionColor : 'transparent'}
      underlineColorAndroid="transparent"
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
      onPaste={androidEditor ? handlePaste : undefined}
      onKeyPress={(event) => {
        // Keys that change no amount (Enter, arrows) must not swallow the
        // next change, which may be a paste
        const { key } = event.nativeEvent;
        // Backspace at the start emits no text change on iOS.
        keyHandledRef.current =
          sendKey(key) && !(key === 'Backspace' && editor?.selection.end === 0);
      }}
      onChangeText={(text) => {
        keepCaretAfterSentinel();
        const handled = keyHandledRef.current || pasteEcho.current === text;
        keyHandledRef.current = false;
        pasteEcho.current = undefined;
        if (handled) return;
        // Native edits include the untouched digits around a paste. Only
        // the inserted text should go through whole-amount paste validation.
        let added: string;
        if (editor) {
          const { start: from, end: to } = editor.selection;
          const after = value.slice(to);
          if (
            text ===
            value.slice(0, from === to ? Math.max(0, from - 1) : from) + after
          ) {
            sendKey('Backspace');
            return;
          }
          if (!text.startsWith(value.slice(0, from)) || !text.endsWith(after))
            return;
          added = text.slice(from, text.length - after.length);
        } else {
          added = text.split(INPUT_SENTINEL).join('');
        }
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
      editor,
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
      bridgeSelectionColor,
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

    const [legacyKeypad, setLegacyKeypad] = useState(false);
    const keypadProps =
      !legacyKeypad &&
      inputAnimation &&
      editable === false &&
      editor &&
      onExternalInput
        ? {
            keypadState: {
              value,
              caret: editor.selection.end,
              revision: editor.revision,
              animated: inputAnimation === 'typing',
            },
            onKeypadSelection: wrapNitroCallback(
              (text: string, start: number, end: number) =>
                editor.onSelection({ value: text, start, end }, true),
            ),
            onKeypadInput: wrapNitroCallback((text: string, paste: boolean) => {
              if (paste) {
                onExternalInput({ type: 'paste', text });
                return;
              }
              if (text === '') {
                onExternalInput({ type: 'key', key: 'backspace' });
                return;
              }
              const key = text === ',' ? '.' : text;
              if (isAmountKeypadKey(key)) onExternalInput({ type: 'key', key });
            }),
          }
        : undefined;

    if (inputAnimation && editable === false && !keypadProps) {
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
              renderInput={
                editor && onExternalInput
                  ? ({ start, size, family }) => (
                      <AmountInputBridge
                        fontSize={size}
                        fontFamily={family}
                        start={start}
                        value={value}
                        selectionColor={bridgeSelectionColor ?? selectionColor}
                        editor={editor}
                        onExternalInput={onExternalInput}
                      />
                    )
                  : undefined
              }
            />
          </Stack>
          {onExternalInput && !editor ? (
            <AmountInputBridge
              fontSize={maxFontSize}
              value={value}
              selectionColor={selectionColor}
              onExternalInput={onExternalInput}
            />
          ) : null}
        </Stack>
      );
    }

    const sideColor = keypadProps && !value ? placeholderColor : textColor;
    return (
      <Stack width="100%" alignItems="center" py="$1" overflow="hidden">
        <AutoSizeInputView
          key={keypadProps ? 'keypad' : 'input'}
          {...keypadProps}
          contentCentered
          style={{
            width: '100%',
            height: 64,
          }}
          mostRecentEventCount={keypadProps ? undefined : mostRecentEventCount}
          text={keypadProps ? undefined : value}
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
          prefixColor={sideColor}
          suffixColor={sideColor}
          placeholderColor={placeholderColor}
          selectionColor={selectionColor}
          prefixMarginRight={currencyLabel ? inlinePrefixGapPx : 0}
          suffixMarginLeft={
            keypadProps && inlineTokenSymbol
              ? inlineSuffixGapPx
              : suffixMarginLeft
          }
          showBorder={false}
          inputBackgroundColor={backgroundColor}
          contentAutoWidth
          onChangeText={wrapNitroCallback((text) => {
            setMostRecentEventCount((eventCount) => eventCount + 1);
            onChangeText(text);
          })}
          onFocus={
            wrapNitroCallback(() => {
              if (!keypadProps) onFocus?.({} as never);
            }) as never
          }
          onBlur={
            wrapNitroCallback(() => {
              if (!keypadProps) onBlur?.({} as never);
            }) as never
          }
          hybridRef={wrapNitroCallback((hybridViewRef: IAutoSizeNativeRef) => {
            // OTA updates can run on a binary without the new Nitro props.
            if (keypadProps && !('keypadState' in hybridViewRef)) {
              nativeInputRef.current = null;
              setLegacyKeypad(true);
              return;
            }
            nativeInputRef.current = hybridViewRef;
          })}
        />
        {/* A read-only amount still takes a paste and a hardware keyboard */}
        {!keypadProps && editable === false && onExternalInput ? (
          <AmountInputBridge
            fontSize={maxFontSize}
            value={value}
            selectionColor={selectionColor}
            onExternalInput={onExternalInput}
          />
        ) : null}
      </Stack>
    );
  },
);

AutoSizeInput.displayName = 'AutoSizeInput';
