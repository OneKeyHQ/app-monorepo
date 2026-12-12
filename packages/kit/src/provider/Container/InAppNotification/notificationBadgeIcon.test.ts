import { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';

import { getNotificationBadgeIcon } from './notificationBadgeIcon';

// Jest maps @onekeyhq/components to a stub; stand in for the icon table.
jest.mock('@onekeyhq/components', () => ({
  isIconName: (name: unknown) =>
    typeof name === 'string' &&
    [
      'ArrowBottomOutline',
      'SwitchHorOutline',
      'SpeakerPromoteOutline',
    ].includes(name),
}));

const accountActivity =
  ENotificationPushTopicTypes.accountActivity as ENotificationPushTopicTypes.accountActivity;

describe('getNotificationBadgeIcon', () => {
  it('uses the icon the server sent', () => {
    expect(
      getNotificationBadgeIcon({
        topic: accountActivity,
        icon: 'ArrowBottomOutline',
      }),
    ).toBe('ArrowBottomOutline');
  });

  it('falls back to the topic icon for an icon this build does not have', () => {
    expect(
      getNotificationBadgeIcon({
        topic: accountActivity,
        icon: 'IconFromANewerServer',
      }),
    ).toBe('SwitchHorOutline');
  });

  it('ignores an image URL in place of an icon name', () => {
    expect(
      getNotificationBadgeIcon({
        topic: accountActivity,
        icon: 'https://example.com/usdc.png',
      }),
    ).toBe('SwitchHorOutline');
  });

  it('uses the topic icon when the server sends none', () => {
    expect(getNotificationBadgeIcon({ topic: accountActivity })).toBe(
      'SwitchHorOutline',
    );
    expect(
      getNotificationBadgeIcon({
        topic:
          ENotificationPushTopicTypes.system as unknown as ENotificationPushTopicTypes.accountActivity,
      }),
    ).toBe('SpeakerPromoteOutline');
  });

  it('leaves the default icon to the toast without extras', () => {
    expect(getNotificationBadgeIcon(undefined)).toBeUndefined();
  });
});
