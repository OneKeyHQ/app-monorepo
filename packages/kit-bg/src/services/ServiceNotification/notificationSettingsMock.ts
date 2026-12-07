import {
  NOTIFICATION_CATEGORY_V2_KEYS,
  SPLIT_MARKETING_KEYS,
  getMarketingState,
  isAnyMarketingDelivered,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import type { INotificationPushSettings } from '@onekeyhq/shared/types/notification';

import type { INotificationsMockServerConfig } from '../../states/jotai/atoms/devSettings';

// Dev-only stand-in for /notification/v1/config/*, so the settings page can be
// checked against a server with or without split marketing before either ships.
// `split` follows the compatibility rules proposed for the server.
export function buildMockServerNotificationSettings(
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
    ...Object.fromEntries(
      NOTIFICATION_CATEGORY_V2_KEYS.map((key) => [key, true]),
    ),
  };
}

export function applyMockServerNotificationSettingsUpdate({
  mode,
  current,
  params,
}: {
  mode: INotificationsMockServerConfig;
  current: INotificationPushSettings;
  params: INotificationPushSettings;
}): INotificationPushSettings {
  // The real endpoint replaces the stored config with the posted object.
  const next: INotificationPushSettings = {
    ...params,
    maxAccount: current.maxAccount,
  };
  if (mode === 'legacy') {
    for (const key of NOTIFICATION_CATEGORY_V2_KEYS) {
      delete next[key];
    }
    return next;
  }
  const currentLegacy = !!current.dailyUpdateEnabled;
  const splitChanged = SPLIT_MARKETING_KEYS.some(
    (key) =>
      typeof params[key] === 'boolean' &&
      params[key] !== (current[key] ?? currentLegacy),
  );
  const dailyChanged =
    typeof params.dailyUpdateEnabled === 'boolean' &&
    params.dailyUpdateEnabled !== currentLegacy;
  for (const key of SPLIT_MARKETING_KEYS) {
    if (dailyChanged && !splitChanged) {
      // Older clients echo the split fields they were given and only flip
      // dailyUpdateEnabled: apply that flip to every split field.
      next[key] = params.dailyUpdateEnabled;
    } else {
      next[key] = params[key] ?? current[key] ?? currentLegacy;
    }
  }
  // No legacy switch covers service pushes, so older clients just echo it.
  next.serviceNotificationEnabled =
    params.serviceNotificationEnabled ??
    current.serviceNotificationEnabled ??
    true;
  next.dailyUpdateEnabled = isAnyMarketingDelivered(getMarketingState(next));
  return next;
}
