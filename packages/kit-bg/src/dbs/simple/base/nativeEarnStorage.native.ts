import { Mutex } from 'async-mutex';
import { createMMKV, existsMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { callNativeStorage } from '@onekeyhq/shared/src/storage/nativeStorageBridge';
import { syncNativeStorageMMKV } from '@onekeyhq/shared/src/storage/nativeStorageMigrationModule';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';

import type { ISimpleDbStorage } from './SimpleDbEntityBase';

const PREVIEW_STORAGE_ID = 'onekey-earn-storage-v1';
const PREVIEW_RESTORED_KEY = 'simple_db_v5:earn_preview_storage_restored_v1';
const PREVIEW_RESTORED = 'restored';
const PREVIEW_RETIRED = 'retired';
const EARN_STORAGE_KEYS = new Set(
  ['earnData', 'earnExtraData', 'earnOrders', 'earnFunding'].map(
    getSimpleDbEntityKey,
  ),
);

const mutex = new Mutex();
let storageReady = false;
let previewStorage: ReturnType<typeof createMMKV> | undefined;

function assertNativeBackground() {
  if (!platformEnv.isNativeBackgroundThread) {
    throw new OneKeyLocalError('Earn storage requires Native background');
  }
}

function readAppStorage(key: string) {
  return callNativeStorage<string | null>({
    scope: 'asyncStorage',
    operation: 'getItem',
    key,
    strictString: true,
  });
}

function readPreviewString(store: ReturnType<typeof createMMKV>, key: string) {
  const value = store.getString(key);
  if (value === undefined && store.contains(key)) {
    throw new OneKeyLocalError('Earn preview storage value is unreadable');
  }
  return value;
}

function getPreviewStorage() {
  previewStorage ??= createMMKV({ id: PREVIEW_STORAGE_ID });
  return previewStorage;
}

async function clearPreviewStorage() {
  const store = getPreviewStorage();
  store.clearAll();
  await syncNativeStorageMMKV(PREVIEW_STORAGE_ID);
  if (store.getAllKeys().length) {
    throw new OneKeyLocalError('Earn preview storage cleanup failed');
  }
}

async function prepareStorage() {
  if (storageReady) return;
  // Released bundles continue to use the same AppStorage keys. Only preview
  // builds could have put them in a separate file.
  if (existsMMKV(PREVIEW_STORAGE_ID)) {
    const phase = await readAppStorage(PREVIEW_RESTORED_KEY);
    if (phase === PREVIEW_RETIRED) {
      storageReady = true;
      return;
    }
    if (phase !== null && phase !== PREVIEW_RESTORED) {
      throw new OneKeyLocalError('Earn preview storage checkpoint is invalid');
    }
    if (phase === null) {
      const source = getPreviewStorage();
      if (source.getAllKeys().length === 0) {
        storageReady = true;
        return;
      }
      const entries: [string, string][] = [
        [PREVIEW_RESTORED_KEY, PREVIEW_RESTORED],
      ];
      for (const key of EARN_STORAGE_KEYS) {
        const previewPhase = readPreviewString(source, `migration:${key}`);
        const value = readPreviewString(source, key);
        const current = await readAppStorage(key);
        if (
          (previewPhase === 'copied' &&
            value === undefined &&
            current === null) ||
          (value !== undefined &&
            previewPhase !== 'copied' &&
            previewPhase !== 'complete') ||
          (value !== undefined && current !== null && value !== current)
        ) {
          throw new OneKeyLocalError('Earn preview storage data mismatch');
        }
        if (value !== undefined && current === null) {
          entries.push([key, value]);
        }
      }

      // Keep the preview source until the AppStorage batch is durable.
      resetUtils.checkNotInResetting();
      await appStorage.multiSet(entries);
      const persisted = new Map(
        await appStorage.multiGet(entries.map(([key]) => key)),
      );
      if (entries.some(([key, value]) => persisted.get(key) !== value)) {
        throw new OneKeyLocalError(
          'Earn preview storage restore verification failed',
        );
      }
    }
    // An older bundle can clear AppStorage and its marker. Retire the
    // preview records first so the old reset cannot resurrect them later.
    resetUtils.checkNotInResetting();
    await clearPreviewStorage();
    resetUtils.checkNotInResetting();
    await appStorage.setItem(PREVIEW_RESTORED_KEY, PREVIEW_RETIRED);
    if ((await readAppStorage(PREVIEW_RESTORED_KEY)) !== PREVIEW_RETIRED) {
      throw new OneKeyLocalError(
        'Earn preview storage retirement verification failed',
      );
    }
  }
  storageReady = true;
}

async function withEarnStorage<T>(
  key: string,
  onBlocked: () => T,
  operation: () => T | Promise<T>,
) {
  if (!EARN_STORAGE_KEYS.has(key)) {
    throw new OneKeyLocalError('Invalid Earn storage key');
  }
  const { persistence } = await travelModeManager.getRuntimeEnvironment();
  return persistence.run({
    onBlocked,
    operation: () =>
      mutex.runExclusive(async () => {
        assertNativeBackground();
        resetUtils.checkNotInResetting();
        await prepareStorage();
        resetUtils.checkNotInResetting();
        return operation();
      }),
  });
}

const nativeEarnStorage: ISimpleDbStorage = {
  async getItem(key) {
    return withEarnStorage(
      key,
      () => null,
      () => readAppStorage(key),
    );
  },
  async setItem(key, value) {
    await withEarnStorage(
      key,
      () => undefined,
      async () => {
        await appStorage.setItem(key, value);
        if ((await readAppStorage(key)) !== value) {
          throw new OneKeyLocalError('Earn storage write verification failed');
        }
      },
    );
  },
  async removeItem(key) {
    await withEarnStorage(
      key,
      () => undefined,
      async () => {
        await appStorage.removeItem(key);
        if ((await readAppStorage(key)) !== null) {
          throw new OneKeyLocalError(
            'Earn storage removal verification failed',
          );
        }
      },
    );
  },
};

export function getNativeEarnStorage(): ISimpleDbStorage | undefined {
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
    assertNativeBackground();
    if (existsMMKV(PREVIEW_STORAGE_ID)) {
      await clearPreviewStorage();
    }
    storageReady = false;
  });
}
