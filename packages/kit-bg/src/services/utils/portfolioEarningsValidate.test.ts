import { AxiosError, AxiosHeaders } from 'axios';
import { omit } from 'lodash';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';

import {
  EARN_EARNINGS_MIN_INTERVAL_MS,
  getEarnEarningsRetryDelayMs,
  isEarnMsTimestamp,
  isEarnServerErrorRateLimited,
  isEarnServerErrorRejected,
  isEarnServerErrorUnserved,
  parseEarnEarningsResponse,
  readEarnServerError,
} from './portfolioEarningsValidate';

const AS_OF = 1_765_000_000_000;

const fiat = (value: string) => ({ fiatValue: value, fiatValueUsd: value });
const figure = (amount: string) => ({ amount, ...fiat(amount) });
const accountPeriod = (value: string) => ({
  total: fiat(value),
  yield: fiat(value),
  rewards: fiat('0'),
  loanInterest: fiat('0'),
});
const positionPeriod = (value: string) => ({
  total: figure(value),
  yield: figure(value),
  rewards: { ...figure('0'), byToken: [] as Record<string, unknown>[] },
  loanInterest: figure('0'),
});
function periods<T>(make: (value: string) => T) {
  return {
    '7d': make('0.1'),
    '30d': make('0.5'),
    '365d': make('3'),
    all: make('3.5'),
  };
}

function position() {
  return {
    networkId: 'evm--1',
    accountAddress: '0xabc',
    provider: 'morpho',
    symbol: 'USDC',
    vault: '0xvault',
    category: 'yield',
    groupIds: ['morpho-usdc'],
    token: { symbol: 'USDC', address: '0xusdc', decimals: 6 },
    status: 'active',
    sources: ['yield'],
    periods: periods(positionPeriod),
  };
}

function otherPosition() {
  return {
    ...position(),
    vault: '0xother',
    groupIds: ['morpho-other'],
  };
}

function response() {
  return {
    methodVersion: 1,
    asOf: AS_OF,
    currency: 'usd',
    fxMethod: 'daily',
    account: {
      periods: periods(accountPeriod),
      sources: ['yield'],
      ratePerDay: fiat('0.01'),
      complete: true,
    },
    positions: [position()],
    coverage: [
      { networkId: 'evm--1', provider: 'morpho', status: 'ok', asOf: AS_OF },
    ],
    errors: [],
  };
}

describe('parseEarnEarningsResponse', () => {
  it('keeps a response that matches the contract', () => {
    expect(parseEarnEarningsResponse(response())).toEqual(response());
  });

  it('rebuilds it from known fields, reading null as absent', () => {
    const raw = {
      ...response(),
      debug: { trace: 'x' },
      account: { ...response().account, since: null },
      positions: [{ ...position(), vault: null, groupIds: null, extra: 1 }],
      coverage: [
        {
          networkId: 'evm--1',
          provider: 'pendle',
          status: 'excluded',
          asOf: 0,
          reason: 'fixedRate',
          errorCode: null,
        },
        {
          networkId: 'evm--1',
          provider: 'morpho',
          status: 'partial',
          asOf: AS_OF,
          since: AS_OF,
          // A reason this client does not know only explains the status
          reason: 'notYetKnown',
        },
      ],
      errors: null,
    };
    const parsed = parseEarnEarningsResponse(raw);
    expect(parsed).not.toHaveProperty('debug');
    expect(parsed?.account).not.toHaveProperty('since');
    expect(parsed?.positions).toEqual([
      omit(position(), ['vault', 'groupIds']),
    ]);
    expect(parsed?.coverage).toEqual([
      {
        networkId: 'evm--1',
        provider: 'pendle',
        status: 'excluded',
        asOf: 0,
        reason: 'fixedRate',
      },
      {
        networkId: 'evm--1',
        provider: 'morpho',
        status: 'partial',
        asOf: AS_OF,
        since: AS_OF,
      },
    ]);
    expect(parsed?.errors).toEqual([]);
  });

  it('keeps a reward token without a price as null', () => {
    const raw = response();
    raw.positions[0].periods.all.rewards.byToken = [
      {
        symbol: 'FXN',
        address: '0xfxn',
        amount: '26.61',
        fiatValue: null,
        fiatValueUsd: null,
      },
    ];
    expect(
      parseEarnEarningsResponse(raw)?.positions?.[0].periods.all.rewards
        .byToken,
    ).toEqual([
      {
        symbol: 'FXN',
        address: '0xfxn',
        amount: '26.61',
        fiatValue: null,
        fiatValueUsd: null,
      },
    ]);
  });

  it.each([
    [
      'an asOf in seconds',
      (raw: ReturnType<typeof response>) => {
        raw.asOf = 1_765_000_000;
      },
    ],
    [
      'no currency',
      (raw: ReturnType<typeof response>) => {
        raw.currency = '';
      },
    ],
    [
      'no methodVersion',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw, { methodVersion: '1' });
      },
    ],
    [
      'no coverage list',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw, { coverage: {} });
      },
    ],
    [
      'a positions field that is not a list',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw, { positions: { 0: position() } });
      },
    ],
  ])('rejects the whole response for %s', (_, change) => {
    const raw = response();
    change(raw);
    expect(parseEarnEarningsResponse(raw)).toBeUndefined();
  });

  it.each([
    [
      'a lone sign',
      (item: ReturnType<typeof position>) => {
        item.periods['7d'].total.amount = '-';
      },
    ],
    [
      'an amount as a number',
      (item: ReturnType<typeof position>) => {
        Object.assign(item.periods.all.yield, { amount: 3.5 });
      },
    ],
    [
      'an amount too large to be finite',
      (item: ReturnType<typeof position>) => {
        item.periods.all.total.fiatValue = '1e999';
      },
    ],
    [
      'a missing period',
      (item: ReturnType<typeof position>) => {
        Object.assign(item, { periods: { ...item.periods, '30d': null } });
      },
    ],
    [
      'an unknown category',
      (item: ReturnType<typeof position>) => {
        item.category = 'farming';
      },
    ],
    [
      'an unknown status',
      (item: ReturnType<typeof position>) => {
        item.status = 'migrating';
      },
    ],
    [
      'a negative token decimals',
      (item: ReturnType<typeof position>) => {
        item.token.decimals = -1;
      },
    ],
  ])('drops only the position with %s', (_, change) => {
    const broken = position();
    change(broken);
    const raw = { ...response(), positions: [broken, otherPosition()] };
    expect(parseEarnEarningsResponse(raw)).toEqual({
      ...response(),
      positions: [otherPosition()],
    });
  });

  it.each([
    [
      'an amount as a number',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw.account.ratePerDay, { fiatValue: 0.01 });
      },
    ],
    [
      'a missing period',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw.account, {
          periods: { ...raw.account.periods, '365d': undefined },
        });
      },
    ],
    [
      'a complete flag that is not a boolean',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw.account, { complete: 'true' });
      },
    ],
  ])('leaves out only an account with %s', (_, change) => {
    const raw = response();
    change(raw);
    expect(parseEarnEarningsResponse(raw)).toEqual(
      omit(response(), ['account']),
    );
  });

  it('drops only a coverage entry with an unknown status or no asOf', () => {
    const raw = response();
    const parsed = parseEarnEarningsResponse({
      ...raw,
      coverage: [
        { networkId: 'evm--1', provider: 'aave', status: 'maybe', asOf: AS_OF },
        { networkId: 'evm--1', provider: 'pendle', status: 'excluded' },
        ...raw.coverage,
      ],
    });
    expect(parsed).toEqual(response());
  });

  it('drops only a malformed groupId, reward token or error entry', () => {
    const reward = {
      symbol: 'FXN',
      address: '0xfxn',
      amount: '26.61',
      fiatValue: '1.2',
      fiatValueUsd: '1.2',
    };
    const error = {
      networkId: 'evm--1',
      provider: 'morpho',
      vault: '0xvault',
      symbol: 'USDC',
      errorCode: 'UPSTREAM_TIMEOUT',
    };
    const item = { ...position(), groupIds: ['morpho-usdc', '', 3] };
    item.periods.all.rewards.byToken = [reward, { symbol: 'X', amount: '1' }];
    const parsed = parseEarnEarningsResponse({
      ...response(),
      positions: [item],
      errors: [error, { ...error, errorCode: 42 }],
    });
    expect(parsed?.positions?.[0].groupIds).toEqual(['morpho-usdc']);
    expect(parsed?.positions?.[0].periods.all.rewards.byToken).toEqual([
      reward,
    ]);
    expect(parsed?.errors).toEqual([error]);
    expect(parsed?.account).toEqual(response().account);
  });

  it('reads decimals in scientific notation as plain decimals', () => {
    const raw = response();
    raw.account.periods.all.total.fiatValue = '1e-8';
    raw.positions[0].periods['7d'].yield.amount = '-1.5E-7';
    raw.positions[0].periods.all.total.fiatValueUsd = '2.5e+3';
    const parsed = parseEarnEarningsResponse(raw);
    expect(parsed?.account?.periods.all.total.fiatValue).toBe('0.00000001');
    expect(parsed?.positions?.[0].periods['7d']?.yield?.amount).toBe(
      '-0.00000015',
    );
    expect(parsed?.positions?.[0].periods.all.total.fiatValueUsd).toBe('2500');
  });

  it('leaves out a source or fxMethod this build does not know', () => {
    const raw = {
      ...response(),
      fxMethod: 'spot',
      positions: [{ ...position(), sources: ['yield', 'points'] }],
    };
    const parsed = parseEarnEarningsResponse(raw);
    expect(parsed).not.toHaveProperty('fxMethod');
    expect(parsed?.positions).toEqual([position()]);
    expect(parseEarnEarningsResponse(omit(response(), ['fxMethod']))).toEqual(
      omit(response(), ['fxMethod']),
    );
  });

  it('needs no display fields such as logoURI or description', () => {
    const withDisplay = {
      ...position(),
      logoURI: 'https://example.com/usdc.png',
      description: 'Morpho USDC',
      token: { ...position().token, logoURI: '' },
    };
    expect(
      parseEarnEarningsResponse({ ...response(), positions: [withDisplay] }),
    ).toEqual(response());
    expect(position()).not.toHaveProperty('logoURI');
    expect(position()).not.toHaveProperty('description');
  });

  it('rejects what is not a response', () => {
    expect(parseEarnEarningsResponse(undefined)).toBeUndefined();
    expect(parseEarnEarningsResponse([response()])).toBeUndefined();
    expect(parseEarnEarningsResponse('{}')).toBeUndefined();
  });
});

describe('getEarnEarningsRetryDelayMs', () => {
  const backfilling = (retryAfterMs?: number) => ({
    networkId: 'evm--1',
    provider: 'morpho',
    status: 'unavailable' as const,
    asOf: AS_OF,
    errorCode: 'BACKFILLING',
    ...(retryAfterMs ? { retryAfterMs } : {}),
  });
  const parsed = (coverage: unknown[]) =>
    parseEarnEarningsResponse({ ...response(), coverage });

  it('asks again after the soonest backfill, never within the minute', () => {
    expect(
      getEarnEarningsRetryDelayMs(
        parsed([backfilling(180_000), backfilling(90_000)]),
      ),
    ).toBe(90_000);
    expect(getEarnEarningsRetryDelayMs(parsed([backfilling(5000)]))).toBe(
      EARN_EARNINGS_MIN_INTERVAL_MS,
    );
    expect(getEarnEarningsRetryDelayMs(parsed([backfilling()]))).toBe(
      EARN_EARNINGS_MIN_INTERVAL_MS,
    );
  });

  it('does not ask again for anything but a backfill', () => {
    expect(getEarnEarningsRetryDelayMs(undefined)).toBeUndefined();
    expect(getEarnEarningsRetryDelayMs(parsed([]))).toBeUndefined();
    expect(
      getEarnEarningsRetryDelayMs(
        parsed([
          {
            ...backfilling(90_000),
            errorCode: 'UPSTREAM_TIMEOUT',
          },
        ]),
      ),
    ).toBeUndefined();
  });
});

describe('reading a failed request', () => {
  const axiosError = (status: number, data: unknown) =>
    new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
      data,
      status,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
    });

  it('reads a server code from a body with a non-zero code', () => {
    const error = new OneKeyServerApiError({
      autoToast: true,
      message: 'rate limited',
      code: 42_900,
      httpStatusCode: 200,
      data: {
        code: 42_900,
        message: 'rate limited',
        data: { errorCode: 'RATE_LIMITED', retryAfterMs: 120_000 },
      },
    });
    const info = readEarnServerError(error);
    expect(info).toEqual({
      httpStatus: 200,
      errorCode: 'RATE_LIMITED',
      retryAfterMs: 120_000,
    });
    expect(isEarnServerErrorRateLimited(info)).toBe(true);
    expect(isEarnServerErrorUnserved(info)).toBe(false);
    expect(isEarnServerErrorRejected(info)).toBe(false);
  });

  it('reads an HTTP failure and a code written as the body code', () => {
    expect(readEarnServerError(axiosError(404, 'Not Found'))).toEqual({
      httpStatus: 404,
    });
    expect(
      readEarnServerError(axiosError(422, { code: 'INVALID_REQUEST' })),
    ).toEqual({ httpStatus: 422, errorCode: 'INVALID_REQUEST' });
    expect(readEarnServerError(new Error('offline'))).toEqual({});
    expect(readEarnServerError('offline')).toEqual({});
  });

  it.each([
    [{ httpStatus: 404 }, true],
    [{ httpStatus: 405 }, true],
    [{ httpStatus: 501 }, true],
    [{ httpStatus: 400 }, false],
    [{ httpStatus: 200, errorCode: 'INVALID_REQUEST' }, false],
    [{ httpStatus: 200, errorCode: 'TOO_MANY_ACCOUNTS' }, false],
    [{ httpStatus: 200, errorCode: 'TOO_MANY_POSITIONS' }, false],
    [{ httpStatus: 500 }, false],
    [{}, false],
  ])('treats %j as an endpoint not served: %s', (info, unserved) => {
    expect(isEarnServerErrorUnserved(info)).toBe(unserved);
  });

  it.each([
    [{ httpStatus: 400 }, true],
    [{ httpStatus: 200, errorCode: 'INVALID_REQUEST' }, true],
    [{ httpStatus: 200, errorCode: 'TOO_MANY_ACCOUNTS' }, true],
    [{ httpStatus: 200, errorCode: 'TOO_MANY_POSITIONS' }, true],
    [{ httpStatus: 404 }, false],
    [{ httpStatus: 500 }, false],
    [{ httpStatus: 403 }, false],
    [{ errorCode: 'INTERNAL_ERROR' }, false],
    [{}, false],
  ])('treats %j as one request turned down: %s', (info, rejected) => {
    expect(isEarnServerErrorRejected(info)).toBe(rejected);
  });

  it('treats HTTP 429 as rate limited', () => {
    expect(isEarnServerErrorRateLimited({ httpStatus: 429 })).toBe(true);
    expect(isEarnServerErrorRateLimited({ httpStatus: 500 })).toBe(false);
  });
});

it('tells a time in ms from one in seconds', () => {
  expect(isEarnMsTimestamp(AS_OF)).toBe(true);
  expect(isEarnMsTimestamp(1_765_000_000)).toBe(false);
  expect(isEarnMsTimestamp(Number.NaN)).toBe(false);
  expect(isEarnMsTimestamp('1765000000000')).toBe(false);
});
