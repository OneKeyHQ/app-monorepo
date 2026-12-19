import type { ILightweightChartReferenceLine } from '../types';
import type {
  IPrimitivePaneView,
  ISeriesPrimitive,
  LayoutOptions,
} from 'lightweight-charts';

export function createReferenceLineHoverZone({
  zone,
  color,
  layout,
  getPointerY,
  getLineY,
  getTailX,
}: {
  zone: NonNullable<ILightweightChartReferenceLine['hoverZone']>;
  color: string;
  layout: Pick<LayoutOptions, 'fontSize' | 'fontFamily'>;
  getPointerY: () => number | undefined;
  getLineY: () => number | null;
  getTailX: () => number | null;
}) {
  const above = zone.side === 'above';
  const labelGap = 6;
  // Share the label's vertical bounds with the historical price tooltip.
  const getPlacement = () => {
    const pointer = getPointerY();
    if (pointer === undefined) return undefined;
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
        const placement = getPlacement();
        if (!placement) return;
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
