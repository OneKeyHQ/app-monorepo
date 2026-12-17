import { type ComponentRef, useLayoutEffect, useRef } from 'react';

import type { YStack } from '@onekeyhq/components';

import type { ITradingTabsProps } from './MobileTradingTabBar';

function getScrollHost(body: HTMLElement) {
  let host = body.parentElement;
  while (host) {
    const { overflowY } = globalThis.getComputedStyle(host);
    if (overflowY === 'auto' || overflowY === 'scroll') return host;
    host = host.parentElement;
  }
  return body.ownerDocument.scrollingElement;
}

// The trading form and its bottom panel share one vertical scroller. Remember
// only the depth inside the panel, so switching tabs never resets the form.
export function useTradingPagerLayout(
  activeTab: string,
  autoHeight: ITradingTabsProps<string>['autoHeight'],
) {
  const fixedRef = useRef<ComponentRef<typeof YStack>>(null);
  const contentRef = useRef<ComponentRef<typeof YStack>>(null);
  const previous = useRef(activeTab);
  const depths = useRef(new Map<string, number>());
  const pagerRef = autoHeight?.pagerRef;
  useLayoutEffect(() => {
    const body = pagerRef?.current as unknown as HTMLElement | null;
    const content = contentRef.current as unknown as HTMLElement | null;
    if (!body || !content) return undefined;

    // Read the outgoing offset while the previous height is still in flow.
    const host = previous.current !== activeTab ? getScrollHost(body) : null;
    const depth = host
      ? (host === body.ownerDocument.scrollingElement
          ? 0
          : host.getBoundingClientRect().top) - body.getBoundingClientRect().top
      : 0;
    if (host) depths.current.set(previous.current, Math.max(0, depth));
    previous.current = activeTab;

    // The SDK track is absolute. Measure just its selected, non-shrinking
    // content before paint and whenever async results change its height.
    const measure = () => {
      const height = Math.ceil(content.getBoundingClientRect().height);
      body.style.height = `${Math.max(1, height)}px`;
    };
    const top = host?.scrollTop ?? 0;
    measure();
    const saved = depths.current.get(activeTab);
    if (host && saved !== undefined && (depth > 0 || saved > 0)) {
      host.scrollTop = top - depth + saved;
    }
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [activeTab, pagerRef]);
  return { bodyRef: pagerRef ?? fixedRef, contentRef };
}
