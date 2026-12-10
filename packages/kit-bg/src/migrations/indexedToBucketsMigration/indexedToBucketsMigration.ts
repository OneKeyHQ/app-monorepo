import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import {
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES,
  LEGACY_INDEXED_DB_NAME,
} from '../../dbs/local/consts';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';

import legacyIndexedDb from './legacyIndexedDb';
import {
  migrateAccountBucketRecords,
  migrateRecords,
} from './migrateRecordsFn';

import type { IMigrateRecordsResult } from './types';
import type {
  IDBAccount,
  IDBAddress,
  IDBCloudSyncItem,
  IDBConnectedSite,
  IDBContext,
  IDBCredential,
  IDBDevice,
  IDBIndexedAccount,
  IDBSignedMessage,
  IDBSignedTransaction,
  IDBWallet,
  IIndexedBucketsMap,
  IIndexedDBSchemaMap,
} from '../../dbs/local/types';

async function legacyDbExists(): Promise<boolean> {
  try {
    const databases = await globalThis.indexedDB.databases();
    return databases.some((db) => db.name === LEGACY_INDEXED_DB_NAME);
  } catch (_error) {
    return false;
  }
}

export type ICheckCurrentDBIsMigratedToBucketResult = {
  isMigrated: boolean;

  buckets: IIndexedBucketsMap;

  accountBucket: IndexedDBPromised<IIndexedDBSchemaMap>;
  backupAccountBucket: IndexedDBPromised<IIndexedDBSchemaMap>;
  addressBucket: IndexedDBPromised<IIndexedDBSchemaMap>;
  archiveBucket: IndexedDBPromised<IIndexedDBSchemaMap>;

  accountCount: number;
  walletCount: number;
  contextCount: number;
  context: IDBContext | undefined;
};

async function checkCurrentDBIsMigrated({
  buckets,
}: {
  buckets: IIndexedBucketsMap;
}): Promise<ICheckCurrentDBIsMigratedToBucketResult> {
  // const cloudSyncBucket = buckets[EIndexedDBBucketNames.cloudSync];
  const accountBucket = buckets[EIndexedDBBucketNames.account];
  const backupAccountBucket = buckets[EIndexedDBBucketNames.backupAccount];
  const addressBucket = buckets[EIndexedDBBucketNames.address];
  const archiveBucket = buckets[EIndexedDBBucketNames.archive];

  const accountCount = await accountBucket.count(ELocalDBStoreNames.Account);
  const walletCount = await accountBucket.count(ELocalDBStoreNames.Wallet);
  const deviceCount = await accountBucket.count(ELocalDBStoreNames.Device);
  const credentialCount = await accountBucket.count(
    ELocalDBStoreNames.Credential,
  );
  const contextCount = await accountBucket.count(ELocalDBStoreNames.Context);
  const context = await accountBucket.get(
    ELocalDBStoreNames.Context,
    DB_MAIN_CONTEXT_ID,
  );

  const isBucketDBMigrated =
    deviceCount > 0 ||
    walletCount > 3 ||
    credentialCount > 0 ||
    accountCount > 0 ||
    context?.verifyString !== DEFAULT_VERIFY_STRING ||
    Boolean(context?.nextHD && context?.nextHD > 1) ||
    Boolean(context?.nextWalletNo && context?.nextWalletNo > 1);

  return {
    isMigrated: isBucketDBMigrated,
    buckets,
    accountBucket,
    backupAccountBucket,
    addressBucket,
    archiveBucket,
    accountCount,
    walletCount,
    contextCount,
    context,
  };
}

async function isAccountBucketPopulatedInTx(
  tx: Parameters<typeof migrateAccountBucketRecords>[0]['tx'],
): Promise<boolean> {
  const [
    txAccountCount,
    txIndexedAccountCount,
    txWalletCount,
    txDeviceCount,
    txCredentialCount,
    txContext,
  ] = await Promise.all([
    tx.objectStore(ELocalDBStoreNames.Account).count(),
    tx.objectStore(ELocalDBStoreNames.IndexedAccount).count(),
    tx.objectStore(ELocalDBStoreNames.Wallet).count(),
    tx.objectStore(ELocalDBStoreNames.Device).count(),
    tx.objectStore(ELocalDBStoreNames.Credential).count(),
    tx.objectStore(ELocalDBStoreNames.Context).get(DB_MAIN_CONTEXT_ID),
  ]);
  return (
    txDeviceCount > 0 ||
    txWalletCount > 3 ||
    txCredentialCount > 0 ||
    txAccountCount > 0 ||
    txIndexedAccountCount > 0 ||
    Boolean(
      txContext?.verifyString &&
      txContext.verifyString !== DEFAULT_VERIFY_STRING,
    ) ||
    Boolean(txContext?.nextHD && txContext.nextHD > 1) ||
    Boolean(txContext?.nextWalletNo && txContext.nextWalletNo > 1)
  );
}

async function migrateBackupedDataToBucket({
  isMigrated,
  accountBucket,
  backupAccountBucket,
}: ICheckCurrentDBIsMigratedToBucketResult): Promise<boolean> {
  if (platformEnv.isWebDappMode) {
    return false;
  }
  if (isMigrated) {
    console.log(
      'migrateBackupedDataToBucket skipped:  bucketDB is migrated already',
    );
    return false;
  }

  const backupDB = backupAccountBucket;

  const cloudSyncItems: IDBCloudSyncItem[] = await backupDB.getAll(
    ELocalDBStoreNames.CloudSyncItem,
  );

  const accounts: IDBAccount[] = await backupDB.getAll(
    ELocalDBStoreNames.Account,
  );

  const credentials: IDBCredential[] = (
    await backupDB.getAll(ELocalDBStoreNames.Credential)
  ).filter(
    (credential) =>
      !accountUtils.isHyperLiquidAgentCredentialId({
        credentialId: credential.id,
      }),
  );

  const devices: IDBDevice[] = await backupDB.getAll(ELocalDBStoreNames.Device);

  const wallets: IDBWallet[] = await backupDB.getAll(ELocalDBStoreNames.Wallet);

  const indexedAccounts: IDBIndexedAccount[] = await backupDB.getAll(
    ELocalDBStoreNames.IndexedAccount,
  );

  const contexts: IDBContext[] = await backupDB.getAll(
    ELocalDBStoreNames.Context,
  );

  const backupContext = contexts.find((c) => c.id === DB_MAIN_CONTEXT_ID);
  const hasValidBackupData =
    devices.length > 0 ||
    wallets.length > 3 ||
    credentials.length > 0 ||
    accounts.length > 0 ||
    indexedAccounts.length > 0 ||
    Boolean(
      backupContext?.verifyString &&
      backupContext.verifyString !== DEFAULT_VERIFY_STRING,
    ) ||
    Boolean(backupContext?.nextHD && backupContext.nextHD > 1) ||
    Boolean(backupContext?.nextWalletNo && backupContext.nextWalletNo > 1);
  if (!hasValidBackupData) {
    return false;
  }

  await timerUtils.wait(1000);

  const tx = await accountBucket.transactionAsync(
    INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
    'readwrite',
  );

  // Re-verify inside the write transaction that the primary account bucket is
  // still empty so a concurrent tab creating a wallet cannot be overwritten.
  if (await isAccountBucketPopulatedInTx(tx)) {
    tx.abort();
    void tx.done.catch(() => undefined);
    console.log(
      'migrateBackupedDataToBucket aborted: bucketDB became populated concurrently',
    );
    return false;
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

  await timerUtils.wait(1000);
  return true;
}

async function migrateOneKeyV5LegacyDBToBucket({
  isMigrated,
  accountBucket,
  addressBucket,
  archiveBucket,
  accountCount,
  walletCount,
  contextCount,
  context,
  skipAccountBucket = false,
}: ICheckCurrentDBIsMigratedToBucketResult & {
  skipAccountBucket?: boolean;
}) {
  if (isMigrated) {
    console.log(
      'migrateOneKeyV5LegacyDBToBucket skipped:  bucketDB is migrated already',
    );
    return;
  }

  if (!(await legacyDbExists())) {
    console.log(
      'migrateOneKeyV5LegacyDBToBucket skipped:  legacyDb not exists',
    );
    return;
  }

  const legacyContextCount = await legacyIndexedDb.count(
    ELocalDBStoreNames.Context,
  );
  const legacyAccountCount = await legacyIndexedDb.count(
    ELocalDBStoreNames.Account,
  );
  const legacyWalletCount = await legacyIndexedDb.count(
    ELocalDBStoreNames.Wallet,
  );

  const legacyCloudSyncItems: IDBCloudSyncItem[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.CloudSyncItem,
  );
  const legacyAccounts: IDBAccount[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.Account,
  );
  // Bucket storage migration shipped before HyperLiquid agent credentials.
  // A legitimate legacy primary DB cannot contain them; this filter only
  // defends against manually modified or otherwise unsupported database state.
  const legacyCredentials: IDBCredential[] = (
    await legacyIndexedDb.getAll(ELocalDBStoreNames.Credential)
  ).filter(
    (credential) =>
      !accountUtils.isHyperLiquidAgentCredentialId({
        credentialId: credential.id,
      }),
  );
  const legacyDevices: IDBDevice[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.Device,
  );
  const legacyWallets: IDBWallet[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.Wallet,
  );
  const legacyIndexedAccounts: IDBIndexedAccount[] =
    await legacyIndexedDb.getAll(ELocalDBStoreNames.IndexedAccount);
  const legacyContexts: IDBContext[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.Context,
  );
  const legacyAddresses: IDBAddress[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.Address,
  );
  const legacySignedMessages: IDBSignedMessage[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.SignedMessage,
  );
  const legacySignedTransactions: IDBSignedTransaction[] =
    await legacyIndexedDb.getAll(ELocalDBStoreNames.SignedTransaction);
  const legacyConnectedSites: IDBConnectedSite[] = await legacyIndexedDb.getAll(
    ELocalDBStoreNames.ConnectedSite,
  );

  await timerUtils.wait(1000);

  const migrateResults: IMigrateRecordsResult[] = [];

  // #region migrate account bucket
  if (!skipAccountBucket) {
    const objectStoreNames: ELocalDBStoreNames[] =
      INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account];

    const updateRecords = {
      cloudSyncItem: legacyCloudSyncItems,
      context: legacyContexts,
      credential: legacyCredentials,
      device: legacyDevices,
      wallet: legacyWallets,
      indexedAccount: legacyIndexedAccounts,
      account: legacyAccounts,
    };
    const accountBucketTx = await accountBucket.transactionAsync(
      objectStoreNames,
      'readwrite',
    );
    if (await isAccountBucketPopulatedInTx(accountBucketTx)) {
      accountBucketTx.abort();
      void accountBucketTx.done.catch(() => undefined);
      console.log(
        'migrateOneKeyV5LegacyDBToBucket account bucket aborted: bucketDB became populated concurrently',
      );
    } else {
      migrateResults.push(
        ...(await migrateAccountBucketRecords({
          tx: accountBucketTx,
          records: updateRecords,
        })),
      );
      await accountBucketTx.done;
    }
  }

  // Do not update backup data from legacy database, it will overwrite the backup data
  // const backupAccountBucketTx = backupAccountBucket.transaction(
  //   objectStoreNames,
  //   'readwrite',
  // );
  // migrateResults.push(
  //   ...(await migrateAccountBucketRecords({
  //     tx: backupAccountBucketTx,
  //     records: updateRecords,
  //   })),
  // );

  // #endregion

  // #region migrate address bucket
  const addressBucketTx = await addressBucket.transactionAsync(
    INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.address],
    'readwrite',
  );
  migrateResults.push(
    await migrateRecords({
      tx: addressBucketTx,
      name: ELocalDBStoreNames.Address,
      records: legacyAddresses,
    }),
  );
  // #endregion

  // #region migrate archive bucket
  const archiveBucketTx = await archiveBucket.transactionAsync(
    INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.archive],
    'readwrite',
  );
  migrateResults.push(
    await migrateRecords({
      tx: archiveBucketTx,
      name: ELocalDBStoreNames.SignedMessage,
      records: legacySignedMessages,
    }),
  );
  migrateResults.push(
    await migrateRecords({
      tx: archiveBucketTx,
      name: ELocalDBStoreNames.SignedTransaction,
      records: legacySignedTransactions,
    }),
  );
  migrateResults.push(
    await migrateRecords({
      tx: archiveBucketTx,
      name: ELocalDBStoreNames.ConnectedSite,
      records: legacyConnectedSites,
    }),
  );
  // #endregion

  // #region migrate cloud sync bucket

  // const cloudSyncBucketTx = cloudSyncBucket.transaction(
  //   [ELocalDBStoreNames.CloudSyncItem],
  //   'readwrite',
  // );
  // migrateResults.push(
  //   await migrateRecords({
  //     tx: cloudSyncBucketTx,
  //     name: ELocalDBStoreNames.CloudSyncItem,
  //     records: legacyCloudSyncItems,
  //   }),
  // );

  // #endregion

  // TODO atom is init before localDB
  console.log('migrateOneKeyV5LegacyDBToBucket result', {
    _migrateResults: migrateResults,

    accountCount,
    walletCount,
    contextCount,
    context,

    _legacy: {
      legacyAccounts,
      legacyContextCount,
      legacyAccountCount,
      legacyWalletCount,
    },
  });

  await timerUtils.wait(1000);

  return true;
}

export default {
  checkCurrentDBIsMigrated,
  migrateOneKeyV5LegacyDBToBucket,
  migrateBackupedDataToBucket,
  migrateAccountBucketRecords,
};
