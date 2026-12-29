import type { ILightweightChartAreaRange } from '../types';

// The dotted area's dot grid, in CSS pixels, for web and native alike.
export const DOTTED_AREA_PATTERN_SPACING = 6;
// Radius of each dot, in CSS pixels.
export const DOTTED_AREA_PATTERN_RADIUS = 0.8;
// Opacity of the dots over their color: full at the top of the area, fading
// down to the bottom value at the bottom of the plot.
export const DOTTED_AREA_PATTERN_OPACITY = 0.28;
export const DOTTED_AREA_PATTERN_BOTTOM_OPACITY = 0.08;

// The dot opacity at `y`, between the top of the area and the plot bottom.
export function getDottedAreaPatternOpacity(
  y: number,
  top: number,
  bottom: number,
): number {
  const progress =
    bottom > top ? Math.max(0, Math.min(1, (y - top) / (bottom - top))) : 0;
  return (
    DOTTED_AREA_PATTERN_OPACITY +
    (DOTTED_AREA_PATTERN_BOTTOM_OPACITY - DOTTED_AREA_PATTERN_OPACITY) *
      progress
  );
}

type IAreaFillPoint = { x: number; time: number };

// Where `time` sits on screen. Points are sorted by time; a time between two
// points falls between them, and one outside the drawn points is held at the
// nearer end.
function xAtTime(points: IAreaFillPoint[], time: number): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (time <= first.time) return first.x;
  if (time >= last.time) return last.x;
  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle].time <= time) low = middle;
    else high = middle;
  }
  const left = points[low];
  const right = points[high];
  if (right.time === left.time) return left.x;
  return (
    left.x +
    ((time - left.time) / (right.time - left.time)) * (right.x - left.x)
  );
}

/**
 * Screen spans of the time ranges whose area is filled with a gradient
 * instead of the dot pattern. Ranges are in the chart's own time scale; the
 * spans are in the same pixel space as the points.
 */
export function resolveAreaFillXSpans(
  points: IAreaFillPoint[],
  ranges: ILightweightChartAreaRange[] | undefined,
): [number, number][] {
  if (!ranges?.length || points.length === 0) return [];
  return ranges.flatMap(({ from, to }) => {
    const start = xAtTime(points, from);
    const end = xAtTime(points, to);
    return end > start ? [[start, end] as [number, number]] : [];
  });
}

/**
 * The parts of [start, end] that no span covers, for spans sorted by start
 * and not overlapping.
 */
export function complementAreaFillXSpans(
  spans: [number, number][],
  start: number,
  end: number,
): [number, number][] {
  const gaps: [number, number][] = [];
  let cursor = start;
  spans.forEach(([spanStart, spanEnd]) => {
    if (spanStart > cursor) gaps.push([cursor, Math.min(spanStart, end)]);
    cursor = Math.max(cursor, spanEnd);
  });
  if (cursor < end) gaps.push([cursor, end]);
  return gaps.filter(([gapStart, gapEnd]) => gapEnd > gapStart);
}

export function isXInAreaFillSpans(
  x: number,
  spans: [number, number][],
): boolean {
  return spans.some(([start, end]) => x >= start && x < end);
}
