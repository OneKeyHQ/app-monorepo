import {
  buildNextNotificationSettings,
  hasNotificationToggleSettings,
} from './notificationSettingsUtils';

describe('notificationSettingsUtils', () => {
  it('treats a config with only the account quota as empty', () => {
    expect(hasNotificationToggleSettings({ maxAccount: 20 })).toBe(false);
    expect(hasNotificationToggleSettings({ pushEnabled: false })).toBe(true);
    expect(hasNotificationToggleSettings({ campaignsEnabled: false })).toBe(
      true,
    );
  });

  it('shows the server defaults for an unregistered client', () => {
    expect(buildNextNotificationSettings({ maxAccount: 20 }, {})).toEqual({
      maxAccount: 20,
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
    });
  });

  it('keeps a registered config as it is', () => {
    expect(
      buildNextNotificationSettings(
        { pushEnabled: true, campaignsEnabled: false },
        { referralEnabled: false },
      ),
    ).toEqual({
      pushEnabled: true,
      campaignsEnabled: false,
      referralEnabled: false,
    });
  });
});
