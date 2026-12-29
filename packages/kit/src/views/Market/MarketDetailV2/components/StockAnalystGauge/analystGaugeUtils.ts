import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketStockAnalystRatings } from '@onekeyhq/shared/types/marketV2';

/**
 * The dial follows the analyst gauge in the Figma reference (node 26190:22905):
 * a half circle running from Strong sell on the left (180deg) to Strong buy on
 * the right (0deg), split into five equal 36deg zones. The order also drives
 * the zone index, so it must stay lowest-to-highest.
 */
export const STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS = [
  ETranslations.market_stock_rating_strong_sell,
  ETranslations.market_stock_rating_sell__title,
  // "Hold" rather than "Neutral": the distribution bars beside the dial name
  // the same bucket, and the two must read as one vocabulary.
  ETranslations.market_stock_rating_hold,
  ETranslations.market_stock_rating_buy__title,
  ETranslations.market_stock_rating_strong_buy,
] as const;

export const STOCK_ANALYST_GAUGE_START_ANGLE = 180;
export const STOCK_ANALYST_GAUGE_END_ANGLE = 0;

// The score is the mean rating on a three point scale: Sell 0, Hold 1, Buy 2.
// The provider files nearly every positive rating under `buy` and leaves
// `strongBuy` almost empty, so an ordinary Buy is the top of the scale; ranking
// it below a bucket nobody uses kept the needle out of the Strong buy zone.
const STOCK_ANALYST_GAUGE_MAX_SCORE = 2;

// Upper score bound of each zone but the last, lowest zone first. The mean is
// read to the nearest half step: a stock is a Strong buy once it sits closer to
// "everyone says Buy" than to the Buy / Hold midpoint, and likewise downwards.
const STOCK_ANALYST_GAUGE_ZONE_UPPER_BOUNDS = [0.25, 0.75, 1.25, 1.75];

const STOCK_ANALYST_GAUGE_ZONE_SWEEP =
  (STOCK_ANALYST_GAUGE_START_ANGLE - STOCK_ANALYST_GAUGE_END_ANGLE) /
  STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS.length;

// Decimal percentages rarely sum exactly in binary floating point: 27.63 / 69.74
// / 2.63 averages to 1.2500000000000002 where the equivalent 21 / 53 / 2 counts
// give 1.25. Rounding far below any real difference between two scores keeps
// such a mean on its boundary, so both inputs resolve to the same zone.
const STOCK_ANALYST_GAUGE_SCORE_PRECISION = 1e9;

function clampStockAnalystGaugeScore(score: number): number {
  const snapped =
    Math.round(score * STOCK_ANALYST_GAUGE_SCORE_PRECISION) /
    STOCK_ANALYST_GAUGE_SCORE_PRECISION;
  return Math.min(Math.max(snapped, 0), STOCK_ANALYST_GAUGE_MAX_SCORE);
}

/**
 * Raw per-bucket rating counts as the provider passes them through: string
 * numbers on the untyped `underlyingMeta` payload.
 */
export interface IStockAnalystRatingCountsSource {
  analystRatingsStrongBuy?: string;
  analystRatingsBuy?: string;
  analystRatingsHold?: string;
  analystRatingsSell?: string;
  analystRatingsStrongSell?: string;
}

export interface IStockAnalystRatingCounts {
  strongSell: number;
  sell: number;
  hold: number;
  buy: number;
  strongBuy: number;
  total: number;
}

function toRatingCount(value?: string): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function toRatingPercent(value?: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function parseStockAnalystRatingCounts(
  source?: IStockAnalystRatingCountsSource,
): IStockAnalystRatingCounts {
  const strongSell = toRatingCount(source?.analystRatingsStrongSell);
  const sell = toRatingCount(source?.analystRatingsSell);
  const hold = toRatingCount(source?.analystRatingsHold);
  const buy = toRatingCount(source?.analystRatingsBuy);
  const strongBuy = toRatingCount(source?.analystRatingsStrongBuy);
  return {
    strongSell,
    sell,
    hold,
    buy,
    strongBuy,
    total: strongSell + sell + hold + buy + strongBuy,
  };
}

/**
 * Mean analyst rating on a 0 (all Sell) to 2 (all Buy) scale. The strong
 * buckets count with their plain neighbors. Returns undefined when neither the per-bucket counts nor the normalized
 * percentages carry usable data, which leaves the dial in its empty state.
 */
export function getStockAnalystGaugeScore(params: {
  counts?: IStockAnalystRatingCounts;
  ratings?: IMarketStockAnalystRatings;
}): number | undefined {
  const { counts, ratings } = params;
  if (counts && counts.total > 0) {
    const weighted = counts.hold * 1 + (counts.buy + counts.strongBuy) * 2;
    return weighted / counts.total;
  }
  // Without the five buckets only the three normalized percentages remain;
  // they are the same three points of the scale.
  const sell = toRatingPercent(ratings?.sell);
  const hold = toRatingPercent(ratings?.hold);
  const buy = toRatingPercent(ratings?.buy);
  const total = sell + hold + buy;
  if (total <= 0) {
    return undefined;
  }
  return (hold * 1 + buy * 2) / total;
}

/**
 * Index of the zone the score falls in. A score exactly on a boundary stays in
 * the zone nearer Neutral, so only a mean past the midpoint earns the stronger
 * label.
 */
export function getStockAnalystGaugeZoneIndex(score: number): number {
  if (!Number.isFinite(score)) {
    return 0;
  }
  const clamped = clampStockAnalystGaugeScore(score);
  const [strongSellMax, sellMax, neutralMax, buyMax] =
    STOCK_ANALYST_GAUGE_ZONE_UPPER_BOUNDS;
  if (clamped < strongSellMax) {
    return 0;
  }
  if (clamped < sellMax) {
    return 1;
  }
  if (clamped <= neutralMax) {
    return 2;
  }
  if (clamped <= buyMax) {
    return 3;
  }
  return 4;
}

/**
 * Needle angle for a score. The zones are equal 36deg bands on the dial but
 * unequal score ranges, so the score is placed proportionally inside its own
 * zone. That keeps the needle under the label it highlights.
 */
export function getStockAnalystGaugeAngle(score: number): number {
  if (!Number.isFinite(score)) {
    return STOCK_ANALYST_GAUGE_START_ANGLE;
  }
  const clamped = clampStockAnalystGaugeScore(score);
  const zoneIndex = getStockAnalystGaugeZoneIndex(clamped);
  const zoneMin =
    zoneIndex === 0 ? 0 : STOCK_ANALYST_GAUGE_ZONE_UPPER_BOUNDS[zoneIndex - 1];
  const zoneMax =
    STOCK_ANALYST_GAUGE_ZONE_UPPER_BOUNDS[zoneIndex] ??
    STOCK_ANALYST_GAUGE_MAX_SCORE;
  const progress = (clamped - zoneMin) / (zoneMax - zoneMin);
  return (
    STOCK_ANALYST_GAUGE_START_ANGLE -
    (zoneIndex + progress) * STOCK_ANALYST_GAUGE_ZONE_SWEEP
  );
}

export type IStockAnalystGaugeTone = 'positive' | 'negative' | 'neutral';

export interface IStockAnalystGaugeReading {
  score: number;
  angle: number;
  zoneIndex: number;
  labelId: (typeof STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS)[number];
  tone: IStockAnalystGaugeTone;
}

/**
 * Everything the section shows about the consensus, derived from one score:
 * the needle angle, the highlighted zone and the consensus wording. Reading
 * them from a single place is what keeps the three from disagreeing.
 */
export function getStockAnalystGaugeReading(params: {
  counts?: IStockAnalystRatingCounts;
  ratings?: IMarketStockAnalystRatings;
}): IStockAnalystGaugeReading | undefined {
  const score = getStockAnalystGaugeScore(params);
  if (score === undefined) {
    return undefined;
  }
  const zoneIndex = getStockAnalystGaugeZoneIndex(score);
  let tone: IStockAnalystGaugeTone = 'neutral';
  if (zoneIndex >= 3) {
    tone = 'positive';
  } else if (zoneIndex <= 1) {
    tone = 'negative';
  }
  return {
    score,
    angle: getStockAnalystGaugeAngle(score),
    zoneIndex,
    labelId: STOCK_ANALYST_GAUGE_ZONE_LABEL_IDS[zoneIndex],
    tone,
  };
}

export function polarToCartesian(params: {
  cx: number;
  cy: number;
  radius: number;
  angle: number;
}): { x: number; y: number } {
  const { cx, cy, radius, angle } = params;
  const radians = (angle * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy - radius * Math.sin(radians),
  };
}

/**
 * SVG path for a dial band. Angles decrease clockwise on screen (180deg is the
 * left end of the half circle, 0deg the right one), so the sweep flag is 1
 * whenever the arc runs from a larger angle to a smaller one.
 */
export function describeStockAnalystGaugeArc(params: {
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  endAngle: number;
}): string {
  const { cx, cy, radius, startAngle, endAngle } = params;
  const sweep = Math.abs(startAngle - endAngle);
  if (sweep < 0.01 || radius <= 0) {
    return '';
  }
  const start = polarToCartesian({ cx, cy, radius, angle: startAngle });
  const end = polarToCartesian({ cx, cy, radius, angle: endAngle });
  const largeArcFlag = sweep > 180 ? 1 : 0;
  const sweepFlag = startAngle > endAngle ? 1 : 0;
  return `M ${roundCoordinate(start.x)} ${roundCoordinate(
    start.y,
  )} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${roundCoordinate(
    end.x,
  )} ${roundCoordinate(end.y)}`;
}

/**
 * A stock the provider does not cover reports no counts and no percentages, so
 * the detail page drops the whole section instead of drawing an empty dial.
 */
export function hasStockAnalystRatingsData(params: {
  ratings?: Pick<IMarketStockAnalystRatings, 'buy' | 'hold' | 'sell'>;
  counts?: IStockAnalystRatingCounts;
}): boolean {
  const { ratings, counts } = params;
  if ((counts?.total ?? 0) > 0) {
    return true;
  }
  return [ratings?.buy, ratings?.hold, ratings?.sell].some(
    (value) => Number(value) > 0,
  );
}
