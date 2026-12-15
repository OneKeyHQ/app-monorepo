/**
 * The web/desktop backing for UI snapshot namespaces.
 *
 * IndexedDB has no synchronous API and `ISnapshotCacheSync` needs one, so a
 * map holds what the page reads and IndexedDB is the durability behind it —
 * the same arrangement the cold-start cache uses, and for the same reason.
 * What differs is the layout: one database for every namespace, keyed
 * `<namespace>:<key>`, rather than a database per namespace. A namespace is
 * cheap to declare that way; on native, where one shared mmap really is the
 * problem, the file-per-namespace build applies instead.
 *
 * The map is authoritative at runtime. A write lands in it immediately and is
 * queued for IndexedDB, so a reload without a flush loses the newest writes
 * and nothing else — which is what a cache is allowed to do.
 */
import { OneKeyLocalError } from '../../errors';
import { IndexedDBPromised } from '../../IndexedDBPromised';
import {
  parseSnapshotCacheManifest,
  planSnapshotCacheSweep,
  serializeSnapshotCacheManifest,
} from '../SnapshotCache/snapshotCacheManifest';

import type { IDisplaySnapshotStorageSyncBackend } from './types';
import type { INamespacedSnapshotCacheConfig } from '../SnapshotCache/types';

const DB_NAME = 'onekey-ui-snapshot';
const DB_VERSION = 1;
const RECORD_STORE = 'records';
const FLUSH_DEBOUNCE_MS = 2000;
const DATABASE_OPEN_TIMEOUT_MS = 3000;

// Held on globalThis so a second copy of this module — an isolated registry
// in tests, a differently-resolved bundle chunk — still reads one store.
const GLOBAL_MAP_KEY = '__ONEKEY_UI_SNAPSHOT_MAP__';

type IGlobalWithMap = Record<string, unknown>;

function getMap(): Map<string, string> {
  const global = globalThis as IGlobalWithMap;
  let map = global[GLOBAL_MAP_KEY] as Map<string, string> | undefined;
  if (!map) {
    map = new Map<string, string>();
    global[GLOBAL_MAP_KEY] = map;
  }
  return map;
}

export function buildUiSnapshotRecordKey(namespace: string, key: string) {
  return `${namespace}:${key}`;
}

// ---- Durability ----

let databasePromise: Promise<IndexedDBPromised<unknown>> | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushPromise: Promise<boolean> | undefined;
const dirtyKeys = new Set<string>();
/** Namespaces waiting for a range delete: the records the map never held. */
const dirtyNamespaces = new Set<string>();
/** Namespaces cleared this session. A database read that started before the
 *  clear still carries their old records, so priming has to skip them. */
const clearedNamespaces = new Set<string>();
// These caches own their hydration, including the manifest. A generic
// startup read can predate their local removals or a reset.
const managedHydrationNamespaces = new Set<string>();
const pendingHydrations = new Map<
  string,
  { keys: Set<string>; removedKeys: Set<string>; removedPrefixes: Set<string> }
>();
let hydrationRevision = 0;
/** While a reset is in flight every write is dropped, so a writer that is
 *  mid-flush cannot put back what the reset is removing. */
let isClearing = false;
/** Consecutive failed flushes. A failure re-queues its keys, so without a
 *  bound the tail below would reopen a permanently broken database every
 *  couple of seconds for the life of the page. Any real write resets it. */
let flushFailureStreak = 0;
const MAX_CONSECUTIVE_FLUSH_RETRIES = 3;

function getDatabase() {
  if (!databasePromise) {
    const database = new IndexedDBPromised<unknown>({
      name: DB_NAME,
      bucketName: DB_NAME,
      version: DB_VERSION,
      openTimeoutMs: DATABASE_OPEN_TIMEOUT_MS,
      upgrade: ({ nativeDB }) => {
        if (!nativeDB.objectStoreNames.contains(RECORD_STORE)) {
          nativeDB.createObjectStore(RECORD_STORE);
        }
      },
    });
    const attempt: Promise<IndexedDBPromised<unknown>> = database
      .open()
      .then(() => database)
      .catch((error: unknown) => {
        if (databasePromise === attempt) databasePromise = undefined;
        throw error;
      });
    databasePromise = attempt;
  }
  return databasePromise;
}

function armFlushTimer(delayMs: number) {
  if (flushTimer) {
    return;
  }
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushUiSnapshotStoreNow();
  }, delayMs);
}

function scheduleFlush(key: string) {
  if (isClearing) {
    return;
  }
  const pending = pendingHydrations.get(namespaceOfRecordKey(key));
  if (pending) {
    pending.keys.add(key);
    return;
  }
  dirtyKeys.add(key);
  // A fresh write earns the store another round of attempts: this is the
  // point a previously unreachable database is worth trying again.
  flushFailureStreak = 0;
  armFlushTimer(FLUSH_DEBOUNCE_MS);
}

function scheduleNamespaceClear(namespace: string) {
  if (isClearing) {
    return;
  }
  dirtyNamespaces.add(namespace);
  clearedNamespaces.add(namespace);
  flushFailureStreak = 0;
  armFlushTimer(FLUSH_DEBOUNCE_MS);
}

function namespaceOfRecordKey(key: string) {
  const separator = key.indexOf(':');
  return separator === -1 ? key : key.slice(0, separator);
}

/**
 * Write every pending key. Deletes go in their own transaction, which is
 * allowed to run when the quota is exhausted, and which runs even when the
 * write before it failed — that is when it matters.
 *
 * Resolves `true` when the queued batch reached the database and no writes
 * are deferred behind hydration. Callers that only write to the queue can
 * ask for its result with `queuedOnly`. A scoped pass drains only the given
 * namespaces, leaving other work in the shared queue. The boolean lets a caller waiting for
 * a durable change distinguish a commit from a retry scheduled on a timer
 * that may be lost when the surface closes.
 */
export function flushUiSnapshotStoreNow({
  queuedOnly = false,
  namespaces: targetNamespaces,
}: {
  queuedOnly?: boolean;
  namespaces?: readonly string[];
} = {}): Promise<boolean> {
  if (flushPromise) {
    // The in-flight flush took its key list when it started, so it does not
    // carry what the caller just wrote. Waiting on it alone would report the
    // caller's record durable while it is still only in the map. Chain a
    // second pass instead; it stops at the empty check below when there is
    // nothing left, so this is one extra flush, not a loop.
    // The chained pass is the one that answers the caller: a failure in the
    // flush ahead of it re-queued its keys, so they are in this pass's batch
    // too and its verdict covers both.
    return flushPromise.then(() =>
      flushUiSnapshotStoreNow({ queuedOnly, namespaces: targetNamespaces }),
    );
  }
  const includesNamespace = (namespace: string) =>
    !targetNamespaces || targetNamespaces.includes(namespace);
  // The partial manifest cannot reach disk until hydration has merged it.
  const hasDeferredWrites =
    !queuedOnly &&
    [...pendingHydrations].some(
      ([namespace, { keys }]) => includesNamespace(namespace) && keys.size > 0,
    );
  if (dirtyKeys.size === 0 && dirtyNamespaces.size === 0) {
    return Promise.resolve(!hasDeferredWrites);
  }
  const keys = [...dirtyKeys].filter((key) =>
    includesNamespace(namespaceOfRecordKey(key)),
  );
  const namespaces = [...dirtyNamespaces].filter(includesNamespace);
  if (!keys.length && !namespaces.length) {
    return Promise.resolve(!hasDeferredWrites);
  }
  keys.forEach((key) => dirtyKeys.delete(key));
  namespaces.forEach((namespace) => dirtyNamespaces.delete(namespace));
  const next = (async () => {
    const map = getMap();
    const writes: { key: string; value: string }[] = [];
    const removals: string[] = [];
    keys.forEach((key) => {
      const value = map.get(key);
      if (value === undefined) {
        removals.push(key);
      } else {
        writes.push({ key, value });
      }
    });
    // Collected per phase rather than from `keys`: a write the quota rejected
    // has to come back, and a delete that already landed must not — re-queuing
    // it would keep the store dirty and spend the retry budget below on
    // records that are gone.
    const failedKeys: string[] = [];
    const failedNamespaces: string[] = [];
    /** Namespaces whose writes have to wait for a delete that did not land. */
    const blockedNamespaces = new Set<string>();
    let database: IndexedDBPromised<unknown> | undefined;
    try {
      database = await getDatabase();
    } catch {
      // Nothing reaches disk this round, writes and deletes alike.
      failedKeys.push(...keys);
      failedNamespaces.push(...namespaces);
    }
    if (database && namespaces.length > 0) {
      // By range, because the map names none of the records a page never
      // primed. Before the writes, because a key written after the clear
      // belongs to what comes next.
      try {
        const transaction = await database.createBucketTransaction(
          [RECORD_STORE],
          'readwrite',
          { allowWhenStorageFull: true },
        );
        const store = transaction.objectStore(RECORD_STORE);
        await Promise.all([
          transaction.done,
          ...namespaces.map((namespace) =>
            store.delete(
              IDBKeyRange.bound(`${namespace}:`, `${namespace};`, false, true),
            ),
          ),
        ]);
      } catch {
        failedNamespaces.push(...namespaces);
        namespaces.forEach((namespace) => blockedNamespaces.add(namespace));
      }
    }
    if (database && removals.length > 0) {
      // Ahead of the writes, which carry the manifest marker that drops these
      // very keys. `get()` reads a record by key and never consults the
      // manifest, so a record left behind by a failed delete is still served:
      // a wallet the user removed paints again on the next launch. Deleting
      // first inverts that — the manifest still lists a record that is gone,
      // which reads as a miss.
      //
      // Deliberately outside the write's failure path. An exhausted quota
      // rejects the write transaction before it opens, and deleting is how
      // the page gives that space back, so a failed write is exactly when
      // this still has to run.
      try {
        const transaction = await database.createBucketTransaction(
          [RECORD_STORE],
          'readwrite',
          { allowWhenStorageFull: true },
        );
        const store = transaction.objectStore(RECORD_STORE);
        await Promise.all([
          transaction.done,
          ...removals.map((key) => store.delete(key)),
        ]);
      } catch {
        failedKeys.push(...removals);
        // The writes behind this delete carry the manifest that drops these
        // very keys, so the marker waits for the delete too. Publishing it
        // now would leave a record nothing lists and every `get()` still
        // serves, which is the state deleting first exists to avoid.
        removals.forEach((key) =>
          blockedNamespaces.add(namespaceOfRecordKey(key)),
        );
      }
    }
    // Both delete phases above run before the writes, and a write is only
    // correct once the delete it depends on has landed: a failed clear would
    // otherwise be retried after these writes and take them with it, and a
    // failed key delete would leave a record the manifest no longer lists.
    // So the batch's writes for those namespaces are re-queued with them.
    let pendingWrites = writes;
    if (database && blockedNamespaces.size > 0) {
      pendingWrites = [];
      writes.forEach((write) => {
        if (blockedNamespaces.has(namespaceOfRecordKey(write.key))) {
          failedKeys.push(write.key);
        } else {
          pendingWrites.push(write);
        }
      });
    }
    if (database && pendingWrites.length > 0) {
      try {
        const transaction = await database.createBucketTransaction(
          [RECORD_STORE],
          'readwrite',
        );
        const store = transaction.objectStore(RECORD_STORE);
        await Promise.all([
          transaction.done,
          ...pendingWrites.map(({ key, value }) => store.put(value, key)),
        ]);
      } catch {
        failedKeys.push(...pendingWrites.map(({ key }) => key));
      }
    }
    if (failedKeys.length === 0 && failedNamespaces.length === 0) {
      if (!targetNamespaces || (!dirtyKeys.size && !dirtyNamespaces.size)) {
        flushFailureStreak = 0;
      }
      return !hasDeferredWrites;
    }
    // Re-queue so the next flush tries again. A cache that cannot reach
    // disk still serves the page from the map.
    flushFailureStreak += 1;
    failedKeys.forEach((key) => dirtyKeys.add(key));
    failedNamespaces.forEach((namespace) => dirtyNamespaces.add(namespace));
    return false;
  })().finally(() => {
    flushPromise = undefined;
    if (isClearing) {
      return;
    }
    if (dirtyKeys.size === 0 && dirtyNamespaces.size === 0) {
      // A chained explicit flush can drain the queue after an earlier tail
      // armed the timer; that timer would only wake to find nothing.
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }
      return;
    }
    if (flushFailureStreak === 0) {
      // Written while this flush ran. The timer that would have covered them
      // already fired into this flush, so nothing else is scheduled for them.
      armFlushTimer(FLUSH_DEBOUNCE_MS);
      return;
    }
    if (flushFailureStreak <= MAX_CONSECUTIVE_FLUSH_RETRIES) {
      armFlushTimer(FLUSH_DEBOUNCE_MS * flushFailureStreak);
    }
    // Past the cap the keys stay queued and the map keeps serving them; the
    // next real write is what tries the database again.
  });
  flushPromise = next;
  return next;
}

/** Load what the last session wrote. Later writes win: priming must not
 *  clobber a value this session has already produced. */
export function primeWebUiSnapshotStore(entries: Iterable<[string, string]>) {
  if (isClearing) {
    return;
  }
  const map = getMap();
  for (const [key, value] of entries) {
    // The read behind these entries may predate a clear, and priming them
    // would put back what a wallet deletion removed.
    const namespace = namespaceOfRecordKey(key);
    if (
      !map.has(key) &&
      !clearedNamespaces.has(namespace) &&
      !managedHydrationNamespaces.has(namespace)
    ) {
      map.set(key, value);
    }
  }
}

export function getWebUiSnapshotHydrationRevision() {
  return hydrationRevision;
}

export function hasPendingWebUiSnapshotHydration(namespace: string) {
  return pendingHydrations.has(namespace);
}

export function discardPendingWebUiSnapshotPrefix(
  namespace: string,
  prefix: string,
) {
  pendingHydrations.get(namespace)?.removedPrefixes.add(prefix);
}

export function beginWebUiSnapshotHydration(
  { namespace, maxAgeMs, maxEntries }: INamespacedSnapshotCacheConfig,
  {
    selectEvictions,
    preferPersistedRecord,
  }: {
    selectEvictions: (keys: string[]) => string[];
    preferPersistedRecord?: (
      key: string,
      persisted: string,
      local: string,
    ) => boolean;
  },
) {
  managedHydrationNamespaces.add(namespace);
  if (isClearing || clearedNamespaces.has(namespace)) {
    return () => undefined;
  }
  const pending = pendingHydrations.get(namespace) ?? {
    keys: new Set<string>(),
    removedKeys: new Set<string>(),
    removedPrefixes: new Set<string>(),
  };
  pendingHydrations.set(namespace, pending);
  return (entries: ReadonlyMap<string, string>) => {
    if (pendingHydrations.get(namespace) !== pending) {
      return;
    }
    const map = getMap();
    const dataPrefix = buildUiSnapshotRecordKey(namespace, 'd:');
    const marker = buildUiSnapshotRecordKey(namespace, 'manifest');
    const manifest = parseSnapshotCacheManifest(entries.get(marker));
    const local = parseSnapshotCacheManifest(map.get(marker));
    const changes = pending.keys;
    const removedPrefixes = [...pending.removedPrefixes];
    const wasPrefixRemoved = (key: string) =>
      removedPrefixes.some((prefix) => key.startsWith(prefix));
    const now = Date.now();
    const remove = (key: string) => {
      delete manifest.e[key];
      map.delete(`${dataPrefix}${key}`);
      changes.add(`${dataPrefix}${key}`);
    };
    for (const key of map.keys()) {
      if (key.startsWith(dataPrefix) && !changes.has(key)) {
        map.delete(key);
      }
    }
    // Overlay the session before importing untouched payloads. A removed key
    // has no local payload, but still owns its absence in the merged manifest.
    for (const key of changes) {
      if (key.startsWith(dataPrefix)) {
        const cacheKey = key.slice(dataPrefix.length);
        const localRecord = map.get(key);
        const localTimestamp = local.e[cacheKey];
        if (localRecord !== undefined && localTimestamp !== undefined) {
          const persisted = entries.get(key);
          const persistedTimestamp = manifest.e[cacheKey];
          if (
            preferPersistedRecord &&
            persisted !== undefined &&
            persistedTimestamp !== undefined &&
            now - persistedTimestamp < maxAgeMs &&
            !pending.removedKeys.has(key) &&
            !wasPrefixRemoved(cacheKey) &&
            preferPersistedRecord(cacheKey, persisted, localRecord)
          ) {
            map.set(key, persisted);
          } else {
            manifest.e[cacheKey] = localTimestamp;
          }
        } else {
          delete manifest.e[cacheKey];
        }
      }
    }
    entries.forEach((value, key) => {
      if (!key.startsWith(dataPrefix) || changes.has(key)) {
        return;
      }
      const cacheKey = key.slice(dataPrefix.length);
      if (wasPrefixRemoved(cacheKey)) {
        remove(cacheKey);
      } else {
        map.set(key, value);
      }
    });
    if (changes.size > 0) {
      const freshKeys = Object.keys(manifest.e).filter(
        (key) => now - manifest.e[key] < maxAgeMs,
      );
      selectEvictions(freshKeys).forEach(remove);
    }
    const plan = planSnapshotCacheSweep({
      manifest,
      config: { maxAgeMs, maxEntries },
      now,
    });
    plan.removeKeys.forEach(remove);
    pendingHydrations.delete(namespace);
    if (changes.size) {
      map.set(marker, serializeSnapshotCacheManifest(plan.manifest));
      changes.add(marker);
      changes.forEach(scheduleFlush);
    } else {
      const diskMarker = entries.get(marker);
      if (diskMarker === undefined) map.delete(marker);
      else map.set(marker, diskMarker);
    }
    hydrationRevision += 1;
  };
}

/**
 * Load records from IndexedDB.
 *
 * With `namespaces`, only those are read, one key range each: records are
 * stored sorted by key, so a range is a seek and a sequential read rather
 * than a scan. That is what lets the startup path load the one namespace the
 * first frame needs without paying for the rest.
 */
export async function readWebUiSnapshotEntriesFromIdb(options?: {
  namespaces?: readonly string[];
}): Promise<Map<string, string>> {
  const database = await getDatabase();
  const result = new Map<string, string>();
  const collect = (key: unknown, value: unknown) => {
    if (typeof key === 'string' && typeof value === 'string') {
      result.set(key, value);
    }
  };
  if (!options?.namespaces) {
    const entries = (await database.getAllEntries(RECORD_STORE)) as Map<
      string,
      unknown
    >;
    entries.forEach((value, key) => collect(key, value));
    return result;
  }
  const transaction = await database.createBucketTransaction(
    [RECORD_STORE],
    'readonly',
  );
  const store = transaction.objectStore(RECORD_STORE);
  await Promise.all(
    options.namespaces.map(async (namespace) => {
      const range = IDBKeyRange.bound(
        `${namespace}:`,
        `${namespace};`,
        false,
        true,
      );
      const [keys, values] = await Promise.all([
        store.getAllKeys(range),
        store.getAll(range),
      ]);
      keys.forEach((key, index) => collect(key, values[index]));
    }),
  );
  await transaction.done;
  return result;
}

/**
 * Markers that describe the store itself rather than a namespace's records —
 * the build hash the hydration compares against. Written without a manifest
 * because nothing retains them and the startup path reads them before any
 * namespace exists.
 */
export const UI_SNAPSHOT_META_NAMESPACE = 'ui-snapshot-meta';

export function readUiSnapshotMeta(key: string): string | undefined {
  return getMap().get(
    buildUiSnapshotRecordKey(UI_SNAPSHOT_META_NAMESPACE, key),
  );
}

export function writeUiSnapshotMeta(key: string, value: string): void {
  if (isClearing) {
    return;
  }
  const recordKey = buildUiSnapshotRecordKey(UI_SNAPSHOT_META_NAMESPACE, key);
  getMap().set(recordKey, value);
  scheduleFlush(recordKey);
}

async function closeAndResetDatabase(): Promise<void> {
  const pending = databasePromise;
  databasePromise = undefined;
  if (!pending) {
    return;
  }
  const database = await pending.catch(() => undefined);
  database?.close?.();
}

/** Wipe every namespace. Used by the app's own "clear data", which restarts
 *  afterwards, and by a build whose stored shapes no longer match. */
export async function resetWebUiSnapshotStore(): Promise<void> {
  isClearing = true;
  try {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = undefined;
    }
    dirtyKeys.clear();
    dirtyNamespaces.clear();
    pendingHydrations.clear();
    hydrationRevision += 1;
    flushFailureStreak = 0;
    getMap().clear();
    await flushPromise?.catch(() => undefined);
    const clearDatabase = async () => {
      const database = await getDatabase();
      const transaction = await database.createBucketTransaction(
        [RECORD_STORE],
        'readwrite',
        { allowWhenStorageFull: true },
      );
      await transaction.objectStore(RECORD_STORE).clear();
      await transaction.done;
    };
    try {
      await clearDatabase();
    } catch {
      // A cached handle may belong to a Storage Bucket deleted by another tab
      // or an earlier reset attempt. Drop it and retry once on a fresh bucket.
      await closeAndResetDatabase();
      await clearDatabase();
    } finally {
      // Close before later reset stages delete the origin's Storage Buckets so
      // retries never reuse an invalidated handle.
      await closeAndResetDatabase();
    }
  } finally {
    isClearing = false;
  }
}

// ---- Per-namespace backend ----

export function createWebUiSnapshotSyncBackend(
  namespace: string,
): IDisplaySnapshotStorageSyncBackend {
  const recordKey = (key: string) => buildUiSnapshotRecordKey(namespace, key);
  const write = (key: string, value: string) => {
    if (isClearing) {
      return;
    }
    getMap().set(key, value);
    scheduleFlush(key);
  };
  const drop = (key: string) => {
    if (isClearing) {
      return;
    }
    getMap().delete(key);
    pendingHydrations.get(namespace)?.removedKeys.add(key);
    scheduleFlush(key);
  };

  return {
    read(key) {
      return getMap().get(recordKey(key));
    },
    readMany(keys) {
      const map = getMap();
      const result = new Map<string, string>();
      keys.forEach((key) => {
        const value = map.get(recordKey(key));
        if (value !== undefined) {
          result.set(key, value);
        }
      });
      return result;
    },
    commit(input) {
      if (isClearing) {
        return false;
      }
      if (input.expectedCommitMarker) {
        const current = getMap().get(recordKey(input.expectedCommitMarker.key));
        if (current !== input.expectedCommitMarker.value) {
          // The caller retries with the manifest it just lost the race to.
          throw new OneKeyLocalError(
            'Display snapshot commit marker changed before commit',
          );
        }
      }
      input.entries.forEach(({ key, value }) => write(recordKey(key), value));
      // The marker is written last for the same reason as on native: a
      // flush cut short must not leave a manifest describing absent records.
      write(recordKey(input.commitMarker.key), input.commitMarker.value);
      input.removeKeys?.forEach((key) => drop(recordKey(key)));
    },
    remove(keys) {
      if (isClearing) {
        return false;
      }
      keys.forEach((key) => drop(recordKey(key)));
    },
    clearNamespace() {
      if (isClearing) {
        return false;
      }
      // The map holds only what this runtime has read, so naming its keys
      // would leave the rest on disk for the late prime to load back. This
      // keeps memory in step; the queued range delete is the clear.
      const prefix = `${namespace}:`;
      const map = getMap();
      [...map.keys()]
        .filter((key) => key.startsWith(prefix))
        .forEach((key) => map.delete(key));
      pendingHydrations.delete(namespace);
      scheduleNamespaceClear(namespace);
    },
    compact() {
      // IndexedDB owns physical compaction; deleted records are gone with
      // the transaction that removed them.
    },
  };
}

export function __resetWebUiSnapshotStoreForTests() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  dirtyKeys.clear();
  dirtyNamespaces.clear();
  clearedNamespaces.clear();
  managedHydrationNamespaces.clear();
  pendingHydrations.clear();
  hydrationRevision = 0;
  flushPromise = undefined;
  databasePromise = undefined;
  isClearing = false;
  flushFailureStreak = 0;
  getMap().clear();
}
