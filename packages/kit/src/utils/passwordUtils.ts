import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

type INativeBackgroundThreadTransportState = {
  getState?: () => string;
};

const pendingNativeLockPromises = new Set<Promise<unknown>>();
let nativeLockIntentGeneration = 0;

export async function runWithPendingNativeLock<T>(
  run: () => Promise<T>,
): Promise<T> {
  nativeLockIntentGeneration += 1;
  const pending = Promise.resolve().then(run);
  pendingNativeLockPromises.add(pending);
  try {
    return await pending;
  } finally {
    pendingNativeLockPromises.delete(pending);
  }
}

// On dual-thread native cold start, reuse hydrated local appIsLocked when unlocked;
// locked, incomplete, or warm/restarted states fall back to bg's canonical RPC.
async function isDefinitelyUnlockedOnNativeColdStart(): Promise<boolean> {
  if (
    !platformEnv.isNativeMainThread ||
    !platformEnv.enableNativeBackgroundThread
  ) {
    return false;
  }
  const transport = (
    globalThis as {
      __onekeyNativeBackgroundThreadTransport?: INativeBackgroundThreadTransportState;
    }
  ).__onekeyNativeBackgroundThreadTransport;
  const state = transport?.getState?.();
  if (state !== 'idle' && state !== 'starting') {
    return false;
  }
  // Lazy require keeps passwordUtils off the jotaiStorage module graph on
  // non-native targets; on native cold start both modules are already resident.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { globalJotaiStorageReadyHandler } =
    require('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage') as typeof import('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage');
  if (
    !globalJotaiStorageReadyHandler.isReady ||
    !globalJotaiStorageReadyHandler.hasVerifiedLockControls
  )
    return false;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { appIsLocked } =
    require('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock') as typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
  const localLocked = await appIsLocked.get();
  return localLocked === false;
}

async function readIsAppLocked(): Promise<boolean> {
  const lockGeneration = nativeLockIntentGeneration;
  if (
    pendingNativeLockPromises.size === 0 &&
    (await isDefinitelyUnlockedOnNativeColdStart()) &&
    lockGeneration === nativeLockIntentGeneration
  ) {
    return false;
  }
  let rpcGeneration = nativeLockIntentGeneration;
  let isLocked = false;
  do {
    while (pendingNativeLockPromises.size > 0) {
      await Promise.allSettled(pendingNativeLockPromises);
    }
    rpcGeneration = nativeLockIntentGeneration;
    isLocked = await backgroundApiProxy.serviceApp.isAppLocked();
  } while (!isLocked && rpcGeneration !== nativeLockIntentGeneration);
  return isLocked;
}

export const withPromptPasswordVerify = async <T>({
  run,
  options,
}: {
  run: () => Promise<T>;
  options?: { timeout?: number };
}): Promise<T> => {
  try {
    await backgroundApiProxy.servicePassword.openPasswordSecuritySession(
      options,
    );
    const result = await run();
    // Do something with the result if needed
    return result;
  } finally {
    await backgroundApiProxy.servicePassword.closePasswordSecuritySession();
  }
};

export const whenAppUnlocked = async (signal?: AbortSignal) => {
  if (signal?.aborted) {
    return;
  }
  const abort = Promise.withResolvers<void>();
  let unlock = Promise.withResolvers<void>();
  const onAbort = () => abort.resolve();
  const onUnlock = () => unlock.resolve();
  signal?.addEventListener('abort', onAbort);
  // The unlock broadcast may arrive before the lock-state RPC returns.
  appEventBus.on(EAppEventBusNames.UnlockApp, onUnlock);
  defaultLogger.app.page.addUnlockJob();
  try {
    for (;;) {
      const locked = await Promise.race([readIsAppLocked(), abort.promise]);
      if (locked === undefined || signal?.aborted) {
        return;
      }
      defaultLogger.app.page.isAppLocked(locked);
      if (!locked) {
        return;
      }
      await Promise.race([unlock.promise, abort.promise]);
      if (signal?.aborted) {
        return;
      }
      unlock = Promise.withResolvers<void>();
      await Promise.race([timerUtils.wait(100), abort.promise]);
      if (signal?.aborted) {
        return;
      }
    }
  } finally {
    appEventBus.off(EAppEventBusNames.UnlockApp, onUnlock);
    signal?.removeEventListener('abort', onAbort);
    defaultLogger.app.page.removeUnlockJob();
  }
};
