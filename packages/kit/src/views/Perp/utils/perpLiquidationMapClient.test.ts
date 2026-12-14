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

type IReply = { status: number; body?: unknown };
type IHandler = (path: string, init: RequestInit) => IReply | Promise<IReply>;

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>();
let sessionCount = 0;

function serve(handler: IHandler) {
  mockFetch.mockImplementation(async (url, init) => {
    const { status, body } = await handler(url.replace(API, ''), init);
    return {
      status,
      text: async () => (body === undefined ? '' : JSON.stringify(body)),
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
    serveWithSession(() => ({ status: 200, body: INDEX }));

    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/session')).toHaveLength(1);

    // Less than a minute of it is left.
    jest.setSystemTime(NOW + HOUR_MS - 30_000);
    await fetchPerpLiquidationMapSnapshotIndex(KEY);
    expect(calls('/session')).toHaveLength(2);
    const lastCall = calls('/liquidation-map/snapshot').at(-1);
    expect(lastCall?.[1].headers).toEqual({ Authorization: 'Bearer token-2' });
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
    expect(await getReason(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'unexpected',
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

    expect(await getReason(fetchPerpLiquidationMapSnapshotIndex(KEY))).toBe(
      'unexpected',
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
      'Liquidation map request failed: originNotAllowed',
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

    expect(
      await getReason(
        fetchPerpLiquidationMap({
          market: 'BTC',
          publishableKey: KEY,
          revision: REVISION,
        }),
      ),
    ).toBe('unexpected');
  });
});
