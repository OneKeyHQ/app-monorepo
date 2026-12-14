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
  initialCloudSyncItems: Record<string, { isDeleted?: boolean }> = {},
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
  it('migrates legacy native favorites locally without deleting legacy Cloud Sync records and dedupes listings', async () => {
    const legacyXrp = legacyNative('xrp--0', 42);
    const {
      service,
      resolveNativeMarketAssetId,
      buildSyncItemByDBQuery,
      getStored,
    } = createWatchlistService([legacyXrp]);
    resolveNativeMarketAssetId.mockResolvedValue('xrp');

    await expect(
      service.migrateLegacyNativeWatchListItemsV2({ items: [legacyXrp] }),
    ).resolves.toEqual({ migratedKeys: ['xrp--0:'], unresolvedKeys: [] });
    expect(getStored()).toEqual([assetListing('xrp', 42)]);
    expect(buildSyncItemByDBQuery).toHaveBeenCalledTimes(1);
    expect(buildSyncItemByDBQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        dbRecord: assetListing('xrp', 42),
        isDeleted: false,
      }),
    );

    // Existing listing is preserved without calling add again.
    const dup = createWatchlistService([
      assetListing('xrp', 5),
      legacyNative('xrp--0', 10),
    ]);
    dup.resolveNativeMarketAssetId.mockResolvedValue('xrp');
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
    await expect(
      removedRace.service.migrateLegacyNativeWatchListItemsV2({
        items: [legacyXrp],
      }),
    ).resolves.toEqual({ migratedKeys: [], unresolvedKeys: [] });
    expect(removedRace.getStored()).toEqual([]);

    const writeFail = createWatchlistService([legacyXrp]);
    writeFail.resolveNativeMarketAssetId.mockResolvedValue('xrp');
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

  it('propagates removal to a live migrated legacy Cloud Sync record without creating spurious tombstones', async () => {
    const withLegacySync = createWatchlistService(
      [assetListing('xrp', 1), assetListing('doge', 2)],
      { 'xrp--0:': { isDeleted: false } },
    );
    withLegacySync.getCanonicalNativeWatchlistNetworkId.mockImplementation(
      async ({ assetId }) => (assetId === 'xrp' ? 'xrp--0' : 'doge--0'),
    );

    await withLegacySync.service.removeMarketWatchListV2({
      items: [assetListing('xrp'), assetListing('doge')],
      callerName: 'test',
    });

    const deletedKeys = withLegacySync.buildSyncItemByDBQuery.mock.calls.map(
      ([arg]: [{ dbRecord: IMarketWatchListItemV2 }]) =>
        getMarketWatchlistKey(arg.dbRecord),
    );
    expect(deletedKeys).toEqual(['asset:xrp', 'asset:doge', 'xrp--0:']);
  });
});
