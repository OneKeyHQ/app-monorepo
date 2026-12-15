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

import type {
  AccessibilityActionEvent,
  LayoutChangeEvent,
  StyleProp,
  ViewProps,
  ViewStyle,
} from 'react-native';

const PAGE_ANIMATION = { duration: 280, easing: Easing.out(Easing.cubic) };
const PAN_ACTIVE_OFFSET_X: [number, number] = [-10, 10];
const PAN_FAIL_OFFSET_Y: [number, number] = [-15, 15];
const ACCESSIBILITY_ACTIONS = [
  { name: 'increment' as const },
  { name: 'decrement' as const },
];
// Horizontal paging only: Up / Down stay with page scrolling.
const WEB_KEY_STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowLeft: -1,
};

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
   * The user asked for another page: a swipe settled on it, or a screen
   * reader (increment / decrement) or the arrow keys on web stepped to it.
   * Update `index` to accept it; a caller that keeps the old `index` sends
   * the pager back to it.
   */
  onIndexChange: (index: number) => void;
  renderItem: (info: IControlledPagerRenderItemInfo<T>) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  /** Pages kept mounted on each side of `index`. Defaults to 1. */
  windowSize?: number;
  /** Defaults to true. Programmatic `index` changes still animate when off. */
  swipeEnabled?: boolean;
  /**
   * Screen readers see the pager as one adjustable element (a slider on web)
   * and step one page per increment / decrement (VoiceOver swipe up / down,
   * TalkBack adjust, Left / Right arrow keys on web).
   */
  accessibilityLabel?: string;
  /**
   * Names the current page in the announced value ("<name>, 3 / 11"), so a
   * screen reader says where each step landed.
   */
  getPageAccessibilityLabel?: (item: T, index: number) => string;
  /**
   * Hides the pages' content from screen readers. Defaults to false.
   *
   * With more than one page the pager is a single adjustable element, so
   * screen readers do not step into its pages either way; without a static
   * `accessibilityLabel`, iOS builds the pager's label from the pages'
   * content. Turn this on when pages are decorative (media only) so their
   * labels stay out of the pager's announcement.
   */
  hidePagesFromAccessibility?: boolean;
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
  accessibilityLabel,
  getPageAccessibilityLabel,
  hidePagesFromAccessibility = false,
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

  // Screen reader and keyboard paging: one page from the caller's index.
  const stepPage = useCallback(
    (delta: number) => {
      const next = clampPageIndex(index + delta, count);
      if (next !== index) {
        onIndexChange(next);
      }
    },
    [count, index, onIndexChange],
  );
  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'increment') {
        stepPage(1);
      } else if (event.nativeEvent.actionName === 'decrement') {
        stepPage(-1);
      }
    },
    [stepPage],
  );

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

  // Web: arrow keys step pages while the pager (an ARIA slider) has focus.
  useEffect(() => {
    if (platformEnv.isNative) {
      return undefined;
    }
    const node = viewportRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target !== event.currentTarget ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      const delta = WEB_KEY_STEPS[event.key] ?? 0;
      if (delta !== 0) {
        event.preventDefault();
        stepPage(delta);
      }
    };
    node.addEventListener('keydown', handleKeyDown);
    return () => node.removeEventListener('keydown', handleKeyDown);
  }, [stepPage]);

  // Native: `accessibilityRole="adjustable"` is what sets the iOS Adjustable
  // trait (VoiceOver swipe up / down) and Android's SeekBar class; `role` has
  // no trait mapping for "slider" on iOS. Web: an ARIA slider with focus.
  // A single page is not adjustable.
  let accessibilityProps: ViewProps = {};
  if (count > 1) {
    const position = `${index + 1} / ${count}`;
    const pageLabel = getPageAccessibilityLabel?.(data[index], index);
    accessibilityProps = {
      'aria-label': accessibilityLabel,
      'aria-valuemin': 1,
      'aria-valuemax': count,
      'aria-valuenow': index + 1,
      'aria-valuetext': pageLabel ? `${pageLabel}, ${position}` : position,
      ...(platformEnv.isNative
        ? {
            accessible: true,
            accessibilityRole: 'adjustable',
            accessibilityActions: ACCESSIBILITY_ACTIONS,
            onAccessibilityAction: handleAccessibilityAction,
          }
        : { role: 'slider', tabIndex: 0 }),
    };
  }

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
        {...accessibilityProps}
      >
        <Animated.View
          style={trackStyles}
          aria-hidden={hidePagesFromAccessibility ? count > 1 : undefined}
        >
          {pages}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
