import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  KNOWN_TABLE_STORE_NAMES,
  RETIRED_TABLE_STORE_NAMES,
  assertValidTableIdentifier,
} from './types';

import type {
  ITableListOptions,
  ITableMutateBatchParams,
  ITableSchema,
  ITableStore,
  ITableUpsertOptions,
} from './types';

const TABLE_STORE_IDB_VERSION = 1;
const registeredTableStores = new Map<string, () => Promise<void>>();

/**
 * Desktop / Web / Extension table store backed by browser-native IndexedDB
 * via `IndexedDBPromised`.
 *
 * Trade-off vs `@op-engineering/op-sqlite` Web (WASM + OPFS):
 * - Zero WASM bundle overhead, no COOP/COEP cross-origin isolation headers
 *   (which would break third-party iframes/popups/assets on Web), and full
 *   compatibility with Chrome Extension MV3 Service Workers and multi-tab locks.
 * - Each table gets its own per-table IndexedDB database (`onekey-table-store-<name>-v1`)
 *   so adding or migrating tables never blocks unrelated tables' connections.
 */
export function createTableStore<TRow extends Record<string, any>>(
  schema: ITableSchema<TRow>,
): ITableStore<TRow> {
  const tableName = assertValidTableIdentifier(schema.tableName);
  const primaryKey = assertValidTableIdentifier(schema.primaryKey);
  const uniqueKeys = (schema.uniqueKeys ?? []).map((k) =>
    assertValidTableIdentifier(k),
  );
  const indexes = (schema.indexes ?? []).map((k) =>
    assertValidTableIdentifier(k),
  );

  const dbName = `onekey-table-store-${tableName}-v${TABLE_STORE_IDB_VERSION}`;
  let dbInstance: IndexedDBPromised<any> | undefined;

  async function getDb(): Promise<IndexedDBPromised<any>> {
    if (!dbInstance) {
      dbInstance = new IndexedDBPromised({
        bucketName: dbName,
        name: dbName,
        version: TABLE_STORE_IDB_VERSION,
        upgrade: ({ nativeDB }) => {
          if (!nativeDB.objectStoreNames.contains(tableName)) {
            const store = nativeDB.createObjectStore(tableName, {
              keyPath: primaryKey,
            });
            for (const col of uniqueKeys) {
              store.createIndex(col, col, { unique: true });
            }
            for (const col of indexes) {
              if (!uniqueKeys.includes(col)) {
                store.createIndex(col, col, { unique: false });
              }
            }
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

  const clearTable = async (): Promise<void> => {
    await runWithPersistence(
      async (db) => {
        // Use IndexedDBPromised.clear() so space-freeing cleanup still succeeds
        // when the storage-full guard is active.
        await db.clear(tableName);
      },
      () => undefined,
    );
  };

  registeredTableStores.set(tableName, clearTable);

  const columnNames = Object.keys(schema.columns).map((col) =>
    assertValidTableIdentifier(col),
  ) as (keyof TRow & string)[];

  function sanitizeRow(rawRow: TRow): TRow {
    const normalized: Record<string, unknown> = {};
    for (const col of columnNames) {
      const val = rawRow[col];
      if (val !== null && val !== undefined) {
        normalized[col] = val;
      }
    }
    return normalized as TRow;
  }

  return {
    async getById(id: string | number): Promise<TRow | undefined> {
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([tableName], 'readonly');
          const row = (await tx.objectStore(tableName).get(id)) as
            | TRow
            | undefined;
          await tx.done;
          return row ? sanitizeRow(row) : undefined;
        },
        () => undefined,
      );
    },

    async getByColumn(
      column: keyof TRow & string,
      value: string | number,
    ): Promise<TRow[]> {
      const safeCol = assertValidTableIdentifier(column);
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([tableName], 'readonly');
          const store = tx.objectStore(tableName);
          if (safeCol === primaryKey) {
            const single = (await store.get(value)) as TRow | undefined;
            await tx.done;
            return single ? [sanitizeRow(single)] : [];
          }
          if (uniqueKeys.includes(safeCol) || indexes.includes(safeCol)) {
            const rows = (await store.index(safeCol).getAll(value)) as TRow[];
            await tx.done;
            return rows.map(sanitizeRow);
          }
          const all = (await store.getAll()) as TRow[];
          await tx.done;
          return all.filter((row) => row[safeCol] === value).map(sanitizeRow);
        },
        () => [],
      );
    },

    async upsertMany(
      rows: readonly TRow[],
      options?: ITableUpsertOptions<TRow>,
    ): Promise<void> {
      if (rows.length === 0 || resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
      const conflictKey = options?.conflictKey
        ? assertValidTableIdentifier(options.conflictKey)
        : undefined;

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
          const tx = db.transaction([tableName], 'readwrite');
          const store = tx.objectStore(tableName);
          const conflictIndex =
            conflictKey && conflictKey !== primaryKey
              ? store.index(conflictKey)
              : undefined;

          for (const rawRow of rows) {
            const row = sanitizeRow(rawRow);
            if (conflictIndex && conflictKey) {
              const conflictVal = row[conflictKey];
              if (conflictVal !== undefined && conflictVal !== null) {
                const existingKey = await conflictIndex.getKey(conflictVal);
                if (
                  existingKey !== undefined &&
                  existingKey !== row[primaryKey]
                ) {
                  await store.delete(existingKey);
                }
              }
            }
            await store.put(row);
          }
          await tx.done;
        },
        onBlocked: () => undefined,
      });
    },

    async mutateBatch({
      rows = [],
      deleteIds = [],
      conflictKey: rawConflictKey,
    }: ITableMutateBatchParams<TRow>): Promise<boolean> {
      if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
        return false;
      }
      const conflictKey = rawConflictKey
        ? assertValidTableIdentifier(rawConflictKey)
        : undefined;

      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
            return false;
          }
          if (rows.length === 0 && deleteIds.length === 0) {
            return true;
          }
          const db = await getDb();
          if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
            return false;
          }
          const tx = await db.createBucketTransaction(
            [tableName],
            'readwrite',
            rows.length === 0 ? { allowWhenStorageFull: true } : undefined,
          );
          const store = tx.objectStore(tableName);
          for (const id of deleteIds) {
            await store.delete(id);
          }
          const conflictIndex =
            conflictKey && conflictKey !== primaryKey
              ? store.index(conflictKey)
              : undefined;
          for (const rawRow of rows) {
            const row = sanitizeRow(rawRow);
            if (conflictIndex && conflictKey) {
              const conflictVal = row[conflictKey];
              if (conflictVal !== undefined && conflictVal !== null) {
                const existingKey = await conflictIndex.getKey(conflictVal);
                if (
                  existingKey !== undefined &&
                  existingKey !== row[primaryKey]
                ) {
                  await store.delete(existingKey);
                }
              }
            }
            await store.put(row);
          }
          await tx.done;
          return true;
        },
        onBlocked: () => false,
      });
    },

    async replaceAll(rows: readonly TRow[]): Promise<void> {
      if (rows.length === 0) {
        await clearTable();
        return;
      }
      if (resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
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
          const tx = db.transaction([tableName], 'readwrite');
          const store = tx.objectStore(tableName);
          await store.clear();
          for (const row of rows) {
            await store.put(sanitizeRow(row));
          }
          await tx.done;
        },
        onBlocked: () => undefined,
      });
    },

    async deleteById(id: string | number): Promise<void> {
      await runWithPersistence(
        async (db) => {
          // Use IndexedDBPromised.delete() so single-row deletion works under
          // the storage-full guard.
          await db.delete(tableName, id);
        },
        () => undefined,
      );
    },

    async list(options?: ITableListOptions<TRow>): Promise<TRow[]> {
      const orderBy = options?.orderBy ?? schema.defaultOrderBy;
      const limit =
        typeof options?.limit === 'number'
          ? Math.max(0, Math.floor(options.limit))
          : undefined;
      const offset =
        typeof options?.offset === 'number' && options.offset > 0
          ? Math.floor(options.offset)
          : 0;

      const searchQuery = options?.search?.query;
      const searchColumns =
        searchQuery && options?.search?.columns?.length
          ? options.search.columns.map((col) => assertValidTableIdentifier(col))
          : undefined;
      const normalizedNeedle =
        searchColumns && searchQuery ? searchQuery.toLowerCase() : undefined;

      if (limit === 0) {
        return [];
      }

      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([tableName], 'readonly');
          const store = tx.objectStore(tableName);
          const direction: IDBCursorDirection =
            orderBy?.direction === 'asc' ? 'next' : 'prev';

          let cursor =
            orderBy && orderBy.column !== primaryKey
              ? await store.index(orderBy.column).openCursor(null, direction)
              : await store.openCursor(null, direction);

          if (!cursor) {
            await tx.done;
            return [];
          }

          if (!searchColumns && offset > 0) {
            cursor = await cursor.advance(offset);
          }

          const results: TRow[] = [];
          let matchedSkipped = 0;
          while (cursor) {
            const row = cursor.value as TRow;
            if (searchColumns && normalizedNeedle !== undefined) {
              const matched = searchColumns.some((col) => {
                const value = row[col];
                return (
                  typeof value === 'string' &&
                  value.toLowerCase().includes(normalizedNeedle)
                );
              });
              if (matched) {
                if (matchedSkipped < offset) {
                  matchedSkipped += 1;
                } else {
                  results.push(row);
                  if (limit !== undefined && results.length >= limit) {
                    break;
                  }
                }
              }
            } else {
              results.push(row);
              if (limit !== undefined && results.length >= limit) {
                break;
              }
            }
            cursor = await cursor.continue();
          }

          await tx.done;
          return results;
        },
        () => [],
      );
    },

    async count(): Promise<number> {
      return runWithPersistence(
        async (db) => {
          const tx = db.transaction([tableName], 'readonly');
          const total = await tx.objectStore(tableName).count();
          await tx.done;
          return total;
        },
        () => 0,
      );
    },

    clear: clearTable,
  };
}

export async function clearAllTableStoresForAppReset(): Promise<void> {
  const cleared = new Set<string>();
  for (const [name, clearFn] of registeredTableStores.entries()) {
    await clearFn();
    cleared.add(name);
  }
  const idbFactory = globalThis.indexedDB;
  if (!idbFactory) {
    return;
  }
  for (const name of [
    ...KNOWN_TABLE_STORE_NAMES,
    ...RETIRED_TABLE_STORE_NAMES,
  ]) {
    if (!cleared.has(name)) {
      const dbName = `onekey-table-store-${name}-v${TABLE_STORE_IDB_VERSION}`;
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
