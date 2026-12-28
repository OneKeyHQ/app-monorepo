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

import { useIsPerpTabInFront } from '../../PerpTabLayout/perpTabLayoutState';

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
  const offsetRef = useRef(0);
  const loopWidthRef = useRef(0);
  const lastFrameTimeRef = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [displayItems, setDisplayItems] = useState(items);
  const [needsScroll, setNeedsScroll] = useState(false);
  const isTabInFront = useIsPerpTabInFront();

  latestItemsRef.current = items;

  const displayStructureKey = useMemo(
    () => getFooterTickerStructureKey(displayItems),
    [displayItems],
  );
  const latestStructureKey = useMemo(
    () => getFooterTickerStructureKey(items),
    [items],
  );

  const commitDisplayItems = useCallback(
    (nextItems: IFooterTickerItemData[]) => {
      const nextStructureKey = getFooterTickerStructureKey(nextItems);
      const structureChanged =
        displayStructureKeyRef.current !== nextStructureKey;

      displayStructureKeyRef.current = nextStructureKey;
      setDisplayItems(nextItems);

      if (structureChanged) {
        offsetRef.current = 0;
        loopWidthRef.current = 0;
        lastFrameTimeRef.current = null;
      }
    },
    [],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    const firstLoop = firstLoopRef.current;
    if (!isTabInFront || !container || !track || !firstLoop) return;

    const mediaQuery = globalThis.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    );
    const syncLoopMetrics = () => {
      const width =
        firstLoop.getBoundingClientRect().width || firstLoop.scrollWidth;
      loopWidthRef.current = width;
      const shouldScroll = shouldAnimateFooterTicker({
        contentWidth: width,
        containerWidth: container.clientWidth,
        prefersReducedMotion: Boolean(mediaQuery?.matches),
      });
      setNeedsScroll(shouldScroll);
      if (!shouldScroll) {
        offsetRef.current = 0;
        track.style.transform = 'translate3d(0, 0, 0)';
      } else if (offsetRef.current >= width) {
        offsetRef.current %= width;
      }
    };

    syncLoopMetrics();
    const observer = new ResizeObserver(syncLoopMetrics);
    observer.observe(container);
    observer.observe(firstLoop);
    mediaQuery?.addEventListener?.('change', syncLoopMetrics);
    return () => {
      observer.disconnect();
      mediaQuery?.removeEventListener?.('change', syncLoopMetrics);
    };
  }, [displayStructureKey, isTabInFront]);

  useEffect(() => {
    const structureChanged =
      displayStructureKeyRef.current !== latestStructureKey;

    if (!structureChanged) {
      setDisplayItems(items);
      return;
    }

    if (!deferStructureUpdates || !needsScroll || !isTabInFront) {
      commitDisplayItems(items);
      return;
    }

    setDisplayItems((previous) =>
      mergeFooterTickerLiveValues({
        displayItems: previous,
        latestItems: items,
      }),
    );
  }, [
    commitDisplayItems,
    deferStructureUpdates,
    isTabInFront,
    items,
    latestStructureKey,
    needsScroll,
  ]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || !isTabInFront || !needsScroll || paused) return;

    let frameId = 0;
    const step = (timestamp: number) => {
      const loopWidth = loopWidthRef.current;
      const lastTimestamp = lastFrameTimeRef.current ?? timestamp;
      const elapsedSeconds = Math.min(timestamp - lastTimestamp, 1000) / 1000;
      lastFrameTimeRef.current = timestamp;

      if (loopWidth > 0) {
        const nextOffset =
          offsetRef.current + elapsedSeconds * SCROLL_SPEED_PX_PER_SEC;
        if (nextOffset >= loopWidth) {
          const latestItems = latestItemsRef.current;
          if (
            displayStructureKeyRef.current !==
            getFooterTickerStructureKey(latestItems)
          ) {
            commitDisplayItems(latestItems);
          } else {
            offsetRef.current = 0;
          }
        } else {
          offsetRef.current = nextOffset;
        }
        track.style.transform = `translate3d(${-offsetRef.current}px, 0, 0)`;
      }

      frameId = requestAnimationFrame(step);
    };
    frameId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frameId);
      lastFrameTimeRef.current = null;
    };
  }, [commitDisplayItems, isTabInFront, needsScroll, paused]);

  const handleMouseEnter = useCallback(() => {
    setPaused(true);
  }, []);
  const handleMouseLeave = useCallback(() => {
    setPaused(false);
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
