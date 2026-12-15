import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  finishAppResetMarker,
  readAppResetMarker,
  recordDesktopWalletErasure,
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
