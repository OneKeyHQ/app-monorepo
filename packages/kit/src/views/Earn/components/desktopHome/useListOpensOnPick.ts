import { useEffect } from 'react';
import type { RefObject } from 'react';

import type { IScrollViewRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const OPENING_MS = 1000;

/**
 * A window's list opens on its pick, in the middle of the rows when it is far
 * down. The modal lays the rows out a frame after it mounts and takes its size
 * later still, so the pick is centred again every frame of the opening's first
 * second, until the list is scrolled by hand or another row is picked. Only
 * the list scrolls: scrollIntoView moved the modal too, and the pick ended up
 * below it
 */
export function useListOpensOnPick(
  scrollRef: RefObject<IScrollViewRef | null>,
  /** The picked row, among the list's own; none for a scroller without picks */
  pickSelector: string | undefined,
) {
  useEffect(() => {
    if (!platformEnv.isRuntimeBrowser || !pickSelector) {
      return undefined;
    }
    let frame = 0;
    let setTop: number | undefined;
    let openedOn: Element | undefined;
    const startedAt = Date.now();
    const scrollToPick = () => {
      const list: unknown = scrollRef.current?.getScrollableNode();
      const pick =
        list instanceof HTMLElement ? list.querySelector(pickSelector) : null;
      const rect = pick?.getBoundingClientRect();
      if (list instanceof HTMLElement && pick && rect?.height) {
        openedOn ??= pick;
        if (
          pick !== openedOn ||
          (setTop !== undefined && Math.abs(list.scrollTop - setTop) > 1)
        ) {
          return;
        }
        const box = list.getBoundingClientRect();
        list.scrollTop +=
          rect.top - box.top - (list.clientHeight - rect.height) / 2;
        setTop = list.scrollTop;
      }
      if (Date.now() - startedAt < OPENING_MS) {
        frame = requestAnimationFrame(scrollToPick);
      }
    };
    frame = requestAnimationFrame(scrollToPick);
    return () => cancelAnimationFrame(frame);
  }, [pickSelector, scrollRef]);
}
