import { isNil } from 'lodash';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
  WALLET_TYPE_EXTERNAL,
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import {
  LocalDbOpenError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import type {
  IndexedDBObjectStorePromised,
  IndexedDBTransactionPromised,
} from '@onekeyhq/shared/src/IndexedDBPromised';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  inheritDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import indexedToBucketsMigration from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import {
  APP_RESET_CONTROL_NAME,
  isWalletMigrationBlockedByReset,
  ownsDesktopAppResetLock,
  readAppResetMarker,
} from '../../../services/appResetState';
import { localDbOpenErrorAtom } from '../../../states/jotai/atoms/localDb';
import {
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES,
  INDEXED_DB_VERSION,
  storeNameSupportCreatedAt,
} from '../consts';
import { LocalDbBase } from '../LocalDbBase';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { maskedLocalDbAgent } from '../MaskedLocalDbAgent';
import {
  EIndexedDBBucketNames,
  INDEXED_BUCKET_NAME_BACKUP_PREFIX,
} from '../types';

import { IndexedDBAgent } from './IndexedDBAgent';
import indexedDBUtils from './indexedDBUtils';

import type { ICheckCurrentDBIsMigratedToBucketResult } from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import type {
  IDBWalletIdSingleton,
  IIndexedBucketsMap,
  IIndexedDBSchemaMap,
  ILocalDBAgent,
  ILocalDBResetOptions,
} from '../types';

export abstract class LocalDbIndexedBase extends LocalDbBase {
  private resetDbPromise: Promise<IndexedDBAgent> | undefined;

  private realDbPromise: Promise<IndexedDBAgent> | undefined;

  override get readyDb(): Promise<ILocalDBAgent> {
    return this.getReadyDb();
  }

  private async getReadyDb(): Promise<ILocalDBAgent> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: () => this.getRealDb(),
      onBlocked: () => maskedLocalDbAgent,
    });
  }

  protected override getReadyDbForAdmittedOperation(): Promise<ILocalDBAgent> {
    return this.getRealDb();
  }

  private getRealDb(): Promise<IndexedDBAgent> {
    if (platformEnv.isDesktop && resetUtils.getIsResetting()) {
      // The existing reset owner may need the wallet IDs for cleanup.
      // Do not wait on its own lock or run startup migrations.
      if (!ownsDesktopAppResetLock()) {
        return Promise.reject(
          new OneKeyLocalError('Wallet storage reset is pending'),
        );
      }
      this.resetDbPromise ??= this._openDb(true);
      return this.resetDbPromise;
    }
    this.realDbPromise ??= platformEnv.isDesktop
      ? this.openDesktopWallet()
      : this._openDb();
    return this.realDbPromise;
  }

  // ---------------------------------------------- private methods

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private _handleDbUpgrade(options: {
    bucketName: EIndexedDBBucketNames;
    db: IndexedDBPromised<IIndexedDBSchemaMap>;
    nativeDB: IDBDatabase;
    oldVersion: number;
    newVersion: number | null;
    transaction: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames>,
      'versionchange'
    >;
  }): null {
    const { db, transaction, bucketName, nativeDB } = options;

    // create new stores
    const storeNamesToAdd = Object.values(ELocalDBStoreNames);
    for (const storeName of storeNamesToAdd) {
      this._getOrCreateObjectStoreAtVersionChange({
        db,
        nativeDB,
        tx: transaction,
        storeName,
        bucketName,
      });
    }

    // TODO  migrate old data to new stores
    const oldVersion = options.oldVersion || 0;

    // init db
    if (oldVersion < 1) {
      // initDb(db);
    }

    // create device store
    if (oldVersion < 2) {
      // db.createObjectStore(DEVICE_STORE_NAME, { keyPath: 'id' });
    }

    // update network rpc
    if (oldVersion < 5) {
      // const transaction = versionChangedEvent.target
      //   .transaction as IDBTransaction;
      // const openCursorRequest = transaction
      //   .objectStore(NETWORK_STORE_NAME)
      //   .openCursor();
      // openCursorRequest.onsuccess = (_cursorEvent) => {
      //   const cursor = openCursorRequest.result as IDBCursorWithValue;
      //   if (cursor) {
      //     const network = cursor.value as DBNetwork;
      //     const toClear = DEFAULT_RPC_ENDPOINT_TO_CLEAR[network.id];
      //     if (!isNil(toClear) && network.rpcURL === toClear) {
      //       network.rpcURL = '';
      //       cursor.update(network);
      //     }
      //     cursor.continue();
      //   }
      // };
    }

    // create account derivation store
    if (oldVersion < 7) {
      // db.createObjectStore(ACCOUNT_DERIVATION_STORE_NAME, {
      //   keyPath: 'id',
      // });
    }

    // create fee store
    if (oldVersion < 8) {
      // db.createObjectStore(CUSTOM_FEE_STORE_NAME, {
      //   keyPath: 'id',
      // });
    }

    // delete removed stores
    // const storeNamesToRemove = difference(currentStoreNames, storeNamesToAdd);
    // for (const name of storeNamesToRemove) {
    //   db.deleteObjectStore(name);
    // }

    return null;
  }

  private async openDesktopWallet() {
    const open = async () => {
      if (resetUtils.getIsResetting() || (await readAppResetMarker())) {
        throw new OneKeyLocalError('Wallet storage reset is pending');
      }
      return this._openDb();
    };
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(APP_RESET_CONTROL_NAME, open) : open();
  }

  private async _openDb(forReset = false): Promise<IndexedDBAgent> {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    const buckets: IIndexedBucketsMap = {
      [EIndexedDBBucketNames.account]: undefined as any,
      [EIndexedDBBucketNames.backupAccount]: undefined as any,
      [EIndexedDBBucketNames.address]: undefined as any,
      [EIndexedDBBucketNames.archive]: undefined as any,
      // [EIndexedDBBucketNames.cloudSync]: undefined as any,
    };

    const bucketNames = Object.values(EIndexedDBBucketNames);

    // open() creates an empty database. Remember the layout first so a
    // missing primary cannot silently become a new wallet on the next retry.
    const existing = new Set<EIndexedDBBucketNames>();
    if (platformEnv.isDesktop && !forReset) {
      await Promise.all(
        bucketNames.map(async (bucket) => {
          const factory =
            await IndexedDBPromised.getBucketIndexedDBFactory(bucket);
          if (
            (await factory.databases()).some(
              ({ name }) => name === indexedDBUtils.buildDbName(bucket),
            )
          ) {
            existing.add(bucket);
          }
        }),
      );
      if (
        existing.size &&
        !existing.has(EIndexedDBBucketNames.account) &&
        (!existing.has(EIndexedDBBucketNames.address) ||
          !existing.has(EIndexedDBBucketNames.archive))
      ) {
        throw new DOMException(
          'Incomplete wallet storage',
          'WalletBucketMissing',
        );
      }
    }
    let failed = false;
    const closeBuckets = () => {
      failed = true;
      for (const bucket of bucketNames) buckets[bucket]?.close();
    };
    // Open all IndexedDB buckets in parallel for faster DB initialization
    await Promise.all(
      bucketNames.map(async (bucketName) => {
        const indexed = new IndexedDBPromised<IIndexedDBSchemaMap>({
          bucketName,
          name: indexedDBUtils.buildDbName(bucketName),
          version: INDEXED_DB_VERSION,
          upgrade: (params) => {
            return self._handleDbUpgrade({
              bucketName,
              db: params.database,
              nativeDB: params.nativeDB,
              oldVersion: params.oldVersion,
              newVersion: params.newVersion,
              transaction: params.transaction,
            });
          },
        });
        try {
          await indexed.open();
        } catch (error) {
          // Any failure to open the local database is re-thrown as a generic
          // LocalDbOpenError. A version downgrade (on-disk DB newer than this
          // build) is only one possible cause — disk corruption, I/O errors,
          // quota, etc. all land here too — so we deliberately do NOT inspect the
          // error type/name to classify it (brittle and easy to misclassify). We
          // keep the ORIGINAL error message (only falling back to a fixed English
          // string when the underlying error carries none): record it via the
          // structured logger (console.* is stripped in production; defaultLogger
          // reaches the exportable logs the user can upload from the lock screen),
          // publish it to the global atom so the lock screen can show it
          // immediately on mount, and carry it on the thrown error so the raw
          // reason is never masked. (OK-56874)
          const rawMessage =
            (error as Error)?.message || 'DB open unknown error';
          defaultLogger.app.error.log(
            `[LocalDbIndexed] open failed: ${rawMessage}`,
          );
          void localDbOpenErrorAtom.set({ errorMessage: rawMessage });
          const failure = new LocalDbOpenError({
            message: rawMessage,
            cause: error,
          });
          if (platformEnv.isDesktop && !forReset) {
            reportDesktopIndexedDbStartupFault(
              indexedDBUtils.buildDbName(bucketName),
              'open',
              error,
            );
            inheritDesktopIndexedDbStartupFault(failure, error);
          }
          throw failure;
        }

        if (failed) indexed.close();
        else buckets[bucketName] = indexed;
      }),
    ).catch((error: unknown) => {
      closeBuckets();
      throw error;
    });
    if (process.env.NODE_ENV !== 'production') {
      appGlobals.$$indexedDBBuckets = buckets;
    }

    // add initial records to store

    const db = new IndexedDBAgent(buckets);
    if (forReset) return db;
    if (platformEnv.isDesktop) {
      try {
        await this.prepareDesktopWallet(db, buckets, existing);
        return db;
      } catch (error) {
        closeBuckets();
        throw error;
      }
    }
    try {
      await this._initDBRecords(db);
    } catch (error) {
      throw new OneKeyLocalError(
        `Failed to init db records: ${(error as Error)?.message}`,
      );
    }

    try {
      // A timed-out reset must not turn a leftover backup into the live wallet.
      if (await isWalletMigrationBlockedByReset()) return db;
      const checkMigratedResult: ICheckCurrentDBIsMigratedToBucketResult =
        await indexedToBucketsMigration.checkCurrentDBIsMigrated({
          buckets,
        });
      if (checkMigratedResult) {
        try {
          await indexedToBucketsMigration.migrateOneKeyV5LegacyDBToBucket(
            checkMigratedResult,
          );
        } catch (error) {
          console.error(
            'migrateOneKeyV5LegacyDBToBucket ERROR: ',
            error,
            checkMigratedResult,
          );
        }
        try {
          await indexedToBucketsMigration.migrateBackupedDataToBucket(
            checkMigratedResult,
          );
        } catch (error) {
          console.error(
            'migrateBackupedDataToBucket ERROR: ',
            error,
            checkMigratedResult,
          );
        }

        globalThis.$indexedDBIsMigratedToBucket = checkMigratedResult;
      }
    } catch (error) {
      console.error('checkCurrentDBIsMigrated ERROR: ', error);
    }

    return db;
  }

  private async prepareDesktopWallet(
    db: IndexedDBAgent,
    buckets: IIndexedBucketsMap,
    existing: Set<EIndexedDBBucketNames>,
  ) {
    const { account, address, archive, backupAccount } = EIndexedDBBucketNames;
    const primary = buckets[account];
    const hasRows = async (
      bucket: EIndexedDBBucketNames,
      stores: ELocalDBStoreNames[],
    ) =>
      (
        await Promise.all(stores.map((store) => buckets[bucket].count(store)))
      ).some(Boolean);
    const context = await primary.get(
      ELocalDBStoreNames.Context,
      DB_MAIN_CONTEXT_ID,
    );
    const blocked = await isWalletMigrationBlockedByReset();
    if (
      !context &&
      (await hasRows(account, INDEXED_DB_BUCKET_PRESET_STORE_NAMES[account]))
    ) {
      throw new DOMException(
        'Wallet context is missing',
        'WalletBucketMissing',
      );
    }
    // A completed reset fences old sources, not initialization of an empty DB.
    // Leave backup import to the existing user-confirmed onboarding action.
    const empty = !context || context.verifyString === DEFAULT_VERIFY_STRING;
    const inspect = empty && !blocked;
    const backup =
      inspect &&
      (await hasRows(
        backupAccount,
        INDEXED_DB_BUCKET_PRESET_STORE_NAMES[account],
      ));
    if (
      !context &&
      !blocked &&
      !backup &&
      (existing.has(address) || existing.has(archive)) &&
      ((await hasRows(
        address,
        INDEXED_DB_BUCKET_PRESET_STORE_NAMES[address],
      )) ||
        (await hasRows(archive, INDEXED_DB_BUCKET_PRESET_STORE_NAMES[archive])))
    ) {
      throw new DOMException(
        'Primary wallet is missing',
        'WalletBucketMissing',
      );
    }
    await this._initDBRecords(db);
    if (blocked) return;
    const state = await indexedToBucketsMigration.checkCurrentDBIsMigrated({
      buckets,
    });
    if (!state.isMigrated && !backup) {
      await indexedToBucketsMigration.migrateOneKeyV5LegacyDBToBucket(state);
    }
    globalThis.$indexedDBIsMigratedToBucket = state;
  }

  private async _addSingletonWalletRecord({
    walletStore,
    walletId,
  }: {
    walletStore: IndexedDBObjectStorePromised<
      IIndexedDBSchemaMap,
      ELocalDBStoreNames.Wallet[],
      ELocalDBStoreNames.Wallet,
      'readwrite'
    >;
    walletId: IDBWalletIdSingleton;
  }) {
    await this._getOrAddRecord(
      walletStore,
      this.buildSingletonWalletRecord({
        walletId,
      }),
    );
  }

  private async _initDBRecords(db: IndexedDBAgent) {
    const { tx, dbTx } = await db._buildTransactionAndStores({
      bucketName: EIndexedDBBucketNames.account,
      alwaysCreate: true,
    });
    if (!tx.stores) {
      throw new OneKeyLocalError('tx.stores is undefined');
    }
    const { Context: contextStore, Wallet: walletStore } = tx.stores;
    await Promise.all([
      this._getOrAddRecord(contextStore, {
        id: DB_MAIN_CONTEXT_ID,
        nextHD: 1,
        nextWalletNo: 1,
        verifyString: DEFAULT_VERIFY_STRING,
        localSecretEnvelopeCredentialMigrated: false,
        localSecretEnvelopeCredentialMigratedTargetVersion: 0,
        localSecretEnvelopeCredentialMigrationLastScannedCredentialId: '',
        backupUUID: generateUUID(),
        nextSignatureMessageId: 1,
        nextSignatureTransactionId: 1,
        nextConnectedSiteId: 1,
      }),
      this._addSingletonWalletRecord({
        walletStore,
        walletId: WALLET_TYPE_IMPORTED,
      }),
      this._addSingletonWalletRecord({
        walletStore,
        walletId: WALLET_TYPE_WATCHING,
      }),
      this._addSingletonWalletRecord({
        walletStore,
        walletId: WALLET_TYPE_EXTERNAL,
      }),
      dbTx.done,
    ]);
  }

  private _createObjectStoreAtVersionChange<
    T extends ELocalDBStoreNames,
  >(params: {
    db: IndexedDBPromised<IIndexedDBSchemaMap>;
    nativeDB: IDBDatabase;
    tx: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames>,
      'versionchange'
    >;
    storeName: T;
  }): IDBObjectStore {
    const { storeName, nativeDB } = params;
    return nativeDB.createObjectStore(storeName, { keyPath: 'id' });
  }

  private _getObjectStoreAtVersionChange<T extends ELocalDBStoreNames>(
    tx: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames>,
      'versionchange'
    >,
    storeName: T,
  ): IndexedDBObjectStorePromised<
    IIndexedDBSchemaMap,
    T[],
    T,
    'versionchange'
  > {
    const store = tx.objectStore(storeName);
    // @ts-ignore
    return store;
  }

  private _getOrCreateObjectStoreAtVersionChange<
    T extends ELocalDBStoreNames,
  >(params: {
    db: IndexedDBPromised<IIndexedDBSchemaMap>;
    nativeDB: IDBDatabase;
    tx: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames>,
      'versionchange'
    >;
    storeName: T;
    bucketName: EIndexedDBBucketNames;
  }):
    | IndexedDBObjectStorePromised<IIndexedDBSchemaMap, T[], T, 'versionchange'>
    | undefined {
    const { db, tx, storeName, bucketName, nativeDB } = params;
    const bucketNameFromStoreName =
      indexedDBUtils.getBucketNameByStoreName(storeName);

    if (
      bucketName === bucketNameFromStoreName ||
      bucketName === INDEXED_BUCKET_NAME_BACKUP_PREFIX + bucketNameFromStoreName
    ) {
      try {
        const store = this._getObjectStoreAtVersionChange(tx, storeName);
        // const dd = await store.get('');
        return store;
      } catch (error) {
        errorUtils.autoPrintErrorIgnore(error);

        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const createdStore = this._createObjectStoreAtVersionChange({
          db,
          nativeDB,
          tx,
          storeName,
        });
        const store = this._getObjectStoreAtVersionChange(tx, storeName);
        if (storeNameSupportCreatedAt.includes(storeName)) {
          // @ts-ignore
          store.createIndex('createdAt', 'createdAt', {
            unique: true,
          });
        }
        return store;
      }
    }

    return undefined;
  }

  private async _getOrAddRecord<T extends ELocalDBStoreNames>(
    store: IndexedDBObjectStorePromised<
      IIndexedDBSchemaMap,
      T[],
      T,
      'readwrite'
    >,
    record: IIndexedDBSchemaMap[T]['value'],
  ): Promise<IIndexedDBSchemaMap[T]['value'] | undefined> {
    /* get store like this
    const store = this._getOrCreateObjectStore(
      db,
      ELocalDBStoreNames.context,
    );
    */
    const recordId = record.id;
    let existsRecord = await store.get(recordId);
    if (isNil(existsRecord)) {
      await store.add(record);
      existsRecord = await store.get(recordId);
    }
    return existsRecord;
  }

  // ---------------------------------------------- base methods

  // ---------------------------------------------- public methods

  async deleteIndexedDb(options?: ILocalDBResetOptions) {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: async () => {
        if (this.resetDbPromise) {
          const opened = await this.resetDbPromise.catch(() => undefined);
          this.resetDbPromise = undefined;
          if (opened) {
            for (const bucket of Object.values(EIndexedDBBucketNames)) {
              opened.getIndexedByBucketName(bucket).close();
            }
          }
        }
        const bucketNames = Object.values(EIndexedDBBucketNames);
        const storageBuckets = (globalThis.navigator as INavigator | undefined)
          ?.storageBuckets;
        const pending = new Map<string, number>();
        // Observe delayed databases without changing their cleanup outcome.
        const timer = options
          ? setTimeout(() => {
              for (const [name, start] of pending) {
                options.onBucketStage(name, 'timeout', {
                  elapsedMs: Date.now() - start,
                  deadlineMs: options.reportAfterMs,
                });
              }
            }, options.reportAfterMs)
          : undefined;
        const results = await Promise.allSettled(
          bucketNames.map(async (bucketName) => {
            const name = storageBuckets
              ? bucketName
              : indexedDBUtils.buildDbName(bucketName);
            const start = Date.now();
            pending.set(name, start);
            const log = (
              event: Parameters<ILocalDBResetOptions['onBucketStage']>[1],
            ) =>
              options?.onBucketStage(name, event, {
                elapsedMs: Date.now() - start,
              });
            try {
              if (options?.canClear?.() === false) {
                log('timeout');
                return;
              }
              log('start');
              if (storageBuckets) {
                // Whole-bucket deletion closes the browser's bucket
                // connections. Do not open or individually delete its IDB first.
                await storageBuckets.delete(bucketName);
              } else {
                await IndexedDBPromised.clearDatabaseForReset(
                  globalThis.indexedDB,
                  name,
                  () => log('blocked'),
                  options?.canClear,
                );
              }
              if (options?.canClear?.() !== false) log('cleared');
            } catch (error) {
              log('failed');
              throw error;
            } finally {
              pending.delete(name);
            }
          }),
        );
        clearTimeout(timer);
        const failedIndex = results.findIndex(
          (result) => result.status === 'rejected',
        );
        if (failedIndex >= 0) {
          throw new OneKeyLocalError(
            `Unable to erase wallet database bucket ${bucketNames[failedIndex]}`,
          );
        }
      },
      onBlocked: () => undefined,
    });
  }
}
