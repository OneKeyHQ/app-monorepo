import { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';

import { getNotificationBadgeIcon } from './notificationBadgeIcon';

// Jest maps @onekeyhq/components to a stub; stand in for the icon table.
jest.mock('@onekeyhq/components', () => ({
  isIconName: (name: unknown) =>
    typeof name === 'string' &&
    [
      'ArrowBottomOutline',
      'ChartTrendingUpOutline',
      'SwitchHorOutline',
      'SpeakerPromoteOutline',
    ].includes(name),
}));

const { accountActivity, coinPriceAlert, system, all } =
  ENotificationPushTopicTypes;

describe('getNotificationBadgeIcon', () => {
  it('uses the icon the server sent', () => {
    expect(
      getNotificationBadgeIcon({
        topic: accountActivity,
        icon: 'ArrowBottomOutline',
      }),
    ).toEqual({
      icon: 'ArrowBottomOutline',
      source: 'server',
      fallbackReason: 'none',
    });
  });

  it('falls back to the topic icon for an icon this build does not have', () => {
    expect(
      getNotificationBadgeIcon({
        topic: accountActivity,
        icon: 'IconFromANewerServer',
      }),
    ).toEqual({
      icon: 'SwitchHorOutline',
      source: 'topic',
      fallbackReason: 'unknownIcon',
    });
  });

  it.each(['', '  ', null, 123, 'https://example.com/usdc.png'])(
    'falls back to the topic icon for malformed icon %p',
    (icon) => {
      expect(
        getNotificationBadgeIcon({ topic: accountActivity, icon }),
      ).toEqual({
        icon: 'SwitchHorOutline',
        source: 'topic',
        fallbackReason: 'invalidFormat',
      });
    },
  );

  it.each([
    [accountActivity, 'SwitchHorOutline'],
    [coinPriceAlert, 'ChartTrendingUpOutline'],
    [system, 'SpeakerPromoteOutline'],
  ])('uses the %s topic icon when the server sends none', (topic, icon) => {
    expect(getNotificationBadgeIcon({ topic })).toEqual({
      icon,
      source: 'topic',
      fallbackReason: 'missing',
    });
  });

  it.each([undefined, all, 'constructor'])(
    'leaves the default icon to the toast for unmapped topic %p',
    (topic) => {
      expect(
        getNotificationBadgeIcon({ topic, icon: 'IconFromANewerServer' }),
      ).toEqual({
        icon: undefined,
        source: 'default',
        fallbackReason: 'unknownIcon',
      });
    },
  );

  it('leaves the default icon to the toast without extras', () => {
    expect(getNotificationBadgeIcon(undefined)).toEqual({
      icon: undefined,
      source: 'default',
      fallbackReason: 'missing',
    });
  });
});
