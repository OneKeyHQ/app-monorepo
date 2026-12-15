import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LayoutChangeEvent } from 'react-native';
import { useDebouncedCallback } from 'use-debounce';

import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import type { IScrollToIndexParams, ISwiperProps } from './type';
import type { IListViewRef } from '../ListView/list';

const PENDING_SCROLL_TARGET_TIMEOUT_MS = 1000;

export const useSharedStyle = (props: ISwiperProps<any>) =>
  useMemo(() => {
    const { height, $md, $gtMd, $lg, $gtLg } = props;
    return {
      height,
      $md,
      $gtMd,
      $lg,
      $gtLg,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

export const useSharedContainerWidth = () => {
  const [containerWidth, setContainerWidth] = useState(0);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);
  return {
    containerWidth,
    onContainerLayout: handleLayout,
  };
};

export const useScrollEnabled = (disableGesture: boolean) => {
  const [scrollEnabled, setScrollEnabled] = useState(!disableGesture);

  useEffect(() => {
    setScrollEnabled(!disableGesture);
  }, [disableGesture]);
  return [scrollEnabled, setScrollEnabled] as [
    boolean,
    Dispatch<SetStateAction<boolean>>,
  ];
};

export const useScrollEvent = ({
  initialIndex,
  autoplay,
  autoplayDelayMs,
  autoplayLoop,
  autoplayLoopKeepAnimation,
  dataLength,
  onChangeIndex,
}: {
  initialIndex: number;
  autoplay: ISwiperProps<any>['autoplay'];
  autoplayDelayMs: ISwiperProps<any>['autoplayDelayMs'];
  autoplayLoop: ISwiperProps<any>['autoplayLoop'];
  autoplayLoopKeepAnimation: ISwiperProps<any>['autoplayLoopKeepAnimation'];
  dataLength: number;
  onChangeIndex: ISwiperProps<any>['onChangeIndex'];
}) => {
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(null);

  const clearTimer = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
  }, []);

  const swiperRef = useRef<IListViewRef<any> | null>(null);

  const [currentIndexes, setCurrentIndexes] = useState({
    index: initialIndex,
    prevIndex: initialIndex,
  });

  // FlashList on Android may ignore `initialScrollIndex` and stay at offset 0.
  // Until the initial page is actually visible (or the user/caller scrolls),
  // viewability reports for other pages must not override the requested index.
  const initialIndexRef = useRef(initialIndex);
  const isInitialIndexSettledRef = useRef(initialIndex <= 0);
  const settleInitialIndex = useCallback(() => {
    isInitialIndexSettledRef.current = true;
  }, []);
  const restoreInitialIndex = useCallback(() => {
    if (isInitialIndexSettledRef.current) {
      return;
    }
    swiperRef.current?.scrollToIndex({
      index: initialIndexRef.current,
      animated: false,
    });
  }, []);

  useEffect(() => {
    if (onChangeIndex) {
      onChangeIndex(currentIndexes);
    }
  }, [currentIndexes, onChangeIndex]);

  // A programmatic scroll sets the target index right away, but viewability
  // reports for the pages it passes (or the page it leaves) still arrive while
  // it animates. Without this guard a quick second tap is overridden by the
  // previous page's late report and the index jumps back.
  const pendingScrollTargetRef = useRef<{
    index: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const clearPendingScrollTarget = useCallback(() => {
    if (pendingScrollTargetRef.current) {
      clearTimeout(pendingScrollTargetRef.current.timer);
      pendingScrollTargetRef.current = null;
    }
  }, []);
  useEffect(() => clearPendingScrollTarget, [clearPendingScrollTarget]);

  const scrollToIndex = useCallback(
    (params: IScrollToIndexParams) => {
      isInitialIndexSettledRef.current = true;
      const { index: indexToScroll, animated = true } = params;
      clearPendingScrollTarget();
      if (animated) {
        pendingScrollTargetRef.current = {
          index: indexToScroll,
          // The target may already be the reported page (no new report comes),
          // so stop waiting once the scroll has had time to settle.
          timer: setTimeout(() => {
            pendingScrollTargetRef.current = null;
          }, PENDING_SCROLL_TARGET_TIMEOUT_MS),
        };
      }
      const newParams = { animated, index: indexToScroll };
      const next = {
        index: indexToScroll,
        prevIndex: currentIndexes.index,
      };
      if (
        currentIndexes.index !== next.index &&
        currentIndexes.prevIndex !== next.prevIndex
      ) {
        setCurrentIndexes({ index: next.index, prevIndex: next.prevIndex });
      } else if (currentIndexes.index !== next.index) {
        setCurrentIndexes((prevState) => ({
          ...prevState,
          index: next.index,
        }));
      } else if (currentIndexes.prevIndex !== next.prevIndex) {
        setCurrentIndexes((prevState) => ({
          ...prevState,
          prevIndex: next.prevIndex,
        }));
      }

      // When execute "scrollToIndex", we ignore the method "onMomentumScrollEnd"
      // because it not working on Android
      // https://github.com/facebook/react-native/issues/21718
      void timerUtils.setTimeoutPromised(() => {
        swiperRef?.current?.scrollToIndex(newParams);
      });
    },
    [clearPendingScrollTarget, currentIndexes.index, currentIndexes.prevIndex],
  );

  const goToNextIndex = useDebouncedCallback(() => {
    clearTimer();
    void timerUtils.setTimeoutPromised(() => {
      scrollToIndex({ index: currentIndexes.index + 1, animated: true });
    });
  }, 100);

  const gotToPrevIndex = useDebouncedCallback(() => {
    clearTimer();
    void timerUtils.setTimeoutPromised(() => {
      scrollToIndex({ index: currentIndexes.index - 1, animated: true });
    });
  }, 100);

  const startTimer = useCallback(() => {
    clearTimer();
    const isLastIndexEnd = currentIndexes.index === dataLength - 1;
    const shouldContinuousWithAutoplay = autoplay && !isLastIndexEnd;
    if (shouldContinuousWithAutoplay || autoplayLoop) {
      timeoutRef.current = setTimeout(() => {
        if (dataLength < 1) {
          // avoid nextIndex being set to NaN
          return;
        }

        if (!autoplay) {
          // disabled if autoplay is off
          return;
        }

        const nextIncrement = +1;

        const nextIndex = (currentIndexes.index + nextIncrement) % dataLength;
        // if (autoplayInvertDirection && nextIndex < FIRST_INDEX) {
        //   nextIndex = data.length - 1;
        // }

        // Disable end loop animation unless `autoplayLoopKeepAnimation` prop configured
        const animate = !isLastIndexEnd || autoplayLoopKeepAnimation;

        scrollToIndex({ index: nextIndex, animated: animate });
      }, autoplayDelayMs);
    }
  }, [
    dataLength,
    scrollToIndex,
    autoplay,
    autoplayDelayMs,
    autoplayLoop,
    autoplayLoopKeepAnimation,
    clearTimer,
    currentIndexes.index,
  ]);

  useEffect(() => {
    if (autoplay) {
      startTimer();
    } else {
      clearTimer();
    }
    return () => {
      clearTimer();
    };
  }, [startTimer, clearTimer, autoplay]);

  const handleScrollToIndexFailed = useCallback(
    (info: {
      index: number;
      highestMeasuredFrameIndex: number;
      averageItemLength: number;
    }) => {
      setTimeout(() => {
        scrollToIndex({ index: info.index || 0, animated: false });
        setTimeout(() => {
          startTimer();
        }, 0);
      }, 0);
    },
    [scrollToIndex, startTimer],
  );

  const onViewableItemsChanged = useMemo<
    ISwiperProps<any>['onViewableItemsChanged']
  >(
    () => (params) => {
      const pendingTarget = pendingScrollTargetRef.current?.index;
      const visibleItem =
        typeof pendingTarget === 'number'
          ? params.viewableItems?.find(
              (item) => item.isViewable && item.index === pendingTarget,
            )
          : params.viewableItems?.find(
              (item) => item.isViewable && typeof item.index === 'number',
            );
      if (!visibleItem || typeof visibleItem.index !== 'number') {
        return;
      }
      if (typeof pendingTarget === 'number') {
        clearPendingScrollTarget();
      }
      const nextIndex = visibleItem.index;
      if (!isInitialIndexSettledRef.current) {
        if (nextIndex === initialIndexRef.current) {
          isInitialIndexSettledRef.current = true;
        } else {
          setTimeout(restoreInitialIndex, 0);
        }
        return;
      }
      setCurrentIndexes((prevState) =>
        prevState.index === nextIndex
          ? prevState
          : {
              index: nextIndex,
              prevIndex: prevState.index,
            },
      );
    },
    [clearPendingScrollTarget, restoreInitialIndex],
  );

  const viewabilityConfig = useMemo(
    () => ({
      minimumViewTime: 200,
      itemVisiblePercentThreshold: 60,
    }),
    [],
  );

  const handleScrollBeginDrag = useCallback(() => {
    settleInitialIndex();
    // A touch drag takes over from any programmatic scroll.
    clearPendingScrollTarget();
    clearTimer();
  }, [clearPendingScrollTarget, clearTimer, settleInitialIndex]);

  const handleScrollEnd = useCallback(() => {
    setTimeout(() => {
      startTimer();
    }, 0);
  }, [startTimer]);

  return {
    currentIndex: currentIndexes.index,
    prevIndex: currentIndexes.prevIndex,
    ref: swiperRef,
    scrollToIndex,
    onScrollToIndexFailed: handleScrollToIndexFailed,
    onViewableItemsChanged,
    viewabilityConfig,
    onScrollAnimationEnd: handleScrollEnd,
    onScrollBeginDrag: handleScrollBeginDrag,
    onScrollEndDrag: handleScrollEnd,
    onListLoad: restoreInitialIndex,
    goToNextIndex,
    gotToPrevIndex,
  };
};
