import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IPerpsAllDexsAssetCtxsSnapshotCacheEntry } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityPerp';
import { PERPS_FAVORITES_BAR_MARKET_CACHE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { shareAsyncRead } from '@onekeyhq/shared/src/utils/cacheUtils';
import type { ISharedAsyncRead } from '@onekeyhq/shared/src/utils/cacheUtils';
import { swrCacheUtils } from '@onekeyhq/shared/src/utils/swrCacheUtils';

const snapshotReads = new Map<
  string,
  ISharedAsyncRead<IPerpsAllDexsAssetCtxsSnapshotCacheEntry | undefined>
>();

export function readPerpsMarketSnapshot() {
  return shareAsyncRead(snapshotReads, 'allDexs', () =>
    backgroundApiProxy.simpleDb.perp.getAllDexsAssetCtxsSnapshotCache({
      maxAgeMs: PERPS_FAVORITES_BAR_MARKET_CACHE_MAX_AGE_MS,
    }),
  );
}

export async function loadPerpsCachedData<T>(
  swrKey: string | undefined,
  load: () => Promise<T>,
): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const cached = swrKey ? swrCacheUtils.get<T>(swrKey) : undefined;
    if (cached !== undefined) return cached;
    throw error;
  }
}
