/* eslint-disable @typescript-eslint/no-unused-vars */
import type { ENotificationPermission } from '@onekeyhq/shared/types/notification';

import { EAtomNames } from '../atomNames';
import { globalAtom } from '../utils';

export type INotificationsPersistAtomData = {
  firstTimeGuideOpened: boolean | undefined;
  badge: number | undefined;
  lastReceivedTime: number | undefined;
  lastRegisterTime: number | undefined;
  maxAccountCount: number | undefined;
  lastSettingsUpdateTime: number | undefined;
  permissionRecoveryDismissedAt: number | undefined;
  permissionRecoveryLastPermission: ENotificationPermission | undefined;
  // Alert dismissed states for different history lists and the notification list
  txHistoryAlertDismissed: boolean | undefined;
  swapHistoryAlertDismissed: boolean | undefined;
  perpHistoryAlertDismissed: boolean | undefined;
  // The limit the account-limit notice was closed at; another limit shows it
  // again.
  accountLimitAlertDismissedFor: number | undefined;
};
export const {
  target: notificationsAtom, // persist
  use: useNotificationsAtom,
} = globalAtom<INotificationsPersistAtomData>({
  name: EAtomNames.notificationsAtom,
  persist: true,
  initialValue: {
    firstTimeGuideOpened: undefined,
    badge: undefined,
    lastReceivedTime: undefined,
    lastRegisterTime: undefined,
    lastSettingsUpdateTime: undefined,
    permissionRecoveryDismissedAt: undefined,
    permissionRecoveryLastPermission: undefined,
    maxAccountCount: undefined,
    txHistoryAlertDismissed: undefined,
    swapHistoryAlertDismissed: undefined,
    perpHistoryAlertDismissed: undefined,
    accountLimitAlertDismissedFor: undefined,
  },
});

export const {
  target: notificationsReadedAtom,
  use: useNotificationsReadedAtom,
} = globalAtom<{
  [msgId: string]: boolean;
}>({
  name: EAtomNames.notificationsReadedAtom,
  initialValue: {},
});

export type INotificationStatusAtomData = {
  websocketConnected: boolean;
};
export const {
  target: notificationStatusAtom,
  use: useNotificationStatusAtom,
} = globalAtom<INotificationStatusAtomData>({
  name: EAtomNames.notificationStatusAtom,
  initialValue: {
    websocketConnected: false,
  },
});
