import 'fake-indexeddb/auto';

import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import { getEarnLegacyEntityKey } from '../base/earnLegacyStorage';
import { createMapStore } from '../mapStore/createMapStore';

import { SimpleDbEntityEarnExtra } from './SimpleDbEntityEarnExtra';

import type { IKnownMapStoreNamespace } from '../mapStore/types';

let testSeq = 0;

function createEarnExtraEntity(legacyStoredData?: unknown) {
  testSeq += 1;
  const store = createMapStore<unknown>({
    namespace: `earn-extra-test-${testSeq}` as IKnownMapStoreNamespace,
  });
  const bannerCache = createMapStore<unknown>({
    namespace: `earn-banner-test-${testSeq}` as IKnownMapStoreNamespace,
    maxValueBytes: 512 * 1024,
  });
  const legacyStorage = createMemoryStorage(
    legacyStoredData === undefined
      ? null
      : { data: legacyStoredData, updatedAt: 1 },
  );
  const entity = new SimpleDbEntityEarnExtra({
    store,
    bannerCache,
    legacyStorage,
  });
  return { entity, store, bannerCache, legacyStorage };
}

describe('SimpleDbEntityEarnExtra (isolated earn-extra + earn-cache)', () => {
  it('migrates durable user flags once from legacy earnExtraData, drops legacy banner caches, and removes the legacy key', async () => {
    const { entity, store, bannerCache, legacyStorage } = createEarnExtraEntity(
      {
        riskDisclaimerAccepted: true,
        ethenaKycAddresses: ['0xkyc1', '0xkyc2'],
        firstOperationFlags: {
          'evm--1--lido--0xabc--deposit': true,
        },
        pageBannerList: [{ id: 'old-banner', theme: 'dark' }],
        pageBannerListByTheme: {
          dark: [{ id: 'old-dark-banner', theme: 'dark' }],
        },
      },
    );

    await expect(entity.getRiskDisclaimerAccepted()).resolves.toBe(true);
    await expect(entity.getEthenaKycAddress()).resolves.toBe('0xkyc1');
    await expect(
      entity.isFirstOperation('evm--1', 'lido', '0xabc', 'deposit'),
    ).resolves.toBe(false);
    await expect(
      entity.isFirstOperation('evm--1', 'lido', '0xabc', 'withdraw'),
    ).resolves.toBe(true);

    // Rebuildable banner caches are not carried over from shared MMKV.
    await expect(entity.getPageBannerListCache('dark')).resolves.toEqual({
      list: [],
      isThemeScoped: false,
    });
    await expect(bannerCache.keys()).resolves.toEqual([]);
    await expect(store.keys()).resolves.toEqual(
      expect.arrayContaining([
        'riskDisclaimerAccepted',
        'ethenaKycAddresses',
        'firstOperationFlags',
      ]),
    );
    expect(legacyStorage.removeItem).toHaveBeenCalledWith(
      getEarnLegacyEntityKey('earnExtraData'),
    );
  });

  it('stores theme-scoped banner caches in earn-cache independently of durable flags', async () => {
    const { entity } = createEarnExtraEntity();
    const darkBanners = [
      {
        title: 'Dark Earn',
        theme: 'dark',
      } as unknown as IEarnPageBannerListItem,
    ];

    await entity.setRiskDisclaimerAccepted(true);
    await entity.markFirstOperation('evm--1', 'aave', '0xdef', 'deposit');
    await entity.setPageBannerList({
      theme: 'dark',
      pageBannerList: darkBanners,
    });

    await expect(entity.getPageBannerListCache('dark')).resolves.toEqual({
      list: darkBanners,
      isThemeScoped: true,
    });
    await expect(entity.getPageBannerListCache('light')).resolves.toEqual({
      list: [],
      isThemeScoped: false,
    });

    await entity.clearPageBannerListCache();
    await expect(entity.getPageBannerList('dark')).resolves.toEqual([]);
    await expect(entity.getRiskDisclaimerAccepted()).resolves.toBe(true);
    await expect(
      entity.isFirstOperation('evm--1', 'aave', '0xdef', 'deposit'),
    ).resolves.toBe(false);
  });
});
