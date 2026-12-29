import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNetInfo } from '@onekeyhq/components';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import { isSwapEntryCatalogUsable } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import { useIsMounted } from './useIsMounted';
import { usePromiseResult } from './usePromiseResult';

const fetchSwapEntryNetworks = memoizee(
  async () => {
    const networks = await backgroundApiProxy.serviceSwap.fetchSwapNetworks({
      refreshClientNetworks: true,
      autoHandleError: false,
    });
    if (!networks.length) {
      // An empty result cannot establish that a network is unsupported.
      throw new OneKeyLocalError('Swap network capabilities are unavailable');
    }
    return networks;
  },
  { promise: true, maxAge: 30_000 },
);

async function readCachedSwapEntryNetworks() {
  const cached = await backgroundApiProxy.simpleDb.swapNetworksSort
    .getRawData()
    .catch(() => undefined);
  return isSwapEntryCatalogUsable(cached?.data) ? cached.data : undefined;
}

// Waits before a failed recheck is tried again; the last one repeats.
const REFRESH_RETRY_DELAYS_MS = [15_000, 60_000, 300_000];

export type ISwapEntryNetworks = {
  // Undefined until a cached or fetched catalog is known.
  swapNetworks?: ISwapNetwork[];
  // Resolves undefined when the catalog cannot be fetched. Calls within 30
  // seconds share one request, so an entry the cached catalog rules out can
  // call it to recheck a network Swap may have added since.
  refreshSwapNetworks: () => Promise<ISwapNetwork[] | undefined>;
};

// Swap's per-network capabilities for an entry outside Swap (a Home token row,
// token details): the catalog Swap last cached. With no cache it is fetched,
// unless `fetchWhenMissing` is off and the entry checks on press instead.
export function useSwapEntryNetworks({
  enabled = true,
  fetchWhenMissing = true,
}: {
  enabled?: boolean;
  fetchWhenMissing?: boolean;
} = {}): ISwapEntryNetworks {
  // The catalog learned since mount: a recheck's, or one Swap has just stored.
  const [latestSwapNetworks, setLatestSwapNetworks] =
    useState<ISwapNetwork[]>();
  const [failedRefreshCount, setFailedRefreshCount] = useState(0);
  const isMountedRef = useIsMounted();
  const refreshingRef = useRef<Promise<ISwapNetwork[] | undefined>>(undefined);
  const refreshSwapNetworks = useCallback(() => {
    // Entries asking at once share one attempt, so a failure counts once.
    refreshingRef.current ??= fetchSwapEntryNetworks()
      .catch(() => undefined)
      .then((networks) => {
        refreshingRef.current = undefined;
        if (isMountedRef.current) {
          if (networks) setLatestSwapNetworks(networks);
          setFailedRefreshCount((count) => (networks ? 0 : count + 1));
        }
        return networks;
      });
    return refreshingRef.current;
  }, [isMountedRef]);
  const { result: cachedSwapNetworks } = usePromiseResult(async () => {
    if (!enabled) return undefined;
    const cached = await readCachedSwapEntryNetworks();
    if (cached) return cached;
    return fetchWhenMissing ? refreshSwapNetworks() : undefined;
  }, [enabled, fetchWhenMissing, refreshSwapNetworks]);
  useEffect(() => {
    if (!enabled) return;
    const adoptStoredCatalog = async () => {
      const stored = await readCachedSwapEntryNetworks();
      if (!stored || !isMountedRef.current) return;
      setLatestSwapNetworks(stored);
      setFailedRefreshCount(0);
    };
    appEventBus.on(
      EAppEventBusNames.SwapNetworksCatalogUpdated,
      adoptStoredCatalog,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapNetworksCatalogUpdated,
        adoptStoredCatalog,
      );
    };
  }, [enabled, isMountedRef]);
  const swapNetworks = latestSwapNetworks ?? cachedSwapNetworks;
  // An entry the catalog rules out stays ruled out until a recheck succeeds, so
  // a failed one (offline, timed out) is tried again rather than left as is.
  const shouldRetryRefresh =
    failedRefreshCount > 0 && isSwapEntryCatalogUsable(swapNetworks);
  useEffect(() => {
    if (!shouldRetryRefresh) return;
    const delay =
      REFRESH_RETRY_DELAYS_MS[
        Math.min(failedRefreshCount, REFRESH_RETRY_DELAYS_MS.length) - 1
      ];
    const timer = setTimeout(() => void refreshSwapNetworks(), delay);
    return () => clearTimeout(timer);
  }, [failedRefreshCount, refreshSwapNetworks, shouldRetryRefresh]);
  // Connectivity is watched only while a retry is owed; a connection that
  // comes back does not wait out the delay.
  const { isRawInternetReachable } = useNetInfo(shouldRetryRefresh);
  const wasReachableRef = useRef(isRawInternetReachable);
  useEffect(() => {
    const cameBack =
      wasReachableRef.current === false && Boolean(isRawInternetReachable);
    wasReachableRef.current = isRawInternetReachable;
    if (cameBack && shouldRetryRefresh) void refreshSwapNetworks();
  }, [isRawInternetReachable, refreshSwapNetworks, shouldRetryRefresh]);
  return useMemo(
    () => ({ swapNetworks, refreshSwapNetworks }),
    [refreshSwapNetworks, swapNetworks],
  );
}
