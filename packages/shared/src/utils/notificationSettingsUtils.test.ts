import {
  buildMarketingGroupUpdate,
  buildNextNotificationSettings,
  getMarketingGroups,
  hasNotificationToggleSettings,
  isSplitMarketingSupported,
} from './notificationSettingsUtils';

describe('notificationSettingsUtils', () => {
  it('treats a config with only account quota as empty', () => {
    expect(hasNotificationToggleSettings({ maxAccount: 20 })).toBe(false);
    expect(hasNotificationToggleSettings({ pushEnabled: false })).toBe(true);
  });

  it('fills category defaults when the first write lands on an empty config', () => {
    expect(
      buildNextNotificationSettings({ maxAccount: 20 }, { pushEnabled: true }),
    ).toEqual({
      maxAccount: 20,
      pushEnabled: true,
      accountActivityPushEnabled: true,
      priceAlertsEnabled: true,
      perpsEnabled: true,
      announcementEnabled: true,
      dailyUpdateEnabled: true,
    });
  });

  it('keeps unknown server fields when merging a change', () => {
    expect(
      buildNextNotificationSettings(
        { pushEnabled: true, perpsEnabled: true, maxAccount: 20 },
        { perpsEnabled: false },
      ),
    ).toEqual({ pushEnabled: true, perpsEnabled: false, maxAccount: 20 });
  });

  it('detects split marketing only when the server returns both groups', () => {
    expect(isSplitMarketingSupported({ dailyUpdateEnabled: true })).toBe(false);
    expect(isSplitMarketingSupported({ marketUpdatesEnabled: true })).toBe(
      false,
    );
    expect(
      isSplitMarketingSupported({
        marketUpdatesEnabled: false,
        campaignsEnabled: true,
      }),
    ).toBe(true);
  });

  it('falls back to the legacy switch for missing groups', () => {
    expect(getMarketingGroups({ dailyUpdateEnabled: false })).toEqual({
      marketUpdates: false,
      campaigns: false,
    });
  });

  it('keeps dailyUpdateEnabled equal to any group on', () => {
    const settings = {
      dailyUpdateEnabled: true,
      marketUpdatesEnabled: true,
      campaignsEnabled: false,
    };
    expect(
      buildMarketingGroupUpdate(settings, { marketUpdates: false }),
    ).toEqual({
      marketUpdatesEnabled: false,
      campaignsEnabled: false,
      dailyUpdateEnabled: false,
    });
    expect(buildMarketingGroupUpdate(settings, { campaigns: true })).toEqual({
      marketUpdatesEnabled: true,
      campaignsEnabled: true,
      dailyUpdateEnabled: true,
    });
  });
});
