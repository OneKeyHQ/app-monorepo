import {
  ENotificationPushMessageAckAction,
  ENotificationPushSyncMethod,
} from '../../../types/notification';
import appGlobals from '../../appGlobals';
import platformEnv from '../../platformEnv';
import { loggerConfig } from '../loggerConfig';
import { CommonScene } from '../scopes/notification/scenes/common';
import { SupportScene } from '../scopes/notification/scenes/support';
import { KeylessScene } from '../scopes/wallet/scenes/keyless';
import loggerUtils from '../utils';
import { captureLoggerUtmParamsFromUrl } from '../utmParams';

import { BaseScene } from './baseScene';
import { LogToServer } from './decorators';

import type { Analytics } from '../../analytics';

class ServerLogScene extends BaseScene {
  @LogToServer()
  utmParamsCaptured(params: Record<string, string>) {
    return params;
  }

  @LogToServer()
  campaignEvent(params: Record<string, string>) {
    return params;
  }

  @LogToServer({ level: 'info', waitForServer: true })
  private confirmedEvent(params: Record<string, string>) {
    return params;
  }

  confirmedEventDelivery(params: Record<string, string>): Promise<void> {
    return this.confirmedEvent(params) as unknown as Promise<void>;
  }
}

describe('logFn', () => {
  let trackEvent: jest.MockedFunction<Analytics['trackEvent']>;
  let trackEventAsync: jest.MockedFunction<Analytics['trackEventAsync']>;

  beforeEach(() => {
    jest.useFakeTimers();
    trackEvent = jest.fn();
    trackEventAsync = jest.fn().mockResolvedValue(undefined);
    appGlobals.$analytics = {
      trackEvent,
      trackEventAsync,
    } as unknown as Analytics;
    loggerConfig.updateRuntimeConfig({
      enabled: {},
      colorfulLog: false,
      highlightDurationGt: '100',
    });
  });

  afterEach(() => {
    appGlobals.$analytics = undefined;
    jest.useRealTimers();
  });

  it('writes Keyless receipt diagnostics locally in production without raw fields', () => {
    const prevEnv = process.env.NODE_ENV;
    const dev = jest.replaceProperty(platformEnv, 'isDev', false);
    const persist = jest
      .spyOn(loggerUtils, 'consoleFunc')
      .mockImplementation(() => {});
    try {
      process.env.NODE_ENV = 'production';
      const scene = new KeylessScene();
      scene.scopeName = 'wallet';
      scene.sceneName = 'keyless';
      const fields = {
        status: 'revisionInvalid' as const,
        baseRevision: 3,
        revision: Number.NaN,
        responseCode: 0,
        hashIdMatches: true,
        requestId: 'synthetic-not-a-request-id',
        hashId: 'synthetic-private-field',
      };
      scene.backendShareUploadReceipt(fields);
      jest.runOnlyPendingTimers();
      expect(persist).toHaveBeenCalledTimes(1);
      const [message] = persist.mock.calls[0];
      expect(message).toContain(
        'INFO : wallet => keyless => backendShareUploadReceipt',
      );
      expect(message).toContain('"baseRevision":3');
      expect(message).toContain('"hashIdMatches":true');
      expect(message).not.toContain('synthetic-');
      expect(message).not.toContain('"revision":');
      expect(trackEvent).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = prevEnv;
      dev.restore();
      persist.mockRestore();
    }
  });

  it('sends only allowlisted notification click and ACK fields to production logs', () => {
    const previousEnv = process.env.NODE_ENV;
    const dev = jest.replaceProperty(platformEnv, 'isDev', false);
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    const persist = jest
      .spyOn(loggerUtils, 'consoleFunc')
      .mockImplementation(() => {});
    const consoleInfo = jest
      .spyOn(console, 'info')
      .mockImplementation(() => {});
    try {
      process.env.NODE_ENV = 'production';
      const scene = new CommonScene();
      scene.scopeName = 'notification';
      scene.sceneName = 'common';
      const privateFields = {
        msgId: 'synthetic-message-id',
        title: 'synthetic-title',
        content: 'synthetic-content',
        extras: {
          params: { accountId: 'synthetic-account' },
          payload: 'https://example.invalid/?token=synthetic-token',
        },
      };
      const error = new Error('synthetic-error');
      for (const stage of [
        'providerInitFailed',
        'merged',
        'pending',
        'retry',
        'confirmed',
        'versionCheckFailed',
      ]) {
        Reflect.apply(scene.notificationClicked.bind(scene), scene, [
          'launch',
          stage,
          { ...privateFields, error },
        ]);
      }
      scene.ackNotificationMessage(
        {
          ...privateFields,
          action: ENotificationPushMessageAckAction.clicked,
        },
        'http',
      );
      scene.notificationCleanupFailed('cancelScheduled');
      scene.notificationCleanupFailed('dismissPresented');
      scene.perpsSubscriptionRecoveryFailed('readDisabledCount');
      scene.perpsSubscriptionRecoveryFailed('recover');
      scene.notificationReceived('jpush');
      scene.notificationReceived('websocket');
      Reflect.apply(scene.notificationReceived.bind(scene), scene, [
        privateFields,
      ]);
      const support = new SupportScene();
      support.scopeName = 'notification';
      support.sceneName = 'support';
      support.supportReplyReceived({
        conversationId: privateFields.extras.payload,
        conversationIdSource: 'extras.params',
        msgId: privateFields.msgId,
      });
      jest.runOnlyPendingTimers();

      const local = persist.mock.calls.flat().join(' ');
      const consoleOutput = consoleInfo.mock.calls.flat().join(' ');
      expect(local).toContain('"source":"launch"');
      for (const stage of [
        'providerInitFailed',
        'merged',
        'pending',
        'retry',
        'confirmed',
        'versionCheckFailed',
      ]) {
        expect(local).toContain(`"stage":"${stage}"`);
      }
      expect(consoleOutput).toContain('"ackBy":"http"');
      expect(consoleOutput).toContain('"action":"clicked"');
      for (const stage of [
        'cancelScheduled',
        'dismissPresented',
        'readDisabledCount',
        'recover',
      ]) {
        expect(local).toContain(`"stage":"${stage}"`);
      }
      for (const source of ['jpush', 'websocket', 'unknown']) {
        expect(consoleOutput).toContain(`"source":"${source}"`);
      }
      expect(local).toContain('"hasConversationId":true');
      expect(local).toContain('"hasMessageId":true');
      expect(local + consoleOutput).not.toContain('synthetic-');
      expect(local + consoleOutput).not.toContain('https://');
    } finally {
      process.env.NODE_ENV = previousEnv;
      persist.mockRestore();
      consoleInfo.mockRestore();
      native.restore();
      dev.restore();
    }
  });

  it('records registration counts before and after the request without account details', () => {
    const previousEnv = process.env.NODE_ENV;
    const dev = jest.replaceProperty(platformEnv, 'isDev', false);
    const persist = jest
      .spyOn(loggerUtils, 'consoleFunc')
      .mockImplementation(() => {});
    try {
      process.env.NODE_ENV = 'production';
      const scene = new CommonScene();
      const address = '0x0000000000000000000000000000000000000001';
      const account = {
        accountAddress: address,
        accountId: 'synthetic-account-id',
        accountName: 'synthetic-account-name',
        networkId: 'synthetic-network',
        networkImpl: 'synthetic-impl',
      };
      for (const syncAccounts of [
        [],
        [account, { ...account, accountId: 'synthetic-second-account' }],
      ]) {
        const params = {
          client: { jpushId: 'test-jpush-id', socketId: 'test-socket-id' },
          syncMethod: ENotificationPushSyncMethod.override,
          syncAccounts,
        };
        scene.registerClient(params, null, 'test-instance-id');
        scene.registerClient(params, { data: { account } }, 'test-instance-id');
      }
      jest.runOnlyPendingTimers();

      expect(persist).toHaveBeenCalledTimes(4);
      for (const [index, [line]] of persist.mock.calls.entries()) {
        expect(line).toContain(`"syncAccountsCount":${index < 2 ? 0 : 2}`);
        expect(line).toContain('"syncMethod":"override"');
        expect(line).toContain('"instanceId":"test-instance-id"');
        expect(line).not.toContain(address);
        expect(line).not.toContain('firstAccountAddress');
        expect(line).not.toContain('synthetic-');
      }
    } finally {
      process.env.NODE_ENV = previousEnv;
      persist.mockRestore();
      dev.restore();
    }
  });

  it('writes only the push badge diagnostics to the local log in production', () => {
    const prevEnv = process.env.NODE_ENV;
    const dev = jest.replaceProperty(platformEnv, 'isDev', false);
    const persist = jest
      .spyOn(loggerUtils, 'consoleFunc')
      .mockImplementation(() => {});
    try {
      process.env.NODE_ENV = 'production';
      const scene = new CommonScene();
      scene.scopeName = 'notification';
      scene.sceneName = 'common';
      const fields = {
        source: 'topic' as const,
        fallbackReason: 'unknownIcon' as const,
        icon: 'SyntheticIconName',
      };
      scene.pushBadgeIconSelected(fields);
      jest.runOnlyPendingTimers();

      expect(persist).toHaveBeenCalledTimes(1);
      const [message] = persist.mock.calls[0];
      expect(message).toContain(
        'INFO : notification => common => pushBadgeIconSelected',
      );
      expect(message).toContain('"fallbackReason":"unknownIcon"');
      expect(message).toContain('"source":"topic"');
      expect(message).not.toContain('SyntheticIconName');
      expect(trackEvent).not.toHaveBeenCalled();
      expect(trackEventAsync).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = prevEnv;
      dev.restore();
      persist.mockRestore();
    }
  });

  it('reports utm params through a dedicated event only', () => {
    const captured = captureLoggerUtmParamsFromUrl(
      'https://app.onekey.so/perps?utm_source=dedicated',
    );
    expect(captured?.params).toEqual({ utm_source: 'dedicated' });

    const scene = new ServerLogScene();
    scene.campaignEvent({ value: 'event' });
    scene.utmParamsCaptured(captured?.params ?? {});

    captureLoggerUtmParamsFromUrl(
      'https://app.onekey.so/perps?utm_source=later',
    );
    jest.runOnlyPendingTimers();

    expect(trackEvent).toHaveBeenCalledWith('campaignEvent', {
      value: 'event',
    });
    expect(trackEvent).toHaveBeenCalledWith('utmParamsCaptured', {
      utm_source: 'dedicated',
    });
  });

  it('waits for confirmed server delivery when requested', async () => {
    const scene = new ServerLogScene();
    const delivery = scene.confirmedEventDelivery({
      utm_source: 'confirmed',
    });

    jest.runOnlyPendingTimers();

    await expect(delivery).resolves.toBeUndefined();
    expect(trackEventAsync).toHaveBeenCalledWith('confirmedEvent', {
      utm_source: 'confirmed',
    });
  });

  it('propagates confirmed server delivery failures', async () => {
    trackEventAsync.mockRejectedValueOnce(new Error('network failed'));
    const scene = new ServerLogScene();
    const delivery = scene.confirmedEventDelivery({
      utm_source: 'retry',
    });

    jest.runOnlyPendingTimers();

    await expect(delivery).rejects.toThrow('network failed');
  });
});
