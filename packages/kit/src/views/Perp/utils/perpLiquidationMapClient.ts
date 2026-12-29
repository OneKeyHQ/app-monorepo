import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { isTransientNetworkLikeError } from '@onekeyhq/shared/src/utils/transientNetworkErrorUtils';
import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
} from '@onekeyhq/shared/types/hyperliquid';
import { EPerpLiquidationMapErrorCode } from '@onekeyhq/shared/types/hyperliquid/liquidationMap';

// Parsed maps kept in memory: a few markets across endpoints, reused until
// the next snapshot is due.
const MAP_CACHE_SIZE = 8;
const INDEX_REUSE_MIN_MS = 5000;
const BACKEND_READ_DEADLINE_MS = 20_000;
export const PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS = 15 * 60_000;

export type IPerpLiquidationMapClientErrorReason =
  | 'rateLimited'
  /** No answer: offline, blocked, or backend/upstream unreachable. */
  | 'network'
  /** No full answer in the time a request is given. */
  | 'timeout'
  /** An answer that is not in the expected shape. */
  | 'invalidResponse'
  | 'unexpected';

export type IPerpLiquidationMapClientStep = 'backend';

export class PerpLiquidationMapClientError extends OneKeyLocalError {
  reason: IPerpLiquidationMapClientErrorReason;

  step: IPerpLiquidationMapClientStep;

  constructor(
    reason: IPerpLiquidationMapClientErrorReason,
    step: IPerpLiquidationMapClientStep = 'backend',
  ) {
    super({
      message: `Liquidation map request failed: ${step} ${reason}`,
      autoToast: false,
    });
    this.reason = reason;
    this.step = step;
  }
}

export interface IPerpLiquidationMapClientResult {
  coin: string;
  status: 'ready' | 'noMarket';
  snapshot: IHydromancerLiquidationMapSnapshot;
  map?: IHydromancerLiquidationMap;
  previousMap?: IHydromancerLiquidationMap;
}

interface ICachedRead {
  promise: Promise<IPerpLiquidationMapClientResult>;
  includesPrevious: boolean;
  freshUntil?: number;
}

// Shared by every chart of the same endpoint and coin so split-view panels and
// floating windows do not send duplicate requests.
const cachedReads = new Map<string, ICachedRead>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveNumberText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0;
}

function isSnapshot(
  value: unknown,
): value is IHydromancerLiquidationMapSnapshot {
  return (
    isRecord(value) &&
    typeof value.snapshotId === 'string' &&
    !!value.snapshotId &&
    typeof value.asOf === 'number' &&
    Number.isFinite(value.asOf) &&
    value.asOf > 0 &&
    typeof value.nextAtEstimate === 'number' &&
    Number.isFinite(value.nextAtEstimate) &&
    value.nextAtEstimate > 0
  );
}

function isLiquidationMap(body: unknown): body is IHydromancerLiquidationMap {
  return (
    isRecord(body) &&
    typeof body.market === 'string' &&
    typeof body.revision === 'string' &&
    // The chart places every level from these two: a map without them draws
    // nothing, so it is not an answer to keep.
    isPositiveNumberText(body.markAtSnapshot) &&
    isRecord(body.grid) &&
    isPositiveNumberText(body.grid.levelWidth) &&
    Array.isArray(body.grid.groupSizes) &&
    Array.isArray(body.tiers) &&
    isRecord(body.groups) &&
    Object.values(body.groups).every(
      (group) =>
        isRecord(group) &&
        [group.long, group.short].every(
          (side) =>
            isRecord(side) &&
            Array.isArray(side.k) &&
            Array.isArray(side.count) &&
            Array.isArray(side.iso),
        ),
    )
  );
}

function isRetryableHttpStatus(status: number | undefined) {
  return (
    status === 408 || (status !== undefined && status >= 500 && status < 600)
  );
}

// A failure `ServiceHyperliquid.getPerpLiquidationMap` raised itself is told
// by its code, which the background bridge keeps, never by its message.
function getServiceFailureReason(
  code: unknown,
  httpStatus: number | undefined,
): IPerpLiquidationMapClientErrorReason | undefined {
  switch (code) {
    case EPerpLiquidationMapErrorCode.Timeout:
      return 'timeout';
    case EPerpLiquidationMapErrorCode.EndpointChanged:
    case EPerpLiquidationMapErrorCode.Network:
    case EPerpLiquidationMapErrorCode.UpstreamUnavailable:
      return 'network';
    case EPerpLiquidationMapErrorCode.InvalidResponse:
      return 'invalidResponse';
    case EPerpLiquidationMapErrorCode.HttpStatus:
      if (httpStatus === 429) return 'rateLimited';
      return isRetryableHttpStatus(httpStatus) ? 'network' : 'unexpected';
    default:
      return undefined;
  }
}

function classifyError(error: unknown): PerpLiquidationMapClientError {
  if (error instanceof PerpLiquidationMapClientError) {
    return error;
  }
  const plain = toPlainErrorObject(error);
  const message = typeof plain.message === 'string' ? plain.message : '';
  const code = typeof plain.code === 'string' ? plain.code : '';
  const responseStatus =
    isRecord(error) &&
    isRecord(error.response) &&
    typeof error.response.status === 'number'
      ? error.response.status
      : undefined;
  const httpStatus =
    responseStatus ??
    (typeof plain.httpStatusCode === 'number'
      ? plain.httpStatusCode
      : undefined);
  const serviceReason = getServiceFailureReason(plain.code, httpStatus);
  if (serviceReason) {
    return new PerpLiquidationMapClientError(serviceReason, 'backend');
  }

  if (
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    /timeout|timed out/i.test(message)
  ) {
    return new PerpLiquidationMapClientError('timeout', 'backend');
  }
  if (httpStatus === 429 || /rate.?limit/i.test(message)) {
    return new PerpLiquidationMapClientError('rateLimited', 'backend');
  }
  if (
    isTransientNetworkLikeError(error) ||
    isRetryableHttpStatus(httpStatus) ||
    (httpStatus === undefined &&
      ((isRecord(error) && Boolean(error.isAxiosError)) ||
        /network|ECONNREFUSED|ENOTFOUND/i.test(message)))
  ) {
    return new PerpLiquidationMapClientError('network', 'backend');
  }
  return new PerpLiquidationMapClientError('unexpected', 'backend');
}

async function readLiquidationMapFromBackend({
  coin,
  endpoint,
  includePrevious,
}: {
  coin: string;
  endpoint: string;
  includePrevious: boolean;
}): Promise<IPerpLiquidationMapClientResult> {
  let body: unknown;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  const requestPromise =
    backgroundApiProxy.serviceHyperliquid.getPerpLiquidationMap({
      coin,
      includePrevious,
      expectedEndpoint: endpoint,
    });
  // Prevent unhandled rejection if the outer deadline rejects first.
  void requestPromise.catch(() => undefined);
  const deadlinePromise = new Promise<never>((_resolve, reject) => {
    deadlineTimer = setTimeout(() => {
      reject(new PerpLiquidationMapClientError('timeout', 'backend'));
    }, BACKEND_READ_DEADLINE_MS);
  });
  try {
    body = await Promise.race([requestPromise, deadlinePromise]);
  } catch (error) {
    throw classifyError(error);
  } finally {
    if (deadlineTimer !== undefined) {
      clearTimeout(deadlineTimer);
    }
  }

  if (
    !isRecord(body) ||
    body.coin !== coin ||
    (body.status !== 'ready' && body.status !== 'noMarket') ||
    !isSnapshot(body.snapshot)
  ) {
    throw new PerpLiquidationMapClientError('invalidResponse', 'backend');
  }

  const snapshot: IHydromancerLiquidationMapSnapshot = {
    snapshotId: body.snapshot.snapshotId,
    asOf: body.snapshot.asOf,
    nextAtEstimate: body.snapshot.nextAtEstimate,
  };

  if (body.status === 'noMarket') {
    return {
      coin: body.coin,
      status: 'noMarket',
      snapshot,
    };
  }

  if (!isLiquidationMap(body.map) || body.map.market !== coin) {
    throw new PerpLiquidationMapClientError('invalidResponse', 'backend');
  }

  const previousMap =
    isLiquidationMap(body.previousMap) && body.previousMap.market === coin
      ? body.previousMap
      : undefined;

  return {
    coin: body.coin,
    status: 'ready',
    snapshot,
    map: body.map,
    previousMap,
  };
}

/**
 * Fetches `coin`'s liquidation map from OneKey's utility backend. Concurrent
 * callers for the same endpoint and coin share one request, and completed reads
 * are reused until the next snapshot is due.
 */
export function fetchPerpLiquidationMapData({
  coin,
  endpoint,
  includePrevious = false,
}: {
  coin: string;
  endpoint: string;
  includePrevious?: boolean;
}): Promise<IPerpLiquidationMapClientResult> {
  const cacheKey = `${endpoint}:${coin}`;
  const cached = cachedReads.get(cacheKey);
  if (
    cached &&
    (!includePrevious || cached.includesPrevious) &&
    (cached.freshUntil === undefined || Date.now() < cached.freshUntil)
  ) {
    // Refresh insertion order for bounded LRU eviction.
    cachedReads.delete(cacheKey);
    cachedReads.set(cacheKey, cached);
    return cached.promise;
  }

  const read: ICachedRead = {
    includesPrevious: Boolean(includePrevious),
    promise: readLiquidationMapFromBackend({
      coin,
      endpoint,
      includePrevious: Boolean(includePrevious),
    }),
  };
  cachedReads.delete(cacheKey);
  cachedReads.set(cacheKey, read);
  while (cachedReads.size > MAP_CACHE_SIZE) {
    const oldest = cachedReads.keys().next().value;
    if (oldest === undefined) break;
    cachedReads.delete(oldest);
  }

  read.promise.then(
    (result) => {
      const readAt = Date.now();
      read.freshUntil = Math.max(
        readAt + INDEX_REUSE_MIN_MS,
        Math.min(
          result.snapshot.nextAtEstimate,
          readAt + PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
        ),
      );
    },
    () => {
      if (cachedReads.get(cacheKey) === read) {
        cachedReads.delete(cacheKey);
      }
    },
  );

  return read.promise;
}

/** For tests: forgets every cached read. */
export function resetPerpLiquidationMapClient() {
  cachedReads.clear();
}
