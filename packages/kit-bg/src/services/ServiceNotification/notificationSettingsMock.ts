import { NOTIFICATION_SWITCH_IDS } from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import type {
  INotificationPushSettings,
  INotificationSettingsV2,
} from '@onekeyhq/shared/types/notification';

// Dev-only stand-ins for the notification settings API, so the settings page
// can be checked against the current server and the proposed v2 one before
// either ships. The v2 mock also answers v1 calls through the compatibility
// layer the server is expected to keep for older clients.
export function buildMockLegacyNotificationSettings(): INotificationPushSettings {
  return {
    maxAccount: 20,
    pushEnabled: true,
    accountActivityPushEnabled: true,
    priceAlertsEnabled: true,
    perpsEnabled: true,
    announcementEnabled: true,
    dailyUpdateEnabled: true,
  };
}

export function buildMockNotificationSettingsV2(): INotificationSettingsV2 {
  return {
    schemaVersion: 2,
    pushEnabled: true,
    switches: Object.fromEntries(
      NOTIFICATION_SWITCH_IDS.map((id) => [id, true]),
    ),
    maxAccount: 20,
  };
}

export function applyMockLegacyNotificationSettingsUpdate({
  current,
  params,
}: {
  current: INotificationPushSettings;
  params: INotificationPushSettings;
}): INotificationPushSettings {
  // The v1 endpoint replaces the stored config with the posted object.
  return { ...params, maxAccount: current.maxAccount };
}
