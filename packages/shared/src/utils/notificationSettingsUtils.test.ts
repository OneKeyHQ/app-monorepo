import {
  buildNextNotificationSettings,
  hasNotificationToggleSettings,
  isNotificationCategorySettings,
} from './notificationSettingsUtils';

describe('notificationSettingsUtils', () => {
  it('treats a config with only account quota and version as empty', () => {
    expect(hasNotificationToggleSettings({ maxAccount: 20 })).toBe(false);
    expect(
      hasNotificationToggleSettings({ maxAccount: 20, switchesVersion: 2 }),
    ).toBe(false);
    expect(hasNotificationToggleSettings({ pushEnabled: false })).toBe(true);
    expect(hasNotificationToggleSettings({ campaignsEnabled: false })).toBe(
      true,
    );
  });

  it('detects the split category switches by switchesVersion', () => {
    expect(isNotificationCategorySettings(undefined)).toBe(false);
    expect(isNotificationCategorySettings({ pushEnabled: true })).toBe(false);
    expect(isNotificationCategorySettings({ switchesVersion: 1 })).toBe(false);
    expect(isNotificationCategorySettings({ switchesVersion: 2 })).toBe(true);
    expect(isNotificationCategorySettings({ switchesVersion: 3 })).toBe(true);
  });

  it('fills the current server defaults when the first write lands on an empty config', () => {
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

  it('includes the split switches in the defaults of a switchesVersion 2 server', () => {
    expect(
      buildNextNotificationSettings({ maxAccount: 20, switchesVersion: 2 }, {}),
    ).toMatchObject({
      pushEnabled: false,
      accountActivityPushEnabled: true,
      referralEnabled: true,
      serviceNotificationEnabled: true,
      marketUpdatesEnabled: true,
      campaignsEnabled: true,
    });
  });

  it('keeps a registered config as it is', () => {
    expect(
      buildNextNotificationSettings(
        { switchesVersion: 2, pushEnabled: true, campaignsEnabled: false },
        { referralEnabled: false },
      ),
    ).toEqual({
      switchesVersion: 2,
      pushEnabled: true,
      campaignsEnabled: false,
      referralEnabled: false,
    });
  });
});
