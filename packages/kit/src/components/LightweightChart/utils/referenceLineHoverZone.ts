import { getReferenceLabelLayout } from './referenceLineLabel';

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
  const labelGap = 6;
  // Share the label's vertical bounds with the historical price tooltip.
  const getPlacement = () => {
    const pointer = getPointerY();
    if (!zone || pointer === undefined) return undefined;
    const coordinate = getLineY();
    if (coordinate === null) return undefined;
    const line = Math.round(coordinate);
    const y = Math.round(pointer);
    if (above ? y >= line : y <= line) return undefined;
    const top = above ? line - labelGap - layout.fontSize : line + labelGap;
    return { line, y, label: { top, bottom: top + layout.fontSize } };
  };

  const view: IPrimitivePaneView = {
    zOrder: () => 'top',
    renderer: () => ({
      draw(target) {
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
        const { line, y, label } = placement;
        const tailX = getTailX();
        if (tailX === null || tailX <= 0) return;

        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          const { width, height } = mediaSize;
          if (line <= 0 || line >= height || y < 0 || y > height) return;
          const right = Math.min(width, tailX);
          const zoneHeight = above ? line : height - line;
          context.save();
          context.fillStyle = color;
          context.globalAlpha = 0.08;
          context.fillRect(0, above ? 0 : line, right, zoneHeight);
          const labelRight = right - labelGap;
          if (labelRight > 0 && label.top >= 0 && label.bottom <= height) {
            context.globalAlpha = 1;
            context.fillStyle = zone.labelColor;
            context.font = `500 ${layout.fontSize}px ${layout.fontFamily}`;
            context.textAlign = 'right';
            context.textBaseline = 'top';
            context.fillText(zone.label, labelRight, label.top, labelRight);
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
