import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

// Keeps the filter row reachable once it scrolls under the sticky tab bar,
// the way the DeFi tab pins its protocol chips: a copy is portaled just below
// the tab bar while the original is out of view.
export function HistoryFilterStickyPortal({
  target,
  children,
}: {
  target: HTMLElement;
  children: ReactNode;
}) {
  return createPortal(children, target);
}

function findScroller(el: HTMLElement) {
  let node = el.parentElement;
  while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowY)) {
    node = node.parentElement;
  }
  return node;
}

function useElement() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const ref = useCallback((node: unknown) => {
    setEl(node instanceof HTMLElement ? node : null);
  }, []);
  return [el, ref] as const;
}

// Moves focus, and a text field's caret, to the same control in the other
// copy of the row.
function moveFocus(from: HTMLElement | null, to: HTMLElement | null) {
  const active = document.activeElement;
  if (!from || !to || !(active instanceof HTMLElement)) return;
  const testID = from.contains(active) ? active.dataset.testid : undefined;
  if (!testID) return;
  const twin = to.querySelector(`[data-testid="${CSS.escape(testID)}"]`);
  if (!(twin instanceof HTMLElement)) return;
  twin.focus({ preventScroll: true });
  if (active instanceof HTMLInputElement && twin instanceof HTMLInputElement) {
    twin.setSelectionRange(active.selectionStart, active.selectionEnd);
  }
}

// Pins a copy of the row once the original slides under the sticky host's
// bottom edge. Filtering from the pinned copy can shorten the page enough to
// unpin it, so focus moves to the other copy before one goes away; otherwise
// the field being typed in would vanish mid-word.
export function usePinnedHistoryFilter(
  host: HTMLElement | null,
  enabled: boolean,
) {
  const [inflow, inflowRef] = useElement();
  const [pinnedCopy, pinnedRef] = useElement();
  const [stuck, setStuck] = useState(false);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    if (!inflow || !host) return undefined;
    const scroller = findScroller(inflow);
    if (!scroller) return undefined;
    let frame = 0;
    const check = () => {
      frame = 0;
      setStuck(
        inflow.getBoundingClientRect().bottom <=
          host.getBoundingClientRect().bottom + 1,
      );
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    // A resize can move the row under the tab bar without any scrolling.
    window.addEventListener('resize', onScroll);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [inflow, host]);

  const want = enabled && stuck;
  useLayoutEffect(() => {
    if (want === pinned) return;
    if (!want && inflow) {
      inflow.inert = false;
      moveFocus(pinnedCopy, inflow);
    }
    setPinned(want);
  }, [want, pinned, inflow, pinnedCopy]);

  // While pinned, the original sits under the tab bar: keep Tab and clicks on
  // the copy the user can see. The copy's node arrives a render after
  // `pinned`, and focus has to reach it before the original goes inert.
  useLayoutEffect(() => {
    if (!inflow || (pinned && !pinnedCopy)) return;
    if (pinned) moveFocus(inflow, pinnedCopy);
    inflow.inert = pinned;
  }, [pinned, inflow, pinnedCopy]);

  return { inflowRef, pinnedRef, pinned };
}
