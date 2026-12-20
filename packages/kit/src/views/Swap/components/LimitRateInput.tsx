import { useMemo, useRef, useState } from 'react';

import {
  Icon,
  Input,
  SizableText,
  Spinner,
  Stack,
  XStack,
  getFontSize,
} from '@onekeyhq/components';
import type { IInputRef } from '@onekeyhq/components';
import type { ISwapTokenBase } from '@onekeyhq/shared/types/swap/types';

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

interface ILimitRateInputProps {
  fromTokenInfo?: ISwapTokenBase;
  toTokenInfo?: ISwapTokenBase;
  onChangeText: (text: string) => void;
  onReverseChange: (reverse: boolean) => void;
  reverse: boolean;
  inputRate?: string;
  compact?: boolean;
  narrow?: boolean;
  loading?: boolean;
  editable?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
}

const LimitRateInput = ({
  fromTokenInfo,
  toTokenInfo,
  onChangeText,
  onReverseChange,
  reverse,
  inputRate,
  compact,
  narrow,
  loading,
  editable,
  onFocus,
  onBlur,
  testID,
}: ILimitRateInputProps) => {
  const inputRef = useRef<IInputRef>(null);
  const [inputBoxWidth, setInputBoxWidth] = useState(0);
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
  const baseFontSize = getFontSize(compact ? '$headingXl' : '$heading3xl');
  const resolvedFontSize = compactNarrow
    ? resolveCompactRateFontSize({
        text: inputRate,
        availableWidth: inputBoxWidth,
        defaultFontSize: baseFontSize,
      })
    : baseFontSize;

  let prefixPaddingRight: '$1' | '$1.5' | '$3' = '$3';
  if (compactNarrow) {
    prefixPaddingRight = '$1';
  } else if (compact) {
    prefixPaddingRight = '$1.5';
  }

  let reverseChipProps:
    | {
        maxWidth: '24%' | '28%';
        minHeight: number;
        hitSlop: { top: number; bottom: number; left: number; right: number };
      }
    | undefined;
  if (compactNarrow) {
    reverseChipProps = {
      maxWidth: '24%',
      minHeight: 36,
      hitSlop: { top: 6, bottom: 6, left: 4, right: 4 },
    };
  } else if (compact) {
    reverseChipProps = {
      maxWidth: '28%',
      minHeight: 36,
      hitSlop: { top: 6, bottom: 6, left: 6, right: 6 },
    };
  }

  return (
    <XStack
      testID={testID}
      gap="$1"
      alignItems="center"
      {...(compact && { flex: 1, minWidth: 0 })}
    >
      <SizableText
        size="$bodyMd"
        color={compactNarrow ? '$textSubdued' : '$text'}
        numberOfLines={1}
        flexShrink={0}
        maxFontSizeMultiplier={compact ? 1.2 : undefined}
        {...(compact && { maxWidth: compactNarrow ? '28%' : '34%' })}
        paddingRight={prefixPaddingRight}
      >
        {fromTokenInfo ? `1 ${currency.from} = ` : '-'}
      </SizableText>
      <XStack
        flex={1}
        minWidth={0}
        alignItems="center"
        testID={testID ? `${testID}-input-box` : undefined}
        onLayout={
          compactNarrow
            ? (event) => {
                const nextWidth = Math.floor(event.nativeEvent.layout.width);
                setInputBoxWidth((prev) =>
                  prev === nextWidth ? prev : nextWidth,
                );
              }
            : undefined
        }
      >
        <Input
          ref={inputRef}
          testID="swap-currency-input"
          key={`${currency.from}-${currency.to}`}
          autoScrollTopDelayMs={2500}
          keyboardType="decimal-pad"
          fontSize={resolvedFontSize}
          fontWeight="600"
          height={compact ? 36 : '$14'}
          size={compact ? 'small' : 'large'}
          maxFontSizeMultiplier={compact ? 1.2 : undefined}
          {...(compact && {
            px: '$0',
            fontFamily: '$body',
            opacity: loading ? 0 : 1,
          })}
          editable={editable}
          onFocus={onFocus}
          onBlur={onBlur}
          focusVisibleStyle={undefined}
          containerProps={{
            flex: 1,
            borderWidth: 0,
            ...(compact && { minWidth: 0, bg: 'transparent' }),
          }}
          onChangeText={onChangeText}
          textAlign="right"
          value={inputRate ?? ''}
          placeholder={editable === false ? '--' : '0.0'}
        />
        {loading ? (
          <Stack
            position="absolute"
            right="$1"
            pointerEvents="none"
            testID="swap-twap-rate-loading"
          >
            <Spinner size="small" color="$iconSubdued" />
          </Stack>
        ) : null}
      </XStack>
      {toTokenInfo ? (
        <XStack
          testID={testID ? `${testID}-reverse` : undefined}
          {...reverseChipProps}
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
            size="$bodyMd"
            maxFontSizeMultiplier={compact ? 1.2 : undefined}
            {...(compact && { flexShrink: 1, numberOfLines: 1 })}
          >
            {currency.to}
          </SizableText>
          <Icon name="RepeatOutline" size="$2.5" />
        </XStack>
      ) : null}
    </XStack>
  );
};

export default LimitRateInput;
