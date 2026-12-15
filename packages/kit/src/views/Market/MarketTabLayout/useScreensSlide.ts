import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import {
  measure,
  useAnimatedRef,
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated';

import { useSteppedMotion } from '../../../components/InPageTwoColumn/useSteppedMotion';

import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// The tab's screens lie over the market home. A detail slides in beside the
// list from the right edge of the window, with the list making room for it,
// and every page slides out again before its screen is closed. Other pages are
// slid in by the native stack. Its slide out would end with a flash: while it
// runs, the shadow of its empty first screen darkens the home.
export function useScreensSlide({
  pageKey,
  rowKey,
  isTwoColumn,
  hasColumns,
  detailWidth,
  windowWidth,
  left,
}: {
  // The page over the home, if any.
  pageKey: string | undefined;
  // The list's highlighted row. The list opens another row in the same page.
  rowKey?: string;
  isTwoColumn: boolean;
  // The page has the right column, or lies over one that does.
  hasColumns: boolean;
  detailWidth: number;
  windowWidth: number;
  // How far the list page beside the detail has left the window, with the
  // detail (see useListPageSlide).
  left: SharedValue<number>;
}) {
  const hasPage = pageKey !== undefined;
  const isReducedMotion = useReducedMotion();
  const [isClosing, setIsClosing] = useState(false);
  const leaveRef = useRef<(() => void) | undefined>(undefined);
  const columnWidth = hasColumns ? detailWidth : 0;
  const listRef = useAnimatedRef<View>();
  const getOnScreen = useCallback(() => {
    'worklet';

    const list = columnWidth ? measure(listRef) : null;
    return list ? (windowWidth - list.width) / columnWidth : undefined;
  }, [columnWidth, listRef, windowWidth]);
  // 0: the screens are off the window. 1: they are in place.
  const { value: shown, moveTo } = useSteppedMotion({
    initial: hasPage ? 1 : 0,
    getOnScreen,
    onEnd: (at) => {
      const leave = leaveRef.current;
      leaveRef.current = undefined;
      if (at === 0) leave?.();
    },
  });

  const wasTwoColumnRef = useRef(isTwoColumn);
  useLayoutEffect(() => {
    const isResized = wasTwoColumnRef.current !== isTwoColumn;
    wasTwoColumnRef.current = isTwoColumn;
    const leave = leaveRef.current;
    leaveRef.current = undefined;
    setIsClosing(false);
    const isSlidInByStack = hasPage && !hasColumns;
    moveTo(hasPage ? 1 : 0, !isSlidInByStack && !isResized && !isReducedMotion);
    // Turned while sliding out: the page is still to be closed.
    if (isResized) leave?.();
  }, [
    hasColumns,
    hasPage,
    isReducedMotion,
    isTwoColumn,
    moveTo,
    pageKey,
    rowKey,
  ]);

  const closePage = useCallback(
    (leave: () => void) => {
      if (!hasPage || isReducedMotion) {
        leave();
        return;
      }
      if (leaveRef.current) return;
      leaveRef.current = leave;
      setIsClosing(true);
      moveTo(0, true);
    },
    [hasPage, isReducedMotion, moveTo],
  );

  // For a detail that has left with the list page beside it.
  const hideScreens = useCallback(() => moveTo(0, false), [moveTo]);

  const listStyle = useAnimatedStyle(
    () => ({ width: windowWidth - shown.value * columnWidth }),
    [columnWidth, windowWidth],
  );
  const slideWidth = hasColumns ? detailWidth : windowWidth;
  // Closing a detail lays the screens out across the window again, and the
  // offset may follow a few frames later. So once they are off the window,
  // they are off it by its whole width: the column's would leave the closed
  // detail showing beside the list for those frames.
  const screensStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          translateX:
            shown.value === 0
              ? windowWidth
              : (1 - shown.value) * slideWidth + left.value * windowWidth,
        },
      ],
    }),
    [left, slideWidth, windowWidth],
  );

  return {
    isClosing,
    closePage,
    hideScreens,
    listRef,
    listStyle,
    screensStyle,
  };
}
