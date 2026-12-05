import { openDB, unwrap } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  observeDesktopIndexedDbRequests,
  reportDesktopIndexedDbFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const STORE = 'control';
const KEY = 'pending';
const DESKTOP_WALLET_LAYOUT_KEY = 'desktop-wallet-buckets-ready-v1';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';

export type IAppResetMarker = {
  operationId: string;
  preserveBackupRecovery: boolean;
  desktopIndexedDBCleanup?: true;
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

export async function readAppResetMarker(): Promise<
  IAppResetMarker | undefined
> {
  if (!globalThis.indexedDB) return undefined;
  const db = await openResetControl();
  try {
    return (await db.get(STORE, KEY)) as IAppResetMarker | undefined;
  } finally {
    db.close();
  }
}

export async function writeAppResetMarker(
  marker?: IAppResetMarker,
): Promise<void> {
  if (!globalThis.indexedDB) return;
  const db = await openResetControl();
  try {
    if (marker) {
      await db.put(STORE, marker, KEY);
    } else if (platformEnv.isDesktop) {
      const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      await Promise.all([
        tx.store.delete(KEY),
        tx.store.delete(DESKTOP_WALLET_LAYOUT_KEY),
        tx.done,
      ]);
    } else {
      await db.delete(STORE, KEY);
    }
  } finally {
    db.close();
  }
}

export async function readDesktopWalletLayoutCompleted(): Promise<boolean> {
  const db = await openResetControl();
  try {
    return (await db.get(STORE, DESKTOP_WALLET_LAYOUT_KEY)) === true;
  } finally {
    db.close();
  }
}

export async function completeDesktopWalletLayout(): Promise<void> {
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    await Promise.all([tx.store.put(true, DESKTOP_WALLET_LAYOUT_KEY), tx.done]);
  } finally {
    db.close();
  }
}

export async function readAppResetPrivacyCleanup(): Promise<
  IAppResetPrivacyCleanup | undefined
> {
  if (!globalThis.indexedDB) return undefined;
  const db = await openResetControl();
  try {
    return (await db.get(STORE, PRIVACY_CLEANUP_KEY)) as
      | IAppResetPrivacyCleanup
      | undefined;
  } finally {
    db.close();
  }
}

export async function writeAppResetPrivacyCleanup(
  cleanup: IAppResetPrivacyCleanup,
): Promise<void> {
  const db = await openResetControl();
  try {
    await db.put(STORE, cleanup, PRIVACY_CLEANUP_KEY);
  } finally {
    db.close();
  }
}

export async function clearAppResetPrivacyCleanup(id: string): Promise<void> {
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const current = (await tx.store.get(PRIVACY_CLEANUP_KEY)) as
      | IAppResetPrivacyCleanup
      | undefined;
    if (current?.id === id) await tx.store.delete(PRIVACY_CLEANUP_KEY);
    await tx.done;
  } finally {
    db.close();
  }
}

export async function armAppRecoveryTestFaults(
  faults: IAppRecoveryTestFault[],
): Promise<void> {
  if (!globalThis.indexedDB) {
    throw new OneKeyLocalError('Fault simulation storage is unavailable');
  }
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    await Promise.all([
      ...faults.map((fault) => tx.store.put(true, fault)),
      tx.done,
    ]);
  } finally {
    db.close();
  }
}

export async function consumeAppRecoveryTestFault(
  fault: IAppRecoveryTestFault,
): Promise<boolean> {
  if (!globalThis.indexedDB) return false;
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const armed = (await tx.store.get(fault)) === true;
    if (armed) await tx.store.delete(fault);
    await tx.done;
    return armed;
  } finally {
    db.close();
  }
}

let channel: BroadcastChannel | undefined;

export function listenForAppReset(onIsolate: () => void) {
  // Desktop sessions reset through the Electron restart path. Standalone web
  // tabs can otherwise keep operating from their independent in-memory state.
  if (
    !platformEnv.isWeb ||
    platformEnv.isJest ||
    typeof BroadcastChannel === 'undefined' ||
    channel
  )
    return;
  channel = new BroadcastChannel(APP_RESET_CONTROL_NAME);
  channel.onmessage = (event: MessageEvent<string>) => {
    if (event.data === 'isolating') onIsolate();
    if (event.data === 'completed') globalThis.location.reload();
  };
}

export function broadcastAppReset(stage: 'isolating' | 'completed') {
  channel?.postMessage(stage);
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
  if (!locks) return run();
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
