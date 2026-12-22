import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import type { ITradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import {
  TRADING_VIEW_NATIVE_AXIS_FONT_SIZE as AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_CHART_DOWN_COLOR as CHART_DOWN_COLOR,
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING as CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CHART_UP_COLOR as CHART_UP_COLOR,
  TRADING_VIEW_NATIVE_CROSSHAIR_LABEL_BACKGROUND_COLOR as CROSSHAIR_LABEL_BACKGROUND_COLOR,
  TRADING_VIEW_NATIVE_CROSSHAIR_LABEL_HEIGHT as CROSSHAIR_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_CROSSHAIR_LABEL_HORIZONTAL_PADDING as CROSSHAIR_LABEL_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CROSSHAIR_LABEL_TEXT_COLOR as CROSSHAIR_LABEL_TEXT_COLOR,
  TRADING_VIEW_NATIVE_CROSSHAIR_LINE_DASH_GAP as CROSSHAIR_LINE_DASH_GAP,
  TRADING_VIEW_NATIVE_CROSSHAIR_LINE_DASH_LENGTH as CROSSHAIR_LINE_DASH_LENGTH,
  TRADING_VIEW_NATIVE_CROSSHAIR_LINE_OPACITY as CROSSHAIR_LINE_OPACITY,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_HEIGHT as CURRENT_PRICE_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_TEXT_COLOR as CURRENT_PRICE_LABEL_TEXT_COLOR,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_GAP as CURRENT_PRICE_LINE_DASH_GAP,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LINE_DASH_LENGTH as CURRENT_PRICE_LINE_DASH_LENGTH,
  TRADING_VIEW_NATIVE_DATA_PANEL_BACKGROUND_OPACITY as DATA_PANEL_BACKGROUND_OPACITY,
  TRADING_VIEW_NATIVE_DATA_PANEL_BORDER_OPACITY as DATA_PANEL_BORDER_OPACITY,
  TRADING_VIEW_NATIVE_DATA_PANEL_TINT_OPACITY as DATA_PANEL_TINT_OPACITY,
  TRADING_VIEW_NATIVE_DATA_PANEL_TOP_GAP as DATA_PANEL_TOP_GAP,
  TRADING_VIEW_NATIVE_FLOATING_PRICE_LABEL_HORIZONTAL_PADDING as FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_GRID_LINE_DASH_GAP as GRID_LINE_DASH_GAP,
  TRADING_VIEW_NATIVE_GRID_LINE_DASH_LENGTH as GRID_LINE_DASH_LENGTH,
  TRADING_VIEW_NATIVE_INDICATOR_CYAN_COLOR as INDICATOR_CYAN_COLOR,
  TRADING_VIEW_NATIVE_INDICATOR_DARK_ORANGE_COLOR as INDICATOR_DARK_ORANGE_COLOR,
  TRADING_VIEW_NATIVE_INDICATOR_LINE_WIDTH as INDICATOR_LINE_WIDTH,
  TRADING_VIEW_NATIVE_INDICATOR_ORANGE_COLOR as INDICATOR_ORANGE_COLOR,
  TRADING_VIEW_NATIVE_INDICATOR_PINK_COLOR as INDICATOR_PINK_COLOR,
  TRADING_VIEW_NATIVE_INDICATOR_SAR_COLOR as INDICATOR_SAR_COLOR,
  TRADING_VIEW_NATIVE_INDICATOR_SAR_POINT_RADIUS as INDICATOR_SAR_POINT_RADIUS,
  TRADING_VIEW_NATIVE_LEGEND_BACKGROUND_OPACITY as LEGEND_BACKGROUND_OPACITY,
  TRADING_VIEW_NATIVE_LEGEND_BACKGROUND_VERTICAL_PADDING as LEGEND_BACKGROUND_VERTICAL_PADDING,
  TRADING_VIEW_NATIVE_LEGEND_FONT_SIZE as LEGEND_FONT_SIZE,
  MARKET_CHART_TIME_LABEL_BOTTOM_INSET,
  MARKET_DETAIL_BADGE_HEIGHT,
  MARKET_DETAIL_BADGE_PADDING_X,
  TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING as PRICE_AXIS_LABEL_LEFT_PADDING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_TEXT_BASELINE_OFFSET as PRICE_AXIS_TEXT_BASELINE_OFFSET,
  TRADING_VIEW_NATIVE_PRICE_LEGEND_TOP as PRICE_LEGEND_TOP,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT as TIME_AXIS_HEIGHT,
  TRADING_VIEW_NATIVE_CANDLE_BODY_WIDTH,
  TRADING_VIEW_NATIVE_CANDLE_STEP,
  TRADING_VIEW_NATIVE_LINE_WIDTH,
  TRADING_VIEW_NATIVE_PRICE_AXIS_EXTRA_WIDTH,
  TRADING_VIEW_NATIVE_VOLUME_LEGEND_TOP_PADDING as VOLUME_LEGEND_TOP_PADDING,
  TRADING_VIEW_NATIVE_VOLUME_OPACITY as VOLUME_OPACITY,
} from '../chartConstants';
import { drawingPointToScreen } from '../drawings/model';

import {
  getTradingViewNativeCandleSlotAtTime,
  getTradingViewNativeCandleTimestampAtOffset,
} from './candleTime';
import {
  formatTradingViewNativePercent,
  getTradingViewNativePercentChange,
} from './chartCompare';
import {
  appendTradingViewNativeChartComponentCommands,
  getTradingViewNativeLineHitRect,
} from './chartComponentScene';
import { getTradingViewNativeChartComponentPriceAxisLabel } from './chartComponentTree';
import {
  appendTradingViewNativeDataPanelCommands,
  getTradingViewNativeDataPanelLayout,
} from './chartDataPanel';
import {
  type ITradingViewNativeIndicatorPaint,
  type ITradingViewNativeIndicatorSeries,
  getTradingViewNativeIndicatorPriceRange,
} from './chartIndicators';
import {
  type ITradingViewNativeChartLayout,
  formatTradingViewNativeCrosshairTime,
  formatTradingViewNativeDataPanelTime,
  formatTradingViewNativePriceTick,
  getTradingViewNativeChartLayout,
  getTradingViewNativeChartWidth,
  getTradingViewNativeCurrentPriceAxisLabel,
  getTradingViewNativeCurrentPriceLabel,
  getTradingViewNativeCurrentPriceLayout,
  getTradingViewNativeMaxVolume,
  getTradingViewNativePriceAtY,
  getTradingViewNativePriceAxisLabel,
  getTradingViewNativePriceAxisWidth,
  getTradingViewNativePriceExtremumHorizontalLayout,
  getTradingViewNativePriceY,
  getTradingViewNativeTimeTickMinimumIndexSpacing,
  getTradingViewNativeVolumeAtY,
  getTradingViewNativeVolumeBarHeight,
  getTradingViewNativeWatermarkLayout,
} from './chartLayout';
import {
  type ITradingViewNativeChartLegendRowLayout,
  type ITradingViewNativeLegendItem,
  formatTradingViewNativeVolume,
  getTradingViewNativeChartLegend,
  getTradingViewNativeChartLegendRowLayouts,
  getTradingViewNativeDataPanelRows,
  getTradingViewNativeVolumeAxisLabel,
} from './chartLegend';
import { isTradingViewNativePriceUp } from './chartStyle';
import { getTradingViewNativePrimarySeriesModel } from './chartType';
import {
  type ITradingViewNativePriceRange,
  type ITradingViewNativeVisiblePointRange,
  clampTradingViewNativePanOffset,
  getTradingViewNativeCandleX,
  getTradingViewNativeDrawnZoomScale,
  getTradingViewNativePointIndexAtX,
  getTradingViewNativePriceExtrema,
  getTradingViewNativeVisiblePointRange,
} from './chartViewport';
import {
  COMPARE_TAG_HORIZONTAL_PADDING,
  type ITradingViewNativeCompareLegendHitRegion,
  appendTradingViewNativeCompareAxisCommands,
  appendTradingViewNativeCompareLegendCommands,
  appendTradingViewNativeCompareLineCommands,
  getTradingViewNativeComparePriceRange,
  getTradingViewNativePercentAxisTicks,
  prepareTradingViewNativeCompareScene,
  registerTradingViewNativeComparePaints,
} from './compareScene';
import {
  clearTradingViewNativeLiquidationMapTotals,
  getTradingViewNativeLiquidationMapAxisInset,
  getTradingViewNativeLiquidationMapScene,
} from './liquidationMapScene';
import { mergeTradingViewNativePriceRanges } from './priceScale';
import {
  appendTradingViewNativePrimarySeriesCommands,
  appendTradingViewNativePrimarySeriesPaintStyles,
} from './primarySeriesScene';
import {
  appendTradingViewNativeSubIndicatorCommands,
  appendTradingViewNativeSubIndicatorLegendCommands,
  getTradingViewNativeSubIndicatorAxisLabel,
  getTradingViewNativeSubIndicatorCrosshairValueText,
  getTradingViewNativeSubIndicatorPaneLayouts,
  getTradingViewNativeSubIndicatorPaneStackLayout,
} from './subIndicatorRender';
import { appendTradingViewNativeTradeMarkCommands } from './tradeMarkScene';

import type { ITradingViewNativeCompareRenderSeries } from './chartCompare';
import type { ITradingViewNativeReferenceLineHitRegion } from './chartComponentScene';
import type {
  ITradingViewNativeChartRuntimeCrosshair,
  ITradingViewNativeChartRuntimeViewport,
  ITradingViewNativeCrosshairPosition,
} from './chartRuntime';
import type {
  ITradingViewNativeSubIndicatorLegendHitRegion,
  ITradingViewNativeSubIndicatorRenderPane,
} from './subIndicatorRender';
import type { IDrawing } from '../drawings/model';
import type {
  ITradingViewNativeCandleLabels,
  ITradingViewNativeCandleTimeMode,
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeChartType,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceScaleMode,
} from '../types';

export type ITradingViewNativeChartSceneFont =
  | 'axis'
  | 'dataPanel'
  | 'legend'
  | 'legendBadge'
  | 'liquidationMapLabel'
  | 'priceAxis'
  | 'referenceLineLabel'
  | 'tradingLineLabel'
  | 'orderLineLabel';

export type ITradingViewNativeChartScenePaint =
  | 'axisText'
  | 'areaFill'
  | 'areaStroke'
  | 'background'
  | 'crosshairLabelBackground'
  | 'crosshairLabelText'
  | 'crosshairLine'
  | 'currentPriceLabelText'
  | 'dataPanelBackground'
  | 'dataPanelBorder'
  | 'dataPanelText'
  | 'dataPanelTint'
  | 'down'
  | 'downCurrentPriceLine'
  | 'downVolume'
  | 'gridLine'
  | 'gridSolidLine'
  | 'legendBadgeText'
  | 'legendBadgeBackground'
  | 'legendDexBackground'
  | 'legendDexText'
  | 'legendBackground'
  | 'legendTextMuted'
  | 'line'
  | 'percentBaseLine'
  | 'lineStroke'
  | 'up'
  | 'upCurrentPriceLine'
  | 'upVolume'
  | ITradingViewNativeIndicatorPaint;

export interface ITradingViewNativeChartSceneColors {
  axisText: string;
  badgeBackground?: string;
  dexBackground?: string;
  dexText?: string;
  background: string;
  down?: string;
  grid: string;
  line: string;
  timeAxisBorder?: string;
  up?: string;
}

export interface ITradingViewNativeChartScenePaintStyle {
  color: string;
  dash?: [number, number];
  drawStyle?: 'fill' | 'stroke';
  opacity: number;
  strokeCap?: 'butt' | 'round' | 'square';
  strokeJoin?: 'bevel' | 'miter' | 'round';
  strokeWidth?: number;
}

export interface ITradingViewNativeChartSceneStyleOptions {
  timeAxisBorderWidth?: number;
}

export interface ITradingViewNativeChartSceneRect {
  height: number;
  width: number;
  x: number;
  y: number;
}

export type ITradingViewNativeChartSceneCommand =
  | {
      kind: 'clip';
      rect: ITradingViewNativeChartSceneRect;
    }
  | {
      cx: number;
      cy: number;
      customPaintId?: string;
      kind: 'circle';
      paint: ITradingViewNativeChartScenePaint;
      radius: number;
    }
  | {
      height: number;
      customPaintId?: string;
      kind: 'rect';
      paint: ITradingViewNativeChartScenePaint;
      width: number;
      x: number;
      y: number;
    }
  | (ITradingViewNativeChartSceneRect & {
      kind: 'roundRect';
      radius: number;
      customPaintId?: string;
      paint: ITradingViewNativeChartScenePaint;
    })
  | {
      colors: [string, string];
      kind: 'linearGradientRect';
      rect: ITradingViewNativeChartSceneRect;
    }
  | {
      kind: 'restore';
    }
  | {
      kind: 'line';
      customPaintId?: string;
      paint: ITradingViewNativeChartScenePaint;
      x1: number;
      x2: number;
      y1: number;
      y2: number;
    }
  | {
      kind: 'polyline';
      customPaintId?: string;
      paint: ITradingViewNativeChartScenePaint;
      points: { x: number; y: number }[];
    }
  | {
      customPaintId?: string;
      kind: 'polygon';
      paint: ITradingViewNativeChartScenePaint;
      points: { x: number; y: number }[];
    }
  | {
      customPaintId?: string;
      font: ITradingViewNativeChartSceneFont;
      kind: 'text';
      // With 'vertical', y centers the visible glyphs and x remains the text origin.
      centerInk?: boolean | 'vertical';
      paint: ITradingViewNativeChartScenePaint;
      text: string;
      x: number;
      y: number;
    }
  | {
      kind: 'tradeMarkLabel';
      scale?: number;
      label: 'B' | 'S';
      cx: number;
      cy: number;
      customPaintId?: string;
      paint: ITradingViewNativeChartScenePaint;
    }
  | {
      kind: 'watermark';
      opacity: number;
      rect: ITradingViewNativeChartSceneRect;
    };

export interface ITradingViewNativeSceneComponents {
  nodes: readonly ITradingViewNativeChartLeafComponent[];
  priceLabelRight?: number;
  marketDetailLayout?: boolean;
  compactPriceLabels?: boolean;
  priceChartTop?: number;
}

export interface IBuildTradingViewNativeChartSceneOptions {
  dateFormatTemplate?: string;
  autoScalePointRange?: ITradingViewNativeVisiblePointRange;
  candleIntervalSeconds: number;
  candleTimeMode?: ITradingViewNativeCandleTimeMode;
  chartComponents?: readonly ITradingViewNativeChartLeafComponent[];
  chartDrawings?: readonly IDrawing[];
  chartSettings?: ITradingViewNativeChartSettings;
  chartType: ITradingViewNativeChartType;
  /** Symbols compared on the main chart, their closes on the main bars. */
  compareSeries?: readonly ITradingViewNativeCompareRenderSeries[];
  /**
   * Widths of the price scales of the symbols compared on a scale of their
   * own: columns right of the main axis, in their order from it outwards.
   */
  comparePriceAxisWidths?: readonly number[];
  crosshair: ITradingViewNativeChartRuntimeCrosshair;
  timeAxisAboveIndicators?: boolean;
  drawTimeAxisBorders?: boolean;
  pixelRatio?: number;
  extendTimeAxisBorderToCanvasEdge?: boolean;
  hasVolume: boolean;
  height: number;
  indicatorSeries?: ITradingViewNativeIndicatorSeries[];
  isMobileLayout?: boolean;
  /**
   * The price of the last trade, where the last point does not close at it,
   * as with averaged candles. Liquidation maps measure from it, and from the
   * last close without it.
   */
  lastTradedPrice?: number;
  /**
   * The pointer over the canvas, the price axis included, or null once it
   * left. Liquidation maps follow it rather than the crosshair, which stays
   * in the plot. Without it they follow the crosshair.
   */
  liquidationMapPointer?: { x: number; y: number } | null;
  /** A control over the chart's bottom left corner, which the map clears. */
  cornerControl?: { top: number; bottom: number; right: number };
  /** A control over the chart's right edge, which the map clears. */
  edgeControl?: { left: number; top: number; bottom: number };
  /** The main series' name on its price label while symbols are compared. */
  mainSeriesLabel?: string;
  measureTextWidth: (
    text: string,
    font: ITradingViewNativeChartSceneFont,
  ) => number;
  candleLabels: ITradingViewNativeCandleLabels;
  currentPriceLabel?: string;
  priceAxisDecimalPlaces?: number;
  priceDecimalPlaces?: number;
  points: IMarketTokenKLineDataPoint[];
  pinnedPriceRange?: ITradingViewNativePriceRange | null;
  priceAxisFontSize?: number;
  priceAxisWidth?: number;
  priceAxisTickCount?: number;
  marketDetailLayout?: boolean;
  compactPriceLabels?: boolean;
  showLegend?: boolean;
  showPriceLegend?: boolean;
  timeAxisFontSize?: number;
  timeAxisHeight?: number;
  priceRangeScale?: number;
  priceScaleMode?: ITradingViewNativePriceScaleMode;
  subIndicatorPanes?: readonly ITradingViewNativeSubIndicatorRenderPane[];
  /**
   * The crosshair of another chart, e.g. in a split view. Shown at the same
   * time while this chart has no crosshair of its own.
   */
  syncedCrosshair?: ITradingViewNativeCrosshairPosition | null;
  viewport: ITradingViewNativeChartRuntimeViewport;
  watermarkOpacity: number;
  width: number;
  /**
   * The feed sends zero for a bar it has no volume for, as stock feeds do
   * after hours, so the candle summary reads a zero as not reported.
   */
  zeroVolumeIsMissing?: boolean;
}

const CROSSHAIR_PAINT_ID = 'chart.crosshair';
const GRID_HORIZONTAL_PAINT_ID = 'chart.grid.horizontal';
const GRID_VERTICAL_PAINT_ID = 'chart.grid.vertical';
const LATEST_PRICE_LINE_PAINT_IDS = {
  down: 'chart.latestPrice.line.down',
  up: 'chart.latestPrice.line.up',
} as const;
const LATEST_PRICE_LINE_HIT_REGION_ID = 'chart.latestPrice.line';
const LATEST_PRICE_LABEL_PAINT_IDS = {
  down: 'chart.latestPrice.label.down',
  up: 'chart.latestPrice.label.up',
} as const;
const BACKGROUND_PAINT_ID = 'chart.background';

function getMainIndicatorPaintId(series: ITradingViewNativeIndicatorSeries) {
  'worklet';

  return `chart.mainIndicator.${series.indicator}.${series.key}`;
}

export interface ITradingViewNativeChartScene {
  layout?: ITradingViewNativeChartLayout | null;
  autoPriceRange: ITradingViewNativePriceRange | null;
  commands: ITradingViewNativeChartSceneCommand[];
  /** Legend rows of the compared symbols, for their hover actions. */
  compareLegendHitRegions?: ITradingViewNativeCompareLegendHitRegion[];
  /**
   * The price scales of symbols compared on a scale of their own, for a
   * canvas of its own right of the main axis.
   */
  compareAxisCommands?: ITradingViewNativeChartSceneCommand[];
  /** A liquidation map rail left of the plot, for a canvas that ends at x 0. */
  stripCommands?: ITradingViewNativeChartSceneCommand[];
  crosshairPointIndex: number | null;
  /** Where this chart's own crosshair points; null while it only follows. */
  crosshairPosition: ITradingViewNativeCrosshairPosition | null;
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  priceAxisWidth: number;
  subIndicatorLegendHitRegions: ITradingViewNativeSubIndicatorLegendHitRegion[];
  /**
   * What the chart draws over the order lines and their labels: a fill's
   * tooltip and the candle summary window. What they cover takes no press.
   */
  overlayRects?: ITradingViewNativeChartSceneRect[];
  /**
   * What the chart draws over the order lines and under their labels: the
   * legend rows, the fill markers and the names of compared symbols. A line
   * takes no press there. Its label does.
   */
  referenceLineCoverRects?: ITradingViewNativeChartSceneRect[];
  referenceLineHitRegions?: ITradingViewNativeReferenceLineHitRegion[];
  /**
   * Every order or position line drawn, its labels and cancel buttons, also
   * those that take no press.
   */
  referenceLineRects?: ITradingViewNativeChartSceneRect[];
  /**
   * The liquidation map range under this chart's pointer, with its anchor in
   * chart coordinates.
   */
  liquidationMapHover?: ITradingViewNativeLiquidationMapHover;
  viewport: ITradingViewNativeChartRuntimeViewport;
  visiblePointRange: ITradingViewNativeVisiblePointRange;
}

export function getTradingViewNativeChartScenePaintStyles(
  {
    axisText,
    badgeBackground,
    dexBackground,
    dexText,
    background,
    down = CHART_DOWN_COLOR,
    grid,
    line,
    timeAxisBorder,
    up = CHART_UP_COLOR,
  }: ITradingViewNativeChartSceneColors,
  { timeAxisBorderWidth = 1 }: ITradingViewNativeChartSceneStyleOptions = {},
): Record<
  ITradingViewNativeChartScenePaint,
  ITradingViewNativeChartScenePaintStyle
> {
  'worklet';

  return {
    axisText: { color: axisText, opacity: 1 },
    areaFill: { color: up, opacity: 0.12 },
    areaStroke: {
      color: up,
      drawStyle: 'stroke',
      opacity: 1,
      strokeCap: 'round',
      strokeJoin: 'round',
      strokeWidth: TRADING_VIEW_NATIVE_LINE_WIDTH,
    },
    background: { color: background, opacity: 1 },
    crosshairLabelBackground: {
      color: CROSSHAIR_LABEL_BACKGROUND_COLOR,
      opacity: 1,
    },
    crosshairLabelText: {
      color: CROSSHAIR_LABEL_TEXT_COLOR,
      opacity: 1,
    },
    crosshairLine: {
      color: axisText,
      dash: [CROSSHAIR_LINE_DASH_LENGTH, CROSSHAIR_LINE_DASH_GAP],
      opacity: CROSSHAIR_LINE_OPACITY,
    },
    currentPriceLabelText: {
      color: CURRENT_PRICE_LABEL_TEXT_COLOR,
      opacity: 1,
    },
    // The panel stands out from the plot in either theme: the chart's
    // background, tinted and outlined with the text color.
    dataPanelBackground: {
      color: background,
      opacity: DATA_PANEL_BACKGROUND_OPACITY,
    },
    dataPanelBorder: {
      color: line,
      drawStyle: 'stroke',
      opacity: DATA_PANEL_BORDER_OPACITY,
      strokeWidth: 1,
    },
    dataPanelText: { color: line, opacity: 1 },
    dataPanelTint: { color: line, opacity: DATA_PANEL_TINT_OPACITY },
    down: { color: down, opacity: 1 },
    downCurrentPriceLine: {
      color: down,
      dash: [CURRENT_PRICE_LINE_DASH_LENGTH, CURRENT_PRICE_LINE_DASH_GAP],
      opacity: 1,
    },
    downVolume: { color: down, opacity: VOLUME_OPACITY },
    gridLine: {
      color: grid,
      dash: [GRID_LINE_DASH_LENGTH, GRID_LINE_DASH_GAP],
      opacity: 1,
    },
    gridSolidLine: {
      color: timeAxisBorder ?? grid,
      opacity: 1,
      strokeWidth: timeAxisBorderWidth,
    },
    indicatorCyanStroke: {
      color: INDICATOR_CYAN_COLOR,
      drawStyle: 'stroke',
      opacity: 1,
      strokeJoin: 'round',
      strokeWidth: INDICATOR_LINE_WIDTH,
    },
    indicatorDarkOrangeStroke: {
      color: INDICATOR_DARK_ORANGE_COLOR,
      drawStyle: 'stroke',
      opacity: 1,
      strokeJoin: 'round',
      strokeWidth: INDICATOR_LINE_WIDTH,
    },
    indicatorOrangeStroke: {
      color: INDICATOR_ORANGE_COLOR,
      drawStyle: 'stroke',
      opacity: 1,
      strokeJoin: 'round',
      strokeWidth: INDICATOR_LINE_WIDTH,
    },
    indicatorPinkStroke: {
      color: INDICATOR_PINK_COLOR,
      drawStyle: 'stroke',
      opacity: 1,
      strokeJoin: 'round',
      strokeWidth: INDICATOR_LINE_WIDTH,
    },
    indicatorSarPoint: { color: INDICATOR_SAR_COLOR, opacity: 1 },
    legendBadgeBackground: {
      color: badgeBackground ?? axisText,
      opacity: badgeBackground ? 1 : 0.08,
    },
    legendBadgeText: { color: axisText, opacity: 1 },
    legendDexBackground: {
      color: dexBackground ?? axisText,
      opacity: dexBackground ? 1 : 0.08,
    },
    legendDexText: { color: dexText ?? axisText, opacity: 1 },
    legendBackground: {
      color: background,
      opacity: LEGEND_BACKGROUND_OPACITY,
    },
    // A hidden compared symbol's legend row.
    legendTextMuted: { color: axisText, opacity: 0.45 },
    // 0% of a percent scale, where the compared symbols start.
    percentBaseLine: { color: axisText, opacity: 0.45 },
    line: { color: line, opacity: 1 },
    lineStroke: {
      color: line,
      drawStyle: 'stroke',
      opacity: 1,
      strokeCap: 'round',
      strokeJoin: 'round',
      strokeWidth: TRADING_VIEW_NATIVE_LINE_WIDTH,
    },
    up: { color: up, opacity: 1 },
    upCurrentPriceLine: {
      color: up,
      dash: [CURRENT_PRICE_LINE_DASH_LENGTH, CURRENT_PRICE_LINE_DASH_GAP],
      opacity: 1,
    },
    upVolume: { color: up, opacity: VOLUME_OPACITY },
  };
}

const INDICATOR_ISOLATED_POINT_RADIUS = 1.75;

// Whether the value at `index` has no value on either side in the whole
// series, not only in the part that is in view.
function isIsolatedIndicatorValue(
  values: readonly (number | null)[],
  index: number,
) {
  'worklet';

  const previousValue = values[index - 1];
  const nextValue = values[index + 1];
  return (
    (previousValue === null ||
      previousValue === undefined ||
      !Number.isFinite(previousValue)) &&
    (nextValue === null ||
      nextValue === undefined ||
      !Number.isFinite(nextValue))
  );
}

function appendIndicatorCommands({
  commands,
  customPaintStyles,
  endIndex,
  getPointX,
  indicatorSeries,
  layout,
  startIndex,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  endIndex: number;
  getPointX: (index: number) => number;
  indicatorSeries: ITradingViewNativeIndicatorSeries[];
  layout: ITradingViewNativeChartLayout;
  startIndex: number;
}) {
  'worklet';

  const visibleSeries = indicatorSeries.filter(
    (series) => series.visible !== false,
  );
  for (const series of visibleSeries) {
    const customPaintId = series.style
      ? getMainIndicatorPaintId(series)
      : undefined;
    if (customPaintId && series.style) {
      let dash: [number, number] | undefined;
      if (series.style.lineStyle === 'dashed') {
        dash = [6, 4];
      } else if (series.style.lineStyle === 'dotted') {
        dash = [2, 3];
      }
      customPaintStyles[customPaintId] = {
        color: series.style.color,
        ...(dash ? { dash } : {}),
        drawStyle: series.kind === 'line' ? 'stroke' : 'fill',
        opacity: series.style.opacity,
        strokeJoin: 'round',
        strokeWidth: series.style.lineWidth,
      };
      customPaintStyles[`${customPaintId}:legend`] = {
        color: series.style.color,
        drawStyle: 'fill',
        opacity: series.style.opacity,
      };
    }
    const firstIndex = Math.max(startIndex - 1, 0);
    const lastIndex = Math.min(endIndex + 1, series.values.length);
    if (series.kind === 'points') {
      for (let index = startIndex; index < endIndex; index += 1) {
        const value = series.values[index];
        if (value !== null && value !== undefined && Number.isFinite(value)) {
          commands.push({
            cx: getPointX(index),
            cy: getTradingViewNativePriceY(value, layout),
            ...(customPaintId ? { customPaintId } : {}),
            kind: 'circle',
            paint: series.paint,
            radius: INDICATOR_SAR_POINT_RADIUS,
          });
        }
      }
    } else {
      let linePoints: { x: number; y: number }[] = [];
      let lastPointIndex = -1;
      const appendLine = () => {
        const [point] = linePoints;
        if (linePoints.length > 1) {
          commands.push({
            ...(customPaintId ? { customPaintId } : {}),
            kind: 'polyline',
            paint: series.paint,
            points: linePoints,
          });
        } else if (
          point &&
          customPaintId &&
          series.style &&
          series.showIsolatedPoints &&
          isIsolatedIndicatorValue(series.values, lastPointIndex)
        ) {
          commands.push({
            cx: point.x,
            cy: point.y,
            // The legend paint is the fill version of the line's own paint.
            customPaintId: `${customPaintId}:legend`,
            kind: 'circle',
            paint: series.paint,
            radius: Math.max(
              INDICATOR_ISOLATED_POINT_RADIUS,
              series.style.lineWidth,
            ),
          });
        }
        linePoints = [];
      };
      for (let index = firstIndex; index < lastIndex; index += 1) {
        const value = series.values[index];
        if (value !== null && value !== undefined && Number.isFinite(value)) {
          linePoints.push({
            x: getPointX(index),
            y: getTradingViewNativePriceY(value, layout),
          });
          lastPointIndex = index;
        } else {
          appendLine();
        }
      }
      appendLine();
    }
  }
}

function appendIndicatorFillCommands({
  commands,
  customPaintStyles,
  endIndex,
  getPointX,
  indicatorSeries,
  layout,
  startIndex,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  endIndex: number;
  getPointX: (index: number) => number;
  indicatorSeries: ITradingViewNativeIndicatorSeries[];
  layout: ITradingViewNativeChartLayout;
  startIndex: number;
}) {
  'worklet';

  for (const series of indicatorSeries) {
    const fill = series.fill;
    const toSeries = fill
      ? indicatorSeries.find(({ key }) => key === fill.toSeriesKey)
      : undefined;
    if (fill && toSeries) {
      const customPaintId = `${getMainIndicatorPaintId(series)}:fill`;
      customPaintStyles[customPaintId] = {
        color: fill.color,
        drawStyle: 'fill',
        opacity: fill.opacity,
      };
      const firstIndex = Math.max(startIndex - 1, 0);
      const lastIndex = Math.min(
        endIndex + 1,
        series.values.length,
        toSeries.values.length,
      );
      let fromPoints: { x: number; y: number }[] = [];
      let toPoints: { x: number; y: number }[] = [];
      const appendFill = () => {
        if (fromPoints.length > 1 && fromPoints.length === toPoints.length) {
          const points = fromPoints.slice();
          for (let index = toPoints.length - 1; index >= 0; index -= 1) {
            const point = toPoints[index];
            if (point) {
              points.push(point);
            }
          }
          commands.push({
            customPaintId,
            kind: 'polygon',
            paint: series.paint,
            points,
          });
        }
        fromPoints = [];
        toPoints = [];
      };
      for (let index = firstIndex; index < lastIndex; index += 1) {
        const fromValue = series.values[index];
        const toValue = toSeries.values[index];
        if (
          fromValue !== null &&
          fromValue !== undefined &&
          Number.isFinite(fromValue) &&
          toValue !== null &&
          toValue !== undefined &&
          Number.isFinite(toValue)
        ) {
          const x = getPointX(index);
          fromPoints.push({
            x,
            y: getTradingViewNativePriceY(fromValue, layout),
          });
          toPoints.push({
            x,
            y: getTradingViewNativePriceY(toValue, layout),
          });
        } else {
          appendFill();
        }
      }
      appendFill();
    }
  }
}

function appendLegendCommands({
  commands,
  layout,
  trendValuePaint,
  valuePaint,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  layout: ITradingViewNativeChartLegendRowLayout | null;
  trendValuePaint: ITradingViewNativeChartScenePaint;
  valuePaint: ITradingViewNativeChartScenePaint;
}) {
  'worklet';

  if (!layout) {
    return;
  }
  commands.push(
    { kind: 'clip', rect: layout.clipRect },
    {
      ...layout.backgroundRect,
      kind: 'rect',
      paint: 'legendBackground',
    },
  );
  for (const segment of layout.segments) {
    const textBaselineY = segment.textBaselineY ?? layout.textBaselineY;
    commands.push(
      {
        ...(segment.customPaintId
          ? { customPaintId: segment.customPaintId }
          : {}),
        font: 'legend',
        kind: 'text',
        paint: 'axisText',
        text: segment.label,
        x: segment.labelX,
        y: textBaselineY,
      },
      {
        ...(segment.customPaintId
          ? { customPaintId: segment.customPaintId }
          : {}),
        font: 'legend',
        kind: 'text',
        paint:
          segment.valueColorRole === 'trend' ? trendValuePaint : valuePaint,
        text: segment.value,
        x: segment.valueX,
        y: textBaselineY,
      },
    );
  }
  commands.push({ kind: 'restore' });
}

export function buildTradingViewNativeChartScene({
  dateFormatTemplate,
  autoScalePointRange,
  candleIntervalSeconds,
  candleTimeMode,
  chartComponents: componentNodes = [],
  chartDrawings = [],
  chartSettings,
  chartType,
  compareSeries = [],
  comparePriceAxisWidths = [],
  crosshair,
  timeAxisAboveIndicators = false,
  drawTimeAxisBorders = true,
  pixelRatio = 1,
  extendTimeAxisBorderToCanvasEdge = false,
  hasVolume,
  height,
  indicatorSeries = [],
  isMobileLayout = false,
  lastTradedPrice,
  liquidationMapPointer,
  cornerControl,
  edgeControl,
  mainSeriesLabel,
  measureTextWidth,
  candleLabels,
  currentPriceLabel,
  priceAxisDecimalPlaces,
  priceDecimalPlaces,
  points,
  pinnedPriceRange,
  priceAxisFontSize = AXIS_FONT_SIZE,
  priceAxisWidth,
  priceAxisTickCount,
  marketDetailLayout = false,
  compactPriceLabels = marketDetailLayout,
  showLegend = true,
  showPriceLegend = true,
  timeAxisFontSize = AXIS_FONT_SIZE,
  timeAxisHeight = TIME_AXIS_HEIGHT,
  priceRangeScale,
  priceScaleMode,
  subIndicatorPanes = [],
  syncedCrosshair,
  viewport,
  watermarkOpacity,
  width,
  zeroVolumeIsMissing = false,
}: IBuildTradingViewNativeChartSceneOptions): ITradingViewNativeChartScene {
  'worklet';

  const primarySeries = getTradingViewNativePrimarySeriesModel(chartType);
  const visibleSubIndicatorPanes = subIndicatorPanes.filter(
    (pane) => pane.isVisible,
  );
  const showYAxis = chartSettings?.options.yAxis ?? true;
  const showHorizontalGrid =
    chartSettings === undefined ||
    chartSettings.grid.style === 'both' ||
    chartSettings.grid.style === 'horizontal';
  const showVerticalGrid =
    chartSettings === undefined ||
    chartSettings.grid.style === 'both' ||
    chartSettings.grid.style === 'vertical';
  // Ticks, the crosshair, and the latest price all use the axis display precision.
  const axisLabelDecimalPlaces = priceAxisDecimalPlaces ?? priceDecimalPlaces;
  const resolvedCurrentPriceLabel =
    currentPriceLabel ??
    getTradingViewNativeCurrentPriceLabel(points, axisLabelDecimalPlaces);
  let resolvedPriceAxisWidth = showYAxis ? Math.max(priceAxisWidth ?? 0, 0) : 0;
  if (showYAxis && !Number.isFinite(priceAxisWidth)) {
    const volumeAxisLabel = hasVolume
      ? getTradingViewNativeVolumeAxisLabel(points)
      : '';
    const subIndicatorAxisLabel = getTradingViewNativeSubIndicatorAxisLabel(
      visibleSubIndicatorPanes,
    );
    const chartComponentPriceAxisLabel =
      getTradingViewNativeChartComponentPriceAxisLabel(
        componentNodes,
        priceDecimalPlaces,
      );
    const widestSecondaryAxisLabel =
      subIndicatorAxisLabel.length > volumeAxisLabel.length
        ? subIndicatorAxisLabel
        : volumeAxisLabel;
    resolvedPriceAxisWidth =
      getTradingViewNativeLiquidationMapAxisInset(componentNodes) +
      getTradingViewNativePriceAxisWidth({
        currentPriceLabelWidth: measureTextWidth(
          chartSettings?.options.latestPrice === false
            ? ''
            : getTradingViewNativeCurrentPriceAxisLabel(
                resolvedCurrentPriceLabel,
                axisLabelDecimalPlaces,
              ),
          'priceAxis',
        ),
        widestPriceLabelWidth: Math.max(
          measureTextWidth(
            getTradingViewNativePriceAxisLabel(points, axisLabelDecimalPlaces),
            'priceAxis',
          ),
          measureTextWidth(chartComponentPriceAxisLabel, 'priceAxis'),
        ),
        widestVolumeLabelWidth: measureTextWidth(
          widestSecondaryAxisLabel,
          'priceAxis',
        ),
      });
  }
  const chartWidth = getTradingViewNativeChartWidth(
    width,
    resolvedPriceAxisWidth,
  );
  const zoomScale = getTradingViewNativeDrawnZoomScale(viewport.zoomScale);
  const offset = clampTradingViewNativePanOffset({
    chartWidth,
    initialRightOffset: viewport.initialRightOffset,
    offset: viewport.offset,
    pointCount: points.length,
    zoomScale,
  });
  // The floating axis reveals more bars without moving the viewport anchor.
  const axisOverlayWidth = compactPriceLabels ? resolvedPriceAxisWidth : 0;
  const visiblePointRange = getTradingViewNativeVisiblePointRange({
    rightOverlayWidth: axisOverlayWidth,
    chartWidth,
    initialRightOffset: viewport.initialRightOffset,
    offset,
    pointCount: points.length,
    zoomScale,
  });
  const subIndicatorPaneStackLayout =
    getTradingViewNativeSubIndicatorPaneStackLayout({
      height,
      paneCount: visibleSubIndicatorPanes.length,
      timeAxisAboveIndicators,
      panes: visibleSubIndicatorPanes,
      timeAxisHeight,
    });
  const subIndicatorPaneStackHeight = subIndicatorPaneStackLayout.height;
  const customPaintStyles: Record<
    string,
    ITradingViewNativeChartScenePaintStyle
  > = {};
  if (chartSettings) {
    customPaintStyles[BACKGROUND_PAINT_ID] = {
      color: chartSettings.background.colors[0],
      opacity: 1,
    };
    customPaintStyles[GRID_HORIZONTAL_PAINT_ID] = {
      color: chartSettings.grid.horizontalColor,
      dash: [GRID_LINE_DASH_LENGTH, GRID_LINE_DASH_GAP],
      opacity: marketDetailLayout ? 0.55 : 1,
    };
    customPaintStyles[GRID_VERTICAL_PAINT_ID] = {
      color: chartSettings.grid.verticalColor,
      dash: [GRID_LINE_DASH_LENGTH, GRID_LINE_DASH_GAP],
      opacity: marketDetailLayout ? 0.55 : 1,
    };
    customPaintStyles[CROSSHAIR_PAINT_ID] = {
      color: chartSettings.crossLine.color,
      dash:
        chartSettings.crossLine.style === 'dashed'
          ? [CROSSHAIR_LINE_DASH_LENGTH, CROSSHAIR_LINE_DASH_GAP]
          : undefined,
      opacity: CROSSHAIR_LINE_OPACITY,
    };
    appendTradingViewNativePrimarySeriesPaintStyles({
      chartSettings,
      customPaintStyles,
    });
    for (const direction of ['up', 'down'] as const) {
      const colorKey = direction === 'up' ? 'upColor' : 'downColor';
      customPaintStyles[LATEST_PRICE_LINE_PAINT_IDS[direction]] = {
        color: chartSettings.latestPriceLine[colorKey],
        // The latest price line is always dashed; any stored style is ignored.
        dash: [CURRENT_PRICE_LINE_DASH_LENGTH, CURRENT_PRICE_LINE_DASH_GAP],
        opacity: 1,
      };
      customPaintStyles[LATEST_PRICE_LABEL_PAINT_IDS[direction]] = {
        color: chartSettings.latestPriceLine[colorKey],
        opacity: 1,
      };
    }
  }
  const backgroundRect = { height, width, x: 0, y: 0 };
  const commands: ITradingViewNativeChartSceneCommand[] =
    chartSettings?.background.style === 'gradient'
      ? [
          {
            colors: [...chartSettings.background.colors],
            kind: 'linearGradientRect',
            rect: backgroundRect,
          },
        ]
      : [
          {
            ...backgroundRect,
            customPaintId: chartSettings ? BACKGROUND_PAINT_ID : undefined,
            kind: 'rect',
            paint: 'background',
          },
        ];
  const appendWatermark = (layout: ITradingViewNativeChartLayout | null) => {
    'worklet';
    const rect = getTradingViewNativeWatermarkLayout({
      canvasWidth: chartWidth,
      isMobileLayout,
      mainChartBottom:
        layout?.priceChartHeight ??
        height - timeAxisHeight - subIndicatorPaneStackHeight,
    });
    if (rect) {
      rect.x += axisOverlayWidth / 2;
      rect.y += layout?.priceChartTop ?? 0;
      commands.push({ kind: 'watermark', opacity: watermarkOpacity, rect });
    }
  };

  const normalizedViewport = {
    ...(viewport.initialRightOffset
      ? { initialRightOffset: viewport.initialRightOffset }
      : {}),
    ...(viewport.initialRightOffsetResolved
      ? { initialRightOffsetResolved: true as const }
      : {}),
    offset,
    zoomScale,
  };
  const emptyScene = {
    layout: null,
    autoPriceRange: null,
    commands,
    crosshairPointIndex: null,
    crosshairPosition: null,
    customPaintStyles,
    priceAxisWidth: resolvedPriceAxisWidth,
    subIndicatorLegendHitRegions: [],
    viewport: normalizedViewport,
    visiblePointRange,
  };
  if (!points.length || chartWidth <= 0) {
    appendWatermark(null);
    return emptyScene;
  }

  const priceAxisX = CHART_HORIZONTAL_PADDING + chartWidth;
  const seriesWidth = chartWidth + axisOverlayWidth;
  const gridRight = axisOverlayWidth ? width : priceAxisX + 4;
  const overlayTicks: ITradingViewNativeChartSceneCommand[] = [];
  const axisTickCommands = axisOverlayWidth ? overlayTicks : commands;
  const priceLabelRight =
    compactPriceLabels && !marketDetailLayout
      ? width - TRADING_VIEW_NATIVE_PRICE_AXIS_EXTRA_WIDTH
      : undefined;
  const getAxisTickX = (text: string) => {
    'worklet';
    return priceLabelRight === undefined
      ? priceAxisX + PRICE_AXIS_LABEL_LEFT_PADDING
      : priceLabelRight -
          FLOATING_PRICE_LABEL_HORIZONTAL_PADDING -
          measureTextWidth(text, 'priceAxis');
  };

  const scalePointRange = autoScalePointRange ?? visiblePointRange;
  const compareScene = compareSeries.length
    ? prepareTradingViewNativeCompareScene({
        compareSeries,
        points,
        scalePointRange,
        visiblePointRange,
      })
    : null;
  if (compareScene) {
    registerTradingViewNativeComparePaints({
      customPaintStyles,
      prepared: compareScene,
    });
  }
  // Symbols on the same % scale read the axis in percent of the first
  // visible bar, which a linear scale keeps straight.
  const isPercentScale = Boolean(compareScene?.isPercentScale);
  const layout = getTradingViewNativeChartLayout({
    dateFormatTemplate,
    autoScalePointRange: scalePointRange,
    additionalPriceRange: mergeTradingViewNativePriceRanges({
      additionalPriceRange: compareScene
        ? getTradingViewNativeComparePriceRange({
            prepared: compareScene,
            scalePointRange,
          })
        : null,
      priceRange: getTradingViewNativeIndicatorPriceRange({
        ...scalePointRange,
        series: indicatorSeries,
      }),
    }),
    candleIntervalSeconds,
    chartType,
    timeAxisAboveIndicators,
    contentBottomInset: subIndicatorPaneStackHeight,

    // Leave the expand and scale controls a clear strip beneath the candles.
    priceChartBottomPadding: marketDetailLayout && !hasVolume ? 40 : undefined,
    // The held quote overlays the plot so inspecting a candle cannot move it.
    priceChartTop: marketDetailLayout
      ? PRICE_LEGEND_TOP + LEGEND_FONT_SIZE + 4
      : undefined,
    hasVolume,
    height,
    denseTimeTicks: marketDetailLayout,
    minimumTimeTickIndexSpacing:
      getTradingViewNativeTimeTickMinimumIndexSpacing(
        TRADING_VIEW_NATIVE_CANDLE_STEP * zoomScale,
        marketDetailLayout ? measureTextWidth('00:00', 'axis') + 12 : undefined,
      ),
    points,
    pinnedPriceRange,
    priceAxisWidth: resolvedPriceAxisWidth,
    priceAxisTickCount,
    timeAxisHeight,
    priceRangeScale,
    priceScaleMode: isPercentScale ? 'linear' : priceScaleMode,
    visiblePointRange,
    width,
  });
  appendWatermark(layout);
  if (!layout) {
    return emptyScene;
  }
  const percentBase =
    isPercentScale && compareScene ? compareScene.mainBase : null;

  const {
    mainChartBottom,
    maxPrice,
    maxVolume,
    minPrice,
    priceChartHeight,
    priceScaleMode: resolvedPriceScaleMode,
    priceTicks,
    timeAxisY,
    timeTicks,
    volumeBottom,
    volumeHeight,
    volumeTicks,
    volumeTop,
  } = layout;
  const subIndicatorLayouts = getTradingViewNativeSubIndicatorPaneLayouts({
    endIndex: scalePointRange.endIndex,
    panes: visibleSubIndicatorPanes,
    stackBottom: subIndicatorPaneStackLayout.bottom,
    stackTop: subIndicatorPaneStackLayout.top,
    startIndex: scalePointRange.startIndex,
  });
  const indicatorsBelowTimeAxis =
    timeAxisAboveIndicators && subIndicatorLayouts.length > 0;
  const plotBottom = indicatorsBelowTimeAxis ? height : timeAxisY;
  const getPointX = (index: number) =>
    getTradingViewNativeCandleX({
      index,
      initialRightOffset: viewport.initialRightOffset,
      offset,
      pointCount: points.length,
      priceAxisX,
      zoomScale,
    });
  const chartClip = {
    height,
    width: seriesWidth,
    x: CHART_HORIZONTAL_PADDING,
    y: 0,
  };
  const mainChartClip = {
    height: mainChartBottom,
    width,
    x: 0,
    y: 0,
  };

  // The map's own pointer when the chart tracks one, the crosshair otherwise.
  let liquidationMapScenePointer: { x: number; y: number } | undefined;
  if (liquidationMapPointer !== undefined) {
    liquidationMapScenePointer = liquidationMapPointer ?? undefined;
  } else if (crosshair.visible) {
    liquidationMapScenePointer = crosshair;
  }
  const liquidationMap = getTradingViewNativeLiquidationMapScene({
    canvasWidth: width,
    components: componentNodes,
    cornerControl,
    customPaintStyles,
    edgeControl,
    maxPrice,
    measureTextWidth,
    minPrice,
    plotLeft: CHART_HORIZONTAL_PADDING,
    plotWidth: chartWidth,
    pointer: liquidationMapScenePointer,
    priceAxisX,
    priceChartHeight,
    priceScaleMode: resolvedPriceScaleMode,
    referencePrice: lastTradedPrice ?? points[points.length - 1]?.c,
  });
  const showHorizontalGridLines =
    showHorizontalGrid && !liquidationMap.hidesHorizontalGrid;
  const dividerRightEdgeX =
    timeAxisAboveIndicators || extendTimeAxisBorderToCanvasEdge
      ? width
      : priceAxisX;
  const hairline = 1 / pixelRatio;
  const timeAxisTopEdge = Math.round(timeAxisY * pixelRatio) / pixelRatio;
  const timeAxisBottomEdge =
    Math.round((timeAxisY + timeAxisHeight) * pixelRatio) / pixelRatio;
  const timeAxisCenterY = (timeAxisTopEdge + timeAxisBottomEdge) / 2;
  if (timeAxisAboveIndicators && drawTimeAxisBorders) {
    for (const y of [timeAxisTopEdge, timeAxisBottomEdge - hairline]) {
      commands.push({
        kind: 'rect',
        paint: 'gridSolidLine',
        x: CHART_HORIZONTAL_PADDING,
        y,
        width: dividerRightEdgeX - CHART_HORIZONTAL_PADDING,
        height: hairline,
      });
    }
  } else if (!timeAxisAboveIndicators && !marketDetailLayout) {
    commands.push({
      kind: 'line',
      paint: 'gridSolidLine',
      x1: CHART_HORIZONTAL_PADDING,
      x2: dividerRightEdgeX,
      y1: timeAxisY,
      y2: timeAxisY,
    });
  }
  // Under the price axis labels.
  commands.push(...liquidationMap.axisCommands);
  commands.push(...liquidationMap.plotBackgroundCommands);
  const detailPriceTicks: { text: string; y: number }[] = [];
  const mainAxisTicks =
    percentBase === null
      ? priceTicks.map(({ price, y }) => {
          const decimals = Math.max(
            0,
            Math.min(12, Math.floor(priceAxisDecimalPlaces ?? 0)),
          );
          let tickPrice = price;
          if (priceAxisDecimalPlaces !== undefined) {
            const scale = 10 ** decimals;
            const nearestTick = Math.round(price * scale);
            const boundary = nearestTick / scale;
            // Remove only machine-scale interpolation error before truncating ticks.
            if (
              Number.isSafeInteger(nearestTick) &&
              Math.abs(price - boundary) <= Math.abs(price) * Number.EPSILON * 4
            ) {
              tickPrice = boundary;
            }
          }
          let text = formatTradingViewNativePriceTick(
            tickPrice,
            4,
            priceAxisDecimalPlaces ?? priceDecimalPlaces,
            priceAxisDecimalPlaces === undefined ? 'round' : 'truncate',
          );
          if (decimals > 0 && text !== '--') {
            // Keep axis ticks aligned without padding actual price labels.
            const [integer, fraction = ''] = text.split('.');
            text = `${integer}.${fraction.padEnd(decimals, '0')}`;
          }
          return { text, y };
        })
      : getTradingViewNativePercentAxisTicks({ layout, mainBase: percentBase });
  for (const { text, y } of mainAxisTicks) {
    if (showHorizontalGridLines) {
      commands.push({
        ...(chartSettings ? { customPaintId: GRID_HORIZONTAL_PAINT_ID } : {}),
        kind: 'line',
        paint: 'gridLine',
        x1: CHART_HORIZONTAL_PADDING,
        x2: gridRight,
        y1: y,
        y2: y,
      });
    }
    if (showYAxis && marketDetailLayout) detailPriceTicks.push({ text, y });
    if (showYAxis && !marketDetailLayout) {
      axisTickCommands.push({
        font: 'priceAxis',
        kind: 'text',
        paint: 'axisText',
        text,
        x: getAxisTickX(text),
        y: y + priceAxisFontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET,
      });
    }
  }
  for (const { volume, y } of volumeTicks) {
    const text = formatTradingViewNativeVolume(volume);
    if (showHorizontalGridLines) {
      commands.push({
        ...(chartSettings ? { customPaintId: GRID_HORIZONTAL_PAINT_ID } : {}),
        kind: 'line',
        paint: 'gridLine',
        x1: CHART_HORIZONTAL_PADDING,
        x2: gridRight,
        y1: y,
        y2: y,
      });
    }
    if (showYAxis) {
      axisTickCommands.push({
        font: 'priceAxis',
        kind: 'text',
        paint: 'axisText',
        text,
        x: getAxisTickX(text),
        y: y + priceAxisFontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET,
      });
    }
  }

  commands.push({ kind: 'clip', rect: chartClip });
  function appendVerticalLine(
    x: number,
    paint: 'gridLine' | 'crosshairLine',
    paintId: string,
    top: number,
  ) {
    const line = {
      ...(chartSettings ? { customPaintId: paintId } : {}),
      kind: 'line' as const,
      paint,
      x1: x,
      x2: x,
      y1: top,
      y2: timeAxisY,
    };
    commands.push(line);
    if (indicatorsBelowTimeAxis) {
      commands.push({
        ...line,
        y1: subIndicatorPaneStackLayout.top,
        y2: plotBottom,
      });
    }
  }
  const timeTextY = marketDetailLayout
    ? timeAxisY + timeAxisHeight - MARKET_CHART_TIME_LABEL_BOTTOM_INSET
    : timeAxisY + (timeAxisHeight + timeAxisFontSize) / 2;
  let lastTimeLabelRight = -Infinity;
  for (const tick of timeTicks) {
    const x = getPointX(tick.index);
    const labelWidth = measureTextWidth(tick.label, 'axis');
    const labelX = x - labelWidth / 2;
    if (showVerticalGrid) {
      appendVerticalLine(
        x,
        'gridLine',
        GRID_VERTICAL_PAINT_ID,
        marketDetailLayout ? (layout.priceChartTop ?? 0) : 0,
      );
    }
    const textLeft = marketDetailLayout
      ? Math.max(0, Math.min(labelX, priceAxisX - labelWidth))
      : labelX;
    if (
      !marketDetailLayout ||
      (x >= 0 && x <= priceAxisX && textLeft >= lastTimeLabelRight + 4)
    ) {
      lastTimeLabelRight = textLeft + labelWidth;
      commands.push({
        font: 'axis',
        kind: 'text',
        paint: 'axisText',
        ...(timeAxisAboveIndicators && { centerInk: 'vertical' as const }),
        text: tick.label,
        x: textLeft,
        y: timeAxisAboveIndicators ? timeAxisCenterY : timeTextY,
      });
    }
  }
  commands.push({ kind: 'restore' });

  const candleBodyWidth = TRADING_VIEW_NATIVE_CANDLE_BODY_WIDTH * zoomScale;
  commands.push({
    kind: 'clip',
    rect: {
      height: mainChartBottom,
      width: seriesWidth,
      x: CHART_HORIZONTAL_PADDING,
      y: 0,
    },
  });
  // Drawn first inside the plot clip, so candles and indicators stay on top.
  commands.push(...liquidationMap.plotCommands);
  if (percentBase !== null) {
    const baseY = getTradingViewNativePriceY(percentBase, layout);
    commands.push({
      kind: 'line',
      paint: 'percentBaseLine',
      x1: CHART_HORIZONTAL_PADDING,
      x2: priceAxisX,
      y1: baseY,
      y2: baseY,
    });
  }
  appendIndicatorFillCommands({
    commands,
    customPaintStyles,
    endIndex: visiblePointRange.endIndex,
    getPointX,
    indicatorSeries,
    layout,
    startIndex: visiblePointRange.startIndex,
  });
  appendTradingViewNativePrimarySeriesCommands({
    candleBodyWidth,
    chartSettings,
    commands,
    getPointX,
    layout,
    points,
    primarySeries,
    visiblePointRange,
  });
  for (
    let index = visiblePointRange.startIndex;
    index < visiblePointRange.endIndex;
    index += 1
  ) {
    const point = points[index];
    if (point) {
      const paint = isTradingViewNativePriceUp(point) ? 'up' : 'down';
      const volumeBarHeight = getTradingViewNativeVolumeBarHeight({
        maxVolume,
        volume: point.v,
        volumeHeight,
      });
      if (volumeBarHeight > 0) {
        const renderedVolumeBarHeight = Math.max(volumeBarHeight, 1);
        commands.push({
          height: renderedVolumeBarHeight,
          kind: 'rect',
          paint: paint === 'up' ? 'upVolume' : 'downVolume',
          width: candleBodyWidth,
          x: getPointX(index) - candleBodyWidth / 2,
          y: volumeBottom - renderedVolumeBarHeight,
        });
      }
    }
  }
  appendIndicatorCommands({
    commands,
    customPaintStyles,
    endIndex: visiblePointRange.endIndex,
    getPointX,
    indicatorSeries,
    layout,
    startIndex: visiblePointRange.startIndex,
  });
  if (compareScene) {
    appendTradingViewNativeCompareLineCommands({
      commands,
      endIndex: visiblePointRange.endIndex,
      getPointX,
      layout,
      prepared: compareScene,
      startIndex: visiblePointRange.startIndex,
    });
  }
  commands.push({ kind: 'restore' });

  appendTradingViewNativeSubIndicatorCommands({
    candleBodyWidth,
    chartWidth: seriesWidth,
    axisTickCommands,
    gridRight,
    commands,
    customPaintStyles,
    dividerRightEdgeX,
    skipFirstDivider: indicatorsBelowTimeAxis,
    priceAxisFontSize: timeAxisAboveIndicators
      ? priceAxisFontSize
      : AXIS_FONT_SIZE,
    endIndex: visiblePointRange.endIndex,
    getPointX,
    layouts: subIndicatorLayouts,
    getAxisTickX,
    priceAxisX,
    startIndex: visiblePointRange.startIndex,
  });

  // What is drawn over the totals of a liquidation map on the plot.
  const liquidationMapTotalMarks: ITradingViewNativeChartSceneRect[] = [];
  const visiblePriceExtrema =
    primarySeries.priceSource === 'close'
      ? null
      : getTradingViewNativePriceExtrema({
          ...visiblePointRange,
          points,
        });
  if (visiblePriceExtrema) {
    commands.push({ kind: 'clip', rect: mainChartClip });
    const extrema = visiblePriceExtrema.low
      ? [visiblePriceExtrema.high, visiblePriceExtrema.low]
      : [visiblePriceExtrema.high];
    const pointRadius = candleBodyWidth / 2;
    // A rail on the left covers the start of the plot, and candles with it.
    const coveredStart = liquidationMap.coveredRects.find(
      (rect) => rect.x <= CHART_HORIZONTAL_PADDING,
    );
    for (const extremum of extrema) {
      const anchorX = getPointX(extremum.index);
      const y = getTradingViewNativePriceY(extremum.price, layout);
      const isPointVisible =
        (!marketDetailLayout ||
          (y >= (layout.priceChartTop ?? 0) && y <= mainChartBottom)) &&
        anchorX >= CHART_HORIZONTAL_PADDING - pointRadius &&
        anchorX <= priceAxisX + axisOverlayWidth + pointRadius;
      if (isPointVisible) {
        const text = formatTradingViewNativePriceTick(
          extremum.price,
          4,
          priceDecimalPlaces,
        );
        const textWidth = measureTextWidth(text, 'legend');
        const horizontalLayout =
          getTradingViewNativePriceExtremumHorizontalLayout({
            anchorX,
            canvasWidth: marketDetailLayout
              ? priceAxisX + axisOverlayWidth
              : width,
            clearFromX: coveredStart && coveredStart.x + coveredStart.width,
            textWidth,
          });
        const labelY = marketDetailLayout
          ? Math.min(
              mainChartBottom - LEGEND_FONT_SIZE / 2,
              y + (extremum === visiblePriceExtrema.high ? -8 : 8),
            )
          : y;
        if (marketDetailLayout) {
          commands.push({
            kind: 'line',
            paint: 'axisText',
            x1: anchorX,
            x2: anchorX,
            y1: y,
            y2: labelY,
          });
        }
        commands.push(
          {
            kind: 'line',
            paint: 'axisText',
            x1: anchorX,
            x2: horizontalLayout.lineEndX,
            y1: labelY,
            y2: labelY,
          },
          {
            font: 'legend',
            kind: 'text',
            paint: 'axisText',
            text,
            x: horizontalLayout.textX,
            y: labelY + LEGEND_FONT_SIZE / 2 - 1,
          },
        );
        const labelLeft = Math.min(anchorX, horizontalLayout.textX);
        liquidationMapTotalMarks.push({
          height: LEGEND_FONT_SIZE,
          width:
            Math.max(anchorX, horizontalLayout.textX + textWidth) - labelLeft,
          x: labelLeft,
          y: labelY - LEGEND_FONT_SIZE / 2,
        });
      }
    }
    commands.push({ kind: 'restore' });
  }

  const isCrossLineEnabled = chartSettings?.options.crossLine ?? true;
  const isOwnCrosshairVisible = crosshair.visible && isCrossLineEnabled;
  let crosshairPointIndex: number | null = null;
  let crosshairX: number | null = null;
  let crosshairTimestamp: number | null = null;
  let crosshairY: number | null = null;
  let isFollowingCrosshair = false;
  if (isOwnCrosshairVisible) {
    crosshairPointIndex = getTradingViewNativePointIndexAtX({
      initialRightOffset: viewport.initialRightOffset,
      offset,
      pointCount: points.length,
      priceAxisX,
      x: crosshair.x,
      zoomScale,
    });
    if (crosshairPointIndex !== null) {
      crosshairX = getPointX(crosshairPointIndex);
      crosshairTimestamp = points[crosshairPointIndex].t;
    } else {
      crosshairX = crosshair.x;
      const anchorIndex = crosshairX < getPointX(0) ? 0 : points.length - 1;
      const distance = Math.round(
        (crosshairX - getPointX(anchorIndex)) /
          (TRADING_VIEW_NATIVE_CANDLE_STEP * zoomScale),
      );
      crosshairTimestamp = getTradingViewNativeCandleTimestampAtOffset({
        timestamp: points[anchorIndex].t,
        candleIntervalSeconds,
        candleTimeMode,
        offset: distance,
      });
    }
    const pinnedPriceIsOutsideChart =
      crosshair.price !== undefined &&
      (crosshair.price < minPrice || crosshair.price > maxPrice);
    crosshairY = pinnedPriceIsOutsideChart
      ? null
      : Math.min(
          Math.max(
            crosshair.price === undefined
              ? crosshair.y
              : getTradingViewNativePriceY(crosshair.price, layout),
            0,
          ),
          plotBottom,
        );
  } else if (isCrossLineEnabled && syncedCrosshair) {
    const slot = getTradingViewNativeCandleSlotAtTime({
      candleIntervalSeconds,
      candleTimeMode,
      points,
      time: syncedCrosshair.time,
    });
    if (slot) {
      const anchorIndex = Math.min(Math.max(slot.index, 0), points.length - 1);
      const slotX =
        getPointX(anchorIndex) +
        (slot.index - anchorIndex) *
          TRADING_VIEW_NATIVE_CANDLE_STEP *
          zoomScale;
      // A time scrolled out of view leaves this chart without a crosshair.
      if (slotX >= CHART_HORIZONTAL_PADDING && slotX <= priceAxisX) {
        isFollowingCrosshair = true;
        crosshairPointIndex = slot.index === anchorIndex ? anchorIndex : null;
        crosshairX = slotX;
        crosshairTimestamp = slot.timestamp;
        const { price } = syncedCrosshair;
        if (price !== null && price >= minPrice && price <= maxPrice) {
          crosshairY = getTradingViewNativePriceY(price, layout);
        }
      }
    }
  }
  // A followed crosshair keeps its time line where its price is off the chart.
  const showCrosshairTimeLine =
    crosshairX !== null && (crosshairY !== null || isFollowingCrosshair);
  if (crosshairX !== null && showCrosshairTimeLine) {
    commands.push({
      kind: 'clip',
      rect: {
        height: plotBottom,
        width: chartWidth,
        x: CHART_HORIZONTAL_PADDING,
        y: 0,
      },
    });
    appendVerticalLine(crosshairX, 'crosshairLine', CROSSHAIR_PAINT_ID, 0);
    if (
      crosshairY !== null &&
      (!indicatorsBelowTimeAxis ||
        crosshairY <= timeAxisY ||
        crosshairY >= subIndicatorPaneStackLayout.top)
    ) {
      commands.push({
        ...(chartSettings ? { customPaintId: CROSSHAIR_PAINT_ID } : {}),
        kind: 'line',
        paint: 'crosshairLine',
        x1: CHART_HORIZONTAL_PADDING,
        x2: priceAxisX,
        y1: crosshairY,
        y2: crosshairY,
      });
    }
    commands.push({ kind: 'restore' });
  }

  const latestPointIndex = points.length - 1;
  const latestPoint = points[latestPointIndex];
  const legendPointIndex = crosshairPointIndex ?? latestPointIndex;
  const legendPoint = points[legendPointIndex] ?? latestPoint;
  const previousLegendPoint =
    legendPointIndex > 0 ? points[legendPointIndex - 1] : undefined;
  const legend = getTradingViewNativeChartLegend(
    legendPoint,
    candleLabels,
    chartType,
    previousLegendPoint?.c,
    priceDecimalPlaces,
  );
  const trendValuePaint: ITradingViewNativeChartScenePaint = legend.isUp
    ? 'up'
    : 'down';
  const legendValuePaint: ITradingViewNativeChartScenePaint =
    primarySeries.colorRole === 'directional'
      ? trendValuePaint
      : primarySeries.colorRole;
  const measureLegendTextWidth = (text: string) =>
    measureTextWidth(text, 'legend');
  // Emitted after the plot's lines, the latest price line among them, so a
  // line crossing a legend row passes under its background and text.
  const legendCommands: ITradingViewNativeChartSceneCommand[] = [];
  // The candle under the chart's own crosshair is described in a floating
  // window or in the legend at the top, as the settings say. A crosshair
  // followed from another chart shows neither: that chart has it.
  const dataPanelStyle = chartSettings?.dataPanel ?? 'window';
  // The top style goes in the price row. A chart without that row, e.g. a
  // compact one, has no place for it and shows the window.
  const showsDataPanelWindow =
    dataPanelStyle === 'window' ||
    (dataPanelStyle === 'top' && !(showLegend && showPriceLegend));
  const dataPanelLabels =
    dataPanelStyle === 'none' ? undefined : candleLabels.dataPanel;
  const dataPanelRows =
    dataPanelLabels && isOwnCrosshairVisible && crosshairPointIndex !== null
      ? getTradingViewNativeDataPanelRows({
          chartType,
          labels: dataPanelLabels,
          point: legendPoint,
          previousClose: previousLegendPoint?.c,
          priceDecimalPlaces,
          showChange: chartSettings?.options.priceChange !== false,
          // Decided by the candles in view, so the panel keeps its rows while
          // the crosshair moves over a candle without trades.
          showVolume:
            getTradingViewNativeMaxVolume({ ...visiblePointRange, points }) > 0,
          time: formatTradingViewNativeDataPanelTime(
            legendPoint.t,
            candleIntervalSeconds,
            dateFormatTemplate,
          ),
          zeroVolumeIsMissing,
        })
      : null;
  const getDataPanelLayout = (top: number) =>
    showsDataPanelWindow && dataPanelRows && crosshairX !== null
      ? getTradingViewNativeDataPanelLayout({
          crosshairX,
          maxBottom: timeAxisY,
          measureTextWidth: (text) => measureTextWidth(text, 'dataPanel'),
          plotLeft: CHART_HORIZONTAL_PADDING,
          plotRight: priceAxisX,
          rows: dataPanelRows,
          top,
        })
      : null;
  // The none style describes the candle under the chart's own crosshair
  // nowhere, so the price row leaves the top while one is held, as it does
  // for the window.
  const hidesPriceRowForNone =
    dataPanelStyle === 'none' &&
    candleLabels.dataPanel !== undefined &&
    isOwnCrosshairVisible &&
    crosshairPointIndex !== null;
  // The window says all the price row says about its candle and more, so it
  // replaces that row wherever it fits, which does not depend on where it
  // starts. Without the row, the legend rows under it move up; the plot does
  // not move. A market detail chart shows its price row only for the candle
  // under the crosshair.
  const showPriceLegendRow =
    showPriceLegend &&
    (!marketDetailLayout || crosshairPointIndex !== null) &&
    !hidesPriceRowForNone &&
    getDataPanelLayout(0) === null;
  // The top style lists what the price row lacks after it.
  const topDataPanelItems: ITradingViewNativeLegendItem[] = [];
  if (dataPanelStyle === 'top' && dataPanelRows) {
    for (const key of ['amplitude', 'volume', 'time'] as const) {
      const row = dataPanelRows.find((candidate) => candidate.key === key);
      if (row) topDataPanelItems.push({ label: row.label, value: row.value });
    }
  }
  // Where the rows of the main legend end, for the data panel under them.
  let mainLegendBottom = PRICE_LEGEND_TOP - LEGEND_BACKGROUND_VERTICAL_PADDING;
  let compareLegendHitRegions: ITradingViewNativeCompareLegendHitRegion[] = [];
  const referenceLineCoverRects: ITradingViewNativeChartSceneRect[] = [];
  const appendLegendRows = (
    layouts: ITradingViewNativeChartLegendRowLayout[],
    maxBottom = Number.POSITIVE_INFINITY,
  ) => {
    for (const rowLayout of layouts) {
      if (
        rowLayout.backgroundRect.y + rowLayout.backgroundRect.height >
        maxBottom
      ) {
        return;
      }
      referenceLineCoverRects.push(rowLayout.backgroundRect);
      appendLegendCommands({
        commands: legendCommands,
        layout: rowLayout,
        trendValuePaint,
        valuePaint: legendValuePaint,
      });
    }
  };
  if (showLegend) {
    // The price and indicator rows stack down from the top. Rows that would
    // run past the main chart, onto the time axis or the sub-indicator panes,
    // are left out; a short chart with many indicators shows the first ones.
    const priceLegendLayouts = showPriceLegendRow
      ? getTradingViewNativeChartLegendRowLayouts({
          separateChange: marketDetailLayout,
          items: [
            ...(chartSettings?.options.priceChange === false
              ? legend.priceItems.filter(
                  (item) => item.valueColorRole !== 'trend',
                )
              : legend.priceItems),
            ...topDataPanelItems,
          ],
          maxX: marketDetailLayout ? width : priceAxisX,
          measureTextWidth: measureLegendTextWidth,
          top: PRICE_LEGEND_TOP,
        })
      : [];
    appendLegendRows(priceLegendLayouts, mainChartBottom);
    let mainIndicatorLegendTop =
      PRICE_LEGEND_TOP +
      priceLegendLayouts.reduce(
        (legendHeight, row) => legendHeight + row.backgroundRect.height,
        0,
      );
    // One legend row per indicator whose series carry a legend label.
    for (const indicator of [
      'MA',
      'EMA',
      'WMA',
      'VWMA',
      'SUPERTREND',
      'ENV',
      'VWAP',
      'DC',
    ] as const) {
      const items = indicatorSeries.flatMap((series) => {
        const value = series.values[legendPointIndex];
        return series.indicator === indicator &&
          series.visible !== false &&
          series.legendLabel &&
          value !== null &&
          value !== undefined &&
          Number.isFinite(value) &&
          series.style
          ? [
              {
                customPaintId: `${getMainIndicatorPaintId(series)}:legend`,
                label: series.legendLabel,
                value: formatTradingViewNativePriceTick(
                  value,
                  4,
                  priceDecimalPlaces,
                ),
              },
            ]
          : [];
      });
      const layouts = getTradingViewNativeChartLegendRowLayouts({
        items,
        maxX: priceAxisX,
        measureTextWidth: measureLegendTextWidth,
        top: mainIndicatorLegendTop,
      });
      appendLegendRows(layouts, mainChartBottom);
      mainIndicatorLegendTop += layouts.reduce(
        (legendHeight, row) => legendHeight + row.backgroundRect.height,
        0,
      );
    }
    mainLegendBottom =
      mainIndicatorLegendTop - LEGEND_BACKGROUND_VERTICAL_PADDING;
    if (compareScene) {
      const compareLegend = appendTradingViewNativeCompareLegendCommands({
        commands: legendCommands,
        maxBottom: mainChartBottom,
        maxX: priceAxisX,
        measureTextWidth: measureLegendTextWidth,
        pointIndex: legendPointIndex,
        prepared: compareScene,
        top: mainIndicatorLegendTop,
      });
      compareLegendHitRegions = compareLegend.hitRegions;
      for (const region of compareLegendHitRegions) {
        referenceLineCoverRects.push(region.rect);
      }
      mainLegendBottom = compareLegend.bottom;
    }
    if (hasVolume) {
      appendLegendRows(
        getTradingViewNativeChartLegendRowLayouts({
          items: [legend.volumeItem],
          maxX: marketDetailLayout ? width : priceAxisX,
          measureTextWidth: measureLegendTextWidth,
          top: volumeTop + VOLUME_LEGEND_TOP_PADDING,
        }),
      );
    }
  }

  const currentPriceLayout = getTradingViewNativeCurrentPriceLayout({
    labelHeight: CURRENT_PRICE_LABEL_HEIGHT,
    maxPrice,
    minPrice,
    price: latestPoint.c,
    priceChartHeight,
    priceChartTop: layout.priceChartTop,
    priceScaleMode: resolvedPriceScaleMode,
  });
  const showLatestPrice = chartSettings?.options.latestPrice ?? true;
  const chartComponents = {
    nodes: componentNodes,
    priceLabelRight,
    marketDetailLayout,
    compactPriceLabels,
    priceChartTop: layout.priceChartTop,
  };
  const chartComponentCommandLayers =
    appendTradingViewNativeChartComponentCommands({
      commands,
      components: chartComponents,
      priceDecimalPlaces,
      currentPriceLabel:
        showLatestPrice && showYAxis && currentPriceLayout
          ? { price: latestPoint.c, top: currentPriceLayout.labelTop }
          : undefined,
      customPaintStyles,
      drawings: chartDrawings.filter((drawing) => {
        if (drawing.tool !== 'horizontalRay') return true;
        const anchor = drawing.points[0];
        return (
          anchor &&
          drawingPointToScreen(anchor, {
            layout,
            points,
            interval: candleIntervalSeconds,
            viewport: normalizedViewport,
          }).x <= priceAxisX
        );
      }),
      maxPrice,
      measureTextWidth,
      minPrice,
      priceAxisFontSize,
      priceAxisX,
      priceChartHeight,
      priceScaleMode: resolvedPriceScaleMode,
      showYAxis,
      width,
    });

  if (showYAxis && marketDetailLayout) {
    const occupiedTops = Object.values(
      chartComponentCommandLayers.priceLabelTops,
    );
    const clearance = priceAxisFontSize / 2 + 2;
    for (const { text, y } of detailPriceTicks) {
      if (
        !occupiedTops.some(
          (top) =>
            y >= top - clearance &&
            y <= top + CURRENT_PRICE_LABEL_HEIGHT + clearance,
        )
      ) {
        commands.push({
          font: 'priceAxis',
          kind: 'text',
          paint: 'axisText',
          text,
          x:
            width -
            MARKET_DETAIL_BADGE_PADDING_X -
            measureTextWidth(text, 'priceAxis'),
          y: y + priceAxisFontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET,
        });
      }
    }
  }

  const currentPriceLabelCommands: ITradingViewNativeChartSceneCommand[] = [];
  let mainPriceLabelTop: number | null = null;
  // The latest price's line is drawn over the order lines. It takes no press,
  // and a press nearest it is no order's.
  let latestPriceLineHitRegion:
    | ITradingViewNativeReferenceLineHitRegion
    | undefined;
  if (currentPriceLayout && showLatestPrice) {
    const direction = isTradingViewNativePriceUp(latestPoint) ? 'up' : 'down';
    let lineEndX = priceAxisX;
    if (showYAxis) {
      const labelPadding = marketDetailLayout
        ? MARKET_DETAIL_BADGE_PADDING_X
        : FLOATING_PRICE_LABEL_HORIZONTAL_PADDING;
      const labelHeight = compactPriceLabels
        ? MARKET_DETAIL_BADGE_HEIGHT
        : CURRENT_PRICE_LABEL_HEIGHT;
      const currentPriceLabelText =
        percentBase === null
          ? resolvedCurrentPriceLabel
          : formatTradingViewNativePercent(
              getTradingViewNativePercentChange(latestPoint.c, percentBase),
              { signed: true },
            );
      const labelWidth =
        measureTextWidth(currentPriceLabelText, 'priceAxis') + labelPadding * 2;
      const rightAlignedX = (priceLabelRight ?? width) - labelWidth;
      const labelLeft =
        marketDetailLayout || priceLabelRight !== undefined
          ? rightAlignedX
          : Math.min(priceAxisX, rightAlignedX);
      if (priceLabelRight !== undefined) lineEndX = labelLeft;
      const labelTop =
        chartComponentCommandLayers.currentPriceLabelTop ??
        currentPriceLayout.labelTop;
      mainPriceLabelTop = labelTop;
      if (compareScene && mainSeriesLabel) {
        // Names the main series among the compared ones, as TradingView does.
        const tagWidth =
          measureTextWidth(mainSeriesLabel, 'priceAxis') +
          COMPARE_TAG_HORIZONTAL_PADDING * 2;
        const tagRect = {
          height: CURRENT_PRICE_LABEL_HEIGHT,
          width: tagWidth,
          x: priceAxisX - tagWidth,
          y: labelTop,
        };
        referenceLineCoverRects.push(tagRect);
        currentPriceLabelCommands.push(
          {
            ...tagRect,
            ...(chartSettings
              ? { customPaintId: LATEST_PRICE_LABEL_PAINT_IDS[direction] }
              : {}),
            kind: 'rect',
            paint: direction,
          },
          {
            font: 'priceAxis',
            kind: 'text',
            paint: 'currentPriceLabelText',
            text: mainSeriesLabel,
            x: priceAxisX - tagWidth + COMPARE_TAG_HORIZONTAL_PADDING,
            y:
              labelTop +
              CURRENT_PRICE_LABEL_HEIGHT / 2 +
              priceAxisFontSize / 2 +
              PRICE_AXIS_TEXT_BASELINE_OFFSET,
          },
        );
      }
      currentPriceLabelCommands.push(
        {
          ...(chartSettings
            ? { customPaintId: LATEST_PRICE_LABEL_PAINT_IDS[direction] }
            : {}),
          height: labelHeight,
          ...(compactPriceLabels
            ? { kind: 'roundRect' as const, radius: 4 }
            : { kind: 'rect' as const }),
          paint: direction,
          width: labelWidth,
          x: labelLeft,
          y: labelTop + (CURRENT_PRICE_LABEL_HEIGHT - labelHeight) / 2,
        },
        {
          font: 'priceAxis',
          kind: 'text',
          paint: 'currentPriceLabelText',
          text: currentPriceLabelText,
          centerInk:
            priceLabelRight === undefined ? compactPriceLabels : 'vertical',
          x:
            labelLeft +
            (marketDetailLayout && compactPriceLabels
              ? labelWidth / 2
              : labelPadding),
          y:
            labelTop +
            CURRENT_PRICE_LABEL_HEIGHT / 2 +
            (compactPriceLabels
              ? 0
              : priceAxisFontSize / 2 + PRICE_AXIS_TEXT_BASELINE_OFFSET),
        },
      );
    }
    commands.push({
      ...(chartSettings
        ? { customPaintId: LATEST_PRICE_LINE_PAINT_IDS[direction] }
        : {}),
      kind: 'line',
      paint: direction === 'up' ? 'upCurrentPriceLine' : 'downCurrentPriceLine',
      x1: CHART_HORIZONTAL_PADDING,
      x2: lineEndX,
      y1: currentPriceLayout.lineY,
      y2: currentPriceLayout.lineY,
    });
    latestPriceLineHitRegion = {
      id: LATEST_PRICE_LINE_HIT_REGION_ID,
      action: 'drag',
      price: latestPoint.c,
      rect: getTradingViewNativeLineHitRect(currentPriceLayout.lineY, lineEndX),
      isLine: true,
      disabled: true,
    };
  }
  commands.push(...legendCommands);

  const tradeMarkTooltipCommands: ITradingViewNativeChartSceneCommand[] = [];
  const tradeMarkRects: ITradingViewNativeChartSceneRect[] = [];
  const overlayRects: ITradingViewNativeChartSceneRect[] = [];
  appendTradingViewNativeTradeMarkCommands({
    candleIntervalSeconds,
    candleTimeMode,
    commands,
    components: chartComponents,
    crosshair,
    customPaintStyles,
    getPointX,
    markRects: tradeMarkRects,
    maxPrice,
    measureTextWidth,
    minPrice,
    points,
    priceAxisX,
    plotRight: isMobileLayout ? chartClip.x + chartClip.width : priceAxisX,
    priceChartHeight,
    priceScaleMode: resolvedPriceScaleMode,
    priceSource: primarySeries.priceSource,
    tooltipCommands: tradeMarkTooltipCommands,
    tooltipRects: overlayRects,
  });
  referenceLineCoverRects.push(...tradeMarkRects);
  clearTradingViewNativeLiquidationMapTotals({
    getCandles: (left, right) => {
      const rects: ITradingViewNativeChartSceneRect[] = [];
      for (
        let index = visiblePointRange.startIndex;
        index < visiblePointRange.endIndex;
        index += 1
      ) {
        const x = getPointX(index) - candleBodyWidth / 2;
        if (x < right && x + candleBodyWidth > left) {
          const top = getTradingViewNativePriceY(points[index].h, layout);
          rects.push({
            height: getTradingViewNativePriceY(points[index].l, layout) - top,
            width: candleBodyWidth,
            x,
            y: top,
          });
        }
      }
      return rects;
    },
    lines: chartComponentCommandLayers.lineRects,
    marks: [
      ...liquidationMapTotalMarks,
      ...tradeMarkRects,
      // The labels of lines. A line itself leaves a total readable.
      ...chartComponentCommandLayers.hitRegions.flatMap(({ isLine, rect }) =>
        isLine ? [] : [rect],
      ),
    ],
    totals: liquidationMap.plotTotals,
  });

  commands.push(
    ...overlayTicks,
    ...chartComponentCommandLayers.priceLabelCommands,
    ...currentPriceLabelCommands,
  );
  const compareAxisWidth = comparePriceAxisWidths.reduce(
    (total, columnWidth) => total + columnWidth,
    0,
  );
  const compareAxisCommands: ITradingViewNativeChartSceneCommand[] = [];
  if (compareAxisWidth > 0) {
    compareAxisCommands.push({
      ...(chartSettings ? { customPaintId: BACKGROUND_PAINT_ID } : {}),
      height,
      kind: 'rect',
      paint: 'background',
      width: compareAxisWidth,
      x: 0,
      y: 0,
    });
    if (extendTimeAxisBorderToCanvasEdge) {
      // The lines that run to the main canvas's edge go on across the scales.
      for (const y of [
        ...(marketDetailLayout ? [] : [timeAxisY]),
        ...subIndicatorLayouts.map((paneLayout) => paneLayout.top),
      ]) {
        compareAxisCommands.push({
          kind: 'line',
          paint: 'gridSolidLine',
          x1: 0,
          x2: compareAxisWidth,
          y1: y,
          y2: y,
        });
      }
    }
  }
  if (compareScene) {
    appendTradingViewNativeCompareAxisCommands({
      columnWidths: comparePriceAxisWidths,
      commands,
      compareAxisCommands,
      crosshairY: crosshairX === null ? null : crosshairY,
      layout,
      mainLabelTop: mainPriceLabelTop,
      measureTextWidth: (text) => measureTextWidth(text, 'priceAxis'),
      prepared: compareScene,
      priceAxisFontSize,
      reservedLabelTops: chartComponentCommandLayers.reservedPriceLabelTops,
      showYAxis,
      tagRects: referenceLineCoverRects,
      visiblePointRange,
      width,
    });
  }
  commands.push(...chartComponentCommandLayers.textLabelCommands);

  let crosshairPrice: number | null = null;
  if (crosshairX !== null && crosshairY !== null) {
    // A followed crosshair shows the other chart's price as it was sent.
    crosshairPrice = isFollowingCrosshair
      ? (syncedCrosshair?.price ?? null)
      : getTradingViewNativePriceAtY({
          allowOutsideChart:
            crosshairY < (hasVolume ? volumeTop : mainChartBottom),
          maxPrice,
          minPrice,
          priceChartHeight,
          priceChartTop: layout.priceChartTop,
          priceScaleMode: resolvedPriceScaleMode,
          y: crosshairY,
        });
    const crosshairVolume = getTradingViewNativeVolumeAtY({
      maxVolume,
      volumeBottom,
      volumeHeight,
      volumeTop,
      y: crosshairY,
    });
    let crosshairValueText: string | null = null;
    if (crosshairPrice !== null && percentBase !== null) {
      crosshairValueText = formatTradingViewNativePercent(
        getTradingViewNativePercentChange(crosshairPrice, percentBase),
      );
    } else if (crosshairPrice !== null) {
      crosshairValueText = formatTradingViewNativePriceTick(
        crosshairPrice,
        4,
        axisLabelDecimalPlaces,
      );
    } else if (crosshairVolume !== null) {
      crosshairValueText = formatTradingViewNativeVolume(crosshairVolume);
    } else {
      crosshairValueText = getTradingViewNativeSubIndicatorCrosshairValueText({
        layouts: subIndicatorLayouts,
        y: crosshairY,
      });
    }
    if (showYAxis && crosshairValueText !== null) {
      const labelTop = Math.min(
        Math.max(crosshairY - CROSSHAIR_LABEL_HEIGHT / 2, 0),
        plotBottom - CROSSHAIR_LABEL_HEIGHT,
      );
      const labelWidth =
        measureTextWidth(crosshairValueText, 'priceAxis') +
        FLOATING_PRICE_LABEL_HORIZONTAL_PADDING * 2;
      const labelLeft =
        priceLabelRight === undefined
          ? Math.min(priceAxisX, width - labelWidth)
          : priceLabelRight - labelWidth;
      commands.push(
        {
          height: CROSSHAIR_LABEL_HEIGHT,
          kind: 'rect',
          paint: 'crosshairLabelBackground',
          width: labelWidth,
          x: labelLeft,
          y: labelTop,
        },
        {
          font: 'priceAxis',
          kind: 'text',
          paint: 'crosshairLabelText',
          text: crosshairValueText,
          x: labelLeft + FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
          y:
            labelTop +
            CROSSHAIR_LABEL_HEIGHT / 2 +
            priceAxisFontSize / 2 +
            PRICE_AXIS_TEXT_BASELINE_OFFSET,
        },
      );
    }
  }
  if (
    crosshairTimestamp !== null &&
    crosshairX !== null &&
    showCrosshairTimeLine
  ) {
    const timeLabel = formatTradingViewNativeCrosshairTime(
      crosshairTimestamp,
      candleIntervalSeconds,
      dateFormatTemplate,
    );
    const timeTextWidth = measureTextWidth(timeLabel, 'axis');
    const timeLabelWidth = Math.min(
      timeTextWidth + CROSSHAIR_LABEL_HORIZONTAL_PADDING * 2,
      chartWidth,
    );
    if (timeLabelWidth > 0) {
      const timeLabelLeft = Math.min(
        Math.max(crosshairX - timeLabelWidth / 2, CHART_HORIZONTAL_PADDING),
        Math.max(priceAxisX - timeLabelWidth, CHART_HORIZONTAL_PADDING),
      );
      const labelCenterY = timeAxisAboveIndicators
        ? timeAxisCenterY
        : timeAxisY + timeAxisHeight / 2;
      const timeLabelTop = labelCenterY - CROSSHAIR_LABEL_HEIGHT / 2;
      commands.push(
        {
          height: CROSSHAIR_LABEL_HEIGHT,
          kind: 'rect',
          paint: 'crosshairLabelBackground',
          width: timeLabelWidth,
          x: timeLabelLeft,
          y: timeLabelTop,
        },
        {
          font: 'axis',
          kind: 'text',
          paint: 'crosshairLabelText',
          ...(timeAxisAboveIndicators && { centerInk: 'vertical' as const }),
          text: timeLabel,
          x: timeLabelLeft + (timeLabelWidth - timeTextWidth) / 2,
          y: timeAxisAboveIndicators
            ? labelCenterY
            : labelCenterY + timeAxisFontSize / 2 - 1,
        },
      );
    }
  }

  const subIndicatorLegendHitRegions =
    appendTradingViewNativeSubIndicatorLegendCommands({
      commands,
      layouts: subIndicatorLayouts,
      measureTextWidth,
      pointIndex: legendPointIndex,
      priceAxisX,
    });

  const dataPanelLayout = getDataPanelLayout(
    mainLegendBottom + DATA_PANEL_TOP_GAP,
  );
  if (dataPanelLayout) {
    appendTradingViewNativeDataPanelCommands({
      commands,
      layout: dataPanelLayout,
      trendValuePaint,
    });
    overlayRects.push(dataPanelLayout.rect);
  }

  commands.push(...tradeMarkTooltipCommands);
  // A rail is a strip of its own: nothing draws over it, and what it covers
  // takes no press.
  commands.push(...liquidationMap.overlayCommands);
  overlayRects.push(...liquidationMap.coveredRects);

  return {
    autoPriceRange: layout.autoPriceRange,
    layout,
    commands,
    compareLegendHitRegions,
    compareAxisCommands,
    stripCommands: liquidationMap.stripCommands,
    crosshairPointIndex,
    crosshairPosition:
      isOwnCrosshairVisible &&
      crosshairTimestamp !== null &&
      crosshairY !== null
        ? { time: crosshairTimestamp, price: crosshairPrice }
        : null,
    customPaintStyles,
    priceAxisWidth: resolvedPriceAxisWidth,
    subIndicatorLegendHitRegions,
    overlayRects,
    referenceLineCoverRects,
    referenceLineHitRegions: latestPriceLineHitRegion
      ? [latestPriceLineHitRegion, ...chartComponentCommandLayers.hitRegions]
      : chartComponentCommandLayers.hitRegions,
    referenceLineRects: chartComponentCommandLayers.lineRects,
    liquidationMapHover: liquidationMap.hover,
    viewport: normalizedViewport,
    visiblePointRange,
  };
}
