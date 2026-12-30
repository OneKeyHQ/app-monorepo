/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EUpdateErrorCode,
  createUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

const INITIAL_APP_UPDATE_VALUE: IAppUpdateInfo = {
  latestVersion: '0.0.0',
  updateAt: 0,
  status: EAppUpdateStatus.done,
  updateStrategy: EUpdateStrategy.manual,
  lastUpdateDialogShownAt: undefined,
};

let appUpdateState: IAppUpdateInfo = { ...INITIAL_APP_UPDATE_VALUE };
let pendingTaskValue: any;
let failedOtaTarget: unknown;

const appUpdatePersistAtom = {
  get: jest.fn(async () => appUpdateState),
  set: jest.fn(
    async (
      valOrUpdater: IAppUpdateInfo | ((prev: IAppUpdateInfo) => IAppUpdateInfo),
    ) => {
      if (typeof valOrUpdater === 'function') {
        appUpdateState = valOrUpdater(appUpdateState);
      } else {
        appUpdateState = valOrUpdater;
      }
      return appUpdateState;
    },
  ),
};

jest.mock('../states/jotai/atoms', () => ({
  appUpdatePersistAtom,
  settingsPersistAtom: {
    get: async () => ({ enableAutoDownloadAppUpdate: true }),
  },
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: {
    get: jest.fn(async () => ({ enabled: false, settings: {} })),
    set: jest.fn(),
  },
}));

const queueJournal = new Map<string, string>();
const extraSyncObjects = new Map<string, unknown>();
const appStorageMock = {
  getItem: async (key: string) => queueJournal.get(key) ?? null,
  setItem: async (key: string, value: string) => {
    queueJournal.set(key, value);
  },
  syncStorage: {
    getObject: jest.fn((key: string) => {
      if (key === 'onekey_failed_ota_bundle') return failedOtaTarget;
      if (key === 'onekey_update_launch')
        return extraSyncObjects.get(key) ?? null;
      return pendingTaskValue;
    }),
    setObject: jest.fn(async (key: string, task: any) => {
      if (key === 'onekey_update_launch') {
        extraSyncObjects.set(key, task);
        return task;
      }
      pendingTaskValue = task;
      return pendingTaskValue;
    }),
    delete: jest.fn(async (key?: string) => {
      if (key === 'onekey_update_launch') {
        extraSyncObjects.delete(key);
        return;
      }
      pendingTaskValue = undefined;
    }),
  },
};

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: appStorageMock,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    version: '1.0.0',
    bundleVersion: '1',
    isDesktop: true,
    isExtension: false,
    isNativeAndroid: false,
  },
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => ({
  AppUpdate: {
    checkPackageAvailability: jest.fn(async () => ({
      status: 'notApplicable',
    })),
    downloadPackage: jest.fn(async () => ({
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
    })),
    verifyPackage: jest.fn(async () => undefined),
    verifyASC: jest.fn(async () => undefined),
    downloadASC: jest.fn(async () => undefined),
    installPackage: jest.fn(async () => true),
    clearPackage: jest.fn(async () => undefined),
    preflightMacInstall: jest.fn(async () => undefined),
    prepareQuitInstall: jest.fn(async () => undefined),
  },
  BundleUpdate: {
    downloadBundle: jest.fn(async () => ({
      latestVersion: '1.0.0',
      bundleVersion: '2',
      downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
    })),
    verifyBundle: jest.fn(async () => undefined),
    verifyBundleASC: jest.fn(async () => undefined),
    downloadBundleASC: jest.fn(async () => undefined),
    installBundle: jest.fn(async () => undefined),
    clearBundle: jest.fn(async () => undefined),
    resetToBuiltInBundle: jest.fn(async () => undefined),
    restart: jest.fn(),
    switchBundle: jest.fn(async () => undefined),
    isBundleExists: jest.fn(async () => false),
    verifyExtractedBundle: jest.fn(async () => undefined),
    clearAllJSBundleData: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    getFallbackBundles: jest.fn(async () => []),
    listLocalBundles: jest.fn(async () => []),
    testVerification: jest.fn(async () => false),
    testDeleteJsBundle: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    testDeleteJsRuntimeDir: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    testDeleteMetadataJson: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    testWriteEmptyMetadataJson: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    getWebEmbedPathAsync: jest.fn(async () => ''),
    getWebEmbedPath: jest.fn(() => ''),
    getNativeAppVersion: jest.fn(async () => ''),
    getSha256FromFilePath: jest.fn(async () => ''),
    getNativeBuildNumber: jest.fn(async () => ''),
    getBuiltinBundleVersion: jest.fn(async () => ''),
    getJsBundlePath: jest.fn(async () => ''),
    isSkipGpgVerificationAllowed: jest.fn(async () => false),
  },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: any) => target,
  backgroundMethod: () => (_t: any, _k: string, desc: any) => desc,
  backgroundMethodForDev: () => (_t: any, _k: string, desc: any) => desc,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      appUpdate: {
        isNeedSyncAppUpdateInfo: jest.fn(),
        fetchConfig: jest.fn(),
        endInstallPackage: jest.fn(),
        startInstallPackage: jest.fn(),
        log: jest.fn(),
        appUpdateFetchStart: jest.fn(),
        appUpdateFetchResult: jest.fn(),
        appUpdateDecisionResolved: jest.fn(),
        pendingTaskUpsertDecision: jest.fn(),
        pendingTaskCleared: jest.fn(),
        updateControlFrozenOrIgnored: jest.fn(),
        pendingTaskUnknownTypeDropped: jest.fn(),
        fullFlowRetryTriggered: jest.fn(),
        pendingRetryScheduled: jest.fn(),
        pendingPostProcessRefreshStart: jest.fn(),
        pendingPostProcessRefreshResult: jest.fn(),
        pendingTaskLockState: jest.fn(),
        pendingTaskValidation: jest.fn(),
        pendingVerifyAfterRestart: jest.fn(),
        pendingTaskEnvCheck: jest.fn(),
        pendingSwitchStart: jest.fn(),
        pendingSwitchResult: jest.fn(),
      },
      jsBundleDev: {
        fetchBundleVersions: jest.fn(),
        fetchBundleVersionsError: jest.fn(),
        fetchBundles: jest.fn(),
        fetchBundlesError: jest.fn(),
      },
      error: { log: jest.fn() },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/cacheUtils', () => ({
  memoizee: (fn: any) => fn,
  memoFn: (fn: any) => fn,
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(async () => ({
      get: jest.fn(async () => ({ data: { code: 0, data: null } })),
    })),
    getBasicClient: jest.fn(async () => ({
      get: jest.fn(async () => ({ data: { code: 0, data: null } })),
    })),
  },
}));

jest.mock('../endpoints', () => ({
  getEndpointInfo: jest.fn(async () => ({ endpoint: 'https://test.com' })),
}));

function createService() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ServiceAppUpdate = require('./ServiceAppUpdate').default;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { ServicePendingInstallTask } = require('./servicePendingInstallTask');
  const backgroundApi = {
    serviceApp: {
      resetLaunchTimesAfterUpdate: jest.fn(async () => undefined),
    },
  } as any;
  backgroundApi.servicePendingInstallTask = new ServicePendingInstallTask({
    backgroundApi,
    refreshUpdateStatus: jest.fn(async () => undefined),
  });
  const service = new ServiceAppUpdate({
    backgroundApi,
  });
  backgroundApi.serviceAppUpdate = service;
  jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(true);
  return service;
}

function resetAppUpdateState(overrides?: Partial<IAppUpdateInfo>) {
  appUpdateState = { ...INITIAL_APP_UPDATE_VALUE, ...overrides };
}

function resetPendingTask(value: any = undefined) {
  pendingTaskValue = value;
}

function makeSwitchTask(overrides: Record<string, any> = {}) {
  const now = Date.now();
  return {
    taskId: 'jsbundle:1.0.0:2',
    revision: 1,
    action: 'switch-bundle',
    type: 'jsbundle-switch',
    targetAppVersion: '1.0.0',
    targetBundleVersion: '2',
    scheduledEnvAppVersion: '1.0.0',
    scheduledEnvBundleVersion: '1',
    createdAt: now - 1000,
    expiresAt: now + 60_000,
    retryCount: 0,
    status: 'pending',
    payload: {
      appVersion: '1.0.0',
      bundleVersion: '2',
      signature: 'sig-2',
    },
    ...overrides,
  };
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const previousDesktopApi = globalThis.desktopApi;

function mockColdStart() {
  Object.assign(globalThis, { desktopApi: { processStartAt: Date.now() } });
}

describe('ServiceAppUpdate pendingInstallTask scheduling', () => {
  let service: ReturnType<typeof createService>;

  function mockReleaseInfoForFetch(releaseInfo: Record<string, any>) {
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      updateStrategy: EUpdateStrategy.seamless,
      ...releaseInfo,
    } as any);
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
  }

  function setReadyState(overrides: Record<string, any> = {}) {
    resetAppUpdateState({
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'sig-2',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        signature: 'sig-2',
        sha256: 'a'.repeat(64),
      },
      ...overrides,
    } as any);
  }

  beforeEach(() => {
    jest.useFakeTimers();
    failedOtaTarget = undefined;
    mockColdStart();
    const platformEnvMock = require('@onekeyhq/shared/src/platformEnv').default;
    platformEnvMock.version = '1.0.0';
    platformEnvMock.bundleVersion = '1';
    resetAppUpdateState();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    globalThis.desktopApi = previousDesktopApi;
    jest.useRealTimers();
  });

  test('fetchAppUpdateInfo only syncs metadata and does not create pending task before download is ready', async () => {
    mockReleaseInfoForFetch({
      version: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'sig-2',
      },
    });

    await service.fetchAppUpdateInfo(true);

    expect(pendingTaskValue).toBeUndefined();
  });

  const installer = {
    latestVersion: '2.0.0',
    downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0.zip',
    sha256: 'b'.repeat(64),
  };

  test.each([
    [false, 'reset'],
    [true, 'reset'],
    [false, 'downgrade'],
    [true, 'downgrade'],
    [false, 'replace'],
    [true, 'replace'],
  ] as const)(
    'foreground recovery cannot re-arm a revoked quit install (mac=%s, %s)',
    async (isMac, operation) => {
      const env = require('@onekeyhq/shared/src/platformEnv').default;
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevMac = env.isDesktopMac;
      env.isDesktopMac = isMac;
      const revoked = Promise.withResolvers<void>();
      const reply = Promise.withResolvers<void>();
      try {
        resetAppUpdateState({
          ...installer,
          status: EAppUpdateStatus.verifyPackage,
          updateStrategy: EUpdateStrategy.silent,
          downloadedEvent: installer,
        });
        await expect(service.readyToInstall()).resolves.toBe('Published');
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(false);
        mockReleaseInfoForFetch(
          operation === 'replace'
            ? {
                version: '3.0.0',
                downloadUrl: 'https://cdn.onekey.so/OneKey-3.0.0.zip',
                sha256: 'c'.repeat(64),
                updateStrategy: EUpdateStrategy.silent,
              }
            : {
                ...installer,
                version: installer.latestVersion,
                updateStrategy: EUpdateStrategy.manual,
              },
        );
        // Electron revokes the intent before the renderer receives its IPC reply.
        AppUpdate.prepareQuitInstall.mockImplementationOnce(() => {
          revoked.resolve();
          return reply.promise;
        });
        const withdraw =
          operation === 'reset'
            ? service.reset()
            : service.fetchAppUpdateInfo(true);
        await revoked.promise;
        const launch = service.reconcileForeground();
        await jest.advanceTimersByTimeAsync(0);
        reply.resolve();
        await Promise.all([withdraw, launch]);
        if (operation === 'replace') {
          expect(appUpdateState.latestVersion).toBe('3.0.0');
        }
        expect(appUpdateState.status).toBe(
          operation === 'reset'
            ? EAppUpdateStatus.done
            : EAppUpdateStatus.notify,
        );
        expect(pendingTaskValue).toBeUndefined();
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenLastCalledWith(
          undefined,
          {
            latestVersion: installer.latestVersion,
            downloadUrl: installer.downloadUrl,
          },
        );
      } finally {
        reply.resolve();
        env.isDesktopMac = prevMac;
      }
    },
  );

  test.each([
    [EUpdateStrategy.silent, EUpdateStrategy.seamless],
    [EUpdateStrategy.seamless, EUpdateStrategy.silent],
  ] as const)(
    'deferred startup re-arms a retained automatic installer after refresh (%s to %s)',
    async (queued, live) => {
      const { AppUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      resetAppUpdateState({
        ...installer,
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: queued,
        downloadedEvent: installer,
      });
      await expect(service.readyToInstall()).resolves.toBe('Published');
      const task = pendingTaskValue;
      mockReleaseInfoForFetch({
        ...installer,
        version: installer.latestVersion,
        updateStrategy: live,
      });
      await service.fetchAppUpdateInfo(true);
      expect(appUpdateState.updateStrategy).toBe(live);
      expect(pendingTaskValue).toEqual(task);
      expect(pendingTaskValue?.payload.updateStrategy).toBe(queued);

      AppUpdate.prepareQuitInstall.mockClear();
      jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(false);
      await service.reconcileForeground();

      expect(pendingTaskValue?.status).toBe('pending');
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
        expect.objectContaining({ ...installer, updateStrategy: live }),
      );
    },
  );

  test.each(['receipt', 'strategy'])(
    'a pending installer cannot re-arm a different %s for the same version',
    async (changed) => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      resetAppUpdateState({
        ...installer,
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: EUpdateStrategy.silent,
        downloadedEvent: installer,
      });
      await expect(service.readyToInstall()).resolves.toBe('Published');
      AppUpdate.prepareQuitInstall.mockClear();
      jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(false);
      const replacement = { ...installer, sha256: 'c'.repeat(64) };
      resetAppUpdateState({
        ...appUpdateState,
        ...(changed === 'receipt'
          ? { ...replacement, downloadedEvent: replacement }
          : { updateStrategy: EUpdateStrategy.manual }),
      });
      await service.reconcileForeground();
      if (changed === 'strategy') {
        expect(pendingTaskValue).toBeUndefined();
        expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(undefined, {
          latestVersion: installer.latestVersion,
          downloadUrl: installer.downloadUrl,
        });
      } else {
        expect(pendingTaskValue?.status).toBe('pending');
        expect(AppUpdate.prepareQuitInstall).not.toHaveBeenCalled();
      }
    },
  );

  async function queueSilentInstaller() {
    resetAppUpdateState({
      ...installer,
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.silent,
      downloadedEvent: installer,
    });
    await expect(service.readyToInstall()).resolves.toBe('Published');
  }

  test.each([0, 1, undefined])(
    'a manual downgrade revokes the same installer regardless of OTA count (%s)',
    async (jsBundleCount) => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      await queueSilentInstaller();
      mockReleaseInfoForFetch({
        ...installer,
        version: installer.latestVersion,
        jsBundleCount,
        updateStrategy: EUpdateStrategy.manual,
      });
      await service.fetchAppUpdateInfo(true);
      expect(pendingTaskValue).toBeUndefined();
      expect(appUpdateState).toMatchObject({
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.manual,
      });
      expect(AppUpdate.prepareQuitInstall).toHaveBeenLastCalledWith(undefined, {
        latestVersion: installer.latestVersion,
        downloadUrl: installer.downloadUrl,
      });
      await createService().reconcileForeground();
      expect(AppUpdate.installPackage).not.toHaveBeenCalled();
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
    },
  );

  test.each([
    'manual',
    'expired',
    'missing strategy',
    'store',
    'revocation pending',
  ] as const)(
    'startup cannot reuse or recreate a withdrawn desktop installer (%s)',
    async (scenario) => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      await queueSilentInstaller();
      const store = scenario === 'store';
      const pending = scenario === 'revocation pending';
      resetAppUpdateState({
        ...appUpdateState,
        updateStrategy:
          pending || store ? EUpdateStrategy.silent : EUpdateStrategy.manual,
        storeUrl: store ? 'https://apps.apple.com/app/onekey' : undefined,
        readyAt: Date.now() - 60_000,
      });
      if (pending) pendingTaskValue.quitRevocation = 'manual';
      if (scenario === 'expired') pendingTaskValue.expiresAt = Date.now() - 1;
      if (scenario === 'missing strategy')
        delete pendingTaskValue.payload.updateStrategy;

      await service.reconcileForeground();
      await createService().reconcileForeground();

      expect(AppUpdate.installPackage).not.toHaveBeenCalled();
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
      expect(AppUpdate.prepareQuitInstall).toHaveBeenLastCalledWith(undefined, {
        latestVersion: installer.latestVersion,
        downloadUrl: installer.downloadUrl,
      });
      expect(pendingTaskValue).toBeUndefined();
      expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
      expect(appUpdateState.readyAt).toBeUndefined();
      expect(appUpdateState.downloadedEvent).toBeUndefined();
      expect(appUpdateState.updateStrategy).toBe(
        store ? EUpdateStrategy.silent : EUpdateStrategy.manual,
      );
    },
  );

  test('startup honors the live desktop strategy after an asynchronous package probe', async () => {
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    await queueSilentInstaller();
    AppUpdate.checkPackageAvailability.mockImplementationOnce(async () => {
      resetAppUpdateState({
        ...appUpdateState,
        updateStrategy: EUpdateStrategy.manual,
      });
      return { status: 'available' };
    });
    await service.processPendingInstallTask();
    expect(AppUpdate.checkPackageAvailability).toHaveBeenCalledTimes(1);
    expect(AppUpdate.installPackage).not.toHaveBeenCalled();
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
    expect(appUpdateState.installSource).toBeUndefined();
  });

  test.each(['startup', 'verification', 'rollback'] as const)(
    'startup rechecks an old OTA queue against the live grant and bundle order (%s)',
    async (scenario) => {
      const env = require('@onekeyhq/shared/src/platformEnv').default;
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const rollback = scenario === 'rollback';
      env.bundleVersion = rollback ? '3' : '1';
      setReadyState({
        status: EAppUpdateStatus.ready,
        updateStrategy:
          scenario === 'verification'
            ? EUpdateStrategy.seamless
            : EUpdateStrategy.manual,
        // A cached flag alone must not authorize a newer bundle.
        isRollbackTarget: !rollback,
      });
      resetPendingTask(
        makeSwitchTask({ scheduledEnvBundleVersion: env.bundleVersion }),
      );
      if (scenario !== 'startup')
        BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
      if (scenario === 'verification') {
        BundleUpdate.verifyExtractedBundle.mockImplementationOnce(async () => {
          resetAppUpdateState({
            ...appUpdateState,
            updateStrategy: EUpdateStrategy.manual,
          });
        });
      }
      await service.processPendingInstallTask();
      expect(BundleUpdate.switchBundle).toHaveBeenCalledTimes(rollback ? 1 : 0);
      expect(BundleUpdate.verifyExtractedBundle).toHaveBeenCalledTimes(
        scenario === 'startup' ? 0 : 1,
      );
      if (rollback) {
        expect(pendingTaskValue?.status).toBe('applied_waiting_verify');
      } else {
        expect(pendingTaskValue).toBeUndefined();
        expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
        expect(appUpdateState.downloadedEvent).toBeUndefined();
        expect(
          appUpdateState.fullFlowRetryByTarget?.['1.0.0:2'],
        ).toBeUndefined();
      }
    },
  );

  test('startup retries an unconfirmed quit revocation without consuming an install attempt', async () => {
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    await queueSilentInstaller();
    pendingTaskValue.quitRevocation = 'manual';
    AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.storageError,
        step: 'cleanup',
      }),
    );
    await service.reconcileForeground();
    expect(pendingTaskValue).toMatchObject({
      status: 'pending',
      quitRevocation: 'manual',
      retryCount: 0,
    });
    expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
    await createService().reconcileForeground();
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
    expect(AppUpdate.installPackage).not.toHaveBeenCalled();
  });

  test('a withdrawn OTA cannot launch while native identity is unavailable for rollback', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const identity = createDeferred<string>();
    const reading = createDeferred();
    BundleUpdate.getJsBundlePath
      .mockResolvedValueOnce('/custom')
      .mockResolvedValueOnce('/custom');
    BundleUpdate.getNativeBuildNumber.mockImplementationOnce(() => {
      reading.resolve();
      return identity.promise;
    });
    setReadyState({ status: EAppUpdateStatus.ready });
    resetPendingTask(makeSwitchTask());
    mockReleaseInfoForFetch({
      version: '1.0.0',
      jsBundleCount: 0,
      updateStrategy: EUpdateStrategy.manual,
    });
    const refresh = service.fetchAppUpdateInfo(true);
    await reading.promise;
    const beforeRead = pendingTaskValue;
    identity.reject(new Error('native identity unavailable'));
    await refresh;
    expect(beforeRead).toBeUndefined();
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
    await createService().processPendingInstallTask();
    expect(BundleUpdate.switchBundle).not.toHaveBeenCalled();
    await service.fetchAppUpdateInfo(true);
    expect(pendingTaskValue?.targetBundleVersion).toBe('0');
  });

  test('renderer recovery keeps polling while the verified OTA waits for relaunch', async () => {
    setReadyState();
    await service.readyToInstall();
    const poll = jest
      .spyOn(service, 'getAppLatestInfo')
      .mockResolvedValue(undefined);
    expect(await service.reconcileForeground()).toBeUndefined();
    await jest.advanceTimersByTimeAsync(0);
    expect(pendingTaskValue?.status).toBe('pending');
    poll.mockClear().mockResolvedValue({
      version: '1.0.0',
      jsBundleCount: 0,
      updateStrategy: EUpdateStrategy.manual,
    });
    await jest.advanceTimersByTimeAsync(91 * 60_000);
    expect(poll).toHaveBeenCalled();
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
  });

  test('renderer recovery logs a failed poll without consuming the queued OTA', async () => {
    setReadyState();
    await service.readyToInstall();
    const queued = pendingTaskValue;
    const { defaultLogger } = jest.requireMock<{
      defaultLogger: { app: { appUpdate: { log: jest.Mock } } };
    }>('@onekeyhq/shared/src/logger/logger');
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockRejectedValueOnce(
        createUpdateError({ code: EUpdateErrorCode.timeout, step: 'download' }),
      );
    expect(await service.reconcileForeground()).toBeUndefined();
    expect(pendingTaskValue).toEqual(queued);
    expect(defaultLogger.app.appUpdate.log).toHaveBeenCalledWith(
      `Desktop OTA refresh after reload failed: ${EUpdateErrorCode.timeout}`,
    );
  });

  test('a changelog refresh presents a newly mandatory verified OTA', async () => {
    setReadyState({ updateStrategy: EUpdateStrategy.silent });
    await service.readyToInstall();
    mockReleaseInfoForFetch({
      version: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: appUpdateState.jsBundle,
      updateStrategy: EUpdateStrategy.force,
    });
    const emit = jest.spyOn(appEventBus, 'emit');
    await service.fetchAppUpdateInfo(true, { background: true });
    await jest.advanceTimersByTimeAsync(0);
    expect(appUpdateState.updateStrategy).toBe(EUpdateStrategy.force);
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.StartAutoDownloadUpdate,
      expect.objectContaining({ promptForce: true }),
    );
  });

  test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
    'restores a verified OTA after force withdrawal to strategy %s',
    async (updateStrategy) => {
      setReadyState({ updateStrategy });
      await service.readyToInstall();
      const { jsBundle, downloadedEvent } = appUpdateState;
      const release = { version: '1.0.0', jsBundleVersion: '2', jsBundle };
      mockReleaseInfoForFetch({
        ...release,
        updateStrategy: EUpdateStrategy.force,
      });
      await service.fetchAppUpdateInfo();
      expect(pendingTaskValue).toBeUndefined();
      mockReleaseInfoForFetch({ ...release, updateStrategy });
      await service.fetchAppUpdateInfo();
      expect(appUpdateState).toMatchObject({
        status: EAppUpdateStatus.ready,
        updateStrategy,
        downloadedEvent,
      });
      expect(pendingTaskValue).toMatchObject({
        status: 'pending',
        targetBundleVersion: '2',
      });
    },
  );

  test('a manual OTA can retire its exact queued revision after isolated atom loss', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    setReadyState();
    const { jsBundle } = appUpdateState;
    await service.readyToInstall();
    expect(pendingTaskValue?.targetBundleVersion).toBe('2');
    BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
    BundleUpdate.switchBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'install',
      }),
    );
    jest.setSystemTime(Date.now() + 1000);
    mockColdStart();
    await createService().processPendingInstallTask();
    expect(pendingTaskValue?.retryCount).toBe(1);
    const nextRetryAt = Number(pendingTaskValue.nextRetryAt);
    BundleUpdate.switchBundle.mockClear();
    resetAppUpdateState();
    mockReleaseInfoForFetch({
      version: '1.0.0',
      jsBundleVersion: '2',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    await service.fetchAppUpdateInfo(true);
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState).toMatchObject(INITIAL_APP_UPDATE_VALUE);
    jest.setSystemTime(nextRetryAt + 1);
    await createService().processPendingInstallTask();
    expect(BundleUpdate.switchBundle).not.toHaveBeenCalled();
  });

  test.each([0, 1, undefined])(
    'only an explicit empty OTA collection retires a legacy switch on builtin (%s)',
    async (jsBundleCount) => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      setReadyState({ status: EAppUpdateStatus.ready });
      resetPendingTask(makeSwitchTask());
      mockReleaseInfoForFetch({
        version: '1.0.0',
        jsBundleCount,
        updateStrategy: EUpdateStrategy.manual,
      });
      await service.fetchAppUpdateInfo(true);
      if (jsBundleCount === 0) {
        expect(pendingTaskValue).toBeUndefined();
        expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
        expect(appUpdateState.downloadedEvent).toBeUndefined();
      } else {
        expect(pendingTaskValue?.status).toBe('pending');
      }
      if (jsBundleCount !== 0)
        BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
      await createService().processPendingInstallTask();
      expect(BundleUpdate.switchBundle).toHaveBeenCalledTimes(
        jsBundleCount === 0 ? 0 : 1,
      );
    },
  );

  test.each(['builtin', 'store'])(
    'startup during %s revocation cannot claim the old installer',
    async (channel) => {
      const { AppUpdate, BundleUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock; installPackage: jest.Mock };
        BundleUpdate: { getJsBundlePath: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      await queueSilentInstaller();
      if (channel === 'builtin')
        BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom');
      mockReleaseInfoForFetch(
        channel === 'builtin'
          ? {
              version: '1.0.0',
              jsBundleCount: 0,
              updateStrategy: EUpdateStrategy.manual,
            }
          : {
              version: installer.latestVersion,
              storeUrl: 'https://apps.microsoft.com/detail/abc',
              updateStrategy: EUpdateStrategy.manual,
            },
      );
      const revoked = createDeferred();
      const reply = createDeferred();
      AppUpdate.prepareQuitInstall.mockImplementationOnce(() => {
        revoked.resolve();
        return reply.promise;
      });
      const refresh = service.fetchAppUpdateInfo(true);
      await revoked.promise;
      const launch = service.processPendingInstallTask();
      await jest.advanceTimersByTimeAsync(0);
      try {
        expect(pendingTaskValue?.quitRevocation).toBe('withdraw');
        expect(AppUpdate.installPackage).not.toHaveBeenCalled();
      } finally {
        reply.resolve();
        await Promise.all([refresh, launch]);
      }
      expect(AppUpdate.installPackage).not.toHaveBeenCalled();
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
      if (channel === 'builtin')
        expect(pendingTaskValue?.targetBundleVersion).toBe('0');
      else
        expect(appUpdateState.storeUrl).toBe(
          'https://apps.microsoft.com/detail/abc',
        );
    },
  );

  test('an interrupted replacement never reoffers the superseded installer', async () => {
    const { AppUpdate } = jest.requireMock<{
      AppUpdate: { prepareQuitInstall: jest.Mock; installPackage: jest.Mock };
    }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
    await queueSilentInstaller();
    pendingTaskValue.quitRevocation = 'withdraw';
    await createService().reconcileForeground();
    expect(AppUpdate.installPackage).not.toHaveBeenCalled();
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
    expect(appUpdateState.downloadUrl).toBeUndefined();
    expect(appUpdateState.downloadedEvent).toBeUndefined();
  });

  test('builtin rollback revokes the prepared shell before replacing its queue entry', async () => {
    const {
      AppUpdate,
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    await queueSilentInstaller();
    BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom/bundle.js');
    mockReleaseInfoForFetch({
      version: '1.0.0',
      jsBundleCount: 0,
      updateStrategy: EUpdateStrategy.manual,
    });
    const revoked = createDeferred();
    const reply = createDeferred();
    AppUpdate.prepareQuitInstall.mockImplementationOnce(() => {
      revoked.resolve();
      return reply.promise;
    });
    const refresh = service.fetchAppUpdateInfo(true);
    await revoked.promise;
    expect(pendingTaskValue?.type).toBe('app-install');
    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
    reply.resolve();
    await refresh;
    expect(AppUpdate.prepareQuitInstall).toHaveBeenLastCalledWith(undefined, {
      latestVersion: installer.latestVersion,
      downloadUrl: installer.downloadUrl,
    });
    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      targetBundleVersion: '0',
    });
    expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
  });

  test('a previous OTA crash does not suppress an unrelated legacy desktop installer', async () => {
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const previous = globalThis.desktopApi;
    Object.assign(globalThis, {
      desktopApi: { processStartAt: Date.now() - 1000 },
    });
    try {
      failedOtaTarget = { appVersion: '1.0.0', bundleVersion: '9' };
      const readyAt = Date.now() - 60_000;
      resetAppUpdateState({
        ...installer,
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        readyAt,
        downloadedEvent: installer,
      });
      await service.reconcileForeground();
      expect(appUpdateState.ignoredTargets?.['1.0.0:9']?.reason).toBe(
        'BOOT_FAILED',
      );
      expect(AppUpdate.installPackage).toHaveBeenCalledTimes(1);
      expect(AppUpdate.installPackage).toHaveBeenCalledWith(
        expect.objectContaining({
          latestVersion: installer.latestVersion,
          installSource: 'startup',
        }),
      );
      expect(pendingTaskValue).toMatchObject({
        createdAt: readyAt,
        status: 'applied_waiting_verify',
      });
    } finally {
      globalThis.desktopApi = previous;
    }
  });

  test('a stale package loss cannot invalidate a later release', async () => {
    setReadyState({ status: EAppUpdateStatus.ready });
    const expected = appUpdateState;
    setReadyState({
      status: EAppUpdateStatus.ready,
      currentUpdateAttemptId: 'new-attempt',
    });
    await service.reconcileAppShellPackage({
      expected,
      forceMissing: true,
      allowJsBundle: true,
    });
    expect(appUpdateState.downloadedEvent?.bundleVersion).toBe('2');
    expect(appUpdateState.currentUpdateAttemptId).toBe('new-attempt');
    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
  });

  test('an older fetch cannot retire the newer pending release', async () => {
    setReadyState();
    expect(await service.readyToInstall()).toBe('Published');
    const task = pendingTaskValue;
    const latest = {
      version: '1.0.0',
      jsBundleVersion: '2',
      updateStrategy: EUpdateStrategy.seamless,
      jsBundle: appUpdateState.jsBundle,
    };
    mockReleaseInfoForFetch(latest);
    const start = Promise.withResolvers<void>();
    const late = Promise.withResolvers<typeof latest>();
    jest.spyOn(service, 'getAppLatestInfo').mockImplementationOnce(async () => {
      start.resolve();
      return late.promise;
    });
    const first = service.fetchAppUpdateInfo(true);
    await start.promise;
    await service.fetchAppUpdateInfo(true);
    late.resolve({ ...latest, jsBundleVersion: '1' });
    await first;
    expect(pendingTaskValue).toEqual(task);
    expect(appUpdateState.jsBundleVersion).toBe('2');
    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
  });

  test.each([
    [false, true],
    [true, true],
    [false, false],
    [true, false],
  ])(
    'interrupted queue commit rollback=%s matching=%s',
    async (rollback, matching) => {
      const env = require('@onekeyhq/shared/src/platformEnv').default;
      env.bundleVersion = rollback ? '3' : '1';
      setReadyState({
        updateStrategy: rollback
          ? EUpdateStrategy.manual
          : EUpdateStrategy.seamless,
      });
      const { recoverUpdateQueue } = require('./appUpdateQueue');
      const {
        Event,
      } = require('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');
      const store = appStorageMock.setItem;
      let lost = false;
      const fault = jest
        .spyOn(appStorageMock, 'setItem')
        .mockImplementation(async (key, value) => {
          if (key === 'app-update:queue-intent:v1' && value === '' && !lost) {
            lost = true;
            return Promise.reject(new Error('lost queue commit'));
          }
          await store(key, value);
        });
      try {
        await service.readyToInstall();
      } finally {
        fault.mockRestore();
      }
      expect(lost).toBe(true);
      expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
      expect(pendingTaskValue).toMatchObject({ status: 'pending' });
      if (!matching)
        pendingTaskValue = {
          ...pendingTaskValue,
          revision: pendingTaskValue.revision + 1,
        };
      const saved = pendingTaskValue;
      expect(await recoverUpdateQueue()).toBe(
        matching ? Event.Stored : Event.Rejected,
      );
      expect(pendingTaskValue).toBe(saved);
      expect(await recoverUpdateQueue()).toBeUndefined();
    },
  );

  test('readyToInstall creates pending jsbundle task after download/verify completes', async () => {
    setReadyState();

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      action: 'switch-bundle',
      targetAppVersion: '1.0.0',
      targetBundleVersion: '2',
      scheduledEnvAppVersion: '1.0.0',
      scheduledEnvBundleVersion: '1',
      status: 'pending',
      payload: {
        appVersion: '1.0.0',
        bundleVersion: '2',
        signature: 'sig-2',
      },
    });
  });

  test('readyToInstall keeps a verified bundle ready when its signed download URL rotates', async () => {
    setReadyState({
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/re-signed-bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'sig-2',
      },
    });

    await service.readyToInstall();

    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      targetBundleVersion: '2',
    });
  });

  test('readyToInstall creates appshell pending task for seamless app update', async () => {
    setReadyState({
      latestVersion: '2.0.0',
      jsBundleVersion: '1',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      type: 'app-install',
      action: 'install-app',
      targetAppVersion: '2.0.0',
      payload: {
        latestVersion: '2.0.0',
        channel: 'direct',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });
  });

  test('native app-shell pending task keeps the verified URL after a feed re-sign', async () => {
    const env = require('@onekeyhq/shared/src/platformEnv').default;
    const previous = env.isDesktop;
    env.isDesktop = false;
    try {
      setReadyState({
        latestVersion: '2.0.0',
        jsBundleVersion: '1',
        downloadUrl: 'https://cdn.onekey.so/new-app-2.0.0.apk',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/verified-app-2.0.0.apk',
        },
      });

      await service.readyToInstall();

      expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
      expect(pendingTaskValue).toMatchObject({
        type: 'app-install',
        payload: {
          downloadUrl: 'https://cdn.onekey.so/verified-app-2.0.0.apk',
        },
      });
    } finally {
      env.isDesktop = previous;
    }
  });

  test('readyToInstall publishes ready only after the pending task is durable', async () => {
    let statusWhenPendingTaskWasWritten: EAppUpdateStatus | undefined;
    appStorageMock.syncStorage.setObject.mockImplementationOnce(
      async (_key: string, task: any) => {
        statusWhenPendingTaskWasWritten = appUpdateState.status;
        pendingTaskValue = task;
        return pendingTaskValue;
      },
    );
    setReadyState({
      latestVersion: '2.0.0',
      jsBundleVersion: '1',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.readyToInstall();

    expect(statusWhenPendingTaskWasWritten).toBe(
      EAppUpdateStatus.verifyPackage,
    );
    expect(pendingTaskValue).toMatchObject({
      type: 'app-install',
      status: 'pending',
    });
    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
  });

  test('readyToInstall does not create pending task for non-seamless strategy', async () => {
    setReadyState({
      updateStrategy: EUpdateStrategy.manual,
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('readyToInstall does not replace an in-progress running task with newer target', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:2',
        targetBundleVersion: '2',
        status: 'running',
        runningStartedAt: Date.now(),
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '2',
          signature: 'sig-2',
        },
      }),
    );
    setReadyState({
      jsBundleVersion: '3',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v3.zip',
        fileSize: 1024,
        sha256: 'b'.repeat(64),
        signature: 'sig-3',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '3',
        downloadUrl: 'https://cdn.onekey.so/bundle-v3.zip',
        signature: 'sig-3',
        sha256: 'b'.repeat(64),
      },
    });

    expect(await service.readyToInstall()).toBe('Rejected');
    expect(appUpdateState.status).toBe(EAppUpdateStatus.verifyPackage);

    expect(pendingTaskValue).toMatchObject({
      taskId: 'jsbundle:1.0.0:2',
      targetBundleVersion: '2',
      status: 'running',
    });
  });

  test('reset does not clear pending task storage', async () => {
    const task = makeSwitchTask({ taskId: 'task-persist' });
    resetPendingTask(task);
    jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(appUpdateState);

    await service.reset();

    expect(pendingTaskValue).toEqual(task);
  });

  test('readyToInstall rejected when status is not verifyPackage or ready', async () => {
    resetAppUpdateState({
      status: EAppUpdateStatus.downloadPackage,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        signature: 'sig-2',
        sha256: 'a'.repeat(64),
      },
    } as any);

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
    // Status should remain unchanged (not set to ready)
    expect(appUpdateState.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  test('rollback with non-seamless strategy creates pending task via readyToInstall', async () => {
    const platformEnvMock = require('@onekeyhq/shared/src/platformEnv').default;
    platformEnvMock.bundleVersion = '3';
    setReadyState({
      updateStrategy: EUpdateStrategy.manual,
      jsBundleVersion: '2',
    });

    await service.readyToInstall();

    // Rollback bypasses strategy check — pending task should be created
    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      targetBundleVersion: '2',
    });
  });
});

describe('processPendingInstallTask', () => {
  let service: ReturnType<typeof createService>;
  let pendingTaskService: any;
  let autoUpdate: any;

  beforeEach(() => {
    jest.useFakeTimers();
    failedOtaTarget = undefined;
    jest.setSystemTime(new Date('2026-03-12T00:00:00.000Z'));
    mockColdStart();
    const platformEnvMock = require('@onekeyhq/shared/src/platformEnv').default;
    platformEnvMock.version = '1.0.0';
    platformEnvMock.bundleVersion = '1';
    resetAppUpdateState();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
    pendingTaskService = service.backgroundApi.servicePendingInstallTask;
    autoUpdate = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    autoUpdate.BundleUpdate.isBundleExists.mockResolvedValue(true);
    autoUpdate.BundleUpdate.verifyExtractedBundle.mockResolvedValue(undefined);
  });

  afterEach(() => {
    globalThis.desktopApi = previousDesktopApi;
    jest.useRealTimers();
  });

  test('pending -> running -> applied_waiting_verify success path', async () => {
    resetPendingTask(makeSwitchTask());

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'applied_waiting_verify',
      retryCount: 0,
    });
    expect(autoUpdate.BundleUpdate.switchBundle).toHaveBeenCalledTimes(1);
  });

  test('discards a crashed target before the splash pending-task processor can reinstall it', async () => {
    failedOtaTarget = { appVersion: '1.0.0', bundleVersion: '2' };
    resetPendingTask(makeSwitchTask());
    resetAppUpdateState({
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
      downloadedEvent: { latestVersion: '1.0.0', bundleVersion: '2' },
    });

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(autoUpdate.BundleUpdate.switchBundle).not.toHaveBeenCalled();
    expect(autoUpdate.BundleUpdate.restart).not.toHaveBeenCalled();
    expect(appUpdateState.status).toBe(EAppUpdateStatus.done);
    expect(appUpdateState.downloadedEvent).toBeUndefined();
    expect(appUpdateState.ignoredTargets?.['1.0.0:2']?.reason).toBe(
      'BOOT_FAILED',
    );
  });

  test('allows a different pending bundle after quarantining the crashed target', async () => {
    failedOtaTarget = { appVersion: '1.0.0', bundleVersion: '2' };
    resetPendingTask(
      makeSwitchTask({
        targetBundleVersion: '3',
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '3',
          signature: 'sig-3',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(autoUpdate.BundleUpdate.switchBundle).toHaveBeenCalledWith({
      appVersion: '1.0.0',
      bundleVersion: '3',
      signature: 'sig-3',
    });
    expect(pendingTaskValue.status).toBe('applied_waiting_verify');
    expect(appUpdateState.freezeUntil).toBeUndefined();
  });

  test('pending -> running -> fail -> retry when retryCount < MAX_TASK_RETRY', async () => {
    autoUpdate.BundleUpdate.switchBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'install',
      }),
    );
    resetPendingTask(makeSwitchTask({ retryCount: 0 }));

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'pending',
      retryCount: 1,
      lastError: EUpdateErrorCode.networkError,
    });
    expect(pendingTaskValue.nextRetryAt).toBeGreaterThan(Date.now());
  });

  test('retry exhausted -> freezeAndIgnoreTarget', async () => {
    autoUpdate.BundleUpdate.switchBundle.mockRejectedValueOnce(
      createUpdateError({ code: EUpdateErrorCode.timeout, step: 'install' }),
    );
    resetPendingTask(makeSwitchTask({ retryCount: 2 }));

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.freezeUntil).toBeGreaterThan(Date.now());
    expect(appUpdateState.ignoredTargets?.['1.0.0:2']).toMatchObject({
      reason: 'RETRY_EXHAUSTED',
    });
  });

  test.each([
    EUpdateErrorCode.integrityFailed,
    EUpdateErrorCode.securityRejected,
    EUpdateErrorCode.unknown,
  ])('%s ends the task without a network or full-flow retry', async (code) => {
    resetAppUpdateState({
      latestVersion: '1.0.0',
      updateStrategy: EUpdateStrategy.seamless,
      status: EAppUpdateStatus.ready,
    });
    autoUpdate.BundleUpdate.switchBundle.mockRejectedValueOnce(
      createUpdateError({ code, step: 'install' }),
    );
    resetPendingTask(makeSwitchTask());

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.updateError).toMatchObject({ code, step: 'install' });
    expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
    expect(appUpdateState.freezeUntil).toBeUndefined();
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingRetryScheduled).not.toHaveBeenCalled();
    expect(logger.fullFlowRetryTriggered).not.toHaveBeenCalled();
  });

  test.each([EUpdateErrorCode.cancelled, EUpdateErrorCode.timeout])(
    'failed handoff leaves a newer target task untouched (%s)',
    async (code) => {
      const newerTask = makeSwitchTask({
        taskId: 'jsbundle:1.0.0:3',
        revision: 2,
        targetBundleVersion: '3',
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '3',
          signature: 'sig-3',
        },
      });
      autoUpdate.BundleUpdate.switchBundle.mockImplementationOnce(async () => {
        resetPendingTask(newerTask);
        throw createUpdateError({
          code,
          step: 'install',
        });
      });
      resetPendingTask(makeSwitchTask());

      await service.processPendingInstallTask();

      expect(pendingTaskValue).toEqual(newerTask);
      expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
      const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
        .app.appUpdate;
      expect(logger.pendingRetryScheduled).not.toHaveBeenCalled();
      expect(logger.fullFlowRetryTriggered).not.toHaveBeenCalled();
    },
  );

  test('expired task is cleared', async () => {
    resetPendingTask(makeSwitchTask({ expiresAt: Date.now() - 1 }));

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('invalid task payload is cleared', async () => {
    resetPendingTask(
      makeSwitchTask({
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '2',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('applied_waiting_verify + target aligned -> clear success', async () => {
    resetAppUpdateState({
      ignoredTargets: {
        '1.0.0:1': {
          reason: 'RETRY_EXHAUSTED',
          createdAt: Date.now() - 1000,
          expiresAt: Date.now() + 60_000,
        },
      },
      fullFlowRetryByTarget: {
        '1.0.0:1': {
          count: 1,
          updatedAt: Date.now() - 1000,
        },
      },
    });
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:1',
        targetBundleVersion: '1',
        status: 'applied_waiting_verify',
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '1',
          signature: 'sig-1',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.ignoredTargets?.['1.0.0:1']).toBeUndefined();
    expect(appUpdateState.fullFlowRetryByTarget?.['1.0.0:1']).toBeUndefined();
  });

  test('applied_waiting_verify mismatch ends the task without retry', async () => {
    resetPendingTask(
      makeSwitchTask({
        status: 'applied_waiting_verify',
        targetBundleVersion: '2',
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '2',
          signature: 'sig-2',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
  });

  test('stale running task (>5m) marks interrupted and retries', async () => {
    resetPendingTask(
      makeSwitchTask({
        status: 'running',
        runningStartedAt: Date.now() - 6 * 60 * 1000,
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'pending',
      retryCount: 1,
      lastError: EUpdateErrorCode.unknown,
    });
    expect(pendingTaskValue.nextRetryAt).toBeGreaterThan(Date.now());
  });

  test('concurrent/reentrant invocation is rejected by lock', async () => {
    const deferred = createDeferred<void>();
    autoUpdate.BundleUpdate.switchBundle.mockImplementationOnce(
      () => deferred.promise,
    );
    resetPendingTask(makeSwitchTask());

    const firstCall = service.processPendingInstallTask();
    const secondCall = service.processPendingInstallTask();

    await secondCall;
    expect(
      require('@onekeyhq/shared/src/logger/logger').defaultLogger.app.appUpdate
        .pendingTaskLockState,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        lockState: 'reentrant',
        lockHeldMs: expect.any(Number),
      }),
    );

    deferred.resolve();
    await firstCall;
    expect(autoUpdate.BundleUpdate.switchBundle).toHaveBeenCalledTimes(1);
  });

  test('lock timeout recovers and continues processing', async () => {
    resetPendingTask(makeSwitchTask());
    pendingTaskService.isProcessingPendingTask = true;
    pendingTaskService.pendingTaskLockAcquiredAt = Date.now() - 31_000;

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'applied_waiting_verify',
    });
    expect(
      require('@onekeyhq/shared/src/logger/logger').defaultLogger.app.appUpdate
        .pendingTaskLockState,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        lockState: 'timeout',
      }),
      'warn',
    );
  });

  test('env mismatch (neither target nor scheduled) drops task', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:9.9.9:9',
        targetAppVersion: '9.9.9',
        targetBundleVersion: '9',
        scheduledEnvAppVersion: '8.8.8',
        scheduledEnvBundleVersion: '8',
        payload: {
          appVersion: '9.9.9',
          bundleVersion: '9',
          signature: 'sig-9',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(autoUpdate.BundleUpdate.switchBundle).not.toHaveBeenCalled();
  });

  test('skip execution when nextRetryAt is not reached', async () => {
    resetPendingTask(
      makeSwitchTask({
        nextRetryAt: Date.now() + 60_000,
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'pending',
      retryCount: 0,
    });
    expect(autoUpdate.BundleUpdate.switchBundle).not.toHaveBeenCalled();
  });

  test('target already aligned -> clear without execution', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:1',
        targetBundleVersion: '1',
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '1',
          signature: 'sig-1',
        },
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(autoUpdate.BundleUpdate.switchBundle).not.toHaveBeenCalled();
  });

  test('failed task is self-healed by clearing', async () => {
    resetPendingTask(
      makeSwitchTask({
        status: 'failed',
        lastError: EUpdateErrorCode.networkError,
      }),
    );

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('integrity failure during extracted-bundle verification is terminal', async () => {
    autoUpdate.BundleUpdate.isBundleExists.mockResolvedValue(true);
    autoUpdate.BundleUpdate.verifyExtractedBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      }),
    );
    resetPendingTask(makeSwitchTask({ retryCount: 0 }));

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.fullFlowRetryTriggered).not.toHaveBeenCalled();
    expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
  });

  test('stale running + retryCount=2 -> immediate exhaustion and freeze', async () => {
    autoUpdate.BundleUpdate.switchBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'install',
      }),
    );
    resetPendingTask(
      makeSwitchTask({
        status: 'running',
        retryCount: 2,
        runningStartedAt: Date.now() - 10 * 60 * 1000,
      }),
    );

    await service.processPendingInstallTask();

    // INTERRUPTED retry bumps retryCount to 3 -> exhausted -> freeze
    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.freezeUntil).toBeGreaterThan(Date.now());
  });

  test('unsupported app-install channel is terminal', async () => {
    resetPendingTask({
      taskId: 'appShell:2.0.0:store',
      revision: 1,
      action: 'install-app',
      type: 'app-install',
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      scheduledEnvAppVersion: '1.0.0',
      scheduledEnvBundleVersion: '1',
      createdAt: Date.now() - 1000,
      expiresAt: Date.now() + 60_000,
      retryCount: 0,
      status: 'pending',
      payload: {
        latestVersion: '2.0.0',
        channel: 'store',
        storeUrl: 'https://play.google.com/store/apps/details?id=test',
      },
    });

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
  });

  test('appshell APP_PACKAGE_MISSING triggers full-flow re-download', async () => {
    // Clear downloadedEvent from atom
    resetAppUpdateState({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
      downloadedEvent: undefined,
    });
    resetPendingTask({
      taskId: 'appShell:2.0.0:direct',
      revision: 1,
      action: 'install-app',
      type: 'app-install',
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      scheduledEnvAppVersion: '1.0.0',
      scheduledEnvBundleVersion: '1',
      createdAt: Date.now() - 1000,
      expiresAt: Date.now() + 60_000,
      retryCount: 0,
      status: 'pending',
      payload: {
        latestVersion: '2.0.0',
        channel: 'direct',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
    expect(appUpdateState.fullFlowRetryByTarget?.['2.0.0:1']?.count).toBe(1);
  });

  test('busy desktop restart leaves pending app install ready without consuming retry budget', async () => {
    resetAppUpdateState({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
    });
    resetPendingTask({
      taskId: 'appShell:2.0.0:direct',
      revision: 1,
      action: 'install-app',
      type: 'app-install',
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      scheduledEnvAppVersion: '1.0.0',
      scheduledEnvBundleVersion: '1',
      createdAt: Date.now() - 1000,
      expiresAt: Date.now() + 60_000,
      retryCount: 0,
      status: 'pending',
      payload: {
        latestVersion: '2.0.0',
        channel: 'direct',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });
    jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(false);

    expect(await service.processPendingInstallTask()).toBe(false);
    expect(pendingTaskValue).toMatchObject({
      status: 'pending',
      retryCount: 0,
    });
    expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
  });

  test('repeated app-install UAC cancellations keep the task pending for another attempt', async () => {
    resetAppUpdateState({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });
    resetPendingTask({
      ...makeSwitchTask(),
      taskId: 'appShell:2.0.0:direct',
      action: 'install-app',
      type: 'app-install',
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      payload: {
        latestVersion: '2.0.0',
        channel: 'direct',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });
    autoUpdate.AppUpdate.installPackage.mockRejectedValue(
      createUpdateError({ code: EUpdateErrorCode.cancelled, step: 'install' }),
    );
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await service.processPendingInstallTask();
      expect(pendingTaskValue).toMatchObject({
        status: 'pending',
        retryCount: 0,
      });
      expect(pendingTaskValue.runningStartedAt).toBeUndefined();
      expect(pendingTaskValue.nextRetryAt).toBeUndefined();
      expect(appUpdateState.freezeUntil).toBeUndefined();
      expect(appUpdateState.ignoredTargets).toEqual({});
    }
    expect(autoUpdate.AppUpdate.installPackage).toHaveBeenCalledTimes(3);
    autoUpdate.AppUpdate.installPackage.mockResolvedValue(true);
    await service.processPendingInstallTask();
    expect(pendingTaskValue.status).toBe('applied_waiting_verify');
    expect(autoUpdate.AppUpdate.installPackage).toHaveBeenCalledTimes(4);
  });

  test('app-install restart mismatch waits during external installer grace period', async () => {
    resetPendingTask({
      taskId: 'appShell:2.0.0:direct',
      revision: 1,
      action: 'install-app',
      type: 'app-install',
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      scheduledEnvAppVersion: '1.0.0',
      scheduledEnvBundleVersion: '1',
      createdAt: Date.now() - 5000,
      expiresAt: Date.now() + 60_000,
      retryCount: 0,
      status: 'applied_waiting_verify',
      runningStartedAt: Date.now() - 60_000,
      payload: {
        latestVersion: '2.0.0',
        channel: 'direct',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.processPendingInstallTask();

    expect(pendingTaskValue).toMatchObject({
      status: 'applied_waiting_verify',
      retryCount: 0,
    });
    expect(autoUpdate.AppUpdate.installPackage).not.toHaveBeenCalled();
    expect(appUpdateState.fullFlowRetryByTarget).toEqual({});
  });
});

describe('syncPendingInstallTaskWithReleaseInfo', () => {
  let service: ReturnType<typeof createService>;

  function setReadyState(overrides: Record<string, any> = {}) {
    resetAppUpdateState({
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'sig-2',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        signature: 'sig-2',
        sha256: 'a'.repeat(64),
      },
      ...overrides,
    } as any);
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-03-12T00:00:00.000Z'));
    const platformEnvMock = require('@onekeyhq/shared/src/platformEnv').default;
    platformEnvMock.version = '1.0.0';
    platformEnvMock.bundleVersion = '1';
    resetAppUpdateState();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('frozen target prevents task creation', async () => {
    setReadyState({
      freezeUntil: Date.now() + 60_000,
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingTaskUpsertDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertAction: 'drop',
        reason: 'frozen',
      }),
    );
  });

  test('ignored target prevents task creation', async () => {
    setReadyState({
      ignoredTargets: {
        '1.0.0:2': {
          reason: 'RETRY_EXHAUSTED',
          createdAt: Date.now() - 1000,
          expiresAt: Date.now() + 60_000,
        },
      },
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingTaskUpsertDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertAction: 'drop',
        reason: 'ignored_target',
      }),
    );
  });

  test('stale_request_seq drops incoming task', async () => {
    // Pre-populate with a task that has a revision higher than any nextRequestSeq can produce
    resetPendingTask(makeSwitchTask({ revision: Number.MAX_SAFE_INTEGER }));
    setReadyState();

    await service.readyToInstall();

    // Task should not be overwritten because existing revision > new requestSeq
    expect(pendingTaskValue).toMatchObject({
      revision: Number.MAX_SAFE_INTEGER,
    });
  });

  test('same_target_keep_retry_state preserves retry fields', async () => {
    const futureRetryAt = Date.now() + 30_000;
    resetPendingTask(
      makeSwitchTask({
        retryCount: 2,
        nextRetryAt: futureRetryAt,
        lastError: 'previous_error',
        status: 'pending',
        revision: 1,
      }),
    );
    setReadyState();

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      retryCount: 2,
      nextRetryAt: futureRetryAt,
      lastError: 'previous_error',
    });
  });

  test('existing_task_in_progress (different target) drops new task', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:3',
        targetBundleVersion: '3',
        status: 'running',
        runningStartedAt: Date.now(),
        revision: 1,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '3',
          signature: 'sig-3',
        },
      }),
    );
    setReadyState();

    await service.readyToInstall();

    // Running task should not be replaced
    expect(pendingTaskValue).toMatchObject({
      taskId: 'jsbundle:1.0.0:3',
      status: 'running',
    });
  });

  test('same_target_in_progress drops sync when taskId matches and status is running', async () => {
    resetPendingTask(
      makeSwitchTask({
        status: 'running',
        runningStartedAt: Date.now(),
        revision: 1,
      }),
    );
    setReadyState();

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      status: 'running',
      taskId: 'jsbundle:1.0.0:2',
    });
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingTaskUpsertDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertAction: 'drop',
        reason: 'same_target_in_progress',
      }),
    );
  });

  test('replace_invalid_task replaces corrupt stored task', async () => {
    // Set a corrupt/invalid task in storage
    resetPendingTask({ garbage: true });
    setReadyState();

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      action: 'switch-bundle',
      targetBundleVersion: '2',
    });
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingTaskUpsertDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'replace_invalid_task',
      }),
    );
  });

  test('frozen target blocks readyToInstall scheduling', async () => {
    setReadyState({
      freezeUntil: Date.now() + 60_000,
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('manual desktop app-shell update persists a startup fallback once verified', async () => {
    setReadyState({
      latestVersion: '2.0.0',
      updateStrategy: EUpdateStrategy.manual,
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      type: 'app-install',
      status: 'pending',
      targetAppVersion: '2.0.0',
      payload: { updateStrategy: EUpdateStrategy.manual, channel: 'direct' },
    });
  });

  test.each([undefined, Number.NaN, 0, Date.now() + 60_000])(
    'rearming legacy manual ready with unknown age (%s) does not manufacture a startup task',
    async (readyAt) => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      setReadyState({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        jsBundleVersion: undefined,
        updateStrategy: EUpdateStrategy.manual,
        readyAt,
        downloadUrl: 'feedUrl',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
        },
      });

      await service.processPendingInstallTask();
      expect(pendingTaskValue).toBeUndefined();
      await expect(service.readyToInstall()).resolves.toBe('Published');
      expect(pendingTaskValue).toBeUndefined();
      expect(appUpdateState.readyAt).toBe(readyAt);
      expect(appUpdateState.status).toBe(EAppUpdateStatus.ready);
      expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
        expect.objectContaining({ latestVersion: '2.0.0' }),
      );
      await createService().processPendingInstallTask();
      expect(pendingTaskValue).toBeUndefined();
      expect(AppUpdate.installPackage).not.toHaveBeenCalled();
      expect(appUpdateState.downloadedEvent?.downloadUrl).toBe(
        'https://cdn.onekey.so/app-2.0.0.pkg',
      );
    },
  );

  test.each([false, true])(
    'Desktop (isMac=%s) manual ready older than 7-day queue window retires startup task and re-arms quit install',
    async (isMac) => {
      const env = require('@onekeyhq/shared/src/platformEnv').default;
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevMac = env.isDesktopMac;
      env.isDesktopMac = isMac;
      AppUpdate.preflightMacInstall = jest.fn(async () => undefined);
      AppUpdate.prepareQuitInstall = jest.fn(async () => undefined);
      const day = 24 * 60 * 60 * 1000;
      const readyAt = Date.now() - 8 * day;
      const artifactUrl = isMac
        ? 'https://cdn.onekey.so/OneKey-2.0.0.zip'
        : 'https://cdn.onekey.so/app-2.0.0.exe';
      setReadyState({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        jsBundleVersion: undefined,
        updateStrategy: EUpdateStrategy.manual,
        readyAt,
        downloadUrl: artifactUrl,
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: artifactUrl,
        },
      });
      pendingTaskValue = {
        taskId: 'appShell:2.0.0:direct',
        revision: 1,
        action: 'install-app',
        type: 'app-install' as any,
        targetAppVersion: '2.0.0',
        targetBundleVersion: '1',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: readyAt,
        expiresAt: readyAt + 7 * day,
        retryCount: 0,
        status: 'pending' as any,
        payload: {
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          channel: 'direct',
          downloadUrl: artifactUrl,
        },
      };
      jest
        .spyOn(service, 'reconcileAppShellPackage')
        .mockImplementation(async () => appUpdateState);

      try {
        // First cold start after 7-day expiry: expires pending task, re-arms quit install, and returns ready snapshot.
        const firstInfo = await service.reconcileForeground();
        expect(pendingTaskValue).toBeUndefined();
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        expect(firstInfo).toMatchObject({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.ready,
          readyAt,
        });

        // Subsequent cold start with no pending task: still re-arms quit install without manufacturing a task.
        const secondService = createService();
        jest
          .spyOn(secondService, 'reconcileAppShellPackage')
          .mockImplementation(async () => appUpdateState);
        const secondInfo = await secondService.reconcileForeground();
        expect(pendingTaskValue).toBeUndefined();
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
        expect(secondInfo).toMatchObject({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.ready,
          readyAt,
        });
      } finally {
        env.isDesktopMac = prevMac;
      }
    },
  );

  test.each([false, true])(
    'Desktop (isMac=%s) active pending app-install task deferred at startup still re-arms quit install',
    async (isMac) => {
      const env = require('@onekeyhq/shared/src/platformEnv').default;
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevMac = env.isDesktopMac;
      env.isDesktopMac = isMac;
      AppUpdate.prepareQuitInstall = jest.fn(async () => undefined);
      jest.spyOn(service, 'canRestartForUpdate').mockResolvedValue(false);
      const now = Date.now();
      const artifactUrl = isMac
        ? 'https://cdn.onekey.so/OneKey-2.0.0.zip'
        : 'https://cdn.onekey.so/app-2.0.0.exe';
      setReadyState({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        jsBundleVersion: undefined,
        updateStrategy: EUpdateStrategy.manual,
        readyAt: now - 60_000,
        downloadUrl: artifactUrl,
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: artifactUrl,
        },
      });
      pendingTaskValue = {
        taskId: 'appShell:2.0.0:direct',
        revision: 1,
        action: 'install-app',
        type: 'app-install' as any,
        targetAppVersion: '2.0.0',
        targetBundleVersion: '1',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: now - 60_000,
        expiresAt: now + 600_000,
        retryCount: 0,
        status: 'pending' as any,
        payload: {
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          channel: 'direct',
          downloadUrl: artifactUrl,
        },
      };

      try {
        const result = await service.reconcileForeground();
        expect(result).toBeUndefined();
        expect(pendingTaskValue?.status).toBe('pending');
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
          expect.objectContaining({
            latestVersion: '2.0.0',
            downloadUrl: artifactUrl,
          }),
        );
      } finally {
        env.isDesktopMac = prevMac;
      }
    },
  );

  test('frozen target blocks app-install scheduling', async () => {
    setReadyState({
      latestVersion: '2.0.0',
      jsBundleVersion: '1',
      freezeUntil: Date.now() + 60_000,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
      },
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('non-seamless + jsbundle-switch does not create pending task', async () => {
    setReadyState({
      updateStrategy: EUpdateStrategy.manual,
    });

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('newer revision replaces different pending target with update log', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:3',
        targetBundleVersion: '3',
        status: 'pending',
        revision: 1,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '3',
          signature: 'sig-3',
        },
      }),
    );
    setReadyState();

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      taskId: 'jsbundle:1.0.0:2',
      targetBundleVersion: '2',
    });
    const logger = require('@onekeyhq/shared/src/logger/logger').defaultLogger
      .app.appUpdate;
    expect(logger.pendingTaskUpsertDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        upsertAction: 'update',
        reason: 'newer_revision_replace_target',
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Rollback: executeBundleSwitchTask falls back to builtin when bundle missing
// ---------------------------------------------------------------------------
describe('executeBundleSwitchTask rollback to builtin', () => {
  let service: ReturnType<typeof createService>;

  beforeEach(() => {
    jest.clearAllMocks();
    resetAppUpdateState();
    resetPendingTask();
    service = createService();
  });

  test('rollback target not found locally falls back to builtin bundle', async () => {
    // platformEnv.bundleVersion is '1', target is '0' (lower → rollback)
    const { BundleUpdate } =
      require('@onekeyhq/shared/src/modules3rdParty/auto-update') as {
        BundleUpdate: Record<string, jest.Mock>;
      };
    BundleUpdate.isBundleExists.mockReset().mockResolvedValue(false);
    BundleUpdate.resetToBuiltInBundle.mockReset().mockResolvedValue(undefined);
    BundleUpdate.switchBundle.mockReset().mockResolvedValue(undefined);

    const rollbackTask = makeSwitchTask({
      status: 'running',
      runningStartedAt: Date.now(),
      taskId: 'jsbundle:1.0.0:0',
      targetBundleVersion: '0',
      payload: {
        appVersion: '1.0.0',
        bundleVersion: '0',
        signature: 'sig-0',
      },
    });

    resetPendingTask(rollbackTask);
    // Call executeBundleSwitchTask directly via prototype.
    // It throws BUILTIN_FALLBACK_RELAUNCH after clearing the task and
    // triggering relaunch, so the caller's success path is skipped.
    const pendingService = service.backgroundApi.servicePendingInstallTask;
    const proto = Object.getPrototypeOf(pendingService);
    await expect(
      proto.executeBundleSwitchTask.call(
        pendingService,
        rollbackTask,
        jest.fn(),
      ),
    ).rejects.toThrow('BUILTIN_FALLBACK_RELAUNCH');

    expect(BundleUpdate.resetToBuiltInBundle).toHaveBeenCalled();
    expect(BundleUpdate.restart).toHaveBeenCalled();
  });

  test('upgrade target not found locally throws BUNDLE_MISSING', async () => {
    const { BundleUpdate } =
      require('@onekeyhq/shared/src/modules3rdParty/auto-update') as {
        BundleUpdate: Record<string, jest.Mock>;
      };
    BundleUpdate.isBundleExists.mockReset().mockResolvedValue(false);
    BundleUpdate.resetToBuiltInBundle.mockReset().mockResolvedValue(undefined);
    BundleUpdate.switchBundle.mockReset().mockResolvedValue(undefined);

    // target '2' > current '1' → upgrade, should throw
    const upgradeTask = makeSwitchTask({
      taskId: 'jsbundle:1.0.0:2',
      targetBundleVersion: '2',
      payload: {
        appVersion: '1.0.0',
        bundleVersion: '2',
        signature: 'sig-2',
      },
    });

    const pendingService = service.backgroundApi.servicePendingInstallTask;
    const proto = Object.getPrototypeOf(pendingService);
    await expect(
      proto.executeBundleSwitchTask.call(
        pendingService,
        upgradeTask,
        jest.fn(),
      ),
    ).rejects.toThrow();

    expect(BundleUpdate.resetToBuiltInBundle).not.toHaveBeenCalled();
  });

  test('fetchAppUpdateInfo clears superseded pending task when transitioning to notify for a different target', async () => {
    resetPendingTask(
      makeSwitchTask({
        taskId: 'jsbundle:1.0.0:2',
        targetAppVersion: '1.0.0',
        targetBundleVersion: '2',
        status: 'pending',
      }),
    );
    resetAppUpdateState({
      status: EAppUpdateStatus.ready,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        signature: 'sig-2',
      },
    } as any);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '1.0.0',
      jsBundleVersion: '3',
      updateStrategy: EUpdateStrategy.manual,
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v3.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'sig-3',
      },
    } as any);
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);

    await service.fetchAppUpdateInfo(true);

    expect(appUpdateState.status).toBe(EAppUpdateStatus.notify);
    expect(appUpdateState.jsBundleVersion).toBe('3');
    expect(pendingTaskValue).toBeUndefined();
  });

  test('readyToInstall rejects non-builtin jsBundle task with PLACEHOLDER_SIGNATURE', async () => {
    resetAppUpdateState({
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        sha256: 'a'.repeat(64),
      },
    } as any);

    await service.readyToInstall();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('readyToInstall allows a placeholder only with persisted QA skip enabled', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    BundleUpdate.isSkipGpgVerificationAllowed.mockResolvedValue(true);
    service.backgroundApi.serviceDevSetting = {
      getDevSetting: jest.fn(async () => ({ enabled: true })),
      getSkipBundleGPGVerification: jest.fn(async () => true),
    };
    resetAppUpdateState({
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '2',
        downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
        sha256: 'a'.repeat(64),
      },
    } as any);

    await service.readyToInstall();

    expect(pendingTaskValue).toMatchObject({
      type: 'jsbundle-switch',
      payload: { signature: 'dev-no-signature' },
    });
  });

  test('Cold.Startup retires an invalid pending task payload via InvalidTask -> Retire', async () => {
    resetPendingTask({
      taskId: 'corrupt-task',
      type: 'unknown-corrupt-type',
      status: 'pending',
    });

    await service.backgroundApi.servicePendingInstallTask.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('Cold.Startup rejects legacy desktop migration when ready release has no verified receipt', async () => {
    resetPendingTask(undefined);
    const now = Date.now();
    resetAppUpdateState({
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
      latestVersion: '0.5.0',
      downloadUrl: 'https://cdn.onekey.so/OneKey-0.5.0.dmg',
      readyAt: now - 1000,
    } as any);

    await service.backgroundApi.servicePendingInstallTask.processPendingInstallTask();

    expect(pendingTaskValue).toBeUndefined();
  });

  test('Cold.Startup migrates legacy desktop ready state and defers when ready in current process', async () => {
    const prevDesktopApi = (globalThis as any).desktopApi;
    const now = Date.now();
    (globalThis as any).desktopApi = { processStartAt: now - 5000 };
    try {
      resetPendingTask(undefined);
      resetAppUpdateState({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0.dmg',
        sha512: 'b'.repeat(128),
        readyAt: now - 1000,
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0.dmg',
          sha512: 'b'.repeat(128),
          signature: 'sig-2.0.0',
        },
      } as any);

      await service.backgroundApi.servicePendingInstallTask.processPendingInstallTask();

      expect(pendingTaskValue).toMatchObject({
        type: 'app-install',
        targetAppVersion: '2.0.0',
        status: 'pending',
      });
    } finally {
      (globalThis as any).desktopApi = prevDesktopApi;
    }
  });
});
