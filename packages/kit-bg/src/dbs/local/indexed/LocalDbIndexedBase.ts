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
  classifyStorageError,
  inheritDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  hasCurrentAccountData,
  initializeDesktopWalletStorage,
  validateDesktopBackupRestoreLayout,
} from '../../../migrations/indexedToBucketsMigration/desktopLegacyMigration';
import indexedToBucketsMigration from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import {
  isWalletMigrationBlockedByReset,
  ownsDesktopAppResetLock,
  prepareDesktopWalletBucketErasure,
  readAppResetMarker,
  readDesktopWalletLayoutCompleted,
  recordDesktopWalletErasure,
  runWithDesktopWalletErasureLock,
} from '../../../services/appResetState';
import { localDbOpenErrorAtom } from '../../../states/jotai/atoms/localDb';
import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_VERSION,
  getDesktopWalletBucketSchema,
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
  IDBContext,
  IDBWalletIdSingleton,
  IIndexedDBSchemaMap,
  ILocalDBAgent,
  ILocalDBResetOptions,
} from '../types';

const singletonWalletIds = [
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
  WALLET_TYPE_EXTERNAL,
] as const;

export abstract class LocalDbIndexedBase extends LocalDbBase {
  private realDbPromise: Promise<IndexedDBAgent> | undefined;

  private desktopResetDbPromise: Promise<IndexedDBAgent> | undefined;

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
    if (resetUtils.getIsResetting() && ownsDesktopAppResetLock()) {
      // The erasure path may need to read wallet IDs while holding the lock.
      // Do not join a regular open that could already be waiting for it.
      if (!this.desktopResetDbPromise) {
        const opening = this._openDb({ forDesktopReset: true }).catch(
          (error: unknown) => {
            if (this.desktopResetDbPromise === opening) {
              this.desktopResetDbPromise = undefined;
            }
            throw error;
          },
        );
        this.desktopResetDbPromise = opening;
      }
      return this.desktopResetDbPromise;
    }
    this.realDbPromise ??= this._openDb();
    return this.realDbPromise;
  }

  // ---------------------------------------------- private methods

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private _handleDbUpgrade(options: {
    createDesktopMigrationStore: boolean;
    bucketName: EIndexedDBBucketNames;
    db: IndexedDBPromised<IIndexedDBSchemaMap>;
    nativeDB: IDBDatabase;
    oldVersion: number;
    newVersion: number | null;
    transaction: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames | typeof DESKTOP_LEGACY_MIGRATION_STORE>,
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

    if (
      options.createDesktopMigrationStore &&
      !nativeDB.objectStoreNames.contains(DESKTOP_LEGACY_MIGRATION_STORE)
    ) {
      nativeDB.createObjectStore(DESKTOP_LEGACY_MIGRATION_STORE, {
        keyPath: 'id',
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

  private desktopBackupConfirmationRequired = false;

  get needsDesktopBackupConfirmation() {
    return this.desktopBackupConfirmationRequired;
  }

  async openDesktopBackupRestoreBuckets() {
    const environment = await travelModeManager.getRuntimeEnvironment();
    if (
      !platformEnv.isDesktop ||
      !this.desktopBackupConfirmationRequired ||
      !ownsDesktopAppResetLock() ||
      resetUtils.getIsResetting() ||
      environment.commands.isBlocked ||
      (await readAppResetMarker())
    ) {
      throw new OneKeyLocalError('Desktop backup recovery is unavailable');
    }
    const validateLayout =
      this.getWalletBucketSchema().migrationStore &&
      (await readDesktopWalletLayoutCompleted());
    const buckets = await this.openWalletBuckets(
      Object.values(EIndexedDBBucketNames),
      false,
    );
    try {
      if (validateLayout) await validateDesktopBackupRestoreLayout(buckets);
      return buckets;
    } catch (error) {
      Object.values(buckets).forEach((bucket) => bucket.close());
      throw error;
    }
  }

  private getDesktopInitialRecords() {
    return {
      context: this.buildInitialContext(),
      wallets: singletonWalletIds.map((walletId) =>
        this.buildSingletonWalletRecord({ walletId }),
      ),
    };
  }

  hasDesktopWalletData(
    read: Parameters<typeof hasCurrentAccountData>[0],
    getAll: Parameters<typeof hasCurrentAccountData>[1],
  ) {
    return hasCurrentAccountData(read, getAll, this.getDesktopInitialRecords());
  }

  private getWalletBucketSchema() {
    if (!platformEnv.isDesktop) {
      return { primaryVersion: INDEXED_DB_VERSION, migrationStore: false };
    }
    const schema = getDesktopWalletBucketSchema(globalThis.desktopApi);
    if (!schema.compatible) {
      const error = new DOMException(
        'The installed app cannot reopen this wallet schema',
        'VersionError',
      );
      reportDesktopIndexedDbStartupFault(
        indexedDBUtils.buildDbName(EIndexedDBBucketNames.account),
        'open',
        error,
      );
      throw error;
    }
    return schema;
  }

  private async openWalletBuckets<B extends EIndexedDBBucketNames>(
    bucketNames: readonly B[],
    reportStartup = true,
  ): Promise<Record<B, IndexedDBPromised<IIndexedDBSchemaMap>>> {
    const { primaryVersion, migrationStore } = this.getWalletBucketSchema();
    const buckets = {} as Record<B, IndexedDBPromised<IIndexedDBSchemaMap>>;
    // Open all IndexedDB buckets in parallel for faster DB initialization
    let openingFailed = false;
    await Promise.all(
      bucketNames.map(async (bucketName) => {
        const useDesktopVersion =
          migrationStore && bucketName !== EIndexedDBBucketNames.backupAccount;
        const indexed = new IndexedDBPromised<IIndexedDBSchemaMap>({
          bucketName,
          name: indexedDBUtils.buildDbName(bucketName),
          version: useDesktopVersion ? primaryVersion : INDEXED_DB_VERSION,
          upgrade: (params) => {
            return this._handleDbUpgrade({
              createDesktopMigrationStore: useDesktopVersion,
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
          if (!reportStartup) throw error;
          reportDesktopIndexedDbStartupFault(indexed.name, 'open', error);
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
          const openError = new LocalDbOpenError({
            message: rawMessage,
            cause: error,
          });
          inheritDesktopIndexedDbStartupFault(openError, error);
          throw openError;
        }

        if (openingFailed) {
          indexed.close();
          return;
        }
        buckets[bucketName] = indexed;
      }),
    ).catch((error: unknown) => {
      openingFailed = true;
      for (const bucketName of bucketNames) {
        buckets[bucketName]?.close();
      }
      throw error;
    });
    return buckets;
  }

  private async _openDb({
    forDesktopReset = false,
  }: { forDesktopReset?: boolean } = {}): Promise<IndexedDBAgent> {
    const buckets = await this.openWalletBuckets(
      Object.values(EIndexedDBBucketNames),
    );
    if (process.env.NODE_ENV !== 'production') {
      appGlobals.$$indexedDBBuckets = buckets;
    }

    const db = new IndexedDBAgent(buckets);
    if (forDesktopReset) return db;
    if (platformEnv.isDesktop) {
      try {
        await initializeDesktopWalletStorage({
          buckets,
          supportsDesktopLayout: this.getWalletBucketSchema().migrationStore,
          desktopInitialRecords: this.getDesktopInitialRecords(),
          initializeRecords: () => this._initDBRecords(db),
        });
      } catch (error) {
        this.desktopBackupConfirmationRequired =
          error instanceof DOMException &&
          error.name === 'WalletBackupConfirmationRequired';
        Object.values(buckets).forEach((bucket) => bucket.close());
        throw error;
      }
      return db;
    }

    try {
      await this._initDBRecords(db);
    } catch (error) {
      Object.values(buckets).forEach((bucket) => bucket.close());
      throw new OneKeyLocalError(
        `Failed to init db records: ${(error as Error)?.message}`,
      );
    }

    try {
      // A timed-out reset must not turn a leftover backup into the live wallet.
      if (await isWalletMigrationBlockedByReset()) return db;
      const checkMigratedResult: ICheckCurrentDBIsMigratedToBucketResult =
        await indexedToBucketsMigration.checkCurrentDBIsMigrated({ buckets });
      try {
        await indexedToBucketsMigration.migrateOneKeyV5LegacyDBToBucket(
          checkMigratedResult,
        );
      } catch (error) {
        defaultLogger.app.storage.storageOperationFailed({
          operation: 'migrateOneKeyV5LegacyDBToBucket',
          category: classifyStorageError(error),
        });
      }
      try {
        await indexedToBucketsMigration.migrateBackupedDataToBucket(
          checkMigratedResult,
        );
      } catch (error) {
        defaultLogger.app.storage.storageOperationFailed({
          operation: 'migrateBackupedDataToBucket',
          category: classifyStorageError(error),
        });
      }
      globalThis.$indexedDBIsMigratedToBucket = checkMigratedResult;
    } catch (error) {
      defaultLogger.app.storage.storageOperationFailed({
        operation: 'checkCurrentDBIsMigrated',
        category: classifyStorageError(error),
      });
    }

    return db;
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

  buildInitialContext(): IDBContext {
    return {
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
    };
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
      this._getOrAddRecord(contextStore, this.buildInitialContext()),
      ...singletonWalletIds.map((walletId) =>
        this._addSingletonWalletRecord({ walletStore, walletId }),
      ),
    ]);
    await dbTx.done;
  }

  private _createObjectStoreAtVersionChange<
    T extends ELocalDBStoreNames,
  >(params: {
    db: IndexedDBPromised<IIndexedDBSchemaMap>;
    nativeDB: IDBDatabase;
    tx: IndexedDBTransactionPromised<
      IIndexedDBSchemaMap,
      ArrayLike<ELocalDBStoreNames | typeof DESKTOP_LEGACY_MIGRATION_STORE>,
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
      ArrayLike<ELocalDBStoreNames | typeof DESKTOP_LEGACY_MIGRATION_STORE>,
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
      ArrayLike<ELocalDBStoreNames | typeof DESKTOP_LEGACY_MIGRATION_STORE>,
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
    const operationId = options?.desktopWalletErasureOperationId;
    const erase = async () => {
      if (
        operationId &&
        (await readAppResetMarker())?.operationId !== operationId
      ) {
        throw new OneKeyLocalError('The pending app reset has changed.');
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
            const prepared =
              operationId && bucketName !== EIndexedDBBucketNames.backupAccount
                ? await prepareDesktopWalletBucketErasure(
                    operationId,
                    bucketName,
                    storageBuckets,
                    options?.allowUnreadableDesktopWalletMarker,
                  ).catch((error: unknown) => {
                    defaultLogger.app.storage.storageOperationFailed({
                      operation: 'prepareWalletResetErasure',
                      category: classifyStorageError(error),
                    });
                    throw error;
                  })
                : false;
            if (options?.canClear?.() === false) {
              log('timeout');
              return;
            }
            let cleared = false;
            log('start');
            if (storageBuckets) {
              // Whole-bucket deletion closes the browser's bucket
              // connections. Erase at the bucket level.
              await storageBuckets.delete(bucketName);
              cleared = true;
            } else {
              await IndexedDBPromised.clearDatabaseForReset(
                globalThis.indexedDB,
                name,
                () => log('blocked'),
                options?.canClear,
                () => {
                  cleared = true;
                },
              );
            }
            if (
              operationId &&
              prepared &&
              cleared &&
              !(await recordDesktopWalletErasure(operationId, name))
            ) {
              throw new OneKeyLocalError('The pending app reset has changed.');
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
    };
    return environment.persistence.run({
      operation: () =>
        operationId ? runWithDesktopWalletErasureLock(erase) : erase(),
      onBlocked: () => undefined,
    });
  }
}
