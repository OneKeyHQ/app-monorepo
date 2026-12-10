import { Mutex } from 'async-mutex';
import { isFunction } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type {
  IAvailableAsset,
  IEarnAccountTokenResponse,
  IEarnAtomData,
  IRecommendAsset,
} from '@onekeyhq/shared/types/staking';

import {
  getEarnLegacyEntityKey,
  getEarnLegacyStorage,
} from '../base/earnLegacyStorage';
import { createMapStore } from '../mapStore/createMapStore';

import type { IEarnLegacyStorage } from '../base/earnLegacyStorage';
import type { IMapStore } from '../mapStore/types';

const LEGACY_EARN_AVAILABLE_ASSET_TYPES = new Set<string>([
  EAvailableAssetsTypeEnum.All,
  EAvailableAssetsTypeEnum.StableCoins,
  EAvailableAssetsTypeEnum.NativeTokens,
]);

const ASSET_KEY_PREFIX = 'asset:';
const ACCOUNT_KEY_PREFIX = 'account:';
const META_KEY = 'meta';
export const EARN_BANNER_CACHE_KEY_PREFIX = 'banner:';

const MAX_EARN_CACHE_ACCOUNTS = 64;
const EARN_CACHE_MAX_VALUE_BYTES = 512 * 1024;

// The retired "hide small assets" preference, still in data saved before it
// was removed.
type ILegacyEarnAccountTokenResponse = IEarnAccountTokenResponse & {
  hideSmallAssets?: boolean;
};

interface IEarnAccountCacheEntry {
  value: IEarnAccountTokenResponse;
  updatedAt: number;
}

interface IEarnMetaCacheEntry {
  recommendedTokens?: IRecommendAsset[];
  refreshTrigger?: number;
}

function sanitizeEarnAccountEntry(
  account: IEarnAccountTokenResponse,
): IEarnAccountTokenResponse {
  const legacyAccount: ILegacyEarnAccountTokenResponse | null | undefined =
    account;
  if (
    !legacyAccount ||
    typeof legacyAccount !== 'object' ||
    !('hideSmallAssets' in legacyAccount)
  ) {
    return account;
  }
  const { hideSmallAssets: _hideSmallAssets, ...current } = legacyAccount;
  return current;
}

function isEarnDataKey(key: string): boolean {
  return (
    key === META_KEY ||
    key.startsWith(ASSET_KEY_PREFIX) ||
    key.startsWith(ACCOUNT_KEY_PREFIX)
  );
}

/**
 * Isolated per-key KV cache for rebuildable Earn UI snapshots (`earnData` and
 * theme-scoped page banners):
 * - Native `bg`: dedicated lazy MMKV file `onekey-map-earn-cache` (isolated
 *   from frozen `onekey-app-storage-v1`).
 * - Desktop / Web / Extension `bg`: dedicated IndexedDB `onekey-map-earn-cache-v1`
 *   (compatible with Extension MV3 Service Workers and HD derivation account IDs
 *   containing apostrophes).
 * - Legacy `simple_db_v5:earnData` is purely rebuildable display cache and is
 *   removed without migration on first access.
 */
export const earnCacheMapStore: IMapStore<unknown> = createMapStore<unknown>({
  namespace: 'earn-cache',
  maxValueBytes: EARN_CACHE_MAX_VALUE_BYTES,
});

export class SimpleDbEntityEarn {
  private readonly mutex = new Mutex();

  private readonly store: IMapStore<unknown>;

  private readonly legacyStorage?: IEarnLegacyStorage;

  private legacyCleaned = false;

  constructor(options?: {
    store?: IMapStore<unknown>;
    legacyStorage?: IEarnLegacyStorage;
  }) {
    this.store = options?.store ?? earnCacheMapStore;
    this.legacyStorage = options?.legacyStorage;
  }

  private async ensureLegacyCleanedLocked(): Promise<void> {
    if (this.legacyCleaned) {
      return;
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    await environment.persistence.run({
      operation: async () => {
        if (this.legacyCleaned) {
          return;
        }
        try {
          await getEarnLegacyStorage(this.legacyStorage).removeItem(
            getEarnLegacyEntityKey('earnData'),
          );
        } catch {
          // Best-effort cleanup of retired shared-MMKV / OneKeySimpleDB key.
        }
        this.legacyCleaned = true;
      },
      onBlocked: () => undefined,
    });
  }

  private async readSnapshotLocked(): Promise<IEarnAtomData | null> {
    const entries = await this.store.entries();
    const availableAssetsByType: NonNullable<
      IEarnAtomData['availableAssetsByType']
    > = {};
    const earnAccount: Record<string, IEarnAccountTokenResponse> = {};
    let meta: IEarnMetaCacheEntry | undefined;
    let hasAnyEarnEntry = false;

    for (const [key, rawValue] of entries) {
      if (key === META_KEY && rawValue && typeof rawValue === 'object') {
        meta = rawValue as IEarnMetaCacheEntry;
        hasAnyEarnEntry = true;
      } else if (key.startsWith(ASSET_KEY_PREFIX)) {
        const assetType = key.slice(ASSET_KEY_PREFIX.length);
        if (
          !LEGACY_EARN_AVAILABLE_ASSET_TYPES.has(assetType) &&
          Array.isArray(rawValue)
        ) {
          availableAssetsByType[assetType as EAvailableAssetsTypeEnum] =
            rawValue as IAvailableAsset[];
          hasAnyEarnEntry = true;
        }
      } else if (
        key.startsWith(ACCOUNT_KEY_PREFIX) &&
        rawValue &&
        typeof rawValue === 'object'
      ) {
        const accountKey = key.slice(ACCOUNT_KEY_PREFIX.length);
        const envelope = rawValue as IEarnAccountCacheEntry;
        const accountValue =
          'value' in envelope &&
          envelope.value &&
          typeof envelope.value === 'object'
            ? envelope.value
            : (rawValue as IEarnAccountTokenResponse);
        earnAccount[accountKey] = sanitizeEarnAccountEntry(accountValue);
        hasAnyEarnEntry = true;
      }
    }

    if (!hasAnyEarnEntry) {
      return null;
    }

    return {
      availableAssetsByType,
      earnAccount,
      ...(meta?.recommendedTokens !== undefined
        ? { recommendedTokens: meta.recommendedTokens }
        : {}),
      ...(meta?.refreshTrigger !== undefined
        ? { refreshTrigger: meta.refreshTrigger }
        : {}),
    };
  }

  private async writeSnapshotLocked(
    nextData: IEarnAtomData,
  ): Promise<IEarnAtomData> {
    const existingKeys = (await this.store.keys()).filter(isEarnDataKey);
    const nextKeys = new Set<string>();
    const now = Date.now();

    const sanitizedAssets: NonNullable<IEarnAtomData['availableAssetsByType']> =
      {};
    for (const [assetType, list] of Object.entries(
      nextData.availableAssetsByType ?? {},
    )) {
      if (
        !LEGACY_EARN_AVAILABLE_ASSET_TYPES.has(assetType) &&
        Array.isArray(list)
      ) {
        const storeKey = `${ASSET_KEY_PREFIX}${assetType}`;
        sanitizedAssets[assetType as EAvailableAssetsTypeEnum] = list;
        nextKeys.add(storeKey);
        try {
          await this.store.set(storeKey, list);
        } catch {
          // Oversized rebuildable snapshot entries are skipped without failing callers.
          nextKeys.delete(storeKey);
        }
      }
    }

    const rawAccounts = Object.entries(nextData.earnAccount ?? {});
    const boundedAccounts =
      rawAccounts.length > MAX_EARN_CACHE_ACCOUNTS
        ? rawAccounts.slice(rawAccounts.length - MAX_EARN_CACHE_ACCOUNTS)
        : rawAccounts;
    const sanitizedAccounts: Record<string, IEarnAccountTokenResponse> = {};

    for (const [index, [accountKey, account]] of boundedAccounts.entries()) {
      if (account && typeof account === 'object') {
        const cleanAccount = sanitizeEarnAccountEntry(account);
        const storeKey = `${ACCOUNT_KEY_PREFIX}${accountKey}`;
        sanitizedAccounts[accountKey] = cleanAccount;
        nextKeys.add(storeKey);
        try {
          const entry: IEarnAccountCacheEntry = {
            value: cleanAccount,
            updatedAt: now + index,
          };
          await this.store.set(storeKey, entry);
        } catch {
          nextKeys.delete(storeKey);
        }
      }
    }

    const meta: IEarnMetaCacheEntry = {
      ...(nextData.recommendedTokens !== undefined
        ? { recommendedTokens: nextData.recommendedTokens }
        : {}),
      ...(nextData.refreshTrigger !== undefined
        ? { refreshTrigger: nextData.refreshTrigger }
        : {}),
    };
    nextKeys.add(META_KEY);
    await this.store.set(META_KEY, meta);

    for (const staleKey of existingKeys) {
      if (!nextKeys.has(staleKey)) {
        await this.store.delete(staleKey);
      }
    }

    return {
      availableAssetsByType: sanitizedAssets,
      earnAccount: sanitizedAccounts,
      ...meta,
    };
  }

  @backgroundMethod()
  async getRawData(): Promise<IEarnAtomData | null> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyCleanedLocked();
      return this.readSnapshotLocked();
    });
  }

  @backgroundMethod()
  async setRawData(
    dataOrBuilder:
      | IEarnAtomData
      | ((
          rawData: IEarnAtomData | null | undefined,
        ) => IEarnAtomData | Promise<IEarnAtomData>),
  ): Promise<IEarnAtomData | undefined> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyCleanedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const current = isFunction(dataOrBuilder)
            ? await this.readSnapshotLocked()
            : undefined;
          const next = isFunction(dataOrBuilder)
            ? await dataOrBuilder(current)
            : dataOrBuilder;
          return this.writeSnapshotLocked(next ?? {});
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyCleanedLocked();
      const keys = (await this.store.keys()).filter(isEarnDataKey);
      for (const key of keys) {
        await this.store.delete(key);
      }
    });
  }

  @backgroundMethod()
  async getEarnData(): Promise<IEarnAtomData> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyCleanedLocked();
      const snapshot = await this.readSnapshotLocked();
      return (
        snapshot ?? {
          availableAssetsByType: {},
          earnAccount: {},
        }
      );
    });
  }

  @backgroundMethod()
  async resetEarnData(): Promise<void> {
    await this.setRawData({
      availableAssetsByType: {},
      earnAccount: {},
    });
  }
}
