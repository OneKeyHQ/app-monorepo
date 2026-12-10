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
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { type IInstanceMetaBackup } from '@onekeyhq/shared/types/desktop';

import { INDEXED_DB_BUCKET_PRESET_STORE_NAMES } from '../../dbs/local/consts';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import legacyIndexedDb from '../../migrations/indexedToBucketsMigration/legacyIndexedDb';
import { migrateAccountBucketRecords } from '../../migrations/indexedToBucketsMigration/migrateRecordsFn';
import { passwordAtom, settingsPersistAtom } from '../../states/jotai/atoms';
import {
  clearWalletMigrationBlock,
  readAppResetMarker,
  runWithAppResetLock,
} from '../appResetState';
import ServiceBase from '../ServiceBase';

import dbBackupTools from './dbBackupTools';

import type { IndexedDBAgent } from '../../dbs/local/indexed/IndexedDBAgent';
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
import type { IDBPTransaction } from 'idb';

type IAccountBucketSummary = {
  accountCount: number;
  indexedAccountCount: number;
  walletCount: number;
  deviceCount: number;
  credentialCount: number;
  context: IDBContext | undefined;
};

function hasWalletDataFromSummary({
  accountCount,
  indexedAccountCount,
  walletCount,
  deviceCount,
  credentialCount,
  context,
}: IAccountBucketSummary): boolean {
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

export async function hasValidWalletDataInBucket(
  bucket: IndexedDBPromised<IIndexedDBSchemaMap>,
): Promise<boolean> {
  const [
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
  ] = await Promise.all([
    bucket.count(ELocalDBStoreNames.Account),
    bucket.count(ELocalDBStoreNames.IndexedAccount),
    bucket.count(ELocalDBStoreNames.Wallet),
    bucket.count(ELocalDBStoreNames.Device),
    bucket.count(ELocalDBStoreNames.Credential),
    bucket.get(ELocalDBStoreNames.Context, DB_MAIN_CONTEXT_ID),
  ]);

  return hasWalletDataFromSummary({
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
  });
}

async function hasValidWalletDataInTx(
  tx: IDBPTransaction<IIndexedDBSchemaMap, ELocalDBStoreNames[], 'readwrite'>,
): Promise<boolean> {
  const [
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
  ] = await Promise.all([
    tx.objectStore(ELocalDBStoreNames.Account).count(),
    tx.objectStore(ELocalDBStoreNames.IndexedAccount).count(),
    tx.objectStore(ELocalDBStoreNames.Wallet).count(),
    tx.objectStore(ELocalDBStoreNames.Device).count(),
    tx.objectStore(ELocalDBStoreNames.Credential).count(),
    tx.objectStore(ELocalDBStoreNames.Context).get(DB_MAIN_CONTEXT_ID),
  ]);

  return hasWalletDataFromSummary({
    accountCount,
    indexedAccountCount,
    walletCount,
    deviceCount,
    credentialCount,
    context,
  });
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
      if (await hasValidWalletDataInBucket(accountBucket)) {
        return false;
      }
      return await hasValidWalletDataInBucket(backupAccountBucket);
    } catch (error) {
      defaultLogger.app.error.log(
        `ServiceDBBackup canRestoreFromLocalBackup error: ${
          (error as Error)?.message || 'unknown'
        }`,
      );
      return false;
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
    return runWithAppResetLock(async () => {
      const buckets = await this._getIndexedBucketsForLocalRestore();
      if (!buckets) {
        throw new OneKeyLocalError(
          'Local backup restore is not supported in the current environment.',
        );
      }

      if (await readAppResetMarker()) {
        throw new OneKeyLocalError(
          'Cannot restore local backup while an app reset is still pending.',
        );
      }

      const accountBucket = buckets[EIndexedDBBucketNames.account];
      const backupAccountBucket = buckets[EIndexedDBBucketNames.backupAccount];
      if (!accountBucket || !backupAccountBucket) {
        throw new OneKeyLocalError(
          'Local backup restore buckets are not initialized.',
        );
      }

      if (await hasValidWalletDataInBucket(accountBucket)) {
        throw new OneKeyLocalError(
          'Primary wallet database is not empty; local backup restore aborted.',
        );
      }

      const hasBackup = await hasValidWalletDataInBucket(backupAccountBucket);
      if (!hasBackup) {
        throw new OneKeyLocalError('No valid local backup data found.');
      }

      // Read backup records before opening the primary write transaction so no
      // unrelated awaits run while the write transaction is active.
      const [
        cloudSyncItems,
        accounts,
        rawCredentials,
        devices,
        wallets,
        indexedAccounts,
        contexts,
      ] = await Promise.all([
        backupAccountBucket.getAll(ELocalDBStoreNames.CloudSyncItem),
        backupAccountBucket.getAll(ELocalDBStoreNames.Account),
        backupAccountBucket.getAll(ELocalDBStoreNames.Credential),
        backupAccountBucket.getAll(ELocalDBStoreNames.Device),
        backupAccountBucket.getAll(ELocalDBStoreNames.Wallet),
        backupAccountBucket.getAll(ELocalDBStoreNames.IndexedAccount),
        backupAccountBucket.getAll(ELocalDBStoreNames.Context),
      ]);
      const credentials = rawCredentials.filter(
        (credential) =>
          !accountUtils.isHyperLiquidAgentCredentialId({
            credentialId: credential.id,
          }),
      );

      // Invalidate Electron main-process unlock state before activating the
      // restored backup so a renderer reload cannot bypass the password lock.
      if (platformEnv.isDesktop) {
        const desktopSecurity = globalThis.desktopApiProxy?.security;
        if (!desktopSecurity) {
          throw new OneKeyLocalError(
            'Unable to invalidate desktop unlock session before restoring local backup.',
          );
        }
        await desktopSecurity.setAppSessionUnlocked(false);
      }

      // Intentionally bypasses wallet-migration-block upon explicit user
      // confirmation. Re-verify inside the same readwrite transaction to guard
      // against another tab creating or importing a wallet concurrently.
      const tx = await accountBucket.transactionAsync(
        INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
        'readwrite',
      );
      if (await hasValidWalletDataInTx(tx)) {
        tx.abort();
        void tx.done.catch(() => undefined);
        throw new OneKeyLocalError(
          'Primary wallet database is not empty; local backup restore aborted.',
        );
      }
      await migrateAccountBucketRecords({
        tx,
        records: {
          cloudSyncItem: cloudSyncItems,
          context: contexts,
          credential: credentials,
          device: devices,
          indexedAccount: indexedAccounts,
          wallet: wallets,
          account: accounts,
        },
      });
      await tx.done;

      await clearWalletMigrationBlock();

      // Sync persisted password flag and ensure the restored wallet stays locked until verified.
      await this.backgroundApi.servicePassword.checkPasswordSet();
      await passwordAtom.set((prev) => ({
        ...prev,
        unLock: false,
      }));
      await this.backgroundApi.serviceOnboarding.isOnboardingDone();

      await this.backgroundApi.serviceApp.restartApp({
        mode: EAppRestartMode.All,
        reason: 'serviceDBBackup.forceRestoreFromLocalBackup',
      });
      return true;
    });
  }
}

export default ServiceDBBackup;
