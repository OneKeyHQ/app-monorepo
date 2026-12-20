export function normalizeMarketApiKLineInterval(
  interval: string | undefined,
): string | undefined {
  const unit = interval?.slice(-1);

  if (unit === 'm' || unit === 's') {
    return interval?.toLowerCase();
  }

  return interval?.toUpperCase();
}

// Case matters in this API's interval strings: lowercase `m` is minutes,
// uppercase `M` is months. Months are deliberately absent — they have no
// fixed length, so no caller can treat one as a bucket width.
const KLINE_INTERVAL_UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  H: 60 * 60,
  D: 24 * 60 * 60,
  W: 7 * 24 * 60 * 60,
};

/** Bucket width in seconds for an API interval string ("5m", "1H", "1D"). */
export function getMarketApiKLineIntervalSeconds(
  interval: string | undefined,
): number | undefined {
  const match = /^(\d+)([smHDW])$/.exec(interval?.trim() ?? '');
  if (!match) {
    return undefined;
  }
  const size = Number(match[1]);
  const unitSeconds = KLINE_INTERVAL_UNIT_SECONDS[match[2]];
  if (!Number.isFinite(size) || size <= 0 || !unitSeconds) {
    return undefined;
  }
  return size * unitSeconds;
}

// A day of 1m buckets is 1440 points; this leaves room for that and for a
// wide range at a coarse interval, while refusing to expand a pathological
// response (two points a month apart at 1m) into tens of thousands.
const MAX_FILLED_KLINE_POINTS = 3000;

/**
 * Carry the last close across buckets a sparse feed skipped.
 *
 * The token K-line endpoint only returns buckets that actually traded, so a
 * thin market comes back with irregular gaps. The chart draws points at even
 * horizontal spacing regardless of their timestamps, so those gaps get drawn
 * as if they were single steps — the line ends up compressed and the time
 * axis stops matching the data. Filling the holes with the previous close
 * (no trades means the price did not move) restores the 1:1 mapping.
 *
 * Only fills between the first and last point: outside that range there is no
 * price to carry. Returns the input untouched when the interval is unknown or
 * the result would exceed the point cap.
 */
export function fillMarketKLineGaps(
  points: [number, number][],
  intervalSeconds: number | undefined,
): [number, number][] {
  if (
    !intervalSeconds ||
    intervalSeconds <= 0 ||
    !Number.isFinite(intervalSeconds) ||
    points.length < 2
  ) {
    return points;
  }

  const first = points[0][0];
  const last = points[points.length - 1][0];
  // `expected <= points.length` also covers a feed denser than the grid: this
  // fills holes, it does not re-bucket, so such a series is left alone.
  const expected = Math.floor((last - first) / intervalSeconds) + 1;
  if (expected <= points.length || expected > MAX_FILLED_KLINE_POINTS) {
    return points;
  }

  const filled: [number, number][] = [];
  let cursor = 0;
  for (let t = first; t <= last; t += intervalSeconds) {
    // Consume every point that belongs to this bucket; the last one wins so a
    // bucket carrying several ticks keeps its close.
    while (cursor < points.length && points[cursor][0] < t + intervalSeconds) {
      cursor += 1;
    }
    const price = points[Math.max(cursor - 1, 0)][1];
    filled.push([t, price]);
  }
  return filled;
}

// The All feed has no declared interval. Ignore duplicate timestamps and
// use the median gap so an isolated live tick cannot dictate the whole grid.
function medianCloseInterval(points: [number, number][]) {
  const gaps = points
    .slice(1)
    .map(([time], i) => time - points[i][0])
    .filter((gap) => gap > 0)
    .toSorted((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? Infinity;
}

function canAnchorAtOverlapStart(
  base: [number, number][],
  quote: [number, number][],
  start: number,
  end: number,
) {
  const interior = ([time]: [number, number]) => time > start && time < end;
  if (!base.some(interior) || !quote.some(interior)) return true;
  const baseTimes = new Set(base.map(([time]) => time));
  return (
    baseTimes.has(start) &&
    quote.some(([time]) => time === start) &&
    quote.some((point) => interior(point) && baseTimes.has(point[0]))
  );
}

function nextPairedClose(
  base: [number, number][],
  quote: [number, number][],
  baseIndex: number,
  quoteIndex: number,
  halfBucket: number,
  end: number,
  minTime: number,
) {
  let b = baseIndex;
  let q = quoteIndex;
  while (b < base.length && q < quote.length) {
    const a = base[b][0];
    const bTime = quote[q][0];
    const earlier = Math.min(a, bTime);
    const later = Math.max(a, bTime);
    const gap = later - earlier;
    let next = earlier;
    if (gap <= halfBucket && later <= end) {
      const following = a < bTime ? base[b + 1] : quote[q + 1];
      if (!following || following[0] - later >= gap) next = later;
    }
    if (next >= minTime) return next;
    while (b < base.length && base[b][0] <= next) b += 1;
    while (q < quote.length && quote[q][0] <= next) q += 1;
  }
  return Infinity;
}

// Both renderers give each step equal width. Sample the last known closes
// on a common grid, without projecting either leg past its last observation.
export function divideMarketKLineCloses({
  base,
  quote,
  intervalSeconds,
}: {
  base: readonly [number, number][];
  quote: readonly [number, number][];
  intervalSeconds?: number;
}): [number, number][] {
  const sortCloses = (points: readonly [number, number][]) =>
    points
      .filter(
        ([time, close]) =>
          Number.isFinite(time) &&
          time > 0 &&
          Number.isFinite(close) &&
          close > 0,
      )
      .toSorted((a, b) => a[0] - b[0])
      .filter(([time], i, all) => time !== all[i + 1]?.[0]);
  const sortedBase = sortCloses(base);
  const sortedQuote = sortCloses(quote);
  if (!sortedBase.length || !sortedQuote.length) return [];
  const start = Math.max(sortedBase[0][0], sortedQuote[0][0]);
  const end = Math.min(
    sortedBase[sortedBase.length - 1][0],
    sortedQuote[sortedQuote.length - 1][0],
  );
  if (end < start) return [];
  const interval =
    intervalSeconds && intervalSeconds > 0
      ? intervalSeconds
      : Math.min(
          medianCloseInterval(sortedBase),
          medianCloseInterval(sortedQuote),
        );
  const span = end - start;
  const step = Math.max(
    1,
    Math.ceil(span / (MAX_FILLED_KLINE_POINTS - 1)),
    Math.min(interval, span),
  );
  const sharedGrid =
    !intervalSeconds &&
    step <= interval &&
    canAnchorAtOverlapStart(sortedBase, sortedQuote, start, end);
  const halfBucket = Math.floor((step - 1) / 2);
  let time = sharedGrid ? start : end - Math.floor(span / step) * step;
  const rates: [number, number][] = [];
  let baseCursor = 0;
  let quoteCursor = 0;
  for (let i = 0; i < MAX_FILLED_KLINE_POINTS; i += 1) {
    if (sharedGrid && i > 0) {
      const minTime = end - (MAX_FILLED_KLINE_POINTS - 1 - i) * step;
      const next = nextPairedClose(
        sortedBase,
        sortedQuote,
        baseCursor + 1,
        quoteCursor + 1,
        halfBucket,
        end,
        minTime,
      );
      if (next <= time + halfBucket) {
        time = next;
      }
    }
    while (sortedBase[baseCursor + 1]?.[0] <= time) baseCursor += 1;
    while (sortedQuote[quoteCursor + 1]?.[0] <= time) quoteCursor += 1;
    const baseClose = sortedBase[baseCursor][1];
    const quoteClose = sortedQuote[quoteCursor][1];
    const rate = baseClose / quoteClose;
    if (Number.isFinite(rate) && rate > 0 && Number.isFinite(1 / rate)) {
      rates.push([time, rate]);
    }
    if (time >= end) break;

    time = Math.min(time + step, end);
  }
  return rates;
}
