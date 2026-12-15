import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';

import type { LayoutChangeEvent } from 'react-native';
import type { FrameInfo } from 'react-native-reanimated';

const PUSH_DURATION_MS = 400;
// Starts slowly: the first frames are when the detail takes its new width.
const PUSH_EASING = Easing.bezierFn(0.4, 0, 0.2, 1);
// Laying out the detail and redrawing its chart can hold up a few frames. The
// columns then wait and go on from where they were: a clock-driven animation
// would skip that stretch and appear to snap open.
const MAX_FRAME_MS = 20;
// The share of the list still off the window when the detail takes its half
// width again: late enough for no gap to show on its right, early enough for
// its right-hand buttons to come in with the movement.
const SETTLING_AT = 0.1;

type IPushTarget = 0 | 1;
type IPushMotion = {
  id: number;
  to: IPushTarget;
  from?: number;
  elapsed: number;
};

// The detail's full screen button pushes the list off the window and lets it
// back in by moving both columns together. Only the offset changes per frame.
// The detail is laid out once, before it moves in or as it settles: resizing
// it on the way would lay out the page and redraw its chart on every frame.
export function useListPush({
  isTwoColumnDetail,
  isFullscreen,
  isChartFullscreen,
  listWidth,
  windowWidth,
}: {
  isTwoColumnDetail: boolean;
  isFullscreen: boolean;
  isChartFullscreen: boolean;
  listWidth: number;
  windowWidth: number;
}) {
  // 0: the list is beside the detail. 1: it is off the window.
  const pushed = useSharedValue(0);
  const motion = useSharedValue<IPushMotion | undefined>(undefined);
  const motionIdRef = useRef(0);
  const targetRef = useRef<IPushTarget>(0);
  const detailWidthRef = useRef(0);
  const wasChartFullscreenRef = useRef(isChartFullscreen);
  const setFrameActiveRef = useRef<(isActive: boolean) => void>(undefined);
  const [isHeldWide, setIsHeldWide] = useState(false);
  const isReducedMotion = useReducedMotion();
  const isListHidden = isFullscreen || isChartFullscreen;

  // Both reports come from the UI thread and may arrive after the columns
  // were sent the other way.
  const handleSettling = useCallback((id: number) => {
    if (id === motionIdRef.current) setIsHeldWide(false);
  }, []);
  const handleEnd = useCallback((id: number) => {
    if (id !== motionIdRef.current) return;
    setFrameActiveRef.current?.(false);
    // A push that turned around right away never came back past SETTLING_AT.
    if (targetRef.current === 0) setIsHeldWide(false);
  }, []);

  const handleFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';

      const current = motion.value;
      if (!current) return;
      const { id, to, from = pushed.value } = current;
      const elapsed =
        current.elapsed + Math.min(timeSincePreviousFrame ?? 0, MAX_FRAME_MS);
      const isDone = elapsed >= PUSH_DURATION_MS;
      const previous = pushed.value;
      const next = isDone
        ? to
        : from + (to - from) * PUSH_EASING(elapsed / PUSH_DURATION_MS);
      pushed.value = next;
      motion.value = isDone ? undefined : { id, to, from, elapsed };
      if (to === 0 && previous >= SETTLING_AT && next < SETTLING_AT) {
        runOnJS(handleSettling)(id);
      }
      if (isDone) runOnJS(handleEnd)(id);
    },
    [handleEnd, handleSettling, motion, pushed],
  );
  const { setActive } = useFrameCallback(handleFrame, false);
  setFrameActiveRef.current = setActive;

  const moveTo = useCallback(
    (to: IPushTarget, isAnimated: boolean) => {
      if (targetRef.current === to) return;
      targetRef.current = to;
      motionIdRef.current += 1;
      if (isAnimated) {
        motion.value = { id: motionIdRef.current, to, elapsed: 0 };
      } else {
        motion.value = undefined;
        pushed.value = to;
      }
      setActive(isAnimated);
    },
    [motion, pushed, setActive],
  );

  useLayoutEffect(() => {
    // The chart's own full screen covers the window, so nothing slides under
    // it.
    const isAnimated =
      isTwoColumnDetail &&
      !isReducedMotion &&
      wasChartFullscreenRef.current === isChartFullscreen;
    wasChartFullscreenRef.current = isChartFullscreen;
    if (!isTwoColumnDetail || !isListHidden) {
      const isSlidingBack = isAnimated && targetRef.current === 1;
      moveTo(0, isAnimated);
      if (!isSlidingBack) setIsHeldWide(false);
      return;
    }
    if (isFullscreen) setIsHeldWide(true);
    // Otherwise the push starts from handleDetailLayout.
    if (!isAnimated || detailWidthRef.current >= windowWidth) {
      moveTo(1, isAnimated);
    }
  }, [
    isChartFullscreen,
    isFullscreen,
    isListHidden,
    isReducedMotion,
    isTwoColumnDetail,
    moveTo,
    windowWidth,
  ]);

  const handleDetailLayout = useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      const { width } = nativeEvent.layout;
      detailWidthRef.current = width;
      if (isTwoColumnDetail && isListHidden && width >= windowWidth) {
        moveTo(1, true);
      }
    },
    [isListHidden, isTwoColumnDetail, moveTo, windowWidth],
  );

  const pushStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: -pushed.value * listWidth }] }),
    [listWidth],
  );

  return {
    isDetailWide: isListHidden || isHeldWide,
    pushStyle,
    handleDetailLayout,
  };
}
