import {
  ZONE_LABEL_GAP,
  getReferenceLabelLayout,
  getZoneLabelRows,
} from './referenceLineLabel';

import type { ILightweightChartReferenceLine } from '../types';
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
}: {
  zone: ILightweightChartReferenceLine['hoverZone'];
  inlineLabel: ILightweightChartReferenceLine['inlineLabel'];
  getPoints: () => { x: number; y: number }[];
  color: string;
  layout: Pick<LayoutOptions, 'fontSize' | 'fontFamily'>;
  getPointerY: () => number | undefined;
  getLineY: () => number | null;
  getTailX: () => number | null;
}) {
  const above = zone?.side === 'above';
  const rowHeight = layout.fontSize + 3;
  let measured:
    | {
        width: number;
        height: number;
        right: number;
        rows: ReturnType<typeof getZoneLabelRows>;
      }
    | undefined;
  // Use the same measured rows for painting and historical tooltip avoidance.
  const getPlacement = () => {
    const pointer = getPointerY();
    if (!zone || !measured || pointer === undefined) return undefined;
    const { width, height, right, rows } = measured;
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
    const textHeight = rows.length * rowHeight - 3;
    const top = above
      ? line - ZONE_LABEL_GAP - textHeight
      : line + ZONE_LABEL_GAP;
    const bottom = top + textHeight;
    const label =
      rows.length && top >= 0 && bottom <= height ? { top, bottom } : undefined;
    return { line, right, rows, label };
  };

  const view: IPrimitivePaneView = {
    zOrder: () => 'top',
    renderer: () => ({
      draw(target) {
        if (zone) {
          target.useMediaCoordinateSpace(
            ({ context, mediaSize: { width, height } }) => {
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
                measured = { width, height, right, rows };
              }
            },
          );
        }
        if (inlineLabel && getPointerY() === undefined) {
          const lineY = getLineY();
          if (lineY === null) return;
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.save();
            context.font = `500 12px ${layout.fontFamily}`;
            const label = getReferenceLabelLayout(
              getPoints(),
              { x: 0, ...mediaSize },
              lineY,
              inlineLabel.text,
              (value) => context.measureText(value).width,
            );
            if (label) {
              const { box, rows } = label;
              context.fillStyle = inlineLabel.backgroundColor;
              context.beginPath();
              context.roundRect(
                box.x,
                box.y,
                box.width,
                box.height,
                box.radius,
              );
              context.fill();
              context.fillStyle = inlineLabel.color;
              context.textAlign = 'left';
              context.textBaseline = 'middle';
              rows.forEach(({ text, x, y }) => context.fillText(text, x, y));
            }
            context.restore();
          });
          return;
        }
        const placement = getPlacement();
        if (!zone || !placement) return;
        const { line, right, rows, label } = placement;
        target.useMediaCoordinateSpace(({ context, mediaSize: { height } }) => {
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
        });
      },
    }),
  };
  const views = [view];
  const primitive: ISeriesPrimitive = { paneViews: () => views };
  return { primitive, getZoneLabel: () => getPlacement()?.label };
}
