import { TRADING_VIEW_NATIVE_FLOATING_PRICE_LABEL_HORIZONTAL_PADDING as FLOATING_PRICE_LABEL_HORIZONTAL_PADDING } from '../chartConstants';
import {
  getTradingViewNativeChartWidth,
  getTradingViewNativeCurrentPriceAxisLabel,
  getTradingViewNativePriceAxisWidth,
  getTradingViewNativeScaledPriceAxisLabel,
} from '../utils/chartLayout';
import { isTradingViewNativeMainPriceAxisTouch } from '../utils/priceAxisScale';
import {
  PRICE_SCALE_CONTROL_COMPACT_SIZING,
  getTradingViewNativePriceScaleControlsMinimumAxisWidth,
} from '../utils/priceScaleControls';
import { getTradingViewNativeScaledSubIndicatorAxisLabel } from '../utils/subIndicatorPriceScale';

import { getTradingViewNativeCanvasFont } from './chartCanvasRenderer';

import type { ITradingViewNativePriceScaleMode } from '../types';
import type { ITradingViewNativePriceRange } from '../utils/chartViewport';
import type { ITradingViewNativeSubIndicatorPriceScales } from '../utils/subIndicatorPriceScale';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

export interface ITradingViewNativeCanvasPriceScale {
  mode: ITradingViewNativePriceScaleMode;
  pinnedPriceRange?: ITradingViewNativePriceRange | null;
  rangeScale: number;
}

export interface ITradingViewNativeCanvasPriceAxisLabels {
  autoPriceRange: ITradingViewNativePriceRange | null;
  /** Room after the labels, for a liquidation map rail. */
  extraWidth?: number;
  /** Room a liquidation map rail takes before the plot. */
  stripWidth?: number;
  priceAxisFont?: string;
  chartComponentPrice: string;
  /**
   * The widest label of each symbol compared on a price scale of its own; each
   * gets a column right of the main axis.
   */
  compareColumns?: readonly string[];
  currentPrice: string;
  priceDecimalPlaces?: number;
  subIndicatorPanes?: readonly ITradingViewNativeSubIndicatorRenderPane[];
  subIndicatorPriceScales?: ITradingViewNativeSubIndicatorPriceScales;
  widestIndicatorPrice: string;
  /** A percent tick as wide as any, while the scale reads in percent. */
  widestPercent?: string;
  widestPrice: string;
  widestSubIndicator: string;
  widestVolume: string;
  yAxisVisible: boolean;
}

// Digits all as wide as the widest one, so a live value cannot resize a column.
function getWidestDigitText(text: string) {
  return text.replace(/[0-9]/g, '8');
}

// The plot keeps at least this share of the width it splits with the scales
// of compared symbols. A scale that does not fit is left out; its line stays.
const MIN_PLOT_SHARE_BESIDE_COMPARE_SCALES = 0.5;

/**
 * The columns, from the main axis outwards, that leave the plot its share of
 * `width`, the width the plot and the columns split.
 */
export function fitTradingViewNativeCanvasCompareColumnWidths(
  columnWidths: readonly number[],
  width: number,
) {
  const maxWidth =
    Math.max(width, 0) * (1 - MIN_PLOT_SHARE_BESIDE_COMPARE_SCALES);
  const fitted: number[] = [];
  let total = 0;
  for (const columnWidth of columnWidths) {
    if (total + columnWidth > maxWidth) {
      break;
    }
    fitted.push(columnWidth);
    total += columnWidth;
  }
  return fitted;
}

/** Widths of the columns, one per symbol on a price scale of its own. */
export function getTradingViewNativeCanvasCompareColumnWidths(
  canvas: HTMLCanvasElement,
  labels: Pick<
    ITradingViewNativeCanvasPriceAxisLabels,
    'compareColumns' | 'yAxisVisible' | 'priceAxisFont'
  >,
  priceAxisFontSize?: number,
) {
  const columns = labels.compareColumns ?? [];
  if (!labels.yAxisVisible || !columns.length) {
    return [];
  }
  const context = canvas.getContext('2d');
  if (!context) {
    return [];
  }
  context.font =
    labels.priceAxisFont ??
    getTradingViewNativeCanvasFont('priceAxis', priceAxisFontSize);
  // Room for the last value's label, which is wider than a tick.
  return columns.map((label) =>
    Math.ceil(
      context.measureText(getWidestDigitText(label)).width +
        FLOATING_PRICE_LABEL_HORIZONTAL_PADDING * 2,
    ),
  );
}

export function getTradingViewNativeCanvasPriceAxisWidth(
  canvas: HTMLCanvasElement,
  labels: ITradingViewNativeCanvasPriceAxisLabels,
  priceScale: ITradingViewNativeCanvasPriceScale,
  priceAxisFontSize?: number,
) {
  if (!labels.yAxisVisible) {
    return 0;
  }
  const context = canvas.getContext('2d');
  if (!context) {
    return (
      (labels.extraWidth ?? 0) +
      getTradingViewNativePriceAxisWidth({
        currentPriceLabelWidth: 0,
        minimumWidth: getTradingViewNativePriceScaleControlsMinimumAxisWidth(
          PRICE_SCALE_CONTROL_COMPACT_SIZING,
        ),
        widestPriceLabelWidth: 0,
      })
    );
  }
  context.font =
    labels.priceAxisFont ??
    getTradingViewNativeCanvasFont('priceAxis', priceAxisFontSize);
  const priceRange = priceScale.pinnedPriceRange ?? labels.autoPriceRange;
  const scaledPriceLabel = priceRange
    ? getTradingViewNativeScaledPriceAxisLabel({
        autoPriceRange: priceRange,
        baseLabel: labels.widestPrice,
        priceDecimalPlaces: labels.priceDecimalPlaces,
        priceRangeScale: priceScale.rangeScale,
        priceScaleMode: priceScale.mode,
      })
    : labels.widestPrice;
  const extraWidth = labels.extraWidth ?? 0;
  return (
    extraWidth +
    getTradingViewNativePriceAxisWidth({
      // Reserve widest-digit space so live price kerning cannot resize the plot.
      currentPriceLabelWidth: context.measureText(
        getTradingViewNativeCurrentPriceAxisLabel(
          labels.currentPrice,
          labels.priceDecimalPlaces,
        ),
      ).width,
      minimumWidth: getTradingViewNativePriceScaleControlsMinimumAxisWidth(
        PRICE_SCALE_CONTROL_COMPACT_SIZING,
      ),
      widestPriceLabelWidth: Math.max(
        context.measureText(labels.chartComponentPrice).width,
        context.measureText(labels.widestPrice).width,
        context.measureText(scaledPriceLabel).width,
        context.measureText(labels.widestIndicatorPrice).width,
        context.measureText(labels.widestPercent ?? '').width,
        context.measureText(labels.widestSubIndicator).width,
        context.measureText(
          getTradingViewNativeScaledSubIndicatorAxisLabel(
            labels.subIndicatorPanes ?? [],
            labels.subIndicatorPriceScales ?? {},
          ),
        ).width,
      ),
      widestVolumeLabelWidth: context.measureText(labels.widestVolume).width,
    })
  );
}

/** The width the viewport is kept for: the plot's as without a strip before it. */
export function getTradingViewNativeCanvasChartWidth(
  canvas: HTMLCanvasElement,
  labels: ITradingViewNativeCanvasPriceAxisLabels,
  priceScale: ITradingViewNativeCanvasPriceScale,
  priceAxisFontSize?: number,
) {
  return getTradingViewNativeChartWidth(
    canvas.getBoundingClientRect().width + (labels.stripWidth ?? 0),
    getTradingViewNativeCanvasPriceAxisWidth(
      canvas,
      labels,
      priceScale,
      priceAxisFontSize,
    ),
  );
}

export function isTradingViewNativeCanvasMainPriceAxisPointer({
  canvas,
  clientX,
  clientY,
  labels,
  paneCount,
  panes,
  priceAxisFontSize,
  priceScale,
  timeAxisHeight,
}: {
  canvas: HTMLCanvasElement;
  clientX: number;
  clientY: number;
  labels: ITradingViewNativeCanvasPriceAxisLabels;
  paneCount: number;
  panes?: readonly ITradingViewNativeSubIndicatorRenderPane[];
  priceAxisFontSize?: number;
  priceScale: ITradingViewNativeCanvasPriceScale;
  timeAxisHeight?: number;
}) {
  const canvasRect = canvas.getBoundingClientRect();
  // Measure with the rendered font, otherwise the compact axis gets a hit
  // region sized for the default font and steals wheel input from the chart.
  const priceAxisWidth = getTradingViewNativeCanvasPriceAxisWidth(
    canvas,
    labels,
    priceScale,
    priceAxisFontSize,
  );
  const x = clientX - canvasRect.left;
  const y = clientY - canvasRect.top;
  // The axis has grown by `extraWidth` to hold a liquidation rail at its end.
  // The rail is not the price scale: a wheel over it moves the chart.
  const extraWidth = labels.extraWidth ?? 0;
  if (extraWidth > 0 && x >= canvasRect.width - extraWidth) return false;
  return isTradingViewNativeMainPriceAxisTouch({
    height: canvasRect.height,
    paneCount,
    panes,
    priceAxisWidth,
    timeAxisHeight,
    width: canvasRect.width,
    x,
    y,
  });
}
