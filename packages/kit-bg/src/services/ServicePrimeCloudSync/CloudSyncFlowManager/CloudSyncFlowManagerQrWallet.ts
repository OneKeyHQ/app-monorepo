import {
  DEV_UNKNOWN_AVATAR_DEVICE_ID,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { HwWalletAvatarImages } from '@onekeyhq/shared/src/utils/avatarUtils';
import type { IAvatarInfo } from '@onekeyhq/shared/src/utils/emojiUtils';
import { resolveQrWalletDeviceType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import type { IQrWalletAirGapAccount } from '@onekeyhq/shared/types/account';
import {
  EHardwareVendor,
  type IOneKeyDeviceFeatures,
} from '@onekeyhq/shared/types/device';
import type {
  EOneKeyAppFirmwareType,
  ICloudSyncCredential,
  ICloudSyncDBRecords,
  ICloudSyncPayloadQrWallet,
  ICloudSyncTargetQrWallet,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import cloudSyncItemBuilder from '../cloudSyncItemBuilder';

import {
  CloudSyncFlowManagerBase,
  type IWalletNameDeferredObserver,
} from './CloudSyncFlowManagerBase';

import type {
  IDBCloudSyncItem,
  IDBDevice,
  IDBWallet,
} from '../../../dbs/local/types';

export function isCustomQrWalletAvatar(
  avatarInfo: IAvatarInfo | undefined,
): boolean {
  if (!avatarInfo) {
    return false;
  }
  if (avatarInfo.img) {
    return !Object.prototype.hasOwnProperty.call(
      HwWalletAvatarImages,
      avatarInfo.img,
    );
  }
  return Boolean(avatarInfo.emoji);
}

export function parseWalletAvatarJson(
  avatarRaw: string | undefined,
): IAvatarInfo | undefined {
  if (!avatarRaw) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(avatarRaw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length > 0
    ) {
      return parsed as IAvatarInfo;
    }
  } catch {
    // Ignore malformed legacy avatar JSON.
  }
  return undefined;
}

export function parseQrDeviceFeaturesJson(featuresRaw: string | undefined):
  | (IOneKeyDeviceFeatures & {
      $app_firmware_type?: EOneKeyAppFirmwareType;
    })
  | undefined {
  if (!featuresRaw) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(featuresRaw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length > 0
    ) {
      return parsed as IOneKeyDeviceFeatures & {
        $app_firmware_type?: EOneKeyAppFirmwareType;
      };
    }
  } catch {
    // Ignore malformed device features JSON.
  }
  return undefined;
}

export function parseQrWalletAirGapAccountsRaw(
  raw: string | undefined,
): IQrWalletAirGapAccount[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'accounts' in parsed &&
      Array.isArray((parsed as { accounts?: unknown }).accounts)
    ) {
      return (parsed as { accounts: unknown[] }).accounts.filter(
        (item): item is IQrWalletAirGapAccount =>
          Boolean(
            item &&
            typeof item === 'object' &&
            'path' in item &&
            typeof (item as { path?: unknown }).path === 'string' &&
            Boolean((item as { path: string }).path) &&
            'chain' in item &&
            typeof (item as { chain?: unknown }).chain === 'string' &&
            Boolean((item as { chain: string }).chain),
          ),
      );
    }
  } catch {
    // Ignore malformed air-gap accounts JSON.
  }
  return [];
}

export function mergeQrWalletAirGapAccounts(
  existing: readonly IQrWalletAirGapAccount[] | undefined,
  incoming: readonly IQrWalletAirGapAccount[] | undefined,
): IQrWalletAirGapAccount[] {
  const byKey = new Map<string, IQrWalletAirGapAccount>();
  for (const list of [existing ?? [], incoming ?? []]) {
    for (const item of list) {
      if (
        !item ||
        typeof item.chain !== 'string' ||
        !item.chain ||
        typeof item.path !== 'string' ||
        !item.path
      ) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const key = `${item.chain}:${item.path}`;
      const previous = byKey.get(key);
      if (!previous) {
        byKey.set(key, { ...item });
      } else {
        byKey.set(key, {
          ...previous,
          ...item,
          publicKey: item.publicKey || previous.publicKey,
          extendedPublicKey:
            item.extendedPublicKey || previous.extendedPublicKey,
          xfp: item.xfp || previous.xfp,
          chainCode: item.chainCode || previous.chainCode,
          note: item.note ?? previous.note,
        });
      }
    }
  }
  return Array.from(byKey.values());
}

export function serializeQrWalletAirGapAccounts(
  accounts: readonly IQrWalletAirGapAccount[] | undefined,
): string {
  return JSON.stringify({
    accounts: mergeQrWalletAirGapAccounts([], accounts),
  });
}

export type IQrWalletSceneApplyOutcome = {
  changed: boolean;
  materializedWalletIds: string[];
  removedWalletIds: string[];
  previousWalletName?: string;
  updatedWalletId?: string;
};

export class CloudSyncFlowManagerQrWallet extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.QrWallet,
  IDBWallet
> {
  override dataType = EPrimeCloudSyncDataType.QrWallet as const;

  // Retain tombstones so removed QR wallets cannot resurrect on replay or init.
  override removeSyncItemIfServerDeleted = false;

  private sceneMaterializedCallback: (() => void) | undefined;

  private sceneChangedCallback: (() => void) | undefined;

  override async isSupportSync(
    target: ICloudSyncTargetQrWallet,
  ): Promise<boolean> {
    const { wallet, dbDevice } = target;
    if (
      wallet.type !== WALLET_TYPE_QR &&
      !accountUtils.isQrWallet({ walletId: wallet.id })
    ) {
      return false;
    }
    if (wallet.isMocked || wallet.isTemp) {
      return false;
    }
    if (
      !dbDevice?.deviceId ||
      dbDevice.deviceId === DEV_UNKNOWN_AVATAR_DEVICE_ID
    ) {
      return false;
    }
    if (dbDevice.vendor && dbDevice.vendor !== EHardwareVendor.onekey) {
      return false;
    }
    return Boolean(
      wallet.xfp && accountUtils.isValidWalletXfp({ xfp: wallet.xfp }),
    );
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
      wallet.airGapAccountsInfo?.accounts ??
        parseQrWalletAirGapAccountsRaw(wallet.airGapAccountsInfoRaw),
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
    onQrWalletsMaterialized?: () => void;
    onQrWalletsChanged?: () => void;
  }) {
    const prevMaterialized = this.sceneMaterializedCallback;
    const prevChanged = this.sceneChangedCallback;
    this.sceneMaterializedCallback = onQrWalletsMaterialized;
    this.sceneChangedCallback = onQrWalletsChanged;
    try {
      await super.syncToScene({
        syncCredential,
        items,
        forceSync,
        isCurrent,
        localOnly,
        onWalletNameHistoryDeferred,
      });
    } finally {
      this.sceneMaterializedCallback = prevMaterialized;
      this.sceneChangedCallback = prevChanged;
    }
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
      this.sceneChangedCallback?.();
    }
    if (outcome.materializedWalletIds.length > 0) {
      this.sceneMaterializedCallback?.();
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
