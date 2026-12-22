import type { IDirectInstallAttributionSource } from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';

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

const mockIsFirstLaunch = jest.fn(() => true);
const mockGetLaunchTimes = jest.fn(async () => 1);
const mockConsumePostResetSuppression = jest.fn(async () => false);
const mockReportDirect = jest.fn(
  async (_source: IDirectInstallAttributionSource) => {},
);
const mockRetryPendingDirect = jest.fn(
  async (_source: IDirectInstallAttributionSource) => {},
);

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: mockPlatformEnv,
}));

jest.mock('@onekeyhq/shared/src/utils/freshInstallDetector', () => ({
  isFirstLaunch: mockIsFirstLaunch,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      getLaunchTimes: mockGetLaunchTimes,
      consumeInstallAttributionSuppressedAfterReset:
        mockConsumePostResetSuppression,
    },
  },
}));

jest.mock(
  '@onekeyhq/shared/src/modules/InstallAttribution/directInstall',
  () => {
    const actual = jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/InstallAttribution/directInstall')
    >('@onekeyhq/shared/src/modules/InstallAttribution/directInstall');
    return {
      ...actual,
      reportDirectInstallAttribution: mockReportDirect,
      retryPendingDirectInstallAttribution: mockRetryPendingDirect,
    };
  },
);

const {
  prefetchInstallInviteCode,
  reportInstallAttribution,
  retryPendingInstallAttribution,
} = jest.requireActual<typeof import('./installAttribution.desktop')>(
  './installAttribution.desktop',
);

describe('desktop direct install attribution entrypoint', () => {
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
  });

  it('wires non-store macOS and Windows builds to directInstall with first-launch, launchTimes, and reset suppression', async () => {
    await expect(prefetchInstallInviteCode()).resolves.toBeUndefined();
    await reportInstallAttribution();

    expect(mockReportDirect).toHaveBeenCalledTimes(1);
    const source = mockReportDirect.mock.calls[0][0];
    expect(source.channel).toBe('macosARM');
    await expect(source.consumePostResetSuppression()).resolves.toBe(false);
    expect(mockConsumePostResetSuppression).toHaveBeenCalledTimes(1);
    const evaluation = await source.evaluateFreshInstall();
    expect(evaluation.eligible).toBe(true);
    expect(mockIsFirstLaunch).toHaveBeenCalledTimes(1);
    expect(mockGetLaunchTimes).toHaveBeenCalledTimes(1);

    await retryPendingInstallAttribution();
    expect(mockRetryPendingDirect).toHaveBeenCalledTimes(1);
    expect(mockRetryPendingDirect.mock.calls[0][0].channel).toBe('macosARM');

    Object.assign(mockPlatformEnv, {
      appChannel: 'win',
      isDesktopMac: false,
      isDesktopMacArm64: false,
      isDesktopWin: true,
    });
    await reportInstallAttribution();
    expect(mockReportDirect).toHaveBeenCalledTimes(2);
    expect(mockReportDirect.mock.calls[1][0].channel).toBe('win');
  });

  it('skips store builds, Linux, and E2E runs without invoking directInstall', async () => {
    Object.assign(mockPlatformEnv, {
      appChannel: 'macosStore',
      isDesktopStore: true,
      isMas: true,
    });
    await reportInstallAttribution();
    await retryPendingInstallAttribution();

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

    expect(mockReportDirect).not.toHaveBeenCalled();
    expect(mockRetryPendingDirect).not.toHaveBeenCalled();
  });
});
