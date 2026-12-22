import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { ComponentType, ReactNode } from 'react';

import { OverlayView } from '@onekeyfe/react-native-native-overlay';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { registerSwrCacheMutationInvalidation } from '@onekeyhq/kit/src/utils/swrCacheMutationInvalidation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';
import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import type { IBootRecoveryInteractiveOperationController } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import {
  EAppRestartMode,
  appRestart,
} from '@onekeyhq/shared/src/modules3rdParty/appRestart';
import { callNativeStorage } from '@onekeyhq/shared/src/storage/nativeStorageBridge';
import {
  dismissNativeStorageRecovery,
  getRequestedNativeStorageRecovery,
  getRequestedNativeStorageRecoveryTestSessionId,
  setNativeAppStorageEmergencyStatus,
  subscribeNativeStorageRecovery,
} from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import type { INativeStorageRecoveryTestRequest } from '@onekeyhq/shared/src/storage/nativeStorageRecoveryTestTypes';
import { getNativeStorageMigrationRecoveryTarget } from '@onekeyhq/shared/src/storage/nativeStorageTypes';
import type {
  INativeAppStorageEmergencyStatus,
  INativeAppStorageRepairSummary,
  INativeStorageMigrationRecoveryTarget,
} from '@onekeyhq/shared/src/storage/nativeStorageTypes';

import {
  bootstrapNativeStorage,
  hydrateColdStartSnapshotAfterRuntimeLaunch,
} from './bootstrapNativeStorage';
import { runJotaiMainHydration } from './jotaiMainHydrationGate';
import { hideNativeStorageBootstrapSplash } from './nativeStorageBootstrapSplash';

import type { INativeStorageBootstrapErrorScreenProps } from './NativeStorageBootstrapErrorScreen';

let AppComponent: ComponentType<Record<string, unknown>> | undefined;
let bootstrapError: Error | undefined;
let bootstrapErrorTitle = 'Storage initialization failed';
let bootstrapRecoveryTarget: INativeStorageMigrationRecoveryTarget | undefined;
let bootstrapPromise: Promise<void> | undefined;
let bootstrapRetryPromise: Promise<void> | undefined;
let storageRepairPromise: Promise<void> | undefined;
let recoveryRestartPromise: Promise<void> | undefined;
type IActiveRecoveryCleanup = (
  shouldNotify?: boolean,
  transferLease?: boolean,
) => (() => void) | undefined;
let bootstrapRetryInProgress = false;
let activeBootstrapRetryCleanup: IActiveRecoveryCleanup | undefined;
let recoveryRestartInProgress = false;
let storageRepairInProgress = false;
let storageRepairCompleted = false;
let storageEmergencyModeEnabled = false;
let storageRepairCanReset = false;
let storageRepairError: string | undefined;
let storageRepairSummary: INativeAppStorageRepairSummary | undefined;
let bootstrapGeneration = 0;

let mainRuntimeGenerationPromise: Promise<number | null> | undefined =
  BootRecovery.getRuntimeGeneration?.('main')?.catch(() => null);

async function resolveMainRuntimeGeneration(): Promise<number | null> {
  const initial = await Promise.resolve(mainRuntimeGenerationPromise).catch(
    () => null,
  );
  if (typeof initial === 'number' && initial > 0) {
    return initial;
  }
  const retryPromise = BootRecovery.getRuntimeGeneration?.('main')?.catch(
    () => null,
  );
  const retried = await Promise.resolve(retryPromise).catch(() => null);
  if (typeof retried === 'number' && retried > 0) {
    mainRuntimeGenerationPromise = Promise.resolve(retried);
    return retried;
  }
  return null;
}
type IBootstrapFailureStage = 'app' | 'jotai' | 'runtime-launch' | 'storage';
let bootstrapFailureStage: IBootstrapFailureStage | undefined;
const subscribers = new Set<() => void>();
// Bumped on every notify so the root can detect a notify that fired between
// its render and its subscription (the gate can settle in that window).
let bootstrapStateVersion = 0;
const NATIVE_STORAGE_BOOTSTRAP_TIMEOUT_MS = 65_000;
const NATIVE_STORAGE_BOOTSTRAP_TIMEOUT_MESSAGE =
  'Native storage bootstrap timed out after 65 seconds';
// Bounded lease durations for user-initiated storage recovery on iOS:
// repair/emergency runs legacy AsyncStorage scan/commit plus full storage
// bootstrap (65s timeout) and Jotai hydration; bootstrap retry covers the
// pending-epoch safeguard plus the 65s bootstrap timeout and App evaluation/
// mount (or a handed-off restart); direct restart/close only restarts. All
// share the native 90s per-generation cap.
const STORAGE_REPAIR_OPERATION_MAX_DURATION_MS = 90_000;
const STORAGE_BOOTSTRAP_RETRY_OPERATION_MAX_DURATION_MS = 75_000;
const STORAGE_REPAIR_RESTART_OPERATION_MAX_DURATION_MS = 15_000;

function notifySubscribers() {
  bootstrapStateVersion += 1;
  subscribers.forEach((subscriber) => subscriber());
}

function subscribeBootstrapState(subscriber: () => void) {
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
  };
}

function getBootstrapStateVersion() {
  return bootstrapStateVersion;
}

function initializeJotaiFromBackground() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { default: backgroundApiProxy } =
    require('@onekeyhq/kit/src/background/instance/backgroundApiProxy') as typeof import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
  return runJotaiMainHydration(() =>
    backgroundApiProxy.initializeJotaiFromBackground(),
  );
}

function callStorageRecoveryTest(request: INativeStorageRecoveryTestRequest) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { default: backgroundApiProxy } =
    require('@onekeyhq/kit/src/background/instance/backgroundApiProxy') as typeof import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
  return backgroundApiProxy.serviceDevSetting.nativeStorageRecoveryTest(
    request,
  );
}

async function releaseStorageRecoveryTestFault() {
  const sessionId = getRequestedNativeStorageRecoveryTestSessionId();
  if (!sessionId || storageRepairInProgress) return;
  storageRepairInProgress = true;
  notifySubscribers();
  try {
    await callStorageRecoveryTest({ action: 'releaseFault', sessionId });
    storageRepairError = 'Simulated fault cleared. Retry repair to continue.';
  } catch {
    storageRepairError =
      'Could not clear the simulated fault. Reopen the test panel.';
  } finally {
    storageRepairInProgress = false;
    notifySubscribers();
  }
}

/** Each stage of the gate that holds the first frame, so a startup
 *  regression can be attributed to one of them instead of the whole wait. */
function logBootstrapStage(stage: string, startedAt: number) {
  try {
    const { NativeLogger, LogLevel } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/modules3rdParty/react-native-file-logger') as typeof import('@onekeyhq/shared/src/modules3rdParty/react-native-file-logger');
    const mainEntryStartedAt = (
      globalThis as unknown as { __ONEKEY_MAIN_ENTRY_START__?: number }
    ).__ONEKEY_MAIN_ENTRY_START__;
    NativeLogger.write(
      LogLevel.Info,
      `[StartupTiming] gate stage ${stage} took ${Date.now() - startedAt}ms (+${
        Date.now() - (mainEntryStartedAt ?? Date.now())
      }ms)`,
    );
  } catch {
    // Logging is best-effort during bootstrap.
  }
}

function withNativeBootstrapTimeout(promise: Promise<boolean>) {
  return new Promise<boolean>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(NATIVE_STORAGE_BOOTSTRAP_TIMEOUT_MESSAGE));
    }, NATIVE_STORAGE_BOOTSTRAP_TIMEOUT_MS);

    void promise.then(
      (shouldMountApp) => {
        clearTimeout(timer);
        resolve(shouldMountApp);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const BACKGROUND_RECONCILIATION_RETRY_DELAYS_MS = [1000, 3000, 10_000];
let backgroundReconciliationPending = false;
let backgroundReconciliationGeneration: number | undefined;

/**
 * The half of startup that needs bg, once it no longer holds the first frame.
 *
 * Both steps still matter after the mount: the mirrors are how this runtime's
 * writes reach the settings store, and the RPC hydration is canonical — it
 * carries anything bg changed while it was booting. Failing them silently
 * would leave writes queued forever, so retry with capped backoff until bg
 * becomes ready or a new bootstrap generation supersedes this one.
 */
function startBackgroundRuntimeReconciliation({
  force,
  generation,
}: {
  force: boolean;
  generation: number;
}) {
  if (backgroundReconciliationGeneration === generation) return;
  backgroundReconciliationPending = true;
  backgroundReconciliationGeneration = generation;
  void (async () => {
    for (let attempt = 0; ; attempt += 1) {
      if (generation !== bootstrapGeneration) {
        return;
      }
      const startedAt = Date.now();
      try {
        await bootstrapNativeStorage({ force: force && attempt === 0 });
        if (generation !== bootstrapGeneration) {
          return;
        }
        await initializeJotaiFromBackground();
        if (generation !== bootstrapGeneration) return;
        backgroundReconciliationPending = false;
        logBootstrapStage('background runtime reconciled', startedAt);
        return;
      } catch (error) {
        const delayMs =
          BACKGROUND_RECONCILIATION_RETRY_DELAYS_MS[
            Math.min(
              attempt,
              BACKGROUND_RECONCILIATION_RETRY_DELAYS_MS.length - 1,
            )
          ];
        writeBootstrapError(
          `[StartupTiming] background runtime reconciliation failed (attempt ${
            attempt + 1
          }): ${error instanceof Error ? error.message : String(error)}; retrying in ${delayMs}ms`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  })().finally(() => {
    if (backgroundReconciliationGeneration === generation) {
      backgroundReconciliationGeneration = undefined;
    }
  });
}

function writeBootstrapError(
  message: string,
  level: 'info' | 'error' = 'error',
) {
  try {
    const { NativeLogger, LogLevel } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/modules3rdParty/react-native-file-logger') as typeof import('@onekeyhq/shared/src/modules3rdParty/react-native-file-logger');
    NativeLogger.write(
      level === 'error' ? LogLevel.Error : LogLevel.Info,
      message,
    );
  } catch {
    // Logging is best-effort during bootstrap.
  }
}

/**
 * Native cold-start gate.
 *
 * Native main and bg are isolated JS runtimes that start concurrently. The
 * business App must not mount until this runtime holds the state it renders
 * from — but that state is now readable here: settings, the cold-start cache
 * and the Jotai store are MMKV files this runtime opens itself.
 *
 * So the gate has two shapes. When the Jotai store hydrates from its file,
 * nothing here waits for bg: the mirrors and the canonical RPC hydration
 * reconcile behind the first frame. When it cannot — Travel Mode, a store
 * still on AsyncStorage, an empty store — the old order stands and bg gates
 * the mount, because then bg is the only one who knows.
 *
 * Whichever shape it takes, the Travel Mode runtime launch is acknowledged
 * first: every synchronous read is masked until it is, so a cache read placed
 * above it silently finds nothing (OK-61505).
 */
function startBootstrap(force = false, onBeforeNotify?: () => void) {
  if (!force && bootstrapPromise) {
    return bootstrapPromise;
  }
  const generation = (bootstrapGeneration += 1);
  bootstrapError = undefined;
  bootstrapFailureStage = undefined;
  bootstrapRecoveryTarget = undefined;
  recoveryRestartInProgress = false;
  notifySubscribers();
  let stage: IBootstrapFailureStage = 'runtime-launch';
  const bootstrapWork = (async () => {
    const { travelModeManager } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/travelMode') as typeof import('@onekeyhq/shared/src/travelMode');
    const { completeTravelModeRuntimeLaunchAcknowledgement } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/travelMode/runtimeLaunchAcknowledgement') as typeof import('@onekeyhq/shared/src/travelMode/runtimeLaunchAcknowledgement');
    const runtimeLaunchStartedAt = Date.now();
    const runtimeLaunchAcknowledged =
      await completeTravelModeRuntimeLaunchAcknowledgement(travelModeManager);
    logBootstrapStage('travel mode runtime launch', runtimeLaunchStartedAt);
    if (!runtimeLaunchAcknowledged) {
      throw new OneKeyLocalError('Unknown error');
    }
    if (generation !== bootstrapGeneration) {
      return false;
    }
    hydrateColdStartSnapshotAfterRuntimeLaunch();

    stage = 'jotai';
    const jotaiStartedAt = Date.now();
    const { hydrateJotaiFromNativeStorage } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/kit-bg/src/states/jotai/jotaiInitFromNativeStorage') as typeof import('@onekeyhq/kit-bg/src/states/jotai/jotaiInitFromNativeStorage');
    const fastHydration = await hydrateJotaiFromNativeStorage();
    logBootstrapStage(
      fastHydration.hydrated
        ? `jotai from its own file (${fastHydration.atomCount} atoms)`
        : `jotai file hydration skipped (${fastHydration.reason ?? 'unknown'})`,
      jotaiStartedAt,
    );
    if (generation !== bootstrapGeneration) {
      return false;
    }

    if (fastHydration.hydrated) {
      // Everything below this line needs bg, and nothing above it does.
      startBackgroundRuntimeReconciliation({ force, generation });
    } else {
      stage = 'storage';
      const storageStartedAt = Date.now();
      await bootstrapNativeStorage({ force });
      logBootstrapStage('storage mirrors', storageStartedAt);
      if (generation !== bootstrapGeneration) {
        return false;
      }
      stage = 'jotai';
      const rpcStartedAt = Date.now();
      await initializeJotaiFromBackground();
      logBootstrapStage('jotai from background', rpcStartedAt);
      if (generation !== bootstrapGeneration) {
        return false;
      }
    }

    return generation === bootstrapGeneration;
  })();
  const nextPromise = withNativeBootstrapTimeout(bootstrapWork)
    .then((shouldMountApp) => {
      if (!shouldMountApp || generation !== bootstrapGeneration) return;
      stage = 'app';
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      AppComponent = (require('../../App') as typeof import('../../App'))
        .default;
      const bootRecoveryCheckpointStartedAt = Date.now();
      void resolveMainRuntimeGeneration().then((capturedGeneration) => {
        if (generation !== bootstrapGeneration) {
          return;
        }
        try {
          BootRecovery.markBackgroundRuntimeReady(
            'main_storage_bootstrap',
            capturedGeneration,
          );
        } catch {
          logBootstrapStage(
            'boot recovery main checkpoint failed',
            bootRecoveryCheckpointStartedAt,
          );
        }
      });
      if (typeof globalThis.nativePerformanceNow === 'function') {
        globalThis.$$onekeyAppWillMountFromPerformanceNow =
          // eslint-disable-next-line @typescript-eslint/no-unsafe-call
          globalThis.nativePerformanceNow();
        if (__DEV__) {
          // eslint-disable-next-line no-console
          console.log(
            'onekeyAppWillMountFromPerformanceNow',
            (globalThis.$$onekeyAppWillMountFromPerformanceNow || 0) -
              (globalThis.$$onekeyJsReadyFromPerformanceNow || 0),
          );
        }
      }
    })
    .catch((error: unknown) => {
      if (generation !== bootstrapGeneration) {
        return;
      }
      bootstrapError =
        error instanceof Error ? error : new Error(String(error));
      bootstrapFailureStage = stage;
      bootstrapRecoveryTarget = getNativeStorageMigrationRecoveryTarget(error);
      if (stage === 'storage') {
        bootstrapErrorTitle = 'Storage initialization failed';
      } else if (stage === 'runtime-launch') {
        bootstrapErrorTitle = 'Runtime launch verification failed';
      } else if (stage === 'jotai') {
        bootstrapErrorTitle = 'State initialization failed';
      } else {
        bootstrapErrorTitle = 'App startup failed';
      }
      bootstrapPromise = undefined;
      hideNativeStorageBootstrapSplash();
    })
    .finally(() => {
      onBeforeNotify?.();
      if (generation === bootstrapGeneration) {
        notifySubscribers();
      }
    });
  bootstrapPromise = nextPromise;
  return bootstrapPromise;
}

async function clearPendingTravelModeLaunchEpochForRecoveryBestEffort() {
  try {
    const { clearPendingTravelModeLaunchEpochForRecovery } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/travelMode/nativeLaunchEpoch') as typeof import('@onekeyhq/shared/src/travelMode/nativeLaunchEpoch');
    return await clearPendingTravelModeLaunchEpochForRecovery();
  } catch {
    // A storage recovery action must continue even if this safeguard fails.
    return false;
  }
}

function retryBootstrapAfterFailure(
  beginRetryOperation?: () => (() => void) | undefined,
): Promise<void> {
  if (bootstrapRetryPromise) {
    return bootstrapRetryPromise;
  }
  const activeOperationPromise = storageRepairPromise ?? recoveryRestartPromise;
  if (activeOperationPromise) {
    return activeOperationPromise;
  }
  if (AppComponent || !bootstrapError || getRequestedNativeStorageRecovery()) {
    return Promise.resolve();
  }
  const retryGeneration = bootstrapGeneration;
  recoveryRestartInProgress = false;
  const endOperation = beginRetryOperation?.();
  let finalized = false;
  const nextPromiseRef: { current?: Promise<void> } = {};
  const finalizeRetry: IActiveRecoveryCleanup = (
    shouldNotify = false,
    transferLease = false,
  ) => {
    if (finalized) return undefined;
    finalized = true;
    if (activeBootstrapRetryCleanup === finalizeRetry) {
      activeBootstrapRetryCleanup = undefined;
    }
    if (
      nextPromiseRef.current &&
      bootstrapRetryPromise === nextPromiseRef.current
    ) {
      bootstrapRetryPromise = undefined;
    }
    bootstrapRetryInProgress = false;
    if (transferLease) {
      return endOperation;
    }
    endOperation?.();
    if (shouldNotify) {
      notifySubscribers();
    }
    return undefined;
  };
  activeBootstrapRetryCleanup = finalizeRetry;
  bootstrapRetryInProgress = true;
  notifySubscribers();
  const nextPromise = (async () => {
    try {
      const didClearPendingTravelModeLaunchEpoch =
        await clearPendingTravelModeLaunchEpochForRecoveryBestEffort();
      if (
        finalized ||
        retryGeneration !== bootstrapGeneration ||
        storageRepairPromise ||
        recoveryRestartPromise ||
        AppComponent ||
        !bootstrapError ||
        getRequestedNativeStorageRecovery()
      ) {
        return;
      }
      if (didClearPendingTravelModeLaunchEpoch) {
        await restartAfterBootstrapFailure({
          failureStage: bootstrapFailureStage ?? 'storage',
          reason: 'storage.bootstrap.retry.travel-mode-pending-epoch-cleared',
          travelModeRecoveryCompleted: true,
        });
        return;
      }
      await startBootstrap(true, () => {
        finalizeRetry(false);
      });
    } finally {
      finalizeRetry(true);
    }
  })();
  nextPromiseRef.current = nextPromise;
  if (!finalized) {
    bootstrapRetryPromise = nextPromise;
  }
  return nextPromise;
}

function restartAfterBootstrapFailure({
  failureStage,
  reason,
  travelModeRecoveryCompleted = false,
  beginRestartOperation,
}: {
  failureStage: IBootstrapFailureStage;
  reason: string;
  travelModeRecoveryCompleted?: boolean;
  beginRestartOperation?: () => (() => void) | undefined;
}): Promise<void> {
  const activePromise = recoveryRestartPromise ?? storageRepairPromise;
  if (activePromise) {
    return activePromise;
  }
  if (activeBootstrapRetryCleanup) {
    bootstrapGeneration += 1;
  }
  const transferredEndOperation = activeBootstrapRetryCleanup?.(false, true);
  const restartGeneration = bootstrapGeneration;
  const endOperation = transferredEndOperation ?? beginRestartOperation?.();
  let restartScheduled = false;
  recoveryRestartInProgress = true;
  notifySubscribers();
  const nextPromise = (async () => {
    if (!travelModeRecoveryCompleted) {
      await clearPendingTravelModeLaunchEpochForRecoveryBestEffort();
      if (restartGeneration !== bootstrapGeneration || storageRepairPromise) {
        return;
      }
    }
    await appRestart({
      mode: EAppRestartMode.All,
      reason,
    });
    restartScheduled = true;
  })()
    .catch((error: unknown) => {
      if (restartGeneration !== bootstrapGeneration) {
        return;
      }
      bootstrapError =
        error instanceof Error ? error : new Error(String(error));
      bootstrapErrorTitle =
        failureStage === 'runtime-launch'
          ? 'Runtime restart failed'
          : 'App restart recovery failed';
      bootstrapFailureStage = failureStage;
      hideNativeStorageBootstrapSplash();
    })
    .finally(() => {
      if (recoveryRestartPromise === nextPromise) {
        recoveryRestartPromise = undefined;
      }
      recoveryRestartInProgress = restartScheduled;
      endOperation?.();
      notifySubscribers();
    });
  recoveryRestartPromise = nextPromise;
  return recoveryRestartPromise;
}

function startStorageRepair(
  target: INativeStorageMigrationRecoveryTarget,
  action:
    | 'prepare'
    | 'complete'
    | 'reset'
    | 'close'
    | 'restart'
    | 'emergency' = 'prepare',
  force = false,
  beginRepairOperation?: () => (() => void) | undefined,
) {
  const activeOperationPromise =
    storageRepairPromise ?? recoveryRestartPromise ?? bootstrapRetryPromise;
  if (activeOperationPromise) {
    return activeOperationPromise;
  }
  // Invalidate the old reconciliation loop before touching the storage owner.
  bootstrapGeneration += 1;
  const endOperation = beginRepairOperation?.();
  recoveryRestartInProgress = false;
  storageRepairInProgress = true;
  if (action !== 'close') storageRepairCompleted = false;
  storageRepairCanReset = false;
  storageRepairError = undefined;
  notifySubscribers();
  const testSessionId = getRequestedNativeStorageRecoveryTestSessionId();
  writeBootstrapError(
    `[NativeStorageRecovery] target=${target} phase=${action}-start test=${Boolean(testSessionId)}`,
    'info',
  );
  let restartScheduled = false;
  const nextPromise = (async () => {
    if (action === 'close' || action === 'restart') {
      if (
        action === 'close' &&
        (target !== 'appStorage' ||
          (!storageRepairCompleted && !storageEmergencyModeEnabled))
      ) {
        throw new OneKeyLocalError('Storage repair has not completed');
      }
      // Closing only refreshes the runtimes; storage was already committed.
      let restartReason = testSessionId
        ? 'storage.migration.test.repaired'
        : 'storage.migration.repaired';
      if (action === 'restart') restartReason = 'storage.migration.incomplete';
      if (storageEmergencyModeEnabled)
        restartReason = 'storage.migration.emergency';
      await appRestart({
        mode: EAppRestartMode.All,
        reason: restartReason,
      });
      restartScheduled = true;
      return;
    }
    if (target === 'appStorage' && action === 'emergency') {
      if (testSessionId)
        throw new OneKeyLocalError(
          'Real emergency continuation is unavailable for isolated test sessions',
        );
      const status = await callNativeStorage<INativeAppStorageEmergencyStatus>({
        scope: 'recovery',
        operation: 'enableEmergencyAppStorage',
        confirmed: true,
      });
      if (status?.mode !== 'emergency' || status.phase !== 'active')
        throw new OneKeyLocalError('Emergency mode was not durably activated');
      storageEmergencyModeEnabled = true;
      setNativeAppStorageEmergencyStatus(status);
      await bootstrapNativeStorage({ force: true });
      await initializeJotaiFromBackground();
      return;
    }
    if (target === 'appStorage' && action === 'prepare') {
      storageRepairSummary = undefined;
      const summary = testSessionId
        ? (
            await callStorageRecoveryTest({
              action: 'prepare',
              sessionId: testSessionId,
            })
          ).summary
        : await callNativeStorage<INativeAppStorageRepairSummary | undefined>({
            scope: 'recovery',
            operation: 'prepareMigrationRepair',
            target,
          });
      if (!summary)
        throw new OneKeyLocalError(
          'Storage repair is unavailable in this runtime',
        );
      storageRepairSummary = summary;
      if (
        summary.successfulCount === 0 ||
        summary.failedCount > 0 ||
        !summary.scanComplete
      )
        return;
    }
    if (target === 'appStorage') {
      if (!storageRepairSummary)
        throw new OneKeyLocalError('Please run storage repair again');
      if (testSessionId) {
        await callStorageRecoveryTest({
          action: 'complete',
          sessionId: testSessionId,
          repairId: storageRepairSummary.repairId,
          force,
        });
      } else {
        await callNativeStorage<void>({
          scope: 'recovery',
          operation: 'completeMigrationRepair',
          target,
          repairId: storageRepairSummary.repairId,
          force,
        });
        // Native finalization has verified storage. A later state-refresh
        // failure must still allow a restart without repeating finalization.
        storageRepairCompleted = true;
      }
    } else if (action === 'reset') {
      await callNativeStorage<void>({
        scope: 'recovery',
        operation: 'resetMigrationTarget',
        target,
      });
    }
    if (testSessionId) {
      const result = await callStorageRecoveryTest({
        action: 'verify',
        sessionId: testSessionId,
      });
      if (!result.snapshot.verification?.passed)
        throw new OneKeyLocalError('Storage recovery test verification failed');
    } else {
      await bootstrapNativeStorage({ force: true });
      await initializeJotaiFromBackground();
    }
    if (target === 'appStorage') {
      if (testSessionId !== getRequestedNativeStorageRecoveryTestSessionId()) {
        throw new OneKeyLocalError(
          'Storage repair request changed. Please retry.',
        );
      }
      storageRepairCompleted = true;
      writeBootstrapError(
        `[NativeStorageRecovery] target=${target} result=verified awaitingClose=true test=${Boolean(testSessionId)}`,
        'info',
      );
      return;
    }
    writeBootstrapError(
      `[NativeStorageRecovery] target=${target} result=verified restarting=true`,
      'info',
    );
    // Both heaps can retain values from the failed store. Restart both only
    // after canonical storage and state hydration have passed verification.
    await appRestart({
      mode: EAppRestartMode.All,
      reason: 'storage.migration.repaired',
    });
    restartScheduled = true;
  })()
    .catch((error: unknown) => {
      storageRepairCanReset =
        target === 'jotai' &&
        action !== 'reset' &&
        getNativeStorageMigrationRecoveryTarget(error) === target;
      if (storageEmergencyModeEnabled) {
        storageRepairError =
          'Emergency storage mode is active, but app state could not be refreshed or restarted. Close to restart, or fully close and reopen the app. Migration is not complete.';
      } else if (storageRepairCompleted) {
        storageRepairError =
          action === 'close'
            ? 'Storage repair is complete, but the app could not restart. Please close and reopen the app.'
            : 'Storage repair is complete, but app state could not be refreshed. Close to restart the app.';
      } else if (action === 'restart') {
        storageRepairError =
          'The app could not restart. Storage still needs repair. Please retry or close and reopen the app.';
      } else if (storageRepairCanReset) {
        storageRepairError =
          'The storage could not be recovered. You can rebuild the affected local storage to continue.';
      } else {
        storageRepairError =
          'Storage repair failed. Please retry or restart the app. See the device log for details.';
      }
      writeBootstrapError(
        `[NativeStorageRecovery] target=${target} result=failed canReset=${storageRepairCanReset} errorType=${error instanceof Error ? error.name : typeof error}`,
      );
      hideNativeStorageBootstrapSplash();
    })
    .finally(() => {
      if (storageRepairPromise === nextPromise) {
        storageRepairPromise = undefined;
      }
      storageRepairInProgress = restartScheduled;
      endOperation?.();
      notifySubscribers();
    });
  storageRepairPromise = nextPromise;
  return storageRepairPromise;
}

void startBootstrap();

let ErrorScreenComponent:
  | ComponentType<INativeStorageBootstrapErrorScreenProps>
  | undefined;
let errorScreenLoadPromise: Promise<void> | undefined;
let errorScreenLoadFailed = false;
let errorScreenFailedSegmentKey: string | undefined;

function loadErrorScreen(retry = false) {
  if (ErrorScreenComponent) return Promise.resolve();
  if (errorScreenLoadPromise) return errorScreenLoadPromise;
  errorScreenLoadFailed = false;
  const nextPromise = (async () => {
    if (retry && errorScreenFailedSegmentKey) {
      const { retrySegment } =
        await import('../splitBundle/installProdBundleLoader');
      await retrySegment(errorScreenFailedSegmentKey);
    }
    const module = await import('./NativeStorageBootstrapErrorScreen');
    ErrorScreenComponent = module.NativeStorageBootstrapErrorScreen;
    errorScreenFailedSegmentKey = undefined;
  })()
    .catch((error: unknown) => {
      errorScreenLoadFailed = true;
      const segmentKey =
        error && typeof error === 'object' && 'segmentKey' in error
          ? error.segmentKey
          : undefined;
      errorScreenFailedSegmentKey =
        typeof segmentKey === 'string' && segmentKey.startsWith('seg:')
          ? segmentKey
          : undefined;
      writeBootstrapError('[NativeStorageRecovery] screen load failed');
      hideNativeStorageBootstrapSplash();
    })
    .finally(() => {
      errorScreenLoadPromise = undefined;
      notifySubscribers();
    });
  errorScreenLoadPromise = nextPromise;
  return nextPromise;
}

// Recovery must cover native dialogs, hardware, toasts and the retained lock.
const RECOVERY_ANIMATION = {
  enter: { type: 'none' },
  exit: { type: 'none' },
} as const;

const styles = StyleSheet.create({
  app: { flex: 1 },
  // Keep Fabric hosts attached: display:none closes their native overlay windows.
  hiddenApp: { flex: 1, opacity: 0 },
  container: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  waitingDark: { backgroundColor: '#000' },
  waitingLight: { backgroundColor: '#fff' },
  fallback: { backgroundColor: '#000', padding: 24 },
  fallbackText: { color: '#fff', marginTop: 20, textAlign: 'center' },
  disabledButton: { opacity: 0.5 },
});

// Registered here, in the module that awaits the background runtime, because
// the wait is what it has to precede: a wallet removal interrupted by a crash
// is completed by bg's startup recovery, which emits its mutation event before
// this module requires `../../App` — and the event bus does not replay to a
// listener that subscribes afterwards. Module scope, so no component has to
// mount first.
registerSwrCacheMutationInvalidation();

let lastRecoveryTestSessionId: string | undefined;
subscribeNativeStorageRecovery(() => {
  const sessionId = getRequestedNativeStorageRecoveryTestSessionId();
  if (sessionId !== lastRecoveryTestSessionId && !storageRepairInProgress) {
    storageRepairSummary = undefined;
    storageRepairCompleted = false;
    storageRepairError = undefined;
    storageRepairCanReset = false;
  }
  lastRecoveryTestSessionId = sessionId;
  notifySubscribers();
});

function returnFromStorageRecovery() {
  // Recheck the current operation synchronously. A stale Back callback in the
  // same frame as Confirm/Repair must never detach a running mutation/restart.
  if (
    !AppComponent ||
    !getRequestedNativeStorageRecovery() ||
    storageRepairPromise ||
    recoveryRestartPromise ||
    storageRepairInProgress ||
    recoveryRestartInProgress ||
    storageRepairCompleted ||
    storageEmergencyModeEnabled
  )
    return;
  dismissNativeStorageRecovery();
  // Repair invalidates the old startup generation even if preparation fails.
  // Resume only unfinished normal initialization; Back never requests repair,
  // reset, force-refresh or restart, and an existing current run is reused.
  if (backgroundReconciliationPending) {
    startBackgroundRuntimeReconciliation({
      force: false,
      generation: bootstrapGeneration,
    });
  }
}

export function NativeStorageBootstrapRoot(props: Record<string, unknown>) {
  const backRequestRef = useRef<(() => void) | null>(null);
  const operationControllerRef =
    useRef<IBootRecoveryInteractiveOperationController | null>(null);
  useSyncExternalStore(subscribeBootstrapState, getBootstrapStateVersion);
  const requestedRecoveryTarget = useSyncExternalStore(
    subscribeNativeStorageRecovery,
    getRequestedNativeStorageRecovery,
  );
  const isDarkMode = useColorScheme() === 'dark';
  const showError = Boolean(
    (!AppComponent || requestedRecoveryTarget) &&
    (bootstrapError || requestedRecoveryTarget),
  );
  const showInteractiveRecoveryUI = Boolean(
    showError && (ErrorScreenComponent || errorScreenLoadFailed),
  );
  const keepInteractiveRecoveryHookAlive = Boolean(
    showInteractiveRecoveryUI ||
    bootstrapRetryInProgress ||
    recoveryRestartInProgress ||
    storageRepairInProgress,
  );
  const handleInteractiveRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: 'NativeStorageBootstrapErrorScreen',
    enabled: keepInteractiveRecoveryHookAlive,
    canReport:
      !storageRepairInProgress &&
      !bootstrapRetryInProgress &&
      !recoveryRestartInProgress,
    operationControllerRef,
  });
  const handleStartStorageRepair = useCallback<
    INativeStorageBootstrapErrorScreenProps['startStorageRepair']
  >(
    (target, action = 'prepare', force = false) =>
      startStorageRepair(target, action, force, () =>
        operationControllerRef.current?.beginInteractiveOperation({
          maxDurationMs:
            action === 'close' || action === 'restart'
              ? STORAGE_REPAIR_RESTART_OPERATION_MAX_DURATION_MS
              : STORAGE_REPAIR_OPERATION_MAX_DURATION_MS,
        }),
      ),
    [],
  );
  const handleRetryBootstrapAfterFailure = useCallback<
    INativeStorageBootstrapErrorScreenProps['retryBootstrapAfterFailure']
  >(
    () =>
      retryBootstrapAfterFailure(() =>
        operationControllerRef.current?.beginInteractiveOperation({
          maxDurationMs: STORAGE_BOOTSTRAP_RETRY_OPERATION_MAX_DURATION_MS,
        }),
      ),
    [],
  );
  const handleRestartAfterBootstrapFailure = useCallback<
    INativeStorageBootstrapErrorScreenProps['restartAfterBootstrapFailure']
  >(
    (options) =>
      restartAfterBootstrapFailure({
        ...options,
        beginRestartOperation: () =>
          operationControllerRef.current?.beginInteractiveOperation({
            maxDurationMs: STORAGE_REPAIR_RESTART_OPERATION_MAX_DURATION_MS,
          }),
      }),
    [],
  );
  useEffect(() => {
    if (showError && !ErrorScreenComponent && !errorScreenLoadFailed) {
      void loadErrorScreen();
    }
  }, [showError]);

  let recoveryContent: ReactNode;
  if (showError) {
    if (ErrorScreenComponent) {
      const errorScreen = (
        <ErrorScreenComponent
          bootstrapErrorMessage={bootstrapError?.message}
          bootstrapErrorTitle={bootstrapErrorTitle}
          bootstrapFailureStage={bootstrapFailureStage}
          recoveryTarget={requestedRecoveryTarget ?? bootstrapRecoveryTarget}
          testSessionId={getRequestedNativeStorageRecoveryTestSessionId()}
          bootstrapRetryInProgress={bootstrapRetryInProgress}
          recoveryRestartInProgress={recoveryRestartInProgress}
          storageRepairInProgress={storageRepairInProgress}
          storageRepairCompleted={storageRepairCompleted}
          storageEmergencyModeEnabled={storageEmergencyModeEnabled}
          storageRepairCanReset={storageRepairCanReset}
          storageRepairError={storageRepairError}
          storageRepairSummary={storageRepairSummary}
          hasAppComponent={Boolean(AppComponent)}
          startStorageRepair={handleStartStorageRepair}
          retryBootstrapAfterFailure={handleRetryBootstrapAfterFailure}
          restartAfterBootstrapFailure={handleRestartAfterBootstrapFailure}
          releaseStorageRecoveryTestFault={releaseStorageRecoveryTestFault}
          onBack={returnFromStorageRecovery}
          backRequestRef={backRequestRef}
        />
      );
      recoveryContent = handleInteractiveRecoveryLayout ? (
        <View
          key="storage-recovery-interactive"
          testID="storage-recovery-interactive"
          style={styles.app}
          collapsable={false}
          onLayout={handleInteractiveRecoveryLayout}
        >
          {errorScreen}
        </View>
      ) : (
        errorScreen
      );
    } else {
      recoveryContent = (
        <View
          key={
            errorScreenLoadFailed && handleInteractiveRecoveryLayout
              ? 'storage-recovery-fallback-error'
              : undefined
          }
          style={[styles.container, styles.fallback]}
          collapsable={false}
          onLayout={
            errorScreenLoadFailed ? handleInteractiveRecoveryLayout : undefined
          }
        >
          {errorScreenLoadFailed ? (
            <>
              <Text style={styles.fallbackText}>
                Could not load the storage repair screen. Retry or restart the
                app.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: recoveryRestartInProgress }}
                disabled={recoveryRestartInProgress}
                style={
                  recoveryRestartInProgress ? styles.disabledButton : undefined
                }
                onPress={() => {
                  if (recoveryRestartInProgress) return;
                  void loadErrorScreen(true);
                  notifySubscribers();
                }}
                testID="native-storage-error-screen-retry"
              >
                <Text style={styles.fallbackText}>Retry</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: recoveryRestartInProgress }}
                disabled={recoveryRestartInProgress}
                style={
                  recoveryRestartInProgress ? styles.disabledButton : undefined
                }
                onPress={() => {
                  if (recoveryRestartInProgress) return;
                  if (AppComponent) {
                    returnFromStorageRecovery();
                    return;
                  }
                  void handleRestartAfterBootstrapFailure({
                    failureStage: bootstrapFailureStage ?? 'storage',
                    reason: 'storage.recovery-screen.restart',
                  });
                }}
                testID="native-storage-error-screen-restart"
              >
                <Text style={styles.fallbackText}>
                  {AppComponent ? 'Back' : 'Restart App'}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator
                color="#fff"
                testID="native-storage-error-screen-loading"
              />
              {AppComponent ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: recoveryRestartInProgress }}
                  disabled={recoveryRestartInProgress}
                  style={
                    recoveryRestartInProgress
                      ? styles.disabledButton
                      : undefined
                  }
                  onPress={returnFromStorageRecovery}
                  testID="native-storage-error-screen-back"
                >
                  <Text style={styles.fallbackText}>Back</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      );
    }
  }
  const App = AppComponent;
  return (
    <>
      {App ? (
        <IOSBootRecoveryMainUIVisibilityProvider visible={!showError}>
          <View
            // Keep Fabric's stacking context stable when inert/hidden props change.
            collapsable={false}
            style={showError ? styles.hiddenApp : styles.app}
            pointerEvents={showError ? 'none' : 'auto'}
            accessibilityElementsHidden={showError}
            importantForAccessibility={
              showError ? 'no-hide-descendants' : 'auto'
            }
            testID="native-storage-retained-app"
          >
            <App {...props} />
          </View>
        </IOSBootRecoveryMainUIVisibilityProvider>
      ) : null}
      {showError && App ? (
        <OverlayView
          visible
          level="lock"
          presentation="fullscreen"
          animation={RECOVERY_ANIMATION}
          blocking
          backdrop={false}
          dismissOnBackPress
          onRequestDismiss={() => {
            if (backRequestRef.current) backRequestRef.current();
            else returnFromStorageRecovery();
          }}
          testID="native-storage-recovery-overlay"
        >
          {recoveryContent}
        </OverlayView>
      ) : (
        recoveryContent
      )}
      {!App && !showError ? (
        <View
          style={[
            styles.container,
            isDarkMode ? styles.waitingDark : styles.waitingLight,
          ]}
          testID="native-storage-bootstrap-waiting"
        >
          <ActivityIndicator
            color={isDarkMode ? '#fff' : '#000'}
            testID="native-storage-bootstrap-spinner"
          />
        </View>
      ) : null}
    </>
  );
}
