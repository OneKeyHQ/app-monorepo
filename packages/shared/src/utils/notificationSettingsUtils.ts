import { ENotificationSwitchId } from '../../types/notification';

import type {
  INotificationPushSettings,
  INotificationSettingsV2,
  INotificationSettingsV2Patch,
  INotificationSwitches,
} from '../../types/notification';

// ---- v1 (/notification/v1/config/*) ----

// Category switches of the v1 config. `maxAccount` and `supportedNetworks`
// are returned for an unregistered client too, so they do not mean the server
// holds a config yet.
const LEGACY_TOGGLE_KEYS = [
  'pushEnabled',
  'accountActivityPushEnabled',
  'priceAlertsEnabled',
  'perpsEnabled',
  'announcementEnabled',
  'dailyUpdateEnabled',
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
    LEGACY_TOGGLE_KEYS.some((key) => typeof settings[key] === 'boolean'),
  );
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

// ---- v2 (/notification/v2/settings) ----

export const NOTIFICATION_SWITCH_IDS = Object.values(ENotificationSwitchId);

// A switch the server has not returned yet counts as on, so a newly added
// category starts enabled.
export function isNotificationSwitchOn(
  switches: INotificationSwitches,
  id: ENotificationSwitchId,
) {
  return switches[id] ?? true;
}

export function applyNotificationSettingsV2Patch(
  settings: INotificationSettingsV2,
  patch: INotificationSettingsV2Patch,
): INotificationSettingsV2 {
  return {
    ...settings,
    pushEnabled: patch.pushEnabled ?? settings.pushEnabled,
    switches: { ...settings.switches, ...patch.switches },
  };
}

export function mergeNotificationSettingsV2Patch(
  a: INotificationSettingsV2Patch | undefined,
  b: INotificationSettingsV2Patch,
): INotificationSettingsV2Patch {
  return {
    ...a,
    ...b,
    switches: { ...a?.switches, ...b.switches },
  };
}

// ---- v1 compatibility layer kept by the server for older clients ----

// Which v2 switches each v1 field used to cover. A v1 write changes all of
// them, so an older client can still turn off what its own page shows.
const LEGACY_FIELD_SWITCHES: Partial<
  Record<keyof INotificationPushSettings, ENotificationSwitchId[]>
> = {
  accountActivityPushEnabled: [
    ENotificationSwitchId.walletActivity,
    ENotificationSwitchId.referral,
    ENotificationSwitchId.service,
  ],
  perpsEnabled: [ENotificationSwitchId.perps],
  priceAlertsEnabled: [ENotificationSwitchId.priceAlerts],
  announcementEnabled: [ENotificationSwitchId.announcements],
  dailyUpdateEnabled: [
    ENotificationSwitchId.marketUpdates,
    ENotificationSwitchId.campaigns,
  ],
};

export function toLegacyNotificationSettings(
  settings: INotificationSettingsV2,
): INotificationPushSettings {
  const on = (id: ENotificationSwitchId) =>
    isNotificationSwitchOn(settings.switches, id);
  return {
    pushEnabled: settings.pushEnabled,
    accountActivityPushEnabled: on(ENotificationSwitchId.walletActivity),
    perpsEnabled: on(ENotificationSwitchId.perps),
    priceAlertsEnabled: on(ENotificationSwitchId.priceAlerts),
    announcementEnabled: on(ENotificationSwitchId.announcements),
    dailyUpdateEnabled:
      on(ENotificationSwitchId.marketUpdates) ||
      on(ENotificationSwitchId.campaigns),
    maxAccount: settings.maxAccount,
  };
}

// Older clients post the whole v1 object back, so only the fields whose value
// differs from what they were shown are applied.
export function applyLegacyNotificationSettingsWrite(
  settings: INotificationSettingsV2,
  legacy: INotificationPushSettings,
): INotificationSettingsV2 {
  const current = toLegacyNotificationSettings(settings);
  const switches: INotificationSwitches = { ...settings.switches };
  for (const [field, ids] of Object.entries(LEGACY_FIELD_SWITCHES) as [
    keyof INotificationPushSettings,
    ENotificationSwitchId[],
  ][]) {
    const value = legacy[field];
    if (typeof value === 'boolean' && value !== current[field]) {
      ids.forEach((id) => {
        switches[id] = value;
      });
    }
  }
  return {
    ...settings,
    pushEnabled:
      typeof legacy.pushEnabled === 'boolean'
        ? legacy.pushEnabled
        : settings.pushEnabled,
    switches,
  };
}
