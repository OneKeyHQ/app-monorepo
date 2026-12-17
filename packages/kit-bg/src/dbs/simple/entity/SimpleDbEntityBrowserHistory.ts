import { Mutex } from 'async-mutex';
import { isFunction, isString, uniqBy } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { storageHub } from '@onekeyhq/shared/src/storage/appStorage';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { IBrowserHistory } from '@onekeyhq/shared/types/discovery';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';
import { createTableStore } from '../tableStore/createTableStore';

export interface IBrowserHistories {
  data: IBrowserHistory[];
}

interface IBrowserHistoryRow {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  logo?: string;
  sortOrder: number;
}

const LEGACY_SIMPLE_DB_ENTITY_NAME = 'browserHistory';

function getLegacySimpleDbStorage() {
  // Match SimpleDbEntityBase: Desktop/Web/Extension stored SimpleDb entities
  // in `$webStorageSimpleDB` (`OneKeySimpleDB`), while native used `appStorage`.
  return storageHub.$webStorageSimpleDB || storageHub.appStorage;
}

/**
 * Row-oriented table store for browser visit history.
 *
 * Why migrated out of `onekey-app-storage-v1` (SimpleDbEntityBase):
 * - Previously every page visit (`addEntries`) and single-item deletion
 *   (`removeEntry`) read, filtered, and rewrote the entire history array as a
 *   single JSON blob inside `onekey-app-storage-v1`.
 *
 * Trade-offs:
 * - Isomorphic `tableStore` (`*.native.ts` -> `@op-engineering/op-sqlite`,
 *   `*.ts` -> `IndexedDBPromised`):
 *   - On iOS/Android, SQLite runs in `bg` with `WAL`, `mmap_size = 0`, and a
 *     4 MiB page-cache cap, turning each visit/delete into a single-row SQL
 *     operation and enabling paged reads without full-array JSON parse peaks.
 *   - On Desktop/Web/Extension, browser-native IndexedDB gives indexed cursor
 *     pagination, multi-tab transactions, and MV3 Service Worker support with
 *     zero WASM bundle overhead and no COOP/COEP header requirements.
 * - One-time idempotent legacy migration: on first access, any existing legacy
 *   record in the legacy SimpleDB store (`$webStorageSimpleDB || appStorage`)
 *   is copied into the table store and then removed, preserving user history.
 * - Mutex serialization: all mutations (`addEntries`, `removeEntry`,
 *   `setRawData`, `clearRawData`) run exclusively so a concurrent clear cannot
 *   be repopulated by an in-flight `addEntries` read-then-write.
 */
const browserHistoryTableStore = createTableStore<IBrowserHistoryRow>({
  tableName: 'browser_history',
  primaryKey: 'id',
  columns: {
    id: 'TEXT',
    title: 'TEXT',
    url: 'TEXT',
    createdAt: 'INTEGER',
    logo: 'TEXT',
    sortOrder: 'INTEGER',
  },
  uniqueKeys: ['url'],
  indexes: ['sortOrder'],
  defaultOrderBy: { column: 'sortOrder', direction: 'desc' },
});

function toBrowserHistory(row: IBrowserHistoryRow): IBrowserHistory {
  const item: IBrowserHistory = {
    id: row.id,
    title: row.title,
    url: row.url,
    createdAt: row.createdAt,
  };
  if (row.logo !== undefined) {
    item.logo = row.logo;
  }
  return item;
}

function parseLegacyBrowserHistories(raw: unknown): IBrowserHistory[] | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown = raw;
  if (isString(raw)) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const envelope = parsed as { data?: { data?: unknown } };
  const list = envelope.data?.data;
  if (!Array.isArray(list)) {
    return null;
  }
  return list.filter(
    (entry): entry is IBrowserHistory =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as IBrowserHistory).id === 'string' &&
      typeof (entry as IBrowserHistory).url === 'string',
  );
}

function buildRowsWithSortOrder(
  entries: readonly IBrowserHistory[],
  baseSortOrder: number,
): IBrowserHistoryRow[] {
  // Input array is newest-first; assign strictly descending sortOrder so
  // `ORDER BY sortOrder DESC` reproduces the exact input order.
  const deduped = uniqBy(entries, ({ url }) => url);
  const count = deduped.length;
  return deduped.map((entry, index) => ({
    id: entry.id,
    title: entry.title ?? '',
    url: entry.url,
    createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
    logo: entry.logo,
    sortOrder: baseSortOrder + (count - index),
  }));
}

export class SimpleDbEntityBrowserHistory {
  private readonly mutex = new Mutex();

  private legacyMigrated = false;

  // Caller must hold `this.mutex` so initial legacy migration and `clearRawData`
  // cannot interleave and repopulate cleared rows.
  private async ensureLegacyMigratedLocked(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    await environment.persistence.run({
      operation: async () => {
        if (this.legacyMigrated) {
          return;
        }
        const legacyStorage = getLegacySimpleDbStorage();
        const legacyKey = getSimpleDbEntityKey(LEGACY_SIMPLE_DB_ENTITY_NAME);
        const legacyRaw = await legacyStorage.getItem(legacyKey);
        const legacyEntries = parseLegacyBrowserHistories(legacyRaw);
        if (legacyEntries && legacyEntries.length > 0) {
          const existingCount = await browserHistoryTableStore.count();
          if (existingCount === 0) {
            const rows = buildRowsWithSortOrder(legacyEntries, 0);
            await browserHistoryTableStore.upsertMany(rows, {
              conflictKey: 'url',
            });
          }
        }
        if (legacyRaw !== null && legacyRaw !== undefined) {
          try {
            await legacyStorage.removeItem(legacyKey);
          } catch {
            // Best effort: rows are already persisted in the table store.
          }
        }
        this.legacyMigrated = true;
      },
      onBlocked: () => undefined,
    });
  }

  private async ensureLegacyMigrated(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
    });
  }

  @backgroundMethod()
  async getPage({
    limit,
    offset = 0,
  }: {
    limit: number;
    offset?: number;
  }): Promise<{ data: IBrowserHistory[]; total: number }> {
    await this.ensureLegacyMigrated();
    const [rows, total] = await Promise.all([
      browserHistoryTableStore.list({ limit, offset }),
      browserHistoryTableStore.count(),
    ]);
    return {
      data: rows.map(toBrowserHistory),
      total,
    };
  }

  @backgroundMethod()
  async search({
    keyword,
    limit,
    offset = 0,
  }: {
    keyword: string;
    limit?: number;
    offset?: number;
  }): Promise<IBrowserHistory[]> {
    await this.ensureLegacyMigrated();
    const rows = await browserHistoryTableStore.list({
      search: {
        columns: ['title', 'url'],
        query: keyword,
      },
      limit,
      offset,
    });
    return rows.map(toBrowserHistory);
  }

  @backgroundMethod()
  async getRawData(): Promise<IBrowserHistories | null> {
    await this.ensureLegacyMigrated();
    const rows = await browserHistoryTableStore.list();
    return {
      data: rows.map(toBrowserHistory),
    };
  }

  @backgroundMethod()
  async setRawData(
    dataOrBuilder:
      | IBrowserHistories
      | ((
          rawData: IBrowserHistories | null | undefined,
        ) => IBrowserHistories | Promise<IBrowserHistories>),
  ): Promise<IBrowserHistories | undefined> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const currentRows = isFunction(dataOrBuilder)
            ? await browserHistoryTableStore.list()
            : undefined;
          const nextData = isFunction(dataOrBuilder)
            ? await dataOrBuilder({
                data: (currentRows ?? []).map(toBrowserHistory),
              })
            : dataOrBuilder;
          const rows = buildRowsWithSortOrder(nextData?.data ?? [], 0);
          await browserHistoryTableStore.replaceAll(rows);
          return { data: rows.map(toBrowserHistory) };
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await browserHistoryTableStore.clear();
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          this.legacyMigrated = true;
          try {
            await getLegacySimpleDbStorage().removeItem(
              getSimpleDbEntityKey(LEGACY_SIMPLE_DB_ENTITY_NAME),
            );
          } catch {
            // Best-effort cleanup of any legacy record.
          }
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async addEntries(entries: IBrowserHistory[]): Promise<boolean> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const newestEntries = uniqBy(entries.toReversed(), ({ url }) => url);
          if (newestEntries.length === 0) {
            return true;
          }
          const [topRow] = await browserHistoryTableStore.list({ limit: 1 });
          const baseSortOrder = Math.max(
            Date.now() * 1000,
            (topRow?.sortOrder ?? 0) + 1,
          );
          const rows = buildRowsWithSortOrder(newestEntries, baseSortOrder);
          await browserHistoryTableStore.upsertMany(rows, {
            conflictKey: 'url',
          });
          return true;
        },
        onBlocked: () => false,
      });
    });
  }

  @backgroundMethod()
  async removeEntry(id: string): Promise<boolean> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          await browserHistoryTableStore.deleteById(id);
          return true;
        },
        onBlocked: () => false,
      });
    });
  }
}
