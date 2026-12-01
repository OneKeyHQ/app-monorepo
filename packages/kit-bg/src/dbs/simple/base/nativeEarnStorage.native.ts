import { Mutex } from 'async-mutex';
import { createMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { syncNativeStorageMMKV } from '@onekeyhq/shared/src/storage/nativeStorageMigrationModule';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';

import type { ISimpleDbStorage } from './SimpleDbEntityBase';

const EARN_STORAGE_ID = 'onekey-earn-storage-v1';
const EARN_STORAGE_KEYS = new Set(
  ['earnData', 'earnExtraData', 'earnOrders', 'earnFunding'].map(
    getSimpleDbEntityKey,
  ),
);

const mutex = new Mutex();
let storage: ReturnType<typeof createMMKV> | undefined;

function getStorage() {
  if (!platformEnv.isNativeBackgroundThread) {
    throw new OneKeyLocalError('Earn storage requires Native background');
  }
  storage ??= createMMKV({ id: EARN_STORAGE_ID });
  return storage;
}

function readString(store: ReturnType<typeof getStorage>, key: string) {
  const value = store.getString(key);
  if (value === undefined && store.contains(key)) {
    throw new OneKeyLocalError('Earn storage value is unreadable');
  }
  return value;
}

async function prepareKey(store: ReturnType<typeof getStorage>, key: string) {
  const checkpoint = `migration:${key}`;
  let phase = readString(store, checkpoint);
  if (phase === 'complete') return;

  const source = await appStorage.getItem(key);
  resetUtils.checkNotInResetting();
  const staged = readString(store, key);
  if (phase === undefined) {
    if (staged !== undefined && staged !== source) {
      throw new OneKeyLocalError('Earn storage migration data mismatch');
    }
    phase = source === null ? 'empty' : 'copied';
    store.set(checkpoint, phase);
  }
  if (phase === 'copied' && staged === undefined && source !== null) {
    store.set(key, source);
  }
  const copied = readString(store, key);
  if (
    store.getString(checkpoint) !== phase ||
    (phase === 'copied' &&
      (copied === undefined || (source !== null && copied !== source))) ||
    (phase === 'empty' && (copied !== undefined || source !== null)) ||
    (phase !== 'empty' && phase !== 'copied')
  ) {
    throw new OneKeyLocalError('Earn storage migration data mismatch');
  }

  // Re-flush the copy even when resuming a checkpoint from an interrupted run.
  // AppStorage owns the durable removal of its old key.
  await syncNativeStorageMMKV(EARN_STORAGE_ID);
  resetUtils.checkNotInResetting();
  if (source !== null) {
    await appStorage.removeItem(key);
    if ((await appStorage.getItem(key)) !== null) {
      throw new OneKeyLocalError('Old Earn storage key is still present');
    }
  }
  resetUtils.checkNotInResetting();
  store.set(checkpoint, 'complete');
  try {
    await syncNativeStorageMMKV(EARN_STORAGE_ID);
    if (store.getString(checkpoint) !== 'complete') {
      throw new OneKeyLocalError('Earn storage migration checkpoint missing');
    }
  } catch (error) {
    store.set(checkpoint, phase);
    throw error;
  }
}

async function withEarnStorage<T>(
  key: string,
  onBlocked: () => T,
  operation: (store: ReturnType<typeof getStorage>) => T | Promise<T>,
) {
  if (!EARN_STORAGE_KEYS.has(key)) {
    throw new OneKeyLocalError('Invalid Earn storage key');
  }
  const { persistence } = await travelModeManager.getRuntimeEnvironment();
  return persistence.run({
    onBlocked,
    operation: () =>
      mutex.runExclusive(async () => {
        resetUtils.checkNotInResetting();
        const store = getStorage();
        await prepareKey(store, key);
        resetUtils.checkNotInResetting();
        return operation(store);
      }),
  });
}

const nativeEarnStorage: ISimpleDbStorage = {
  async getItem(key) {
    return withEarnStorage(
      key,
      () => null,
      (store) => readString(store, key) ?? null,
    );
  },
  async setItem(key, value) {
    await withEarnStorage(
      key,
      () => undefined,
      async (store) => {
        store.set(key, value);
        await syncNativeStorageMMKV(EARN_STORAGE_ID);
        if (store.getString(key) !== value) {
          throw new OneKeyLocalError('Earn storage write verification failed');
        }
      },
    );
  },
  async removeItem(key) {
    await withEarnStorage(
      key,
      () => undefined,
      async (store) => {
        store.remove(key);
        await syncNativeStorageMMKV(EARN_STORAGE_ID);
        if (store.contains(key)) {
          throw new OneKeyLocalError(
            'Earn storage removal verification failed',
          );
        }
      },
    );
  },
};

export function getNativeEarnStorage(): ISimpleDbStorage | undefined {
  // Standalone Native hosts retain their current SimpleDB backend. The native
  // durability Bridge is owned by bg and is unavailable on those hosts.
  return platformEnv.enableNativeBackgroundThread
    ? nativeEarnStorage
    : undefined;
}

export async function resetNativeEarnStorageForAppReset() {
  if (!platformEnv.enableNativeBackgroundThread) return;
  if (!resetUtils.getIsResetting()) {
    throw new OneKeyLocalError('Earn storage reset requires App Reset');
  }
  await mutex.runExclusive(async () => {
    const store = getStorage();
    store.clearAll();
    await syncNativeStorageMMKV(EARN_STORAGE_ID);
    if (store.getAllKeys().length) {
      throw new OneKeyLocalError('Earn storage reset verification failed');
    }
  });
}
