import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Gesture } from 'react-native-gesture-handler';
import {
  Easing,
  measure,
  runOnJS,
  useAnimatedRef,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useSteppedMotion } from './useSteppedMotion';

import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

const EDGE_SWIPE_WIDTH = 24;
const SWIPE_RELEASE_MS = 220;
const SWIPE_FLICK_VELOCITY = 500;

// For a page that a tab's layout draws over its list, in the left column or
// across the window while no detail is open. It slides in from the right, over
// the list only: a detail beside that slides out meanwhile, and makes room for
// the page. It slides out before its route is removed, by its back button or a
// swipe from its left edge, and takes the detail beside it along: the two cross
// the window as one page. The native stack cannot do any of this: its own
// screen for the page is empty, and lies below the detail's.
export function useListPageSlide({
  width,
  windowWidth,
  left,
  isCovered,
  onLeavingChange,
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
  onLeavingChange: (isLeaving: boolean) => void;
  onClose: () => void;
}) {
  const isReducedMotion = useReducedMotion();
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const onLeavingChangeRef = useRef(onLeavingChange);
  onLeavingChangeRef.current = onLeavingChange;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const setLeaving = useCallback(
    (isLeaving: boolean) => onLeavingChangeRef.current(isLeaving),
    [],
  );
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
    setLeaving(true);
    startClose();
    slideOut(1, !isReducedMotion);
    if (isReducedMotion) finishClose();
  }, [finishClose, isReducedMotion, setLeaving, slideOut, startClose]);

  const edgeSwipe = useMemo(
    () =>
      Gesture.Pan()
        // On Android the edge belongs to the system's own back gesture.
        .enabled(!isClosing && !isCovered && !platformEnv.isNativeAndroid)
        .hitSlop({ left: 0, width: EDGE_SWIPE_WIDTH })
        .activeOffsetX(10)
        .failOffsetY([-10, 10])
        .onStart(() => {
          'worklet';

          runOnJS(setLeaving)(true);
        })
        .onUpdate(({ translationX }) => {
          'worklet';

          left.value = Math.max(0, translationX) / windowWidth;
        })
        // Not a success when the system takes the touch over.
        .onEnd(({ translationX, velocityX }, isSuccess) => {
          'worklet';

          const isLeaving =
            isSuccess &&
            (velocityX > SWIPE_FLICK_VELOCITY ||
              (velocityX > -SWIPE_FLICK_VELOCITY && translationX > width / 2));
          if (isLeaving) runOnJS(startClose)();
          left.value = withTiming(
            isLeaving ? 1 : 0,
            { duration: SWIPE_RELEASE_MS, easing: Easing.out(Easing.cubic) },
            (isFinished) => {
              if (!isFinished) return;
              if (isLeaving) runOnJS(finishClose)();
              else runOnJS(setLeaving)(false);
            },
          );
        }),
    [
      finishClose,
      isClosing,
      isCovered,
      left,
      setLeaving,
      startClose,
      width,
      windowWidth,
    ],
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

  return { isClosing, closePage, pageRef, pageStyle, edgeSwipe };
}
