import JPush, { type JPushNotificationEvent } from 'jpush-react-native';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ENotificationPushTopicTypes,
  EPushProviderEventNames,
} from '@onekeyhq/shared/types/notification';

import { NotificationEventEmitter } from '../NotificationEventEmitter';

import { PushProviderJPush } from './PushProviderJPush';

jest.mock('jpush-react-native', () => ({
  __esModule: true,
  JCore: { setCountryCode: jest.fn(), supportsCountryCodeReset: jest.fn() },
  default: {
    init: jest.fn(),
    getRegistrationID: jest.fn(
      (callback: (params: { registerID: string }) => void) =>
        callback({ registerID: 'fixture-rid' }),
    ),
    addConnectEventListener: jest.fn(),
    addNotificationListener: jest.fn(),
    addLocalNotificationListener: jest.fn(),
    addTagAliasListener: jest.fn(),
    addMobileNumberListener: jest.fn(),
    addCustomMessageListener: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/modules/LaunchOptionsManager', () => ({
  __esModule: true,
  default: { registerDeviceToken: jest.fn(async () => undefined) },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    notification: {
      jpush: {
        consoleLog: jest.fn(),
        consoleError: jest.fn(),
        logRegisterRidToLocal: jest.fn(),
      },
    },
  },
}));

afterEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('JPush login country override', () => {
  const fetchJPushCountryCodeOverride = jest.fn();
  const {
    JCore: { supportsCountryCodeReset, setCountryCode },
    default: { init },
  } = jest.requireMock<{
    JCore: { supportsCountryCodeReset: jest.Mock; setCountryCode: jest.Mock };
    default: { init: jest.Mock };
  }>('jpush-react-native');

  function start() {
    return new PushProviderJPush({
      eventEmitter: new NotificationEventEmitter(),
      backgroundApi: {
        serviceSetting: { fetchJPushCountryCodeOverride },
      } as never,
      instanceId: 'fixture-instance',
    });
  }

  beforeEach(() => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    supportsCountryCodeReset.mockReturnValue(true);
  });

  it.each([
    [' SG ', 'sg'],
    ['', ''],
    [undefined, ''],
  ])(
    'applies %p for the next login without delaying init',
    async (value, code) => {
      fetchJPushCountryCodeOverride.mockResolvedValueOnce(value);
      start();
      expect(init).toHaveBeenCalledTimes(1);
      await Promise.resolve();
      expect(setCountryCode).toHaveBeenCalledWith({ code });
    },
  );

  it.each(['USA', '12', 42])(
    'ignores malformed configuration %p',
    async (value) => {
      fetchJPushCountryCodeOverride.mockResolvedValueOnce(value);
      start();
      await Promise.resolve();
      expect(setCountryCode).not.toHaveBeenCalled();
    },
  );

  it('keeps the native override when the request fails', async () => {
    fetchJPushCountryCodeOverride.mockRejectedValueOnce(new Error('offline'));
    start();
    await Promise.resolve();
    expect(setCountryCode).not.toHaveBeenCalled();
    expect(init).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, true],
    [true, false],
  ])(
    'skips the setting with Android=%s and reset support=%s',
    (android, supported) => {
      jest.replaceProperty(platformEnv, 'isNativeAndroid', android);
      supportsCountryCodeReset.mockReturnValue(supported);
      start();
      expect(fetchJPushCountryCodeOverride).not.toHaveBeenCalled();
      expect(init).toHaveBeenCalledTimes(1);
    },
  );
});

it('logs remote, local and custom arrivals without contents and preserves dispatch', async () => {
  jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
  const log = jest.spyOn(defaultLogger.notification.jpush, 'consoleLog');
  const addRemoteListener = jest.spyOn(JPush, 'addNotificationListener');
  const addLocalListener = jest.spyOn(JPush, 'addLocalNotificationListener');
  const addCustomListener = jest.spyOn(JPush, 'addCustomMessageListener');
  const { eventEmitter } = new PushProviderJPush({
    eventEmitter: new NotificationEventEmitter(),
    backgroundApi: {} as never,
    instanceId: 'fixture-instance',
  });
  const received = jest.fn();
  const clicked = jest.fn();
  eventEmitter.on(EPushProviderEventNames.notification_received, received);
  eventEmitter.on(EPushProviderEventNames.notification_clicked, clicked);
  await Promise.resolve();

  log.mockClear();
  const remote = addRemoteListener.mock.calls[0][0];
  const local = addLocalListener.mock.calls[0][0];
  const custom = addCustomListener.mock.calls[0][0];
  const params = {
    msgId: 'synthetic-message-id',
    accountAddress: 'synthetic-address',
    accountId: 'synthetic-account',
    networkId: 'synthetic-network',
    transactionHash: 'synthetic-hash',
  };
  const extras = {
    msgId: 'synthetic-message-id',
    topic: ENotificationPushTopicTypes.accountActivity,
    params: JSON.stringify(params),
    payload: 'https://example.invalid/?token=synthetic-token',
  };
  const notification: JPushNotificationEvent = {
    notificationEventType: 'notificationArrived',
    title: 'synthetic-title',
    content: 'synthetic-body',
    badge: '2',
    ring: '',
    messageID: 'synthetic-message-id',
  };
  remote({ ...notification, extras: { ...extras } });
  local({ ...notification, extras: { ...extras } });
  custom({ ...notification, extras: { ...extras } });
  expect(received).toHaveBeenCalledTimes(1);
  const message = {
    title: notification.title,
    content: notification.content,
    badge: notification.badge,
    pushSource: 'jpush',
    extras: { ...extras, params },
  };
  expect(received).toHaveBeenCalledWith(message);
  expect(clicked).not.toHaveBeenCalled();

  remote({
    ...notification,
    extras: { ...extras },
    notificationEventType: 'notificationOpened',
  });
  local({
    ...notification,
    extras: { ...extras },
    notificationEventType: 'notificationOpened',
  });
  expect(clicked).toHaveBeenCalledTimes(2);
  expect(clicked).toHaveBeenLastCalledWith(
    expect.objectContaining({
      notificationId: notification.messageID,
      params: expect.objectContaining({ remotePushMessageInfo: message }),
    }),
  );
  expect(log.mock.calls).toEqual([
    ['JPush remote notification arrived'],
    ['JPush local notification arrived'],
    ['JPush custom notification arrived'],
  ]);
});
