import { KEYLESS_MIGRATION_MANUAL_NETWORKS } from '@onekeyhq/shared/src/config/keylessMigration';
import {
  EKeylessMigrationConfirmationError,
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem,
} from '@onekeyhq/shared/types/keylessMigration';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { getTransferCopy } from './transfer/transferCopy';

// Centralized user-facing copy for the entire Keyless wallet sunset & asset
// transfer flow (Home banner, Account Selector badge + dialog, WalletEdit menu,
// disabled action toasts, legacy Keyless restore dialog, retired logout
// warning, and all Keyless Migration wizard pages).
// Keeping every string here ensures consistent terminology and allows swapping
// to ETranslations keys in a single place once locale entries are added.
// TODO(i18n): replace hardcoded copy once locale entries are added.

export type IKeylessDisabledToastScene =
  | 'copyAddress'
  | 'receive'
  | 'export'
  | 'beReceiver'
  | 'addMoney'
  | 'bulkCopy'
  | 'referral';

type ILocalizedCopy = {
  readonly zh: string;
  readonly en: string;
};

function isZhLocale(locale?: string): boolean {
  return (locale || '').toLowerCase().startsWith('zh');
}

function pickCopy(copy: ILocalizedCopy, locale?: string): string {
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

export function getKeylessSunsetRemainingDays(
  sunsetTimestamp?: number,
): number | undefined {
  if (!sunsetTimestamp) {
    return undefined;
  }
  const diffMs = sunsetTimestamp - Date.now();
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function getKeylessSunsetCopy({
  locale,
  phase,
  sunsetTimestamp,
}: {
  locale?: string;
  phase?: EKeylessSunsetPhase;
  sunsetTimestamp?: number;
}): IKeylessSunsetCopy {
  const isZh = isZhLocale(locale);
  const isRetired = phase === EKeylessSunsetPhase.Retired;
  const remainingDays = getKeylessSunsetRemainingDays(sunsetTimestamp);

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

export const KEYLESS_LEGACY_RESTORE_COPY = {
  button: {
    zh: '恢复旧版 Keyless 钱包',
    en: 'Restore Legacy Keyless Wallet',
  },
  title: {
    zh: '恢复旧版 Keyless 钱包',
    en: 'Restore Legacy Keyless Wallet',
  },
  description: {
    zh: 'Keyless 钱包功能即将下线，仅支持恢复已创建的旧版 Keyless 钱包以便转移资产。请选择之前使用的登录方式：',
    en: 'Keyless wallet is retiring. You can only restore an existing Keyless wallet to transfer your assets. Choose your original sign-in provider:',
  },
  google: {
    zh: '使用 Google 账号恢复',
    en: 'Restore with Google',
  },
  apple: {
    zh: '使用 Apple 账号恢复',
    en: 'Restore with Apple',
  },
} as const;

export function getLegacyKeylessRestoreCopy(locale?: string) {
  return {
    button: pickCopy(KEYLESS_LEGACY_RESTORE_COPY.button, locale),
    title: pickCopy(KEYLESS_LEGACY_RESTORE_COPY.title, locale),
    description: pickCopy(KEYLESS_LEGACY_RESTORE_COPY.description, locale),
    google: pickCopy(KEYLESS_LEGACY_RESTORE_COPY.google, locale),
    apple: pickCopy(KEYLESS_LEGACY_RESTORE_COPY.apple, locale),
  };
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

export const KEYLESS_MIGRATION_EXIT_CONFIRM_COPY = {
  title: { zh: '确认退出资产转移？', en: 'Exit Asset Transfer?' },
  description: {
    zh: '退出后当前进度将不会保留，确定要退出资产转移吗？',
    en: 'Your current progress will not be saved. Are you sure you want to exit?',
  },
  continueText: { zh: '继续转移', en: 'Continue Transfer' },
} as const;

export const KEYLESS_MIGRATION_COMMON_COPY = {
  addWallet: { zh: '添加钱包', en: 'Add wallet' },
} as const;

export const KEYLESS_MIGRATION_ACCOUNT_LIST_COPY = {
  manageAccountsFailed: {
    zh: '打开管理账户失败',
    en: 'Failed to open Manage Accounts',
  },
  emptyAccounts: {
    zh: '暂无可用账户',
    en: 'No accounts in this wallet',
  },
} as const;

export const KEYLESS_MIGRATION_STEP1_COPY = {
  title: { zh: '选择转出账户', en: 'Select Source Accounts' },
} as const;

export const KEYLESS_MIGRATION_STEP2_COPY = {
  title: { zh: '选择目标钱包', en: 'Select Destination Wallet' },
  emptyTitle: {
    zh: '暂无可用目标钱包',
    en: 'No eligible destination wallet found',
  },
} as const;

export const KEYLESS_MIGRATION_STEP3_COPY = {
  title: { zh: '选择接收账户', en: 'Select Receiving Account' },
  scanFailed: { zh: '扫描失败', en: 'Scan failed' },
  preparingScan: {
    zh: '准备扫描…',
    en: 'Preparing scan…',
  },
} as const;

export const KEYLESS_MIGRATION_STEP4_COPY = {
  title: { zh: '选择要扫描的链', en: 'Select Networks to Scan' },
  cachedBalanceBadge: { zh: '有资产缓存', en: 'Cached Balance' },
  selectEnabledOnly: { zh: '恢复默认', en: 'Reset to Enabled' },
  emptyNetworks: {
    zh: '暂无可扫描的网络',
    en: 'No networks available to scan',
  },
} as const;

export const KEYLESS_MIGRATION_ADDRESS_SETUP_COPY = {
  title: {
    zh: '创建缺失地址',
    en: 'Create Missing Addresses',
  },
  checking: {
    zh: '正在检查缺失的地址...',
    en: 'Checking missing addresses...',
  },
  createAction: {
    zh: '创建地址',
    en: 'Create Addresses',
  },
  reviewTitle: {
    zh: '核对地址',
    en: 'Review Addresses',
  },
  checkFailed: {
    zh: '地址检查失败，请重试',
    en: 'Unable to check addresses. Please try again.',
  },
  dialogCancelled: {
    zh: '已取消创建地址',
    en: 'Address creation cancelled',
  },
  retryCreation: {
    zh: '重试创建地址',
    en: 'Retry address creation',
  },
  skipAndScan: {
    zh: '跳过并扫描资产',
    en: 'Skip and scan assets',
  },
  continueScanning: {
    zh: '继续扫描',
    en: 'Continue Scanning',
  },
} as const;

export const KEYLESS_MIGRATION_STEP5_COPY = {
  title: { zh: '扫描结果', en: 'Scan results' },
  scanning: { zh: '扫描中', en: 'Scanning' },
  stopScan: { zh: '停止扫描', en: 'Stop Scan' },
  stopped: { zh: '扫描已停止', en: 'Scan Stopped' },
  completed: { zh: '扫描完成', en: 'Scan Complete' },
  empty: {
    zh: '本次找到 0 项可转移资产',
    en: '0 transferable assets found',
  },
  partialEmpty: {
    zh: '已扫描部分暂未发现可转移资产',
    en: 'No transferable assets found yet',
  },
  retryScan: { zh: '重新扫描', en: 'Scan Again' },
  stoppingPartial: {
    zh: '正在整理扫描结果…',
    en: 'Preparing results…',
  },
} as const;

export const KEYLESS_MIGRATION_PREVIEW_COPY = {
  title: { zh: '确认待转移资产', en: 'Review Assets to Transfer' },
  refreshFailed: {
    zh: '刷新转移计划失败',
    en: 'Failed to refresh transfer plan',
  },
  signInFailed: { zh: '登录失败', en: 'Sign-in failed' },
  planExpired: {
    zh: '转移计划已失效，请重新扫描',
    en: 'Transfer plan expired',
  },
  backToScan: { zh: '返回重新扫描', en: 'Back to Scan' },
  subsidyTitle: {
    zh: '网络费补贴',
    en: 'Network fee subsidy',
  },
  subsidyDesc: {
    zh: '部分网络的原生币余额不足以支付网络费。使用本地 Keyless 凭证登录后，可为符合条件的代币转账申请补贴。补贴受风控和额度限制。',
    en: 'Some accounts lack the native tokens needed for network fees. Sign in with your local Keyless credentials to request a subsidy for eligible transfers. Risk checks and limits apply.',
  },
  emptyTitle: {
    zh: '已扫描的网络中未发现可转移资产',
    en: 'No transferable assets found on the scanned networks',
  },
  badgeInsufficientGas: { zh: '网络费不足', en: 'Low fee balance' },
  badgeGasSubsidized: {
    zh: '已启用网络费补贴',
    en: 'Network fee subsidy enabled',
  },
  badgeReady: { zh: '就绪', en: 'Ready' },
  badgeSponsored: { zh: '网络费补贴', en: 'Network fee subsidy' },
  itemInsufficientGas: {
    zh: '网络费不足，需补充少量原生币',
    en: 'Top up native tokens to cover the network fee',
  },
  itemUnsupportedTarget: {
    zh: '目标钱包不支持此网络',
    en: 'Target wallet does not support this chain',
  },
  topUpButton: { zh: '补充微量网络费', en: 'Top up network fees' },
  emergencyStage1Title: {
    zh: '确认补充微量网络费',
    en: 'Confirm network fee top-up',
  },
  emergencyStage1Confirm: {
    zh: '我已知晓，查看补充地址',
    en: 'I understand, show address',
  },
  emergencyStage2Warning: {
    zh: '仅转入上述少量原生币，用于支付转出时的网络费。切勿转入其他资产或大额资金。',
    en: 'Send only the amount of native tokens shown above to cover network fees. Do not send other assets or large amounts.',
  },
  sourceWalletAddress: { zh: '源钱包地址', en: 'Source Wallet Address' },
  addressCopied: { zh: '已复制补充地址', en: 'Address copied' },
  depositedRefresh: {
    zh: '我已转入，刷新余额',
    en: 'Sent, refresh',
  },
  sweepNativeTitle: {
    zh: '是否一并转出全部原生币？',
    en: 'Transfer all native tokens too?',
  },
  sweepNativeDesc: {
    zh: '如果你在外部 DApp 或 DeFi 协议中还有资产，转出全部原生币（如 ETH、BNB、SOL、TRX）后，可能因无法支付网络费而无法取回这些资产。',
    en: 'If you still have assets in a DApp or DeFi protocol, transferring all native tokens (such as ETH, BNB, SOL or TRX) may leave you unable to pay the network fees needed to withdraw them.',
  },
  sweepNativeConfirm: {
    zh: '确认无外部协议资产，一并转出全部原生币',
    en: 'I have no assets in external protocols. Transfer all native tokens too.',
  },
  sweepNativeKeep: {
    zh: '仅转出其他代币，保留原生币',
    en: 'Transfer other tokens only and keep native tokens',
  },
  sweepNativeRetainedToast: {
    zh: '已保留原生币，可用于支付从外部协议取回资产时的网络费',
    en: 'Native tokens kept to cover network fees for withdrawals from external protocols',
  },
} as const;

export const KEYLESS_MIGRATION_PROGRESS_COPY = {
  batchInterrupted: { zh: '批量转移中断', en: 'Batch transfer interrupted' },
  retryFailed: { zh: '重试失败', en: 'Retry failed' },
} as const;

export function getKeylessMigrationCopy(locale?: string) {
  const isZh = isZhLocale(locale);
  const t = (copy: ILocalizedCopy) => pickCopy(copy, locale);
  const unavailable = isZh ? '无法转账' : 'Can’t transfer';
  const sponsoredLabel = t(KEYLESS_MIGRATION_PREVIEW_COPY.badgeSponsored);
  const allStatuses = isZh ? '全部状态' : 'All statuses';
  const feeSkipped = isZh ? '网络费预估失败' : 'Fee estimate failed';
  const reserved = isZh ? '自动预留网络费' : 'Fees reserved';
  const retained = isZh ? '手动保留原生币' : 'Kept by choice';
  const manualNetworks = KEYLESS_MIGRATION_MANUAL_NETWORKS.map(
    ({ name, codes }) => ({
      code: codes[0],
      name: t(name),
    }),
  );
  const manualNetworkNames = manualNetworks
    .map(({ name }) => name)
    .join(isZh ? '、' : ', ');
  const addressesAcrossNetworks = (count: number, networks: number) => {
    const addresses = `${count} ${count === 1 ? 'address' : 'addresses'}`;
    return networks > 0
      ? `${addresses} across ${networks} ${networks === 1 ? 'network' : 'networks'}`
      : addresses;
  };
  const assetsFound = (count: number) =>
    `${count} ${count === 1 ? 'asset' : 'assets'} found`;

  return {
    manualTransferNotice: manualNetworkNames
      ? t({
          zh: `${manualNetworkNames}暂不支持一键迁移。如有相关资产，请在原钱包中手动转移。`,
          en: `One-click migration is unavailable for ${manualNetworkNames}. If you have assets there, transfer them manually from your original wallet.`,
        })
      : undefined,
    exitConfirm: {
      title: t(KEYLESS_MIGRATION_EXIT_CONFIRM_COPY.title),
      description: t(KEYLESS_MIGRATION_EXIT_CONFIRM_COPY.description),
      continueText: t(KEYLESS_MIGRATION_EXIT_CONFIRM_COPY.continueText),
    },
    common: {
      addWallet: t(KEYLESS_MIGRATION_COMMON_COPY.addWallet),
    },
    selection: {
      accounts: (count: number) =>
        isZh ? `${count} 个账户` : `${count} account${count === 1 ? '' : 's'}`,
      selectedNetworks: (count: number) =>
        isZh
          ? `已选 ${count} 个网络`
          : `${count} network${count === 1 ? '' : 's'} selected`,
      allNetworks: (count: number) =>
        isZh ? `全部 ${count} 个网络` : `All ${count} networks`,
    },
    accountList: {
      manageAccountsFailed: t(
        KEYLESS_MIGRATION_ACCOUNT_LIST_COPY.manageAccountsFailed,
      ),
      emptyAccounts: t(KEYLESS_MIGRATION_ACCOUNT_LIST_COPY.emptyAccounts),
    },
    step1: {
      title: t(KEYLESS_MIGRATION_STEP1_COPY.title),
    },
    step2: {
      title: t(KEYLESS_MIGRATION_STEP2_COPY.title),
      emptyTitle: t(KEYLESS_MIGRATION_STEP2_COPY.emptyTitle),
    },
    step3: {
      title: t(KEYLESS_MIGRATION_STEP3_COPY.title),
      scanFailed: t(KEYLESS_MIGRATION_STEP3_COPY.scanFailed),
      preparingScan: t(KEYLESS_MIGRATION_STEP3_COPY.preparingScan),
      scannedAssets: (count: number) =>
        isZh ? `已扫出 ${count} 个资产` : assetsFound(count),
    },
    step4: {
      title: t(KEYLESS_MIGRATION_STEP4_COPY.title),
      cachedBalanceBadge: t(KEYLESS_MIGRATION_STEP4_COPY.cachedBalanceBadge),
      selectEnabledOnly: t(KEYLESS_MIGRATION_STEP4_COPY.selectEnabledOnly),
      emptyNetworks: t(KEYLESS_MIGRATION_STEP4_COPY.emptyNetworks),
      selectedCount: (selected: number, total: number) =>
        isZh
          ? `已选 ${selected}/${total} 条链`
          : `${selected}/${total} selected`,
    },
    addressSetup: {
      title: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.title),
      checking: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.checking),
      createAction: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.createAction),
      reviewTitle: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.reviewTitle),
      checkFailed: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.checkFailed),
      addressCount: (count: number, networks = 0) =>
        isZh
          ? `${count} 个地址${networks > 0 ? `，覆盖 ${networks} 个网络` : ''}`
          : addressesAcrossNetworks(count, networks),
      dialogCancelled: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.dialogCancelled),
      retryCreation: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.retryCreation),
      skipAndScan: t(KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.skipAndScan),
      continueScanning: t(
        KEYLESS_MIGRATION_ADDRESS_SETUP_COPY.continueScanning,
      ),
      incompleteConfirmTitle: (count: number) =>
        isZh
          ? `还有 ${count} 个地址未创建`
          : `${count} address${count === 1 ? '' : 'es'} still missing`,
      incompleteConfirmDesc: (source: number, target: number) => {
        if (isZh) {
          const scan = source
            ? '跳过后，只扫描已有转出地址中的资产。'
            : '跳过后仍会扫描资产。';
          return target ? `${scan}缺少收款地址的资产本次无法转出。` : scan;
        }
        const scan = source
          ? 'Only existing source addresses will be scanned for assets.'
          : 'The asset scan will still run.';
        return target
          ? `${scan} Assets without a receiving address can’t be transferred this time.`
          : scan;
      },
      missingDetail: (count: number, networks = 0) =>
        isZh
          ? `缺少 ${count} 个地址${networks > 0 ? `，涉及 ${networks} 个网络` : ''}`
          : `Missing ${addressesAcrossNetworks(count, networks)}`,
      progressDetail: (current: number, total: number) =>
        isZh
          ? `正在创建地址 (${current}/${total})`
          : `Creating addresses (${current}/${total})`,
      dialogDoneSummary: (createdCount: number, failedCount: number) => {
        if (failedCount > 0) {
          return isZh
            ? `已创建 ${createdCount} 个地址，${failedCount} 个失败`
            : `${createdCount} address${createdCount === 1 ? '' : 'es'} created, ${failedCount} failed`;
        }
        return isZh
          ? `已成功创建 ${createdCount} 个地址`
          : `${createdCount} address${createdCount === 1 ? '' : 'es'} created`;
      },
    },
    step5: {
      title: t(KEYLESS_MIGRATION_STEP5_COPY.title),
      scanning: t(KEYLESS_MIGRATION_STEP5_COPY.scanning),
      stopScan: t(KEYLESS_MIGRATION_STEP5_COPY.stopScan),
      stopped: t(KEYLESS_MIGRATION_STEP5_COPY.stopped),
      empty: t(KEYLESS_MIGRATION_STEP5_COPY.empty),
      partialEmpty: t(KEYLESS_MIGRATION_STEP5_COPY.partialEmpty),
      reselectNetworks: isZh ? '重新选择网络' : 'Change networks',
      noAddresses: isZh ? '未找到可扫描的地址' : 'No addresses to scan',
      checkAddresses: isZh
        ? '请检查所选账户和网络，或先补全地址。'
        : 'Check the selected accounts and networks or add missing addresses.',
      unknownBalance: isZh ? '无法确认资产余额' : 'Balances unavailable',
      notChecked: isZh ? '尚未查到余额' : 'No balances checked yet',
      unfinished: isZh
        ? '尚未完成余额查询，可继续扫描。'
        : 'Continue scanning to check balances.',
      interrupted: isZh ? '扫描未完成' : 'Scan interrupted',
      interruptedHint: isZh
        ? '未取得扫描结果，无法确认资产余额。'
        : 'No scan results were returned. Balances are unknown.',
      retryInterrupted: isZh
        ? '重试后仍未取得扫描结果。'
        : 'The retry returned no results.',
      checksFailed: (total: number) => {
        if (isZh) return `${total} 项余额查询全部失败。`;
        return total === 1
          ? 'The balance check failed.'
          : `All ${total} balance checks failed.`;
      },
      filteredTokens: (count: number) =>
        isZh
          ? `已过滤 ${count} 项高风险代币`
          : `${count} high-risk token${count === 1 ? '' : 's'} filtered out`,
      filteredTokensTitle: (count: number) =>
        isZh
          ? `已过滤的高风险代币 (${count})`
          : `Filtered high-risk tokens (${count})`,
      filteredTokensHint: isZh
        ? '为防恶意合约或钓鱼风险，高风险代币不支持一键迁移。如确认属于您的有效资产，请返回钱包主界面手动转出。'
        : 'To protect against malicious contracts, high-risk tokens are excluded from one-click migration. If you trust any of these assets, transfer them manually from the main wallet.',
      separateHoldings: (names: string[]) =>
        isZh
          ? `${names.join('、')} 需单独处理`
          : `Manage ${names.join(', ')} separately`,
      holdingsHint: isZh
        ? '这些资产不支持一键转移。'
        : 'These holdings can’t be transferred automatically.',
      checksSucceeded: (done: number, total: number) =>
        isZh
          ? `已成功 ${done} / ${total} 项查询，按账户和网络分别统计`
          : `${done} / ${total} account and network checks succeeded`,
      remainingTitle: (count: number) =>
        isZh
          ? `${count} 个网络尚未扫完`
          : `${count} network${count === 1 ? '' : 's'} not fully scanned`,
      scanRemaining: isZh ? '补扫' : 'Scan remaining',
      failedScansTitle: (count: number, retried = false) =>
        isZh
          ? `${retried ? '重试后仍有 ' : ''}${count} 个网络查询失败`
          : `${count} network scan${count === 1 ? '' : 's'} failed${retried ? ' again' : ''}`,
      failedScansDesc: isZh
        ? '这些网络的余额未能全部查到。重试时会保留已发现的资产。'
        : 'Some balances were unavailable. Retrying keeps the assets already found.',
      timeout: isZh ? '请求超时' : 'Request timed out',
      balanceQueryFailed: isZh ? '余额查询失败' : 'Balance check failed',
      noErrorDetails: isZh
        ? '没有可用的错误详情'
        : 'No error details available',
      noResultsHint: isZh
        ? '部分网络尚未查完，可能仍有资产。'
        : 'Some networks could not be fully checked and may still hold assets.',
      skipAndContinue: isZh ? '跳过并继续' : 'Skip and continue',
      rescanAll: isZh ? '全部重扫' : 'Rescan all',
      rescanTitle: isZh ? '重新扫描全部网络？' : 'Rescan all networks?',
      rescanDescription: isZh
        ? '将从头扫描所选网络，完成后替换本次结果。'
        : 'All selected networks will be scanned again and these results will be replaced.',
      completed: t(KEYLESS_MIGRATION_STEP5_COPY.completed),
      retryScan: t(KEYLESS_MIGRATION_STEP5_COPY.retryScan),
      stoppingPartial: t(KEYLESS_MIGRATION_STEP5_COPY.stoppingPartial),
      foundAssetsCount: (count: number) =>
        isZh ? `已发现 ${count} 项资产` : assetsFound(count),
    },
    preview: {
      grouped: isZh ? '按链分组' : 'By network',
      flat: isZh ? '全部明细' : 'All assets',
      search: isZh
        ? '搜索链、账户、地址或代币'
        : 'Search network, account, address or token',
      token: isZh ? '代币' : 'Token',
      quantity: isZh ? '数量' : 'Amount',
      fee: isZh ? '预估网络费' : 'Est. fee',
      value: isZh ? '折算价值' : 'Value',
      small: isZh ? '小额资产' : 'Small assets',
      unavailable,
      unavailableCount: (n: number) =>
        isZh ? `无法转账 (${n})` : `Can’t transfer (${n})`,
      reviewUnavailable: isZh ? '查看资产' : 'Review assets',
      unavailableSummary: (n: number) =>
        isZh
          ? `有 ${n} 项资产未找到可用的收款地址，将留在原钱包。继续后只估算已选资产的网络费。`
          : `${n === 1 ? '1 asset has' : `${n} assets have`} no receiving address in the destination wallet and will stay in the original wallet. Continue to estimate fees for the selected assets.`,
      unavailableTitle: (symbol: string) =>
        isZh ? `${symbol} 无法转账` : `Can’t transfer ${symbol}`,
      unavailableReason: ({
        status,
        networkName,
        unsupportedTargetReason,
      }: Pick<
        IKeylessMigrationAssetItem,
        'status' | 'networkName' | 'unsupportedTargetReason'
      >) => {
        if (status === EKeylessMigrationItemStatus.InsufficientGas) {
          return isZh
            ? `当前账户在 ${networkName} 网络上的原生币余额不足以支付网络费。请在转账前确认页查看网络费详情。`
            : `This account doesn’t have enough native tokens to cover fees on ${networkName}. Check the fees on the transfer confirmation screen.`;
        }
        if (status !== EKeylessMigrationItemStatus.UnsupportedTarget) {
          return isZh
            ? `此资产暂时无法在 ${networkName} 网络上转出。请重新扫描后再试。`
            : `This asset isn’t available for transfer on ${networkName}. Scan again to check its status.`;
        }
        switch (unsupportedTargetReason) {
          case 'incompatibleNetwork':
            return isZh
              ? `目标钱包不支持 ${networkName} 网络。请返回选择支持该网络的钱包。`
              : `The destination wallet doesn’t support ${networkName}. Choose a wallet that supports this network.`;
          case 'missingTargetIndexedAccount':
          case 'importedWalletAccountNotFound':
            return isZh
              ? `目标钱包中没有可接收 ${networkName} 网络资产的账户。请返回选择其他目标账户。`
              : `No account in the destination wallet can receive assets on ${networkName}. Choose another destination account.`;
          case 'skippedAutoCreateMissingAccounts':
            return isZh
              ? `未找到目标账户在 ${networkName} 网络上的收款地址，本次扫描未自动创建地址。请检查目标账户的地址设置，或更换账户后重新扫描。`
              : `No receiving address was found on ${networkName}. This scan didn’t create one. Check the destination account’s addresses or choose another account and scan again.`;
          case 'unavailableAfterDerivation':
            return isZh
              ? `重新检查后仍无法获取目标账户在 ${networkName} 网络上的收款地址。请重试或选择其他目标账户。`
              : `The receiving address on ${networkName} is still unavailable after a second check. Try again or choose another destination account.`;
          default:
            return isZh
              ? `无法获取目标账户在 ${networkName} 网络上的收款地址。请检查目标账户是否支持该网络，或更换目标账户。`
              : `No receiving address is available on ${networkName}. Check that the destination account supports this network or choose another account.`;
        }
      },
      threshold: isZh ? '单项折算价值低于' : 'Individual value below',
      custom: isZh ? '自定义' : 'Custom',
      noQuote: isZh
        ? '无报价资产不计入小额筛选和估值合计'
        : 'Unpriced assets are excluded from this filter and value totals.',
      selected: (n: number) => (isZh ? `已选 ${n} 项` : `${n} selected`),
      addressSelection: (selected: number, total: number) =>
        isZh ? `已选 ${selected}/${total}` : `${selected}/${total} selected`,
      excluded: (n: number) => (isZh ? `已排除 ${n} 项` : `${n} excluded`),
      matches: (n: number) => (isZh ? `符合条件 ${n} 项` : `${n} matched`),
      exclude: (n: number) =>
        isZh ? `本次不转这 ${n} 项` : `Exclude ${n} from transfer`,
      viewOnly: (n: number) =>
        isZh ? `仅查看这 ${n} 项` : `Show only these ${n}`,
      undo: isZh ? '撤销' : 'Undo',
      restoreAll: isZh ? '全部恢复' : 'Restore all',
      estimate: isZh ? '下一步，估算网络费' : 'Next, estimate fees',
      selectionError: isZh
        ? '无法更新待转移的资产，请返回重新扫描'
        : 'Could not update the selection. Go back and scan again.',

      title: t(KEYLESS_MIGRATION_PREVIEW_COPY.title),
      refreshFailed: t(KEYLESS_MIGRATION_PREVIEW_COPY.refreshFailed),
      signInFailed: t(KEYLESS_MIGRATION_PREVIEW_COPY.signInFailed),
      planExpired: t(KEYLESS_MIGRATION_PREVIEW_COPY.planExpired),
      backToScan: t(KEYLESS_MIGRATION_PREVIEW_COPY.backToScan),
      subsidyTitle: t(KEYLESS_MIGRATION_PREVIEW_COPY.subsidyTitle),
      subsidyDesc: t(KEYLESS_MIGRATION_PREVIEW_COPY.subsidyDesc),
      emptyTitle: t(KEYLESS_MIGRATION_PREVIEW_COPY.emptyTitle),
      badgeInsufficientGas: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.badgeInsufficientGas,
      ),
      badgeGasSubsidized: t(KEYLESS_MIGRATION_PREVIEW_COPY.badgeGasSubsidized),
      badgeReady: t(KEYLESS_MIGRATION_PREVIEW_COPY.badgeReady),
      badgeSponsored: sponsoredLabel,
      itemInsufficientGas: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.itemInsufficientGas,
      ),
      itemUnsupportedTarget: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.itemUnsupportedTarget,
      ),
      topUpButton: t(KEYLESS_MIGRATION_PREVIEW_COPY.topUpButton),
      emergencyStage1Title: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.emergencyStage1Title,
      ),
      emergencyStage1Desc: (networkName: string, amountDisplay: string) =>
        isZh
          ? `${networkName} 上的网络费不足。建议仅转入 ${amountDisplay}（含 15% 预留）。切勿转入其他资产或大额资金。`
          : `The balance on ${networkName} can’t cover network fees. Send only ${amountDisplay} (includes a 15% buffer). Do not send other assets or large amounts.`,
      emergencyStage1Confirm: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.emergencyStage1Confirm,
      ),
      emergencyStage2Title: (networkName: string) =>
        isZh
          ? `补充网络费（${networkName}）`
          : `Network fee top-up (${networkName})`,
      emergencyStage2Recommended: (amountDisplay: string) =>
        isZh ? `建议仅转入 ${amountDisplay}` : `Send only ${amountDisplay}`,
      emergencyStage2Warning: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.emergencyStage2Warning,
      ),
      sourceWalletAddress: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.sourceWalletAddress,
      ),
      addressCopied: t(KEYLESS_MIGRATION_PREVIEW_COPY.addressCopied),
      depositedRefresh: t(KEYLESS_MIGRATION_PREVIEW_COPY.depositedRefresh),
      sweepNativeTitle: t(KEYLESS_MIGRATION_PREVIEW_COPY.sweepNativeTitle),
      sweepNativeDesc: t(KEYLESS_MIGRATION_PREVIEW_COPY.sweepNativeDesc),
      sweepNativeConfirm: t(KEYLESS_MIGRATION_PREVIEW_COPY.sweepNativeConfirm),
      sweepNativeKeep: t(KEYLESS_MIGRATION_PREVIEW_COPY.sweepNativeKeep),
      sweepNativeRetainedToast: t(
        KEYLESS_MIGRATION_PREVIEW_COPY.sweepNativeRetainedToast,
      ),
      confirmAndTransfer: (readyCount: number, totalCount: number) =>
        isZh
          ? `确认并一键转出 (${readyCount}/${totalCount})`
          : `Confirm & Transfer (${readyCount}/${totalCount})`,
      scanRemainingNetworks: (count: number) =>
        isZh
          ? `继续扫描剩余 ${count} 条链`
          : `Scan Remaining ${count} Network${count === 1 ? '' : 's'}`,
      skippedDialogTitle: isZh
        ? '部分资产将被跳过'
        : 'Some Assets Will Be Skipped',
      skippedDialogDesc: ({
        total,
        unsupported,
        insufficientGas,
        failedFees = 0,
        reservedGas = 0,
      }: {
        total: number;
        unsupported: number;
        insufficientGas: number;
        failedFees?: number;
        reservedGas?: number;
      }) => {
        const reasons: string[] = [];
        if (unsupported > 0) {
          reasons.push(
            isZh
              ? `${unsupported} 项目标钱包不支持`
              : `${unsupported} unsupported by destination wallet`,
          );
        }
        if (insufficientGas > 0) {
          reasons.push(
            isZh
              ? `${insufficientGas} 项网络费不足`
              : `${insufficientGas} with insufficient funds for network fees`,
          );
        }
        if (failedFees) {
          reasons.push(
            isZh
              ? `${failedFees} 项网络费预估失败`
              : `fee estimation failed for ${failedFees}`,
          );
        }
        if (reservedGas) {
          reasons.push(
            isZh
              ? `${reservedGas} 项保留原生币`
              : `${reservedGas} kept for network fees`,
          );
        }
        if (failedFees || reservedGas) {
          return isZh
            ? `${total} 项资产将留在原钱包（${reasons.join('，')}）。是否继续转移其余资产？`
            : `${total} ${total === 1 ? 'asset will stay' : 'assets will stay'} in your source wallet (${reasons.join(', ')}). Continue with the remaining assets?`;
        }
        if (reasons.length === 0) {
          return isZh
            ? `有 ${total} 项资产将在本次转移中自动跳过。你可以返回补充网络费，或继续转移其余可用资产。`
            : `${total} asset${total === 1 ? '' : 's'} will be skipped in this transfer. You can go back to top up for network fees, or continue transferring the remaining assets.`;
        }
        return isZh
          ? `有 ${total} 项资产将在本次转移中自动跳过（${reasons.join('，')}）。你可以取消并返回补充网络费，或继续转移其余可用资产。`
          : `${total} asset${total === 1 ? '' : 's'} will be skipped in this transfer (${reasons.join(', ')}). You can cancel to top up for network fees, or continue with the remaining assets.`;
      },
    },
    preTransfer: {
      highFee: (n: number) =>
        isZh
          ? `本次转移中有 ${n} 项资产的预计自付网络费高于其价值`
          : `For ${n} planned transfer${n === 1 ? '' : 's'}, the estimated fee exceeds the asset value.`,
      viewHighFees: isZh ? '查看费用过高的资产' : 'View high-fee assets',
      skipHighFees: (n: number) =>
        isZh ? `跳过这 ${n} 项并重新估费` : `Skip ${n} and re-estimate fees`,
      reviewSelection: isZh ? '返回调整选择' : 'Review selection',

      title: isZh ? '转账前确认' : 'Confirm Before Transfer',
      compactTitle: isZh ? '转账前确认' : 'Confirm transfer',
      summaryTitle: isZh ? '预计转移资产' : 'Est. transfer value',
      selfPayTotal: isZh ? '预计自付网络费' : 'Est. fees you pay',
      seeFees: isZh ? '见下方明细' : 'See breakdown',
      feeFilter: isZh ? '按网络费状态筛选' : 'Filter by fee status',
      feeFilterHint: isZh
        ? '只筛选明细，不改变转移范围'
        : 'Filtering doesn’t change which assets will transfer.',
      feeStatuses: {
        all: allStatuses,
        estimating: isZh ? '预估中' : 'Estimating',
        waiting: isZh ? '等待中' : 'Waiting',
        high: isZh ? '网络费高于资产价值' : 'Fee exceeds value',
        insufficient: t(KEYLESS_MIGRATION_PREVIEW_COPY.badgeInsufficientGas),
        failed: isZh ? '预估失败' : 'Estimate failed',
        unsupported: unavailable,
        reserved,
        retained,
        unpriced: isZh ? '网络费暂无估值' : 'Fee price unavailable',
        assetUnpriced: isZh ? '资产暂无估值' : 'Asset price unavailable',
        sponsored: sponsoredLabel,
        free: isZh ? '零网络费' : 'No fee',
        selfPaid: isZh ? '自付' : 'You pay',
        transferable: isZh ? '本次将转移' : 'Will transfer',
        skipped: isZh ? '本次不转移' : 'Won’t transfer',
      },
      insufficientHighFee: isZh
        ? '网络费不足 · 费用过高'
        : 'Low balance · High fee',
      unpricedSelfPaid: isZh ? '自付 · 暂无估值' : 'You pay · No price',
      unpricedBothReason: isZh
        ? '资产和网络费都暂无法折算法币，无法比较两者的价值。'
        : 'Neither the asset nor the fee has a fiat estimate, so their values can’t be compared.',
      unpricedFeeReason: isZh
        ? '暂无网络费的法币估值，无法比较网络费和资产价值。'
        : 'The fee has no fiat estimate, so it can’t be compared with the asset value.',
      unpricedAssetReason: isZh
        ? '暂无资产的法币估值，无法比较网络费和资产价值。'
        : 'The asset has no fiat estimate, so its value can’t be compared with the fee.',
      feeQuote: (amount: string, sponsored: boolean) => {
        if (sponsored) {
          return isZh
            ? `补贴前预估网络费为 ${amount}。`
            : `Estimated fee before sponsorship is ${amount}.`;
        }
        return isZh
          ? `本笔预估网络费为 ${amount}。`
          : `The estimated fee for this transfer is ${amount}.`;
      },
      selfPaidReason: isZh
        ? '网络费从该地址的原生币余额中扣除，实际金额以链上交易为准。'
        : 'The fee comes from the native token balance at this address. The final amount depends on the network.',
      freeReason: isZh
        ? '根据当前网络报价，这笔转账预计无需支付网络费。'
        : 'The current network estimate shows no fee for this transfer.',
      sponsoredReason: (tron?: boolean) => {
        if (tron) {
          return isZh
            ? '这笔转账通过 TRON 能量获得网络费补贴，预计无需自付。'
            : 'TRON energy covers the network fee for this transfer. You aren’t expected to pay it.';
        }
        return isZh
          ? '这笔转账已获得 OneKey 提供的网络费补贴，预计无需自付。'
          : 'OneKey covers the network fee for this transfer. You aren’t expected to pay it.';
      },
      insufficientReason: (network: string, topUp?: string) => {
        let amount = '';
        if (topUp) {
          amount = isZh
            ? `该地址建议补充约 ${topUp}，已预留网络费波动空间。`
            : `The suggested top-up of about ${topUp} includes a buffer for fee changes. `;
        }
        return isZh
          ? `该地址在 ${network} 上的原生币余额不足以支付所选代币的自付网络费合计。${amount}如不补充，将跳过这笔转账。`
          : `This address doesn’t hold enough native tokens on ${network} to cover the combined fees you pay for the selected tokens. ${amount}Without a top-up, this transfer will be skipped.`;
      },
      feeComparison: (value: string, excess: string) =>
        isZh
          ? `这笔资产价值 ${value}，预计自付网络费比它高出 ${excess}。`
          : `This asset is worth ${value}. The estimated fee you pay exceeds its value by ${excess}.`,
      highFeeReason: isZh
        ? '继续会转出这笔资产，你也可以跳过高费用资产。'
        : 'This asset will transfer unless you exclude it.',
      failedFeeReason: (network: string) =>
        isZh
          ? `未能在 ${network} 上获取这笔转账的有效网络费报价。你可以重试估费，直接继续将跳过这笔转账。`
          : `No valid fee estimate was available for this transfer on ${network}. Retry the estimate or continue to skip this transfer.`,
      retainedReason: isZh
        ? '你选择了保留原生币。该余额将留在原钱包，不会产生这笔转账的网络费。'
        : 'You chose to keep native tokens in the original wallet. This transfer won’t be sent or charged.',
      feeErrors: (count: number) =>
        isZh
          ? `${count} 项资产无法预估网络费，将跳过`
          : `${count} asset${count === 1 ? '' : 's'} will be skipped after failed fee checks.`,
      feeSkipped,
      reservedGasReason: isZh
        ? '同一账户有代币暂不能转出，已保留原生币支付后续网络费'
        : 'Native tokens were kept to cover future network fees for skipped tokens in this account.',
      locate: isZh ? '定位' : 'Locate',
      activeFees: (count: number) =>
        isZh ? `${count} 项预估中` : `${count} in progress`,
      needGas: (count: number) =>
        isZh ? `${count} 项网络费不足` : `Low fee balance (${count})`,
      estimatingTitle: isZh ? '预估网络费中' : 'Estimating fees',
      feeProgress: (done: number, total: number) =>
        isZh
          ? `已处理 ${done}/${total} 项资产`
          : `${done}/${total} assets processed`,
      preparingFees: isZh
        ? '正在检查收款地址…'
        : 'Checking receiving addresses…',
      finalizingFees: isZh ? '正在汇总网络费…' : 'Calculating fee totals…',
      summaryItems: (itemCount: number, chainCount: number) =>
        isZh
          ? `${itemCount} 笔转移 · ${chainCount} 条链`
          : `${itemCount} transfer${itemCount === 1 ? '' : 's'} · ${chainCount} network${chainCount === 1 ? '' : 's'}`,
      nativeStrategyTitle: isZh ? '原生币处理方式' : 'Native token options',
      nativeStrategyDesc: isZh
        ? '如果原钱包在外部协议中还有资产，建议保留原生币，用于支付取回资产时的网络费。'
        : 'Keep native tokens to cover network fees if you still have DeFi, staking or perps positions to close.',
      nativeRetainedOnlyHint: isZh
        ? '当前仅包含原生币，选择保留将无资产可转出。'
        : 'Only native tokens are ready to transfer. Choose to sweep them or go back.',
      startTransfer: isZh ? '确认并开始转移' : 'Confirm & Start Transfer',
      simulate: isZh ? '模拟转' : 'Simulate transfer',
      signOnlyHint: isZh
        ? '只签名，不广播，资产不会转出'
        : 'Sign only. No funds will be sent.',
      devSignOnlyHint: isZh
        ? '开发设置已开启「始终只签名不广播」'
        : 'Sign-only mode is enforced in developer settings.',
      broadcastHint: isZh
        ? '签名后将广播交易并转出资产'
        : 'Transactions will be broadcast and funds sent.',
      startSimulation: isZh ? '开始模拟转' : 'Start simulation',
      refreshingSubsidy: isZh ? '正在刷新补贴状态...' : 'Refreshing subsidy...',
      loginGateTitle: t(KEYLESS_MIGRATION_PREVIEW_COPY.subsidyTitle),
      loginGateDesc: isZh
        ? '登录 OneKey ID 后可逐笔查询补贴。未获补贴的交易需自付网络费。'
        : 'Sign in to OneKey ID to check each transfer for a subsidy. You pay the network fee for transfers without a subsidy.',
      loginGateSkip: isZh ? '跳过，自付网络费' : 'Skip and pay network fees',
      estimateFailedTitle: isZh
        ? '网络费估算失败，请重试'
        : 'Failed to estimate fees. Please retry.',
      retryEstimate: isZh ? '重试估费' : 'Retry Estimation',
      sponsoredCount: (count: number) =>
        isZh ? `${count} 笔${sponsoredLabel}` : `${count} sponsored`,
    },
    progress: {
      batchInterrupted: t(KEYLESS_MIGRATION_PROGRESS_COPY.batchInterrupted),
      retryFailed: t(KEYLESS_MIGRATION_PROGRESS_COPY.retryFailed),
      manualNetworks,
      resultStatuses: {
        unsupported_target: isZh
          ? '目标钱包不支持'
          : 'Unsupported by destination',
        noAddress: isZh ? '收款地址不可用' : 'No receiving address',
        unsupportedNetworks: isZh ? '不支持的网络' : 'Unsupported networks',
        failedNetworks: isZh ? '扫描失败的网络' : 'Failed network scans',
        remainingNetworks: isZh ? '未扫描的网络' : 'Unscanned networks',
        holdings: isZh ? '特殊持仓' : 'Other holdings',
      },
      review: {
        manual: isZh
          ? '暂不支持一键迁移。如有相关资产，请在原钱包中手动转移。'
          : 'One-click migration is unavailable. If you have assets here, transfer them manually from the original wallet.',
        failed: isZh
          ? '部分余额查询失败，请重新扫描此网络。'
          : 'Some balance checks failed. Scan this network again.',
        remaining: isZh
          ? '部分账户尚未扫描，请继续扫描剩余网络。'
          : 'Some accounts were not scanned. Continue scanning the remaining networks.',
        failedAndRemaining: isZh
          ? '部分余额查询失败，另有账户尚未扫描。请重新扫描此网络。'
          : 'Some balance checks failed and others are incomplete. Scan this network again.',
        defi: isZh
          ? '请到相应协议查看并取回资产。'
          : 'Review and withdraw your assets in the relevant protocol.',
        perps: isZh ? '永续合约' : 'Perpetuals',
        perpsHint: isZh
          ? '请在合约账户中检查仓位和可提取余额。'
          : 'Check your positions and available balance in your perpetuals account.',
        nft: isZh
          ? '请在原钱包中逐件转移 NFT。'
          : 'Transfer NFTs individually from your original wallet.',
        nftCount: (n: number) =>
          isZh ? `${n} 件` : `${n} NFT${n === 1 ? '' : 's'}`,
        positionCount: (n: number) =>
          isZh ? `${n} 个仓位` : `${n} position${n === 1 ? '' : 's'}`,
      },
      transferError: (message?: string) => {
        switch (message) {
          case EKeylessMigrationConfirmationError.NativePending:
            return getTransferCopy(locale ?? 'en').heldReason(
              'priorNativePending',
              true,
            );
          case EKeylessMigrationConfirmationError.NativeUnresolved:
            return getTransferCopy(locale ?? 'en').heldReason(
              'priorNativeUnresolved',
              true,
            );
          case EKeylessMigrationConfirmationError.Timeout:
            return isZh
              ? '等待代币转账确认超时，原生币未转出。重试会重新查询确认状态，不会重复发送已提交的代币交易。'
              : 'Token confirmation timed out. Native tokens weren’t sent. Retrying checks the status again without resending submitted token transfers.';
          case EKeylessMigrationConfirmationError.Unavailable:
            return isZh
              ? '无法核实代币转账状态，原生币未转出。请在区块浏览器中核对转账记录。'
              : 'Couldn’t verify the token transfer. Native tokens weren’t sent. Check the transfer in a block explorer.';
          case EKeylessMigrationConfirmationError.BalanceUnavailable:
            return isZh
              ? '无法查询已确认的原生币余额，原生币未转出。请稍后重试。'
              : 'Couldn’t check the confirmed native token balance. Native tokens weren’t sent. Try again later.';
          case EKeylessMigrationConfirmationError.Reverted:
            return isZh
              ? '代币交易已在链上回滚，代币未转出。请核对交易详情后重试。'
              : 'The token transfer reverted on-chain. No tokens were sent. Check the transaction details before retrying.';
          default:
            return message;
        }
      },
    },
  };
}
