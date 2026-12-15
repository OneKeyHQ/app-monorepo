import { createDisplaySnapshotStorageSyncCore } from '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/createDisplaySnapshotStorageCore';
import { createSnapshotCacheSync } from '@onekeyhq/shared/src/storage/SnapshotCache';

import { PERP_SPLIT_STORE_CONFIGS } from './perpSplitStoreConfig';

import type { IPerpSplitStores } from './perpSplitStorage';

// In-memory stand-ins for the three native namespaces, over the real
// manifest/retention logic.
export function createFakePerpSplitStores() {
  const records = {
    meta: new Map<string, string>(),
    market: new Map<string, string>(),
    account: new Map<string, string>(),
  };
  const commits = { meta: 0, market: 0, account: 0 };
  const makeStore = (name: keyof typeof records) => {
    const map = records[name];
    const config = PERP_SPLIT_STORE_CONFIGS[name];
    const storage = createDisplaySnapshotStorageSyncCore(
      {
        namespace: config.namespace,
        maxRecordBytes: config.maxRecordBytes ?? 256 * 1024,
        maxReadBatchSize: 32,
      },
      () => ({
        read: (key) => map.get(key),
        readMany: (keys) => {
          const result = new Map<string, string>();
          keys.forEach((key) => {
            const value = map.get(key);
            if (value !== undefined) result.set(key, value);
          });
          return result;
        },
        commit: (input) => {
          commits[name] += 1;
          input.entries.forEach(({ key, value }) => map.set(key, value));
          map.set(input.commitMarker.key, input.commitMarker.value);
          input.removeKeys?.forEach((key) => map.delete(key));
        },
        remove: (keys) => keys.forEach((key) => map.delete(key)),
        clearNamespace: () => map.clear(),
        compact: () => undefined,
      }),
    );
    return createSnapshotCacheSync<unknown>({
      storage,
      retention: config,
    });
  };
  const stores: IPerpSplitStores = {
    meta: makeStore('meta'),
    market: makeStore('market'),
    account: makeStore('account'),
  };
  return { stores, records, commits };
}
