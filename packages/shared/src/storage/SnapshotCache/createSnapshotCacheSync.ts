import {
  parseSnapshotCacheManifest,
  planSnapshotCacheSweep,
  planSnapshotCacheWrite,
  planSnapshotCacheWriteMany,
  serializeSnapshotCacheManifest,
} from './snapshotCacheManifest';

import type { ISnapshotCacheRetentionConfig } from './snapshotCacheManifest';
import type { IDisplaySnapshotStorageSync } from '../DisplaySnapshotStorage/types';

/**
 * A time- and count-bounded cache over one snapshot storage namespace.
 *
 * Reads take a single record by exact key: no manifest read, no enumeration,
 * nothing else loaded. That is what lets a namespace hold many entries without
 * charging the app for them at startup.
 *
 * Writes also maintain the namespace manifest, and publish it as the commit
 * marker so it lands after the record it describes.
 */

export const SNAPSHOT_CACHE_MANIFEST_KEY = 'manifest';
// Enough to outlast the other runtime's own commit and its retry.
const MAX_COMMIT_ATTEMPTS = 4;
const DATA_KEY_PREFIX = 'd:';

// Mirrors the backing store's own key rule, minus the prefix this module adds.
const CACHE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const MAX_CACHE_KEY_LENGTH = 480;

type ISnapshotCacheRecord<T> = {
  /** data */
  d: T;
  /** write timestamp (ms) */
  t: number;
};

export type ISnapshotCacheSync<T> = {
  get: (key: string) => { data: T; updatedAt: number } | undefined;
  set: (key: string, data: T) => void;
  /**
   * One commit for many keys. Two runtimes write some of these namespaces, so
   * a flush that committed per key would both cost a manifest round trip each
   * time and lose more races than it needs to.
   */
  setMany: (entries: readonly (readonly [string, T])[]) => void;
  trySetMany: (
    entries: readonly (readonly [string, T])[],
    options?: { allowEviction?: boolean },
  ) => boolean;
  remove: (key: string) => void;
  tryRemove: (key: string) => boolean;
  /**
   * Marks an existing record as most recently used without rewriting its
   * payload: only the manifest timestamp moves, so the count bound evicts the
   * least recently USED record rather than the least recently written one.
   * A key the namespace does not hold is ignored. The record's own age (the
   * `maxAgeMs` gate in `get`) is unchanged.
   */
  touch: (key: string) => void;
  /**
   * The keys this namespace holds, from the manifest alone. Listing them
   * loads no payloads, which is the property the absent enumeration API was
   * protecting — a caller that needs to drop a subset still has to name it.
   */
  keys: () => string[];
  /** Drops expired and over-count entries, then compacts. For idle callers. */
  sweep: () => void;
  clear: () => void;
  tryClear: () => boolean;
};

export function isValidSnapshotCacheKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= MAX_CACHE_KEY_LENGTH &&
    CACHE_KEY_PATTERN.test(key)
  );
}

export function parseSnapshotCacheRecord<T>(
  raw: string | undefined,
  maxAgeMs: number,
  now: number,
): ISnapshotCacheRecord<T> | undefined {
  if (!raw) return undefined;
  try {
    const record = JSON.parse(raw) as ISnapshotCacheRecord<T> | null;
    // A record can outlive its manifest entry when a write was cut short.
    if (!record || typeof record.t !== 'number' || now - record.t >= maxAgeMs) {
      return undefined;
    }
    return record;
  } catch {
    return undefined;
  }
}

export function createSnapshotCacheSync<T>({
  storage,
  retention,
  now = () => Date.now(),
}: {
  storage: IDisplaySnapshotStorageSync;
  retention: ISnapshotCacheRetentionConfig;
  now?: () => number;
}): ISnapshotCacheSync<T> {
  const dataKey = (key: string) => `${DATA_KEY_PREFIX}${key}`;

  const readManifest = () => {
    const raw = storage.read(SNAPSHOT_CACHE_MANIFEST_KEY);
    return { raw, manifest: parseSnapshotCacheManifest(raw) };
  };

  const commitManifest = ({
    raw,
    manifest,
    entries,
    removeKeys,
  }: {
    raw: string | undefined;
    manifest: ReturnType<typeof parseSnapshotCacheManifest>;
    entries: Array<{ key: string; value: string }>;
    removeKeys: string[];
  }) => {
    return storage.commit({
      entries,
      commitMarker: {
        key: SNAPSHOT_CACHE_MANIFEST_KEY,
        value: serializeSnapshotCacheManifest(manifest),
      },
      expectedCommitMarker: { key: SNAPSHOT_CACHE_MANIFEST_KEY, value: raw },
      removeKeys: removeKeys.map(dataKey),
    });
  };

  const writeMany = (entries: readonly (readonly [string, T])[]) => {
    const timestamp = now();
    const updates = new Map(entries.map(([key]) => [key, timestamp]));
    let serializedEntries: Array<{ key: string; value: string }> | undefined;
    for (let attempt = 0; attempt < MAX_COMMIT_ATTEMPTS; attempt += 1) {
      try {
        const { raw, manifest } = readManifest();
        const plan = planSnapshotCacheWriteMany({
          manifest,
          updates,
          config: retention,
          now: timestamp,
        });
        serializedEntries ??= entries.map(([key, data]) => ({
          key: dataKey(key),
          value: JSON.stringify({ d: data, t: timestamp }),
        }));
        return (
          commitManifest({
            raw,
            manifest: plan.manifest,
            entries: serializedEntries,
            removeKeys: plan.removeKeys,
          }) !== false
        );
      } catch {
        // Retry against the latest marker.
      }
    }
    return false;
  };

  const tryRemove = (key: string) => {
    if (!isValidSnapshotCacheKey(key)) {
      return false;
    }
    try {
      const { raw, manifest } = readManifest();
      const { [key]: removed, ...rest } = manifest.e;
      if (removed === undefined) {
        return storage.remove([dataKey(key)]) !== false;
      }
      return (
        commitManifest({
          raw,
          manifest: { ...manifest, e: rest },
          entries: [],
          removeKeys: [key],
        }) !== false
      );
    } catch {
      return false;
    }
  };

  const tryClear = () => {
    try {
      return storage.clearNamespace() !== false;
    } catch {
      return false;
    }
  };

  return {
    get(key) {
      if (!isValidSnapshotCacheKey(key)) {
        return undefined;
      }
      try {
        const raw = storage.read(dataKey(key));
        if (!raw) return undefined;
        const record = parseSnapshotCacheRecord<T>(
          raw,
          retention.maxAgeMs,
          now(),
        );
        return record ? { data: record.d, updatedAt: record.t } : undefined;
      } catch {
        return undefined;
      }
    },

    set(key, data) {
      if (!isValidSnapshotCacheKey(key)) {
        return;
      }
      const timestamp = now();
      let entries: Array<{ key: string; value: string }> | undefined;
      const write = (attempt: number) => {
        const { raw, manifest } = readManifest();
        const plan = planSnapshotCacheWrite({
          manifest,
          key,
          updatedAt: timestamp,
          config: retention,
          now: timestamp,
        });
        try {
          // A retry only needs a fresh manifest; keep this write's snapshot.
          entries ??= [
            {
              key: dataKey(key),
              value: JSON.stringify({ d: data, t: timestamp }),
            },
          ];
          commitManifest({
            raw,
            manifest: plan.manifest,
            entries,
            removeKeys: plan.removeKeys,
          });
        } catch {
          // A concurrent writer moved the marker; re-read and try again.
          if (attempt < MAX_COMMIT_ATTEMPTS - 1) {
            write(attempt + 1);
          }
        }
      };
      try {
        write(0);
      } catch {
        // Persisting a snapshot must never fail the caller.
      }
    },

    keys() {
      try {
        return Object.keys(readManifest().manifest.e);
      } catch {
        return [];
      }
    },

    setMany(entries) {
      const valid = entries.filter(([key]) => isValidSnapshotCacheKey(key));
      if (valid.length > 0) {
        writeMany(valid);
      }
    },

    trySetMany(entries, { allowEviction = false } = {}) {
      if (
        (!allowEviction && entries.length > retention.maxEntries) ||
        entries.some(([key]) => !isValidSnapshotCacheKey(key))
      ) {
        return false;
      }
      return entries.length === 0 || writeMany(entries);
    },

    touch(key) {
      if (!isValidSnapshotCacheKey(key)) {
        return;
      }
      const write = (attempt: number) => {
        const timestamp = now();
        const { raw, manifest } = readManifest();
        if (manifest.e[key] === undefined) {
          return;
        }
        const plan = planSnapshotCacheWrite({
          manifest,
          key,
          updatedAt: timestamp,
          config: retention,
          now: timestamp,
        });
        try {
          commitManifest({
            raw,
            manifest: plan.manifest,
            entries: [],
            removeKeys: plan.removeKeys,
          });
        } catch {
          if (attempt < MAX_COMMIT_ATTEMPTS - 1) {
            write(attempt + 1);
          }
        }
      };
      try {
        write(0);
      } catch {
        // Recency is a hint; failing to record it must never fail the caller.
      }
    },

    remove(key) {
      tryRemove(key);
    },
    tryRemove,

    sweep() {
      try {
        const { raw, manifest } = readManifest();
        const plan = planSnapshotCacheSweep({
          manifest,
          config: retention,
          now: now(),
        });
        if (!plan.changed) {
          return;
        }
        commitManifest({
          raw,
          manifest: plan.manifest,
          entries: [],
          removeKeys: plan.removeKeys,
        });
        storage.compact();
      } catch {
        // Best effort.
      }
    },

    clear() {
      tryClear();
    },
    tryClear,
  };
}
