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
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

export const DEFAULT_PENDING_NATIVE_WAIT_TIMEOUT_MS = Machine.rules.Timing({
  kind: 'NativeWait',
});

export class DownloadMutexBlockedError extends OneKeyLocalError {
  readonly reason = 'PENDING_NATIVE_OPERATION' as const;

  readonly requiresAppRestart = true;

  constructor() {
    super(
      'A previous native update operation is still unsettled; wait for it to finish or restart the app to recover.',
    );
  }
}

type IOnDownloadStarted = (target: IAppUpdateInfo) => Promise<void>;
let acceptedTarget: Promise<IAppUpdateInfo | undefined> | undefined;
export interface IWithDownloadMutexOptions {
  onDownloadStarted?: IOnDownloadStarted;
  /**
   * Maximum time (ms) to wait for an unsettled prior native operation retained
   * via `retainDownloadMutexUntil()` before failing fast without starting a
   * concurrent native call. Defaults to `DEFAULT_PENDING_NATIVE_WAIT_TIMEOUT_MS`.
   */
  pendingWaitTimeoutMs?: number;
  /**
   * Optional handler invoked when the bounded wait expires while the prior
   * native operation is still unsettled. When provided, `withDownloadMutex`
   * runs this handler and resolves cleanly instead of rejecting.
   */
  onPendingTimeout?: (error: DownloadMutexBlockedError) => Promise<void> | void;
  /**
   * Marks a deferred late-settlement recovery entry. If this recovery returns
   * `'skipped'` (because the update target changed or is no longer recoverable),
   * any non-deferred caller that arrived while it held the mutex will re-enter
   * `withDownloadMutex` so the newer operation (e.g. a new target's download)
   * is never swallowed.
   */
  isDeferredRecovery?: boolean;
}

export type TDownloadMutexRunResult = 'executed' | 'skipped' | void;

let inFlightDownloadPackage: Promise<void> | null = null;
let inFlightDeferredOutcome: Promise<TDownloadMutexRunResult> | null = null;
let hasActiveWaiterForPending = false;
let pendingNativeOperation: Promise<void> | null = null;
let pendingSettlementCallback: (() => void) | null = null;
let queuedExitingSettlementCallback: {
  slot: Promise<void>;
  invalidated: boolean;
} | null = null;

function waitForPromiseWithTimeout(
  promise: Promise<void>,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const finish = (didSettle: boolean) => {
      if (settled) return;
      settled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      resolve(didSettle);
    };
    timerId = setTimeout(() => {
      finish(false);
    }, timeoutMs);
    (timerId as { unref?: () => void })?.unref?.();
    void promise.then(
      () => finish(true),
      () => finish(true),
    );
  });
}

/**
 * Retains exclusive download/verify mutex ownership until an unsettled native
 * operation finishes (for example, after a foreground stage timeout when the
 * underlying bridge call cannot be cancelled without wiping resume artifacts).
 */
export function retainDownloadMutexUntil(pending: Promise<unknown>): void {
  const tracked = pending.then(
    () => undefined,
    () => undefined,
  );
  pendingNativeOperation = tracked;
  void tracked.finally(() => {
    if (pendingNativeOperation === tracked) {
      pendingNativeOperation = null;
      const callback = pendingSettlementCallback;
      pendingSettlementCallback = null;
      // If a live waiter is currently blocked inside waitForPromiseWithTimeout,
      // it is about to wake up and run under the mutex; skip the redundant
      // deferred callback so both cannot overlap. Otherwise, if a timed-out
      // attempt is merely finishing its onPendingTimeout exit, wait for that
      // exiting slot to clear before firing the callback so recovery is never
      // dropped.
      if (!callback || hasActiveWaiterForPending) {
        return;
      }
      const exitingSlot = inFlightDownloadPackage;
      if (exitingSlot) {
        const entry = { slot: exitingSlot, invalidated: false };
        queuedExitingSettlementCallback = entry;
        void exitingSlot.finally(() => {
          if (queuedExitingSettlementCallback === entry) {
            queuedExitingSettlementCallback = null;
          }
          if (!entry.invalidated) {
            callback();
          }
        });
      } else {
        callback();
      }
    }
  });
}

/**
 * Registers a single coalesced callback to run once the currently retained
 * native operation settles. Used so an automatic resume that timed out waiting
 * for a stalled native bridge call can re-check state and resume cleanly once
 * the native call actually finishes.
 */
export function scheduleAfterPendingNativeOperation(
  callback: () => void,
): void {
  if (!pendingNativeOperation) {
    return;
  }
  pendingSettlementCallback = callback;
}

/**
 * Claims and invalidates any earlier deferred settlement callback that was
 * queued behind the currently executing mutex slot (for example, when a second
 * timed-out waiter observes that the pending native operation settled during
 * its snapshot read and resumes inline). Preserves any new callback registered
 * later for a subsequent pending native operation.
 */
export function claimQueuedSettlementCallbackForCurrentSlot(): boolean {
  if (
    queuedExitingSettlementCallback &&
    queuedExitingSettlementCallback.slot === inFlightDownloadPackage
  ) {
    queuedExitingSettlementCallback.invalidated = true;
    queuedExitingSettlementCallback = null;
    return true;
  }
  return false;
}

/**
 * Returns true when an unsettled prior native operation still holds exclusive
 * native transfer ownership.
 */
export function hasPendingNativeOperation(): boolean {
  return pendingNativeOperation !== null;
}

/**
 * Returns the in-flight download Promise if one exists, otherwise null.
 * Callers should await the returned promise (matching the original
 * caller's outcome) instead of starting a second native download.
 */
export function getInFlightDownloadPackage(): Promise<void> | null {
  return inFlightDownloadPackage ?? pendingNativeOperation;
}

/**
 * Wraps `run` so that all concurrent callers share a single in-flight
 * Promise. The first caller starts `run()` and stores the returned
 * Promise (chained with a finalizer that clears the slot); subsequent
 * callers in the same JS tick see the stored Promise and await it
 * directly.
 *
 * When a prior timed-out native operation is still unsettled, callers wait for
 * at most `pendingWaitTimeoutMs` before failing fast (or invoking
 * `onPendingTimeout`) without releasing `pendingNativeOperation` or starting a
 * concurrent native call. Resume artifacts remain intact and recovery succeeds
 * automatically if the prior operation settles later (or after app restart).
 */
export function withDownloadMutex(
  run: (publishStarted: IOnDownloadStarted) => Promise<TDownloadMutexRunResult>,
  options?: IWithDownloadMutexOptions,
): Promise<void> {
  if (inFlightDownloadPackage) {
    if (!options?.isDeferredRecovery && inFlightDeferredOutcome) {
      const deferred = inFlightDeferredOutcome;
      const currentSlot = inFlightDownloadPackage;
      return currentSlot
        .then(
          () => deferred,
          () => deferred,
        )
        .then((outcome) => {
          if (outcome === 'skipped') {
            return withDownloadMutex(run, options);
          }
          return undefined;
        });
    }
    const present = options?.onDownloadStarted;
    if (present && acceptedTarget) {
      const presentation = acceptedTarget.then(async (target) => {
        if (target) await present(target);
      });
      return Promise.all([inFlightDownloadPackage, presentation])
        .then(() => undefined)
        .finally(async () => {
          await Promise.allSettled([presentation]);
        });
    }
    return inFlightDownloadPackage;
  }
  let settleStarted!: (target?: IAppUpdateInfo) => void;
  acceptedTarget = new Promise((resolve) => {
    settleStarted = resolve;
  });
  const waitForPrior = pendingNativeOperation;
  const waitMs = Math.max(
    0,
    options?.pendingWaitTimeoutMs ?? DEFAULT_PENDING_NATIVE_WAIT_TIMEOUT_MS,
  );
  const execute = async (): Promise<TDownloadMutexRunResult> => {
    if (waitForPrior) {
      hasActiveWaiterForPending = true;
      let priorSettled = false;
      try {
        priorSettled = await waitForPromiseWithTimeout(waitForPrior, waitMs);
      } finally {
        hasActiveWaiterForPending = false;
      }
      if (!priorSettled && pendingNativeOperation !== null) {
        const blockedError = new DownloadMutexBlockedError();
        if (options?.onPendingTimeout) {
          await options.onPendingTimeout(blockedError);
          return 'skipped';
        }
        throw blockedError;
      }
    }
    return run(async (target) => {
      settleStarted(target);
      await options?.onDownloadStarted?.(target);
    });
  };
  const outcomePromise = execute();
  if (options?.isDeferredRecovery) {
    inFlightDeferredOutcome = outcomePromise.catch(() => 'skipped' as const);
  }
  const wrapped = outcomePromise
    .then(() => undefined)
    .finally(() => {
      settleStarted();
      if (inFlightDownloadPackage === wrapped) {
        acceptedTarget = undefined;
        inFlightDownloadPackage = null;
        inFlightDeferredOutcome = null;
      }
    });
  inFlightDownloadPackage = wrapped;
  return wrapped;
}

// Test-only: clears the slot between cases. Not exported from index.ts.
export function __resetDownloadMutexForTests() {
  acceptedTarget = undefined;
  inFlightDownloadPackage = null;
  inFlightDeferredOutcome = null;
  hasActiveWaiterForPending = false;
  pendingNativeOperation = null;
  pendingSettlementCallback = null;
  queuedExitingSettlementCallback = null;
}
