import {
  ZONE_LABEL_GAP,
  getReferenceLabelLayout,
  getZoneLabelRows,
  overlapsZoneLabel,
} from './referenceLineLabel';

import type { IChartZoneLabel, ILightweightChartReferenceLine } from '../types';
import type {
  IPrimitivePaneView,
  ISeriesPrimitive,
  LayoutOptions,
} from 'lightweight-charts';

export function createReferenceLineHoverZone({
  zone,
  inlineLabel,
  getPoints,
  color,
  layout,
  getPointerY,
  getLineY,
  getTailX,
  onLayout,
}: {
  zone: ILightweightChartReferenceLine['hoverZone'];
  inlineLabel: ILightweightChartReferenceLine['inlineLabel'];
  getPoints: () => { x: number; y: number }[];
  color: string;
  layout: Pick<LayoutOptions, 'fontSize' | 'fontFamily'>;
  getPointerY: () => number | undefined;
  getLineY: () => number | null;
  getTailX: () => number | null;
  onLayout?: () => void;
}) {
  const above = zone?.side === 'above';
  const rowHeight = layout.fontSize + 3;
  const inlineFont = `500 12px ${layout.fontFamily}`;
  let inlineLayout: ReturnType<typeof getReferenceLabelLayout>;
  let layoutDirty = true;
  let measured:
    | {
        width: number;
        height: number;
        right: number;
        rows: ReturnType<typeof getZoneLabelRows>;
        textHeight: number;
        span: { left: number; right: number };
      }
    | undefined;
  // Use the same measured rows for painting and historical tooltip avoidance.
  const getPlacement = () => {
    const pointer = getPointerY();
    if (!zone || !measured || pointer === undefined) return undefined;
    const { width, height, right, rows, textHeight, span } = measured;
    const coordinate = getLineY();
    const tail = getTailX();
    if (
      coordinate === null ||
      tail === null ||
      right <= 0 ||
      Math.min(width, tail) !== right
    )
      return undefined;
    const line = Math.round(coordinate);
    const y = Math.round(pointer);
    if (
      line <= 0 ||
      line >= height ||
      y < 0 ||
      y > height ||
      (above ? y >= line : y <= line)
    )
      return undefined;
    const box = inlineLayout?.box;
    const sharedColumn = box && overlapsZoneLabel(box.x, box.width, span);
    const top = above
      ? Math.min(line, sharedColumn ? box.y : line) -
        ZONE_LABEL_GAP -
        textHeight
      : Math.max(line, sharedColumn ? box.y + box.height : line) +
        ZONE_LABEL_GAP;
    const bottom = top + textHeight;
    const label =
      rows.length && top >= 0 && bottom <= height
        ? { ...span, top, bottom }
        : undefined;
    return { line, right, rows, label };
  };

  const view: IPrimitivePaneView = {
    zOrder: () => 'top',
    renderer: () => ({
      draw(target) {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const { width, height } = mediaSize;
          if (zone) {
            const right = Math.min(width, getTailX() ?? 0);
            if (
              measured?.right !== right ||
              measured.width !== width ||
              measured.height !== height
            ) {
              context.save();
              context.font = `500 ${layout.fontSize}px ${layout.fontFamily}`;
              const rows = getZoneLabelRows(
                zone.label,
                0,
                right,
                (text) => context.measureText(text).width,
              );
              context.restore();
              measured = {
                width,
                height,
                right,
                rows,
                textHeight: rows.length * rowHeight - 3,
                span: {
                  left: Math.min(...rows.map(({ x }) => x)),
                  right: right - ZONE_LABEL_GAP,
                },
              };
              layoutDirty = true;
            }
          }
          if (inlineLabel && layoutDirty) {
            inlineLayout = undefined;
            const lineY = getLineY();
            if (lineY !== null) {
              context.save();
              context.font = inlineFont;
              inlineLayout = getReferenceLabelLayout(
                getPoints(),
                {
                  x: 0,
                  ...mediaSize,
                  zone: measured?.rows.length
                    ? {
                        above,
                        ...measured.span,
                        height: measured.textHeight + ZONE_LABEL_GAP,
                      }
                    : undefined,
                },
                lineY,
                inlineLabel.text,
                (value) => context.measureText(value).width,
              );
              context.restore();
            }
          }
          if (layoutDirty) {
            layoutDirty = false;
            onLayout?.();
          }
          const placement = getPlacement();
          if (zone && placement) {
            const { line, right, rows, label } = placement;
            const zoneHeight = above ? line : height - line;
            context.save();
            context.fillStyle = color;
            context.globalAlpha = 0.08;
            context.fillRect(0, above ? 0 : line, right, zoneHeight);
            if (label) {
              context.globalAlpha = 1;
              context.fillStyle = zone.labelColor;
              context.font = `500 ${layout.fontSize}px ${layout.fontFamily}`;
              context.textAlign = 'right';
              context.textBaseline = 'top';
              rows.forEach(({ text }, index) =>
                context.fillText(
                  text,
                  right - ZONE_LABEL_GAP,
                  label.top + index * rowHeight,
                ),
              );
            }
            context.restore();
          }
          if (inlineLabel && inlineLayout) {
            context.save();
            context.font = inlineFont;
            const { box, rows } = inlineLayout;
            context.fillStyle = inlineLabel.backgroundColor;
            context.beginPath();
            context.roundRect(box.x, box.y, box.width, box.height, box.radius);
            context.fill();
            context.fillStyle = inlineLabel.color;
            context.textAlign = 'left';
            context.textBaseline = 'middle';
            rows.forEach(({ text, x, y }) => context.fillText(text, x, y));
            context.restore();
          }
        });
      },
    }),
  };
  const views = [view];
  const primitive: ISeriesPrimitive = {
    paneViews: () => views,
    // Keep the last painted bounds until the next draw has measured the new ones.
    updateAllViews() {
      layoutDirty = true;
    },
  };
  const getZoneLabels = () => {
    const labels: IChartZoneLabel[] = [];
    const box = inlineLayout?.box;
    if (box) {
      labels.push({
        left: box.x,
        right: box.x + box.width,
        top: box.y,
        bottom: box.y + box.height,
      });
    }
    const warning = getPlacement()?.label;
    if (warning) labels.push(warning);
    return labels.length ? labels : undefined;
  };
  return { primitive, getZoneLabels };
}
