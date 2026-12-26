import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import type {
  BaselineSeriesPartialOptions,
  LineData,
  SingleValueData,
  UTCTimestamp,
  WhitespaceData,
} from 'lightweight-charts';

export type ILightweightChartPriceFormatterType = 'usd' | 'percent' | 'number';
// `curved`: monotone cubic through every point, so the line never overshoots a
// real high or low. Honored by the dotted-area series and its overlay line on
// web and the native canvas.
export type ILightweightChartLineType = 'simple' | 'steps' | 'curved';
export type ILightweightChartPriceScalePosition = 'left' | 'right';
export type ILightweightChartSeriesType =
  | 'area'
  | 'baseline'
  | 'dotted-area'
  | 'histogram';
export type ILightweightChartReferenceLineStyle =
  | 'solid'
  | 'dotted'
  | 'dashed'
  | 'large-dashed'
  | 'sparse-dotted';

export type IChartZoneLabel = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export interface ILightweightChartPriceZone {
  price: number;
  side: 'above' | 'below';
  color: string;
  axisLabelColor?: string;
}

export interface ILightweightChartReferenceLine {
  price: number;
  color: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: ILightweightChartReferenceLineStyle;
  axisLabelVisible?: boolean;
  // Drawn on the plot beside the axis label, on the line's own color. Only
  // shown together with `axisLabelVisible`.
  title?: string;
  // An alternative to the axis title, placed in a clear stretch of the line.
  inlineLabel?: { text: string; color: string; backgroundColor: string };
  // Axis label colors. Default to the line color with a contrasting text.
  axisLabelColor?: string;
  axisLabelTextColor?: string;
  // Extends the price autoscale so the line stays on screen even when the
  // series never reaches it (e.g. a gap open away from the previous close).
  includeInAutoscale?: boolean;
  // Shade and label the hovered/scrubbed side up to the series tail.
  hoverZone?: {
    side: ILightweightChartPriceZone['side'];
    label: string;
    labelColor: string;
  };
}

export interface ILightweightChartHistogramOptions {
  positiveColor: string;
  negativeColor: string;
  base?: number;
  barWidthRatio?: number;
  maxBarWidth?: number;
  borderRadius?: number;
}

export interface ILightweightChartTheme {
  bgColor: string;
  textSubduedColor: string;
  lineColor: string;
  topColor: string;
  bottomColor: string;
}

// A stretch of the chart's own time scale, from one point's time to another's.
// Used by the dotted-area series to fill that stretch with a gradient instead
// of the dot pattern.
export interface ILightweightChartAreaRange {
  from: number;
  to: number;
}

export type ILightweightChartData = SingleValueData & { color?: string };
// A point without a value is a gap in the overlay line; see
// buildSecondaryLineSeries for how the line is kept from bridging it.
export type ILightweightSecondaryLineData = LineData | WhitespaceData;
export type ILightweightChartTime = UTCTimestamp;
// [time, value] pairs for the overlay line; a null value is a gap.
export type ILightweightSecondaryLineChart = [number, number | null][];

export interface ILightweightChartNativeScrubOptions {
  // `session` is an optional row between the time and the price, drawn in
  // `sessionColor` (the time color when omitted). `sessionWidth` is its
  // measured width, filled in by the native chart so the card can widen.
  labels: Record<
    string,
    {
      time: string;
      session?: string;
      sessionColor?: string;
      sessionWidth?: number;
      price?: string;
      priceWidth?: number;
    }
  >;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  timeColor: string;
  largePrice: boolean;
  showTooltip?: boolean;
  exitOnTouchEnd?: boolean;
}

export interface ILightweightChartConfig {
  theme: ILightweightChartTheme;
  data: ILightweightChartData[];
  secondaryLineData?: ILightweightSecondaryLineData[];
  // Overlay points with a gap (or nothing) on both sides. A line series draws
  // no segment for them, so they are drawn as dots instead.
  secondaryPointData?: LineData[];
  secondaryLineColor?: string;
  secondaryLineWidth?: number;
  secondaryLineBlankSlots?: boolean;
  lineWidth: number;
  showPriceScale?: boolean;
  showHorzGridLines?: boolean;
  priceScalePosition?: ILightweightChartPriceScalePosition;
  priceScaleMargins?: { top: number; bottom: number };
  priceScaleEntireTextOnly?: boolean;
  horzLineColor?: string;
  horzLineStyle?: number;
  crosshairVertLineColor?: string;
  crosshairVertLineStyle?: number;
  patternColor?: string;
  // `dotted-area` series only; see ILightweightChartProps.gradientAreaRanges.
  gradientAreaRanges?: ILightweightChartAreaRange[];
  dottedAreaGradientTopColor?: string;
  pulseLastPointColor?: string;
  priceFormatter?: (price: number) => string;
  priceTickFormatter?: (prices: number[]) => string[];
  priceFormatBase?: number;
  priceScaleMinimumWidth?: number;
  priceScaleLabelAlign?: 'left' | 'right';
  priceFormatterType?: ILightweightChartPriceFormatterType;
  compactPriceMaxCharacters?: number;
  // `stock`: prices at or above $1 keep two decimals (`$341.70`).
  // `full`: $1 to $1M print in full (`$2,377.04`, whole-dollar ticks `$2,540`).
  priceScaleFormat?: 'stock' | 'full' | 'open-interest';
  priceFormatterPrecision?: number;
  priceFormatterTickStep?: number;
  fontSize?: number;
  seriesType?: ILightweightChartSeriesType;
  lineType?: ILightweightChartLineType;
  baselineOptions?: BaselineSeriesPartialOptions;
  histogramOptions?: ILightweightChartHistogramOptions;
  referenceLine?: ILightweightChartReferenceLine;
  priceZone?: ILightweightChartPriceZone;
  showLastValue?: boolean;
  showLastValuePriceLine?: boolean;
  lastValueLabelColor?: string;
  showLastPointMarker?: boolean;
  showTimeScale?: boolean;
  useTimeScaleTickMarkWithoutUnit?: boolean;
  timeScaleRightOffsetPixels?: number;
  timeZone?: string;
  locale?: string;
  hideCrosshairPriceLabel?: boolean;
  // Native only. Size each badge to the actual glyphs instead of reserving digit slots.
  compactPriceAxis?: boolean;
  pulseLastPoint?: boolean;
  nativeScrubOptions?: ILightweightChartNativeScrubOptions;
  notifyOnHover?: boolean;
}

export interface ILightweightChartProps {
  data: IMarketTokenChart;
  height: number;
  lineColor?: string;
  topColor?: string;
  bottomColor?: string;
  textSubduedColor?: string;
  secondaryLineData?: ILightweightSecondaryLineChart;
  secondaryLineColor?: string;
  secondaryLineWidth?: number;
  // Web only, curved dotted-area overlay: draws the overlay up to the bar at
  // this time. Unlike passing a shorter series, the curve keeps the shape it
  // has over the full series.
  secondaryLineEndTime?: number;
  // The overlay's value-less points past the last price are time slots still
  // to come (a session filling in). They are labelled on the time axis and
  // the crosshair stays off them: web hides the guide there, native holds it
  // at the last price. Charts that leave it unset treat those points as plain
  // gaps, as before.
  secondaryLineBlankSlots?: boolean;
  // Web/Desktop: clear the hover when only another series has a value.
  clearHoverWhenPrimaryMissing?: boolean;
  lineWidth?: number;
  showPriceScale?: boolean;
  showHorzGridLines?: boolean;
  horzLineColor?: string;
  horzLineStyle?: number;
  priceScalePosition?: ILightweightChartPriceScalePosition;
  priceScaleMargins?: { top: number; bottom: number };
  priceScaleEntireTextOnly?: boolean;
  // Reserve the axis before labels are measured so the plot
  // width does not shift during the first chart paint.
  priceScaleMinimumWidth?: number;
  // Width of the time axis, excluding the price scale.
  onPlotWidthChange?: (width: number) => void;
  // Native only: the first frame with a line is drawn, with its time. A
  // handler set after that is told about the next frame, but not one that
  // replaces another.
  onChartDrawn?: (drawnAt: number) => void;
  // Reserve equal space for every character, including decimal points and ellipses.
  monospaceAxis?: boolean;
  // Opt in to right-aligned tick labels at the outer edge of the price axis.
  priceScaleLabelAlign?: 'left' | 'right';
  // Crosshair vertical line overrides. Left unset the chart keeps its default
  // faint large-dashed line, so charts that do not opt in are unaffected.
  crosshairVertLineColor?: string;
  // lightweight-charts `LineStyle`: 0 Solid, 1 Dotted, 2 Dashed,
  // 3 LargeDashed (default), 4 SparseDotted.
  crosshairVertLineStyle?: number;
  // `dotted-area` series only. Keeps the dot pattern on its own color when the
  // line itself is tinted differently (e.g. a dimmed tail). Defaults to
  // `lineColor`.
  patternColor?: string;
  // `dotted-area` series only. Given (even empty), the area gets a vertical
  // gradient: these stretches of the chart's time scale go from `topColor` to
  // `bottomColor` with no dots, and the rest go from
  // `dottedAreaGradientTopColor` to `bottomColor` under the dots. Omitted, the
  // area is the dot pattern alone.
  gradientAreaRanges?: ILightweightChartAreaRange[];
  // Top of the gradient under the dots; defaults to `bottomColor` (none).
  dottedAreaGradientTopColor?: string;
  // Color of the `pulseLastPoint` overlay. Defaults to `lineColor`; set it when
  // the line is dimmed but the live marker should stay at full strength.
  pulseLastPointColor?: string;
  priceFormatter?: (price: number) => string;
  // Web/desktop only. Formats the axis ticks as a set, so a whole-dollar step
  // can drop the decimals the last-value label keeps.
  priceTickFormatter?: (prices: number[]) => string[];
  // lightweight-charts price base (1 / smallest tick step). Defaults to 100,
  // which leaves sub-cent quotes with a single $0 tick.
  priceFormatBase?: number;
  // Maximum character count for compact price labels.
  compactPriceMaxCharacters?: number;
  // `stock`: prices at or above $1 keep two decimals (`$341.70`).
  // `full`: $1 to $1M print in full (`$2,377.04`, whole-dollar ticks `$2,540`).
  priceScaleFormat?: ILightweightChartConfig['priceScaleFormat'];
  priceFormatterPrecision?: number;
  priceFormatterTickStep?: number;
  fontSize?: number;
  seriesType?: ILightweightChartSeriesType;
  lineType?: ILightweightChartLineType;
  baselineOptions?: BaselineSeriesPartialOptions;
  histogramOptions?: ILightweightChartHistogramOptions;
  referenceLine?: ILightweightChartReferenceLine;
  // Dotted areas. The boundary may lie outside the visible scale.
  priceZone?: ILightweightChartPriceZone;
  showLastValue?: boolean;
  // Defaults to `showLastValue`. Pass false to keep the last-value axis label
  // while dropping the dashed price line it normally comes with.
  showLastValuePriceLine?: boolean;
  // Background of the last-value axis label (and of the price line when it is
  // shown). Defaults to the series color, so a dimmed line can still carry a
  // full-strength label.
  lastValueLabelColor?: string;
  showLastPointMarker?: boolean;
  showTimeScale?: boolean;
  useTimeScaleTickMarkWithoutUnit?: boolean;
  // Blank space between the last point and the price scale, in pixels.
  timeScaleRightOffsetPixels?: number;
  timeZone?: string;
  locale?: string;
  // Native only. Keeps the default axis hover label unless a chart
  // with its own tooltip explicitly opts out.
  hideCrosshairPriceLabel?: boolean;
  // Native only. Size each badge to the actual glyphs instead of reserving digit slots.
  compactPriceAxis?: boolean;
  // When true, overlays an animated "breathing" dot on the last data point to
  // signal the chart is live. Toggling it does not recreate the chart; the
  // native renderer draws the same dot inside its canvas.
  pulseLastPoint?: boolean;
  // Web/desktop only. Keep the chart instance alive when only data changes,
  // then update series data in place to avoid axis/marker flicker.
  preserveChartInstanceOnDataChange?: boolean;
  clearHoverOnTouchEnd?: boolean;
  // Native only: keep the solid line and tooltip in the chart's touch runtime.
  nativeScrubOptions?: ILightweightChartNativeScrubOptions;
  onScrubChange?: (active: boolean) => void;
  onHover?: (data: {
    time?: number;
    price?: number;
    secondaryPrice?: number;
    zoneLabels?: IChartZoneLabel[];
    x?: number;
    y?: number;
  }) => void;
}
