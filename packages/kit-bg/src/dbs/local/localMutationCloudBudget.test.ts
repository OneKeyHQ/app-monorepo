import {
  LOCAL_MUTATION_CLOUD_BUDGET_MS,
  LOCAL_MUTATION_CLOUD_WRITE_DECLINED,
  runLocalMutationWithCloudBudget,
} from './localMutationCloudBudget';

describe('local mutation Cloud budget', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('falls back after three seconds waiting for the lock and ignores a late lock', async () => {
    let release = () => {};
    const lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const withCloud = jest.fn(async () => 'cloud');
    const withoutCloud = jest.fn(async () => 'local');
    const result = runLocalMutationWithCloudBudget({
      runWithLock: async (task) => {
        await lock;
        return task();
      },
      withCloud,
      withoutCloud,
    });
    await jest.advanceTimersByTimeAsync(LOCAL_MUTATION_CLOUD_BUDGET_MS - 1);
    expect(withoutCloud).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('local');
    expect(withoutCloud).toHaveBeenCalledWith('lock_timeout');
    release();
    await jest.advanceTimersByTimeAsync(0);
    expect(withCloud).not.toHaveBeenCalled();
  });

  it('shares the deadline with preparation and denies a late write', async () => {
    const withoutCloud = jest.fn(async () => 'local');
    const write = jest.fn();
    const result = runLocalMutationWithCloudBudget({
      runWithLock: async (task) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 2000));
        return task();
      },
      withCloud: async (claimWrite) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 1500));
        if (claimWrite()) write();
        return 'cloud';
      },
      withoutCloud,
    });
    await jest.advanceTimersByTimeAsync(LOCAL_MUTATION_CLOUD_BUDGET_MS);
    await expect(result).resolves.toBe('local');
    expect(withoutCloud).toHaveBeenCalledWith('preparation_timeout');
    await jest.advanceTimersByTimeAsync(500);
    expect(write).not.toHaveBeenCalled();
  });

  it('does not time out or retry a business transaction after claim', async () => {
    const failure = new Error('business write failed');
    const withoutCloud = jest.fn(async () => 'local');
    const result = runLocalMutationWithCloudBudget({
      runWithLock: (task) => task(),
      withCloud: async (claimWrite) => {
        expect(claimWrite()).toBe(true);
        await new Promise<void>((resolve) => setTimeout(resolve, 4000));
        throw failure;
      },
      withoutCloud,
    });
    const advanceTimers = jest.advanceTimersByTimeAsync(4000);
    await expect(result).rejects.toBe(failure);
    await advanceTimers;
    expect(withoutCloud).not.toHaveBeenCalled();
  });

  it('retries only an explicitly declined optional sync write after rollback', async () => {
    const withoutCloud = jest.fn(async () => 'local');
    await expect(
      runLocalMutationWithCloudBudget({
        runWithLock: (task) => task(),
        withCloud: async (claimWrite) => {
          expect(claimWrite()).toBe(true);
          throw LOCAL_MUTATION_CLOUD_WRITE_DECLINED;
        },
        withoutCloud,
      }),
    ).resolves.toBe('local');
    expect(withoutCloud).toHaveBeenCalledWith('sync_write_failed');
  });
});
