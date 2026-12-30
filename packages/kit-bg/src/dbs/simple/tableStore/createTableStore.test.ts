import fs from 'node:fs';
import path from 'node:path';

import { open } from '@op-engineering/op-sqlite';
import 'fake-indexeddb/auto';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  clearAllTableStoresForAppReset as clearIndexedTableStoresForAppReset,
  createTableStore as createIndexedTableStore,
} from './createTableStore';
import {
  clearAllTableStoresForAppReset,
  createTableStore as createSqliteTableStore,
  resetTableStoreSqliteStateForTest,
} from './createTableStore.native';
import { KNOWN_TABLE_STORE_NAMES } from './types';

import type { IKnownTableStoreName, ITableSchema } from './types';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (
      /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

const executedStatements: Array<{ sql: string; params: unknown[] }> = [];
const mockSqliteRows = new Map<string, Record<string, unknown>>();

jest.mock('@op-engineering/op-sqlite', () => ({
  open: jest.fn(() => {
    const runSql = async (sql: string, params: unknown[] = []) => {
      executedStatements.push({ sql, params });
      if (sql.startsWith('INSERT OR REPLACE INTO ')) {
        const id = String(params[0]);
        mockSqliteRows.set(id, {
          id: params[0],
          url: params[1],
          sortOrder: params[2],
        });
        return { rows: [], rowsAffected: 1 };
      }
      if (sql.includes('WHERE url = ? AND id != ?')) {
        const [url, keepId] = params;
        for (const [k, row] of mockSqliteRows.entries()) {
          if (row.url === url && row.id !== keepId) {
            mockSqliteRows.delete(k);
          }
        }
        return { rows: [], rowsAffected: 1 };
      }
      if (sql.startsWith('DELETE FROM ') && sql.includes('WHERE id = ?')) {
        mockSqliteRows.delete(String(params[0]));
        return { rows: [], rowsAffected: 1 };
      }
      if (sql.startsWith('DELETE FROM ')) {
        mockSqliteRows.clear();
        return { rows: [], rowsAffected: 1 };
      }
      if (sql.startsWith('SELECT COUNT(*) AS cnt')) {
        return { rows: [{ cnt: mockSqliteRows.size }], rowsAffected: 0 };
      }
      if (sql.startsWith('SELECT ') && sql.includes('WHERE id = ? LIMIT 1')) {
        const hit = mockSqliteRows.get(String(params[0]));
        return { rows: hit ? [hit] : [], rowsAffected: 0 };
      }
      if (sql.startsWith('SELECT ') && sql.includes('WHERE url = ?;')) {
        const matches = [...mockSqliteRows.values()].filter(
          (row) => row.url === params[0],
        );
        return { rows: matches, rowsAffected: 0 };
      }
      if (sql.startsWith('SELECT ')) {
        const sorted = [...mockSqliteRows.values()].toSorted(
          (a, b) => Number(b.sortOrder) - Number(a.sortOrder),
        );
        const limit = typeof params[0] === 'number' ? params[0] : sorted.length;
        const offset = typeof params[1] === 'number' ? params[1] : 0;
        return {
          rows: sorted.slice(offset, offset + limit),
          rowsAffected: 0,
        };
      }
      return { rows: [], rowsAffected: 0 };
    };

    return {
      execute: jest.fn(runSql),
      transaction: jest.fn(
        async (fn: (tx: { execute: typeof runSql }) => Promise<void>) => {
          await fn({ execute: runSql });
        },
      ),
    };
  }),
}));

interface ITestRow {
  id: string;
  url: string;
  sortOrder: number;
}

const testSchema: ITableSchema<ITestRow> = {
  tableName: 'test_items' as IKnownTableStoreName,
  primaryKey: 'id',
  columns: {
    id: 'TEXT',
    url: 'TEXT',
    sortOrder: 'INTEGER',
  },
  uniqueKeys: ['url'],
  indexes: ['sortOrder'],
  defaultOrderBy: { column: 'sortOrder', direction: 'desc' },
};

describe('createTableStore (IndexedDB backend)', () => {
  const store = createIndexedTableStore(testSchema);

  beforeEach(async () => {
    await store.clear();
  });

  it('supports conflictKey upsert, reverse cursor pagination, deleteById, and count', async () => {
    await store.upsertMany(
      [
        { id: '1', url: 'https://a.example', sortOrder: 10 },
        { id: '2', url: 'https://b.example', sortOrder: 20 },
        { id: '3', url: 'https://c.example', sortOrder: 30 },
      ],
      { conflictKey: 'url' },
    );

    expect(await store.count()).toBe(3);
    expect(await store.list({ limit: 2, offset: 0 })).toEqual([
      { id: '3', url: 'https://c.example', sortOrder: 30 },
      { id: '2', url: 'https://b.example', sortOrder: 20 },
    ]);
    expect(await store.list({ limit: 2, offset: 2 })).toEqual([
      { id: '1', url: 'https://a.example', sortOrder: 10 },
    ]);

    // Deduplicates by conflictKey (`url`) even when `id` changes.
    await store.upsertMany(
      [{ id: '4', url: 'https://a.example', sortOrder: 40 }],
      { conflictKey: 'url' },
    );
    expect(await store.count()).toBe(3);
    expect((await store.list({ limit: 1 }))[0]).toEqual({
      id: '4',
      url: 'https://a.example',
      sortOrder: 40,
    });

    await store.deleteById('2');
    expect(await store.count()).toBe(2);
  });

  it('deletes the stores of retired tables on App Reset', async () => {
    const name = 'onekey-table-store-swap_twap_orders-v1';
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('rows');
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    const names = async () =>
      (await indexedDB.databases()).map((item) => item.name);
    expect(await names()).toContain(name);
    await clearIndexedTableStoresForAppReset();
    expect(await names()).not.toContain(name);
  });

  it('supports streaming substring search with limit and offset', async () => {
    await store.upsertMany([
      { id: '1', url: 'https://alpha.example', sortOrder: 10 },
      { id: '2', url: 'https://onekey.so/swap', sortOrder: 20 },
      { id: '3', url: 'https://onekey.so/earn', sortOrder: 30 },
    ]);

    expect(
      await store.list({
        search: { columns: ['url'], query: 'ONEKEY' },
        limit: 1,
        offset: 0,
      }),
    ).toEqual([{ id: '3', url: 'https://onekey.so/earn', sortOrder: 30 }]);

    expect(
      await store.list({
        search: { columns: ['url'], query: 'onekey' },
        limit: 1,
        offset: 1,
      }),
    ).toEqual([{ id: '2', url: 'https://onekey.so/swap', sortOrder: 20 }]);
  });
});

describe('createTableStore.native (SQLite backend)', () => {
  beforeEach(() => {
    executedStatements.length = 0;
    mockSqliteRows.clear();
    resetTableStoreSqliteStateForTest();
  });

  it('applies memory-bounded PRAGMAs and executes parameterized row operations', async () => {
    const store = createSqliteTableStore(testSchema);

    await store.upsertMany(
      [
        { id: '1', url: 'https://a.example', sortOrder: 10 },
        { id: '2', url: 'https://b.example', sortOrder: 20 },
      ],
      { conflictKey: 'url' },
    );

    const sqlTexts = executedStatements.map((s) => s.sql);
    expect(sqlTexts).toContain('PRAGMA journal_mode = WAL;');
    expect(sqlTexts).toContain('PRAGMA mmap_size = 0;');
    expect(sqlTexts).toContain('PRAGMA cache_size = -4000;');

    await store.upsertMany(
      [{ id: '3', url: 'https://a.example', sortOrder: 30 }],
      { conflictKey: 'url' },
    );

    expect(await store.count()).toBe(2);
    expect(await store.list({ limit: 1 })).toEqual([
      { id: '3', url: 'https://a.example', sortOrder: 30 },
    ]);

    await store.deleteById('2');
    expect(await store.count()).toBe(1);
  });

  it('deduplicates concurrent table initialization and truncates WAL on App Reset', async () => {
    const store = createSqliteTableStore(testSchema);

    await Promise.all([store.list({ limit: 5 }), store.count()]);

    const createTableCalls = executedStatements.filter((s) =>
      s.sql.startsWith('CREATE TABLE IF NOT EXISTS test_items'),
    );
    expect(createTableCalls).toHaveLength(1);

    await clearAllTableStoresForAppReset();
    const sqlTexts = executedStatements.map((s) => s.sql);
    expect(sqlTexts).toContain('PRAGMA wal_checkpoint(TRUNCATE);');
    expect(sqlTexts).toContain('VACUUM;');
  });

  it('builds escaped parameterized LIKE predicates for search pushdown', async () => {
    const store = createSqliteTableStore(testSchema);

    await store.list({
      search: { columns: ['url'], query: '100%_test' },
      limit: 25,
      offset: 5,
    });

    const selectStmt = executedStatements.find((s) =>
      s.sql.includes("LOWER(url) LIKE ? ESCAPE '\\'"),
    );
    expect(selectStmt).toBeDefined();
    expect(selectStmt?.sql).toContain('LIMIT ? OFFSET ?');
    expect(selectStmt?.params).toEqual(['%100\\%\\_test%', 25, 5]);
  });

  it('preserves accented Unicode case-insensitive matches and emoji via batched streaming', async () => {
    const store = createSqliteTableStore(testSchema);

    await store.upsertMany([
      { id: '1', url: 'https://example.com/Économie', sortOrder: 10 },
      { id: '2', url: 'https://example.com/Échange-🚀', sortOrder: 20 },
      { id: '3', url: 'https://example.com/plain', sortOrder: 30 },
    ]);

    const accented = await store.list({
      search: { columns: ['url'], query: 'économie' },
      limit: 10,
    });
    expect(accented).toEqual([
      { id: '1', url: 'https://example.com/Économie', sortOrder: 10 },
    ]);

    const emoji = await store.list({
      search: { columns: ['url'], query: '🚀' },
      limit: 10,
    });
    expect(emoji).toEqual([
      { id: '2', url: 'https://example.com/Échange-🚀', sortOrder: 20 },
    ]);
  });

  it('opens SQLite inside Library/databases on iOS and default databases dir on Android', async () => {
    const openMock = open as jest.Mock;
    const originalIsNativeIOS = platformEnv.isNativeIOS;

    try {
      openMock.mockClear();
      (platformEnv as { isNativeIOS: boolean }).isNativeIOS = true;
      resetTableStoreSqliteStateForTest();
      const iosStore = createSqliteTableStore(testSchema);
      await iosStore.count();
      expect(openMock).toHaveBeenCalledWith({
        name: 'onekey-table-store.sqlite',
        location: 'databases',
      });

      openMock.mockClear();
      (platformEnv as { isNativeIOS: boolean }).isNativeIOS = false;
      resetTableStoreSqliteStateForTest();
      const androidStore = createSqliteTableStore(testSchema);
      await androidStore.count();
      expect(openMock).toHaveBeenCalledWith({
        name: 'onekey-table-store.sqlite',
      });
    } finally {
      (platformEnv as { isNativeIOS?: boolean }).isNativeIOS =
        originalIsNativeIOS;
      resetTableStoreSqliteStateForTest();
    }
  });

  it('supports getById, getByColumn, and atomic mutateBatch across IndexedDB and SQLite', async () => {
    const idbStore = createIndexedTableStore(testSchema);
    await idbStore.clear();
    await expect(
      idbStore.mutateBatch({
        rows: [
          { id: 'a', url: 'https://a.example', sortOrder: 1 },
          { id: 'b', url: 'https://b.example', sortOrder: 2 },
        ],
      }),
    ).resolves.toBe(true);
    await expect(idbStore.getById('a')).resolves.toEqual({
      id: 'a',
      url: 'https://a.example',
      sortOrder: 1,
    });
    await expect(
      idbStore.getByColumn('url', 'https://b.example'),
    ).resolves.toEqual([{ id: 'b', url: 'https://b.example', sortOrder: 2 }]);
    await expect(
      idbStore.mutateBatch({
        rows: [{ id: 'c', url: 'https://b.example', sortOrder: 3 }],
        deleteIds: ['a'],
        conflictKey: 'url',
      }),
    ).resolves.toBe(true);
    await expect(idbStore.getById('a')).resolves.toBeUndefined();
    await expect(idbStore.getById('b')).resolves.toBeUndefined();
    await expect(idbStore.getById('c')).resolves.toEqual({
      id: 'c',
      url: 'https://b.example',
      sortOrder: 3,
    });

    const sqliteStore = createSqliteTableStore(testSchema);
    await expect(
      sqliteStore.mutateBatch({
        rows: [
          { id: 's1', url: 'https://s1.example', sortOrder: 10 },
          { id: 's2', url: 'https://s2.example', sortOrder: 20 },
        ],
      }),
    ).resolves.toBe(true);
    await expect(sqliteStore.getById('s1')).resolves.toEqual({
      id: 's1',
      url: 'https://s1.example',
      sortOrder: 10,
    });
    await expect(
      sqliteStore.getByColumn('url', 'https://s2.example'),
    ).resolves.toEqual([
      { id: 's2', url: 'https://s2.example', sortOrder: 20 },
    ]);
    await expect(
      sqliteStore.mutateBatch({
        rows: [{ id: 's3', url: 'https://s2.example', sortOrder: 30 }],
        deleteIds: ['s1'],
        conflictKey: 'url',
      }),
    ).resolves.toBe(true);
    await expect(sqliteStore.getById('s1')).resolves.toBeUndefined();
    await expect(sqliteStore.getById('s2')).resolves.toBeUndefined();
    await expect(sqliteStore.getById('s3')).resolves.toEqual({
      id: 's3',
      url: 'https://s2.example',
      sortOrder: 30,
    });
  });
});

describe('KNOWN_TABLE_STORE_NAMES registry sync', () => {
  it('matches every production createTableStore tableName in kit-bg', () => {
    const kitBgSrcDir = path.resolve(__dirname, '../../../..');
    const discovered = new Set<string>();
    const callPattern =
      /\bcreateTableStore(?:<[^>]*>)?\s*\(\s*\{[\s\S]*?\btableName\s*:\s*(['"])([^'"]+)\1/g;

    for (const filePath of collectSourceFiles(kitBgSrcDir)) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const match of content.matchAll(callPattern)) {
        discovered.add(match[2]);
      }
    }

    expect([...discovered].toSorted()).toEqual(
      [...KNOWN_TABLE_STORE_NAMES].toSorted(),
    );
  });
});
