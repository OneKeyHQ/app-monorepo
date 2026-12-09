import { AxiosError, AxiosHeaders } from 'axios';
import { omit } from 'lodash';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';

import {
  EARN_EARNINGS_MIN_INTERVAL_MS,
  getEarnEarningsRetryDelayMs,
  isEarnMsTimestamp,
  isEarnServerErrorPermanent,
  isEarnServerErrorRateLimited,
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
      'an amount with an exponent',
      (raw: ReturnType<typeof response>) => {
        raw.account.periods.all.total.fiatValue = '1e-7';
      },
    ],
    [
      'an amount as a number',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw.account.ratePerDay, { fiatValue: 0.01 });
      },
    ],
    [
      'a lone sign',
      (raw: ReturnType<typeof response>) => {
        raw.positions[0].periods['7d'].total.amount = '-';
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
      'an unknown category',
      (raw: ReturnType<typeof response>) => {
        raw.positions[0].category = 'farming';
      },
    ],
    [
      'an unknown coverage status',
      (raw: ReturnType<typeof response>) => {
        raw.coverage[0].status = 'maybe';
      },
    ],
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
      'an unknown fxMethod',
      (raw: ReturnType<typeof response>) => {
        raw.fxMethod = 'spot';
      },
    ],
    [
      'a complete flag that is not a boolean',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw.account, { complete: 'true' });
      },
    ],
    [
      'a negative token decimals',
      (raw: ReturnType<typeof response>) => {
        raw.positions[0].token.decimals = -1;
      },
    ],
    [
      'no coverage list',
      (raw: ReturnType<typeof response>) => {
        Object.assign(raw, { coverage: {} });
      },
    ],
  ])('rejects the whole response for %s', (_, change) => {
    const raw = response();
    change(raw);
    expect(parseEarnEarningsResponse(raw)).toBeUndefined();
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
    expect(isEarnServerErrorPermanent(info)).toBe(false);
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
    [{ httpStatus: 400 }, true],
    [{ httpStatus: 200, errorCode: 'INVALID_REQUEST' }, true],
    [{ httpStatus: 200, errorCode: 'TOO_MANY_POSITIONS' }, true],
    [{ httpStatus: 500 }, false],
    [{ httpStatus: 403 }, false],
    [{ errorCode: 'INTERNAL_ERROR' }, false],
    [{}, false],
  ])('treats %j as permanent: %s', (info, permanent) => {
    expect(isEarnServerErrorPermanent(info)).toBe(permanent);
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
