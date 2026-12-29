import { devOnlyData } from '@onekeyhq/shared/src/utils/devModeUtils';
import type {
  INotificationBadgeIconDiagnostics,
  INotificationPermissionDetail,
  INotificationPermissionRecoveryActionResult,
  INotificationPermissionRecoveryResult,
  INotificationPushMessageAckParams,
  INotificationPushMessageInfo,
  INotificationPushRegisterParams,
  INotificationSetBadgeParams,
} from '@onekeyhq/shared/types/notification';
import { ENotificationPushMessageAckAction } from '@onekeyhq/shared/types/notification';

import { BaseScene } from '../../../base/baseScene';
import { LogToConsole, LogToLocal } from '../../../base/decorators';

export class CommonScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  logSensitiveMessage(a: number, b: number) {
    return [a, b, devOnlyData('this is a sensitive message')];
  }

  @LogToLocal()
  notificationInitOk() {
    return true;
  }

  @LogToLocal()
  pushProviderConnected({
    jpushId,
    socketId,
  }: {
    jpushId?: string;
    socketId?: string;
  }) {
    return { jpushId, socketId };
  }

  @LogToLocal()
  registerClient(
    params: INotificationPushRegisterParams,
    apiResult: unknown,
    instanceId: string,
  ) {
    const { client, syncAccounts, syncMethod } = params;
    return [
      {
        jpushId: client.jpushId,
        socketId: client.socketId,
        syncMethod,
        syncAccountsCount: syncAccounts?.length,
        instanceId,
      },
      devOnlyData(apiResult),
    ];
  }

  @LogToConsole()
  ackNotificationMessage(
    { action }: Pick<INotificationPushMessageAckParams, 'action'>,
    ackBy: 'webSocket' | 'http',
  ) {
    return {
      action: Object.values(ENotificationPushMessageAckAction).includes(action)
        ? action
        : undefined,
      ackBy,
    };
  }

  @LogToConsole()
  notificationClosed(params: {
    notificationId: string | undefined;
    title: string | undefined;
    content: string | undefined;
  }) {
    return params;
  }

  @LogToLocal()
  notificationClicked(
    source: 'launch' | 'expo' | 'jpush' | 'provider' | 'foreground',
    stage:
      | 'providerInitFailed'
      | 'merged'
      | 'preparationFailed'
      | 'pending'
      | 'wakeFailed'
      | 'versionCheckFailed'
      | 'confirmed'
      | 'discarded'
      | 'deliveryFailed'
      | 'retry'
      | 'retryExhausted'
      | 'ackFailed'
      | 'removeFailed',
  ) {
    return { source, stage };
  }

  @LogToConsole()
  notificationReceived(source: INotificationPushMessageInfo['pushSource']) {
    return {
      source: source === 'jpush' || source === 'websocket' ? source : 'unknown',
    };
  }

  @LogToLocal()
  notificationCleanupFailed(stage: 'cancelScheduled' | 'dismissPresented') {
    return { stage };
  }

  @LogToLocal()
  perpsSubscriptionRecoveryFailed(
    stage: 'checkEligibility' | 'readDisabledCount' | 'recover',
  ) {
    return { stage };
  }

  @LogToLocal()
  pushBadgeIconSelected({
    source,
    fallbackReason,
  }: INotificationBadgeIconDiagnostics) {
    return { source, fallbackReason };
  }

  @LogToLocal()
  removeNotification(params: {
    platform: string;
    notificationId: string | undefined;
  }) {
    return params;
  }

  @LogToLocal()
  setBadge({ count }: INotificationSetBadgeParams) {
    return [count];
  }

  @LogToLocal()
  clearBadge() {
    return true;
  }

  @LogToLocal()
  requestPermission(params: INotificationPermissionDetail) {
    return [params.permission, params.isSupported];
  }

  @LogToLocal()
  getPermission(params: INotificationPermissionDetail) {
    return [params.permission, params.isSupported];
  }

  @LogToLocal()
  permissionRecoveryCheck(
    params: INotificationPermissionRecoveryResult & {
      platform: 'ios' | 'android' | 'other';
      registrationFailed: boolean;
      source: string;
    },
  ) {
    return params;
  }

  @LogToLocal()
  permissionRecoveryAction(
    params: INotificationPermissionRecoveryActionResult & {
      permissionBefore: INotificationPermissionDetail['permission'];
      platform: 'ios' | 'android' | 'other';
    },
  ) {
    return params;
  }
}
