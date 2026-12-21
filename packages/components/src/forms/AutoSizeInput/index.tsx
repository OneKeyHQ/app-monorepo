import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { type LayoutChangeEvent, useWindowDimensions } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { BRAND_FONT_NATIVE_FAMILY } from '../../hocs/Provider/fonts/brandFont';
import { useMedia, useTheme } from '../../hooks/useStyle';
import { SizableText } from '../../primitives/SizeableText';
import { Stack } from '../../primitives/Stack';
import { webFontFamily } from '../../utils/webFontFamily';

import { exceedsEditPrecision } from './amountEditor';
import {
  estimateTextWidthPx,
  sanitizeAmountInputText,
} from './amountInputTextUtils';
import { AutoSizeInput as AutoSizeInputField } from './AutoSizeInput';

import type {
  IAutoSizeInputProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';
import type { IElement } from '../../types';

export type {
  IAutoSizeExternalInput,
  IAutoSizeInputProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';
export type { IAmountEditor } from './useAmountEditor';
export { useAmountEditor, useAmountInputEditor } from './useAmountEditor';

const INLINE_SYMBOL_MAX_LENGTH = 8;
const WRAPPED_SYMBOL_FONT_SCALE = 0.5;
const WRAPPED_SYMBOL_MIN_FONT_SIZE = 14;
const WRAPPED_SYMBOL_MAX_FONT_SIZE = 24;
const WRAPPED_SYMBOL_HORIZONTAL_PADDING_PX = 16;
const WRAPPED_SYMBOL_BREAK_CHARS = new Set([' ', '-', '_', '/', '.']);
const AMOUNT_FONT_FAMILY = platformEnv.isNative
  ? BRAND_FONT_NATIVE_FAMILY.medium
  : webFontFamily;
// iOS-only hidden marker used to force a native prop delta without visible UI change.
const IOS_FORCE_WRITE_BACK_MARKER = '\u200B';

const stripIOSForceWriteBackMarker = (text: string) =>
  text.replace(/\u200B/g, '');

const makeIOSForceWriteBackPulseText = (text: string) =>
  `${text}${IOS_FORCE_WRITE_BACK_MARKER}`;

const getAmountFontSize = (length: number, scale = 1): number => {
  let size: number;
  if (length <= 4) size = 56;
  else if (length <= 7) size = 48;
  else if (length <= 10) size = 40;
  else if (length <= 14) size = 32;
  else if (length <= 18) size = 26;
  else if (length <= 22) size = 22;
  else if (length <= 28) size = 18;
  else size = 14;
  return Math.round(size * scale);
};

const normalizeTokenSymbol = (symbol?: string): string | undefined => {
  if (!symbol) {
    return undefined;
  }
  const normalizedSymbol = symbol.replace(/\s+/g, ' ').trim();
  if (!normalizedSymbol) {
    return undefined;
  }
  return normalizedSymbol;
};

const formatWrappedTokenSymbol = ({
  symbol,
  fontSize,
  maxWidthPx,
}: {
  symbol: string;
  fontSize: number;
  maxWidthPx: number;
}): string => {
  if (maxWidthPx <= 0 || estimateTextWidthPx(symbol, fontSize) <= maxWidthPx) {
    return symbol;
  }

  const lines: string[] = [];
  let remaining = symbol;

  while (remaining) {
    let fittingIndex = 0;
    let preferredBreakIndex = 0;

    for (let i = 0; i < remaining.length; i += 1) {
      const nextText = remaining.slice(0, i + 1);
      if (estimateTextWidthPx(nextText, fontSize) > maxWidthPx) {
        break;
      }

      fittingIndex = i + 1;
      if (WRAPPED_SYMBOL_BREAK_CHARS.has(remaining[i])) {
        preferredBreakIndex = i + 1;
      }
    }

    if (fittingIndex <= 0) {
      lines.push(remaining[0]);
      remaining = remaining.slice(1).trimStart();
    } else {
      const breakIndex =
        preferredBreakIndex > 0 ? preferredBreakIndex : fittingIndex;
      lines.push(remaining.slice(0, breakIndex).trim());
      remaining = remaining.slice(breakIndex).trimStart();
    }
  }

  return lines.join('\n');
};

const normalizeAutoSizeNativeColor = (color?: string): string | undefined => {
  if (!color || !platformEnv.isNativeAndroid) {
    return color;
  }

  const match = color.match(/^#([0-9a-fA-F]{8})$/);
  if (!match) {
    return color;
  }

  const hex = match[1];
  const rrggbb = hex.slice(0, 6);
  const aa = hex.slice(6, 8);

  return `#${aa}${rrggbb}`;
};

const getStableLayoutWidth = (
  event: LayoutChangeEvent,
  layoutTarget: IElement | null,
): number => {
  const measuredWidth = event.nativeEvent.layout.width;
  if (platformEnv.isNative) {
    return measuredWidth;
  }

  // React Native Web measures onLayout with getBoundingClientRect(), so an
  // ancestor's entry scale leaks into the reported width. offsetWidth keeps
  // auto-sizing tied to the transform-independent layout box.
  const offsetWidth = (
    layoutTarget as unknown as { offsetWidth?: unknown } | null
  )?.offsetWidth;
  return typeof offsetWidth === 'number' && offsetWidth > 0
    ? offsetWidth
    : measuredWidth;
};

export const AutoSizeInput = forwardRef<IAutoSizeInputRef, IAutoSizeInputProps>(
  function AutoSizeInput(
    {
      value: inputValue,
      onChangeText: onChange,
      validator,
      maxDecimals,
      trimExcessZeros,
      prefix: currencyLabel,
      suffix: tokenSymbol,
      inlineTextAlignMode,
      animated,
      autoSize = true,
      editor,
      maxFontSize: maxFontSizeProp,
      minFontSize: minFontSizeProp,
      fontSize: fixedFontSize,
      placeholder = '0',
      editable = true,
      keyboardType = 'decimal-pad',
      returnKeyType,
      onFocus,
      onBlur,
      onExternalInput,
      autoFocus,
      height,
      testID,
      accessibilityLabel,
    },
    ref,
  ) {
    const animation = animated ? 'typing' : 'instant';
    const inputAnimation = animated === undefined ? undefined : animation;
    const { md } = useMedia();
    const theme = useTheme();
    const fontSizeScale = md ? 1.2 : 1.5;
    const selectionColor =
      normalizeAutoSizeNativeColor(theme.bgPrimaryActive.val) ??
      theme.bgPrimaryActive.val;
    const backgroundColor = normalizeAutoSizeNativeColor(theme.transparent.val);
    const textColor = normalizeAutoSizeNativeColor(theme.text.val);
    const placeholderColor = normalizeAutoSizeNativeColor(
      theme.textDisabled.val,
    );

    const [layoutWidth, setLayoutWidth] = useState(0);
    const layoutTargetRef = useRef<IElement | null>(null);
    const [forcedNativeText, setForcedNativeText] = useState<string | null>(
      null,
    );
    const forceWriteBackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );
    const { width: windowWidth } = useWindowDimensions();
    const clearForceWriteBackTimer = useCallback(() => {
      if (forceWriteBackTimerRef.current) {
        clearTimeout(forceWriteBackTimerRef.current);
        forceWriteBackTimerRef.current = null;
      }
    }, []);

    useEffect(
      () => () => clearForceWriteBackTimer(),
      [clearForceWriteBackTimer],
    );

    useEffect(() => {
      if (!platformEnv.isNativeIOS) {
        return;
      }
      // Parent controlled value updated, drop local one-shot override.
      setForcedNativeText((prev) => {
        if (prev === null) {
          return prev;
        }
        const normalizedPrev = stripIOSForceWriteBackMarker(prev);
        return normalizedPrev === inputValue ? null : prev;
      });
    }, [inputValue]);

    const forceNativeTextWriteBack = useCallback(
      (nextText: string, keepOverride = true) => {
        clearForceWriteBackTimer();
        const pulseText = makeIOSForceWriteBackPulseText(nextText);
        setForcedNativeText(pulseText);
        forceWriteBackTimerRef.current = setTimeout(() => {
          setForcedNativeText(keepOverride ? nextText : null);
          forceWriteBackTimerRef.current = null;
        }, 0);
      },
      [clearForceWriteBackTimer],
    );

    const handleChangeText = useCallback(
      (text: string) => {
        const sanitizedText = sanitizeAmountInputText(text);
        if (
          sanitizedText === undefined ||
          exceedsEditPrecision(inputValue, sanitizedText, maxDecimals) ||
          (validator && !validator(sanitizedText)) ||
          onChange?.(sanitizedText) === false
        ) {
          if (platformEnv.isNativeIOS) {
            forceNativeTextWriteBack(inputValue, false);
          }
          return false;
        }

        // iOS native input can keep stale text when parent value does not change.
        // Force a pulse write-back so native receives a prop change every time.
        if (platformEnv.isNativeIOS && sanitizedText !== text) {
          forceNativeTextWriteBack(sanitizedText);
        } else {
          clearForceWriteBackTimer();
          setForcedNativeText((prev) => (prev === null ? prev : null));
        }
        return true;
      },
      [
        maxDecimals,
        clearForceWriteBackTimer,
        forceNativeTextWriteBack,
        inputValue,
        onChange,
        validator,
      ],
    );

    const handleInputLayout = useCallback((event: LayoutChangeEvent) => {
      const nextWidth = Math.round(
        getStableLayoutWidth(event, layoutTargetRef.current),
      );
      if (nextWidth > 0) {
        setLayoutWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
    }, []);

    // Android keeps using the controlled value directly; pulse write-back is iOS-only.
    const effectiveValueRaw = platformEnv.isNativeIOS
      ? (forcedNativeText ?? inputValue)
      : inputValue;
    const effectiveValue = platformEnv.isNativeIOS
      ? stripIOSForceWriteBackMarker(effectiveValueRaw)
      : effectiveValueRaw;
    const normalizedTokenSymbol = useMemo(
      () => normalizeTokenSymbol(tokenSymbol),
      [tokenSymbol],
    );
    const shouldWrapTokenSymbol =
      (normalizedTokenSymbol?.length ?? 0) > INLINE_SYMBOL_MAX_LENGTH;
    const inlineTokenSymbol = shouldWrapTokenSymbol
      ? undefined
      : normalizedTokenSymbol;

    // Default keeps the original full-size ramp; callers can cap it (maxFontSizeProp).
    const maxFontSize = autoSize
      ? (maxFontSizeProp ?? fixedFontSize ?? Math.round(56 * fontSizeScale))
      : (fixedFontSize ?? maxFontSizeProp ?? 28);
    const availableInlineWidth = Math.max(
      Math.floor(layoutWidth || windowWidth || 0),
      0,
    );
    const isCompactInlineWidth =
      md && availableInlineWidth > 0 && availableInlineWidth < 360;
    const minFontSize = !autoSize
      ? maxFontSize
      : Math.min(
          minFontSizeProp ??
            Math.round((isCompactInlineWidth ? 12 : 14) * fontSizeScale),
          maxFontSize,
        );
    const fontSize = !autoSize
      ? maxFontSize
      : Math.max(
          minFontSize,
          Math.min(
            getAmountFontSize(effectiveValue?.length || 0, fontSizeScale),
            maxFontSize,
          ),
        );
    const wrappedSymbolFontSize = Math.max(
      WRAPPED_SYMBOL_MIN_FONT_SIZE,
      Math.min(
        Math.round(fontSize * WRAPPED_SYMBOL_FONT_SCALE),
        WRAPPED_SYMBOL_MAX_FONT_SIZE,
      ),
    );
    const wrappedTokenSymbolMaxWidthPx =
      availableInlineWidth > 0
        ? Math.max(
            availableInlineWidth - WRAPPED_SYMBOL_HORIZONTAL_PADDING_PX,
            0,
          )
        : 0;
    const wrappedTokenSymbol = useMemo(() => {
      if (!shouldWrapTokenSymbol || !normalizedTokenSymbol) {
        return undefined;
      }
      return formatWrappedTokenSymbol({
        symbol: normalizedTokenSymbol,
        fontSize: wrappedSymbolFontSize,
        maxWidthPx: wrappedTokenSymbolMaxWidthPx,
      });
    }, [
      normalizedTokenSymbol,
      shouldWrapTokenSymbol,
      wrappedSymbolFontSize,
      wrappedTokenSymbolMaxWidthPx,
    ]);
    const inlinePrefixGapPx = 0;
    const inlineSuffixGapPx = Math.max(
      4,
      Math.ceil(estimateTextWidthPx(' ', fontSize)),
    );
    // Keep one unified value prop for web/native. An empty value stays empty on
    // every platform so the native placeholder draws the "0": seeding a literal
    // "0" made the first keystroke render as "01" until JS normalized it.
    const autoSizeValue = effectiveValueRaw;

    return (
      <Stack
        ref={layoutTargetRef}
        alignItems="center"
        width="100%"
        onLayout={handleInputLayout}
      >
        <AutoSizeInputField
          ref={ref}
          autoSize={autoSize}
          testID={testID}
          accessibilityLabel={accessibilityLabel}
          autoFocus={autoFocus}
          height={height}
          maxDecimals={maxDecimals}
          trimExcessZeros={trimExcessZeros}
          value={autoSizeValue}
          fontSize={fontSize}
          maxFontSize={maxFontSize}
          minFontSize={minFontSize}
          availableInlineWidth={availableInlineWidth}
          isInlineWidthMeasured={layoutWidth > 0}
          inlineTextAlignMode={inlineTextAlignMode}
          inputAnimation={inputAnimation}
          editor={editor}
          currencyLabel={currencyLabel}
          inlineTokenSymbol={inlineTokenSymbol}
          inlinePrefixGapPx={inlinePrefixGapPx}
          inlineSuffixGapPx={inlineSuffixGapPx}
          fontFamily={
            !autoSize && platformEnv.isNative
              ? BRAND_FONT_NATIVE_FAMILY.semibold
              : AMOUNT_FONT_FAMILY
          }
          selectionColor={selectionColor}
          onChangeText={handleChangeText}
          placeholder={placeholder}
          editable={editable}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onFocus={onFocus}
          onBlur={onBlur}
          textColor={textColor}
          placeholderColor={placeholderColor}
          backgroundColor={backgroundColor}
          onExternalInput={onExternalInput}
        />
        {wrappedTokenSymbol ? (
          <SizableText
            color="$text"
            fontWeight="500"
            textAlign="center"
            alignSelf="center"
            maxWidth={wrappedTokenSymbolMaxWidthPx || (md ? '92%' : '96%')}
            mt="$1"
            lineHeight={Math.ceil(wrappedSymbolFontSize * 1.2)}
            fontFamily={AMOUNT_FONT_FAMILY}
            fontSize={wrappedSymbolFontSize}
          >
            {wrappedTokenSymbol}
          </SizableText>
        ) : null}
      </Stack>
    );
  },
);
