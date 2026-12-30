import { OneKeyLocalError } from '../../errors';

import {
  DIRECT_INSTALL_ATTRIBUTION_SOURCE,
  DIRECT_INSTALL_STORAGE_KEY,
  DIRECT_INSTALL_UTM_MEDIUM,
  DIRECT_INSTALL_UTM_SOURCE,
  MAX_DIRECT_INSTALL_AGE_MS,
  MAX_DIRECT_INSTALL_CLOCK_SKEW_MS,
  evaluateAndroidApkDirectFreshInstall,
  getDirectInstallChannel,
  reportDirectInstallAttribution,
  retryPendingDirectInstallAttribution,
} from './directInstall';

import type { IDirectInstallAttributionSource } from './directInstall';

const mockStorage = new Map<string, string>();
const mockWhenInitialized = jest.fn(async () => {});
const mockReportDirectInstallAttribution = jest.fn(async () => {});
const mockIsMaskingDataSync = jest.fn(() => false);
const mockGetRuntimeStateSync = jest.fn(() => 'inactive');

jest.mock('../../storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
  },
}));

jest.mock('../../analytics', () => ({
  analytics: {
    whenInitialized: (...args: unknown[]) =>
      mockWhenInitialized(...(args as [])),
  },
}));

jest.mock('../../logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        reportDirectInstallAttribution: (...args: unknown[]) =>
          mockReportDirectInstallAttribution(...(args as [])),
      },
    },
  },
}));

jest.mock('../../travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: (...args: unknown[]) =>
      mockIsMaskingDataSync(...(args as [])),
    getRuntimeStateSync: (...args: unknown[]) =>
      mockGetRuntimeStateSync(...(args as [])),
  },
}));

const BASE_TIME = new Date('2026-10-01T00:00:00.000Z').getTime();

function createSource(
  overrides: Partial<IDirectInstallAttributionSource> = {},
): IDirectInstallAttributionSource {
  return {
    channel: 'macosARM',
    evaluateFreshInstall: jest.fn(async () => ({
      eligible: true as const,
      installedAt: BASE_TIME,
    })),
    now: () => BASE_TIME + 1000,
    generateId: () => 'uuid-1',
    ...overrides,
  };
}

describe('getDirectInstallChannel', () => {
  it('resolves non-store desktop and Android APK main-thread channels', () => {
    expect(getDirectInstallChannel({ appChannel: 'win' })).toBe('win');
    expect(getDirectInstallChannel({ appChannel: 'macosARM' })).toBe(
      'macosARM',
    );
    expect(getDirectInstallChannel({ appChannel: 'macosX86' })).toBe(
      'macosX86',
    );
    expect(
      getDirectInstallChannel({
        appChannel: 'apk',
        isNative: true,
        isNativeMainThread: true,
      }),
    ).toBe('apk');
  });

  it('excludes store builds, Linux, iOS, Web, Extension, background thread, and E2E', () => {
    for (const env of [
      { appChannel: 'winStore' },
      { appChannel: 'macosStore' },
      { appChannel: 'linux' },
      { appChannel: 'googlePlay', isNative: true, isNativeMainThread: true },
      { appChannel: 'huaweiStore', isNative: true, isNativeMainThread: true },
      { appChannel: 'phone', isNative: true, isNativeMainThread: true },
      { appChannel: 'chrome' },
      { appChannel: undefined },
      { appChannel: 'apk', isNative: true, isNativeMainThread: false },
      { appChannel: 'win', isE2E: true },
    ]) {
      expect(getDirectInstallChannel(env as never)).toBeUndefined();
    }
  });
});

describe('evaluateAndroidApkDirectFreshInstall', () => {
  function baseParams() {
    const t = new Date(BASE_TIME);
    return {
      getInstallationTime: jest.fn(async () => t),
      getLastUpdateTime: jest.fn(async () => t),
      isFirstLaunchFn: jest.fn(() => true),
      getInstallerPackageName: jest.fn(() => 'other'),
      getActiveOtaBundlePath: jest.fn(async () => ''),
      getBuiltinBundleVersion: jest.fn(async () => '9197881'),
      currentBundleVersion: '9197881',
      hasFirstLaunchResetMarker: jest.fn(async () => false),
      isDev: false,
    };
  }

  it('accepts a fresh builtin APK install when timestamps match and native first launch is true', async () => {
    await expect(
      evaluateAndroidApkDirectFreshInstall(baseParams()),
    ).resolves.toEqual({ eligible: true, installedAt: BASE_TIME });
  });

  it('rejects store installers, OTA bundles, version mismatches, reset markers, non-first-launch, and updates', async () => {
    const cases = [
      { getInstallerPackageName: () => 'playStore' },
      { getInstallerPackageName: () => 'huaweiAppGallery' },
      { getActiveOtaBundlePath: async () => '/ota/index.android.bundle' },
      { getBuiltinBundleVersion: async () => '0' },
      { getBuiltinBundleVersion: async () => '9197000' },
      { currentBundleVersion: '' },
      { hasFirstLaunchResetMarker: async () => true },
      {
        hasFirstLaunchResetMarker: async () => {
          throw new OneKeyLocalError('fs error');
        },
      },
      { isFirstLaunchFn: () => false },
      {
        isFirstLaunchFn: () => {
          throw new OneKeyLocalError('legacy native');
        },
      },
      { getLastUpdateTime: async () => new Date(BASE_TIME + 1000) },
      { getLastUpdateTime: async () => new Date(BASE_TIME - 1000) },
    ];

    for (const override of cases) {
      await expect(
        evaluateAndroidApkDirectFreshInstall({ ...baseParams(), ...override }),
      ).resolves.toEqual({ eligible: false });
    }
  });
});

describe('directInstall attribution state machine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockIsMaskingDataSync.mockReturnValue(false);
    mockGetRuntimeStateSync.mockReturnValue('inactive');
    mockReportDirectInstallAttribution.mockResolvedValue(undefined);
  });

  it('persists pending before sending, reports once with dedupe fields, and settles as reported', async () => {
    const source = createSource();
    mockReportDirectInstallAttribution.mockImplementationOnce(async () => {
      expect(JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!)).toEqual({
        schemaVersion: 1,
        status: 'pending',
        channel: 'macosARM',
        installedAt: BASE_TIME,
        insertId: 'direct_install:uuid-1',
      });
    });

    await reportDirectInstallAttribution(source);

    expect(mockWhenInitialized).toHaveBeenCalledTimes(1);
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledWith({
      utmSource: DIRECT_INSTALL_UTM_SOURCE,
      utmMedium: DIRECT_INSTALL_UTM_MEDIUM,
      attributionSource: DIRECT_INSTALL_ATTRIBUTION_SOURCE,
      installChannel: 'macosARM',
      $insertId: 'direct_install:uuid-1',
      $timestamp: BASE_TIME,
    });
    expect(JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!)).toEqual({
      schemaVersion: 1,
      status: 'reported',
      channel: 'macosARM',
    });

    // Subsequent launches do not re-evaluate or resend
    await reportDirectInstallAttribution(source);
    expect(source.evaluateFreshInstall).toHaveBeenCalledTimes(1);
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(1);
  });

  it('retries durable pending record across restarts/foreground with identical $insertId and $timestamp', async () => {
    mockReportDirectInstallAttribution
      .mockRejectedValueOnce(new OneKeyLocalError('offline'))
      .mockResolvedValueOnce(undefined);

    await expect(
      reportDirectInstallAttribution(createSource({ channel: 'win' })),
    ).rejects.toThrow('offline');

    // Next launch / foreground: first-launch signal is now false, but pending record still retries
    await retryPendingDirectInstallAttribution(
      createSource({
        channel: 'win',
        evaluateFreshInstall: jest.fn(async () => ({
          eligible: false as const,
        })),
        now: () => BASE_TIME + 60_000,
      }),
    );

    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(2);
    expect(mockReportDirectInstallAttribution.mock.calls[1]).toEqual(
      mockReportDirectInstallAttribution.mock.calls[0],
    );
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!).status,
    ).toBe('reported');
  });

  it('blocks both fresh evaluation and pending retries when post-reset suppression is active or unreadable', async () => {
    // 1. Fresh evaluation suppressed
    await reportDirectInstallAttribution(
      createSource({ hasPostResetSuppression: async () => true }),
    );
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!).status,
    ).toBe('skipped');

    // 2. Existing pending record from an interrupted reset is also blocked and settled as skipped
    mockStorage.set(
      DIRECT_INSTALL_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        status: 'pending',
        channel: 'apk',
        installedAt: BASE_TIME,
        insertId: 'direct_install:pre-reset-id',
      }),
    );
    await retryPendingDirectInstallAttribution(
      createSource({
        channel: 'apk',
        hasPostResetSuppression: async () => true,
      }),
    );
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!).status,
    ).toBe('skipped');

    // 3. Unreadable suppression storage fails closed without sending
    mockStorage.set(
      DIRECT_INSTALL_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        status: 'pending',
        channel: 'apk',
        installedAt: BASE_TIME,
        insertId: 'direct_install:pre-reset-id',
      }),
    );
    await retryPendingDirectInstallAttribution(
      createSource({
        channel: 'apk',
        hasPostResetSuppression: async () => {
          throw new OneKeyLocalError('storage error');
        },
      }),
    );
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
  });

  it('skips without settling under Travel Mode (including transition-recovery), settles expired/ineligible installs as skipped, and fails closed on corruption', async () => {
    mockIsMaskingDataSync.mockReturnValueOnce(true);
    await reportDirectInstallAttribution(createSource());
    expect(mockStorage.size).toBe(0);

    mockGetRuntimeStateSync.mockReturnValueOnce('transition-recovery');
    await reportDirectInstallAttribution(createSource());
    expect(mockStorage.size).toBe(0);

    // Also blocks delivery if Travel Mode transition starts mid-evaluation
    await reportDirectInstallAttribution(
      createSource({
        evaluateFreshInstall: async () => {
          mockGetRuntimeStateSync.mockReturnValue('transition-recovery');
          return { eligible: true, installedAt: BASE_TIME };
        },
      }),
    );
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    mockGetRuntimeStateSync.mockReturnValue('inactive');
    mockStorage.clear();

    // Expired (>7d) or future clock skew (>1h) settles as skipped
    for (const installedAt of [
      BASE_TIME - MAX_DIRECT_INSTALL_AGE_MS - 1000,
      BASE_TIME + MAX_DIRECT_INSTALL_CLOCK_SKEW_MS + 60_000,
    ]) {
      mockStorage.clear();
      await reportDirectInstallAttribution(
        createSource({
          evaluateFreshInstall: async () => ({ eligible: true, installedAt }),
          now: () => BASE_TIME,
        }),
      );
      expect(
        JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!).status,
      ).toBe('skipped');
    }

    // Corrupted storage fails closed without sending
    mockStorage.set(DIRECT_INSTALL_STORAGE_KEY, '{corrupt');
    await reportDirectInstallAttribution(createSource());
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
  });

  it('ignores pending-only retry when empty, and drains a queued retry after an in-flight failure', async () => {
    await retryPendingDirectInstallAttribution(createSource());
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(mockStorage.size).toBe(0);

    let rejectFirst!: (err: Error) => void;
    mockReportDirectInstallAttribution
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    const source = createSource();
    const p1 = reportDirectInstallAttribution(source);
    await new Promise((r) => setTimeout(r, 0));
    const p2 = retryPendingDirectInstallAttribution(source);
    rejectFirst(new OneKeyLocalError('transient offline'));
    await Promise.all([p1, p2]);

    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(mockStorage.get(DIRECT_INSTALL_STORAGE_KEY)!).status,
    ).toBe('reported');
  });
});
