import { DEV_UNKNOWN_AVATAR_DEVICE_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { HwWalletAvatarImages } from '@onekeyhq/shared/src/utils/avatarUtils';
import type { IAvatarInfo } from '@onekeyhq/shared/src/utils/emojiUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import type { IQrWalletAirGapAccount } from '@onekeyhq/shared/types/account';
import {
  EHardwareVendor,
  type IOneKeyDeviceFeatures,
} from '@onekeyhq/shared/types/device';
import type { EOneKeyAppFirmwareType } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import type { IDBDevice, IDBWallet } from '../../dbs/local/types';

export type IQrWalletSceneApplyOutcome = {
  changed: boolean;
  materializedWalletIds: string[];
  removedWalletIds: string[];
  previousWalletName?: string;
  updatedWalletId?: string;
  mergedExtraAirGapAccounts?: boolean;
};

/**
 * Single source of truth for whether a local QR wallet/device pair is eligible
 * to participate in OneKey Cloud Sync (`QrWallet` container & v3 `Account` snapshots).
 */
export function isEligibleSyncedQrWallet({
  wallet,
  dbDevice,
  requireDevice = true,
}: {
  wallet:
    | Pick<IDBWallet, 'id' | 'isMocked' | 'isTemp' | 'xfp'>
    | undefined
    | null;
  dbDevice?: Pick<IDBDevice, 'deviceId' | 'vendor'> | undefined | null;
  requireDevice?: boolean;
}): boolean {
  if (
    !wallet ||
    !accountUtils.isQrWallet({ walletId: wallet.id }) ||
    wallet.isMocked ||
    wallet.isTemp ||
    !accountUtils.isValidWalletXfp({ xfp: wallet.xfp })
  ) {
    return false;
  }
  if (!dbDevice) {
    return !requireDevice;
  }
  if (
    (requireDevice && !dbDevice.deviceId) ||
    dbDevice.deviceId === DEV_UNKNOWN_AVATAR_DEVICE_ID
  ) {
    return false;
  }
  return (dbDevice.vendor ?? EHardwareVendor.onekey) === EHardwareVendor.onekey;
}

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

export function extractQrWalletAirGapAccounts(
  wallet?: Pick<IDBWallet, 'airGapAccountsInfo' | 'airGapAccountsInfoRaw'>,
): IQrWalletAirGapAccount[] {
  if (!wallet) {
    return [];
  }
  if (Array.isArray(wallet.airGapAccountsInfo?.accounts)) {
    return wallet.airGapAccountsInfo.accounts.filter(
      (item): item is IQrWalletAirGapAccount =>
        Boolean(
          item &&
          typeof item === 'object' &&
          typeof item.path === 'string' &&
          item.path &&
          typeof item.chain === 'string' &&
          item.chain,
        ),
    );
  }
  return parseQrWalletAirGapAccountsRaw(wallet.airGapAccountsInfoRaw);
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
  // Canonicalize entry order by chain:path so peers converge instead of re-uploading reordered unions.
  return Array.from(byKey.entries())
    .toSorted(([a], [b]) => {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    })
    .map(([, value]) => value);
}

export function serializeQrWalletAirGapAccounts(
  accounts: readonly IQrWalletAirGapAccount[] | undefined,
): string {
  return stringUtils.stableStringify({
    accounts: mergeQrWalletAirGapAccounts([], accounts),
  });
}
