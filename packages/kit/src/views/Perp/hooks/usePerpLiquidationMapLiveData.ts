import { useEffect, useState } from 'react';

import {
  PerpLiquidationMapClientError,
  fetchPerpLiquidationMap,
  fetchPerpLiquidationMapSnapshotIndex,
} from '../utils/perpLiquidationMapClient';

import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
} from '../utils/perpLiquidationMap';
import type { IPerpLiquidationMapClientErrorReason } from '../utils/perpLiquidationMapClient';

// How long after the time a snapshot is expected the index is read again.
const NEXT_SNAPSHOT_GRACE_MS = 5000;
// While the expected snapshot is late, or after a failed read.
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 5 * 60_000;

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
  /** The map of the snapshot this page saw before, while still served. */
  previousMap?: IHydromancerLiquidationMap;
}

const IDLE: IPerpLiquidationMapLiveData = { status: 'idle' };

// The revision a market had before its current one, as this page saw them.
// The provider's index names only the current, so the one before is known
// only once a snapshot has changed under an open page.
const seenRevisions = new Map<string, { current: string; previous?: string }>();

function rememberRevision(coin: string, revision: string) {
  const seen = seenRevisions.get(coin);
  if (seen?.current === revision) return seen.previous;
  seenRevisions.set(coin, { current: revision, previous: seen?.current });
  return seen?.current;
}

/** For tests: forgets the revisions seen so far. */
export function resetPerpLiquidationMapLiveData() {
  seenRevisions.clear();
}

/**
 * The provider's live liquidation map of `coin`, read with the user's
 * publishable key, and read again as each snapshot is replaced (about every
 * 12 minutes). Idle without a key or while `isEnabled` is false.
 */
export function usePerpLiquidationMapLiveData({
  coin,
  isEnabled,
  publishableKey,
  withPrevious,
}: {
  coin: string;
  isEnabled: boolean;
  publishableKey: string | undefined;
  /** Also read the snapshot before, for change marks. */
  withPrevious: boolean;
}): IPerpLiquidationMapLiveData {
  const [data, setData] = useState<IPerpLiquidationMapLiveData>(IDLE);

  useEffect(() => {
    if (!isEnabled || !publishableKey || !coin) {
      setData(IDLE);
      return undefined;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastSnapshotId: string | undefined;

    const load = async () => {
      const loadAgainIn = (delayMs: number) => {
        timer = setTimeout(() => void load(), delayMs);
      };
      try {
        const index = await fetchPerpLiquidationMapSnapshotIndex(
          publishableKey,
          controller.signal,
        );
        const snapshot: IHydromancerLiquidationMapSnapshot = {
          snapshotId: index.snapshotId,
          asOf: index.asOf,
          nextAtEstimate: index.nextAtEstimate,
        };
        const revision = index.markets[coin];
        let next: IPerpLiquidationMapLiveData;
        if (revision) {
          const map = await fetchPerpLiquidationMap({
            market: coin,
            publishableKey,
            revision,
          });
          const previousRevision = rememberRevision(coin, revision);
          let previousMap: IHydromancerLiquidationMap | undefined;
          if (withPrevious && previousRevision) {
            // Served for one snapshot only: without it the map has no change
            // marks, and the rest stays.
            previousMap = await fetchPerpLiquidationMap({
              market: coin,
              publishableKey,
              revision: previousRevision,
            }).catch(() => undefined);
          }
          next = { status: 'ready', coin, snapshot, map, previousMap };
        } else {
          next = { status: 'noMarket', coin, snapshot };
        }
        if (controller.signal.aborted) return;
        setData(next);
        failures = 0;
        const isNewSnapshot = lastSnapshotId !== index.snapshotId;
        lastSnapshotId = index.snapshotId;
        const untilNext =
          index.nextAtEstimate - Date.now() + NEXT_SNAPSHOT_GRACE_MS;
        // A snapshot that is late is asked for at a slower pace.
        loadAgainIn(
          isNewSnapshot && untilNext > 0
            ? untilNext
            : Math.max(untilNext, RETRY_BASE_MS),
        );
      } catch (error) {
        if (controller.signal.aborted) return;
        const errorReason =
          error instanceof PerpLiquidationMapClientError
            ? error.reason
            : 'unexpected';
        // A map already drawn stays through a passing failure; a key the
        // provider refuses shows nothing.
        const isPassing =
          errorReason === 'network' || errorReason === 'rateLimited';
        setData((current) =>
          isPassing && current.status === 'ready' && current.coin === coin
            ? current
            : { status: 'error', errorReason, coin },
        );
        failures += 1;
        loadAgainIn(
          Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (failures - 1)),
        );
      }
    };

    setData((current) =>
      current.coin === coin && current.status === 'ready'
        ? current
        : { status: 'loading', coin },
    );
    void load();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [coin, isEnabled, publishableKey, withPrevious]);

  return data;
}
