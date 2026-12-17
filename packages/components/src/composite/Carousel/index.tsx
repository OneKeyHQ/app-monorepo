import type { RefObject } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { NavigationContext } from '@react-navigation/native';
import { debounce } from 'lodash';
import { useDebouncedCallback } from 'use-debounce';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { IconButton } from '../../actions/IconButton';
import { Stack, XStack, YStack } from '../../primitives';

import { PagerView } from './pager';
import { PaginationItem } from './PaginationItem';

import type { ICarouselProps, IPaginationItemProps } from './type';
import type { LayoutChangeEvent, NativeSyntheticEvent } from 'react-native';
import type NativePagerView from 'react-native-pager-view';

// A press arriving within this window of the pager settling is the tail of a
// swipe, not a tap. Long enough to cover the lift after a fast flick, short
// enough that a deliberate tap right after one still registers.
const PRESS_SUPPRESS_AFTER_SCROLL_MS = 150;

const defaultRenderPaginationItem = <T,>(
  { dotStyle, activeDotStyle, onPress }: IPaginationItemProps<T>,
  index: number,
) => {
  return (
    <PaginationItem
      key={index}
      index={index}
      dotStyle={dotStyle}
      activeDotStyle={activeDotStyle}
      onPress={onPress}
    />
  );
};

/**
 * A generic React carousel component with autoplay, looping, pagination, and imperative navigation controls.
 *
 * Renders a swipeable carousel of items with optional autoplay and looping behavior. Supports custom item rendering, pagination dot customization, and exposes imperative methods for navigation. Pagination dots are interactive and reflect the current page. The carousel adapts to container layout and pauses autoplay on user interaction.
 *
 * @returns The rendered carousel component.
 */
const CarouselContext = createContext<{
  pageIndex: number;
  /**
   * Whether a press landing right now came out of a swipe rather than a tap.
   *
   * The pager handles the horizontal gesture natively, so a Pressable inside a
   * page never receives the move that would cancel it — it sees only down and
   * up and fires onPress. Items with their own onPress consult this first.
   */
  shouldSuppressPress: () => boolean;
}>({
  pageIndex: 0,
  shouldSuppressPress: () => false,
});

const useCarouselContext = () => {
  const context = useContext(CarouselContext);
  return context;
};

function useOptionalIsFocused() {
  const navigation = useContext(NavigationContext);
  const subscribe = useCallback(
    (callback: () => void) => {
      if (!navigation) {
        return () => undefined;
      }
      const unsubscribeFocus = navigation.addListener('focus', callback);
      const unsubscribeBlur = navigation.addListener('blur', callback);
      return () => {
        unsubscribeFocus();
        unsubscribeBlur();
      };
    },
    [navigation],
  );
  const getSnapshot = useCallback(
    () => navigation?.isFocused() ?? true,
    [navigation],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Lets a carousel item ignore the press a swipe leaves behind. */
export const useCarouselPressSuppressor = () => {
  const { shouldSuppressPress } = useCarouselContext();
  return shouldSuppressPress;
};

export const useCarouselIndex = () => {
  const { pageIndex } = useCarouselContext();
  return pageIndex;
};

export function Carousel<T>({
  data = [],
  autoPlayInterval = 2500,
  autoPlayEnabled = true,
  loop = true,
  ref: instanceRef,
  renderItem,
  layoutPlaceholder,
  containerStyle,
  paginationContainerStyle,
  showPaginationButton = false,
  activeDotStyle,
  dotStyle,
  onPageChanged,
  marginRatio = 0,
  pageWidth: pageWidthProp,
  preservePageOnHeightChange = false,
  maxPageWidth,
  showPagination = true,
  renderPaginationItem = defaultRenderPaginationItem,
  disableAnimation = false,
  infinite = false,
  pagerProps,
  defaultIndex = 0,
}: ICarouselProps<T>) {
  const pagerRef = useRef<NativePagerView>(undefined);
  const [pageIndex, setPageIndex] = useState<number>(defaultIndex);
  const [layout, setLayout] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const currentPage = useRef<number>(defaultIndex);
  currentPage.current = pageIndex;
  const lastNotifiedPageRef = useRef<number | null>(null);

  const debouncedSetPageIndex = useDebouncedCallback(setPageIndex, 50);

  // PagerView has no looping mode, so infinite paging clones the two edges and
  // renders [last, ...data, first]. Landing on a clone jumps — without
  // animation, onto the identical real page — so the wrap is invisible. A
  // single page has nothing to wrap around, so it stays a plain pager.
  const isInfinite = infinite && data.length > 1;
  const pages = useMemo(
    () =>
      isInfinite ? [data[data.length - 1], ...data, data[0]] : data.slice(),
    [data, isInfinite],
  );
  // `pageIndex` / `currentPage` / the pagination dots all speak logical
  // indexes; only the pager itself sees the cloned ones.
  const toRenderedIndex = useCallback(
    (logicalIndex: number) => (isInfinite ? logicalIndex + 1 : logicalIndex),
    [isInfinite],
  );
  const toLogicalIndex = useCallback(
    (renderedIndex: number) =>
      isInfinite
        ? (renderedIndex - 1 + data.length) % data.length
        : renderedIndex,
    [data.length, isInfinite],
  );

  const setPage = useCallback(
    (page: number) => {
      const renderedPage = toRenderedIndex(page);
      if (disableAnimation) {
        pagerRef.current?.setPageWithoutAnimation(renderedPage);
      } else {
        pagerRef.current?.setPage(renderedPage);
      }
    },
    [disableAnimation, toRenderedIndex],
  );

  const isResizingRef = useRef(false);

  useEffect(() => {
    if (platformEnv.isNative || !pageWidthProp) {
      return;
    }
    const onResizeEnd = debounce(() => {
      isResizingRef.current = false;
    }, 350);
    const handleResize = () => {
      isResizingRef.current = true;
      onResizeEnd();
    };
    globalThis.addEventListener('resize', handleResize);
    return () => {
      globalThis.removeEventListener('resize', handleResize);
    };
  }, [pageWidthProp]);

  // Step one rendered page in `direction`, so a wrap animates onto the adjacent
  // clone instead of scrolling the whole strip back the long way; the
  // onPageSelected handler then swaps the clone for the real page.
  const scrollToAdjacentInfinitePage = useCallback(
    (direction: 1 | -1) => {
      pagerRef.current?.setPage(
        toRenderedIndex(currentPage.current) + direction,
      );
      const nextPage =
        (currentPage.current + direction + data.length) % data.length;
      currentPage.current = nextPage;
      debouncedSetPageIndex(nextPage);
    },
    [data.length, debouncedSetPageIndex, toRenderedIndex],
  );

  const scrollToPreviousPage = useCallback(() => {
    if (isInfinite) {
      scrollToAdjacentInfinitePage(-1);
      return;
    }
    const previousPage =
      currentPage.current > 0 ? currentPage.current - 1 : data.length - 1;
    setPage(previousPage);
    currentPage.current = previousPage;
    debouncedSetPageIndex(previousPage);
  }, [
    data.length,
    debouncedSetPageIndex,
    isInfinite,
    scrollToAdjacentInfinitePage,
    setPage,
  ]);
  const scrollToNextPage = useCallback(() => {
    if (isInfinite) {
      scrollToAdjacentInfinitePage(1);
      return;
    }
    if (currentPage.current >= data.length - 1) {
      pagerRef.current?.setPageWithoutAnimation(0);
      currentPage.current = 0;
      debouncedSetPageIndex(0);
      return;
    }
    const nextPage = currentPage.current + 1;
    setPage(nextPage);
    currentPage.current = nextPage;
    debouncedSetPageIndex(nextPage);
  }, [
    data.length,
    debouncedSetPageIndex,
    isInfinite,
    scrollToAdjacentInfinitePage,
    setPage,
  ]);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timerGenerationRef = useRef(0);
  const isPageVisibleRef = useRef(true);
  const isFocused = useOptionalIsFocused();
  const autoPlayAllowed =
    loop &&
    autoPlayEnabled &&
    isFocused &&
    Boolean(pageWidthProp || (layout.width > 0 && layout.height > 0));
  const autoPlayAllowedRef = useRef(autoPlayAllowed);
  // True from the moment the pager leaves `idle` — a finger on the page, or
  // the deceleration after it — until the pager settles again. Autoplay yields
  // to it and the infinite-wrap jump waits for it. Web's pager shim never
  // reports the state, so it stays false there and behavior is unchanged.
  const isInteractingRef = useRef(false);
  // A wrap jump that arrived mid-gesture, held until the pager is idle.
  const pendingCloneSwapRef = useRef<number | null>(null);
  const hasUserDraggedRef = useRef(false);
  // When the pager last settled after a user drag. A finger lifting at the end
  // of a swipe still produces a press, so items stay press-proof briefly.
  const lastScrollEndAtRef = useRef(0);

  const stopAutoPlay = useCallback(() => {
    timerGenerationRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    autoPlayAllowedRef.current = autoPlayAllowed;
    return () => {
      autoPlayAllowedRef.current = false;
      stopAutoPlay();
    };
  }, [autoPlayAllowed, stopAutoPlay]);

  const startAutoPlay = useCallback(() => {
    stopAutoPlay();
    if (!autoPlayAllowedRef.current || !isPageVisibleRef.current) {
      return;
    }
    const generation = timerGenerationRef.current;
    timerRef.current = setTimeout(() => {
      if (generation !== timerGenerationRef.current) {
        return;
      }
      timerRef.current = null;
      if (!autoPlayAllowedRef.current || !isPageVisibleRef.current) {
        return;
      }
      // Never advance the pager while its own gesture is still settling.
      if (!isInteractingRef.current) {
        scrollToNextPage();
      }
      startAutoPlay();
    }, autoPlayInterval);
  }, [autoPlayInterval, scrollToNextPage, stopAutoPlay]);

  // Pause auto-play when the Carousel is not visible in the viewport
  // (e.g. user switched to another in-app tab). This avoids unnecessary
  // scroll events firing in the background which can blur focused inputs
  // on other pages via react-native-web's dismissKeyboard().
  const containerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (platformEnv.isNative || !loop) return;
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        const nowVisible = entry?.isIntersecting ?? true;
        const prevVisible = isPageVisibleRef.current;
        isPageVisibleRef.current = nowVisible;
        if (nowVisible && !prevVisible) {
          startAutoPlay();
        } else if (!nowVisible && prevVisible) {
          stopAutoPlay();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [loop, startAutoPlay, stopAutoPlay]);

  // Autoplay follows screen focus. Without this the timer is only ever paused
  // and resumed by onPressIn/onPressOut, so tapping a card to navigate away
  // stops it (onPressIn) and nothing ever starts it again — onPressOut does not
  // arrive once the screen is leaving, and the IntersectionObserver above is
  // web-only. Coming back re-focuses the screen and picks it up again.
  useEffect(() => {
    if (autoPlayAllowed) {
      startAutoPlay();
    } else {
      stopAutoPlay();
    }
    return () => {
      stopAutoPlay();
    };
  }, [autoPlayAllowed, startAutoPlay, stopAutoPlay]);

  useImperativeHandle(instanceRef, () => {
    return {
      prev: scrollToPreviousPage,
      next: scrollToNextPage,
      getCurrentIndex: () => {
        return currentPage.current || 0;
      },
      scrollTo: ({ index }: { index: number }) => {
        setPage(index);
        debouncedSetPageIndex(index);
      },
      setScrollEnabled: (scrollEnabled: boolean) => {
        pagerRef.current?.setScrollEnabled(scrollEnabled);
      },
    };
  });

  const onPressPagination = useCallback(
    (index: number) => {
      setPage(index);
      debouncedSetPageIndex(index);
    },
    [setPage, debouncedSetPageIndex],
  );

  const onPageSelected = useCallback(
    (e: NativeSyntheticEvent<Readonly<{ position: number }>>) => {
      if (isResizingRef.current) {
        return;
      }
      const renderedIndex = e.nativeEvent.position;
      const logicalIndex = toLogicalIndex(renderedIndex);
      currentPage.current = logicalIndex;
      debouncedSetPageIndex(logicalIndex);
      if (lastNotifiedPageRef.current !== logicalIndex) {
        lastNotifiedPageRef.current = logicalIndex;
        onPageChanged?.(logicalIndex);
      }
      if (
        isInfinite &&
        (renderedIndex === 0 || renderedIndex === data.length + 1)
      ) {
        // A clone is on screen: swap it for the real page it duplicates, with
        // no animation so nothing is visible, which puts content back on both
        // sides of the finger. The re-entrant onPageSelected this triggers
        // resolves to the same logical index, so it is a no-op.
        const renderedTarget = toRenderedIndex(logicalIndex);
        if (isInteractingRef.current) {
          // Jumping while the pager is still driven by the gesture is what
          // takes the app down: UIPageViewController asserts if its view
          // controllers are replaced during an in-flight transition, and
          // ViewPager2 rejects setCurrentItem while dragging. Hold it until the
          // pager reports idle.
          pendingCloneSwapRef.current = renderedTarget;
          return;
        }
        pagerRef.current?.setPageWithoutAnimation(renderedTarget);
      }
    },
    [
      data.length,
      debouncedSetPageIndex,
      isInfinite,
      onPageChanged,
      toLogicalIndex,
      toRenderedIndex,
    ],
  );
  // The pager's own gesture state, the only reliable signal that the user has
  // taken over: the container's press handlers do not fire for a horizontal
  // swipe, which the native pager claims outright.
  const onPageScrollStateChanged = useCallback(
    (
      e: NativeSyntheticEvent<
        Readonly<{ pageScrollState: 'idle' | 'dragging' | 'settling' }>
      >,
    ) => {
      const pageScrollState = e.nativeEvent.pageScrollState;
      if (pageScrollState === 'dragging') {
        hasUserDraggedRef.current = true;
      }
      const isIdle = pageScrollState === 'idle';
      isInteractingRef.current = !isIdle;
      if (!isIdle) {
        stopAutoPlay();
        return;
      }
      if (hasUserDraggedRef.current) {
        hasUserDraggedRef.current = false;
        lastScrollEndAtRef.current = Date.now();
      }
      // Settled: it is now safe to finish a wrap that landed mid-gesture.
      const pending = pendingCloneSwapRef.current;
      if (pending !== null) {
        pendingCloneSwapRef.current = null;
        pagerRef.current?.setPageWithoutAnimation(pending);
      }
      startAutoPlay();
    },
    [startAutoPlay, stopAutoPlay],
  );
  const pagerOnPageSelected = pagerProps?.onPageSelected;
  const pagerOnPageScrollStateChanged = pagerProps?.onPageScrollStateChanged;
  const handlePageSelected = useCallback(
    (e: NativeSyntheticEvent<Readonly<{ position: number }>>) => {
      onPageSelected(e);
      void pagerOnPageSelected?.(e);
    },
    [onPageSelected, pagerOnPageSelected],
  );
  const handlePageScrollStateChanged = useCallback(
    (
      e: NativeSyntheticEvent<
        Readonly<{ pageScrollState: 'idle' | 'dragging' | 'settling' }>
      >,
    ) => {
      onPageScrollStateChanged(e);
      void pagerOnPageScrollStateChanged?.(e);
    },
    [onPageScrollStateChanged, pagerOnPageScrollStateChanged],
  );

  const pageWidth = useMemo(() => {
    if (pageWidthProp) {
      return pageWidthProp;
    }
    if (platformEnv.isNative) {
      return layout.width;
    }
    const width = layout.width - marginRatio * layout.width;
    if (maxPageWidth) {
      return Math.min(width, maxPageWidth);
    }
    return width;
  }, [layout.width, marginRatio, maxPageWidth, pageWidthProp]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (pageWidthProp) {
        return;
      }
      setLayout(event.nativeEvent.layout);
    },
    [setLayout, pageWidthProp],
  );

  const handleHoverIn = useCallback(() => {
    stopAutoPlay();
  }, [stopAutoPlay]);
  const handleHoverOut = useCallback(() => {
    startAutoPlay();
  }, [startAutoPlay]);

  const shouldSuppressPress = useCallback(
    () =>
      isInteractingRef.current ||
      Date.now() - lastScrollEndAtRef.current < PRESS_SUPPRESS_AFTER_SCROLL_MS,
    [],
  );

  const value = useMemo(
    () => ({ pageIndex, shouldSuppressPress }),
    [pageIndex, shouldSuppressPress],
  );

  const pagerKey = preservePageOnHeightChange
    ? layout.width
    : `${layout.width}-${layout.height}`;

  // A desktop banner can resize while its artwork is visible. Use the
  // declared height on the same render instead of waiting for onLayout.
  const viewportHeight =
    preservePageOnHeightChange && typeof containerStyle?.height === 'number'
      ? containerStyle.height
      : layout.height;
  const containerSizeStyle = useMemo(
    () => ({
      width: pageWidthProp || layout.width,
      height: pageWidthProp ? '100%' : viewportHeight,
    }),
    [pageWidthProp, layout.width, viewportHeight],
  );

  const pagerViewStyle = useMemo(
    () => ({
      width: (pageWidthProp || layout.width) as number,
      height: (pageWidthProp ? '100%' : viewportHeight) as
        | number
        | `${number}%`,
    }),
    [pageWidthProp, layout.width, viewportHeight],
  );

  const pageItemStyle = useMemo(
    () => ({
      width: pageWidth,
      height: '100%' as const,
    }),
    [pageWidth],
  );

  const defaultActiveDotStyle = useMemo(
    () => activeDotStyle || { bg: '$bgPrimary' as const },
    [activeDotStyle],
  );

  return (
    <CarouselContext.Provider value={value}>
      <YStack userSelect="none" ref={containerRef as any}>
        <XStack
          {...(containerStyle as any)}
          onLayout={handleLayout}
          onHoverIn={handleHoverIn}
          onHoverOut={handleHoverOut}
          onPressIn={platformEnv.isNative ? handleHoverIn : undefined}
          onPressOut={platformEnv.isNative ? handleHoverOut : undefined}
        >
          {pageWidthProp || (layout.width > 0 && layout.height > 0) ? (
            <Stack
              style={containerSizeStyle}
              key={pageWidthProp ? undefined : pagerKey}
            >
              <PagerView
                ref={pagerRef as RefObject<NativePagerView>}
                style={pagerViewStyle}
                initialPage={toRenderedIndex(defaultIndex)}
                pageWidth={pageWidth}
                // Only effective on native; web PagerView ignores this and uses "none"
                // to avoid globally blurring focused inputs via dismissKeyboard().
                keyboardDismissMode="on-drag"
                disableAnimation={disableAnimation}
                {...pagerProps}
                onPageSelected={handlePageSelected}
                onPageScrollStateChanged={handlePageScrollStateChanged}
              >
                {pages.map((item, index) => (
                  <Stack key={index} style={pageItemStyle}>
                    {renderItem({ item, index: toLogicalIndex(index) })}
                  </Stack>
                ))}
              </PagerView>
            </Stack>
          ) : (
            layoutPlaceholder
          )}
        </XStack>
        {showPagination &&
        data.length > 1 &&
        (!!pageWidthProp || (layout.width > 0 && layout.height > 0)) ? (
          <XStack
            gap="$1"
            ai="center"
            jc="space-between"
            {...(paginationContainerStyle as any)}
          >
            {showPaginationButton ? (
              // Internal carousel control.
              // oxlint-disable-next-line onekey/require-testid
              <IconButton
                icon="ChevronLeftSmallOutline"
                variant="tertiary"
                onPress={scrollToPreviousPage}
                disabled={data.length <= 1}
              />
            ) : null}
            <XStack flex={1} gap="$0" ai="center" jc="center">
              {data.map((item, index) => {
                return renderPaginationItem?.(
                  {
                    data: item,
                    dotStyle,
                    activeDotStyle:
                      index === pageIndex ? defaultActiveDotStyle : undefined,
                    onPress: () => onPressPagination(index),
                  },
                  index,
                );
              })}
            </XStack>
            {showPaginationButton ? (
              // Internal carousel control.
              // oxlint-disable-next-line onekey/require-testid
              <IconButton
                icon="ChevronRightSmallOutline"
                variant="tertiary"
                onPress={scrollToNextPage}
                disabled={data.length <= 1}
              />
            ) : null}
          </XStack>
        ) : (
          <XStack />
        )}
      </YStack>
    </CarouselContext.Provider>
  );
}

export type * from './type';
