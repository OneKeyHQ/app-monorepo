import { cloneDeep } from 'lodash';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IAddressItem } from '@onekeyhq/shared/types/addressBook';
import type {
  ICloudSyncPayloadAddressBook,
  ICloudSyncTargetAddressBook,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import { buildMinimalAddressBookTombstone } from '../cloudSyncPayloadSanitizer';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type { IDBCloudSyncItem, IDBDevice } from '../../../dbs/local/types';

export class CloudSyncFlowManagerAddressBook extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.AddressBook,
  IAddressItem
> {
  override dataType = EPrimeCloudSyncDataType.AddressBook as any;

  override removeSyncItemIfServerDeleted = false;

  override async buildSyncRawKey(params: {
    target: ICloudSyncTargetAddressBook;
  }): Promise<string> {
    const { address, networkId } = params.target.addressBookItem;
    const networkImpl = networkUtils.getNetworkImplOrNetworkId({
      networkId,
    });

    return Promise.resolve(
      [
        networkImpl || 'unknown-network',
        `address:${address?.toLowerCase()}`,
      ].join('__'),
    );
  }

  override async buildSyncPayload({
    target,
    _callerName,
    isDeleted,
  }: {
    target: ICloudSyncTargetAddressBook;
    _callerName?: string;
    isDeleted?: boolean;
  }): Promise<ICloudSyncPayloadAddressBook> {
    const { addressBookItem } = target;
    const networkImpl: string = networkUtils.getNetworkImpl({
      networkId: addressBookItem.networkId,
    });
    if (isDeleted) {
      return Promise.resolve(
        buildMinimalAddressBookTombstone(networkImpl, addressBookItem),
      );
    }
    return Promise.resolve({
      networkImpl,
      addressBookItem: {
        ...cloneDeep(addressBookItem),
        id: '', // id is local uuid, should not be sync
      },
    });
  }

  override async isSupportSync(
    _target: ICloudSyncTargetAddressBook,
  ): Promise<boolean> {
    return true;
  }

  override async syncToSceneEachItem(params: {
    item: IDBCloudSyncItem;
    target: ICloudSyncTargetAddressBook;
    payload: ICloudSyncPayloadAddressBook;
  }): Promise<boolean> {
    const { payload, item } = params;

    const existingAddressBookItem =
      await this.backgroundApi.serviceAddressBook.findItem({
        networkImpl: payload.networkImpl,
        address: payload.addressBookItem.address,
      });

    if (item.isDeleted) {
      if (existingAddressBookItem) {
        await this.backgroundApi.serviceAddressBook.removeItemFn(
          existingAddressBookItem,
          {
            // avoid infinite loop sync
            skipSaveLocalSyncItem: true,
            skipEventEmit: true,
          },
        );
      }
    } else {
      if (existingAddressBookItem) {
        await this.backgroundApi.serviceAddressBook.updateItemFn(
          {
            ...existingAddressBookItem,
            ...payload.addressBookItem,
            id: existingAddressBookItem.id,
          },
          {
            // avoid infinite loop sync
            skipSaveLocalSyncItem: true,
            skipEventEmit: true,
          },
        );
      }
      if (!existingAddressBookItem) {
        await this.backgroundApi.serviceAddressBook.addItemFn(
          payload.addressBookItem,
          {
            // avoid infinite loop sync
            skipSaveLocalSyncItem: true,
            skipEventEmit: true,
          },
        );
      }
    }

    return true;
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadAddressBook;
  }): Promise<IAddressItem | undefined> {
    const { payload } = params;
    const item = await this.backgroundApi.serviceAddressBook.findItem({
      networkImpl: payload.networkImpl,
      address: payload.addressBookItem.address,
    });
    return cloneDeep(item);
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IAddressItem;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetAddressBook> {
    return {
      targetId: params.dbRecord.id || '',
      dataType: EPrimeCloudSyncDataType.AddressBook,
      addressBookItem: cloneDeep(params.dbRecord),
    };
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadAddressBook;
  }): Promise<ICloudSyncTargetAddressBook | undefined> {
    const { payload } = params;

    return {
      targetId: '', // id is local uuid, should not be sync
      dataType: EPrimeCloudSyncDataType.AddressBook,
      addressBookItem: {
        ...cloneDeep(payload.addressBookItem),
        id: '', // id is local uuid, should not be sync
      },
    };
  }
}
