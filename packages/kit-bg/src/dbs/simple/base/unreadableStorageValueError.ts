// A missing file may become available again. Only rebuild the two token
// caches on that signature, even when it first appears during a retry.
// Preserve the existing UnknownError policy for other entities.
export const UNREADABLE_INDEXED_DB_VALUE_MESSAGE =
  'Failed to read large IndexedDB value';

export const MISSING_INDEXED_DB_RECORD_FILE_MESSAGE =
  'Data lost due to missing file. Affected record should be considered irrecoverable';

export function isUnreadableStorageValueError(
  error: unknown,
  entityName: string,
): boolean {
  const { name, message } = (error ?? {}) as {
    name?: string;
    message?: string;
  };
  return (
    (name === 'UnknownError' &&
      Boolean(message?.includes(UNREADABLE_INDEXED_DB_VALUE_MESSAGE))) ||
    ((entityName === 'aggregateToken' || entityName === 'localTokens') &&
      name === 'NotReadableError' &&
      Boolean(message?.includes(MISSING_INDEXED_DB_RECORD_FILE_MESSAGE)))
  );
}
