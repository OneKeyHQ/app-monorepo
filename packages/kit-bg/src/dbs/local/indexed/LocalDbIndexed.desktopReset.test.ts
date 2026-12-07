import 'fake-indexeddb/auto';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  APP_RESET_CONTROL_NAME,
  runWithAppResetLock,
} from '../../../services/appResetState';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { EIndexedDBBucketNames } from '../types';

import { LocalDbIndexed } from './LocalDbIndexed';

import type { IndexedDBAgent } from './IndexedDBAgent';

it('opens wallet data for confirmed erasure without joining startup queued on the reset lock', async () => {
  const isDesktop = platformEnv.isDesktop;
  const oldLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const request = jest.fn(
    async (
      name: string,
      options: LockOptions,
      callback: LockGrantedCallback<unknown>,
    ) => callback({ name, mode: options.mode ?? 'exclusive' }),
  );
  platformEnv.isDesktop = true;
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request },
  });
  const localDb = new LocalDbIndexed();
  const pending = new Promise<never>(() => {});
  Reflect.set(localDb, 'realDbPromise', pending);

  try {
    await runWithAppResetLock(async () => {
      resetUtils.startResetting();
      try {
        const result = await localDb.getAllWallets();
        expect(result.wallets).toEqual([]);
        expect(request).toHaveBeenCalledTimes(1);
        expect(request.mock.calls[0]?.[0]).toBe(APP_RESET_CONTROL_NAME);
        // Confirmed erasure opens the wallet bucket without manufacturing
        // default or migrated records in it.
        const db = (await localDb.readyDb) as IndexedDBAgent;
        const bucket = db.getIndexedByBucketName(EIndexedDBBucketNames.account);
        await expect(bucket.count(ELocalDBStoreNames.Wallet)).resolves.toBe(0);
      } finally {
        resetUtils.endResetting();
      }
    });
  } finally {
    platformEnv.isDesktop = isDesktop;
    if (oldLocks) Object.defineProperty(navigator, 'locks', oldLocks);
    else Reflect.deleteProperty(navigator, 'locks');
  }
});
