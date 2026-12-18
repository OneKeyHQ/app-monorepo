import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import { whenAppUnlocked } from './passwordUtils';

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  appIsLocked: {
    get: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage', () => ({
  globalJotaiStorageReadyHandler: {
    isReady: false,
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNativeMainThread: false,
    enableNativeBackgroundThread: false,
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      page: {
        addUnlockJob: jest.fn(),
        isAppLocked: jest.fn(),
        removeUnlockJob: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: {
    wait: jest.fn(async () => undefined),
  },
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      isAppLocked: jest.fn(),
    },
  },
}));

type IGlobalWithTransport = typeof globalThis & {
  __onekeyNativeBackgroundThreadTransport?: {
    getState: () => string;
  };
};

describe('whenAppUnlocked', () => {
  const mockLocalIsLocked = jest.spyOn(appIsLocked, 'get');
  const mockBgIsLocked = jest.spyOn(
    backgroundApiProxy.serviceApp,
    'isAppLocked',
  );

  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNativeMainThread = false;
    platformEnv.enableNativeBackgroundThread = false;
    globalJotaiStorageReadyHandler.isReady = false;
    delete (globalThis as IGlobalWithTransport)
      .__onekeyNativeBackgroundThreadTransport;
  });

  afterEach(() => {
    delete (globalThis as IGlobalWithTransport)
      .__onekeyNativeBackgroundThreadTransport;
  });

  it.each(['idle', 'starting'])(
    'reads hydrated local appIsLocked on dual-thread native cold start when bg transport is %s',
    async (transportState) => {
      platformEnv.isNativeMainThread = true;
      platformEnv.enableNativeBackgroundThread = true;
      globalJotaiStorageReadyHandler.isReady = true;
      (
        globalThis as IGlobalWithTransport
      ).__onekeyNativeBackgroundThreadTransport = {
        getState: () => transportState,
      };
      mockLocalIsLocked.mockResolvedValue(false);
      // Simulate bg still booting: RPC would hang if called.
      mockBgIsLocked.mockReturnValue(new Promise<boolean>(() => undefined));

      await whenAppUnlocked();

      expect(mockLocalIsLocked).toHaveBeenCalledTimes(1);
      expect(mockBgIsLocked).not.toHaveBeenCalled();
    },
  );

  it('waits for UnlockApp when local cold-start lock state is locked and verifies via bg after ready', async () => {
    let transportState = 'starting';
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = true;
    globalJotaiStorageReadyHandler.isReady = true;
    (
      globalThis as IGlobalWithTransport
    ).__onekeyNativeBackgroundThreadTransport = {
      getState: () => transportState,
    };
    mockLocalIsLocked.mockResolvedValue(true);
    mockBgIsLocked.mockResolvedValue(false);

    let resolved = false;
    const pending = whenAppUnlocked().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(mockLocalIsLocked).toHaveBeenCalledTimes(1);
    expect(mockBgIsLocked).not.toHaveBeenCalled();

    transportState = 'ready';
    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    await pending;

    expect(resolved).toBe(true);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['warm start (transport ready)', true, 'ready'],
    ['broken transport', true, 'remote-broken'],
    ['unhydrated local Jotai', false, 'starting'],
  ])(
    'falls back to bg serviceApp.isAppLocked on %s',
    async (_, isJotaiReady, transportState) => {
      platformEnv.isNativeMainThread = true;
      platformEnv.enableNativeBackgroundThread = true;
      globalJotaiStorageReadyHandler.isReady = isJotaiReady;
      (
        globalThis as IGlobalWithTransport
      ).__onekeyNativeBackgroundThreadTransport = {
        getState: () => transportState,
      };
      mockBgIsLocked.mockResolvedValue(false);

      await whenAppUnlocked();

      expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
      expect(mockLocalIsLocked).not.toHaveBeenCalled();
    },
  );

  it('uses bg serviceApp.isAppLocked when dual-thread native mode is disabled', async () => {
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = false;
    globalJotaiStorageReadyHandler.isReady = true;
    mockBgIsLocked.mockResolvedValue(false);

    await whenAppUnlocked();

    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
    expect(mockLocalIsLocked).not.toHaveBeenCalled();
  });

  it('exits promptly when aborted while waiting for unlock', async () => {
    const controller = new AbortController();
    mockBgIsLocked.mockResolvedValue(true);

    const pending = whenAppUnlocked(controller.signal);
    await Promise.resolve();
    controller.abort();
    await pending;

    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
  });
});
