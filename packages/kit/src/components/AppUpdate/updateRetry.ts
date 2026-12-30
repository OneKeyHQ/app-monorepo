// cspell:ignore OCDS
import { globalNetInfo } from '@onekeyhq/components/src/hooks/useNetInfo';
import {
  Machine,
  Event as Result,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { eventName } from '@onekeyhq/shared/src/appUpdate/policy';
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

import { runCommandResult, subcommand } from './commandClient';

const DOWNLOAD_RETRY_BASE_DELAY_MS = Machine.rules.Timing({ kind: 'Base' });
const DOWNLOAD_RETRY_MAX_DELAY_MS = Machine.rules.Timing({ kind: 'Max' });
// Cap on how long we'll camp on the NetInfo listener before falling back to
// the regular backoff. 5 minutes is long enough to cover Wi-Fi → cellular
// handover, captive-portal re-auth, and most train-tunnel blackouts without
// leaving the retry loop wedged forever on a user who just put the phone down.
const DOWNLOAD_RETRY_OFFLINE_WAIT_MS = Machine.rules.Timing({
  kind: 'Offline',
});
// Brief grace after the network is reported back so we don't fire the next
// request while the OS is still negotiating DNS / probing the captive portal.
const DOWNLOAD_RETRY_ONLINE_GRACE_MS = Machine.rules.Timing({ kind: 'Grace' });

// Visible for testing; main callers go through runDownloadWithRetry.
export function computeDownloadRetryDelayMs(attempt: number): number {
  const exp =
    DOWNLOAD_RETRY_BASE_DELAY_MS * 2 ** attempt +
    Math.floor(Math.random() * Machine.rules.Timing({ kind: 'Jitter' }));
  return Math.min(exp, DOWNLOAD_RETRY_MAX_DELAY_MS);
}

// Clean up after subscription returns, even when NetInfo calls us synchronously.
async function waitWithSignal(
  delayMs: number,
  signal?: AbortSignal,
  offline = false,
) {
  if (signal?.aborted) return 'aborted';
  if (!signal && !offline) {
    await timerUtils.wait(delayMs);
    return 'timeout';
  }
  let unsubscribe: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<'online' | 'timeout' | 'aborted'>((resolve) => {
      abort = () => resolve('aborted');
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => resolve('timeout'), delayMs);
      if (offline)
        unsubscribe = globalNetInfo.addEventListener((state) => {
          if (state.isInternetReachable !== false) resolve('online');
        });
    });
  } finally {
    clearTimeout(timer);
    unsubscribe?.();
    if (abort) signal?.removeEventListener('abort', abort);
  }
}

function resolveAbortCode(
  abortCode?: EUpdateErrorCode | (() => EUpdateErrorCode),
): EUpdateErrorCode {
  if (typeof abortCode === 'function') return abortCode();
  return abortCode ?? EUpdateErrorCode.timeout;
}

function throwIfAborted(
  signal: AbortSignal | undefined,
  step: TUpdateErrorStep,
  abortCode?: EUpdateErrorCode | (() => EUpdateErrorCode),
): void {
  if (signal?.aborted) {
    throw createUpdateError({
      code: resolveAbortCode(abortCode),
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
  const delay = computeDownloadRetryDelayMs(attempt);
  return Machine.flow(
    'Wait',
    { offline: globalNetInfo.currentState().isInternetReachable === false },
    {
      Backoff: () => waitWithSignal(delay, signal).then(() => undefined),
      Network: async () => {
        const start = Date.now();
        const reason = await waitWithSignal(
          DOWNLOAD_RETRY_OFFLINE_WAIT_MS,
          signal,
          true,
        );
        defaultLogger.app.appUpdate.log(
          `${context}: offline-wait end reason=${reason} elapsed=${Date.now() - start}ms`,
        );
        await waitWithSignal(
          Math.min(delay, DOWNLOAD_RETRY_ONLINE_GRACE_MS),
          signal,
        );
      },
    },
  );
}

/**
 * OCDS v1.1 §5.11 — definitive terminal "gave up" outcome. Thrown when the
 * configured attempt budget or deadline is exhausted or the URL is dead.
 */
export type IDownloadGaveUpReason = 'maxAttempts' | 'deadline' | 'urlDead';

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
  // Revalidate the attempt after a lost bridge reply, without issuing another request.
  isCurrent?: () => Promise<boolean>;
  // Increment the attempt counter; returns the post-increment state.
  recordAttempt?: () => Promise<IDownloadRetryBudgetResult>;
  // Clear the attempt budget on success.
  resetBudget?: () => Promise<void>;
  clearOldDownload?: () => Promise<boolean>;
  refreshUrl?: () => Promise<
    | boolean
    | Result.DiffChanged
    | Result.DiffWithdrawn
    | Result.TargetChanged
    | { refreshed: false; retryableError: IUpdateErrorDTO }
  >;
  // Optional abort signal (e.g., from a foreground stage timeout or explicit
  // transfer cancellation) that stops any pending backoff/offline wait and
  // prevents further attempts.
  signal?: AbortSignal;
  // Error code thrown when `signal` aborts (defaults to `timeout`).
  abortCode?: EUpdateErrorCode | (() => EUpdateErrorCode);
  // Fallback update step stamped on untyped errors thrown by `operation`.
  step?: TUpdateErrorStep;
}

// An obsolete operation must never cancel its replacement.
export const TRANSFER_SUPERSEDED = new Error('Transfer superseded');

// The same request is resumed after renewal, including a verification call
// that is fetching the full archive internally. The policy bounds both loops.
export async function runDownloadWithRetry<T>(
  operation: () => Promise<T>,
  context: string,
  options: IDownloadRetryOptions = {},
): Promise<T> {
  const { signal, abortCode, step = 'download' } = options;
  const budget = await options.getBudget?.();
  Machine.flow(
    'RequestBudget',
    { started: false, exhausted: !!budget?.givenUp },
    {
      Request: () => undefined,
      Fail: failBudget,
      Stop: failBudget,
    },
  );
  function failBudget(): never {
    throw new DownloadGaveUpError({
      reason: budget?.reason ?? 'maxAttempts',
      step,
    });
  }
  let value: { data: T } | undefined;
  let requestError: IUpdateErrorDTO | undefined;
  let last: Error | undefined;
  let cause: unknown;
  let attempt = -1;
  let refreshAttempt = -1;

  function onError(
    e: unknown,
    method: string,
  ): Result.Cancelled | Result.ActionFailed {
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
    throwIfAborted(signal, step, abortCode);
    return Result.Elapsed as const;
  }

  const classify = (error: IUpdateErrorDTO) =>
    Result[
      Machine.rules.RetryLink({
        cancelled: error.code === EUpdateErrorCode.cancelled,
        enabled: !!options.refreshUrl,
        expired: shouldRefreshUpdateUrl(error),
        retryable: isRetryableUpdateError(error),
      })
    ];

  const { event } = await runCommandResult(
    Result.Transport,
    {
      async onRunRequest() {
        attempt += 1;
        requestError = undefined;
        value = undefined;
        throwIfAborted(signal, step, abortCode);
        const current = await options.recordAttempt?.();
        function exhausted() {
          last = new DownloadGaveUpError({
            reason: current?.reason ?? 'maxAttempts',
            cause: last,
            step,
          });
          return Result.ActionFailed as const;
        }
        return Machine.flow(
          'RequestBudget',
          { started: true, exhausted: !!current?.givenUp },
          {
            Fail: exhausted,
            Stop: exhausted,
            Request: async () => {
              throwIfAborted(signal, step, abortCode);
              try {
                const data = await operation();
                throwIfAborted(signal, step, abortCode);
                value = { data };
                await options.resetBudget?.().catch(() => undefined);
                return Result.Succeeded as const;
              } catch (e) {
                const error = getUpdateError(e, step);
                cause = e;
                last = createUpdateError(error);
                if (error.code !== EUpdateErrorCode.cancelled)
                  throwIfAborted(signal, step, abortCode);
                requestError = error;
                return classify(error);
              }
            },
          },
        );
      },
      onWaitNetwork: () => wait(attempt),
      onRenewLink: subcommand(
        Result.Renew,
        {
          async onClearOldDownload() {
            throwIfAborted(signal, step, abortCode);
            return (await options.clearOldDownload?.())
              ? Result.Rechecked
              : Result.Superseded;
          },
          onWaitLink: () => wait(refreshAttempt),
          async onRequestLink() {
            refreshAttempt += 1;
            throwIfAborted(signal, step, abortCode);
            let response;
            try {
              response = await options.refreshUrl?.();
            } catch (e) {
              const error = getUpdateError(e, step);
              response = Machine.flow(
                'RefreshFailure',
                { code: error.code, retryable: isRetryableUpdateError(error) },
                {
                  Throw: (): never => {
                    throw e;
                  },
                  Expired: () => false as const,
                  Retry: () => ({ retryableError: error }),
                  Network: () => ({
                    retryableError: {
                      ...error,
                      code: EUpdateErrorCode.networkError,
                    },
                  }),
                },
              );
            }
            throwIfAborted(signal, step, abortCode);
            if (typeof response === 'number') return response;
            if (response === true) return Result.Renewed;
            if (response) {
              last = createUpdateError({ ...response.retryableError, step });
              return Result.Transient;
            }
            last = new DownloadGaveUpError({ reason: 'urlDead', cause, step });
            return Result.ActionFailed;
          },
        },
        {
          [Result.Renewed]:
            Result[Machine.rules.RenewExit({ exit: 'Renewed' })],
          [Result.Rechecked]:
            Result[Machine.rules.RenewExit({ exit: 'Rechecked' })],
          [Result.Cancelled]:
            Result[Machine.rules.RenewExit({ exit: 'Cancelled' })],
          [Result.TargetChanged]:
            Result[Machine.rules.RenewExit({ exit: 'TargetChanged' })],
          [Result.Superseded]:
            Result[Machine.rules.RenewExit({ exit: 'Superseded' })],
          [Result.ActionFailed]:
            Result[Machine.rules.RenewExit({ exit: 'ActionFailed' })],
          [Result.Transient]:
            Result[Machine.rules.RenewExit({ exit: 'Transient' })],
        },
        onError,
      ),
    },
    onError,
    {
      async onInspectRequest() {
        let same: boolean;
        try {
          same = options.isCurrent ? await options.isCurrent() : true;
        } catch (error) {
          if (error instanceof Machine.Error) throw error;
          return onError(error, 'onInspectRequest');
        }
        const error = requestError;
        return Machine.flow(
          'RequestProbe',
          {
            same,
            aborted: !!signal?.aborted,
            // A fulfilled void operation (signature verification) also has a receipt.
            success: !!value,
            failed: !!error,
          },
          {
            Superseded: () => {
              last = TRANSFER_SUPERSEDED;
              return Result.Cancelled as const;
            },
            Abort: () => {
              const code = resolveAbortCode(abortCode);
              last = createUpdateError({
                code,
                step,
              });
              return code === EUpdateErrorCode.cancelled
                ? (Result.Cancelled as const)
                : (Result.ActionFailed as const);
            },
            Failure: () => (error ? classify(error) : Result.ActionFailed),
            Succeeded: () => Result.Succeeded as const,
            ActionFailed: () => Result.ActionFailed as const,
          },
        );
      },
    },
  );
  const exit = eventName(event);
  const fail = (): never => {
    throw last ?? createUpdateError({ code: EUpdateErrorCode.unknown, step });
  };
  return Machine.flow(
    'TransportExit',
    { exit },
    {
      Discard: (): never => {
        throw TRANSFER_SUPERSEDED;
      },
      Return: () => (value ? value.data : fail()),
      Fail: fail,
    },
  );
}
