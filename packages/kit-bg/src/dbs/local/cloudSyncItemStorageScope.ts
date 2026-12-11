import { getCloudSyncStorageEnvironmentForRuntime } from '../../states/jotai/jotaiStorageConsts';

type ICloudSyncStorageEnv = ReturnType<
  typeof getCloudSyncStorageEnvironmentForRuntime
>;

export const TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX = 'test::';

export function isTestCloudSyncItemStorageId(id: string): boolean {
  return id.startsWith(TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX);
}

export function isCloudSyncItemIdInScope(
  id: string,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): boolean {
  if (env === 'test') {
    return isTestCloudSyncItemStorageId(id);
  }
  return !isTestCloudSyncItemStorageId(id);
}

export function toScopedCloudSyncItemId(
  id: string,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): string {
  if (env !== 'test' || !id) {
    return id;
  }
  return isTestCloudSyncItemStorageId(id)
    ? id
    : `${TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX}${id}`;
}

export function fromScopedCloudSyncItemId(
  id: string,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): string {
  if (env !== 'test' || !isTestCloudSyncItemStorageId(id)) {
    return id;
  }
  return id.slice(TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX.length);
}

export function unwrapCloudSyncRecordId<TRecord>(
  record: TRecord,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): TRecord {
  if (env !== 'test' || !record || typeof record !== 'object') {
    return record;
  }
  const typed = record as TRecord & { id?: unknown };
  if (typeof typed.id === 'string' && isTestCloudSyncItemStorageId(typed.id)) {
    return {
      ...typed,
      id: fromScopedCloudSyncItemId(typed.id, env),
    };
  }
  return record;
}

export function wrapCloudSyncRecordIdForWrite<TRecord>(
  record: TRecord,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): TRecord {
  if (env !== 'test' || !record || typeof record !== 'object') {
    return record;
  }
  const typed = record as TRecord & { id?: unknown };
  if (typeof typed.id === 'string' && typed.id) {
    typed.id = toScopedCloudSyncItemId(typed.id, env);
  }
  return record;
}

function isPlainObjectRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Exposes the logical (unprefixed) `id` to `txUpdateRecords` updaters in the
 * `test` storage scope while keeping the persisted primary key scoped under
 * `test::` for both IndexedDB plain objects and Realm managed objects.
 */
export async function runScopedCloudSyncRecordUpdater<TRecord>(
  record: TRecord,
  updater: (record: TRecord) => TRecord | Promise<TRecord>,
  env: ICloudSyncStorageEnv = getCloudSyncStorageEnvironmentForRuntime(),
): Promise<TRecord> {
  if (env !== 'test' || !record || typeof record !== 'object') {
    return updater(record);
  }

  if (isPlainObjectRecord(record)) {
    const plainRecord = record as Record<string, unknown>;
    const rawId = typeof plainRecord.id === 'string' ? plainRecord.id : '';
    const scopedId = rawId ? toScopedCloudSyncItemId(rawId, env) : rawId;
    if (rawId) {
      plainRecord.id = fromScopedCloudSyncItemId(rawId, env);
    }
    const updated = await updater(record);
    if (updated && typeof updated === 'object') {
      const updatedRecord = updated as TRecord & { id?: unknown };
      if (typeof updatedRecord.id === 'string' && updatedRecord.id) {
        updatedRecord.id = toScopedCloudSyncItemId(updatedRecord.id, env);
      } else if (scopedId) {
        updatedRecord.id = scopedId;
      }
    }
    return updated;
  }

  // Realm managed objects have read-only primary keys and must return the
  // original Realm.Object instance rather than a cloned copy.
  const proxy = new Proxy(record as object, {
    get(target, prop) {
      if (prop === 'id') {
        const rawId = Reflect.get(target, 'id', target) as unknown;
        return typeof rawId === 'string'
          ? fromScopedCloudSyncItemId(rawId, env)
          : rawId;
      }
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value === 'function') {
        const bound = (value as (...args: unknown[]) => unknown).bind(
          target,
        ) as unknown;
        return bound;
      }
      return value;
    },
    set(target, prop, value) {
      if (prop === 'id') {
        return true;
      }
      return Reflect.set(target, prop, value, target);
    },
  }) as TRecord;

  const updated = await updater(proxy);
  return updated === proxy ? record : updated;
}
