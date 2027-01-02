import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

// Home, account actions and logout need this copy before the wizard opens.
// Keep the migration network list and transfer copy in the lazy pages.
// TODO(i18n): replace hardcoded copy once locale entries are added.

export type IKeylessDisabledToastScene =
  | 'copyAddress'
  | 'receive'
  | 'export'
  | 'beReceiver'
  | 'addMoney'
  | 'bulkCopy'
  | 'referral';

export type ILocalizedCopy = {
  readonly zh: string;
  readonly en: string;
};

export function isZhLocale(locale?: string): boolean {
  return (locale || '').toLowerCase().startsWith('zh');
}

export function pickCopy(copy: ILocalizedCopy, locale?: string): string {
  return isZhLocale(locale) ? copy.zh : copy.en;
}

export const KEYLESS_TRANSFER_ASSETS_COPY: ILocalizedCopy = {
  zh: '转移资产',
  en: 'Transfer Assets',
} as const;

export function getKeylessTransferAssetsLabel(locale?: string): string {
  return pickCopy(KEYLESS_TRANSFER_ASSETS_COPY, locale);
}

export interface IKeylessSunsetCopy {
  badgeLabel: string;
  title: string;
  description: string;
  transferButtonText: string;
}

const KEYLESS_SUNSET_NOTICE_COPY = {
  badgeRetired: { zh: '已下线', en: 'Retired' },
  badgeRetiringSoon: { zh: '即将下线', en: 'Retiring soon' },
  titleRetired: {
    zh: 'Keyless 钱包已下线',
    en: 'Keyless wallet has retired',
  },
  titleRetiringSoon: {
    zh: 'Keyless 钱包即将下线',
    en: 'Keyless wallet is retiring soon',
  },
  descRetired: {
    zh: '当前钱包仅支持转出，请立即转移全部资产至新钱包。',
    en: 'Send-only mode is active. Transfer all assets to a new wallet now.',
  },
  descRetiringSoon: {
    zh: '收款功能已停用，请尽快转移全部资产至软件或硬件钱包。',
    en: 'Receiving is disabled. Transfer your assets to a software or hardware wallet.',
  },
} as const;

export const KEYLESS_SUNSET_DAY_MS = 86_400_000;

export function getKeylessSunsetRemainingDays(
  sunsetTimestamp?: number,
  now = Date.now(),
): number | undefined {
  if (!sunsetTimestamp) {
    return undefined;
  }
  return Math.max(
    0,
    Math.ceil((sunsetTimestamp - now) / KEYLESS_SUNSET_DAY_MS),
  );
}

export function getKeylessSunsetCopy({
  locale,
  phase,
  sunsetTimestamp,
  now,
}: {
  locale?: string;
  phase?: EKeylessSunsetPhase;
  sunsetTimestamp?: number;
  now?: number;
}): IKeylessSunsetCopy {
  const isZh = isZhLocale(locale);
  const isRetired = phase === EKeylessSunsetPhase.Retired;
  const remainingDays = getKeylessSunsetRemainingDays(sunsetTimestamp, now);

  const badgeLabel = pickCopy(
    isRetired
      ? KEYLESS_SUNSET_NOTICE_COPY.badgeRetired
      : KEYLESS_SUNSET_NOTICE_COPY.badgeRetiringSoon,
    locale,
  );

  let title: string;
  if (isRetired) {
    title = pickCopy(KEYLESS_SUNSET_NOTICE_COPY.titleRetired, locale);
  } else if (remainingDays !== undefined) {
    title = isZh
      ? `Keyless 钱包将于 ${remainingDays} 天后下线`
      : `Keyless wallet retires in ${remainingDays} days`;
  } else {
    title = pickCopy(KEYLESS_SUNSET_NOTICE_COPY.titleRetiringSoon, locale);
  }

  const description = pickCopy(
    isRetired
      ? KEYLESS_SUNSET_NOTICE_COPY.descRetired
      : KEYLESS_SUNSET_NOTICE_COPY.descRetiringSoon,
    locale,
  );

  return {
    badgeLabel,
    title,
    description,
    transferButtonText: getKeylessTransferAssetsLabel(locale),
  };
}

export const KEYLESS_SUNSET_DISABLED_TOAST_COPY: Record<
  IKeylessDisabledToastScene,
  ILocalizedCopy
> = {
  copyAddress: {
    zh: 'Keyless 钱包即将下线，暂不支持复制地址，请尽快转移资产',
    en: 'Keyless wallet is retiring. Copying addresses is disabled.',
  },
  receive: {
    zh: 'Keyless 钱包即将下线，暂不支持接收资产，请尽快转移资产',
    en: 'Keyless wallet is retiring and can no longer receive assets.',
  },
  export: {
    zh: 'Keyless 钱包即将下线，不支持导出密钥，请通过转移资产迁出',
    en: 'Keyless wallet is retiring. Exporting keys is disabled; please transfer your assets out.',
  },
  beReceiver: {
    zh: 'Keyless 钱包即将下线，无法作为接收地址',
    en: 'Keyless wallet is retiring and cannot be used as a recipient.',
  },
  addMoney: {
    zh: 'Keyless 钱包即将下线，暂不支持充值买币',
    en: 'Keyless wallet is retiring. Adding funds is disabled.',
  },
  bulkCopy: {
    zh: 'Keyless 钱包即将下线，暂不支持批量复制地址',
    en: 'Keyless wallet is retiring. Bulk copying addresses is disabled.',
  },
  referral: {
    zh: 'Keyless 钱包即将下线，暂不支持绑定邀请码',
    en: 'Keyless wallet is retiring. Binding referral codes is disabled.',
  },
};

export function getKeylessSunsetDisabledToastText(
  scene: IKeylessDisabledToastScene,
  locale?: string,
): string {
  return pickCopy(KEYLESS_SUNSET_DISABLED_TOAST_COPY[scene], locale);
}

export const KEYLESS_RETIRED_REMOVAL_COPY = {
  description: {
    zh: 'Keyless 云端恢复已下线，移除后将无法再恢复该钱包，请确认资产已全部转出。',
    en: 'Keyless cloud recovery has been retired. Once removed, this wallet cannot be recovered. Please make sure all assets have been transferred out.',
  },
  checkboxLabel: {
    zh: '我已确认资产已转出，并了解移除后无法再恢复',
    en: 'I confirm all assets have been transferred and understand this wallet cannot be recovered',
  },
} as const;

export function getRetiredKeylessRemovalCopy(locale?: string) {
  return {
    description: pickCopy(KEYLESS_RETIRED_REMOVAL_COPY.description, locale),
    checkboxLabel: pickCopy(KEYLESS_RETIRED_REMOVAL_COPY.checkboxLabel, locale),
  };
}
