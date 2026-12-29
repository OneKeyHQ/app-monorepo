import type {
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapBucketGroup,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { isTradingViewNativeLiquidationMapBucketOpen } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/liquidationMapScene';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSide,
  IHydromancerLiquidationMapSnapshot,
} from '@onekeyhq/shared/types/hyperliquid';

import type { IntlShape } from 'react-intl';

export type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSide,
  IHydromancerLiquidationMapSnapshot,
};

function getLevelTierNotionalUsd(
  side: IHydromancerLiquidationMapSide,
  index: number,
  tierCount: number,
) {
  const tiers: number[] = [];
  for (let tier = 0; tier < tierCount; tier += 1) {
    const value = Number(side[`t${tier}`]?.[index] ?? 0);
    tiers.push(Number.isFinite(value) && value > 0 ? value : 0);
  }
  return tiers;
}

function getLevelNotionalUsd(tiers: readonly number[]) {
  let notionalUsd = 0;
  for (const value of tiers) notionalUsd += value;
  return notionalUsd;
}

/** Notional of each level of a map, by group size, side and level. */
function getLevelNotionalIndex(map: IHydromancerLiquidationMap) {
  const index = new Map<string, number>();
  for (const [groupSize, group] of Object.entries(map.groups)) {
    if (group) {
      for (const side of ['long', 'short'] as const) {
        const levels = group[side];
        levels.k.forEach((level, levelIndex) => {
          index.set(
            `${groupSize}:${side}:${level}`,
            getLevelNotionalUsd(
              getLevelTierNotionalUsd(levels, levelIndex, map.tiers.length),
            ),
          );
        });
      }
    }
  }
  return index;
}

export interface IPerpLiquidationMapBucketGroup extends ITradingViewNativeLiquidationMapBucketGroup {
  /** Grid steps per bucket. */
  groupSize: number;
  /** Width of a bucket as the source names it, e.g. `0.1%`. */
  sizeLabel: string;
}

/**
 * A coarse group can hold longs and shorts in the one range across the
 * snapshot's mark. Longs are liquidated below the mark and shorts above it,
 * so there each side keeps its own part: drawn whole, the two bars would
 * cover each other and the pointer could reach only one of them.
 */
function splitSharedRangeAtMark(
  buckets: ITradingViewNativeLiquidationMapBucket[],
  markPrice: number,
): ITradingViewNativeLiquidationMapBucket[] {
  const isAcrossMark = (bucket: ITradingViewNativeLiquidationMapBucket) =>
    bucket.priceLow < markPrice && markPrice < bucket.priceHigh;
  const sidesAcrossMark = new Set(
    buckets.filter(isAcrossMark).map((bucket) => bucket.side),
  );
  if (sidesAcrossMark.size < 2) return buckets;
  return buckets.map((bucket) => {
    if (!isAcrossMark(bucket)) return bucket;
    return bucket.side === 'long'
      ? { ...bucket, priceHigh: markPrice }
      : { ...bucket, priceLow: markPrice };
  });
}

/**
 * The map at every group size, finest first, as price ranges the chart draws.
 * With the previous snapshot's map, each range also carries what it held then.
 */
export function getPerpLiquidationMapBucketGroups(
  map: IHydromancerLiquidationMap,
  previousMap?: IHydromancerLiquidationMap,
): IPerpLiquidationMapBucketGroup[] {
  const levelWidth = Number(map.grid.levelWidth);
  if (!Number.isFinite(levelWidth) || levelWidth <= 0) return [];
  const step = Math.log1p(levelWidth);
  const markPrice = Number(map.markAtSnapshot);
  // Levels only line up on the same grid.
  const previousLevels =
    previousMap && previousMap.grid.levelWidth === map.grid.levelWidth
      ? getLevelNotionalIndex(previousMap)
      : undefined;
  return map.grid.groupSizes
    .toSorted((left, right) => left - right)
    .flatMap((groupSize) => {
      const group = map.groups[String(groupSize)];
      if (!group || !Number.isInteger(groupSize) || groupSize <= 0) return [];
      const levelBuckets = (['long', 'short'] as const).flatMap((side) => {
        const levels = group[side];
        return levels.k.flatMap((level, index) => {
          const tierNotionalUsd = getLevelTierNotionalUsd(
            levels,
            index,
            map.tiers.length,
          );
          const notionalUsd = getLevelNotionalUsd(tierNotionalUsd);
          return Number.isInteger(level) &&
            Number.isFinite(notionalUsd) &&
            notionalUsd > 0
            ? [
                {
                  priceLow: Math.exp(level * step),
                  priceHigh: Math.exp((level + groupSize) * step),
                  side,
                  notionalUsd,
                  positionCount: levels.count[index],
                  isolatedUsd: Number(levels.iso[index]),
                  tierNotionalUsd,
                  ...(previousLevels
                    ? {
                        previousNotionalUsd:
                          previousLevels.get(`${groupSize}:${side}:${level}`) ??
                          0,
                      }
                    : {}),
                },
              ]
            : [];
        });
      });
      const buckets = splitSharedRangeAtMark(levelBuckets, markPrice);
      return buckets.length > 0
        ? [
            {
              buckets,
              groupSize,
              priceRatio: Math.exp(groupSize * step),
              // The width the source names: 0.05% per grid step.
              sizeLabel: `${Number(
                (groupSize * levelWidth * 100).toPrecision(6),
              )}%`,
            },
          ]
        : [];
    });
}

export type IPerpLiquidationMapSide =
  ITradingViewNativeLiquidationMapBucket['side'];

/** How the two cumulative totals of a comparison relate. */
export type IPerpLiquidationMapVerdict =
  | { type: 'balanced' }
  | { type: 'only'; side: IPerpLiquidationMapSide }
  | { type: 'more'; side: IPerpLiquidationMapSide; ratio: number };

/** A candle of the chart; `t` is when it opened, in seconds. */
export interface IPerpLiquidationMapCandle {
  h: number;
  l: number;
  t: number;
}

/**
 * The lowest and highest price since a snapshot was taken. The positions of
 * a range the price went through are gone, so no total counts them.
 */
export interface IPerpLiquidationMapTradedPriceRange {
  low: number;
  high: number;
  /** The candle the snapshot was taken in, as the map first saw it. */
  snapshotCandle?: IPerpLiquidationMapCandle;
}

/**
 * The start of the minute a snapshot was taken in, in seconds. Candles that
 * opened then or later count as opened since the snapshot: none is shorter.
 */
export function getPerpLiquidationMapSnapshotStart(asOf: number) {
  return Math.floor(asOf / 60_000) * 60;
}

/**
 * Adds to `range` the prices since its snapshot was taken (`asOf`, in
 * milliseconds): `prices`, and those `candles`, oldest first, show, which also
 * cover the time the map was off. A candle that opened before the snapshot does
 * not tell which of its prices came later, so only a high or low it reached
 * since the map first saw it counts.
 */
export function extendPerpLiquidationMapTradedRange<
  T extends IPerpLiquidationMapTradedPriceRange,
>({
  asOf,
  candles,
  prices,
  range,
}: {
  asOf: number;
  candles: readonly IPerpLiquidationMapCandle[];
  prices: readonly number[];
  range: T;
}): T {
  const start = getPerpLiquidationMapSnapshotStart(asOf);
  let { snapshotCandle } = range;
  let high = Math.max(range.high, ...prices);
  let low = Math.min(range.low, ...prices);
  for (let index = candles.length - 1; index >= 0; index -= 1) {
    const candle = candles[index];
    if (candle.t < start) {
      if (snapshotCandle?.t !== candle.t) snapshotCandle = candle;
      if (candle.h > snapshotCandle.h) high = Math.max(high, candle.h);
      if (candle.l < snapshotCandle.l) low = Math.min(low, candle.l);
      break;
    }
    high = Math.max(high, candle.h);
    low = Math.min(low, candle.l);
  }
  return high === range.high &&
    low === range.low &&
    snapshotCandle === range.snapshotCandle
    ? range
    : { ...range, high, low, snapshotCandle };
}

/** What the hover card says about one price range of the map. */
export interface IPerpLiquidationMapCardData {
  priceLow: number;
  priceHigh: number;
  /**
   * The positions liquidated on the way from the current price to the range:
   * the range's own side, or longs below the price and shorts above it where
   * the range is empty. Unknown without a current price.
   */
  side?: IPerpLiquidationMapSide;
  /** Distance of the middle of the range from the current price, in percent. */
  distancePercent?: number;
  /** What the range itself holds; none where nobody is liquidated. */
  bucket?: {
    notionalUsd: number;
    positionCount?: number;
    /** The share of the notional held on isolated margin, 0 to 1. */
    isolatedShare?: number;
  };
  /** Notional of `side` liquidated between the current price and the range, inclusive. */
  cumulativeUsd: number;
  /**
   * The same distance on the other side of the current price. Left out when
   * neither side has anything to compare.
   */
  mirror?: {
    price: number;
    side: IPerpLiquidationMapSide;
    /** Notional of this side liquidated between the current price and `price`. */
    cumulativeUsd: number;
    verdict: IPerpLiquidationMapVerdict;
  };
}

// Two totals closer than this ratio count as balanced.
const BALANCED_RATIO = 1.1;

/**
 * Describes a hovered price range the way Hydromancer's own chart does. Its
 * numbers were checked against that chart on the BTC map of 2026-12-01.
 */
export function getPerpLiquidationMapCardData({
  buckets,
  range,
  referencePrice,
  tradedPriceRange,
}: {
  buckets: readonly ITradingViewNativeLiquidationMapBucket[];
  range: {
    priceLow: number;
    priceHigh: number;
    bucket?: ITradingViewNativeLiquidationMapBucket;
  };
  /** The current price. */
  referencePrice?: number;
  /** The lowest and highest price since the snapshot. */
  tradedPriceRange?: IPerpLiquidationMapTradedPriceRange;
}): IPerpLiquidationMapCardData {
  const { bucket, priceHigh, priceLow } = range;
  const middlePrice = (priceLow + priceHigh) / 2;
  let currentPrice: number | undefined;
  let distancePercent: number | undefined;
  let mirrorPrice: number | undefined;
  if (
    referencePrice !== undefined &&
    Number.isFinite(referencePrice) &&
    referencePrice > 0
  ) {
    currentPrice = referencePrice;
    distancePercent = ((middlePrice - referencePrice) / referencePrice) * 100;
    mirrorPrice = 2 * referencePrice - middlePrice;
  }
  let side = bucket?.side;
  if (!side && distancePercent !== undefined) {
    side = distancePercent < 0 ? 'long' : 'short';
  }

  let cumulativeUsd = 0;
  let mirrorUsd = 0;
  for (const other of buckets) {
    if (
      side &&
      Number.isFinite(other.notionalUsd) &&
      other.notionalUsd > 0 &&
      // As the map's cumulative curve counts: a range the price already went
      // through has no positions left, on either side.
      isTradingViewNativeLiquidationMapBucketOpen(
        other,
        currentPrice,
        tradedPriceRange,
      )
    ) {
      if (other.side === side) {
        const isOnTheWay =
          side === 'long'
            ? other.priceLow >= priceLow
            : other.priceHigh <= priceHigh;
        if (isOnTheWay) cumulativeUsd += other.notionalUsd;
      } else if (mirrorPrice !== undefined && mirrorPrice > 0) {
        // A bucket counts once it starts before the mirror price.
        const isOnTheWay =
          other.side === 'long'
            ? other.priceHigh > mirrorPrice
            : other.priceLow < mirrorPrice;
        if (isOnTheWay) mirrorUsd += other.notionalUsd;
      }
    }
  }

  const data: IPerpLiquidationMapCardData = {
    priceLow,
    priceHigh,
    side,
    distancePercent,
    cumulativeUsd,
  };
  if (bucket) {
    data.bucket = {
      notionalUsd: bucket.notionalUsd,
      positionCount:
        bucket.positionCount !== undefined &&
        Number.isFinite(bucket.positionCount)
          ? Math.round(bucket.positionCount)
          : undefined,
      isolatedShare:
        bucket.isolatedUsd !== undefined &&
        Number.isFinite(bucket.isolatedUsd) &&
        bucket.notionalUsd > 0
          ? Math.min(1, Math.max(0, bucket.isolatedUsd / bucket.notionalUsd))
          : undefined,
    };
  }
  if (
    side &&
    mirrorPrice !== undefined &&
    mirrorPrice > 0 &&
    cumulativeUsd + mirrorUsd > 0
  ) {
    const mirrorSide = side === 'long' ? 'short' : 'long';
    let verdict: IPerpLiquidationMapVerdict = { type: 'balanced' };
    if (cumulativeUsd <= 0 || mirrorUsd <= 0) {
      verdict = { type: 'only', side: cumulativeUsd > 0 ? side : mirrorSide };
    } else {
      const ratio =
        Math.max(cumulativeUsd, mirrorUsd) / Math.min(cumulativeUsd, mirrorUsd);
      if (ratio >= BALANCED_RATIO) {
        verdict = {
          type: 'more',
          side: cumulativeUsd > mirrorUsd ? side : mirrorSide,
          ratio,
        };
      }
    }
    data.mirror = {
      price: mirrorPrice,
      side: mirrorSide,
      cumulativeUsd: mirrorUsd,
      verdict,
    };
  }
  return data;
}

/** A dollar amount at three significant digits: `$93.3K`, `$4.86M`. */
export function formatPerpLiquidationMapUsd(value: number) {
  if (!Number.isFinite(value) || value < 0) return '--';
  // Rounded before the unit is picked, so 999,950 reads $1M, not $1000K.
  const rounded = Number(value.toPrecision(3));
  const unit = (
    [
      [1e12, 'T'],
      [1e9, 'B'],
      [1e6, 'M'],
      [1e3, 'K'],
    ] as const
  ).find(([divisor]) => rounded >= divisor);
  return unit
    ? `$${Number((rounded / unit[0]).toPrecision(3))}${unit[1]}`
    : `$${rounded}`;
}

/** A distance from the current price: `+2.83%`, `-0.42%`. */
export function formatPerpLiquidationMapPercent(percent: number) {
  const text = Math.abs(percent).toFixed(2);
  if (Number(text) === 0) return `${text}%`;
  return `${percent > 0 ? '+' : '-'}${text}%`;
}

const wholePriceFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
});
const fractionalPriceFormat = new Intl.NumberFormat('en-US', {
  maximumSignificantDigits: 5,
});

/**
 * A bound of a price range: whole numbers from 10,000 up, five significant
 * digits below, so the two bounds of a narrow range still read apart.
 */
export function formatPerpLiquidationMapPrice(price: number) {
  if (!Number.isFinite(price)) return '--';
  return (
    Math.abs(price) >= 10_000 ? wholePriceFormat : fractionalPriceFormat
  ).format(price);
}

export const PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS: Required<IPerpsLiquidationMapSettings> =
  {
    layout: 'dock',
    side: 'right',
    grouping: 'auto',
    cumulative: true,
    cumulativeStyle: 'area',
    widthPercent: 30,
    tooltip: true,
    whatIf: false,
    changes: false,
  };

/** The widths on offer: the longest bar as a share of the chart width. */
export const PERP_LIQUIDATION_MAP_WIDTH_PERCENTS: readonly number[] = [
  10, 15, 20, 25, 30, 40, 50, 60,
];

// Keep only current settings so retired options do not get saved again.
export function getPerpLiquidationMapOverrides(
  settings: IPerpsLiquidationMapSettings | undefined,
): IPerpsLiquidationMapSettings | undefined {
  if (!settings) return undefined;
  const overrides: IPerpsLiquidationMapSettings = {};
  for (const key of Object.keys(
    PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS,
  ) as (keyof IPerpsLiquidationMapSettings)[]) {
    const value = settings[key];
    if (value !== undefined) {
      Object.assign(overrides, { [key]: value });
    }
  }
  // The legacy price axis always rendered on the right, ignoring the saved side.
  if (overrides.layout === 'axis') {
    overrides.layout = 'rail';
    overrides.side = 'right';
  }
  return overrides;
}

/** The saved settings over the defaults. */
export function getPerpLiquidationMapSettings(
  settings: IPerpsLiquidationMapSettings | undefined,
): Required<IPerpsLiquidationMapSettings> {
  const resolved = {
    ...PERP_LIQUIDATION_MAP_DEFAULT_SETTINGS,
    ...getPerpLiquidationMapOverrides(settings),
  };
  // A width saved before the offer changed moves to the nearest one on it.
  resolved.widthPercent = PERP_LIQUIDATION_MAP_WIDTH_PERCENTS.reduce(
    (nearest, option) =>
      Math.abs(option - resolved.widthPercent) <
      Math.abs(nearest - resolved.widthPercent)
        ? option
        : nearest,
  );
  return resolved;
}

/** What a move of the price to a what-if price would liquidate. */
export interface IPerpLiquidationMapWhatIf {
  side: IPerpLiquidationMapSide;
  distancePercent: number;
  notionalUsd: number;
  positionCount: number;
}

export function getPerpLiquidationMapWhatIf({
  buckets,
  price,
  referencePrice,
  tradedPriceRange,
}: {
  buckets: readonly ITradingViewNativeLiquidationMapBucket[];
  price: number;
  /** The current price. */
  referencePrice: number;
  /** The lowest and highest price since the snapshot. */
  tradedPriceRange?: IPerpLiquidationMapTradedPriceRange;
}): IPerpLiquidationMapWhatIf | undefined {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(referencePrice) ||
    referencePrice <= 0
  ) {
    return undefined;
  }
  const side: IPerpLiquidationMapSide =
    price >= referencePrice ? 'short' : 'long';
  let notionalUsd = 0;
  let positionCount = 0;
  for (const bucket of buckets) {
    // A range counts once the price reaches into it.
    const isReached =
      side === 'short' ? bucket.priceLow < price : bucket.priceHigh > price;
    if (
      bucket.side === side &&
      isReached &&
      // A price that has not moved liquidates nothing, also inside a range.
      price !== referencePrice &&
      // On the way from the current price, and not already gone through.
      isTradingViewNativeLiquidationMapBucketOpen(
        bucket,
        referencePrice,
        tradedPriceRange,
      ) &&
      Number.isFinite(bucket.notionalUsd) &&
      bucket.notionalUsd > 0
    ) {
      notionalUsd += bucket.notionalUsd;
      positionCount += Math.round(bucket.positionCount ?? 0);
    }
  }
  return {
    side,
    distancePercent: ((price - referencePrice) / referencePrice) * 100,
    notionalUsd,
    positionCount,
  };
}

export function formatPerpLiquidationMapWhatIfLabel(
  intl: IntlShape,
  price: number,
  whatIf: IPerpLiquidationMapWhatIf,
) {
  const percent = Math.abs(whatIf.distancePercent).toFixed(1);
  let sign = '';
  if (Number(percent) !== 0) sign = whatIf.distancePercent > 0 ? '+' : '-';
  return intl.formatMessage(
    {
      id:
        whatIf.side === 'long'
          ? ETranslations.perp_liquidation_map_what_if_longs__desc
          : ETranslations.perp_liquidation_map_what_if_shorts__desc,
    },
    {
      price: formatPerpLiquidationMapPrice(price),
      change: `${sign}${percent}%`,
      amount: formatPerpLiquidationMapUsd(whatIf.notionalUsd),
      count: whatIf.positionCount,
    },
  );
}

/**
 * The what-if label, then what it shrinks to where it does not fit: first
 * without the price and its distance, which the axis shows beside the line,
 * then without the position count, and last the amount alone. Every language
 * writes the label as `price → amount · count`, so the side stays with the
 * whole amount until only the amount is left.
 */
export function formatPerpLiquidationMapWhatIfLabels(
  intl: IntlShape,
  price: number,
  whatIf: IPerpLiquidationMapWhatIf,
) {
  const label = formatPerpLiquidationMapWhatIfLabel(intl, price, whatIf);
  const withCount = label.split('→')[1]?.trim() || label;
  const [withoutCount] = withCount.split(' · ');
  const amount = formatPerpLiquidationMapUsd(whatIf.notionalUsd);
  return [...new Set([label, withCount, withoutCount, amount])];
}

/** Whole minutes between two snapshots, and from `now` to the next one. */
export function getPerpLiquidationMapSnapshotMinutes(
  snapshot: IHydromancerLiquidationMapSnapshot,
  now: number,
) {
  return {
    interval: Math.max(
      1,
      Math.round((snapshot.nextAtEstimate - snapshot.asOf) / 60_000),
    ),
    untilNext: Math.max(1, Math.ceil((snapshot.nextAtEstimate - now) / 60_000)),
  };
}
