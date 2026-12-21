import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import { SizableText } from '../../primitives/SizeableText';
import { Stack, XStack } from '../../primitives/Stack';
import { webFontFamily } from '../../utils/webFontFamily';
import { Input } from '../Input';

import { formatAmountInput } from './amountEditor';
import { estimateTextWidthPx } from './amountInputTextUtils';
import { AnimatedAmountText } from './AnimatedAmountText';
import { useWebAmountEditing } from './useWebAmountEditing';

import type {
  IAutoSizeFieldProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';
import type { TextInputInstance } from 'react-native';

const containerProps = {
  width: '100%',
  borderWidth: 0,
  bg: 'transparent',
} as const;
const contentsStyle = { display: 'contents' } as const;

let webTextMeasureCanvas: HTMLCanvasElement | null = null;

const measureInlineTextWidthPx = (
  text: string,
  fontSize: number,
  fontWeight = 500,
  measurementRevision = 0,
  advanceOnly = false,
) => {
  void measurementRevision;
  if (typeof document !== 'undefined') {
    webTextMeasureCanvas ??= document.createElement('canvas');
    const context = webTextMeasureCanvas.getContext('2d');
    if (context) {
      context.font = `${fontWeight} ${fontSize}px ${webFontFamily}`;
      const metrics = context.measureText(text);
      if (advanceOnly) return metrics.width;
      const visualWidth =
        metrics.actualBoundingBoxLeft !== undefined &&
        metrics.actualBoundingBoxRight !== undefined
          ? metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
          : 0;
      return Math.ceil(Math.max(metrics.width, visualWidth));
    }
  }

  return estimateTextWidthPx(text, fontSize);
};

const INLINE_WIDTH_SAFETY_PX = 8;

// containerProps.minWidth beats width and maxWidth in CSS, so the box never
// renders narrower than this. Budgeting without the floor under-counts a
// narrow amount and lets the suffix symbol overflow (OK-63548).
const getInlineAmountBoxWidthPx = (
  measuredAmountWidthPx: number,
  fontSize: number,
) =>
  Math.max(
    Math.ceil(measuredAmountWidthPx + Math.max(18, Math.round(fontSize * 0.5))),
    Math.ceil(fontSize * 1.2),
  );

function getInlineContentWidthPx({
  text,
  fontSize,
  currencyLabel,
  inlineTokenSymbol,
  inlinePrefixGapPx,
  inlineSuffixGapPx,
  measurementRevision,
}: {
  text: string;
  fontSize: number;
  currencyLabel?: string;
  inlineTokenSymbol?: string;
  inlinePrefixGapPx: number;
  inlineSuffixGapPx: number;
  measurementRevision: number;
}) {
  const amountWidthPx = getInlineAmountBoxWidthPx(
    measureInlineTextWidthPx(text, fontSize, 500, measurementRevision),
    fontSize,
  );
  const prefixWidthPx = currencyLabel
    ? Math.ceil(
        measureInlineTextWidthPx(
          currencyLabel,
          fontSize,
          500,
          measurementRevision,
        ),
      )
    : 0;
  const suffixWidthPx = inlineTokenSymbol
    ? Math.ceil(
        measureInlineTextWidthPx(
          inlineTokenSymbol,
          fontSize,
          500,
          measurementRevision,
        ),
      )
    : 0;

  return (
    amountWidthPx +
    prefixWidthPx +
    suffixWidthPx +
    (currencyLabel ? inlinePrefixGapPx : 0) +
    (inlineTokenSymbol ? inlineSuffixGapPx : 0) +
    Math.max(8, Math.round(fontSize * 0.16)) +
    INLINE_WIDTH_SAFETY_PX
  );
}

function getFittedInlineFontSize({
  text,
  fontSize,
  minFontSize,
  availableInlineWidth,
  currencyLabel,
  inlineTokenSymbol,
  inlinePrefixGapPx,
  inlineSuffixGapPx,
  measurementRevision,
}: {
  text: string;
  fontSize: number;
  minFontSize: number;
  availableInlineWidth: number;
  currencyLabel?: string;
  inlineTokenSymbol?: string;
  inlinePrefixGapPx: number;
  inlineSuffixGapPx: number;
  measurementRevision: number;
}) {
  if (availableInlineWidth <= 0) {
    return fontSize;
  }

  const minimumFontSize = Math.max(12, Math.min(fontSize, minFontSize));
  let nextFontSize = fontSize;
  while (nextFontSize > minimumFontSize) {
    const contentWidthPx = getInlineContentWidthPx({
      text,
      fontSize: nextFontSize,
      currencyLabel,
      inlineTokenSymbol,
      inlinePrefixGapPx,
      inlineSuffixGapPx,
      measurementRevision,
    });
    if (contentWidthPx <= availableInlineWidth) {
      return nextFontSize;
    }
    nextFontSize -= 1;
  }

  return minimumFontSize;
}

export const AutoSizeInput = forwardRef<IAutoSizeInputRef, IAutoSizeFieldProps>(
  (
    {
      value: canonicalValue,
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
      fontSize,
      minFontSize,
      availableInlineWidth,
      isInlineWidthMeasured = true,
      inlineTextAlignMode = 'auto',
      inputAnimation,
      currencyLabel,
      inlineTokenSymbol,
      inlinePrefixGapPx,
      inlineSuffixGapPx,
      fontFamily,
      selectionColor,
      onChangeText,
      placeholder,
      editable,
      keyboardType,
      onFocus,
      onBlur,
      placeholderColor,
      ..._nativeOnlyProps
    }: IAutoSizeFieldProps,
    ref,
  ) => {
    const inputRef = useRef<TextInputInstance>(null);
    const reducedMotion = useReducedMotion();
    const value = formatAmountInput(canonicalValue);
    const { container, handleText } = useWebAmountEditing({
      value,
      editable,
      maxDecimals,
      trimExcessZeros,
      commitIdenticalPaste,
      keyboardType,
      onChangeText,
    });

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          inputRef.current?.focus();
        },
        blur: () => {
          inputRef.current?.blur();
        },
      }),
      [],
    );

    const [webFontMeasureVersion, setWebFontMeasureVersion] = useState(0);

    useEffect(() => {
      if (typeof document === 'undefined') {
        return undefined;
      }

      const fontSet = document.fonts;
      if (!fontSet) {
        return undefined;
      }

      let isUnmounted = false;
      const refreshMeasurement = () => {
        if (!isUnmounted) {
          setWebFontMeasureVersion((prev) => prev + 1);
        }
      };

      void fontSet.ready.then(refreshMeasurement);
      fontSet.addEventListener?.('loadingdone', refreshMeasurement);
      fontSet.addEventListener?.('loadingerror', refreshMeasurement);

      return () => {
        isUnmounted = true;
        fontSet.removeEventListener?.('loadingdone', refreshMeasurement);
        fontSet.removeEventListener?.('loadingerror', refreshMeasurement);
      };
    }, []);

    const inlineMeasureText = value || placeholder || '0';
    const effectiveFontSize = !autoSize
      ? fontSize
      : getFittedInlineFontSize({
          text: inlineMeasureText,
          fontSize,
          minFontSize,
          availableInlineWidth,
          currencyLabel,
          inlineTokenSymbol,
          inlinePrefixGapPx,
          inlineSuffixGapPx,
          measurementRevision: webFontMeasureVersion,
        });
    const inlineMeasuredAmountWidthPx = measureInlineTextWidthPx(
      inlineMeasureText,
      effectiveFontSize,
      500,
      webFontMeasureVersion,
    );
    const inlineInputBufferPx = Math.max(
      18,
      Math.round(effectiveFontSize * 0.5),
    );
    const inlineAmountTextWidthPx = Math.ceil(
      inlineMeasuredAmountWidthPx + inlineInputBufferPx,
    );
    const inlinePrefixTextWidthPx = currencyLabel
      ? Math.ceil(
          measureInlineTextWidthPx(
            currencyLabel,
            effectiveFontSize,
            500,
            webFontMeasureVersion,
          ),
        )
      : 0;
    const inlineSuffixTextWidthPx = inlineTokenSymbol
      ? Math.ceil(
          measureInlineTextWidthPx(
            inlineTokenSymbol,
            effectiveFontSize,
            500,
            webFontMeasureVersion,
          ),
        )
      : 0;
    // Same floor as containerProps.minWidth below: min-width beats width in
    // CSS, so the trailing-space math must use the width the box renders at.
    const inlineInputMinWidthPx = Math.ceil(effectiveFontSize * 1.2);
    const inlineInputWidthPx = getInlineAmountBoxWidthPx(
      inlineMeasuredAmountWidthPx,
      effectiveFontSize,
    );
    const inlineInputSlackPx = Math.max(
      inlineInputWidthPx - inlineAmountTextWidthPx,
      0,
    );
    const desktopInlineReservedWidthPx =
      inlinePrefixTextWidthPx +
      inlineSuffixTextWidthPx +
      (currencyLabel ? inlinePrefixGapPx : 0) +
      (inlineTokenSymbol ? inlineSuffixGapPx : 0) +
      Math.max(8, Math.round(effectiveFontSize * 0.16));
    const inlineInputMaxWidth =
      inlineTokenSymbol || currencyLabel
        ? `calc(100% - ${desktopInlineReservedWidthPx}px)`
        : '100%';
    const desktopPrefixOffset = Math.max(
      2,
      Math.round(effectiveFontSize * 0.05),
    );
    const desktopInlineSymbolOffset = Math.max(
      2,
      Math.round(effectiveFontSize * 0.04),
    );
    const hasPrefix = !!currencyLabel;
    const hasSuffix = !!inlineTokenSymbol;
    // Keep the caret on the left of the placeholder in both token and fiat
    // mode (OK-63413): a right-aligned suffix layout parked the empty-state
    // caret after the "0" while the fiat prefix layout parked it before.
    const desktopAmountTextAlign: 'center' | 'left' =
      hasPrefix || hasSuffix ? 'left' : 'center';

    // The input box keeps a trailing caret/measurement buffer after the
    // digits. With the amount left-aligned that buffer would sit between the
    // digits and the suffix symbol, so pull the suffix back over it to keep
    // the visual gap at inlineSuffixGapPx. Skip this when maxWidth shrinks the
    // input below its natural width: the digits then scroll inside the box and
    // a negative margin would overlap them.
    const inlineInputTrailingSpacePx = Math.max(
      inlineInputWidthPx - Math.ceil(inlineMeasuredAmountWidthPx),
      0,
    );
    // Until the container is measured, availableInlineWidth is only the
    // window width, so treat the box as possibly clamped by maxWidth.
    const isInlineInputShrunk =
      !isInlineWidthMeasured ||
      (availableInlineWidth > 0 &&
        inlineInputWidthPx >
          availableInlineWidth - desktopInlineReservedWidthPx);
    const desktopSuffixMarginLeftPx =
      hasSuffix && !isInlineInputShrunk
        ? inlineSuffixGapPx - inlineInputTrailingSpacePx
        : inlineSuffixGapPx;

    let desktopInlineRowOffsetPx = 0;
    if (inlineTextAlignMode === 'center' || hasSuffix) {
      // Suffix mode already folds the trailing buffer into the suffix margin,
      // so the row's box matches its visible content and centers as-is.
      desktopInlineRowOffsetPx = 0;
    } else if (desktopAmountTextAlign === 'left') {
      desktopInlineRowOffsetPx = Math.round(inlineInputSlackPx / 2);
    }

    const hasSmallWidth =
      availableInlineWidth > 0 &&
      availableInlineWidth < Math.ceil(effectiveFontSize);

    const showAnimatedInput =
      inputAnimation === 'typing' && !isInlineInputShrunk && !reducedMotion;
    const animatedCharacterWidths = showAnimatedInput
      ? Object.fromEntries(
          Array.from(new Set(value || placeholder || '0'), (char) => [
            char,
            measureInlineTextWidthPx(
              char,
              effectiveFontSize,
              500,
              webFontMeasureVersion,
              true,
            ),
          ]),
        )
      : undefined;
    const rowStyle = useMemo(
      () =>
        desktopInlineRowOffsetPx && !hasSmallWidth
          ? { transform: [{ translateX: desktopInlineRowOffsetPx }] }
          : undefined,
      [desktopInlineRowOffsetPx, hasSmallWidth],
    );
    const slotStyle = useMemo(
      () => ({
        position: 'relative' as const,
        width: autoSize ? inlineInputWidthPx : '100%',
        flexShrink: 1,
        minWidth: inlineInputMinWidthPx,
        maxWidth: inlineInputMaxWidth,
        transition: showAnimatedInput
          ? 'width 200ms cubic-bezier(0.215, 0.61, 0.355, 1)'
          : undefined,
      }),
      [
        autoSize,
        inlineInputWidthPx,
        inlineInputMinWidthPx,
        inlineInputMaxWidth,
        showAnimatedInput,
      ],
    );
    const amountInput = (
      <Input
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        autoFocus={autoFocus}
        ref={inputRef}
        // Request the browser keypad without normalizing locale punctuation
        // in Input before the amount editor receives the actual text.
        inputMode={keyboardType === 'number-pad' ? 'numeric' : 'decimal'}
        editable={editable}
        fontSize={effectiveFontSize}
        fontWeight={autoSize ? '500' : (fontWeight ?? '600')}
        fontFamily={fontFamily}
        color={showAnimatedInput ? 'transparent' : '$text'}
        unstyled
        borderWidth={0}
        bg="transparent"
        p="$0"
        px="$0"
        pl="$0"
        pr="$0"
        h={height ?? Math.ceil(effectiveFontSize * 1.4)}
        size="large"
        focusVisibleStyle={undefined}
        placeholder={placeholder ?? '0'}
        placeholderTextColor={
          showAnimatedInput
            ? 'transparent'
            : (placeholderColor ?? '$textDisabled')
        }
        value={value}
        onChangeText={handleText}
        textAlign={autoSize ? desktopAmountTextAlign : (textAlign ?? 'left')}
        containerProps={containerProps}
        selectionColor={selectionColor}
        cursorColor={selectionColor}
        caretColor={selectionColor}
        {...({
          onFocus: (event: { target: HTMLInputElement }) => {
            onFocus?.(event as never);
            if (value === '0') {
              const { target } = event;
              requestAnimationFrame(() => {
                target.setSelectionRange(1, 1);
              });
            }
          },
          onBlur: (event: { target: HTMLInputElement }) => {
            onBlur?.(event as never);
          },
          onClick: (e: { target: HTMLInputElement }) => {
            if (value === '0') {
              e.target.setSelectionRange(1, 1);
            }
          },
          onKeyUp: (e: { target: HTMLInputElement }) => {
            if (value === '0') {
              e.target.setSelectionRange(1, 1);
            }
          },
          onSelect: (e: { target: HTMLInputElement }) => {
            if (value === '0' && e.target.selectionStart !== 1) {
              e.target.setSelectionRange(1, 1);
            }
          },
        } as any)}
      />
    );

    return (
      <div ref={container} style={contentsStyle}>
        <XStack
          width="100%"
          alignItems="center"
          justifyContent="center"
          overflow="hidden"
          style={rowStyle}
        >
          {currencyLabel ? (
            <SizableText
              color="$text"
              fontWeight="500"
              lineHeight={Math.ceil(effectiveFontSize * 1.4)}
              fontFamily={fontFamily}
              fontSize={effectiveFontSize}
              marginRight={inlinePrefixGapPx}
              mt={desktopPrefixOffset}
            >
              {currencyLabel}
            </SizableText>
          ) : null}
          <div style={slotStyle}>
            {amountInput}
            {animatedCharacterWidths ? (
              <Stack
                position="absolute"
                top={0}
                bottom={0}
                left={0}
                right={0}
                pointerEvents="none"
                aria-hidden
              >
                <AnimatedAmountText
                  value={value}
                  fontFamily={fontFamily}
                  fontSize={effectiveFontSize}
                  availableWidth={inlineInputWidthPx}
                  lineHeight={Math.ceil(effectiveFontSize * 1.4)}
                  align={desktopAmountTextAlign}
                  characterWidths={animatedCharacterWidths}
                  placeholder={placeholder ?? '0'}
                />
              </Stack>
            ) : null}
          </div>
          {inlineTokenSymbol ? (
            <SizableText
              color="$text"
              fontWeight="500"
              lineHeight={Math.ceil(effectiveFontSize * 1.4)}
              fontFamily={fontFamily}
              fontSize={effectiveFontSize}
              marginLeft={desktopSuffixMarginLeftPx}
              mt={desktopInlineSymbolOffset}
              numberOfLines={1}
            >
              {inlineTokenSymbol}
            </SizableText>
          ) : null}
        </XStack>
      </div>
    );
  },
);

AutoSizeInput.displayName = 'AutoSizeInput';
