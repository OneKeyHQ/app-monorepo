import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';

import {
  getTradingViewNativePriceAtY,
  getTradingViewNativePriceY,
} from './chartLayout';

import type { ITradingViewNativeChartRuntimeCrosshair } from './chartRuntime';
import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartScenePaintStyle,
} from './chartScene';
import type {
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceScaleMode,
} from '../types';

const DEFAULT_MAX_WIDTH_RATIO = 0.3;
const DEFAULT_OPACITY = 0.45;
const HOVERED_OPACITY = 0.9;
const HOVERED_ROW_OPACITY = 0.12;
const MIN_BAR_LENGTH = 1;
// Buckets thinner than this share a pixel row, which shows its largest bucket.
const ROW_HEIGHT = 2;
// A grouping is fine enough to draw once its bars are at least this tall.
const MIN_GROUP_BAR_HEIGHT = 3;
// Bars at least this tall leave a gap, so neighbors read as separate levels.
const MIN_HEIGHT_WITH_GAP = 4;
const BAR_GAP = 1;

interface ILiquidationMapBar {
  bucket: ITradingViewNativeLiquidationMapBucket;
  // The slot the bar occupies, gap included, so hovering has no dead rows.
  slotHeight: number;
  height: number;
  y: number;
}

function isDrawableBucket(bucket: ITradingViewNativeLiquidationMapBucket) {
  'worklet';

  return (
    Number.isFinite(bucket.priceLow) &&
    Number.isFinite(bucket.priceHigh) &&
    bucket.priceLow > 0 &&
    bucket.priceHigh > bucket.priceLow &&
    Number.isFinite(bucket.notionalUsd) &&
    bucket.notionalUsd > 0
  );
}

/**
 * Draws the liquidation maps among `components` and returns the price range
 * under the pointer, with its anchor in chart coordinates.
 */
export function appendTradingViewNativeLiquidationMapCommands({
  commands,
  components,
  crosshair,
  customPaintStyles,
  maxPrice,
  minPrice,
  plotLeft,
  plotWidth,
  priceChartHeight,
  priceScaleMode,
  referencePrice,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  components: readonly ITradingViewNativeChartLeafComponent[];
  /**
   * The pointer. While it is in a map's column, the price row under it is
   * highlighted and reported.
   */
  crosshair?: ITradingViewNativeChartRuntimeCrosshair;
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  maxPrice: number;
  minPrice: number;
  plotLeft: number;
  plotWidth: number;
  priceChartHeight: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
  /** The price a card measures distances from; passed on with the range. */
  referencePrice?: number;
}): ITradingViewNativeLiquidationMapHover | undefined {
  'worklet';

  let hover: ITradingViewNativeLiquidationMapHover | undefined;
  if (plotWidth <= 0 || priceChartHeight <= 0) {
    return hover;
  }
  const paneTop = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const paneBottom = paneTop + priceChartHeight;
  const priceLayout = { maxPrice, minPrice, priceChartHeight, priceScaleMode };
  const middlePrice = (maxPrice + minPrice) / 2;

  for (const component of components) {
    if (component.type === 'liquidationMap') {
      const { groups, hoveredRowColor, longColor, shortColor } =
        component.props;
      // The finest grouping whose bars are tall enough at the middle of the
      // pane; the coarsest one when the chart is zoomed out past all of them.
      let activeGroup: (typeof groups)[number] | undefined;
      let activeGroupIndex = 0;
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
        const group = groups[groupIndex];
        let sample: ITradingViewNativeLiquidationMapBucket | undefined;
        for (const bucket of group.buckets) {
          if (isDrawableBucket(bucket)) {
            sample = bucket;
            break;
          }
        }
        if (sample) {
          activeGroup = group;
          activeGroupIndex = groupIndex;
          const barHeight =
            getTradingViewNativePriceY(middlePrice, priceLayout) -
            getTradingViewNativePriceY(
              (middlePrice * sample.priceHigh) / sample.priceLow,
              priceLayout,
            );
          if (barHeight >= MIN_GROUP_BAR_HEIGHT) {
            break;
          }
        }
      }

      if (activeGroup) {
        const { buckets } = activeGroup;
        // Scaled against the whole grouping, so bars keep their length while
        // the chart pans.
        let largestNotional = 0;
        for (const bucket of buckets) {
          if (
            isDrawableBucket(bucket) &&
            bucket.notionalUsd > largestNotional
          ) {
            largestNotional = bucket.notionalUsd;
          }
        }

        const bars: ILiquidationMapBar[] = [];
        const rows: Record<string, ILiquidationMapBar> = {};
        for (const bucket of buckets) {
          if (isDrawableBucket(bucket)) {
            const top = Math.max(
              paneTop,
              getTradingViewNativePriceY(bucket.priceHigh, priceLayout),
            );
            const bottom = Math.min(
              paneBottom,
              getTradingViewNativePriceY(bucket.priceLow, priceLayout),
            );
            const height = bottom - top;
            if (height >= ROW_HEIGHT) {
              const gap = height >= MIN_HEIGHT_WITH_GAP ? BAR_GAP : 0;
              bars.push({
                bucket,
                height: height - gap,
                slotHeight: height,
                y: top,
              });
            } else if (bottom > paneTop && top < paneBottom) {
              const rowY =
                Math.floor((top + bottom) / 2 / ROW_HEIGHT) * ROW_HEIGHT;
              const rowKey = `${bucket.side}:${rowY}`;
              const row = rows[rowKey];
              if (!row) {
                const bar: ILiquidationMapBar = {
                  bucket,
                  height: ROW_HEIGHT,
                  slotHeight: ROW_HEIGHT,
                  y: rowY,
                };
                rows[rowKey] = bar;
                bars.push(bar);
              } else if (bucket.notionalUsd > row.bucket.notionalUsd) {
                row.bucket = bucket;
              }
            }
          }
        }

        const columnWidth =
          plotWidth *
          Math.min(
            1,
            Math.max(
              0,
              component.props.maxWidthRatio ?? DEFAULT_MAX_WIDTH_RATIO,
            ),
          );
        // The pointer selects the price row under it anywhere in the map's
        // column, not only on a bar.
        const pointer =
          crosshair?.visible &&
          crosshair.x >= plotLeft &&
          crosshair.x <= plotLeft + columnWidth &&
          crosshair.y >= paneTop &&
          crosshair.y < paneBottom
            ? crosshair
            : undefined;
        const paintIdPrefix = `liquidationMap:${component.id}`;
        const longPaintId = `${paintIdPrefix}:long`;
        const shortPaintId = `${paintIdPrefix}:short`;
        if (bars.length > 0) {
          const opacity = component.props.opacity ?? DEFAULT_OPACITY;
          customPaintStyles[longPaintId] = { color: longColor, opacity };
          customPaintStyles[shortPaintId] = { color: shortColor, opacity };
        }
        let hoveredBar: ILiquidationMapBar | undefined;
        let hoveredLength = 0;
        for (const bar of bars) {
          const length = Math.max(
            MIN_BAR_LENGTH,
            (bar.bucket.notionalUsd / largestNotional) * columnWidth,
          );
          commands.push({
            customPaintId:
              bar.bucket.side === 'long' ? longPaintId : shortPaintId,
            height: bar.height,
            kind: 'rect',
            // Fallback only: the custom paint above carries the color.
            paint: 'line',
            width: length,
            x: plotLeft,
            y: bar.y,
          });
          if (
            pointer &&
            pointer.y >= bar.y &&
            pointer.y < bar.y + bar.slotHeight
          ) {
            hoveredBar = bar;
            hoveredLength = length;
          }
        }

        if (pointer && !hover) {
          let range:
            | Pick<
                ITradingViewNativeLiquidationMapHover,
                'bucket' | 'priceHigh' | 'priceLow'
              >
            | undefined;
          let rowTop = 0;
          let rowHeight = 0;
          if (hoveredBar) {
            range = {
              bucket: hoveredBar.bucket,
              priceHigh: hoveredBar.bucket.priceHigh,
              priceLow: hoveredBar.bucket.priceLow,
            };
            rowTop = hoveredBar.y;
            rowHeight = hoveredBar.slotHeight;
          } else {
            // No bucket here: name the cell of the grid the pointer is in.
            const { priceRatio } = activeGroup;
            const pointerPrice = getTradingViewNativePriceAtY({
              ...priceLayout,
              y: pointer.y,
            });
            if (
              priceRatio !== undefined &&
              Number.isFinite(priceRatio) &&
              priceRatio > 1 &&
              pointerPrice !== null &&
              pointerPrice > 0
            ) {
              const step = Math.log(priceRatio);
              const priceLow = Math.exp(
                Math.floor(Math.log(pointerPrice) / step) * step,
              );
              range = { priceHigh: priceLow * priceRatio, priceLow };
              rowTop = Math.max(
                paneTop,
                getTradingViewNativePriceY(range.priceHigh, priceLayout),
              );
              rowHeight =
                Math.min(
                  paneBottom,
                  getTradingViewNativePriceY(priceLow, priceLayout),
                ) - rowTop;
            }
          }

          if (range) {
            if (hoveredRowColor) {
              const rowPaintId = `${paintIdPrefix}:hoveredRow`;
              customPaintStyles[rowPaintId] = {
                color: hoveredRowColor,
                opacity: HOVERED_ROW_OPACITY,
              };
              commands.push({
                customPaintId: rowPaintId,
                height: Math.max(ROW_HEIGHT, rowHeight),
                kind: 'rect',
                paint: 'line',
                width: columnWidth,
                x: plotLeft,
                y: rowTop,
              });
            }
            if (hoveredBar) {
              const hoveredPaintId = `${paintIdPrefix}:hovered`;
              customPaintStyles[hoveredPaintId] = {
                color:
                  hoveredBar.bucket.side === 'long' ? longColor : shortColor,
                opacity: HOVERED_OPACITY,
              };
              commands.push({
                customPaintId: hoveredPaintId,
                height: hoveredBar.height,
                kind: 'rect',
                paint: 'line',
                width: hoveredLength,
                x: plotLeft,
                y: hoveredBar.y,
              });
            }
            hover = {
              ...range,
              anchor: {
                x: Math.max(pointer.x, plotLeft + hoveredLength),
                y: pointer.y,
              },
              componentId: component.id,
              groupIndex: activeGroupIndex,
              referencePrice,
            };
          }
        }
      }
    }
  }
  return hover;
}
