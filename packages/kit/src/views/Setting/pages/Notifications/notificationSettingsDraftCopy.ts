import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IMarketUpdateTopicKey } from '@onekeyhq/shared/src/utils/notificationSettingsUtils';

type ITopicCopy = { title: string; description: string };

// Prototype copy for the regrouped notification settings. Not in Lokalise yet:
// move each entry to onekey-i18n through the 1k-i18n workflow before shipping.
const NOTIFICATION_SETTINGS_DRAFT_COPY = {
  en: {
    masterDesc: 'Turn off to stop all notifications from OneKey.',
    accountActivityDesc:
      'Transfers, trades, reward payouts, orders, and support replies.',
    chooseAccounts: 'Choose accounts',
    chooseAccountsDesc:
      'Up to {count} accounts get account activity notifications.',
    chooseAccountsPrimeDesc:
      'Up to {count} accounts. Prime raises this to {primeCount}.',
    perpsDesc: 'Position changes, TP/SL, and liquidations.',
    priceAlertsDesc: 'Big moves in your starred tokens.',
    announcementsDesc: 'Security alerts, app updates, and maintenance.',
    marketUpdates: 'Market updates',
    marketUpdatesDesc: 'New listings and trending markets.',
    marketUpdatesAllOn: 'All on',
    marketUpdatesSomeOn: '{count} on',
    marketUpdatesOff: 'Off',
    campaigns: 'Events and rewards',
    campaignsDesc: 'Trading competitions, reward programs, and member events.',
    marketingLegacy: 'Market updates and events',
    marketingLegacyDesc: 'New listings, market trends, and events.',
    previewDesc: '',
    topics: {
      marketUpdatesPerpsEnabled: {
        title: 'Perps',
        description: 'Perpetual markets.',
      },
      marketUpdatesTradeEnabled: {
        title: 'Trade',
        description: 'Tokens, stock tokens, and new networks.',
      },
      marketUpdatesDefiEnabled: {
        title: 'DeFi',
        description: 'Earn products and yield opportunities.',
      },
      marketUpdatesMarketEnabled: {
        title: 'Market',
        description: 'Market and sector trends.',
      },
    } satisfies Record<IMarketUpdateTopicKey, ITopicCopy>,
  },
  'zh-CN': {
    masterDesc: '关闭后不再收到 OneKey 的任何通知',
    accountActivityDesc: '收发和交易、奖励到账、订单和客服回复',
    chooseAccounts: '选择账户',
    chooseAccountsDesc: '最多 {count} 个账户接收账户活动通知',
    chooseAccountsPrimeDesc:
      '最多 {count} 个账户，Prime 会员可增至 {primeCount} 个',
    perpsDesc: '仓位变动、止盈止损和强平',
    priceAlertsDesc: '收藏代币的大幅涨跌',
    announcementsDesc: '安全警报、版本更新和服务维护',
    marketUpdates: '市场动态',
    marketUpdatesDesc: '新标的上线和市场热点',
    marketUpdatesAllOn: '全部开启',
    marketUpdatesSomeOn: '已开启 {count} 项',
    marketUpdatesOff: '已关闭',
    campaigns: '活动和奖励',
    campaignsDesc: '交易赛、奖励计划和会员活动',
    marketingLegacy: '市场动态和活动',
    marketingLegacyDesc: '新标的上线、市场热点和活动',
    previewDesc: '及时收到账户动态、安全提醒等重要信息',
    topics: {
      marketUpdatesPerpsEnabled: { title: '合约', description: '永续合约标的' },
      marketUpdatesTradeEnabled: {
        title: '交易',
        description: '代币、股票代币和新网络',
      },
      marketUpdatesDefiEnabled: {
        title: 'DeFi',
        description: '理财产品和收益机会',
      },
      marketUpdatesMarketEnabled: {
        title: '市场',
        description: '大盘和板块走势',
      },
    } satisfies Record<IMarketUpdateTopicKey, ITopicCopy>,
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
