/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
// ServiceAppUpdate state transition tests
// Tests the state machine that drives bundle/app updates:
//   notify → downloadPackage → downloadASC → verifyASC → verifyPackage → ready → done
// Native functions (BundleUpdate/AppUpdate) are mocked — they have their own tests.
//
// yarn jest packages/kit-bg/src/services/ServiceAppUpdate.test.ts

import {
  EAppUpdateStatus,
  EPendingInstallTaskAction,
  EPendingInstallTaskStatus,
  EPendingInstallTaskType,
  EUpdateFileType,
  EUpdateStrategy,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EDesktopUpdateArch } from '@onekeyhq/shared/src/appUpdate/type';
import { buildServiceEndpoint } from '@onekeyhq/shared/src/config/appConfig';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EUpdateErrorCode,
  createUpdateError as buildUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import { EAppUpdatePackageAvailabilityStatus } from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

// ---------------------------------------------------------------------------
// In-memory atom mock — replaces appUpdatePersistAtom with a synchronous store
// so we can test ServiceAppUpdate without Jotai infrastructure.
// ---------------------------------------------------------------------------

const INITIAL_APP_UPDATE_VALUE: IAppUpdateInfo = {
  latestVersion: '0.0.0',
  updateAt: 0,
  status: EAppUpdateStatus.done,
  updateStrategy: EUpdateStrategy.manual,
  lastUpdateDialogShownAt: undefined,
};

let atomValue: IAppUpdateInfo = { ...INITIAL_APP_UPDATE_VALUE };
let pendingInstallTaskValue: any;

// Legacy MMKV key retained by ServiceAppUpdate only for stale-data cleanup.
// The Map lets tests prove that stored values no longer drive the gate.
const DOWNLOAD_ATTEMPT_BUDGET_KEY = 'onekey_app_update_download_attempt_budget';
const FAILED_OTA_BUNDLE_KEY = 'onekey_failed_ota_bundle';
const syncStorageBackingMap = new Map<string, any>();
function resetSyncStorageBackingMap() {
  syncStorageBackingMap.clear();
}

const mockAtom = {
  get: jest.fn(async () => atomValue),
  set: jest.fn(
    async (
      valOrUpdater: IAppUpdateInfo | ((prev: IAppUpdateInfo) => IAppUpdateInfo),
    ) => {
      if (typeof valOrUpdater === 'function') {
        atomValue = valOrUpdater(atomValue);
      } else {
        atomValue = valOrUpdater;
      }
      return atomValue;
    },
  ),
};

jest.mock('../states/jotai/atoms', () => ({
  appUpdatePersistAtom: mockAtom,
  settingsPersistAtom: {
    get: jest.fn(async () => ({ enableAutoDownloadAppUpdate: true })),
  },
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: {
    get: jest.fn(async () => ({ enabled: false, settings: {} })),
    set: jest.fn(),
  },
}));

const appStorageMock = {
  getItem: async (key: string) => syncStorageBackingMap.get(key) ?? null,
  setItem: async (key: string, value: string) => {
    syncStorageBackingMap.set(key, value);
  },
  syncStorage: {
    // Returns synchronously (the real syncStorage is sync; ServiceAppUpdate's
    // budget reads do not await). The budget key is key-addressed via the
    // backing Map; every other key keeps the legacy single-slot behavior used
    // by the pending-install-task tests.
    getObject: jest.fn((key: string) => {
      if (
        [
          DOWNLOAD_ATTEMPT_BUDGET_KEY,
          FAILED_OTA_BUNDLE_KEY,
          'onekey_update_launch',
        ].includes(key)
      ) {
        return syncStorageBackingMap.get(key);
      }
      return pendingInstallTaskValue;
    }),
    setObject: jest.fn((key: string, value: any) => {
      if (
        [
          DOWNLOAD_ATTEMPT_BUDGET_KEY,
          FAILED_OTA_BUNDLE_KEY,
          'onekey_update_launch',
        ].includes(key)
      ) {
        syncStorageBackingMap.set(key, value);
        return value;
      }
      pendingInstallTaskValue = value;
      return pendingInstallTaskValue;
    }),
    delete: jest.fn((key: string) => {
      if (
        [
          DOWNLOAD_ATTEMPT_BUDGET_KEY,
          FAILED_OTA_BUNDLE_KEY,
          'onekey_update_launch',
        ].includes(key)
      ) {
        syncStorageBackingMap.delete(key);
        return;
      }
      pendingInstallTaskValue = undefined;
    }),
  },
};

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: appStorageMock,
}));

// ---------------------------------------------------------------------------
// Mock platformEnv
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    version: '1.0.0',
    bundleVersion: '1',
    isExtension: false,
    isNativeAndroid: false,
  },
}));

// ---------------------------------------------------------------------------
// Mock auto-update native modules (BundleUpdate / AppUpdate)
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => ({
  AppUpdate: {
    clearApkCache: jest.fn(),
    checkPackageAvailability: jest.fn(async () => ({
      status: 'notApplicable',
    })),
    downloadPackage: jest.fn(async () => ({})),
    verifyPackage: jest.fn(async () => undefined),
    verifyASC: jest.fn(async () => undefined),
    downloadASC: jest.fn(async () => undefined),
    installPackage: jest.fn(async () => true),
    preflightMacInstall: jest.fn(async () => undefined),
    prepareQuitInstall: jest.fn(async () => undefined),
    manualInstallPackage: jest.fn(async () => undefined),
    clearPackage: jest.fn(async () => undefined),
  },
  BundleUpdate: {
    pruneStaleAppVersionBundles: jest.fn(),
    downloadBundle: jest.fn(async () => ({})),
    verifyBundle: jest.fn(async () => undefined),
    verifyBundleASC: jest.fn(async () => undefined),
    downloadBundleASC: jest.fn(async () => undefined),
    installBundle: jest.fn(async () => undefined),
    clearBundle: jest.fn(async () => undefined),
    clearDownload: jest.fn(async () => undefined),
    resetToBuiltInBundle: jest.fn(async () => undefined),
    clearAllJSBundleData: jest.fn(async () => ({
      success: true,
      message: 'ok',
    })),
    getFallbackBundles: jest.fn(async () => []),
    switchBundle: jest.fn(async () => undefined),
    isBundleExists: jest.fn(async () => true),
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
    verifyExtractedBundle: jest.fn(async () => undefined),
  },
}));

// ---------------------------------------------------------------------------
// Mock decorators (no-ops in test)
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: any) => target,
  backgroundMethod: () => (_t: any, _k: string, desc: any) => desc,
  backgroundMethodForDev: () => (_t: any, _k: string, desc: any) => desc,
}));

// ---------------------------------------------------------------------------
// Mock logger
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      appUpdate: {
        pendingTaskLockState: jest.fn(),
        pendingTaskValidation: jest.fn(),
        isNeedSyncAppUpdateInfo: jest.fn(),
        fetchConfig: jest.fn(),
        endInstallPackage: jest.fn(),
        startInstallPackage: jest.fn(),
        log: jest.fn(),
        appUpdateFetchStart: jest.fn(),
        appUpdateFetchResult: jest.fn(),
        appUpdateDecisionResolved: jest.fn(),
        pendingTaskUpsertDecision: jest.fn(),
      },
      jsBundleDev: {
        fetchBundleVersions: jest.fn(),
        fetchBundleVersionsError: jest.fn(),
        fetchBundles: jest.fn(),
        fetchBundlesError: jest.fn(),
      },
      error: { log: jest.fn() },
      component: {},
    },
  },
}));

const mockUpdateLogger = jest.requireMock<{
  defaultLogger: {
    app: {
      appUpdate: {
        log: jest.Mock;
        appUpdateFetchStart: jest.Mock<
          void,
          [{ traceId: string; requestSeq: number }]
        >;
        appUpdateFetchResult: jest.Mock;
      };
    };
  };
}>('@onekeyhq/shared/src/logger/logger').defaultLogger.app.appUpdate;

// ---------------------------------------------------------------------------
// Mock cacheUtils (memoizee + memoFn)
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/utils/cacheUtils', () => ({
  // Wrap so the returned function still has a `.clear()` like real memoizee,
  // which ServiceAppUpdate.clearCache calls to invalidate the 5-minute
  // changelog cache.
  memoizee: (fn: any) => {
    const wrapped: any = (...args: any[]) => fn(...args);
    wrapped.clear = () => undefined;
    return wrapped;
  },
  memoFn: (fn: any) => fn,
}));

// ---------------------------------------------------------------------------
// Mock appApiClient
// ---------------------------------------------------------------------------
jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(async () => ({
      get: jest.fn(async () => ({ data: { code: 0, data: null } })),
      post: jest.fn(async () => ({
        data: { code: 0, data: { recorded: true } },
      })),
    })),
    getBasicClient: jest.fn(async () => ({
      get: jest.fn(async () => ({ data: { code: 0, data: null } })),
      post: jest.fn(async () => ({
        data: { code: 0, data: { recorded: true } },
      })),
    })),
  },
}));

// ---------------------------------------------------------------------------
// Mock endpoints
// ---------------------------------------------------------------------------
jest.mock('../endpoints', () => ({
  getEndpointInfo: jest.fn(async () => ({ endpoint: 'https://test.com' })),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createService() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('./ServiceAppUpdate');
  mod.resetFailedRecoveryRetryCount();
  const ServiceAppUpdate = mod.default;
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
  const svc = new ServiceAppUpdate({
    backgroundApi,
  });
  backgroundApi.serviceAppUpdate = svc;
  return svc;
}

function resetFirstLaunchForTest() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('./ServiceAppUpdate').resetFirstLaunchForTest();
}

function resetAtom(overrides?: Partial<IAppUpdateInfo>) {
  atomValue = { ...INITIAL_APP_UPDATE_VALUE, ...overrides };
}

function resetPendingTask(value: any = undefined) {
  pendingInstallTaskValue = value;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ServiceAppUpdate state transitions', () => {
  let service: ReturnType<typeof createService>;

  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    resetSyncStorageBackingMap();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('offer identity distinguishes replaced evidence and permits signed link rotation', () => {
    const old = {
      ...atomValue,
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/old',
    };
    const next = { ...old, downloadUrl: 'https://cdn.onekey.so/new' };
    expect(updateIntent(old)).not.toEqual(updateIntent(next));
    const sha256 = 'a'.repeat(64);
    expect(updateIntent({ ...old, sha256 })).toEqual(
      updateIntent({ ...next, sha256: sha256.toUpperCase() }),
    );
    const jsBundle = {
      downloadUrl: old.downloadUrl,
      sha256,
      fileSize: 2,
      signature: 'sig',
    };
    const info = { ...old, jsBundle, jsBundleVersion: '7' };
    expect(updateIntent(info)).not.toEqual(
      updateIntent({ ...info, jsBundle: { ...jsBundle, signature: 'new' } }),
    );
    expect(updateIntent(info)).not.toEqual(
      updateIntent({
        ...info,
        downloadedEvent: {
          ...jsBundle,
          signature: 'new',
          latestVersion: '2.0.0',
          bundleVersion: '7',
        },
      }),
    );
  });

  test('a legacy mobile verification keeps absent attempt ownership across JSON RPC', async () => {
    const args = JSON.parse(JSON.stringify([true, undefined]));
    resetAtom({ status: EAppUpdateStatus.verifyASC });
    await expect(service.verifyASC(...args)).resolves.toBe(true);
    resetAtom({ status: EAppUpdateStatus.verifyPackage });
    await expect(service.verifyPackage(...args)).resolves.toBe(true);
    resetAtom({
      status: EAppUpdateStatus.verifyPackage,
      currentUpdateAttemptId: 'replacement',
    });
    await expect(service.verifyPackage(...args)).resolves.toBe(false);
    await expect(service.readyToInstall(undefined, atomValue)).resolves.toBe(
      'Superseded',
    );
    await expect(service.readyToInstall(null, atomValue)).resolves.toBe(
      'Superseded',
    );
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
  });

  test.each(['sha256', 'sha512'] as const)(
    'a shell receipt with a stale %s cannot be published',
    async (field) => {
      const downloadUrl = 'https://cdn.onekey.so/app.dmg';
      const sha256 = 'a'.repeat(64);
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadUrl,
        sha256,
        sha512: 'current',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl,
          sha256,
          sha512: 'current',
          [field]: 'other',
        },
      });
      await expect(service.readyToInstall()).resolves.toBe('Rejected');
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(pendingInstallTaskValue).toBeUndefined();
    },
  );

  test('BG rechecks desktop consent at admission after a pending target probe', async () => {
    const { settingsPersistAtom } = require('../states/jotai/atoms');
    const old = platformEnv.isDesktop;
    Object.assign(platformEnv, { isDesktop: true });
    const get = settingsPersistAtom.get;
    const preference = { enableAutoDownloadAppUpdate: true };
    settingsPersistAtom.get = jest.fn(async () => preference);
    try {
      resetAtom({
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.seamless,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.dmg',
      });
      jest
        .spyOn(service, 'canDownloadCurrentTarget')
        .mockImplementation(async () => {
          preference.enableAutoDownloadAppUpdate = false;
          return true;
        });
      await expect(
        service.downloadPackage(atomValue, 'auto', true),
      ).resolves.toBe(false);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      await expect(
        service.downloadPackage(atomValue, 'manual', false),
      ).resolves.toBe(true);
    } finally {
      settingsPersistAtom.get = get;
      Object.assign(platformEnv, { isDesktop: old });
    }
  });

  test('case-only SHA-256 changes preserve the active URL renewal', async () => {
    const sha256 = 'a'.repeat(64);
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/old',
      fileSize: 42,
      signature: 'same',
      sha256,
    };
    resetAtom({
      status: EAppUpdateStatus.downloadPackage,
      currentUpdateAttemptId: 'live',
      latestVersion: '1.0.0',
      jsBundleVersion: '7',
      jsBundle,
    });
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockImplementationOnce(async () => {
        atomValue = {
          ...atomValue,
          jsBundle: {
            ...jsBundle,
            downloadUrl: 'https://cdn.onekey.so/new',
            sha256: sha256.toUpperCase(),
          },
        };
        return atomValue;
      });
    await expect(service.refreshDownloadUrlForRetry()).resolves.toMatchObject({
      refreshed: true,
      jsBundleDownloadUrl: 'https://cdn.onekey.so/new',
    });
  });

  test('completion storage only acknowledges the installed release that is still current', async () => {
    resetAtom({ latestVersion: '1.0.0', status: EAppUpdateStatus.ready });
    const intent = updateIntent(await service.getUpdateInfo());
    const {
      syncStorage,
    } = require('@onekeyhq/shared/src/storage/instance/syncStorageInstance');
    const store = jest
      .spyOn(syncStorage, 'setObject')
      .mockImplementation(() => undefined);
    try {
      expect((await service.claimCompletion('stale', false)).result).toBe(
        'Superseded',
      );
      const first = await service.claimCompletion(intent, false);
      expect(first.result).toBe('Claimed');
      expect((await service.claimCompletion(intent, false)).result).toBe(
        'Deferred',
      );
      await service.recordCompletion(intent, first.id, false);
      expect(store).not.toHaveBeenCalled();
      const claim = await service.claimCompletion(intent, false);
      expect(claim.result).toBe('Claimed');
      await service.recordCompletion(intent, claim.id, true);
      expect(store).toHaveBeenCalledWith(
        'onekey_whats_new_shown',
        expect.objectContaining({ appVersion: '1.0.0' }),
      );
    } finally {
      store.mockRestore();
    }
  });

  test.each([
    EPendingInstallTaskStatus.pending,
    EPendingInstallTaskStatus.running,
    EPendingInstallTaskStatus.appliedWaitingVerify,
  ])(
    'foreground leaves the same target to its %s install task',
    async (status) => {
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        status: EAppUpdateStatus.ready,
      });
      resetPendingTask({
        status,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '2',
      });
      jest.spyOn(service, 'processPendingInstallTask').mockResolvedValue(false);
      const reconcile = jest.spyOn(service, 'reconcileAppShellPackage');
      await expect(service.reconcileForeground()).resolves.toBeUndefined();
      expect(reconcile).not.toHaveBeenCalled();
    },
  );

  test.each(['expired', 'exhausted'])(
    'retired %s task cannot reinstall via the foreground',
    async (reason) => {
      const native = platformEnv.isNative;
      Object.assign(platformEnv, { isNative: true });
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        ...(reason === 'exhausted' ? { freezeUntil: Date.now() + 10_000 } : {}),
      });
      if (reason === 'expired')
        resetPendingTask({
          status: EPendingInstallTaskStatus.pending,
          type: EPendingInstallTaskType.jsBundleSwitch,
          targetAppVersion: '1.0.0',
          targetBundleVersion: '2',
          expiresAt: 1,
        });
      jest
        .spyOn(service, 'processPendingInstallTask')
        .mockImplementation(async () => {
          resetPendingTask();
          return false;
        });
      try {
        await expect(service.reconcileForeground()).resolves.toBeUndefined();
      } finally {
        Object.assign(platformEnv, { isNative: native });
      }
    },
  );

  test('BG arbitrates manual installation and startup using an owned slot', async () => {
    resetPendingTask({ status: EPendingInstallTaskStatus.running });
    expect(await service.claimUiInstall()).toBeUndefined();
    resetPendingTask({
      status: EPendingInstallTaskStatus.appliedWaitingVerify,
    });
    expect(await service.claimUiInstall()).toBeUndefined();
    resetPendingTask({ status: EPendingInstallTaskStatus.pending });
    const owner = await service.claimUiInstall();
    expect(owner).toBeTruthy();
    await service.releaseUiInstall('stale');
    expect(await service.claimUiInstall()).toBeUndefined();
    const inspect = jest
      .spyOn(service.pendingInstallTaskService, 'processPendingInstallTask')
      .mockResolvedValue(false);
    const queued = service.processPendingInstallTask();
    await jest.advanceTimersByTimeAsync(0);
    expect(inspect).not.toHaveBeenCalled();
    await service.releaseUiInstall(owner!);
    await expect(queued).resolves.toBe(false);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(await service.claimUiInstall()).toBeTruthy();
  });

  test.each(['restarted', 'reloaded', 'unknown'])(
    'desktop pending-task reconciliation after the UI owner exits (%s)',
    async (scenario) => {
      const original = Object.getOwnPropertyDescriptor(
        globalThis,
        'desktopApi',
      );
      const previous = platformEnv.isDesktop;
      const start = Date.now() - 1000;
      const setStart = (processStartAt?: number) =>
        Object.defineProperty(globalThis, 'desktopApi', {
          configurable: true,
          value: { processStartAt },
        });
      try {
        Object.assign(platformEnv, { isDesktop: true });
        setStart(start);
        resetPendingTask({ status: EPendingInstallTaskStatus.pending });
        const token = await service.claimUiInstall();
        expect(token).toBeTruthy();
        jest.advanceTimersByTime(1000);
        if (scenario === 'restarted') setStart(Date.now());
        if (scenario === 'unknown') setStart();
        const replacement = createService();
        const inspect = jest
          .spyOn(
            replacement.pendingInstallTaskService,
            'processPendingInstallTask',
          )
          .mockResolvedValue(true);
        const pending = replacement.processPendingInstallTask();
        await jest.advanceTimersByTimeAsync(0);
        expect(inspect).toHaveBeenCalledTimes(scenario === 'restarted' ? 1 : 0);
        await replacement.releaseUiInstall(token!);
        await expect(pending).resolves.toBe(true);
        expect(inspect).toHaveBeenCalledTimes(1);
      } finally {
        Object.assign(platformEnv, { isDesktop: previous });
        if (original) Object.defineProperty(globalThis, 'desktopApi', original);
        else Reflect.deleteProperty(globalThis, 'desktopApi');
      }
    },
  );

  test.each(['expiry', 'release', 'renewal'])(
    'BG startup rechecks a pending task once after UI lease %s',
    async (reason) => {
      resetAtom({ latestVersion: '2.0.0', status: EAppUpdateStatus.ready });
      resetPendingTask({ status: EPendingInstallTaskStatus.pending });
      const token = await service.claimUiInstall();
      expect(token).toBeTruthy();
      const replacement = createService();
      const inspect = jest
        .spyOn(
          replacement.pendingInstallTaskService,
          'processPendingInstallTask',
        )
        .mockResolvedValue(true);
      const command = { type: 'Startup' } as const;
      const starts = Promise.all([
        replacement.dispatch(command),
        replacement.dispatch(command),
      ]);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(inspect).not.toHaveBeenCalled();
      if (reason === 'renewal') {
        await replacement.confirmUiInstall(
          token!,
          await replacement.getUpdateInfo(),
        );
        await jest.advanceTimersByTimeAsync(60_001);
        expect(inspect).not.toHaveBeenCalled();
      }
      if (reason === 'release') await service.releaseUiInstall(token!);
      else await jest.advanceTimersByTimeAsync(60_001);
      await expect(starts).resolves.toEqual([
        { restarting: true },
        { restarting: true },
      ]);
      await replacement.dispatch(command);
      expect(inspect).toHaveBeenCalledTimes(1);
    },
  );

  test('a replacement BG respects the UI installer lease and rejects stale confirmations', async () => {
    resetAtom({ latestVersion: '2.0.0', status: EAppUpdateStatus.ready });
    resetPendingTask({ status: EPendingInstallTaskStatus.pending });
    const expected = await service.getUpdateInfo();
    const owner = await service.claimUiInstall();
    expect(owner).toBeTruthy();
    const replacement = createService();

    await expect(replacement.claimUiInstall()).resolves.toBeUndefined();
    jest.advanceTimersByTime(90_000);
    await expect(
      replacement.confirmUiInstall(owner!, expected),
    ).resolves.toBeGreaterThan(Date.now());
    jest.advanceTimersByTime(40_000);
    await expect(replacement.claimUiInstall()).resolves.toBeUndefined();
    jest.advanceTimersByTime(120_000);
    const next = await replacement.claimUiInstall();
    expect(next).toBeTruthy();
    expect(next).not.toBe(owner);
    await expect(
      service.confirmUiInstall(owner!, expected),
    ).resolves.toBeUndefined();
    await service.releaseUiInstall(owner!);
    await expect(
      replacement.confirmUiInstall(next!, expected),
    ).resolves.toBeGreaterThan(Date.now());
    resetPendingTask({ status: EPendingInstallTaskStatus.running });
    await expect(
      replacement.confirmUiInstall(next!, expected),
    ).resolves.toBeUndefined();
    resetPendingTask();
    resetAtom({ latestVersion: '3.0.0', status: EAppUpdateStatus.ready });
    await expect(
      replacement.confirmUiInstall(next!, expected),
    ).resolves.toBeUndefined();
  });

  test('concurrent UI claimers cannot both start an installation', async () => {
    const owners = await Promise.all([
      service.claimUiInstall(),
      createService().claimUiInstall(),
    ]);
    expect(owners.filter(Boolean)).toHaveLength(1);
  });

  test('concurrent command receipts only advance from the observed revision', async () => {
    const { commandStorage } = require('./appUpdateStorage');
    expect(await commandStorage.load()).toBeNull();
    expect(
      await Promise.all([
        commandStorage.compareAndSet(null, 'first'),
        commandStorage.compareAndSet(null, 'second'),
      ]),
    ).toEqual([true, false]);
    expect(await commandStorage.load()).toBe('first');
    expect(await commandStorage.compareAndSet('first', 'next')).toBe(true);
    expect(await commandStorage.load()).toBe('next');
  });

  test.each(['budget', 'receipt', 'replaced'])(
    'resume rejects %s read failures and stale targets',
    async (scenario) => {
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });
      const { updateStore } = require('./appUpdateStorage');
      const control = jest
        .spyOn(service, 'shouldSkipTargetByControl')
        .mockImplementationOnce(async () => {
          if (scenario === 'budget')
            return Promise.reject(new Error('read failure'));
          if (scenario === 'receipt')
            jest
              .spyOn(updateStore, 'get')
              .mockRejectedValueOnce(new Error('storage unavailable'));
          else
            resetAtom({
              latestVersion: '3.0.0',
              status: EAppUpdateStatus.notify,
            });
          return false;
        });
      try {
        await expect(service.shouldResumeStalledDownload()).resolves.toBeNull();
        expect(control).toHaveBeenCalledTimes(1);
        expect(atomValue.latestVersion).toBe(
          scenario === 'replaced' ? '3.0.0' : '2.0.0',
        );
      } finally {
        control.mockRestore();
        if (jest.isMockFunction(updateStore.get)) updateStore.get.mockRestore();
      }
    },
  );

  test('task cleanup preserves installed evidence for foreground confirmation', async () => {
    resetAtom({ latestVersion: '1.0.0', status: EAppUpdateStatus.ready });
    const original = await service.getUpdateInfo();
    await service.refreshUpdateStatus(undefined, true);
    expect(await service.getUpdateInfo()).toEqual(original);
  });

  test('a failed desktop build probe does not block foreground reconciliation and skips non-ready or jsBundle targets', async () => {
    const { isDesktop, isDesktopMac } = platformEnv;
    const old = globalThis.desktopApiProxy;
    const read = jest.fn().mockRejectedValue(new Error('offline'));
    Object.assign(platformEnv, { isDesktop: true, isDesktopMac: true });
    Object.assign(globalThis, {
      desktopApiProxy: { appUpdate: { getPreviousUpdateBuildNumber: read } },
    });
    // JS bundle notify target must NOT read previous desktop appShell build number.
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
      status: EAppUpdateStatus.notify,
    });
    const bundleSnapshot = await service.getUpdateInfo();
    const reconcile = jest
      .spyOn(service, 'reconcileAppShellPackage')
      .mockResolvedValueOnce(bundleSnapshot);
    const process = jest
      .spyOn(service, 'processPendingInstallTask')
      .mockResolvedValue(false);
    try {
      await expect(service.reconcileForeground()).resolves.toEqual(
        bundleSnapshot,
      );
      expect(read).not.toHaveBeenCalled();

      // Ready desktop appShell target reads previous build number and tolerates probe failure.
      const shellReceipt = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/release.zip',
      };
      resetAtom({
        ...shellReceipt,
        status: EAppUpdateStatus.ready,
        downloadedEvent: shellReceipt,
      });
      const shellSnapshot = await service.getUpdateInfo();
      reconcile.mockResolvedValueOnce(shellSnapshot);
      const reconciled = await service.reconcileForeground();
      expect(reconciled).toEqual({
        ...shellSnapshot,
        installSource: 'quit',
        lastRequestSeq: expect.any(Number),
        readyAt: undefined,
      });
      expect(reconciled).toEqual(await service.getUpdateInfo());
      expect(read).toHaveBeenCalledTimes(1);
      expect(reconcile).toHaveBeenCalledTimes(2);
      expect(process).toHaveBeenCalledTimes(1);
    } finally {
      Object.assign(platformEnv, { isDesktop, isDesktopMac });
      Object.assign(globalThis, { desktopApiProxy: old });
    }
  });

  test.each(['{', 'unreachable'])(
    'damaged queue journal %s cannot block BG startup',
    async (kind) => {
      const {
        operationPolicy,
      } = require('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');
      const key = 'app-update:queue-intent:v1';
      syncStorageBackingMap.set(
        key,
        kind === '{'
          ? kind
          : JSON.stringify({
              policy: operationPolicy,
              id: 'broken',
              status: 'active',
              seed: 'Ready',
              command: 'DispatchReady',
              checkpoint: {
                policy: operationPolicy,
                step: 1,
                state: 'Ready',
                event: 'Silent',
                pending: true,
              },
              data: { taskId: 'jsbundle:1.0.0:2', revision: 1 },
            }),
      );
      const process = jest
        .spyOn(service, 'processPendingInstallTask')
        .mockResolvedValueOnce(true);
      await expect(service.dispatch({ type: 'Startup' })).resolves.toEqual({
        restarting: true,
      });
      expect(process).toHaveBeenCalledTimes(1);
      expect(syncStorageBackingMap.get(key)).toBe('');
    },
  );

  test('startup is admitted once per BG launch and persists an independent receipt', async () => {
    const process = jest
      .spyOn(service, 'processPendingInstallTask')
      .mockResolvedValueOnce(true);
    const command = { type: 'Startup' } as const;
    await Promise.all([service.dispatch(command), service.dispatch(command)]);
    await expect(service.dispatch(command)).resolves.toEqual({
      restarting: true,
    });
    expect(process).toHaveBeenCalledTimes(1);
    expect(syncStorageBackingMap.get('onekey_update_launch')).toMatchObject({
      status: 'completed',
      data: { restarting: true },
      checkpoint: { state: 'Confirm', pending: false },
    });
    expect(pendingInstallTaskValue).toBeUndefined();
  });

  test('a new BG ignores a damaged receipt and a previous process handoff awaiting commit', async () => {
    const command = { type: 'Startup' } as const;
    syncStorageBackingMap.set('onekey_update_launch', {});
    jest
      .spyOn(service, 'processPendingInstallTask')
      .mockResolvedValueOnce(true);
    await service.dispatch(command);
    const prior = syncStorageBackingMap.get('onekey_update_launch');
    syncStorageBackingMap.set('onekey_update_launch', {
      ...prior,
      status: 'active',
      checkpoint: {
        ...prior.checkpoint,
        step: 1,
        state: 'Launching',
        event: 'HandedOff',
        pending: false,
      },
    });
    const next = createService();
    const inspect = jest
      .spyOn(next, 'processPendingInstallTask')
      .mockResolvedValue(false);
    await expect(next.dispatch(command)).resolves.toEqual({
      restarting: false,
    });
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  test('an OTA retires the previous launch receipt and rechecks the task', async () => {
    syncStorageBackingMap.set('onekey_update_launch', {
      policy: 'old',
      status: 'active',
    });
    await expect(service.dispatch({ type: 'Startup' })).resolves.toEqual({
      restarting: false,
    });
    expect(syncStorageBackingMap.get('onekey_update_launch').status).toBe(
      'completed',
    );
  });

  test.each([false, true])(
    'a fresh BG inspects an interrupted launch and joins duplicates (%s)',
    async (restarting) => {
      const command = { type: 'Startup' } as const;
      jest
        .spyOn(service, 'processPendingInstallTask')
        .mockRejectedValueOnce(new Error('interrupted'));
      await expect(service.dispatch(command)).rejects.toThrow('interrupted');
      expect(
        syncStorageBackingMap.get('onekey_update_launch').checkpoint.pending,
      ).toBe(true);
      const restarted = createService();
      const inspect = jest
        .spyOn(restarted, 'processPendingInstallTask')
        .mockResolvedValue(restarting);
      await Promise.all([
        restarted.dispatch(command),
        restarted.dispatch(command),
      ]);
      await expect(restarted.dispatch(command)).resolves.toEqual({
        restarting,
      });
      expect(inspect).toHaveBeenCalledTimes(1);
      expect(
        syncStorageBackingMap.get('onekey_update_launch').checkpoint.pending,
      ).toBe(false);
    },
  );

  test('an update queued during bundle cleanup prevents the subsequent APK wipe', async () => {
    const {
      AppUpdate,
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const env = require('@onekeyhq/shared/src/platformEnv').default;
    const android = env.isNativeAndroid;
    env.isNativeAndroid = true;
    try {
      resetAtom({ status: EAppUpdateStatus.done });
      BundleUpdate.pruneStaleAppVersionBundles.mockImplementationOnce(
        async () => {
          resetPendingTask({ status: EPendingInstallTaskStatus.pending });
        },
      );
      await service.pruneStaleArtifacts(0);
      expect(BundleUpdate.pruneStaleAppVersionBundles).toHaveBeenCalledTimes(1);
      expect(AppUpdate.clearApkCache).not.toHaveBeenCalled();
    } finally {
      env.isNativeAndroid = android;
    }
  });

  describe('failed OTA quarantine', () => {
    const failedTarget = { appVersion: '1.0.0', bundleVersion: '5' };

    test('clears a seamless ready target before cold-start dispatch and retains quarantine across restarts', async () => {
      syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, failedTarget);
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.seamless,
        status: EAppUpdateStatus.ready,
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
          sha256: 'a'.repeat(64),
          signature: 'fixture-signature',
        },
      });

      const info = await service.reconcileAppShellPackage();

      expect(info.status).toBe(EAppUpdateStatus.done);
      expect(info.downloadedEvent).toBeUndefined();
      expect(info.jsBundleVersion).toBe(platformEnv.bundleVersion);
      expect(info.ignoredTargets?.['1.0.0:5']).toMatchObject({
        reason: 'BOOT_FAILED',
        expiresAt: Number.MAX_SAFE_INTEGER,
      });
      expect(info.freezeUntil).toBeUndefined();

      service = createService();
      await service.reconcileAppShellPackage();
      expect(
        await service.backgroundApi.servicePendingInstallTask.shouldSkipTargetByControl(
          '1.0.0:5',
          'fixture',
          1,
        ),
      ).toBe(true);
      expect(
        await service.backgroundApi.servicePendingInstallTask.shouldSkipTargetByControl(
          '1.0.0:6',
          'fixture',
          1,
        ),
      ).toBe(false);
    });

    test('preserves a different ready target and downloaded package', async () => {
      syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, failedTarget);
      const downloadedEvent = {
        latestVersion: '1.0.0',
        bundleVersion: '6',
        sha256: 'b'.repeat(64),
      };
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '6',
        status: EAppUpdateStatus.ready,
        downloadedEvent,
      });

      const info = await service.reconcileAppShellPackage();

      expect(info.status).toBe(EAppUpdateStatus.ready);
      expect(info.downloadedEvent).toEqual(downloadedEvent);
      expect(info.ignoredTargets?.['1.0.0:5']?.reason).toBe('BOOT_FAILED');
    });

    test.each(['5', '6'])(
      'blocks the crashed remote target while allowing a new bundle %s',
      async (bundleVersion) => {
        syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, failedTarget);
        resetAtom({ latestVersion: '1.0.0', status: EAppUpdateStatus.done });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
          version: '1.0.0',
          jsBundleVersion: bundleVersion,
          jsBundleCount: 1,
          updateStrategy: EUpdateStrategy.seamless,
          jsBundle: {
            downloadUrl: 'https://cdn.onekey.so/fixture.zip',
            fileSize: 1024,
            sha256: 'a'.repeat(64),
            signature: 'fixture-signature',
          },
        });

        await service.fetchAppUpdateInfo(true);

        expect(atomValue.status).toBe(
          bundleVersion === '5'
            ? EAppUpdateStatus.done
            : EAppUpdateStatus.notify,
        );
        expect(atomValue.freezeUntil).toBeUndefined();
      },
    );

    test.each([
      { appVersion: '0.9.0', bundleVersion: '5' },
      { appVersion: '1.0.0', bundleVersion: '../5' },
      { appVersion: '1.0.0', bundleVersion: '' },
    ])(
      'does not quarantine an unrelated or malformed target %j',
      async (target) => {
        syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, target);
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '5',
          status: EAppUpdateStatus.ready,
          downloadedEvent: { latestVersion: '1.0.0', bundleVersion: '5' },
        });

        const info = await service.reconcileAppShellPackage();

        expect(info.status).toBe(EAppUpdateStatus.ready);
        expect(info.ignoredTargets?.['1.0.0:5']).toBeUndefined();
      },
    );
  });

  // =========================================================================
  // Happy path: full download → verify → ready flow
  // =========================================================================
  describe('happy path', () => {
    test('downloadPackage sets status to downloadPackage and clears downloadedEvent', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        downloadedEvent: { latestVersion: '1.0.0' },
      });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('late receipts cannot overwrite a cancelled or replaced transfer', async () => {
      const event = { latestVersion: '2.0.0', bundleVersion: '55' };
      for (const target of [
        {
          status: EAppUpdateStatus.notify,
          latestVersion: '2.0.0',
          jsBundleVersion: '55',
        },
        {
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '2.0.1',
          jsBundleVersion: '55',
        },
        {
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '2.0.0',
          jsBundleVersion: '56',
        },
      ]) {
        resetAtom(target);
        expect(await service.updateDownloadedEvent(event)).toBe(false);
        expect(atomValue.downloadedEvent).toBeUndefined();
      }
    });

    test('a resume command cannot skip an unconfirmed verification stage', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadASC });
      expect(await service.verifyASC(true)).toBe(false);
      expect(await service.verifyASC()).toBe(true);
      expect(await service.verifyPackage(true)).toBe(false);
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
      expect(await service.verifyASC(true)).toBe(true);
    });

    test('updateDownloadedEvent stores downloaded event in atom', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });

      const event = {
        latestVersion: '2.0.0',
        sha256: 'abc123',
        signature: 'sig1',
      };
      await service.updateDownloadedEvent(event);

      expect(atomValue.downloadedEvent).toEqual(event);
    });

    test('downloadASC sets status to downloadASC', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadPackage });

      await service.downloadASC();

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('verifyASC sets status to verifyASC', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadASC });

      await service.verifyASC();

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('verifyPackage sets status to verifyPackage', async () => {
      resetAtom({ status: EAppUpdateStatus.verifyASC });

      await service.verifyPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
    });

    test('readyToInstall sets status to ready', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app.zip',
        },
      });

      await service.readyToInstall();

      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });

    test('readyToInstall rejects missing or stale release identity', async () => {
      resetAtom({ status: EAppUpdateStatus.verifyPackage });
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);

      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '1.0.0',
          downloadUrl: 'https://cdn.onekey.so/app.zip',
        },
      });
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test.each([true, false])(
      'readyToInstall accepts a signed artifact URL differing from feed URL (isDesktop=%s)',
      async (isDesktop) => {
        const env = require('@onekeyhq/shared/src/platformEnv').default;
        const previous = env.isDesktop;
        env.isDesktop = isDesktop;
        try {
          resetAtom({
            status: EAppUpdateStatus.verifyPackage,
            latestVersion: '2.0.0',
            downloadUrl: 'https://api.onekey.so/release/2.0.0',
            downloadedEvent: {
              latestVersion: '2.0.0',
              downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
            },
          });
          await service.readyToInstall();
          expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        } finally {
          env.isDesktop = previous;
        }
      },
    );

    test('readyToInstall does not publish an old bundle after its release hash changes while scheduling', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        updateStrategy: EUpdateStrategy.seamless,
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
          sha256: 'a'.repeat(64),
        },
      });
      let started!: () => void;
      let finish!: () => void;
      const schedulingStarted = new Promise<void>((resolve) => {
        started = resolve;
      });
      const schedulingHeld = new Promise<void>((resolve) => {
        finish = resolve;
      });
      jest
        .spyOn(
          service.backgroundApi.servicePendingInstallTask,
          'syncPendingInstallTaskWithReleaseInfo',
        )
        .mockImplementationOnce(async () => {
          started();
          await schedulingHeld;
          return { result: 'Skipped' as const, rollback: false };
        });

      const ready = service.readyToInstall();
      await schedulingStarted;
      atomValue = {
        ...atomValue,
        jsBundle: { ...atomValue.jsBundle!, sha256: 'b'.repeat(64) },
      };
      finish();
      await ready;

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
      expect(atomValue.jsBundle?.sha256).toBe('b'.repeat(64));
    });

    test('readyToInstall clears a downloaded bundle with a different release hash', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v2.zip',
          fileSize: 1024,
          sha256: 'b'.repeat(64),
          signature: 'sig-2',
        },
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '2',
          downloadUrl: 'https://cdn.onekey.so/old-bundle-v2.zip',
          sha256: 'a'.repeat(64),
        },
      });

      await service.readyToInstall();

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('full happy path: notify → downloadPackage → downloadASC → verifyASC → verifyPackage → ready', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });

      await service.downloadPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      await service.updateDownloadedEvent({
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);

      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);

      await service.verifyPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);

      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });
  });

  describe('update package reconciliation', () => {
    test('first launch after app update preserves the completed package state', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      resetAtom({
        latestVersion: '1.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-1.0.0.zip',
          latestVersion: '1.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.ready);
      expect(result.downloadedEvent?.latestVersion).toBe('1.0.0');
      expect(AppUpdate.checkPackageAvailability).not.toHaveBeenCalled();
    });

    test('first launch after a manual Linux update preserves completion with an incompatible cached installer', async () => {
      const { isDesktop, isDesktopLinux } = platformEnv;
      const desktopApi = globalThis.desktopApi;
      Object.assign(platformEnv, { isDesktop: true, isDesktopLinux: true });
      Object.assign(globalThis, {
        desktopApi: { arch: EDesktopUpdateArch.Arm64 },
      });
      try {
        const downloadUrl =
          'https://cdn.onekey.so/app-1.0.0-linux-x86_64.AppImage';
        resetAtom({
          latestVersion: '1.0.0',
          status: EAppUpdateStatus.manualInstall,
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl,
          downloadedEvent: { downloadUrl, latestVersion: '1.0.0' },
        });
        const completedUpdate = atomValue;
        const fetchConfig = jest
          .spyOn(service, 'fetchConfig')
          .mockResolvedValue({
            version: '1.0.0',
            updateStrategy: EUpdateStrategy.manual,
          });

        expect(await service.reconcileAppShellPackage()).toMatchObject(
          completedUpdate,
        );
        expect(atomValue).toMatchObject(completedUpdate);
        expect(fetchConfig).not.toHaveBeenCalled();
      } finally {
        Object.assign(platformEnv, { isDesktop, isDesktopLinux });
        globalThis.desktopApi = desktopApi;
      }
    });

    test('missing manual package invalidates ready state and clears matching pending task', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });
      resetPendingTask({
        taskId: 'appShell:2.0.0:direct',
        revision: 1,
        action: EPendingInstallTaskAction.installApp,
        type: EPendingInstallTaskType.appInstall,
        targetAppVersion: '2.0.0',
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(result.downloadedEvent).toBeUndefined();
      expect(pendingInstallTaskValue).toBeUndefined();
    });

    test('missing seamless package returns to notify for a full re-download', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.notify);
      expect(result.downloadedEvent).toBeUndefined();
      expect(result.fullFlowRetryByTarget?.['recovery:2.0.0:1']?.count).toBe(1);

      const emitSpy = jest.spyOn(appEventBus, 'emit');
      await jest.runAllTimersAsync();
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'appShellPackageRecovery', intent: expect.any(String) },
      );
    });

    test('expired full-flow retry count is pruned before reconciliation', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
        fullFlowRetryByTarget: {
          'recovery:2.0.0:1': {
            count: 2,
            updatedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
          },
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.notify);
      expect(result.fullFlowRetryByTarget?.['recovery:2.0.0:1']?.count).toBe(1);
    });

    test('repeated missing auto-update packages stop after the persisted retry budget', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      for (let retry = 1; retry <= 3; retry += 1) {
        const result = await service.reconcileAppShellPackage();
        expect(result.fullFlowRetryByTarget?.['recovery:2.0.0:1']?.count).toBe(
          retry,
        );
        if (retry < 3) {
          expect(result.status).toBe(EAppUpdateStatus.notify);
          await jest.runAllTimersAsync();
          atomValue = {
            ...atomValue,
            status: EAppUpdateStatus.ready,
            downloadedEvent: {
              downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
              latestVersion: '2.0.0',
            },
          };
        } else {
          expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
        }
      }

      await jest.runAllTimersAsync();
      expect(emitSpy).toHaveBeenCalledTimes(2);
      expect(emitSpy).toHaveBeenNthCalledWith(
        1,
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'appShellPackageRecovery', intent: expect.any(String) },
      );
      expect(emitSpy).toHaveBeenNthCalledWith(
        2,
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'appShellPackageRecovery', intent: expect.any(String) },
      );
    });

    test('unavailable manual package invalidates ready state', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'unavailable',
        errorCode: 'EACCES',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(result.downloadedEvent).toBeUndefined();
    });

    test('unverified package invalidates ready state and uses the recovery budget', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: EAppUpdatePackageAvailabilityStatus.notPrepared,
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.notify);
      expect(result.downloadedEvent).toBeUndefined();
      expect(result.fullFlowRetryByTarget?.['recovery:2.0.0:1']?.count).toBe(1);

      const emitSpy = jest.spyOn(appEventBus, 'emit');
      await jest.runAllTimersAsync();
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'appShellPackageRecovery', intent: expect.any(String) },
      );
    });

    test.each([EAppUpdateStatus.ready, EAppUpdateStatus.manualInstall])(
      'unverified manual package in %s becomes incomplete',
      async (status) => {
        const {
          AppUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
          status: EAppUpdatePackageAvailabilityStatus.notPrepared,
        });
        resetAtom({
          latestVersion: '2.0.0',
          status,
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          downloadedEvent: {
            downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
            latestVersion: '2.0.0',
          },
        });

        const result = await service.reconcileAppShellPackage();

        expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
        expect(result.downloadedEvent).toBeUndefined();
        expect(result.fullFlowRetryByTarget).toEqual({});
        const emitSpy = jest.spyOn(appEventBus, 'emit');
        await jest.runAllTimersAsync();
        expect(emitSpy).not.toHaveBeenCalledWith(
          EAppEventBusNames.StartAutoDownloadUpdate,
          { decision: 'appShellPackageRecovery', intent: expect.any(String) },
        );
      },
    );

    test('missing package during verification enters the recovery flow', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockResolvedValueOnce({
        status: 'missing',
      });
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(result.downloadedEvent).toBeUndefined();
    });

    test('concurrent strategy changes do not invalidate state using a stale recovery decision', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: {
          latestVersion: '2.0.0',
        },
      });
      AppUpdate.checkPackageAvailability.mockImplementationOnce(async () => {
        atomValue = {
          ...atomValue,
          updateStrategy: EUpdateStrategy.seamless,
        };
        return { status: 'missing' };
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.ready);
      expect(result.updateStrategy).toBe(EUpdateStrategy.seamless);
      expect(result.downloadedEvent?.latestVersion).toBe('2.0.0');
    });

    test.each([EAppUpdateStatus.ready, EAppUpdateStatus.manualInstall])(
      'available JS bundle preserves %s without checking the app shell',
      async (status) => {
        const {
          AppUpdate,
          BundleUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '2',
          status,
          updateStrategy: EUpdateStrategy.seamless,
          downloadedEvent: {
            downloadUrl: 'https://cdn.onekey.so/bundle-2.zip',
          },
        });

        const result = await service.reconcileAppShellPackage();

        expect(result.status).toBe(status);
        expect(BundleUpdate.isBundleExists).toHaveBeenCalledWith('1.0.0', '2');
        expect(result.downloadedEvent?.downloadUrl).toBe(
          'https://cdn.onekey.so/bundle-2.zip',
        );
        expect(AppUpdate.checkPackageAvailability).not.toHaveBeenCalled();
      },
    );

    test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
      'missing JS bundle restarts auto download for strategy %s and clears pending task',
      async (updateStrategy) => {
        const {
          BundleUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        BundleUpdate.isBundleExists.mockResolvedValueOnce(false);
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '24910529',
          status: EAppUpdateStatus.ready,
          updateStrategy,
          downloadedEvent: {
            downloadUrl: 'https://cdn.onekey.so/bundle-24910529.zip',
          },
        });
        resetPendingTask({
          taskId: 'jsBundle:1.0.0:24910529',
          revision: 1,
          action: EPendingInstallTaskAction.switchBundle,
          type: EPendingInstallTaskType.jsBundleSwitch,
          targetAppVersion: '1.0.0',
          targetBundleVersion: '24910529',
        });

        const result = await service.reconcileAppShellPackage();

        expect(BundleUpdate.isBundleExists).toHaveBeenCalledWith(
          '1.0.0',
          '24910529',
        );
        expect(result.status).toBe(EAppUpdateStatus.notify);
        expect(result.downloadedEvent).toBeUndefined();
        expect(pendingInstallTaskValue).toBeUndefined();

        const emitSpy = jest.spyOn(appEventBus, 'emit');
        await jest.runAllTimersAsync();
        expect(emitSpy).toHaveBeenCalledWith(
          EAppEventBusNames.StartAutoDownloadUpdate,
          { decision: 'jsBundlePackageRecovery', intent: expect.any(String) },
        );
      },
    );

    test('missing JS bundle transitions manual strategy to updateIncomplete', async () => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      BundleUpdate.isBundleExists.mockResolvedValueOnce(false);
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '2',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(result.downloadedEvent).toBeUndefined();
    });

    test.each([
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadPackageFailed,
      EAppUpdateStatus.downloadASC,
      EAppUpdateStatus.downloadASCFailed,
      EAppUpdateStatus.verifyASC,
      EAppUpdateStatus.verifyASCFailed,
      EAppUpdateStatus.verifyPackage,
      EAppUpdateStatus.verifyPackageFailed,
    ])(
      'JS bundle in %s is not invalidated before it is installable',
      async (status) => {
        const {
          AppUpdate,
          BundleUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '24910529',
          status,
          updateStrategy: EUpdateStrategy.seamless,
          downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
        });
        const snapshot = atomValue;

        const result = await service.reconcileAppShellPackage();

        expect(result).toMatchObject(snapshot);
        expect(BundleUpdate.isBundleExists).not.toHaveBeenCalled();
        expect(AppUpdate.checkPackageAvailability).not.toHaveBeenCalled();
      },
    );

    test('JS bundle existence check failure preserves the ready state', async () => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      BundleUpdate.isBundleExists.mockRejectedValueOnce(
        new Error('Bridge unavailable'),
      );
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
      });
      const snapshot = atomValue;

      expect(await service.reconcileAppShellPackage()).toMatchObject(snapshot);
    });

    test('repeated missing JS bundles stop auto recovery after the persisted retry budget', async () => {
      const emitSpy = jest.spyOn(appEventBus, 'emit');
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        updateStrategy: EUpdateStrategy.seamless,
      });

      for (let retry = 1; retry <= 3; retry += 1) {
        const {
          BundleUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        BundleUpdate.isBundleExists.mockResolvedValueOnce(false);
        atomValue = {
          ...atomValue,
          status: EAppUpdateStatus.ready,
          downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
        };
        const result = await service.reconcileAppShellPackage();
        expect(
          result.fullFlowRetryByTarget?.['recovery:1.0.0:24910529']?.count,
        ).toBe(retry);
        expect(result.status).toBe(
          retry < 3
            ? EAppUpdateStatus.notify
            : EAppUpdateStatus.updateIncomplete,
        );
        await jest.runAllTimersAsync();
      }

      expect(emitSpy).toHaveBeenCalledTimes(2);
    });

    test('availability check failure preserves the ready package state', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      AppUpdate.checkPackageAvailability.mockRejectedValueOnce(
        new Error('IPC unavailable'),
      );
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
          latestVersion: '2.0.0',
        },
      });

      const result = await service.reconcileAppShellPackage();

      expect(result.status).toBe(EAppUpdateStatus.ready);
      expect(result.downloadedEvent?.latestVersion).toBe('2.0.0');
    });

    test('forceMissing bypasses status and storeUrl guards for jsBundle/appShell recovery', async () => {
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        status: EAppUpdateStatus.notify,
        storeUrl: 'https://apps.apple.com/app/id1609559473',
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '2',
          downloadUrl: 'https://cdn.onekey.so/bundle-2.zip',
        },
      });

      const result = await service.reconcileAppShellPackage({
        forceMissing: true,
        allowJsBundle: true,
      });

      expect(result.status).toBe(EAppUpdateStatus.notify);
      expect(result.downloadedEvent).toBeUndefined();
      expect(result.fullFlowRetryByTarget?.['recovery:1.0.0:2']?.count).toBe(1);
    });
  });

  describe('dev bundle switcher endpoint', () => {
    beforeEach(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        devSettingsPersistAtom,
      } = require('../states/jotai/atoms/devSettings');
      devSettingsPersistAtom.get.mockResolvedValue({
        enabled: true,
        settings: {},
      });
    });

    afterEach(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        devSettingsPersistAtom,
      } = require('../states/jotai/atoms/devSettings');
      devSettingsPersistAtom.get.mockResolvedValue({
        enabled: false,
        settings: {},
      });
    });

    test('devFetchBundleVersions always uses test utility endpoint', async () => {
      await service.devFetchBundleVersions();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        appApiClient,
      } = require('@onekeyhq/shared/src/appApiClient/appApiClient');

      expect(appApiClient.getBasicClient).toHaveBeenCalledWith({
        name: EServiceEndpointEnum.Utility,
        endpoint: buildServiceEndpoint({
          serviceName: EServiceEndpointEnum.Utility,
          env: 'test',
        }),
      });
    });

    test('devFetchBundlesForVersion always uses test utility endpoint', async () => {
      await service.devFetchBundlesForVersion('7.6.0');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        appApiClient,
      } = require('@onekeyhq/shared/src/appApiClient/appApiClient');

      expect(appApiClient.getBasicClient).toHaveBeenCalledWith({
        name: EServiceEndpointEnum.Utility,
        endpoint: buildServiceEndpoint({
          serviceName: EServiceEndpointEnum.Utility,
          env: 'test',
        }),
      });
    });

    test('rejects devSimulateUpdate and devFetchBundleVersions when developer mode is disabled', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        devSettingsPersistAtom,
      } = require('../states/jotai/atoms/devSettings');
      devSettingsPersistAtom.get.mockResolvedValue({
        enabled: false,
        settings: {},
      });

      await expect(
        service.devSimulateUpdate({
          fileType: 'appShell' as any,
          updateStrategy: EUpdateStrategy.manual,
          status: EAppUpdateStatus.notify,
        }),
      ).rejects.toThrow('Developer mode is not enabled');
      await expect(service.devFetchBundleVersions()).rejects.toThrow(
        'Developer mode is not enabled',
      );
      await expect(service.devFetchBundlesForVersion('7.6.0')).rejects.toThrow(
        'Developer mode is not enabled',
      );
      await expect(service.devSearchBundleByCommit('abc1234')).rejects.toThrow(
        'Developer mode is not enabled',
      );
    });
  });

  // =========================================================================
  // Controlled failure state and presentation
  // =========================================================================
  describe('error paths', () => {
    test.each([
      [
        'downloadPackage',
        EAppUpdateStatus.downloadPackage,
        'downloadPackageFailed',
        EUpdateErrorCode.networkError,
        'download',
        ETranslations.update_network_exception_check_connection,
      ],
      [
        'downloadPackage',
        EAppUpdateStatus.downloadPackage,
        'downloadPackageFailed',
        EUpdateErrorCode.httpError,
        'download',
        ETranslations.update_server_not_responding_try_later,
      ],
      [
        'downloadASC',
        EAppUpdateStatus.downloadASC,
        'downloadASCFailed',
        EUpdateErrorCode.timeout,
        'downloadASC',
        ETranslations.update_download_timed_out_check_connection,
      ],
      [
        'verifyASC',
        EAppUpdateStatus.verifyASC,
        'verifyASCFailed',
        EUpdateErrorCode.integrityFailed,
        'verifyASC',
        ETranslations.update_signature_verification_failed_alert_text,
      ],
      [
        'verifyPackage',
        EAppUpdateStatus.verifyPackage,
        'verifyPackageFailed',
        EUpdateErrorCode.integrityFailed,
        'verifyPackage',
        ETranslations.update_installation_not_safe_alert_text,
      ],
    ] as const)(
      '%s failure with %s stores the safe code and translation key',
      async (_label, status, method, code, step, expectedText) => {
        resetAtom({ status });
        await service[method]({ code, step });
        await Promise.resolve();
        expect(atomValue.status).toBe(method);
        expect(atomValue.errorText).toBe(expectedText);
        expect(atomValue.updateError).toEqual({ code, step });
      },
    );

    test('invalid DTO and extra fields cannot reach persisted state', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadPackage });
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
        message: '/Users/private/package.zip',
        cause: { stack: 'secret' },
      } as any);
      await Promise.resolve();
      expect(atomValue.updateError).toEqual({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });
      expect(JSON.stringify(atomValue)).not.toContain('/Users/private');

      resetAtom({ status: EAppUpdateStatus.verifyASC });
      await service.verifyASCFailed({
        code: 'BAD',
        step: 'verifyASC',
        path: '/tmp/a',
      } as any);
      expect(atomValue.updateError).toEqual({
        code: EUpdateErrorCode.unknown,
        step: 'verifyASC',
      });
      expect(atomValue.errorText).toBe(ETranslations.global_update_failed);
    });

    test('cancelled failure does not change state or schedule recovery', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.cancelled,
        step: 'download',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.updateError).toBeUndefined();
      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });

    test('permanent integrity failure preserves failed state beyond recovery window', async () => {
      resetAtom({ status: EAppUpdateStatus.verifyASC, latestVersion: '2.0.0' });
      await service.verifyASCFailed({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      });
      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
      await service.refreshUpdateStatus();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
    });

    test('desktop package integrity failure clears the file and blocks the same URL', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      platform.isDesktop = true;
      try {
        resetAtom({
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
        });
        await service.downloadPackageFailed({
          code: EUpdateErrorCode.integrityFailed,
          step: 'download',
        });
        expect(AppUpdate.clearPackage).toHaveBeenCalledTimes(1);
        expect(atomValue.blockedDownloadUrl).toBe(atomValue.downloadUrl);
        expect(await service.canDownloadCurrentTarget()).toBe(false);
      } finally {
        platform.isDesktop = false;
      }
    });

    test('desktop app-shell download rejects the legacy placeholder downloadUrl', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        resetAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'feedUrl',
        });
        expect(await service.canDownloadCurrentTarget()).toBe(false);
      } finally {
        platform.isDesktop = false;
      }
    });

    test('desktop app-shell download is rejected without any download source', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        resetAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        // Neither an HTTPS URL nor the known desktop placeholder.
        expect(await service.canDownloadCurrentTarget()).toBe(false);
      } finally {
        platform.isDesktop = false;
      }
    });

    test('desktop app-shell download rejects an unknown non-HTTPS downloadUrl', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        resetAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'http://evil.com/app.dmg',
        });
        expect(await service.canDownloadCurrentTarget()).toBe(false);
      } finally {
        platform.isDesktop = false;
      }
    });

    test.each([
      [EAppUpdateStatus.downloadPackage, 'downloadPackageFailed'],
      [EAppUpdateStatus.verifyASC, 'verifyASCFailed'],
      [EAppUpdateStatus.verifyPackage, 'verifyPackageFailed'],
    ] as const)(
      'integrity cleanup keeps %s locked until the old target is quarantined',
      async (status, method) => {
        const {
          AppUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        const platform = require('@onekeyhq/shared/src/platformEnv').default;
        platform.isDesktop = true;
        let finish!: () => void;
        let started!: () => void;
        const held = new Promise<void>((resolve) => {
          finish = resolve;
        });
        const clearing = new Promise<void>((resolve) => {
          started = resolve;
        });
        AppUpdate.clearPackage.mockImplementationOnce(async () => {
          started();
          await held;
        });
        resetAtom({
          status,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'https://cdn.onekey.so/A.exe',
          downloadedEvent: {
            latestVersion: '2.0.0',
            downloadUrl: 'https://cdn.onekey.so/A.exe',
          },
        });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
          version: '3.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'https://cdn.onekey.so/B.exe',
          sha512: `${'B'.repeat(86)}==`,
        });
        try {
          const failure = service[method]({
            code: EUpdateErrorCode.integrityFailed,
            step: 'verifyPackage',
          });
          await clearing;
          await service.fetchAppUpdateInfo(true);
          expect(atomValue.latestVersion).toBe('2.0.0');
          expect(atomValue.status).toBe(status);
          expect(atomValue.blockedDownloadUrl).toBe(
            'https://cdn.onekey.so/A.exe',
          );
          finish();
          await failure;
          expect(atomValue.downloadedEvent).toBeUndefined();
          await service.fetchAppUpdateInfo(true);
          expect(atomValue.latestVersion).toBe('3.0.0');
          expect(atomValue.blockedDownloadUrl).toBeUndefined();
          expect(await service.canDownloadCurrentTarget()).toBe(true);
          expect(AppUpdate.clearPackage).toHaveBeenCalledTimes(1);
        } finally {
          finish();
          platform.isDesktop = false;
        }
      },
    );

    test.each([
      [true, 'Rejected'],
      [true, 'Superseded'],
      [true, 'Published'],
      [false, 'Rejected'],
      [false, 'Superseded'],
      [false, 'Published'],
    ] as const)(
      'desktop only arms quit installation after Ready is committed (mac=%s, %s)',
      async (mac, result) => {
        const {
          AppUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        const platform = require('@onekeyhq/shared/src/platformEnv').default;
        platform.isDesktop = true;
        platform.isDesktopMac = mac;
        const receipt = {
          latestVersion: '2.0.0',
          downloadUrl: mac
            ? 'https://cdn.onekey.so/release.zip'
            : 'https://cdn.onekey.so/release.exe',
        };
        resetAtom({
          ...receipt,
          status: EAppUpdateStatus.verifyPackage,
          downloadedEvent: receipt,
          updateStrategy: EUpdateStrategy.manual,
        });
        jest
          .spyOn(service, 'shouldSkipTargetByControl')
          .mockResolvedValue(false);
        jest
          .spyOn(
            service.backgroundApi.servicePendingInstallTask,
            'syncPendingInstallTaskWithReleaseInfo',
          )
          .mockImplementationOnce(async () => {
            expect(AppUpdate.preflightMacInstall).toHaveBeenCalledTimes(
              mac ? 1 : 0,
            );
            expect(AppUpdate.prepareQuitInstall).not.toHaveBeenCalled();
            if (result === 'Superseded') {
              atomValue = { ...atomValue, latestVersion: '3.0.0' };
            }
            return {
              result: result === 'Rejected' ? 'Rejected' : 'Stored',
              rollback: false,
            };
          });
        let statusAtArm: EAppUpdateStatus | undefined;
        AppUpdate.prepareQuitInstall.mockImplementationOnce(
          async (target?: IAppUpdateInfo) => {
            if (target) statusAtArm = atomValue.status;
          },
        );
        try {
          await expect(service.readyToInstall()).resolves.toBe(result);
          expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
          if (result === 'Published') {
            expect(statusAtArm).toBe(EAppUpdateStatus.ready);
            expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
              expect.objectContaining({ downloadedEvent: receipt }),
            );
          } else {
            expect(statusAtArm).toBeUndefined();
            expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
              undefined,
              receipt,
            );
          }
        } finally {
          platform.isDesktop = false;
          platform.isDesktopMac = false;
        }
      },
    );

    test('a lost quit registration reply leaves the committed Ready state intact', async () => {
      const { AppUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      const receipt = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/release.exe',
      };
      resetAtom({
        ...receipt,
        status: EAppUpdateStatus.verifyPackage,
        downloadedEvent: receipt,
        updateStrategy: EUpdateStrategy.silent,
      });
      AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
        new Error('IPC unavailable'),
      );
      try {
        await expect(service.readyToInstall()).resolves.toBe('Published');
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        expect(atomValue.downloadedEvent).toEqual(receipt);
        expect(pendingInstallTaskValue).toMatchObject({
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: receipt.latestVersion,
        });
      } finally {
        platformEnv.isDesktop = prevDesktop;
      }
    });

    test('a rejected queue write never arms a quit installer', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      const receipt = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/release.exe',
      };
      resetAtom({
        ...receipt,
        status: EAppUpdateStatus.verifyPackage,
        downloadedEvent: receipt,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest
        .spyOn(
          service.backgroundApi.servicePendingInstallTask,
          'syncPendingInstallTaskWithReleaseInfo',
        )
        .mockRejectedValueOnce(new Error('queue unavailable'));
      try {
        await expect(service.readyToInstall()).rejects.toThrow(
          'queue unavailable',
        );
        expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
          undefined,
          receipt,
        );
      } finally {
        platform.isDesktop = false;
      }
    });

    test('superseding a ready package revokes its actual prepared quit target', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/release-A',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/artifact-A.exe',
        },
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/B.exe',
        sha512: `${'B'.repeat(86)}==`,
      });
      try {
        await service.fetchAppUpdateInfo(true);
        expect(atomValue.status).toBe(EAppUpdateStatus.notify);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(undefined, {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/artifact-A.exe',
        });
      } finally {
        platform.isDesktop = false;
      }
    });

    test('quit revocation finishes before publishing B and serializes cold ready recovery', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      let finish!: () => void;
      let started!: () => void;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const revoking = new Promise<void>((resolve) => {
        started = resolve;
      });
      AppUpdate.prepareQuitInstall.mockImplementationOnce(async () => {
        started();
        await held;
      });
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/A.exe',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/A.exe',
        },
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/B.exe',
        sha512: `${'B'.repeat(86)}==`,
      });
      try {
        const fetch = service.fetchAppUpdateInfo(true);
        await revoking;
        expect(atomValue.latestVersion).toBe('2.0.0');
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        const restoreReady = service.readyToInstall();
        await Promise.resolve();
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
        finish();
        await Promise.all([fetch, restoreReady]);
        expect(atomValue.latestVersion).toBe('3.0.0');
        expect(atomValue.status).toBe(EAppUpdateStatus.notify);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(1);
      } finally {
        finish();
        platform.isDesktop = false;
      }
    });

    test('a rejected quit revocation preserves A instead of publishing B', async () => {
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
        new Error('installer already running'),
      );
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/A.exe',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/A.exe',
        },
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/B.exe',
        sha512: `${'B'.repeat(86)}==`,
      });
      try {
        await expect(service.fetchAppUpdateInfo(true)).rejects.toThrow(
          'installer already running',
        );
        expect(atomValue.latestVersion).toBe('2.0.0');
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        expect(atomValue.downloadedEvent?.downloadUrl).toBe(
          'https://cdn.onekey.so/A.exe',
        );
      } finally {
        platform.isDesktop = false;
      }
    });

    test.each([
      EAppUpdateStatus.verifyPackage,
      EAppUpdateStatus.downloadPackage,
    ])(
      'failed bad-package cleanup preserves integrity failure without a download event (%s)',
      async (status) => {
        const platform = require('@onekeyhq/shared/src/platformEnv').default;
        const {
          AppUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        platform.isDesktop = true;
        AppUpdate.clearPackage.mockRejectedValueOnce(new Error('file locked'));
        try {
          resetAtom({
            status,
            latestVersion: '2.0.0',
            downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
          });
          expect(atomValue.downloadedEvent).toBeUndefined();
          const method =
            status === EAppUpdateStatus.verifyPackage
              ? 'verifyPackageFailed'
              : 'downloadPackageFailed';
          await service[method]({
            code: EUpdateErrorCode.integrityFailed,
            step: 'verifyPackage',
          });
          expect(atomValue.blockedDownloadUrl).toBe(atomValue.downloadUrl);
          expect(atomValue.status).toBe(
            status === EAppUpdateStatus.verifyPackage
              ? EAppUpdateStatus.verifyPackageFailed
              : EAppUpdateStatus.downloadPackageFailed,
          );
          expect(atomValue.updateError?.code).toBe(
            EUpdateErrorCode.integrityFailed,
          );
        } finally {
          platform.isDesktop = false;
        }
      },
    );
  });

  // =========================================================================
  // Download timeout
  // =========================================================================
  describe('download timeout', () => {
    test('downloadPackage triggers downloadPackageFailed after 30 minutes', async () => {
      resetAtom({ status: EAppUpdateStatus.notify });

      await service.downloadPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      // Advance 30 minutes
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
      expect(atomValue.errorText).toBe(
        ETranslations.update_download_timed_out_check_connection,
      );
    });

    test('verifyPackage clears download timeout', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadPackage });

      await service.downloadPackage();
      await service.downloadASC();
      await service.verifyASC();
      // Move to verifyPackage before timeout
      await service.verifyPackage();

      // Advance past 30 min — should NOT trigger downloadPackageFailed
      await jest.advanceTimersByTimeAsync(31 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
    });

    test('readyToInstall clears download timeout', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });

      await service.downloadPackage();
      await service.updateDownloadedEvent({
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });
      await service.downloadASC();
      await service.verifyASC();
      await service.verifyPackage();
      await service.readyToInstall();

      await jest.advanceTimersByTimeAsync(31 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });

    test('second downloadPackage call resets the 30-minute timeout', async () => {
      resetAtom({ status: EAppUpdateStatus.notify });

      await service.downloadPackage();

      // Advance 20 minutes (less than 30)
      await jest.advanceTimersByTimeAsync(20 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      // Second call resets timeout
      await service.downloadPackage();

      // 20 more minutes (40 from first, 20 from second)
      await jest.advanceTimersByTimeAsync(20 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      // 11 more minutes (31 from second call) — timeout fires
      await jest.advanceTimersByTimeAsync(11 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });
  });

  // =========================================================================
  // Recovery: reset and state correction
  // =========================================================================
  describe('recovery and reset', () => {
    test('reset sets atom to done state with platform version', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '1.0.0' },
        errorText: ETranslations.update_network_exception_check_connection,
      });

      await service.reset();

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.latestVersion).toBe('1.0.0'); // from platformEnv mock
      expect(atomValue.downloadedEvent).toBeUndefined();
      expect(atomValue.previousAppVersion).toBeUndefined();
      expect(atomValue.jsBundle).toBeUndefined();
    });

    test('reset rewrites lastUpdateDialogShownAt to 0 so the 24h dialog throttle re-arms', async () => {
      // Settings → Clear update cache funnels through clearCache → reset.
      // The user-visible expectation is that after clearing, the next cold
      // launch shows the upgrade reminder dialog again (subject to other
      // gates: server has new version, manual strategy, native/desktop).
      //
      // Sentinel value 0 (not undefined): jotai persist's JSON.stringify
      // drops undefined keys, so a missing field would leave the previous
      // timestamp on disk and silently re-suppress the dialog. 0 survives
      // serialization and showUpdateDialogUI's truthy gate still treats it
      // as "never shown".
      resetAtom({
        status: EAppUpdateStatus.ready,
        lastUpdateDialogShownAt: Date.now() - 60_000, // shown 1 min ago
      });

      await service.reset();

      expect(atomValue.lastUpdateDialogShownAt).toBe(0);
    });

    test('resetToManualInstall sets manualInstall status and clears error', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackageFailed,
        errorText: ETranslations.update_installation_not_safe_alert_text,
      });

      await service.resetToManualInstall();

      expect(atomValue.status).toBe(EAppUpdateStatus.manualInstall);
      expect(atomValue.errorText).toBeUndefined();
    });

    test('resetToManualInstall revokes desktop quit handoff, clears pending task, and clears installSource', async () => {
      const { AppUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const snapshot = {
          latestVersion: '2.0.0',
          updateAt: 0,
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.manual,
          installSource: 'capsule' as const,
          downloadUrl: 'https://data.onekey.so/OneKey-2.0.0-amd64.deb',
          downloadedEvent: {
            latestVersion: '2.0.0',
            downloadUrl: 'https://data.onekey.so/OneKey-2.0.0-amd64.deb',
          },
        };
        resetAtom(snapshot);
        resetPendingTask({
          status: EPendingInstallTaskStatus.pending,
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: '2.0.0',
        });

        await service.resetToManualInstall(snapshot);

        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(undefined, {
          latestVersion: '2.0.0',
          downloadUrl: 'https://data.onekey.so/OneKey-2.0.0-amd64.deb',
        });
        expect(pendingInstallTaskValue).toBeUndefined();
        expect(atomValue.status).toBe(EAppUpdateStatus.manualInstall);
        expect(atomValue.installSource).toBeUndefined();
      } finally {
        platformEnv.isDesktop = prevDesktop;
      }
    });

    test('manual handoff records only a safe error code if quit revocation fails', async () => {
      const { AppUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');

      const prevDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        const downloadUrl = 'https://data.onekey.so/installer.deb';
        resetAtom({
          status: EAppUpdateStatus.ready,
          latestVersion: '2.0.0',
          downloadedEvent: { downloadUrl, latestVersion: '2.0.0' },
        });
        AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
          buildUpdateError({
            code: EUpdateErrorCode.installFailed,
            step: 'install',
          }),
        );

        await service.resetToManualInstall();

        expect(mockUpdateLogger.log).toHaveBeenCalledWith(
          `Manual install quit revocation failed: ${EUpdateErrorCode.installFailed}`,
        );
        expect(atomValue.status).toBe(EAppUpdateStatus.manualInstall);
      } finally {
        platformEnv.isDesktop = prevDesktop;
      }
    });

    test('resetToInComplete sets updateIncomplete status and clears error', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        errorText: ETranslations.update_network_exception_check_connection,
      });

      await service.resetToInComplete();

      expect(atomValue.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(atomValue.errorText).toBeUndefined();
    });

    test('can restart download after downloadPackageFailed', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadPackageFailed });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });

    test('can restart from verifyASCFailed by re-entering download', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASCFailed,
        errorText:
          ETranslations.update_signature_verification_failed_alert_text,
      });

      await service.downloadPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);

      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('can restart from verifyPackageFailed by re-entering download', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackageFailed,
        errorText: ETranslations.update_installation_not_safe_alert_text,
      });

      await service.downloadPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });

    test('reset clears timers without error even when no timers active', async () => {
      resetAtom({ status: EAppUpdateStatus.done });

      // Should not throw
      await service.reset();

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });
  });

  // =========================================================================
  // getUpdateStatus / getUpdateInfo / getDownloadEvent
  // =========================================================================
  describe('getters', () => {
    test('getUpdateStatus returns current status', async () => {
      resetAtom({ status: EAppUpdateStatus.ready });

      const status = await service.getUpdateStatus();

      expect(status).toBe(EAppUpdateStatus.ready);
    });

    test('getUpdateInfo returns full atom value', async () => {
      const expected: IAppUpdateInfo = {
        latestVersion: '2.0.0',
        updateAt: 123_456,
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.force,
      };
      resetAtom(expected);

      const info = await service.getUpdateInfo();

      expect(info.latestVersion).toBe('2.0.0');
      expect(info.status).toBe(EAppUpdateStatus.notify);
      expect(info.updateStrategy).toBe(EUpdateStrategy.force);
    });

    test('getDownloadEvent returns downloadedEvent from atom', async () => {
      const event = {
        latestVersion: '2.0.0',
        sha256: 'abc',
      };
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        downloadedEvent: event,
      });

      const result = await service.getDownloadEvent();

      expect(result).toEqual(event);
    });

    test('getDownloadEvent returns undefined when no event', async () => {
      resetAtom({ status: EAppUpdateStatus.done });

      const result = await service.getDownloadEvent();

      expect(result).toBeUndefined();
    });
  });

  // =========================================================================
  // shouldResumeStalledDownload — pure eligibility query for AppState 'active'
  // =========================================================================
  describe('shouldResumeStalledDownload', () => {
    test('read failure and an obsolete foreground snapshot do not consume the cooldown', async () => {
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });
      mockAtom.get.mockRejectedValueOnce(new Error('storage unavailable'));
      await expect(service.shouldResumeStalledDownload()).resolves.toBeNull();
      await expect(
        service.shouldResumeStalledDownload({
          expected: { ...atomValue, latestVersion: '1.5.0' },
        }),
      ).resolves.toBeNull();
      await expect(
        service.shouldResumeStalledDownload({ expected: atomValue }),
      ).resolves.toBe('downloadPackage');
    });

    test('a persisted retryable give-up resumes after a cold service restart with a fresh budget', async () => {
      const targetKey = '2.0.0:appShell';
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      for (let i = 0; i < 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await service.recordDownloadAttempt({ targetKey });
      }
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });
      await Promise.resolve();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
      expect(atomValue.updateError).toEqual({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      const restartedService = createService();
      expect(
        (await restartedService.getDownloadAttemptBudget({ targetKey }))
          .givenUp,
      ).toBe(false);
      expect(await restartedService.shouldResumeStalledDownload()).toBe(
        'downloadPackage',
      );
    });

    test("returns 'downloadPackage' when status is 'downloadPackageFailed'", async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });
      const step = await service.shouldResumeStalledDownload();
      expect(step).toBe('downloadPackage');
      // Pure query — atom must NOT be mutated.
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });

    test("returns 'downloadASC' when status is 'downloadASCFailed'", async () => {
      // Critical: ASC-only failures must NOT route through downloadPackage,
      // which would clear downloadedEvent and force a full package
      // re-download even though the bytes are already on disk.
      resetAtom({
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app.exe',
        },
        status: EAppUpdateStatus.downloadASCFailed,
        updateError: { code: EUpdateErrorCode.timeout, step: 'downloadASC' },
      });
      const step = await service.shouldResumeStalledDownload();
      expect(step).toBe('downloadASC');
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASCFailed);
    });

    test("returns null when status is 'downloadPackage' (in-flight)", async () => {
      // Critical regression guard: foreground transitions during an
      // in-flight download must NOT re-fire downloadPackage(); the native
      // module's isDownloading guard would throw "Already downloading"
      // (unrecoverable in the JS retry layer) and corrupt the active flow.
      resetAtom({ status: EAppUpdateStatus.downloadPackage });
      const step = await service.shouldResumeStalledDownload();
      expect(step).toBeNull();
    });

    test('returns null for verify-failed / install-failed / terminal states', async () => {
      for (const status of [
        EAppUpdateStatus.verifyASCFailed,
        EAppUpdateStatus.verifyPackageFailed,
        EAppUpdateStatus.failed,
        EAppUpdateStatus.updateIncomplete,
        EAppUpdateStatus.done,
        EAppUpdateStatus.notify,
        EAppUpdateStatus.ready,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.verifyPackage,
      ]) {
        resetAtom({ status });
        // eslint-disable-next-line no-await-in-loop
        const step = await service.shouldResumeStalledDownload();
        expect(step).toBeNull();
      }
    });

    test('30s cooldown serializes burst foreground events', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });

      // First call passes — cooldown consumed.
      expect(await service.shouldResumeStalledDownload()).toBe(
        'downloadPackage',
      );

      // Second call <30s later is rejected even though status is still
      // eligible. Mirrors the AppState 'change' burst that fires multiple
      // 'active' events on iOS scene transitions.
      expect(await service.shouldResumeStalledDownload()).toBeNull();

      // Past the cooldown — passes again.
      await jest.advanceTimersByTimeAsync(30_000);
      expect(await service.shouldResumeStalledDownload()).toBe(
        'downloadPackage',
      );
    });

    test('cooldown is consumed only when the call returns a step', async () => {
      // Sequence: ineligible → eligible → ineligible.
      // The first ineligible call must NOT consume cooldown, so the
      // immediately-following eligible call still passes.
      resetAtom({ status: EAppUpdateStatus.downloadPackage });
      expect(await service.shouldResumeStalledDownload()).toBeNull();

      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });
      expect(await service.shouldResumeStalledDownload()).toBe(
        'downloadPackage',
      );
    });

    test('concurrent callers race-safely: only one passes the gate', async () => {
      // Two AppState listeners (UpdateReminder + MoreActionButton) race
      // into shouldResumeStalledDownload on the same 'active' event. With
      // a non-atomic gate both passed; with the claim-before-await guard
      // only the first should return a non-null step.
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      });
      const [a, b] = await Promise.all([
        service.shouldResumeStalledDownload(),
        service.shouldResumeStalledDownload(),
      ]);
      expect([a, b].filter((v) => v !== null).length).toBe(1);
    });
  });

  // =========================================================================
  // updateLastDialogShownAt / clearLastDialogShownAt
  // =========================================================================
  describe('dialog shown tracking', () => {
    test('updateLastDialogShownAt sets timestamp', async () => {
      resetAtom({ lastUpdateDialogShownAt: undefined });

      const before = Date.now();
      await service.updateLastDialogShownAt({
        intent: updateIntent(atomValue),
        status: atomValue.status,
        storeUrl: atomValue.storeUrl,
      });

      expect(atomValue.lastUpdateDialogShownAt).toBeGreaterThanOrEqual(before);
    });

    test.each([
      { latestVersion: '3.0.0' },
      { status: EAppUpdateStatus.done },
      { storeUrl: 'https://apps.apple.com/other' },
    ])('a stale offer cannot throttle a replacement %j', async (change) => {
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        storeUrl: 'https://apps.apple.com/current',
      });
      const owner = {
        intent: updateIntent(atomValue),
        status: atomValue.status,
        storeUrl: atomValue.storeUrl,
      };
      resetAtom({ ...atomValue, ...change });
      await service.updateLastDialogShownAt(owner);
      expect(atomValue.lastUpdateDialogShownAt).toBeUndefined();
    });

    test('clearLastDialogShownAt resets timestamp to 0 (persist-safe sentinel)', async () => {
      // We write 0 instead of undefined because jotai persist drops
      // undefined keys during JSON serialization, which would leave the
      // previous timestamp on disk. 0 round-trips through persist and
      // showUpdateDialogUI's `if (lastUpdateDialogShownAt && ...)` truthy
      // gate still treats it as "never shown".
      resetAtom({ lastUpdateDialogShownAt: Date.now() });

      await service.clearLastDialogShownAt();

      expect(atomValue.lastUpdateDialogShownAt).toBe(0);
    });
  });

  // =========================================================================
  // Bind the analytics id and the transfer receipt in the same admission.
  // =========================================================================
  describe('download attempt identity', () => {
    test('cancellation acknowledges only an attempt actually returned to notify', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
      await service.downloadPackage(undefined, 'current');
      expect(
        await service.cancelInFlightUpdate({
          latestVersion: '2.0.0',
          attemptId: 'current',
        }),
      ).toBe(true);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });
    test('the next admission rotates the persisted id and rejects late callbacks for the same release', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
      const event = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      };
      expect(await service.downloadPackage(undefined, 'first')).toBe(true);
      expect(atomValue.currentUpdateAttemptId).toBe('first');
      expect(await service.downloadPackage(undefined, 'second')).toBe(true);
      expect(atomValue.currentUpdateAttemptId).toBe('second');
      expect(
        await service.cancelInFlightUpdate({
          latestVersion: '2.0.0',
          attemptId: 'first',
        }),
      ).toBe(false);
      await service.downloadPackageFailed(
        { code: EUpdateErrorCode.networkError, step: 'download' },
        { attemptId: 'first' },
      );
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(await service.updateDownloadedEvent(event, 'first')).toBe(false);
      expect(atomValue.downloadedEvent).toBeUndefined();
      expect(await service.updateDownloadedEvent(event, 'second')).toBe(true);
      expect(await service.downloadASC(false, 'first')).toBe(false);
      expect(await service.downloadASC(false, 'second')).toBe(true);
      expect(await service.verifyASC(false, 'second')).toBe(true);
      expect(await service.verifyPackage(false, 'second')).toBe(true);
      expect(await service.readyToInstall('first')).toBe('Superseded');
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
      expect(await service.readyToInstall('second')).toBe('Published');
    });

    test('a rejected download leaves the current attempt intact', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        currentUpdateAttemptId: 'first',
      });
      expect(await service.downloadPackage(undefined, 'second')).toBe(false);
      expect(atomValue.currentUpdateAttemptId).toBe('first');
    });

    test('a download without an id clears the old attempt', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        currentUpdateAttemptId: 'first',
      });
      expect(await service.downloadPackage()).toBe(true);
      expect(atomValue.currentUpdateAttemptId).toBeUndefined();
    });

    test('reset() clears the persisted attemptId so the next cycle starts clean', async () => {
      resetAtom({ currentUpdateAttemptId: 'attempt-uuid-1' });

      await service.reset();

      // reset() is a full-replace set; any field absent from the literal
      // becomes undefined, which is exactly what we want here.
      expect(atomValue.currentUpdateAttemptId).toBeUndefined();
    });
  });

  // =========================================================================
  // clearCache
  // =========================================================================
  describe('clearCache', () => {
    test('a shell deletion error is reported after logical cleanup and can be retried', async () => {
      const { AppUpdate, BundleUpdate } = jest.requireMock<{
        AppUpdate: { clearPackage: jest.Mock };
        BundleUpdate: { clearDownload: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const previous = platformEnv.isDesktop;
      Object.assign(platformEnv, { isDesktop: true });
      try {
        resetAtom({ status: EAppUpdateStatus.ready, latestVersion: '2.0.0' });
        resetPendingTask({
          status: EPendingInstallTaskStatus.pending,
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: '2.0.0',
        });
        AppUpdate.clearPackage.mockRejectedValueOnce(
          buildUpdateError({
            code: EUpdateErrorCode.storageError,
            step: 'cleanup',
          }),
        );
        await expect(service.clearCache()).rejects.toMatchObject({
          autoToast: true,
          data: {
            updateError: {
              code: EUpdateErrorCode.storageError,
              step: 'cleanup',
            },
          },
        });
        expect(BundleUpdate.clearDownload).toHaveBeenCalled();
        expect(atomValue.status).toBe(EAppUpdateStatus.done);
        expect(pendingInstallTaskValue).toBeUndefined();
        await expect(service.clearCache()).resolves.toEqual({ cleared: true });
      } finally {
        Object.assign(platformEnv, { isDesktop: previous });
      }
    });

    test('clears native caches and resets atom', async () => {
      const {
        AppUpdate,
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');

      resetAtom({
        status: EAppUpdateStatus.ready,
        downloadedEvent: { latestVersion: '2.0.0' },
      });
      for (let i = 1; i <= 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await service.recordDownloadAttempt({ targetKey: '1.0.0:10' });
      }

      await service.clearCache();

      expect(AppUpdate.clearPackage).toHaveBeenCalled();
      expect(BundleUpdate.clearDownload).toHaveBeenCalled();
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      await expect(
        service.getDownloadAttemptBudget({ targetKey: '1.0.0:10' }),
      ).resolves.toMatchObject({ attemptCount: 0, givenUp: false });
    });

    test('also rewrites lastUpdateDialogShownAt to 0 (re-arms the 24h dialog)', async () => {
      // End-to-end guarantee for "Settings → Clear update cache":
      // pressing it must reset the dialog throttle so the user sees
      // the upgrade reminder again on the next cold launch. clearCache
      // delegates to reset() for this; this test pins the contract at
      // the public-API level so a refactor that breaks the chain is
      // caught here, not by an end-user not seeing the dialog.
      // 0 (not undefined) — see the matching reset() test for the
      // jotai-persist serialization rationale.
      resetAtom({
        status: EAppUpdateStatus.ready,
        lastUpdateDialogShownAt: Date.now() - 5 * 60_000,
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.clearCache();

      expect(atomValue.lastUpdateDialogShownAt).toBe(0);
    });

    test('wipes in-memory fetch caches so the post-reset check cannot replay a stale featuredChangelog (OK-54862)', async () => {
      service.cachedUpdateInfo = {
        version: '9906.15.1',
        updateStrategy: EUpdateStrategy.manual,
        featuredChangelog: {
          version: '9906.15.1',
          features: [{ mediaUrl: 'https://x/a.png', mediaType: 'image' }],
        },
      };
      service.updateAt = Date.now();

      // Isolate the invalidation step from the post-reset fetch flow.
      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

      await service.clearCache();

      expect(service.cachedUpdateInfo).toBeUndefined();
      expect(service.updateAt).toBe(0);
    });

    test('withdraws the attempt and cancels foreground work before deleting either cache', async () => {
      const { AppUpdate, BundleUpdate } = jest.requireMock<{
        AppUpdate: { clearPackage: jest.Mock };
        BundleUpdate: { clearDownload: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const calls: string[] = [];
      const onCancel = () =>
        calls.push(atomValue.currentUpdateAttemptId ?? 'retired');
      appEventBus.on(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
      try {
        resetAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.downloadPackage,
          currentUpdateAttemptId: 'active',
        });
        AppUpdate.clearPackage.mockImplementationOnce(async () => {
          calls.push('package');
        });
        BundleUpdate.clearDownload.mockImplementationOnce(async () => {
          calls.push('bundle');
        });
        jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);
        await expect(service.clearCache()).resolves.toEqual({ cleared: true });
        expect(AppUpdate.clearPackage).toHaveBeenCalledWith({
          cancelIncoming: true,
        });
        expect(calls).toEqual(['retired', 'package', 'bundle']);
      } finally {
        appEventBus.off(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
      }
    });

    test('withdraws and retires active transfers, pending tasks, recovery offers, and open command sessions across seeds', async () => {
      const {
        Event: PolicyEvent,
        State: PolicyState,
        operationPolicy,
      } = require('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');

      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);
      const cancelEvents: number[] = [];
      const onCancel = () => cancelEvents.push(Date.now());
      appEventBus.on(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
      try {
        // 1. Recovery seed: open Transfer command session + in-flight downloadPackage + late write attempt
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '20',
          status: EAppUpdateStatus.downloadPackage,
          currentUpdateAttemptId: 'inflight-attempt-1',
          updateStrategy: EUpdateStrategy.silent,
        });
        await expect(
          service.runUpdateStep({
            policy: operationPolicy,
            id: 'concurrent-assess',
            kind: 'open',
            state: PolicyState.Assess,
            command: PolicyEvent.Check,
          }),
        ).resolves.toMatchObject({ kind: 'action', method: 'onReadRelease' });
        const openReply = await service.runUpdateStep({
          policy: operationPolicy,
          id: 'session-inflight-1',
          kind: 'open',
          state: PolicyState.Assess,
          command: PolicyEvent.Transfer,
        });
        expect(openReply).toMatchObject({
          kind: 'action',
          method: 'onReadTransfer',
        });

        await expect(service.clearCache()).resolves.toEqual({ cleared: true });
        expect(cancelEvents).toHaveLength(1);
        expect(atomValue.status).toBe(EAppUpdateStatus.done);
        expect(atomValue.currentUpdateAttemptId).toBeUndefined();

        await expect(
          service.runUpdateStep({
            policy: operationPolicy,
            id: 'concurrent-assess',
            kind: 'return',
            method: 'onReadRelease',
            step: 1,
            result: PolicyEvent.Stale,
          }),
        ).resolves.toMatchObject({
          kind: 'done',
          state: PolicyState.Stopped,
          event: PolicyEvent.Stale,
        });

        // Retired command session rejects late return messages with Conflict, and late download receipt cannot write back
        await expect(
          service.runUpdateStep({
            policy: operationPolicy,
            id: 'session-inflight-1',
            kind: 'return',
            method: 'onReadTransfer',
            step: 1,
            result: PolicyEvent.BeginDownload,
          }),
        ).rejects.toThrow('Conflict');
        await expect(
          service.updateDownloadedEvent(
            {
              latestVersion: '1.0.0',
              bundleVersion: '20',
              downloadUrl: 'https://cdn.onekey.so/20.zip',
            },
            'inflight-attempt-1',
          ),
        ).resolves.toBe(false);
        expect(atomValue.status).toBe(EAppUpdateStatus.done);

        // 2. RetryDownload seed: downloadPackageFailed
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '21',
          status: EAppUpdateStatus.downloadPackageFailed,
          updateStrategy: EUpdateStrategy.silent,
        });
        await expect(service.clearCache()).resolves.toEqual({ cleared: true });
        expect(atomValue.status).toBe(EAppUpdateStatus.done);

        // 3. Pending seed: active pending install task
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '22',
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.silent,
        });
        resetPendingTask({
          status: EPendingInstallTaskStatus.pending,
          type: EPendingInstallTaskType.jsBundleSwitch,
          targetAppVersion: '1.0.0',
          targetBundleVersion: '22',
        });
        await expect(service.clearCache()).resolves.toEqual({ cleared: true });
        expect(pendingInstallTaskValue).toBeUndefined();
        expect(atomValue.status).toBe(EAppUpdateStatus.done);
        expect(cancelEvents).toHaveLength(3);
      } finally {
        appEventBus.off(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
      }
    });

    test('preserves ready snapshot and pending task when UI install lease is active or desktop staged package refuses cleanup', async () => {
      const { AppUpdate } = jest.requireMock<{
        AppUpdate: {
          clearPackage: jest.Mock;
          prepareQuitInstall: jest.Mock;
        };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const prevDesktop = platformEnv.isDesktop;
      platformEnv.isDesktop = true;
      try {
        resetAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.ready,
          downloadUrl: 'https://data.onekey.so/OneKey-2.0.0.zip',
          downloadedEvent: {
            latestVersion: '2.0.0',
            downloadUrl: 'https://data.onekey.so/OneKey-2.0.0.zip',
          },
        });
        const leaseId = await service.claimUiInstall();
        expect(leaseId).toBeDefined();
        await expect(service.clearCache()).resolves.toEqual({ cleared: false });
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        await service.releaseUiInstall(leaseId!);

        resetPendingTask({
          status: EPendingInstallTaskStatus.pending,
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: '2.0.0',
        });
        AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
          buildUpdateError({
            code: EUpdateErrorCode.installFailed,
            step: 'install',
          }),
        );
        await expect(service.clearCache()).resolves.toEqual({ cleared: false });
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
          undefined,
          undefined,
          { forCacheClear: true },
        );
        expect(AppUpdate.clearPackage).not.toHaveBeenCalled();
        expect(pendingInstallTaskValue).toBeDefined();
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);

        AppUpdate.clearPackage.mockRejectedValueOnce(
          buildUpdateError({
            code: EUpdateErrorCode.installFailed,
            step: 'cleanup',
          }),
        );
        await expect(service.clearCache()).resolves.toEqual({ cleared: false });
        expect(pendingInstallTaskValue).toBeDefined();
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
      } finally {
        platformEnv.isDesktop = prevDesktop;
      }
    });
  });

  // =========================================================================
  // fetchConfig security validations
  // =========================================================================
  describe('fetchConfig security', () => {
    function mockFetchConfigResponse(data: any) {
      const mockClient = {
        get: jest.fn(async () => ({ data: { code: 0, data } })),
      };
      jest.spyOn(service, 'getClient').mockResolvedValue(mockClient as any);
      return mockClient;
    }

    test('rejects unknown updateStrategy value', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: 99,
      });

      const result = await service.fetchConfig();

      // Should return cached (undefined initially), not update cache
      expect(result).toBeUndefined();
    });

    test('accepts valid updateStrategy values', async () => {
      for (const strategy of [
        EUpdateStrategy.silent,
        EUpdateStrategy.force,
        EUpdateStrategy.manual,
        EUpdateStrategy.seamless,
      ]) {
        mockFetchConfigResponse({
          version: '2.0.0',
          updateStrategy: strategy,
        });

        const result = await service.fetchConfig();

        expect(result).toBeDefined();
        expect(result?.version).toBe('2.0.0');
      }
    });

    test('rejects jsBundle with HTTP downloadUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        jsBundle: {
          downloadUrl: 'http://evil.com/bundle.zip',
          sha256: 'abc',
        },
      });

      const result = await service.fetchConfig();

      // Should return cached, not update with insecure URL
      expect(result).toBeUndefined();
    });

    test('accepts jsBundle with HTTPS downloadUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'a'.repeat(64),
          fileSize: 1024,
        },
      });

      const result = await service.fetchConfig();

      expect(result).toBeDefined();
      expect(result?.jsBundle?.downloadUrl).toBe(
        'https://cdn.onekey.so/bundle.zip',
      );
    });

    test('rejects jsBundle with invalid sha256 or fileSize', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'not-a-64-char-hex',
        },
      });
      expect(await service.fetchConfig()).toBeUndefined();

      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'a'.repeat(64),
          fileSize: 0,
        },
      });
      expect(await service.fetchConfig()).toBeUndefined();

      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'a'.repeat(64),
          fileSize: 513 * 1024 * 1024,
        },
      });
      expect(await service.fetchConfig()).toBeUndefined();
    });

    test('preserves valid jsBundle diff metadata and clears invalid diff metadata while keeping full bundle', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.silent,
        jsBundleVersion: '10',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'a'.repeat(64),
          fileSize: 1024,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
          diffSha256: 'b'.repeat(64),
          diffFileSize: 256,
          diffSignature: 'diff-sig',
        },
      });
      const validResult = await service.fetchConfig();
      expect(validResult?.jsBundle).toEqual({
        downloadUrl: 'https://cdn.onekey.so/bundle.zip',
        sha256: 'a'.repeat(64),
        fileSize: 1024,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffSha256: 'b'.repeat(64),
        diffFileSize: 256,
        diffSignature: 'diff-sig',
      });

      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.silent,
        jsBundleVersion: '11',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-11.zip',
          sha256: 'c'.repeat(64),
          fileSize: 2048,
          signature: 'full-sig-11',
          diffDownloadUrl: 'http://insecure.onekey.so/diff-11.zip',
          diffSha256: 'd'.repeat(64),
          diffFileSize: 128,
          diffSignature: 'diff-sig-11',
        },
      });
      const fallbackResult = await service.fetchConfig();
      expect(fallbackResult?.jsBundle).toEqual({
        downloadUrl: 'https://cdn.onekey.so/bundle-11.zip',
        sha256: 'c'.repeat(64),
        fileSize: 2048,
        signature: 'full-sig-11',
        diffDownloadUrl: undefined,
        diffSha256: undefined,
        diffFileSize: undefined,
        diffSignature: undefined,
      });
    });

    test('rejects appShell with HTTP downloadUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'http://evil.com/app.dmg',
      });

      const result = await service.fetchConfig();

      expect(result).toBeUndefined();
    });

    test('desktop rejects a legacy placeholder downloadUrl', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        mockFetchConfigResponse({
          version: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'feedUrl',
        });

        const result = await service.fetchConfig();

        expect(result).toBeUndefined();
      } finally {
        platform.isDesktop = false;
      }
    });

    test('desktop sends runtime arch query param to /utility/v1/app-update', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      const originalDesktopApiProxy = (globalThis as any).desktopApiProxy;
      platform.isDesktop = true;
      (globalThis as any).desktopApiProxy = {
        appUpdate: {
          getRuntimeArch: jest
            .fn()
            .mockResolvedValue(EDesktopUpdateArch.Universal),
        },
      };
      try {
        const validSha256 = 'a'.repeat(64);
        const mockClient = mockFetchConfigResponse({
          version: '6.9.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl:
            'https://cdn.onekey.so/OneKey-Wallet-6.9.0-mac-arm64.zip',
          sha256: validSha256,
        });

        const result = await service.fetchConfig({ isManualCheck: true });

        expect(mockClient.get).toHaveBeenLastCalledWith(
          '/utility/v1/app-update',
          {
            params: {
              checkSource: 'manual',
              arch: EDesktopUpdateArch.Universal,
            },
          },
        );
        expect(result?.sha256).toBe(validSha256);
      } finally {
        platform.isDesktop = false;
        (globalThis as any).desktopApiProxy = originalDesktopApiProxy;
      }
    });

    test('rejects invalid top-level sha256', async () => {
      mockFetchConfigResponse({
        version: '6.9.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/OneKey-Wallet-6.9.0-mac-arm64.zip',
        sha256: 'not-a-valid-sha256',
      });

      expect(await service.fetchConfig()).toBeUndefined();
    });

    test('native rejects the desktop placeholder downloadUrl', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = false;
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'feedUrl',
      });
      expect(await service.fetchConfig()).toBeUndefined();
    });

    test('desktop rejects an unknown non-HTTPS downloadUrl', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        mockFetchConfigResponse({
          version: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'http://evil.com/app.dmg',
        });
        expect(await service.fetchConfig()).toBeUndefined();
      } finally {
        platform.isDesktop = false;
      }
    });

    test('accepts appShell with HTTPS downloadUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/app.dmg',
      });

      const result = await service.fetchConfig();

      expect(result).toBeDefined();
      expect(result?.downloadUrl).toBe('https://cdn.onekey.so/app.dmg');
    });

    test('clears non-HTTPS storeUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        storeUrl: 'http://evil.com/store',
      });

      const result = await service.fetchConfig();

      expect(result).toBeDefined();
      expect(result?.storeUrl).toBeUndefined();
    });

    test('accepts HTTPS storeUrl', async () => {
      mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        storeUrl: 'https://apps.apple.com/app/onekey/id1609559473',
      });

      const result = await service.fetchConfig();

      expect(result).toBeDefined();
      expect(result?.storeUrl).toBe(
        'https://apps.apple.com/app/onekey/id1609559473',
      );
    });

    test('passes checkSource=manual query param only when isManualCheck is true', async () => {
      const mockClient = mockFetchConfigResponse({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });

      await service.fetchConfig();
      expect(mockClient.get).toHaveBeenLastCalledWith('/utility/v1/app-update');

      await service.fetchConfig({ isManualCheck: true });
      expect(mockClient.get).toHaveBeenLastCalledWith(
        '/utility/v1/app-update',
        { params: { checkSource: 'manual' } },
      );

      const fetchSpy = jest
        .spyOn(service, 'fetchAppUpdateInfo')
        .mockResolvedValue({} as any);
      await service.fetchAppUpdateInfoByManual();
      expect(fetchSpy).toHaveBeenCalledWith(true, { isManualCheck: true });
      fetchSpy.mockRestore();
    });
  });

  // =========================================================================
  // Desktop direct-URL app-shell update
  // =========================================================================
  describe('desktop direct-URL app-shell update', () => {
    test('a full-update payload with direct HTTPS downloadUrl and sha256 reaches notify', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        const validSha256 = 'b'.repeat(64);
        const downloadUrl =
          'https://cdn.onekey.so/OneKey-Wallet-9906.17.2-mac-arm64.zip';
        const get = jest.fn(async () => ({
          data: {
            code: 0,
            data: {
              version: '9906.17.2',
              platform: 'desktop-macosARM',
              updateStrategy: EUpdateStrategy.manual,
              isForceUpdate: false,
              downloadUrl,
              sha256: validSha256,
              fileSize: 123_456,
              storeUrl: null,
              changeLog: '### Improvements',
              summary: 'Improved network connection stability.',
            },
          },
        }));
        jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

        const info = await service.fetchAppUpdateInfo(true);

        expect(info.status).toBe(EAppUpdateStatus.notify);
        expect(info.latestVersion).toBe('9906.17.2');
        expect(info.downloadUrl).toBe(downloadUrl);
        expect(info.sha256).toBe(validSha256);
        expect(info.updateStrategy).toBe(EUpdateStrategy.manual);
        expect(await service.canDownloadCurrentTarget()).toBe(true);

        // A failed integrity check quarantines the failing download URL…
        resetAtom({
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '9906.17.2',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl,
          sha256: validSha256,
        });
        await service.downloadPackageFailed({
          code: EUpdateErrorCode.integrityFailed,
          step: 'download',
        });
        expect(await service.canDownloadCurrentTarget()).toBe(false);

        // …and a newer target clears the quarantine.
        jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
          version: '9906.18.0',
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl:
            'https://cdn.onekey.so/OneKey-Wallet-9906.18.0-mac-arm64.zip',
          sha256: 'c'.repeat(64),
        });
        await service.fetchAppUpdateInfo(true);
        expect(atomValue.latestVersion).toBe('9906.18.0');
        expect(atomValue.blockedDownloadUrl).toBeUndefined();
        expect(await service.canDownloadCurrentTarget()).toBe(true);
      } finally {
        platform.isDesktop = false;
      }
    });

    test('a desktop appShell payload with neither downloadUrl nor storeUrl does not enter notify (prevents Force lockout)', async () => {
      const platform = require('@onekeyhq/shared/src/platformEnv').default;
      platform.isDesktop = true;
      try {
        resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        const get = jest.fn(async () => ({
          data: {
            code: 0,
            data: {
              version: '9906.17.2',
              platform: 'desktop-linux',
              updateStrategy: EUpdateStrategy.force,
              downloadUrl: null,
              storeUrl: null,
              sha512: null,
            },
          },
        }));
        jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

        const info = await service.fetchAppUpdateInfo(true);

        expect(info.status).toBe(EAppUpdateStatus.done);
      } finally {
        platform.isDesktop = false;
      }
    });
  });

  // =========================================================================
  // isNeedSyncAppUpdateInfo
  // =========================================================================
  describe('isNeedSyncAppUpdateInfo', () => {
    test('allows sync during downloadPackage (metadata stays fresh)', async () => {
      resetAtom({ status: EAppUpdateStatus.downloadPackage });

      const result = await service.isNeedSyncAppUpdateInfo();

      // Sync is no longer blocked — metadata is kept up-to-date
      // while the second layer (isUpdating) prevents status change
      expect(result).toBe(true);
    });

    test('allows sync during ready (metadata stays fresh)', async () => {
      resetAtom({ status: EAppUpdateStatus.ready });

      const result = await service.isNeedSyncAppUpdateInfo();

      expect(result).toBe(true);
    });

    test('returns true when forceUpdate is true', async () => {
      resetAtom({
        status: EAppUpdateStatus.done,
        updateAt: Date.now(),
      });

      const result = await service.isNeedSyncAppUpdateInfo(true);

      expect(result).toBe(true);
    });
  });

  // =========================================================================
  // isNeedSyncAppUpdateInfo — detailed time and platform behavior
  // =========================================================================
  describe('isNeedSyncAppUpdateInfo detailed behavior', () => {
    // Helper: consume the module-level firstLaunch flag so we test pure logic
    async function consumeFirstLaunch(svc: any) {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: Date.now() });
      await svc.isNeedSyncAppUpdateInfo();
    }

    test('firstLaunch flag returns true regardless of recent updateAt', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      resetAtom({
        status: EAppUpdateStatus.done,
        updateAt: Date.now(), // recent — would normally NOT need sync
      });

      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(true);
    });

    test('after firstLaunch consumed, recent updateAt returns false', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      resetAtom({ status: EAppUpdateStatus.done, updateAt: Date.now() });
      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(false);
    });

    test('returns true when updateAt exceeds 1 hour', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
      resetAtom({ status: EAppUpdateStatus.done, updateAt: twoHoursAgo });

      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(true);
    });

    test('returns false when updateAt is within 1 hour', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
      resetAtom({ status: EAppUpdateStatus.done, updateAt: thirtyMinAgo });

      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(false);
    });

    test('Extension platform uses 24-hour window instead of 1-hour', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      const pEnv = require('@onekeyhq/shared/src/platformEnv').default;
      pEnv.isExtension = true;
      await consumeFirstLaunch(freshService);

      // 2 hours ago — within 24h extension window → false
      const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
      resetAtom({ status: EAppUpdateStatus.done, updateAt: twoHoursAgo });
      const result1 = await freshService.isNeedSyncAppUpdateInfo();
      expect(result1).toBe(false);

      // 25 hours ago — exceeds 24h extension window → true
      const twentyFiveHoursAgo = Date.now() - 25 * 60 * 60 * 1000;
      resetAtom({
        status: EAppUpdateStatus.done,
        updateAt: twentyFiveHoursAgo,
      });
      const result2 = await freshService.isNeedSyncAppUpdateInfo();
      expect(result2).toBe(true);

      pEnv.isExtension = false;
    });

    test('no status blocks sync — all statuses allow metadata refresh', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      const allStatuses = [
        EAppUpdateStatus.done,
        EAppUpdateStatus.notify,
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.downloadPackageFailed,
        EAppUpdateStatus.downloadASC,
        EAppUpdateStatus.downloadASCFailed,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.verifyASCFailed,
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.verifyPackageFailed,
        EAppUpdateStatus.ready,
        EAppUpdateStatus.failed,
        EAppUpdateStatus.manualInstall,
        EAppUpdateStatus.updateIncomplete,
      ];

      for (const status of allStatuses) {
        resetAtom({ status, updateAt: 0 }); // old updateAt → exceeds 1hr
        const result = await freshService.isNeedSyncAppUpdateInfo();
        expect(result).toBe(true);
      }
    });
  });

  // =========================================================================
  // refreshUpdateStatus (first launch after update)
  // =========================================================================
  describe('refreshUpdateStatus', () => {
    test('resets status to done when first launch after app shell update', async () => {
      // Simulate: latestVersion matches platformEnv.version (1.0.0),
      // and status is not done → isFirstLaunchAfterUpdated returns true
      resetAtom({
        latestVersion: '1.0.0',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        updateAt: Date.now(),
        downloadedEvent: { latestVersion: '1.0.0' },
      });

      await service.refreshUpdateStatus();

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.downloadedEvent).toBeUndefined();
      expect(atomValue.jsBundleVersion).toBeUndefined();
      expect(atomValue.jsBundle).toBeUndefined();
    });

    test('does not reset when status is already done', async () => {
      resetAtom({
        latestVersion: '1.0.0',
        status: EAppUpdateStatus.done,
        updateStrategy: EUpdateStrategy.manual,
        updateAt: 12_345,
      });

      await service.refreshUpdateStatus();

      // updateAt should remain unchanged (not reset to 0)
      expect(atomValue.updateAt).toBe(12_345);
    });
  });

  describe('refreshDownloadUrlForRetry', () => {
    test.each([
      [
        'another attempt owns the transfer',
        { currentUpdateAttemptId: 'next' },
        EAppUpdateStatus.downloadPackage,
      ],
      [
        'verification has started',
        { status: EAppUpdateStatus.verifyASC },
        EAppUpdateStatus.verifyASC,
      ],
      [
        'the URL is withdrawn',
        { downloadUrl: undefined },
        EAppUpdateStatus.notify,
      ],
      [
        'the update requires manual consent',
        { updateStrategy: EUpdateStrategy.manual },
        EAppUpdateStatus.notify,
      ],
    ] as const)(
      'a renewed link is not handed to the worker when %s',
      async (_, patch, status) => {
        resetAtom({
          currentUpdateAttemptId: 'first',
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.silent,
          status: EAppUpdateStatus.downloadPackage,
          downloadUrl: 'https://cdn.onekey.so/old',
        });
        jest
          .spyOn(service, 'fetchAppUpdateInfo')
          .mockImplementationOnce(async () => {
            atomValue = {
              ...atomValue,
              downloadUrl: 'https://cdn.onekey.so/new',
              ...patch,
            };
            return atomValue;
          });
        await expect(service.refreshDownloadUrlForRetry()).resolves.toEqual({
          refreshed: false,
          superseded: true,
        });
        expect(atomValue).toMatchObject(patch);
        expect(atomValue.status).toBe(status);
      },
    );

    test('a native rollback invalidates the old attempt even when the update was forced', async () => {
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        currentUpdateAttemptId: 'rolled-back',
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.force,
        jsBundle: { downloadUrl: 'https://cdn.onekey.so/bundle-5.zip' },
      });
      syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, {
        appVersion: '1.0.0',
        bundleVersion: '5',
      });
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValueOnce(undefined);
      await expect(service.refreshDownloadUrlForRetry()).resolves.toEqual({
        refreshed: false,
        superseded: true,
      });
      expect(atomValue.ignoredTargets?.['1.0.0:5']?.reason).toBe('BOOT_FAILED');
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.currentUpdateAttemptId).toBeUndefined();
    });

    test('a failed post-refresh read never returns the old URL', async () => {
      resetAtom({ downloadUrl: 'https://cdn.onekey.so/old' });
      const failure = new Error('storage unavailable');
      jest
        .spyOn(service, 'fetchAppUpdateInfo')
        .mockImplementationOnce(async () => {
          mockAtom.get.mockRejectedValueOnce(failure);
          return atomValue;
        });
      await expect(service.refreshDownloadUrlForRetry()).rejects.toBe(failure);
    });

    test('forces a server re-sign so the sync throttle cannot serve the dead URL — calls fetchAppUpdateInfo(true)', async () => {
      // The dead-URL refresh fires on a 401/403 download retry, which can land
      // inside the normal sync-throttle window. It MUST force: with the
      // non-forced path, isNeedSyncAppUpdateInfo short-circuits to the cached
      // (still-dead) URL, nothing is re-signed, and the retry gives up as
      // urlDead. This locks the force flag in (mutation guard: flip to `false`
      // and this test goes red).
      resetAtom({
        downloadUrl: 'https://dl.onekey.so/app?token=stale',
        jsBundle: {
          downloadUrl: 'https://dl.onekey.so/bundle.zip?token=stale',
          sha256: 'abc',
        },
      });
      const fetchSpy = jest
        .spyOn(service, 'fetchAppUpdateInfo')
        .mockImplementation(async () => {
          // Simulate the server re-signing and writing fresh URLs back into
          // the persist atom (only reachable when the throttle is bypassed).
          atomValue = {
            ...atomValue,
            downloadUrl: 'https://dl.onekey.so/app?token=fresh',
            jsBundle: {
              downloadUrl: 'https://dl.onekey.so/bundle.zip?token=fresh',
              sha256: 'abc',
            },
          };
          return atomValue;
        });

      const result = await service.refreshDownloadUrlForRetry();

      expect(fetchSpy).toHaveBeenCalledWith(true);
      expect(result.refreshed).toBe(true);
      expect(result.downloadUrl).toBe('https://dl.onekey.so/app?token=fresh');
      expect(result.jsBundleDownloadUrl).toBe(
        'https://dl.onekey.so/bundle.zip?token=fresh',
      );
    });

    test('reports refreshed=false when the re-fetch leaves the URL unchanged', async () => {
      resetAtom({ downloadUrl: 'https://dl.onekey.so/app?token=same' });
      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

      const result = await service.refreshDownloadUrlForRetry();

      expect(result.refreshed).toBe(false);
    });

    test('reports refreshed=false when the forced re-fetch throws', async () => {
      resetAtom({ downloadUrl: 'https://dl.onekey.so/app?token=stale' });
      jest
        .spyOn(service, 'fetchAppUpdateInfo')
        .mockRejectedValue(new Error('network down'));

      const result = await service.refreshDownloadUrlForRetry();

      expect(result.refreshed).toBe(false);
    });

    test('reports refreshed=false when fetchAppUpdateInfo switches to a different target version or bundle sha256', async () => {
      resetAtom({
        latestVersion: '2.0.0',
        jsBundleVersion: '10',
        downloadUrl: 'https://dl.onekey.so/app-2.0.0?token=stale',
        jsBundle: {
          downloadUrl: 'https://dl.onekey.so/bundle-10.zip?token=stale',
          sha256: 'sha-10',
        },
      });
      jest.spyOn(service, 'fetchAppUpdateInfo').mockImplementation(async () => {
        atomValue = {
          ...atomValue,
          latestVersion: '3.0.0',
          downloadUrl: 'https://dl.onekey.so/app-3.0.0?token=fresh',
          jsBundle: {
            downloadUrl: 'https://dl.onekey.so/bundle-11.zip?token=fresh',
            sha256: 'sha-11',
          },
        };
        return atomValue;
      });

      const result = await service.refreshDownloadUrlForRetry();

      expect(result).toEqual({
        refreshed: false,
        superseded: true,
        downloadUrl: undefined,
        jsBundleDownloadUrl: undefined,
      });
    });
  });

  // =========================================================================
  // fetchAppUpdateInfo integration
  // =========================================================================
  describe('fetchAppUpdateInfo', () => {
    function mockLatestInfo(info: any) {
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue(info);
    }

    test.each([0, 1])(
      'an idle extension records a successful sync and waits a day (count=%s)',
      async (jsBundleCount) => {
        const previous = platformEnv.isExtension;
        Object.assign(platformEnv, { isExtension: true });
        try {
          resetAtom({
            latestVersion: '0.0.0',
            updateAt: 0,
            status: EAppUpdateStatus.done,
          });
          mockLatestInfo({
            version: '1.0.0',
            jsBundleCount,
            summary: 'current release',
            updateStrategy: EUpdateStrategy.manual,
          });
          const now = Date.now();
          await service.fetchAppUpdateInfo(true);
          expect(atomValue).toMatchObject({
            latestVersion: '1.0.0',
            summary: 'current release',
            status: EAppUpdateStatus.done,
            updateAt: now,
          });
          jest.setSystemTime(now + 90 * 60_000);
          await expect(service.isNeedSyncAppUpdateInfo()).resolves.toBe(false);
          jest.setSystemTime(now + 25 * 3_600_000);
          await expect(service.isNeedSyncAppUpdateInfo()).resolves.toBe(true);
        } finally {
          Object.assign(platformEnv, { isExtension: previous });
        }
      },
    );

    test('fetch traces fallback reads without exposing the underlying errors', async () => {
      const { devSettingsPersistAtom } = jest.requireMock<{
        devSettingsPersistAtom: { get: jest.Mock };
      }>('../states/jotai/atoms/devSettings');
      const { BundleUpdate } = jest.requireMock<{
        BundleUpdate: { getJsBundlePath: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      devSettingsPersistAtom.get.mockRejectedValueOnce(
        new Error('private setting'),
      );
      BundleUpdate.getJsBundlePath.mockRejectedValueOnce(
        new Error('private path'),
      );
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleCount: 0,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(pendingInstallTaskValue).toBeUndefined();
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      const { traceId, requestSeq } =
        mockUpdateLogger.appUpdateFetchStart.mock.calls[0][0];
      for (const reason of [
        'dev_override_check_failed',
        'builtin_probe_failed',
      ]) {
        expect(mockUpdateLogger.appUpdateFetchResult).toHaveBeenCalledWith(
          { traceId, requestSeq, reason, errorCode: EUpdateErrorCode.unknown },
          'warn',
        );
      }
    });

    test('does NOT trigger jsBundleRollbackToBuiltin when jsBundleCount is undefined and custom bundle is active', async () => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom/bundle.js');
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: undefined,
        jsBundleCount: undefined,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(pendingInstallTaskValue).toBeUndefined();
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test('a concurrent install supersedes the builtin rollback request', async () => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom/bundle.js');
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleCount: 0,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const newer = {
        revision: 33,
        status: EPendingInstallTaskStatus.running,
        targetBundleVersion: '9',
      };
      BundleUpdate.getNativeBuildNumber.mockImplementationOnce(async () => {
        resetPendingTask(newer);
        return '2';
      });
      await service.fetchAppUpdateInfo(true);
      expect(pendingInstallTaskValue).toEqual(newer);
      expect(atomValue.jsBundleVersion).toBe('5');
    });

    test('triggers jsBundleRollbackToBuiltin when jsBundleCount is 0 and custom bundle is active, resetting stale atom status', async () => {
      const {
        BundleUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom/bundle.js');
      resetAtom({
        status: EAppUpdateStatus.ready,
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-5.zip',
          sha256: 'a'.repeat(64),
          fileSize: 1024,
        },
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
        },
        isRollbackTarget: true,
        errorText: 'stale-error' as any,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: undefined,
        jsBundleCount: 0,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(pendingInstallTaskValue).toMatchObject({
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetBundleVersion: '0',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.jsBundleVersion).toBeUndefined();
      expect(atomValue.jsBundle).toBeUndefined();
      expect(atomValue.downloadedEvent).toBeUndefined();
      expect(atomValue.isRollbackTarget).toBe(false);
      expect(atomValue.errorText).toBeUndefined();
    });

    test.each([true, false])(
      'builtin receipt after interrupted BG commit, matching=%s',
      async (matching) => {
        const {
          BundleUpdate,
        } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
        BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom/bundle.js');
        resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
        mockLatestInfo({
          version: '1.0.0',
          jsBundleVersion: undefined,
          jsBundleCount: 0,
          updateStrategy: EUpdateStrategy.manual,
        });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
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
          await service.fetchAppUpdateInfo(true);
        } finally {
          fault.mockRestore();
        }
        expect(lost).toBe(true);
        expect(pendingInstallTaskValue).toMatchObject({ status: 'pending' });
        if (!matching)
          pendingInstallTaskValue = {
            ...pendingInstallTaskValue,
            revision: pendingInstallTaskValue.revision + 1,
          };
        const saved = pendingInstallTaskValue;
        expect(await recoverUpdateQueue()).toBe(
          matching ? Event.Stored : Event.Rejected,
        );
        expect(pendingInstallTaskValue).toBe(saved);
        expect(await recoverUpdateQueue()).toBeUndefined();
      },
    );

    test('sets notify status when new version is available', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        summary: 'New features',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.summary).toBe('New features');
    });

    test('does not override status or corrupt target metadata when already downloading a non-force update', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Status and in-flight target metadata stay intact during active download
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.latestVersion).toBe('2.0.0');
    });

    test('does not overwrite an in-flight package for a different forced target', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-3.0.0.dmg',
        updateStrategy: EUpdateStrategy.force,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.downloadUrl).toBe('https://cdn.onekey.so/app-2.0.0.dmg');
    });

    test('keeps the force lock of an in-flight package when a different target is not forced', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
        updateStrategy: EUpdateStrategy.force,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-3.0.0.dmg',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
    });

    test('preempts ready state to notify and clears downloadedEvent when server returns a different target', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '2',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '2',
        },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.jsBundleVersion).toBeUndefined();
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('does not overwrite active update or persisted target with staleRemote / no-update response', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
        },
        updateStrategy: EUpdateStrategy.seamless,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '0.9.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
      expect(atomValue.latestVersion).toBe('1.0.0');
      expect(atomValue.jsBundleVersion).toBe('5');
      expect(atomValue.downloadedEvent).toEqual({
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
    });

    test('does not reset when no version info from server', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        updateAt: 0,
      });
      mockLatestInfo({
        // No version, no jsBundleVersion
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const resetSpy = jest.spyOn(service, 'reset');

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(resetSpy).not.toHaveBeenCalled();
    });

    test('sets jsBundleVersion when jsBundle update available', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          sha256: 'abc',
          signature: 'sig',
          fileSize: 1024,
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.jsBundleVersion).toBe('5');
      expect(atomValue.jsBundle?.downloadUrl).toBe(
        'https://cdn.onekey.so/bundle.zip',
      );
    });

    test('returns cached atom when sync not needed', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
        updateAt: Date.now(),
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(false);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      const result = await service.fetchAppUpdateInfo();

      expect(result.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(result.latestVersion).toBe('2.0.0');
    });

    test('keeps failed status when server version is same as attempted', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
        errorText: ETranslations.update_network_exception_check_connection,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Same version — user should retry, not re-notify
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
      expect(atomValue.latestVersion).toBe('2.0.0');
    });

    test('resets failed status to notify when server has newer version', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASCFailed,
        latestVersion: '2.0.0',
        errorText:
          ETranslations.update_signature_verification_failed_alert_text,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Newer version available — reset to notify
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.errorText).toBeUndefined();
    });

    test('clears downloadedEvent when resetting verify failure to notify (verifyASCFailed)', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASCFailed,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('clears downloadedEvent when resetting verify failure to notify (verifyPackageFailed)', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackageFailed,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('preserves downloadedEvent when resetting download failure to notify', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.downloadedEvent?.latestVersion).toBe('2.0.0');
    });

    test('resets failed (install failure) status to notify when server has newer version', async () => {
      resetAtom({
        status: EAppUpdateStatus.failed,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.errorText).toBeUndefined();
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('resets updateIncomplete status to notify when server has newer version', async () => {
      resetAtom({
        status: EAppUpdateStatus.updateIncomplete,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.errorText).toBeUndefined();
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('failed status with same version does NOT reset', async () => {
      resetAtom({
        status: EAppUpdateStatus.failed,
        latestVersion: '2.0.0',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.failed);
    });

    test('stores force updateStrategy from server response', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.force,
        summary: 'Critical security fix',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
      expect(atomValue.summary).toBe('Critical security fix');
    });

    test('sets previousAppVersion when transitioning to notify from done', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.previousAppVersion).toBe('1.0.0'); // from platformEnv mock
    });

    test('does not set previousAppVersion when already updating', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        previousAppVersion: '0.9.0',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // previousAppVersion preserved from prior state
      expect(atomValue.previousAppVersion).toBe('0.9.0');
    });

    // -----------------------------------------------------------------------
    // Package vs jsBundle update path differentiation
    // -----------------------------------------------------------------------
    test('package-only update: sets notify with new version, no jsBundle fields', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        summary: 'App shell update',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.jsBundleVersion).toBeUndefined();
      expect(atomValue.jsBundle).toBeUndefined();
    });

    test('jsBundle-only update: same app version, higher bundleVersion', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0', // same as installed (platformEnv.version)
        jsBundleVersion: '5', // higher than installed bundleVersion '1'
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.silent,
        summary: 'Hot fix via jsBundle',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('1.0.0');
      expect(atomValue.jsBundleVersion).toBe('5');
      expect(atomValue.jsBundle?.downloadUrl).toBe(
        'https://cdn.onekey.so/bundle-v5.zip',
      );
      expect(atomValue.updateStrategy).toBe(EUpdateStrategy.silent);
    });

    // -----------------------------------------------------------------------
    // Mid-session auto-download for silent/seamless strategies (OK-55397).
    // Without this, an update discovered while the app is already running
    // only flips status to `notify`; the silent download never starts until
    // the next cold start re-runs the once-per-launch first-launch dispatch.
    // The download is scheduled via setTimeout(0), so tests flush fake timers
    // before asserting.
    // -----------------------------------------------------------------------
    test('auto-starts download for a silent jsBundle upgrade discovered mid-session', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0', // same app version
        jsBundleVersion: '5', // higher than installed bundleVersion '1'
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.silent,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      // The background cannot pull bytes; mid-session auto-download is driven
      // by emitting StartAutoDownloadUpdate so the mounted foreground hook
      // (useDownloadPackage) advances the status. Status stays at `notify`
      // until the foreground picks it up.
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);

      // Flush the deferred auto-download.
      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'jsBundleUpgrade', intent: expect.any(String) },
      );
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });

    test('drops deferred auto-download when the same version changes its artifact', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.silent,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      atomValue = {
        ...atomValue,
        jsBundle: { ...atomValue.jsBundle!, sha256: 'def' },
      };
      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).not.toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        expect.anything(),
      );
    });

    test('auto-starts download for a seamless appShell upgrade discovered mid-session', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0', // newer app version than installed '1.0.0'
        downloadUrl: 'https://cdn.onekey.so/app-v2.zip',
        updateStrategy: EUpdateStrategy.seamless,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);

      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'appShellUpdate', intent: expect.any(String) },
      );
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });

    test('does NOT auto-start download for a manual upgrade (waits for user)', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).not.toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        expect.anything(),
      );
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });

    test('does NOT auto-start download when the target is frozen/ignored', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.silent,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      // Both the pre-notify freeze gate and the auto-download gate consult
      // this; returning true keeps the upgrade out of `notify` entirely.
      jest.spyOn(service, 'shouldSkipTargetByControl').mockResolvedValue(true);
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).not.toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        expect.anything(),
      );
      expect(atomValue.status).not.toBe(EAppUpdateStatus.downloadPackage);
    });

    test('auto-starts download for a jsBundle rollback regardless of strategy', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0', // same app version
        jsBundleVersion: '0', // lower than installed bundleVersion '1' → rollback
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v0.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.manual, // rollback ignores strategy
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      await service.fetchAppUpdateInfo(true);
      await jest.advanceTimersByTimeAsync(0);

      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        { decision: 'jsBundleRollback', intent: expect.any(String) },
      );
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });

    test('jsBundle update clears stale storeUrl and downloadUrl from previous config', async () => {
      resetAtom({
        status: EAppUpdateStatus.done,
        updateAt: 0,
        latestVersion: '9005.19.0',
        storeUrl: 'https://apps.apple.com/app/id1609559473',
        downloadUrl: 'https://old.onekey.so/app.ipa',
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'abc',
          fileSize: 2048,
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.storeUrl).toBeUndefined();
      expect(atomValue.downloadUrl).toBeUndefined();
      expect(atomValue.jsBundle?.downloadUrl).toBe(
        'https://cdn.onekey.so/bundle-v5.zip',
      );
    });

    test('simultaneous version + jsBundle update: appShellUpdate strips jsBundle fields to prevent target pollution', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '2.0.0',
        jsBundleVersion: '3',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v3.zip',
          sha256: 'def',
          fileSize: 4096,
        },
        updateStrategy: EUpdateStrategy.force,
        summary: 'Major update with bundle',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.jsBundleVersion).toBeUndefined();
      expect(atomValue.jsBundle).toBeUndefined();
      expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
    });

    test('jsBundle same version as installed: no update', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      mockLatestInfo({
        version: '1.0.0', // same as installed
        jsBundleVersion: '1', // same as installed bundleVersion
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // gtVersion returns false → shouldUpdate=false → status stays done
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test('skips fetch when pending install task has not executed yet and server returns same non-urgent target (status=pending)', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });
      const mockLatest = jest
        .spyOn(service, 'getAppLatestInfo')
        .mockResolvedValue({
          version: '1.0.0',
          jsBundleVersion: '101',
          updateStrategy: EUpdateStrategy.seamless,
        } as any);

      await service.fetchAppUpdateInfo(true);

      expect(mockLatest).toHaveBeenCalled();
      // Atom should remain unchanged because pending task matches the non-urgent target
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test.each(['sha256', 'sha512'] as const)(
      'changing only %s retires a queued shell at the same version',
      async (key) => {
        const downloadUrl = 'https://cdn.onekey.so/installer';
        resetAtom({
          status: EAppUpdateStatus.ready,
          latestVersion: '2.0.0',
          downloadUrl,
          [key]: 'old',
          updateAt: 0,
          updateStrategy: EUpdateStrategy.silent,
          downloadedEvent: {
            latestVersion: '2.0.0',
            downloadUrl,
            [key]: 'old',
          },
        });
        resetPendingTask({
          taskId: 'shell',
          revision: 1,
          action: EPendingInstallTaskAction.installApp,
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: '2.0.0',
          targetBundleVersion: '1',
          scheduledEnvAppVersion: '1.0.0',
          scheduledEnvBundleVersion: '1',
          createdAt: Date.now(),
          expiresAt: Date.now() + 86_400_000,
          retryCount: 0,
          status: EPendingInstallTaskStatus.pending,
          payload: {
            latestVersion: '2.0.0',
            updateStrategy: EUpdateStrategy.silent,
            channel: 'direct',
            downloadUrl,
            [key]: 'old',
          },
        });
        jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
          version: '2.0.0',
          downloadUrl,
          [key]: 'new',
          updateStrategy: EUpdateStrategy.silent,
        } as any);
        await service.fetchAppUpdateInfo(true);
        expect(pendingInstallTaskValue).toBeFalsy();
        expect(atomValue.status).toBe(EAppUpdateStatus.notify);
        expect(atomValue.downloadedEvent).toBeUndefined();
        expect(atomValue[key]).toBe('new');
      },
    );
    test.each(['new', 'old'])(
      'replacement signature with digest %s retires a queued bundle even at the same version',
      async (digest) => {
        resetAtom({
          status: EAppUpdateStatus.ready,
          latestVersion: '1.0.0',
          jsBundleVersion: '101',
          jsBundle: { sha256: 'old', signature: 'sig' },
          updateAt: 0,
        });
        resetPendingTask({
          taskId: 'task-v101',
          revision: 1,
          action: EPendingInstallTaskAction.switchBundle,
          type: EPendingInstallTaskType.jsBundleSwitch,
          targetAppVersion: '1.0.0',
          targetBundleVersion: '101',
          scheduledEnvAppVersion: '1.0.0',
          scheduledEnvBundleVersion: '1',
          createdAt: Date.now(),
          expiresAt: Date.now() + 86_400_000,
          retryCount: 0,
          status: EPendingInstallTaskStatus.pending,
          payload: {
            appVersion: '1.0.0',
            bundleVersion: '101',
            signature: 'sig',
            sha256: 'old',
          },
        });
        const mockLatest = jest
          .spyOn(service, 'getAppLatestInfo')
          .mockResolvedValue({
            version: '1.0.0',
            jsBundleVersion: '101',
            jsBundle: { sha256: digest, signature: 'new' },
            updateStrategy: EUpdateStrategy.seamless,
          } as any);

        await service.fetchAppUpdateInfo(true);

        expect(mockLatest).toHaveBeenCalled();
        expect(pendingInstallTaskValue?.payload.sha256).not.toBe('old');
        expect(atomValue.jsBundle?.sha256).toBe(digest);
        expect(atomValue.jsBundle?.signature).toBe('new');
      },
    );

    describe('desktop release withdrawal', () => {
      const { AppUpdate, BundleUpdate } = jest.requireMock<{
        AppUpdate: { prepareQuitInstall: jest.Mock };
        BundleUpdate: { getJsBundlePath: jest.Mock };
      }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const receipt = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0.zip',
        sha256: 'b'.repeat(64),
      };
      const target = {
        latestVersion: receipt.latestVersion,
        downloadUrl: receipt.downloadUrl,
      };
      const previous = platformEnv.isDesktop;
      beforeEach(() => {
        Object.assign(platformEnv, { isDesktop: true });
        resetAtom({
          ...receipt,
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.silent,
          readyAt: Date.now(),
          downloadedEvent: receipt,
        });
        resetPendingTask({
          taskId: 'shell',
          revision: 1,
          action: EPendingInstallTaskAction.installApp,
          type: EPendingInstallTaskType.appInstall,
          targetAppVersion: receipt.latestVersion,
          targetBundleVersion: '1',
          scheduledEnvAppVersion: '1.0.0',
          scheduledEnvBundleVersion: '1',
          createdAt: Date.now(),
          expiresAt: Date.now() + 86_400_000,
          retryCount: 0,
          status: EPendingInstallTaskStatus.pending,
          payload: {
            ...receipt,
            updateStrategy: EUpdateStrategy.silent,
            channel: 'direct',
          },
        });
      });
      afterEach(() => {
        Object.assign(platformEnv, { isDesktop: previous });
      });

      test.each([
        EUpdateStrategy.silent,
        EUpdateStrategy.manual,
        EUpdateStrategy.force,
      ])(
        'switching the same version to a store replaces the direct channel (%s)',
        async (updateStrategy) => {
          const storeUrl = 'https://apps.microsoft.com/detail/example';
          mockLatestInfo({
            version: receipt.latestVersion,
            storeUrl,
            updateStrategy,
          });
          await service.fetchAppUpdateInfo(true);
          expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
            undefined,
            target,
          );
          expect(pendingInstallTaskValue).toBeUndefined();
          expect(atomValue).toMatchObject({
            storeUrl,
            updateStrategy,
            status: EAppUpdateStatus.notify,
          });
          expect(atomValue.downloadUrl).toBeUndefined();
          expect(atomValue.downloadedEvent).toBeUndefined();
        },
      );

      test('a failed quit revocation stays fenced until the next sync confirms it', async () => {
        mockLatestInfo({
          ...receipt,
          version: receipt.latestVersion,
          updateStrategy: EUpdateStrategy.manual,
        });
        AppUpdate.prepareQuitInstall.mockRejectedValueOnce(
          new Error('ipc failed'),
        );
        await expect(service.fetchAppUpdateInfo(true)).rejects.toThrow();
        expect(pendingInstallTaskValue).toMatchObject({
          quitRevocation: 'manual',
          status: EPendingInstallTaskStatus.pending,
        });
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        expect(await service.claimUiInstall()).toBeUndefined();
        await service.fetchAppUpdateInfo(true);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledTimes(2);
        expect(AppUpdate.prepareQuitInstall).toHaveBeenLastCalledWith(
          undefined,
          target,
        );
        expect(pendingInstallTaskValue).toBeUndefined();
        expect(atomValue).toMatchObject({
          updateStrategy: EUpdateStrategy.manual,
          status: EAppUpdateStatus.notify,
        });
      });

      test('builtin rollback cannot replace a shell while revocation is unconfirmed', async () => {
        const previousTask = pendingInstallTaskValue;
        BundleUpdate.getJsBundlePath.mockResolvedValueOnce('/custom');
        mockLatestInfo({
          version: '1.0.0',
          jsBundleCount: 0,
          updateStrategy: EUpdateStrategy.manual,
        });
        AppUpdate.prepareQuitInstall.mockRejectedValueOnce(new Error('busy'));
        await expect(service.fetchAppUpdateInfo(true)).rejects.toThrow();
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
          undefined,
          target,
        );
        expect(pendingInstallTaskValue).toMatchObject({
          taskId: previousTask.taskId,
          revision: previousTask.revision,
        });
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
      });

      test.each([0, 1, undefined])(
        'a force exemption is independent of the OTA count with a queued shell (%s)',
        async (jsBundleCount) => {
          mockLatestInfo({
            ...receipt,
            version: receipt.latestVersion,
            updateStrategy: EUpdateStrategy.force,
          });
          expect((await service.fetchAppUpdateInfo(true)).updateStrategy).toBe(
            EUpdateStrategy.force,
          );
          mockLatestInfo({
            version: '1.0.0',
            jsBundleCount,
            updateStrategy: EUpdateStrategy.manual,
          });
          const response = await service.fetchAppUpdateInfo(true);
          expect(response.updateStrategy).toBe(EUpdateStrategy.manual);
          expect(atomValue.updateStrategy).toBe(EUpdateStrategy.manual);
          expect(pendingInstallTaskValue?.taskId).toBe('shell');
          expect(AppUpdate.prepareQuitInstall).not.toHaveBeenCalled();
        },
      );

      test('empty OTA metadata alone does not cancel an unrelated prepared shell', async () => {
        BundleUpdate.getJsBundlePath.mockResolvedValueOnce('');
        mockLatestInfo({
          version: '1.0.0',
          jsBundleCount: 0,
          updateStrategy: EUpdateStrategy.manual,
        });
        await service.fetchAppUpdateInfo(true);
        expect(pendingInstallTaskValue?.taskId).toBe('shell');
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        expect(AppUpdate.prepareQuitInstall).not.toHaveBeenCalled();
      });
    });

    test.each([
      ['shell', EUpdateStrategy.manual, EUpdateStrategy.manual],
      ['OTA', EUpdateStrategy.manual, EUpdateStrategy.manual],
      ['rollback', EUpdateStrategy.manual, EUpdateStrategy.manual],
      ['OTA', EUpdateStrategy.silent, EUpdateStrategy.silent],
      ['OTA', undefined, EUpdateStrategy.force],
      ['shell', EUpdateStrategy.force, EUpdateStrategy.force],
    ] as const)(
      'empty OTA refresh reconciles the open force page for %s with strategy %s',
      async (target, updateStrategy, expected) => {
        const { BundleUpdate } = jest.requireMock<{
          BundleUpdate: { getJsBundlePath: jest.Mock };
        }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
        BundleUpdate.getJsBundlePath.mockResolvedValueOnce(
          target === 'rollback' ? '/custom/bundle.js' : '',
        );
        const shell = target === 'shell';
        resetAtom({
          latestVersion: shell ? '2.0.0' : '1.0.0',
          jsBundleVersion: shell ? undefined : '5',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.force,
          updateAt: 0,
        });
        mockLatestInfo({
          version: '1.0.0',
          jsBundleCount: 0,
          updateStrategy,
        });

        const response = await service.fetchAppUpdateInfo(true);

        expect(response.updateStrategy).toBe(expected);
        expect(atomValue.updateStrategy).toBe(expected);
        expect(atomValue.status).toBe(
          shell ? EAppUpdateStatus.notify : EAppUpdateStatus.done,
        );
        expect(pendingInstallTaskValue?.targetBundleVersion).toBe(
          target === 'rollback' ? '0' : undefined,
        );
      },
    );

    test.each([
      [0, false],
      [0, true],
      [1, false],
      [undefined, false],
    ] as const)(
      'only an explicit empty set stops an active OTA (count=%s, native lookup fails=%s)',
      async (jsBundleCount, unavailable) => {
        const { BundleUpdate } = jest.requireMock<{
          BundleUpdate: {
            getJsBundlePath: jest.Mock;
            getNativeBuildNumber: jest.Mock;
          };
        }>('@onekeyhq/shared/src/modules3rdParty/auto-update');
        if (jsBundleCount === 0) {
          BundleUpdate.getJsBundlePath.mockResolvedValueOnce(
            unavailable ? '/custom' : '',
          );
          if (unavailable) {
            BundleUpdate.getNativeBuildNumber.mockRejectedValueOnce(
              new Error('native identity unavailable'),
            );
          }
        }
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '5',
          status: EAppUpdateStatus.downloadPackage,
          currentUpdateAttemptId: 'active',
        });
        mockLatestInfo({
          version: '1.0.0',
          jsBundleCount,
          updateStrategy: EUpdateStrategy.manual,
        });
        const onCancel = jest.fn();
        appEventBus.on(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
        try {
          await service.fetchAppUpdateInfo(true);
          expect(atomValue.status).toBe(
            jsBundleCount === 0
              ? EAppUpdateStatus.done
              : EAppUpdateStatus.downloadPackage,
          );
          expect(atomValue.currentUpdateAttemptId).toBe(
            jsBundleCount === 0 ? undefined : 'active',
          );
          expect(onCancel).toHaveBeenCalledTimes(jsBundleCount === 0 ? 1 : 0);
        } finally {
          appEventBus.off(EAppEventBusNames.CancelAppUpdateTransfer, onCancel);
        }
      },
    );

    test('switching a queued silent bundle to manual retires the unattended install', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '101',
        updateStrategy: EUpdateStrategy.silent,
        readyAt: Date.now(),
      });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });

      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '101',
        updateStrategy: EUpdateStrategy.manual,
      });
      await service.fetchAppUpdateInfo(true);
      expect(pendingInstallTaskValue).toBeUndefined();
      expect(atomValue).toMatchObject({
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.manual,
        readyAt: undefined,
      });
    });

    test('a release response cannot withdraw the task which replaced its snapshot', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });

      const successor = {
        ...pendingInstallTaskValue,
        revision: 2,
        targetBundleVersion: '102',
        taskId: 'task-v102',
      };
      jest
        .spyOn(service, 'getAppLatestInfo')
        .mockImplementationOnce(async () => {
          resetPendingTask(successor);
          resetAtom({
            status: EAppUpdateStatus.ready,
            latestVersion: '1.0.0',
            jsBundleVersion: '102',
            updateStrategy: EUpdateStrategy.manual,
          });
          return {
            version: '2.0.0',
            downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
            updateStrategy: EUpdateStrategy.force,
          };
        });
      await service.fetchAppUpdateInfo(true);
      expect(pendingInstallTaskValue).toEqual(successor);
      expect(atomValue).toMatchObject({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '102',
        updateStrategy: EUpdateStrategy.manual,
      });
    });

    test('refresh inspects an applied handoff and continues only after confirmation', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });

      pendingInstallTaskValue.status =
        EPendingInstallTaskStatus.appliedWaitingVerify;
      const inspect = jest
        .spyOn(
          service.backgroundApi.servicePendingInstallTask,
          'inspectActivation',
        )
        .mockImplementationOnce(async () => undefined)
        .mockImplementationOnce(async () => {
          resetPendingTask();
        });
      const read = jest
        .spyOn(service, 'getAppLatestInfo')
        .mockResolvedValue(undefined);
      await service.fetchAppUpdateInfo(true);
      expect(read).not.toHaveBeenCalled();
      await service.fetchAppUpdateInfo(true);
      expect(inspect).toHaveBeenCalledTimes(2);
      expect(read).toHaveBeenCalledTimes(1);
    });

    test('promotes an already verified bundle to force without downloading again', async () => {
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/bundle.zip',
        sha256: 'a'.repeat(64),
        signature: 'sig',
        fileSize: 2048,
      };
      const receipt = {
        ...jsBundle,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      };
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        jsBundle,
        updateStrategy: EUpdateStrategy.silent,
        readyAt: Date.now(),
        downloadedEvent: receipt,
      });
      resetPendingTask({
        taskId: 'jsbundle:1.0.0:5',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '5',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: { appVersion: '1.0.0', bundleVersion: '5', ...jsBundle },
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle,
        updateStrategy: EUpdateStrategy.force,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      const emit = jest.spyOn(appEventBus, 'emit');
      await service.fetchAppUpdateInfo();
      await jest.advanceTimersByTimeAsync(0);
      expect(atomValue).toMatchObject({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.force,
        downloadedEvent: receipt,
      });
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        {
          decision: 'jsBundleUpgrade',
          intent: updateIntent(atomValue),
          promptForce: true,
        },
      );
      expect(pendingInstallTaskValue).toBeUndefined();

      emit.mockClear();
      await service.fetchAppUpdateInfo();
      await jest.advanceTimersByTimeAsync(0);
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        expect.anything(),
      );
    });

    test('preempts pending install task when server returns a newer target or force update', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status: EPendingInstallTaskStatus.pending,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });
      mockLatestInfo({
        version: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
        updateStrategy: EUpdateStrategy.force,
      });

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe('2.0.0');
      expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
    });

    test.each([
      EPendingInstallTaskStatus.running,
      EPendingInstallTaskStatus.appliedWaitingVerify,
    ])('protects a handoff from refresh while %s', async (status) => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 0,
        status,
        runningStartedAt: Date.now(),
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });
      const mockLatest = jest.spyOn(service, 'getAppLatestInfo');

      await service.fetchAppUpdateInfo(true);

      expect(mockLatest).not.toHaveBeenCalled();
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test('does NOT skip fetch when pending task status is failed', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask({
        taskId: 'task-v101',
        revision: 1,
        action: EPendingInstallTaskAction.switchBundle,
        type: EPendingInstallTaskType.jsBundleSwitch,
        targetAppVersion: '1.0.0',
        targetBundleVersion: '101',
        scheduledEnvAppVersion: '1.0.0',
        scheduledEnvBundleVersion: '1',
        createdAt: Date.now(),
        expiresAt: Date.now() + 86_400_000,
        retryCount: 3,
        status: EPendingInstallTaskStatus.failed,
        payload: {
          appVersion: '1.0.0',
          bundleVersion: '101',
          signature: 'sig',
        },
      });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Failed task should NOT block fetch — allow recovery with newer version
      expect(atomValue.latestVersion).toBe('2.0.0');
    });

    test('does NOT skip fetch when no pending task exists', async () => {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: 0 });
      resetPendingTask(undefined);
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.latestVersion).toBe('2.0.0');
    });

    test('blockedByControl=true prevents transition to notify', async () => {
      resetAtom({
        status: EAppUpdateStatus.done,
        updateAt: 0,
        freezeUntil: Date.now() + 60_000,
        ignoredTargets: {
          '2.0.0:0': {
            reason: 'RETRY_EXHAUSTED',
            createdAt: Date.now() - 1000,
            expiresAt: Date.now() + 60_000,
          },
        },
      });
      mockLatestInfo({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.seamless,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Frozen/ignored target blocks shouldUpdate → status stays done
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });
  });

  // =========================================================================
  // getAppLatestInfo caching
  // =========================================================================
  describe('getAppLatestInfo caching', () => {
    test('uses cache when not expired and not forceUpdate', async () => {
      const mockData = {
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      };
      const fetchConfigSpy = jest
        .spyOn(service, 'fetchConfig')
        .mockResolvedValue(mockData);

      // First call with force to populate cache
      const result1 = await service.getAppLatestInfo(true);
      expect(fetchConfigSpy).toHaveBeenCalledTimes(1);
      expect(result1).toEqual(mockData);

      // Second call without force — should use cachedUpdateInfo
      // since updateAt was just set (within 5 min window)
      const result2 = await service.getAppLatestInfo(false);

      // Returns cached data
      expect(result2).toEqual(mockData);
    });

    test('bypasses cache when forceUpdate is true', async () => {
      const fetchConfigSpy = jest
        .spyOn(service, 'fetchConfig')
        .mockResolvedValue({
          version: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });

      await service.getAppLatestInfo(true);
      await service.getAppLatestInfo(true);

      expect(fetchConfigSpy).toHaveBeenCalledTimes(2);
    });
  });

  // =========================================================================
  // TDD: Version discovery improvements
  // These tests describe DESIRED behavior and will FAIL until implemented.
  // =========================================================================

  // -------------------------------------------------------------------------
  // P1: Remove sync blocking during downloadPackage / ready
  // Rationale: metadata should always stay fresh; the second layer
  // (isUpdating guard in fetchAppUpdateInfo) already prevents status change.
  // -------------------------------------------------------------------------
  describe('P1: allow sync during active update states', () => {
    async function consumeFirstLaunch(svc: any) {
      resetAtom({ status: EAppUpdateStatus.done, updateAt: Date.now() });
      await svc.isNeedSyncAppUpdateInfo();
    }

    test('isNeedSyncAppUpdateInfo returns true during downloadPackage when time window exceeded', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        updateAt: twoHoursAgo,
      });

      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(true);
    });

    test('isNeedSyncAppUpdateInfo returns true during ready when time window exceeded', async () => {
      resetFirstLaunchForTest();
      const freshService = createService();
      await consumeFirstLaunch(freshService);

      const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
      resetAtom({
        status: EAppUpdateStatus.ready,
        updateAt: twoHoursAgo,
      });

      const result = await freshService.isNeedSyncAppUpdateInfo();

      expect(result).toBe(true);
    });

    test('force metadata does not replace an in-flight package target', async () => {
      function mockLatestInfo(info: any) {
        jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue(info);
      }

      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '998.0.0',
        updateAt: 0,
      });
      mockLatestInfo({
        version: '999.0.0',
        updateStrategy: EUpdateStrategy.force,
        summary: 'Critical security fix',
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.latestVersion).toBe('998.0.0');
    });
  });

  // -------------------------------------------------------------------------
  // P0: Failed state auto-recovery when a newer version is available
  // Rationale: no point retrying v2.0.0 download when v3.0.0 exists.
  // -------------------------------------------------------------------------
  describe('P0: failed state recovery to newer version', () => {
    const ATTEMPTED_VERSION = '998.0.0';
    const NEWER_VERSION = '999.0.0';

    function mockLatestInfo(info: any) {
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue(info);
    }

    const FAILED_STATUSES = [
      EAppUpdateStatus.downloadPackageFailed,
      EAppUpdateStatus.downloadASCFailed,
      EAppUpdateStatus.verifyASCFailed,
      EAppUpdateStatus.verifyPackageFailed,
      EAppUpdateStatus.failed,
      EAppUpdateStatus.updateIncomplete,
    ] as const;

    test.each(FAILED_STATUSES)(
      'resets %s to notify when server has newer app version',
      async (failedStatus) => {
        resetAtom({
          status: failedStatus,
          latestVersion: ATTEMPTED_VERSION,
          errorText: ETranslations.update_network_exception_check_connection,
          updateAt: 0,
        });
        mockLatestInfo({
          version: NEWER_VERSION,
          updateStrategy: EUpdateStrategy.manual,
        });
        jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
        jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

        await service.fetchAppUpdateInfo(true);

        expect(atomValue.status).toBe(EAppUpdateStatus.notify);
        expect(atomValue.latestVersion).toBe(NEWER_VERSION);
        expect(atomValue.errorText).toBeUndefined();
      },
    );

    // OCDS §5.11 end-to-end: a download that GAVE UP (service-instance attempt
    // budget exhausted → DownloadGaveUpError → downloadPackageFailed) must NOT
    // suppress a future update. When a newer version arrives, the failed status
    // recovers to notify (the user is re-prompted) AND the new target starts a
    // fresh budget. This pins the guarantee that the give-up reuses the
    // recoverable downloadPackageFailed status, not a special terminal state,
    // and that a stale per-target give-up never blocks a newer version's
    // download.
    test('a prior give-up does not suppress a NEWER version: failed→notify + fresh budget for the new target', async () => {
      const OLD_KEY = `${ATTEMPTED_VERSION}:appShell`;
      const NEW_KEY = `${NEWER_VERSION}:appShell`;

      // (a) Reproduce the give-up state for the OLD target:
      //     exhaust the per-target attempt budget (8 recorded attempts)…
      for (let i = 1; i <= 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await service.recordDownloadAttempt({ targetKey: OLD_KEY });
      }
      expect(
        (await service.getDownloadAttemptBudget({ targetKey: OLD_KEY }))
          .givenUp,
      ).toBe(true);
      //     …and the downloadPackageFailed status the give-up surfaces
      //     (useDownloadPackage calls downloadPackageFailed on DownloadGaveUpError).
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: ATTEMPTED_VERSION,
        errorText: ETranslations.update_network_exception_check_connection,
        updateAt: 0,
      });

      // (b) A newer version becomes available on the next check.
      mockLatestInfo({
        version: NEWER_VERSION,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // (c) The user IS re-notified — the prior give-up did not block it.
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.latestVersion).toBe(NEWER_VERSION);
      expect(atomValue.errorText).toBeUndefined();

      // (d) The newer target starts with a FRESH budget; the stale give-up for
      //     the old target never blocks the new version's download.
      const newBudget = await service.getDownloadAttemptBudget({
        targetKey: NEW_KEY,
      });
      expect(newBudget.givenUp).toBe(false);
      expect(newBudget.attemptCount).toBe(0);
    });

    test('resets failed status to notify when server has newer jsBundle version', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        errorText: ETranslations.update_network_exception_check_connection,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '6',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v6.zip',
          sha256: 'newsha',
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.jsBundleVersion).toBe('6');
      expect(atomValue.errorText).toBeUndefined();
    });

    test('keeps failed status when server app version is same (user should retry)', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: ATTEMPTED_VERSION,
        errorText: ETranslations.update_network_exception_check_connection,
        updateAt: 0,
      });
      mockLatestInfo({
        version: ATTEMPTED_VERSION,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Same version — keep failed, user can retry
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
      expect(atomValue.errorText).toBe(
        ETranslations.update_network_exception_check_connection,
      );
    });

    test('keeps failed status when server jsBundle version is same (user should retry)', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        errorText: ETranslations.update_network_exception_check_connection,
        updateAt: 0,
      });
      mockLatestInfo({
        version: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-v5.zip',
          sha256: 'same',
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Same jsBundle version — keep failed, user can retry
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });

    test('keeps in-progress status even when server has newer version', async () => {
      // downloadPackage (in-progress) should NOT be reset — download is active
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: ATTEMPTED_VERSION,
        updateAt: 0,
      });
      mockLatestInfo({
        version: NEWER_VERSION,
        updateStrategy: EUpdateStrategy.manual,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.fetchAppUpdateInfo(true);

      // Active download must NOT be interrupted
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });
  });

  // -------------------------------------------------------------------------
  // P0: Immediate update check after installation completes
  // Rationale: after jsBundle hot-reload install, discover v3.0.0 immediately
  // instead of waiting 1–1.5 hours for the next sync cycle.
  // -------------------------------------------------------------------------
  describe('P0: immediate check after installation', () => {
    test('reset schedules an immediate update check', async () => {
      const fetchSpy = jest
        .spyOn(service, 'fetchAppUpdateInfo')
        .mockResolvedValue(atomValue);

      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
      });

      await service.reset();

      // Should schedule a check within a short delay
      await jest.advanceTimersByTimeAsync(100);

      expect(fetchSpy).toHaveBeenCalled();
    });

    test('immediate check after reset discovers newer version', async () => {
      // Simulate: installed v2.0.0, server already has v3.0.0
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
      });

      // Mock fetchConfig to return v3.0.0
      const mockClient = {
        get: jest.fn(async () => ({
          data: {
            code: 0,
            data: {
              version: '3.0.0',
              updateStrategy: EUpdateStrategy.manual,
              summary: 'Even newer release',
            },
          },
        })),
      };
      jest.spyOn(service, 'getClient').mockResolvedValue(mockClient as any);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      await service.reset();
      jest.clearAllTimers();
      await service.fetchAppUpdateInfo(true);

      expect(mockClient.get).toHaveBeenCalled();
      expect(atomValue.latestVersion).toBe('3.0.0');
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });
  });

  // -------------------------------------------------------------------------
  // refreshUpdateStatus: reset failed states on app launch / foreground
  // -------------------------------------------------------------------------
  describe('refreshUpdateStatus: failed state recovery on launch', () => {
    beforeEach(() => {
      jest.spyOn(service, 'computeUpdateTargetKey').mockReturnValue(null);
    });

    const FUTURE_VERSION = '999.0.0';
    test.each([
      [EAppUpdateStatus.downloadPackageFailed, 'download'],
      [EAppUpdateStatus.downloadASCFailed, 'downloadASC'],
    ] as const)(
      'resets retryable %s to notify and discards stale signature receipts',
      async (status, step) => {
        resetAtom({
          status,
          latestVersion: FUTURE_VERSION,
          updateError: { code: EUpdateErrorCode.networkError, step },
          downloadedEvent: { latestVersion: '2.0.0' },
          updateStrategy: EUpdateStrategy.force,
          summary: 'Important update',
        });
        await service.refreshUpdateStatus();
        expect(atomValue.status).toBe(EAppUpdateStatus.notify);
        expect(atomValue.errorText).toBeUndefined();
        expect(atomValue.updateError).toBeUndefined();
        expect(atomValue.downloadedEvent).toEqual(
          step === 'download' ? { latestVersion: '2.0.0' } : undefined,
        );
        expect(atomValue.latestVersion).toBe(FUTURE_VERSION);
        expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
        expect(atomValue.summary).toBe('Important update');
      },
    );

    test.each([
      [EAppUpdateStatus.verifyASCFailed, 'verifyASC'],
      [EAppUpdateStatus.verifyPackageFailed, 'verifyPackage'],
      [EAppUpdateStatus.failed, 'install'],
      [EAppUpdateStatus.updateIncomplete, 'install'],
    ] as const)(
      'preserves permanent %s and the downloaded event',
      async (status, step) => {
        resetAtom({
          status,
          latestVersion: FUTURE_VERSION,
          updateError: { code: EUpdateErrorCode.integrityFailed, step },
          downloadedEvent: { latestVersion: '2.0.0' },
        });
        await service.refreshUpdateStatus();
        expect(atomValue.status).toBe(status);
        expect(atomValue.downloadedEvent).toEqual({ latestVersion: '2.0.0' });
      },
    );

    test('isFirstLaunchAfterUpdated takes priority over failed reset', async () => {
      // latestVersion=1.0.0 matches platformEnv.version → isFirstLaunchAfterUpdated=true
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '1.0.0',
        updateAt: 12_345,
      });

      await service.refreshUpdateStatus();

      // isFirstLaunchAfterUpdated resets to done, takes priority
      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test('does not reset in-progress or other non-failed statuses', async () => {
      const nonFailedStatuses = [
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.downloadASC,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.ready,
        EAppUpdateStatus.notify,
      ];

      for (const status of nonFailedStatuses) {
        resetAtom({ status, latestVersion: FUTURE_VERSION });
        await service.refreshUpdateStatus();
        expect(atomValue.status).toBe(status);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Failed state idle recovery: auto-reset to notify after 2 hours
  // -------------------------------------------------------------------------
  describe('failed state idle recovery timer (2 hours)', () => {
    test('downloadPackageFailed auto-recovers to notify after 2 hours', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });

      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.errorText).toBeUndefined();
    });

    test('verifyASC integrity failure stays blocked and preserves downloadedEvent', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.verifyASCFailed({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);

      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
      expect(atomValue.downloadedEvent).toBeDefined();
    });

    test('verifyPackage integrity failure stays blocked and preserves downloadedEvent', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.verifyPackageFailed({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      });

      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackageFailed);
      expect(atomValue.downloadedEvent).toBeDefined();
    });

    test('downloadASCFailed auto-recovers after 2 hours', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });

      await service.downloadASCFailed({
        code: EUpdateErrorCode.timeout,
        step: 'downloadASC',
      });
      await Promise.resolve();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASCFailed);

      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
      expect(atomValue.errorText).toBeUndefined();
    });

    test('does not auto-recover before 2 hours', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      // 1 hour 59 minutes — not yet
      await jest.advanceTimersByTimeAsync(119 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });

    test('manual retry (downloadPackage) cancels recovery timer', async () => {
      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

      resetAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });
      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      // User retries and succeeds — walk through full state chain
      await service.downloadPackage();
      await service.updateDownloadedEvent({
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      });
      await service.downloadASC();
      await service.verifyASC();
      await service.verifyPackage();
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);

      // Well past the 2-hour mark
      await jest.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);

      // Recovery timer was cancelled — status unchanged
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });

    test('reset cancels recovery timer', async () => {
      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      await service.reset();
      expect(atomValue.status).toBe(EAppUpdateStatus.done);

      await jest.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
    });

    test('second failure resets the 2-hour timer', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      // 1.5 hours — first timer not yet fired
      await jest.advanceTimersByTimeAsync(90 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

      // Retry and fail again — restarts the 2-hour timer
      await service.downloadPackage();
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      // 1.5 hours from second failure (3h from first)
      await jest.advanceTimersByTimeAsync(90 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

      // 30 more minutes — 2h from second failure
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });
  });

  // -------------------------------------------------------------------------
  // State transition guards: prevent illegal regressions
  // -------------------------------------------------------------------------
  describe('state transition guards', () => {
    // downloadPackage should only be callable from valid entry states
    // (notify, done, or failed states). NOT from later in-progress states.
    test('downloadPackage is rejected when status is verifyPackage', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.downloadPackage();

      // Should NOT regress — status and downloadedEvent preserved
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
      expect(atomValue.downloadedEvent?.latestVersion).toBe('2.0.0');
    });

    test('downloadPackage is rejected when status is ready', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
      expect(atomValue.downloadedEvent?.latestVersion).toBe('2.0.0');
    });

    test('downloadPackage is rejected when status is downloadASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('downloadPackage is rejected when status is verifyASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('downloadPackage is allowed from notify', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();

      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });

    test('downloadPackage is allowed from failed states', async () => {
      for (const failedStatus of [
        EAppUpdateStatus.downloadPackageFailed,
        EAppUpdateStatus.downloadASCFailed,
        EAppUpdateStatus.verifyASCFailed,
        EAppUpdateStatus.verifyPackageFailed,
      ]) {
        resetAtom({ status: failedStatus, latestVersion: '2.0.0' });

        await service.downloadPackage();

        expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      }
    });

    // 30-min download timeout must not fire during verification stages
    test('download timeout does not regress status from downloadASC', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);

      // 30 minutes pass — download timeout fires
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);

      // Should NOT regress to downloadPackageFailed
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('download timeout does not regress status from verifyASC', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();
      await service.downloadASC();
      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);

      // 30 minutes pass
      await jest.advanceTimersByTimeAsync(30 * 60 * 1000);

      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    // downloadPackageFailed should only apply when still in downloadPackage
    test('downloadPackageFailed is ignored when status has progressed past download', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

      await service.downloadPackage();
      await service.downloadASC();
      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);

      // Late/stale call to downloadPackageFailed
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });

      // Should be ignored — status preserved
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    // --- Forward-only guards for intermediate methods ---
    // Each method should only be callable from its predecessor state.

    test('downloadASC is rejected when status is notify', async () => {
      resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    });

    test('downloadASC is rejected from downloadPackageFailed (package itself failed)', async () => {
      // A failed package download must NOT short-cut to ASC — the package
      // bytes aren't on disk. Only downloadPackage() can recover from this.
      resetAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
      });
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });

    test('downloadASC allows retry from downloadASCFailed (foreground resume)', async () => {
      // Foreground-resume routes ASC-only failures back into downloadASC()
      // so the already-downloaded package bytes are reused. The previous
      // implementation rejected this transition and forced callers to
      // funnel through downloadPackage(), which wiped downloadedEvent and
      // re-downloaded the full package — wasted bandwidth, especially
      // under repeated foreground churn or a permanent ASC 403/404.
      resetAtom({
        status: EAppUpdateStatus.downloadASCFailed,
        latestVersion: '2.0.0',
      });
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('downloadASC is rejected from other failed states', async () => {
      for (const status of [
        EAppUpdateStatus.verifyASCFailed,
        EAppUpdateStatus.verifyPackageFailed,
        EAppUpdateStatus.failed,
        EAppUpdateStatus.updateIncomplete,
      ]) {
        resetAtom({ status, latestVersion: '2.0.0' });
        // eslint-disable-next-line no-await-in-loop
        await service.downloadASC();
        expect(atomValue.status).toBe(status);
      }
    });

    test('downloadASC is allowed from downloadPackage', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('downloadASC allows re-entry from downloadASC (resume after restart)', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });
      mockAtom.set.mockClear();
      await service.downloadASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
      // Must actually call set (not just silently return)
      expect(mockAtom.set).toHaveBeenCalled();
    });

    test('verifyASC is rejected when status is downloadPackage', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
    });

    test('verifyASC is allowed from downloadASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });
      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('verifyASC allows re-entry from verifyASC (resume after restart)', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });
      mockAtom.set.mockClear();
      await service.verifyASC();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
      expect(mockAtom.set).toHaveBeenCalled();
    });

    test('verifyPackage is rejected when status is downloadASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });
      await service.verifyPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
    });

    test('verifyPackage is allowed from verifyASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });
      await service.verifyPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
    });

    test('verifyPackage allows re-entry from verifyPackage (resume after restart)', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
      });
      mockAtom.set.mockClear();
      await service.verifyPackage();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
      expect(mockAtom.set).toHaveBeenCalled();
    });

    test('readyToInstall is rejected when status is verifyASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('readyToInstall is allowed from verifyPackage', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app.zip',
        },
      });
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });

    test('readyToInstall allows re-entry from ready (resume after restart)', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app.zip',
        },
      });
      mockAtom.set.mockClear();
      await service.readyToInstall();
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
      expect(mockAtom.set).toHaveBeenCalled();
    });

    // --- Failed method guards ---
    // Each *Failed method should only apply when status matches its predecessor.

    test('downloadASCFailed is ignored when status is not downloadASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });
      await service.downloadASCFailed({
        code: EUpdateErrorCode.timeout,
        step: 'downloadASC',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
    });

    test('verifyASCFailed is ignored when status is not verifyASC', async () => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
      });
      await service.verifyASCFailed({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
    });

    test('verifyPackageFailed is ignored when status is not verifyPackage', async () => {
      resetAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
      });
      await service.verifyPackageFailed({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.ready);
    });

    // --- Bypass paths: direct atom writes that skip the state chain ---
    // These methods operate on the atom directly and must NOT be blocked
    // by forward-only guards.

    test('App Store path: refreshUpdateStatus sets done from notify (first launch after update)', async () => {
      // Simulate: user was notified about v1.0.0, then installed via App Store.
      // On relaunch, platformEnv.version (1.0.0) >= latestVersion (1.0.0)
      // and status !== done → isFirstLaunchAfterUpdated returns true.
      resetAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
        updateAt: Date.now(),
      });

      await service.refreshUpdateStatus();

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('App Store path: refreshUpdateStatus sets done from downloadPackage (user switched to store mid-download)', async () => {
      // User started downloading via app, then decided to install via App Store.
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
        updateAt: Date.now(),
        downloadedEvent: { latestVersion: '2.0.0' },
      });

      await service.refreshUpdateStatus();

      expect(atomValue.status).toBe(EAppUpdateStatus.done);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test('reset can set done from any in-progress state', async () => {
      jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

      for (const inProgressStatus of [
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.downloadASC,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.ready,
      ]) {
        resetAtom({
          status: inProgressStatus,
          latestVersion: '2.0.0',
        });

        await service.reset();

        expect(atomValue.status).toBe(EAppUpdateStatus.done);
      }
    });

    test('resetToManualInstall can set manualInstall from any state', async () => {
      for (const status of [
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.ready,
      ]) {
        resetAtom({ status, latestVersion: '2.0.0' });

        await service.resetToManualInstall();

        expect(atomValue.status).toBe(EAppUpdateStatus.manualInstall);
      }
    });

    test('resetToInComplete can set updateIncomplete from any state', async () => {
      for (const status of [
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.ready,
      ]) {
        resetAtom({ status, latestVersion: '2.0.0' });

        await service.resetToInComplete();

        expect(atomValue.status).toBe(EAppUpdateStatus.updateIncomplete);
      }
    });
  });
});

// ---------------------------------------------------------------------------
// State guard rejection tests — verify each method rejects calls from
// unexpected states by returning early without changing the atom.
// ---------------------------------------------------------------------------
describe('ServiceAppUpdate state guard rejection', () => {
  let service: ReturnType<typeof createService>;
  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // downloadPackage only allowed from: notify, done, downloadPackage, and failed states
  test('downloadPackage from verifyASC → no change', async () => {
    atomValue.status = EAppUpdateStatus.verifyASC;
    await service.downloadPackage();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
  });

  test('downloadPackage from ready → no change', async () => {
    atomValue.status = EAppUpdateStatus.ready;
    await service.downloadPackage();
    expect(atomValue.status).toBe(EAppUpdateStatus.ready);
  });

  test('downloadPackage from verifyPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.verifyPackage;
    await service.downloadPackage();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
  });

  // downloadPackageFailed only from downloadPackage
  test('downloadPackageFailed from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('downloadPackageFailed from verifyASC → no change', async () => {
    atomValue.status = EAppUpdateStatus.verifyASC;
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
  });

  // verifyPackage only from verifyASC or verifyPackage
  test('verifyPackage from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.verifyPackage();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('verifyPackage from downloadPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.verifyPackage();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  // verifyASC only from downloadASC or verifyASC
  test('verifyASC from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.verifyASC();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('verifyASC from downloadPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.verifyASC();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  // downloadASC only from downloadPackage or downloadASC
  test('downloadASC from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.downloadASC();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('downloadASC from verifyASC → no change', async () => {
    atomValue.status = EAppUpdateStatus.verifyASC;
    await service.downloadASC();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
  });

  // verifyASCFailed only from verifyASC
  test('verifyASCFailed from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.verifyASCFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyASC',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('verifyASCFailed from downloadASC → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadASC;
    await service.verifyASCFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyASC',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadASC);
  });

  // verifyPackageFailed only from verifyPackage
  test('verifyPackageFailed from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.verifyPackageFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyPackage',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('verifyPackageFailed from downloadPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.verifyPackageFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyPackage',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  // downloadASCFailed only from downloadASC
  test('downloadASCFailed from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.downloadASCFailed({
      code: EUpdateErrorCode.timeout,
      step: 'downloadASC',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('downloadASCFailed from downloadPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.downloadASCFailed({
      code: EUpdateErrorCode.timeout,
      step: 'downloadASC',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  // readyToInstall only from verifyPackage or ready
  test('readyToInstall from notify → no change', async () => {
    atomValue.status = EAppUpdateStatus.notify;
    await service.readyToInstall();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('readyToInstall from downloadPackage → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.readyToInstall();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });
});

// ---------------------------------------------------------------------------
// Failed recovery timer — verifies the 2-hour auto-recovery behavior
// ---------------------------------------------------------------------------
describe('ServiceAppUpdate failedRecoveryTimer', () => {
  let service: ReturnType<typeof createService>;

  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('downloadPackageFailed: 2h later → resets to notify, preserves downloadedEvent', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    atomValue.downloadedEvent = {
      latestVersion: '2.0.0',
      downloadUrl: 'https://x',
    } as any;
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test('verifyASC integrity failure: 2h later remains blocked', async () => {
    atomValue.status = EAppUpdateStatus.verifyASC;
    atomValue.downloadedEvent = { latestVersion: '2.0.0' } as any;
    await service.verifyASCFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyASC',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);

    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test('verifyPackage integrity failure: 2h later remains blocked', async () => {
    atomValue.status = EAppUpdateStatus.verifyPackage;
    atomValue.downloadedEvent = { latestVersion: '2.0.0' } as any;
    await service.verifyPackageFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyPackage',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackageFailed);

    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackageFailed);
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test('timer fires but status already recovered → no change', async () => {
    atomValue.status = EAppUpdateStatus.downloadPackage;
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    // Manually recover status before timer fires
    atomValue.status = EAppUpdateStatus.done;
    atomValue.errorText = undefined;

    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(atomValue.status).toBe(EAppUpdateStatus.done);
  });

  test('downloadPackage call clears recovery timer', async () => {
    resetAtom({
      status: EAppUpdateStatus.downloadPackage,
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app.zip',
    });
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

    // Start new download (from failed state, which is allowed)
    // Walk through the full state chain so the 30-min download timeout is also cleared
    await service.downloadPackage();
    await service.updateDownloadedEvent({
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app.zip',
    });
    await service.downloadASC();
    await service.verifyASC();
    await service.verifyPackage();
    await service.readyToInstall();
    expect(atomValue.status).toBe(EAppUpdateStatus.ready);

    // Advance past 2h — should NOT reset to notify because recovery timer was cleared
    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(atomValue.status).toBe(EAppUpdateStatus.ready);
  });
});

// ---------------------------------------------------------------------------
// Failed recovery retry limit
// ---------------------------------------------------------------------------
describe('ServiceAppUpdate failedRecoveryTimer retry limit', () => {
  let service: ReturnType<typeof createService>;

  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test.each(['frozen', 'denied', 'rollback', 'storage'] as const)(
    'download recovery keeps the failure and the attempt budget on %s',
    async (scenario) => {
      const key = '1.0.0:5';
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        status: EAppUpdateStatus.downloadPackageFailed,
        updateStrategy:
          scenario === 'rollback'
            ? EUpdateStrategy.force
            : EUpdateStrategy.silent,
        updateError: {
          code:
            scenario === 'denied'
              ? EUpdateErrorCode.integrityFailed
              : EUpdateErrorCode.networkError,
          step: 'download',
        },
        freezeUntil: scenario === 'frozen' ? Date.now() + 60_000 : undefined,
        ignoredTargets:
          scenario === 'rollback'
            ? {
                [key]: {
                  reason: 'BOOT_FAILED',
                  createdAt: Date.now(),
                  expiresAt: Number.MAX_SAFE_INTEGER,
                },
              }
            : undefined,
      });
      await service.recordDownloadAttempt({ targetKey: key });
      const failed = atomValue;
      if (scenario === 'storage') {
        mockAtom.get
          .mockResolvedValueOnce(failed)
          .mockRejectedValueOnce(new Error('storage unavailable'));
      }
      await service.refreshUpdateStatus();
      expect(atomValue).toBe(failed);
      expect(
        await service.getDownloadAttemptBudget({ targetKey: key }),
      ).toMatchObject({ attemptCount: 1 });
    },
  );

  test('retries within limit reset to notify', async () => {
    // 1st failure + 2h → reset to notify (retry 1/3)
    resetAtom({
      status: EAppUpdateStatus.downloadPackage,
      latestVersion: '2.0.0',
    });
    await service.downloadPackageFailed({
      code: EUpdateErrorCode.networkError,
      step: 'download',
    });
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);

    await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test('commits the third terminal failure and its cooldown together, including after a rejected write', async () => {
    const { updateStore } =
      jest.requireActual<typeof import('./appUpdateStorage')>(
        './appUpdateStorage',
      );
    const target = '1.0.0:403';
    const key = `transfer:${target}`;
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '403',
      status: EAppUpdateStatus.downloadPackage,
      currentUpdateAttemptId: 'final',
      updateStrategy: EUpdateStrategy.silent,
      fullFlowRetryByTarget: { [key]: { count: 2, updatedAt: Date.now() } },
    });
    const fail = () =>
      service.downloadPackageFailed(
        { code: EUpdateErrorCode.networkError, step: 'download' },
        { attemptId: 'final', terminal: true },
      );
    const writer = jest
      .spyOn(updateStore, 'set')
      .mockRejectedValueOnce(new Error('storage unavailable'));
    try {
      await expect(fail()).resolves.toBe(false);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      expect(atomValue.fullFlowRetryByTarget?.[key]?.count).toBe(2);
      expect(atomValue.freezeUntil).toBeFalsy();
      writer.mockClear();
      await expect(fail()).resolves.toBe(true);
      expect(writer).toHaveBeenCalledTimes(1);
    } finally {
      writer.mockRestore();
    }
    const restarted = createService();
    await restarted.reconcileAppShellPackage();
    await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(atomValue.fullFlowRetryByTarget?.[key]?.count).toBe(3);
    expect(atomValue.downloadRetryExhausted).toBe(true);
    expect(atomValue.freezeUntil).toBeGreaterThan(Date.now());
    expect(atomValue.ignoredTargets?.[target]?.reason).toBe(
      'DOWNLOAD_RETRY_EXHAUSTED',
    );
    await expect(restarted.canDownloadCurrentTarget()).resolves.toBe(false);
  });

  test.each(['write', 'replace'])(
    'recovery freeze fails safely on %s',
    async (mode) => {
      const { updateStore } = require('./appUpdateStorage');
      for (let i = 0; i < 4; i += 1) {
        resetAtom({
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '2.0.0',
        });
        await service.downloadPackageFailed({
          code: EUpdateErrorCode.networkError,
          step: 'download',
        });
        if (i === 3) {
          const save = updateStore.set;
          const write = jest
            .spyOn(updateStore, 'set')
            .mockImplementationOnce(async (update: unknown) => {
              if (mode === 'write')
                return Promise.reject(new Error('storage unavailable'));
              resetAtom({
                status: EAppUpdateStatus.notify,
                latestVersion: '3.0.0',
              });
              return save(update);
            });
          try {
            await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
            expect(write).toHaveBeenCalled();
          } finally {
            write.mockRestore();
          }
        } else await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      }
      expect(atomValue.latestVersion).toBe(
        mode === 'write' ? '2.0.0' : '3.0.0',
      );
      expect(atomValue.downloadRetryExhausted).not.toBe(true);
      expect(atomValue.freezeUntil).toBeFalsy();
    },
  );

  test('freezing a failed download never weakens a concurrently persisted boot quarantine', async () => {
    const key = '1.0.0:5';
    const failed: IAppUpdateInfo = {
      ...INITIAL_APP_UPDATE_VALUE,
      latestVersion: '1.0.0',
      jsBundleVersion: '5',
      status: EAppUpdateStatus.downloadPackageFailed,
      updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
    };
    for (let i = 0; i < 3; i += 1) {
      resetAtom(failed);
      await service.refreshUpdateStatus();
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    }
    resetAtom(failed);
    const before = atomValue;
    mockAtom.get
      .mockResolvedValueOnce(before)
      .mockImplementationOnce(async () => {
        atomValue = {
          ...before,
          ignoredTargets: {
            [key]: {
              reason: 'BOOT_FAILED',
              createdAt: Date.now(),
              expiresAt: Number.MAX_SAFE_INTEGER,
            },
          },
        };
        return before;
      });
    await service.refreshUpdateStatus();
    expect(atomValue.ignoredTargets?.[key]?.reason).toBe('BOOT_FAILED');
    expect(atomValue.freezeUntil).toBeUndefined();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
  });

  test('exceeding retry limit freezes and ignores target', async () => {
    // Simulate 4 consecutive failures + 2h resets (MAX = 3)
    for (let i = 0; i < 4; i += 1) {
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
        // Preserve any freezeUntil / ignoredTargets from prior iterations
        freezeUntil: atomValue.freezeUntil,
        ignoredTargets: atomValue.ignoredTargets,
      });
      await service.downloadPackageFailed({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      });
      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    }

    // After 4th timer fire (retry count 4 > MAX 3) → should be frozen
    expect(atomValue.freezeUntil).toBeGreaterThan(Date.now());
    // appShellUpdate: key is '2.0.0:1' (bundleVersion fallback)
    expect(atomValue.ignoredTargets?.['2.0.0:1']).toMatchObject({
      reason: 'DOWNLOAD_RETRY_EXHAUSTED',
    });
    // Status should NOT have been reset to notify on the 4th attempt
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
  });

  test('fetchAppUpdateInfo does not call refreshUpdateStatus', async () => {
    resetAtom({
      status: EAppUpdateStatus.downloadPackageFailed,
      latestVersion: '2.0.0',
      updateAt: 0,
    });
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.manual,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    const refreshSpy = jest.spyOn(service, 'refreshUpdateStatus');

    await service.fetchAppUpdateInfo(true);

    expect(refreshSpy).not.toHaveBeenCalled();
    // Status should stay failed (same version, no reset)
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
  });

  test('appShellUpdate target key matches between gate and task builder', async () => {
    // platformEnv.bundleVersion = '1'
    // For appShellUpdate with jsBundleVersion=null, gate should use '2.0.0:1'
    // (matching buildPendingAppShellTask), not '2.0.0:0'
    resetAtom({
      status: EAppUpdateStatus.done,
      updateAt: 0,
      ignoredTargets: {
        '2.0.0:1': {
          reason: 'RETRY_EXHAUSTED',
          createdAt: Date.now() - 1000,
          expiresAt: Date.now() + 60_000,
        },
      },
    });
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.seamless,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

    await service.fetchAppUpdateInfo(true);

    // Should be blocked by ignore check (key '2.0.0:1' matches)
    expect(atomValue.status).toBe(EAppUpdateStatus.done);
  });
});

// ---------------------------------------------------------------------------
// refreshUpdateStatus: all failed state branches
// ---------------------------------------------------------------------------
describe('ServiceAppUpdate refreshUpdateStatus failed branches', () => {
  let service: ReturnType<typeof createService>;
  const FUTURE_VERSION = '999.0.0';

  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('downloadPackageFailed → notify, preserves downloadedEvent', async () => {
    resetAtom({
      status: EAppUpdateStatus.downloadPackageFailed,
      updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      latestVersion: FUTURE_VERSION,
      errorText: 'some error' as any,
      downloadedEvent: { latestVersion: '2.0.0' },
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    expect(atomValue.errorText).toBeUndefined();
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test.each([
    [EAppUpdateStatus.downloadASCFailed, 'downloadASC'],
    [EAppUpdateStatus.verifyASCFailed, 'verifyASC'],
    [EAppUpdateStatus.verifyPackageFailed, 'verifyPackage'],
  ] as const)(
    '%s preserves the verified stage across foreground and launch recovery',
    async (status, step) => {
      const downloadedEvent = {
        latestVersion: FUTURE_VERSION,
        downloadUrl: 'https://cdn.onekey.so/app.exe',
        sha512: 'release',
      };
      resetAtom({
        status,
        latestVersion: FUTURE_VERSION,
        sha512: 'release',
        downloadedEvent,
        updateError: { code: EUpdateErrorCode.timeout, step },
      });
      expect(await service.shouldResumeStalledDownload()).toBe(step);
      await service.refreshUpdateStatus();
      expect(atomValue.status).toBe(status);
      expect(atomValue.downloadedEvent).toEqual(downloadedEvent);
    },
  );

  test('verifyASCFailed integrity failure stays blocked with downloadedEvent', async () => {
    resetAtom({
      status: EAppUpdateStatus.verifyASCFailed,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      },
      latestVersion: FUTURE_VERSION,
      downloadedEvent: { latestVersion: '2.0.0' },
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test('verifyPackageFailed integrity failure stays blocked with downloadedEvent', async () => {
    resetAtom({
      status: EAppUpdateStatus.verifyPackageFailed,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      },
      latestVersion: FUTURE_VERSION,
      downloadedEvent: { latestVersion: '2.0.0' },
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackageFailed);
    expect(atomValue.downloadedEvent).toBeDefined();
  });

  test('notify status (non-failed) → no change', async () => {
    resetAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: FUTURE_VERSION,
      errorText: 'old error' as any,
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    expect(atomValue.errorText).toBe('old error');
  });

  test('downloadPackage status → no change', async () => {
    resetAtom({
      status: EAppUpdateStatus.downloadPackage,
      latestVersion: FUTURE_VERSION,
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });

  // ---------------------------------------------------------------------------
  // P2: reset → fetchAppUpdateInfo must NOT form an infinite loop.
  // fetchAppUpdateInfo no longer calls reset() when server payload is empty.
  // ---------------------------------------------------------------------------
  describe('P2: reset does not loop when server returns empty version', () => {
    test('reset is called only once (manual call)', async () => {
      resetAtom({ status: EAppUpdateStatus.ready, latestVersion: '2.0.0' });

      // Server always returns empty version data.
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
        updateStrategy: EUpdateStrategy.manual,
        // no version, no jsBundleVersion
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'refreshUpdateStatus').mockResolvedValue(undefined);

      const resetSpy = jest.spyOn(service, 'reset');

      // 1st reset (manual) — schedules fetchAppUpdateInfo via setTimeout
      await service.reset();

      // Advance timers enough for multiple potential cycles.
      // Without the guard this would loop indefinitely within the
      // simulated time window.
      await jest.advanceTimersByTimeAsync(5000);

      // fetchAppUpdateInfo should not call reset() anymore.
      expect(resetSpy.mock.calls.length).toBe(1);
    });
  });
});

// ---------------------------------------------------------------------------
// refreshUpdateStatus safety net: retry limit
// ---------------------------------------------------------------------------
describe('refreshUpdateStatus safety net retry limit', () => {
  let service: ReturnType<typeof createService>;
  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('safety net branch respects MAX_FAILED_RECOVERY_RETRY', async () => {
    // Set up a failed state with an appShellUpdate target that is newer than
    // whatever app version the iOS harness build is currently running.
    resetAtom({
      status: EAppUpdateStatus.downloadPackageFailed,
      latestVersion: '999.0.0',
      updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
    });

    // First 3 calls should reset to notify
    for (let i = 0; i < 3; i += 1) {
      atomValue.status = EAppUpdateStatus.downloadPackageFailed;
      atomValue.updateError = {
        code: EUpdateErrorCode.networkError,
        step: 'download',
      };
      await service.refreshUpdateStatus();
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    }

    // 4th call: retry count (3) >= MAX (3), should NOT reset
    atomValue.status = EAppUpdateStatus.downloadPackageFailed;
    atomValue.updateError = {
      code: EUpdateErrorCode.networkError,
      step: 'download',
    };
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
  });
});

// ---------------------------------------------------------------------------
// computeUpdateTargetKey consistency tests
// ---------------------------------------------------------------------------
describe('computeUpdateTargetKey consistency', () => {
  let service: ReturnType<typeof createService>;
  beforeEach(() => {
    jest.useFakeTimers();
    resetAtom();
    resetPendingTask();
    resetSyncStorageBackingMap();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('jsBundleUpgrade target key matches buildPendingJsBundleTask', async () => {
    // For jsBundleUpgrade: remoteAppVersion = current (1.0.0),
    // remoteBundleVersion > current (1) → e.g. '2'
    // computeUpdateTargetKey should produce '1.0.0:2'
    // buildPendingJsBundleTask uses releaseInfo.jsBundleVersion = '2'
    // So key should be '1.0.0:2'
    resetAtom({
      status: EAppUpdateStatus.downloadPackageFailed,
      latestVersion: '1.0.0',
      jsBundleVersion: '2',
    });

    // Trigger fetchAppUpdateInfo with a matching release
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '1.0.0',
      jsBundleVersion: '2',
      updateStrategy: EUpdateStrategy.seamless,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);

    // Add target '1.0.0:2' to ignored — should block the update
    resetAtom({
      status: EAppUpdateStatus.done,
      updateAt: 0,
      ignoredTargets: {
        '1.0.0:2': {
          reason: 'RETRY_EXHAUSTED',
          createdAt: Date.now() - 1000,
          expiresAt: Date.now() + 60_000,
        },
      },
    });

    await service.fetchAppUpdateInfo(true);

    // Should be blocked by the ignored target
    expect(atomValue.status).toBe(EAppUpdateStatus.done);
  });

  test('appShellUpdate with no jsBundleVersion uses bundleVersion fallback', async () => {
    // latestVersion > current (appShellUpdate decision), jsBundleVersion undefined
    // computeUpdateTargetKey falls back to platformEnv.bundleVersion = '1'
    // So target key uses the current bundle version fallback, matching
    // buildPendingAppShellTask behavior.
    resetAtom({
      status: EAppUpdateStatus.downloadPackageFailed,
      latestVersion: '999.0.0',
      updateError: { code: EUpdateErrorCode.networkError, step: 'download' },
      jsBundleVersion: undefined,
    });

    // The safety net should reset to notify.
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  // =========================================================================
  // Service-instance download attempt budget.
  // =========================================================================
  describe('in-memory download attempt budget', () => {
    const TARGET_A = '1.0.0:10';
    const TARGET_B = '1.1.0:11'; // a new bundle version

    describe.each(['timer', 'refresh'] as const)('%s recovery', (recovery) => {
      test.each([
        ['2.0.0', '30', EUpdateFileType.appShell, 'appShellUpdate'],
        ['1.0.0', '5', '5', 'jsBundleUpgrade'],
      ] as const)(
        'reopens the exhausted budget for %s:%s before auto-download',
        async (latestVersion, jsBundleVersion, budgetSuffix, decision) => {
          const targetKey = `${latestVersion}:${budgetSuffix}`;
          resetAtom({
            status: EAppUpdateStatus.downloadPackage,
            latestVersion,
            jsBundleVersion,
            updateStrategy: EUpdateStrategy.silent,
            downloadUrl: 'https://cdn.onekey.so/app.zip',
            jsBundle: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
          });
          for (let i = 0; i < 8; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await service.recordDownloadAttempt({ targetKey });
          }
          expect(
            (await service.getDownloadAttemptBudget({ targetKey })).givenUp,
          ).toBe(true);
          await service.downloadPackageFailed({
            code: EUpdateErrorCode.networkError,
            step: 'download',
          });
          if (recovery === 'timer') {
            await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
          } else {
            await service.refreshUpdateStatus();
          }
          expect(atomValue.status).toBe(EAppUpdateStatus.notify);
          expect(atomValue.updateError).toBeUndefined();
          expect(
            await service.getDownloadAttemptBudget({ targetKey }),
          ).toMatchObject({ attemptCount: 0, givenUp: false });

          jest
            .spyOn(service, 'isNeedSyncAppUpdateInfo')
            .mockResolvedValue(true);
          jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
            version: latestVersion,
            jsBundleVersion,
            updateStrategy: EUpdateStrategy.silent,
            downloadUrl: atomValue.downloadUrl,
            jsBundle: atomValue.jsBundle,
          });
          const emitSpy = jest.spyOn(appEventBus, 'emit');
          await service.fetchAppUpdateInfo(true);
          await jest.advanceTimersByTimeAsync(0);
          expect(emitSpy).toHaveBeenCalledWith(
            EAppEventBusNames.StartAutoDownloadUpdate,
            { decision, intent: expect.any(String) },
          );
          await service.downloadPackage();
          expect(
            await service.recordDownloadAttempt({ targetKey }),
          ).toMatchObject({ attemptCount: 1, givenUp: false });
          expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
        },
      );

      test.each([
        [EUpdateErrorCode.networkError, 'different-target'],
        [EUpdateErrorCode.integrityFailed, '2.0.0:1'],
      ] as const)(
        'preserves the budget for %s / %s',
        async (code, targetKey) => {
          resetAtom({
            status: EAppUpdateStatus.downloadPackage,
            latestVersion: '2.0.0',
          });
          for (let i = 0; i < 8; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await service.recordDownloadAttempt({ targetKey });
          }
          await service.downloadPackageFailed({ code, step: 'download' });
          if (recovery === 'timer') {
            await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
          } else {
            await service.refreshUpdateStatus();
          }
          expect(
            await service.getDownloadAttemptBudget({ targetKey }),
          ).toMatchObject({ attemptCount: 8, givenUp: true });
        },
      );
    });

    test('allows eight real attempts, then resets on service restart', async () => {
      // Fresh: no record yet → not given up.
      const entry0 = await service.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(entry0.attemptCount).toBe(0);
      expect(entry0.givenUp).toBe(false);

      let lastResult: any;
      for (let i = 1; i <= 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        lastResult = await service.recordDownloadAttempt({
          targetKey: TARGET_A,
        });
        expect(lastResult.attemptCount).toBe(i);
        expect(lastResult.givenUp).toBe(false);
      }

      // recordDownloadAttempt runs immediately before the native operation, so
      // attempt 8 remains allowed. The next entry check blocks attempt 9.
      const entryAfter = await service.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(entryAfter.givenUp).toBe(true);
      expect(entryAfter.reason).toBe('maxAttempts');

      syncStorageBackingMap.set(DOWNLOAD_ATTEMPT_BUDGET_KEY, entryAfter);
      const restartedService = createService();
      const restartedEntry = await restartedService.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(restartedEntry.attemptCount).toBe(0);
      expect(restartedEntry.givenUp).toBe(false);
    });

    test('a NEW bundle/app target version resets the counter to a fresh budget', async () => {
      // Spend the whole budget on target A → terminal.
      const svc = service;
      for (let i = 1; i <= 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await svc.recordDownloadAttempt({ targetKey: TARGET_A });
      }
      const aTerminal = await svc.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(aTerminal.givenUp).toBe(true);

      // A NEW target version must start fresh — the stale give-up for A is not
      // inherited by B (even though A's record still occupies the slot).
      const bEntry = await svc.getDownloadAttemptBudget({
        targetKey: TARGET_B,
      });
      expect(bEntry.attemptCount).toBe(0);
      expect(bEntry.givenUp).toBe(false);

      // Recording an attempt for B resets the slot to B and starts at 1.
      const bRecord = await svc.recordDownloadAttempt({ targetKey: TARGET_B });
      expect(bRecord.targetKey).toBe(TARGET_B);
      expect(bRecord.attemptCount).toBe(1);
      expect(bRecord.givenUp).toBe(false);

      // And A is now gone (B overwrote the single budget slot): re-checking A
      // reports a fresh budget rather than the prior give-up.
      const aAfter = await svc.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(aAfter.attemptCount).toBe(0);
      expect(aAfter.givenUp).toBe(false);
    });

    test('a new desktop native runtime does not inherit an exhausted budget', async () => {
      const { BundleUpdate: bundleUpdateMock } = jest.requireMock(
        '@onekeyhq/shared/src/modules3rdParty/auto-update',
      ) as {
        BundleUpdate: {
          getNativeAppVersion: jest.Mock;
          getNativeBuildNumber: jest.Mock;
        };
      };
      platformEnv.isDesktop = true;
      bundleUpdateMock.getNativeAppVersion.mockResolvedValue('6.5.0');
      bundleUpdateMock.getNativeBuildNumber.mockResolvedValue('100');

      try {
        for (let i = 1; i <= 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await service.recordDownloadAttempt({ targetKey: TARGET_A });
        }
        expect(
          (await service.getDownloadAttemptBudget({ targetKey: TARGET_A }))
            .givenUp,
        ).toBe(true);

        bundleUpdateMock.getNativeBuildNumber.mockResolvedValue('101');
        const freshEntry = await service.getDownloadAttemptBudget({
          targetKey: TARGET_A,
        });
        expect(freshEntry.attemptCount).toBe(0);
        expect(freshEntry.givenUp).toBe(false);

        const firstNewRuntimeAttempt = await service.recordDownloadAttempt({
          targetKey: TARGET_A,
        });
        expect(firstNewRuntimeAttempt.attemptCount).toBe(1);
        expect(firstNewRuntimeAttempt.givenUp).toBe(false);
      } finally {
        platformEnv.isDesktop = false;
      }
    });

    test('native-info failures keep a stable desktop runtime budget', async () => {
      const { BundleUpdate: bundleUpdateMock } = jest.requireMock(
        '@onekeyhq/shared/src/modules3rdParty/auto-update',
      ) as {
        BundleUpdate: {
          getNativeAppVersion: jest.Mock;
          getNativeBuildNumber: jest.Mock;
        };
      };
      const previousVersion = platformEnv.version;
      const previousBuildNumber = platformEnv.buildNumber;
      platformEnv.isDesktop = true;
      platformEnv.version = '6.5.0';
      platformEnv.buildNumber = '100';
      bundleUpdateMock.getNativeAppVersion.mockResolvedValue('6.5.0');
      bundleUpdateMock.getNativeBuildNumber.mockRejectedValue(
        new Error('native build unavailable'),
      );

      try {
        for (let i = 1; i <= 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await service.recordDownloadAttempt({ targetKey: TARGET_A });
        }
        expect(
          (await service.getDownloadAttemptBudget({ targetKey: TARGET_A }))
            .givenUp,
        ).toBe(true);

        // The other getter may fail independently on the next read. Falling
        // back either field for the SAME shell must not mint a new budget.
        bundleUpdateMock.getNativeAppVersion.mockRejectedValue(
          new Error('native version unavailable'),
        );
        bundleUpdateMock.getNativeBuildNumber.mockResolvedValue('100');
        expect(
          (await service.getDownloadAttemptBudget({ targetKey: TARGET_A }))
            .givenUp,
        ).toBe(true);

        // A genuinely newer native build still gets a fresh budget.
        bundleUpdateMock.getNativeBuildNumber.mockResolvedValue('101');
        const freshEntry = await service.getDownloadAttemptBudget({
          targetKey: TARGET_A,
        });
        expect(freshEntry.attemptCount).toBe(0);
        expect(freshEntry.givenUp).toBe(false);
      } finally {
        platformEnv.isDesktop = false;
        platformEnv.version = previousVersion;
        platformEnv.buildNumber = previousBuildNumber;
      }
    });

    test('a long idle gap does NOT give up — only the attempt count matters (resume-friendly)', async () => {
      const now = 1_000_000_000_000;
      jest.setSystemTime(now);
      // A couple of failed attempts, then the app remains idle.
      await service.recordDownloadAttempt({ targetKey: TARGET_A });
      const second = await service.recordDownloadAttempt({
        targetKey: TARGET_A,
      });
      expect(second.attemptCount).toBe(2);
      expect(second.givenUp).toBe(false);

      // Idle time must not abandon a still-resumable partial; only actual
      // attempts spend the service instance's budget.
      jest.setSystemTime(now + 30 * 24 * 60 * 60 * 1000);
      const entry = await service.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(entry.givenUp).toBe(false);
      expect(entry.attemptCount).toBe(2);
    });

    test('resetDownloadAttemptBudget clears the in-memory give-up', async () => {
      // Exhaust the budget.
      const svc = service;
      for (let i = 1; i <= 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await svc.recordDownloadAttempt({ targetKey: TARGET_A });
      }
      expect(
        (await svc.getDownloadAttemptBudget({ targetKey: TARGET_A })).givenUp,
      ).toBe(true);

      // A successful download resets the current service instance's budget.
      await svc.resetDownloadAttemptBudget({ targetKey: TARGET_A });
      const entry = await svc.getDownloadAttemptBudget({
        targetKey: TARGET_A,
      });
      expect(entry.attemptCount).toBe(0);
      expect(entry.givenUp).toBe(false);
    });
  });
});

describe('Featured Changelog preview and post-install refresh', () => {
  const featured = {
    version: '6.6.0',
    features: [
      {
        mediaUrl: 'https://cdn.onekey.so/a.png',
        mediaType: 'image',
        ctaAction: 'next',
      },
    ],
  };
  const cached = {
    version: '6.6.0',
    features: [
      { mediaUrl: 'https://cdn.onekey.so/a.png', mediaType: 'image' as const },
    ],
  };
  let service: ReturnType<typeof createService>;
  let get: jest.Mock;
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(platformEnv, { version: '6.6.0' });
    resetAtom({
      latestVersion: '6.6.0',
      featuredChangelog: cached,
      updateStrategy: EUpdateStrategy.force,
    });
    service = createService();
    get = jest.fn().mockResolvedValue({
      data: {
        code: 0,
        data: { version: '6.6.0', featuredChangelog: featured },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);
  });
  test('passes simulated version only to the read-only preview and does not persist', async () => {
    await service.previewFeaturedChangelog({
      version: '6.6.0',
      clientVersion: '6.5.0',
    });
    expect(get).toHaveBeenCalledWith(
      '/utility/v1/app-update/featured-changelog-preview',
      { params: { version: '6.6.0', clientVersion: '6.5.0' } },
    );
    expect(mockAtom.set).not.toHaveBeenCalled();
  });
  test('refreshes installed-version cards even when version-info selects a hot release', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve({
        data: {
          code: 0,
          data:
            url === '/utility/v1/app-update/version-info'
              ? { version: '6.6.0', changeLog: 'Hot release' }
              : { version: '6.6.0', featuredChangelog: featured },
        },
      }),
    );
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog?.features[0].ctaAction).toBe('next');
    expect(atomValue.updateStrategy).toBe(EUpdateStrategy.force);
    expect(get).toHaveBeenCalledWith(
      '/utility/v1/app-update/featured-changelog-preview',
      { params: { version: '6.6.0' }, timeout: 5000 },
    );
  });
  test('preserves cache when offline or when a different version is returned', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog).toEqual(cached);
    get.mockResolvedValueOnce({
      data: {
        code: 0,
        data: {
          version: '6.7.0',
          featuredChangelog: { ...featured, version: '6.7.0' },
        },
      },
    });
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog).toEqual(cached);
  });
  test('clears cards on a valid empty response and ignores an update-state race', async () => {
    get.mockResolvedValueOnce({
      data: { code: 0, data: { version: '6.6.0' } },
    });
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog).toBeUndefined();
    resetAtom({ latestVersion: '6.7.0', featuredChangelog: cached });
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog).toEqual(cached);
  });
  test('does not attach full-release cards when the update state changes to a hot update', async () => {
    get.mockImplementationOnce(() => {
      resetAtom({ latestVersion: '6.6.0', jsBundleVersion: '222' });
      return Promise.resolve({
        data: {
          code: 0,
          data: { version: '6.6.0', featuredChangelog: featured },
        },
      });
    });
    await service.refreshCurrentFeaturedChangelog();
    expect(atomValue.featuredChangelog).toBeUndefined();
    expect(atomValue.jsBundleVersion).toBe('222');
  });
});

describe('OTA funnel telemetry reporting', () => {
  const TELEMETRY_PATH = '/utility/v1/app-update/telemetry';
  let service: ReturnType<typeof createService>;
  let post: jest.Mock;

  // reportOtaTelemetry is fire-and-forget; drain its promise chain
  async function flushTelemetry() {
    for (let i = 0; i < 20; i += 1) {
      await Promise.resolve();
    }
  }

  function telemetryBodies() {
    return post.mock.calls
      .filter(([path]) => path === TELEMETRY_PATH)
      .map(([, body]) => body);
  }

  beforeEach(() => {
    jest.useFakeTimers();
    // Earlier suites mutate the shared platformEnv mock
    Object.assign(platformEnv, { version: '1.0.0', bundleVersion: '1' });
    resetAtom();
    resetPendingTask();
    resetSyncStorageBackingMap();
    jest.clearAllMocks();
    service = createService();
    post = jest.fn(async () => ({ status: 204, data: '' }));
    jest.spyOn(service, 'getRawDataClient').mockResolvedValue({ post } as any);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('classifies INSTALL_SUCCESS after a hot update restart as hotUpdate', async () => {
    // Runtime bundle (mocked platformEnv.bundleVersion = '1') equals the target,
    // so getUpdateFileType() alone would return appShell.
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '1',
      status: EAppUpdateStatus.ready,
    });

    await service.refreshUpdateStatus();
    await flushTelemetry();

    expect(telemetryBodies()).toEqual([
      expect.objectContaining({
        category: 'hotUpdate',
        targetVersion: '1.0.0',
        bundleVersion: 1,
        event: 'INSTALL_SUCCESS',
      }),
    ]);
    expect(atomValue.jsBundleVersion).toBeUndefined();
  });

  test('classifies INSTALL_SUCCESS after an app shell update as fullUpdate', async () => {
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: undefined,
      status: EAppUpdateStatus.ready,
    });

    await service.refreshUpdateStatus();
    await flushTelemetry();

    const [body] = telemetryBodies();
    expect(body).toEqual(
      expect.objectContaining({
        category: 'fullUpdate',
        targetVersion: '1.0.0',
        event: 'INSTALL_SUCCESS',
      }),
    );
    expect(body.bundleVersion).toBeUndefined();
  });

  test('skips INSTALL_SUCCESS when first launch is from a rollback to built-in bundle', async () => {
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '0',
      isRollbackTarget: true,
      status: EAppUpdateStatus.ready,
    });

    await service.refreshUpdateStatus();
    await flushTelemetry();

    expect(telemetryBodies()).toEqual([]);
  });

  test('reports STARTUP_ROLLBACK once per quarantined target', async () => {
    syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, {
      appVersion: '1.0.0',
      bundleVersion: '5',
    });
    const pendingTaskService = (service as any).backgroundApi
      .servicePendingInstallTask;

    await pendingTaskService.cleanupUpdateControlState();
    await flushTelemetry();
    // The native marker persists, so later launches must not re-report it
    await pendingTaskService.cleanupUpdateControlState();
    await flushTelemetry();

    expect(telemetryBodies()).toEqual([
      expect.objectContaining({
        category: 'hotUpdate',
        targetVersion: '1.0.0',
        bundleVersion: 5,
        event: 'INSTALL_FAILED',
        errorCode: 'STARTUP_ROLLBACK',
        errorSample: 'BOOT_FAILED',
      }),
    ]);
  });

  test('reports STARTUP_ROLLBACK for a target already ignored for another reason', async () => {
    resetAtom({
      ignoredTargets: {
        '1.0.0:5': {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: Date.now(),
          expiresAt: Date.now() + 60 * 60 * 1000,
        },
      },
    });
    syncStorageBackingMap.set(FAILED_OTA_BUNDLE_KEY, {
      appVersion: '1.0.0',
      bundleVersion: '5',
    });
    const pendingTaskService = (service as any).backgroundApi
      .servicePendingInstallTask;

    await pendingTaskService.cleanupUpdateControlState();
    await flushTelemetry();

    expect(telemetryBodies()).toEqual([
      expect.objectContaining({
        bundleVersion: 5,
        event: 'INSTALL_FAILED',
        errorCode: 'STARTUP_ROLLBACK',
      }),
    ]);
  });

  test('reports INSTALL_OR_APPLY_ERROR when a bundle switch task reaches a terminal failure', async () => {
    const task = {
      taskId: 'task-1',
      revision: 1,
      type: EPendingInstallTaskType.jsBundleSwitch,
      action: EPendingInstallTaskAction.switchBundle,
      status: EPendingInstallTaskStatus.pending,
      targetAppVersion: '1.0.0',
      targetBundleVersion: '7',
      retryCount: 2,
    };
    resetPendingTask(task);
    const pendingTaskService = (service as any).backgroundApi
      .servicePendingInstallTask;
    // The terminal path logs through helpers the shared logger mock omits
    const { defaultLogger } = jest.requireMock(
      '@onekeyhq/shared/src/logger/logger',
    );
    const appUpdateLogger = defaultLogger.app.appUpdate;
    for (const name of [
      'pendingTaskCleared',
      'pendingTaskFrozen',
      'fullFlowRetryTriggered',
    ]) {
      appUpdateLogger[name] = appUpdateLogger[name] ?? jest.fn();
    }

    await pendingTaskService.markTaskFailed(
      task,
      { code: EUpdateErrorCode.installFailed, step: 'install' },
      'trace-1',
    );
    await flushTelemetry();

    expect(telemetryBodies()).toEqual([
      expect.objectContaining({
        category: 'hotUpdate',
        targetVersion: '1.0.0',
        bundleVersion: 7,
        event: 'INSTALL_FAILED',
        errorCode: 'INSTALL_OR_APPLY_ERROR',
        errorSample: 'INSTALL_FAILED:install',
      }),
    ]);
  });

  test('reports download and verify events in order, deduped per session', async () => {
    resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
    await service.downloadPackage();
    await flushTelemetry();

    atomValue = { ...atomValue, status: EAppUpdateStatus.verifyASC };
    await service.verifyPackage();
    await flushTelemetry();
    // Re-entering verification must not re-send DOWNLOAD_SUCCESS
    await service.verifyPackage();
    await flushTelemetry();

    atomValue = {
      ...atomValue,
      downloadUrl: 'https://cdn.onekey.so/app.zip',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.zip',
      },
    };
    await service.readyToInstall();
    await flushTelemetry();

    expect(telemetryBodies().map((b) => b.event)).toEqual([
      'DOWNLOAD_START',
      'DOWNLOAD_SUCCESS',
      'VERIFY_SUCCESS',
    ]);
    expect(telemetryBodies()[0]).toEqual(
      expect.objectContaining({
        category: 'fullUpdate',
        targetVersion: '2.0.0',
      }),
    );
  });

  test('maps verify failures to whitelisted error codes', async () => {
    resetAtom({
      status: EAppUpdateStatus.verifyPackage,
      latestVersion: '2.0.0',
    });
    await service.verifyPackageFailed({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyPackage',
    });
    await flushTelemetry();

    resetAtom({ status: EAppUpdateStatus.verifyASC, latestVersion: '2.0.0' });
    await service.verifyASCFailed({
      code: EUpdateErrorCode.securityRejected,
      step: 'verifyASC',
    });
    await flushTelemetry();

    expect(
      telemetryBodies().map((b) => [b.event, b.errorCode, b.errorSample]),
    ).toEqual([
      ['VERIFY_FAILED', 'SHA256_MISMATCH', 'INTEGRITY_FAILED:verifyPackage'],
      ['VERIFY_FAILED', 'SIGNATURE_INVALID', 'SECURITY_REJECTED:verifyASC'],
    ]);
  });

  test('swallows network errors without affecting state transitions', async () => {
    post.mockRejectedValue(new Error('network down'));
    resetAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });

    await expect(service.downloadPackage()).resolves.toBe(true);
    await flushTelemetry();

    expect(post).toHaveBeenCalledTimes(1);
    expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
  });
});

describe('update self-healing and startup self-check', () => {
  let service: ReturnType<typeof createService>;
  const { createUpdateError } =
    require('@onekeyhq/shared/src/modules3rdParty/auto-update/error') as typeof import('@onekeyhq/shared/src/modules3rdParty/auto-update/error');

  beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(platformEnv, {
      version: '1.0.0',
      bundleVersion: '1',
      isDesktop: false,
      isDesktopMac: false,
      isNativeAndroid: false,
    });
    resetAtom();
    resetPendingTask();
    resetSyncStorageBackingMap();
    jest.clearAllMocks();
    service = createService();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('reconcileAppShellPackage detects missing metadata inside an existing OTA directory and triggers recovery', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
    BundleUpdate.verifyExtractedBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      }),
    );
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '24910529',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '24910529',
        downloadUrl: 'https://cdn.onekey.so/bundle.zip',
      },
    });
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    const result = await service.reconcileAppShellPackage();

    expect(result.status).toBe(EAppUpdateStatus.notify);
    expect(result.downloadedEvent).toBeUndefined();
    expect(BundleUpdate.clearDownload).toHaveBeenCalledTimes(1);
    expect(BundleUpdate.clearBundle).not.toHaveBeenCalled();

    await jest.runAllTimersAsync();
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.StartAutoDownloadUpdate,
      { decision: 'jsBundlePackageRecovery', intent: expect.any(String) },
    );
  });

  test('reconcileAppShellPackage detects tampered OTA bundle (SHA mismatch) on startup and recovers within budget without deleting active bundle', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
      BundleUpdate.verifyExtractedBundle.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.integrityFailed,
          step: 'verifyPackage',
        }),
      );
      atomValue = {
        ...atomValue,
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.silent,
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '24910529',
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
        },
      };

      const result = await service.reconcileAppShellPackage();
      expect(BundleUpdate.clearBundle).not.toHaveBeenCalled();
      expect(result.downloadedEvent).toBeUndefined();
      if (attempt <= 2) {
        expect(result.status).toBe(EAppUpdateStatus.notify);
      } else {
        expect(result.status).toBe(EAppUpdateStatus.verifyPackageFailed);
        expect(result.updateError).toMatchObject({
          code: EUpdateErrorCode.integrityFailed,
        });
      }
      await jest.runAllTimersAsync();
    }

    expect(emitSpy).toHaveBeenCalledTimes(2);
  });

  test('reconcileAppShellPackage re-arms failed recovery timer on cold restart for retryable failures', async () => {
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.downloadPackageFailed,
      updateStrategy: EUpdateStrategy.manual,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'download',
      },
      errorText: ETranslations.update_network_instability_check_connection,
    });

    const onBoot = await service.reconcileAppShellPackage();
    // Immediate cold-start state stays unchanged so rollback loops cannot occur
    expect(onBoot.status).toBe(EAppUpdateStatus.downloadPackageFailed);

    // Advancing past the 2h recovery timer self-heals status back to notify
    await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 + 100);
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    expect(atomValue.updateError).toBeUndefined();
    expect(atomValue.errorText).toBeUndefined();
  });

  test('invalidateCorruptedReadyPackage quarantines Desktop appShell SHA mismatch, revokes quit install, and clears pending task', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    resetPendingTask({
      taskId: 'appShell:2.0.0:direct',
      revision: 1,
      type: EPendingInstallTaskType.appInstall,
      action: EPendingInstallTaskAction.installApp,
      status: EPendingInstallTaskStatus.pending,
      targetAppVersion: '2.0.0',
      targetBundleVersion: '1',
      retryCount: 0,
    });
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      readyAt: 999,
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      },
    });

    const updated = await service.invalidateCorruptedReadyPackage({
      code: EUpdateErrorCode.integrityFailed,
      step: 'install',
    });

    expect(updated.status).toBe(EAppUpdateStatus.verifyPackageFailed);
    expect(updated.downloadedEvent).toBeUndefined();
    expect(updated.readyAt).toBeUndefined();
    expect(updated.blockedDownloadUrl).toBe(
      'https://cdn.onekey.so/app-2.0.0.exe',
    );
    expect(AppUpdate.clearPackage).toHaveBeenCalledTimes(1);
    expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(undefined, {
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
    });
    expect(pendingInstallTaskValue).toBeUndefined();
  });

  test('prepareUserUpdateRetry clears corrupt cache, lifts freeze/blockedDownloadUrl/non-boot ignores, and preserves BOOT_FAILED quarantine', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const now = Date.now();
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.verifyPackageFailed,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      blockedDownloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      downloadRetryExhausted: true,
      freezeUntil: now + 60_000,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      },
      ignoredTargets: {
        '2.0.0:1': {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: now,
          expiresAt: now + 60_000,
        },
        '1.0.0:5': {
          reason: 'BOOT_FAILED',
          createdAt: now,
          expiresAt: now + 60_000,
        },
      },
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      },
    });
    jest.spyOn(service, 'fetchAppUpdateInfo').mockResolvedValue(atomValue);

    const prepared = await service.prepareUserUpdateRetry();

    expect(AppUpdate.clearPackage).toHaveBeenCalledTimes(1);
    expect(prepared).toBeDefined();
    expect(prepared?.errorText).toBeUndefined();
    expect(prepared?.updateError).toBeUndefined();
    expect(prepared?.blockedDownloadUrl).toBeUndefined();
    expect(prepared?.downloadRetryExhausted).toBe(false);
    expect(prepared?.freezeUntil).toBeUndefined();
    expect(prepared?.downloadedEvent).toBeUndefined();
    expect(prepared?.ignoredTargets?.['2.0.0:1']).toBeUndefined();
    expect(prepared?.ignoredTargets?.['1.0.0:5']).toMatchObject({
      reason: 'BOOT_FAILED',
    });
    expect(service.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
    expect(await service.canDownloadCurrentTarget()).toBe(true);
  });

  test('prepareUserUpdateRetry preserves partial download for transient network downloadPackageFailed', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const {
      AppUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.downloadPackageFailed,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'download',
      },
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      },
    });

    const prepared = await service.prepareUserUpdateRetry();

    expect(AppUpdate.clearPackage).not.toHaveBeenCalled();
    expect(prepared?.downloadedEvent).toBeDefined();
  });

  test('fetchAppUpdateInfo resets failed state when server updates jsBundle sha256 or rotates blocked downloadUrl', async () => {
    const shaOld = 'a'.repeat(64);
    const shaNew = 'b'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '10',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-10.zip',
        sha256: shaOld,
        signature: 'sig',
      },
      status: EAppUpdateStatus.verifyPackageFailed,
      updateStrategy: EUpdateStrategy.manual,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      },
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '1.0.0',
      jsBundleVersion: '10',
      updateStrategy: EUpdateStrategy.manual,
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-10-fixed.zip',
        sha256: shaNew,
        signature: 'sig-fixed',
      },
    });

    const res = await service.fetchAppUpdateInfo(true);

    expect(res.status).toBe(EAppUpdateStatus.notify);
    expect(res.updateError).toBeUndefined();
    expect(res.jsBundle?.sha256).toBe(shaNew);
  });

  test('mandatory force update bypasses freezeUntil in fetchAppUpdateInfo and canDownloadCurrentTarget', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const now = Date.now();
    resetAtom({
      latestVersion: '1.0.0',
      status: EAppUpdateStatus.done,
      freezeUntil: now + 60_000,
      ignoredTargets: {
        '2.0.0:1': {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: now,
          expiresAt: now + 60_000,
        },
      },
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.force,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      sha512: `${'F'.repeat(86)}==`,
    });

    const res = await service.fetchAppUpdateInfo(true);

    expect(res.status).toBe(EAppUpdateStatus.notify);
    expect(res.latestVersion).toBe('2.0.0');
    expect(await service.canDownloadCurrentTarget()).toBe(true);
  });

  test('stale reconcileAppShellPackage integrity failure on superseded bundle 10 does not invalidate or clear ready bundle 20', async () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const sha10 = '1'.repeat(64);
    const sha20 = '2'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '10',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-10.zip',
        sha256: sha10,
        signature: 'sig-10',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '10',
        downloadUrl: 'https://cdn.onekey.so/bundle-10.zip',
        sha256: sha10,
        signature: 'sig-10',
      },
    });

    BundleUpdate.isBundleExists.mockResolvedValueOnce(true);
    let rejectOldVerify: (err: unknown) => void = () => {};
    BundleUpdate.verifyExtractedBundle.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          rejectOldVerify = reject;
        }),
    );
    BundleUpdate.clearDownload.mockClear();

    const reconcilePromise = service.reconcileAppShellPackage();
    // Flush microtasks so reconcileAppShellPackage reaches verifyExtractedBundle('1.0.0', '10')
    await Promise.resolve();
    await Promise.resolve();

    // Remote switches to bundle 20 and advances it all the way to ready
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '1.0.0',
      jsBundleVersion: '20',
      updateStrategy: EUpdateStrategy.manual,
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/bundle-20.zip',
        sha256: sha20,
        signature: 'sig-20',
      },
    });
    await service.fetchAppUpdateInfo(true);
    expect(await service.downloadPackage()).toBe(true);
    await service.updateDownloadedEvent({
      latestVersion: '1.0.0',
      bundleVersion: '20',
      downloadUrl: 'https://cdn.onekey.so/bundle-20.zip',
      sha256: sha20,
      signature: 'sig-20',
    });
    await service.downloadASC();
    await service.verifyASC();
    await service.verifyPackage();
    await service.readyToInstall();
    expect(atomValue.jsBundleVersion).toBe('20');
    expect(atomValue.status).toBe(EAppUpdateStatus.ready);

    // Release the stale bundle 10 verification failure
    rejectOldVerify(
      createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      }),
    );
    const reconciled = await reconcilePromise;

    expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();
    expect(reconciled.jsBundleVersion).toBe('20');
    expect(reconciled.status).toBe(EAppUpdateStatus.ready);
    expect(reconciled.downloadedEvent).toMatchObject({
      latestVersion: '1.0.0',
      bundleVersion: '20',
      sha256: sha20,
    });
    expect(reconciled.updateError).toBeUndefined();
    expect(
      reconciled.fullFlowRetryByTarget?.['recovery:1.0.0:20'],
    ).toBeUndefined();
  });

  test('checksumless desktop mandatory force update does not enter notify', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    resetAtom({
      latestVersion: '1.0.0',
      status: EAppUpdateStatus.done,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.force,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
    });

    const res = await service.fetchAppUpdateInfo(true);
    expect(res.status).toBe(EAppUpdateStatus.done);
  });

  test.each([
    'https://example.com/app-2.0.0.exe',
    'https://cdn.onekey.so:8443/app-2.0.0.exe',
    'https://user:pass@cdn.onekey.so/app-2.0.0.exe',
  ])(
    'desktop force update does not enter notify for a rejected installer URL: %s',
    async (downloadUrl) => {
      Object.assign(platformEnv, { isDesktop: true });
      resetAtom({
        latestVersion: '1.0.0',
        status: EAppUpdateStatus.done,
      });
      jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
      jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.force,
        downloadUrl,
        sha512: `${'A'.repeat(86)}==`,
      });

      const res = await service.fetchAppUpdateInfo(true);

      expect(res.status).toBe(EAppUpdateStatus.done);
      expect(res.latestVersion).toBe('1.0.0');
    },
  );

  test('desktop download revalidation clears a rejected cached URL when the request fails', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.force,
      downloadUrl: 'https://example.com/app-2.0.0.exe',
      sha512: `${'A'.repeat(86)}==`,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'fetchConfig').mockRejectedValue(new Error('offline'));

    const result = await service.verifyDesktopAppShellBeforeDownload({
      latestVersion: '2.0.0',
    });

    expect(result).toEqual({ allowed: false });
    expect(atomValue.status).toBe(EAppUpdateStatus.done);
    expect(atomValue.downloadUrl).toBeUndefined();
  });

  test('fixing sha512 for the same desktop URL clears blockedDownloadUrl quarantine and restores notify', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const oldSha512 = `${'A'.repeat(86)}==`;
    const newSha512 = `${'B'.repeat(86)}==`;
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.verifyPackageFailed,
      updateStrategy: EUpdateStrategy.silent,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      sha512: oldSha512,
      blockedDownloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyPackage',
      },
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'getAppLatestInfo').mockResolvedValue({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.silent,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      sha512: newSha512,
    });

    const res = await service.fetchAppUpdateInfo(true);
    expect(res.status).toBe(EAppUpdateStatus.notify);
    expect(res.blockedDownloadUrl).toBeUndefined();
    expect(res.sha512).toBe(newSha512);
    expect(await service.canDownloadCurrentTarget()).toBe(true);
  });

  test('refreshDownloadUrlForRetry returns sha256 alongside sha512 and fileSize', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const freshSha256 = 'c'.repeat(64);
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.downloadPackage,
      downloadUrl: 'https://cdn.onekey.so/old.exe',
      sha512: `${'A'.repeat(86)}==`,
      fileSize: 100,
    });
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockImplementationOnce(async () => {
        resetAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.downloadPackage,
          downloadUrl: 'https://cdn.onekey.so/fresh.exe',
          sha256: freshSha256,
          sha512: undefined,
          fileSize: 200,
        });
        return atomValue;
      });

    const refreshed = await service.refreshDownloadUrlForRetry();
    expect(refreshed).toEqual({
      refreshed: true,
      snapshot: atomValue,
      downloadUrl: 'https://cdn.onekey.so/fresh.exe',
      sha256: freshSha256,
      sha512: undefined,
      fileSize: 200,
      jsBundleDownloadUrl: undefined,
    });
  });

  test.each([
    'withdraw',
    'blocked',
    'reset',
    'replacedBefore',
    'replacedDuring',
  ] as const)(
    'desktop handoff revokes only the owned installer and pending revision (%s)',
    async (mode) => {
      Object.assign(platformEnv, { isDesktop: true, isDesktopMac: true });
      const {
        AppUpdate,
      } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
      const receipt = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/artifact-2.zip',
      };
      const task = {
        taskId: 'appShell:2.0.0:direct',
        revision: 1,
        status: EPendingInstallTaskStatus.pending,
        type: EPendingInstallTaskType.appInstall,
        action: EPendingInstallTaskAction.installApp,
        targetAppVersion: '2.0.0',
        targetBundleVersion: '1',
        payload: {
          ...receipt,
          updateStrategy: EUpdateStrategy.silent,
          channel: 'direct',
        },
      };
      const newer = { ...task, revision: 2 };
      resetPendingTask(task);
      resetAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
        readyAt: 1234,
        downloadedEvent: receipt,
        downloadUrl: 'https://cdn.onekey.so/release.zip',
        updateStrategy: EUpdateStrategy.silent,
      });
      jest.spyOn(service, 'fetchConfig').mockImplementationOnce(async () => {
        if (mode === 'replacedBefore') resetPendingTask(newer);
        return mode === 'blocked'
          ? {
              version: '3.0.0',
              updateStrategy: EUpdateStrategy.manual,
              downloadUrl: 'https://cdn.onekey.so/app-3.0.0.zip',
              sha256: 'a'.repeat(64),
            }
          : { version: '1.0.0', updateStrategy: EUpdateStrategy.manual };
      });
      if (mode === 'blocked')
        jest
          .spyOn(service, 'shouldSkipTargetByControl')
          .mockResolvedValue(true);
      if (mode === 'replacedDuring')
        AppUpdate.prepareQuitInstall.mockImplementationOnce(async () => {
          resetPendingTask(newer);
        });
      if (mode === 'reset') await service.reset(atomValue);
      else
        await service.verifyDesktopAppShellBeforeDownload({
          latestVersion: '2.0.0',
        });
      if (mode === 'replacedBefore')
        expect(AppUpdate.prepareQuitInstall).not.toHaveBeenCalled();
      else
        expect(AppUpdate.prepareQuitInstall).toHaveBeenCalledWith(
          undefined,
          receipt,
        );
      if (mode === 'replacedDuring' || mode === 'replacedBefore') {
        expect(atomValue.status).toBe(EAppUpdateStatus.ready);
        expect(pendingInstallTaskValue).toEqual(newer);
      } else {
        expect(atomValue.status).toBe(EAppUpdateStatus.done);
        expect(atomValue.downloadedEvent).toBeUndefined();
        expect(pendingInstallTaskValue).toBeUndefined();
      }
    },
  );

  test('an older desktop withdrawal cannot override a newer confirmation', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const release = {
      version: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      updateStrategy: EUpdateStrategy.manual,
      sha512: `${'A'.repeat(86)}==`,
    };
    resetAtom({
      ...release,
      latestVersion: release.version,
      status: EAppUpdateStatus.notify,
    });
    const started = Promise.withResolvers<void>();
    const old = Promise.withResolvers<{
      version: string;
      updateStrategy: EUpdateStrategy;
    }>();
    jest
      .spyOn(service, 'fetchConfig')
      .mockImplementationOnce(async () => {
        started.resolve();
        return old.promise;
      })
      .mockResolvedValueOnce(release);
    const read = () =>
      service.verifyDesktopAppShellBeforeDownload({
        latestVersion: release.version,
        isManualCheck: true,
      });
    const first = read();
    await started.promise;
    expect((await read()).allowed).toBe(true);
    old.resolve({ version: '1.0.0', updateStrategy: EUpdateStrategy.manual });
    expect((await first).allowed).toBe(false);
    expect(atomValue.latestVersion).toBe(release.version);
    expect(atomValue.downloadUrl).toBe(release.downloadUrl);
  });
  test('verifyDesktopAppShellBeforeDownload clears stale target and force strategy when recalled and refreshes metadata when eligible', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.force,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      sha512: `${'A'.repeat(86)}==`,
    });

    jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
      version: '1.0.0',
      updateStrategy: EUpdateStrategy.manual,
    });
    const recalled = await service.verifyDesktopAppShellBeforeDownload({
      latestVersion: '2.0.0',
      isManualCheck: true,
    });
    expect(recalled).toEqual({ allowed: false });
    expect(atomValue.status).toBe(EAppUpdateStatus.done);
    expect(atomValue.updateStrategy).toBe(EUpdateStrategy.manual);
    expect(atomValue.downloadUrl).toBeUndefined();

    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0-old.exe',
      sha512: `${'A'.repeat(86)}==`,
    });
    const freshSha512 = `${'B'.repeat(86)}==`;
    jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
      version: '2.0.0',
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0-new.exe',
      sha512: freshSha512,
      fileSize: 4096,
    });
    const eligible = await service.verifyDesktopAppShellBeforeDownload({
      latestVersion: '2.0.0',
      isManualCheck: true,
    });
    expect(eligible).toEqual({ allowed: true, updateInfo: atomValue });
    expect(atomValue.downloadUrl).toBe(
      'https://cdn.onekey.so/app-2.0.0-new.exe',
    );
    expect(atomValue.sha512).toBe(freshSha512);
    expect(atomValue.fileSize).toBe(4096);
  });

  test('verifyDesktopAppShellBeforeDownload aborts silent download when superseded by newer optional release or strategy downgrade', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const newerSha512 = `${'C'.repeat(86)}==`;
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.downloadPackage,
      updateStrategy: EUpdateStrategy.silent,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
      sha512: `${'A'.repeat(86)}==`,
    });
    jest.spyOn(service, 'isNeedSyncAppUpdateInfo').mockResolvedValue(true);
    jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
      version: '2.1.0',
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.1.0.exe',
      sha512: newerSha512,
    });

    const superseded = await service.verifyDesktopAppShellBeforeDownload({
      latestVersion: '2.0.0',
      isManualCheck: false,
    });
    expect(superseded).toEqual({ allowed: false });
    expect(atomValue.latestVersion).toBe('2.1.0');
    expect(atomValue.updateStrategy).toBe(EUpdateStrategy.manual);
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);

    // Same version downgraded from silent to manual during background check
    resetAtom({
      latestVersion: '2.1.0',
      status: EAppUpdateStatus.downloadPackage,
      updateStrategy: EUpdateStrategy.silent,
      downloadUrl: 'https://cdn.onekey.so/app-2.1.0.exe',
      sha512: newerSha512,
    });
    jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
      version: '2.1.0',
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.1.0.exe',
      sha512: newerSha512,
    });

    const strategyDowngraded =
      await service.verifyDesktopAppShellBeforeDownload({
        latestVersion: '2.1.0',
        isManualCheck: false,
      });
    expect(strategyDowngraded).toEqual({ allowed: false });
    expect(atomValue.updateStrategy).toBe(EUpdateStrategy.manual);
    expect(atomValue.status).toBe(EAppUpdateStatus.notify);
  });

  test.each([
    [
      EUpdateStrategy.force,
      EAppUpdateStatus.downloadPackageFailed,
      '2.1.0',
      '2.0.0',
      undefined,
    ],
    [
      EUpdateStrategy.silent,
      EAppUpdateStatus.downloadPackage,
      '2.0.0',
      '2.1.0',
      '2.1.0',
    ],
    [
      EUpdateStrategy.silent,
      EAppUpdateStatus.downloadPackage,
      '2.0.0',
      '2.0.0',
      '2.0.0',
    ],
  ])(
    'download revalidation publishes a force release from strategy %s and status %s (%s to %s)',
    async (strategy, status, previous, version, forceUpdateVersion) => {
      Object.assign(platformEnv, { isDesktop: true });
      resetAtom({ latestVersion: previous, status, updateStrategy: strategy });
      const fetchConfig = jest.spyOn(service, 'fetchConfig').mockResolvedValue({
        version,
        updateStrategy: EUpdateStrategy.force,
        downloadUrl: `https://cdn.onekey.so/app-${version}.exe`,
        sha256: 'a'.repeat(64),
      });

      const result = await service.verifyDesktopAppShellBeforeDownload({
        latestVersion: previous,
      });

      expect(result).toEqual({ allowed: false, forceUpdateVersion });
      expect(fetchConfig).toHaveBeenCalledTimes(1);
      expect(atomValue).toMatchObject({
        latestVersion: version,
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.force,
      });
    },
  );

  test('download revalidation leaves a scheduled update check', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    resetAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.downloadPackage,
    });
    const check = jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockResolvedValue(atomValue);
    jest.spyOn(service, 'fetchConfig').mockResolvedValue({
      version: '2.1.0',
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.1.0.exe',
      sha256: 'a'.repeat(64),
    });
    await service.isNeedSyncAppUpdateInfo();
    await service.verifyDesktopAppShellBeforeDownload({
      latestVersion: '2.0.0',
    });

    expect(check).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(90 * 60 * 1000);
    expect(check).toHaveBeenCalledTimes(1);
  });

  test('Linux ARM64 cannot enter a forced update using an x86_64 AppImage', async () => {
    const { isDesktop, isDesktopLinux } = platformEnv;
    const originalProxy = globalThis.desktopApiProxy;
    Object.assign(platformEnv, { isDesktop: true, isDesktopLinux: true });
    globalThis.desktopApiProxy = {
      appUpdate: { getRuntimeArch: async () => EDesktopUpdateArch.Arm64 },
    } as typeof globalThis.desktopApiProxy;
    try {
      const downloadUrl =
        'https://cdn.onekey.so/app-2.0.0-linux-x86_64.AppImage';
      const release = {
        version: '2.0.0',
        updateStrategy: EUpdateStrategy.force,
        downloadUrl,
        sha256: 'a'.repeat(64),
      };
      const get = jest
        .fn()
        .mockResolvedValue({ data: { code: 0, data: release } });
      jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

      expect(await service.fetchAppUpdateInfo(true)).toMatchObject({
        status: EAppUpdateStatus.done,
        updateStrategy: EUpdateStrategy.manual,
      });
      resetAtom({
        latestVersion: release.version,
        status: EAppUpdateStatus.notify,
        updateStrategy: release.updateStrategy,
        downloadUrl,
      });
      expect(await service.reconcileAppShellPackage()).toMatchObject({
        status: EAppUpdateStatus.done,
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: undefined,
      });

      get.mockResolvedValue({
        data: {
          code: 0,
          data: {
            ...release,
            downloadUrl: downloadUrl.replace('x86_64', 'arm64'),
          },
        },
      });
      expect(await service.fetchAppUpdateInfo(true)).toMatchObject({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.force,
      });
    } finally {
      Object.assign(platformEnv, { isDesktop, isDesktopLinux });
      globalThis.desktopApiProxy = originalProxy;
    }
  });

  test('fetchConfig caches desktop runtime arch IPC lookup within the same process', async () => {
    Object.assign(platformEnv, { isDesktop: true });
    const getRuntimeArch = jest
      .fn()
      .mockResolvedValue(EDesktopUpdateArch.Arm64);
    const prevDesktopApiProxy = (
      globalThis as unknown as { desktopApiProxy?: unknown }
    ).desktopApiProxy;
    (globalThis as unknown as { desktopApiProxy?: unknown }).desktopApiProxy = {
      appUpdate: { getRuntimeArch },
    };
    const mockGet = jest.fn().mockResolvedValue({
      data: { code: 0, data: { version: '1.0.0' } },
    });
    jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ get: mockGet } as never);
    try {
      await service.fetchConfig();
      await service.fetchConfig({ isManualCheck: true });
      expect(getRuntimeArch).toHaveBeenCalledTimes(1);
      expect(mockGet).toHaveBeenNthCalledWith(1, '/utility/v1/app-update', {
        params: { arch: EDesktopUpdateArch.Arm64 },
      });
      expect(mockGet).toHaveBeenNthCalledWith(2, '/utility/v1/app-update', {
        params: { checkSource: 'manual', arch: EDesktopUpdateArch.Arm64 },
      });
    } finally {
      (globalThis as unknown as { desktopApiProxy?: unknown }).desktopApiProxy =
        prevDesktopApiProxy;
    }
  });

  test('shouldResumeStalledDownload resumes retryable jsBundle verifyASCFailed via verifyASC', async () => {
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        fileSize: 10,
        signature: 'sig',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '20',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
      },
      status: EAppUpdateStatus.verifyASCFailed,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      },
    });
    expect(await service.shouldResumeStalledDownload()).toBe('verifyASC');
  });

  test('prepareUserUpdateRetry preserves download artifacts on retryable jsBundle verifyASCFailed', async () => {
    const { BundleUpdate } = jest.requireMock(
      '@onekeyhq/shared/src/modules3rdParty/auto-update',
    ) as { BundleUpdate: { clearDownload: jest.Mock } };
    BundleUpdate.clearDownload.mockClear();
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      status: EAppUpdateStatus.verifyASCFailed,
      updateError: {
        code: EUpdateErrorCode.timeout,
        step: 'verifyASC',
      },
    });

    await service.prepareUserUpdateRetry({ refreshRelease: false });
    expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();

    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      status: EAppUpdateStatus.verifyASCFailed,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      },
    });
    await service.prepareUserUpdateRetry({ refreshRelease: false });
    expect(BundleUpdate.clearDownload).toHaveBeenCalledTimes(1);
  });

  test('fetchAppUpdateInfo resets verifyASCFailed to notify when server disables diff metadata for same full sha256', async () => {
    const fullSha = 'a'.repeat(64);
    const diffSha = 'b'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      },
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 4096,
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 512,
        diffSha256: diffSha,
        diffSignature: 'broken-diff-sig',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '20',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffSha256: diffSha,
        diffSignature: 'broken-diff-sig',
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({
      get: jest.fn().mockResolvedValue({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '20',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
            },
          },
        },
      }),
    } as never);

    const updated = await service.fetchAppUpdateInfo(true);
    expect(updated.status).toBe(EAppUpdateStatus.notify);
    expect(updated.downloadedEvent).toBeUndefined();
    expect(updated.jsBundle?.diffDownloadUrl).toBeUndefined();
  });

  test('clearCache still resets persisted state when BundleUpdate.clearDownload rejects', async () => {
    const { BundleUpdate } = jest.requireMock(
      '@onekeyhq/shared/src/modules3rdParty/auto-update',
    ) as { BundleUpdate: { clearDownload: jest.Mock } };
    BundleUpdate.clearDownload.mockRejectedValueOnce(new Error('cleanup busy'));
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      status: EAppUpdateStatus.verifyASC,
    });
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockResolvedValue(await service.getUpdateInfo());

    await expect(service.clearCache()).rejects.toMatchObject({
      autoToast: true,
      data: {
        updateError: { code: EUpdateErrorCode.unknown, step: 'cleanup' },
      },
    });
    expect(mockUpdateLogger.log).toHaveBeenCalledWith(
      'clearCache: BundleUpdate.clearDownload failed: UNKNOWN',
    );
    expect((await service.getUpdateInfo()).status).toBe(EAppUpdateStatus.done);
  });

  test('shouldResumeStalledDownload respects freeze/ignored control for non-force verifyASCFailed but allows force', async () => {
    const targetKey = '1.0.0:21';
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '21',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        fileSize: 10,
        signature: 'sig',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '21',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
      },
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      },
      freezeUntil: Date.now() + 60_000,
      ignoredTargets: {
        [targetKey]: {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: Date.now(),
          expiresAt: Date.now() + 60_000,
        },
      },
    });
    expect(await service.shouldResumeStalledDownload()).toBeNull();

    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '21',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        fileSize: 10,
        signature: 'sig',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '21',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
      },
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.force,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      },
      freezeUntil: Date.now() + 60_000,
      ignoredTargets: {
        [targetKey]: {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: Date.now(),
          expiresAt: Date.now() + 60_000,
        },
      },
    });
    expect(await service.shouldResumeStalledDownload()).toBe('verifyASC');
  });

  test('fetchAppUpdateInfo resets verifyASCFailed when server drops only diffDownloadUrl while keeping diffSha256/diffSignature', async () => {
    const fullSha = 'a'.repeat(64);
    const diffSha = 'b'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '22',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      },
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 4096,
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 512,
        diffSha256: diffSha,
        diffSignature: 'diff-sig',
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '22',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffSha256: diffSha,
        diffSignature: 'diff-sig',
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({
      get: jest.fn().mockResolvedValue({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '22',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
              diffSha256: diffSha,
              diffSignature: 'diff-sig',
            },
          },
        },
      }),
    } as never);

    const updated = await service.fetchAppUpdateInfo(true);
    expect(updated.status).toBe(EAppUpdateStatus.notify);
    expect(updated.downloadedEvent).toBeUndefined();
  });

  test('refreshDownloadUrlForRetry flags transientError on network failure and returns full diff metadata on refresh', async () => {
    const fullSha = 'a'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '23',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full-old.zip',
        fileSize: 4096,
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff-v1.zip',
        diffFileSize: 512,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig-v1',
      },
    });
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockRejectedValueOnce(new Error('network down'));
    const failed = await service.refreshDownloadUrlForRetry();
    expect(failed.refreshed).toBe(false);
    expect(failed.transientError).toBe(true);
    expect(failed.refreshError?.code).toBe(EUpdateErrorCode.networkError);

    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockImplementationOnce(async () => {
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '23',
          jsBundle: {
            downloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
            fileSize: 4096,
            sha256: fullSha,
            signature: 'full-sig',
            diffDownloadUrl: 'https://cdn.onekey.so/diff-v2.zip',
            diffFileSize: 768,
            diffSha256: 'c'.repeat(64),
            diffSignature: 'diff-sig-v2',
          },
        });
        return service.getUpdateInfo();
      });
    const refreshed = await service.refreshDownloadUrlForRetry();
    expect(refreshed).toMatchObject({
      refreshed: true,
      jsBundleDownloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
      jsBundleDiffDownloadUrl: 'https://cdn.onekey.so/diff-v2.zip',
      jsBundleDiffFileSize: 768,
      jsBundleDiffSha256: 'c'.repeat(64),
      jsBundleDiffSignature: 'diff-sig-v2',
    });
  });

  test('refreshDownloadUrlForRetry counts diff disablement with unchanged usable full URL as refreshed', async () => {
    const fullSha = 'a'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '24',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full-same.zip',
        fileSize: 4096,
        sha256: fullSha,
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff-dead.zip',
        diffFileSize: 512,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      },
    });
    jest
      .spyOn(service, 'fetchAppUpdateInfo')
      .mockImplementationOnce(async () => {
        resetAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '24',
          jsBundle: {
            downloadUrl: 'https://cdn.onekey.so/full-same.zip',
            fileSize: 4096,
            sha256: fullSha,
            signature: 'full-sig',
          },
        });
        return service.getUpdateInfo();
      });

    const refreshed = await service.refreshDownloadUrlForRetry();
    expect(refreshed.refreshed).toBe(true);
    expect(refreshed.jsBundleDownloadUrl).toBe(
      'https://cdn.onekey.so/full-same.zip',
    );
    expect(refreshed.jsBundleDiffDownloadUrl).toBeUndefined();
  });

  test('fetchConfig clears all diff fields when replacement diff metadata omits diffSha256 or diffSignature, but keeps optional diffFileSize', async () => {
    const fullSha = 'a'.repeat(64);
    const diffSha = 'b'.repeat(64);
    const mockGet = jest
      .fn()
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '25',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
              diffDownloadUrl: 'https://cdn.onekey.so/diff-missing-sig.zip',
              diffSha256: diffSha,
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '25',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
              diffDownloadUrl: 'https://cdn.onekey.so/diff-missing-sha.zip',
              diffSignature: 'diff-sig',
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '25',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
              diffDownloadUrl: 'https://cdn.onekey.so/diff-complete.zip',
              diffSha256: diffSha,
              diffSignature: 'diff-sig',
            },
          },
        },
      });
    jest.spyOn(service, 'getClient').mockResolvedValue({
      get: mockGet,
    } as never);

    const missingSig = await service.fetchConfig({ force: true });
    expect(missingSig?.jsBundle?.diffDownloadUrl).toBeUndefined();
    expect(missingSig?.jsBundle?.diffSha256).toBeUndefined();
    expect(missingSig?.jsBundle?.diffSignature).toBeUndefined();

    const missingSha = await service.fetchConfig({ force: true });
    expect(missingSha?.jsBundle?.diffDownloadUrl).toBeUndefined();
    expect(missingSha?.jsBundle?.diffSha256).toBeUndefined();
    expect(missingSha?.jsBundle?.diffSignature).toBeUndefined();

    const completeWithoutSize = await service.fetchConfig({ force: true });
    expect(completeWithoutSize?.jsBundle?.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/diff-complete.zip',
    );
    expect(completeWithoutSize?.jsBundle?.diffSha256).toBe(diffSha);
    expect(completeWithoutSize?.jsBundle?.diffSignature).toBe('diff-sig');
    expect(completeWithoutSize?.jsBundle?.diffFileSize).toBeUndefined();
  });

  test('fetchAppUpdateInfo does not repeatedly reset full-bundle failure when only orphan diffSha256/diffSignature remain without diffDownloadUrl', async () => {
    const fullSha = 'a'.repeat(64);
    const diffSha = 'b'.repeat(64);
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '26',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      },
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 4096,
        sha256: fullSha,
        signature: 'full-sig',
        diffSha256: diffSha,
        diffSignature: 'orphan-diff-sig',
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({
      get: jest.fn().mockResolvedValue({
        data: {
          code: 0,
          data: {
            version: '1.0.0',
            jsBundleVersion: '26',
            updateStrategy: EUpdateStrategy.seamless,
            jsBundle: {
              downloadUrl: 'https://cdn.onekey.so/full.zip',
              fileSize: 4096,
              sha256: fullSha,
              signature: 'full-sig',
              diffSha256: diffSha,
              diffSignature: 'orphan-diff-sig',
            },
          },
        },
      }),
    } as never);

    const updated = await service.fetchAppUpdateInfo(true);
    expect(updated.status).toBe(EAppUpdateStatus.verifyASCFailed);
    expect(updated.jsBundle?.diffDownloadUrl).toBeUndefined();
    expect(updated.jsBundle?.diffSha256).toBeUndefined();
    expect(updated.jsBundle?.diffSignature).toBeUndefined();
  });

  test('launch refresh preserves the same retryable signature receipt as the timer', async () => {
    const downloadedEvent = {
      latestVersion: '1.0.0',
      bundleVersion: '89',
      downloadUrl: 'https://cdn.onekey.so/app.zip',
      sha256: 'a'.repeat(64),
    };
    resetAtom({
      latestVersion: '1.0.0',
      jsBundleVersion: '89',
      jsBundle: { ...downloadedEvent, fileSize: 10, signature: 'sig' },
      downloadedEvent,
      updateError: { code: EUpdateErrorCode.networkError, step: 'verifyASC' },
      status: EAppUpdateStatus.verifyASCFailed,
    });
    await service.refreshUpdateStatus();
    expect(atomValue.status).toBe(EAppUpdateStatus.verifyASCFailed);
    expect(atomValue.downloadedEvent).toEqual(downloadedEvent);
  });

  describe('missing diff ownership', () => {
    const {
      BundleUpdate,
    } = require('@onekeyhq/shared/src/modules3rdParty/auto-update');
    const downloadedEvent = {
      downloadUrl: 'https://cdn.onekey.so/full',
      latestVersion: '1.0.0',
      bundleVersion: '91',
      diffSha256: 'b'.repeat(64),
      sha256: 'a'.repeat(64),
    };
    beforeEach(() => {
      resetAtom({
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '1.0.0',
        jsBundleVersion: '91',
        currentUpdateAttemptId: 'original',
        jsBundle: { ...downloadedEvent },
        downloadedEvent,
        updateStrategy: EUpdateStrategy.manual,
      });
      BundleUpdate.clearDownload.mockClear();
    });

    test('a replaced transfer rejects both stale admission and late failure reports', async () => {
      resetAtom({
        status: EAppUpdateStatus.notify,
        currentUpdateAttemptId: 'current',
        latestVersion: '1.0.0',
        jsBundleVersion: '91',
      });
      const obsolete = { ...atomValue, jsBundleVersion: '90' };
      await expect(service.downloadPackage(obsolete, 'stale')).resolves.toBe(
        false,
      );
      await expect(
        service.downloadPackage({ ...atomValue }, 'fresh'),
      ).resolves.toBe(true);
      const error = {
        code: EUpdateErrorCode.storageError,
        step: 'download' as const,
      };
      await expect(
        service.downloadPackageFailed(error, { attemptId: 'stale' }),
      ).resolves.toBe(false);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);
      await expect(
        service.downloadPackageFailed(error, { attemptId: 'fresh' }),
      ).resolves.toBe(true);
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackageFailed);
    });

    test('stale user retry never clears a newer receipt or its pending task', async () => {
      const stale = { ...atomValue, currentUpdateAttemptId: 'old' };
      const pending = {
        targetAppVersion: '1.0.0',
        targetBundleVersion: '91',
        status: 'pending',
      };
      resetPendingTask(pending);
      const before = { ...atomValue };
      await expect(
        service.prepareUserUpdateRetry({
          expected: stale,
          preserveArtifact: false,
        }),
      ).resolves.toBeUndefined();
      expect(atomValue).toEqual(before);
      expect(pendingInstallTaskValue).toEqual(pending);
      expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();
    });

    test('only the active attempt can clean a replaced diff', async () => {
      const downloadUrl = 'https://cdn.onekey.so/new.zip';
      resetAtom({
        status: EAppUpdateStatus.downloadPackage,
        currentUpdateAttemptId: 'new',
        latestVersion: '1.0.0',
        jsBundleVersion: '91',
        jsBundle: { downloadUrl, sha256: 'full', diffSha256: 'fresh' },
      });
      const expected = {
        attemptId: 'new',
        latestVersion: '1.0.0',
        jsBundleVersion: '91',
        downloadUrl,
        sha256: 'full',
        diffSha256: 'fresh',
      };
      await expect(
        service.clearReplacedDiff({ ...expected, attemptId: 'old' }),
      ).resolves.toBe(false);
      await expect(
        service.clearReplacedDiff({ ...expected, diffSha256: 'stale' }),
      ).rejects.toThrow('UPDATE_REFRESH_CHANGED');
      await expect(
        service.clearReplacedDiff({
          ...expected,
          downloadUrl: 'https://cdn.onekey.so/old.zip',
        }),
      ).rejects.toThrow();
      expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();
      await expect(service.clearReplacedDiff(expected)).resolves.toBe(true);
      expect(BundleUpdate.clearDownload).toHaveBeenCalledTimes(1);
    });

    test.each(['diffSha256', 'diffSignature', 'sha256', 'signature'] as const)(
      'stale %s cannot consume a diff retry',
      async (field) => {
        const jsBundle = {
          downloadUrl: 'https://cdn.onekey.so/full',
          sha256: downloadedEvent.sha256,
          fileSize: 42,
          signature: 'sig',
          diffSignature: 'diffSig',
          diffSha256: downloadedEvent.diffSha256,
        };
        resetAtom({
          ...atomValue,
          jsBundle,
          downloadedEvent: {
            ...downloadedEvent,
            signature: 'sig',
            diffSignature: 'diffSig',
            [field]: 'other',
          },
        });
        const original = atomValue;
        await expect(
          service.recoverMissingDiff({ ...atomValue }),
        ).resolves.toBeUndefined();
        expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();
        expect(atomValue).toBe(original);
      },
    );

    test('concurrent reports clean exactly once', async () => {
      const snapshot = { ...atomValue };
      const results = await Promise.all([
        service.recoverMissingDiff(snapshot),
        service.recoverMissingDiff(snapshot),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(BundleUpdate.clearDownload).toHaveBeenCalledTimes(1);
      expect(atomValue.status).toBe(EAppUpdateStatus.updateIncomplete);
      expect(atomValue.downloadedEvent).toBeUndefined();
    });

    test.each([
      { currentUpdateAttemptId: 'new' },
      { status: EAppUpdateStatus.ready },
      { jsBundleVersion: '92' },
      { downloadedEvent: { ...downloadedEvent, diffSha256: 'other' } },
      { downloadedEvent: { ...downloadedEvent, sha256: 'other' } },
    ])('ignores stale report %o', async (change) => {
      const snapshot = { ...atomValue };
      resetAtom({ ...snapshot, ...change });
      await expect(
        service.recoverMissingDiff(snapshot),
      ).resolves.toBeUndefined();
      expect(BundleUpdate.clearDownload).not.toHaveBeenCalled();
      expect(atomValue).toMatchObject(change);
    });

    test('cleanup rejection leaves the receipt intact', async () => {
      BundleUpdate.clearDownload.mockRejectedValueOnce(new Error('storage'));
      await expect(
        service.recoverMissingDiff({ ...atomValue }),
      ).rejects.toThrow('storage');
      expect(atomValue.downloadedEvent).toEqual(downloadedEvent);
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyPackage);
    });
  });

  test('retry after a preparation timeout starts with the preserved package', async () => {
    const downloadedEvent = {
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app.exe',
    };
    resetAtom({
      ...downloadedEvent,
      status: EAppUpdateStatus.verifyPackage,
      updateStrategy: EUpdateStrategy.manual,
      downloadedEvent,
    });
    await service.verifyPackageFailed({
      code: EUpdateErrorCode.timeout,
      step: 'verifyPackage',
    });
    const expected = await service.getUpdateInfo();
    expect(expected.status).toBe(EAppUpdateStatus.verifyPackageFailed);
    expect(expected.downloadedEvent).toEqual(downloadedEvent);
    expect(await service.shouldResumeStalledDownload({ expected })).toBe(
      'verifyPackage',
    );
  });

  test('2-hour failed recovery timer signals foreground verifyASC resume while preserving verifyASCFailed and downloadedEvent', async () => {
    jest.useFakeTimers();
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    try {
      const downloadedEvent = {
        latestVersion: '1.0.0',
        bundleVersion: '27',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      };
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '27',
        jsBundle: { ...downloadedEvent, fileSize: 1024 },
        status: EAppUpdateStatus.verifyASC,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent,
      });

      await service.verifyASCFailed({
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      });
      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000 - 10_000);
      expect(await service.shouldResumeStalledDownload()).toBe('verifyASC');
      const reset = jest.spyOn(service, 'resetDownloadAttemptBudget');
      reset.mockClear();
      emitSpy.mockClear();
      await jest.advanceTimersByTimeAsync(10_000);
      expect(await service.shouldResumeStalledDownload()).toBeNull();
      expect(reset).not.toHaveBeenCalled();
      const infoAfterTimer = await service.getUpdateInfo();
      expect(infoAfterTimer.status).toBe(EAppUpdateStatus.verifyASCFailed);
      expect(infoAfterTimer.downloadedEvent).toEqual(downloadedEvent);
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        {
          decision: 'transferRecovery',
          recoveryId: expect.any(String),
          step: 'verifyASC',
        },
      );
      const request = emitSpy.mock.calls.find(
        ([name]) => name === EAppEventBusNames.StartAutoDownloadUpdate,
      )?.[1] as { recoveryId: string; step: 'verifyASC' };
      await jest.advanceTimersByTimeAsync(20_001);
      expect(
        await service.shouldResumeStalledDownload({
          ...request,
          recoveryId: 'expired',
        }),
      ).toBeNull();
      expect(await service.shouldResumeStalledDownload(request)).toBe(
        'verifyASC',
      );
      expect(reset).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(30_001);
      expect(await service.shouldResumeStalledDownload(request)).toBeNull();
      expect(reset).toHaveBeenCalledTimes(1);
      reset.mockRestore();
    } finally {
      emitSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  test('2-hour failed recovery timer on downloadPackageFailed publishes notify, charges budget, and emits StartAutoDownloadUpdate intent', async () => {
    jest.useFakeTimers();
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    try {
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '27',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full.zip',
          fileSize: 1024,
          sha256: 'a'.repeat(64),
          signature: 'full-sig',
        },
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.seamless,
        currentUpdateAttemptId: 'attempt-dl-1',
      });

      await service.downloadPackageFailed(
        {
          code: EUpdateErrorCode.networkError,
          step: 'download',
        },
        { attemptId: 'attempt-dl-1' },
      );
      emitSpy.mockClear();
      await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      const infoAfterTimer = await service.getUpdateInfo();
      expect(infoAfterTimer.status).toBe(EAppUpdateStatus.notify);
      expect(infoAfterTimer.updateError).toBeUndefined();
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.StartAutoDownloadUpdate,
        {
          decision: 'transferRecovery',
          intent: updateIntent(infoAfterTimer),
        },
      );
    } finally {
      emitSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  test('crash-restart convergence: 4 consecutive interrupted launches never deadlock with MachineFailure.Busy and jsBundle download exhaustion freezes across restarts', async () => {
    const {
      operationPolicy,
    } = require('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions');
    const oldNative = platformEnv.isNative;
    Object.assign(platformEnv, { isNative: true });
    try {
      // Simulate Process 1 killed mid-step during Launch.Startup AND Process 2 joining Process 1
      // and ALSO getting killed mid-step (leaving joined='dead-process-2' in MMKV).
      syncStorageBackingMap.set(
        'onekey_update_launch',
        JSON.stringify({
          policy: operationPolicy,
          id: 'dead-process-1',
          joined: 'dead-process-2',
          seed: 'Launch',
          command: 'Startup',
          status: 'active',
          data: { restarting: false },
          checkpoint: {
            policy: operationPolicy,
            state: 'Launch',
            event: 'Startup',
            step: 1,
            pending: true,
          },
        }),
      );
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '42',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/bundle-42.zip',
          fileSize: 1024,
          sha256: 'a'.repeat(64),
          signature: 'sig-42',
        },
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.seamless,
      });

      // Process 3: even if processPendingInstallTask throws unexpectedly, reconcileForeground recovers without Busy.
      const proc3 = createService();
      jest
        .spyOn(proc3, 'processPendingInstallTask')
        .mockRejectedValueOnce(new Error('bridge error'));
      await expect(proc3.reconcileForeground()).resolves.toMatchObject({
        latestVersion: '1.0.0',
        jsBundleVersion: '42',
      });

      // Simulate 3 exhausted download batches interleaved with 2-hour timer recoveries.
      // Batch 1 + Timer 1 + Batch 2 must NOT freeze early after 2 batches; Batch 3 freezes deterministically.
      const attemptKey = '1.0.0:42';
      for (let cycle = 1; cycle <= 3; cycle += 1) {
        const proc = createService();
        // eslint-disable-next-line no-await-in-loop
        expect(atomValue.ignoredTargets?.['1.0.0:42']).toBeUndefined();
        // eslint-disable-next-line no-await-in-loop
        expect(await proc.canDownloadCurrentTarget()).toBe(true);
        // eslint-disable-next-line no-await-in-loop
        await expect(
          proc.downloadPackage(undefined, `attempt-${cycle}`, true),
        ).resolves.toBe(true);
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await proc.recordDownloadAttempt({ targetKey: attemptKey });
        }
        // eslint-disable-next-line no-await-in-loop
        await proc.downloadPackageFailed(
          { code: EUpdateErrorCode.networkError, step: 'download' },
          { attemptId: `attempt-${cycle}`, terminal: true },
        );
        // Within the same session after 8-attempt exhaustion, AppState='active' resume is suppressed.
        // eslint-disable-next-line no-await-in-loop
        await expect(proc.shouldResumeStalledDownload()).resolves.toBeNull();
        if (cycle < 3) {
          // Firing the 2-hour recovery timer after Batch 1 and Batch 2 must NOT double-charge or freeze early!
          // eslint-disable-next-line no-await-in-loop
          await jest.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
          expect(atomValue.status).toBe(EAppUpdateStatus.notify);
          expect(atomValue.ignoredTargets?.['1.0.0:42']).toBeUndefined();
        }
      }

      // Process 4 after 3 full exhausted batches: target is deterministically frozen & ignored across restarts!
      const procAfterExhaustion = createService();
      expect(atomValue.ignoredTargets?.['1.0.0:42']?.reason).toBe(
        'DOWNLOAD_RETRY_EXHAUSTED',
      );
      expect((atomValue.freezeUntil ?? 0) > Date.now()).toBe(true);
      await expect(
        procAfterExhaustion.canDownloadCurrentTarget(),
      ).resolves.toBe(false);
      await expect(
        procAfterExhaustion.shouldResumeStalledDownload(),
      ).resolves.toBeNull();
      await expect(
        procAfterExhaustion.downloadPackage(undefined, 'attempt-4', true),
      ).resolves.toBe(false);

      // Verify restarted desktop auto-download respects user auto-download opt-out and resets to notify.
      Object.assign(platformEnv, { isNative: false, isDesktop: true });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { settingsPersistAtom } = require('../states/jotai/atoms') as {
        settingsPersistAtom: { get: jest.Mock };
      };
      settingsPersistAtom.get.mockResolvedValueOnce({
        enableAutoDownloadAppUpdate: false,
      });
      resetAtom({
        latestVersion: '2.5.0',
        downloadUrl: 'https://data.onekey.so/OneKey-2.5.0.zip',
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.silent,
      });
      const desktopProc = createService();
      await expect(
        desktopProc.downloadPackage(undefined, 'desktop-resume', true),
      ).resolves.toBe(false);
      expect(atomValue.status).toBe(EAppUpdateStatus.notify);
    } finally {
      Object.assign(platformEnv, { isNative: oldNative, isDesktop: false });
    }
  });

  test('devFetchBundlesForVersion and devSearchBundleByCommit preserve diff metadata returned by utility API', async () => {
    const diffSha = 'd'.repeat(64);
    const fullSha = 'e'.repeat(64);
    const prevVersion = platformEnv.version;
    (platformEnv as { version: string }).version = '6.9.0';
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      devSettingsPersistAtom,
    } = require('../states/jotai/atoms/devSettings');
    devSettingsPersistAtom.get.mockResolvedValue({
      enabled: true,
      settings: {},
    });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      appApiClient,
    } = require('@onekeyhq/shared/src/appApiClient/appApiClient');
    const mockBundleGet = jest.fn().mockResolvedValue({
      data: {
        code: 0,
        data: [
          {
            bundleVersion: '302',
            ciBundleVersion: '302',
            downloadUrl: 'https://cdn.onekey.so/qa-full.zip',
            sha256: fullSha,
            fileSize: 4096,
            diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
            diffSha256: diffSha,
            diffFileSize: 512,
            commitHash: 'acc25c9420',
            branch: 'feat/ota-incremental-update',
            prTitle: 'OTA diff',
            buildNumber: '2026121801',
          },
        ],
      },
    });
    const mockDevClient = {
      get: mockBundleGet,
      interceptors: { request: { use: jest.fn() } },
    };
    appApiClient.getBasicClient
      .mockResolvedValueOnce(mockDevClient)
      .mockResolvedValueOnce(mockDevClient);
    try {
      const bundles = await service.devFetchBundlesForVersion('6.9.0');
      expect(bundles).toHaveLength(1);
      expect(bundles[0]).toMatchObject({
        ciBundleVersion: '302',
        downloadUrl: 'https://cdn.onekey.so/qa-full.zip',
        sha256: fullSha,
        fileSize: 4096,
        diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
        diffSha256: diffSha,
        diffFileSize: 512,
      });

      const matches = await service.devSearchBundleByCommit('acc25c94');
      expect(matches).toHaveLength(1);
      expect(matches[0].bundle).toMatchObject({
        diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
        diffSha256: diffSha,
        diffFileSize: 512,
      });
    } finally {
      (platformEnv as { version: string | undefined }).version = prevVersion;
    }
  });

  test('fetchAppUpdateInfo reopens a DOWNLOAD_RETRY_EXHAUSTED target and resets attempt budget when server repairs or disables diff, while preserving BOOT_FAILED', async () => {
    const fullSha = 'a'.repeat(64);
    const oldDiffSha = 'b'.repeat(64);
    const fixedDiffSha = 'c'.repeat(64);
    const future = Date.now() + 3_600_000;
    const prevVersion = platformEnv.version;
    const prevBundleVersion = platformEnv.bundleVersion;
    (platformEnv as { version: string }).version = '1.0.0';
    (platformEnv as { bundleVersion: string }).bundleVersion = '50';

    try {
      // Exhaust attempt budget for 1.0.0:60 before simulating diff repair.
      for (let i = 0; i < 12; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await service.recordDownloadAttempt({ targetKey: '1.0.0:60' });
      }
      expect(
        (await service.getDownloadAttemptBudget({ targetKey: '1.0.0:60' }))
          .givenUp,
      ).toBe(true);

      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        status: EAppUpdateStatus.verifyASCFailed,
        updateStrategy: EUpdateStrategy.seamless,
        updateAt: 0,
        downloadRetryExhausted: true,
        freezeUntil: future,
        ignoredTargets: {
          '1.0.0:60': {
            reason: 'DOWNLOAD_RETRY_EXHAUSTED',
            createdAt: Date.now(),
            expiresAt: future,
          },
          '1.0.0:59': {
            reason: 'BOOT_FAILED',
            createdAt: Date.now(),
            expiresAt: future,
          },
        },
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip',
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '60',
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip',
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
      });

      const repairedRelease = {
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-fixed.zip',
          diffSha256: fixedDiffSha,
          diffSignature: 'diff-sig-fixed',
        },
      };
      jest
        .spyOn(service, 'fetchConfig')
        .mockResolvedValueOnce(repairedRelease)
        .mockResolvedValueOnce(repairedRelease);

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { BundleUpdate: mockedBundleUpdate } =
        require('@onekeyhq/shared/src/modules3rdParty/auto-update') as {
          BundleUpdate: { clearDownload: jest.Mock };
        };
      mockedBundleUpdate.clearDownload.mockClear();
      mockedBundleUpdate.clearDownload.mockRejectedValueOnce(
        new Error('cleanup failed'),
      );
      const blocked = await service.fetchAppUpdateInfo(true);
      expect(blocked.downloadRetryExhausted).toBe(true);
      expect(blocked.freezeUntil).toBe(future);
      expect(
        (await service.getDownloadAttemptBudget({ targetKey: '1.0.0:60' }))
          .givenUp,
      ).toBe(true);
      mockedBundleUpdate.clearDownload.mockClear();
      const reopened = await service.fetchAppUpdateInfo(true);
      expect(reopened.status).toBe(EAppUpdateStatus.notify);
      expect(mockedBundleUpdate.clearDownload).toHaveBeenCalledTimes(1);
      expect(reopened.downloadRetryExhausted).toBeUndefined();
      expect(reopened.freezeUntil).toBeUndefined();
      expect(reopened.ignoredTargets?.['1.0.0:60']).toBeUndefined();
      expect(reopened.ignoredTargets?.['1.0.0:59']?.reason).toBe('BOOT_FAILED');
      expect(
        (await service.getDownloadAttemptBudget({ targetKey: '1.0.0:60' }))
          .givenUp,
      ).toBe(false);

      // An unrelated install-retry freeze (without DOWNLOAD_RETRY_EXHAUSTED)
      // must NOT be cleared by a diff metadata change.
      resetAtom({
        ...reopened,
        status: EAppUpdateStatus.verifyASCFailed,
        freezeUntil: future,
        ignoredTargets: {
          '1.0.0:59': {
            reason: 'INSTALL_RETRY_EXHAUSTED',
            createdAt: Date.now(),
            expiresAt: future,
          },
        },
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
        },
      });
      const keptInstallFreeze = await service.fetchAppUpdateInfo(true);
      expect(keptInstallFreeze.status).toBe(EAppUpdateStatus.verifyASCFailed);
      expect(keptInstallFreeze.freezeUntil).toBe(future);
      expect(keptInstallFreeze.ignoredTargets?.['1.0.0:59']?.reason).toBe(
        'INSTALL_RETRY_EXHAUSTED',
      );

      // BOOT_FAILED on the same target must NEVER be cleared by a diff repair.
      resetAtom({
        ...reopened,
        status: EAppUpdateStatus.verifyASCFailed,
        ignoredTargets: {
          '1.0.0:60': {
            reason: 'BOOT_FAILED',
            createdAt: Date.now(),
            expiresAt: future,
          },
        },
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
        },
      });

      const stillBlocked = await service.fetchAppUpdateInfo(true);
      expect(stillBlocked.status).toBe(EAppUpdateStatus.verifyASCFailed);
      expect(stillBlocked.ignoredTargets?.['1.0.0:60']?.reason).toBe(
        'BOOT_FAILED',
      );

      // An active in-flight download for the same bundle must NOT have its
      // artifacts cleared when a diff repair arrives concurrently.
      resetAtom({
        ...reopened,
        status: EAppUpdateStatus.downloadPackage,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip',
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
      });
      mockedBundleUpdate.clearDownload.mockClear();
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-fixed.zip',
          diffSha256: fixedDiffSha,
          diffSignature: 'diff-sig-fixed',
        },
      });
      const inFlightAfterRefresh = await service.fetchAppUpdateInfo(true);
      expect(inFlightAfterRefresh.status).toBe(
        EAppUpdateStatus.downloadPackage,
      );
      expect(mockedBundleUpdate.clearDownload).not.toHaveBeenCalled();
      // Preserve the attempted diff identity while the transfer is in flight
      // so a subsequent download failure still detects the server's diff repair.
      expect(inFlightAfterRefresh.jsBundle?.diffSha256).toBe(oldDiffSha);
      expect(inFlightAfterRefresh.jsBundle?.diffSignature).toBe('diff-sig-old');

      // Once the original transfer fails without producing downloadedEvent,
      // the next check against the repaired diff metadata must reopen to notify.
      resetAtom({
        ...inFlightAfterRefresh,
        status: EAppUpdateStatus.downloadPackageFailed,
        downloadedEvent: undefined,
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-fixed.zip',
          diffSha256: fixedDiffSha,
          diffSignature: 'diff-sig-fixed',
        },
      });
      const reopenedAfterInFlightFail = await service.fetchAppUpdateInfo(true);
      expect(reopenedAfterInFlightFail.status).toBe(EAppUpdateStatus.notify);
      expect(reopenedAfterInFlightFail.jsBundle?.diffSha256).toBe(fixedDiffSha);
      expect(reopenedAfterInFlightFail.jsBundle?.diffSignature).toBe(
        'diff-sig-fixed',
      );
    } finally {
      (platformEnv as { version: string | undefined }).version = prevVersion;
      (platformEnv as { bundleVersion: string | undefined }).bundleVersion =
        prevBundleVersion;
    }
  });

  test('refreshDownloadUrlForRetry adopts same-target diff replacement or disablement during active download and verifyASC while ordinary polling preserves identity', async () => {
    const prevVersion = platformEnv.version;
    const prevBundleVersion = platformEnv.bundleVersion;
    const fullSha = 'a'.repeat(64);
    const oldDiffSha = 'b'.repeat(64);
    const fixedDiffSha = 'c'.repeat(64);
    try {
      (platformEnv as { version: string | undefined }).version = '1.0.0';
      (platformEnv as { bundleVersion: string | undefined }).bundleVersion =
        '59';

      // 1. Active downloadPackage + server replaces diff metadata:
      // explicit retry refresh must return the replacement diff and keep status.
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=old',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip?sig=old',
          diffFileSize: 512,
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=fresh',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-fixed.zip?sig=fresh',
          diffFileSize: 640,
          diffSha256: fixedDiffSha,
          diffSignature: 'diff-sig-fixed',
        },
      });
      const replaced = await service.refreshDownloadUrlForRetry();
      expect(replaced).toMatchObject({
        refreshed: true,
        jsBundleDownloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=fresh',
        jsBundleDiffDownloadUrl:
          'https://cdn.onekey.so/diff-60-fixed.zip?sig=fresh',
        jsBundleDiffFileSize: 640,
        jsBundleDiffSha256: fixedDiffSha,
        jsBundleDiffSignature: 'diff-sig-fixed',
      });
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      // 2. Active downloadPackage + server disables diff with unchanged full URL:
      // explicit retry refresh must report refreshed=true so retry switches to full.
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=fresh',
          sha256: fullSha,
          signature: 'full-sig',
        },
      });
      const disabled = await service.refreshDownloadUrlForRetry();
      expect(disabled.refreshed).toBe(true);
      expect(disabled.jsBundleDownloadUrl).toBe(
        'https://cdn.onekey.so/full-60.zip?sig=fresh',
      );
      expect(disabled.jsBundleDiffDownloadUrl).toBeUndefined();
      expect(atomValue.status).toBe(EAppUpdateStatus.downloadPackage);

      // 3. Active verifyASC + server disables diff and re-signs full-bundle URL:
      // explicit retry refresh must surface the fresh full URL while preserving
      // verifyASC status and downloadedEvent's attempted diff identity.
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        status: EAppUpdateStatus.verifyASC,
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=expired',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip?sig=expired',
          diffFileSize: 512,
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '60',
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=expired',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip?sig=expired',
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        } as any,
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=resigned',
          sha256: fullSha,
          signature: 'full-sig',
        },
      });
      const verifyRefreshed = await service.refreshDownloadUrlForRetry();
      expect(verifyRefreshed.refreshed).toBe(true);
      expect(verifyRefreshed.jsBundleDownloadUrl).toBe(
        'https://cdn.onekey.so/full-60.zip?sig=resigned',
      );
      expect(verifyRefreshed.jsBundleDiffDownloadUrl).toBeUndefined();
      expect(atomValue.status).toBe(EAppUpdateStatus.verifyASC);
      expect(atomValue.downloadedEvent?.diffSha256).toBe(oldDiffSha);

      // 4. Subsequent ordinary poll during active download still preserves diff
      // identity (flag did not leak) and different-target retry still refuses.
      resetAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        status: EAppUpdateStatus.downloadPackage,
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=old',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-old.zip?sig=old',
          diffSha256: oldDiffSha,
          diffSignature: 'diff-sig-old',
        },
      });
      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '60',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip?sig=other',
          sha256: fullSha,
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff-60-fixed.zip?sig=other',
          diffSha256: fixedDiffSha,
          diffSignature: 'diff-sig-fixed',
        },
      });
      const ordinaryPoll = await service.fetchAppUpdateInfo(true);
      expect(ordinaryPoll.jsBundle?.diffSha256).toBe(oldDiffSha);

      jest.spyOn(service, 'fetchConfig').mockResolvedValueOnce({
        version: '1.0.0',
        jsBundleVersion: '61',
        updateStrategy: EUpdateStrategy.seamless,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-61.zip?sig=new',
          sha256: 'd'.repeat(64),
          signature: 'full-sig-61',
        },
      });
      const differentTarget = await service.refreshDownloadUrlForRetry();
      expect(differentTarget.refreshed).toBe(false);
      expect(atomValue.jsBundleVersion).toBe('60');
    } finally {
      (platformEnv as { version: string | undefined }).version = prevVersion;
      (platformEnv as { bundleVersion: string | undefined }).bundleVersion =
        prevBundleVersion;
    }
  });
});
