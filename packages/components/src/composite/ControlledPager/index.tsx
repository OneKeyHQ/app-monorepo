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
  CONTROLLED_PAGER_WHEEL_IDLE_MS,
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
    // Pages are placed with physical offsets and the track moves physically;
    // in RTL `left` would flip to the right and leave the viewport blank.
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
  // Pages are laid out LTR (above); their content keeps the app direction.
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
  // Bumped whenever the caller moves the index by itself (indicator, arrow,
  // screen reader). A gesture that started before such a change is stale: it
  // must not report its page or move the track away from the new index.
  const indexVersion = useSharedValue(0);
  const indexVersionRef = useRef(0);
  const gestureVersion = useSharedValue(0);
  const [visibleRange, setVisibleRange] = useState<[number, number]>([
    index,
    index,
  ]);
  // Mount every page between the old and the new index in the same render
  // that moves the index, before the track starts sliding past them.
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
    if (targetRef.current === index) {
      return;
    }
    targetRef.current = index;
    indexVersionRef.current += 1;
    indexVersion.value = indexVersionRef.current;
    target.value = index;
    progress.value = withTiming(index, PAGE_ANIMATION);
  }, [index, indexVersion, progress, swipeSettleCount, target]);

  const handleSwipeSettled = useCallback(
    (nextPage: number, basePage: number, version: number) => {
      if (version !== indexVersionRef.current) {
        // The caller moved on while this result was on its way.
        return;
      }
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
            // The index changed during the drag: follow it, report nothing.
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

  // Web: a horizontal touchpad swipe (wheel events) turns one page, like the
  // scrollable list this pager replaced. Momentum events of the same swipe
  // are absorbed until the wheel goes quiet.
  const wheelStateRef = useRef<IControlledPagerWheelState>({
    distance: 0,
    lockedDirection: 0,
  });
  const wheelIdleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(
    () => () => {
      clearTimeout(wheelIdleTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    if (platformEnv.isNative || !swipeEnabled || count <= 1) {
      return undefined;
    }
    const node = viewportRef.current as unknown as HTMLElement | null;
    if (!node || typeof node.addEventListener !== 'function') {
      return undefined;
    }
    const handleWheel = (event: WheelEvent) => {
      // Lines or pages (deltaMode 1 / 2) are rare for horizontal wheels;
      // treat them as one clear step.
      const scale = event.deltaMode === 0 ? 1 : 100;
      const { step, handled } = resolveWheelStep(wheelStateRef.current, {
        deltaX: event.deltaX * scale,
        deltaY: event.deltaY * scale,
        ctrlKey: event.ctrlKey,
      });
      if (!handled) {
        return;
      }
      // Keep the browser from scrolling or swiping back in history.
      event.preventDefault();
      clearTimeout(wheelIdleTimerRef.current);
      wheelIdleTimerRef.current = setTimeout(() => {
        wheelStateRef.current = { distance: 0, lockedDirection: 0 };
      }, CONTROLLED_PAGER_WHEEL_IDLE_MS);
      if (step !== 0) {
        stepPage(step);
      }
    };
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [count, stepPage, swipeEnabled]);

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
