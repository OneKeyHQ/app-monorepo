import { omit, pick } from 'lodash';

import { buildNextNotificationSettings } from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import type {
  INotificationPushSettings,
  INotificationPushSettingsUpdateBody,
} from '@onekeyhq/shared/types/notification';

import type { INotificationsMockServerConfig } from '../../states/jotai/atoms/devSettings';

const LEGACY_FIELDS = [
  'pushEnabled',
  'accountActivityPushEnabled',
  'priceAlertsEnabled',
  'perpsEnabled',
  'announcementEnabled',
  'dailyUpdateEnabled',
] as const;

// Dev-only stand-ins for /notification/v1/config/*, so the settings page can
// be checked against a server with and without the split category switches.
export function buildMockNotificationSettings(
  mode: INotificationsMockServerConfig,
): INotificationPushSettings {
  const legacy: INotificationPushSettings = {
    maxAccount: 20,
    pushEnabled: true,
    accountActivityPushEnabled: true,
    priceAlertsEnabled: true,
    perpsEnabled: true,
    announcementEnabled: true,
    dailyUpdateEnabled: true,
  };
  if (mode === 'legacy') {
    return legacy;
  }
  return {
    ...legacy,
    switchesVersion: 2,
    referralEnabled: true,
    serviceNotificationEnabled: true,
    marketUpdatesEnabled: true,
    campaignsEnabled: true,
  };
}

export function applyMockNotificationSettingsUpdate({
  mode,
  current,
  body,
}: {
  mode: INotificationsMockServerConfig;
  current: INotificationPushSettings;
  body: INotificationPushSettingsUpdateBody;
}): INotificationPushSettings {
  if (mode === 'legacy') {
    // The current server replaces the stored config with the posted object.
    return { ...omit(body, 'partialUpdate'), maxAccount: current.maxAccount };
  }
  if (!body.partialUpdate) {
    // Older clients: the split switches are ignored. The server's mapping of
    // the old fields onto them is left out; this client never relies on it.
    return { ...current, ...pick(body, LEGACY_FIELDS) };
  }
  const next = buildNextNotificationSettings(
    current,
    omit(body, 'partialUpdate', 'dailyUpdateEnabled'),
  );
  return {
    ...next,
    dailyUpdateEnabled: !!(next.marketUpdatesEnabled || next.campaignsEnabled),
  };
}
