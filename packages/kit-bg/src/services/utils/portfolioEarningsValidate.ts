import BigNumber from 'bignumber.js';

import type {
  IEarnAccountEarnings,
  IEarnAccountPeriod,
  IEarnCoverage,
  IEarnCoverageStatus,
  IEarnEarningsCategory,
  IEarnEarningsError,
  IEarnEarningsPeriod,
  IEarnEarningsResponse,
  IEarnFiat,
  IEarnPositionEarnings,
  IEarnPositionEarningsStatus,
  IEarnPositionPeriod,
  IEarnRewardToken,
  IEarnSource,
  IEarnTokenFigure,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

/**
 * POST /earn/v1/portfolio/earnings (BACKEND-REQUIREMENTS §3): the response
 * parser, the request limits and timing, and the reading of its errors
 * (§3.7), which the other endpoints behind EARN_CLIENT_FEATURES share.
 */

/** §3.6: at least this long between two requests for one scope */
export const EARN_EARNINGS_MIN_INTERVAL_MS = 60_000;
/** §3.2: more is TOO_MANY_ACCOUNTS */
export const EARN_EARNINGS_MAX_ACCOUNTS = 32;
/** §3.2: more is TOO_MANY_POSITIONS */
export const EARN_EARNINGS_MAX_POSITIONS = 20;

// Sep 2001 in ms; a timestamp in seconds is far below it
const MIN_MS_TIMESTAMP = 1e12;
// A signed decimal (§3.2), in scientific notation too ("1e-8"); no lone sign
const DECIMAL = /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i;

const SOURCES: IEarnSource[] = ['yield', 'rewards', 'loanInterest'];
const CATEGORIES: IEarnEarningsCategory[] = [
  'yield',
  'staked',
  'lending',
  'borrow',
];
const POSITION_STATUSES: IEarnPositionEarningsStatus[] = [
  'active',
  'pendingActivation',
  'syncing',
  'closed',
];
const COVERAGE_STATUSES: IEarnCoverageStatus[] = [
  'ok',
  'stale',
  'partial',
  'unavailable',
  'unsupported',
  'excluded',
];
const COVERAGE_REASONS: Array<NonNullable<IEarnCoverage['reason']>> = [
  'fixedRate',
  'missingHistory',
  'unpriced',
];
const FX_METHODS: Array<NonNullable<IEarnEarningsResponse['fxMethod']>> = [
  'daily',
  'asOf',
];

// §3.7's codes for a request turned down as it was sent
const REJECTED_REQUEST_CODES = new Set([
  'INVALID_REQUEST',
  'TOO_MANY_ACCOUNTS',
  'TOO_MANY_POSITIONS',
]);
// Statuses that say this backend does not serve the endpoint at all
const UNSERVED_HTTP_STATUSES = new Set([404, 405, 501]);

/**
 * A time in ms: one in seconds would, as the Total earned figure's asOf, make
 * it tick on for decades
 */
export function isEarnMsTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_MS_TIMESTAMP
  );
}

type IRecord = Record<string, unknown>;
// undefined: the value does not parse
type IParse<T> = (value: unknown) => T | undefined;

function isRecord(value: unknown): value is IRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbsent(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

const parseText: IParse<string> = (value) =>
  typeof value === 'string' ? value : undefined;

const parseId: IParse<string> = (value) =>
  typeof value === 'string' && value ? value : undefined;

// Finite as a number too ("1e999" is not). One written with an exponent is
// handed on as the plain decimal it stands for
const parseDecimal: IParse<string> = (value) => {
  if (
    typeof value !== 'string' ||
    !DECIMAL.test(value) ||
    !Number.isFinite(Number(value))
  ) {
    return undefined;
  }
  return /e/i.test(value) ? new BigNumber(value).toFixed() : value;
};

const parseTime: IParse<number> = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;

const parseCount: IParse<number> = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;

function parseOneOf<T extends string>(values: T[]): IParse<T> {
  return (value) => values.find((item) => item === value);
}

// An item that does not parse is left out alone; only a value that is not a
// list fails
function parseList<T>(parseItem: IParse<T>): IParse<T[]> {
  return (value) => {
    if (!Array.isArray(value)) {
      return undefined;
    }
    const items: T[] = [];
    for (const item of value) {
      const parsed = parseItem(item);
      if (parsed !== undefined) {
        items.push(parsed);
      }
    }
    return items;
  };
}

// A list a server may write as null when empty
function parseListOrEmpty<T>(parseItem: IParse<T>): IParse<T[]> {
  return (value) => (isAbsent(value) ? [] : parseList(parseItem)(value));
}

// An optional field: absent (undefined or null) is fine, present must parse
function parseOptional<T>(
  value: unknown,
  parse: IParse<T>,
): { ok: boolean; value?: T } {
  if (isAbsent(value)) {
    return { ok: true };
  }
  const parsed = parse(value);
  return parsed === undefined ? { ok: false } : { ok: true, value: parsed };
}

function parsePeriods<T>(
  parsePeriod: IParse<T>,
): IParse<Record<IEarnEarningsPeriod, T>> {
  return (value) => {
    if (!isRecord(value)) {
      return undefined;
    }
    const week = parsePeriod(value['7d']);
    const month = parsePeriod(value['30d']);
    const year = parsePeriod(value['365d']);
    const all = parsePeriod(value.all);
    if (
      week === undefined ||
      month === undefined ||
      year === undefined ||
      all === undefined
    ) {
      return undefined;
    }
    return { '7d': week, '30d': month, '365d': year, all };
  };
}

const parseSources = parseListOrEmpty(parseOneOf(SOURCES));

const parseFiat: IParse<IEarnFiat> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const fiatValue = parseDecimal(value.fiatValue);
  const fiatValueUsd = parseDecimal(value.fiatValueUsd);
  return fiatValue !== undefined && fiatValueUsd !== undefined
    ? { fiatValue, fiatValueUsd }
    : undefined;
};

const parseTokenFigure: IParse<IEarnTokenFigure> = (value) => {
  const fiat = parseFiat(value);
  const amount = isRecord(value) ? parseDecimal(value.amount) : undefined;
  return fiat && amount !== undefined ? { ...fiat, amount } : undefined;
};

// null: not priced yet (§3.5)
const parsePrice: IParse<string | null> = (value) =>
  isAbsent(value) ? null : parseDecimal(value);

const parseRewardToken: IParse<IEarnRewardToken> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const symbol = parseText(value.symbol);
  const address = parseText(value.address);
  const amount = parseDecimal(value.amount);
  const fiatValue = parsePrice(value.fiatValue);
  const fiatValueUsd = parsePrice(value.fiatValueUsd);
  if (
    symbol === undefined ||
    address === undefined ||
    amount === undefined ||
    fiatValue === undefined ||
    fiatValueUsd === undefined
  ) {
    return undefined;
  }
  return { symbol, address, amount, fiatValue, fiatValueUsd };
};

const parseAccountPeriod: IParse<IEarnAccountPeriod> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const total = parseFiat(value.total);
  const yieldFigure = parseFiat(value.yield);
  const rewards = parseFiat(value.rewards);
  const loanInterest = parseFiat(value.loanInterest);
  return total && yieldFigure && rewards && loanInterest
    ? { total, yield: yieldFigure, rewards, loanInterest }
    : undefined;
};

const parsePositionPeriod: IParse<IEarnPositionPeriod> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const total = parseTokenFigure(value.total);
  const yieldFigure = parseTokenFigure(value.yield);
  const rewards = parseTokenFigure(value.rewards);
  const byToken = isRecord(value.rewards)
    ? parseListOrEmpty(parseRewardToken)(value.rewards.byToken)
    : undefined;
  const loanInterest = parseTokenFigure(value.loanInterest);
  return total && yieldFigure && rewards && byToken && loanInterest
    ? {
        total,
        yield: yieldFigure,
        rewards: { ...rewards, byToken },
        loanInterest,
      }
    : undefined;
};

const parseAccount: IParse<IEarnAccountEarnings> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const periods = parsePeriods(parseAccountPeriod)(value.periods);
  const sources = parseSources(value.sources);
  const ratePerDay = parseFiat(value.ratePerDay);
  const since = parseOptional(value.since, parseTime);
  if (
    !periods ||
    !sources ||
    !ratePerDay ||
    typeof value.complete !== 'boolean' ||
    !since.ok
  ) {
    return undefined;
  }
  return {
    periods,
    sources,
    ratePerDay,
    complete: value.complete,
    ...(since.value !== undefined ? { since: since.value } : {}),
  };
};

const parsePositionToken: IParse<IEarnPositionEarnings['token']> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const symbol = parseText(value.symbol);
  const address = parseText(value.address);
  const decimals = parseCount(value.decimals);
  return symbol !== undefined && address !== undefined && decimals !== undefined
    ? { symbol, address, decimals }
    : undefined;
};

const parsePosition: IParse<IEarnPositionEarnings> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const networkId = parseId(value.networkId);
  const accountAddress = parseId(value.accountAddress);
  const provider = parseId(value.provider);
  const symbol = parseText(value.symbol);
  const vault = parseOptional(value.vault, parseText);
  const reserveAddress = parseOptional(value.reserveAddress, parseText);
  const category = parseOneOf(CATEGORIES)(value.category);
  const groupIds = parseOptional(value.groupIds, parseList(parseId));
  const token = parsePositionToken(value.token);
  const status = parseOneOf(POSITION_STATUSES)(value.status);
  const sources = parseSources(value.sources);
  const periods = parsePeriods(parsePositionPeriod)(value.periods);
  if (
    networkId === undefined ||
    accountAddress === undefined ||
    provider === undefined ||
    symbol === undefined ||
    !vault.ok ||
    !reserveAddress.ok ||
    !category ||
    !groupIds.ok ||
    !token ||
    !status ||
    !sources ||
    !periods
  ) {
    return undefined;
  }
  return {
    networkId,
    accountAddress,
    provider,
    symbol,
    ...(vault.value ? { vault: vault.value } : {}),
    ...(reserveAddress.value ? { reserveAddress: reserveAddress.value } : {}),
    category,
    ...(groupIds.value ? { groupIds: groupIds.value } : {}),
    token,
    status,
    sources,
    periods,
  };
};

const parseCoverage: IParse<IEarnCoverage> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const networkId = parseId(value.networkId);
  const provider = parseId(value.provider);
  const status = parseOneOf(COVERAGE_STATUSES)(value.status);
  const asOf = parseTime(value.asOf);
  const positionCount = parseOptional(value.positionCount, parseCount);
  const since = parseOptional(value.since, parseTime);
  const errorCode = parseOptional(value.errorCode, parseText);
  const retryAfterMs = parseOptional(value.retryAfterMs, parseTime);
  // Only explains the status, so a reason this client does not know is left out
  const reason = parseOneOf(COVERAGE_REASONS)(value.reason);
  if (
    networkId === undefined ||
    provider === undefined ||
    !status ||
    asOf === undefined ||
    !positionCount.ok ||
    !since.ok ||
    !errorCode.ok ||
    !retryAfterMs.ok
  ) {
    return undefined;
  }
  return {
    networkId,
    provider,
    status,
    asOf,
    ...(positionCount.value !== undefined
      ? { positionCount: positionCount.value }
      : {}),
    ...(since.value !== undefined ? { since: since.value } : {}),
    ...(reason ? { reason } : {}),
    ...(errorCode.value ? { errorCode: errorCode.value } : {}),
    ...(retryAfterMs.value !== undefined
      ? { retryAfterMs: retryAfterMs.value }
      : {}),
  };
};

const parseEarningsError: IParse<IEarnEarningsError> = (value) => {
  if (!isRecord(value)) {
    return undefined;
  }
  const networkId = parseText(value.networkId);
  const provider = parseText(value.provider);
  const vault = parseText(value.vault);
  const symbol = parseText(value.symbol);
  const errorCode = parseText(value.errorCode);
  return networkId !== undefined &&
    provider !== undefined &&
    vault !== undefined &&
    symbol !== undefined &&
    errorCode !== undefined
    ? { networkId, provider, vault, symbol, errorCode }
    : undefined;
};

/**
 * The response as §3.3 types it, rebuilt from known fields only; undefined
 * only for an unusable top level (not an object, no methodVersion, ms asOf or
 * currency, a list field that is not a list), which keeps the screens on the
 * 24h estimate. A part that does not parse is left out alone (a position, a
 * coverage or error entry, a reward token, a groupId, the account), and so is
 * one that needs a value this build does not know: a position's category or
 * status, a coverage status. An unknown source, coverage reason or fxMethod
 * is only left out. An optional field (or an empty list) the server writes as
 * null counts as absent.
 */
export function parseEarnEarningsResponse(
  raw: unknown,
): IEarnEarningsResponse | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const { methodVersion, asOf } = raw;
  const currency = parseId(raw.currency);
  const fxMethod = parseOneOf(FX_METHODS)(raw.fxMethod);
  const account = parseAccount(raw.account);
  const positions = parseOptional(raw.positions, parseList(parsePosition));
  const coverage = parseListOrEmpty(parseCoverage)(raw.coverage);
  const errors = parseListOrEmpty(parseEarningsError)(raw.errors);
  if (
    typeof methodVersion !== 'number' ||
    !Number.isFinite(methodVersion) ||
    !isEarnMsTimestamp(asOf) ||
    currency === undefined ||
    !positions.ok ||
    !coverage ||
    !errors
  ) {
    return undefined;
  }
  return {
    methodVersion,
    asOf,
    currency,
    ...(fxMethod ? { fxMethod } : {}),
    ...(account ? { account } : {}),
    ...(positions.value ? { positions: positions.value } : {}),
    coverage,
    errors,
  };
}

/**
 * When to ask again while some history is still being filled in
 * (BACKFILLING): the soonest retryAfterMs, never under the minute (§3.6);
 * undefined when nothing is backfilling.
 */
export function getEarnEarningsRetryDelayMs(
  response: IEarnEarningsResponse | undefined,
): number | undefined {
  const delays = (response?.coverage ?? [])
    .filter(
      (entry) =>
        entry.status === 'unavailable' && entry.errorCode === 'BACKFILLING',
    )
    .map((entry) => entry.retryAfterMs ?? EARN_EARNINGS_MIN_INTERVAL_MS);
  return delays.length
    ? Math.max(Math.min(...delays), EARN_EARNINGS_MIN_INTERVAL_MS)
    : undefined;
}

export type IEarnServerErrorInfo = {
  httpStatus?: number;
  /** §3.7's code, e.g. 'RATE_LIMITED' */
  errorCode?: string;
  retryAfterMs?: number;
};

/**
 * What a failed Earn request says, from the shapes the axios interceptor
 * leaves: OneKeyServerApiError keeps the body in `data` (a code other than 0
 * on HTTP 200), an AxiosError in `response.data`; either may nest the
 * details one level down in the body's own `data`.
 */
export function readEarnServerError(error: unknown): IEarnServerErrorInfo {
  if (!isRecord(error)) {
    return {};
  }
  const response = isRecord(error.response) ? error.response : undefined;
  const httpStatus = [error.httpStatusCode, response?.status].find(
    (status): status is number =>
      typeof status === 'number' && Number.isInteger(status) && status > 0,
  );
  const bodies = [error.data, response?.data].filter(isRecord);
  const fields = bodies.flatMap((body) =>
    isRecord(body.data) ? [body, body.data] : [body],
  );
  const errorCode = fields
    .map((field) => field.errorCode ?? field.code)
    .find((code): code is string => typeof code === 'string' && code !== '');
  const retryAfterMs = fields
    .map((field) => field.retryAfterMs)
    .find(
      (delay): delay is number =>
        typeof delay === 'number' && Number.isFinite(delay) && delay > 0,
    );
  return {
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(errorCode !== undefined ? { errorCode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  };
}

/**
 * This backend does not serve the endpoint (404 and its kin): every request
 * to it gets the same answer, so the feature behind it can stay off.
 */
export function isEarnServerErrorUnserved(info: IEarnServerErrorInfo) {
  return (
    info.httpStatus !== undefined && UNSERVED_HTTP_STATUSES.has(info.httpStatus)
  );
}

/**
 * The server turned down this one request as it was sent (HTTP 400, or
 * §3.7's INVALID_REQUEST, TOO_MANY_ACCOUNTS, TOO_MANY_POSITIONS): it says
 * nothing about the next one.
 */
export function isEarnServerErrorRejected(info: IEarnServerErrorInfo) {
  return (
    info.httpStatus === 400 ||
    (info.errorCode !== undefined && REJECTED_REQUEST_CODES.has(info.errorCode))
  );
}

export function isEarnServerErrorRateLimited(info: IEarnServerErrorInfo) {
  return info.errorCode === 'RATE_LIMITED' || info.httpStatus === 429;
}
