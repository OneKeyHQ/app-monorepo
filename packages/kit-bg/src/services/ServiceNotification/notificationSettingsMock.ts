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
  return { ...legacy, marketUpdatesEnabled: true, campaignsEnabled: true };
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
    delete next.marketUpdatesEnabled;
    delete next.campaignsEnabled;
    return next;
  }
  const currentMarketUpdates = current.marketUpdatesEnabled ?? true;
  const currentCampaigns = current.campaignsEnabled ?? true;
  const marketUpdates = params.marketUpdatesEnabled ?? currentMarketUpdates;
  const campaigns = params.campaignsEnabled ?? currentCampaigns;
  const splitChanged =
    marketUpdates !== currentMarketUpdates || campaigns !== currentCampaigns;
  const dailyChanged =
    typeof params.dailyUpdateEnabled === 'boolean' &&
    params.dailyUpdateEnabled !== !!current.dailyUpdateEnabled;
  if (dailyChanged && !splitChanged) {
    // Older clients echo the split fields they were given and only flip
    // dailyUpdateEnabled: apply that flip to both groups.
    next.marketUpdatesEnabled = params.dailyUpdateEnabled;
    next.campaignsEnabled = params.dailyUpdateEnabled;
  } else {
    next.marketUpdatesEnabled = marketUpdates;
    next.campaignsEnabled = campaigns;
  }
  next.dailyUpdateEnabled = !!(
    next.marketUpdatesEnabled || next.campaignsEnabled
  );
  return next;
}
