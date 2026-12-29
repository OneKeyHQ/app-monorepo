import type { IDesktopApiLegacy } from '@onekeyhq/shared/types/desktop';

import { relaunchDesktopApp } from './bundleUpdateRestart';

import type { IpcMainInvokeEvent } from 'electron';

export function createRecoveryRetryHandler(params: {
  app: Parameters<typeof relaunchDesktopApp>[0];
  platform: NodeJS.Platform;
  isMas: boolean;
  isRecoverySender: (event: IpcMainInvokeEvent) => boolean;
  prepareRetry: () => void;
}): (
  event: IpcMainInvokeEvent,
) => Awaited<ReturnType<IDesktopApiLegacy['recoveryTryAgain']>> {
  let restartStarted = false;
  return (event) => {
    if (!params.isRecoverySender(event)) {
      return { error: 'Invalid recovery sender' };
    }
    if (restartStarted) return {};

    params.prepareRetry();
    if (params.isMas) {
      return { needsManualRestart: true };
    }

    // macOS can still receive IPC while before-quit drains BLE.
    restartStarted = true;
    relaunchDesktopApp(params.app, params.platform);
    return {};
  };
}
