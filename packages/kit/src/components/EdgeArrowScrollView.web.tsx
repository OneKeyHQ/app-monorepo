import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IScrollViewProps, IScrollViewRef } from '@onekeyhq/components';
import { IconButton, ScrollView, Stack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  getOwnerWindow,
  isHTMLElement,
} from './TradingView/TradingViewNative/web/ownerWindow';

const SCROLL_EDGE_TOLERANCE = 1;
const SCROLL_STEP = 220;

type IArrowDirection = 'left' | 'right';

// A horizontal ScrollView with a fading chevron at each edge that has more
// content; pressing one scrolls that way. Its wrapper fills the parent's
// remaining width, and every prop but `mr` goes to the ScrollView.
export function EdgeArrowScrollView({
  mr,
  testID,
  ...props
}: IScrollViewProps) {
  const intl = useIntl();
  const scrollRef = useRef<IScrollViewRef>(null);
  const metrics = useRef({ offset: 0, viewportWidth: 0, contentWidth: 0 });
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const arrowWrappers = useRef<Record<IArrowDirection, HTMLElement | null>>({
    left: null,
    right: null,
  });
  const pendingFocus = useRef<IArrowDirection | null>(null);

  const updateScrollState = useCallback(() => {
    const { offset, viewportWidth, contentWidth } = metrics.current;
    const maxOffset = Math.max(0, contentWidth - viewportWidth);
    // The browser clamps the offset when the viewport grows or content shrinks.
    const clampedOffset = Math.min(offset, maxOffset);
    metrics.current.offset = clampedOffset;
    const showLeft = clampedOffset > SCROLL_EDGE_TOLERANCE;
    const showRight =
      viewportWidth > 0 && clampedOffset < maxOffset - SCROLL_EDGE_TOLERANCE;
    // A focused arrow that hides at its edge would drop keyboard focus to the
    // page, so the other arrow takes it. Focus is read from the arrows' own
    // document, which is not the page's in another window, e.g. a floating
    // chart's.
    const focused = (arrowWrappers.current.left ?? arrowWrappers.current.right)
      ?.ownerDocument.activeElement;
    if (focused) {
      if (
        !showRight &&
        showLeft &&
        arrowWrappers.current.right?.contains(focused)
      ) {
        pendingFocus.current = 'left';
      } else if (
        !showLeft &&
        showRight &&
        arrowWrappers.current.left?.contains(focused)
      ) {
        pendingFocus.current = 'right';
      }
    }
    setCanScrollLeft(showLeft);
    setCanScrollRight(showRight);
  }, []);

  useLayoutEffect(() => {
    const direction = pendingFocus.current;
    if (!direction) return;
    pendingFocus.current = null;
    arrowWrappers.current[direction]
      ?.querySelector<HTMLElement>('button, [role="button"]')
      ?.focus({ preventScroll: true });
  }, [canScrollLeft, canScrollRight]);

  // Measure before the first paint: the layout events only arrive after it,
  // so a remounted bar would drop its arrows for a few frames.
  useLayoutEffect(() => {
    const ref = scrollRef.current as
      | (Partial<Pick<IScrollViewRef, 'getScrollableNode'>> & object)
      | null;
    // react-native-web's ref is the scroll node with getScrollableNode added.
    const node: unknown =
      typeof ref?.getScrollableNode === 'function'
        ? ref.getScrollableNode()
        : ref;
    // A node of another window is no instance of this window's classes.
    if (!isHTMLElement(node)) return;
    const measure = () => {
      metrics.current = {
        offset: node.scrollLeft,
        viewportWidth: node.clientWidth,
        contentWidth: node.scrollWidth,
      };
      updateScrollState();
    };
    measure();
    // In another window of the page the layout events still come from the
    // page window's observer, which reports nothing while the page is in the
    // background. That window's own observer keeps following the row.
    const ownerWindow = getOwnerWindow(node);
    if (ownerWindow === globalThis || !ownerWindow.ResizeObserver) return;
    const observer = new ownerWindow.ResizeObserver(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [updateScrollState]);

  const scroll = useCallback((direction: -1 | 1) => {
    const { offset, viewportWidth, contentWidth } = metrics.current;
    const maxOffset = Math.max(0, contentWidth - viewportWidth);
    scrollRef.current?.scrollTo({
      x: Math.max(0, Math.min(maxOffset, offset + direction * SCROLL_STEP)),
      animated: true,
    });
  }, []);

  return (
    <Stack flex={1} minWidth={0} mr={mr}>
      <ScrollView
        {...props}
        ref={scrollRef}
        testID={testID}
        scrollEventThrottle={16}
        onLayout={(event) => {
          metrics.current.viewportWidth = event.nativeEvent.layout.width;
          updateScrollState();
        }}
        onContentSizeChange={(width) => {
          metrics.current.contentWidth = width;
          updateScrollState();
        }}
        onScroll={(event) => {
          metrics.current.offset = event.nativeEvent.contentOffset.x;
          updateScrollState();
        }}
      />
      {(['left', 'right'] as const).map((direction) => {
        const isLeft = direction === 'left';
        if (!(isLeft ? canScrollLeft : canScrollRight)) {
          return null;
        }
        return (
          <Stack
            key={direction}
            ref={(node: unknown) => {
              arrowWrappers.current[direction] = isHTMLElement(node)
                ? node
                : null;
            }}
            position="absolute"
            top={0}
            bottom={0}
            {...(isLeft ? { left: 0 } : { right: 0 })}
            zIndex={1}
            width={40}
            alignItems={isLeft ? 'flex-start' : 'flex-end'}
            justifyContent="center"
            pointerEvents="box-none"
            style={{
              background: `linear-gradient(${isLeft ? '90deg' : '270deg'}, var(--bgApp) 50%, transparent 100%)`,
            }}
          >
            <IconButton
              testID={testID ? `${testID}-${direction}` : undefined}
              icon={
                isLeft ? 'ChevronLeftSmallOutline' : 'ChevronRightSmallOutline'
              }
              iconSize={14}
              iconProps={{
                color: '$iconSubdued',
                '$group-hover': { color: '$iconHover' },
                '$group-press': { color: '$iconActive' },
              }}
              group
              variant="tertiary"
              width={24}
              height={24}
              hitSlop={0}
              p={0}
              m={0}
              borderWidth={0}
              borderRadius={0}
              justifyContent={isLeft ? 'flex-start' : 'flex-end'}
              cursor="pointer"
              hoverStyle={{ bg: '$transparent' }}
              pressStyle={{ bg: '$transparent' }}
              hotKey
              accessibilityLabel={intl.formatMessage({
                id: isLeft
                  ? ETranslations.global_back
                  : ETranslations.global_next,
              })}
              onPress={() => scroll(isLeft ? -1 : 1)}
            />
          </Stack>
        );
      })}
    </Stack>
  );
}
