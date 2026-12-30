// OCDS v1.1 §5.11 — focused unit tests for the download retry / give-up loop
// (`runDownloadWithRetry`). The service-instance budget is tested in kit-bg's
// ServiceAppUpdate.test.ts; this file pins the loop contract: it honors the
// injected budget hooks, shares the counter across retry-loop invocations,
// goes terminal with a DownloadGaveUpError, and resets on success.
//
// The one heavy dependency (`@onekeyhq/components/.../useNetInfo`) and the
// backoff timer are mocked so this runs in milliseconds and never resolves the
// `@onekeyhq/components` package (keeps it independent of the RN component harness).

import { Event as PolicyEvent } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EUpdateErrorCode,
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { DownloadGaveUpError, runDownloadWithRetry } from './updateRetry';

import type { IDownloadRetryOptions } from './updateRetry';

jest.mock('@onekeyhq/components/src/hooks/useNetInfo', () => ({
  globalNetInfo: {
    currentState: () => ({ isInternetReachable: true }),
    addEventListener: () => () => {},
  },
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: () => Promise.resolve() }, // instant backoff
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { appUpdate: { log: () => {} } } },
}));

// A transient, classified network failure retries up to the attempt limit.
const transientError = () =>
  createUpdateError({ code: EUpdateErrorCode.networkError, step: 'download' });

// Budget hooks backed by a shared in-memory store, modeling multiple
// runDownloadWithRetry() calls within one bg service instance.
function budgetHooks(
  store: { count: number },
  maxAttempts: number,
  reason: 'maxAttempts' | 'deadline' = 'maxAttempts',
): IDownloadRetryOptions {
  const state = () => ({ givenUp: store.count >= maxAttempts, reason });
  return {
    getBudget: async () => state(),
    recordAttempt: async () => {
      store.count += 1;
      return state();
    },
    resetBudget: async () => {
      store.count = 0;
    },
  };
}

describe('runDownloadWithRetry — OCDS §5.11 service-instance budget', () => {
  test('entry guard: an already-exhausted budget is terminal without running the operation', async () => {
    const store = { count: 8 }; // already at the cap on entry
    const op = jest.fn(async () => 'ok');
    await expect(
      runDownloadWithRetry(op, 'ctx', budgetHooks(store, 8)),
    ).rejects.toBeInstanceOf(DownloadGaveUpError);
    expect(op).not.toHaveBeenCalled();
  });

  test('accumulates the counter across retry-loop invocations and goes terminal at the cap', async () => {
    const store = { count: 0 };
    const op = jest.fn(async () => {
      throw transientError();
    });

    // Invocation #1 spends 6 attempts (0..MAX), each recorded in the shared
    // service-instance budget. The cap (8) is not yet hit, so it ends by
    // throwing the classified transport error rather than a give-up.
    await expect(
      runDownloadWithRetry(op, 'ctx', budgetHooks(store, 8)),
    ).rejects.not.toBeInstanceOf(DownloadGaveUpError);
    expect(store.count).toBe(6);

    // Invocation #2 resumes at 6; the 8th recorded attempt trips the cap and
    // produces a definitive DownloadGaveUpError('maxAttempts').
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'ctx', budgetHooks(store, 8));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DownloadGaveUpError);
    expect((caught as DownloadGaveUpError).reason).toBe('maxAttempts');
    expect(getUpdateError(caught, 'download')).toEqual({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(store.count).toBe(8);
  });

  test.each([
    { code: EUpdateErrorCode.networkError },
    { code: EUpdateErrorCode.timeout },
    { code: EUpdateErrorCode.httpError, httpStatus: 429 },
  ])(
    'preserves the last retryable cause when the budget ends: $code',
    async (dto) => {
      const store = { count: 0 };
      const op = jest
        .fn()
        .mockRejectedValue(createUpdateError({ ...dto, step: 'download' }));

      const error = await runDownloadWithRetry(
        op,
        'ctx',
        budgetHooks(store, 2),
      ).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DownloadGaveUpError);
      expect(getUpdateError(error, 'download')).toEqual({
        ...dto,
        step: 'download',
      });
      expect(op).toHaveBeenCalledTimes(1);
    },
  );

  test('success clears the service-instance budget so the next target starts fresh', async () => {
    const store = { count: 0 };
    let calls = 0;
    const op = jest.fn(async () => {
      calls += 1;
      if (calls === 1) throw transientError(); // fail once, then succeed
      return 'done';
    });
    const result = await runDownloadWithRetry(op, 'ctx', budgetHooks(store, 8));
    expect(result).toBe('done');
    expect(store.count).toBe(0); // resetBudget ran on success
  });

  test('the wall-clock deadline reason is surfaced on the give-up', async () => {
    const store = { count: 1 };
    const op = jest.fn(async () => 'ok');
    let caught: unknown;
    try {
      // maxAttempts=1 with count already 1 + reason 'deadline' → entry guard trips.
      await runDownloadWithRetry(op, 'ctx', budgetHooks(store, 1, 'deadline'));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DownloadGaveUpError);
    expect((caught as DownloadGaveUpError).reason).toBe('deadline');
    expect(op).not.toHaveBeenCalled();
  });

  test('a transient transport error can recover on the next attempt', async () => {
    const op = jest
      .fn()
      .mockRejectedValueOnce(transientError())
      .mockResolvedValueOnce('ok');
    await expect(runDownloadWithRetry(op, 'ctx')).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(2);
  });

  test('without budget hooks the bounded loop returns the classified error after its in-memory attempts', async () => {
    const op = jest.fn(async () => {
      throw transientError();
    });
    await expect(runDownloadWithRetry(op, 'ctx')).rejects.not.toBeInstanceOf(
      DownloadGaveUpError,
    );
    // 6 in-memory attempts (0..DOWNLOAD_RETRY_MAX_ATTEMPTS).
    expect(op).toHaveBeenCalledTimes(6);
  });

  test('preserves retryable refresh error instead of urlDead after bounded refresh retries on 403 without retrying expired URL', async () => {
    const op = jest.fn(async () => {
      throw createUpdateError({
        code: EUpdateErrorCode.httpError,
        step: 'verifyASC',
        httpStatus: 403,
      });
    });
    const refreshUrl = jest.fn(async () => ({
      refreshed: false as const,
      retryableError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
    }));
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'verifyASC', {
        step: 'verifyASC',
        refreshUrl,
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).not.toBeInstanceOf(DownloadGaveUpError);
    expect(getUpdateError(caught, 'verifyASC')).toEqual({
      code: EUpdateErrorCode.networkError,
      step: 'verifyASC',
    });
    // Expired URL is never retried while URL refresh fails transiently.
    expect(op).toHaveBeenCalledTimes(1);
    // Initial refresh + 3 bounded retries.
    expect(refreshUrl).toHaveBeenCalledTimes(4);
  });

  test('retries transient refreshUrl failures with bounded backoff and succeeds against the fresh URL without retrying expired URL', async () => {
    let currentUrl = 'https://cdn.onekey.so/expired.zip';
    const seenUrls: string[] = [];
    const op = jest.fn(async () => {
      seenUrls.push(currentUrl);
      if (currentUrl.includes('expired')) {
        throw createUpdateError({
          code: EUpdateErrorCode.httpError,
          step: 'download',
          httpStatus: 401,
        });
      }
      return 'downloaded-fresh';
    });
    let refreshCalls = 0;
    const refreshUrl = jest.fn(async () => {
      refreshCalls += 1;
      if (refreshCalls < 3) {
        return {
          refreshed: false as const,
          retryableError: {
            code: EUpdateErrorCode.networkError,
            step: 'download' as const,
          },
        };
      }
      currentUrl = 'https://cdn.onekey.so/fresh.zip';
      return true;
    });

    const result = await runDownloadWithRetry(op, 'downloadPackage', {
      step: 'download',
      refreshUrl,
    });

    expect(result).toBe('downloaded-fresh');
    expect(refreshUrl).toHaveBeenCalledTimes(3);
    expect(seenUrls).toEqual([
      'https://cdn.onekey.so/expired.zip',
      'https://cdn.onekey.so/fresh.zip',
    ]);
  });

  test('fails immediately with urlDead on permanent refreshUrl failure without retrying refresh', async () => {
    const op = jest.fn(async () => {
      throw createUpdateError({
        code: EUpdateErrorCode.httpError,
        step: 'download',
        httpStatus: 403,
      });
    });
    const refreshUrl = jest.fn(async () => false);
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'downloadPackage', {
        step: 'download',
        refreshUrl,
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DownloadGaveUpError);
    expect((caught as DownloadGaveUpError).reason).toBe('urlDead');
    expect(op).toHaveBeenCalledTimes(1);
    expect(refreshUrl).toHaveBeenCalledTimes(1);
  });

  test.each(['network', 'link', 'cleanup'])(
    'a cancellation during %s never retries the operation',
    async (stage) => {
      const cancel = createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: stage === 'cleanup' ? 'cleanup' : 'download',
      });
      const op = jest.fn().mockRejectedValue(
        stage === 'network'
          ? transientError()
          : createUpdateError({
              code: EUpdateErrorCode.httpError,
              step: 'download',
              httpStatus: 403,
            }),
      );
      const timer = jest.spyOn(timerUtils, 'wait');
      const cleanup = jest.fn().mockRejectedValue(cancel);
      if (stage !== 'cleanup') timer.mockRejectedValueOnce(cancel);
      try {
        await expect(
          runDownloadWithRetry(op, 'downloadPackage', {
            step: 'download',
            refreshUrl: async () =>
              stage === 'cleanup'
                ? PolicyEvent.DiffWithdrawn
                : {
                    refreshed: false as const,
                    retryableError: {
                      code: EUpdateErrorCode.networkError,
                      step: 'download' as const,
                    },
                  },
            clearOldDownload: cleanup,
          }),
        ).rejects.toMatchObject({ message: cancel.message });
        expect(op).toHaveBeenCalledTimes(1);
        expect(cleanup).toHaveBeenCalledTimes(stage === 'cleanup' ? 1 : 0);
      } finally {
        timer.mockRestore();
      }
    },
  );

  test('a failed network wait does not consume another attempt', async () => {
    const failure = createUpdateError({
      code: EUpdateErrorCode.timeout,
      step: 'download',
    });
    const timer = jest.spyOn(timerUtils, 'wait').mockRejectedValueOnce(failure);
    const op = jest.fn().mockRejectedValue(transientError());
    try {
      await expect(
        runDownloadWithRetry(op, 'downloadPackage', { step: 'download' }),
      ).rejects.toMatchObject({ message: failure.message });
      expect(op).toHaveBeenCalledTimes(1);
    } finally {
      timer.mockRestore();
    }
  });

  test('aborts promptly during signed URL refresh backoff without retrying expired URL', async () => {
    const controller = new AbortController();
    const op = jest.fn(async () => {
      throw createUpdateError({
        code: EUpdateErrorCode.httpError,
        step: 'verifyASC',
        httpStatus: 403,
      });
    });
    const refreshUrl = jest.fn(async () => {
      setTimeout(() => controller.abort(), 10);
      return {
        refreshed: false as const,
        retryableError: {
          code: EUpdateErrorCode.networkError,
          step: 'verifyASC' as const,
        },
      };
    });
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'verifyASC', {
        step: 'verifyASC',
        signal: controller.signal,
        refreshUrl,
      });
    } catch (e) {
      caught = e;
    }
    expect(getUpdateError(caught, 'verifyASC')).toEqual({
      code: EUpdateErrorCode.timeout,
      step: 'verifyASC',
    });
    expect(op).toHaveBeenCalledTimes(1);
    expect(refreshUrl).toHaveBeenCalledTimes(1);
  });

  test('exits promptly with timeout when abort signal fires before next attempt', async () => {
    const controller = new AbortController();
    const op = jest.fn(async () => {
      controller.abort();
      throw transientError();
    });
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'verifyASC', {
        step: 'verifyASC',
        signal: controller.signal,
      });
    } catch (e) {
      caught = e;
    }
    expect(getUpdateError(caught, 'verifyASC')).toEqual({
      code: EUpdateErrorCode.timeout,
      step: 'verifyASC',
    });
    expect(op).toHaveBeenCalledTimes(1);
  });

  test('checks abort signal again after awaited recordAttempt before invoking operation', async () => {
    const controller = new AbortController();
    const op = jest.fn(async () => 'should-not-run');
    let caught: unknown;
    try {
      await runDownloadWithRetry(op, 'verifyASC', {
        step: 'verifyASC',
        signal: controller.signal,
        recordAttempt: async () => {
          controller.abort();
          return { givenUp: false };
        },
      });
    } catch (e) {
      caught = e;
    }
    expect(getUpdateError(caught, 'verifyASC')).toEqual({
      code: EUpdateErrorCode.timeout,
      step: 'verifyASC',
    });
    expect(op).not.toHaveBeenCalled();
  });
});

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAppUpdate: {
      runUpdateStep: jest
        .requireActual<
          typeof import('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions')
        >(
          '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions',
        )
        .createCommandHost(),
    },
  },
}));
