import { useEffect, useState } from 'react';

import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import {
  PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
  PerpLiquidationMapClientError,
  fetchPerpLiquidationMapData,
} from '../utils/perpLiquidationMapClient';

import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
} from '../utils/perpLiquidationMap';
import type { IPerpLiquidationMapClientErrorReason } from '../utils/perpLiquidationMapClient';

// How long after the expected snapshot time the backend is queried again, plus
// random jitter so active clients do not synchronize at snapshot boundaries.
const NEXT_SNAPSHOT_GRACE_MS = 5000;
const NEXT_SNAPSHOT_JITTER_MS = 15_000;
// While the expected snapshot is late, or after a failed read.
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;
const MAX_SEEN_MAPS = 16;

export interface IPerpLiquidationMapLiveData {
  /**
   * `ready` has a map; `noMarket` means the provider has none for the coin;
   * `error` carries `errorReason`.
   */
  status: 'idle' | 'loading' | 'ready' | 'noMarket' | 'error';
  errorReason?: IPerpLiquidationMapClientErrorReason;
  /** The market the rest describes. */
  coin?: string;
  snapshot?: IHydromancerLiquidationMapSnapshot;
  map?: IHydromancerLiquidationMap;
  /** The map of the snapshot before, for change marks. */
  previousMap?: IHydromancerLiquidationMap;
}

const IDLE: IPerpLiquidationMapLiveData = { status: 'idle' };

// Fallback map memory across adjacent snapshot transitions on an open page,
// used when the backend itself cold-started without a previous revision cached.
const seenMaps = new Map<
  string,
  {
    current: {
      revision: string;
      snapshot: IHydromancerLiquidationMapSnapshot;
      map: IHydromancerLiquidationMap;
    };
    previous?: { revision: string; map: IHydromancerLiquidationMap };
  }
>();

function areSnapshotsAdjacent(
  previous: IHydromancerLiquidationMapSnapshot,
  current: IHydromancerLiquidationMapSnapshot,
): boolean {
  if (current.asOf <= previous.asOf) return false;
  const expectedInterval = Math.max(
    previous.nextAtEstimate - previous.asOf,
    60_000,
  );
  return current.asOf - previous.asOf <= expectedInterval * 1.5;
}

function rememberMap(
  key: string,
  map: IHydromancerLiquidationMap,
  snapshot: IHydromancerLiquidationMapSnapshot,
  backendPreviousMap?: IHydromancerLiquidationMap,
): IHydromancerLiquidationMap | undefined {
  const seen = seenMaps.get(key);
  if (seen?.current.revision === map.revision) {
    if (backendPreviousMap && backendPreviousMap.revision !== map.revision) {
      seen.previous = {
        revision: backendPreviousMap.revision,
        map: backendPreviousMap,
      };
    }
    seenMaps.delete(key);
    seenMaps.set(key, seen);
    return seen.previous?.map;
  }
  let previous:
    | { revision: string; map: IHydromancerLiquidationMap }
    | undefined;
  if (backendPreviousMap && backendPreviousMap.revision !== map.revision) {
    previous = {
      revision: backendPreviousMap.revision,
      map: backendPreviousMap,
    };
  } else if (
    seen?.current &&
    areSnapshotsAdjacent(seen.current.snapshot, snapshot)
  ) {
    previous = { revision: seen.current.revision, map: seen.current.map };
  }
  seenMaps.delete(key);
  seenMaps.set(key, {
    current: { revision: map.revision, snapshot, map },
    previous,
  });
  while (seenMaps.size > MAX_SEEN_MAPS) {
    const oldest = seenMaps.keys().next().value;
    if (oldest === undefined) break;
    seenMaps.delete(oldest);
  }
  return previous?.map;
}

/** For tests: forgets the maps seen so far. */
export function resetPerpLiquidationMapLiveData() {
  seenMaps.clear();
}

function describeFailure(error: unknown): {
  reason: IPerpLiquidationMapClientErrorReason;
  step: string;
  errorName?: string;
} {
  if (error instanceof PerpLiquidationMapClientError) {
    return { reason: error.reason, step: error.step };
  }
  return {
    reason: 'unexpected',
    step: 'unknown',
    errorName: toPlainErrorObject(error).name,
  };
}

/**
 * The live liquidation map of `coin`, fetched from OneKey's utility backend
 * and refreshed as each snapshot is replaced (about every 12 minutes). Idle
 * while `isEnabled` is false.
 */
export function usePerpLiquidationMapLiveData({
  coin,
  endpoint,
  isEnabled,
  isVisible,
  withPrevious,
}: {
  coin: string;
  endpoint: string;
  isEnabled: boolean;
  /** False while the chart is hidden: the map is kept, and not refreshed. */
  isVisible: boolean;
  /** Also request the snapshot before, for change marks. */
  withPrevious: boolean;
}): IPerpLiquidationMapLiveData {
  const [{ data }, setState] = useState<{
    endpoint?: string;
    data: IPerpLiquidationMapLiveData;
  }>({ data: IDLE });

  useEffect(() => {
    if (!isEnabled || !coin || !endpoint) {
      setState({ data: IDLE });
      return undefined;
    }
    // A hidden chart keeps its last result only while its coin and endpoint
    // stay the same; otherwise clear stale data without starting a request or
    // timer. Shown again, the read below runs only if needed.
    if (!isVisible) {
      setState((current) => {
        if (
          current.endpoint === endpoint &&
          current.data.coin === coin &&
          current.data.status !== 'loading'
        ) {
          return current;
        }
        return current.data === IDLE ? current : { data: IDLE };
      });
      return undefined;
    }
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastSnapshotId: string | undefined;
    let lastLoggedFailure: string | undefined;

    const logFailure = (error: unknown) => {
      const failure = describeFailure(error);
      const text = stringUtils.stableStringify({ read: 'map', ...failure });
      if (lastLoggedFailure !== text) {
        lastLoggedFailure = text;
        defaultLogger.app.error.log(
          `Perps liquidation map read failed: ${text}`,
        );
      }
      return failure.reason;
    };

    const load = async () => {
      const loadAgainIn = (delayMs: number) => {
        timer = setTimeout(() => void load(), delayMs);
      };
      try {
        const result = await fetchPerpLiquidationMapData({
          coin,
          endpoint,
          includePrevious: withPrevious,
        });
        if (isStopped) return;

        if (result.status === 'ready' && result.map) {
          const previousMap = rememberMap(
            `${endpoint}:${coin}`,
            result.map,
            result.snapshot,
            withPrevious ? result.previousMap : undefined,
          );
          setState({
            endpoint,
            data: {
              status: 'ready',
              coin: result.coin,
              snapshot: result.snapshot,
              map: result.map,
              previousMap: withPrevious ? previousMap : undefined,
            },
          });
        } else {
          setState({
            endpoint,
            data: {
              status: 'noMarket',
              coin: result.coin,
              snapshot: result.snapshot,
            },
          });
        }

        failures = 0;
        lastLoggedFailure = undefined;
        const isNewSnapshot = lastSnapshotId !== result.snapshot.snapshotId;
        lastSnapshotId = result.snapshot.snapshotId;
        const jitterMs = Math.floor(Math.random() * NEXT_SNAPSHOT_JITTER_MS);
        const untilNext = Math.min(
          result.snapshot.nextAtEstimate -
            Date.now() +
            NEXT_SNAPSHOT_GRACE_MS +
            jitterMs,
          PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
        );
        // A snapshot that is late is asked for at a slower pace.
        loadAgainIn(
          isNewSnapshot && untilNext > 0
            ? untilNext
            : Math.max(untilNext, RETRY_BASE_MS),
        );
      } catch (error) {
        if (isStopped) return;
        const errorReason = logFailure(error);
        // What a market has, or that it has none, stays through a passing one.
        const isPassing =
          errorReason === 'network' ||
          errorReason === 'timeout' ||
          errorReason === 'rateLimited';
        setState((current) =>
          isPassing &&
          current.endpoint === endpoint &&
          ['ready', 'noMarket'].includes(current.data.status) &&
          current.data.coin === coin
            ? current
            : { endpoint, data: { status: 'error', errorReason, coin } },
        );
        failures += 1;
        loadAgainIn(
          Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (failures - 1)),
        );
      }
    };

    setState((current) =>
      current.endpoint === endpoint &&
      current.data.coin === coin &&
      current.data.status !== 'loading'
        ? current
        : { endpoint, data: { status: 'loading', coin } },
    );
    void load();
    return () => {
      isStopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [coin, endpoint, isEnabled, isVisible, withPrevious]);

  return data;
}
