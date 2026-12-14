import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import { SimpleDbEntityMarketWatchListV2 } from '../../../dbs/simple/entity/SimpleDbEntityMarketWatchListV2';

import { CloudSyncFlowManagerMarketWatchList } from './CloudSyncFlowManagerMarketWatchList';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type { IDBCloudSyncItem } from '../../../dbs/local/types';

let mockItems: Record<string, IMarketWatchListItemV2[]> = {};
jest.mock('../../../dbs/simple/base/SimpleDbEntityBase', () => ({
  SimpleDbEntityBase: class {
    entityName!: string;
    async getRawData() {
      return { data: mockItems[this.entityName] ?? [] };
    }
    async setRawData(
      update: (data: { data: IMarketWatchListItemV2[] }) => {
        data: IMarketWatchListItemV2[];
      },
    ) {
      mockItems[this.entityName] = update({
        data: mockItems[this.entityName] ?? [],
      }).data;
      return { data: mockItems[this.entityName] };
    }
  },
}));
jest.mock('./CloudSyncFlowManagerBase', () => ({
  CloudSyncFlowManagerBase: function MockCloudSyncBase(
    this: { backgroundApi: unknown },
    { backgroundApi }: { backgroundApi: unknown },
  ) {
    this.backgroundApi = backgroundApi;
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        log: jest.fn(),
      },
    },
    cloudSync: {
      market: {
        simpleDbAddWatchListItems: jest.fn(),
        simpleDbRemoveWatchListItems: jest.fn(),
        addWatchList: jest.fn(),
        removeWatchList: jest.fn(),
      },
    },
  },
}));
const asset = { assetId: 'BTC', chainId: '', contractAddress: '' };
const stock = { stockId: 'BTC', chainId: '', contractAddress: '' };
const legacy = { chainId: 'btc--0', contractAddress: '' };
const target = (watchListItem: IMarketWatchListItemV2) => ({
  targetId: 'test',
  dataType: EPrimeCloudSyncDataType.MarketWatchList as const,
  watchListItem,
});
function setup() {
  const db = new SimpleDbEntityMarketWatchListV2();
  return new CloudSyncFlowManagerMarketWatchList({
    backgroundApi: { serviceMarketV2: db } as unknown as IBackgroundApi,
  });
}
beforeEach(() => {
  mockItems = {};
});
it('gives assets and stocks distinct sync keys while retaining the legacy key', async () => {
  const manager = setup();
  expect(await manager.buildSyncRawKey({ target: target(asset) })).toBe(
    'asset:BTC',
  );
  expect(await manager.buildSyncRawKey({ target: target(stock) })).toBe(
    'stock:BTC',
  );
  expect(await manager.buildSyncRawKey({ target: target(legacy) })).toBe(
    'btc--0_',
  );
});
it('round-trips addressless listings through sync and deletes only the selected identity', async () => {
  const manager = setup();
  for (const identity of [asset, stock, legacy]) {
    const payload = await manager.buildSyncPayload({
      target: target(identity),
    });
    expect(
      await manager.syncToSceneEachItem({
        payload,
        target: target(identity),
        item: { isDeleted: false } as IDBCloudSyncItem,
      }),
    ).toBe(true);
  }
  expect(Object.values(mockItems).flat()).toHaveLength(3);
  expect(
    await manager.getDBRecordBySyncPayload({ payload: stock }),
  ).toMatchObject(stock);
  expect(
    await manager.syncToSceneEachItem({
      payload: stock,
      target: target(stock),
      item: { isDeleted: true } as IDBCloudSyncItem,
    }),
  ).toBe(true);
  expect(Object.values(mockItems).flat()).toHaveLength(2);
  expect(
    Object.values(mockItems)
      .flat()
      .some((item) => item.assetId === 'BTC'),
  ).toBe(true);
  expect(
    Object.values(mockItems)
      .flat()
      .some((item) => item.chainId === 'btc--0'),
  ).toBe(true);
});
it('removes a migrated canonical asset listing on legacy native Cloud Sync deletion unless newer', async () => {
  const db = new SimpleDbEntityMarketWatchListV2();
  const syncItems: Record<string, { dataTime?: number }> = {
    'asset:xrp': { dataTime: 100 },
    'asset:eth': { dataTime: 100 },
  };
  const resolveNativeMarketAssetId = jest.fn(
    async ({ networkId }: { networkId: string }) =>
      networkId === 'xrp--0' ? 'xrp' : 'eth',
  );
  const manager = new CloudSyncFlowManagerMarketWatchList({
    backgroundApi: {
      serviceMarketV2: db,
      localDb: {
        getSyncItemSafe: jest.fn(
          async ({ id }: { id: string }) => syncItems[id],
        ),
      },
      serviceMarket: {
        resolveNativeMarketAssetId,
        getCanonicalNativeWatchlistNetworkId: jest.fn(
          async ({ assetId }: { assetId: string }) =>
            assetId === 'xrp' ? 'xrp--0' : 'evm--1',
        ),
      },
    } as unknown as IBackgroundApi,
  });
  manager.buildSyncKeyInfo = jest.fn(async ({ target: syncTarget }) => {
    const key = await manager.buildSyncRawKey({ target: syncTarget });
    return {
      key,
      rawKey: key,
      payload: syncTarget.watchListItem,
      target: syncTarget,
      dataType: EPrimeCloudSyncDataType.MarketWatchList,
    };
  }) as unknown as typeof manager.buildSyncKeyInfo;

  await db.addMarketWatchListV2({
    watchList: [
      { assetId: 'xrp', chainId: '', contractAddress: '' },
      { assetId: 'eth', chainId: '', contractAddress: '' },
    ],
    callerName: 'test',
  });

  // Transient lookup failure must return false so Cloud Sync retries cleanup.
  const xrpLegacy = { chainId: 'xrp--0', contractAddress: '', isNative: true };
  resolveNativeMarketAssetId.mockRejectedValueOnce(
    new OneKeyLocalError('timeout'),
  );
  expect(
    await manager.syncToSceneEachItem({
      payload: xrpLegacy,
      target: target(xrpLegacy),
      item: { isDeleted: true, dataTime: 200 } as IDBCloudSyncItem,
    }),
  ).toBe(false);
  expect((await db.getMarketWatchListV2()).data.map((i) => i.assetId)).toEqual([
    'xrp',
    'eth',
  ]);

  // Older deletion must not remove a newer migrated asset listing.
  expect(
    await manager.syncToSceneEachItem({
      payload: xrpLegacy,
      target: target(xrpLegacy),
      item: { isDeleted: true, dataTime: 50 } as IDBCloudSyncItem,
    }),
  ).toBe(true);
  expect((await db.getMarketWatchListV2()).data.map((i) => i.assetId)).toEqual([
    'xrp',
    'eth',
  ]);

  // Newer canonical deletion removes migrated xrp; non-canonical L2 deletion leaves eth.
  const arbLegacy = {
    chainId: 'evm--42161',
    contractAddress: '',
    isNative: true,
  };
  const removeSpy = jest.spyOn(db, 'removeMarketWatchListV2');
  expect(
    await manager.syncToSceneEachItem({
      payload: xrpLegacy,
      target: target(xrpLegacy),
      item: { isDeleted: true, dataTime: 200 } as IDBCloudSyncItem,
    }),
  ).toBe(true);
  expect(removeSpy).toHaveBeenCalledWith(
    expect.objectContaining({
      items: [expect.objectContaining({ assetId: 'xrp' })],
      skipExpandLegacyAliases: true,
      dataTime: 200,
      allowHistoricalTime: true,
    }),
  );
  expect(
    await manager.syncToSceneEachItem({
      payload: arbLegacy,
      target: target(arbLegacy),
      item: { isDeleted: true, dataTime: 200 } as IDBCloudSyncItem,
    }),
  ).toBe(true);
  expect((await db.getMarketWatchListV2()).data.map((i) => i.assetId)).toEqual([
    'eth',
  ]);
});
