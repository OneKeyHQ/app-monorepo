import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import {
  DEFAULT_MAP_STORE_MAX_VALUE_BYTES,
  assertValidMapNamespace,
  serializeMapStoreValue,
} from './types';

import type { IMapStore, IMapStoreOptions } from './types';

const MAP_STORE_IDB_VERSION = 1;
const MAP_STORE_OBJECT_STORE_NAME = 'entries';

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
      const serialized = serializeMapStoreValue(
        value,
        maxValueBytes,
        namespace,
        key,
      );
      await runWithPersistence(
        async (db) => {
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
        () => undefined,
      );
    },

    async delete(key: string): Promise<void> {
      await runWithPersistence(
        async (db) => {
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readwrite');
          await tx.objectStore(MAP_STORE_OBJECT_STORE_NAME).delete(key);
          await tx.done;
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

    async clear(): Promise<void> {
      await runWithPersistence(
        async (db) => {
          const tx = db.transaction([MAP_STORE_OBJECT_STORE_NAME], 'readwrite');
          await tx.objectStore(MAP_STORE_OBJECT_STORE_NAME).clear();
          await tx.done;
        },
        () => undefined,
      );
    },
  };
}
