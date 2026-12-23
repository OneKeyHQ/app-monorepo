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

function createScheduleError(
  message: string,
  code = 'ERR_NOTIFICATIONS_FAILED_TO_SCHEDULE',
) {
  return Object.assign(new Error(message), { code });
}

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

  it.each([
    '通知をスケジュールできませんでした',
    'Die Mitteilung konnte nicht geplant werden.',
    notAuthorized,
  ])(
    'suppresses iOS schedule failure when rechecked permission is denied: %s',
    async (message) => {
      mockIosPermission(
        IosAuthorizationStatus.AUTHORIZED,
        PermissionStatus.GRANTED,
      );
      mockIosPermission(IosAuthorizationStatus.DENIED, PermissionStatus.DENIED);
      mockSchedule.mockRejectedValueOnce(createScheduleError(message));
      await expect(
        provider.showNotification({ ...notification }),
      ).resolves.toEqual({ notificationId: undefined });
      expect(mockGetPermissions).toHaveBeenCalledTimes(2);
      expect(mockSchedule).toHaveBeenCalledTimes(1);
      expect(requestPermissionsAsync).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'still authorized with previously matched English message',
      notAuthorized,
      IosAuthorizationStatus.AUTHORIZED,
      PermissionStatus.GRANTED,
    ],
    [
      'undetermined',
      'Failed to build notification request',
      IosAuthorizationStatus.NOT_DETERMINED,
      PermissionStatus.UNDETERMINED,
    ],
  ])(
    'rethrows iOS schedule failure when rechecked permission is not denied: %s',
    async (_label, message, recheckIos, recheckStatus) => {
      const error = createScheduleError(message);
      mockIosPermission(
        IosAuthorizationStatus.AUTHORIZED,
        PermissionStatus.GRANTED,
      );
      mockIosPermission(recheckIos, recheckStatus);
      mockSchedule.mockRejectedValueOnce(error);
      await expect(provider.showNotification({ ...notification })).rejects.toBe(
        error,
      );
      expect(mockGetPermissions).toHaveBeenCalledTimes(2);
      expect(mockSchedule).toHaveBeenCalledTimes(1);
      expect(requestPermissionsAsync).not.toHaveBeenCalled();
    },
  );

  it('preserves the original error when iOS permission recheck fails', async () => {
    const scheduleError = createScheduleError(notAuthorized);
    mockIosPermission(
      IosAuthorizationStatus.AUTHORIZED,
      PermissionStatus.GRANTED,
    );
    mockGetPermissions.mockRejectedValueOnce(
      new Error('Permission lookup failed'),
    );
    mockSchedule.mockRejectedValueOnce(scheduleError);
    await expect(provider.showNotification({ ...notification })).rejects.toBe(
      scheduleError,
    );
    expect(mockGetPermissions).toHaveBeenCalledTimes(2);
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['missing error code', new Error(notAuthorized)],
    [
      'unrelated error code',
      createScheduleError(notAuthorized, 'ERR_NOTIFICATIONS_OTHER'),
    ],
  ])(
    'rethrows without rechecking permission for other scheduling errors: %s',
    async (_label, error) => {
      mockIosPermission(
        IosAuthorizationStatus.AUTHORIZED,
        PermissionStatus.GRANTED,
      );
      mockSchedule.mockRejectedValueOnce(error);
      await expect(provider.showNotification({ ...notification })).rejects.toBe(
        error,
      );
      expect(mockGetPermissions).toHaveBeenCalledTimes(1);
      expect(requestPermissionsAsync).not.toHaveBeenCalled();
    },
  );

  it('keeps Android scheduling on its existing path', async () => {
    platformEnv.isNativeIOS = false;
    await expect(
      provider.showNotification({ ...notification }),
    ).resolves.toEqual({ notificationId: notification.notificationId });
    expect(mockGetPermissions).not.toHaveBeenCalled();
    expect(mockSchedule).toHaveBeenCalledTimes(1);
  });

  it('preserves Android scheduling errors without checking permissions', async () => {
    platformEnv.isNativeIOS = false;
    const error = createScheduleError('Android scheduling failed');
    mockSchedule.mockRejectedValueOnce(error);
    await expect(provider.showNotification({ ...notification })).rejects.toBe(
      error,
    );
    expect(mockGetPermissions).not.toHaveBeenCalled();
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockSchedule).toHaveBeenCalledTimes(1);
  });
});
