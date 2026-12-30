import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

// TODO(i18n): replace hardcoded copy once locale entries are added.
function language(locale?: string) {
  return locale?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function getKeylessSunsetCopy({
  locale,
  phase,
  sunsetTimestamp,
}: {
  locale?: string;
  phase?: EKeylessSunsetPhase;
  sunsetTimestamp?: number;
}) {
  const zh = language(locale) === 'zh';
  if (phase === EKeylessSunsetPhase.Retired) {
    return {
      badgeLabel: zh ? '已下线' : 'Retired',
      title: zh ? 'Keyless 钱包已下线' : 'Keyless wallet has retired',
      description: zh
        ? '当前钱包仅支持转出，请立即转移全部资产至新钱包。'
        : 'Send-only mode is active. Transfer all assets to a new wallet now.',
    };
  }

  let title = zh ? 'Keyless 钱包即将下线' : 'Keyless wallet is retiring soon';
  if (sunsetTimestamp) {
    const days = Math.max(
      0,
      Math.ceil((sunsetTimestamp - Date.now()) / 86_400_000),
    );
    title = zh
      ? `Keyless 钱包将于 ${days} 天后下线`
      : `Keyless wallet retires in ${days} days`;
  }
  return {
    badgeLabel: zh ? '即将下线' : 'Retiring soon',
    title,
    description: zh
      ? '收款功能已停用，请尽快转移全部资产至软件或硬件钱包。'
      : 'Receiving is disabled. Transfer your assets to a software or hardware wallet.',
  };
}

const disabledMessages = {
  zh: {
    copyAddress: 'Keyless 钱包即将下线，暂不支持复制地址，请尽快转移资产',
    receive: 'Keyless 钱包即将下线，暂不支持接收资产，请尽快转移资产',
    export: 'Keyless 钱包即将下线，不支持导出密钥，请通过转移资产迁出',
    beReceiver: 'Keyless 钱包即将下线，无法作为接收地址',
    addMoney: 'Keyless 钱包即将下线，暂不支持充值买币',
    bulkCopy: 'Keyless 钱包即将下线，暂不支持批量复制地址',
    referral: 'Keyless 钱包即将下线，暂不支持绑定邀请码',
  },
  en: {
    copyAddress: 'Keyless wallet is retiring. Copying addresses is disabled.',
    receive: 'Keyless wallet is retiring and can no longer receive assets.',
    export:
      'Keyless wallet is retiring. Exporting keys is disabled; please transfer your assets out.',
    beReceiver: 'Keyless wallet is retiring and cannot be used as a recipient.',
    addMoney: 'Keyless wallet is retiring. Adding funds is disabled.',
    bulkCopy: 'Keyless wallet is retiring. Bulk copying addresses is disabled.',
    referral: 'Keyless wallet is retiring. Binding referral codes is disabled.',
  },
};

export function getKeylessSunsetDisabledToastText(
  scene: keyof typeof disabledMessages.zh,
  locale?: string,
) {
  return disabledMessages[language(locale)][scene];
}

const restoreCopy = {
  zh: {
    title: '恢复旧版 Keyless 钱包',
    description:
      'Keyless 钱包功能即将下线，仅支持恢复已创建的旧版 Keyless 钱包以便转移资产。请选择之前使用的登录方式：',
    google: '使用 Google 账号恢复',
    apple: '使用 Apple 账号恢复',
  },
  en: {
    title: 'Restore Legacy Keyless Wallet',
    description:
      'Keyless wallet is retiring. You can only restore an existing Keyless wallet to transfer your assets. Choose your original sign-in provider:',
    google: 'Restore with Google',
    apple: 'Restore with Apple',
  },
};

export function getLegacyKeylessRestoreCopy(locale?: string) {
  return restoreCopy[language(locale)];
}

const removalCopy = {
  zh: {
    description:
      'Keyless 云端恢复已下线，移除后将无法再恢复该钱包，请确认资产已全部转出。',
    checkboxLabel: '我已确认资产已转出，并了解移除后无法再恢复',
  },
  en: {
    description:
      'Keyless cloud recovery has been retired. Once removed, this wallet cannot be recovered. Please make sure all assets have been transferred out.',
    checkboxLabel:
      'I confirm all assets have been transferred and understand this wallet cannot be recovered',
  },
};

export function getRetiredKeylessRemovalCopy(locale?: string) {
  return removalCopy[language(locale)];
}
