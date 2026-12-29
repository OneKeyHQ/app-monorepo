import {
  type ParamListBase,
  createNavigationContainerRef,
} from '@react-navigation/native';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import notificationsUtils, {
  registerNotificationPageNavigationProcessor,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  ENotificationPushMessageAckAction,
  ENotificationPushMessageMode,
  ENotificationPushTopicTypes,
  type INotificationClickParams,
} from '@onekeyhq/shared/types/notification';

import ServiceNotification from './ServiceNotification';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<typeof import('@react-navigation/native')>(
    '@react-navigation/native',
  ),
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
      isNativeBackgroundNavigation: true,
    });
    await expect(
      service.consumePendingLegacyNavigation(),
    ).resolves.toBeUndefined();
  });
});

describe('iOS notification click delivery', () => {
  const previousIsInBackground = globalThis.$onekeyIsInBackground;
  let onSpy: jest.SpiedFunction<typeof appEventBus.on>;

  beforeEach(() => {
    jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    globalThis.$onekeyIsInBackground = true;
    onSpy = jest.spyOn(appEventBus, 'on');
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.clearAllMocks();
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
    for (const [eventName, listener] of onSpy.mock.calls) {
      appEventBus.off(eventName, listener);
    }
    jest.restoreAllMocks();
  });

  const fixtureNotificationId = 'tap-fixture';
  const click: INotificationClickParams = {
    notificationId: fixtureNotificationId,
    params: {
      title: 'Synthetic title',
      description: 'Synthetic body',
      remotePushMessageInfo: {
        title: 'Synthetic title',
        content: 'Synthetic body',
        extras: {
          msgId: fixtureNotificationId,
          topic: ENotificationPushTopicTypes.accountActivity,
          params: {
            msgId: fixtureNotificationId,
            accountAddress: '',
            accountId: '',
            networkId: '',
            transactionHash: '',
          },
          mode: ENotificationPushMessageMode.dialog,
          payload: JSON.stringify({ title: 'Fixture dialog' }),
        },
      },
    },
  };

  function initService() {
    const service = new ServiceNotification({ backgroundApi: {} });
    const showAndFocusApp = jest.fn(async () => undefined);
    jest.spyOn(service, 'getNotificationProvider').mockResolvedValue({
      showAndFocusApp,
    } as never);
    const ack = jest
      .spyOn(service, 'ackNotificationMessage')
      .mockResolvedValue(undefined);
    const remove = jest
      .spyOn(service, 'removeNotification')
      .mockResolvedValue(undefined);
    return { service, showAndFocusApp, ack, remove };
  }

  it.each([
    ['expo', 'launch', 'jpush', 900, false],
    ['jpush', 'expo', 'launch', 2600, false],
    ['launch', 'jpush', 'expo', 2600, false],
    ['expo', 'jpush', 'launch', 2600, true],
    ['jpush', 'launch', 'expo', 5100, true],
    ['launch', 'jpush', 'expo', 5100, true],
  ] as const)(
    'delivers one dialog for %s → %s → %s with a %ims replay and initial empty pull %s',
    async (first, second, third, delay, startsWithEmptyPull) => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
      const { service, showAndFocusApp, ack, remove } = initService();
      const tap = (source: typeof first) =>
        source === 'launch'
          ? service.handleColdStartByNotification(click)
          : service.onNotificationClicked({ ...click, nativeSource: source });
      const dialog = jest.fn();
      const navigation = createNavigationContainerRef<ParamListBase>();
      jest.spyOn(navigation, 'isReady').mockReturnValue(true);
      jest.spyOn(navigation, 'getState').mockReturnValue({
        key: 'fixture-stack',
        index: 0,
        routeNames: [ERootRoutes.Main],
        routes: [{ key: 'fixture-main', name: ERootRoutes.Main }],
        stale: false,
        type: 'stack',
      });
      jest.replaceProperty(appGlobals, '$navigationRef', {
        current: navigation,
      });

      // The initial wake has no UI listener. The UI pulls the serialized
      // intent once it is mounted and dispatches using the existing router.
      if (startsWithEmptyPull) {
        await expect(
          service.getPendingNotificationClick(),
        ).resolves.toBeUndefined();
      }
      await tap(first);
      expect(ack).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      const pending = structuredClone(
        await service.getPendingNotificationClick(),
      );
      if (!pending) {
        throw new OneKeyLocalError('Expected a pending click');
      }
      const unregister = registerNotificationPageNavigationProcessor(
        jest.fn(),
        undefined,
        { [EAppEventBusNames.ShowNotificationViewDialog]: dialog },
      );
      try {
        const { notificationId, message, deliveryId } = pending;
        const deliver = () =>
          notificationsUtils.navigateToNotificationDetail({
            notificationId,
            message,
            isFromNotificationClick: true,
            isForegroundDelivery: true,
            mode: message?.extras?.mode,
            payload: message?.extras?.payload,
          });
        const failure = new OneKeyLocalError('Synthetic dialog failure');
        dialog.mockImplementationOnce(() => {
          throw failure;
        });
        await expect(deliver()).rejects.toBe(failure);
        expect(ack).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(service.isColdStartByNotificationDone).toBe(false);
        await expect(service.getPendingNotificationClick()).resolves.toEqual(
          pending,
        );
        dialog.mockClear();

        const handled = await deliver();
        expect(handled).toBe(true);
        await service.confirmNotificationClick({ deliveryId, handled });
        await service.confirmNotificationClick({ deliveryId, handled: true });
        now.mockReturnValue(10_000 + delay);
        await tap(second);
        await tap(third);
        expect(dialog).toHaveBeenCalledTimes(1);
        expect(showAndFocusApp).toHaveBeenCalledTimes(1);
        expect(ack.mock.calls.map(([params]) => params.action)).toEqual([
          ENotificationPushMessageAckAction.clicked,
          ENotificationPushMessageAckAction.readed,
        ]);
        expect(remove).toHaveBeenCalledTimes(1);
        expect(service.isColdStartByNotificationDone).toBe(true);
        await expect(
          service.getPendingNotificationClick(),
        ).resolves.toBeUndefined();

        now.mockReturnValue(10_000 + delay + 5000);
        await tap('expo');
        const repeated = await service.getPendingNotificationClick();
        expect(repeated).toMatchObject({
          notificationId,
          deliveryId: expect.not.stringMatching(deliveryId),
        });
        if (!repeated) {
          throw new OneKeyLocalError('Expected a separate tap');
        }
        const repeatedHandled =
          await notificationsUtils.navigateToNotificationDetail({
            notificationId: repeated.notificationId,
            message: repeated.message,
            isFromNotificationClick: true,
            isForegroundDelivery: true,
            mode: repeated.message?.extras?.mode,
            payload: repeated.message?.extras?.payload,
          });
        await service.confirmNotificationClick({
          deliveryId: repeated.deliveryId,
          handled: repeatedHandled,
        });
        expect(dialog).toHaveBeenCalledTimes(2);
        expect(ack).toHaveBeenCalledTimes(4);
        expect(remove).toHaveBeenCalledTimes(2);
      } finally {
        unregister();
      }
    },
  );

  it('leaves the read receipt to the UI for deferred DApp referrals', async () => {
    const { service, ack, remove } = initService();
    const referral = structuredClone(click);
    const extras = referral.params?.remotePushMessageInfo?.extras;
    if (!extras) throw new OneKeyLocalError('Expected push extras');
    extras.mode = ENotificationPushMessageMode.openInDapp;
    extras.payload = 'https://onekey.so/r/R7EKUT';
    await service.handleColdStartByNotification(referral);
    const pending = await service.getPendingNotificationClick();
    if (!pending) throw new OneKeyLocalError('Expected a pending click');
    await service.confirmNotificationClick({
      deliveryId: pending.deliveryId,
      handled: true,
    });
    expect(ack.mock.calls.map(([params]) => params.action)).toEqual([
      ENotificationPushMessageAckAction.clicked,
    ]);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('cleans up a force-update-blocked click once without marking it read', async () => {
    const { service, showAndFocusApp, ack, remove } = initService();
    await service.handleColdStartByNotification(click);
    const pending = await service.getPendingNotificationClick();
    if (!pending) throw new OneKeyLocalError('Expected a pending click');
    const confirmation = {
      deliveryId: pending.deliveryId,
      handled: false,
      blockedByForceUpdate: true,
    };
    await service.confirmNotificationClick(confirmation);
    await service.confirmNotificationClick(confirmation);
    expect(showAndFocusApp).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith({
      msgId: click.notificationId,
      action: ENotificationPushMessageAckAction.clicked,
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(service.isColdStartByNotificationDone).toBe(true);
    await expect(
      service.getPendingNotificationClick(),
    ).resolves.toBeUndefined();
  });

  it('coalesces a focus failure, then keeps different clicks queued across confirmation', async () => {
    const { service, showAndFocusApp, ack, remove } = initService();
    const error = new Error('synthetic focus failure');
    showAndFocusApp.mockRejectedValueOnce(error);
    await expect(
      Promise.allSettled([
        service.handleColdStartByNotification(click),
        service.onNotificationClicked({ ...click, nativeSource: 'expo' }),
      ]),
    ).resolves.toEqual([
      { status: 'rejected', reason: error },
      { status: 'rejected', reason: error },
    ]);
    expect(showAndFocusApp).toHaveBeenCalledTimes(1);
    expect(service.isColdStartByNotificationDone).toBe(false);
    await service.handleColdStartByNotification(click);
    await service.onNotificationClicked({
      ...click,
      notificationId: 'other-click',
    });
    expect(showAndFocusApp).toHaveBeenCalledTimes(3);
    const first = await service.getPendingNotificationClick();
    if (!first) {
      throw new OneKeyLocalError('Expected a pending click');
    }
    expect(first.notificationId).toBe(click.notificationId);
    ack.mockRejectedValueOnce(new Error('synthetic ACK failure'));
    remove.mockRejectedValueOnce(new Error('synthetic removal failure'));
    await service.confirmNotificationClick({
      deliveryId: first.deliveryId,
      handled: true,
    });
    await service.confirmNotificationClick({
      deliveryId: first.deliveryId,
      handled: true,
    });
    expect(service.isColdStartByNotificationDone).toBe(true);
    expect(ack).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledTimes(1);
    await expect(service.getPendingNotificationClick()).resolves.toMatchObject({
      notificationId: 'other-click',
    });
  });

  it.each([
    ['launch', 'expo', 60 * 60 * 1000],
    ['launch', 'jpush', 60 * 60 * 1000],
    ['expo', 'jpush', 60 * 60 * 1000],
    ['jpush', 'expo', 60 * 60 * 1000],
    ['expo', 'jpush', 30_000],
    ['expo', 'jpush', -1],
    ['jpush', 'expo', -1],
  ] as const)(
    'accepts %s → %s as separate taps with %ims since confirmation',
    async (firstSource, nextSource, elapsed) => {
      const confirmedAt = 10_900;
      const now = jest.spyOn(Date, 'now').mockReturnValue(confirmedAt - 900);
      const { service, ack, remove } = initService();
      if (firstSource !== 'launch') {
        await service.onNotificationClicked({
          ...click,
          nativeSource: firstSource,
        });
      }
      now.mockReturnValue(confirmedAt);
      await service.handleColdStartByNotification(click);
      const first = await service.getPendingNotificationClick();
      if (!first) {
        throw new OneKeyLocalError('Expected the launch click');
      }
      await service.confirmNotificationClick({
        deliveryId: first.deliveryId,
        handled: true,
      });
      await expect(
        service.getPendingNotificationClick(),
      ).resolves.toBeUndefined();
      now.mockReturnValue(confirmedAt + elapsed);
      await service.onNotificationClicked({
        ...click,
        nativeSource: nextSource,
      });
      const next = await service.getPendingNotificationClick();
      expect(next?.notificationId).toBe(fixtureNotificationId);
      if (!next) {
        throw new OneKeyLocalError('Expected a separate tap');
      }
      expect(next.deliveryId).not.toBe(first.deliveryId);
      expect(ack).toHaveBeenCalledTimes(2);
      expect(remove).toHaveBeenCalledTimes(1);
      await service.confirmNotificationClick({
        deliveryId: next.deliveryId,
        handled: true,
      });
      expect(ack).toHaveBeenCalledTimes(4);
      expect(remove).toHaveBeenCalledTimes(2);
    },
  );

  it('releases a failed launch delivery without a receipt and can accept a fresh delivery', async () => {
    const { service, ack, remove } = initService();
    await service.handleColdStartByNotification(click);
    const first = await service.getPendingNotificationClick();
    if (!first) {
      throw new OneKeyLocalError('Expected the launch click');
    }
    await service.onNotificationClicked({ ...click, notificationId: 'other' });
    await service.confirmNotificationClick({
      deliveryId: first.deliveryId,
      handled: false,
      failed: true,
    });
    expect(service.isColdStartByNotificationDone).toBe(false);
    expect(ack).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    const next = await service.getPendingNotificationClick();
    expect(next?.notificationId).toBe('other');
    if (!next) {
      throw new OneKeyLocalError('Expected the next queued click');
    }
    await service.handleColdStartByNotification(click);
    await service.confirmNotificationClick({
      deliveryId: next.deliveryId,
      handled: false,
    });
    expect(ack).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    await expect(service.getPendingNotificationClick()).resolves.toMatchObject({
      notificationId: first.notificationId,
      deliveryId: expect.not.stringMatching(first.deliveryId),
    });
  });

  it('ignores ordinary provider events with an empty ID', async () => {
    const { service, showAndFocusApp, ack, remove } = initService();
    await service.onNotificationClicked({ ...click, notificationId: '' });
    await expect(
      service.getPendingNotificationClick(),
    ).resolves.toBeUndefined();
    expect(showAndFocusApp).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(service.isColdStartByNotificationDone).toBe(false);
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
