import { useEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  RefObject,
} from 'react';

import { DRAG_CLONE_Z_INDEX } from '@onekeyhq/shared/src/consts/zIndexConsts';

const ACTIVATION_DISTANCE = 5;
const TOUCH_HOLD_MS = 120;
const AUTOSCROLL_EDGE = 40;
const AUTOSCROLL_SPEED = 14;
const END_DROP_ZONE = 8;
const HANDLE = '[data-sortable-drag-handle="true"]';
const INTERACTIVE =
  'a[href],button,input,select,textarea,[contenteditable="true"]';

type IAxis = 'vertical' | 'horizontal';
type IPoint = { x: number; y: number };
type IItemRect = { index: number; start: number; end: number };
type IProjection = {
  from: number;
  to: number;
  offset: number;
  siblingOffset: number;
};

type ISession = {
  controller: AbortController;
  node: HTMLElement;
  from: number;
  input: 'pointer' | 'touch' | 'keyboard';
  origin: IPoint;
  point: IPoint;
  hold?: ReturnType<typeof setTimeout>;
  frame?: number;
  drag?: {
    rows: IItemRect[];
    source: IItemRect;
    startScroll: number;
    maxScroll: number;
    to: number;
  };
};

export interface IUseWebPointerReorderOptions {
  axis: IAxis;
  itemCount: number;
  enabled?: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  isItemDisabled?: (index: number) => boolean;
  requireHandle?: boolean;
  /**
   * The items are one group of a longer list: autoscroll stops at the end of
   * the group, and a drop counts wherever the pointer is released.
   */
  isGroup?: boolean;
  onDragStart?: (sourceIndex: number) => void;
  onDragEnd?: (params: { from: number; to: number }) => void;
  onDragCancel?: () => void;
}

function point(event: { clientX: number; clientY: number }): IPoint {
  return { x: event.clientX, y: event.clientY };
}

function isOutside({ x, y }: IPoint, rect: DOMRect) {
  return x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom;
}

function suppressReleaseClick() {
  const controller = new AbortController();
  document.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, once: true, signal: controller.signal },
  );
  setTimeout(() => controller.abort(), 0);
}

function targetIndex(rows: IItemRect[], source: IItemRect, offset: number) {
  const center = (source.start + source.end) / 2 + offset;
  const touched = (row: IItemRect) => (row.start + row.end) / 2;
  if (offset > 0) {
    return (
      rows.findLast((row) => row.index > source.index && center > touched(row))
        ?.index ?? source.index
    );
  }
  return (
    rows.find((row) => row.index < source.index && center < touched(row))
      ?.index ?? source.index
  );
}

export function useWebPointerReorder(options: IUseWebPointerReorderOptions) {
  const {
    axis,
    enabled = true,
    itemCount,
    isGroup,
    isItemDisabled,
    requireHandle,
    scrollContainerRef,
  } = options;
  const horizontal = axis === 'horizontal';
  const [projection, setProjection] = useState<IProjection | null>(null);
  const itemRefs = useRef(new Map<number, HTMLElement>());
  const sessionRef = useRef<ISession | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const setItemRef = (index: number) => (node: HTMLElement | null) => {
    if (node) {
      itemRefs.current.set(index, node);
    } else {
      itemRefs.current.delete(index);
    }
  };

  const isCurrent = (session: ISession) =>
    sessionRef.current === session &&
    optionsRef.current.enabled !== false &&
    !optionsRef.current.isItemDisabled?.(session.from) &&
    itemRefs.current.get(session.from) === session.node;

  const stop = (commit: boolean, fromRelease = false) => {
    const session = sessionRef.current;
    if (!session) return;
    const valid = isCurrent(session);
    sessionRef.current = null;
    session.controller.abort();
    clearTimeout(session.hold);
    if (session.frame !== undefined) cancelAnimationFrame(session.frame);
    if (!session.drag) return;

    if (fromRelease) suppressReleaseClick();
    setProjection(null);
    const { from, drag, node, input } = session;
    if (commit && valid && drag.to !== from) {
      optionsRef.current.onDragEnd?.({ from, to: drag.to });
      if (input === 'keyboard') {
        requestAnimationFrame(() => {
          if (node.isConnected && document.activeElement === document.body) {
            node.focus({ preventScroll: true });
          }
        });
      }
    } else {
      optionsRef.current.onDragCancel?.();
    }
  };
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    const cancel = stopRef.current;
    return () => cancel(false);
  }, [axis, enabled, itemCount]);

  const getScroll = (el: HTMLElement) =>
    horizontal ? el.scrollLeft : el.scrollTop;
  const getViewportSize = (el: HTMLElement) =>
    horizontal ? el.clientWidth : el.clientHeight;
  const getCoordinate = (position: IPoint) =>
    horizontal ? position.x : position.y;

  const setScroll = (el: HTMLElement, value: number, max: number) => {
    const next = Math.max(0, Math.min(value, max));
    if (horizontal) {
      el.scrollLeft = next;
    } else {
      el.scrollTop = next;
    }
  };

  const showMove = (
    session: ISession,
    requestedOffset: number,
    to?: number,
  ) => {
    const drag = session.drag;
    if (!drag) return;
    const { rows, source } = drag;
    const offset = Math.min(
      rows[rows.length - 1].end - source.end,
      Math.max(rows[0].start - source.start, requestedOffset),
    );
    drag.to = to ?? targetIndex(rows, source, requestedOffset);
    // Shift each affected neighbor by the space the lifted row occupied.
    const before = rows[rows.indexOf(source) - 1];
    const after = rows[rows.indexOf(source) + 1];
    const siblingOffset =
      drag.to < session.from
        ? source.end - (before?.end ?? source.start)
        : source.start - (after?.start ?? source.end);
    setProjection({ from: session.from, to: drag.to, offset, siblingOffset });
  };

  const updatePointer = (session: ISession) => {
    const el = scrollContainerRef.current;
    const drag = session.drag;
    if (!el || !drag) return;
    const coordinate = getCoordinate(session.point);
    const scroll = getScroll(el);
    const offset =
      coordinate - getCoordinate(session.origin) + scroll - drag.startScroll;
    const atStart = offset < 0 && scroll <= 1;
    const atEnd = offset > 0 && scroll >= drag.maxScroll - 1;
    let endIndex: number | undefined;
    // The grab point can reach the viewport edge before a wide row's center
    // crosses the last row. Keep the end slots reachable from inside the list.
    if (drag.maxScroll > 0 && (atStart || atEnd)) {
      const endRow = atStart ? drag.rows[0] : drag.rows.at(-1);
      const rect = el.getBoundingClientRect();
      const distance = atStart
        ? coordinate - (horizontal ? rect.left : rect.top)
        : (horizontal ? rect.right : rect.bottom) - coordinate;
      if (
        endRow &&
        !isOutside(session.point, rect) &&
        distance <= Math.min(END_DROP_ZONE, (endRow.end - endRow.start) / 2)
      ) {
        endIndex = endRow.index;
      }
    }
    showMove(session, offset, endIndex);
  };

  const tick = (session: ISession) => {
    const el = scrollContainerRef.current;
    if (!el || !session.drag || !isCurrent(session)) {
      stop(false);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (!isOutside(session.point, rect)) {
      const offset =
        getCoordinate(session.point) - (horizontal ? rect.left : rect.top);
      const endDistance = getViewportSize(el) - offset;
      const edge = Math.min(AUTOSCROLL_EDGE, getViewportSize(el) / 2);
      const delta =
        Math.max(0, edge - endDistance) - Math.max(0, edge - offset);
      const before = getScroll(el);
      const { rows, to } = session.drag;
      const last = delta < 0 ? rows[0] : rows[rows.length - 1];
      // The lifted row has the last place, and nothing of it is still ahead.
      const isGroupEndReached =
        isGroup &&
        to === last.index &&
        (delta < 0
          ? last.start >= before
          : last.end <= before + getViewportSize(el));
      // Use the pre-drag content bounds even if the browser reports overflow from transforms.
      if (delta !== 0 && edge > 0 && !isGroupEndReached) {
        setScroll(
          el,
          before +
            Math.sign(delta) *
              Math.ceil((Math.abs(delta) / edge) * AUTOSCROLL_SPEED),
          session.drag.maxScroll,
        );
        if (before !== getScroll(el)) updatePointer(session);
      }
    }
    session.frame = requestAnimationFrame(() => tick(session));
  };

  const activate = (session: ISession) => {
    const el = scrollContainerRef.current;
    if (!el || !isCurrent(session)) {
      stop(false);
      return;
    }
    const viewport = el.getBoundingClientRect();
    const origin = horizontal ? viewport.left : viewport.top;
    const startScroll = getScroll(el);
    const rows = Array.from(itemRefs.current.entries())
      .toSorted(([left], [right]) => left - right)
      .map(([index, node]) => {
        const rect = node.getBoundingClientRect();
        return {
          index,
          start: (horizontal ? rect.left : rect.top) - origin + startScroll,
          end: (horizontal ? rect.right : rect.bottom) - origin + startScroll,
        };
      });
    const source = rows.find((row) => row.index === session.from);
    if (!source) {
      stop(false);
      return;
    }
    session.drag = {
      rows,
      source,
      to: session.from,
      startScroll,
      maxScroll: Math.max(
        0,
        (horizontal ? el.scrollWidth : el.scrollHeight) - getViewportSize(el),
      ),
    };
    optionsRef.current.onDragStart?.(session.from);
    showMove(session, 0);
    if (session.input !== 'keyboard') {
      session.frame = requestAnimationFrame(() => tick(session));
    }
  };

  const begin = (
    from: number,
    node: HTMLElement,
    input: ISession['input'],
    origin: IPoint,
  ): ISession => {
    stop(false);
    const controller = new AbortController();
    const { signal } = controller;
    const session: ISession = {
      from,
      node,
      input,
      controller,
      origin,
      point: origin,
    };
    sessionRef.current = session;
    const cancel = () => stop(false);
    // The web shell's global listener wrapper ignores EventTarget options.
    const view = node.ownerDocument.defaultView;
    view?.addEventListener('blur', cancel);
    signal.addEventListener(
      'abort',
      () => view?.removeEventListener('blur', cancel),
      { once: true },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) cancel();
      },
      { signal },
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (
          event.key === 'Escape' ||
          (input === 'keyboard' && event.key === 'Tab')
        ) {
          if (event.key === 'Escape' && session.drag) event.preventDefault();
          cancel();
        }
      },
      { capture: true, signal },
    );
    return session;
  };

  const canStart = (event: {
    target: EventTarget;
    currentTarget: HTMLElement;
  }) => {
    const target =
      event.target instanceof Element ? event.target : event.currentTarget;
    const handle = target.closest(HANDLE);
    const control = target.closest(INTERACTIVE);
    return requireHandle
      ? Boolean(handle && event.currentTarget.contains(handle))
      : !control || !event.currentTarget.contains(control);
  };

  const release = (
    session: ISession,
    event: PointerEvent | TouchEvent,
    position: IPoint,
  ) => {
    const el = scrollContainerRef.current;
    if (!session.drag || !el) {
      stop(false);
      return;
    }
    const inside = isGroup || !isOutside(position, el.getBoundingClientRect());
    if (inside) {
      session.point = position;
      updatePointer(session);
    }
    event.preventDefault();
    stop(inside, session.input === 'pointer');
  };

  const handlePointerDown = (
    from: number,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      event.pointerType === 'touch' ||
      !canStart(event)
    )
      return;
    const { pointerId } = event;
    const session = begin(from, event.currentTarget, 'pointer', point(event));
    const { signal } = session.controller;
    document.addEventListener(
      'pointermove',
      (move) => {
        if (move.pointerId !== pointerId) return;
        if (!isCurrent(session) || (move.buttons & 1) === 0) {
          stop(false);
          return;
        }
        session.point = point(move);
        if (!session.drag) {
          if (
            Math.hypot(
              move.clientX - session.origin.x,
              move.clientY - session.origin.y,
            ) < ACTIVATION_DISTANCE
          )
            return;
          activate(session);
        }
        move.preventDefault();
        updatePointer(session);
      },
      { capture: true, passive: false, signal },
    );
    document.addEventListener(
      'pointerup',
      (up) => {
        if (up.pointerId === pointerId && up.button === 0)
          release(session, up, point(up));
      },
      { capture: true, signal },
    );
    document.addEventListener(
      'pointercancel',
      (cancel) => {
        if (cancel.pointerId === pointerId) stop(false);
      },
      { capture: true, signal },
    );
  };

  const handleTouchStart = (
    from: number,
    event: ReactTouchEvent<HTMLElement>,
  ) => {
    const touch = event.changedTouches[0];
    if (!touch || event.touches.length !== 1 || !canStart(event)) return;
    const session = begin(from, event.currentTarget, 'touch', point(touch));
    const { signal } = session.controller;
    const touchOptions = { capture: true, passive: false, signal };
    const changedTouch = (change: TouchEvent) =>
      Array.from(change.changedTouches).find(
        ({ identifier }) => identifier === touch.identifier,
      );
    session.hold = setTimeout(() => activate(session), TOUCH_HOLD_MS);
    document.addEventListener(
      'touchstart',
      (start) => {
        if (start.touches.length > 1) stop(false);
      },
      touchOptions,
    );
    document.addEventListener(
      'touchmove',
      (move) => {
        const changed = changedTouch(move);
        if (!changed) return;
        if (!isCurrent(session) || !move.cancelable) {
          stop(false);
          return;
        }
        if (!session.drag) {
          if (
            Math.hypot(
              changed.clientX - session.origin.x,
              changed.clientY - session.origin.y,
            ) >= ACTIVATION_DISTANCE
          )
            stop(false);
          return;
        }
        move.preventDefault();
        session.point = point(changed);
        updatePointer(session);
      },
      touchOptions,
    );
    document.addEventListener(
      'touchend',
      (end) => {
        const changed = changedTouch(end);
        if (changed) release(session, end, point(changed));
      },
      touchOptions,
    );
    document.addEventListener('touchcancel', () => stop(false), touchOptions);
  };

  const handleKeyDown = (
    from: number,
    event: ReactKeyboardEvent<HTMLElement>,
  ) => {
    if (event.target !== event.currentTarget) return;
    const session = sessionRef.current;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) {
        if (session?.input === 'keyboard') {
          stop(true);
        } else if (!session) {
          activate(
            begin(from, event.currentTarget, 'keyboard', { x: 0, y: 0 }),
          );
        }
      }
      return;
    }

    const drag = session?.drag;
    const el = scrollContainerRef.current;
    if (session?.input !== 'keyboard' || !drag || !el) return;
    const back = horizontal ? 'ArrowLeft' : 'ArrowUp';
    const forward = horizontal ? 'ArrowRight' : 'ArrowDown';
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    const to = drag.to + (event.key === back ? -1 : 1);
    const row = drag.rows.find((candidate) => candidate.index === to);
    if (!row) return;
    const offset =
      to < from ? row.start - drag.source.start : row.end - drag.source.end;
    showMove(session, offset, to);
    const scroll = getScroll(el);
    const viewportSize = getViewportSize(el);
    setScroll(
      el,
      Math.min(row.start, Math.max(scroll, row.end - viewportSize)),
      drag.maxScroll,
    );
  };

  const transform = (offset: number) =>
    horizontal
      ? `translate3d(${offset}px, 0, 0)`
      : `translate3d(0, ${offset}px, 0)`;

  const getItemProps = (index: number) => {
    const props = {
      ref: setItemRef(index),
      style: { flexShrink: 0 } as CSSProperties,
    };
    if (projection) {
      const { from, to, offset, siblingOffset } = projection;
      if (index === from) {
        Object.assign(props.style, {
          position: 'relative',
          zIndex: DRAG_CLONE_Z_INDEX,
          transform: transform(offset),
          pointerEvents: 'none',
          userSelect: 'none',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)',
          borderRadius: 8,
        });
      } else if (
        (from < index && index <= to) ||
        (to <= index && index < from)
      ) {
        props.style.transform = transform(siblingOffset);
      }
      if (index !== from)
        props.style.transition = 'transform 150ms cubic-bezier(0.2, 0, 0, 1)';
    }
    if (!enabled || isItemDisabled?.(index)) return props;
    return {
      ...props,
      tabIndex: 0,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
        handlePointerDown(index, event),
      onTouchStartCapture: (event: ReactTouchEvent<HTMLElement>) =>
        handleTouchStart(index, event),
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) =>
        handleKeyDown(index, event),
      onBlur: () => {
        if (sessionRef.current?.input === 'keyboard') stop(false);
      },
    };
  };

  return {
    isDragging: projection !== null,
    draggingIndex: projection?.from ?? null,
    getItemProps,
  };
}
