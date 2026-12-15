import { sha256Sync } from '@onekeyhq/shared/src/appCrypto/modules/hash';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import type { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  reportDesktopIndexedDbFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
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

import type {
  IDBContext,
  IDesktopLegacyMigrationMarker,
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
    receipt.id !== id ||
    receipt.fingerprint !== (await fingerprintPrimary(tx))
  ) {
    throw new DOMException(
      'Desktop backup restore receipt does not match the wallet database',
      'InvalidStateError',
    );
  }
  return context;
}

// Recovery and regular desktop initialization run under the app reset lock.
export async function resumeDesktopBackupRestore(
  bucket: IAccountBucket,
  sessionAlreadyLocked = false,
): Promise<boolean> {
  const context = await bucket.get(
    ELocalDBStoreNames.Context,
    DB_MAIN_CONTEXT_ID,
  );
  if (!context || !Object.hasOwn(context, 'desktopBackupRestoreReceipt'))
    return false;

  const id = await readDesktopBackupRestoreId();
  const readTx = await bucket.transactionAsync(
    desktopPrimaryWalletStores,
    'readonly',
  );
  const [restored] = await Promise.all([
    verifyReceipt(readTx, id),
    readTx.done,
  ]);
  const isPasswordSet = getDesktopWalletHasPassword(restored.verifyString);
  if (!sessionAlreadyLocked) await lockDesktopBackupRestoreSession();
  try {
    await syncDesktopRestoredPasswordState(isPasswordSet);
  } catch (error) {
    reportDesktopIndexedDbFault(
      'OneKeyGlobalStates',
      'backup-password-sync-retry',
      error,
    );
    await syncDesktopRestoredPasswordState(isPasswordSet);
  }
  await clearWalletMigrationBlock();

  const tx = await bucket.transactionAsync(
    desktopPrimaryWalletStores,
    'readwrite',
    { durability: 'strict' },
  );
  void tx.done.catch(() => undefined);
  const current = await verifyReceipt(tx, id);
  await tx
    .objectStore(ELocalDBStoreNames.Context)
    .put(withoutDesktopBackupRestoreReceipt(current));
  await tx.done;
  return true;
}
