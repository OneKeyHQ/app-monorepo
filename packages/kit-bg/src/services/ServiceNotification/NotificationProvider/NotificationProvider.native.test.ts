import { PermissionStatus } from 'expo-modules-core';
import {
  IosAlertStyle,
  IosAllowsPreviews,
  IosAuthorizationStatus,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
} from 'expo-notifications';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import NotificationProvider from './NotificationProvider.native';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';

jest.mock('expo-modules-core', () => ({
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
}));

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(),
  setNotificationHandler: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  IosAlertStyle: { NONE: 0 },
  IosAllowsPreviews: { NEVER: 0 },
  IosAuthorizationStatus: {
    NOT_DETERMINED: 0,
    DENIED: 1,
    AUTHORIZED: 2,
    PROVISIONAL: 3,
    EPHEMERAL: 4,
  },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
}));

jest.mock('../PushProvider/PushProviderJPush', () => ({
  PushProviderJPush: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openSettings: jest.fn(),
}));

const mockGetPermissions = jest.mocked(getPermissionsAsync);
const mockSchedule = jest.mocked(scheduleNotificationAsync);
const notAuthorized =
  'Failed to schedule notification, Error Domain=UNErrorDomain Code=2003 "Repository could not save notification. Source is not authorized."';

function mockIosPermission(
  iosStatus: IosAuthorizationStatus,
  status: PermissionStatus,
) {
  mockGetPermissions.mockResolvedValueOnce({
    status,
    granted: status === PermissionStatus.GRANTED,
    canAskAgain: status === PermissionStatus.UNDETERMINED,
    expires: 'never',
    ios: {
      status: iosStatus,
      allowsDisplayInNotificationCenter: null,
      allowsDisplayOnLockScreen: null,
      allowsDisplayInCarPlay: null,
      allowsAlert: null,
      allowsBadge: null,
      allowsSound: null,
      allowsCriticalAlerts: null,
      alertStyle: IosAlertStyle.NONE,
      allowsPreviews: IosAllowsPreviews.NEVER,
      providesAppNotificationSettings: false,
      allowsAnnouncements: null,
    },
  });
}

describe('native local notification scheduling', () => {
  const wasIOS = platformEnv.isNativeIOS;
  const notification = {
    notificationId: 'fixture-id',
    title: 'Fixture notification',
    description: 'Fixture body',
  };
  let provider: NotificationProvider;

  beforeEach(() => {
    jest.resetAllMocks();
    platformEnv.isNativeIOS = true;
    mockSchedule.mockResolvedValue(notification.notificationId);
    provider = new NotificationProvider({
      backgroundApi: {} as IBackgroundApi,
      options: {
        instanceId: 'notification-test',
        disabledJPush: true,
        disabledWebSocket: true,
      },
    });
  });

  afterEach(() => {
    platformEnv.isNativeIOS = wasIOS;
  });

  it.each([
    [IosAuthorizationStatus.DENIED, PermissionStatus.DENIED],
    [IosAuthorizationStatus.NOT_DETERMINED, PermissionStatus.UNDETERMINED],
  ])('skips iOS scheduling without authorization: %s', async (ios, status) => {
    mockIosPermission(ios, status);
    await expect(
      provider.showNotification({ ...notification }),
    ).resolves.toEqual({ notificationId: undefined });
    expect(mockSchedule).not.toHaveBeenCalled();
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it.each([
    [IosAuthorizationStatus.AUTHORIZED, PermissionStatus.GRANTED],
    [IosAuthorizationStatus.PROVISIONAL, PermissionStatus.UNDETERMINED],
    [IosAuthorizationStatus.EPHEMERAL, PermissionStatus.UNDETERMINED],
  ])('schedules when iOS authorization allows it: %s', async (ios, status) => {
    mockIosPermission(ios, status);
    await expect(
      provider.showNotification({ ...notification }),
    ).resolves.toEqual({ notificationId: notification.notificationId });
    expect(mockSchedule).toHaveBeenCalledTimes(1);
  });

  it('skips the known iOS rejection if authorization changes during scheduling', async () => {
    mockIosPermission(
      IosAuthorizationStatus.AUTHORIZED,
      PermissionStatus.GRANTED,
    );
    mockSchedule.mockRejectedValueOnce(
      Object.assign(new Error(notAuthorized), {
        code: 'ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE',
      }),
    );
    await expect(
      provider.showNotification({ ...notification }),
    ).resolves.toEqual({ notificationId: undefined });
  });

  it.each([
    new Error(notAuthorized),
    Object.assign(new Error('Failed to build notification request'), {
      code: 'ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE',
    }),
    Object.assign(
      new Error(
        'Failed to schedule notification, Error Domain=UNErrorDomain Code=2003 "Repository could not save notification."',
      ),
      { code: 'ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE' },
    ),
  ])('preserves other scheduling errors: %s', async (error) => {
    mockIosPermission(
      IosAuthorizationStatus.AUTHORIZED,
      PermissionStatus.GRANTED,
    );
    mockSchedule.mockRejectedValueOnce(error);
    await expect(provider.showNotification({ ...notification })).rejects.toBe(
      error,
    );
  });

  it('keeps Android scheduling on its existing path', async () => {
    platformEnv.isNativeIOS = false;
    await expect(
      provider.showNotification({ ...notification }),
    ).resolves.toEqual({ notificationId: notification.notificationId });
    expect(mockGetPermissions).not.toHaveBeenCalled();
    expect(mockSchedule).toHaveBeenCalledTimes(1);
  });
});
