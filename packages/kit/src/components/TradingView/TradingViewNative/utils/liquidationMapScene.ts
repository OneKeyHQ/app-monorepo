import {
  TRADING_VIEW_NATIVE_CHART_TOP_PADDING,
  TRADING_VIEW_NATIVE_PRICE_BUTTON_REACH,
} from '../chartConstants';

import { getTradingViewNativePriceY } from './chartLayout';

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
export const TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RIBBON_WIDTH = 11;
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
const TOTAL_LABEL_SPACE = TOTAL_LABEL_HEIGHT + TOTAL_LABEL_INSET;
const TOTAL_LABEL_PADDING = 4;
const TOTAL_LABEL_MARKER_WIDTH = 2;
const TOTAL_LABEL_BACKGROUND_OPACITY = 0.82;
const TOTAL_LABEL_TEXT_OPACITY = 0.92;
const TOTAL_LABEL_FONT: ITradingViewNativeChartSceneFont =
  'liquidationMapLabel';
const TOTAL_LABEL_BASELINE_OFFSET = 3.5;
// The price button follows the crosshair along the end of the plot. A text
// there would be covered, or have to move each time the button comes by.
const PRICE_BUTTON_SPACE = TRADING_VIEW_NATIVE_PRICE_BUTTON_REACH + 2;
// The size of the totals, but not monospace: that is too wide for a panel.
const EMPTY_NOTE_FONT: ITradingViewNativeChartSceneFont = 'dataPanel';
const RAIL_SEPARATOR_OPACITY = 0.35;
const GUIDE_OPACITY = 0.7;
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
  target: 'axis' | 'plot' | 'overlay' | 'strip';
  // A rail covers what is under it and shows its inner edge.
  isRail: boolean;
  // Where the side totals sit, at the docked edge of the plot or rail.
  labelEdgeX: number;
}

/**
 * A side's total, drawn on the plot under the candles and what marks them, or
 * the text shown without bars.
 */
export interface ITradingViewNativeLiquidationMapTotal {
  /** Its background, marker and text: they move with `rect`. */
  commands: { y: number }[];
  /** How far towards the price it can move. */
  limitY: number;
  rect: ITradingViewNativeChartSceneRect;
  /** The text without bars has none: only lines and their labels move it. */
  side?: 'long' | 'short';
}

export interface ITradingViewNativeLiquidationMapPointer {
  x: number;
  y: number;
  /** The map whose card was visible on the previous frame. */
  activeComponentId?: string;
}

export interface ITradingViewNativeLiquidationMapScene {
  /** Drawn under the price axis labels. */
  axisCommands: ITradingViewNativeChartSceneCommand[];
  /** Cumulative fills below the plot grid and the liquidation bars. */
  plotBackgroundCommands: ITradingViewNativeChartSceneCommand[];
  /** Drawn inside the plot, before the candles. */
  plotCommands: ITradingViewNativeChartSceneCommand[];
  /** Drawn last, over everything else. */
  overlayCommands: ITradingViewNativeChartSceneCommand[];
  /** A rail on the left, which ends where the plot starts. */
  stripCommands?: ITradingViewNativeChartSceneCommand[];
  /**
   * What `overlayCommands` cover, a rail's strip: a line or a label under it
   * cannot be seen, so it takes no press there.
   */
  coveredRects: ITradingViewNativeChartSceneRect[];
  /** The totals among `plotCommands`; a rail's stand over everything. */
  plotTotals?: ITradingViewNativeLiquidationMapTotal[];
  /** A grid line through a bar reads as two bars, so the map hides them. */
  hidesHorizontalGrid: boolean;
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
  const labelRight = plotRight - PRICE_BUTTON_SPACE;
  const railWidth = TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH;
  if (layout === 'axis' && canvasWidth > priceAxisX) {
    return {
      direction: -1,
      edgeX: canvasWidth,
      isRail: false,
      labelEdgeX: labelRight,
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
    const left = (side === 'left' ? plotLeft : right) - railWidth;
    return {
      direction: side === 'left' ? 1 : -1,
      edgeX: side === 'left' ? left : left + railWidth,
      isRail: true,
      labelEdgeX: side === 'left' ? left : left + railWidth,
      left,
      target: side === 'left' ? 'strip' : 'overlay',
      width: railWidth,
    };
  }
  const width =
    layout === 'ribbons'
      ? Math.min(TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RIBBON_WIDTH, plotWidth)
      : plotWidth *
        Math.min(
          1,
          Math.max(0, props.maxWidthRatio ?? DEFAULT_MAX_WIDTH_RATIO),
        );
  return {
    direction: side === 'left' ? 1 : -1,
    edgeX: side === 'left' ? plotLeft : plotRight,
    isRail: false,
    labelEdgeX: side === 'left' ? plotLeft : labelRight,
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
  cornerControl,
  customPaintStyles,
  edgeControl,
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
  /** A control over the chart's bottom left corner, which the map clears. */
  cornerControl?: { top: number; bottom: number; right: number };
  customPaintStyles: Record<string, ITradingViewNativeChartScenePaintStyle>;
  /** A control over the chart's right edge, which bars and totals clear. */
  edgeControl?: { left: number; top: number; bottom: number };
  maxPrice: number;
  measureTextWidth: (
    text: string,
    font: ITradingViewNativeChartSceneFont,
  ) => number;
  minPrice: number;
  plotLeft: number;
  plotWidth: number;
  pointer?: ITradingViewNativeLiquidationMapPointer;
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
    plotBackgroundCommands: [],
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
    const bars: ILiquidationMapBar[] = [];
    // The plot ends before a rail that covers its end.
    let plotEnd = plotLeft + plotWidth;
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
      } else if (column.target === 'strip') {
        commands = [];
        scene.stripCommands = commands;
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
        if (column.target === 'overlay') {
          scene.coveredRects.push(columnClip);
          plotEnd = Math.min(plotEnd, column.left);
        }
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
        // A rail needs its fill above the rail background but below its bars.
        const areaCommands =
          column.target === 'plot' ? scene.plotBackgroundCommands : commands;
        let areaIndex = areaCommands.length;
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

        // A bar under a control on the docked edge could be neither seen nor
        // pointed at: its row starts beside the control.
        const control = column.direction === 1 ? cornerControl : edgeControl;
        const controlEnd =
          (column.direction === 1 ? cornerControl?.right : edgeControl?.left) ??
          column.edgeX;
        const controlReach = (controlEnd - column.edgeX) * column.direction;
        const getBarInset = (bar: ILiquidationMapBar) =>
          control &&
          controlReach > 0 &&
          layout !== 'ribbons' &&
          bar.y < control.bottom &&
          bar.y + bar.slotHeight > control.top
            ? controlReach
            : 0;
        // The length a bar is drawn with, also the one a level had in the
        // snapshot before. Beside a control it shares the width that is left,
        // or half the column's, past the end of a narrow one.
        const getBarLength = (notionalUsd: number, inset: number) =>
          Math.max(
            MIN_BAR_LENGTH,
            (notionalUsd / largestNotional) *
              Math.max(column.width - inset, column.width / 2),
          );
        const getBarSegments = (bar: ILiquidationMapBar, inset: number) => {
          const edgeX = column.edgeX + column.direction * inset;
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
          const length = getBarLength(bucket.notionalUsd, inset);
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
                      ? edgeX + offset
                      : edgeX - offset - width,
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
              x: column.direction === 1 ? edgeX : edgeX - length,
            });
          }
          return segments;
        };

        const barLengths = new Map<ILiquidationMapBar, number>();
        for (const bar of bars) {
          let barLength = 0;
          const inset = getBarInset(bar);
          const edgeX = column.edgeX + column.direction * inset;
          for (const segment of getBarSegments(bar, inset)) {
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
              x: column.direction === 1 ? edgeX : edgeX - ISOLATED_STRIP_WIDTH,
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
            const previousLength = getBarLength(previousNotionalUsd, inset);
            const currentLength = getBarLength(bucket.notionalUsd, inset);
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
                  edgeX + column.direction * (barLength + NEW_LEVEL_DOT_OFFSET),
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
                  ? edgeX + previousLength
                  : edgeX - currentLength;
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
                  column.direction === 1 ? edgeX + 0.5 : edgeX - previousLength,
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
                const fill = cumulative.areaColors?.[path.side];
                customPaintStyles[areaPaintId] = fill
                  ? getPaintStyle(fill, 1)
                  : getPaintStyle(path.color, CUMULATIVE_AREA_OPACITY);
                areaCommands.splice(areaIndex, 0, {
                  customPaintId: areaPaintId,
                  kind: 'polygon',
                  paint: 'line',
                  points: [
                    { x: column.edgeX, y: points[0].y },
                    ...points,
                    { x: column.edgeX, y: points[points.length - 1].y },
                  ],
                });
                areaIndex += 1;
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
              // The price ends a side: past it, a total would read as the
              // amount of the other side's levels.
              const openEndY = path.side === 'long' ? paneTop : paneBottom;
              const sideEndY = hasReferencePrice
                ? clampY(referenceY)
                : openEndY;
              const amount = formatTradingViewNativeLiquidationMapUsd(
                path.total,
              );
              const text = column.isRail ? amount : `${path.label} ${amount}`;
              const textWidth = measureTextWidth(text, TOTAL_LABEL_FONT);
              const boxWidth =
                textWidth + TOTAL_LABEL_PADDING * 2 + TOTAL_LABEL_MARKER_WIDTH;
              // A narrow plot has no room for both: under the price button
              // sooner than without its start.
              const boxX =
                column.direction === 1
                  ? column.labelEdgeX
                  : Math.max(
                      column.labelEdgeX - boxWidth,
                      plotLeft + Math.min(0, plotWidth - boxWidth),
                    );
              let boxY =
                path.side === 'long'
                  ? paneBottom - TOTAL_LABEL_INSET - TOTAL_LABEL_HEIGHT
                  : paneTop + TOTAL_LABEL_INSET;
              if (
                cornerControl &&
                path.side === 'long' &&
                boxX < cornerControl.right &&
                boxY < cornerControl.bottom &&
                boxY + TOTAL_LABEL_HEIGHT > cornerControl.top
              ) {
                const aboveControl =
                  cornerControl.top - TOTAL_LABEL_INSET - TOTAL_LABEL_HEIGHT;
                const shortsTotalHeight = paths.some(
                  (other) => other.side === 'short',
                )
                  ? TOTAL_LABEL_INSET + TOTAL_LABEL_HEIGHT
                  : 0;
                // A very low pane may have no room for both totals above it.
                if (
                  aboveControl >=
                  Math.max(
                    paneTop + shortsTotalHeight,
                    sideEndY + TOTAL_LABEL_INSET,
                  )
                ) {
                  boxY = aboveControl;
                }
              }
              if (
                edgeControl &&
                boxX + boxWidth > edgeControl.left &&
                boxY < edgeControl.bottom &&
                boxY + TOTAL_LABEL_HEIGHT > edgeControl.top
              ) {
                // Off a control on the docked edge, towards the price, where
                // the pane has the room next to the other total.
                const space = TOTAL_LABEL_INSET + TOTAL_LABEL_HEIGHT;
                const taken = paths.length > 1 ? space : 0;
                const clearY =
                  path.side === 'long'
                    ? edgeControl.top - space
                    : edgeControl.bottom + TOTAL_LABEL_INSET;
                if (
                  path.side === 'long'
                    ? clearY >=
                      Math.max(paneTop + taken, sideEndY + TOTAL_LABEL_INSET)
                    : clearY + space <= Math.min(paneBottom - taken, sideEndY)
                ) {
                  boxY = clearY;
                }
              }
              const totalCommands: Extract<
                ITradingViewNativeChartSceneCommand,
                { kind: 'rect' | 'text' }
              >[] = [];
              if (props.backgroundColor) {
                const backgroundPaintId = `${paintIdPrefix}:totalBackground`;
                customPaintStyles[backgroundPaintId] = getPaintStyle(
                  props.backgroundColor,
                  TOTAL_LABEL_BACKGROUND_OPACITY,
                );
                totalCommands.push({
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
              totalCommands.push({
                customPaintId: markerPaintId,
                height: TOTAL_LABEL_HEIGHT,
                kind: 'rect',
                paint: 'line',
                width: TOTAL_LABEL_MARKER_WIDTH,
                x:
                  column.direction === 1
                    ? boxX
                    : boxX + boxWidth - TOTAL_LABEL_MARKER_WIDTH,
                y: boxY,
              });
              if (props.guideColor) {
                const textPaintId = `${paintIdPrefix}:totalText`;
                customPaintStyles[textPaintId] = getPaintStyle(
                  props.guideColor,
                  TOTAL_LABEL_TEXT_OPACITY,
                );
                totalCommands.push({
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
              labelCommands.push(...totalCommands);
              if (!column.isRail) {
                (scene.plotTotals ??= []).push({
                  commands: totalCommands,
                  // The other side's corner stays free also while that side
                  // has no total: it comes and goes with the price.
                  limitY:
                    path.side === 'short'
                      ? Math.min(
                          (cornerControl && boxX < cornerControl.right
                            ? Math.min(cornerControl.top, paneBottom)
                            : paneBottom) - TOTAL_LABEL_SPACE,
                          sideEndY,
                        )
                      : Math.max(
                          paneTop + TOTAL_LABEL_INSET,
                          sideEndY - TOTAL_LABEL_HEIGHT,
                        ),
                  rect: {
                    height: TOTAL_LABEL_HEIGHT,
                    width: boxWidth,
                    x: boxX,
                    y: boxY,
                  },
                  side: path.side,
                });
              }
            }
          }
        }

        if (pointerPosition && !scene.hover) {
          const { x, y: pointerY } = pointerPosition;
          let selected: ILiquidationMapBar | undefined;
          const distance = (x - column.edgeX) * column.direction;
          // Enter on a bar, then follow its column across shorter rows.
          const followColumn =
            pointerPosition.activeComponentId === map.id &&
            distance <= column.width;
          if (distance >= 0 && pointerY >= paneTop && pointerY < paneBottom) {
            for (const bar of bars) {
              const along = distance - getBarInset(bar);
              if (
                pointerY >= bar.y &&
                pointerY < bar.y + bar.slotHeight &&
                along >= 0 &&
                (along <= (barLengths.get(bar) ?? 0) ||
                  (followColumn && !selected))
              ) {
                selected = bar;
              }
            }
          }
          if (selected) {
            const { bucket, y, height } = selected;
            const length = barLengths.get(selected) ?? 0;
            const edgeX =
              column.edgeX + column.direction * getBarInset(selected);
            const tip = edgeX + column.direction * length;
            if (props.guideColor) {
              const outline = `${paintIdPrefix}:hoveredOutline`;
              customPaintStyles[outline] = getPaintStyle(
                bucket.side === 'long' ? longColor : shortColor,
                1,
                { drawStyle: 'stroke', strokeWidth: 1 },
              );
              commands.push({
                customPaintId: outline,
                height: height + 1,
                kind: 'rect',
                paint: 'line',
                width: length + 1,
                x: Math.min(edgeX, tip) - 0.5,
                y: y - 0.5,
              });
            }
            scene.hover = {
              // Stable across rows even when adjacent bars have different lengths.
              anchor: {
                x: column.edgeX + column.direction * column.width,
                y: y + height / 2,
              },
              bucket,
              componentId: map.id,
              groupIndex: activeGroupIndex,
              priceLow: bucket.priceLow,
              priceHigh: bucket.priceHigh,
              referencePrice,
              side,
              pane: {
                top: paneTop,
                bottom: paneBottom,
                left: plotLeft,
                right: plotLeft + plotWidth,
                priceY: hasReferencePrice ? referenceY : undefined,
              },
            };
          }
        }
        commands.push({ kind: 'restore' });
      }
    }
    // Without data, or with no level in view: totals never come without bars.
    if (map?.props.emptyNote && bars.length === 0) {
      const { emptyNote, layout } = map.props;
      // On the edge of the plot in every layout: there are no bars.
      const isLeft = layout !== 'axis' && map.props.side === 'left';
      const width =
        measureTextWidth(emptyNote.text, EMPTY_NOTE_FONT) +
        TOTAL_LABEL_PADDING * 2;
      // Wider than the plot, it loses its end: without its start, "No data"
      // would say the opposite.
      const x = isLeft
        ? plotLeft
        : Math.max(plotLeft, plotEnd - PRICE_BUTTON_SPACE - width);
      // Where the longs total sits, over a control in the corner if it can.
      let y = paneBottom - TOTAL_LABEL_SPACE;
      if (
        cornerControl &&
        x < cornerControl.right &&
        y < cornerControl.bottom
      ) {
        const aboveControl = cornerControl.top - TOTAL_LABEL_SPACE;
        if (aboveControl >= paneTop) y = Math.min(y, aboveControl);
      }
      const box = {
        customPaintId: `liquidationMap:${map.id}:emptyBackground`,
        height: TOTAL_LABEL_HEIGHT,
        kind: 'rect' as const,
        paint: 'background' as const,
        width,
        x,
        y,
      };
      const text = {
        customPaintId: `liquidationMap:${map.id}:emptyText`,
        font: EMPTY_NOTE_FONT,
        kind: 'text' as const,
        paint: 'axisText' as const,
        text: emptyNote.text,
        x: x + TOTAL_LABEL_PADDING,
        y: y + TOTAL_LABEL_HEIGHT / 2 + TOTAL_LABEL_BASELINE_OFFSET,
      };
      customPaintStyles[box.customPaintId] = getPaintStyle(
        emptyNote.backgroundColor,
        TOTAL_LABEL_BACKGROUND_OPACITY,
      );
      customPaintStyles[text.customPaintId] = getPaintStyle(emptyNote.color, 1);
      scene.plotCommands.push(box, text);
      // In place of the totals, it makes way for labels as they do.
      (scene.plotTotals ??= []).push({
        commands: [text],
        limitY: paneTop,
        rect: box,
      });
    }
  }
  return scene;
}

function overlaps(
  left: ITradingViewNativeChartSceneRect,
  right: ITradingViewNativeChartSceneRect,
) {
  'worklet';

  return (
    left.x < right.x + right.width &&
    left.x + left.width > right.x &&
    left.y < right.y + right.height &&
    left.y + left.height > right.y
  );
}

/**
 * Moves a total that a mark is drawn over towards the price, to the first
 * place clear of the marks, the lines and the candles, or of all but the
 * candles where they leave no room. It stays where there is no room at all.
 * The text without bars moves up in the same way, but only off lines and
 * their labels: candles and what marks them would move it with every drag.
 */
export function clearTradingViewNativeLiquidationMapTotals({
  getCandles,
  lines = [],
  marks,
  totals = [],
}: {
  /** What the candles between two x take, asked for once a total moves. */
  getCandles: (
    left: number,
    right: number,
  ) => ITradingViewNativeChartSceneRect[];
  /** Price lines and their labels: no total moves under one. */
  lines?: readonly ITradingViewNativeChartSceneRect[];
  marks: readonly ITradingViewNativeChartSceneRect[];
  totals?: readonly ITradingViewNativeLiquidationMapTotal[];
}) {
  'worklet';

  for (const { commands, limitY, rect, side } of totals) {
    const isShort = side === 'short';
    const other = totals.find((total) => total.side !== side)?.rect;
    const findY = (obstacles: readonly ITradingViewNativeChartSceneRect[]) => {
      let { y } = rect;
      while (
        isShort
          ? y + TOTAL_LABEL_SPACE <= Math.min(limitY, other?.y ?? limitY)
          : y >= Math.max(limitY, other?.y ?? limitY) + TOTAL_LABEL_SPACE
      ) {
        const place = { ...rect, y };
        const obstacle = obstacles.find((item) => overlaps(place, item));
        if (!obstacle) return y;
        y = isShort
          ? obstacle.y + obstacle.height + TOTAL_LABEL_INSET
          : obstacle.y - TOTAL_LABEL_SPACE;
      }
      return undefined;
    };
    const movers = side ? marks : lines;
    if (movers.some((mark) => overlaps(rect, mark))) {
      const taken = [...movers, ...lines];
      const y =
        (side &&
          findY([...taken, ...getCandles(rect.x, rect.x + rect.width)])) ??
        findY(taken) ??
        rect.y;
      for (const command of commands) command.y += y - rect.y;
      rect.y = y;
    }
  }
}
