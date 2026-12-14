import { createMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { createDisplaySnapshotStorageSyncCore } from './createDisplaySnapshotStorageCore';

import type {
  IDisplaySnapshotStorageConfig,
  IDisplaySnapshotStorageSync,
} from './types';

export function createDisplaySnapshotStorage(
  config: IDisplaySnapshotStorageConfig,
): IDisplaySnapshotStorageSync {
  return createDisplaySnapshotStorageSyncCore(config, () => {
    const storage = createMMKV({
      id: `onekey-display-snapshot-${config.namespace}`,
    });
    const removeKeys = (keys: readonly string[]) => {
      let removed = true;
      for (const key of keys) {
        if (!storage.remove(key) && storage.contains(key)) {
          removed = false;
        }
      }
      return removed;
    };
    return {
      read(key) {
        return storage.getString(key);
      },
      readMany(keys) {
        const result = new Map<string, string>();
        keys.forEach((key) => {
          const value = storage.getString(key);
          if (value !== undefined) {
            result.set(key, value);
          }
        });
        return result;
      },
      commit(input) {
        if (resetUtils.isSnapshotWriteSuspended()) return false;
        if (input.expectedCommitMarker) {
          const current = storage.getString(input.expectedCommitMarker.key);
          if (current !== input.expectedCommitMarker.value) {
            throw new OneKeyLocalError(
              'Display snapshot commit marker changed before commit',
            );
          }
        }
        // MMKV has no multi-key transaction, so the order decides what a
        // process kill leaves behind.
        //
        // Removals go first. `get()` reads a record by key and does not
        // consult the manifest, so a record that outlives the manifest entry
        // deleting it is still served — a wallet the user removed paints
        // again on the next launch. Removing first inverts that: the kill
        // leaves a manifest still listing a record that is already gone,
        // which reads as a miss.
        if (input.removeKeys && !removeKeys(input.removeKeys)) return false;
        input.entries.forEach(({ key, value }) => storage.set(key, value));
        // The marker stays last so readers never discover an incomplete
        // generation after a process kill.
        storage.set(input.commitMarker.key, input.commitMarker.value);
      },
      remove: removeKeys,
      clearNamespace() {
        storage.clearAll();
      },
      compact() {
        // Removing MMKV keys does not shrink its mmap file. Call trim only from
        // an explicit lifecycle/idle boundary so compaction cannot block normal
        // snapshot reads and writes on the UI runtime.
        storage.trim();
      },
    };
  });
}
