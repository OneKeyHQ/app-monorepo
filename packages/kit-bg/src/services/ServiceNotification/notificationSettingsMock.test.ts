import {
  applyMockServerNotificationSettingsUpdate,
  buildMockServerNotificationSettings,
} from './notificationSettingsMock';

const splitKeys = [
  'marketUpdatesEnabled',
  'marketUpdatesPerpsEnabled',
  'marketUpdatesTradeEnabled',
  'marketUpdatesDefiEnabled',
  'marketUpdatesMarketEnabled',
  'campaignsEnabled',
] as const;

describe('notificationSettingsMock', () => {
  const split = buildMockServerNotificationSettings('split');

  it('maps an older client flipping dailyUpdateEnabled to every split field', () => {
    // Older clients echo the split fields they received unchanged.
    const off = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: { ...split, dailyUpdateEnabled: false },
    });
    expect(off.dailyUpdateEnabled).toBe(false);
    splitKeys.forEach((key) => expect(off[key]).toBe(false));

    const on = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: off,
      params: { ...off, dailyUpdateEnabled: true },
    });
    splitKeys.forEach((key) => expect(on[key]).toBe(true));
  });

  it('keeps the split fields a new client sends', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: {
        ...split,
        marketUpdatesPerpsEnabled: false,
        campaignsEnabled: false,
        dailyUpdateEnabled: true,
      },
    });
    expect(next).toMatchObject({
      marketUpdatesEnabled: true,
      marketUpdatesPerpsEnabled: false,
      marketUpdatesTradeEnabled: true,
      campaignsEnabled: false,
      dailyUpdateEnabled: true,
    });
  });

  it('applies dailyUpdateEnabled from a client that never saw the split', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: split,
      params: { pushEnabled: true, dailyUpdateEnabled: false },
    });
    splitKeys.forEach((key) => expect(next[key]).toBe(false));
  });

  it('keeps the service switch out of the legacy mapping', () => {
    const next = applyMockServerNotificationSettingsUpdate({
      mode: 'split',
      current: { ...split, serviceNotificationEnabled: false },
      params: { pushEnabled: true, dailyUpdateEnabled: false },
    });
    expect(next.serviceNotificationEnabled).toBe(false);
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
