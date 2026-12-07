import {
  DEV_UNKNOWN_AVATAR_DEVICE_ID,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { resolveQrWalletDeviceType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  ICloudSyncCredential,
  ICloudSyncDBRecords,
  ICloudSyncPayloadQrWallet,
  ICloudSyncTargetQrWallet,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import {
  extractQrWalletAirGapAccounts,
  isCustomQrWalletAvatar,
  isEligibleSyncedQrWallet,
  mergeQrWalletAirGapAccounts,
  parseQrDeviceFeaturesJson,
  parseWalletAvatarJson,
  serializeQrWalletAirGapAccounts,
} from '../qrWalletSyncUtils';

import {
  CloudSyncFlowManagerBase,
  type IWalletNameDeferredObserver,
} from './CloudSyncFlowManagerBase';

import type {
  IDBCloudSyncItem,
  IDBDevice,
  IDBWallet,
} from '../../../dbs/local/types';

export {
  extractQrWalletAirGapAccounts,
  isCustomQrWalletAvatar,
  isEligibleSyncedQrWallet,
  mergeQrWalletAirGapAccounts,
  parseQrDeviceFeaturesJson,
  parseQrWalletAirGapAccountsRaw,
  parseWalletAvatarJson,
  serializeQrWalletAirGapAccounts,
  type IQrWalletSceneApplyOutcome,
} from '../qrWalletSyncUtils';

type IQrWalletSceneSyncContext = {
  syncCredential: ICloudSyncCredential | undefined;
  localOnly: boolean | undefined;
  onQrWalletsMaterialized?: (walletIds: string[]) => void;
  onQrWalletsChanged?: () => void;
};

export class CloudSyncFlowManagerQrWallet extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.QrWallet,
  IDBWallet
> {
  override dataType = EPrimeCloudSyncDataType.QrWallet as const;

  // Retain tombstones so removed QR wallets cannot resurrect on replay or init.
  override removeSyncItemIfServerDeleted = false;

  // Per-invocation read-only context attached only to a throwaway Object.create(this)
  // delegate inside syncToScene(), keeping the singleton manager stateless.
  private readonly scopedSceneContext?: IQrWalletSceneSyncContext;

  override async isSupportSync(
    target: ICloudSyncTargetQrWallet,
  ): Promise<boolean> {
    return isEligibleSyncedQrWallet({
      wallet: target.wallet,
      dbDevice: target.dbDevice,
      requireDevice: true,
    });
  }

  override async buildSyncRawKey({
    target,
  }: {
    target: ICloudSyncTargetQrWallet;
  }): Promise<string> {
    const { wallet, dbDevice } = target;
    const keyInfo = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: dbDevice?.deviceType,
      deviceName: dbDevice?.name,
      rawDeviceId: dbDevice?.deviceId,
      passphraseState: wallet.passphraseState,
    });
    return keyInfo.rawKeyBody;
  }

  override async buildSyncPayload({
    target,
  }: {
    target: ICloudSyncTargetQrWallet;
  }): Promise<ICloudSyncPayloadQrWallet> {
    const { wallet, dbDevice } = target;
    const deviceType = resolveQrWalletDeviceType({
      deviceName: dbDevice?.name,
      deviceType: dbDevice?.deviceType,
    });
    const features =
      dbDevice?.featuresInfo ?? parseQrDeviceFeaturesJson(dbDevice?.features);
    const avatarInfo =
      wallet.avatarInfo ?? parseWalletAvatarJson(wallet.avatar);
    const airGapAccounts = mergeQrWalletAirGapAccounts(
      [],
      extractQrWalletAirGapAccounts(wallet),
    );
    const normalizedFirstEvm =
      typeof wallet.firstEvmAddress === 'string' &&
      /^0x[\da-f]{40}$/i.test(wallet.firstEvmAddress)
        ? wallet.firstEvmAddress.toLowerCase()
        : undefined;

    return {
      qrDevice: {
        deviceId: dbDevice?.deviceId || '',
        deviceType,
        name: dbDevice?.name || 'OneKey Pro',
        ...(features && Object.keys(features).length > 0 ? { features } : {}),
      },
      wallet: {
        xfp: wallet.xfp || '',
        ...(wallet.passphraseState
          ? { passphraseState: wallet.passphraseState }
          : {}),
        name: wallet.name,
        ...(avatarInfo ? { avatar: avatarInfo } : {}),
        isCustomAvatar: isCustomQrWalletAvatar(avatarInfo),
        ...(normalizedFirstEvm ? { firstEvmAddress: normalizedFirstEvm } : {}),
        ...(wallet.firmwareTypeAtCreated
          ? { firmwareTypeAtCreated: wallet.firmwareTypeAtCreated }
          : {}),
        airGapAccounts,
      },
    };
  }

  override async buildSyncItem(
    params: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.QrWallet,
        IDBWallet
      >['buildSyncItem']
    >[0],
  ): Promise<IDBCloudSyncItem | undefined> {
    if (!params.isDeleted) {
      return super.buildSyncItem({
        ...params,
        ...(params.dataTime === PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME
          ? { allowHistoricalTime: true }
          : {}),
      });
    }
    if (!(await this.isSupportSync(params.target))) {
      return undefined;
    }
    try {
      const { key, rawKey, dataType, payload } =
        await this.buildSyncKeyAndPayload({
          target: params.target,
          callerName: 'buildSyncItem',
        });
      const finalDataTime =
        params.preserveUndefinedDataTime && params.dataTime === undefined
          ? undefined
          : await this.backgroundApi.servicePrimeCloudSync.getCloudSyncDataTime(
              {
                syncItemKey: params.dataTimeScope
                  ? `${params.dataTimeScope}:${key}`
                  : key,
                existingDataTime: params.existingDataTime,
                explicitHistoricalTime: params.dataTime,
                allowHistoricalTime: params.allowHistoricalTime,
              },
            );
      // Bind deletion intent and version inside the authenticated GCM payload.
      const tombstonePayload: ICloudSyncPayloadQrWallet = {
        ...payload,
        isDeleted: true,
        ...(typeof finalDataTime === 'number'
          ? { deletedAt: finalDataTime }
          : {}),
      };
      const item = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
        key,
        rawDataJson: {
          rawKey,
          payload: tombstonePayload,
          dataType,
        },
        syncCredential: params.syncCredential,
        dataTime: finalDataTime,
      });
      item.localSceneUpdated = true;
      item.serverUploaded = false;
      item.isDeleted = true;
      if (item.data) {
        item.rawData = '';
      }
      return item;
    } catch (error) {
      console.error('buildSyncItem error', error);
      return undefined;
    }
  }

  override async syncToScene({
    syncCredential,
    items,
    forceSync,
    isCurrent,
    localOnly,
    onWalletNameHistoryDeferred,
    onQrWalletsMaterialized,
    onQrWalletsChanged,
  }: {
    syncCredential: ICloudSyncCredential | undefined;
    items: IDBCloudSyncItem[];
    forceSync?: boolean;
    isCurrent?: () => boolean;
    localOnly?: boolean;
    onWalletNameHistoryDeferred?: IWalletNameDeferredObserver;
    onQrWalletsMaterialized?: (walletIds: string[]) => void;
    onQrWalletsChanged?: () => void;
  }) {
    const scopedManager = Object.assign(
      Object.create(this) as CloudSyncFlowManagerQrWallet,
      {
        scopedSceneContext: {
          syncCredential,
          localOnly,
          onQrWalletsMaterialized,
          onQrWalletsChanged,
        },
      },
    );
    await super.syncToScene.call(scopedManager, {
      syncCredential,
      items,
      forceSync,
      isCurrent,
      localOnly,
      onWalletNameHistoryDeferred,
    });
  }

  override async syncToSceneEachItem(params: {
    isCurrent?: () => boolean;
    onWalletNameHistoryDeferred?: IWalletNameDeferredObserver;
    item: IDBCloudSyncItem;
    target: ICloudSyncTargetQrWallet;
    payload: ICloudSyncPayloadQrWallet;
  }): Promise<boolean> {
    const { item, payload, isCurrent } = params;
    if (isCurrent && !isCurrent()) {
      return false;
    }

    const outcome = await this.backgroundApi.localDb.applyCloudSyncQrWalletItem(
      {
        item,
        payload,
        isCurrent,
      },
    );
    if (!outcome) {
      return false;
    }

    if (
      !item.isDeleted &&
      item.serverUploaded &&
      outcome.updatedWalletId &&
      outcome.previousWalletName?.trim() &&
      outcome.previousWalletName !== payload.wallet.name
    ) {
      const retainedWalletId = outcome.updatedWalletId;
      const retainedName = outcome.previousWalletName;
      await resolveBeforeTimeout(
        Promise.resolve().then(() =>
          this.backgroundApi.simpleDb?.changeHistory?.retainWalletName({
            walletId: retainedWalletId,
            name: retainedName,
          }),
        ),
        1500,
      ).catch((error) => errorUtils.autoPrintErrorIgnore(error));
    }

    if (
      !item.isDeleted &&
      outcome.mergedExtraAirGapAccounts &&
      outcome.updatedWalletId &&
      this.scopedSceneContext?.syncCredential &&
      !this.scopedSceneContext.localOnly
    ) {
      if (isCurrent && !isCurrent()) {
        return false;
      }
      const activeCredential = this.scopedSceneContext.syncCredential;
      const mergedWallet = await this.backgroundApi.localDb.getWalletSafe({
        walletId: outcome.updatedWalletId,
      });
      if (
        mergedWallet &&
        !mergedWallet.isMocked &&
        (!isCurrent || isCurrent())
      ) {
        const mergedTarget = await this.buildSyncTargetByDBQuery({
          dbRecord: mergedWallet,
        });
        const baseTime = item.dataTime ?? 0;
        let reuploadItem = await this.buildSyncItem({
          target: mergedTarget,
          syncCredential: activeCredential,
          isDeleted: false,
          dataTime: undefined,
          existingDataTime: baseTime || undefined,
        });
        if (reuploadItem && (reuploadItem.dataTime ?? 0) <= baseTime) {
          reuploadItem = await this.buildSyncItem({
            target: mergedTarget,
            syncCredential: activeCredential,
            isDeleted: false,
            dataTime: baseTime + 1,
            allowHistoricalTime: true,
            existingDataTime: baseTime,
          });
        }
        if (
          reuploadItem?.data &&
          (reuploadItem.dataTime ?? 0) > baseTime &&
          (!isCurrent || isCurrent())
        ) {
          reuploadItem.localSceneUpdated = true;
          reuploadItem.serverUploaded = false;
          await this.backgroundApi.localDb.commitMergedQrWalletSyncItem({
            rawDeviceId: payload.qrDevice.deviceId,
            walletId: outcome.updatedWalletId,
            expectedSourceItemId: item.id,
            expectedSourceDataTime: baseTime,
            reuploadItem,
            isCurrent,
          });
        }
      }
    }

    if (outcome.removedWalletIds.length) {
      for (const removedWalletId of outcome.removedWalletIds) {
        try {
          await this.backgroundApi.serviceDApp?.removeDappConnectionAfterWalletRemove(
            {
              walletId: removedWalletId,
            },
          );
        } catch (error) {
          errorUtils.autoPrintErrorIgnore(error);
        }
        void this.backgroundApi.serviceAccount?.cleanupOrphanedHyperLiquidAgentCredentials?.(
          {
            walletId: removedWalletId,
          },
        );
      }
    }

    if (outcome.changed) {
      this.scopedSceneContext?.onQrWalletsChanged?.();
    }
    if (outcome.materializedWalletIds.length > 0) {
      this.scopedSceneContext?.onQrWalletsMaterialized?.(
        outcome.materializedWalletIds,
      );
    }
    return true;
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadQrWallet;
  }): Promise<IDBWallet | undefined> {
    const { payload } = params;
    if (!payload?.qrDevice?.deviceId) {
      return undefined;
    }
    const device = await this.backgroundApi.localDb.getDeviceByQuery({
      featuresDeviceId: payload.qrDevice.deviceId,
    });
    if (!device?.id) {
      return undefined;
    }
    const { wallets } = await this.backgroundApi.localDb.getAllWallets();
    const passphraseState = payload.wallet.passphraseState || '';
    return wallets.find((w) => {
      if (w.type !== WALLET_TYPE_QR || w.associatedDevice !== device.id) {
        return false;
      }
      if ((w.passphraseState || '') !== passphraseState) {
        return false;
      }
      if (passphraseState && w.xfp && payload.wallet.xfp) {
        return w.xfp === payload.wallet.xfp;
      }
      return true;
    });
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IDBWallet;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetQrWallet> {
    const { dbRecord: wallet, allDevices } = params;
    let dbDevice: IDBDevice | undefined;
    if (wallet.associatedDevice) {
      dbDevice = await this.backgroundApi.localDb.getWalletDeviceSafe({
        walletId: wallet.id,
        dbWallet: wallet,
        allDevices,
      });
    }
    const avatarInfo =
      wallet.avatarInfo ?? parseWalletAvatarJson(wallet.avatar);
    return {
      targetId: wallet.id,
      dataType: EPrimeCloudSyncDataType.QrWallet,
      wallet: {
        ...wallet,
        name: wallet.name,
        avatarInfo,
      },
      dbDevice,
    };
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadQrWallet;
  }): Promise<ICloudSyncTargetQrWallet | undefined> {
    const { payload } = params;
    if (
      !payload ||
      typeof payload !== 'object' ||
      !payload.qrDevice ||
      typeof payload.qrDevice.deviceId !== 'string' ||
      !payload.qrDevice.deviceId ||
      payload.qrDevice.deviceId === DEV_UNKNOWN_AVATAR_DEVICE_ID ||
      !payload.wallet ||
      typeof payload.wallet.xfp !== 'string' ||
      !accountUtils.isValidWalletXfp({ xfp: payload.wallet.xfp }) ||
      typeof payload.wallet.name !== 'string' ||
      !Array.isArray(payload.wallet.airGapAccounts)
    ) {
      return undefined;
    }
    const deviceType = resolveQrWalletDeviceType({
      deviceName: payload.qrDevice.name,
      deviceType: payload.qrDevice.deviceType,
    });
    const passphraseState = payload.wallet.passphraseState || '';
    const featuresRaw = payload.qrDevice.features
      ? JSON.stringify(payload.qrDevice.features)
      : '';
    const dbDevice: IDBDevice = {
      id: '',
      name: payload.qrDevice.name || 'OneKey Pro',
      connectId: '',
      uuid: '',
      deviceId: payload.qrDevice.deviceId,
      deviceType,
      features: featuresRaw,
      featuresInfo: payload.qrDevice.features,
      settingsRaw: '',
      createdAt: 0,
      updatedAt: 0,
    };
    const syntheticWalletId = `qr-${payload.qrDevice.deviceId}`;
    const airGapAccounts = mergeQrWalletAirGapAccounts(
      [],
      payload.wallet.airGapAccounts,
    );
    return {
      targetId: syntheticWalletId,
      dataType: EPrimeCloudSyncDataType.QrWallet,
      wallet: {
        id: syntheticWalletId,
        name: payload.wallet.name,
        type: WALLET_TYPE_QR,
        backuped: true,
        accounts: [],
        nextIds: {},
        walletNo: 0,
        passphraseState,
        xfp: payload.wallet.xfp,
        firstEvmAddress: payload.wallet.firstEvmAddress,
        firmwareTypeAtCreated: payload.wallet.firmwareTypeAtCreated,
        avatar: payload.wallet.avatar
          ? JSON.stringify(payload.wallet.avatar)
          : undefined,
        avatarInfo: payload.wallet.avatar,
        airGapAccountsInfo: { accounts: airGapAccounts },
        airGapAccountsInfoRaw: serializeQrWalletAirGapAccounts(airGapAccounts),
        isMocked: false,
        isTemp: false,
      },
      dbDevice,
    };
  }

  override async buildInitSyncDBItems({
    dbRecords,
    allDevices,
    initDataTime,
    syncCredential,
    requiredSyncItems,
  }: {
    dbRecords: ICloudSyncDBRecords;
    allDevices?: IDBDevice[];
    initDataTime: number | undefined;
    syncCredential: ICloudSyncCredential;
    requiredSyncItems?: ReadonlyMap<string, string | undefined>;
  }): Promise<IDBCloudSyncItem[]> {
    const wallets = (dbRecords as IDBWallet[]).filter(
      (w) =>
        accountUtils.isQrWallet({ walletId: w.id }) && !w.isMocked && !w.isTemp,
    );
    if (!wallets.length) {
      return [];
    }
    const eligible: IDBWallet[] = [];
    for (const wallet of wallets) {
      const target = await this.buildSyncTargetByDBQuery({
        dbRecord: wallet,
        allDevices,
      });
      const keyInfo = await this.buildSyncKeyInfo({ target });
      if (!keyInfo?.key) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const existing = await this.backgroundApi.localDb.getSyncItemSafe({
        id: keyInfo.key,
      });
      // Preserve sticky tombstones and pending offline deletions during full init.
      if (existing?.isDeleted || existing?.pendingPublicAccountDeletionAt) {
        // eslint-disable-next-line no-continue
        continue;
      }
      eligible.push(wallet);
    }
    if (!eligible.length) {
      return [];
    }
    return this._buildInitSyncDBItems({
      dbRecords: eligible,
      allDevices,
      initDataTime,
      syncCredential,
      requiredSyncItems,
    });
  }
}
