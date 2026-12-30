import { useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import type { ILoanRouteItem } from '../LoanRouterParts';

// What the Loans panel's Markets page (P432) lists, as the panel's form has
// it. The form publishes it while it is mounted, so the page pushed over it
// follows the markets, their figures and the pick as the amounts change
export type ILoanMarketsSheet = {
  items: ILoanRouteItem[];
  selectedKey?: string;
  // The markets are still on their way: the cards' shapes
  isLoading: boolean;
  comingCount?: number;
  // Every market's figures are in: until then nothing is picked
  isSettled: boolean;
  currency: string;
  emptyText: string;
  // Markets whose reserves didn't load, each a card that names it
  failedMarkets?: IBorrowMarketItem[];
  onRetryFailed?: () => Promise<void>;
  // What else failed to load, with its Retry, over the cards (GLOBAL-08)
  notices?: ReactNode;
  // The network both picks are on, over the cards (P450)
  networkField?: ReactNode;
  // "Show N more" / "Show less" when a leading market folds the pair's list
  moreToggle?: ReactNode;
  // A press runs: nothing is picked until it ends
  disabled: boolean;
  onSelect: (key: string) => void;
};

const sheets = new Map<string, ILoanMarketsSheet>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function publishLoanMarketsSheet(
  sheetId: string,
  sheet: ILoanMarketsSheet,
) {
  sheets.set(sheetId, sheet);
  notify();
}

export function clearLoanMarketsSheet(sheetId: string) {
  if (sheets.delete(sheetId)) notify();
}

export function readLoanMarketsSheet(sheetId: string) {
  return sheets.get(sheetId);
}

export function useLoanMarketsSheet(
  sheetId: string,
): ILoanMarketsSheet | undefined {
  const read = useCallback(() => sheets.get(sheetId), [sheetId]);
  return useSyncExternalStore(subscribe, read, read);
}
