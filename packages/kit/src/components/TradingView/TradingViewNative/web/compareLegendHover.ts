import { isEqual } from 'lodash';

import { getTradingViewNativeSubIndicatorLegendCompareRegionAtPoint } from '../utils/subIndicatorRender';

import { containsPoint } from './useReferenceLineInteraction';

import type { ITradingViewNativeCompareLegendHitRegion } from '../utils/compareScene';
import type { ITradingViewNativeSubIndicatorLegendHitRegion } from '../utils/subIndicatorRender';

/**
 * The legend row of a compared symbol under a point of the canvas: in the
 * main chart's legend or at the top of the symbol's own pane.
 */
export function getTradingViewNativeCompareLegendRegionAtPoint({
  compareRegions,
  subIndicatorRegions,
  x,
  y,
}: {
  compareRegions: readonly ITradingViewNativeCompareLegendHitRegion[];
  subIndicatorRegions: readonly ITradingViewNativeSubIndicatorLegendHitRegion[];
  x: number;
  y: number;
}): ITradingViewNativeCompareLegendHitRegion | null {
  return (
    compareRegions.find(({ rect }) => containsPoint(rect, x, y)) ??
    getTradingViewNativeSubIndicatorLegendCompareRegionAtPoint({
      regions: subIndicatorRegions,
      x,
      y,
    })
  );
}

/**
 * The hovered row once a frame is drawn. Rows can move under a pointer that
 * stays where it is, e.g. when the crosshair takes the price row above them
 * away, so the hover card follows the row now under the pointer: its buttons
 * act on the symbol drawn there. Where no row is left, the card closes.
 */
export function followTradingViewNativeHoveredCompareLegend(
  current: ITradingViewNativeCompareLegendHitRegion | null,
  regionAtPointer: ITradingViewNativeCompareLegendHitRegion | null,
): ITradingViewNativeCompareLegendHitRegion | null {
  if (!current) {
    return current;
  }
  if (!regionAtPointer) {
    return null;
  }
  return current.key === regionAtPointer.key &&
    isEqual(current.rect, regionAtPointer.rect)
    ? current
    : regionAtPointer;
}
