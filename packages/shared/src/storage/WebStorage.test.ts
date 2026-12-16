import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';

import { OneKeyLocalError, SystemDiskFullError } from '../errors';
import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { IndexedDBPromised } from '../IndexedDBPromised';
import { readPersistedAppResetState } from '../IndexedDBPromised/readExistingIndexedDb';
import platformEnv from '../platformEnv';
import storageChecker from '../storageChecker/storageChecker';
import resetUtils, {
  APP_RESET_CONTROL_NAME,
  APP_RESET_CONTROL_STORE,
  APP_RESET_PENDING_KEY,
  WALLET_CONNECT_RESET_GENERATION_KEY,
} from '../utils/resetUtils';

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

describe('WebStorage startup preference reads', () => {
  const key = 'g_states_v5:settingsPersistAtom';
  const dbName = 'OneKeyGlobalStates';
  const bucketName = 'global-states_onekey-bucket';
  const tableName = 'keyvaluepairs';

  beforeEach(() => {
    jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  });

  afterEach(() => jest.restoreAllMocks());

  async function seed(name: string) {
    return openDB(name, 1, {
      upgrade: (db) => db.createObjectStore(tableName),
    });
  }

  function storage() {
    return new WebStorage({
      dbName,
      bucketName,
      tableName,
      legacyKeyPrefix: EWebStorageKeyPrefix.GlobalStates,
    });
  }

  it.each(['missing', 'empty', 'populated'] as const)(
    'reads only the preference without copying other records (%s target)',
    async (state) => {
      const legacy = await seed('OneKeyStorage');
      const target = state === 'missing' ? undefined : await seed(dbName);
      try {
        await legacy.put(tableName, '{"locale":"fr-FR"}', key);
        await legacy.put(tableName, 'fixture-unrelated', 'g_states_v5:other');
        if (state === 'populated') {
          await target?.put(tableName, 'fixture-current', 'g_states_v5:other');
        }
        await expect(storage().readExistingItem(key)).resolves.toBe(
          state === 'populated' ? undefined : '{"locale":"fr-FR"}',
        );
        expect(await target?.get(tableName, key)).toBeUndefined();
        expect(await target?.count(tableName)).toBe(
          state === 'missing' ? undefined : Number(state === 'populated'),
        );
        const databases = await globalThis.indexedDB.databases();
        expect(databases.map(({ name }) => name)).toEqual(
          state === 'missing' ? ['OneKeyStorage'] : ['OneKeyStorage', dbName],
        );
      } finally {
        legacy.close();
        target?.close();
      }
    },
  );

  it('does not open a named bucket listed after the preference deadline', async () => {
    const keys = Promise.withResolvers<string[]>();
    const open = jest.fn();
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    Object.defineProperty(navigator, 'storageBuckets', {
      configurable: true,
      value: { keys: () => keys.promise, open },
    });
    try {
      const deadline = new AbortController();
      const pending = storage().readExistingItem(key, deadline.signal);
      deadline.abort();
      keys.resolve([bucketName]);
      await expect(pending).resolves.toBeUndefined();
      expect(open).not.toHaveBeenCalled();
      expect(await globalThis.indexedDB.databases()).toEqual([]);
    } finally {
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    }
  });

  it('does not reopen erased databases when preference enumeration outlives its deadline', async () => {
    const legacy = await seed('OneKeyStorage');
    const target = await seed(dbName);
    await legacy.put(tableName, '{"locale":"fr-FR"}', key);
    legacy.close();
    target.close();

    const listing = Promise.withResolvers<IDBDatabaseInfo[]>();
    jest.spyOn(indexedDB, 'databases').mockReturnValueOnce(listing.promise);
    const open = jest.spyOn(indexedDB, 'open');
    const deadline = new AbortController();
    const pending = storage().readExistingItem(key, deadline.signal);
    deadline.abort();
    await Promise.all([deleteDB('OneKeyStorage'), deleteDB(dbName)]);
    listing.resolve([{ name: dbName, version: 1 }]);

    await expect(pending).resolves.toBeUndefined();
    expect(open).not.toHaveBeenCalled();
    expect(await indexedDB.databases()).toEqual([]);
  });

  it('reads a legacy preference without opening an absent named bucket', async () => {
    const open = jest.fn();
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    Object.defineProperty(navigator, 'storageBuckets', {
      configurable: true,
      value: { keys: jest.fn().mockResolvedValue([]), open },
    });
    const legacy = await seed('OneKeyStorage');
    try {
      await legacy.put(tableName, { locale: 'ja-JP' }, key);
      await expect(storage().readExistingItem(key)).resolves.toEqual({
        locale: 'ja-JP',
      });
      expect(open).not.toHaveBeenCalled();
    } finally {
      legacy.close();
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    }
  });
});

it.each([
  'during read',
  'completed generation',
  'pending reset',
  'no locks',
  'non-credential without locks',
  'target abort',
] as const)(
  'fences a desktop credential migration across renderer modules (%s)',
  async (scenario) => {
    const table = 'keyvaluepairs';
    const key =
      scenario === 'non-credential without locks'
        ? 'simple_db_v5:appStatus'
        : 'simple_db_v5:lightning';
    const readStarted = Promise.withResolvers<void>();
    const resumeRead = Promise.withResolvers<void>();
    const source = await openDB('OneKeyStorage', 1, {
      upgrade(db) {
        db.createObjectStore(table);
      },
    });
    const target = await openDB('OneKeySimpleDB', 1, {
      upgrade(db) {
        db.createObjectStore(table);
      },
    });
    const control = await openDB(APP_RESET_CONTROL_NAME, 1, {
      upgrade(db) {
        db.createObjectStore(APP_RESET_CONTROL_STORE);
      },
    });
    const locks = globalThis.navigator.locks;
    const navigatorLocks = Object.getOwnPropertyDescriptor(
      globalThis.navigator,
      'locks',
    );
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    if (
      scenario === 'no locks' ||
      scenario === 'non-credential without locks'
    ) {
      Object.defineProperty(globalThis.navigator, 'locks', {
        configurable: true,
        value: undefined,
      });
    }
    try {
      await source.put(table, 'fixture credential', key);
      jest
        .spyOn(WebStorageLegacy.prototype, 'getAllKeys')
        .mockImplementation(
          async () => (await source.getAllKeys(table)) as string[],
        );
      const read = jest
        .spyOn(WebStorageLegacy.prototype, 'getItem')
        .mockImplementation(async () => {
          const captured = (await source.get(table, key)) as string;
          readStarted.resolve();
          await resumeRead.promise;
          return captured;
        });
      const transactionAsync = jest.fn(async () =>
        target.transaction([table], 'readwrite'),
      );
      (IndexedDBPromised as unknown as jest.Mock).mockImplementation(() => ({
        open: jest.fn().mockResolvedValue(undefined),
        close: jest.fn(),
        getAllKeys: () => target.getAllKeys(table),
        transactionAsync,
      }));
      const storage = new WebStorage({
        dbName: 'OneKeySimpleDB',
        bucketName: 'simple-db_onekey-bucket',
        tableName: table,
        legacyKeyPrefix: EWebStorageKeyPrefix.SimpleDB,
      });
      if (scenario === 'pending reset') {
        await control.put(
          APP_RESET_CONTROL_STORE,
          { operationId: 'new' },
          APP_RESET_PENDING_KEY,
        );
      }
      if (scenario === 'completed generation') {
        resetUtils.setCredentialResetState({
          read: readPersistedAppResetState,
          generation: 'old',
        });
        await control.put(
          APP_RESET_CONTROL_STORE,
          'new',
          WALLET_CONNECT_RESET_GENERATION_KEY,
        );
      }
      if (scenario === 'target abort') {
        const abortWrite = jest.spyOn(IDBObjectStore.prototype, 'add');
        const originalAdd = abortWrite.getMockImplementation();
        if (!originalAdd)
          throw new OneKeyLocalError('Missing fixture store writer');
        abortWrite.mockImplementationOnce(function (
          this: IDBObjectStore,
          value: unknown,
          writeKey,
        ) {
          const request = originalAdd.call(this, value, writeKey);
          request.addEventListener('success', () => this.transaction.abort());
          return request;
        });
        resumeRead.resolve();
        await expect(storage.indexed).rejects.toMatchObject({
          name: 'AbortError',
        });
        await expect(target.get(table, key)).resolves.toBeUndefined();
        await expect(storage.indexed).resolves.toBeDefined();
        await expect(target.get(table, key)).resolves.toBe(
          'fixture credential',
        );
        expect(transactionAsync).toHaveBeenCalledTimes(2);
        return;
      }
      if (scenario === 'non-credential without locks') {
        resumeRead.resolve();
        await expect(storage.indexed).resolves.toBeDefined();
        await expect(target.get(table, key)).resolves.toBe(
          'fixture credential',
        );
        return;
      }
      if (scenario !== 'during read') {
        await expect(storage.indexed).rejects.toThrow(
          scenario === 'no locks'
            ? 'Unable to lock desktop credential migration'
            : 'Cannot perform operation while resetting',
        );
        expect(read).not.toHaveBeenCalled();
        expect(transactionAsync).not.toHaveBeenCalled();
        return;
      }
      const settledMigration = storage.indexed.catch((error: unknown) => error);
      await readStarted.promise;
      await jest.isolateModulesAsync(async () => {
        const { default: resetInOtherRenderer } =
          await import('../utils/resetUtils');
        const { default: otherPlatform } = await import('../platformEnv');
        otherPlatform.isDesktop = true;
        resetInOtherRenderer.startResetting();
        try {
          expect(resetUtils.getIsResetting()).toBe(false);
          await control.put(
            APP_RESET_CONTROL_STORE,
            { operationId: 'new' },
            APP_RESET_PENDING_KEY,
          );
          const erase = jest.fn(async () => {
            await Promise.all([
              source.delete(table, key),
              target.delete(table, key),
            ]);
            const tx = control.transaction(
              APP_RESET_CONTROL_STORE,
              'readwrite',
            );
            await tx.store.put('new', WALLET_CONNECT_RESET_GENERATION_KEY);
            await tx.store.delete(APP_RESET_PENDING_KEY);
            await tx.done;
          });
          const cleanup = resetInOtherRenderer.withSimpleDbCredentialResetLock(
            erase,
            Date.now() + 5000,
          );
          expect((await locks.query()).held).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                name: 'onekey-simple-db-credentials',
                mode: 'shared',
              }),
            ]),
          );
          expect(erase).not.toHaveBeenCalled();
          resumeRead.resolve();
          await cleanup;
          expect(await settledMigration).toMatchObject({
            message: 'SimpleDB reset state changed during migration',
          });
          expect(erase).toHaveBeenCalledTimes(1);
        } finally {
          resetInOtherRenderer.endResetting();
          resumeRead.resolve();
        }
      });
      await expect(source.get(table, key)).resolves.toBeUndefined();
      await expect(target.get(table, key)).resolves.toBeUndefined();
      await expect(storage.indexed).resolves.toBeDefined();
      expect(transactionAsync).not.toHaveBeenCalled();
    } finally {
      resumeRead.resolve();
      resetUtils.setCredentialResetState();
      if (navigatorLocks)
        Object.defineProperty(globalThis.navigator, 'locks', navigatorLocks);
      else Reflect.deleteProperty(globalThis.navigator, 'locks');
      source.close();
      target.close();
      control.close();
      await Promise.all([
        deleteDB('OneKeyStorage'),
        deleteDB('OneKeySimpleDB'),
        deleteDB(APP_RESET_CONTROL_NAME),
      ]);
      jest.restoreAllMocks();
    }
  },
);
