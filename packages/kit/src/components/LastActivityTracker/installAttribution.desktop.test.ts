import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

const mockPlatformEnv = {
  appChannel: 'macosARM' as string | undefined,
  isDesktopMac: true,
  isDesktopMacArm64: true,
  isDesktopStore: false,
  isDesktopWin: false,
  isDesktopWinMsStore: false,
  isE2E: false,
  isMas: false,
};

const mockWhenInitialized = jest.fn(async () => {});
const mockReportDirectInstallAttribution = jest.fn(
  async (_payload: Record<string, unknown>) => {},
);
const mockIsMaskingDataSync = jest.fn(() => false);
const mockGetPendingAttribution = jest.fn();
const mockMarkAttributionDelivered = jest.fn(async () => true);
const mockMarkReset = jest.fn(async () => true);
const mockHasInstallAttributionResetSuppression = jest.fn(async () => false);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      hasInstallAttributionResetSuppression:
        mockHasInstallAttributionResetSuppression,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: mockPlatformEnv,
}));

jest.mock('@onekeyhq/shared/src/analytics', () => ({
  analytics: {
    whenInitialized: mockWhenInitialized,
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        reportDirectInstallAttribution: mockReportDirectInstallAttribution,
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: mockIsMaskingDataSync,
    getRuntimeEnvironmentSync: jest.fn(() => ({
      persistence: {
        runSync: ({ operation }: { operation: () => unknown }) => operation(),
      },
    })),
  },
}));

const {
  prefetchInstallInviteCode,
  reportInstallAttribution,
  retryPendingInstallAttribution,
} = jest.requireActual<typeof import('./installAttribution.desktop')>(
  './installAttribution.desktop',
);

describe('desktop direct install attribution entrypoint (Main-process IPC)', () => {
  const originalDesktopApiProxy = globalThis.desktopApiProxy;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockPlatformEnv, {
      appChannel: 'macosARM',
      isDesktopMac: true,
      isDesktopMacArm64: true,
      isDesktopStore: false,
      isDesktopWin: false,
      isDesktopWinMsStore: false,
      isE2E: false,
      isMas: false,
    });
    mockIsMaskingDataSync.mockReturnValue(false);
    mockHasInstallAttributionResetSuppression.mockResolvedValue(false);
    mockReportDirectInstallAttribution.mockResolvedValue(undefined);
    mockMarkAttributionDelivered.mockResolvedValue(true);
    mockMarkReset.mockResolvedValue(true);
    globalThis.desktopApiProxy = {
      installAttribution: {
        getPendingAttribution: mockGetPendingAttribution,
        markAttributionDelivered: mockMarkAttributionDelivered,
        markReset: mockMarkReset,
      },
    } as unknown as typeof globalThis.desktopApiProxy;
  });

  afterAll(() => {
    globalThis.desktopApiProxy = originalDesktopApiProxy;
  });

  it('reports pending Main-process attribution once and marks delivered only after confirmed send', async () => {
    await expect(prefetchInstallInviteCode()).resolves.toBeUndefined();

    mockGetPendingAttribution.mockResolvedValueOnce({
      channel: 'macosARM',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:main-uuid-1',
    });

    await reportInstallAttribution();

    expect(mockWhenInitialized).toHaveBeenCalledTimes(1);
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(1);
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledWith({
      utmSource: 'official_website',
      utmMedium: 'direct_download',
      attributionSource: 'direct_install_inferred',
      installChannel: 'macosARM',
      $insertId: 'direct_install:main-uuid-1',
      $timestamp: 1_760_000_000_000,
    });
    expect(mockMarkAttributionDelivered).toHaveBeenCalledTimes(1);
    expect(mockMarkAttributionDelivered).toHaveBeenCalledWith(
      'direct_install:main-uuid-1',
    );
  });

  it('does not mark delivered on network failure and retries with identical insertId and timestamp', async () => {
    const pending = {
      channel: 'win' as const,
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:retry-win-1',
    };
    Object.assign(mockPlatformEnv, {
      appChannel: 'win',
      isDesktopMac: false,
      isDesktopMacArm64: false,
      isDesktopWin: true,
    });
    mockGetPendingAttribution.mockResolvedValue(pending);
    mockReportDirectInstallAttribution
      .mockRejectedValueOnce(new OneKeyLocalError('offline'))
      .mockResolvedValueOnce(undefined);

    await expect(reportInstallAttribution()).rejects.toThrow('offline');
    expect(mockMarkAttributionDelivered).not.toHaveBeenCalled();

    await retryPendingInstallAttribution();
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(2);
    expect(mockReportDirectInstallAttribution.mock.calls[1][0]).toEqual(
      mockReportDirectInstallAttribution.mock.calls[0][0],
    );
    expect(mockMarkAttributionDelivered).toHaveBeenCalledWith(
      'direct_install:retry-win-1',
    );
  });

  it('fails closed when an older Main binary lacks installAttribution IPC (e.g. new OTA on old Main)', async () => {
    globalThis.desktopApiProxy = {} as typeof globalThis.desktopApiProxy;
    await reportInstallAttribution();
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();

    globalThis.desktopApiProxy = {
      installAttribution: {
        getPendingAttribution: jest.fn(async () => {
          throw new OneKeyLocalError('Desktop API method is not public');
        }),
        markAttributionDelivered: mockMarkAttributionDelivered,
      },
    } as unknown as typeof globalThis.desktopApiProxy;

    await expect(reportInstallAttribution()).resolves.toBeUndefined();
    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(mockMarkAttributionDelivered).not.toHaveBeenCalled();
  });

  it('skips store builds, Linux, E2E, Travel Mode, and channel mismatches', async () => {
    mockGetPendingAttribution.mockResolvedValue({
      channel: 'macosARM',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:x',
    });

    Object.assign(mockPlatformEnv, {
      appChannel: 'macosStore',
      isDesktopStore: true,
      isMas: true,
    });
    await reportInstallAttribution();

    Object.assign(mockPlatformEnv, {
      appChannel: 'winStore',
      isDesktopMac: false,
      isDesktopMacArm64: false,
      isDesktopWin: true,
      isDesktopWinMsStore: true,
      isDesktopStore: true,
      isMas: false,
    });
    await reportInstallAttribution();

    Object.assign(mockPlatformEnv, {
      appChannel: 'linux',
      isDesktopMac: false,
      isDesktopWin: false,
      isDesktopWinMsStore: false,
      isDesktopStore: false,
    });
    await reportInstallAttribution();

    Object.assign(mockPlatformEnv, {
      appChannel: 'win',
      isDesktopWin: true,
      isE2E: true,
    });
    await reportInstallAttribution();

    Object.assign(mockPlatformEnv, {
      appChannel: 'win',
      isDesktopWin: true,
      isE2E: false,
    });
    // Channel mismatch between renderer ('win') and Main ('macosARM') fails closed.
    await reportInstallAttribution();

    mockIsMaskingDataSync.mockReturnValue(true);
    Object.assign(mockPlatformEnv, {
      appChannel: 'macosARM',
      isDesktopMac: true,
      isDesktopMacArm64: true,
      isDesktopWin: false,
    });
    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
  });

  it('coalesces concurrent report and retry calls into one in-flight delivery', async () => {
    let releaseSend!: () => void;
    mockGetPendingAttribution.mockResolvedValue({
      channel: 'macosARM',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:single-flight',
    });
    mockReportDirectInstallAttribution.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseSend = resolve;
        }),
    );

    const p1 = reportInstallAttribution();
    const p2 = retryPendingInstallAttribution();
    await new Promise((r) => setTimeout(r, 0));
    releaseSend();
    await Promise.all([p1, p2]);

    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(1);
    expect(mockMarkAttributionDelivered).toHaveBeenCalledTimes(1);
  });

  it('heals Main state and never transmits a stale pending insertId when post-reset suppression is present', async () => {
    mockGetPendingAttribution.mockResolvedValue({
      channel: 'macosARM',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:stale-after-failed-reset-write',
    });
    mockHasInstallAttributionResetSuppression.mockResolvedValueOnce(true);

    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(mockMarkAttributionDelivered).not.toHaveBeenCalled();
    expect(mockMarkReset).toHaveBeenCalledTimes(1);
  });

  it('fails closed without transmitting when post-reset suppression check throws', async () => {
    mockGetPendingAttribution.mockResolvedValue({
      channel: 'macosARM',
      installedAt: 1_760_000_000_000,
      insertId: 'direct_install:idb-unavailable',
    });
    mockHasInstallAttributionResetSuppression.mockRejectedValueOnce(
      new OneKeyLocalError('Reset control storage is unavailable'),
    );

    await expect(reportInstallAttribution()).resolves.toBeUndefined();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(mockMarkAttributionDelivered).not.toHaveBeenCalled();
  });
});
