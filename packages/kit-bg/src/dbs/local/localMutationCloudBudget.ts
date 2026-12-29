import type { ILocalMutationCloudFallbackReason } from '@onekeyhq/shared/src/logger/scopes/cloudSync/scenes/localMutationCloudTypes';

export const LOCAL_MUTATION_CLOUD_BUDGET_MS = 3000;

export const LOCAL_MUTATION_CLOUD_PREPARATION_FAILED = Symbol(
  'local mutation Cloud preparation failed',
);

export const LOCAL_MUTATION_CLOUD_WRITE_DECLINED = Symbol(
  'local mutation Cloud write declined',
);

export async function runLocalMutationWithCloudBudget<T>({
  runWithLock,
  withCloud,
  withoutCloud,
}: {
  runWithLock: (
    task: () => Promise<{ value: T } | undefined>,
  ) => Promise<{ value: T } | undefined>;
  withCloud: (claimWrite: () => boolean) => Promise<T>;
  withoutCloud: (reason: ILocalMutationCloudFallbackReason) => Promise<T>;
}): Promise<T> {
  let allowed = true;
  let entered = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiresAt = Date.now() + LOCAL_MUTATION_CLOUD_BUDGET_MS;
  const timeout = () => {
    allowed = false;
    return {
      reason: entered ? 'preparation_timeout' : 'lock_timeout',
    } as const;
  };
  const deadline = new Promise<ReturnType<typeof timeout>>((resolve) => {
    timer = setTimeout(
      () => resolve(timeout()),
      LOCAL_MUTATION_CLOUD_BUDGET_MS,
    );
  });
  const claimWrite = () => {
    if (!allowed || Date.now() >= expiresAt) {
      allowed = false;
      return false;
    }
    clearTimeout(timer);
    return true;
  };
  const prepare = async () => {
    try {
      const result = await runWithLock(async () => {
        if (!allowed || Date.now() >= expiresAt) return undefined;
        entered = true;
        return { value: await withCloud(claimWrite) };
      });
      return result ?? timeout();
    } catch (error) {
      if (!allowed) return timeout();
      if (error === LOCAL_MUTATION_CLOUD_WRITE_DECLINED)
        return { reason: 'sync_write_failed' } as const;
      if (!entered || error === LOCAL_MUTATION_CLOUD_PREPARATION_FAILED)
        return { reason: 'preparation_failed' } as const;
      throw error;
    }
  };
  try {
    const result = await Promise.race([deadline, prepare()]);
    if ('value' in result) return result.value;
    allowed = false;
    return await withoutCloud(result.reason);
  } finally {
    clearTimeout(timer);
  }
}
