/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { PerpLiquidationMapClientError } from '../utils/perpLiquidationMapClient';

import {
  resetPerpLiquidationMapLiveData,
  usePerpLiquidationMapLiveData,
} from './usePerpLiquidationMapLiveData';

import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
} from '../utils/perpLiquidationMap';
import type { IPerpLiquidationMapClientResult } from '../utils/perpLiquidationMapClient';

const mockFetchData = jest.fn<
  Promise<IPerpLiquidationMapClientResult>,
  [{ coin: string; endpoint: string; includePrevious?: boolean }]
>();
const mockLog = jest.fn<void, [string]>();
const mockRequest = jest.fn<Promise<unknown>, [{ coin: string }]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getPerpLiquidationMap: (params: { coin: string }) => mockRequest(params),
    },
  },
}));

jest.mock('../utils/perpLiquidationMapClient', () => {
  const actual: typeof import('../utils/perpLiquidationMapClient') =
    jest.requireActual('../utils/perpLiquidationMapClient');
  return {
    ...actual,
    fetchPerpLiquidationMapData: (params: {
      coin: string;
      endpoint: string;
      includePrevious?: boolean;
    }) => mockFetchData(params),
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: (text: string) => mockLog(text) } } },
}));

const ENDPOINT = 'https://utility.onekey-test.test';
const NOW = Date.UTC(2026, 11, 17, 2, 0);
const INTERVAL_MS = 12 * 60_000;

function makeSnapshot(sequence: number): IHydromancerLiquidationMapSnapshot {
  const asOf = NOW - 5 * 60_000 + sequence * INTERVAL_MS;
  return {
    snapshotId: `snapshot-${sequence}`,
    asOf,
    nextAtEstimate: asOf + INTERVAL_MS,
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
  endpoint: ENDPOINT,
  isEnabled: true,
  isVisible: true,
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

const settle = () => advance(0);
const logged = () => mockLog.mock.calls.map(([text]) => text);
const failure = (fields: Record<string, string>) =>
  `Perps liquidation map read failed: ${JSON.stringify(fields)}`;

let currentSequence = 0;
let availableCoins = new Set(['BTC', 'ETH']);
let provideBackendPrevious = false;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  jest.spyOn(Math, 'random').mockReturnValue(0);
  resetPerpLiquidationMapLiveData();
  currentSequence = 0;
  availableCoins = new Set(['BTC', 'ETH']);
  provideBackendPrevious = false;
  mockFetchData.mockImplementation(async ({ coin, includePrevious }) => {
    const snapshot = makeSnapshot(currentSequence);
    if (!availableCoins.has(coin)) {
      return { coin, status: 'noMarket', snapshot };
    }
    return {
      coin,
      status: 'ready',
      snapshot,
      map: makeMap(coin, `revision-${currentSequence}`),
      previousMap:
        includePrevious && provideBackendPrevious && currentSequence > 0
          ? makeMap(coin, `revision-${currentSequence - 1}`)
          : undefined,
    };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('usePerpLiquidationMapLiveData', () => {
  it('stays idle without coin/endpoint or while switched off', async () => {
    const withoutEndpoint = renderLive({ endpoint: '' });
    const switchedOff = renderLive({ isEnabled: false });
    await settle();

    expect(withoutEndpoint.result.current).toEqual({ status: 'idle' });
    expect(switchedOff.result.current).toEqual({ status: 'idle' });
    expect(mockFetchData).not.toHaveBeenCalled();
  });

  it('fetches the liquidation map from the backend endpoint', async () => {
    const { result } = renderLive();
    expect(result.current).toEqual({ status: 'loading', coin: 'BTC' });

    await settle();
    expect(mockFetchData).toHaveBeenCalledWith({
      coin: 'BTC',
      endpoint: ENDPOINT,
      includePrevious: false,
    });
    expect(result.current).toEqual({
      status: 'ready',
      coin: 'BTC',
      snapshot: makeSnapshot(0),
      map: makeMap('BTC', 'revision-0'),
      previousMap: undefined,
    });
  });

  it('reports noMarket when the backend returns no market for the coin', async () => {
    const { result } = renderLive({ coin: 'DOGE' });
    await settle();

    expect(result.current.status).toBe('noMarket');
    expect(result.current.map).toBeUndefined();
    const error = new PerpLiquidationMapClientError('network', 'backend');
    mockFetchData.mockRejectedValueOnce(error);
    await advance(7 * 60_000 + 5000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('noMarket');
  });

  it('reads again once the next snapshot is due, with jitter when random > 0', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5); // +7.5s jitter
    const { result } = renderLive();
    await settle();
    expect(mockFetchData).toHaveBeenCalledTimes(1);

    await advance(7 * 60_000 + 5000);
    expect(mockFetchData).toHaveBeenCalledTimes(1);

    currentSequence = 1;
    await advance(7500);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    expect(result.current.snapshot?.snapshotId).toBe('snapshot-1');
    expect(result.current.map?.revision).toBe('revision-1');
  });

  it('keeps asking at a slower pace while the next snapshot is late', async () => {
    renderLive();
    await settle();

    await advance(7 * 60_000 + 5000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    await advance(29_000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(mockFetchData).toHaveBeenCalledTimes(3);
  });

  it('caps refresh delay at 15 minutes when client clock is behind server', async () => {
    const DAY_MS = 24 * 60 * 60_000;
    const base = makeSnapshot(0);
    mockFetchData.mockResolvedValue({
      coin: 'BTC',
      status: 'ready',
      snapshot: {
        ...base,
        asOf: base.asOf + DAY_MS,
        nextAtEstimate: base.nextAtEstimate + DAY_MS,
      },
      map: makeMap('BTC', 'revision-0'),
    });

    renderLive();
    await settle();
    expect(mockFetchData).toHaveBeenCalledTimes(1);

    await advance(15 * 60_000 - 1);
    expect(mockFetchData).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
  });

  it('uses backend previousMap immediately when provided and falls back to locally remembered previousMap across snapshot transitions', async () => {
    provideBackendPrevious = true;
    currentSequence = 1;
    const warmStart = renderLive({ withPrevious: true });
    await settle();
    expect(warmStart.result.current.map?.revision).toBe('revision-1');
    expect(warmStart.result.current.previousMap?.revision).toBe('revision-0');

    // Now test backend cold-start (no previousMap from backend), falling back to local memory.
    warmStart.unmount();
    resetPerpLiquidationMapLiveData();
    provideBackendPrevious = false;
    currentSequence = 0;

    const coldStart = renderLive({ withPrevious: true });
    await settle();
    expect(coldStart.result.current.previousMap).toBeUndefined();

    currentSequence = 1;
    await advance(7 * 60_000 + 5000);
    expect(coldStart.result.current.map?.revision).toBe('revision-1');
    expect(coldStart.result.current.previousMap?.revision).toBe('revision-0');

    // Same snapshot checked again: previousMap stays intact.
    await advance(INTERVAL_MS);
    expect(coldStart.result.current.previousMap?.revision).toBe('revision-0');
  });

  it('preserves backend previousMap across same-revision refreshes and rejects non-adjacent fallback gaps', async () => {
    provideBackendPrevious = true;
    currentSequence = 1;
    const seeded = renderLive({ withPrevious: true });
    await settle();
    expect(mockFetchData).toHaveBeenCalledTimes(1);
    expect(seeded.result.current.previousMap?.revision).toBe('revision-0');

    // Backend cold-starts and omits previousMap on same-revision refresh: seeded R0 remains.
    // currentSequence = 1 schedules its first refresh at the 15-minute cap.
    provideBackendPrevious = false;
    await advance(15 * 60_000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    expect(seeded.result.current.map?.revision).toBe('revision-1');
    expect(seeded.result.current.previousMap?.revision).toBe('revision-0');

    // Skip several snapshots while backend omits previousMap: do not compare across gap.
    currentSequence = 4;
    await advance(INTERVAL_MS);
    expect(mockFetchData).toHaveBeenCalledTimes(3);
    expect(seeded.result.current.map?.revision).toBe('revision-4');
    expect(seeded.result.current.previousMap).toBeUndefined();
  });

  it('clears retained ready map when endpoint changes for the same coin', async () => {
    const { result, rerender } = renderLive();
    await settle();
    expect(result.current.status).toBe('ready');

    mockFetchData.mockRejectedValueOnce(
      new PerpLiquidationMapClientError('network', 'backend'),
    );
    rerender({ ...PROPS, endpoint: 'https://other-utility.onekey-test.test' });
    expect(result.current).toEqual({ status: 'loading', coin: 'BTC' });

    await settle();
    expect(result.current).toEqual({
      status: 'error',
      errorReason: 'network',
      coin: 'BTC',
    });
  });

  it.each(['network', 'timeout', 'rateLimited'] as const)(
    'keeps the drawn map through a passing failure and backs off: %s',
    async (reason) => {
      const { result } = renderLive();
      await settle();
      const drawn = result.current;

      mockFetchData.mockRejectedValue(
        new PerpLiquidationMapClientError(reason, 'backend'),
      );
      await advance(7 * 60_000 + 5000);
      expect(mockFetchData).toHaveBeenCalledTimes(2);
      expect(result.current).toBe(drawn);

      await advance(30_000);
      expect(mockFetchData).toHaveBeenCalledTimes(3);
      await advance(30_000);
      expect(mockFetchData).toHaveBeenCalledTimes(3);
      await advance(30_000);
      expect(mockFetchData).toHaveBeenCalledTimes(4);
    },
  );

  it('shows error on non-passing failure when no map is drawn and recovers on retry', async () => {
    mockFetchData.mockRejectedValueOnce(
      new PerpLiquidationMapClientError('invalidResponse', 'backend'),
    );
    const { result } = renderLive();
    await settle();

    expect(result.current).toEqual({
      status: 'error',
      errorReason: 'invalidResponse',
      coin: 'BTC',
    });

    await advance(30_000);
    expect(result.current.status).toBe('ready');
  });

  it('keeps a read without a map while the market is read again', async () => {
    mockFetchData.mockRejectedValue(
      new PerpLiquidationMapClientError('network', 'backend'),
    );
    const { result, rerender } = renderLive();
    await settle();
    const failed = { status: 'error', errorReason: 'network', coin: 'BTC' };
    // By the timer, with change marks on, and shown again after being hidden.
    await advance(30_000);
    expect(result.current).toEqual(failed);
    for (const props of [{ withPrevious: true }, { isVisible: false }, {}]) {
      rerender({ ...PROPS, ...props });
      expect(result.current).toEqual(failed);
      await settle();
    }
    expect(mockFetchData).toHaveBeenCalledTimes(4);
    rerender({ ...PROPS, coin: 'ETH' });
    expect(result.current).toEqual({ status: 'loading', coin: 'ETH' });
    await settle();
  });

  it('follows the coin and drops stale responses for the previous coin', async () => {
    let releaseBtc: (res: IPerpLiquidationMapClientResult) => void = () => {};
    mockFetchData.mockImplementationOnce(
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

    releaseBtc({
      coin: 'BTC',
      status: 'ready',
      snapshot: makeSnapshot(0),
      map: makeMap('BTC', 'revision-0'),
    });
    await settle();
    expect(result.current.map?.market).toBe('ETH');
  });

  it('stops when switched off', async () => {
    const { result, rerender } = renderLive();
    await settle();

    rerender({ ...PROPS, isEnabled: false });
    expect(result.current).toEqual({ status: 'idle' });
    await advance(60 * 60_000);
    expect(mockFetchData).toHaveBeenCalledTimes(1);
  });

  it('keeps the map and asks for nothing while its chart is hidden', async () => {
    const { result, rerender } = renderLive();
    await settle();
    const drawn = result.current;

    rerender({ ...PROPS, isVisible: false });
    currentSequence = 2;
    await advance(60 * 60_000);
    expect(result.current).toBe(drawn);
    expect(mockFetchData).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    // Shown again, it draws that map and reads the latest one at once.
    rerender(PROPS);
    expect(result.current).toBe(drawn);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    await settle();
    expect(result.current.snapshot?.snapshotId).toBe('snapshot-2');
  });

  it('leaves a retry until its chart is shown again', async () => {
    const { result, rerender } = renderLive();
    await settle();
    const drawn = result.current;
    mockFetchData.mockRejectedValueOnce(
      new PerpLiquidationMapClientError('network', 'backend'),
    );
    await advance(7 * 60_000 + 5000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);

    rerender({ ...PROPS, isVisible: false });
    await advance(60 * 60_000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);

    rerender(PROPS);
    expect(result.current).toBe(drawn);
    expect(mockFetchData).toHaveBeenCalledTimes(3);
    await settle();
  });

  it('clears retained map when endpoint or coin changes while hidden without fetching', async () => {
    const { result, rerender } = renderLive();
    await settle();
    expect(result.current.status).toBe('ready');
    expect(mockFetchData).toHaveBeenCalledTimes(1);

    const nextEndpoint = 'https://other-utility.onekey-test.test';
    rerender({ ...PROPS, isVisible: false, endpoint: nextEndpoint });
    expect(result.current).toEqual({ status: 'idle' });
    await advance(60 * 60_000);
    expect(mockFetchData).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    rerender({ ...PROPS, endpoint: nextEndpoint });
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    await settle();
    expect(result.current.status).toBe('ready');
    expect(result.current.coin).toBe('BTC');

    rerender({
      ...PROPS,
      isVisible: false,
      endpoint: nextEndpoint,
      coin: 'ETH',
    });
    expect(result.current).toEqual({ status: 'idle' });
    await advance(60 * 60_000);
    expect(mockFetchData).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);

    rerender({ ...PROPS, endpoint: nextEndpoint, coin: 'ETH' });
    expect(mockFetchData).toHaveBeenCalledTimes(3);
    await settle();
    expect(result.current.status).toBe('ready');
    expect(result.current.coin).toBe('ETH');
  });

  it('starts once its chart is shown when mounted hidden', async () => {
    const { result, rerender } = renderLive({ isVisible: false });
    await advance(60 * 60_000);
    expect(result.current).toEqual({ status: 'idle' });
    expect(mockFetchData).not.toHaveBeenCalled();

    rerender(PROPS);
    await settle();
    expect(result.current.status).toBe('ready');
  });

  it('shown again, sends a request only once its snapshot is due to be replaced', async () => {
    const client: typeof import('../utils/perpLiquidationMapClient') =
      jest.requireActual('../utils/perpLiquidationMapClient');
    client.resetPerpLiquidationMapClient();
    mockFetchData.mockImplementation((params) =>
      client.fetchPerpLiquidationMapData(params),
    );
    mockRequest.mockImplementation(async ({ coin }) => ({
      coin,
      status: 'ready',
      snapshot: makeSnapshot(currentSequence),
      map: makeMap(coin, `revision-${currentSequence}`),
    }));
    const { result, rerender } = renderLive();
    await settle();
    expect(mockRequest).toHaveBeenCalledTimes(1);

    // The next snapshot is due in 7 minutes.
    rerender({ ...PROPS, isVisible: false });
    await advance(60_000);
    rerender(PROPS);
    await settle();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(result.current.snapshot?.snapshotId).toBe('snapshot-0');

    rerender({ ...PROPS, isVisible: false });
    currentSequence = 1;
    await advance(10 * 60_000);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    rerender(PROPS);
    expect(mockRequest).toHaveBeenCalledTimes(2);
    await settle();
    expect(result.current.snapshot?.snapshotId).toBe('snapshot-1');
  });

  it('logs failures once while repeating and omits secrets/endpoints', async () => {
    mockFetchData.mockRejectedValue(
      new PerpLiquidationMapClientError('rateLimited', 'backend'),
    );
    renderLive();
    await settle();
    const rateLimited = failure({
      read: 'map',
      reason: 'rateLimited',
      step: 'backend',
    });
    expect(logged()).toEqual([rateLimited]);

    await advance(30_000);
    await advance(60_000);
    expect(logged()).toEqual([rateLimited]);

    mockFetchData.mockRejectedValueOnce(
      new TypeError(`failed for ${ENDPOINT}`),
    );
    await advance(120_000);
    expect(logged()).toEqual([
      rateLimited,
      failure({
        errorName: 'TypeError',
        read: 'map',
        reason: 'unexpected',
        step: 'unknown',
      }),
    ]);
    for (const line of logged()) {
      expect(line).not.toContain(ENDPOINT);
    }
  });
});
