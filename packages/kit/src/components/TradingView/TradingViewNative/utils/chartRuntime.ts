import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import {
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_DEFAULT_ZOOM_SCALE,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
} from '../chartConstants';
import { getTradingViewNativeDefaultInitialRightOffset } from '../config';

import {
  type ITradingViewNativeViewportPointRange,
  type ITradingViewNativeViewportRequest,
  clampTradingViewNativePanOffset,
  clampTradingViewNativeZoomScale,
  getTradingViewNativeCenterPointIndex,
  getTradingViewNativePanOffsetAfterDataUpdate,
  getTradingViewNativePanPosition,
  getTradingViewNativeViewportForPointRange,
  getTradingViewNativeViewportPointRange,
  getTradingViewNativeVisiblePointRange,
  getTradingViewNativeZoomedViewport,
} from './chartViewport';

import type { ITradingViewNativeInitialRightOffset } from '../types';

export interface ITradingViewNativeChartRuntimeViewport {
  initialRightOffset?: ITradingViewNativeInitialRightOffset;
  initialRightOffsetResolved?: true;
  offset: number;
  zoomScale: number;
}

export interface ITradingViewNativeChartRuntimeCrosshair {
  visible: boolean;
  x: number;
  y: number;
  // A pinned price is projected after the current frame's layout is resolved.
  price?: number;
}

/** Where a crosshair points in the data, so another chart can show it too. */
export interface ITradingViewNativeCrosshairPosition {
  /** Open time of the candle under the crosshair, in seconds. */
  time: number;
  /** Null while the crosshair is outside the price pane. */
  price: number | null;
}

export interface ITradingViewNativeChartRuntimeState {
  crosshair: ITradingViewNativeChartRuntimeCrosshair;
  viewport: ITradingViewNativeChartRuntimeViewport;
}

export type ITradingViewNativeChartRuntimeEvent =
  | {
      type: 'initialWidthMeasured';
      width: number;
    }
  | {
      appendedPointCount: number;
      chartWidth: number;
      pointCount: number;
      type: 'dataUpdated';
    }
  | {
      chartWidth: number;
      hideCrosshair?: boolean;
      offset: number;
      pointCount: number;
      type: 'panMoved';
      zoomScale?: number;
    }
  | {
      chartWidth: number;
      pointCount: number;
      pointRange: ITradingViewNativeViewportPointRange;
      type: 'viewportRequested';
    }
  | {
      anchorX: number;
      baseViewport?: ITradingViewNativeChartRuntimeViewport;
      chartWidth: number;
      hideCrosshair?: boolean;
      nextZoomScale: number;
      pointCount: number;
      type: 'zoomed';
    }
  | {
      chartWidth: number;
      height: number;
      pointCount: number;
      timeAxisHeight?: number;
      type: 'crosshairMoved';
      x: number;
      y: number;
    }
  | {
      type: 'crosshairHidden';
    };

function getHiddenCrosshair(
  crosshair: ITradingViewNativeChartRuntimeCrosshair,
): ITradingViewNativeChartRuntimeCrosshair {
  'worklet';

  return crosshair.visible ? { ...crosshair, visible: false } : crosshair;
}

export function createTradingViewNativeChartRuntimeState({
  initialRightOffset,
  initialZoomScale = TRADING_VIEW_NATIVE_DEFAULT_ZOOM_SCALE,
}: {
  initialRightOffset?: ITradingViewNativeInitialRightOffset;
  initialZoomScale?: number;
} = {}): ITradingViewNativeChartRuntimeState {
  'worklet';

  let normalizedInitialRightOffset:
    | ITradingViewNativeInitialRightOffset
    | undefined;
  if (initialRightOffset?.type === 'chartWidthPercentage') {
    const value = Number.isFinite(initialRightOffset.value)
      ? Math.min(Math.max(initialRightOffset.value, 0), 100)
      : 0;
    normalizedInitialRightOffset =
      value > 0 ? { ...initialRightOffset, value } : undefined;
  } else if (initialRightOffset?.type === 'pointCount') {
    const value = Number.isFinite(initialRightOffset.value)
      ? Math.max(Math.floor(initialRightOffset.value), 0)
      : 0;
    normalizedInitialRightOffset =
      value > 0 ? { ...initialRightOffset, value } : undefined;
  }
  return {
    crosshair: { visible: false, x: 0, y: 0 },
    viewport: {
      ...(normalizedInitialRightOffset
        ? { initialRightOffset: normalizedInitialRightOffset }
        : {}),
      ...(initialRightOffset ? { initialRightOffsetResolved: true } : {}),
      offset: 0,
      zoomScale: Number.isFinite(initialZoomScale)
        ? clampTradingViewNativeZoomScale(initialZoomScale)
        : TRADING_VIEW_NATIVE_DEFAULT_ZOOM_SCALE,
    },
  };
}

/**
 * `viewport` as a plot draws it that is `scale` times as wide: the same
 * candles in view, with the newest one as far from the end of the plot.
 */
export function scaleTradingViewNativeViewport(
  viewport: ITradingViewNativeChartRuntimeViewport,
  scale: number,
): ITradingViewNativeChartRuntimeViewport {
  const { initialRightOffset, offset, zoomScale } = viewport;
  return {
    ...viewport,
    initialRightOffset: initialRightOffset?.referenceWidth
      ? {
          ...initialRightOffset,
          referenceWidth: initialRightOffset.referenceWidth * scale,
        }
      : initialRightOffset,
    offset: offset * scale,
    zoomScale: zoomScale * scale,
  };
}

export function reduceTradingViewNativeChartRuntime(
  state: ITradingViewNativeChartRuntimeState,
  event: ITradingViewNativeChartRuntimeEvent,
): ITradingViewNativeChartRuntimeState {
  'worklet';

  switch (event.type) {
    case 'initialWidthMeasured': {
      if (
        state.viewport.initialRightOffsetResolved ||
        !Number.isFinite(event.width) ||
        event.width <= 0
      ) {
        return state;
      }
      return {
        crosshair: state.crosshair,
        viewport: {
          ...state.viewport,
          initialRightOffset: getTradingViewNativeDefaultInitialRightOffset(
            event.width,
          ),
          initialRightOffsetResolved: true,
        },
      };
    }
    case 'dataUpdated':
      return {
        crosshair: state.crosshair,
        viewport: {
          ...state.viewport,
          offset: getTradingViewNativePanOffsetAfterDataUpdate({
            appendedPointCount: event.appendedPointCount,
            chartWidth: event.chartWidth,
            currentOffset: state.viewport.offset,
            initialRightOffset: state.viewport.initialRightOffset,
            pointCount: event.pointCount,
            zoomScale: state.viewport.zoomScale,
          }),
        },
      };
    case 'panMoved': {
      const zoomScale = event.zoomScale ?? state.viewport.zoomScale;
      return {
        crosshair: event.hideCrosshair
          ? getHiddenCrosshair(state.crosshair)
          : state.crosshair,
        viewport: {
          ...state.viewport,
          offset: clampTradingViewNativePanOffset({
            chartWidth: event.chartWidth,
            initialRightOffset: state.viewport.initialRightOffset,
            offset: event.offset,
            pointCount: event.pointCount,
            zoomScale,
          }),
          zoomScale,
        },
      };
    }
    case 'viewportRequested': {
      const viewport = getTradingViewNativeViewportForPointRange({
        ...event.pointRange,
        chartWidth: event.chartWidth,
        currentZoomScale: state.viewport.zoomScale,
        initialRightOffset: state.viewport.initialRightOffset,
        pointCount: event.pointCount,
      });
      if (!viewport) {
        return {
          crosshair: state.crosshair,
          viewport: state.viewport,
        };
      }
      return {
        crosshair: getHiddenCrosshair(state.crosshair),
        viewport: { ...state.viewport, ...viewport },
      };
    }
    case 'zoomed': {
      const baseViewport = event.baseViewport ?? state.viewport;
      return {
        crosshair: event.hideCrosshair
          ? getHiddenCrosshair(state.crosshair)
          : state.crosshair,
        viewport: {
          ...state.viewport,
          ...getTradingViewNativeZoomedViewport({
            anchorX: event.anchorX,
            chartWidth: event.chartWidth,
            currentOffset: baseViewport.offset,
            currentZoomScale: baseViewport.zoomScale,
            initialRightOffset: state.viewport.initialRightOffset,
            nextZoomScale: event.nextZoomScale,
            pointCount: event.pointCount,
          }),
        },
      };
    }
    case 'crosshairMoved': {
      const priceAxisX = Math.max(
        TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING + event.chartWidth,
        0,
      );
      return {
        crosshair: {
          visible:
            event.pointCount > 0 &&
            Number.isFinite(event.x) &&
            Number.isFinite(event.y) &&
            event.x >= TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING &&
            event.x <= priceAxisX,
          x: event.x,
          y: Math.min(
            Math.max(event.y, 0),
            Math.max(
              event.height -
                (event.timeAxisHeight ?? TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT),
              0,
            ),
          ),
        },
        viewport: state.viewport,
      };
    }
    case 'crosshairHidden':
      return {
        crosshair: getHiddenCrosshair(state.crosshair),
        viewport: state.viewport,
      };
    default:
      event satisfies never;
      return state;
  }
}

export function getTradingViewNativeViewportRequestEvent({
  applied,
  chartWidth,
  points,
  request,
}: {
  applied: { chartWidth: number; requestId: number };
  chartWidth: number;
  points: IMarketTokenKLineDataPoint[];
  request: ITradingViewNativeViewportRequest;
}): ITradingViewNativeChartRuntimeEvent | undefined {
  const pointCount = points.length;
  const { insertedAfterAnchor, requestId } = request;
  if (
    chartWidth <= 0 ||
    !pointCount ||
    (requestId === applied.requestId &&
      (insertedAfterAnchor !== undefined || applied.chartWidth === chartWidth))
  )
    return undefined;
  if (insertedAfterAnchor !== undefined) {
    return {
      type: 'dataUpdated',
      appendedPointCount: insertedAfterAnchor,
      chartWidth,
      pointCount,
    };
  }
  const pointRange = getTradingViewNativeViewportPointRange({
    points,
    target: request.target,
  });
  return pointRange
    ? { type: 'viewportRequested', chartWidth, pointCount, pointRange }
    : undefined;
}

export function getTradingViewNativeChartRuntimeVisiblePointRange({
  chartWidth,
  pointCount,
  rightOverlayWidth,
  state,
}: {
  chartWidth: number;
  pointCount: number;
  rightOverlayWidth?: number;
  state: ITradingViewNativeChartRuntimeState;
}) {
  'worklet';

  const viewport = {
    chartWidth,
    initialRightOffset: state.viewport.initialRightOffset,
    offset: state.viewport.offset,
    pointCount,
    zoomScale: state.viewport.zoomScale,
  };
  return {
    ...getTradingViewNativeVisiblePointRange({
      ...viewport,
      rightOverlayWidth,
    }),
    centerIndex: getTradingViewNativeCenterPointIndex(viewport),
    followsLive: getTradingViewNativePanPosition(viewport).followsLive,
  };
}
