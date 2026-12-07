import {
  buildMarketingUpdate,
  buildNextNotificationSettings,
  getMarketingState,
  hasNotificationToggleSettings,
  isNotificationCategoryV2Supported,
} from './notificationSettingsUtils';

const allSplitOn = {
  marketUpdatesEnabled: true,
  marketUpdatesPerpsEnabled: true,
  marketUpdatesTradeEnabled: true,
  marketUpdatesDefiEnabled: true,
  marketUpdatesMarketEnabled: true,
  campaignsEnabled: true,
  serviceNotificationEnabled: true,
};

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

  it('detects the new categories only when every new field is returned', () => {
    expect(
      isNotificationCategoryV2Supported({ dailyUpdateEnabled: true }),
    ).toBe(false);
    expect(
      isNotificationCategoryV2Supported({
        marketUpdatesEnabled: true,
        campaignsEnabled: true,
      }),
    ).toBe(false);
    expect(isNotificationCategoryV2Supported(allSplitOn)).toBe(true);
  });

  it('falls back to the legacy switch for missing split fields', () => {
    const state = getMarketingState({ dailyUpdateEnabled: false });
    expect(state.marketUpdates).toBe(false);
    expect(state.campaigns).toBe(false);
    expect(Object.values(state.topics)).toEqual([false, false, false, false]);
  });

  it('keeps dailyUpdateEnabled true while any marketing still reaches the user', () => {
    const settings = { ...allSplitOn, dailyUpdateEnabled: true };
    expect(
      buildMarketingUpdate(settings, { campaignsEnabled: false })
        .dailyUpdateEnabled,
    ).toBe(true);
    const marketOff = buildMarketingUpdate(
      { ...settings, campaignsEnabled: false },
      { marketUpdatesEnabled: false },
    );
    // Topic states survive the parent switch being off.
    expect(marketOff).toMatchObject({
      marketUpdatesEnabled: false,
      marketUpdatesPerpsEnabled: true,
      dailyUpdateEnabled: false,
    });
  });

  it('counts market updates as off when every topic is off', () => {
    const next = buildMarketingUpdate(
      {
        ...allSplitOn,
        campaignsEnabled: false,
        marketUpdatesTradeEnabled: false,
        marketUpdatesDefiEnabled: false,
        marketUpdatesMarketEnabled: false,
      },
      { marketUpdatesPerpsEnabled: false },
    );
    expect(next.dailyUpdateEnabled).toBe(false);
  });
});
