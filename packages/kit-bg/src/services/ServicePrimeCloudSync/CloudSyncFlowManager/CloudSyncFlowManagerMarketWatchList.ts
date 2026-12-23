import { Semaphore } from 'async-mutex';
import { cloneDeep } from 'lodash';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  getMarketWatchlistKey,
  isLegacyNativeFavorite,
  isValidMarketWatchlistItem,
} from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type {
  ICloudSyncPayloadMarketWatchList,
  ICloudSyncTargetMarketWatchList,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import { buildMinimalMarketWatchListTombstone } from '../cloudSyncPayloadSanitizer';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type { IDBCloudSyncItem, IDBDevice } from '../../../dbs/local/types';

function buildItemKey(item: IMarketWatchListItemV2) {
  if (item.assetId || item.stockId) return getMarketWatchlistKey(item);
  if (item.perpsCoin) {
    return `perps_${item.perpsCoin}`;
  }
  return [
    item.chainId,
    normalizeTokenContractAddress({
      networkId: item.chainId,
      contractAddress: item.contractAddress,
    }) || '',
  ].join('_');
}

export class CloudSyncFlowManagerMarketWatchList extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.MarketWatchList,
  IMarketWatchListItemV2
> {
  override dataType = EPrimeCloudSyncDataType.MarketWatchList as any;

  override removeSyncItemIfServerDeleted = false;

  override async buildSyncRawKey(params: {
    target: ICloudSyncTargetMarketWatchList;
  }): Promise<string> {
    return Promise.resolve(buildItemKey(params.target.watchListItem));
  }

  override async buildSyncPayload({
    target,
    _callerName,
    isDeleted,
  }: {
    target: ICloudSyncTargetMarketWatchList;
    _callerName?: string;
    isDeleted?: boolean;
  }): Promise<ICloudSyncPayloadMarketWatchList> {
    const { watchListItem } = target;
    if (isDeleted) {
      return Promise.resolve(
        buildMinimalMarketWatchListTombstone(watchListItem),
      );
    }
    return Promise.resolve(cloneDeep(watchListItem));
  }

  override async isSupportSync(
    _target: ICloudSyncTargetMarketWatchList,
  ): Promise<boolean> {
    return true;
  }

  syncToSceneMutex = new Semaphore(1);

  private async removeMigratedAssetListingForDeletedLegacyNative({
    item,
    watchListItem,
  }: {
    item: IDBCloudSyncItem;
    watchListItem: IMarketWatchListItemV2;
  }): Promise<boolean> {
    const serviceMarket = this.backgroundApi.serviceMarket;
    if (
      !isLegacyNativeFavorite(watchListItem) ||
      typeof serviceMarket?.resolveNativeMarketAssetId !== 'function' ||
      typeof serviceMarket?.getCanonicalNativeWatchlistNetworkId !== 'function'
    ) {
      return true;
    }
    try {
      const currentWatchList =
        await this.backgroundApi.serviceMarketV2.getMarketWatchListV2();
      if (
        !(currentWatchList?.data ?? []).some((entry) => Boolean(entry.assetId))
      ) {
        return true;
      }
      const assetId = await serviceMarket.resolveNativeMarketAssetId({
        networkId: watchListItem.chainId,
      });
      if (!assetId) return true;
      const canonicalNetworkId =
        await serviceMarket.getCanonicalNativeWatchlistNetworkId({ assetId });
      if (canonicalNetworkId !== watchListItem.chainId) return true;

      const listingIdentity: IMarketWatchListItemV2 = {
        chainId: '',
        contractAddress: '',
        assetId,
      };
      const existingListing =
        await this.backgroundApi.serviceMarketV2.getMarketWatchListItemV2(
          listingIdentity,
        );
      if (!existingListing) return true;

      // Preserve a migrated listing if it was starred after the legacy chain deletion.
      if (
        item.dataTime &&
        typeof this.backgroundApi.localDb?.getSyncItemSafe === 'function' &&
        typeof this.buildSyncKeyInfo === 'function'
      ) {
        const listingTarget = await this.buildSyncTargetByDBQuery({
          dbRecord: existingListing,
        });
        const listingKeyInfo = await this.buildSyncKeyInfo({
          target: listingTarget,
        });
        const listingSyncItem = listingKeyInfo?.key
          ? await this.backgroundApi.localDb.getSyncItemSafe({
              id: listingKeyInfo.key,
            })
          : undefined;
        if (
          listingSyncItem?.dataTime &&
          listingSyncItem.dataTime > item.dataTime
        ) {
          return true;
        }
      }

      await this.backgroundApi.serviceMarketV2.removeMarketWatchListV2({
        items: [existingListing],
        skipExpandLegacyAliases: true,
        skipEventEmit: true,
        ...(item.dataTime !== undefined
          ? { dataTime: item.dataTime, allowHistoricalTime: true }
          : undefined),
        callerName: 'cloudSync_syncToSceneEachItem_legacyNativeAlias',
      });
      const remainingListing =
        await this.backgroundApi.serviceMarketV2.getMarketWatchListItemV2(
          listingIdentity,
        );
      return !remainingListing;
    } catch (error) {
      defaultLogger.app?.error?.log(
        `[CloudSyncFlowManagerMarketWatchList] removeMigratedAssetListingForDeletedLegacyNative failed (${watchListItem.chainId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }

  override async syncToSceneEachItem(params: {
    item: IDBCloudSyncItem;
    target: ICloudSyncTargetMarketWatchList;
    payload: ICloudSyncPayloadMarketWatchList;
  }): Promise<boolean> {
    return this.syncToSceneMutex.runExclusive(async () => {
      const { payload, item } = params;

      const isPerps = !!payload.perpsCoin;

      // Skip invalid non-perps items with empty chainId to avoid infinite sync retry
      if (!isValidMarketWatchlistItem(payload)) {
        return true;
      }

      const contractAddress =
        isPerps || payload.assetId || payload.stockId
          ? ''
          : normalizeTokenContractAddress({
              networkId: payload.chainId,
              contractAddress: payload.contractAddress,
            }) || '';

      const watchListItem: IMarketWatchListItemV2 = {
        chainId: payload.chainId,
        contractAddress,
        isNative: payload.isNative,
        sortIndex: payload.sortIndex,
        perpsCoin: payload.perpsCoin,
        assetId: payload.assetId,
        stockId: payload.stockId,
      };
      if (item.isDeleted) {
        defaultLogger.cloudSync.market.removeWatchList(watchListItem);
        await this.backgroundApi.serviceMarketV2.removeMarketWatchListV2({
          items: [
            isPerps
              ? {
                  chainId: '',
                  contractAddress: '',
                  perpsCoin: payload.perpsCoin,
                  assetId: payload.assetId,
                  stockId: payload.stockId,
                }
              : watchListItem,
          ],
          skipSaveLocalSyncItem: true,
          skipEventEmit: true,
          callerName: 'cloudSync_syncToSceneEachItem',
        });
        const aliasCleanupSucceeded =
          await this.removeMigratedAssetListingForDeletedLegacyNative({
            item,
            watchListItem,
          });
        const removedItemExists =
          await this.backgroundApi.serviceMarketV2.getMarketWatchListItemV2({
            chainId: payload.chainId,
            contractAddress,
            perpsCoin: payload.perpsCoin,
            assetId: payload.assetId,
            stockId: payload.stockId,
          });
        return aliasCleanupSucceeded && !removedItemExists;
      }
      defaultLogger.cloudSync.market.addWatchList(watchListItem);
      await this.backgroundApi.serviceMarketV2.addMarketWatchListV2({
        watchList: [watchListItem],
        skipSaveLocalSyncItem: true,
        skipEventEmit: true,
        callerName: 'cloudSync_syncToSceneEachItem',
      });
      const addedItemExists =
        await this.backgroundApi.serviceMarketV2.getMarketWatchListItemV2({
          chainId: payload.chainId,
          contractAddress,
          perpsCoin: payload.perpsCoin,
          assetId: payload.assetId,
          stockId: payload.stockId,
        });
      return !!addedItemExists;
    });
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadMarketWatchList;
  }): Promise<IMarketWatchListItemV2 | undefined> {
    const { payload } = params;
    const watchList =
      await this.backgroundApi.serviceMarketV2.getMarketWatchListV2();
    const result = watchList.data.find(
      (entry) =>
        getMarketWatchlistKey(entry) === getMarketWatchlistKey(payload),
    );
    return cloneDeep(result);
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IMarketWatchListItemV2;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetMarketWatchList> {
    return {
      targetId: buildItemKey(params.dbRecord),
      dataType: EPrimeCloudSyncDataType.MarketWatchList,
      watchListItem: cloneDeep(params.dbRecord),
    };
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadMarketWatchList;
  }): Promise<ICloudSyncTargetMarketWatchList | undefined> {
    const { payload } = params;
    return {
      targetId: buildItemKey(payload),
      dataType: EPrimeCloudSyncDataType.MarketWatchList,
      watchListItem: cloneDeep(payload),
    };
  }
}
