import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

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
      const locked = await Promise.race([
        backgroundApiProxy.serviceApp.isAppLocked(),
        abort.promise,
      ]);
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
