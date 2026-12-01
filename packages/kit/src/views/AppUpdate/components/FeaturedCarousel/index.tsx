import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  Badge,
  IconButton,
  LinearGradient,
  ScrollView,
  Stack,
} from '@onekeyhq/components';
import type { IFeaturedItem } from '@onekeyhq/shared/src/appUpdate/featuredChangelog';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AppUpdateTestIDs } from '../../testIDs';
import { FeaturedMedia } from '../FeaturedMedia';

import {
  CONTENT_SPRING_CONFIG,
  MEDIA_HEIGHT,
  OPACITY_FALLOFF,
  SLIDE_TRANSLATE_FACTOR,
  TAP_JUMP_DISTANCE,
  TAP_JUMP_DURATION_MS,
  TAP_JUMP_NEW_SLIDE_DELAY_MS,
} from './constants';
import { FeaturedIndicator } from './FeaturedIndicator';
import { FeaturedContentSlide } from './FeaturedSlide';
import { useCarouselGesture } from './useCarouselGesture';
import { useHeightSpring } from './useHeightSpring';

import type { LayoutChangeEvent } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

export interface IFeaturedCarouselRef {
  next: () => void;
}

export interface IFeaturedCarouselProps {
  features: IFeaturedItem[];
  badgeText: string;
  showCloseButton: boolean;
  onClose: () => void;
  onActiveFeatureChange?: (feature: IFeaturedItem, index: number) => void;
  /** Optional out-prop: gets `MEDIA_HEIGHT + content height` written each frame
   * so a parent can drive its own explicit-height wrapper for a smooth dialog
   * resize on platforms whose container doesn't transition auto-height. */
  totalHeight?: SharedValue<number>;
  /** Size the content region to the tallest slide so swiping never resizes
   * the container (native overlay sheets cannot follow per-frame changes). */
  lockHeightToTallest?: boolean;
  /** Cap for the whole carousel (media + content) while the height is locked;
   * slides taller than the remaining content space scroll vertically. */
  maxHeight?: number;
}

const FILL_REGION_STYLE = { bottom: 0 } as const;

interface ISlideWrapperProps {
  index: number;
  progress: SharedValue<number>;
  slideWidth: number;
  fillRegion?: boolean;
  children: React.ReactNode;
}

function SlideWrapper({
  index,
  progress,
  slideWidth,
  fillRegion,
  children,
}: ISlideWrapperProps) {
  const animatedStyle = useAnimatedStyle(() => {
    const offset = index - progress.value;
    const translateX = offset * slideWidth * SLIDE_TRANSLATE_FACTOR;
    const opacity = Math.max(
      0,
      Math.min(1, 1 - Math.abs(offset) * OPACITY_FALLOFF),
    );
    return {
      transform: [{ translateX }],
      opacity,
    };
  });

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          width: '100%',
        },
        fillRegion ? FILL_REGION_STYLE : null,
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}

// 'slideRole' distinguishes old vs new slide in jump mode (avoids colliding with HTML/ARIA 'role')
type IJumpSlideRole = 'old' | 'new';

interface IJumpSlideWrapperProps {
  slideRole: IJumpSlideRole;
  jumpFromIndex: SharedValue<number>;
  jumpToIndex: SharedValue<number>;
  jumpProgress: SharedValue<number>;
  fillRegion?: boolean;
  children: React.ReactNode;
}

function JumpSlideWrapper({
  slideRole,
  jumpFromIndex,
  jumpToIndex,
  jumpProgress,
  fillRegion,
  children,
}: IJumpSlideWrapperProps) {
  const animatedStyle = useAnimatedStyle(() => {
    const direction = Math.sign(jumpToIndex.value - jumpFromIndex.value);
    const t = jumpProgress.value;

    if (slideRole === 'old') {
      // 0 → 1 mapped to translate 0 → -direction * TAP_JUMP_DISTANCE, opacity 1 → 0
      return {
        transform: [{ translateX: -direction * TAP_JUMP_DISTANCE * t }],
        opacity: 1 - t,
      };
    }

    // 'new': starts after delay, normalized to [0, 1] over remaining duration
    const delayFraction = TAP_JUMP_NEW_SLIDE_DELAY_MS / TAP_JUMP_DURATION_MS;
    const tNew = Math.max(
      0,
      Math.min(1, (t - delayFraction) / (1 - delayFraction)),
    );
    return {
      transform: [{ translateX: direction * TAP_JUMP_DISTANCE * (1 - tNew) }],
      opacity: tNew,
    };
  });

  return (
    <Animated.View
      style={[
        { position: 'absolute', top: 0, left: 0, right: 0, width: '100%' },
        fillRegion ? FILL_REGION_STYLE : null,
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}

export const FeaturedCarousel = forwardRef<
  IFeaturedCarouselRef,
  IFeaturedCarouselProps
>(function FeaturedCarousel(
  {
    features,
    badgeText,
    showCloseButton,
    onClose,
    onActiveFeatureChange,
    totalHeight,
    lockHeightToTallest = false,
    maxHeight,
  }: IFeaturedCarouselProps,
  ref,
) {
  const progress = useSharedValue(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);

  // measuredHeights[i] = onLayout-reported content height of slide i
  const measuredHeights = useSharedValue<number[]>([]);

  // Jump-mode shared values
  const isJumping = useSharedValue(false);
  const jumpFromIndex = useSharedValue(0);
  const jumpToIndex = useSharedValue(0);
  const jumpProgress = useSharedValue(0);

  const [jumpIndices, setJumpIndices] = useState<{
    from: number;
    to: number;
  } | null>(null);
  const isJumpingJs = jumpIndices !== null;
  // Synchronous mirror of "a jump animation is in flight", readable inside
  // jumpTo without a stale closure. It stays true from the moment a jump starts
  // until jumpIndices is cleared on settle, so re-entrant navigation (arrow or
  // indicator tap) during the ~180ms jump is ignored. Without it, a second tap
  // takes the distance<=1 branch and moves progress/activeIndex while the
  // in-flight jump's jumpIndices still drives jump-mode rendering, briefly
  // leaving the visible slide out of step with the footer CTA and active index.
  const isJumpAnimatingRef = useRef(false);

  const heightSpring = useHeightSpring({
    progress,
    measuredHeights,
    lockToTallest: lockHeightToTallest,
    lockedMaxHeight:
      maxHeight === undefined ? undefined : maxHeight - MEDIA_HEIGHT,
  });

  // Web-only: cancel the browser's native drag-ghost on the media. RN-web's
  // View doesn't forward onDragStart and the shared Image chain doesn't
  // forward `draggable` to the underlying <img>, so we suppress the bubbled
  // dragstart once on the shared media container — it covers every slide and
  // both the image and video branches. The addEventListener guard makes this a
  // no-op on native.
  const mediaContainerRef = useRef<unknown>(null);
  useEffect(() => {
    const node = mediaContainerRef.current as {
      addEventListener?: HTMLElement['addEventListener'];
      removeEventListener?: HTMLElement['removeEventListener'];
    } | null;
    if (!node || typeof node.addEventListener !== 'function') {
      return undefined;
    }
    const preventDrag = (event: Event) => event.preventDefault();
    node.addEventListener('dragstart', preventDrag);
    return () => node.removeEventListener?.('dragstart', preventDrag);
  }, []);

  const onContainerLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setContainerWidth((prev) => (prev === w ? prev : w));
  }, []);

  const handleContentLayout = useCallback(
    (slideIndex: number, height: number) => {
      if (measuredHeights.value[slideIndex] === height) return;
      const next = [...measuredHeights.value];
      next[slideIndex] = height;
      measuredHeights.value = next;
    },
    [measuredHeights],
  );

  const jumpTo = useCallback(
    (target: number) => {
      // A jump animation is still settling — ignore re-entrant navigation until
      // it finishes so jumpIndices, progress and activeIndex converge together.
      if (isJumpAnimatingRef.current) return;
      const clamped = Math.max(0, Math.min(features.length - 1, target));
      const distance = Math.abs(clamped - activeIndex);

      if (distance > 1) {
        // Jump mode: snap progress immediately, run a short timing transition for old/new slides
        isJumpAnimatingRef.current = true;
        jumpFromIndex.value = activeIndex;
        jumpToIndex.value = clamped;
        jumpProgress.value = 0;
        isJumping.value = true;
        progress.value = clamped; // snap so indicator is correct

        // Set jumpIndices synchronously (before React re-renders from the
        // setActiveIndex below) so the carousel enters jump-mode rendering
        // on the very next frame. Relying solely on useAnimatedReaction to
        // mirror isJumping → jumpIndices causes a 1-frame flicker where the
        // snapped progress briefly shows the destination slide at full
        // opacity in normal-mode rendering before jump-mode kicks in.
        setJumpIndices({ from: activeIndex, to: clamped });

        jumpProgress.value = withTiming(
          1,
          { duration: TAP_JUMP_DURATION_MS },
          (finished) => {
            'worklet';

            if (finished) {
              isJumping.value = false;
            }
          },
        );
        setActiveIndex(clamped);
      } else {
        progress.value = withSpring(clamped, CONTENT_SPRING_CONFIG);
        setActiveIndex(clamped);
      }
    },
    [
      activeIndex,
      features.length,
      isJumping,
      jumpFromIndex,
      jumpToIndex,
      jumpProgress,
      progress,
    ],
  );

  useImperativeHandle(ref, () => ({ next: () => jumpTo(activeIndex + 1) }), [
    jumpTo,
    activeIndex,
  ]);

  const onCommit = useCallback((target: number) => {
    setActiveIndex(target);
  }, []);

  const panGesture = useCarouselGesture({
    progress,
    slideWidth: containerWidth,
    count: features.length,
    onCommit,
    enabled: !isJumpingJs, // disable swipe during jump animation
  });

  // Sync activeIndex from progress on settle (for video play/pause + CTA data)
  useAnimatedReaction(
    () => Math.round(progress.value),
    (rounded, prev) => {
      if (rounded !== prev) {
        runOnJS(setActiveIndex)(rounded);
      }
    },
  );

  // Clears jump-mode render state and its synchronous mirror once the timing
  // animation settles, re-enabling navigation.
  const endJump = useCallback(() => {
    isJumpAnimatingRef.current = false;
    setJumpIndices(null);
  }, []);

  // Clear jump state when the timing animation completes.
  // (Entry to jump mode is set synchronously inside jumpTo to avoid a
  // 1-frame normal-mode flash; only the exit needs worklet → JS bridge.)
  useAnimatedReaction(
    () => isJumping.value,
    (current, prev) => {
      if (prev === true && current === false) {
        runOnJS(endJump)();
      }
    },
  );

  // If features shrinks below the current activeIndex (e.g., a refetch while
  // the dialog is open), clamp before reading. Without this, both the indicator
  // and the visible slide can drift out of sync (progress stays past max).
  useEffect(() => {
    if (features.length > 0 && activeIndex >= features.length) {
      const lastIdx = features.length - 1;
      setActiveIndex(lastIdx);
      progress.value = lastIdx;
    }
  }, [features.length, activeIndex, progress]);

  // Notify parent on active change
  useEffect(() => {
    const feature = features[activeIndex];
    if (feature) onActiveFeatureChange?.(feature, activeIndex);
  }, [activeIndex, features, onActiveFeatureChange]);

  const contentRegionStyle = useAnimatedStyle(() => ({
    height: heightSpring.value,
  }));

  // Total carousel height = media + content. Drives outer wrapper height AND
  // optionally exposes to parent so it can size the dialog frame explicitly.
  const totalHeightStyle = useAnimatedStyle(() => ({
    height: MEDIA_HEIGHT + heightSpring.value,
  }));
  useAnimatedReaction(
    () => MEDIA_HEIGHT + heightSpring.value,
    (h) => {
      if (totalHeight) totalHeight.value = h;
    },
  );

  // Render window: activeIndex ± 1 (3 slides max)
  const renderIndices = [activeIndex - 1, activeIndex, activeIndex + 1].filter(
    (i) => i >= 0 && i < features.length,
  );

  function renderSlides(
    keyPrefix: 'media' | 'content',
    renderInner: (feature: IFeaturedItem, idx: number) => React.ReactNode,
    fillRegion = false,
  ) {
    if (containerWidth === 0) return null;

    if (isJumpingJs && jumpIndices) {
      const oldFeature = features[jumpIndices.from];
      const newFeature = features[jumpIndices.to];
      return (
        <>
          {oldFeature ? (
            <JumpSlideWrapper
              slideRole="old"
              fillRegion={fillRegion}
              jumpFromIndex={jumpFromIndex}
              jumpToIndex={jumpToIndex}
              jumpProgress={jumpProgress}
            >
              {renderInner(oldFeature, jumpIndices.from)}
            </JumpSlideWrapper>
          ) : null}
          {newFeature ? (
            <JumpSlideWrapper
              slideRole="new"
              fillRegion={fillRegion}
              jumpFromIndex={jumpFromIndex}
              jumpToIndex={jumpToIndex}
              jumpProgress={jumpProgress}
            >
              {renderInner(newFeature, jumpIndices.to)}
            </JumpSlideWrapper>
          ) : null}
        </>
      );
    }

    return renderIndices.map((i) => {
      const feature = features[i];
      if (!feature) return null;
      return (
        <SlideWrapper
          key={`${keyPrefix}-${i}`}
          index={i}
          progress={progress}
          slideWidth={containerWidth}
          fillRegion={fillRegion}
        >
          {renderInner(feature, i)}
        </SlideWrapper>
      );
    });
  }

  // Prev / next arrows for quick feature switching (desktop-friendly). Each
  // arrow sits over a black edge gradient so it stays legible on bright media,
  // and is shown only when there's a slide to move to. pointerEvents="box-none"
  // keeps the swipe gesture live everywhere except the button itself.
  const renderArrow = (dir: 'prev' | 'next') => {
    const isPrev = dir === 'prev';
    const canMove = isPrev
      ? activeIndex > 0
      : activeIndex < features.length - 1;
    if (!canMove) return null;
    return (
      <Stack
        position="absolute"
        top={0}
        bottom={0}
        left={isPrev ? 0 : undefined}
        right={isPrev ? undefined : 0}
        pl={isPrev ? '$3' : undefined}
        pr={isPrev ? undefined : '$3'}
        justifyContent="center"
        // 'box-none' has no CSS equivalent — on web it computes to 'auto',
        // turning this full-height strip into a solid click layer that
        // swallowed the top-right close button. Use CSS 'none' on web (the
        // button below restores 'auto'); keep native's real 'box-none'.
        pointerEvents={platformEnv.isNative ? 'box-none' : 'none'}
      >
        <LinearGradient
          pointerEvents="none"
          position="absolute"
          top={0}
          bottom={0}
          left={isPrev ? 0 : undefined}
          right={isPrev ? undefined : 0}
          width={72}
          colors={
            isPrev
              ? ['rgba(0,0,0,0.5)', 'transparent']
              : ['transparent', 'rgba(0,0,0,0.5)']
          }
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
        />
        <IconButton
          testID={
            isPrev
              ? AppUpdateTestIDs.featuredCarouselPrevBtn
              : AppUpdateTestIDs.featuredCarouselNextBtn
          }
          icon={isPrev ? 'ChevronLeftOutline' : 'ChevronRightOutline'}
          variant="tertiary"
          size="medium"
          iconProps={{ color: '$whiteA12' }}
          // Restores click handling under the web 'none' container above.
          pointerEvents="auto"
          onPress={() => jumpTo(activeIndex + (isPrev ? -1 : 1))}
        />
      </Stack>
    );
  };

  return (
    <Animated.View onLayout={onContainerLayout} style={totalHeightStyle}>
      {/* Media region: fixed height, slides absolutely positioned */}
      <GestureDetector gesture={panGesture}>
        <Stack
          ref={mediaContainerRef as any}
          height={MEDIA_HEIGHT}
          position="relative"
          overflow="hidden"
        >
          {renderSlides('media', (feature, i) => (
            <FeaturedMedia
              feature={feature}
              height={MEDIA_HEIGHT}
              isActive={i === activeIndex}
            />
          ))}
          {/* Top scrim covers the badge + close-button zone so the chrome
              stays readable on bright or low-contrast media. Raw rgba on
              purpose: LinearGradient.colors is an array prop and Tamagui
              does not resolve theme tokens inside it. */}
          <LinearGradient
            pointerEvents="none"
            position="absolute"
            top={0}
            left={0}
            right={0}
            height={80}
            colors={['rgba(0,0,0,0.5)', 'transparent']}
          />
          <Badge
            position="absolute"
            top="$5"
            left="$5"
            badgeType="default"
            badgeSize="sm"
            bg="$whiteA4"
          >
            <Badge.Text color="$whiteA12">{badgeText}</Badge.Text>
          </Badge>
          {showCloseButton ? (
            <IconButton
              testID={AppUpdateTestIDs.featuredCarouselCloseBtn}
              position="absolute"
              top="$5"
              right="$5"
              icon="CrossedSmallOutline"
              size="small"
              onPress={onClose}
              bg="$whiteA4"
              hoverStyle={{ bg: '$whiteA5' }}
              pressStyle={{ bg: '$whiteA6' }}
              iconProps={{ color: '$whiteA10' }}
            />
          ) : null}
          {renderArrow('prev')}
          {renderArrow('next')}
          <FeaturedIndicator
            count={features.length}
            progress={progress}
            onJump={jumpTo}
          />
        </Stack>
      </GestureDetector>

      {/* Content region: animated height, slides absolutely positioned. */}
      <Animated.View
        style={[
          { position: 'relative', overflow: 'hidden' },
          contentRegionStyle,
        ]}
      >
        {/* Locked mode needs every slide's height up front, not only the
            rendered window, so the tallest one is known before swiping. */}
        {lockHeightToTallest && containerWidth > 0
          ? features.map((feature, i) => (
              <Stack
                key={`measure-${i}`}
                position="absolute"
                top={0}
                left={0}
                right={0}
                opacity={0}
                pointerEvents="none"
                aria-hidden
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <FeaturedContentSlide
                  feature={feature}
                  slideIndex={i}
                  onContentLayout={handleContentLayout}
                />
              </Stack>
            ))
          : null}
        {renderSlides(
          'content',
          (feature, i) => {
            const slide = (
              <FeaturedContentSlide
                feature={feature}
                slideIndex={i}
                onContentLayout={handleContentLayout}
              />
            );
            // The locked region may be shorter than this slide when it is
            // capped to the sheet, so let the slide scroll inside it. Only the
            // active slide gets a scroll view: Android's BottomSheetBehavior
            // binds to the first nested-scrolling child it finds on layout, so
            // an offscreen neighbour's scroll view would hijack vertical drags.
            // Swapping the view type on activation also forces that re-layout.
            return lockHeightToTallest && i === activeIndex ? (
              <ScrollView
                flex={1}
                bounces={false}
                nestedScrollEnabled
                testID={AppUpdateTestIDs.featuredCarouselContentScroll}
              >
                {slide}
              </ScrollView>
            ) : (
              slide
            );
          },
          lockHeightToTallest,
        )}
      </Animated.View>
    </Animated.View>
  );
});
