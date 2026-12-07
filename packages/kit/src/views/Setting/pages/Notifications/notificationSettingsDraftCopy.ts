import { useMemo } from 'react';

import { useIntl } from 'react-intl';

// Prototype copy for the regrouped notification settings. Not in Lokalise yet:
// move each entry to onekey-i18n through the 1k-i18n workflow before shipping.
const NOTIFICATION_SETTINGS_DRAFT_COPY = {
  en: {
    masterDesc:
      'Turn off to stop all notifications, including security alerts.',
    accountActivityDesc: 'Receives, sends, and trades in your accounts.',
    chooseAccounts: 'Choose accounts',
    chooseAccountsDesc:
      'Up to {count} accounts get account activity notifications.',
    perpsDesc: 'Position changes and liquidations.',
    priceAlertsDesc: 'Big moves in your starred tokens.',
    announcements: 'Announcements',
    announcementsDesc: 'App updates and news from OneKey.',
    announcementsLegacyDesc:
      'App updates, security alerts, and news from OneKey.',
    marketUpdates: 'Market updates',
    marketUpdatesDesc: 'New listings and big market moves.',
    campaigns: 'Rewards and events',
    campaignsDesc: 'Campaigns, reward programs, and new features.',
    marketingLegacy: 'Market updates and events',
    marketingLegacyDesc: 'New listings, market moves, and campaigns.',
    alwaysOn: 'Security and service',
    alwaysOnDesc:
      'Risk alerts, support replies, export results, and order updates.',
    alwaysOnValue: 'Always on',
    previewDesc: '',
  },
  'zh-CN': {
    masterDesc: '关闭后不再收到任何通知，包括安全提醒',
    accountActivityDesc: '账户的收款、转账和交易',
    chooseAccounts: '选择账户',
    chooseAccountsDesc: '最多 {count} 个账户接收账户活动通知',
    perpsDesc: '仓位变动和强平',
    priceAlertsDesc: '收藏代币的大幅涨跌',
    announcements: '公告',
    announcementsDesc: '版本更新和 OneKey 动态',
    announcementsLegacyDesc: '版本更新、安全提醒和 OneKey 动态',
    marketUpdates: '市场动态',
    marketUpdatesDesc: '新币上架和行情异动',
    campaigns: '活动和奖励',
    campaignsDesc: '运营活动、奖励计划和新功能',
    marketingLegacy: '市场动态和活动',
    marketingLegacyDesc: '新币上架、行情变化和活动',
    alwaysOn: '安全和服务通知',
    alwaysOnDesc: '风险提醒、客服回复、导出结果和订单状态',
    alwaysOnValue: '始终开启',
    previewDesc: '及时收到账户动态、安全提醒等重要信息',
  },
} as const;

export type INotificationSettingsDraftCopy = {
  [K in keyof (typeof NOTIFICATION_SETTINGS_DRAFT_COPY)['en']]: string;
};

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
