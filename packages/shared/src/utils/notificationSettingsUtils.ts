import type {
  INotificationPushSettings,
  INotificationPushToggleKey,
} from '../../types/notification';

// /notification/v1/config/*

export const NOTIFICATION_SWITCHES_VERSION_CATEGORIES = 2;

// `maxAccount`, `supportedNetworks` and `switchesVersion` are returned for an
// unregistered client too, so they do not mean the server holds a config yet.
const TOGGLE_KEYS = [
  'pushEnabled',
  'accountActivityPushEnabled',
  'priceAlertsEnabled',
  'perpsEnabled',
  'announcementEnabled',
  'dailyUpdateEnabled',
  'referralEnabled',
  'serviceNotificationEnabled',
  'marketUpdatesEnabled',
  'campaignsEnabled',
] as const satisfies readonly INotificationPushToggleKey[];

const LEGACY_DEFAULTS = {
  pushEnabled: false,
  accountActivityPushEnabled: true,
  priceAlertsEnabled: true,
  perpsEnabled: true,
  announcementEnabled: true,
  dailyUpdateEnabled: true,
} satisfies INotificationPushSettings;

const CATEGORY_DEFAULTS = {
  ...LEGACY_DEFAULTS,
  referralEnabled: true,
  serviceNotificationEnabled: true,
  marketUpdatesEnabled: true,
  campaignsEnabled: true,
} satisfies INotificationPushSettings;

export function isNotificationCategorySettings(
  settings: INotificationPushSettings | undefined | null,
): boolean {
  return (
    (settings?.switchesVersion ?? 0) >= NOTIFICATION_SWITCHES_VERSION_CATEGORIES
  );
}

export function hasNotificationToggleSettings(
  settings: INotificationPushSettings | undefined | null,
): boolean {
  return Boolean(
    settings && TOGGLE_KEYS.some((key) => typeof settings[key] === 'boolean'),
  );
}

// An unregistered client gets a config without switches; fill in the
// defaults the server starts a new client with.
export function buildNextNotificationSettings(
  settings: INotificationPushSettings | undefined,
  partSettings: INotificationPushSettings,
): INotificationPushSettings {
  const defaults = isNotificationCategorySettings(settings)
    ? CATEGORY_DEFAULTS
    : LEGACY_DEFAULTS;
  const base = hasNotificationToggleSettings(settings)
    ? settings
    : { ...settings, ...defaults };
  return { ...base, ...partSettings };
}
