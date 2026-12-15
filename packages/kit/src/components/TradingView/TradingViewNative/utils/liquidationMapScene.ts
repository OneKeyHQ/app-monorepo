import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';

import {
  getTradingViewNativePriceAtY,
  getTradingViewNativePriceY,
} from './chartLayout';

import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartSceneFont,
  ITradingViewNativeChartScenePaintStyle,
  ITradingViewNativeChartSceneRect,
} from './chartScene';
import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceScaleMode,
} from '../types';

/** Width of a rail: a strip of its own beside the plot. */
export const TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH = 64;

const DEFAULT_MAX_WIDTH_RATIO = 0.28;
const RIBBON_WIDTH = 11;
// Opacity of each position size tier, smallest positions first.
const TIER_OPACITIES = [0.35, 0.55, 0.75, 0.95];
const SINGLE_TIER_OPACITY = 0.75;
const RIBBON_MAX_OPACITY = 0.95;
// Ranges the price went through keep a quarter of their opacity.
const FADED_OPACITY_SCALE = 0.25;
const ISOLATED_STRIP_WIDTH = 2;
const ISOLATED_STRIP_SHARE = 0.5;
// A change mark darkens the length a range gained and outlines one it lost.
const CHANGE_SHADE_OPACITY = 0.4;
const CHANGE_DASH: [number, number] = [2, 2];
const NEW_LEVEL_DOT_RADIUS = 2.2;
const NEW_LEVEL_DOT_OFFSET = 5;
const NEW_LEVEL_DOT_OPACITY = 0.9;
const MIN_BAR_LENGTH = 1;
// Buckets thinner than this share a pixel row, which shows its largest bucket.
const ROW_HEIGHT = 2;
// A grouping is fine enough to draw once its bars are at least this tall.
const MIN_GROUP_BAR_HEIGHT = 3;
// Bars at least this tall leave a gap, so neighbors read as separate levels.
const MIN_HEIGHT_WITH_GAP = 2.5;
const BAR_GAP = 0.5;
const CUMULATIVE_STROKE_WIDTH = 1.4;
const CUMULATIVE_AREA_OPACITY = 0.14;
const TOTAL_LABEL_HEIGHT = 15;
const TOTAL_LABEL_INSET = 3;
const TOTAL_LABEL_PADDING = 4;
const TOTAL_LABEL_MARKER_WIDTH = 2;
const TOTAL_LABEL_BACKGROUND_OPACITY = 0.82;
const TOTAL_LABEL_TEXT_OPACITY = 0.92;
const TOTAL_LABEL_FONT: ITradingViewNativeChartSceneFont =
  'liquidationMapLabel';
const TOTAL_LABEL_BASELINE_OFFSET = 3.5;
const RAIL_SEPARATOR_OPACITY = 0.35;
const HOVERED_ROW_OPACITY = 0.1;
const MIRROR_SHADE_OPACITY = 0.07;
const GUIDE_OPACITY = 0.7;
const GUIDE_DASHED_OPACITY = 0.4;
const GUIDE_DASH: [number, number] = [3, 3];
// The arrow runs this far inside the docked edge.
const GUIDE_INSET = 5;
const ARROW_LENGTH = 5;
const ARROW_HALF_WIDTH = 3;
const GUIDE_DOT_RADIUS = 1.6;
const WHAT_IF_OPACITY = 0.08;

type ILiquidationMapProps = ITradingViewNativeLiquidationMapComponent['props'];

interface ILiquidationMapBar {
  bucket: ITradingViewNativeLiquidationMapBucket;
  isFaded: boolean;
  // The slot the bar occupies, gap included, so hovering has no dead rows.
  slotHeight: number;
  height: number;
  y: number;
}

interface ILiquidationMapColumn {
  // The docked edge: bars grow from it, by `direction`.
  edgeX: number;
  direction: 1 | -1;
  left: number;
  width: number;
  target: 'axis' | 'plot' | 'overlay';
  // A rail covers what is under it and shows its inner edge.
  isRail: boolean;
  // Where the side totals sit, at the docked edge of the plot or rail.
  labelEdgeX: number;
}

export interface ITradingViewNativeLiquidationMapScene {
  /** Drawn under the price axis labels. */
  axisCommands: ITradingViewNativeChartSceneCommand[];
  /** Drawn inside the plot, before the candles. */
  plotCommands: ITradingViewNativeChartSceneCommand[];
  /** Drawn last, over everything else. */
  overlayCommands: ITradingViewNativeChartSceneCommand[];
  /**
   * What `overlayCommands` cover, a rail's strip: a line or a label under it
   * cannot be seen, so it takes no press there.
   */
  coveredRects: ITradingViewNativeChartSceneRect[];
  /** A grid line through a bar reads as two bars, so the map hides them. */
  hidesHorizontalGrid: boolean;
  /** The price range under the pointer, with the pointer in chart coordinates. */
  hover?: ITradingViewNativeLiquidationMapHover;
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

function isTradedThrough(
  bucket: ITradingViewNativeLiquidationMapBucket,
  range: ILiquidationMapProps['tradedPriceRange'],
) {
  'worklet';

  if (!range) return false;
  return bucket.side === 'long'
    ? range.low <= bucket.priceLow
    : range.high >= bucket.priceHigh;
}

/**
 * Whether a range's positions are still there to liquidate: the price has not
 * gone through it since the snapshot, and it starts on its side of the
 * current price. Only these count in the cumulative curve and in a total; the
 * others stay on the map as faded bars.
 */
export function isTradingViewNativeLiquidationMapBucketOpen(
  bucket: ITradingViewNativeLiquidationMapBucket,
  referencePrice: number | undefined,
  tradedPriceRange: ILiquidationMapProps['tradedPriceRange'],
) {
  'worklet';

  if (isTradedThrough(bucket, tradedPriceRange)) return false;
  if (referencePrice === undefined) return true;
  return bucket.side === 'long'
    ? bucket.priceLow < referencePrice
    : bucket.priceHigh > referencePrice;
}

function isMostlyIsolated(bucket: ITradingViewNativeLiquidationMapBucket) {
  'worklet';

  return (
    bucket.isolatedUsd !== undefined &&
    Number.isFinite(bucket.isolatedUsd) &&
    bucket.isolatedUsd / bucket.notionalUsd > ISOLATED_STRIP_SHARE
  );
}

/** A dollar amount at three significant digits: `$93.3K`, `$4.86M`. */
export function formatTradingViewNativeLiquidationMapUsd(value: number) {
  'worklet';

  if (!Number.isFinite(value) || value < 0) return '--';
  const rounded = Number(value.toPrecision(3));
  if (rounded >= 1e12) return `$${Number((rounded / 1e12).toPrecision(3))}T`;
  if (rounded >= 1e9) return `$${Number((rounded / 1e9).toPrecision(3))}B`;
  if (rounded >= 1e6) return `$${Number((rounded / 1e6).toPrecision(3))}M`;
  if (rounded >= 1e3) return `$${Number((rounded / 1e3).toPrecision(3))}K`;
  return `$${rounded}`;
}

function getPaintStyle(
  color: string,
  opacity: number,
  extra?: Omit<ITradingViewNativeChartScenePaintStyle, 'color' | 'opacity'>,
): ITradingViewNativeChartScenePaintStyle {
  'worklet';

  return { color, opacity, ...extra };
}

function getMapComponent(
  component: ITradingViewNativeChartComponentNode,
): ITradingViewNativeLiquidationMapComponent | undefined {
  'worklet';

  return component.type === 'liquidationMap' ? component : undefined;
}

/**
 * The room a liquidation map rail needs beside the price axis labels: the
 * price axis grows by it, so the rail keeps the plot clear.
 */
export function getTradingViewNativeLiquidationMapAxisInset(
  components: readonly ITradingViewNativeChartComponentNode[],
): number {
  'worklet';

  for (const node of components) {
    if (node.type === 'group') {
      const inset = getTradingViewNativeLiquidationMapAxisInset(node.children);
      if (inset > 0) return inset;
    } else {
      const component = getMapComponent(node);
      if (
        component &&
        component.props.layout === 'rail' &&
        (component.props.side ?? 'right') === 'right' &&
        component.props.groups.some((group) => group.buckets.length > 0)
      ) {
        return TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH;
      }
    }
  }
  return 0;
}

function getColumn({
  canvasWidth,
  plotLeft,
  plotWidth,
  priceAxisX,
  props,
}: {
  canvasWidth: number;
  plotLeft: number;
  plotWidth: number;
  priceAxisX: number;
  props: ILiquidationMapProps;
}): ILiquidationMapColumn {
  'worklet';

  const layout = props.layout ?? 'dock';
  const plotRight = plotLeft + plotWidth;
  const railWidth = TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH;
  if (layout === 'axis' && canvasWidth > priceAxisX) {
    return {
      direction: -1,
      edgeX: canvasWidth,
      isRail: false,
      labelEdgeX: plotRight,
      left: priceAxisX,
      target: 'axis',
      width: canvasWidth - priceAxisX,
    };
  }
  const side = layout === 'axis' ? 'right' : (props.side ?? 'right');
  if (layout === 'rail') {
    // On the right the price axis has grown to hold the rail; without that
    // room the rail covers the end of the plot instead.
    const right =
      side === 'right' && canvasWidth - priceAxisX >= railWidth
        ? canvasWidth
        : plotRight;
    const left = side === 'left' ? plotLeft : right - railWidth;
    return {
      direction: side === 'left' ? 1 : -1,
      edgeX: side === 'left' ? left : left + railWidth,
      isRail: true,
      labelEdgeX: side === 'left' ? left : left + railWidth,
      left,
      target: 'overlay',
      width: railWidth,
    };
  }
  const width =
    layout === 'ribbons'
      ? Math.min(RIBBON_WIDTH, plotWidth)
      : plotWidth *
        Math.min(
          1,
          Math.max(0, props.maxWidthRatio ?? DEFAULT_MAX_WIDTH_RATIO),
        );
  return {
    direction: side === 'left' ? 1 : -1,
    edgeX: side === 'left' ? plotLeft : plotRight,
    isRail: false,
    labelEdgeX: side === 'left' ? plotLeft : plotRight,
    left: side === 'left' ? plotLeft : plotRight - width,
    target: 'plot',
    width,
  };
}

/**
 * Draws the liquidation maps among `components` and returns the price range
 * under the pointer, with its anchor in chart coordinates.
 */
export function getTradingViewNativeLiquidationMapScene({
  canvasWidth,
  components,
  customPaintStyles,
  maxPrice,
  measureTextWidth,
  minPrice,
  plotLeft,
  plotWidth,
  pointer: pointerPosition,
  priceAxisX,
  priceChartHeight,
  priceScaleMode,
  referencePrice,
}: {
  canvasWidth: number;
  components: readonly ITradingViewNativeChartLeafComponent[];
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  maxPrice: number;
  measureTextWidth: (
    text: string,
    font: ITradingViewNativeChartSceneFont,
  ) => number;
  minPrice: number;
  plotLeft: number;
  plotWidth: number;
  /**
   * The pointer. While it is in a map's column, the price row under it is
   * highlighted and reported.
   */
  pointer?: { x: number; y: number };
  priceAxisX: number;
  priceChartHeight: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
  /** The latest price: distances and running totals start from it. */
  referencePrice?: number;
}): ITradingViewNativeLiquidationMapScene {
  'worklet';

  const scene: ITradingViewNativeLiquidationMapScene = {
    axisCommands: [],
    coveredRects: [],
    hidesHorizontalGrid: false,
    overlayCommands: [],
    plotCommands: [],
  };
  if (plotWidth <= 0 || priceChartHeight <= 0) {
    return scene;
  }
  const paneTop = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const paneBottom = paneTop + priceChartHeight;
  const priceLayout = { maxPrice, minPrice, priceChartHeight, priceScaleMode };
  const middlePrice = (maxPrice + minPrice) / 2;
  const hasReferencePrice =
    referencePrice !== undefined &&
    Number.isFinite(referencePrice) &&
    referencePrice > 0;
  const referenceY = hasReferencePrice
    ? getTradingViewNativePriceY(referencePrice, priceLayout)
    : 0;
  const clampY = (y: number) => Math.min(paneBottom, Math.max(paneTop, y));

  for (const component of components) {
    const map = getMapComponent(component);
    if (map && map.props.groups.length > 0) {
      const { props } = map;
      const { groups, longColor, shortColor } = props;
      const layout = props.layout ?? 'dock';
      const column = getColumn({
        canvasWidth,
        plotLeft,
        plotWidth,
        priceAxisX,
        props,
      });
      const side: 'left' | 'right' = column.direction === 1 ? 'left' : 'right';
      let commands = scene.plotCommands;
      if (column.target === 'axis') {
        commands = scene.axisCommands;
      } else if (column.target === 'overlay') {
        commands = scene.overlayCommands;
      }
      const paintIdPrefix = `liquidationMap:${map.id}`;

      // The finest grouping whose bars are tall enough at the middle of the
      // pane; the coarsest one when the chart is zoomed out past all of them.
      let activeGroup: (typeof groups)[number] | undefined;
      let activeGroupIndex = 0;
      const fixedGroup =
        props.groupIndex === undefined ? undefined : groups[props.groupIndex];
      if (fixedGroup && props.groupIndex !== undefined) {
        activeGroup = fixedGroup;
        activeGroupIndex = props.groupIndex;
      } else {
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
            // A whole cell of the grid: a bucket can be part of one.
            const cellRatio =
              group.priceRatio !== undefined &&
              Number.isFinite(group.priceRatio) &&
              group.priceRatio > 1
                ? group.priceRatio
                : sample.priceHigh / sample.priceLow;
            const barHeight =
              getTradingViewNativePriceY(middlePrice, priceLayout) -
              getTradingViewNativePriceY(middlePrice * cellRatio, priceLayout);
            if (barHeight >= MIN_GROUP_BAR_HEIGHT) {
              break;
            }
          }
        }
      }

      if (activeGroup) {
        scene.hidesHorizontalGrid = true;
        const { buckets } = activeGroup;
        const tradedPriceRange = props.tradedPriceRange;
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
            // By the test the totals count with, so a bar and the totals
            // agree, also before the traded range of a new snapshot is in.
            const isFaded = !isTradingViewNativeLiquidationMapBucketOpen(
              bucket,
              hasReferencePrice ? referencePrice : undefined,
              tradedPriceRange,
            );
            if (height >= ROW_HEIGHT) {
              const gap = height >= MIN_HEIGHT_WITH_GAP ? BAR_GAP : 0;
              bars.push({
                bucket,
                height: height - gap,
                isFaded,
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
                  isFaded,
                  slotHeight: ROW_HEIGHT,
                  y: rowY,
                };
                rows[rowKey] = bar;
                bars.push(bar);
              } else if (bucket.notionalUsd > row.bucket.notionalUsd) {
                row.bucket = bucket;
                row.isFaded = isFaded;
              }
            }
          }
        }
        // Scaled against what the pane shows, as the running totals are.
        let largestNotional = 0;
        for (const bar of bars) {
          if (bar.bucket.notionalUsd > largestNotional) {
            largestNotional = bar.bucket.notionalUsd;
          }
        }

        const columnClip = {
          height: priceChartHeight,
          width: column.target === 'plot' ? plotWidth : column.width,
          x: column.target === 'plot' ? plotLeft : column.left,
          y: paneTop,
        };
        commands.push({ kind: 'clip', rect: columnClip });
        if (column.target === 'overlay') scene.coveredRects.push(columnClip);
        if (column.isRail && props.backgroundColor) {
          const railPaintId = `${paintIdPrefix}:rail`;
          customPaintStyles[railPaintId] = getPaintStyle(
            props.backgroundColor,
            1,
          );
          commands.push({
            customPaintId: railPaintId,
            height: priceChartHeight,
            kind: 'rect',
            paint: 'background',
            width: column.width,
            x: column.left,
            y: paneTop,
          });
        }
        if (column.isRail && props.guideColor) {
          const separatorPaintId = `${paintIdPrefix}:railSeparator`;
          customPaintStyles[separatorPaintId] = getPaintStyle(
            props.guideColor,
            RAIL_SEPARATOR_OPACITY,
          );
          const separatorX =
            column.direction === 1
              ? column.left + column.width - 1
              : column.left;
          commands.push({
            customPaintId: separatorPaintId,
            height: priceChartHeight,
            kind: 'rect',
            paint: 'background',
            width: 1,
            x: separatorX,
            y: paneTop,
          });
        }

        // The what-if price shades the plot from the latest price to it.
        const { whatIf } = props;
        if (
          whatIf &&
          hasReferencePrice &&
          Number.isFinite(whatIf.price) &&
          whatIf.price > 0
        ) {
          const whatIfY = getTradingViewNativePriceY(whatIf.price, priceLayout);
          const top = clampY(Math.min(whatIfY, referenceY));
          const bottom = clampY(Math.max(whatIfY, referenceY));
          if (bottom > top) {
            const whatIfPaintId = `${paintIdPrefix}:whatIf`;
            customPaintStyles[whatIfPaintId] = getPaintStyle(
              whatIf.color,
              WHAT_IF_OPACITY,
            );
            scene.plotCommands.push({
              customPaintId: whatIfPaintId,
              height: bottom - top,
              kind: 'rect',
              paint: 'background',
              width: plotWidth,
              x: plotLeft,
              y: top,
            });
          }
        }

        // The length a bar is drawn with, also the one a level had in the
        // snapshot before.
        const getBarLength = (notionalUsd: number) =>
          Math.max(
            MIN_BAR_LENGTH,
            (notionalUsd / largestNotional) * column.width,
          );
        const getBarSegments = (bar: ILiquidationMapBar) => {
          const segments: { paintId: string; x: number; width: number }[] = [];
          const { bucket } = bar;
          const color = bucket.side === 'long' ? longColor : shortColor;
          const fadeScale = bar.isFaded ? FADED_OPACITY_SCALE : 1;
          const fadeKey = bar.isFaded ? ':faded' : '';
          if (layout === 'ribbons') {
            const opacity =
              Math.round(
                (bucket.notionalUsd / largestNotional) *
                  RIBBON_MAX_OPACITY *
                  fadeScale *
                  100,
              ) / 100;
            const paintId = `${paintIdPrefix}:${bucket.side}:ribbon:${opacity}`;
            customPaintStyles[paintId] = getPaintStyle(color, opacity);
            segments.push({ paintId, width: column.width, x: column.left });
            return segments;
          }
          const length = getBarLength(bucket.notionalUsd);
          const tiers = bucket.tierNotionalUsd;
          let tierTotal = 0;
          if (tiers) {
            for (const value of tiers) {
              if (Number.isFinite(value) && value > 0) tierTotal += value;
            }
          }
          let offset = 0;
          if (tiers && tierTotal > 0) {
            for (let tier = 0; tier < tiers.length; tier += 1) {
              const value = tiers[tier];
              if (Number.isFinite(value) && value > 0) {
                const width = (value / tierTotal) * length;
                const tierOpacity =
                  TIER_OPACITIES[Math.min(tier, TIER_OPACITIES.length - 1)];
                const paintId = `${paintIdPrefix}:${bucket.side}:t${tier}${fadeKey}`;
                customPaintStyles[paintId] = getPaintStyle(
                  color,
                  tierOpacity * fadeScale,
                );
                segments.push({
                  paintId,
                  width,
                  x:
                    column.direction === 1
                      ? column.edgeX + offset
                      : column.edgeX - offset - width,
                });
                offset += width;
              }
            }
          } else {
            const paintId = `${paintIdPrefix}:${bucket.side}${fadeKey}`;
            customPaintStyles[paintId] = getPaintStyle(
              color,
              SINGLE_TIER_OPACITY * fadeScale,
            );
            segments.push({
              paintId,
              width: length,
              x: column.direction === 1 ? column.edgeX : column.edgeX - length,
            });
          }
          return segments;
        };

        const barLengths = new Map<ILiquidationMapBar, number>();
        for (const bar of bars) {
          let barLength = 0;
          for (const segment of getBarSegments(bar)) {
            commands.push({
              customPaintId: segment.paintId,
              height: bar.height,
              kind: 'rect',
              // Fallback only: the custom paint above carries the color.
              paint: 'line',
              width: segment.width,
              x: segment.x,
              y: bar.y,
            });
            barLength += segment.width;
          }
          barLengths.set(bar, barLength);
          const { bucket } = bar;
          if (layout !== 'ribbons' && isMostlyIsolated(bucket)) {
            const color = bucket.side === 'long' ? longColor : shortColor;
            const paintId = `${paintIdPrefix}:${bucket.side}:isolated${
              bar.isFaded ? ':faded' : ''
            }`;
            customPaintStyles[paintId] = getPaintStyle(
              color,
              bar.isFaded ? FADED_OPACITY_SCALE : 1,
            );
            commands.push({
              customPaintId: paintId,
              height: bar.height,
              kind: 'rect',
              paint: 'line',
              width: ISOLATED_STRIP_WIDTH,
              x:
                column.direction === 1
                  ? column.edgeX
                  : column.edgeX - ISOLATED_STRIP_WIDTH,
              y: bar.y,
            });
          }
          const { previousNotionalUsd } = bucket;
          if (
            props.showChanges &&
            props.guideColor &&
            layout !== 'ribbons' &&
            previousNotionalUsd !== undefined &&
            Number.isFinite(previousNotionalUsd) &&
            previousNotionalUsd !== bucket.notionalUsd
          ) {
            // Both by the length bars are drawn with: measured apart, a
            // level under the shortest bar that shrank reads as one that grew.
            const previousLength = getBarLength(previousNotionalUsd);
            const currentLength = getBarLength(bucket.notionalUsd);
            if (previousNotionalUsd <= 0) {
              // Appeared: a dot just past the end of the bar.
              const dotPaintId = `${paintIdPrefix}:newLevel`;
              customPaintStyles[dotPaintId] = getPaintStyle(
                props.guideColor,
                NEW_LEVEL_DOT_OPACITY,
              );
              commands.push({
                customPaintId: dotPaintId,
                cx:
                  column.edgeX +
                  column.direction * (barLength + NEW_LEVEL_DOT_OFFSET),
                cy: bar.y + bar.height / 2,
                kind: 'circle',
                paint: 'line',
                radius: NEW_LEVEL_DOT_RADIUS,
              });
            } else if (previousLength < currentLength) {
              // Grew or appeared: the added length, solid and darkened. Faded
              // with its bar, or a range traded through would read as open.
              const color = bucket.side === 'long' ? longColor : shortColor;
              const fadeScale = bar.isFaded ? FADED_OPACITY_SCALE : 1;
              const fadeKey = bar.isFaded ? ':faded' : '';
              const solidPaintId = `${paintIdPrefix}:${bucket.side}:grew${fadeKey}`;
              const darkPaintId = `${paintIdPrefix}:grewShade${fadeKey}`;
              customPaintStyles[solidPaintId] = getPaintStyle(color, fadeScale);
              customPaintStyles[darkPaintId] = getPaintStyle(
                props.guideColor,
                CHANGE_SHADE_OPACITY * fadeScale,
              );
              const width = currentLength - previousLength;
              const x =
                column.direction === 1
                  ? column.edgeX + previousLength
                  : column.edgeX - currentLength;
              for (const paintId of [solidPaintId, darkPaintId]) {
                commands.push({
                  customPaintId: paintId,
                  height: bar.height,
                  kind: 'rect',
                  paint: 'line',
                  width,
                  x,
                  y: bar.y,
                });
              }
            } else if (previousLength > currentLength) {
              // Shrank: a dashed outline of the bar as it was.
              const outlinePaintId = `${paintIdPrefix}:shrank`;
              customPaintStyles[outlinePaintId] = getPaintStyle(
                props.guideColor,
                GUIDE_OPACITY,
                { dash: CHANGE_DASH, drawStyle: 'stroke', strokeWidth: 1 },
              );
              // Half a pixel in, so the 1px outline stays inside the slot.
              commands.push({
                customPaintId: outlinePaintId,
                height: Math.max(0, bar.height - 1),
                kind: 'rect',
                paint: 'line',
                width: Math.max(0, previousLength - 0.5),
                x:
                  column.direction === 1
                    ? column.edgeX + 0.5
                    : column.edgeX - previousLength,
                y: bar.y + 0.5,
              });
            }
          }
        }

        // Running totals away from the price, ranges already traded through
        // left out: their positions are gone.
        const { cumulative } = props;
        if (cumulative && layout !== 'ribbons' && hasReferencePrice) {
          const sides = [
            { color: longColor, label: cumulative.longLabel, side: 'long' },
            { color: shortColor, label: cumulative.shortLabel, side: 'short' },
          ] as const;
          const paths: {
            color: string;
            label: string;
            points: { x: number; y: number }[];
            side: 'long' | 'short';
            total: number;
          }[] = [];
          let largestTotal = 0;
          for (const entry of sides) {
            const sideBuckets: ITradingViewNativeLiquidationMapBucket[] = [];
            for (const bucket of buckets) {
              if (
                bucket.side === entry.side &&
                isDrawableBucket(bucket) &&
                isTradingViewNativeLiquidationMapBucketOpen(
                  bucket,
                  referencePrice,
                  tradedPriceRange,
                )
              ) {
                sideBuckets.push(bucket);
              }
            }
            // Nearest to the price first.
            sideBuckets.sort((left, right) =>
              entry.side === 'long'
                ? right.priceHigh - left.priceHigh
                : left.priceLow - right.priceLow,
            );
            // The far end of the pane for this side, and the end nearer the
            // price.
            const farY = entry.side === 'long' ? paneBottom : paneTop;
            const nearY = entry.side === 'long' ? paneTop : paneBottom;
            const isPastFarEnd = (y: number) =>
              entry.side === 'long' ? y > farY : y < farY;
            const isBeforeNearEnd = (y: number) =>
              entry.side === 'long' ? y < nearY : y > nearY;
            // Steps in totals; turned into x once the scale is known.
            const steps: { from: number; to: number; y: number }[] = [];
            let total = 0;
            for (const bucket of sideBuckets) {
              const centerY =
                (getTradingViewNativePriceY(bucket.priceLow, priceLayout) +
                  getTradingViewNativePriceY(bucket.priceHigh, priceLayout)) /
                2;
              if (isPastFarEnd(centerY)) {
                break;
              }
              // Ranges between the price and the pane count without a step.
              if (!isBeforeNearEnd(centerY)) {
                steps.push({
                  from: total,
                  to: total + bucket.notionalUsd,
                  y: centerY,
                });
              }
              total += bucket.notionalUsd;
            }
            if (steps.length > 0) {
              const first = steps[0];
              const points: { x: number; y: number }[] = [
                // From the near end of the pane when the price is off it.
                { x: first.from, y: first.from > 0 ? nearY : first.y },
              ];
              for (const step of steps) {
                points.push(
                  { x: step.from, y: step.y },
                  { x: step.to, y: step.y },
                );
              }
              points.push({ x: total, y: farY });
              paths.push({
                color: entry.color,
                label: entry.label,
                points,
                side: entry.side,
                total,
              });
              if (total > largestTotal) largestTotal = total;
            }
          }
          if (largestTotal > 0) {
            for (const path of paths) {
              const points = path.points.map((point) => ({
                x:
                  column.edgeX +
                  column.direction *
                    (Math.min(point.x, largestTotal) / largestTotal) *
                    column.width,
                y: point.y,
              }));
              if (cumulative.style === 'area') {
                const areaPaintId = `${paintIdPrefix}:${path.side}:cumulativeArea`;
                customPaintStyles[areaPaintId] = getPaintStyle(
                  path.color,
                  CUMULATIVE_AREA_OPACITY,
                );
                commands.push({
                  customPaintId: areaPaintId,
                  kind: 'polygon',
                  paint: 'line',
                  points: [
                    { x: column.edgeX, y: points[0].y },
                    ...points,
                    { x: column.edgeX, y: points[points.length - 1].y },
                  ],
                });
              }
              const linePaintId = `${paintIdPrefix}:${path.side}:cumulative`;
              customPaintStyles[linePaintId] = getPaintStyle(path.color, 1, {
                strokeWidth: CUMULATIVE_STROKE_WIDTH,
              });
              commands.push({
                customPaintId: linePaintId,
                kind: 'polyline',
                paint: 'line',
                points,
              });
            }
            // Each side's total at its end of the pane, on the docked edge.
            const labelCommands =
              layout === 'axis' ? scene.plotCommands : commands;
            for (const path of paths) {
              const amount = formatTradingViewNativeLiquidationMapUsd(
                path.total,
              );
              const text = column.isRail ? amount : `${path.label} ${amount}`;
              const textWidth = measureTextWidth(text, TOTAL_LABEL_FONT);
              const boxWidth =
                textWidth + TOTAL_LABEL_PADDING * 2 + TOTAL_LABEL_MARKER_WIDTH;
              const boxX =
                column.direction === 1
                  ? column.labelEdgeX
                  : column.labelEdgeX - boxWidth;
              const boxY =
                path.side === 'long'
                  ? paneBottom - TOTAL_LABEL_INSET - TOTAL_LABEL_HEIGHT
                  : paneTop + TOTAL_LABEL_INSET;
              if (props.backgroundColor) {
                const backgroundPaintId = `${paintIdPrefix}:totalBackground`;
                customPaintStyles[backgroundPaintId] = getPaintStyle(
                  props.backgroundColor,
                  TOTAL_LABEL_BACKGROUND_OPACITY,
                );
                labelCommands.push({
                  customPaintId: backgroundPaintId,
                  height: TOTAL_LABEL_HEIGHT,
                  kind: 'rect',
                  paint: 'background',
                  width: boxWidth,
                  x: boxX,
                  y: boxY,
                });
              }
              const markerPaintId = `${paintIdPrefix}:${path.side}:totalMarker`;
              customPaintStyles[markerPaintId] = getPaintStyle(path.color, 1);
              labelCommands.push({
                customPaintId: markerPaintId,
                height: TOTAL_LABEL_HEIGHT,
                kind: 'rect',
                paint: 'line',
                width: TOTAL_LABEL_MARKER_WIDTH,
                x:
                  column.direction === 1
                    ? column.labelEdgeX
                    : column.labelEdgeX - TOTAL_LABEL_MARKER_WIDTH,
                y: boxY,
              });
              if (props.guideColor) {
                const textPaintId = `${paintIdPrefix}:totalText`;
                customPaintStyles[textPaintId] = getPaintStyle(
                  props.guideColor,
                  TOTAL_LABEL_TEXT_OPACITY,
                );
                labelCommands.push({
                  customPaintId: textPaintId,
                  font: TOTAL_LABEL_FONT,
                  kind: 'text',
                  paint: 'axisText',
                  text,
                  x:
                    column.direction === 1
                      ? boxX + TOTAL_LABEL_MARKER_WIDTH + TOTAL_LABEL_PADDING
                      : boxX + TOTAL_LABEL_PADDING,
                  y:
                    boxY + TOTAL_LABEL_HEIGHT / 2 + TOTAL_LABEL_BASELINE_OFFSET,
                });
              }
            }
          }
        }

        // The pointer selects the price row under it anywhere in the map's
        // column, not only on a bar.
        const pointer =
          pointerPosition &&
          pointerPosition.x >= column.left &&
          pointerPosition.x <= column.left + column.width &&
          pointerPosition.y >= paneTop &&
          pointerPosition.y < paneBottom
            ? pointerPosition
            : undefined;
        if (pointer && !scene.hover) {
          let hoveredBar: ILiquidationMapBar | undefined;
          for (const bar of bars) {
            if (pointer.y >= bar.y && pointer.y < bar.y + bar.slotHeight) {
              hoveredBar = bar;
            }
          }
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
              rowTop = clampY(
                getTradingViewNativePriceY(range.priceHigh, priceLayout),
              );
              rowHeight =
                clampY(getTradingViewNativePriceY(priceLow, priceLayout)) -
                rowTop;
            }
          }

          if (range) {
            const { guideColor } = props;
            if (guideColor) {
              const rowPaintId = `${paintIdPrefix}:hoveredRow`;
              customPaintStyles[rowPaintId] = getPaintStyle(
                guideColor,
                HOVERED_ROW_OPACITY,
              );
              if (hoveredBar && layout !== 'ribbons') {
                // Drawn again over itself, with an outline.
                let barLength = 0;
                for (const segment of getBarSegments(hoveredBar)) {
                  commands.push({
                    customPaintId: segment.paintId,
                    height: hoveredBar.height,
                    kind: 'rect',
                    paint: 'line',
                    width: segment.width,
                    x: segment.x,
                    y: hoveredBar.y,
                  });
                  barLength += segment.width;
                }
                const outlinePaintId = `${paintIdPrefix}:hoveredOutline`;
                customPaintStyles[outlinePaintId] = getPaintStyle(
                  guideColor,
                  1,
                  { drawStyle: 'stroke', strokeWidth: 1 },
                );
                commands.push({
                  customPaintId: outlinePaintId,
                  height: hoveredBar.height + 1,
                  kind: 'rect',
                  paint: 'line',
                  width: barLength + 1,
                  x:
                    (column.direction === 1
                      ? column.edgeX
                      : column.edgeX - barLength) - 0.5,
                  y: hoveredBar.y - 0.5,
                });
              }
              commands.push({
                customPaintId: rowPaintId,
                height: Math.max(ROW_HEIGHT, rowHeight),
                kind: 'rect',
                paint: 'background',
                width: column.width,
                x: column.left,
                y: rowTop,
              });
              if (hasReferencePrice) {
                const rowCenterY = rowTop + rowHeight / 2;
                const guideX = column.edgeX + column.direction * GUIDE_INSET;
                const guidePaintId = `${paintIdPrefix}:guide`;
                customPaintStyles[guidePaintId] = getPaintStyle(
                  guideColor,
                  GUIDE_OPACITY,
                );
                const pointsDown = rowCenterY > referenceY;
                const arrowBaseY = pointsDown
                  ? rowCenterY - ARROW_LENGTH
                  : rowCenterY + ARROW_LENGTH;
                commands.push(
                  {
                    customPaintId: guidePaintId,
                    kind: 'line',
                    paint: 'line',
                    x1: guideX,
                    x2: guideX,
                    y1: referenceY,
                    y2: rowCenterY,
                  },
                  {
                    customPaintId: guidePaintId,
                    kind: 'polygon',
                    paint: 'line',
                    points: [
                      { x: guideX, y: rowCenterY },
                      { x: guideX - ARROW_HALF_WIDTH, y: arrowBaseY },
                      { x: guideX + ARROW_HALF_WIDTH, y: arrowBaseY },
                    ],
                  },
                  {
                    customPaintId: guidePaintId,
                    cx: guideX,
                    cy: referenceY,
                    kind: 'circle',
                    paint: 'line',
                    radius: GUIDE_DOT_RADIUS,
                  },
                );
                // The same distance on the other side of the price.
                const mirrorPrice =
                  2 * referencePrice - (range.priceLow + range.priceHigh) / 2;
                const mirrorY =
                  mirrorPrice > 0
                    ? getTradingViewNativePriceY(mirrorPrice, priceLayout)
                    : paneBottom;
                const shadeTop = clampY(Math.min(mirrorY, referenceY));
                const shadeBottom = clampY(Math.max(mirrorY, referenceY));
                if (shadeBottom > shadeTop) {
                  const shadePaintId = `${paintIdPrefix}:mirrorShade`;
                  customPaintStyles[shadePaintId] = getPaintStyle(
                    guideColor,
                    MIRROR_SHADE_OPACITY,
                  );
                  commands.push({
                    customPaintId: shadePaintId,
                    height: shadeBottom - shadeTop,
                    kind: 'rect',
                    paint: 'background',
                    width: column.width,
                    x: column.left,
                    y: shadeTop,
                  });
                }
                const dashedPaintId = `${paintIdPrefix}:guideDashed`;
                customPaintStyles[dashedPaintId] = getPaintStyle(
                  guideColor,
                  GUIDE_DASHED_OPACITY,
                  { dash: GUIDE_DASH },
                );
                commands.push({
                  customPaintId: dashedPaintId,
                  kind: 'line',
                  paint: 'line',
                  x1: guideX,
                  x2: guideX,
                  y1: referenceY,
                  y2: clampY(mirrorY),
                });
                if (mirrorY >= paneTop && mirrorY <= paneBottom) {
                  commands.push({
                    customPaintId: dashedPaintId,
                    kind: 'line',
                    paint: 'line',
                    x1: column.left,
                    x2: column.left + column.width,
                    y1: mirrorY,
                    y2: mirrorY,
                  });
                }
              }
            }
            scene.hover = {
              ...range,
              anchor: { x: pointer.x, y: pointer.y },
              componentId: map.id,
              groupIndex: activeGroupIndex,
              referencePrice,
              side,
            };
          }
        }
        commands.push({ kind: 'restore' });
      }
    }
  }
  return scene;
}
