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

// Track in-flight lockApp() requests so unlock checks wait for them to finish
// before querying bg, even when native transport dispatches queued RPCs concurrently.
export async function runWithPendingNativeLock<T>(
  run: () => Promise<T>,
): Promise<T> {
  const pending = Promise.resolve().then(run);
  pendingNativeLockPromises.add(pending);
  try {
    return await pending;
  } finally {
    pendingNativeLockPromises.delete(pending);
  }
}

// On dual-thread native cold start, NativeStorageBootstrapRoot hydrates the
// main-thread Jotai store from MMKV before mounting the app while bg boots in
// the background. hydrateJotaiFromNativeStorage refuses fast hydration whenever
// lock-control records are unreadable, invalid, or from a degraded migration, so
// `isReady` with `localLocked === false` can release the startup gate without
// blocking on bg boot. Locked, incomplete, or warm/restarted states fall back to
// bg's canonical RPC.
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
  if (!globalJotaiStorageReadyHandler.isReady) {
    return false;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { appIsLocked } =
    require('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock') as typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
  const localLocked = await appIsLocked.get();
  return localLocked === false;
}

async function readIsAppLocked(): Promise<boolean> {
  if (pendingNativeLockPromises.size > 0) {
    while (pendingNativeLockPromises.size > 0) {
      await Promise.allSettled(pendingNativeLockPromises);
    }
    return backgroundApiProxy.serviceApp.isAppLocked();
  }
  if (await isDefinitelyUnlockedOnNativeColdStart()) {
    return false;
  }
  return backgroundApiProxy.serviceApp.isAppLocked();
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
