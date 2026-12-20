import { colord } from 'colord';

import {
  DOTTED_AREA_PATTERN_RADIUS,
  DOTTED_AREA_PATTERN_SPACING,
  complementAreaFillXSpans,
  getDottedAreaPatternOpacity,
  isXInAreaFillSpans,
  resolveAreaFillXSpans,
} from '../utils/areaFillRanges';
import {
  formatChartTickMarkInTimeZone,
  formatChartTickMarkWithoutUnit,
} from '../utils/chartOptions';
import { PULSE_CROSSHAIR_GAP_RADIUS } from '../utils/constants';
import {
  formatChartPrice,
  formatChartPriceFullTicks,
} from '../utils/formatChartPrice';
import { sampleMonotoneCurve } from '../utils/monotoneCurve';
import { getReferenceLabelLayout } from '../utils/referenceLineLabel';

import type { ITradingViewNativeSkiaCommand } from '../../TradingView/TradingViewNative/native/chartSkiaRenderer';
import type {
  ITradingViewNativeChartSceneFont,
  ITradingViewNativeChartScenePaintStyle,
} from '../../TradingView/TradingViewNative/utils/chartScene';
import type {
  ILightweightChartConfig,
  ILightweightChartProps,
  ILightweightChartTime,
} from '../types';

type IPoint = { x: number; y: number };
type IMeasureText = (
  text: string,
  font: ITradingViewNativeChartSceneFont,
) => number;
export type INativeChartScene = {
  commands: ITradingViewNativeSkiaCommand[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  plot: { x: number; y: number; width: number; height: number };
  points: (IPoint & {
    time: number;
    price: number;
  })[];
  hoverPoints: (IPoint & {
    time: number;
    price?: number;
    secondaryPrice?: number;
    priceLabel: string;
    color: string;
  })[];
  axisWidth: number;
  // Set with `secondaryLineBlankSlots` when the time scale runs on past the
  // last priced point (a window still filling in): the x a finger over the
  // blank slots is held to.
  pricedEndX?: number;
  secondarySegments: IPoint[][];
  lastPoint?: IPoint;
  fontSize: number;
  crosshairColor: string;
  crosshairDash?: [number, number];
  showCrosshairPrice: boolean;
  axisOnLeft: boolean;
  priceZone?: {
    splitY: number;
    side: 'above' | 'below';
    color: string;
    hoverZone?: {
      lineY: number;
      color: string;
      labelColor: string;
      rows: { text: string; x: number }[];
    };
  };
};

function lineDash(style = 3): [number, number] | undefined {
  switch (style) {
    case 1:
      return [1, 2];
    case 2:
      return [4, 4];
    case 3:
      return [6, 6];
    case 4:
      return [1, 4];
    default:
      return undefined;
  }
}

export function formatNativeChartPrice(
  price: number,
  config: ILightweightChartConfig,
) {
  if (config.priceFormatter) return config.priceFormatter(price);
  if (
    config.priceScaleFormat ||
    config.compactPriceMaxCharacters ||
    config.priceFormatterType === 'usd'
  ) {
    return formatChartPrice(
      price,
      config.compactPriceMaxCharacters ?? 8,
      config.priceScaleFormat === 'stock',
      config.priceScaleFormat === 'full' ? 'cents' : false,
    );
  }
  const precision = config.priceFormatterPrecision ?? 2;
  return config.priceFormatterType === 'percent'
    ? `${price.toFixed(precision)}%`
    : String(Number(price.toFixed(precision)));
}

function getSeriesColor(config: ILightweightChartConfig, price: number) {
  if (config.seriesType === 'baseline') {
    return price >= (config.baselineOptions?.baseValue?.price ?? 0)
      ? (config.baselineOptions?.topLineColor ?? config.theme.lineColor)
      : (config.baselineOptions?.bottomLineColor ?? config.theme.lineColor);
  }
  if (config.seriesType === 'histogram') {
    return price >= (config.histogramOptions?.base ?? 0)
      ? (config.histogramOptions?.positiveColor ?? config.theme.lineColor)
      : (config.histogramOptions?.negativeColor ?? config.theme.lineColor);
  }
  return config.theme.lineColor;
}

function niceStep(value: number) {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  return (
    ([1, 2, 2.5, 5, 10].find((step) => step >= normalized) ?? 10) * magnitude
  );
}

function timeLabel(
  time: number,
  type: number,
  config: ILightweightChartConfig,
) {
  if (config.useTimeScaleTickMarkWithoutUnit && !config.timeZone) {
    return (
      formatChartTickMarkWithoutUnit(
        time as ILightweightChartTime,
        type,
        config.locale ?? 'en',
      ) ?? ''
    );
  }
  return (
    formatChartTickMarkInTimeZone({
      time: time as ILightweightChartTime,
      tickMarkType: type,
      timeZone:
        config.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: config.locale,
    }) ?? ''
  );
}

function buildPriceScale(config: ILightweightChartConfig, height: number) {
  const fontSize = config.fontSize ?? 12;
  const plotHeight = Math.max(
    0,
    height - (config.showTimeScale !== false ? fontSize + 16 : 0),
  );
  const data = config.data.filter(
    (point) => Number.isFinite(point.value) && Number.isFinite(point.time),
  );
  const secondary = config.secondaryLineData ?? [];
  const values = [
    ...data.map((point) => point.value),
    ...secondary.flatMap((point) =>
      'value' in point && Number.isFinite(point.value) ? [point.value] : [],
    ),
  ];
  const base =
    config.seriesType === 'baseline'
      ? (config.baselineOptions?.baseValue?.price ?? 0)
      : (config.histogramOptions?.base ?? 0);
  if (config.seriesType === 'histogram') values.push(base);
  if (config.referenceLine?.includeInAutoscale)
    values.push(config.referenceLine.price);
  let min = values.length ? Math.min(...values) : 0;
  let max = values.length ? Math.max(...values) : 1;
  if (min === max) {
    const padding = Math.abs(min) * 0.01 || 0.01;
    min -= padding;
    max += padding;
  }
  const margins = config.priceScaleMargins ?? { top: 0.2, bottom: 0.1 };
  const drawableHeight = Math.max(
    1,
    plotHeight * (1 - margins.top - margins.bottom),
  );
  const range = max - min;
  const valueAtY = (y: number) =>
    max - ((y - plotHeight * margins.top) / drawableHeight) * range;
  const yAtValue = (price: number) =>
    plotHeight * margins.top + ((max - price) / range) * drawableHeight;
  const precision =
    config.priceFormatterPrecision ??
    (config.priceFormatterType === 'percent' && !config.priceFormatter
      ? 2
      : undefined);
  let minimumStep = precision === undefined ? 0 : 10 ** -precision;
  if (config.priceFormatBase && config.priceFormatBase > 0)
    minimumStep = 1 / config.priceFormatBase;
  const step = Math.max(
    minimumStep,
    config.priceFormatterTickStep ?? 0,
    niceStep(range / Math.max(2, drawableHeight / (fontSize * 3))),
  );
  const ticks: number[] = [];
  for (
    let value = Math.ceil(valueAtY(plotHeight - fontSize) / step) * step;
    value <= valueAtY(fontSize);
    value += step
  ) {
    ticks.push(Number(value.toPrecision(12)));
    if (ticks.length > 100) break;
  }
  const tickLabels =
    config.priceTickFormatter?.(ticks) ??
    (config.priceScaleFormat === 'full'
      ? formatChartPriceFullTicks(ticks)
      : ticks.map((value) => formatNativeChartPrice(value, config)));
  return {
    fontSize,
    plotHeight,
    data,
    secondary,
    base,
    yAtValue,
    ticks,
    tickLabels,
  };
}

type IPriceScale = ReturnType<typeof buildPriceScale>;

function priceAxisInset(config: ILightweightChartConfig) {
  return config.compactPriceAxis ? 4 : 6;
}

function measurePriceAxis(
  config: ILightweightChartConfig,
  scale: IPriceScale,
  measureText: IMeasureText,
) {
  const { data, tickLabels } = scale;
  const inset = priceAxisInset(config);
  if (!config.showPriceScale) return 0;
  const labels = [...tickLabels];
  const last = data.at(-1);
  if (last && (!config.compactPriceAxis || config.showLastValue)) {
    labels.push(formatNativeChartPrice(last.value, config));
  }
  const ref = config.referenceLine;
  if (ref && (!config.compactPriceAxis || ref.axisLabelVisible)) {
    labels.push(formatNativeChartPrice(ref.price, config));
  }
  return Math.max(
    config.priceScaleMinimumWidth ?? 0,
    ...labels.map((text) => measureText(text, 'priceAxis') + 2 * inset),
  );
}

function buildSeriesGeometry(
  config: ILightweightChartConfig,
  scale: IPriceScale,
  plot: INativeChartScene['plot'],
) {
  const { data, secondary, yAtValue } = scale;
  const rightEdge = Math.max(
    plot.x,
    plot.x + plot.width - (config.timeScaleRightOffsetPixels ?? 0),
  );
  const histogramBarWidth =
    config.seriesType === 'histogram'
      ? Math.max(
          1,
          Math.min(
            config.histogramOptions?.maxBarWidth ?? 4,
            (Math.max(0, rightEdge - plot.x - 4) / Math.max(1, data.length)) *
              (config.histogramOptions?.barWidthRatio ?? 0.5),
          ),
        )
      : 0;
  const inset = Math.max(2, histogramBarWidth / 2);
  const firstX = plot.x + inset;
  const lastX = Math.max(plot.x, rightEdge - inset);
  // lightweight-charts uses logical spacing across the union of series times.
  const timeline = [
    ...new Set([
      ...data.map((p) => Number(p.time)),
      ...secondary.map((p) => Number(p.time)),
    ]),
  ].toSorted((a, b) => a - b);
  const indexByTime = new Map(timeline.map((time, index) => [time, index]));
  const xAtIndex = (index: number) =>
    timeline.length <= 1
      ? (firstX + lastX) / 2
      : firstX + (index / (timeline.length - 1)) * (lastX - firstX);
  const primaryByTime = new Map(data.map((p) => [Number(p.time), p.value]));
  const secondaryByTime = new Map(
    secondary.flatMap((point) =>
      'value' in point ? [[Number(point.time), point.value] as const] : [],
    ),
  );
  const hoverPoints = timeline.flatMap((time, index) => {
    const price = primaryByTime.get(time);
    const secondaryPrice = secondaryByTime.get(time);
    if (price === undefined && secondaryPrice === undefined) return [];
    const value = price ?? secondaryPrice ?? 0;
    return [
      {
        x: xAtIndex(index),
        y: yAtValue(value),
        time,
        price,
        secondaryPrice,
        priceLabel: formatNativeChartPrice(value, config),
        color:
          price === undefined
            ? (config.secondaryLineColor ?? config.theme.lineColor)
            : getSeriesColor(config, price),
      },
    ];
  });
  const points = data.map((point) => ({
    x: xAtIndex(indexByTime.get(Number(point.time)) ?? 0),
    y: yAtValue(point.value),
    time: Number(point.time),
    price: point.value,
  }));
  const lastPriced = hoverPoints[hoverPoints.length - 1];
  const pricedEndX =
    config.secondaryLineBlankSlots &&
    lastPriced &&
    timeline[timeline.length - 1] > lastPriced.time
      ? lastPriced.x
      : undefined;
  return {
    firstX,
    lastX,
    histogramBarWidth,
    indexByTime,
    xAtIndex,
    hoverPoints,
    points,
    pricedEndX,
  };
}

function buildChartLayout(
  config: ILightweightChartConfig,
  width: number,
  height: number,
  measureText: IMeasureText,
) {
  const scale = buildPriceScale(config, height);
  const axisWidth = measurePriceAxis(config, scale, measureText);
  const axisOnLeft = config.priceScalePosition === 'left';
  const plot = {
    x: axisOnLeft ? axisWidth : 0,
    y: 0,
    width: Math.max(0, width - axisWidth),
    height: scale.plotHeight,
  };
  return {
    ...scale,
    axisWidth,
    axisOnLeft,
    plot,
    ...buildSeriesGeometry(config, scale, plot),
  };
}

function createScenePainter() {
  const commands: INativeChartScene['commands'] = [];
  const customPaintStyles: INativeChartScene['customPaintStyles'] = {};
  const style = (
    id: string,
    color: string,
    strokeWidth?: number,
    dash?: [number, number],
    opacity = 1,
  ) => {
    customPaintStyles[id] = {
      color,
      opacity,
      ...(strokeWidth
        ? {
            drawStyle: 'stroke',
            strokeWidth,
            strokeCap: 'round',
            strokeJoin: 'round',
            dash,
          }
        : {}),
    };
    return id;
  };
  const line = (
    id: string,
    color: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    strokeWidth = 1,
    dash?: [number, number],
  ) =>
    commands.push({
      kind: 'line',
      paint: 'lineStroke',
      customPaintId: style(id, color, strokeWidth, dash),
      x1,
      x2,
      y1,
      y2,
    });
  return { commands, customPaintStyles, style, line };
}

type IChartDrawingContext = {
  config: ILightweightChartConfig;
  layout: ReturnType<typeof buildChartLayout>;
  painter: ReturnType<typeof createScenePainter>;
};

function getLinePoints(config: ILightweightChartConfig, source: IPoint[]) {
  if (config.lineType === 'curved') return sampleMonotoneCurve(source);
  return config.lineType === 'steps'
    ? source.flatMap((point, i) =>
        i ? [{ x: point.x, y: source[i - 1].y }, point] : [point],
      )
    : source;
}

function drawGrid(context: IChartDrawingContext) {
  const {
    config,
    layout: { ticks, plot, yAtValue },
    painter: { line },
  } = context;
  if (config.showHorzGridLines)
    ticks.forEach((price) =>
      line(
        'grid',
        config.horzLineColor ?? '#E5E5EA',
        plot.x,
        yAtValue(price),
        plot.x + plot.width,
        yAtValue(price),
        1,
        lineDash(config.horzLineStyle ?? 2),
      ),
    );
}

function getPriceZoneSplit(
  config: ILightweightChartConfig,
  yAtValue: (price: number) => number,
  plotHeight: number,
) {
  const zone = config.priceZone;
  if (!zone) return undefined;
  const rawY = yAtValue(zone.price);
  if (!Number.isFinite(rawY)) return undefined;
  return {
    splitY: Math.max(0, Math.min(plotHeight, rawY)),
    side: zone.side,
    color: zone.color,
  };
}

function getPriceZoneBands(
  zone: NonNullable<ReturnType<typeof getPriceZoneSplit>>,
  plotHeight: number,
) {
  return [
    { y: 0, height: zone.splitY, muted: zone.side === 'above' },
    {
      y: zone.splitY,
      height: plotHeight - zone.splitY,
      muted: zone.side === 'below',
    },
  ];
}

function tintColorWithAlpha(targetColor: string, sourceColor: string) {
  const base = colord(sourceColor);
  const tint = colord(targetColor);
  if (!base.isValid() || !tint.isValid()) return targetColor;
  return tint.alpha(base.alpha()).toRgbString();
}

function drawSeriesFill(context: IChartDrawingContext) {
  const {
    config,
    layout: { points, plotHeight, base, yAtValue, plot, lastX },
    painter: { commands, style },
  } = context;
  const zone = getPriceZoneSplit(config, yAtValue, plotHeight);
  const areaBottom =
    config.seriesType === 'baseline'
      ? Math.max(0, Math.min(plotHeight, yAtValue(base)))
      : plotHeight;
  const polygon = [
    { x: points[0].x, y: areaBottom },
    ...getLinePoints(config, points),
    { x: points[points.length - 1].x, y: areaBottom },
  ];
  if (config.seriesType === 'dotted-area') {
    commands.push({ kind: 'clipPolygon', points: polygon });
    const patternColor = config.patternColor ?? config.theme.lineColor;
    const top = Math.max(0, Math.min(...points.map((p) => p.y)));
    const dotSpacing = DOTTED_AREA_PATTERN_SPACING;
    const gradientSpans = resolveAreaFillXSpans(
      points,
      config.gradientAreaRanges,
    );
    if (config.gradientAreaRanges) {
      const fillSpans = (
        spans: [number, number][],
        topColor: string,
        tint?: string,
      ) => {
        if (!spans.length) return;
        const bottomColor = config.theme.bottomColor;
        spans.forEach(([start, end]) => {
          commands.push({
            kind: 'linearGradientRect',
            rect: {
              x: start,
              y: top,
              width: end - start,
              height: plotHeight - top,
            },
            colors: tint
              ? [
                  tintColorWithAlpha(tint, topColor),
                  tintColorWithAlpha(tint, bottomColor),
                ]
              : [topColor, bottomColor],
          });
        });
      };
      const dottedSpans = complementAreaFillXSpans(
        gradientSpans,
        points[0].x,
        lastX,
      );
      const fill = (tint?: string) => {
        fillSpans(gradientSpans, config.theme.topColor, tint);
        fillSpans(
          dottedSpans,
          config.dottedAreaGradientTopColor ?? config.theme.bottomColor,
          tint,
        );
      };
      if (zone) {
        // Clip the same full-height fade on either side so opacity stays
        // continuous as the protection line moves.
        for (const { y, height, muted } of getPriceZoneBands(
          zone,
          plotHeight,
        )) {
          if (height > 0 && y + height > top) {
            commands.push({ kind: 'clip', rect: { ...plot, y, height } });
            fill(muted ? zone.color : undefined);
            commands.push({ kind: 'restore' });
          }
        }
      } else {
        fill();
      }
    }
    // Dots fade from the top of the area down: one paint per row, registered
    // once and shared by every column.
    const rows: { y: number; paintId: string }[] = [];
    for (
      let y = Math.floor(top / dotSpacing) * dotSpacing + dotSpacing / 2;
      y <= plotHeight + dotSpacing;
      y += dotSpacing
    ) {
      const inZone =
        zone && (zone.side === 'above' ? y < zone.splitY : y > zone.splitY);
      const paintId = `pattern-${Math.round(y)}`;
      style(
        paintId,
        inZone ? zone.color : patternColor,
        undefined,
        undefined,
        getDottedAreaPatternOpacity(y, top, plotHeight),
      );
      rows.push({ y, paintId });
    }
    for (
      let x =
        Math.floor(points[0].x / dotSpacing) * dotSpacing + dotSpacing / 2;
      x <= lastX + dotSpacing;
      x += dotSpacing
    ) {
      if (!isXInAreaFillSpans(x, gradientSpans)) {
        rows.forEach(({ y, paintId }) => {
          commands.push({
            kind: 'circle',
            paint: 'line',
            customPaintId: paintId,
            cx: x,
            cy: y,
            radius: DOTTED_AREA_PATTERN_RADIUS,
          });
        });
      }
    }
    commands.push({ kind: 'restore' });
  } else if (config.seriesType !== 'histogram') {
    commands.push({ kind: 'clipPolygon', points: polygon });
    if (config.seriesType === 'baseline') {
      const baseline = Math.max(0, Math.min(plotHeight, yAtValue(base)));
      commands.push({
        kind: 'linearGradientRect',
        rect: { ...plot, height: baseline },
        colors: [
          config.baselineOptions?.topFillColor1 ?? config.theme.topColor,
          config.baselineOptions?.topFillColor2 ?? config.theme.bottomColor,
        ],
      });
      commands.push({
        kind: 'linearGradientRect',
        rect: { ...plot, y: baseline, height: plotHeight - baseline },
        colors: [
          config.baselineOptions?.bottomFillColor1 ?? config.theme.bottomColor,
          config.baselineOptions?.bottomFillColor2 ?? config.theme.topColor,
        ],
      });
    } else
      commands.push({
        kind: 'linearGradientRect',
        rect: plot,
        colors: [config.theme.topColor, config.theme.bottomColor],
      });
    commands.push({ kind: 'restore' });
  }
}

function drawPrimarySeries(context: IChartDrawingContext) {
  const {
    config,
    layout: {
      points,
      histogramBarWidth: barWidth,
      base,
      yAtValue,
      plotHeight,
      plot,
    },
    painter: { commands, style },
  } = context;
  if (config.seriesType === 'histogram') {
    const options = config.histogramOptions;
    points.forEach((point) => {
      if (point.price === base) return;
      const color =
        point.price >= base
          ? (options?.positiveColor ?? config.theme.lineColor)
          : (options?.negativeColor ?? config.theme.lineColor);
      const top = Math.min(point.y, yAtValue(base));
      const height = Math.abs(point.y - yAtValue(base));
      const radius = Math.min(
        Math.max(0, options?.borderRadius ?? 0),
        barWidth / 2,
        height,
      );
      const customPaintId = style(
        point.price >= base ? 'positive' : 'negative',
        color,
      );
      if (radius > 0) {
        // Clip the extra radius at the baseline so only the value end is round.
        commands.push({
          kind: 'clip',
          rect: { x: point.x - barWidth / 2, y: top, width: barWidth, height },
        });
        commands.push({
          kind: 'roundRect',
          paint: 'line',
          customPaintId,
          x: point.x - barWidth / 2,
          y: point.price < base ? top - radius : top,
          width: barWidth,
          height: height + radius,
          radius,
        });
        commands.push({ kind: 'restore' });
        return;
      }
      commands.push({
        kind: 'rect',
        paint: 'line',
        customPaintId,
        x: point.x - barWidth / 2,
        y: top,
        width: barWidth,
        height,
      });
    });
  } else if (config.seriesType === 'baseline') {
    const baselineY = Math.max(0, Math.min(plotHeight, yAtValue(base)));
    for (const [id, color, y, h] of [
      [
        'positive',
        config.baselineOptions?.topLineColor ?? config.theme.lineColor,
        0,
        baselineY,
      ],
      [
        'negative',
        config.baselineOptions?.bottomLineColor ?? config.theme.lineColor,
        baselineY,
        plotHeight - baselineY,
      ],
    ] as const) {
      commands.push({ kind: 'clip', rect: { ...plot, y, height: h } });
      commands.push({
        kind: 'polyline',
        paint: 'lineStroke',
        customPaintId: style(id, color, config.lineWidth),
        points: getLinePoints(config, points),
      });
      commands.push({ kind: 'restore' });
    }
  } else {
    const zone = getPriceZoneSplit(config, yAtValue, plotHeight);
    const linePoints = getLinePoints(config, points);
    if (zone && config.seriesType === 'dotted-area') {
      const zoneColor = tintColorWithAlpha(zone.color, config.theme.lineColor);
      for (const { y, height, muted } of getPriceZoneBands(zone, plotHeight)) {
        if (height > 0) {
          commands.push({ kind: 'clip', rect: { ...plot, y, height } });
          commands.push({
            kind: 'polyline',
            paint: 'lineStroke',
            customPaintId: style(
              muted ? 'primaryZone' : 'primary',
              muted ? zoneColor : config.theme.lineColor,
              config.lineWidth,
            ),
            points: linePoints,
          });
          commands.push({ kind: 'restore' });
        }
      }
    } else {
      commands.push({
        kind: 'polyline',
        paint: 'lineStroke',
        customPaintId: style(
          'primary',
          config.theme.lineColor,
          config.lineWidth,
        ),
        points: linePoints,
      });
    }
  }
}

function buildSecondarySegments({ config, layout }: IChartDrawingContext) {
  const { secondary, indexByTime, xAtIndex, yAtValue } = layout;
  const secondarySegments: IPoint[][] = [];
  let segment: IPoint[] = [];
  secondary.forEach((point) => {
    const index = indexByTime.get(Number(point.time));
    if (!('value' in point) || index === undefined) {
      if (segment.length) secondarySegments.push(segment);
      segment = [];
      return;
    }
    segment.push({ x: xAtIndex(index), y: yAtValue(point.value) });
  });
  if (segment.length) secondarySegments.push(segment);
  // Curved like the primary line so the two coincide. The samples keep every
  // data point, so the scrub cut at a point still ends on the curve.
  return config.lineType === 'curved'
    ? secondarySegments.map((part) => sampleMonotoneCurve(part))
    : secondarySegments;
}

function drawSecondarySeries(
  context: IChartDrawingContext,
  secondarySegments: IPoint[][],
) {
  const {
    config,
    layout: { plot, plotHeight, yAtValue },
    painter: { commands, style },
  } = context;
  const lineColor = config.secondaryLineColor ?? config.theme.lineColor;
  const lineWidth = config.secondaryLineWidth ?? 2;
  const zone =
    config.seriesType === 'dotted-area'
      ? getPriceZoneSplit(config, yAtValue, plotHeight)
      : undefined;
  if (secondarySegments.length) {
    style('secondary', lineColor, lineWidth);
    if (zone) {
      style(
        'secondaryZone',
        tintColorWithAlpha(zone.color, lineColor),
        lineWidth,
      );
    }
  }
  secondarySegments.forEach((part) => {
    if (part.length > 1) {
      if (zone) {
        const bands = [
          [
            zone.side === 'above' ? 'secondaryZone' : 'secondary',
            0,
            zone.splitY,
          ],
          [
            zone.side === 'above' ? 'secondary' : 'secondaryZone',
            zone.splitY,
            plotHeight - zone.splitY,
          ],
        ] as const;
        for (const [paintId, y, h] of bands) {
          if (h > 0) {
            commands.push({ kind: 'clip', rect: { ...plot, y, height: h } });
            commands.push({
              kind: 'polyline',
              paint: 'lineStroke',
              customPaintId: paintId,
              points: part,
            });
            commands.push({ kind: 'restore' });
          }
        }
      } else {
        commands.push({
          kind: 'polyline',
          paint: 'lineStroke',
          customPaintId: 'secondary',
          points: part,
        });
      }
    } else {
      const inZone =
        zone &&
        (zone.side === 'above'
          ? part[0].y < zone.splitY
          : part[0].y > zone.splitY);
      commands.push({
        kind: 'circle',
        paint: 'line',
        customPaintId: style(
          inZone ? 'secondaryPointZone' : 'secondaryPoint',
          inZone ? zone.color : lineColor,
        ),
        cx: part[0].x,
        cy: part[0].y,
        radius: lineWidth / 2,
      });
    }
  });
}

function drawLastPointMarker(context: IChartDrawingContext) {
  const {
    config,
    layout: { points },
    painter: { commands, style },
  } = context;
  const lastPoint = points[points.length - 1];
  if (
    config.showLastPointMarker !== false &&
    config.seriesType === 'dotted-area'
  )
    commands.push({
      kind: 'circle',
      paint: 'line',
      customPaintId: style('lastPoint', config.theme.lineColor),
      cx: lastPoint.x,
      cy: lastPoint.y,
      radius: 5.5,
    });
}

function drawPriceLines(context: IChartDrawingContext) {
  const {
    config,
    layout: { plot, yAtValue, points },
    painter: { line },
  } = context;
  const lastPoint = points[points.length - 1];
  if (config.referenceLine)
    line(
      'referenceLine',
      config.referenceLine.color,
      plot.x,
      yAtValue(config.referenceLine.price),
      plot.x + plot.width,
      yAtValue(config.referenceLine.price),
      config.referenceLine.lineWidth ?? 1,
      lineDash(
        {
          solid: 0,
          dotted: 1,
          dashed: 2,
          'large-dashed': 3,
          'sparse-dotted': 4,
        }[config.referenceLine.lineStyle ?? 'solid'],
      ),
    );
  if (config.showLastValue && config.showLastValuePriceLine !== false)
    line(
      'lastValueLine',
      config.lastValueLabelColor ?? getSeriesColor(config, lastPoint.price),
      plot.x,
      lastPoint.y,
      plot.x + plot.width,
      lastPoint.y,
      1,
      lineDash(2),
    );
}

function drawPlot(context: IChartDrawingContext) {
  const { layout, painter } = context;
  drawGrid(context);
  painter.commands.push({ kind: 'clip', rect: layout.plot });
  drawSeriesFill(context);
  drawPrimarySeries(context);
  const secondarySegments = buildSecondarySegments(context);
  drawSecondarySeries(context, secondarySegments);
  drawLastPointMarker(context);
  drawPriceLines(context);
  painter.commands.push({ kind: 'restore' });
  return secondarySegments;
}

function getPriceAxisLabels(context: IChartDrawingContext) {
  const {
    config,
    layout: { fontSize, plotHeight, yAtValue, points },
  } = context;
  const lastPoint = points[points.length - 1];
  const labelHeight = fontSize + 6;
  const clampLabelY = (value: number) =>
    Math.min(
      plotHeight - labelHeight / 2,
      Math.max(labelHeight / 2, yAtValue(value)),
    );
  let lastLabelY = clampLabelY(lastPoint.price);
  let referenceLabelY = config.referenceLine
    ? clampLabelY(config.referenceLine.price)
    : undefined;
  if (
    config.showLastValue &&
    config.referenceLine?.axisLabelVisible &&
    referenceLabelY !== undefined &&
    Math.abs(lastLabelY - referenceLabelY) < labelHeight
  ) {
    const center = Math.max(
      labelHeight,
      Math.min(plotHeight - labelHeight, (lastLabelY + referenceLabelY) / 2),
    );
    const lastIsAbove = lastLabelY < referenceLabelY;
    lastLabelY = center + ((lastIsAbove ? -1 : 1) * labelHeight) / 2;
    referenceLabelY = center + ((lastIsAbove ? 1 : -1) * labelHeight) / 2;
  }
  return { labelHeight, clampLabelY, lastLabelY, referenceLabelY };
}

type IPriceAxisLabels = ReturnType<typeof getPriceAxisLabels>;

function drawPriceTicks(
  context: IChartDrawingContext,
  labels: IPriceAxisLabels,
  measureText: IMeasureText,
) {
  const {
    config,
    layout: {
      ticks,
      tickLabels,
      fontSize,
      plotHeight,
      yAtValue,
      axisOnLeft,
      axisWidth,
      plot,
    },
    painter: { commands },
  } = context;
  const { labelHeight, lastLabelY, referenceLabelY } = labels;
  const axisX = (axisOnLeft ? 0 : plot.x + plot.width) + priceAxisInset(config);
  ticks.forEach((price, i) => {
    const y = yAtValue(price);
    if (
      config.priceScaleEntireTextOnly &&
      (y < fontSize || y > plotHeight - fontSize / 2)
    )
      return;
    if (
      (config.showLastValue && Math.abs(y - lastLabelY) < labelHeight) ||
      (config.referenceLine?.axisLabelVisible &&
        referenceLabelY !== undefined &&
        Math.abs(y - referenceLabelY) < labelHeight)
    )
      return;
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'axis',
      font: 'priceAxis',
      text: tickLabels[i],
      x:
        config.priceScaleLabelAlign === 'right'
          ? (axisOnLeft ? axisWidth : plot.x + plot.width + axisWidth) -
            2 -
            measureText(tickLabels[i], 'priceAxis')
          : axisX,
      y: y + fontSize * 0.35,
    });
  });
}

function createPriceAxisLabelPainter(
  context: IChartDrawingContext,
  labelHeight: number,
  measureText: IMeasureText,
) {
  const {
    config,
    layout: { axisOnLeft, axisWidth, plot, fontSize },
    painter: { commands, style },
  } = context;
  const axisX = (axisOnLeft ? 0 : plot.x + plot.width) + priceAxisInset(config);
  const axisLabel = (
    id: string,
    price: number,
    color: string,
    textColor: string,
    y: number,
  ) => {
    const text = formatNativeChartPrice(price, config);
    commands.push({
      kind: 'rect',
      paint: 'line',
      customPaintId: style(id, color),
      x: axisOnLeft ? 0 : plot.x + plot.width,
      y: y - labelHeight / 2,
      width: config.compactPriceAxis
        ? measureText(text, 'priceAxis') + 2 * priceAxisInset(config)
        : axisWidth,
      height: labelHeight,
    });
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: style(`${id}.text`, textColor),
      font: 'priceAxis',
      text,
      x: axisX,
      y: y + fontSize * 0.35,
    });
  };
  return axisLabel;
}

function drawReferenceTitle(
  context: IChartDrawingContext,
  labels: IPriceAxisLabels,
  measureText: IMeasureText,
) {
  const {
    config,
    layout: { axisOnLeft, plot, fontSize },
    painter: { commands },
  } = context;
  const { labelHeight, clampLabelY, referenceLabelY } = labels;
  const ref = config.referenceLine;
  if (ref?.title) {
    const textWidth = measureText(ref.title, 'referenceLineLabel');
    // Share the axis badge's center so the tag and price read as one pill.
    const y = (referenceLabelY ?? clampLabelY(ref.price)) - labelHeight / 2;
    const x = axisOnLeft ? plot.x : plot.x + plot.width - textWidth - 8;
    commands.push({
      kind: 'rect',
      paint: 'line',
      customPaintId: 'referenceLabel',
      x,
      y,
      width: textWidth + 8,
      height: labelHeight,
    });
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'referenceLabel.text',
      font: 'referenceLineLabel',
      text: ref.title,
      x: x + 4,
      y: y + fontSize + 2,
    });
  }
}

function drawPriceAxis(
  context: IChartDrawingContext,
  measureText: IMeasureText,
) {
  const {
    config,
    layout: { points },
  } = context;
  if (!config.showPriceScale) return;
  const labels = getPriceAxisLabels(context);
  drawPriceTicks(context, labels, measureText);
  const axisLabel = createPriceAxisLabelPainter(
    context,
    labels.labelHeight,
    measureText,
  );
  const ref = config.referenceLine;
  if (ref?.axisLabelVisible) {
    axisLabel(
      'referenceLabel',
      ref.price,
      ref.axisLabelColor ?? ref.color,
      ref.axisLabelTextColor ?? '#fff',
      labels.referenceLabelY ?? labels.clampLabelY(ref.price),
    );
    drawReferenceTitle(context, labels, measureText);
  }
  const lastPoint = points[points.length - 1];
  if (config.showLastValue)
    axisLabel(
      'lastLabel',
      lastPoint.price,
      config.lastValueLabelColor ?? getSeriesColor(config, lastPoint.price),
      '#fff',
      labels.lastLabelY,
    );
}

function buildTimeLabels(context: IChartDrawingContext) {
  const {
    config,
    layout: { points: seriesPoints, secondary, indexByTime, xAtIndex },
  } = context;
  // With `secondaryLineBlankSlots`, the overlay carries times the series has
  // no value for yet (a window that is still filling in). They are on the
  // time scale, so they are labelled like any other slot. Other overlays'
  // gaps are not time slots of their own and stay unlabelled.
  const seriesTimes = new Set(seriesPoints.map((point) => point.time));
  const blankSlots = (config.secondaryLineBlankSlots ? secondary : []).flatMap(
    (point) => {
      const time = Number(point.time);
      const index = indexByTime.get(time);
      return 'value' in point || seriesTimes.has(time) || index === undefined
        ? []
        : [{ time, x: xAtIndex(index), isBlankSlot: true }];
    },
  );
  const points = blankSlots.length
    ? [...seriesPoints, ...blankSlots].toSorted((a, b) => a.time - b.time)
    : seriesPoints;
  // Resolve the default once, only when labels actually use the timezone.
  const timeScaleConfig =
    config.timeZone !== undefined || config.useTimeScaleTickMarkWithoutUnit
      ? config
      : {
          ...config,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        };
  const candidates = points.map((point, index) => {
    const previous = points[index - 1];
    const year = timeLabel(point.time, 0, timeScaleConfig);
    const month = timeLabel(point.time, 1, timeScaleConfig);
    const day = timeLabel(point.time, 2, timeScaleConfig);
    let type = 3;
    if (previous && year !== timeLabel(previous.time, 0, timeScaleConfig))
      type = 0;
    else if (previous && month !== timeLabel(previous.time, 1, timeScaleConfig))
      type = 1;
    else if (!previous || day !== timeLabel(previous.time, 2, timeScaleConfig))
      type = 2;
    // Blank slots have no trade to mark, so the ones on the hour, then the
    // half hour, are labelled ahead of the rest and the axis reads as a clock.
    let clockMarkBonus = 0;
    if ('isBlankSlot' in point && type === 3) {
      if (point.time % 3600 === 0) clockMarkBonus = 0.5;
      else if (point.time % 1800 === 0) clockMarkBonus = 0.25;
    }
    return {
      ...point,
      text: timeLabel(point.time, type, timeScaleConfig),
      priority: 4 - type + clockMarkBonus,
    };
  });
  return candidates;
}

function drawTimeAxis(
  context: IChartDrawingContext,
  measureText: IMeasureText,
) {
  const {
    config,
    layout: { plot, plotHeight, fontSize },
    painter: { commands },
  } = context;
  if (config.showTimeScale === false) return;
  const candidates = buildTimeLabels(context);
  const positioned = candidates.map((point) => {
    const textWidth = measureText(point.text, 'axis');
    return {
      ...point,
      textWidth,
      left: Math.max(
        plot.x,
        Math.min(plot.x + plot.width - textWidth, point.x - textWidth / 2),
      ),
    };
  });
  const chosen: typeof positioned = [];
  for (const candidate of positioned.toSorted(
    (a, b) => b.priority - a.priority || a.x - b.x,
  )) {
    if (
      chosen.every(
        (p) =>
          candidate.left >= p.left + p.textWidth + 20 ||
          p.left >= candidate.left + candidate.textWidth + 20,
      )
    )
      chosen.push(candidate);
  }
  chosen.forEach((point) => {
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'axis',
      font: 'axis',
      text: point.text,
      x: point.left,
      y: plotHeight + fontSize + 7,
    });
  });
}

const ZONE_LABEL_GAP = 6;

// Measure once in the scene builder. Scrubbing only positions the prepared rows.
function getZoneLabelRows(
  text: string,
  left: number,
  right: number,
  measure: IMeasureText,
) {
  const rows: { text: string; x: number }[] = [];
  const minX = left + ZONE_LABEL_GAP;
  const fit = (value: string) => ({
    text: value,
    x: right - ZONE_LABEL_GAP - measure(value, 'tradingLineLabel'),
  });
  const single = fit(text);
  if (single.x >= minX) {
    return [single];
  }
  const spaced = text.includes(' ');
  let row = fit('');
  for (const part of spaced ? text.split(' ') : Array.from(text)) {
    const next = fit(
      row.text && spaced ? `${row.text} ${part}` : row.text + part,
    );
    if (next.x >= minX) {
      row = next;
    } else {
      rows.push(row);
      row = fit(part);
      if (row.x < minX) return [];
    }
  }
  rows.push(row);
  return rows;
}

export function buildNativeChartScene({
  config,
  width,
  height,
  measureText,
}: {
  config: ILightweightChartConfig;
  width: number;
  height: number;
  measureText: IMeasureText;
}): INativeChartScene {
  const layout = buildChartLayout(config, width, height, measureText);
  const painter = createScenePainter();
  painter.style('axis', config.theme.textSubduedColor);
  const {
    plot,
    points,
    hoverPoints,
    axisWidth,
    fontSize,
    axisOnLeft,
    pricedEndX,
  } = layout;
  const scene: INativeChartScene = {
    commands: painter.commands,
    customPaintStyles: painter.customPaintStyles,
    plot,
    points,
    hoverPoints,
    pricedEndX,
    axisWidth,
    fontSize,
    axisOnLeft,
    secondarySegments: [],
    crosshairColor: '',
    showCrosshairPrice: false,
  };
  if (width <= 0 || height <= 0 || !points.length) return scene;
  const context = { config, layout, painter };
  scene.secondarySegments = drawPlot(context);
  drawPriceAxis(context, measureText);
  drawTimeAxis(context, measureText);
  const ref = config.referenceLine;
  if (ref?.inlineLabel) {
    const label = ref.inlineLabel;
    const placement = getReferenceLabelLayout(
      points,
      plot,
      layout.yAtValue(ref.price),
      label.text,
      (text) => measureText(text, 'tradingLineLabel'),
    );
    if (placement) {
      painter.commands.push({
        kind: 'roundRect',
        paint: 'line',
        customPaintId: painter.style('inlineLabel', label.backgroundColor),
        ...placement.box,
      });
      const customPaintId = painter.style('inlineLabelText', label.color);
      placement.rows.forEach(({ text, x, y }) => {
        painter.commands.push({
          kind: 'text',
          paint: 'axisText',
          customPaintId,
          font: 'tradingLineLabel',
          text,
          x,
          y: y + 4,
        });
      });
    }
  }
  scene.lastPoint = points[points.length - 1];
  const zone =
    config.seriesType === 'dotted-area'
      ? getPriceZoneSplit(config, layout.yAtValue, layout.plotHeight)
      : undefined;
  if (zone) {
    const hoverZone = config.referenceLine?.hoverZone;
    const refY =
      config.referenceLine && hoverZone
        ? layout.yAtValue(config.referenceLine.price)
        : undefined;
    scene.priceZone = {
      ...zone,
      hoverZone:
        hoverZone && refY !== undefined && Number.isFinite(refY)
          ? {
              lineY: Math.round(refY),
              color: config.referenceLine?.color ?? zone.color,
              labelColor: hoverZone.labelColor,
              rows: getZoneLabelRows(
                hoverZone.label,
                plot.x,
                Math.min(plot.x + plot.width, scene.lastPoint?.x ?? plot.x),
                measureText,
              ),
            }
          : undefined,
    };
  }
  scene.crosshairColor =
    config.crosshairVertLineColor ?? 'rgba(150, 150, 150, 0.4)';
  scene.crosshairDash = lineDash(config.crosshairVertLineStyle);
  scene.showCrosshairPrice =
    !config.hideCrosshairPriceLabel && !!config.showPriceScale;
  return scene;
}

// Declared before the worklets that call it: the Reanimated plugin turns each
// worklet into a value that captures its closure where it is defined, so a
// helper declared later is undefined on the UI thread.
// Blank time slots past the last point (a window still filling in) carry no
// price. A finger over them reads the last point, so the guide stays on it
// rather than following the finger into time that has not happened yet. Charts
// without such slots keep the finger's x.
function clampToPricedEnd(scene: INativeChartScene, x: number) {
  'worklet';
  return scene.pricedEndX === undefined ? x : Math.min(x, scene.pricedEndX);
}

export function getNativeChartHover(
  scene: INativeChartScene,
  x: number,
  y: number,
): Parameters<NonNullable<ILightweightChartProps['onHover']>>[0] {
  'worklet';
  if (
    !scene.points.length ||
    x < scene.plot.x ||
    x > scene.plot.x + scene.plot.width ||
    y < 0 ||
    y > scene.plot.height
  )
    return {};
  let lower = 0;
  let upper = scene.hoverPoints.length - 1;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    if (scene.hoverPoints[middle].x < x) lower = middle + 1;
    else upper = middle;
  }
  const next = scene.hoverPoints[lower];
  const previous = scene.hoverPoints[Math.max(0, lower - 1)];
  const point =
    Math.abs(x - previous.x) <= Math.abs(next.x - x) ? previous : next;
  return {
    time: point.time,
    price: point.price,
    secondaryPrice: point.secondaryPrice,
    x: clampToPricedEnd(scene, x) - scene.plot.x,
    y,
  };
}

type ICrosshairOverlay = Pick<
  INativeChartScene,
  'commands' | 'customPaintStyles'
>;
type IHoverPoint = INativeChartScene['hoverPoints'][number];

function buildCrosshairStyles(
  scene: INativeChartScene,
  point?: IHoverPoint,
  scrub?: ILightweightChartConfig['nativeScrubOptions'],
) {
  'worklet';
  const inPriceZone =
    scene.priceZone &&
    point &&
    (scene.priceZone.side === 'above'
      ? point.y < scene.priceZone.splitY
      : point.y > scene.priceZone.splitY);
  let hoverDotColor = point?.color ?? '#33C641';
  if (inPriceZone && scene.priceZone) {
    hoverDotColor = scene.priceZone.color;
  } else if (scrub && point?.secondaryPrice !== undefined) {
    hoverDotColor = scene.customPaintStyles.secondary?.color ?? hoverDotColor;
  }
  const customPaintStyles: INativeChartScene['customPaintStyles'] = {
    ...scene.customPaintStyles,
    crosshair: {
      color: scene.crosshairColor,
      opacity: 1,
      drawStyle: 'stroke',
      strokeWidth: 1,
      dash: scene.crosshairDash,
    },
    hoverDot: {
      color: hoverDotColor,
      opacity: 1,
    },
    hoverBackground: { color: '#4C525E', opacity: 1 },
    hoverText: { color: '#FFFFFF', opacity: 1 },
  };
  return customPaintStyles;
}

function drawCrosshairPlot(
  scene: INativeChartScene,
  point: IHoverPoint,
  commands: INativeChartScene['commands'],
  crosshairX: number,
  scrub?: ILightweightChartConfig['nativeScrubOptions'],
  hideHoverDot?: boolean,
) {
  'worklet';
  commands.push({ kind: 'clip', rect: scene.plot });
  const crosshairLine: INativeChartScene['commands'][number] = {
    kind: 'line',
    paint: 'crosshairLine',
    customPaintId: 'crosshair',
    x1: crosshairX,
    x2: crosshairX,
    y1: 0,
    y2: scene.plot.height,
  };
  if (
    hideHoverDot &&
    Math.abs(crosshairX - point.x) < PULSE_CROSSHAIR_GAP_RADIUS
  ) {
    const top = Math.max(
      0,
      Math.min(scene.plot.height, point.y - PULSE_CROSSHAIR_GAP_RADIUS),
    );
    const bottom = Math.max(
      0,
      Math.min(scene.plot.height, point.y + PULSE_CROSSHAIR_GAP_RADIUS),
    );
    // Clip only the crosshair, retaining the dash phase and the underlying chart.
    for (const [y, height] of [
      [0, top],
      [bottom, scene.plot.height - bottom],
    ]) {
      if (height > 0) {
        commands.push(
          { kind: 'clip', rect: { ...scene.plot, y, height } },
          crosshairLine,
          { kind: 'restore' },
        );
      }
    }
  } else {
    commands.push(crosshairLine);
  }
  if (scrub) {
    // Stock charts keep the dimmed full line and cut only the solid overlay.
    const zone = scene.priceZone;
    for (const segment of scene.secondarySegments) {
      const points = segment.filter((p) => p.x <= point.x);
      if (points.length > 1) {
        if (zone) {
          const bands = [
            [
              zone.side === 'above' ? 'secondaryZone' : 'secondary',
              0,
              zone.splitY,
            ],
            [
              zone.side === 'above' ? 'secondary' : 'secondaryZone',
              zone.splitY,
              scene.plot.height - zone.splitY,
            ],
          ] as const;
          for (const [paintId, bandY, bandH] of bands) {
            if (bandH > 0) {
              commands.push({
                kind: 'clip',
                rect: { ...scene.plot, y: bandY, height: bandH },
              });
              commands.push({
                kind: 'polyline',
                paint: 'lineStroke',
                customPaintId: paintId,
                points,
              });
              commands.push({ kind: 'restore' });
            }
          }
        } else {
          commands.push({
            kind: 'polyline',
            paint: 'lineStroke',
            customPaintId: 'secondary',
            points,
          });
        }
      }
    }
  }
  if (!hideHoverDot) {
    commands.push({
      kind: 'circle',
      paint: 'line',
      customPaintId: 'hoverText',
      cx: point.x,
      cy: point.y,
      radius: 5,
    });
    commands.push({
      kind: 'circle',
      paint: 'line',
      customPaintId: 'hoverDot',
      cx: point.x,
      cy: point.y,
      radius: 3.5,
    });
  }
  commands.push({ kind: 'restore' });
}

function drawCrosshairPrice(
  scene: INativeChartScene,
  point: IHoverPoint,
  commands: INativeChartScene['commands'],
) {
  'worklet';
  const h = scene.fontSize + 6;
  if (scene.showCrosshairPrice) {
    const axisX = scene.axisOnLeft ? 0 : scene.plot.x + scene.plot.width;
    const axisWidth = scene.axisWidth;
    const top = Math.max(0, Math.min(scene.plot.height - h, point.y - h / 2));
    commands.push({
      kind: 'rect',
      paint: 'line',
      customPaintId: 'hoverBackground',
      x: axisX,
      y: top,
      width: axisWidth,
      height: h,
    });
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'hoverText',
      font: 'priceAxis',
      text: point.priceLabel,
      x: axisX + 6,
      y: top + scene.fontSize + 2,
    });
  }
}

// The scrub card: its usual width, the gap to its text and to the plot edges.
const SCRUB_TOOLTIP_WIDTH = 120;
const SCRUB_TOOLTIP_PADDING = 8;
const SCRUB_TOOLTIP_INSET = 8;
const SCRUB_TOOLTIP_ELLIPSIS = '…';

/**
 * Measures each session row in the tooltip's font so the card can widen for
 * a long translation (some locales spell "Trading halt" in 25+ letters). A row
 * wider than the widest card the plot allows is cut to end in an ellipsis.
 * Runs on the JS thread; the worklet only reads the result.
 */
export function fitNativeScrubSessionLabels(
  scrub: ILightweightChartConfig['nativeScrubOptions'],
  measure: (text: string) => number,
  plotWidth: number,
  measurePrice?: (text: string) => number,
): ILightweightChartConfig['nativeScrubOptions'] {
  if (!scrub) return scrub;
  const maxTextWidth =
    plotWidth - 2 * SCRUB_TOOLTIP_INSET - 2 * SCRUB_TOOLTIP_PADDING;
  const fitted = new Map<string, { text: string; width: number }>();
  const fit = (session: string) => {
    const cached = fitted.get(session);
    if (cached) return cached;
    let text = session;
    let width = measure(text);
    if (width > maxTextWidth) {
      const characters = Array.from(session);
      do {
        characters.pop();
        text = `${characters.join('').trimEnd()}${SCRUB_TOOLTIP_ELLIPSIS}`;
        width = measure(text);
      } while (characters.length > 0 && width > maxTextWidth);
    }
    const result = { text, width };
    fitted.set(session, result);
    return result;
  };
  return {
    ...scrub,
    labels: Object.fromEntries(
      Object.entries(scrub.labels).map(([time, label]) => {
        const priceWidth =
          label.price && measurePrice ? measurePrice(label.price) : undefined;
        if (!label.session) {
          return [
            time,
            priceWidth !== undefined ? { ...label, priceWidth } : label,
          ];
        }
        const { text, width } = fit(label.session);
        return [
          time,
          {
            ...label,
            session: text,
            sessionWidth: width,
            ...(priceWidth !== undefined ? { priceWidth } : {}),
          },
        ];
      }),
    ),
  };
}

function drawScrubHoverZone(
  scene: INativeChartScene,
  y: number,
  overlay: ICrosshairOverlay,
): { top: number; bottom: number } | undefined {
  'worklet';
  const hz = scene.priceZone?.hoverZone;
  if (!hz || !scene.lastPoint) return undefined;
  const above = scene.priceZone?.side === 'above';
  const line = hz.lineY;
  if (line <= 0 || line >= scene.plot.height) return undefined;
  if (above ? y >= line : y <= line) return undefined;
  const right = Math.min(scene.plot.x + scene.plot.width, scene.lastPoint.x);
  const width = right - scene.plot.x;
  if (width <= 0) return undefined;
  const zoneHeight = above ? line : scene.plot.height - line;
  const rowHeight = 14;
  const labelHeight = rowHeight * hz.rows.length;
  const labelTop = above
    ? line - ZONE_LABEL_GAP - labelHeight
    : line + ZONE_LABEL_GAP;
  overlay.customPaintStyles.hoverZoneFill = { color: hz.color, opacity: 0.08 };
  overlay.customPaintStyles.hoverZoneLabel = {
    color: hz.labelColor,
    opacity: 1,
  };
  overlay.commands.push({
    kind: 'rect',
    paint: 'line',
    customPaintId: 'hoverZoneFill',
    x: scene.plot.x,
    y: above ? 0 : line,
    width,
    height: zoneHeight,
  });
  if (
    !hz.rows.length ||
    labelTop < 0 ||
    labelTop + labelHeight > scene.plot.height
  ) {
    return undefined;
  }
  hz.rows.forEach(({ text, x }, index) => {
    overlay.commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'hoverZoneLabel',
      font: 'tradingLineLabel',
      text,
      x,
      y: labelTop + (index + 1) * rowHeight - 2,
    });
  });
  return { top: labelTop, bottom: labelTop + labelHeight };
}

function drawScrubTooltip(
  scene: INativeChartScene,
  point: IHoverPoint,
  x: number,
  y: number,
  overlay: ICrosshairOverlay,
  scrub?: ILightweightChartConfig['nativeScrubOptions'],
  zoneLabel?: { top: number; bottom: number },
) {
  'worklet';
  const { commands, customPaintStyles } = overlay;
  const label = scrub?.labels[point.time];
  if (scrub && scrub.showTooltip !== false && label) {
    // Wider for a long session row or reciprocal rate, never wider than the plot allows.
    const width = Math.min(
      Math.max(
        SCRUB_TOOLTIP_WIDTH,
        (label.sessionWidth ?? 0) + 2 * SCRUB_TOOLTIP_PADDING,
        (label.priceWidth ?? 0) + 2 * SCRUB_TOOLTIP_PADDING,
      ),
      Math.max(SCRUB_TOOLTIP_WIDTH, scene.plot.width - 2 * SCRUB_TOOLTIP_INSET),
    );
    const sessionRowHeight = label.session ? 16 : 0;
    let height = 30;
    if (label.price !== undefined) height = scrub.largePrice ? 52 : 48;
    height += sessionRowHeight;
    const left = Math.max(
      8,
      Math.min(
        scene.plot.x + scene.plot.width - width - 8,
        x < (scene.plot.x + scene.plot.width) / 2 ? x + 10 : x - width - 10,
      ),
    );
    // Above the touch point, by the card's own height (taller with a
    // session row), so it stays clear of the finger and the time axis.
    let top = Math.max(8, y - height - 4);
    if (
      zoneLabel &&
      top < zoneLabel.bottom + SCRUB_TOOLTIP_INSET &&
      top + height > zoneLabel.top - SCRUB_TOOLTIP_INSET
    ) {
      const above = zoneLabel.top - height - SCRUB_TOOLTIP_INSET;
      top =
        above >= SCRUB_TOOLTIP_INSET
          ? above
          : zoneLabel.bottom + SCRUB_TOOLTIP_INSET;
    }
    customPaintStyles.tooltip = { color: scrub.backgroundColor, opacity: 1 };
    customPaintStyles.tooltipBorder = {
      color: scrub.borderColor,
      opacity: 1,
      drawStyle: 'stroke',
      strokeWidth: 1,
    };
    customPaintStyles.tooltipTime = { color: scrub.timeColor, opacity: 1 };
    customPaintStyles.tooltipSession = {
      color: label.sessionColor ?? scrub.timeColor,
      opacity: 1,
    };
    customPaintStyles.tooltipPrice = { color: scrub.textColor, opacity: 1 };
    commands.push({
      kind: 'roundRect',
      paint: 'line',
      customPaintId: 'tooltip',
      radius: 8,
      x: left,
      y: top,
      width,
      height,
    });
    commands.push({
      kind: 'roundRect',
      paint: 'line',
      customPaintId: 'tooltipBorder',
      radius: 8,
      x: left,
      y: top,
      width,
      height,
    });
    commands.push({
      kind: 'text',
      paint: 'axisText',
      customPaintId: 'tooltipTime',
      font: 'tradingLineLabel',
      text: label.time,
      x: left + 8,
      y: top + 19,
    });
    if (label.session)
      commands.push({
        kind: 'text',
        paint: 'axisText',
        customPaintId: 'tooltipSession',
        font: 'tradingLineLabel',
        text: label.session,
        x: left + 8,
        y: top + 19 + sessionRowHeight,
      });
    if (label.price !== undefined)
      commands.push({
        kind: 'text',
        paint: 'axisText',
        customPaintId: 'tooltipPrice',
        font: 'legend',
        text: label.price,
        x: left + 8,
        y: top + height - 8,
      });
  }
}

export function buildNativeChartCrosshair(
  scene: INativeChartScene,
  x: number,
  y: number,
  scrub?: ILightweightChartConfig['nativeScrubOptions'],
  // Set when the pulse dot follows the crosshair and stands in for this dot.
  hideHoverDot?: boolean,
) {
  'worklet';
  const hover = getNativeChartHover(scene, x, y);
  const point = scene.hoverPoints.find((p) => p.time === hover.time);
  const overlay: ICrosshairOverlay = {
    commands: [],
    customPaintStyles: buildCrosshairStyles(scene, point, scrub),
  };
  if (!point) return overlay;
  const guideX = clampToPricedEnd(scene, x);
  const zoneLabel = drawScrubHoverZone(scene, y, overlay);
  drawCrosshairPlot(
    scene,
    point,
    overlay.commands,
    scrub ? guideX : point.x,
    scrub,
    hideHoverDot,
  );
  drawCrosshairPrice(scene, point, overlay.commands);
  drawScrubTooltip(scene, point, guideX, y, overlay, scrub, zoneLabel);
  return overlay;
}
