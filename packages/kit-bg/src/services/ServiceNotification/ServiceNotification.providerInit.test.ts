import { addNotificationResponseReceivedListener } from 'expo-notifications';
import { io } from 'socket.io-client';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import notificationsUtils from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { ENotificationPushMessageAckAction } from '@onekeyhq/shared/types/notification';
import { EAppSocketEventNames } from '@onekeyhq/shared/types/socket';

import {
  notificationsDevSettingsPersistAtom,
  settingsPersistAtom,
} from '../../states/jotai/atoms';

import { NotificationEventEmitter } from './NotificationEventEmitter';
import NotificationProvider from './NotificationProvider/NotificationProvider.native';
import { PushProviderJPush } from './PushProvider/PushProviderJPush';
import ServiceNotification from './ServiceNotification';

const mockEmitWithAck = jest.fn(async () => true);

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    connected: true,
    on: jest.fn(),
    timeout: () => ({ emitWithAck: mockEmitWithAck }),
  })),
}));
jest.mock('../../endpoints', () => ({
  getEndpointInfo: jest.fn(async () => ({
    endpoint: 'https://example.invalid',
  })),
}));
jest.mock('expo-modules-core', () => ({ PermissionStatus: {} }));
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/expo-notifications',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@react-navigation/native', () => ({}));
jest.mock('../../states/jotai/atoms', () => ({
  notificationsDevSettingsPersistAtom: { get: jest.fn() },
  notificationsReadedAtom: { set: jest.fn(async () => undefined) },
  settingsPersistAtom: {
    get: jest.fn(async () => ({ instanceId: 'test-instance' })),
  },
}));
jest.mock('./NotificationProvider/NotificationProvider', () =>
  jest.requireActual<
    typeof import('./NotificationProvider/NotificationProvider.native')
  >('./NotificationProvider/NotificationProvider.native'),
);
jest.mock('./PushProvider/PushProviderJPush', () => ({
  PushProviderJPush: jest.fn(),
}));

describe('ServiceNotification provider initialization on iOS', () => {
  const originalIsInBackground = globalThis.$onekeyIsInBackground;
  const originalIsNativeIOS = platformEnv.isNativeIOS;
  const getDevSettings = jest.mocked(notificationsDevSettingsPersistAtom.get);
  let service: ServiceNotification;

  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.$onekeyIsInBackground = true;
    platformEnv.isNativeIOS = true;
    getDevSettings.mockResolvedValue({});
    service = new ServiceNotification({ backgroundApi: {} });
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = originalIsInBackground;
    platformEnv.isNativeIOS = originalIsNativeIOS;
    jest.restoreAllMocks();
  });

  it('shares one provider across cold-start ACK, focus, and deferred bootstrap', async () => {
    const devSettings =
      Promise.withResolvers<Awaited<ReturnType<typeof getDevSettings>>>();
    getDevSettings.mockReturnValue(devSettings.promise);
    const getProvider = jest.spyOn(service, 'getNotificationProvider');
    const focus = jest.spyOn(NotificationProvider.prototype, 'showAndFocusApp');
    const subscribe = jest.spyOn(NotificationEventEmitter.prototype, 'on');
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const navigate = jest
      .spyOn(notificationsUtils, 'navigateToNotificationDetail')
      .mockResolvedValue(true);
    jest
      .spyOn(service, 'getClient')
      .mockRejectedValue(new Error('Unexpected HTTP fallback'));
    jest.spyOn(service, 'refreshBadgeFromServer').mockResolvedValue(undefined);

    const click = service.handleColdStartByNotification({
      notificationId: 'cold-start',
      params: undefined,
    });
    const init = service.init();
    const bootstrapProvider = service.getNotificationProvider();
    await Promise.resolve();
    await Promise.resolve();
    const pendingProviders = getProvider.mock.results
      .filter((result) => result.type === 'return')
      .map(({ value }) => value);
    expect(pendingProviders).toHaveLength(3);

    devSettings.resolve({});
    const [provider, ...otherProviders] = await Promise.all(pendingProviders);
    await Promise.all([click, init]);
    expect(navigate).not.toHaveBeenCalled();
    expect(service.isColdStartByNotificationDone).toBe(false);
    const pending = await service.getPendingNotificationClick();
    if (!pending) {
      throw new OneKeyLocalError('Expected a pending cold-start notification');
    }
    await service.confirmNotificationClick({
      deliveryId: pending.deliveryId,
      handled: true,
    });
    await Promise.resolve();
    expect(service.isColdStartByNotificationDone).toBe(true);

    expect(io).toHaveBeenCalledTimes(1);
    expect(addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    expect(PushProviderJPush).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(5);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus.mock.contexts[0]).toBe(provider);
    expect(mockEmitWithAck).toHaveBeenCalledTimes(2);
    expect(mockEmitWithAck).toHaveBeenNthCalledWith(
      1,
      EAppSocketEventNames.ack,
      {
        msgId: 'cold-start',
        action: ENotificationPushMessageAckAction.clicked,
      },
    );
    for (const otherProvider of otherProviders) {
      expect(otherProvider).toBe(provider);
    }
    await expect(service.getNotificationProvider()).resolves.toBe(provider);
    await expect(bootstrapProvider).resolves.toBe(provider);
    expect(getDevSettings).toHaveBeenCalledTimes(1);
    expect(settingsPersistAtom.get).toHaveBeenCalledTimes(1);
  });

  it('retries a shared initialization failure and honors disabled transports', async () => {
    const error = new Error('Notification settings read failed');
    getDevSettings.mockRejectedValueOnce(error);
    getDevSettings.mockResolvedValue({
      disabledWebSocket: true,
      disabledJPush: true,
    });

    const failures = await Promise.allSettled([
      service.getNotificationProvider(),
      service.getNotificationProvider(),
    ]);
    expect(failures).toEqual([
      { status: 'rejected', reason: error },
      { status: 'rejected', reason: error },
    ]);
    expect(addNotificationResponseReceivedListener).not.toHaveBeenCalled();

    const provider = await service.getNotificationProvider();
    await expect(service.getNotificationProvider()).resolves.toBe(provider);
    expect(getDevSettings).toHaveBeenCalledTimes(2);
    expect(settingsPersistAtom.get).toHaveBeenCalledTimes(1);
    expect(addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    expect(io).not.toHaveBeenCalled();
    expect(PushProviderJPush).not.toHaveBeenCalled();
  });

  it('shares click preparation failures and retries the same ID before the repeat window expires', async () => {
    const error = new Error('synthetic failure');
    jest.spyOn(Date, 'now').mockReturnValue(10_000);
    getDevSettings.mockRejectedValueOnce(error);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const input = { notificationId: 'cold-start-retry', params: undefined };

    const failures = await Promise.allSettled([
      service.handleColdStartByNotification(input),
      service.onNotificationClicked({ ...input, nativeSource: 'jpush' }),
    ]);
    expect(failures).toEqual([
      { status: 'rejected', reason: error },
      { status: 'rejected', reason: error },
    ]);
    expect(service.isColdStartByNotificationDone).toBe(false);
    await expect(
      service.getPendingNotificationClick(),
    ).resolves.toBeUndefined();
    expect(getDevSettings).toHaveBeenCalledTimes(1);

    jest.mocked(Date.now).mockReturnValue(10_100);
    await service.handleColdStartByNotification(input);
    expect(service.isColdStartByNotificationDone).toBe(false);
    await expect(service.getPendingNotificationClick()).resolves.toMatchObject({
      notificationId: input.notificationId,
    });
    expect(getDevSettings).toHaveBeenCalledTimes(2);
    expect(addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    expect(mockEmitWithAck).not.toHaveBeenCalled();
  });
});
