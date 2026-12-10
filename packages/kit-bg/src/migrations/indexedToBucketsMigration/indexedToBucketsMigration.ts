import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
  WALLET_TYPE_HD,
  WALLET_TYPE_IMPORTED,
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

type IAccountBucketRecordsSnapshot = {
  cloudSyncItem: IDBCloudSyncItem[];
  context: IDBContext[];
  credential: IDBCredential[];
  device: IDBDevice[];
  indexedAccount: IDBIndexedAccount[];
  wallet: IDBWallet[];
  account: IDBAccount[];
};

async function readAccountRecordsFromDb(
  db: Pick<IndexedDBPromised<IIndexedDBSchemaMap>, 'getAll'>,
): Promise<IAccountBucketRecordsSnapshot> {
  const [
    cloudSyncItem,
    account,
    rawCredentials,
    device,
    wallet,
    indexedAccount,
    context,
  ] = await Promise.all([
    db.getAll(ELocalDBStoreNames.CloudSyncItem) as Promise<IDBCloudSyncItem[]>,
    db.getAll(ELocalDBStoreNames.Account) as Promise<IDBAccount[]>,
    db.getAll(ELocalDBStoreNames.Credential) as Promise<IDBCredential[]>,
    db.getAll(ELocalDBStoreNames.Device) as Promise<IDBDevice[]>,
    db.getAll(ELocalDBStoreNames.Wallet) as Promise<IDBWallet[]>,
    db.getAll(ELocalDBStoreNames.IndexedAccount) as Promise<
      IDBIndexedAccount[]
    >,
    db.getAll(ELocalDBStoreNames.Context) as Promise<IDBContext[]>,
  ]);
  const credential = rawCredentials.filter(
    (item) =>
      !accountUtils.isHyperLiquidAgentCredentialId({
        credentialId: item.id,
      }),
  );
  return {
    cloudSyncItem,
    context,
    credential,
    device,
    indexedAccount,
    wallet,
    account,
  };
}

function hasValidAccountRecords(
  records: IAccountBucketRecordsSnapshot | null,
): records is IAccountBucketRecordsSnapshot {
  if (!records) {
    return false;
  }
  const mainContext = records.context.find((c) => c.id === DB_MAIN_CONTEXT_ID);
  return (
    records.device.length > 0 ||
    records.wallet.length > 3 ||
    records.credential.length > 0 ||
    records.account.length > 0 ||
    records.indexedAccount.length > 0 ||
    Boolean(
      mainContext?.verifyString &&
      mainContext.verifyString !== DEFAULT_VERIFY_STRING,
    ) ||
    Boolean(mainContext?.nextHD && mainContext.nextHD > 1) ||
    Boolean(mainContext?.nextWalletNo && mainContext.nextWalletNo > 1)
  );
}

function mergeRecordsById<T extends { id: string }>(
  legacyRecords: T[],
  backupRecords: T[],
): T[] {
  const merged = new Map<string, T>();
  for (const record of legacyRecords) {
    merged.set(record.id, record);
  }
  for (const record of backupRecords) {
    merged.set(record.id, record);
  }
  return Array.from(merged.values());
}

function reconcileBackupAndLegacyAccountRecords({
  backupRecords,
  legacyRecords,
}: {
  backupRecords: IAccountBucketRecordsSnapshot | null;
  legacyRecords: IAccountBucketRecordsSnapshot | null;
}): IAccountBucketRecordsSnapshot | null {
  const hasBackup = hasValidAccountRecords(backupRecords);
  const hasLegacy = hasValidAccountRecords(legacyRecords);

  if (!hasBackup && !hasLegacy) {
    return null;
  }
  if (!hasBackup) {
    return legacyRecords;
  }
  if (!hasLegacy) {
    return backupRecords;
  }

  const backupContext = backupRecords.context.find(
    (c) => c.id === DB_MAIN_CONTEXT_ID,
  );
  const legacyContext = legacyRecords.context.find(
    (c) => c.id === DB_MAIN_CONTEXT_ID,
  );
  const backupVerify = backupContext?.verifyString;
  const legacyVerify = legacyContext?.verifyString;
  const isPasswordContextCompatible =
    !legacyVerify ||
    legacyVerify === DEFAULT_VERIFY_STRING ||
    !backupVerify ||
    backupVerify === DEFAULT_VERIFY_STRING ||
    legacyVerify === backupVerify;

  if (!isPasswordContextCompatible) {
    return backupRecords;
  }

  const backupWalletIds = new Set(backupRecords.wallet.map((w) => w.id));
  const backupAccountIds = new Set(backupRecords.account.map((a) => a.id));
  const legacyCredentialById = new Map(
    legacyRecords.credential.map((c) => [c.id, c]),
  );

  // Only preserve legacy-only software wallets/accounts that still hold local
  // credentials:
  // - Never resurrect forgotten hardware wallets/devices from legacy storage.
  // - Never attach legacy accounts/indexedAccounts to a wallet ID already
  //   owned by backupAccount, so mismatched HD seeds can never mix accounts.
  const keptLegacyHdWallets = legacyRecords.wallet.filter(
    (w) =>
      w.type === WALLET_TYPE_HD &&
      !backupWalletIds.has(w.id) &&
      legacyCredentialById.has(w.id),
  );
  const keptLegacyHdWalletIds = new Set(keptLegacyHdWallets.map((w) => w.id));

  const keptLegacyHdCredentials = keptLegacyHdWallets
    .map((w) => legacyCredentialById.get(w.id))
    .filter((c): c is IDBCredential => Boolean(c));
  const keptLegacyHdIndexedAccounts = legacyRecords.indexedAccount.filter(
    (ia) => keptLegacyHdWalletIds.has(ia.walletId),
  );
  const keptLegacyHdAccounts = legacyRecords.account.filter((acc) => {
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: acc.id,
    });
    return Boolean(walletId && keptLegacyHdWalletIds.has(walletId));
  });

  const keptLegacyImportedAccounts = legacyRecords.account.filter((acc) => {
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: acc.id,
    });
    return (
      walletId === WALLET_TYPE_IMPORTED &&
      !backupAccountIds.has(acc.id) &&
      legacyCredentialById.has(acc.id)
    );
  });
  const keptLegacyImportedCredentials = keptLegacyImportedAccounts.flatMap(
    (acc) => {
      const credentials: IDBCredential[] = [];
      const primaryCredential = legacyCredentialById.get(acc.id);
      if (primaryCredential) {
        credentials.push(primaryCredential);
      }
      const tonMnemonicCredential = legacyCredentialById.get(
        accountUtils.buildTonMnemonicCredentialId({ accountId: acc.id }),
      );
      if (tonMnemonicCredential) {
        credentials.push(tonMnemonicCredential);
      }
      return credentials;
    },
  );
  const keptLegacyImportedAccountIds = keptLegacyImportedAccounts.map(
    (acc) => acc.id,
  );

  let mergedWallets = [...backupRecords.wallet, ...keptLegacyHdWallets];
  if (keptLegacyImportedAccountIds.length > 0) {
    const hasBackupImportedWallet = mergedWallets.some(
      (w) => w.id === WALLET_TYPE_IMPORTED,
    );
    if (hasBackupImportedWallet) {
      mergedWallets = mergedWallets.map((w) => {
        if (w.id !== WALLET_TYPE_IMPORTED) {
          return w;
        }
        return {
          ...w,
          accounts: Array.from(
            new Set([...(w.accounts ?? []), ...keptLegacyImportedAccountIds]),
          ),
        };
      });
    } else {
      const legacyImportedWallet = legacyRecords.wallet.find(
        (w) => w.id === WALLET_TYPE_IMPORTED,
      );
      if (legacyImportedWallet) {
        mergedWallets.push({
          ...legacyImportedWallet,
          accounts: Array.from(new Set(keptLegacyImportedAccountIds)),
        });
      }
    }
  }

  const mergedContexts = mergeRecordsById(
    legacyRecords.context,
    backupRecords.context,
  ).map((ctx) => {
    if (ctx.id !== DB_MAIN_CONTEXT_ID) {
      return ctx;
    }
    return {
      ...ctx,
      verifyString:
        ctx.verifyString && ctx.verifyString !== DEFAULT_VERIFY_STRING
          ? ctx.verifyString
          : (legacyContext?.verifyString ?? ctx.verifyString),
      nextHD: Math.max(ctx.nextHD ?? 1, legacyContext?.nextHD ?? 1),
      nextWalletNo: Math.max(
        ctx.nextWalletNo ?? 1,
        legacyContext?.nextWalletNo ?? 1,
      ),
    };
  });

  const filteredBackupCredentials = backupRecords.credential.filter(
    (c) => !keptLegacyHdWalletIds.has(c.id),
  );
  const filteredBackupIndexedAccounts = backupRecords.indexedAccount.filter(
    (ia) => !keptLegacyHdWalletIds.has(ia.walletId),
  );
  const filteredBackupAccounts = backupRecords.account.filter((acc) => {
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: acc.id,
    });
    return !(walletId && keptLegacyHdWalletIds.has(walletId));
  });

  return {
    cloudSyncItem: backupRecords.cloudSyncItem,
    context: mergedContexts,
    credential: mergeRecordsById(
      [...keptLegacyHdCredentials, ...keptLegacyImportedCredentials],
      filteredBackupCredentials,
    ),
    device: backupRecords.device,
    indexedAccount: mergeRecordsById(
      keptLegacyHdIndexedAccounts,
      filteredBackupIndexedAccounts,
    ),
    wallet: mergedWallets,
    account: mergeRecordsById(
      [...keptLegacyHdAccounts, ...keptLegacyImportedAccounts],
      filteredBackupAccounts,
    ),
  };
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

  let backupRecords: IAccountBucketRecordsSnapshot | null = null;
  try {
    backupRecords = await readAccountRecordsFromDb(backupAccountBucket);
  } catch (error) {
    console.error(
      'migrateBackupedDataToBucket read backup ERROR (deferring recovery): ',
      error,
    );
    // Defer committing to the primary account bucket (and skip the legacy
    // account fallback on this startup) so recovery can retry with both
    // sources intact.
    return true;
  }

  let legacyRecords: IAccountBucketRecordsSnapshot | null = null;
  if (await legacyDbExists()) {
    try {
      legacyRecords = await readAccountRecordsFromDb({
        getAll: (name) => legacyIndexedDb.getAllStrict(name),
      });
    } catch (error) {
      console.error(
        'migrateBackupedDataToBucket read legacy ERROR (deferring recovery): ',
        error,
      );
      // Defer committing to the primary account bucket (and skip the legacy
      // account fallback on this startup) so recovery can retry with both
      // sources intact.
      return true;
    }
  }

  const recordsToWrite = reconcileBackupAndLegacyAccountRecords({
    backupRecords,
    legacyRecords,
  });
  if (!recordsToWrite) {
    return true;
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
    return true;
  }

  await migrateAccountBucketRecords({
    tx,
    records: recordsToWrite,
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
  skipAccountBucket = !platformEnv.isWebDappMode,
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

  const migrateResults: IMigrateRecordsResult[] = [];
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

  // #region migrate account bucket (only in webDapp mode where
  // migrateBackupedDataToBucket is skipped; normal mode reconciles legacy and
  // backup account records together in migrateBackupedDataToBucket after
  // address/archive commits succeed).
  let legacyContextCount = 0;
  let legacyAccountCount = 0;
  let legacyWalletCount = 0;
  let legacyAccounts: IDBAccount[] = [];
  if (!skipAccountBucket) {
    legacyContextCount = await legacyIndexedDb.count(
      ELocalDBStoreNames.Context,
    );
    legacyAccountCount = await legacyIndexedDb.count(
      ELocalDBStoreNames.Account,
    );
    legacyWalletCount = await legacyIndexedDb.count(ELocalDBStoreNames.Wallet);

    const legacyCloudSyncItems: IDBCloudSyncItem[] =
      await legacyIndexedDb.getAll(ELocalDBStoreNames.CloudSyncItem);
    legacyAccounts = await legacyIndexedDb.getAll(ELocalDBStoreNames.Account);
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

    await timerUtils.wait(1000);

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
  await addressBucketTx.done;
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
  await archiveBucketTx.done;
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

  if (!skipAccountBucket) {
    await timerUtils.wait(1000);
  }

  return true;
}

export default {
  checkCurrentDBIsMigrated,
  migrateOneKeyV5LegacyDBToBucket,
  migrateBackupedDataToBucket,
  migrateAccountBucketRecords,
};
