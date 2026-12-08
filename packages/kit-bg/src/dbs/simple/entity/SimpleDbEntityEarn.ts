import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type {
  IEarnAccountTokenResponse,
  IEarnAtomData,
} from '@onekeyhq/shared/types/staking';

import { SimpleDbEntityEarnStorage } from '../base/SimpleDbEntityEarnStorage';

const LEGACY_EARN_AVAILABLE_ASSET_TYPES = new Set<string>([
  EAvailableAssetsTypeEnum.All,
  EAvailableAssetsTypeEnum.StableCoins,
  EAvailableAssetsTypeEnum.NativeTokens,
]);

// The retired "hide small assets" preference, still in data saved before it
// was removed.
type ILegacyEarnAccountTokenResponse = IEarnAccountTokenResponse & {
  hideSmallAssets?: boolean;
};

function removeLegacyAvailableAssetTypes(
  availableAssetsByType: IEarnAtomData['availableAssetsByType'],
): IEarnAtomData['availableAssetsByType'] | undefined {
  if (!availableAssetsByType) {
    return undefined;
  }
  const next = Object.fromEntries(
    Object.entries(availableAssetsByType).filter(
      ([type]) => !LEGACY_EARN_AVAILABLE_ASSET_TYPES.has(type),
    ),
  );
  return Object.keys(next).length === Object.keys(availableAssetsByType).length
    ? undefined
    : next;
}

function removeRetiredEarnAccountFields(
  earnAccount: IEarnAtomData['earnAccount'],
): IEarnAtomData['earnAccount'] | undefined {
  if (!earnAccount) {
    return undefined;
  }
  let changed = false;
  const next: Record<string, IEarnAccountTokenResponse> = {};
  Object.entries(earnAccount).forEach(([key, account]) => {
    const legacyAccount: ILegacyEarnAccountTokenResponse | null | undefined =
      account;
    if (
      !legacyAccount ||
      typeof legacyAccount !== 'object' ||
      !('hideSmallAssets' in legacyAccount)
    ) {
      next[key] = account;
      return;
    }
    const { hideSmallAssets: _hideSmallAssets, ...current } = legacyAccount;
    next[key] = current;
    changed = true;
  });
  return changed ? next : undefined;
}

function sanitizeLegacyEarnData({
  data,
}: {
  data: IEarnAtomData | null | undefined;
}) {
  if (!data) {
    return {
      changed: false,
      data,
    };
  }

  const availableAssetsByType = removeLegacyAvailableAssetTypes(
    data.availableAssetsByType,
  );
  const earnAccount = removeRetiredEarnAccountFields(data.earnAccount);
  if (!availableAssetsByType && !earnAccount) {
    return {
      changed: false,
      data,
    };
  }

  return {
    changed: true,
    data: {
      ...data,
      ...(availableAssetsByType ? { availableAssetsByType } : {}),
      ...(earnAccount ? { earnAccount } : {}),
    },
  };
}

export class SimpleDbEntityEarn extends SimpleDbEntityEarnStorage<IEarnAtomData> {
  entityName = 'earnData';

  override enableCache = false;

  @backgroundMethod()
  async getEarnData() {
    const data = await this.getRawData();
    const sanitized = sanitizeLegacyEarnData({ data });

    if (sanitized.changed && sanitized.data) {
      await this.setRawData(sanitized.data);
    }

    return (
      sanitized.data ?? {
        availableAssetsByType: {},
        earnAccount: {},
      }
    );
  }

  @backgroundMethod()
  async resetEarnData() {
    await this.setRawData({
      availableAssetsByType: {},
      earnAccount: {},
    });
  }
}
