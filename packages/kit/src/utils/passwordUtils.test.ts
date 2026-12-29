import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import { runWithPendingNativeLock, whenAppUnlocked } from './passwordUtils';

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  appIsLocked: {
    get: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage', () => ({
  globalJotaiStorageReadyHandler: {
    isReady: false,
    hasVerifiedLockControls: false,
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
    mockLocalIsLocked.mockReset();
    mockBgIsLocked.mockReset();
    platformEnv.isNativeMainThread = false;
    platformEnv.enableNativeBackgroundThread = false;
    globalJotaiStorageReadyHandler.isReady = false;
    globalJotaiStorageReadyHandler.hasVerifiedLockControls = false;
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
      globalJotaiStorageReadyHandler.hasVerifiedLockControls = true;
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

  it('falls back to bg when local lock state is true (including main-only restart while bg stays unlocked)', async () => {
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = true;
    globalJotaiStorageReadyHandler.isReady = true;
    globalJotaiStorageReadyHandler.hasVerifiedLockControls = true;
    (
      globalThis as IGlobalWithTransport
    ).__onekeyNativeBackgroundThreadTransport = {
      getState: () => 'starting',
    };
    mockLocalIsLocked.mockResolvedValue(true);
    mockBgIsLocked.mockResolvedValue(false);

    await whenAppUnlocked();

    expect(mockLocalIsLocked).toHaveBeenCalledTimes(1);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
  });

  it('waits for UnlockApp when both local and bg report locked on cold start', async () => {
    let transportState = 'starting';
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = true;
    globalJotaiStorageReadyHandler.isReady = true;
    globalJotaiStorageReadyHandler.hasVerifiedLockControls = true;
    (
      globalThis as IGlobalWithTransport
    ).__onekeyNativeBackgroundThreadTransport = {
      getState: () => transportState,
    };
    mockLocalIsLocked.mockResolvedValue(true);
    mockBgIsLocked.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    let resolved = false;
    const pending = whenAppUnlocked().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(mockLocalIsLocked).toHaveBeenCalledTimes(1);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);

    transportState = 'ready';
    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    await pending;

    expect(resolved).toBe(true);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['warm start (transport ready)', true, true, 'ready'],
    ['broken transport', true, true, 'remote-broken'],
    ['unhydrated local Jotai', false, true, 'starting'],
    ['missing verified lock controls', true, false, 'starting'],
  ])(
    'falls back to bg serviceApp.isAppLocked on %s',
    async (_, isJotaiReady, hasVerifiedLockControls, transportState) => {
      platformEnv.isNativeMainThread = true;
      platformEnv.enableNativeBackgroundThread = true;
      globalJotaiStorageReadyHandler.isReady = isJotaiReady;
      globalJotaiStorageReadyHandler.hasVerifiedLockControls =
        hasVerifiedLockControls;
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

  it('awaits a pending cold-start lock request before querying bg serviceApp.isAppLocked', async () => {
    let transportState = 'starting';
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = true;
    globalJotaiStorageReadyHandler.isReady = true;
    globalJotaiStorageReadyHandler.hasVerifiedLockControls = true;
    (
      globalThis as IGlobalWithTransport
    ).__onekeyNativeBackgroundThreadTransport = {
      getState: () => transportState,
    };
    mockLocalIsLocked.mockResolvedValue(false);
    mockBgIsLocked.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    let finishLock!: () => void;
    const pendingLock = runWithPendingNativeLock(
      () =>
        new Promise<void>((resolve) => {
          finishLock = resolve;
        }),
    );

    let resolved = false;
    const gate = whenAppUnlocked().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    // Must wait for the in-flight lockApp() promise before querying bg so
    // concurrent transport dispatch cannot observe the pre-lock state.
    expect(mockLocalIsLocked).not.toHaveBeenCalled();
    expect(mockBgIsLocked).not.toHaveBeenCalled();
    expect(resolved).toBe(false);

    transportState = 'ready';
    finishLock();
    await pendingLock;
    await Promise.resolve();
    await Promise.resolve();
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
    expect(resolved).toBe(false);

    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    await gate;
    expect(resolved).toBe(true);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(2);
  });

  it('falls back to bg when a lock is requested while local appIsLocked.get() is in flight', async () => {
    let transportState = 'starting';
    platformEnv.isNativeMainThread = true;
    platformEnv.enableNativeBackgroundThread = true;
    globalJotaiStorageReadyHandler.isReady = true;
    globalJotaiStorageReadyHandler.hasVerifiedLockControls = true;
    (
      globalThis as IGlobalWithTransport
    ).__onekeyNativeBackgroundThreadTransport = {
      getState: () => transportState,
    };
    let resolveLocalLocked!: (value: boolean) => void;
    mockLocalIsLocked.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveLocalLocked = resolve;
      }),
    );
    mockBgIsLocked.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    let resolved = false;
    const gate = whenAppUnlocked().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    // Lock starts and even settles while the local read is still pending.
    await runWithPendingNativeLock(async () => undefined);
    transportState = 'ready';
    resolveLocalLocked(false);

    await Promise.resolve();
    await Promise.resolve();
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);
    expect(resolved).toBe(false);

    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    await gate;
    expect(resolved).toBe(true);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(2);
  });

  it('retries bg serviceApp.isAppLocked after a lock starts while the RPC is in flight', async () => {
    let resolveFirstRpc!: (value: boolean) => void;
    mockBgIsLocked
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveFirstRpc = resolve;
        }),
      )
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    let resolved = false;
    const gate = whenAppUnlocked().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    let finishLock!: () => void;
    const pendingLock = runWithPendingNativeLock(
      () =>
        new Promise<void>((resolve) => {
          finishLock = resolve;
        }),
    );
    // First RPC observes stale unlocked state while the new lock is still pending.
    resolveFirstRpc(false);

    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(1);

    finishLock();
    await pendingLock;
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(2);

    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
    await gate;
    expect(resolved).toBe(true);
    expect(mockBgIsLocked).toHaveBeenCalledTimes(3);
  });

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
