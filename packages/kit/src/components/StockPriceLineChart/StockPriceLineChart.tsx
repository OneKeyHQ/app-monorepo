import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTheme } from '@tamagui/core';
import { colord } from 'colord';
import { useIntl } from 'react-intl';

import { NumberSizeableText, SizableText, Stack } from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { numberFormatAsRaw } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { LightweightChart } from '../LightweightChart';
import { downsampleChartLine } from '../LightweightChart/utils/downsampleChartLine';
import {
  formatChartPrice,
  formatChartPriceFull,
  formatChartPriceFullTicks,
  formatStockChartPrice,
} from '../LightweightChart/utils/formatChartPrice';
import {
  createLocalTimeScale,
  getLocalTimeOffsetSeconds,
} from '../LightweightChart/utils/localTimeScale';
import { getChartPriceFormatBase } from '../LightweightChart/utils/priceFormatBase';
import { overlapsZoneLabel } from '../LightweightChart/utils/referenceLineLabel';

import type {
  IChartZoneLabel,
  ILightweightChartAreaRange,
  ILightweightChartNativeScrubOptions,
  ILightweightChartPriceZone,
  ILightweightChartReferenceLine,
  ILightweightSecondaryLineChart,
} from '../LightweightChart/types';

const PRICE_SCALE_MARGINS = { top: 0.12, bottom: 0.1 } as const;

// Least share of the chart a quiet line keeps, so it still reads as a line.
const MIN_LINE_HEIGHT_RATIO = 0.2;

// Splits the height the line may not use evenly above and below it.
function getPriceScaleMargins({
  height,
  maxLineHeight = Infinity,
  minPriceRangeRatio = 0,
  prices,
}: {
  height: number;
  maxLineHeight?: number;
  minPriceRangeRatio?: number;
  // Everything the price axis is fitted to.
  prices: number[];
}) {
  const { top, bottom } = PRICE_SCALE_MARGINS;
  if (height <= 0) return PRICE_SCALE_MARGINS;
  const fullRatio = 1 - top - bottom;
  let lineRatio = Math.min(fullRatio, maxLineHeight / height);
  if (minPriceRangeRatio > 0 && prices.length > 0) {
    let min = Infinity;
    let max = -Infinity;
    for (const price of prices) {
      min = Math.min(min, price);
      max = Math.max(max, price);
    }
    const minRange = (Math.abs(max + min) / 2) * minPriceRangeRatio;
    // A flat series has no range to scale; the chart pads it on its own.
    if (max > min && max - min < minRange) {
      lineRatio = Math.min(
        lineRatio,
        Math.max(MIN_LINE_HEIGHT_RATIO, (fullRatio * (max - min)) / minRange),
      );
    }
  }
  const extra = fullRatio - lineRatio;
  return extra > 0
    ? { top: top + extra / 2, bottom: bottom + extra / 2 }
    : PRICE_SCALE_MARGINS;
}

// The widest sub-$1 form the title can print is 4 leading zeros + 4 significant
// digits (`0.0000653`), i.e. 10 characters. Anything smaller makes the axis fall
// back to `$0.0₄653` and read as a different price than the title.
const PRICE_SCALE_MAX_CHARACTERS = 10;
// Keeps the pulsing tail dot clear of the current price label on the axis.
const LAST_POINT_RIGHT_GAP = 8;
const HOVER_PRICE_FORMATTER_OPTIONS = { currency: '$' } as const;
// The hover card follows the cursor on both axes. Fixed width so it can be
// flipped and clamped before it is drawn, and so figures like "$123,456.78"
// and the widest hover time ("2000/00/00, 00:00", ~99px at 11px brand sans)
// still fit on one line.
const HOVER_TOOLTIP_WIDTH = 120;
// Gap kept between the cursor and the card, and the smallest gap kept to the
// chart edges so the card never hangs off the plot.
const HOVER_TOOLTIP_CURSOR_OFFSET = 10;
const HOVER_TOOLTIP_EDGE_INSET = 8;
// The card rides above the cursor, far enough that the pointer never covers it.
const HOVER_TOOLTIP_CURSOR_RISE = 56;
// Extra rise for the session row ($bodyXs line), so the taller card stays
// above the cursor and clear of the time axis.
const HOVER_TOOLTIP_SESSION_ROW_RISE = 16;
// lightweight-charts stacks its canvases above the container's own
// z-index:auto children, so the card has to opt into a layer above them.
const HOVER_TOOLTIP_Z_INDEX = 5;
// While scrubbing, the line past the cursor is faded so the chart reads as
// "you are looking at this point, not the latest one". Theme colors carry their
// own alpha, so the tail is faded as a ratio of it rather than a flat value.
const DIMMED_LINE_ALPHA_RATIO = 0.35;
// lightweight-charts `LineStyle.Dashed`: reads as one continuous guide next to
// the sparser large-dashed default.
const CROSSHAIR_VERT_LINE_STYLE = 2;
// Width, in px/pt, given to each drawn point. Denser data turns into short
// jitter that no curve can smooth, so a chart keeps only as many evenly spaced
// closes as fit: a phone's 1D falls to about 20-minute bars, while a chart
// 1152px or wider keeps the full 5-minute series.
const MIN_POINT_SPACING = 4;
// A window that is still filling in (a session still running) keeps its time
// axis out to the window's end. The cap bounds the blank slots added for it.
const MAX_TIME_SPAN_EXTENSION_POINTS = 1500;
const MIN_TIME_SPAN_EXTENSION_STEP_SECONDS = 60;
// Clock marks the blank slots are aligned to, so axis labels land on them.
const TIME_SPAN_EXTENSION_MARK_SECONDS = 30 * 60;

/**
 * Times, after the series' last point, that carry the time axis out to
 * `timeSpanEnd`. The chart spaces points by index, so the slots repeat the
 * series' own step: the drawn part then takes the share of the width its time
 * takes of the window, and the axis can label the hours still ahead.
 */
export function buildStockPriceLineChartTimeExtension({
  data,
  timeSpanEnd,
}: {
  data: IMarketTokenChart;
  timeSpanEnd?: number;
}): number[] {
  const first = data[0]?.[0];
  const last = data.at(-1)?.[0];
  if (
    timeSpanEnd === undefined ||
    !Number.isFinite(timeSpanEnd) ||
    first === undefined ||
    last === undefined ||
    timeSpanEnd <= last
  ) {
    return [];
  }
  // The feed's finest bucket is a minute. One point has no step of its own,
  // and a series that is only its open plus a live quote seconds later would
  // otherwise spend every slot on the first few minutes of the window.
  const step =
    data.length > 1
      ? Math.max(
          MIN_TIME_SPAN_EXTENSION_STEP_SECONDS,
          (last - first) / (data.length - 1),
        )
      : MIN_TIME_SPAN_EXTENSION_STEP_SECONDS;
  if (!(step > 0)) {
    return [];
  }
  // The slots follow the series' own spacing out to the end, so each takes the
  // share of the width its time takes. Rounding puts the end on the nearest
  // step: a remainder under half a step is left to the last point instead of
  // getting a full slot of its own, which on a sparse series would make the
  // final minute look like a third of the session.
  const stepsToEnd = Math.round((timeSpanEnd - last) / step);
  const count = Math.min(MAX_TIME_SPAN_EXTENSION_POINTS, stepsToEnd);
  const times = Array.from({ length: count }, (_, index) =>
    Math.round(last + step * (index + 1)),
  );
  // The chart labels a slot with its own time, and the series' step is rarely
  // a whole number of minutes once it is thinned or ends on a live quote. The
  // slot nearest each half hour is moved onto it, so the axis reads 18:30 and
  // 19:00 instead of 18:31 and 19:01. A slot moves by under half a step, and
  // only when it stays between its neighbors, so positions are unaffected.
  for (
    let mark =
      Math.ceil((last + 1) / TIME_SPAN_EXTENSION_MARK_SECONDS) *
      TIME_SPAN_EXTENSION_MARK_SECONDS;
    mark <= timeSpanEnd;
    mark += TIME_SPAN_EXTENSION_MARK_SECONDS
  ) {
    const index = Math.round((mark - last) / step) - 1;
    const previous = index > 0 ? times[index - 1] : last;
    const next = times[index + 1] ?? Number.POSITIVE_INFINITY;
    if (index >= 0 && index < times.length && mark > previous && mark < next) {
      times[index] = mark;
    }
  }
  // The last slot is the window's end itself, so the axis reaches the close.
  // It moves by under half a step and stays after its neighbor. Left alone
  // when the cap cut the slots short of the end.
  if (count > 0 && count === stepsToEnd) {
    times[count - 1] = Math.round(timeSpanEnd);
  }
  return times;
}

// Peak strength of the area gradient, fading to nothing at the bottom of the
// plot: full under stretches flagged `gradient`, fainter under the dots so the
// two still read apart.
const GRADIENT_AREA_TOP_ALPHA = 0.2;
const DOTTED_GRADIENT_AREA_TOP_ALPHA = 0.08;
const NO_GRADIENT_AREA_RANGES: ILightweightChartAreaRange[] = [];

/**
 * A stretch of time the chart treats as one kind of trading: whether the area
 * under it is filled with a gradient instead of the dot pattern, and what the
 * hover card calls it.
 */
export type IStockPriceLineChartAreaSegment = {
  // Unix seconds, start inclusive and end exclusive.
  start: number;
  end: number;
  // True keeps the gradient alone (no dots) under this stretch.
  gradient: boolean;
  // Hover card row naming the stretch, e.g. "Pre-market". Omit for none.
  label?: string;
  // Theme color of that row, e.g. `$orange11`.
  labelColor?: IColorTokens;
};

// Segments are sorted by start and do not overlap.
export function findStockPriceLineChartAreaSegment(
  segments: IStockPriceLineChartAreaSegment[] | undefined,
  time: number,
): IStockPriceLineChartAreaSegment | undefined {
  if (!segments?.length) return undefined;
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const segment = segments[middle];
    if (time < segment.start) high = middle - 1;
    else if (time >= segment.end) low = middle + 1;
    else return segment;
  }
  return undefined;
}

// A source (UTC) time on the chart's own time scale, interpolated between
// the drawn points around it. Downsampling can drop the point at a session
// boundary, so the boundary falls between two drawn points.
function toChartTime(
  data: IMarketTokenChart,
  chartData: IMarketTokenChart,
  time: number,
): number {
  let low = 0;
  let high = data.length - 1;
  if (time <= data[low][0]) return chartData[low][0];
  if (time >= data[high][0]) return chartData[high][0];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (data[middle][0] <= time) low = middle;
    else high = middle;
  }
  const span = data[high][0] - data[low][0];
  if (span <= 0) return chartData[low][0];
  return (
    chartData[low][0] +
    ((time - data[low][0]) / span) * (chartData[high][0] - chartData[low][0])
  );
}

/**
 * The dot-free stretches on the chart's time scale: each gradient segment
 * clipped to the drawn points, with its edges at the segment's own start and
 * end rather than at the nearest drawn point. Any segments at all give an
 * array, possibly empty, so the whole area gets the gradient under its dots.
 */
export function buildStockPriceLineChartGradientRanges({
  data,
  chartData,
  segments,
}: {
  // Source (UTC) times, used to place the segments.
  data: IMarketTokenChart;
  // The same points on the chart's own time scale.
  chartData: IMarketTokenChart;
  segments?: IStockPriceLineChartAreaSegment[];
}): ILightweightChartAreaRange[] | undefined {
  if (!segments?.length || data.length === 0) return undefined;
  const first = data[0][0];
  const last = data[data.length - 1][0];
  const ranges: ILightweightChartAreaRange[] = [];
  segments.forEach((segment) => {
    if (!segment.gradient) return;
    const from = Math.max(segment.start, first);
    const to = Math.min(segment.end, last);
    if (to <= from) return;
    const range = {
      from: toChartTime(data, chartData, from),
      to: toChartTime(data, chartData, to),
    };
    const previous = ranges.at(-1);
    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      ranges.push(range);
    }
  });
  return ranges;
}

function fadeLineColor(color: string) {
  const parsed = colord(color);
  if (!parsed.isValid()) {
    return color;
  }
  return parsed.alpha(parsed.alpha() * DIMMED_LINE_ALPHA_RATIO).toRgbString();
}

// lightweight-charts paints axis labels with the alpha channel dropped, so a
// translucent theme token (e.g. 45% white) would come out as a solid block.
// Flatten it over the page background first to keep the intended shade.
function flattenColor(color: string, background: string) {
  const foreground = colord(color);
  const base = colord(background);
  if (!foreground.isValid() || !base.isValid()) {
    return color;
  }
  const alpha = foreground.alpha();
  const top = foreground.toRgb();
  const bottom = base.toRgb();
  return colord({
    r: top.r * alpha + bottom.r * (1 - alpha),
    g: top.g * alpha + bottom.g * (1 - alpha),
    b: top.b * alpha + bottom.b * (1 - alpha),
    a: 1,
  }).toHex();
}

type IChartHoverData = {
  // Source (UTC) timestamp of the hovered point.
  time: number;
  // The same point on the chart's own time scale.
  chartTime: number;
  zoneLabels?: IChartZoneLabel[];
  price: number;
  x: number;
  y: number;
};

/**
 * Point under the crosshair, reported so the price header above the chart can
 * follow the cursor. `changeValue` / `changePercent` are measured against the
 * first point of the range, so the header reads "what this range has done up to
 * the point under the cursor" rather than switching to an unrelated 24h figure.
 */
export type IStockPriceLineChartHoverPoint = {
  time: number;
  price: number;
  changeValue?: string;
  changePercent?: string;
};

export function StockPriceLineChart({
  data: sourceData,
  height,
  maxLineHeight,
  minPriceRangeRatio,
  lineColorToken,
  pulseLastPoint,
  previousClose,
  referenceLine: customReferenceLine,
  priceZone,
  priceFormatBase: customPriceFormatBase,
  priceScaleMinimumWidth = 0,
  monospaceAxis,
  compactPriceAxis,
  onPlotWidthChange,
  onChartDrawn,
  valueFormatter,
  axisValueFormatter = valueFormatter,
  showCurrentPriceLabel,
  priceScaleFormat,
  testID,
  hoverLabelShowsPrice = true,
  hoverLabelLargePrice = false,
  showPriceScale = true,
  timeScaleRightOffsetPixels = LAST_POINT_RIGHT_GAP,
  showHoverLabel = true,
  clearHoverOnTouchEnd = false,
  onHoverChange,
  onScrubChange,
  timeSpanEnd,
  trend = 'up',
  areaSegments,
}: {
  data: IMarketTokenChart;
  // Trading stretches: which part of the area is a gradient rather than dots,
  // and the session row of the hover card. Omitted, the whole area is dotted
  // and the card has no session row.
  areaSegments?: IStockPriceLineChartAreaSegment[];
  height: number;
  // Caps the height the line spans, so a tall chart does not steepen it. The
  // price axis still runs over the whole chart.
  maxLineHeight?: number;
  // Least price range, as a share of the price, that fills the chart. A series
  // that moves less is drawn proportionally lower instead of being zoomed in.
  minPriceRangeRatio?: number;
  lineColorToken?: 'textSuccess' | 'green9' | 'bgAccent';
  // End (unix seconds) of a window that is still filling in. The time axis
  // runs on to it, leaving the part not reached yet empty on the right. Omit
  // for a series that spans its window.
  timeSpanEnd?: number;
  pulseLastPoint?: boolean;
  // Previous session close. Drawn as a dashed line with a "Prev close" tag and
  // its own axis label, and kept inside the price scale even when the range
  // never trades through it.
  previousClose?: number;
  // A supplied line takes precedence over the previous close overlay.
  referenceLine?: ILightweightChartReferenceLine;
  priceZone?: ILightweightChartPriceZone;
  priceFormatBase?: number;
  priceScaleMinimumWidth?: number;
  monospaceAxis?: boolean;
  compactPriceAxis?: boolean;
  onPlotWidthChange?: (width: number) => void;
  // Native only: the first frame with a line is drawn, with its time. A
  // handler set after that is told about the next frame, but not one that
  // replaces another.
  onChartDrawn?: (drawnAt: number) => void;
  // A pair is denominated in its quote asset on both the axis and the tooltip.
  valueFormatter?: (value: number) => string;
  // Compact price badges must not truncate the hover or native scrub price.
  axisValueFormatter?: (value: number) => string;
  // Pins the latest price to the price axis on the line's full-strength color,
  // without the dashed price line lightweight-charts pairs it with.
  showCurrentPriceLabel?: boolean;
  // `stock`: quotes keep two decimals on the axis and the last-price badge.
  // `full`: prints the whole figure up to $1M (`$2,377.04`, ticks `$2,540`)
  // instead of the compact `$2.38K`.
  priceScaleFormat?: 'stock' | 'full';
  testID?: string;
  // The hover card answers "when" and, by default, "how much". Hosts that must
  // not repeat the figure pass false to keep the card time-only.
  hoverLabelShowsPrice?: boolean;
  // Lifts the card's price to $bodyMdMedium, 2px under the time.
  hoverLabelLargePrice?: boolean;
  showPriceScale?: boolean;
  timeScaleRightOffsetPixels?: number;
  showHoverLabel?: boolean;
  clearHoverOnTouchEnd?: boolean;
  onScrubChange?: (active: boolean) => void;
  // Called with undefined when the pointer leaves the plot, and on unmount.
  onHoverChange?: (point: IStockPriceLineChartHoverPoint | undefined) => void;
  // Direction of the drawn range: the line, its fill, the live pulse and the
  // last-price badge all take the matching success or critical color.
  trend?: 'up' | 'down';
}) {
  const theme = useTheme();
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const [hoverData, setHoverData] = useState<IChartHoverData | null>(null);
  const useNativeScrub = platformEnv.isNative;
  const pointerTrackingRef = useRef(false);
  const handleScrubChange = useCallback(
    (active: boolean) => {
      pointerTrackingRef.current = active;
      if (!active && clearHoverOnTouchEnd) setHoverData(null);
      onScrubChange?.(active);
    },
    [clearHoverOnTouchEnd, onScrubChange],
  );
  const [chartWidth, setChartWidth] = useState(0);
  // Everything drawn or scrubbed reads the thinned series, so the hover snaps
  // only to points that sit on the line. Until the width is known, the full
  // series is drawn.
  const data = useMemo(() => {
    if (chartWidth <= 0) {
      return sourceData;
    }
    // Points are spaced over the width the series actually takes.
    const first = sourceData[0]?.[0];
    const last = sourceData.at(-1)?.[0];
    const coveredShare =
      timeSpanEnd !== undefined &&
      first !== undefined &&
      last !== undefined &&
      timeSpanEnd > last &&
      last > first
        ? (last - first) / (timeSpanEnd - first)
        : 1;
    return downsampleChartLine(
      sourceData,
      Math.max(2, Math.floor((chartWidth * coveredShare) / MIN_POINT_SPACING)),
    );
  }, [sourceData, chartWidth, timeSpanEnd]);
  const referencePrice = customReferenceLine
    ? customReferenceLine.includeInAutoscale && customReferenceLine.price
    : previousClose;
  const priceScaleMargins = useMemo(
    () =>
      getPriceScaleMargins({
        height,
        maxLineHeight,
        minPriceRangeRatio,
        prices: [...data.map(([, price]) => price), referencePrice].filter(
          (price): price is number => Number.isFinite(price),
        ),
      }),
    [data, height, maxLineHeight, minPriceRangeRatio, referencePrice],
  );
  // lightweight-charts places ticks and picks the date tick in UTC, so web
  // feeds it local wall-clock times to put the date tick on local midnight.
  // Native lays out its own ticks in local time and keeps the source times.
  const localTimeScale = useMemo(
    () => (platformEnv.isNative ? undefined : createLocalTimeScale(data)),
    [data],
  );
  const chartData = localTimeScale?.data ?? data;
  // Every price chart gets the faint gradient under its dots; trading
  // stretches flagged `gradient` swap the dots for the full gradient.
  const gradientAreaRanges = useMemo(
    () =>
      buildStockPriceLineChartGradientRanges({
        data,
        chartData,
        segments: areaSegments,
      }) ?? NO_GRADIENT_AREA_RANGES,
    [areaSegments, chartData, data],
  );
  // The overlay line carries the blank slots: a null value is a gap on both
  // renderers, and its times join the time scale without drawing anything.
  const overlayData = useMemo<ILightweightSecondaryLineChart>(() => {
    const extension = buildStockPriceLineChartTimeExtension({
      data,
      timeSpanEnd,
    });
    if (extension.length === 0) {
      return chartData;
    }
    let previousTime = chartData.at(-1)?.[0] ?? -Infinity;
    return [
      ...chartData,
      ...extension.map((time): [number, null] => {
        // Same shift, and the same strictly increasing guard, as the series.
        const chartTime = Math.max(
          localTimeScale ? time + getLocalTimeOffsetSeconds(time) : time,
          previousTime + 1,
        );
        previousTime = chartTime;
        return [chartTime, null];
      }),
    ];
  }, [chartData, data, localTimeScale, timeSpanEnd]);
  // Read through a ref: a new `onHover` would rebuild the chart instance.
  const toUtcTimestampRef = useRef(localTimeScale?.toUtcTimestamp);
  toUtcTimestampRef.current = localTimeScale?.toUtcTimestamp;
  const priceFormatter = useCallback(
    (price: number) => {
      if (axisValueFormatter) return axisValueFormatter(price);
      if (priceScaleFormat === 'full') return formatChartPriceFull(price);
      if (priceScaleFormat === 'stock') return formatStockChartPrice(price);
      return formatChartPrice(price, PRICE_SCALE_MAX_CHARACTERS);
    },
    [priceScaleFormat, axisValueFormatter],
  );
  const priceTickFormatter =
    !axisValueFormatter && priceScaleFormat === 'full'
      ? formatChartPriceFullTicks
      : undefined;
  const priceFormatBase = useMemo(
    () =>
      customPriceFormatBase ??
      getChartPriceFormatBase([
        ...data.map(([, price]) => price),
        ...(previousClose !== undefined ? [previousClose] : []),
      ]),
    [customPriceFormatBase, data, previousClose],
  );
  const handleHover = useCallback(
    ({
      time,
      price,
      x,
      y,
      zoneLabels,
    }: {
      time?: number;
      price?: number;
      x?: number;
      y?: number;
      zoneLabels?: IChartZoneLabel[];
    }) => {
      if (
        clearHoverOnTouchEnd &&
        !platformEnv.isNative &&
        !pointerTrackingRef.current
      ) {
        setHoverData(null);
        return;
      }
      if (
        time !== undefined &&
        price !== undefined &&
        x !== undefined &&
        y !== undefined
      ) {
        setHoverData({
          time: toUtcTimestampRef.current?.(time) ?? time,
          chartTime: time,
          zoneLabels,
          price,
          x,
          y,
        });
      } else {
        setHoverData(null);
      }
    },
    [clearHoverOnTouchEnd],
  );
  // Keep a held point across live refreshes until it leaves the selected range.
  useEffect(() => {
    setHoverData((current) => {
      if ((!useNativeScrub && !clearHoverOnTouchEnd) || !current) return null;
      const point = data.find(([time]) => time === current.time);
      return point ? { ...current, price: point[1] } : null;
    });
  }, [data, useNativeScrub, clearHoverOnTouchEnd]);

  const hoverPoint = useMemo<IStockPriceLineChartHoverPoint | undefined>(() => {
    if (!hoverData) {
      return undefined;
    }
    const base = data[0]?.[1];
    if (base === undefined || !Number.isFinite(base) || base === 0) {
      return { time: hoverData.time, price: hoverData.price };
    }
    const difference = hoverData.price - base;
    return {
      time: hoverData.time,
      price: hoverData.price,
      changeValue: String(difference),
      changePercent: String((difference / base) * 100),
    };
  }, [data, hoverData]);

  const isDown = trend === 'down';
  const solidLineColor = isDown
    ? theme.textCritical.val
    : theme.textSuccess.val;
  // Constant for the life of the chart: only the overlay's data follows the
  // cursor, so hovering never re-creates the chart instance.
  const dimmedLineColor = useMemo(
    () => fadeLineColor(solidLineColor),
    [solidLineColor],
  );
  const lineColorOverride = lineColorToken
    ? theme[lineColorToken].val
    : undefined;
  const seriesColorOverrides = useMemo(
    () =>
      lineColorOverride
        ? {
            lineColor: fadeLineColor(lineColorOverride),
            patternColor: lineColorOverride,
            pulseLastPointColor: lineColorOverride,
            secondaryLineColor: lineColorOverride,
          }
        : undefined,
    [lineColorOverride],
  );
  const gradientBaseColor = lineColorOverride ?? solidLineColor;
  const gradientTopColor = useMemo(
    () =>
      colord(gradientBaseColor).alpha(GRADIENT_AREA_TOP_ALPHA).toRgbString(),
    [gradientBaseColor],
  );
  const dottedGradientTopColor = useMemo(
    () =>
      colord(gradientBaseColor)
        .alpha(DOTTED_GRADIENT_AREA_TOP_ALPHA)
        .toRgbString(),
    [gradientBaseColor],
  );
  const gradientBottomColor = useMemo(
    () => colord(gradientBaseColor).alpha(0).toRgbString(),
    [gradientBaseColor],
  );
  // Theme values of the segments' session colors, for the native tooltip. The
  // signature string changes with the theme, so the map follows a theme
  // switch without depending on the whole theme object.
  const sessionColorSignature = useMemo(
    () =>
      Array.from(
        new Set(
          (areaSegments ?? []).flatMap((segment) =>
            segment.labelColor ? [segment.labelColor] : [],
          ),
        ),
      ),
    [areaSegments],
  )
    .map(
      (token) =>
        `${token}\t${
          (theme as unknown as Record<string, { val?: string } | undefined>)[
            token.slice(1)
          ]?.val ?? ''
        }`,
    )
    .join('\n');
  const sessionColorByToken = useMemo(
    () =>
      new Map(
        sessionColorSignature
          .split('\n')
          .filter(Boolean)
          .map((entry) => entry.split('\t') as [string, string]),
      ),
    [sessionColorSignature],
  );
  const crosshairVertLineColor = theme.textSubdued.val;
  const pageBackgroundColor = theme.bgApp.val;
  // Figma stock detail (25907:24812 / 25907:24808): the dashed guide is
  // `border/strong`, its tag and axis label sit on `bg/primary-active` with
  // `text/inverse`, and the live price tag on `bg/success-strong` (or
  // `bg/critical-strong` on a falling range).
  const previousCloseLineColor = theme.borderStrong.val;
  // The design library's `bg/primary-active` is ~50% black in light mode, but
  // the app's `$bgPrimaryActive` maps to primary11 (~61%) there. primary10
  // matches the design in light mode and equals `$bgPrimaryActive` in dark.
  const previousCloseLabelColor = flattenColor(
    theme.primary10.val,
    pageBackgroundColor,
  );
  const previousCloseLabelTextColor = theme.textInverse.val;
  const latestPrice = data.at(-1)?.[1];
  const inZone =
    priceZone &&
    latestPrice !== undefined &&
    (priceZone.side === 'above'
      ? latestPrice > priceZone.price
      : latestPrice < priceZone.price);
  const trendLabelColor = isDown
    ? theme.bgCriticalStrong.val
    : theme.bgSuccessStrong.val;
  const currentPriceLabelColor = flattenColor(
    inZone ? (priceZone.axisLabelColor ?? priceZone.color) : trendLabelColor,
    pageBackgroundColor,
  );
  const previousCloseLabel = intl.formatMessage({
    id: ETranslations.market_prev_close,
  });
  // Stable identity: the chart is rebuilt whenever the reference line changes.
  const referenceLine = useMemo<ILightweightChartReferenceLine | undefined>(
    () =>
      previousClose !== undefined && Number.isFinite(previousClose)
        ? {
            price: previousClose,
            color: previousCloseLineColor,
            lineWidth: 1,
            lineStyle: 'dashed',
            axisLabelVisible: true,
            axisLabelColor: previousCloseLabelColor,
            axisLabelTextColor: previousCloseLabelTextColor,
            title: previousCloseLabel,
            includeInAutoscale: true,
          }
        : undefined,
    [
      previousClose,
      previousCloseLabel,
      previousCloseLabelColor,
      previousCloseLabelTextColor,
      previousCloseLineColor,
    ],
  );

  // The whole range stays on both series so the price scale never moves; on
  // web the solid overlay is cut at the cursor (native cuts it while
  // scrubbing), still curved over the full series so it never leaves the
  // faded line underneath.
  const solidLineEndTime = platformEnv.isNative
    ? undefined
    : hoverData?.chartTime;

  const nativeScrubOptions = useMemo<
    ILightweightChartNativeScrubOptions | undefined
  >(() => {
    if (!useNativeScrub) return undefined;
    return {
      labels: Object.fromEntries(
        data.map(([time, price]) => {
          if (!showHoverLabel) return [time, { time: '' }];
          let priceLabel: string;
          if (valueFormatter) {
            priceLabel = valueFormatter(price);
          } else {
            const parts = numberFormatAsRaw(String(price), {
              formatter: 'price',
              formatterOptions: HOVER_PRICE_FORMATTER_OPTIONS,
            });
            priceLabel =
              typeof parts === 'string'
                ? parts
                : parts
                    .map((part) =>
                      typeof part === 'string'
                        ? part
                        : String(part.value).replace(/[0-9]/g, (digit) =>
                            '₀₁₂₃₄₅₆₇₈₉'.charAt(Number(digit)),
                          ),
                    )
                    .join('');
          }
          const segment = findStockPriceLineChartAreaSegment(
            areaSegments,
            time,
          );
          return [
            time,
            {
              time: formatDate(new Date(time * 1000), {
                hideSeconds: true,
              }),
              session: segment?.label,
              sessionColor: segment?.labelColor
                ? sessionColorByToken.get(segment.labelColor)
                : undefined,
              price: hoverLabelShowsPrice ? priceLabel : undefined,
            },
          ];
        }),
      ),
      backgroundColor: theme.bg.val,
      borderColor: theme.borderSubdued.val,
      textColor: theme.text.val,
      timeColor: theme.textDisabled.val,
      largePrice: hoverLabelLargePrice,
      showTooltip: showHoverLabel,
      exitOnTouchEnd: clearHoverOnTouchEnd,
    };
  }, [
    areaSegments,
    data,
    formatDate,
    sessionColorByToken,
    hoverLabelShowsPrice,
    hoverLabelLargePrice,
    showHoverLabel,
    clearHoverOnTouchEnd,
    useNativeScrub,
    theme.bg.val,
    theme.borderSubdued.val,
    theme.text.val,
    theme.textDisabled.val,
    valueFormatter,
  ]);

  // Held in a ref so an inline parent callback cannot make the reporting effect
  // fire on every render.
  const onHoverChangeRef = useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;
  useEffect(() => {
    onHoverChangeRef.current?.(hoverPoint);
  }, [hoverPoint]);
  // Unmounting mid-scrub (range skeleton, Pro mode) has to release the header
  // back to the live figures.
  useEffect(
    () => () => {
      onHoverChangeRef.current?.(undefined);
    },
    [],
  );

  // The card trails the cursor on both axes and flips to whichever side of it
  // has room, then is clamped to the chart so it never hangs off either end.
  const hoverSegment = hoverData
    ? findStockPriceLineChartAreaSegment(areaSegments, hoverData.time)
    : undefined;
  const hoverSessionText = hoverSegment?.label;
  const hoverFormattedPrice =
    hoverData && hoverLabelShowsPrice && valueFormatter
      ? valueFormatter(hoverData.price)
      : undefined;
  const tooltipWidth = useMemo(() => {
    if (!hoverFormattedPrice) return HOVER_TOOLTIP_WIDTH;
    const estimated =
      Math.ceil(
        hoverFormattedPrice.length * (hoverLabelLargePrice ? 9.5 : 8.5),
      ) + 20;
    const maxAllowed = chartWidth
      ? Math.max(HOVER_TOOLTIP_WIDTH, chartWidth - 2 * HOVER_TOOLTIP_EDGE_INSET)
      : estimated;
    return Math.min(maxAllowed, Math.max(HOVER_TOOLTIP_WIDTH, estimated));
  }, [chartWidth, hoverFormattedPrice, hoverLabelLargePrice]);
  const tooltipPosition = useMemo(() => {
    if (!hoverData || !chartWidth) {
      return null;
    }
    const rise =
      HOVER_TOOLTIP_CURSOR_RISE +
      (hoverSessionText ? HOVER_TOOLTIP_SESSION_ROW_RISE : 0);
    const isLeftHalf = hoverData.x < chartWidth / 2;
    const translateX = isLeftHalf ? 0 : -tooltipWidth;
    const desiredLeft = isLeftHalf
      ? hoverData.x + HOVER_TOOLTIP_CURSOR_OFFSET
      : hoverData.x - HOVER_TOOLTIP_CURSOR_OFFSET;
    const clampedLeft = Math.min(
      Math.max(desiredLeft + translateX, HOVER_TOOLTIP_EDGE_INSET),
      chartWidth - tooltipWidth - HOVER_TOOLTIP_EDGE_INSET,
    );
    let top = Math.max(HOVER_TOOLTIP_EDGE_INSET, hoverData.y - rise);
    // Only labels in the card's final column can obstruct the quote.
    let firstTop = Infinity;
    let lastBottom = -Infinity;
    for (const label of hoverData.zoneLabels ?? []) {
      if (overlapsZoneLabel(clampedLeft, tooltipWidth, label)) {
        firstTop = Math.min(firstTop, label.top);
        lastBottom = Math.max(lastBottom, label.bottom);
      }
    }
    const above = firstTop - rise - HOVER_TOOLTIP_EDGE_INSET;
    const below = lastBottom + HOVER_TOOLTIP_EDGE_INSET;
    if (top > above && top < below) {
      const underCursor =
        clampedLeft <= hoverData.x && hoverData.x <= clampedLeft + tooltipWidth;
      top =
        above >= HOVER_TOOLTIP_EDGE_INSET
          ? above
          : Math.max(
              below,
              underCursor ? hoverData.y + HOVER_TOOLTIP_EDGE_INSET : 0,
            );
    }
    return {
      left: clampedLeft - translateX,
      top,
      translateX,
    };
  }, [chartWidth, hoverData, hoverSessionText, tooltipWidth]);
  const hoverTimeText = useMemo(
    () =>
      hoverData
        ? formatDate(new Date(hoverData.time * 1000), {
            hideSeconds: true,
          })
        : '',
    [hoverData, formatDate],
  );

  return (
    <Stack
      testID={testID}
      position="relative"
      height={height}
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        // Hidden tabs can report zero width; retain the last sampling width.
        if (width > 0 && width !== chartWidth) {
          setChartWidth(width);
        }
      }}
    >
      <LightweightChart
        data={chartData}
        height={height}
        lineColor={dimmedLineColor}
        lineWidth={1}
        // The dot pattern and the live pulse marker stay at full strength: they
        // read as the chart's fill, not as part of the faded tail.
        patternColor={solidLineColor}
        topColor={gradientTopColor}
        bottomColor={gradientBottomColor}
        gradientAreaRanges={gradientAreaRanges}
        dottedAreaGradientTopColor={dottedGradientTopColor}
        pulseLastPointColor={inZone ? priceZone.color : solidLineColor}
        secondaryLineData={overlayData}
        secondaryLineBlankSlots
        secondaryLineEndTime={solidLineEndTime}
        secondaryLineColor={solidLineColor}
        secondaryLineWidth={2}
        crosshairVertLineColor={crosshairVertLineColor}
        crosshairVertLineStyle={CROSSHAIR_VERT_LINE_STYLE}
        seriesType="dotted-area"
        lineType="curved"
        showPriceScale={showPriceScale}
        referenceLine={customReferenceLine ?? referenceLine}
        priceZone={priceZone}
        showLastValue={showCurrentPriceLabel}
        {...(!showPriceScale && {
          showPriceScale: false,
          showLastValue: false,
        })}
        showLastValuePriceLine={false}
        lastValueLabelColor={currentPriceLabelColor}
        showLastPointMarker={false}
        preserveChartInstanceOnDataChange
        pulseLastPoint={pulseLastPoint}
        {...seriesColorOverrides}
        showTimeScale
        priceScaleMargins={priceScaleMargins}
        priceScaleEntireTextOnly
        priceScaleMinimumWidth={priceScaleMinimumWidth}
        monospaceAxis={monospaceAxis}
        compactPriceAxis={compactPriceAxis}
        hideCrosshairPriceLabel={
          compactPriceAxis && useNativeScrub && hoverLabelShowsPrice
        }
        onPlotWidthChange={onPlotWidthChange}
        onChartDrawn={onChartDrawn}
        timeScaleRightOffsetPixels={timeScaleRightOffsetPixels}
        priceFormatter={priceFormatter}
        priceTickFormatter={priceTickFormatter}
        priceFormatBase={priceFormatBase}
        compactPriceMaxCharacters={PRICE_SCALE_MAX_CHARACTERS}
        priceScaleFormat={priceScaleFormat}
        fontSize={11}
        useTimeScaleTickMarkWithoutUnit
        clearHoverOnTouchEnd={clearHoverOnTouchEnd}
        nativeScrubOptions={nativeScrubOptions}
        onScrubChange={
          clearHoverOnTouchEnd || onScrubChange ? handleScrubChange : undefined
        }
        onHover={
          platformEnv.isNativeAndroid && !onHoverChange
            ? undefined
            : handleHover
        }
      />
      {showHoverLabel && !useNativeScrub && hoverData && tooltipPosition ? (
        <Stack
          testID="stock-price-line-chart-hover-label"
          position="absolute"
          left={tooltipPosition.left}
          top={tooltipPosition.top}
          transform={[{ translateX: tooltipPosition.translateX }]}
          width={tooltipWidth}
          bg="$bg"
          borderRadius="$2"
          borderWidth={1}
          borderColor="$borderSubdued"
          px="$2"
          py="$1.5"
          gap={hoverLabelLargePrice ? '$0.5' : undefined}
          pointerEvents="none"
          zIndex={HOVER_TOOLTIP_Z_INDEX}
        >
          <SizableText size="$bodyXs" color="$textDisabled">
            {hoverTimeText}
          </SizableText>
          {hoverSessionText ? (
            <SizableText
              testID="stock-price-line-chart-hover-label-session"
              size="$bodyXs"
              color={hoverSegment?.labelColor ?? '$textSubdued'}
              numberOfLines={1}
            >
              {hoverSessionText}
            </SizableText>
          ) : null}
          {hoverFormattedPrice ? (
            <SizableText
              testID="stock-price-line-chart-hover-label-price"
              size={hoverLabelLargePrice ? '$bodyMdMedium' : '$bodySmMedium'}
              numberOfLines={1}
            >
              {hoverFormattedPrice}
            </SizableText>
          ) : null}
          {hoverLabelShowsPrice && !valueFormatter ? (
            <NumberSizeableText
              testID="stock-price-line-chart-hover-label-price"
              size={hoverLabelLargePrice ? '$bodyMdMedium' : '$bodySmMedium'}
              color="$text"
              numberOfLines={1}
              formatter="price"
              formatterOptions={HOVER_PRICE_FORMATTER_OPTIONS}
            >
              {String(hoverData.price)}
            </NumberSizeableText>
          ) : null}
        </Stack>
      ) : null}
    </Stack>
  );
}
