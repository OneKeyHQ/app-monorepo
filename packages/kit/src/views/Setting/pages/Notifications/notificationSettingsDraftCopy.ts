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
      'Transfers, trades, risky incoming funds, and reward payouts.',
    chooseAccounts: 'Choose accounts',
    chooseAccountsDesc: 'For account activity notifications.',
    chooseAccountsPrimeHint:
      'For account activity. Prime raises the limit to {primeCount}.',
    chooseAccountsCount: '{enabled}/{max}',
    perpsDesc: 'Position changes, TP/SL, and liquidations.',
    priceAlertsDesc: 'Big moves in your starred tokens.',
    serviceUpdates: 'Support and orders',
    serviceUpdatesDesc: 'Support replies, order status, and exports.',
    announcementsDesc: 'Security alerts, major updates, and maintenance.',
    marketUpdates: 'Market updates',
    marketUpdatesDesc: 'New perps and tokens, DeFi, and market trends.',
    marketUpdatesAllOn: 'All on',
    marketUpdatesSomeOn: '{count} on',
    marketUpdatesOff: 'Off',
    campaigns: 'Events and promotions',
    campaignsDesc:
      'Trading competitions, partner promotions, and member events.',
    marketingLegacy: 'Market updates and events',
    marketingLegacyDesc: 'New listings, market trends, and events.',
    previewDesc: '',
    topics: {
      marketUpdatesPerpsEnabled: {
        title: 'Perps listings',
        description: 'New and trending perpetual markets.',
      },
      marketUpdatesTradeEnabled: {
        title: 'Tokens and networks',
        description: 'New tokens, stock tokens, and networks.',
      },
      marketUpdatesDefiEnabled: {
        title: 'DeFi',
        description: 'Earn products and yield opportunities.',
      },
      marketUpdatesMarketEnabled: {
        title: 'Market trends',
        description: 'Market and sector moves.',
      },
    } satisfies Record<IMarketUpdateTopicKey, ITopicCopy>,
  },
  'zh-CN': {
    masterDesc: '关闭后不再收到 OneKey 的任何通知',
    accountActivityDesc: '收发和交易、高风险资金提醒和奖励到账',
    chooseAccounts: '选择账户',
    chooseAccountsDesc: '用于账户活动通知',
    chooseAccountsPrimeHint: '用于账户活动，Prime 会员可增至 {primeCount} 个',
    chooseAccountsCount: '{enabled}/{max}',
    perpsDesc: '仓位变动、止盈止损和强平',
    priceAlertsDesc: '收藏代币的大幅涨跌',
    serviceUpdates: '客服和订单',
    serviceUpdatesDesc: '客服回复、订单状态和导出结果',
    announcementsDesc: '安全警报、重要更新和服务维护',
    marketUpdates: '市场动态',
    marketUpdatesDesc: '合约和币种上新、DeFi 和大盘行情',
    marketUpdatesAllOn: '全部开启',
    marketUpdatesSomeOn: '已开启 {count} 项',
    marketUpdatesOff: '已关闭',
    campaigns: '活动和优惠',
    campaignsDesc: '交易赛、合作推广和会员活动',
    marketingLegacy: '市场动态和活动',
    marketingLegacyDesc: '新标的上线、市场热点和活动',
    previewDesc: '及时收到账户动态、安全提醒等重要信息',
    topics: {
      marketUpdatesPerpsEnabled: {
        title: '合约上新',
        description: '新上线和热门的永续合约',
      },
      marketUpdatesTradeEnabled: {
        title: '币种和网络',
        description: '新代币、股票代币和新网络',
      },
      marketUpdatesDefiEnabled: {
        title: 'DeFi',
        description: '理财产品和收益机会',
      },
      marketUpdatesMarketEnabled: {
        title: '大盘行情',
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
