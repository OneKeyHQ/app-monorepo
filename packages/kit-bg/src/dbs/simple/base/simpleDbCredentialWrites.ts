import platformEnv from '@onekeyhq/shared/src/platformEnv';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

const pending = new Set<Promise<unknown>>();

export async function runSimpleDbCredentialWrite<T>(
  write: () => Promise<T>,
): Promise<T> {
  if (platformEnv.isNative) return write();
  resetUtils.checkNotInResetting();
  const task = write();
  pending.add(task);
  try {
    return await task;
  } finally {
    pending.delete(task);
  }
}

export async function drainSimpleDbCredentialWrites(): Promise<void> {
  await Promise.allSettled(pending);
}
