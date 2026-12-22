import { OneKeyLocalError } from '../../errors';
import appStorage from '../../storage/appStorage';

import {
  DIRECT_INSTALL_ATTRIBUTION_SOURCE,
  DIRECT_INSTALL_STORAGE_KEY,
  DIRECT_INSTALL_UTM_MEDIUM,
  DIRECT_INSTALL_UTM_SOURCE,
  MAX_DIRECT_INSTALL_AGE_MS,
  MAX_DIRECT_INSTALL_CLOCK_SKEW_MS,
  evaluateAndroidApkDirectFreshInstall,
  reportDirectInstallAttribution,
  resolveDirectInstallChannel,
  retryPendingDirectInstallAttribution,
} from './directInstall';

import type { IDirectInstallAttributionSource } from './directInstall';

jest.mock('../../analytics', () => ({
  analytics: {
    whenInitialized: jest.fn(async () => {}),
  },
}));

jest.mock('../../logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        reportDirectInstallAttribution: jest.fn(async () => {}),
      },
    },
  },
}));

jest.mock('../../storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const mockStorage = new Map<string, string>();
const getItemMock = jest.mocked(appStorage.getItem);
const setItemMock = jest.mocked(appStorage.setItem);

function createSource(
  overrides: Partial<IDirectInstallAttributionSource> = {},
): IDirectInstallAttributionSource {
  return {
    channel: 'macosARM',
    evaluateFreshInstall: jest.fn(async () => ({
      eligible: true as const,
      installedAt: 1_760_000_000_000,
    })),
    hasPostResetSuppression: jest.fn(async () => false),
    now: () => 1_760_000_005_000,
    generateId: jest.fn(() => 'uuid-1'),
    isMasked: jest.fn(() => false),
    sendReport: jest.fn(async () => {}),
    ...overrides,
  };
}

describe('resolveDirectInstallChannel', () => {
  it('resolves non-store desktop Win, Mac ARM, Mac x86, and Android APK main thread', () => {
    expect(
      resolveDirectInstallChannel({
        isDesktopWin: true,
        isDesktopWinMsStore: false,
        isDesktopStore: false,
        appChannel: 'win',
      }),
    ).toBe('win');
    expect(
      resolveDirectInstallChannel({
        isDesktopMac: true,
        isDesktopMacArm64: true,
        isMas: false,
        isDesktopStore: false,
        appChannel: 'macosARM',
      }),
    ).toBe('macosARM');
    expect(
      resolveDirectInstallChannel({
        isDesktopMac: true,
        isDesktopMacArm64: false,
        isMas: false,
        isDesktopStore: false,
        appChannel: 'macosX86',
      }),
    ).toBe('macosX86');
    expect(
      resolveDirectInstallChannel({
        isNativeAndroid: true,
        isNativeAndroidGooglePlay: false,
        isNativeAndroidHuawei: false,
        isNativeMainThread: true,
        appChannel: 'apk',
      }),
    ).toBe('apk');
  });

  it('excludes store builds, Linux, iOS, Web, Extension, background thread, E2E, and mismatched channels', () => {
    expect(
      resolveDirectInstallChannel({
        isDesktopWin: true,
        isDesktopWinMsStore: true,
        isDesktopStore: true,
        appChannel: 'winStore',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isDesktopMac: true,
        isDesktopMacArm64: true,
        isMas: true,
        isDesktopStore: true,
        appChannel: 'macosStore',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isDesktopStore: false,
        appChannel: 'linux',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isNativeAndroid: true,
        isNativeAndroidGooglePlay: true,
        isNativeMainThread: true,
        appChannel: 'googlePlay',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isNativeAndroid: true,
        isNativeAndroidHuawei: true,
        isNativeMainThread: true,
        appChannel: 'huaweiStore',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isNativeAndroid: true,
        isNativeMainThread: false,
        appChannel: 'apk',
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isDesktopWin: true,
        isDesktopStore: false,
        isE2E: true,
      }),
    ).toBeUndefined();
    expect(
      resolveDirectInstallChannel({
        isDesktopWin: true,
        isDesktopStore: false,
        appChannel: 'winStore',
      }),
    ).toBeUndefined();
  });
});

describe('evaluateAndroidApkDirectFreshInstall', () => {
  const defaultBuiltinBundleOptions = {
    getActiveOtaBundlePath: async () => '',
    getBuiltinBundleVersion: async () => '9197881',
    currentBundleVersion: '9197881',
    hasFirstLaunchResetMarker: async () => false,
    isDev: false,
  };

  it('accepts a fresh direct APK install running its builtin bundle when timestamps match and native first launch is true', async () => {
    const t = new Date('2026-10-01T00:00:00.000Z');
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t,
        getLastUpdateTime: async () => new Date(t.getTime()),
        isFirstLaunchFn: () => true,
        getInstallerPackageName: () => 'other',
      }),
    ).resolves.toEqual({ eligible: true, installedAt: t.getTime() });
  });

  it('rejects APK upgrades, pre-feature Android Reset + OTA, active OTA bundles, residual reset marker, legacy shells, and store installers', async () => {
    const t1 = new Date('2026-10-01T00:00:00.000Z');
    const t2 = new Date('2026-10-02T00:00:00.000Z');
    const t0 = new Date('2026-09-20T00:00:00.000Z');

    // Pre-feature Android Reset followed by OTA: even with isFirstLaunch=true
    // and matching install timestamps, active OTA bundle path fails closed.
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getActiveOtaBundlePath: async () =>
          '/data/user/0/so.onekey.app.wallet/files/bundles/9199999/main.bundle',
      }),
    ).resolves.toEqual({ eligible: false });

    // Bundle version mismatch between running JS and APK builtin version -> fail closed.
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getBuiltinBundleVersion: async () => '9000000',
        currentBundleVersion: '9197881',
      }),
    ).resolves.toEqual({ eligible: false });

    // Empty, '0', or missing current bundle version on non-dev build -> fail closed.
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getBuiltinBundleVersion: async () => '',
        isDev: false,
      }),
    ).resolves.toEqual({ eligible: false });

    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getBuiltinBundleVersion: async () => '0',
        isDev: false,
      }),
    ).resolves.toEqual({ eligible: false });

    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        currentBundleVersion: '',
        isDev: false,
      }),
    ).resolves.toEqual({ eligible: false });

    // Residual .onekey_first_launch_reset marker (same-process reload / interrupted restart) -> fail closed.
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        hasFirstLaunchResetMarker: async () => true,
      }),
    ).resolves.toEqual({ eligible: false });

    // BundleUpdate / RNFS read errors -> fail closed.
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getActiveOtaBundlePath: async () => {
          throw new OneKeyLocalError('bundle probe unavailable');
        },
      }),
    ).resolves.toEqual({ eligible: false });

    // APK upgrade (lastUpdateTime > firstInstallTime)
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t2,
        isFirstLaunchFn: () => true,
      }),
    ).resolves.toEqual({ eligible: false });

    // APK upgrade with backward clock skew (lastUpdateTime < firstInstallTime)
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t0,
        isFirstLaunchFn: () => true,
      }),
    ).resolves.toEqual({ eligible: false });

    // Existing install receiving OTA (isFirstLaunch === false)
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => false,
      }),
    ).resolves.toEqual({ eligible: false });

    // Legacy native host without native isFirstLaunch -> fail closed
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => {
          throw new TypeError('isFirstLaunch is not a function');
        },
      }),
    ).resolves.toEqual({ eligible: false });

    // Store installer package guard
    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getInstallerPackageName: () => 'playStore',
      }),
    ).resolves.toEqual({ eligible: false });

    await expect(
      evaluateAndroidApkDirectFreshInstall({
        ...defaultBuiltinBundleOptions,
        getInstallationTime: async () => t1,
        getLastUpdateTime: async () => t1,
        isFirstLaunchFn: () => true,
        getInstallerPackageName: () => 'huaweiAppGallery',
      }),
    ).resolves.toEqual({ eligible: false });
  });
});

describe('direct install attribution state machine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    getItemMock.mockImplementation(async (key) => mockStorage.get(key) ?? null);
    setItemMock.mockImplementation(async (key, value) => {
      mockStorage.set(key, value);
    });
  });

  it('persists pending before sending, reports once with dedupe transport fields, and settles as reported', async () => {
    const storageAtSend: string[] = [];
    const sendReport = jest.fn(async () => {
      storageAtSend.push(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '');
    });
    const source = createSource({ channel: 'win', sendReport });

    await reportDirectInstallAttribution(source);

    expect(storageAtSend).toHaveLength(1);
    expect(JSON.parse(storageAtSend[0])).toEqual({
      schemaVersion: 1,
      status: 'pending',
      channel: 'win',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:uuid-1',
    });

    expect(sendReport).toHaveBeenCalledTimes(1);
    expect(sendReport).toHaveBeenCalledWith({
      utmSource: DIRECT_INSTALL_UTM_SOURCE,
      utmMedium: DIRECT_INSTALL_UTM_MEDIUM,
      attributionSource: DIRECT_INSTALL_ATTRIBUTION_SOURCE,
      installChannel: 'win',
      $insertId: 'direct_install:uuid-1',
      $timestamp: 1_760_000_000_000,
    });

    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'reported',
      channel: 'win',
    });

    // Repeated launches do not re-evaluate or re-send.
    const repeatSource = createSource({ channel: 'win' });
    await reportDirectInstallAttribution(repeatSource);
    expect(repeatSource.hasPostResetSuppression).not.toHaveBeenCalled();
    expect(repeatSource.evaluateFreshInstall).not.toHaveBeenCalled();
    expect(repeatSource.sendReport).not.toHaveBeenCalled();
  });

  it('retries durable pending record across restarts and foreground resume with identical $insertId and $timestamp', async () => {
    const sendReport = jest
      .fn<Promise<void>, [unknown]>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);

    // Launch #1 fails network after persisting pending.
    const launch1 = createSource({
      channel: 'apk',
      sendReport,
      generateId: () => 'stable-id-1',
    });
    await expect(reportDirectInstallAttribution(launch1)).rejects.toThrow(
      'offline',
    );
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'pending',
      channel: 'apk',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:stable-id-1',
    });

    // Foreground resume / Launch #2: isFirstLaunch is now false, but pending retries cleanly.
    const evaluateLaunch2 = jest.fn(async () => ({ eligible: false as const }));
    const launch2 = createSource({
      channel: 'apk',
      evaluateFreshInstall: evaluateLaunch2,
      generateId: () => 'different-id-unused',
      sendReport,
    });
    await retryPendingDirectInstallAttribution(launch2);

    expect(evaluateLaunch2).not.toHaveBeenCalled();
    expect(sendReport).toHaveBeenCalledTimes(2);
    expect(sendReport.mock.calls[1][0]).toEqual(sendReport.mock.calls[0][0]);
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'reported',
      channel: 'apk',
    });
  });

  it('suppresses attribution after app reset and never counts reset as a fresh install', async () => {
    const source = createSource({
      channel: 'macosARM',
      hasPostResetSuppression: jest.fn(async () => true),
    });

    await reportDirectInstallAttribution(source);

    expect(source.evaluateFreshInstall).not.toHaveBeenCalled();
    expect(source.sendReport).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'macosARM',
    });
  });

  it('reports again as a genuine new installation after clean OS uninstall and reinstall', async () => {
    const install1 = createSource({
      channel: 'apk',
      generateId: () => 'install-1',
    });
    await reportDirectInstallAttribution(install1);
    expect(install1.sendReport).toHaveBeenCalledTimes(1);

    // OS uninstall wipes all app data.
    mockStorage.clear();

    const install2 = createSource({
      channel: 'apk',
      generateId: () => 'install-2',
    });
    await reportDirectInstallAttribution(install2);
    expect(install2.sendReport).toHaveBeenCalledTimes(1);
    expect(install2.sendReport).toHaveBeenCalledWith(
      expect.objectContaining({
        $insertId: 'direct_install:install-2',
      }),
    );
  });

  it('skips without settling when Travel Mode is masking data', async () => {
    const maskedSource = createSource({
      channel: 'apk',
      isMasked: () => true,
    });
    await reportDirectInstallAttribution(maskedSource);

    expect(maskedSource.hasPostResetSuppression).not.toHaveBeenCalled();
    expect(maskedSource.evaluateFreshInstall).not.toHaveBeenCalled();
    expect(maskedSource.sendReport).not.toHaveBeenCalled();
    expect(mockStorage.has(DIRECT_INSTALL_STORAGE_KEY)).toBe(false);
  });

  it('settles existing or expired installs as skipped without sending', async () => {
    // Ineligible (upgrade / legacy install)
    const upgradeSource = createSource({
      channel: 'macosX86',
      evaluateFreshInstall: async () => ({ eligible: false }),
    });
    await reportDirectInstallAttribution(upgradeSource);
    expect(upgradeSource.sendReport).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'macosX86',
    });

    // Pending record past 7-day retry window
    mockStorage.set(
      DIRECT_INSTALL_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        status: 'pending',
        channel: 'apk',
        installedAt: 1_760_000_000_000 - MAX_DIRECT_INSTALL_AGE_MS - 1000,
        insertId: 'direct_install:expired',
      }),
    );
    const expiredSource = createSource({
      channel: 'apk',
      now: () => 1_760_000_000_000,
    });
    await reportDirectInstallAttribution(expiredSource);
    expect(expiredSource.sendReport).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'apk',
    });

    // Future-skewed install timestamp > 1 hour ahead
    mockStorage.clear();
    const futureSource = createSource({
      channel: 'apk',
      now: () => 1_760_000_000_000,
      evaluateFreshInstall: async () => ({
        eligible: true,
        installedAt:
          1_760_000_000_000 + MAX_DIRECT_INSTALL_CLOCK_SKEW_MS + 1000,
      }),
    });
    await reportDirectInstallAttribution(futureSource);
    expect(futureSource.sendReport).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'apk',
    });
  });

  it('fails closed on storage corruption, reset-check error, or evaluator error without inflating', async () => {
    mockStorage.set(DIRECT_INSTALL_STORAGE_KEY, '{not-valid-json');
    const corruptedSource = createSource();
    await reportDirectInstallAttribution(corruptedSource);
    expect(corruptedSource.sendReport).not.toHaveBeenCalled();
    expect(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)).toBe('{not-valid-json');

    mockStorage.clear();
    const resetErrSource = createSource({
      hasPostResetSuppression: async () => {
        throw new OneKeyLocalError('idb unavailable');
      },
    });
    await reportDirectInstallAttribution(resetErrSource);
    expect(resetErrSource.sendReport).not.toHaveBeenCalled();
    expect(mockStorage.has(DIRECT_INSTALL_STORAGE_KEY)).toBe(false);

    const evalErrSource = createSource({
      evaluateFreshInstall: async () => {
        throw new OneKeyLocalError('ipc failed');
      },
    });
    await reportDirectInstallAttribution(evalErrSource);
    expect(evalErrSource.sendReport).not.toHaveBeenCalled();
    expect(mockStorage.has(DIRECT_INSTALL_STORAGE_KEY)).toBe(false);
  });

  it('coalesces concurrent calls into a single in-flight delivery and ignores pending-only retry when storage is empty', async () => {
    const emptyRetrySource = createSource();
    await retryPendingDirectInstallAttribution(emptyRetrySource);
    expect(emptyRetrySource.hasPostResetSuppression).not.toHaveBeenCalled();
    expect(emptyRetrySource.evaluateFreshInstall).not.toHaveBeenCalled();
    expect(emptyRetrySource.sendReport).not.toHaveBeenCalled();

    let releaseSend!: () => void;
    const sendReport = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseSend = resolve;
        }),
    );
    const source = createSource({ sendReport });
    const first = reportDirectInstallAttribution(source);
    const second = retryPendingDirectInstallAttribution(source);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseSend();
    await Promise.all([first, second]);

    expect(sendReport).toHaveBeenCalledTimes(1);

    // If a pending-only retry is in flight on empty storage when a full report arrives,
    // the full report runs right after rather than being dropped.
    mockStorage.clear();
    let releaseRead!: (v: string | null) => void;
    getItemMock.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          releaseRead = resolve;
        }),
    );
    const queuedSource = createSource({ channel: 'apk' });
    const retryPromise = retryPendingDirectInstallAttribution(queuedSource);
    const reportPromise = reportDirectInstallAttribution(queuedSource);
    releaseRead(null);
    await Promise.all([retryPromise, reportPromise]);
    expect(queuedSource.sendReport).toHaveBeenCalledTimes(1);
  });
});
