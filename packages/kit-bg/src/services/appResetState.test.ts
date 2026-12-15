import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { wrap } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
} from '../dbs/local/consts';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../dbs/local/types';

import {
  finishAppResetMarker,
  prepareDesktopWalletBucketErasure,
  readAppResetMarker,
  readCancelledDesktopWalletErasure,
  recordDesktopWalletErasure,
  runWithAppResetLock,
  runWithDesktopWalletErasureLock,
  writeAppResetMarker,
} from './appResetState';

const marker = { operationId: 'fixture-reset', preserveBackupRecovery: false };
const attempts = {
  update: () =>
    writeAppResetMarker({ ...marker, desktopAutoCleanupAttempted: true }),
  journal: () => recordDesktopWalletErasure(marker.operationId),
  finish: () => finishAppResetMarker(marker.operationId, 'completed'),
} as const;

beforeEach(async () => {
  jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  await writeAppResetMarker(marker);
});

afterEach(() => jest.restoreAllMocks());

it.each(Object.keys(attempts) as (keyof typeof attempts)[])(
  '%s preserves the original read error when the reset transaction aborts',
  async (operation) => {
    const error = new DOMException(
      'fixture reset control read failure',
      'NotReadableError',
    );
    const spy = jest.spyOn(IDBObjectStore.prototype, 'get');
    const get = spy.getMockImplementation();
    if (!get) throw new OneKeyLocalError('Missing fixture store reader');
    spy.mockImplementation(function (this: IDBObjectStore, key) {
      if (key === 'pending' && this.transaction.mode === 'readwrite') {
        this.transaction.abort();
        throw error;
      }
      return get.call(this, key);
    });
    await expect(attempts[operation]()).rejects.toBe(error);
    spy.mockRestore();
    await expect(readAppResetMarker()).resolves.toEqual(marker);
  },
);

it.each(Object.keys(attempts) as (keyof typeof attempts)[])(
  '%s propagates a commit failure after a successful reset control request',
  async (operation) => {
    const abortAfterSuccess = (store: IDBObjectStore, request: EventTarget) => {
      if (store.name === 'control') {
        const tx = store.transaction;
        request.addEventListener('success', () => tx.abort(), { once: true });
      }
    };
    const remove = jest.spyOn(IDBObjectStore.prototype, 'delete');
    const put = jest.spyOn(IDBObjectStore.prototype, 'put');
    const originalDelete = remove.getMockImplementation();
    const originalPut = put.getMockImplementation();
    if (!originalDelete || !originalPut) {
      throw new OneKeyLocalError('Missing fixture store writers');
    }
    if (operation === 'finish') {
      remove.mockImplementation(function (this: IDBObjectStore, key) {
        const request = originalDelete.call(this, key);
        abortAfterSuccess(this, request);
        return request;
      });
    } else {
      put.mockImplementation(function (this: IDBObjectStore, value, key) {
        const request = originalPut.call(this, value, key);
        abortAfterSuccess(this, request);
        return request;
      });
    }
    await expect(attempts[operation]()).rejects.toMatchObject({
      name: 'AbortError',
    });
    remove.mockRestore();
    put.mockRestore();
    await expect(readAppResetMarker()).resolves.toEqual(marker);
  },
);

it('keeps the reset pending if the previous cancellation journal cannot be read', async () => {
  await recordDesktopWalletErasure(marker.operationId);
  const pending = await readAppResetMarker();
  const error = new DOMException(
    'Unreadable fixture journal',
    'NotReadableError',
  );
  const spy = jest.spyOn(IDBObjectStore.prototype, 'get');
  const get = spy.getMockImplementation();
  if (!get) throw new OneKeyLocalError('Missing fixture store reader');
  spy.mockImplementation(function (this: IDBObjectStore, key) {
    if (key === 'desktop-wallet-erasure-cancelled') throw error;
    return get.call(this, key);
  });

  await expect(
    finishAppResetMarker(marker.operationId, 'cancelled'),
  ).rejects.toBe(error);
  spy.mockRestore();
  await expect(readAppResetMarker()).resolves.toEqual(pending);
});

it.each([false, true])(
  'checks the marker again when cancelling an authorized retry (named bucket: %s)',
  async (named) => {
    const bucketName = EIndexedDBBucketNames.account;
    const dbName = INDEXED_DB_NAME(bucketName);
    const factory = named ? new IDBFactory() : globalThis.indexedDB;
    const storageBuckets = named
      ? {
          keys: async () => [bucketName],
          open: async () => ({ indexedDB: factory }),
          delete: jest.fn(),
        }
      : undefined;
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    if (named) {
      Object.defineProperty(navigator, 'storageBuckets', {
        configurable: true,
        value: storageBuckets,
      });
    }
    const restore = () => {
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    };
    try {
      const nativeDb = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(dbName, 22);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(DESKTOP_LEGACY_MIGRATION_STORE, {
            keyPath: 'id',
          });
          request.result.createObjectStore(ELocalDBStoreNames.Wallet, {
            keyPath: 'id',
          });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const db = wrap(nativeDb);
      await db.put(DESKTOP_LEGACY_MIGRATION_STORE, {
        id: LEGACY_INDEXED_DB_NAME,
        state: 'kept',
      });
      await db.put(ELocalDBStoreNames.Wallet, { id: 'fixture-wallet' });
      db.close();
      const read = jest.spyOn(IDBObjectStore.prototype, 'get');
      const get = read.getMockImplementation();
      if (!get) throw new OneKeyLocalError('Missing fixture store reader');
      read.mockImplementation(function (this: IDBObjectStore, key) {
        if (this.name === DESKTOP_LEGACY_MIGRATION_STORE) {
          throw new DOMException(
            'Unreadable fixture marker',
            'NotReadableError',
          );
        }
        return get.call(this, key);
      });
      const prepare = () =>
        prepareDesktopWalletBucketErasure(
          marker.operationId,
          bucketName,
          storageBuckets,
          true,
        );
      await expect(prepare()).rejects.toMatchObject({
        name: 'UnreadableWalletBucketMarker',
      });
      await runWithAppResetLock(async () => {
        await expect(runWithDesktopWalletErasureLock(prepare)).resolves.toBe(
          true,
        );
        await expect(
          finishAppResetMarker(marker.operationId, 'cancelled'),
        ).rejects.toThrow('Unable to verify wallet bucket erasure');
        await expect(readAppResetMarker()).resolves.toMatchObject({
          operationId: marker.operationId,
        });
        read.mockRestore();
        await expect(
          finishAppResetMarker(marker.operationId, 'cancelled'),
        ).resolves.toBeUndefined();
      });
      await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
        clearedBuckets: [],
      });
    } finally {
      restore();
    }
  },
);
