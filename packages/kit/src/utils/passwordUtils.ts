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

// On dual-thread native cold start, NativeStorageBootstrapRoot hydrates the
// main-thread Jotai store from MMKV before mounting the app while bg boots in
// the background. Reading the hydrated local `appIsLocked` atom avoids stalling
// cold-start deep links on bg boot, while still deferring to bg's canonical
// RPC once the background transport is ready (warm starts and post-unlock).
async function readLocalAppLockStateIfColdStart(): Promise<
  boolean | undefined
> {
  if (
    !platformEnv.isNativeMainThread ||
    !platformEnv.enableNativeBackgroundThread
  ) {
    return undefined;
  }
  const transport = (
    globalThis as {
      __onekeyNativeBackgroundThreadTransport?: INativeBackgroundThreadTransportState;
    }
  ).__onekeyNativeBackgroundThreadTransport;
  const state = transport?.getState?.();
  if (state !== 'idle' && state !== 'starting') {
    return undefined;
  }
  // Lazy require keeps passwordUtils off the jotaiStorage module graph on
  // non-native targets; on native cold start both modules are already resident.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { globalJotaiStorageReadyHandler } =
    require('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage') as typeof import('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage');
  if (!globalJotaiStorageReadyHandler.isReady) {
    return undefined;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { appIsLocked } =
    require('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock') as typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
  return appIsLocked.get();
}

async function readIsAppLocked(): Promise<boolean> {
  const localLocked = await readLocalAppLockStateIfColdStart();
  if (localLocked !== undefined) {
    return localLocked;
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
