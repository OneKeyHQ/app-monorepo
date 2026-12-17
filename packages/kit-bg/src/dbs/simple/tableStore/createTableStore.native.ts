import { open } from '@op-engineering/op-sqlite';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { assertValidTableIdentifier } from './types';

import type {
  ITableListOptions,
  ITableMutateBatchParams,
  ITableSchema,
  ITableStore,
  ITableUpsertOptions,
} from './types';
import type { DB, Scalar } from '@op-engineering/op-sqlite';

const TABLE_STORE_SQLITE_DB_NAME = 'onekey-table-store.sqlite';
const IOS_TABLE_STORE_SQLITE_SUBDIR = 'databases';

let sharedDbPromise: Promise<DB> | undefined;
const initializedTables = new Set<string>();
const tableInitPromises = new Map<string, Promise<void>>();

/**
 * Opens the shared native SQLite database lazily on first use in `bg`:
 * - iOS: `<AppContainer>/Library/databases/onekey-table-store.sqlite`
 * - Android: `/data/data/<packageName>/databases/onekey-table-store.sqlite`
 *
 * Memory & write-amplification guardrails:
 * - `WAL` + `synchronous = NORMAL`: fast concurrent reads and reduced disk syncs.
 * - `mmap_size = 0`: explicitly disables whole-file mmap.
 * - `cache_size = -4000`: caps SQLite page cache at ~4 MiB regardless of DB size.
 * - `temp_store = FILE`: keeps large sorts off anonymous RAM.
 */
async function getSharedSqliteDb(): Promise<DB> {
  if (!sharedDbPromise) {
    sharedDbPromise = (async () => {
      const db = open({
        name: TABLE_STORE_SQLITE_DB_NAME,
        ...(platformEnv.isNativeIOS
          ? { location: IOS_TABLE_STORE_SQLITE_SUBDIR }
          : {}),
      });
      await db.execute('PRAGMA journal_mode = WAL;');
      await db.execute('PRAGMA synchronous = NORMAL;');
      await db.execute('PRAGMA mmap_size = 0;');
      await db.execute('PRAGMA cache_size = -4000;');
      await db.execute('PRAGMA temp_store = FILE;');
      await db.execute('PRAGMA busy_timeout = 3000;');
      return db;
    })().catch((error) => {
      sharedDbPromise = undefined;
      throw error;
    });
  }
  return sharedDbPromise;
}

function toSqlScalar(value: unknown): Scalar {
  if (value === undefined || value === null) {
    return null;
  }
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  return JSON.stringify(value);
}

const NON_ASCII_SEARCH_BATCH_SIZE = 200;

function escapeSqlLikePattern(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

function hasNonAsciiChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) {
      return true;
    }
  }
  return false;
}

function fromSqlRow<TRow extends Record<string, any>>(
  rawRow: Record<string, Scalar>,
  columns: readonly (keyof TRow & string)[],
): TRow {
  const result: Record<string, unknown> = {};
  for (const col of columns) {
    const val = rawRow[col];
    if (val !== null && val !== undefined) {
      result[col] = val;
    }
  }
  return result as TRow;
}

async function ensureTableInitialized<TRow extends Record<string, any>>(
  db: DB,
  schema: ITableSchema<TRow>,
): Promise<void> {
  const tableName = assertValidTableIdentifier(schema.tableName);
  if (initializedTables.has(tableName)) {
    return;
  }

  let initPromise = tableInitPromises.get(tableName);
  if (!initPromise) {
    initPromise = (async () => {
      const primaryKey = assertValidTableIdentifier(schema.primaryKey);
      const columnDefs = Object.entries(schema.columns).map(
        ([col, colType]) => {
          const safeCol = assertValidTableIdentifier(col);
          return safeCol === primaryKey
            ? `${safeCol} ${colType} PRIMARY KEY`
            : `${safeCol} ${colType}`;
        },
      );

      await db.execute(
        `CREATE TABLE IF NOT EXISTS ${tableName} (${columnDefs.join(', ')});`,
      );

      for (const uniqueCol of schema.uniqueKeys ?? []) {
        const safeCol = assertValidTableIdentifier(uniqueCol);
        await db.execute(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_${tableName}_uniq_${safeCol} ON ${tableName} (${safeCol});`,
        );
      }

      for (const indexCol of schema.indexes ?? []) {
        const safeCol = assertValidTableIdentifier(indexCol);
        await db.execute(
          `CREATE INDEX IF NOT EXISTS idx_${tableName}_${safeCol} ON ${tableName} (${safeCol});`,
        );
      }

      initializedTables.add(tableName);
    })().finally(() => {
      tableInitPromises.delete(tableName);
    });
    tableInitPromises.set(tableName, initPromise);
  }

  await initPromise;
}

export function createTableStore<TRow extends Record<string, any>>(
  schema: ITableSchema<TRow>,
): ITableStore<TRow> {
  const tableName = assertValidTableIdentifier(schema.tableName);
  const primaryKey = assertValidTableIdentifier(schema.primaryKey);
  const columnNames = Object.keys(schema.columns).map((col) =>
    assertValidTableIdentifier(col),
  ) as (keyof TRow & string)[];
  const placeholders = columnNames.map(() => '?').join(', ');
  const insertSql = `INSERT OR REPLACE INTO ${tableName} (${columnNames.join(', ')}) VALUES (${placeholders});`;

  async function runWithPersistence<T>(
    operation: (db: DB) => Promise<T>,
    onBlocked: () => T,
  ): Promise<T> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: async () => {
        const db = await getSharedSqliteDb();
        await ensureTableInitialized(db, schema);
        return operation(db);
      },
      onBlocked,
    });
  }

  return {
    async getById(id: string | number): Promise<TRow | undefined> {
      return runWithPersistence(
        async (db) => {
          const result = await db.execute(
            `SELECT ${columnNames.join(', ')} FROM ${tableName} WHERE ${primaryKey} = ? LIMIT 1;`,
            [id],
          );
          const rawRow = result.rows?.[0];
          return rawRow ? fromSqlRow<TRow>(rawRow, columnNames) : undefined;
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
          const result = await db.execute(
            `SELECT ${columnNames.join(', ')} FROM ${tableName} WHERE ${safeCol} = ?;`,
            [value],
          );
          return (result.rows ?? []).map((rawRow) =>
            fromSqlRow<TRow>(rawRow, columnNames),
          );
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
      await runWithPersistence(
        async (db) => {
          if (resetUtils.isSnapshotWriteSuspended()) {
            return;
          }
          await db.transaction(async (tx) => {
            for (const row of rows) {
              if (conflictKey && conflictKey !== primaryKey) {
                const conflictVal = toSqlScalar(row[conflictKey]);
                if (conflictVal !== null) {
                  await tx.execute(
                    `DELETE FROM ${tableName} WHERE ${conflictKey} = ? AND ${primaryKey} != ?;`,
                    [conflictVal, toSqlScalar(row[primaryKey])],
                  );
                }
              }
              await tx.execute(
                insertSql,
                columnNames.map((col) => toSqlScalar(row[col])),
              );
            }
          });
        },
        () => undefined,
      );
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
      return runWithPersistence(
        async (db) => {
          if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
            return false;
          }
          if (rows.length === 0 && deleteIds.length === 0) {
            return true;
          }
          await db.transaction(async (tx) => {
            for (const id of deleteIds) {
              await tx.execute(
                `DELETE FROM ${tableName} WHERE ${primaryKey} = ?;`,
                [id],
              );
            }
            for (const row of rows) {
              if (conflictKey && conflictKey !== primaryKey) {
                const conflictVal = toSqlScalar(row[conflictKey]);
                if (conflictVal !== null) {
                  await tx.execute(
                    `DELETE FROM ${tableName} WHERE ${conflictKey} = ? AND ${primaryKey} != ?;`,
                    [conflictVal, toSqlScalar(row[primaryKey])],
                  );
                }
              }
              await tx.execute(
                insertSql,
                columnNames.map((col) => toSqlScalar(row[col])),
              );
            }
          });
          return true;
        },
        () => false,
      );
    },

    async replaceAll(rows: readonly TRow[]): Promise<void> {
      if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
      await runWithPersistence(
        async (db) => {
          if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
            return;
          }
          await db.transaction(async (tx) => {
            await tx.execute(`DELETE FROM ${tableName};`);
            for (const row of rows) {
              await tx.execute(
                insertSql,
                columnNames.map((col) => toSqlScalar(row[col])),
              );
            }
          });
        },
        () => undefined,
      );
    },

    async deleteById(id: string | number): Promise<void> {
      await runWithPersistence(
        async (db) => {
          await db.execute(
            `DELETE FROM ${tableName} WHERE ${primaryKey} = ?;`,
            [id],
          );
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

      if (limit === 0) {
        return [];
      }

      const searchQuery = options?.search?.query;
      const searchColumns =
        searchQuery && options?.search?.columns?.length
          ? options.search.columns.map((col) => assertValidTableIdentifier(col))
          : undefined;

      // SQLite's built-in LOWER() only folds ASCII A-Z. When the query contains
      // non-ASCII characters (e.g. accented Latin characters), stream bounded
      // pages and match with JS `toLowerCase()` so accented case matches are
      // preserved without loading the entire table into memory.
      if (searchQuery && searchColumns && hasNonAsciiChar(searchQuery)) {
        const normalizedNeedle = searchQuery.toLowerCase();
        const orderClause = orderBy
          ? ` ORDER BY ${assertValidTableIdentifier(orderBy.column)} ${
              orderBy.direction === 'asc' ? 'ASC' : 'DESC'
            }`
          : '';
        const batchQuery = `SELECT ${columnNames.join(', ')} FROM ${tableName}${orderClause} LIMIT ? OFFSET ?;`;

        return runWithPersistence(
          async (db) => {
            const results: TRow[] = [];
            let matchedSkipped = 0;
            let scanOffset = 0;

            while (true) {
              const batch = await db.execute(batchQuery, [
                NON_ASCII_SEARCH_BATCH_SIZE,
                scanOffset,
              ]);
              const rawRows = batch.rows ?? [];
              for (const rawRow of rawRows) {
                const row = fromSqlRow<TRow>(rawRow, columnNames);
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
                      return results;
                    }
                  }
                }
              }
              if (rawRows.length < NON_ASCII_SEARCH_BATCH_SIZE) {
                break;
              }
              scanOffset += rawRows.length;
            }

            return results;
          },
          () => [],
        );
      }

      const clauses: string[] = [];
      const params: Scalar[] = [];
      if (searchQuery && searchColumns) {
        const likePattern = `%${escapeSqlLikePattern(searchQuery.toLowerCase())}%`;
        const predicates = searchColumns.map((safeCol) => {
          params.push(likePattern);
          return `LOWER(${safeCol}) LIKE ? ESCAPE '\\'`;
        });
        clauses.push(`WHERE (${predicates.join(' OR ')})`);
      }
      if (orderBy) {
        const safeCol = assertValidTableIdentifier(orderBy.column);
        const dir = orderBy.direction === 'asc' ? 'ASC' : 'DESC';
        clauses.push(`ORDER BY ${safeCol} ${dir}`);
      }
      if (limit !== undefined) {
        clauses.push('LIMIT ?');
        params.push(limit);
        if (offset > 0) {
          clauses.push('OFFSET ?');
          params.push(offset);
        }
      }
      const query = `SELECT ${columnNames.join(', ')} FROM ${tableName}${
        clauses.length > 0 ? ` ${clauses.join(' ')}` : ''
      };`;

      return runWithPersistence(
        async (db) => {
          const result = await db.execute(query, params);
          return (result.rows ?? []).map((rawRow) =>
            fromSqlRow<TRow>(rawRow, columnNames),
          );
        },
        () => [],
      );
    },

    async count(): Promise<number> {
      return runWithPersistence(
        async (db) => {
          const result = await db.execute(
            `SELECT COUNT(*) AS cnt FROM ${tableName};`,
          );
          const rawCount = result.rows?.[0]?.cnt;
          return typeof rawCount === 'number'
            ? rawCount
            : Number(rawCount ?? 0);
        },
        () => 0,
      );
    },

    async clear(): Promise<void> {
      await runWithPersistence(
        async (db) => {
          await db.execute(`DELETE FROM ${tableName};`);
        },
        () => undefined,
      );
    },
  };
}

export async function clearAllTableStoresForAppReset(): Promise<void> {
  const db = await getSharedSqliteDb();
  const tablesResult = await db.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';",
  );
  const tableNames = (tablesResult.rows ?? [])
    .map((row) => row.name)
    .filter((name): name is string => typeof name === 'string');
  if (tableNames.length > 0) {
    await db.transaction(async (tx) => {
      for (const rawName of tableNames) {
        const safeName = assertValidTableIdentifier(rawName);
        await tx.execute(`DELETE FROM ${safeName};`);
      }
    });
  }
  // Truncate WAL and rebuild the database file so erased rows do not linger in
  // WAL frames or SQLite free pages after App Reset.
  await db.execute('PRAGMA wal_checkpoint(TRUNCATE);');
  await db.execute('VACUUM;');
}

export function resetTableStoreSqliteStateForTest(): void {
  sharedDbPromise = undefined;
  initializedTables.clear();
  tableInitPromises.clear();
}
