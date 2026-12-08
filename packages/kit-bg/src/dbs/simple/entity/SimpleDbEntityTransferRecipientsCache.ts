import { Mutex } from 'async-mutex';

import { storageHub } from '@onekeyhq/shared/src/storage/appStorage';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { ITransferRecipient } from '@onekeyhq/shared/types/history';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';
import { createMapStore } from '../mapStore/createMapStore';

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

function getLegacySimpleDbStorage() {
  return storageHub.$webStorageSimpleDB || storageHub.appStorage;
}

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
 * Dedicated per-key map store for `/transfer-recipient` responses.
 *
 * Why migrated out of `onekey-app-storage-v1` (SimpleDbEntityBase):
 * - Previously stored all accounts' recipient lists in one JSON blob inside the
 *   shared `onekey-app-storage-v1` MMKV file, so updating one account rewrote
 *   all sibling entries and competed with durable user settings/state.
 *
 * Trade-offs:
 * - Background-owned `createMapStore` vs UI-owned `SnapshotCache` vs SQLite:
 *   - `SnapshotCache` is owned by the UI runtime (its web/extension backend is
 *     primed by UI entry points, not the extension background worker, and its
 *     key charset rejects apostrophes present in HD derivation account IDs).
 *   - `createMapStore` is background-owned (`kit-bg`): on native it opens a
 *     dedicated lazy MMKV instance (`onekey-map-transfer-recipients-cache`) on
 *     first use (0 startup cost), accepts arbitrary string keys (including HD
 *     derivation paths), writes per key, and honors Travel Mode masking; on
 *     Desktop/Web/Extension it reads/writes directly through `IndexedDBPromised`
 *     so Extension MV3 Service Worker restarts retain cached entries.
 * - No read-time legacy migration: entries are purely rebuildable cold-start
 *   UI caches refreshed from `/transfer-recipient`; skipping migration avoids
 *   touching legacy SimpleDB on the hot path, while `clear()` removes the
 *   legacy key from `$webStorageSimpleDB || appStorage` on a best-effort basis.
 */
const transferRecipientsMapStore =
  createMapStore<ITransferRecipientsCacheEntry>({
    namespace: 'transfer-recipients-cache',
  });

/**
 * Last successful `/transfer-recipient` answer per account + network.
 *
 * The Send address page paints this list at once on a cold start and
 * refreshes from the API in the background, so the "Recent" tab does not sit
 * on a skeleton for the whole server round trip (OK-63452).
 */
export class SimpleDbEntityTransferRecipientsCache {
  private readonly mutex = new Mutex();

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
    const entry = await transferRecipientsMapStore.get(key);
    if (!entry) {
      return undefined;
    }
    if (Date.now() - entry.updatedAt > TRANSFER_RECIPIENTS_CACHE_MAX_AGE_MS) {
      return undefined;
    }
    return entry;
  }

  async setEntry(
    entry: Omit<ITransferRecipientsCacheEntry, 'updatedAt'>,
  ): Promise<void> {
    const key = buildTransferRecipientsCacheKey(entry);
    await this.mutex.runExclusive(async () => {
      await transferRecipientsMapStore.set(key, {
        ...entry,
        updatedAt: Date.now(),
      });
      const allKeys = await transferRecipientsMapStore.keys();
      if (allKeys.length > TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES) {
        const allEntries = await transferRecipientsMapStore.entries();
        if (allEntries.length > TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES) {
          const staleKeys = allEntries
            .toSorted(([, a], [, b]) => a.updatedAt - b.updatedAt)
            .slice(0, allEntries.length - TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES)
            .map(([entryKey]) => entryKey);
          for (const staleKey of staleKeys) {
            await transferRecipientsMapStore.delete(staleKey);
          }
        }
      }
    });
  }

  async clear(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await transferRecipientsMapStore.clear();
      // Best-effort cleanup of any legacy record left in SimpleDB storage
      // (`OneKeySimpleDB` on web/desktop/ext or `onekey-app-storage-v1` on native),
      // gated by Travel Mode persistence just like `transferRecipientsMapStore`.
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          try {
            await getLegacySimpleDbStorage().removeItem(
              getSimpleDbEntityKey(LEGACY_SIMPLE_DB_ENTITY_NAME),
            );
          } catch {
            // Ignore cleanup failures for already-absent or unavailable legacy store.
          }
        },
        onBlocked: () => undefined,
      });
    });
  }
}
