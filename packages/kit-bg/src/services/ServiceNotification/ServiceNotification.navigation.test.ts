import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import notificationsUtils from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import ServiceNotification from './ServiceNotification';

jest.mock('@react-navigation/native', () => ({
  CommonActions: { reset: jest.fn() },
  StackActions: { push: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { page: { notificationItemClicked: jest.fn() } },
    notification: {
      common: {
        consoleLog: jest.fn(),
        notificationClicked: jest.fn(),
      },
      support: { supportReplyClicked: jest.fn() },
    },
  },
}));

describe('ServiceNotification legacy navigation intent', () => {
  const originalIsNative = platformEnv.isNative;
  const originalIsNativeBackgroundThread = platformEnv.isNativeBackgroundThread;

  afterEach(() => {
    platformEnv.isNative = originalIsNative;
    platformEnv.isNativeBackgroundThread = originalIsNativeBackgroundThread;
  });

  it('atomically consumes only the latest BG intent when the UI has not registered', async () => {
    platformEnv.isNative = true;
    platformEnv.isNativeBackgroundThread = true;
    const service = new ServiceNotification({ backgroundApi: {} });

    await notificationsUtils.navigateToNotificationDetail({
      notificationId: 'first',
      isFromNotificationClick: true,
      isRead: true,
      message: {
        extras: {
          params: {
            transactionHash: 'first-transaction',
            accountId: 'first-account',
            networkId: 'first-network',
          },
        },
      } as never,
      mode: undefined,
    });
    await notificationsUtils.navigateToNotificationDetail({
      notificationId: 'second',
      isFromNotificationClick: true,
      isRead: true,
      message: undefined,
      mode: undefined,
    });

    await expect(service.consumePendingLegacyNavigation()).resolves.toEqual({
      payload: {
        screen: ERootRoutes.Modal,
        params: {
          screen: EModalRoutes.NotificationsModal,
          params: {
            screen: EModalNotificationsRoutes.NotificationList,
            params: {},
          },
        },
      },
      navigationAction: 'push',
    });
    await expect(
      service.consumePendingLegacyNavigation(),
    ).resolves.toBeUndefined();
  });
});

describe('ServiceNotification click deduplication', () => {
  const previousIsInBackground = globalThis.$onekeyIsInBackground;

  beforeEach(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
    jest.restoreAllMocks();
  });

  it('ignores duplicate notification clicks within the short TTL window and allows re-tap after expiry', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(10_000);

    const service = new ServiceNotification({ backgroundApi: {} });
    const showAndFocusApp = jest.fn(async () => undefined);
    jest.spyOn(service, 'getNotificationProvider').mockResolvedValue({
      showAndFocusApp,
    } as never);
    const ackSpy = jest
      .spyOn(service, 'ackNotificationMessage')
      .mockResolvedValue(undefined as never);
    const removeSpy = jest
      .spyOn(service, 'removeNotification')
      .mockResolvedValue(undefined as never);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const navSpy = jest
      .spyOn(notificationsUtils, 'navigateToNotificationDetail')
      .mockResolvedValue(undefined as never);

    const clickParams = {
      notificationId: 'msg-dup-1',
      params: {
        notificationId: 'msg-dup-1',
        title: 'Received',
        description: '0.1 ETH',
      },
    };

    // First tap (e.g. coldStartByNotification or Expo listener)
    await service.handleColdStartByNotification(clickParams);
    // Immediate duplicate from second native channel (e.g. JPush queue replay)
    nowSpy.mockReturnValue(10_500);
    await service.onNotificationClicked({
      ...clickParams,
      eventSource: 'notificationClick',
    });

    expect(ackSpy).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledTimes(1);

    // After the 2000ms dedupe window expires, an intentional re-tap succeeds.
    nowSpy.mockReturnValue(12_500);
    await service.onNotificationClicked({
      ...clickParams,
      eventSource: 'notificationClick',
    });

    expect(ackSpy).toHaveBeenCalledTimes(2);
    expect(navSpy).toHaveBeenCalledTimes(2);
    expect(removeSpy).toHaveBeenCalledTimes(2);

    // Backward clock jump must not suppress a subsequent tap.
    nowSpy.mockReturnValue(11_000);
    await service.onNotificationClicked({
      ...clickParams,
      eventSource: 'notificationClick',
    });

    expect(ackSpy).toHaveBeenCalledTimes(3);
    expect(navSpy).toHaveBeenCalledTimes(3);
    expect(removeSpy).toHaveBeenCalledTimes(3);
  });

  it('handles Expo-only delivery once and deduplicates dual Expo + JPush delivery on the same tap', async () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(20_000);

    const service = new ServiceNotification({ backgroundApi: {} });
    jest.spyOn(service, 'getNotificationProvider').mockResolvedValue({
      showAndFocusApp: jest.fn(async () => undefined),
    } as never);
    const ackSpy = jest
      .spyOn(service, 'ackNotificationMessage')
      .mockResolvedValue(undefined as never);
    const removeSpy = jest
      .spyOn(service, 'removeNotification')
      .mockResolvedValue(undefined as never);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const navSpy = jest
      .spyOn(notificationsUtils, 'navigateToNotificationDetail')
      .mockResolvedValue(undefined as never);

    // 1. Expo-only local notification tap (e.g. iOS with entity.types = 0 where
    // Expo owns UNUserNotificationCenter.delegate without chaining JPush).
    await service.onNotificationClicked({
      notificationId: 'msg-expo-only',
      params: {
        notificationId: 'msg-expo-only',
        title: 'Received',
        description: '0.2 ETH',
      },
      eventSource: 'notificationClick',
    });
    expect(ackSpy).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledTimes(1);

    // 2. Dual delivery (Expo + JPush firing for the same notification tap).
    const dualClick = {
      notificationId: 'msg-dual-channel',
      params: {
        notificationId: 'msg-dual-channel',
        title: 'Sent',
        description: '1 ETH',
      },
      eventSource: 'notificationClick' as const,
    };
    await service.onNotificationClicked(dualClick);
    nowSpy.mockReturnValue(20_050);
    await service.onNotificationClicked(dualClick);

    expect(ackSpy).toHaveBeenCalledTimes(2);
    expect(navSpy).toHaveBeenCalledTimes(2);
    expect(removeSpy).toHaveBeenCalledTimes(2);
  });
});
