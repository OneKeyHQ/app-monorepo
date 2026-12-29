import { PermissionStatus } from 'expo-modules-core';
import {
  AndroidNotificationPriority,
  DEFAULT_ACTION_IDENTIFIER,
  IosAuthorizationStatus,
  SchedulableTriggerInputTypes,
  addNotificationResponseReceivedListener,
  cancelScheduledNotificationAsync,
  dismissNotificationAsync,
  getPermissionsAsync,
  getPresentedNotificationsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationHandler,
} from 'expo-notifications';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { setBadgeCountAsync } from '@onekeyhq/shared/src/modules3rdParty/expo-notifications';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import openUrlUtils from '@onekeyhq/shared/src/utils/openUrlUtils';
import type {
  IJPushNotificationLocalEvent,
  INativeNotificationCenterMessageInfo,
  INotificationPermissionDetail,
  INotificationPushMessageExtras,
  INotificationRemoveParams,
  INotificationSetBadgeParams,
  INotificationShowParams,
  INotificationShowResult,
} from '@onekeyhq/shared/types/notification';
import {
  ENotificationPermission,
  EPushProviderEventNames,
} from '@onekeyhq/shared/types/notification';

import { PushProviderJPush } from '../PushProvider/PushProviderJPush';

import NotificationProviderBase from './NotificationProviderBase';

import type { INotificationProviderBaseParams } from './NotificationProviderBase';
import type {
  NotificationBehavior,
  NotificationContentInput,
  NotificationPermissionsStatus,
} from 'expo-notifications';

const ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE =
  'ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE';

function isScheduleFailedError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE
  );
}

export default class NotificationProvider extends NotificationProviderBase {
  constructor(params: INotificationProviderBaseParams) {
    super(params);
    void this.configureNotifications();
    this.initWebSocketProvider();
    this.initJPushProvider();
  }

  jpushProvider: PushProviderJPush | undefined;

  initJPushProvider() {
    if (this.options.disabledJPush || platformEnv.isNativeIOSMacCatalyst) {
      return;
    }
    this.jpushProvider = new PushProviderJPush({
      eventEmitter: this.eventEmitter,
      instanceId: this.options.instanceId,
      backgroundApi: this.backgroundApi,
    });
  }

  private async configureNotifications() {
    // add notification close event

    // const sub3 = addNotificationsDroppedListener(() => {
    //   console.log('Notifications dropped');
    // });

    // Keep expo-notifications' response listener active on both Android and iOS.
    // On iOS, Expo's EXAppDelegatesLoader installs NotificationCenterManager as
    // UNUserNotificationCenter.delegate during +load before AppDelegate runs,
    // and @onekeyfe/react-native-jpush preserves an existing delegate when
    // registered with entity.types = 0. As a result, Expo can be the sole click
    // callback for WebSocket-scheduled local notifications on iOS; when dual
    // delivery occurs (e.g. chained Expo + JPush delegates or cold-start launch
    // options + JPush queue replay), ServiceNotification correlates the channels.
    addNotificationResponseReceivedListener(async (event) => {
      const data = event?.notification?.request?.content?.data as
        | IJPushNotificationLocalEvent
        | undefined;
      defaultLogger.notification.common.consoleLog(
        'native addNotificationResponseReceivedListener',
        event.actionIdentifier === DEFAULT_ACTION_IDENTIFIER
          ? DEFAULT_ACTION_IDENTIFIER
          : 'otherAction',
      );
      if (data && event.actionIdentifier === DEFAULT_ACTION_IDENTIFIER) {
        const notificationId =
          data?.extras?.params?.msgId ||
          data?.extras?.msgId ||
          data?.messageID ||
          event.notification.request.identifier;
        const showParams: INotificationShowParams = {
          notificationId,
          icon: data.extras?.image,
          title: data.title,
          description: data.content,
          time: Date.now(),

          remotePushMessageInfo: data,
        };
        this.eventEmitter.emit(EPushProviderEventNames.notification_clicked, {
          notificationId,
          params: showParams,
          eventSource: 'notificationClick',
          nativeSource: 'expo',
        });
        if (!platformEnv.isNativeIOS) {
          await this.removeNotification({ notificationId });
        }
      }
    });
    setNotificationHandler({
      handleNotification: async ({ request: _request }) =>
        ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
          priority: AndroidNotificationPriority.DEFAULT,
        }) as NotificationBehavior,
    });

    // Notifications.removeNotificationSubscription(sub1);
    // Notifications.removeNotificationSubscription(sub2);

    // not working
    // const col dStartNotification: NotificationResponse | null =
    //   await getLastNotificationResponseAsync();
    // console.log('coldStartNotification', coldStartNotification);
    // if (coldStartNotification) {
    //   const data = coldStartNotification?.notification?.request?.content
    //     ?.data as INotificationShowParams;
    //   this.eventEmitter.emit(EPushProviderEventNames.notification_clicked, {
    //     notificationId: coldStartNotification.actionIdentifier,
    //     params: data,
    //   });
    // }
  }

  convertExpoPermissionStatus({
    status,
  }: {
    status: NotificationPermissionsStatus;
  }): INotificationPermissionDetail {
    let permission: ENotificationPermission = ENotificationPermission.default;

    if (
      status.status === PermissionStatus.GRANTED ||
      status.granted ||
      status.ios?.status === IosAuthorizationStatus.PROVISIONAL ||
      status.ios?.status === IosAuthorizationStatus.EPHEMERAL
    ) {
      permission = ENotificationPermission.granted;
    } else if (
      status.status === PermissionStatus.DENIED &&
      !status.canAskAgain
    ) {
      permission = ENotificationPermission.denied;
    }

    return {
      isSupported: true,
      permission,
    };
  }

  override async getPermission(): Promise<INotificationPermissionDetail> {
    const status: NotificationPermissionsStatus = await getPermissionsAsync();
    return this.convertExpoPermissionStatus({ status });
  }

  override async requestPermission(): Promise<INotificationPermissionDetail> {
    const status: NotificationPermissionsStatus =
      await requestPermissionsAsync();
    return this.convertExpoPermissionStatus({ status });
  }

  override async openPermissionSettings() {
    try {
      openUrlUtils.openSettings('notification');
    } catch (error) {
      console.error('无法打开设置:', error);
    }
  }

  override async showNotification(
    params: INotificationShowParams,
  ): Promise<INotificationShowResult> {
    if (platformEnv.isNativeIOS) {
      const { permission } = await this.getPermission();
      if (permission !== ENotificationPermission.granted) {
        return { notificationId: undefined };
      }
    }
    this.fixShowParams(params);
    const { notificationId, title, description } = params;
    const uuid = notificationId || generateUUID();
    const data: IJPushNotificationLocalEvent = {
      messageID: uuid,
      title,
      content: description,
      extras: params?.remotePushMessageInfo?.extras,
    };
    const content: NotificationContentInput = {
      title,
      body: description,
      data,
      sound: true,
      // attachments: icon
      //   ? [
      //       {
      //         identifier: generateUUID(),
      //         url: icon,
      //         type: 'image/png',
      //       },
      //     ]
      //   : [],
      // icon, // icon is not supported on native
    };

    defaultLogger.notification.common.consoleLog(
      'native scheduleNotificationAsync',
    );
    // JPush.addLocalNotification
    // Use { seconds: 1 } instead of null to ensure proper notification metadata initialization
    // This fixes crash: "notification and action should not be null" in NotificationForwarderActivity
    try {
      await scheduleNotificationAsync({
        identifier: uuid,
        content,
        trigger: {
          type: SchedulableTriggerInputTypes.TIME_INTERVAL,
          repeats: false,
          seconds: 1,
        },
      });
    } catch (error) {
      // The system can revoke authorization between the check and scheduling.
      if (platformEnv.isNativeIOS && isScheduleFailedError(error)) {
        try {
          const { permission } = await this.getPermission();
          if (permission === ENotificationPermission.denied) {
            return { notificationId: undefined };
          }
        } catch {
          // Preserve the original scheduling error if permission recheck fails.
        }
      }
      throw error;
    }

    // 5秒后移除expo通知
    // setTimeout(async () => {
    //   await cancelScheduledNotificationAsync(uuid);
    // }, 5000);

    return { notificationId: uuid };
  }

  override async removeNotification(
    params: INotificationRemoveParams,
  ): Promise<void> {
    const { notificationId } = params;
    if (notificationId) {
      let failed = false;
      try {
        await cancelScheduledNotificationAsync(notificationId);
      } catch {
        failed = true;
        defaultLogger.notification.common.notificationCleanupFailed(
          'cancelScheduled',
        );
      }
      try {
        await dismissNotificationAsync(notificationId);
      } catch {
        failed = true;
        defaultLogger.notification.common.notificationCleanupFailed(
          'dismissPresented',
        );
      }
      if (!failed) {
        defaultLogger.notification.common.removeNotification({
          platform: 'native',
          notificationId,
        });
      }
    }
  }

  override async setBadge(params: INotificationSetBadgeParams) {
    const { count } = params;
    const countNum = count ?? 0;

    // not working on Android
    await setBadgeCountAsync(countNum);

    if (platformEnv.isNativeAndroid) {
      // not working on Android
      this.jpushProvider?.setBadge({ badge: countNum, appBadge: countNum });
    }
  }

  override async showAndFocusApp(): Promise<void> {
    //
  }

  override async clearNotificationCache(): Promise<void> {
    console.log('Native -- clearNotificationCache');
  }

  override async getNativeNotifications(): Promise<
    INativeNotificationCenterMessageInfo[]
  > {
    const notifications = await getPresentedNotificationsAsync();
    return notifications.map((n) => {
      const extras = // @ts-ignore
        n?.request?.trigger?.payload as INotificationPushMessageExtras;

      return {
        notificationId:
          extras?.params?.msgId ||
          extras?.msgId ||
          n?.request?.identifier ||
          '',
        title: n.request.content?.title || '',
        content: n.request.content?.body || '',
      };
    });
  }
}
