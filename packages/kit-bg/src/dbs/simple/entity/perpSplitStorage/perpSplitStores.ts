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

let stores: IPerpSplitStores | undefined;
let preparePromise: Promise<void> | undefined;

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
    try {
      const timedOut = Symbol('timedOut');
      const entries = await Promise.race([
        readWebUiSnapshotEntriesFromIdb({
          namespaces: Object.values(PERP_SPLIT_STORE_CONFIGS).map(
            ({ namespace }) => namespace,
          ),
        }),
        new Promise<typeof timedOut>((resolve) => {
          timer = setTimeout(() => resolve(timedOut), PREPARE_TIMEOUT_MS);
        }),
      ]);
      if (entries === timedOut) {
        defaultLogger.perp.common.perpSplitStorageFailed({
          stage: 'prepareTimeout',
          errorName: 'Timeout',
        });
      } else if (entries && entries.size > 0) {
        primeWebUiSnapshotStore(entries);
      }
    } catch {
      // No database (tests, private mode): an empty namespace is a cache miss.
      defaultLogger.perp.common.perpSplitStorageFailed({
        stage: 'prepareReadFailed',
        errorName: 'ReadFailed',
      });
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  })();
  return preparePromise;
}

// A user-requested clear queues range deletes behind the store's debounce.
// Flush them now so a restart right after the clear cannot read the records
// back; a database that does not answer in time keeps them queued.
const CLEAR_FLUSH_TIMEOUT_MS = 3000;

export async function flushPerpSplitStoresAfterClear(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flushed = await Promise.race([
    flushUiSnapshotStoreNow().catch(() => false),
    new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), CLEAR_FLUSH_TIMEOUT_MS);
    }),
  ]);
  if (timer) {
    clearTimeout(timer);
  }
  if (!flushed) {
    defaultLogger.perp.common.perpSplitStorageFailed({
      stage: 'clearFlushFailed',
      errorName: 'FlushFailed',
    });
  }
}
