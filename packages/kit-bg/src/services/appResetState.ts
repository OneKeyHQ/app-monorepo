import { openDB, unwrap } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  isIndexedDbUnreadableValue,
  observeDesktopIndexedDbRequests,
  reportDesktopIndexedDbFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { readExistingIndexedDb } from '@onekeyhq/shared/src/IndexedDBPromised/readExistingIndexedDb';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
} from '../dbs/local/consts';
import { EIndexedDBBucketNames } from '../dbs/local/types';

import {
  broadcastAppReset,
  createAppResetSummary,
  listenForAppReset as listenForBrowserAppReset,
} from './appResetBrowserEffects';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const STORE = 'control';
const KEY = 'pending';
const DESKTOP_BACKUP_RESTORE_KEY = 'desktop-backup-restore';
const DESKTOP_WALLET_LAYOUT_KEY = 'desktop-wallet-buckets-ready-v1';
const WALLET_CONNECT_RESET_GENERATION_KEY = 'wallet-connect-reset-generation';
const WALLET_MIGRATION_BLOCK_KEY = 'wallet-migration-block';
const CANCELLED_WALLET_ERASURE_KEY = 'desktop-wallet-erasure-cancelled';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';
const DESKTOP_WALLET_ERASURE_LOCK = 'onekey-app-reset-wallet-erasure';
let desktopWalletErasureInProgress = false;
const desktopWalletBuckets = [
  EIndexedDBBucketNames.account,
  EIndexedDBBucketNames.address,
  EIndexedDBBucketNames.archive,
];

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
  desktopWalletErasure?: {
    preparedBuckets?: string[];
    unmarkedBuckets?: string[];
    unreadableMarkerBuckets?: string[];
    clearedBuckets: string[];
  };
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

export async function hasExistingAppResetMarker(): Promise<boolean> {
  const factory = globalThis.indexedDB;
  if (!factory) return false;
  return Boolean(
    await readExistingIndexedDb(
      factory,
      APP_RESET_CONTROL_NAME,
      async (db) =>
        db.objectStoreNames.contains(STORE)
          ? (db.get(STORE, KEY) as Promise<unknown>)
          : undefined,
      { checkListing: true },
    ),
  );
}

export function readDesktopBackupRestoreId() {
  return readResetControlValue<unknown>(DESKTOP_BACKUP_RESTORE_KEY);
}

export async function authorizeDesktopBackupRestore(id: string): Promise<void> {
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    void tx.done.catch(() => undefined);
    if (await tx.store.get(KEY)) {
      await tx.done;
      throw new OneKeyLocalError('Wallet storage reset is pending');
    }
    await Promise.all([tx.store.put(id, DESKTOP_BACKUP_RESTORE_KEY), tx.done]);
  });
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
      void tx.done.catch(() => undefined);
      const current = platformEnv.isDesktop
        ? ((await tx.store.get(KEY)) as IAppResetMarker | undefined)
        : undefined;
      const erasure =
        current?.operationId === marker.operationId &&
        current.desktopWalletErasure;
      await Promise.all([
        tx.store.put(
          erasure ? { ...marker, desktopWalletErasure: erasure } : marker,
          KEY,
        ),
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

async function updateDesktopWalletErasure(
  operationId: string,
  bucket?: string,
  phase?: 'marked' | 'unmarked' | 'unreadable' | 'cleared',
) {
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    void tx.done.catch(() => undefined);
    const marker = (await tx.store.get(KEY)) as IAppResetMarker | undefined;
    if (marker?.operationId !== operationId) {
      await tx.done;
      return false;
    }
    const erasure = marker.desktopWalletErasure ?? { clearedBuckets: [] };
    const preparedBuckets = new Set(erasure.preparedBuckets);
    const unmarkedBuckets = new Set(erasure.unmarkedBuckets);
    const unreadableMarkerBuckets = new Set(erasure.unreadableMarkerBuckets);
    const clearedBuckets = new Set(erasure.clearedBuckets);
    if (bucket && !clearedBuckets.has(bucket)) {
      if (
        phase === 'cleared' &&
        !preparedBuckets.has(bucket) &&
        !unmarkedBuckets.has(bucket) &&
        !unreadableMarkerBuckets.has(bucket)
      ) {
        await tx.done;
        return false;
      }
      preparedBuckets.delete(bucket);
      unmarkedBuckets.delete(bucket);
      unreadableMarkerBuckets.delete(bucket);
      if (phase === 'marked') preparedBuckets.add(bucket);
      if (phase === 'unmarked') unmarkedBuckets.add(bucket);
      if (phase === 'unreadable') unreadableMarkerBuckets.add(bucket);
      if (phase === 'cleared') clearedBuckets.add(bucket);
    }
    await Promise.all([
      tx.store.put(
        {
          ...marker,
          desktopWalletErasure: {
            preparedBuckets: [...preparedBuckets],
            ...(unmarkedBuckets.size
              ? { unmarkedBuckets: [...unmarkedBuckets] }
              : undefined),
            ...(unreadableMarkerBuckets.size > 0
              ? { unreadableMarkerBuckets: [...unreadableMarkerBuckets] }
              : undefined),
            clearedBuckets: [...clearedBuckets],
          },
        },
        KEY,
      ),
      tx.done,
    ]);
    return true;
  });
}

export function recordDesktopWalletErasure(
  operationId: string,
  clearedBucket?: string,
) {
  return updateDesktopWalletErasure(operationId, clearedBucket, 'cleared');
}

const unreadableWalletBucketMarker = new DOMException(
  'Unreadable wallet bucket marker',
  'UnreadableWalletBucketMarker',
);

async function inspectWalletBucketForErasure(
  bucket: EIndexedDBBucketNames,
  storageBuckets: IStorageBucketManager | undefined,
  countOnly = false,
): Promise<'marked' | 'unmarked' | 'empty'> {
  if (storageBuckets && !(await storageBuckets.keys()).includes(bucket)) {
    return 'empty';
  }
  const factory = storageBuckets
    ? (await storageBuckets.open(bucket)).indexedDB
    : globalThis.indexedDB;
  const state = await readExistingIndexedDb(
    factory,
    INDEXED_DB_NAME(bucket),
    async (db) => {
      const stores = Array.from(db.objectStoreNames);
      if (!stores.length) return 'empty';
      const tx = db.transaction(stores);
      const inspect = async () => {
        if (!countOnly && stores.includes(DESKTOP_LEGACY_MIGRATION_STORE)) {
          let marker: { id?: unknown; state?: unknown } | undefined;
          try {
            marker = (await tx
              .objectStore(DESKTOP_LEGACY_MIGRATION_STORE)
              .get(LEGACY_INDEXED_DB_NAME)) as typeof marker;
          } catch (error) {
            if (isIndexedDbUnreadableValue(error))
              throw unreadableWalletBucketMarker;
            throw error;
          }
          if (marker !== undefined) {
            if (
              marker?.id === LEGACY_INDEXED_DB_NAME &&
              (marker.state === 'kept' || marker.state === 'copied')
            ) {
              return 'marked';
            }
            throw unreadableWalletBucketMarker;
          }
        }
        const counts = await Promise.all(
          stores.map((store) => tx.objectStore(store).count()),
        );
        return counts.some(Boolean) ? 'unmarked' : 'empty';
      };
      void tx.done.catch(() => undefined);
      try {
        const result = await inspect();
        await tx.done;
        return result;
      } catch (error) {
        await tx.done.catch(() => undefined);
        throw error;
      }
    },
  );
  return state ?? 'empty';
}

export async function prepareDesktopWalletBucketErasure(
  operationId: string,
  bucket: EIndexedDBBucketNames,
  storageBuckets: IStorageBucketManager | undefined,
  allowUnreadableMarker = false,
): Promise<boolean> {
  const name = storageBuckets ? bucket : INDEXED_DB_NAME(bucket);
  const pending = await readAppResetMarker();
  if (pending?.operationId !== operationId) {
    throw new OneKeyLocalError('The pending app reset has changed.');
  }
  const erasure = pending.desktopWalletErasure;
  const alreadyPrepared = erasure?.preparedBuckets?.includes(name);
  const unmarkedPrepared = erasure?.unmarkedBuckets?.includes(name);
  const unreadablePrepared = erasure?.unreadableMarkerBuckets?.includes(name);
  const prepared = alreadyPrepared || unmarkedPrepared || unreadablePrepared;
  const explicitRetry =
    allowUnreadableMarker &&
    desktopWalletErasureInProgress &&
    ownsDesktopAppResetLock();
  const state = await inspectWalletBucketForErasure(
    bucket,
    storageBuckets,
  ).catch(async (error: unknown) => {
    if (explicitRetry && error === unreadableWalletBucketMarker) {
      if (
        prepared &&
        (await inspectWalletBucketForErasure(bucket, storageBuckets, true)) ===
          'empty'
      ) {
        return 'empty' as const;
      }
      return 'unreadable' as const;
    }
    throw error;
  });
  if (state === 'empty') {
    if (prepared && !(await recordDesktopWalletErasure(operationId, name))) {
      throw new OneKeyLocalError('The pending app reset has changed.');
    }
    return false;
  }
  if (state === 'unmarked' && (alreadyPrepared || unreadablePrepared)) {
    throw new OneKeyLocalError('Unable to verify wallet bucket erasure.');
  }
  // Persist the journal before erasure. An unreadable marker can only be
  // authorized by explicit continuation of this reset while holding both locks.
  if (!(await updateDesktopWalletErasure(operationId, name, state))) {
    throw new OneKeyLocalError('The pending app reset has changed.');
  }
  return true;
}

async function reconcileDesktopWalletErasure(marker: IAppResetMarker) {
  const erasure = marker.desktopWalletErasure;
  if (!erasure) return undefined;
  const cleared = new Set(erasure.clearedBuckets);
  const unreadable = new Set(erasure.unreadableMarkerBuckets);
  const unmarked = new Set(erasure.unmarkedBuckets);
  for (const name of new Set([
    ...(erasure.preparedBuckets ?? []),
    ...unmarked,
    ...unreadable,
  ])) {
    const bucket = desktopWalletBuckets.find(
      (candidate) => name === candidate || name === INDEXED_DB_NAME(candidate),
    );
    const storageBuckets =
      name === bucket
        ? (globalThis.navigator as INavigator | undefined)?.storageBuckets
        : undefined;
    if (!bucket || (name === bucket && !storageBuckets)) {
      throw new OneKeyLocalError('Unable to verify wallet bucket erasure.');
    }
    const state = await inspectWalletBucketForErasure(
      bucket,
      storageBuckets,
    ).catch((error: unknown) => {
      if (unreadable.has(name) && error === unreadableWalletBucketMarker) {
        return inspectWalletBucketForErasure(bucket, storageBuckets, true);
      }
      throw error;
    });
    if (state === 'empty') cleared.add(name);
    else if (state !== 'marked' && !unmarked.has(name)) {
      throw new OneKeyLocalError('Unable to verify wallet bucket erasure.');
    }
  }
  return [...cleared];
}

export async function runWithDesktopWalletErasureLock<T>(
  task: () => Promise<T>,
): Promise<T> {
  const busy = () =>
    new OneKeyLocalError('Wallet database cleanup is still running.');
  const run = async () => {
    if (desktopWalletErasureInProgress) throw busy();
    desktopWalletErasureInProgress = true;
    try {
      return await task();
    } finally {
      desktopWalletErasureInProgress = false;
    }
  };
  const locks = globalThis.navigator?.locks;
  return locks
    ? locks.request(
        DESKTOP_WALLET_ERASURE_LOCK,
        { ifAvailable: true },
        (lock) => {
          if (!lock) throw busy();
          return run();
        },
      )
    : run();
}

export async function readCancelledDesktopWalletErasure() {
  const state = await readResetControlValue<{ clearedBuckets?: unknown }>(
    CANCELLED_WALLET_ERASURE_KEY,
  );
  if (state === undefined) return undefined;
  const clearedBuckets = state?.clearedBuckets;
  if (
    !Array.isArray(clearedBuckets) ||
    clearedBuckets.some((name) => typeof name !== 'string')
  ) {
    throw new DOMException(
      'Invalid wallet reset evidence',
      'InvalidStateError',
    );
  }
  return { clearedBuckets: clearedBuckets as string[] };
}

export async function acknowledgeCancelledDesktopWalletErasure() {
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    // The old source may still contain credentials. Only consume proofs of
    // cleared buckets, leaving automatic legacy migration disabled.
    await Promise.all([
      tx.store.put({ clearedBuckets: [] }, CANCELLED_WALLET_ERASURE_KEY),
      tx.done,
    ]);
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
  if (!platformEnv.isDesktop) {
    return finishResetControlMarker(operationId, outcome);
  }
  // A deadline may release the reset lock while a bucket deletion is still
  // running. Do not reconcile or release the startup gate until it settles.
  return runWithDesktopWalletErasureLock(async () => {
    const marker = await readAppResetMarker();
    if (marker?.operationId !== operationId) {
      throw new OneKeyLocalError('The pending app reset has changed.');
    }
    const reconciledBuckets =
      outcome === 'cancelled'
        ? await reconcileDesktopWalletErasure(marker)
        : undefined;
    return finishResetControlMarker(operationId, outcome, reconciledBuckets);
  });
}

async function finishResetControlMarker(
  operationId: string,
  outcome: 'completed' | 'cancelled',
  reconciledBuckets?: string[],
) {
  return withResetControl(async (db) => {
    const tx = db.transaction(
      STORE,
      'readwrite',
      platformEnv.isDesktop ? { durability: 'strict' } : undefined,
    );
    void tx.done.catch(() => undefined);
    const [marker, migrationBlock] = await Promise.all([
      tx.store.get(KEY) as Promise<IAppResetMarker | undefined>,
      tx.store.get(WALLET_MIGRATION_BLOCK_KEY),
    ]);
    if (marker?.operationId !== operationId) {
      await tx.done;
      throw new OneKeyLocalError('The pending app reset has changed.');
    }
    // Read the previous cancellation journal before queuing any deletes.
    const previousErasure =
      platformEnv.isDesktop && reconciledBuckets && outcome === 'cancelled'
        ? ((await tx.store.get(
            CANCELLED_WALLET_ERASURE_KEY,
          )) as IAppResetMarker['desktopWalletErasure'])
        : undefined;
    const updateCancelledErasure = () => {
      if (outcome === 'completed') {
        return Promise.all([
          tx.store.delete(CANCELLED_WALLET_ERASURE_KEY),
          tx.store.delete(DESKTOP_BACKUP_RESTORE_KEY),
        ]);
      }
      if (reconciledBuckets) {
        return tx.store.put(
          {
            clearedBuckets: [
              ...new Set([
                ...(previousErasure?.clearedBuckets ?? []),
                ...reconciledBuckets,
              ]),
            ],
          },
          CANCELLED_WALLET_ERASURE_KEY,
        );
      }
    };
    await Promise.all([
      platformEnv.isDesktop ? updateCancelledErasure() : undefined,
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
    void tx.done.catch(() => undefined);
    const [pending, generation] = await Promise.all([
      tx.store.get(KEY),
      tx.store.get(WALLET_CONNECT_RESET_GENERATION_KEY),
    ]);
    await tx.done;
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
    void tx.done.catch(() => undefined);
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
    await Promise.all([tx.store.delete(WALLET_MIGRATION_BLOCK_KEY), tx.done]);
  });
}

export async function writeWalletMigrationBlock(value: string): Promise<void> {
  if (!globalThis.indexedDB) return;
  return withResetControl(async (db) => {
    const tx = db.transaction(STORE, 'readwrite');
    await Promise.all([
      tx.store.put(value, WALLET_MIGRATION_BLOCK_KEY),
      tx.done,
    ]);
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
    void tx.done.catch(() => undefined);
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
    void tx.done.catch(() => undefined);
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
