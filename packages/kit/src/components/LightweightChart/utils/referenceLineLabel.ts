type IPoint = { x: number; y: number };

type ILabelSpan = { left: number; right: number };

export function overlapsZoneLabel(x: number, width: number, zone: ILabelSpan) {
  return x < zone.right && x + width > zone.left;
}

type IPlot = {
  x: number;
  width: number;
  height: number;
  zone?: ILabelSpan & { above: boolean; height: number };
};
const ROW_HEIGHT = 14;
const INSET = 6;
const GAP = 3;

function findBox(
  points: IPoint[],
  plot: IPlot,
  lineY: number,
  textWidth: number,
  height: number,
) {
  const width = Math.ceil(textWidth) + INSET * 2;
  const right = plot.x + plot.width - INSET;
  if (plot.x + INSET + width > right || !points.length) return undefined;

  const place = (center: number) => {
    const y = Math.round(center - height / 2);
    if (y < 0 || y + height > plot.height) return undefined;
    let x = plot.x + INSET;
    for (const [i, point] of points.entries()) {
      const prev = points[i - 1] ?? point;
      if (prev.x > x + width + GAP) break;
      // A monotone segment stays inside its endpoints' bounding box.
      if (
        Math.max(prev.y, point.y) > y - GAP &&
        Math.min(prev.y, point.y) < y + height + GAP
      ) {
        // With just two samples the renderer draws a straight line across
        // the entire plot. Only its intersection with the label band is blocked.
        if (points.length === 2 && point.y !== prev.y) {
          const dx = (point.x - prev.x) / (point.y - prev.y);
          const a = prev.x + (y - GAP - prev.y) * dx;
          const b = prev.x + (y + height + GAP - prev.y) * dx;
          if (Math.min(a, b) > x + width + GAP) break;
          x = Math.max(x, Math.ceil(Math.min(point.x, Math.max(a, b)) + GAP));
        } else {
          x = Math.max(x, Math.ceil(point.x + GAP));
        }
      }
    }
    if (x + width > right) return undefined;
    // Reserve space for the warning even before hover so the label stays put.
    const { zone } = plot;
    if (zone && overlapsZoneLabel(x, width, zone)) {
      const available = zone.above ? y : plot.height - y - height;
      const line = Math.round(lineY);
      const full = zone.above ? line : plot.height - line;
      if (available < zone.height && full >= zone.height) return undefined;
    }
    return { x, y, width, height, radius: 5 };
  };
  // Try the line first. If the price hugs it, tuck the label against either edge.
  const offset = height / 2 + GAP;
  return place(lineY) ?? place(lineY - offset) ?? place(lineY + offset);
}

export function getReferenceLabelLayout(
  points: IPoint[],
  plot: IPlot,
  lineY: number,
  text: string,
  measureText: (value: string) => number,
) {
  const layout = (area: IPlot, lines: string[]) => {
    const widths = lines.map(measureText);
    const box = findBox(
      points,
      area,
      lineY,
      Math.max(...widths),
      lines.length * ROW_HEIGHT + 4,
    );
    if (!box) return undefined;
    return {
      box,
      rows: lines.map((line, i) => ({
        text: line,
        x: box.x + (box.width - widths[i]) / 2,
        y: box.y + 2 + (i + 0.5) * ROW_HEIGHT,
      })),
    };
  };

  const fit = (area: IPlot) => {
    const single = layout(area, [text]);
    if (single || !text.includes(' ')) return single;
    const split = text.lastIndexOf(' ', Math.ceil(text.length / 2));
    const at = split < 0 ? text.indexOf(' ') : split;
    return layout(area, [text.slice(0, at), text.slice(at + 1)]);
  };

  // If even a wrapped label cannot share the space, keep the protection visible.
  return (
    fit(plot) ?? (plot.zone ? fit({ ...plot, zone: undefined }) : undefined)
  );
}

export const ZONE_LABEL_GAP = 6;

// Measure once in the scene builder. Scrubbing only positions the prepared rows.
export function getZoneLabelRows(
  text: string,
  left: number,
  right: number,
  measure: (text: string) => number,
) {
  const rows: { text: string; x: number }[] = [];
  const minX = left + ZONE_LABEL_GAP;
  const fit = (value: string) => ({
    text: value,
    x: right - ZONE_LABEL_GAP - measure(value),
  });
  if (!text) return [];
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
      if (row.text) rows.push(row);
      row = fit(part);
      if (row.x < minX) return [];
    }
  }
  rows.push(row);
  return rows;
}
