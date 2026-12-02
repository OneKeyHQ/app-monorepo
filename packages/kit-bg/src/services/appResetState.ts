import { openDB } from 'idb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const STORE = 'control';
const KEY = 'pending';
const WALLET_CONNECT_RESET_GENERATION_KEY = 'wallet-connect-reset-generation';
const WALLET_MIGRATION_BLOCK_KEY = 'wallet-migration-block';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';
const SUMMARY_KEY = 'last-reset-summary';
const SUMMARY_MAX_ENTRIES = 64;
const SUMMARY_IO_DEADLINE_MS = 100;
const SUMMARY_STAGES = new Set([
  'resetMarker',
  'clearResetMarker',
  'remote',
  'remoteAuth',
  'remoteNotification',
  'remoteGoogle',
  'cloudSync',
  'supportVisitor',
  'recoveryDrain',
  'identityStorage',
  'keylessStorage',
  'walletEncryptionKeys',
  'biometricStorage',
  'privacyChain',
  'privacyChainRetry',
  'cacheStorage',
  'appStorage',
  'legacyAppStorage',
  'syncStorage',
  'snapshotCaches',
  'browserStorage',
  'browserSessionStorage',
  'extensionPageStorage',
  'extensionStorage',
  'extensionSessionStorage',
  'logPersistence',
  'walletDatabase',
  'legacyWalletDatabase',
  'cryptoKeyIndexedDB',
  'walletConnectIndexedDB',
  'walletConnectDrain',
  'walletMigrationBlock',
  'listIndexedDBs',
  'listStorageBuckets',
  'localCleanup',
  'restart',
]);
const SUMMARY_STAGE_PREFIXES = [
  'walletDatabase:',
  'legacyV5WalletDatabase:',
  'simpleDbCredentials:',
  'optionalIndexedDB:',
  'storageBucket:',
  'optionalBucket:',
  'deleteIndexedDB:',
];
const SUMMARY_EVENTS = new Set([
  'start',
  'cleared',
  'completed',
  'failed',
  'timeout',
  'blocked',
  'skipped',
  'clear_failed',
  'cancel_failed',
  'reset_completed',
]);

type IResetSummaryEntry = {
  stage: string;
  result: string;
  blocked?: true;
  elapsedMs?: number;
};

let resetSummary:
  | { entries: Map<string, IResetSummaryEntry>; truncated: boolean }
  | undefined;

function shouldStoreResetSummary() {
  return (
    (!platformEnv.isDesktop && platformEnv.isWeb) ||
    platformEnv.isExtensionBackground
  );
}

export function beginAppResetSummary() {
  resetSummary = shouldStoreResetSummary()
    ? { entries: new Map<string, IResetSummaryEntry>(), truncated: false }
    : undefined;
  return getAppResetSummaryRecorder();
}

function isPrioritySummaryStage(stage: string) {
  return (
    SUMMARY_STAGES.has(stage) ||
    stage.startsWith('walletDatabase:') ||
    stage.startsWith('legacyV5WalletDatabase:') ||
    stage.startsWith('simpleDbCredentials:')
  );
}

export function getAppResetSummaryRecorder() {
  const summary = resetSummary;
  return (stage: string, event: string, elapsedMs?: number) => {
    if (
      !summary ||
      !SUMMARY_EVENTS.has(event) ||
      !(
        SUMMARY_STAGES.has(stage) ||
        SUMMARY_STAGE_PREFIXES.some((prefix) => stage.startsWith(prefix))
      ) ||
      !/^[a-zA-Z0-9:_-]{1,104}$/.test(stage) ||
      /[0-9a-f]{24,}/i.test(stage)
    ) {
      return;
    }
    const { entries } = summary;
    const previous = entries.get(stage);
    if (event === 'blocked' && previous?.result === 'timeout') {
      previous.blocked = true;
      return;
    }
    let result = event;
    if (event === 'start') result = 'started-result-unknown';
    if (event === 'clear_failed' || event === 'cancel_failed')
      result = 'failed';
    if (!entries.has(stage) && entries.size >= SUMMARY_MAX_ENTRIES) {
      summary.truncated = true;
      if (
        !isPrioritySummaryStage(stage) &&
        result !== 'failed' &&
        result !== 'timeout' &&
        result !== 'blocked'
      ) {
        return;
      }
      const replaceable = [...entries.values()].find(
        (entry) =>
          !isPrioritySummaryStage(entry.stage) &&
          entry.result !== 'failed' &&
          entry.result !== 'timeout' &&
          !entry.blocked,
      );
      if (!replaceable) return;
      entries.delete(replaceable.stage);
    }
    // A timeout is followed by "failed" in the regular stage logger.
    if (previous?.result === 'timeout' && event === 'failed') return;
    const entry: IResetSummaryEntry = {
      stage,
      result,
    };
    if (event === 'blocked' || previous?.blocked) entry.blocked = true;
    if (typeof elapsedMs === 'number' && Number.isFinite(elapsedMs)) {
      entry.elapsedMs = Math.min(1_000_000, Math.max(0, Math.round(elapsedMs)));
    }
    entries.set(stage, entry);
  };
}

async function withSummaryDeadline<T>(
  task: (isActive: () => boolean) => Promise<T>,
): Promise<T | undefined> {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task(() => active),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(resolve, SUMMARY_IO_DEADLINE_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    active = false;
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function saveAppResetSummary(
  outcome: 'cleanup-completed' | 'reset-failed' = 'cleanup-completed',
): Promise<void> {
  const summary = resetSummary;
  resetSummary = undefined;
  if (!summary?.entries.size || !globalThis.indexedDB) return;
  const receipt = {
    timestamp: Date.now(),
    outcome,
    truncated: summary.truncated,
    entries: [...summary.entries.values()],
  };
  await withSummaryDeadline(async (isActive) => {
    const db = await openResetControl();
    try {
      if (isActive()) {
        await db.put(STORE, receipt, SUMMARY_KEY);
      }
    } finally {
      db.close();
    }
  });
}

export async function getAppResetSummaryLog(): Promise<string> {
  if (!shouldStoreResetSummary() || !globalThis.indexedDB) return '';
  const summary = await withSummaryDeadline(async (isActive) => {
    const db = await openResetControl();
    try {
      const receipt: unknown = isActive()
        ? await db.get(STORE, SUMMARY_KEY)
        : undefined;
      return receipt;
    } finally {
      db.close();
    }
  });
  return summary
    ? `\n[Last Reset App summary] ${JSON.stringify(summary)}\n`
    : '';
}

export type IAppResetMarker = {
  operationId: string;
  preserveBackupRecovery: boolean;
  desktopIndexedDBCleanup?: true;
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
  blockWalletMigration = false,
): Promise<void> {
  if (!globalThis.indexedDB) return;
  const db = await openResetControl();
  try {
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
  } finally {
    db.close();
  }
}

export async function readWalletConnectResetState(): Promise<{
  pending: boolean;
  generation: string | undefined;
}> {
  if (!globalThis.indexedDB) return { pending: false, generation: undefined };
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE);
    const [pending, generation] = await Promise.all([
      tx.store.get(KEY),
      tx.store.get(WALLET_CONNECT_RESET_GENERATION_KEY),
    ]);
    return {
      pending: Boolean(pending),
      generation: typeof generation === 'string' ? generation : undefined,
    };
  } finally {
    db.close();
  }
}

export async function isWalletMigrationBlockedByReset(): Promise<boolean> {
  if (!globalThis.indexedDB) return false;
  const db = await openResetControl();
  try {
    return Boolean(await db.get(STORE, WALLET_MIGRATION_BLOCK_KEY));
  } finally {
    db.close();
  }
}

export async function unblockWalletMigrationAfterReset(
  operationId: string,
): Promise<void> {
  if (!globalThis.indexedDB) return;
  const db = await openResetControl();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    if ((await tx.store.get(WALLET_MIGRATION_BLOCK_KEY)) === operationId) {
      await tx.store.delete(WALLET_MIGRATION_BLOCK_KEY);
    }
    await tx.done;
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
    if (event.data === 'completed' || event.data === 'cancelled') {
      globalThis.location.reload();
    }
  };
}

export function broadcastAppReset(
  stage: 'isolating' | 'completed' | 'cancelled',
) {
  channel?.postMessage(stage);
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
