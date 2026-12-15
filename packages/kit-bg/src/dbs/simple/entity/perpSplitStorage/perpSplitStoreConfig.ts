import {
  PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS,
  PERPS_FAVORITES_BAR_MARKET_CACHE_MAX_AGE_MS,
} from '@onekeyhq/shared/src/consts/perpCache';
import type { INamespacedSnapshotCacheConfig } from '@onekeyhq/shared/src/storage/SnapshotCache';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import type { IPerpSplitStoreName } from './perpSplitStorage';

/**
 * Retention sits above the entity's own per-map limits (24 coins per market
 * map, 16 addresses per account map) so the entity, not the namespace,
 * decides what is dropped.
 */
export const PERP_SPLIT_STORE_CONFIGS: Record<
  IPerpSplitStoreName,
  INamespacedSnapshotCacheConfig
> = {
  meta: {
    namespace: 'perps-meta',
    maxAgeMs: timerUtils.getTimeDurationMs({ day: 30 }),
    maxEntries: 8,
    maxRecordBytes: 8 * 1024 * 1024,
  },
  market: {
    namespace: 'perps-market-snapshot',
    // The favorites bar reads the all-dex quotes record up to a month old; each
    // reader still applies its own, shorter freshness limit.
    maxAgeMs: PERPS_FAVORITES_BAR_MARKET_CACHE_MAX_AGE_MS,
    maxEntries: 64,
    maxRecordBytes: 4 * 1024 * 1024,
  },
  account: {
    namespace: 'perps-account-snapshot',
    // The account display cache is read for a full month after its last
    // write. A day of headroom keeps the record past the reader's inclusive
    // boundary and the gap between the record and section timestamps.
    maxAgeMs:
      PERPS_ACCOUNT_DISPLAY_CACHE_MAX_AGE_MS +
      timerUtils.getTimeDurationMs({ day: 1 }),
    maxEntries: 64,
    maxRecordBytes: 2 * 1024 * 1024,
  },
};
