// cspell:ignore OCDS
import { globalNetInfo } from '@onekeyhq/components/src/hooks/useNetInfo';
import {
  Event as Result,
  State,
  runCommand,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EUpdateErrorCode,
  type IUpdateErrorDTO,
  type TUpdateErrorStep,
  createUpdateError,
  getUpdateError,
  isRetryableUpdateError,
  shouldRefreshUpdateUrl,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

const DOWNLOAD_RETRY_BASE_DELAY_MS = 1500;
const DOWNLOAD_RETRY_MAX_DELAY_MS = 60_000;
// Cap on how long we'll camp on the NetInfo listener before falling back to
// the regular backoff. 5 minutes is long enough to cover Wi-Fi → cellular
// handover, captive-portal re-auth, and most train-tunnel blackouts without
// leaving the retry loop wedged forever on a user who just put the phone down.
const DOWNLOAD_RETRY_OFFLINE_WAIT_MS = 5 * 60 * 1000;
// Brief grace after the network is reported back so we don't fire the next
// request while the OS is still negotiating DNS / probing the captive portal.
const DOWNLOAD_RETRY_ONLINE_GRACE_MS = 1500;

// Visible for testing; main callers go through runDownloadWithRetry.
export function computeDownloadRetryDelayMs(attempt: number): number {
  const exp =
    DOWNLOAD_RETRY_BASE_DELAY_MS * 2 ** attempt +
    Math.floor(Math.random() * 500);
  return Math.min(exp, DOWNLOAD_RETRY_MAX_DELAY_MS);
}

/**
 * Wait until either `timeoutMs` elapses OR globalNetInfo reports the device
 * is online (isInternetReachable !== false), whichever comes first. The
 * `null` (unknown) state is treated as "not offline" — we never block on a
 * NetInfo that hasn't booted yet, since blocking on `null` would wedge the
 * retry loop on environments where the reachability probe never runs.
 */
async function waitForOnlineOrTimeout(
  timeoutMs: number,
  context: string,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  if (globalNetInfo.currentState().isInternetReachable !== false) return;
  const startedAt = Date.now();
  defaultLogger.app.appUpdate.log(
    `${context}: offline-wait start, cap=${timeoutMs}ms`,
  );
  // Default to 'timeout'; only the listener path overrides to 'online'.
  let exitReason: 'online' | 'timeout' | 'aborted' = 'timeout';
  await new Promise<void>((resolve) => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe: (() => void) | null = null;
    let resolved = false;
    let onAbort: (() => void) | null = null;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      if (timeoutId !== null) clearTimeout(timeoutId);
      unsubscribe?.();
      if (onAbort) signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    onAbort = () => {
      exitReason = 'aborted';
      finish();
    };
    timeoutId = setTimeout(finish, timeoutMs);
    unsubscribe = globalNetInfo.addEventListener((state) => {
      if (state.isInternetReachable !== false) {
        exitReason = 'online';
        finish();
      }
    });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  defaultLogger.app.appUpdate.log(
    `${context}: offline-wait end reason=${exitReason} elapsed=${
      Date.now() - startedAt
    }ms`,
  );
}

async function waitWithSignal(
  delayMs: number,
  signal?: AbortSignal,
): Promise<void> {
  if (!signal) {
    await timerUtils.wait(delayMs);
    return;
  }
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      signal.removeEventListener('abort', finish);
      resolve();
    };
    timerId = setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function throwIfAborted(
  signal: AbortSignal | undefined,
  step: TUpdateErrorStep,
): void {
  if (signal?.aborted) {
    throw createUpdateError({
      code: EUpdateErrorCode.timeout,
      step,
    });
  }
}

/**
 * Sleep before the next attempt. When the device is currently reported
 * offline, prefer "wait until online" over a fixed exponential delay —
 * a 1.5s backoff in a 30s tunnel just burns retries against DNS for nothing.
 * When the device is online, fall back to the original
 * exp + jitter schedule capped at DOWNLOAD_RETRY_MAX_DELAY_MS.
 */
async function waitBeforeRetry(
  attempt: number,
  context: string,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  const baseDelay = computeDownloadRetryDelayMs(attempt);
  if (globalNetInfo.currentState().isInternetReachable === false) {
    await waitForOnlineOrTimeout(
      DOWNLOAD_RETRY_OFFLINE_WAIT_MS,
      context,
      signal,
    );
    if (signal?.aborted) return;
    // After the listener fires (or the offline cap expires), give the OS a
    // moment to stabilize the new path before we hammer the CDN again.
    await waitWithSignal(
      Math.min(baseDelay, DOWNLOAD_RETRY_ONLINE_GRACE_MS),
      signal,
    );
    return;
  }
  await waitWithSignal(baseDelay, signal);
}

/**
 * OCDS v1.1 §5.11 — definitive terminal "gave up" outcome. Thrown when the
 * configured attempt budget or deadline is exhausted, OR when a single-stream
 * fallback failure is treated as the download's terminal failure. Distinct from
 * the underlying transport error so the caller can surface "we have stopped
 * retrying" rather than a transient network blip.
 */
export type IDownloadGaveUpReason =
  | 'maxAttempts'
  | 'deadline'
  | 'fallbackFailed'
  | 'urlDead';

export class DownloadGaveUpError extends Error {
  // Why we gave up — surfaced for analytics / UI copy. (`name` stays the
  // OneKeyLocalError className; callers discriminate via `instanceof
  // DownloadGaveUpError` + this field.)
  readonly reason: IDownloadGaveUpReason;

  // The last underlying transport error, when there was one.
  readonly downloadCause?: unknown;

  constructor(params: {
    reason: IDownloadGaveUpReason;
    cause?: unknown;
    step?: TUpdateErrorStep;
  }) {
    super(
      createUpdateError(getUpdateError(params.cause, params.step ?? 'download'))
        .message,
    );
    this.reason = params.reason;
    this.downloadCause = params.cause;
  }
}

/**
 * Per-target attempt-budget hooks (OCDS §5.11). Owned by ServiceAppUpdate
 * (kit-bg) and injected here so this module stays pure / unit-testable. When a
 * caller does not supply them, the loop uses only its per-invocation retry cap.
 */
export interface IDownloadRetryBudgetResult {
  givenUp: boolean;
  reason?: 'maxAttempts' | 'deadline';
}
export interface IDownloadRetryOptions {
  // Read the current budget without mutating it (checked on entry).
  getBudget?: () => Promise<IDownloadRetryBudgetResult>;
  // Increment the attempt counter; returns the post-increment state.
  recordAttempt?: () => Promise<IDownloadRetryBudgetResult>;
  // Clear the attempt budget on success.
  resetBudget?: () => Promise<void>;
  // OCDS §4 — obtain a fresh signed URL after a 401/403 (permanent-this-URL).
  // Returns true if a fresh URL is now available to retry against, false if
  // the URL could not be refreshed (→ terminal), or `{ refreshed: false,
  // retryableError }` when the refresh request itself failed transiently.
  clearOldDownload?: () => Promise<boolean>;
  refreshUrl?: () => Promise<
    | boolean
    | {
        refreshed: boolean;
        retryableError?: IUpdateErrorDTO;
        change?: 'changed' | 'withdrawn' | 'superseded';
      }
  >;
  // Optional abort signal (e.g., from a foreground stage timeout) that stops
  // any pending backoff/offline wait and prevents further attempts.
  signal?: AbortSignal;
  // Fallback update step stamped on untyped errors thrown by `operation`.
  step?: TUpdateErrorStep;
  // OCDS §5.11 — classify whether a terminal transport error came from the
  // single-stream fallback path (the native downloader having already given up
  // on concurrency and fallen back). When this returns true for the error that
  // ends the run, "fallback failure is the terminal failure of the whole
  // download": the loop surfaces DownloadGaveUpError('fallbackFailed') instead
  // of the raw transport error, so the fallback is never a silent black hole.
  // Without an explicit signal, the failure is not identified as fallback.
  isFallbackFailure?: (error: unknown) => boolean;
}

// The same request is resumed after renewal, including a verification call
// that is fetching the full archive internally. The policy bounds both loops.
export async function runDownloadWithRetry<T>(
  operation: () => Promise<T>,
  context: string,
  options: IDownloadRetryOptions = {},
): Promise<T> {
  const { signal, step = 'download' } = options;
  const budget = await options.getBudget?.();
  if (budget?.givenUp)
    throw new DownloadGaveUpError({
      reason: budget.reason ?? 'maxAttempts',
      step,
    });
  let value: { data: T } | undefined;
  let last: Error | undefined;
  let requestFailed = false;
  let cause: unknown;
  let attempt = -1;
  let refreshAttempt = -1;

  function onError(
    e: unknown,
    method: string,
  ): Result.Cancelled | Result.ActionFailed {
    requestFailed = false;
    const error = getUpdateError(
      e,
      method === 'onClearOldDownload' ? 'cleanup' : step,
    );
    last = createUpdateError(error);
    return error.code === EUpdateErrorCode.cancelled
      ? Result.Cancelled
      : Result.ActionFailed;
  }

  async function wait(index: number) {
    await waitBeforeRetry(index, context, signal);
    throwIfAborted(signal, step);
    return Result.Elapsed as const;
  }

  const state = await runCommand(
    Result.Transport,
    {
      async onRunRequest() {
        attempt += 1;
        throwIfAborted(signal, step);
        const current = await options.recordAttempt?.();
        if (current?.givenUp) {
          last = new DownloadGaveUpError({
            reason: current.reason ?? 'maxAttempts',
            cause: last,
            step,
          });
          return Result.ActionFailed;
        }
        throwIfAborted(signal, step);
        try {
          value = { data: await operation() };
          await options.resetBudget?.().catch(() => undefined);
          return Result.Succeeded;
        } catch (e) {
          const error = getUpdateError(e, step);
          requestFailed = error.code !== EUpdateErrorCode.cancelled;
          cause = e;
          last = createUpdateError(error);
          if (error.code === EUpdateErrorCode.cancelled)
            return Result.Cancelled;
          throwIfAborted(signal, step);
          if (options.refreshUrl && shouldRefreshUpdateUrl(error))
            return Result.UrlExpired;
          return isRetryableUpdateError(error)
            ? Result.Transient
            : Result.Rejected;
        }
      },
      onWaitNetwork: () => wait(attempt),
      async onRenewLink() {
        requestFailed = false;
        const status = await runCommand(
          Result.Renew,
          {
            async onClearOldDownload() {
              throwIfAborted(signal, step);
              if (await options.clearOldDownload?.()) return Result.Rechecked;
              last = createUpdateError({
                code: EUpdateErrorCode.cancelled,
                step,
              });
              return Result.Superseded;
            },
            onWaitLink: () => wait(refreshAttempt),
            async onRequestLink() {
              refreshAttempt += 1;
              throwIfAborted(signal, step);
              const response = await options
                .refreshUrl?.()
                .catch((e: unknown) => {
                  const error = getUpdateError(e, step);
                  if (
                    error.code === EUpdateErrorCode.cancelled ||
                    error.code === EUpdateErrorCode.storageError
                  )
                    throw createUpdateError(error);
                  return isRetryableUpdateError(error)
                    ? { refreshed: false, retryableError: error }
                    : false;
                });
              throwIfAborted(signal, step);
              if (
                response &&
                typeof response === 'object' &&
                'change' in response
              ) {
                if (response.change === 'changed') return Result.DiffChanged;
                if (response.change === 'withdrawn')
                  return Result.DiffWithdrawn;
                if (response.change === 'superseded') {
                  last = createUpdateError({
                    code: EUpdateErrorCode.cancelled,
                    step,
                  });
                  return Result.TargetChanged;
                }
              }
              if (response === true || (response && response.refreshed))
                return Result.Renewed;
              if (response && response.retryableError) {
                last = createUpdateError({ ...response.retryableError, step });
                return Result.Transient;
              }
              last = new DownloadGaveUpError({
                reason: 'urlDead',
                cause,
                step,
              });
              return Result.ActionFailed;
            },
          },
          onError,
        );
        return status === State.TransportDone
          ? Result.Renewed
          : Result.ActionFailed;
      },
    },
    onError,
  );
  if (value && state === State.TransportDone) return value.data;
  if (
    requestFailed &&
    !(last instanceof DownloadGaveUpError) &&
    options.isFallbackFailure?.(cause)
  ) {
    throw new DownloadGaveUpError({ reason: 'fallbackFailed', cause, step });
  }
  throw last ?? createUpdateError({ code: EUpdateErrorCode.unknown, step });
}
