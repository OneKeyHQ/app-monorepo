import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  ButtonFrame,
  Icon,
  Input,
  SizableText,
  Spinner,
  Stack,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import type { IInputRef } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ISwapTokenBase } from '@onekeyhq/shared/types/swap/types';

import {
  useSwapInputFocus,
  useSwapSystemInput,
} from '../hooks/useSwapSystemInput';

export const COMPACT_RATE_MIN_FONT_SIZE = 13;
const COMPACT_RATE_FONT_STEPS = [20, 18, 16, 15, 14, 13] as const;

function estimateNumericTextWidth(text: string, fontSize: number) {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '.' || ch === ',') {
      units += 0.3;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.62;
    } else {
      units += 0.58;
    }
  }
  return units * fontSize + 6;
}

export function resolveCompactRateFontSize({
  text,
  availableWidth,
  defaultFontSize,
}: {
  text?: string;
  availableWidth: number;
  defaultFontSize: number;
}) {
  if (!text || availableWidth <= 0) {
    return defaultFontSize;
  }
  for (const step of COMPACT_RATE_FONT_STEPS) {
    if (step <= defaultFontSize) {
      if (estimateNumericTextWidth(text, step) <= availableWidth) {
        return step;
      }
    }
  }
  return Math.min(defaultFontSize, COMPACT_RATE_MIN_FONT_SIZE);
}

// Keep a single editable value. A native TextInput can stay scrolled to the
// last digit after blur, so only the idle display is allowed to ellipsize.
export const CompactRateNumberInput = forwardRef<
  IInputRef,
  {
    testID: string;
    accessibilityLabel: string;
    boxTestID?: string;
    loadingTestID: string;
    value: string;
    fontSize: number;
    editable?: boolean;
    loading?: boolean;
    onChangeText: (text: string, keyEdit: boolean) => void;
    onFocus?: () => void;
    onBlur?: () => void;
  }
>(function CompactRateNumberInput(
  {
    testID,
    accessibilityLabel,
    boxTestID,
    loadingTestID,
    value,
    fontSize,
    editable,
    loading,
    onChangeText,
    onFocus,
    onBlur,
  },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const { ref: inputRef, onTouchStart } = useSwapSystemInput({
    enabled: true,
    focused,
  });
  useImperativeHandle(
    ref,
    () => ({
      focus: () => inputRef.current?.focus(),
      blur: () => inputRef.current?.blur(),
    }),
    [inputRef],
  );
  const [width, setWidth] = useState(0);
  const keyEdit = useRef(false);
  const busy = loading && !focused;
  // inputMode keeps the decimal keypad without Input rewriting pasted commas.
  const display = platformEnv.isNative && !focused && !busy && !!value;
  // Android Fabric uses 0 as UndefinedColor, so rgba(0, 0, 0, 0) ('transparent')
  // is dropped and falls back to opaque black text underneath the overlay.
  const hiddenInputColor = platformEnv.isNativeAndroid
    ? 'rgba(255, 255, 255, 0)'
    : 'transparent';
  const size = focused
    ? fontSize
    : resolveCompactRateFontSize({
        text: value,
        availableWidth: width,
        defaultFontSize: fontSize,
      });
  return (
    <XStack
      testID={boxTestID}
      flex={1}
      minWidth={0}
      height={36}
      alignItems="center"
      onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
    >
      <Input
        ref={inputRef}
        onTouchStart={onTouchStart}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        value={value}
        editable={editable}
        inputMode="decimal"
        autoScrollToTop={false}
        size="small"
        height={36}
        fontFamily="$body"
        fontWeight="600"
        fontSize={size}
        maxFontSizeMultiplier={1.2}
        px="$0"
        textAlign="right"
        placeholder={focused || busy || display ? '' : '--'}
        placeholderTextColor="$textPlaceholder"
        {...((display || busy) && { color: hiddenInputColor })}
        containerProps={{
          flex: 1,
          minWidth: 0,
          borderWidth: 0,
          bg: 'transparent',
        }}
        onKeyPress={({ nativeEvent }) => {
          keyEdit.current = /^(?:\d|Backspace|Delete)$/.test(nativeEvent.key);
        }}
        onPaste={() => {
          keyEdit.current = false;
        }}
        onChange={({ nativeEvent }) => {
          if ('inputType' in nativeEvent) {
            keyEdit.current =
              (nativeEvent.inputType === 'insertText' &&
                'data' in nativeEvent &&
                typeof nativeEvent.data === 'string' &&
                nativeEvent.data.length === 1) ||
              nativeEvent.inputType === 'deleteContentBackward' ||
              nativeEvent.inputType === 'deleteContentForward';
          }
        }}
        onChangeText={(text) => {
          const typed = keyEdit.current;
          keyEdit.current = false;
          onChangeText(text, typed);
        }}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          keyEdit.current = false;
          setFocused(false);
          onBlur?.();
        }}
      />
      {busy || display ? (
        <Stack
          position="absolute"
          left={0}
          right={0}
          pointerEvents="none"
          aria-hidden
        >
          {busy ? (
            <Stack testID={loadingTestID} alignItems="center">
              <Spinner size="small" color="$iconSubdued" />
            </Stack>
          ) : (
            <SizableText
              fontSize={size}
              fontWeight="600"
              maxFontSizeMultiplier={1.2}
              textAlign="right"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {value}
            </SizableText>
          )}
        </Stack>
      ) : null}
    </XStack>
  );
});

type ILimitRateInputProps = {
  fromTokenInfo?: ISwapTokenBase;
  toTokenInfo?: ISwapTokenBase;
  onReverseChange: (reverse: boolean) => void;
  reverse: boolean;
  inputRate?: string;
  accessibilityLabel?: string;
  narrow?: boolean;
  wrapPrefix?: boolean;
  loading?: boolean;
  editable?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
} & (
  | { compact: true; onChangeText: (text: string, keyEdit: boolean) => void }
  | { compact?: false; onChangeText: (text: string) => void }
);

const LimitRateInput = ({
  fromTokenInfo,
  toTokenInfo,
  onChangeText,
  onReverseChange,
  reverse,
  inputRate,
  accessibilityLabel,
  compact,
  narrow,
  wrapPrefix,
  loading,
  editable,
  onFocus,
  onBlur,
  testID,
}: ILimitRateInputProps) => {
  const intl = useIntl();
  const ReverseButton = compact ? ButtonFrame : XStack;
  const compactNarrow = Boolean(compact && narrow);
  const currency = useMemo(
    () => ({
      from: !reverse
        ? (fromTokenInfo?.symbol ?? '-')
        : (toTokenInfo?.symbol ?? '-'),
      to: !reverse
        ? (toTokenInfo?.symbol ?? '-')
        : (fromTokenInfo?.symbol ?? '-'),
    }),
    [fromTokenInfo, toTokenInfo, reverse],
  );
  const rateKey = `${currency.from}-${currency.to}`;
  const [rateFocused, setRateFocused] = useSwapInputFocus(rateKey);
  const { ref: rateRef, onTouchStart } = useSwapSystemInput({
    enabled: !compact,
    focused: rateFocused,
  });
  let prefixPaddingRight: '$1' | '$1.5' | '$3' = '$3';
  if (compactNarrow) {
    prefixPaddingRight = '$1';
  } else if (compact) {
    prefixPaddingRight = '$1.5';
  }

  const hitSlop = compactNarrow ? 4 : 6;
  const prefixWidth = compactNarrow ? '36%' : '34%';
  const unitWidth = compactNarrow ? '32%' : '28%';
  return (
    <XStack
      testID={testID}
      gap="$1"
      alignItems="center"
      {...(compact && { flex: 1, minWidth: 0 })}
      {...(wrapPrefix && { flexWrap: 'wrap' })}
    >
      <SizableText
        size={compactNarrow ? '$bodySm' : '$bodyMd'}
        color={compactNarrow ? '$textSubdued' : '$text'}
        numberOfLines={1}
        flexShrink={0}
        maxFontSizeMultiplier={compact ? 1.2 : undefined}
        {...(compact && !wrapPrefix && { maxWidth: prefixWidth })}
        {...(wrapPrefix && { width: '100%', ellipsizeMode: 'middle' })}
        paddingRight={prefixPaddingRight}
      >
        {fromTokenInfo ? `1 ${currency.from} =${compact ? '' : ' '}` : '-'}
      </SizableText>
      {compact ? (
        <CompactRateNumberInput
          key={rateKey}
          testID="swap-currency-input"
          accessibilityLabel={
            accessibilityLabel
              ? `${accessibilityLabel} (${currency.from}/${currency.to})`
              : `${currency.from}/${currency.to}`
          }
          boxTestID={testID ? `${testID}-input-box` : undefined}
          loadingTestID="swap-twap-rate-loading"
          value={inputRate ?? ''}
          editable={editable}
          loading={loading}
          fontSize={getFontSize('$headingXl')}
          onChangeText={onChangeText}
          onFocus={onFocus}
          onBlur={onBlur}
        />
      ) : (
        <XStack
          flex={1}
          minWidth={0}
          alignItems="center"
          testID={testID ? `${testID}-input-box` : undefined}
        >
          <Input
            ref={rateRef}
            onTouchStart={onTouchStart}
            testID="swap-currency-input"
            key={rateKey}
            autoScrollToTop={false}
            selection={
              platformEnv.isNativeAndroid && !rateFocused
                ? { start: 0, end: 0 }
                : undefined
            }
            keyboardType="decimal-pad"
            fontSize={getFontSize('$heading3xl')}
            fontWeight="600"
            height="$14"
            size="large"
            editable={editable}
            onFocus={() => {
              if (platformEnv.isNativeAndroid) setRateFocused(true);
              onFocus?.();
            }}
            onBlur={() => {
              if (platformEnv.isNativeAndroid) setRateFocused(false);
              onBlur?.();
            }}
            focusVisibleStyle={undefined}
            containerProps={{ flex: 1, borderWidth: 0 }}
            onChangeText={onChangeText}
            textAlign="right"
            value={inputRate ?? ''}
            placeholder={editable === false ? '--' : '0.0'}
          />
        </XStack>
      )}
      {toTokenInfo ? (
        <ReverseButton
          testID={testID ? `${testID}-reverse` : undefined}
          {...(compact && {
            accessibilityLabel: `${intl.formatMessage({ id: ETranslations.global_switch })} ${currency.to}/${currency.from}`,
            focusable: true,
            bg: '$transparent',
            borderWidth: 0,
            borderRadius: '$1',
            p: '$0',
            focusVisibleStyle: {
              outlineColor: '$focusRing',
              outlineWidth: 2,
              outlineStyle: 'solid',
            },
            maxWidth: wrapPrefix ? '48%' : unitWidth,
            minHeight: 36,
            hitSlop: { top: 6, bottom: 6, left: hitSlop, right: hitSlop },
          })}
          cursor="pointer"
          gap="$1"
          onPress={(event) => {
            event?.stopPropagation?.();
            onReverseChange(!reverse);
          }}
          alignItems="center"
          justifyContent="center"
        >
          <SizableText
            size={compactNarrow ? '$bodySm' : '$bodyMd'}
            maxFontSizeMultiplier={compact ? 1.2 : undefined}
            {...(compact && { flexShrink: 1, numberOfLines: 1 })}
          >
            {currency.to}
          </SizableText>
          <Icon name="RepeatOutline" size="$2.5" />
        </ReverseButton>
      ) : null}
    </XStack>
  );
};

export default LimitRateInput;
