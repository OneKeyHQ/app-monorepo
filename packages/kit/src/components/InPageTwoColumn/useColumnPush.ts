import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  measure,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
} from 'react-native-reanimated';

import { getRightColumnSide } from './getInPageColumnWidths';
import { useSteppedMotion } from './useSteppedMotion';

import type { LayoutChangeEvent, View } from 'react-native';

// The share of the left column still off the window when the right one takes
// its half width again: late enough for no gap to show on its right, early
// enough for its right-hand buttons to come in with the movement.
const SETTLING_AT = 0.1;

// The right column's full screen button pushes the left one off the window and
// lets it back in by moving both together. Only the offset changes per frame.
// The right column is laid out once, before it moves in or as it settles:
// resizing it on the way would lay out its page and redraw its chart on every
// frame.
export function useColumnPush({
  isTwoColumn,
  isFullscreen,
  isWindowCovered = false,
  leftWidth,
  windowWidth,
}: {
  isTwoColumn: boolean;
  isFullscreen: boolean;
  // Something in the right column covers the window by itself, such as a chart
  // in its own full screen, so nothing slides under it.
  isWindowCovered?: boolean;
  leftWidth: number;
  windowWidth: number;
}) {
  const rightWidthRef = useRef(0);
  const wasWindowCoveredRef = useRef(isWindowCovered);
  const [isHeldWide, setIsHeldWide] = useState(false);
  const isReducedMotion = useReducedMotion();
  const side = getRightColumnSide();
  const isLeftHidden = isFullscreen || isWindowCovered;
  const pushRef = useAnimatedRef<View>();
  const getOnScreen = useCallback(() => {
    'worklet';

    const columns = measure(pushRef);
    return columns ? (-side * columns.pageX) / leftWidth : undefined;
  }, [leftWidth, pushRef, side]);

  // 0: the left column is beside the right one. 1: it is off the window.
  const {
    value: pushed,
    moveTo,
    getTarget,
  } = useSteppedMotion({
    getOnScreen,
    settling: { at: SETTLING_AT, onSettling: () => setIsHeldWide(false) },
    // A push that turned around right away never came back past SETTLING_AT.
    onEnd: (at) => {
      if (at === 0) setIsHeldWide(false);
    },
  });

  useLayoutEffect(() => {
    const isAnimated =
      isTwoColumn &&
      !isReducedMotion &&
      wasWindowCoveredRef.current === isWindowCovered;
    wasWindowCoveredRef.current = isWindowCovered;
    if (!isTwoColumn || !isLeftHidden) {
      const isSlidingBack = isAnimated && getTarget() === 1;
      moveTo(0, isAnimated);
      if (!isSlidingBack) setIsHeldWide(false);
      return;
    }
    if (isFullscreen) setIsHeldWide(true);
    // Otherwise the push starts from handleRightLayout.
    if (!isAnimated || rightWidthRef.current >= windowWidth) {
      moveTo(1, isAnimated);
    }
  }, [
    getTarget,
    isWindowCovered,
    isFullscreen,
    isLeftHidden,
    isReducedMotion,
    isTwoColumn,
    moveTo,
    windowWidth,
  ]);

  const handleRightLayout = useCallback(
    ({ nativeEvent }: LayoutChangeEvent) => {
      const { width } = nativeEvent.layout;
      rightWidthRef.current = width;
      if (isTwoColumn && isLeftHidden && width >= windowWidth) {
        moveTo(1, true);
      }
    },
    [isLeftHidden, isTwoColumn, moveTo, windowWidth],
  );

  const pushStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateX: -side * pushed.value * leftWidth }],
    }),
    [leftWidth, side],
  );

  // For what sits elsewhere in the wide right column, such as its buttons.
  // 0 from the moment the column is laid out at half width again, so they can
  // be laid out for either width and be in the same place.
  const rightProgress = useDerivedValue(() =>
    Math.max(0, (pushed.value - SETTLING_AT) / (1 - SETTLING_AT)),
  );

  return {
    isRightWide: isLeftHidden || isHeldWide,
    pushRef,
    pushStyle,
    rightProgress,
    handleRightLayout,
  };
}
