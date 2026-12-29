import { Mutex } from 'async-mutex';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type {
  IEarnBannerTheme,
  IEarnPageBannerListItem,
} from '@onekeyhq/shared/types/earn';

import {
  getEarnLegacyEntityKey,
  getEarnLegacyStorage,
  parseLegacySimpleDbEnvelope,
} from '../base/earnLegacyStorage';
import { createMapStore } from '../mapStore/createMapStore';

import {
  EARN_BANNER_CACHE_KEY_PREFIX,
  earnCacheMapStore,
} from './SimpleDbEntityEarn';

import type { IEarnLegacyStorage } from '../base/earnLegacyStorage';
import type { IMapStore } from '../mapStore/types';

export interface IEarnExtraData {
  ethenaKycAddresses?: string[];
  firstOperationFlags?: Record<string, boolean>;
  // OK-59196: one-time earn risk disclaimer. Device-scoped (same as the perp
  // Hyperliquid terms flag) — once accepted, the dialog never shows again.
  riskDisclaimerAccepted?: boolean;
  /**
   * Legacy unscoped banner cache. New writes use isolated `earn-cache` theme
   * keys so a cold start can never paint a banner for the opposite color scheme.
   */
  pageBannerList?: IEarnPageBannerListItem[];
  pageBannerListByTheme?: Partial<
    Record<IEarnBannerTheme, IEarnPageBannerListItem[]>
  >;
}

type IEarnPageBannerListCache = {
  list: IEarnPageBannerListItem[];
  isThemeScoped: boolean;
};

const KEY_ETHENA_KYC_ADDRESSES = 'ethenaKycAddresses';
const KEY_RISK_DISCLAIMER_ACCEPTED = 'riskDisclaimerAccepted';
const KEY_FIRST_OPERATION_FLAGS = 'firstOperationFlags';

/**
 * Isolated durable small-KV store for lightweight user flags (`riskDisclaimerAccepted`,
 * `firstOperationFlags`, `ethenaKycAddresses`). Rebuildable banner lists are
 * stored in `earnCacheMapStore` (`earn-cache`) and are not migrated from legacy
 * `onekey-app-storage-v1`.
 */
const earnExtraMapStore: IMapStore<unknown> = createMapStore<unknown>({
  namespace: 'earn-extra',
});

function buildBannerCacheKey(theme: IEarnBannerTheme): string {
  return `${EARN_BANNER_CACHE_KEY_PREFIX}${theme}`;
}

export class SimpleDbEntityEarnExtra {
  private readonly mutex = new Mutex();

  private readonly store: IMapStore<unknown>;

  private readonly bannerCache: IMapStore<unknown>;

  private readonly legacyStorage?: IEarnLegacyStorage;

  private legacyMigrated = false;

  constructor(options?: {
    store?: IMapStore<unknown>;
    bannerCache?: IMapStore<unknown>;
    legacyStorage?: IEarnLegacyStorage;
  }) {
    this.store = options?.store ?? earnExtraMapStore;
    this.bannerCache = options?.bannerCache ?? earnCacheMapStore;
    this.legacyStorage = options?.legacyStorage;
  }

  private async ensureLegacyMigratedLocked(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    await environment.persistence.run({
      operation: async () => {
        if (this.legacyMigrated) {
          return;
        }
        const legacyStorage = getEarnLegacyStorage(this.legacyStorage);
        const legacyKey = getEarnLegacyEntityKey('earnExtraData');
        const legacyRaw = await legacyStorage.getItem(legacyKey);
        const legacyData = parseLegacySimpleDbEnvelope<IEarnExtraData>(
          legacyRaw,
          { entityName: 'earnExtraData' },
        );

        if (legacyData && typeof legacyData === 'object') {
          if (typeof legacyData.riskDisclaimerAccepted === 'boolean') {
            const existing = await this.store.get(KEY_RISK_DISCLAIMER_ACCEPTED);
            if (existing === undefined) {
              await this.store.set(
                KEY_RISK_DISCLAIMER_ACCEPTED,
                legacyData.riskDisclaimerAccepted,
              );
            }
          }

          if (
            Array.isArray(legacyData.ethenaKycAddresses) &&
            legacyData.ethenaKycAddresses.every(
              (item) => typeof item === 'string',
            )
          ) {
            const existing = await this.store.get(KEY_ETHENA_KYC_ADDRESSES);
            if (existing === undefined) {
              await this.store.set(
                KEY_ETHENA_KYC_ADDRESSES,
                legacyData.ethenaKycAddresses,
              );
            }
          }

          if (
            legacyData.firstOperationFlags &&
            typeof legacyData.firstOperationFlags === 'object' &&
            !Array.isArray(legacyData.firstOperationFlags)
          ) {
            const existingFlags = (await this.store.get(
              KEY_FIRST_OPERATION_FLAGS,
            )) as Record<string, boolean> | undefined;
            const mergedFlags: Record<string, boolean> = {};
            for (const [flagKey, flagVal] of Object.entries(
              legacyData.firstOperationFlags,
            )) {
              if (typeof flagVal === 'boolean') {
                mergedFlags[flagKey] = flagVal;
              }
            }
            if (existingFlags && typeof existingFlags === 'object') {
              Object.assign(mergedFlags, existingFlags);
            }
            if (Object.keys(mergedFlags).length > 0) {
              await this.store.set(KEY_FIRST_OPERATION_FLAGS, mergedFlags);
            }
          }
        }

        if (legacyRaw !== null && legacyRaw !== undefined) {
          try {
            await legacyStorage.removeItem(legacyKey);
          } catch {
            // Best-effort removal after durable flags have been persisted.
          }
        }
        this.legacyMigrated = true;
      },
      onBlocked: () => undefined,
    });
  }

  private async ensureLegacyMigrated(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
    });
  }

  @backgroundMethod()
  async getEthenaKycAddress(): Promise<string | null> {
    await this.ensureLegacyMigrated();
    const addresses = await this.store.get(KEY_ETHENA_KYC_ADDRESSES);
    if (Array.isArray(addresses) && typeof addresses[0] === 'string') {
      return addresses[0];
    }
    return null;
  }

  @backgroundMethod()
  async getRiskDisclaimerAccepted(): Promise<boolean> {
    await this.ensureLegacyMigrated();
    const accepted = await this.store.get(KEY_RISK_DISCLAIMER_ACCEPTED);
    return accepted === true;
  }

  @backgroundMethod()
  async setRiskDisclaimerAccepted(accepted: boolean): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      await this.store.set(KEY_RISK_DISCLAIMER_ACCEPTED, accepted);
    });
  }

  @backgroundMethod()
  async setEthenaKycAddresses(addresses: string[]): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      await this.store.set(KEY_ETHENA_KYC_ADDRESSES, addresses);
    });
  }

  async getPageBannerListCache(
    theme: IEarnBannerTheme,
  ): Promise<IEarnPageBannerListCache> {
    await this.ensureLegacyMigrated();
    const cached = await this.bannerCache.get(buildBannerCacheKey(theme));
    if (Array.isArray(cached)) {
      return {
        list: cached as IEarnPageBannerListItem[],
        isThemeScoped: true,
      };
    }
    return {
      list: [],
      isThemeScoped: false,
    };
  }

  @backgroundMethod()
  async getPageBannerList(
    theme: IEarnBannerTheme,
  ): Promise<IEarnPageBannerListItem[]> {
    return (await this.getPageBannerListCache(theme)).list;
  }

  @backgroundMethod()
  async setPageBannerList({
    theme,
    pageBannerList,
  }: {
    theme: IEarnBannerTheme;
    pageBannerList: IEarnPageBannerListItem[];
  }): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      try {
        await this.bannerCache.set(buildBannerCacheKey(theme), pageBannerList);
      } catch {
        // Oversized banner payloads are skipped without breaking callers.
      }
    });
  }

  async clearPageBannerListCache(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      const keys = await this.bannerCache.keys();
      for (const key of keys) {
        if (key.startsWith(EARN_BANNER_CACHE_KEY_PREFIX)) {
          await this.bannerCache.delete(key);
        }
      }
    });
  }

  @backgroundMethod()
  async isFirstOperation(
    networkId: string,
    providerName: string,
    address: string,
    operationType: 'deposit' | 'withdraw',
  ): Promise<boolean> {
    await this.ensureLegacyMigrated();
    const flags = (await this.store.get(KEY_FIRST_OPERATION_FLAGS)) as
      | Record<string, boolean>
      | undefined;
    const key = `${networkId}--${providerName}--${address}--${operationType}`;
    return !flags?.[key];
  }

  @backgroundMethod()
  async markFirstOperation(
    networkId: string,
    providerName: string,
    address: string,
    operationType: 'deposit' | 'withdraw',
  ): Promise<void> {
    const key = `${networkId}--${providerName}--${address}--${operationType}`;
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const existing = (await this.store.get(KEY_FIRST_OPERATION_FLAGS)) as
        | Record<string, boolean>
        | undefined;
      await this.store.set(KEY_FIRST_OPERATION_FLAGS, {
        ...(existing && typeof existing === 'object' ? existing : {}),
        [key]: true,
      });
    });
  }

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.store.clear();
      const bannerKeys = await this.bannerCache.keys();
      for (const key of bannerKeys) {
        if (key.startsWith(EARN_BANNER_CACHE_KEY_PREFIX)) {
          await this.bannerCache.delete(key);
        }
      }
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          this.legacyMigrated = true;
          try {
            await getEarnLegacyStorage(this.legacyStorage).removeItem(
              getEarnLegacyEntityKey('earnExtraData'),
            );
          } catch {
            // Ignore cleanup failure for absent legacy key.
          }
        },
        onBlocked: () => undefined,
      });
    });
  }
}
