import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IStockPriceLineChartAreaSegment } from '@onekeyhq/kit/src/components/StockPriceLineChart';
import { STOCK_TRADING_SESSION_COLORS } from '@onekeyhq/kit/src/utils/stockTradingSessionPresentation';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type {
  IMarketStockPublicChartPoint,
  IMarketStockTradingHours,
  IMarketStockTradingSession,
} from '@onekeyhq/shared/types/marketV2';

import type {
  IStockSimpleChartRange,
  IStockSimpleChartSession,
} from './stockSimpleChartData';

/**
 * Which trading a point of a US listing belongs to. The area under `regular`
 * is a gradient; every other stretch keeps the dot pattern.
 */
export type IStockSimpleChartTradingSession =
  | 'preMarket'
  | 'regular'
  | 'postMarket'
  | 'overnight'
  | 'closed'
  // From the trading-hours config only; the chart endpoint never tags it.
  | 'halted';

export type IStockSimpleChartSessionPoint = {
  t: number;
  session?: IStockSimpleChartTradingSession;
};

export type IStockSimpleChartSessionLabels = Record<
  IStockSimpleChartTradingSession,
  string
>;

// Ranges drawn from daily buckets: their closes are regular-session closes.
const STOCK_SIMPLE_CHART_DAILY_RANGES: ReadonlySet<IStockSimpleChartRange> =
  new Set(['1M', '1Y', '5Y', 'All']);

export function isStockSimpleChartDailyRange(
  range: IStockSimpleChartRange,
): boolean {
  return STOCK_SIMPLE_CHART_DAILY_RANGES.has(range);
}

// Without a configured overnight window, the session runs 21:00 to 04:00 ET.
const DEFAULT_OVERNIGHT_SECONDS = 7 * 60 * 60;
// The longest gap inside one session read as missing buckets rather than a
// break in trading (a multi-day window has hours-long gaps between days).
const MISSING_BUCKETS_MAX_SECONDS = 30 * 60;
// The widest bucket a sub-day window serves. A sparse response's smallest
// step can be a market closure (Friday post-market to Monday pre-market);
// a wider step is not a bucket, so the narrowest bucket is assumed instead.
const MAX_BUCKET_SECONDS = 60 * 60;
// The finest bucket the share chart serves.
const MIN_BUCKET_SECONDS = 60;

export function toStockSimpleChartTradingSession(
  value: string | undefined,
): IStockSimpleChartTradingSession | undefined {
  switch (value) {
    case 'preMarket':
    case 'regular':
    case 'postMarket':
    case 'overnight':
      return value;
    default:
      return undefined;
  }
}

/**
 * The session of a share bucket the chart endpoint leaves untagged. Measured
 * 2026-12-18 (NVDA): pre-market, regular and overnight buckets are tagged and
 * post-market ones (16:00 closing auction included) are not, so within a
 * window shorter than a day an untagged bucket is post-market, and a single-session
 * request answers with that session only.
 */
export function resolveStockSimpleChartUntaggedSession(
  session?: IStockSimpleChartSession,
): IStockSimpleChartTradingSession {
  return session && session !== 'fullHours' ? session : 'postMarket';
}

// `fetchStockSimpleChartPoints` answers with plain [time, close] pairs, which
// the chart caches and retains by identity. Each share response's sessions are
// kept beside its pairs, keyed by that same array, so they follow the series
// wherever it is reused and are released with it.
const stockSimpleChartSessionPoints = new WeakMap<
  IMarketTokenChart,
  IStockSimpleChartSessionPoint[]
>();

export function attachStockSimpleChartSessionPoints(
  points: IMarketTokenChart,
  chartPoints: IMarketStockPublicChartPoint[],
) {
  stockSimpleChartSessionPoints.set(
    points,
    toStockSimpleChartSessionPoints(chartPoints),
  );
}

export function getStockSimpleChartSessionPoints(
  points: IMarketTokenChart,
): IStockSimpleChartSessionPoint[] | undefined {
  return stockSimpleChartSessionPoints.get(points);
}

function toStockSimpleChartSessionPoints(
  chartPoints: IMarketStockPublicChartPoint[],
): IStockSimpleChartSessionPoint[] {
  return chartPoints
    .map((point) => ({
      t: Number(point.t),
      session: toStockSimpleChartTradingSession(point.session),
    }))
    .filter(({ t }) => Number.isFinite(t))
    .toSorted((a, b) => a.t - b.t);
}

/**
 * The share's sessions for a tokenized price, whose own K-lines carry none.
 * `24h` is the only sub-day window that includes overnight buckets; the week
 * leaves them out, and the gaps they leave are filled by
 * `buildStockSimpleChartAreaSegments`.
 */
export async function fetchStockSimpleChartSessionPoints({
  stockId,
  range,
}: {
  stockId: string;
  range: IStockSimpleChartRange;
}): Promise<IStockSimpleChartSessionPoint[]> {
  const response =
    await backgroundApiProxy.serviceMarketV2.fetchMarketStockChart({
      stockId,
      period: range === '1W' ? '1w' : '24h',
    });
  return toStockSimpleChartSessionPoints(response.points);
}

type IStockSimpleChartSessionSpan = {
  start: number;
  end: number;
  session: IStockSimpleChartTradingSession;
};

/**
 * Consecutive buckets of one session merged into stretches. A bucket runs to
 * the next one unless the feed skips ahead (a closed market, the overnight
 * hours a multi-day window leaves out), in which case it covers one bucket.
 */
export function buildStockSimpleChartSessionSpans(
  points: IStockSimpleChartSessionPoint[],
  untaggedSession: IStockSimpleChartTradingSession,
): IStockSimpleChartSessionSpan[] {
  let bucket = Number.POSITIVE_INFINITY;
  for (let index = 1; index < points.length; index += 1) {
    const step = points[index].t - points[index - 1].t;
    if (step > 0 && step < bucket) bucket = step;
  }
  if (!Number.isFinite(bucket)) bucket = MIN_BUCKET_SECONDS;
  if (bucket > MAX_BUCKET_SECONDS) bucket = MIN_BUCKET_SECONDS;
  const spans: IStockSimpleChartSessionSpan[] = [];
  points.forEach((point, index) => {
    const session = point.session ?? untaggedSession;
    const next = points[index + 1];
    const end =
      next && next.t - point.t <= bucket * 2 ? next.t : point.t + bucket;
    const last = spans.at(-1);
    if (last && last.session === session && last.end >= point.t) {
      last.end = Math.max(last.end, end);
    } else {
      spans.push({ start: point.t, end, session });
    }
  });
  return spans;
}

function sessionOfTradingWindow(
  key: IMarketStockTradingSession['key'],
): IStockSimpleChartTradingSession {
  switch (key) {
    case 'legacyOvernight':
    case 'overnight':
      return 'overnight';
    case 'preMarket':
    case 'regular':
    case 'postMarket':
      return key;
    default:
      return 'closed';
  }
}

// A projected stretch with every halt inside it cut out as its own halted
// stretch: a halt takes precedence over the window it interrupts.
function splitStockSimpleChartStretchByHalts(
  stretch: IStockSimpleChartSessionSpan,
  halts: { start: number; end: number }[],
): IStockSimpleChartSessionSpan[] {
  const parts: IStockSimpleChartSessionSpan[] = [];
  let cursor = stretch.start;
  halts.forEach((halt) => {
    const start = Math.max(halt.start, cursor);
    const end = Math.min(halt.end, stretch.end);
    if (end <= start) return;
    if (start > cursor) {
      parts.push({ start: cursor, end: start, session: stretch.session });
    }
    parts.push({ start, end, session: 'halted' });
    cursor = end;
  });
  if (stretch.end > cursor) {
    parts.push({ start: cursor, end: stretch.end, session: stretch.session });
  }
  return parts;
}

/**
 * Where the area is a gradient and what the hover card calls each stretch.
 *
 * - Daily ranges are regular-session closes: one gradient, no session row.
 * - Shorter ranges need the share's buckets; without them (still loading, or
 *   the fetch failed) there are no segments and the area stays dotted.
 * - A short gap inside one session is missing buckets and keeps that
 *   session. A gap that leads into a trading day's pre-market from another
 *   session holds that day's overnight session just before it (when the
 *   window left those buckets out) and is closed before that. Any other gap
 *   is closed.
 * - Past the last bucket, today's trading windows from the config name the
 *   time still coming in, such as a live tail or a tokenized price's newer
 *   buckets. With no buckets at all, nothing is extended and it is all
 *   closed.
 * - A trading halt in today's config (0/0 placeholders aside) takes
 *   precedence over everything it overlaps: dotted, and named as halted.
 * - Time before the first bucket and after the last window is closed, so a
 *   tokenized price's weekend points still get a session row.
 */
export function buildStockSimpleChartAreaSegments({
  range,
  sessionPoints,
  untaggedSession,
  tradingHours,
  labels,
}: {
  range: IStockSimpleChartRange;
  sessionPoints?: IStockSimpleChartSessionPoint[];
  untaggedSession: IStockSimpleChartTradingSession;
  // Today's windows; pass only while they are still current (`validUntil`).
  tradingHours?: IMarketStockTradingHours;
  labels: IStockSimpleChartSessionLabels;
}): IStockPriceLineChartAreaSegment[] | undefined {
  if (isStockSimpleChartDailyRange(range)) {
    return [
      {
        start: Number.NEGATIVE_INFINITY,
        end: Number.POSITIVE_INFINITY,
        gradient: true,
      },
    ];
  }
  if (!sessionPoints) return undefined;
  const windows = (tradingHours?.sessions ?? []).filter(
    ({ start, end }) => start > 0 && end > start,
  );
  const overnightWindow = windows.find(
    ({ key }) => key === 'overnight' || key === 'legacyOvernight',
  );
  const overnightSeconds = overnightWindow
    ? overnightWindow.end - overnightWindow.start
    : DEFAULT_OVERNIGHT_SECONDS;

  const spans = buildStockSimpleChartSessionSpans(
    sessionPoints,
    untaggedSession,
  );
  const stretches: IStockSimpleChartSessionSpan[] = [];
  if (spans.length > 0) {
    stretches.push({
      start: Number.NEGATIVE_INFINITY,
      end: spans[0].start,
      session: 'closed',
    });
  }
  spans.forEach((span, index) => {
    stretches.push(span);
    const next = spans[index + 1];
    if (!next || next.start <= span.end) return;
    if (
      next.session === span.session &&
      next.start - span.end <= MISSING_BUCKETS_MAX_SECONDS
    ) {
      stretches.push({
        start: span.end,
        end: next.start,
        session: span.session,
      });
    } else if (next.session === 'preMarket' && span.session !== 'preMarket') {
      const overnightStart = Math.max(span.end, next.start - overnightSeconds);
      if (overnightStart > span.end) {
        stretches.push({
          start: span.end,
          end: overnightStart,
          session: 'closed',
        });
      }
      stretches.push({
        start: overnightStart,
        end: next.start,
        session: 'overnight',
      });
    } else {
      stretches.push({ start: span.end, end: next.start, session: 'closed' });
    }
  });

  // Windows only extend sessions the share actually reported: an empty
  // response stays closed throughout.
  const projectedWindows = spans.length > 0 ? windows : [];
  let coveredUntil = stretches.at(-1)?.end ?? Number.NEGATIVE_INFINITY;
  projectedWindows
    .filter(({ key }) => key !== 'halted')
    .toSorted((a, b) => a.start - b.start)
    .forEach((window) => {
      const start = Math.max(window.start, coveredUntil);
      if (window.end <= start) return;
      if (start > coveredUntil) {
        stretches.push({
          start: coveredUntil,
          end: start,
          session: 'closed',
        });
      }
      stretches.push({
        start,
        end: window.end,
        session: sessionOfTradingWindow(window.key),
      });
      coveredUntil = window.end;
    });
  stretches.push({
    start: coveredUntil,
    end: Number.POSITIVE_INFINITY,
    session: 'closed',
  });
  // A halt takes precedence wherever it falls: past the share's last bucket
  // (the token keeps trading while the share is halted) and in the gap it
  // left once the share resumed, which would otherwise read as missing
  // buckets of the interrupted session.
  const halts = projectedWindows
    .filter(({ key }) => key === 'halted')
    .toSorted((a, b) => a.start - b.start);
  if (halts.length > 0) {
    stretches.push(
      ...stretches
        .splice(0)
        .flatMap((stretch) =>
          splitStockSimpleChartStretchByHalts(stretch, halts),
        ),
    );
  }

  return stretches
    .filter(({ start, end }) => end > start)
    .map(({ start, end, session }) => ({
      start,
      end,
      gradient: session === 'regular',
      label: labels[session],
      labelColor: STOCK_TRADING_SESSION_COLORS[session],
    }));
}
