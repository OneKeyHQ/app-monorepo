// JS-process-wide mutex for the foreground downloadPackage() entry point.
// Cold-launch useEffect, AppState 'active' listener, and user-driven button
// clicks can all enter `downloadPackage()` concurrently within the same JS
// tick. Without this mutex the second caller hits native's isDownloading
// guard with "Already downloading", which the in-flight retry layer treats
// as unrecoverable — flipping status to downloadPackageFailed mid-flow and
// stranding the original (still healthy) download. Returning the in-flight
// Promise to every concurrent caller collapses them into one logical
// attempt that all observers await together.
//
// Module-scoped is safe because JS is single-threaded; the assignment
// happens synchronously before any await suspension point, so a second
// caller in any subsequent task / microtask sees the in-flight Promise.

import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';

type IOnDownloadStarted = (target: IAppUpdateInfo) => Promise<void>;

let inFlightDownload: {
  promise: Promise<void>;
  started: Promise<IAppUpdateInfo | undefined>;
} | null = null;

export function getInFlightDownloadPackage(): Promise<void> | null {
  return inFlightDownload?.promise ?? null;
}

/**
 * Share the transfer and replay its accepted target to callers joining after
 * the start. A run that ends before acceptance also settles pending observers.
 */
export function withDownloadMutex(
  run: (publishStarted: IOnDownloadStarted) => Promise<void>,
  onDownloadStarted?: IOnDownloadStarted,
): Promise<void> {
  if (inFlightDownload) {
    const { promise, started } = inFlightDownload;
    if (!onDownloadStarted) return promise;
    const presentation = started.then(async (target) => {
      if (target) await onDownloadStarted(target);
    });
    // Observe both failures immediately and keep the joining caller pending
    // until its presentation finishes, even if the transfer fails first.
    return Promise.all([promise, presentation])
      .then(() => undefined)
      .finally(async () => {
        await Promise.allSettled([presentation]);
      });
  }

  let settleStarted!: (target?: IAppUpdateInfo) => void;
  const started = new Promise<IAppUpdateInfo | undefined>((resolve) => {
    settleStarted = resolve;
  });
  const promise = run(async (target) => {
    settleStarted(target);
    await onDownloadStarted?.(target);
  }).finally(() => {
    settleStarted();
    if (inFlightDownload?.promise === promise) {
      inFlightDownload = null;
    }
  });
  inFlightDownload = { promise, started };
  return promise;
}

// Test-only: clears the slot between cases. Not exported from index.ts.
export function __resetDownloadMutexForTests() {
  inFlightDownload = null;
}
