import type { INotificationPushSettings } from '../../types/notification';

export const MARKET_UPDATE_TOPIC_KEYS = [
  'marketUpdatesPerpsEnabled',
  'marketUpdatesTradeEnabled',
  'marketUpdatesDefiEnabled',
  'marketUpdatesMarketEnabled',
] as const satisfies readonly (keyof INotificationPushSettings)[];

export type IMarketUpdateTopicKey = (typeof MARKET_UPDATE_TOPIC_KEYS)[number];

// The fields that replace dailyUpdateEnabled on servers with split marketing.
export const SPLIT_MARKETING_KEYS = [
  'marketUpdatesEnabled',
  ...MARKET_UPDATE_TOPIC_KEYS,
  'campaignsEnabled',
] as const satisfies readonly (keyof INotificationPushSettings)[];

// Category switches written by the settings page. `maxAccount` and
// `supportedNetworks` are returned for an unregistered client too, so they do
// not mean the server holds a config yet.
const NOTIFICATION_TOGGLE_KEYS = [
  'pushEnabled',
  'accountActivityPushEnabled',
  'priceAlertsEnabled',
  'perpsEnabled',
  'announcementEnabled',
  'dailyUpdateEnabled',
  ...SPLIT_MARKETING_KEYS,
] as const satisfies readonly (keyof INotificationPushSettings)[];

export const NOTIFICATION_SETTINGS_DEFAULTS = {
  pushEnabled: false,
  accountActivityPushEnabled: true,
  priceAlertsEnabled: true,
  perpsEnabled: true,
  announcementEnabled: true,
  dailyUpdateEnabled: true,
} satisfies INotificationPushSettings;

export function hasNotificationToggleSettings(
  settings: INotificationPushSettings | undefined | null,
): boolean {
  return Boolean(
    settings &&
    NOTIFICATION_TOGGLE_KEYS.some((key) => typeof settings[key] === 'boolean'),
  );
}

// Servers with split marketing return every split field as a resolved
// boolean. Anything less keeps the page on the single legacy switch.
export function isSplitMarketingSupported(
  settings: INotificationPushSettings | undefined,
) {
  return SPLIT_MARKETING_KEYS.every(
    (key) => typeof settings?.[key] === 'boolean',
  );
}

export type IMarketingState = {
  marketUpdates: boolean;
  topics: Record<IMarketUpdateTopicKey, boolean>;
  campaigns: boolean;
};

export function getMarketingState(
  settings: INotificationPushSettings,
): IMarketingState {
  const legacy = !!settings.dailyUpdateEnabled;
  const topics = Object.fromEntries(
    MARKET_UPDATE_TOPIC_KEYS.map((key) => [key, settings[key] ?? legacy]),
  ) as Record<IMarketUpdateTopicKey, boolean>;
  return {
    marketUpdates: settings.marketUpdatesEnabled ?? legacy,
    topics,
    campaigns: settings.campaignsEnabled ?? legacy,
  };
}

// True when any marketing push can still reach the user.
export function isAnyMarketingDelivered(state: IMarketingState) {
  return (
    state.campaigns ||
    (state.marketUpdates && Object.values(state.topics).some(Boolean))
  );
}

// Writes every split field plus the derived legacy switch, so clients that
// only know dailyUpdateEnabled still see whether marketing reaches the user.
export function buildMarketingUpdate(
  settings: INotificationPushSettings,
  change: Partial<
    Pick<INotificationPushSettings, (typeof SPLIT_MARKETING_KEYS)[number]>
  >,
): INotificationPushSettings {
  const current = getMarketingState(settings);
  const next: IMarketingState = {
    marketUpdates: change.marketUpdatesEnabled ?? current.marketUpdates,
    campaigns: change.campaignsEnabled ?? current.campaigns,
    topics: Object.fromEntries(
      MARKET_UPDATE_TOPIC_KEYS.map((key) => [
        key,
        change[key] ?? current.topics[key],
      ]),
    ) as Record<IMarketUpdateTopicKey, boolean>,
  };
  return {
    marketUpdatesEnabled: next.marketUpdates,
    ...next.topics,
    campaignsEnabled: next.campaigns,
    dailyUpdateEnabled: isAnyMarketingDelivered(next),
  };
}

export function buildNextNotificationSettings(
  settings: INotificationPushSettings | undefined,
  partSettings: INotificationPushSettings,
): INotificationPushSettings {
  const base = hasNotificationToggleSettings(settings)
    ? settings
    : { ...settings, ...NOTIFICATION_SETTINGS_DEFAULTS };
  return { ...base, ...partSettings };
}
