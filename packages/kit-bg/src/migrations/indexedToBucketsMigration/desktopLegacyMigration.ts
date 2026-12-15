import { isEqual } from 'lodash';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES,
  LEGACY_INDEXED_DB_NAME,
} from '../../dbs/local/consts';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import {
  APP_RESET_CONTROL_NAME,
  completeDesktopWalletLayout,
  isWalletMigrationBlockedByReset,
  readAppResetMarker,
  readDesktopWalletLayoutCompleted,
} from '../../services/appResetState';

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

const accountStores = [
  ...INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
  ELocalDBStoreNames.AccountDerivation,
];
const addressStores =
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.address];
const archiveStores =
  INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.archive];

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
            ? records.filter(
                ({ id }) =>
                  !accountUtils.isHyperLiquidAgentCredentialId({
                    credentialId: id,
                  }),
              )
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
      { ...record, backupUUID: '' },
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
  if (marker && marker.state !== 'kept' && marker.state !== 'copied') {
    throw new OneKeyLocalError('Invalid wallet bucket marker');
  }
  return marker;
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
    const existing = await progress.get(LEGACY_INDEXED_DB_NAME);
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
    legacyIndexedDb.getAll(store),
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

async function hasCurrentAccountData(
  count: (store: ELocalDBStoreNames) => Promise<number>,
  getAll: (store: ELocalDBStoreNames) => Promise<IRecord[]>,
  initial: IDesktopMigrationInitialRecords | undefined,
) {
  const placeholders = [ELocalDBStoreNames.Context, ELocalDBStoreNames.Wallet];
  const [hasOtherRecords, current] = await Promise.all([
    hasRecords(
      accountStores.filter((store) => !placeholders.includes(store)),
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
    reportDesktopIndexedDbFault(LEGACY_INDEXED_DB_NAME, 'open', error);
    throw error;
  }
}

function hasPrimaryAccountData({
  accountBucket,
  desktopInitialRecords,
  isMigrated,
}: IDesktopMigrationResult) {
  return (
    isMigrated ||
    hasCurrentAccountData(
      (store) => accountBucket.count(store),
      (store) => accountBucket.getAll(store),
      desktopInitialRecords,
    )
  );
}

function throwMissingWalletBucket(bucket: IBucket): never {
  const error = new DOMException(
    'A previously initialized wallet bucket is unavailable',
    'WalletBucketMissing',
  );
  reportDesktopIndexedDbStartupFault(bucket.name, 'read', error);
  throw error;
}

async function initializeAccountBucket(result: IDesktopMigrationResult) {
  const { accountBucket, addressBucket, archiveBucket, desktopInitialRecords } =
    result;
  const hasTargetAccount = await hasPrimaryAccountData(result);
  if (!hasTargetAccount) await checkDesktopWalletBackup(result);

  const [hasTargetAddress, hasTargetArchive] = await Promise.all([
    hasRecords(addressStores, (store) => addressBucket.count(store)),
    hasRecords(archiveStores, (store) => archiveBucket.count(store)),
  ]);
  if (hasTargetAccount || hasTargetAddress || hasTargetArchive) {
    // An established unmarked target has no proof of an interrupted old
    // migration. Empty stores can also reflect a deletion or revocation.
    if (!hasTargetAddress || !hasTargetArchive) {
      const databases = await globalThis.indexedDB.databases().catch(() => []);
      if (databases.some(({ name }) => name === LEGACY_INDEXED_DB_NAME)) {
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
    return commitStage(accountBucket, accountStores, async () => 'kept');
  }

  if (await legacyExists()) {
    const [source, hasSourceAddress, hasSourceArchive] = await Promise.all([
      readRecords(
        accountStores,
        (store) => legacyIndexedDb.getAll(store),
        true,
      ),
      hasRecords(addressStores, (store) => legacyIndexedDb.count(store)),
      hasRecords(archiveStores, (store) => legacyIndexedDb.count(store)),
    ]);
    if (
      hasUserRecords(source, desktopInitialRecords) ||
      hasSourceAddress ||
      hasSourceArchive
    ) {
      return commitStage(accountBucket, accountStores, async (tx) => {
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
      });
    }
  }

  return commitStage(accountBucket, accountStores, async () => 'kept');
}

async function migrateDesktopWalletLayout(
  result: IDesktopMigrationResult,
): Promise<void> {
  const { accountBucket, addressBucket, archiveBucket } = result;
  const [completed, accountMarker, addressMarker, archiveMarker] =
    await Promise.all([
      readDesktopWalletLayoutCompleted(),
      getMarker(accountBucket),
      getMarker(addressBucket),
      getMarker(archiveBucket),
    ]);
  if (completed) {
    if (!accountMarker) throwMissingWalletBucket(accountBucket);
    if (!addressMarker) throwMissingWalletBucket(addressBucket);
    if (!archiveMarker) throwMissingWalletBucket(archiveBucket);
    return;
  }

  if (!accountMarker && (addressMarker || archiveMarker)) {
    throwMissingWalletBucket(accountBucket);
  }
  const state = accountMarker?.state ?? (await initializeAccountBucket(result));

  if (state === 'copied') {
    if ((addressMarker && archiveMarker) || (await legacyExists())) {
      if (!addressMarker) await copyEmptyBucket(addressBucket, addressStores);
      if (!archiveMarker) await copyEmptyBucket(archiveBucket, archiveStores);
    } else {
      throw new OneKeyLocalError(
        'The legacy wallet database is unavailable during migration.',
      );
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
    if (await isWalletMigrationBlockedByReset()) return;
    const result = {
      ...(await indexedToBucketsMigration.checkCurrentDBIsMigrated({
        buckets,
      })),
      desktopInitialRecords,
    };
    if (supportsDesktopLayout) {
      await migrateDesktopWalletLayout(result);
    } else if (!(await hasPrimaryAccountData(result))) {
      // An older built-in renderer must be able to reopen these v21 buckets.
      await checkDesktopWalletBackup(result);
    }
    await initializeRecords();
    globalThis.$indexedDBIsMigratedToBucket = result;
  };
  const locks = globalThis.navigator?.locks;
  if (locks) {
    await locks.request(APP_RESET_CONTROL_NAME, initialize);
  } else {
    await initialize();
  }
}

async function checkDesktopWalletBackup({
  backupAccountBucket,
  desktopInitialRecords,
}: IDesktopMigrationResult): Promise<void> {
  if (
    await hasCurrentAccountData(
      (store) => backupAccountBucket.count(store),
      (store) => backupAccountBucket.getAll(store),
      desktopInitialRecords,
    )
  ) {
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
