import 'fake-indexeddb/auto';

import { OneKeyLocalError, SystemDiskFullError } from '../errors';
import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { IndexedDBPromised } from '../IndexedDBPromised';
import platformEnv from '../platformEnv';
import storageChecker from '../storageChecker/storageChecker';
import resetUtils from '../utils/resetUtils';

import WebStorage, { EWebStorageKeyPrefix } from './WebStorage';
import WebStorageLegacy from './WebStorageLegacy';

jest.mock('../IndexedDBPromised', () => ({
  __esModule: true,
  IndexedDBPromised: jest.fn(),
}));

describe('WebStorage.getItem during app reset', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    [true, 'The connection was closed.', false],
    [false, 'The connection was closed.', undefined],
    [true, 'The transaction was aborted.', undefined],
  ])(
    'handles a read with reset=%s and error=%s',
    async (resetting, message, autoToast) => {
      jest.spyOn(resetUtils, 'getIsResetting').mockReturnValue(resetting);
      const error = new DOMException(message, 'AbortError');
      const get = jest.fn().mockRejectedValue(error);
      (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
        open: jest.fn().mockResolvedValue(undefined),
        get,
      }));
      const storage = new WebStorage({
        dbName: 'test-db',
        bucketName: 'test-bucket',
        tableName: 'test-table',
        legacyKeyPrefix: EWebStorageKeyPrefix.AppStorage,
      });

      await expect(storage.getItem('key', undefined)).rejects.toBe(error);
      expect(Reflect.get(error, 'autoToast')).toBe(autoToast);
    },
  );
});

describe('WebStorage.checkDiskFull', () => {
  const callCheckDiskFull = (payload?: {
    method: string;
    key?: string;
    itemCount?: number;
  }) => WebStorage.prototype.checkDiskFull.call({} as WebStorage, payload);

  beforeEach(() => {
    globalThis.$onekeySystemDiskIsFull = undefined;
    resetUtils.endResetting();
  });

  afterEach(() => {
    globalThis.$onekeySystemDiskIsFull = undefined;
    resetUtils.endResetting();
    jest.restoreAllMocks();
  });

  it('skips disk-full precheck while resetting', () => {
    resetUtils.startResetting();
    globalThis.$onekeySystemDiskIsFull = true;
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    expect(() =>
      callCheckDiskFull({
        method: 'setItem',
      }),
    ).not.toThrow();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('keeps original warning + throw behavior when not resetting', () => {
    globalThis.$onekeySystemDiskIsFull = true;
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    expect(() =>
      callCheckDiskFull({
        method: 'setItem',
      }),
    ).toThrow(SystemDiskFullError);
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.ShowSystemDiskFullWarning,
      undefined,
    );
  });

  it('retries initialization after a failed open instead of hanging forever', async () => {
    // A full backing store fails `open()` at startup. The old
    // `new Promise(async (resolve) => ...)` had no rejection path, so the
    // promise never settled and every later read and write waited forever —
    // freeing space could not reach the reopening logic.
    const initIndexed = jest
      .fn()
      .mockRejectedValueOnce(new OneKeyLocalError('open failed'))
      .mockResolvedValue('indexed-instance');
    const storage = { initIndexed } as unknown as WebStorage;
    const getIndexed = () =>
      (
        WebStorage.prototype as unknown as {
          getIndexed: (this: WebStorage) => Promise<unknown>;
        }
      ).getIndexed.call(storage);

    await expect(getIndexed()).rejects.toThrow('open failed');
    // The cached rejected promise must have been dropped, so the next call
    // actually retries rather than replaying the failure.
    await expect(getIndexed()).resolves.toBe('indexed-instance');
    expect(initIndexed).toHaveBeenCalledTimes(2);
  });

  it('closes the opened connection when init fails after a successful open', async () => {
    // Retryable init re-runs on every storage access. If the migration step
    // fails after `open()` succeeded, the opened native connection must be
    // closed before the failure propagates — otherwise each retry leaks one
    // more unreferenced connection, which also blocks later `versionchange`
    // upgrades.
    const open = jest.fn().mockResolvedValue(undefined);
    const close = jest.fn();
    const getAllKeys = jest
      .fn()
      .mockRejectedValue(new OneKeyLocalError('migration failed'));
    (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
      name: 'test-db',
      open,
      close,
      getAllKeys,
    }));

    const storage = new WebStorage({
      dbName: 'test-db',
      bucketName: 'test-bucket',
      tableName: 'test-table',
      legacyKeyPrefix: EWebStorageKeyPrefix.SimpleDB,
    });

    await expect(storage.indexed).rejects.toThrow('migration failed');
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('delegates to storageChecker so a blocked write schedules a re-measurement', () => {
    // The shared guard is what schedules the debounced quota re-measurement.
    // Re-implementing the throw here would leave the main app-storage write
    // path unable to ever observe the user freeing space.
    globalThis.$onekeySystemDiskIsFull = true;
    const guardSpy = jest.spyOn(storageChecker, 'checkIfDiskIsFullSync');

    expect(() => callCheckDiskFull({ method: 'setItem' })).toThrow(
      SystemDiskFullError,
    );
    expect(guardSpy).toHaveBeenCalled();
  });
});

it('retries a desktop upgrade without partially writing unreadable legacy data', async () => {
  const originalDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const keys = ['simple_db_v5:good', 'simple_db_v5:second'];
    jest
      .spyOn(indexedDB, 'databases')
      .mockResolvedValue([{ name: 'OneKeyStorage' }]);
    jest
      .spyOn(WebStorageLegacy.prototype, 'getAllKeys')
      .mockResolvedValue(keys);
    const unreadable = new DOMException(
      'Legacy record unreadable',
      'NotReadableError',
    );
    jest
      .spyOn(WebStorageLegacy.prototype, 'getItem')
      .mockResolvedValueOnce('healthy')
      .mockRejectedValueOnce(unreadable)
      .mockResolvedValueOnce('healthy')
      .mockResolvedValueOnce('recovered');
    const add = jest.fn().mockResolvedValue(undefined);
    const transactionAsync = jest.fn().mockResolvedValue({
      objectStore: () => ({ add, count: jest.fn().mockResolvedValue(0) }),
      done: Promise.resolve(),
    });
    const close = jest.fn();
    (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
      open: jest.fn().mockResolvedValue(undefined),
      close,
      getAllKeys: jest.fn().mockResolvedValue([]),
      transactionAsync,
    }));
    const storage = new WebStorage({
      dbName: 'OneKeySimpleDB',
      bucketName: 'simple-db_onekey-bucket',
      tableName: 'keyvaluepairs',
      legacyKeyPrefix: EWebStorageKeyPrefix.SimpleDB,
    });

    await expect(storage.indexed).rejects.toBe(unreadable);
    expect(close).toHaveBeenCalledTimes(1);
    expect(transactionAsync).not.toHaveBeenCalled();
    await Promise.all([storage.indexed, storage.indexed]);
    expect(transactionAsync).toHaveBeenCalledTimes(1);
    expect(add.mock.calls).toEqual([
      ['healthy', keys[0]],
      ['recovered', keys[1]],
    ]);
  } finally {
    platformEnv.isDesktop = originalDesktop;
    jest.restoreAllMocks();
  }
});

it('does not copy a desktop legacy credential batch after reset has isolated storage', async () => {
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  jest
    .spyOn(indexedDB, 'databases')
    .mockResolvedValue([{ name: 'OneKeyStorage' }]);
  jest
    .spyOn(WebStorageLegacy.prototype, 'getAllKeys')
    .mockResolvedValue(['simple_db_v5:appStatus', 'simple_db_v5:lightning']);
  const getItem = jest.spyOn(WebStorageLegacy.prototype, 'getItem');
  const transactionAsync = jest.fn();
  (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
    open: jest.fn().mockResolvedValue(undefined),
    getAllKeys: jest.fn().mockResolvedValue([]),
    transactionAsync,
  }));
  const storage = new WebStorage({
    dbName: 'OneKeySimpleDB',
    bucketName: 'simple-db_onekey-bucket',
    tableName: 'keyvaluepairs',
    legacyKeyPrefix: EWebStorageKeyPrefix.SimpleDB,
  });
  resetUtils.startResetting();
  try {
    await storage.indexed;
    expect(getItem).not.toHaveBeenCalled();
    expect(transactionAsync).not.toHaveBeenCalled();
  } finally {
    resetUtils.endResetting();
    jest.restoreAllMocks();
  }
});

it('verifies a desktop record within the write transaction without requiring a prior single-key read', async () => {
  const originalDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const unreadable = new DOMException(
      'Missing stored data',
      'NotReadableError',
    );
    const getAllEntries = jest.fn().mockRejectedValue(unreadable);
    const get = jest
      .fn()
      .mockRejectedValueOnce(unreadable)
      .mockResolvedValueOnce('existing')
      .mockResolvedValueOnce(undefined);
    const put = jest.fn().mockResolvedValue(undefined);
    const transactionAsync = jest.fn().mockResolvedValue({
      objectStore: () => ({ get, put }),
      done: Promise.resolve(),
    });
    (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
      open: jest.fn().mockResolvedValue(undefined),
      getAllEntries,
      transactionAsync,
    }));
    const options = {
      dbName: 'OneKeyAppStorage',
      bucketName: 'app-storage_onekey-bucket',
      tableName: 'keyvaluepairs',
      legacyKeyPrefix: EWebStorageKeyPrefix.AppStorage,
    };
    const reader = new WebStorage(options);
    const writer = new WebStorage(options);

    await expect(reader.getAllEntries()).rejects.toBe(unreadable);
    await expect(
      writer.setItem('unreadable', 'default', undefined),
    ).rejects.toBe(unreadable);
    expect(transactionAsync).toHaveBeenCalledWith(
      ['keyvaluepairs'],
      'readwrite',
    );
    expect(get).toHaveBeenCalledWith('unreadable');
    expect(put).not.toHaveBeenCalled();

    await writer.setItem('healthy', 'update', undefined);
    await writer.setItem('missing', 'new', undefined);
    expect(put.mock.calls).toEqual([
      ['update', 'healthy'],
      ['new', 'missing'],
    ]);
  } finally {
    platformEnv.isDesktop = originalDesktop;
  }
});
