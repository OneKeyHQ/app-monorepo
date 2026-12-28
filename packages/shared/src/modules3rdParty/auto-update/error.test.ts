import { OneKeyLocalError } from '../../errors';
import {
  makeIpcSafeError,
  unwrapElectronIpcError,
} from '../../errors/utils/electronIpcError';

import {
  EUpdateErrorCode,
  UPDATE_ERROR_WIRE_PREFIX,
  createUpdateError,
  decodeUpdateErrorWire,
  getUpdateError,
  isRetryableUpdateError,
  runUpdateOperation,
  shouldRefreshUpdateUrl,
} from './error';

const wire = (payload: unknown) =>
  `${UPDATE_ERROR_WIRE_PREFIX}${JSON.stringify(payload)}`;

const invokeError = (error: Error) => {
  const safeError = makeIpcSafeError(error, 'DESKTOP_API_CALL failed');
  return unwrapElectronIpcError(
    new Error(
      `Error invoking remote method 'DESKTOP_API_CALL': ${safeError.name}: ${safeError.message}`,
    ),
  );
};

test('accepts a fixed update error and drops unrecognized fields', () => {
  expect(
    decodeUpdateErrorWire(
      wire({
        code: EUpdateErrorCode.httpError,
        step: 'download',
        httpStatus: 429,
        path: '/Users/private/update.zip',
        stack: 'secret',
      }),
      'download',
    ),
  ).toEqual({
    code: EUpdateErrorCode.httpError,
    step: 'download',
    httpStatus: 429,
  });
});

test('accepts the Nitro Android bridge trailing newline without a stack', () => {
  expect(
    decodeUpdateErrorWire(
      `${wire({ code: EUpdateErrorCode.networkError, step: 'download' })}\n`,
      'download',
    ),
  ).toEqual({ code: EUpdateErrorCode.networkError, step: 'download' });
});

test.each([99, 600, 429.5, '429', null, -1])(
  'drops invalid HTTP status %p',
  (httpStatus) => {
    expect(
      decodeUpdateErrorWire(
        wire({
          code: EUpdateErrorCode.httpError,
          step: 'download',
          httpStatus,
        }),
        'download',
      ),
    ).toEqual({ code: EUpdateErrorCode.httpError, step: 'download' });
  },
);

test('drops an HTTP status on a non-HTTP error', () => {
  expect(
    decodeUpdateErrorWire(
      wire({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
        httpStatus: 500,
      }),
      'verifyASC',
    ),
  ).toEqual({ code: EUpdateErrorCode.integrityFailed, step: 'verifyASC' });
});

test('rejects a wire whose step does not match the public operation', () => {
  expect(
    decodeUpdateErrorWire(
      wire({
        code: EUpdateErrorCode.httpError,
        step: 'downloadASC',
        httpStatus: 403,
      }),
      'download',
    ),
  ).toEqual({ code: EUpdateErrorCode.unknown, step: 'download' });
});

test('rebinds a controlled nested DTO to the public operation', () => {
  expect(
    getUpdateError(
      createUpdateError({
        code: EUpdateErrorCode.httpError,
        step: 'downloadASC',
        httpStatus: 403,
      }),
      'download',
    ),
  ).toEqual({
    code: EUpdateErrorCode.httpError,
    step: 'download',
    httpStatus: 403,
  });
});

test.each([
  'ENOENT /Users/private/update.zip',
  `${UPDATE_ERROR_WIRE_PREFIX}{not json}`,
  wire({ code: 'HTTP_429', step: 'download', httpStatus: 429 }),
  wire({ code: EUpdateErrorCode.httpError, step: 'invalid', httpStatus: 429 }),
  wire(['HTTP_ERROR', 'download', 429]),
])('normalizes malformed payload to UNKNOWN', (message) => {
  expect(decodeUpdateErrorWire(message, 'download')).toEqual({
    code: EUpdateErrorCode.unknown,
    step: 'download',
  });
});

test('keeps OneKeyError numeric code and only a safe DTO in data', () => {
  const error = createUpdateError({
    code: EUpdateErrorCode.packageMissing,
    step: 'verifyPackage',
  });
  expect(typeof error.code).toBe('number');
  expect(error.data).toEqual({
    updateError: {
      code: EUpdateErrorCode.packageMissing,
      step: 'verifyPackage',
    },
  });
  expect(getUpdateError(error, 'verifyPackage')).toEqual({
    code: EUpdateErrorCode.packageMissing,
    step: 'verifyPackage',
  });
});

test.each([
  {
    code: EUpdateErrorCode.httpError,
    step: 'download' as const,
    httpStatus: 401,
  },
  {
    code: EUpdateErrorCode.httpError,
    step: 'download' as const,
    httpStatus: 429,
  },
  { code: EUpdateErrorCode.integrityFailed, step: 'verifyASC' as const },
  { code: EUpdateErrorCode.cancelled, step: 'download' as const },
])('preserves $code through Electron invoke error serialization', (dto) => {
  const mainError = createUpdateError(dto);
  expect(mainError.name).toBe('OneKeyLocalError');
  const rendererError = invokeError(mainError);
  expect(getUpdateError(rendererError, dto.step)).toEqual(dto);
});

test('rebinds a controlled inner step before Electron invoke serialization', () => {
  const mainError = createUpdateError(
    getUpdateError(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      }),
      'install',
    ),
  );
  const rendererError = invokeError(mainError);
  expect(getUpdateError(rendererError, 'install')).toEqual({
    code: EUpdateErrorCode.packageMissing,
    step: 'install',
  });
  expect(getUpdateError(rendererError, 'verifyPackage')).toEqual({
    code: EUpdateErrorCode.unknown,
    step: 'verifyPackage',
  });
});

test('does not decode arbitrary Electron invoke error text', () => {
  expect(
    makeIpcSafeError(
      new OneKeyLocalError('ordinary'),
      'DESKTOP_API_CALL failed',
    ).name,
  ).toBe('OneKeyLocalError');
  const error = unwrapElectronIpcError(
    new Error(
      "Error invoking remote method 'DESKTOP_API_CALL': OneKeyLocalError: /Users/private/update.zip",
    ),
  );
  expect(getUpdateError(error, 'download')).toEqual({
    code: EUpdateErrorCode.unknown,
    step: 'download',
  });
});

test('does not read a hostile error getter into the update boundary', () => {
  const error = Object.defineProperty({}, 'message', {
    get: () => {
      throw new OneKeyLocalError('sensitive path');
    },
  });
  expect(getUpdateError(error, 'download')).toEqual({
    code: EUpdateErrorCode.unknown,
    step: 'download',
  });
});

test('does not propagate a raw operation failure across the shared boundary', async () => {
  const raw = new Error('open /Users/private/update.zip?token=secret');
  const rejected = await runUpdateOperation('download', async () => {
    throw raw;
  }).catch((error: unknown) => error);
  expect(getUpdateError(rejected, 'download')).toEqual({
    code: EUpdateErrorCode.unknown,
    step: 'download',
  });
  expect((rejected as Error).message).not.toContain('/Users/private');
  expect((rejected as Error).message).not.toContain('secret');
});

describe('update transport classification', () => {
  test.each([
    [undefined, false, false],
    [99, false, false],
    [500.5, false, false],
    [600, false, false],
    [200, false, false],
    [400, false, false],
    [404, false, false],
    [401, false, true],
    [403, false, true],
    [408, true, false],
    [416, true, false],
    [429, true, false],
    [500, true, false],
    [501, false, false],
    [502, true, false],
    [503, true, false],
    [505, false, false],
    [599, true, false],
  ] as const)('HTTP %s', (httpStatus, retry, renew) => {
    const error = {
      code: EUpdateErrorCode.httpError,
      step: 'download' as const,
      httpStatus,
    };
    expect(isRetryableUpdateError(error)).toBe(retry);
    expect(shouldRefreshUpdateUrl(error)).toBe(renew);
  });

  test.each([EUpdateErrorCode.networkError, EUpdateErrorCode.timeout])(
    '%s never renews the URL',
    (code) => {
      const error = { code, step: 'download' as const, httpStatus: 403 };
      expect(isRetryableUpdateError(error)).toBe(true);
      expect(shouldRefreshUpdateUrl(error)).toBe(false);
    },
  );
});
