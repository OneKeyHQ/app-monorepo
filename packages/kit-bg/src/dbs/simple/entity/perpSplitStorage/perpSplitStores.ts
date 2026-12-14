import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  flushUiSnapshotStoreNow,
  primeWebUiSnapshotStore,
  readWebUiSnapshotEntriesFromIdb,
} from '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore';
import { createNamespacedSnapshotCache } from '@onekeyhq/shared/src/storage/SnapshotCache';

import { PERP_SPLIT_STORE_CONFIGS } from './perpSplitStoreConfig';

import type { IPerpSplitStores } from './perpSplitStorage';

// A stalled database must not hold Perps reads hostage: past this the
// namespaces count as empty and the data is fetched again.
const PREPARE_TIMEOUT_MS = 3000;
// Flushes run inside the entity mutex; a stalled transaction must not hold
// later setters and clears behind it. A timeout counts as not durable.
const FLUSH_TIMEOUT_MS = 3000;

let stores: IPerpSplitStores | undefined;
let preparePromise: Promise<void> | undefined;

function errorName(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

/**
 * Web, desktop and extension: the shared UI snapshot database, one key space
 * per namespace. Reads are served from an in-memory map that IndexedDB fills
 * asynchronously, so `preparePerpSplitStores` must settle before the entity
 * first reads it.
 */
export function getPerpSplitStores(): IPerpSplitStores | undefined {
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

/**
 * Loads the three Perps namespaces into the map, in whichever runtime owns
 * the entity (the extension's service worker included), without waiting on
 * the UI's cold-start hydration. Priming never overwrites a value written in
 * this session, so a write that lands first is kept.
 */
export function preparePerpSplitStores(): Promise<void> {
  preparePromise ??= (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = readWebUiSnapshotEntriesFromIdb({
      namespaces: Object.values(PERP_SPLIT_STORE_CONFIGS).map(
        ({ namespace }) => namespace,
      ),
    });
    // A read that outlives the timeout still primes the map when it lands.
    // Priming never overwrites this session's writes, so the map converges on
    // what IndexedDB holds instead of leaving stale records unknown to it.
    let timedOut = false;
    void read
      .then((entries) => {
        if (entries.size > 0) {
          primeWebUiSnapshotStore(entries);
        }
      })
      .catch((error: unknown) => {
        // Before the timeout the race below reports the failure instead.
        if (timedOut) {
          defaultLogger.perp.common.perpSplitStorageFailed({
            stage: 'prepareLatePrimeFailed',
            errorName: errorName(error),
          });
        }
      });
    try {
      // The `then` above runs first, so an in-time read is primed before
      // this resolves; a timeout lets reads go on with what the map has.
      await Promise.race([
        read,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            defaultLogger.perp.common.perpSplitStorageFailed({
              stage: 'prepareTimeout',
              errorName: 'Timeout',
            });
            resolve();
          }, PREPARE_TIMEOUT_MS);
        }),
      ]);
    } catch (error: unknown) {
      // No database (tests, private mode): an empty namespace is a cache
      // miss. Logged once: prepare itself runs once per runtime.
      defaultLogger.perp.common.perpSplitStorageFailed({
        stage: 'prepareReadFailed',
        errorName: errorName(error),
      });
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  })();
  return preparePromise;
}

/**
 * Writes queued snapshot records to IndexedDB now. Callers that drop the
 * legacy copy of a record, or report a clear as done, wait on this first.
 */
export async function flushPerpSplitStores(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      flushUiSnapshotStoreNow(),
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
