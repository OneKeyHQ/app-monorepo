import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { XStack } from '@onekeyhq/components';

import { FooterTickerItem } from './FooterTickerItem.web';
import {
  getFooterTickerItemKey,
  getFooterTickerStructureKey,
  mergeFooterTickerLiveValues,
  shouldAnimateFooterTicker,
} from './footerTickerUtils';

import type { IFooterTickerItemData } from './footerTickerUtils';

const SCROLL_SPEED_PX_PER_SEC = 14;

interface IFooterTickerMarqueeProps {
  items: IFooterTickerItemData[];
  deferStructureUpdates?: boolean;
  onItemPress: (item: IFooterTickerItemData) => void;
}

function FooterTickerMarquee({
  items,
  deferStructureUpdates = false,
  onItemPress,
}: IFooterTickerMarqueeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const firstLoopRef = useRef<HTMLDivElement>(null);
  const latestItemsRef = useRef(items);
  const displayStructureKeyRef = useRef(getFooterTickerStructureKey(items));
  // The scroll position in px while no animation is running.
  const offsetRef = useRef(0);
  const loopWidthRef = useRef(0);
  const animationRef = useRef<Animation | null>(null);
  const loopEndRef = useRef<() => void>(() => undefined);
  const pausedRef = useRef(false);
  const prefersReducedMotionRef = useRef(false);
  const needsScrollRef = useRef(false);
  const [displayItems, setDisplayItems] = useState(items);
  const [needsScroll, setNeedsScroll] = useState(false);

  latestItemsRef.current = items;

  const displayStructureKey = useMemo(
    () => getFooterTickerStructureKey(displayItems),
    [displayItems],
  );
  const latestStructureKey = useMemo(
    () => getFooterTickerStructureKey(items),
    [items],
  );

  // Where the scroll is, in px into the loop.
  const getScrollOffset = useCallback(() => {
    const elapsed = animationRef.current?.currentTime;
    return typeof elapsed === 'number'
      ? (elapsed / 1000) * SCROLL_SPEED_PX_PER_SEC
      : offsetRef.current;
  }, []);

  const stopScroll = useCallback(() => {
    const animation = animationRef.current;
    if (!animation) return;
    offsetRef.current = getScrollOffset();
    animationRef.current = null;
    animation.onfinish = null;
    animation.cancel();
  }, [getScrollOffset]);

  // One pass over the loop, from `offset` px in. The browser runs it on the
  // compositor, so the scroll takes no main-thread frame; a script moving the
  // track every frame kept the whole page rendering at the display's rate.
  const startScroll = useCallback(
    (loopWidth: number, offset: number) => {
      const track = trackRef.current;
      stopScroll();
      offsetRef.current = offset;
      if (!track || loopWidth <= 0 || typeof track.animate !== 'function') {
        return;
      }
      const animation = track.animate(
        [
          { transform: 'translate3d(0, 0, 0)' },
          { transform: `translate3d(${-loopWidth}px, 0, 0)` },
        ],
        {
          duration: (loopWidth / SCROLL_SPEED_PX_PER_SEC) * 1000,
          easing: 'linear',
        },
      );
      animation.currentTime = (offset / SCROLL_SPEED_PX_PER_SEC) * 1000;
      if (pausedRef.current) animation.pause();
      animation.onfinish = () => loopEndRef.current();
      animationRef.current = animation;
    },
    [stopScroll],
  );

  const commitDisplayItems = useCallback(
    (nextItems: IFooterTickerItemData[]) => {
      const nextStructureKey = getFooterTickerStructureKey(nextItems);
      const structureChanged =
        displayStructureKeyRef.current !== nextStructureKey;

      displayStructureKeyRef.current = nextStructureKey;
      setDisplayItems(nextItems);

      if (structureChanged) {
        // The new list is measured, and scrolled from its start, once laid out.
        stopScroll();
        offsetRef.current = 0;
        loopWidthRef.current = 0;
      }
    },
    [stopScroll],
  );

  const syncLoopMetrics = useCallback(() => {
    const container = containerRef.current;
    const firstLoop = firstLoopRef.current;
    if (!container || !firstLoop) return;

    const singleLoopWidth =
      firstLoop.getBoundingClientRect().width || firstLoop.scrollWidth;
    const nextNeedsScroll = shouldAnimateFooterTicker({
      contentWidth: singleLoopWidth,
      containerWidth: container.clientWidth,
      prefersReducedMotion: prefersReducedMotionRef.current,
    });
    needsScrollRef.current = nextNeedsScroll;
    setNeedsScroll((previous) =>
      previous === nextNeedsScroll ? previous : nextNeedsScroll,
    );

    if (!nextNeedsScroll) {
      stopScroll();
      offsetRef.current = 0;
      loopWidthRef.current = singleLoopWidth;
      return;
    }
    if (animationRef.current && loopWidthRef.current === singleLoopWidth) {
      return;
    }
    // A live value resized the loop: keep the place, in px, on the new one.
    const offset = getScrollOffset();
    loopWidthRef.current = singleLoopWidth;
    startScroll(
      singleLoopWidth,
      singleLoopWidth > 0 ? offset % singleLoopWidth : 0,
    );
  }, [getScrollOffset, startScroll, stopScroll]);

  useLayoutEffect(() => {
    loopEndRef.current = () => {
      const latestItems = latestItemsRef.current;
      if (
        displayStructureKeyRef.current !==
        getFooterTickerStructureKey(latestItems)
      ) {
        // The seam is where the list can change without a visible jump.
        commitDisplayItems(latestItems);
      } else {
        startScroll(loopWidthRef.current, 0);
      }
    };
  }, [commitDisplayItems, startScroll]);

  useLayoutEffect(() => {
    syncLoopMetrics();
  }, [displayStructureKey, syncLoopMetrics]);

  useEffect(() => {
    const structureChanged =
      displayStructureKeyRef.current !== latestStructureKey;

    if (!structureChanged) {
      setDisplayItems(items);
      return;
    }

    if (
      prefersReducedMotionRef.current ||
      !needsScrollRef.current ||
      !deferStructureUpdates
    ) {
      commitDisplayItems(items);
      return;
    }

    setDisplayItems((previous) =>
      mergeFooterTickerLiveValues({
        displayItems: previous,
        latestItems: items,
      }),
    );
  }, [commitDisplayItems, deferStructureUpdates, items, latestStructureKey]);

  useEffect(() => {
    const container = containerRef.current;
    const firstLoop = firstLoopRef.current;
    if (!container || !firstLoop) return;

    const observer = new ResizeObserver(syncLoopMetrics);
    observer.observe(container);
    observer.observe(firstLoop);
    return () => observer.disconnect();
  }, [displayStructureKey, syncLoopMetrics]);

  useLayoutEffect(() => {
    const mediaQuery = globalThis.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    );
    const syncReducedMotion = () => {
      prefersReducedMotionRef.current = Boolean(mediaQuery?.matches);
      if (prefersReducedMotionRef.current) {
        commitDisplayItems(latestItemsRef.current);
      }
      syncLoopMetrics();
    };
    syncReducedMotion();
    mediaQuery?.addEventListener?.('change', syncReducedMotion);

    return () => {
      mediaQuery?.removeEventListener?.('change', syncReducedMotion);
      stopScroll();
    };
  }, [commitDisplayItems, stopScroll, syncLoopMetrics]);

  const handleMouseEnter = useCallback(() => {
    pausedRef.current = true;
    animationRef.current?.pause();
  }, []);
  const handleMouseLeave = useCallback(() => {
    pausedRef.current = false;
    animationRef.current?.play();
  }, []);

  const renderLoop = useCallback(
    (isDuplicate: boolean) => (
      <XStack
        ref={isDuplicate ? undefined : (firstLoopRef as any)}
        testID={
          isDuplicate
            ? 'perp-footer-ticker-loop-duplicate'
            : 'perp-footer-ticker-loop'
        }
        aria-hidden={isDuplicate || undefined}
        alignItems="center"
        gap="$6"
        pr="$6"
        flexShrink={0}
        style={{ width: 'max-content' }}
      >
        {displayItems.map((item) => (
          <FooterTickerItem
            key={`${getFooterTickerItemKey(item)}${
              isDuplicate ? '-duplicate' : ''
            }`}
            {...item}
            isDuplicate={isDuplicate}
            onPress={onItemPress}
          />
        ))}
      </XStack>
    ),
    [displayItems, onItemPress],
  );

  return (
    <XStack
      ref={containerRef as any}
      position="relative"
      flex={1}
      overflow="hidden"
      alignItems="center"
      h="100%"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <XStack
        ref={trackRef as any}
        testID="perp-footer-ticker-track"
        alignItems="center"
        flexShrink={0}
        style={{
          width: 'max-content',
          willChange: needsScroll ? 'transform' : undefined,
        }}
      >
        {renderLoop(false)}
        {needsScroll ? renderLoop(true) : null}
      </XStack>
    </XStack>
  );
}

const FooterTickerMarqueeMemo = memo(FooterTickerMarquee);
export { FooterTickerMarqueeMemo as FooterTickerMarquee };
