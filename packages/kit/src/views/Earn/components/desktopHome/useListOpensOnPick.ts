import { useEffect } from 'react';
import type { RefObject } from 'react';

import type { IScrollViewRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// A market has its check only once every market's figures are in
const LOADING_MS = 10_000;
const OPENING_MS = 1000;

// Where it is laid out, not drawn: the window may still be coming in, and a
// market sliding to its place
const topOf = (node: HTMLElement) => {
  let top = 0;
  let at: Element | null = node;
  while (at instanceof HTMLElement) {
    top += at.offsetTop;
    at = at.offsetParent;
  }
  return top;
};

// Only the list scrolls: scrollIntoView moved the modal too, and the pick ended
// up below it
const bringIntoView = (list: HTMLElement, pick: HTMLElement) => {
  const height = pick.offsetHeight;
  const top = topOf(pick) - topOf(list) - list.scrollTop;
  const room = list.clientHeight - height;
  // In view with a row over it and one under it, not against an edge
  if (top < height || top > room - height) {
    list.scrollTop += top - room / 2;
  }
};

/**
 * A window's list opens on its pick, in the middle of the rows when it is out
 * of view. The modal lays the rows out a frame after it mounts and takes its
 * size later still, so the pick is brought back into view every frame of its
 * first second, until the list is scrolled by hand or another row is picked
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
    let setTop = 0;
    let openedOn: HTMLElement | undefined;
    let endsAt = Date.now() + LOADING_MS;
    const openOnPick = () => {
      const list: unknown = scrollRef.current?.getScrollableNode();
      if (list instanceof HTMLElement) {
        const pick = list.querySelector<HTMLElement>(pickSelector);
        if (!openedOn && pick?.offsetHeight) {
          openedOn = pick;
          endsAt = Date.now() + OPENING_MS;
          // The deposit window's list brings its pick in once by itself
          setTop = list.scrollTop;
        }
        if (
          Math.abs(list.scrollTop - setTop) > 1 ||
          (openedOn && pick !== openedOn)
        ) {
          return;
        }
        if (openedOn) {
          bringIntoView(list, openedOn);
          setTop = list.scrollTop;
        }
      }
      if (Date.now() < endsAt) {
        frame = requestAnimationFrame(openOnPick);
      }
    };
    frame = requestAnimationFrame(openOnPick);
    return () => cancelAnimationFrame(frame);
  }, [pickSelector, scrollRef]);
}
