import { useSyncExternalStore } from 'react';

import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

/**
 * The DeFi home's Net Worth as it last showed it, for My portfolio's total:
 * one name, one number (demo 10-29). The two pages read their totals from
 * different requests, which can differ by cents; My portfolio shows the
 * home's figure for the account it was worked out for, and its own sum
 * where the home hasn't shown one.
 */
type IHomeNetWorth = {
  /** The indexed account, or the account where there is none */
  accountKey: string;
  currencyId: string;
  /** Only a complete valuation may replace the portfolio page’s own total. */
  value?: string;
  /** The estimated earnings of a day, as the home states them under it */
  earnings24h?: string;
};

let current: IHomeNetWorth | undefined;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => current;

export function getHomeNetWorthAccountKey({
  accountId,
  indexedAccountId,
  accountMarketsScope,
  desktopReads = false,
}: {
  accountId?: string;
  indexedAccountId?: string;
  accountMarketsScope: string;
  desktopReads?: boolean;
}) {
  const owner =
    accountId && accountUtils.isExternalAccount({ accountId })
      ? accountMarketsScope
      : indexedAccountId || accountId || '';
  // A retained page can change readers on resize before Home publishes again.
  return desktopReads && owner ? JSON.stringify(['desktop', owner]) : owner;
}

export function clearHomeNetWorth(accountKey: string, currencyId: string) {
  if (current?.accountKey === accountKey && current.currencyId === currencyId) {
    current = undefined;
    listeners.forEach((listener) => listener());
  }
}

export function publishHomeNetWorth(next: IHomeNetWorth) {
  if (
    current?.accountKey === next.accountKey &&
    current.currencyId === next.currencyId &&
    current.value === next.value &&
    current.earnings24h === next.earnings24h
  ) {
    return;
  }
  current = next;
  listeners.forEach((listener) => listener());
}

/** The home's figure with what it states under it, for the same account */
export function useHomeNetWorthFigures(accountKey: string, currencyId: string) {
  const entry = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return entry?.accountKey === accountKey && entry.currencyId === currencyId
    ? entry
    : undefined;
}
