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

const SWIPE_RELEASE_MS = 220;
const SWIPE_FLICK_VELOCITY = 500;

// A banner page lies over the market home in the left column, or across the
// window while no detail is open. It slides in from the right, and out again
// before its route is removed, by its back button or a swipe from its left
// edge. The native stack cannot do either: its own screen for the page is
// empty, and lies below the detail's.
export function useListPageSlide({
  width,
  onCloseStart,
  onClose,
}: {
  width: number;
  // The page starts to slide out.
  onCloseStart: () => void;
  onClose: () => void;
}) {
  const isReducedMotion = useReducedMotion();
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onCloseStartRef = useRef(onCloseStart);
  onCloseStartRef.current = onCloseStart;
  const finishClose = useCallback(() => onCloseRef.current(), []);
  const startClose = useCallback(() => {
    isClosingRef.current = true;
    setIsClosing(true);
    onCloseStartRef.current();
  }, []);

  const pageRef = useAnimatedRef<View>();
  const getOnScreen = useCallback(() => {
    'worklet';

    const page = measure(pageRef);
    return page ? 1 - page.pageX / width : undefined;
  }, [pageRef, width]);
  // 0: the page is off the right edge. 1: it is in place.
  const { value: shown, moveTo } = useSteppedMotion({
    getOnScreen,
    onEnd: (at) => {
      if (at === 0) finishClose();
    },
  });

  useLayoutEffect(() => {
    if (!isClosingRef.current) moveTo(1, !isReducedMotion);
  }, [isReducedMotion, moveTo]);

  const closePage = useCallback(() => {
    if (isClosingRef.current) return;
    startClose();
    moveTo(0, !isReducedMotion);
    if (isReducedMotion) finishClose();
  }, [finishClose, isReducedMotion, moveTo, startClose]);

  const handleSwipe = useCallback(
    (translationX: number) => {
      'worklet';

      shown.value = 1 - Math.max(0, translationX) / width;
    },
    [shown, width],
  );
  const handleSwipeEnd = useCallback(
    (translationX: number, velocityX: number) => {
      'worklet';

      const isLeaving =
        velocityX > SWIPE_FLICK_VELOCITY ||
        (velocityX > -SWIPE_FLICK_VELOCITY && translationX > width / 2);
      if (isLeaving) runOnJS(startClose)();
      shown.value = withTiming(
        isLeaving ? 0 : 1,
        { duration: SWIPE_RELEASE_MS, easing: Easing.out(Easing.cubic) },
        (isFinished) => {
          if (isFinished && isLeaving) runOnJS(finishClose)();
        },
      );
    },
    [finishClose, shown, startClose, width],
  );

  const pageStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: (1 - shown.value) * width }] }),
    [width],
  );

  return {
    isClosing,
    closePage,
    pageRef,
    pageStyle,
    handleSwipe,
    handleSwipeEnd,
  };
}
