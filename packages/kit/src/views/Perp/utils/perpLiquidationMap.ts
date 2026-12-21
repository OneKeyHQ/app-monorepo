import type {
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapBucketGroup,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { isTradingViewNativeLiquidationMapBucketOpen } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/liquidationMapScene';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

/**
 * One side of a liquidation map, column by column: entry `i` of every array
 * describes the same price level.
 */
export type IHydromancerLiquidationMapSide = {
  /** Index of the level on the price grid. */
  k: number[];
  /** Open positions liquidated in the level. */
  count: number[];
  /** Notional of the level held on isolated margin, in whole USD. */
  iso: string[];
  /** Notional of the largest position in the level, in whole USD. */
  max: string[];
} & {
  /** Notional of the level, in whole USD, per position size tier (`tiers`). */
  [tier: `t${number}`]: string[] | undefined;
};

/**
 * Hydromancer's liquidation map of one market, as its Charts frontend API
 * served it on 2026-12-01 (`/frontend/v1/liquidation-map/{revision}/map/{market}.json`).
 *
 * Level `k` of group size `g` covers prices from `(1 + levelWidth) ** k` up to
 * `(1 + levelWidth) ** (k + g)`.
 */
export interface IHydromancerLiquidationMap {
  market: string;
  revision: string;
  grid: {
    /** Width of one grid step as a share of price: `0.0005` is 0.05%. */
    levelWidth: string;
    /** Grid steps per level in each entry of `groups`. */
    groupSizes: number[];
  };
  szDecimals: number;
  collateral: string;
  markAtSnapshot: string;
  /** Lower bound of each position size tier, in USD. */
  tiers: string[];
  /** The same map at every group size, keyed by the size. */
  groups: Record<
    string,
    | {
        long: IHydromancerLiquidationMapSide;
        short: IHydromancerLiquidationMapSide;
      }
    | undefined
  >;
}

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
 * Adds to `range` the prices since its snapshot was taken (`asOf`, in
 * milliseconds): `prices`, and those `candles`, oldest first, show, which also
 * cover the time the map was off. The candle the snapshot was taken in does not
 * tell which of its prices came later, so only a high or low it reached since
 * the map first saw it counts.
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
  let { snapshotCandle } = range;
  let high = Math.max(range.high, ...prices);
  let low = Math.min(range.low, ...prices);
  for (let index = candles.length - 1; index >= 0; index -= 1) {
    const candle = candles[index];
    if (candle.t * 1000 < asOf) {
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
 * Hydromancer's snapshot index, as its Charts frontend API served it on
 * 2026-12-01 (`/frontend/v1/liquidation-map/snapshot`), without the revision
 * of each market.
 */
export interface IHydromancerLiquidationMapSnapshot {
  snapshotId: string;
  /** When the maps were taken, in epoch milliseconds. */
  asOf: number;
  /** When the next maps are expected, in epoch milliseconds. */
  nextAtEstimate: number;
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

const MOCK_SNAPSHOT_INTERVAL_MS = 12 * 60 * 1000;

/** The mock's snapshot clock: one every 12 minutes, as the real one. */
export function getMockPerpLiquidationMapSnapshot(
  now: number,
): IHydromancerLiquidationMapSnapshot {
  const asOf =
    Math.floor(now / MOCK_SNAPSHOT_INTERVAL_MS) * MOCK_SNAPSHOT_INTERVAL_MS;
  return {
    snapshotId: `mock.${asOf}`,
    asOf,
    nextAtEstimate: asOf + MOCK_SNAPSHOT_INTERVAL_MS,
  };
}

const MOCK_LEVEL_WIDTH = 0.0005;
const MOCK_GROUP_SIZES = [1, 2, 5, 10, 20, 50];
const MOCK_TIERS = [0, 5000, 100_000, 1_000_000];
// Levels on each side of the mark price: about 8% of price per side.
const MOCK_LEVELS_PER_SIDE = 160;
const MOCK_PEAK_NOTIONAL_USD = 6_000_000;
// Distance from the mark price, in percent, where liquidations of common
// leverage tiers (50x, 40x, 25x, 20x) cluster.
const MOCK_CLUSTER_DISTANCES_PCT = [1.8, 2.3, 3.8, 4.8];
const MOCK_CLUSTER_WIDTH_PCT = 0.25;
// The map stays put while the price moves within half of this many levels
// (1% of price), so snapshots can be compared level by level.
const MOCK_ANCHOR_STEP_LEVELS = 20;
// Between two snapshots, about this share of levels grows and as many shrink.
const MOCK_CHANGED_SHARE = 0.12;

function hashText(text: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619);
  }
  return hash >>> 0;
}

// mulberry32: a small seeded generator, so one coin always gets the same map.
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface IMockLevel {
  count: number;
  isolatedUsd: number;
  largestUsd: number;
  level: number;
  notionalUsd: number;
  /** `notionalUsd` by position size tier (`MOCK_TIERS`). */
  tierUsd: number[];
}

function getMockTier(notionalUsd: number) {
  let tier = 0;
  MOCK_TIERS.forEach((tierStart, index) => {
    if (notionalUsd >= tierStart) tier = index;
  });
  return tier;
}

// The largest position sits in its own tier; the rest of the level spreads
// over the smaller tiers, so most bars stack two or three shades.
function splitMockTiers({
  largestUsd,
  notionalUsd,
  weights,
}: {
  largestUsd: number;
  notionalUsd: number;
  weights: number[];
}) {
  const tierUsd = MOCK_TIERS.map(() => 0);
  const topTier = getMockTier(largestUsd);
  tierUsd[topTier] += largestUsd;
  let weightSum = 0;
  for (let tier = 0; tier <= topTier; tier += 1) weightSum += weights[tier];
  const rest = Math.max(0, notionalUsd - largestUsd);
  for (let tier = 0; tier <= topTier; tier += 1) {
    tierUsd[tier] += (rest * weights[tier]) / weightSum;
  }
  return tierUsd;
}

function scaleMockLevel(level: IMockLevel, scale: number): IMockLevel {
  return {
    ...level,
    count: Math.max(1, Math.round(level.count * scale)),
    isolatedUsd: level.isolatedUsd * scale,
    largestUsd: level.largestUsd * Math.min(1, scale),
    notionalUsd: level.notionalUsd * scale,
    tierUsd: level.tierUsd.map((value) => value * scale),
  };
}

function toMockSide(levels: IMockLevel[]): IHydromancerLiquidationMapSide {
  const side: IHydromancerLiquidationMapSide = {
    k: levels.map(({ level }) => level),
    count: levels.map(({ count }) => count),
    iso: levels.map(({ isolatedUsd }) => Math.round(isolatedUsd).toString()),
    max: levels.map(({ largestUsd }) => Math.round(largestUsd).toString()),
  };
  MOCK_TIERS.forEach((_, tier) => {
    side[`t${tier}`] = levels.map(({ tierUsd }) =>
      Math.round(tierUsd[tier]).toString(),
    );
  });
  return side;
}

function groupMockLevels(levels: IMockLevel[], groupSize: number) {
  const grouped = new Map<number, IMockLevel>();
  for (const level of levels) {
    const key = Math.floor(level.level / groupSize) * groupSize;
    const current = grouped.get(key);
    grouped.set(
      key,
      current
        ? {
            count: current.count + level.count,
            isolatedUsd: current.isolatedUsd + level.isolatedUsd,
            largestUsd: Math.max(current.largestUsd, level.largestUsd),
            level: key,
            notionalUsd: current.notionalUsd + level.notionalUsd,
            tierUsd: current.tierUsd.map(
              (value, tier) => value + level.tierUsd[tier],
            ),
          }
        : { ...level, level: key },
    );
  }
  return [...grouped.values()].toSorted(
    (left, right) => left.level - right.level,
  );
}

/**
 * Mock data in the shape of the real map, deterministic per coin. It stands in
 * until the backend serves Hydromancer's map.
 *
 * The levels stay where they are while the price moves less than half a
 * percent from where the map was laid out, and each snapshot (`snapshotId`)
 * grows, shrinks, adds and drops a few of them, as real snapshots do.
 */
export function getMockPerpLiquidationMap({
  coin,
  markPrice,
  snapshotId,
}: {
  coin: string;
  markPrice: number;
  snapshotId?: string;
}): IHydromancerLiquidationMap {
  const random = createRandom(hashText(coin));
  const change = createRandom(hashText(`${coin}:${snapshotId ?? ''}`));
  const markLevel = Math.log(markPrice) / Math.log1p(MOCK_LEVEL_WIDTH);
  const anchorLevel =
    Math.round(markLevel / MOCK_ANCHOR_STEP_LEVELS) * MOCK_ANCHOR_STEP_LEVELS;
  const sides = { long: [] as IMockLevel[], short: [] as IMockLevel[] };
  for (const side of ['short', 'long'] as const) {
    // Each side leans on its own clusters, as the two books never mirror.
    const clusterWeights = MOCK_CLUSTER_DISTANCES_PCT.map(
      () => 0.3 + random() * 0.7,
    );
    for (let index = 0; index < MOCK_LEVELS_PER_SIDE; index += 1) {
      const distancePct = (index + 0.5) * MOCK_LEVEL_WIDTH * 100;
      let weight = 0.04 * Math.exp(-distancePct / 4);
      MOCK_CLUSTER_DISTANCES_PCT.forEach((clusterPct, clusterIndex) => {
        const offset = (distancePct - clusterPct) / MOCK_CLUSTER_WIDTH_PCT;
        weight +=
          (clusterWeights[clusterIndex] ?? 0) *
          Math.exp(-0.5 * offset * offset);
      });
      // A fixed number of draws per level keeps every level's numbers the
      // same from one call to the next.
      const notionalUsd =
        MOCK_PEAK_NOTIONAL_USD * weight * (0.35 + random() * 0.65);
      const isolatedShare = random();
      const isQuiet = random() <= 0.12;
      const tierWeights = MOCK_TIERS.map(() => 0.2 + random());
      // About $30K a position, as on the provider's BTC map.
      const count = Math.max(1, Math.round(notionalUsd / 30_000));
      const largestUsd = notionalUsd / Math.sqrt(count);
      let level: IMockLevel | undefined = {
        count,
        isolatedUsd: notionalUsd * isolatedShare,
        largestUsd,
        level: side === 'short' ? anchorLevel + index : anchorLevel - 1 - index,
        notionalUsd,
        tierUsd: splitMockTiers({
          largestUsd,
          notionalUsd,
          weights: tierWeights,
        }),
      };
      const roll = change();
      const amount = change();
      if (isQuiet) {
        // A quiet level now and then, so the map is not one solid block; a
        // snapshot fills a few of them.
        level = roll < 0.25 ? scaleMockLevel(level, 0.3) : undefined;
      } else if (roll < MOCK_CHANGED_SHARE) {
        level = scaleMockLevel(level, 1.25 + amount * 0.6);
      } else if (roll < MOCK_CHANGED_SHARE * 2) {
        level = scaleMockLevel(level, 0.35 + amount * 0.45);
      } else if (roll < MOCK_CHANGED_SHARE * 2 + 0.02) {
        level = undefined;
      }
      // Nothing is liquidated on the far side of the price it was taken at.
      if (
        level &&
        (side === 'short'
          ? level.level >= markLevel
          : level.level + 1 <= markLevel)
      ) {
        sides[side].push(level);
      }
    }
  }
  const groups: IHydromancerLiquidationMap['groups'] = {};
  for (const groupSize of MOCK_GROUP_SIZES) {
    groups[String(groupSize)] = {
      long: toMockSide(groupMockLevels(sides.long, groupSize)),
      short: toMockSide(groupMockLevels(sides.short, groupSize)),
    };
  }
  return {
    market: coin,
    revision: `mock.${coin}.${snapshotId ?? ''}`,
    grid: {
      levelWidth: MOCK_LEVEL_WIDTH.toString(),
      groupSizes: MOCK_GROUP_SIZES,
    },
    szDecimals: 0,
    collateral: 'USDC',
    markAtSnapshot: Number(markPrice.toPrecision(8)).toString(),
    tiers: MOCK_TIERS.map(String),
    groups,
  };
}
