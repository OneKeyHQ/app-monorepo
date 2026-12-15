import {
  Fragment,
  useCallback,
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useThrottledCallback } from 'use-debounce';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { Divider } from '../../content';
import { BRAND_FONT_NATIVE_FAMILY } from '../../hocs/Provider/fonts/brandFont';
import { ListView, ScrollView } from '../../layouts';
import { GradientMask, SizableText, XStack, YStack } from '../../primitives';
import { getConfig, useTheme } from '../../shared/tamagui';
import { getFontToken } from '../../utils/getFontSize';
import { fs } from '../../utils/scale';
import { webFontFamily } from '../../utils/webFontFamily';

import type {
  IListViewRef,
  IScrollViewProps,
  IScrollViewRef,
} from '../../layouts';
import type {
  ISizableTextProps,
  IXStackProps,
  IYStackProps,
} from '../../primitives';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  TextStyle,
} from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

type IItemLayout = { x: number; width: number };
type IReadonlySharedValue<T> = { readonly value: T };

const TAB_HOVER_STYLE = { bg: '$bgHover' } as const;
const TAB_PRESS_STYLE = { bg: '$bgActive' } as const;
// Focused pill. Web/desktop: a light gray chip (the sidebar's selected gray)
// with the regular label color, so the balance stays the page's darkest
// element. Native keeps the inverse pill.
const PILL_FOCUSED_BG = platformEnv.isNative ? 'bgPrimary' : 'bgActive';
const PILL_FOCUSED_TEXT = platformEnv.isNative ? 'textInverse' : 'text';
// Web: the other pills are subdued, so the selection does not rest on the
// chip's faint gray alone.
const PILL_IDLE_TEXT = platformEnv.isNative ? 'text' : 'textSubdued';
const TAB_LIST_VIEW_STYLE = { flexShrink: 1 } as const;
const TAB_LIST_FILL_AVAILABLE_SPACE_STYLE = {
  flexGrow: 1,
  flexShrink: 1,
} as const;
const TAB_CONTENT_CONTAINER_STYLE = { pr: 16 } as const;
const PILL_SCROLL_CONTENT_STYLE = {
  px: '$pagePadding',
  py: '$2',
} as const;
const TEXT_SCROLL_CONTENT_STYLE = {
  px: '$2.5',
  py: '$2',
} as const;
const DIRECT_TAB_PRESS_ANIMATION_DURATION = 220;
const DIRECT_TAB_PRESS_NATIVE_SYNC_TIMEOUT = 900;
const DIRECT_TAB_PRESS_SETTLE_TIMEOUT = 450;
const TAB_BAR_POSITION = platformEnv.isNative ? 'relative' : 'sticky';
const TAB_LABEL_STYLE = !platformEnv.isNative
  ? ({ userSelect: 'none' } as const)
  : undefined;

export type ITabBarVariant = 'default' | 'pill' | 'text';
export type IDirectTabPressAnimationMode = 'timing' | 'instant';

const animatedTextStyles = StyleSheet.create({
  text: {
    fontSize: fs(16),
    fontWeight: '500',
    lineHeight: fs(24),
    // Web has no native face named after the brand font; use the CSS stack.
    fontFamily: platformEnv.isNative
      ? BRAND_FONT_NATIVE_FAMILY.medium
      : webFontFamily,
  },
});

function AnimatedTabBarItemText({
  name,
  index: tabIndex,
  indexDecimal,
  variant = 'pill',
  isFocused,
}: {
  name: string;
  index: number;
  indexDecimal: IReadonlySharedValue<number>;
  variant?: Exclude<ITabBarVariant, 'default'>;
  isFocused?: boolean;
}) {
  const theme = useTheme();
  const isTextVariant = variant === 'text';
  const activeColor = isTextVariant
    ? theme.text.val
    : theme[PILL_FOCUSED_TEXT].val;
  const inactiveColor = isTextVariant
    ? theme.textSubdued.val
    : theme[PILL_IDLE_TEXT].val;

  const animatedColorStyle = useAnimatedStyle(() => {
    const color = interpolateColor(
      indexDecimal.value,
      [tabIndex - 1, tabIndex, tabIndex + 1],
      [inactiveColor, activeColor, inactiveColor],
    );
    return { color };
  });

  // Text variant labels are fixed at 18px; only the weight moves between
  // inactive (medium) and focused (semibold). The pill variant keeps its
  // static $bodyLgMedium label and animates color only. Resolving the native
  // face from the weight keeps this animated path in sync with the
  // SizableText fallback path rendering the same tab.
  const baseTextStyle = useMemo(() => {
    // Native maps weights to explicit faces (e.g. the brand SemiBold face); web has
    // no face map and uses the family stack with a CSS font-weight.
    const faceMap = getConfig().fontsParsed.$body?.face as
      | Partial<Record<number, { normal?: string }>>
      | undefined;

    let fontSize: number;
    let lineHeight: number;
    let fontWeightValue: number;
    if (isTextVariant) {
      fontSize = fs(18);
      lineHeight = fs(24);
      fontWeightValue = isFocused ? 600 : 500;
    } else {
      const token = getFontToken('$bodyLgMedium');
      if (!token || typeof token !== 'object') {
        return animatedTextStyles.text;
      }
      fontSize = token.fontSize;
      lineHeight = token.lineHeight;
      fontWeightValue = Number(token.fontWeight ?? 500);
    }

    const faceFamily = faceMap?.[fontWeightValue]?.normal;
    return {
      fontSize,
      lineHeight,
      fontWeight: String(fontWeightValue) as TextStyle['fontWeight'],
      fontFamily: faceFamily ?? webFontFamily,
    } as const;
  }, [isTextVariant, isFocused]);

  const combinedStyle = useMemo(
    () => [baseTextStyle, animatedColorStyle, TAB_LABEL_STYLE],
    [baseTextStyle, animatedColorStyle],
  );

  return (
    <Animated.Text style={combinedStyle} numberOfLines={1}>
      {name}
    </Animated.Text>
  );
}

export function TabBarItem({
  name,
  label,
  isFocused,
  onPress,
  tabItemStyle,
  focusedTabStyle,
  variant = 'default',
  textSize,
  focusedTextSize,
  hideActiveIndicator,
  animatedPillIndicator,
  indexDecimal,
  index: tabIndex,
  testID,
}: ITabBarItemProps) {
  const displayLabel = label ?? name;
  const handlePress = useCallback(() => {
    onPress(name);
  }, [name, onPress]);

  // Hover state for the text variant: no background change on hover, only
  // the label color moves to $text. (Cannot use group/$group-hover here —
  // on web `group` emits `container-type: inline-size`, which collapses the
  // content-sized item width to zero.)
  const [isHovered, setIsHovered] = useState(false);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);

  const resolvedTextSize = textSize ?? '$bodyLgMedium';

  if (variant === 'pill') {
    // When animatedPillIndicator is active, the sliding background is rendered
    // by AnimatedPillIndicator — items should be transparent so it shows through.
    let pillBg: string = 'transparent';
    if (!animatedPillIndicator && isFocused) {
      pillBg = `$${PILL_FOCUSED_BG}`;
    }

    const useAnimatedText =
      animatedPillIndicator &&
      indexDecimal !== undefined &&
      tabIndex !== undefined;

    return (
      <YStack
        testID={testID}
        ai="center"
        jc="center"
        px="$3.5"
        py="$1.5"
        borderRadius="$full"
        bg={pillBg}
        hoverStyle={
          isFocused || animatedPillIndicator ? undefined : TAB_HOVER_STYLE
        }
        pressStyle={
          isFocused || animatedPillIndicator ? undefined : TAB_PRESS_STYLE
        }
        key={name}
        onPress={handlePress}
        cursor="default"
        zIndex={1}
        {...tabItemStyle}
        {...(isFocused ? focusedTabStyle : undefined)}
      >
        {useAnimatedText ? (
          <AnimatedTabBarItemText
            name={displayLabel}
            index={tabIndex}
            indexDecimal={indexDecimal}
          />
        ) : (
          <SizableText
            size={resolvedTextSize}
            color={
              isFocused
                ? (`$${PILL_FOCUSED_TEXT}` as const)
                : (`$${PILL_IDLE_TEXT}` as const)
            }
            userSelect="none"
          >
            {displayLabel}
          </SizableText>
        )}
      </YStack>
    );
  }

  if (variant === 'text') {
    // Text variant animates per-item color only — there is no indicator, so
    // indexDecimal/index alone are enough (no readiness gate needed: both
    // $text and $textSubdued are visible without a background from frame one).
    const useAnimatedText =
      indexDecimal !== undefined && tabIndex !== undefined;

    return (
      <YStack
        testID={testID}
        ai="center"
        jc="center"
        px="$2.5"
        py="$1.5"
        key={name}
        onPress={handlePress}
        // The animated label never reads hover state — skip the setState churn.
        onHoverIn={useAnimatedText ? undefined : handleHoverIn}
        onHoverOut={useAnimatedText ? undefined : handleHoverOut}
        cursor="default"
        {...tabItemStyle}
        {...(isFocused ? focusedTabStyle : undefined)}
      >
        {useAnimatedText ? (
          <AnimatedTabBarItemText
            variant="text"
            name={displayLabel}
            index={tabIndex}
            indexDecimal={indexDecimal}
            isFocused={isFocused}
          />
        ) : (
          // Text tabs are fixed at 18px ($headingLg); only the weight moves
          // between inactive (medium) and focused (semibold).
          <SizableText
            size="$headingLg"
            fontWeight={isFocused ? '600' : '500'}
            color={isFocused || isHovered ? '$text' : '$textSubdued'}
            userSelect="none"
          >
            {displayLabel}
          </SizableText>
        )}
      </YStack>
    );
  }

  return (
    <YStack
      testID={testID}
      h={44}
      // minWidth={52}
      ai="center"
      jc="center"
      ml="$pagePadding"
      key={name}
      onPress={handlePress}
      position="relative"
      {...tabItemStyle}
      {...(isFocused ? focusedTabStyle : undefined)}
    >
      <SizableText
        size={
          isFocused ? (focusedTextSize ?? resolvedTextSize) : resolvedTextSize
        }
        color={isFocused ? '$text' : '$textSubdued'}
        userSelect={TAB_LABEL_STYLE?.userSelect}
      >
        {displayLabel}
      </SizableText>
      {isFocused && !hideActiveIndicator ? (
        <YStack
          position="absolute"
          bottom={0}
          left={0}
          right={0}
          h="$0.5"
          bg="$text"
          borderRadius={1}
        />
      ) : null}
    </YStack>
  );
}

function AnimatedTabBarItem({
  name,
  index,
  indexDecimal,
  onPress,
  tabItemStyle,
  focusedTabStyle,
  isFocused,
  onItemLayout,
}: {
  name: string;
  index: number;
  indexDecimal: IReadonlySharedValue<number>;
  onPress: (name: string) => void;
  tabItemStyle?: IYStackProps;
  focusedTabStyle?: IYStackProps;
  isFocused: boolean;
  onItemLayout?: (index: number, layout: IItemLayout) => void;
}) {
  const handlePress = useCallback(() => {
    onPress(name);
  }, [name, onPress]);

  const theme = useTheme();
  const activeColor = theme.text.val;
  const inactiveColor = theme.textSubdued.val;

  const animatedTextStyle = useAnimatedStyle(() => {
    const color = interpolateColor(
      indexDecimal.value,
      [index - 1, index, index + 1],
      [inactiveColor, activeColor, inactiveColor],
    );
    return { color };
  });

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { x, width } = e.nativeEvent.layout;
      onItemLayout?.(index, { x, width });
    },
    [index, onItemLayout],
  );

  const combinedTextStyle = useMemo(
    () => [animatedTextStyles.text, animatedTextStyle, TAB_LABEL_STYLE],
    [animatedTextStyle],
  );

  return (
    <YStack
      h={44}
      ai="center"
      jc="center"
      ml="$pagePadding"
      key={name}
      onPress={handlePress}
      position="relative"
      onLayout={handleLayout}
      {...tabItemStyle}
      {...(isFocused ? focusedTabStyle : undefined)}
    >
      <Animated.Text style={combinedTextStyle} numberOfLines={1}>
        {name}
      </Animated.Text>
    </YStack>
  );
}

function AnimatedIndicator({
  indexDecimal,
  itemsLayout,
}: {
  indexDecimal: IReadonlySharedValue<number>;
  itemsLayout: IItemLayout[];
}) {
  const theme = useTheme();
  const indicatorColor = theme.text.val;

  // Store layout data as SharedValues to avoid worklet recreation on re-render.
  const xValuesSV = useSharedValue<number[]>([]);
  const widthValuesSV = useSharedValue<number[]>([]);
  const countSV = useSharedValue(0);

  if (
    itemsLayout.length !== countSV.value ||
    itemsLayout.some(
      (v, i) =>
        xValuesSV.value[i] !== v.x || widthValuesSV.value[i] !== v.width,
    )
  ) {
    xValuesSV.value = itemsLayout.map((v) => v.x);
    widthValuesSV.value = itemsLayout.map((v) => v.width);
    countSV.value = itemsLayout.length;
  }

  const animatedStyle = useAnimatedStyle(() => {
    const count = countSV.value;
    const xs = xValuesSV.value;
    const ws = widthValuesSV.value;

    if (count < 2) {
      return count === 1
        ? { transform: [{ translateX: xs[0] }], width: ws[0] }
        : {};
    }
    const inputRange = xs.map((_, i) => i);
    const translateX = interpolate(
      indexDecimal.value,
      inputRange,
      xs,
      Extrapolation.CLAMP,
    );
    const width = interpolate(
      indexDecimal.value,
      inputRange,
      ws,
      Extrapolation.CLAMP,
    );
    return { transform: [{ translateX }], width };
  });

  const indicatorBaseStyle = useMemo(
    () => ({
      position: 'absolute' as const,
      bottom: 0,
      left: 0,
      height: 2,
      borderRadius: 1,
      backgroundColor: indicatorColor,
    }),
    [indicatorColor],
  );

  const combinedIndicatorStyle = useMemo(
    () => [indicatorBaseStyle, animatedStyle],
    [indicatorBaseStyle, animatedStyle],
  );

  if (itemsLayout.length === 0) {
    return null;
  }

  return <Animated.View style={combinedIndicatorStyle} />;
}

function AnimatedPillTabBarItem({
  name,
  index,
  indexDecimal,
  onPress,
  onItemLayout,
}: {
  name: string;
  index: number;
  indexDecimal: IReadonlySharedValue<number>;
  onPress: (name: string) => void;
  onItemLayout?: (index: number, layout: IItemLayout) => void;
}) {
  const handlePress = useCallback(() => {
    onPress(name);
  }, [name, onPress]);

  const theme = useTheme();
  const activeColor = theme[PILL_FOCUSED_TEXT].val;
  const inactiveColor = theme[PILL_IDLE_TEXT].val;

  const animatedTextStyle = useAnimatedStyle(() => {
    const color = interpolateColor(
      indexDecimal.value,
      [index - 1, index, index + 1],
      [inactiveColor, activeColor, inactiveColor],
    );
    return { color };
  });

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { x, width } = e.nativeEvent.layout;
      onItemLayout?.(index, { x, width });
    },
    [index, onItemLayout],
  );

  const combinedPillTextStyle = useMemo(
    () => [animatedTextStyles.text, animatedTextStyle, TAB_LABEL_STYLE],
    [animatedTextStyle],
  );

  return (
    <YStack
      ai="center"
      jc="center"
      px="$3.5"
      py="$1.5"
      borderRadius="$full"
      key={name}
      onPress={handlePress}
      onLayout={handleLayout}
      cursor="default"
      zIndex={1}
    >
      <Animated.Text style={combinedPillTextStyle} numberOfLines={1}>
        {name}
      </Animated.Text>
    </YStack>
  );
}

function AnimatedPillIndicator({
  indexDecimal,
  itemsLayout,
}: {
  indexDecimal: IReadonlySharedValue<number>;
  itemsLayout: IItemLayout[];
}) {
  const theme = useTheme();
  const bgColor = theme[PILL_FOCUSED_BG].val;

  // Store layout edges as SharedValues so the worklet never needs to be
  // recreated when itemsLayout changes — all reads stay on the UI thread.
  const leftEdgesSV = useSharedValue<number[]>([]);
  const rightEdgesSV = useSharedValue<number[]>([]);
  const countSV = useSharedValue(0);

  if (
    itemsLayout.length !== countSV.value ||
    itemsLayout.some(
      (v, i) =>
        leftEdgesSV.value[i] !== v.x || rightEdgesSV.value[i] !== v.x + v.width,
    )
  ) {
    leftEdgesSV.value = itemsLayout.map((v) => v.x);
    rightEdgesSV.value = itemsLayout.map((v) => v.x + v.width);
    countSV.value = itemsLayout.length;
  }

  const animatedStyle = useAnimatedStyle(() => {
    const count = countSV.value;
    const lefts = leftEdgesSV.value;
    const rights = rightEdgesSV.value;

    if (count < 2) {
      return count === 1
        ? { transform: [{ translateX: lefts[0] }], width: rights[0] - lefts[0] }
        : {};
    }

    const decimal = indexDecimal.value;
    const floorIdx = Math.floor(decimal);
    const ceilIdx = Math.ceil(decimal);
    const fraction = decimal - floorIdx;

    // At rest on a tab — no jelly needed
    if (floorIdx === ceilIdx || fraction === 0) {
      const idx = Math.max(0, Math.min(floorIdx, count - 1));
      return {
        transform: [{ translateX: lefts[idx] }],
        width: rights[idx] - lefts[idx],
      };
    }

    const safeFloor = Math.max(0, Math.min(floorIdx, count - 1));
    const safeCeil = Math.max(0, Math.min(ceilIdx, count - 1));

    const fromLeft = lefts[safeFloor];
    const fromRight = rights[safeFloor];
    const toLeft = lefts[safeCeil];
    const toRight = rights[safeCeil];

    // Jelly/elastic effect: leading edge moves faster, trailing edge lags.
    // ease-out (1-(1-t)^2): accelerates early — used for leading edge
    // ease-in  (t^2):       accelerates late  — used for trailing edge
    const easeOut = 1 - (1 - fraction) * (1 - fraction);
    const easeIn = fraction * fraction;

    const left = fromLeft + (toLeft - fromLeft) * easeIn;
    const right = fromRight + (toRight - fromRight) * easeOut;

    return { transform: [{ translateX: left }], width: right - left };
  });

  const pillBaseStyle = useMemo(
    () => ({
      position: 'absolute' as const,
      top: 0,
      left: 0,
      bottom: 0,
      borderRadius: 9999,
      backgroundColor: bgColor,
    }),
    [bgColor],
  );

  const combinedPillStyle = useMemo(
    () => [pillBaseStyle, animatedStyle],
    [pillBaseStyle, animatedStyle],
  );

  if (itemsLayout.length === 0) {
    return null;
  }

  return <Animated.View style={combinedPillStyle} />;
}

export interface ITabBarProps {
  focusedTab: SharedValue<string>;
  tabNames: string[];
  onTabPress: (name: string) => void;
  indexDecimal?: SharedValue<number>;
  width?: number;
  containerStyle?: IYStackProps;
  renderToolbar?: ({ focusedTab }: { focusedTab: string }) => React.ReactNode;
  directTabPressAnimation?: boolean;
  directTabPressAnimationMode?: IDirectTabPressAnimationMode;
  /** Aligns the selected item within a horizontal scrollable tab bar. */
  keepFocusedTabVisible?: boolean;
  showsHorizontalScrollIndicator?: boolean;
  /** Fills the row space before an optional toolbar. */
  fillAvailableSpace?: boolean;
  /** Type token for the focused label; defaults to the inactive one. */
  focusedTextSize?: ISizableTextProps['size'];
  /** Drops the underline under the focused tab, animated one included. */
  hideActiveIndicator?: boolean;
}

export interface ITabBarItemProps {
  name: string;
  /** Optional display label. `name` remains the stable tab identity. */
  label?: string;
  isFocused: boolean;
  onPress: (name: string) => void;
  tabItemStyle?: IYStackProps;
  focusedTabStyle?: IYStackProps;
  variant?: ITabBarVariant;
  textSize?: ISizableTextProps['size'];
  /** Type token for the focused label. Defaults to `textSize`, so a bar that
   *  does not set it keeps one weight across both states. */
  focusedTextSize?: ISizableTextProps['size'];
  /** Drops the underline the `default` variant draws under the focused tab. */
  hideActiveIndicator?: boolean;
  // When true, the pill background is handled by AnimatedPillIndicator,
  // so TabBarItem should not render its own background color.
  animatedPillIndicator?: boolean;
  // Provided for UI-thread text color: when animatedPillIndicator is true
  // (pill variant) or when the text variant animates per-item color.
  indexDecimal?: SharedValue<number>;
  index?: number;
  testID?: string;
}

const PILL_GRADIENT_THRESHOLD = 2;

function ScrollableTabBarContent({
  tabItems,
  pillIndicator,
  renderToolbar,
  contentContainerStyle,
  itemsGap,
}: {
  tabItems: React.ReactNode;
  pillIndicator?: React.ReactNode;
  renderToolbar?: React.ReactNode;
  contentContainerStyle: IScrollViewProps['contentContainerStyle'];
  itemsGap: IXStackProps['gap'];
}) {
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);
  const scrollStateRef = useRef({
    scrollX: 0,
    containerWidth: 0,
    contentWidth: 0,
  });

  const updateGradientVisibility = useCallback(() => {
    const { scrollX, containerWidth, contentWidth } = scrollStateRef.current;
    const newShowLeft = scrollX > PILL_GRADIENT_THRESHOLD;
    const newShowRight =
      contentWidth > containerWidth &&
      scrollX < contentWidth - containerWidth - PILL_GRADIENT_THRESHOLD;

    setShowLeft((prev) => (prev !== newShowLeft ? newShowLeft : prev));
    setShowRight((prev) => (prev !== newShowRight ? newShowRight : prev));
  }, []);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollStateRef.current.scrollX = e.nativeEvent.contentOffset.x;
      updateGradientVisibility();
    },
    [updateGradientVisibility],
  );

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      scrollStateRef.current.containerWidth = e.nativeEvent.layout.width;
      updateGradientVisibility();
    },
    [updateGradientVisibility],
  );

  const handleContentSizeChange = useCallback(
    (width: number) => {
      scrollStateRef.current.contentWidth = width;
      updateGradientVisibility();
    },
    [updateGradientVisibility],
  );

  return (
    <XStack ai="center" jc="space-between">
      <XStack position="relative" flexShrink={1}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={handleScroll}
          onLayout={handleLayout}
          onContentSizeChange={handleContentSizeChange}
          contentContainerStyle={contentContainerStyle}
        >
          <XStack position="relative" gap={itemsGap} ai="center">
            {pillIndicator}
            {tabItems}
          </XStack>
        </ScrollView>
        <GradientMask position="left" opacity={showLeft ? 1 : 0} />
        <GradientMask position="right" opacity={showRight ? 1 : 0} />
      </XStack>
      {renderToolbar}
    </XStack>
  );
}

export function TabBar({
  onTabPress,
  tabNames,
  focusedTab,
  // eslint-disable-next-line react/prop-types
  indexDecimal,
  // eslint-disable-next-line react/prop-types
  renderToolbar,
  renderItem,
  divider = true,
  tabItemStyle,
  focusedTabStyle,
  // eslint-disable-next-line react/prop-types
  containerStyle,
  scrollable = false,
  variant = 'default',
  textSize,
  directTabPressAnimation = false,
  directTabPressAnimationMode = 'timing',
  keepFocusedTabVisible = false,
  showsHorizontalScrollIndicator = false,
  fillAvailableSpace = false,
  focusedTextSize,
  hideActiveIndicator = false,
}: Omit<Partial<ITabBarProps>, 'focusedTab' | 'tabNames'> & {
  focusedTab: SharedValue<string>;
  tabNames: string[];
  onTabPress: (name: string) => void;
  divider?: boolean;
  tabItemStyle?: IYStackProps;
  focusedTabStyle?: IYStackProps;
  renderItem?: (props: ITabBarItemProps, index: number) => React.ReactNode;
  scrollable?: boolean;
  variant?: ITabBarVariant;
  textSize?: ISizableTextProps['size'];
  focusedTextSize?: ISizableTextProps['size'];
  hideActiveIndicator?: boolean;
  indexDecimal?: SharedValue<number>;
  directTabPressAnimation?: boolean;
  directTabPressAnimationMode?: IDirectTabPressAnimationMode;
  keepFocusedTabVisible?: boolean;
  showsHorizontalScrollIndicator?: boolean;
}) {
  const listViewRef = useRef<IListViewRef<string>>(null);
  const scrollViewRef = useRef<IScrollViewRef>(null);
  const listViewTimerId = useRef<ReturnType<typeof setTimeout> | null>(null);
  const directTabPressTimerId = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const directTabPressSettleTimerId = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const scrollableTabStructure = JSON.stringify(tabNames);
  const scrollableTabStructureRef = useRef(scrollableTabStructure);
  const previousScrollableTabNamesRef = useRef(tabNames);
  const scrollableItemLayoutsRef = useRef<Map<string, IItemLayout>>(new Map());
  const scrollableItemNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const scrollableViewportWidthRef = useRef(0);
  const scrollableContentWidthRef = useRef(0);
  const pendingScrollTabRef = useRef<string | null>(null);
  const lastScrollAlignmentRef = useRef<string | null>(null);
  const lastAlignedTabNamesRef = useRef<string[] | null>(null);
  const directTabPressResyncCountRef = useRef(0);
  const [currentTab, setCurrentTab] = useState<string>(focusedTab.value);
  const [itemsLayout, setItemsLayout] = useState<IItemLayout[]>([]);
  const itemsLayoutRef = useRef<Map<number, IItemLayout>>(new Map());

  // `AnimatedTabBarItem` draws its label from a fixed Reanimated style, so it
  // cannot honour a focused type token or drop the indicator. A bar that asks
  // for either takes the static path instead of losing them silently.
  const wantsStaticFocusedLabel = !!focusedTextSize || hideActiveIndicator;
  const supportsDirectTabPressHandling =
    !!indexDecimal &&
    variant === 'default' &&
    !renderItem &&
    !textSize &&
    !wantsStaticFocusedLabel;
  const useAnimatedDefault = supportsDirectTabPressHandling && !scrollable;
  // Native pagers can report intermediate focused tabs while a tab press
  // settles. Keep the target guard available to scrollable tab bars even
  // though they render a static per-item indicator.
  const useDirectTabPressHandling =
    directTabPressAnimation && supportsDirectTabPressHandling;
  const useDirectTabPressIndicatorAnimation =
    useDirectTabPressHandling && useAnimatedDefault;
  const displayIndexDecimal = useSharedValue(indexDecimal?.value ?? 0);
  const directTabPressTargetIndex = useSharedValue(-1);
  const directTabPressStartedAt = useSharedValue(0);
  const directTabPressReachedAt = useSharedValue(0);
  const lastTabClickAt = useSharedValue(0);
  const animatedDefaultIndexDecimal = useDerivedValue(() => {
    if (
      useDirectTabPressIndicatorAnimation &&
      directTabPressTargetIndex.value >= 0
    ) {
      return displayIndexDecimal.value;
    }
    return indexDecimal?.value ?? 0;
  });

  const useAnimatedPill =
    !!indexDecimal &&
    variant === 'pill' &&
    !scrollable &&
    !renderItem &&
    !textSize;

  // Pill indicator (background slide) should animate even when renderItem is
  // provided — only the text rendering needs the guard.
  const useAnimatedPillIndicator =
    !!indexDecimal && variant === 'pill' && !scrollable;

  // Text variant has no indicator, so animated color is item-local and safe
  // even with a custom renderItem (props are forwarded to TabBarItem).
  // !textSize because the animated text style hardcodes fs(16).
  const useAnimatedTextColor =
    !!indexDecimal && variant === 'text' && !scrollable && !textSize;

  const handleItemLayout = useCallback(
    (index: number, layout: IItemLayout) => {
      itemsLayoutRef.current.set(index, layout);
      // Clean stale entries from removed tabs
      for (const key of itemsLayoutRef.current.keys()) {
        if (key >= tabNames.length) {
          itemsLayoutRef.current.delete(key);
        }
      }
      if (itemsLayoutRef.current.size === tabNames.length) {
        const layouts: IItemLayout[] = [];
        for (let i = 0; i < tabNames.length; i += 1) {
          const l = itemsLayoutRef.current.get(i);
          if (l) {
            layouts.push(l);
          }
        }
        setItemsLayout(layouts);
      }
    },
    [tabNames.length],
  );

  const clearListViewTimer = useCallback(() => {
    if (listViewTimerId.current) {
      clearTimeout(listViewTimerId.current);
      listViewTimerId.current = null;
    }
  }, []);

  useInsertionEffect(() => {
    if (platformEnv.isNative || !scrollable) {
      return;
    }
    if (scrollableTabStructureRef.current === scrollableTabStructure) {
      return;
    }
    scrollableTabStructureRef.current = scrollableTabStructure;
    const previousNames = previousScrollableTabNamesRef.current;
    let stablePrefix = 0;
    while (
      stablePrefix < tabNames.length &&
      previousNames[stablePrefix] === tabNames[stablePrefix]
    ) {
      stablePrefix += 1;
    }
    const stableNames = new Set(tabNames.slice(0, stablePrefix));
    for (const name of scrollableItemLayoutsRef.current.keys()) {
      if (!stableNames.has(name)) {
        scrollableItemLayoutsRef.current.delete(name);
      }
    }
    previousScrollableTabNamesRef.current = tabNames;
    scrollableContentWidthRef.current = 0;
    lastScrollAlignmentRef.current = null;
    clearListViewTimer();
    pendingScrollTabRef.current = null;
  }, [clearListViewTimer, scrollable, scrollableTabStructure, tabNames]);

  const alignScrollableTab = useCallback(
    (tabName: string) => {
      const index = tabNames.indexOf(tabName);
      const innerView = scrollViewRef.current?.getInnerViewNode?.() as
        | HTMLElement
        | undefined;
      const innerLeft = innerView?.getBoundingClientRect?.().left;
      if (innerLeft !== undefined) {
        for (const name of [tabName, tabNames[0]]) {
          const node = scrollableItemNodesRef.current.get(name);
          if (node?.getBoundingClientRect) {
            const rect = node.getBoundingClientRect();
            scrollableItemLayoutsRef.current.set(name, {
              x: rect.left - innerLeft,
              width: rect.width,
            });
          }
        }
      }
      const layout = scrollableItemLayoutsRef.current.get(tabName);
      const scrollNode = scrollViewRef.current?.getScrollableNode?.() as
        | HTMLElement
        | undefined;
      if (scrollNode?.clientWidth) {
        scrollableViewportWidthRef.current = scrollNode.clientWidth;
      }
      if (scrollNode?.scrollWidth) {
        scrollableContentWidthRef.current = scrollNode.scrollWidth;
      }
      const viewportWidth = scrollableViewportWidthRef.current;
      const contentWidth = scrollableContentWidthRef.current;
      const isRTL =
        !!scrollNode &&
        globalThis.getComputedStyle(scrollNode).direction === 'rtl';
      if (
        index < 0 ||
        !layout ||
        viewportWidth <= 0 ||
        contentWidth <= 0 ||
        !scrollViewRef.current
      ) {
        return false;
      }
      let logicalPosition: number | null | undefined;
      if (keepFocusedTabVisible) {
        logicalPosition = 0.5;
        if (index === 0) {
          logicalPosition = 0;
        } else if (index === tabNames.length - 1) {
          logicalPosition = 1;
        }
      } else if (index < 3) {
        logicalPosition = null;
      }
      const position =
        typeof logicalPosition === 'number' && isRTL
          ? 1 - logicalPosition
          : logicalPosition;
      const leadingLayout =
        position === null
          ? scrollableItemLayoutsRef.current.get(tabNames[0])
          : layout;
      let targetX: number;
      if (typeof position === 'number') {
        targetX = layout.x - (viewportWidth - layout.width) * position;
      } else if (isRTL) {
        targetX =
          (leadingLayout?.x ?? 0) + (leadingLayout?.width ?? 0) - viewportWidth;
      } else {
        targetX = leadingLayout?.x ?? 0;
      }
      const x = Math.max(0, Math.min(targetX, contentWidth - viewportWidth));
      const scrollX = isRTL ? x - Math.max(0, contentWidth - viewportWidth) : x;
      const alignment = `${scrollableTabStructure}:${tabName}:${layout.x}:${layout.width}:${viewportWidth}:${contentWidth}:${scrollX}`;
      if (lastScrollAlignmentRef.current !== alignment) {
        scrollViewRef.current.scrollTo({ x: scrollX, animated: true });
        lastScrollAlignmentRef.current = alignment;
      }
      return true;
    },
    [keepFocusedTabVisible, scrollableTabStructure, tabNames],
  );

  const scheduleScrollableTabAlignment = useCallback(() => {
    if (listViewTimerId.current || !pendingScrollTabRef.current) {
      return;
    }
    listViewTimerId.current = setTimeout(() => {
      listViewTimerId.current = null;
      const tabName = pendingScrollTabRef.current;
      if (tabName && alignScrollableTab(tabName)) {
        pendingScrollTabRef.current = null;
      }
    }, 100);
  }, [alignScrollableTab]);

  const scrollToTab = useCallback(
    (tabName: string) => {
      clearListViewTimer();
      if (platformEnv.isNative && listViewRef.current) {
        const index = tabNames.findIndex((name) => name === tabName);
        if (keepFocusedTabVisible && index < 0) {
          return;
        }
        let focusedTabViewPosition = 0.5;
        if (index === 0) {
          focusedTabViewPosition = 0;
        } else if (index === tabNames.length - 1) {
          focusedTabViewPosition = 1;
        }
        listViewTimerId.current = setTimeout(() => {
          listViewTimerId.current = null;
          listViewRef.current?.scrollToIndex(
            keepFocusedTabVisible
              ? { index, viewPosition: focusedTabViewPosition }
              : { index: index < 3 ? 0 : index },
          );
        }, 100);
        return;
      }
      if (scrollableTabStructureRef.current !== scrollableTabStructure) {
        return;
      }
      if (tabNames.includes(tabName)) {
        pendingScrollTabRef.current = tabName;
        lastScrollAlignmentRef.current = null;
        scheduleScrollableTabAlignment();
      }
    },
    [
      clearListViewTimer,
      keepFocusedTabVisible,
      scheduleScrollableTabAlignment,
      scrollableTabStructure,
      tabNames,
    ],
  );

  const handleScrollableTabBarReady = useCallback(() => {
    if (!scrollable || !keepFocusedTabVisible) {
      return;
    }
    const tabName = tabNames.includes(currentTab)
      ? currentTab
      : focusedTab.value;
    if (!tabName || !tabNames.includes(tabName)) {
      return;
    }
    if (platformEnv.isNative) {
      const lastAlignedTabNames = lastAlignedTabNamesRef.current;
      if (
        lastAlignedTabNames?.length === tabNames.length &&
        lastAlignedTabNames.every((name, index) => name === tabNames[index])
      ) {
        return;
      }
      lastAlignedTabNamesRef.current = [...tabNames];
      scrollToTab(tabName);
      return;
    }
    pendingScrollTabRef.current = tabName;
    scheduleScrollableTabAlignment();
  }, [
    currentTab,
    focusedTab,
    keepFocusedTabVisible,
    scheduleScrollableTabAlignment,
    scrollToTab,
    scrollable,
    tabNames,
  ]);

  useLayoutEffect(() => {
    if (platformEnv.isNative || !scrollable) {
      return;
    }
    const innerView = scrollViewRef.current?.getInnerViewNode?.() as
      | HTMLElement
      | undefined;
    if (!innerView?.getBoundingClientRect) {
      return;
    }
    const scrollNode = scrollViewRef.current?.getScrollableNode?.() as
      | HTMLElement
      | undefined;
    if (scrollNode?.clientWidth) {
      scrollableViewportWidthRef.current = scrollNode.clientWidth;
    }
    if (scrollNode?.scrollWidth) {
      scrollableContentWidthRef.current = scrollNode.scrollWidth;
    }
    const innerLeft = innerView.getBoundingClientRect().left;
    for (const name of tabNames) {
      const node = scrollableItemNodesRef.current.get(name);
      if (node?.getBoundingClientRect) {
        const rect = node.getBoundingClientRect();
        scrollableItemLayoutsRef.current.set(name, {
          x: rect.left - innerLeft,
          width: rect.width,
        });
      }
    }
    handleScrollableTabBarReady();
    scheduleScrollableTabAlignment();
  }, [
    handleScrollableTabBarReady,
    scheduleScrollableTabAlignment,
    scrollable,
    scrollableTabStructure,
    tabNames,
  ]);

  const clearDirectTabPressTimer = useCallback(() => {
    if (directTabPressTimerId.current) {
      clearTimeout(directTabPressTimerId.current);
      directTabPressTimerId.current = null;
    }
  }, []);

  const clearDirectTabPressSettleTimer = useCallback(() => {
    if (directTabPressSettleTimerId.current) {
      clearTimeout(directTabPressSettleTimerId.current);
      directTabPressSettleTimerId.current = null;
    }
  }, []);

  const resetDirectTabPressState = useCallback(() => {
    directTabPressResyncCountRef.current = 0;
    directTabPressTargetIndex.value = -1;
    directTabPressStartedAt.value = 0;
    directTabPressReachedAt.value = 0;
  }, [
    directTabPressReachedAt,
    directTabPressStartedAt,
    directTabPressTargetIndex,
  ]);

  const scheduleDirectTabPressSettleReset = useCallback(
    (targetIndex: number) => {
      clearDirectTabPressTimer();
      clearDirectTabPressSettleTimer();
      directTabPressSettleTimerId.current = setTimeout(() => {
        directTabPressSettleTimerId.current = null;
        if (directTabPressTargetIndex.value !== targetIndex) {
          return;
        }

        const tabName = tabNames[targetIndex] ?? focusedTab.value;
        const focusedIndex = tabNames.findIndex(
          (name) => name === focusedTab.value,
        );
        const indexDecimalValue = indexDecimal?.value;
        const isIndexSettled =
          indexDecimalValue === undefined ||
          Math.abs(indexDecimalValue - targetIndex) < 0.001;

        if (
          (focusedIndex !== targetIndex || !isIndexSettled) &&
          directTabPressResyncCountRef.current < 1
        ) {
          directTabPressResyncCountRef.current += 1;
          directTabPressReachedAt.value = Date.now();
          if (useDirectTabPressIndicatorAnimation) {
            displayIndexDecimal.value = targetIndex;
          }
          onTabPress(tabName);
          scheduleDirectTabPressSettleReset(targetIndex);
          return;
        }

        resetDirectTabPressState();
        setCurrentTab(tabName);
      }, DIRECT_TAB_PRESS_SETTLE_TIMEOUT);
    },
    [
      clearDirectTabPressSettleTimer,
      clearDirectTabPressTimer,
      displayIndexDecimal,
      directTabPressReachedAt,
      directTabPressTargetIndex,
      focusedTab,
      indexDecimal,
      onTabPress,
      resetDirectTabPressState,
      tabNames,
      useDirectTabPressIndicatorAnimation,
    ],
  );

  useEffect(
    () => () => {
      clearListViewTimer();
      clearDirectTabPressTimer();
      clearDirectTabPressSettleTimer();
    },
    [
      clearDirectTabPressSettleTimer,
      clearDirectTabPressTimer,
      clearListViewTimer,
    ],
  );

  const handleTabPress = useThrottledCallback((name: string) => {
    const now = Date.now();
    clearDirectTabPressTimer();
    clearDirectTabPressSettleTimer();
    directTabPressResyncCountRef.current = 0;
    const targetIndex = tabNames.findIndex((tabName) => tabName === name);
    const focusedIndex = tabNames.findIndex(
      (tabName) => tabName === focusedTab.value,
    );
    const currentTabIndex = tabNames.findIndex(
      (tabName) => tabName === currentTab,
    );
    const currentIndex =
      useDirectTabPressHandling && currentTabIndex >= 0
        ? currentTabIndex
        : focusedIndex;
    const shouldHoldDirectPress =
      useDirectTabPressHandling &&
      indexDecimal &&
      targetIndex >= 0 &&
      currentIndex >= 0 &&
      targetIndex !== currentIndex &&
      (directTabPressAnimationMode === 'instant' ||
        Math.abs(targetIndex - currentIndex) > 1);
    const shouldAnimateDirectPress =
      shouldHoldDirectPress &&
      useDirectTabPressIndicatorAnimation &&
      directTabPressAnimationMode === 'timing' &&
      Math.abs(targetIndex - currentIndex) > 1;

    if (shouldHoldDirectPress) {
      directTabPressResyncCountRef.current = 0;
      directTabPressTargetIndex.value = targetIndex;
      directTabPressStartedAt.value = now;
      directTabPressReachedAt.value = 0;
      if (useDirectTabPressIndicatorAnimation) {
        if (shouldAnimateDirectPress) {
          displayIndexDecimal.value = indexDecimal.value;
          displayIndexDecimal.value = withTiming(targetIndex, {
            duration: DIRECT_TAB_PRESS_ANIMATION_DURATION,
          });
        } else {
          displayIndexDecimal.value = targetIndex;
        }
      }
      directTabPressTimerId.current = setTimeout(() => {
        directTabPressTimerId.current = null;
        if (directTabPressTargetIndex.value !== targetIndex) {
          return;
        }
        clearDirectTabPressSettleTimer();
        resetDirectTabPressState();
        setCurrentTab(focusedTab.value);
      }, DIRECT_TAB_PRESS_NATIVE_SYNC_TIMEOUT);
    } else if (useDirectTabPressHandling) {
      resetDirectTabPressState();
    }
    lastTabClickAt.value = now;
    setCurrentTab(name);
    scrollToTab(name);
    onTabPress(name);
  }, 50);

  useAnimatedReaction(
    () => focusedTab.value,
    (result, previous) => {
      const targetIndex = directTabPressTargetIndex.value;
      const resultIndex = tabNames.findIndex((tabName) => tabName === result);
      const directElapsedMs = Date.now() - directTabPressStartedAt.value;
      const reachedAt = directTabPressReachedAt.value;
      const settleElapsedMs = reachedAt > 0 ? Date.now() - reachedAt : 0;
      const shouldHoldDirectTarget =
        useDirectTabPressHandling &&
        targetIndex >= 0 &&
        resultIndex >= 0 &&
        resultIndex !== targetIndex &&
        (directElapsedMs < DIRECT_TAB_PRESS_NATIVE_SYNC_TIMEOUT ||
          (reachedAt > 0 && settleElapsedMs < DIRECT_TAB_PRESS_SETTLE_TIMEOUT));

      if (shouldHoldDirectTarget) {
        return;
      }

      const tabClickElapsedMs = Date.now() - lastTabClickAt.value;
      if (tabClickElapsedMs < 300) {
        return;
      }
      if (result !== previous && previous) {
        runOnJS(setCurrentTab)(result);
        if (scrollable) {
          runOnJS(scrollToTab)(result);
        }
      }
    },
    [
      directTabPressStartedAt,
      directTabPressReachedAt,
      directTabPressTargetIndex,
      lastTabClickAt,
      scrollable,
      tabNames,
      useDirectTabPressHandling,
    ],
  );

  useAnimatedReaction(
    () => {
      if (!indexDecimal) {
        return null;
      }
      return indexDecimal.value;
    },
    (result) => {
      if (result === null) {
        return;
      }

      if (!useDirectTabPressHandling) {
        return;
      }

      const targetIndex = directTabPressTargetIndex.value;
      if (targetIndex < 0) {
        return;
      }

      const hasReachedTarget = Math.abs(result - targetIndex) < 0.001;
      const hasTimedOut =
        Date.now() - directTabPressStartedAt.value >
        DIRECT_TAB_PRESS_NATIVE_SYNC_TIMEOUT;

      if (hasReachedTarget && directTabPressReachedAt.value <= 0) {
        directTabPressReachedAt.value = Date.now();
        runOnJS(scheduleDirectTabPressSettleReset)(targetIndex);
        return;
      }

      if (hasTimedOut) {
        directTabPressTargetIndex.value = -1;
        directTabPressStartedAt.value = 0;
        directTabPressReachedAt.value = 0;
        runOnJS(clearDirectTabPressTimer)();
        runOnJS(clearDirectTabPressSettleTimer)();
      }
    },
    [
      clearDirectTabPressSettleTimer,
      clearDirectTabPressTimer,
      directTabPressStartedAt,
      directTabPressReachedAt,
      directTabPressTargetIndex,
      indexDecimal,
      scheduleDirectTabPressSettleReset,
      useDirectTabPressHandling,
    ],
  );

  const isPill = variant === 'pill';
  const isText = variant === 'text';

  const tabItems = useMemo(() => {
    if (useAnimatedDefault && animatedDefaultIndexDecimal) {
      return tabNames.map((name, index) => (
        <AnimatedTabBarItem
          key={name}
          name={name}
          index={index}
          indexDecimal={animatedDefaultIndexDecimal}
          isFocused={currentTab === name}
          onPress={handleTabPress}
          tabItemStyle={tabItemStyle}
          focusedTabStyle={focusedTabStyle}
          onItemLayout={handleItemLayout}
        />
      ));
    }
    if (useAnimatedPill && indexDecimal) {
      return tabNames.map((name, index) => (
        <AnimatedPillTabBarItem
          key={name}
          name={name}
          index={index}
          indexDecimal={indexDecimal}
          onPress={handleTabPress}
          onItemLayout={handleItemLayout}
        />
      ));
    }
    // Only activate animated pill text/bg on items once the pill indicator
    // background is ready (all items have reported layout).  Before that,
    // the focused tab would get textInverse (white) color with no dark
    // background behind it, making the label invisible on cold start.
    const pillIndicatorReady = itemsLayout.length === tabNames.length;
    const hasAnimatedIndicator =
      useAnimatedPillIndicator && !!renderItem && pillIndicatorReady;
    const shouldPassAnimatedProps =
      hasAnimatedIndicator || useAnimatedTextColor;
    return tabNames.map((name, index) => {
      const itemNode = renderItem ? (
        renderItem(
          {
            name,
            isFocused: currentTab === name,
            onPress: handleTabPress,
            tabItemStyle,
            focusedTabStyle,
            variant,
            textSize,
            focusedTextSize,
            hideActiveIndicator,
            animatedPillIndicator: hasAnimatedIndicator,
            indexDecimal: shouldPassAnimatedProps ? indexDecimal : undefined,
            index: shouldPassAnimatedProps ? index : undefined,
          },
          index,
        )
      ) : (
        <TabBarItem
          key={name}
          name={name}
          isFocused={currentTab === name}
          onPress={handleTabPress}
          tabItemStyle={tabItemStyle}
          focusedTabStyle={focusedTabStyle}
          variant={variant}
          textSize={textSize}
          focusedTextSize={focusedTextSize}
          hideActiveIndicator={hideActiveIndicator}
          indexDecimal={useAnimatedTextColor ? indexDecimal : undefined}
          index={useAnimatedTextColor ? index : undefined}
        />
      );
      // Wrap with onLayout to collect layout data for animated pill indicator
      if (useAnimatedPillIndicator && renderItem) {
        return (
          <View
            key={name}
            // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
            onLayout={(e: LayoutChangeEvent) => {
              const { x, width } = e.nativeEvent.layout;
              handleItemLayout(index, { x, width });
            }}
          >
            {itemNode}
          </View>
        );
      }
      // renderItem output may lack a key (ITabBarItemProps has no key field),
      // so key it here to keep the mapped array keyed by tab name.
      if (renderItem) {
        return <Fragment key={name}>{itemNode}</Fragment>;
      }
      return itemNode;
    });
  }, [
    useAnimatedDefault,
    useAnimatedPill,
    useAnimatedPillIndicator,
    useAnimatedTextColor,
    animatedDefaultIndexDecimal,
    indexDecimal,
    currentTab,
    focusedTabStyle,
    handleTabPress,
    handleItemLayout,
    itemsLayout,
    renderItem,
    focusedTextSize,
    hideActiveIndicator,
    tabItemStyle,
    tabNames,
    textSize,
    variant,
  ]);
  const pillIndicator = useMemo(() => {
    if (!useAnimatedPillIndicator || !indexDecimal) {
      return null;
    }
    if (itemsLayout.length !== tabNames.length) {
      return null;
    }
    return (
      <AnimatedPillIndicator
        indexDecimal={indexDecimal}
        itemsLayout={itemsLayout}
      />
    );
  }, [useAnimatedPillIndicator, indexDecimal, itemsLayout, tabNames.length]);

  const content = useMemo(() => {
    if (scrollable) {
      return null;
    }
    // Text variant reuses the pill scroll container (horizontal ScrollView +
    // gradient masks + toolbar row); pillIndicator is already null for it.
    if (isPill || isText) {
      return (
        <ScrollableTabBarContent
          tabItems={tabItems}
          pillIndicator={pillIndicator}
          renderToolbar={renderToolbar?.({ focusedTab: currentTab })}
          contentContainerStyle={
            isText ? TEXT_SCROLL_CONTENT_STYLE : PILL_SCROLL_CONTENT_STYLE
          }
          itemsGap={isText ? undefined : '$2'}
        />
      );
    }
    if (useAnimatedDefault && animatedDefaultIndexDecimal) {
      return (
        <>
          <XStack ai="center" jc="space-between">
            <XStack position="relative">
              {tabItems}
              {itemsLayout.length === tabNames.length &&
              !hideActiveIndicator ? (
                <AnimatedIndicator
                  indexDecimal={animatedDefaultIndexDecimal}
                  itemsLayout={itemsLayout}
                />
              ) : null}
            </XStack>
            {renderToolbar?.({ focusedTab: currentTab })}
          </XStack>
          {divider ? <Divider /> : null}
        </>
      );
    }
    return (
      <>
        <XStack ai="center" jc="space-between">
          <XStack>{tabItems}</XStack>
          {renderToolbar?.({ focusedTab: currentTab })}
        </XStack>
        {divider ? <Divider /> : null}
      </>
    );
  }, [
    useAnimatedDefault,
    animatedDefaultIndexDecimal,
    hideActiveIndicator,
    itemsLayout,
    tabNames.length,
    currentTab,
    divider,
    isPill,
    isText,
    pillIndicator,
    renderToolbar,
    scrollable,
    tabItems,
  ]);

  const handleRenderItem = useCallback(
    ({ item, index }: { item: string; index: number }) => {
      const name = item;
      return renderItem ? (
        renderItem(
          {
            name,
            isFocused: currentTab === name,
            onPress: handleTabPress,
            tabItemStyle,
            focusedTabStyle,
            variant,
            textSize,
            focusedTextSize,
            hideActiveIndicator,
          },
          index,
        )
      ) : (
        <TabBarItem
          key={name}
          name={name}
          isFocused={currentTab === name}
          onPress={handleTabPress}
          tabItemStyle={tabItemStyle}
          focusedTabStyle={focusedTabStyle}
          variant={variant}
          textSize={textSize}
          focusedTextSize={focusedTextSize}
          hideActiveIndicator={hideActiveIndicator}
        />
      );
    },
    [
      currentTab,
      focusedTabStyle,
      focusedTextSize,
      handleTabPress,
      hideActiveIndicator,
      renderItem,
      tabItemStyle,
      textSize,
      variant,
    ],
  );

  const handleScrollableItemLayout = useCallback(
    (name: string, structure: string, event: LayoutChangeEvent) => {
      if (structure !== scrollableTabStructureRef.current) {
        return;
      }
      let { x, width } = event.nativeEvent.layout;
      const node = scrollableItemNodesRef.current.get(name);
      const innerView = scrollViewRef.current?.getInnerViewNode?.() as
        | HTMLElement
        | undefined;
      if (node?.getBoundingClientRect && innerView?.getBoundingClientRect) {
        const rect = node.getBoundingClientRect();
        x = rect.left - innerView.getBoundingClientRect().left;
        width = rect.width;
      }
      const previous = scrollableItemLayoutsRef.current.get(name);
      if (previous?.x === x && previous.width === width) {
        return;
      }
      scrollableItemLayoutsRef.current.set(name, { x, width });
      lastScrollAlignmentRef.current = null;
      handleScrollableTabBarReady();
      scheduleScrollableTabAlignment();
    },
    [handleScrollableTabBarReady, scheduleScrollableTabAlignment],
  );

  const handleScrollableLayout = useCallback(
    (structure: string, event: LayoutChangeEvent) => {
      if (structure !== scrollableTabStructureRef.current) {
        return;
      }
      const width = event.nativeEvent.layout.width;
      if (scrollableViewportWidthRef.current !== width) {
        scrollableViewportWidthRef.current = width;
        lastScrollAlignmentRef.current = null;
      }
      handleScrollableTabBarReady();
      scheduleScrollableTabAlignment();
    },
    [handleScrollableTabBarReady, scheduleScrollableTabAlignment],
  );

  const handleScrollableContentSizeChange = useCallback(
    (structure: string, width: number) => {
      if (structure !== scrollableTabStructureRef.current) {
        return;
      }
      if (scrollableContentWidthRef.current !== width) {
        scrollableContentWidthRef.current = width;
        lastScrollAlignmentRef.current = null;
      }
      handleScrollableTabBarReady();
      scheduleScrollableTabAlignment();
    },
    [handleScrollableTabBarReady, scheduleScrollableTabAlignment],
  );

  return scrollable ? (
    <YStack
      position={TAB_BAR_POSITION as any}
      top={0}
      bg="$bgApp"
      zIndex={10}
      userSelect="none"
      {...containerStyle}
    >
      <XStack alignItems="center" gap="$2" justifyContent="space-between">
        {platformEnv.isNative ? (
          <ListView
            style={
              fillAvailableSpace
                ? TAB_LIST_FILL_AVAILABLE_SPACE_STYLE
                : TAB_LIST_VIEW_STYLE
            }
            useFlashList
            data={tabNames}
            ref={listViewRef}
            horizontal
            pr="$4"
            contentContainerStyle={TAB_CONTENT_CONTAINER_STYLE}
            renderItem={handleRenderItem as any}
            onLayout={handleScrollableTabBarReady}
            onContentSizeChange={handleScrollableTabBarReady}
            showsHorizontalScrollIndicator={showsHorizontalScrollIndicator}
          />
        ) : (
          <ScrollView
            style={
              fillAvailableSpace
                ? TAB_LIST_FILL_AVAILABLE_SPACE_STYLE
                : TAB_LIST_VIEW_STYLE
            }
            ref={scrollViewRef}
            horizontal
            pr="$4"
            contentContainerStyle={TAB_CONTENT_CONTAINER_STYLE}
            // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
            onLayout={(event) =>
              handleScrollableLayout(scrollableTabStructure, event)
            }
            // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
            onContentSizeChange={(width) =>
              handleScrollableContentSizeChange(scrollableTabStructure, width)
            }
            showsHorizontalScrollIndicator={showsHorizontalScrollIndicator}
          >
            {tabNames.map((name, index) => (
              <View
                key={name}
                testID={`tab-bar-scroll-item-${name}`}
                // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
                ref={(node) => {
                  if (node) {
                    scrollableItemNodesRef.current.set(
                      name,
                      node as unknown as HTMLElement,
                    );
                  } else {
                    scrollableItemNodesRef.current.delete(name);
                  }
                }}
                // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
                onLayout={(event: LayoutChangeEvent) =>
                  handleScrollableItemLayout(
                    name,
                    scrollableTabStructure,
                    event,
                  )
                }
              >
                {handleRenderItem({ item: name, index })}
              </View>
            ))}
          </ScrollView>
        )}
        {renderToolbar ? (
          <XStack>{renderToolbar({ focusedTab: currentTab })}</XStack>
        ) : null}
      </XStack>
      {divider ? <Divider /> : null}
    </YStack>
  ) : (
    <YStack
      userSelect="none"
      pointerEvents="box-none"
      bg="$bgApp"
      className="onekey-tabs-header"
      position={TAB_BAR_POSITION as any}
      top={0}
      zIndex={10}
      {...containerStyle}
    >
      {content}
    </YStack>
  );
}
