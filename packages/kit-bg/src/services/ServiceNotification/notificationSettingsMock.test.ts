import {
  applyMockNotificationSettingsUpdate,
  buildMockNotificationSettings,
} from './notificationSettingsMock';

// Matches what the test server returned for the same calls (2026-12-15).
describe('notification settings mock (switchesVersion 2)', () => {
  it('starts an empty config with every category on', () => {
    expect(
      applyMockNotificationSettingsUpdate({
        mode: 'v2',
        current: { switchesVersion: 2, maxAccount: 20 },
        body: { partialUpdate: true, pushEnabled: true },
      }),
    ).toMatchObject({
      pushEnabled: true,
      accountActivityPushEnabled: true,
      referralEnabled: true,
      serviceNotificationEnabled: true,
      marketUpdatesEnabled: true,
      campaignsEnabled: true,
      dailyUpdateEnabled: true,
    });
  });

  it('changes only the sent switch and derives dailyUpdateEnabled', () => {
    const current = buildMockNotificationSettings('v2');
    const next = applyMockNotificationSettingsUpdate({
      mode: 'v2',
      current,
      body: { partialUpdate: true, campaignsEnabled: false },
    });
    expect(next).toEqual({ ...current, campaignsEnabled: false });

    expect(
      applyMockNotificationSettingsUpdate({
        mode: 'v2',
        current: next,
        body: {
          partialUpdate: true,
          marketUpdatesEnabled: false,
          dailyUpdateEnabled: true,
        },
      }).dailyUpdateEnabled,
    ).toBe(false);
  });

  it('ignores the split switches without partialUpdate', () => {
    const current = buildMockNotificationSettings('v2');
    expect(
      applyMockNotificationSettingsUpdate({
        mode: 'v2',
        current,
        body: { pushEnabled: false, campaignsEnabled: false },
      }),
    ).toEqual({ ...current, pushEnabled: false });
  });
});
