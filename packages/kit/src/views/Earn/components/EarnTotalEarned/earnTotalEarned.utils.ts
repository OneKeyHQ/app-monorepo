import BigNumber from 'bignumber.js';
import { mapValues, uniq } from 'lodash';

import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type {
  IEarnAccountEarnings,
  IEarnAccountPeriod,
  IEarnCoverage,
  IEarnEarningsPeriod,
  IEarnPositionEarnings,
  IEarnPositionPeriod,
  IEarnSource,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

import { formatEarnEarnings } from '../../utils/earnEarningsFormat';

import type { IEarnEarningsUnit } from '../../utils/earnEarningsFormat';

/** The window's periods, in the order its switch shows them */
export const EARN_EARNINGS_PERIODS: IEarnEarningsPeriod[] = [
  '7d',
  '30d',
  '365d',
  'all',
];

// The order the composition rows are listed in
const EARN_SOURCES: IEarnSource[] = ['yield', 'rewards', 'loanInterest'];

/** One period of a figure and what it is made of: signed decimal strings */
export type IEarnTotalEarnedPeriodFigures = Record<
  'total' | IEarnSource,
  string
>;

/** What a Total earned window shows: an account's in fiat, a position's in its token */
export type IEarnTotalEarnedData = {
  unit: IEarnEarningsUnit;
  /** the sources with earnings over all time */
  sources: IEarnSource[];
  periods: Record<IEarnEarningsPeriod, IEarnTotalEarnedPeriodFigures>;
};

function accountFigures(
  period: IEarnAccountPeriod,
): IEarnTotalEarnedPeriodFigures {
  return {
    total: period.total.fiatValue,
    yield: period.yield.fiatValue,
    rewards: period.rewards.fiatValue,
    loanInterest: period.loanInterest.fiatValue,
  };
}

function positionFigures(
  period: IEarnPositionPeriod,
): IEarnTotalEarnedPeriodFigures {
  return {
    total: period.total.amount,
    yield: period.yield.amount,
    rewards: period.rewards.amount,
    loanInterest: period.loanInterest.amount,
  };
}

/** The account row's window, in the request currency */
export function buildEarnTotalEarnedAccountData(
  account: IEarnAccountEarnings,
  currency: string,
): IEarnTotalEarnedData {
  return {
    unit: { currency },
    sources: account.sources,
    periods: mapValues(account.periods, accountFigures),
  };
}

/** A position's window, in the position's token */
export function buildEarnTotalEarnedPositionData(
  position: IEarnPositionEarnings,
): IEarnTotalEarnedData {
  return {
    unit: { tokenSymbol: position.token.symbol },
    sources: position.sources,
    periods: mapValues(position.periods, positionFigures),
  };
}

/** Whether every period's figure can be written, so the window can open */
export function isEarnTotalEarnedDataUsable(
  data: IEarnTotalEarnedData | undefined,
): data is IEarnTotalEarnedData {
  return Boolean(
    data &&
    EARN_EARNINGS_PERIODS.every((period) =>
      formatEarnEarnings(data.periods[period]?.total, data.unit),
    ),
  );
}

/**
 * Whether an account has a Total earned to count on and open: earnings from
 * any source, or a rate it earns at (a first deposit counts on from zero).
 * One with neither reads a plain "$0.00" with nothing to open (D120).
 */
export function hasEarnTotalEarnedHistory({
  data,
  value,
  ratePerDay,
}: {
  data: IEarnTotalEarnedData;
  value: BigNumber.Value;
  ratePerDay: BigNumber.Value;
}): boolean {
  return (
    data.sources.length > 0 ||
    !new BigNumber(value).isZero() ||
    new BigNumber(ratePerDay).gt(0)
  );
}

/**
 * The composition rows: the sources the figure has, in the window's order,
 * and none for a single source, which the figure already is.
 */
export function getEarnTotalEarnedRowSources(
  sources: IEarnSource[],
): IEarnSource[] {
  const rows = EARN_SOURCES.filter((source) => sources.includes(source));
  return rows.length > 1 ? rows : [];
}

/**
 * The protocols Total earned leaves out (Pendle's fixed rate today), named
 * for the window's footnote, from the coverage the server reports; empty
 * when the account holds none of them.
 */
export function getEarnTotalEarnedExcludedProtocols(
  coverage: IEarnCoverage[],
): string[] {
  return uniq(
    coverage
      .filter((entry) => entry.status === 'excluded')
      .map(
        ({ provider }) =>
          earnUtils.getEarnProviderEnumKey(provider) ?? provider,
      ),
  );
}
