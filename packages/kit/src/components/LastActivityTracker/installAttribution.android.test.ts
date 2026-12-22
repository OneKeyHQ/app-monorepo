import type { IDirectInstallAttributionSource } from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';

const mockPlatformEnv = {
  appChannel: 'googlePlay' as string | undefined,
  isE2E: false,
  isNativeAndroid: true,
  isNativeAndroidGooglePlay: true,
  isNativeAndroidHuawei: false,
  isNativeMainThread: true,
};

const mockCreateSource = jest.fn(() => ({
  getInstallReferrer: jest.fn(),
  getInstallationTime: jest.fn(),
  getLastUpdateTime: jest.fn(),
}));
const mockReport = jest.fn(async (_source: unknown) => {});
const mockReadInviteCode = jest.fn(
  async (_source: unknown, _options: unknown) => ({
    code: 'ABC123',
    installedAt: 1_757_318_400_000,
    hasReferrer: true,
  }),
);
const mockMarkFresh = jest.fn(async () => {});
const mockCaptureInstallInviteCode = jest.fn(
  async ({
    read,
  }: {
    source: string;
    read: (params: {
      isKnownFreshInstall: boolean;
      markFreshInstall: () => Promise<void>;
    }) => Promise<unknown>;
  }) => {
    await read({ isKnownFreshInstall: false, markFreshInstall: mockMarkFresh });
  },
);
const mockReportDirect = jest.fn(
  async (_source: IDirectInstallAttributionSource) => {},
);
const mockRetryPendingDirect = jest.fn(
  async (_source: IDirectInstallAttributionSource) => {},
);
const mockConsumePostResetSuppression = jest.fn(async () => false);
const mockGetInstallationTimeAsync = jest.fn(
  async () => new Date('2026-10-01T00:00:00.000Z'),
);
const mockGetLastUpdateTimeAsync = jest.fn(
  async () => new Date('2026-10-01T00:00:00.000Z'),
);
const mockIsFirstLaunch = jest.fn(() => true);
const mockGetInstallerPackageName = jest.fn(() => 'other');

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: mockPlatformEnv,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      consumeInstallAttributionSuppressedAfterReset:
        mockConsumePostResetSuppression,
    },
  },
}));

jest.mock('expo-application', () => ({
  getInstallationTimeAsync: mockGetInstallationTimeAsync,
  getLastUpdateTimeAsync: mockGetLastUpdateTimeAsync,
}));

jest.mock('@onekeyhq/shared/src/utils/freshInstallDetector', () => ({
  isFirstLaunch: mockIsFirstLaunch,
}));

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    getInstallerPackageName: mockGetInstallerPackageName,
  },
}));

jest.mock('@onekeyhq/shared/src/modules/InstallAttribution/googlePlay', () => ({
  createInstallAttributionSource: mockCreateSource,
  readGooglePlayInviteCodeAttribution: mockReadInviteCode,
  reportGooglePlayInstallAttribution: mockReport,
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

jest.mock('./installInviteCodeCapture', () => ({
  captureInstallInviteCode: mockCaptureInstallInviteCode,
}));

const {
  prefetchInstallInviteCode,
  reportInstallAttribution,
  retryPendingInstallAttribution,
} = jest.requireActual<typeof import('./installAttribution.android')>(
  './installAttribution.android',
);

describe('Android install attribution startup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockPlatformEnv, {
      appChannel: 'googlePlay',
      isE2E: false,
      isNativeAndroid: true,
      isNativeAndroidGooglePlay: true,
      isNativeAndroidHuawei: false,
      isNativeMainThread: true,
    });
  });

  it('shares one capture and one referrer source between prefetch and report on Google Play', async () => {
    const prefetch = prefetchInstallInviteCode();
    await reportInstallAttribution();
    await prefetch;

    expect(mockCaptureInstallInviteCode).toHaveBeenCalledTimes(1);
    expect(mockCaptureInstallInviteCode.mock.calls[0][0].source).toBe(
      'androidInstallReferrer',
    );
    expect(mockCreateSource).toHaveBeenCalledTimes(1);
    const source = mockCreateSource.mock.results[0]?.value as ReturnType<
      typeof mockCreateSource
    >;
    expect(mockReport).toHaveBeenCalledWith(source);
    expect(mockReadInviteCode).toHaveBeenCalledWith(source, {
      isKnownFreshInstall: false,
      onFreshInstall: mockMarkFresh,
    });
    expect(mockReportDirect).not.toHaveBeenCalled();

    await retryPendingInstallAttribution();
    expect(mockRetryPendingDirect).not.toHaveBeenCalled();
  });

  it('routes direct APK installs to directInstall without touching Google Play', async () => {
    Object.assign(mockPlatformEnv, {
      appChannel: 'apk',
      isNativeAndroidGooglePlay: false,
      isNativeAndroidHuawei: false,
    });

    await prefetchInstallInviteCode();
    expect(mockCaptureInstallInviteCode).not.toHaveBeenCalled();

    await reportInstallAttribution();
    expect(mockReport).not.toHaveBeenCalled();
    expect(mockReportDirect).toHaveBeenCalledTimes(1);

    const source = mockReportDirect.mock.calls[0][0];
    expect(source.channel).toBe('apk');
    await expect(source.consumePostResetSuppression()).resolves.toBe(false);
    expect(mockConsumePostResetSuppression).toHaveBeenCalledTimes(1);
    await expect(source.evaluateFreshInstall()).resolves.toEqual({
      eligible: true,
      installedAt: new Date('2026-10-01T00:00:00.000Z').getTime(),
    });
    expect(mockGetInstallerPackageName).toHaveBeenCalledTimes(1);

    await retryPendingInstallAttribution();
    expect(mockRetryPendingDirect).toHaveBeenCalledTimes(1);
  });

  it('skips Huawei Store and background thread runtimes', async () => {
    Object.assign(mockPlatformEnv, {
      appChannel: 'huaweiStore',
      isNativeAndroidGooglePlay: false,
      isNativeAndroidHuawei: true,
    });
    await reportInstallAttribution();
    await retryPendingInstallAttribution();

    Object.assign(mockPlatformEnv, {
      appChannel: 'apk',
      isNativeAndroidHuawei: false,
      isNativeMainThread: false,
    });
    await reportInstallAttribution();
    await retryPendingInstallAttribution();

    expect(mockReport).not.toHaveBeenCalled();
    expect(mockReportDirect).not.toHaveBeenCalled();
    expect(mockRetryPendingDirect).not.toHaveBeenCalled();
  });
});
