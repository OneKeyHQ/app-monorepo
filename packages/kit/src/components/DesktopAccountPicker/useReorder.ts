// Putting the wallets, or the accounts of one, in another order by hand: the row follows the pointer up and down and the
// others slide out of its way. A press becomes a drag past 3px, Escape puts everything back, the list scrolls near its
// ends, and the click that ends a drag is dropped. As the browser's tabs do it sideways (Discovery/desktop/tabDrag.ts).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

import { EASE, MS } from '@onekeyhq/components/src/desktop/tokens';

import { sayError } from './sayError';

type IDrag = { id: string; to: number };
type ILive = IDrag & { y: number; dy: number; height: number };

const SLIDE = { duration: MS.slide, easing: EASE.out };
const EDGE = 24;
// How long a new order is held while it is being written.
const HELD_MS = 2000;

const move = (ids: string[], { id, to }: IDrag) => {
  const rest = ids.filter((one) => one !== id);
  rest.splice(to, 0, id);
  return rest;
};
const slotsOf = (scroller: HTMLElement, kind: string) => [
  ...scroller.querySelectorAll<HTMLElement>(`[data-slot-of="${kind}"]`),
];
const shiftOf = (el: HTMLElement) =>
  new DOMMatrix(getComputedStyle(el).transform).m42;

// While one is dragged, Escape is its alone.
export const isDragging = () =>
  document.documentElement.hasAttribute('data-ws-dragging');

export function useReorder({
  scroller: ref,
  kind,
  ids,
  on,
  onMove,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  // What is being put in order: a wallet's accounts can stand in a list of wallets that has an order itself.
  kind: string;
  ids: string[];
  on: boolean;
  onMove: (id: string, before?: string, after?: string) => Promise<unknown>;
}) {
  const [drag, setDrag] = useState<IDrag>();
  const [held, setHeld] = useState<string[]>();
  const given = ids.join();
  // Written: the list says it by itself now.
  useEffect(() => setHeld(undefined), [given]);
  useEffect(() => {
    if (!held) return undefined;
    const timer = setTimeout(() => setHeld(undefined), HELD_MS);
    return () => clearTimeout(timer);
  }, [held]);
  const base = held ?? ids;
  const latest = useRef({ base, onMove });
  latest.current = { base, onMove };
  const live = useRef<ILive>(undefined);
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  // Where the dragged one stands now, kept among its own kind, in the list's own coordinates.
  const topOf = (now: ILive, scroller: HTMLElement) => {
    const slots = slotsOf(scroller, kind);
    const last = slots.at(-1);
    const end = last ? last.offsetTop + last.offsetHeight : 0;
    const at =
      now.y -
      now.dy -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    return Math.max(slots[0]?.offsetTop ?? 0, Math.min(at, end - now.height));
  };
  const place = useCallback(() => {
    const now = live.current;
    const scroller = ref.current;
    if (!now || !scroller) return;
    const slot = slotsOf(scroller, kind).find(
      (el) => el.dataset.slotId === now.id,
    );
    if (!slot) return;
    slot.style.transform = `translateY(${topOf(now, scroller) - slot.offsetTop}px)`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, kind]);

  const start = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: string) => {
      const scroller = ref.current;
      // Held by its heading, it is all of it that moves.
      const slot = event.currentTarget.closest<HTMLElement>(
        `[data-slot-of="${kind}"]`,
      );
      if (
        !on ||
        event.button !== 0 ||
        event.ctrlKey ||
        !scroller ||
        !slot ||
        latest.current.base.length < 2 ||
        (event.target as Element).closest('button:not([data-grab])')
      ) {
        return;
      }
      const from = event.clientY;
      const dy = from - slot.getBoundingClientRect().top;
      let frame = 0;
      // All it has passed: the ones over it by their middle, and those under it by its lower edge.
      const aim = () => {
        const now = live.current;
        if (!now) return;
        const top = topOf(now, scroller);
        const slots = slotsOf(scroller, kind);
        const own =
          slots.find((el) => el.dataset.slotId === id)?.offsetTop ?? top;
        const to = slots.filter((el) => {
          if (el.dataset.slotId === id) return false;
          const middle = el.offsetTop + el.offsetHeight / 2;
          return el.offsetTop < own ? middle <= top : middle < top + now.height;
        }).length;
        if (to === now.to) return;
        now.to = to;
        setDrag({ id, to });
      };
      const tick = () => {
        const now = live.current;
        if (now) {
          const rect = scroller.getBoundingClientRect();
          const over = rect.top + EDGE - now.y;
          const under = now.y - rect.bottom + EDGE;
          let step = 0;
          if (over > 0) step = -Math.ceil(Math.min(over, EDGE) / 4);
          else if (under > 0) step = Math.ceil(Math.min(under, EDGE) / 4);
          if (step) {
            scroller.scrollTop += step;
            place();
            aim();
          }
        }
        frame = requestAnimationFrame(tick);
      };
      const onPointerMove = (next: PointerEvent) => {
        if (!live.current) {
          if (Math.abs(next.clientY - from) < 3) return;
          const to = latest.current.base.indexOf(id);
          live.current = {
            id,
            to,
            y: next.clientY,
            dy,
            height: slot.offsetHeight,
          };
          document.documentElement.setAttribute('data-ws-dragging', '');
          setDrag({ id, to });
          frame = requestAnimationFrame(tick);
        }
        live.current.y = next.clientY;
        place();
        aim();
      };
      const end = (keep: boolean) => {
        const now = live.current;
        stop.current?.();
        if (!now) return;
        const { base: before, onMove: save } = latest.current;
        const next = move(before, now);
        if (keep && next.join() !== before.join()) {
          setHeld(next);
          save(id, next[now.to - 1], next[now.to + 1]).catch(
            (error: unknown) => {
              setHeld(undefined);
              sayError(error);
            },
          );
        }
        setDrag(undefined);
        // The release ends in a click on whatever is under it.
        const swallow = (click: MouseEvent) => {
          click.stopPropagation();
          click.preventDefault();
        };
        globalThis.addEventListener('click', swallow, true);
        setTimeout(
          () => globalThis.removeEventListener('click', swallow, true),
          0,
        );
      };
      const onUp = () => end(true);
      const onCancel = () => end(false);
      const onKeyDown = (key: KeyboardEvent) => {
        if (key.key !== 'Escape' || !live.current) return;
        key.preventDefault();
        key.stopImmediatePropagation();
        end(false);
        // The window it is in closes on the key coming up.
        const swallow = (up: KeyboardEvent) => up.stopImmediatePropagation();
        globalThis.addEventListener('keyup', swallow, {
          capture: true,
          once: true,
        });
      };
      stop.current?.();
      stop.current = () => {
        cancelAnimationFrame(frame);
        live.current = undefined;
        // A moment later: what else hears this same key still sees that it was the drag's.
        setTimeout(
          () => document.documentElement.removeAttribute('data-ws-dragging'),
          0,
        );
        globalThis.removeEventListener('pointermove', onPointerMove, true);
        globalThis.removeEventListener('pointerup', onUp);
        globalThis.removeEventListener('pointercancel', onCancel);
        globalThis.removeEventListener('keydown', onKeyDown, true);
        stop.current = undefined;
      };
      globalThis.addEventListener('pointermove', onPointerMove, true);
      globalThis.addEventListener('pointerup', onUp);
      globalThis.addEventListener('pointercancel', onCancel);
      globalThis.addEventListener('keydown', onKeyDown, true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, place, ref, kind],
  );

  // The others slide to their new places, the dragged one, let go, from where it was.
  const places = useRef(new Map<string, number>());
  const lifted = useRef<string>(undefined);
  useLayoutEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const moves =
      (Boolean(drag) || Boolean(lifted.current)) &&
      !globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, number>();
    slotsOf(scroller, kind).forEach((slot) => {
      const id = slot.dataset.slotId ?? '';
      const at = slot.offsetTop;
      next.set(id, at);
      if (id === drag?.id) return;
      const before = places.current.get(id) ?? at;
      const isLanding = id === lifted.current;
      const by =
        before -
        at +
        (isLanding || slot.getAnimations().length ? shiftOf(slot) : 0);
      if (isLanding) slot.style.transform = '';
      if (moves && by && (isLanding || before !== at)) {
        slot.animate(
          [{ transform: `translateY(${by}px)` }, { transform: 'none' }],
          SLIDE,
        );
      }
    });
    places.current = next;
    lifted.current = drag?.id;
    place();
  });

  const order = drag ? move(base, drag) : base;
  return { kind, order, dragId: drag?.id, start };
}
export type IReorder = ReturnType<typeof useReorder>;

// The slot a row stands in: what is measured, and what is moved.
export const slotOf = (reorder: IReorder, id: string) => ({
  'data-slot-id': id,
  'data-slot-of': reorder.kind,
  'data-lifted': reorder.dragId === id ? '' : undefined,
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
    reorder.start(event, id),
});
