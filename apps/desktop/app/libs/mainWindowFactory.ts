import type { IOtaRecoveryState } from './otaStartup';
import type { BrowserWindow } from 'electron';

export type ICreateMainWindow = (opts?: {
  isSoftRestart?: boolean;
  otaRecoveryCount?: number;
  otaRecovery?: IOtaRecoveryState;
}) => Promise<BrowserWindow | null>;

// Coalesce concurrent window creations into one in-flight promise: the
// recovery page, the tray and the renderer must all observe the same window.
export function createMainWindowFactory(
  createMainWindowImpl: ICreateMainWindow,
): ICreateMainWindow {
  let createMainWindowPromise: Promise<BrowserWindow | null> | null = null;
  return (opts) => {
    if (createMainWindowPromise) {
      return createMainWindowPromise;
    }
    const promise = createMainWindowImpl(opts).finally(() => {
      if (createMainWindowPromise === promise) {
        createMainWindowPromise = null;
      }
    });
    createMainWindowPromise = promise;
    return promise;
  };
}

export async function replaceFailedOtaWindow(params: {
  setReplacing: (replacing: boolean) => void;
  destroyWindow: () => void;
  createReplacement: () => Promise<BrowserWindow | null>;
  canExit: () => boolean;
  exit: () => void;
  logFailure: (error: unknown) => void;
}) {
  params.setReplacing(true);
  try {
    params.destroyWindow();
    const replacement = await params.createReplacement();
    if (replacement) return;
    params.logFailure(new Error('OTA recovery did not create a main window'));
  } catch (error) {
    params.logFailure(error);
  } finally {
    params.setReplacing(false);
  }
  if (params.canExit()) params.exit();
}
