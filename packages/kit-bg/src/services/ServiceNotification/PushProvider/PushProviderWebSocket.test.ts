/* eslint-disable import/first */

const mockSocketHandlers = new Map<string, (payload: unknown) => unknown>();
const mockSocketOn = jest.fn(
  (event: string, handler: (payload: unknown) => unknown) => {
    mockSocketHandlers.set(event, handler);
  },
);
const mockSocket = {
  connected: true,
  id: 'socket-1',
  on: mockSocketOn,
  emit: jest.fn(),
  timeout: jest.fn(),
};
type IMockIoOptions = {
  query?: Record<string, string>;
  extraHeaders?: Record<string, string>;
};
const mockIo = jest.fn(
  (_endpoint: string, _options?: IMockIoOptions) => mockSocket,
);
const mockGetEndpointInfo = jest.fn<
  Promise<{ endpoint: string; name: EServiceEndpointEnum }>,
  [{ name: EServiceEndpointEnum }]
>();
const mockAppEventEmit = jest.fn();
const mockConsoleLog = jest.fn();
const mockCloudSyncPushLog = jest.fn();
const mockOneKeyIdLogoutLog = jest.fn();
const mockOneKeyIdRemoteLogoutFlowLog = jest.fn();
const mockNotificationStatusSet = jest.fn();

jest.mock('socket.io-client', () => ({
  io: (...args: Parameters<typeof mockIo>) => mockIo(...args),
}));

jest.mock('../../../endpoints', () => ({
  getEndpointInfo: (params: { name: EServiceEndpointEnum }) =>
    mockGetEndpointInfo(params),
}));

jest.mock('../../../states/jotai/atoms/notifications', () => ({
  notificationStatusAtom: {
    set: (...args: unknown[]) => {
      mockNotificationStatusSet(...args);
    },
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    PrimeDeviceLogout: 'PrimeDeviceLogout',
  },
  appEventBus: {
    on: jest.fn(),
    emit: (...args: unknown[]) => {
      mockAppEventEmit(...args);
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    notification: {
      websocket: {
        cloudSyncPush: (...args: unknown[]) => {
          mockCloudSyncPushLog(...args);
        },
        consoleLog: (...args: unknown[]) => {
          mockConsoleLog(...args);
        },
      },
    },
    prime: {
      subscription: {
        onekeyIdLogout: (...args: unknown[]) => {
          mockOneKeyIdLogoutLog(...args);
        },
        onekeyIdRemoteLogoutFlow: (...args: unknown[]) => {
          mockOneKeyIdRemoteLogoutFlowLog(...args);
        },
      },
    },
  },
}));

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import {
  ENotificationPushMessageAckAction,
  ENotificationPushTopicTypes,
  EPushProviderEventNames,
  type INotificationPushMessageInfo,
} from '@onekeyhq/shared/types/notification';
import type { IIdentityExitPlanId } from '@onekeyhq/shared/types/prime/identityExitTypes';
import type {
  IPrimeConfigChangedInfo,
  IPrimeDeviceLogoutInfo,
} from '@onekeyhq/shared/types/socket';
import { EAppSocketEventNames } from '@onekeyhq/shared/types/socket';

import { NotificationEventEmitter } from '../NotificationEventEmitter';

import { PushProviderWebSocket } from './PushProviderWebSocket';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';

type IAckNotificationMessage =
  IBackgroundApi['serviceNotification']['ackNotificationMessage'];
type IStageRemoteOneKeyIdLogoutNotification =
  IBackgroundApi['serviceIdentityExit']['stageRemoteOneKeyIdLogoutNotification'];
type IExecuteIdentityExit =
  IBackgroundApi['serviceIdentityExit']['executeIdentityExit'];
type IMarkRemoteOneKeyIdLogoutNotificationDelivered =
  IBackgroundApi['serviceIdentityExit']['markRemoteOneKeyIdLogoutNotificationDelivered'];
type IGetPendingRemoteOneKeyIdLogoutNotifications =
  IBackgroundApi['serviceIdentityExit']['getPendingRemoteOneKeyIdLogoutNotifications'];

function createFixture() {
  const getSyncCredentialSafe = jest
    .fn<Promise<undefined>, []>()
    .mockResolvedValue(undefined);
  const saveServerSyncItemsToLocal = jest
    .fn<
      Promise<void>,
      Parameters<
        IBackgroundApi['servicePrimeCloudSync']['saveServerSyncItemsToLocal']
      >
    >()
    .mockResolvedValue(undefined);
  const ackNotificationMessage = jest
    .fn<
      ReturnType<IAckNotificationMessage>,
      Parameters<IAckNotificationMessage>
    >()
    .mockResolvedValue(undefined);
  const stageRemoteOneKeyIdLogoutNotification = jest
    .fn<
      ReturnType<IStageRemoteOneKeyIdLogoutNotification>,
      Parameters<IStageRemoteOneKeyIdLogoutNotification>
    >()
    .mockResolvedValue({
      operationId: 'remoteDeviceLogout:logout-message-1',
      planId:
        'system:remoteDeviceLogout:logout-message-1' as IIdentityExitPlanId,
      acknowledged: false,
      presentationHandled: false,
    });
  const executeIdentityExit = jest.fn<
    ReturnType<IExecuteIdentityExit>,
    Parameters<IExecuteIdentityExit>
  >();
  const markRemoteOneKeyIdLogoutNotificationDelivered = jest
    .fn<
      ReturnType<IMarkRemoteOneKeyIdLogoutNotificationDelivered>,
      Parameters<IMarkRemoteOneKeyIdLogoutNotificationDelivered>
    >()
    .mockResolvedValue({ updated: true });
  const getPendingRemoteOneKeyIdLogoutNotifications = jest
    .fn<
      ReturnType<IGetPendingRemoteOneKeyIdLogoutNotifications>,
      Parameters<IGetPendingRemoteOneKeyIdLogoutNotifications>
    >()
    .mockResolvedValue([]);
  const backgroundApi = {
    servicePrimeCloudSync: {
      getSyncCredentialSafe,
      saveServerSyncItemsToLocal,
    },
    serviceNotification: {
      ackNotificationMessage,
    },
    serviceIdentityExit: {
      executeIdentityExit,
      getPendingRemoteOneKeyIdLogoutNotifications,
      markRemoteOneKeyIdLogoutNotificationDelivered,
      stageRemoteOneKeyIdLogoutNotification,
    },
  } as unknown as IBackgroundApi;
  const eventEmitter = new NotificationEventEmitter();

  const provider = new PushProviderWebSocket({
    backgroundApi,
    eventEmitter,
    instanceId: 'instance-1',
  });

  return {
    ackNotificationMessage,
    eventEmitter,
    executeIdentityExit,
    getPendingRemoteOneKeyIdLogoutNotifications,
    markRemoteOneKeyIdLogoutNotificationDelivered,
    provider,
    saveServerSyncItemsToLocal,
    stageRemoteOneKeyIdLogoutNotification,
  };
}

async function getSocketHandler<TPayload>(
  event: string,
): Promise<(payload: TPayload) => Promise<void>> {
  await Promise.resolve();
  const handler = mockSocketHandlers.get(event);
  if (!handler) {
    throw new OneKeyLocalError(
      `WebSocket handler was not registered: ${event}`,
    );
  }
  return async (payload) => {
    await handler(payload);
  };
}

async function getPrimeDeviceLogoutHandler(): Promise<
  (payload: IPrimeDeviceLogoutInfo) => Promise<void>
> {
  return getSocketHandler<IPrimeDeviceLogoutInfo>(
    EAppSocketEventNames.primeDeviceLogout,
  );
}

// initWebSocket() awaits getEndpointInfo() before it calls io(), so one
// microtask tick is enough - the same assumption getSocketHandler() makes.
async function createProviderAndWaitForSocket() {
  createFixture();
  await Promise.resolve();
}

const logoutPayload: IPrimeDeviceLogoutInfo = {
  msgId: 'logout-message-1',
  id: 'device-1',
  emails: ['user@example.com'],
};

// Both suites build the same provider fixture against the same endpoint.
beforeEach(() => {
  jest.clearAllMocks();
  mockSocketHandlers.clear();
  mockGetEndpointInfo.mockResolvedValue({
    endpoint: 'wss://notification.example.com',
    name: EServiceEndpointEnum.NotificationWebSocket,
  });
});

test('dispatches a received notification without logging its contents', async () => {
  const { eventEmitter } = createFixture();
  const emit = jest.spyOn(eventEmitter, 'emit');
  const handler = await getSocketHandler<INotificationPushMessageInfo>(
    EAppSocketEventNames.notification,
  );
  const message: INotificationPushMessageInfo = {
    title: 'synthetic-title',
    content: 'synthetic-body',
    badge: '7',
    extras: {
      msgId: 'synthetic-message-id',
      topic: ENotificationPushTopicTypes.accountActivity,
      params: {
        msgId: 'synthetic-message-id',
        accountAddress: 'synthetic-address',
        accountId: 'synthetic-account',
        networkId: 'synthetic-network',
        transactionHash: 'synthetic-hash',
      },
      payload: 'https://example.invalid/?token=synthetic-token',
    },
  };
  mockConsoleLog.mockClear();
  await handler(message);
  expect(emit).toHaveBeenCalledWith(
    EPushProviderEventNames.notification_received,
    {
      ...message,
      pushSource: 'websocket',
      extras: { ...message.extras, badge: '7' },
    },
  );
  expect(mockConsoleLog.mock.calls).toEqual([
    ['WebSocket notification arrived'],
  ]);
});

test('primeConfigChanged uses the standalone push batch timestamp guard', async () => {
  const fixture = createFixture();
  const handler = await getSocketHandler<IPrimeConfigChangedInfo>(
    EAppSocketEventNames.primeConfigChanged,
  );
  await handler({
    msgId: 'synthetic-config-changed',
    nonce: 1,
    pwdHash: 'synthetic-current-space',
    serverData: [],
  });

  expect(fixture.saveServerSyncItemsToLocal).toHaveBeenCalledWith({
    serverItems: [],
    shouldSyncToScene: true,
    syncCredential: undefined,
    serverPwdHash: 'synthetic-current-space',
    deferPushBatchLastSyncTime: true,
    onPushDisposition: expect.any(Function),
  });
});

test('cloud sync push diagnostics report sanitized receipt and skip without dispatch', async () => {
  const fixture = createFixture();
  const handler = await getSocketHandler<IPrimeConfigChangedInfo>(
    EAppSocketEventNames.primeConfigChanged,
  );
  await handler({
    msgId: 'unsafe@example.com',
    nonce: 1,
    pwdHash: '',
    serverData: [],
  });

  expect(fixture.ackNotificationMessage).not.toHaveBeenCalled();
  expect(fixture.saveServerSyncItemsToLocal).not.toHaveBeenCalled();
  expect(mockCloudSyncPushLog.mock.calls).toEqual([
    [
      {
        stage: 'received',
        messageId: undefined,
        environment: 'prod',
        itemCount: 0,
      },
    ],
    [
      {
        stage: 'processed',
        messageId: undefined,
        environment: 'prod',
        result: 'missingKeyHash',
      },
    ],
  ]);
});

test('cloud sync push diagnostics rate limit logs without dropping pushes', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(100_000);
  try {
    const fixture = createFixture();
    fixture.saveServerSyncItemsToLocal.mockImplementation(
      async ({ onPushDisposition }) => {
        onPushDisposition?.('hardwareKeyMismatch');
      },
    );
    const handler = await getSocketHandler<IPrimeConfigChangedInfo>(
      EAppSocketEventNames.primeConfigChanged,
    );
    const payload = {
      msgId: 'synthetic-config-changed',
      nonce: 1,
      pwdHash: 'do-not-log',
      serverData: [],
    };
    for (let i = 0; i < 12; i += 1) await handler(payload);
    expect(fixture.ackNotificationMessage).toHaveBeenCalledTimes(12);
    expect(fixture.saveServerSyncItemsToLocal).toHaveBeenCalledTimes(12);
    expect(mockCloudSyncPushLog).toHaveBeenCalledTimes(30);
    expect(mockCloudSyncPushLog).toHaveBeenCalledWith({
      stage: 'processed',
      messageId: payload.msgId,
      environment: 'prod',
      result: 'hardwareKeyMismatch',
      qrDeletionCount: 0,
    });
    expect(JSON.stringify(mockCloudSyncPushLog.mock.calls)).not.toContain(
      payload.pwdHash,
    );
    clock.mockReturnValue(160_000);
    await handler(payload);
    expect(mockCloudSyncPushLog).toHaveBeenCalledWith({
      stage: 'received',
      messageId: payload.msgId,
      environment: 'prod',
      itemCount: 0,
      suppressedBatches: 2,
    });
  } finally {
    clock.mockRestore();
  }
});

describe('PushProviderWebSocket prime device logout', () => {
  test('does not ACK when durable remote logout staging rejects', async () => {
    const fixture = createFixture();
    fixture.stageRemoteOneKeyIdLogoutNotification.mockRejectedValue(
      new OneKeyLocalError('Remote logout journal could not be persisted'),
    );
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(fixture.stageRemoteOneKeyIdLogoutNotification).toHaveBeenCalledWith({
      messageId: logoutPayload.msgId,
    });
    expect(fixture.ackNotificationMessage).not.toHaveBeenCalled();
    expect(fixture.executeIdentityExit).not.toHaveBeenCalled();
    expect(mockAppEventEmit).not.toHaveBeenCalled();
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetMessage',
      status: 'succeeded',
      flowId: logoutPayload.msgId,
    });
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetStaging',
      status: 'failed',
      flowId: logoutPayload.msgId,
      operationId: undefined,
      reason:
        'WebSocket: remote OneKey ID logout durable staging failed: Remote logout journal could not be persisted',
    });
  });

  test('ACKs only after durable staging and retains retry when execution rejects', async () => {
    const fixture = createFixture();
    const reconciliationError = new OneKeyLocalError(
      'Remote identity reconciliation failed',
    );
    fixture.executeIdentityExit.mockRejectedValue(reconciliationError);
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(fixture.stageRemoteOneKeyIdLogoutNotification).toHaveBeenCalledTimes(
      1,
    );
    expect(fixture.ackNotificationMessage).toHaveBeenCalledTimes(1);
    expect(fixture.ackNotificationMessage).toHaveBeenCalledWith({
      msgId: logoutPayload.msgId,
      action: ENotificationPushMessageAckAction.arrived,
    });
    expect(fixture.executeIdentityExit).toHaveBeenCalledTimes(1);
    expect(
      fixture.stageRemoteOneKeyIdLogoutNotification.mock.invocationCallOrder[0],
    ).toBeLessThan(fixture.ackNotificationMessage.mock.invocationCallOrder[0]);
    expect(
      fixture.ackNotificationMessage.mock.invocationCallOrder[0],
    ).toBeLessThan(fixture.executeIdentityExit.mock.invocationCallOrder[0]);
    expect(
      fixture.markRemoteOneKeyIdLogoutNotificationDelivered,
    ).toHaveBeenCalledWith({
      operationId: 'remoteDeviceLogout:logout-message-1',
      messageId: logoutPayload.msgId,
      delivery: 'acknowledged',
    });
    expect(
      fixture.markRemoteOneKeyIdLogoutNotificationDelivered,
    ).not.toHaveBeenCalledWith(
      expect.objectContaining({ delivery: 'presentationHandled' }),
    );
    expect(mockAppEventEmit).not.toHaveBeenCalled();
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetStaging',
      status: 'succeeded',
      flowId: logoutPayload.msgId,
      operationId: 'remoteDeviceLogout:logout-message-1',
      reason: 'acknowledged=false presentationHandled=false',
    });
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetAcknowledgement',
      status: 'succeeded',
      flowId: logoutPayload.msgId,
      operationId: 'remoteDeviceLogout:logout-message-1',
    });
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetReconciliation',
      status: 'failed',
      flowId: logoutPayload.msgId,
      operationId: 'remoteDeviceLogout:logout-message-1',
      reason:
        'WebSocket: remote OneKey ID logout reconciliation failed: Remote identity reconciliation failed',
    });
  });

  test('continues local reconciliation when the server ACK fails', async () => {
    const fixture = createFixture();
    fixture.ackNotificationMessage.mockRejectedValue(
      new OneKeyLocalError('Notification ACK timed out'),
    );
    fixture.executeIdentityExit.mockResolvedValue({
      status: 'completed',
      oneKeyIdLoggedOut: true,
    });
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(fixture.executeIdentityExit).toHaveBeenCalledTimes(1);
    expect(
      fixture.markRemoteOneKeyIdLogoutNotificationDelivered,
    ).not.toHaveBeenCalledWith(
      expect.objectContaining({ delivery: 'acknowledged' }),
    );
    expect(mockAppEventEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PrimeDeviceLogout,
      {
        operationId: 'remoteDeviceLogout:logout-message-1',
        messageId: logoutPayload.msgId,
      },
    );
  });

  test('continues local reconciliation when durable ACK metadata needs retry', async () => {
    const fixture = createFixture();
    fixture.markRemoteOneKeyIdLogoutNotificationDelivered.mockRejectedValueOnce(
      new OneKeyLocalError('ACK metadata persistence failed'),
    );
    fixture.executeIdentityExit.mockResolvedValue({
      status: 'completed',
      oneKeyIdLoggedOut: true,
    });
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(fixture.executeIdentityExit).toHaveBeenCalledTimes(1);
    expect(mockAppEventEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PrimeDeviceLogout,
      {
        operationId: 'remoteDeviceLogout:logout-message-1',
        messageId: logoutPayload.msgId,
      },
    );
  });

  test('settles presentation without a dialog when no OneKey ID was logged out', async () => {
    const fixture = createFixture();
    fixture.executeIdentityExit.mockResolvedValue({
      status: 'completed',
      oneKeyIdLoggedOut: false,
    });
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(mockAppEventEmit).not.toHaveBeenCalled();
    expect(
      fixture.markRemoteOneKeyIdLogoutNotificationDelivered,
    ).toHaveBeenCalledWith({
      operationId: 'remoteDeviceLogout:logout-message-1',
      messageId: logoutPayload.msgId,
      delivery: 'presentationHandled',
    });
  });

  test('emits PrimeDeviceLogout only after staged reconciliation completes', async () => {
    const fixture = createFixture();
    fixture.executeIdentityExit.mockResolvedValue({
      status: 'completed',
      oneKeyIdLoggedOut: true,
    });
    const handler = await getPrimeDeviceLogoutHandler();

    await handler(logoutPayload);

    expect(fixture.executeIdentityExit).toHaveBeenCalledTimes(1);
    expect(fixture.ackNotificationMessage).toHaveBeenCalledTimes(1);
    expect(fixture.ackNotificationMessage).toHaveBeenCalledWith({
      msgId: logoutPayload.msgId,
      action: ENotificationPushMessageAckAction.arrived,
    });
    expect(mockAppEventEmit).toHaveBeenCalledTimes(1);
    expect(mockAppEventEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PrimeDeviceLogout,
      {
        operationId: 'remoteDeviceLogout:logout-message-1',
        messageId: logoutPayload.msgId,
      },
    );
    expect(
      fixture.executeIdentityExit.mock.invocationCallOrder[0],
    ).toBeLessThan(mockAppEventEmit.mock.invocationCallOrder[0]);
    expect(
      fixture.markRemoteOneKeyIdLogoutNotificationDelivered,
    ).not.toHaveBeenCalledWith(
      expect.objectContaining({ delivery: 'presentationHandled' }),
    );
    expect(mockConsoleLog).toHaveBeenCalledWith(
      'WebSocket reconciled primeDeviceLogout message',
      { msgId: logoutPayload.msgId },
    );
    expect(JSON.stringify(mockConsoleLog.mock.calls)).not.toContain(
      logoutPayload.emails[0],
    );
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetReconciliation',
      status: 'succeeded',
      flowId: logoutPayload.msgId,
      operationId: 'remoteDeviceLogout:logout-message-1',
      oneKeyIdLoggedOut: true,
    });
    expect(mockOneKeyIdRemoteLogoutFlowLog).toHaveBeenCalledWith({
      stage: 'targetPresentation',
      status: 'succeeded',
      flowId: logoutPayload.msgId,
      operationId: 'remoteDeviceLogout:logout-message-1',
      reason: 'PrimeDeviceLogout event emitted',
      oneKeyIdLoggedOut: true,
    });
    expect(
      JSON.stringify(mockOneKeyIdRemoteLogoutFlowLog.mock.calls),
    ).not.toContain(logoutPayload.emails[0]);
  });

  test('retries a durable remote logout when the socket connects again', async () => {
    const fixture = createFixture();
    fixture.getPendingRemoteOneKeyIdLogoutNotifications.mockResolvedValue([
      {
        operationId: 'remoteDeviceLogout:pending-message',
        planId:
          'system:remoteDeviceLogout:pending-message' as IIdentityExitPlanId,
        messageId: 'pending-message',
        needsAcknowledgement: true,
        needsPresentation: true,
      },
    ]);
    fixture.executeIdentityExit.mockResolvedValue({
      status: 'completed',
      oneKeyIdLoggedOut: true,
    });
    const connectHandler = await getSocketHandler<void>('connect');

    await connectHandler();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(fixture.ackNotificationMessage).toHaveBeenCalledWith({
      msgId: 'pending-message',
      action: ENotificationPushMessageAckAction.arrived,
    });
    expect(fixture.executeIdentityExit).toHaveBeenCalledWith({
      planId: 'system:remoteDeviceLogout:pending-message',
    });
    expect(mockAppEventEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PrimeDeviceLogout,
      {
        operationId: 'remoteDeviceLogout:pending-message',
        messageId: 'pending-message',
      },
    );
  });
});

describe('PushProviderWebSocket sticky key', () => {
  test('sends the sticky key as an underscored query parameter', async () => {
    await createProviderAndWaitForSocket();

    expect(mockIo).toHaveBeenCalledTimes(1);
    const [endpoint, options] = mockIo.mock.calls[0] ?? [];
    expect(endpoint).toBe('wss://notification.example.com');
    expect(options).toMatchObject({
      query: {
        x_onekey_client_sticky_key: `${
          platformEnv.appPlatform ?? 'unknown'
        }:prod:instance-1`,
      },
    });
    // Reverting to extraHeaders would silently drop the key for WebSocket.
    expect(options).not.toHaveProperty('extraHeaders');
  });

  test('labels the test environment in the sticky key', async () => {
    mockGetEndpointInfo.mockResolvedValue({
      endpoint: 'wss://notification.onekeytest.com',
      name: EServiceEndpointEnum.NotificationWebSocket,
    });

    await createProviderAndWaitForSocket();

    const [, options] = mockIo.mock.calls[0] ?? [];
    expect(options).toMatchObject({
      query: {
        x_onekey_client_sticky_key: `${
          platformEnv.appPlatform ?? 'unknown'
        }:test:instance-1`,
      },
    });
  });
});
