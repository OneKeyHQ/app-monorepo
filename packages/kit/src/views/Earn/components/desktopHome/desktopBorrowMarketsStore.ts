import { isEqual } from 'lodash';

import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

type IStatus = 'idle' | 'loading' | 'ready' | 'error';
export type IDesktopBorrowMarketsSnapshot = {
  status: IStatus;
  markets: IBorrowMarketItem[];
  generation: number;
  lastAttemptFailed: boolean;
};

type IFetchMarkets = () => Promise<IBorrowMarketItem[]>;
type IVisibility = {
  getCurrent: () => boolean;
  subscribe: (listener: (visible: boolean) => void) => () => void;
};

export function createDesktopBorrowMarketsStore(
  fetchMarkets: IFetchMarkets,
  pollingInterval: number,
  visibility: IVisibility,
) {
  let snapshot: IDesktopBorrowMarketsSnapshot = {
    status: 'idle',
    markets: [],
    generation: 0,
    lastAttemptFailed: false,
  };
  const initialSnapshot = snapshot;
  const listeners = new Set<() => void>();
  let activeCount = 0;
  let requestId = 0;
  let inFlight: { id: number; promise: Promise<boolean> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSuccessAt: number | undefined;
  let isVisible = false;
  let unsubscribeVisibility: (() => void) | undefined;

  const publish = (next: IDesktopBorrowMarketsSnapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (delay: number) => {
    clearTimer();
    if (activeCount === 0 || !isVisible) return;
    timer = setTimeout(() => {
      timer = undefined;
      void request(false);
    }, delay);
  };
  function request(force: boolean): Promise<boolean> {
    if (inFlight && !force) return inFlight.promise;
    clearTimer();
    requestId += 1;
    const id = requestId;
    const promise = Promise.resolve().then(async () => {
      try {
        const markets = await fetchMarkets();
        if (id !== requestId) return false;
        // A successful poll renews the list's freshness. Only an actual
        // change, recovery, or explicit retry invalidates dependent reads.
        const hasNewGeneration =
          force ||
          lastSuccessAt === undefined ||
          snapshot.lastAttemptFailed ||
          !isEqual(snapshot.markets, markets);
        lastSuccessAt = Date.now();
        publish({
          status: 'ready',
          markets: hasNewGeneration ? markets : snapshot.markets,
          generation: snapshot.generation + Number(hasNewGeneration),
          lastAttemptFailed: false,
        });
        return id === requestId;
      } catch {
        if (id !== requestId) return false;
        publish({ ...snapshot, status: 'error', lastAttemptFailed: true });
        return false;
      } finally {
        if (inFlight?.id === id) {
          inFlight = undefined;
          schedule(pollingInterval);
        }
      }
    });
    inFlight = { id, promise };
    publish({ ...snapshot, status: 'loading' });
    return promise;
  }
  const resume = () => {
    if (!activeCount || inFlight) return;
    // Allow the initial cold load while unfocused/occluded so an active DeFi
    // surface never stalls on permanent skeletons; pause subsequent polls.
    if (!isVisible && snapshot.status !== 'idle') return;
    if (snapshot.status !== 'ready' || lastSuccessAt === undefined) {
      void request(false);
    } else {
      const remaining = pollingInterval - (Date.now() - lastSuccessAt);
      if (remaining <= 0) void request(false);
      else schedule(remaining);
    }
  };
  const activate = () => {
    activeCount += 1;
    if (activeCount === 1) {
      isVisible = visibility.getCurrent();
      unsubscribeVisibility = visibility.subscribe((visible) => {
        isVisible = visible;
        if (visible) resume();
        else clearTimer();
      });
      isVisible = visibility.getCurrent();
      resume();
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      activeCount -= 1;
      if (activeCount === 0) {
        clearTimer();
        unsubscribeVisibility?.();
        unsubscribeVisibility = undefined;
      }
    };
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    activate,
    subscribe,
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    retry: () => request(true),
  };
}
