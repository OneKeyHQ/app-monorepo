import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { createNamespacedSnapshotCache } from '@onekeyhq/shared/src/storage/SnapshotCache';
import type { ITransferRecipient } from '@onekeyhq/shared/types/history';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';

export interface ITransferRecipientsCacheEntry {
  accountId: string;
  networkId: string;
  // Requested page size; part of the key so a shorter lookup (e.g. the
  // 10-item interaction check) never overwrites Send's longer list.
  limit: number;
  data: ITransferRecipient[];
  lastUsedDeriveType?: string;
  updatedAt: number;
}

// Keep the cache bounded; the newest entries win.
export const TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES = 30;
const TRANSFER_RECIPIENTS_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const LEGACY_SIMPLE_DB_ENTITY_NAME = 'transferRecipientsCache';

export function buildTransferRecipientsCacheKey({
  accountId,
  networkId,
  limit,
}: {
  accountId: string;
  networkId: string;
  limit: number;
}) {
  return `${accountId}__${networkId}__${limit}`;
}

/**
 * Dedicated per-key snapshot cache for `/transfer-recipient` responses.
 *
 * Why migrated out of `onekey-app-storage-v1` (SimpleDbEntityBase):
 * - Previously stored all accounts' recipient lists in one JSON blob inside the
 *   shared `onekey-app-storage-v1` MMKV file, so updating one account rewrote
 *   all sibling entries and competed with durable user settings/state.
 *
 * Trade-offs:
 * - Dedicated lazy MMKV instance vs SQLite: this cache is small (<= 30 entries),
 *   strictly key-addressed (`accountId__networkId__limit`), and needs no
 *   relational queries or pagination. `createNamespacedSnapshotCache` opens an
 *   isolated MMKV file (`onekey-display-snapshot-transfer-recipients-cache`)
 *   lazily on first use (0 startup cost), writes per key, enforces bounded LRU
 *   + TTL retention, and honors Travel Mode masking.
 * - No read-time legacy migration: entries are purely rebuildable cold-start
 *   UI caches refreshed from `/transfer-recipient`; skipping migration avoids
 *   touching `onekey-app-storage-v1` on the hot path, while `clear()` removes
 *   the legacy key on a best-effort basis.
 * - Stable facade: keeps `SimpleDbEntityTransferRecipientsCache` methods intact
 *   so `ServiceHistory` / `ServiceSetting` require zero contract changes, and
 *   serves as the reference example for shrinking `FROZEN_SIMPLE_DB_ENTITY_NAMES`.
 */
const transferRecipientsSnapshotCache =
  createNamespacedSnapshotCache<ITransferRecipientsCacheEntry>({
    namespace: 'transfer-recipients-cache',
    maxEntries: TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES,
    maxAgeMs: TRANSFER_RECIPIENTS_CACHE_MAX_AGE_MS,
  });

/**
 * Last successful `/transfer-recipient` answer per account + network.
 *
 * The Send address page paints this list at once on a cold start and
 * refreshes from the API in the background, so the "Recent" tab does not sit
 * on a skeleton for the whole server round trip (OK-63452).
 */
export class SimpleDbEntityTransferRecipientsCache {
  async getEntry({
    accountId,
    networkId,
    limit,
  }: {
    accountId: string;
    networkId: string;
    limit: number;
  }): Promise<ITransferRecipientsCacheEntry | undefined> {
    const key = buildTransferRecipientsCacheKey({
      accountId,
      networkId,
      limit,
    });
    return transferRecipientsSnapshotCache.get(key)?.data;
  }

  async setEntry(
    entry: Omit<ITransferRecipientsCacheEntry, 'updatedAt'>,
  ): Promise<void> {
    const key = buildTransferRecipientsCacheKey(entry);
    transferRecipientsSnapshotCache.set(key, {
      ...entry,
      updatedAt: Date.now(),
    });
  }

  async clear(): Promise<void> {
    transferRecipientsSnapshotCache.clear();
    // Best-effort cleanup of any legacy record left in `onekey-app-storage-v1`
    // from builds prior to this migration.
    try {
      await appStorage.removeItem(
        getSimpleDbEntityKey(LEGACY_SIMPLE_DB_ENTITY_NAME),
      );
    } catch {
      // Ignore cleanup failures for already-absent or unavailable legacy store.
    }
  }
}
