import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import type {
  FlatList,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

export function useSupportAutoScroll(
  list: RefObject<
    | (Pick<FlatList<unknown>, 'scrollToEnd'> &
        Partial<Pick<FlatList<unknown>, 'scrollToOffset' | 'scrollToIndex'>>)
    | null
  >,
  enabled: boolean,
  // Only a header and a footer: `scrollToEnd` does nothing without items.
  empty = false,
) {
  const viewportHeight = useRef(0);
  const contentHeight = useRef(0);
  const following = useRef(true);
  const viewportReady = useRef(false);
  const contentReady = useRef(false);
  const previousOffset = useRef(0);
  const frame = useRef<number | undefined>(undefined);
  // The row to show instead of the latest, until the rows around it are drawn.
  const target = useRef<number | undefined>(undefined);
  const settled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelScroll = useCallback(() => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
  }, []);
  const scrollToLatest = useCallback(() => {
    cancelScroll();
    if (
      !enabled ||
      (!following.current && target.current === undefined) ||
      !viewportReady.current ||
      !contentReady.current
    )
      return;
    // Content can arrive before the viewport or image/list measurements settle.
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      if (target.current !== undefined) {
        list.current?.scrollToIndex?.({
          index: target.current,
          viewOffset: 24,
          animated: false,
        });
        return;
      }
      if (!following.current) return;
      if (empty)
        list.current?.scrollToOffset?.({
          animated: false,
          offset: Math.max(0, contentHeight.current - viewportHeight.current),
        });
      else list.current?.scrollToEnd({ animated: false });
    });
  }, [cancelScroll, empty, enabled, list]);
  useEffect(() => {
    scrollToLatest();
    return cancelScroll;
  }, [cancelScroll, scrollToLatest]);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      viewportHeight.current = event.nativeEvent.layout.height;
      viewportReady.current = event.nativeEvent.layout.height > 0;
      scrollToLatest();
    },
    [scrollToLatest],
  );
  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      contentHeight.current = height;
      contentReady.current = height > 0;
      scrollToLatest();
    },
    [scrollToLatest],
  );
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      const offset = Math.max(0, contentOffset.y);
      const distance = contentSize.height - layoutMeasurement.height - offset;
      if (distance < 80) following.current = true;
      // Loading more content is not a user scroll. In particular, the initial
      // offset-zero event must not cancel the first scroll to the latest message.
      else if (offset < previousOffset.current - 1) following.current = false;
      previousOffset.current = offset;
    },
    [],
  );
  const onScrollBeginDrag = useCallback(() => {
    target.current = undefined;
    following.current = false;
    cancelScroll();
  }, [cancelScroll]);
  const followLatest = useCallback(() => {
    target.current = undefined;
    following.current = true;
    scrollToLatest();
  }, [scrollToLatest]);
  // Something above the end is about to grow, and the user reads on from there.
  const stopFollowing = useCallback(() => {
    target.current = undefined;
    following.current = false;
    cancelScroll();
  }, [cancelScroll]);
  // The list draws its rows in batches, and with few of them the row is close
  // to the end. Only once they have settled does it tell whether to follow.
  const locate = useCallback(
    (index: number) => {
      target.current = index;
      scrollToLatest();
      clearTimeout(settled.current);
      settled.current = setTimeout(() => {
        if (target.current === undefined) return;
        target.current = undefined;
        following.current =
          contentHeight.current -
            viewportHeight.current -
            previousOffset.current <
          80;
      }, 1000);
    },
    [scrollToLatest],
  );
  useEffect(() => () => clearTimeout(settled.current), []);
  // A row far away has no height yet. Drawing those near it tries again.
  const onScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) =>
      list.current?.scrollToOffset?.({
        animated: false,
        offset: info.index * info.averageItemLength,
      }),
    [list],
  );
  return {
    followLatest,
    stopFollowing,
    locate,
    scrollProps: {
      onLayout,
      onContentSizeChange,
      onScroll,
      onScrollBeginDrag,
      onScrollToIndexFailed,
      scrollEventThrottle: 16,
    },
  };
}
