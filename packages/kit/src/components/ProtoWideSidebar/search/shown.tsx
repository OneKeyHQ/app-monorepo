// PROTO(search) — a long list draws only the rows in sight and a few around them (12-25), with room left for the others.
// Stocks come in pages without an end, and a large wallet can hold hundreds of matching assets.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useCommandState } from 'cmdk';

const ROW = 38;
const AROUND = 12;
// Moving by less than this draws nothing new.
const STEP = 6;
// Up to here all of them are drawn.
const FEW = 50;

type IPlace = { 'aria-posinset'?: number; 'aria-setsize'?: number };

export function useShown<E extends HTMLElement>(ids: string[]) {
  const holder = useRef<E | null>(null);
  const total = ids.length;
  const isLong = total > FEW;
  const [from, setFrom] = useState(0);
  const [height, setHeight] = useState(0);
  const selected = useCommandState(({ value }) => (isLong ? value : ''));

  useEffect(() => {
    const rows = holder.current;
    const list = rows?.closest<HTMLElement>('[cmdk-list]');
    if (!isLong || !rows || !list) return undefined;
    const look = () => {
      const above =
        list.getBoundingClientRect().top - rows.getBoundingClientRect().top;
      setFrom(Math.max(0, Math.floor(above / ROW / STEP) * STEP));
      setHeight(list.clientHeight);
    };
    // It also reports the first size.
    const room = new ResizeObserver(look);
    room.observe(list);
    list.addEventListener('scroll', look, { passive: true });
    return () => {
      room.disconnect();
      list.removeEventListener('scroll', look);
    };
  }, [isLong]);

  // The arrow keys only know the rows that are drawn, so these always are: the ends, which Home, End and going round
  // reach, and the selected row with the two beside it, wherever the list was scrolled to.
  const drawn = useMemo(() => {
    if (!isLong) return ids.map((_, index) => index);
    const wanted = new Set([0, total - 1]);
    const end = from + Math.ceil(height / ROW) + STEP + AROUND;
    for (let at = from - AROUND; at < end; at += 1) wanted.add(at);
    const now = ids.findIndex((id) => id.trim() === selected);
    if (now >= 0) [now - 1, now, now + 1].forEach((at) => wanted.add(at));
    return [...wanted]
      .filter((at) => at >= 0 && at < total)
      .toSorted((a, b) => a - b);
  }, [from, height, ids, isLong, selected, total]);

  const show = (
    row: (index: number, place: IPlace) => ReactNode,
    gap: (style: { height: number }) => ReactNode,
  ) =>
    drawn.map((at, nth) => {
      const missing = at - (nth ? drawn[nth - 1] : -1) - 1;
      return (
        <Fragment key={at}>
          {missing ? gap({ height: missing * ROW }) : null}
          {row(
            at,
            isLong ? { 'aria-posinset': at + 1, 'aria-setsize': total } : {},
          )}
        </Fragment>
      );
    });
  return { holder, show };
}
