import BigNumber from 'bignumber.js';

import {
  formatBalance,
  formatLocalizedNumberString,
  formatValue,
} from '@onekeyhq/shared/src/utils/numberUtils';

/** A fiat figure carries the currency sign; a position's figure its token. */
export type IEarnEarningsUnit = { currency: string } | { tokenSymbol: string };

export type IEarnEarningsColor = '$textSuccess' | '$text';

export type IEarnEarningsDisplay = {
  /** "+$1.55", "+$0.0053", "-$0.42", "+$0.00", "+0.0214 USDC", "+0 SOL" */
  text: string;
  color: IEarnEarningsColor;
};

export type IEarnSyncingEarningsDisplay = {
  /** "0.00 USDC" until a first figure is counted, then that figure, signed */
  text: string;
  color: IEarnEarningsColor | '$textSubdued';
};

const CENT = new BigNumber('0.01');
const MS_PER_DAY = 86_400_000;
const SECONDS_PER_DAY = 86_400;
// The server keeps fiat values to 12 decimals; a rate whose last digit would
// sit further out barely moves, so such a figure stands still
const MAX_LIVE_PLACES = 12;

function toFiniteNumber(value: BigNumber.Value | null | undefined) {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }
  const num = new BigNumber(value);
  return num.isFinite() ? num : undefined;
}

// The decimal places that end on a sub-cent figure's second significant digit
function getSecondSignificantPlace(significant: BigNumber) {
  return 1 - (significant.e ?? 0);
}

// From a cent up, cents; below one, the first two significant digits
// ("0.0053", "0.0050"), where the old value formatter wrote "< 0.01".
function formatFiatSize(size: BigNumber) {
  if (size.gte(CENT)) {
    return formatValue(size.toFixed()).formattedValue;
  }
  if (size.isZero()) {
    return formatValue('0').formattedValue;
  }
  const significant = size.precision(2, BigNumber.ROUND_HALF_UP);
  if (significant.gte(CENT)) {
    return formatValue(CENT.toFixed()).formattedValue;
  }
  return formatLocalizedNumberString(
    significant.toFixed(getSecondSignificantPlace(significant)),
  );
}

// A token figure keeps the balance precision ("0.04055 U", "0.0000012 ETH"):
// cents would round most of a vault's earnings away.
function formatTokenSize(size: BigNumber) {
  const { formattedValue, meta } = formatBalance(size.toFixed());
  return `${formattedValue}${meta.unit ?? ''}`;
}

// The places a counting figure keeps: cents, or below a cent its first two
// significant digits cut rather than rounded, so the digits after them carry on
// from what is written
function getLiveFigurePlaces(size: BigNumber) {
  if (size.isZero() || size.gte(CENT)) {
    return 2;
  }
  return getSecondSignificantPlace(size.precision(2, BigNumber.ROUND_DOWN));
}

/** Success color only for a gain; zero and losses keep the plain text color. */
export function getEarnEarningsColor(
  value: BigNumber.Value | null | undefined,
): IEarnEarningsColor {
  return toFiniteNumber(value)?.gt(0) ? '$textSuccess' : '$text';
}

/**
 * Earnings as the Earn pages write them, the 24h estimate and Total earned
 * alike: always signed ("+" for zero too), two decimals from a cent up, two
 * significant digits below a cent. Undefined for a value that is not a
 * finite number.
 */
export function formatEarnEarnings(
  value: BigNumber.Value | null | undefined,
  unit: IEarnEarningsUnit,
): IEarnEarningsDisplay | undefined {
  const num = toFiniteNumber(value);
  if (!num) {
    return undefined;
  }
  const sign = num.lt(0) ? '-' : '+';
  const size = num.abs();
  const text =
    'currency' in unit
      ? `${sign}${unit.currency}${formatFiatSize(size)}`
      : `${sign}${formatTokenSize(size)} ${unit.tokenSymbol}`;
  return { text, color: num.gt(0) ? '$textSuccess' : '$text' };
}

/**
 * Total earned before anything is counted, unsigned: "$0.00" for an account
 * with no history (D120, D174), "0.00 USDC" for a position whose earnings
 * are still syncing (D833)
 */
export function formatEarnEarningsZero(unit: IEarnEarningsUnit): string {
  const zero = formatValue('0').formattedValue;
  return 'currency' in unit
    ? `${unit.currency}${zero}`
    : `${zero} ${unit.tokenSymbol}`;
}

/**
 * A position the server is still indexing (status 'syncing'): until its
 * first figure is counted, an unsigned "0.00" in the subdued color (D833,
 * P833), which reads as not counted yet rather than as earning nothing; a
 * last figure already counted stays as formatEarnEarnings writes it.
 * Undefined for a value that is not a finite number.
 */
export function formatEarnSyncingEarnings(
  value: BigNumber.Value | null | undefined,
  unit: IEarnEarningsUnit,
): IEarnSyncingEarningsDisplay | undefined {
  const num = toFiniteNumber(value);
  if (num?.isZero()) {
    return { text: formatEarnEarningsZero(unit), color: '$textSubdued' };
  }
  return formatEarnEarnings(num, unit);
}

export type IEarnLiveEarningsDisplay = IEarnEarningsDisplay & {
  /**
   * The decimals past the figure, down to the one that changes about once a
   * second, drawn dimmed; empty while it stands still
   */
  tail: string;
};

// The decimal place that changes about once a second at this rate per day
function getLivePlaces(ratePerDay: BigNumber) {
  return Math.round(-Math.log10(ratePerDay.div(SECONDS_PER_DAY).toNumber()));
}

/** Whether Total earned counts on between refreshes: from zero up, at a positive rate. */
export function isEarnEarningsTicking(
  value: BigNumber.Value | null | undefined,
  ratePerDay: BigNumber.Value | null | undefined,
) {
  const total = toFiniteNumber(value);
  const rate = toFiniteNumber(ratePerDay);
  if (!total || !rate || total.lt(0) || !rate.gt(0)) {
    return false;
  }
  return getLivePlaces(rate) <= MAX_LIVE_PLACES;
}

/**
 * An account's Total earned as it counts on between refreshes: the server's
 * all-time total plus ratePerDay for the time since asOf. The figure keeps the
 * places formatEarnEarnings gives the server's total, cut rather than rounded,
 * and the tail runs on to the decimal that changes about once a second. A
 * figure that does not count (a rate of 0 or below, a loss) is written as
 * formatEarnEarnings writes it, with no tail.
 */
export function formatEarnLiveEarnings({
  value,
  currency,
  ratePerDay,
  elapsedMs,
}: {
  value: BigNumber.Value | null | undefined;
  currency: string;
  ratePerDay: BigNumber.Value | null | undefined;
  elapsedMs: number;
}): IEarnLiveEarningsDisplay | undefined {
  const total = toFiniteNumber(value);
  if (!total) {
    return undefined;
  }
  const rate = toFiniteNumber(ratePerDay);
  if (!rate || !isEarnEarningsTicking(total, rate)) {
    const display = formatEarnEarnings(total, { currency });
    return display ? { ...display, tail: '' } : undefined;
  }
  // A clock that reads no time (NaN) adds nothing
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const live = total.plus(rate.times(elapsed).div(MS_PER_DAY));
  const figurePlaces = getLiveFigurePlaces(total);
  const livePlaces = Math.max(0, getLivePlaces(rate));
  const figure = live.decimalPlaces(figurePlaces, BigNumber.ROUND_DOWN);
  const figureText =
    figurePlaces === 2
      ? formatValue(figure.toFixed(2)).formattedValue
      : formatLocalizedNumberString(figure.toFixed(figurePlaces));
  const tail =
    livePlaces > figurePlaces
      ? live
          .toFixed(livePlaces, BigNumber.ROUND_DOWN)
          .slice(figurePlaces - livePlaces)
      : '';
  return {
    text: `+${currency}${figureText}`,
    tail,
    color: live.gt(0) ? '$textSuccess' : '$text',
  };
}
