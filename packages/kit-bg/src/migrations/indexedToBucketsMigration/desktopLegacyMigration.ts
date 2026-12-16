import { isEqual } from 'lodash';

import { DB_MAIN_CONTEXT_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { readExistingIndexedDb } from '@onekeyhq/shared/src/IndexedDBPromised/readExistingIndexedDb';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES,
  LEGACY_INDEXED_DB_NAME,
  desktopPrimaryWalletStores,
} from '../../dbs/local/consts';
import {
  resumeDesktopBackupRestore,
  validateDesktopBackupPasswordVerification,
  validateDesktopWalletBucketMarker,
  withoutDesktopBackupRestoreReceipt,
} from '../../dbs/local/indexed/desktopBackupRestore';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import {
  APP_RESET_CONTROL_NAME,
  acknowledgeCancelledDesktopWalletErasure,
  completeDesktopWalletLayout,
  isWalletMigrationBlockedByReset,
  readAppResetMarker,
  readCancelledDesktopWalletErasure,
  readDesktopWalletLayoutCompleted,
  runWithAppResetLock,
} from '../../services/appResetState';
import { syncDesktopErasedWalletPasswordState } from '../../states/jotai/jotaiStorage';

import indexedToBucketsMigration from './indexedToBucketsMigration';
import legacyIndexedDb from './legacyIndexedDb';

import type { ICheckCurrentDBIsMigratedToBucketResult } from './indexedToBucketsMigration';
import type {
  IDBContext,
  IDBWallet,
  IDesktopLegacyMigrationMarker,
  IIndexedBucketsMap,
  IIndexedDBSchemaMap,
} from '../../dbs/local/types';
import type { IDBPTransaction } from 'idb';

type IBucket = IndexedDBPromised<IIndexedDBSchemaMap>;
type IMigrationStore = typeof DESKTOP_LEGACY_MIGRATION_STORE;
type IMigrationTx = IDBPTransaction<
  IIndexedDBSchemaMap,
  (ELocalDBStoreNames | IMigrationStore)[],
  'readwrite'
>;
type IRecord = IIndexedDBSchemaMap[ELocalDBStoreNames]['value'];
type IBucketRecords = ReadonlyMap<ELocalDBStoreNames, IRecord[]>;

type IDesktopMigrationInitialRecords = {
  context: IDBContext;
  wallets: IDBWallet[];
};

const addressStores =
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.address];
const archiveStores =
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.archive];

function excludeAgentCredential({ id }: IRecord): boolean {
  return !accountUtils.isHyperLiquidAgentCredentialId({ credentialId: id });
}

async function readRecords(
  stores: ELocalDBStoreNames[],
  getAll: (name: ELocalDBStoreNames) => Promise<IRecord[]>,
  excludeAgentCredentials = false,
): Promise<IBucketRecords> {
  return new Map(
    await Promise.all(
      stores.map(async (name) => {
        const records = await getAll(name);
        return [
          name,
          excludeAgentCredentials && name === ELocalDBStoreNames.Credential
            ? records.filter(excludeAgentCredential)
            : records,
        ] as const;
      }),
    ),
  );
}

function isInitialRecord(
  store: ELocalDBStoreNames,
  record: IRecord,
  initial: IDesktopMigrationInitialRecords | undefined,
): boolean {
  if (!initial) return false;
  if (store === ELocalDBStoreNames.Context && 'backupUUID' in record) {
    return isEqual(
      {
        localSecretEnvelopeCredentialMigrated: false,
        localSecretEnvelopeCredentialMigratedTargetVersion: 0,
        localSecretEnvelopeCredentialMigrationLastScannedCredentialId: '',
        ...record,
        backupUUID: '',
      },
      {
        ...initial.context,
        backupUUID: '',
      },
    );
  }
  return (
    store === ELocalDBStoreNames.Wallet &&
    initial.wallets.some((wallet) => isEqual(wallet, record))
  );
}

function hasUserRecords(
  records: IBucketRecords,
  initial: IDesktopMigrationInitialRecords | undefined,
) {
  return Array.from(records).some(([store, values]) =>
    values.some((record) => !isInitialRecord(store, record, initial)),
  );
}

async function getMarker(bucket: IBucket) {
  const marker = await bucket.get(
    DESKTOP_LEGACY_MIGRATION_STORE,
    LEGACY_INDEXED_DB_NAME,
  );
  return validateDesktopWalletBucketMarker(bucket, marker);
}

async function commitStage(
  bucket: IBucket,
  stores: ELocalDBStoreNames[],
  prepare: (
    tx: IMigrationTx,
  ) => Promise<IDesktopLegacyMigrationMarker['state']>,
): Promise<IDesktopLegacyMigrationMarker['state']> {
  const tx = await bucket.transactionAsync(
    [DESKTOP_LEGACY_MIGRATION_STORE, ...stores],
    'readwrite',
    { durability: 'strict' },
  );
  const progress = tx.objectStore(DESKTOP_LEGACY_MIGRATION_STORE);

  try {
    const existing = validateDesktopWalletBucketMarker(
      bucket,
      await progress.get(LEGACY_INDEXED_DB_NAME),
    );
    if (existing) {
      await tx.done;
      return existing.state;
    }
    const state = await prepare(tx);
    await progress.add({ id: LEGACY_INDEXED_DB_NAME, state });
    await tx.done;
    return state;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // A failing request may already have aborted the transaction.
    }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

async function writeRows(tx: IMigrationTx, source: IBucketRecords) {
  await Promise.all(
    Array.from(source).flatMap(([name, rows]) => {
      const store = tx.objectStore(name);
      return rows.map((row) => store.put(row));
    }),
  );
}

async function hasRecords(
  stores: ELocalDBStoreNames[],
  count: (store: ELocalDBStoreNames) => Promise<number>,
) {
  return (await Promise.all(stores.map(count))).some((size) => size > 0);
}

async function copyEmptyBucket(bucket: IBucket, stores: ELocalDBStoreNames[]) {
  if (await getMarker(bucket)) return;
  const source = await readRecords(stores, (store) =>
    legacyIndexedDb.getAll(store, true),
  );
  await commitStage(bucket, stores, async (tx) => {
    const counts = await Promise.all(
      stores.map((store) => tx.objectStore(store).count()),
    );
    if (counts.some((count) => count > 0)) return 'kept';
    await writeRows(tx, source);
    return 'copied';
  });
}

export async function hasCurrentAccountData(
  count: (store: ELocalDBStoreNames) => Promise<number>,
  getAll: (store: ELocalDBStoreNames) => Promise<IRecord[]>,
  initial: IDesktopMigrationInitialRecords | undefined,
) {
  const placeholders = [ELocalDBStoreNames.Context, ELocalDBStoreNames.Wallet];
  const [hasOtherRecords, current] = await Promise.all([
    hasRecords(
      desktopPrimaryWalletStores.filter(
        (store) => !placeholders.includes(store),
      ),
      count,
    ),
    readRecords(placeholders, getAll),
  ]);
  return hasOtherRecords || hasUserRecords(current, initial);
}

type IDesktopMigrationResult = ICheckCurrentDBIsMigratedToBucketResult & {
  desktopInitialRecords: IDesktopMigrationInitialRecords;
};

async function legacyExists(): Promise<boolean> {
  try {
    const databases = await globalThis.indexedDB.databases();
    return databases.some(({ name }) => name === LEGACY_INDEXED_DB_NAME);
  } catch (error) {
    reportDesktopIndexedDbFault(
      LEGACY_INDEXED_DB_NAME,
      'legacy-enumeration',
      error,
    );
    throw error;
  }
}

async function legacyHasUserData(
  initial: IDesktopMigrationInitialRecords,
  relevantStores = [
    ...desktopPrimaryWalletStores,
    ...addressStores,
    ...archiveStores,
  ],
) {
  if (!(await legacyExists())) return false;
  const hasData = await readExistingIndexedDb(
    globalThis.indexedDB,
    LEGACY_INDEXED_DB_NAME,
    async (db) => {
      const stores = relevantStores.filter((store) =>
        db.objectStoreNames.contains(store),
      );
      if (!stores.length) return false;
      const tx = db.transaction(stores);
      const [records] = await Promise.all([
        readRecords(
          stores,
          (store) => tx.objectStore(store).getAll() as Promise<IRecord[]>,
          true,
        ),
        tx.done,
      ]);
      return hasUserRecords(records, initial);
    },
  );
  if (hasData === undefined) throw legacyMigrationSourceMissing();
  return hasData;
}

function legacyMigrationSourceMissing() {
  return new DOMException(
    'The legacy wallet database is unavailable during migration.',
    'LegacyMigrationSourceMissing',
  );
}

function reportLegacyReadFailure(error: unknown): never {
  reportDesktopIndexedDbStartupFault(LEGACY_INDEXED_DB_NAME, 'read', error);
  throw error;
}

async function hasPrimaryAccountData({
  accountBucket,
  desktopInitialRecords,
  isMigrated,
}: IDesktopMigrationResult) {
  if (isMigrated) return true;
  const tx = await accountBucket.transactionAsync(
    desktopPrimaryWalletStores,
    'readonly',
  );
  const [hasData] = await Promise.all([
    hasCurrentAccountData(
      (store) => tx.objectStore(store).count(),
      (store) => tx.objectStore(store).getAll(),
      desktopInitialRecords,
    ),
    tx.done,
  ]);
  return hasData;
}

async function syncErasedPrimaryPassword(result: IDesktopMigrationResult) {
  const security = globalThis.desktopApiProxy?.security;
  if (!security) {
    throw new OneKeyLocalError(
      'Unable to lock the desktop session after wallet erasure',
    );
  }
  await security.setAppSessionUnlocked(false);
  // Recheck after IPC while startup and explicit restore still share the reset lock.
  await checkDesktopWalletBackup(result);
  if (!(await hasPrimaryAccountData(result))) {
    await syncDesktopErasedWalletPasswordState();
  }
}

function throwMissingWalletBucket(bucket: IBucket): never {
  const error = new DOMException(
    'A previously initialized wallet bucket is unavailable',
    'WalletBucketMissing',
  );
  reportDesktopIndexedDbStartupFault(bucket.name, 'read', error);
  throw error;
}

async function initializeAccountBucket(
  result: IDesktopMigrationResult,
  suppressLegacyReplay: boolean,
) {
  const { accountBucket, addressBucket, archiveBucket, desktopInitialRecords } =
    result;
  const hasTargetAccount = await hasPrimaryAccountData(result);
  if (suppressLegacyReplay) {
    if (!hasTargetAccount) await checkDesktopWalletBackup(result);
    return commitStage(
      accountBucket,
      desktopPrimaryWalletStores,
      async () => 'kept',
    );
  }

  const [hasTargetAddress, hasTargetArchive] = await Promise.all([
    hasRecords(addressStores, (store) => addressBucket.count(store)),
    hasRecords(archiveStores, (store) => archiveBucket.count(store)),
  ]);
  if (
    !hasTargetAccount &&
    (hasTargetAddress || hasTargetArchive) &&
    (await legacyHasUserData(
      desktopInitialRecords,
      desktopPrimaryWalletStores,
    ).catch(reportLegacyReadFailure))
  ) {
    const error = new DOMException(
      'Legacy wallet data conflicts with the existing wallet bucket layout',
      'LegacyMigrationStateUnknown',
    );
    reportDesktopIndexedDbStartupFault(LEGACY_INDEXED_DB_NAME, 'read', error);
    throw error;
  }
  if (!hasTargetAccount) await checkDesktopWalletBackup(result);
  if (hasTargetAccount || hasTargetAddress || hasTargetArchive) {
    // An established unmarked target has no proof of an interrupted old
    // migration. Empty stores can also reflect a deletion or revocation.
    if (!hasTargetAddress || !hasTargetArchive) {
      if (await legacyExists().catch(() => false)) {
        reportDesktopIndexedDbFault(
          LEGACY_INDEXED_DB_NAME,
          'repair',
          new DOMException(
            'Legacy migration progress is unknown',
            'LegacyMigrationStateUnknown',
          ),
        );
      }
    }
    return commitStage(
      accountBucket,
      desktopPrimaryWalletStores,
      async () => 'kept',
    );
  }

  if (await legacyExists()) {
    const [source, hasSourceAddress, hasSourceArchive] = await Promise.all([
      readRecords(
        desktopPrimaryWalletStores,
        async (store) => {
          const rows = await legacyIndexedDb.getAll(store, true);
          return store === ELocalDBStoreNames.Context
            ? (rows as IDBContext[]).map(withoutDesktopBackupRestoreReceipt)
            : rows;
        },
        true,
      ),
      hasRecords(addressStores, (store) => legacyIndexedDb.count(store, true)),
      hasRecords(archiveStores, (store) => legacyIndexedDb.count(store, true)),
    ]);
    if (
      hasUserRecords(source, desktopInitialRecords) ||
      hasSourceAddress ||
      hasSourceArchive
    ) {
      return commitStage(
        accountBucket,
        desktopPrimaryWalletStores,
        async (tx) => {
          if (
            await hasCurrentAccountData(
              (store) => tx.objectStore(store).count(),
              (store) => tx.objectStore(store).getAll(),
              desktopInitialRecords,
            )
          )
            return 'kept';
          await writeRows(tx, source);
          return 'copied';
        },
      );
    }
  }

  return commitStage(
    accountBucket,
    desktopPrimaryWalletStores,
    async () => 'kept',
  );
}

async function migrateDesktopWalletLayout(
  result: IDesktopMigrationResult,
  suppressLegacyReplay: boolean,
  wasCleared: (bucketName: EIndexedDBBucketNames) => boolean,
): Promise<void> {
  const { accountBucket, addressBucket, archiveBucket } = result;
  const [completed, accountMarker, addressMarker, archiveMarker] =
    await Promise.all([
      readDesktopWalletLayoutCompleted(),
      getMarker(accountBucket),
      getMarker(addressBucket),
      getMarker(archiveBucket),
    ]);
  const accountCleared = wasCleared(EIndexedDBBucketNames.account);
  const addressCleared = wasCleared(EIndexedDBBucketNames.address);
  const archiveCleared = wasCleared(EIndexedDBBucketNames.archive);
  const accountKnown = accountMarker || accountCleared;
  const addressKnown = addressMarker || addressCleared;
  const archiveKnown = archiveMarker || archiveCleared;

  if (!accountKnown && completed) {
    // Only an isolated loss may enter the explicit backup restore flow.
    requireIntactAuxiliaryBuckets(
      addressBucket,
      archiveBucket,
      Boolean(addressMarker),
      Boolean(archiveMarker),
    );
    if (!(await hasPrimaryAccountData(result))) {
      await checkDesktopWalletBackup(result, true);
    }
    throwMissingWalletBucket(accountBucket);
  }
  if (completed) {
    requireIntactAuxiliaryBuckets(
      addressBucket,
      archiveBucket,
      Boolean(addressKnown),
      Boolean(archiveKnown),
    );
  }
  // Erasure evidence permits reopening a cleared bucket, but it is not a
  // migration stage marker. Only real downstream markers imply prior stages.
  if (!accountKnown && (addressMarker || archiveMarker)) {
    throwMissingWalletBucket(accountBucket);
  }
  if (!addressKnown && archiveMarker) {
    throwMissingWalletBucket(addressBucket);
  }
  if (
    completed &&
    accountMarker &&
    addressMarker &&
    archiveMarker &&
    !accountCleared
  )
    return;

  if (accountCleared && !(await hasPrimaryAccountData(result))) {
    await checkDesktopWalletBackup(result);
    await syncErasedPrimaryPassword(result);
  }
  const state =
    accountMarker?.state ??
    (await initializeAccountBucket(result, suppressLegacyReplay));

  if (state === 'copied' && !suppressLegacyReplay) {
    if ((addressMarker && archiveMarker) || (await legacyExists())) {
      if (!addressMarker) await copyEmptyBucket(addressBucket, addressStores);
      if (!archiveMarker) await copyEmptyBucket(archiveBucket, archiveStores);
    } else {
      const error = legacyMigrationSourceMissing();
      reportDesktopIndexedDbStartupFault(
        LEGACY_INDEXED_DB_NAME,
        'migration-copy',
        error,
      );
      throw error;
    }
  } else {
    if (!addressMarker)
      await commitStage(addressBucket, addressStores, async () => 'kept');
    if (!archiveMarker)
      await commitStage(archiveBucket, archiveStores, async () => 'kept');
  }
  // Verify the independent receipt only after every bucket has committed.
  // An incomplete first boot is resumable. A completed layout with a missing
  // bucket is storage loss and must never replay old rows.
  await completeDesktopWalletLayout();
}

function requireIntactAuxiliaryBuckets(
  addressBucket: IBucket,
  archiveBucket: IBucket,
  addressKnown: boolean,
  archiveKnown: boolean,
) {
  if (!addressKnown) throwMissingWalletBucket(addressBucket);
  if (!archiveKnown) throwMissingWalletBucket(archiveBucket);
}

export async function validateDesktopBackupRestoreLayout(
  buckets: IIndexedBucketsMap,
) {
  const address = buckets[EIndexedDBBucketNames.address];
  const archive = buckets[EIndexedDBBucketNames.archive];
  const wasCleared = wasWalletBucketCleared(
    buckets,
    await readCancelledDesktopWalletErasure(),
  );
  const accountCleared = wasCleared(EIndexedDBBucketNames.account);
  const [addressMarker, archiveMarker] = await Promise.all([
    getMarker(address),
    getMarker(archive),
  ]);
  requireIntactAuxiliaryBuckets(
    address,
    archive,
    Boolean(addressMarker) ||
      (accountCleared && wasCleared(EIndexedDBBucketNames.address)),
    Boolean(archiveMarker) ||
      (accountCleared && wasCleared(EIndexedDBBucketNames.archive)),
  );
}

function wasWalletBucketCleared(
  buckets: IIndexedBucketsMap,
  cancelledErasure: Awaited<
    ReturnType<typeof readCancelledDesktopWalletErasure>
  >,
) {
  const namedBuckets = Boolean(
    (globalThis.navigator as INavigator | undefined)?.storageBuckets,
  );
  return (bucket: EIndexedDBBucketNames) =>
    cancelledErasure?.clearedBuckets.includes(
      namedBuckets ? bucket : buckets[bucket].name,
    ) ?? false;
}

export async function initializeDesktopWalletStorage({
  buckets,
  supportsDesktopLayout,
  desktopInitialRecords,
  initializeRecords,
}: {
  buckets: IIndexedBucketsMap;
  supportsDesktopLayout: boolean;
  desktopInitialRecords: IDesktopMigrationInitialRecords;
  initializeRecords: () => Promise<void>;
}): Promise<void> {
  const initialize = async () => {
    // A failed reset can release its lock with a marker still on disk.
    if (await readAppResetMarker()) {
      throw new OneKeyLocalError('Wallet storage reset is pending');
    }
    await resumeDesktopBackupRestore(buckets[EIndexedDBBucketNames.account]);
    if (await isWalletMigrationBlockedByReset()) return;
    const result = {
      ...(await indexedToBucketsMigration.checkCurrentDBIsMigrated({
        buckets,
      })),
      desktopInitialRecords,
    };
    const cancelledErasure = await readCancelledDesktopWalletErasure();
    const wasCleared = wasWalletBucketCleared(buckets, cancelledErasure);
    if (supportsDesktopLayout) {
      await migrateDesktopWalletLayout(
        result,
        Boolean(cancelledErasure),
        wasCleared,
      );
    } else if (!(await hasPrimaryAccountData(result))) {
      // An older built-in renderer must be able to reopen these v21 buckets.
      await checkDesktopWalletBackup(result);
      if (wasCleared(EIndexedDBBucketNames.account)) {
        await syncErasedPrimaryPassword(result);
      }
      if (
        !cancelledErasure &&
        (await legacyHasUserData(desktopInitialRecords).catch(
          reportLegacyReadFailure,
        ))
      ) {
        const error = new DOMException(
          'The installed app cannot safely migrate the legacy wallet database',
          'VersionError',
        );
        reportDesktopIndexedDbStartupFault(
          LEGACY_INDEXED_DB_NAME,
          'open',
          error,
        );
        throw error;
      }
    }
    await initializeRecords();
    if (supportsDesktopLayout && cancelledErasure?.clearedBuckets.length) {
      await acknowledgeCancelledDesktopWalletErasure();
    }
    globalThis.$indexedDBIsMigratedToBucket = result;
  };
  const locks = globalThis.navigator?.locks;
  if (locks) {
    await locks.request(APP_RESET_CONTROL_NAME, initialize);
  } else {
    await runWithAppResetLock(initialize);
  }
}

async function checkDesktopWalletBackup(
  { backupAccountBucket, desktopInitialRecords }: IDesktopMigrationResult,
  verifyPassword = false,
): Promise<void> {
  const tx = await backupAccountBucket.transactionAsync(
    desktopPrimaryWalletStores,
    'readonly',
  );
  const credentialCount = tx
    .objectStore(ELocalDBStoreNames.Credential)
    .getAll()
    .then((credentials) => credentials.filter(excludeAgentCredential).length);
  const [hasData, mainContext, credentials] = await Promise.all([
    hasCurrentAccountData(
      (store) => {
        if (store === ELocalDBStoreNames.Credential) return credentialCount;
        if (verifyPassword && store === ELocalDBStoreNames.AccountDerivation)
          return Promise.resolve(0);
        return tx.objectStore(store).count();
      },
      async (store) => {
        const rows = await tx.objectStore(store).getAll();
        return store === ELocalDBStoreNames.Context
          ? (rows as IDBContext[]).map(withoutDesktopBackupRestoreReceipt)
          : rows;
      },
      desktopInitialRecords,
    ),
    verifyPassword
      ? tx.objectStore(ELocalDBStoreNames.Context).get(DB_MAIN_CONTEXT_ID)
      : undefined,
    credentialCount,
    tx.done,
  ]);
  if (hasData) {
    if (verifyPassword) {
      try {
        validateDesktopBackupPasswordVerification(mainContext, credentials);
      } catch (error) {
        reportDesktopIndexedDbStartupFault(
          backupAccountBucket.name,
          'read',
          error,
        );
        throw error;
      }
    }
    // A pristine primary may be a newly created DB after storage loss. A
    // backup doesn't prove that its contents are the user's intended state.
    const error = new DOMException(
      'Local wallet backup requires confirmation',
      'WalletBackupConfirmationRequired',
    );
    reportDesktopIndexedDbStartupFault(
      'OneKeyV5-backup-account',
      'read',
      error,
    );
    throw error;
  }
}
