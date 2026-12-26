import { isEqual } from 'lodash';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import type { ITradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import {
  type ITradingViewNativeChartSceneColors,
  buildTradingViewNativeChartScene,
} from '../utils/chartScene';

import {
  type IChartCanvasFonts,
  drawTradingViewNativeCanvasScene,
  getTradingViewNativeCanvasFont,
} from './chartCanvasRenderer';
import { getOwnerWindow } from './ownerWindow';

import type { IDrawing } from '../drawings/model';
import type {
  ITradingViewNativeCandleLabels,
  ITradingViewNativeCandleTimeMode,
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeChartType,
  ITradingViewNativePriceScaleMode,
} from '../types';
import type { ITradingViewNativeCompareRenderSeries } from '../utils/chartCompare';
import type { ITradingViewNativeIndicatorSeries } from '../utils/chartIndicators';
import type {
  ITradingViewNativeChartRuntimeState,
  ITradingViewNativeCrosshairPosition,
} from '../utils/chartRuntime';
import type {
  ITradingViewNativePriceRange,
  ITradingViewNativeVisiblePointRange,
} from '../utils/chartViewport';
import type { ITradingViewNativeLiquidationMapPointer } from '../utils/liquidationMapScene';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

interface IDrawTradingViewNativeCanvasChartOptions {
  dateFormatTemplate?: string;
  autoScalePointRange?: ITradingViewNativeVisiblePointRange;
  candleIntervalSeconds: number;
  candleTimeMode?: ITradingViewNativeCandleTimeMode;
  canvas: HTMLCanvasElement;
  chartComponents: readonly ITradingViewNativeChartLeafComponent[];
  chartDrawings?: readonly IDrawing[];
  chartSettings: ITradingViewNativeChartSettings;
  chartType: ITradingViewNativeChartType;
  colors: ITradingViewNativeChartSceneColors;
  comparePriceAxisWidths?: readonly number[];
  compareSeries?: readonly ITradingViewNativeCompareRenderSeries[];
  timeAxisAboveIndicators?: boolean;
  extendTimeAxisBorderToCanvasEdge: boolean;
  hasVolume: boolean;
  candleLabels: ITradingViewNativeCandleLabels;
  zeroVolumeIsMissing?: boolean;
  currentPriceLabel: string;
  priceAxisDecimalPlaces?: number;
  priceDecimalPlaces?: number;
  indicatorSeries: ITradingViewNativeIndicatorSeries[];
  isMobileLayout: boolean;
  /** The price of the last trade, which liquidation maps measure from. */
  lastTradedPrice?: number;
  /** The pointer over the canvas, which liquidation maps follow. */
  liquidationMapPointer?: ITradingViewNativeLiquidationMapPointer | null;
  /** A control over the chart's bottom left corner, which the map clears. */
  cornerControl?: { top: number; bottom: number; right: number };
  /** A control of the host over the chart's right edge, which the map clears. */
  edgeControl?: Element | null;
  mainSeriesLabel?: string;
  points: IMarketTokenKLineDataPoint[];
  pinnedPriceRange: ITradingViewNativePriceRange | null;
  priceAxisFontSize: number;
  priceAxisWidth: number;
  priceAxisTickCount?: number;
  priceRangeScale: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
  runtimeState: ITradingViewNativeChartRuntimeState;
  marketDetailLayout?: boolean;
  compactPriceLabels?: boolean;
  showLegend: boolean;
  showPriceLegend: boolean;
  /** The canvas before the plot, for a liquidation map rail on the left. */
  stripCanvas?: HTMLCanvasElement | null;
  subIndicatorPanes: readonly ITradingViewNativeSubIndicatorRenderPane[];
  syncedCrosshair?: ITradingViewNativeCrosshairPosition | null;
  fonts?: IChartCanvasFonts;
  timeAxisFontSize: number;
  timeAxisHeight: number;
  timeAxisBorderWidth?: number;
  watermarkImage: HTMLImageElement | null;
  watermarkOpacity: number;
}

// The box a control covers, with the children that overflow it, from the
// canvas's corner. In another window it is on no chart.
function getCoveredBox(canvas: HTMLCanvasElement, control?: Element | null) {
  if (!control || control.ownerDocument !== canvas.ownerDocument) {
    return undefined;
  }
  const origin = canvas.getBoundingClientRect();
  const rects = [control, ...control.querySelectorAll('*')]
    .map((part) => part.getBoundingClientRect())
    .filter((rect) => rect.width > 0);
  if (rects.length === 0) return undefined;
  return {
    left: Math.min(...rects.map((rect) => rect.left)) - origin.left,
    top: Math.min(...rects.map((rect) => rect.top)) - origin.top,
    bottom: Math.max(...rects.map((rect) => rect.bottom)) - origin.top,
  };
}

// What each strip shows now.
const drawnStrips = new WeakMap<HTMLCanvasElement, object>();

export function drawTradingViewNativeCanvasChart({
  autoScalePointRange,
  candleIntervalSeconds,
  candleTimeMode,
  canvas,
  chartComponents,
  chartDrawings,
  chartSettings,
  chartType,
  colors,
  comparePriceAxisWidths,
  compareSeries,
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
  liquidationMapPointer,
  cornerControl,
  edgeControl,
  mainSeriesLabel,
  points,
  pinnedPriceRange,
  priceAxisFontSize,
  priceAxisWidth,
  priceAxisTickCount,
  priceRangeScale,
  priceScaleMode,
  runtimeState,
  marketDetailLayout,
  compactPriceLabels,
  showLegend,
  showPriceLegend,
  stripCanvas,
  subIndicatorPanes,
  syncedCrosshair,
  fonts,
  timeAxisFontSize,
  timeAxisHeight,
  timeAxisBorderWidth,
  watermarkImage,
  watermarkOpacity,
  dateFormatTemplate,
}: IDrawTradingViewNativeCanvasChartOptions) {
  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }

  const { width, height } = canvas.getBoundingClientRect();
  if (width <= 0 || height <= 0) {
    return;
  }
  const pixelRatio = Math.max(getOwnerWindow(canvas).devicePixelRatio || 1, 1);
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const scene = buildTradingViewNativeChartScene({
    dateFormatTemplate,
    autoScalePointRange,
    candleIntervalSeconds,
    candleTimeMode,
    chartComponents,
    chartDrawings,
    chartSettings,
    chartType,
    comparePriceAxisWidths,
    compareSeries,
    crosshair: runtimeState.crosshair,
    pixelRatio,
    timeAxisAboveIndicators,
    extendTimeAxisBorderToCanvasEdge,
    hasVolume,
    height,
    indicatorSeries,
    isMobileLayout,
    lastTradedPrice,
    liquidationMapPointer,
    cornerControl,
    edgeControl: getCoveredBox(canvas, edgeControl),
    mainSeriesLabel,
    measureTextWidth: (text, font) => {
      context.font = getTradingViewNativeCanvasFont(
        font,
        priceAxisFontSize,
        timeAxisFontSize,
        fonts,
      );
      // Reserve price digits so kerning cannot move or rewrap the open/high/low/close fields.
      const measuredText =
        font === 'legend' && /^[0-9₀-₉.+-]+$/.test(text)
          ? text.replace(/[0-9]/g, '8')
          : text;
      return context.measureText(measuredText).width;
    },
    candleLabels,
    zeroVolumeIsMissing,
    currentPriceLabel,
    priceAxisDecimalPlaces,
    priceDecimalPlaces,
    points,
    pinnedPriceRange,
    priceAxisFontSize,
    priceAxisWidth,
    priceAxisTickCount,
    priceRangeScale,
    priceScaleMode,
    marketDetailLayout,
    compactPriceLabels,
    showLegend,
    showPriceLegend,
    subIndicatorPanes,
    syncedCrosshair,
    timeAxisFontSize,
    timeAxisHeight,
    viewport: runtimeState.viewport,
    watermarkOpacity,
    width,
  });
  drawTradingViewNativeCanvasScene({
    colors,
    commands: scene.commands,
    context,
    customPaintStyles: scene.customPaintStyles,
    priceAxisFontSize,
    timeAxisFontSize,
    fonts,
    timeAxisBorderWidth,
    watermarkImage,
  });
  if (stripCanvas) {
    const strip = {
      colors,
      commands: scene.stripCommands ?? [],
      customPaintStyles: scene.customPaintStyles,
      fonts,
      height,
      pixelRatio,
      priceAxisFontSize,
      timeAxisFontSize,
    };
    // Most draws follow the crosshair or a candle and change nothing here.
    if (!isEqual(drawnStrips.get(stripCanvas), strip)) {
      drawnStrips.set(stripCanvas, strip);
      drawTradingViewNativeCanvasCompareAxis({
        ...strip,
        canvas: stripCanvas,
        originX: stripCanvas.clientWidth,
      });
    }
  }
  return scene;
}

/**
 * The price scales of symbols compared on a scale of their own, on a canvas
 * of its own right of the main axis, from the scene's compare axis commands.
 * The strip before the plot is drawn the same way.
 */
export function drawTradingViewNativeCanvasCompareAxis({
  canvas,
  colors,
  commands,
  customPaintStyles,
  originX = 0,
  priceAxisFontSize,
  timeAxisFontSize,
  fonts,
  timeAxisBorderWidth,
}: {
  canvas: HTMLCanvasElement;
  colors: ITradingViewNativeChartSceneColors;
  commands: Parameters<typeof drawTradingViewNativeCanvasScene>[0]['commands'];
  customPaintStyles: Parameters<
    typeof drawTradingViewNativeCanvasScene
  >[0]['customPaintStyles'];
  /** Where x 0 of the commands is on the canvas. */
  originX?: number;
  priceAxisFontSize: number;
  fonts?: IChartCanvasFonts;
  timeAxisFontSize: number;
  timeAxisBorderWidth?: number;
}) {
  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }
  const { width, height } = canvas.getBoundingClientRect();
  if (width <= 0 || height <= 0) {
    return;
  }
  const pixelRatio = Math.max(getOwnerWindow(canvas).devicePixelRatio || 1, 1);
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, originX * pixelRatio, 0);
  context.clearRect(-originX, 0, width, height);
  drawTradingViewNativeCanvasScene({
    colors,
    commands,
    context,
    customPaintStyles,
    priceAxisFontSize,
    timeAxisFontSize,
    fonts,
    timeAxisBorderWidth,
    watermarkImage: null,
  });
}
