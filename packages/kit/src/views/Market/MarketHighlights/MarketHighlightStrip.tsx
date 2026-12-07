import { useEffect, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren, ReactNode, RefObject } from 'react';

import Animated, {
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  GlassView,
  LinearGradient,
  NumberSizeableText,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useTheme,
} from '@onekeyhq/components';
import type { IElement, IXStackProps } from '@onekeyhq/components';
import { getChartColorWithAlpha } from '@onekeyhq/kit/src/components/LightweightChart/utils/chartColor';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IMarketHighlight } from '@onekeyhq/shared/types/marketV2';

import { LeverageBadge } from '../components/PerpsBadges';
import { PriceChangePercentage } from '../components/PriceChangePercentage';
import { prewarmMarketTokenImages } from '../MarketDetailV2/utils/marketDetailImagePreload';
import { EModalMarketRoutes } from '../router/types';

import { MarketHighlightSpeaker } from './MarketHighlightSpeaker';
import { useMarketHighlightQuotes } from './useMarketHighlightQuotes';

import type { IMarketHighlightQuote } from './useMarketHighlightQuotes';
import type { SharedValue } from 'react-native-reanimated';

// 12 top + 40 strip, with no gap below the strip.
export const MARKET_HIGHLIGHT_MOBILE_HEADER_HEIGHT = 52;
// 24 top + 48 strip, matching the Market desktop design; the banner list
// below supplies its own top gap.
export const MARKET_HIGHLIGHT_DESKTOP_HEADER_HEIGHT = 72;
// The capsule row: the strip as a two-line capsule beside a trailing control,
// both as tall as a system bar button and centered in a row as tall as the
// wallet home header's, so its glass buttons keep their place across tabs.
export const MARKET_HIGHLIGHT_CAPSULE_HEIGHT = 44;
export const MARKET_HIGHLIGHT_CAPSULE_HEADER_HEIGHT = 56;

const STRIP_MAX_WIDTH = 960;
const STRIP_HEIGHT_DESKTOP = 48;
const STRIP_HEIGHT_MOBILE = 40;
const MAX_CAROUSEL_HIGHLIGHTS = 5;
const CAROUSEL_INTERVAL_MS = timerUtils.getTimeDurationMs({ seconds: 4 });
// After a hover/press pause ends, the next switch comes sooner than a full
// interval.
const CAROUSEL_RESUME_DELAY_MS = timerUtils.getTimeDurationMs({ seconds: 2 });
// Matches the pace of the reference ticker: a gentle ease in and out.
const CAROUSEL_TRANSITION_MS = 600;
// Rows only travel the height of the content (28px asset chips) instead of
// the full strip, so the slide stays tight around the text.
const CAROUSEL_ROW_HEIGHT = 28;
// A stacked row is the title line (20) above the asset line (16).
const CAROUSEL_STACKED_ASSET_LINE_HEIGHT = 16;
const CAROUSEL_STACKED_ROW_HEIGHT = 20 + CAROUSEL_STACKED_ASSET_LINE_HEIGHT;
// Keeps a long symbol from squeezing out the highlight title.
const ASSET_SYMBOL_MAX_WIDTH = 84;

// On web, true only for keyboard focus (`:focus-visible`), so a mouse click
// that also focuses the button does not count. Native has no such state.
function isKeyboardFocused(target: unknown): boolean {
  if (platformEnv.isNative) return true;
  const element = target as
    | { matches?: (selector: string) => boolean }
    | null
    | undefined;
  if (typeof element?.matches !== 'function') return true;
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}

type IPressEvent = Parameters<NonNullable<IXStackProps['onPress']>>[0];

// Drops the focus a mouse click leaves behind, so closing the modal does not
// restore it onto the pressed element and keep the carousel paused.
function blurPointerFocus(event: IPressEvent) {
  const target = event?.currentTarget as unknown as {
    blur?: () => void;
  } | null;
  if (!isKeyboardFocused(target)) target?.blur?.();
}

function CarouselItem({
  highlight,
  quotes,
  compact,
  stacked,
  itemProps,
  active,
  onItemPress,
}: {
  highlight: IMarketHighlight;
  quotes: Map<string, IMarketHighlightQuote> | undefined;
  compact: boolean;
  // The title above the assets instead of beside them, inside a capsule that
  // takes the press for whichever headline is in view.
  stacked: boolean;
  itemProps: IXStackProps;
  active: boolean;
  onItemPress: (highlight: IMarketHighlight) => void;
}) {
  // The capsule's asset line holds one asset: its name, price and change.
  const assets = highlight.assets.slice(0, compact || stacked ? 1 : 2);
  // That line shows the price while it has room for it. Its full width is only
  // measured with the price in it, so a wider capsule brings the price back.
  const [assetLineWidth, setAssetLineWidth] = useState(0);
  const [assetFullWidth, setAssetFullWidth] = useState(0);
  const priceFits =
    assetLineWidth === 0 || assetFullWidth <= assetLineWidth + 0.5;
  const showsPrice = stacked ? priceFits : !compact;
  // Without the price, a line still too long gives up the end of the symbol.
  const stackedShrinkProps =
    stacked && !showsPrice ? { flexShrink: 1, minWidth: 0 } : undefined;
  const stackedAssetLineProps: IXStackProps = {
    h: CAROUSEL_STACKED_ASSET_LINE_HEIGHT,
    overflow: 'hidden',
    onLayout: (event) => setAssetLineWidth(event.nativeEvent.layout.width),
  };
  const stackedAssetProps: IXStackProps = stackedShrinkProps ?? {
    onLayout: (event) => setAssetFullWidth(event.nativeEvent.layout.width),
  };
  const itemLayoutAndPressProps: IXStackProps = stacked
    ? { flex: 1, flexDirection: 'column' }
    : {
        flexShrink: 1,
        alignItems: 'center',
        gap: '$3',
        role: 'button',
        tabIndex: active ? 0 : -1,
        cursor: 'pointer',
        ...itemProps,
        onPress: (event) => {
          blurPointerFocus(event);
          onItemPress(highlight);
        },
      };
  return (
    <XStack minWidth={0} {...itemLayoutAndPressProps}>
      <SizableText
        flexShrink={1}
        minWidth={0}
        size="$bodyMdMedium"
        numberOfLines={1}
      >
        {highlight.title}
      </SizableText>
      <XStack
        alignItems="center"
        flexShrink={0}
        {...(stacked ? stackedAssetLineProps : null)}
      >
        {assets.map((asset, index) => {
          const identity = getMarketWatchlistKey(asset.favorite);
          const quote = quotes?.get(identity);
          const maxLeverage =
            asset.type === 'perp' ? quote?.maxLeverage : undefined;
          return (
            <XStack
              key={`${identity}:${index}`}
              alignItems="center"
              gap="$1.5"
              // Stacked, the asset starts on the title's leading edge.
              {...(stacked ? stackedAssetProps : { px: '$2', py: '$1' })}
            >
              <Token size="xxs" tokenImageUri={quote?.logoUrl} />
              <XStack alignItems="center" gap="$2" {...stackedShrinkProps}>
                <SizableText
                  size={stacked ? '$bodySmMedium' : '$headingSm'}
                  // The 12pt heading token would uppercase the symbol.
                  fontWeight="600"
                  numberOfLines={1}
                  maxWidth={ASSET_SYMBOL_MAX_WIDTH}
                  {...stackedShrinkProps}
                >
                  {asset.symbol}
                </SizableText>
                {!stacked && maxLeverage && maxLeverage > 0 ? (
                  <LeverageBadge leverage={maxLeverage} compact />
                ) : null}
                <XStack alignItems="center" gap="$1.5">
                  {showsPrice ? (
                    <NumberSizeableText
                      size={stacked ? '$bodySm' : '$bodyMd'}
                      color={stacked ? '$textSubdued' : undefined}
                      formatter="price"
                      formatterOptions={{ currency: '$' }}
                      numberOfLines={1}
                    >
                      {quote?.price ?? '-'}
                    </NumberSizeableText>
                  ) : null}
                  <PriceChangePercentage
                    numberOfLines={1}
                    size={stacked ? '$bodySm' : '$bodyMd'}
                  >
                    {quote?.priceChange24hPercent}
                  </PriceChangePercentage>
                </XStack>
              </XStack>
            </XStack>
          );
        })}
      </XStack>
    </XStack>
  );
}

function CarouselRow({
  position,
  rowIndex,
  height,
  active,
  children,
}: {
  position: SharedValue<number>;
  rowIndex: number;
  height: number;
  active: boolean;
  children: ReactNode;
}) {
  // Fade rows in and out as they slide through the viewport.
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(
      position.value,
      [rowIndex - 1, rowIndex, rowIndex + 1],
      [0, 1, 0],
      Extrapolation.CLAMP,
    ),
  }));
  return (
    <Animated.View
      // Off-screen rows only fade out, so hide them from screen readers,
      // keyboard focus and pointer events as well.
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      aria-hidden={!active}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      pointerEvents={active ? 'auto' : 'none'}
      style={[{ height, flexDirection: 'row', alignItems: 'center' }, style]}
    >
      {children}
    </Animated.View>
  );
}

function HighlightCarousel({
  items,
  quotes,
  compact,
  stacked = false,
  paused,
  isFocused,
  height,
  itemProps,
  onItemPress,
  activeItemRef,
}: {
  items: IMarketHighlight[];
  quotes: Map<string, IMarketHighlightQuote> | undefined;
  compact: boolean;
  stacked?: boolean;
  paused: boolean;
  isFocused: boolean;
  height: number;
  itemProps: IXStackProps;
  onItemPress: (highlight: IMarketHighlight) => void;
  // Kept on the headline in view, for a press on the capsule around it.
  activeItemRef?: RefObject<IMarketHighlight | undefined>;
}) {
  const reducedMotion = useReducedMotion();
  const count = items.length;
  // `position` is the row index currently in view. One extra copy of the
  // first item sits after the last, so the loop always slides upward and
  // snaps back to 0 once the copy is fully in view.
  const position = useSharedValue(0);
  const stepRef = useRef(0);
  // Keep the trailing copy interactive until it snaps back to the first row.
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    stepRef.current = 0;
    position.value = 0;
    setActiveIndex(0);
  }, [count, position]);

  const wasPausedRef = useRef(false);

  useEffect(() => {
    if (!isFocused) {
      // Settle the current headline while hidden so it cannot resume mid-slide.
      cancelAnimation(position);
      position.value = stepRef.current;
      setActiveIndex(stepRef.current);
      wasPausedRef.current = false;
      return;
    }
    if (paused) {
      wasPausedRef.current = true;
      return;
    }
    if (count < 2) return;
    const advance = () => {
      const next = stepRef.current + 1;
      stepRef.current = next >= count ? 0 : next;
      setActiveIndex(next);
      position.value = withTiming(
        next,
        {
          duration: reducedMotion ? 0 : CAROUSEL_TRANSITION_MS,
          easing: Easing.inOut(Easing.cubic),
        },
        (finished) => {
          if (finished && next >= count) {
            position.value = 0;
            runOnJS(setActiveIndex)(0);
          }
        },
      );
    };
    const firstDelay = wasPausedRef.current
      ? CAROUSEL_RESUME_DELAY_MS
      : CAROUSEL_INTERVAL_MS;
    wasPausedRef.current = false;
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      advance();
      interval = setInterval(advance, CAROUSEL_INTERVAL_MS);
    }, firstDelay);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [count, isFocused, paused, position, reducedMotion]);

  useEffect(() => () => cancelAnimation(position), [position]);

  // On web, Tab focus into a row mid-slide makes the browser scroll this
  // `overflow: hidden` box, and that offset would outlive the animation.
  // `overflow: clip` is not scrollable; the scroll reset covers engines
  // without `clip`.
  const clipRef = useRef<IElement>(null);
  useEffect(() => {
    if (platformEnv.isNative) return;
    const node = clipRef.current as HTMLElement | null;
    if (!node?.style) return;
    node.style.overflow = 'clip';
    const resetScroll = () => {
      if (node.scrollTop !== 0) node.scrollTop = 0;
    };
    node.addEventListener('scroll', resetScroll);
    return () => node.removeEventListener('scroll', resetScroll);
  }, []);

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -position.value * height }],
  }));

  const rows = count > 1 ? [...items, items[0]] : items;
  if (activeItemRef) activeItemRef.current = rows[activeIndex] ?? items[0];

  return (
    <YStack ref={clipRef} flex={1} minWidth={0} h={height} overflow="hidden">
      <Animated.View style={trackStyle}>
        {rows.map((item, rowIndex) => (
          <CarouselRow
            key={`${item.highlightId}:${rowIndex}`}
            position={position}
            rowIndex={rowIndex}
            height={height}
            active={rowIndex === activeIndex}
          >
            <CarouselItem
              highlight={item}
              quotes={quotes}
              compact={compact}
              stacked={stacked}
              itemProps={itemProps}
              active={rowIndex === activeIndex}
              onItemPress={onItemPress}
            />
          </CarouselRow>
        ))}
      </Animated.View>
    </YStack>
  );
}

const capsuleGlassStyle = {
  flex: 1,
  height: MARKET_HIGHLIGHT_CAPSULE_HEIGHT,
  borderRadius: 9999,
} as const;

// The strip's surface in the capsule row: Liquid Glass on iOS 26, a plain pill
// like the search bar's elsewhere. The whole capsule is one press target.
function HighlightCapsule({
  children,
  pressProps,
}: PropsWithChildren<{ pressProps?: IXStackProps }>) {
  const contentProps: IXStackProps = {
    alignItems: 'center',
    gap: '$2.5',
    pl: '$3.5',
    pr: '$4',
    ...pressProps,
  };
  if (isLiquidGlassAvailable()) {
    return (
      <GlassView
        isInteractive
        glassEffectStyle="regular"
        style={capsuleGlassStyle}
      >
        {/* Inside the glass, so a touch also drives its own press animation. */}
        <XStack flex={1} {...contentProps}>
          {children}
        </XStack>
      </GlassView>
    );
  }
  return (
    <XStack
      flex={1}
      h={MARKET_HIGHLIGHT_CAPSULE_HEIGHT}
      borderRadius="$full"
      bg="$bgStrong"
      {...(pressProps
        ? {
            hoverStyle: { bg: '$bgStrongHover' },
            pressStyle: { bg: '$bgStrongActive' },
          }
        : null)}
      {...contentProps}
    >
      {children}
    </XStack>
  );
}

// Liquid Glass casts a wide soft shadow, and the scroller that holds this row
// clips it along the row's top edge. Fading the gap above the capsule into the
// page color turns that hard line into a gradient.
function CapsuleRowTopFade() {
  const color = useTheme().bgApp.val;
  return (
    <LinearGradient
      position="absolute"
      top={0}
      left={0}
      right={0}
      height={
        (MARKET_HIGHLIGHT_CAPSULE_HEADER_HEIGHT -
          MARKET_HIGHLIGHT_CAPSULE_HEIGHT) /
        2
      }
      pointerEvents="none"
      colors={[color, getChartColorWithAlpha(color, 0)]}
    />
  );
}

export function MarketHighlightStrip({
  highlight,
  highlights,
  compact,
  capsule = false,
  trailingAction,
}: {
  highlight: IMarketHighlight | undefined;
  highlights: IMarketHighlight[] | undefined;
  compact: boolean;
  // The small-screen layouts: the strip as a two-line capsule.
  capsule?: boolean;
  // A control that shares the capsule's row, such as the search button.
  trailingAction?: ReactNode;
}) {
  const navigation = useAppNavigation();
  const locale = useLocaleVariant();
  const isFocused = useRouteIsFocused();
  const [hovered, setHovered] = useState(false);
  const [pressing, setPressing] = useState(false);
  // Keyboard focus also pauses rotation, otherwise the focused item would
  // rotate out of view and leave focus on a hidden row.
  const [focused, setFocused] = useState(false);
  const activeItemRef = useRef<IMarketHighlight | undefined>(undefined);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(pressTimerRef.current), []);
  const headerHeight = compact
    ? MARKET_HIGHLIGHT_MOBILE_HEADER_HEIGHT
    : MARKET_HIGHLIGHT_DESKTOP_HEADER_HEIGHT;
  const stripHeight = compact ? STRIP_HEIGHT_MOBILE : STRIP_HEIGHT_DESKTOP;
  const carouselItems = useMemo(() => {
    const items = highlights?.slice(0, MAX_CAROUSEL_HIGHLIGHTS);
    if (items?.length) return items;
    return highlight ? [highlight] : [];
  }, [highlight, highlights]);
  const quoteAssets = useMemo(
    () =>
      carouselItems.length
        ? (highlights ?? carouselItems).flatMap((item) =>
            item.assets.slice(0, 3),
          )
        : undefined,
    [carouselItems, highlights],
  );
  const quotes = useMarketHighlightQuotes(quoteAssets);
  useEffect(() => {
    quotes?.forEach((quote) => {
      prewarmMarketTokenImages({ tokenImageUri: quote.logoUrl });
    });
  }, [quotes]);

  const containerPt = compact ? '$3' : '$6';
  // Inline, only the visible text block is interactive, not the whole strip
  // width. In the capsule row these go on the capsule.
  const itemProps: IXStackProps = {
    onHoverIn: () => setHovered(true),
    onHoverOut: () => setHovered(false),
    onFocus: (event) => {
      if (isKeyboardFocused(event?.target)) setFocused(true);
    },
    onBlur: () => setFocused(false),
    onPressIn: () => {
      clearTimeout(pressTimerRef.current);
      setPressing(true);
    },
    onPressOut: () => {
      // Hold the current item briefly so a tap does not land on a moving
      // target on touch devices.
      pressTimerRef.current = setTimeout(() => setPressing(false), 1500);
    },
  };
  const onItemPress = (pressed: IMarketHighlight) => {
    defaultLogger.market.home.marketHighlightClick({
      highlightId: pressed.highlightId,
    });
    navigation.pushModal(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MarketHighlights,
      params: {
        initialHighlightId: pressed.highlightId,
        initialQuotes: quotes ? [...quotes] : undefined,
        initialHighlights: highlights
          ? { locale, items: highlights }
          : undefined,
      },
    });
  };

  if (capsule) {
    return (
      <XStack
        testID="market-highlights-strip"
        px="$5"
        h={MARKET_HIGHLIGHT_CAPSULE_HEADER_HEIGHT}
        alignItems="center"
        gap="$2"
      >
        <HighlightCapsule
          pressProps={
            highlight
              ? {
                  role: 'button',
                  tabIndex: 0,
                  cursor: 'pointer',
                  ...itemProps,
                  onPress: (event) => {
                    blurPointerFocus(event);
                    onItemPress(activeItemRef.current ?? highlight);
                  },
                }
              : undefined
          }
        >
          <MarketHighlightSpeaker />
          {highlight ? (
            <HighlightCarousel
              items={carouselItems}
              quotes={quotes}
              compact={compact}
              stacked
              paused={hovered || pressing || focused}
              isFocused={isFocused}
              height={CAROUSEL_STACKED_ROW_HEIGHT}
              itemProps={itemProps}
              onItemPress={onItemPress}
              activeItemRef={activeItemRef}
            />
          ) : (
            <YStack flex={1} gap="$1.5">
              <Skeleton h="$3" w="70%" borderRadius="$1" />
              <Skeleton h="$2.5" w="40%" borderRadius="$1" />
            </YStack>
          )}
        </HighlightCapsule>
        {trailingAction}
        {isLiquidGlassAvailable() ? <CapsuleRowTopFade /> : null}
      </XStack>
    );
  }

  if (!highlight) {
    return (
      <YStack px="$5" pt={containerPt} h={headerHeight}>
        {/* Sized like one line of carousel text, not the whole strip. */}
        <XStack h={stripHeight} alignItems="center">
          <Skeleton
            h={CAROUSEL_ROW_HEIGHT}
            w="100%"
            maxWidth={compact ? 240 : 400}
            borderRadius="$2"
          />
        </XStack>
      </YStack>
    );
  }

  return (
    <YStack px="$5" pt={containerPt} h={headerHeight}>
      <XStack
        testID="market-highlights-strip"
        maxWidth={STRIP_MAX_WIDTH}
        alignSelf="stretch"
        h={stripHeight}
        alignItems="center"
        gap="$2.5"
      >
        <MarketHighlightSpeaker />
        <HighlightCarousel
          items={carouselItems}
          quotes={quotes}
          compact={compact}
          paused={hovered || pressing || focused}
          isFocused={isFocused}
          height={CAROUSEL_ROW_HEIGHT}
          itemProps={itemProps}
          onItemPress={onItemPress}
        />
      </XStack>
    </YStack>
  );
}
