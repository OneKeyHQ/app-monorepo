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
  [string, AbortSignal | undefined]
>();
const mockFetchMap = jest.fn<
  Promise<IHydromancerLiquidationMap>,
  [{ market: string; publishableKey: string; revision: string }]
>();

jest.mock('../utils/perpLiquidationMapClient', () => {
  const actual: typeof import('../utils/perpLiquidationMapClient') =
    jest.requireActual('../utils/perpLiquidationMapClient');
  return {
    ...actual,
    fetchPerpLiquidationMapSnapshotIndex: (key: string, signal?: AbortSignal) =>
      mockFetchIndex(key, signal),
    fetchPerpLiquidationMap: (params: {
      market: string;
      publishableKey: string;
      revision: string;
    }) => mockFetchMap(params),
  };
});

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

/** Lets the requests under way answer. */
async function settle() {
  await act(async () => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  });
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
  });
}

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
    expect(mockFetchIndex).toHaveBeenCalledWith(KEY, expect.any(AbortSignal));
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

  it('goes without the snapshot before when it is no longer served', async () => {
    const { result } = renderLive({ withPrevious: true });
    await settle();
    currentIndex = makeIndex(1);
    mockFetchMap.mockImplementation(async ({ market, revision }) => {
      if (revision === 'revision-0') {
        throw new PerpLiquidationMapClientError('expired');
      }
      return makeMap(market, revision);
    });
    await advance(7 * 60_000 + 5000);

    expect(result.current.status).toBe('ready');
    expect(result.current.map?.revision).toBe('revision-1');
    expect(result.current.previousMap).toBeUndefined();
  });

  it('shows nothing for a key the provider refuses, and asks again later', async () => {
    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('originNotAllowed'),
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

  it('keeps the drawn map through a passing failure', async () => {
    const { result } = renderLive();
    await settle();
    const drawn = result.current;

    mockFetchIndex.mockRejectedValue(
      new PerpLiquidationMapClientError('network'),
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
  });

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
    const [[, btcSignal]] = mockFetchIndex.mock.calls;

    rerender({ ...PROPS, coin: 'ETH' });
    expect(btcSignal?.aborted).toBe(true);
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
