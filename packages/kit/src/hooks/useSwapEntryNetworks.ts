import { useCallback, useMemo, useState } from 'react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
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
  const [refreshedSwapNetworks, setRefreshedSwapNetworks] =
    useState<ISwapNetwork[]>();
  const isMountedRef = useIsMounted();
  const refreshSwapNetworks = useCallback(async () => {
    const networks = await fetchSwapEntryNetworks().catch(() => undefined);
    if (networks && isMountedRef.current) {
      setRefreshedSwapNetworks(networks);
    }
    return networks;
  }, [isMountedRef]);
  const { result: cachedSwapNetworks } = usePromiseResult(async () => {
    if (!enabled) return undefined;
    const cached = await backgroundApiProxy.simpleDb.swapNetworksSort
      .getRawData()
      .catch(() => undefined);
    if (isSwapEntryCatalogUsable(cached?.data)) return cached.data;
    return fetchWhenMissing ? refreshSwapNetworks() : undefined;
  }, [enabled, fetchWhenMissing, refreshSwapNetworks]);
  const swapNetworks = refreshedSwapNetworks ?? cachedSwapNetworks;
  return useMemo(
    () => ({ swapNetworks, refreshSwapNetworks }),
    [refreshSwapNetworks, swapNetworks],
  );
}
