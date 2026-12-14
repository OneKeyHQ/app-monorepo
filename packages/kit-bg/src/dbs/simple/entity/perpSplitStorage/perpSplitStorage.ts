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
 */
import { isEqual } from 'lodash';

import {
  PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
  PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_ENTRIES,
  PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
} from '@onekeyhq/shared/src/consts/perpCache';
import {
  type ISnapshotCacheSync,
  isValidSnapshotCacheKey,
  parseSnapshotCacheRecord,
} from '@onekeyhq/shared/src/storage/SnapshotCache/createSnapshotCacheSync';
import type { IHyperliquidPortfolioSnapshot } from '@onekeyhq/shared/types/hyperliquid/portfolio';

import type { IPerpsAccountDisplayCacheEntry } from '../SimpleDbEntityPerp';

export type IPerpSplitStore = Pick<
  ISnapshotCacheSync<unknown>,
  'get' | 'setMany' | 'trySetMany' | 'tryRemove' | 'keys' | 'tryClear'
>;

export type IPerpSplitStoreName = 'meta' | 'market' | 'account';

export type IPerpSplitStores = Record<IPerpSplitStoreName, IPerpSplitStore>;

type IPerpData = Record<string, unknown>;

const SERVER_CONFIG_FIELDS = [
  'perpsAssetMetaMap',
  'tokenSearchAliases',
  'tokenSelectorTabs',
  'hyperliquidErrorLocales',
] as const;
const ACCOUNT_DISPLAY_PREFIX = 'display';
const PORTFOLIO_PREFIX = 'portfolio';
const ACCOUNT_DISPLAY_SECTIONS = ['summary', 'spotBalances'] as const;
type IPerpSplitComponent =
  | (typeof SERVER_CONFIG_FIELDS)[number]
  | (typeof ACCOUNT_DISPLAY_SECTIONS)[number];

/** Metadata shares records by refresh source. Universe fields update together. */
const META_GROUPS: Record<string, readonly string[]> = {
  universe: [
    'tradingUniverse',
    'marginTablesMap',
    'tradingUniverses',
    'tradingUniversesUpdatedAt',
    'marginTablesMapList',
  ],
  'spot-meta': ['spotTokens', 'spotUniverses'],
  'server-config': SERVER_CONFIG_FIELDS,
};

/** Keyed maps: one snapshot record per map entry. */
const MAP_FIELDS: ReadonlyArray<{
  field: string;
  store: IPerpSplitStoreName;
  prefix: string;
  maxEntries: number;
  timestamp?: 'fetchedAt';
}> = [
  {
    field: 'activeAssetCtxSnapshotCache',
    store: 'market',
    prefix: 'ctx',
    maxEntries: PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
  },
  {
    field: 'l2BookSnapshotCache',
    store: 'market',
    prefix: 'book',
    maxEntries: PERPS_SNAPSHOT_CACHE_MAX_ENTRIES,
  },
  {
    field: 'perpsAccountDisplayCacheByAddress',
    store: 'account',
    prefix: ACCOUNT_DISPLAY_PREFIX,
    maxEntries: PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
  },
  {
    field: 'hyperliquidPortfolioSnapshotByAddress',
    store: 'account',
    prefix: PORTFOLIO_PREFIX,
    maxEntries: PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_ENTRIES,
    timestamp: 'fetchedAt',
  },
  {
    field: 'perpsDepositTokenListCache',
    store: 'account',
    prefix: 'deposit',
    maxEntries: PERPS_ACCOUNT_DISPLAY_CACHE_MAX_ENTRIES,
  },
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

function getMapKeysToEvict(
  keys: string[],
  maxEntries: number,
  getTimestamp: (key: string) => number,
) {
  if (keys.length <= maxEntries) {
    return [];
  }
  return keys
    .map((key) => ({ key, time: getTimestamp(key) }))
    .toSorted((a, b) => b.time - a.time)
    .slice(maxEntries)
    .map(({ key }) => key);
}

export function getPerpSplitHydrationEvictions(
  name: IPerpSplitStoreName,
  store: IPerpSplitStore,
  keys: string[],
): string[] {
  return MAP_FIELDS.flatMap(
    ({ store: fieldStore, prefix, maxEntries, timestamp = 'updatedAt' }) => {
      if (name !== fieldStore) {
        return [];
      }
      const matching = keys.filter((key) => key.startsWith(`${prefix}/`));
      return getMapKeysToEvict(matching, maxEntries, (key) => {
        const snapshot = store.get(key);
        const record = snapshot?.data as IMapEntryRecord | undefined;
        const value = record?.v as
          | Partial<Record<typeof timestamp, number>>
          | undefined;
        return value?.[timestamp] ?? snapshot?.updatedAt ?? 0;
      });
    },
  );
}

function mapRecordKey(prefix: string, key: string) {
  // Coins such as `@107` or `xyz:NVDA` and arbitrary cache keys must fit the
  // snapshot key alphabet; `_` is escaped too so the mapping stays injective.
  const encoded = key.replace(
    /[^A-Za-z0-9.:/-]/g,
    (char) => `_${char.charCodeAt(0).toString(16)}_`,
  );
  return `${prefix}/${encoded}`;
}

// Older snapshots omit outcomes and use different spot prices.
export function isCurrentPerpsPortfolioSnapshot(
  snapshot: IHyperliquidPortfolioSnapshot | undefined,
  address: string,
): snapshot is IHyperliquidPortfolioSnapshot {
  return (
    typeof snapshot?.hasOutcomeBalances === 'boolean' &&
    typeof snapshot.address === 'string' &&
    snapshot.address.trim().toLowerCase() === address.trim().toLowerCase()
  );
}

function preferPersistedPortfolio(
  address: string,
  persisted: unknown,
  local: unknown,
) {
  const getFetchedAt = (value: unknown) => {
    const snapshot = value as IHyperliquidPortfolioSnapshot | undefined;
    return isCurrentPerpsPortfolioSnapshot(snapshot, address) &&
      Number.isFinite(snapshot.fetchedAt)
      ? snapshot.fetchedAt
      : undefined;
  };
  const persistedAt = getFetchedAt(persisted);
  const localAt = getFetchedAt(local);
  return (
    persistedAt !== undefined &&
    (localAt === undefined || persistedAt >= localAt)
  );
}

export function preferPersistedPerpHydrationRecord(
  key: string,
  persisted: string,
  local: string,
  maxAgeMs: number,
) {
  if (!key.startsWith(`${PORTFOLIO_PREFIX}/`)) return false;
  const now = Date.now();
  const diskRecord = parseSnapshotCacheRecord<IMapEntryRecord>(
    persisted,
    maxAgeMs,
    now,
  )?.d;
  if (
    typeof diskRecord?.k !== 'string' ||
    mapRecordKey(PORTFOLIO_PREFIX, diskRecord.k) !== key
  ) {
    return false;
  }
  const localRecord = parseSnapshotCacheRecord<IMapEntryRecord>(
    local,
    maxAgeMs,
    now,
  )?.d;
  return preferPersistedPortfolio(
    diskRecord.k,
    diskRecord.v,
    localRecord?.k === diskRecord.k ? localRecord.v : undefined,
  );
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

export type IPerpSplitRemoval = {
  store: IPerpSplitStoreName;
  key: string;
  prefix?: true;
  component?: IPerpSplitComponent;
};

export type IPerpSplitFallback = {
  complete: boolean;
  removals: IPerpSplitRemoval[];
};

export function perpAccountCacheRemoval(
  kind: 'display' | 'portfolio',
  key?: string,
): IPerpSplitRemoval {
  return key === undefined
    ? { store: 'account', key: `${kind}/`, prefix: true }
    : { store: 'account', key: mapRecordKey(kind, key) };
}

export function restorePerpSplitData<T extends object>(
  persisted: Partial<T>,
  legacy: Partial<T>,
  fallback: IPerpSplitFallback,
): Partial<T> {
  if (fallback.complete) {
    return legacy;
  }
  const persistedData = persisted as IPerpData;
  const legacyData = legacy as IPerpData;
  const restored = { ...persistedData, ...legacyData };
  const wasRemoved = (
    store: IPerpSplitStoreName,
    key: string,
    component?: string,
  ) =>
    fallback.removals.some(
      (entry) =>
        entry.store === store &&
        entry.component === component &&
        (entry.prefix ? key.startsWith(entry.key) : key === entry.key),
    );
  for (const [group, fields] of Object.entries(META_GROUPS)) {
    const replaceGroup =
      wasRemoved('meta', group) ||
      (group !== 'server-config' &&
        fields.some((field) => field in legacyData));
    for (const field of fields) {
      if (
        !(field in legacyData) &&
        (replaceGroup || wasRemoved('meta', group, field))
      ) {
        delete restored[field];
      }
    }
  }
  for (const { field, store, key } of SINGLE_FIELDS) {
    if (!(field in legacyData) && wasRemoved(store, key)) {
      delete restored[field];
    }
  }
  MAP_FIELDS.forEach(
    ({ field, store, prefix, maxEntries, timestamp = 'updatedAt' }) => {
      if (restored[field] === undefined) {
        return;
      }
      const map: IPerpData = {
        ...(persistedData[field] as IPerpData | undefined),
      };
      if (fallback.removals.length > 0) {
        Object.keys(map)
          .filter((key) => wasRemoved(store, mapRecordKey(prefix, key)))
          .forEach((key) => {
            delete map[key];
          });
      }
      const legacyMap = legacyData[field] as IPerpData | undefined;
      const merged = { ...map, ...legacyMap };
      if (prefix === PORTFOLIO_PREFIX) {
        Object.entries(legacyMap ?? {}).forEach(([key, value]) => {
          if (preferPersistedPortfolio(key, map[key], value)) {
            merged[key] = map[key];
          }
        });
      }
      if (prefix === ACCOUNT_DISPLAY_PREFIX) {
        Object.entries(legacyMap ?? {}).forEach(([key, value]) => {
          const local = value as IPerpsAccountDisplayCacheEntry | undefined;
          const persistedEntry = map[key] as
            | IPerpsAccountDisplayCacheEntry
            | undefined;
          if (
            !local ||
            typeof persistedEntry?.accountAddress !== 'string' ||
            persistedEntry.accountAddress.trim().toLowerCase() !== key
          ) {
            return;
          }
          const record = { ...local };
          const recordKey = mapRecordKey(prefix, key);
          for (const section of ACCOUNT_DISPLAY_SECTIONS) {
            if (
              local[section] === undefined &&
              !wasRemoved(store, recordKey, section)
            ) {
              Object.assign(record, { [section]: persistedEntry[section] });
            }
          }
          merged[key] = record;
        });
      }
      getMapKeysToEvict(Object.keys(merged), maxEntries, (key) => {
        const entry = merged[key] as Partial<Record<typeof timestamp, number>>;
        return entry?.[timestamp] ?? 0;
      }).forEach((key) => {
        delete merged[key];
      });
      restored[field] = merged;
    },
  );
  return restored as Partial<T>;
}

/**
 * Writes what changed between two split halves, by reference. Builders spread
 * the previous value, so an untouched group, map entry or snapshot keeps its
 * reference and costs nothing.
 */
export function persistPerpSplitDiff(
  stores: IPerpSplitStores,
  prev: object,
  next: object,
  {
    requireConfirmation = false,
    explicitRemoval,
    previousDesired,
    pendingRemovals = [],
    deferCompositeWrites = false,
  }: {
    requireConfirmation?: boolean;
    explicitRemoval?: IPerpSplitRemoval;
    previousDesired?: object;
    pendingRemovals?: readonly IPerpSplitRemoval[];
    deferCompositeWrites?: boolean;
  } = {},
): {
  writes: IPerpSplitWrite[];
  removals: IPerpSplitRemoval[];
  accepted: boolean;
  deferred: boolean;
} {
  const prevData = prev as IPerpData;
  const nextData = next as IPerpData;
  const desired = (previousDesired ?? prev) as IPerpData;
  const sameValue = requireConfirmation ? isEqual : Object.is;
  const names = ['meta', 'market', 'account'] as const;
  const planForStore = () => ({
    writes: new Map<string, unknown>(),
    removals: new Set<string>(),
    required: new Set<string>(),
    manifest: undefined as Set<string> | undefined,
  });
  const plans = {
    meta: planForStore(),
    market: planForStore(),
    account: planForStore(),
  };
  const needsWrite = (
    store: IPerpSplitStoreName,
    key: string,
    changed: boolean,
  ) => {
    if (!requireConfirmation) return changed;
    const plan = plans[store];
    plan.required.add(key);
    // Native can retain a record whose manifest write failed.
    return (
      changed || !(plan.manifest ??= new Set(stores[store].keys())).has(key)
    );
  };
  const remove = (store: IPerpSplitStoreName, key: string) => {
    // A legacy key outside the allowed alphabet could never exist in storage.
    if (isValidSnapshotCacheKey(key)) plans[store].removals.add(key);
  };
  const removals: IPerpSplitRemoval[] = [];
  let deferred = false;
  // A physical write would replace the unseen parts of this record. Keep
  // its new values and any explicit component deletions in the core fallback.
  const deferWrite = (
    store: IPerpSplitStoreName,
    key: string,
    components: readonly IPerpSplitComponent[],
    previous: IPerpData | undefined,
    nextValue: IPerpData,
  ) => {
    deferred = true;
    components.forEach((component) => {
      if (
        previous?.[component] !== undefined &&
        nextValue[component] === undefined
      ) {
        removals.push({ store, key, component });
      }
    });
  };

  Object.entries(META_GROUPS).forEach(([group, fields]) => {
    const changed = fields.some(
      (field) => !sameValue(prevData[field], nextData[field]),
    );
    if (!requireConfirmation && !changed) {
      return;
    }
    const record: IPerpData = {};
    fields.forEach((field) => {
      if (nextData[field] !== undefined) {
        record[field] = nextData[field];
      }
    });
    if (deferCompositeWrites && group === 'server-config') {
      if (
        changed ||
        SERVER_CONFIG_FIELDS.some(
          (field) => !sameValue(desired[field], record[field]),
        )
      ) {
        deferWrite('meta', group, SERVER_CONFIG_FIELDS, desired, record);
      }
    } else if (Object.keys(record).length > 0) {
      if (needsWrite('meta', group, changed)) {
        plans.meta.writes.set(group, record);
      }
    } else if (
      fields.some(
        (field) =>
          prevData[field] !== undefined || desired[field] !== undefined,
      )
    ) {
      remove('meta', group);
    }
  });

  MAP_FIELDS.forEach(({ field, store, prefix }) => {
    const prevMap = (prevData[field] ?? {}) as IPerpData;
    const nextMap = (nextData[field] ?? {}) as IPerpData;
    const desiredMap = (desired[field] ?? prevMap) as IPerpData;
    if (!requireConfirmation && prevMap === nextMap && desiredMap === nextMap) {
      return;
    }
    Object.entries(nextMap).forEach(([key, value]) => {
      const changed = !sameValue(prevMap[key], value);
      if (value === undefined || (!requireConfirmation && !changed)) return;
      const recordKey = mapRecordKey(prefix, key);
      if (deferCompositeWrites && prefix === ACCOUNT_DISPLAY_PREFIX) {
        if (changed || !sameValue(desiredMap[key], value)) {
          deferWrite(
            store,
            recordKey,
            ACCOUNT_DISPLAY_SECTIONS,
            desiredMap[key] as IPerpData | undefined,
            value as IPerpData,
          );
        }
      } else if (needsWrite(store, recordKey, changed)) {
        plans[store].writes.set(recordKey, {
          k: key,
          v: value,
        } satisfies IMapEntryRecord);
      }
    });
    const previousKeys = previousDesired
      ? new Set([...Object.keys(prevMap), ...Object.keys(desiredMap)])
      : Object.keys(prevMap);
    previousKeys.forEach((key) => {
      if (
        nextMap[key] === undefined &&
        (prevMap[key] !== undefined || desiredMap[key] !== undefined)
      ) {
        remove(store, mapRecordKey(prefix, key));
      }
    });
  });

  SINGLE_FIELDS.forEach(({ field, store, key }) => {
    if (nextData[field] === undefined) {
      if (prevData[field] !== undefined || desired[field] !== undefined) {
        remove(store, key);
      }
    } else if (
      needsWrite(store, key, !sameValue(prevData[field], nextData[field]))
    ) {
      plans[store].writes.set(key, nextData[field]);
    }
  });

  const requestedRemovals = explicitRemoval
    ? [...pendingRemovals, explicitRemoval]
    : pendingRemovals;
  for (const entry of requestedRemovals) {
    const { store, key, prefix, component } = entry;
    if (!prefix && !component && !plans[store].required.has(key))
      remove(store, key);
  }
  const writes: IPerpSplitWrite[] = [];
  let accepted = true;
  for (const store of names) {
    const cache = stores[store];
    const plan = plans[store];
    if (plan.writes.size) {
      const entries = [...plan.writes];
      if (requireConfirmation) {
        accepted = cache.trySetMany(entries) && accepted;
      } else {
        cache.setMany(entries);
      }
      entries.forEach(([key, value]) => writes.push({ store, key, value }));
    }
    for (const key of plan.removals) {
      accepted = cache.tryRemove(key) && accepted;
      removals.push({ store, key });
    }
    if (requireConfirmation && accepted && plan.required.size) {
      const keys = new Set(cache.keys());
      accepted = [...plan.required].every((key) => keys.has(key));
    }
  }
  return { writes, removals, accepted, deferred };
}

export function clearPerpSplitStores(stores: IPerpSplitStores) {
  return [
    stores.meta.tryClear(),
    stores.market.tryClear(),
    stores.account.tryClear(),
  ].every(Boolean);
}
