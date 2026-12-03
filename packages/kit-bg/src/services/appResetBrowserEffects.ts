import type { IDBPDatabase } from 'idb';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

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

export function createAppResetSummary(
  openResetControl: () => Promise<IDBPDatabase>,
  store: string,
) {
  let resetSummary:
    | { entries: Map<string, IResetSummaryEntry>; truncated: boolean }
    | undefined;

  function shouldStoreResetSummary() {
    return (
      (!platformEnv.isDesktop && platformEnv.isWeb) ||
      platformEnv.isExtensionBackground
    );
  }

  function beginAppResetSummary() {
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

  function getAppResetSummaryRecorder() {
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
        entry.elapsedMs = Math.min(
          1_000_000,
          Math.max(0, Math.round(elapsedMs)),
        );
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

  async function saveAppResetSummary(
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
          await db.put(store, receipt, SUMMARY_KEY);
        }
      } finally {
        db.close();
      }
    });
  }

  async function getAppResetSummaryLog(): Promise<string> {
    if (!shouldStoreResetSummary() || !globalThis.indexedDB) return '';
    const summary = await withSummaryDeadline(async (isActive) => {
      const db = await openResetControl();
      try {
        const receipt: unknown = isActive()
          ? await db.get(store, SUMMARY_KEY)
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
  return {
    beginAppResetSummary,
    getAppResetSummaryRecorder,
    getAppResetSummaryLog,
    saveAppResetSummary,
  };
}

let channel: BroadcastChannel | undefined;

export function listenForAppReset(controlName: string, onIsolate: () => void) {
  // Desktop sessions reset through the Electron restart path. Standalone web
  // tabs can otherwise keep operating from their independent in-memory state.
  if (
    !platformEnv.isWeb ||
    platformEnv.isJest ||
    typeof BroadcastChannel === 'undefined' ||
    channel
  )
    return;
  channel = new BroadcastChannel(controlName);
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
