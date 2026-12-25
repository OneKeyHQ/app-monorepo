// Chromium rejects reads with these permanent signatures when a value's
// external blob file is corrupted or missing on disk (e.g. crash mid-write or
// orphaned external blob file); the record then stays unreadable forever.
// Shared by all SimpleDB self-heal opt-ins (perp / localTokens /
// aggregateToken / localHistory). Keep exact error-name + message-fragment
// pairs — generic NotReadableError and UnknownError without these fragments
// cover transient IO where deleting would lose recoverable data
// (OK-59997 / OK-61648).
export const UNREADABLE_INDEXED_DB_VALUE_MESSAGE =
  'Failed to read large IndexedDB value';

export const MISSING_INDEXED_DB_RECORD_FILE_MESSAGE =
  'Data lost due to missing file. Affected record should be considered irrecoverable';

export function isUnreadableStorageValueError(error: unknown): boolean {
  const { name, message } = (error ?? {}) as {
    name?: string;
    message?: string;
  };
  return (
    (name === 'UnknownError' &&
      Boolean(message?.includes(UNREADABLE_INDEXED_DB_VALUE_MESSAGE))) ||
    (name === 'NotReadableError' &&
      Boolean(message?.includes(MISSING_INDEXED_DB_RECORD_FILE_MESSAGE)))
  );
}
