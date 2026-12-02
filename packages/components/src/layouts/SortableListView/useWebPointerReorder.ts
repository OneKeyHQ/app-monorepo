import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';

import { DRAG_CLONE_Z_INDEX } from '@onekeyhq/shared/src/consts/zIndexConsts';

const DRAG_ACTIVATION_DISTANCE_PX = 5;
const AUTOSCROLL_EDGE_PX = 40;
const AUTOSCROLL_MAX_SPEED_PX = 14;
const SIBLING_TRANSITION = 'transform 150ms cubic-bezier(0.2, 0, 0, 1)';

export const DRAG_HANDLE_DATA_ATTR = 'data-sortable-drag-handle';

type IAxis = 'vertical' | 'horizontal';

type IItemRect = {
  index: number;
  start: number;
  size: number;
  center: number;
};

type IActiveDragState = {
  sourceIndex: number;
  targetIndex: number;
  offset: number;
  itemSize: number;
};

type IDragSession = {
  pointerId: number;
  sourceIndex: number;
  startClientX: number;
  startClientY: number;
  currentClientX: number;
  currentClientY: number;
  startScrollOffset: number;
  active: boolean;
  targetIndex: number;
  itemSize: number;
  rects: IItemRect[];
  rafId: number;
};

export interface IUseWebPointerReorderOptions {
  axis: IAxis;
  itemCount: number;
  enabled?: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  isItemDisabled?: (index: number) => boolean;
  requireHandle?: boolean;
  onDragStart?: (sourceIndex: number) => void;
  onDragEnd?: (params: { from: number; to: number }) => void;
  onDragCancel?: () => void;
}

function getScrollOffset(el: HTMLElement | null, axis: IAxis): number {
  if (!el) return 0;
  return axis === 'horizontal' ? el.scrollLeft : el.scrollTop;
}

function setScrollOffset(el: HTMLElement | null, axis: IAxis, value: number) {
  if (!el) return;
  if (axis === 'horizontal') {
    el.scrollLeft = value;
  } else {
    el.scrollTop = value;
  }
}

export function useWebPointerReorder({
  axis,
  itemCount,
  enabled = true,
  scrollContainerRef,
  isItemDisabled,
  requireHandle = false,
  onDragStart,
  onDragEnd,
  onDragCancel,
}: IUseWebPointerReorderOptions) {
  const [dragState, setDragState] = useState<IActiveDragState | null>(null);
  const itemRefs = useRef<Map<number, HTMLElement>>(new Map());
  const sessionRef = useRef<IDragSession | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const callbacksRef = useRef({
    onDragStart,
    onDragEnd,
    onDragCancel,
    isItemDisabled,
    itemCount,
  });
  callbacksRef.current = {
    onDragStart,
    onDragEnd,
    onDragCancel,
    isItemDisabled,
    itemCount,
  };

  const setItemRef = useCallback(
    (index: number) => (node: HTMLElement | null) => {
      if (node) {
        itemRefs.current.set(index, node);
      } else {
        itemRefs.current.delete(index);
      }
    },
    [],
  );

  const stopSession = useCallback((commit: boolean) => {
    const session = sessionRef.current;
    sessionRef.current = null;
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;

    if (!session) return;
    if (session.rafId) {
      cancelAnimationFrame(session.rafId);
    }

    if (session.active) {
      // Suppress the synthetic click that fires immediately after pointerup.
      const suppressClick = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
      };
      // eslint-disable-next-line unicorn/prefer-global-this
      window.addEventListener('click', suppressClick, {
        capture: true,
        once: true,
      });
      setTimeout(() => {
        // eslint-disable-next-line unicorn/prefer-global-this
        window.removeEventListener('click', suppressClick, { capture: true });
      }, 0);

      setDragState(null);
      if (commit) {
        callbacksRef.current.onDragEnd?.({
          from: session.sourceIndex,
          to: session.targetIndex,
        });
      } else {
        callbacksRef.current.onDragCancel?.();
      }
    }
  }, []);

  useEffect(() => () => stopSession(false), [stopSession]);

  const measureRects = useCallback((): IItemRect[] => {
    const scrollEl = scrollContainerRef.current;
    const scrollOffset = getScrollOffset(scrollEl, axis);
    const rects: IItemRect[] = [];
    const count = callbacksRef.current.itemCount;
    for (let i = 0; i < count; i += 1) {
      const node = itemRefs.current.get(i);
      if (node) {
        const rect = node.getBoundingClientRect();
        const start =
          (axis === 'horizontal' ? rect.left : rect.top) + scrollOffset;
        const size = axis === 'horizontal' ? rect.width : rect.height;
        rects.push({ index: i, start, size, center: start + size / 2 });
      }
    }
    return rects;
  }, [axis, scrollContainerRef]);

  const computeDragPosition = useCallback(
    (session: IDragSession) => {
      const scrollEl = scrollContainerRef.current;
      const scrollDelta =
        getScrollOffset(scrollEl, axis) - session.startScrollOffset;
      const pointerDelta =
        axis === 'horizontal'
          ? session.currentClientX - session.startClientX
          : session.currentClientY - session.startClientY;
      const totalOffset = pointerDelta + scrollDelta;

      const sourceRect = session.rects.find(
        (r) => r.index === session.sourceIndex,
      );
      if (!sourceRect) return;

      const draggedCenter = sourceRect.center + totalOffset;
      let nextTarget = session.sourceIndex;

      if (totalOffset > 0) {
        for (const rect of session.rects) {
          if (rect.index > session.sourceIndex && draggedCenter > rect.center) {
            nextTarget = rect.index;
          }
        }
      } else if (totalOffset < 0) {
        for (let i = session.rects.length - 1; i >= 0; i -= 1) {
          const rect = session.rects[i];
          if (rect.index < session.sourceIndex && draggedCenter < rect.center) {
            nextTarget = rect.index;
          }
        }
      }

      session.targetIndex = nextTarget;
      setDragState({
        sourceIndex: session.sourceIndex,
        targetIndex: nextTarget,
        offset: totalOffset,
        itemSize: session.itemSize,
      });
    },
    [axis, scrollContainerRef],
  );

  const handlePointerDown = useCallback(
    (index: number, event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || !event.isPrimary || event.button !== 0) {
        return;
      }
      if (callbacksRef.current.isItemDisabled?.(index)) {
        return;
      }
      if (requireHandle) {
        const target = event.target as HTMLElement | null;
        if (!target?.closest(`[${DRAG_HANDLE_DATA_ATTR}="true"]`)) {
          return;
        }
      }

      stopSession(false);

      const session: IDragSession = {
        pointerId: event.pointerId,
        sourceIndex: index,
        startClientX: event.clientX,
        startClientY: event.clientY,
        currentClientX: event.clientX,
        currentClientY: event.clientY,
        startScrollOffset: getScrollOffset(scrollContainerRef.current, axis),
        active: false,
        targetIndex: index,
        itemSize: 0,
        rects: [],
        rafId: 0,
      };
      sessionRef.current = session;

      const tickAutoScroll = () => {
        const activeSession = sessionRef.current;
        if (!activeSession || !activeSession.active) return;

        const scrollEl = scrollContainerRef.current;
        if (scrollEl) {
          const rect = scrollEl.getBoundingClientRect();
          const pointerPos =
            axis === 'horizontal'
              ? activeSession.currentClientX
              : activeSession.currentClientY;
          const startEdge = axis === 'horizontal' ? rect.left : rect.top;
          const endEdge = axis === 'horizontal' ? rect.right : rect.bottom;
          const distStart = pointerPos - startEdge;
          const distEnd = endEdge - pointerPos;
          const currentScroll = getScrollOffset(scrollEl, axis);

          let delta = 0;
          if (distStart < AUTOSCROLL_EDGE_PX && distStart >= -20) {
            const ratio = Math.min(
              1,
              Math.max(0, 1 - distStart / AUTOSCROLL_EDGE_PX),
            );
            delta = -Math.ceil(ratio * AUTOSCROLL_MAX_SPEED_PX);
          } else if (distEnd < AUTOSCROLL_EDGE_PX && distEnd >= -20) {
            const ratio = Math.min(
              1,
              Math.max(0, 1 - distEnd / AUTOSCROLL_EDGE_PX),
            );
            delta = Math.ceil(ratio * AUTOSCROLL_MAX_SPEED_PX);
          }

          if (delta !== 0) {
            setScrollOffset(scrollEl, axis, currentScroll + delta);
            computeDragPosition(activeSession);
          }
        }

        activeSession.rafId = requestAnimationFrame(tickAutoScroll);
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        const activeSession = sessionRef.current;
        if (!activeSession || moveEvent.pointerId !== activeSession.pointerId) {
          return;
        }
        activeSession.currentClientX = moveEvent.clientX;
        activeSession.currentClientY = moveEvent.clientY;

        if (!activeSession.active) {
          const dx = moveEvent.clientX - activeSession.startClientX;
          const dy = moveEvent.clientY - activeSession.startClientY;
          if (Math.hypot(dx, dy) < DRAG_ACTIVATION_DISTANCE_PX) {
            return;
          }
          const rects = measureRects();
          const sourceRect = rects.find(
            (r) => r.index === activeSession.sourceIndex,
          );
          if (!sourceRect) {
            stopSession(false);
            return;
          }
          activeSession.active = true;
          activeSession.rects = rects;
          activeSession.itemSize = sourceRect.size;
          activeSession.startScrollOffset = getScrollOffset(
            scrollContainerRef.current,
            axis,
          );
          callbacksRef.current.onDragStart?.(activeSession.sourceIndex);
          activeSession.rafId = requestAnimationFrame(tickAutoScroll);
        }

        moveEvent.preventDefault();
        computeDragPosition(activeSession);
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        const activeSession = sessionRef.current;
        if (!activeSession || upEvent.pointerId !== activeSession.pointerId) {
          return;
        }
        stopSession(true);
      };

      const onPointerCancel = (cancelEvent: PointerEvent) => {
        const activeSession = sessionRef.current;
        if (
          !activeSession ||
          cancelEvent.pointerId !== activeSession.pointerId
        ) {
          return;
        }
        stopSession(false);
      };

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape') {
          stopSession(false);
        }
      };

      // eslint-disable-next-line unicorn/prefer-global-this
      window.addEventListener('pointermove', onPointerMove, { passive: false });
      // eslint-disable-next-line unicorn/prefer-global-this
      window.addEventListener('pointerup', onPointerUp);
      // eslint-disable-next-line unicorn/prefer-global-this
      window.addEventListener('pointercancel', onPointerCancel);
      // eslint-disable-next-line unicorn/prefer-global-this
      window.addEventListener('keydown', onKeyDown);

      cleanupListenersRef.current = () => {
        // eslint-disable-next-line unicorn/prefer-global-this
        window.removeEventListener('pointermove', onPointerMove);
        // eslint-disable-next-line unicorn/prefer-global-this
        window.removeEventListener('pointerup', onPointerUp);
        // eslint-disable-next-line unicorn/prefer-global-this
        window.removeEventListener('pointercancel', onPointerCancel);
        // eslint-disable-next-line unicorn/prefer-global-this
        window.removeEventListener('keydown', onKeyDown);
      };
    },
    [
      axis,
      computeDragPosition,
      enabled,
      measureRects,
      requireHandle,
      scrollContainerRef,
      stopSession,
    ],
  );

  const getItemStyle = useCallback(
    (index: number): CSSProperties => {
      if (!dragState) {
        return { flexShrink: 0 };
      }
      const { sourceIndex, targetIndex, offset, itemSize } = dragState;
      if (index === sourceIndex) {
        const transform =
          axis === 'horizontal'
            ? `translate3d(${offset}px, 0, 0)`
            : `translate3d(0, ${offset}px, 0)`;
        return {
          flexShrink: 0,
          position: 'relative',
          zIndex: DRAG_CLONE_Z_INDEX,
          transform,
          pointerEvents: 'none',
          userSelect: 'none',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)',
          borderRadius: 8,
        };
      }

      let shift = 0;
      if (
        sourceIndex < targetIndex &&
        index > sourceIndex &&
        index <= targetIndex
      ) {
        shift = -itemSize;
      } else if (
        sourceIndex > targetIndex &&
        index >= targetIndex &&
        index < sourceIndex
      ) {
        shift = itemSize;
      }

      let shiftTransform: string | undefined;
      if (shift !== 0) {
        shiftTransform =
          axis === 'horizontal'
            ? `translate3d(${shift}px, 0, 0)`
            : `translate3d(0, ${shift}px, 0)`;
      }

      return {
        flexShrink: 0,
        transform: shiftTransform,
        transition: SIBLING_TRANSITION,
        userSelect: 'none',
      };
    },
    [axis, dragState],
  );

  return {
    isDragging: dragState !== null,
    draggingIndex: dragState?.sourceIndex ?? null,
    setItemRef,
    handlePointerDown,
    getItemStyle,
  };
}
