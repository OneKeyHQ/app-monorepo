import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  Easing,
  measure,
  runOnJS,
  useAnimatedRef,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated';

import { useSteppedMotion } from '../../../components/InPageTwoColumn/useSteppedMotion';

import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

const SWIPE_RELEASE_MS = 220;
const SWIPE_FLICK_VELOCITY = 500;

// A banner page lies over the market home in the left column, or across the
// window while no detail is open. It slides in from the right, over the home
// only: a detail beside that slides out meanwhile, and makes room for the page.
// It slides out before its route is removed, by its back button or a
// swipe from its left edge, and takes the detail beside it along: the two cross
// the window as one page. The native stack cannot do any of this: its own
// screen for the page is empty, and lies below the detail's.
export function useListPageSlide({
  width,
  windowWidth,
  left,
  isCovered,
  onLeaveStart,
  onLeaveCancel,
  onClose,
}: {
  width: number;
  windowWidth: number;
  // How far the page in front and the detail beside it have left the window.
  // 0: they are in place. 1: they are off its right edge.
  left: SharedValue<number>;
  // Another list page is in front of this one.
  isCovered: boolean;
  // The page starts to leave, maybe only for as long as a finger drags it.
  onLeaveStart: () => void;
  onLeaveCancel: () => void;
  onClose: () => void;
}) {
  const isReducedMotion = useReducedMotion();
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const onLeaveStartRef = useRef(onLeaveStart);
  onLeaveStartRef.current = onLeaveStart;
  const onLeaveCancelRef = useRef(onLeaveCancel);
  onLeaveCancelRef.current = onLeaveCancel;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const startLeave = useCallback(() => onLeaveStartRef.current(), []);
  const cancelLeave = useCallback(() => onLeaveCancelRef.current(), []);
  const finishClose = useCallback(() => onCloseRef.current(), []);
  const startClose = useCallback(() => {
    isClosingRef.current = true;
    setIsClosing(true);
  }, []);

  const pageRef = useAnimatedRef<View>();
  // 0: the page is off the right edge of its column. 1: it is in place.
  const { value: shown, moveTo: slideIn } = useSteppedMotion({
    getOnScreen: useCallback(() => {
      'worklet';

      const page = measure(pageRef);
      return page ? 1 - page.pageX / width : undefined;
    }, [pageRef, width]),
  });
  const { moveTo: slideOut } = useSteppedMotion({
    value: left,
    getOnScreen: useCallback(() => {
      'worklet';

      const page = measure(pageRef);
      return page ? page.pageX / windowWidth : undefined;
    }, [pageRef, windowWidth]),
    onEnd: finishClose,
  });

  useLayoutEffect(() => {
    slideIn(1, !isReducedMotion);
  }, [isReducedMotion, slideIn]);

  const closePage = useCallback(() => {
    if (isClosingRef.current) return;
    startLeave();
    startClose();
    slideOut(1, !isReducedMotion);
    if (isReducedMotion) finishClose();
  }, [finishClose, isReducedMotion, slideOut, startClose, startLeave]);

  const handleSwipeStart = useCallback(() => {
    'worklet';

    runOnJS(startLeave)();
  }, [startLeave]);
  const handleSwipe = useCallback(
    (translationX: number) => {
      'worklet';

      left.value = Math.max(0, translationX) / windowWidth;
    },
    [left, windowWidth],
  );
  const handleSwipeEnd = useCallback(
    (translationX: number, velocityX: number) => {
      'worklet';

      const isLeaving =
        velocityX > SWIPE_FLICK_VELOCITY ||
        (velocityX > -SWIPE_FLICK_VELOCITY && translationX > width / 2);
      if (isLeaving) runOnJS(startClose)();
      left.value = withTiming(
        isLeaving ? 1 : 0,
        { duration: SWIPE_RELEASE_MS, easing: Easing.out(Easing.cubic) },
        (isFinished) => {
          if (isFinished) runOnJS(isLeaving ? finishClose : cancelLeave)();
        },
      );
    },
    [cancelLeave, finishClose, left, startClose, width],
  );

  const pageStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          translateX:
            (1 - shown.value) * width +
            (isCovered ? 0 : left.value * windowWidth),
        },
      ],
    }),
    [isCovered, left, width, windowWidth],
  );

  return {
    isClosing,
    closePage,
    pageRef,
    pageStyle,
    handleSwipeStart,
    handleSwipe,
    handleSwipeEnd,
  };
}
