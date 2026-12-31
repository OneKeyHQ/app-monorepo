import {
  MISSING_INDEXED_DB_RECORD_FILE_MESSAGE,
  UNREADABLE_INDEXED_DB_VALUE_MESSAGE,
  isUnreadableStorageValueError,
} from './unreadableStorageValueError';

/*
yarn jest packages/kit-bg/src/dbs/simple/base/unreadableStorageValueError.test.ts
*/

describe('isUnreadableStorageValueError', () => {
  test('matches UnknownError with the exact Chromium blob message', () => {
    const error = new Error(UNREADABLE_INDEXED_DB_VALUE_MESSAGE);
    error.name = 'UnknownError';
    expect(isUnreadableStorageValueError(error, 'aggregateToken')).toBe(true);
  });

  test('matches UnknownError when the message includes the fragment', () => {
    const error = new Error(
      `${UNREADABLE_INDEXED_DB_VALUE_MESSAGE} (disk full)`,
    );
    error.name = 'UnknownError';
    expect(isUnreadableStorageValueError(error, 'aggregateToken')).toBe(true);
  });

  test('matches NotReadableError with the Chromium missing-record-file message', () => {
    const error = new Error(`${MISSING_INDEXED_DB_RECORD_FILE_MESSAGE} `);
    error.name = 'NotReadableError';
    expect(isUnreadableStorageValueError(error, 'aggregateToken')).toBe(true);
    expect(isUnreadableStorageValueError(error, 'localTokens')).toBe(true);
    expect(isUnreadableStorageValueError(error, 'addressBookItems')).toBe(
      false,
    );
  });

  test('rejects NotReadableError without the missing-record-file message', () => {
    const error = new Error(UNREADABLE_INDEXED_DB_VALUE_MESSAGE);
    error.name = 'NotReadableError';
    expect(isUnreadableStorageValueError(error, 'aggregateToken')).toBe(false);

    const transientError = new Error(
      'The requested file could not be read, typically due to permission problems',
    );
    transientError.name = 'NotReadableError';
    expect(
      isUnreadableStorageValueError(transientError, 'aggregateToken'),
    ).toBe(false);
  });

  test('rejects UnknownError without the corrupted-blob fragment', () => {
    const error = new Error('Internal error opening backing store');
    error.name = 'UnknownError';
    expect(isUnreadableStorageValueError(error, 'aggregateToken')).toBe(false);

    const mismatchedError = new Error(MISSING_INDEXED_DB_RECORD_FILE_MESSAGE);
    mismatchedError.name = 'UnknownError';
    expect(
      isUnreadableStorageValueError(mismatchedError, 'aggregateToken'),
    ).toBe(false);
  });
});
