import type { INotificationPushSettings } from '@onekeyhq/shared/types/notification';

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
  'marketUpdatesEnabled',
  'campaignsEnabled',
] as const satisfies readonly (keyof INotificationPushSettings)[];

export type INotificationToggleKey = (typeof NOTIFICATION_TOGGLE_KEYS)[number];

export const NOTIFICATION_SETTINGS_DEFAULTS = {
  pushEnabled: false,
  accountActivityPushEnabled: true,
  priceAlertsEnabled: true,
  perpsEnabled: true,
  announcementEnabled: true,
  dailyUpdateEnabled: true,
} satisfies INotificationPushSettings;

export function hasNotificationToggleSettings(
  settings: INotificationPushSettings | undefined,
) {
  return Boolean(
    settings &&
    NOTIFICATION_TOGGLE_KEYS.some((key) => typeof settings[key] === 'boolean'),
  );
}

// Servers that split marketing pushes return both groups as resolved
// booleans. Older servers return neither, and the page keeps the single
// legacy marketing switch.
export function isSplitMarketingSupported(
  settings: INotificationPushSettings | undefined,
) {
  return (
    typeof settings?.marketUpdatesEnabled === 'boolean' &&
    typeof settings?.campaignsEnabled === 'boolean'
  );
}

export function getMarketingGroups(settings: INotificationPushSettings) {
  return {
    marketUpdates:
      settings.marketUpdatesEnabled ?? !!settings.dailyUpdateEnabled,
    campaigns: settings.campaignsEnabled ?? !!settings.dailyUpdateEnabled,
  };
}

// Keep dailyUpdateEnabled equal to "any marketing group on", so clients that
// only know the legacy switch still show the right state.
export function buildMarketingGroupUpdate(
  settings: INotificationPushSettings,
  change: { marketUpdates?: boolean; campaigns?: boolean },
): INotificationPushSettings {
  const current = getMarketingGroups(settings);
  const marketUpdates = change.marketUpdates ?? current.marketUpdates;
  const campaigns = change.campaigns ?? current.campaigns;
  return {
    marketUpdatesEnabled: marketUpdates,
    campaignsEnabled: campaigns,
    dailyUpdateEnabled: marketUpdates || campaigns,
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
