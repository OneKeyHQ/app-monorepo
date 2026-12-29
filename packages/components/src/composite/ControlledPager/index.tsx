import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  clampPageIndex,
  getDragProgress,
  resolveSwipeTarget,
} from './controlledPagerUtils';
import { usePagerWheel } from './usePagerWheel';

import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

const PAGE_ANIMATION = { duration: 280, easing: Easing.out(Easing.cubic) };
const CONTENT_SNAP = {
  mass: 1,
  stiffness: 500,
  damping: 42,
  overshootClamping: true,
} as const;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  viewport: {
    width: '100%',
    overflow: 'hidden',
    // Offsets and the track are physical; RTL would flip `left` (blank pages).
    direction: 'ltr',
    ...(platformEnv.isNative ? null : { userSelect: 'none' as const }),
  },
  track: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  page: { position: 'absolute', top: 0, bottom: 0 },
  preview: { position: 'absolute', top: 0, overflow: 'hidden' },
  contentPage: { position: 'relative', flexGrow: 1, overflow: 'hidden' },
  hidden: { display: 'none' },
  // Page content keeps the app's direction inside the LTR track.
  rtlContent: { direction: 'rtl' },
});

export interface IControlledPagerRenderItemInfo<T> {
  item: T;
  index: number;
  /** True only for the page at the controlled `index`. */
  isActive: boolean;
  /** Includes pages being revealed during a drag or transition. */
  isVisible: boolean;
}

export interface IControlledPagerProps<T> {
  data: readonly T[];
  /** The selected page. Owned by the caller; the pager never changes it. */
  index: number;
  /**
   * Optional track shared with a tab bar. Initialize it at the selected index
   * and leave writes to the pager, including when a swipe is cancelled.
   */
  indexDecimal?: SharedValue<number>;
  /**
   * A swipe (or touchpad swipe on web) asked for another page. Update `index`
   * to accept it; keeping the old `index` sends the pager back.
   */
  onIndexChange: (index: number) => void;
  /** Called once when a horizontal pan starts, before revealing a neighbor. */
  onSwipeStart?: () => void;
  renderItem: (info: IControlledPagerRenderItemInfo<T>) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  /** For short tab sets inside a vertical scroll view. Keep pages mounted
   * and let only the selected page determine the pager height. */
  fitContent?: boolean;
  /** For small, fixed-height tab sets whose lists own independent scroll positions. */
  keepPagesMounted?: boolean;
  swipeEnabled?: boolean;
  testID?: string;
}

/**
 * A horizontal pager whose page index lives only in the caller: pages sit on
 * one track translated by Reanimated and a horizontal pan moves it. No scroll
 * events, viewability callbacks or recycled cells write the index back.
 */
export function ControlledPager<T>({
  data,
  index: rawIndex,
  indexDecimal,
  onIndexChange,
  onSwipeStart,
  renderItem,
  keyExtractor,
  fitContent = false,
  keepPagesMounted = false,
  swipeEnabled = true,
  testID,
}: IControlledPagerProps<T>) {
  const count = data.length;
  const index = clampPageIndex(rawIndex, count);
  const [pageWidth, setPageWidth] = useState(0);
  // Track position in pages, and the page it is heading to (a drag that
  // interrupts an animation counts from there).
  const internalProgress = useSharedValue(index);
  const progress = indexDecimal ?? internalProgress;
  const target = useSharedValue(index);
  const dragStart = useSharedValue({ progress: index, page: index });
  // JS mirror of `target`, and how often JS moved it; a gesture echoes the
  // count the UI thread had applied, so JS can drop overtaken results.
  const targetRef = useRef({ page: index, writes: 0 });
  const targetWrites = useSharedValue(0);
  // Pages the track last reported covering (it may lag a frame behind).
  const [trackRange, setTrackRange] = useState<[number, number]>([
    index,
    index,
  ]);
  // A new index keeps the previous one mounted until the track reports where
  // it is (0 → 8 → 0 before any report still covers 0–8).
  const [renderedIndex, setRenderedIndex] = useState(index);
  if (renderedIndex !== index) {
    setRenderedIndex(index);
    setTrackRange(([start, end]) => [
      Math.min(start, renderedIndex),
      Math.max(end, renderedIndex),
    ]);
  }
  // Bumped after every swipe so the effect below also runs when the caller
  // declines one and `index` stays the same.
  const [settleCount, setSettleCount] = useState(0);

  // Layout effect: the write count moves with the committed index, before a
  // queued swipe result can run against the old one.
  useLayoutEffect(() => {
    if (targetRef.current.page !== index) {
      const writes = targetRef.current.writes + 1;
      targetRef.current = { page: index, writes };
      target.value = index;
      targetWrites.value = writes;
      progress.value = withTiming(index, PAGE_ANIMATION);
    }
  }, [index, progress, settleCount, target, targetWrites]);

  const handleSwipeSettled = useCallback(
    (nextPage: number, basePage: number, writesSeen: number) => {
      // The caller moved the index after the gesture last saw it (also there
      // and back, 0 → 8 → 0).
      if (writesSeen !== targetRef.current.writes) {
        return;
      }
      targetRef.current = { ...targetRef.current, page: nextPage };
      if (nextPage !== basePage) {
        onIndexChange(nextPage);
      }
      setSettleCount((value) => value + 1);
    },
    [onIndexChange],
  );

  const updateTrackRange = useCallback((start: number, end: number) => {
    setTrackRange((prev) =>
      prev[0] === start && prev[1] === end ? prev : [start, end],
    );
  }, []);

  useAnimatedReaction(
    () => [
      Math.min(Math.floor(progress.value), target.value),
      Math.max(Math.ceil(progress.value), target.value),
    ],
    (range, prev) => {
      if (range[0] !== prev?.[0] || range[1] !== prev?.[1]) {
        runOnJS(updateTrackRange)(range[0], range[1]);
      }
    },
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-15, 15])
        .enabled(swipeEnabled && pageWidth > 0 && count > 1)
        .onStart(() => {
          'worklet';

          cancelAnimation(progress);
          dragStart.value = { progress: progress.value, page: target.value };
          if (onSwipeStart) {
            runOnJS(onSwipeStart)();
          }
        })
        .onUpdate((event) => {
          'worklet';

          // The caller moved the index during the drag: leave its animation.
          if (target.value !== dragStart.value.page) {
            return;
          }
          progress.value = getDragProgress(
            dragStart.value,
            event.translationX,
            pageWidth,
            count,
          );
        })
        .onEnd((event, success) => {
          'worklet';

          // The caller moved the index during the drag: follow it, report
          // nothing.
          const isStale = target.value !== dragStart.value.page;
          const basePage = isStale ? target.value : dragStart.value.page;
          const nextPage = isStale
            ? basePage
            : resolveSwipeTarget({
                basePage,
                translationX: event.translationX,
                velocityX: event.velocityX,
                pageWidth,
                count,
                completed: success,
              });
          target.value = nextPage;
          // The track moves in pages, while the gesture reports pixels/second.
          progress.value = fitContent
            ? withSpring(nextPage, {
                ...CONTENT_SNAP,
                velocity:
                  success && !isStale ? -event.velocityX / pageWidth : 0,
              })
            : withTiming(nextPage, PAGE_ANIMATION);
          runOnJS(handleSwipeSettled)(nextPage, basePage, targetWrites.value);
        }),
    [
      count,
      dragStart,
      fitContent,
      handleSwipeSettled,
      onSwipeStart,
      pageWidth,
      progress,
      swipeEnabled,
      target,
      targetWrites,
    ],
  );

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -progress.value * pageWidth }],
  }));

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    setPageWidth((prev) => (prev === width ? prev : width));
  }, []);

  // Web: no image drag ghost; a horizontal touchpad swipe turns one page.
  const viewportRef = useRef<ComponentRef<typeof View>>(null);
  usePagerWheel(viewportRef, index, count, swipeEnabled, onIndexChange);

  const sizing = fitContent ? styles.grow : styles.fill;
  const viewportStyle = useMemo(() => [styles.viewport, sizing], [sizing]);
  const rtlStyle = useMemo(() => [styles.rtlContent, sizing], [sizing]);
  const trackStyles = useMemo<StyleProp<ViewStyle>>(
    () => [fitContent ? styles.grow : styles.track, trackStyle as ViewStyle],
    [fitContent, trackStyle],
  );
  // In content mode, keep the selected page in flow even as it moves
  // horizontally. Previews must never stretch the outer scroll view.
  const offscreenPage = fitContent ? styles.preview : styles.page;
  const pageStyles = useMemo<StyleProp<ViewStyle>[]>(
    () =>
      data.map((_, pageIndex) => [
        fitContent && pageIndex === index ? styles.contentPage : offscreenPage,
        { left: pageIndex * pageWidth, width: pageWidth || '100%' },
      ]),
    [data, fitContent, index, offscreenPage, pageWidth],
  );

  return (
    // Web: vertical touches still scroll the page or dialog around the pager.
    <GestureDetector gesture={panGesture} touchAction="pan-y">
      <View
        ref={viewportRef}
        testID={testID}
        onLayout={handleLayout}
        style={viewportStyle}
      >
        <Animated.View style={trackStyles}>
          {data.map((item, pageIndex) => {
            const isActive = pageIndex === index;
            // Everything from where the track is to the index and its
            // neighbors, so a long jump (0 → 8) mounts what it slides past
            // before the track moves, and a late range report cannot cut it.
            const isVisible =
              isActive ||
              (pageWidth > 0 &&
                pageIndex >= Math.min(trackRange[0], index) &&
                pageIndex <= Math.max(trackRange[1], index));
            const isNeighbor =
              pageWidth > 0 && Math.abs(pageIndex - index) === 1;
            // Before layout all pages share x=0. Only draw the selected one.
            const retainPage = keepPagesMounted && pageWidth > 0;
            if (!fitContent && !retainPage && !isVisible && !isNeighbor) {
              return null;
            }
            const content = renderItem({
              item,
              index: pageIndex,
              isActive,
              isVisible,
            });
            return (
              <View
                key={keyExtractor(item, pageIndex)}
                style={
                  fitContent && !isVisible
                    ? styles.hidden
                    : pageStyles[pageIndex]
                }
                aria-hidden={!isActive}
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
                pointerEvents={fitContent && !isActive ? 'none' : undefined}
              >
                {I18nManager.isRTL ? (
                  <View style={rtlStyle}>{content}</View>
                ) : (
                  content
                )}
              </View>
            );
          })}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
