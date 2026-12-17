import { sha256Sync } from '@onekeyhq/shared/src/appCrypto/modules/hash';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  createDesktopBackupReceiptError,
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import {
  APP_RESET_CONTROL_NAME,
  APP_RESET_CONTROL_STORE,
} from '@onekeyhq/shared/src/utils/resetUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import {
  clearWalletMigrationBlock,
  readDesktopBackupRestoreId,
} from '../../../services/appResetState';
import {
  invalidateDesktopUnlockSession,
  syncDesktopRestoredPasswordState,
} from '../../../states/jotai/jotaiStorage';
import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  LEGACY_INDEXED_DB_NAME,
  desktopPrimaryWalletStores,
} from '../consts';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { EIndexedDBBucketNames } from '../types';

import type {
  IDBContext,
  IDesktopLegacyMigrationMarker,
  IIndexedBucketsMap,
  IIndexedDBSchemaMap,
} from '../types';
import type { IDBPTransaction, StoreNames } from 'idb';

type IAccountBucket = IndexedDBPromised<IIndexedDBSchemaMap>;
type IRestoreStore = StoreNames<IIndexedDBSchemaMap>;
type IAccountTx<
  Mode extends 'readonly' | 'readwrite',
  Stores extends IRestoreStore[] = ELocalDBStoreNames[],
> = IDBPTransaction<IIndexedDBSchemaMap, Stores, Mode>;

export function withoutDesktopBackupRestoreReceipt(context: IDBContext) {
  const { desktopBackupRestoreReceipt: _receipt, ...walletContext } = context;
  return walletContext;
}

function getDesktopWalletHasPassword(verifyString: unknown): boolean {
  if (typeof verifyString !== 'string' || !verifyString) {
    throw new DOMException(
      'Invalid wallet password verification state',
      'InvalidWalletPasswordVerification',
    );
  }
  return verifyString !== DEFAULT_VERIFY_STRING;
}

export function validateDesktopBackupPasswordVerification(
  context: IDBContext | undefined,
  credentialCount: number,
) {
  if (context || credentialCount > 0) {
    getDesktopWalletHasPassword(context?.verifyString);
  }
}

export function validateDesktopWalletBucketMarker(
  bucket: IAccountBucket,
  marker: IDesktopLegacyMigrationMarker | undefined,
) {
  if (
    marker !== undefined &&
    (marker?.id !== LEGACY_INDEXED_DB_NAME ||
      (marker.state !== 'kept' && marker.state !== 'copied'))
  ) {
    const error = new DOMException(
      'Invalid wallet bucket marker',
      'LegacyMigrationMarkerInvalid',
    );
    reportDesktopIndexedDbStartupFault(
      bucket.name,
      'migration-marker',
      error,
      DESKTOP_LEGACY_MIGRATION_STORE,
    );
    throw error;
  }
  return marker;
}

export function lockDesktopBackupRestoreSession() {
  return invalidateDesktopUnlockSession(async () => {
    const { hyperLiquidAgentSecretSession } =
      await import('../hyperLiquidAgentSecret');
    await hyperLiquidAgentSecretSession.clear();
  });
}

const archiveCounters = {
  [ELocalDBStoreNames.SignedMessage]: 'nextSignatureMessageId',
  [ELocalDBStoreNames.SignedTransaction]: 'nextSignatureTransactionId',
  [ELocalDBStoreNames.ConnectedSite]: 'nextConnectedSiteId',
} as const;

type IArchiveStore = keyof typeof archiveCounters;

function nextArchiveId(keys: string[]) {
  let latest = 0;
  for (const key of keys) {
    const id = Number(key);
    if (Number.isSafeInteger(id) && String(id) === key) {
      latest = Math.max(latest, id);
    }
  }
  return latest + 1;
}

function requireAvailableArchiveId(nextId: number) {
  // Archive writes increment the counter after adding the record.
  if (nextId >= Number.MAX_SAFE_INTEGER) {
    throw new DOMException(
      'Archive identifiers exhausted',
      'InvalidStateError',
    );
  }
  return nextId;
}

export async function prepareDesktopBackupRestoreArchive(
  buckets: IIndexedBucketsMap,
) {
  const archive = buckets[EIndexedDBBucketNames.archive];
  const stores = Object.keys(archiveCounters) as IArchiveStore[];
  const readTx = await archive.transactionAsync(stores, 'readonly');
  const [nextIds] = await Promise.all([
    Promise.all(
      stores.map(async (store) =>
        requireAvailableArchiveId(
          nextArchiveId(await readTx.objectStore(store).getAllKeys()),
        ),
      ),
    ),
    readTx.done,
  ]);

  return (context: IDBContext, previous: IDBContext | undefined) => {
    const calibrated = { ...context };
    stores.forEach((store, index) => {
      const counter = archiveCounters[store];
      const retained = [context[counter], previous?.[counter]].filter(
        (id): id is number =>
          typeof id === 'number' && Number.isSafeInteger(id),
      );
      calibrated[counter] = requireAvailableArchiveId(
        Math.max(nextIds[index], ...retained),
      );
    });
    return calibrated;
  };
}

async function clearDesktopBackupRestoreAddresses(address: IAccountBucket) {
  // Address rows refer to the old account IDs. The restored accounts will
  // rebuild them on demand. Leave bucket progress markers and archives intact.
  const addressTx = await address.transactionAsync(
    [ELocalDBStoreNames.Address],
    'readwrite',
    { durability: 'strict' },
  );
  await Promise.all([
    Promise.resolve().then(() =>
      addressTx.objectStore(ELocalDBStoreNames.Address).clear(),
    ),
    addressTx.done,
  ]);
}

async function fingerprintPrimary<Stores extends IRestoreStore[]>(
  tx: IAccountTx<'readonly' | 'readwrite', Stores>,
) {
  const rows = await Promise.all(
    desktopPrimaryWalletStores.map(async (store) => {
      const values = await tx.objectStore(store).getAll();
      return store === ELocalDBStoreNames.Context
        ? (values as IDBContext[]).map(withoutDesktopBackupRestoreReceipt)
        : values;
    }),
  );
  // This is only a consistency check. The authorization ID is independently
  // written to reset control and is never taken from backup rows.
  return bufferUtils.bytesToHex(
    sha256Sync(Buffer.from(stringUtils.stableStringify(rows))),
  );
}

export async function writeDesktopBackupRestoreReceipt<
  Stores extends IRestoreStore[],
>(
  tx: IAccountTx<'readwrite', Stores>,
  id: string,
  buildInitialContext: () => IDBContext,
) {
  const store = tx.objectStore(ELocalDBStoreNames.Context);
  let context = await store.get(DB_MAIN_CONTEXT_ID);
  if (!context) {
    context = buildInitialContext();
    await store.add(context);
  }
  const fingerprint = await fingerprintPrimary(tx);
  await store.put({
    ...context,
    desktopBackupRestoreReceipt: { id, fingerprint },
  });
}

async function verifyReceipt(
  tx: IAccountTx<'readonly' | 'readwrite'>,
  id: unknown,
) {
  const context = await tx
    .objectStore(ELocalDBStoreNames.Context)
    .get(DB_MAIN_CONTEXT_ID);
  const receipt = context?.desktopBackupRestoreReceipt;
  if (
    !context ||
    !receipt ||
    typeof id !== 'string' ||
    !id ||
    receipt.id !== id
  ) {
    throw createDesktopBackupReceiptError('backup-receipt-authorization');
  }
  if (receipt.fingerprint !== (await fingerprintPrimary(tx))) {
    throw createDesktopBackupReceiptError('backup-receipt-fingerprint');
  }
  return context;
}

// Recovery and regular desktop initialization run under the app reset lock.
export async function resumeDesktopBackupRestore(
  buckets: IIndexedBucketsMap,
  {
    deferReceiptCleanup = false,
    sessionAlreadyLocked = false,
    onReceiptFound,
    onPasswordSync,
    onPasswordSyncFailure,
  }: {
    deferReceiptCleanup?: boolean;
    sessionAlreadyLocked?: boolean;
    onReceiptFound?: () => Promise<void> | void;
    onPasswordSync?: (isPasswordSet: boolean) => Promise<void>;
    onPasswordSyncFailure?: (passwordProtected: boolean) => void;
  } = {},
): Promise<boolean> {
  const bucket = buckets[EIndexedDBBucketNames.account];
  let id: unknown;
  let isPasswordSet: boolean;
  try {
    const context = await bucket.get(
      ELocalDBStoreNames.Context,
      DB_MAIN_CONTEXT_ID,
    );
    if (!context || !Object.hasOwn(context, 'desktopBackupRestoreReceipt')) {
      return false;
    }
    await onReceiptFound?.();
    id = await readDesktopBackupRestoreId();
    const tx = await bucket.transactionAsync(
      desktopPrimaryWalletStores,
      'readonly',
    );
    const [restored] = await Promise.all([verifyReceipt(tx, id), tx.done]);
    isPasswordSet = getDesktopWalletHasPassword(restored.verifyString);
  } catch (error) {
    reportDesktopIndexedDbStartupFault(
      bucket.name,
      'backup-receipt-validation',
      error,
      ELocalDBStoreNames.Context,
    );
    throw error;
  }
  if (!sessionAlreadyLocked) await lockDesktopBackupRestoreSession();
  const address = buckets[EIndexedDBBucketNames.address];
  try {
    await clearDesktopBackupRestoreAddresses(address);
  } catch (error) {
    reportDesktopIndexedDbStartupFault(
      address.name,
      'backup-address-cleanup',
      error,
      ELocalDBStoreNames.Address,
    );
    throw error;
  }

  try {
    await syncDesktopRestoredPasswordState(isPasswordSet);
  } catch (firstError) {
    reportDesktopIndexedDbFault(
      'OneKeyGlobalStates',
      'backup-password-sync-retry',
      firstError,
    );
    try {
      await syncDesktopRestoredPasswordState(isPasswordSet);
    } catch (error) {
      reportDesktopIndexedDbStartupFault(
        'OneKeyGlobalStates',
        'backup-password-sync',
        error,
      );
      onPasswordSyncFailure?.(isPasswordSet);
      throw error;
    }
  }
  await onPasswordSync?.(isPasswordSet);

  try {
    await clearWalletMigrationBlock();
  } catch (firstError) {
    reportDesktopIndexedDbFault(
      APP_RESET_CONTROL_NAME,
      'backup-migration-block-cleanup-retry',
      firstError,
      APP_RESET_CONTROL_STORE,
    );
    try {
      await clearWalletMigrationBlock();
    } catch (error) {
      reportDesktopIndexedDbStartupFault(
        APP_RESET_CONTROL_NAME,
        'backup-migration-block-cleanup',
        error,
        APP_RESET_CONTROL_STORE,
      );
      throw error;
    }
  }

  // Keep normal writers fenced until startup opens the restored wallet.
  if (deferReceiptCleanup) return true;

  try {
    const tx = await bucket.transactionAsync(
      desktopPrimaryWalletStores,
      'readwrite',
      { durability: 'strict' },
    );
    void tx.done.catch(() => undefined);
    try {
      const current = await verifyReceipt(tx, id);
      await tx
        .objectStore(ELocalDBStoreNames.Context)
        .put(withoutDesktopBackupRestoreReceipt(current));
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction may already be inactive.
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
  } catch (error) {
    reportDesktopIndexedDbStartupFault(
      bucket.name,
      'backup-receipt-cleanup',
      error,
      ELocalDBStoreNames.Context,
    );
    throw error;
  }
  return true;
}
