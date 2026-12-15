import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
} from './perpLiquidationMap';

// Hydromancer's Charts frontend API. A publishable key is bound to the page
// origins registered for it, so the page itself makes these calls: a session
// minted elsewhere is refused.
const API_BASE = 'https://api-frontend.hydromancer.xyz/frontend/v1';
// A session is renewed this long before it expires.
const SESSION_RENEW_MARGIN_MS = 60_000;
// Parsed maps kept in memory: a few markets, each with the snapshot before.
const MAP_CACHE_SIZE = 8;
// A request without a full answer by then is given up, so what waits on it
// can ask again.
const REQUEST_TIMEOUT_MS = 20_000;
// An index read serves every chart until the next snapshot is due, and for at
// least and at most this long. A chart reads it again at most this long after
// its last read, too.
const INDEX_REUSE_MIN_MS = 5000;
export const PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS = 15 * 60_000;

export type IPerpLiquidationMapClientErrorReason =
  /** The provider does not know the key. */
  | 'unknownKey'
  /** The key is not registered for this page's origin. */
  | 'originNotAllowed'
  /** The revision is older than the one before the current. */
  | 'expired'
  /** The market has no map. */
  | 'notFound'
  | 'rateLimited'
  /** No answer: offline, blocked, or the request was cut. */
  | 'network'
  /** No full answer in the time a request is given. */
  | 'timeout'
  /** An answer that is not what the provider documents. */
  | 'invalidResponse'
  | 'unexpected';

/** The request to the provider that failed. */
export type IPerpLiquidationMapClientStep = 'session' | 'index' | 'map';

export class PerpLiquidationMapClientError extends OneKeyLocalError {
  reason: IPerpLiquidationMapClientErrorReason;

  step: IPerpLiquidationMapClientStep;

  constructor(
    reason: IPerpLiquidationMapClientErrorReason,
    step: IPerpLiquidationMapClientStep,
  ) {
    // The message never carries the key, the token or the provider's text,
    // which can quote the key.
    super({
      message: `Liquidation map request failed: ${step} ${reason}`,
      autoToast: false,
    });
    this.reason = reason;
    this.step = step;
  }
}

/** The index of a snapshot: when it was taken and each market's revision. */
export interface IPerpLiquidationMapSnapshotIndex extends IHydromancerLiquidationMapSnapshot {
  /** The revision to read each market's map at, by market name. */
  markets: Record<string, string | undefined>;
}

export function normalizePerpLiquidationMapKey(value: string | undefined) {
  return (value ?? '').trim();
}

/** Whether `value` has the form of a publishable key. Only those are used. */
export function isPerpLiquidationMapPublishableKey(value: string | undefined) {
  return /^pk_\S+$/.test(normalizePerpLiquidationMapKey(value));
}

/** Whether `value` has the form of a secret key, which must stay on a server. */
export function isPerpLiquidationMapSecretKey(value: string | undefined) {
  return normalizePerpLiquidationMapKey(value).startsWith('sk_');
}

/**
 * Whether this app can read the live map. A publishable key's session is
 * bound to the origin of a web page, which only the web app has.
 */
export function isPerpLiquidationMapLiveDataSupported() {
  return !!platformEnv.isWeb;
}

/** The saved key to read the live map with, if this app can use one. */
export function getPerpLiquidationMapLiveKey(savedKey: string | undefined) {
  const key = normalizePerpLiquidationMapKey(savedKey);
  return isPerpLiquidationMapLiveDataSupported() &&
    isPerpLiquidationMapPublishableKey(key)
    ? key
    : undefined;
}

interface ISession {
  token: string;
  expiresAt: number;
}

interface IIndexRead {
  promise: Promise<IPerpLiquidationMapSnapshotIndex>;
  /** Set once read. */
  index?: IPerpLiquidationMapSnapshotIndex;
  freshUntil?: number;
}

// Shared by every chart of a key, so none of these requests is tied to one
// caller: each ends by itself, with an answer or at the timeout.
const sessions = new Map<string, Promise<ISession>>();
const indexReads = new Map<string, IIndexRead>();
const maps = new Map<string, Promise<IHydromancerLiquidationMap>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function send(
  step: IPerpLiquidationMapClientStep,
  path: string,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  let text: string;
  let status: number;
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'omit',
    });
    status = response.status;
    // 401 and 429 come without a body.
    text = await response.text();
  } catch {
    throw new PerpLiquidationMapClientError('network', step);
  }
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON: the status decides, and a 200 fails its shape check.
    body = undefined;
  }
  return { status, body };
}

async function request(
  step: IPerpLiquidationMapClientStep,
  path: string,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new PerpLiquidationMapClientError('timeout', step));
      // Ends the request, also while its body is still arriving.
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      send(step, path, { ...init, signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function getFailureReason(
  status: number,
  body: unknown,
): IPerpLiquidationMapClientErrorReason {
  if (status === 429) return 'rateLimited';
  if (status === 410) return 'expired';
  if (status === 404) return 'notFound';
  if (status === 403) {
    const message =
      isRecord(body) && typeof body.error === 'string' ? body.error : '';
    return message.includes('origin') ? 'originNotAllowed' : 'unknownKey';
  }
  return 'unexpected';
}

async function createSession(publishableKey: string): Promise<ISession> {
  const { status, body } = await request('session', '/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishableKey }),
  });
  if (status !== 200) {
    throw new PerpLiquidationMapClientError(
      getFailureReason(status, body),
      'session',
    );
  }
  if (
    !isRecord(body) ||
    typeof body.token !== 'string' ||
    !body.token ||
    typeof body.expiresAt !== 'number'
  ) {
    throw new PerpLiquidationMapClientError('invalidResponse', 'session');
  }
  return { token: body.token, expiresAt: body.expiresAt };
}

function startSession(publishableKey: string) {
  const created = createSession(publishableKey);
  sessions.set(publishableKey, created);
  created.catch(() => {
    // A failed attempt is not kept; the next call asks again.
    if (sessions.get(publishableKey) === created) {
      sessions.delete(publishableKey);
    }
  });
  return created;
}

async function getSession(publishableKey: string): Promise<ISession> {
  const cached = sessions.get(publishableKey);
  if (cached) {
    // An attempt under way that fails, fails for everyone waiting on it.
    const session = await cached;
    if (session.expiresAt - Date.now() > SESSION_RENEW_MARGIN_MS) {
      return session;
    }
    if (sessions.get(publishableKey) === cached) {
      sessions.delete(publishableKey);
    }
  }
  return sessions.get(publishableKey) ?? startSession(publishableKey);
}

async function requestWithSession(
  publishableKey: string,
  step: IPerpLiquidationMapClientStep,
  path: string,
): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const session = await getSession(publishableKey);
    const { status, body } = await request(step, path, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (status === 200) return body;
    // The session ran out early: ask once more with a new one.
    if (status === 401 && attempt === 0) {
      sessions.delete(publishableKey);
    } else {
      throw new PerpLiquidationMapClientError(
        getFailureReason(status, body),
        step,
      );
    }
  }
  throw new PerpLiquidationMapClientError('unexpected', step);
}

/**
 * Asks the provider for a new session with `publishableKey` on this page's
 * origin. Resolves when the key works here; rejects with the reason it does
 * not.
 */
export async function checkPerpLiquidationMapKey(publishableKey: string) {
  // A working session serves the map too.
  await startSession(publishableKey);
}

async function readSnapshotIndex(
  publishableKey: string,
): Promise<IPerpLiquidationMapSnapshotIndex> {
  const body = await requestWithSession(
    publishableKey,
    'index',
    '/liquidation-map/snapshot',
  );
  if (
    !isRecord(body) ||
    typeof body.snapshotId !== 'string' ||
    typeof body.asOf !== 'number' ||
    typeof body.nextAtEstimate !== 'number' ||
    !isRecord(body.markets)
  ) {
    throw new PerpLiquidationMapClientError('invalidResponse', 'index');
  }
  const markets: Record<string, string | undefined> = {};
  for (const [market, revision] of Object.entries(body.markets)) {
    if (typeof revision === 'string' && revision) markets[market] = revision;
  }
  return {
    snapshotId: body.snapshotId,
    asOf: body.asOf,
    nextAtEstimate: body.nextAtEstimate,
    markets,
  };
}

/**
 * The current snapshot: its times and the revision of every market's map.
 * Every chart of a key shares one read: while it is under way, and after it
 * until the next snapshot is due.
 */
export function fetchPerpLiquidationMapSnapshotIndex(
  publishableKey: string,
): Promise<IPerpLiquidationMapSnapshotIndex> {
  const cached = indexReads.get(publishableKey);
  if (
    cached &&
    (cached.freshUntil === undefined || Date.now() < cached.freshUntil)
  ) {
    return cached.promise;
  }
  const read: IIndexRead = { promise: readSnapshotIndex(publishableKey) };
  indexReads.set(publishableKey, read);
  read.promise.then(
    (index) => {
      const readAt = Date.now();
      read.index = index;
      read.freshUntil = Math.max(
        readAt + INDEX_REUSE_MIN_MS,
        Math.min(
          index.nextAtEstimate,
          readAt + PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
        ),
      );
    },
    () => {
      // A failed read is not kept; the next call asks again.
      if (indexReads.get(publishableKey) === read) {
        indexReads.delete(publishableKey);
      }
    },
  );
  return read.promise;
}

function isPositiveNumberText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0;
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

/**
 * The map of `market` at `revision`. A revision never changes, so its map is
 * read once and kept; callers share the request.
 */
export function fetchPerpLiquidationMap({
  market,
  publishableKey,
  revision,
}: {
  market: string;
  publishableKey: string;
  revision: string;
}): Promise<IHydromancerLiquidationMap> {
  const cacheKey = `${revision}/${market}`;
  const cached = maps.get(cacheKey);
  if (cached) return cached;
  // Market names of other dexes carry a colon, which the path takes as it is.
  const path = `/liquidation-map/${encodeURIComponent(
    revision,
  )}/map/${encodeURIComponent(market).replace(/%3A/gi, ':')}.json`;
  const loading = requestWithSession(publishableKey, 'map', path).then(
    (body) => {
      if (!isLiquidationMap(body)) {
        throw new PerpLiquidationMapClientError('invalidResponse', 'map');
      }
      return body;
    },
  );
  maps.set(cacheKey, loading);
  loading.catch((error: unknown) => {
    if (maps.get(cacheKey) === loading) maps.delete(cacheKey);
    // The index that named this revision is out of date: read it again.
    if (
      error instanceof PerpLiquidationMapClientError &&
      error.reason === 'expired' &&
      indexReads.get(publishableKey)?.index?.markets[market] === revision
    ) {
      indexReads.delete(publishableKey);
    }
  });
  while (maps.size > MAP_CACHE_SIZE) {
    const oldest = maps.keys().next().value;
    if (oldest === undefined) break;
    maps.delete(oldest);
  }
  return loading;
}

/** For tests: forgets every session, index and map. */
export function resetPerpLiquidationMapClient() {
  sessions.clear();
  indexReads.clear();
  maps.clear();
}
