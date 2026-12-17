import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import ServiceMarketV2 from './ServiceMarketV2';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));
jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

const legacyNative = (
  chainId: string,
  sortIndex?: number,
): IMarketWatchListItemV2 => ({
  chainId,
  contractAddress: '',
  isNative: true,
  ...(sortIndex !== undefined ? { sortIndex } : {}),
});

const assetListing = (
  assetId: string,
  sortIndex?: number,
): IMarketWatchListItemV2 => ({
  chainId: '',
  contractAddress: '',
  assetId,
  ...(sortIndex !== undefined ? { sortIndex } : {}),
});

function createWatchlistService(
  initialItems: IMarketWatchListItemV2[],
  initialCloudSyncItems: Record<
    string,
    { isDeleted?: boolean; dataTime?: number }
  > = {},
) {
  let stored = [...initialItems];
  const resolveNativeMarketAssetId = jest.fn<
    Promise<string | undefined>,
    [{ networkId: string; symbol?: string }]
  >();
  const getCanonicalNativeWatchlistNetworkId = jest.fn<
    Promise<string | undefined>,
    [{ assetId: string }]
  >();
  const buildSyncItemByDBQuery = jest.fn(
    async ({ dbRecord }: { dbRecord: IMarketWatchListItemV2 }) => dbRecord,
  );
  const addMarketWatchListV2 = jest.fn(
    async ({ watchList }: { watchList: IMarketWatchListItemV2[] }) => {
      const map = new Map(
        stored.map((item) => [getMarketWatchlistKey(item), item]),
      );
      watchList.forEach((item) => map.set(getMarketWatchlistKey(item), item));
      stored = [...map.values()];
    },
  );
  const removeMarketWatchListV2 = jest.fn(
    async ({ items }: { items: IMarketWatchListItemV2[] }) => {
      const keys = new Set(items.map(getMarketWatchlistKey));
      stored = stored.filter((item) => !keys.has(getMarketWatchlistKey(item)));
    },
  );

  const service = new ServiceMarketV2({
    backgroundApi: {
      simpleDb: {
        marketWatchListV2: {
          getMarketWatchListV2: jest.fn(async () => ({ data: [...stored] })),
          addMarketWatchListV2,
          removeMarketWatchListV2,
          clearAllMarketWatchListV2: jest.fn(async () => {
            stored = [];
          }),
        },
      },
      localDb: {
        addAndUpdateFreshSyncItems: jest.fn(
          async ({ fn }: { fn: () => Promise<void> }) => fn(),
        ),
        getSyncItemSafe: jest.fn(
          async ({ id }: { id: string }) => initialCloudSyncItems[id],
        ),
      },
      servicePrimeCloudSync: {
        syncManagers: {
          marketWatchList: {
            buildSyncItemByDBQuery,
            buildSyncTargetByDBQuery: jest.fn(
              async ({ dbRecord }: { dbRecord: IMarketWatchListItemV2 }) => ({
                watchListItem: dbRecord,
              }),
            ),
            buildSyncKeyInfo: jest.fn(
              async ({
                target,
              }: {
                target: { watchListItem: IMarketWatchListItemV2 };
              }) => ({
                key: getMarketWatchlistKey(target.watchListItem),
              }),
            ),
          },
        },
        getSyncCredentialSafe: jest.fn(async () => ({})),
      },
      serviceMarket: {
        resolveNativeMarketAssetId,
        getCanonicalNativeWatchlistNetworkId,
      },
    },
  });

  return {
    service,
    resolveNativeMarketAssetId,
    getCanonicalNativeWatchlistNetworkId,
    buildSyncItemByDBQuery,
    addMarketWatchListV2,
    getStored: () => stored,
    setStored: (next: IMarketWatchListItemV2[]) => {
      stored = [...next];
    },
  };
}

describe('ServiceMarketV2 legacy native watchlist migration', () => {
  it('migrates canonical legacy native favorites locally without deleting Cloud Sync records, dedupes listings, and preserves non-canonical L2 favorites', async () => {
    const legacyXrp = legacyNative('xrp--0', 42);
    const arbitrumEth = legacyNative('evm--42161', 99);
    const {
      service,
      resolveNativeMarketAssetId,
      getCanonicalNativeWatchlistNetworkId,
      buildSyncItemByDBQuery,
      getStored,
    } = createWatchlistService(
      [legacyXrp, assetListing('eth', 1), arbitrumEth],
      { 'xrp--0:': { isDeleted: false, dataTime: 100 } },
    );
    resolveNativeMarketAssetId.mockImplementation(async ({ networkId }) =>
      networkId === 'xrp--0' ? 'xrp' : 'eth',
    );
    getCanonicalNativeWatchlistNetworkId.mockImplementation(
      async ({ assetId }) => (assetId === 'xrp' ? 'xrp--0' : 'evm--1'),
    );

    await expect(
      service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp, arbitrumEth],
      }),
    ).resolves.toEqual({
      migratedKeys: ['xrp--0:'],
      unresolvedKeys: ['evm--42161:'],
    });
    expect(getStored()).toEqual([
      assetListing('eth', 1),
      arbitrumEth,
      assetListing('xrp', 42),
    ]);
    expect(buildSyncItemByDBQuery).toHaveBeenCalledTimes(1);
    expect(buildSyncItemByDBQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        dbRecord: assetListing('xrp', 42),
        dataTime: 100,
        allowHistoricalTime: true,
        isDeleted: false,
      }),
    );

    // Existing listing is preserved without calling add again.
    const dup = createWatchlistService([
      assetListing('xrp', 5),
      legacyNative('xrp--0', 10),
    ]);
    dup.resolveNativeMarketAssetId.mockResolvedValue('xrp');
    dup.getCanonicalNativeWatchlistNetworkId.mockResolvedValue('xrp--0');
    await dup.service.migrateLegacyNativeWatchListItemsV2({
      items: [legacyNative('xrp--0', 10)],
    });
    expect(dup.addMarketWatchListV2).not.toHaveBeenCalled();
    expect(dup.buildSyncItemByDBQuery).not.toHaveBeenCalled();
    expect(dup.getStored()).toEqual([assetListing('xrp', 5)]);
  });

  it('does not resurrect concurrently removed items and preserves legacy items if write fails', async () => {
    const legacyXrp = legacyNative('xrp--0', 1);
    const removedRace = createWatchlistService([legacyXrp]);
    removedRace.resolveNativeMarketAssetId.mockImplementation(async () => {
      removedRace.setStored([]);
      return 'xrp';
    });
    removedRace.getCanonicalNativeWatchlistNetworkId.mockResolvedValue(
      'xrp--0',
    );
    await expect(
      removedRace.service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp],
      }),
    ).resolves.toEqual({ migratedKeys: [], unresolvedKeys: [] });
    expect(removedRace.getStored()).toEqual([]);

    const writeFail = createWatchlistService([legacyXrp]);
    writeFail.resolveNativeMarketAssetId.mockResolvedValue('xrp');
    writeFail.getCanonicalNativeWatchlistNetworkId.mockResolvedValue('xrp--0');
    writeFail.addMarketWatchListV2.mockRejectedValueOnce(
      new OneKeyLocalError('db write failed'),
    );
    await expect(
      writeFail.service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp],
      }),
    ).rejects.toThrow('db write failed');
    expect(writeFail.getStored()).toEqual([legacyXrp]);
  });

  it('marks unmapped native favorites unresolved while keeping transient failures retryable', async () => {
    const unknown = legacyNative('unknown--0');
    const flakyXrp = legacyNative('xrp--0');
    const { service, resolveNativeMarketAssetId, getStored } =
      createWatchlistService([unknown, flakyXrp]);
    resolveNativeMarketAssetId.mockImplementation(async ({ networkId }) => {
      if (networkId === 'unknown--0') return undefined;
      throw new OneKeyLocalError('offline');
    });

    await expect(
      service.migrateLegacyNativeWatchListItemsV2({
        items: [unknown, flakyXrp],
      }),
    ).resolves.toEqual({ migratedKeys: [], unresolvedKeys: ['unknown--0:'] });
    expect(getStored()).toEqual([unknown, flakyXrp]);
  });

  it('removes matching canonical legacy aliases on asset removal without removing L2 native favorites', async () => {
    const arbitrumEth = legacyNative('evm--42161', 3);
    const { service, getCanonicalNativeWatchlistNetworkId, getStored } =
      createWatchlistService([
        assetListing('xrp', 1),
        legacyNative('xrp--0', 2),
        assetListing('eth', 4),
        arbitrumEth,
      ]);
    getCanonicalNativeWatchlistNetworkId.mockImplementation(
      async ({ assetId }) => (assetId === 'xrp' ? 'xrp--0' : 'evm--1'),
    );

    await service.removeMarketWatchListV2({
      items: [assetListing('xrp'), assetListing('eth')],
      callerName: 'test',
    });
    expect(getStored()).toEqual([arbitrumEth]);
  });

  it('propagates removal to live migrated legacy Cloud Sync records including native aliases without creating spurious tombstones', async () => {
    const withLegacySync = createWatchlistService(
      [assetListing('xrp', 1), assetListing('btc', 2), assetListing('doge', 3)],
      {
        'xrp--0:': { isDeleted: false },
        'btc--0:native': { isDeleted: false },
      },
    );
    withLegacySync.getCanonicalNativeWatchlistNetworkId.mockImplementation(
      async ({ assetId }) => {
        if (assetId === 'xrp') return 'xrp--0';
        if (assetId === 'btc') return 'btc--0';
        return 'doge--0';
      },
    );

    await withLegacySync.service.removeMarketWatchListV2({
      items: [assetListing('xrp'), assetListing('btc'), assetListing('doge')],
      callerName: 'test',
    });

    const deletedKeys = withLegacySync.buildSyncItemByDBQuery.mock.calls.map(
      ([arg]: [{ dbRecord: IMarketWatchListItemV2 }]) =>
        getMarketWatchlistKey(arg.dbRecord),
    );
    expect(deletedKeys).toEqual([
      'asset:xrp',
      'asset:btc',
      'asset:doge',
      'xrp--0:',
      'btc--0:native',
    ]);

    // Synced alias cleanup skips re-expanding sibling aliases and preserves historical dataTime.
    const syncedCleanup = createWatchlistService([assetListing('btc', 1)], {
      'btc--0:native': { isDeleted: false, dataTime: 300 },
    });
    syncedCleanup.getCanonicalNativeWatchlistNetworkId.mockResolvedValue(
      'btc--0',
    );
    await syncedCleanup.service.removeMarketWatchListV2({
      items: [assetListing('btc')],
      skipExpandLegacyAliases: true,
      dataTime: 200,
      allowHistoricalTime: true,
      callerName: 'cloudSync_syncToSceneEachItem_legacyNativeAlias',
    });
    expect(syncedCleanup.buildSyncItemByDBQuery).toHaveBeenCalledTimes(1);
    expect(syncedCleanup.buildSyncItemByDBQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        dbRecord: assetListing('btc'),
        dataTime: 200,
        allowHistoricalTime: true,
        isDeleted: true,
      }),
    );
  });

  it('serializes migration writes with concurrent removals and skips tombstoned legacy sync items', async () => {
    const legacyXrp = legacyNative('xrp--0', 1);
    const tombstoned = createWatchlistService([legacyXrp], {
      'xrp--0:': { isDeleted: true, dataTime: 200 },
    });
    tombstoned.resolveNativeMarketAssetId.mockResolvedValue('xrp');
    tombstoned.getCanonicalNativeWatchlistNetworkId.mockResolvedValue('xrp--0');
    await expect(
      tombstoned.service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp],
      }),
    ).resolves.toEqual({ migratedKeys: [], unresolvedKeys: [] });
    expect(tombstoned.addMarketWatchListV2).not.toHaveBeenCalled();

    // A newer Cloud Sync deletion on the listing prevents local restoration while cleaning the legacy row.
    const deletedListing = createWatchlistService([legacyXrp], {
      'xrp--0:': { isDeleted: false, dataTime: 100 },
      'asset:xrp': { isDeleted: true, dataTime: 200 },
    });
    deletedListing.resolveNativeMarketAssetId.mockResolvedValue('xrp');
    deletedListing.getCanonicalNativeWatchlistNetworkId.mockResolvedValue(
      'xrp--0',
    );
    await expect(
      deletedListing.service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp],
      }),
    ).resolves.toEqual({ migratedKeys: ['xrp--0:'], unresolvedKeys: [] });
    expect(deletedListing.addMarketWatchListV2).not.toHaveBeenCalled();
    expect(deletedListing.getStored()).toEqual([]);

    const raced = createWatchlistService([legacyXrp]);
    raced.resolveNativeMarketAssetId.mockResolvedValue('xrp');
    raced.getCanonicalNativeWatchlistNetworkId.mockResolvedValue('xrp--0');
    let releaseAdd: (() => void) | undefined;
    const origAdd = raced.addMarketWatchListV2.getMockImplementation();
    raced.addMarketWatchListV2.mockImplementationOnce(async (args) => {
      await new Promise<void>((resolve) => {
        releaseAdd = resolve;
      });
      return origAdd?.(args);
    });
    const migrationPromise = raced.service.migrateLegacyNativeWatchListItemsV2({
      items: [legacyXrp],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const clearPromise = raced.service.clearAllMarketWatchListV2();
    releaseAdd?.();
    await Promise.all([migrationPromise, clearPromise]);
    expect(raced.getStored()).toEqual([]);
  });
});
