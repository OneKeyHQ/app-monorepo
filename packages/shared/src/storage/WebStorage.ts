/* eslint-disable  @typescript-eslint/no-unused-vars */
// import localforage from 'localforage';

import { OneKeyLocalError, SystemDiskFullError } from '../errors';
import errorUtils from '../errors/utils/errorUtils';
import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { IndexedDBPromised } from '../IndexedDBPromised';
import { reportDesktopIndexedDbFault } from '../IndexedDBPromised/desktopIndexedDbFaults';
import {
  readExistingIndexedDb,
  readPersistedAppResetState,
} from '../IndexedDBPromised/readExistingIndexedDb';
import platformEnv from '../platformEnv';
import storageChecker from '../storageChecker/storageChecker';
import resetUtils from '../utils/resetUtils';

import type {
  AsyncStorageStatic,
  IAsyncStorageCallback as Callback,
  IAsyncStorageCallbackWithResult as CallbackWithResult,
  IAsyncStorageKeyValuePair as KeyValuePair,
  IAsyncStorageMultiCallback as MultiCallback,
  IAsyncStorageMultiGetCallback as MultiGetCallback,
} from './appStorageTypes';

const LEGACY_STORAGE_DB_NAME = 'OneKeyStorage';

async function doesLegacyStorageDbExist(): Promise<boolean | undefined> {
  try {
    const databases = await globalThis.indexedDB?.databases?.();
    if (!databases) {
      return undefined;
    }
    return databases.some(
      (database) => database.name === LEGACY_STORAGE_DB_NAME,
    );
  } catch (error) {
    if (platformEnv.isDesktop) {
      reportDesktopIndexedDbFault(LEGACY_STORAGE_DB_NAME, 'open', error);
      throw error;
    }
    return undefined;
  }
}

async function createLegacyStorage(): Promise<AsyncStorageStatic> {
  const { default: WebStorageLegacy } = await import('./WebStorageLegacy');
  return new WebStorageLegacy(platformEnv.isDesktop);
}

// localforage.config({
//   name: 'OneKeyStorage',
// });

if (process.env.NODE_ENV !== 'production') {
  // appGlobals.$$localforage = localforage;
}

export enum EWebStorageKeyPrefix {
  AppStorage = 'app_storage_v5:',
  SimpleDB = 'simple_db_v5:',
  GlobalStates = 'g_states_v5:',
}

async function migrateFromLegacyStorage({
  indexed,
  legacyKeyPrefix,
  tableName,
}: {
  indexed: IndexedDBPromised;
  legacyKeyPrefix: EWebStorageKeyPrefix;
  tableName: string;
}) {
  if (!legacyKeyPrefix) {
    return;
  }
  if (legacyKeyPrefix === EWebStorageKeyPrefix.AppStorage) {
    return;
  }
  const allKeys = await indexed.getAllKeys(tableName);
  if (allKeys.length > 0) {
    console.log(
      `WebStorage==>migrateFromLegacyStorage skip: already migrated - ${indexed?.name}`,
    );
    errorUtils.logCurrentCallStack();
    return;
  }
  // export default new WebStorage();
  const legacyStorageDbExists = await doesLegacyStorageDbExist();
  if (legacyStorageDbExists === false) {
    return;
  }
  const isSimpleDb = legacyKeyPrefix === EWebStorageKeyPrefix.SimpleDB;
  const isCredential = (key: string) =>
    isSimpleDb &&
    resetUtils.simpleDbCredentialEntities.includes(
      key.slice(legacyKeyPrefix.length),
    );
  const getSource = async () => {
    const legacyStorage = await createLegacyStorage();
    const keys = await legacyStorage.getAllKeys(undefined);
    return {
      legacyStorage,
      matchingKeys: keys.filter((key) => key.startsWith(legacyKeyPrefix)),
    };
  };

  if (platformEnv.isDesktop) {
    const copy = async (canCommit?: () => Promise<boolean>) => {
      const { legacyStorage, matchingKeys } = await getSource();
      if (!canCommit && matchingKeys.some(isCredential)) {
        throw new OneKeyLocalError(
          'Unable to lock desktop credential migration',
        );
      }
      // Read the entire source before opening the destination transaction.
      const entries: [string, string][] = [];
      for (const key of matchingKeys) {
        const value = await legacyStorage.getItem(key, undefined);
        if (value) entries.push([key, value]);
      }
      // Reset must drain this shared lease before clearing either database.
      // Recheck the generation outside the destination IDB transaction.
      if (entries.length === 0) return;
      if (canCommit && !(await canCommit())) {
        throw new OneKeyLocalError(
          'SimpleDB reset state changed during migration',
        );
      }
      const tx = await indexed.transactionAsync([tableName], 'readwrite');
      const store = tx.objectStore(tableName);
      const done = tx.done;
      const settled = done.catch(() => undefined);
      try {
        if ((await store.count()) === 0) {
          await Promise.all(
            entries.map(([key, value]) => store.add(value, key)),
          );
        }
        await done;
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // A failing request may have aborted the transaction already.
        }
        await settled;
        throw error;
      }
    };
    if (isSimpleDb && resetUtils.getIsResetting()) return;
    if (isSimpleDb && resetUtils.hasSimpleDbCredentialLock()) {
      await resetUtils.runSimpleDbCredentialWrite(
        copy,
        undefined,
        readPersistedAppResetState,
      );
    } else {
      await copy();
    }
    return;
  }

  const { legacyStorage, matchingKeys } = await getSource();
  for (const key of matchingKeys) {
    const copy = async () => {
      const value = await legacyStorage.getItem(key, undefined);
      if (!value) return;
      try {
        await indexed.put(tableName, value, key);
      } catch (error) {
        console.error(
          'migrateFromLegacyStorage put ERROR: ',
          (error as Error | undefined)?.message,
        );
        try {
          await indexed.add(tableName, value, key);
        } catch (error2) {
          console.error(
            'migrateFromLegacyStorage add ERROR: ',
            (error2 as Error | undefined)?.message,
          );
        }
      }
    };
    // Keep the legacy read and destination commit inside the same reset fence.
    if (isCredential(key)) {
      await resetUtils.runSimpleDbCredentialWrite(copy, () => undefined);
    } else {
      await copy();
    }
  }
}

class WebStorage implements AsyncStorageStatic {
  constructor({
    dbName,
    bucketName,
    tableName,
    legacyKeyPrefix,
  }: {
    dbName: string;
    bucketName: string;
    tableName: string;
    legacyKeyPrefix: EWebStorageKeyPrefix;
  }) {
    this.tableName = tableName;
    this.readExistingItem = async (key, signal) => {
      const factory = globalThis.indexedDB;
      if (!factory || signal?.aborted || !key.startsWith(legacyKeyPrefix)) {
        return undefined;
      }
      const buckets = (globalThis.navigator as INavigator | undefined)
        ?.storageBuckets;
      let target: IDBFactory | undefined = factory;
      if (buckets) {
        const names = await buckets.keys();
        if (signal?.aborted) return undefined;
        target = names.includes(bucketName)
          ? (await buckets.open(bucketName)).indexedDB
          : undefined;
      }
      if (signal?.aborted) return undefined;
      const current = target
        ? await readExistingIndexedDb(
            target,
            dbName,
            async (db) => {
              if (!db.objectStoreNames.contains(tableName)) {
                throw new DOMException(
                  'Storage table is unavailable',
                  'InvalidStateError',
                );
              }
              const tx = db.transaction(tableName);
              const [value, count] = await Promise.all([
                tx.store.get(key) as Promise<unknown>,
                tx.store.count(),
                tx.done,
              ]);
              return { value, count };
            },
            { checkListing: true, signal },
          )
        : undefined;
      if (signal?.aborted) return undefined;
      if (
        current?.count ||
        legacyKeyPrefix === EWebStorageKeyPrefix.AppStorage
      ) {
        return current?.value;
      }
      return readExistingIndexedDb(
        factory,
        LEGACY_STORAGE_DB_NAME,
        async (db) =>
          db.objectStoreNames.contains('keyvaluepairs')
            ? (db.get('keyvaluepairs', key) as Promise<unknown>)
            : undefined,
        { checkListing: true, signal },
      );
    };
    // eslint-disable-next-line no-async-promise-executor
    this.initIndexed = async () => {
      const indexed = new IndexedDBPromised({
        name: dbName,
        bucketName,
        version: undefined as unknown as number,
        upgrade: (db) => {
          if (!db.nativeDB.objectStoreNames.contains(this.tableName)) {
            db.nativeDB.createObjectStore(this.tableName);
          }
        },
      });
      await indexed.open();
      try {
        await migrateFromLegacyStorage({
          indexed,
          legacyKeyPrefix,
          tableName,
        });
      } catch (error) {
        // `getIndexed` drops the cached promise on failure so init can retry;
        // without this close every failed attempt would leak the connection
        // opened above and block later `versionchange` upgrades.
        indexed.close();
        throw error;
      }
      return indexed;
    };
  }

  // Startup recovery only needs one preference before regular storage is ready.
  readonly readExistingItem: (
    key: string,
    signal?: AbortSignal,
  ) => Promise<unknown>;

  private initIndexed: () => Promise<IndexedDBPromised>;

  private indexedPromise: Promise<IndexedDBPromised> | undefined;

  /**
   * Retryable initialization.
   *
   * This used to be a `new Promise(async (resolve) => ...)` with no rejection
   * path, so a failed `open()` — which is exactly what a full backing store
   * produces at startup — left the promise pending forever and hung every
   * later read and write. Freeing space could then never reach the reopening
   * logic, and only restarting the runtime recovered. Caching the promise and
   * dropping it on failure keeps the single-flight behavior while letting the
   * next call try again.
   */
  private getIndexed(): Promise<IndexedDBPromised> {
    if (!this.indexedPromise) {
      this.indexedPromise = this.initIndexed().catch((error) => {
        this.indexedPromise = undefined;
        throw error;
      });
    }
    return this.indexedPromise;
  }

  tableName: string;

  get indexed(): Promise<IndexedDBPromised> {
    return this.getIndexed();
  }

  // localforage = localforage;

  // Diagnostic payload only: never the stored values. WebStorage carries
  // application and global state, and a storage incident produces a burst of
  // blocked writes — logging their contents would spray persisted data into
  // developer consoles and log collection exactly when it is least wanted.
  checkDiskFull(payload?: {
    method: string;
    key?: string;
    itemCount?: number;
  }) {
    if (platformEnv.isWebDappMode) {
      return;
    }
    if (resetUtils.getIsResetting()) {
      return;
    }
    if (globalThis.$onekeySystemDiskIsFull) {
      console.error('WebStorage==>checkDiskFull ', payload);
    }
    // Delegate rather than re-implement: `checkIfDiskIsFullSync` forwards the
    // measured quota to the warning dialog AND schedules the re-measurement
    // that lets a retry succeed once the user frees space. Throwing here
    // directly would leave this path — the main app-storage write path —
    // unable to ever observe recovery.
    storageChecker.checkIfDiskIsFullSync();
  }

  isIndexedDB() {
    return true;
    // return localforage.driver() === localforage.INDEXEDDB;
  }

  async clear(callback: Callback | undefined): Promise<void> {
    const indexed = await this.indexed;
    await indexed.clear(this.tableName);
    // await localforage.clear();
    return Promise.resolve(undefined);
  }

  async getAllKeys(
    callback: CallbackWithResult<readonly string[]> | undefined,
  ): Promise<readonly string[]> {
    const indexed = await this.indexed;
    return indexed.getAllKeys(this.tableName) as unknown as readonly string[];
    // return localforage.keys();
  }

  async getRawItems(keys: readonly string[]): Promise<unknown[]> {
    const indexed = await this.indexed;
    const tx = await indexed.transactionAsync([this.tableName], 'readonly');
    const [items] = await Promise.all([
      Promise.all(
        keys.map(
          (key): Promise<unknown> => tx.objectStore(this.tableName).get(key),
        ),
      ),
      tx.done,
    ]);
    return items;
  }

  async getAllEntries(): Promise<Map<string, any>> {
    const indexed = await this.indexed;
    return indexed.getAllEntries(this.tableName);
  }

  async getItem(
    key: string,
    callback: CallbackWithResult<string> | undefined,
  ): Promise<string | null> {
    const indexed = await this.indexed;
    try {
      // const result = (await localforage.getItem(key, callback)) ?? null;
      // return result;
      const result = (await indexed.get(this.tableName, key)) ?? null;
      return result as unknown as string | null;
    } catch (error) {
      if (
        resetUtils.getIsResetting() &&
        error instanceof DOMException &&
        error.name === 'AbortError' &&
        error.message === 'The connection was closed.'
      ) {
        // Deleting the storage bucket aborts reads from the old renderer.
        Object.assign(error, { autoToast: false });
      }
      console.error(
        'WebStorageError getItem ERROR: ',
        (error as Error | undefined)?.message,
      );
      throw error;
    }
  }

  // Use this for partial persisted settings updates that must not race an
  // independent read and write. Keep the existing string/object representation.
  async patchObjectItem(
    key: string,
    patch: Record<string, unknown>,
    options?: IDBTransactionOptions & {
      validateCurrent?: (value: unknown) => void;
    },
  ) {
    resetUtils.checkNotInResetting();
    this.checkDiskFull({ method: 'patchObjectItem', key });
    const indexed = await this.indexed;
    const tx = await indexed.transactionAsync(
      [this.tableName],
      'readwrite',
      options,
    );
    void tx.done.catch(() => undefined);
    const store = tx.objectStore(this.tableName);
    try {
      const stored = await store.get(key);
      const current: unknown =
        typeof stored === 'string' ? JSON.parse(stored) : stored;
      if (
        current !== null &&
        current !== undefined &&
        (typeof current !== 'object' || Array.isArray(current))
      ) {
        throw new OneKeyLocalError('Invalid persisted settings record.');
      }
      options?.validateCurrent?.(current);
      const next = { ...current, ...patch };
      await store.put(
        typeof stored === 'string' ? JSON.stringify(next) : next,
        key,
      );
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction may have already aborted.
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
  }

  async setItem(
    key: string,
    value: string,
    callback: Callback | undefined,
  ): Promise<void> {
    this.checkDiskFull({ method: 'setItem', key });

    const indexed = await this.indexed;
    if (platformEnv.isDesktop) {
      const tx = await indexed.transactionAsync([this.tableName], 'readwrite');
      const store = tx.objectStore(this.tableName);
      try {
        // The write transaction locks this store across renderers. Even a
        // caller that has never read this key must not replace unreadable data.
        await store.get(key);
        await store.put(value, key);
      } catch (error) {
        await tx.done.catch(() => undefined);
        throw error;
      }
      await tx.done;
      return;
    }
    try {
      await indexed.put(this.tableName, value, key);
      // await localforage.setItem(key, value, callback);
      return await Promise.resolve(undefined);
    } catch (error) {
      try {
        await indexed.add(this.tableName, value, key);
      } catch (error2) {
        // The transaction was aborted, so the request cannot be fulfilled.
        // Internal error opening backing store for indexedDB.open.
        // Encountered disk full while committing transaction.
        // QuotaExceededError: Encountered full disk while opening backing store for indexedDB.open.
        console.error(
          'WebStorageError setItem ERROR: ',
          [
            (error as Error | undefined)?.message,
            (error2 as Error | undefined)?.message,
          ]
            .filter(Boolean)
            .join(','),
        );
        throw error2;
      }
    }
  }

  async removeItem(key: string, callback: Callback | undefined): Promise<void> {
    const indexed = await this.indexed;
    await indexed.delete(this.tableName, key);
    // await localforage.removeItem(key, callback);
    return Promise.resolve(undefined);
  }

  // ----------------------------------------------

  async flushGetRequests(): Promise<void> {
    // localforage.flush
    const indexed = await this.indexed;
  }

  async mergeItem(
    key: string,
    value: string,
    callback: Callback | undefined,
  ): Promise<void> {
    this.checkDiskFull({ method: 'mergeItem', key });

    const indexed = await this.indexed;

    // localforage.merge

    return this.setItem(key, value, callback);
  }

  async multiGet(
    keys: readonly string[],
    callback: MultiGetCallback | undefined,
  ): Promise<readonly KeyValuePair[]> {
    const indexed = await this.indexed;

    // localforage.get

    const list = keys.map(async (key) => {
      const value = await this.getItem(key, undefined);
      const pair: KeyValuePair = [key, value ?? null];
      return pair;
    });
    return Promise.all(list);
  }

  async multiMerge(
    keyValuePairs: readonly (readonly [string, string])[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    this.checkDiskFull({
      method: 'multiMerge',
      itemCount: keyValuePairs.length,
    });

    const indexed = await this.indexed;

    const list = keyValuePairs.map((pair) =>
      this.mergeItem(pair[0], pair[1], undefined),
    );
    await Promise.all(list);
    return Promise.resolve(undefined);
  }

  async multiRemove(
    keys: readonly string[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    const indexed = await this.indexed;

    const list = keys.map((key) => this.removeItem(key, undefined));
    await Promise.all(list);
    return Promise.resolve(undefined);
  }

  async multiSet(
    keyValuePairs: readonly (readonly [string, string])[],
    callback: MultiCallback | undefined,
  ): Promise<void> {
    this.checkDiskFull({
      method: 'multiSet',
      itemCount: keyValuePairs.length,
    });

    const indexed = await this.indexed;

    const list = keyValuePairs.map((pair) =>
      this.setItem(pair[0], pair[1], undefined),
    );
    await Promise.all(list);
    return Promise.resolve(undefined);
  }
}

export default WebStorage;
