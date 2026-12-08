import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent, RefObject } from 'react';

import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';
import {
  getTradingViewNativePriceAtY,
  getTradingViewNativePriceY,
} from '../utils/chartLayout';

import type { IDrawingProjection } from '../drawings/model';
import type {
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeReferenceLineAction,
} from '../types';
import type { ITradingViewNativeReferenceLineHitRegion } from '../utils/chartComponentScene';

type ILinePointer = {
  target: HTMLCanvasElement;
  pointerId: number;
  hit: ITradingViewNativeReferenceLineHitRegion;
  projection: IDrawingProjection;
  startClientY: number;
  startClientX: number;
  price: number;
  moved: boolean;
};

export function containsPoint(
  rect: ITradingViewNativeReferenceLineHitRegion['rect'],
  x: number,
  y: number,
) {
  return (
    x >= rect.x &&
    x <= rect.x + rect.width &&
    y >= rect.y &&
    y <= rect.y + rect.height
  );
}

// Lines close together share their margins. A press there is the nearest
// line's, and no line's when two are as near.
function getNearestLine(
  regions: readonly ITradingViewNativeReferenceLineHitRegion[],
  x: number,
  y: number,
) {
  let nearest: ITradingViewNativeReferenceLineHitRegion | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let isTie = false;
  for (const region of regions) {
    if (region.isLine && containsPoint(region.rect, x, y)) {
      const distance = Math.abs(region.rect.y + region.rect.height / 2 - y);
      if (distance < nearestDistance) {
        nearest = region;
        nearestDistance = distance;
        isTie = false;
      } else if (distance === nearestDistance) {
        isTie = true;
      }
    }
  }
  return isTie ? undefined : nearest;
}

export function useReferenceLineInteraction({
  components,
  coveredRectsRef,
  enabled,
  hasCoverAt,
  hitRegionsRef,
  lineCoveredRectsRef,
  projectionRef,
  redrawRef,
  shiftMeasures = false,
  onAction,
}: {
  components: readonly ITradingViewNativeChartLeafComponent[];
  /** What the chart draws over the lines and labels, e.g. the candle summary. */
  coveredRectsRef?: RefObject<
    ITradingViewNativeReferenceLineHitRegion['rect'][]
  >;
  enabled: boolean;
  /** Whether what is drawn over the lines and labels is at a point, e.g. a drawing. */
  hasCoverAt?: (point: { x: number; y: number }) => boolean;
  hitRegionsRef: RefObject<ITradingViewNativeReferenceLineHitRegion[]>;
  /** What the chart draws over the lines and under their labels, e.g. a fill marker. */
  lineCoveredRectsRef?: RefObject<
    ITradingViewNativeReferenceLineHitRegion['rect'][]
  >;
  projectionRef: RefObject<IDrawingProjection | null>;
  redrawRef: RefObject<() => void>;
  /** A press with Shift measures, so it is no order's. */
  shiftMeasures?: boolean;
  onAction?: (action: ITradingViewNativeReferenceLineAction) => Promise<void>;
}) {
  const pointerRef = useRef<ILinePointer | null>(null);
  const submittedPricesRef = useRef(
    new Map<string, { originalPrice: number; price: number }>(),
  );
  const cancel = useCallback(() => {
    const pointer = pointerRef.current;
    if (!pointer) return;
    pointerRef.current = null;
    if (pointer.target.hasPointerCapture(pointer.pointerId)) {
      pointer.target.releasePointerCapture(pointer.pointerId);
    }
    redrawRef.current();
  }, [redrawRef]);
  useLayoutEffect(() => {
    for (const [id, submitted] of submittedPricesRef.current) {
      const component = components.find((item) => item.id === id);
      if (
        !enabled ||
        component?.type !== 'referenceLine' ||
        component.props.pending ||
        component.props.anchor.price !== submitted.originalPrice
      )
        submittedPricesRef.current.delete(id);
    }
    const pointer = pointerRef.current;
    if (
      pointer &&
      (!enabled ||
        !components.some(
          (component) =>
            component.id === pointer.hit.id &&
            component.type === 'referenceLine' &&
            component.props.interactive &&
            !component.props.pending &&
            (pointer.hit.action === 'drag'
              ? component.props.draggable
              : component.props.cancelable) &&
            component.props.anchor.price === pointer.hit.price,
        ))
    )
      cancel();
  }, [components, enabled, cancel]);
  useEffect(() => {
    if (!enabled) return;
    const submittedPrices = submittedPricesRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pointerRef.current) {
        event.preventDefault();
        cancel();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      submittedPrices.clear();
      cancel();
    };
  }, [enabled, cancel]);

  const getComponents = useCallback(() => {
    const pointer = pointerRef.current;
    const isDragging = pointer?.moved && pointer.hit.action === 'drag';
    if (!isDragging && submittedPricesRef.current.size === 0) return components;
    return components.map((component) => {
      if (component.type !== 'referenceLine') return component;
      const submitted = submittedPricesRef.current.get(component.id);
      const preview =
        submitted &&
        !component.props.pending &&
        component.props.anchor.price === submitted.originalPrice
          ? submitted
          : undefined;
      const price =
        isDragging && component.id === pointer.hit.id
          ? pointer.price
          : preview?.price;
      if (price === undefined) return component;
      return {
        ...component,
        props: {
          ...component.props,
          ...(preview ? { pending: 'priceChange' as const } : {}),
          anchor: { ...component.props.anchor, price },
        },
      };
    });
  }, [components]);

  const hitTest = useCallback(
    (event: PointerEvent<HTMLCanvasElement>) => {
      if (!enabled || !onAction || (shiftMeasures && event.shiftKey))
        return undefined;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const isCovered = (
        coveredRects?: ITradingViewNativeReferenceLineHitRegion['rect'][],
      ) => coveredRects?.some((covered) => containsPoint(covered, x, y));
      // A label that cannot be seen takes no press.
      if (isCovered(coveredRectsRef?.current)) return undefined;
      let hit = hitRegionsRef.current.findLast((region) =>
        containsPoint(region.rect, x, y),
      );
      if (hit?.isLine) {
        // Nor does a line under a legend row or a fill marker.
        if (isCovered(lineCoveredRectsRef?.current)) return undefined;
        hit = getNearestLine(hitRegionsRef.current, x, y);
      }
      // A disabled label still covers neighboring order lines underneath it.
      if (!hit || hit.disabled || hit.loadingColor !== undefined)
        return undefined;
      return hasCoverAt?.({ x, y }) ? undefined : hit;
    },
    [
      coveredRectsRef,
      enabled,
      hasCoverAt,
      onAction,
      hitRegionsRef,
      lineCoveredRectsRef,
      shiftMeasures,
    ],
  );
  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLCanvasElement>) => {
      if (pointerRef.current) return true;
      const hit = hitTest(event);
      const projection = projectionRef.current;
      const component = components.find((item) => item.id === hit?.id);
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        !hit ||
        !projection ||
        component?.type !== 'referenceLine' ||
        component.props.pending ||
        submittedPricesRef.current.has(component.id) ||
        !component.props.interactive ||
        component.props.anchor.price !== hit.price ||
        (hit.action === 'drag'
          ? !component.props.draggable
          : !component.props.cancelable)
      )
        return false;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      pointerRef.current = {
        target: event.currentTarget,
        pointerId: event.pointerId,
        hit,
        projection,
        startClientY: event.clientY,
        startClientX: event.clientX,
        price: hit.price,
        moved: false,
      };
      return true;
    },
    [components, hitTest, projectionRef],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLCanvasElement>) => {
      const pointer = pointerRef.current;
      if (!pointer) {
        const hit = hitTest(event);
        if (!hit) return false;
        event.currentTarget.style.cursor =
          hit.action === 'cancel' ? 'pointer' : 'ns-resize';
        return true;
      }
      if (pointer.pointerId !== event.pointerId) return true;
      event.preventDefault();
      if (
        Math.hypot(
          event.clientX - pointer.startClientX,
          event.clientY - pointer.startClientY,
        ) >= 3
      )
        pointer.moved = true;
      if (pointer.hit.action === 'drag' && pointer.moved) {
        const layout = pointer.projection.layout;
        const startY = getTradingViewNativePriceY(pointer.hit.price, layout);
        const y = Math.min(
          (layout.priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING) +
            layout.priceChartHeight,
          Math.max(
            layout.priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING,
            startY + event.clientY - pointer.startClientY,
          ),
        );
        const price = getTradingViewNativePriceAtY({ ...layout, y });
        if (price !== null && Number.isFinite(price) && price > 0)
          pointer.price = price;
        event.currentTarget.style.cursor = 'ns-resize';
        redrawRef.current();
      }
      return true;
    },
    [hitTest, redrawRef],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLCanvasElement>) => {
      const pointer = pointerRef.current;
      if (!pointer || pointer.pointerId !== event.pointerId) return false;
      const component = components.find((item) => item.id === pointer.hit.id);
      const canSubmit =
        enabled &&
        event.type === 'pointerup' &&
        component?.type === 'referenceLine' &&
        component.props.interactive &&
        !component.props.pending &&
        (pointer.hit.action === 'drag'
          ? component.props.draggable
          : component.props.cancelable) &&
        component.props.anchor.price === pointer.hit.price;
      if (!canSubmit || !onAction) {
        cancel();
        return true;
      }
      let action: ITradingViewNativeReferenceLineAction | undefined;
      if (
        pointer.hit.action === 'drag' &&
        pointer.moved &&
        pointer.price !== pointer.hit.price
      ) {
        action = {
          type: 'priceChange',
          id: pointer.hit.id,
          originalPrice: pointer.hit.price,
          price: pointer.price,
        };
      } else if (pointer.hit.action === 'cancel' && !pointer.moved) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          containsPoint(
            pointer.hit.rect,
            event.clientX - rect.left,
            event.clientY - rect.top,
          )
        )
          action = {
            type: 'cancel',
            id: pointer.hit.id,
            originalPrice: pointer.hit.price,
          };
      }
      const submitted =
        action?.type === 'priceChange'
          ? { originalPrice: action.originalPrice, price: action.price }
          : undefined;
      if (submitted) {
        // Bridge pointer release to the owner's first committed pending state.
        submittedPricesRef.current.set(pointer.hit.id, submitted);
      }
      cancel();
      if (action) {
        // The owner handles trading errors and restores the authoritative line list.
        void onAction(action)
          .catch(() => undefined)
          .finally(() => {
            if (
              submitted &&
              submittedPricesRef.current.get(pointer.hit.id) === submitted
            ) {
              submittedPricesRef.current.delete(pointer.hit.id);
              redrawRef.current();
            }
          });
      }
      return true;
    },
    [cancel, components, enabled, onAction, redrawRef],
  );

  const isInteracting = useCallback(() => pointerRef.current !== null, []);
  const getPriceRange = useCallback(() => {
    const pointer = pointerRef.current;
    return pointer?.hit.action === 'drag' ? pointer.projection.layout : null;
  }, []);

  return {
    getComponents,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    isInteracting,
    getPriceRange,
  };
}
