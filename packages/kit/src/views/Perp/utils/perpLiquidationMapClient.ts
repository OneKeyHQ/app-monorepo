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
  | 'unexpected';

export class PerpLiquidationMapClientError extends OneKeyLocalError {
  reason: IPerpLiquidationMapClientErrorReason;

  constructor(reason: IPerpLiquidationMapClientErrorReason) {
    // The message never carries the key, the token or the provider's text,
    // which can quote the key.
    super({
      message: `Liquidation map request failed: ${reason}`,
      autoToast: false,
    });
    this.reason = reason;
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

const sessions = new Map<string, Promise<ISession>>();
const maps = new Map<string, Promise<IHydromancerLiquidationMap>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function request(
  path: string,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'omit',
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new PerpLiquidationMapClientError('network');
  }
  let body: unknown;
  try {
    // 401 and 429 come without a body.
    const text = await response.text();
    body = text ? JSON.parse(text) : undefined;
  } catch (error) {
    if (init.signal?.aborted) throw error;
    body = undefined;
  }
  return { status: response.status, body };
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
  const { status, body } = await request('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishableKey }),
  });
  if (status !== 200) {
    throw new PerpLiquidationMapClientError(getFailureReason(status, body));
  }
  if (
    !isRecord(body) ||
    typeof body.token !== 'string' ||
    !body.token ||
    typeof body.expiresAt !== 'number'
  ) {
    throw new PerpLiquidationMapClientError('unexpected');
  }
  return { token: body.token, expiresAt: body.expiresAt };
}

// Every caller of a key shares its session, so asking for one is never tied
// to a single caller's abort signal.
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
    const session = await cached.catch(() => undefined);
    if (session && session.expiresAt - Date.now() > SESSION_RENEW_MARGIN_MS) {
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
  path: string,
  signal?: AbortSignal,
): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const session = await getSession(publishableKey);
    const { status, body } = await request(path, {
      headers: { Authorization: `Bearer ${session.token}` },
      signal,
    });
    if (status === 200) return body;
    // The session ran out early: ask once more with a new one.
    if (status === 401 && attempt === 0) {
      sessions.delete(publishableKey);
    } else {
      throw new PerpLiquidationMapClientError(getFailureReason(status, body));
    }
  }
  throw new PerpLiquidationMapClientError('unexpected');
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

/** The current snapshot: its times and the revision of every market's map. */
export async function fetchPerpLiquidationMapSnapshotIndex(
  publishableKey: string,
  signal?: AbortSignal,
): Promise<IPerpLiquidationMapSnapshotIndex> {
  const body = await requestWithSession(
    publishableKey,
    '/liquidation-map/snapshot',
    signal,
  );
  if (
    !isRecord(body) ||
    typeof body.snapshotId !== 'string' ||
    typeof body.asOf !== 'number' ||
    typeof body.nextAtEstimate !== 'number' ||
    !isRecord(body.markets)
  ) {
    throw new PerpLiquidationMapClientError('unexpected');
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

function isLiquidationMap(body: unknown): body is IHydromancerLiquidationMap {
  return (
    isRecord(body) &&
    typeof body.market === 'string' &&
    typeof body.revision === 'string' &&
    typeof body.markAtSnapshot === 'string' &&
    isRecord(body.grid) &&
    typeof body.grid.levelWidth === 'string' &&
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
 * read once and kept; callers share the request, which is why it takes no
 * abort signal.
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
  const loading = requestWithSession(publishableKey, path).then((body) => {
    if (!isLiquidationMap(body)) {
      throw new PerpLiquidationMapClientError('unexpected');
    }
    return body;
  });
  maps.set(cacheKey, loading);
  loading.catch(() => {
    if (maps.get(cacheKey) === loading) maps.delete(cacheKey);
  });
  while (maps.size > MAP_CACHE_SIZE) {
    const oldest = maps.keys().next().value;
    if (oldest === undefined) break;
    maps.delete(oldest);
  }
  return loading;
}

/** For tests: forgets every session and map. */
export function resetPerpLiquidationMapClient() {
  sessions.clear();
  maps.clear();
}
