import 'fake-indexeddb/auto';

import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

import { getEarnLegacyEntityKey } from '../base/earnLegacyStorage';
import { createMapStore } from '../mapStore/createMapStore';

import { SimpleDbEntityEarn } from './SimpleDbEntityEarn';

import type { IKnownMapStoreNamespace } from '../mapStore/types';

let testNamespaceSeq = 0;

function createEarnEntity(legacyStoredData?: unknown) {
  testNamespaceSeq += 1;
  const store = createMapStore<unknown>({
    namespace: `earn-cache-test-${testNamespaceSeq}` as IKnownMapStoreNamespace,
    maxValueBytes: 512 * 1024,
  });
  const legacyStorage = createMemoryStorage(
    legacyStoredData === undefined
      ? null
      : { data: legacyStoredData, updatedAt: 1 },
  );
  const entity = new SimpleDbEntityEarn({ store, legacyStorage });
  return { entity, store, legacyStorage };
}

const legacyAssetGroups = {
  [EAvailableAssetsTypeEnum.All]: [],
  [EAvailableAssetsTypeEnum.StableCoins]: [],
  [EAvailableAssetsTypeEnum.NativeTokens]: [],
  [EAvailableAssetsTypeEnum.Staking]: [],
};

describe('SimpleDbEntityEarn (isolated earn-cache mapStore)', () => {
  it('cleans up legacy shared-MMKV earnData without migrating stale display cache', async () => {
    const { entity, legacyStorage } = createEarnEntity({
      availableAssetsByType: { [EAvailableAssetsTypeEnum.SimpleEarn]: [] },
      earnAccount: {
        a: { accounts: [], totalFiatValue: '1', hideSmallAssets: true },
      },
    });

    const data = await entity.getEarnData();

    expect(data).toEqual({
      availableAssetsByType: {},
      earnAccount: {},
    });
    expect(legacyStorage.removeItem).toHaveBeenCalledWith(
      getEarnLegacyEntityKey('earnData'),
    );
  });

  it('persists per-scope asset groups and HD derivation account IDs with apostrophes while stripping retired fields', async () => {
    const { entity, store } = createEarnEntity();
    const hdAccountKey = "hd-1--m/44'/60'/0'/0/0";

    await entity.setRawData({
      availableAssetsByType: legacyAssetGroups,
      earnAccount: {
        [hdAccountKey]: {
          accounts: [],
          totalFiatValue: '12.5',
          hideSmallAssets: true,
        } as unknown as { accounts: []; totalFiatValue: string },
        plain: {
          accounts: [],
          earnings24h: '0.2',
        },
      },
      refreshTrigger: 3,
    });

    const keys = await store.keys();
    expect(keys).toEqual(
      expect.arrayContaining([
        `asset:${EAvailableAssetsTypeEnum.Staking}`,
        `account:${hdAccountKey}`,
        'account:plain',
        'meta',
      ]),
    );
    expect(keys).not.toContain(`asset:${EAvailableAssetsTypeEnum.All}`);

    const data = await entity.getEarnData();
    expect(data).toEqual({
      availableAssetsByType: {
        [EAvailableAssetsTypeEnum.Staking]: [],
      },
      earnAccount: {
        [hdAccountKey]: { accounts: [], totalFiatValue: '12.5' },
        plain: { accounts: [], earnings24h: '0.2' },
      },
      refreshTrigger: 3,
    });
    expect(
      Object.values(data.earnAccount ?? {}).some(
        (account) => 'hideSmallAssets' in account,
      ),
    ).toBe(false);
  });

  it('serializes concurrent builder updates without losing sibling writes and preserves banner cache keys on reset', async () => {
    const { entity, store } = createEarnEntity();
    await store.set('banner:dark', [{ title: 'Banner' }]);

    await Promise.all([
      entity.setRawData((prev) => ({
        ...prev,
        availableAssetsByType: {
          ...prev?.availableAssetsByType,
          [EAvailableAssetsTypeEnum.SimpleEarn]: [],
        },
        earnAccount: {
          ...prev?.earnAccount,
          first: { accounts: [], totalFiatValue: '1' },
        },
      })),
      entity.setRawData((prev) => ({
        ...prev,
        availableAssetsByType: {
          ...prev?.availableAssetsByType,
          [EAvailableAssetsTypeEnum.Staking]: [],
        },
        earnAccount: {
          ...prev?.earnAccount,
          second: { accounts: [], totalFiatValue: '2' },
        },
      })),
    ]);

    await expect(entity.getEarnData()).resolves.toEqual({
      availableAssetsByType: {
        [EAvailableAssetsTypeEnum.SimpleEarn]: [],
        [EAvailableAssetsTypeEnum.Staking]: [],
      },
      earnAccount: {
        first: { accounts: [], totalFiatValue: '1' },
        second: { accounts: [], totalFiatValue: '2' },
      },
    });

    await entity.resetEarnData();
    await expect(entity.getEarnData()).resolves.toEqual({
      availableAssetsByType: {},
      earnAccount: {},
    });
    await expect(store.get('banner:dark')).resolves.toEqual([
      { title: 'Banner' },
    ]);
  });

  it('returns empty Earn data without writing when nothing is stored', async () => {
    const { entity, store } = createEarnEntity();

    await expect(entity.getEarnData()).resolves.toEqual({
      availableAssetsByType: {},
      earnAccount: {},
    });
    await expect(store.keys()).resolves.toEqual([]);
  });
});
