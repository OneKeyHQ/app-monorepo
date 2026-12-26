import type { ComponentProps } from 'react';
import { useCallback, useRef, useState } from 'react';

import type { ScrollView } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// How far an edge with content past it fades into the page
const EDGE_FADE = 24;

/** Keeps what is scrolled into view clear of the fade at the edges */
export const SCROLL_CLEAR_OF_FADE = platformEnv.isNative
  ? undefined
  : ({ scrollMarginBlock: EDGE_FADE + 4 } as object);

/**
 * An edge of a scroller with content past it fades out into the page, so it
 * reads as one that scrolls rather than as something cut short. The fade is a
 * mask, so it takes the page's color in either theme. `fadeStyle` goes on a
 * view around the scroller, which takes `scrollProps`
 */
export function useScrollEdgeFade(axis: 'horizontal' | 'vertical') {
  const isHorizontal = axis === 'horizontal';
  const [edges, setEdges] = useState({ start: false, end: false });
  const metricsRef = useRef({ size: 0, contentSize: 0, offset: 0 });
  const update = useCallback(
    (metrics: Partial<(typeof metricsRef)['current']>) => {
      Object.assign(metricsRef.current, metrics);
      const { size, contentSize, offset } = metricsRef.current;
      const start = offset > 1;
      const end = offset + size < contentSize - 1;
      setEdges((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    },
    [],
  );
  const mask = `linear-gradient(to ${isHorizontal ? 'right' : 'bottom'}, ${
    edges.start ? 'transparent' : '#000'
  }, #000 ${EDGE_FADE}px, #000 calc(100% - ${EDGE_FADE}px), ${
    edges.end ? 'transparent' : '#000'
  })`;
  const scrollProps: ComponentProps<typeof ScrollView> = {
    scrollEventThrottle: 16,
    onLayout: ({ nativeEvent: { layout } }) =>
      update({ size: isHorizontal ? layout.width : layout.height }),
    onContentSizeChange: (width: number, height: number) =>
      update({ contentSize: isHorizontal ? width : height }),
    onScroll: ({ nativeEvent: { contentOffset } }) =>
      update({ offset: isHorizontal ? contentOffset.x : contentOffset.y }),
  };
  return {
    // A CSS mask: the apps have none, and their edges stay sharp
    fadeStyle: platformEnv.isNative
      ? undefined
      : { WebkitMaskImage: mask, maskImage: mask },
    scrollProps,
  };
}
