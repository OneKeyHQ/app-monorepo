// cspell:ignore OCDS
import { globalNetInfo } from '@onekeyhq/components/src/hooks/useNetInfo';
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

const DOWNLOAD_RETRY_MAX_ATTEMPTS = 5;
const URL_REFRESH_MAX_RETRIES = 3;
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
  refreshUrl?: () => Promise<
    boolean | { refreshed: boolean; retryableError?: IUpdateErrorDTO }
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

/**
 * Retries `operation` on transient bundle / APK download failures (network
 * drops, partial truncation, transient server 5xx) up to
 * DOWNLOAD_RETRY_MAX_ATTEMPTS times. The native modules persist their
 * resume artifact (iOS .resume / Android & Desktop .partial) on each failure,
 * so each retry is a true range-resume rather than a from-byte-zero re-fetch.
 *
 * Wait strategy is reachability-aware: while NetInfo reports offline we camp
 * on its listener (capped by DOWNLOAD_RETRY_OFFLINE_WAIT_MS) and only release
 * once the link comes back; when online we use exponential backoff
 * (`1500 * 2^attempt + jitter[0,500)`, capped at DOWNLOAD_RETRY_MAX_DELAY_MS).
 *
 * Bails immediately for unrecoverable codes (SHA mismatch, HTTP
 * 401/403/404/410/501/505, config errors) so we don't waste backoff windows on
 * deterministic dead states.
 *
 * OCDS v1.1 §5.11 termination contract (active only when `options` carries
 * attempt-budget hooks — kit-bg's ServiceAppUpdate provides them):
 *   - On entry, if the service-instance budget is already exhausted, the
 *     download is terminal immediately.
 *   - Each attempt increments the budget; when the counter or a caller-supplied
 *     deadline trips, the loop ends with a DownloadGaveUpError.
 *   - A 401/403 (permanent-this-URL) triggers a single bounded URL refresh and
 *     one more attempt against the freshly-signed URL before going terminal.
 *   - On success the attempt budget is reset.
 */
export async function runDownloadWithRetry<T>(
  operation: () => Promise<T>,
  context: string,
  options?: IDownloadRetryOptions,
): Promise<T> {
  const fallbackStep: TUpdateErrorStep = options?.step ?? 'download';
  // §5.11 entry guard: a target that already exhausted the current service
  // instance's budget is terminal before we run another download attempt.
  if (options?.getBudget) {
    const entry = await options.getBudget();
    if (entry.givenUp) {
      defaultLogger.app.appUpdate.log(
        `${context}: attempt budget already exhausted on entry reason=${
          entry.reason ?? ''
        } — terminal`,
      );
      throw new DownloadGaveUpError({
        reason: entry.reason ?? 'maxAttempts',
        step: fallbackStep,
      });
    }
  }

  // Tracks whether we've already spent the one-shot 401/403 URL refresh.
  let urlRefreshed = false;
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= DOWNLOAD_RETRY_MAX_ATTEMPTS; attempt += 1) {
    throwIfAborted(options?.signal, fallbackStep);
    // §5.11 — record before running so every native operation counts against
    // the current service instance's attempt budget.
    if (options?.recordAttempt) {
      // eslint-disable-next-line no-await-in-loop
      const budget = await options.recordAttempt();
      if (budget.givenUp) {
        defaultLogger.app.appUpdate.log(
          `${context}: attempt budget exhausted reason=${
            budget.reason ?? ''
          } — terminal`,
        );
        throw new DownloadGaveUpError({
          reason: budget.reason ?? 'maxAttempts',
          cause: lastError,
          step: fallbackStep,
        });
      }
    }
    throwIfAborted(options?.signal, fallbackStep);
    try {
      // eslint-disable-next-line no-await-in-loop
      const result = await operation();
      // §5.11 — success clears the attempt budget so the next target starts
      // fresh and a stale give-up does not linger in this service instance.
      if (options?.resetBudget) {
        // eslint-disable-next-line no-await-in-loop
        await options.resetBudget().catch(() => undefined);
      }
      return result;
    } catch (e) {
      // §4 — a 401/403 (permanent-this-URL) is not a blind retry: refresh the
      // signed URL ONCE and try again against the fresh one. If the refresh
      // yields no fresh URL, the URL is dead → terminal.
      const updateError = getUpdateError(e, fallbackStep);
      lastError = createUpdateError(updateError);
      if (updateError.code === EUpdateErrorCode.cancelled) {
        throw createUpdateError(updateError);
      }
      throwIfAborted(options?.signal, fallbackStep);
      if (
        shouldRefreshUpdateUrl(updateError) &&
        options?.refreshUrl &&
        !urlRefreshed &&
        attempt < DOWNLOAD_RETRY_MAX_ATTEMPTS
      ) {
        urlRefreshed = true;
        defaultLogger.app.appUpdate.log(
          `${context}: 401/403 permanent-this-url — refreshing signed URL`,
        );
        let refreshedOk = false;
        let lastTransientRefreshError: IUpdateErrorDTO | undefined;
        for (
          let refreshAttempt = 0;
          refreshAttempt <= URL_REFRESH_MAX_RETRIES;
          refreshAttempt += 1
        ) {
          throwIfAborted(options?.signal, fallbackStep);
          let cancelledRefreshError: IUpdateErrorDTO | undefined;
          // eslint-disable-next-line no-await-in-loop
          const refreshOutcome = await options
            .refreshUrl()
            .catch((refreshErr: unknown) => {
              const classified = getUpdateError(refreshErr, fallbackStep);
              if (classified.code === EUpdateErrorCode.cancelled) {
                cancelledRefreshError = classified;
                return false;
              }
              return isRetryableUpdateError(classified)
                ? { refreshed: false as const, retryableError: classified }
                : false;
            });
          if (cancelledRefreshError) {
            throw createUpdateError(cancelledRefreshError);
          }
          throwIfAborted(options?.signal, fallbackStep);
          refreshedOk =
            typeof refreshOutcome === 'boolean'
              ? refreshOutcome
              : refreshOutcome.refreshed;
          if (refreshedOk) {
            break;
          }
          if (
            typeof refreshOutcome === 'object' &&
            refreshOutcome.retryableError
          ) {
            lastTransientRefreshError = refreshOutcome.retryableError;
            if (refreshAttempt < URL_REFRESH_MAX_RETRIES) {
              defaultLogger.app.appUpdate.log(
                `${context}: signed URL refresh transient failure (${refreshAttempt + 1}/${URL_REFRESH_MAX_RETRIES}) — retrying refresh after backoff code=${refreshOutcome.retryableError.code}`,
              );
              // eslint-disable-next-line no-await-in-loop
              await waitBeforeRetry(
                refreshAttempt,
                `${context}:refreshUrl`,
                options?.signal,
              );
              throwIfAborted(options?.signal, fallbackStep);
              // eslint-disable-next-line no-continue
              continue;
            }
            defaultLogger.app.appUpdate.log(
              `${context}: signed URL refresh failed transiently after ${URL_REFRESH_MAX_RETRIES + 1} attempts — preserving retryable error code=${refreshOutcome.retryableError.code}`,
            );
            throw createUpdateError({
              ...lastTransientRefreshError,
              step: fallbackStep,
            });
          }
          throw new DownloadGaveUpError({
            reason: 'urlDead',
            cause: e,
            step: fallbackStep,
          });
        }
        // Retry immediately against the fresh URL (no backoff: this is not a
        // transient network failure, the prior URL was simply expired).
        // eslint-disable-next-line no-continue
        continue;
      }
      if (
        !isRetryableUpdateError(updateError) ||
        attempt === DOWNLOAD_RETRY_MAX_ATTEMPTS
      ) {
        // §5.11 — if the error that ends the run came from the single-stream
        // fallback path, the fallback itself failed, which IS the terminal
        // failure of the whole download. Surface it as a definitive give-up
        // ('fallbackFailed') rather than leaking the bare transport error, so
        // the fallback is never a silent black hole.
        if (options?.isFallbackFailure?.(e)) {
          defaultLogger.app.appUpdate.log(
            `${context}: single-stream fallback failed — terminal (fallbackFailed) code=${
              updateError.code
            }`,
          );
          throw new DownloadGaveUpError({
            reason: 'fallbackFailed',
            cause: e,
            step: fallbackStep,
          });
        }
        throw createUpdateError(updateError);
      }
      const isOffline =
        globalNetInfo.currentState().isInternetReachable === false;
      const baseDelayMs = computeDownloadRetryDelayMs(attempt);
      defaultLogger.app.appUpdate.log(
        `${context}: retry ${attempt + 1}/${DOWNLOAD_RETRY_MAX_ATTEMPTS} ${
          isOffline
            ? `offline-wait≤${DOWNLOAD_RETRY_OFFLINE_WAIT_MS}ms`
            : `in ${baseDelayMs}ms`
        } — code=${updateError.code}`,
      );
      // eslint-disable-next-line no-await-in-loop
      await waitBeforeRetry(attempt, context, options?.signal);
      throwIfAborted(options?.signal, fallbackStep);
    }
  }
  // Unreachable: the loop either returns on success or throws on the
  // attempt === MAX iteration. Keep the throw to satisfy TS control flow.
  throw createUpdateError({
    code: EUpdateErrorCode.unknown,
    step: fallbackStep,
  });
}
