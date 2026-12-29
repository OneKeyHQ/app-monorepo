import type { ReactNode, RefObject } from 'react';

/**
 * The place of a page's charts. The apps open no layouts, so `cover` only
 * stands in for charts that are away and is never drawn over them.
 */
export function TradingViewNativeLayoutChartsFrame({
  children,
  cover,
}: {
  chartsRef: RefObject<unknown>;
  children: ReactNode;
  cover: ReactNode;
}) {
  return children ?? cover;
}
