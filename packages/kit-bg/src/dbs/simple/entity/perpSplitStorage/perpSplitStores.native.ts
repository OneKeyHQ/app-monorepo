import { createNamespacedSnapshotCache } from '@onekeyhq/shared/src/storage/SnapshotCache/createNamespacedSnapshotCache.native';

import { PERP_SPLIT_STORE_CONFIGS } from './perpSplitStoreConfig';

import type { IPerpSplitStoreName, IPerpSplitStores } from './perpSplitStorage';

let stores: IPerpSplitStores | undefined;

/**
 * Native: one MMKV file per namespace, so the high-churn market snapshots
 * never compact the large metadata file, and account data (balances) can be
 * cleared on its own. The cache is imported from its native module by name
 * because the SnapshotCache barrel is the web build.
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

/** MMKV reads are synchronous: nothing to load ahead of the first read. */
export function preparePerpSplitStores(): Promise<void> {
  return Promise.resolve();
}

/** MMKV writes land synchronously: nothing is ever queued. */
export function flushPerpSplitStores(
  _store?: IPerpSplitStoreName,
): Promise<boolean> {
  return Promise.resolve(true);
}

export function getPerpSplitRevision() {
  return 0;
}

export function isPerpSplitHydrationPending() {
  return false;
}

export function discardPendingPerpSplitPrefix(
  _store: IPerpSplitStoreName,
  _prefix: string,
) {}
