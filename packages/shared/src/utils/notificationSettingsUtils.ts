import type {
  INotificationPushSettings,
  INotificationPushToggleKey,
} from '../../types/notification';

// /notification/v1/config/*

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

// What the server starts a new client with: everything on but the master.
const DEFAULTS = {
  pushEnabled: false,
  accountActivityPushEnabled: true,
  priceAlertsEnabled: true,
  perpsEnabled: true,
  announcementEnabled: true,
  dailyUpdateEnabled: true,
  referralEnabled: true,
  serviceNotificationEnabled: true,
  marketUpdatesEnabled: true,
  campaignsEnabled: true,
} satisfies INotificationPushSettings;

export function hasNotificationToggleSettings(
  settings: INotificationPushSettings | undefined | null,
): boolean {
  return Boolean(
    settings && TOGGLE_KEYS.some((key) => typeof settings[key] === 'boolean'),
  );
}

// An unregistered client gets a config without switches; fill in the
// defaults the server starts it with.
export function buildNextNotificationSettings(
  settings: INotificationPushSettings | undefined,
  partSettings: INotificationPushSettings,
): INotificationPushSettings {
  const base = hasNotificationToggleSettings(settings)
    ? settings
    : { ...settings, ...DEFAULTS };
  return { ...base, ...partSettings };
}
