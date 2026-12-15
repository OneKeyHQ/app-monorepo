import { openDB, unwrap } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  observeDesktopIndexedDbRequests,
  reportDesktopIndexedDbFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  broadcastAppReset,
  createAppResetSummary,
  listenForAppReset as listenForBrowserAppReset,
} from './appResetBrowserEffects';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const STORE = 'control';
const KEY = 'pending';
const DESKTOP_WALLET_LAYOUT_KEY = 'desktop-wallet-buckets-ready-v1';
const WALLET_CONNECT_RESET_GENERATION_KEY = 'wallet-connect-reset-generation';
const WALLET_MIGRATION_BLOCK_KEY = 'wallet-migration-block';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';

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
  try {
    const db = await openDB(APP_RESET_CONTROL_NAME, 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore(STORE);
      },
    });
    if (platformEnv.isDesktop) observeDesktopIndexedDbRequests(unwrap(db));
    return db;
  } catch (error) {
    reportDesktopIndexedDbFault(APP_RESET_CONTROL_NAME, 'open', error);
    throw error;
  }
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
      const tx = db.transaction(
        STORE,
        'readwrite',
        platformEnv.isDesktop ? { durability: 'strict' } : undefined,
      );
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

export async function finishAppResetMarker(
  operationId: string,
  outcome: 'completed' | 'cancelled',
): Promise<void> {
  if (!globalThis.indexedDB) return;
  if (!platformEnv.isDesktop && outcome === 'completed') {
    return writeAppResetMarker();
  }
  return withResetControl(async (db) => {
    const tx = db.transaction(
      STORE,
      'readwrite',
      platformEnv.isDesktop ? { durability: 'strict' } : undefined,
    );
    const [marker, migrationBlock] = await Promise.all([
      tx.store.get(KEY) as Promise<IAppResetMarker | undefined>,
      tx.store.get(WALLET_MIGRATION_BLOCK_KEY),
    ]);
    if (marker?.operationId !== operationId) {
      await tx.done;
      throw new OneKeyLocalError('The pending app reset has changed.');
    }
    await Promise.all([
      tx.store.delete(KEY),
      outcome === 'completed'
        ? tx.store.delete(DESKTOP_WALLET_LAYOUT_KEY)
        : undefined,
      migrationBlock === operationId
        ? tx.store.delete(WALLET_MIGRATION_BLOCK_KEY)
        : undefined,
      tx.done,
    ]);
  });
}

export async function readDesktopWalletLayoutCompleted(): Promise<boolean> {
  return (await readResetControlValue(DESKTOP_WALLET_LAYOUT_KEY)) === true;
}

export async function completeDesktopWalletLayout(): Promise<void> {
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    await Promise.all([tx.store.put(true, DESKTOP_WALLET_LAYOUT_KEY), tx.done]);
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

export function listenForAppReset(onIsolate: () => void) {
  listenForBrowserAppReset(APP_RESET_CONTROL_NAME, onIsolate);
}

let desktopAppResetOwnsLock = false;

export function ownsDesktopAppResetLock() {
  return desktopAppResetOwnsLock;
}

export async function runWithAppResetLock<T>(
  task: () => Promise<T>,
): Promise<T> {
  const run = async () => {
    if (!platformEnv.isDesktop) return task();
    desktopAppResetOwnsLock = true;
    try {
      return await task();
    } finally {
      desktopAppResetOwnsLock = false;
    }
  };
  const locks = globalThis.navigator?.locks;
  if (!locks) {
    if (desktopAppResetOwnsLock) {
      throw new OneKeyLocalError('App reset is already running.');
    }
    return run();
  }
  return locks.request(
    APP_RESET_CONTROL_NAME,
    { ifAvailable: true },
    (lock) => {
      if (!lock) {
        throw new OneKeyLocalError('App reset is running in another window.');
      }
      return run();
    },
  );
}
