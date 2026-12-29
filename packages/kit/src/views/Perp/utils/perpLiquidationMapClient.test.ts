import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EPerpLiquidationMapErrorCode } from '@onekeyhq/shared/types/hyperliquid/liquidationMap';

import {
  PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
  PerpLiquidationMapClientError,
  fetchPerpLiquidationMapData,
  resetPerpLiquidationMapClient,
} from './perpLiquidationMapClient';

const mockGetPerpLiquidationMap = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getPerpLiquidationMap: (params: unknown) =>
        mockGetPerpLiquidationMap(params),
    },
  },
}));

const ENDPOINT = 'https://utility.onekey-test.test';
const OTHER_ENDPOINT = 'http://127.0.0.1:9010';
const NOW = Date.UTC(2026, 11, 17, 6, 0);
const REVISION = '20261217_1260880000.06688dfd';
const PREV_REVISION = '20261217_1260870000.06688dfd';

const SIDE = {
  k: [20_000],
  t0: ['100'],
  count: [1],
  iso: ['0'],
  max: ['100'],
};

function makeMap(market: string, revision: string) {
  return {
    market,
    revision,
    grid: { levelWidth: '0.0005', groupSizes: [1] },
    szDecimals: 5,
    collateral: 'USDC',
    markAtSnapshot: '47219',
    tiers: ['0'],
    groups: { '1': { long: SIDE, short: SIDE } },
  };
}

function makeSnapshot(offsetMs = 7 * 60_000) {
  return {
    snapshotId: '20261217_1260880000',
    asOf: NOW - 5 * 60_000,
    nextAtEstimate: NOW + offsetMs,
  };
}

async function getFailureReason(promise: Promise<unknown>) {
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
  mockGetPerpLiquidationMap.mockReset();
  resetPerpLiquidationMapClient();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('fetchPerpLiquidationMapData', () => {
  it('fetches map from ServiceHyperliquid and reuses cache until nextAtEstimate', async () => {
    const map = makeMap('BTC', REVISION);
    const snapshot = makeSnapshot();
    mockGetPerpLiquidationMap.mockResolvedValue({
      coin: 'BTC',
      status: 'ready',
      snapshot,
      map,
    });

    const first = await fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
    });
    const second = await fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
    });

    expect(first).toEqual({
      coin: 'BTC',
      status: 'ready',
      snapshot,
      map,
      previousMap: undefined,
    });
    expect(second).toBe(first);
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(1);
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledWith({
      coin: 'BTC',
      includePrevious: false,
      expectedEndpoint: ENDPOINT,
    });

    // Still cached just before nextAtEstimate.
    jest.setSystemTime(snapshot.nextAtEstimate - 1);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(1);

    // Refreshes once nextAtEstimate arrives.
    jest.setSystemTime(snapshot.nextAtEstimate);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(2);
  });

  it('caps cache reuse at PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS and respects minimum 5s reuse', async () => {
    const map = makeMap('BTC', REVISION);
    mockGetPerpLiquidationMap.mockResolvedValue({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(24 * 60 * 60_000),
      map,
    });

    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    jest.setSystemTime(NOW + PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS - 1);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(1);

    jest.setSystemTime(NOW + PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(2);

    // Late snapshot: reused for at least 5 seconds.
    resetPerpLiquidationMapClient();
    const lateNow = Date.now();
    mockGetPerpLiquidationMap.mockClear();
    mockGetPerpLiquidationMap.mockResolvedValue({
      coin: 'BTC',
      status: 'ready',
      snapshot: {
        snapshotId: 'snap-late',
        asOf: lateNow - 15 * 60_000,
        nextAtEstimate: lateNow - 60_000,
      },
      map,
    });
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    jest.setSystemTime(lateNow + 4999);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(1);
    jest.setSystemTime(lateNow + 5000);
    await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(2);
  });

  it('upgrades a cached read when includePrevious=true is requested and isolates endpoints', async () => {
    const map = makeMap('xyz:AAPL', REVISION);
    const previousMap = makeMap('xyz:AAPL', PREV_REVISION);
    mockGetPerpLiquidationMap
      .mockResolvedValueOnce({
        coin: 'xyz:AAPL',
        status: 'ready',
        snapshot: makeSnapshot(),
        map,
      })
      .mockResolvedValueOnce({
        coin: 'xyz:AAPL',
        status: 'ready',
        snapshot: makeSnapshot(),
        map,
        previousMap,
      })
      .mockResolvedValueOnce({
        coin: 'xyz:AAPL',
        status: 'ready',
        snapshot: makeSnapshot(),
        map,
        previousMap,
      });

    const withoutPrev = await fetchPerpLiquidationMapData({
      coin: 'xyz:AAPL',
      endpoint: ENDPOINT,
      includePrevious: false,
    });
    expect(withoutPrev.previousMap).toBeUndefined();

    const withPrev = await fetchPerpLiquidationMapData({
      coin: 'xyz:AAPL',
      endpoint: ENDPOINT,
      includePrevious: true,
    });
    expect(withPrev.previousMap).toEqual(previousMap);

    // Subsequent call without includePrevious can reuse the upgraded entry.
    await fetchPerpLiquidationMapData({
      coin: 'xyz:AAPL',
      endpoint: ENDPOINT,
      includePrevious: false,
    });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(2);

    // Different Utility endpoint gets its own cache slot.
    await fetchPerpLiquidationMapData({
      coin: 'xyz:AAPL',
      endpoint: OTHER_ENDPOINT,
      includePrevious: true,
    });
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(3);
  });

  it('handles noMarket responses and drops malformed previousMap without failing main map', async () => {
    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'DOGE',
      status: 'noMarket',
      snapshot: makeSnapshot(),
      map: null,
    });
    const noMarket = await fetchPerpLiquidationMapData({
      coin: 'DOGE',
      endpoint: ENDPOINT,
    });
    expect(noMarket).toEqual({
      coin: 'DOGE',
      status: 'noMarket',
      snapshot: makeSnapshot(),
    });

    const validMap = makeMap('BTC', REVISION);
    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: validMap,
      previousMap: { ...makeMap('ETH', PREV_REVISION), markAtSnapshot: 'bad' },
    });
    const readyWithBadPrev = await fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
      includePrevious: true,
    });
    expect(readyWithBadPrev.map).toEqual(validMap);
    expect(readyWithBadPrev.previousMap).toBeUndefined();
  });

  it('rejects malformed payloads as invalidResponse and does not keep failed reads cached', async () => {
    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: { ...makeMap('BTC', REVISION), markAtSnapshot: 'NaN' },
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('invalidResponse');

    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: makeMap('ETH', REVISION),
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('invalidResponse');

    // Mismatched top-level body.coin on ready or noMarket must fail validation & evict.
    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'ETH',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: makeMap('BTC', REVISION),
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('invalidResponse');

    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'ETH',
      status: 'noMarket',
      snapshot: makeSnapshot(),
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('invalidResponse');

    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: makeMap('BTC', REVISION),
    });
    const recovered = await fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
    });
    expect(recovered.status).toBe('ready');
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(5);
  });

  it('rejects and evicts stalled backend reads after the 20s client deadline', async () => {
    mockGetPerpLiquidationMap.mockImplementationOnce(
      () => new Promise(() => {}),
    );

    const firstPromise = getFailureReason(
      fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
    );
    const secondCaughtPromise = fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
    }).catch((error: unknown) => error);

    await jest.advanceTimersByTimeAsync(20_000);
    expect(await firstPromise).toBe('timeout');
    expect(await secondCaughtPromise).toMatchObject({ reason: 'timeout' });

    mockGetPerpLiquidationMap.mockResolvedValueOnce({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(),
      map: makeMap('BTC', REVISION),
    });
    const recovered = await fetchPerpLiquidationMapData({
      coin: 'BTC',
      endpoint: ENDPOINT,
    });
    expect(recovered.status).toBe('ready');
    expect(mockGetPerpLiquidationMap).toHaveBeenCalledTimes(2);
  });

  it('classifies timeout, rateLimited, network, invalidResponse, and unexpected errors without leaking endpoint', async () => {
    mockGetPerpLiquidationMap.mockRejectedValueOnce(
      Object.assign(new Error('timeout of 15000ms exceeded'), {
        code: 'ECONNABORTED',
      }),
    );
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('timeout');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      response: { status: 429 },
      message: 'Too Many Requests',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('rateLimited');

    // Cross-bridge serialized 429 / 503 / localized AxiosNetworkError (no .response)
    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      httpStatusCode: 429,
      message: 'Request failed with status code 429',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('rateLimited');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      httpStatusCode: 503,
      message: '服务器内部错误',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('network');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      className: 'AxiosNetworkError',
      message: '网络错误',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('network');

    // Definite HTTP rejections (400/401/404) with isAxiosError must not be
    // treated as transient network failures, whereas transport Axios errors
    // without an HTTP status and 503 responses are transient.
    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 404 },
      message: 'Request failed with status code 404',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('unexpected');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      isAxiosError: true,
      httpStatusCode: 400,
      message: 'Network policy blocked',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('unexpected');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 503 },
      message: 'Service Unavailable',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('network');

    mockGetPerpLiquidationMap.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Socket hang up',
    });
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('network');

    mockGetPerpLiquidationMap.mockRejectedValueOnce(
      new OneKeyLocalError({
        code: EPerpLiquidationMapErrorCode.UpstreamUnavailable,
        message: 'Perps liquidation map upstream unavailable',
      }),
    );
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('network');

    mockGetPerpLiquidationMap.mockRejectedValueOnce(
      new OneKeyLocalError({
        code: EPerpLiquidationMapErrorCode.InvalidResponse,
        message: 'Invalid Perps liquidation map response',
      }),
    );
    expect(
      await getFailureReason(
        fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT }),
      ),
    ).toBe('invalidResponse');

    mockGetPerpLiquidationMap.mockRejectedValueOnce(
      new TypeError(`failed for ${ENDPOINT}`),
    );
    let caught: unknown;
    try {
      await fetchPerpLiquidationMapData({ coin: 'BTC', endpoint: ENDPOINT });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PerpLiquidationMapClientError);
    expect((caught as PerpLiquidationMapClientError).reason).toBe('unexpected');
    expect((caught as Error).message).not.toContain(ENDPOINT);
    expect(backgroundApiProxy.serviceHyperliquid).toBeDefined();
  });
});
