import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import type { IElement } from '@onekeyhq/components';
import { useTabSceneWindow } from '@onekeyhq/components';
import { useWindowControlsLeadingOffset } from '@onekeyhq/shared/src/modules/WindowControlsInsets';

// Leading margin that keeps a top row clear of the iPadOS window controls.
// Attach `ref` and `onLayout` to the row's host and apply `margin` to a child
// of it: the host is measured in the window because it may already start
// beyond the controls (side-rail tab bar, centered page container).
// `contentPadding` is the padding the row already keeps from the host edge.
export function useWindowControlsLeadingMargin({
  contentPadding,
  enabled = true,
}: {
  contentPadding: number;
  enabled?: boolean;
}) {
  const { width, height } = useTabSceneWindow();
  const ref = useRef<IElement | null>(null);
  const measureRequest = useRef(0);
  const [hostWindowX, setHostWindowX] = useState(0);
  const leadingOffset = useWindowControlsLeadingOffset(contentPadding);
  const activeOffset = enabled ? leadingOffset : 0;
  const onLayout = useCallback(() => {
    if (!activeOffset) return;
    const host = ref.current;
    measureRequest.current += 1;
    const request = measureRequest.current;
    host?.measureInWindow((x) => {
      if (request === measureRequest.current && host === ref.current) {
        setHostWindowX(x);
      }
    });
  }, [activeOffset]);
  useLayoutEffect(onLayout, [onLayout, width, height]);
  return {
    ref,
    onLayout,
    margin: Math.max(0, activeOffset - hostWindowX),
  };
}
