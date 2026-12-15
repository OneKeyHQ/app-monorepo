import logger from 'electron-log/main';

import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

import { isTrustedMainWindowUrl } from './desktopApiModuleAllowlist';
import { shouldReloadAppShellAfterFailedLoad } from './rendererLoadRecovery';

import type { IRecoveryBootSource } from './bootFailRecovery';
import type { BrowserWindow } from 'electron';

// When the main renderer dies, the window keeps its last frame but ignores all
// input. Reload it, capped so a renderer that crashes while booting cannot
// reload forever.
export const MAIN_RENDERER_RELOAD_WINDOW_MS = 5 * 60 * 1000;
export const MAIN_RENDERER_MAX_RELOADS_IN_WINDOW = 3;

export interface IMainRendererRecoveryState {
  bootFailed: boolean;
  reloadTimestamps: number[];
}

export function createMainRendererRecoveryState(): IMainRendererRecoveryState {
  return {
    bootFailed: false,
    reloadTimestamps: [],
  };
}

export interface IRenderProcessGoneDetails {
  reason: string;
  exitCode: number;
}

export function isNativeRendererFailure(reason: string): boolean {
  return reason === 'launch-failed' || reason === 'integrity-failure';
}

export function isOtaStartupRendererFailure(reason: string): boolean {
  return (
    reason !== 'clean-exit' &&
    reason !== 'killed' &&
    !isNativeRendererFailure(reason)
  );
}

export function isOtaShellLoadFailure(errorCode: number): boolean {
  // ERR_FAILED can precede render-process-gone on a native launch failure.
  // The asset handler and boot watchdog cover an actual failure to start.
  return errorCode !== -2 && errorCode !== -3;
}

export function createRenderProcessGoneHandler(params: {
  state: IMainRendererRecoveryState;
  selectedOta?: IDesktopStoreUpdateBundleData;
  getSafelyBrowserWindow: () => BrowserWindow | undefined;
  getAppShellUrl: () => string;
  isAppQuitStarted: () => boolean;
  isBleQuitStarted: () => boolean;
  isSoftRestarting: () => boolean;
  setAppReady: (ready: boolean) => void;
  onRendererGone?: (details: IRenderProcessGoneDetails) => boolean;
  shouldReloadAfterCleanExit?: () => boolean;
  onBeforeReload?: (reason: string) => void;
  onReloadLimitReached: (
    browserWindow: BrowserWindow,
    source: IRecoveryBootSource,
  ) => void;
}): (event: unknown, details: IRenderProcessGoneDetails) => void {
  return (_event, details) => {
    if (
      params.isAppQuitStarted() ||
      params.isBleQuitStarted() ||
      params.isSoftRestarting()
    ) {
      return;
    }
    const cleanExit = details.reason === 'clean-exit';
    if (
      params.onRendererGone?.(details) ||
      (cleanExit && !params.shouldReloadAfterCleanExit?.())
    ) {
      return;
    }
    // Native launch failures still consume the reload budget. Preserve any
    // earlier crash or shell-load failure recorded for the current boot.
    if (!cleanExit && !isNativeRendererFailure(details.reason)) {
      params.state.bootFailed = true;
    }
    const now = Date.now();
    params.state.reloadTimestamps = params.state.reloadTimestamps.filter(
      (timestamp) => now - timestamp < MAIN_RENDERER_RELOAD_WINDOW_MS,
    );
    const logData = {
      reason: details.reason,
      exitCode: details.exitCode,
      recentReloads: params.state.reloadTimestamps.length,
    };
    const reloadLimitReached =
      params.state.reloadTimestamps.length >=
      MAIN_RENDERER_MAX_RELOADS_IN_WINDOW;
    if (reloadLimitReached) {
      logger.error(
        '[RendererRecovery] main renderer reload limit reached',
        logData,
      );
    } else {
      params.state.reloadTimestamps.push(now);
      logger.warn('[RendererRecovery] main renderer gone, reloading', logData);
    }
    // Change windows or start navigation after Electron dispatches the event.
    setImmediate(() => {
      const safelyBrowserWindow = params.getSafelyBrowserWindow();
      if (
        !safelyBrowserWindow ||
        params.isAppQuitStarted() ||
        params.isBleQuitStarted() ||
        params.isSoftRestarting()
      ) {
        return;
      }
      params.setAppReady(false);
      if (reloadLimitReached) {
        params.onReloadLimitReached(
          safelyBrowserWindow,
          params.state.bootFailed
            ? { reason: 'renderer-crash', selectedOta: params.selectedOta }
            : { reason: 'native-renderer-failure' },
        );
        return;
      }
      // Deep links received while the page reboots wait for dom-ready.
      params.onBeforeReload?.(details.reason);
      void safelyBrowserWindow
        .loadURL(params.getAppShellUrl())
        ?.catch((error) => {
          logger.warn(
            '[RendererRecovery] main renderer reload rejected:',
            error,
          );
        });
    });
  };
}

export function createDidFailLoadHandler(params: {
  state: IMainRendererRecoveryState;
  getSafelyBrowserWindow: () => BrowserWindow | undefined;
  getAppShellUrl: () => string;
  isAppQuitStarted: () => boolean;
  shouldIgnoreEvent?: () => boolean;
  ota?: {
    isRetryingRenderer: () => boolean;
    recover: (reason: string) => boolean;
  };
}): (
  event: unknown,
  errorCode: number,
  description: string,
  validatedURL: string,
  isMainFrame: boolean,
) => void {
  return (_event, errorCode, _description, validatedURL, isMainFrame) => {
    if (params.isAppQuitStarted() || params.shouldIgnoreEvent?.()) return;
    const appShellUrl = params.getAppShellUrl();
    if (isMainFrame && isTrustedMainWindowUrl(appShellUrl, validatedURL)) {
      if (errorCode === -3) return;
      if (params.ota) {
        if (
          params.ota.isRetryingRenderer() ||
          !isOtaShellLoadFailure(errorCode) ||
          params.ota.recover(`shell load failed: ${errorCode}`)
        ) {
          return;
        }
      }
      params.state.bootFailed = true;
    }
    if (
      !shouldReloadAppShellAfterFailedLoad({
        validatedURL,
        isMainFrame,
        errorCode,
        appShellUrl,
      })
    ) {
      return;
    }
    logger.info('browserWindow >>>> reload app shell after failed load', {
      errorCode,
    });
    const w = params.getSafelyBrowserWindow();
    void w?.loadURL(appShellUrl);
  };
}
