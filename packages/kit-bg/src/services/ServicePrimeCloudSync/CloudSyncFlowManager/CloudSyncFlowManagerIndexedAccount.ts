/* eslint-disable @typescript-eslint/no-unused-vars */

import { sha512 } from '@noble/hashes/sha512';
import { isNil } from 'lodash';

import {
  WALLET_TYPE_HW,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import type {
  ICloudSyncKeyInfoIndexedAccount,
  ICloudSyncPayloadIndexedAccount,
  ICloudSyncTargetIndexedAccount,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import cloudSyncItemBuilder from '../cloudSyncItemBuilder';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type {
  IDBCloudSyncItem,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
} from '../../../dbs/local/types';

export class CloudSyncFlowManagerIndexedAccount extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.IndexedAccount,
  IDBIndexedAccount
> {
  override dataType = EPrimeCloudSyncDataType.IndexedAccount as any;

  override removeSyncItemIfServerDeleted = true;

  override async buildSyncItem(
    params: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.IndexedAccount,
        IDBIndexedAccount
      >['buildSyncItem']
    >[0],
  ): Promise<IDBCloudSyncItem | undefined> {
    // All IndexedAccount mutations converge into the owning wallet's
    // wallet-accounts-v4 aggregate bundle; never double-write scattered
    // IndexedAccount records (OK-69412).
    const accountManager =
      this.backgroundApi?.servicePrimeCloudSync?.syncManagers?.account;
    if (
      typeof accountManager?.buildWalletAccountsV4ItemForIndexedAccountMutation !==
      'function'
    ) {
      return undefined;
    }
    const wallet =
      params.target.wallet ??
      (params.target.indexedAccount.walletId
        ? await this.backgroundApi.localDb.getWalletSafe({
            walletId: params.target.indexedAccount.walletId,
          })
        : undefined);
    if (!wallet) return undefined;
    return accountManager.buildWalletAccountsV4ItemForIndexedAccountMutation({
      indexedAccount: params.target.indexedAccount,
      wallet,
      isDeleted: Boolean(params.isDeleted),
      syncCredential: params.syncCredential,
      dataTime: params.dataTime,
      allowHistoricalTime: params.allowHistoricalTime,
      existingDataTime: params.existingDataTime,
      preserveUndefinedDataTime: params.preserveUndefinedDataTime,
      dataTimeScope: params.dataTimeScope,
    });
  }

  override async buildInitSyncDBItems(
    _params?: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.IndexedAccount,
        IDBIndexedAccount
      >['buildInitSyncDBItems']
    >[0],
  ): Promise<IDBCloudSyncItem[]> {
    // IndexedAccount records are packed into wallet-accounts-v4 by
    // CloudSyncFlowManagerAccount.buildInitSyncDBItems.
    return [];
  }

  override async _buildInitSyncDBItems(
    _params?: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.IndexedAccount,
        IDBIndexedAccount
      >['_buildInitSyncDBItems']
    >[0],
  ): Promise<IDBCloudSyncItem[]> {
    return [];
  }

  override async isSupportSync(
    target: ICloudSyncTargetIndexedAccount,
  ): Promise<boolean> {
    const { indexedAccount, wallet } = target;

    if (wallet?.xfp && accountUtils.isValidWalletXfp({ xfp: wallet.xfp })) {
      return true;
    }
    return false;
  }

  override async buildSyncRawKey({
    target,
  }: {
    target: ICloudSyncTargetIndexedAccount;
  }): Promise<string> {
    const { wallet, indexedAccount } = target;

    // const { rawKey } = cloudSyncItemBuilder.buildWalletSyncKey({
    //   dataType: EPrimeCloudSyncDataType.IndexedAccount,
    //   wallet,
    //   dbDevice,
    //   accountIndex: indexedAccount.index,
    // });
    // return rawKey;

    const accountIndex = indexedAccount.index;

    if (!wallet) {
      throw new OneKeyLocalError(
        'buildWalletSyncKey ERROR: wallet is required',
      );
    }
    const { xfp: walletXfp } = wallet;

    if (!walletXfp) {
      throw new OneKeyLocalError(
        'buildWalletSyncKey ERROR: walletXfp is required',
      );
    }
    if (isNil(accountIndex)) {
      throw new OneKeyLocalError(
        'buildWalletSyncKey ERROR: accountIndex is required',
      );
    }

    const rawKey = [walletXfp, accountIndex.toString()].join('__');
    return rawKey;
  }

  override async buildSyncPayload({
    target,
    callerName,
  }: {
    target: ICloudSyncTargetIndexedAccount;
    callerName?: string;
  }): Promise<ICloudSyncPayloadIndexedAccount> {
    const { wallet, indexedAccount } = target;
    const {
      // because the name of indexedAccount needs to be shared between software and hardware wallets with the same mnemonic, so use xfp to identify
      xfp: walletXfp,
      // hash: hdWalletHash, // do NOT use hash
      type: walletType,
      passphraseState = '',
    } = wallet ?? {};

    if (!walletXfp) {
      throw new OneKeyLocalError(
        'buildSyncPayload ERROR: walletXfp is required',
      );
    }
    if (isNil(indexedAccount.index)) {
      throw new OneKeyLocalError(
        'buildSyncPayload ERROR: accountIndex is required',
      );
    }

    console.log(
      'CloudSyncFlowManagerIndexedAccount buildSyncKeyAndPayload',
      callerName,
      indexedAccount,
    );

    return {
      name: indexedAccount.name,
      index: indexedAccount.index,
      walletXfp,
      //
      // walletType,
      // walletHash,
      // hwDeviceId: dbDevice?.deviceId,
      // passphraseState,
    };
  }

  override async syncToSceneEachItem(params: {
    item?: IDBCloudSyncItem;
    target: ICloudSyncTargetIndexedAccount;
    payload: ICloudSyncPayloadIndexedAccount;
  }): Promise<boolean> {
    const { target, payload } = params;
    await this.backgroundApi.serviceAccount.setUniversalIndexedAccountName({
      indexedAccountId: undefined,
      cloudSyncSource: params.item,
      index: payload.index,
      walletXfp: payload?.walletXfp,
      name: payload.name,
      // avoid infinite loop sync
      skipSaveLocalSyncItem: true,
      skipEventEmit: true,
    });
    return true;
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadIndexedAccount;
  }): Promise<IDBIndexedAccount | undefined> {
    const { walletXfp, index } = params.payload;
    const wallets = await this.backgroundApi.localDb.getWalletsByXfp({
      xfp: walletXfp,
    });
    if (!wallets.length) {
      return undefined;
    }
    // One same-xfp wallet can be missing this index while another already has
    // it. Any existing target is sufficient for the universal-name replay.
    for (const wallet of wallets) {
      const indexedAccountId = accountUtils.buildIndexedAccountId({
        walletId: wallet.id,
        index,
      });
      const account = await this.backgroundApi.localDb.getIndexedAccountSafe({
        id: indexedAccountId,
      });
      if (account) return account;
    }
    return undefined;
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadIndexedAccount;
  }): Promise<ICloudSyncTargetIndexedAccount | undefined> {
    return this.baseBuildSyncTargetByPayload(params);
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IDBIndexedAccount;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetIndexedAccount> {
    const { dbRecord: indexedAccount } = params;
    let wallet: IDBWallet | undefined;
    if (indexedAccount.id) {
      wallet = await this.backgroundApi.localDb.getWalletByIndexedAccountId({
        indexedAccountId: indexedAccount.id,
      });
    }
    return {
      targetId: indexedAccount.id,
      dataType: EPrimeCloudSyncDataType.IndexedAccount,
      indexedAccount,
      wallet: wallet && {
        ...wallet,
        name: wallet?.name,
        avatarInfo: wallet?.avatarInfo,
      },
    };
  }
}
