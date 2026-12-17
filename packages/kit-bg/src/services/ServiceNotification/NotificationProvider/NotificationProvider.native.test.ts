import {
  DEFAULT_ACTION_IDENTIFIER,
  addNotificationResponseReceivedListener,
  cancelScheduledNotificationAsync,
  dismissNotificationAsync,
  scheduleNotificationAsync,
} from 'expo-notifications';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { INotificationClickParams } from '@onekeyhq/shared/types/notification';
import {
  ENotificationPushTopicTypes,
  EPushProviderEventNames,
} from '@onekeyhq/shared/types/notification';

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
        notificationCleanupFailed: jest.fn(),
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

  afterEach(() => jest.restoreAllMocks());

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
        nativeSource: 'expo',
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
        nativeSource: 'expo',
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
    expect(clickedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 'msg-local-1',
        eventSource: 'notificationClick',
        nativeSource: 'expo',
      }),
    );
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'msg-local-1',
    );
    expect(dismissNotificationAsync).toHaveBeenCalledWith('msg-local-1');
  });

  it.each([
    [true, false, ['cancelScheduled']],
    [false, true, ['dismissPresented']],
    [true, true, ['cancelScheduled', 'dismissPresented']],
  ] as const)(
    'attempts both cleanup operations when cancel fails (%s) or dismiss fails (%s)',
    async (cancelFails, dismissFails, stages) => {
      const logCleanupFailure = jest.spyOn(
        defaultLogger.notification.common,
        'notificationCleanupFailed',
      );
      const logRemoval = jest.spyOn(
        defaultLogger.notification.common,
        'removeNotification',
      );
      const provider = new NotificationProvider({
        options: { instanceId: 'inst-4', disabledJPush: true },
        backgroundApi: {} as never,
      });
      const error = new Error('synthetic private cleanup failure');
      if (cancelFails) {
        jest
          .mocked(cancelScheduledNotificationAsync)
          .mockRejectedValueOnce(error);
      }
      if (dismissFails) {
        jest.mocked(dismissNotificationAsync).mockRejectedValueOnce(error);
      }
      await expect(
        provider.removeNotification({ notificationId: 'synthetic-id' }),
      ).resolves.toBeUndefined();
      expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(
        'synthetic-id',
      );
      expect(dismissNotificationAsync).toHaveBeenCalledWith('synthetic-id');
      expect(logCleanupFailure.mock.calls).toEqual(
        stages.map((stage) => [stage]),
      );
      expect(logRemoval).not.toHaveBeenCalled();
    },
  );

  it('schedules the original display content without logging it', async () => {
    const provider = new NotificationProvider({
      options: { instanceId: 'inst-5', disabledJPush: true },
      backgroundApi: {} as never,
    });
    const message = {
      title: 'synthetic-title',
      content: 'synthetic-body',
      extras: {
        msgId: 'synthetic-id',
        topic: ENotificationPushTopicTypes.accountActivity as const,
        params: {
          msgId: 'synthetic-id',
          accountAddress: 'synthetic-address',
          accountId: 'synthetic-account',
          networkId: 'synthetic-network',
          transactionHash: 'synthetic-hash',
        },
        payload: 'https://example.invalid/?token=synthetic-token',
      },
    };
    const consoleLog = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await provider.showNotification({
        notificationId: message.extras.msgId,
        title: message.title,
        description: message.content,
        remotePushMessageInfo: message,
      });
      expect(scheduleNotificationAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          identifier: message.extras.msgId,
          content: {
            title: message.title,
            body: message.content,
            sound: true,
            data: {
              messageID: message.extras.msgId,
              title: message.title,
              content: message.content,
              extras: message.extras,
            },
          },
        }),
      );
      expect(mockNotificationConsoleLog.mock.calls).toEqual([
        ['native scheduleNotificationAsync'],
      ]);
      expect(consoleLog).not.toHaveBeenCalled();
    } finally {
      consoleLog.mockRestore();
    }
  });
});
