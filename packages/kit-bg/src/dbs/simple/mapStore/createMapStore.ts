import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  DEFAULT_MAP_STORE_MAX_VALUE_BYTES,
  KNOWN_MAP_STORE_NAMESPACES,
  assertValidMapNamespace,
  serializeMapStoreValue,
} from './types';

import type { IMapStore, IMapStoreOptions } from './types';

const MAP_STORE_IDB_VERSION = 1;
const MAP_STORE_OBJECT_STORE_NAME = 'entries';
const registeredMapStores = new Map<string, () => Promise<void>>();

interface IMapStoreRecord {
  key: string;
  raw: string;
}

/**
 * Desktop / Web / Extension durable small-KV store backed by browser-native
 * IndexedDB (`onekey-map-<namespace>-v1`) via `IndexedDBPromised`.
 *
 * Mirrors the native `createMapStore.native.ts` contract: durable (non-evicting),
 * isolated per namespace, Travel Mode gated, and bounded per-value size.
 */
export function createMapStore<TValue>(
  options: IMapStoreOptions,
): IMapStore<TValue> {
  const namespace = assertValidMapNamespace(options.namespace);
  const maxValueBytes =
    options.maxValueBytes ?? DEFAULT_MAP_STORE_MAX_VALUE_BYTES;
  const dbName = `onekey-map-${namespace}-v${MAP_STORE_IDB_VERSION}`;

  let dbInstance: IndexedDBPromised<any> | undefined;

  async function getDb(): Promise<IndexedDBPromised<any>> {
    if (!dbInstance) {
      dbInstance = new IndexedDBPromised({
        bucketName: dbName,
        name: dbName,
        version: MAP_STORE_IDB_VERSION,
        upgrade: ({ nativeDB }) => {
          if (
            !nativeDB.objectStoreNames.contains(MAP_STORE_OBJECT_STORE_NAME)
          ) {
            nativeDB.createObjectStore(MAP_STORE_OBJECT_STORE_NAME, {
              keyPath: 'key',
            });
          }
        },
      });
    }
    await dbInstance.open();
    return dbInstance;
  }

  async function runWithPersistence<T>(
    operation: (db: IndexedDBPromised<any>) => Promise<T>,
    onBlocked: () => T,
  ): Promise<T> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: async () => operation(await getDb()),
      onBlocked,
    });
  }

  const clearStore = async (): Promise<void> => {
    await runWithPersistence(
      async (db) => {
        await db.clear(MAP_STORE_OBJECT_STORE_NAME);
      },
      () => undefined,
    );
  };

  registeredMapStores.set(namespace, clearStore);

  return {
    async get(key: string): Promise<TValue | undefined> {
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readonly');
          const record = (await tx
            .objectStore(MAP_STORE_OBJECT_STORE_NAME)
            .get(key)) as IMapStoreRecord | undefined;
          await tx.done;
          if (!record) {
            return undefined;
          }
          try {
            return JSON.parse(record.raw) as TValue;
          } catch {
            return undefined;
          }
        },
        () => undefined,
      );
    },

    async set(key: string, value: TValue): Promise<void> {
      if (resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
      const serialized = serializeMapStoreValue(
        value,
        maxValueBytes,
        namespace,
        key,
      );
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          if (resetUtils.isSnapshotWriteSuspended()) {
            return;
          }
          const db = await getDb();
          if (resetUtils.isSnapshotWriteSuspended()) {
            return;
          }
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readwrite');
          const store = tx.objectStore(MAP_STORE_OBJECT_STORE_NAME);
          const existing = (await store.get(key)) as
            | IMapStoreRecord
            | undefined;
          if (existing?.raw !== serialized) {
            await store.put({ key, raw: serialized });
          }
          await tx.done;
        },
        onBlocked: () => undefined,
      });
    },

    async delete(key: string): Promise<void> {
      await runWithPersistence(
        async (db) => {
          await db.delete(MAP_STORE_OBJECT_STORE_NAME, key);
        },
        () => undefined,
      );
    },

    async keys(): Promise<string[]> {
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readonly');
          const allKeys = await tx
            .objectStore(MAP_STORE_OBJECT_STORE_NAME)
            .getAllKeys();
          await tx.done;
          return allKeys.map((k) => String(k));
        },
        () => [],
      );
    },

    async entries(): Promise<Array<[string, TValue]>> {
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readonly');
          const records = (await tx
            .objectStore(MAP_STORE_OBJECT_STORE_NAME)
            .getAll()) as IMapStoreRecord[];
          await tx.done;
          const result: Array<[string, TValue]> = [];
          for (const record of records) {
            try {
              result.push([record.key, JSON.parse(record.raw) as TValue]);
            } catch {
              // Skip unreadable entry.
            }
          }
          return result;
        },
        () => [],
      );
    },

    clear: clearStore,
  };
}

export async function clearAllMapStoresForAppReset(): Promise<void> {
  const cleared = new Set<string>();
  for (const [namespace, clearFn] of registeredMapStores.entries()) {
    await clearFn();
    cleared.add(namespace);
  }
  const idbFactory = globalThis.indexedDB;
  if (!idbFactory) {
    return;
  }
  for (const namespace of KNOWN_MAP_STORE_NAMESPACES) {
    if (!cleared.has(namespace)) {
      const dbName = `onekey-map-${namespace}-v${MAP_STORE_IDB_VERSION}`;
      await new Promise<void>((resolve, reject) => {
        const req = idbFactory.deleteDatabase(dbName);
        req.onsuccess = () => resolve();
        req.onerror = () =>
          reject(
            req.error ?? new OneKeyLocalError(`Failed to delete ${dbName}`),
          );
        req.onblocked = () =>
          reject(
            new OneKeyLocalError(
              `Blocked while deleting ${dbName} during App Reset`,
            ),
          );
      });
    }
  }
}
