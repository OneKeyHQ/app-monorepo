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
  __resetDownloadMutexForTests,
  getInFlightDownloadPackage,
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
    const earlyJoin = withDownloadMutex(duplicate, early);
    expect(early).not.toHaveBeenCalled();
    accept();
    await Promise.resolve();
    const lateJoin = withDownloadMutex(duplicate, late);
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
    await withDownloadMutex(duplicate, next);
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
      const joined = withDownloadMutex(run, started);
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
