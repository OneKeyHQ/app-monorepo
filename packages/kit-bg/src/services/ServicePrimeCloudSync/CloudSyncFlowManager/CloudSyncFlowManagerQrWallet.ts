import {
  DEV_UNKNOWN_AVATAR_DEVICE_ID,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { resolveQrWalletDeviceType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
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

export class CloudSyncFlowManagerQrWallet extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.QrWallet,
  IDBWallet
> {
  override dataType = EPrimeCloudSyncDataType.QrWallet as const;

  // Retain tombstones so removed QR wallets cannot resurrect on replay or init.
  override removeSyncItemIfServerDeleted = false;

  override async isSupportSync(
    _target: ICloudSyncTargetQrWallet,
  ): Promise<boolean> {
    // QrWallet cross-device wallet creation sync is retired (OK-69412).
    // Local QR wallets still sync name/avatar via Wallet and accounts via wallet-accounts-v4.
    return false;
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
    _params: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.QrWallet,
        IDBWallet
      >['buildSyncItem']
    >[0],
  ): Promise<IDBCloudSyncItem | undefined> {
    // QrWallet cross-device wallet creation sync is retired (OK-69412).
    return undefined;
  }

  override async syncToScene({
    syncCredential: _syncCredential,
    items: _items,
    forceSync: _forceSync,
    isCurrent: _isCurrent,
    localOnly: _localOnly,
    onWalletNameHistoryDeferred: _onWalletNameHistoryDeferred,
    onQrWalletsMaterialized: _onQrWalletsMaterialized,
    onQrWalletsChanged: _onQrWalletsChanged,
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
    // QrWallet cross-device wallet creation sync is retired (OK-69412).
  }

  override async syncToSceneEachItem(_params: {
    isCurrent?: () => boolean;
    onWalletNameHistoryDeferred?: IWalletNameDeferredObserver;
    item: IDBCloudSyncItem;
    target: ICloudSyncTargetQrWallet;
    payload: ICloudSyncPayloadQrWallet;
  }): Promise<boolean> {
    // QrWallet cross-device wallet creation sync is retired (OK-69412).
    return false;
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

  override async buildInitSyncDBItems(_params: {
    dbRecords: ICloudSyncDBRecords;
    allDevices?: IDBDevice[];
    initDataTime: number | undefined;
    syncCredential: ICloudSyncCredential;
    requiredSyncItems?: ReadonlyMap<string, string | undefined>;
  }): Promise<IDBCloudSyncItem[]> {
    // QrWallet cross-device wallet creation sync is retired (OK-69412).
    return [];
  }
}
