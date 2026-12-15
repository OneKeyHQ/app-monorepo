import { useEffect, useState } from 'react';

import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import {
  PERP_LIQUIDATION_MAP_INDEX_REUSE_MAX_MS,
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

/** The map a failed read was for: the one drawn, or the one before it. */
type IFailedRead = 'map' | 'previousMap';

/**
 * Where a read failed and why, with nothing of the key, the session or the
 * answer in it.
 */
function describeFailure(error: unknown): {
  reason: IPerpLiquidationMapClientErrorReason;
  step: string;
  errorName?: string;
} {
  if (error instanceof PerpLiquidationMapClientError) {
    return { reason: error.reason, step: error.step };
  }
  // The kind of error only: its text can quote what it failed on.
  return {
    reason: 'unexpected',
    step: 'unknown',
    errorName: toPlainErrorObject(error).name,
  };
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
    // The requests are shared with other charts and are not cut with this
    // one: an answer that comes after it stopped is dropped.
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastSnapshotId: string | undefined;
    // The map of the snapshot before, once read.
    let previous:
      | { revision: string; map: IHydromancerLiquidationMap }
      | undefined;
    // A failure that repeats on every retry is logged once.
    const loggedFailures: Partial<Record<IFailedRead, string>> = {};

    const logFailure = (read: IFailedRead, error: unknown) => {
      const failure = describeFailure(error);
      const text = stringUtils.stableStringify({ read, ...failure });
      if (loggedFailures[read] !== text) {
        loggedFailures[read] = text;
        defaultLogger.app.error.log(
          `Perps liquidation map read failed: ${text}`,
        );
      }
      return failure.reason;
    };

    const loadPrevious = async (
      map: IHydromancerLiquidationMap,
      revision: string,
    ) => {
      try {
        const previousMap = await fetchPerpLiquidationMap({
          market: coin,
          publishableKey,
          revision,
        });
        if (isStopped) return;
        previous = { revision, map: previousMap };
        loggedFailures.previousMap = undefined;
        // Only for the map it is the one before of.
        setData((current) =>
          current.map === map ? { ...current, previousMap } : current,
        );
      } catch (error) {
        // Served for one snapshot only: without it the map has no change
        // marks, and the rest stays.
        if (!isStopped) logFailure('previousMap', error);
      }
    };

    const load = async () => {
      const loadAgainIn = (delayMs: number) => {
        timer = setTimeout(() => void load(), delayMs);
      };
      try {
        const index =
          await fetchPerpLiquidationMapSnapshotIndex(publishableKey);
        if (isStopped) return;
        const snapshot: IHydromancerLiquidationMapSnapshot = {
          snapshotId: index.snapshotId,
          asOf: index.asOf,
          nextAtEstimate: index.nextAtEstimate,
        };
        const revision = index.markets[coin];
        if (revision) {
          const map = await fetchPerpLiquidationMap({
            market: coin,
            publishableKey,
            revision,
          });
          if (isStopped) return;
          const seenBefore = rememberRevision(coin, revision);
          const previousRevision = withPrevious ? seenBefore : undefined;
          const isPreviousRead =
            !!previousRevision && previous?.revision === previousRevision;
          // The map is drawn as soon as it is read. The one before only adds
          // the change marks, whenever it comes.
          setData({
            status: 'ready',
            coin,
            snapshot,
            map,
            previousMap: isPreviousRead ? previous?.map : undefined,
          });
          if (previousRevision && !isPreviousRead) {
            void loadPrevious(map, previousRevision);
          }
        } else {
          setData({ status: 'noMarket', coin, snapshot });
        }
        failures = 0;
        loggedFailures.map = undefined;
        const isNewSnapshot = lastSnapshotId !== index.snapshotId;
        lastSnapshotId = index.snapshotId;
        // No longer than the client reuses an index: with this device's
        // clock behind the provider's, the wait would grow by the difference.
        const untilNext = Math.min(
          index.nextAtEstimate - Date.now() + NEXT_SNAPSHOT_GRACE_MS,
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
        const errorReason = logFailure('map', error);
        // A map already drawn stays through a passing failure; a key the
        // provider refuses shows nothing.
        const isPassing =
          errorReason === 'network' ||
          errorReason === 'timeout' ||
          errorReason === 'rateLimited';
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
      isStopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [coin, isEnabled, publishableKey, withPrevious]);

  return data;
}
