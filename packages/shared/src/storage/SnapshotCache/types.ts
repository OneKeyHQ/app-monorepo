import type { ISnapshotCacheNamespace } from './snapshotCacheNamespaces';

/**
 * Contract: a snapshot namespace is a disposable cache.
 *
 * Any record may be missing at any time: expired, evicted by the count bound,
 * refused for size, dropped by a write that failed or never reached disk, cleared, or wiped
 * by an app reset. Readers treat a missing record as a cache miss and rebuild
 * it from its source (network, live subscription, recomputation).
 *
 * So callers do not add durability machinery: no write confirmation, no
 * retry of a failed write, no tombstones, no migration that must succeed.
 * Data that cannot be rebuilt (user settings, keys, anything the user typed)
 * does not belong in a snapshot namespace.
 *
 * The exception is a clear the user asked for (Clear cache, app reset): it
 * must remove what it covers, also across a restart.
 */
export type INamespacedSnapshotCacheConfig = {
  /**
   * Native: the dedicated MMKV file this namespace gets, as
   * `onekey-display-snapshot-<namespace>`. Web/desktop: the key space it owns
   * inside the shared UI snapshot database.
   */
  namespace: ISnapshotCacheNamespace;
  /** Records older than this are a miss, and the sweep reclaims them. */
  maxAgeMs: number;
  /** How many records the namespace keeps before the oldest write is dropped. */
  maxEntries: number;
  /** Refused above this size rather than written. */
  maxRecordBytes?: number;
};
