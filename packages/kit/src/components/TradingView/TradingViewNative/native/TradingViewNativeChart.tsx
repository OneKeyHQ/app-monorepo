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

import {
  Canvas,
  FontWeight,
  Picture,
  type SkSVG,
  Skia,
  useTypeface,
} from '@shopify/react-native-skia';
import { Image, PixelRatio } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  makeMutable,
  useAnimatedReaction,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { Stack, useTheme, useThemeName } from '@onekeyhq/components';
import { useChartTypeface } from '@onekeyhq/kit/src/components/LightweightChart/native/useChartTypeface';
import RNFS from '@onekeyhq/shared/src/modules3rdParty/react-native-fs';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getDateFormatTemplate } from '@onekeyhq/shared/src/utils/dateUtils';

import {
  TRADING_VIEW_NATIVE_SWITCHING_INTERVAL_OPACITY as SWITCHING_INTERVAL_OPACITY,
  TRADING_VIEW_NATIVE_AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_LEGEND_FONT_SIZE,
  TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
  TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
  TRADING_VIEW_NATIVE_TRADING_LINE_LABEL_FONT_SIZE,
  TRADING_VIEW_NATIVE_WATERMARK_DARK_OPACITY as WATERMARK_DARK_OPACITY,
  TRADING_VIEW_NATIVE_WATERMARK_LIGHT_OPACITY as WATERMARK_LIGHT_OPACITY,
} from '../chartConstants';
import { useIndicatorPanes } from '../indicatorPanes/useIndicatorPanes';
import { TradingViewNativeChartActiveContext } from '../TradingViewNativeChartActiveContext';
import { TradingViewNativeChartReadyContext } from '../TradingViewNativeChartReadyContext';
import { getTradingViewNativeChartComponentPriceAxisLabel } from '../utils/chartComponentTree';
import { getTradingViewNativeIndicatorPriceAxisLabel } from '../utils/chartIndicators';
import {
  getTradingViewNativeChartWidth,
  getTradingViewNativeCurrentPriceAxisLabel,
  getTradingViewNativePriceAxisLabel,
  getTradingViewNativePriceAxisWidth,
  getTradingViewNativeScaledPriceAxisLabel,
} from '../utils/chartLayout';
import { getTradingViewNativeVolumeAxisLabel } from '../utils/chartLegend';
import { isTradingViewNativeNavigationResetAvailable } from '../utils/chartNavigation';
import {
  getTradingViewNativeChartRuntimeVisiblePointRange,
  getTradingViewNativeViewportRequestEvent,
  reduceTradingViewNativeChartRuntime,
} from '../utils/chartRuntime';
import { getTradingViewNativeRenderDataRevision } from '../utils/chartType';
import {
  getTradingViewNativeDataUpdateMetadata,
  getTradingViewNativeGestureStartOffsetAfterDataUpdate,
  getTradingViewNativePanStartOffsetAfterViewportPreservation,
} from '../utils/chartViewport';
import { getTradingViewNativeMainPriceRange } from '../utils/mainPriceRange';
import { isTradingViewNativeLogPriceScaleAvailable } from '../utils/priceScale';
import {
  PRICE_SCALE_CONTROL_NATIVE_SIZING,
  getTradingViewNativePriceScaleControlsMinimumAxisWidth,
} from '../utils/priceScaleControls';
import {
  applyTradingViewNativeSubIndicatorPriceScales,
  getTradingViewNativeScaledSubIndicatorAxisLabel,
} from '../utils/subIndicatorPriceScale';
import {
  type ITradingViewNativeSubIndicatorRenderPane,
  getTradingViewNativeSubIndicatorAxisLabel,
  getTradingViewNativeVisibleSubIndicatorPaneCount,
} from '../utils/subIndicatorRender';

import {
  type ITradingViewNativeChartRuntime,
  type ITradingViewNativeChartSize,
  createTradingViewNativeChartRuntime,
  navigateTradingViewNativeChartRuntime,
  resizeTradingViewNativeChartRuntime,
  shouldHoldTradingViewNativeSubIndicatorResize,
} from './chartRuntime';
import {
  applyTradingViewNativeSubIndicatorLatestPaneValues,
  getTradingViewNativeSubIndicatorPanesStructureKey,
  getTradingViewNativeSubIndicatorPanesUpdate,
  shouldReplaceTradingViewNativeChartPoints,
  shouldReplaceTradingViewNativeIndicatorSeries,
} from './chartRuntimeData';
import {
  createTradingViewNativeSkiaFontForText,
  createTradingViewNativeSkiaPicture,
  createTradingViewNativeSkiaResources,
  getTradingViewNativeSkiaLegendText,
} from './chartSkiaRenderer';
import {
  getInterTabularFigures,
  getTradingViewNativeSkiaDigitMetrics,
  getTradingViewNativeSkiaPriceAxisLabelWidth,
} from './chartSkiaText';
import { NativeDrawingToolbar } from './NativeDrawingToolbar';
import { TradingViewNativeNavigationControls } from './TradingViewNativeNavigationControls';
import { TradingViewNativePriceScaleControls } from './TradingViewNativePriceScaleControls';
import { useNativeChartDrawings } from './useNativeChartDrawings';
import { useSkiaDerivedValue } from './useSkiaDerivedValue';
import { useTradingViewNativeChartGestures } from './useTradingViewNativeChartGestures';
import { useTradingViewNativeNavigationVisibility } from './useTradingViewNativeNavigationVisibility';
import { useTradingViewNativePriceScale } from './useTradingViewNativePriceScale';

import type { ITradingViewNativeChartProps } from '../TradingViewNativeChart.types';
import type { ITradingViewNativeNavigationAction } from '../utils/chartNavigation';
import type { LayoutChangeEvent } from 'react-native';

const SYSTEM_FONT_FAMILY = platformEnv.isNativeAndroid
  ? 'sans-serif'
  : 'System';
const PRICE_AXIS_FONT_SOURCE =
  require('@onekeyhq/components/src/hocs/Provider/fonts/fallback/Inter-Regular.ttf') as number;
const PRICE_AXIS_FONT_URI = Image.resolveAssetSource(
  PRICE_AXIS_FONT_SOURCE,
)?.uri;

let cachedWatermarkSvg: SkSVG | null = null;
let watermarkSvgLoadPromise: Promise<SkSVG | null> | null = null;

function readOneKeyWatermarkSvgXml(): Promise<string> {
  if (!RNFS) {
    return Promise.resolve('');
  }
  if (platformEnv.isNativeAndroid) {
    return RNFS.readFileAssets('icons/LogoIllus.svg', 'utf8');
  }
  if (RNFS.MainBundlePath) {
    return RNFS.readFile(
      `${RNFS.MainBundlePath}/OneKeyIcons.bundle/LogoIllus.svg`,
      'utf8',
    );
  }
  return Promise.resolve('');
}

function loadOneKeyWatermarkSvg(): Promise<SkSVG | null> {
  if (cachedWatermarkSvg) {
    return Promise.resolve(cachedWatermarkSvg);
  }
  if (!watermarkSvgLoadPromise) {
    watermarkSvgLoadPromise = readOneKeyWatermarkSvgXml()
      .then((svgXml) => {
        if (!svgXml) return null;
        cachedWatermarkSvg = Skia.SVG.MakeFromString(svgXml);
        return cachedWatermarkSvg;
      })
      .catch(() => null)
      .finally(() => {
        watermarkSvgLoadPromise = null;
      });
  }
  return watermarkSvgLoadPromise;
}

function useOneKeyWatermarkSvg(): SkSVG | null {
  const [svg, setSvg] = useState<SkSVG | null>(() => cachedWatermarkSvg);
  useEffect(() => {
    if (svg) return;
    let cancelled = false;
    void loadOneKeyWatermarkSvg().then((loaded) => {
      if (!cancelled && loaded) {
        setSvg(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [svg]);
  return svg;
}
// Fallback for a canvas size that never matches the pane count.
const SUB_INDICATOR_RESIZE_HOLD_TIMEOUT_MS = 300;

type IChartHistory = Pick<
  ITradingViewNativeChartRuntime,
  'points' | 'indicatorSeries' | 'subIndicatorPanes'
>;

const EMPTY_SUB_INDICATOR_PANES: readonly ITradingViewNativeSubIndicatorRenderPane[] =
  [];
export const TradingViewNativeChart = memo(
  ({
    drawingStorageKey,
    indicatorPanesStorageKey,
    loadDrawingHistory,
    restoreDrawingColor,
    enableDrawings = false,
    enableNavigationControls = true,
    prioritizePageScroll = false,
    candleIntervalSeconds,
    candleTimeMode = 'calendar',
    chartComponents,
    onInteractionChange,
    onCrosshairVisibleChange,
    onSkiaError,
    chartSettings,
    chartType,
    chartPictureVersion,
    extendTimeAxisBorderToCanvasEdge = false,
    currentPriceLabel,
    priceAxisDecimalPlaces,
    priceDecimalPlaces,
    hasVolume,
    indicatorSeries,
    indicatorSeriesSettingsKey,
    initialRightOffset,
    defaultPriceRangeScale,
    initialZoomScale,
    isMobileLayout = false,
    resizesWithSubIndicatorPanes = false,
    isSwitchingInterval,
    locale,
    priceAxisFontSize = TRADING_VIEW_NATIVE_AXIS_FONT_SIZE,
    priceAxisTickCount,
    marketDetailLayout = false,
    holdToInspect = marketDetailLayout,
    compactPriceLabels,
    showLegend = true,
    showPriceLegend = true,
    timeAxisFontSize = TRADING_VIEW_NATIVE_AXIS_FONT_SIZE,
    timeAxisHeight = TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
    timeAxisBorderWidth,
    onChartDrawn,
    onChartWidthChange,
    onSubIndicatorSettingsPress,
    onViewportRequestApplied,
    onVisiblePointRangeChange,
    candleLabels,
    points,
    zeroVolumeIsMissing,
    subIndicatorPanes: inputSubIndicatorPanes = EMPTY_SUB_INDICATOR_PANES,
    testID,
    viewportRequest,
    runtimeRef,
  }: ITradingViewNativeChartProps & { onSkiaError?: () => void }) => {
    const dateFormatTemplate = getDateFormatTemplate(locale);
    const indicatorPanes = useIndicatorPanes(
      inputSubIndicatorPanes,
      indicatorPanesStorageKey ?? drawingStorageKey,
    );
    const { panes: subIndicatorPanes } = indicatorPanes;
    const [chartSize, setChartSize] = useState<ITradingViewNativeChartSize>({
      height: 0,
      width: 0,
    });
    const canvasSize = useSharedValue({ width: 0, height: 0 });
    const resizesWithSubIndicatorPanesValue = useSharedValue(
      resizesWithSubIndicatorPanes,
    );
    useEffect(() => {
      resizesWithSubIndicatorPanesValue.value = resizesWithSubIndicatorPanes;
    }, [resizesWithSubIndicatorPanes, resizesWithSubIndicatorPanesValue]);
    const isActive = useContext(TradingViewNativeChartActiveContext);
    const onChartReady = useContext(TradingViewNativeChartReadyContext);
    const [chartWidth, setChartWidth] = useState(0);
    const subIndicatorPanesStructureKey =
      getTradingViewNativeSubIndicatorPanesStructureKey(subIndicatorPanes);
    const renderDataRevision = getTradingViewNativeRenderDataRevision({
      chartPictureVersion,
      chartType,
    });
    const [chartSession] = useState(() => {
      const previousSession = runtimeRef?.current;
      const runtime = makeMutable(
        createTradingViewNativeChartRuntime({
          candleIntervalSeconds,
          candleTimeMode,
          chartComponents,
          chartSettings,
          chartType,
          currentPriceLabel,
          hasVolume,
          indicatorSeries,
          initialRightOffset,
          initialZoomScale,
          defaultPriceRangeScale,
          points,
          subIndicatorPanes,
        }),
      );
      const session = { runtime, decayOffset: makeMutable(0) };
      if (previousSession) {
        // The fullscreen layer keeps the inline canvas mounted underneath.
        // Keep their sizes independent and transfer the viewport on the UI
        // runtime without deserializing the candle history back into JS.
        scheduleOnUI(() => {
          'worklet';
          runtime.value = {
            ...previousSession.runtime.value,
            size: { width: 0, height: 0 },
          };
          session.decayOffset.value = previousSession.decayOffset.value;
        });
      }
      if (runtimeRef) {
        runtimeRef.current = session;
      }
      return session;
    });
    const { runtime: chartRuntime, decayOffset } = chartSession;
    useLayoutEffect(() => {
      if (!isActive || !runtimeRef || runtimeRef.current === chartSession)
        return;
      const previous = runtimeRef.current;
      runtimeRef.current = chartSession;
      if (!previous) return;
      // Returning to the retained inline canvas must not paint an empty frame.
      scheduleOnUI(() => {
        'worklet';
        const size = chartRuntime.value.size;
        chartRuntime.value = { ...previous.runtime.value, size };
        decayOffset.value = previous.decayOffset.value;
      });
    }, [chartRuntime, chartSession, decayOffset, isActive, runtimeRef]);
    const {
      controller: drawingController,
      drawings,
      drawingText,
      projection: drawingProjection,
      gesture: drawingGesture,
      pointerId: drawingPointerId,
    } = useNativeChartDrawings({
      enabled: enableDrawings,
      points,
      indicatorSeries,
      subIndicatorPanes,
      storageKey: drawingStorageKey,
      loadHistory: loadDrawingHistory,
      restoreColor: restoreDrawingColor,
      candleIntervalSeconds,
      priceDecimalPlaces,
      chartRuntime,
      decayOffset,
    });
    const interactionMounted = useRef(true);
    const interactionState = useRef({
      gestures: false,
      drawings: false,
      drawingTool: false,
      priceScale: false,
    });
    const reportInteraction = useCallback(
      (
        source: 'gestures' | 'drawings' | 'drawingTool' | 'priceScale',
        active: boolean,
      ) => {
        if (!interactionMounted.current) return;
        interactionState.current[source] = active;
        onInteractionChange?.(
          Object.values(interactionState.current).some(Boolean),
        );
      },
      [onInteractionChange],
    );
    const handleGestureInteraction = useCallback(
      (active: boolean) => reportInteraction('gestures', active),
      [reportInteraction],
    );
    const handleDrawingInteraction = useCallback(
      (active: boolean) => reportInteraction('drawings', active),
      [reportInteraction],
    );
    const showNavigationControls =
      enableNavigationControls && chartSettings.options.navigationButtons;
    const {
      handleChartDragStart: handleNavigationChartDragStart,
      handleControlPress: handleNavigationControlPress,
      isVisible: isNavigationVisible,
      tapGesture: navigationTapGesture,
    } = useTradingViewNativeNavigationVisibility(showNavigationControls);
    const handlePriceScaleInteraction = useCallback(
      (active: boolean) => {
        // Dragging the price axis rescales the chart like a content drag.
        if (active) handleNavigationChartDragStart();
        reportInteraction('priceScale', active);
      },
      [handleNavigationChartDragStart, reportInteraction],
    );
    useAnimatedReaction(
      () => drawingPointerId.value !== null,
      (active, previous) => {
        if (onInteractionChange && active !== previous)
          scheduleOnRN(handleDrawingInteraction, active);
      },
      [drawingPointerId, handleDrawingInteraction, onInteractionChange],
    );
    useEffect(() => {
      interactionMounted.current = true;
      return () => {
        interactionMounted.current = false;
        onInteractionChange?.(false);
      };
    }, [onInteractionChange]);
    useAnimatedReaction(
      () => chartRuntime.value.crosshair.visible,
      (visible, previous) => {
        if (onCrosshairVisibleChange && visible !== (previous ?? false))
          scheduleOnRN(onCrosshairVisibleChange, visible);
      },
      [chartRuntime, onCrosshairVisibleChange],
    );
    useEffect(
      () => () => onCrosshairVisibleChange?.(false),
      [onCrosshairVisibleChange],
    );
    useEffect(() => {
      reportInteraction(
        'drawingTool',
        enableDrawings && drawingController.state.tool !== 'cursor',
      );
    }, [enableDrawings, drawingController.state.tool, reportInteraction]);
    useEffect(() => () => cancelAnimation(decayOffset), [decayOffset]);
    const previousLatestTimestampRef = useRef<number | undefined>(
      points[points.length - 1]?.t,
    );
    const previousPictureInputRef = useRef({
      candleIntervalSeconds,
      indicatorSeriesKey: indicatorSeries.map((series) => series.key).join('|'),
      indicatorSeriesSettingsKey,
      // A remounted canvas reconciles all data while retaining the shared viewport.
      pointCount: -1,
      renderDataRevision,
      subIndicatorPanesStructureKey,
    });
    const appliedViewportRequestRef = useRef({
      chartWidth: 0,
      requestId: 0,
    });
    const theme = useTheme();
    const themeName = useThemeName();
    const indicatorTypeface = useChartTypeface();
    const pixelRatio = PixelRatio.get();
    // At the canvas edge, let the measured native view own both borders.
    const frameBottomTimeAxis = !subIndicatorPanes.some(
      (pane) => pane.isVisible,
    );
    const priceAxisTypeface = useTypeface(PRICE_AXIS_FONT_URI ?? null);
    const watermarkSvg = useOneKeyWatermarkSvg();
    const background = chartSettings.background.colors[0];
    const grid = chartSettings.grid.horizontalColor;
    const timeAxisBorder = theme.border.val;
    const axisText = theme.textSubdued.val;
    const badgeBackground = theme.bgStrong.val;
    const dexBackground = theme.bgInfo.val;
    const dexText = theme.textInfo.val;
    const line = theme.text.val;
    const downColor = chartSettings.candles.body.downColor;
    const upColor = chartSettings.candles.body.upColor;
    const watermarkOpacity =
      themeName === 'dark' ? WATERMARK_DARK_OPACITY : WATERMARK_LIGHT_OPACITY;
    const scenePaletteInput = useMemo(
      () => ({
        colors: {
          axisText,
          badgeBackground,
          dexBackground,
          dexText,
          background,
          down: downColor,
          grid,
          line,
          timeAxisBorder,
          up: upColor,
        },
        watermarkOpacity,
      }),
      [
        axisText,
        badgeBackground,
        dexBackground,
        dexText,
        background,
        downColor,
        grid,
        line,
        timeAxisBorder,
        upColor,
        watermarkOpacity,
      ],
    );
    // A theme switch repaints native views with its commit, but restarting the
    // Skia mappers waits for the passive effects of the whole re-rendered app,
    // leaving the canvas on the previous theme. The mappers observe this value
    // instead, so the palette reaches the UI runtime from the layout phase.
    const scenePalette = useSharedValue(scenePaletteInput);
    const pushedScenePaletteRef = useRef(scenePaletteInput);
    useLayoutEffect(() => {
      if (pushedScenePaletteRef.current === scenePaletteInput) return;
      pushedScenePaletteRef.current = scenePaletteInput;
      scenePalette.value = scenePaletteInput;
    }, [scenePalette, scenePaletteInput]);
    const pointCount = points.length;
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
    const isLogScaleAvailable =
      isTradingViewNativeLogPriceScaleAvailable(autoPriceRange);
    // Ticks, the crosshair, and the latest close all fit the axis display precision.
    const axisLabelDecimalPlaces = priceAxisDecimalPlaces ?? priceDecimalPlaces;
    const widestPriceLabel = useMemo(
      () => getTradingViewNativePriceAxisLabel(points, axisLabelDecimalPlaces),
      [axisLabelDecimalPlaces, points],
    );
    const widestChartComponentPriceLabel = useMemo(
      () =>
        getTradingViewNativeChartComponentPriceAxisLabel(
          chartComponents,
          priceDecimalPlaces,
        ),
      [chartComponents, priceDecimalPlaces],
    );
    const widestIndicatorPriceLabel = useMemo(
      () => getTradingViewNativeIndicatorPriceAxisLabel(indicatorSeries),
      [indicatorSeries],
    );
    const widestVolumeLabel = useMemo(
      () => (hasVolume ? getTradingViewNativeVolumeAxisLabel(points) : ''),
      [hasVolume, points],
    );
    const widestSubIndicatorLabel = useMemo(
      () => getTradingViewNativeSubIndicatorAxisLabel(subIndicatorPanes),
      [subIndicatorPanes],
    );
    const legendText = useMemo(
      () =>
        getTradingViewNativeSkiaLegendText({ candleLabels, chartComponents }),
      [candleLabels, chartComponents],
    );
    const legendFont = useMemo(
      () =>
        createTradingViewNativeSkiaFontForText({
          fontFamily: SYSTEM_FONT_FAMILY,
          fontSize: TRADING_VIEW_NATIVE_LEGEND_FONT_SIZE,
          locale,
          requiredText: legendText,
        }),
      [legendText, locale],
    );
    // Resolve a real semibold face; native Skia's setEmbolden reads a number
    // despite its boolean TypeScript signature.
    const tradingLineLabelFont = useMemo(
      () =>
        createTradingViewNativeSkiaFontForText({
          fontFamily: SYSTEM_FONT_FAMILY,
          fontSize: TRADING_VIEW_NATIVE_TRADING_LINE_LABEL_FONT_SIZE,
          fontWeight: FontWeight.SemiBold,
          locale,
          requiredText: legendText,
        }),
      [legendText, locale],
    );
    const resources = useSkiaDerivedValue(
      () => {
        'worklet';
        return createTradingViewNativeSkiaResources({
          colors: scenePalette.value.colors,
          fontFamily: SYSTEM_FONT_FAMILY,
          legendFont,
          priceAxisTypeface,
          tabularFigures: true,
          priceAxisFontSize,
          timeAxisFont: indicatorTypeface
            ? Skia.Font(indicatorTypeface, timeAxisFontSize)
            : undefined,
          timeAxisFontSize,
          timeAxisBorderWidth,
          tradingLineLabelFont,
          watermarkSvg,
        });
      },
      [scenePalette],
      [
        indicatorTypeface,
        legendFont,
        priceAxisTypeface,
        priceAxisFontSize,
        scenePalette,
        timeAxisFontSize,
        timeAxisBorderWidth,
        tradingLineLabelFont,
        watermarkSvg,
      ],
      onSkiaError,
    );
    const priceAxisDigitMetrics = useSkiaDerivedValue(
      () => {
        'worklet';
        return getTradingViewNativeSkiaDigitMetrics(
          resources.value.fonts.priceAxis,
        );
      },
      [resources],
      [],
      onSkiaError,
    );
    const priceAxisWidth = useSkiaDerivedValue(
      () => {
        'worklet';
        if (!chartSettings.options.yAxis) {
          return 0;
        }
        const measuredPriceAxisFont = resources.value.fonts.priceAxis;
        const measureCandidateLabel = (label: string) => {
          'worklet';

          return getTradingViewNativeSkiaPriceAxisLabelWidth(
            resources.value.tabularFigures &&
              resources.value.legendSubscriptFont
              ? getInterTabularFigures(label)
              : label,
            measuredPriceAxisFont,
            priceAxisDigitMetrics.value,
          );
        };
        const priceRange =
          chartRuntime.value.pinnedPriceRange ?? autoPriceRange;
        const scaledPriceLabelWidth = measureCandidateLabel(
          priceRange
            ? getTradingViewNativeScaledPriceAxisLabel({
                autoPriceRange: priceRange,
                baseLabel: widestPriceLabel,
                priceDecimalPlaces: axisLabelDecimalPlaces,
                priceRangeScale: chartRuntime.value.priceRangeScale,
                priceScaleMode: chartRuntime.value.priceScaleMode,
              })
            : widestPriceLabel,
        );
        const scaledSubIndicatorLabelWidth = measureCandidateLabel(
          getTradingViewNativeScaledSubIndicatorAxisLabel(
            chartRuntime.value.subIndicatorPanes,
            chartRuntime.value.subIndicatorPriceScales,
          ),
        );
        return getTradingViewNativePriceAxisWidth({
          currentPriceLabelWidth: measureCandidateLabel(
            chartSettings.options.latestPrice
              ? getTradingViewNativeCurrentPriceAxisLabel(
                  currentPriceLabel,
                  axisLabelDecimalPlaces,
                )
              : '',
          ),
          minimumWidth: getTradingViewNativePriceScaleControlsMinimumAxisWidth(
            PRICE_SCALE_CONTROL_NATIVE_SIZING,
          ),
          widestPriceLabelWidth: Math.max(
            measureCandidateLabel(widestPriceLabel),
            measureCandidateLabel(widestChartComponentPriceLabel),
            scaledPriceLabelWidth,
            measureCandidateLabel(widestIndicatorPriceLabel),
            measureCandidateLabel(widestSubIndicatorLabel),
            scaledSubIndicatorLabelWidth,
            0,
          ),
          widestVolumeLabelWidth: measureCandidateLabel(widestVolumeLabel),
        });
      },
      [chartRuntime, priceAxisDigitMetrics, resources],
      [
        autoPriceRange,
        axisLabelDecimalPlaces,
        chartRuntime,
        chartSettings.options.latestPrice,
        chartSettings.options.yAxis,
        currentPriceLabel,
        priceAxisDigitMetrics,
        resources,
        widestChartComponentPriceLabel,
        widestIndicatorPriceLabel,
        widestPriceLabel,
        widestSubIndicatorLabel,
        widestVolumeLabel,
      ],
      onSkiaError,
    );

    const picture = useSkiaDerivedValue(
      () => {
        'worklet';
        // Draw against this frame's canvas bounds, before the gesture runtime's
        // resize reaction catches up. Otherwise rotation exposes an old-sized scene.
        // A pane-sized mismatch keeps the runtime size until its panes arrive.
        const canvasBounds = {
          width: Math.round(canvasSize.value.width),
          height: Math.round(canvasSize.value.height),
        };
        const runtime = shouldHoldTradingViewNativeSubIndicatorResize({
          canvasSize: canvasBounds,
          enabled: resizesWithSubIndicatorPanesValue.value,
          runtimeSize: chartRuntime.value.size,
        })
          ? chartRuntime.value
          : resizeTradingViewNativeChartRuntime(
              chartRuntime.value,
              canvasBounds,
              priceAxisWidth.value,
            );
        return createTradingViewNativeSkiaPicture({
          dateFormatTemplate,
          drawings: enableDrawings ? drawings.value : undefined,
          drawingText,
          onScene: (scene) => {
            if (!enableDrawings) return;
            drawingProjection.value = {
              layout: scene.layout ?? null,
              viewport: scene.viewport,
              pointIndex: scene.crosshairPointIndex,
            };
          },
          candleIntervalSeconds: runtime.candleIntervalSeconds,
          candleTimeMode: runtime.candleTimeMode,
          chartComponents: runtime.chartComponents,
          chartSettings: runtime.chartSettings,
          chartType: runtime.chartType,
          crosshair: runtime.crosshair,
          timeAxisAboveIndicators: true,
          drawTimeAxisBorders: !frameBottomTimeAxis,
          pixelRatio,
          extendTimeAxisBorderToCanvasEdge,
          currentPriceLabel: runtime.currentPriceLabel,
          priceAxisDecimalPlaces,
          priceDecimalPlaces,
          hasVolume: runtime.hasVolume,
          height: runtime.size.height,
          candleLabels,
          indicatorSeries: runtime.indicatorSeries,
          isMobileLayout,
          pinnedPriceRange: runtime.pinnedPriceRange,
          points: runtime.points,
          priceAxisWidth: priceAxisWidth.value,
          priceAxisTickCount,
          priceAxisFontSize,
          priceRangeScale: runtime.priceRangeScale,
          priceScaleMode: runtime.priceScaleMode,
          resources: resources.value,
          marketDetailLayout,
          compactPriceLabels,
          showLegend,
          showPriceLegend,
          subIndicatorPanes: applyTradingViewNativeSubIndicatorPriceScales(
            runtime.subIndicatorPanes,
            runtime.subIndicatorPriceScales,
          ),
          timeAxisFontSize,
          timeAxisHeight,
          viewport: runtime.viewport,
          watermarkOpacity: scenePalette.value.watermarkOpacity,
          width: runtime.size.width,
          zeroVolumeIsMissing,
        });
      },
      [
        canvasSize,
        chartRuntime,
        drawings,
        priceAxisWidth,
        resources,
        resizesWithSubIndicatorPanesValue,
        scenePalette,
      ],
      [
        candleLabels,
        dateFormatTemplate,
        priceAxisDecimalPlaces,
        priceDecimalPlaces,
        enableDrawings,
        drawingText,
        frameBottomTimeAxis,
        pixelRatio,
        extendTimeAxisBorderToCanvasEdge,
        isMobileLayout,
        priceAxisFontSize,
        priceAxisTickCount,
        priceAxisWidth,
        resources,
        marketDetailLayout,
        compactPriceLabels,
        scenePalette,
        showLegend,
        showPriceLegend,
        timeAxisFontSize,
        timeAxisHeight,
        zeroVolumeIsMissing,
      ],
      onSkiaError,
    );

    useAnimatedReaction(
      () =>
        onChartReady
          ? { size: canvasSize.value, picture: picture.value }
          : null,
      (current, previous) => {
        if (
          !onChartReady ||
          !current ||
          current.size.width <= 0 ||
          current.size.height <= 0 ||
          (previous?.size.width === current.size.width &&
            previous.size.height === current.size.height)
        ) {
          return;
        }
        // Let Skia submit the picture before revealing the native screen.
        requestAnimationFrame(() => {
          if (
            canvasSize.value.width === current.size.width &&
            canvasSize.value.height === current.size.height
          ) {
            scheduleOnRN(onChartReady);
          }
        });
      },
      [onChartReady],
    );

    useAnimatedReaction(
      () =>
        Boolean(onChartDrawn) &&
        canvasSize.value.width > 0 &&
        canvasSize.value.height > 0 &&
        chartRuntime.value.points.length > 0,
      (isDrawn, wasDrawn) => {
        if (!onChartDrawn || !isDrawn || wasDrawn) return;
        // Skia submits the picture before the next frame.
        requestAnimationFrame(() => scheduleOnRN(onChartDrawn, Date.now()));
      },
      [onChartDrawn],
    );

    const handleChartWidthChange = useCallback((nextChartWidth: number) => {
      setChartWidth((currentChartWidth) =>
        currentChartWidth === nextChartWidth
          ? currentChartWidth
          : nextChartWidth,
      );
    }, []);

    const handleVisiblePointRangeChange = useCallback(
      (
        startIndex: number,
        endIndex: number,
        followsLive: boolean,
        centerIndex: number,
      ) => {
        onVisiblePointRangeChange?.({
          centerIndex,
          endIndex,
          followsLive,
          startIndex,
        });
      },
      [onVisiblePointRangeChange],
    );

    useLayoutEffect(() => {
      scheduleOnUI(() => {
        'worklet';

        const runtime = chartRuntime.value;
        const nextRuntime = chartSettings.options.crossLine
          ? runtime
          : {
              ...runtime,
              ...reduceTradingViewNativeChartRuntime(runtime, {
                type: 'crosshairHidden',
              }),
            };
        chartRuntime.value = {
          ...nextRuntime,
          chartComponents,
          chartSettings,
          currentPriceLabel,
        };
      });
    }, [chartComponents, chartRuntime, chartSettings, currentPriceLabel]);

    useAnimatedReaction(
      () => {
        const runtime = chartRuntime.value;
        const nextChartWidth = getTradingViewNativeChartWidth(
          runtime.size.width,
          priceAxisWidth.value,
        );
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          chartWidth: nextChartWidth,
          offset: decayOffset.value,
          pointCount: runtime.points.length,
          type: 'panMoved',
        });
        const range = getTradingViewNativeChartRuntimeVisiblePointRange({
          chartWidth: nextChartWidth,
          pointCount: runtime.points.length,
          state: nextRuntimeState,
        });
        return {
          chartWidth: nextChartWidth,
          offset: nextRuntimeState.viewport.offset,
          pointCount: runtime.points.length,
          ...range,
        };
      },
      (current, previous) => {
        'worklet';

        const runtime = chartRuntime.value;
        if (current.chartWidth !== previous?.chartWidth) {
          scheduleOnRN(handleChartWidthChange, current.chartWidth);
        }
        if (runtime.viewport.offset !== current.offset) {
          const nextRuntimeState = reduceTradingViewNativeChartRuntime(
            runtime,
            {
              chartWidth: current.chartWidth,
              offset: current.offset,
              pointCount: current.pointCount,
              type: 'panMoved',
            },
          );
          chartRuntime.value = {
            ...runtime,
            ...nextRuntimeState,
          };
        }
        if (
          current.chartWidth > 0 &&
          current.pointCount > 0 &&
          (current.chartWidth !== previous?.chartWidth ||
            current.followsLive !== previous?.followsLive ||
            current.startIndex !== previous?.startIndex ||
            current.endIndex !== previous?.endIndex ||
            current.centerIndex !== previous?.centerIndex)
        ) {
          scheduleOnRN(
            handleVisiblePointRangeChange,
            current.startIndex,
            current.endIndex,
            current.followsLive,
            current.centerIndex,
          );
        }
      },
    );

    useLayoutEffect(() => {
      if (isActive && chartWidth > 0) onChartWidthChange?.(chartWidth);
    }, [chartWidth, isActive, onChartWidthChange]);

    const releaseSubIndicatorResizeHold = useCallback(() => {
      scheduleOnUI(() => {
        'worklet';

        const runtime = chartRuntime.value;
        const nextRuntime = resizeTradingViewNativeChartRuntime(
          runtime,
          {
            width: Math.round(canvasSize.value.width),
            height: Math.round(canvasSize.value.height),
          },
          priceAxisWidth.value,
        );
        if (nextRuntime !== runtime) {
          cancelAnimation(decayOffset);
          decayOffset.value = nextRuntime.viewport.offset;
          chartRuntime.value = nextRuntime;
        }
      });
    }, [canvasSize, chartRuntime, decayOffset, priceAxisWidth]);
    const releaseHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );
    const scheduleSubIndicatorResizeHoldRelease = useCallback(() => {
      if (releaseHoldTimerRef.current) {
        clearTimeout(releaseHoldTimerRef.current);
      }
      releaseHoldTimerRef.current = setTimeout(() => {
        releaseHoldTimerRef.current = null;
        releaseSubIndicatorResizeHold();
      }, SUB_INDICATOR_RESIZE_HOLD_TIMEOUT_MS);
    }, [releaseSubIndicatorResizeHold]);
    useEffect(
      () => () => {
        if (releaseHoldTimerRef.current) {
          clearTimeout(releaseHoldTimerRef.current);
        }
      },
      [],
    );

    useLayoutEffect(() => {
      const dataUpdateMetadata = getTradingViewNativeDataUpdateMetadata({
        points,
        previousLatestTimestamp: previousLatestTimestampRef.current,
      });
      const previousPictureInput = previousPictureInputRef.current;
      const indicatorSeriesKey = indicatorSeries
        .map((series) => series.key)
        .join('|');
      const shouldReplaceAllPoints = shouldReplaceTradingViewNativeChartPoints({
        current: {
          pointCount: points.length,
          renderDataRevision,
        },
        previous: {
          pointCount: previousPictureInput.pointCount,
          renderDataRevision: previousPictureInput.renderDataRevision,
        },
      });
      const shouldReplaceAllIndicatorSeries =
        shouldReplaceTradingViewNativeIndicatorSeries({
          current: {
            pointCount: points.length,
            renderDataRevision,
            seriesKey: indicatorSeriesKey,
            settingsKey: indicatorSeriesSettingsKey,
          },
          previous: {
            pointCount: previousPictureInput.pointCount,
            renderDataRevision: previousPictureInput.renderDataRevision,
            seriesKey: previousPictureInput.indicatorSeriesKey,
            settingsKey: previousPictureInput.indicatorSeriesSettingsKey,
          },
        });
      const subIndicatorPanesUpdate =
        getTradingViewNativeSubIndicatorPanesUpdate({
          current: {
            pointCount: points.length,
            renderDataRevision,
            structureKey: subIndicatorPanesStructureKey,
          },
          panes: subIndicatorPanes,
          previous: {
            pointCount: previousPictureInput.pointCount,
            renderDataRevision: previousPictureInput.renderDataRevision,
            structureKey: previousPictureInput.subIndicatorPanesStructureKey,
          },
        });
      previousLatestTimestampRef.current = dataUpdateMetadata.latestTimestamp;
      previousPictureInputRef.current = {
        candleIntervalSeconds,
        indicatorSeriesKey,
        indicatorSeriesSettingsKey,
        pointCount: points.length,
        renderDataRevision,
        subIndicatorPanesStructureKey: subIndicatorPanesUpdate.structureKey,
      };
      if (
        previousPictureInput.candleIntervalSeconds !== candleIntervalSeconds
      ) {
        // Pass plain chart data in one string. Worklets otherwise clones each
        // candle and indicator value individually on the JS thread.
        const history = JSON.stringify({
          points,
          indicatorSeries,
          subIndicatorPanes,
        });
        const freshRuntime = createTradingViewNativeChartRuntime({
          candleIntervalSeconds,
          candleTimeMode,
          chartComponents,
          chartSettings,
          chartType,
          currentPriceLabel,
          hasVolume,
          indicatorSeries: [],
          initialRightOffset,
          points: [],
          subIndicatorPanes: [],
        });
        scheduleOnUI(() => {
          'worklet';

          // Fullscreen handoff runs first; its runtime may already own this interval.
          if (
            chartRuntime.value.candleIntervalSeconds === candleIntervalSeconds
          ) {
            return;
          }
          const sizedRuntime = resizeTradingViewNativeChartRuntime(
            { ...freshRuntime, ...(JSON.parse(history) as IChartHistory) },
            chartRuntime.value.size,
            priceAxisWidth.value,
          );
          cancelAnimation(decayOffset);
          decayOffset.value = sizedRuntime.viewport.offset;
          chartRuntime.value = sizedRuntime;
        });
        return;
      }
      // Keep live ticks incremental. A history backfill or a settings change
      // only needs to transfer the series being replaced.
      const replacement =
        shouldReplaceAllPoints ||
        shouldReplaceAllIndicatorSeries ||
        subIndicatorPanesUpdate.replacementPanes
          ? JSON.stringify({
              points: shouldReplaceAllPoints ? points : undefined,
              indicatorSeries: shouldReplaceAllIndicatorSeries
                ? indicatorSeries
                : undefined,
              subIndicatorPanes:
                subIndicatorPanesUpdate.replacementPanes ?? undefined,
            })
          : undefined;
      const latestSubIndicatorPaneValues =
        subIndicatorPanesUpdate.latestPaneValues;
      const latestPoint = points[points.length - 1] ?? null;
      const latestIndicatorSeriesValues = indicatorSeries.map((series) => ({
        key: series.key,
        value: series.values[series.values.length - 1] ?? null,
      }));

      scheduleOnUI(() => {
        'worklet';

        const runtime = chartRuntime.value;
        const history = replacement
          ? (JSON.parse(replacement) as Partial<IChartHistory>)
          : undefined;
        const nextPoints =
          history?.points ??
          (latestPoint ? [...runtime.points.slice(0, -1), latestPoint] : []);
        const nextIndicatorSeries =
          history?.indicatorSeries ??
          runtime.indicatorSeries.map((series, index) => {
            const latestValue = latestIndicatorSeriesValues[index];
            if (!latestValue || latestValue.key !== series.key) {
              return series;
            }
            return {
              ...series,
              values: latestPoint
                ? [...series.values.slice(0, -1), latestValue.value]
                : [],
            };
          });
        const nextSubIndicatorPanes =
          history?.subIndicatorPanes ??
          applyTradingViewNativeSubIndicatorLatestPaneValues({
            hasLatestPoint: Boolean(latestPoint),
            latestPaneValues: latestSubIndicatorPaneValues,
            panes: runtime.subIndicatorPanes,
          });
        const nextChartWidth = getTradingViewNativeChartWidth(
          runtime.size.width,
          priceAxisWidth.value,
        );
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          appendedPointCount: dataUpdateMetadata.appendedPointCount,
          chartWidth: nextChartWidth,
          pointCount: nextPoints.length,
          type: 'dataUpdated',
        });
        const nextOffset = nextRuntimeState.viewport.offset;
        const offsetDelta = nextOffset - runtime.viewport.offset;
        const nextRuntime = {
          ...runtime,
          ...nextRuntimeState,
          candleIntervalSeconds,
          candleTimeMode,
          chartType,
          hasVolume,
          indicatorSeries: nextIndicatorSeries,
          panGesture: {
            ...runtime.panGesture,
            startOffset: getTradingViewNativeGestureStartOffsetAfterDataUpdate({
              currentZoomScale: runtime.viewport.zoomScale,
              offsetDelta,
              startOffset: runtime.panGesture.startOffset,
              startZoomScale: runtime.viewport.zoomScale,
            }),
          },
          pinchGesture: {
            ...runtime.pinchGesture,
            startOffset: getTradingViewNativeGestureStartOffsetAfterDataUpdate({
              currentZoomScale: runtime.viewport.zoomScale,
              offsetDelta,
              startOffset: runtime.pinchGesture.startOffset,
              startZoomScale: runtime.pinchGesture.startZoomScale,
            }),
          },
          points: nextPoints,
          subIndicatorPanes: nextSubIndicatorPanes,
          subIndicatorPriceScales: Object.fromEntries(
            Object.entries(runtime.subIndicatorPriceScales).filter(([id]) =>
              nextSubIndicatorPanes.some((pane) => pane.instanceId === id),
            ),
          ),
          timeAxisScaleGesture: {
            ...runtime.timeAxisScaleGesture,
            startOffset: getTradingViewNativeGestureStartOffsetAfterDataUpdate({
              currentZoomScale: runtime.viewport.zoomScale,
              offsetDelta,
              startOffset: runtime.timeAxisScaleGesture.startOffset,
              startZoomScale: runtime.timeAxisScaleGesture.startZoomScale,
            }),
          },
        };
        const previousPaneCount =
          getTradingViewNativeVisibleSubIndicatorPaneCount(
            runtime.subIndicatorPanes,
          );
        const nextPaneCount = getTradingViewNativeVisibleSubIndicatorPaneCount(
          nextSubIndicatorPanes,
        );
        // The mobile container changes height with the pane count. Resize the
        // picture in the same UI update, whether Skia reports the new canvas
        // size before or after it. Start from the runtime height because a held
        // canvas may already report the next size.
        const baseChartHeight =
          runtime.size.height > 0 ? runtime.size.height : chartSize.height;
        const nextChartHeight =
          resizesWithSubIndicatorPanes &&
          baseChartHeight > 0 &&
          previousPaneCount !== nextPaneCount
            ? baseChartHeight +
              (nextPaneCount - previousPaneCount) *
                TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT
            : 0;
        if (
          nextChartHeight > 0 &&
          Math.round(canvasSize.value.height) !== nextChartHeight
        ) {
          scheduleOnRN(scheduleSubIndicatorResizeHoldRelease);
        }
        const sizedRuntime =
          nextChartHeight > 0
            ? resizeTradingViewNativeChartRuntime(
                nextRuntime,
                { height: nextChartHeight, width: runtime.size.width },
                priceAxisWidth.value,
              )
            : nextRuntime;
        decayOffset.value = sizedRuntime.viewport.offset;
        chartRuntime.value = sizedRuntime;
      });
    }, [
      candleIntervalSeconds,
      candleTimeMode,
      chartComponents,
      chartSettings,
      chartSize.height,
      chartType,
      canvasSize,
      chartRuntime,
      currentPriceLabel,
      decayOffset,
      hasVolume,
      indicatorSeries,
      indicatorSeriesSettingsKey,
      initialRightOffset,
      resizesWithSubIndicatorPanes,
      scheduleSubIndicatorResizeHoldRelease,
      points,
      priceAxisWidth,
      renderDataRevision,
      subIndicatorPanes,
      subIndicatorPanesStructureKey,
    ]);

    useLayoutEffect(() => {
      if (!viewportRequest) return;
      const event = getTradingViewNativeViewportRequestEvent({
        applied: appliedViewportRequestRef.current,
        chartWidth,
        points,
        request: viewportRequest,
      });
      if (!event) {
        return;
      }

      const preserveVisibleAnchor = Boolean(
        viewportRequest.preserveVisibleAnchor,
      );
      const requestId = viewportRequest.requestId;
      appliedViewportRequestRef.current = { chartWidth, requestId };

      scheduleOnUI(() => {
        'worklet';

        const runtime = chartRuntime.value;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(
          runtime,
          event,
        );
        const nextViewport = nextRuntimeState.viewport;

        cancelAnimation(decayOffset);
        decayOffset.value = nextViewport.offset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          panGesture: {
            startOffset: preserveVisibleAnchor
              ? getTradingViewNativePanStartOffsetAfterViewportPreservation({
                  currentTranslationX: runtime.panGesture.translationX,
                  dragRatio: TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
                  preservedOffset: nextViewport.offset,
                })
              : nextViewport.offset,
            translationX: preserveVisibleAnchor
              ? runtime.panGesture.translationX
              : 0,
          },
          pinchGesture: {
            ...runtime.pinchGesture,
            currentScale: runtime.pinchGesture.isActive
              ? runtime.pinchGesture.currentScale
              : 1,
            scaleBaseline: runtime.pinchGesture.isActive
              ? runtime.pinchGesture.currentScale
              : 1,
            startOffset: nextViewport.offset,
            startZoomScale: nextViewport.zoomScale,
          },
          timeAxisScaleGesture: {
            ...runtime.timeAxisScaleGesture,
            chartWidth,
            startOffset: nextViewport.offset,
            startX: runtime.timeAxisScaleGesture.isActive
              ? runtime.timeAxisScaleGesture.currentX
              : runtime.timeAxisScaleGesture.startX,
            startZoomScale: nextViewport.zoomScale,
          },
        };
        if (onViewportRequestApplied) {
          scheduleOnRN(onViewportRequestApplied, requestId);
        }
      });
    }, [
      chartRuntime,
      chartWidth,
      decayOffset,
      onViewportRequestApplied,
      pointCount,
      points,
      viewportRequest,
    ]);

    const {
      activePaneId: priceScalePaneId,
      controlsBottomInset: priceScaleControlsBottomInset,
      mainPriceAxisLayout,
      handleAutoScalePress: handlePriceScaleAutoPress,
      handleLogScalePress: handlePriceScaleLogPress,
      handleMainPriceScaleReset,
      handlePointerLeave: handleChartPointerLeave,
      handlePointerMove: handleChartPointerMove,
      handleTouchStart: handleChartTouchStart,
      isAutoScale: isPriceScaleAuto,
      isLogScaleAvailable: isActiveLogScaleAvailable,
      isVisible: isPriceScaleControlsVisible,
      mode: priceScaleMode,
      priceAxisControlWidth,
      resetGesture: priceAxisResetGesture,
      scaleGesture: priceAxisScaleGesture,
    } = useTradingViewNativePriceScale({
      floatingPriceAxis: compactPriceLabels ?? marketDetailLayout,
      defaultPriceRangeScale,
      chartRuntime,
      chartSize,
      chartWidth,
      decayOffset,
      isEnabled: chartSettings.options.yAxis,
      isLogScaleAvailable,
      onInteractionChange: handlePriceScaleInteraction,
      priceAxisWidth,
      subIndicatorPanes,
      timeAxisHeight,
    });

    const handleNavigationAction = useCallback(
      (action: ITradingViewNativeNavigationAction) => {
        handleNavigationControlPress();
        if (action === 'reset') handleMainPriceScaleReset();
        scheduleOnUI(() => {
          'worklet';

          const nextRuntime = navigateTradingViewNativeChartRuntime(
            chartRuntime.value,
            action,
            priceAxisWidth.value,
          );
          cancelAnimation(decayOffset);
          decayOffset.value = nextRuntime.viewport.offset;
          chartRuntime.value = nextRuntime;
        });
      },
      [
        chartRuntime,
        decayOffset,
        handleMainPriceScaleReset,
        handleNavigationControlPress,
        priceAxisWidth,
      ],
    );
    const [isNavigationResetVisible, setIsNavigationResetVisible] =
      useState(false);
    useAnimatedReaction(
      () => {
        if (!showNavigationControls) return false;
        const runtime = chartRuntime.value;
        return isTradingViewNativeNavigationResetAvailable({
          chartWidth: getTradingViewNativeChartWidth(
            runtime.size.width,
            priceAxisWidth.value,
          ),
          isAutoScale: runtime.pinnedPriceRange === null,
          pointCount: runtime.points.length,
          viewport: runtime.viewport,
        });
      },
      (isVisible, previous) => {
        if (isVisible !== previous) {
          scheduleOnRN(setIsNavigationResetVisible, isVisible);
        }
      },
    );

    const chartGestures = useTradingViewNativeChartGestures({
      holdToInspect,
      prioritizePageScroll,
      chartRuntime,
      decayOffset,
      isClickInteractionEnabled: chartSettings.options.clickInteraction,
      isCrosshairEnabled: chartSettings.options.crossLine,
      isVibrationEnabled: chartSettings.options.vibration,
      onChartDragStart: handleNavigationChartDragStart,
      onInteractionChange: onInteractionChange
        ? handleGestureInteraction
        : undefined,
      onSubIndicatorSettingsPress,
      priceAxisResetGesture,
      priceAxisScaleGesture,
      priceAxisWidth,
      resources,
      timeAxisHeight,
    });
    const combinedGestures = useMemo(
      () =>
        Gesture.Simultaneous(
          enableDrawings
            ? Gesture.Exclusive(drawingGesture, chartGestures)
            : chartGestures,
          navigationTapGesture,
        ),
      [enableDrawings, drawingGesture, chartGestures, navigationTapGesture],
    );
    useAnimatedReaction(
      () => ({
        width: Math.round(canvasSize.value.width),
        height: Math.round(canvasSize.value.height),
      }),
      (nextSize) => {
        const runtime = chartRuntime.value;
        if (
          shouldHoldTradingViewNativeSubIndicatorResize({
            canvasSize: nextSize,
            enabled: resizesWithSubIndicatorPanesValue.value,
            runtimeSize: runtime.size,
          })
        ) {
          scheduleOnRN(scheduleSubIndicatorResizeHoldRelease);
          return;
        }
        const nextRuntime = resizeTradingViewNativeChartRuntime(
          runtime,
          nextSize,
          priceAxisWidth.value,
        );
        if (nextRuntime !== runtime) {
          cancelAnimation(decayOffset);
          decayOffset.value = nextRuntime.viewport.offset;
          chartRuntime.value = nextRuntime;
        }
      },
    );
    const handleChartLayout = useCallback((event: LayoutChangeEvent) => {
      const { height, width } = event.nativeEvent.layout;
      const nextSize = {
        height: Math.round(height),
        width: Math.round(width),
      };
      if (nextSize.width <= 0 || nextSize.height <= 0) {
        return;
      }
      setChartSize((currentSize) =>
        currentSize.height === nextSize.height &&
        currentSize.width === nextSize.width
          ? currentSize
          : nextSize,
      );
    }, []);

    return (
      <Stack flex={1} minHeight={0} flexDirection="row" position="relative">
        {enableDrawings ? (
          <NativeDrawingToolbar controller={drawingController} />
        ) : null}
        <Stack
          flex={1}
          minHeight={0}
          onLayout={handleChartLayout}
          onPointerLeave={handleChartPointerLeave}
          opacity={isSwitchingInterval ? SWITCHING_INTERVAL_OPACITY : 1}
        >
          <GestureDetector gesture={combinedGestures}>
            <Canvas
              testID={testID}
              onSize={canvasSize}
              style={{ flex: 1 }}
              onPointerMove={handleChartPointerMove}
              onTouchStart={handleChartTouchStart}
            >
              <Picture picture={picture} />
            </Canvas>
          </GestureDetector>
          {frameBottomTimeAxis && pointCount > 0 ? (
            <Stack
              pointerEvents="none"
              position="absolute"
              bottom={0}
              left={0}
              right={0}
              height={timeAxisHeight}
              borderColor="$border"
              borderTopWidth={1 / pixelRatio}
              borderBottomWidth={1 / pixelRatio}
            />
          ) : null}
          {showNavigationControls && chartWidth > 0 && pointCount > 0 ? (
            <TradingViewNativeNavigationControls
              backgroundColor={background}
              chartWidth={chartWidth}
              isResetVisible={isNavigationResetVisible}
              isVisible={isNavigationVisible}
              onAction={handleNavigationAction}
              timeAxisHeight={mainPriceAxisLayout.bottomInset}
              testID={testID}
            />
          ) : null}
          {chartSettings.options.yAxis && priceAxisControlWidth > 0 ? (
            <TradingViewNativePriceScaleControls
              compact={marketDetailLayout || compactPriceLabels}
              backgroundColor={background}
              isAutoScale={isPriceScaleAuto}
              isLogScaleAvailable={isActiveLogScaleAvailable}
              isVisible={isPriceScaleControlsVisible}
              mainChartBottomInset={priceScaleControlsBottomInset}
              onAutoScalePress={handlePriceScaleAutoPress}
              onLogScalePress={handlePriceScaleLogPress}
              priceAxisWidth={priceAxisControlWidth}
              priceScaleMode={priceScaleMode}
              testID={
                priceScalePaneId === null
                  ? testID
                  : `${testID ?? 'trading-view-native-canvas'}-indicator-price-axis-${priceScalePaneId}`
              }
            />
          ) : null}
        </Stack>
      </Stack>
    );
  },
);

TradingViewNativeChart.displayName = 'TradingViewNativeChart';
