import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, Ref } from 'react';

import { isEqual } from 'lodash';

import { Spinner, Stack, useTheme, useThemeName } from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getDateFormatTemplate } from '@onekeyhq/shared/src/utils/dateUtils';

import {
  TRADING_VIEW_NATIVE_AXIS_FONT_SIZE as AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING as CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_SWITCHING_INTERVAL_OPACITY as SWITCHING_INTERVAL_OPACITY,
  TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_BOTTOM_GAP,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_COLLAPSED_REACH,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_HEIGHT,
  TRADING_VIEW_NATIVE_DRAWING_TOGGLE_REACH,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
  TRADING_VIEW_NATIVE_WATERMARK_DARK_OPACITY as WATERMARK_DARK_OPACITY,
  TRADING_VIEW_NATIVE_WATERMARK_LIGHT_OPACITY as WATERMARK_LIGHT_OPACITY,
} from '../chartConstants';
import { estimateDrawingTextWidth } from '../drawings/labelLayout';
import { useDrawingCanvasText } from '../drawings/useDrawingCanvasText';
import { IndicatorPaneHandles } from '../indicatorPanes/IndicatorPaneHandles';
import { useIndicatorPanes } from '../indicatorPanes/useIndicatorPanes';
import { useTradingViewNativeChartSettled } from '../layouts/useTradingViewNativeChartSettled';
import {
  TradingViewNativeEdgeControlContext,
  TradingViewNativeMultiChartControlsContext,
} from '../multiChart/TradingViewNativeMultiChartPanelContext';
import { useMobileChartAxes } from '../useMobileChartAxes';
import { getTradingViewNativeChartComponentPriceAxisLabel } from '../utils/chartComponentTree';
import {
  type ITradingViewNativeSubIndicator,
  getTradingViewNativeIndicatorPriceAxisLabel,
} from '../utils/chartIndicators';
import {
  getTradingViewNativeChartWidth,
  getTradingViewNativePriceAxisLabel,
} from '../utils/chartLayout';
import { getTradingViewNativeVolumeAxisLabel } from '../utils/chartLegend';
import {
  getTradingViewNativeNavigationEvent,
  isTradingViewNativeNavigationHotZone,
  isTradingViewNativeNavigationResetAvailable,
} from '../utils/chartNavigation';
import {
  type ITradingViewNativeChartRuntimeState,
  createTradingViewNativeChartRuntimeState,
  getTradingViewNativeChartRuntimeVisiblePointRange,
  getTradingViewNativeViewportRequestEvent,
  reduceTradingViewNativeChartRuntime,
  scaleTradingViewNativeViewport,
} from '../utils/chartRuntime';
import { getTradingViewNativeDataUpdateMetadata } from '../utils/chartViewport';
import { getTradingViewNativeCompareAxisColumnLabel } from '../utils/compareScene';
import {
  TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH,
  TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RIBBON_WIDTH,
  getTradingViewNativeLiquidationMapAxisInset,
} from '../utils/liquidationMapScene';
import { getTradingViewNativeMainPriceRange } from '../utils/mainPriceRange';
import { getTradingViewNativeMainPriceAxisLayout } from '../utils/priceAxisScale';
import {
  isTradingViewNativeLogPriceScaleAvailable,
  panTradingViewNativePriceRange,
} from '../utils/priceScale';
import {
  applyTradingViewNativeSubIndicatorPriceScales,
  getTradingViewNativeSubIndicatorAutoPriceRange,
  getTradingViewNativeSubIndicatorPriceAxisLayouts,
} from '../utils/subIndicatorPriceScale';
import {
  getTradingViewNativeSubIndicatorAxisLabel,
  getTradingViewNativeSubIndicatorLegendPaneAtPoint,
  getTradingViewNativeSubIndicatorValueRange,
  getTradingViewNativeVisibleSubIndicatorPaneCount,
} from '../utils/subIndicatorRender';
import {
  getTradingViewNativeFollowedViewport,
  getTradingViewNativeSyncedViewport,
} from '../utils/syncedViewport';

import {
  type ITradingViewNativeCanvasPriceAxisLabels,
  fitTradingViewNativeCanvasCompareColumnWidths,
  getTradingViewNativeCanvasChartWidth,
  getTradingViewNativeCanvasCompareColumnWidths,
  getTradingViewNativeCanvasPriceAxisWidth,
  isTradingViewNativeCanvasMainPriceAxisPointer,
} from './chartCanvasLayout';
import {
  getChartCanvasFonts,
  getTradingViewNativeCanvasFont,
} from './chartCanvasRenderer';
import {
  getTradingViewNativePointerDragIntent,
  getTradingViewNativeTimeAxisPointerDragUpdate,
  shouldStartTradingViewNativeViewportPointerDrag,
} from './chartPointerInteraction';
import {
  TradingViewNativeWheelDeltaNormalizer,
  getTradingViewNativeWheelPanOffsetDelta,
  getTradingViewNativeWheelZoomAnchorX,
  getTradingViewNativeWheelZoomScale,
} from './chartWheel';
import {
  followTradingViewNativeHoveredCompareLegend,
  getTradingViewNativeCompareLegendRegionAtPoint,
} from './compareLegendHover';
import { ChartInspector } from './drawings/ChartInspector';
import { getDataWindowSnapshot } from './drawings/dataWindow';
import { DrawingToolbar } from './drawings/DrawingToolbar';
import { getDrawingTextMeasure } from './drawings/geometry';
import {
  isEditableKeyTarget,
  useChartDrawings,
} from './drawings/useChartDrawings';
import {
  drawTradingViewNativeCanvasChart,
  drawTradingViewNativeCanvasCompareAxis,
} from './drawTradingViewNativeCanvasChart';
import { getOwnerWindow } from './ownerWindow';
import { TradingViewNativeCompareLegendActions } from './TradingViewNativeCompareLegendActions';
import { TradingViewNativeMaximizeButton } from './TradingViewNativeMaximizeButton';
import { TradingViewNativeNavigationControls } from './TradingViewNativeNavigationControls';
import { TradingViewNativePriceScaleControls } from './TradingViewNativePriceScaleControls';
import { TradingViewNativeSubIndicatorPriceAxis } from './TradingViewNativeSubIndicatorPriceAxis';
import { useChartCrosshairSync } from './useChartCrosshairSync';
import { useChartPriceSelection } from './useChartPriceSelection';
import { useChartViewportSync } from './useChartViewportSync';
import { useOneKeyWatermarkImage } from './useOneKeyWatermarkImage';
import {
  containsPoint,
  useReferenceLineInteraction,
} from './useReferenceLineInteraction';
import { useTradingViewNativeCanvasRender } from './useTradingViewNativeCanvasRender';
import {
  createTradingViewNativeWebPriceScaleModel,
  useTradingViewNativePriceScale,
} from './useTradingViewNativePriceScale';

import type { IDrawingProjection } from './drawings/model';
import type { ITradingViewNativeWebPriceScaleModel } from './useTradingViewNativePriceScale';
import type { ITradingViewNativeCompareLegendAction } from '../compare/types';
import type { ITradingViewNativeDividerPointerListener } from '../multiChart/TradingViewNativeMultiChartPanelContext';
import type { ITradingViewNativeChartProps } from '../TradingViewNativeChart.types';
import type { ITradingViewNativeLiquidationMapHover } from '../types';
import type { ITradingViewNativeReferenceLineHitRegion } from '../utils/chartComponentScene';
import type { ITradingViewNativeNavigationAction } from '../utils/chartNavigation';
import type { ITradingViewNativePriceRange } from '../utils/chartViewport';
import type { ITradingViewNativeCompareLegendHitRegion } from '../utils/compareScene';
import type { ITradingViewNativeSubIndicatorLegendHitRegion } from '../utils/subIndicatorRender';

interface IPointerPanDragState {
  inspectingCandle?: boolean;
  priceRange: ITradingViewNativePriceRange | null;
  isPricePanActive: boolean;
  priceChartHeight: number;
  pricePanStartTranslationY: number;
  pricePanLastTranslationY: number;
  currentClientX: number;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startOffset: number;
  subIndicatorSettingsTarget: {
    indicator: ITradingViewNativeSubIndicator;
    instanceId: string;
  } | null;
  zoomScale: number;
}

interface ITimeAxisPointerDragState {
  chartWidth: number;
  currentX: number;
  isActive: boolean;
  pointerId: number;
  startOffset: number;
  startX: number;
  startY: number;
  startZoomScale: number;
}

export const TradingViewNativeChart = memo(
  ({
    locale,
    drawingStorageKey,
    indicatorPanesStorageKey,
    indicatorPanesCache,
    loadDrawingHistory,
    restoreDrawingColor,
    enableDrawings: drawingsEnabled = false,
    drawingToolsCollapse,
    enableNavigationControls = true,
    candleIntervalSeconds,
    candleTimeMode,
    chartComponents,
    compareMainSeriesLabel,
    compareSeries,
    compareSymbols,
    onCompareLegendAction,
    onReferenceLineAction,
    onLiquidationMapHover,
    onPriceRangeDrawn,
    onPriceSelect,
    priceSelectionLabel,
    onInteractionChange,
    chartSettings,
    chartType,
    extendTimeAxisBorderToCanvasEdge = false,
    hasVolume,
    indicatorSeries,
    initialRightOffset,
    defaultPriceRangeScale,
    initialZoomScale,
    isLoading = false,
    isMobileLayout = false,
    isSwitchingInterval,
    priceAxisFontSize = AXIS_FONT_SIZE,
    priceAxisTickCount,
    marketDetailLayout = false,
    holdToInspect = marketDetailLayout,
    compactPriceLabels,
    prioritizePageScroll = false,
    showLegend = true,
    showPriceLegend = true,
    timeAxisFontSize = AXIS_FONT_SIZE,
    timeAxisHeight = TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
    timeAxisBorderWidth,
    currentPriceLabel,
    priceAxisDecimalPlaces,
    priceDecimalPlaces,
    onChartWidthChange,
    onSubIndicatorSettingsPress,
    onViewportRequestApplied,
    onVisiblePointRangeChange,
    candleLabels,
    points,
    lastTradedPrice,
    zeroVolumeIsMissing,
    subIndicatorPanes: inputSubIndicatorPanes = [],
    testID,
    viewportRequest,
  }: ITradingViewNativeChartProps) => {
    const dateFormatTemplate = getDateFormatTemplate(locale);
    const [measuredChartHeight, setMeasuredChartHeight] = useState(0);
    const indicatorPanes = useIndicatorPanes(
      inputSubIndicatorPanes,
      indicatorPanesStorageKey ?? drawingStorageKey,
      measuredChartHeight,
      indicatorPanesCache,
    );
    const { panes: subIndicatorPanes } = indicatorPanes;
    const subIndicatorWheelHandlers = useMemo(
      () =>
        new Map<
          ITradingViewNativeWebPriceScaleModel,
          (deltaY: number) => void
        >(),
      [],
    );
    const previousSubIndicatorPriceScalesRef = useRef<
      Partial<Record<string, ITradingViewNativeWebPriceScaleModel>>
    >({});
    const subIndicatorPriceScales = useMemo<
      Partial<Record<string, ITradingViewNativeWebPriceScaleModel>>
    >(
      () =>
        Object.fromEntries(
          subIndicatorPanes.map((pane) => [
            pane.instanceId,
            previousSubIndicatorPriceScalesRef.current[pane.instanceId] ??
              createTradingViewNativeWebPriceScaleModel(),
          ]),
        ),
      [subIndicatorPanes],
    );
    useLayoutEffect(() => {
      previousSubIndicatorPriceScalesRef.current = subIndicatorPriceScales;
    }, [subIndicatorPriceScales]);
    const mobileAxes = useMobileChartAxes();
    const timeAxisAboveIndicators = mobileAxes;
    const fonts = getChartCanvasFonts(mobileAxes);
    const priceAxisFont = getTradingViewNativeCanvasFont(
      'priceAxis',
      priceAxisFontSize,
      undefined,
      fonts,
    );
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const compareAxisCanvasRef = useRef<HTMLCanvasElement>(null);
    const [compareAxisWidth, setCompareAxisWidth] = useState(0);
    const stripCanvasRef = useRef<HTMLCanvasElement>(null);
    // A liquidation map rail on the left stands before the plot, which starts
    // at its inner edge. Also without data, so the candles stay in place.
    const stripWidth = chartComponents.some(
      ({ type, props }) =>
        type === 'liquidationMap' &&
        props.layout === 'rail' &&
        props.side === 'left',
    )
      ? TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH
      : 0;
    // Beside it the plot shows the same candles in the width that is left. The
    // viewport stays as without a rail, so there is nothing to undo when one is
    // switched off: only what is drawn, or comes from the pointer, is scaled.
    const getPlotScale = useCallback(
      (chartWidth: number) =>
        chartWidth > stripWidth ? 1 - stripWidth / chartWidth : 1,
      [stripWidth],
    );
    const containerRef = useRef<HTMLDivElement>(null);
    const drawingRootRef = useRef<HTMLDivElement>(null);
    // In a split view the grid shows the selected chart's drawing tools at the
    // left of all charts, outside this chart's root.
    const controlsSlot = useContext(TradingViewNativeMultiChartControlsContext);
    const sharedDrawingTools = controlsSlot?.drawingTools;
    const edgeControlRef = useContext(TradingViewNativeEdgeControlContext);
    // In a split view: the chart's panel can fill the grid.
    const maximize = controlsSlot?.maximize;
    // Whether each of the last two presses in the chart was on the plot
    // itself, not on a drawing, an order line, a pane's legend or a control.
    // A double click maximizes the panel only when both of its presses were:
    // the first one can place a drawing and leave the cursor tool armed.
    const plotPressesRef = useRef<[boolean, boolean]>([false, false]);
    const drawingToolsRef = useRef<HTMLDivElement>(null);
    const getDrawingToolsCollapseGain = sharedDrawingTools?.getCollapseGain;
    // Where the plot's reference width starts: the chart's root, which holds a
    // single chart's tools, and in a split view also the width that
    // collapsing the tools column would give the chart. Revealing candles
    // then never rescales the plot.
    const getReferenceLeft = useCallback(
      (fallbackLeft: number) => {
        const root = drawingRootRef.current;
        if (!root) return fallbackLeft;
        const rect = root.getBoundingClientRect();
        return rect.left - (getDrawingToolsCollapseGain?.() ?? 0);
      },
      [getDrawingToolsCollapseGain],
    );
    const drawingProjectionRef = useRef<IDrawingProjection | null>(null);
    const drawingText = useDrawingCanvasText();
    const drawingRedrawRef = useRef<() => void>(() => undefined);
    // Redraws for what the other charts of a split view share.
    const syncRedrawRef = useRef<() => void>(() => undefined);
    const { getSyncedCrosshair, publishCrosshair } =
      useChartCrosshairSync(syncRedrawRef);
    const {
      getFollowedTimeRange,
      getFollowedViewport,
      leadViewport,
      publishViewport,
    } = useChartViewportSync(syncRedrawRef);
    const priceSelectionLeaveRef = useRef<() => void>(() => undefined);
    const referenceLineHitRegionsRef = useRef<
      ITradingViewNativeReferenceLineHitRegion[]
    >([]);
    // Every order or position line drawn, its labels and cancel buttons, also
    // those that take no press, e.g. a position's PnL label.
    const referenceLineRectsRef = useRef<
      ITradingViewNativeReferenceLineHitRegion['rect'][]
    >([]);
    const [cancelLoadingRegions, setCancelLoadingRegions] = useState<
      ITradingViewNativeReferenceLineHitRegion[]
    >([]);
    const overlayRectsRef = useRef<
      ITradingViewNativeReferenceLineHitRegion['rect'][]
    >([]);
    const referenceLineCoverRectsRef = useRef<
      ITradingViewNativeReferenceLineHitRegion['rect'][]
    >([]);
    // Labels' text as the canvas paints it, for presses on drawings.
    const measureDrawingText = useCallback(
      (text: string, size: number) => {
        const context = canvasRef.current?.getContext('2d');
        return context
          ? getDrawingTextMeasure(context, fonts.text)(text, size)
          : estimateDrawingTextWidth(text, size);
      },
      [fonts],
    );
    const drawingController = useChartDrawings({
      enabled: drawingsEnabled,
      measureText: measureDrawingText,
      projectionRef: drawingProjectionRef,
      redrawRef: drawingRedrawRef,
      storageKey: drawingStorageKey,
      loadHistory: loadDrawingHistory,
      restoreColor: restoreDrawingColor,
      historyContext: { points, interval: candleIntervalSeconds },
      rootRef: drawingRootRef,
      toolsRef: drawingToolsRef,
      // Only the chart whose tools are on screen takes drawing shortcuts, so
      // none arms a tool out of sight in another chart of a split view.
      takesKeys: !sharedDrawingTools || sharedDrawingTools.container !== null,
    });
    const {
      draw: drawDrawings,
      getRenderState: getDrawingRenderState,
      updateData,
    } = drawingController;
    // The saved panes and drawings are read after the first frames, which
    // draw the default panes and no drawing: the chart is settled once its
    // candles show with both.
    useTradingViewNativeChartSettled(
      !isLoading &&
        (points.length === 0 ||
          (indicatorPanes.ready &&
            (!drawingsEnabled || drawingController.state.ready))),
    );
    const referenceLineInteraction = useReferenceLineInteraction({
      components: chartComponents,
      coveredRectsRef: overlayRectsRef,
      enabled: Boolean(onReferenceLineAction) && !isSwitchingInterval,
      // Drawings are drawn over the lines and their labels.
      hasCoverAt: drawingController.hasDrawingAt,
      hitRegionsRef: referenceLineHitRegionsRef,
      lineCoveredRectsRef: referenceLineCoverRectsRef,
      projectionRef: drawingProjectionRef,
      redrawRef: drawingRedrawRef,
      shiftMeasures: drawingsEnabled,
      onAction: onReferenceLineAction,
    });
    const {
      getComponents: getInteractiveChartComponents,
      getPriceRange: getReferenceLinePriceRange,
      isInteracting: isReferenceLineInteracting,
    } = referenceLineInteraction;
    const runtimeStateRef = useRef<ITradingViewNativeChartRuntimeState>(
      createTradingViewNativeChartRuntimeState({
        initialRightOffset,
        initialZoomScale,
      }),
    );
    // Ribbons cover the end of the plot, and so does a rail without a price
    // axis to stand on: the price button stands beside them.
    const coveredPlotEnd = useMemo(() => {
      for (const { type, props } of chartComponents) {
        if (
          type === 'liquidationMap' &&
          props.side !== 'left' &&
          props.groups.some((group) => group.buckets.length > 0)
        ) {
          if (props.layout === 'ribbons')
            return TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RIBBON_WIDTH;
          if (props.layout === 'rail' && !chartSettings.options.yAxis)
            return TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH;
        }
      }
      return 0;
    }, [chartComponents, chartSettings.options.yAxis]);
    const priceSelection = useChartPriceSelection({
      canvasRef,
      enabled:
        !isSwitchingInterval &&
        drawingController.state.tool === 'cursor' &&
        !drawingController.state.drag &&
        !drawingController.state.draft,
      label: priceSelectionLabel,
      onSelect: onPriceSelect,
      pointerLeaveRef: priceSelectionLeaveRef,
      projectionRef: drawingProjectionRef,
      rightInset: coveredPlotEnd,
      scopeKey: drawingStorageKey,
    });
    const {
      hide: hidePriceSelection,
      updateControl: updatePriceSelectionControl,
    } = priceSelection;
    const drawingInteraction =
      drawingsEnabled &&
      (drawingController.state.tool !== 'cursor' ||
        Boolean(drawingController.state.drag || drawingController.state.draft));
    const activePointerIdsRef = useRef(new Set<number>());
    const [pointerInteraction, setPointerInteraction] = useState(false);
    const trackPointerInteraction = Boolean(onInteractionChange);
    // Maximizing a split-view panel also waits for the pressed pointers, so a
    // gesture under way, e.g. on an order's cancel control, ends on the
    // geometry it started with.
    const tracksPointers = trackPointerInteraction || Boolean(maximize);
    const startPointerInteraction = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        activePointerIdsRef.current.add(event.pointerId);
        if (trackPointerInteraction) setPointerInteraction(true);
      },
      [trackPointerInteraction],
    );
    const finishPointerInteraction = useCallback(
      ({ pointerId }: { pointerId: number }) => {
        if (activePointerIdsRef.current.delete(pointerId)) {
          setPointerInteraction(activePointerIdsRef.current.size > 0);
        }
      },
      [],
    );
    useEffect(() => {
      const reset = () => {
        activePointerIdsRef.current.clear();
        setPointerInteraction(false);
      };
      if (!tracksPointers) {
        reset();
        return;
      }
      // A drag can end outside the chart when pointer capture is unavailable.
      const owner = getOwnerWindow(containerRef.current);
      owner.addEventListener('pointerup', finishPointerInteraction, true);
      owner.addEventListener('pointercancel', finishPointerInteraction, true);
      owner.addEventListener('blur', reset);
      return () => {
        owner.removeEventListener('pointerup', finishPointerInteraction, true);
        owner.removeEventListener(
          'pointercancel',
          finishPointerInteraction,
          true,
        );
        owner.removeEventListener('blur', reset);
      };
    }, [finishPointerInteraction, tracksPointers]);
    // An order line gesture also holds off for its whole life, e.g. after a
    // preset change has let the pressed pointers go.
    const toggleMaximize = useCallback(() => {
      if (activePointerIdsRef.current.size > 0 || isReferenceLineInteracting())
        return;
      maximize?.toggle();
    }, [isReferenceLineInteracting, maximize]);
    useEffect(() => {
      onInteractionChange?.(drawingInteraction || pointerInteraction);
    }, [drawingInteraction, onInteractionChange, pointerInteraction]);
    useEffect(() => () => onInteractionChange?.(false), [onInteractionChange]);
    const priceChartHeightRef = useRef(0);
    const pointerPanDragStateRef = useRef<IPointerPanDragState | null>(null);
    const timeAxisPointerDragStateRef =
      useRef<ITimeAxisPointerDragState | null>(null);
    const subIndicatorLegendHitRegionsRef = useRef<
      ITradingViewNativeSubIndicatorLegendHitRegion[]
    >([]);
    const compareLegendHitRegionsRef = useRef<
      ITradingViewNativeCompareLegendHitRegion[]
    >([]);
    const [hoveredCompareLegend, setHoveredCompareLegend] =
      useState<ITradingViewNativeCompareLegendHitRegion | null>(null);
    // Where the pointer last moved on the canvas, for the hovered legend row.
    const compareLegendPointerRef = useRef<{ x: number; y: number } | null>(
      null,
    );
    const priceScaleModelRef = useRef(
      createTradingViewNativeWebPriceScaleModel(defaultPriceRangeScale),
    );
    const wheelDeltaNormalizerRef = useRef(
      new TradingViewNativeWheelDeltaNormalizer(),
    );
    const appliedViewportRequestRef = useRef({
      chartWidth: 0,
      requestId: 0,
    });
    const watermarkImage = useOneKeyWatermarkImage();
    const [measuredChartWidth, setMeasuredChartWidth] = useState(0);
    const plotWidth = measuredChartWidth - stripWidth;
    const [measuredPriceAxisWidth, setMeasuredPriceAxisWidth] = useState(0);
    const [measuredMainChartBottomInset, setMeasuredMainChartBottomInset] =
      useState(timeAxisHeight);
    // The grid's tools column runs past this chart's panes, down to the time
    // axis of the bottom panels.
    const toolbarBottomInset = sharedDrawingTools
      ? timeAxisHeight
      : measuredMainChartBottomInset;
    const isToggleOver =
      drawingsEnabled && (sharedDrawingTools?.isToggleOver ?? true);
    // Unset where the toolbar keeps the state itself.
    const isToolbarCollapsed = (sharedDrawingTools ?? drawingToolsCollapse)
      ?.isCollapsed;
    const timeAxisBottomInset = timeAxisAboveIndicators
      ? Math.max(0, measuredMainChartBottomInset - timeAxisHeight)
      : 0;
    const navigationBottomInset = timeAxisBottomInset + timeAxisHeight;
    const [webFontMeasureVersion, setWebFontMeasureVersion] = useState(0);
    const [viewportState, setViewportState] = useState(
      () => runtimeStateRef.current.viewport,
    );
    const panOffset = viewportState.offset;
    const zoomScale = viewportState.zoomScale;
    const pointCount = points.length;
    const subIndicatorPriceAxisLayouts = useMemo(
      () =>
        getTradingViewNativeSubIndicatorPriceAxisLayouts({
          height: measuredChartHeight,
          timeAxisAboveIndicators,
          panes: subIndicatorPanes,
          timeAxisHeight,
        }),
      [
        measuredChartHeight,
        subIndicatorPanes,
        timeAxisAboveIndicators,
        timeAxisHeight,
      ],
    );
    const visibleSubIndicatorPaneCount = useMemo(
      () => getTradingViewNativeVisibleSubIndicatorPaneCount(subIndicatorPanes),
      [subIndicatorPanes],
    );
    const autoPriceRange = useMemo(
      () =>
        getTradingViewNativeMainPriceRange({
          chartType,
          endIndex: pointCount,
          indicatorSeries,
          points,
          startIndex: 0,
        }),
      [chartType, indicatorSeries, pointCount, points],
    );
    // Symbols on the same % scale turn the axis into percent, which TradingView
    // keeps linear, so there is no log scale meanwhile.
    const isPercentScale = Boolean(
      compareSeries?.some(
        (series) => series.mode === 'percent' && !series.hidden,
      ),
    );
    const isLogScaleAvailable =
      !isPercentScale &&
      isTradingViewNativeLogPriceScaleAvailable(autoPriceRange);
    // Ticks, the crosshair, and the latest close all fit the axis display precision.
    const axisLabelDecimalPlaces = priceAxisDecimalPlaces ?? priceDecimalPlaces;
    const priceAxisLabels = useMemo<ITradingViewNativeCanvasPriceAxisLabels>(
      () => ({
        autoPriceRange,
        extraWidth:
          getTradingViewNativeLiquidationMapAxisInset(chartComponents),
        stripWidth,
        priceAxisFont,
        priceDecimalPlaces: axisLabelDecimalPlaces,
        subIndicatorPanes,
        subIndicatorPriceScales,
        chartComponentPrice: getTradingViewNativeChartComponentPriceAxisLabel(
          chartComponents,
          priceDecimalPlaces,
        ),
        compareColumns: (compareSeries ?? [])
          .filter((series) => series.mode === 'priceScale' && !series.hidden)
          .map(getTradingViewNativeCompareAxisColumnLabel),
        currentPrice: chartSettings.options.latestPrice
          ? currentPriceLabel
          : '',
        widestIndicatorPrice:
          getTradingViewNativeIndicatorPriceAxisLabel(indicatorSeries),
        widestPercent: isPercentScale ? '+888.88%' : '',
        widestPrice: getTradingViewNativePriceAxisLabel(
          points,
          axisLabelDecimalPlaces,
        ),
        widestSubIndicator:
          getTradingViewNativeSubIndicatorAxisLabel(subIndicatorPanes),
        widestVolume: hasVolume
          ? getTradingViewNativeVolumeAxisLabel(points)
          : '',
        yAxisVisible: chartSettings.options.yAxis,
      }),
      [
        autoPriceRange,
        chartComponents,
        compareSeries,
        isPercentScale,
        chartSettings.options.latestPrice,
        chartSettings.options.yAxis,
        currentPriceLabel,
        priceAxisFont,
        axisLabelDecimalPlaces,
        priceDecimalPlaces,
        hasVolume,
        indicatorSeries,
        points,
        stripWidth,
        subIndicatorPanes,
        subIndicatorPriceScales,
      ],
    );
    const previousLatestTimestampRef = useRef<number | undefined>(
      points[pointCount - 1]?.t,
    );
    const theme = useTheme();
    const themeName = useThemeName();
    const background = chartSettings.background.colors[0];
    const grid = chartSettings.grid.horizontalColor;
    const timeAxisBorder =
      timeAxisAboveIndicators || timeAxisBorderWidth !== undefined
        ? theme.border.val
        : undefined;
    const axisText = theme.textSubdued.val;
    const badgeBackground = theme.bgStrong.val;
    const dexBackground = theme.bgInfo.val;
    const dexText = theme.textInfo.val;
    const line = theme.text.val;
    const watermarkOpacity =
      themeName === 'dark' ? WATERMARK_DARK_OPACITY : WATERMARK_LIGHT_OPACITY;

    useEffect(() => {
      onChartWidthChange?.(measuredChartWidth);
    }, [measuredChartWidth, onChartWidthChange]);

    useEffect(() => {
      // A window of the page loads the fonts for what it shows itself.
      const fontSet = getOwnerWindow(canvasRef.current).document.fonts;
      if (!fontSet) {
        return undefined;
      }

      let isActive = true;
      const refreshMeasurement = () => {
        if (isActive) {
          setWebFontMeasureVersion((currentVersion) => currentVersion + 1);
        }
      };

      void fontSet
        .load(priceAxisFont, '0123456789')
        .then(refreshMeasurement, refreshMeasurement);
      fontSet.addEventListener?.('loadingdone', refreshMeasurement);

      return () => {
        isActive = false;
        fontSet.removeEventListener?.('loadingdone', refreshMeasurement);
      };
    }, [priceAxisFont]);

    // The liquidation map range last reported, in viewport coordinates.
    const liquidationMapHoverRef =
      useRef<ITradingViewNativeLiquidationMapHover | null>(null);
    // The pointer over the canvas, the price axis included: a liquidation
    // map can sit on the axis, where the crosshair does not go.
    const liquidationMapPointerRef = useRef<{ x: number; y: number } | null>(
      null,
    );
    const hasLiquidationMap = useMemo(
      () =>
        chartComponents.some(
          ({ type, props }) =>
            type === 'liquidationMap' &&
            (!props.emptyNote || props.groups.length > 0),
        ),
      [chartComponents],
    );
    const onLiquidationMapHoverRef = useRef(onLiquidationMapHover);
    useEffect(() => {
      onLiquidationMapHoverRef.current = onLiquidationMapHover;
    }, [onLiquidationMapHover]);
    useEffect(
      () => () => {
        // A card must not outlive the chart it describes.
        if (liquidationMapHoverRef.current) {
          liquidationMapHoverRef.current = null;
          onLiquidationMapHoverRef.current?.(null);
        }
      },
      [],
    );

    const drawChart = useCallback(
      (nextRuntimeState: ITradingViewNativeChartRuntimeState) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          return;
        }
        const scaledSubIndicatorPanes =
          applyTradingViewNativeSubIndicatorPriceScales(
            subIndicatorPanes,
            subIndicatorPriceScales,
          );
        const priceAxisWidth = getTradingViewNativeCanvasPriceAxisWidth(
          canvas,
          priceAxisLabels,
          priceScaleModelRef.current,
          priceAxisFontSize,
        );
        // Include the toolbar width so revealing candles does not rescale the plot.
        const canvasRect = canvas.getBoundingClientRect();
        const chartLeft = getReferenceLeft(canvasRect.left);
        const autoScalePointRange =
          getTradingViewNativeChartRuntimeVisiblePointRange({
            chartWidth: getTradingViewNativeChartWidth(
              canvasRect.right - chartLeft,
              priceAxisWidth,
            ),
            rightOverlayWidth:
              (compactPriceLabels ?? marketDetailLayout) ? priceAxisWidth : 0,
            pointCount: points.length,
            state: nextRuntimeState,
          });
        for (const pane of subIndicatorPanes) {
          const model = subIndicatorPriceScales[pane.instanceId];
          if (model) {
            const range = getTradingViewNativeSubIndicatorValueRange({
              pane,
              ...autoScalePointRange,
            });
            model.autoPriceRange = range
              ? { minPrice: range.minValue, maxPrice: range.maxValue }
              : null;
          }
        }
        const referenceLinePriceRange = getReferenceLinePriceRange();
        const compareColumnWidths =
          fitTradingViewNativeCanvasCompareColumnWidths(
            getTradingViewNativeCanvasCompareColumnWidths(
              canvas,
              priceAxisLabels,
              priceAxisFontSize,
            ),
            // The width the plot and the columns split, as laid out now.
            canvasRect.width +
              (compareAxisCanvasRef.current?.getBoundingClientRect().width ??
                0) -
              priceAxisWidth,
          );
        const nextCompareAxisWidth = compareColumnWidths.reduce(
          (total, columnWidth) => total + columnWidth,
          0,
        );
        setCompareAxisWidth((current) =>
          current === nextCompareAxisWidth ? current : nextCompareAxisWidth,
        );
        const toggleBottom =
          canvas.clientHeight -
          toolbarBottomInset -
          TRADING_VIEW_NATIVE_DRAWING_TOGGLE_BOTTOM_GAP;
        const nextChartWidth = getTradingViewNativeChartWidth(
          canvasRect.width + stripWidth,
          priceAxisWidth,
        );
        const scene = drawTradingViewNativeCanvasChart({
          fonts,
          dateFormatTemplate,
          autoScalePointRange,
          candleIntervalSeconds,
          candleTimeMode,
          canvas,
          chartComponents: getInteractiveChartComponents(),
          chartDrawings: drawingsEnabled
            ? getDrawingRenderState().drawings
            : undefined,
          chartSettings,
          chartType,
          comparePriceAxisWidths: compareColumnWidths,
          compareSeries,
          colors: {
            axisText,
            badgeBackground,
            dexBackground,
            dexText,
            background,
            down: chartSettings.candles.body.downColor,
            grid,
            line,
            timeAxisBorder,
            up: chartSettings.candles.body.upColor,
          },
          timeAxisAboveIndicators,
          extendTimeAxisBorderToCanvasEdge,
          hasVolume,
          candleLabels,
          zeroVolumeIsMissing,
          currentPriceLabel,
          priceAxisDecimalPlaces,
          priceDecimalPlaces,
          indicatorSeries,
          isMobileLayout,
          lastTradedPrice,
          liquidationMapPointer: liquidationMapPointerRef.current
            ? {
                ...liquidationMapPointerRef.current,
                activeComponentId: liquidationMapHoverRef.current?.componentId,
              }
            : null,
          cornerControl: isToggleOver
            ? {
                top: toggleBottom - TRADING_VIEW_NATIVE_DRAWING_TOGGLE_HEIGHT,
                bottom: toggleBottom,
                right:
                  ((isToolbarCollapsed ??
                  drawingToolsRef.current?.offsetWidth === 0)
                    ? TRADING_VIEW_NATIVE_DRAWING_TOGGLE_COLLAPSED_REACH
                    : TRADING_VIEW_NATIVE_DRAWING_TOGGLE_REACH) - stripWidth,
              }
            : undefined,
          edgeControl: edgeControlRef?.current,
          mainSeriesLabel: compareMainSeriesLabel,
          pinnedPriceRange:
            referenceLinePriceRange ??
            priceScaleModelRef.current.pinnedPriceRange,
          points,
          priceAxisFontSize,
          priceAxisWidth,
          priceAxisTickCount,
          priceRangeScale: referenceLinePriceRange
            ? 1
            : priceScaleModelRef.current.rangeScale,
          priceScaleMode:
            referenceLinePriceRange?.priceScaleMode ??
            priceScaleModelRef.current.mode,
          runtimeState: {
            ...nextRuntimeState,
            viewport: scaleTradingViewNativeViewport(
              nextRuntimeState.viewport,
              getPlotScale(nextChartWidth),
            ),
          },
          marketDetailLayout,
          compactPriceLabels,
          showLegend,
          showPriceLegend,
          stripCanvas: stripCanvasRef.current,
          subIndicatorPanes: scaledSubIndicatorPanes,
          syncedCrosshair: getSyncedCrosshair(),
          timeAxisFontSize,
          timeAxisHeight,
          timeAxisBorderWidth,
          watermarkImage,
          watermarkOpacity,
        });
        const compareAxisCanvas = compareAxisCanvasRef.current;
        if (compareAxisCanvas && scene?.compareAxisCommands?.length) {
          drawTradingViewNativeCanvasCompareAxis({
            fonts,
            canvas: compareAxisCanvas,
            colors: {
              axisText,
              badgeBackground,
              dexBackground,
              dexText,
              background,
              down: chartSettings.candles.body.downColor,
              grid,
              line,
              timeAxisBorder,
              up: chartSettings.candles.body.upColor,
            },
            commands: scene.compareAxisCommands,
            customPaintStyles: scene.customPaintStyles,
            priceAxisFontSize,
            timeAxisFontSize,
            timeAxisBorderWidth,
          });
        }
        subIndicatorLegendHitRegionsRef.current =
          scene?.subIndicatorLegendHitRegions ?? [];
        compareLegendHitRegionsRef.current =
          scene?.compareLegendHitRegions ?? [];
        const compareLegendPointer = compareLegendPointerRef.current;
        if (compareLegendPointer) {
          const regionAtPointer =
            getTradingViewNativeCompareLegendRegionAtPoint({
              compareRegions: compareLegendHitRegionsRef.current,
              subIndicatorRegions: subIndicatorLegendHitRegionsRef.current,
              ...compareLegendPointer,
            });
          setHoveredCompareLegend((current) =>
            followTradingViewNativeHoveredCompareLegend(
              current,
              regionAtPointer,
            ),
          );
        }
        referenceLineHitRegionsRef.current =
          scene?.referenceLineHitRegions ?? [];
        referenceLineRectsRef.current = scene?.referenceLineRects ?? [];
        overlayRectsRef.current = scene?.overlayRects ?? [];
        referenceLineCoverRectsRef.current =
          scene?.referenceLineCoverRects ?? [];
        const loadingRegions = referenceLineHitRegionsRef.current.filter(
          (region) => region.loadingColor !== undefined,
        );
        setCancelLoadingRegions((current) =>
          isEqual(current, loadingRegions) ? current : loadingRegions,
        );
        drawingProjectionRef.current =
          scene?.layout && points.length
            ? {
                layout: scene.layout,
                viewport: scene.viewport,
                points,
                interval: candleIntervalSeconds,
                priceDecimalPlaces,
                size: {
                  width: canvas.clientWidth,
                  height: canvas.clientHeight,
                },
                showPriceAxis: chartSettings.options.yAxis,
                text: drawingText,
              }
            : null;
        updatePriceSelectionControl();
        if (drawingsEnabled)
          updateData(
            getDataWindowSnapshot({
              points,
              pointIndex: scene?.crosshairPointIndex ?? null,
              indicatorSeries,
              subIndicatorPanes,
            }),
          );
        const context = canvas.getContext('2d');
        if (context && drawingProjectionRef.current) {
          drawDrawings(
            context,
            drawingProjectionRef.current,
            background,
            fonts.text,
          );
        }
        priceChartHeightRef.current = scene?.layout?.priceChartHeight ?? 0;
        priceScaleModelRef.current.autoPriceRange =
          scene?.autoPriceRange ?? null;
        const canvasBounds = canvas.getBoundingClientRect();
        const sceneLiquidationMapHover = scene?.liquidationMapHover;
        const pane = sceneLiquidationMapHover?.pane;
        const liquidationMapHover =
          sceneLiquidationMapHover && onLiquidationMapHoverRef.current
            ? {
                ...sceneLiquidationMapHover,
                pane: pane
                  ? {
                      left: canvasBounds.left + pane.left,
                      right: canvasBounds.left + pane.right,
                      top: canvasBounds.top + pane.top,
                      bottom: canvasBounds.top + pane.bottom,
                      priceY:
                        pane.priceY === undefined
                          ? undefined
                          : canvasBounds.top + pane.priceY,
                    }
                  : undefined,
                chart: scene.layout
                  ? {
                      left: canvasBounds.left - stripWidth,
                      right: canvasBounds.right,
                      top: canvasBounds.top,
                      bottom: canvasBounds.top + scene.layout.timeAxisY,
                    }
                  : undefined,
                anchor: {
                  x: canvasBounds.left + sceneLiquidationMapHover.anchor.x,
                  y: canvasBounds.top + sceneLiquidationMapHover.anchor.y,
                },
              }
            : null;
        if (!isEqual(liquidationMapHoverRef.current, liquidationMapHover)) {
          liquidationMapHoverRef.current = liquidationMapHover;
          onLiquidationMapHoverRef.current?.(liquidationMapHover);
        }
        setMeasuredPriceAxisWidth((currentWidth) =>
          currentWidth === priceAxisWidth ? currentWidth : priceAxisWidth,
        );
        setMeasuredChartWidth((currentWidth) =>
          currentWidth === nextChartWidth ? currentWidth : nextChartWidth,
        );
        if (scene?.layout && points.length) {
          onPriceRangeDrawn?.(scene.layout, candleIntervalSeconds);
        }
        // Last: the charts following this one redraw inside these calls.
        publishViewport(
          scene?.layout
            ? getTradingViewNativeSyncedViewport({
                candleIntervalSeconds,
                candleTimeMode,
                chartWidth: scene.layout.priceAxisX - CHART_HORIZONTAL_PADDING,
                points,
                viewport: scene.viewport,
              })
            : null,
        );
        publishCrosshair(scene?.crosshairPosition ?? null);
      },
      [
        axisText,
        badgeBackground,
        dexBackground,
        dexText,
        background,
        dateFormatTemplate,
        candleIntervalSeconds,
        candleTimeMode,
        getInteractiveChartComponents,
        getDrawingRenderState,
        getReferenceLinePriceRange,
        getSyncedCrosshair,
        onPriceRangeDrawn,
        publishCrosshair,
        publishViewport,
        chartSettings,
        chartType,
        compareMainSeriesLabel,
        compareSeries,
        currentPriceLabel,
        priceAxisDecimalPlaces,
        priceDecimalPlaces,
        drawDrawings,
        fonts,
        isToolbarCollapsed,
        drawingsEnabled,
        drawingText,
        edgeControlRef,
        getPlotScale,
        getReferenceLeft,
        isToggleOver,
        stripWidth,
        toolbarBottomInset,
        updateData,
        timeAxisAboveIndicators,
        extendTimeAxisBorderToCanvasEdge,
        grid,
        hasVolume,
        indicatorSeries,
        isMobileLayout,
        line,
        candleLabels,
        zeroVolumeIsMissing,
        points,
        lastTradedPrice,
        updatePriceSelectionControl,
        priceAxisFontSize,
        priceAxisLabels,
        priceAxisTickCount,
        marketDetailLayout,
        compactPriceLabels,
        showLegend,
        showPriceLegend,
        subIndicatorPanes,
        subIndicatorPriceScales,
        timeAxisFontSize,
        timeAxisHeight,
        timeAxisBorder,
        timeAxisBorderWidth,
        watermarkImage,
        watermarkOpacity,
      ],
    );

    // Lines the viewport up with the chart the user moved last, if this chart
    // follows one. Done before every draw, so the chart stays lined up as its
    // own candles load and its size changes.
    const followSyncedViewport = useCallback(() => {
      const followed = getFollowedViewport();
      const canvas = canvasRef.current;
      if (
        !followed ||
        !canvas ||
        pointerPanDragStateRef.current ||
        timeAxisPointerDragStateRef.current
      ) {
        return;
      }
      const chartWidth = getTradingViewNativeCanvasChartWidth(
        canvas,
        priceAxisLabels,
        priceScaleModelRef.current,
        priceAxisFontSize,
      );
      const currentRuntimeState = runtimeStateRef.current;
      const viewport = getTradingViewNativeFollowedViewport({
        candleIntervalSeconds,
        candleTimeMode,
        chartWidth,
        fitRange: followed.fitRange,
        followed: followed.viewport,
        points,
        viewport: currentRuntimeState.viewport,
      });
      if (
        !viewport ||
        (viewport.offset === currentRuntimeState.viewport.offset &&
          viewport.zoomScale === currentRuntimeState.viewport.zoomScale)
      ) {
        return;
      }
      runtimeStateRef.current = {
        ...currentRuntimeState,
        viewport: { ...currentRuntimeState.viewport, ...viewport },
      };
      setViewportState(runtimeStateRef.current.viewport);
    }, [
      candleIntervalSeconds,
      candleTimeMode,
      getFollowedViewport,
      points,
      priceAxisFontSize,
      priceAxisLabels,
    ]);
    const isDrawingRef = useRef(false);
    const drawCurrentChart = useCallback(() => {
      isDrawingRef.current = true;
      try {
        followSyncedViewport();
        drawChart(runtimeStateRef.current);
      } finally {
        isDrawingRef.current = false;
      }
    }, [drawChart, followSyncedViewport]);
    const renderChart = useTradingViewNativeCanvasRender(
      drawCurrentChart,
      canvasRef,
    );
    useLayoutEffect(() => {
      // Draw in the frame of the chart the user is on, so the charts move
      // together. A change that arrives while this chart is drawing, as when
      // the pointer crosses from it to another chart, waits for a frame.
      syncRedrawRef.current = () =>
        renderChart({ immediate: !isDrawingRef.current });
    }, [renderChart]);

    useLayoutEffect(() => {
      renderChart();
    }, [panOffset, renderChart, zoomScale]);

    useLayoutEffect(() => {
      const dataUpdateMetadata = getTradingViewNativeDataUpdateMetadata({
        points,
        previousLatestTimestamp: previousLatestTimestampRef.current,
      });
      previousLatestTimestampRef.current = dataUpdateMetadata.latestTimestamp;

      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const chartWidth = getTradingViewNativeCanvasChartWidth(
        canvas,
        priceAxisLabels,
        priceScaleModelRef.current,
        priceAxisFontSize,
      );
      const runtimeAfterInitialMeasure = reduceTradingViewNativeChartRuntime(
        runtimeStateRef.current,
        {
          type: 'initialWidthMeasured',
          width: canvas.clientWidth && canvas.clientWidth + stripWidth,
        },
      );
      runtimeStateRef.current = runtimeAfterInitialMeasure;
      const runtimeEvent = {
        appendedPointCount: dataUpdateMetadata.appendedPointCount,
        chartWidth,
        pointCount,
        type: 'dataUpdated' as const,
      };
      const dragState = pointerPanDragStateRef.current;
      if (dragState) {
        dragState.startOffset = reduceTradingViewNativeChartRuntime(
          {
            ...runtimeAfterInitialMeasure,
            viewport: {
              ...runtimeAfterInitialMeasure.viewport,
              offset: dragState.startOffset,
              zoomScale: dragState.zoomScale,
            },
          },
          runtimeEvent,
        ).viewport.offset;
      }
      const timeAxisDragState = timeAxisPointerDragStateRef.current;
      if (timeAxisDragState) {
        timeAxisDragState.startOffset = reduceTradingViewNativeChartRuntime(
          {
            ...runtimeAfterInitialMeasure,
            viewport: {
              ...runtimeAfterInitialMeasure.viewport,
              offset: timeAxisDragState.startOffset,
              zoomScale: timeAxisDragState.startZoomScale,
            },
          },
          runtimeEvent,
        ).viewport.offset;
      }
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(
        runtimeAfterInitialMeasure,
        runtimeEvent,
      );
      runtimeStateRef.current = nextRuntimeState;
      setViewportState((currentState) =>
        currentState.offset === nextRuntimeState.viewport.offset
          ? currentState
          : nextRuntimeState.viewport,
      );
    }, [pointCount, points, priceAxisFontSize, priceAxisLabels, stripWidth]);

    useLayoutEffect(() => {
      if (!viewportRequest) return;
      const event = getTradingViewNativeViewportRequestEvent({
        applied: appliedViewportRequestRef.current,
        chartWidth: measuredChartWidth,
        points,
        request: viewportRequest,
      });
      if (!event) {
        return;
      }
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(
        runtimeStateRef.current,
        event,
      );
      const nextViewport = nextRuntimeState.viewport;
      if (
        !Number.isFinite(nextViewport.offset) ||
        !Number.isFinite(nextViewport.zoomScale)
      ) {
        return;
      }

      appliedViewportRequestRef.current = {
        chartWidth: measuredChartWidth,
        requestId: viewportRequest.requestId,
      };
      // A request that only keeps the view in place is not the user's move.
      if (!viewportRequest.preserveVisibleAnchor) {
        leadViewport(runtimeStateRef.current.viewport, nextViewport);
      }
      runtimeStateRef.current = nextRuntimeState;
      const dragState = pointerPanDragStateRef.current;
      const timeAxisDragState = timeAxisPointerDragStateRef.current;
      if (viewportRequest.preserveVisibleAnchor) {
        if (dragState) {
          dragState.startClientX = dragState.currentClientX;
          dragState.startOffset = nextViewport.offset;
          dragState.zoomScale = nextViewport.zoomScale;
        }
        if (timeAxisDragState) {
          timeAxisDragState.chartWidth = measuredChartWidth;
          timeAxisDragState.startOffset = nextViewport.offset;
          timeAxisDragState.startX = timeAxisDragState.currentX;
          timeAxisDragState.startZoomScale = nextViewport.zoomScale;
        }
      } else {
        pointerPanDragStateRef.current = null;
        timeAxisPointerDragStateRef.current = null;
      }
      setViewportState(nextViewport);
      onViewportRequestApplied?.(viewportRequest.requestId);
    }, [
      leadViewport,
      measuredChartWidth,
      onViewportRequestApplied,
      pointCount,
      points,
      viewportRequest,
    ]);

    useLayoutEffect(() => {
      if (chartSettings.options.crossLine) {
        return;
      }

      runtimeStateRef.current = reduceTradingViewNativeChartRuntime(
        runtimeStateRef.current,
        { type: 'crosshairHidden' },
      );
    }, [chartSettings.options.crossLine]);

    const measureAndRenderChart = useCallback(
      (options?: { immediate?: boolean }) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          return;
        }
        setMeasuredChartHeight(canvas.clientHeight);
        const canvasRect = canvas.getBoundingClientRect();
        const nextPriceAxisWidth = getTradingViewNativeCanvasPriceAxisWidth(
          canvas,
          priceAxisLabels,
          priceScaleModelRef.current,
          priceAxisFontSize,
        );
        const nextChartWidth = getTradingViewNativeChartWidth(
          canvasRect.width + stripWidth,
          nextPriceAxisWidth,
        );
        const currentRuntimeState = runtimeStateRef.current;
        let measuredRuntimeState = reduceTradingViewNativeChartRuntime(
          currentRuntimeState,
          {
            type: 'initialWidthMeasured',
            width: canvas.clientWidth && canvas.clientWidth + stripWidth,
          },
        );
        const rightOffset = measuredRuntimeState.viewport.initialRightOffset;
        const chartLeft = getReferenceLeft(canvasRect.left);
        const referenceWidth = getTradingViewNativeChartWidth(
          canvasRect.right - chartLeft,
          nextPriceAxisWidth,
        );
        if (rightOffset?.referenceWidth !== referenceWidth) {
          measuredRuntimeState = {
            ...measuredRuntimeState,
            viewport: {
              ...measuredRuntimeState.viewport,
              initialRightOffset: rightOffset
                ? { ...rightOffset, referenceWidth }
                : { type: 'pointCount', value: 0, referenceWidth },
            },
          };
        }
        if (measuredRuntimeState !== currentRuntimeState) {
          runtimeStateRef.current = measuredRuntimeState;
          setViewportState(measuredRuntimeState.viewport);
        }
        renderChart(options);
        setMeasuredChartWidth((currentWidth) =>
          currentWidth === nextChartWidth ? currentWidth : nextChartWidth,
        );
        setMeasuredPriceAxisWidth((currentWidth) =>
          currentWidth === nextPriceAxisWidth
            ? currentWidth
            : nextPriceAxisWidth,
        );
        const nextMainChartBottomInset =
          getTradingViewNativeMainPriceAxisLayout({
            height: canvas.clientHeight,
            paneCount: visibleSubIndicatorPaneCount,
            panes: subIndicatorPanes,
            timeAxisHeight,
          }).bottomInset;
        setMeasuredMainChartBottomInset((currentInset) =>
          currentInset === nextMainChartBottomInset
            ? currentInset
            : nextMainChartBottomInset,
        );
      },
      [
        getReferenceLeft,
        priceAxisFontSize,
        priceAxisLabels,
        renderChart,
        stripWidth,
        subIndicatorPanes,
        timeAxisHeight,
        visibleSubIndicatorPaneCount,
      ],
    );

    const measureAndRenderChartRef = useRef(measureAndRenderChart);
    useLayoutEffect(() => {
      measureAndRenderChartRef.current = measureAndRenderChart;
      measureAndRenderChart();
    }, [measureAndRenderChart, webFontMeasureVersion]);

    useLayoutEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return undefined;
      }
      // The observer of the window that shows the canvas, which keeps
      // reporting while the app's own page is in the background.
      const resizeObserver = new (getOwnerWindow(canvas).ResizeObserver)(() => {
        // ResizeObserver runs before paint; avoid stretching the previous bitmap.
        measureAndRenderChartRef.current({ immediate: true });
      });
      resizeObserver.observe(canvas);
      return () => resizeObserver.disconnect();
    }, []);

    useEffect(() => {
      if (measuredChartWidth <= 0 || pointCount <= 0) {
        return;
      }
      onVisiblePointRangeChange?.({
        ...getTradingViewNativeChartRuntimeVisiblePointRange({
          chartWidth: measuredChartWidth,
          pointCount,
          state: runtimeStateRef.current,
        }),
        followedTimeRange: getFollowedTimeRange(),
      });
    }, [
      getFollowedTimeRange,
      measuredChartWidth,
      onVisiblePointRangeChange,
      panOffset,
      pointCount,
      zoomScale,
    ]);

    const renderWithCrosshairHidden = useCallback(() => {
      // Axis controls take over the pointer without leaving the chart.
      liquidationMapPointerRef.current = null;
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(
        runtimeStateRef.current,
        { type: 'crosshairHidden' },
      );
      runtimeStateRef.current = nextRuntimeState;
      renderChart();
      return nextRuntimeState;
    }, [renderChart]);

    const renderCurrentChart = useCallback(() => {
      renderChart();
    }, [renderChart]);
    useLayoutEffect(() => {
      drawingRedrawRef.current = renderCurrentChart;
    }, [renderCurrentChart]);

    const {
      handlePriceRangePan,
      finishPointerDrag: finishPriceScalePointerDrag,
      handleAutoScalePress,
      handleDoubleClick: handlePriceScaleDoubleClick,
      handleLogScalePress,
      handlePointerDown: handlePriceScalePointerDown,
      handlePointerEnter: handlePriceScalePointerEnter,
      handlePointerLeave: handlePriceScalePointerLeave,
      handlePointerMove: handlePriceScalePointerMove,
      handleWheel: handlePriceScaleWheel,
      isAutoScale,
      isHovered: isPriceAxisHovered,
      isPointerDragging: isPriceScalePointerDragging,
      mode: priceScaleMode,
    } = useTradingViewNativePriceScale({
      defaultPriceRangeScale,
      isLogScaleAvailable,
      modelRef: priceScaleModelRef,
      renderCurrentChart,
      renderWithCrosshairHidden,
    });
    const clearLiquidationMapPointer = useCallback(() => {
      if (liquidationMapPointerRef.current === null) return;
      liquidationMapPointerRef.current = null;
      renderChart();
    }, [renderChart]);
    const moveLiquidationMapPointer = useCallback(
      (canvasRect: DOMRect, clientX: number, clientY: number) => {
        liquidationMapPointerRef.current = {
          x: clientX - canvasRect.left,
          y: clientY - canvasRect.top,
        };
        renderChart();
      },
      [renderChart],
    );
    // A split view's divider lies over the edges it resizes, where a bar of a
    // map can be shorter than the divider reaches: the map follows it there.
    // It listens without a map too, or a pointer that leaves meanwhile stays.
    const dividerPointerListeners = controlsSlot?.dividerPointerListeners;
    useEffect(() => {
      if (!dividerPointerListeners) return;
      const followDividerPointer: ITradingViewNativeDividerPointerListener = (
        pointer,
      ) => {
        const canvasRect = hasLiquidationMap
          ? canvasRef.current?.getBoundingClientRect()
          : undefined;
        if (
          pointer &&
          canvasRect &&
          pointer.clientX >= canvasRect.left - stripWidth &&
          pointer.clientX < canvasRect.right &&
          pointer.clientY >= canvasRect.top &&
          pointer.clientY < canvasRect.bottom
        ) {
          moveLiquidationMapPointer(
            canvasRect,
            pointer.clientX,
            pointer.clientY,
          );
        } else {
          clearLiquidationMapPointer();
        }
      };
      dividerPointerListeners.add(followDividerPointer);
      return () => {
        dividerPointerListeners.delete(followDividerPointer);
      };
    }, [
      clearLiquidationMapPointer,
      dividerPointerListeners,
      hasLiquidationMap,
      moveLiquidationMapPointer,
      stripWidth,
    ]);
    // The plot's canvas takes the pointer on the strip, for the card and to pan.
    const toPlotEvent = (event: ReactPointerEvent<HTMLCanvasElement>) =>
      Object.create(event, {
        currentTarget: { value: canvasRef.current },
      }) as typeof event;
    // A liquidation map can sit on the price axis, under the axis's own
    // pointer layer: it follows the pointer there too.
    const handlePriceAxisPointerMove = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        handlePriceScalePointerMove(event);
        const canvas = canvasRef.current;
        if (!hasLiquidationMap || !canvas) return;
        if (isPriceScalePointerDragging()) {
          // Like the crosshair, the map's hover hides while the axis scales.
          clearLiquidationMapPointer();
          return;
        }
        moveLiquidationMapPointer(
          canvas.getBoundingClientRect(),
          event.clientX,
          event.clientY,
        );
      },
      [
        clearLiquidationMapPointer,
        handlePriceScalePointerMove,
        hasLiquidationMap,
        isPriceScalePointerDragging,
        moveLiquidationMapPointer,
      ],
    );
    // A rail beside the price labels takes no part in scaling the axis.
    const liquidationMapAxisInset = priceAxisLabels.extraWidth ?? 0;

    const moveCrosshair = useCallback(
      (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
        const canvasRect = canvas.getBoundingClientRect();
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(
          runtimeStateRef.current,
          {
            chartWidth:
              getTradingViewNativeCanvasChartWidth(
                canvas,
                priceAxisLabels,
                priceScaleModelRef.current,
                priceAxisFontSize,
              ) - stripWidth,
            height: canvasRect.height,
            pointCount,
            timeAxisHeight: timeAxisAboveIndicators ? 0 : timeAxisHeight,
            type: 'crosshairMoved',
            x: clientX - canvasRect.left,
            y: clientY - canvasRect.top,
          },
        );
        runtimeStateRef.current = nextRuntimeState;
        renderChart();
      },
      [
        pointCount,
        priceAxisFontSize,
        priceAxisLabels,
        renderChart,
        stripWidth,
        timeAxisAboveIndicators,
        timeAxisHeight,
      ],
    );
    const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    );
    const cancelPendingHold = useCallback(() => {
      clearTimeout(holdTimer.current);
      holdTimer.current = undefined;
    }, []);
    useEffect(
      () => cancelPendingHold,
      [cancelPendingHold, holdToInspect, chartSettings.options.crossLine],
    );

    const handlePointerDown = useCallback(
      (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (
          !shouldStartTradingViewNativeViewportPointerDrag({
            button: event.button,
            hasActiveDrag: Boolean(
              pointerPanDragStateRef.current ||
              timeAxisPointerDragStateRef.current,
            ),
          })
        ) {
          return;
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          return;
        }
        const chartWidth = getTradingViewNativeCanvasChartWidth(
          event.currentTarget,
          priceAxisLabels,
          priceScaleModelRef.current,
          priceAxisFontSize,
        );
        const canvasRect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - canvasRect.left;
        const y = event.clientY - canvasRect.top;
        const subIndicatorSettingsTarget =
          getTradingViewNativeSubIndicatorLegendPaneAtPoint({
            regions: subIndicatorLegendHitRegionsRef.current,
            x,
            y,
          });
        // An order or position line that takes no press, e.g. a PnL label or
        // a pending order, is still no part of the plot.
        plotPressesRef.current[1] =
          // Below 0 on the strip.
          x >= 0 &&
          subIndicatorSettingsTarget === null &&
          !referenceLineRectsRef.current.some((rect) =>
            containsPoint(rect, x, y),
          );
        let nextRuntimeState = runtimeStateRef.current;
        if (subIndicatorSettingsTarget === null) {
          nextRuntimeState = reduceTradingViewNativeChartRuntime(
            nextRuntimeState,
            {
              chartWidth,
              hideCrosshair: true,
              offset: nextRuntimeState.viewport.offset,
              pointCount,
              type: 'panMoved',
            },
          );
          runtimeStateRef.current = nextRuntimeState;
          renderChart();
        }
        pointerPanDragStateRef.current = {
          isPricePanActive: false,
          priceRange: null,
          priceChartHeight: 0,
          pricePanStartTranslationY: 0,
          pricePanLastTranslationY: 0,
          currentClientX: event.clientX,
          pointerId: event.pointerId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startOffset: nextRuntimeState.viewport.offset,
          subIndicatorSettingsTarget,
          zoomScale: nextRuntimeState.viewport.zoomScale,
        };
        if (
          holdToInspect &&
          chartSettings.options.crossLine &&
          subIndicatorSettingsTarget === null
        ) {
          const drag = pointerPanDragStateRef.current;
          const { currentTarget, clientX, clientY } = event;
          cancelPendingHold();
          holdTimer.current = setTimeout(() => {
            holdTimer.current = undefined;
            if (pointerPanDragStateRef.current === drag) {
              drag.inspectingCandle = true;
              moveCrosshair(currentTarget, clientX, clientY);
            }
          }, TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION);
        }
      },
      [
        pointCount,
        priceAxisFontSize,
        priceAxisLabels,
        renderChart,
        holdToInspect,
        chartSettings.options.crossLine,
        moveCrosshair,
        cancelPendingHold,
      ],
    );

    const handlePointerMove = useCallback(
      (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (timeAxisPointerDragStateRef.current) {
          return;
        }
        const dragState = pointerPanDragStateRef.current;
        if (dragState) {
          if (dragState.pointerId !== event.pointerId) {
            return;
          }
          if (dragState.inspectingCandle && chartSettings.options.crossLine) {
            moveCrosshair(event.currentTarget, event.clientX, event.clientY);
            return;
          }
          if (holdTimer.current !== undefined) {
            if (
              Math.hypot(
                event.clientX - dragState.startClientX,
                event.clientY - dragState.startClientY,
              ) < 4
            )
              return;
            cancelPendingHold();
          }
          dragState.currentClientX = event.clientX;
          if (
            getTradingViewNativePointerDragIntent({
              clientX: event.clientX,
              clientY: event.clientY,
              hasSubIndicatorSettingsTarget:
                dragState.subIndicatorSettingsTarget !== null,
              startClientX: dragState.startClientX,
              startClientY: dragState.startClientY,
            }) === 'pendingLegendTap'
          ) {
            return;
          }
          dragState.subIndicatorSettingsTarget = null;
          event.preventDefault();
          // Like the crosshair, the map's hover hides while the chart pans.
          liquidationMapPointerRef.current = null;
          const translationY = event.clientY - dragState.startClientY;
          if (!dragState.isPricePanActive && Math.abs(translationY) > 4) {
            dragState.priceRange =
              priceScaleModelRef.current.pinnedPriceRange ??
              priceScaleModelRef.current.autoPriceRange;
            dragState.priceChartHeight = priceChartHeightRef.current;
            dragState.pricePanStartTranslationY =
              dragState.pricePanLastTranslationY;
            dragState.isPricePanActive =
              Boolean(dragState.priceRange) && dragState.priceChartHeight > 0;
          }
          dragState.pricePanLastTranslationY = translationY;
          if (dragState.priceRange && dragState.isPricePanActive) {
            handlePriceRangePan(
              panTradingViewNativePriceRange({
                priceRange: dragState.priceRange,
                rangeScale: priceScaleModelRef.current.rangeScale,
                mode: priceScaleModelRef.current.mode,
                chartHeight: dragState.priceChartHeight,
                translationY:
                  translationY - dragState.pricePanStartTranslationY,
              }),
            );
          }
          const chartWidth = getTradingViewNativeCanvasChartWidth(
            event.currentTarget,
            priceAxisLabels,
            priceScaleModelRef.current,
            priceAxisFontSize,
          );
          const nextRuntimeState = reduceTradingViewNativeChartRuntime(
            runtimeStateRef.current,
            {
              chartWidth,
              hideCrosshair: true,
              offset:
                dragState.startOffset +
                (event.clientX - dragState.startClientX) /
                  getPlotScale(chartWidth),
              pointCount,
              type: 'panMoved',
              zoomScale: dragState.zoomScale,
            },
          );
          // Keep the origin inside the viewport bounds so a live data update
          // cannot clamp away movement discarded at the edge.
          dragState.startClientX = event.clientX;
          dragState.startOffset = nextRuntimeState.viewport.offset;
          leadViewport(
            runtimeStateRef.current.viewport,
            nextRuntimeState.viewport,
          );
          runtimeStateRef.current = nextRuntimeState;
          renderChart();
          setViewportState((currentState) =>
            currentState.offset === nextRuntimeState.viewport.offset &&
            currentState.zoomScale === nextRuntimeState.viewport.zoomScale
              ? currentState
              : nextRuntimeState.viewport,
          );
          return;
        }

        handlePriceScalePointerLeave();
        const canvasRect = event.currentTarget.getBoundingClientRect();
        if (onCompareLegendAction) {
          const pointerX = event.clientX - canvasRect.left;
          const pointerY = event.clientY - canvasRect.top;
          // The rows of the frame on screen. A crosshair moved below can move
          // them; the next frame then corrects the hovered row.
          compareLegendPointerRef.current = { x: pointerX, y: pointerY };
          const compareRegion = getTradingViewNativeCompareLegendRegionAtPoint({
            compareRegions: compareLegendHitRegionsRef.current,
            subIndicatorRegions: subIndicatorLegendHitRegionsRef.current,
            x: pointerX,
            y: pointerY,
          });
          if (compareRegion) {
            setHoveredCompareLegend((current) =>
              current?.key === compareRegion.key &&
              isEqual(current.rect, compareRegion.rect)
                ? current
                : compareRegion,
            );
          }
        }
        liquidationMapPointerRef.current = hasLiquidationMap
          ? {
              x: event.clientX - canvasRect.left,
              y: event.clientY - canvasRect.top,
            }
          : null;
        event.currentTarget.style.cursor =
          getTradingViewNativeSubIndicatorLegendPaneAtPoint({
            regions: subIndicatorLegendHitRegionsRef.current,
            x: event.clientX - canvasRect.left,
            y: event.clientY - canvasRect.top,
          }) === null
            ? 'crosshair'
            : 'pointer';

        if (holdToInspect || !chartSettings.options.crossLine) {
          // The map still follows the pointer without the crosshair.
          if (hasLiquidationMap) renderChart();
          return;
        }
        moveCrosshair(event.currentTarget, event.clientX, event.clientY);
      },
      [
        chartSettings.options.crossLine,
        holdToInspect,
        moveCrosshair,
        cancelPendingHold,
        getPlotScale,
        handlePriceRangePan,
        handlePriceScalePointerLeave,
        hasLiquidationMap,
        leadViewport,
        onCompareLegendAction,
        pointCount,
        priceAxisFontSize,
        priceAxisLabels,
        renderChart,
      ],
    );

    const handlePointerLeave = useCallback(() => {
      if (
        pointerPanDragStateRef.current ||
        timeAxisPointerDragStateRef.current ||
        isPriceScalePointerDragging()
      ) {
        return;
      }
      handlePriceScalePointerLeave();
      if (runtimeStateRef.current.crosshair.visible) {
        renderWithCrosshairHidden();
      } else {
        clearLiquidationMapPointer();
      }
    }, [
      clearLiquidationMapPointer,
      handlePriceScalePointerLeave,
      isPriceScalePointerDragging,
      renderWithCrosshairHidden,
    ]);

    const handleStripPointerMove = (
      event: ReactPointerEvent<HTMLCanvasElement>,
    ) => {
      const plotEvent = toPlotEvent(event);
      // So that a drawing shortcut used here draws nothing.
      drawingController.onPointerMove(plotEvent);
      handlePointerMove(plotEvent);
    };

    const finishPointerDrag = useCallback(
      (event: ReactPointerEvent<HTMLCanvasElement>) => {
        const dragState = pointerPanDragStateRef.current;
        if (dragState?.pointerId !== event.pointerId) {
          return;
        }
        cancelPendingHold();
        if (dragState.inspectingCandle) renderWithCrosshairHidden();
        const shouldOpenSubIndicatorSettings = Boolean(
          event.type === 'pointerup' &&
          getTradingViewNativePointerDragIntent({
            clientX: event.clientX,
            clientY: event.clientY,
            hasSubIndicatorSettingsTarget:
              dragState.subIndicatorSettingsTarget !== null,
            startClientX: dragState.startClientX,
            startClientY: dragState.startClientY,
          }) === 'pendingLegendTap',
        );
        pointerPanDragStateRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (
          shouldOpenSubIndicatorSettings &&
          dragState.subIndicatorSettingsTarget
        ) {
          onSubIndicatorSettingsPress(
            dragState.subIndicatorSettingsTarget.indicator,
            dragState.subIndicatorSettingsTarget.instanceId,
          );
        }
      },
      [
        cancelPendingHold,
        onSubIndicatorSettingsPress,
        renderWithCrosshairHidden,
      ],
    );

    const handleTimeAxisPointerDown = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (
          measuredChartWidth <= 0 ||
          !shouldStartTradingViewNativeViewportPointerDrag({
            button: event.button,
            hasActiveDrag: Boolean(
              pointerPanDragStateRef.current ||
              timeAxisPointerDragStateRef.current,
            ),
          })
        ) {
          return;
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          return;
        }
        const targetRect = event.currentTarget.getBoundingClientRect();
        const startX = event.clientX - targetRect.left;
        const runtime = renderWithCrosshairHidden();
        timeAxisPointerDragStateRef.current = {
          chartWidth: measuredChartWidth,
          currentX: startX,
          isActive: false,
          pointerId: event.pointerId,
          startOffset: runtime.viewport.offset,
          startX,
          startY: event.clientY - targetRect.top,
          startZoomScale: runtime.viewport.zoomScale,
        };
      },
      [measuredChartWidth, renderWithCrosshairHidden],
    );

    const handleTimeAxisPointerMove = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = timeAxisPointerDragStateRef.current;
        if (!dragState || dragState.pointerId !== event.pointerId) {
          return;
        }
        const targetRect = event.currentTarget.getBoundingClientRect();
        const currentX = event.clientX - targetRect.left;
        dragState.currentX = currentX;
        const dragUpdate = getTradingViewNativeTimeAxisPointerDragUpdate({
          chartWidth: dragState.chartWidth,
          currentX,
          currentY: event.clientY - targetRect.top,
          isActive: dragState.isActive,
          startX: dragState.startX,
          startY: dragState.startY,
          startZoomScale: dragState.startZoomScale,
        });
        if (dragUpdate.type === 'cancel') {
          timeAxisPointerDragStateRef.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          return;
        }
        if (dragUpdate.type === 'pending') {
          return;
        }
        event.preventDefault();
        dragState.isActive = true;
        const chartWidth = measuredChartWidth;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(
          runtimeStateRef.current,
          {
            anchorX: chartWidth,
            baseViewport: {
              offset: dragState.startOffset,
              zoomScale: dragState.startZoomScale,
            },
            chartWidth,
            hideCrosshair: true,
            nextZoomScale: dragUpdate.zoomScale,
            pointCount,
            type: 'zoomed',
          },
        );
        dragState.startOffset = nextRuntimeState.viewport.offset;
        dragState.startX = currentX;
        dragState.startZoomScale = nextRuntimeState.viewport.zoomScale;
        leadViewport(
          runtimeStateRef.current.viewport,
          nextRuntimeState.viewport,
        );
        runtimeStateRef.current = nextRuntimeState;
        renderChart();
        setViewportState((currentState) =>
          currentState.offset === nextRuntimeState.viewport.offset &&
          currentState.zoomScale === nextRuntimeState.viewport.zoomScale
            ? currentState
            : nextRuntimeState.viewport,
        );
      },
      [leadViewport, measuredChartWidth, pointCount, renderChart],
    );

    const finishTimeAxisPointerDrag = useCallback(
      (event: ReactPointerEvent<HTMLDivElement>) => {
        if (
          timeAxisPointerDragStateRef.current?.pointerId !== event.pointerId
        ) {
          return;
        }
        timeAxisPointerDragStateRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      },
      [],
    );

    const handleWheel = useCallback(
      (event: WheelEvent) => {
        if (isReferenceLineInteracting()) {
          event.preventDefault();
          return;
        }
        const canvas = canvasRef.current;
        if (!canvas || pointCount <= 0) {
          return;
        }
        const isMacOS = Boolean(platformEnv.isRuntimeMacOSBrowser);
        const wheelDelta = wheelDeltaNormalizerRef.current.processWheel({
          deltaMode: event.deltaMode,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          isMacOS,
          shiftKey: event.shiftKey,
          timeStamp: event.timeStamp,
        });
        if (wheelDelta.deltaX === 0 && wheelDelta.deltaY === 0) {
          return;
        }
        event.preventDefault();

        if (
          isTradingViewNativeCanvasMainPriceAxisPointer({
            canvas,
            clientX: event.clientX,
            clientY: event.clientY,
            labels: priceAxisLabels,
            paneCount: visibleSubIndicatorPaneCount,
            panes: subIndicatorPanes,
            priceAxisFontSize,
            priceScale: priceScaleModelRef.current,
            timeAxisHeight,
          })
        ) {
          handlePriceScaleWheel(wheelDelta.deltaY);
          return;
        }

        const canvasRect = canvas.getBoundingClientRect();
        if (
          event.clientX >= canvasRect.right - measuredPriceAxisWidth &&
          event.clientX <= canvasRect.right &&
          chartSettings.options.yAxis
        ) {
          const y = event.clientY - canvasRect.top;
          const target = subIndicatorPriceAxisLayouts.find(
            (layout) => y >= layout.top && y < layout.bottom,
          );
          const model = target
            ? subIndicatorPriceScales[target.pane.instanceId]
            : undefined;
          if (model) {
            subIndicatorWheelHandlers.get(model)?.(wheelDelta.deltaY);
            return;
          }
        }
        const chartWidth = getTradingViewNativeCanvasChartWidth(
          canvas,
          priceAxisLabels,
          priceScaleModelRef.current,
          priceAxisFontSize,
        );
        const plotScale = getPlotScale(chartWidth);
        const currentRuntimeState = runtimeStateRef.current;
        let nextRuntimeState = currentRuntimeState;
        if (wheelDelta.deltaY !== 0) {
          const cursorX =
            (event.clientX - canvasRect.left - CHART_HORIZONTAL_PADDING) /
            plotScale;
          nextRuntimeState = reduceTradingViewNativeChartRuntime(
            nextRuntimeState,
            {
              anchorX: getTradingViewNativeWheelZoomAnchorX({
                chartWidth,
                ctrlKey: event.ctrlKey,
                cursorX,
                isMacOS,
                metaKey: event.metaKey,
              }),
              chartWidth,
              nextZoomScale: getTradingViewNativeWheelZoomScale({
                currentZoomScale: nextRuntimeState.viewport.zoomScale,
                deltaY: wheelDelta.deltaY,
              }),
              pointCount,
              type: 'zoomed',
            },
          );
        }
        if (wheelDelta.deltaX !== 0) {
          nextRuntimeState = reduceTradingViewNativeChartRuntime(
            nextRuntimeState,
            {
              chartWidth,
              offset:
                nextRuntimeState.viewport.offset +
                getTradingViewNativeWheelPanOffsetDelta(wheelDelta.deltaX) /
                  plotScale,
              pointCount,
              type: 'panMoved',
            },
          );
        }
        leadViewport(currentRuntimeState.viewport, nextRuntimeState.viewport);
        runtimeStateRef.current = nextRuntimeState;
        setViewportState((currentState) =>
          currentState.offset === nextRuntimeState.viewport.offset &&
          currentState.zoomScale === nextRuntimeState.viewport.zoomScale
            ? currentState
            : nextRuntimeState.viewport,
        );
      },
      [
        handlePriceScaleWheel,
        chartSettings.options.yAxis,
        getPlotScale,
        isReferenceLineInteracting,
        leadViewport,
        measuredPriceAxisWidth,
        pointCount,
        priceAxisFontSize,
        priceAxisLabels,
        subIndicatorPriceAxisLayouts,
        subIndicatorPriceScales,
        subIndicatorWheelHandlers,
        timeAxisHeight,
        visibleSubIndicatorPaneCount,
        subIndicatorPanes,
      ],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) {
        return undefined;
      }
      container.addEventListener('wheel', handleWheel, { passive: false });
      return () => {
        container.removeEventListener('wheel', handleWheel);
      };
    }, [handleWheel]);

    const showNavigationControls =
      enableNavigationControls && chartSettings.options.navigationButtons;
    const [isNavigationHotZoneHovered, setIsNavigationHotZoneHovered] =
      useState(false);
    useEffect(() => {
      const container = containerRef.current;
      if (!container || !showNavigationControls) {
        return undefined;
      }
      // Child overlays (axes, buttons) bubble here, so the bar stays visible
      // while the pointer is on it.
      const updateNavigationHotZone = (event: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        setIsNavigationHotZoneHovered(
          isTradingViewNativeNavigationHotZone({
            chartWidth: plotWidth,
            height: rect.height,
            timeAxisHeight: navigationBottomInset,
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
          }),
        );
      };
      container.addEventListener('pointermove', updateNavigationHotZone);
      return () => {
        container.removeEventListener('pointermove', updateNavigationHotZone);
      };
    }, [plotWidth, showNavigationControls, navigationBottomInset]);
    const handleChartMouseLeave = useCallback(() => {
      compareLegendPointerRef.current = null;
      setIsNavigationHotZoneHovered(false);
      hidePriceSelection();
      handlePointerLeave();
    }, [handlePointerLeave, hidePriceSelection]);
    useLayoutEffect(() => {
      priceSelectionLeaveRef.current = handleChartMouseLeave;
    }, [handleChartMouseLeave]);
    const handleNavigationAction = useCallback(
      (action: ITradingViewNativeNavigationAction) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          return;
        }
        const runtimeEvent = getTradingViewNativeNavigationEvent({
          action,
          chartWidth: getTradingViewNativeCanvasChartWidth(
            canvas,
            priceAxisLabels,
            priceScaleModelRef.current,
            priceAxisFontSize,
          ),
          pointCount,
          viewport: runtimeStateRef.current.viewport,
        });
        if (!runtimeEvent) {
          return;
        }
        const previousViewport = runtimeStateRef.current.viewport;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(
          runtimeStateRef.current,
          runtimeEvent,
        );
        leadViewport(previousViewport, nextRuntimeState.viewport);
        runtimeStateRef.current = nextRuntimeState;
        if (
          previousViewport.offset === nextRuntimeState.viewport.offset &&
          previousViewport.zoomScale === nextRuntimeState.viewport.zoomScale
        ) {
          // A clamped or no-op action leaves viewport state unchanged, so
          // redraw here to clear the crosshair the reducer hid.
          renderChart();
        } else {
          setViewportState(nextRuntimeState.viewport);
        }
        if (action === 'reset' && !isAutoScale) {
          handleAutoScalePress();
        }
      },
      [
        handleAutoScalePress,
        isAutoScale,
        leadViewport,
        pointCount,
        priceAxisFontSize,
        priceAxisLabels,
        renderChart,
      ],
    );

    const hoveredCompareSeries = hoveredCompareLegend
      ? compareSymbols?.find(
          (symbol) => symbol.key === hoveredCompareLegend.key,
        )
      : undefined;
    const handleCompareLegendLeave = useCallback(() => {
      setHoveredCompareLegend(null);
    }, []);
    const handleCompareLegendAction = useCallback(
      (action: ITradingViewNativeCompareLegendAction) => {
        if (action.type === 'remove') {
          setHoveredCompareLegend(null);
        }
        onCompareLegendAction?.(action);
      },
      [onCompareLegendAction],
    );

    // The price scales of compared symbols, right of the main axis.
    const shownCompareAxisWidth = chartSettings.options.yAxis
      ? compareAxisWidth
      : 0;

    return (
      <div
        ref={drawingRootRef}
        onPointerDownCapture={(event) => {
          // Every press in the chart counts as one off the plot until the
          // canvas finds it on the plot.
          plotPressesRef.current = [plotPressesRef.current[1], false];
          if (tracksPointers) startPointerInteraction(event);
        }}
        // Alt+Enter (Option+Enter) with focus in the chart maximizes its
        // split-view panel or brings the split back, also without the corner
        // button. Taken before that button, so it toggles once. An editable
        // field, e.g. a drawing's name, keeps the key.
        onKeyDownCapture={(event) => {
          const { target } = event;
          if (
            !maximize ||
            event.key !== 'Enter' ||
            !event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            !(target instanceof HTMLElement) ||
            !event.currentTarget.contains(target) ||
            isEditableKeyTarget(target)
          ) {
            return;
          }
          event.preventDefault();
          if (!event.repeat) toggleMaximize();
        }}
        onLostPointerCapture={finishPointerInteraction}
        style={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          position: 'relative',
        }}
      >
        {drawingsEnabled ? (
          <DrawingToolbar
            controller={drawingController}
            mainChartBottomInset={toolbarBottomInset}
            toolsContainer={sharedDrawingTools?.container}
            toolsRef={drawingToolsRef}
            isCollapsed={isToolbarCollapsed}
            onCollapsedChange={
              (sharedDrawingTools ?? drawingToolsCollapse)?.onCollapsedChange
            }
          />
        ) : null}
        <Stack
          ref={containerRef as unknown as Ref<IElement>}
          flex={1}
          minHeight={0}
          minWidth={0}
          marginLeft={stripWidth}
          position="relative"
          onMouseLeave={handleChartMouseLeave}
          opacity={isSwitchingInterval ? SWITCHING_INTERVAL_OPACITY : 1}
        >
          {stripWidth > 0 ? (
            <canvas
              ref={stripCanvasRef}
              data-testid={`${testID ?? 'trading-view-native-canvas'}-strip`}
              data-chart-axis=""
              onPointerDown={(event) => handlePointerDown(toPlotEvent(event))}
              // Also for a pointer at rest, once what lay over the strip is gone.
              onPointerEnter={handleStripPointerMove}
              onPointerMove={handleStripPointerMove}
              style={{
                background:
                  chartSettings.background.style === 'gradient'
                    ? `linear-gradient(${chartSettings.background.colors.join()})`
                    : background,
                height: '100%',
                left: -stripWidth,
                position: 'absolute',
                top: 0,
                touchAction: 'none',
                width: stripWidth,
              }}
            />
          ) : null}
          <IndicatorPaneHandles
            controller={indicatorPanes}
            timeAxisAboveIndicators={timeAxisAboveIndicators}
            timeAxisHeight={timeAxisHeight}
            trailingWidth={shownCompareAxisWidth}
          />
          <canvas
            ref={canvasRef}
            data-testid={testID ?? 'trading-view-native-canvas'}
            data-drawing-count={drawingController.state.history.present.length}
            data-drawing-tool={drawingController.state.tool}
            tabIndex={drawingsEnabled ? 0 : undefined}
            aria-label="Price chart"
            onDoubleClick={(event) => {
              if (drawingController.onDoubleClick(event)) return;
              const [isFirstOnPlot, isSecondOnPlot] = plotPressesRef.current;
              if (isFirstOnPlot && isSecondOnPlot) toggleMaximize();
            }}
            onContextMenu={priceSelection.onContextMenu}
            onLostPointerCapture={(event) => {
              if (referenceLineInteraction.onPointerUp(event)) return;
              if (!drawingController.onPointerUp(event))
                finishPointerDrag(event);
            }}
            onPointerCancel={(event) => {
              if (referenceLineInteraction.onPointerUp(event)) return;
              if (!drawingController.onPointerUp(event))
                finishPointerDrag(event);
            }}
            onPointerDown={(event) => {
              priceSelection.hide();
              if (
                !pointerPanDragStateRef.current &&
                !drawingController.state.drag &&
                !drawingController.state.draft &&
                drawingController.state.tool === 'cursor' &&
                referenceLineInteraction.onPointerDown(event)
              ) {
                renderWithCrosshairHidden();
                return;
              }
              if (drawingController.onPointerDown(event))
                renderWithCrosshairHidden();
              else handlePointerDown(event);
            }}
            onPointerEnter={(event) => {
              if (
                !pointerPanDragStateRef.current &&
                !drawingController.state.drag &&
                !drawingController.state.draft &&
                drawingController.state.tool === 'cursor' &&
                referenceLineInteraction.onPointerMove(event)
              ) {
                clearLiquidationMapPointer();
                priceSelection.hide();
                return;
              }
              if (!drawingController.onPointerMove(event))
                handlePointerMove(event);
            }}
            onPointerLeave={priceSelection.onPointerLeave}
            onPointerMove={(event) => {
              priceSelection.onPointerMove(event);
              if (
                !pointerPanDragStateRef.current &&
                !drawingController.state.drag &&
                !drawingController.state.draft &&
                drawingController.state.tool === 'cursor' &&
                referenceLineInteraction.onPointerMove(event)
              ) {
                clearLiquidationMapPointer();
                priceSelection.hide();
                return;
              }
              if (
                pointerPanDragStateRef.current ||
                !drawingController.onPointerMove(event)
              ) {
                handlePointerMove(event);
              } else if (
                !drawingController.state.drag &&
                !drawingController.state.draft &&
                drawingController.state.tool === 'cursor'
              ) {
                const cursor = event.currentTarget.style.cursor;
                handlePointerMove(event);
                event.currentTarget.style.cursor = cursor;
              }
            }}
            onPointerUp={(event) => {
              if (referenceLineInteraction.onPointerUp(event)) return;
              if (!drawingController.onPointerUp(event))
                finishPointerDrag(event);
            }}
            style={{
              cursor: 'crosshair',
              display: 'block',
              height: '100%',
              touchAction:
                holdToInspect && prioritizePageScroll && !drawingInteraction
                  ? 'pan-y'
                  : 'none',
              userSelect: 'none',
              width: '100%',
              outline: 'none',
            }}
          />
          {priceSelection.control}
          {cancelLoadingRegions.map(({ id, rect, loadingColor }) => (
            <Spinner
              key={id}
              testID="trading-view-native-cancel-loading"
              size="small"
              color={loadingColor}
              position="absolute"
              left={rect.x}
              top={rect.y}
              width={rect.width}
              height={rect.height}
              alignItems="center"
              justifyContent="center"
              pointerEvents="none"
            />
          ))}
          {plotWidth > 0 ? (
            <div
              data-testid={
                testID ? `${testID}-time-axis-interaction` : undefined
              }
              onLostPointerCapture={finishTimeAxisPointerDrag}
              onPointerCancel={finishTimeAxisPointerDrag}
              onPointerDown={handleTimeAxisPointerDown}
              onPointerEnter={renderWithCrosshairHidden}
              onPointerMove={handleTimeAxisPointerMove}
              onPointerUp={finishTimeAxisPointerDrag}
              style={{
                bottom: timeAxisBottomInset,
                cursor: 'ew-resize',
                height: timeAxisAboveIndicators
                  ? timeAxisHeight
                  : TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
                left: CHART_HORIZONTAL_PADDING,
                position: 'absolute',
                touchAction: trackPointerInteraction ? 'none' : 'pan-y',
                userSelect: 'none',
                width: plotWidth,
                zIndex: 1,
              }}
            />
          ) : null}
          {chartSettings.options.yAxis && measuredPriceAxisWidth > 0 ? (
            <div
              data-testid={
                testID ? `${testID}-price-axis-interaction` : undefined
              }
              onDoubleClick={handlePriceScaleDoubleClick}
              onLostPointerCapture={finishPriceScalePointerDrag}
              onPointerCancel={finishPriceScalePointerDrag}
              onPointerDown={handlePriceScalePointerDown}
              onPointerEnter={handlePriceScalePointerEnter}
              onPointerLeave={clearLiquidationMapPointer}
              onPointerMove={handlePriceAxisPointerMove}
              onPointerUp={finishPriceScalePointerDrag}
              style={{
                bottom: measuredMainChartBottomInset,
                cursor: 'ns-resize',
                position: 'absolute',
                right: liquidationMapAxisInset,
                top: 0,
                touchAction: 'none',
                userSelect: 'none',
                width: Math.max(
                  0,
                  measuredPriceAxisWidth - liquidationMapAxisInset,
                ),
                zIndex: 1,
              }}
            />
          ) : null}
          {chartSettings.options.yAxis && measuredPriceAxisWidth > 0
            ? subIndicatorPriceAxisLayouts.map((layout) => {
                const model = subIndicatorPriceScales[layout.pane.instanceId];
                return model ? (
                  <TradingViewNativeSubIndicatorPriceAxis
                    key={layout.pane.instanceId}
                    backgroundColor={background}
                    height={layout.height}
                    isLogScaleAvailable={isTradingViewNativeLogPriceScaleAvailable(
                      getTradingViewNativeSubIndicatorAutoPriceRange({
                        pane: layout.pane,
                        startIndex: 0,
                        endIndex: pointCount,
                      }),
                    )}
                    model={model}
                    onActivate={handlePriceScalePointerLeave}
                    renderCurrentChart={renderCurrentChart}
                    renderWithCrosshairHidden={renderWithCrosshairHidden}
                    testID={`${testID ?? 'trading-view-native-canvas'}-indicator-price-axis-${layout.pane.instanceId}`}
                    top={layout.top}
                    width={measuredPriceAxisWidth}
                    wheelHandlers={subIndicatorWheelHandlers}
                  />
                ) : null;
              })
            : null}
          {/* Only in the empty corner where the price axis meets the time
              axis. Without a price axis every edge of the plot and the axis
              hold controls of their own, so a double click is the way. */}
          {maximize &&
          measuredChartWidth > 0 &&
          chartSettings.options.yAxis &&
          measuredPriceAxisWidth > 0 ? (
            <TradingViewNativeMaximizeButton
              backgroundColor={background}
              bottom={timeAxisBottomInset}
              isMaximized={maximize.isMaximized}
              onPress={toggleMaximize}
              priceAxisWidth={measuredPriceAxisWidth}
              testID={testID}
              timeAxisHeight={timeAxisHeight}
            />
          ) : null}
          {showNavigationControls && plotWidth > 0 ? (
            <TradingViewNativeNavigationControls
              backgroundColor={background}
              chartWidth={plotWidth}
              isResetVisible={isTradingViewNativeNavigationResetAvailable({
                chartWidth: measuredChartWidth,
                isAutoScale,
                pointCount,
                viewport: viewportState,
              })}
              isVisible={
                (isMobileLayout || isNavigationHotZoneHovered) && pointCount > 0
              }
              isMobileLayout={isMobileLayout}
              onAction={handleNavigationAction}
              timeAxisHeight={navigationBottomInset}
              testID={testID}
            />
          ) : null}
          {hoveredCompareSeries &&
          hoveredCompareLegend &&
          onCompareLegendAction ? (
            <TradingViewNativeCompareLegendActions
              // One card per symbol. When a redraw moves another symbol's row
              // under the pointer, the card is replaced, so a menu opened for
              // the first symbol closes instead of acting on the second.
              key={hoveredCompareLegend.key}
              borderColor={theme.borderSubdued.val}
              hidden={Boolean(hoveredCompareSeries.hidden)}
              mode={hoveredCompareSeries.mode}
              onAction={handleCompareLegendAction}
              onLeave={handleCompareLegendLeave}
              region={hoveredCompareLegend}
            />
          ) : null}
          {chartSettings.options.yAxis && measuredPriceAxisWidth > 0 ? (
            <TradingViewNativePriceScaleControls
              backgroundColor={background}
              isAutoScale={isAutoScale}
              isLogScaleAvailable={isLogScaleAvailable}
              isVisible={isPriceAxisHovered}
              mainChartBottomInset={measuredMainChartBottomInset}
              onAutoScalePress={handleAutoScalePress}
              onLogScalePress={handleLogScalePress}
              priceAxisWidth={measuredPriceAxisWidth}
              priceScaleMode={priceScaleMode}
              rightInset={liquidationMapAxisInset}
              testID={testID}
            />
          ) : null}
        </Stack>
        {shownCompareAxisWidth > 0 ? (
          <canvas
            ref={compareAxisCanvasRef}
            data-testid={`${testID ?? 'trading-view-native-canvas'}-compare-axis`}
            // Not the plot: on its own it is no picture of the chart for a
            // layout switch to keep.
            data-chart-axis=""
            style={{
              display: 'block',
              flexShrink: 0,
              height: '100%',
              opacity: isSwitchingInterval ? SWITCHING_INTERVAL_OPACITY : 1,
              width: shownCompareAxisWidth,
            }}
          />
        ) : null}
        {drawingsEnabled && drawingController.state.panel ? (
          <ChartInspector controller={drawingController} />
        ) : null}
      </div>
    );
  },
);

TradingViewNativeChart.displayName = 'TradingViewNativeChart';
