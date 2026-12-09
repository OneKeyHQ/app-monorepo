import type { ReactElement } from 'react';
import { forwardRef, useCallback, useMemo, useRef, useState } from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import type {
  GetProps,
  TamaguiElement,
} from '@onekeyhq/components/src/shared/tamagui';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SizableText, XStack, YStack } from '../../primitives';

import type { IXStackProps } from '../../primitives';
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native';

const gtMdStyle = { zIndex: 4 } as const;
const hoverStyleConst = { bg: '$bgHover' } as const;
const pressStyleConst = { bg: '$bgActive' } as const;
const focusVisibleStyleConst = {
  outlineWidth: 2,
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
} as const;
const THUMB_ANIMATE_ONLY = ['transform', 'width'];
// Soft drop shadow plus a hairline ring, so the thumb keeps its edge on a
// light track.
const THUMB_SHADOW =
  '0 1px 2px 0 rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.06)';
const LAYOUT_EPSILON = 0.1;

export type ISegmentControlSize = 'medium' | 'large';

const TRACK_HEIGHT: Record<ISegmentControlSize, number> = {
  medium: 32,
  large: 44,
};
// The phone spec: a 44 px track whose segments are at least 48 x 44 to touch.
const LARGE_ITEM_STYLE = {
  minWidth: 48,
  minHeight: TRACK_HEIGHT.large,
  jc: 'center',
  ai: 'center',
} as const;
// A large floating track has no vertical padding, so each segment can be
// touched across the full 44 px on every platform. The thumb keeps the 2 px
// inset the padding gave it instead.
const LARGE_THUMB_INSET = 2;

type IItemStyleProps = Omit<GetProps<typeof YStack>, 'onChange'>;
export type ISegmentControlItemStyleProps = IItemStyleProps;

export interface ISegmentControlLabelState {
  active: boolean;
  hovered: boolean;
  // The color a string label would get in this state.
  color: string;
}

// An element label paints its own colors, so it never gets the hover color.
// Pass a function to style icons or custom text from the item state.
export type ISegmentControlLabel =
  | string
  | ReactElement
  | ((state: ISegmentControlLabelState) => ReactElement);

export interface ISegmentControlOption {
  label: ISegmentControlLabel;
  value: string | number;
  testID?: string;
  disabled?: boolean;
  /** Names the segment for assistive technology, e.g. an icon-only one. */
  accessibilityLabel?: string;
  /** Style for this segment alone, after segmentControlItemStyleProps. */
  itemStyleProps?: IItemStyleProps;
}

export interface ISegmentControlProps extends Omit<IXStackProps, 'onChange'> {
  fullWidth?: boolean;
  value: string | number;
  options: ISegmentControlOption[];
  onChange: (value: string | number) => void;
  /** medium: the 32 px track (default); large: a 44 px track for touch. */
  size?: ISegmentControlSize;
  segmentControlItemStyleProps?: IItemStyleProps;
  slotBackgroundColor?: IXStackProps['backgroundColor'];
  // Passing this opts out of the floating thumb: the highlight turns flat and
  // the control keeps the geometry, inactive text color and hover states it
  // had before the thumb existed.
  activeBackgroundColor?: GetProps<typeof YStack>['bg'];
  activeTextColor?: string;
  inactiveTextColor?: string;
  /** Use pressed-button semantics and keyboard activation for each option. */
  exposePressedState?: boolean;
}

function isSameLayout(a: LayoutRectangle | undefined, b: LayoutRectangle) {
  return (
    !!a &&
    Math.abs(a.x - b.x) < LAYOUT_EPSILON &&
    Math.abs(a.y - b.y) < LAYOUT_EPSILON &&
    Math.abs(a.width - b.width) < LAYOUT_EPSILON &&
    Math.abs(a.height - b.height) < LAYOUT_EPSILON
  );
}

function SegmentControlItem({
  label,
  value,
  index,
  onChange,
  onItemLayout,
  active,
  floating,
  size,
  disabled,
  accessibilityLabel,
  activeTextColor,
  inactiveTextColor,
  exposePressedState,
  insetHighlight,
  testID,
  onLayout,
  ...rest
}: {
  label: ISegmentControlLabel;
  value: string | number;
  index: number;
  active: boolean;
  floating: boolean;
  size: ISegmentControlSize;
  disabled?: boolean;
  accessibilityLabel?: string;
  onChange: (value: string | number) => void;
  onItemLayout: (index: number, layout: LayoutRectangle) => void;
  activeTextColor?: string;
  inactiveTextColor?: string;
  exposePressedState?: boolean;
  // The selection drawn inside the segment, inset like the thumb, until the
  // thumb has a measured layout.
  insetHighlight?: IItemStyleProps;
} & IItemStyleProps) {
  const ref = useRef<TamaguiElement>(null);
  const [hovered, setHovered] = useState(false);
  const handleChange = useCallback(() => {
    if (!disabled) {
      onChange(value);
    }
  }, [disabled, onChange, value]);
  // A focusable Tamagui stack needs its own tab stop and key handler on web.
  const keyboardProps = useMemo(() => {
    if (!exposePressedState || disabled || !platformEnv.isRuntimeBrowser) {
      return undefined;
    }
    return {
      tabIndex: 0,
      onKeyDown: (event: {
        key: string;
        target?: unknown;
        currentTarget?: unknown;
        preventDefault: () => void;
      }) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleChange();
        }
      },
    } as const;
  }, [disabled, exposePressedState, handleChange]);
  const handleHoverIn = useCallback(() => setHovered(true), []);
  const handleHoverOut = useCallback(() => setHovered(false), []);
  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      onLayout?.(e);
      let { x, y, width, height } = e.nativeEvent.layout;
      // A hidden control (display: none) reports an empty rect. Keep the last
      // real one so the thumb is already in place when it shows again.
      if (width <= 0 || height <= 0) {
        return;
      }
      const node = ref.current;
      // Gate on the platform, not on the node type: React Native exposes its
      // host elements as a global HTMLElement too, without getComputedStyle.
      if (!platformEnv.isNative && node instanceof HTMLElement) {
        // Web layout events are measured with getBoundingClientRect, so they
        // carry any ancestor scale (Dialog and Popover scale in on enter).
        // Divide it back out with the untransformed CSS box size.
        const style = getComputedStyle(node);
        const cssWidth = parseFloat(style.width);
        const cssHeight = parseFloat(style.height);
        if (cssWidth > 0 && cssHeight > 0) {
          x *= cssWidth / width;
          y *= cssHeight / height;
          width = cssWidth;
          height = cssHeight;
        }
      }
      onItemLayout(index, { x, y, width, height });
    },
    [index, onItemLayout, onLayout],
  );

  const showHover = hovered && !disabled;
  let textColor = inactiveTextColor ?? (floating ? '$textSubdued' : '$text');
  if (active) {
    textColor = activeTextColor ?? '$text';
  } else if (floating && showHover) {
    textColor = '$text';
  }

  let content: ReactElement;
  if (typeof label === 'string') {
    content = (
      <SizableText
        size="$bodyMdMedium"
        textAlign="center"
        numberOfLines={1}
        color={textColor}
      >
        {label}
      </SizableText>
    );
  } else if (typeof label === 'function') {
    content = label({ active, hovered: showHover, color: textColor });
  } else {
    content = label;
  }
  // A React Native view is an accessibility element only when it says so;
  // without that, VoiceOver skips the label and reads the icon inside.
  const isNativeButton = Boolean(
    platformEnv.isNative && (accessibilityLabel || exposePressedState),
  );
  const nativeButtonState = useMemo(
    () =>
      isNativeButton
        ? { selected: active, disabled: Boolean(disabled) }
        : undefined,
    [active, disabled, isNativeButton],
  );

  return (
    <YStack
      ref={ref}
      py={floating ? '$1' : '$1.5'}
      px={floating ? '$3' : '$3.5'}
      {...(size === 'large' && LARGE_ITEM_STYLE)}
      // React Native's names only on native: on web a DOM element would get
      // them, as React warns
      {...(isNativeButton
        ? {
            accessible: true,
            accessibilityRole: 'button' as const,
            accessibilityLabel,
            accessibilityState: nativeButtonState,
          }
        : null)}
      aria-label={platformEnv.isNative ? undefined : accessibilityLabel}
      $gtMd={gtMdStyle}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      borderRadius="$full"
      borderCurve="continuous"
      userSelect="none"
      focusable={!disabled}
      focusVisibleStyle={focusVisibleStyleConst}
      {...keyboardProps}
      {...(exposePressedState && !platformEnv.isNative
        ? ({
            role: 'button',
            'aria-pressed': active,
            'aria-disabled': Boolean(disabled),
          } as const)
        : undefined)}
      testID={testID}
      {...(!active &&
        !floating && {
          hoverStyle: hoverStyleConst,
          pressStyle: pressStyleConst,
        })}
      {...(disabled && {
        opacity: 0.5,
      })}
      {...rest}
      onPress={disabled ? undefined : (rest.onPress ?? handleChange)}
      onLayout={handleLayout}
    >
      {insetHighlight ? (
        <YStack
          position="absolute"
          left={0}
          right={0}
          top={LARGE_THUMB_INSET}
          bottom={LARGE_THUMB_INSET}
          borderCurve="continuous"
          pointerEvents="none"
          {...insetHighlight}
        />
      ) : null}
      {content}
    </YStack>
  );
}

function SegmentControlFrame(
  {
    value,
    options,
    onChange,
    fullWidth,
    segmentControlItemStyleProps,
    slotBackgroundColor,
    activeBackgroundColor,
    activeTextColor,
    inactiveTextColor,
    exposePressedState,
    size = 'medium',
    ...rest
  }: ISegmentControlProps,
  ref: React.ForwardedRef<TamaguiElement>,
) {
  const floating = activeBackgroundColor === undefined;
  const thumbInset = floating && size === 'large' ? LARGE_THUMB_INSET : 0;
  const reducedMotion = useReducedMotion();
  // Keyed by option index: a slot keeps its rect when options are swapped
  // for others of the same size, which fires no new layout event.
  const [itemLayouts, setItemLayouts] = useState<
    Record<number, LayoutRectangle>
  >({});
  const handleChange = useCallback(
    (v: string | number) => {
      onChange(v);
    },
    [onChange],
  );
  const handleItemLayout = useCallback(
    (index: number, layout: LayoutRectangle) => {
      setItemLayouts((prev) =>
        isSameLayout(prev[index], layout) ? prev : { ...prev, [index]: layout },
      );
    },
    [],
  );
  const activeIndex = options.findIndex((option) => option.value === value);
  const highlightBg = activeBackgroundColor ?? '$bgSegmentThumb';
  const highlightShadow = floating ? THUMB_SHADOW : undefined;
  const highlightStyle = {
    bg: highlightBg,
    boxShadow: highlightShadow,
  } satisfies IItemStyleProps;
  const thumbRadius = segmentControlItemStyleProps?.borderRadius ?? '$full';
  // An inset thumb leaves the segment's edges clear, so the selection painted
  // before it is measured has to be inset the same way.
  const insetHighlightStyle = useMemo<IItemStyleProps | undefined>(
    () =>
      thumbInset > 0
        ? {
            bg: highlightBg,
            boxShadow: highlightShadow,
            borderRadius: thumbRadius,
          }
        : undefined,
    [highlightBg, highlightShadow, thumbInset, thumbRadius],
  );
  // A transparent highlight has nothing to draw, so it gets no thumb.
  const thumbLayout =
    activeBackgroundColor !== '$transparent' && activeIndex >= 0
      ? itemLayouts[activeIndex]
      : undefined;

  return (
    <XStack
      ref={ref}
      width={fullWidth ? '100%' : 'auto'}
      alignSelf={fullWidth ? undefined : 'flex-start'}
      backgroundColor={slotBackgroundColor ?? '$bgStrong'}
      borderRadius="$full"
      borderCurve="continuous"
      overflow="hidden"
      h={TRACK_HEIGHT[size]}
      px={floating ? '$0.5' : undefined}
      py={floating && thumbInset === 0 ? '$0.5' : undefined}
      {...rest}
    >
      {thumbLayout ? (
        <YStack
          position="absolute"
          top={0}
          left={0}
          x={thumbLayout.x}
          y={thumbLayout.y + thumbInset}
          width={thumbLayout.width}
          height={thumbLayout.height - thumbInset * 2}
          pointerEvents="none"
          borderRadius={thumbRadius}
          borderCurve="continuous"
          transition={reducedMotion ? '0ms' : 'switch'}
          animateOnly={THUMB_ANIMATE_ONLY}
          // Measured geometry would otherwise mint a permanent atomic CSS
          // class per thumb position on web.
          disableClassName
          {...highlightStyle}
        />
      ) : null}
      {options.map(
        (
          {
            label,
            value: v,
            testID,
            disabled,
            accessibilityLabel,
            itemStyleProps,
          },
          index,
        ) => (
          <SegmentControlItem
            testID={testID}
            key={index}
            index={index}
            label={label}
            value={v}
            active={value === v}
            floating={floating}
            size={size}
            disabled={disabled}
            accessibilityLabel={accessibilityLabel}
            onChange={handleChange}
            onItemLayout={handleItemLayout}
            activeTextColor={activeTextColor}
            inactiveTextColor={inactiveTextColor}
            exposePressedState={exposePressedState}
            // The thumb is positioned from a measured layout. Until that layout
            // arrives the active item paints the highlight itself, so the
            // control never renders a frame without a selection.
            {...(value === v &&
              !thumbLayout &&
              thumbInset === 0 &&
              highlightStyle)}
            insetHighlight={
              value === v && !thumbLayout ? insetHighlightStyle : undefined
            }
            {...(fullWidth && {
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 0,
            })}
            {...segmentControlItemStyleProps}
            {...itemStyleProps}
          />
        ),
      )}
    </XStack>
  );
}

export const SegmentControl = forwardRef<TamaguiElement, ISegmentControlProps>(
  SegmentControlFrame,
);
