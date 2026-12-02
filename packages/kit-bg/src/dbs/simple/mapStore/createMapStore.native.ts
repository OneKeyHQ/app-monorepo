import { createMMKV } from 'react-native-mmkv';

import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  DEFAULT_MAP_STORE_MAX_VALUE_BYTES,
  KNOWN_MAP_STORE_NAMESPACES,
  assertValidMapNamespace,
  serializeMapStoreValue,
} from './types';

import type { IMapStore, IMapStoreOptions } from './types';

type IMmkvInstance = ReturnType<typeof createMMKV>;
const registeredNativeMapNamespaces = new Set<string>();

/**
 * Native (`iOS` / `Android`) durable small-KV store backed by a dedicated,
 * lazily opened MMKV instance (`onekey-map-<namespace>`).
 *
 * Trade-offs:
 * - Keeps durable small settings/maps completely isolated from the frozen
 *   shared `onekey-app-storage-v1` and `onekey-jotai-states` instances.
 * - Opens lazily on first read/write (zero startup cost).
 * - Enforces a per-value byte cap (default 64 KiB) so growing lists/tables
 *   cannot silently turn an MMKV instance into a DB.
 */
export function createMapStore<TValue>(
  options: IMapStoreOptions,
): IMapStore<TValue> {
  const namespace = assertValidMapNamespace(options.namespace);
  const maxValueBytes =
    options.maxValueBytes ?? DEFAULT_MAP_STORE_MAX_VALUE_BYTES;
  const mmkvId = `onekey-map-${namespace}`;
  registeredNativeMapNamespaces.add(namespace);

  let instance: IMmkvInstance | undefined;

  function getMmkv(): IMmkvInstance {
    instance ??= createMMKV({ id: mmkvId });
    return instance;
  }

  async function runWithPersistence<T>(
    operation: (mmkv: IMmkvInstance) => T,
    onBlocked: () => T,
  ): Promise<T> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: async () => operation(getMmkv()),
      onBlocked,
    });
  }

  return {
    async get(key: string): Promise<TValue | undefined> {
      return runWithPersistence(
        (mmkv) => {
          const raw = mmkv.getString(key);
          if (raw === undefined) {
            return undefined;
          }
          try {
            return JSON.parse(raw) as TValue;
          } catch {
            return undefined;
          }
        },
        () => undefined,
      );
    },

    async set(key: string, value: TValue): Promise<void> {
      if (resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
      const serialized = serializeMapStoreValue(
        value,
        maxValueBytes,
        namespace,
        key,
      );
      await runWithPersistence(
        (mmkv) => {
          if (resetUtils.isSnapshotWriteSuspended()) {
            return;
          }
          if (mmkv.getString(key) === serialized) {
            return;
          }
          mmkv.set(key, serialized);
        },
        () => undefined,
      );
    },

    async delete(key: string): Promise<void> {
      await runWithPersistence(
        (mmkv) => {
          if (mmkv.getString(key) === undefined) {
            return;
          }
          mmkv.remove(key);
        },
        () => undefined,
      );
    },

    async keys(): Promise<string[]> {
      return runWithPersistence(
        (mmkv) => mmkv.getAllKeys(),
        () => [],
      );
    },

    async entries(): Promise<Array<[string, TValue]>> {
      return runWithPersistence(
        (mmkv) => {
          const result: Array<[string, TValue]> = [];
          for (const key of mmkv.getAllKeys()) {
            const raw = mmkv.getString(key);
            if (raw !== undefined) {
              try {
                result.push([key, JSON.parse(raw) as TValue]);
              } catch {
                // Skip unreadable entry.
              }
            }
          }
          return result;
        },
        () => [],
      );
    },

    async clear(): Promise<void> {
      await runWithPersistence(
        (mmkv) => {
          mmkv.clearAll();
        },
        () => undefined,
      );
    },
  };
}

export async function clearAllMapStoresForAppReset(): Promise<void> {
  const namespaces = new Set<string>([
    ...KNOWN_MAP_STORE_NAMESPACES,
    ...registeredNativeMapNamespaces,
  ]);
  for (const namespace of namespaces) {
    const mmkv = createMMKV({ id: `onekey-map-${namespace}` });
    mmkv.clearAll();
  }
}
