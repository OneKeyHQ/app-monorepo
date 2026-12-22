import { openDB } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  broadcastAppReset,
  createAppResetSummary,
  listenForAppReset as listenForBrowserAppReset,
} from './appResetBrowserEffects';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const STORE = 'control';
const KEY = 'pending';
const WALLET_CONNECT_RESET_GENERATION_KEY = 'wallet-connect-reset-generation';
const WALLET_MIGRATION_BLOCK_KEY = 'wallet-migration-block';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';
const LAST_RESET_SUMMARY_KEY = 'last-reset-summary';
const INSTALL_ATTRIBUTION_RESET_SUPPRESS_KEY =
  'suppress-install-attribution-after-reset';

export { broadcastAppReset };
export const {
  beginAppResetSummary,
  getAppResetSummaryRecorder,
  getAppResetSummaryLog,
  saveAppResetSummary,
} = createAppResetSummary(openResetControl, STORE);

export type IAppResetMarker = {
  operationId: string;
  preserveBackupRecovery: boolean;
  desktopIndexedDBCleanup?: true;
  desktopAutoCleanupAttempted?: true;
  walletConnectRuntimeRestarted?: true;
};

export type IAppResetPrivacyCleanup = {
  id: string;
  // A timed-out sweep could not report which networks still need cleanup.
  networkIds: string[] | null;
};

export type IAppRecoveryTestFault = 'hdWalletIdOccupied' | 'resetRemoteTimeout';

async function openResetControl() {
  return openDB(APP_RESET_CONTROL_NAME, 1, {
    upgrade(db) {
      db.createObjectStore(STORE);
    },
  });
}

async function withResetControl<T>(
  callback: (db: Awaited<ReturnType<typeof openResetControl>>) => Promise<T>,
): Promise<T> {
  const db = await openResetControl();
  try {
    return await callback(db);
  } finally {
    db.close();
  }
}

async function readResetControlValue<T>(key: string): Promise<T | undefined> {
  if (!globalThis.indexedDB) return undefined;
  return withResetControl(async (db) => (await db.get(STORE, key)) as T);
}

export function readAppResetMarker() {
  return readResetControlValue<IAppResetMarker>(KEY);
}

export async function writeAppResetMarker(
  marker?: IAppResetMarker,
  blockWalletMigration = false,
): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    if (marker) {
      const tx = db.transaction(STORE, 'readwrite');
      await Promise.all([
        tx.store.put(marker, KEY),
        blockWalletMigration
          ? tx.store.put(marker.operationId, WALLET_MIGRATION_BLOCK_KEY)
          : undefined,
        blockWalletMigration
          ? tx.store.put(
              marker.operationId,
              WALLET_CONNECT_RESET_GENERATION_KEY,
            )
          : undefined,
        tx.done,
      ]);
    } else {
      await db.delete(STORE, KEY);
    }
  });
}

export async function readWalletConnectResetState(): Promise<{
  pending: boolean;
  generation: string | undefined;
}> {
  if (!globalThis.indexedDB) return { pending: false, generation: undefined };
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE);
    const [pending, generation] = await Promise.all([
      tx.store.get(KEY),
      tx.store.get(WALLET_CONNECT_RESET_GENERATION_KEY),
    ]);
    return {
      pending: Boolean(pending),
      generation: typeof generation === 'string' ? generation : undefined,
    };
  });
}

export async function isWalletMigrationBlockedByReset(): Promise<boolean> {
  return Boolean(await readResetControlValue(WALLET_MIGRATION_BLOCK_KEY));
}

export async function unblockWalletMigrationAfterReset(
  operationId: string,
): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    if ((await tx.store.get(WALLET_MIGRATION_BLOCK_KEY)) === operationId) {
      await tx.store.delete(WALLET_MIGRATION_BLOCK_KEY);
    }
    await tx.done;
  });
}

export async function clearWalletMigrationBlock(): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    await tx.store.delete(WALLET_MIGRATION_BLOCK_KEY);
    await tx.done;
  });
}

export async function writeWalletMigrationBlock(value: string): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    await tx.store.put(value, WALLET_MIGRATION_BLOCK_KEY);
    await tx.done;
  });
}

export function readAppResetPrivacyCleanup() {
  return readResetControlValue<IAppResetPrivacyCleanup>(PRIVACY_CLEANUP_KEY);
}

export async function writeAppResetPrivacyCleanup(
  cleanup: IAppResetPrivacyCleanup,
): Promise<void> {
  return withResetControl(async (db) => {
    await db.put(STORE, cleanup, PRIVACY_CLEANUP_KEY);
  });
}

export async function clearAppResetPrivacyCleanup(id: string): Promise<void> {
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    const current = (await tx.store.get(PRIVACY_CLEANUP_KEY)) as
      | IAppResetPrivacyCleanup
      | undefined;
    if (current?.id === id) await tx.store.delete(PRIVACY_CLEANUP_KEY);
    await tx.done;
  });
}

export async function armAppRecoveryTestFaults(
  faults: IAppRecoveryTestFault[],
): Promise<void> {
  if (!globalThis.indexedDB) {
    throw new OneKeyLocalError('Fault simulation storage is unavailable');
  }
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    await Promise.all([
      ...faults.map((fault) => tx.store.put(true, fault)),
      tx.done,
    ]);
  });
}

export async function consumeAppRecoveryTestFault(
  fault: IAppRecoveryTestFault,
): Promise<boolean> {
  if (!globalThis.indexedDB) return false;
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    const armed = (await tx.store.get(fault)) === true;
    if (armed) await tx.store.delete(fault);
    await tx.done;
    return armed;
  });
}

// Pure non-identifying boolean suppression flag (no identifiers, no timestamps)
// persisted until OS removes app data so reset is never miscounted as a fresh
// installation even across interrupted boots or failed storage writes.
export async function markInstallAttributionSuppressedAfterReset(): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    await db.put(STORE, true, INSTALL_ATTRIBUTION_RESET_SUPPRESS_KEY);
  });
}

// Fail-closed, read-only boolean check for both current reset suppression and
// pre-feature historical reset evidence (boolean key presence only — never
// reads, copies, returns, or transmits any stored generation or marker value).
export async function hasInstallAttributionResetSuppression(): Promise<boolean> {
  if (!globalThis.indexedDB) {
    throw new OneKeyLocalError('Reset control storage is unavailable');
  }
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readonly');
    const [
      suppressed,
      hasWalletConnectResetGeneration,
      hasPendingMarker,
      hasWalletMigrationBlock,
      hasPrivacyCleanup,
      hasResetSummary,
    ] = await Promise.all([
      tx.store.get(INSTALL_ATTRIBUTION_RESET_SUPPRESS_KEY),
      tx.store.getKey(WALLET_CONNECT_RESET_GENERATION_KEY),
      tx.store.getKey(KEY),
      tx.store.getKey(WALLET_MIGRATION_BLOCK_KEY),
      tx.store.getKey(PRIVACY_CLEANUP_KEY),
      tx.store.getKey(LAST_RESET_SUMMARY_KEY),
    ]);
    await tx.done;
    return (
      suppressed === true ||
      hasWalletConnectResetGeneration !== undefined ||
      hasPendingMarker !== undefined ||
      hasWalletMigrationBlock !== undefined ||
      hasPrivacyCleanup !== undefined ||
      hasResetSummary !== undefined
    );
  });
}

export function listenForAppReset(onIsolate: () => void) {
  listenForBrowserAppReset(APP_RESET_CONTROL_NAME, onIsolate);
}

export async function runWithAppResetLock<T>(
  task: () => Promise<T>,
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return task();
  return locks.request(
    APP_RESET_CONTROL_NAME,
    { ifAvailable: true },
    (lock) => {
      if (!lock) {
        throw new OneKeyLocalError('App reset is running in another window.');
      }
      return task();
    },
  );
}
