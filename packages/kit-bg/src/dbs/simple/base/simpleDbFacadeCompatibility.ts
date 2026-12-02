import platformEnv from '@onekeyhq/shared/src/platformEnv';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

const SIMPLE_DB_KEY_PREFIX = 'simple_db_v5';
const CUSTOM_TOKEN_ACCOUNT_KEY_SPLITTER = '__account:';

export function getSimpleDbEntityKey(entityName: string) {
  return `${SIMPLE_DB_KEY_PREFIX}:${entityName}`;
}

export function getXpubOrAddressFromAccountKey(
  accountKey: string,
): string | null {
  const [, accountXpubOrAddress] = accountKey.split(
    CUSTOM_TOKEN_ACCOUNT_KEY_SPLITTER,
  );
  return accountXpubOrAddress;
}

export { CUSTOM_TOKEN_ACCOUNT_KEY_SPLITTER };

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
