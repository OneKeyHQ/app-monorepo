import {
  DEFAULT_ACTION_IDENTIFIER,
  addNotificationResponseReceivedListener,
  cancelScheduledNotificationAsync,
  dismissNotificationAsync,
} from 'expo-notifications';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { INotificationClickParams } from '@onekeyhq/shared/types/notification';
import { EPushProviderEventNames } from '@onekeyhq/shared/types/notification';

import NotificationProvider from './NotificationProvider.native';

const mockPushProviderJPushCtor = jest.fn();
const mockNotificationConsoleLog = jest.fn<void, unknown[]>();

jest.mock('expo-modules-core', () => ({
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
}));

jest.mock('expo-notifications', () => ({
  AndroidNotificationPriority: { DEFAULT: 'default' },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  addNotificationResponseReceivedListener: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  dismissNotificationAsync: jest.fn(async () => undefined),
  getPermissionsAsync: jest.fn(),
  getPresentedNotificationsAsync: jest.fn(async () => []),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => ''),
  setNotificationHandler: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/expo-notifications', () => ({
  setBadgeCountAsync: jest.fn(async () => undefined),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  __esModule: true,
  default: {
    openSettings: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    notification: {
      common: {
        consoleLog: (...args: unknown[]) => mockNotificationConsoleLog(...args),
        removeNotification: jest.fn(),
      },
    },
  },
}));

jest.mock('../PushProvider/PushProviderJPush', () => ({
  PushProviderJPush: jest.fn().mockImplementation((...args: unknown[]) => {
    mockPushProviderJPushCtor(...args);
    return { setBadge: jest.fn() };
  }),
}));

jest.mock('../PushProvider/PushProviderWebSocket', () => ({
  PushProviderWebSocket: jest.fn().mockImplementation(() => ({
    ackMessage: jest.fn(),
    ping: jest.fn(),
  })),
}));

describe('NotificationProvider.native Expo local-tap delivery', () => {
  const originalIsNativeIOS = platformEnv.isNativeIOS;
  const originalIsNativeIOSMacCatalyst = platformEnv.isNativeIOSMacCatalyst;

  const mockResponseListener =
    addNotificationResponseReceivedListener as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeIOSMacCatalyst = false;
  });

  afterAll(() => {
    platformEnv.isNativeIOS = originalIsNativeIOS;
    platformEnv.isNativeIOSMacCatalyst = originalIsNativeIOSMacCatalyst;
  });

  const buildLocalTapEvent = () => ({
    actionIdentifier: DEFAULT_ACTION_IDENTIFIER,
    notification: {
      request: {
        identifier: 'req-1',
        content: {
          data: {
            messageID: 'msg-local-1',
            title: 'Sent',
            content: '1 ETH',
            extras: { msgId: 'msg-local-1' },
          },
        },
      },
    },
  });

  it('delivers Expo-only local notification taps on iOS even when JPush is enabled', async () => {
    platformEnv.isNativeIOS = true;
    const provider = new NotificationProvider({
      options: { instanceId: 'inst-1', disabledJPush: false },
      backgroundApi: {} as never,
    });
    const clickedSpy = jest.fn<void, [INotificationClickParams]>();
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_clicked,
      clickedSpy,
    );

    const listener = mockResponseListener.mock.calls[0][0] as (
      event: unknown,
    ) => Promise<void>;
    await listener(buildLocalTapEvent());

    expect(mockPushProviderJPushCtor).toHaveBeenCalledTimes(1);
    expect(clickedSpy).toHaveBeenCalledTimes(1);
    expect(clickedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 'msg-local-1',
        eventSource: 'notificationClick',
      }),
    );
    expect(mockNotificationConsoleLog).toHaveBeenCalledWith(
      'native addNotificationResponseReceivedListener',
      DEFAULT_ACTION_IDENTIFIER,
    );
    expect(cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    expect(dismissNotificationAsync).not.toHaveBeenCalled();
  });

  it('keeps Expo response emission on iOS when JPush is disabled or on Mac Catalyst', async () => {
    platformEnv.isNativeIOS = true;
    platformEnv.isNativeIOSMacCatalyst = true;
    const provider = new NotificationProvider({
      options: { instanceId: 'inst-2', disabledJPush: false },
      backgroundApi: {} as never,
    });
    const clickedSpy = jest.fn<void, [INotificationClickParams]>();
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_clicked,
      clickedSpy,
    );

    const listener = mockResponseListener.mock.calls[0][0] as (
      event: unknown,
    ) => Promise<void>;
    await listener(buildLocalTapEvent());

    expect(mockPushProviderJPushCtor).not.toHaveBeenCalled();
    expect(clickedSpy).toHaveBeenCalledTimes(1);
    expect(clickedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 'msg-local-1',
        eventSource: 'notificationClick',
      }),
    );
  });

  it('keeps Expo response emission on Android when JPush is enabled', async () => {
    platformEnv.isNativeIOS = false;
    const provider = new NotificationProvider({
      options: { instanceId: 'inst-3', disabledJPush: false },
      backgroundApi: {} as never,
    });
    const clickedSpy = jest.fn<void, [INotificationClickParams]>();
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_clicked,
      clickedSpy,
    );

    const listener = mockResponseListener.mock.calls[0][0] as (
      event: unknown,
    ) => Promise<void>;
    await listener(buildLocalTapEvent());

    expect(mockPushProviderJPushCtor).toHaveBeenCalledTimes(1);
    expect(clickedSpy).toHaveBeenCalledTimes(1);
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'msg-local-1',
    );
    expect(dismissNotificationAsync).toHaveBeenCalledWith('msg-local-1');
  });
});
