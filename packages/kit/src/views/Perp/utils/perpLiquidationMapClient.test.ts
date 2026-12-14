import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  PerpLiquidationMapClientError,
  checkPerpLiquidationMapKey,
  fetchPerpLiquidationMap,
  fetchPerpLiquidationMapSnapshotIndex,
  getPerpLiquidationMapLiveKey,
  isPerpLiquidationMapPublishableKey,
  isPerpLiquidationMapSecretKey,
  resetPerpLiquidationMapClient,
} from './perpLiquidationMapClient';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isWeb: true },
}));

// Fixtures in the form of the provider's keys; neither is a key.
const KEY = 'pk_TEST_FIXTURE';
const SECRET_KEY = 'sk_TEST_FIXTURE';
const API = 'https://api-frontend.hydromancer.xyz/frontend/v1';
const NOW = Date.UTC(2026, 11, 14, 2, 0);
const HOUR_MS = 60 * 60 * 1000;
const REVISION = '20261214_1256840000.06688dfd';

const INDEX = {
  snapshotId: '20261214_1256840000',
  asOf: NOW - 5 * 60_000,
  nextAtEstimate: NOW + 7 * 60_000,
  markets: { BTC: REVISION, 'xyz:GOLD': REVISION },
};
const SIDE = {
  k: [20_000],
  t0: ['100'],
  count: [1],
  iso: ['0'],
  max: ['100'],
};
const MAP = {
  market: 'BTC',
  revision: REVISION,
  grid: { levelWidth: '0.0005', groupSizes: [1] },
  szDecimals: 5,
  collateral: 'USDC',
  markAtSnapshot: '47219',
  tiers: ['0'],
  groups: { '1': { long: SIDE, short: SIDE } },
};

// `text` is a body sent as it is, and `HANGS` one that never arrives.
type IReply = { status: number; body?: unknown; text?: string | typeof HANGS };
type IHandler = (path: string, init: RequestInit) => IReply | Promise<IReply>;

const HANGS = Symbol('hangs');
const TIMEOUT_MS = 20_000;
const never = <T>() => new Promise<T>(() => {});

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>();
let sessionCount = 0;

function serve(handler: IHandler) {
  mockFetch.mockImplementation(async (url, init) => {
    const { status, body, text } = await handler(url.replace(API, ''), init);
    return {
      status,
      text: async () => {
        if (text === HANGS) return never<string>();
        if (text !== undefined) return text;
        return body === undefined ? '' : JSON.stringify(body);
      },
    } as Response;
  });
}

/** Answers `/session` with a token, and everything else with `handler`. */
function serveWithSession(handler: IHandler, expiresInMs = HOUR_MS) {
  serve((path, init) => {
    if (path === '/session') {
      sessionCount += 1;
      return {
        status: 200,
        body: {
          token: `token-${sessionCount}`,
          expiresAt: Date.now() + expiresInMs,
        },
      };
    }
    return handler(path, init);
  });
}

const calls = (path: string) =>
  mockFetch.mock.calls.filter(([url]) => url === `${API}${path}`);

async function getReason(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PerpLiquidationMapClientError) return error.reason;
    throw error;
  }
  return 'resolved';
}

/** The request that failed and why, as `step reason`. */
async function getFailure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PerpLiquidationMapClientError) {
      return `${error.step} ${error.reason}`;
    }
    throw error;
  }
  return 'resolved';
}

const readMap = (revision = REVISION) =>
  fetchPerpLiquidationMap({ market: 'BTC', publishableKey: KEY, revision });

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  mockFetch.mockReset();
  sessionCount = 0;
  platformEnv.isWeb = true;
  resetPerpLiquidationMapClient();
  globalThis.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('key forms', () => {
  it('tells a publishable key from a secret one', () => {
    expect(isPerpLiquidationMapPublishableKey(KEY)).toBe(true);
    expect(isPerpLiquidationMapPublishableKey(`  ${KEY}\n`)).toBe(true);
    expect(isPerpLiquidationMapPublishableKey(SECRET_KEY)).toBe(false);
    expect(isPerpLiquidationMapPublishableKey('pk_')).toBe(false);
    expect(isPerpLiquidationMapPublishableKey('pk_a b')).toBe(false);
    expect(isPerpLiquidationMapPublishableKey(undefined)).toBe(false);

    expect(isPerpLiquidationMapSecretKey(` ${SECRET_KEY}`)).toBe(true);
    expect(isPerpLiquidationMapSecretKey(KEY)).toBe(false);
  });

  it('uses only a saved publishable key, and only on web', () => {
    expect(getPerpLiquidationMapLiveKey(` ${KEY} `)).toBe(KEY);
    expect(getPerpLiquidationMapLiveKey(SECRET_KEY)).toBeUndefined();
    expect(getPerpLiquidationMapLiveKey(undefined)).toBeUndefined();

    platformEnv.isWeb = false;
    expect(getPerpLiquidationMapLiveKey(KEY)).toBeUndefined();
  });
});

describe('fetchPerpLiquidationMapSnapshotIndex', () => {
  it('trades the key for a session and reads the index with its token', async () => {
    serveWithSession(() => ({ status: 200, body: INDEX }));

    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );

    const [[, sessionInit]] = calls('/session');
    expect(sessionInit.method).toBe('POST');
    expect(sessionInit.body).toBe(JSON.stringify({ publishableKey: KEY }));
    expect(sessionInit.credentials).toBe('omit');
    const [[, indexInit]] = calls('/liquidation-map/snapshot');
    expect(indexInit.headers).toEqual({ Authorization: 'Bearer token-1' });
    expect(indexInit.credentials).toBe('omit');
  });

  it('shares one session between calls until it is about to expire', async () => {
    serveWithSession((path) => ({
      status: 200,
      body: path === '/liquidation-map/snapshot' ? INDEX : MAP,
    }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    await readMap();
    expect(calls('/session')).toHaveLength(1);

    // Less than a minute of it is left.
    jest.setSystemTime(NOW + HOUR_MS - 30_000);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/session')).toHaveLength(2);
    const lastCall = calls('/liquidation-map/snapshot').at(-1);
    expect(lastCall?.[1].headers).toEqual({ Authorization: 'Bearer token-2' });
  });

  it('serves every chart from one read until the next snapshot is due', async () => {
    serveWithSession(() => ({ status: 200, body: INDEX }));

    // Charts that open together wait on the same read.
    const [first, second] = await Promise.all([
      fetchPerpLiquidationMapSnapshotIndex(KEY),
      fetchPerpLiquidationMapSnapshotIndex(KEY),
    ]);
    expect(second).toBe(first);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(1);

    // A chart that opens later in the same snapshot.
    jest.setSystemTime(INDEX.nextAtEstimate - 1);
    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toBe(
      first,
    );
    expect(calls('/liquidation-map/snapshot')).toHaveLength(1);

    jest.setSystemTime(INDEX.nextAtEstimate);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('reads once for the charts that ask together while a snapshot is late', async () => {
    serveWithSession(() => ({
      status: 200,
      body: { ...INDEX, nextAtEstimate: NOW - 60_000 },
    }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    jest.setSystemTime(NOW + 4999);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(1);

    jest.setSystemTime(NOW + 5000);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('does not reuse a read for longer than a snapshot lasts', async () => {
    // A device clock far behind the provider's.
    serveWithSession(() => ({
      status: 200,
      body: { ...INDEX, nextAtEstimate: NOW + 24 * HOUR_MS },
    }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    jest.setSystemTime(NOW + 15 * 60_000 - 1);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(1);

    jest.setSystemTime(NOW + 15 * 60_000);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('keeps one read per key', async () => {
    serveWithSession(() => ({ status: 200, body: INDEX }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    await fetchPerpLiquidationMapSnapshotIndex(`${KEY}_OTHER`);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('does not keep a read that failed', async () => {
    let status = 429;
    serveWithSession(() => ({ status, body: status === 200 ? INDEX : {} }));

    expect(await getReason(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'rateLimited',
    );
    status = 200;
    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('reads again once a revision it named is no longer served', async () => {
    serveWithSession((path) =>
      path === '/liquidation-map/snapshot'
        ? { status: 200, body: INDEX }
        : { status: 410, body: { error: 'x' } },
    );

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    // Another revision running out says nothing about the index.
    expect(await getReason(readMap('20261214_1256830000.0000aaaa'))).toBe(
      'expired',
    );
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(1);

    expect(await getReason(readMap())).toBe('expired');
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('asks once more with a new session after a 401', async () => {
    let refusals = 1;
    serveWithSession(() => {
      if (refusals > 0) {
        refusals -= 1;
        return { status: 401 };
      }
      return { status: 200, body: INDEX };
    });

    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );
    expect(calls('/session')).toHaveLength(2);

    // Refused again with the new session, it gives up.
    refusals = 2;
    resetPerpLiquidationMapClient();
    expect(await getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'index unexpected',
    );
  });

  it('leaves out markets without a revision', async () => {
    serveWithSession(() => ({
      status: 200,
      body: { ...INDEX, markets: { BTC: REVISION, ETH: '', SOL: 1 } },
    }));

    const index = await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(index.markets).toEqual({ BTC: REVISION });
  });

  it('refuses an answer in another shape', async () => {
    serveWithSession(() => ({ status: 200, body: { snapshotId: 1 } }));

    expect(await getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'index invalidResponse',
    );
  });
});

describe('failures', () => {
  it.each([
    [403, { error: 'unknown publishable key' }, 'unknownKey'],
    [
      403,
      { error: 'origin is not allowed for this publishable key' },
      'originNotAllowed',
    ],
    [429, undefined, 'rateLimited'],
    [500, { error: 'oops' }, 'unexpected'],
  ])('names why a session was refused: %s %j', async (status, body, reason) => {
    serve(() => ({ status, body }));

    expect(await getReason(checkPerpLiquidationMapKey(KEY))).toBe(reason);
  });

  it.each([
    [404, 'notFound'],
    [410, 'expired'],
    [429, 'rateLimited'],
  ])('names why a map was refused: %s', async (status, reason) => {
    serveWithSession(() => ({ status, body: { error: 'x', code: 'y' } }));

    expect(
      await getReason(
        fetchPerpLiquidationMap({
          market: 'BTC',
          publishableKey: KEY,
          revision: REVISION,
        }),
      ),
    ).toBe(reason);
  });

  it('names a request that got no answer', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));

    expect(await getReason(checkPerpLiquidationMapKey(KEY))).toBe('network');
  });

  it('names an answer that was cut before its end', async () => {
    serveWithSession(() => ({ status: 200 }));
    mockFetch.mockImplementationOnce(async () => {
      return {
        status: 200,
        text: async () => {
          throw new TypeError('network error');
        },
      } as unknown as Response;
    });

    expect(await getFailure(checkPerpLiquidationMapKey(KEY))).toBe(
      'session network',
    );
  });

  it.each([
    ['a refusal', { status: 429 }, 'rateLimited'],
    [
      'an answer that is not JSON',
      { status: 200, text: '<html>' },
      'invalidResponse',
    ],
    ['an empty answer', { status: 200 }, 'invalidResponse'],
  ] as const)(
    'names the request that failed: %s',
    async (_title, reply, reason) => {
      // Of the session.
      serve(() => reply);
      expect(await getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
        `session ${reason}`,
      );
      // Of the index.
      serveWithSession(() => reply);
      expect(await getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
        `index ${reason}`,
      );
      // Of a map.
      expect(await getFailure(readMap())).toBe(`map ${reason}`);
    },
  );

  it('never puts the key or the provider text in its message', async () => {
    serve(() => ({
      status: 403,
      body: { error: `publishable key ${KEY} is not allowed on this origin` },
    }));

    const error = await checkPerpLiquidationMapKey(KEY).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(PerpLiquidationMapClientError);
    expect((error as PerpLiquidationMapClientError).message).toBe(
      'Liquidation map request failed: session originNotAllowed',
    );
    expect((error as PerpLiquidationMapClientError).autoToast).toBe(false);
  });

  it('asks for a session again after one was refused', async () => {
    serve(() => ({ status: 403, body: { error: 'unknown publishable key' } }));
    expect(await getReason(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'unknownKey',
    );

    serveWithSession(() => ({ status: 200, body: INDEX }));
    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );
  });
});

describe('requests that never end', () => {
  const mapPath = `/liquidation-map/${REVISION}/map/BTC.json`;

  it('gives up a session that never answers, for everyone waiting on it', async () => {
    mockFetch.mockImplementation(() => never<Response>());
    const waiting = [
      getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY)),
      getFailure(readMap()),
    ];
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(calls('/session')).toHaveLength(1);
    const [[, sessionInit]] = calls('/session');
    expect(sessionInit.signal?.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    expect(await Promise.all(waiting)).toEqual([
      'session timeout',
      'session timeout',
    ]);
    // The request itself is ended, not only left.
    expect(sessionInit.signal?.aborted).toBe(true);

    // The same key asks for a new session, and reads with it.
    serveWithSession((path) => ({
      status: 200,
      body: path === mapPath ? MAP : INDEX,
    }));
    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );
    await expect(readMap()).resolves.toEqual(MAP);
    expect(calls('/session')).toHaveLength(2);
  });

  it('gives up a map whose body never arrives, and reads it again', async () => {
    serveWithSession(() => ({ status: 200, text: HANGS }));
    const first = getFailure(readMap());
    const second = getFailure(readMap());
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS);

    expect(await first).toBe('map timeout');
    // The chart that came while it was under way waited on the same request.
    expect(await second).toBe('map timeout');
    expect(calls(mapPath)).toHaveLength(1);
    expect(calls(mapPath)[0][1].signal?.aborted).toBe(true);

    serveWithSession(() => ({ status: 200, body: MAP }));
    await expect(readMap()).resolves.toEqual(MAP);
    expect(calls(mapPath)).toHaveLength(2);
  });

  it('gives up an index that never answers, and reads it again', async () => {
    serveWithSession(() => never<IReply>());
    const reading = getFailure(fetchPerpLiquidationMapSnapshotIndex(KEY));
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS);
    expect(await reading).toBe('index timeout');

    serveWithSession(() => ({ status: 200, body: INDEX }));
    await expect(fetchPerpLiquidationMapSnapshotIndex(KEY)).resolves.toEqual(
      INDEX,
    );
    expect(calls('/liquidation-map/snapshot')).toHaveLength(2);
  });

  it('leaves no timer behind a request that was answered', async () => {
    serveWithSession(() => ({ status: 200, body: INDEX }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('checkPerpLiquidationMapKey', () => {
  it('asks for a new session each time, which then serves the data', async () => {
    serveWithSession(() => ({ status: 200, body: INDEX }));

    await checkPerpLiquidationMapKey(KEY);
    await checkPerpLiquidationMapKey(KEY);
    expect(calls('/session')).toHaveLength(2);

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/session')).toHaveLength(2);
    const [[, indexInit]] = calls('/liquidation-map/snapshot');
    expect(indexInit.headers).toEqual({ Authorization: 'Bearer token-2' });
  });
});

describe('fetchPerpLiquidationMap', () => {
  const mapPath = `/liquidation-map/${REVISION}/map/BTC.json`;

  it('reads the map of a revision once', async () => {
    serveWithSession(() => ({ status: 200, body: MAP }));

    const first = await fetchPerpLiquidationMap({
      market: 'BTC',
      publishableKey: KEY,
      revision: REVISION,
    });
    const second = await fetchPerpLiquidationMap({
      market: 'BTC',
      publishableKey: KEY,
      revision: REVISION,
    });

    expect(first).toEqual(MAP);
    expect(second).toBe(first);
    expect(calls(mapPath)).toHaveLength(1);
  });

  it('keeps the colon of a market on another dex in the path', async () => {
    serveWithSession(() => ({
      status: 200,
      body: { ...MAP, market: 'xyz:GOLD' },
    }));

    await fetchPerpLiquidationMap({
      market: 'xyz:GOLD',
      publishableKey: KEY,
      revision: REVISION,
    });

    expect(
      calls(`/liquidation-map/${REVISION}/map/xyz:GOLD.json`),
    ).toHaveLength(1);
  });

  it('does not keep a map that failed to load', async () => {
    let status = 500;
    serveWithSession(() => ({ status, body: status === 200 ? MAP : {} }));
    const read = () =>
      fetchPerpLiquidationMap({
        market: 'BTC',
        publishableKey: KEY,
        revision: REVISION,
      });

    expect(await getReason(read())).toBe('unexpected');
    status = 200;
    await expect(read()).resolves.toEqual(MAP);
    expect(calls(mapPath)).toHaveLength(2);
  });

  it('refuses an answer in another shape', async () => {
    serveWithSession(() => ({
      status: 200,
      body: { ...MAP, groups: { '1': { long: SIDE } } },
    }));

    expect(await getFailure(readMap())).toBe('map invalidResponse');
  });

  it.each([
    ['a mark price that is not a number', { markAtSnapshot: 'NaN' }],
    ['a mark price of zero', { markAtSnapshot: '0' }],
    ['no mark price', { markAtSnapshot: '' }],
    [
      'a level width that is not a number',
      { grid: { ...MAP.grid, levelWidth: 'n/a' } },
    ],
    ['a level width of zero', { grid: { ...MAP.grid, levelWidth: '0' } }],
  ])('refuses a map with %s, and reads it again', async (_name, change) => {
    let body = { ...MAP, ...change };
    serveWithSession(() => ({ status: 200, body }));

    expect(await getFailure(readMap())).toBe('map invalidResponse');
    body = MAP;
    await expect(readMap()).resolves.toEqual(MAP);
    expect(calls(mapPath)).toHaveLength(2);
  });
});
