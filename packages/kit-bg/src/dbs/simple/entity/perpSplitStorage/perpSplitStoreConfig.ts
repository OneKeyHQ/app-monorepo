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
    maxAgeMs: timerUtils.getTimeDurationMs({ day: 7 }),
    maxEntries: 64,
    maxRecordBytes: 4 * 1024 * 1024,
  },
  account: {
    namespace: 'perps-account-snapshot',
    maxAgeMs: timerUtils.getTimeDurationMs({ day: 30 }),
    maxEntries: 64,
    maxRecordBytes: 2 * 1024 * 1024,
  },
};
