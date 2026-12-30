import { useLayoutEffect, useRef } from 'react';

// Keep the first-frame selection visible when the catalog replaces or
// reorders it. Once the user takes over, only a new pick resumes tracking.
export function useEarnOfferVisibility(
  selectedKey: string | undefined,
  offers: readonly { key: string }[],
  columnFade: number,
) {
  const listRef = useRef<unknown>(null);
  const lastPick = useRef<string | undefined>(undefined);
  const userScrolled = useRef(false);
  const order = columnFade ? offers.map((offer) => offer.key).join('\n') : '';

  // Keep listening through catalog refreshes, even if the selected card
  // temporarily disappears. A card click is not manual scrolling.
  useLayoutEffect(() => {
    const list = listRef.current as HTMLElement | null;
    if (!columnFade || !list?.closest) return undefined;
    const column = list.closest<HTMLElement>(
      '[data-testid="earn-offer-routes-column"]',
    );
    if (!column) return undefined;
    userScrolled.current = false;
    const stop = () => {
      userScrolled.current = true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(
          event.key,
        )
      )
        stop();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target !== column) return;
      const left = column.getBoundingClientRect().left + column.clientLeft;
      if (event.clientX < left || event.clientX >= left + column.clientWidth)
        stop();
    };
    column.addEventListener('wheel', stop, { passive: true });
    column.addEventListener('touchmove', stop, { passive: true });
    column.addEventListener('pointerdown', onPointerDown);
    column.addEventListener('keydown', onKey);
    return () => {
      column.removeEventListener('wheel', stop);
      column.removeEventListener('touchmove', stop);
      column.removeEventListener('pointerdown', onPointerDown);
      column.removeEventListener('keydown', onKey);
    };
  }, [columnFade]);

  useLayoutEffect(() => {
    const list = listRef.current as HTMLElement | null;
    if (!selectedKey || !list?.querySelectorAll) return undefined;
    const card = Array.from(
      list.querySelectorAll<HTMLElement>('[data-testid^="earn-offer-"]'),
    ).find((element) => element.dataset.testid === `earn-offer-${selectedKey}`);
    if (!card) return undefined;
    const changed = lastPick.current !== selectedKey;
    const newPick = changed && lastPick.current !== undefined;
    if (newPick) userScrolled.current = false;
    lastPick.current = selectedKey;
    if (!columnFade) {
      card.scrollIntoView?.({
        block: 'nearest',
        behavior: newPick ? 'smooth' : 'auto',
      });
      return undefined;
    }
    const column = list.closest<HTMLElement>(
      '[data-testid="earn-offer-routes-column"]',
    );
    if (!column || userScrolled.current) return undefined;

    const align = () => {
      if (userScrolled.current || !column.clientHeight) return;
      const bounds = column.getBoundingClientRect();
      const rect = card.getBoundingClientRect();
      const bottom = bounds.bottom - columnFade;
      let delta = 0;
      if (rect.top < bounds.top || rect.height > bottom - bounds.top) {
        delta = rect.top - bounds.top;
      } else if (rect.bottom > bottom) {
        delta = rect.bottom - bottom;
      }
      if (Math.abs(delta) >= 1) column.scrollTop += delta;
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(align);
    };
    schedule();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(schedule);
    observer?.observe(column);
    observer?.observe(list);
    observer?.observe(card);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [selectedKey, order, columnFade]);
  return listRef;
}
