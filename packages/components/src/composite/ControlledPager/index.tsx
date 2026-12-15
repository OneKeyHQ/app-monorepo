import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';

import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  clampPageIndex,
  getDragProgress,
  getUndampedProgress,
  isPageMounted,
  resolveSwipeTarget,
} from './controlledPagerUtils';

import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';

const PAGE_ANIMATION = { duration: 280, easing: Easing.out(Easing.cubic) };
const PAN_ACTIVE_OFFSET_X: [number, number] = [-10, 10];
const PAN_FAIL_OFFSET_Y: [number, number] = [-15, 15];

const styles = StyleSheet.create({
  viewport: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    ...(platformEnv.isNative ? null : { userSelect: 'none' as const }),
  },
  track: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  page: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  unmeasuredPage: {
    left: 0,
    width: '100%',
  },
});

export interface IControlledPagerRenderItemInfo<T> {
  item: T;
  index: number;
  /** True only for the page at the controlled `index`. */
  isActive: boolean;
}

export interface IControlledPagerProps<T> {
  data: readonly T[];
  /**
   * The selected page. The caller owns it: the pager animates to every new
   * value and never changes it by itself.
   */
  index: number;
  /**
   * A swipe settled on another page. Update `index` to accept it; a caller
   * that keeps the old `index` sends the pager back to it.
   */
  onIndexChange: (index: number) => void;
  renderItem: (info: IControlledPagerRenderItemInfo<T>) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  /** Pages kept mounted on each side of `index`. Defaults to 1. */
  windowSize?: number;
  /** Defaults to true. Programmatic `index` changes still animate when off. */
  swipeEnabled?: boolean;
  testID?: string;
}

/**
 * A horizontal pager whose page index lives only in the caller.
 *
 * It draws pages side by side on one translated track (Reanimated) and reads a
 * horizontal pan (Gesture Handler). Nothing on screen writes the index back:
 * no scroll events, no viewability callbacks and no recycled cells, so a late
 * event can never move the caller to a stale page.
 */
export function ControlledPager<T>({
  data,
  index: rawIndex,
  onIndexChange,
  renderItem,
  keyExtractor,
  windowSize = 1,
  swipeEnabled = true,
  testID,
}: IControlledPagerProps<T>) {
  const count = data.length;
  const index = clampPageIndex(rawIndex, count);
  const [pageWidth, setPageWidth] = useState(0);
  // Position of the track, in pages.
  const progress = useSharedValue(index);
  // Page the track is heading to. A drag that starts mid-animation counts
  // from here.
  const target = useSharedValue(index);
  const dragStartProgress = useSharedValue(index);
  const dragBasePage = useSharedValue(index);
  // JS-side mirror of `target`, so render code never reads a shared value.
  const targetRef = useRef(index);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([
    index,
    index,
  ]);
  // Bumped after every swipe so the sync effect below runs even when the
  // caller declines the swipe and `index` stays the same.
  const [swipeSettleCount, setSwipeSettleCount] = useState(0);

  useEffect(() => {
    if (targetRef.current === index) {
      return;
    }
    targetRef.current = index;
    target.value = index;
    progress.value = withTiming(index, PAGE_ANIMATION);
  }, [index, progress, swipeSettleCount, target]);

  const handleSwipeSettled = useCallback(
    (nextPage: number, basePage: number) => {
      targetRef.current = nextPage;
      if (nextPage !== basePage) {
        onIndexChange(nextPage);
      }
      setSwipeSettleCount((value) => value + 1);
    },
    [onIndexChange],
  );

  const updateVisibleRange = useCallback((start: number, end: number) => {
    setVisibleRange((prev) =>
      prev[0] === start && prev[1] === end ? prev : [start, end],
    );
  }, []);

  useAnimatedReaction(
    () => [Math.floor(progress.value), Math.ceil(progress.value)] as const,
    (range, prev) => {
      if (!prev || range[0] !== prev[0] || range[1] !== prev[1]) {
        runOnJS(updateVisibleRange)(range[0], range[1]);
      }
    },
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX(PAN_ACTIVE_OFFSET_X)
        .failOffsetY(PAN_FAIL_OFFSET_Y)
        .enabled(swipeEnabled && pageWidth > 0 && count > 1)
        .onStart(() => {
          'worklet';

          cancelAnimation(progress);
          dragStartProgress.value = getUndampedProgress(progress.value, count);
          dragBasePage.value = target.value;
        })
        .onUpdate((event) => {
          'worklet';

          progress.value = getDragProgress({
            startProgress: dragStartProgress.value,
            translationX: event.translationX,
            pageWidth,
            count,
          });
        })
        .onEnd((event, success) => {
          'worklet';

          const basePage = dragBasePage.value;
          const nextPage = resolveSwipeTarget({
            basePage,
            translationX: event.translationX,
            velocityX: event.velocityX,
            pageWidth,
            count,
            completed: success,
          });
          target.value = nextPage;
          progress.value = withTiming(nextPage, PAGE_ANIMATION);
          runOnJS(handleSwipeSettled)(nextPage, basePage);
        }),
    [
      count,
      dragBasePage,
      dragStartProgress,
      handleSwipeSettled,
      pageWidth,
      progress,
      swipeEnabled,
      target,
    ],
  );

  const trackStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pageWidth > 0 ? -progress.value * pageWidth : 0 },
    ],
  }));

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    setPageWidth((prev) => (prev === width ? prev : width));
  }, []);

  // Web: stop the browser's image drag ghost from hijacking a mouse swipe.
  const viewportRef = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (platformEnv.isNative) {
      return undefined;
    }
    const node = viewportRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') {
      return undefined;
    }
    const preventDrag = (event: Event) => event.preventDefault();
    node.addEventListener('dragstart', preventDrag);
    return () => node.removeEventListener('dragstart', preventDrag);
  }, []);

  const trackStyles = useMemo<StyleProp<ViewStyle>>(
    () => [styles.track, trackStyle as ViewStyle],
    [trackStyle],
  );
  // Before the first layout only the selected page renders, full width.
  const pageStyles = useMemo<StyleProp<ViewStyle>[]>(
    () =>
      Array.from({ length: count }, (_, pageIndex) => [
        styles.page,
        pageWidth > 0
          ? { left: pageIndex * pageWidth, width: pageWidth }
          : styles.unmeasuredPage,
      ]),
    [count, pageWidth],
  );

  const pages: ReactNode[] = [];
  data.forEach((item, pageIndex) => {
    const isMounted =
      pageWidth > 0
        ? isPageMounted({ pageIndex, index, windowSize, visibleRange })
        : pageIndex === index;
    if (!isMounted) {
      return;
    }
    pages.push(
      <View
        key={keyExtractor(item, pageIndex)}
        style={pageStyles[pageIndex]}
        aria-hidden={pageIndex !== index}
      >
        {renderItem({ item, index: pageIndex, isActive: pageIndex === index })}
      </View>,
    );
  });

  return (
    <GestureDetector gesture={panGesture}>
      <View
        ref={viewportRef}
        testID={testID}
        onLayout={handleLayout}
        style={styles.viewport}
      >
        <Animated.View style={trackStyles}>{pages}</Animated.View>
      </View>
    </GestureDetector>
  );
}
