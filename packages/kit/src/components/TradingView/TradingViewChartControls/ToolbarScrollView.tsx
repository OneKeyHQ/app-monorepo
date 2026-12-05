import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { IconButton, ScrollView, Stack } from '@onekeyhq/components';
import type { IScrollViewRef } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  getOwnerWindow,
  isHTMLElement,
} from '../TradingViewNative/web/ownerWindow';

import { HEADER_ICON_BUTTON_STYLE_PROPS } from './utils/NativeChartControlsShared';

type IToolbarScrollViewProps = Omit<
  ComponentProps<typeof Stack>,
  'children'
> & {
  children: ReactNode;
  contentContainerStyle?: ComponentProps<
    typeof ScrollView
  >['contentContainerStyle'];
};

// A press shows most of what was out of view, keeping a little of what was in it.
const SCROLL_PAGE_RATIO = 0.8;

function ScrollButton({
  side,
  onPress,
}: {
  side: 'start' | 'end';
  onPress: () => void;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({
    id:
      side === 'start'
        ? ETranslations.chart_scroll_left__action
        : ETranslations.chart_scroll_right__action,
  });
  return (
    <Stack
      position="absolute"
      top={0}
      bottom={0}
      {...(side === 'start' ? { left: 0 } : { right: 0 })}
      justifyContent="center"
      // Covers the controls it scrolls past.
      bg="$bgApp"
      zIndex={1}
    >
      <IconButton
        testID={`trading-view-toolbar-scroll-${side}`}
        size="small"
        variant="tertiary"
        icon={
          side === 'start'
            ? 'ChevronLeftSmallOutline'
            : 'ChevronRightSmallOutline'
        }
        iconSize="$4"
        title={label}
        aria-label={label}
        onPress={onPress}
        {...HEADER_ICON_BUTTON_STYLE_PROPS}
      />
    </Stack>
  );
}

/**
 * A toolbar row that scrolls sideways when its controls do not fit, with a
 * button at each end that has controls out of view, e.g. in a narrow floating
 * window. Without them a mouse could not reach those controls.
 */
export function ToolbarScrollView({
  children,
  contentContainerStyle,
  ...wrapperProps
}: IToolbarScrollViewProps) {
  const scrollRef = useRef<IScrollViewRef | null>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const getNode = useCallback(() => {
    const node: unknown = scrollRef.current?.getScrollableNode?.();
    return isHTMLElement(node) ? node : null;
  }, []);
  const measure = useCallback(() => {
    const node = getNode();
    if (!node) return;
    const { clientWidth, scrollLeft, scrollWidth } = node;
    const next = {
      start: scrollLeft > 1,
      end: scrollLeft + clientWidth < scrollWidth - 1,
    };
    setEdges((current) =>
      current.start === next.start && current.end === next.end ? current : next,
    );
  }, [getNode]);
  useEffect(() => {
    const node = getNode();
    if (!node) return;
    measure();
    // The row's own window, which can be another one than the page's, e.g. a
    // floating chart's: only its observer follows the row's size.
    const Observer = getOwnerWindow(node).ResizeObserver;
    if (!Observer) return;
    const observer = new Observer(measure);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [getNode, measure]);
  const scrollBy = useCallback(
    (direction: -1 | 1) => {
      const node = getNode();
      node?.scrollBy({
        left: direction * node.clientWidth * SCROLL_PAGE_RATIO,
        behavior: 'smooth',
      });
    },
    [getNode],
  );
  return (
    <Stack position="relative" {...wrapperProps}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={contentContainerStyle}
        onScroll={measure}
        scrollEventThrottle={16}
      >
        {children}
      </ScrollView>
      {edges.start ? (
        <ScrollButton side="start" onPress={() => scrollBy(-1)} />
      ) : null}
      {edges.end ? (
        <ScrollButton side="end" onPress={() => scrollBy(1)} />
      ) : null}
    </Stack>
  );
}
