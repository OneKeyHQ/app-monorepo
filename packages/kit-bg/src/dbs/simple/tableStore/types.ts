export const KNOWN_TABLE_STORE_NAMES = [
  'browser_history',
  'earn_funding',
  'earn_orders',
  'swap_twap_orders_v2',
  'trading_view_native_layouts',
] as const;

export type IKnownTableStoreName = (typeof KNOWN_TABLE_STORE_NAMES)[number];

/** Tables no longer opened. App Reset still deletes them. */
export const RETIRED_TABLE_STORE_NAMES = ['swap_twap_orders'] as const;

export type ITableColumnType = 'TEXT' | 'INTEGER' | 'REAL';

export type ITableSortDirection = 'asc' | 'desc';

export interface ITableOrderBy<TRow extends Record<string, any>> {
  column: keyof TRow & string;
  direction: ITableSortDirection;
}

export interface ITableSchema<TRow extends Record<string, any>> {
  /**
   * Table name registered in `KNOWN_TABLE_STORE_NAMES` so cold-start App Reset
   * can erase it even before the table store is lazily opened.
   */
  tableName: IKnownTableStoreName;
  primaryKey: keyof TRow & string;
  columns: Record<keyof TRow & string, ITableColumnType>;
  uniqueKeys?: readonly (keyof TRow & string)[];
  indexes?: readonly (keyof TRow & string)[];
  defaultOrderBy?: ITableOrderBy<TRow>;
}

export interface ITableTextSearch<TRow extends Record<string, any>> {
  columns: readonly (keyof TRow & string)[];
  query: string;
}

export interface ITableListOptions<TRow extends Record<string, any>> {
  orderBy?: ITableOrderBy<TRow>;
  limit?: number;
  offset?: number;
  search?: ITableTextSearch<TRow>;
}

export interface ITableUpsertOptions<TRow extends Record<string, any>> {
  /**
   * Optional unique column (other than `primaryKey`) to deduplicate against.
   * When set, any existing row matching the incoming row's `conflictKey` value
   * is replaced atomically in the same transaction.
   */
  conflictKey?: keyof TRow & string;
}

export interface ITableMutateBatchParams<TRow extends Record<string, any>> {
  rows?: readonly TRow[];
  deleteIds?: readonly (string | number)[];
  conflictKey?: keyof TRow & string;
}

/**
 * Isomorphic row-oriented table store abstraction for `kit-bg`:
 * - iOS / Android (`*.native.ts`): backed by `@op-engineering/op-sqlite`
 *   in the `bg` runtime with bounded page cache and `mmap_size = 0`.
 * - Desktop / Web / Extension (`*.ts`): backed by browser-native IndexedDB
 *   via `IndexedDBPromised` (object store + indexes + cursor pagination,
 *   avoiding SQLite WASM bundle overhead and COOP/COEP header requirements).
 */
export interface ITableStore<TRow extends Record<string, any>> {
  getById(id: string | number): Promise<TRow | undefined>;
  getByColumn(
    column: keyof TRow & string,
    value: string | number,
  ): Promise<TRow[]>;
  upsertMany(
    rows: readonly TRow[],
    options?: ITableUpsertOptions<TRow>,
  ): Promise<void>;
  mutateBatch(params: ITableMutateBatchParams<TRow>): Promise<boolean>;
  replaceAll(rows: readonly TRow[]): Promise<void>;
  deleteById(id: string | number): Promise<void>;
  list(options?: ITableListOptions<TRow>): Promise<TRow[]>;
  count(): Promise<number>;
  clear(): Promise<void>;
}

const VALID_SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function assertValidTableIdentifier(name: string): string {
  if (!VALID_SQL_IDENTIFIER.test(name)) {
    throw new TypeError(`Invalid table store identifier: ${name}`);
  }
  return name;
}
