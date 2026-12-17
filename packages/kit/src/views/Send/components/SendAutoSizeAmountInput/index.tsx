import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { type LayoutChangeEvent, useWindowDimensions } from 'react-native';

import {
  Icon,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import type {
  IElement,
  IInputProps,
  ISizableTextProps,
  IStackProps,
} from '@onekeyhq/components';
import { BRAND_FONT_NATIVE_FAMILY } from '@onekeyhq/components/src/hocs/Provider/fonts/brandFont';
import { webFontFamily } from '@onekeyhq/components/src/utils/webFontFamily';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { NUMBER_FORMATTER } from '@onekeyhq/shared/src/utils/numberUtils';

import { sanitizeAmountInputText } from './amountInputTextUtils';
import { AutoSizeInput } from './AutoSizeInput';

import type {
  IAutoSizeInputProps,
  IAutoSizeInputRef,
} from './AutoSizeInput.types';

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

// Size token \u2192 the Skeleton variant whose total height matches that token's
// lineHeight (the Skeleton statics are built on that contract).
const VALUE_SIZE_SKELETONS: Record<
  string,
  (props: { children?: React.ReactNode }) => React.ReactNode
> = {
  '$bodySm': Skeleton.BodySm,
  '$bodyMd': Skeleton.BodyMd,
  '$bodyMdMedium': Skeleton.BodyMd,
  '$bodyLg': Skeleton.BodyLg,
  '$bodyLgMedium': Skeleton.BodyLg,
  '$headingSm': Skeleton.HeadingSm,
  '$headingMd': Skeleton.HeadingMd,
  '$headingLg': Skeleton.HeadingLg,
  '$headingXl': Skeleton.HeadingXl,
  '$heading2xl': Skeleton.Heading2Xl,
};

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

const estimateTextWidthPx = (text: string, fontSize: number) => {
  let width = 0;
  for (const char of text) {
    if (/[0-9]/.test(char)) {
      width += fontSize * 0.58;
    } else if (/[A-Z]/.test(char)) {
      width += fontSize * 0.62;
    } else if (/[a-z]/.test(char)) {
      width += fontSize * 0.52;
    } else if (char === ' ') {
      width += fontSize * 0.28;
    } else if (['.', ',', ':', ';'].includes(char)) {
      width += fontSize * 0.24;
    } else if (['+', '-'].includes(char)) {
      width += fontSize * 0.34;
    } else if (['$', '€', '¥', '£', '₹', '₿', 'Ξ'].includes(char)) {
      width += fontSize * 0.44;
    } else if (['(', ')', '[', ']'].includes(char)) {
      width += fontSize * 0.36;
    } else {
      width += fontSize * 0.56;
    }
  }
  return width;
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

export type ISendAmountAutoSizeInputRef = {
  focus: () => void;
  blur: () => void;
  focusPercentageButton: (percent: 25 | 50 | 75 | 100) => void;
};

type ISendAmountAutoSizeInputProps = {
  value?: string;
  onChange?: (value: string) => void;
  validator?: (value: string) => boolean;
  reversible?: boolean;
  tokenSymbol?: string;
  inlineTextAlignMode?: 'auto' | 'center';
  editor?: IAutoSizeInputProps['editor'];
  inputAnimation?: 'typing' | 'instant';
  // Cap the display font (in px). Defaults to the full 56*scale ramp; pass a
  // smaller value to line the amount up with a sibling hero.
  maxFontSize?: number;
  inputProps?: Omit<IInputProps, 'value' | 'onChangeText' | 'onChange'> & {
    loading?: boolean;
  };
  valueProps?: {
    value?: string;
    color?: string;
    // Typography of the converted-value line. Defaults to '$headingLg'.
    size?: ISizableTextProps['size'];
    onPress?: () => void;
    loading?: boolean;
    currency?: string;
    tokenSymbol?: string;
    formatter?: keyof typeof NUMBER_FORMATTER;
    moreComponent?: React.ReactNode;
  };
  extraContent?: React.ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
  // Paste and hardware keys for a read-only amount
  onExternalInput?: IAutoSizeInputProps['onExternalInput'];
} & Omit<IStackProps, 'onChange'>;

function SendAutoSizeAmountInputComponent(
  {
    inputProps,
    reversible,
    onChange,
    validator,
    value: controlledValue,
    valueProps,
    tokenSymbol,
    inlineTextAlignMode,
    inputAnimation,
    editor,
    maxFontSize: maxFontSizeProp,
    extraContent,
    onLayout,
    onExternalInput,
    ...rest
  }: ISendAmountAutoSizeInputProps,
  ref: React.Ref<ISendAmountAutoSizeInputRef>,
) {
  const { md } = useMedia();
  const theme = useTheme();
  const fontSizeScale = md ? 1.2 : 1.5;
  const selectionColor =
    normalizeAutoSizeNativeColor(theme.bgPrimaryActive.val) ??
    theme.bgPrimaryActive.val;
  const backgroundColor = normalizeAutoSizeNativeColor(theme.transparent.val);
  const textColor = normalizeAutoSizeNativeColor(theme.text.val);
  const placeholderColor = normalizeAutoSizeNativeColor(theme.textDisabled.val);

  const [layoutWidth, setLayoutWidth] = useState(0);
  const layoutTargetRef = useRef<IElement | null>(null);
  const autoSizeInputRef = useRef<IAutoSizeInputRef | null>(null);
  const [forcedNativeText, setForcedNativeText] = useState<string | null>(null);
  const forceWriteBackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const { width: windowWidth } = useWindowDimensions();
  const rootOnLayout = onLayout as
    | ((event: LayoutChangeEvent) => void)
    | undefined;

  useImperativeHandle(ref, () => ({
    focus: () => {
      autoSizeInputRef.current?.focus?.();
    },
    blur: () => {
      autoSizeInputRef.current?.blur?.();
    },
    focusPercentageButton: () => {},
  }));

  const inputValue = controlledValue ?? '';

  const clearForceWriteBackTimer = useCallback(() => {
    if (forceWriteBackTimerRef.current) {
      clearTimeout(forceWriteBackTimerRef.current);
      forceWriteBackTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearForceWriteBackTimer(), [clearForceWriteBackTimer]);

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
      if (validator && !validator(sanitizedText)) {
        if (platformEnv.isNativeIOS) {
          forceNativeTextWriteBack(inputValue, false);
        }
        return;
      }

      onChange?.(sanitizedText);

      // iOS native input can keep stale text when parent value does not change.
      // Force a pulse write-back so native receives a prop change every time.
      if (platformEnv.isNativeIOS && sanitizedText !== text) {
        forceNativeTextWriteBack(sanitizedText);
      } else {
        clearForceWriteBackTimer();
        setForcedNativeText((prev) => (prev === null ? prev : null));
      }
    },
    [
      clearForceWriteBackTimer,
      forceNativeTextWriteBack,
      inputValue,
      onChange,
      validator,
    ],
  );

  const handleInputLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = Math.round(
        getStableLayoutWidth(event, layoutTargetRef.current),
      );
      if (nextWidth > 0) {
        setLayoutWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
      rootOnLayout?.(event as never);
    },
    [rootOnLayout],
  );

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

  const currencyLabel = inputProps?.leftAddOnProps?.label as string | undefined;
  const isLoading = inputProps?.loading;
  const placeholder = inputProps?.placeholder ?? '0';
  const editable = inputProps?.editable ?? true;
  const keyboardType = inputProps?.keyboardType ?? 'decimal-pad';
  const returnKeyType = inputProps?.returnKeyType;
  const onFocus = inputProps?.onFocus;
  const onBlur = inputProps?.onBlur;
  // Default keeps the original full-size ramp; callers can cap it (maxFontSizeProp).
  const maxFontSize = maxFontSizeProp ?? Math.round(56 * fontSizeScale);
  const fontSize = Math.min(
    getAmountFontSize(effectiveValue?.length || 0, fontSizeScale),
    maxFontSize,
  );
  const availableInlineWidth = Math.max(
    Math.floor(layoutWidth || windowWidth || 0),
    0,
  );
  const isCompactInlineWidth =
    md && availableInlineWidth > 0 && availableInlineWidth < 360;
  const minFontSize = Math.min(
    Math.round((isCompactInlineWidth ? 12 : 14) * fontSizeScale),
    maxFontSize,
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
      ? Math.max(availableInlineWidth - WRAPPED_SYMBOL_HORIZONTAL_PADDING_PX, 0)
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

  const valueSize = valueProps?.size ?? '$headingLg';
  // Typography-matched: each Skeleton variant's total height equals the same
  // token's lineHeight, so the loading toggle never shifts layout. Keep this
  // map covering every size the prop accepts in practice.
  const ValueSkeleton =
    VALUE_SIZE_SKELETONS[valueSize as string] ?? Skeleton.HeadingLg;

  const amountInputNode = isLoading ? (
    <Stack py="$4">
      <Skeleton h="$12" w="$40" />
    </Stack>
  ) : (
    <AutoSizeInput
      ref={autoSizeInputRef}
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
      fontFamily={AMOUNT_FONT_FAMILY}
      selectionColor={selectionColor}
      bridgeSelectionColor={theme.bgPrimaryActive.val}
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
  );

  return (
    <Stack
      ref={layoutTargetRef}
      alignItems="center"
      width="100%"
      {...rest}
      onLayout={handleInputLayout}
    >
      {amountInputNode}
      {wrappedTokenSymbol ? (
        <SizableText
          color="$text"
          fontWeight="500"
          textAlign="center"
          alignSelf="center"
          maxWidth={wrappedTokenSymbolMaxWidthPx || (md ? '92%' : '96%')}
          mt="$1"
          lineHeight={Math.ceil(wrappedSymbolFontSize * 1.2)}
          style={{
            fontFamily: AMOUNT_FONT_FAMILY,
            fontSize: wrappedSymbolFontSize,
          }}
        >
          {wrappedTokenSymbol}
        </SizableText>
      ) : null}
      {valueProps || reversible ? (
        <XStack
          alignItems="center"
          mt={md ? '$0' : '$2'}
          py="$1.5"
          px="$1"
          borderRadius="$2"
          alignSelf="center"
          maxWidth="100%"
          minWidth={0}
          overflow="hidden"
          disabled={valueProps?.loading}
          onPress={valueProps?.onPress}
          {...(reversible && {
            userSelect: 'none',
            hoverStyle: {
              bg: '$bgHover',
            },
            pressStyle: {
              bg: '$bgActive',
            },
          })}
        >
          {valueProps?.loading ? (
            <ValueSkeleton />
          ) : (
            <>
              <NumberSizeableText
                formatter={valueProps?.formatter ?? 'value'}
                formatterOptions={{
                  currency: valueProps?.currency,
                  tokenSymbol: valueProps?.tokenSymbol,
                }}
                size={valueSize}
                color={valueProps?.color ?? '$textSubdued'}
                numberOfLines={1}
                flexShrink={1}
                minWidth={0}
                maxWidth="100%"
              >
                {valueProps?.value || '0.00'}
              </NumberSizeableText>
              {valueProps?.moreComponent}
              {reversible ? (
                <Icon
                  name="SwitchVerOutline"
                  size="$4"
                  color="$iconSubdued"
                  ml="$1.5"
                />
              ) : null}
            </>
          )}
        </XStack>
      ) : null}
      {extraContent}
    </Stack>
  );
}

export const SendAutoSizeAmountInput = forwardRef(
  SendAutoSizeAmountInputComponent,
);
