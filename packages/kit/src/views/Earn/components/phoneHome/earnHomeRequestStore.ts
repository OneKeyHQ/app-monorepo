import { useSyncExternalStore } from 'react';

import type { IEarnAssetClass } from '@onekeyhq/shared/types/earn/earnAssetSelect';

import type { IEarnDesktopHomeCategoryRequest } from '../desktopHome/useEarnHomeCategoryRequest';

// What the apps' phone home is asked to open: one kind's list (Compare all
// in the Earn panel, P466) or its Loans tab (a link for the borrow side).
// The apps' way back to the home carries no params (popToEarnHome), so a
// request waits here, in the UI runtime, until the home answers it once
let pendingCategory: IEarnDesktopHomeCategoryRequest | undefined;
let pendingLoansAt: number | undefined;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const readCategory = () => pendingCategory;
const readLoansAt = () => pendingLoansAt;

export function requestEarnHomeCategory(category: IEarnAssetClass) {
  pendingCategory = { category, at: Date.now() };
  notify();
}

/** The home answered it: a later mount does not answer it again */
export function clearEarnHomeCategoryRequest(
  request: IEarnDesktopHomeCategoryRequest,
) {
  if (pendingCategory?.at !== request.at) return;
  pendingCategory = undefined;
  notify();
}

export function useEarnHomeCategoryRequestStore():
  | IEarnDesktopHomeCategoryRequest
  | undefined {
  return useSyncExternalStore(subscribe, readCategory, readCategory);
}

export function requestEarnHomeLoansTab() {
  pendingLoansAt = Date.now();
  notify();
}

/** The home opened its Loans tab for it: a later mount does not again */
export function clearEarnHomeLoansTabRequest(at: number) {
  if (pendingLoansAt !== at) return;
  pendingLoansAt = undefined;
  notify();
}

export function useEarnHomeLoansTabRequest(): number | undefined {
  return useSyncExternalStore(subscribe, readLoansAt, readLoansAt);
}

// The requests a home has answered (a link's tab, kind or token), by
// kind and time, for the runtime's life: the home's layout mounts again as a
// window crosses the phone width, and must not answer one twice
type IEarnHomeRequestKind = 'loans' | 'category' | 'open' | 'home';
const answeredRequests = new Set<string>();

export function isEarnHomeRequestAnswered(
  kind: IEarnHomeRequestKind,
  at: number,
) {
  return answeredRequests.has(`${kind}:${at}`);
}

export function answerEarnHomeRequest(kind: IEarnHomeRequestKind, at: number) {
  answeredRequests.add(`${kind}:${at}`);
}
