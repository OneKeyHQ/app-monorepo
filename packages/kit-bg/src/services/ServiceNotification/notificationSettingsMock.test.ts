import {
  applyMockServerNotificationSettingsUpdate,
  buildMockServerNotificationSettings,
} from './notificationSettingsMock';

describe('notificationSettingsMock', () => {
  const split = buildMockServerNotificationSettings('split');

  it('maps an older client flipping dailyUpdateEnabled to both groups', () => {
    // Older clients echo the split fields they received unchanged.
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: { ...split, dailyUpdateEnabled: false },
    });
    expect(next).toMatchObject({
      dailyUpdateEnabled: false,
      marketUpdatesEnabled: false,
      campaignsEnabled: false,
    });
    const reopened = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: next,
      params: { ...next, dailyUpdateEnabled: true },
    });
    expect(reopened).toMatchObject({
      marketUpdatesEnabled: true,
      campaignsEnabled: true,
    });
  });

  it('derives dailyUpdateEnabled from the groups a new client sends', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: {
        ...split,
        marketUpdatesEnabled: false,
        campaignsEnabled: true,
        dailyUpdateEnabled: true,
      },
    });
    expect(next).toMatchObject({
      dailyUpdateEnabled: true,
      marketUpdatesEnabled: false,
      campaignsEnabled: true,
    });
  });

  it('applies dailyUpdateEnabled from a client that never saw the groups', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: { pushEnabled: true, dailyUpdateEnabled: false },
    });
    expect(next).toMatchObject({
      marketUpdatesEnabled: false,
      campaignsEnabled: false,
      dailyUpdateEnabled: false,
    });
  });

  it('drops split fields on the legacy mock', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'legacy',
      current: buildMockServerNotificationSettings('legacy'),
      params: { pushEnabled: true, marketUpdatesEnabled: false },
    });
    expect(next).not.toHaveProperty('marketUpdatesEnabled');
  });
});
