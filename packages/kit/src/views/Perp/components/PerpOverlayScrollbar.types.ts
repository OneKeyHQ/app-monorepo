import type { RefObject } from 'react';

export interface IPerpOverlayScrollbarProps {
  scrollRef: RefObject<{ getScrollableNode: () => unknown } | null>;
  horizontal?: boolean;
}
