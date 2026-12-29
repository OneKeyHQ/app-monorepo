import { useCallback, useMemo } from 'react';

import { isSameDay, startOfMonth, subDays, subMonths } from 'date-fns';
import { useIntl } from 'react-intl';

import type { IDateRange } from '@onekeyhq/components';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { useHistoryFilterConditions } from './HistoryFilterContext';

// History on networks without the indexer is fetched for this window only.
const LIMITED_HISTORY_MONTHS = 6;

export type IHistoryPeriod = {
  key: string;
  label: string;
  getRange: () => IDateRange;
  isDefault: boolean;
};

export function dayStart(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function dayEnd(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function limitedHistoryStart() {
  return dayStart(subMonths(new Date(), LIMITED_HISTORY_MONTHS));
}

export function formatHistoryFilterDate(time: number) {
  const date = new Date(time);
  return formatDate(date, {
    hideTimeForever: true,
    hideYear: date.getFullYear() === new Date().getFullYear(),
  });
}

// A range drops its years only when both ends fall in this year. One that
// starts in an earlier year names the year at both ends, so its end doesn't
// read as a day of that earlier year (OK-69561).
export function formatHistoryFilterRange(range: IDateRange, separator: string) {
  if (!range.start) return '';
  const end = range.end ?? range.start;
  const thisYear = new Date().getFullYear();
  const hideYear =
    range.start.getFullYear() === thisYear && end.getFullYear() === thisYear;
  const format = (date: Date) =>
    formatDate(date, { hideTimeForever: true, hideYear });
  return `${format(range.start)}${separator}${format(end)}`;
}

function lastDays(from: (now: Date) => Date) {
  return () => {
    const now = new Date();
    return { start: dayStart(from(now)), end: dayEnd(now) };
  };
}

function sameRange(a: IDateRange, b: IDateRange) {
  if (!a.start || !b.start) return !a.start && !b.start;
  return (
    !!a.end && !!b.end && isSameDay(a.start, b.start) && isSameDay(a.end, b.end)
  );
}

export function isHistoryPeriodSelected(
  p: IHistoryPeriod,
  range: IDateRange | undefined,
) {
  if (!range?.start) return p.isDefault;
  return sameRange(p.getRange(), range);
}

// Where the history is complete and how far it reaches decide the list:
// networks without the indexer stop at 6 months (for everyone). All Networks
// loads one capped batch, mixed with each network's locally cached rows, so
// how far back it reaches cannot be told; it never claims "All time".
export function useHistoryScope() {
  const {
    activeAccount: { network },
  } = useActiveAccount({ num: 0 });
  const isAllNetworks = !!network?.isAllNetworks;
  const limited = !!network && !isAllNetworks && network.backendIndex !== true;
  return { isAllNetworks, limited };
}

export function useHistoryPeriods(): IHistoryPeriod[] {
  const intl = useIntl();
  const { isAllNetworks, limited } = useHistoryScope();
  return useMemo(() => {
    const t = (id: ETranslations) => intl.formatMessage({ id });
    const list: Omit<IHistoryPeriod, 'isDefault'>[] = [
      {
        key: 'today',
        label: t(ETranslations.date_today),
        getRange: lastDays((n) => n),
      },
      {
        key: '7d',
        label: t(ETranslations.history_filter_last_7_days__title),
        getRange: lastDays((n) => subDays(n, 6)),
      },
      {
        key: 'month',
        label: t(ETranslations.referral_this_month),
        getRange: lastDays((n) => startOfMonth(n)),
      },
      {
        key: 'lastMonth',
        label: t(ETranslations.history_filter_previous_month__title),
        getRange: () => {
          const start = startOfMonth(subMonths(new Date(), 1));
          const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
          return { start: dayStart(start), end: dayEnd(end) };
        },
      },
      {
        key: '3m',
        label: t(ETranslations.history_filter_last_3_months__title),
        getRange: lastDays((n) => subMonths(n, 3)),
      },
      {
        key: '6m',
        label: t(ETranslations.referral_last_6_months),
        getRange: lastDays((n) => subMonths(n, LIMITED_HISTORY_MONTHS)),
      },
    ];
    if (!limited) {
      list.push(
        {
          key: '1y',
          label: t(ETranslations.referral_last_1_year),
          getRange: lastDays((n) => subMonths(n, 12)),
        },
        {
          key: 'all',
          // "All", like the first item of the type and token menus.
          label: t(
            isAllNetworks
              ? ETranslations.global_all
              : ETranslations.referral_filter_alltime,
          ),
          getRange: () => ({ start: null, end: null }),
        },
      );
    }
    const defaultKey = limited ? '6m' : 'all';
    return list.map((p) => ({ ...p, isDefault: p.key === defaultKey }));
  }, [intl, isAllNetworks, limited]);
}

// What the current period reads as, on the dropdown and in its menu. With
// nothing picked on All Networks, the chip names what it filters, like the
// type and token chips.
export function useHistoryPeriodLabel() {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const range = filter?.conditions.range;
  const periods = useHistoryPeriods();
  const { isAllNetworks } = useHistoryScope();
  if (isAllNetworks && !range?.start) {
    return intl.formatMessage({ id: ETranslations.global_date });
  }
  const picked = periods.find((p) => isHistoryPeriodSelected(p, range));
  if (picked) return picked.label;
  if (!range?.start) return '';
  return formatHistoryFilterRange(range, ' – ');
}

// Picking the default period is the same as no period, so "Clear" stays away.
export function useApplyHistoryPeriod() {
  const filter = useHistoryFilterConditions();
  const periods = useHistoryPeriods();
  const setConditions = filter?.setConditions;
  return useCallback(
    (next: IDateRange) => {
      const defaultPeriod = periods.find((p) => p.isDefault);
      const isDefault =
        !next.start ||
        (!!defaultPeriod && sameRange(defaultPeriod.getRange(), next));
      setConditions?.({ range: isDefault ? undefined : next });
    },
    [periods, setConditions],
  );
}
