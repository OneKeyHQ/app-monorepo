import { cloneDeep, debounce, isNumber, merge, uniq, uniqBy } from 'lodash';

import {
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { KEYLESS_SYNC_SIGNATURE_HEADER } from '@onekeyhq/shared/src/consts/keylessCloudSyncConsts';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import perfUtils from '@onekeyhq/shared/src/utils/debug/perfUtils';
import extUtils from '@onekeyhq/shared/src/utils/extUtils';
import notificationsUtils, {
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
  getSupportConversationFromNotification,
  isSupportReplyPushMessage,
  normalizeNotificationMode,
  takePendingLegacyNavigationEvent,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IApiClientResponse } from '@onekeyhq/shared/types/endpoint';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IHyperLiquidSignatureRSV } from '@onekeyhq/shared/types/hyperliquid/webview';
import { ECloudSyncMode } from '@onekeyhq/shared/types/keylessCloudSync';
import type {
  ENotificationPushTopicTypes,
  INotificationClickParams,
  INotificationPermissionDetail,
  INotificationPermissionRecoveryActionResult,
  INotificationPermissionRecoveryCheckParams,
  INotificationPermissionRecoveryResult,
  INotificationPushClient,
  INotificationPushMessageAckParams,
  INotificationPushMessageInfo,
  INotificationPushMessageListItem,
  INotificationPushRegisterParams,
  INotificationPushSettings,
  INotificationPushSettingsPatch,
  INotificationPushSyncAccount,
  INotificationRemoveParams,
  INotificationSetBadgeParams,
  INotificationShowParams,
  INotificationShowResult,
  IPendingNotificationClick,
} from '@onekeyhq/shared/types/notification';
import {
  ENotificationCommand,
  ENotificationPermission,
  ENotificationPermissionRecoveryAction,
  ENotificationPermissionRecoveryTestScenario,
  ENotificationPushMessageAckAction,
  ENotificationPushMessageMode,
  ENotificationPushSyncMethod,
  EPushProviderEventNames,
} from '@onekeyhq/shared/types/notification';

import {
  notificationsAtom,
  notificationsDevSettingsPersistAtom,
  notificationsReadedAtom,
  primePersistAtom,
  settingsPersistAtom,
} from '../../states/jotai/atoms';
import ServiceBase from '../ServiceBase';

import { NotificationClickDelivery } from './NotificationClickDelivery';
import {
  buildNotificationPermissionRecoveryResult,
  buildNotificationPermissionRecoveryStateTransition,
  resolveNotificationPermissionRecoveryLastPermission,
} from './notificationPermissionRecovery';
import NotificationProvider from './NotificationProvider/NotificationProvider';

import type { INotificationClickSource } from './NotificationClickDelivery';
import type NotificationProviderBase from './NotificationProvider/NotificationProviderBase';
import type {
  IDBAccount,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
  IDBWalletIdSingleton,
} from '../../dbs/local/types';
import type {
  IAccountActivityNotificationSettings,
  ISimpleDbNotificationSettings,
} from '../../dbs/simple/entity/SimpleDbEntityNotificationSettings';
import type { Socket } from 'socket.io-client';

export default class ServiceNotification extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, async (params) => {
      const { accounts } = params;
      // clear cache
      await this.clearServerSettingsCache();
      void this.registerClientWithAppendAccounts({
        dbAccounts: accounts, // append
      });
    });
    appEventBus.on(EAppEventBusNames.RenameDBAccounts, (params) => {
      const { accounts } = params;
      void this.registerClientWithAppendAccounts({
        dbAccounts: accounts, // replace
      });
    });
    appEventBus.on(EAppEventBusNames.AccountRemove, () => {
      void this.registerClientWithOverrideAllAccounts();
    });
    appEventBus.on(EAppEventBusNames.WalletRemove, () => {
      void this.registerClientWithOverrideAllAccounts();
    });
    appEventBus.on(EAppEventBusNames.WalletRename, () => {
      void this.registerClientWithOverrideAllAccounts();
    });
    appEventBus.on(EAppEventBusNames.MarketWatchListV2Changed, () => {
      void this.syncWatchlistTokensToServer();
    });
  }

  private notificationProviderPromise?: Promise<NotificationProviderBase>;

  getNotificationProvider(): Promise<NotificationProviderBase> {
    this.notificationProviderPromise ??=
      this.createNotificationProvider().catch((error: unknown) => {
        this.notificationProviderPromise = undefined;
        defaultLogger.notification.common.notificationClicked(
          'provider',
          'providerInitFailed',
        );
        throw error;
      });
    return this.notificationProviderPromise;
  }

  private async createNotificationProvider(): Promise<NotificationProviderBase> {
    const { disabledWebSocket, disabledJPush } =
      await notificationsDevSettingsPersistAtom.get();
    const settings = await settingsPersistAtom.get();

    const provider = new NotificationProvider({
      options: {
        instanceId: settings.instanceId,
        disabledWebSocket,
        disabledJPush,
      },
      backgroundApi: this.backgroundApi,
    });
    provider.eventEmitter.on(
      EPushProviderEventNames.ws_connected,
      this.onPushProviderConnected,
    );
    provider.eventEmitter.on(
      EPushProviderEventNames.jpush_connected,
      this.onPushProviderConnected,
    );
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_received,
      this.onNotificationReceived,
    );
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_clicked,
      (params) => {
        void this.handleProviderClick(params);
      },
    );
    provider.eventEmitter.on(
      EPushProviderEventNames.notification_closed,
      this.onNotificationClosed,
    );
    defaultLogger.notification.common.notificationInitOk();
    return provider;
  }

  async init() {
    await timerUtils.wait(0);
    await this.getNotificationProvider();
  }

  pushClient: INotificationPushClient = {};

  @backgroundMethod()
  async getPushClient() {
    return this.pushClient;
  }

  isFirstTimeAllAccountsRegistered = false;

  onPushProviderConnected = async ({
    jpushId,
    socketId,
  }: {
    jpushId?: string;
    socketId?: string;
    socket?: Socket | null;
  }) => {
    this.pushClient = merge(this.pushClient, {
      jpushId,
      socketId,
    });
    defaultLogger.notification.common.pushProviderConnected(this.pushClient);
    if (!this.isFirstTimeAllAccountsRegistered) {
      this.isFirstTimeAllAccountsRegistered = true;
      // register when webSocket or jpush established
      void this.registerClientWithOverrideAllAccounts();
    } else {
      void this.updateClientBasicAppInfoDebounced();
    }
  };

  onNotificationReceived = async (
    messageInfo: INotificationPushMessageInfo,
  ) => {
    const { showMessagePushSource } =
      await notificationsDevSettingsPersistAtom.get();
    const msgId =
      messageInfo.extras?.params?.msgId || messageInfo.extras?.msgId;

    defaultLogger.notification.common.notificationReceived(
      messageInfo.pushSource,
    );

    void this.ackNotificationMessage({
      msgId,
      action: ENotificationPushMessageAckAction.show,
      remotePushMessageInfo: messageInfo,
    });

    // A support reply can arrive over both websocket and JPush; refresh once
    // per message on every platform (OK-67112). An unusable conversation id
    // still refreshes unread state, it just cannot target a conversation.
    const isSupportReply = isSupportReplyPushMessage(messageInfo);
    if (isSupportReply) {
      const isDuplicate = !!msgId && this.showedNotificationIds.includes(msgId);
      defaultLogger.notification.support.supportReplyPushReceived({
        pushSource: messageInfo.pushSource,
        isDuplicate,
      });
      if (!isDuplicate) {
        // Send only an invalidation hint across runtimes. The foreground must
        // fetch any message preview with its current authenticated session.
        appEventBus.emit(
          EAppEventBusNames.SupportConversationUpdated,
          getSupportConversationFromNotification(messageInfo) ?? {},
        );
      }
    }

    if (messageInfo.pushSource === 'jpush') {
      // jpush will show notification automatically
    }

    // websocket push should show notification by ourselves
    if (messageInfo.pushSource === 'websocket') {
      if (!(await this.isNotificationShowed(msgId))) {
        const prefix = showMessagePushSource ? '[wss:] ' : '';
        // jpush will show notification automatically
        // websocket should show notification by ourselves
        const notificationParams = {
          notificationId: msgId,
          title: prefix + messageInfo.title,
          description: messageInfo.content,
          icon: messageInfo.extras?.image,
          remotePushMessageInfo: messageInfo,
        };
        await this.showNotification(notificationParams);
        if (!platformEnv.isNativeIOS && !isSupportReply) {
          appEventBus.emit(
            EAppEventBusNames.ShowInAppPushNotification,
            notificationParams,
          );
        }
      }
    }

    this.addShowedNotificationId(msgId);

    await notificationsAtom.set((v) =>
      perfUtils.buildNewValueIfChanged(v, {
        ...v,
        lastReceivedTime: Date.now(),
      }),
    );

    void this.increaseBadgeCountWhenNotificationReceived(messageInfo);
  };

  private readonly clickDelivery = new NotificationClickDelivery();

  private async handleProviderClick(params: INotificationClickParams) {
    const tryClick = () => this.onNotificationClicked(params);
    try {
      await tryClick();
    } catch {
      if (!platformEnv.isNativeIOS) {
        return;
      }
      const source = params.nativeSource ?? 'provider';
      defaultLogger.notification.common.notificationClicked(source, 'retry');
      await timerUtils.wait(250);
      await tryClick().catch(() => {
        defaultLogger.notification.common.notificationClicked(
          source,
          'retryExhausted',
        );
      });
    }
  }

  onNotificationClicked = async ({
    notificationId,
    params,
    webEvent,
    eventSource,
    nativeSource,
  }: INotificationClickParams) => {
    // Huawei Mate30 HarmonyOS automatically triggers a notificationClick event
    // with an empty notificationId on app launch; ignore it.
    if (!notificationId) {
      return;
    }
    this.addShowedNotificationId(notificationId);
    const source =
      eventSource === 'coldStartByNotification'
        ? 'launch'
        : (nativeSource ?? 'provider');
    const deferToForeground = platformEnv.isNativeIOS === true;
    const message = params?.remotePushMessageInfo;
    return this.clickDelivery.start({
      notificationId,
      source,
      deferToForeground,
      onMerged: (alreadyCompleted) => {
        defaultLogger.notification.common.notificationClicked(source, 'merged');
        if (alreadyCompleted && source === 'launch') {
          this.isColdStartByNotificationDone = true;
        }
        if (deferToForeground && !alreadyCompleted) {
          this.wakeNotificationForeground(source);
        }
      },
      prepare: async () => {
        try {
          await (await this.getNotificationProvider()).showAndFocusApp();
          await timerUtils.wait(400);
          if (deferToForeground) {
            this.clickDelivery.enqueue({ notificationId, message });
            defaultLogger.notification.common.notificationClicked(
              source,
              'pending',
            );
            this.wakeNotificationForeground(source);
          } else {
            await notificationsUtils.navigateToNotificationDetail({
              message,
              isFromNotificationClick: true,
              notificationId,
              notificationAccountId: message?.extras?.params?.accountId,
              mode: message?.extras?.mode,
              payload: message?.extras?.payload,
            });
            this.finishNotificationClick(notificationId, source, webEvent);
          }
        } catch (error) {
          defaultLogger.notification.common.notificationClicked(
            source,
            'preparationFailed',
          );
          throw error;
        }
      },
    });
  };

  private wakeNotificationForeground(source: INotificationClickSource) {
    try {
      appEventBus.emit(EAppEventBusNames.PendingNotificationClick, undefined);
    } catch {
      defaultLogger.notification.common.notificationClicked(
        source,
        'wakeFailed',
      );
    }
  }

  private finishNotificationClick(
    notificationId: string,
    source: INotificationClickSource,
    webEvent?: Event,
  ) {
    void this.ackNotificationMessage({
      msgId: notificationId,
      action: ENotificationPushMessageAckAction.clicked,
    }).catch(() => {
      defaultLogger.notification.common.notificationClicked(
        source,
        'ackFailed',
      );
    });
    void this.removeNotification({
      notificationId,
      desktopNotification:
        (webEvent?.target as Notification | null) ?? undefined,
    }).catch(() => {
      defaultLogger.notification.common.notificationClicked(
        source,
        'removeFailed',
      );
    });
  }

  @backgroundMethod()
  async getPendingNotificationClick(): Promise<
    IPendingNotificationClick | undefined
  > {
    return this.clickDelivery.peek();
  }

  @backgroundMethod()
  async confirmNotificationClick({
    deliveryId,
    handled,
    failed = false,
    blockedByForceUpdate = false,
  }: {
    deliveryId: string;
    handled: boolean;
    failed?: boolean;
    blockedByForceUpdate?: boolean;
  }) {
    const click = this.clickDelivery.confirm(deliveryId, failed);
    if (!click) {
      return;
    }
    const isLaunch = click.sources.has('launch');
    const source = isLaunch
      ? 'launch'
      : (click.sources.values().next().value ?? 'provider');
    if (isLaunch && !failed) {
      this.isColdStartByNotificationDone = true;
    }
    if (failed) {
      defaultLogger.notification.common.notificationClicked(
        source,
        'deliveryFailed',
      );
      return;
    }
    defaultLogger.notification.common.notificationClicked(
      source,
      handled ? 'confirmed' : 'discarded',
    );
    if (handled || blockedByForceUpdate) {
      const { notificationId } = click.intent;
      this.finishNotificationClick(notificationId, source);
      const extras = click.intent.message?.extras;
      // DApp routing may defer a referral behind an overlay. Only the UI
      // knows when it was presented, even after this delivery leaves the queue.
      if (
        handled &&
        !extras?.params?.transactionHash &&
        normalizeNotificationMode(extras?.mode) !==
          ENotificationPushMessageMode.openInDapp
      ) {
        void this.ackNotificationMessage({
          msgId: notificationId,
          action: ENotificationPushMessageAckAction.readed,
        }).catch(() => {
          defaultLogger.notification.common.notificationClicked(
            source,
            'ackFailed',
          );
        });
      }
    }
  }

  @backgroundMethod()
  async consumePendingLegacyNavigation() {
    return takePendingLegacyNavigationEvent();
  }

  onNotificationClosed = async ({
    notificationId,
    params,
  }: {
    notificationId: string | undefined;
    params: INotificationShowParams | undefined;
    webEvent?: Event;
  }) => {
    defaultLogger.notification.common.notificationClosed({
      notificationId,
      title: params?.title,
      content: params?.description,
    });
  };

  isColdStartByNotificationDone = false;

  private nextSupportConversationIntentId = 0;

  private pendingSupportConversation:
    | { intentId: number; conversationId?: string; readNotificationId?: string }
    | undefined;

  @backgroundMethod()
  async requestOpenSupportConversation({
    conversationId,
    sourceNodeId,
    readNotificationId,
  }: {
    conversationId?: string;
    sourceNodeId?: string;
    readNotificationId?: string;
  }) {
    const targetNodeId =
      platformEnv.isExtensionBackground &&
      sourceNodeId &&
      !(await this.backgroundApi.serviceApp.isAppLocked())
        ? sourceNodeId
        : undefined;
    // Keep the intent in bg until a foreground is mounted and can claim it.
    this.nextSupportConversationIntentId += 1;
    const intentId = this.nextSupportConversationIntentId;
    this.pendingSupportConversation = {
      intentId,
      conversationId,
      ...(readNotificationId && { readNotificationId }),
    };
    defaultLogger.notification.support.supportReplyQueued({
      conversationId,
      hasSourceNodeId: !!sourceNodeId,
      opensExpandTab: !!(platformEnv.isExtensionBackground && !targetNodeId),
    });
    if (platformEnv.isExtensionBackground && !targetNodeId) {
      await extUtils.openExpandTab({});
    }
    appEventBus.emit(EAppEventBusNames.ExecuteNotificationCommand, {
      action: ENotificationCommand.openSupportConversation,
      data: { intentId, ...(targetNodeId && { targetNodeId }) },
    });
  }

  @backgroundMethod()
  async takePendingSupportConversation(
    intentId?: number,
  ): Promise<
    { conversationId?: string; readNotificationId?: string } | undefined
  > {
    const pending = this.pendingSupportConversation;
    if (!pending || (intentId !== undefined && pending.intentId !== intentId)) {
      return undefined;
    }
    this.pendingSupportConversation = undefined;
    const { conversationId, readNotificationId } = pending;
    return {
      conversationId,
      ...(readNotificationId && { readNotificationId }),
    };
  }

  @backgroundMethod()
  async handleColdStartByNotification(params: INotificationClickParams) {
    if (!params.notificationId || this.isColdStartByNotificationDone) {
      return;
    }
    await this.onNotificationClicked({
      ...params,
      eventSource: 'coldStartByNotification',
    });
    if (!platformEnv.isNativeIOS) {
      this.isColdStartByNotificationDone = true;
    }
  }

  showedNotificationIds: string[] = [];

  async isNotificationShowed(
    notificationId: string | undefined,
  ): Promise<boolean> {
    try {
      if (!notificationId) {
        return false;
      }
      if (this.showedNotificationIds.includes(notificationId)) {
        return true;
      }
      const nativeNotifications = await (
        await this.getNotificationProvider()
      ).getNativeNotifications();
      return Boolean(
        nativeNotifications.find(
          (n) => n.notificationId === notificationId && notificationId,
        ),
      );
    } catch (error) {
      console.log('getNativeNotifications error', error);
      return false;
    }
  }

  addShowedNotificationId(notificationId: string | undefined) {
    if (!notificationId) {
      return;
    }
    this.showedNotificationIds.push(notificationId);
    this.showedNotificationIds = uniq(this.showedNotificationIds.slice(-100));
  }

  @backgroundMethod()
  async requestPermission(): Promise<INotificationPermissionDetail> {
    const result = await (
      await this.getNotificationProvider()
    ).requestPermission();
    defaultLogger.notification.common.requestPermission(result);
    return result;
  }

  @backgroundMethod()
  async getPermission(): Promise<INotificationPermissionDetail> {
    const result = await this.getPermissionWithoutLog();
    defaultLogger.notification.common.getPermission(result);
    return result;
  }

  @backgroundMethod()
  async getPermissionWithoutLog(): Promise<INotificationPermissionDetail> {
    const result = await (await this.getNotificationProvider()).getPermission();
    return result;
  }

  @backgroundMethod()
  async openPermissionSettings() {
    return (await this.getNotificationProvider()).openPermissionSettings();
  }

  @backgroundMethod()
  @toastIfError()
  async enableNotificationPermissions() {
    let permission = await this.requestPermission();
    await timerUtils.wait(600);
    if (permission.permission === ENotificationPermission.granted) {
      return permission;
    }

    permission = await this.getPermission();
    if (permission.permission === ENotificationPermission.granted) {
      return permission;
    }

    if (!permission.isSupported) {
      throw new OneKeyLocalError(
        'Notification is not supported on your device',
      );
    }

    // TODO desktop linux,windows support
    // TODO desktop mas,standalone prod support
    await this.openPermissionSettings();
    return this.getPermission();
  }

  notificationPermissionRecoveryTestScenario =
    ENotificationPermissionRecoveryTestScenario.real;

  private notificationPermissionRecoveryCheckSequence = 0;

  private getNotificationPermissionRecoveryTestData():
    | {
        permissionDetail: INotificationPermissionDetail | undefined;
        pushEnabled: boolean | undefined;
        queryFailed: boolean;
      }
    | undefined {
    switch (this.notificationPermissionRecoveryTestScenario) {
      case ENotificationPermissionRecoveryTestScenario.pushOnGranted:
        return {
          permissionDetail: {
            isSupported: true,
            permission: ENotificationPermission.granted,
          },
          pushEnabled: true,
          queryFailed: false,
        };
      case ENotificationPermissionRecoveryTestScenario.pushOnDefault:
        return {
          permissionDetail: {
            isSupported: true,
            permission: ENotificationPermission.default,
          },
          pushEnabled: true,
          queryFailed: false,
        };
      case ENotificationPermissionRecoveryTestScenario.pushOnDenied:
        return {
          permissionDetail: {
            isSupported: true,
            permission: ENotificationPermission.denied,
          },
          pushEnabled: true,
          queryFailed: false,
        };
      case ENotificationPermissionRecoveryTestScenario.pushOff:
        return {
          permissionDetail: {
            isSupported: true,
            permission: ENotificationPermission.granted,
          },
          pushEnabled: false,
          queryFailed: false,
        };
      case ENotificationPermissionRecoveryTestScenario.unsupported:
        return {
          permissionDetail: {
            isSupported: false,
            permission: ENotificationPermission.default,
          },
          pushEnabled: true,
          queryFailed: false,
        };
      case ENotificationPermissionRecoveryTestScenario.queryFailed:
        return {
          permissionDetail: undefined,
          pushEnabled: undefined,
          queryFailed: true,
        };
      case ENotificationPermissionRecoveryTestScenario.real:
      default:
        return undefined;
    }
  }

  private getNotificationPermissionRecoveryPlatform() {
    if (platformEnv.isNativeIOS) {
      return 'ios' as const;
    }
    if (platformEnv.isNativeAndroid) {
      return 'android' as const;
    }
    return 'other' as const;
  }

  @backgroundMethod()
  async setNotificationPermissionRecoveryTestScenario(
    scenario: ENotificationPermissionRecoveryTestScenario,
  ) {
    this.notificationPermissionRecoveryCheckSequence += 1;
    this.notificationPermissionRecoveryTestScenario = scenario;
    return scenario;
  }

  @backgroundMethod()
  async getNotificationPermissionRecoveryTestScenario() {
    return this.notificationPermissionRecoveryTestScenario;
  }

  @backgroundMethod()
  async resetNotificationPermissionRecoveryState() {
    this.notificationPermissionRecoveryCheckSequence += 1;
    await notificationsAtom.set((value) => ({
      ...value,
      permissionRecoveryDismissedAt: undefined,
      permissionRecoveryLastPermission: undefined,
    }));
  }

  @backgroundMethod()
  async dismissNotificationPermissionRecovery() {
    this.notificationPermissionRecoveryCheckSequence += 1;
    await notificationsAtom.set((value) => ({
      ...value,
      permissionRecoveryDismissedAt: Date.now(),
    }));
  }

  @backgroundMethod()
  async checkNotificationPermissionRecovery({
    source,
    ignoreCooldown = false,
    pushEnabled: pushEnabledSnapshot,
  }: INotificationPermissionRecoveryCheckParams): Promise<INotificationPermissionRecoveryResult> {
    const checkSequence = this.notificationPermissionRecoveryCheckSequence + 1;
    this.notificationPermissionRecoveryCheckSequence = checkSequence;
    const checkedAt = Date.now();
    const testData = this.getNotificationPermissionRecoveryTestData();
    const isTestMode = Boolean(testData);
    let permissionDetail: INotificationPermissionDetail | undefined;
    let pushEnabled: boolean | undefined;
    let isServerSettingsAvailable = false;
    let queryFailed = false;

    if (testData) {
      permissionDetail = testData.permissionDetail;
      pushEnabled = testData.pushEnabled;
      queryFailed = testData.queryFailed;
      isServerSettingsAvailable = !queryFailed;
    } else if (platformEnv.isNative) {
      try {
        const permissionPromise = this.getPermissionWithoutLog();
        if (pushEnabledSnapshot === undefined) {
          const [serverSettings, permission] = await Promise.all([
            this.fetchServerNotificationSettingsWithCache(),
            permissionPromise,
          ]);
          permissionDetail = permission;
          pushEnabled = serverSettings?.pushEnabled;
          isServerSettingsAvailable = Boolean(serverSettings);
        } else {
          permissionDetail = await permissionPromise;
          pushEnabled = pushEnabledSnapshot;
          isServerSettingsAvailable = true;
        }
      } catch {
        queryFailed = true;
      }
    }

    const notificationState = await notificationsAtom.get();
    const previousPermission =
      notificationState.permissionRecoveryLastPermission;
    const currentPermission = permissionDetail?.permission;
    const stateTransition = buildNotificationPermissionRecoveryStateTransition({
      currentPermission,
      dismissedAt: notificationState.permissionRecoveryDismissedAt,
      isTestMode,
      previousPermission,
      pushEnabled,
    });
    const result = buildNotificationPermissionRecoveryResult({
      checkedAt,
      dismissedAt: stateTransition.dismissedAtForCheck,
      ignoreCooldown,
      isNative: Boolean(platformEnv.isNative),
      isServerSettingsAvailable,
      isTestMode,
      permissionDetail,
      pushEnabled,
      queryFailed,
    });
    let registrationFailed = false;

    if (
      !queryFailed &&
      currentPermission &&
      checkSequence === this.notificationPermissionRecoveryCheckSequence
    ) {
      if (stateTransition.shouldRegisterClient) {
        try {
          await this.registerClientWithOverrideAllAccountsImmediate();
        } catch {
          registrationFailed = true;
        }
      }

      await notificationsAtom.set((value) => {
        if (
          checkSequence !== this.notificationPermissionRecoveryCheckSequence
        ) {
          return value;
        }
        return perfUtils.buildNewValueIfChanged(value, {
          ...value,
          permissionRecoveryDismissedAt: stateTransition.nextDismissedAt,
          permissionRecoveryLastPermission:
            resolveNotificationPermissionRecoveryLastPermission({
              currentPermission,
              previousPermission,
              registrationFailed,
            }),
        });
      });
    }

    defaultLogger.notification.common.permissionRecoveryCheck({
      ...result,
      platform: this.getNotificationPermissionRecoveryPlatform(),
      registrationFailed,
      source,
    });
    return result;
  }

  @backgroundMethod()
  @toastIfError()
  async recoverNotificationPermission(): Promise<INotificationPermissionRecoveryActionResult> {
    this.notificationPermissionRecoveryCheckSequence += 1;
    const testData = this.getNotificationPermissionRecoveryTestData();
    const isTestMode = Boolean(testData);
    let permissionDetail = testData
      ? (testData.permissionDetail ?? {
          isSupported: false,
          permission: ENotificationPermission.default,
        })
      : await this.getPermissionWithoutLog();
    const permissionBefore = permissionDetail.permission;
    let action = ENotificationPermissionRecoveryAction.none;

    if (permissionBefore === ENotificationPermission.default) {
      action = ENotificationPermissionRecoveryAction.requestPermission;
      if (isTestMode) {
        this.notificationPermissionRecoveryTestScenario =
          ENotificationPermissionRecoveryTestScenario.pushOnGranted;
        permissionDetail = {
          isSupported: true,
          permission: ENotificationPermission.granted,
        };
      } else {
        permissionDetail = await this.requestPermission();
      }
    } else if (permissionBefore === ENotificationPermission.denied) {
      action = ENotificationPermissionRecoveryAction.openSettings;
      if (!isTestMode) {
        await this.openPermissionSettings();
      }
    }

    const result = {
      action,
      isSupported: permissionDetail.isSupported,
      isTestMode,
      permission: permissionDetail.permission,
    };
    defaultLogger.notification.common.permissionRecoveryAction({
      ...result,
      permissionBefore,
      platform: this.getNotificationPermissionRecoveryPlatform(),
    });
    return result;
  }

  desktopNotificationCache: {
    [notificationId: string]: Notification;
  } = {};

  clearDesktopNotificationCacheTimer: ReturnType<typeof setTimeout> | undefined;

  @backgroundMethod()
  async showNotification(
    params: INotificationShowParams,
  ): Promise<INotificationShowResult> {
    (await this.getNotificationProvider()).fixShowParams(params);
    const result = await (
      await this.getNotificationProvider()
    ).showNotification(params);
    // delete non-serializable field
    if (result && result?.desktopNotification && result?.notificationId) {
      this.desktopNotificationCache[result.notificationId] =
        result.desktopNotification;
      delete result?.desktopNotification;
      clearTimeout(this.clearDesktopNotificationCacheTimer);
      this.clearDesktopNotificationCacheTimer = setTimeout(
        () => {
          this.desktopNotificationCache = {};
        },
        timerUtils.getTimeDurationMs({ minute: 3 }),
      );
    }
    return result;
  }

  @backgroundMethod()
  async removeNotification(params: INotificationRemoveParams) {
    if (params.notificationId) {
      params.desktopNotification =
        params.desktopNotification ||
        this.desktopNotificationCache[params.notificationId];
    }
    return (await this.getNotificationProvider()).removeNotification(params);
  }

  @backgroundMethod()
  async setBadge(params: INotificationSetBadgeParams) {
    await this.setBadgeDebounced(params);
  }

  setBadgeDebounced = debounce(
    async (params: INotificationSetBadgeParams) => {
      defaultLogger.notification.common.setBadge(params);
      await notificationsAtom.set((v) =>
        perfUtils.buildNewValueIfChanged(v, {
          ...v,
          badge: params.count ?? undefined,
        }),
      );
      await (await this.getNotificationProvider()).setBadge(params);
    },
    600,
    {
      leading: false,
      trailing: true,
    },
  );

  @backgroundMethod()
  async clearBadge() {
    await this.setBadge({ count: null });
    defaultLogger.notification.common.clearBadge();
  }

  // only call this method when app start
  @backgroundMethod()
  async clearBadgeWhenAppStart() {
    // clear badge on app start is disabled currently,
    // because NotificationMessageCenter will handle badge clear
    // return this.clearBadge();
  }

  @backgroundMethod()
  async increaseLocalBadgeCount() {
    const { badge } = await notificationsAtom.get();
    const newBadgeCount = (badge || 0) + 1;
    await this.setBadge({ count: newBadgeCount });
  }

  @backgroundMethod()
  async increaseBadgeCountWhenNotificationReceived(
    messageInfo: INotificationPushMessageInfo,
  ) {
    let shouldSyncBadgeFromServer = false;
    if (messageInfo.badge) {
      const badgeNum = parseInt(messageInfo.badge, 10);
      if (!Number.isNaN(badgeNum)) {
        shouldSyncBadgeFromServer = true;
        setTimeout(() => {
          void this.setBadge({ count: badgeNum });
        }, 0);
      }
    }

    if (!shouldSyncBadgeFromServer) {
      void this.increaseLocalBadgeCount();
    }
  }

  convertToSyncAccounts = async ({
    dbAccounts,
    notificationWallets,
  }: {
    dbAccounts: IDBAccount[];
    notificationWallets?: IDBWallet[] | undefined;
  }) => {
    if (!notificationWallets) {
      // eslint-disable-next-line no-param-reassign
      notificationWallets = await this.getNotificationWalletsWithAccounts();
    }

    const { supportNetworksFiltered } = await this.getServerSettingsWithCache();

    await this.fixAccountActivityNotificationSettings({ notificationWallets });

    defaultLogger.notification.common.consoleLog('supportNetworksFiltered', {
      supportNetworksFiltered: supportNetworksFiltered.length,
      dbAccounts: dbAccounts.length,
    });

    const syncAccounts: INotificationPushSyncAccount[] = [];

    const notificationSettingsRawData =
      await this.backgroundApi.simpleDb.notificationSettings.getRawData();

    // Bot wallets must not occupy notification quota.
    const filteredDbAccounts = dbAccounts.filter(
      (account) => !accountUtils.isBotAccount({ accountId: account.id }),
    );

    for (const account of filteredDbAccounts) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.id,
      });
      const isEnabled =
        await this.backgroundApi.simpleDb.notificationSettings.isAccountActivityEnabled(
          {
            notificationSettingsRawData,
            walletId,
            accountId: account.id,
            indexedAccountId: account.indexedAccountId,
          },
        );
      if (isEnabled) {
        const networks = supportNetworksFiltered.filter(
          (item) =>
            item.impl === account.impl ||
            item.networkId === account.createAtNetwork,
        );
        for (const network of networks) {
          let networkAccount: INetworkAccount | undefined;
          try {
            networkAccount = await this.backgroundApi.serviceAccount.getAccount(
              {
                accountId: account.id,
                networkId: network.networkId,
                dbAccount: account,
              },
            );
          } catch (_error) {
            //
          }
          if (networkAccount?.addressDetail?.displayAddress) {
            let networkId: string | undefined = network.networkId;
            let networkImpl: string | undefined;
            if (network.impl === IMPL_EVM) {
              networkImpl = IMPL_EVM;
              networkId = undefined;
            }

            const walletName = this.getNotificationWalletName({
              notificationWallets,
              walletId,
            });

            const acc: INotificationPushSyncAccount = {
              networkId,
              networkImpl,
              accountAddress: networkAccount.addressDetail.displayAddress,
              accountId: networkAccount.id,
              accountName: walletName
                ? `${walletName} / ${networkAccount.name}`
                : networkAccount.name,
            };
            syncAccounts.push(acc);
          }
        }
      }
    }

    defaultLogger.notification.common.consoleLog('convertToSyncAccounts', {
      syncAccounts: syncAccounts.length,
      supportNetworksFiltered: supportNetworksFiltered.length,
    });
    return { syncAccounts, supportNetworksFiltered };
  };

  @backgroundMethod()
  async buildSyncAccounts({ accountIds }: { accountIds?: string[] }): Promise<{
    syncAccounts: INotificationPushSyncAccount[];
  }> {
    let dbAccounts: IDBAccount[] = [];

    const result = await this.backgroundApi.serviceAccount.getAllAccounts({
      ids: accountIds,
      filterRemoved: true,
    });
    dbAccounts = result.accounts;

    const notificationWallets = await this.getNotificationWalletsWithAccounts({
      allIndexedAccounts: result.allIndexedAccounts,
      allWallets: result.allWallets,
      allDevices: result.allDevices,
    });

    // accountIds is undefined means sync all accounts
    if (!accountIds) {
      void this.backgroundApi.serviceAppCleanup.cleanup({
        accountsRemoved: result.accountsRemoved,
        indexedAccountsRemoved: result.indexedAccountsRemoved,
      });
    }

    const { syncAccounts } = await this.convertToSyncAccounts({
      dbAccounts,
      notificationWallets,
    });

    return {
      syncAccounts,
    };
  }

  appendAccountsCache: IDBAccount[] = [];

  _registerClientWithAppendAccountsByCache = debounce(
    async () => {
      const { syncAccounts } = await this.convertToSyncAccounts({
        dbAccounts: [...this.appendAccountsCache],
      });
      this.appendAccountsCache = [];
      await this.registerClient({
        client: this.pushClient,
        syncMethod: ENotificationPushSyncMethod.append,
        syncAccounts,
      });
    },
    5000,
    {
      leading: false,
      trailing: true,
    },
  );

  @backgroundMethod()
  async registerClientWithAppendAccounts({
    dbAccounts,
  }: {
    dbAccounts: IDBAccount[];
  }) {
    this.appendAccountsCache = [...this.appendAccountsCache, ...dbAccounts];
    return this._registerClientWithAppendAccountsByCache();
  }

  @backgroundMethod()
  async updateClientBasicAppInfo() {
    // update client basic app info: locale, currencyInfo, hideValue
    await this.registerClient({
      client: this.pushClient,
      syncMethod: ENotificationPushSyncMethod.append,
      syncAccounts: [],
    });
  }

  @backgroundMethod()
  async updateClientBasicAppInfoDebounced() {
    return this._updateClientBasicAppInfoDebounced();
  }

  _updateClientBasicAppInfoDebounced = debounce(
    async () => {
      await this.updateClientBasicAppInfo();
    },
    3000,
    {
      leading: false,
      trailing: true,
    },
  );

  private async _registerClientWithOverrideAllAccountsCore() {
    console.log('registerClientWithOverrideAllAccountsCore');
    await timerUtils.wait(0);
    await this.registerClientWithSyncAccounts({
      syncMethod: ENotificationPushSyncMethod.override,
    });
    await notificationsAtom.set((v) =>
      perfUtils.buildNewValueIfChanged(v, {
        ...v,
        lastRegisterTime: Date.now(),
      }),
    );
  }

  @backgroundMethod()
  registerClientWithOverrideAllAccounts() {
    return this._registerClientWithOverrideAllAccountsDebounced();
  }

  @backgroundMethod()
  registerClientWithOverrideAllAccountsImmediate() {
    return this._registerClientWithOverrideAllAccountsCore();
  }

  @backgroundMethod()
  async getNotificationWalletsWithAccounts({
    allIndexedAccounts,
    allWallets,
    allDevices,
    resolveOthersWalletAccountsAddress,
  }: {
    allIndexedAccounts?: IDBIndexedAccount[] | undefined;
    allWallets?: IDBWallet[] | undefined;
    allDevices?: IDBDevice[] | undefined;
    resolveOthersWalletAccountsAddress?: boolean;
  } = {}) {
    const result = await this.backgroundApi.serviceAccount.getWallets({
      nestedHiddenWallets: true,
      ignoreEmptySingletonWalletAccounts: true,
      includingAccounts: true,
      allIndexedAccounts,
      allWallets,
      allDevices,
    });
    // Bot wallets must not occupy notification quota.
    const wallets = result.wallets.filter(
      (wallet) => !accountUtils.isBotWallet({ walletId: wallet.id }),
    );
    if (resolveOthersWalletAccountsAddress) {
      // Variant-address accounts (cosmos/dot/cfx/fil) keep db `address` empty,
      // resolve network address by the same path as the account selector,
      // so that UI consumers can render address-based avatars
      await Promise.all(
        wallets.map(async (wallet) => {
          if (
            accountUtils.isOthersWallet({ walletId: wallet.id }) &&
            wallet.dbAccounts?.length
          ) {
            const { accounts } =
              await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet(
                {
                  walletId: wallet.id as IDBWalletIdSingleton,
                },
              );
            wallet.dbAccounts = accounts;
          }
        }),
      );
    }
    return wallets;
  }

  getNotificationWalletName({
    notificationWallets,
    walletId,
  }: {
    notificationWallets: IDBWallet[];
    walletId: string;
  }) {
    for (const wallet of notificationWallets) {
      if (wallet.id === walletId) {
        return wallet.name;
      }
      if (wallet.hiddenWallets) {
        for (const hiddenWallet of wallet.hiddenWallets) {
          if (hiddenWallet.id === walletId) {
            return hiddenWallet.name;
          }
        }
      }
    }
    return '';
  }

  @backgroundMethod()
  async fixAccountActivityNotificationSettings({
    notificationWallets,
  }: {
    notificationWallets?: IDBWallet[] | undefined;
  } = {}) {
    if (!notificationWallets) {
      // eslint-disable-next-line no-param-reassign
      notificationWallets = await this.getNotificationWalletsWithAccounts();
    }

    const maxAccountCount =
      (await notificationsAtom.get()).maxAccountCount ??
      NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT;

    const isPrime = await primePersistAtom.get();
    const isPrimeActive = isPrime?.primeSubscription?.isActive;

    const settings =
      await this.backgroundApi.simpleDb.notificationSettings.getRawData();

    const originalAccountActivity = cloneDeep(settings?.accountActivity ?? {});
    const currentAccountActivity = cloneDeep(settings?.accountActivity ?? {});
    if (
      isPrimeActive &&
      settings?.primeBackupAccountActivity &&
      maxAccountCount > NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT
    ) {
      // merge oldAccountActivity with settings?.primeBackupAccountActivity
      // Logic: either value being true results in true, only when both are false does the result become false
      Object.entries(settings.primeBackupAccountActivity).forEach(
        ([walletId, primeWalletData]) => {
          if (primeWalletData) {
            const originalWalletData:
              | {
                  enabled: boolean | undefined;
                  accounts: {
                    [accountId: string]: {
                      enabled: boolean | undefined;
                    };
                  };
                }
              | undefined = originalAccountActivity[walletId];

            // Merge wallet enabled: true if either is true
            const mergedWalletEnabled = Boolean(
              primeWalletData.enabled || originalWalletData?.enabled,
            );

            currentAccountActivity[walletId] = {
              enabled: mergedWalletEnabled,
              accounts: {
                ...originalWalletData?.accounts,
              },
            };

            // Merge accounts
            if (primeWalletData.accounts) {
              Object.entries(primeWalletData.accounts).forEach(
                ([accountId, primeAccountData]) => {
                  if (primeAccountData) {
                    const originalAccountData:
                      | {
                          enabled: boolean | undefined;
                        }
                      | undefined = originalWalletData?.accounts?.[accountId];

                    // Merge account enabled: true if either is true
                    const mergedAccountEnabled = Boolean(
                      primeAccountData.enabled || originalAccountData?.enabled,
                    );

                    currentAccountActivity[walletId].accounts[accountId] = {
                      enabled: mergedAccountEnabled,
                    };
                  }
                },
              );
            }
          }
        },
      );
    }

    const accountActivity = this.rebuildAccountActivity({
      notificationWallets,
      maxAccountCount,
      currentAccountActivity,
      settings,
    });
    await this.saveAccountActivityNotificationSettings(accountActivity);
  }

  rebuildAccountActivity({
    notificationWallets,
    maxAccountCount,
    currentAccountActivity,
    settings,
  }: {
    notificationWallets: IDBWallet[];
    maxAccountCount: number;
    currentAccountActivity: IAccountActivityNotificationSettings;
    settings: ISimpleDbNotificationSettings | null | undefined;
  }) {
    const accountActivity: IAccountActivityNotificationSettings = {};

    const allNotificationWallets = notificationWallets.flatMap((wallet) => [
      wallet,
      ...(wallet.hiddenWallets || []),
    ]);
    // Reserve quota only for enabled accounts that still exist, including
    // settings restored from the Prime backup.
    const currentEnabledAccountCount = allNotificationWallets.reduce(
      (count, wallet) => {
        const walletSettings = currentAccountActivity[wallet.id];
        if (!walletSettings || walletSettings.enabled === false) {
          return count;
        }
        return (
          count +
          (wallet.dbAccounts || wallet.dbIndexedAccounts || []).filter(
            (account) =>
              walletSettings.accounts?.[account.id]?.enabled === true,
          ).length
        );
      },
      0,
    );

    let totalEnabledCount = 0;
    let newlyEnabledAccountCount = 0;
    const isInit = !settings?.accountActivity;
    const updateWalletAccountActivity = ({
      wallet,
      skipDisabledAccounts,
      oldAccountActivity,
    }: {
      wallet: IDBWallet;
      skipDisabledAccounts?: boolean;
      oldAccountActivity: IAccountActivityNotificationSettings;
    }) => {
      accountActivity[wallet.id] = {
        enabled: oldAccountActivity[wallet.id]?.enabled ?? false,
        accounts: {},
      };
      let enabledCountInWallet = 0;
      const disableAccount = (account: IDBAccount | IDBIndexedAccount) => {
        if (skipDisabledAccounts) {
          return;
        }
        accountActivity[wallet.id].accounts[account.id] = {
          enabled: false,
        };
      };
      const enableAccount = (account: IDBAccount | IDBIndexedAccount) => {
        if (totalEnabledCount < maxAccountCount) {
          accountActivity[wallet.id].accounts[account.id] = {
            enabled: true,
          };
          totalEnabledCount += 1;
          if (
            oldAccountActivity[wallet.id]?.accounts?.[account.id]?.enabled ===
            undefined
          ) {
            newlyEnabledAccountCount += 1;
          }
          enabledCountInWallet += 1;
          accountActivity[wallet.id].enabled = true;
        } else {
          disableAccount(account);
        }
      };

      for (const account of wallet.dbAccounts ||
        wallet.dbIndexedAccounts ||
        []) {
        if (isInit) {
          enableAccount(account);
        } else {
          const isWalletEnabled =
            oldAccountActivity?.[wallet.id]?.enabled === true ||
            oldAccountActivity?.[wallet.id]?.enabled === undefined;
          const isAccountEnabledUndefined =
            oldAccountActivity?.[wallet.id]?.accounts?.[account.id]?.enabled ===
            undefined;
          const isAccountEnabled =
            oldAccountActivity?.[wallet.id]?.accounts?.[account.id]?.enabled ===
              true || isAccountEnabledUndefined;

          if (!isWalletEnabled) {
            // Keep selections without consuming quota while the wallet is disabled.
            accountActivity[wallet.id].accounts[account.id] = {
              enabled:
                oldAccountActivity[wallet.id]?.accounts?.[account.id]
                  ?.enabled ?? false,
            };
          } else if (isAccountEnabled) {
            if (
              isAccountEnabledUndefined &&
              currentEnabledAccountCount + newlyEnabledAccountCount >=
                maxAccountCount
            ) {
              disableAccount(account);
            } else {
              enableAccount(account);
            }
          } else {
            disableAccount(account);
          }
        }
      }
      if (accountActivity?.[wallet.id]?.enabled === undefined) {
        const newEnabled = enabledCountInWallet > 0;
        if (!newEnabled) {
          if (!skipDisabledAccounts) {
            accountActivity[wallet.id].enabled = false;
          }
        } else {
          accountActivity[wallet.id].enabled = true;
        }
      }
      if (enabledCountInWallet === 0 && !skipDisabledAccounts) {
        accountActivity[wallet.id].enabled = false;
      }
    };
    for (const wallet of allNotificationWallets) {
      updateWalletAccountActivity({
        wallet,
        oldAccountActivity: currentAccountActivity,
      });
    }

    return accountActivity;
  }

  @backgroundMethod()
  async saveAccountActivityNotificationSettings(
    accountActivity: IAccountActivityNotificationSettings | undefined,
  ) {
    await this.backgroundApi.simpleDb.notificationSettings.saveAccountActivityNotificationSettings(
      accountActivity,
    );
    await notificationsAtom.set((v) =>
      perfUtils.buildNewValueIfChanged(v, {
        ...v,
        lastSettingsUpdateTime: Date.now(),
      }),
    );
  }

  _registerClientWithOverrideAllAccountsDebounced = debounce(
    async () => {
      await this._registerClientWithOverrideAllAccountsCore();
    },
    5000,
    {
      leading: false,
      trailing: true,
    },
  );

  @backgroundMethod()
  async registerClientWithSyncAccounts(params: {
    syncMethod: ENotificationPushSyncMethod;
    syncAccountIds?: string[];
  }) {
    const { syncMethod, syncAccountIds } = params;
    let syncAccounts: INotificationPushSyncAccount[] = [];

    if (
      syncMethod === ENotificationPushSyncMethod.override ||
      syncAccountIds?.length
    ) {
      ({ syncAccounts } = await this.buildSyncAccounts({
        accountIds:
          syncMethod === ENotificationPushSyncMethod.override
            ? undefined
            : syncAccountIds || [],
      }));
      defaultLogger.notification.common.consoleLog(
        'registerClientWithSyncAccounts - buildSyncAccounts result',
        syncAccounts.length,
      );
    }

    return this.registerClient({
      client: this.pushClient,
      syncMethod,
      syncAccounts,
    });
  }

  @backgroundMethod()
  async registerClientDaily() {
    const { lastRegisterTime } = await notificationsAtom.get();
    if (
      lastRegisterTime &&
      Date.now() - lastRegisterTime <
        timerUtils.getTimeDurationMs({
          hour: 24,
        })
    ) {
      return;
    }
    void (await this.getNotificationProvider()).clearNotificationCache();
    await this.registerClientWithOverrideAllAccounts();
    await this._syncWatchlistTokensToServerCore();
  }

  @backgroundMethod()
  async syncWatchlistTokensToServer() {
    return this._syncWatchlistTokensToServerDebounced();
  }

  private _syncWatchlistTokensToServerDebounced = debounce(
    async () => {
      await this._syncWatchlistTokensToServerCore();
    },
    5000,
    {
      leading: false,
      trailing: true,
    },
  );

  private async _syncWatchlistTokensToServerCore() {
    const tokens =
      await this.backgroundApi.serviceMarketV2.buildWatchlistTokensForNotification();

    defaultLogger.notification.common.consoleLog(
      'syncWatchlistTokensToServer',
      { tokenCount: tokens.length },
    );

    const client = await this.getClient(EServiceEndpointEnum.Notification);
    await client.post('/notification/v1/watchlist/tokens', {
      tokens,
    });
  }

  async buildKeylessSignatureHeaderForRegister({
    params,
  }: {
    params: INotificationPushRegisterParams;
  }): Promise<string | undefined> {
    if (
      (await this.backgroundApi.servicePrimeCloudSync.getActiveSyncMode()) !==
      ECloudSyncMode.Keyless
    ) {
      return undefined;
    }

    const auth =
      await this.backgroundApi.servicePrimeCloudSync.getKeylessSyncAuth({
        postData: params,
      });
    return auth?.signatureHeader;
  }

  @backgroundMethod()
  async registerClient(params: INotificationPushRegisterParams) {
    try {
      const settings = await settingsPersistAtom.get();
      defaultLogger.notification.common.registerClient(
        params,
        null,
        settings.instanceId,
      );
      const client = await this.getClient(EServiceEndpointEnum.Notification);
      const signatureHeader = await this.buildKeylessSignatureHeaderForRegister(
        { params },
      );
      const result = await client.post<
        IApiClientResponse<{
          badges: number;
          created: number;
          removed: number;
        }>
      >('/notification/v1/account/register', params, {
        headers: signatureHeader
          ? {
              [KEYLESS_SYNC_SIGNATURE_HEADER]: signatureHeader,
            }
          : undefined,
      });
      defaultLogger.notification.common.registerClient(
        params,
        result.data,
        settings.instanceId,
      );

      const badge = result?.data?.data?.badges;
      if (isNumber(badge)) {
        void this.setBadge({ count: badge });
      }

      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return result.data;
    } catch (error) {
      await notificationsAtom.set((v) =>
        perfUtils.buildNewValueIfChanged(v, {
          ...v,
          lastRegisterTime: undefined,
        }),
      );
      throw error;
    }
  }

  @backgroundMethod()
  async unregisterClient({ signal }: { signal?: AbortSignal } = {}) {
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    if (signal?.aborted) return;
    await client.post(
      '/notification/v1/account/unregister',
      {
        client: this.pushClient,
      },
      { signal },
    );
  }

  @backgroundMethod()
  async ackNotificationMessage(params: INotificationPushMessageAckParams) {
    let isWebSocketAckSuccess = false;
    const webSocketProvider = (await this.getNotificationProvider())
      ?.webSocketProvider;
    if (webSocketProvider) {
      isWebSocketAckSuccess = await webSocketProvider?.ackMessage(params);
    }

    if (!isWebSocketAckSuccess && params.msgId) {
      const client = await this.getClient(EServiceEndpointEnum.Notification);
      await client.post('/notification/v1/message/ack', {
        msgId: params.msgId,
        action: params.action,
      });
    }

    defaultLogger.notification.common.ackNotificationMessage(
      { action: params.action },
      isWebSocketAckSuccess ? 'webSocket' : 'http',
    );

    if (
      params.msgId &&
      params.action === ENotificationPushMessageAckAction.readed
    ) {
      // readed action may change badge, should refresh badge from server
      void this.refreshBadgeFromServer().catch(() => {
        defaultLogger.notification.common.notificationClicked(
          'provider',
          'ackFailed',
        );
      });
      await notificationsReadedAtom.set((v) => ({
        ...v,
        [params.msgId as string]: true,
      }));
    }
  }

  async saveMaxAccountCount({
    serverSettings,
  }: {
    serverSettings: INotificationPushSettings;
  }) {
    const oldMaxAccountCount = (await notificationsAtom.get())?.maxAccountCount;

    // serverSettings.maxAccount = 30;

    // eslint-disable-next-line prefer-const
    let maxAccountCount =
      serverSettings.maxAccount ??
      NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT;

    const primeUserInfo = await primePersistAtom.get();
    if (primeUserInfo?.primeSubscription?.isActive) {
      // debugger;
      // maxAccountCount = Math.max(maxAccountCount, 100);
    }

    await notificationsAtom.set((v) => {
      // The notice names the limit, so a different limit is worth telling
      // again, including one that comes back after another.
      const limitChanged =
        (v.maxAccountCount ??
          NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT) !==
        maxAccountCount;
      return perfUtils.buildNewValueIfChanged(v, {
        ...v,
        maxAccountCount,
        ...(limitChanged ? { accountLimitAlertDismissedFor: undefined } : {}),
      });
    });

    if ((maxAccountCount ?? 0) < (oldMaxAccountCount ?? 0)) {
      await this.backgroundApi.simpleDb.notificationSettings.backupPrimeAccountActivityNotificationSettings();
    }

    console.log('saveMaxAccountCount', {
      oldMaxAccountCount,
      maxAccountCount,
    });
  }

  @backgroundMethod()
  async dismissAccountLimitAlert({
    maxAccountCount,
  }: {
    maxAccountCount: number;
  }) {
    // Recorded here rather than from the UI's copy of the atom: that copy may
    // still hold a limit the background has since replaced, and writing it would
    // put the old limit back. A close from a notice naming a replaced limit is
    // dropped, so it can't hide that limit's notice if the limit comes back.
    await notificationsAtom.set((v) =>
      (v.maxAccountCount ??
        NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT) ===
      maxAccountCount
        ? { ...v, accountLimitAlertDismissedFor: maxAccountCount }
        : v,
    );
  }

  @backgroundMethod()
  async clearServerSettingsCache() {
    await this.getServerSettingsWithCache.clear();
  }

  // TODO clear cache if prime expired, onekeyID logout
  getServerSettingsWithCache = memoizee(
    async () => {
      const serverSettings =
        await this.fetchServerNotificationSettingsWithoutToast();

      let supportNetworks:
        | {
            networkId: string;
            impl: string;
            chainId: string;
          }[]
        | undefined;
      if (serverSettings.supportedNetworks) {
        supportNetworks = serverSettings.supportedNetworks;
      } else {
        // /notification/v1/config/supported-networks
        const client = await this.getClient(EServiceEndpointEnum.Notification);
        const result = await client.get<
          IApiClientResponse<
            {
              networkId: string;
              impl: string;
              chainId: string;
            }[]
          >
        >('/notification/v1/config/supported-networks');

        supportNetworks = result?.data?.data ?? [];
      }

      await this.saveMaxAccountCount({ serverSettings });

      const supportNetworksFiltered = uniqBy(supportNetworks, (item) => {
        if (item.impl === IMPL_EVM) {
          return item.impl;
        }
        return item.networkId;
      });
      return { supportNetworksFiltered, serverSettings };
    },
    {
      maxAge: timerUtils.getTimeDurationMs({
        hour: 1,
      }),
      promise: true,
    },
  );

  @backgroundMethod()
  @toastIfError()
  async fetchMessageList(
    topicTypes?: ENotificationPushTopicTypes[],
  ): Promise<INotificationPushMessageListItem[]> {
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    const result = await client.post<
      IApiClientResponse<INotificationPushMessageListItem[]>
    >('/notification/v1/message/list', topicTypes ? { topicTypes } : undefined);
    const data = result?.data?.data || [];
    return data;
  }

  @backgroundMethod()
  @toastIfError()
  async markNotificationReadAll() {
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    const result = await client.post<
      IApiClientResponse<{
        updated: number;
      }>
    >('/notification/v1/message/read-all');

    setTimeout(() => {
      void this.clearBadge();
    });
    // await timerUtils.wait(5000);
    return result?.data?.data;
  }

  @backgroundMethod()
  async refreshBadgeFromServer() {
    await this.refreshBadgeFromServerDebounced();
  }

  refreshBadgeFromServerDebounced = debounce(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Notification);
      const result = await client.get<IApiClientResponse<number>>(
        '/notification/v1/message/badges',
      );
      const badge = result?.data?.data;
      if (isNumber(badge)) {
        await this.setBadge({ count: badge });
      }
    },
    600,
    {
      leading: false,
      trailing: true,
    },
  );

  private async fetchServerNotificationSettingsWithoutToast() {
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    const result = await client.post<
      IApiClientResponse<INotificationPushSettings>
    >('/notification/v1/config/query');
    return result?.data?.data;
  }

  @backgroundMethod()
  @toastIfError()
  async fetchServerNotificationSettings() {
    return this.fetchServerNotificationSettingsWithoutToast();
  }

  @backgroundMethod()
  async fetchServerNotificationSettingsWithCache(): Promise<INotificationPushSettings> {
    const { serverSettings } = await this.getServerSettingsWithCache();
    return serverSettings;
  }

  // Only the switches that changed. Without `partialUpdate` the server treats
  // the call as an older client and ignores the split category switches. Each
  // write carries only its own change, so an earlier one is never cancelled.
  @backgroundMethod()
  @toastIfError()
  async updateServerNotificationSettings(
    patch: INotificationPushSettingsPatch,
  ) {
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    const result = await client.post<
      IApiClientResponse<INotificationPushSettings>
    >('/notification/v1/config/update', { ...patch, partialUpdate: true });
    if (result?.data?.data?.pushEnabled) {
      void this.registerClientWithOverrideAllAccounts();
    }
    await this.clearServerSettingsCache();
    await notificationsAtom.set((v) =>
      perfUtils.buildNewValueIfChanged(v, {
        ...v,
        lastSettingsUpdateTime: Date.now(),
      }),
    );
    return result?.data?.data;
  }

  @backgroundMethod()
  async blockNotificationForTxId({
    networkId,
    tx,
  }: {
    networkId: string;
    tx: string;
  }) {
    if (platformEnv.isExtension) {
      return;
    }
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    const params = {
      networkId,
      tx,
    };
    await client.post<IApiClientResponse<INotificationPushSettings>>(
      '/notification/v1/message/block-tx',
      params,
    );
  }

  @backgroundMethod()
  async notifyHyperliquidAccountBind({
    signerAddress,
    action,
    nonce,
    signature,
    accountId,
    accountName,
  }: {
    signerAddress: string;
    action: {
      type: string;
      signatureChainId: string;
      hyperliquidChain: string;
      agentAddress: string;
      agentName: string;
      nonce: number;
    };
    nonce: number;
    signature: IHyperLiquidSignatureRSV;
    accountId?: string;
    accountName?: string;
  }) {
    if (!signerAddress) {
      return;
    }
    const client = await this.getClient(EServiceEndpointEnum.Notification);
    await client.post('/notification/v1/hyperliquid-account/bind', {
      signerAddress,
      action,
      nonce,
      signature,
      accountId,
      accountName,
    });
  }

  @backgroundMethod()
  async pingWebSocket(params: any) {
    const notificationProvider = await this.getNotificationProvider();
    if (notificationProvider?.webSocketProvider) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return notificationProvider.webSocketProvider.ping(params);
    }
    throw new OneKeyLocalError('WebSocket provider not found');
  }
}
