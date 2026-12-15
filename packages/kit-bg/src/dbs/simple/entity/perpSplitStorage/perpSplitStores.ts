import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IPerpSplitStorageFailure } from '@onekeyhq/shared/src/logger/scopes/perp/scenes/common';
import {
  beginWebUiSnapshotHydration,
  discardPendingWebUiSnapshotPrefix,
  flushUiSnapshotStoreNow,
  getWebUiSnapshotHydrationRevision,
  hasPendingWebUiSnapshotHydration,
  readWebUiSnapshotEntriesFromIdb,
} from '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore';
import { createNamespacedSnapshotCache } from '@onekeyhq/shared/src/storage/SnapshotCache';

import {
  getPerpSplitHydrationEvictions,
  preferPersistedPerpHydrationRecord,
} from './perpSplitStorage';
import { PERP_SPLIT_STORE_CONFIGS } from './perpSplitStoreConfig';

import type { IPerpSplitStoreName, IPerpSplitStores } from './perpSplitStorage';

// A stalled database must not hold Perps reads hostage: past this the
// namespaces count as empty and the data is fetched again.
const PREPARE_TIMEOUT_MS = 3000;
// Flushes run inside the entity mutex; a stalled transaction must not hold
// later setters and clears behind it. A timeout counts as not durable.
const FLUSH_TIMEOUT_MS = 3000;

let stores: IPerpSplitStores | undefined;
let preparePromise: Promise<void> | undefined;
let prepareGeneration = 0;
let retryPrepareAfter = 0;
const configs = Object.values(PERP_SPLIT_STORE_CONFIGS);
const reportedPrepareFailures = new Set<IPerpSplitStorageFailure['stage']>();

export const getPerpSplitRevision = getWebUiSnapshotHydrationRevision;

export function isPerpSplitHydrationPending() {
  return configs.some(({ namespace }) =>
    hasPendingWebUiSnapshotHydration(namespace),
  );
}

export function discardPendingPerpSplitPrefix(
  store: IPerpSplitStoreName,
  prefix: string,
) {
  discardPendingWebUiSnapshotPrefix(
    PERP_SPLIT_STORE_CONFIGS[store].namespace,
    prefix,
  );
}

function reportPrepareFailure(failure: IPerpSplitStorageFailure) {
  const { stage } = failure;
  if (!reportedPrepareFailures.has(stage)) {
    reportedPrepareFailures.add(stage);
    try {
      defaultLogger.perp.common.perpSplitStorageFailed(failure);
    } catch {
      // Diagnostics must not change hydration or retry behavior.
    }
  }
}

/**
 * Web, desktop and extension: the shared UI snapshot database, one key space
 * per namespace. Reads are served from an in-memory map that IndexedDB fills
 * asynchronously, so `preparePerpSplitStores` must settle before the entity
 * first reads it.
 */
export function getPerpSplitStores(): IPerpSplitStores {
  stores ??= {
    meta: createNamespacedSnapshotCache<unknown>(PERP_SPLIT_STORE_CONFIGS.meta),
    market: createNamespacedSnapshotCache<unknown>(
      PERP_SPLIT_STORE_CONFIGS.market,
    ),
    account: createNamespacedSnapshotCache<unknown>(
      PERP_SPLIT_STORE_CONFIGS.account,
    ),
  };
  return stores;
}

/** Loads Perps in the runtime that owns the entity, including extension bg. */
export function preparePerpSplitStores(): Promise<void> {
  if (preparePromise) {
    return preparePromise;
  }
  if (Date.now() < retryPrepareAfter) {
    return Promise.resolve();
  }
  prepareGeneration += 1;
  const generation = prepareGeneration;
  const attempt: Promise<void> = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const splitStores = getPerpSplitStores();
    const finish = (['meta', 'market', 'account'] as const).map((name) => {
      const config = PERP_SPLIT_STORE_CONFIGS[name];
      return beginWebUiSnapshotHydration(config, {
        selectEvictions: (keys) =>
          getPerpSplitHydrationEvictions(name, splitStores[name], keys),
        preferPersistedRecord:
          name === 'account'
            ? (key, persisted, local) =>
                preferPersistedPerpHydrationRecord(
                  key,
                  persisted,
                  local,
                  config.maxAgeMs,
                )
            : undefined,
      });
    });
    const read = readWebUiSnapshotEntriesFromIdb({
      namespaces: configs.map(({ namespace }) => namespace),
    })
      .then((entries) => {
        if (generation !== prepareGeneration) return;
        finish.forEach((complete) => complete(entries));
        if (timedOut) preparePromise = attempt;
      })
      .catch(() => {
        if (generation !== prepareGeneration) return;
        // Keep the partial view usable and retry on demand without letting
        // its incomplete manifest reach disk in the meantime.
        if (!timedOut) retryPrepareAfter = Date.now() + PREPARE_TIMEOUT_MS;
        preparePromise = undefined;
        reportPrepareFailure({
          stage: timedOut ? 'prepareLatePrimeFailed' : 'prepareReadFailed',
          errorName: 'ReadFailed',
        });
      });
    try {
      await Promise.race([
        read,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            retryPrepareAfter = Date.now() + PREPARE_TIMEOUT_MS;
            preparePromise = undefined;
            reportPrepareFailure({
              stage: 'prepareTimeout',
              errorName: 'Timeout',
            });
            resolve();
          }, PREPARE_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  })();
  preparePromise = attempt;
  return attempt;
}

/**
 * Writes queued snapshot records to IndexedDB now. Callers that drop the
 * legacy copy of a record, or report a clear as done, wait on this first.
 */
export async function flushPerpSplitStores(
  store?: IPerpSplitStoreName,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      flushUiSnapshotStoreNow({
        namespaces: store
          ? [PERP_SPLIT_STORE_CONFIGS[store].namespace]
          : configs.map(({ namespace }) => namespace),
      }),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), FLUSH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
