import { colord } from 'colord';

import {
  DOTTED_AREA_PATTERN_BOTTOM_OPACITY,
  DOTTED_AREA_PATTERN_OPACITY,
  DOTTED_AREA_PATTERN_RADIUS,
  DOTTED_AREA_PATTERN_SPACING,
  complementAreaFillXSpans,
  isXInAreaFillSpans,
  resolveAreaFillXSpans,
} from './areaFillRanges';
import { createLastValueSeriesOptions } from './chartOptions';
import { buildMonotoneCurveSegments } from './monotoneCurve';

import type {
  ILightweightChartAreaRange,
  ILightweightChartPriceZone,
  ILightweightChartTheme,
} from '../types';
import type {
  CustomData,
  CustomSeriesOptions,
  CustomSeriesWhitespaceData,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  SeriesPartialOptions,
  Time,
} from 'lightweight-charts';

const DOTTED_AREA_BASE_OPTIONS: CustomSeriesOptions = {
  title: '',
  color: '#8D8FE8',
  visible: true,
  hitTestTolerance: 3,
  lastValueVisible: true,
  priceLineVisible: true,
  priceLineSource: 0,
  priceLineWidth: 1,
  priceLineColor: '',
  priceLineStyle: 2,
  baseLineVisible: true,
  baseLineWidth: 1,
  baseLineColor: '#B2B5BE',
  baseLineStyle: 0,
  priceFormat: {
    type: 'price',
    precision: 2,
    minMove: 0.01,
  },
};

function clampOpacity(opacity: number): number {
  return Math.max(0, Math.min(1, opacity));
}

export interface IDottedAreaData extends CustomData {
  value: number;
  // The point's time again: the renderer receives each point without its
  // `time`, and gradient ranges are placed by it.
  chartTime?: number;
}

export interface IDottedAreaSeriesOptions extends CustomSeriesOptions {
  lineColor: string;
  lineWidth: number;
  priceZone?: ILightweightChartPriceZone;
  // The chart library ignores undefined values when merging partial options.
  priceZoneEnabled?: boolean;
  patternColor: string;
  patternOpacity: number;
  // The dots' opacity at the bottom of the plot; they fade to it from
  // `patternOpacity` at the top of the area.
  patternBottomOpacity: number;
  patternRadius: number;
  patternSpacing: number;
  // Fills the area with a vertical gradient: the ranges with
  // `gradientTopColor` and no dots, the rest with `dottedGradientTopColor`
  // under the dots, both fading to `gradientBottomColor`.
  showGradient: boolean;
  gradientRanges: ILightweightChartAreaRange[];
  gradientTopColor: string;
  dottedGradientTopColor: string;
  gradientBottomColor: string;
  // False draws the line alone, for an overlay laid over another series.
  showPattern: boolean;
  curved: boolean;
  // The line stops at the bar with this time; the curve is still fitted to the
  // whole series, so a cut line keeps the exact shape of the full one.
  drawUntilTime: number;
  showLastPointMarker: boolean;
  lastPointMarkerColor: string;
  lastPointMarkerRadius: number;
}

function getDefaultDottedAreaSeriesOptions(): IDottedAreaSeriesOptions {
  return {
    ...DOTTED_AREA_BASE_OPTIONS,
    color: '#8D8FE8',
    lineColor: '#8D8FE8',
    lineWidth: 3,
    patternColor: '#8D8FE8',
    patternOpacity: DOTTED_AREA_PATTERN_OPACITY,
    patternBottomOpacity: DOTTED_AREA_PATTERN_BOTTOM_OPACITY,
    patternRadius: DOTTED_AREA_PATTERN_RADIUS,
    patternSpacing: DOTTED_AREA_PATTERN_SPACING,
    showGradient: false,
    gradientRanges: [],
    gradientTopColor: 'rgba(141, 143, 232, 0.2)',
    dottedGradientTopColor: 'rgba(141, 143, 232, 0)',
    gradientBottomColor: 'rgba(141, 143, 232, 0)',
    showPattern: true,
    curved: false,
    drawUntilTime: Number.POSITIVE_INFINITY,
    showLastPointMarker: true,
    lastPointMarkerColor: '#8D8FE8',
    lastPointMarkerRadius: 5.5,
  };
}

function getNormalizedLineWidth(lineWidth = 3) {
  return Math.min(4, Math.max(1, Math.round(lineWidth)));
}

// Continues the current path from `points[0]` through `points[lastIndex]`.
function tracePoints(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  curved: boolean,
  lastIndex = points.length - 1,
) {
  if (curved) {
    buildMonotoneCurveSegments(points)
      .slice(0, lastIndex)
      .forEach((segment) => {
        ctx.bezierCurveTo(
          segment.cp1x,
          segment.cp1y,
          segment.cp2x,
          segment.cp2y,
          segment.x,
          segment.y,
        );
      });
    return;
  }
  points.slice(1, lastIndex + 1).forEach((point) => {
    ctx.lineTo(point.x, point.y);
  });
}

class DottedAreaPaneRenderer implements ICustomSeriesPaneRenderer {
  private data: PaneRendererCustomData<Time, IDottedAreaData> | null = null;

  private options = getDefaultDottedAreaSeriesOptions();

  update(
    data: PaneRendererCustomData<Time, IDottedAreaData>,
    options: IDottedAreaSeriesOptions,
  ) {
    this.data = data;
    this.options = options;
  }

  draw: ICustomSeriesPaneRenderer['draw'] = (target, priceConverter) => {
    if (
      !this.data?.bars.length ||
      !this.data.visibleRange ||
      this.data.visibleRange.from >= this.data.visibleRange.to
    ) {
      return;
    }

    const options = this.options;
    const { bars, visibleRange, barSpacing } = this.data;
    const from = Math.max(0, visibleRange.from - 1);
    const to = Math.min(bars.length, visibleRange.to + 1);
    const anchor = bars[visibleRange.from];

    target.useBitmapCoordinateSpace((scope) => {
      const { context: ctx } = scope;
      const horizontalRatio = scope.horizontalPixelRatio;
      const verticalRatio = scope.verticalPixelRatio;
      const radius =
        Math.max(0.1, options.patternRadius) *
        Math.min(horizontalRatio, verticalRatio);
      const xSpacing = Math.max(1, options.patternSpacing) * horizontalRatio;
      const ySpacing = Math.max(1, options.patternSpacing) * verticalRatio;
      const bottom = scope.bitmapSize.height;

      const points = bars
        .slice(from, to)
        .map((bar, index) => {
          const y = priceConverter(bar.originalData.value);
          if (y === null) {
            return undefined;
          }
          // Neighboring bars extend the line to the pane edges, but their x
          // coordinates are stale. Rebuild them from a visible logical index.
          const barIndex = from + index;
          const x =
            barIndex < visibleRange.from || barIndex >= visibleRange.to
              ? anchor.x + (bar.time - anchor.time) * barSpacing
              : bar.x;
          return {
            x: x * horizontalRatio,
            y: y * verticalRatio,
            time: Number(bar.originalData.chartTime ?? bar.originalData.time),
          };
        })
        .filter(
          (point): point is { x: number; y: number; time: number } =>
            !!point && Number.isFinite(point.x) && Number.isFinite(point.y),
        );

      if (points.length === 0) {
        return;
      }

      const firstPoint = points[0];
      const lastPoint = points[points.length - 1];
      const minX = Math.max(0, Math.min(...points.map((point) => point.x)));
      const maxX = Math.min(
        scope.bitmapSize.width,
        Math.max(...points.map((point) => point.x)),
      );
      const minY = Math.max(0, Math.min(...points.map((point) => point.y)));

      const zone =
        options.priceZoneEnabled === false ? undefined : options.priceZone;
      const zoneY = zone ? priceConverter(zone.price) : null;
      const verticalPaint = (topColor: string, bottomColor?: string) => {
        const top = bottomColor === undefined ? 0 : minY;
        if (
          !zone ||
          zoneY === null ||
          !Number.isFinite(zoneY) ||
          top >= bottom
        ) {
          if (bottomColor === undefined) return topColor;
          const gradient = ctx.createLinearGradient(0, top, 0, bottom);
          gradient.addColorStop(0, topColor);
          gradient.addColorStop(1, bottomColor);
          return gradient;
        }

        // Coincident stops split the unmodified curve exactly at the price,
        // keeping the fill's fade and the dimmed stroke's opacity continuous.
        const gradient = ctx.createLinearGradient(0, top, 0, bottom);
        const offset = clampOpacity(
          (zoneY * verticalRatio - top) / (bottom - top),
        );
        const base = colord(topColor);
        const tint = colord(zone.color);
        const upper = zone.side === 'above' ? tint : base;
        const lower = zone.side === 'above' ? base : tint;
        const start = base.alpha();
        const end =
          bottomColor === undefined ? start : colord(bottomColor).alpha();
        const atPrice = start + (end - start) * offset;
        if (offset > 0) {
          gradient.addColorStop(0, upper.alpha(start).toRgbString());
          gradient.addColorStop(offset, upper.alpha(atPrice).toRgbString());
        }
        if (offset < 1) {
          gradient.addColorStop(offset, lower.alpha(atPrice).toRgbString());
          gradient.addColorStop(1, lower.alpha(end).toRgbString());
        }
        return gradient;
      };

      if (options.showPattern && points.length > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(firstPoint.x, bottom);
        ctx.lineTo(firstPoint.x, firstPoint.y);
        tracePoints(ctx, points, options.curved);
        ctx.lineTo(lastPoint.x, bottom);
        ctx.closePath();
        ctx.clip();

        const gradientSpans = resolveAreaFillXSpans(
          points,
          options.gradientRanges,
        );
        if (options.showGradient) {
          const fillSpans = (spans: [number, number][], topColor: string) => {
            if (spans.length === 0) return;
            ctx.fillStyle = verticalPaint(
              topColor,
              options.gradientBottomColor,
            );
            spans.forEach(([start, end]) => {
              ctx.fillRect(start, minY, end - start, bottom - minY);
            });
          };
          fillSpans(gradientSpans, options.gradientTopColor);
          fillSpans(
            complementAreaFillXSpans(gradientSpans, minX, maxX),
            options.dottedGradientTopColor,
          );
        }
        // Dots fade from the top of the area down to the plot bottom.
        const patternColor = colord(options.patternColor);
        if (patternColor.isValid()) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = verticalPaint(
            patternColor
              .alpha(clampOpacity(options.patternOpacity))
              .toRgbString(),
            patternColor
              .alpha(clampOpacity(options.patternBottomOpacity))
              .toRgbString(),
          );
        } else {
          ctx.globalAlpha = clampOpacity(options.patternOpacity);
          ctx.fillStyle = options.patternColor;
        }
        const startX = Math.floor(minX / xSpacing) * xSpacing + xSpacing / 2;
        const startY = Math.floor(minY / ySpacing) * ySpacing + ySpacing / 2;

        for (let x = startX; x <= maxX + xSpacing; x += xSpacing) {
          if (!isXInAreaFillSpans(x, gradientSpans)) {
            for (let y = startY; y <= bottom + ySpacing; y += ySpacing) {
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }

      let lastDrawnIndex = points.length - 1;
      while (
        lastDrawnIndex > 0 &&
        points[lastDrawnIndex].time > options.drawUntilTime
      ) {
        lastDrawnIndex -= 1;
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = verticalPaint(options.lineColor);
      ctx.lineWidth = getNormalizedLineWidth(options.lineWidth) * verticalRatio;
      ctx.beginPath();
      ctx.moveTo(firstPoint.x, firstPoint.y);
      tracePoints(ctx, points, options.curved, lastDrawnIndex);
      ctx.stroke();
      ctx.restore();

      if (options.showLastPointMarker && visibleRange.to === bars.length) {
        ctx.save();
        ctx.fillStyle = options.lastPointMarkerColor;
        ctx.beginPath();
        ctx.arc(
          lastPoint.x,
          lastPoint.y,
          Math.max(1, options.lastPointMarkerRadius) *
            Math.min(horizontalRatio, verticalRatio),
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }
    });
  };
}

export function createDottedAreaSeriesPaneView(): ICustomSeriesPaneView<
  Time,
  IDottedAreaData,
  IDottedAreaSeriesOptions
> {
  const rendererInstance = new DottedAreaPaneRenderer();
  return {
    renderer: () => rendererInstance,
    update: (
      data: PaneRendererCustomData<Time, IDottedAreaData>,
      seriesOptions: IDottedAreaSeriesOptions,
    ) => {
      rendererInstance.update(data, seriesOptions);
    },
    priceValueBuilder: (plotRow: IDottedAreaData) => [plotRow.value],
    isWhitespace: (
      data: IDottedAreaData | CustomSeriesWhitespaceData<Time>,
    ): data is CustomSeriesWhitespaceData<Time> =>
      !('value' in data) || !Number.isFinite(data.value),
    defaultOptions: () => getDefaultDottedAreaSeriesOptions(),
  };
}

export function createDottedAreaSeriesOptions({
  theme,
  lineWidth,
  priceZone,
  showLastValue,
  showLastValuePriceLine,
  lastValueLabelColor,
  showLastPointMarker,
  // Keeps the dot pattern (and the last-point marker, which reads as part of
  // the same fill) on their own color when the line is tinted differently.
  // Falls back to the line color, so callers that omit it are unaffected.
  patternColor,
  gradientRanges,
  dottedGradientTopColor,
  priceFormatter,
  curved,
}: {
  theme: ILightweightChartTheme;
  lineWidth?: number;
  priceZone?: ILightweightChartPriceZone;
  showLastValue?: boolean;
  showLastValuePriceLine?: boolean;
  lastValueLabelColor?: string;
  showLastPointMarker?: boolean;
  patternColor?: string;
  gradientRanges?: ILightweightChartAreaRange[];
  dottedGradientTopColor?: string;
  priceFormatter?: (price: number) => string;
  curved?: boolean;
}): SeriesPartialOptions<IDottedAreaSeriesOptions> {
  const resolvedPatternColor = patternColor ?? theme.lineColor;
  return {
    color: theme.lineColor,
    lineColor: theme.lineColor,
    lineWidth: getNormalizedLineWidth(lineWidth),
    priceZone,
    patternColor: resolvedPatternColor,
    patternOpacity: DOTTED_AREA_PATTERN_OPACITY,
    patternBottomOpacity: DOTTED_AREA_PATTERN_BOTTOM_OPACITY,
    patternRadius: DOTTED_AREA_PATTERN_RADIUS,
    patternSpacing: DOTTED_AREA_PATTERN_SPACING,
    showGradient: gradientRanges !== undefined,
    gradientRanges: gradientRanges ?? [],
    gradientTopColor: theme.topColor,
    dottedGradientTopColor: dottedGradientTopColor ?? theme.bottomColor,
    gradientBottomColor: theme.bottomColor,
    curved: curved ?? false,
    showLastPointMarker: showLastPointMarker ?? true,
    lastPointMarkerColor: resolvedPatternColor,
    lastPointMarkerRadius: 5.5,
    ...createLastValueSeriesOptions({
      showLastValue,
      showLastValuePriceLine,
      lastValueLabelColor,
    }),
    priceFormat: {
      type: 'custom',
      formatter: priceFormatter ?? ((price: number) => `${price.toFixed(2)}%`),
    },
  };
}
