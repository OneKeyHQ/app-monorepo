export type IApyChartHistoryItem = {
  timestamp: number;
  /** Absent on a point the series has no value for: a gap in the line. */
  apy?: string;
};

export type IApyChartTimePeriod = '1h' | '1d' | '1w' | 'max';
export type IDesktopApyRange = '1w' | '1m' | '3m' | '1y';

type IChartPoint = { timestamp: number };
type INormalizedApyHistoryItem = { timestamp: number; apy: number };
/** A null apy is a gap: the line breaks there. */
export type IApyChartGapPoint = { timestamp: number; apy: number | null };

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;
const ONE_YEAR_MS = 365 * ONE_DAY_MS;
const DESKTOP_RANGE_DAYS: Record<IDesktopApyRange, number> = {
  '1w': 7,
  '1m': 30,
  '3m': 90,
  '1y': 365,
};
const MAX_DESKTOP_CHART_VALUE = Number.MAX_SAFE_INTEGER / 100;

function normalizeHistoryWithGaps(
  history?: IApyChartHistoryItem[] | null,
): IApyChartGapPoint[] {
  if (!history?.length) {
    return [];
  }

  return history
    .map((item) => {
      const apy = Number(item.apy);
      return {
        timestamp: Number(item.timestamp),
        apy: Number.isFinite(apy) ? apy : null,
      };
    })
    .filter((item) => Number.isFinite(item.timestamp))
    .toSorted((a, b) => a.timestamp - b.timestamp);
}

function normalizeHistory(
  history?: IApyChartHistoryItem[] | null,
): INormalizedApyHistoryItem[] {
  return normalizeHistoryWithGaps(history).filter(
    (item): item is INormalizedApyHistoryItem => item.apy !== null,
  );
}

function normalizeDesktopSeries(
  history: IApyChartHistoryItem[] | null | undefined,
  start: number,
  end: number,
) {
  const bySecond = new Map<number, IApyChartGapPoint>();
  const points = normalizeHistoryWithGaps(
    history?.map((item) => ({
      ...item,
      apy:
        typeof item.apy === 'string' && item.apy.trim() ? item.apy : undefined,
    })),
  ).filter((point) => point.timestamp >= start && point.timestamp <= end);
  for (const point of points) {
    const second = Math.floor(point.timestamp / 1000);
    const value =
      point.apy !== null && Math.abs(point.apy) <= MAX_DESKTOP_CHART_VALUE
        ? point.apy
        : null;
    const previous = bySecond.get(second);
    if (!previous) {
      bySecond.set(second, { ...point, apy: value });
    } else if (
      previous.apy === null ||
      value === null ||
      (previous.timestamp === point.timestamp && previous.apy !== value)
    ) {
      bySecond.set(second, { timestamp: point.timestamp, apy: null });
    } else {
      bySecond.set(second, { ...point, apy: value });
    }
  }
  return [...bySecond.values()];
}

function desktopLinePoints(
  history: IApyChartHistoryItem[] | null | undefined,
  start: number,
  end: number,
) {
  return normalizeDesktopSeries(history, start, end).filter(
    (point): point is INormalizedApyHistoryItem => point.apy !== null,
  );
}

export function buildDesktopApyRange({
  primary,
  secondary,
  range,
  now,
  cutByServer,
}: {
  primary?: IApyChartHistoryItem[] | null;
  secondary?: IApyChartHistoryItem[] | null;
  range: IDesktopApyRange;
  now: number;
  /** The series is the server's cut of the range (B16): drawn as sent */
  cutByServer?: boolean;
}): {
  primary: INormalizedApyHistoryItem[];
  secondary: IApyChartGapPoint[];
} {
  const start = cutByServer
    ? -Infinity
    : now - DESKTOP_RANGE_DAYS[range] * ONE_DAY_MS;
  const primaryPoints = desktopLinePoints(
    primary,
    start,
    cutByServer ? Infinity : now,
  );
  const lastPrimary = primaryPoints.at(-1)?.timestamp;
  const secondaryPoints: IApyChartGapPoint[] =
    lastPrimary === undefined
      ? []
      : normalizeDesktopSeries(secondary, start, lastPrimary);
  return { primary: primaryPoints, secondary: secondaryPoints };
}

export const DESKTOP_APY_RANGES: IDesktopApyRange[] = ['1w', '1m', '3m', '1y'];

/** Whether a series the server cut for a range has a line: two points or more (B16) */
export function hasDesktopApyLine(primary?: IApyChartHistoryItem[] | null) {
  return desktopLinePoints(primary, -Infinity, Infinity).length > 1;
}

/**
 * The range to show for `range` when some ranges have no line (B16): the
 * nearest one that may have one, the longer first; `range` itself when none
 * is left.
 */
export function pickDesktopApyRange(
  range: IDesktopApyRange,
  rangesWithoutLine: readonly IDesktopApyRange[],
): IDesktopApyRange {
  if (!rangesWithoutLine.includes(range)) return range;
  const index = DESKTOP_APY_RANGES.indexOf(range);
  for (let distance = 1; distance < DESKTOP_APY_RANGES.length; distance += 1) {
    const candidate = [
      DESKTOP_APY_RANGES[index + distance],
      DESKTOP_APY_RANGES[index - distance],
    ].find(
      (nearby): nearby is IDesktopApyRange =>
        nearby !== undefined && !rangesWithoutLine.includes(nearby),
    );
    if (candidate) return candidate;
  }
  return range;
}

/**
 * The desktop ranges with a line to draw: two points of the main series or
 * more (B16). The windows nest, so these are the longest ranges.
 */
export function getDesktopApyRangesWithLine({
  primary,
  now,
}: {
  primary?: IApyChartHistoryItem[] | null;
  now: number;
}): IDesktopApyRange[] {
  return DESKTOP_APY_RANGES.filter(
    (range) => buildDesktopApyRange({ primary, range, now }).primary.length > 1,
  );
}

export function didDesktopRangeMembershipChange({
  histories,
  range,
  previousNow,
  nextNow,
}: {
  histories: (IApyChartHistoryItem[] | null | undefined)[];
  range: IDesktopApyRange;
  previousNow: number;
  nextNow: number;
}) {
  const windowMs = DESKTOP_RANGE_DAYS[range] * ONE_DAY_MS;
  return histories.some((history) =>
    history?.some(({ timestamp }) => {
      const point = Number(timestamp);
      if (!Number.isFinite(point)) return false;
      const wasInside = point >= previousNow - windowMs && point <= previousNow;
      const isInside = point >= nextNow - windowMs && point <= nextNow;
      return wasInside !== isInside;
    }),
  );
}

/** Newest point of a series, the anchor the other line's window is cut from. */
export function getLatestTimestamp(
  history?: IApyChartHistoryItem[] | null,
): number | undefined {
  const normalized = normalizeHistory(history);
  return normalized.length
    ? normalized[normalized.length - 1].timestamp
    : undefined;
}

function toUtcDateKey(timestamp: number) {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

function toUtcWeekKey(timestamp: number) {
  const date = new Date(timestamp);
  const utcDate = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() - day + 1);
  return utcDate.getTime().toString();
}

function aggregateByPeriod<T extends IChartPoint>(
  history: T[],
  period: '1d' | '1w',
): T[] {
  const bucket = new Map<string, T>();

  history.forEach((item) => {
    const key =
      period === '1d'
        ? toUtcDateKey(item.timestamp)
        : toUtcWeekKey(item.timestamp);
    bucket.set(key, item);
  });

  return Array.from(bucket.values()).toSorted(
    (a, b) => a.timestamp - b.timestamp,
  );
}

function filterByTimeWindow<T extends IChartPoint>(
  history: T[],
  windowMs: number,
  anchorTimestamp?: number,
): T[] {
  if (!history.length) {
    return [];
  }

  // The window ends at the anchor when one is given and starts windowMs
  // before it. The second line is cut from the primary line's newest point, so
  // a campaign or reward line whose data stops earlier shows its tail inside
  // the same days as the base line instead of being shifted to its own last
  // week, and a point newer than the base line is left out rather than drawn
  // past it (OK-62946). Without an anchor the upper bound is the series' own
  // newest point, so it never removes anything.
  const latestTimestamp =
    anchorTimestamp ?? history[history.length - 1].timestamp;
  const minTimestamp = latestTimestamp - windowMs;
  return history.filter(
    (item) =>
      item.timestamp >= minTimestamp && item.timestamp <= latestTimestamp,
  );
}

/**
 * aggregateByPeriod for a line with gaps: a bucket keeps the last point's
 * moment, as the base line does, but takes its value from the last valued
 * point of the bucket, so a campaign that stopped before the bucket's last
 * snapshot still shows on that day or week; a bucket without a valued
 * point stays a gap.
 */
function aggregateByPeriodWithGaps(
  history: IApyChartGapPoint[],
  period: '1d' | '1w',
): IApyChartGapPoint[] {
  const bucket = new Map<
    string,
    { last: IApyChartGapPoint; apy: number | null }
  >();

  history.forEach((item) => {
    const key =
      period === '1d'
        ? toUtcDateKey(item.timestamp)
        : toUtcWeekKey(item.timestamp);
    const current = bucket.get(key);
    bucket.set(key, {
      last: item,
      apy: item.apy ?? current?.apy ?? null,
    });
  });

  return Array.from(bucket.values())
    .map(({ last, apy }) => ({ timestamp: last.timestamp, apy }))
    .toSorted((a, b) => a.timestamp - b.timestamp);
}

function windowByPeriod<T extends IChartPoint>(
  normalized: T[],
  period: IApyChartTimePeriod,
  anchorTimestamp?: number,
  aggregate: (history: T[], period: '1d' | '1w') => T[] = aggregateByPeriod,
): T[] {
  if (!normalized.length) {
    return [];
  }

  if (period === '1h') {
    return filterByTimeWindow(normalized, SEVEN_DAYS_MS, anchorTimestamp);
  }

  if (period === '1d') {
    return filterByTimeWindow(
      aggregate(normalized, '1d'),
      THIRTY_DAYS_MS,
      anchorTimestamp,
    );
  }

  if (period === '1w') {
    return filterByTimeWindow(
      aggregate(normalized, '1w'),
      ONE_YEAR_MS,
      anchorTimestamp,
    );
  }

  return normalized;
}

export function buildChartHistory(
  history: IApyChartHistoryItem[] | null | undefined,
  period: IApyChartTimePeriod,
  anchorTimestamp?: number,
): INormalizedApyHistoryItem[] {
  return windowByPeriod(normalizeHistory(history), period, anchorTimestamp);
}

/**
 * buildChartHistory for a line that may stop and resume, such as a campaign
 * that ran in August and again in October: points without a value stay as
 * gaps, so the chart breaks the line there instead of drawing one straight
 * segment across the weeks in between. The daily and weekly buckets sample
 * the same moments as the base line and carry the bucket's last value, so
 * a campaign shorter than a bucket is not lost to the gap that follows it.
 */
export function buildChartHistoryWithGaps(
  history: IApyChartHistoryItem[] | null | undefined,
  period: IApyChartTimePeriod,
  anchorTimestamp?: number,
): IApyChartGapPoint[] {
  return windowByPeriod(
    normalizeHistoryWithGaps(history),
    period,
    anchorTimestamp,
    aggregateByPeriodWithGaps,
  );
}
