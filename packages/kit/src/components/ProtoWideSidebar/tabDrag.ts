// PROTO(wide-sidebar) — dragging a tab along the strip, as Chrome does it: the tab itself follows the pointer, sideways
// only, and the others slide out of its way. A pinned tab moves among the pinned ones and the rest among the rest. A press
// becomes a drag past 3px, Escape puts everything back, the strip scrolls near its ends, and the click that ends a drag is
// dropped.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

import { moveInModel } from './tabModel';
import { EASE, MS } from './tokens';

import type { IModel, ITarget } from './tabModel';
import type { ITabs } from './Tabs';

type IDrag = { id: string; target?: ITarget };
type ILive = IDrag & {
  x: number;
  dx: number;
  width: number;
};

export const SLIDE = {
  duration: MS.slide,
  easing: EASE.out,
};
// Pinned, a tab may go the whole length of the strip.
const PIN_SLIDE = { ...SLIDE, duration: MS['slide-far'] };
// On its way it passes over the others, whose names would show through a tab that is only an icon and a name, and under
// the open one, which is raised: over that, its ground is a dark patch in dark mode. The open one's fill lets through too.
const GROUND = {
  background: 'var(--ws-page)',
  borderRadius: 'var(--ws-radius-md)',
};
export const isStill = () =>
  globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
// What slides along when a tab is pinned: the Start Tab, which cannot be dragged, and the plus after the strip.
const START = 'start';
const PLUS = 'plus';
const slotOf = (scroller: HTMLElement, id: string) =>
  scroller.querySelector<HTMLElement>(`[data-st-id="${id}"]`);
const liftOf = (slot?: HTMLElement | null) =>
  slot?.firstElementChild as HTMLElement | undefined;
const slideOf = (el: HTMLElement) =>
  el.getAnimations().length > 0
    ? new DOMMatrix(getComputedStyle(el).transform).m41
    : 0;

// Where the dragged one stands now, kept inside the strip, in the strip's own coordinates.
function leftOf(live: ILive, scroller: HTMLElement) {
  const at = live.x - live.dx - scroller.getBoundingClientRect().left;
  return (
    Math.max(0, Math.min(at, scroller.clientWidth - live.width)) +
    scroller.scrollLeft
  );
}

// Everything it has passed: what stood to its right once its right edge is over the other's middle, and back again by
// its left edge. Places come from the layout, not from where a running slide shows them.
function targetOf(live: ILive, model: IModel, scroller: HTMLElement): ITarget {
  const { id, width } = live;
  const slot = slotOf(scroller, id);
  const left = leftOf(live, scroller);
  const slotLeft = slot?.offsetLeft ?? left;
  const passed = (from: number, size: number) => {
    const middle = from + size / 2;
    return from < slotLeft ? middle <= left : middle < left + width;
  };
  const others = [
    ...scroller.querySelectorAll<HTMLElement>('[data-st-id]'),
  ].filter((el) => el !== slot);
  const pinned = model.tiles.includes(id);
  const index = others.filter(
    (el) =>
      (el.dataset.pin !== undefined) === pinned &&
      passed(el.offsetLeft, el.offsetWidth),
  ).length;
  return { zone: pinned ? 'tiles' : 'list', index };
}

export function useStripDrag(
  tabs: ITabs,
  scrollerRef: RefObject<HTMLDivElement | null>,
) {
  const { model, commit } = tabs;
  const [drag, setDrag] = useState<IDrag>();
  const latest = useRef({ model, commit });
  latest.current = { model, commit };
  const live = useRef<ILive>(undefined);
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  const place = useCallback(() => {
    const now = live.current;
    const scroller = scrollerRef.current;
    if (!now || !scroller) return;
    const slot = slotOf(scroller, now.id);
    const lift = liftOf(slot);
    if (!slot || !lift) return;
    now.width = slot.offsetWidth;
    now.dx = Math.min(now.dx, now.width);
    lift.style.transform = `translateX(${leftOf(now, scroller) - slot.offsetLeft}px)`;
  }, [scrollerRef]);

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: string) => {
      const scroller = scrollerRef.current;
      const slot = scroller ? slotOf(scroller, id) : undefined;
      if (event.button !== 0 || !scroller || !slot) return;
      const from = event.clientX;
      const dx = from - slot.getBoundingClientRect().left;
      let frame = 0;
      const aimAgain = () => {
        const now = live.current;
        if (!now) return;
        const target = targetOf(now, latest.current.model, scroller);
        if (
          target.zone === now.target?.zone &&
          target.index === now.target?.index
        ) {
          return;
        }
        now.target = target;
        setDrag({ id, target });
      };
      const tick = () => {
        const now = live.current;
        if (now) {
          const rect = scroller.getBoundingClientRect();
          const start = now.x - rect.left;
          const end = rect.right - now.x;
          let step = 0;
          if (start < 32) step = -Math.ceil((32 - Math.max(start, 0)) / 4);
          else if (end < 32) step = Math.ceil((32 - Math.max(end, 0)) / 4);
          if (step) {
            scroller.scrollLeft += step;
            place();
            aimAgain();
          }
        }
        frame = requestAnimationFrame(tick);
      };
      const onMove = (move: PointerEvent) => {
        if (!live.current) {
          if (Math.abs(move.clientX - from) < 3) return;
          live.current = {
            id,
            x: move.clientX,
            dx,
            width: slot.offsetWidth,
          };
          document.documentElement.setAttribute('data-ws-dragging', '');
          setDrag({ id });
          frame = requestAnimationFrame(tick);
        }
        live.current.x = move.clientX;
        place();
        aimAgain();
      };
      const end = (keep: boolean) => {
        const now = live.current;
        stop.current?.();
        if (!now) return;
        if (keep && now.target) {
          const { model: before, commit: save } = latest.current;
          save(moveInModel(before, id, now.target));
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
        if (key.key === 'Escape' && live.current) end(false);
      };
      stop.current = () => {
        cancelAnimationFrame(frame);
        live.current = undefined;
        document.documentElement.removeAttribute('data-ws-dragging');
        globalThis.removeEventListener('pointermove', onMove);
        globalThis.removeEventListener('pointerup', onUp);
        globalThis.removeEventListener('pointercancel', onCancel);
        globalThis.removeEventListener('keydown', onKeyDown);
        stop.current = undefined;
      };
      globalThis.addEventListener('pointermove', onMove);
      globalThis.addEventListener('pointerup', onUp);
      globalThis.addEventListener('pointercancel', onCancel);
      globalThis.addEventListener('keydown', onKeyDown);
    },
    [place, scrollerRef],
  );

  // The others slide to their new places while one is dragged and as it lands, the dragged one from where it was let go.
  // So does everything when one is pinned or unpinned, or it would be gone from under the pointer (12-24).
  const places = useRef(new Map<string, number>());
  const lifted = useRef<string>(undefined);
  const pins = useRef(model.tiles);
  const placed = useCallback(() => {
    const scroller = scrollerRef.current;
    const all: Array<[string, HTMLElement]> = [];
    if (!scroller) return all;
    scroller
      .querySelectorAll<HTMLElement>('[data-st-id], [data-st-start]')
      .forEach((slot) => all.push([slot.dataset.stId ?? START, slot]));
    const plus = scroller.parentElement?.querySelector<HTMLElement>('.st-new');
    if (plus) all.push([PLUS, plus]);
    return all;
  }, [scrollerRef]);
  // Widths change without a render too: the window's, or the pointer leaving after a close.
  const note = useCallback(() => {
    if (live.current) return;
    placed().forEach(([id, slot]) => places.current.set(id, slot.offsetLeft));
  }, [placed]);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const before = pins.current;
    pins.current = model.tiles;
    const isOpen = (id: string) => Boolean(slotOf(scroller, id));
    const pinned =
      drag || lifted.current
        ? undefined
        : (model.tiles.find(
            (id) => !before.includes(id) && places.current.has(id),
          ) ?? before.find((id) => !model.tiles.includes(id) && isOpen(id)));
    const moves =
      (Boolean(drag) || Boolean(lifted.current) || Boolean(pinned)) &&
      !isStill();
    const next = new Map<string, number>();
    const slides: Array<() => void> = [];
    placed().forEach(([id, slot]) => {
      const at = slot.offsetLeft;
      next.set(id, at);
      if (id === drag?.id) return;
      const was = places.current.get(id) ?? at;
      let over = {};
      if (pinned && slot.dataset.active !== undefined) {
        over = { ...GROUND, zIndex: 4 };
      } else if (id === pinned) over = { ...GROUND, zIndex: 3 };
      const slide = (el: HTMLElement, by: number) => {
        if (moves && by) {
          slides.push(() =>
            el.animate(
              [
                { ...over, transform: `translateX(${by}px)` },
                { ...over, transform: 'none' },
              ],
              pinned ? PIN_SLIDE : SLIDE,
            ),
          );
        }
      };
      const lift = liftOf(slot);
      if (id === lifted.current && lift) {
        const held = new DOMMatrix(getComputedStyle(lift).transform).m41;
        lift.style.transform = '';
        slide(lift, was + held - at);
      } else if (was !== at) {
        slide(slot, was - at + slideOf(slot));
        // The strip is shorter at once and cuts what is past its end: it stays open for what still comes from there.
        if (id === PLUS && moves && was > at) {
          const room = {
            paddingRight: `${was - at + 4}px`,
            marginRight: `${at - was - 4}px`,
          };
          slides.push(() => scroller.animate([room, room], PIN_SLIDE));
        }
      }
    });
    slides.forEach((start) => start());
    places.current = next;
    lifted.current = drag?.id;
    place();
  });

  const view = useMemo(
    () => (drag ? moveInModel(model, drag.id, drag.target) : model),
    [drag, model],
  );
  return { view, dragId: drag?.id, startDrag, note };
}
