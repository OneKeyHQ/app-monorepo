import type {
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapBucketGroup,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';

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

function getLevelNotionalUsd(
  side: IHydromancerLiquidationMapSide,
  index: number,
  tierCount: number,
) {
  let notionalUsd = 0;
  for (let tier = 0; tier < tierCount; tier += 1) {
    notionalUsd += Number(side[`t${tier}`]?.[index] ?? 0);
  }
  return notionalUsd;
}

export interface IPerpLiquidationMapBucketGroup extends ITradingViewNativeLiquidationMapBucketGroup {
  /** Width of a bucket as the source names it, e.g. `0.1%`. */
  sizeLabel: string;
}

/** The map at every group size, finest first, as price ranges the chart draws. */
export function getPerpLiquidationMapBucketGroups(
  map: IHydromancerLiquidationMap,
): IPerpLiquidationMapBucketGroup[] {
  const levelWidth = Number(map.grid.levelWidth);
  if (!Number.isFinite(levelWidth) || levelWidth <= 0) return [];
  const step = Math.log1p(levelWidth);
  return map.grid.groupSizes
    .toSorted((left, right) => left - right)
    .flatMap((groupSize) => {
      const group = map.groups[String(groupSize)];
      if (!group || !Number.isInteger(groupSize) || groupSize <= 0) return [];
      const buckets = (['long', 'short'] as const).flatMap((side) => {
        const levels = group[side];
        return levels.k.flatMap((level, index) => {
          const notionalUsd = getLevelNotionalUsd(
            levels,
            index,
            map.tiers.length,
          );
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
                },
              ]
            : [];
        });
      });
      return buckets.length > 0
        ? [
            {
              buckets,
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
}: {
  buckets: readonly ITradingViewNativeLiquidationMapBucket[];
  range: {
    priceLow: number;
    priceHigh: number;
    bucket?: ITradingViewNativeLiquidationMapBucket;
  };
  /** The current price. */
  referencePrice?: number;
}): IPerpLiquidationMapCardData {
  const { bucket, priceHigh, priceLow } = range;
  const middlePrice = (priceLow + priceHigh) / 2;
  let distancePercent: number | undefined;
  let mirrorPrice: number | undefined;
  if (
    referencePrice !== undefined &&
    Number.isFinite(referencePrice) &&
    referencePrice > 0
  ) {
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
    if (side && Number.isFinite(other.notionalUsd) && other.notionalUsd > 0) {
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
}

function toMockSide(levels: IMockLevel[]): IHydromancerLiquidationMapSide {
  const side: IHydromancerLiquidationMapSide = {
    k: levels.map(({ level }) => level),
    count: levels.map(({ count }) => count),
    iso: levels.map(({ isolatedUsd }) => Math.round(isolatedUsd).toString()),
    max: levels.map(({ largestUsd }) => Math.round(largestUsd).toString()),
  };
  MOCK_TIERS.forEach((tierStart, tier) => {
    const tierEnd = MOCK_TIERS[tier + 1] ?? Infinity;
    // The whole level goes to the tier of its largest position.
    side[`t${tier}`] = levels.map(({ largestUsd, notionalUsd }) =>
      largestUsd >= tierStart && largestUsd < tierEnd
        ? Math.round(notionalUsd).toString()
        : '0',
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
 */
export function getMockPerpLiquidationMap({
  coin,
  markPrice,
}: {
  coin: string;
  markPrice: number;
}): IHydromancerLiquidationMap {
  const random = createRandom(hashText(coin));
  const markLevel = Math.log(markPrice) / Math.log1p(MOCK_LEVEL_WIDTH);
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
      const notionalUsd =
        MOCK_PEAK_NOTIONAL_USD * weight * (0.35 + random() * 0.65);
      const count = Math.max(1, Math.round(notionalUsd / 250_000));
      const isolatedShare = random();
      // A quiet level now and then, so the map is not one solid block.
      if (random() > 0.12) {
        sides[side].push({
          count,
          isolatedUsd: notionalUsd * isolatedShare,
          largestUsd: notionalUsd / Math.sqrt(count),
          level:
            side === 'short'
              ? Math.ceil(markLevel) + index
              : Math.floor(markLevel) - 1 - index,
          notionalUsd,
        });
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
    revision: `mock.${coin}`,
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
