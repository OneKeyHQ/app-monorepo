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
/** Metadata shares records by refresh source. Universe fields update together. */
const META_GROUPS = {
  universe: [
    'tradingUniverse',
    'marginTablesMap',
    'tradingUniverses',
    'tradingUniversesUpdatedAt',
    'marginTablesMapList',
  ],
  'spot-meta': ['spotTokens', 'spotUniverses'],
  'server-config': SERVER_CONFIG_FIELDS,
} as const;

type IPerpSplitComponent =
  | (typeof META_GROUPS)[keyof typeof META_GROUPS][number]
  | (typeof ACCOUNT_DISPLAY_SECTIONS)[number];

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

function trimPerpSnapshotMap(
  map: IPerpData,
  maxEntries: number,
  timestamp: 'updatedAt' | 'fetchedAt',
  onEvict: (key: string) => void,
) {
  getMapKeysToEvict(Object.keys(map), maxEntries, (key) => {
    const entry = map[key] as Partial<Record<typeof timestamp, number>>;
    return entry?.[timestamp] ?? 0;
  }).forEach((key) => {
    onEvict(key);
    delete map[key];
  });
}

export function limitPerpMarketSnapshots<T extends object>(
  split: Partial<T>,
  evictions: Set<string>,
) {
  const data = split as IPerpData;
  for (const { field, store, prefix, maxEntries } of MAP_FIELDS) {
    const map = data[field] as IPerpData | undefined;
    if (store === 'market' && map && Object.keys(map).length > maxEntries) {
      const limited = { ...map };
      trimPerpSnapshotMap(limited, maxEntries, 'updatedAt', (key) => {
        evictions.add(mapRecordKey(prefix, key));
      });
      data[field] = limited;
    }
  }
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

type IUnconfirmedWrites = Partial<
  Record<IPerpSplitStoreName, ReadonlySet<string>>
>;

export function selectUnconfirmedPerpLegacyData<T extends object>(
  legacy: Partial<T>,
  next: Partial<T>,
  unconfirmed: IUnconfirmedWrites,
  unconfirmedMarketEvictions: ReadonlySet<string>,
): Partial<T> {
  const original = legacy as IPerpData;
  const desired = next as IPerpData;
  const retained: IPerpData = {};
  const keepField = (field: string) => {
    if (original[field] !== undefined && desired[field] !== undefined) {
      retained[field] = original[field];
    }
  };
  for (const [group, fields] of Object.entries(META_GROUPS)) {
    if (unconfirmed.meta?.has(group)) fields.forEach(keepField);
  }
  for (const { store, key, field } of SINGLE_FIELDS) {
    if (unconfirmed[store]?.has(key)) keepField(field);
  }
  MAP_FIELDS.forEach(({ field, store, prefix }) => {
    const pending = unconfirmed[store];
    if (!original[field]) return;
    const desiredMap = desired[field] as IPerpData | undefined;
    const entries = Object.entries(original[field] as IPerpData).filter(
      ([key]) => {
        const recordKey = mapRecordKey(prefix, key);
        return (
          (pending?.has(recordKey) && desiredMap?.[key] !== undefined) ||
          (store === 'market' && unconfirmedMarketEvictions.has(recordKey))
        );
      },
    );
    if (entries.length) {
      retained[field] = Object.fromEntries(
        prefix === ACCOUNT_DISPLAY_PREFIX
          ? entries.map(([key, value]) => {
              // A section removed from a composite must stay absent on restart.
              const record = { ...(value as IPerpData) };
              const nextRecord = desiredMap?.[key] as IPerpData;
              for (const section of ACCOUNT_DISPLAY_SECTIONS) {
                if (nextRecord[section] === undefined) delete record[section];
              }
              return [key, record];
            })
          : entries,
      );
    }
  });
  return retained as Partial<T>;
}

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
  fallback: IPerpSplitFallback = { complete: false, removals: [] },
  marketEvictions?: Set<string>,
): Partial<T> {
  if (fallback.complete) {
    if (marketEvictions) {
      const data = { ...legacy };
      limitPerpMarketSnapshots(data, marketEvictions);
      return data;
    }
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
    ({
      field,
      store,
      prefix,
      maxEntries,
      timestamp = 'updatedAt' as const,
    }) => {
      if (restored[field] === undefined) {
        return;
      }
      const map: IPerpData = {
        ...(persistedData[field] as IPerpData | undefined),
      };
      if (fallback.removals.length > 0) {
        for (const key of Object.keys(map)) {
          const recordKey = mapRecordKey(prefix, key);
          if (wasRemoved(store, recordKey)) {
            delete map[key];
          } else if (prefix === ACCOUNT_DISPLAY_PREFIX) {
            const deleted = ACCOUNT_DISPLAY_SECTIONS.filter((section) =>
              wasRemoved(store, recordKey, section),
            );
            if (deleted.length) {
              const record = { ...(map[key] as IPerpData) };
              deleted.forEach((section) => delete record[section]);
              map[key] = record;
            }
          }
        }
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
      trimPerpSnapshotMap(merged, maxEntries, timestamp, (key) => {
        if (store === 'market') marketEvictions?.add(mapRecordKey(prefix, key));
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
    retryUnconfirmed = false,
    explicitRemoval,
    previousDesired,
    pendingRemovals = [],
    deferCompositeWrites = false,
    allowPartialWrites = false,
    marketEvictions,
  }: {
    requireConfirmation?: boolean;
    retryUnconfirmed?: boolean;
    explicitRemoval?: IPerpSplitRemoval;
    previousDesired?: object;
    pendingRemovals?: readonly IPerpSplitRemoval[];
    deferCompositeWrites?: boolean;
    allowPartialWrites?: boolean;
    marketEvictions?: ReadonlySet<string>;
  } = {},
) {
  const prevData = prev as IPerpData;
  const nextData = next as IPerpData;
  const desired = (previousDesired ?? prev) as IPerpData;
  const confirmManifest = requireConfirmation || retryUnconfirmed;
  const sameValue = confirmManifest ? isEqual : Object.is;
  const names = ['meta', 'market', 'account'] as const;
  const planForStore = () => ({
    writes: new Map<string, unknown>(),
    removals: new Set<string>(),
    componentRemovals: new Map<string, IPerpSplitRemoval[]>(),
    required: new Set<string>(),
    manifest: undefined as Set<string> | undefined,
  });
  const plans = {
    meta: planForStore(),
    market: planForStore(),
    account: planForStore(),
  };
  const marketCapacityRemovals = new Set(marketEvictions);
  const needsWrite = (
    store: IPerpSplitStoreName,
    key: string,
    changed: boolean,
  ) => {
    if (!confirmManifest) return changed;
    if (!requireConfirmation && !isValidSnapshotCacheKey(key)) return false;
    const plan = plans[store];
    plan.required.add(key);
    // Native can retain a record whose manifest write failed.
    return (
      changed ||
      !(plan.manifest ??= new Set(stores[store].keys())).has(key) ||
      // Replacing a deleted record requires a commit even if the value matches.
      pendingRemovals.some(
        (entry) => !entry.prefix && entry.store === store && entry.key === key,
      )
    );
  };
  const remove = (store: IPerpSplitStoreName, key: string) => {
    // A legacy key outside the allowed alphabet could never exist in storage.
    if (isValidSnapshotCacheKey(key)) plans[store].removals.add(key);
  };
  const removals: IPerpSplitRemoval[] = [];
  let deferred = false;
  const recordComponentRemovals = (
    store: IPerpSplitStoreName,
    key: string,
    components: readonly IPerpSplitComponent[],
    previous: IPerpData | undefined,
    nextValue: IPerpData,
    target: IPerpSplitRemoval[] = [],
  ) => {
    for (const component of components) {
      if (
        previous?.[component] !== undefined &&
        nextValue[component] === undefined
      ) {
        target.push({ store, key, component });
      }
    }
    return target;
  };

  Object.entries(META_GROUPS).forEach(([group, fields]) => {
    const changed = fields.some(
      (field) => !sameValue(prevData[field], nextData[field]),
    );
    if (!confirmManifest && !changed) {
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
        deferred = true;
        recordComponentRemovals(
          'meta',
          group,
          fields,
          desired,
          record,
          removals,
        );
      }
    } else if (Object.keys(record).length > 0) {
      if (needsWrite('meta', group, changed)) {
        plans.meta.writes.set(group, record);
        plans.meta.componentRemovals.set(
          group,
          recordComponentRemovals('meta', group, fields, prevData, record),
        );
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
    if (!confirmManifest && prevMap === nextMap && desiredMap === nextMap) {
      return;
    }
    Object.entries(nextMap).forEach(([key, value]) => {
      const changed = !sameValue(prevMap[key], value);
      const checkingEvictions =
        store === 'market' && marketCapacityRemovals.size > 0;
      if (
        value === undefined ||
        (!confirmManifest && !changed && !checkingEvictions)
      ) {
        return;
      }
      const recordKey = mapRecordKey(prefix, key);
      if (checkingEvictions) marketCapacityRemovals.delete(recordKey);
      if (!confirmManifest && !changed) return;
      if (deferCompositeWrites && prefix === ACCOUNT_DISPLAY_PREFIX) {
        if (changed || !sameValue(desiredMap[key], value)) {
          deferred = true;
          recordComponentRemovals(
            store,
            recordKey,
            ACCOUNT_DISPLAY_SECTIONS,
            desiredMap[key] as IPerpData | undefined,
            value as IPerpData,
            removals,
          );
        }
      } else if (needsWrite(store, recordKey, changed)) {
        plans[store].writes.set(recordKey, {
          k: key,
          v: value,
        } satisfies IMapEntryRecord);
        if (prefix === ACCOUNT_DISPLAY_PREFIX) {
          plans[store].componentRemovals.set(
            recordKey,
            recordComponentRemovals(
              store,
              recordKey,
              ACCOUNT_DISPLAY_SECTIONS,
              prevMap[key] as IPerpData | undefined,
              value as IPerpData,
            ),
          );
        }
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
    const plan = plans[store];
    if (store === 'market') marketCapacityRemovals.delete(key);
    if (prefix) {
      (plan.manifest ??= new Set(stores[store].keys())).forEach((recordKey) => {
        if (
          recordKey.startsWith(key) &&
          !plan.required.has(recordKey) &&
          !plan.writes.has(recordKey)
        ) {
          if (store === 'market') marketCapacityRemovals.delete(recordKey);
          remove(store, recordKey);
        }
      });
    } else if (!component && !plan.required.has(key) && !plan.writes.has(key)) {
      remove(store, key);
    }
  }
  const writes: IPerpSplitWrite[] = [];
  const committedComponentRemovals: IPerpSplitRemoval[] = [];
  const failedRemovals: IPerpSplitRemoval[] = [];
  const unconfirmedMarketEvictions = new Set<string>();
  const unconfirmedWrites: IUnconfirmedWrites = {};
  const failures = new Set<
    'splitWriteRejected' | 'splitRemovalRejected' | 'splitManifestUnconfirmed'
  >();
  for (const store of names) {
    const cache = stores[store];
    const plan = plans[store];
    const unconfirmed = new Set<string>();
    const markUnconfirmed = (key: string) => {
      unconfirmed.add(key);
      const components = plan.componentRemovals.get(key);
      if (components) failedRemovals.push(...components);
    };
    if (plan.writes.size) {
      // Routine cache writes may evict entries. During migration every
      // intended record must be listed before the legacy copy is discarded.
      const entries = [...plan.writes].filter(
        ([key]) => confirmManifest || isValidSnapshotCacheKey(key),
      );
      const accepted = cache.trySetMany(entries, {
        allowEviction: !confirmManifest,
      });
      if (!accepted) {
        for (const entry of entries) {
          if (
            !allowPartialWrites ||
            entries.length === 1 ||
            !cache.trySetMany([entry])
          ) {
            failures.add('splitWriteRejected');
            markUnconfirmed(entry[0]);
          }
        }
      }
      entries.forEach(([key, value]) => writes.push({ store, key, value }));
    }
    for (const key of plan.removals) {
      if (store !== 'market' || !marketCapacityRemovals.has(key)) {
        const entry = { store, key };
        if (!cache.tryRemove(key)) {
          failures.add('splitRemovalRejected');
          failedRemovals.push(entry);
        }
        removals.push(entry);
      }
    }
    if (confirmManifest && plan.required.size) {
      const keys = new Set(cache.keys());
      for (const key of plan.required) {
        if (!unconfirmed.has(key) && !keys.has(key)) {
          failures.add('splitManifestUnconfirmed');
          markUnconfirmed(key);
        }
      }
    }
    if (store === 'market') {
      // Keep the old quotes available on restart until their replacements
      // are listed. Capacity can be recalculated, so it needs no core tombstone.
      for (const key of marketCapacityRemovals) {
        if (isValidSnapshotCacheKey(key)) {
          if (unconfirmed.size > 0) {
            unconfirmedMarketEvictions.add(key);
          } else if (!cache.tryRemove(key)) {
            failures.add('splitRemovalRejected');
            unconfirmedMarketEvictions.add(key);
          }
          removals.push({ store, key });
        }
      }
    }
    if (unconfirmed.size) unconfirmedWrites[store] = unconfirmed;
    plan.componentRemovals.forEach((components, key) => {
      if (!unconfirmed.has(key)) committedComponentRemovals.push(...components);
    });
  }
  // A rejected replacement leaves the previous deletion in effect on restart.
  for (const entry of pendingRemovals) {
    for (const key of unconfirmedWrites[entry.store] ?? []) {
      if (entry.prefix ? key.startsWith(entry.key) : key === entry.key) {
        failedRemovals.push({
          store: entry.store,
          key,
          component: entry.component,
        });
      }
    }
  }
  return {
    writes,
    removals,
    accepted: failures.size === 0,
    deferred,
    failures,
    failedRemovals,
    committedComponentRemovals,
    unconfirmedWrites,
    unconfirmedMarketEvictions,
  };
}

export function clearPerpSplitStores(stores: IPerpSplitStores) {
  return [
    stores.meta.tryClear(),
    stores.market.tryClear(),
    stores.account.tryClear(),
  ].every(Boolean);
}
