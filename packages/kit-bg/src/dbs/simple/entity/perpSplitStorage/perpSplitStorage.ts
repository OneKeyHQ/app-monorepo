/**
 * Keeps the replaceable parts of the Perps SimpleDB entity out of its one
 * record.
 *
 * The entity used to hold user settings, server metadata and per-coin /
 * per-account snapshots in a single value, so refreshing one snapshot rewrote
 * (and on native, fsynced) every universe and token list with it. Settings
 * stay in SimpleDB; everything a refetch can rebuild moves to three snapshot
 * namespaces, each written per record and only when its reference changed.
 *
 * Callers keep seeing one `ISimpleDbPerpData`: the entity composes the two
 * halves on read and splits the builder's result on write.
 *
 * The moved fields follow the snapshot cache contract (see
 * `INamespacedSnapshotCacheConfig`): any of them may be missing and is then
 * fetched again. User settings, including the builder address, fee and referral
 * code, stay in SimpleDB and must never be added to the lists below.
 */
import type { ISnapshotCacheSync } from '@onekeyhq/shared/src/storage/SnapshotCache';

export type IPerpSplitStore = Pick<
  ISnapshotCacheSync<unknown>,
  'get' | 'setMany' | 'remove' | 'keys' | 'clear'
>;

export type IPerpSplitStoreName = 'meta' | 'market' | 'account';

export type IPerpSplitStores = Record<IPerpSplitStoreName, IPerpSplitStore>;

type IPerpData = Record<string, unknown>;

/**
 * Server metadata, grouped by the call that refreshes it so a group is always
 * written (and lost) as a whole: a universe list must never survive without
 * the timestamp and margin tables it was fetched with.
 */
const META_GROUPS: Record<string, readonly string[]> = {
  universe: [
    'tradingUniverse',
    'marginTablesMap',
    'tradingUniverses',
    'tradingUniversesUpdatedAt',
    'marginTablesMapList',
  ],
  'spot-meta': ['spotTokens', 'spotUniverses'],
  'server-config': [
    'perpsAssetMetaMap',
    'tokenSearchAliases',
    'tokenSelectorTabs',
    'hyperliquidErrorLocales',
  ],
};

/** Keyed maps: one snapshot record per map entry. */
const MAP_FIELDS: ReadonlyArray<{
  field: string;
  store: IPerpSplitStoreName;
  prefix: string;
}> = [
  { field: 'activeAssetCtxSnapshotCache', store: 'market', prefix: 'ctx' },
  { field: 'l2BookSnapshotCache', store: 'market', prefix: 'book' },
  {
    field: 'perpsAccountDisplayCacheByAddress',
    store: 'account',
    prefix: 'display',
  },
  {
    field: 'hyperliquidPortfolioSnapshotByAddress',
    store: 'account',
    prefix: 'portfolio',
  },
  { field: 'perpsDepositTokenListCache', store: 'account', prefix: 'deposit' },
];

/** Whole values: one snapshot record each. */
const SINGLE_FIELDS: ReadonlyArray<{
  field: string;
  store: IPerpSplitStoreName;
  key: string;
}> = [
  { field: 'allDexsAssetCtxsSnapshotCache', store: 'market', key: 'alldexs' },
];

export const PERP_SPLIT_FIELDS: readonly string[] = [
  ...Object.values(META_GROUPS).flat(),
  ...MAP_FIELDS.map(({ field }) => field),
  ...SINGLE_FIELDS.map(({ field }) => field),
];

const SPLIT_FIELD_SET = new Set(PERP_SPLIT_FIELDS);

// A map entry carries its own key, so the record key only has to be valid and
// unique, never decoded.
type IMapEntryRecord = { k: string; v: unknown };

function mapRecordKey(prefix: string, key: string) {
  // Coins such as `@107` or `xyz:NVDA` and arbitrary cache keys must fit the
  // snapshot key alphabet; `_` is escaped too so the mapping stays injective.
  const encoded = key.replace(
    /[^A-Za-z0-9.:/-]/g,
    (char) => `_${char.charCodeAt(0).toString(16)}_`,
  );
  return `${prefix}/${encoded}`;
}

export function partitionPerpData<T extends object>(
  data: T | null | undefined,
): { core: T | null | undefined; split: Partial<T> } {
  if (!data) {
    return { core: data, split: {} };
  }
  const core: IPerpData = {};
  const split: IPerpData = {};
  Object.entries(data).forEach(([field, value]) => {
    if (SPLIT_FIELD_SET.has(field)) {
      if (value !== undefined) {
        split[field] = value;
      }
    } else {
      core[field] = value;
    }
  });
  return { core: core as T, split: split as Partial<T> };
}

export function hasPerpSplitFields(data: object | null | undefined): boolean {
  if (!data) {
    return false;
  }
  return Object.entries(data).some(
    ([field, value]) => SPLIT_FIELD_SET.has(field) && value !== undefined,
  );
}

/** True when both hold the same fields with the same references. */
export function isSameShallow(
  a: object | null | undefined,
  b: object | null | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  const aEntries = Object.entries(a).filter(([, v]) => v !== undefined);
  const bRecord = b as IPerpData;
  const bCount = Object.values(b).filter((v) => v !== undefined).length;
  return (
    aEntries.length === bCount &&
    aEntries.every(([field, value]) => Object.is(bRecord[field], value))
  );
}

export function loadPerpSplitData<T extends object>(
  stores: IPerpSplitStores,
): Partial<T> {
  const split: IPerpData = {};
  Object.entries(META_GROUPS).forEach(([group, fields]) => {
    const record = stores.meta.get(group)?.data as IPerpData | undefined;
    if (!record) {
      return;
    }
    fields.forEach((field) => {
      if (record[field] !== undefined) {
        split[field] = record[field];
      }
    });
  });

  const keysByStore = new Map<IPerpSplitStoreName, string[]>();
  const storeKeys = (store: IPerpSplitStoreName) => {
    let keys = keysByStore.get(store);
    if (!keys) {
      keys = stores[store].keys();
      keysByStore.set(store, keys);
    }
    return keys;
  };
  MAP_FIELDS.forEach(({ field, store, prefix }) => {
    const map: IPerpData = {};
    storeKeys(store)
      .filter((key) => key.startsWith(`${prefix}/`))
      .forEach((key) => {
        const record = stores[store].get(key)?.data as
          | IMapEntryRecord
          | undefined;
        if (record && typeof record.k === 'string' && record.v !== undefined) {
          map[record.k] = record.v;
        }
      });
    if (Object.keys(map).length > 0) {
      split[field] = map;
    }
  });

  SINGLE_FIELDS.forEach(({ field, store, key }) => {
    const value = stores[store].get(key)?.data;
    if (value !== undefined) {
      split[field] = value;
    }
  });
  return split as Partial<T>;
}

export type IPerpSplitWrite = {
  store: IPerpSplitStoreName;
  key: string;
  value: unknown;
};

/**
 * Writes what changed between two split halves, by reference. Builders spread
 * the previous value, so an untouched group, map entry or snapshot keeps its
 * reference and costs nothing.
 */
export function persistPerpSplitDiff(
  stores: IPerpSplitStores,
  prev: object,
  next: object,
): { writes: IPerpSplitWrite[]; removes: number } {
  const prevData = prev as IPerpData;
  const nextData = next as IPerpData;
  const writes: IPerpSplitWrite[] = [];
  const removals: Array<{ store: IPerpSplitStoreName; key: string }> = [];

  Object.entries(META_GROUPS).forEach(([group, fields]) => {
    if (fields.every((field) => Object.is(prevData[field], nextData[field]))) {
      return;
    }
    const record: IPerpData = {};
    fields.forEach((field) => {
      if (nextData[field] !== undefined) {
        record[field] = nextData[field];
      }
    });
    if (Object.keys(record).length > 0) {
      writes.push({ store: 'meta', key: group, value: record });
    } else {
      removals.push({ store: 'meta', key: group });
    }
  });

  MAP_FIELDS.forEach(({ field, store, prefix }) => {
    const prevMap = (prevData[field] ?? {}) as IPerpData;
    const nextMap = (nextData[field] ?? {}) as IPerpData;
    if (prevMap === nextMap) {
      return;
    }
    Object.entries(nextMap).forEach(([key, value]) => {
      if (value !== undefined && !Object.is(prevMap[key], value)) {
        writes.push({
          store,
          key: mapRecordKey(prefix, key),
          value: { k: key, v: value } satisfies IMapEntryRecord,
        });
      }
    });
    Object.keys(prevMap).forEach((key) => {
      if (nextMap[key] === undefined && prevMap[key] !== undefined) {
        removals.push({ store, key: mapRecordKey(prefix, key) });
      }
    });
  });

  SINGLE_FIELDS.forEach(({ field, store, key }) => {
    if (Object.is(prevData[field], nextData[field])) {
      return;
    }
    if (nextData[field] === undefined) {
      removals.push({ store, key });
    } else {
      writes.push({ store, key, value: nextData[field] });
    }
  });

  (['meta', 'market', 'account'] as const).forEach((storeName) => {
    const entries = writes
      .filter(({ store }) => store === storeName)
      .map(({ key, value }) => [key, value] as const);
    if (entries.length > 0) {
      stores[storeName].setMany(entries);
    }
  });
  removals.forEach(({ store, key }) => stores[store].remove(key));
  return { writes, removes: removals.length };
}

export function clearPerpSplitStores(stores: IPerpSplitStores) {
  stores.meta.clear();
  stores.market.clear();
  stores.account.clear();
}
