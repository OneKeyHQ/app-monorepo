import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  classifyStorageError,
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { type IInstanceMetaBackup } from '@onekeyhq/shared/types/desktop';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES,
  LEGACY_INDEXED_DB_NAME,
  desktopPrimaryWalletStores,
} from '../../dbs/local/consts';
import { runWithDesktopArchiveLock } from '../../dbs/local/desktopArchiveLock';
import {
  lockDesktopBackupRestoreSession,
  prepareDesktopBackupRestoreArchive,
  resumeDesktopBackupRestore,
  validateDesktopBackupPasswordVerification,
  validateDesktopWalletBucketMarker,
  withoutDesktopBackupRestoreReceipt,
  writeDesktopBackupRestoreReceipt,
} from '../../dbs/local/indexed/desktopBackupRestore';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import legacyIndexedDb from '../../migrations/indexedToBucketsMigration/legacyIndexedDb';
import { migrateAccountBucketRecords } from '../../migrations/indexedToBucketsMigration/migrateRecordsFn';
import {
  desktopBackupRestorePendingAtom,
  passwordAtom,
  settingsPersistAtom,
} from '../../states/jotai/atoms';
import {
  preflightDesktopBackupPasswordState,
  publishDesktopRestoredPasswordState,
} from '../../states/jotai/jotaiStorage';
import {
  authorizeDesktopBackupRestore,
  clearWalletMigrationBlock,
  readAppResetMarker,
  runWithAppResetLock,
} from '../appResetState';
import ServiceBase from '../ServiceBase';

import dbBackupTools from './dbBackupTools';

import type { IndexedDBAgent } from '../../dbs/local/indexed/IndexedDBAgent';
import type { LocalDbIndexedBase } from '../../dbs/local/indexed/LocalDbIndexedBase';
import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBContext,
  IDBCredential,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
  IIndexedBucketsMap,
  IIndexedDBSchemaMap,
} from '../../dbs/local/types';
import type { ISimpleDBAppStatus } from '../../dbs/simple/entity/SimpleDbEntityAppStatus';
import type { IDBPTransaction, StoreNames } from 'idb';

type IRestoreStore = StoreNames<IIndexedDBSchemaMap>;

type IBackupAccountSnapshot = {
  cloudSyncItem: IDBCloudSyncItem[];
  context: IDBContext[];
  credential: IDBCredential[];
  device: IDBDevice[];
  indexedAccount: IDBIndexedAccount[];
  wallet: IDBWallet[];
  account: IDBAccount[];
};

function isWalletDataPopulated({
  accountCount,
  indexedAccountCount,
  walletCount,
  deviceCount,
  credentialCount,
  context,
}: {
  accountCount: number;
  indexedAccountCount: number;
  walletCount: number;
  deviceCount: number;
  credentialCount: number;
  context: IDBContext | undefined;
}): boolean {
  return (
    deviceCount > 0 ||
    walletCount > 3 ||
    credentialCount > 0 ||
    accountCount > 0 ||
    indexedAccountCount > 0 ||
    Boolean(
      context?.verifyString && context.verifyString !== DEFAULT_VERIFY_STRING,
    ) ||
    Boolean(context?.nextHD && context.nextHD > 1) ||
    Boolean(context?.nextWalletNo && context.nextWalletNo > 1)
  );
}

async function hasValidWalletData(
  reader: {
    count: (store: ELocalDBStoreNames) => Promise<number>;
    getContext: () => Promise<IDBContext | undefined>;
  },
  checkDesktopPrimary = false,
): Promise<boolean> {
  const [
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
    derivationCount,
  ] = await Promise.all([
    reader.count(ELocalDBStoreNames.Account),
    reader.count(ELocalDBStoreNames.IndexedAccount),
    reader.count(ELocalDBStoreNames.Wallet),
    reader.count(ELocalDBStoreNames.Device),
    reader.count(ELocalDBStoreNames.Credential),
    reader.getContext(),
    checkDesktopPrimary
      ? reader.count(ELocalDBStoreNames.AccountDerivation)
      : 0,
  ]);
  if (
    derivationCount > 0 ||
    (checkDesktopPrimary &&
      context &&
      Object.hasOwn(context, 'desktopBackupRestoreReceipt'))
  ) {
    return true;
  }

  return isWalletDataPopulated({
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
  });
}

function hasValidWalletDataInSnapshot(
  snapshot: IBackupAccountSnapshot,
): boolean {
  const mainContext = snapshot.context.find(
    (item) => item.id === DB_MAIN_CONTEXT_ID,
  );
  return isWalletDataPopulated({
    accountCount: snapshot.account.length,
    indexedAccountCount: snapshot.indexedAccount.length,
    walletCount: snapshot.wallet.length,
    deviceCount: snapshot.device.length,
    credentialCount: snapshot.credential.length,
    context: mainContext,
  });
}

function readBackupSnapshotRows(snapshot: IBackupAccountSnapshot) {
  const rows: Partial<
    Record<
      ELocalDBStoreNames,
      IIndexedDBSchemaMap[ELocalDBStoreNames]['value'][]
    >
  > = {
    [ELocalDBStoreNames.Account]: snapshot.account,
    [ELocalDBStoreNames.CloudSyncItem]: snapshot.cloudSyncItem,
    [ELocalDBStoreNames.Context]: snapshot.context,
    [ELocalDBStoreNames.Credential]: snapshot.credential,
    [ELocalDBStoreNames.Device]: snapshot.device,
    [ELocalDBStoreNames.IndexedAccount]: snapshot.indexedAccount,
    [ELocalDBStoreNames.Wallet]: snapshot.wallet,
  };
  return (store: ELocalDBStoreNames) => rows[store] ?? [];
}

async function readBackupAccountSnapshot(
  backupAccountBucket: IndexedDBPromised<IIndexedDBSchemaMap>,
): Promise<IBackupAccountSnapshot> {
  let cloudSyncItem: IDBCloudSyncItem[];
  let account: IDBAccount[];
  let rawCredentials: IDBCredential[];
  let device: IDBDevice[];
  let wallet: IDBWallet[];
  let indexedAccount: IDBIndexedAccount[];
  let context: IDBContext[];

  if (typeof backupAccountBucket.transactionAsync === 'function') {
    const readTx = await backupAccountBucket.transactionAsync(
      INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
      'readonly',
    );
    [
      cloudSyncItem,
      account,
      rawCredentials,
      device,
      wallet,
      indexedAccount,
      context,
    ] = await Promise.all([
      readTx.objectStore(ELocalDBStoreNames.CloudSyncItem).getAll(),
      readTx.objectStore(ELocalDBStoreNames.Account).getAll(),
      readTx.objectStore(ELocalDBStoreNames.Credential).getAll(),
      readTx.objectStore(ELocalDBStoreNames.Device).getAll(),
      readTx.objectStore(ELocalDBStoreNames.Wallet).getAll(),
      readTx.objectStore(ELocalDBStoreNames.IndexedAccount).getAll(),
      readTx.objectStore(ELocalDBStoreNames.Context).getAll(),
    ]);
    await readTx.done;
  } else {
    [
      cloudSyncItem,
      account,
      rawCredentials,
      device,
      wallet,
      indexedAccount,
      context,
    ] = await Promise.all([
      backupAccountBucket.getAll(ELocalDBStoreNames.CloudSyncItem),
      backupAccountBucket.getAll(ELocalDBStoreNames.Account),
      backupAccountBucket.getAll(ELocalDBStoreNames.Credential),
      backupAccountBucket.getAll(ELocalDBStoreNames.Device),
      backupAccountBucket.getAll(ELocalDBStoreNames.Wallet),
      backupAccountBucket.getAll(ELocalDBStoreNames.IndexedAccount),
      backupAccountBucket.getAll(ELocalDBStoreNames.Context),
    ]);
  }

  const credential = rawCredentials.filter(
    (item) =>
      !accountUtils.isHyperLiquidAgentCredentialId({
        credentialId: item.id,
      }),
  );

  return {
    cloudSyncItem,
    context: context.map(withoutDesktopBackupRestoreReceipt),
    credential,
    device,
    indexedAccount,
    wallet,
    account,
  };
}

function hasValidWalletDataInBucket(
  bucket: IndexedDBPromised<IIndexedDBSchemaMap>,
  checkDesktopPrimary = false,
): Promise<boolean> {
  return hasValidWalletData(
    {
      count: (store) => bucket.count(store),
      getContext: () =>
        bucket.get(ELocalDBStoreNames.Context, DB_MAIN_CONTEXT_ID),
    },
    checkDesktopPrimary,
  );
}

function hasValidWalletDataInTx<Stores extends IRestoreStore[]>(
  tx: IDBPTransaction<IIndexedDBSchemaMap, Stores, 'readwrite'>,
  checkDesktopPrimary: boolean,
): Promise<boolean> {
  return hasValidWalletData(
    {
      count: (store) => tx.objectStore(store).count(),
      getContext: () =>
        tx.objectStore(ELocalDBStoreNames.Context).get(DB_MAIN_CONTEXT_ID),
    },
    checkDesktopPrimary,
  );
}

@backgroundClass()
class ServiceDBBackup extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  canBackup() {
    return Boolean(
      platformEnv.isExtension || platformEnv.isDesktop || platformEnv.isWeb,
    );
  }

  @backgroundMethod()
  async removeBackupHDWallet({ walletId }: { walletId: string }) {
    if (!this.canBackup()) {
      return;
    }
    const isHdWallet = accountUtils.isHdWallet({ walletId });
    if (!isHdWallet) {
      return;
    }
    try {
      const nativeDb = (await this.backgroundApi.localDb
        .readyDb) as IndexedDBAgent;
      const backupDB = nativeDb.getIndexedByBucketName(
        EIndexedDBBucketNames.backupAccount,
      );

      // Deletes free space, so they stay allowed while the disk-full guard
      // is raised.
      const createBackupTx = () =>
        backupDB.transactionAsync(
          INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
          'readwrite',
          { allowWhenStorageFull: true },
        );

      try {
        const backupTx = await createBackupTx();
        await backupTx.objectStore(ELocalDBStoreNames.Wallet)?.delete(walletId);
      } catch (error) {
        console.error('ServiceDBBackup removeBackupHDWallet error', error);
      }

      try {
        const backupTx = await createBackupTx();
        await backupTx
          .objectStore(ELocalDBStoreNames.Credential)
          ?.delete(walletId);
      } catch (error) {
        console.error('ServiceDBBackup removeBackupHDWallet error', error);
      }
    } catch (error) {
      console.error('ServiceDBBackup removeBackupHDWallet error', error);
    }

    try {
      await legacyIndexedDb.delete(ELocalDBStoreNames.Wallet, walletId);
    } catch (error) {
      console.error('ServiceDBBackup removeBackupHDWallet error', error);
    }

    try {
      await legacyIndexedDb.delete(ELocalDBStoreNames.Credential, walletId);
    } catch (error) {
      console.error('ServiceDBBackup removeBackupHDWallet error', error);
    }
  }

  @backgroundMethod()
  async removeBackupImportedAccount({ accountId }: { accountId: string }) {
    if (!this.canBackup()) {
      return;
    }
    const isImportedAccount = accountUtils.isImportedAccount({ accountId });
    if (!isImportedAccount) {
      return;
    }
    try {
      const nativeDb = (await this.backgroundApi.localDb
        .readyDb) as IndexedDBAgent;
      const backupDB = nativeDb.getIndexedByBucketName(
        EIndexedDBBucketNames.backupAccount,
      );

      // Deletes free space, so they stay allowed while the disk-full guard
      // is raised.
      const createBackupTx = () =>
        backupDB.transactionAsync(
          INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
          'readwrite',
          { allowWhenStorageFull: true },
        );

      try {
        const backupTx = await createBackupTx();
        await backupTx
          .objectStore(ELocalDBStoreNames.Account)
          ?.delete(accountId);
      } catch (error) {
        console.error(
          'ServiceDBBackup removeBackupImportedAccount error',
          error,
        );
      }

      try {
        const backupTx = await createBackupTx();
        await backupTx
          .objectStore(ELocalDBStoreNames.Credential)
          ?.delete(accountId);
      } catch (error) {
        console.error(
          'ServiceDBBackup removeBackupImportedAccount error',
          error,
        );
      }
    } catch (error) {
      console.error('ServiceDBBackup removeBackupImportedAccount error', error);
    }

    try {
      await legacyIndexedDb.delete(ELocalDBStoreNames.Account, accountId);
    } catch (error) {
      console.error('ServiceDBBackup removeBackupImportedAccount error', error);
    }

    try {
      await legacyIndexedDb.delete(ELocalDBStoreNames.Credential, accountId);
    } catch (error) {
      console.error('ServiceDBBackup removeBackupImportedAccount error', error);
    }
  }

  @backgroundMethod()
  async removeBackupHyperLiquidAgentCredentials({
    credentialIds,
  }: {
    credentialIds?: string[];
  } = {}): Promise<boolean> {
    if (!this.canBackup()) {
      // No backup DB exists on this platform, so there is nothing to clean.
      return true;
    }

    const credentialIdSet = credentialIds?.length
      ? new Set(credentialIds)
      : undefined;
    const shouldRemove = (credentialId: string) =>
      accountUtils.isHyperLiquidAgentCredentialId({ credentialId }) &&
      (!credentialIdSet || credentialIdSet.has(credentialId));

    let cleaned = true;

    try {
      const nativeDb = (await this.backgroundApi.localDb
        .readyDb) as IndexedDBAgent;
      const backupDB = nativeDb.getIndexedByBucketName(
        EIndexedDBBucketNames.backupAccount,
      );
      const backupCredentials: IDBCredential[] = await backupDB.getAll(
        ELocalDBStoreNames.Credential,
      );
      const credentialIdsToRemove = backupCredentials
        .map((credential) => credential.id)
        .filter(shouldRemove);

      if (credentialIdsToRemove.length) {
        // Deletes free space, so they stay allowed while the disk-full guard
        // is raised.
        const backupTx = await backupDB.transactionAsync(
          INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
          'readwrite',
          { allowWhenStorageFull: true },
        );
        const credentialStore = backupTx.objectStore(
          ELocalDBStoreNames.Credential,
        );
        await Promise.all(
          credentialIdsToRemove.map((credentialId) =>
            credentialStore?.delete(credentialId),
          ),
        );
      }
    } catch {
      cleaned = false;
      defaultLogger.app.error.log(
        'Bucket backup HyperLiquid credential cleanup failed',
      );
    }

    try {
      // HyperLiquid agent credentials were introduced after bucket storage,
      // so this legacy-DB branch is defensive cleanup, not a migration path.
      const legacyCredentials = await legacyIndexedDb.getAll(
        ELocalDBStoreNames.Credential,
      );
      const credentialIdsToRemove = legacyCredentials
        .map((credential) => credential.id)
        .filter(shouldRemove);
      await Promise.all(
        credentialIdsToRemove.map((credentialId) =>
          legacyIndexedDb.delete(ELocalDBStoreNames.Credential, credentialId),
        ),
      );
    } catch {
      cleaned = false;
      defaultLogger.app.error.log(
        'Legacy backup HyperLiquid credential cleanup failed',
      );
    }

    return cleaned;
  }

  _backupDatabaseDailyPromise: Promise<void> | undefined;

  @backgroundMethod()
  async backupDatabaseDaily(): Promise<void> {
    // Concurrency guard. The daily backup can be triggered concurrently from two
    // places — the Home daily hook (NotificationRegisterDaily) and the
    // pre-migration step in LocalDbBase.runPostPasswordVerifiedLazyUpgrade — so
    // share a single in-flight run to avoid double-writing the backup bucket.
    if (this._backupDatabaseDailyPromise) {
      return this._backupDatabaseDailyPromise;
    }
    this._backupDatabaseDailyPromise = (async () => {
      try {
        await this._backupDatabaseDaily();
      } finally {
        this._backupDatabaseDailyPromise = undefined;
      }
    })();
    return this._backupDatabaseDailyPromise;
  }

  async _backupDatabaseDaily(): Promise<void> {
    if (!this.canBackup()) {
      return;
    }

    // Data-safety gate. The daily backup overwrites the previous backup bucket
    // in place (migrateRecords uses put-by-id, see migrateRecordsFn.ts), so
    // snapshotting a primary DB that the user cannot decrypt would replace the
    // last good backup with unrecoverable data. Require ALL of:
    //   1. the app is unlocked (the unlock flow completed successfully), and
    //   2. a password is held in memory.
    // If the user cannot unlock (e.g. a corrupt master credential), unLock stays
    // false / no password is cached, so we skip the backup and preserve the
    // previous good backup instead of overwriting it. The LSE migration runs
    // this backup once BEFORE it mutates credentials (see
    // LocalDbBase.runPostPasswordVerifiedLazyUpgrade) so a pre-LSE snapshot
    // survives as a recovery net if the LSE upgrade is faulty; we never force a
    // backup AFTER migration, which would overwrite that net. Each early return
    // skips WITHOUT touching lastDBBackupTime, so a skipped attempt does not
    // consume the 24h window and will be retried.
    const { unLock } = await passwordAtom.get();
    if (!unLock) {
      return;
    }
    const hasCachedPassword =
      await this.backgroundApi.servicePassword.hasCachedPassword();
    if (!hasCachedPassword) {
      return;
    }

    // At most once per 24h: the daily trigger fires on every Home focus, so this
    // throttles repeated full backups (performance).
    const appStatus = await this.backgroundApi.simpleDb.appStatus.getRawData();
    if (
      appStatus?.lastDBBackupTime &&
      Date.now() - appStatus.lastDBBackupTime <
        timerUtils.getTimeDurationMs({
          hour: 24,
        })
    ) {
      return;
    }

    // backup instance meta
    try {
      const settings = await settingsPersistAtom.get();
      const instanceMeta: IInstanceMetaBackup = {
        instanceId: settings.instanceId,
        sensitiveEncodeKey: settings.sensitiveEncodeKey,
        instanceIdBackup: settings.instanceIdBackup,
      };

      await dbBackupTools.backupInstanceMeta(instanceMeta);
    } catch (error) {
      console.error('ServiceDBBackup backup instance meta error', error);
    }

    // backup accounts db
    try {
      const nativeDb = (await this.backgroundApi.localDb
        .readyDb) as IndexedDBAgent;

      const db = nativeDb.getIndexedByBucketName(EIndexedDBBucketNames.account);

      const backupDB = nativeDb.getIndexedByBucketName(
        EIndexedDBBucketNames.backupAccount,
      );

      const cloudSyncItems: IDBCloudSyncItem[] = await db.getAll(
        ELocalDBStoreNames.CloudSyncItem,
      );

      const accounts: IDBAccount[] = await db.getAll(
        ELocalDBStoreNames.Account,
      );

      const credentials: IDBCredential[] = (
        await db.getAll(ELocalDBStoreNames.Credential)
      ).filter(
        (credential) =>
          !accountUtils.isHyperLiquidAgentCredentialId({
            credentialId: credential.id,
          }),
      );

      const devices: IDBDevice[] = await db.getAll(ELocalDBStoreNames.Device);

      const wallets: IDBWallet[] = await db.getAll(ELocalDBStoreNames.Wallet);

      const indexedAccounts: IDBIndexedAccount[] = await db.getAll(
        ELocalDBStoreNames.IndexedAccount,
      );

      const contexts: IDBContext[] = await db.getAll(
        ELocalDBStoreNames.Context,
      );

      // Agent credentials are device-bound signing secrets and must never stay
      // in the recovery backup. Read the stale ids BEFORE opening backupTx: an
      // idb transaction auto-commits when unrelated promises are awaited.
      const staleAgentCredentialIds = (
        await backupDB.getAll(ELocalDBStoreNames.Credential)
      )
        .map((credential) => credential.id)
        .filter((credentialId) =>
          accountUtils.isHyperLiquidAgentCredentialId({ credentialId }),
        );

      const backupTx = await backupDB.transactionAsync(
        INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
        'readwrite',
      );

      // The scrub rides the snapshot transaction so a successful backup can
      // never leave stale agent rows, while a scrub problem can never block
      // the backup: a failed transaction rolls back everything and retries on
      // the existing 24h cadence. The deletes and the put-by-id snapshot touch
      // disjoint keys because the snapshot source already filters agent
      // credentials.
      const backupCredentialStore = backupTx.objectStore(
        ELocalDBStoreNames.Credential,
      );
      await Promise.all([
        migrateAccountBucketRecords({
          tx: backupTx,
          records: {
            cloudSyncItem: cloudSyncItems,
            context: contexts,
            credential: credentials,
            device: devices,
            indexedAccount: indexedAccounts,
            wallet: wallets,
            account: accounts,
          },
        }),
        ...staleAgentCredentialIds.map((credentialId) =>
          backupCredentialStore?.delete(credentialId),
        ),
      ]);
    } catch (error) {
      // TODO log error
      console.error('ServiceDBBackup backupDatabase error', error);
    } finally {
      await this.backgroundApi.simpleDb.appStatus.setRawData(
        (prev): ISimpleDBAppStatus => ({
          ...prev,
          lastDBBackupTime: Date.now(),
        }),
      );
    }
  }

  _forceRestoreFromLocalBackupPromise: Promise<boolean> | undefined;

  private async _getIndexedBucketsForLocalRestore(): Promise<
    IIndexedBucketsMap | undefined
  > {
    if (!this.canBackup() || platformEnv.isWebDappMode) {
      return undefined;
    }
    const runtimeEnvironment = await travelModeManager.getRuntimeEnvironment();
    if (runtimeEnvironment.profile.kind === 'travel-mode') {
      return undefined;
    }
    const nativeDb = (await this.backgroundApi.localDb
      .readyDb) as Partial<IndexedDBAgent>;
    return nativeDb?.buckets;
  }

  @backgroundMethod()
  async canRestoreFromLocalBackup(): Promise<boolean> {
    try {
      const buckets = await this._getIndexedBucketsForLocalRestore();
      if (!buckets) {
        return false;
      }
      if (await readAppResetMarker()) {
        return false;
      }
      const accountBucket = buckets[EIndexedDBBucketNames.account];
      const backupAccountBucket = buckets[EIndexedDBBucketNames.backupAccount];
      if (!accountBucket || !backupAccountBucket) {
        return false;
      }
      if (
        await hasValidWalletDataInBucket(accountBucket, platformEnv.isDesktop)
      ) {
        return false;
      }
      return await hasValidWalletDataInBucket(backupAccountBucket);
    } catch (error) {
      defaultLogger.app.error.log(
        `ServiceDBBackup canRestoreFromLocalBackup error: ${
          (error as Error)?.message || 'unknown'
        }`,
      );
      throw error;
    }
  }

  @backgroundMethod()
  async forceRestoreFromLocalBackup(): Promise<boolean> {
    if (this._forceRestoreFromLocalBackupPromise) {
      return this._forceRestoreFromLocalBackupPromise;
    }
    this._forceRestoreFromLocalBackupPromise = (async () => {
      try {
        return await this._forceRestoreFromLocalBackup();
      } finally {
        this._forceRestoreFromLocalBackupPromise = undefined;
      }
    })();
    return this._forceRestoreFromLocalBackupPromise;
  }

  private async _forceRestoreFromLocalBackup(): Promise<boolean> {
    const localDb = this.backgroundApi.localDb as Partial<LocalDbIndexedBase>;
    const startupRecovery =
      platformEnv.isDesktop && localDb.needsDesktopBackupConfirmation;
    let stage:
      | 'ready_buckets'
      | 'reset_lock'
      | 'precheck'
      | 'read_backup'
      | 'lock_session'
      | 'prepare_auxiliary'
      | 'commit_primary'
      | 'post_commit_cleanup' = 'ready_buckets';
    let committed = false;
    const logFailure = (step: string, error: unknown) => {
      defaultLogger.app.error.log(
        `ServiceDBBackup forceRestoreFromLocalBackup ${step}: ${JSON.stringify({
          stage,
          committed,
          category: classifyStorageError(error),
        })}`,
      );
    };

    const restoreUnderLock = async (readyBuckets?: IIndexedBucketsMap) => {
      stage = 'precheck';
      let runtimeRestorePending = false;
      let temporaryBuckets: IIndexedBucketsMap | undefined;
      const closeTemporaryBuckets = () => {
        if (temporaryBuckets) {
          Object.values(temporaryBuckets).forEach((bucket) => bucket.close());
          temporaryBuckets = undefined;
        }
      };
      const restartAfterRestore = async () => {
        closeTemporaryBuckets();
        try {
          await this.backgroundApi.serviceApp.restartApp({
            mode: EAppRestartMode.All,
            reason: 'serviceDBBackup.forceRestoreFromLocalBackup',
          });
        } catch (error) {
          if (platformEnv.isDesktop && committed) {
            reportDesktopIndexedDbStartupFault(
              'desktop-profile',
              'reload',
              error,
            );
          }
          throw error;
        }
      };
      const finishOnboardingRestore = async () => {
        let failure: unknown;
        try {
          await passwordAtom.set((prev) => ({ ...prev, unLock: false }));
        } catch (error) {
          failure = error;
          logFailure('relockPasswordAtom', error);
        }
        try {
          await this.backgroundApi.serviceOnboarding.isOnboardingDone();
        } catch (error) {
          failure ??= error;
          logFailure('updateOnboardingStatus', error);
        }
        return failure;
      };
      try {
        const environment = await travelModeManager.getRuntimeEnvironment();
        if (
          !this.canBackup() ||
          platformEnv.isWebDappMode ||
          environment.profile.kind === 'travel-mode'
        ) {
          throw new OneKeyLocalError(
            'Local backup restore is not supported in the current environment.',
          );
        }

        if (resetUtils.getIsResetting() || (await readAppResetMarker())) {
          throw new OneKeyLocalError(
            'Cannot restore local backup while an app reset is still pending.',
          );
        }

        if (startupRecovery) {
          temporaryBuckets = await localDb.openDesktopBackupRestoreBuckets?.();
        }
        const buckets = temporaryBuckets ?? readyBuckets;
        const accountBucket = buckets?.[EIndexedDBBucketNames.account];
        const backupAccountBucket =
          buckets?.[EIndexedDBBucketNames.backupAccount];
        if (!buckets || !accountBucket || !backupAccountBucket) {
          throw new OneKeyLocalError(
            'Local backup restore buckets are not initialized.',
          );
        }

        const hasDesktopData = temporaryBuckets
          ? localDb.hasDesktopWalletData?.bind(localDb)
          : undefined;
        if (temporaryBuckets && !hasDesktopData) {
          throw new OneKeyLocalError('Desktop backup recovery is unavailable');
        }
        const protectRuntime = async () => {
          if (startupRecovery || runtimeRestorePending) return;
          await desktopBackupRestorePendingAtom.set(true);
          runtimeRestorePending = true;
          await passwordAtom.set((prev) => ({ ...prev, unLock: false }));
        };
        const finishDesktopRestore = async (sessionAlreadyLocked = false) => {
          let resumed: boolean;
          let restartForPasswordSync = false;
          try {
            resumed = await resumeDesktopBackupRestore(buckets, {
              deferReceiptCleanup: true,
              sessionAlreadyLocked,
              onReceiptFound: async () => {
                committed = true;
                stage = 'post_commit_cleanup';
                await protectRuntime();
              },
              onPasswordSync: startupRecovery
                ? undefined
                : publishDesktopRestoredPasswordState,
              onPasswordSyncFailure: (passwordProtected) => {
                restartForPasswordSync = !startupRecovery && !passwordProtected;
              },
            });
          } catch (error) {
            if (restartForPasswordSync) {
              await finishOnboardingRestore();
              await restartAfterRestore();
            }
            throw error;
          }
          if (!resumed) return false;
          const onboardingError = !startupRecovery
            ? await finishOnboardingRestore()
            : undefined;
          await restartAfterRestore();
          if (onboardingError) throw onboardingError;
          return true;
        };
        if (platformEnv.isDesktop && (await finishDesktopRestore()))
          return true;
        const hasPrimaryData = hasDesktopData
          ? await hasDesktopData(
              (store) => accountBucket.count(store),
              (store) => accountBucket.getAll(store),
            )
          : await hasValidWalletDataInBucket(
              accountBucket,
              platformEnv.isDesktop,
            );
        if (hasPrimaryData) {
          throw new OneKeyLocalError(
            'Primary wallet database is not empty; local backup restore aborted.',
          );
        }

        // Read a consistent backup snapshot before opening the primary write
        // transaction so no unrelated awaits run while the write transaction
        // is active.
        stage = 'read_backup';
        const backupSnapshot =
          await readBackupAccountSnapshot(backupAccountBucket);
        const snapshotRows = readBackupSnapshotRows(backupSnapshot);
        const hasBackupData = hasDesktopData
          ? await hasDesktopData(
              async (store) => snapshotRows(store).length,
              async (store) => snapshotRows(store),
            )
          : hasValidWalletDataInSnapshot(backupSnapshot);
        if (!hasBackupData) {
          throw new OneKeyLocalError('No valid local backup data found.');
        }

        const backupMainContext = backupSnapshot.context.find(
          (item) => item.id === DB_MAIN_CONTEXT_ID,
        );
        if (platformEnv.isDesktop) {
          validateDesktopBackupPasswordVerification(
            backupMainContext,
            backupSnapshot.credential.length,
          );
          await preflightDesktopBackupPasswordState();
        }
        const backupHasPassword = Boolean(
          backupMainContext?.verifyString &&
          backupMainContext.verifyString !== DEFAULT_VERIFY_STRING,
        );

        // Invalidate unlock state across runtimes before activating the
        // restored backup so a renderer reload or post-commit cleanup failure
        // cannot bypass the password lock.
        stage = 'lock_session';
        if (platformEnv.isDesktop) {
          await lockDesktopBackupRestoreSession();
          await protectRuntime();
        } else {
          await passwordAtom.set((prev) => ({
            ...prev,
            unLock: false,
          }));
        }

        const restoreId = platformEnv.isDesktop
          ? stringUtils.generateUUID()
          : undefined;
        await runWithDesktopArchiveLock(async () => {
          stage = 'prepare_auxiliary';
          const calibrateArchiveCounters = platformEnv.isDesktop
            ? await prepareDesktopBackupRestoreArchive(buckets)
            : undefined;

          // Intentionally bypasses wallet-migration-block upon explicit user
          // confirmation. Re-verify inside the same readwrite transaction to
          // guard against another tab creating or importing a wallet concurrently.
          stage = 'commit_primary';
          const writeMigrationMarker =
            temporaryBuckets &&
            accountBucket.objectStoreNames.contains(
              DESKTOP_LEGACY_MIGRATION_STORE,
            );
          const stores: IRestoreStore[] = restoreId
            ? [...desktopPrimaryWalletStores]
            : INDEXED_DB_BUCKET_PRESET_STORE_NAMES[
                EIndexedDBBucketNames.account
              ];
          if (writeMigrationMarker) stores.push(DESKTOP_LEGACY_MIGRATION_STORE);
          if (restoreId) await authorizeDesktopBackupRestore(restoreId);
          const tx = await accountBucket.transactionAsync(
            stores,
            'readwrite',
            platformEnv.isDesktop ? { durability: 'strict' } : undefined,
          );
          void tx.done.catch(() => undefined);
          try {
            const primaryChanged = hasDesktopData
              ? await hasDesktopData(
                  (store) => tx.objectStore(store).count(),
                  (store) => tx.objectStore(store).getAll(),
                )
              : await hasValidWalletDataInTx(tx, Boolean(restoreId));
            if (
              restoreId &&
              (environment.commands.isBlocked || resetUtils.getIsResetting())
            ) {
              throw new OneKeyLocalError(
                'Desktop backup recovery is unavailable',
              );
            }
            if (primaryChanged) {
              throw new OneKeyLocalError(
                'Primary wallet database is not empty; local backup restore aborted.',
              );
            }
            const contextStore = tx.objectStore(ELocalDBStoreNames.Context);
            const previousContext = calibrateArchiveCounters
              ? await contextStore.get(DB_MAIN_CONTEXT_ID)
              : undefined;
            await migrateAccountBucketRecords({
              tx,
              records: backupSnapshot,
              strict: true,
            });
            if (restoreId && calibrateArchiveCounters) {
              const buildInitialContext =
                localDb.buildInitialContext?.bind(localDb);
              if (!buildInitialContext) {
                throw new OneKeyLocalError(
                  'Desktop backup recovery is unavailable',
                );
              }
              const restoredContext =
                (await contextStore.get(DB_MAIN_CONTEXT_ID)) ??
                buildInitialContext();
              await contextStore.put(
                calibrateArchiveCounters(restoredContext, previousContext),
              );
              await writeDesktopBackupRestoreReceipt(
                tx,
                restoreId,
                buildInitialContext,
              );
            }
            if (writeMigrationMarker) {
              const progress = tx.objectStore(DESKTOP_LEGACY_MIGRATION_STORE);
              const existing = validateDesktopWalletBucketMarker(
                accountBucket,
                await progress.get(LEGACY_INDEXED_DB_NAME),
              );
              if (!existing) {
                await progress.add({
                  id: LEGACY_INDEXED_DB_NAME,
                  state: 'kept',
                });
              }
            }
          } catch (writeError) {
            try {
              tx.abort();
            } catch {
              // Transaction may already be aborted or inactive.
            }
            await tx.done.catch(() => undefined);
            throw writeError;
          }
          await tx.done;
          committed = true;
        });

        stage = 'post_commit_cleanup';
        if (restoreId) {
          if (!(await finishDesktopRestore(true))) {
            throw new DOMException(
              'Desktop backup restore receipt is missing',
              'InvalidStateError',
            );
          }
          return true;
        }
        let cleanupError: unknown;
        try {
          await clearWalletMigrationBlock();
        } catch {
          try {
            await clearWalletMigrationBlock();
          } catch (error) {
            cleanupError = error;
            logFailure('clearWalletMigrationBlock', error);
          }
        }

        const syncPassword = () =>
          this.backgroundApi.servicePassword.checkPasswordSet();
        try {
          await syncPassword();
        } catch (firstError) {
          reportDesktopIndexedDbFault(
            'desktop-profile',
            'backup-password-sync-retry',
            firstError,
          );
          try {
            await syncPassword();
          } catch (error) {
            logFailure('syncPassword', error);
            if (backupHasPassword) throw error;
            cleanupError ??= error;
          }
        }
        const onboardingError = await finishOnboardingRestore();
        cleanupError ??= onboardingError;
        await restartAfterRestore();

        if (cleanupError) {
          throw cleanupError;
        }
        return true;
      } finally {
        closeTemporaryBuckets();
        if (runtimeRestorePending && !committed) {
          await desktopBackupRestorePendingAtom.set(false);
        }
      }
    };

    try {
      // Regular startup also takes the reset lock. Join it before taking it here.
      const readyBuckets = startupRecovery
        ? undefined
        : await this._getIndexedBucketsForLocalRestore();
      stage = 'reset_lock';
      return await runWithAppResetLock(() => restoreUnderLock(readyBuckets));
    } catch (error) {
      logFailure('failed', error);
      throw error;
    }
  }
}

export default ServiceDBBackup;
