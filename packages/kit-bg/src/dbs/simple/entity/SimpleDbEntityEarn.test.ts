import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

import { SimpleDbEntityEarn } from './SimpleDbEntityEarn';

// Seeds storage the way older app versions saved earnData, retired fields
// included, so the fixtures stay outside today's types.
function createEarnEntity(storedData?: unknown) {
  const storage = createMemoryStorage(
    storedData === undefined ? null : { data: storedData, updatedAt: 1 },
  );
  const entity = new SimpleDbEntityEarn();
  Reflect.set(entity, 'appStorage', storage);
  return { entity, storage };
}

const legacyAssetGroups = {
  [EAvailableAssetsTypeEnum.All]: [],
  [EAvailableAssetsTypeEnum.StableCoins]: [],
  [EAvailableAssetsTypeEnum.NativeTokens]: [],
  [EAvailableAssetsTypeEnum.Staking]: [],
};

it('drops the retired hideSmallAssets flag from every account and writes back once', async () => {
  const { entity, storage } = createEarnEntity({
    availableAssetsByType: { [EAvailableAssetsTypeEnum.SimpleEarn]: [] },
    earnAccount: {
      a: { accounts: [], totalFiatValue: '1', hideSmallAssets: true },
      b: { accounts: [], hideSmallAssets: false },
      c: { accounts: [], earnings24h: '0.2' },
    },
  });

  const data = await entity.getEarnData();

  expect(data.earnAccount).toEqual({
    a: { accounts: [], totalFiatValue: '1' },
    b: { accounts: [] },
    c: { accounts: [], earnings24h: '0.2' },
  });
  expect(
    Object.values(data.earnAccount ?? {}).some(
      (account) => 'hideSmallAssets' in account,
    ),
  ).toBe(false);
  expect(data.availableAssetsByType).toEqual({
    [EAvailableAssetsTypeEnum.SimpleEarn]: [],
  });
  expect(storage.setItem).toHaveBeenCalledTimes(1);
  await expect(entity.getRawData()).resolves.toEqual(data);

  await entity.getEarnData();
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

it('drops the retired flag when no asset groups were saved', async () => {
  const { entity, storage } = createEarnEntity({
    earnAccount: { a: { accounts: [], hideSmallAssets: true } },
  });

  await expect(entity.getEarnData()).resolves.toEqual({
    earnAccount: { a: { accounts: [] } },
  });
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

it('does not write when nothing retired is stored', async () => {
  const stored = {
    availableAssetsByType: { [EAvailableAssetsTypeEnum.Staking]: [] },
    earnAccount: { a: { accounts: [], totalFiatValue: '1' } },
  };
  const { entity, storage } = createEarnEntity(stored);

  await expect(entity.getEarnData()).resolves.toEqual(stored);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('returns empty Earn data without writing when nothing is stored', async () => {
  const { entity, storage } = createEarnEntity();

  await expect(entity.getEarnData()).resolves.toEqual({
    availableAssetsByType: {},
    earnAccount: {},
  });
  expect(storage.setItem).not.toHaveBeenCalled();
});

it.each([
  ['with', { a: { accounts: [], totalFiatValue: '1' } }],
  ['without', undefined],
])(
  'still removes the legacy asset groups %s earn accounts',
  async (_label, earnAccount) => {
    const { entity, storage } = createEarnEntity({
      availableAssetsByType: legacyAssetGroups,
      ...(earnAccount ? { earnAccount } : {}),
    });

    const data = await entity.getEarnData();

    expect(data.availableAssetsByType).toEqual({
      [EAvailableAssetsTypeEnum.Staking]: [],
    });
    expect(data.earnAccount).toEqual(earnAccount);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  },
);

it('removes legacy asset groups and the retired flag in one write', async () => {
  const { entity, storage } = createEarnEntity({
    availableAssetsByType: legacyAssetGroups,
    earnAccount: { a: { accounts: [], hideSmallAssets: true } },
  });

  await expect(entity.getEarnData()).resolves.toEqual({
    availableAssetsByType: { [EAvailableAssetsTypeEnum.Staking]: [] },
    earnAccount: { a: { accounts: [] } },
  });
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});
