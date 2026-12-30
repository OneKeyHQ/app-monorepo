/**
 * @jest-environment jsdom
 */
// Tests for the JS-process-wide single-flight mutex used by
// downloadPackage() to collapse concurrent foreground triggers (cold-launch
// useEffect, AppState 'active' listener, manual button click) into one
// in-flight Promise. Without this collapse, the second caller hits the
// native "Already downloading" guard which the retry layer treats as
// unrecoverable, stranding the original healthy download.
//
// yarn jest packages/kit/src/components/AppUpdate/updateMutex.test.ts

import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';

import {
  DEFAULT_PENDING_NATIVE_WAIT_TIMEOUT_MS,
  DownloadMutexBlockedError,
  __resetDownloadMutexForTests,
  claimQueuedSettlementCallbackForCurrentSlot,
  getInFlightDownloadPackage,
  hasPendingNativeOperation,
  retainDownloadMutexUntil,
  scheduleAfterPendingNativeOperation,
  withDownloadMutex,
} from './updateMutex';

beforeEach(() => {
  __resetDownloadMutexForTests();
});

describe('withDownloadMutex', () => {
  test('returns the same Promise to concurrent callers (no second run)', async () => {
    const run = jest.fn(() => new Promise<void>(() => {}));
    const p1 = withDownloadMutex(run);
    const p2 = withDownloadMutex(run);
    const p3 = withDownloadMutex(run);
    expect(p1).toBe(p2);
    expect(p2).toBe(p3);
    expect(run).toHaveBeenCalledTimes(1);
  });

  test('publishes the accepted target to early and late joiners before the transfer settles', async () => {
    const target = {
      latestVersion: '9.0.0',
      updateAt: 0,
      status: EAppUpdateStatus.downloadPackage,
      updateStrategy: EUpdateStrategy.manual,
    };
    let accept!: () => void;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const transfer = withDownloadMutex(async (publishStarted) => {
      await new Promise<void>((resolve) => {
        accept = resolve;
      });
      await publishStarted(target);
      await pending;
    });
    const duplicate = jest.fn(async () => {});
    const early = jest.fn(async () => {});
    const late = jest.fn(async () => {});
    const earlyJoin = withDownloadMutex(duplicate, {
      onDownloadStarted: early,
    });
    expect(early).not.toHaveBeenCalled();
    accept();
    await Promise.resolve();
    const lateJoin = withDownloadMutex(duplicate, { onDownloadStarted: late });
    await Promise.resolve();
    expect(early).toHaveBeenCalledTimes(1);
    expect(early).toHaveBeenCalledWith(target);
    expect(late).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledWith(target);
    expect(duplicate).not.toHaveBeenCalled();
    expect(getInFlightDownloadPackage()).toBe(transfer);
    finish();
    await Promise.all([earlyJoin, lateJoin]);
    const next = jest.fn(async () => {});
    await withDownloadMutex(duplicate, { onDownloadStarted: next });
    expect(next).not.toHaveBeenCalled();
  });

  test.each([false, true])(
    'settles joiners without a start when preflight ends before acceptance (throws=%s)',
    async (throws) => {
      const run = jest.fn(() =>
        throws
          ? Promise.reject(new Error('preflight failed'))
          : Promise.resolve(),
      );
      const first = withDownloadMutex(run);
      const started = jest.fn(async () => {});
      const joined = withDownloadMutex(run, { onDownloadStarted: started });
      if (throws) {
        await Promise.all([
          expect(first).rejects.toThrow('preflight failed'),
          expect(joined).rejects.toThrow('preflight failed'),
        ]);
      } else {
        await expect(joined).resolves.toBeUndefined();
      }
      expect(started).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledTimes(1);
      expect(getInFlightDownloadPackage()).toBeNull();
    },
  );

  test('clears the slot after the in-flight Promise resolves', async () => {
    let resolveRun!: () => void;
    const run = jest.fn(
      () =>
        new Promise<void>((r) => {
          resolveRun = r;
        }),
    );
    const first = withDownloadMutex(run);
    expect(getInFlightDownloadPackage()).toBe(first);
    resolveRun();
    await first;
    expect(getInFlightDownloadPackage()).toBeNull();
  });

  test('clears the slot after the in-flight Promise rejects', async () => {
    let rejectRun!: (e: unknown) => void;
    const run = jest.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectRun = reject;
        }),
    );
    const first = withDownloadMutex(run);
    expect(getInFlightDownloadPackage()).toBe(first);
    rejectRun(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    expect(getInFlightDownloadPackage()).toBeNull();
  });

  test('after the first attempt settles, a new caller starts a fresh run', async () => {
    const run = jest.fn(() => Promise.resolve());
    await withDownloadMutex(run);
    expect(run).toHaveBeenCalledTimes(1);
    await withDownloadMutex(run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test('a concurrent caller observes the rejection of the first (no second run)', async () => {
    let rejectRun!: (e: unknown) => void;
    const run = jest.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectRun = reject;
        }),
    );
    const first = withDownloadMutex(run);
    const second = withDownloadMutex(run);
    rejectRun(new Error('shared-failure'));
    await expect(first).rejects.toThrow('shared-failure');
    await expect(second).rejects.toThrow('shared-failure');
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('getInFlightDownloadPackage', () => {
  test('returns null when no download is in flight', () => {
    expect(getInFlightDownloadPackage()).toBeNull();
  });

  test('returns the in-flight Promise while a run is active', () => {
    const run = () => new Promise<void>(() => {});
    const p = withDownloadMutex(run);
    expect(getInFlightDownloadPackage()).toBe(p);
  });
});

describe('__resetDownloadMutexForTests', () => {
  test('clears a stuck slot so the next case starts clean', () => {
    void withDownloadMutex(() => new Promise<void>(() => {}));
    expect(getInFlightDownloadPackage()).not.toBeNull();
    __resetDownloadMutexForTests();
    expect(getInFlightDownloadPackage()).toBeNull();
  });
});

describe('retainDownloadMutexUntil bounded recovery', () => {
  test('fails fast with DownloadMutexBlockedError after bounded wait without running overlapping work or dropping pending lock', async () => {
    jest.useFakeTimers();
    try {
      let resolveNative!: () => void;
      const hungNative = new Promise<void>((resolve) => {
        resolveNative = resolve;
      });
      retainDownloadMutexUntil(hungNative);
      expect(hasPendingNativeOperation()).toBe(true);

      const overlappingRun = jest.fn(() => Promise.resolve());
      const attempt = withDownloadMutex(overlappingRun);
      let caught: unknown;
      const settled = attempt.catch((error: unknown) => {
        caught = error;
      });

      await jest.advanceTimersByTimeAsync(
        DEFAULT_PENDING_NATIVE_WAIT_TIMEOUT_MS + 10,
      );
      await settled;

      expect(caught).toBeInstanceOf(DownloadMutexBlockedError);
      expect((caught as DownloadMutexBlockedError).reason).toBe(
        'PENDING_NATIVE_OPERATION',
      );
      expect((caught as DownloadMutexBlockedError).requiresAppRestart).toBe(
        true,
      );
      // Must NOT have started overlapping native work, and must keep tracking
      // the unsettled native promise until it genuinely settles.
      expect(overlappingRun).not.toHaveBeenCalled();
      expect(hasPendingNativeOperation()).toBe(true);

      // A subsequent attempt while still unsettled also fails cleanly in bounded
      // time (never hangs forever), and still prevents overlap.
      const secondRun = jest.fn(() => Promise.resolve());
      const secondAttempt = withDownloadMutex(secondRun, {
        pendingWaitTimeoutMs: 50,
      });
      let secondCaught: unknown;
      const secondSettled = secondAttempt.catch((error: unknown) => {
        secondCaught = error;
      });
      await jest.advanceTimersByTimeAsync(60);
      await secondSettled;
      expect(secondCaught).toBeInstanceOf(DownloadMutexBlockedError);
      expect(secondRun).not.toHaveBeenCalled();
      expect(hasPendingNativeOperation()).toBe(true);

      // Once the stalled native operation finally settles, recovery succeeds.
      resolveNative();
      await Promise.resolve();
      await Promise.resolve();
      expect(hasPendingNativeOperation()).toBe(false);

      const recoveredRun = jest.fn(() => Promise.resolve());
      await withDownloadMutex(recoveredRun);
      expect(recoveredRun).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('executes run immediately if retained native operation settles within the bounded wait', async () => {
    jest.useFakeTimers();
    try {
      let resolveNative!: () => void;
      retainDownloadMutexUntil(
        new Promise<void>((resolve) => {
          resolveNative = resolve;
        }),
      );
      const run = jest.fn(() => Promise.resolve());
      const attempt = withDownloadMutex(run, { pendingWaitTimeoutMs: 1000 });

      await jest.advanceTimersByTimeAsync(200);
      expect(run).not.toHaveBeenCalled();

      resolveNative();
      await attempt;
      expect(run).toHaveBeenCalledTimes(1);
      expect(hasPendingNativeOperation()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('invokes onPendingTimeout and resolves cleanly when provided', async () => {
    jest.useFakeTimers();
    try {
      retainDownloadMutexUntil(new Promise<void>(() => {}));
      const run = jest.fn(() => Promise.resolve());
      const onPendingTimeout = jest.fn();
      const attempt = withDownloadMutex(run, {
        pendingWaitTimeoutMs: 100,
        onPendingTimeout,
      });

      await jest.advanceTimersByTimeAsync(150);
      await attempt;

      expect(run).not.toHaveBeenCalled();
      expect(onPendingTimeout).toHaveBeenCalledTimes(1);
      expect(onPendingTimeout.mock.calls[0][0]).toBeInstanceOf(
        DownloadMutexBlockedError,
      );
      expect(hasPendingNativeOperation()).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test('scheduleAfterPendingNativeOperation runs callback once pending native operation settles', async () => {
    let resolveNative!: () => void;
    retainDownloadMutexUntil(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      }),
    );
    const onSettled = jest.fn();
    scheduleAfterPendingNativeOperation(onSettled);
    expect(onSettled).not.toHaveBeenCalled();

    resolveNative();
    await Promise.resolve();
    await Promise.resolve();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  test('does not fire deferred settlement callback concurrently when a second waiter is already queued in withDownloadMutex', async () => {
    jest.useFakeTimers();
    try {
      let resolveNative!: () => void;
      retainDownloadMutexUntil(
        new Promise<void>((resolve) => {
          resolveNative = resolve;
        }),
      );

      let active = 0;
      let maxConcurrent = 0;
      const runWithConcurrencyCheck = jest.fn(async () => {
        active += 1;
        maxConcurrent = Math.max(maxConcurrent, active);
        await Promise.resolve();
        await Promise.resolve();
        active -= 1;
      });

      // Recovery #1 waits full timeout and registers deferred callback.
      const onSettled = jest.fn(() => {
        void withDownloadMutex(runWithConcurrencyCheck);
      });
      const first = withDownloadMutex(runWithConcurrencyCheck, {
        pendingWaitTimeoutMs: 5000,
        onPendingTimeout: () => {
          scheduleAfterPendingNativeOperation(onSettled);
        },
      });
      await jest.advanceTimersByTimeAsync(5500);
      await first;
      expect(runWithConcurrencyCheck).not.toHaveBeenCalled();

      // Recovery #2 starts waiting before the old native call settles.
      const second = withDownloadMutex(runWithConcurrencyCheck, {
        pendingWaitTimeoutMs: 5000,
      });
      await jest.advanceTimersByTimeAsync(1000);
      expect(runWithConcurrencyCheck).not.toHaveBeenCalled();

      // Old native call settles while Recovery #2 is waiting: only Recovery #2 runs.
      resolveNative();
      await second;
      await Promise.resolve();
      await Promise.resolve();

      expect(onSettled).not.toHaveBeenCalled();
      expect(runWithConcurrencyCheck).toHaveBeenCalledTimes(1);
      expect(maxConcurrent).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('does not drop deferred settlement callback when pending native settles right after registration while timed-out attempt is exiting', async () => {
    jest.useFakeTimers();
    try {
      let resolveNative!: () => void;
      retainDownloadMutexUntil(
        new Promise<void>((resolve) => {
          resolveNative = resolve;
        }),
      );

      const recoveredRun = jest.fn(() => Promise.resolve());
      const first = withDownloadMutex(recoveredRun, {
        pendingWaitTimeoutMs: 100,
        onPendingTimeout: async () => {
          scheduleAfterPendingNativeOperation(() => {
            void withDownloadMutex(recoveredRun, { isDeferredRecovery: true });
          });
          // Simulate native operation settling right after registration while
          // this timed-out onPendingTimeout handler has not exited yet.
          resolveNative();
          await Promise.resolve();
        },
      });

      await jest.advanceTimersByTimeAsync(150);
      await first;
      for (let i = 0; i < 6; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }

      expect(recoveredRun).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('normal caller arriving while a stale deferred recovery holds the mutex re-enters and runs when deferred recovery skips', async () => {
    let releaseStaleRead!: () => void;
    const staleDeferred = withDownloadMutex(
      async () => {
        await new Promise<void>((resolve) => {
          releaseStaleRead = resolve;
        });
        return 'skipped';
      },
      { isDeferredRecovery: true },
    );

    const newTargetDownload = jest.fn(() => Promise.resolve());
    const joined = withDownloadMutex(newTargetDownload);

    expect(newTargetDownload).not.toHaveBeenCalled();
    releaseStaleRead();
    await staleDeferred;
    await joined;

    expect(newTargetDownload).toHaveBeenCalledTimes(1);
  });

  test('claimQueuedSettlementCallbackForCurrentSlot invalidates earlier callback when second waiter resumes inline while preserving callbacks registered later', async () => {
    jest.useFakeTimers();
    try {
      let resolveFirstNative!: () => void;
      retainDownloadMutexUntil(
        new Promise<void>((resolve) => {
          resolveFirstNative = resolve;
        }),
      );

      const firstCallback = jest.fn();
      const firstWaiter = withDownloadMutex(
        jest.fn(() => Promise.resolve()),
        {
          pendingWaitTimeoutMs: 100,
          onPendingTimeout: () => {
            scheduleAfterPendingNativeOperation(firstCallback);
          },
        },
      );
      await jest.advanceTimersByTimeAsync(150);
      await firstWaiter;

      // Second waiter times out; while reading snapshot in onPendingTimeout,
      // the first native operation settles (queuing firstCallback behind slot2).
      // Second waiter observes !hasPendingNativeOperation(), claims the queued
      // callback, runs inline, and even if inline hits a new hung native op and
      // registers a second callback, only the second callback runs when that settles.
      const secondCallback = jest.fn();
      let resolveSecondNative!: () => void;
      let inlineRan = 0;
      const secondWaiter = withDownloadMutex(
        jest.fn(() => Promise.resolve()),
        {
          pendingWaitTimeoutMs: 100,
          onPendingTimeout: async () => {
            resolveFirstNative();
            await Promise.resolve();
            await Promise.resolve();
            expect(hasPendingNativeOperation()).toBe(false);
            expect(claimQueuedSettlementCallbackForCurrentSlot()).toBe(true);
            inlineRan += 1;
            retainDownloadMutexUntil(
              new Promise<void>((resolve) => {
                resolveSecondNative = resolve;
              }),
            );
            scheduleAfterPendingNativeOperation(secondCallback);
          },
        },
      );
      await jest.advanceTimersByTimeAsync(150);
      await secondWaiter;
      for (let i = 0; i < 6; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }

      expect(inlineRan).toBe(1);
      expect(firstCallback).not.toHaveBeenCalled();

      // When the second pending native op settles, secondCallback MUST still fire.
      resolveSecondNative();
      for (let i = 0; i < 6; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
      expect(secondCallback).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
