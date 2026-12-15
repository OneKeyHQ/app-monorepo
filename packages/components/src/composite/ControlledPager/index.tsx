import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';

import { I18nManager, StyleSheet, View } from 'react-native';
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
  getTrackRange,
  getUndampedProgress,
  isPageMounted,
  resolveSwipeTarget,
  resolveWheelStep,
} from './controlledPagerUtils';

import type { IControlledPagerWheelState } from './controlledPagerUtils';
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
const ACCESSIBILITY_ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];
const A11Y_ACTION_STEPS: Record<string, number> = {
  increment: 1,
  decrement: -1,
};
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
    // Offsets and the track are physical; RTL would flip `left` (blank pages).
    direction: 'ltr',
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
  pageContent: {
    flex: 1,
    direction: 'rtl',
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
  /** Name of the adjustable element (a slider on web) screen readers see. */
  accessibilityLabel?: string;
  /** Names the page in the announced value: "<name>, 3 / 11". */
  getPageAccessibilityLabel?: (item: T, index: number) => string;
  /**
   * Keeps decorative page content (media only) out of the pager's announced
   * label. Pages are never reachable one by one: the pager is one element.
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
  // JS-side mirror of `target`. `version` counts index changes the caller
  // made itself; a gesture started before one is stale and reports nothing.
  const targetRef = useRef({ page: index, version: 0 });
  const indexVersion = useSharedValue(0);
  const gestureVersion = useSharedValue(0);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([
    index,
    index,
  ]);
  // Mount the pages a long jump slides past before the track moves.
  const [renderedIndex, setRenderedIndex] = useState(index);
  if (renderedIndex !== index) {
    setRenderedIndex(index);
    setVisibleRange(([start, end]) => [
      Math.min(start, renderedIndex, index),
      Math.max(end, renderedIndex, index),
    ]);
  }
  // Bumped after every swipe so the sync effect below runs even when the
  // caller declines the swipe and `index` stays the same.
  const [swipeSettleCount, setSwipeSettleCount] = useState(0);

  useEffect(() => {
    const sync = targetRef.current;
    if (sync.page === index) {
      return;
    }
    sync.page = index;
    sync.version += 1;
    indexVersion.value = sync.version;
    target.value = index;
    progress.value = withTiming(index, PAGE_ANIMATION);
  }, [index, indexVersion, progress, swipeSettleCount, target]);

  const handleSwipeSettled = useCallback(
    (nextPage: number, basePage: number, version: number) => {
      if (version !== targetRef.current.version) {
        return;
      }
      targetRef.current.page = nextPage;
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
    () => getTrackRange(progress.value, target.value),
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
          gestureVersion.value = indexVersion.value;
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

          if (gestureVersion.value !== indexVersion.value) {
            progress.value = withTiming(target.value, PAGE_ANIMATION);
            return;
          }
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
          runOnJS(handleSwipeSettled)(nextPage, basePage, gestureVersion.value);
        }),
    [
      count,
      dragBasePage,
      dragStartProgress,
      gestureVersion,
      handleSwipeSettled,
      indexVersion,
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
    (event: AccessibilityActionEvent) =>
      stepPage(A11Y_ACTION_STEPS[event.nativeEvent.actionName] ?? 0),
    [stepPage],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    setPageWidth((prev) => (prev === width ? prev : width));
  }, []);

  // Web: no image drag ghost; arrow keys while the pager (an ARIA slider) has
  // focus and a horizontal touchpad swipe each step one page.
  const viewportRef = useRef<ComponentRef<typeof View>>(null);
  const wheelRef = useRef<IControlledPagerWheelState>({
    distance: 0,
    lockedDirection: 0,
    lastEventAt: 0,
  });
  useEffect(() => {
    const node = viewportRef.current as unknown as HTMLElement | null;
    if (platformEnv.isNative || typeof node?.addEventListener !== 'function') {
      return undefined;
    }
    const canStep = swipeEnabled && count > 1;
    const handleDragStart = (event: Event) => event.preventDefault();
    const handleKeyDown = (event: KeyboardEvent) => {
      const delta = WEB_KEY_STEPS[event.key] ?? 0;
      if (
        delta !== 0 &&
        event.target === event.currentTarget &&
        !event.defaultPrevented &&
        !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      ) {
        event.preventDefault();
        stepPage(delta);
      }
    };
    const handleWheel = (event: WheelEvent) => {
      const scale = event.deltaMode === 0 ? 1 : 100;
      const { step, handled } = resolveWheelStep(wheelRef.current, {
        deltaX: event.deltaX * scale,
        deltaY: event.deltaY * scale,
        ctrlKey: event.ctrlKey,
        now: event.timeStamp,
      });
      if (canStep && handled) {
        event.preventDefault(); // no page scroll or history swipe
        stepPage(step);
      }
    };
    node.addEventListener('dragstart', handleDragStart);
    node.addEventListener('keydown', handleKeyDown);
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener('dragstart', handleDragStart);
      node.removeEventListener('keydown', handleKeyDown);
      node.removeEventListener('wheel', handleWheel);
    };
  }, [count, stepPage, swipeEnabled]);

  // Only `accessibilityRole="adjustable"` sets the iOS Adjustable trait
  // (`role="slider"` does not). A single page is not adjustable.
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
    const content = renderItem({
      item,
      index: pageIndex,
      isActive: pageIndex === index,
    });
    pages.push(
      <View
        key={keyExtractor(item, pageIndex)}
        style={pageStyles[pageIndex]}
        aria-hidden={pageIndex !== index}
      >
        {I18nManager.isRTL ? (
          <View style={styles.pageContent}>{content}</View>
        ) : (
          content
        )}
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
