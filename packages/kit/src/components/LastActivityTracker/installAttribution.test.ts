import type { IDirectInstallAttributionSource } from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';

const mockPlatformEnv = {
  appChannel: 'macosARM' as string | undefined,
  isDesktop: true,
  isE2E: false,
  isNative: false,
  isNativeMainThread: false,
};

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
} = jest.requireActual<typeof import('./installAttribution')>(
  './installAttribution',
);

describe('base installAttribution (Desktop direct + Web/Extension no-op)', () => {
  const originalDesktopApiProxy = globalThis.desktopApiProxy;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockPlatformEnv, {
      appChannel: 'macosARM',
      isDesktop: true,
      isE2E: false,
      isNative: false,
      isNativeMainThread: false,
    });
    globalThis.desktopApiProxy = {
      system: {
        isFirstLaunch: jest.fn(async () => true),
      },
    } as unknown as typeof globalThis.desktopApiProxy;
  });

  afterAll(() => {
    globalThis.desktopApiProxy = originalDesktopApiProxy;
  });

  it('routes Desktop direct installs through shared directInstall using system.isFirstLaunch', async () => {
    await expect(prefetchInstallInviteCode()).resolves.toBeUndefined();

    await reportInstallAttribution();
    expect(mockReportDirect).toHaveBeenCalledTimes(1);
    const source = mockReportDirect.mock.calls[0][0];
    expect(source.channel).toBe('macosARM');
    expect(source.hasPostResetSuppression).toBeUndefined();

    const evalTrue = await source.evaluateFreshInstall();
    expect(evalTrue.eligible).toBe(true);

    (
      globalThis.desktopApiProxy.system.isFirstLaunch as jest.Mock
    ).mockResolvedValueOnce(false);
    await expect(source.evaluateFreshInstall()).resolves.toEqual({
      eligible: false,
    });

    await retryPendingInstallAttribution();
    expect(mockRetryPendingDirect).toHaveBeenCalledTimes(1);
  });

  it('fails closed when older Main binary lacks system.isFirstLaunch IPC', async () => {
    globalThis.desktopApiProxy = {
      system: {},
    } as unknown as typeof globalThis.desktopApiProxy;

    await reportInstallAttribution();
    const source = mockReportDirect.mock.calls[0][0];
    await expect(source.evaluateFreshInstall()).resolves.toEqual({
      eligible: false,
    });
  });

  it('stays silent for Desktop store builds, Linux, E2E, Web, and Extension', async () => {
    for (const overrides of [
      { isDesktop: true, appChannel: 'macosStore' },
      { isDesktop: true, appChannel: 'winStore' },
      { isDesktop: true, appChannel: 'linux' },
      { isDesktop: true, appChannel: 'win', isE2E: true },
      { isDesktop: false, appChannel: undefined },
      { isDesktop: false, appChannel: 'chrome' },
    ]) {
      Object.assign(mockPlatformEnv, {
        isE2E: false,
        ...overrides,
      });
      await reportInstallAttribution();
      await retryPendingInstallAttribution();
    }

    expect(mockReportDirect).not.toHaveBeenCalled();
    expect(mockRetryPendingDirect).not.toHaveBeenCalled();
  });
});
