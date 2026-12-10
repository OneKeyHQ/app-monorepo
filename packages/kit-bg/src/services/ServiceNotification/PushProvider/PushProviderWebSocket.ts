import { cloneDeep } from 'lodash';
import { io } from 'socket.io-client';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  ICloudSyncPushDisposition,
  ICloudSyncPushLog,
} from '@onekeyhq/shared/src/logger/scopes/notification/scenes/websocket';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  INotificationPushMessageAckParams,
  INotificationPushMessageInfo,
} from '@onekeyhq/shared/types/notification';
import {
  ENotificationPushMessageAckAction,
  EPushProviderEventNames,
} from '@onekeyhq/shared/types/notification';
import type { IIdentityExitPlanId } from '@onekeyhq/shared/types/prime/identityExitTypes';
import type {
  IHardwareSyncSessionRevokedInfo,
  IPrimeConfigChangedInfo,
  IPrimeConfigFlushInfo,
  IPrimeDeviceLogoutInfo,
  IPrimeLockChangedInfo,
  ISetBadgeInfo,
  IUserInfoUpdatedPayload,
} from '@onekeyhq/shared/types/socket';
import { EAppSocketEventNames } from '@onekeyhq/shared/types/socket';

import { getEndpointInfo } from '../../../endpoints';
import { notificationStatusAtom } from '../../../states/jotai/atoms/notifications';
import { isHardwareCloudSyncKeyEnvelopeItem } from '../../ServiceKeylessCloudSync/hardwareCloudSyncSession';

import { PushProviderBase } from './PushProviderBase';

import type { IPushProviderBaseProps } from './PushProviderBase';
import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type { INotificationStatusAtomData } from '../../../states/jotai/atoms/notifications';
import type { Socket } from 'socket.io-client';

type IRemoteLogoutFlowLogParams = Parameters<
  typeof defaultLogger.prime.subscription.onekeyIdRemoteLogoutFlow
>[0];

export class PushProviderWebSocket extends PushProviderBase {
  constructor(props: IPushProviderBaseProps) {
    super(props);
    void this.initWebSocket();
  }

  private socket: Socket | null = null;

  private readonly remoteDeviceLogoutProcessing = new Map<
    string,
    Promise<void>
  >();

  private cloudSyncPushLogWindow = {
    start: 0,
    logged: 0,
    suppressed: 0,
  };

  private startCloudSyncPushLog(
    payload: IPrimeConfigChangedInfo,
    environment: 'test' | 'prod',
  ) {
    const window = this.cloudSyncPushLogWindow;
    const now = Date.now();
    if (now < window.start || now - window.start >= 60_000) {
      window.start = now;
      window.logged = 0;
    }
    if (window.logged >= 10) {
      window.suppressed += 1;
      return undefined;
    }
    window.logged += 1;
    const messageId =
      typeof payload?.msgId === 'string' &&
      /^[A-Za-z0-9_-]{1,64}$/.test(payload.msgId)
        ? payload.msgId
        : undefined;
    // Log fixed outcomes and counts only, never the push payload or errors.
    const log = (entry: ICloudSyncPushLog) =>
      defaultLogger.notification.websocket.cloudSyncPush({
        ...entry,
        messageId,
        environment,
      });
    const suppressedBatches = window.suppressed;
    window.suppressed = 0;
    log({
      stage: 'received',
      itemCount: Array.isArray(payload?.serverData)
        ? payload.serverData.length
        : 0,
      ...(suppressedBatches ? { suppressedBatches } : {}),
    });
    return log;
  }

  private logRemoteDeviceLogoutFlow(params: IRemoteLogoutFlowLogParams): void {
    defaultLogger.prime.subscription.onekeyIdRemoteLogoutFlow(params);
  }

  private logRemoteDeviceLogoutFailure({
    reason,
    error,
    stage,
    flowId,
    operationId,
    status = 'failed',
  }: {
    reason: string;
    error?: unknown;
    stage: IRemoteLogoutFlowLogParams['stage'];
    flowId: string;
    operationId?: string;
    status?: Extract<
      IRemoteLogoutFlowLogParams['status'],
      'failed' | 'blocked'
    >;
  }): void {
    let errorMessage = '';
    if (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }
    const failureReason = errorMessage ? `${reason}: ${errorMessage}` : reason;
    defaultLogger.prime.subscription.onekeyIdLogout({
      reason: failureReason,
    });
    this.logRemoteDeviceLogoutFlow({
      stage,
      status,
      flowId,
      operationId,
      reason: failureReason,
    });
  }

  private async acknowledgeRemoteDeviceLogout({
    operationId,
    messageId,
  }: {
    operationId: string;
    messageId: string;
  }): Promise<void> {
    this.logRemoteDeviceLogoutFlow({
      stage: 'targetAcknowledgement',
      status: 'started',
      flowId: messageId,
      operationId,
    });
    try {
      await this.backgroundApi.serviceNotification.ackNotificationMessage({
        msgId: messageId,
        action: ENotificationPushMessageAckAction.arrived,
      });
      await this.backgroundApi.serviceIdentityExit.markRemoteOneKeyIdLogoutNotificationDelivered(
        {
          operationId,
          messageId,
          delivery: 'acknowledged',
        },
      );
      this.logRemoteDeviceLogoutFlow({
        stage: 'targetAcknowledgement',
        status: 'succeeded',
        flowId: messageId,
        operationId,
      });
    } catch (error) {
      this.logRemoteDeviceLogoutFailure({
        reason: 'WebSocket: remote OneKey ID logout acknowledgement failed',
        error,
        stage: 'targetAcknowledgement',
        flowId: messageId,
        operationId,
      });
    }
  }

  private async processRemoteDeviceLogout({
    operationId,
    planId,
    messageId,
  }: {
    operationId: string;
    planId: IIdentityExitPlanId;
    messageId: string;
  }): Promise<void> {
    const existing = this.remoteDeviceLogoutProcessing.get(messageId);
    if (existing) {
      this.logRemoteDeviceLogoutFlow({
        stage: 'targetReconciliation',
        status: 'deduplicated',
        flowId: messageId,
        operationId,
      });
      await existing;
      return;
    }
    const processing = (async () => {
      this.logRemoteDeviceLogoutFlow({
        stage: 'targetReconciliation',
        status: 'started',
        flowId: messageId,
        operationId,
      });
      try {
        const receipt =
          await this.backgroundApi.serviceIdentityExit.executeIdentityExit({
            planId,
          });
        if (receipt.status !== 'completed') {
          this.logRemoteDeviceLogoutFailure({
            reason: `WebSocket: remote OneKey ID logout reconciliation returned ${receipt.status}`,
            stage: 'targetReconciliation',
            status: 'blocked',
            flowId: messageId,
            operationId,
          });
          return;
        }
        this.logRemoteDeviceLogoutFlow({
          stage: 'targetReconciliation',
          status: 'succeeded',
          flowId: messageId,
          operationId,
          oneKeyIdLoggedOut: receipt.oneKeyIdLoggedOut,
        });
        if (receipt.oneKeyIdLoggedOut) {
          appEventBus.emit(EAppEventBusNames.PrimeDeviceLogout, {
            operationId,
            messageId,
          });
          this.logRemoteDeviceLogoutFlow({
            stage: 'targetPresentation',
            status: 'succeeded',
            flowId: messageId,
            operationId,
            reason: 'PrimeDeviceLogout event emitted',
            oneKeyIdLoggedOut: true,
          });
        } else {
          await this.backgroundApi.serviceIdentityExit.markRemoteOneKeyIdLogoutNotificationDelivered(
            {
              operationId,
              messageId,
              delivery: 'presentationHandled',
            },
          );
          this.logRemoteDeviceLogoutFlow({
            stage: 'targetPresentation',
            status: 'skipped',
            flowId: messageId,
            operationId,
            reason: 'OneKey ID was already logged out',
            oneKeyIdLoggedOut: false,
          });
        }
        defaultLogger.notification.websocket.consoleLog(
          'WebSocket reconciled primeDeviceLogout message',
          { msgId: messageId },
        );
      } catch (error) {
        this.logRemoteDeviceLogoutFailure({
          reason: 'WebSocket: remote OneKey ID logout reconciliation failed',
          error,
          stage: 'targetReconciliation',
          flowId: messageId,
          operationId,
        });
      }
    })();
    this.remoteDeviceLogoutProcessing.set(messageId, processing);
    try {
      await processing;
    } finally {
      if (this.remoteDeviceLogoutProcessing.get(messageId) === processing) {
        this.remoteDeviceLogoutProcessing.delete(messageId);
      }
    }
  }

  private async flushPendingRemoteDeviceLogouts(): Promise<void> {
    try {
      const pending =
        await this.backgroundApi.serviceIdentityExit.getPendingRemoteOneKeyIdLogoutNotifications();
      await Promise.all(
        pending.map(async (entry) => {
          this.logRemoteDeviceLogoutFlow({
            stage: 'targetRetry',
            status: 'started',
            flowId: entry.messageId,
            operationId: entry.operationId,
            reason: `ack=${String(
              entry.needsAcknowledgement,
            )} presentation=${String(entry.needsPresentation)}`,
          });
          if (entry.needsAcknowledgement) {
            await this.acknowledgeRemoteDeviceLogout(entry);
          }
          if (entry.needsPresentation) {
            await this.processRemoteDeviceLogout(entry);
          }
        }),
      );
    } catch (error) {
      this.logRemoteDeviceLogoutFailure({
        reason: 'WebSocket: pending remote OneKey ID logout retry failed',
        error,
        stage: 'targetRetry',
        flowId: 'pendingRemoteDeviceLogouts',
      });
    }
  }

  async ping(payload: any) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return this.socket
      ?.timeout(3000)
      .emitWithAck(EAppSocketEventNames.ping, payload);
  }

  async ackMessage(
    params: INotificationPushMessageAckParams,
  ): Promise<boolean> {
    try {
      const { msgId, action } = params;
      if (this.socket && msgId && action) {
        if (!this.socket.connected) {
          return false;
        }
        const r = await this.socket
          .timeout(3000)
          .emitWithAck(EAppSocketEventNames.ack, { msgId, action });
        return !!r;
      }
      return false;
    } catch (error) {
      defaultLogger.notification.websocket.consoleLog(
        'WebSocket ackMessage error',
        error,
      );
      return false;
    }
  }

  private async initWebSocket() {
    // const endpoint = 'http://localhost:4982';
    const endpointInfo = await getEndpointInfo({
      name: EServiceEndpointEnum.NotificationWebSocket,
    });
    const endpoint = endpointInfo.endpoint;
    defaultLogger.notification.websocket.consoleLog(
      'PushProviderWebSocket endpoint',
      endpoint,
    );
    const env = endpoint.includes('onekeytest') ? 'test' : 'prod';
    // TODO init timeout
    // The sticky key rides on `query`, which engine.io appends to every
    // transport's URL (WebSocket handshake included). Do not move it back to
    // `extraHeaders`: the browser build of engine.io-client drops extra headers
    // for WebSocket (websocket.ts calls `new WebSocket(uri)` when
    // `usingBrowserWebSocket` is true), so Electron never sent the key and its
    // polling fallback landed on random pods, answering 400 "Session ID unknown".
    // The name is underscored because the gateway resolves it with nginx
    // `$arg_`, whose variable names cannot contain a hyphen.
    this.socket = io(endpoint, {
      transports: ['websocket', 'polling'],
      query: {
        x_onekey_client_sticky_key: `${platformEnv.appPlatform ?? 'unknown'}:${env}:${this.instanceId}`,
      },
      auth: {
        instanceId: this.instanceId,
      },
      reconnectionDelayMax: 30_000,
    });
    this.socket.on('connect', () => {
      // 获取 socketId
      defaultLogger.notification.websocket.consoleLog(
        'WebSocket 连接成功',
        this.socket?.id,
      );
      this.eventEmitter.emit(EPushProviderEventNames.ws_connected, {
        socketId: this.socket?.id,
        socket: this.socket,
      });
      void notificationStatusAtom.set(
        (v): INotificationStatusAtomData => ({
          ...v,
          websocketConnected: true,
        }),
      );
      void this.flushPendingRemoteDeviceLogouts();
    });
    this.socket.on('connect_error', (error) => {
      defaultLogger.notification.websocket.consoleLog(
        'WebSocket 连接错误:',
        error,
      );
    });
    this.socket.on('error', (error) => {
      defaultLogger.notification.websocket.consoleLog('WebSocket 错误:', error);
    });
    this.socket.on('reconnect', (_payload) => {
      defaultLogger.notification.websocket.consoleLog('WebSocket 重新连接成功');
    });
    this.socket.on('disconnect', (reason) => {
      defaultLogger.notification.websocket.consoleLog(
        'WebSocket 连接断开',
        reason,
      );
      void notificationStatusAtom.set(
        (v): INotificationStatusAtomData => ({
          ...v,
          websocketConnected: false,
        }),
      );
    });

    this.socket.on(EAppSocketEventNames.ping, (payload) => {
      this.socket?.emit(EAppSocketEventNames.pong, payload);
    });

    this.socket.on(
      EAppSocketEventNames.notification,
      (message: INotificationPushMessageInfo) => {
        defaultLogger.notification.websocket.consoleLog(
          'WebSocket 收到 notification 消息:',
          message,
        );
        const data: INotificationPushMessageInfo = cloneDeep(message);
        data.pushSource = 'websocket';
        if (data.extras) {
          data.extras.badge = data?.extras?.badge ?? message?.badge;
        }
        this.eventEmitter.emit(
          EPushProviderEventNames.notification_received,
          data,
        );
      },
    );

    this.socket.on(
      EAppSocketEventNames.primeDeviceLogout,
      async (payload: IPrimeDeviceLogoutInfo) => {
        this.logRemoteDeviceLogoutFlow({
          stage: 'targetMessage',
          status: 'succeeded',
          flowId: payload.msgId,
        });
        defaultLogger.prime.subscription.onekeyIdLogout({
          reason:
            'WebSocket: DEVICE_LOGOUT, EAppSocketEventNames.primeDeviceLogout',
        });
        let staged: Awaited<
          ReturnType<
            IBackgroundApi['serviceIdentityExit']['stageRemoteOneKeyIdLogoutNotification']
          >
        >;
        this.logRemoteDeviceLogoutFlow({
          stage: 'targetStaging',
          status: 'started',
          flowId: payload.msgId,
        });
        try {
          staged =
            await this.backgroundApi.serviceIdentityExit.stageRemoteOneKeyIdLogoutNotification(
              { messageId: payload.msgId },
            );
          this.logRemoteDeviceLogoutFlow({
            stage: 'targetStaging',
            status: 'succeeded',
            flowId: payload.msgId,
            operationId: staged.operationId,
            reason: `acknowledged=${String(
              staged.acknowledged,
            )} presentationHandled=${String(staged.presentationHandled)}`,
          });
        } catch (error) {
          this.logRemoteDeviceLogoutFailure({
            reason: 'WebSocket: remote OneKey ID logout durable staging failed',
            error,
            stage: 'targetStaging',
            flowId: payload.msgId,
          });
          return;
        }
        await this.acknowledgeRemoteDeviceLogout({
          operationId: staged.operationId,
          messageId: payload.msgId,
        });
        if (!staged.presentationHandled) {
          await this.processRemoteDeviceLogout({
            operationId: staged.operationId,
            planId: staged.planId,
            messageId: payload.msgId,
          });
        }
      },
    );

    this.socket.on(
      EAppSocketEventNames.primeConfigChanged,
      async (payload: IPrimeConfigChangedInfo) => {
        const log = this.startCloudSyncPushLog(payload, env);
        if (!payload?.pwdHash) {
          log?.({ stage: 'processed', result: 'missingKeyHash' });
          return;
        }
        void this.backgroundApi.serviceNotification
          .ackNotificationMessage({
            msgId: payload.msgId,
            action: ENotificationPushMessageAckAction.arrived,
          })
          .then(
            () => {
              if (payload.msgId) log?.({ stage: 'ack', result: 'completed' });
            },
            () => log?.({ stage: 'ack', result: 'failed' }),
          );
        let phase: 'credentialLookupFailed' | 'reconcileFailed' =
          'credentialLookupFailed';
        let disposition: ICloudSyncPushDisposition | undefined;
        try {
          const syncCredential =
            await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();
          phase = 'reconcileFailed';
          // A hardware Cloud key's wrapped data key is not App data.
          const serverItems = (payload.serverData ?? []).filter(
            (item) => !isHardwareCloudSyncKeyEnvelopeItem(item),
          );
          await this.backgroundApi.servicePrimeCloudSync.saveServerSyncItemsToLocal(
            {
              serverItems,
              shouldSyncToScene: true,
              syncCredential,
              serverPwdHash: payload.pwdHash,
              deferPushBatchLastSyncTime: true,
              ...(log
                ? {
                    onPushDisposition: (value: ICloudSyncPushDisposition) => {
                      disposition = value;
                    },
                  }
                : {}),
            },
          );
          log?.({
            stage: 'processed',
            result: disposition ?? 'returnedWithoutDisposition',
            qrDeletionCount: serverItems.reduce(
              (count, item) =>
                count +
                Number(
                  item.dataType === EPrimeCloudSyncDataType.QrWallet &&
                    item.isDeleted === true,
                ),
              0,
            ),
          });
        } catch (error) {
          log?.({ stage: 'processed', result: phase });
          throw error;
        }
      },
    );

    this.socket.on(
      EAppSocketEventNames.hardwareSyncSessionRevoked,
      (payload: IHardwareSyncSessionRevokedInfo) => {
        defaultLogger.notification.websocket.consoleLog(
          'WebSocket 收到 hardwareSyncSessionRevoked 消息',
        );
        void this.backgroundApi.serviceNotification.ackNotificationMessage({
          msgId: payload?.msgId,
          action: ENotificationPushMessageAckAction.arrived,
        });
        void this.backgroundApi.serviceKeylessCloudSync.onHardwareSessionRevokedPush(
          { sessionId: payload?.sessionId },
        );
      },
    );

    this.socket.on(
      EAppSocketEventNames.primeLockChanged,
      (payload: IPrimeLockChangedInfo) => {
        defaultLogger.notification.websocket.consoleLog(
          'WebSocket 收到 primeLockChanged 消息:',
          payload,
        );
        void this.backgroundApi.serviceNotification.ackNotificationMessage({
          msgId: payload.msgId,
          action: ENotificationPushMessageAckAction.arrived,
        });
        void this.backgroundApi.servicePrimeCloudSync.onWebSocketMasterPasswordChanged(
          payload,
        );
      },
    );

    this.socket.on(
      EAppSocketEventNames.primeConfigFlush,
      (payload: IPrimeConfigFlushInfo) => {
        defaultLogger.notification.websocket.consoleLog(
          'WebSocket 收到 primeConfigFlush 消息:',
          payload,
        );
        void this.backgroundApi.serviceNotification.ackNotificationMessage({
          msgId: payload.msgId,
          action: ENotificationPushMessageAckAction.arrived,
        });
        void this.backgroundApi.servicePrimeCloudSync.onWebSocketMasterPasswordChanged(
          payload,
        );
      },
    );

    this.socket.on(EAppSocketEventNames.setBadge, (payload: ISetBadgeInfo) => {
      defaultLogger.notification.websocket.consoleLog(
        'WebSocket 收到 setBadge 消息:',
        payload,
      );
      void this.backgroundApi.serviceNotification.ackNotificationMessage({
        msgId: payload.msgId,
        action: ENotificationPushMessageAckAction.arrived,
      });
      void this.backgroundApi.serviceNotification.setBadge({
        count: payload.badge,
      });
    });

    this.socket.on(
      EAppSocketEventNames.userInfoUpdated,
      (payload: IUserInfoUpdatedPayload) => {
        void this.backgroundApi.serviceNotification.ackNotificationMessage({
          msgId: payload.msgId,
          action: ENotificationPushMessageAckAction.arrived,
        });
        void this.backgroundApi.servicePrime.refreshPrimeUserInfoAfterChange();
      },
    );

    // this.socket.off('notification');
  }

  // Provide access to the socket for other services
  getSocket(): Socket | null {
    return this.socket;
  }
}
