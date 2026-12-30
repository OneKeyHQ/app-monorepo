import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

export const DEFAULT_MAP_STORE_MAX_VALUE_BYTES = 64 * 1024;

export const KNOWN_MAP_STORE_NAMESPACES = [
  'earn-cache',
  'earn-extra',
  'pq-demo-settings',
  'pq-sepolia',
  'trading-view-native-layouts',
  'transfer-recipients-cache',
] as const;

export type IKnownMapStoreNamespace =
  (typeof KNOWN_MAP_STORE_NAMESPACES)[number];

export interface IMapStoreOptions {
  /**
   * Lowercase, hyphen/underscore-safe namespace for the isolated store.
   * Must be registered in `KNOWN_MAP_STORE_NAMESPACES` so cold-start App Reset
   * can erase it even before the store is lazily opened.
   * - Native: opens lazy MMKV instance `onekey-map-<namespace>`
   * - Desktop / Web / Extension: opens IndexedDB `onekey-map-<namespace>-v1`
   */
  namespace: IKnownMapStoreNamespace;
  /**
   * Hard per-value serialized byte limit (default 64 KiB) to prevent abusing
   * `mapStore` as a bulk table/cache store. Use `tableStore` for row/list data
   * or `SnapshotCache` for bounded rebuildable caches.
   */
  maxValueBytes?: number;
}

/**
 * Isomorphic durable small-KV / Map store for `kit-bg`:
 * - Non-evicting (unlike `SnapshotCache`, entries are durable user state/config).
 * - Strictly isolated per feature namespace (never writes to frozen shared
 *   `onekey-app-storage-v1` or `onekey-jotai-states`).
 * - Bounded per-value size so large/growing collections must use `tableStore`.
 */
export interface IMapStore<TValue> {
  get(key: string): Promise<TValue | undefined>;
  set(key: string, value: TValue): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  entries(): Promise<Array<[string, TValue]>>;
  clear(): Promise<void>;
}

const VALID_MAP_NAMESPACE = /^[a-z0-9][a-z0-9_-]*$/;

export function assertValidMapNamespace(namespace: string): string {
  if (!VALID_MAP_NAMESPACE.test(namespace)) {
    throw new OneKeyLocalError(`Invalid mapStore namespace: ${namespace}`);
  }
  return namespace;
}

export function serializeMapStoreValue(
  value: unknown,
  maxValueBytes: number,
  namespace: string,
  key: string,
): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new OneKeyLocalError(
      `mapStore("${namespace}") cannot serialize undefined value for key "${key}"`,
    );
  }
  const byteLength = new TextEncoder().encode(serialized).byteLength;
  if (byteLength > maxValueBytes) {
    throw new OneKeyLocalError(
      `mapStore("${namespace}") value for key "${key}" exceeds ${maxValueBytes} bytes (${byteLength} bytes). Use tableStore for row/list data or SnapshotCache for large rebuildable caches.`,
    );
  }
  return serialized;
}
