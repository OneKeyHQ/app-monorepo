import type { IDialogShowProps, IKeyOfIcons } from '@onekeyhq/components';

import type { IEndpointInfo } from './endpoint';
import type { CrossEventEmitter } from '@onekeyfe/cross-inpage-provider-core';
import type { Socket } from 'socket.io-client';

export enum ENotificationPermission {
  default = 'default', // unknown, ask
  granted = 'granted',
  denied = 'denied',
}

export type INotificationShowResult = {
  notificationId: string | undefined;
  desktopNotification?: Notification;
};
export type INotificationShowParams = {
  // swapTxid?: string;
  notificationId?: string;
  icon?: string; // base64 or remote url
  title: string;
  description: string;
  time?: number;

  remotePushMessageInfo?: INotificationPushMessageInfo;

  showByElectronMainProcess?: boolean;
  showByExtUiNotification?: boolean;
};
export type INotificationRemoveParams = {
  notificationId?: string;
  desktopNotification?: Notification;
};
export type INotificationPermissionDetail = {
  permission: ENotificationPermission;
  isSupported: boolean;
};

export enum ENotificationPermissionRecoverySource {
  homeStartup = 'homeStartup',
  appActive = 'appActive',
  settings = 'settings',
  qaManual = 'qaManual',
}

export enum ENotificationPermissionRecoveryReason {
  permissionRequired = 'permissionRequired',
  permissionGranted = 'permissionGranted',
  permissionUnsupported = 'permissionUnsupported',
  pushDisabled = 'pushDisabled',
  cooldown = 'cooldown',
  serverSettingsUnavailable = 'serverSettingsUnavailable',
  queryFailed = 'queryFailed',
  nonNative = 'nonNative',
}

export enum ENotificationPermissionRecoveryAction {
  none = 'none',
  requestPermission = 'requestPermission',
  openSettings = 'openSettings',
}

export enum ENotificationPermissionRecoveryTestScenario {
  real = 'real',
  pushOnGranted = 'pushOnGranted',
  pushOnDefault = 'pushOnDefault',
  pushOnDenied = 'pushOnDenied',
  pushOff = 'pushOff',
  unsupported = 'unsupported',
  queryFailed = 'queryFailed',
}

export type INotificationPermissionRecoveryCheckParams = {
  source: ENotificationPermissionRecoverySource;
  ignoreCooldown?: boolean;
  pushEnabled?: boolean;
};

export type INotificationPermissionRecoveryResult = {
  shouldShow: boolean;
  reason: ENotificationPermissionRecoveryReason;
  permission: ENotificationPermission | undefined;
  isSupported: boolean | undefined;
  pushEnabled: boolean | undefined;
  isTestMode: boolean;
  checkedAt: number;
};

export type INotificationPermissionRecoveryActionResult = {
  action: ENotificationPermissionRecoveryAction;
  permission: ENotificationPermission;
  isSupported: boolean;
  isTestMode: boolean;
};
export type INotificationSetBadgeParams = {
  // null: clear badge
  // undefined: dot badge
  // number: number badge
  count: number | undefined | null;
};

export enum EPushProviderEventNames {
  // socket.io internal events
  // error = 'error',
  // disconnect = 'disconnect',
  // reconnect = 'reconnect',
  // connect = 'connect',
  // connect_error = 'connect_error',
  // notification = 'notification',

  ws_connected = 'ws_connected',
  jpush_connected = 'jpush_connected',

  notification_received = 'notification_received',
  notification_clicked = 'notification_clicked',
  notification_closed = 'notification_closed',
}

export type INotificationClickParams = {
  notificationId: string | undefined;
  params: INotificationShowParams | undefined;
  eventSource?: 'coldStartByNotification' | 'notificationClick';
  webEvent?: Event;
};

export interface IPushProviderEventPayload {
  [EPushProviderEventNames.ws_connected]: {
    socketId: string | undefined;
    socket: Socket | null;
  };
  [EPushProviderEventNames.jpush_connected]: {
    jpushId: string;
  };
  [EPushProviderEventNames.notification_received]: INotificationPushMessageInfo;
  [EPushProviderEventNames.notification_clicked]: INotificationClickParams;
  [EPushProviderEventNames.notification_closed]: {
    notificationId: string | undefined;
    params: INotificationShowParams | undefined;
    webEvent?: Event;
  };
}

export type INotificationProviderInitParams = {
  eventEmitter: CrossEventEmitter;
  websocketEndpointInfo: IEndpointInfo;
  jpushEndpointInfo: IEndpointInfo;
  instanceId: string;
};

export type INotificationPushClient = {
  instanceId?: string;
  jpushId?: string; // jpush registration id
  socketId?: string; // socket.io id
  apnsId?: string; // apple push notification service id
  wnsId?: string; // windows push notification service id
  webPushId?: string; // web push notification service id
};
export type INotificationPushSyncAccount = {
  networkId: string | undefined;
  networkImpl: string | undefined;
  accountAddress: string;
  accountId: string;
  accountName: string | undefined;
};

// /notification/v1/watchlist/tokens
export type INotificationWatchlistToken = {
  networkId: string;
  tokenAddress: string;
  isNative: boolean;
  symbol: string;
  logoURI: string;
};
export enum ENotificationPushSyncMethod {
  override = 'override',
  append = 'append', // append or replace
}
export enum ENotificationPushTopicTypes {
  all = 'all',
  accountActivity = 'accountActivity',
  coinPriceAlert = 'coinPriceAlert',
  system = 'announcement',
}
// /notification/v1/account/register
// /notification/v1/account/unregister
export type INotificationPushRegisterParams = {
  client: INotificationPushClient;
  syncMethod: ENotificationPushSyncMethod;
  syncAccounts: INotificationPushSyncAccount[];
};
// /notification/v1/config/update
// /notification/v1/config/query
export type INotificationPushSettings = {
  // 2+: the server has the split category switches below and accepts
  // `partialUpdate` writes.
  switchesVersion?: number;
  pushEnabled?: boolean;
  accountActivityPushEnabled?: boolean;
  priceAlertsEnabled?: boolean;
  perpsEnabled?: boolean;
  announcementEnabled?: boolean;
  // Derived by a switchesVersion 2 server as marketUpdates || campaigns.
  dailyUpdateEnabled?: boolean;
  referralEnabled?: boolean;
  serviceNotificationEnabled?: boolean;
  marketUpdatesEnabled?: boolean;
  campaignsEnabled?: boolean;
  maxAccount?: number;
  supportedNetworks?: {
    networkId: string;
    impl: string;
    chainId: string;
  }[];
};
export type INotificationPushToggleKey =
  | 'pushEnabled'
  | 'accountActivityPushEnabled'
  | 'priceAlertsEnabled'
  | 'perpsEnabled'
  | 'announcementEnabled'
  | 'dailyUpdateEnabled'
  | 'referralEnabled'
  | 'serviceNotificationEnabled'
  | 'marketUpdatesEnabled'
  | 'campaignsEnabled';
// /notification/v1/config/update with `partialUpdate: true` (switchesVersion
// 2+): only the switches that changed.
export type INotificationPushSettingsPatch = Partial<
  Record<Exclude<INotificationPushToggleKey, 'dailyUpdateEnabled'>, boolean>
>;
export type INotificationPushSettingsUpdateBody = INotificationPushSettings & {
  partialUpdate?: boolean;
};
export type INotificationPushTopic =
  | {
      once?: boolean;
      type: ENotificationPushTopicTypes.accountActivity;
      payload: {
        networkId: string;
        accountAddress: string;
      };
    }
  | {
      once?: boolean;
      type: ENotificationPushTopicTypes.coinPriceAlert;
      payload: {
        coinId: string;
      };
    };

// /notification/v1/account/subscribe
export type INotificationPushSubscribeParams = {
  topics: INotificationPushTopic[];
};
// /notification/v1/account/unsubscribe
export type INotificationPushUnSubscribeParams = {
  topicIds: string[]; // topicIds
};
// /notification/v1/account/subscribed-list
export type INotificationPushSubscribedListParams = {
  topicTypes: ENotificationPushTopicTypes[];
};
// /notification/v1/message/list
export type INotificationPushMessageListParams = {
  topicTypes: ENotificationPushTopicTypes[];
};

// export enum ENotificationAckAction {
//   sent = 'sent',
//   arrived = 'arrived',
//   clicked = 'clicked',
//   show = 'show',
//   withdraw = 'withdraw',
// }
export enum ENotificationPushMessageAckAction {
  // clicked, show, arrived
  arrived = 'arrived',
  show = 'show',
  clicked = 'clicked',
  readed = 'readed',
}

export enum ENotificationPushMessageMode {
  page = 1,
  dialog = 2,
  openInBrowser = 3,
  openInApp = 4,
  openInDapp = 5,
  command = 6,
}

export enum ENotificationCommand {
  openRewardDistributionHistoryModal = 'openRewardDistributionHistoryModal',
  openHardwareSalesOrder = 'openHardwareSalesOrder',
  openSupportConversation = 'openSupportConversation',
}
// /notification/v1/message/ack
export type INotificationPushMessageAckParams = {
  remotePushMessageInfo?: INotificationPushMessageInfo;
  msgId: string | undefined;
  action: ENotificationPushMessageAckAction;
};
export type INotificationBadgeIconDiagnostics = {
  source: 'server' | 'topic' | 'default';
  fallbackReason: 'none' | 'missing' | 'invalidFormat' | 'unknownIcon';
};
export type INotificationPushMessageExtras = {
  badge?: string;
  msgId: string; // TODO obsoleted, use params.msgId instead
  miniBundlerVersion?: string;
  mode?: ENotificationPushMessageMode;
  payload?: string;
  topic: ENotificationPushTopicTypes.accountActivity;
  image?: string;
  // Badge icon of the in-app notification, by app icon name (the same names
  // as the list API `icon`). Unknown names fall back to the topic icon.
  icon?: string;
  // params is a json string on Android
  params: {
    msgId: string; // msgId
    accountAddress: string;
    accountId: string;
    networkId: string;
    transactionHash: string;
  };
};
export type IJPushRemotePushMessageInfo = INotificationPushMessageExtras & {
  _j_msgid: number;
  aps?: {
    badge?: number;
    alert?: {
      body?: string;
      title?: string;
    };
  };
};
export type IJPushNotificationRemoteEvent = {
  title: string;
  content: string;
  extras: INotificationPushMessageExtras | undefined;
  //
  badge: string;
  ring: string;
  messageID: string;
  notificationEventType?: 'notificationArrived' | 'notificationOpened';
};
export type IJPushNotificationLocalEvent = {
  title: string;
  content: string;
  extras: INotificationPushMessageExtras | undefined;
  //
  messageID: string;
  notificationEventType?: 'notificationArrived' | 'notificationOpened';
};
export type INotificationPushMessageInfo = {
  title: string;
  content: string;
  extras?: INotificationPushMessageExtras;
  //
  badge?: string;
  pushSource?: 'jpush' | 'websocket' | undefined;
};
export type INativeNotificationCenterMessageInfo = {
  notificationId: string;
  title: string;
  content: string;
};
export type INotificationPushMessageListItem = {
  msgId: string;
  topicType: ENotificationPushTopicTypes;
  body: INotificationPushMessageInfo;
  referId: string;
  readed: boolean | undefined;
  createdAt: string;
  icon: IKeyOfIcons;
};

export enum ENotificationViewDialogActionType {
  navigate = 'navigate',
  openInApp = 'openInApp',
  openInBrowser = 'openInBrowser',
}

export type INotificationViewDialogPayload = Omit<
  IDialogShowProps,
  'onConfirm' | 'onCancel' | 'renderContent'
> & {
  onConfirm: {
    actionType: ENotificationViewDialogActionType;
    payload: string | Record<string, Record<string, string>>;
  };
};
