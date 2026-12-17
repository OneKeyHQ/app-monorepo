import 'fake-indexeddb/auto';

import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import { EPasswordVerifyStatus } from '@onekeyhq/shared/types/password';

import localDb from '../dbs/local/localDb';
import {
  passwordAtom,
  passwordAtomInitialValue,
  passwordPersistAtom,
} from '../states/jotai/atoms/passwordLock';
import { getDesktopStartupPasswordState } from '../states/jotai/jotaiInit';
import { jotaiDefaultStore } from '../states/jotai/utils/jotaiDefaultStore';

import ServiceBootstrap from './ServiceBootstrap';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: true,
    isExtension: false,
    isNative: false,
    isWeb: false,
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      bootstrap: {
        initCriticalDone: jest.fn(),
        initCriticalStart: jest.fn(),
        initCriticalStep: jest.fn(),
      },
    },
  },
}));

jest.mock('../states/jotai/jotaiInit', () => ({
  getDesktopStartupPasswordState: jest.fn(),
}));

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    clearHyperLiquidAgentSecretSession: jest.fn(),
    readyDb: Promise.resolve(),
    restoreHyperLiquidAgentSecretSession: jest.fn(),
  },
}));

jest.mock(
  './ServiceIdentityExit/recoverInterruptedIdentityLifecycleOperations',
  () => ({
    recoverInterruptedIdentityLifecycleOperations: jest.fn(
      async () => undefined,
    ),
  }),
);

jest.mock('./ServiceIdentityExit/identityLifecycleMutex', () => ({
  markIdentityRecoveryFailed: jest.fn(),
  markIdentityRecoveryReady: jest.fn(),
}));

jest.mock('./walletProfileAnalyticsScheduler', () => ({
  scheduleWalletProfileAnalyticsChecks: jest.fn(),
}));

describe('ServiceBootstrap Desktop app session restore', () => {
  const originalDesktopApiProxyDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'desktopApiProxy',
  );

  const buildService = () => {
    const service = Object.create(
      ServiceBootstrap.prototype,
    ) as ServiceBootstrap;
    service.backgroundApi = {
      serviceHardware: {
        migrateExistingDeviceConnectProtocols: jest.fn(async () => undefined),
      },
      serviceSetting: {
        initSystemLocale: jest.fn(async () => undefined),
        refreshLocaleMessages: jest.fn(async () => undefined),
      },
    } as unknown as ServiceBootstrap['backgroundApi'];
    return service;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(getDesktopStartupPasswordState)
      .mockImplementation(async () => ({
        storage: new Map(),
        allowSessionUnlock: true,
        appLockDuration: (await passwordPersistAtom.get()).appLockDuration,
      }));
    jotaiDefaultStore.set(passwordAtom.atom(), {
      passwordVerifyStatus: { value: EPasswordVerifyStatus.DEFAULT },
      unLock: false,
    });
    jest.spyOn(passwordAtom, 'set').mockImplementation(async (update) => {
      jotaiDefaultStore.set(passwordAtom.atom(), update);
    });
    jest.spyOn(passwordPersistAtom, 'get').mockResolvedValue({
      ...passwordAtomInitialValue,
      appLockDuration: Number(ELockDuration.Never),
      isPasswordSet: true,
    });
    jest
      .spyOn(localDb, 'restoreHyperLiquidAgentSecretSession')
      .mockResolvedValue({ restored: false, unlocked: false });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (originalDesktopApiProxyDescriptor) {
      Object.defineProperty(
        globalThis,
        'desktopApiProxy',
        originalDesktopApiProxyDescriptor,
      );
    } else {
      Reflect.deleteProperty(globalThis, 'desktopApiProxy');
    }
  });

  it.each([false, true])(
    'waits for the interrupted reset decision before opening wallet storage (restart=%s)',
    async (restarting) => {
      const decision = Promise.withResolvers<boolean>();
      const waiting = Promise.withResolvers<void>();
      const service = buildService();
      service.backgroundApi.serviceApp = {
        waitForAppResetDecision: jest.fn(() => {
          waiting.resolve();
          return decision.promise;
        }),
      } as unknown as typeof service.backgroundApi.serviceApp;
      const restoreSession = jest.spyOn(
        localDb,
        'restoreHyperLiquidAgentSecretSession',
      );
      const storageReady = jest.mocked(getDesktopStartupPasswordState);
      const initialization = service.initCritical();
      await waiting.promise;
      expect(storageReady).not.toHaveBeenCalled();
      expect(restoreSession).not.toHaveBeenCalled();
      decision.resolve(restarting);
      await initialization;
      expect(storageReady).toHaveBeenCalledTimes(restarting ? 0 : 1);
    },
  );

  it.each([false, true])(
    'holds both session reads until desktop password calibration completes (already ready=%s)',
    async (ready) => {
      const getAppSessionUnlocked = jest.fn(async () => true);
      const restoreSession = jest.spyOn(
        localDb,
        'restoreHyperLiquidAgentSecretSession',
      );
      Object.defineProperty(globalThis, 'desktopApiProxy', {
        configurable: true,
        value: { security: { getAppSessionUnlocked } },
      });
      const calibration =
        Promise.withResolvers<
          Awaited<ReturnType<typeof getDesktopStartupPasswordState>>
        >();
      const waiting = Promise.withResolvers<void>();
      jest.mocked(getDesktopStartupPasswordState).mockImplementationOnce(() => {
        waiting.resolve();
        return calibration.promise;
      });
      const state = {
        storage: new Map(),
        allowSessionUnlock: false,
        appLockDuration: Number(ELockDuration.Never),
      };
      if (ready) calibration.resolve(state);
      const boot = buildService().initCritical();
      await waiting.promise;
      expect(getAppSessionUnlocked).not.toHaveBeenCalled();
      expect(restoreSession).not.toHaveBeenCalled();
      calibration.resolve(state);
      await boot;
      expect(getAppSessionUnlocked).not.toHaveBeenCalled();
      expect(restoreSession).not.toHaveBeenCalled();
      expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(false);
    },
  );

  it('rejects boot before restoring either session when startup invalidation fails', async () => {
    const getAppSessionUnlocked = jest.fn(async () => true);
    const restoreSession = jest.spyOn(
      localDb,
      'restoreHyperLiquidAgentSecretSession',
    );
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: { security: { getAppSessionUnlocked } },
    });
    const error = new DOMException(
      'fixture session invalidation',
      'InvalidStateError',
    );
    jest.mocked(getDesktopStartupPasswordState).mockRejectedValueOnce(error);
    await expect(buildService().initCritical()).rejects.toBe(error);
    expect(getAppSessionUnlocked).not.toHaveBeenCalled();
    expect(restoreSession).not.toHaveBeenCalled();
    expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(false);
  });

  it('keeps Never unlocked after renderer reload without an HLE session', async () => {
    const getAppSessionUnlocked = jest.fn(async () => true);
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: {
        security: { getAppSessionUnlocked },
      } as unknown as typeof globalThis.desktopApiProxy,
    });

    await buildService().initCritical();

    expect(getAppSessionUnlocked).toHaveBeenCalledTimes(1);
    expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(true);
  });

  it('stays locked when a new Desktop process has no unlocked session', async () => {
    const getAppSessionUnlocked = jest.fn(async () => undefined);
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: {
        security: { getAppSessionUnlocked },
      } as unknown as typeof globalThis.desktopApiProxy,
    });

    await buildService().initCritical();

    expect(getAppSessionUnlocked).toHaveBeenCalledTimes(1);
    expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(false);
  });

  it('restores the Desktop app session when HLE restoration fails', async () => {
    const getAppSessionUnlocked = jest.fn(async () => true);
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: {
        security: { getAppSessionUnlocked },
      } as unknown as typeof globalThis.desktopApiProxy,
    });
    jest
      .spyOn(localDb, 'restoreHyperLiquidAgentSecretSession')
      .mockRejectedValue(new Error('HLE restore failed'));

    await buildService().initCritical();

    expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(true);
  });
});
