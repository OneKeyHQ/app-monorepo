import {
  TRADING_VIEW_NATIVE_CHART_TOP_PADDING as CHART_TOP_PADDING,
  TRADING_VIEW_NATIVE_LINE_WIDTH as COMPARE_LINE_WIDTH,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_HEIGHT as CURRENT_PRICE_LABEL_HEIGHT,
  TRADING_VIEW_NATIVE_FLOATING_PRICE_LABEL_HORIZONTAL_PADDING as FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_LEGEND_BACKGROUND_VERTICAL_PADDING as LEGEND_BACKGROUND_VERTICAL_PADDING,
  TRADING_VIEW_NATIVE_LEGEND_FONT_SIZE as LEGEND_FONT_SIZE,
  TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING as PRICE_AXIS_LABEL_LEFT_PADDING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_TEXT_BASELINE_OFFSET as PRICE_AXIS_TEXT_BASELINE_OFFSET,
} from '../chartConstants';

import {
  formatTradingViewNativePercent,
  getTradingViewNativeCompareBaseValue,
  getTradingViewNativeCompareLastValue,
  getTradingViewNativePercentChange,
  getTradingViewNativePercentDecimals,
  getTradingViewNativePercentTicks,
  getTradingViewNativeScaledValueRange,
  isTradingViewNativeUnloadedBar,
} from './chartCompare';
import {
  type ITradingViewNativeChartLayout,
  formatTradingViewNativePriceTick,
  getTradingViewNativePriceLabelPositions,
  getTradingViewNativePriceY,
} from './chartLayout';
import {
  appendLegendBadgeCommands,
  formatTradingViewNativePriceChange,
  getCompareLegendBadges,
  getTradingViewNativeChartLegendRowLayouts,
} from './chartLegend';
import { mergeTradingViewNativePriceRanges } from './priceScale';

import type { ITradingViewNativeCompareRenderSeries } from './chartCompare';
import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartScenePaintStyle,
  ITradingViewNativeChartSceneRect,
} from './chartScene';
import type {
  ITradingViewNativePriceRange,
  ITradingViewNativeVisiblePointRange,
} from './chartViewport';

export const COMPARE_TAG_HORIZONTAL_PADDING = 6;
// A line's lone point, the size of an indicator line's lone point.
const COMPARE_POINT_RADIUS = COMPARE_LINE_WIDTH;
const COMPARE_LEGEND_BULLET = '●';
// The web action buttons share the canvas row's hit region.
const COMPARE_LEGEND_ROW_PADDING = 4;

export interface ITradingViewNativeCompareLegendHitRegion {
  key: string;
  rect: ITradingViewNativeChartSceneRect;
}

/** A compared symbol worked out for one frame. */
export interface ITradingViewNativePreparedCompareSeries extends ITradingViewNativeCompareRenderSeries {
  /** Percent mode: the first visible value, its 0%. */
  base: number | null;
  /** Price scale mode: its own column, counted from the main axis. */
  columnIndex: number | null;
  /** Percent mode: moves the symbol onto the main series' price. */
  factor: number | null;
  /** Price scale mode: its own range over the visible bars. */
  ownRange: ITradingViewNativePriceRange | null;
}

export interface ITradingViewNativePreparedCompareScene {
  isPercentScale: boolean;
  /** The main series' close at the first visible bar: its 0%. */
  mainBase: number | null;
  series: ITradingViewNativePreparedCompareSeries[];
}

function getCompareLinePaintId(key: string) {
  'worklet';

  return `chart.compare.${key}`;
}

function getCompareFillPaintId(key: string) {
  'worklet';

  return `chart.compare.${key}:fill`;
}

function getOwnRange(
  values: readonly (number | null)[],
  scalePointRange: ITradingViewNativeVisiblePointRange,
): ITradingViewNativePriceRange | null {
  'worklet';

  const range = getTradingViewNativeScaledValueRange({
    endIndex: scalePointRange.endIndex,
    factor: 1,
    startIndex: scalePointRange.startIndex,
    values,
  });
  if (!range) {
    return null;
  }
  if (range.maxPrice === range.minPrice) {
    // Give a flat line room above and below, as the main scale does.
    const padding = Math.abs(range.maxPrice) * 0.01 || 1;
    return {
      maxPrice: range.maxPrice + padding,
      minPrice: range.minPrice - padding,
    };
  }
  return range;
}

/**
 * Bases, factors and ranges of the compared symbols for this frame. Percent
 * symbols start at 0% on the first visible bar, as on TradingView, so their
 * closes are scaled onto the main series' price there; the price axis then
 * reads in percent of the main series' close at that bar.
 */
export function prepareTradingViewNativeCompareScene({
  compareSeries,
  points,
  scalePointRange,
  visiblePointRange,
}: {
  compareSeries: readonly ITradingViewNativeCompareRenderSeries[];
  points: readonly { c: number }[];
  scalePointRange: ITradingViewNativeVisiblePointRange;
  visiblePointRange: ITradingViewNativeVisiblePointRange;
}): ITradingViewNativePreparedCompareScene {
  'worklet';

  const baseIndex = Math.min(
    Math.max(Math.floor(visiblePointRange.startIndex), 0),
    Math.max(points.length - 1, 0),
  );
  const mainClose = points[baseIndex]?.c;
  const mainBase =
    mainClose !== undefined && Number.isFinite(mainClose) && mainClose > 0
      ? mainClose
      : null;
  const isPercentScale =
    mainBase !== null &&
    compareSeries.some((series) => series.mode === 'percent' && !series.hidden);
  let columnIndex = 0;
  const series = compareSeries.map((item) => {
    let base: number | null = null;
    let factor: number | null = null;
    let ownRange: ITradingViewNativePriceRange | null = null;
    let column: number | null = null;
    if (item.mode === 'percent') {
      base = getTradingViewNativeCompareBaseValue({
        endIndex: visiblePointRange.endIndex,
        startIndex: baseIndex,
        values: item.values,
      });
      factor = base !== null && mainBase !== null ? mainBase / base : null;
    } else if (!item.hidden) {
      // A hidden symbol has no line to read against a scale of its own.
      column = columnIndex;
      columnIndex += 1;
      ownRange = getOwnRange(item.values, scalePointRange);
    }
    return { ...item, base, columnIndex: column, factor, ownRange };
  });
  return { isPercentScale, mainBase, series };
}

/** What the percent symbols add to the main scale's auto range. */
export function getTradingViewNativeComparePriceRange({
  prepared,
  scalePointRange,
}: {
  prepared: ITradingViewNativePreparedCompareScene;
  scalePointRange: ITradingViewNativeVisiblePointRange;
}): ITradingViewNativePriceRange | null {
  'worklet';

  let range: ITradingViewNativePriceRange | null = null;
  for (const series of prepared.series) {
    if (series.mode === 'percent' && !series.hidden && series.factor !== null) {
      range = mergeTradingViewNativePriceRanges({
        additionalPriceRange: getTradingViewNativeScaledValueRange({
          endIndex: scalePointRange.endIndex,
          factor: series.factor,
          startIndex: scalePointRange.startIndex,
          values: series.values,
        }),
        priceRange: range,
      });
    }
  }
  return range;
}

/** Y of a compared symbol's value, or null where it has none on screen. */
export function getTradingViewNativeCompareValueY({
  layout,
  series,
  value,
}: {
  layout: Pick<
    ITradingViewNativeChartLayout,
    | 'maxPrice'
    | 'minPrice'
    | 'priceChartHeight'
    | 'priceChartTop'
    | 'priceScaleMode'
  >;
  series: ITradingViewNativePreparedCompareSeries;
  value: number;
}) {
  'worklet';

  if (series.mode === 'percent') {
    return series.factor === null
      ? null
      : getTradingViewNativePriceY(value * series.factor, layout);
  }
  const range = series.ownRange;
  if (!range) {
    return null;
  }
  const span = range.maxPrice - range.minPrice;
  return (
    (layout.priceChartTop ?? CHART_TOP_PADDING) +
    ((range.maxPrice - value) / span) * layout.priceChartHeight
  );
}

/** Round percent ticks of the main axis while the scale reads in percent. */
export function getTradingViewNativePercentAxisTicks({
  layout,
  mainBase,
}: {
  layout: ITradingViewNativeChartLayout;
  mainBase: number;
}) {
  'worklet';

  const { step, ticks } = getTradingViewNativePercentTicks({
    maxPercent: getTradingViewNativePercentChange(layout.maxPrice, mainBase),
    maxTickCount: Math.max(layout.priceTicks.length, 2),
    minPercent: getTradingViewNativePercentChange(layout.minPrice, mainBase),
  });
  const decimals = getTradingViewNativePercentDecimals(step);
  return ticks.map((percent) => ({
    text: formatTradingViewNativePercent(percent, { decimals }),
    y: getTradingViewNativePriceY(mainBase * (1 + percent / 100), layout),
  }));
}

/** The compared symbols' lines on the main chart. */
export function appendTradingViewNativeCompareLineCommands({
  commands,
  endIndex,
  getPointX,
  layout,
  prepared,
  startIndex,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  endIndex: number;
  getPointX: (index: number) => number;
  layout: ITradingViewNativeChartLayout;
  prepared: ITradingViewNativePreparedCompareScene;
  startIndex: number;
}) {
  'worklet';

  for (const series of prepared.series) {
    const linePaintId = getCompareLinePaintId(series.key);
    if (!series.hidden) {
      // One line through the bars the symbol has, across those it lacks, as
      // TradingView joins a stock over the weekend of a crypto chart; only
      // bars it has not loaded break it.
      let linePoints: { x: number; y: number }[] = [];
      const appendLine = () => {
        const [point] = linePoints;
        if (linePoints.length > 1) {
          commands.push({
            customPaintId: linePaintId,
            kind: 'polyline',
            paint: 'lineStroke',
            points: linePoints,
          });
        } else if (point) {
          // A lone point, e.g. the live candle after a stretch not loaded.
          commands.push({
            customPaintId: getCompareFillPaintId(series.key),
            cx: point.x,
            cy: point.y,
            kind: 'circle',
            paint: 'lineStroke',
            radius: COMPARE_POINT_RADIUS,
          });
        }
        linePoints = [];
      };
      let firstIndex = startIndex;
      while (
        firstIndex > 0 &&
        (series.values[firstIndex] === null ||
          series.values[firstIndex] === undefined)
      ) {
        firstIndex -= 1;
      }
      firstIndex = Math.max(firstIndex - 1, 0);
      let lastIndex = Math.min(endIndex, series.values.length - 1);
      while (
        lastIndex < series.values.length - 1 &&
        (series.values[lastIndex] === null ||
          series.values[lastIndex] === undefined)
      ) {
        lastIndex += 1;
      }
      for (let index = firstIndex; index <= lastIndex; index += 1) {
        const value = series.values[index];
        if (value !== null && value !== undefined && Number.isFinite(value)) {
          const y = getTradingViewNativeCompareValueY({
            layout,
            series,
            value,
          });
          if (y !== null && Number.isFinite(y)) {
            linePoints.push({ x: getPointX(index), y });
          }
        } else if (isTradingViewNativeUnloadedBar(series.unloadedBars, index)) {
          appendLine();
        }
      }
      appendLine();
    }
  }
}

/**
 * The value a symbol shows for a bar: its own, or the last one before it,
 * none for a bar it has not loaded.
 */
export function getTradingViewNativeCompareValueAt(
  values: readonly (number | null)[],
  index: number,
  unloadedBars?: ITradingViewNativeCompareRenderSeries['unloadedBars'],
) {
  'worklet';

  for (
    let current = Math.min(index, values.length - 1);
    current >= 0;
    current -= 1
  ) {
    if (isTradingViewNativeUnloadedBar(unloadedBars, current)) {
      return null;
    }
    const value = values[current];
    if (value !== null && value !== undefined && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

function formatCompareValue(
  series: ITradingViewNativePreparedCompareSeries,
  value: number | null,
  signed: boolean,
) {
  'worklet';

  if (value === null) {
    return '--';
  }
  if (series.mode === 'percent') {
    return series.base === null
      ? '--'
      : formatTradingViewNativePercent(
          getTradingViewNativePercentChange(value, series.base),
          { signed },
        );
  }
  return formatTradingViewNativePriceTick(value, 4, series.priceDecimalPlaces);
}

/**
 * One legend row per compared symbol, under the main rows: a dot and the
 * value in its color, as TradingView lists compared symbols. A hidden one
 * stays, faded and still reading its value, so it can be shown again from
 * there.
 */
export function appendTradingViewNativeCompareLegendCommands({
  commands,
  maxBottom,
  maxX,
  measureTextWidth,
  pointIndex,
  prepared,
  top,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  maxBottom: number;
  maxX: number;
  measureTextWidth: (text: string) => number;
  pointIndex: number;
  prepared: ITradingViewNativePreparedCompareScene;
  top: number;
}) {
  'worklet';

  const hitRegions: ITradingViewNativeCompareLegendHitRegion[] = [];
  const rows = prepared.series.map((series) => {
    const value = getTradingViewNativeCompareValueAt(
      series.values,
      pointIndex,
      series.unloadedBars,
    );
    let valueText = formatCompareValue(series, value, false);
    if (series.mode === 'priceScale' && value !== null) {
      // Its own price with the change from the bar before, as the main row.
      const previous = getTradingViewNativeCompareValueAt(
        series.values,
        pointIndex - 1,
        series.unloadedBars,
      );
      valueText = `${valueText} ${formatTradingViewNativePriceChange({
        close: value,
        open: previous ?? value,
      })}`;
    }
    const layouts = getTradingViewNativeChartLegendRowLayouts({
      items: [
        { label: COMPARE_LEGEND_BULLET, value: '' },
        { label: series.title, value: '' },
        ...getCompareLegendBadges(series.legendLabels),
        { label: '', value: valueText },
      ],
      maxX,
      measureTextWidth,
      top: LEGEND_BACKGROUND_VERTICAL_PADDING,
    });
    return { layouts, series };
  });
  const lines = rows.reduce((count, row) => count + row.layouts.length, 0);
  if (!lines) return { bottom: top, hitRegions };

  // Spend spare height on the hover controls only after all text lines fit.
  const available = maxBottom - top;
  const lineHeight = Math.max(
    LEGEND_FONT_SIZE,
    Math.min(
      LEGEND_FONT_SIZE + 2 * LEGEND_BACKGROUND_VERTICAL_PADDING,
      Math.floor(available / lines),
    ),
  );
  const padding = Math.max(
    0,
    Math.min(
      COMPARE_LEGEND_ROW_PADDING,
      Math.floor((available - lines * lineHeight) / (2 * rows.length)),
    ),
  );
  let rowTop = top;
  for (const { series, layouts } of rows) {
    const firstLayout = layouts[0];
    const bottom = rowTop + 2 * padding + layouts.length * lineHeight;
    if (!firstLayout || bottom > maxBottom) break;
    const fillPaintId = getCompareFillPaintId(series.key);
    let y = rowTop + padding;
    for (const layout of layouts) {
      commands.push(
        { kind: 'clip', rect: { ...layout.clipRect, y, height: lineHeight } },
        {
          ...layout.backgroundRect,
          y,
          height: lineHeight,
          kind: 'rect',
          paint: 'legendBackground',
        },
      );
      const centerY = y + lineHeight / 2;
      y += lineHeight;
      for (const segment of layout.segments) {
        if (segment.badgeRect) {
          appendLegendBadgeCommands(
            commands,
            { ...segment.badgeRect, y: centerY - segment.badgeRect.height / 2 },
            segment.label,
            segment.badge,
            series.hidden,
          );
        } else if (segment.label) {
          commands.push({
            ...(segment.label === COMPARE_LEGEND_BULLET && !series.hidden
              ? { customPaintId: fillPaintId }
              : {}),
            font: 'legend',
            kind: 'text',
            paint: series.hidden ? 'legendTextMuted' : 'axisText',
            text: segment.label,
            x: segment.labelX,
            centerInk: 'vertical',
            y: centerY,
          });
        }
        if (segment.value) {
          commands.push({
            ...(series.hidden ? {} : { customPaintId: fillPaintId }),
            font: 'legend',
            kind: 'text',
            paint: series.hidden ? 'legendTextMuted' : 'axisText',
            text: segment.value,
            x: segment.valueX,
            centerInk: 'vertical',
            y: centerY,
          });
        }
      }
      commands.push({ kind: 'restore' });
    }
    hitRegions.push({
      key: series.key,
      rect: {
        height: bottom - rowTop,
        width: Math.max(
          ...layouts.map((layout) => layout.backgroundRect.width),
        ),
        x: firstLayout.backgroundRect.x,
        y: rowTop,
      },
    });
    rowTop = bottom;
  }
  return { bottom: rowTop, hitRegions };
}

function getCompareTextPaintId(key: string) {
  'worklet';

  return `chart.compare.${key}:text`;
}

function getCompareOutlinePaintId(key: string) {
  'worklet';

  return `chart.compare.${key}:outline`;
}

/** Black or white text for a label in `color`, as TradingView picks it. */
export function getTradingViewNativeCompareLabelTextColor(color: string) {
  'worklet';

  const hex = /^#([\da-f]{6})/i.exec(color.trim())?.[1];
  if (!hex) {
    return '#FFFFFF';
  }
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  // Perceived brightness; orange and yellow take black, blue and green white.
  return (red * 299 + green * 587 + blue * 114) / 1000 > 140
    ? '#000000'
    : '#FFFFFF';
}

/** The paints of the compared symbols' lines, labels and legend rows. */
export function registerTradingViewNativeComparePaints({
  customPaintStyles,
  prepared,
}: {
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  prepared: ITradingViewNativePreparedCompareScene;
}) {
  'worklet';

  for (const series of prepared.series) {
    customPaintStyles[getCompareLinePaintId(series.key)] = {
      color: series.color,
      drawStyle: 'stroke',
      opacity: 1,
      strokeCap: 'round',
      strokeJoin: 'round',
      strokeWidth: COMPARE_LINE_WIDTH,
    };
    customPaintStyles[getCompareFillPaintId(series.key)] = {
      color: series.color,
      opacity: 1,
    };
    customPaintStyles[getCompareTextPaintId(series.key)] = {
      color: getTradingViewNativeCompareLabelTextColor(series.color),
      opacity: 1,
    };
    customPaintStyles[getCompareOutlinePaintId(series.key)] = {
      color: series.color,
      drawStyle: 'stroke',
      opacity: 1,
      strokeWidth: 1,
    };
  }
}

interface ICompareAxisLabel {
  id: string;
  /** The last visible value while the latest one is off screen. */
  isOutlined: boolean;
  key: string;
  tag?: string;
  text: string;
  top: number;
}

function appendCompareLabelCommands({
  commands,
  label,
  left,
  priceAxisFontSize,
  width,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  label: ICompareAxisLabel;
  left: number;
  priceAxisFontSize: number;
  width: number;
}) {
  'worklet';

  const textY =
    label.top +
    CURRENT_PRICE_LABEL_HEIGHT / 2 +
    priceAxisFontSize / 2 +
    PRICE_AXIS_TEXT_BASELINE_OFFSET;
  if (label.isOutlined) {
    // TradingView outlines the value of the last visible bar.
    commands.push(
      {
        height: CURRENT_PRICE_LABEL_HEIGHT,
        kind: 'rect',
        paint: 'background',
        width,
        x: left,
        y: label.top,
      },
      {
        customPaintId: getCompareOutlinePaintId(label.key),
        height: CURRENT_PRICE_LABEL_HEIGHT - 1,
        kind: 'rect',
        paint: 'line',
        width: width - 1,
        x: left + 0.5,
        y: label.top + 0.5,
      },
      {
        customPaintId: getCompareFillPaintId(label.key),
        font: 'priceAxis',
        kind: 'text',
        paint: 'axisText',
        text: label.text,
        x: left + FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
        y: textY,
      },
    );
    return;
  }
  commands.push(
    {
      customPaintId: getCompareFillPaintId(label.key),
      height: CURRENT_PRICE_LABEL_HEIGHT,
      kind: 'rect',
      paint: 'up',
      width,
      x: left,
      y: label.top,
    },
    {
      customPaintId: getCompareTextPaintId(label.key),
      font: 'priceAxis',
      kind: 'text',
      paint: 'currentPriceLabelText',
      text: label.text,
      x: left + FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
      y: textY,
    },
  );
}

function appendCompareTagCommands({
  commands,
  label,
  measureTextWidth,
  priceAxisFontSize,
  tagRects,
  x,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  label: ICompareAxisLabel;
  measureTextWidth: (text: string) => number;
  priceAxisFontSize: number;
  tagRects?: ITradingViewNativeChartSceneRect[];
  x: number;
}) {
  'worklet';

  if (!label.tag || label.isOutlined) {
    return;
  }
  const tagWidth =
    measureTextWidth(label.tag) + COMPARE_TAG_HORIZONTAL_PADDING * 2;
  // One pixel apart from the value, as TradingView keeps them.
  const left = x - tagWidth - 1;
  const tagRect = {
    height: CURRENT_PRICE_LABEL_HEIGHT,
    width: tagWidth,
    x: left,
    y: label.top,
  };
  tagRects?.push(tagRect);
  commands.push(
    {
      ...tagRect,
      customPaintId: getCompareFillPaintId(label.key),
      kind: 'rect',
      paint: 'up',
    },
    {
      customPaintId: getCompareTextPaintId(label.key),
      font: 'priceAxis',
      kind: 'text',
      paint: 'currentPriceLabelText',
      text: label.tag,
      x: left + COMPARE_TAG_HORIZONTAL_PADDING,
      y:
        label.top +
        CURRENT_PRICE_LABEL_HEIGHT / 2 +
        priceAxisFontSize / 2 +
        PRICE_AXIS_TEXT_BASELINE_OFFSET,
    },
  );
}

/**
 * Tops of labels stacked clear of each other and of the labels that keep
 * their place: the main series' own and a line's that reserves its place.
 * The labels split between the sides of those the way they overlap least,
 * each keeping its own side where that costs nothing, and a side too short
 * for one label takes none. When they do not all fit they overlap each other
 * inside `maxBottom`, as the chart's other price labels do, rather than
 * being left out.
 */
function getCompareLabelTops({
  fixedTops,
  labels,
  maxBottom,
}: {
  fixedTops: readonly number[];
  labels: readonly { id: string; top: number }[];
  maxBottom: number;
}): Record<string, number> {
  'worklet';

  const stack = (
    items: readonly { id: string; top: number }[],
    minTop: number,
    bottom: number,
  ) =>
    getTradingViewNativePriceLabelPositions({
      labelHeight: CURRENT_PRICE_LABEL_HEIGHT,
      // Higher on screen sorts first.
      labels: items.map(({ id, top }) => ({ id, price: -top, top })),
      maxBottom: bottom,
      minTop,
    });
  const ordered = [...labels];
  ordered.sort(
    (left, right) => left.top - right.top || (left.id < right.id ? -1 : 1),
  );
  const fixed = [...fixedTops];
  fixed.sort((left, right) => left - right);
  // The room above the first of them, between each two and below the last.
  const sides = [...fixed, maxBottom].map((bottom, index) => ({
    bottom,
    minTop: index === 0 ? 0 : fixed[index - 1] + CURRENT_PRICE_LABEL_HEIGHT,
  }));
  // How far apart `count` labels sit on a side `height` tall, as the stacking
  // spaces them: a label's height while they fit, less as they overlap, and
  // -1 when the side cannot hold one.
  const getSpacing = (height: number, count: number) => {
    if (count === 0) {
      return CURRENT_PRICE_LABEL_HEIGHT;
    }
    if (height < CURRENT_PRICE_LABEL_HEIGHT) {
      return -1;
    }
    return count === 1
      ? CURRENT_PRICE_LABEL_HEIGHT
      : Math.min(
          CURRENT_PRICE_LABEL_HEIGHT,
          (height - CURRENT_PRICE_LABEL_HEIGHT) / (count - 1),
        );
  };
  const ownSides = ordered.map(
    ({ top }) => fixed.filter((fixedTop) => top > fixedTop).length,
  );
  // Every way to deal the labels, in their order, to the sides: the one with
  // the widest spacing, then the fewest sides between a label and its own.
  // There are few of either, six symbols at most and a fixed label or two.
  let best = { moved: 0, sideOf: ownSides, spacing: Number.NEGATIVE_INFINITY };
  const deal = (sideOf: number[]) => {
    if (sideOf.length < ordered.length) {
      const first = sideOf[sideOf.length - 1] ?? 0;
      for (let side = sides.length - 1; side >= first; side -= 1) {
        deal([...sideOf, side]);
      }
      return;
    }
    const spacing = Math.min(
      ...sides.map(({ bottom, minTop }, side) =>
        getSpacing(
          bottom - minTop,
          sideOf.filter((own) => own === side).length,
        ),
      ),
    );
    const moved = sideOf.reduce(
      (sum, side, index) => sum + Math.abs(side - ownSides[index]),
      0,
    );
    if (
      spacing > best.spacing ||
      (spacing === best.spacing && moved < best.moved)
    ) {
      best = { moved, sideOf, spacing };
    }
  };
  deal([]);
  const positions: Record<string, number> = {};
  sides.forEach(({ bottom, minTop }, side) =>
    Object.assign(
      positions,
      stack(
        ordered.filter((_, index) => best.sideOf[index] === side),
        minTop,
        bottom,
      ),
    ),
  );
  return positions;
}

/**
 * Labels of the compared symbols at their last values. Percent symbols put
 * theirs on the main axis. A symbol on a price scale of its own gets a column
 * right of the main axis, as TradingView lines up new right scales, with its
 * ticks and value there. Every symbol's name sits beside its value at the
 * plot's right edge. While the latest bar is off screen a symbol shows the
 * value of the last visible one, outlined.
 */
export function appendTradingViewNativeCompareAxisCommands({
  columnWidths,
  commands,
  compareAxisCommands,
  crosshairY,
  layout,
  mainLabelTop,
  measureTextWidth,
  prepared,
  priceAxisFontSize,
  reservedLabelTops,
  showYAxis,
  tagRects,
  visiblePointRange,
  width,
}: {
  /** Widths of the own scales' columns, from the main axis outwards. */
  columnWidths: readonly number[];
  commands: ITradingViewNativeChartSceneCommand[];
  /** Drawn on the own scales' canvas, which starts at the main axis's right. */
  compareAxisCommands: ITradingViewNativeChartSceneCommand[];
  crosshairY: number | null;
  layout: ITradingViewNativeChartLayout;
  /** Top of the main series' own label, to keep the compared ones off it. */
  mainLabelTop: number | null;
  measureTextWidth: (text: string) => number;
  prepared: ITradingViewNativePreparedCompareScene;
  priceAxisFontSize: number;
  /** Tops of the lines' prices on the axis that keep their place too. */
  reservedLabelTops: readonly number[];
  showYAxis: boolean;
  /** Takes where the symbols' names are drawn in the plot. */
  tagRects?: ITradingViewNativeChartSceneRect[];
  visiblePointRange: ITradingViewNativeVisiblePointRange;
  width: number;
}) {
  'worklet';

  if (!showYAxis) {
    return;
  }
  const { priceAxisX, priceChartHeight } = layout;
  const chartTop = layout.priceChartTop ?? CHART_TOP_PADDING;
  const chartBottom = chartTop + priceChartHeight;
  const getColumn = (columnIndex: number) => {
    let left = 0;
    for (let index = 0; index < columnIndex; index += 1) {
      left += columnWidths[index] ?? 0;
    }
    return { left, width: columnWidths[columnIndex] ?? 0 };
  };

  // The own scales' ticks, at the heights of the main ones' slots.
  for (const series of prepared.series) {
    if (
      series.mode === 'priceScale' &&
      !series.hidden &&
      series.ownRange &&
      series.columnIndex !== null &&
      (columnWidths[series.columnIndex] ?? 0) > 0
    ) {
      const range = series.ownRange;
      const column = getColumn(series.columnIndex);
      const tickCount = Math.max(layout.priceTicks.length, 2);
      for (let index = 0; index < tickCount; index += 1) {
        const progress = index / (tickCount - 1);
        const text = formatTradingViewNativePriceTick(
          range.maxPrice - (range.maxPrice - range.minPrice) * progress,
          4,
          series.priceDecimalPlaces,
        );
        compareAxisCommands.push({
          font: 'priceAxis',
          kind: 'text',
          paint: 'axisText',
          text,
          x: column.left + PRICE_AXIS_LABEL_LEFT_PADDING,
          y:
            chartTop +
            priceChartHeight * progress +
            priceAxisFontSize / 2 +
            PRICE_AXIS_TEXT_BASELINE_OFFSET,
        });
      }
    }
  }

  // `columnIndex` is null for a label on the main axis.
  const labels: (ICompareAxisLabel & { columnIndex: number | null })[] = [];
  for (const series of prepared.series) {
    const last = getTradingViewNativeCompareLastValue(series.values);
    const isLatestVisible =
      last !== null && last.index < visiblePointRange.endIndex;
    const value = isLatestVisible
      ? last.value
      : getTradingViewNativeCompareValueAt(
          series.values,
          visiblePointRange.endIndex - 1,
          series.unloadedBars,
        );
    const y =
      value === null
        ? null
        : getTradingViewNativeCompareValueY({ layout, series, value });
    // A hidden symbol keeps its values for its legend row and gets no label.
    if (
      !series.hidden &&
      value !== null &&
      y !== null &&
      y >= chartTop &&
      y <= chartBottom
    ) {
      const label: ICompareAxisLabel = {
        id: series.key,
        isOutlined: !isLatestVisible,
        key: series.key,
        tag: series.label,
        text: formatCompareValue(series, value, true),
        top: y - CURRENT_PRICE_LABEL_HEIGHT / 2,
      };
      if (series.mode === 'percent') {
        labels.push({ ...label, columnIndex: null });
      } else if (
        series.columnIndex !== null &&
        (columnWidths[series.columnIndex] ?? 0) > 0
      ) {
        labels.push({ ...label, columnIndex: series.columnIndex });
      }
    }
  }

  // Labels that meet at the plot's right edge stack clear of each other and
  // of the main series' own, which keeps its place: the ones on the main
  // axis, and the ones on scales of their own that show a name there.
  const positions = getCompareLabelTops({
    fixedTops: [
      ...(mainLabelTop === null ? [] : [mainLabelTop]),
      ...reservedLabelTops,
    ],
    labels: labels.filter(
      (label) => label.columnIndex === null || (label.tag && !label.isOutlined),
    ),
    maxBottom: chartBottom,
  });
  const placedLabels = labels.map((label) => ({
    ...label,
    top:
      positions[label.id] ??
      Math.min(
        Math.max(label.top, 0),
        chartBottom - CURRENT_PRICE_LABEL_HEIGHT,
      ),
  }));
  // Drawn from the bottom up: where the labels had to overlap, each covers
  // only the top of the one below it, so every label stays partly in view.
  placedLabels.sort((left, right) => right.top - left.top);
  for (const placed of placedLabels) {
    if (placed.columnIndex === null) {
      const labelWidth =
        measureTextWidth(placed.text) +
        FLOATING_PRICE_LABEL_HORIZONTAL_PADDING * 2;
      appendCompareLabelCommands({
        commands,
        label: placed,
        left: Math.min(priceAxisX, width - labelWidth),
        priceAxisFontSize,
        width: labelWidth,
      });
    } else {
      const column = getColumn(placed.columnIndex);
      appendCompareLabelCommands({
        commands: compareAxisCommands,
        label: placed,
        left: column.left,
        priceAxisFontSize,
        width: column.width,
      });
    }
    appendCompareTagCommands({
      commands,
      label: placed,
      measureTextWidth,
      priceAxisFontSize,
      tagRects,
      x: priceAxisX,
    });
  }

  // The crosshair's value on each own scale, as on every TradingView scale.
  if (
    crosshairY !== null &&
    crosshairY >= chartTop &&
    crosshairY <= chartBottom
  ) {
    for (const series of prepared.series) {
      if (
        series.mode === 'priceScale' &&
        !series.hidden &&
        series.ownRange &&
        series.columnIndex !== null &&
        (columnWidths[series.columnIndex] ?? 0) > 0
      ) {
        const range = series.ownRange;
        const column = getColumn(series.columnIndex);
        const text = formatTradingViewNativePriceTick(
          range.maxPrice -
            ((crosshairY - chartTop) / priceChartHeight) *
              (range.maxPrice - range.minPrice),
          4,
          series.priceDecimalPlaces,
        );
        const top = Math.min(
          Math.max(crosshairY - CURRENT_PRICE_LABEL_HEIGHT / 2, 0),
          chartBottom - CURRENT_PRICE_LABEL_HEIGHT,
        );
        compareAxisCommands.push(
          {
            height: CURRENT_PRICE_LABEL_HEIGHT,
            kind: 'rect',
            paint: 'crosshairLabelBackground',
            width: column.width,
            x: column.left,
            y: top,
          },
          {
            font: 'priceAxis',
            kind: 'text',
            paint: 'crosshairLabelText',
            text,
            x: column.left + FLOATING_PRICE_LABEL_HORIZONTAL_PADDING,
            y:
              top +
              CURRENT_PRICE_LABEL_HEIGHT / 2 +
              priceAxisFontSize / 2 +
              PRICE_AXIS_TEXT_BASELINE_OFFSET,
          },
        );
      }
    }
  }
}

/**
 * The widest label a symbol's own price scale can show, from its whole series,
 * so the column keeps its width while the chart scrolls.
 */
export function getTradingViewNativeCompareAxisColumnLabel(
  series: Pick<
    ITradingViewNativeCompareRenderSeries,
    'priceDecimalPlaces' | 'values'
  >,
) {
  let minValue = Number.POSITIVE_INFINITY;
  let maxValue = Number.NEGATIVE_INFINITY;
  for (const value of series.values) {
    if (value !== null && Number.isFinite(value)) {
      minValue = Math.min(minValue, value);
      maxValue = Math.max(maxValue, value);
    }
  }
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    return '';
  }
  const labels = [minValue, maxValue].map((value) =>
    formatTradingViewNativePriceTick(value, 4, series.priceDecimalPlaces),
  );
  return labels[0].length > labels[1].length ? labels[0] : labels[1];
}
