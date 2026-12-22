import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { getTradingViewNativeCandleTimestampAtOffset } from '../utils/candleTime';

import type {
  ITradingViewNativeChartInterval,
  ITradingViewNativeKLineInterval,
} from './tradingViewNativeIntervals';
import type { ITradingViewNativeCandleTimeMode } from '../types';

// Candle helpers shared by the main series and the compared symbols.

export function getHistoryTimeFrom({
  candleCount,
  intervalSeconds,
  timeTo,
}: {
  candleCount: number;
  intervalSeconds: number;
  timeTo: number;
}) {
  return Math.max(timeTo - intervalSeconds * candleCount, 0);
}

export function normalizeKLinePoints(points: IMarketTokenKLineDataPoint[]) {
  return points
    .filter(
      (point) =>
        Number.isFinite(point.o) &&
        Number.isFinite(point.h) &&
        Number.isFinite(point.l) &&
        Number.isFinite(point.c) &&
        Number.isFinite(point.t) &&
        point.h >= point.l,
    )
    .toSorted((a, b) => a.t - b.t);
}

export function normalizeKLinePointsInRange({
  from,
  points,
  to,
}: {
  from: number;
  points: IMarketTokenKLineDataPoint[];
  to: number;
}) {
  return normalizeKLinePoints(points).filter(
    (point) => point.t >= from && point.t <= to,
  );
}

export type ICandleRevisions = WeakMap<IMarketTokenKLineDataPoint, number>;

export function isFixedCandleInterval(
  interval: ITradingViewNativeChartInterval,
) {
  return interval !== '1W' && interval !== '1M';
}

export function recordCandleRead(
  revisions: ICandleRevisions,
  points: IMarketTokenKLineDataPoint[],
  readRevision: number,
) {
  for (const point of points) {
    revisions.set(point, Math.max(revisions.get(point) ?? 0, readRevision));
  }
}

export function shouldReplaceCandle(
  current: IMarketTokenKLineDataPoint,
  incoming: IMarketTokenKLineDataPoint,
  revisions: ICandleRevisions,
) {
  const nextRevision = revisions.get(incoming) ?? 0;
  if ((revisions.get(current) ?? 0) > nextRevision) return false;
  if (!areKLinePointsEqual(current, incoming)) return true;
  // An identical tick is still a newer observation of the retained point.
  revisions.set(current, nextRevision);
  return false;
}

export function mergeKLinePoints(
  points: IMarketTokenKLineDataPoint[],
  incomingPoints: Iterable<IMarketTokenKLineDataPoint>,
  revisions?: ICandleRevisions,
) {
  const pointsByTimestamp = new Map<number, IMarketTokenKLineDataPoint>();
  points.forEach((point) => pointsByTimestamp.set(point.t, point));
  let changed = false;
  for (const incomingPoint of incomingPoints) {
    const current = revisions && pointsByTimestamp.get(incomingPoint.t);
    if (
      !current ||
      !revisions ||
      shouldReplaceCandle(current, incomingPoint, revisions)
    ) {
      pointsByTimestamp.set(incomingPoint.t, incomingPoint);
      changed = true;
    }
  }
  return revisions && !changed
    ? points
    : normalizeKLinePoints([...pointsByTimestamp.values()]);
}

export function areKLinePointsEqual(
  first: IMarketTokenKLineDataPoint,
  second: IMarketTokenKLineDataPoint,
) {
  return (
    first.o === second.o &&
    first.h === second.h &&
    first.l === second.l &&
    first.c === second.c &&
    first.v === second.v &&
    first.t === second.t
  );
}

export function mergeRealtimePoint(
  points: IMarketTokenKLineDataPoint[],
  realtimePoint: IMarketTokenKLineDataPoint,
  revisions?: ICandleRevisions,
) {
  const latestPointIndex = points.length - 1;
  const existingPointIndex =
    points[latestPointIndex]?.t === realtimePoint.t
      ? latestPointIndex
      : points.findIndex((point) => point.t === realtimePoint.t);
  if (existingPointIndex === -1) {
    return {
      didChangeHistoricalPoints: true,
      points: normalizeKLinePoints([...points, realtimePoint]),
    };
  }
  const existing = points[existingPointIndex];
  if (
    revisions
      ? !shouldReplaceCandle(existing, realtimePoint, revisions)
      : areKLinePointsEqual(existing, realtimePoint)
  ) {
    return { didChangeHistoricalPoints: false, points };
  }

  const nextPoints = [...points];
  nextPoints[existingPointIndex] = realtimePoint;
  return {
    didChangeHistoricalPoints: existingPointIndex !== latestPointIndex,
    points: nextPoints,
  };
}

export function createRealtimePricePoint({
  interval,
  candleTimeMode,
  latestPoint,
  price,
  timestamp,
}: {
  interval: ITradingViewNativeKLineInterval;
  candleTimeMode: ITradingViewNativeCandleTimeMode;
  latestPoint: IMarketTokenKLineDataPoint;
  price: number;
  timestamp: number;
}): IMarketTokenKLineDataPoint | undefined {
  if (!Number.isFinite(price) || price <= 0 || timestamp < latestPoint.t) {
    return undefined;
  }

  let candleTimestamp = latestPoint.t;
  if (interval.value === '1M' && candleTimeMode === 'calendar') {
    let offset = 1;
    while (true) {
      const nextTimestamp = getTradingViewNativeCandleTimestampAtOffset({
        timestamp: latestPoint.t,
        candleIntervalSeconds: interval.seconds,
        candleTimeMode,
        offset,
      });
      if (nextTimestamp > timestamp) {
        break;
      }
      candleTimestamp = nextTimestamp;
      offset += 1;
    }
  } else {
    candleTimestamp +=
      Math.floor((timestamp - latestPoint.t) / interval.seconds) *
      interval.seconds;
  }

  return candleTimestamp === latestPoint.t
    ? {
        ...latestPoint,
        c: price,
        h: Math.max(latestPoint.h, price),
        l: Math.min(latestPoint.l, price),
      }
    : { o: price, h: price, l: price, c: price, v: 0, t: candleTimestamp };
}

export function isAbortError(error: unknown) {
  return error instanceof Error && error.name === 'AbortError';
}

export const HISTORY_RETRY_DELAYS = [1000, 3000] as const;

export function waitForHistoryRetry(delay: number, signal: AbortSignal) {
  if (signal.aborted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const timeoutState: { timer?: ReturnType<typeof setTimeout> } = {};
    const finish = () => {
      if (timeoutState.timer !== undefined) {
        clearTimeout(timeoutState.timer);
      }
      signal.removeEventListener('abort', finish);
      resolve();
    };
    timeoutState.timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Sends a history request, and again after `HISTORY_RETRY_DELAYS` when it
 * fails. An abort ends it at once, also during a wait. `beforeAttempt` runs
 * before each send and `beforeRetry` before each wait; either may throw to
 * stop, e.g. when a request budget is spent.
 */
export async function retryHistoryRequest<T>({
  beforeAttempt,
  beforeRetry,
  request,
  signal,
}: {
  beforeAttempt?: () => void;
  beforeRetry?: () => void;
  request: () => Promise<T>;
  signal: AbortSignal;
}): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    beforeAttempt?.();
    try {
      return await request();
    } catch (error) {
      const retryDelay = HISTORY_RETRY_DELAYS[attempt];
      if (signal.aborted || isAbortError(error) || retryDelay === undefined) {
        throw error;
      }
      beforeRetry?.();
      await waitForHistoryRetry(retryDelay, signal);
      if (signal.aborted) {
        throw error;
      }
    }
  }
}
