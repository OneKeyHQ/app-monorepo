/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { PerpLiquidationMapClientError } from '../utils/perpLiquidationMapClient';

import {
  resetPerpLiquidationMapLiveData,
  usePerpLiquidationMapLiveData,
} from './usePerpLiquidationMapLiveData';

import type { IHydromancerLiquidationMap } from '../utils/perpLiquidationMap';
import type { IPerpLiquidationMapSnapshotIndex } from '../utils/perpLiquidationMapClient';

const mockFetchIndex = jest.fn<
  Promise<IPerpLiquidationMapSnapshotIndex>,
  [string]
>();
const mockFetchMap = jest.fn<
  Promise<IHydromancerLiquidationMap>,
  [{ market: string; publishableKey: string; revision: string }]
>();
const mockLog = jest.fn<void, [string]>();

jest.mock('../utils/perpLiquidationMapClient', () => {
  const actual: typeof import('../utils/perpLiquidationMapClient') =
    jest.requireActual('../utils/perpLiquidationMapClient');
  return {
    ...actual,
    fetchPerpLiquidationMapSnapshotIndex: (key: string) => mockFetchIndex(key),
    fetchPerpLiquidationMap: (params: {
      market: string;
      publishableKey: string;
      revision: string;
    }) => mockFetchMap(params),
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: (text: string) => mockLog(text) } } },
}));

const actualClient: typeof import('../utils/perpLiquidationMapClient') =
  jest.requireActual('../utils/perpLiquidationMapClient');

// A fixture in the form of the provider's key; it is not a key.
const KEY = 'pk_TEST_FIXTURE';
const NOW = Date.UTC(2026, 11, 14, 2, 0);
const INTERVAL_MS = 12 * 60_000;

function makeIndex(
  sequence: number,
  markets: string[] = ['BTC', 'ETH'],
): IPerpLiquidationMapSnapshotIndex {
  const asOf = NOW - 5 * 60_000 + sequence * INTERVAL_MS;
  return {
    snapshotId: `snapshot-${sequence}`,
    asOf,
    nextAtEstimate: asOf + INTERVAL_MS,
    markets: Object.fromEntries(
      markets.map((market) => [market, `revision-${sequence}`]),
    ),
  };
}

function makeMap(market: string, revision: string): IHydromancerLiquidationMap {
  const side = { k: [1], t0: ['1'], count: [1], iso: ['0'], max: ['1'] };
  return {
    market,
    revision,
    grid: { levelWidth: '0.0005', groupSizes: [1] },
    szDecimals: 5,
    collateral: 'USDC',
    markAtSnapshot: '47219',
    tiers: ['0'],
    groups: { '1': { long: side, short: side } },
  };
}

type IProps = Parameters<typeof usePerpLiquidationMapLiveData>[0];
const PROPS: IProps = {
  coin: 'BTC',
  isEnabled: true,
  publishableKey: KEY,
  withPrevious: false,
};

function renderLive(props: Partial<IProps> = {}) {
  return renderHook(
    (current: IProps) => usePerpLiquidationMapLiveData(current),
    { initialProps: { ...PROPS, ...props } },
  );
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** Lets the requests under way answer. */
const settle = () => advance(0);

const logged = () => mockLog.mock.calls.map(([text]) => text);
const failure = (fields: Record<string, string>) =>
  `Perps liquidation map read failed: ${JSON.stringify(fields)}`;

let currentIndex: IPerpLiquidationMapSnapshotIndex;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  resetPerpLiquidationMapLiveData();
  currentIndex = makeIndex(0);
  mockFetchIndex.mockImplementation(async () => currentIndex);
  mockFetchMap.mockImplementation(async ({ market, revision }) =>
    makeMap(market, revision),
  );
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePerpLiquidationMapLiveData', () => {
  it('stays idle without a key or while switched off', async () => {
    const withoutKey = renderLive({ publishableKey: undefined });
    const switchedOff = renderLive({ isEnabled: false });
    await settle();

    expect(withoutKey.result.current).toEqual({ status: 'idle' });
    expect(switchedOff.result.current).toEqual({ status: 'idle' });
    expect(mockFetchIndex).not.toHaveBeenCalled();
  });

  it("reads the coin's map at the revision the index names", async () => {
    const { result } = renderLive();
    expect(result.current).toEqual({ status: 'loading', coin: 'BTC' });

    await settle();
    expect(mockFetchIndex).toHaveBeenCalledWith(KEY);
    expect(mockFetchMap).toHaveBeenCalledTimes(1);
    expect(mockFetchMap).toHaveBeenCalledWith({
      market: 'BTC',
      publishableKey: KEY,
      revision: 'revision-0',
    });
    expect(result.current).toEqual({
      status: 'ready',
      coin: 'BTC',
      snapshot: {
        snapshotId: 'snapshot-0',
        asOf: currentIndex.asOf,
        nextAtEstimate: currentIndex.nextAtEstimate,
      },
      map: makeMap('BTC', 'revision-0'),
      previousMap: undefined,
    });
  });

  it('says when the provider has no map of the coin', async () => {
    const { result } = renderLive({ coin: 'DOGE' });
    await settle();

    expect(result.current.status).toBe('noMarket');
    expect(result.current.map).toBeUndefined();
    expect(mockFetchMap).not.toHaveBeenCalled();
  });

  it('reads again once the next snapshot is due', async () => {
    const { result } = renderLive();
    await settle();
    expect(mockFetchIndex).toHaveBeenCalledTimes(1);

    // Seven minutes to the next snapshot, and a few seconds for it to land.
    await advance(7 * 60_000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(1);
    currentIndex = makeIndex(1);
    await advance(5000);

    expect(mockFetchIndex).toHaveBeenCalledTimes(2);
    expect(result.current.snapshot?.snapshotId).toBe('snapshot-1');
    expect(result.current.map?.revision).toBe('revision-1');
  });

  it('keeps asking at a slower pace while the next snapshot is late', async () => {
    renderLive();
    await settle();

    // Due, but the index still names the same snapshot.
    await advance(7 * 60_000 + 5000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(2);
    await advance(29_000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(3);
  });

  it('reads again within 15 minutes when this clock is behind the provider’s', async () => {
    // The provider's clock is a day ahead: its next snapshot looks a day away.
    const DAY_MS = 24 * 60 * 60_000;
    const index = makeIndex(0);
    currentIndex = {
      ...index,
      asOf: index.asOf + DAY_MS,
      nextAtEstimate: index.nextAtEstimate + DAY_MS,
    };
    renderLive();
    await settle();
    expect(mockFetchIndex).toHaveBeenCalledTimes(1);

    // No longer than the client reuses an index read.
    await advance(15 * 60_000 - 1);
    expect(mockFetchIndex).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockFetchIndex).toHaveBeenCalledTimes(2);
  });

  it('adds the map of the snapshot it saw before, when asked to', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    // Nothing was seen before the first snapshot.
    expect(result.current.previousMap).toBeUndefined();
    expect(mockFetchMap).toHaveBeenCalledTimes(1);

    currentIndex = makeIndex(1);
    await advance(7 * 60_000 + 5000);

    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap?.revision).toBe('revision-0');
  });

  it('keeps the map before through a read that finds the same snapshot', async () => {
    const seen: (string | undefined)[] = [];
    renderHook(() => {
      const data = usePerpLiquidationMapLiveData({
        ...PROPS,
        withPrevious: true,
      });
      seen.push(data.previousMap?.revision);
      return data;
    });
    await settle();
    currentIndex = makeIndex(1);
    await advance(7 * 60_000 + 5000);
    expect(seen.at(-1)).toBe('revision-0');
    const readsBefore = mockFetchMap.mock.calls.length;
    seen.length = 0;

    // The next snapshot is late: the index still names this one.
    await advance(INTERVAL_MS);
    expect(mockFetchIndex).toHaveBeenCalledTimes(3);
    // Never drawn without its change marks in between, and not read again.
    expect(seen).not.toContain(undefined);
    expect(
      mockFetchMap.mock.calls
        .slice(readsBefore)
        .map(([{ revision }]) => revision),
    ).toEqual(['revision-1']);
  });

  it('draws the map before the one before it has come', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    currentIndex = makeIndex(1);
    let releasePrevious: (map: IHydromancerLiquidationMap) => void = () => {};
    mockFetchMap.mockImplementation(({ market, revision }) =>
      revision === 'revision-0'
        ? new Promise((resolve) => {
            releasePrevious = resolve;
          })
        : Promise.resolve(makeMap(market, revision)),
    );
    await advance(7 * 60_000 + 5000);

    expect(result.current.status).toBe('ready');
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap).toBeUndefined();
    // The next read is planned without waiting for it either.
    expect(jest.getTimerCount()).toBe(1);

    releasePrevious(makeMap('BTC', 'revision-0'));
    await settle();
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap?.revision).toBe('revision-0');
  });

  it('leaves out a map before that comes after its snapshot was replaced', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    currentIndex = makeIndex(1);
    let releaseFirst: (map: IHydromancerLiquidationMap) => void = () => {};
    mockFetchMap.mockImplementation(({ market, revision }) =>
      revision === 'revision-0'
        ? new Promise((resolve) => {
            releaseFirst = resolve;
          })
        : Promise.resolve(makeMap(market, revision)),
    );
    await advance(7 * 60_000 + 5000);

    currentIndex = makeIndex(2);
    await advance(INTERVAL_MS);
    expect(result.current.map?.revision).toBe('revision-2');
    expect(result.current.previousMap?.revision).toBe('revision-1');

    releaseFirst(makeMap('BTC', 'revision-0'));
    await settle();
    expect(result.current.previousMap?.revision).toBe('revision-1');
  });

  it('goes without the snapshot before when it is no longer served', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    currentIndex = makeIndex(1);
    mockFetchMap.mockImplementation(async ({ market, revision }) => {
      if (revision === 'revision-0') {
        throw new PerpLiquidationMapClientError('expired', 'map');
      }
      return makeMap(market, revision);
    });
    await advance(7 * 60_000 + 5000);

    expect(result.current.status).toBe('ready');
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap).toBeUndefined();
    expect(logged()).toEqual([
      failure({ read: 'previousMap', reason: 'expired', step: 'map' }),
    ]);

    // Asked for again with each read of the late snapshot, logged once.
    await advance(INTERVAL_MS);
    expect(mockFetchIndex).toHaveBeenCalledTimes(3);
    expect(result.current.status).toBe('ready');
    expect(logged()).toHaveLength(1);
  });

  it('shows nothing for a key the provider refuses, and asks again later', async () => {
    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('originNotAllowed', 'session'),
    );
    const { result } = renderLive();
    await settle();

    expect(result.current).toEqual({
      status: 'error',
      errorReason: 'originNotAllowed',
      coin: 'BTC',
    });

    // The provider may add the origin: the next try picks it up.
    mockFetchIndex.mockImplementation(async () => currentIndex);
    await advance(30_000);
    expect(result.current.status).toBe('ready');
  });

  it.each(['network', 'timeout', 'rateLimited'] as const)(
    'keeps the drawn map through a passing failure: %s',
    async (reason) => {
      const { result } = renderLive();
      await settle();
      const drawn = result.current;

      mockFetchIndex.mockRejectedValue(
        new PerpLiquidationMapClientError(reason, 'index'),
      );
      await advance(7 * 60_000 + 5000);
      expect(mockFetchIndex).toHaveBeenCalledTimes(2);
      expect(result.current).toBe(drawn);

      // Each failed try waits longer than the one before.
      await advance(30_000);
      expect(mockFetchIndex).toHaveBeenCalledTimes(3);
      await advance(30_000);
      expect(mockFetchIndex).toHaveBeenCalledTimes(3);
      await advance(30_000);
      expect(mockFetchIndex).toHaveBeenCalledTimes(4);
    },
  );

  it('follows the coin, and drops an answer that comes for the one before', async () => {
    let releaseBtc: (
      index: IPerpLiquidationMapSnapshotIndex,
    ) => void = () => {};
    mockFetchIndex.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseBtc = resolve;
        }),
    );
    const { result, rerender } = renderLive();

    rerender({ ...PROPS, coin: 'ETH' });
    await settle();
    expect(result.current.coin).toBe('ETH');
    expect(result.current.map?.market).toBe('ETH');

    releaseBtc(currentIndex);
    await settle();
    expect(result.current.map?.market).toBe('ETH');
  });

  it('stops when switched off', async () => {
    const { result, rerender } = renderLive();
    await settle();

    rerender({ ...PROPS, isEnabled: false });
    expect(result.current).toEqual({ status: 'idle' });
    await advance(60 * 60_000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(1);
  });
});

describe('failure log', () => {
  it('logs the read that failed and why, once while it repeats', async () => {
    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('rateLimited', 'index'),
    );
    renderLive();
    await settle();
    const rateLimited = failure({
      read: 'map',
      reason: 'rateLimited',
      step: 'index',
    });
    expect(logged()).toEqual([rateLimited]);

    // The same failure on the next tries.
    await advance(30_000);
    await advance(60_000);
    expect(mockFetchIndex).toHaveBeenCalledTimes(3);
    expect(logged()).toEqual([rateLimited]);

    // Another one.
    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('unknownKey', 'session'),
    );
    await advance(120_000);
    const unknownKey = failure({
      read: 'map',
      reason: 'unknownKey',
      step: 'session',
    });
    expect(logged()).toEqual([rateLimited, unknownKey]);

    // The first one again, after a read that worked.
    mockFetchIndex.mockImplementation(async () => currentIndex);
    await advance(240_000);
    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('rateLimited', 'index'),
    );
    await advance(INTERVAL_MS);
    expect(logged()).toEqual([rateLimited, unknownKey, rateLimited]);
  });

  it('logs only the kind of an error that is not the client’s', async () => {
    mockFetchIndex.mockRejectedValue(new TypeError(`no ${KEY} here`));
    const { result } = renderLive();
    await settle();

    expect(result.current.errorReason).toBe('unexpected');
    expect(logged()).toEqual([
      failure({
        errorName: 'TypeError',
        read: 'map',
        reason: 'unexpected',
        step: 'unknown',
      }),
    ]);
  });

  it('does not log a failure that comes after it stopped', async () => {
    let failIndex: (error: Error) => void = () => {};
    mockFetchIndex.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          failIndex = reject;
        }),
    );
    const first = renderLive();
    first.unmount();
    failIndex(new PerpLiquidationMapClientError('network', 'index'));
    await settle();

    // The same for the map before.
    const second = renderLive({ withPrevious: true });
    await settle();
    currentIndex = makeIndex(1);
    let failPrevious: (error: Error) => void = () => {};
    mockFetchMap.mockImplementation(({ market, revision }) =>
      revision === 'revision-0'
        ? new Promise((_, reject) => {
            failPrevious = reject;
          })
        : Promise.resolve(makeMap(market, revision)),
    );
    await advance(7 * 60_000 + 5000);
    second.rerender({ ...PROPS, withPrevious: true, isEnabled: false });
    failPrevious(new PerpLiquidationMapClientError('timeout', 'map'));
    await settle();

    expect(logged()).toEqual([]);
  });
});

// The hook over the client itself, with only the provider's answers made up.
describe('with the provider client', () => {
  const API = 'https://api-frontend.hydromancer.xyz/frontend/v1';
  const INDEX_PATH = '/liquidation-map/snapshot';
  const mapPath = (market: string, revision: string) =>
    `/liquidation-map/${revision}/map/${market}.json`;
  // `text` is a body sent as it is, or one that is still to arrive.
  type IReply = {
    status: number;
    body?: unknown;
    text?: string | Promise<string>;
  };

  const answer = (path: string): IReply => {
    if (path === '/session') {
      return {
        status: 200,
        body: { token: 'token-fixture', expiresAt: Date.now() + 3_600_000 },
      };
    }
    if (path === INDEX_PATH) return { status: 200, body: currentIndex };
    const [, revision = '', market = ''] =
      /^\/liquidation-map\/(.+)\/map\/(.+)\.json$/.exec(path) ?? [];
    return { status: 200, body: makeMap(market, revision) };
  };
  let provider: (path: string) => IReply;
  const mockFetch = jest.fn(async (url: string) => {
    const { status, body, text } = provider(url.replace(API, ''));
    return {
      status,
      text: async () =>
        text ?? (body === undefined ? '' : JSON.stringify(body)),
    } as Response;
  });
  const requests = (path: string) =>
    mockFetch.mock.calls.filter(([url]) => url === `${API}${path}`).length;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    actualClient.resetPerpLiquidationMapClient();
    mockFetchIndex.mockImplementation((key) =>
      actualClient.fetchPerpLiquidationMapSnapshotIndex(key),
    );
    mockFetchMap.mockImplementation((params) =>
      actualClient.fetchPerpLiquidationMap(params),
    );
    provider = answer;
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('reads the index once for all the charts of a snapshot', async () => {
    currentIndex = makeIndex(0, ['BTC', 'ETH', 'SOL']);
    // Two charts of one market and one of another, opened together.
    const btc = renderLive({ coin: 'BTC' });
    const sameBtc = renderLive({ coin: 'BTC' });
    const eth = renderLive({ coin: 'ETH' });
    await settle();

    expect(btc.result.current.map?.market).toBe('BTC');
    expect(sameBtc.result.current.map?.market).toBe('BTC');
    expect(eth.result.current.map?.market).toBe('ETH');
    expect(requests('/session')).toBe(1);
    expect(requests(INDEX_PATH)).toBe(1);
    expect(requests(mapPath('BTC', 'revision-0'))).toBe(1);
    expect(requests(mapPath('ETH', 'revision-0'))).toBe(1);

    // A chart switched from market to market and back.
    for (const coin of ['SOL', 'ETH', 'SOL', 'BTC']) {
      btc.rerender({ ...PROPS, coin });
      await settle();
    }
    expect(btc.result.current.map?.market).toBe('BTC');
    expect(requests(INDEX_PATH)).toBe(1);
    expect(requests(mapPath('SOL', 'revision-0'))).toBe(1);
    expect(requests(mapPath('BTC', 'revision-0'))).toBe(1);

    // The next snapshot is due for all three at the same time.
    currentIndex = makeIndex(1, ['BTC', 'ETH', 'SOL']);
    await advance(7 * 60_000 + 5000);
    expect(eth.result.current.map?.revision).toBe('revision-1');
    expect(sameBtc.result.current.map?.revision).toBe('revision-1');
    expect(requests(INDEX_PATH)).toBe(2);
    expect(requests(mapPath('BTC', 'revision-1'))).toBe(1);
    expect(requests(mapPath('ETH', 'revision-1'))).toBe(1);
  });

  it('logs each failed request by its place, with nothing of the key or the answer', async () => {
    // The index is refused.
    provider = (path) => (path === INDEX_PATH ? { status: 429 } : answer(path));
    const { result } = renderLive({ withPrevious: true });
    await settle();
    expect(result.current.errorReason).toBe('rateLimited');
    expect(logged()).toEqual([
      failure({ read: 'map', reason: 'rateLimited', step: 'index' }),
    ]);

    // The map is not JSON.
    provider = (path) =>
      path === mapPath('BTC', 'revision-0')
        ? { status: 200, text: `<html>${KEY} token-fixture</html>` }
        : answer(path);
    await advance(30_000);
    expect(result.current.errorReason).toBe('invalidResponse');
    expect(logged().at(-1)).toBe(
      failure({ read: 'map', reason: 'invalidResponse', step: 'map' }),
    );

    provider = answer;
    await advance(60_000);
    expect(result.current.map?.revision).toBe('revision-0');

    // The snapshot before is no longer served. Its map was kept from when it
    // was the one drawn, so it is asked for only once it is out of memory.
    actualClient.resetPerpLiquidationMapClient();
    currentIndex = makeIndex(1);
    provider = (path) =>
      path === mapPath('BTC', 'revision-0')
        ? { status: 410, body: { error: `expired for ${KEY}` } }
        : answer(path);
    await advance(INTERVAL_MS);
    expect(result.current.status).toBe('ready');
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap).toBeUndefined();
    expect(logged().at(-1)).toBe(
      failure({ read: 'previousMap', reason: 'expired', step: 'map' }),
    );

    expect(logged()).toHaveLength(3);
    for (const line of logged()) {
      expect(line).not.toContain(KEY);
      expect(line).not.toContain('token-fixture');
      expect(line).not.toContain('html');
    }
  });

  it('does not draw a map it has no price to place by, and reads it again', async () => {
    // The same revision, at first with a mark price that is not a number.
    provider = (path) =>
      path === mapPath('BTC', 'revision-0')
        ? {
            status: 200,
            body: { ...makeMap('BTC', 'revision-0'), markAtSnapshot: 'NaN' },
          }
        : answer(path);
    const { result } = renderLive();
    await settle();

    expect(result.current.status).toBe('error');
    expect(result.current.errorReason).toBe('invalidResponse');
    expect(result.current.map).toBeUndefined();
    expect(logged()).toEqual([
      failure({ read: 'map', reason: 'invalidResponse', step: 'map' }),
    ]);

    provider = answer;
    await advance(30_000);
    expect(result.current.status).toBe('ready');
    expect(result.current.map?.markAtSnapshot).toBe('47219');
    expect(requests(mapPath('BTC', 'revision-0'))).toBe(2);
  });

  it('draws the map when the one before never arrives', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    // Out of memory, the map before is asked for again.
    actualClient.resetPerpLiquidationMapClient();
    currentIndex = makeIndex(1);
    provider = (path) =>
      path === mapPath('BTC', 'revision-0')
        ? { status: 200, text: new Promise<string>(() => {}) }
        : answer(path);
    await advance(7 * 60_000 + 5000);

    expect(result.current.status).toBe('ready');
    expect(result.current.map?.revision).toBe('revision-1');
    expect(logged()).toEqual([]);

    // Given up at its timeout, with the map still drawn.
    await advance(20_000);
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap).toBeUndefined();
    expect(logged()).toEqual([
      failure({ read: 'previousMap', reason: 'timeout', step: 'map' }),
    ]);
  });
});
