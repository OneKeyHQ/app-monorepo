import { cloneDeep } from 'lodash';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import type { IBrowserBookmark } from '@onekeyhq/shared/types/discovery';
import type {
  ICloudSyncCredential,
  ICloudSyncPayloadBrowserBookmark,
  ICloudSyncTargetBrowserBookmark,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import simpleDb from '../../../dbs/simple/simpleDb';
import {
  buildMinimalBrowserBookmarkTombstone,
  isUnsanitizedCloudSyncLogoUrl,
  sanitizeBrowserBookmarkForCloudSync,
} from '../cloudSyncPayloadSanitizer';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type { IDBCloudSyncItem, IDBDevice } from '../../../dbs/local/types';

export class CloudSyncFlowManagerBrowserBookmark extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.BrowserBookmark,
  IBrowserBookmark
> {
  override dataType = EPrimeCloudSyncDataType.BrowserBookmark as any;

  override removeSyncItemIfServerDeleted = false;

  override async buildSyncRawKey(params: {
    target: ICloudSyncTargetBrowserBookmark;
  }): Promise<string> {
    return Promise.resolve(params.target.bookmark.url);
  }

  override async buildSyncPayload({
    target,
    _callerName,
    isDeleted,
  }: {
    target: ICloudSyncTargetBrowserBookmark;
    _callerName?: string;
    isDeleted?: boolean;
  }): Promise<ICloudSyncPayloadBrowserBookmark> {
    const { bookmark } = target;
    if (isDeleted) {
      return Promise.resolve(buildMinimalBrowserBookmarkTombstone(bookmark));
    }
    return Promise.resolve(
      sanitizeBrowserBookmarkForCloudSync(cloneDeep(bookmark)),
    );
  }

  override async isSupportSync(
    _target: ICloudSyncTargetBrowserBookmark,
  ): Promise<boolean> {
    return true;
  }

  override async syncToSceneEachItem(params: {
    isCurrent?: () => boolean;
    localOnly?: boolean;
    syncCredential?: ICloudSyncCredential;
    item: IDBCloudSyncItem;
    target: ICloudSyncTargetBrowserBookmark;
    payload: ICloudSyncPayloadBrowserBookmark;
  }): Promise<boolean> {
    const { payload, item } = params;
    const needsLogoSanitize =
      !item.isDeleted && isUnsanitizedCloudSyncLogoUrl(payload.logo);
    const sanitized = sanitizeBrowserBookmarkForCloudSync({
      title: payload.title,
      url: payload.url,
      logo: payload.logo ?? undefined,
      sortIndex: payload.sortIndex,
    });
    await this.backgroundApi.serviceDiscovery.setBrowserBookmarks({
      isRemove: item.isDeleted,
      bookmarks: [sanitized],
      // avoid infinite loop sync
      skipSaveLocalSyncItem: true,
      skipEventEmit: true,
    });
    if (needsLogoSanitize) {
      this.scheduleSanitizedRewrite({
        target: {
          targetId: sanitized.url,
          dataType: EPrimeCloudSyncDataType.BrowserBookmark,
          bookmark: sanitized,
        },
        sourceItem: item,
        localOnly: params.localOnly,
        syncCredential: params.syncCredential,
        isCurrent: params.isCurrent,
      });
    }
    return true;
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadBrowserBookmark;
  }): Promise<IBrowserBookmark | undefined> {
    const { payload } = params;
    const bookmark = await simpleDb.browserBookmarks.getBookmark({
      url: payload.url,
    });
    return cloneDeep(bookmark);
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IBrowserBookmark;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetBrowserBookmark> {
    return {
      targetId: params.dbRecord.url,
      dataType: EPrimeCloudSyncDataType.BrowserBookmark,
      bookmark: cloneDeep(params.dbRecord),
    };
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadBrowserBookmark;
  }): Promise<ICloudSyncTargetBrowserBookmark | undefined> {
    return {
      targetId: params.payload.url,
      dataType: EPrimeCloudSyncDataType.BrowserBookmark,
      bookmark: cloneDeep(params.payload),
    };
  }
}
