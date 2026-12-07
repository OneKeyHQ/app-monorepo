import { useMemo } from 'react';

import { useIntl } from 'react-intl';

// Prototype copy for the regrouped notification settings. Not in Lokalise yet:
// move each entry to onekey-i18n through the 1k-i18n workflow before shipping.
const NOTIFICATION_SETTINGS_DRAFT_COPY = {
  en: {
    masterDesc: 'Turn off to stop all notifications from OneKey.',
    alertsGroup: 'Alerts & updates',
    walletActivity: 'Wallet activity',
    walletActivityDesc: 'Transfers, trades, and risky incoming funds.',
    notificationAccounts: 'Notification accounts',
    notificationAccountsDesc: 'For wallet activity.',
    notificationAccountsPrimeHint:
      'For wallet activity. Prime raises the limit to {primeCount}.',
    accountCount: '{enabled}/{max}',
    perpsDesc: 'Order fills and liquidations.',
    referral: 'Referral rewards',
    referralDesc: 'Pending, paid, and refunded referral rewards.',
    service: 'Service updates',
    serviceDesc: 'Support replies and export results.',
    priceAlertsDesc: 'Big moves in your starred tokens.',
    announcementsDesc: 'Security alerts, major updates, and downtime.',
    marketUpdates: 'Market updates',
    marketUpdatesDesc: 'New tokens, perps, DeFi, and market trends.',
    campaigns: 'Events and promotions',
    campaignsDesc:
      'Trading competitions, partner promotions, and member events.',
    marketingLegacy: 'Market updates and events',
    marketingLegacyDesc: 'New listings, market trends, and events.',
    previewDesc: '',
  },
  'zh-CN': {
    masterDesc: '关闭后不再收到 OneKey 的任何通知',
    alertsGroup: '提醒和动态',
    walletActivity: '钱包活动',
    walletActivityDesc: '收发和交易、风险资金提醒',
    notificationAccounts: '通知账户',
    notificationAccountsDesc: '用于钱包活动',
    notificationAccountsPrimeHint:
      '用于钱包活动，Prime 会员可增至 {primeCount} 个',
    accountCount: '{enabled}/{max}',
    perpsDesc: '订单成交和强平',
    referral: '邀请返佣',
    referralDesc: '返佣待发放、到账和退款',
    service: '服务通知',
    serviceDesc: '客服回复和导出结果',
    priceAlertsDesc: '收藏代币的大幅涨跌',
    announcementsDesc: '安全警报、重要更新和停机维护',
    marketUpdates: '市场动态',
    marketUpdatesDesc: '新币、合约、DeFi 和市场热点',
    campaigns: '活动和优惠',
    campaignsDesc: '交易赛、合作推广和会员活动',
    marketingLegacy: '市场动态和活动',
    marketingLegacyDesc: '新标的上线、市场热点和活动',
    previewDesc: '及时收到账户动态、安全提醒等重要信息',
  },
} as const;

export type INotificationSettingsDraftCopy =
  (typeof NOTIFICATION_SETTINGS_DRAFT_COPY)[keyof typeof NOTIFICATION_SETTINGS_DRAFT_COPY];

export function formatDraftCopy(
  template: string,
  values: Record<string, string | number>,
) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}

export function useNotificationSettingsDraftCopy(): INotificationSettingsDraftCopy {
  const intl = useIntl();
  return useMemo(
    () =>
      intl.locale === 'zh-CN'
        ? NOTIFICATION_SETTINGS_DRAFT_COPY['zh-CN']
        : NOTIFICATION_SETTINGS_DRAFT_COPY.en,
    [intl.locale],
  );
}
