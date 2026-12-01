/*
yarn jest packages/shared/src/logger/scopes/reward/subsidyLogError.test.ts

OK-67058: the subsidy center silences its failures in the UI and logs them
instead. A logged failure may keep its class, code and redacted message, and
nothing else: request errors carry the OneKey ID token in their config.
*/
import { buildSubsidyLogError } from './subsidyLogError';

describe('buildSubsidyLogError', () => {
  it('keeps the class, the code and the message of an error', () => {
    const error = Object.assign(new Error('Too many requests'), {
      className: 'OneKeyServerApiError',
      code: 90_005,
    });
    expect(buildSubsidyLogError(error)).toEqual({
      errorName: 'OneKeyServerApiError',
      errorCode: 90_005,
      errorMessage: 'Too many requests',
    });
  });

  it('never carries the request config or its token header', () => {
    const token = 'onekey-id-session-token';
    const error = Object.assign(new Error('timeout of 30000ms exceeded'), {
      name: 'AxiosError',
      code: 'ECONNABORTED',
      config: { headers: { 'X-Onekey-Request-Token': token } },
      request: { headers: { 'X-Onekey-Request-Token': token } },
      response: { data: { token } },
    });
    const logged = buildSubsidyLogError(error);
    expect(Object.keys(logged).toSorted()).toEqual([
      'errorCode',
      'errorMessage',
      'errorName',
    ]);
    expect(JSON.stringify(logged)).not.toContain(token);
  });

  it('removes address- and account-shaped values from the message', () => {
    const logged = buildSubsidyLogError(
      new Error(
        'claim failed for TJRabPrwbZy45sbavfcjinPJC18kjpRTv8 (hd-1--m/44/195/0/0/0)',
      ),
    );
    expect(logged.errorMessage).not.toContain(
      'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8',
    );
    expect(logged.errorMessage).not.toContain('hd-1--m');
  });

  it('drops the message when it may quote user input back', () => {
    const logged = buildSubsidyLogError(
      Object.assign(new Error('coupon SECRET-CODE-1 does not exist'), {
        code: 131,
      }),
      { omitMessage: true },
    );
    expect(logged).toEqual({
      errorName: 'Error',
      errorCode: 131,
      errorMessage: undefined,
    });
  });

  it('logs nothing for no error and survives a non-error value', () => {
    expect(buildSubsidyLogError(undefined)).toEqual({});
    expect(buildSubsidyLogError('boom')).toEqual({
      errorName: undefined,
      errorCode: undefined,
      errorMessage: undefined,
    });
  });
});
